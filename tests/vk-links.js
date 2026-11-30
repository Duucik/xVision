const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { parse, fromClipboard } = require('../vk-links');

const id = '-150501268_456265020';
const match = 'https://vkvideo.ru/live' + id;
const loader = 'https://vk.com/video' + id;

for (const host of ['vkvideo.ru', 'vksport.vkvideo.ru', 'm.vkvideo.ru', 'other.vkvideo.ru', 'vk.ru', 'vk.com', 'm.vk.com', 'new.vk.ru']) {
  test(host + ' match opens through the VK extractor', () => {
    const result = parse('https://' + host + '/live' + id);
    assert.deepEqual(result, { text: match, loader });
    assert.deepEqual(parse(result.text), result);
  });
}

test('shared text, punctuation and a link without a scheme', () => {
  assert.equal(fromClipboard('  vksport.vkvideo.ru/live' + id + ', '), match);
  assert.equal(fromClipboard('Смотрите матч: https://vksport.vkvideo.ru/live' + id + '.'), match);
  const two = match + ' ' + match;
  assert.equal(fromClipboard(two), two);
});

test('VK overlay selects the visible video and retains access parameters', () => {
  const result = parse('https://m.vk.com/wall-10_11?z=video' + id + '%2Fclub10&list=ln-Test1');
  assert.equal(result.loader, loader + '?list=ln-Test1');
  assert.deepEqual(parse(result.text), result);
  assert.equal(parse('vk.ru/video34_12').loader, 'https://vk.com/video34_12');
  assert.equal(parse('vk.ru/clip34_12').loader, 'https://vk.com/video34_12');
});

test('embed keeps access hash and orders IDs for the extractor', () => {
  const result = parse('https://m.vk.com/video_ext.php?id=456265020&hash=abc&oid=-150501268');
  assert.equal(result.loader, 'https://vkvideo.ru/video_ext.php?oid=-150501268&id=456265020&hash=abc');
  assert.deepEqual(parse(result.text), result);
});

test('missing or ambiguous match does not silently select a video', () => {
  for (const suffix of ['/', '/@vhl', '/live-10_', '/video-12_34abc', '/playlist/-100_1', '/video_ext.php?oid=1']) {
    assert.equal(parse('https://vkvideo.ru' + suffix).missingVideo, true);
  }
  for (const url of ['https://vkvideo.ru.example.org/live' + id, 'https://live.vkvideo.ru/vklive',
    'https://vkplay.live/vklive','https://youtu.be/abc?t=30','https://example.com/?z=video' + id]) {
    assert.deepEqual(parse(url), { text: url });
  }
});

test('native paste updates both xVision URL fields', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const prep = html.indexOf("  for (const field of [$('liveInput'), linkInput])");
  const end = html.indexOf('  let liveBusy', prep);
  assert.ok(prep >= 0 && end > prep);
  const field = () => ({ value: '', addEventListener(type, fn) { this[type] = fn; } });
  const live = field(), download = field();
  const env = vm.createContext({ URL, URLSearchParams, $: () => live, linkInput: download });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../vk-links.js'), 'utf8'), env);
  vm.runInContext(html.slice(prep, end), env);
  for (const input of [live, download]) {
    input.value = 'https://vksport.vkvideo.ru/live' + id;
    input.input({ inputType: 'insertFromPaste' });
    assert.equal(input.value, match);
  }
});
