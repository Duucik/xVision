const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const TagIntervals = require('../tag-intervals');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const pair = {before:5, after:5};

test('intervals keep media-time precision and trim to the recording', () => {
  assert.deepEqual(TagIntervals.range(pair,12.25,32,false),{start:7.25,end:17.25});
  assert.deepEqual(TagIntervals.range(pair,2,32,false),{start:0,end:7});
  assert.deepEqual(TagIntervals.range(pair,30,32,false),{start:25,end:32});
  assert.deepEqual(TagIntervals.range({before:0,after:9},5,32,false),{start:5,end:14});
  assert.equal(TagIntervals.range({before:4,after:0},0,32,false),null);
  assert.equal(TagIntervals.range(pair,NaN,32,false),null);
  assert.equal(TagIntervals.range(pair,5,0,false),null);
});

test('settings survive serialization, invalid or zero intervals are not activated', () => {
  const values = new Map([['Регруп',pair],['constructor',{before:60,after:0}]]);
  assert.deepEqual(TagIntervals.read(JSON.parse(JSON.stringify(Object.fromEntries(values)))),values);
  assert.equal(TagIntervals.read({a:null,b:{before:-1,after:5},c:{before:0,after:0},
    d:{before:'4',after:0},e:{before:5,after:61}}).size,0);
  assert.equal(TagIntervals.read(undefined).size,0);
});

test('live clips enter the journal now, fill independently and stop at their own targets', () => {
  const clips = [TagIntervals.range(pair,18,20,true), TagIntervals.range(pair,20,20,true)];
  const first = clips[0];
  assert.deepEqual(first,{start:13,end:20,intervalUntil:23});
  assert.equal(TagIntervals.advance(clips,19,true),false);
  assert.equal(TagIntervals.advance(clips,24,true),true);
  assert.equal(clips[0],first);
  assert.deepEqual(clips,[{start:13,end:23},{start:15,end:24,intervalUntil:25}]);
  TagIntervals.advance(clips,29,true);
  assert.deepEqual(clips[1],{start:15,end:25});
  assert.deepEqual(TagIntervals.range(pair,9,20,true),{start:4,end:14});
});

test('early stop preserves recorded time without leaving empty or waiting clips', () => {
  const clips=[TagIntervals.range(pair,15,17,true),TagIntervals.range({before:0,after:4},17,17,true)];
  assert.ok(TagIntervals.advance(clips,17,false));
  assert.deepEqual(clips,[{start:10,end:17}]);
  assert.equal(TagIntervals.advance(clips,30,false),false);
});

function excerpt(start,end) {
  const i=html.indexOf(start), j=html.indexOf(end,i);
  assert.ok(i>=0 && j>i);
  return html.slice(i,j);
}
function player() {
  const noop=()=>{};
  const ctx={TagIntervals,video:{currentTime:3},currentVideoPath:'match',duration:32,liveInfo:null,
    recordingTags:Object.create(null),recSeq:0,strokesByKey:{},highlightsByKey:{},clips:[],hlMode:false,
    tagIntervals:new Map([['Регруп',pair]]),pendingBlock:()=>false,renderClips:noop,renderSideClip:noop,
    clipRecorded:noop,renderTags:noop,updateDrawUI:noop,redraw:noop,toast:noop,fmt:String,te:x=>x};
  vm.runInNewContext(excerpt('function addClip(name,','saveClipBtn.addEventListener(')+
    excerpt('function availableTime()', 'addTagBtn.addEventListener(')+
    excerpt('function runBinding(id)', 'function anyModalOpen()'),ctx);
  return ctx;
}
test('click and hotkey create separate clips without interrupting an active manual tag', () => {
  const p=player();
  p.onTagClick('Клип');
  const manual = p.recordingTags['Клип'];
  manual.strokes.push({atTime:4});
  p.video.currentTime=12;
  p.runBinding('t:Регруп');
  p.video.currentTime=13;
  p.onTagClick('Регруп');
  assert.equal(p.recordingTags['Клип'],manual);
  assert.equal(p.recordingTags['Регруп'],undefined);
  assert.equal(p.clips.length,2);
  assert.notEqual(p.clips[0].id,p.clips[1].id);
  p.onTagClick('Клип');
  assert.deepEqual(p.clips.map(c=>[c.start,c.end]),[[7,17],[8,18],[3,13]]);
  assert.equal(p.strokesByKey[p.clips[2].id],manual.strokes);
});
test('pending recording cannot be played, edited or exported until it is complete', () => {
  const p=player();
  p.liveInfo={active:true,dur:32,state:'recording'};
  p.video.currentTime=30;
  p.onTagClick('Регруп');
  assert.ok(p.stillRecording(p.clips[0]));
  p.liveInfo.state='ended';
  p.liveInfo.dur=34;
  p.updateIntervalClips();
  assert.equal(p.clips[0].end,34);
  assert.equal(p.stillRecording(p.clips[0]),false);
  assert.match(excerpt('function playClip(clip)','function visibleClips('),/stillRecording\(clip\)/);
  assert.match(excerpt('function openClipEditor(clipId)','async function closeClipEditor('),/stillRecording\(clip\)/);
  assert.match(excerpt('async function doExport(', 'const outputDir'),/selected\.some\(stillRecording\)/);
});
