const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createStream } = require('../vkdvr');

const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

function projectStorage(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xvision-project-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const handlers = {};
  const ipcMain = { handle: (id, fn) => handlers[id] = fn, on: (id, fn) => handlers[id] = fn };
  const env = { ipcMain, fs, path, crypto: require('node:crypto'), defaultProjectsFolder: () => dir };
  vm.runInNewContext(main.slice(main.indexOf('function projectFileFor('), main.indexOf('// список всех сохранённых')), env);
  return { dir, handlers, file: video => env.projectFileFor(dir, video) };
}

test('relink preserves the analysis and position after reopening at the new path', async t => {
  const { handlers, file } = projectStorage(t);
  const data = { clips: [{ id: 'goal' }], strokesByKey: { goal: ['arrow'] }, lastPosition: 87 };
  assert.ok((await handlers['save-project'](null, { videoPath: 'old.mp4', data })).ok);
  const result = handlers['relink-project'](null, { file: file('old.mp4'), videoPath: 'new.mp4' });
  assert.ok(result.ok);
  assert.equal(fs.existsSync(file('old.mp4')), false);
  const loaded = await handlers['load-project-for-video'](null, { videoPath: 'new.mp4' });
  assert.deepEqual(JSON.parse(JSON.stringify(loaded.clips)), data.clips);
  assert.equal(loaded.strokesByKey.goal[0], 'arrow');
  assert.equal(loaded.lastPosition, 87);
  assert.equal(loaded.videoPath, 'new.mp4');
});

test('when a target project already exists, both original files survive', async t => {
  const { handlers, file } = projectStorage(t);
  for (const videoPath of ['A', 'B']) await handlers['save-project'](null, { videoPath, data: { clips: [videoPath] } });
  const before = ['A', 'B'].map(v => fs.readFileSync(file(v), 'utf8'));
  assert.ok(handlers['relink-project'](null, { file: file('A'), videoPath: 'B' }).conflict);
  assert.deepEqual(['A', 'B'].map(v => fs.readFileSync(file(v), 'utf8')), before);
});

test('I/O failure blocks close, stale replies cannot hide it, retry writes the project', async t => {
  const { dir, handlers, file } = projectStorage(t);
  const button = { hidden: true }, status = {};
  let beforeUnload;
  const settings = { projectsFolder: path.join(dir, 'blocked') };
  fs.writeFileSync(settings.projectsFolder, 'file instead of directory');
  const api = {
    saveProject: p => handlers['save-project'](null, p),
    saveProjectSync: p => { const e = {}; handlers['save-project-sync'](e, p); return e.returnValue; },
  };
  const context = vm.createContext({
    window: { api, addEventListener: (_, f) => beforeUnload = f }, $: () => button, t: key => key,
    saveStatus: status, currentVideoPath: 'match', projectLoaded: true, appSettings: settings, projectSaveTimer: null,
    projectData: () => ({ clips: [1, 2] }), pad2: String, ico: () => '', setTimeout, clearTimeout,
  });
  vm.runInContext(html.slice(html.indexOf('  function showSaved('), html.indexOf('  function applyProject(')), context);
  const delayed = api.saveProject;
  let ack;
  api.saveProject = () => new Promise(resolve => ack = resolve);
  const pending = context.flushProjectSave();
  api.saveProject = delayed;
  const e = { prevented: false, preventDefault() { this.prevented = true; } };
  beforeUnload(e);
  assert.ok(e.prevented);
  ack({ ok: true }); await pending;
  assert.equal(status.textContent, 'save_failed');
  assert.equal(button.hidden, false);
  assert.equal(await button.onclick(), false);
  settings.projectsFolder = dir;
  assert.equal(await button.onclick(), true);
  assert.ok(button.hidden);
  assert.match(status.innerHTML, /saved_at/);
  beforeUnload({ preventDefault() { assert.fail('close should succeed'); } });
  assert.deepEqual(JSON.parse(fs.readFileSync(file('match'))).clips, [1, 2]);
});

function tsSegment(firstMs) {
  const buf = Buffer.alloc(188 * 100);
  for (let i = 0; i < 100; i++) {
    const pts = (firstMs + i * 20) * 90, p = i * 188;
    buf.set([0x47, 0x41, 0, 0x10, 0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5], p);
    buf.set([0x21 | ((Math.floor(pts / 2 ** 30) & 7) << 1), pts >>> 22, (pts >>> 14 & 0xfe) | 1, pts >>> 7, (pts << 1 & 0xfe) | 1], p + 13);
  }
  return buf;
}

for (const offset of [0, 422]) {
  test('VK stream reads consecutive segments with first video PTS at ' + offset + ' ms', async () => {
    const wanted = [0, offset + 2000, offset + 4000];
    const seen = [], state = { pos: 0 };
    const stream = createStream({
      url: 'https://example.test/index.m3u8', state,
      fetchText: async () => '#EXTINF:2,\nsegments/t300000.ts?track=hd',
      fetchBuf: async url => {
        const t = Number(new URL(url).pathname.match(/t(\d+)\.ts/)[1]);
        seen.push(t);
        assert.equal(new URL(url).search, '?track=hd');
        assert.match(new URL(url).pathname, /^\/segments\//);
        return wanted.includes(t) ? { status: 200, buf: tsSegment(t || offset) } : { status: 404 };
      },
    });
    await assert.rejects(async () => { for await (const chunk of stream) assert.ok(chunk.length); }, /VK/);
    assert.deepEqual(seen.slice(0, 3), wanted);
    assert.ok(!seen.includes(300000));
    assert.equal(state.pos, offset + 6000);
  });
}
