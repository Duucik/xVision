// Time is always media time, including on a delayed stream or at a different playback rate.
const TagIntervals = (() => {
  function valid(pair) {
    return pair && [pair.before, pair.after].every(n => Number.isInteger(n) && n >= 0 && n <= 60)
      && pair.before + pair.after > 0;
  }
  function read(settings) {
    return new Map(Object.entries(settings || {}).filter(([, pair]) => valid(pair)));
  }
  function range(pair, at, available, live) {
    if (!valid(pair) || !Number.isFinite(at) || !Number.isFinite(available) || available <= 0) return null;
    const time = Math.max(0, Math.min(at, available));
    const start = Math.max(0, time - pair.before);
    const target = time + pair.after;
    const end = Math.min(available, target);
    if (live && target > end) return {start, end, intervalUntil: target};
    return end > start ? {start, end} : null;
  }

  // Never claim frames that haven't been written. Use the same clip id throughout,
  // even when recording is stopped before the full tail becomes available.
  function advance(clips, available, active) {
    let changed = false;
    for (let i = clips.length - 1; i >= 0; i--) {
      const c = clips[i];
      if (!Number.isFinite(c.intervalUntil)) continue;
      const end = Math.min(c.intervalUntil, available);
      if (Number.isFinite(end) && end > c.end) { c.end = end; changed = true; }
      if (!active || c.end >= c.intervalUntil) {
        delete c.intervalUntil;
        if (c.end <= c.start) clips.splice(i, 1);
        changed = true;
      }
    }
    return changed;
  }
  return {read, range, advance};
})();
if (typeof module !== 'undefined') module.exports = TagIntervals;
