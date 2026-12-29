'use strict';
// The newest price checks, kept in a file (capture/recent-checks.json), so a restart keeps the list.
//   makeCheckStore({ file, safeFile, max, log, changed, first, hold }) -> { add(check), list({ find, day, cls }), days(), classes(), byId(id), idOf(id), perItem(), flush() }
//     first()   the checks of a list that has no file yet, see fromLog
//     hold(c)   true for a check that stays when its item is checked again: the user reported its sale
//   add: the newest earlier check of the same item leaves when it has the same result. The price note is no part of the item (sameItem).
//     idOf(id): the check that stands in its place, or id. byId follows it.
//   perItem(): the searches one item takes, from the newest checks that sent one. null with fewer than PER_LEAST of them.
//   fromFolder(dir, rates, max), fromLog({ prices, items, rates, max }) -> checks, newest first, from the text of prices.log and items.log (src/captureLog.js)
// check: { id, at, name, sub, cls, kind, head, est, low, high, lines, search, url, text, day, slow, slowText, confidence, amount, todo, market, sent }
//   at      time in milliseconds
//   est     the measured price in Exalted Orbs, null when nothing was measured
//   low, high   the ends of a measured range, null for one figure
//   lines   the lines of the card. text: the item text as the game copied it
//   search  the lines the search asked for: ['Fire Resistance: 30 or more']
//   day, slow    price for a sale in a day and the slow sale level, Exalted Orbs. slowText: the slow level as text
//   confidence   'High', 'Medium' or 'Low'
//   amount  the amount to list at: { value, currency, ex, text, note }
//   todo    { key, text } what to do with the item, from the pricing part
//   market  { second, query, group } the second lowest ask in Exalted Orbs, the search id and the item group, for
//           src/main/ownListings.js
//   sent    the searches the check sent
//   The last eight are in a check only when the pricing part gave them.
// list: newest first. find: words that all stand in the name, the class line, the verdict or the item text.
// day: a local date, 'YYYY-MM-DD'. cls: an item class.
// days: [{ day, count }], newest first. classes: the item classes of the list, sorted.
const fs = require('fs');
const path = require('path');
const { ownKey } = require('../sellThrough');

const MAX = 300;
const PER_MOST = 20, PER_LEAST = 5; // checks perItem() reads
const SAVE_WAIT = 2000; // checks that end close together are written once
const NOTE = 'The newest price checks of the overlay, newest first. est, low, high: Exalted Orbs. est null: not measured.';

const num = (v) => (v != null && Number.isFinite(+v) ? Math.round(+v * 100) / 100 : null);
const str = (v) => (v == null ? '' : String(v));
const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// The figures of the pricing part that are there.
function figures(c) {
  const out = {};
  for (const k of ['day', 'slow', 'sent']) if (num(c[k]) != null) out[k] = num(c[k]);
  for (const k of ['slowText', 'confidence']) if (c[k]) out[k] = str(c[k]);
  const a = c.amount, t = c.todo, m = c.market;
  if (a && typeof a === 'object' && a.text) out.amount = { value: num(a.value), currency: str(a.currency), ex: num(a.ex), text: str(a.text), note: str(a.note) };
  if (t && typeof t === 'object' && t.key) out.todo = { key: str(t.key), text: str(t.text) };
  if (m && typeof m === 'object' && m.second > 0) out.market = { second: num(m.second), query: str(m.query), group: str(m.group) };
  return out;
}
function clean(c) {
  if (!c || typeof c !== 'object' || !(+c.at > 0) || !c.name) return null;
  return Object.assign({
    id: +c.id > 0 ? Math.round(+c.id) : 0, at: +c.at, name: str(c.name), sub: str(c.sub), cls: str(c.cls), kind: str(c.kind), head: str(c.head),
    est: num(c.est), low: num(c.low), high: num(c.high), lines: (Array.isArray(c.lines) ? c.lines : []).map(str), search: (Array.isArray(c.search) ? c.search : []).map(str), url: str(c.url), text: str(c.text)
  }, figures(c));
}

