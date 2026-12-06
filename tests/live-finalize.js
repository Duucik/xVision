const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const live = require('../live');

test('finished broadcast keeps its MP4 and migrated clips; a failed migration retains the recording', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xv-recording-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ffmpegPath = process.env.FFMPEG_PATH || require('ffmpeg-static');
  const ff = args => execFileSync(ffmpegPath, ['-loglevel', 'error', ...args], { cwd: dir });
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=25', '-t', '6', '-c:v', 'libx264', '-g', '50',
    '-f', 'hls', '-hls_time', '2', '-hls_segment_filename', 'r1_%05d.ts', 'r1.m3u8']);
  const vod = path.join(dir, 'vod.m3u8');
  for (const name of ['vod.m3u8', 'index.m3u8']) fs.copyFileSync(path.join(dir, 'r1.m3u8'), path.join(dir, name));
  const names = live.recordingFiles(vod);
  assert.equal(names.filter(n => n.endsWith('.ts')).length, 3);
  fs.writeFileSync(path.join(dir, 'live.json'), JSON.stringify({ title: 'Match' }));
  fs.writeFileSync(path.join(dir, 'other.ts'), 'unrelated');
  const projectFileFor = (_, video) => video + '.project';
  fs.writeFileSync(projectFileFor(dir, vod), JSON.stringify({ clips: ['Goal'] }));
  const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
  const ctx = { fs, path, live, ffmpegPath, liveSess: null, liveSafe: name => name, projectFileFor,
    writeProjectFile() { throw new Error('disk full'); } };
  vm.runInNewContext(main.slice(main.indexOf('async function finalizeRecording'), main.indexOf('// маленький сервер')), ctx);
  await assert.rejects(ctx.finalizeRecording({}, vod, dir, dir), /disk full/);
  assert.ok(names.every(n => fs.existsSync(path.join(dir, n))));
  ctx.writeProjectFile = (folder, video, data) => fs.writeFileSync(projectFileFor(folder, video), JSON.stringify(data));
  const result = await ctx.finalizeRecording({}, vod, dir, dir);
  assert.ok(result.ok);
  assert.equal(result.cleanupError, '');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Match.mp4', 'Match.mp4.project', 'other.ts']);
  assert.deepEqual(JSON.parse(fs.readFileSync(projectFileFor(dir, result.file))).clips, ['Goal']);
  const frames = ff(['-i', result.file, '-an', '-f', 'framemd5', '-']).toString().split('\n').filter(l => /^0,/.test(l));
  assert.equal(frames.length, 150);
});
