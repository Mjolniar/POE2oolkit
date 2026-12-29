'use strict';
// File saves that cannot leave a half-written file.
//   writeText(file, text, opt)   writes "<file>.tmp", then renames it over the file.
//     opt.backup false: no backup. opt.wait: ms to wait for a file that another program holds, 0 without it.
//     opt.sync false: the save does not wait for the disk. For a file that the program can make again: it is whole after a stop of the program
//     at any point, and a power loss in the first seconds after the save can leave it empty. Data of the user keeps the wait.
//   readJson(file, note, opt)    reads the file. "<file>.tmp" is read when it is whole and newer: a save got as far as that and could not
//                                replace the file. When the file is missing or cannot be used, the newer one of "<file>.tmp" and
//                                "<file>.bak" is read.
//     note(message)  called when another file was used
//     opt.valid(j)   false for data of another shape: the file counts as damaged
//     opt.wait       ms to wait for a file that another program holds. Without it WAIT
//     opt.keep       the name of the data in a text ("settings file"). The file is then never written over unread: it is copied to
//                    "<name>-unreadable-<date>.json" first, and faults() has a line about it
//   makeSaver({ file, name, text, log, changed, opt }) -> { save(), flush() }   a save that fails is tried again after 5 seconds
//     name: as opt.keep. text() -> the text of the file. log(message). changed(): a save failed, or the first one after it is done
//     opt: for writeText. flush(): the last try at the end of the program. It waits up to 1.5 seconds for a held file
//   faults()                     [{ file, text }], one for each file with opt.keep that was not read or not saved
// Backup: the first save of a file after the program starts copies the old file to "<file>.bak" when the old
// file parses as JSON. The backup is the file as it was at the last program start.
const fs = require('fs');
const path = require('path');

const WAIT = 1000;
const STEP = 50;
const HELD = /^(?:EBUSY|EPERM|EACCES)$/;
const backed = new Set();
const kept = new Map(); // file -> { name, how, copy, open, newest }. open: the file has no copy yet, so nothing is saved over it. newest: "<file>.tmp" was read
const unsaved = new Map(); // file -> { name, why }

const nap = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (_) { const end = Date.now() + ms; while (Date.now() < end); } };
const isData = (j) => !!j && typeof j === 'object';
// Runs a file call again while another program holds the file, for a limited time.
function patient(run, wait) {
  for (const end = Date.now() + wait; ;) {
    try { return run(); } catch (e) { if (!HELD.test((e && e.code) || '') || Date.now() >= end) throw e; nap(STEP); }
  }
}

// Copies a file that was not read. A copy with the same bytes is not made twice. Returns the name of the copy.
function copyAway(file) {
  const now = fs.readFileSync(file), dir = path.dirname(file), head = path.basename(file).replace(/\.json$/, '') + '-unreadable-';
  const old = fs.readdirSync(dir).find((f) => f.startsWith(head) && (() => { try { return fs.readFileSync(path.join(dir, f)).equals(now); } catch (_) { return false; } })());
  if (old) return old;
  const base = head + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  let name = base + '.json';
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++) name = base + '-' + i + '.json';
  fs.writeFileSync(path.join(dir, name), now, { flag: 'wx' });
  return name;
}
function keep(k, file) {
  if (!k || !k.open) return;
  if (fs.existsSync(file)) k.copy = copyAway(file);
  k.open = false;
}

