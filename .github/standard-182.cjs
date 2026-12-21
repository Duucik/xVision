'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const root = process.cwd();
const pkg = require(path.join(root,'package.json'));
const arch = process.argv[3];
const assertEdition = p => {
  assert.equal(p.version,'1.8.2');
  assert.equal(p.name,'hockey-video-analysis');
  assert.equal(p.xvProduct,'xv');
  assert.equal(p.xvReleaseRepo,'Duucik/xVision-Standard');
};
assertEdition(pkg);
assert.equal(pkg.build.appId,'com.hockeyanalytics.app');
assert.equal(pkg.build.productName,'xVision');
assert.equal(pkg.build.publish[0].repo,'xVision-Standard');
assert.ok(!fs.existsSync('logos/avangard.png'), 'Club artwork in the Standard packaging root');

function migrationTest() {
  // Specialise only the two disposable CI tests. No installer or runtime changes.
  const migrate = '.github/check-migration.js';
  const upgrade = '.github/check-upgrade.js';
  const original = fs.readFileSync(migrate,'utf8');
  const prepared = original.replaceAll('1.7.9','1.7.3')
    .replaceAll('xVision-ITAA-Setup-', 'xVision-Setup-')
    .replace('Duucik/xVision/releases/', 'Duucik/xVision-Standard/releases/')
    .replace('e67885b33cd1ebf495d61c7fec87b715bfaa2519223887928c6d51d6fa8e5a7f',
             'b15bdd20cb20467ae2f6f47cb8f5cb06d83c7e549674c4cf4f3e73cac6546f1f');
  assert.ok(prepared.includes('xVision-Standard/releases/download/v1.7.3/xVision-Setup-1.7.3.exe'));
  assert.ok(prepared.includes('b15bdd20cb20467ae2f6f47cb8f5cb06d83c7e549674c4cf4f3e73cac6546f1f'));
  const check = fs.readFileSync(upgrade,'utf8').replace(/const historical = .*?;/,
    "const historical = version === '1.8.2' && env.GITHUB_EVENT_NAME === 'push';")
    .replaceAll('1.7.9','1.7.3')
    .replace('migration.installBaseline(dir,tmp);',[
      'migration.installBaseline(dir,tmp);',
      "    const oldKey = require('@electron/asar').extractFile(path.join(dir,'resources','app.asar'),'license/public.key');",
      "    assert.equal(oldKey.toString().trim(),fs.readFileSync('license/public.key','utf8').trim(),'License verification key changed');"
    ].join('\n'));
  assert.ok(check.includes("const baseline = historical ? '1.7.3'"));
  assert.ok(check.includes("env.GITHUB_EVENT_NAME === 'push'"));
  assert.ok(check.includes('oldKey.toString().trim()'));
  fs.writeFileSync(migrate,prepared);
  fs.writeFileSync(upgrade,check);
}
function verify() {
  const win = process.platform==='win32';
  const app = win ? 'dist/win-unpacked' : path.join('dist',arch==='arm64'?'mac-arm64':'mac','xVision.app');
  const res = path.join(app,win?'resources':'Contents/Resources');
  const file = path.join(res,'app.asar');
  const asar = require(require.resolve('@electron/asar',{paths:[root]}));
  const read = f=>asar.extractFile(file,f);
  assertEdition(JSON.parse(read('package.json').toString()));
  const clean = buf=>buf.toString().trim();
  assert.equal(clean(read('license/public.key')),clean(fs.readFileSync('license/public.key')));
  assert.deepEqual(asar.listPackage(file).filter(f=>f.includes('avangard.png')),[]);
  assert.ok(!read('index.html').toString().includes('logos/avangard.png'));
  for (const name of ['xvision.png','xvision-dark.png']) assert.ok(read('logos/'+name).length > 100);
  assert.ok(!read('coach.html').toString().includes("'xvision', 'avangard'"));
  assert.ok(read('main.js').toString().includes("path.join(app.getPath('appData'), 'hockey-video-analysis')"));
  const updater = fs.readFileSync(path.join(res,'app-update.yml'),'utf8');
  assert.match(updater,/^repo: xVision-Standard\s*$/m);
  assert.match(updater,/^owner: Duucik\s*$/m);
  if(!win) {
    execFileSync('codesign',['--verify','--deep',app]);
    const exe = path.join(app,'Contents/MacOS/xVision');
    assert.equal(execFileSync('lipo',['-archs',exe],{encoding:'utf8'}).trim(),arch==='x64'?'x86_64':arch);
    const result = execFileSync(exe,[],{env:{...process.env,XV_SMOKE:'1'},encoding:'utf8',timeout:90000});
    const report = result.split('\n').find(l=>l.startsWith('SMOKE '));
    assert.ok(report && !report.includes('ОШИБКА') && report.includes('нейросеть: ok'),'Smoke test failed');
    console.log('Mac launch, ffmpeg, yt-dlp and AI OK');
  }
  console.log('Standard 1.8.2 verified. Update channel, activation and branding OK.');
}
if(process.argv[2]==='prepare' && process.platform==='win32') migrationTest();
else if(process.argv[2]==='verify') verify();
else assert.equal(process.argv[2],'prepare');
