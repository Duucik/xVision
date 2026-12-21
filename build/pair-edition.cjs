// Transform only the throwaway checkout on a CI worker, before npm install.
// Keep the two editions on one commit and never modify the developer's checkout.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function prepare(root, edition) {
  assert.ok(['standard', 'itaa'].includes(edition));
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'hockey-video-analysis-itaa');
  assert.equal(pkg.xvProduct, 'itaa');
  assert.equal(pkg.build.publish[0].repo, 'xVision');
  assert.equal(pkg.build.publish[0].owner.toLowerCase(), 'duucik');
  if (edition === 'itaa') return;
  const changes = new Map();
  function edit(file, from, to) {
    const src = changes.get(file) ?? read(file);
    const dst = src.replaceAll(from, to);
    assert.notEqual(src, dst, 'Review edition mapping for ' + file + ' / ' + from);
    changes.set(file, dst);
  }
  pkg.name = 'hockey-video-analysis';
  pkg.xvProduct = 'xv';
  pkg.xvReleaseRepo = 'Duucik/xVision-Standard';
  pkg.repository = 'https://github.com/' + pkg.xvReleaseRepo;
  pkg.description = 'xVision — хоккейная видеоаналитика';
  const b = pkg.build;
  b.productName = 'xVision';
  b.appId = 'com.hockeyanalytics.app';
  b.publish[0].repo = 'xVision-Standard';
  b.nsis.shortcutName = b.productName;
  b.nsis.artifactName = 'xVision-Setup-${version}.${ext}';
  b.dmg.title = 'xVision ${version}';
  b.dmg.artifactName = b.mac.artifactName = 'xVision-${version}-${arch}.${ext}';
  // Use only positive paths. A later negative glob does not reliably remove
  // files already matched by electron-builder's logo wildcard on every OS.
  const logos = b.files.indexOf('logos/*.png');
  assert.ok(logos >= 0, 'Review the edition logo list');
  b.files.splice(logos, 1, 'logos/xvision.png', 'logos/xvision-dark.png');
  edit('index.html', /  \.academy-brand #brandHome \.brand-logo[\s\S]*?(?=  \.brand-title \{)/g, '');
  edit('index.html', "<script>if (window.api?.academyBrand === true) document.documentElement.classList.add('academy-brand');</script>", '');
  // electron-builder removes the build section from packaged package.json.
  edit('main.js', /const ghRepo = \(\) => [^\r\n]+/g, "const ghRepo = () => require('./package.json').xvReleaseRepo;");
  edit('main.js', "path.join(app.getPath('appData'), 'hockey-video-analysis-itaa')", "path.join(app.getPath('appData'), 'hockey-video-analysis')");
  edit('main.js', "avangard: fileToDataUrl(path.join(__dirname, 'logos', 'avangard.png')),", '');
  edit('coach.html', "'xvision', 'avangard'", "'xvision'");
  edit('coach.html', ", avangard: 'Авангард'", '');
  edit('coach.html', 'Например: Академия «Авангард»', 'Название команды');
  for (const f of ['build/installer.nsh','build/xv-stage.nsh','.github/check-upgrade.js']) {
    edit(f, 'hockey-video-analysis-itaa', pkg.name);
  }
  for (const f of ['build/installer.nsh','update-guard.js','.github/check-upgrade.js','tests/update-guard.js']) {
    edit(f, 'xVision ITAA', 'xVision');
  }
  edit('.github/check-upgrade.js', 'xVision-ITAA-Setup-', 'xVision-Setup-');
  changes.set('package.json', JSON.stringify(pkg,null,2)+'\n');
  for (const [file, content] of changes) fs.writeFileSync(path.join(root,file),content);
}
if (require.main === module) {
  assert.equal(process.env.GITHUB_ACTIONS,'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  prepare(path.resolve(__dirname, '..'), process.argv[2]);
  // The platform-specific file patterns can re-include resources. Keep the
  // academy artwork outside the packaging root of the disposable Standard job.
  if (process.argv[2] === 'standard') {
    const omitted = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'xv-omitted-'));
    fs.renameSync(path.join(__dirname,'..','logos','avangard.png'),path.join(omitted,'avangard.png'));
  }
}
module.exports = prepare;
