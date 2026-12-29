'use strict';
// The program's global keys. Windows gives a global key to one program: other programs do not receive it while it is
// held here. A key is held only while it has a use.
//   makeHotkeys({ globalShortcut, log }) -> { apply(map), state(), set(id, accel), pause(on), retry() }
// map: { id: { accel, label, run, on } }
//   on      false: the key has no use now
// apply: holds the keys with a use, gives back the others and tries keys again that were taken before.
// state: [{ id, label, accel, state, by }]
//   'ok'     held here
//   'taken'  another program has it, or another key of this list. by: the label of that key, '' for another program
//   'bad'    Electron does not know the key name
//   'off'    no use now, or no key set
// set: gives one key another accelerator until the next apply. A key that is not free: the old one stays.
// retry: tries the keys again that another program has, and no other key. Returns true when one is held now.
// pause: gives every key back while the page waits for a key press. A held key would not reach the page.
function makeHotkeys({ globalShortcut, log }) {
  const note = log || (() => {});
  const held = new Map();  // id -> accelerator registered
  const runs = new Map();  // id -> what the key does
  const noted = new Set(); // failures already in the log
  let map = {}, rows = [], paused = false;

  const wanted = (k) => !!k.accel && k.on !== false;
  function release(id) {
    const accel = held.get(id);
    if (accel == null) return;
    held.delete(id);
    try { globalShortcut.unregister(accel); } catch (_) { /* it was not held */ }
  }
  function take(id, k) {
    if (held.get(id) === k.accel) return 'ok';
    const same = [...held].find(([, a]) => a === k.accel);
    k.by = same ? (map[same[0]] || {}).label || same[0] : '';
    let st = 'taken';
    if (!same) {
      try {
        const ok = globalShortcut.register(k.accel, () => { note('hotkey ' + k.accel); const run = runs.get(id); if (run) run(); });
        if (ok !== false && globalShortcut.isRegistered(k.accel)) { held.set(id, k.accel); st = 'ok'; }
      } catch (_) { st = 'bad'; }
    }
    const key = id + ' ' + k.accel;
    if (st === 'ok') noted.delete(key);
    else if (!noted.has(key)) {
      noted.add(key);
      note('hotkey ' + k.accel + ' (' + k.label + ') ' + (st === 'bad' ? 'is not a key name' : same ? 'is also set for ' + k.by : 'is held by another program'));
    }
    return st;
  }
  function apply(next) {
    map = next;
    if (paused) return rows;
    for (const id of [...held.keys()]) { const k = map[id]; if (!k || !wanted(k) || held.get(id) !== k.accel) release(id); }
    runs.clear();
    for (const [id, k] of Object.entries(map)) runs.set(id, k.run);
    rows = Object.entries(map).map(([id, k]) => { const st = wanted(k) ? take(id, k) : 'off'; return { id, label: k.label, accel: k.accel || '', state: st, by: st === 'taken' ? k.by : '' }; });
    return rows;
  }
  function pause(on) {
    if (paused === !!on) return;
    paused = !!on;
    if (paused) for (const id of [...held.keys()]) release(id); else apply(map);
  }
  function set(id, accel) {
    const k = map[id];
    if (!k) return { ok: false, error: 'No such key.' };
    pause(false);
    const old = map;
    apply(Object.assign({}, map, { [id]: Object.assign({}, k, { accel }) }));
    const { state: st, by } = rows.find((r) => r.id === id) || {};
    if (st === 'ok' || st === 'off') return { ok: true, error: '' };
    apply(old);
    return { ok: false, error: st === 'bad' ? 'This is not a key name.' : by ? by + ' has this key.' : 'Another program has this key.' };
  }
  function retry() {
    let got = false;
    if (!paused) for (const r of rows) if (r.state === 'taken' && !r.by && take(r.id, map[r.id]) === 'ok') { r.state = 'ok'; got = true; }
    return got;
  }
  return { apply, set, pause, retry, state: () => rows.map((r) => Object.assign({}, r)) };
}

module.exports = { makeHotkeys };
