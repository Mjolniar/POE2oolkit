'use strict';
// Index of the listings and searches that the app has read on the trade site. It holds asks. An ask is an unsold offer.
// The module sends no request. It keeps every search answer. For a search without a measured price it has, in this order:
//   same      the second lowest ask of the same search, read by something else
//   near      the second lowest ask of a search with the same filters and least values within 28%
//   rough     square root of floor times ceiling, when the ceiling is at most SPREAD times the floor
//   floor     the second lowest ask of a search that finds everything the unread search finds
//   ceiling   the second lowest ask of a search inside the unread one, or of stored listings that pass its filters
// near and rough are shown when the self test is good (GATE_NEAR, GATE_ALL). same is shown without it, except in a class where the self
// test found it bad (GATE_CLASS). The self test compares each stored reading of 3 Exalted Orbs or more with the figure that older answers
// give. A figure names its asks and its age.
// A measured price is never changed by this module. A figure gives no profit and no go-ahead for a craft.
//
// Folder capture/listing-index:
//   L-2026-12-28.jsonl   one line per listing: a new one, or one last written REWRITE days ago. Later asks are in the answers
//   R-2026-12-28.jsonl   one line per search answer { q, a, n, y, u }, the definition of a search { def, ... } once a day, { own } for
//                        a listing of the user, { fl: [minute, floor, price] } for a copied item with a floor and a measured price
//   cells-<league>.json  definitions, one row per search and day, the last self test (gate), floors of copied items, own listings
//   salt.txt             made once. The seller of a listing is stored as a hash with it
// The first line of a day file, of each change of league and of each hour: { lg: league }.
//   listing   i first 12 characters of the listing id   s seller hash   c trade category   b base type   r N, M or R   v item level
//             p [amount, currency]   t listed, a read (minutes)   l [[stat number, value, tier]]   f fractured,
//             g desecrated, h crafted stat numbers   m implicit, enchant and rune lines [[number, value]]
//             d [DPS, physical DPS, elemental DPS, armour, evasion, energy shield], null when the site gave none
//             x corrupted   k rune sockets   n [prefixes, suffixes]   u uses left of a tablet   q search   o earlier asks
//   currency  'e' Exalted, 'c' Chaos, 'd' Divine, or the id of the trade site
//   answer    q search   a minute   n listings on the site   y [[amount, currency, hours listed, listing, seller]] in site
//             order   u 1: a price filter or another sort, so its asks are no figure
//   definition  def hash of the filters, or of the body when un is 1   c category   r rarity option   iv item level   b base type
//             x corrupted 0 no, 1 yes, 2 any   st [[filter, least value or null]]   cnt [{ n, of: [[filter, min]] }] at least n
//             of these   nt lines that must be absent   ft { dps, pdps, edps, ar, ev, es, aps, rune_sockets } least values
//             un 1: a filter this module does not know
//   filter    '123' any explicit line with stat number 123, 'f123' fractured, 'd123' desecrated, 'c123' crafted, 'i123'
//             implicit, 'e123' enchant, 'r123' rune, or a total: life, ele, chaos, fire, cold, lightning, str, dex, int, openP,
//             openS, uses
//   day row   [day, amount, currency, middle ask, sellers, listings on the site, asks that stood 24 hours]. Under two sellers: amount 0
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const safeFile = require('./safeFile');
const pc = require('./priceCheck');
const cv = require('./craftValues');
const iv = require('./itemValue');
const sellPrice = require('./sellPrice');

const LIMITS = {
  HOURS: 72,            // readings older than this do not count for the order of searches
  SHOW_HOURS: 48,       // the same for a figure that is shown, and for the self test
  ITEM_HOURS: 24,       // the same for the floor of a copied item
  SELLERS: 4,           // sellers a search answer needs
  CEIL_SELLERS: 2,      // sellers the stored listings need for a ceiling
  TEXT_SELLERS: 7,      // sellers behind a ceiling that is shown
  NEAR: 0.25,           // ln: the largest gap between a least value and the one of a near search. 1.28 times
  SPREAD: 3,            // widest ceiling over floor for a rough figure
  CROSS: 1.25,          // a ceiling under the floor by more than this is a contradiction
  ITEM_FLOOR: 3,        // Exalted Orbs: a figure under this is not shown
  SITE_MAX: 10000,      // the site counts no further. 3 of 6 such answers over 3 Ex missed lower asks (2026-12-28)
  JOKE: 8,              // a gap of this factor between two asks parts the list
  JOKES: 3,             // this many asks under such a gap are a price level of their own. Two of them give no figure
  KEEP_DAYS: 14, DAY_ROWS: 90,
  GATE_NEAR: [10, 0.8], // figures of the same and of a near search in the self test, share within 2x: all classes
  GATE_CLASS: [5, 0.8], // a class with this many figures and a lower share shows none
  GATE_ALL: [30, 0.9], GATE_KIND: [5, 0.8], // rough figures between two searches: all kinds, one kind of item
  GATE_ITEM: [30, 0.1], // floors of copied items with a measured price, largest share of floors over 1.25 times it
  MAX_ROWS: 40000, MAX_MB: 40, MAX_DEFS: 20000
};
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;
const SAME = 3;         // minutes
const LOAD = 5;         // day files of listings that are read. Limits use the last 72 hours
const REWRITE = 2;      // days after which a listing that is still seen is written again. LOAD is over REWRITE and 72 hours together
const SELF_MAX = 3000, SELF_LOW = 600; // searches of one self test: with a reading of 3 Exalted Orbs or more, and under it
const SLICE = 15, REST = 15; // milliseconds of work and of rest in a long run
const ORDER_OLD = 12;   // hours: a group read later than this is not due
const CATALOG_OLD = 24; // hours: a search of the catalog is read again after this
const OWN = 500;        // own listings that are remembered
const FLOORS = 60;      // floors of copied items that are remembered
const POINT = 0.35;     // ln of the price one line point stands for, for weapons and side items: 148 read craft searches of 2026-12-28
const PAGE_ROWS = 15;   // rows of the list on the Prices page
const CUR = { exalted: 'e', chaos: 'c', divine: 'd', e: 'e', c: 'c', d: 'd' }, FULL = { e: 'exalted', c: 'chaos', d: 'divine' };
const curOf = (t) => CUR[t] || (typeof t === 'string' && /^[a-z][a-z-]{1,29}$/.test(t) ? t : '?');
const KIND = { weapon: 'weapon', jewel: 'jewel', jewellery: 'jewellery', armour: 'armour', caster: 'side', offhand: 'side', quiver: 'side' };
const CLASS = {};       // trade category -> [item class, group]
for (const c of Object.keys(pc.CLASSES)) if (!CLASS[pc.CLASSES[c][1]]) CLASS[pc.CLASSES[c][1]] = [c, pc.CLASSES[c][0]];
const kindOf = (c) => (CLASS[c] ? KIND[CLASS[c][1]] : 'other');
const OTHER = { 'map.tablet': 'Tablets', 'flask.charm': 'Charms', 'flask.life': 'Life Flasks', 'flask.mana': 'Mana Flasks', 'map.waystone': 'Waystones', 'sanctum.relic': 'Relics' };
const clsOf = (c) => (CLASS[c] ? CLASS[c][0] : OTHER[c] || c);
const hours = (now, minute) => Math.max(0, now / MIN - minute) / 60;
const sum = (a) => a.reduce((x, y) => x + y, 0);
// A long run is a generator. drain runs it at once. slices runs it in parts of SLICE milliseconds and waits while busy() is true.
const drain = (g) => { let r; do r = g.next(); while (!r.done); return r.value; };
const slices = (g, busy) => new Promise((done, fail) => {
  const part = () => {
    try {
      if (busy && busy()) { setTimeout(part, 2000); return; }
      const end = performance.now() + SLICE; let r; do r = g.next(); while (!r.done && performance.now() < end);
      if (r.done) done(r.value); else setTimeout(part, REST);
    } catch (e) { fail(e); }
  };
  part();
});
const r2 = (x) => Math.round(x * 100) / 100;

// ---------- stat numbers ----------
let table = null;
// { tpl: number -> template, nums: template -> [numbers], explicit: names with their suffix -> number }
function stats() {
  if (table) return table;
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8')); } catch (_) { return {}; } };
  const ts = read('trade-stats.json'), ex = read('trade-stats-extra.json'), tpl = {}, nums = {};
  const put = (name, n) => { const t = name.replace(/ \((local|jewel)\)$/, ''); if (!tpl[n]) tpl[n] = t; (nums[t] = nums[t] || new Set()).add(String(n)); };
  for (const map of [ts.explicit, ts.implicit]) for (const k of Object.keys(map || {})) put(k, map[k]);
  for (const k of Object.keys(ex.same || {})) for (const n of ex.same[k]) put(k, n);
  for (const k of Object.keys(ex.local || {})) put(k, ex.local[k]);
  return (table = { tpl, nums, explicit: ts.explicit || {}, re: {} });
}
const TOTALS = {
  life: ['pseudo_total_life', 'Total life'], ele: ['pseudo_total_elemental_resistance', 'Total elemental resistance'], chaos: ['pseudo_total_chaos_resistance', 'Total chaos resistance'],
  fire: ['pseudo_total_fire_resistance', 'Total fire resistance'], cold: ['pseudo_total_cold_resistance', 'Total cold resistance'], lightning: ['pseudo_total_lightning_resistance', 'Total lightning resistance'],
  str: ['pseudo_total_strength', 'Total strength'], dex: ['pseudo_total_dexterity', 'Total dexterity'], int: ['pseudo_total_intelligence', 'Total intelligence'],
  openP: ['pseudo_number_of_empty_prefix_mods', 'Open prefixes'], openS: ['pseudo_number_of_empty_suffix_mods', 'Open suffixes'], open: ['pseudo_number_of_empty_affix_mods', 'Open modifiers'], uses: ['pseudo_number_of_uses_remaining', 'Uses left']
};
const PSEUDO = {}; for (const k of Object.keys(TOTALS)) PSEUDO[TOTALS[k][0]] = k;
const TOTAL_TPL = { life: '# to maximum life', ele: '#% to fire resistance', chaos: '#% to chaos resistance', fire: '#% to fire resistance', cold: '#% to cold resistance', lightning: '#% to lightning resistance', str: '# to strength', dex: '# to dexterity', int: '# to intelligence' };
const PRE = { explicit: '', fractured: 'f', desecrated: 'd', crafted: 'c', implicit: 'i', enchant: 'e', rune: 'r' };
const split = (id) => { const m = /^([fdcier]?)(\d+)$/.exec(id); return m ? { k: m[1], n: m[2] } : null; };
const FT = { dps: 'DPS', pdps: 'physical DPS', edps: 'elemental DPS', ar: 'armour', ev: 'evasion', es: 'energy shield', aps: 'attacks per second', rune_sockets: 'rune sockets' };
const RES = /^#% to (fire|cold|lightning|chaos) resistance$/, RES2 = /^#% to (fire|cold|lightning) and (fire|cold|lightning|chaos) resistances$/, ATTR = /^# to (strength|dexterity|intelligence)$/, ATTR2 = /^# to (strength|dexterity|intelligence) and (strength|dexterity|intelligence)$/;
// The totals the site offers as filters. list: [[template, value]].
function totals(list) {
  const t = { life: 0, chaos: 0, fire: 0, cold: 0, lightning: 0, str: 0, dex: 0, int: 0 };
  for (const [tpl, v] of list) {
    let m;
    if (tpl === '# to maximum life') t.life += v;
    else if ((m = RES.exec(tpl))) t[m[1]] += v;
    else if ((m = RES2.exec(tpl))) { t[m[1]] += v; t[m[2]] += v; }
    else if (tpl === '#% to all elemental resistances') { t.fire += v; t.cold += v; t.lightning += v; }
    else if ((m = ATTR.exec(tpl))) t[m[1].slice(0, 3)] += v;
    else if ((m = ATTR2.exec(tpl))) { t[m[1].slice(0, 3)] += v; t[m[2].slice(0, 3)] += v; }
    else if (tpl === '# to all attributes') { t.str += v; t.dex += v; t.int += v; }
  }
  t.life += 2 * t.str;
  t.ele = t.fire + t.cold + t.lightning;
  return t;
}

