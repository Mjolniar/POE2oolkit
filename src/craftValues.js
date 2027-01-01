'use strict';
// Table of measured values of the Craft window: every price group that was read on the trade site, with a history of
// its readings. The file is capture/craft-values.json. An ask is an unsold offer. A reading holds asks.
//   table     { v: 1, groups: { key: [reading, oldest first] } }
//   key       'amulet-melee:hit' for a price group of a craft target (keyOf), 'item:<hash>' for one item text (itemKey)
//   reading   at       time of the search
//             league, divine   league, and Exalted Orbs for one Divine Orb at that time
//             div      share of the asks that are in Divine Orbs. Missing: every ask moves with the Divine rate
//             total    listings the search found
//             asks     the ten cheapest asks in Exalted Orbs, one per seller. Empty in a reading from the log
//             price    group price: pc.lowLevel of the asks
//             floor    lowest supported ask: the bottom of the first three asks that lie close together
//             day      24-hour price of src/sellPrice.js, or null. It rests on no ask that has stood LONG hours when a newer one
//                      asks the same or less
//             stood    hours of such an ask at the level of the day price, or null
//             age      hours the 5 cheapest asks have stood, the middle one, or null
//             src      'trade' (Measure press), 'auto' (12-hour run), 'shipped' (data/craft-target-prices.json),
//                      'log' (exit.log), 'check' (price check of one item)
//             q        hash of the search. A group whose search changed starts a new history
// Price of a result: the 24-hour price, or 25% under the lowest supported ask when the reading has none. With several
// readings the lower of the newest and the median counts. The median of recorded sales is the upper limit.
// The module holds no state. Each change returns a new table.
const pc = require('./priceCheck');
const sellPrice = require('./sellPrice');

const HOUR = 3600e3;
const UNDER = 0.25;       // strict price: this much under the lowest supported ask
const FIRM = 20;          // listings a group needs (the rule of the price check)
const ASKS = 5;           // priced asks a group needs
const STALE = 48;         // hours: cheapest asks of a result older than this do not show a selling price
const LONG = 96;          // hours: an ask that stood this long beside newer ones at its price or under it shows no selling price
const MAX = 12;           // readings kept for each group
const WINDOW = 7;         // days: older readings are kept and do not count
const APART = 6;          // hours between two readings that count as two days
const SAME = 10 * 60e3;   // searches are stored this long: an equal reading inside it is the same search
const GROUPS = 1500;      // price groups of targets in the file, the last read ones
const ITEMS = 200;        // single items ('item:' keys) in the file, the last read ones
const FRESH = 48;         // hours: a price whose last reading is older is not firm
const SALE_DAYS = 14;     // days: older sales are kept in the ledger and do not count
const SOURCES = { trade: 'Measure', auto: '12-hour run', shipped: 'shipped with the app', log: 'log', check: 'price check' };

const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const round = (x) => Math.round(x * 10) / 10;
const mid = (list) => { const a = list.slice().sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : Math.sqrt(a[n / 2 - 1] * a[n / 2])) : null; };
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const keyOf = (id, group) => id + ':' + group;
const defOf = (body) => (body ? hash(JSON.stringify(body)) : '');
const itemKey = (text) => 'item:' + hash(String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^Note:/.test(l)).join('\n'));

// The lowest supported ask: the bottom of the first close group of three asks. asks: cheapest first.
function supported(asks) {
  for (let i = 0; i + 2 < asks.length; i++) if (asks[i + 2] <= asks[i] * pc.CLUSTER) return asks[i];
  const p = pc.lowLevel(asks);
  return p == null ? null : asks[Math.max(0, asks.indexOf(p) - 1)];
}
// The 24-hour price of the asks: { ex, stood }, or null. one: the ten cheapest asks, one per seller. An ask of LONG hours with a newer one
// at its price or under it is left out and stays an upper limit (opt.unsold of src/sellPrice.js). Too few newer asks give no day price.
function dayOf(one) {
  const d = sellPrice.dayPrice(one, {}), is = (r) => r.hours != null && r.hours >= LONG, old = one.find(is);
  if (!d || !old || !one.some((r) => !is(r) && r.ex <= old.ex * 1.001)) return d && { ex: d.ex, stood: null };
  const e = sellPrice.dayPrice(one.filter((r) => !is(r)), { unsold: { ex: old.ex, hours: old.hours } }), ex = e && Math.min(d.ex, e.ex);
  return e && { ex, stood: old.ex * sellPrice.UNDER <= ex * 1.02 ? round(old.hours) : null };
}
// The figures of one search answer. r: { total, listings: [{ amount, currency, at, seller }] } of the price check's
// market. One seller counts once, at the cheapest ask.
function readListings(r, rates, now) {
  const t = now || Date.now();
  const rows = [];
  for (const l of (r && r.listings) || []) {
    const rate = rates[l.currency];
    if (rate > 0 && l.amount > 0) rows.push({ ex: l.amount * rate, hours: l.at > 0 && l.at <= t ? (t - l.at) / HOUR : null, seller: l.seller || '', div: l.currency === 'divine' });
  }
  const one = sellPrice.bySeller(rows).slice(0, 10);
  const asks = one.map((x) => round(x.ex));
  const hours = one.slice(0, 5).filter((x) => x.hours != null).map((x) => x.hours).sort((a, b) => a - b);
  const day = one.some((x) => !x.seller) ? null : dayOf(one); // the 24-hour price needs the sellers
  return { total: (r && r.total) || 0, asks, price: asks.length ? pc.lowLevel(asks) : null, floor: asks.length ? supported(asks) : null, age: hours.length >= 3 ? round(hours[Math.floor(hours.length / 2)]) : null, day: day ? round(day.ex) : null, stood: day ? day.stood : null, div: one.length ? Math.round(one.filter((x) => x.div).length / one.length * 100) / 100 : 1 };
}

