'use strict';
// The user's own listings: which item is up for sale, at what ask, and when it was sold. File: capture/own-listings.json.
// Three sources:
//   Price note   an item that was copied without a note before and has one now is up for sale at that ask. An item that had a note at
//                its first copy is in the shop of another player, so it is left out. So is one that is copied between such items
//                (SHOP). A later copy without a note: it was taken down.
//   Report       the buttons of the Prices page
//   Trade site   the sell-through log (src/sellThrough.js) marks a listing that left it, and reads its results from here
// The game log has no line for a sale in the shop. An item whose note was not copied again in a later round is asked about
// (asks): sold, or still listed.
//   makeOwnListings({ file, safeFile, rates, league, now, log, changed, copies }) -> {
//     copies()          the text of items.log (src/captureLog.js). It is read once, for a file without the field bare
//     listed(check)     the item of a check (src/main/checks.js) is up for sale. Ask: the price note in the item text,
//                       then the amount the check gave, then its measured price. A range gives no ask
//     sold(check)       it was sold. With no listing before it, the time to the sale is not known
//     end(n, state)     'sold' or 'removed' (taken down unsold) for one entry
//     undo(n)           takes the last report back: ended goes to listed, listed goes away
//     setAsk(n, text)   another ask: "15 ex", "40 chaos", "2 divine". The ask before it is kept in `was`
//     isAsk(text)       true for a text that setAsk takes
//     seen(text, check) a copied item. When it is listed here it is unsold up to now, and a new price note is the ask. check.site:
//                       { ex, hours } its listing on the trade site. That time is the start of the ask
//     stand(list)       the user says that these entries are unsold up to now. Returns the last one
//     asks()            the entries to ask about: the ones that left the trade site, then the dearest first
//     mark(key, what)   a read of the trade site: { seen: ms } the listing stands, { left: ms } it is gone
//     of(check)         the entry of this item, or null. An item checked again after its sale is a new item
//     stateOf(key)      'listed', the state of the newest ended entry, or '' for an unknown item
//     view(market)      { listed, ended, sold, day } for the page. market(key, entry): { text, at, table } the
//                       figure of a listed item: its last price check, or a table price, or null. It stands in the row of a listed item
//     results()         the asks as results of the sell-through log. sales(): the reported sales
//     rev()             a number that changes with every change of the list
//     flush()           the last try of a save that failed (src/safeFile.js, makeSaver)
//   }
// Every call that changes something returns the entry, else null.
// entry: { n, key, name, sub, cls, state, at, ask, askAt, was, end, day, slow, confidence, seen, left, league, group, second, band, query,
//          noted, copied, stood }
//   key      hash of the item text without its price note (sellThrough.ownKey)
//   state    'listed', 'sold', 'removed'
//   at       time of the first ask. null: sold with no listing reported
//   ask      { value, currency, ex, text }, or null when it is not known. ex: Exalted Orbs at that time
//   was      asks before this one: [{ text, ex, value, currency, at, to, seen, second, band, query }]
//   day, slow, confidence   the figures of the check at that time
//   seen     the last time the item was seen unsold at this ask. left: a read of the trade site found it gone, else 0
//   second, band, query, group   place of the ask in the market, from the check: second lowest ask in Exalted Orbs, its
//            price band, the search id, the counted item group (src/sellThrough.js). second 0: not known
//   noted    the item was copied with a price note. copied: the last time that happened. stood: the last answer "Still listed"
// bare: { key: time }, the items that were copied without a note, for BARE_DAYS.
// Times are in milliseconds. A file of an older version has no fields from `seen` on.
const fs = require('fs');
const { ownKey, noteAsk, bandOf, groupOf } = require('../sellThrough');
const { listAs } = require('../sellPrice');

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const ENDED = 10; // ended entries on the page. The file keeps every entry
const BARE_DAYS = 21, BARE_MAX = 2000;
const SAVE_WAIT = 3000;
const SHOP = 300e3; // copies of this time before a copy say in whose shop it was made
// The question. ROUND: other noted items copied after this one was seen. The first copy of such a round is OTHER_LATER or more after it.
const ROUND = 3, OTHER_LATER = 600e3;
const ASK_AFTER = 3 * HOUR;   // since the item was seen
const ASK_AGAIN = 20 * HOUR;  // since the answer "Still listed"
const ASK_DAYS = 7 * DAY;     // an item that was not seen for longer is not asked about
const NOTE = 'Own listings, as reported on the Prices page. ex, day, slow, second: Exalted Orbs. at null: the time of the listing is not known.';
const NAMES = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine' };
const ASK = /^\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(ex|exalted|c|chaos|d|div|divine)(?: orbs?)?\s*$/i;

