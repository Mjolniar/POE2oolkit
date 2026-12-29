'use strict';
// The clipboard helper process (scripts/clipwatch.ps1). It reports clipboard changes, presses the game's copy key and reports presses of the
// left mouse button on the price window.
//   makeClipWatch({ spawn, script, args, onLine, onPress, onState, log, delays }) -> { start(), stop(), state(), say(text) }
// A helper that ends while it is wanted starts again after 2, 10 and 60 seconds, then every 60 seconds. A helper that
// ran for a minute or longer counts as a good start: the delays begin again at 2 seconds. A helper that gives no
// ready line in 10 seconds is stopped.
//   args()       arguments after the script name, read at each start
//   onLine(t)    one output line. "ready" is not passed on: it is the state 'ready'
//   onPress(p)   the line "press 762 253 1798473779152 16": the left mouse button went down on the price window. p: { x, y, at, gap }. x, y: the
//                place on the screen in physical pixels. at: the time of the look that saw it, gap: ms since the look before
//   onState(s)   the state changed
//   label()      what stands still while the helper is down, for the state's text
// say(text): one line for the helper. "back": the game window gets the keyboard back. false: the helper does not run
// state(): { state, up, down, restartAt, fails, code, text }
//   state      'off' not wanted, 'starting', 'ready', 'waiting' ended and starts again at restartAt
//   down       the helper ended and has not answered since. The clipboard poll runs in this time.
const DELAYS = [2000, 10000, 60000];
const READY_WAIT = 10000;
const GOOD_RUN = 60000;
const END_WAIT = 1500;   // a stopped helper gets this long to end by itself
const LOG_FIRST = 5;     // restarts in a row that are each written to the log. After that one in 30 is.

function makeClipWatch(o) {
  const delays = o.delays && o.delays.length ? o.delays : DELAYS;
  const clock = o.clock || { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) };
  const log = o.log || (() => {});
  const label = o.label || (() => 'Copy key');
  let wanted = false, proc = null, now = 'off', fails = 0, code = null;
  let readyAt = 0, restartAt = 0, readyTimer = null, restartTimer = null;

  function state() {
    const secs = Math.max(1, Math.ceil((restartAt - clock.now()) / 1000));
    const down = fails > 0 && now !== 'ready' && now !== 'off';
    return {
      state: now, up: now === 'ready', down, restartAt: now === 'waiting' ? restartAt : 0, fails, code,
      text: !down ? '' : now === 'waiting' ? label() + ' stopped. Restart in ' + secs + ' s.' : label() + ' stopped. The helper is starting.'
    };
  }
  function set(s) { now = s; if (o.onState) o.onState(state()); }
  const quiet = () => fails > LOG_FIRST && fails % 30 !== 0;

  // The helper p ended, or it did not start.
  function ended(p, what) {
    if (p !== proc) return;
    proc = null;
    clock.clearTimeout(readyTimer);
    if (!wanted) return;
    if (readyAt && clock.now() - readyAt >= GOOD_RUN) fails = 0;
    readyAt = 0;
    const ms = delays[Math.min(fails, delays.length - 1)];
    fails++;
    restartAt = clock.now() + ms;
    if (!quiet()) log('clipboard watcher ' + what + '. Restart in ' + Math.round(ms / 1000) + ' s');
    clock.clearTimeout(restartTimer);
    restartTimer = clock.setTimeout(() => { restartTimer = null; launch(); }, ms);
    set('waiting');
  }

  function launch() {
    if (!wanted || proc) return;
    let p;
    try {
      p = o.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', o.script].concat(o.args ? o.args() : []), { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch (e) { proc = null; readyAt = 0; ended(null, 'did not start: ' + ((e && e.message) || e)); return; }
    proc = p;
    readyAt = 0;
    set('starting');
    readyTimer = clock.setTimeout(() => {
      if (p !== proc) return;
      if (!quiet()) log('clipboard watcher gave no ready line');
      try { p.kill(); } catch (_) { /* it has ended */ }
    }, READY_WAIT);
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      if (p !== proc) return;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line || p !== proc) continue;
        const at = /^press (-?\d{1,6}) (-?\d{1,6}) (\d{12,14}) (\d{1,4})$/.exec(line);
        if (at) { if (o.onPress) o.onPress({ x: Number(at[1]), y: Number(at[2]), at: Number(at[3]), gap: Number(at[4]) }); continue; }
        if (line !== 'ready') { o.onLine(line); continue; }
        clock.clearTimeout(readyTimer);
        readyAt = clock.now();
        log('clipboard watcher started');
        set('ready');
      }
    });
    p.stdin.on('error', () => {});
    p.on('error', (e) => ended(p, 'error: ' + ((e && e.message) || e)));
    p.on('exit', (c) => { code = c; ended(p, 'ended, code ' + c); });
  }

  return {
    state,
    start() {
      if (wanted) return;
      wanted = true;
      fails = 0;
      launch();
    },
    stop() {
      if (!wanted) return;
      wanted = false;
      clock.clearTimeout(readyTimer);
      clock.clearTimeout(restartTimer);
      restartTimer = null;
      fails = 0;
      readyAt = 0;
      const p = proc;
      proc = null;
      if (p) {
        try { p.stdin.end(); } catch (_) { /* it has ended */ } // the helper ends when this pipe closes
        clock.setTimeout(() => { try { p.kill(); } catch (_) { /* it has ended */ } }, END_WAIT);
      }
      set('off');
    },
    say(text) {
      if (now !== 'ready' || !proc) return false;
      try { proc.stdin.write(text + '\n'); return true; } catch (_) { return false; } // it is ending
    }
  };
}

module.exports = { makeClipWatch, DELAYS, READY_WAIT, GOOD_RUN };
