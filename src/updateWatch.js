'use strict';
// Tells a real file update from a read. Windows raises a change event when a file is only read
// (last access time update), so each event is checked against the file's saved size and write time.
//   makeChangeFilter(root)   changed(file): true for a real change
//   makeRestart(o)           the restart after a change: change()
const fs = require('fs');
const path = require('path');

const SKIP = /(^|[\\/])(node_modules|\.git|logs)([\\/]|$)|state\.json$/i;
const KINDS = /\.(js|html|css|json)$/i;

const watched = (file) => !!file && !SKIP.test(file) && KINDS.test(file);
const stamp = (full) => { try { const s = fs.statSync(full); return s.isFile() ? s.size + ':' + s.mtimeMs : null; } catch (_) { return null; } };

// Returns changed(relativeFile): true when a watched file was written, added or removed since the last call for it.
function makeChangeFilter(root) {
  const seen = new Map();
  const walk = (rel) => {
    let list = [];
    try { list = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const r = rel ? path.join(rel, e.name) : e.name;
      if (SKIP.test(r)) continue;
      if (e.isDirectory()) walk(r);
      else if (watched(r)) seen.set(r.toLowerCase(), stamp(path.join(root, r)));
    }
  };
  walk('');
  return (file) => {
    if (!watched(file)) return false;
    const key = String(file).toLowerCase();
    const now = stamp(path.join(root, file));
    const had = seen.has(key);
    const before = seen.get(key);
    seen.set(key, now);
    if (!had) return now !== null;
    return before !== now;
  };
}

// The restart after a file change. change() is called for each changed file.
//   busy()   what runs now ('price check'), or '' when nothing does
//   run()    restarts the program
// run is called SETTLE after the last change when nothing runs. While something runs, busy is asked again every STEP.
// MAX_WAIT after the first change the restart is made with something still running.
const SETTLE = 2000;
const STEP = 1000;
const MAX_WAIT = 10 * 60000;
function makeRestart({ busy, run, log, clock }) {
  const c = clock || { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) };
  const note = log || (() => {});
  let timer = null, since = 0, what = '', done = false;
  function look() {
    timer = null;
    let now = '';
    try { now = busy() || ''; } catch (e) { note('restart: the busy check failed: ' + ((e && e.message) || e)); }
    const late = c.now() - since >= MAX_WAIT;
    if (now && !late) {
      if (now !== what) { what = now; note('restart waits: ' + now); }
      timer = c.setTimeout(look, STEP);
      return;
    }
    if (now) note('restart after 10 minutes of waiting. Still running: ' + now);
    done = true;
    run();
  }
  return {
    change() {
      if (done) return;
      if (!since) since = c.now();
      c.clearTimeout(timer);
      timer = c.setTimeout(look, SETTLE);
    }
  };
}

module.exports = { makeChangeFilter, watched, makeRestart, SETTLE, STEP, MAX_WAIT };
