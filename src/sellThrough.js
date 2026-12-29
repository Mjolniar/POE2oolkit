'use strict';
// Sell-through log: what becomes of the asks of a price check in the two days after it.
//
// An ask is an unsold offer. The trade site shows no sales. This log stores the listing ids of a check, reads the same
// ids again later and counts how many asks are gone. Results: the chance that an ask at a given price position leaves
// within 24 hours, and the step from the second lowest ask to the day price. src/goneRate.js takes them as further cases (cases).
//
// Reads: 4, 24 and 48 hours after the check, or at the first chance after that. One request holds the ten ids of one
// search. No search is sent. A read is sent only when all of these hold:
//   on() is true, busy() is false (no check of the user waits or runs)
//   the shared limiter has ROOM requests free, and FREE of every time window of the site
//   under HOUR_MAX reads in the last hour and SIX_MAX in the last six hours. The counts are in the file.
//   no refusal of the site in the last PAUSE, and no wait after a read that failed
// A read with no usable answer (no network, an error of the site) stops every read for RETRY. The wait doubles with each
// further failure, up to PAUSE. The searches stay in the log and are read later. A failed read counts as a read.
//
// Tests on the second read of an id:
//   stand    same price. A newer listing time at the same price is a relist: counted in `re`, still unsold
//   cut, raise   another price. The old ask was unsold until then. The listing is followed on at its new ask
//   sold     another seller holds the item
//   removed  the item is listed without a price
//   gone     no entry. Sold or taken down: the answer does not say which
// Sold and taken down are told apart for the whole group: asks at twice the second lowest ask or more are taken as
// unsellable in a day, so their rate of leaving is the rate of taking down. chance() removes that rate.
// No stored answer of the site shows what the entry of a sold item looks like. Read as gone: an empty entry, an
// entry with `gone`, an entry with no listing, a missing id. An answer with no live listing at all gives no result: the
// query id may be out of date. Its search is closed.
//
// The user's own listings and their Sold reports come from src/main/ownListings.js (opt.own). A Sold report is the one
// sure source of a sale. A read of an own listing is passed on to that list.
//
// Seller names are not stored. A salted hash of 8 characters tells sellers apart while a search is followed. It is
// dropped with the finished result.
const crypto = require('crypto');
const fs = require('fs');
const safeFile = require('./safeFile');
const sellPrice = require('./sellPrice');

const HOUR = 3600e3;
const STEPS = [4, 24, 48];     // hours after the check
const EARLY = 0.83;            // a read at this share of a step or later covers it: 20 hours cover the 24 hour read
const LATE = 96;               // hours after the check from which a search is closed without a further read
const IDS = 10;                // ids in one read
const HOUR_MAX = 20;           // reads in one hour
const SIX_MAX = 100;           // reads in six hours
const SPACE = 50e3;            // shortest time between two reads
const FREE = 0.6;              // share of every window of the site that is free before a read
const ROOM = 4;                // requests the limiter has room for before a read
const RETRY = 15 * 60e3;       // no reads after a read with no usable answer. Doubled with each further failure
const PAUSE = 2 * HOUR;        // no reads after a refusal of the site
const OLD_CHECK = 30 * 60e3;   // a check whose listings were read longer ago is not followed
const MIN_EX = 3;              // Exalted Orbs. Cheaper items are not followed
const MIN_SELLERS = 4;         // sellers a search needs, as for a day price
const MIN_NEW = 4;             // new ids a check needs. Ids that are followed already are not added again
const WATCH_MAX = 400;         // searches followed at one time
const DONE_MAX = 5000;         // finished results in the file
const DONE_CUT = 500;          // results moved to the archive when the file is full
const KEEP_DAYS = 45;          // older results move to the archive
const OWN_GAP = 0.1;           // hours. A Sold report this soon after the item was seen unsold says nothing about the time of the sale

// Results of one search are alike: ICC is the measured likeness (listing ages of 2026-12-28, 0.25 to 0.28). Three results of one
// search count as about two, see range.
const ICC = 0.275;
const MIN_ROWS = 67;           // results before a chance is shown, three of a search: 15 points either way at 50%
const MIN_SEARCHES = 22;       // searches they come from
const FIT_ROWS = 149;          // results before the day price step moves: 10 points either way
const FIT_SEARCHES = 50;
const BORROW = 20;             // weight of the wider group, in results, for a group under MIN_ROWS
const TARGET = 0.6;            // wanted chance that an ask at the day price is sold within 24 hours. src/goneRate.js uses it too
const DAY = 24;
const NEAR_DAY = [20, 30];     // a read between these hours settles the 24 hour question

// Price position: the ask adjusted to the item, as a multiple of the second lowest adjusted ask.
const EDGES = [0.7, 0.9, 1.1, 1.5, 2];
const POS_NAMES = ['under 70%', '70 to 90%', '90 to 110%', '110 to 150%', '150 to 200%', '200% and up'];
const LAST = EDGES.length;     // the position that gives the rate of taking down
const BAND_NAMES = ['3 to 20 Ex', '20 Ex to 1 Divine', '1 to 10 Divine', '10 Divine and up'];
// Item groups of priceCheck.CLASSES -> the group results are counted in.
const GROUPS = { weapon: 'weapon', caster: 'weapon', quiver: 'weapon', armour: 'armour', offhand: 'armour', jewellery: 'jewellery', jewel: 'jewel', unique: 'unique', tablet: 'tablet' };
const GROUP_NAMES = { weapon: 'weapons', armour: 'armour', jewellery: 'jewellery', jewel: 'jewels', unique: 'uniques', tablet: 'tablets' };

const FETCH_URL = 'https://www.pathofexile.com/api/trade2/fetch/';