// ---------- the table ----------
const empty = () => ({ v: 1, groups: {} });
function readingOf(r) {
  if (!r || typeof r !== 'object' || !(r.at > 0) || !pos(r.price)) return null;
  const asks = (Array.isArray(r.asks) ? r.asks : []).filter(pos).slice(0, 10);
  return Object.assign({
    at: r.at, league: String(r.league || ''), divine: pos(r.divine) || 0, total: pos(r.total) || 0, asks, price: r.price, floor: pos(r.floor) || (asks.length ? supported(asks) : null),
    day: pos(r.day), stood: pos(r.stood), age: typeof r.age === 'number' && r.age >= 0 ? r.age : null, src: SOURCES[r.src] ? r.src : 'trade', q: String(r.q || '')
  }, typeof r.div === 'number' && r.div >= 0 && r.div < 1 ? { div: r.div } : null);
}
const dayName = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
// Over MAX readings: the first reading of a day that has another one goes, then the oldest.
function thin(list) {
  const a = list.slice();
  while (a.length > MAX) { const i = a.findIndex((r, k) => k + 1 < a.length && dayName(r.at) === dayName(a[k + 1].at)); a.splice(Math.max(0, i), 1); }
  return a;
}
function addTo(list, r) {
  const twin = list.find((x) => x.q === r.q && x.league === r.league && Math.abs(x.at - r.at) < SAME && x.total === r.total && Math.abs(x.price / r.price - 1) < 0.001);
  if (twin && twin.asks.length >= r.asks.length) return list;
  return thin(list.filter((x) => x !== twin && x.at !== r.at).concat([r]).sort((a, b) => a.at - b.at));
}
function put(table, key, reading) {
  const r = readingOf(reading);
  const t = table && table.groups ? table : empty();
  if (!r || !key) return t;
  const groups = Object.assign({}, t.groups, { [key]: addTo(t.groups[key] || [], r) });
  // Single items have a limit of their own, so price checks do not push a target's group out.
  const last = (k) => groups[k][groups[k].length - 1].at;
  for (const [mine, most] of [[(k) => !/^item:/.test(k), GROUPS], [(k) => /^item:/.test(k), ITEMS]]) {
    const keys = Object.keys(groups).filter(mine);
    if (keys.length > most) for (const k of keys.sort((a, b) => last(a) - last(b)).slice(0, keys.length - most)) delete groups[k];
  }
  return { v: 1, groups };
}
// The table of a file. Unusable readings are left out.
function clean(raw) {
  let out = empty();
  const groups = (raw && raw.groups) || {};
  for (const key of Object.keys(groups)) for (const r of Array.isArray(groups[key]) ? groups[key] : []) out = put(out, key, r);
  return out;
}
// Two tables as one: every reading of both, the same reading once.
function join(a, b) {
  let out = a && a.groups ? a : empty();
  const groups = (b && b.groups) || {};
  for (const key of Object.keys(groups)) for (const r of Array.isArray(groups[key]) ? groups[key] : []) out = put(out, key, r);
  return out;
}
// Every group of one Measure result of a target (craftTargets.measure). o: { src, q(group key) -> hash of its search }.
function putResult(table, id, res, o) {
  let out = table && table.groups ? table : empty();
  if (!res || !res.states) return out;
  for (const k of Object.keys(res.states)) {
    const s = res.states[k];
    if (s && !s.error) out = put(out, keyOf(id, k), Object.assign({}, s, { at: s.readAt > 0 ? s.readAt : res.at, league: res.league, divine: res.divine, src: (o && o.src) || (res.auto ? 'auto' : 'trade'), q: o && o.q ? o.q(k) : '' }));
  }
  return out;
}
// The reading of a price check verdict (src/priceCheck.js). null when nothing was measured.
function fromVerdict(v, o) {
  const row = v && v.rows && v.rows[v.from >= 0 ? v.from : 0];
  if (!row || !row.ex || !row.ex.length || v.est == null) return null;
  const asks = row.ex.slice(0, 10);
  return readingOf(Object.assign({ at: Date.now(), src: 'check' }, o || {}, { total: row.total, asks, price: pc.lowLevel(asks), floor: supported(asks), day: v.day }));
}
// The first table, from what earlier versions stored. seed: data/craft-target-prices.json targets. stored: the results in
// the settings. log: text of exit.log. keysOf(id): the group keys of a target in the order of the log, or null.
// league: the league of the log lines. q(id, group): hash of the search. The log holds the group price and the count only.
function start(o) {
  let out = empty();
  const rates = [];
  const from = (set, src) => {
    for (const id of Object.keys(set || {})) {
      const r = set[id];
      if (!r || !(r.at > 0)) continue;
      // past: the older readings of a result, without their asks.
      for (const x of (Array.isArray(r.past) ? r.past : []).map((p) => Object.assign({ league: r.league, auto: r.auto }, p)).concat([r])) {
        if (x.divine > 0) rates.push([x.at, x.divine]);
        out = putResult(out, id, x, { src, q: (k) => o.q(id, k) });
      }
    }
  };
  from(o.seed, 'shipped');
  from(o.stored, '');
  const rateAt = (at) => rates.reduce((a, b) => (!a || Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a), null);
  for (const line of String(o.log || '').split('\n')) {
    const m = /^(\S+) craft target (?:\((12-hour run)\) )?(\{.*\})/.exec(line);
    if (!m) continue;
    let j; try { j = JSON.parse(m[3]); } catch (_) { continue; }
    const at = Date.parse(m[1]), keys = o.keysOf(j.id), rate = rateAt(at);
    if (!(at > 0) || !keys || !rate || !Array.isArray(j.prices) || keys.length !== j.prices.length) continue;
    keys.forEach((k, i) => { out = put(out, keyOf(j.id, k), { at, league: o.league, divine: rate[1], total: (j.listed || [])[i], price: j.prices[i], src: 'log', q: o.q(j.id, k) }); });
  }
  return out;
}

