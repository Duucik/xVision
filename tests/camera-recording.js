const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const live = require('../live');
const ff = process.env.FFMPEG_PATH || require('ffmpeg-static');

for (const audio of [false, true]) {
  test('camera DVR and final MP4 including last frames, audio=' + audio, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xv-camera-'));
    const bytes = execFileSync(ff, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25',
      ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440'] : []),
      '-t', '6.4', '-c:v', 'libvpx', '-deadline', 'realtime', '-c:a', 'libopus', '-f', 'webm', 'pipe:1']);
    const session = new live.LiveSession({ dir, ffmpeg: ff, camera: true }).start();
    t.after(async () => {
      await session.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    for (let i = 0; i < bytes.length; i += 8192) session.ff.stdin.write(bytes.subarray(i, i + 8192));
    for (let i = 0; i < 80 && session.state === 'starting'; i++) await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(session.state, 'live', session.lastLog);
    assert.ok(live.readPlaylist(session.index).dur >= 2);
    assert.doesNotMatch(fs.readFileSync(session.index, 'utf8'), /ENDLIST/);
    const status = await session.stop();
    assert.equal(status.state, 'stopped');
    assert.ok(Math.abs(status.dur - 6.4) < 0.1, String(status.dur));
    const mp4 = path.join(dir, 'game.mp4');
    const result = await live.finalizeToMp4(ff, session.vod, mp4, () => {}, status.dur);
    assert.ok(result.ok, result.error);
    const frames = execFileSync(ff, ['-v', 'error', '-xerror', '-i', mp4, '-map', '0:v', '-vsync', '0', '-f', 'framemd5', '-'], { encoding: 'utf8' });
    assert.equal(frames.split('\n').filter(line => line.startsWith('0,')).length, 160);
    if (audio) execFileSync(ff, ['-v', 'error', '-xerror', '-i', mp4, '-map', '0:a', '-f', 'null', '-']);
  });
}
