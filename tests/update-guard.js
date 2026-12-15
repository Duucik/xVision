const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {checkSpace,requiredSpace,updateGuard,confirmUpdate} = require('../update-guard');
const {checks,extendSection} = require('../build/after-sign');

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'xv-safe-update-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  return temp;
}

test('space check accounts for staging and extraction on the same or separate volumes',()=>{
  const sizes = requiredSpace(1e9);
  const stat = bytes => ({bavail:bytes,bsize:1});
  assert.equal(checkSpace('D:\\app','d:\\temp',1e9,()=>stat(sizes.combined)), '');
  assert.match(checkSpace('D:\\app','d:\\temp',1e9,()=>stat(sizes.combined-1)),/D:/);
  const space = {'D:\\app':sizes.target,'C:\\temp':sizes.temp};
  const get = p=>stat(space[p]);
  assert.equal(checkSpace('D:\\app','C:\\temp',1e9,get),'');
  space['C:\\temp']--;
  assert.match(checkSpace('D:\\app','C:\\temp',1e9,get),/C:/);
  space['D:\\app']--;
  assert.match(checkSpace('D:\\app','C:\\temp',1e9,get),/D:/);
});

test('ordinary exit still installs automatically, session shutdown or sleep defers it',()=>{
  for (const state of ['quit','suspend','resume','ending','busy','missing','full','inaccessible']) {
    const updater = {autoInstallOnAppQuit:true};
    const logs = [];
    const guard = updateGuard({updater,busy:()=>state==='busy',log:(...args)=>logs.push(args),
      check:()=>{ if(state==='inaccessible') throw Error('drive offline'); return state==='full'?'full':''; }});
    guard.downloaded({downloadedFile:state==='missing'?__filename+'.absent':__filename});
    if (state==='suspend'||state==='resume') guard.suspend();
    if (state==='resume') guard.resume();
    if (state==='ending') guard.ending();
    const allow = ['quit','resume'].includes(state);
    assert.equal(!guard.approve(),allow,state);
    guard.onQuit();
    assert.equal(updater.autoInstallOnAppQuit,allow,state);
    assert.equal(logs.length===0,allow,state);
  }
});

test('backup retained without activation marker, then only known program files are retired',t=>{
  const dir = path.join(fixture(t),'xVision ITAA');
  const prev = dir+'.xv-previous-1.8.1';
  const marker = path.join(dir,'.xv-activated');
  const oldExe = path.join(prev,'xVision ITAA.exe');
  for(const d of [dir,prev]) fs.mkdirSync(path.join(d,'resources'),{recursive:true});
  fs.writeFileSync(oldExe,'old');
  fs.writeFileSync(path.join(prev,'resources','app.asar'),'old');
  const user = path.join(prev,'resources','coach.json');
  fs.writeFileSync(user,'keep');
  const manifest = path.join(dir,'resources','xv-files.json');
  fs.writeFileSync(manifest, JSON.stringify({files:['resources\\app.asar','xVision ITAA.exe']}));
  const run = ()=>confirmUpdate(dir,'1.8.1',()=>{});
  run();
  assert.ok(fs.existsSync(oldExe));
  fs.writeFileSync(marker,'1.8.0');
  run();
  assert.ok(fs.existsSync(oldExe));
  fs.writeFileSync(marker,'1.8.1');
  run();
  assert.equal(fs.existsSync(oldExe),false);
  assert.equal(fs.existsSync(marker),false);
  assert.equal(fs.readFileSync(user,'utf8'),'keep');
  assert.ok(fs.existsSync(manifest));
});

test('unknown build template fails closed, package changes alter the staged checksum',t=>{
  const d=fixture(t);
  const file=path.join(d,'программа.exe');
  fs.writeFileSync(file,'v1');
  const a=checks(d);
  assert.equal(a.bytes,2);
  assert.match(a.verify,/SHA2-256/);
  fs.writeFileSync(file,'v2');
  assert.notEqual(checks(d).verify,a.verify);
  assert.throws(()=>extendSection('!insertmacro installApplicationFiles'),/Unsupported/);
});

test('Windows upgrade bypasses old uninstall, checks before swap and restores on failure',()=>{
  const load=f=>fs.readFileSync(path.join(__dirname,'..','build',f),'utf8');
  const stage=load('xv-stage.nsh'), commit=load('xv-commit.nsh');
  assert.match(stage,/GetDiskFreeSpaceExW/);
  assert.match(stage,/CreateDirectoryW/);
  assert.match(stage,/application still running/);
  assert.doesNotMatch(stage,/taskkill\s+\/|RMDir\s+\/r/i);
  const ordered=['xv-checks.nsh','Rename "$xvTarget" "$xvBackup"','Rename "$INSTDIR" "$xvTarget"',
    'IfErrors xvRollback','Rename "$xvBackup" "$xvTarget"','IfErrors xvRecovery'];
  let at=-1;
  for (const step of ordered) {
    const after=commit.indexOf(step,at+1);
    assert.ok(after>at,step);
    at=after;
  }
  assert.doesNotMatch(commit,/RMDir\s+\/r\s+"\$xv(Target|Backup)"/i);
  const pkg=require('../package.json');
  assert.ok(pkg.build.files.includes('update-guard.js'));
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall,false);
});

test('safe install path preserves a registered folder and /D on the pinned NSIS template',t=>{
  let dir;
  try { dir=require('app-builder-lib/out/targets/nsis/nsisUtil').nsisTemplatesDir; }
  catch(e) { if(process.platform==='win32' || process.env.GITHUB_ACTIONS) throw e; return t.skip('requires electron-builder'); }
  const input = fs.readFileSync(path.join(dir,'multiUser.nsh'),'utf8');
  const patched = require('../build/after-sign').safeUserPath(input);
  assert.doesNotMatch(patched,/SHGetKnownFolderPath/);
  assert.match(patched,/StrCpy \$INSTDIR \$perUserInstallationFolder/);
  assert.match(patched,/GetParameter\} \$R0 "D"/);
  const section = extendSection(fs.readFileSync(path.join(dir,'installSection.nsh'),'utf8'));
  assert.ok(section.indexOf('xv-stage.nsh') < section.indexOf('uninstallOldVersion SHELL_CONTEXT'));
  assert.ok(section.indexOf('xv-commit.nsh') > section.indexOf('!insertmacro installApplicationFiles'));
});
