// VK Видео: запись идущего эфира С САМОГО НАЧАЛА.
// У VK в «ondemand»-списке эфира кусочки называются по времени от начала трансляции: t0.ts, t2000.ts, t4520.ts …
// (число — миллисекунды). Сам список отдаёт только последние ~45 секунд, но любой прошлый кусочек можно скачать по имени.
// Имя следующего = имя текущего + его длительность. Длительность берём из самого кусочка (метки времени кадров).
// Так проходим эфир от t0 до живого края (быстрее реального времени), дальше просто идём за списком.
// На выходе — непрерывный поток MPEG-TS (кусочки подряд) для ffmpeg.
const { Readable } = require('stream');

// длительность кусочка MPEG-TS в мс: по меткам PTS видео (последний кадр + длительность кадра − первый)
function videoTiming(buf) {
  const pts = [];
  for (let off = 0; off + 188 <= buf.length; off += 188) {
    if (buf[off] !== 0x47) { // потеряли синхронизацию — ищем следующий 0x47
      const n = buf.indexOf(0x47, off + 1); if (n < 0) break; off = n - 188; continue;
    }
    const pusi = (buf[off + 1] & 0x40) !== 0;
    if (!pusi) continue;
    const afc = (buf[off + 3] >> 4) & 3;
    let p = off + 4;
    if (afc === 2) continue;
    if (afc === 3) p += 1 + buf[off + 4];
    if (p + 14 > off + 188) continue;
    if (buf[p] !== 0 || buf[p + 1] !== 0 || buf[p + 2] !== 1) continue;
    const sid = buf[p + 3];
    if (sid < 0xE0 || sid > 0xEF) continue; // только видео
    const flags = buf[p + 7];
    if (!(flags & 0x80)) continue;
    const b = buf.subarray(p + 9, p + 14);
    const v = ((b[0] >> 1) & 7) * 1073741824 + ((b[1] << 7) | (b[2] >> 1)) * 32768 + ((b[3] << 7) | (b[4] >> 1));
    pts.push(v);
  }
  if (pts.length < 2) return null;
  // PTS могут идти не по порядку (B-кадры) и переходить через 2^33 — для 2–4 с это не важно, кроме перехода
  const sorted = pts.slice().sort((a, b) => a - b);
  if (sorted[sorted.length - 1] - sorted[0] > 90000 * 60) return null; // переход через ноль — пусть решает запасной путь
  const diffs = []; for (let i = 1; i < sorted.length; i++) { const d = sorted[i] - sorted[i - 1]; if (d > 0) diffs.push(d); }
  diffs.sort((a, b) => a - b);
  const frame = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 3600;
  return { start: Math.round(sorted[0] / 90), duration: Math.round((sorted.at(-1) - sorted[0] + frame) / 90) };
}

function parseVkList(txt, baseUrl) {
  const out = { items: [], total: 0, start: '', ok: false, ended: /#EXT-X-ENDLIST/.test(txt) };
  const m = /#EXT-X-VK-PLAYBACK-DURATION:(\d+)/.exec(txt); if (m) out.total = parseInt(m[1], 10);
  const s0 = /#EXT-X-VK-START-TIME:(\S+)/.exec(txt); if (s0) out.start = s0[1];
  const lines = txt.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const e = /^#EXTINF:([\d.]+)/.exec(lines[i]); if (!e) continue;
    let j = i + 1; while (j < lines.length && (!lines[j] || lines[j][0] === '#')) j++;
    const name = (lines[j] || '').trim(), t = /(?:^|\/)t(\d+)\.ts(?:\?|$)/.exec(name);
    if (t) out.items.push({ t: parseInt(t[1], 10), d: Math.round(parseFloat(e[1]) * 1000), url: new URL(name, baseUrl).toString() });
    i = j;
  }
  out.ok = out.items.length > 0;
  return out;
}

// Похоже ли на VK-эфир с перемоткой: «ondemand»-список с кусочками t<мс>.ts
async function probe(fetchText, url, headers) {
  const txt = await fetchText(url, headers);
  const l = parseVkList(txt, url);
  return l.ok ? { ok: true, total: l.total, windowStart: l.items[0].t, start: l.start } : { ok: false };
}

