// Verification runs without release credentials. Only the isolated preview job may publish.
// Never replace an existing release or a tag. Both drafts must be complete before either goes to beta.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const env = process.env;
const products = [
  { id: 'standard', repo: 'Duucik/xVision-Standard', title: 'xVision', prefix: 'xVision' },
  { id: 'itaa', repo: 'Duucik/xVision', title: 'xVision ITAA', prefix: 'xVision-ITAA' }
];
function validate(dir, product, version) {
  assert.match(version,/^\d+\.\d+\.\d+$/);
  const win = product.prefix+'-Setup-'+version+'.exe';
  const base = product.prefix+'-'+version+'-';
  const root = path.join(dir,'pair-'+product.id+'-');
  const files = [win,win+'.blockmap','latest.yml'].map(n=>path.join(root+'win',n))
    .concat(path.join(root+'mac-arm',base+'arm64.dmg'),path.join(root+'mac-intel',base+'x64.dmg'));
  for(const file of files) {
    const stat = fs.lstatSync(file);
    assert.ok(stat.isFile() && stat.size>0, 'Empty or unexpected asset: '+file);
  }
  const meta = fs.readFileSync(files[2],'utf8');
  function field(key) {
    const values=meta.split(/\r?\n/).filter(l=>l.startsWith(key+':'));
    assert.equal(values.length,1,'Missing or duplicate '+key);
    return values[0].slice(key.length+1).trim().replace(/^["']|["']$/g,'');
  }
  const digest = crypto.createHash('sha512').update(fs.readFileSync(files[0])).digest('base64');
  assert.equal(field('version'),version);
  assert.equal(field('path'),win);
  assert.equal(field('sha512'),digest);
  assert.deepEqual([...meta.matchAll(/^\s*-\s+url:\s+['"]?([^'"\s]+)/gm)].map(x=>x[1]),[win]);
  assert.deepEqual([...meta.matchAll(/^[ \t]+sha512:\s+['"]?([^'"\s]+)/gm)].map(x=>x[1]),[digest]);
  const size=meta.match(/^\s+size:\s+(\d+)/m);
  assert.equal(Number(size?.[1]),fs.statSync(files[0]).size);
  return files;
}
function selftest() {
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'xv-check-'));
  for(const p of products) {
    const root=path.join(temp,'pair-'+p.id+'-');
    for(const k of ['win','mac-arm','mac-intel'])fs.mkdirSync(root+k);
    const file=p.prefix+'-Setup-2.0.0.exe';
    const exe=path.join(root+'win',file);
    const hash=crypto.createHash('sha512').update('ok').digest('base64');
    fs.writeFileSync(exe,'ok');
    fs.writeFileSync(exe+'.blockmap','map');
    fs.writeFileSync(path.join(root+'win','latest.yml'),['version: 2.0.0','files:','  - url: '+file,'    sha512: '+hash,'    size: 2','path: '+file,'sha512: '+hash].join('\n'));
    for(const [suffix,arch] of [['arm','arm64'],['intel','x64']])fs.writeFileSync(path.join(root+'mac-'+suffix,p.prefix+'-2.0.0-'+arch+'.dmg'),'ok');
    assert.equal(validate(temp,p,'2.0.0').length,5);
    fs.appendFileSync(exe,'bad');
    assert.throws(()=>validate(temp,p,'2.0.0'));
    assert.throws(()=>validate(temp,p,'1.9.9'));
  }
  fs.rmSync(temp,{recursive:true});
  console.log('Both editions: complete, mismatched and modified packages checked');
}
function cli(p,args) {
  const token=p.id==='itaa'?env.ITAA_TOKEN:env.STANDARD_TOKEN;
  const {ITAA_TOKEN,STANDARD_TOKEN,...base}=env;
  return execFileSync('gh',args,{env:{...base,GH_TOKEN:token,GH_PROMPT_DISABLED:'1'},encoding:'utf8',maxBuffer:2**24});
}
function api(p,route,method='GET',fields=[]) {
  return JSON.parse(cli(p,['api','--method',method,'repos/'+p.repo+(route ? '/'+route : ''),...fields]));
}
function stage(items,v) {
  assert.equal(env.GITHUB_ACTIONS,'true');
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REPOSITORY,'Duucik/xVision');
  assert.match(env.GITHUB_SHA,/^[a-f0-9]{40}$/);
  assert.ok(env.ITAA_TOKEN && env.STANDARD_TOKEN,'Set XV_STANDARD_RELEASE_TOKEN for xvision-preview');
  const tag='v'+v;
  const marker='<!-- xvision-pair:'+env.GITHUB_SHA+' -->';
  for(const p of items) {
    const info=api(p,'');
    assert.equal(info.full_name,p.repo);
    assert.ok(info.permissions?.push,'No write access to '+p.repo);
    p.target=p.id==='itaa'?env.GITHUB_SHA:info.default_branch;
    const releases=api(p,'releases?per_page=100');
    assert.ok(!releases.some(r=>r.tag_name===tag),'Release already exists: '+p.repo+' '+tag);
    const refs=api(p,'git/matching-refs/tags/'+tag);
    assert.ok(!refs.some(r=>r.ref==='refs/tags/'+tag),'Tag already exists: '+p.repo+' '+tag);
  }
  const notes=fs.readFileSync('staged/pair-notes/notes.md','utf8');
  for(const p of items) {
    const message=p.id==='itaa'?notes:notes.replaceAll('xVision-ITAA-Setup-', 'xVision-Setup-').replaceAll('xVision ITAA','xVision');
    const data=api(p,'releases','POST',['-f','tag_name='+tag,'-f','target_commitish='+p.target,'-f','name='+p.title+' '+v,
      '-f','body='+message+'\n\n'+marker,'-F','draft=true','-F','prerelease=true']);
    assert.ok(data.draft && data.tag_name===tag);
    p.idOnServer=data.id;
    cli(p,['release','upload',tag,...p.files,'--repo',p.repo]);
  }
  for(const p of items) {
    const r=api(p,'releases/'+p.idOnServer);
    assert.ok(r.draft && r.tag_name===tag && r.body.includes(marker));
    assert.equal(r.assets.length,p.files.length);
    for(const file of p.files) {
      const asset=r.assets.find(a=>a.name===path.basename(file));
      assert.ok(asset?.state==='uploaded' && asset.size===fs.statSync(file).size);
      assert.equal(asset.digest,'sha256:'+crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
    }
  }
  for(const p of items) {
    const r=api(p,'releases/'+p.idOnServer,'PATCH',['-F','draft=false','-F','prerelease=true','-f','make_latest=false']);
    assert.ok(r.prerelease && !r.draft);
    console.log('Test release ready: '+r.html_url);
  }
}
if (require.main===module) {
  const cmd=process.argv[2];
  if(cmd==='--test') selftest();
  else {
    assert.ok(['--check','--preview'].includes(cmd));
    const items=products.map(p=>({...p,files:validate('staged',p,env.VERSION)}));
    if(cmd==='--preview') stage(items,env.VERSION);
    else console.log('All 10 files and both Windows update checksums verified.');
  }
}
module.exports={stage,validate};