const sameItem = (a, b) => !!a.text && !!b.text && a.name === b.name && ownKey(a.text) === ownKey(b.text);
const sameResult = (a, b) => ['kind', 'head', 'est', 'low', 'high'].every((k) => a[k] === b[k]);

// ---------- the checks of the price log ----------
// A version before the file existed wrote its checks to the log only. A block of the log: the time, "name | class line", "Verdict: head", the
// lines of the card, the craft base lines, the searched lines, the link. The item text is the copy of the same item before the check.
// The figures are read from the head and from the rates of the block. A log line has no price note, so such a check has none.
const COPY_WAIT = 60 * 60e3; // the longest time between the copy and the end of its check
const RATE = { Divine: 'divine', Chaos: 'chaos' };
const blocks = (text) => String(text || '').split(/^===== /m).slice(1).map((b) => { const i = b.indexOf('\n'); return { at: Date.parse(b.slice(0, i).split(/ [|=]/)[0]), text: b.slice(i + 1).replace(/\r\n/g, '\n').trim() }; });
function copiesOf(text) {
  const by = new Map();
  let last = '';
  for (const b of blocks(text)) {
    if (b.text) last = b.text; // an empty block: the same text as the copy before it
    const l = last.split('\n'), name = l[l.findIndex((x) => /^Rarity: /.test(x)) + 1] || '';
    if (!by.has(name)) by.set(name, []);
    by.get(name).push({ at: b.at, text: last });
  }
  return by;
}
function fromLog({ prices, items, rates, max }) {
  const copies = copiesOf(items), out = [];
  for (const b of blocks(prices).slice(-(max || MAX))) {
    const l = b.text.split('\n').map((x) => x.trim()).filter(Boolean), [name, sub] = String(l[0] || '').split(' | '), head = (/^Verdict: (.*)$/.exec(l[1] || '') || [])[1];
    if (!(b.at > 0) || !name || !sub || head == null) continue;
    const base = l.findIndex((x) => /^Craft base: /.test(x)), rest = l.slice(2, base > 0 ? base : l.length).filter((x) => !/^(?:Search: |Left out: |https:\/\/)/.test(x));
    const own = /1 Divine = ([\d.]+) Ex(?:, 1 Chaos = ([\d.]+) Ex)?/.exec(l.find((x) => /^Rates: /.test(x)) || ''), rate = Object.assign({}, rates, own ? { divine: +own[1] } : null, own && own[2] ? { chaos: +own[2] } : null);
    const ex = (t) => { const m = /(\d[\d.,]*) (Divine|Chaos|Exalted|Ex)\b/.exec(t || ''); return m ? +m[1].replace(/,/g, '') * (RATE[m[2]] ? rate[RATE[m[2]]] || 0 : 1) || null : null; };
    const first = /^First ask: (.+?)\./.exec(rest.find((x) => /^First ask: /.test(x)) || ''), ends = first && /^Estimated: (.+?) to (.+)$/.exec(head), guess = /^Estimated: /.test(head) && !ends, sum = ex(head);
    const kind = /^Skip/.test(head) || rest.some((x) => /^Or skip: /.test(x)) ? 'skip' : guess ? 'est' : sum == null ? 'unknown' : / Divine\b/.test(head) ? 'div' : 'ex', day = /^(?:Sell in a day: |List at )/.test(head) ? sum : null;
    const copy = (copies.get(name.split(', ')[0]) || []).filter((x) => x.at <= b.at + 2000 && x.at >= b.at - COPY_WAIT).pop(), sure = (/^Confidence: (High|Medium|Low)\./.exec(rest.find((x) => /^Confidence: /.test(x)) || '') || [])[1];
    out.push(clean({
      at: b.at, name, sub, cls: sub.split(',')[0], kind, head, est: guess ? null : ends ? ex(first[1]) : sum, low: ends ? ex(ends[1]) : null, high: ends ? ex(ends[2]) : null, day, confidence: sure,
      lines: rest, search: l.filter((x) => /^Search: /.test(x)).map((x) => x.slice(8).replace(' | ', ': ')), url: l.find((x) => /^https:\/\//.test(x)), text: copy ? copy.text : ''
    }));
  }
  return out.filter(Boolean).reverse();
}

// The same from the two logs of a capture folder. A missing file gives no check.
function fromFolder(dir, rates, max) {
  const read = (name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch (_) { return ''; } };
  const prices = read('prices.log');
  return prices ? fromLog({ prices, items: read('items.log'), rates, max }) : [];
}

function makeCheckStore({ file, safeFile, max, log, changed, first, hold }) {
  const limit = max || MAX;
  const note = log || (() => {});
  const gone = new Map(); // id of a check that left for a newer one -> the id of that one
  const idOf = (id) => { while (gone.has(id)) id = gone.get(id); return id; };
  let rows = null, top = 0, timer = null;
  const saver = safeFile.makeSaver({ file, name: 'list of recent checks', text: () => JSON.stringify({ note: NOTE, checks: rows }), log: note, changed });

  function load() {
    if (rows) return rows;
    rows = [];
    try { rows = (safeFile.readJson(file, (m) => note('recent checks: ' + m), { keep: 'list of recent checks' }).checks || []).map(clean).filter(Boolean); }
    catch (e) {
      if (fs.existsSync(file)) note('recent checks not read: ' + ((e && e.message) || e));
      else if (first) { // no file yet
        try { rows = first().map(clean).filter(Boolean); } catch (x) { note('price log not read: ' + ((x && x.message) || x)); }
        if (rows.length) { note('recent checks: ' + rows.length + ' from the price log'); timer = setTimeout(write, SAVE_WAIT); }
      }
    }
    rows.sort((a, b) => b.at - a.at);
    rows.length = Math.min(rows.length, limit);
    top = rows.reduce((n, c) => Math.max(n, c.id), 0);
    for (const c of rows.slice().reverse()) if (!c.id) c.id = ++top; // the newest one has the highest id
    return rows;
  }
  function write() {
    clearTimeout(timer);
    timer = null;
    saver.save();
  }
  return {
    add(check) {
      const c = clean(check);
      if (!c) return null;
      load();
      c.id = ++top;
      const old = rows.find((x) => sameItem(x, c));
      if (old && sameResult(old, c) && !(hold && hold(old))) {
        if (old.sent > 0 && !(c.sent > 0)) c.sent = old.sent; // its searches were stored: the older check made them
        if (old.market && !c.market) c.market = old.market;
        rows.splice(rows.indexOf(old), 1);
        gone.set(old.id, c.id);
      }
      rows.unshift(c);
      if (rows.length > limit) rows.length = limit;
      if (!timer) timer = setTimeout(write, SAVE_WAIT);
      return c;
    },
    list(o) {
      const words = str(o && o.find).toLowerCase().split(/\s+/).filter(Boolean);
      const day = str(o && o.day), cls = str(o && o.cls);
      return load().filter((c) => (!day || dayOf(c.at) === day) && (!cls || c.cls === cls) && (!words.length || (() => { const t = [c.name, c.sub, c.head, c.text].join('\n').toLowerCase(); return words.every((w) => t.includes(w)); })()));
    },
    days() {
      const n = new Map();
      for (const c of load()) { const d = dayOf(c.at); n.set(d, (n.get(d) || 0) + 1); }
      return [...n].map(([day, count]) => ({ day, count }));
    },
    classes: () => [...new Set(load().map((c) => c.cls).filter(Boolean))].sort(),
    idOf,
    byId: (id) => { const at = idOf(id); return load().find((c) => c.id === at) || null; },
    perItem() {
      const n = load().filter((c) => c.sent > 0).slice(0, PER_MOST).map((c) => c.sent);
      return n.length < PER_LEAST ? null : n.reduce((a, b) => a + b, 0) / n.length;
    },
    flush() { if (timer) write(); saver.flush(); }
  };
}

module.exports = { makeCheckStore, fromLog, fromFolder, dayOf, MAX };