// Поток от позиции pos (мс от начала эфира). fetchBuf(url, headers) → { status, buf }, fetchText(url, headers) → string.
// state: { pos, total, live (дошли до края), url } — обновляется по ходу (нужно для продолжения после обрыва).
function createStream({ url, headers, fetchBuf, fetchText, state, onProgress }) {
  const base = url;
  function segmentUrl(t) {
    const known = list?.items.find(item => item.t === t);
    if (known) return known.url;
    if (!list) throw new Error('Не удалось прочитать список фрагментов VK.');
    const url = new URL(list.items[0].url);
    url.pathname = url.pathname.replace(/t\d+\.ts$/, 't' + t + '.ts');
    return url.toString();
  }
  let stopped = false, list = null, listAt = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function refreshList(force) {
    if (!force && list && Date.now() - listAt < 1500) return list;
    const txt = await fetchText(base, headers);
    const L = parseVkList(txt, base);
    if (L.ok) { list = L; listAt = Date.now(); if (L.total) state.total = L.total; }
    return list;
  }
  async function getSeg(t) {
    const r = await fetchBuf(segmentUrl(t), headers);
    if (r.status === 200 && r.buf?.length >= 376 && r.buf[0] === 0x47 && r.buf[188] === 0x47) return r.buf;
    if (r.status !== 404 && r.status !== 410 && r.status !== 403 && r.status !== 401) throw new Error('Не удалось прочитать фрагмент VK (' + r.status + ').');
    if (r.status === 403 || r.status === 401 || r.status === 410) { const e = new Error('ссылка на эфир устарела (' + r.status + ')'); e.expired = true; throw e; }
    return null;
  }
  async function* gen() {
    let lastProg = 0, stalledAt = 0;
    while (!stopped) {
      let L = null; try { L = await refreshList(false); } catch (e) { L = list; }
      const has = !!(L && L.items.length);
      const winStart = has ? L.items[0].t : Infinity, winEnd = has ? L.items[L.items.length - 1].t : -1;
      if (has && state.pos > winEnd) {
        if (L.ended) { rs.broadcastEnded = true; return; }
        // Some providers freeze the final sliding window instead of closing it.
        // Re-resolve the source through LiveSession, preserving the last VK position.
        if (!stalledAt) stalledAt = Date.now();
        if (Date.now() - stalledAt >= 45000) throw new Error('Поток VK не обновляется.');
        state.live = true;
        await sleep(1000);
        continue;
      }
      stalledAt = 0;
      let t = state.pos, buf = await getSeg(t);
      if (!buf && state.relativeNext != null && state.relativeNext !== t) {
        t = state.relativeNext;
        buf = await getSeg(t);
      }
      if (!buf && t > 0) {
        for (const dt of [40, -40, 80, -80, 33, -33, 67, -67, 20, -20, 120, -120]) {
          if (state.pos + dt <= 0) continue;
          buf = await getSeg(state.pos + dt);
          if (buf) { t = state.pos + dt; break; }
        }
      }
      if (!buf && state.pos === 0) throw new Error('VK не отдал начало трансляции. Повторите подключение или снимите галочку «С начала трансляции».');
      if (!buf) throw new Error('VK не отдал архивный фрагмент на отметке ' + (state.pos / 1000).toFixed(3) + ' с.');
      const known = has && L.items.find(item => item.t === t);
      const timing = known ? null : videoTiming(buf);
      const duration = known?.d || timing?.duration || 2000;
      state.relativeNext = t + duration;
      // Звук может начаться раньше картинки. Следующий сегмент VK назван
      // по концу видео на шкале эфира, включая задержку первого кадра.
      const anchored = timing && Math.abs(timing.start - t) < duration;
      state.pos = anchored ? timing.start + duration : state.relativeNext;
      state.live = has && state.pos >= winStart;
      if (onProgress && Date.now() - lastProg > 1000) { lastProg = Date.now(); onProgress({ pos: state.pos, total: state.total, live: state.live }); }
      yield buf;
    }
  }
  const rs = Readable.from(gen(), { objectMode: false, highWaterMark: 4 });
  rs.stopFeed = () => { stopped = true; rs.destroy(); };
  return rs;
}

function tsDurationMs(buf) { return videoTiming(buf)?.duration || 0; }

module.exports = { tsDurationMs, parseVkList, probe, createStream };