// ---------- one value ----------
// The price a result counts at in one reading: the 24-hour price, or the strict price.
const netOf = (r) => (r.day != null ? r.day : r.floor != null ? r.floor * (1 - UNDER) : null);
// The price to list a result at. o: { floor, day }. The same rule as "List at" of the price window: the price of a sale within a day.
const listOf = (o) => (o.day > 0 ? o.day : o.floor > 0 ? o.floor : null);
// Readings on different days. Two readings count apart when APART hours or more lie between them.
function dayCount(list) {
  let n = 0, last = 0;
  for (const r of list) if (!n || (dayName(r.at) !== dayName(last) && r.at - last >= APART * HOUR)) { n++; last = r.at; }
  return n;
}
// o: { now, league, divine, q, sales: [{ ex, at }] recorded sales of this result in Exalted Orbs of today }
// Prices are in today's money: a reading keeps the Divine rate of its day, and moves with it by its share of asks in Divine Orbs. null without a reading that has asks.
//   { key, at, hours, src, total, asks, price, floor, day, stood, age    the newest reading. A reading of the log has no asks: the
//                     asks of the reading before it count, moved by the change of the group price
//     age             null when it was not read. For a reading of the log: the age at the reading before it plus the hours between
//     mid             median group price of the last 7 days
//     list            list price of a result: the 24-hour price, or the lowest supported ask when the reading has none
//     sale, basis     price of a result, and where it comes from: 'day', 'strict', 'mid' (the median of the readings) or 'sale'
//     n, days, low, high, spread    readings of the last 7 days: count, different days, range of the group price, high / low
//     trust           'measured' from 3 days on or with a sale, 'estimate' before
//     sales, sold }   recorded sales of the last SALE_DAYS days: count, and the middle price of the last 5 or null
function value(table, key, o) {
  const now = o.now || Date.now();
  const list = ((table && table.groups && table.groups[key]) || []).filter((r) => (!o.league || !r.league || r.league === o.league) && (!o.q || !r.q || r.q === o.q)).map((r) => {
    const k = r.divine > 0 && o.divine > 0 ? 1 + (o.divine / r.divine - 1) * (r.div == null ? 1 : r.div) : 1;
    const x = (v) => (v == null ? null : v * k);
    return Object.assign({}, r, { asks: r.asks.map(x), price: x(r.price), floor: x(r.floor), day: x(r.day) });
  });
  const full = list.filter((r) => r.asks.length).pop();
  if (!full) return null;
  const last = list[list.length - 1], k = last.price / full.price;
  const cur = last.asks.length ? last : Object.assign({}, last, { asks: full.asks.map((x) => x * k), floor: full.floor * k, day: full.day == null ? null : full.day * k, age: full.age == null ? null : round(full.age + Math.max(0, last.at - full.at) / HOUR) });
  const live = list.filter((r) => now - r.at <= WINDOW * 24 * HOUR);
  const near = live.length ? live : [cur];
  const nets = near.map((r) => (netOf(r) != null ? netOf(r) : netOf(full) * r.price / full.price));
  const prices = near.map((r) => r.price);
  const sales = (o.sales || []).filter((s) => s && s.ex > 0 && !(s.at > 0 && now - s.at > SALE_DAYS * 24 * HOUR));
  const out = {
    key, at: cur.at, hours: Math.max(0, (now - cur.at) / HOUR), src: cur.src, total: cur.total, asks: cur.asks, price: cur.price, floor: cur.floor, day: cur.day, stood: cur.stood || null, age: cur.age, list: listOf(cur) || cur.price,
    sale: Math.min(netOf(cur), mid(nets)), basis: cur.day != null ? 'day' : 'strict', mid: mid(prices),
    n: near.length, days: dayCount(near), low: Math.min(...prices), high: Math.max(...prices), spread: Math.max(...prices) / Math.min(...prices), sales: sales.length
  };
  if (out.sale < netOf(cur) * 0.999) out.basis = 'mid';
  const sold = mid(sales.slice(-5).map((s) => s.ex));
  out.sold = sold;
  if (sold != null && sold < out.sale) { out.sale = sold; out.basis = 'sale'; }
  out.trust = out.days >= 3 || out.sales ? 'measured' : 'estimate';
  return out;
}
// Why a group gives no firm price, or ''. buy: the group of the item to buy. Its age says nothing about a sale.
function unfirm(v, buy) {
  return !v ? 'No reading.' : v.total < FIRM ? 'Under ' + FIRM + ' listings.' : v.asks.length < ASKS ? 'Under ' + ASKS + ' priced asks.'
    : v.hours > FRESH ? 'The last reading is over ' + FRESH + ' hours old.'
    : !buy && v.age == null ? 'The age of the cheapest asks is not known.'
    : !buy && v.age > STALE ? 'The cheapest asks have stood for over ' + STALE + ' hours.'
    : !buy && v.stood ? 'An ask at this price has stood for ' + span(v.stood) + ', and newer ones ask the same or less.' : '';
}
// Price of a bought item: the average of the n cheapest asks from the lowest supported ask up. With a median group price
// over the newest one, the asks count at the median level.
function buyAt(v, n) {
  const asks = v.asks.filter((a) => a >= (v.floor || 0) - 1e-9).slice(0, Math.max(1, n));
  return asks.length ? asks.reduce((a, b) => a + b, 0) / asks.length * Math.max(1, v.mid / v.price) : null;
}