// ---------- searches ----------
// The definition of a trade search body, or null for a body without a category.
function defOfBody(body) {
  const q = body && (body.query || body);
  if (!q || typeof q !== 'object') return null;
  const part = (k) => ((q.filters || {})[k] || {}).filters || {}, type = part('type_filters'), misc = part('misc_filters'), eq = part('equipment_filters');
  const c = String((type.category || {}).option || '');
  const d = { def: '', c, r: (type.rarity || {}).option || 'any', iv: (type.ilvl || {}).min || 0, b: typeof q.type === 'string' ? q.type : '', x: 2, st: [], cnt: [], nt: [], ft: {}, un: 0 };
  if (!c && !d.b) return null;
  d.def = cv.defOf(body);
  if (!c || q.name || q.term || (q.type && typeof q.type !== 'string') || !['any', 'nonunique', 'rare', 'magic', 'normal'].includes(d.r)) d.un = 1;
  if (q.status && !['securable', 'available'].includes(q.status.option)) d.un = 1;
  for (const k of Object.keys(type)) if (!['category', 'rarity', 'ilvl'].includes(k) || (type[k] || {}).max != null) d.un = 1;
  for (const k of Object.keys(misc)) { if (k === 'corrupted') d.x = { true: 1, false: 0 }[String((misc[k] || {}).option)]; else d.un = 1; }
  if (d.x === undefined) d.x = 2;
  for (const k of Object.keys(eq)) { const v = eq[k] || {}; if (FT[k] && v.max == null && v.min != null) d.ft[k] = +v.min; else d.un = 1; }
  for (const k of Object.keys(q.filters || {})) if (!['type_filters', 'misc_filters', 'equipment_filters', 'trade_filters'].includes(k)) d.un = 1;
  const trade = part('trade_filters'); if (Object.keys(trade).some((k) => k !== 'price')) d.un = 1;
  const one = (f) => {
    const m = /^(\w+)\.(?:stat_(\d+)|(\w+))$/.exec(String((f && f.id) || '')), v = (f && f.value) || {};
    const id = m && m[2] && PRE[m[1]] != null ? PRE[m[1]] + m[2] : m && m[1] === 'pseudo' ? PSEUDO[m[3]] : '';
    if (!id || v.max != null || v.option != null) { d.un = 1; return null; }
    return [id, v.min != null ? +v.min : null];
  };
  for (const g of q.stats || []) {
    if (!g || g.disabled) continue;
    const list = (g.filters || []).filter((f) => f && !f.disabled).map(one).filter(Boolean);
    if (!list.length) continue;
    if (g.type === 'and') d.st.push(...list);
    else if (g.type === 'count' && !(g.value || {}).max) group(d, (g.value || {}).min || 1, list);
    else if (g.type === 'not') d.nt.push(...list);
    else d.un = 1;
  }
  // Two bodies with the same filters are one search: the hash is made from the filters in a fixed order.
  const merged = new Map(); for (const [id, min] of d.st) if (!merged.has(id) || (min != null && !(merged.get(id) >= min))) merged.set(id, min);
  const sorted = (a) => a.slice().sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  d.st = sorted([...merged]); d.cnt = sorted(d.cnt.map((g) => ({ n: g.n, of: sorted(g.of) })));
  d.ft = Object.fromEntries(Object.keys(d.ft).sort().map((k) => [k, d.ft[k]]));
  if (!d.un) d.def = keyOf(d);
  return d;
}
const keyOf = (d) => cv.defOf([d.c, d.r, d.iv, d.b, d.x, d.st, d.cnt, d.nt || [], d.ft]);
// A group "at least n of these". An explicit filter also finds the fractured, desecrated and crafted form of its line (read on
// 37 searches of 2026-12-28), so a group of one line in several forms is one explicit filter.
function group(d, n, of) {
  if (n >= of.length) { d.st.push(...of); return; }
  const wide = of.find(([id]) => /^\d+$/.test(id));
  if (n === 1 && wide && of.every(([id, min]) => { const s = split(id); return s && s.n === wide[0] && !['i', 'e', 'r'].includes(s.k) && (wide[1] == null || (min != null && min >= wide[1])); })) d.st.push(wide);
  else d.cnt.push({ n, of });
}
// The other way: a search body with the filters of a definition. defOfBody gives the same definition for it. null: a filter this module
// does not know.
function bodyOf(d) {
  if (!d || d.un || !d.c) return null;
  const min = (v) => ({ min: v }), one = ([id, v]) => { const s = split(id); return Object.assign({ id: s ? Object.keys(PRE).find((k) => PRE[k] === s.k) + '.stat_' + s.n : 'pseudo.' + TOTALS[id][0] }, v == null ? null : { value: min(v) }); };
  const q = { status: { option: 'securable' }, stats: [{ type: 'and', filters: d.st.map(one) }], filters: { type_filters: { filters: { category: { option: d.c } } } } }, type = q.filters.type_filters.filters;
  if (d.b) q.type = d.b;
  if (d.r !== 'any') type.rarity = { option: d.r };
  if (d.iv) type.ilvl = min(d.iv);
  if (d.x !== 2) q.filters.misc_filters = { filters: { corrupted: { option: d.x ? 'true' : 'false' } } };
  if (Object.keys(d.ft).length) q.filters.equipment_filters = { filters: Object.fromEntries(Object.keys(d.ft).map((k) => [k, min(d.ft[k])])) };
  for (const g of d.cnt) q.stats.push({ type: 'count', value: min(g.n), filters: g.of.map(one) });
  if ((d.nt || []).length) q.stats.push({ type: 'not', filters: d.nt.map(one) });
  return { query: q, sort: { price: 'asc' } };
}
// A price filter or another sort: the asks of the answer start at the filter, so they are no floor.
const bent = (body) => { const p = (((body.query || body).filters || {}).trade_filters || {}).filters || {}; return p.price || (body.sort && body.sort.price !== 'asc') ? 1 : 0; };
// ---------- listings ----------
const plain = (t) => String(t || '').replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2');
const TURN = [['reduced', 'increased'], ['less', 'more'], ['slower', 'faster'], ['increased', 'reduced'], ['more', 'less'], ['faster', 'slower']];
// The value of a line as the site filters it: the mean of the numbers that its template holds. A line in the other
// direction ("20% reduced" for "#% increased") is negative. A line without a number has the value 1.
function valueOf(text, n) {
  const S = stats(), tpl = S.tpl[n];
  if (tpl && tpl.includes('#')) {
    const re = (S.re[n] = S.re[n] || new RegExp('^' + tpl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/#/g, '([+-]?\\d+(?:\\.\\d+)?)').replace(/^/, '[+]?') + '$'));
    const low = text.toLowerCase().trim(), mean = (m) => r2(sum(m.slice(1).map(Number)) / (m.length - 1));
    let m = re.exec(low);
    if (m) return mean(m);
    for (const [a, b] of TURN) if (low.includes(' ' + a + ' ') && (m = re.exec(low.replace(' ' + a + ' ', ' ' + b + ' ')))) return -mean(m);
  }
  const all = (text.match(/[+-]?\d+(\.\d+)?/g) || []).map(Number);
  return all.length ? r2(sum(all) / all.length) : 1;
}
const ONE = {}; // property name of a listing -> trade category
for (const c of Object.keys(pc.CLASSES)) ONE[c.replace(/^Foci$/, 'Focus').replace(/^Staves$/, 'Staff').replace(/^Quarterstaves$/, 'Quarterstaff').replace(/^Body Armours$/, 'Body Armour').replace(/^(Gloves|Boots)$/, '$1~').replace(/s$/, '').replace('~', '').toLowerCase()] = pc.CLASSES[c][1];
const catOfItem = (it) => ONE[plain(((it.properties || [])[0] || {}).name).trim().toLowerCase()] || '';
// A raw listing item (the item of a fetch answer) as the fields c to u of a record. null: Unique, Normal, unidentified or
// mirrored, or without a category.
function packItem(it, category) {
  if (!it || typeof it !== 'object' || !/^(Rare|Magic)$/.test(it.rarity) || it.identified === false || it.mirrored) return null;
  const c = category || catOfItem(it);
  if (!c) return null;
  const o = { c, b: String(it.baseType || ''), r: it.rarity[0], v: +it.ilvl || 0, l: [], f: [], g: [], h: [], m: [] }, sides = new Set();
  const line = (m, kind) => {
    const n = /stat_(\d+)$/.exec((m && m.hash) || ''), text = plain(m && m.description);
    const uses = /(\d+) uses? remaining/.exec(text); if (uses) o.u = +uses[1];
    if (!n) return;
    const v = valueOf(text, n[1]);
    if (kind === 'm') { o.m.push([+n[1], v]); return; }
    const ms = m.mods || [], tiers = ms.map((t) => +String((t && t.tier) || '').replace(/\D/g, '')).filter(Boolean), dom = m.domain || kind;
    for (const t of ms) if (t && /^[PS]/.test(t.tier || '')) sides.add(t.tier + '|' + t.name);
    o.l.push([+n[1], v, tiers.length ? Math.min(...tiers) : 0]);
    if (dom === 'fractured' || (m.flags && m.flags.fractured)) o.f.push(+n[1]);
    else if (dom === 'desecrated') o.g.push(+n[1]);
    else if (dom === 'crafted') o.h.push(+n[1]);
  };
  for (const [k, kind] of [['explicitMods', 'explicit'], ['fracturedMods', 'fractured'], ['desecratedMods', 'desecrated'], ['craftedMods', 'crafted'], ['implicitMods', 'm'], ['runeMods', 'm'], ['enchantMods', 'm']]) for (const m of Array.isArray(it[k]) ? it[k] : []) line(m, kind);
  const e = it.extended || {}, side = (s) => [...sides].filter((x) => x[0] === s).length;
  o.d = it.extended && typeof e === 'object' ? ['dps', 'pdps', 'edps', 'ar', 'ev', 'es'].map((k) => Math.round((+e[k] || 0) * 10) / 10) : null;
  o.x = it.corrupted ? 1 : 0;
  o.k = (Array.isArray(it.sockets) ? it.sockets : []).filter((s) => !s || s.type === 'rune' || s.type === undefined).length;
  o.n = [side('P'), side('S')];
  return o;
}
// The form the pass test reads: e every explicit line, f d c i by number, tot the totals of the site.
let ready = new WeakMap(); // listing -> that form
function prepare(x) {
  if (x.tot) return x;
  if (ready.has(x)) return ready.get(x);
  const S = stats(), o = { c: x.c, b: x.b, r: x.r, iv: x.v, x: x.x, e: {}, f: {}, d: {}, h: {}, i: {}, ft: { rune_sockets: x.k } };
  if (x.d) ['dps', 'pdps', 'edps', 'ar', 'ev', 'es'].forEach((k, i) => { o.ft[k] = x.d[i]; });
  const list = [], put = (m, n, v) => { m[n] = (m[n] || 0) + v; };
  for (const [n, v] of x.l) { put(o.e, n, v); list.push([S.tpl[n] || '', v]); if (x.f.includes(n)) put(o.f, n, v); if (x.g.includes(n)) put(o.d, n, v); if ((x.h || []).includes(n)) put(o.h, n, v); }
  for (const [n, v] of x.m) { put(o.i, n, v); list.push([S.tpl[n] || '', v]); }
  o.tot = totals(list);
  const cap = CLASS[x.c] && CLASS[x.c][1] === 'jewel' ? 2 : 3;
  if (x.n && x.r === 'R' && x.n[0] + x.n[1] > 0) { o.tot.openP = cap - x.n[0]; o.tot.openS = cap - x.n[1]; o.tot.open = o.tot.openP + o.tot.openS; }
  if (x.u) o.tot.uses = x.u;
  ready.set(x, o);
  return o;
}
// The same form for a copied item (priceCheck.plan). The number of a line is not in the text, so every number with this
// text counts. A listing shows defences at 20% quality and jewellery lines with the bonus of a catalyst, so both are raised.
const raised = (m, l) => (pc.raised ? pc.raised(m, l) : l);
// The stat numbers of an item line and its value there. "20% reduced" counts as -20 of "#% increased", a chance without a number as 100.
function numsOf(tpl, v) {
  const N = stats().nums; if (N[tpl]) return [N[tpl], v];
  for (const [a, b] of TURN) { const t = tpl.replace(' ' + a + ' ', ' ' + b + ' '); if (t !== tpl && N[t]) return [N[t], -v]; }
  return [N['#% chance to ' + tpl] || [], 100];
}
function prepareText(p) {
  const it = p && p.parsed;
  if (!p || !p.ok || !it || p.unique || !/^(Rare|Magic)/.test(it.rarity || '') || !p.category || it.unidentified || it.mirrored) return null;
  const g = p.group, dps = (k) => (g === 'weapon' ? +(p.item[k + 'Q'] || p.item[k]) || 0 : 0), q = +it.quality || 0;
  const lift = it.corrupted || q >= 20 ? 1 : 1.2 / (1 + q / 100), def = (k) => Math.round(((p.props || {})[k] || 0) * lift);
  const base = p.tablet ? p.tablet.type : it.rarity[0] === 'M' ? (pc.magicBaseType ? pc.magicBaseType(it) : '') : it.base;
  const o = { c: p.category, b: base || '', r: it.rarity[0], iv: +it.ilvl || 0, x: it.corrupted ? 1 : 0, e: {}, f: {}, d: {}, h: {}, i: {}, ft: { dps: dps('dps'), pdps: dps('pdps'), edps: g === 'weapon' ? +p.item.edps || 0 : 0, ar: def('ar'), ev: def('ev'), es: def('es'), rune_sockets: +it.sockets || 0 } };
  const list = [], put = (t, n, v) => { t[n] = (t[n] || 0) + v; };
  for (const m of it.mods || []) for (const raw of m.lines || []) {
    const l = raised(m, raw), outer = /implicit|rune|enchant|corruption/.test(m.kind), v = l.values && l.values.length ? sum(l.values) / l.values.length : 1;
    list.push([l.tpl, v]);
    if (p.tablet && !outer) continue;
    const [nums, w] = numsOf(l.tpl, v);
    for (const n of nums) {
      if (outer) put(o.i, n, w); else { put(o.e, n, w); if (m.kind === 'fractured') put(o.f, n, w); if (m.desecrated || m.kind === 'desecrated') put(o.d, n, w); if (m.kind === 'crafted') put(o.h, n, w); }
    }
  }
  // The lines of a tablet have other texts on the site. The plan has their numbers.
  if (p.tablet) for (const k of (p.picks || []).concat(p.extra || [])) for (const id of [k.id].concat(k.alts || [])) { const n = /stat_(\d+)$/.exec(id || ''); if (n) put(o.e, n[1], k.flag ? 1 : k.value); }
  o.tot = totals(list);
  if (p.open && it.rarity[0] === 'R') { o.tot.openP = p.open.p; o.tot.openS = p.open.s; o.tot.open = p.open.p + p.open.s; }
  if (p.tablet && p.tablet.uses) o.tot.uses = p.tablet.uses;
  return o;
}

// ---------- tests ----------
// Does a filter hold: true, false, or null when the record has no such field.
function holds(o, [id, min]) {
  const s = split(id);
  let v;
  if (!s) { v = o.tot[id]; if (v == null) return null; } else if (s.k === 'e' || s.k === 'r') { v = o.i[s.n]; } else v = (s.k === '' ? o.e : s.k === 'f' ? o.f : s.k === 'd' ? o.d : s.k === 'c' ? o.h : o.i)[s.n];
  return v != null && (min == null || v >= min - 0.011);
}
const RAR = { rare: 'R', magic: 'M', normal: 'N' };
// Does a listing pass the filters of a search: true, false, or null when a filter cannot be tested.
function passes(item, def) {
  if (!item || !def || def.un) return null;
  const o = prepare(item);
  if (o.c !== def.c || (RAR[def.r] && RAR[def.r] !== o.r) || (def.x !== 2 && def.x !== o.x) || (def.iv && o.iv < def.iv) || (def.b && def.b !== o.b)) return false;
  let sure = true;
  for (const k of Object.keys(def.ft)) { const v = o.ft[k]; if (v == null) sure = false; else if (v < def.ft[k] - 0.051) return false; }
  for (const f of def.st) { const h = holds(o, f); if (h === null) sure = false; else if (!h) return false; }
  for (const g of def.cnt) { let yes = 0, open = 0; for (const f of g.of) { const h = holds(o, f); if (h === null) open++; else if (h) yes++; } if (yes >= g.n) continue; if (yes + open >= g.n) sure = false; else return false; }
  for (const f of def.nt || []) if (holds(o, f)) return false;
  return sure ? true : null;
}
// A search as an item that has its least values and nothing else.
function least(d) {
  if (d._) return d._;
  const S = stats(), o = { e: {}, f: {}, d: {}, h: {}, i: {}, ft: Object.assign({}, d.ft) }, list = [], tot = {};
  o.ft.dps = Math.max(o.ft.dps || 0, (o.ft.pdps || 0) + (o.ft.edps || 0));
  const put = ([id, min]) => {
    const s = split(id), v = min == null ? 1 : min;
    if (!s) { tot[id] = Math.max(tot[id] == null ? -Infinity : tot[id], v); return; }
    const m = s.k === 'f' ? o.f : s.k === 'd' ? o.d : s.k === 'c' ? o.h : s.k ? o.i : null;
    if (m) m[s.n] = Math.max(m[s.n] == null ? -Infinity : m[s.n], v);
    if ('ier'.includes(s.k) && s.k) { if (o.i[s.n] === v) list.push([S.tpl[s.n] || '', v]); return; }
    o.e[s.n] = Math.max(o.e[s.n] == null ? -Infinity : o.e[s.n], v);
  };
  d.st.forEach(put);
  for (const g of d.cnt) {
    if (g.n >= g.of.length) { g.of.forEach(put); continue; }
    const nums = new Set(g.of.map((f) => (split(f[0]) || { n: f[0] }).n));
    if (nums.size === 1 && g.of.every((f) => { const s = split(f[0]); return s && !'ier'.includes(s.k || '-'); })) put([[...nums][0], g.of.some((f) => f[1] == null) ? null : Math.min(...g.of.map((f) => f[1]))]);
  }
  for (const n of Object.keys(o.e)) list.push([S.tpl[n] || '', o.e[n]]);
  o.tot = totals(list);
  for (const k of ['openP', 'openS', 'open', 'uses']) delete o.tot[k];
  for (const k of Object.keys(tot)) o.tot[k] = Math.max(o.tot[k] || 0, tot[k]);
  o.tot.ele = Math.max(o.tot.ele || 0, sum(['fire', 'cold', 'lightning'].map((k) => o.tot[k] || 0)));
  Object.defineProperty(d, '_', { value: o, enumerable: false, configurable: true });
  return o;
}
// A search as the plan of an item with its least values, for o.estimate. null for items without such an estimate.
function planOf(d) {
  const [cls, g] = CLASS[d.c] || [], S = stats(), lines = []; if (!/^(jewellery|armour)$/.test(g)) return null;
  const put = ([id, min]) => { const m = split(id), tpl = m ? !'ier'.includes(m.k || '-') && S.tpl[m.n] : TOTAL_TPL[id]; if (tpl) lines.push({ tpl, text: tpl, value: min == null ? 1 : min, tier: 1 }); };
  d.st.forEach(put); for (const c of d.cnt) c.of.slice(0, c.n).forEach(put);
  if (g === 'armour' && (d.ft.ar || d.ft.ev || d.ft.es)) { const tpl = d.ft.ar ? '#% increased armour' : d.ft.es ? '#% increased energy shield' : '#% increased evasion rating'; lines.push({ tpl, text: tpl, value: iv.topRoll(cls, tpl) * 0.8, tier: 2 }); }
  return lines.length ? { ok: true, item: { itemClass: cls, rarity: d.r === 'magic' ? 'Magic' : 'Rare', dpsQ: 0, corrupted: d.x === 1 }, group: g, value: { lines, sockets: d.ft.rune_sockets || 0 }, picks: [] } : null;
}
const RANK = { any: 0, nonunique: 1, rare: 2, magic: 2, normal: 2 };
// Every listing that search n finds is also found by search w.
function inside(n, w) {
  if (!n || !w || n.un || w.un || n.c !== w.c || !(n.r === w.r || RANK[w.r] < RANK[n.r])) return false;
  if ((n.iv || 0) < (w.iv || 0) || (w.b && w.b !== n.b)) return false;
  // A search for any state also finds corrupted items, so it lies inside "any" only.
  if (w.x !== 2 && n.x !== w.x) return false;
  const o = least(n);
  for (const k of Object.keys(w.ft)) if (!((o.ft[k] || 0) >= w.ft[k])) return false;
  for (const f of w.st) if (!holds(o, f)) return false;
  for (const g of w.cnt) {
    if (g.of.filter((f) => holds(o, f)).length >= g.n) continue;
    // The same group with least values as high or higher.
    if (!n.cnt.some((h) => h.n >= g.n && h.of.every((a) => g.of.some((b) => a[0] === b[0] && (b[1] == null || (a[1] != null && a[1] >= b[1])))))) return false;
  }
  for (const f of w.nt || []) if (!(n.nt || []).some((a) => a[0] === f[0] && (a[1] == null || (f[1] != null && a[1] <= f[1])))) return false;
  return true;
}
const nFilters = (d) => d.st.length + d.cnt.length + (d.nt || []).length + Object.keys(d.ft).length + (d.iv ? 1 : 0) + (d.b ? 1 : 0);
// Two searches with one signature have the same filters. Their least values can differ.
const signOf = (d) => (d.un ? '' : JSON.stringify([d.c, d.r, d.iv >= 80, d.b, d.x === 1, d.st.map((f) => f[0]).sort(), d.cnt.map((g) => g.n + ' ' + g.of.map((f) => f[0]).sort().join()).sort(), (d.nt || []).map((f) => f[0]).sort(), Object.keys(d.ft).sort()]));
const minsOf = (d) => new Map(d.st.concat(...d.cnt.map((g) => g.of), Object.entries(d.ft)));
// The largest gap between the least values of two searches with one signature, as ln.
function gapOf(a, b) {
  const y = minsOf(b); let g = 0;
  for (const [k, v] of minsOf(a)) { const w = y.get(k); if (v == null && w == null) continue; g = Math.max(g, v > 0 && w > 0 ? Math.abs(Math.log(v / w)) : v === w ? 0 : 9); }
  return g;
}

// ---------- asks ----------
// rates: Exalted Orbs for one of each currency, by its id on the trade site. null: no rate.
const toEx = (amount, currency, rates) => { const c = CUR[currency] || currency, v = c === 'e' ? 1 : (rates || {})[FULL[c] || c]; return amount > 0 && v > 0 ? amount * v : null; };
// The asks a figure is made of. asks: in Exalted Orbs, cheapest first. A gap of over JOKE times parts the list. JOKES asks or more under
// it, or fewer than SELLERS above it: the list ends there. Two asks under it: which side is the price is not known, no figure. One ask
// under it: the second lowest ask is the first one above the gap.
function level(asks) {
  const ex = (x) => x.ex || x;
  for (let i = 1; i < asks.length; i++) if (ex(asks[i]) > LIMITS.JOKE * ex(asks[i - 1])) { if (i >= LIMITS.JOKES || asks.length - i < LIMITS.SELLERS) return asks.slice(0, i); if (i > 1) return []; }
  return asks;
}
// The second lowest ask of a list, one ask per seller. Fewer than two, or two under a gap: null.
const second = (asks) => { const a = level(asks.slice().sort((x, y) => (x.ex || x) - (y.ex || y))); return a.length > 1 ? a[1] : null; };

// ---------- texts ----------
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// The name of a line. Of two lines with the same words the one that is not flat gets its unit: "Armour" and "Armour (increased %)".
let namesakes = null; // name -> how many lines have it, without and with its unit
const shortName = (tpl) => (tpl.includes('#') ? iv.lineName(tpl.replace(/#/g, '1')) : tpl).toLowerCase();
const unitOf = (tpl) => { const m = /^#% (increased|reduced|more|less) /.exec(tpl); return m ? ' (' + m[1] + ' %)' : /^adds # to #/.test(tpl) ? ' (added)' : /#%/.test(tpl) ? ' (%)' : ''; };
function nameOf(tpl) {
  if (!namesakes) { namesakes = [new Map(), new Map()]; for (const t of new Set(Object.values(stats().tpl))) [shortName(t), shortName(t) + unitOf(t)].forEach((k, i) => namesakes[i].set(k, (namesakes[i].get(k) || 0) + 1)); }
  const n = shortName(tpl), full = n + unitOf(tpl);
  return namesakes[0].get(n) < 2 ? n : namesakes[1].get(full) < 2 ? full : tpl;
}
const FORM = { f: ' (fractured)', d: ' (desecrated)', c: ' (crafted)', i: ' (implicit)', e: ' (enchant)', r: ' (rune)' };
function lineText(id) {
  if (TOTALS[id]) return TOTALS[id][1];
  const s = split(id), tpl = s && stats().tpl[s.n];
  return tpl ? cap(nameOf(tpl)) + (FORM[s.k] || '') : 'Line ' + (s ? s.n : id);
}
// A line with its least value: "Movement speed 35", "Gain 20% of damage as extra cold damage". X: any value. A line without a number has none.
function withMin([id, min]) {
  const s = split(id), tpl = s && stats().tpl[s.n];
  if (tpl && !tpl.includes('#')) return lineText(id);
  if (tpl && tpl.split('#').length === 2 && !/^#|^adds # /.test(tpl)) return cap(tpl.replace('#', min == null ? 'X' : min)) + (FORM[s.k] || '');
  return lineText(id) + (min == null ? '' : ' ' + min);
}
// A search in words: "Rare Fire Quiver, item level 82, Attack speed 11, Total life 100".
function defText(d) {
  const out = [];
  const head = [d.x === 1 ? 'Corrupted' : '', d.r === 'nonunique' || d.r === 'any' ? '' : cap(d.r), d.b || clsOf(d.c)].filter(Boolean).join(' ');
  if (d.iv) out.push('item level ' + d.iv);
  for (const k of Object.keys(d.ft)) out.push(FT[k] + ' ' + d.ft[k]);
  for (const f of d.st) out.push(withMin(f));
  for (const g of d.cnt) {
    const names = [...new Set(g.of.map((f) => withMin([(split(f[0]) || { n: f[0] }).n, f[1]])))];
    out.push(names.length === 1 ? names[0] : g.n + ' of: ' + names.join(' / '));
  }
  for (const f of d.nt || []) out.push('without ' + lineText(f[0]));
  return head + (out.length ? ': ' + out.join(', ') : '');
}
const count = (n, one, many) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many || one + 's');
function ageText(ms) {
  const h = ms / HOUR;
  return h < 1 ? 'under 1 hour old' : h < 48 ? count(Math.round(h), 'hour') + ' old' : count(Math.round(h / 24), 'day') + ' old';
}

// ---------- the index ----------
// o: { dir, now, rates, league, own, log, catalog, estimate }
//   dir         the folder. now(): milliseconds. rates(): Exalted Orbs for one of each currency. league: a name or a function
//   own(id)     true for the user's own listing, by the first 12 characters of its id
//   catalog     searches worth a read [{ id, name, class, why, body }]. Default: data/index-catalog.json
//   estimate    a plan of an item -> Exalted Orbs or null (src/firstEstimate.js), for the order of unread searches only
function makeIndex(o) {
  o = o || {};
  const dir = o.dir, now = o.now || Date.now, log = o.log || (() => {});
  const rates = () => { try { return (typeof o.rates === 'function' ? o.rates() : o.rates) || {}; } catch (_) { return {}; } };
  const league = () => { try { return String((typeof o.league === 'function' ? o.league() : o.league) || ''); } catch (_) { return ''; } };
  const own = (id) => { try { return !!((S && S.own.has(id)) || (o.own && o.own(id))); } catch (_) { return false; } };
  const said = new Set(), note = (t) => { if (!said.has(t)) { said.add(t); try { log('listing index: ' + t); } catch (_) { /* log only */ } } };
  let S = null, loading = null;
  const dayNo = (ms) => Math.floor((ms - new Date(ms).getTimezoneOffset() * MIN) / DAY), dayName = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const file = (n) => path.join(dir, n), cellsFile = (lg) => file('cells-' + (lg.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'none') + '.json');
  const blank = (lg) => ({ league: lg, salt: '', defs: new Map(), reads: new Map(), byCat: new Map(), bySign: new Map(), day: {}, gate: null, floors: [], own: new Set(), cats: new Map(), pile: null, written: {}, bytes: 0, rev: 0 });
  const list = (kind) => { try { return fs.readdirSync(dir).filter((f) => new RegExp('^' + kind + '-\\d{4}-\\d\\d-\\d\\d\\.jsonl$').test(f)).sort(); } catch (_) { return []; } };
  const text = (f) => { try { return fs.readFileSync(file(f), 'utf8'); } catch (_) { return ''; } };
  const bytesOf = (f) => { try { return fs.statSync(file(f)).size; } catch (_) { return 0; } };
  const sizeOf = () => sum(list('[LR]').map(bytesOf));
  const fresh = (f) => f.slice(2, 12) > dayName(dayNo(now()) - LIMITS.KEEP_DAYS), used = (f) => f.slice(2, 12) > dayName(dayNo(now()) - LOAD - 1);

  const into = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  function putDef(d) {
    if (S.defs.has(d.def)) return;
    S.defs.set(d.def, d);
    into(S.byCat, d.c, d); if (!d.un) into(S.bySign, signOf(d), d);
  }
  const goodFilter = (f) => Array.isArray(f) && typeof f[0] === 'string' && !!(TOTALS[f[0]] || split(f[0])) && (f[1] == null || typeof f[1] === 'number');
  const goodDef = (d) => !!d && typeof d.def === 'string' && typeof d.c === 'string' && Array.isArray(d.st) && d.st.every(goodFilter) && Array.isArray(d.cnt) && d.cnt.every((g) => g && g.n > 0 && Array.isArray(g.of) && g.of.every(goodFilter)) && (d.nt == null || (Array.isArray(d.nt) && d.nt.every(goodFilter))) && !!d.ft && typeof d.ft === 'object';
  const goodRead = (r) => r && typeof r.q === 'string' && r.a > 0 && Array.isArray(r.y) && r.y.every(Array.isArray);
  // The answer of a search comes in parts of ten listings. Parts within SAME minutes are one answer. The later ask of a listing
  // counts. Returns the answer that holds the part, or null when the part has nothing new.
  function putRead(r) {
    const l = S.reads.get(r.q);
    if (!l) { S.reads.set(r.q, [r]); return r; }
    const p = l.find((x) => Math.abs(x.a - r.a) <= SAME && x.u === r.u);
    if (!p) { l.push(r); if (l[l.length - 2].a > r.a) l.sort((a, b) => a.a - b.a); return r; }
    const by = new Map(r.y.map((y) => [y[3], y])), ids = new Set(p.y.map((y) => y[3])), add = r.y.filter((y) => !ids.has(y[3]));
    let moved = false;
    const y = p.y.map((a) => { const b = by.get(a[3]); if (!b || r.a < p.a || (a[0] === b[0] && a[1] === b[1])) return a; moved = true; return b; });
    if (!add.length && !moved) return null;
    p.y = y.concat(add); delete p._;
    return p;
  }

  // Definitions, day rows and answers. The listings of a category are read at its first use, or by warm().
  function* loadRun(T) {
    const cells = cellsFile(T.league); let j = null, bad = 0, stray = 0, n = 0;
    if (fs.existsSync(cells) || fs.existsSync(cells + '.bak')) { try { j = safeFile.readJson(cells, note); } catch (e) { note(path.basename(cells) + ' is not readable, it is rebuilt from the day files'); } }
    if (j && typeof j === 'object' && j.league === T.league) {
      for (const d of Object.values(j.def || {})) { if (++n % 500 === 0) { yield; if (S !== T) return; } if (goodDef(d)) putDef(d); }
      for (const [k, v] of Object.entries(j.day || {})) if (Array.isArray(v) && S.defs.has(k)) S.day[k] = v.filter(Array.isArray);
      if (j.gate && [j.gate, j.gate.same, j.gate.near].every((g) => g && Array.isArray(g.all) && g.kind && typeof g.kind === 'object')) S.gate = j.gate;
      if (Array.isArray(j.own)) for (const i of j.own) S.own.add(String(i));
      if (Array.isArray(j.floors)) S.floors = j.floors.filter((g) => Array.isArray(g) && g.length === 3);
    }
    yield; if (S !== T) return;
    for (const f of list('R').filter(fresh)) {
      let lg = null; const lines = text(f).split('\n'); yield; if (S !== T) return;
      for (const line of lines) {
        if (++n % 200 === 0) { yield; if (S !== T) return; }
        if (!line) continue;
        let r; try { r = JSON.parse(line); } catch (_) { bad++; continue; }
        if (!r) continue;
        if (r.lg !== undefined) { lg = r.lg; continue; }
        if (lg === null) { stray++; continue; }
        if (lg !== S.league) continue;
        if (typeof r.own === 'string') S.own.add(r.own); else if (r.def !== undefined) { if (goodDef(r)) putDef(r); } else if (Array.isArray(r.fl)) { if (!S.floors.some((g) => g[0] === r.fl[0] && g[1] === r.fl[1])) S.floors.push(r.fl); } else if (goodRead(r)) putRead(r);
      }
    }
    if (bad) note(count(bad, 'damaged line') + ' left out in the answers');
    if (stray) note(count(stray, 'answer line') + ' without a league left out');
    S.floors = S.floors.sort((a, b) => a[0] - b[0]).slice(-FLOORS);
    S.bytes = sizeOf();
  }
  const start = () => { const lg = league(); if (!S || S.league !== lg) { S = blank(lg); loading = loadRun(S); } return S; };
  function load() { start(); if (loading) { const g = loading; loading = null; drain(g); } return S; }
  // The seller hashes of the folder need one salt. The first program that writes makes it.
  function salt() {
    if (S.salt) return S.salt;
    const f = file('salt.txt'), read = () => { try { return fs.readFileSync(f, 'utf8').trim(); } catch (_) { return ''; } };
    let t = read();
    if (!t) { t = crypto.randomBytes(18).toString('base64').replace(/[+/=]/g, 'x'); try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, t + '\n', { flag: 'wx' }); } catch (_) { t = read() || t; } }
    return (S.salt = t);
  }
  const sigOf = (x) => (x.l.length < 4 ? '' : x.c + '|' + x.b + '|' + x.l.map((l) => l[0] + '=' + l[1]).sort().join('|'));
  const rowAt = (C, i) => { for (let n = 0; n < 9 && !C.rows.has(i) && C.alias.has(i); n++) i = C.alias.get(i); return C.rows.get(i); };
  // One record per item. The newest ask counts, the oldest listed time stays.
  function putRow(C, x) {
    let old = rowAt(C, x.i);
    const sig = sigOf(x);
    if (!old && sig && C.sig.has(sig)) old = C.rows.get(C.sig.get(sig));
    if (old) {
      const late = x.a >= old.a, a = late ? x : old, b = late ? old : x;
      if (old.i !== a.i) { C.rows.delete(old.i); C.alias.set(old.i, a.i); }
      if (x.i !== a.i) C.alias.set(x.i, a.i);
      a.t = Math.min(a.t || a.a, b.t || b.a);
      a.qs = new Set([...(old.qs || []), ...(old.q ? [old.q] : []), x.q].filter(Boolean));
      if (a.p[0] !== b.p[0] || a.p[1] !== b.p[1]) a.o = (b.o || []).concat([[b.p[0], b.p[1], b.a]]).slice(-5); else if (b.o && !a.o) a.o = b.o;
      a.w = Math.max(a.w || 0, b.w || 0);
      C.alias.delete(a.i); C.rows.set(a.i, a); if (sig) C.sig.set(sig, a.i);
      return a;
    }
    x.qs = new Set(x.q ? [x.q] : []);
    C.rows.set(x.i, x); if (sig) C.sig.set(sig, x.i);
    return x;
  }
  const goodRow = (x) => x && typeof x.i === 'string' && x.a > 0 && Array.isArray(x.p) && x.p[0] > 0 && typeof x.p[1] === 'string' && Array.isArray(x.l) && x.l.every(Array.isArray) && Array.isArray(x.m) && x.m.every(Array.isArray) && (x.d === null || Array.isArray(x.d)) && Array.isArray(x.f) && Array.isArray(x.g);
  // An answer refreshes the ask and the read time of the listings it holds.
  function touch(C, r) {
    for (const [amount, cur, , i] of r.y) {
      const x = rowAt(C, i);
      if (!x) continue;
      x.qs.add(r.q);
      if (r.a < x.a) continue;
      if (x.p[0] !== amount || x.p[1] !== cur) { x.o = (x.o || []).concat([[x.p[0], x.p[1], x.a]]).slice(-5); x.p = [amount, cur]; }
      x.a = r.a;
    }
  }
  // The lines of the listing files by category. The files are read once. cat() takes the lines of its category.
  function* pileRun() {
    const P = new Map(), lg0 = S.league; let bad = 0, stray = 0, n = 0;
    for (const f of list('L').filter(used)) {
      let lg = null; const raw = text(f); yield;
      const lines = raw.split('\n'); yield;
      for (const line of lines) {
        if (++n % 500 === 0) yield;
        if (!line) continue;
        if (line.startsWith('{"lg":')) { try { lg = JSON.parse(line).lg; } catch (_) { bad++; } continue; }
        if (lg === null) { stray++; continue; }
        if (lg !== lg0) continue;
        const c = /"c":"([^"]+)",/.exec(line); if (c) into(P, c[1], line); else bad++;
      }
      yield;
    }
    if (bad) note(count(bad, 'damaged line') + ' left out in the listings');
    if (stray) note(count(stray, 'listing line') + ' without a league left out');
    return P;
  }
  function* catRun(c, C) {
    let bad = 0, n = 0;
    for (const line of S.pile.get(c) || []) {
      if (++n % 200 === 0) yield;
      let x; try { x = JSON.parse(line); } catch (_) { bad++; continue; }
      if (!goodRow(x) || x.c !== c) { bad++; continue; }
      x.w = x.a; putRow(C, x);
    }
    if (bad) note(count(bad, 'damaged line') + ' left out in ' + clsOf(c));
    const reads = []; for (const d of S.byCat.get(c) || []) reads.push(...(S.reads.get(d.def) || []));
    for (const r of reads.sort((a, b) => a.a - b.a)) { if (++n % 200 === 0) yield; touch(C, r); }
    return C;
  }
  const newCat = () => ({ rows: new Map(), sig: new Map(), alias: new Map() }), keep = (c, C) => { S.cats.set(c, C); S.pile.delete(c); trim(); return C; };
  function cat(c) {
    load();
    if (S.cats.has(c)) return S.cats.get(c);
    if (!S.pile) S.pile = drain(pileRun());
    return keep(c, drain(catRun(c, newCat())));
  }
  // Reads the folder in short parts, so that the first price check does not wait for it. busy(): true while the parts have to wait.
  async function warm(busy) {
    const T = start(), g = loading;
    if (g) { await slices(g, busy); if (loading === g) loading = null; }
    if (S !== T) return;
    if (!T.pile) { const P = await slices(pileRun(), busy); if (S !== T) return; if (!T.pile) T.pile = P; }
    for (const c of [...T.pile.keys()]) {
      if (S !== T) return;
      const rev = T.rev, C = T.cats.has(c) ? null : await slices(catRun(c, newCat()), busy);
      if (C && S === T && !T.cats.has(c) && T.rev === rev) keep(c, C); // an answer came in between: the next use reads it
    }
  }
  // Takes the listings out for which gone(row) is true, with their signatures and older ids.
  function drop(C, gone) {
    for (const [i, x] of C.rows) if (gone(x)) C.rows.delete(i);
    for (const m of [C.sig, C.alias]) for (const [k, i] of m) if (!C.rows.has(m === C.sig ? i : (rowAt(C, k) || {}).i)) m.delete(k);
  }
  // Not more than MAX_ROWS listings in memory: the ones read longest ago leave first.
  function trim() {
    let n = 0; for (const C of S.cats.values()) n += C.rows.size;
    if (n <= LIMITS.MAX_ROWS) return;
    const all = []; for (const C of S.cats.values()) for (const x of C.rows.values()) all.push(x.a);
    const from = Float64Array.from(all).sort()[n - Math.round(LIMITS.MAX_ROWS * 0.9)];
    for (const C of S.cats.values()) drop(C, (x) => x.a < from);
  }
  // Adds lines to a day file. The league line comes first, each hour, and when something else wrote to the file. A last line
  // without its end gets one, so a broken write costs one line.
  function append(kind, lines) {
    if (!lines.length) return true;
    const name = kind + '-' + dayName(dayNo(now())) + '.jsonl', f = file(name);
    try {
      const w = S.written[name] || (S.written[name] = { size: -1, at: 0 }); let size = 0, head = '';
      try { size = fs.statSync(f).size; } catch (_) { fs.mkdirSync(dir, { recursive: true }); }
      if (size !== w.size || Math.abs(now() - w.at) >= HOUR) {
        if (size) { const h = fs.openSync(f, 'r'), b = Buffer.alloc(1); try { fs.readSync(h, b, 0, 1, size - 1); } finally { fs.closeSync(h); } if (b[0] !== 10) head = '\n'; }
        head += JSON.stringify({ lg: S.league }) + '\n'; w.at = now();
      }
      const out = head + lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
      w.size = -1;
      fs.appendFileSync(f, out);
      w.size = size + Buffer.byteLength(out); S.bytes += w.size - size;
      return true;
    } catch (e) { note('the file ' + name + ' was not written: ' + ((e && e.code) || (e && e.message) || e)); return false; }
  }

  // ---------- add ----------
  // One search answer. body: the search. total: listings on the site. at: milliseconds. rows: raw rows of the fetch
  // answer { id, listing: { indexed, price: { amount, currency }, account: { name } }, item }. Without a body the listings
  // are kept and no answer is stored. Returns { q, asks, listings, written } or null. It does not throw.
  function add(a) {
    try {
      load();
      const at = Math.round((a.at || now()) / MIN), body = a.body && typeof a.body === 'object' ? a.body : null, d = body ? defOfBody(body) : null;
      const raw = (Array.isArray(a.rows) ? a.rows : []).filter((r) => r && r.id && r.listing && r.listing.price && !(r.item && r.item.league && S.league && r.item.league !== S.league));
      if (body && !d) return null;
      const y = [], xs = [];
      for (const r of raw) {
        const cur = curOf(r.listing.price.currency), amount = +r.listing.price.amount, i = String(r.id).slice(0, 12);
        if (!(amount > 0) || own(i)) continue;
        const seller = String((r.listing.account || {}).name || ''), s = seller ? crypto.createHash('sha1').update(salt() + seller).digest('hex').slice(0, 8) : '';
        const t = Math.round((typeof r.listing.indexed === 'number' ? r.listing.indexed : Date.parse(r.listing.indexed)) / MIN) || at;
        y.push([amount, cur, r.listing.indexed ? Math.max(0, Math.round((at - t) / 60)) : null, i, s]);
        let x = null; try { x = packItem(r.item, d && d.c); } catch (e) { note('a listing was not readable: ' + e.message); }
        if (x) xs.push(Object.assign({ i, s }, x, { p: [amount, cur], t, a: at, q: d ? d.def : '' }));
      }
      const res = { q: d ? d.def : '', asks: y.length, listings: 0, written: true };
      let two = null, whole = null, R = [];
      if (d) {
        const known = (S.reads.get(d.def) || []).some((r) => !r.lost && dayNo(r.a * MIN) === dayNo(at * MIN));
        const read = { q: d.def, a: at, n: +a.total || 0, y, u: bent(body) };
        putDef(d);
        whole = putRead(Object.assign({}, read)); if (!whole) return res; // the same answer again
        R = known ? [read] : [plainDef(d), read];
        if (S.cats.has(d.c)) touch(S.cats.get(d.c), read);
        two = second(askList(whole));
      }
      // The listings of a cheap answer are left out: its ten asks are all near the bottom of the market.
      const L = [];
      if (S.bytes > LIMITS.MAX_MB * 1048576) note('the folder is over ' + LIMITS.MAX_MB + ' MB, new listings are left out until the next clean-up');
      else for (const x of xs) {
        if (d ? two && two.ex < LIMITS.ITEM_FLOOR : (toEx(x.p[0], x.p[1], rates()) || 0) < LIMITS.ITEM_FLOOR) continue;
        // A listing is written once. Its later asks are in the answers. Without an answer a new ask is written.
        const C = cat(x.c), old = rowAt(C, x.i), w = old ? old.w || 0 : 0, moved = old && (old.p[0] !== x.p[0] || old.p[1] !== x.p[1]);
        const row = putRow(C, x);
        if (old && x.a - w < REWRITE * 1440 && (d || !moved)) { row.w = w; continue; }
        L.push(row); res.listings++;
      }
      if (L.length) trim();
      S.rev++;
      // A line counts as written after its write. Else the next answer writes it again.
      const okR = append('R', R), okL = append('L', L.map(plainRow));
      if (whole) whole.lost = !okR; for (const x of L) x.w = okL ? x.a : 0;
      res.written = okR && okL;
      return res;
    } catch (e) { note('an answer was not stored: ' + ((e && e.message) || e)); return null; }
  }
  // A listing of the user: its ask is left out of every figure from now on. id: the listing id of the trade site.
  function mine(id) {
    const i = String(id || '').slice(0, 12); if (i.length < 12) return;
    load(); if (S.own.has(i)) return;
    S.own.add(i); S.rev++;
    for (const l of S.reads.values()) for (const r of l) if (r.y.some((y) => y[3] === i)) delete r._;
    append('R', [{ own: i }]);
  }
  const plainDef = (d) => ({ def: d.def, c: d.c, r: d.r, iv: d.iv, b: d.b, x: d.x, st: d.st, cnt: d.cnt, nt: d.nt, ft: d.ft, un: d.un });
  const plainRow = (x) => { const y = {}; for (const k of ['i', 's', 'c', 'b', 'r', 'v', 'p', 't', 'a', 'l', 'f', 'g', 'h', 'm', 'd', 'x', 'k', 'n', 'u', 'q', 'o']) if (x[k] !== undefined) y[k] = x[k]; return y; };

  // Every search with its answers, oldest first, for src/goneRate.js, which only reads them: [{ d, reads: [{ q, a, n, y, u }] }].
  const readings = () => { load(); return [...S.reads].filter(([q]) => S.defs.has(q)).map(([q, reads]) => ({ d: S.defs.get(q), reads })); };

  // ---------- figures ----------
  // Asks of an answer, one per seller, cheapest first: [{ ex, amount, currency, hours, id }]. An ask in a currency without a
  // rate can be under every other one: with fewer than two sellers before it the answer has no figure.
  function askList(r) {
    const R = rates(), key = Object.values(R).join();
    if (r._ && r._.key === key) return r._.asks;
    const seen = new Map(); let blind = false;
    for (const [amount, currency, h, id, s] of r.y) {
      if (own(id)) continue;
      const ex = toEx(amount, currency, R), k = s || id || Math.random();
      if (!ex) { if (seen.size < 2) blind = true; continue; }
      if (!(seen.has(k) && seen.get(k).ex <= ex)) seen.set(k, { ex, amount, currency, hours: h, id });
    }
    const asks = blind ? [] : [...seen.values()].sort((a, b) => a.ex - b.ex);
    Object.defineProperty(r, '_', { value: { key, asks }, enumerable: false, configurable: true });
    return asks;
  }
  const limitOf = (ask, asks, from, times, n) => ({ ex: ask.ex, low: asks[0].ex, asks: asks.length, newest: Math.max(...times) * MIN, oldest: Math.min(...times) * MIN, total: n == null ? null : n, from });
  // Options of the functions below: { hours, before, skip }. hours: the largest age. before: only answers older than t. skip: a set
  // of searches that are left out.
  const inTime = (a, t, q) => { const h = (t / MIN - a) / 60; return q.before ? h > 0 && h <= q.hours : Math.abs(h) <= q.hours; };
  // The newest answer of a search in that time without a price filter, or null when it has too few sellers.
  function usable(d, t, q) {
    const l = !(q.skip && q.skip.has(d.def)) && S.reads.get(d.def); if (!l) return null;
    for (let i = l.length - 1; i >= 0; i--) {
      if (l[i].u || !inTime(l[i].a, t, q)) continue;
      const asks = level(askList(l[i])); return asks.length >= LIMITS.SELLERS ? { r: l[i], asks } : null;
    }
    return null;
  }
  // An answer at the site's limit: listings with the same lines are for sale under its cheapest asks.
  const loose = (r, asks) => r.n >= LIMITS.SITE_MAX && asks[1].ex >= LIMITS.ITEM_FLOOR;
  // The answer of the same search, else of the nearest one with the same filters. null: none.
  function near(d, t, q) {
    let best = null;
    for (const w of S.bySign.get(signOf(d)) || []) {
      const g = w.def === d.def ? 0 : gapOf(d, w); if (g >= LIMITS.NEAR || (best && g > best.gap)) continue;
      const u = usable(w, t, q); if (!u || loose(u.r, u.asks) || (best && g === best.gap && (best.same || u.r.a * MIN < best.newest))) continue;
      best = Object.assign(limitOf(u.asks[1], u.asks, [w.def], [u.r.a], u.r.n), { gap: g, same: w.def === d.def });
    }
    return best;
  }
  // The floor from every search that covers what `covers` describes. pass(row): a stored listing belongs to it, null for a copied item.
  function floorOf(c, t, covers, pass, q) {
    let best = null;
    const C = pass ? cat(c) : null;
    for (const w of S.byCat.get(c) || []) {
      if (w.un) continue;
      const u = usable(w, t, q); if (!u || !covers(w)) continue;
      const { r, asks } = u;
      let ask = asks[1];
      if (C && r.y.length && r.y.every((y) => rowAt(C, y[3]))) { let n = 0; for (const y of r.y) if (pass(rowAt(C, y[3])) !== false) n++; if (n < 2) ask = asks[asks.length - 1]; }
      if (loose(r, asks) || (r.n >= LIMITS.SITE_MAX && ask.ex >= LIMITS.ITEM_FLOOR)) continue;
      if (!best || ask.ex > best.ex) best = limitOf(ask, asks, [w.def], [r.a], r.n);
    }
    return best;
  }
  // What the index has for a search. opt: at, hours, before, skip, raw (true: rough without a look at the self test).
  // near, floor, ceil: { ex, low, asks, newest, oldest, total, from: [search] } or null. near has gap and same too
  // rough: { ex, lo, hi } or null. crossed: the ceiling is under the floor
  function limits(d, opt) {
    load();
    const out = { near: null, floor: null, ceil: null, rough: null, crossed: false, kind: d ? kindOf(d.c) : 'other' };
    if (!d) return out;
    const t = (opt && opt.at) || now(), q = { hours: (opt && opt.hours) || LIMITS.SHOW_HOURS, before: !!(opt && opt.before), skip: (opt && opt.skip) || null };
    if (d.un) { const u = usable(d, t, q); if (u) out.near = Object.assign(limitOf(u.asks[1], u.asks, [d.def], [u.r.a], u.r.n), { gap: 0, same: true }); return out; }
    out.near = near(d, t, q);
    const me = new Set([d.def].concat(q.skip ? [...q.skip] : []));
    out.floor = floorOf(d.c, t, (w) => inside(d, w), (x) => passes(x, d), Object.assign({}, q, { skip: me }));
    for (const n of S.byCat.get(d.c) || []) {
      if (n.un || me.has(n.def) || !inside(n, d)) continue;
      const u = usable(n, t, q); if (!u) continue;
      if (!out.ceil || u.asks[1].ex < out.ceil.ex) out.ceil = limitOf(u.asks[1], u.asks, [n.def], [u.r.a], u.r.n);
    }
    // Stored listings that pass the filters. A listing that only the left-out searches returned does not count.
    const best = new Map(), R = rates();
    for (const x of cat(d.c).rows.values()) {
      if (!inTime(x.a, t, q) || (q.skip && ![...x.qs].some((k) => !me.has(k))) || own(x.i)) continue;
      const ex = toEx(x.p[0], x.p[1], R), k = x.s || x.i;
      if (!ex || (best.has(k) && best.get(k).ex <= ex) || passes(x, d) !== true) continue;
      best.set(k, { ex, a: x.a, qs: x.qs });
    }
    const rows = level([...best.values()].sort((a, b) => a.ex - b.ex)).slice(0, 10);
    if (rows.length >= LIMITS.CEIL_SELLERS && (!out.ceil || rows[1].ex < out.ceil.ex)) out.ceil = limitOf(rows[1], rows, [...new Set([].concat(...rows.map((x) => [...x.qs])))], rows.map((x) => x.a));
    const f = out.floor, k = out.ceil;
    if (f && k) {
      if (k.ex * LIMITS.CROSS < f.ex) out.crossed = true;
      else if (k.ex <= f.ex * LIMITS.SPREAD) { const g = { ex: Math.sqrt(f.ex * k.ex), lo: Math.min(f.ex, k.ex), hi: Math.max(f.ex, k.ex) }; if (g.ex >= LIMITS.ITEM_FLOOR && ((opt && opt.raw) || open(out.kind))) out.rough = g; }
    }
    return out;
  }
  const share = (a) => (a && a[0] ? a[1] / a[0] : 0), good = (a, [n, s]) => !!a && a[0] >= n && share(a) >= s;
  // Rough figures between two searches of this kind of item: shown when the last self test had enough of them and they were good.
  function open(kind) { const g = load().gate; return !!g && good(g.all, LIMITS.GATE_ALL) && good(g.kind[kind], LIMITS.GATE_KIND); }
  // Figures of the same or of a near search, how: 'same' or 'near': the self test has enough of them, and this category is not one with bad
  // ones.
  const bad = (a) => !!a && a[0] >= LIMITS.GATE_CLASS[0] && share(a) < LIMITS.GATE_CLASS[1];
  const shut = (how, c) => { const g = load().gate; return !!g && bad(g[how].kind[c]); };
  const nearOpen = (how, c) => { const g = load().gate; return !!g && good(g[how].all, LIMITS.GATE_NEAR) && !shut(how, c); };
  const search = (body) => limits(defOfBody(body));
  // The figure of a search that was not measured: { ex, asks, newest, total, how: 'same' | 'near' | 'rough' } or null.
  function figure(d) {
    const l = limits(d), n = l.near;
    if (n && (n.same ? !shut('same', d.c) : nearOpen('near', d.c))) return { ex: n.ex, asks: n.asks, newest: n.newest, total: n.total, how: n.same ? 'same' : 'near', l };
    return l.rough ? { ex: l.rough.ex, asks: l.floor.asks + l.ceil.asks, newest: Math.min(l.floor.newest, l.ceil.newest), total: null, how: 'rough', l } : { ex: null, l };
  }

  // ---------- copied items ----------
  // The highest floor of a copied item: { floor } or null. Opt: at, skip, hours, all (floors under ITEM_FLOOR too).
  function item(plan, opt) {
    load();
    let x = null; try { x = plan && plan.tot ? plan : prepareText(plan); } catch (e) { note('an item was not readable: ' + e.message); }
    if (!x) return null;
    const f = floorOf(x.c, (opt && opt.at) || now(), (w) => passes(x, w) === true, null, { hours: (opt && opt.hours) || LIMITS.ITEM_HOURS, before: !!(opt && opt.before), skip: opt && opt.skip });
    return !f || (f.ex < LIMITS.ITEM_FLOOR && !(opt && opt.all)) ? null : { floor: f };
  }
  // The floors of copied items beside their measured prices. The line is on the card when enough of them agree.
  const floorState = () => { const g = load().floors; return { n: g.length, over: g.filter((x) => x[1] > x[2] * LIMITS.CROSS).length }; };
  const itemOpen = () => { const s = floorState(); return s.n >= LIMITS.GATE_ITEM[0] && s.over / s.n <= LIMITS.GATE_ITEM[1]; };
  function noteItem(x, measured) {
    if (!x || !x.floor || !(measured > 0) || x.floor.ex < LIMITS.ITEM_FLOOR) return;
    load(); const fl = [Math.round(now() / MIN), r2(x.floor.ex), r2(measured)];
    S.floors = S.floors.concat([fl]).slice(-FLOORS); append('R', [{ fl }]);
  }
  // The line of a copied item, or ''. measured: its price in Exalted Orbs. With a price: only when the price is under the cheapest ask of
  // a search that finds the item. The search can be one of a craft target, of the catalog or of an earlier check. "Index:" keeps the
  // line in Details, "Other search:" puts it on the card (src/priceShow.js).
  function itemText(x, measured) {
    const f = x && x.floor, on = !!f && itemOpen(); if (!f || (measured > 0 ? measured >= f.low || f.ex <= measured * LIMITS.CROSS : !on)) return '';
    const [a, b] = pair(f.low, f.ex), d = S.defs.get(f.from[0]);
    return (on ? 'Other search: ' : 'Index: ') + 'a search that finds this item has ' + count(f.total || f.asks, 'listing') + ' from ' + a + ', second lowest ask ' + b + ', ' + ageText(now() - f.newest) + '. Its lines: ' + defText(d) + '.';
  }

  // ---------- order of the craft searches ----------
  // Points of the lines of a search, from the line values of itemValue.rate. They order unread searches. They are no price.
  function points(d) {
    const [cls, g] = CLASS[d.c] || [], o = least(d), S0 = stats(), ls = [];
    if (!cls) return 0;
    for (const n of Object.keys(o.e)) { const tpl = S0.tpl[n]; if (tpl) ls.push({ tpl, text: tpl.replace('#', o.e[n]), value: o.e[n], tier: 0 }); }
    for (const [id, v] of d.st) if (TOTAL_TPL[id]) ls.push({ tpl: TOTAL_TPL[id], text: TOTAL_TPL[id], value: v || 0, tier: 0 });
    for (const h of d.cnt) if (h.n < h.of.length) for (const f of h.of.slice(0, h.n)) { const s = split(f[0]); if (s && o.e[s.n] == null && S0.tpl[s.n]) ls.push({ tpl: S0.tpl[s.n], text: S0.tpl[s.n], value: f[1] || 0, tier: 0 }); }
    let p = 0; try { const r = iv.rate(ls, cls, g); for (const x of r.parts) if (!x.junk && !x.neutral) p += x.x * (r.w[x.key] || 1); } catch (_) { p = 0; }
    const dps = Math.max(d.ft.dps || 0, (d.ft.pdps || 0) * 1.05); if (dps > 100) p += iv.DPS_K * Math.log2(dps / 100);
    const def = Math.max(d.ft.ar || 0, d.ft.ev || 0, (d.ft.es || 0) * 2.5); if (def > 0) p += Math.min(4, def / 400);
    return Math.round((p + (d.iv >= 80 ? 0.5 : 0)) * 100) / 100;
  }
  // ln of the price an unread search is worth for the order. Jewellery and armour: the first estimate. Other items: the points.
  function worth(d) {
    const p = o.estimate && planOf(d); let ex = null;
    if (p) try { ex = o.estimate(p); } catch (_) { ex = null; }
    return ex > 0 ? Math.log(ex) : POINT * points(d);
  }
  // The order of the next searches. groups: [{ id, key, body, readAt, value, cost }]. readAt: 0 for an unread group. value: its
  // measured price in Exalted Orbs, cost: one try of the craft. Returns the same objects in a new array. Places:
  // limits that contradict, unread by worth over cost, read ORDER_OLD hours ago or longer by value, read later, unread
  // with a ceiling under the cost.
  function* orderRun(groups, at) {
    const t = at || now(), rank = [];
    for (const [i, g] of (groups || []).entries()) {
      let d = null, l = null; try { d = defOfBody(g.body); if (d) l = limits(d, { hours: LIMITS.HOURS }); } catch (_) { d = null; }
      if (l && l.crossed) rank.push({ g, i, a: 0, b: 0 });
      else if (!g.readAt) rank.push(l && l.ceil && !(l.near && l.near.same) && g.cost > 0 && l.ceil.ex < g.cost ? { g, i, a: 4, b: 0 } : { g, i, a: 1, b: Math.log(Math.max(1, g.cost || 1)) - (d ? worth(d) : 0) });
      else rank.push(t - g.readAt >= ORDER_OLD * HOUR ? { g, i, a: 2, b: -(g.value || 0) } : { g, i, a: 3, b: g.readAt });
      yield;
    }
    return rank.sort((x, y) => x.a - y.a || x.b - y.b || x.i - y.i).map((x) => x.g);
  }

  // ---------- catalog ----------
  let shelf = null;
  function catalog() {
    if (shelf) return shelf;
    let l = o.catalog;
    if (!l) { try { l = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'index-catalog.json'), 'utf8')); } catch (_) { l = []; } }
    shelf = (Array.isArray(l) ? l : []).filter((x) => x && x.body && x.body.query).map((x) => ({ name: String(x.name || ''), body: x.body, d: defOfBody(x.body), u: bent(x.body) })).filter((x) => x.d);
    return shelf;
  }
  // The next search of the catalog: { name, body, at } or null. One that was never read, then the one read longest ago, from
  // CATALOG_OLD hours up. An answer without a listing counts as read. skip(name): true for a search to leave out.
  function nextCatalog(skip) {
    load(); const t = now(); let best = null;
    for (const x of catalog()) {
      if (typeof skip === 'function' && skip(x.name)) continue;
      const at = Math.max(0, ...(S.reads.get(x.d.def) || []).filter((r) => r.u === x.u).map((r) => r.a * MIN));
      if ((at && t - at < CATALOG_OLD * HOUR) || (best && at >= best.at)) continue;
      best = { name: x.name, body: x.body, at };
    }
    return best;
  }

  // ---------- texts ----------
  const money = (ex) => sellPrice.money(ex, rates());
  // Two figures of one line in one currency, the one of the higher figure.
  const pair = (a, b) => { const D = rates().divine || 0; return [a, b].map((x) => (D && Math.max(a, b) >= D ? (x / D >= 10 ? Math.round(x / D) : x / D >= 0.1 ? Math.round(x / D * 10) / 10 : r2(x / D)) + ' Divine' : money(x))); };
  const HOW = { same: 'Same search', near: 'Near search', rough: 'Between two searches' };
  // The line of a craft result without a measured price, or ''. cost: one try of the craft in Exalted Orbs. A figure of another
  // search, else a floor of a search with one filter fewer and a ceiling under the cost. It is no price.
  function craftText(body, cost) {
    let d = null, f = null; try { d = defOfBody(body); f = d && figure(d); } catch (_) { return ''; }
    if (!f) return '';
    if (f.ex) return 'Rough, ' + count(f.asks, 'ask') + ': ' + money(f.ex) + '. ' + HOW[f.how] + ', ' + ageText(now() - f.newest) + '.';
    const l = f.l; if (l.crossed) return '';
    const lo = l.floor && l.floor.ex >= LIMITS.ITEM_FLOOR && nFilters(d) - nFilters(S.defs.get(l.floor.from[0])) <= 1 ? l.floor : null, hi = l.ceil && l.ceil.asks >= LIMITS.TEXT_SELLERS && cost > 0 && l.ceil.ex < cost ? l.ceil : null;
    const p = lo && hi ? pair(lo.ex, hi.ex) : [lo && money(lo.ex), hi && money(hi.ex)], b = (x) => ', ' + count(x.asks, 'ask') + ', ' + ageText(now() - x.newest);
    const s = [lo && 'at least ' + p[0] + b(lo), hi && 'at most ' + p[1] + b(hi) + ', under the cost of a try'].filter(Boolean).join('. ').replace('. at', '. At');
    return s ? cap(s) + '.' : '';
  }
  // Which rough figures are shown, for the log. "off, 5 of 10 test cases": tested of needed.
  function gateText() {
    const g = load().gate, part = (name, a, [n, s], off) => name + (!a || a[0] < n ? ': off, ' + (a ? a[0] : 0) + ' of the ' + n + ' test cases it needs.' : (share(a) < s ? ': off, ' : ': on, ') + a[1] + ' of ' + a[0] + ' test cases within 2 times the later reading.' + (off && off.length && share(a) >= s ? ' Off for: ' + off.join(', ') + '.' : ''));
    const closed = (how) => (g ? Object.keys(g[how].kind).filter((c) => bad(g[how].kind[c])).map(clsOf) : []);
    return 'Rough figures. ' + [part('Same search', g && g.same.all, LIMITS.GATE_NEAR, closed('same')), part('Near search', g && g.near.all, LIMITS.GATE_NEAR, closed('near')), part('Between two searches', g && g.all, LIMITS.GATE_ALL)].join(' ');
  }

  // ---------- list of the Prices page ----------
  // One row per search: { name, low, mid, asks, age }, from its newest answer. low: the second lowest ask, one per seller. mid: the middle
  // one of the ten cheapest sellers. Left out: a search whose newest answer has fewer than SELLERS sellers, and one at the site's limit
  // with a low ask of ITEM_FLOOR or more, because cheaper listings are for sale. No seller and no listing id is in it.
  let asked = '', base = null;
  function find(t) { asked = String(t == null ? '' : t).slice(0, 80); }
  const bare = (t) => t.toLowerCase().replace(/[+%]/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  function rowsOf() {
    const R = rates(), key = [S.rev, S.league, Object.values(R).join()].join('|');
    if (base && base.key === key) return base;
    const rows = [];
    for (const [q, d] of S.defs) {
      if (d.un) continue;
      const l = S.reads.get(q) || [], old = (S.day[q] || []).slice(-1)[0]; let w = null; for (let i = l.length - 1; i >= 0 && !w; i--) if (!l[i].u) w = { x: rowOfDay(l[i]), at: l[i].a * MIN };
      if (!w && old) w = { x: old, at: (old[0] + 0.5) * DAY + new Date(old[0] * DAY).getTimezoneOffset() * MIN };
      const low = w && w.x[4] >= LIMITS.SELLERS && toEx(w.x[1], w.x[2], R); if (!low || (w.x[5] >= LIMITS.SITE_MAX && low >= LIMITS.ITEM_FLOOR)) continue;
      const name = defText(d);
      rows.push({ name, find: bare(name + ' ' + clsOf(d.c)), low, mid: low / w.x[1] * w.x[3], asks: w.x[4], total: w.x[5], at: w.at });
    }
    return (base = { key, rows: rows.sort((a, b) => b.low - a.low) });
  }
  // { find, any, found, total, old, rows }. any: searches in the list. total: the ones of the last SHOW_HOURS hours. found: the ones of
  // them that have every word of find, a number as a whole number. old: none of them has, so found and rows are older ones.
  function view() {
    load();
    const b = rowsOf().rows, from = now() - LIMITS.SHOW_HOURS * HOUR, words = bare(asked).split(/[\s,]+/).filter(Boolean).map((w) => (/^\d+(\.\d+)?$/.test(w) ? new RegExp('(^|[^\\d.])' + w.replace('.', '\\.') + '(?!\\.?\\d)') : { test: (t) => t.includes(w) }));
    const fits = b.filter((r) => words.every((w) => w.test(r.find))), late = fits.filter((r) => r.at >= from), old = !late.length && words.length > 0 && fits.length > 0, l = old ? fits : late;
    return { find: asked, any: b.length, found: l.length, total: b.filter((r) => r.at >= from).length, old, rows: l.slice(0, PAGE_ROWS).map((r) => ({ name: r.name, low: money(r.low), mid: money(r.mid), asks: r.asks + ' of ' + r.total.toLocaleString('en-US'), age: ageText(Math.max(0, now() - r.at)).replace(/ old$/, '') })) };
  }
  // { asks, searches, days, bytes, newest, gate, floors, unrated, byClass: [{ k, c, asks, searches, newest }] }. asks: different listings
  // in the stored answers. unrated: asks of the stored answers in a currency without a rate.
  function status() {
    load();
    const by = new Map(), days = new Set(), ids = new Set(), R = rates();
    let newest = 0, searches = 0, unrated = 0;
    for (const [c, ds] of S.byCat) {
      const e = { k: c, c: clsOf(c), asks: 0, searches: 0, newest: 0 }, mine = new Set();
      for (const d of ds) { const l = S.reads.get(d.def); if (!l) continue; e.searches++; for (const r of l) { days.add(dayNo(r.a * MIN)); for (const y of r.y) { mine.add(y[3]); if (!toEx(y[0], y[1], R)) unrated++; } e.newest = Math.max(e.newest, r.a * MIN); } }
      e.asks = mine.size; for (const i of mine) ids.add(i);
      searches += e.searches; newest = Math.max(newest, e.newest); if (e.searches) by.set(c, e);
    }
    return { asks: ids.size, searches, days: days.size, bytes: S.bytes, newest, gate: S.gate, floors: floorState(), unrated, byClass: [...by.values()].sort((a, b) => b.searches - a.searches) };
  }

  // ---------- self test, clean-up ----------
  // The newest reading of each stored search against the figures that older answers give for it. The search itself counts for the near
  // figure only. Answers at the site's limit are no truth. Returns { at, same: { all: [figures of 3 Exalted Orbs or more, within 2x],
  // kind: by category }, near, all, kind (rough figures, by kind of item), cells, floor: [known, over 1.25x], ceil }.
  // opt: { max, later: true for answers of any time, also(def): searches left out with it, each(row): called for every search }
  function* selfRun(opt) {
    load(); opt = opt || {};
    const pairs = () => ({ all: [0, 0], kind: {} }), rough = pairs(), T = S;
    const res = { at: Math.round(now() / MIN), same: pairs(), near: pairs(), all: rough.all, kind: rough.kind, cells: 0, floor: [0, 0], ceil: [0, 0] }, cells = [];
    let n = 0;
    for (const ds of S.byCat.values()) for (const d of ds) {
      if (++n % 200 === 0) yield;
      const l = d.un ? [] : (S.reads.get(d.def) || []).filter((r) => !r.u), r = l[l.length - 1], asks = r ? level(askList(r)) : [];
      if (asks.length >= LIMITS.SELLERS && !loose(r, asks)) cells.push({ d, r, y: asks[1].ex });
    }
    cells.sort((a, b) => b.r.a - a.r.a);
    const dear = cells.filter((x) => x.y >= LIMITS.ITEM_FLOOR).slice(0, opt.max || SELF_MAX), cheap = cells.filter((x) => x.y < LIMITS.ITEM_FLOOR).slice(0, opt.max || SELF_LOW);
    const tell = (p, kind, ex, y) => { const ok = Math.max(ex / y, y / ex) <= 2 ? 1 : 0; for (const a of [p.all, p.kind[kind] || (p.kind[kind] = [0, 0])]) { a[0]++; a[1] += ok; } };
    for (const x of dear.concat(cheap)) {
      yield; if (S !== T) return null;
      const also = (opt.also && opt.also(x.d.def)) || [], at = x.r.a * MIN, q = { hours: LIMITS.SHOW_HOURS, before: !opt.later };
      const l = limits(x.d, Object.assign({ at, raw: true, skip: new Set([x.d.def].concat(also)) }, q)), w = near(x.d, at, Object.assign({ skip: new Set(also) }, q, { before: true }));
      l.near = w; res.cells++;
      if (l.floor) { res.floor[0]++; if (x.y * LIMITS.CROSS < l.floor.ex) res.floor[1]++; }
      if (l.ceil) { res.ceil[0]++; if (x.y > l.ceil.ex * LIMITS.CROSS) res.ceil[1]++; }
      if (w && w.ex >= LIMITS.ITEM_FLOOR) tell(w.same ? res.same : res.near, x.d.c, w.ex, x.y);
      if (l.rough) tell(rough, l.kind, l.rough.ex, x.y);
      if (opt.each) opt.each({ def: x.d, y: x.y, at, limits: l });
    }
    return res;
  }
  function rowOfDay(r) {
    const asks = askList(r); if (asks.length < 2) return [dayNo(r.a * MIN), 0, 'e', 0, asks.length, r.n, 0];
    const a = asks[1], ten = asks.slice(0, 10), mid = ten[ten.length >> 1];
    return [dayNo(r.a * MIN), a.amount, a.currency, r2(mid.ex / (a.ex / a.amount)), asks.length, r.n, asks.filter((x) => x.hours >= 24).length];
  }
  // Once a day: day rows from the answers, old files and rows removed, the self test, the cells file written.
  // opt.test false: without the self test. Returns { gate, removed: [files], cells } or null.
  function* cleanRun(opt) {
    load();
    const T = S, today = dayNo(now()), removed = []; let n = 0;
    for (const [q, l] of [...S.reads]) {
      if (++n % 50 === 0) { yield; if (S !== T) return null; }
      const by = new Map((S.day[q] || []).map((w) => [w[0], w]));
      for (const r of l) { const w = r.u ? null : rowOfDay(r); if (w) by.set(w[0], w); }
      if (by.size) S.day[q] = [...by.values()].sort((a, b) => a[0] - b[0]);
    }
    for (const q of Object.keys(S.day)) { S.day[q] = S.day[q].filter((w) => w[0] > today - LIMITS.DAY_ROWS); if (!S.day[q].length) delete S.day[q]; }
    yield; if (S !== T) return null;
    const away = (f) => { try { fs.unlinkSync(file(f)); removed.push(f); } catch (e) { note('the file ' + f + ' was not removed: ' + ((e && e.code) || e)); } };
    // Listings older than LOAD days are read by nothing. Near the limit the oldest listing files go, so that a day of answers has room.
    for (const f of list('[LR]')) if (!fresh(f) || (f[0] === 'L' && !used(f))) away(f);
    let size = sizeOf(); const had = removed.length, most = LIMITS.MAX_MB * 1048576;
    if (size > 0.75 * most) for (const f of list('L').slice(0, -1)) { if (size <= 0.6 * most) break; const b = bytesOf(f); away(f); size -= b; }
    if (removed.length > had) note('the folder was near its limit of ' + LIMITS.MAX_MB + ' MB, the oldest listing files were removed');
    if (!opt || opt.test !== false) { const g = yield* selfRun(); if (S !== T || !g) return null; S.gate = g; ready = new WeakMap(); try { log('listing index: ' + gateText()); } catch (_) { /* log only */ } }
    // Memory holds what the next start would read. Of more than MAX_DEFS searches the ones read longest ago leave.
    const from = (k) => (today - k) * 1440 - 1440;
    for (const [q, l] of S.reads) { const keep = l.filter((r) => r.a > from(LIMITS.KEEP_DAYS - 1)); if (keep.length) S.reads.set(q, keep); else S.reads.delete(q); }
    for (const C of S.cats.values()) { drop(C, (x) => x.a < from(LOAD)); yield; if (S !== T) return null; }
    const seen = (q) => (S.reads.has(q) ? 1e6 : S.day[q] ? S.day[q][S.day[q].length - 1][0] : 0), keep = [...S.defs.values()].filter((d) => seen(d.def)).sort((a, b) => seen(b.def) - seen(a.def)).slice(0, LIMITS.MAX_DEFS);
    if (keep.length < S.defs.size) { S.defs = new Map(); S.byCat = new Map(); S.bySign = new Map(); for (const d of keep) putDef(d); for (const q of Object.keys(S.day)) if (!S.defs.has(q)) delete S.day[q]; }
    S.bytes = sizeOf(); S.rev++;
    yield; if (S !== T) return null;
    const def = [], day = [];
    for (const [q, d] of S.defs) { def.push(JSON.stringify(q) + ':' + JSON.stringify(plainDef(d))); if (S.day[q]) day.push(JSON.stringify(q) + ':' + JSON.stringify(S.day[q])); if (def.length % 200 === 0) yield; }
    if (S !== T) return null;
    try { fs.mkdirSync(dir, { recursive: true }); safeFile.writeText(cellsFile(S.league), '{"v":2,"league":' + JSON.stringify(S.league) + ',"def":{' + def.join() + '},"day":{' + day.join() + '},' + JSON.stringify({ gate: S.gate, floors: S.floors, own: [...S.own].slice(-OWN) }).slice(1), { sync: false }); } catch (e) { note('the cells file was not written: ' + ((e && e.code) || (e && e.message) || e)); return null; }
    return { gate: S.gate, removed, cells: S.defs.size };
  }
  const stopped = (e) => { note('the clean-up stopped: ' + ((e && e.message) || e)); return null; };
  const compact = (opt) => { try { return drain(cleanRun(opt)); } catch (e) { return stopped(e); } };
  // The clean-up in short parts when the last self test is over 20 hours old. busy(): true while it has to wait. A promise of its
  // result, or of null when it is not due.
  let cleaning = null;
  function daily(busy) {
    if (!cleaning) cleaning = warm(busy).then(() => { const g = load().gate, m = now() / MIN; return g && m - g.at < 1200 && m >= g.at ? null : slices(cleanRun(), busy); }).catch(stopped).then((r) => { cleaning = null; return r; });
    return cleaning;
  }

  return { add, mine, readings, asks: askList, bodyOf, limits, search, item, itemText, noteItem, craftText, order: (g, at) => drain(orderRun(g, at)), orderSoon: (g, at, busy) => warm(busy).then(() => slices(orderRun(g, at), busy)), points: (body) => { const d = defOfBody(body); return d ? points(d) : 0; }, nextCatalog, find, view, gate: gateText, warm, daily, status, selfTest: (opt) => drain(selfRun(opt)), compact };
}

module.exports = { makeIndex, defOfBody, bodyOf, inside, passes, gapOf, signOf, packItem, prepareText, second, toEx, lineText, defText, ageText, LIMITS };
