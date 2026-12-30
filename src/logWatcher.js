// Follows Client.txt, the log the game writes: levels, areas, deaths, passive points and logins.
// The file is opened for reading, only for the time of one read.

'use strict';

const EventEmitter = require('events');
const fs = require('fs');
const { join } = require('path');

// ---------- the lines ----------
// A line of the game: date, time, two numbers, [LEVEL Client n], then the text. A chat line has the channel sign and the name of
// the player after that bracket. Every pattern starts at the bracket, so a text in the chat is read as nothing.
const LEVEL_RE = /^[^\]]*\] : (.+?) \(([^)]+)\) is now level (\d+)/; // name, class or ascendancy, level
const DEATH_RE = /^[^\]]*\] : (\S+) has been slain\./;
// An area change has one of two forms: a sentence with "You have entered", or since version 1.0 a [SCENE] line with the name of the area.
const ZONE_RE = /^[^\]]*\] (?:: You have entered (.+?)\.?\s*$|\[SCENE\] Set Source \[(?!\(null\))(.+?)\])/;
const AREA_RE = /^[^\]]*\] Generating level (\d+) area "([^"]+)"/; // its level. The zone line with the name follows
const PASSIVE_RE = /^[^\]]*\] Successfully (allocated|unallocated) passive skill id: ([^,]+), name: (.+?)\s*$/;
const LOGIN_RE = /^[^\]]*\] Async connecting to \S*\.login\.pathofexile/; // the character list is read again
const PARTY_RE = /^[^\]]*\] : (\S+) has (?:joined|left) the area\./;  // another player
const STAMP_RE = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d):(\d\d)/;
const OPENED_RE = /^\S+ \S+ \*{5} LOG FILE OPENING \*{5}/; // the first line of a game start: date, time, this text

// [event, pattern, fields of the event, with fresh]. The first pattern that fits a line gives its event.
// fresh: true when no earlier run of the program has read the line.
const RULES = [
  ['session', OPENED_RE, () => ({}), false],
  ['death', DEATH_RE, (m) => ({ name: m[1] }), false],
  ['party', PARTY_RE, (m) => ({ name: m[1] }), true],
  ['level', LEVEL_RE, (m) => ({ name: m[1], cls: m[2], level: Number(m[3]) }), true],
  ['area', AREA_RE, (m) => ({ level: Number(m[1]), id: m[2] }), true],
  ['zone', ZONE_RE, (m) => ({ zone: m[1] || m[2] }), false],
  ['passive', PASSIVE_RE, (m) => ({ kind: m[1], id: m[2].trim(), name: m[3] }), true],
  ['login', LOGIN_RE, () => ({}), false]
];

// ---------- the place of the log ----------
const inGame = (...folders) => join(...folders, 'logs', 'Client.txt');
const inSteam = (library) => inGame(library, 'steamapps', 'common', 'Path of Exile 2');
const CANDIDATES = [
  inSteam('C:\\Program Files (x86)\\Steam'),
  inSteam('C:\\Program Files\\Steam'),
  ...['D', 'E', 'F'].map((drive) => inSteam(drive + ':\\SteamLibrary')),
  inGame('C:\\Program Files (x86)', 'Grinding Gear Games', 'Path of Exile 2'),
  inGame('C:\\Program Files', 'Epic Games', 'PathOfExile2')
];
const statOf = (file) => { try { const s = fs.statSync(file); return s.isFile() ? s : null; } catch (_) { return null; } };