function writeText(file, text, opt) {
  const o = opt || {}, k = kept.get(file);
  // The text is on the disk before the next step: a power loss leaves the old file or the new one. opt.sync false leaves this out.
  const put = (f) => { const fd = fs.openSync(f, 'w'); try { fs.writeFileSync(fd, text); if (o.sync !== false) try { fs.fsyncSync(fd); } catch (_) { /* a drive without it */ } } finally { fs.closeSync(fd); } };
  const tmp = file + '.tmp';
  try {
    try { keep(k, file); } // no copy: the save fails and the file stays as it is
    catch (e) { if (k.newest) put(tmp); throw e; } // the data is newer than the file, and the next start reads it
    if (o.backup !== false && !backed.has(file)) {
      backed.add(file);
      try { if (isData(JSON.parse(fs.readFileSync(file, 'utf8')))) fs.copyFileSync(file, file + '.bak'); } catch (_) { /* no file yet or unreadable: an older backup stays */ }
    }
    put(tmp);
    try { patient(() => fs.renameSync(tmp, file), o.wait || 0); }
    catch (_) {
      // Another program holds the file (virus scan, sync tool): write it in place. A stop in the middle leaves the .tmp file for readJson.
      put(file);
      try { fs.unlinkSync(tmp); } catch (_e) { /* left for the next save */ }
    }
    unsaved.delete(file);
  } catch (e) {
    if (o.keep || k) unsaved.set(file, { name: o.keep || k.name, why: HELD.test((e && e.code) || '') ? 'another program holds ' + path.basename(file) : String((e && e.message) || e) });
    throw e;
  }
}

function readJson(file, note, opt) {
  const o = opt || {}, wait = o.wait == null ? WAIT : o.wait;
  const read = (f) => {
    const j = JSON.parse(patient(() => fs.readFileSync(f, 'utf8'), wait));
    if (o.valid && !(isData(j) && o.valid(j))) throw new Error('its content has another shape');
    return j;
  };
  const tmp = file + '.tmp', time = (f) => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } }, spare = (f) => { try { return read(f); } catch (_) { return null; } };
  const say = (t) => { try { if (note) note(t); } catch (_) { /* log only */ } };
  try {
    const j = read(file), next = time(tmp) > time(file) ? spare(tmp) : null;
    if (next) say('read ' + tmp + ': it is newer than the file');
    return next || j;
  } catch (e) {
    const gone = !!e && e.code === 'ENOENT', k = gone || !o.keep ? null : { name: o.keep, how: HELD.test(e.code || '') ? 'is held by another program' : 'could not be read', copy: '', backup: '', open: true };
    if (k) {
      kept.set(file, k);
      if (k.how === 'could not be read') try { keep(k, file); } catch (_) { /* the next save tries again */ }
    }
    const last = time(tmp) > time(file + '.bak') ? spare(tmp) : null, j = last || spare(file + '.bak');
    if (!j) throw e;
    backed.add(file); // the unreadable file must not replace the backup
    if (k) k.newest = !!last && time(tmp) > time(file);
    if (k) k.backup = last ? 'The copy of the last save is in use.' : 'The copy of the last start is in use.';
    say('read ' + (last ? 'the copy of the last save of ' : 'the backup of ') + file + ': ' + ((e && e.message) || e));
    return j;
  }
}

const AGAIN = 5000;
const LAST = 1500;
function makeSaver(s) {
  let timer = null, failed = false;
  const tell = (f, a) => { try { if (f) f(a); } catch (_) { /* log only */ } };
  function save(wait) {
    clearTimeout(timer);
    let why = '';
    try { fs.mkdirSync(path.dirname(s.file), { recursive: true }); writeText(s.file, s.text(), Object.assign({ keep: s.name, wait: wait || 0 }, s.opt)); }
    catch (e) { why = String((e && e.message) || e) || 'unknown'; }
    if (why) { timer = setTimeout(save, AGAIN); timer.unref(); }
    if (!!why === failed) return;
    failed = !!why;
    tell(s.log, s.name + (why ? ' not saved: ' + why : ' saved again'));
    tell(s.changed);
  }
  return { save: () => save(0), flush: () => { if (failed) save(LAST); } };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function faults() {
  const out = [];
  for (const [file, k] of kept) {
    out.push({ file, text: 'The ' + k.name + ' ' + (k.how === 'could not be read' ? k.how : 'was held by another program at the start') + '. ' + (k.backup || 'The program started without it.') +
      (k.copy ? ' The file is kept as ' + k.copy + '.' : '') });
  }
  for (const [file, u] of unsaved) out.push({ file, text: cap(u.name) + ' not saved: ' + u.why + '.' });
  return out;
}

module.exports = { writeText, readJson, makeSaver, faults };