const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// An item class ("Rings"), an item group ("offhand") or a counted group -> the counted group. A unique is 'unique'
// whatever its class, so the caller names it.
function groupOf(name) {
  if (GROUPS[name]) return GROUPS[name];
  const c = (require('./priceCheck').CLASSES || {})[name];
  return (c && GROUPS[c[0]]) || 'other';
}
// Price band of a search from its second lowest ask. divine: Exalted Orbs for one Divine Orb.
function bandOf(ex, divine) {
  const d = divine > 0 ? divine : Infinity;
  return ex < 20 ? 0 : ex < d ? 1 : ex < d * 10 ? 2 : 3;
}
// z = ln(adjusted ask / second lowest adjusted ask) -> index in POS_NAMES.
function posOf(z) {
  const q = Math.exp(z) + 1e-9;
  let i = 0;
  while (i < EDGES.length && q >= EDGES[i]) i++;
  return i;
}
// The query id at the end of a trade search link.
function idOf(url) { return (/\/search\/poe2\/[^/?#]+\/([A-Za-z0-9_-]+)(?:[?#]|$)/.exec(String(url || '')) || [])[1] || ''; }
// "~b/o 5 divine" -> { amount: 5, currency: 'divine' }, or null.
function noteAsk(note) {
  const m = /^~(?:b\/o|price)\s+([\d.]+)\s+([a-z-]+)/i.exec(String(note || '').trim());
  return m && +m[1] > 0 ? { amount: +m[1], currency: m[2].toLowerCase() } : null;
}
// The key of one of the user's items: its copied text without the price note.
function ownKey(text) {
  const t = String(text || '').split(/\r?\n/).filter((l) => !/^Note:/i.test(l)).map((l) => l.trim()).join('\n').replace(/(\n-+)+\s*$/, '').trim();
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
}

// ---------- the statistics ----------
// One result as evidence on the 24 hour question. Hours count from the check.
//   { a, b }   the ask left between a and b hours
//   { h }      the ask was unsold for h hours
//   settled    the read near 24 hours answers the question by itself
// Read in the first 24 hours or shortly after: left within the day. Unsold at 20 hours or later: unsold for the day,
// and what happened after it is not used. The other results use a constant rate of leaving.
// A price change lies between two reads. The old ask counts as unsold up to the middle of that time.
// whole false: the search has no read near 24 hours, or not yet. The asks that left early are known and the ones that stand are open.
// Then nothing is settled and each result keeps its own hours: early ones alone would make the share too high.
function evidence(r, whole) {
  const left = r.out === 'gone' || r.out === 'sold' || (r.out === 'removed' && !r.own);
  const h0 = r.h0 || 0;
  if (whole === false) {
    if (left) return { a: h0, b: r.h1, left: true, settled: false };
    return { h: r.out === 'removed' ? r.h1 : (r.out === 'cut' || r.out === 'raise') && r.h1 > h0 ? (h0 + r.h1) / 2 : h0, settled: false };
  }
  if (h0 >= NEAR_DAY[0]) return { h: h0 <= NEAR_DAY[1] ? h0 : DAY, settled: true };
  if (left) return r.h1 <= NEAR_DAY[1] ? { a: 0, b: Math.max(DAY, r.h1), left: true, settled: true } : { a: h0, b: r.h1, left: true, settled: false };
  if (r.out === 'removed') return { h: Math.min(DAY, r.h1), settled: r.h1 >= NEAR_DAY[0] }; // the user took it down unsold
  if ((r.out === 'cut' || r.out === 'raise') && r.h1 > h0) return { h: Math.min(DAY, (h0 + r.h1) / 2), settled: false };
  return { h: h0, settled: false };
}
// false: the time of the sale is not known. The user reported it while the item was on screen.
const timed = (r) => !(r.own && r.out === 'sold' && r.h1 - (r.h0 || 0) < OWN_GAP);
// ln of the probability of one piece of evidence at a rate of leaving per 24 hours.
function logLik(e, rate) {
  if (!e.left) return -rate * e.h / DAY;
  return -rate * e.a / DAY + Math.log(Math.max(1e-12, 1 - Math.exp(-rate * (e.b - e.a) / DAY)));
}
// The chance of a sale within 24 hours that fits the rows best, at one price position. off: the rate of taking down
// per 24 hours, which acts on every listing but the user's own.
function fitOne(list, off) {
  const sum = (x) => list.reduce((s, r) => s + logLik(r.e, r.own ? x : x + off), 0);
  let lo = 0, hi = 9;
  for (let i = 0; i < 60; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (sum(a) < sum(b)) lo = a; else hi = b; }
  const x = (lo + hi) / 2;
  return x < 1e-6 ? 0 : 1 - Math.exp(-x);
}
// The chance of a sale as a logistic function of z: p = 1 / (1 + exp(-(a + b z))). Returns { a, b }. b is negative:
// a dearer ask sells less often. A weak prior (b about -2, a about 0) keeps a thin group stable.
function fitCurve(list, off) {
  const cost = (a, b) => {
    let s = -Math.pow((b + 2) / 2, 2) / 2 - Math.pow(a / 3, 2) / 2;
    for (const r of list) { const x = Math.log(1 + Math.exp(clamp(a + b * r.z, -30, 30))); s += logLik(r.e, r.own ? x : x + off); }
    return s;
  };
  let a = 0, b = -2, best = cost(a, b), step = 1;
  while (step > 0.004) {
    let moved = false;
    for (const [da, db] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const nb = Math.min(-0.2, b + db);
      const c = cost(a + da, nb);
      if (c > best + 1e-9) { a += da; b = nb; best = c; moved = true; break; }
    }
    if (!moved) step /= 2;
  }
  return { a, b };
}
// 95% interval of a share p of n results (Wilson).
function wilson(p, n) {
  if (!(n > 0)) return [0, 1];
  const z = 1.96, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - w) / d), Math.min(1, (c + w) / d)];
}
// The same for results that come in groups. sizes: results of each search. n counts for less by the likeness inside a search.
function range(p, sizes) {
  const n = sizes.reduce((s, m) => s + m, 0);
  return n ? wilson(p, n / (1 + (Math.max(1, sizes.reduce((s, m) => s + m * m, 0) / n) - 1) * ICC)) : [0, 1];
}
const sizesOf = (list) => { const m = new Map(); for (const r of list) m.set(r.q, (m.get(r.q) || 0) + 1); return [...m.values()]; };

