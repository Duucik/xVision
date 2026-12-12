const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

function section(start, end) {
  const offset = html.indexOf(start);
  const stop = html.indexOf(end, offset);
  assert.ok(offset >= 0 && stop > offset);
  return html.slice(offset, stop);
}

test('Relax keeps the frame clear during a stroke and cancels edge hover when drawing starts', () => {
  const classes = new Set(['relax']);
  let timer, down;
  const classList = {
    contains: key => classes.has(key), add: key => classes.add(key),
    remove: (...keys) => keys.forEach(key => classes.delete(key)),
  };
  const ctx = {
    document: { body: { classList }, addEventListener() {} },
    mainView: { classList: { contains: () => true }, getBoundingClientRect: () => ({ top: 50, bottom: 800, left: 0, right: 1280 }) },
    canvas: { addEventListener(type, cb) { down = cb; } },
    drawingActive: () => true, video: { paused: true }, isDrawing: false,
    setTimeout(cb) { timer = cb; }, clearTimeout() { timer = null; }, hideArrowFly() {},
  };
  vm.runInNewContext(section('let edgeTimeout', '// окно подписи клипа'), ctx);
  for (const [x, y, key] of [[1, 200, 'rx-left'], [1279, 300, 'rx-right'], [600, 51, 'rx-top'], [500, 799, 'rx-bottom']]) {
    ctx.relaxZones(x, y, 0);
    assert.equal(classes.size, 1);
    timer();
    assert.ok(classes.has(key));
    down();
    ctx.relaxZones(x, y, 1);
    assert.equal(classes.size, 1);
    ctx.relaxZones(x, y, 0);
    down();
    assert.equal(timer, null);
  }
  ctx.relaxZones(1170, 690, 0);
  assert.equal(timer, null);
});

test('freehand arrows keep their tip and follow the final bend at preview and export sizes', () => {
  const ctx = { clamp: (x, a, b) => Math.min(b, Math.max(a, x)), WIDTH_MULT: [1] };
  vm.runInNewContext(section('function freehand(', 'function curTool(') +
    section('function drawFreehand(', 'function drawSpotDim('), ctx);
  const points = ctx.smoothStroke([{ x: 0, y: 0 }, { x: .6, y: 0 }, { x: .6, y: .5 }], 960, 540, true);
  for (const width of [960, 1920]) {
    const height = width * 9 / 16;
    let curves = 0, lastMove, head;
    const c = {
      save() {}, restore() {}, stroke() {}, closePath() {},
      beginPath() { head = []; }, lineTo(x, y) { head.push([x, y]); },
      moveTo(x, y) { lastMove = [x, y]; }, quadraticCurveTo() { curves++; }, fill() {},
    };
    ctx.drawShape(c, { type: 'curve', points }, width, height, width / 400);
    assert.ok(curves > 0);
    assert.deepEqual(lastMove, [.6 * width, .5 * height]);
    assert.equal(head.length, 2);
    assert.ok(head.every(([, y]) => y < lastMove[1]));
  }
});
