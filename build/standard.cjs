// Run in a disposable build checkout before npm install / electron-builder.
const fs = require('node:fs');
const path = require('node:path');
function standardEdition(base) {
  const pkg = structuredClone(base);
  pkg.name = 'hockey-video-analysis';
  pkg.xvProduct = 'xv';
  pkg.description = 'xVision — хоккейная видеоаналитика';
  pkg.xvReleaseRepo = 'Duucik/xVision-Standard';
  const build = pkg.build;
  build.appId = 'com.hockeyanalytics.app';
  build.productName = 'xVision';
  build.publish = [{ ...build.publish[0], repo: 'xVision-Standard' }];
  build.nsis.shortcutName = build.productName;
  build.nsis.artifactName = 'xVision-Setup-${version}.${ext}';
  build.mac.artifactName = build.dmg.artifactName = 'xVision-${version}-${arch}.${ext}';
  build.dmg.title = 'xVision ${version}';
  build.files.push('!logos/avangard.png');
  return pkg;
}
module.exports = standardEdition;
if (require.main === module) {
  const file = path.resolve(__dirname, '../package.json');
  fs.writeFileSync(file, JSON.stringify(standardEdition(require(file)), null, 2) + '\n');
}
