// Scheduled recording is owned by the main process. The renderer can be minimized.
const { setTimeout: delay } = require('node:timers/promises');

function shouldWait(result) {
  if (['busy', 'url', 'loader', 'disk', 'auth', 'unsupported', 'notlive'].includes(result.kind)) return false;
  return ['upcoming', 'network', 'starting'].includes(result.kind) ||
    /premieres? in|live event will begin|scheduled (?:to|for)|will (?:start|begin)|not currently live|is offline|upcoming|has not started|no video formats|no formats found|ещ[ёе] не начал|начн[её]тся|запланир|не в эфире|скоро начн/i.test(result.error || '');
}

class LiveWait {
  constructor(owner, notify) {
    this.owner = owner;
    this.notify = notify;
    this.controller = new AbortController();
    this.signal = this.controller.signal;
    this.phase = 'waiting';
  }
  cancel() {
    if (this.phase !== 'waiting') return;
    this.controller.abort();
    this.session?.stop();
  }
  async run(start, save, interval = 30000) {
    const cancelled = { ok: false, cancelled: true };
    let result;
    while (!this.signal.aborted) {
      result = await start(this);
      if (this.signal.aborted) return cancelled;
      if (result.ok) break;
      if (!shouldWait(result)) return result;
      this.notify('waiting', result);
      try { await delay(interval, undefined, { signal: this.signal }); }
      catch (err) { if (this.signal.aborted) return cancelled; throw err; }
    }
    if (this.signal.aborted) return cancelled;
    const session = this.session;
    this.phase = 'recording';
    this.notify('recording', result);
    // A very short broadcast can already have ended by the time the player is ready.
    const last = await new Promise(resolve => {
      const check = state => {
        if (!['stopped', 'ended', 'error'].includes(state.state)) return;
        session.off('status', check);
        resolve(state);
      };
      session.on('status', check);
      check(session.status());
    });
    this.phase = 'saving';
    this.notify('saving');
    const saved = await save(result.vod);
    const partial = last.state === 'error';
    if (!saved.ok) return { ...saved, vod: result.vod, dir: result.dir };
    return { ...saved, partial, note: result.note, url: result.url };
  }
}

module.exports = { LiveWait, shouldWait };
