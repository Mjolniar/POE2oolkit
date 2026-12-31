'use strict';
// Tells whether the game runs, for the pace of the 12-hour run (src/craftApp.js).
//   makeGameOpen({ execFile, log, alive, now })
//     look()   a promise, true or false. No process known: the process list of Windows is read (tasklist), at most once in LOOK. A known
//              process is asked by its number with signal 0. That signal reaches no process. The list is read again after AGAIN, because
//              Windows can give the number to another program.
//     open()   the last answer. It is true before the first look and after a list that was not read: the run takes its slower pace then.
// alive, now: optional stand-ins for a test.
const LOOK = 30e3, AGAIN = 10 * 60e3, WAIT = 10e3;
const ARGS = ['/FI', 'IMAGENAME eq PathOfExile*', '/FO', 'CSV', '/NH'];

function pidOf(text) {
  const m = /^"PathOfExile[^"]*","(\d+)"/im.exec(String(text || ''));
  return m ? +m[1] : 0;
}
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; } // EPERM: it is there and belongs to another user
}
function makeGameOpen(o) {
  const now = o.now || (() => Date.now()), alive = o.alive || isAlive;
  let open = true, pid = 0, readAt = -Infinity, reading = null, told = false;
  function read() {
    if (reading) return reading;
    readAt = now();
    reading = new Promise((done) => {
      try { o.execFile('tasklist.exe', ARGS, { windowsHide: true, timeout: WAIT }, (e, out) => done(e ? { error: e.message || String(e) } : { pid: pidOf(out) })); }
      catch (e) { done({ error: (e && e.message) || String(e) }); }
    }).then((r) => {
      reading = null;
      pid = r.pid || 0;
      open = !!(r.error || pid);
      if (r.error && !told) { told = true; o.log('the process list was not read, the 12-hour run takes the pace for an open game: ' + r.error); }
      return open;
    });
    return reading;
  }
  async function look() {
    const age = Math.abs(now() - readAt);
    if (pid && age < AGAIN) {
      if (alive(pid)) return open;
      pid = 0;
      return read();
    }
    return !pid && age < LOOK ? reading || open : read();
  }
  return { look, open: () => open };
}
module.exports = { makeGameOpen, pidOf };
