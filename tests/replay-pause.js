const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const replay = require('../replay-time');
const freeze = require('../freeze');
const rep = { from: 1, to: 2, speed: 0.5, stops: [{ at: 0.4, dur: 1 }] };

test('replay pause holds the replay frame and resumes at its original speed', () => {
  for (const p of [0.8, 1, 1.79]) assert.equal(replay.locate(rep, p).source, 1.4);
  assert.ok(Math.abs(replay.locate(rep, 2).source - 1.5) < 1e-8);
  assert.equal(replay.parts(rep).at(-1).end, 3);
  assert.equal(replay.parts({ ...rep, stops: [] }).at(-1).end, 2);
});

test('late preview ticks never rewind at a natural pause or nested pause', () => {
  const media = { currentTime: 1.47, pause() { this.paused = true; }, async play() { this.paused = false; } };
  replay.pauseAt(media, 1.4, true);
  assert.equal(media.currentTime, 1.47);
  const state = replay.start(media, rep, 0);
  media.seeking = true;
  assert.equal(replay.tick(media, state, 10), false);
  media.seeking = false; media.currentTime = 1.47;
  replay.tick(media, state, 100);
  assert.equal(media.currentTime, 1.47);
  assert.equal(media.paused, true);
  replay.tick(media, state, 600);
  assert.ok(Math.abs(state.offset - 1.3) < 1e-8);
  replay.tick(media, state, 1100);
  assert.equal(media.currentTime, 1.47);
  assert.equal(media.paused, false);
  replay.pauseAt(media, 1.4, false);
  assert.equal(media.currentTime, 1.4);
});

test('export clones the selected source frame in the replay only, preserving frame count and size', () => {
  const ffmpeg = process.env.FFMPEG_PATH || require('ffmpeg-static');
  const graph = freeze.buildFreezeGraph({ clipDuration: 4, fps: 25, freezes: [
    { t: 3, src: { a: 1, b: 2, speed: 0.5, stops: rep.stops } },
  ] });
  assert.equal(graph.outDuration, 7);
  const md5 = execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x96:r=25:d=4',
    '-filter_complex', graph.filter, '-map', '[vout]', '-f', 'framemd5', '-'], { encoding: 'utf8' });
  assert.match(md5, /dimensions 0: 160x96/);
  const frames = md5.split(/\r?\n/).filter(line => /^0,/.test(line)).map(line => line.split(',').pop().trim());
  assert.equal(frames.length, 175);
  const held = frames.slice(95, 120);
  assert.ok(held.every(hash => hash === frames[35]));
  assert.notEqual(frames[36], frames[35]);
  assert.notEqual(frames[125], frames[35]);
});

test('export shows the arrow and title only during the pause inside the replay', async () => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const start = html.indexOf('  async function generateOverlayForClip(');
  const end = html.indexOf('  // ---------- export ----------', start);
  let layers = [];
  const ctx = { clearRect() { layers = []; } };
  const canvas = { getContext: () => ctx, toDataURL: () => 'data:,' + layers.join('+') };
  const block = { t: 3, dur: 3, rep, badge: false };
  const env = {
    video: { videoWidth: 1920, videoHeight: 1080 }, videoFps: 25, document: { createElement: () => canvas },
    strokesByKey: { clip: [{ atTime: 3, atP: 0.8, erasedAt: 3, erasedP: 1.8 }] }, highlightsByKey: {},
    graphicsByKey: { clip: [{ type: 'text', from: 3, fromP: 0.8, to: 3, toP: 1.8 }] },
    pausesByKey: { clip: [block] }, freezesFor: () => [block], clipSlows: () => [],
    posLoadAll() {}, ensureMedia() {}, baseLineWidth: () => 1, clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
    drawSpotDim: () => false, drawGraphic: () => layers.push('title'), drawShape: () => layers.push('arrow'),
    gfxAlpha: () => 1, ED_FADE: 0.2, setTimeout, replayTime: replay,
  };
  const generate = vm.runInNewContext(html.slice(start, end) + '\ngenerateOverlayForClip', env);
  const overlay = await generate({ id: 'clip', start: 0, end: 4 });
  assert.equal(overlay.width, 1920); assert.equal(overlay.height, 1080);
  let t = 0;
  for (const { duration, png } of overlay.segments) {
    for (const sample of [t + 0.000001, t + duration - 0.000001])
      assert.equal(png, sample >= 3.8 && sample < 4.8 ? 'arrow+title' : '');
    t += duration;
  }
  assert.ok(Math.abs(t - 7) < 1e-6);
});

