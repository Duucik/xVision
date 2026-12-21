// Check the unpacked application, including what was actually packaged in app.asar.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const asar=require('@electron/asar');
const [edition,arch,version]=process.argv.slice(2);
assert.ok(['standard','itaa'].includes(edition));
assert.ok(['x64','arm64'].includes(arch));
assert.match(version,/^\d+\.\d+\.\d+$/);
const win=process.platform==='win32';
const club=edition==='itaa';
const title=club?'xVision ITAA':'xVision';
const app=win?'dist/win-unpacked':path.join('dist',arch==='arm64'?'mac-arm64':'mac',title+'.app');
const resources=path.join(app,win?'resources':'Contents/Resources');
const archive=path.join(resources,'app.asar');
const read=f=>asar.extractFile(archive,f);
const pkg=JSON.parse(read('package.json').toString());
assert.equal(pkg.version,version);
assert.equal(pkg.name,club?'hockey-video-analysis-itaa':'hockey-video-analysis');
assert.equal(pkg.xvProduct,club?'itaa':'xv');
if(!club) assert.equal(pkg.xvReleaseRepo,'Duucik/xVision-Standard');
const config=fs.readFileSync(path.join(resources,'app-update.yml'),'utf8');
assert.match(config,/^owner: Duucik\s*$/m);
assert.match(config,club?/^repo: xVision\s*$/m:/^repo: xVision-Standard\s*$/m);
assert.ok(read('license/public.key').toString().trim()===fs.readFileSync('license/public.key','utf8').trim());
assert.equal(asar.listPackage(archive).some(f=>f.includes('avangard.png')),club);
assert.equal(read('index.html').toString().includes('logos/avangard.png'),club);
for(const img of ['xvision.png','xvision-dark.png'])assert.ok(read('logos/'+img).length>100);
if(!win){
  execFileSync('codesign',['--verify','--deep',app]);
  assert.equal(execFileSync('lipo',['-archs',path.join(app,'Contents/MacOS',title)],{encoding:'utf8'}).trim(),
    arch==='arm64'?'arm64':'x86_64');
}
console.log('Verified',title,version,process.platform,arch);
