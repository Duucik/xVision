const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const { LiveWait, shouldWait } = require('../live-wait');

test('scheduled streams and temporary failures retry, invalid links and archives do not', () => {
  for (const kind of ['network','upcoming','starting']) assert.ok(shouldWait({kind}));
  for (const error of ['This live event will begin in 3 hours', 'Premieres in 1 hour', 'No video formats found'])
    assert.ok(shouldWait({error}));
  for (const kind of ['busy','auth','disk','unsupported','notlive','url'])
    assert.equal(shouldWait({kind, error:'upcoming'}),false);
});

test('cancel interrupts sleep and cancels an outstanding check without a delayed start', async () => {
  const job = new LiveWait(null, () => setImmediate(() => job.cancel()));
  let count = 0;
  const r = await job.run(() => { count++; return {ok:false, kind:'upcoming'}; }, assert.fail);
  assert.equal(r.cancelled, true);
  assert.equal(count, 1);
  const next = new LiveWait(null, assert.fail);
  const pending = next.run(async () => ({ok:true}), assert.fail);
  next.cancel();
  assert.equal((await pending).cancelled, true);
});

test('interruption saves partial MP4 only once and a failed save keeps the playlist accessible', async () => {
  for (const ok of [true,false]) {
    const job = new LiveWait(null, () => {});
    const s = job.session = new EventEmitter();
    s.status = () => ({state:'live'});
    let saves = 0;
    const run = job.run(() => ({ok:true,vod:'v',dir:'d'}), () => { saves++; return {ok}; });
    await new Promise(resolve => setImmediate(resolve));
    s.emit('status',{state:'reconnecting'});
    assert.equal(saves,0);
    s.emit('status',{state:'error'});
    s.emit('status',{state:'stopped'});
    const result = await run;
    assert.equal(saves,1);
    if (ok) assert.equal(result.partial,true);
    else assert.equal(result.vod,'v');
  }
});

// Exercise the production IPC, session, VK playlist reader, FFmpeg and cleanup.
// Only platform responses, Electron and the polling interval are simulated.
test('upcoming VK match → automatic recording → MP4 with last frame and no temp files', {timeout:30000}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xv-wait-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const ffmpegPath = process.env.FFMPEG_PATH || require('ffmpeg-static');
  const ff = args => execFileSync(ffmpegPath, ['-loglevel','error',...args],{cwd:dir});
  ff(['-f','lavfi','-i','testsrc2=size=128x72:rate=25','-t','8','-c:v','libx264','-g','50',
      '-f','hls','-hls_time','2','-hls_segment_filename','s%d.ts','source.m3u8']);
  const segments = new Map(Array.from({length:4},(_,i) => ['t'+i*2000+'.ts',fs.readFileSync(path.join(dir,'s'+i+'.ts'))]));
  const title = 'Матч';
  const playlist = '#EXTM3U\n'+[...segments.keys()].map(n => '#EXTINF:2,\n'+n+'\n').join('')+'#EXT-X-ENDLIST\n';
  const stages = [], handlers = {}, owner = new EventEmitter();
  owner.isDestroyed = () => false;
  owner.send = (_,m) => { if (m.phase === 'wait') stages.push(m.stage); };
  let checks = 0, blocking = false;
  const main = fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
  const ctx = {
    ytUseJs:false,fs,path,ffmpegPath,setTimeout,setInterval,clearInterval,clearTimeout,
    require: id => id === './live-wait' ? {shouldWait,LiveWait:class extends LiveWait {
      run(start,save){return super.run(start,save,1);}
    }} : assert.fail(id),
    vkLinks:require('../vk-links'),vkdvr:require('../vkdvr'),live:require('../live'),
    ipcMain:{handle:(k,v)=>handlers[k]=v},BrowserWindow:{getAllWindows:()=>[]},
    powerSaveBlocker:{start(){blocking=true;return 0;},stop(){blocking=false;}},
    currentDownload:null, loaderBinDir:()=>dir,loaderOpts:()=>({}),downloader:{ensureYtDlp:async()=>'bin'},
    defaultSettings:()=>({downloadsFolder:dir}),defaultProjectsFolder:()=>dir,
    settingsPath:()=>path.join(dir,'settings.json'),projectFileFor:()=>path.join(dir,'none.json'),
    ytJson:async () => {
      checks++;
      assert.ok(checks <= 3, 'Unexpected retry');
      if (checks===1) return {ok:true,info:{live_status:'is_upcoming'}};
      if (checks===2) return {ok:false,kind:'network'};
      return {ok:true,info:{title,is_live:true,extractor:'VK',formats:[{
        protocol:'m3u8',format_id:'ondemand',url:'https://example.test/stream/index.m3u8',height:720}]}};
    },
    netText:async()=>playlist,
    netGetRetry:async url=>({status:200,buf:segments.get(path.basename(url))}),
  };
  const part=(a,b)=>main.slice(main.indexOf(a),main.indexOf(b));
  vm.runInNewContext(part('let liveSess =','function ytJson(')+part('function livePickFormat(', '// HTTP-запрос сетью программы')+
    part('function vkOndemandFormat(', '// маленький сервер'),ctx);
  const evt = {sender:owner}, opts = {url:'https://vksport.vkvideo.ru/live-111_123',quality:'720',fromStart:true};
  const pending = handlers['live-wait'](evt,opts);
  assert.equal(blocking,true);
  assert.equal((await handlers['live-start'](evt,opts)).kind,'busy');
  assert.equal((await handlers['live-wait'](evt,opts)).kind,'busy');
  const result = await pending;
  assert.ok(result.ok,result.error);
  assert.equal(result.partial,false);
  assert.equal(checks,3);
  assert.equal(blocking,false);
  assert.deepEqual(stages,['waiting','waiting','recording','saving']);
  assert.deepEqual(fs.readdirSync(path.dirname(result.file)),['Матч.mp4']);
  const frames = ff(['-i',result.file,'-an','-f','framemd5','-']).toString().split('\n').filter(l=>/^0,/.test(l));
  assert.equal(frames.length,200);

  // No archive: record the ordinary HLS stream until the provider confirms the end.
  stages.length = 0;
  let attempt = 0;
  ctx.ytJson = async () => {
    if (++attempt === 1) return {ok:false, error:'This live event will begin shortly'};
    if (attempt === 2) return {ok:true,info:{title,is_live:true,extractor:'Youtube',formats:[{
      protocol:'m3u8',format_id:'live',url:path.join(dir,'source.m3u8'),height:720}]}};
    return {ok:true,info:{is_live:false,live_status:'post_live'}};
  };
  const yt = await handlers['live-wait'](evt,{...opts,url:'https://www.youtube.com/watch?v=abcdefghijk'});
  assert.ok(yt.ok,yt.error);
  assert.equal(attempt,3);
  assert.equal(yt.partial,false);
  assert.deepEqual(stages,['waiting','recording','saving']);
  assert.deepEqual(fs.readdirSync(path.dirname(yt.file)),['Матч.mp4']);
  assert.notEqual(yt.file,result.file);
  assert.equal(blocking,false);
});

test('preload distinguishes cancelling a pending check from saving an active recording', () => {
  let api;
  const calls = [];
  const ctx = {process:{argv:[]}, require:()=>({
    contextBridge:{exposeInMainWorld:(_,value)=>{api=value;}},
    ipcRenderer:{invoke:(...args)=>calls.push(args)}
  })};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../preload.js'),'utf8'),ctx);
  api.liveWaitStop(false);
  api.liveWaitStop(true);
  assert.deepEqual(calls,[['live-wait-stop',false],['live-wait-stop',true]]);
});