const STATES = ['listed', 'sold', 'removed'];
const num = (v) => (v != null && v !== '' && Number.isFinite(+v) ? +v : null);
const str = (v) => (v == null ? '' : String(v));
const round = (v, n) => Math.round(v * n) / n;
const placeOf = (e) => ({ second: num(e.second) || 0, band: num(e.band) || 0, query: str(e.query) });
// One row of the file with the fields the page reads. A time that is missing is null. null: no item, or a state this
// version does not know.
function clean(e) {
  if (!e || typeof e !== 'object' || !e.key || !STATES.includes(e.state)) return null;
  const a = e.ask;
  return Object.assign({}, e, {
    n: num(e.n) || 0, key: str(e.key), name: str(e.name) || 'Item', sub: str(e.sub), cls: str(e.cls), at: num(e.at), end: e.state === 'listed' ? null : num(e.end),
    ask: a && typeof a === 'object' && a.text ? { value: num(a.value), currency: str(a.currency), ex: num(a.ex), text: str(a.text) } : null, askAt: num(e.askAt),
    was: (Array.isArray(e.was) ? e.was : []).filter((w) => w && typeof w === 'object'),
    seen: num(e.seen) || num(e.askAt), left: num(e.left) || 0, noted: !!e.noted, copied: num(e.copied) || 0, stood: num(e.stood) || 0, league: str(e.league), group: str(e.group) || groupOf(str(e.cls))
  }, placeOf(e));
}

// The name lines and the class of an item text: { name: 'Chimeric Finger, Emerald Ring', sub: 'Rings, Rare', cls: 'Rings' }.
function headOf(text) {
  const l = String(text || '').split(/\r?\n/).map((x) => x.trim()), i = l.findIndex((x) => /^Rarity: /.test(x)), cls = (/^Item Class: (.+)$/m.exec(text) || [])[1] || '';
  const end = i < 0 ? -1 : l.findIndex((x, k) => k > i && /^-+$/.test(x));
  return { name: (i < 0 ? [] : l.slice(i + 1, end < 0 ? i + 3 : end)).filter(Boolean).slice(0, 2).join(', ') || 'Item', sub: [cls.trim(), i < 0 ? '' : l[i].slice(8)].filter(Boolean).join(', '), cls: cls.trim() };
}