// ---------- the check that is followed ----------
// The second lowest adjusted ask of the ten cheapest sellers, as in sellPrice.dayPrice. 0 with too few sellers.
function secondAsk(rows) {
  const list = sellPrice.bySeller(rows).slice(0, IDS);
  return list.length < MIN_SELLERS ? 0 : list.map((r) => r.adj).sort((a, b) => a - b)[1];
}
// A verdict of priceCheck.appraise as the input of add(). p: the plan. The group is the one behind the figure, v.from,
// and its asks are the ones the day price was made from (priceCheck.figureRows). A verdict without v.from: the group of
// the link. Every ask needs id, amount and currency, and a stored group needs at, the time it was read (readRow in
// src/priceCheck.js). Returns null without them. a2 of the result: the second lowest adjusted ask in Ex, 0 with under
// MIN_SELLERS sellers.
// opt: { ownKey }.
function fromVerdict(p, v, opt) {
  opt = opt || {};
  if (!p || !p.item || !v || !Array.isArray(v.rows)) return null;
  const asksOf = (r) => (r && (r.asks || r.items)) || [];
  const row = v.from >= 0 ? v.rows[v.from] : v.rows.find((r) => r.url && r.url === v.url && asksOf(r).length) || v.rows.find((r) => asksOf(r).length);
  if (!row || (row.cached && !row.at)) return null;
  const ok = (l) => l.id && l.amount > 0 && l.currency && l.ex > 0;
  const rows = require('./priceCheck').figureRows(p, Object.assign({}, row, { asks: asksOf(row).filter(ok), items: (row.items || []).filter(ok) }))
    .map((l) => ({ id: l.id, ex: l.ex, adj: l.adj > 0 ? l.adj : l.ex, hours: l.hours, seller: l.seller, amount: l.amount, currency: l.currency }));
  if (!rows.length) return null;
  const a2 = secondAsk(rows);
  if (row.ownId && opt.ownKey) rows.push({ id: row.ownId, ex: row.ownEx, own: true });
  return {
    queryId: row.queryId || idOf(row.url), at: row.at || 0, a2, cls: p.item.itemClass, group: p.unique ? 'unique' : p.tablet ? 'tablet' : p.group,
    kind: row.kind, total: row.total, figure: v.est, ownKey: opt.ownKey || '', rows
  };
}