const span = (h) => (h < 1 ? 'under 1 hour' : h < 48 ? Math.round(h) + (Math.round(h) === 1 ? ' hour' : ' hours') : Math.round(h / 24) + ' days');
const BASIS = { day: '24-hour price', strict: Math.round(UNDER * 100) + '% under the lowest supported ask', mid: 'median of the readings of ' + WINDOW + ' days, lower than the last one', sale: 'recorded sales' };
const spreadText = (v) => (v.n < 2 ? 'one reading' : 'highest ' + (Math.round(v.spread * 100) / 100) + ' times the lowest');
// The table for the page, the newest reading first. o: value()'s options with q(key) and sales(key) as functions, money(ex),
// label(key) -> text, '' leaves a group out.
function view(table, o) {
  const rows = [];
  for (const key of Object.keys((table && table.groups) || {})) {
    const label = o.label(key);
    const v = label ? value(table, key, Object.assign({}, o, { q: o.q ? o.q(key) : '', sales: o.sales ? o.sales(key) : [] })) : null;
    if (!v) continue;
    rows.push({
      key, label, at: v.at, priceText: o.money(v.price), saleText: o.money(v.sale), basisText: BASIS[v.basis], listingsText: v.total >= 10000 ? '10000 or more' : String(v.total),
      readingsText: v.n + (v.n === 1 ? ' reading' : ' readings') + ' on ' + v.days + (v.days === 1 ? ' day' : ' days'), spreadText: spreadText(v), ageText: span(v.hours), sourceText: SOURCES[v.src], note: unfirm(v)
    });
  }
  return rows.sort((a, b) => b.at - a.at);
}

module.exports = {
  empty, clean, put, putResult, join, fromVerdict, start, value, unfirm, buyAt, supported, readListings, view, keyOf, itemKey, defOf, netOf, listOf, dayCount, spreadText, span,
  UNDER, FIRM, ASKS, STALE, LONG, MAX, WINDOW, APART, GROUPS, ITEMS, FRESH, SALE_DAYS, BASIS, SOURCES
};
