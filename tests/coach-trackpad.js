const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

function source(name, begin, end) {
  const file = fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  const start = file.indexOf(begin), stop = file.indexOf(end, start);
  assert.ok(start >= 0 && stop > start);
  return file.slice(start, stop);
}

test('rink switching preserves independent drawings and undo stacks, enforces three, saves first rink in legacy fields', () => {
  const elements = {}, E = { ex: {}, board: 0, boards: [{ objects: [], view: 'full' }] };
  const ctx = { E, $: id => elements[id] ||= { value: '', replaceChildren() {} },
    Option: class {}, renderRink() {}, updateToolUI() {}, renderProps() {}, clamp: Math.min };
  vm.runInNewContext(source('coach.html', 'function boardsOf(', 'function openExercise(') +
    source('coach.html', 'function collectEx()', 'function saveExercise()'), ctx);
  ctx.selectBoard(0);
  E.objs.push({ id: 'first' }); E.undo.push('first undo');
  elements.boardAdd.onclick();
  E.objs.push({ id: 'second' }); E.view = 'half';
  elements.boardAdd.onclick(); E.objs.push({ id: 'third' });
  elements.boardAdd.onclick();
  assert.equal(E.boards.length, 3);
  elements.boardSelect.onchange({ target: { value: '0' } });
  assert.equal(E.undo[0], 'first undo');
  const saved = ctx.collectEx();
  assert.equal(saved.objects[0].id, 'first');
  assert.equal(saved.extraBoards[0].view, 'half');
  assert.deepEqual(Array.from(ctx.boardsOf(saved), b => b.objects[0].id), ['first', 'second', 'third']);
  assert.equal(ctx.boardsOf({ objects: [] }).length, 1);
});

test('mac trackpad seek reverses both horizontal directions, preserving vertical scroll and pinch', () => {
  let listener, tick, value = 0;
  const surface = { isConnected: true, clientWidth: 800, addEventListener(type, cb) { listener = cb; } };
  const ctx = { document: { documentElement: { classList: { contains: () => true } } },
    requestAnimationFrame: cb => { tick = cb; return 1; } };
  vm.runInNewContext(source('index.html', 'function bindTrackpadSeek(', "  bindTrackpadSeek($"), ctx);
  ctx.bindTrackpadSeek(surface, () => true, delta => { value += delta; });
  function wheel(deltaX, deltaY, ctrlKey = false) {
    let prevented = false;
    listener({ deltaX, deltaY, ctrlKey, deltaMode: 0, preventDefault() { prevented = true; }, stopPropagation() {} });
    return prevented;
  }
  assert.equal(wheel(1, 25), false);
  assert.equal(wheel(50, 0, true), false);
  assert.equal(wheel(45, 1), true);
  wheel(55, 0); tick(); assert.equal(value, -1);
  wheel(-125, 0); tick(); assert.equal(value, 0.25);
});

test('library export and import preserve shared videos, all exercises and training references', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xvision-library-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = 'abc012def345.mp4', media = path.join(dir, 'videos');
  fs.mkdirSync(media); fs.writeFileSync(path.join(media, file), 'sample bytes');
  const handlers = {}, dialog = { showOpenDialog: async () => ({ filePaths: [dir] }) };
  const ctx = { fs, path, dialog, coachDir: () => dir, BrowserWindow: { fromWebContents() {} },
    ipcMain: { handle(k, fn) { handlers[k] = fn; } } };
  vm.runInNewContext(source('main.js', "ipcMain.handle('coach-export'", "ipcMain.handle('coach-show-file'") +
    source('main.js', 'function validCoachVideo(', 'function coachVideoCopy('), ctx);
  const exercises = [1, 2].map(id => ({ id, video: { file }, extraBoards: [{ view: 'full', objects: [] }] }));
  const pack = { type: 'xvision-coach', exercises, trainings: [{ items: [{ exId: 1 }] }] };
  const out = await handlers['coach-export']({}, { json: JSON.stringify(pack), wholeLibrary: true });
  assert.ok(out.ok, out.error);
  dialog.showOpenDialog = async () => ({ filePaths: [out.path] });
  const result = await handlers['coach-open-pack']({});
  assert.deepEqual(JSON.parse(JSON.stringify(result.pack.exercises)), exercises);
  assert.equal(result.pack.trainings[0].items[0].exId, 1);
  assert.equal(fs.readFileSync(result.sources[file], 'utf8'), 'sample bytes');
});
