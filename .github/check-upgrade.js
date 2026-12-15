// Run only on a disposable Windows runner. Never install from npm test or on a developer PC.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');

module.exports = function checkUpgrade() {
  const env = process.env;
  assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
  assert.equal(process.platform,'win32');
  const version = require('../package.json').version;
  const installer = path.resolve(__dirname,'..','dist','xVision-ITAA-Setup-'+version+'.exe');
  const dir = path.join(env.LOCALAPPDATA,'Programs','xVision ITAA');
  const stage = dir + '.xv-stage-' + version;
  const previous = dir + '.xv-previous-' + version;
  const data = path.join(env.APPDATA, 'hockey-video-analysis-itaa');
  const log = path.join(data,'install-log.txt');
  for (const p of [dir,stage,previous,data]) assert.ok(!fs.existsSync(p), 'Expected a fresh runner: '+p);
  const install = (...args) => {
    const r = spawnSync(installer, [...args,'/S'], {windowsHide:true,timeout:180000});
    if (fs.existsSync(log)) console.log(fs.readFileSync(log,'utf8'));
    if (r.error) throw r.error;
    if (r.status > 255) {
      console.log('Installer crashed',r.status.toString(16));
      const events = spawnSync('wevtutil.exe', ['qe','Application','/q:*[System[(EventID=1000)]]','/rd:true','/c:2','/f:text'],{encoding:'utf8', windowsHide:true});
      console.log((events.stdout || '').slice(0,2000));
    }
    return r.status;
  };
  assert.equal(install(),0,'initial installation');
  const exe = path.join(dir,'xVision ITAA.exe');
  assert.ok(fs.existsSync(exe),'missing exe');
  const migration = require('./check-migration');
  const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  const historical = version === '1.8.1' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && String(event.inputs?.check_only)==='true';
  if (historical) {
    const tmp = fs.mkdtempSync(path.join(env.RUNNER_TEMP,'xv-upgrade-'));
    migration.checkRollback(tmp);
    migration.installBaseline(dir,tmp);
  }
  const baseline = historical ? '1.7.9' : version;
  const samples = new Map([
    ['projects/1234567890abcdef1234.json', JSON.stringify({videoPath:'test.mp4',clips:[{start:1,end:3}]})],
    ['coach/library.json', JSON.stringify({exercises:[{title:'Test'}]})],
    ['settings.json', JSON.stringify({language:'ru'})]
  ]);
  for (const [name,text] of samples) {
    const file = path.join(data,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,text);
  }
  const old = 'xv-old-installation.txt';
  fs.writeFileSync(path.join(dir,old),'previous');
  fs.mkdirSync(stage);
  assert.equal(install('--updated'),2,'must defer if staging path is already occupied');
  assert.match(fs.readFileSync(log,'utf8'),/deferred: cannot create staging directory/);
  assert.equal(migration.installedVersion(dir),baseline);
  assert.ok(fs.existsSync(exe));
  assert.equal(fs.readFileSync(path.join(dir,old),'utf8'),'previous');
  assert.ok(!fs.existsSync(previous));
  fs.rmdirSync(stage); // only our own empty collision fixture
  assert.equal(install('--updated'),0,'silent update');
  assert.ok(fs.existsSync(exe));
  assert.ok(fs.existsSync(path.join(previous,'xVision ITAA.exe')));
  assert.equal(fs.readFileSync(path.join(previous,old),'utf8'),'previous');
  assert.equal(migration.installedVersion(previous),baseline);
  assert.equal(migration.installedVersion(dir),version);
  for (const [name,text] of samples) assert.equal(fs.readFileSync(path.join(data,name),'utf8'),text);
  console.log('Verified upgrade '+baseline+' -> '+version+' with intact projects, coach library and settings');
  assert.equal(fs.readFileSync(path.join(dir,'.xv-activated'),'ascii'),version);
  assert.ok(!fs.existsSync(stage));
  assert.match(fs.readFileSync(log,'utf8'),/verified[\s\S]+activated/);
  console.log('Windows update: fresh install, safe deferral, successful retry and retained backup OK');
};
