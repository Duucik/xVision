// Only called from check-upgrade on a fresh Windows GitHub-hosted runner.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync,spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');

function installedVersion(dir) {
  const asar = require('@electron/asar');
  // Different versions occupy the very same path during a real upgrade.
  const archive = path.join(dir,'resources','app.asar');
  asar.uncache(archive);
  const json = asar.extractFile(archive,'package.json');
  return JSON.parse(json.toString()).version;
}

// Keep downloads of the historical build out of production release jobs.
// Use the exact published digest rather than trusting a replacement by name.
function installBaseline(dir, tmp) {
  const file=path.join(tmp,'xVision-ITAA-Setup-1.7.9.exe');
  execFileSync('curl.exe',['--fail','--silent','--show-error','--location','--proto','=https',
    '--retry','2','--max-time','150','--output',file,
    'https://github.com/Duucik/xVision/releases/download/v1.7.9/xVision-ITAA-Setup-1.7.9.exe'],{windowsHide:true});
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
    'e67885b33cd1ebf495d61c7fec87b715bfaa2519223887928c6d51d6fa8e5a7f','unexpected 1.7.9 installer');
  // The fresh installation test already registered the per-user path. Reuse it.
  execFileSync(file,['--updated','/S'],{timeout:180000,windowsHide:true});
  assert.equal(installedVersion(dir),'1.7.9');
  console.log('Verified published 1.7.9 installed in the registered Windows directory');
}

// Run the very same NSIS switch code on a tiny synthetic file tree. Simulate
// a missing executable after verification without modifying the shipped installer.
function checkRollback(tmp) {
  const nsis=path.join(process.env.LOCALAPPDATA,'electron-builder','Cache','nsis','nsis-3.0.4.1');
  const work=fs.mkdtempSync(path.join(tmp,'rollback-'));
  const target=path.join(work,'app'),stage=target+'.xv-stage-1.8.1';
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target,'old.txt'),'old');
  fs.mkdirSync(path.join(stage,'resources'),{recursive:true});
  for(const file of ['uninstall.exe','resources/app-update.yml','resources/xv-files.json','resources/app.asar'])
    fs.writeFileSync(path.join(stage,file),'fixture');
  fs.copyFileSync(path.join(__dirname,'..','build','xv-commit.nsh'),path.join(work,'xv-commit.nsh'));
  fs.writeFileSync(path.join(work,'xv-checks.nsh'),'; fixture checks complete\n');
  fs.writeFileSync(path.join(work,'test.nsi'),[
    'Unicode true','RequestExecutionLevel user','SilentInstall silent','Name "xVision rollback test"',
    'OutFile "test.exe"','!include LogicLib.nsh','!define VERSION 1.8.1',
    '!define UNINSTALL_FILENAME uninstall.exe','!define APP_EXECUTABLE_FILENAME absent.exe',
    'Var xvUpdate','Var xvTarget','Var xvBackup','Var xvReason',
    '!macro xvWrite item','  DetailPrint "${item}"','!macroend',
    'Section','InitPluginsDir','StrCpy $xvUpdate 1','StrCpy $xvTarget "$EXEDIR\\app"',
    'StrCpy $xvBackup "$EXEDIR\\previous"','StrCpy $INSTDIR "$xvTarget.xv-stage-${VERSION}"',
    '!include "xv-commit.nsh"','SectionEnd'
  ].join('\r\n'));
  execFileSync(path.join(nsis,'makensis.exe'),['/V2','test.nsi'],{
    cwd:work,env:{...process.env,NSISDIR:nsis},windowsHide:true,stdio:'inherit'});
  const result=spawnSync(path.join(work,'test.exe'),[],{cwd:work,timeout:30000,windowsHide:true});
  assert.equal(result.status,2,'rollback must report failure');
  assert.equal(fs.readFileSync(path.join(target,'old.txt'),'utf8'),'old');
  assert.ok(!fs.existsSync(stage) && !fs.existsSync(path.join(work,'previous')));
  console.log('NSIS rollback: missing executable after switch, previous folder restored OK');
}

module.exports={installBaseline,installedVersion,checkRollback};