// The path the user typed: the file, or a folder that holds it. Quotes around it are left out. A typed path with no log
// gives null, so no other log is read in its place. With no typed path: the log of the usual places that was written last. An older
// copy of the game can stay on another drive.
function findLog(preferred) {
  const typed = String(preferred || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (typed) return [typed, join(typed, 'Client.txt'), inGame(typed)].find(statOf) || null;
  let newest = null, time = -1;
  for (const file of CANDIDATES) {
    const s = statOf(file);
    if (s && s.mtimeMs > time) { newest = file; time = s.mtimeMs; }
  }
  return newest;
}

// ---------- reading ----------
const EVERY = 1000;            // ms from one look at the log to the next
const PIECE = 8 * 1024 * 1024; // bytes of one read
const BACK = 4 * 1024 * 1024;  // bytes read again at a start
const AGAIN = 5000;            // ms to the next try when the log is missing or another program holds it
const HEAD = 160;              // bytes at the start of the log that tell one log from another
const MISSED = 5;              // polls in a row that failed: the status says so

const textOf = (e) => String((e && e.message) || e);

// Opens a file for one piece of work. It is closed after an error too.
function withFile(file, work) {
  const fd = fs.openSync(file, 'r');
  try { return work(fd); } finally { fs.closeSync(fd); }
}
const readHead = (file) => withFile(file, (fd) => { const b = Buffer.alloc(HEAD); return b.toString('utf8', 0, fs.readSync(fd, b, 0, HEAD, 0)); });
// The start of the first whole line at or after a place in the file.
function lineStart(file, at) {
  if (!(at > 0)) return 0;
  return withFile(file, (fd) => {
    const b = Buffer.alloc(65536), n = fs.readSync(fd, b, 0, b.length, at - 1), i = b.subarray(0, n).indexOf(10);
    return i < 0 ? at : at + i;
  });
}

// Events: 'status' { ok, path, error } when it changes, 'backfilled' after the first read, and one for each kind of line.
// offset: the end of the last line that was read. An unfinished line is read when its line end is there.
// lastTs: the time of the newest line. log(text): the caller sets it, for errors.
class LogWatcher extends EventEmitter {
  constructor() {
    super();
    Object.assign(this, { file: null, offset: 0, lastTs: 0, timer: null, log: null, errors: new Set() });
  }

  // resume: { offset, head }, the place where the last run stopped. The same file goes on from there, whatever its size.
  // Another file, or no place at all: the last 4 MB are read. full: the whole log.
  start(preferredPath, resume) {
    this.stop();
    Object.assign(this, { wanted: preferredPath, resume: resume || {}, file: null, offset: 0, begun: '', told: '', missed: 0, lastTs: 0 });
    this.first();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  // The first read. When the log is missing or held it is tried again every 5 seconds, from the place it stopped at.
  first() {
    const file = findLog(this.wanted);
    let why = '', done = null;
    if (file) try { done = this.catchUp(file); } catch (e) { why = textOf(e); }
    if (!done) {
      this.tell(Object.assign({ ok: false, path: file || this.wanted || null }, why ? { error: why } : {}));
      this.timer = setTimeout(() => this.first(), AGAIN);
      return;
    }
    this.timer = setInterval(() => this.poll(), EVERY);
    this.tell({ ok: true, path: file });
    this.emit('backfilled', done);
  }

  // Reads the log up to its present end. The lines before news were read by an earlier run, the lines from there on are fresh.
  catchUp(file) {
    const { size } = fs.statSync(file);
    if (this.begun !== file) {
      this.head = readHead(file);
      Object.assign(this, this.place(file, size), { begun: file });
    }
    this.file = file;
    const from = this.offset;
    this.fresh = false;
    this.readRange(from, Math.min(this.news, size), true);
    this.fresh = this.news < Infinity;
    this.readRange(this.offset, size, true);
    this.fresh = false;
    return { from, size };
  }

  // Where the first read starts (offset), and where the lines start that no earlier run has read (news).
  place(file, size) {
    const r = this.resume;
    const short = r.head && Buffer.byteLength(r.head) < HEAD; // saved while the log was shorter than its head
    const same = !!r.head && (short ? this.head.startsWith(r.head) : r.head === this.head) && r.offset <= size;
    let offset = r.full ? 0 : Math.max(0, size - BACK);
    if (same) offset = Math.min(offset, r.offset);
    return { offset: lineStart(file, offset), news: same ? r.offset : Infinity };
  }

  // The status goes out when it changed.
  tell(s) {
    const k = JSON.stringify(s);
    if (k === this.told) return;
    this.told = k;
    this.emit('status', s);
  }

  // The lines since the last look. A log that is shorter than before was emptied or is a new one: it is read from its start.
  poll() {
    try {
      const { size } = fs.statSync(this.file), again = size < this.offset;
      if (again) this.offset = 0;
      if (again || Buffer.byteLength(this.head) < HEAD) this.head = readHead(this.file);
      this.readRange(this.offset, size, false);
      this.missed = 0;
      this.tell({ ok: true, path: this.file });
    } catch (e) {
      if (++this.missed === MISSED) this.tell({ ok: false, path: this.file, error: textOf(e) });
    }
  }

  // Reads the whole lines from one place to another, in 8 MB pieces, so a very large log never needs one huge buffer.
  // offset moves on before the lines of a piece are handled: no line is handled twice.
  readRange(from, to, backfill) {
    if (to - from <= 0) return;
    withFile(this.file, (fd) => {
      const buf = Buffer.alloc(Math.min(PIECE, to - from));
      for (let pos = from; pos < to; pos = this.offset) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, to - pos), pos);
        let end = n > 0 ? buf.lastIndexOf(10, n - 1) + 1 : 0;
        if (!end && n === PIECE) end = n; // a piece with no line end is left out
        if (!end) return;
        this.offset = pos + end;
        for (const line of buf.toString('utf8', 0, end).split(/\r?\n/)) if (line) this.one(line, backfill);
      }
    });
  }

  // An error in the work on a line ends that line only. Each error text is reported once.
  one(line, backfill) {
    try { this.handle(line, backfill); }
    catch (e) {
      const what = textOf(e);
      if (this.errors.has(what)) return;
      this.errors.add(what);
      if (this.log) this.log('game log line not handled: ' + ((e && e.stack) || e));
    }
  }

  // Sends the event of one line. backfill: the line is from the first read. A line with no time counts as written now.
  handle(line, backfill) {
    const t = STAMP_RE.exec(line);
    let ts = Date.now();
    if (t) {
      const [year, month, day, hour, minute, second] = t.slice(1).map(Number);
      ts = this.lastTs = new Date(year, month - 1, day, hour, minute, second).getTime();
    }
    for (const [event, pattern, fields, withFresh] of RULES) {
      const m = pattern.exec(line);
      if (!m) continue;
      this.emit(event, Object.assign(fields(m), { ts, backfill }, withFresh ? { fresh: !backfill || !!this.fresh } : {}));
      return;
    }
  }
}

module.exports = { LogWatcher, findLog, CANDIDATES, LEVEL_RE, ZONE_RE, PASSIVE_RE, DEATH_RE };
