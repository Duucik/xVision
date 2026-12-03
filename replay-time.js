// Output offsets are seconds. Stops are stored as fractions of the replay source range.
const replayTime = (() => {
  function parts(rep) {
    const result = [];
    let source = rep.from, elapsed = 0;
    function append(a, b, seconds, stop = null) {
      if (!(seconds > 0)) return;
      result.push({ a, b, start: elapsed, end: elapsed + seconds, stop });
      elapsed += seconds;
    }
    for (const stop of (rep.stops || []).slice().sort((x, y) => x.at - y.at)) {
      if (!(stop.at >= 0 && stop.at <= 1 && stop.dur > 0)) continue;
      const frame = rep.from + (rep.to - rep.from) * stop.at;
      append(source, frame, (frame - source) / rep.speed);
      append(frame, frame, stop.dur, stop);
      source = frame;
    }
    append(source, rep.to, (rep.to - source) / rep.speed);
    return result;
  }

  function locate(rep, offset) {
    const list = parts(rep);
    const part = list.find(x => offset < x.end - 1e-8) || list.at(-1);
    const source = part.stop ? part.a : Math.min(part.b, part.a + Math.max(0, offset - part.start) * rep.speed);
    return { part, source };
  }

  function offsetAt(rep, source) {
    const part = parts(rep).find(x => source <= x.b + 1e-8);
    return part ? part.start + Math.max(0, source - part.a) / rep.speed : parts(rep).at(-1).end;
  }

  // A natural pause holds the frame already on screen. Seeking here makes a slow
  // decoder show earlier footage again. Explicit scrubbing still seeks exactly.
  function pauseAt(media, source, natural) {
    media.pause();
    if (!natural && Math.abs(media.currentTime - source) > 0.0001) media.currentTime = source;
  }

  function start(media, rep, offset) {
    const list = parts(rep);
    const { source, part } = locate(rep, offset);
    const index = list.findIndex(x => x.end === part.end);
    if (Math.abs(media.currentTime - source) > 0.0001) media.currentTime = source;
    media.playbackRate = rep.speed;
    media.muted = true;
    if (part.stop) media.pause(); else media.play().catch(() => {});
    return { list, index, offset, clock: null, speed: rep.speed };
  }

  function tick(media, state, now) {
    if (media.seeking) { state.clock = null; return false; }
    const p = state.list[state.index];
    if (p.stop) state.offset += state.clock === null ? 0 : Math.max(0, now - state.clock) / 1000;
    else state.offset = p.start + Math.max(0, media.currentTime - p.a) / state.speed;
    state.clock = now;
    if (state.offset < p.end - 0.0001 && (p.stop || !media.ended)) return false;
    state.offset = p.end;
    if (state.index === state.list.length - 1) return true;
    const next = state.list[++state.index];
    if (next.stop) media.pause();
    else media.play().catch(() => {});
    return false;
  }
  return { parts, locate, offsetAt, pauseAt, start, tick };
})();
if (typeof module !== 'undefined') module.exports = replayTime;
