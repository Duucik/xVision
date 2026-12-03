const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../theme.js'), 'utf8');
function openPage(initial, embedded = false) {
  const events = {};
  const root = { dataset: {} };
  const buttons = ['dark', 'light', 'evening'].map(uiTheme => ({
    dataset: { uiTheme }, setAttribute(name, value) { this[name] = value; }
  }));
  const document = {
    documentElement: root, querySelectorAll: () => buttons,
    addEventListener(name, fn) { events[name] = fn; }
  };
  const window = {
    api: { getUiTheme: () => initial, onUiTheme(fn) { events.change = fn; } },
    addEventListener(name, fn) { events[name] = fn; }
  };
  window.parent = embedded ? {} : window;
  vm.runInNewContext(source, { window, document });
  events.DOMContentLoaded();
  return { root, events, buttons, parent: window.parent };
}

test('existing settings start dark, saved themes are restored before interaction', () => {
  for (const [saved, expected] of [[undefined, 'dark'], ['unknown', 'dark'], ['light', 'light'], ['evening', 'evening']]) {
    const { root, buttons, events } = openPage(saved);
    assert.equal(root.dataset.theme, expected);
    assert.deepEqual(buttons.filter(b => b['aria-pressed'] === 'true').map(b => b.dataset.uiTheme), [expected]);
    events.change('evening');
    assert.equal(root.dataset.theme, 'evening');
    assert.equal(buttons[2]['aria-pressed'], 'true');
  }
});

test('the coach iframe accepts palette changes from its parent', () => {
  const { root, events, parent } = openPage(undefined, true);
  const data = { type: 'coach-theme', theme: 'light' };
  events.message({ source: {}, data });
  assert.equal(root.dataset.theme, 'dark');
  events.message({ source: parent, data });
  assert.equal(root.dataset.theme, 'light');
});