function makeOwnListings({ file, safeFile, rates, league, now, log, changed, copies }) {
  let clock = null; // the time of a copy of the log
  const time = () => (clock == null ? (now || Date.now)() : clock);
  const note = log || (() => {});
  const money = () => rates() || {};
  let rows = null, bare = new Map(), near = [], top = 0, rev = 0, timer = null;
  const saver = safeFile.makeSaver({ file, name: 'list of own listings', text: () => JSON.stringify({ note: NOTE, listings: rows, bare: Object.fromEntries(bare) }, null, 1), log: note, changed });

  function load() {
    if (rows) return rows;
    rows = [];
    let first = true;
    try {
      const data = safeFile.readJson(file, (m) => note('own listings: ' + m), { keep: 'list of own listings' }), all = data.listings || [];
      if (data.bare && typeof data.bare === 'object') { first = false; bare = new Map(Object.entries(data.bare).filter(([, t]) => +t > 0).map(([k, t]) => [k, +t])); }
      rows = all.map(clean).filter(Boolean);
      if (rows.length < all.length) { // the next save writes the clean rows only
        note('own listings: ' + (all.length - rows.length) + ' rows not read, the file is kept as own-listings.json.damaged');
        try { fs.copyFileSync(file, file + '.damaged'); } catch (_) { /* the file is locked */ }
      }
    } catch (e) {
      if (fs.existsSync(file)) { // the next save must not replace a file that may still be repaired
        note('own listings not read: ' + ((e && e.message) || e));
        try { fs.copyFileSync(file, file + '.damaged'); } catch (_) { /* the file is locked */ }
      }
    }
    top = rows.reduce((n, e) => Math.max(n, +e.n || 0), 0);
    const used = new Set();
    for (const e of rows) { if (!(e.n > 0) || used.has(e.n)) e.n = ++top; used.add(e.n); }
    if (first && copies) fromLog();
    return rows;
  }
  // The copies of the log in their order. A block: "===== <time> | ... =====", then the item text, or nothing for the text before it.
  // With entries in the file only the items without a note are taken: their times are newer than the log.
  function fromLog() {
    const only = rows.length > 0;
    let text = '';
    try {
      for (const b of String(copies() || '').split(/^===== /m).slice(1)) {
        const i = b.indexOf('\n'), at = Date.parse(b.slice(0, i).split(/ [|=]/)[0]), t = b.slice(i + 1).trim();
        if (t) text = t;
        if (!(at > 0) || !text) continue;
        clock = at;
        if (!only) copied(text); else if (!noteOf(text)) bare.set(ownKey(text), at);
      }
    } catch (e) { note('copy log not read: ' + ((e && e.message) || e)); }
    clock = null;
    near = [];
    if (rows.length && !only) note('own listings: ' + rows.length + ' from the price notes of the copy log');
    if (bare.size) save();
  }
  function save() { rev++; if (clock != null) return; clearTimeout(timer); timer = null; saver.save(); }
  function later() { if (timer || clock != null) return; timer = setTimeout(save, SAVE_WAIT); if (timer.unref) timer.unref(); }
  const byN = (n) => load().find((e) => e.n === +n) || null;
  const listedOf = (key) => load().find((e) => e.key === key && e.state === 'listed') || null;

  // { amount, currency } -> an ask. A currency without a rate keeps its name and has no value in Exalted Orbs.
  function askOf(a) {
    if (!a || !(a.amount > 0)) return null;
    const rate = a.currency === 'exalted' ? 1 : money()[a.currency];
    return { value: a.amount, currency: a.currency, ex: rate > 0 ? round(a.amount * rate, 100) : null, text: a.amount + ' ' + (NAMES[a.currency] || a.currency) };
  }
  const noteOf = (text) => askOf(noteAsk((/^Note: (.+)$/m.exec(String(text || '').replace(/\r/g, '')) || [])[1]));
  function firstAsk(c) {
    const n = noteOf(c.text);
    if (n) return n;
    if (c.amount && c.amount.value > 0) return askOf({ amount: c.amount.value, currency: c.amount.currency });
    if (!(c.est > 0) || (!(c.day > 0) && c.low > 0 && c.high > c.low)) return null; // not measured, or a range
    const a = listAs(c.est, rates());
    return a ? askOf({ amount: a.value, currency: a.currency }) : null;
  }
  // The place of the ask in the market. m: check.market, { second, query, group }.
  function place(e, m) {
    if (!m || !(m.second > 0)) return false;
    Object.assign(e, { second: round(m.second, 100), band: bandOf(m.second, money().divine), query: str(m.query), group: groupOf(m.group || e.cls) });
    return true;
  }

  function of(c) {
    if (!c || !c.text) return null;
    const key = ownKey(c.text);
    return load().find((e) => e.key === key && (e.state === 'listed' || (e.state === 'sold' && c.at <= e.end))) || null; // oldest first: a check before a sale belongs to it
  }
  function add(c, state) {
    const t = time(), from = state === 'listed' ? t : null, e = {
      n: 0, key: ownKey(c.text), name: c.name, sub: c.sub || '', cls: c.cls || '', state, at: from, ask: firstAsk(c), askAt: from, was: [],
      end: state === 'listed' ? null : t, day: c.day || null, slow: c.slow || null, confidence: c.confidence || '',
      seen: from, left: 0, league: str(league && league()), group: groupOf(c.cls || ''), second: 0, band: 0, query: '',
      noted: !!noteOf(c.text), copied: noteOf(c.text) ? t : 0, stood: 0
    };
    place(e, c.market);
    load().push(e);
    e.n = ++top;
    save();
    return e;
  }
  function end(n, state) {
    const e = byN(n);
    if (!e || e.state !== 'listed' || (state !== 'sold' && state !== 'removed')) return null;
    e.state = state;
    e.end = time();
    save();
    return e;
  }
  function change(e, ask) {
    if (!e || e.state !== 'listed' || !ask || (e.ask && e.ask.text === ask.text)) return null;
    const t = time();
    if (e.ask) { e.was.push(Object.assign({ text: e.ask.text, ex: e.ask.ex, value: e.ask.value, currency: e.ask.currency, at: e.askAt, to: t, seen: e.seen }, placeOf(e))); e.askAt = t; }
    Object.assign(e, { ask, seen: t, left: 0 });
    save();
    return e;
  }

  // A copy without a price note: the item is in no shop. An entry that had a note was taken down. A listing the user reported stays.
  // Between two or more items of another shop the copy says nothing: the item can belong to that player.
  function plain(key, e) {
    const t = time(), n = near.filter((r) => t - r.at < SHOP && r.key !== key), others = n.filter((r) => !r.mine).length;
    if (!(t - bare.get(key) < DAY) && (others < 2 || others <= n.length - others)) {
      bare.delete(key); // to the end of the list
      bare.set(key, t);
      for (const [k, at] of bare) { if (bare.size <= BARE_MAX && t - at < BARE_DAYS * DAY) break; bare.delete(k); }
      later();
    }
    if (!e || !e.noted) return null;
    e.state = 'removed';
    e.end = t;
    save();
    return e;
  }
  // A copy with a price note of an item that is not listed here. A Rare item at the ask of its reported sale was not sold, so that report
  // is taken back. At another ask, or for an item that can have a twin with the same text, the sale stays and a new entry starts.
  function found(key, text, ask) {
    const e = load().filter((x) => x.key === key).pop(), t = time();
    near = near.filter((r) => t - r.at < SHOP && r.key !== key);
    const other = near.filter((r) => !r.mine).length > near.filter((r) => r.mine).length;
    near.push({ key, at: t, mine: !!e || (bare.has(key) && !other) });
    if (e && e.state === 'sold' && e.noted && e.ask && e.ask.text === ask.text && /^Rarity: Rare\s*$/m.test(text)) { e.state = 'listed'; e.end = null; e.copied = e.seen = time(); save(); return e; }
    return e || (bare.has(key) && !other) ? add(Object.assign({ text }, headOf(text)), 'listed') : null;
  }
  // One copy. Returns the entry when its ask or its state changed, or when it is new.
  function copied(text, c) {
    const key = ownKey(text), e = listedOf(key), ask = noteOf(text);
    if (!e) return ask ? found(key, text, ask) : plain(key, null);
    if (!ask && e.noted) return plain(key, e);
    const t = time(), ended = change(e, ask), m = c && c.market;
    if (ask) { e.noted = true; e.copied = t; near = near.filter((r) => t - r.at < SHOP && r.key !== key).concat({ key, at: t, mine: true }); }
    e.seen = t;
    e.left = 0;
    if (ended || !(e.second > 0)) place(e, m);
    siteTime(e, c && c.site);
    save();
    return ended;
  }
  // The trade site knows when this ask was set. The copy came later.
  function siteTime(e, s) {
    if (!s || !(s.hours > 0) || !e.ask || !(e.ask.ex > 0) || Math.abs(s.ex / e.ask.ex - 1) > 0.03) return;
    const from = Math.round(time() - s.hours * HOUR), last = e.was.length ? e.was[e.was.length - 1] : null;
    if (!(from < e.askAt)) return;
    if (last && from < last.to) last.to = Math.max(last.seen || last.at, from);
    if (e.at === e.askAt) e.at = from;
    e.askAt = from;
  }
  // The entries to ask about, see the head of the file.
  function asks() {
    const t = time(), list = load().filter((e) => e.state === 'listed' && e.noted);
    const open = list.filter((e) => e.left > 0 || (t - e.seen >= ASK_AFTER && t - e.copied < ASK_DAYS && !(t - e.stood < ASK_AGAIN) &&
      load().filter((x) => x.key !== e.key && x.copied > e.seen + OTHER_LATER).length >= ROUND));
    return open.sort((a, b) => (b.left > 0) - (a.left > 0) || ((b.ask && b.ask.ex) || 0) - ((a.ask && a.ask.ex) || 0) || b.seen - a.seen);
  }

  // One result for each ask with a known start: an ask that was changed ('cut', 'raise'), a sale, a listing taken down,
  // and the ask of a listing that is up ('stand', unsold until it was last seen). A sale has the time of the read that
  // missed the listing when that came before the report. Fields: see src/sellThrough.js, D.done.
  function results() {
    const out = [];
    for (const e of load()) {
      const add1 = (a, p, from, seen, to, kind, at) => {
        if (!a || from == null) return;
        const h1 = to == null ? null : round(Math.max(0, to - from) / HOUR, 100), h0 = round(Math.max(0, (seen || from) - from) / HOUR, 100);
        if (h1 == null && !h0) return;
        out.push({
          id: 'own:' + e.key, q: 'own:' + e.key, lg: e.league, cls: e.cls, grp: e.group, kind: 'own', band: p.band || 0, z: p.second > 0 && a.ex > 0 ? round(Math.log(a.ex / p.second), 1000) : null,
          out: kind, h0: h1 == null ? h0 : Math.min(h0, h1), h1, at, own: 1, name: e.name, amt: a.value, cur: a.currency, ex: a.ex
        });
      };
      e.was.forEach((w, i) => { const next = e.was[i + 1] || e.ask || {}; add1(w, w, w.at, w.seen, w.to, next.ex > 0 && next.ex < w.ex ? 'cut' : 'raise', w.to); });
      const to = e.state === 'listed' ? null : e.left > 0 ? Math.min(e.left, e.end) : e.end;
      add1(e.ask, e, e.askAt, e.seen, to, e.state === 'listed' ? 'stand' : e.state, e.state === 'listed' ? e.seen : e.end);
    }
    return out;
  }

  return {
    of,
    listed: (c) => (!c || !c.text || of(c) ? null : add(c, 'listed')),
    sold(c) {
      if (!c || !c.text) return null;
      const e = of(c);
      return !e ? add(c, 'sold') : e.state === 'listed' ? end(e.n, 'sold') : null;
    },
    end,
    undo(n) {
      const e = byN(n);
      if (!e || (e.state !== 'listed' && listedOf(e.key))) return null; // it was listed again
      if (e.state === 'listed' || e.at == null) rows = rows.filter((x) => x !== e); else { e.state = 'listed'; e.end = null; }
      save();
      return e;
    },
    setAsk(n, text) {
      const m = ASK.exec(String(text || '')), first = m && m[2][0].toLowerCase();
      return m ? change(byN(n), askOf({ amount: +m[1].replace(/,/g, ''), currency: { e: 'exalted', c: 'chaos', d: 'divine' }[first] })) : null;
    },
    isAsk: (text) => ASK.test(String(text || '')) && parseFloat(text) > 0,
    seen: (text, c) => (text ? (load(), copied(text, c)) : null),
    stand(list) {
      const t = time(), all = (Array.isArray(list) ? list : [list]).map(byN).filter((e) => e && e.state === 'listed');
      for (const e of all) { e.seen = e.stood = t; e.left = 0; }
      if (all.length) save();
      return all.pop() || null;
    },
    asks,
    mark(key, what) {
      const e = listedOf(key);
      if (!e || !what) return null;
      if (what.seen > 0) { e.seen = Math.max(e.seen || 0, what.seen); e.left = 0; }
      else if (what.left > 0 && !e.left) e.left = what.left;
      else return null;
      save();
      return e;
    },
    stateOf(key) { const list = load().filter((e) => e.key === key); return !list.length ? '' : list.some((e) => e.state === 'listed') ? 'listed' : list[list.length - 1].state; },
    results,
    sales: () => load().filter((e) => e.state === 'sold').map((e) => ({ name: e.name, cls: e.cls, lg: e.league, amount: e.ask ? e.ask.value : null, currency: e.ask ? e.ask.currency : '', ex: e.ask ? e.ask.ex : null, hours: e.askAt == null || e.end == null ? null : round((e.end - e.askAt) / HOUR, 100), at: e.end })),
    rev: () => rev,
    flush() { if (timer) save(); saver.flush(); },
    view(market) {
      const list = load(), done = list.filter((e) => e.state !== 'listed').sort((a, b) => b.end - a.end), sold = done.filter((e) => e.state === 'sold');
      const open = asks(), rank = (e) => { const i = open.indexOf(e); return i < 0 ? open.length : i; }, chaos = money().chaos || 0;
      const row = (e) => ({ n: e.n, name: e.name, state: e.state, seen: e.seen || 0, open: open.includes(e), worth: !!e.ask && (e.ask.ex == null || e.ask.ex >= chaos), ask: e.ask ? e.ask.text.replace(/^\d{4,}/, (x) => (+x).toLocaleString('en-US')).replace(/ Exalted$/, ' Ex') : '', at: e.at, end: e.end, left: !!e.left, market: (market && e.state === 'listed' && market(e.key, e)) || null });
      return { listed: list.filter((e) => e.state === 'listed').sort((a, b) => rank(a) - rank(b) || b.at - a.at).map(row), ended: done.slice(0, ENDED).map(row), sold: sold.length, day: sold.filter((e) => e.askAt != null && e.end != null && e.end - e.askAt <= DAY).length };
    }
  };
}

module.exports = { makeOwnListings };