// ---------- the log ----------
// o: {
//   file      capture/sell-log.json
//   archive   finished results that left the file, one JSON text per line. Default: "sell-log-archive.jsonl" beside it
//   fetch     (url, init) -> a fetch response
//   limiter   the shared limiter of priceCheck.makeLimiter. share: its share of the site limits (0.7)
//   own       the user's own listings, src/main/ownListings.js: results, sales, mark, stateOf, rev, view
//   on, busy  () -> true or false. No request leaves with on() false or busy() true
//   league, rates   () -> the league name; () -> Exalted Orbs per currency id
//   now, log  () -> milliseconds; (text) -> a line for the program log
//   changed   a save failed, or the first one after it is done
//   timeout   milliseconds for one request
// }
function makeSellLog(o) {
  const file = o.file;
  const archiveFile = o.archive || file.replace(/[^\\/]*$/, 'sell-log-archive.jsonl');
  const now = o.now || Date.now;
  const on = () => { try { return !!(o.on && o.on()); } catch (_) { return false; } };
  const busy = () => { try { return !!(o.busy && o.busy()); } catch (_) { return true; } };
  const league = () => String((o.league && o.league()) || '');
  const rates = () => Object.assign({ exalted: 1 }, (o.rates && o.rates()) || {});
  const log = (t) => { try { if (o.log) o.log('sell-through log: ' + t); } catch (_) { /* log only */ } };
  const own = o.own || { results: () => [], sales: () => [], mark: () => null, stateOf: () => '', rev: () => 0, view: () => ({ listed: [] }) };
  const memo = new Map();
  let ownRev = own.rev(); // the state of the own listings that memo was made from
  const current = () => { if (own.rev() !== ownRev) { memo.clear(); ownRev = own.rev(); } };
  let running = false;
  let last = null; // the last read: { at, did, ... }

  // File: { v, salt, reads: [ms], pause, wait, fails, unread, watch: [search], done: [result] }
  //   pause: no reads before this time after a refusal. wait: the same after fails failed reads in a row
  //   search   { q, at, lg, cls, grp, kind, total, a2, band, step, next, day, rows }
  //     q query id. a2 second lowest adjusted ask, Ex. band see BAND_NAMES. step index in STEPS. next time of its read.
  //     day 1: it has a read between the hours NEAR_DAY.
  //     row    { id, ix, amt, cur, ex, adj, sh, ag, t0, h0, re }
  //       ix listing time. sh seller hash. ag age in hours at the check. t0 time of a new ask. h0 hours from the check
  //       (or t0) to the last read that saw the ask. re relists at the same price. own: the key of an own listing.
  //   result   { id, q, lg, cls, grp, kind, band, z, out, h0, h1, ag, re, at, from, part }
  //     z ln(adjusted ask / a2). out see the top of this file. h1 hours to the first read that did not see the ask.
  //     ag hours from the listing time to the check, null for a changed ask. from the time h0 and h1 count from. part 1: its search was closed without a read near 24 hours, asks of it were open.
  //     later 1: the new ask of a listing that changed its price. The reads lie at other hours from then on.
  //     Results of own listings have own 1, name, amt, cur, ex. They are not in this file.
  const D = { v: 1, salt: '', reads: [], pause: 0, wait: 0, fails: 0, unread: 0, watch: [], done: [] };
  // No stop lasts longer than PAUSE from now. A clock that was set back would make it longer.
  function capStops(t) { D.pause = Math.min(D.pause, t + PAUSE); D.wait = Math.min(D.wait, t + PAUSE); }
  const NAME = 'sell-through log';
  // A save that fails is tried again after 5 seconds.
  const saver = safeFile.makeSaver({
    file, name: NAME, log: o.log, changed: o.changed,
    text: () => JSON.stringify(Object.assign({ note: 'Sell-through log of the overlay (src/sellThrough.js). Asks of price checks, read again after 4, 24 and 48 hours. An ask that is gone was sold or taken down.' }, D))
  });
  function load() {
    let j = null;
    // A file that is damaged or held by another program is copied before the first save (src/safeFile.js, keep).
    try { j = safeFile.readJson(file, log, { keep: NAME }); }
    catch (_) { if (fs.existsSync(file)) log('the file could not be read, a new one is started'); }
    const list = (a, ok) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object' && ok(x)) : []);
    if (j && typeof j === 'object') {
      D.salt = typeof j.salt === 'string' ? j.salt : '';
      D.reads = (Array.isArray(j.reads) ? j.reads : []).filter((x) => x > 0 && x <= now());
      D.pause = j.pause > 0 ? j.pause : 0;
      D.wait = j.wait > 0 ? j.wait : 0;
      D.fails = j.fails > 0 ? j.fails : 0;
      capStops(now());
      D.unread = j.unread > 0 ? j.unread : 0;
      D.watch = list(j.watch, (w) => w.q && w.at > 0 && w.a2 > 0 && Array.isArray(w.rows));
      for (const w of D.watch) w.rows = list(w.rows, (r) => typeof r.id === 'string' && r.id);
      D.done = list(j.done, (r) => r.id && r.out && r.at > 0 && !r.own);
    }
    if (!D.salt) D.salt = crypto.randomBytes(8).toString('hex');
  }
  load();
  const hash = (name) => (name ? crypto.createHash('sha1').update(D.salt + '|' + name).digest('hex').slice(0, 8) : '');

  function toArchive(rows) {
    try { fs.mkdirSync(require('path').dirname(archiveFile), { recursive: true }); fs.appendFileSync(archiveFile, rows.map((r) => JSON.stringify(r) + '\n').join('')); return true; }
    catch (e) { log('the archive was not written: ' + ((e && e.message) || e)); return false; }
  }
  // Results leave the file only after they are in the archive.
  function trim(t) {
    const old = D.done.filter((r) => t - r.at > KEEP_DAYS * DAY * HOUR);
    const rest = old.length ? D.done.filter((r) => t - r.at <= KEEP_DAYS * DAY * HOUR) : D.done;
    const max = o.doneMax || DONE_MAX;
    if (rest.length > max) old.push(...rest.slice(0, rest.length - max + Math.min(DONE_CUT, max >> 1)));
    if (!old.length || !toArchive(old)) return;
    const gone = new Set(old);
    D.done = D.done.filter((r) => !gone.has(r));
    memo.clear();
  }
  function save() {
    const t = now();
    trim(t);
    D.reads = D.reads.filter((x) => x <= t && t - x < 6 * HOUR);
    saver.save();
  }

  // ----- one listing seen again -----
  const hoursOf = (w, row, t) => Math.max(0, (t - (row.t0 || w.at)) / HOUR);
  function resultOf(w, row, out, h1, t) {
    const r = { id: row.id, q: w.q, lg: w.lg, cls: w.cls, grp: w.grp, kind: w.kind, band: w.band, z: r3(Math.log(row.adj / w.a2)), out, h0: r2(row.h0 || 0), h1: h1 == null ? null : r2(h1), ag: row.ag == null || row.t0 ? null : row.ag, at: t, from: row.t0 || w.at };
    if (row.re) r.re = row.re;
    if (row.t0) r.later = 1;
    return r;
  }
  function finish(w, row, out, h1, t) {
    const r = resultOf(w, row, out, h1, t);
    D.done.push(r);
    memo.clear();
    return r;
  }
  // The asks that stand in a search that is still followed, as results so far. Without them the ones that left would count alone until
  // the search is closed: 249 of 249 gone in the first two days of a made-up market with 50% a day.
  const standing = (t) => [].concat(...D.watch.map((w) => w.rows.filter((row) => !row.own && row.h0 > 0).map((row) => resultOf(w, row, 'stand', null, t))));
  // seen: { gone } or { price: { amt, cur } | null, ix, sh }. Returns the outcome. The row leaves its search on
  // 'sold', 'removed' and 'gone'.
  function observe(w, row, seen, t) {
    const h = hoursOf(w, row, t);
    if (h < (row.h0 || 0)) return 'stand'; // older than what is known
    const taken = !seen.gone && row.sh && seen.sh && seen.sh !== row.sh;
    const out = seen.gone ? 'gone' : taken ? 'sold' : !seen.price ? 'removed' : null;
    if (row.own) { // the user's own listing. Its result comes from the user
      own.mark(row.own, out ? { left: t } : { seen: t });
      if (!out) row.h0 = h;
      return out || 'stand';
    }
    if (out) { finish(w, row, out, h, t); return out; }
    if (seen.price.amt === row.amt && seen.price.cur === row.cur) {
      row.h0 = h;
      memo.clear();
      if (seen.ix > (row.ix || 0) + 60e3) { row.re = (row.re || 0) + 1; row.ix = seen.ix; }
      return 'stand';
    }
    const rate = rates()[seen.price.cur];
    const ex = rate > 0 ? seen.price.amt * rate : 0;
    const same = seen.price.cur === row.cur;
    if (!same && !ex) { row.dead = true; finish(w, row, 'cut', h, t); return 'cut'; } // a currency with no rate: not followed on
    const factor = same ? seen.price.amt / row.amt : ex / row.ex;
    const dir = factor < 1 ? 'cut' : 'raise';
    finish(w, row, dir, h, t);
    Object.assign(row, { amt: seen.price.amt, cur: seen.price.cur, ex: r2(row.ex * factor), adj: r2(row.adj * factor), ix: seen.ix || row.ix, t0: t, h0: 0 });
    delete row.re;
    return dir;
  }
  const LEAVES = new Set(['gone', 'sold', 'removed']);
  function close(w, t) {
    if (!w.day && w.rows.some((r) => !r.own)) for (const r of D.done) if (r.q === w.q && r.at >= w.at) r.part = 1;
    memo.clear();
    for (const row of w.rows) {
      if (row.own) continue;
      if (row.h0 > 0) { const r = finish(w, row, 'stand', null, t); if (!w.day) r.part = 1; } else if (!row.t0) D.unread++; // t0: its old ask has a result
    }
    w.rows = [];
    D.watch = D.watch.filter((x) => x !== w);
  }
  // Searches whose time is over. No request.
  function expire(t) {
    let n = 0;
    for (const w of D.watch.slice()) { // an own listing that has ended is not read any more
      const all = w.rows.length;
      w.rows = w.rows.filter((r) => !r.own || !/^(sold|removed)$/.test(own.stateOf(r.own)));
      if (w.rows.every((r) => r.own && own.stateOf(r.own) !== 'listed')) w.rows = [];
      if (w.rows.length < all) n++;
    }
    for (const w of D.watch.slice()) if (!w.rows.length || t - w.at > LATE * HOUR) { close(w, t); n++; }
    if (n) save();
  }

  // ----- a new check -----
  // c: {
  //   queryId or url, at (when the listings were read, ms), cls, group, kind, total,
  //   figure (the shown figure in Ex, checks under MIN_EX are not followed),
  //   rows: [{ id, amount, currency, ex, adj, hours or ix, seller, own }]    ex, adj: Exalted Orbs
  //   ownKey: the key of the user's listing, for the row with own
  // }
  // Returns { added, seen, reason }. seen: ids of an earlier check that this check read again, at no cost.
  function add(c) {
    const no = (reason, seen) => ({ added: 0, seen: seen || 0, reason });
    if (!on()) return no('off');
    if (!c || !Array.isArray(c.rows)) return no('no listings');
    const q = c.queryId || idOf(c.url);
    if (!q) return no('no query id');
    const t = now();
    const at = c.at > 0 ? Math.min(c.at, t) : t;
    if (t - at > OLD_CHECK) return no('old');
    const usable = c.rows.filter((r) => r && r.id && (r.own || (r.amount > 0 && r.currency && r.ex > 0)));
    const list = sellPrice.bySeller(usable).slice(0, IDS); // one listing per seller, cheapest first, without the own one
    // Free reads: ids that an earlier search follows.
    const live = new Map();
    for (const w of D.watch) for (const row of w.rows) live.set(row.id, { w, row });
    let seen = 0;
    const fresh = [];
    for (const r of list) {
      const hit = live.get(String(r.id));
      const ix = r.ix > 0 ? r.ix : r.hours != null ? Math.round(at - r.hours * HOUR) : 0;
      if (!hit) { fresh.push(Object.assign({}, r, { ix })); continue; }
      const out = observe(hit.w, hit.row, { price: { amt: +r.amount, cur: r.currency }, ix, sh: hash(r.seller) }, at);
      if (LEAVES.has(out) || hit.row.dead) hit.w.rows = hit.w.rows.filter((x) => x !== hit.row);
      seen++;
    }
    const end = (reason) => { if (seen) save(); return no(reason, seen); };
    const a2 = secondAsk(list);
    if (!a2) return end('few');
    if ((c.figure > 0 ? c.figure : a2) < MIN_EX) return end('cheap');
    if (fresh.length < MIN_NEW) return end('known');
    if (D.watch.length >= WATCH_MAX) return end('full');
    const mine = c.ownKey ? usable.find((r) => r.own) : null;
    const rows = fresh.slice(0, mine ? IDS - 1 : IDS).map((r) => ({ id: String(r.id), ix: r.ix, amt: +r.amount, cur: String(r.currency), ex: r2(r.ex), adj: r2(r.adj), sh: hash(r.seller), ag: r.ix ? r2((at - r.ix) / HOUR) : null, h0: 0 }));
    if (mine) rows.push({ id: String(mine.id), own: String(c.ownKey), h0: 0 });
    D.watch.push({ q, at, lg: league(), cls: String(c.cls || ''), grp: groupOf(c.group || c.cls), kind: String(c.kind || ''), total: c.total || 0, a2: r2(a2), band: bandOf(a2, rates().divine), step: 0, next: at + STEPS[0] * HOUR, rows });
    save();
    return { added: rows.length, seen, reason: '' };
  }

  // ----- the reads -----
  // Searches whose read is due. The 24 hour read comes first: it answers the question by itself. Then the 48 hour
  // read, then the 4 hour read. The one that waits longest goes first among equals.
  const ORDER = [2, 0, 1];
  function due(t) {
    t = t == null ? now() : t;
    return D.watch.filter((w) => w.next <= t && w.rows.length).sort((a, b) => ORDER[a.step] - ORDER[b.step] || a.next - b.next);
  }
  // A time after now comes from a clock that was set back since. It is not counted.
  const readsIn = (t, ms) => D.reads.filter((x) => x <= t && t - x < ms).length;
  function hasRoom() {
    const L = o.limiter;
    if (!L) return false;
    if (L.next && L.next('fetch') > 0) return false;
    if (L.room && L.room('fetch') < ROOM) return false;
    const s = L.snapshot ? L.snapshot() : null;
    const k = s && s.kinds && s.kinds.fetch;
    if (!k) return true;
    for (const [limit, secs] of k.rules || []) {
      const allowed = Math.max(1, Math.floor(limit * (o.share || 0.7)));
      const used = (k.own || []).filter((x) => s.at - x < secs * 1000).length + (s.at - k.seen < secs * 1000 ? +(k.extra || {})[secs] || 0 : 0);
      if (used > allowed * (1 - FREE)) return false;
    }
    return true;
  }
  // One listing read. Returns { list } (the answer's entries), or { skipped }, { limited }, { refused }, { failed }.
  async function ask(ids, q) {
    const w = await o.limiter.take('fetch', 0, { alive: () => on() && !busy() });
    if (w !== 0) return { skipped: true };
    D.reads.push(now());
    let res;
    try {
      const init = { headers: { 'User-Agent': require('./priceCheck').UA, Accept: 'application/json' } };
      if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(o.timeout || 30000);
      res = await o.fetch(FETCH_URL + ids.join(',') + '?query=' + encodeURIComponent(q) + '&realm=poe2', init);
    } catch (_) { return { failed: true }; }
    o.limiter.note('fetch', res.headers);
    if (res.status === 429) {
      const secs = +(res.headers.get('retry-after') || 0) || 60;
      o.limiter.block('fetch', secs);
      return { limited: secs };
    }
    let body = null;
    try { body = await res.json(); } catch (_) { /* handled below */ }
    if (res.ok) return body && Array.isArray(body.result) ? { list: body.result } : { failed: true };
    return res.status >= 500 ? { failed: true } : { refused: res.status };
  }
  function seenOf(e) {
    if (!e || e.gone || !e.listing) return { gone: true };
    const p = e.listing.price;
    return { price: p && p.amount > 0 && p.currency ? { amt: +p.amount, cur: String(p.currency) } : null, ix: Date.parse(e.listing.indexed) || 0, sh: hash(e.listing.account && e.listing.account.name) };
  }
  // Called by a timer, about once a minute. Sends one read at most. Returns { did }:
  //   'read' (with q, hours, stand, relisted, cut, raise, sold, removed, gone), 'off', 'idle', 'busy', 'budget', 'limit', 'pause',
  //   'refused', 'failed', 'wait' (after a failed read), 'closed', 'running'
  async function tick() {
    if (running) return { did: 'running' };
    running = true;
    try { return await step(); } finally { running = false; }
  }
  async function step() {
    let t = now();
    expire(t);
    if (!on()) return { did: 'off' };
    const w = due(t)[0];
    if (!w) return { did: 'idle' };
    capStops(t);
    if (t < D.pause) return { did: 'pause' };
    if (t < D.wait) return { did: 'wait' };
    if (busy()) return { did: 'busy' };
    if (readsIn(t, HOUR) >= HOUR_MAX || readsIn(t, 6 * HOUR) >= SIX_MAX || readsIn(t, SPACE)) return { did: 'budget' };
    if (!hasRoom()) return { did: 'limit' };
    const ids = w.rows.map((r) => r.id).slice(0, IDS);
    const got = await ask(ids, w.q);
    t = now();
    if (got.skipped) return { did: busy() ? 'busy' : 'limit' };
    const done = (r) => { save(); last = Object.assign({ at: t }, r); return r; };
    if (got.limited || got.refused === 401 || got.refused === 403) {
      D.pause = t + PAUSE;
      log('the site refused a read (' + (got.refused || 429) + '), no reads for ' + PAUSE / HOUR + ' hours');
      return done({ did: 'refused' });
    }
    if (got.failed) {
      // The network or the site may be down for every search. This search goes behind the others.
      const stop = Math.min(PAUSE, RETRY * 2 ** Math.min(D.fails, 5));
      D.fails++;
      D.wait = t + stop;
      w.next = t + 2 * stop;
      return done({ did: 'failed' });
    }
    D.fails = 0;
    D.wait = 0;
    // No live listing in the answer: the query id may be out of date. Nothing is concluded from it.
    const byId = new Map((got.list || []).filter((e) => e && e.id).map((e) => [e.id, seenOf(e)]));
    const blank = !!got.list && ![...byId.values()].some((s) => !s.gone);
    if (got.refused || blank) {
      log('a read gave no listing (' + (got.refused || 'empty answer') + '), the search is closed');
      close(w, t);
      return done({ did: 'closed' });
    }
    const r = { did: 'read', q: w.q, hours: r2((t - w.at) / HOUR), stand: 0, relisted: 0, cut: 0, raise: 0, sold: 0, removed: 0, gone: 0 };
    w.rows = w.rows.filter((row) => {
      const re = row.re || 0;
      const out = observe(w, row, byId.get(row.id) || { gone: true }, t);
      r[out]++;
      if (out === 'stand' && (row.re || 0) > re) r.relisted++;
      return !LEAVES.has(out) && !row.dead;
    });
    if (r.hours >= NEAR_DAY[0] && r.hours <= NEAR_DAY[1]) { w.day = 1; memo.clear(); }
    w.step = STEPS.findIndex((h) => (t - w.at) / HOUR < h * EARLY);
    if (w.step < 0 || !w.rows.length) close(w, t); else w.next = w.at + STEPS[w.step] * HOUR;
    return done(r);
  }

  // ----- the results -----
  // false: the search of this result has no read near 24 hours, and asks of it are open or were open at its end. The same for the new ask
  // of a listing: the read near 24 hours can be too early for it, so the ones that left would count and the ones that stand would not.
  function wholeOf() {
    const open = new Map();
    for (const w of D.watch) if (!w.day) open.set(w.q, Math.min(w.at, open.get(w.q) || Infinity));
    return (r) => !!r.own || (!r.part && !r.later && !(r.at >= open.get(r.q)));
  }
  // Results of this league with a price position, the own listings with them. Prepared once per change of the data.
  function rowsAll() {
    const lg = league(), from = now() - KEEP_DAYS * DAY * HOUR, key = 'rows|' + lg;
    if (!memo.has(key)) {
      const whole = wholeOf();
      memo.set(key, D.done.concat(standing(now()), own.results().filter((r) => r.at > from)).filter((r) => r.z != null && r.lg === lg && timed(r)).map((r) => ({ z: r.z, pos: posOf(r.z), grp: r.grp, band: r.band, q: r.q, own: !!r.own, out: r.out, e: evidence(r, whole(r)) })));
    }
    return memo.get(key);
  }
  // The results as cases of src/goneRate.js, without the user's own listings. An ask that was changed was not gone at that ask: day 0.
  function cases() {
    const lg = league(), whole = wholeOf();
    return D.done.concat(standing(now())).filter((r) => r.z != null && r.lg === lg).map((r) => {
      const left = /^(gone|sold|removed)$/.test(r.out), e = evidence(r, whole(r)), other = r.out === 'cut' || r.out === 'raise';
      return {
        id: r.id.slice(0, 12), q: r.q, grp: r.grp, band: r.band, z: r.z, age: r.ag, at: Math.round((r.from || r.at - (r.h1 || r.h0 || 0) * HOUR) / 60e3), n: 0,
        h0: r.h0 || 0, h1: r.h1, out: left ? 'gone' : other ? 'ask' : 'stand', day: e.settled ? (e.left ? 1 : 0) : other && whole(r) ? 0 : null
      };
    });
  }
  const pick = (grp, band) => rowsAll().filter((r) => (grp == null || r.grp === grp) && (band == null || r.band === band));
  function counts(list) {
    const settled = list.filter((r) => r.e.settled);
    return { n: settled.length, left: settled.filter((r) => r.e.left).length, partial: list.length - settled.length, searches: new Set(settled.map((r) => r.q)).size };
  }
  const enough = (c, rows, searches) => c.n >= rows && c.searches >= searches;
  // The rate of taking down per 24 hours, from asks at twice the second lowest ask or more. Item group first, then
  // every item. { p, rate, n, searches, ready }
  function removal(grp) {
    const key = 'off|' + league() + '|' + grp;
    if (memo.has(key)) return memo.get(key);
    let out = null;
    for (const g of [grp, null]) {
      const list = pick(g, null).filter((r) => r.pos === LAST && !r.own);
      const c = counts(list);
      const ready = enough(c, MIN_ROWS, MIN_SEARCHES);
      const p = ready ? Math.min(0.95, fitOne(list, 0)) : 0;
      out = { p, rate: ready ? -Math.log(1 - p) : 0, n: c.n, searches: c.searches, ready };
      if (ready) break;
    }
    memo.set(key, out);
    return out;
  }
  function cell(grp, band, pos) {
    const key = 'cell|' + league() + '|' + grp + '|' + band + '|' + pos;
    if (memo.has(key)) return memo.get(key);
    const off = pos === LAST ? { p: 0, rate: 0, ready: false } : removal(grp);
    const list = pick(grp, band).filter((r) => r.pos === pos);
    const c = counts(list);
    const p = list.length ? fitOne(list, off.rate) : null;
    const out = { grp, band, pos, n: c.n, left: c.left, partial: c.partial, searches: c.searches, p, lo: null, hi: null, kind: off.ready ? 'sale' : 'left', ready: enough(c, MIN_ROWS, MIN_SEARCHES) };
    if (p != null) {
      const w = range(1 - (1 - p) * (1 - off.p), sizesOf(list.filter((r) => r.e.settled))).map((x) => clamp(1 - (1 - x) / (1 - off.p), 0, 1));
      out.lo = Math.min(p, w[0]);
      out.hi = Math.max(p, w[1]);
    }
    memo.set(key, out);
    return out;
  }
  // The chance that an ask at position z leaves within 24 hours.
  // cls: an item class or group ('unique' for a unique). band: 0 to 3, see bandOf. z: ln(ask / second lowest ask).
  // Returns {
  //   ready      false: under MIN_ROWS results or MIN_SEARCHES searches at every level. p is null
  //   p, lo, hi  the chance and its 95% interval
  //   kind       'sale': the rate of taking down is removed. 'left': sold or taken down, an upper limit of a sale
  //   n, searches   results and searches behind it. need: { rows, searches }
  //   from       'cell' (group and band), 'group' (every band) or 'all' (every item)
  //   group, band, pos
  // }
  // A cell under the limit takes part: p = (its results x its share + BORROW x the wider share) / (results + BORROW).
  function chance(cls, band, z) {
    current();
    const grp = groupOf(cls);
    const pos = posOf(z);
    const base = { need: { rows: MIN_ROWS, searches: MIN_SEARCHES }, group: grp, band, pos };
    const near = cell(grp, band, pos);
    let c = null;
    for (const [from, g, b] of [['cell', grp, band], ['group', grp, null], ['all', null, null]]) {
      c = cell(g, b, pos);
      if (!c.ready) continue;
      const out = Object.assign(base, { ready: true, p: c.p, lo: c.lo, hi: c.hi, kind: c.kind, n: c.n, searches: c.searches, from });
      if (from !== 'cell' && near.n > 0 && near.kind === c.kind) {
        out.p = (near.n * near.p + BORROW * c.p) / (near.n + BORROW);
        out.lo = Math.min(out.lo, out.p);
        out.hi = Math.max(out.hi, out.p);
      }
      return out;
    }
    return Object.assign(base, { ready: false, p: null, lo: null, hi: null, kind: c.kind, n: c.n, searches: c.searches, from: 'all' });
  }
  // The chance at a price for one check. c: the result of fromVerdict. ex: the price in Ex. Null without a second ask.
  function chanceAt(c, ex) { return c && c.a2 > 0 && ex > 0 ? chance(c.group, bandOf(c.a2, rates().divine), Math.log(ex / c.a2)) : null; }
  // The step from the second lowest adjusted ask to the day price: z with a chance of a sale of TARGET.
  // The share of asks that are taken down unsold is not known, so z has two ends. up: none of them, every ask that left was sold.
  // low: as many as at twice the second lowest ask. The start value of src/sellPrice.js stays when it is between the ends. Else the
  // end next to it is used.
  // Returns { z, ratio, low, up, measured, n, searches, need, from }. Not measured: z is the start value, low and up are missing.
  // It needs FIT_ROWS results of FIT_SEARCHES searches, and a measured rate of taking down.
  function shift(cls, band) {
    current();
    const grp = groupOf(cls);
    const key = 'shift|' + league() + '|' + grp + '|' + band;
    if (memo.has(key)) return memo.get(key);
    const off = removal(grp);
    let out = null;
    for (const [from, g, b] of [['cell', grp, band], ['group', grp, null], ['all', null, null]]) {
      const list = pick(g, b).filter((r) => r.pos !== LAST);
      const c = counts(list);
      out = { z: sellPrice.SHIFT, ratio: Math.exp(sellPrice.SHIFT), measured: false, n: c.n, searches: c.searches, need: { rows: FIT_ROWS, searches: FIT_SEARCHES }, from };
      if (!off.ready || !enough(c, FIT_ROWS, FIT_SEARCHES)) continue;
      const end = (rate) => { const f = fitCurve(list, rate); return clamp((Math.log(TARGET / (1 - TARGET)) - f.a) / f.b, sellPrice.SHIFT_MIN, sellPrice.SHIFT_MAX); };
      const up = end(0), low = Math.min(up, end(off.rate)), z = clamp(sellPrice.SHIFT, low, up);
      Object.assign(out, { z, ratio: Math.exp(z), low, up, measured: true });
      break;
    }
    memo.set(key, out);
    return out;
  }
  // opt.shift of sellPrice.sellPrice for one item: a function of the second lowest ask. Undefined until measured.
  function dayShift(cls) {
    return (second) => { const s = shift(cls, bandOf(second, rates().divine)); return s.measured ? s.z : undefined; };
  }
  // Every count, for a page or a report.
  function summary() {
    current();
    const lg = league();
    const mine = D.done.filter((r) => r.lg === lg);
    const by = {};
    for (const r of mine) by[r.out] = (by[r.out] || 0) + 1;
    const table = (g, b) => POS_NAMES.map((name, pos) => Object.assign({ position: name }, cell(g, b, pos)));
    const seen = new Map();
    for (const r of rowsAll()) seen.set(r.grp + '|' + r.band, [r.grp, r.band]);
    const ended = own.results().filter((r) => r.lg === lg), sales = ended.filter((r) => r.out === 'sold');
    return {
      league: lg, need: { rows: MIN_ROWS, searches: MIN_SEARCHES },
      results: mine.length, searches: new Set(mine.map((r) => r.q)).size, outcomes: by, unread: D.unread, relisted: mine.filter((r) => r.re).length,
      removal: Object.assign({}, removal(null)),
      all: table(null, null),
      groups: [...new Set([...seen.values()].map((x) => x[0]))].sort().map((g) => ({ group: g, name: GROUP_NAMES[g] || g, rows: table(g, null) })),
      cells: [...seen.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map(([g, b]) => ({ group: g, name: GROUP_NAMES[g] || g, band: b, bandName: BAND_NAMES[b], shift: shift(g, b), rows: table(g, b) })),
      own: {
        listed: own.view().listed.length, sold: own.sales().filter((s) => s.lg === lg).length, soldInDay: sales.filter((r) => r.h1 <= DAY && timed(r)).length, removed: ended.filter((r) => r.out === 'removed').length,
        sales: own.sales().filter((s) => s.lg === lg)
      }
    };
  }
  function status() {
    const t = now();
    capStops(t);
    const next = D.watch.length ? Math.min(...D.watch.map((w) => w.next)) : 0;
    return {
      on: on(), searches: D.watch.length, listings: D.watch.reduce((s, w) => s + w.rows.length, 0), due: due(t).length, next, results: D.done.filter((r) => r.lg === league()).length,
      hour: readsIn(t, HOUR), hourMax: HOUR_MAX, six: readsIn(t, 6 * HOUR), sixMax: SIX_MAX, pause: D.pause > t ? D.pause : 0, wait: D.wait > t ? D.wait : 0, last
    };
  }
  return {
    add, due, tick, chance, chanceAt, shift, dayShift, cases, summary, status, save, flush: saver.flush
  };
}

// The chance as a line of the price card.
function chanceText(c) {
  if (!c) return '';
  if (!c.ready) return 'Chance: not measured yet. ' + c.n + ' of ' + c.need.rows + ' results, ' + c.searches + ' of ' + c.need.searches + ' searches.';
  const pct = (x) => Math.round(x * 100);
  const name = GROUP_NAMES[c.group] || c.group;
  const of = c.from === 'cell' ? name + ', ' + BAND_NAMES[c.band] : c.from === 'group' ? name + ', every price' : 'every item type';
  const basis = c.n + ' results from ' + c.searches + ' searches (' + of + ').';
  return c.kind === 'sale'
    ? 'Chance: ' + pct(c.p) + '% to sell within 24 hours (' + pct(c.lo) + ' to ' + pct(c.hi) + '%). ' + basis
    : 'Chance: ' + pct(c.p) + '% of asks at this level left within 24 hours (' + pct(c.lo) + ' to ' + pct(c.hi) + '%), sold or taken down. ' + basis;
}
// What the log does and what it costs, for the switches.
const ABOUT = 'Reads checked listings again after 4, 24 and 48 hours. Up to ' + HOUR_MAX + ' requests an hour.';
// The state of the log as one line for the pages.
function statusText(s, t) {
  if (!s) return '';
  t = t || Date.now();
  const results = s.results + (s.results === 1 ? ' result.' : ' results.');
  if (!s.on) return 'Off. ' + results;
  return 'On. ' + s.searches + (s.searches === 1 ? ' search' : ' searches') + ' followed, ' + results + ' Reads in the last hour: ' + s.hour + ' of ' + s.hourMax + '.'
    + (s.pause ? ' Reads are paused for ' + Math.ceil((s.pause - t) / 60e3) + ' minutes after a refusal of the trade site.' : s.wait ? ' Reads are paused for ' + Math.ceil((s.wait - t) / 60e3) + ' minutes: the last read had no answer.' : '');
}

module.exports = {
  ABOUT, makeSellLog, fromVerdict, ownKey, noteAsk, bandOf, posOf, groupOf, idOf, chanceText, statusText, evidence, fitOne, fitCurve, wilson, range, sizesOf,
  TARGET, STEPS, HOUR_MAX, SIX_MAX, PAUSE, MIN_ROWS, MIN_SEARCHES, FIT_ROWS, FIT_SEARCHES, POS_NAMES, BAND_NAMES, GROUP_NAMES, LATE
};
