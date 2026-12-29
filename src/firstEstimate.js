'use strict';
// The first estimate of a price check: a figure or a band before any trade site request.
//   estimate(plan, store, rates, opt)  the estimate. plan: priceCheck.plan(text)
//   record(plan, verdict, more)        the fields a stored check needs for later estimates
//   targetRows(targets)                the measured groups of the Craft window as rows of the estimate
//   warm(store)                        reads the tables and prepares the stored checks. For an idle moment at the start
//
// Data, all on disk:
//   store.checks    the measured price checks (capture/price-checks.json)
//   store.targets   the measured groups of the Craft window (data/craft-target-prices.json)
//   store.uniques   the poe.ninja price list of uniques (capture/unique-prices.json)
// Every one of these prices comes from asks. An ask is an unsold offer.
//
// How a Rare or Magic item is estimated:
//   1. The item type picks the kind: jewellery, armour, weapon, side (caster weapons, off-hands, quivers), jewel.
//      Only checks of the same kind are read. The same item class counts full, another class OTHER_CLASS.
//   2. Each line gets points from its roll and its tier (src/itemValue.js). Weapons are compared by DPS first.
//   3. A level line, level = a + b x points + ..., is fitted to the checks of the kind. START holds its start values.
//      They count like RIDGE checks, so a kind with few checks keeps them.
//      A strong weapon has a second, steeper slope for its DPS (STRONG).
//   4. Every stored check then gives one possible price: its own price, moved along the level line to this item. Checks
//      near the item in points, DPS and skill levels count most. Newer checks count more than older ones.
//   5. START_WEIGHT of spread around the level line is added, so a few checks do not give a narrow band.
//   6. The result is this set of weighted prices. The figure is its middle. The band runs between the BAND shares.
// Prices are kept as ln(Exalted Orbs) with 1 Exalted Orb as the least. Most items are at that level: a check at 1 Ex
// says "at or under this level" and is read that way in the fit.
//
// Text of the result:
//   the same item was measured in the last SAME_DAYS days   its figure
//   LOW_SURE or more of the weight is under 3 Ex            1 Exalted
//   all other items                                         the band
// Logged checks from 2026-12-27 on, estimated from the checks before them: 9 of 10 items shown as 1 Exalted were
// measured under 3 Ex. Of the bands of rings and amulets 5 of 10 held the measured figure, of the other bands 8 of 10. A ring
// with DEAR_LINES lines of DEAR_RING at tier 1 or 2 has no upper end. No single figure of 3 Ex or more is shown: among
// items measured at 3 Ex or more the middle figure is within 2 times the logged figure in 17%, and within 2 times the
// day price in 31%.
// Not used: a band from the stored listings of the same class with the same lead lines, from 8 listings on. Test of 2026-12-28 on
// logged checks, with the searches that the item itself passes left out: it held 17% of 121 measured figures, and 83% lay under it.
// The estimate held 88% of the same. The stored listings come mostly from searches for dear items. The stored searches as extra
// checks made the bands worse on 386 checks too.
//
// Comparison with priceCheck.estimate and hold-out: node scripts/test-first-estimate.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const itemValue = require('./itemValue');
const sellPrice = require('./sellPrice');

const LEAST = 3;             // Exalted Orbs. Under this an item is listed at 1 Exalted Orb
const BAND = [0.15, 0.85];   // the band runs between these shares of the weight
// Lines of dear rings: Life, rarity, added attack damage, increased damage. 10 logged rings had three or more of them at tier
// 1 or 2: 4 were inside their band and 8 at its lower end or over. With two such lines 16 of 30 were inside the band.
const DEAR_RING = /^# to maximum life$|rarity of items|^adds # to # .* damage to attacks|increased .*damage$/i;
const DEAR_LINES = 3;
const LOW_SURE = 0.75;       // weight under LEAST from which the text is 1 Exalted
const NARROW = 2;            // the band reaches at least this factor under and over the middle figure
const JEWEL_METHOD = 4;      // checks of a jewel count from this method on (METHOD in src/priceCheck.js)
const SAME_DAYS = 3;         // a measured price of the same item is used this long
const DAY_SHARE = 0.8;       // day price / measured figure of a check stored without a day price. Median of 125 logged
                             // checks of 3 Ex or more, 2026-12-24 to 2026-12-28. The middle 60% lies at 0.58 to 0.95
// The values below were set on the checks up to 2026-12-26. The error changes by under 2% when one of them is halved
// or doubled.
const OTHER_CLASS = 0.2;     // weight of a check of another class of the same kind
const OTHER_RARITY = 0.6;    // weight of a Magic item for a Rare one, and the reverse
const WEAK = 0.4;            // weight of a check without a full group of listings
const TARGET = 0.25;         // weight of a Craft window group. Its lines are the least the search asked for
const HALF_LIFE = 4;         // days after which a check counts half
const NEAR_POINTS = 3.5;     // points
const NEAR_DPS = 0.3;        // ln(DPS)
const NEAR_SKILL = 0.67;     // share of the top skill level roll
const FAR = 0.01;            // least closeness, so a check of the kind always counts a little
const RIDGE = 15;            // checks the start values of the level line count for
const START_WEIGHT = 2;      // checks the spread around the level line counts for
const START_SPREAD = 2.3;    // ln(price), one standard deviation of that spread
const SPREAD = [-1.28, -0.52, 0, 0.52, 1.28]; // five equal parts of a normal distribution
const UNDER_ONE = 0.25;      // a check at 1 Ex is read as this much under the level line, in ln(price)
const OVER_TOP = Math.log(2); // a price is cut at twice the dearest check of the kind
const TOP_FREE = Math.log(20000); // and that cut is never under this many Exalted Orbs
const FIT_ROUNDS = 5;

// Start values of the level line, one per term of terms().
const START = {
  jewel: [1.6, 0], // 5 Ex: the middle of the second lowest asks of 20 logged jewels, 1 to 849 Ex. 17 of them are in the band
  weapon: [2.9, 1.5, 2.1, 1, 0.2, 2.2],
  jewellery: [-1.5, 1.3, 0.5, 3.2, 0.8],
  armour: [-1.9, 1.5, 1, 1, 0.6, 0.3],
  side: [-1.4, 0.8, 0.2, 1, 0.6, 0.2]
};
const KIND = { weapon: 'weapon', jewel: 'jewel', jewellery: 'jewellery', armour: 'armour', caster: 'side', offhand: 'side', quiver: 'side' };
// DPS is compared as a share of a strong weapon of its class. The class values come from asks read 2026-12-28, the cheapest ten
// of a search by physical DPS, in Exalted Orbs:
//   two hand swords 500: 147. The same with 800 DPS in all: 4440 to 11100   two hand maces 650: 180 to 327
//   crossbows 620: 114 to 370   quarterstaves 620: 82 to 370   talismans 580: 15 to 163   bows 380: 82 to 131   traps 380: 1
//   one hand swords 450: 150 to 327   one hand maces 450: 82 to 245   spears 450: 16 to 49   daggers 400: 740 to 1110
// Axes, flails and claws were not read. Their values are a choice from the DPS of the logged weapons.
// Above STRONG of that share the price rises faster. The start value of that slope was tested on the logged weapons with their own
// checks left out: on nine texts of 14 Ex or more the estimate is a middle factor of 6 off, 41 with one slope. 99 of 101 weapons
// under 3 Ex have an estimate that holds. Asks and purchases of 2026-12-24 to 28 of two hand swords
// with no skill level line, share and price: 0.87 at 142 and 545 Ex, 1.26 at 12 Divine, 1.41 at 33 Divine, 1.50 at 100 Divine
// (paid).
// Elemental DPS counts ELE on swords, maces and axes: a sword of 304 physical and 373 elemental DPS stood at 142 Ex, one of 626
// and 168 at 12 Divine. An estimate from these two groups.
// From TOP_SHARE of a strong weapon the text has no upper end: few stored checks are that strong.
const STRONG = 0.6;
const ELE = 0.5;
const TOP_SHARE = 0.8;
const DPS_BASE = 700;
const DPS_CLASS = {
  'Two Hand Swords': 0.8, 'Two Hand Maces': 1, 'Two Hand Axes': 1, Crossbows: 0.95, Talismans: 1, Quarterstaves: 1, Bows: 0.65, Traps: 0.9,
  'One Hand Swords': 0.7, 'One Hand Maces': 0.72, 'One Hand Axes': 0.65, Spears: 0.8, Flails: 0.65, Daggers: 0.55, Claws: 0.6
};

// ---------- tables ----------
let LINES = null; // stat number of the trade site -> line template
function lineOf(number) {
  if (!LINES) {
    LINES = {};
    try {
      const t = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'trade-stats.json'), 'utf8')).explicit || {};
      for (const tpl of Object.keys(t)) if (!LINES[t[tpl]]) LINES[t[tpl]] = tpl.replace(/ \(local\)$/, '');
      const same = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'trade-stats-extra.json'), 'utf8')).same || {};
      for (const tpl of Object.keys(same)) for (const n of same[tpl]) if (!LINES[n]) LINES[n] = tpl;
    } catch (_) { /* no table: checks stored without lines are left out */ }
  }
  return LINES[number] || '';
}
let CATS = null;  // trade category -> [item class, group]
function classOf(cat) {
  if (!CATS) {
    CATS = {};
    const table = require('./priceCheck').CLASSES; // read at the first use: priceCheck may load this file
    for (const cls of Object.keys(table)) CATS[table[cls][1]] = [cls, table[cls][0]];
  }
  return CATS[cat] || null;
}
const TOTALS = [
  [/total_life$/, '# to maximum life'], [/total_elemental_resistance$/, '#% to cold resistance'], [/total_chaos_resistance$/, '#% to chaos resistance']
];
function tplOf(id) {
  for (const [re, tpl] of TOTALS) if (re.test(id)) return tpl;
  const m = /stat_(\d+)/.exec(id);
  return m ? lineOf(m[1]) : '';
}

// ---------- one item as numbers ----------
const round1 = (n) => Math.round(n * 10) / 10;
// Compact lines: [[template, value, tier], ...].
const packLines = (lines) => (lines || []).map((l) => [l.tpl, round1(l.value), l.tier || 0]);
const unpackLines = (ln) => (ln || []).map(([tpl, value, tier]) => ({ tpl, text: tpl, value, tier }));
const signature = (ln) => (ln || []).map((l) => l[0] + '=' + l[1]).sort().join('|');

// Share of the skill level term. 0 on a class with one tier of the line: every copy has the best roll there (quivers, +1
// Projectile Skills). Traps: half, an estimate. A trap with +4 Trap Skills had 4 asks from 31 Ex and an estimate of 1093 Ex.
const oneTier = (it) => { const l = (it.ln || []).filter(([tpl]) => /^# to level of all /.test(tpl)); return l.length > 0 && l.every(([tpl]) => itemValue.tierCount(it.cls, tpl) === 1); };
const skillShare = (it) => (oneTier(it) ? 0 : it.cls === 'Traps' ? 0.5 : 1);
// The DPS that sets the price. pd: the physical part, missing in a check stored before it was kept.
const strengthOf = (it) => { const all = it.dps || 40; return it.pd != null && /Swords|Maces|Axes/.test(it.cls) ? it.pd + ELE * Math.max(0, all - it.pd) : all; };

// it: { cls, grp, rar, ln, dps, pd, so }. Returns the numbers the estimate compares, or null for an unknown group.
function measure(it) {
  const kind = KIND[it.grp];
  if (!kind) return null;
  const r = itemValue.rate(unpackLines(it.ln), it.cls, it.grp);
  let pts = 0;
  for (const k of Object.keys(r.x)) pts += (k === 'junk' ? itemValue.JUNK : r.w[k] || 0) * r.x[k];
  const skill = (r.w.skill || 0) * (r.x.skill || 0) >= 5 ? Math.min(1.3, r.x.skill) * skillShare(it) : 0; // a skill level line near its top roll
  const o = { kind, cls: it.cls, magic: /^(Magic|Normal)$/.test(it.rar || '') ? 1 : 0, pts, skill, sock: Math.min(3, it.so || 0), dps: 0 };
  if (kind === 'weapon') o.dps = Math.log(Math.max(40, strengthOf(it)) / (DPS_BASE * (DPS_CLASS[it.cls] || 0.8)));
  return o;
}
function terms(o) {
  if (o.kind === 'jewel') return [1, o.pts / 5];
  if (o.kind === 'weapon') return [1, o.dps * 3, o.skill * 2, o.pts / 5, o.sock, Math.max(0, o.dps - Math.log(STRONG)) * 3];
  const t = [1, o.pts / 5, Math.max(0, o.pts - 12) / 5, o.skill * 1.5, o.magic * Math.max(0, o.pts - 5) / 5];
  if (o.kind !== 'jewellery') t.push(o.sock);
  return t;
}

// The fields of the copied item. A text without modifier headers has no line list: its searched lines are used.
const searched = (picks) => (picks || []).filter((k) => !k.flag && !k.open && tplOf(k.id)).map((k) => [tplOf(k.id), round1(k.value || k.min / 0.9), k.tier > 5 ? 0 : k.tier || 0]);
function fieldsOf(p) {
  const it = p.item || {};
  const f = { cls: it.itemClass || '', grp: p.group || '', rar: it.rarity || '', ln: p.value ? packLines(p.value.lines) : searched(p.picks), dps: p.group === 'weapon' ? it.dpsQ || it.dps || 0 : 0, so: (p.value && p.value.sockets) || 0 };
  if (f.dps > 0 && it.pdpsQ >= 0) f.pd = it.pdpsQ;
  if (it.corrupted) f.co = 1;
  if (p.baseOnly && p.baseType) f.bt = p.baseType;
  if (p.exc) f.exc = 1;
  return f;
}
// Fields a stored check needs. Merge them into the record that main.js writes:
//   Object.assign(firstEstimate.record(p, v, { rates, now }), priceCheck.features(p), { name, ex, ... })
// v: the verdict. Its day price (v.day, Exalted Orbs) is stored when it has one.
function record(p, v, more) {
  const now = (more && more.now) || Date.now();
  const div = more && more.rates && more.rates.divine;
  const out = p && p.unique ? { co: p.item && p.item.corrupted ? 1 : 0 } : fieldsOf(p);
  const day = v && (typeof v.day === 'number' ? v.day : v.day && v.day.ex);
  if (day > 0) out.day = round1(day);
  if (div > 0) out.div = Math.round(div);
  out.t = now;
  return out;
}

// A check stored before those fields existed: its searched lines with their tiers. Lines that were not searched and the
// rolls are missing, so it counts as a weak check. Filling these checks from items.log gave no smaller hold-out error.
const TIER_ROLL = [1, 0.85, 0.7, 0.55, 0.4, 0.3];
function fromIds(c) {
  const at = classOf(c.cat);
  if (!at) return null;
  const ln = [];
  for (const [id, tier] of c.ids || []) {
    const tpl = tplOf(id);
    if (!tpl) continue;
    const top = itemValue.topRoll(at[0], tpl);
    const roll = TIER_ROLL[Math.min(tier || 9, 6) - 1];
    ln.push([tpl, top > 0 ? top * roll * (/total_elemental/.test(id) ? 1.4 : 1) : 0, Math.min(tier || 5, 5)]);
  }
  return { cls: at[0], grp: at[1], rar: 'Rare', ln, dps: at[1] === 'weapon' ? c.dps || 0 : 0, so: 0 };
}

const DAY = 864e5;
const timeOf = (c) => c.t || Date.parse(c.at || '') || 0;
const known = new WeakMap(); // stored check -> its numbers. A changed check is a new object
function rowOf(c) {
  if (known.has(c)) return known.get(c);
  let row = null;
  if (c && !c.unique && c.ex > 0) {
    const full = Array.isArray(c.ln);
    const it = full ? c : fromIds(c);
    const o = it && measure(it);
    if (o) row = { o, x: terms(o), base: c.bt || '', w: (c.bound ? WEAK : 1) * (full ? 1 : WEAK) * (c.w0 || 1), t: timeOf(c), c };
  }
  known.set(c, row);
  return row;
}

// ---------- the measured groups of the Craft window ----------
// Each group is one search: the least roll of each line, and the price of the cheapest listings. It is read as an item
// with those rolls. The search is in the link of the group.
let TARGET_FILE = null;
const targetCache = new WeakMap();
function searchOf(url) {
  const code = String(url || '').split('/').pop().split('?')[0].replace(/-/g, '+').replace(/_/g, '/');
  const q = JSON.parse(zlib.gunzipSync(Buffer.from(code, 'base64')).toString('utf8'));
  return q.query || q;
}
function targetRow(s, res) {
  if (!s || !(s.price > 0) || !(s.total >= 5)) return null;
  const q = searchOf(s.url);
  const type = (q.filters && q.filters.type_filters && q.filters.type_filters.filters) || {};
  const gear = (q.filters && q.filters.equipment_filters && q.filters.equipment_filters.filters) || {};
  const at = classOf(type.category && type.category.option);
  if (!at) return null;
  const ln = [];
  for (const g of q.stats || []) {
    if (g.type !== 'and') continue;
    for (const f of g.filters || []) { const tpl = tplOf(f.id); if (tpl) ln.push([tpl, (f.value && f.value.min) || 0, 1]); }
  }
  // DPS filters name the physical part. The other parts of such weapons add about 8% on the logged ones.
  const dps = at[1] === 'weapon' ? (gear.dps && gear.dps.min) || (gear.pdps && gear.pdps.min * 1.08) || 0 : 0;
  if (at[1] === 'weapon' && !dps) return null;
  // Defences are a filter on the item's total. A total of that size needs a strong defence line.
  if (at[1] === 'armour' && (gear.ar || gear.ev || gear.es)) {
    const tpl = gear.ar ? '#% increased armour' : gear.es ? '#% increased energy shield' : '#% increased evasion rating';
    ln.push([tpl, itemValue.topRoll(at[0], tpl) * 0.8, 2]);
  }
  if (!ln.length) return null;
  return { cls: at[0], grp: at[1], rar: type.rarity && type.rarity.option === 'magic' ? 'Magic' : 'Rare', ln, dps, pd: gear.pdps && gear.pdps.min, so: 0, ex: s.price, day: s.price, div: res.divine || 0, t: res.at || 0, w0: TARGET };
}
// targets: { '<id>': { at, divine, states: { '<group>': { total, price, url } } } }. Without it the file in data/ is read.
function targetRows(targets) {
  if (!targets) {
    if (!TARGET_FILE) { try { TARGET_FILE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'craft-target-prices.json'), 'utf8')).targets || {}; } catch (_) { TARGET_FILE = {}; } }
    targets = TARGET_FILE;
  }
  if (targetCache.has(targets)) return targetCache.get(targets);
  const out = [];
  const seen = new Set(); // two targets can share a group
  for (const id of Object.keys(targets)) {
    const res = targets[id] || {};
    for (const s of Object.values(res.states || {})) {
      let row = null;
      try { row = targetRow(s, res); } catch (_) { /* a link of another form */ }
      if (!row) continue;
      const key = row.cls + row.rar + row.dps + signature(row.ln);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(row);
    }
  }
  targetCache.set(targets, out);
  return out;
}

// ---------- the level line ----------
const dot = (a, b) => { let s = 0; for (let i = 0; i < b.length; i++) s += a[i] * b[i]; return s; };
// Weighted least squares with the start values b0 as ridge.
function solve(rows, y, b0) {
  const n = b0.length;
  const A = [];
  for (let i = 0; i < n; i++) { A.push(new Float64Array(n + 1)); A[i][i] = RIDGE; A[i][n] = RIDGE * b0[i]; }
  for (let r = 0; r < rows.length; r++) {
    const { x, wt } = rows[r];
    for (let i = 0; i < n; i++) {
      const v = wt * x[i];
      if (!v) continue;
      for (let j = 0; j < n; j++) A[i][j] += v * x[j];
      A[i][n] += v * y[r];
    }
  }
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      if (f) for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}
function fitLine(rows, kind) {
  const b0 = START[kind];
  let b = b0;
  if (rows.length < 3) return b;
  for (let k = 0; k < FIT_ROUNDS; k++) {
    // A check at 1 Ex says the level is at or under 1 Ex. It pulls the line down only where the line is over that.
    const y = rows.map((r) => { if (r.y > 0.4) return r.y; const m = dot(r.x, b); return m > -1 ? Math.min(m, 0.2) - UNDER_ONE : m; });
    b = solve(rows, y, b0);
  }
  return b;
}

// ---------- the weighted prices ----------
// The price of a stored check in ln(Exalted Orbs), 0 at the least. Prices of a Divine or more were asked in Divines, so
// they are carried over at the rate of today.
function levelOf(c, rates, basis) {
  let ex = basis === 'figure' ? c.ex : c.day > 0 ? c.day : c.ex >= LEAST ? c.ex * DAY_SHARE : c.ex;
  if (c.div > 0 && rates && rates.divine > 0 && c.ex >= c.div) ex *= rates.divine / c.div;
  return Math.log(Math.max(1, ex));
}
function at(set, share) {
  const total = set.reduce((s, w) => s + w[1], 0);
  let k = 0;
  for (const [y, w] of set) { k += w; if (k >= total * share - 1e-12) return y; }
  return set.length ? set[set.length - 1][0] : 0;
}
// me: fieldsOf(plan). Returns { set: [[ln(price), weight], ...] rising, used, same } or null.
function prices(me, store, rates, opt) {
  const o = measure(me);
  if (!o) return null;
  const now = opt.now || Date.now();
  const rows = [];
  const add = (c) => {
    const r = rowOf(c);
    if (!r || r.o.kind !== o.kind || (opt.skip && opt.skip(c))) return;
    const age = Math.max(0, (now - r.t) / DAY);
    rows.push({ x: r.x, o: r.o, base: r.base, wt: r.w * (c.w0 ? 1 : Math.pow(0.5, age / HALF_LIFE)), y: levelOf(c, rates, opt.basis), target: !!c.w0 });
  };
  for (const c of store.checks || []) add(c);
  if (store.targets !== null) for (const c of targetRows(store.targets)) add(c);
  const b = fitLine(rows, o.kind);
  const mine = dot(terms(o), b);
  const top = Math.max(TOP_FREE, rows.reduce((m, r) => Math.max(m, r.y), 0) + OVER_TOP);
  const keep = (y) => Math.max(0, Math.min(top, y));
  const set = SPREAD.map((z) => [keep(mine + z * START_SPREAD), START_WEIGHT / SPREAD.length]);
  let used = 0, same = 0;
  for (const r of rows) {
    if (!r.target) { used++; if (r.o.cls === o.cls) same++; }
    if (me.bt && r.base === me.bt) { set.push([r.y, 4 * r.wt]); continue; } // the same crafting base: its price as it is
    let w = r.wt * (r.o.cls === o.cls ? 1 : OTHER_CLASS) * (r.o.magic === o.magic ? 1 : OTHER_RARITY);
    let q = 0;
    if (o.kind === 'weapon') q = ((o.dps - r.o.dps) / NEAR_DPS) ** 2 + ((o.skill - r.o.skill) / NEAR_SKILL) ** 2;
    else if (o.kind !== 'jewel') q = ((o.pts - r.o.pts) / NEAR_POINTS) ** 2 + ((o.skill - r.o.skill) / NEAR_SKILL) ** 2;
    w *= Math.exp(-q / 2) + FAR;
    const line = dot(r.x, b);
    // A check at 1 Ex can be any distance under it: it moves the price only when the level line is over 1 Ex.
    set.push([keep(mine + (r.y > 0 ? r.y - line : Math.min(0, -line))), w]);
  }
  set.sort((p, q) => p[0] - q[0]);
  return { set, used, same };
}

// ---------- text ----------
const words = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
// A band edge as a round amount: whole numbers under 10, steps of 5 to 100, two digits above.
function edge(n, up) {
  const f = up ? Math.ceil : Math.floor;
  const step = n < 10 ? 1 : n < 100 ? 5 : Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.max(1, f(n / step + (up ? -1e-6 : 1e-6)) * step);
}
function edgeText(ex, up, rates) {
  const div = (rates && rates.divine) || 0;
  // An edge that rounds over 1 Divine is written in Divines.
  if (div && (ex >= div || edge(ex, up) >= div)) return [edge(Math.max(1, ex / div), up), 'Divine'];
  return [edge(ex, up), 'Ex'];
}
function bandText(lo, hi, rates) {
  const [a, ua] = edgeText(lo, false, rates);
  const [b, ub] = edgeText(hi, true, rates);
  if (ua === ub) return a === b ? 'about ' + a + ' ' + ua : a + ' to ' + b + ' ' + ua;
  return a + ' ' + ua + ' to ' + b + ' ' + ub;
}
const amount = sellPrice.wholeText;
// The date of a check in local time. A record with a date and no time shows that date.
function when(c) {
  if (!c.t && /^\d{4}-\d\d-\d\d$/.test(c.at || '')) return c.at;
  const d = new Date(timeOf(c));
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// ---------- uniques ----------
// The list price is for any roll. item: { name, base, corrupted }.
function uniqueEstimate(p, store, rates) {
  const it = p.item || {};
  const rows = ((store.uniques && store.uniques[it.name]) || []).filter((r) => !r.base || !it.base || r.base === it.base);
  const row = rows.find((r) => !!r.corrupted === !!it.corrupted);
  const high = (p.picks || []).length;
  const asOf = store.uniquesAsOf || 'unknown date';
  // A line from a list, for example the skill of a Prism of Belief: the price of any copy is the lower limit.
  const list = (p.picks || []).some((k) => k.option && !k.flag);
  const rolls = list ? ' For any copy. The line of this copy sets its price.' : high ? ' For any roll. This item has high rolls.' : ' Rolls are not compared.';
  const out = (ex, line, more) => ({ kind: 'unique', ex, lo: ex, hi: more ? null : ex, more: !!more, text: (more ? '' : 'about ') + amount(ex, rates) + (more ? ' or more' : ''), line });
  if (row) return out(row.ex, 'poe.ninja price of ' + asOf + (row.listings ? ', ' + words(row.listings, 'listing') : '') + '.' + rolls, high >= 2 || list);
  const before = (store.checks || []).filter((c) => c.unique && c.item === it.name && c.ex > 0 && (c.co == null ? !it.corrupted : !!c.co === !!it.corrupted)).pop();
  if (before) return out(levelEx(before, rates), 'Measured on ' + when(before) + ' for this unique' + (it.corrupted ? ', corrupted' : '') + '.' + rolls);
  if (it.corrupted && rows.length) return { kind: 'none', ex: null, lo: null, hi: null, more: false, text: '', line: 'No list price for a corrupted copy. A copy that is not corrupted: ' + amount(rows[0].ex, rates) + ', poe.ninja price of ' + asOf + '.' };
  return null;
}
const levelEx = (c, rates) => Math.exp(levelOf(c, rates, 'day'));

// ---------- the estimate ----------
// p: the plan of the item (priceCheck.plan). A Unique of any class works, also when the plan refuses the class.
// store: { checks, uniques, uniquesAsOf, targets }. targets: undefined reads the file in data/, null leaves it out.
// rates: Exalted Orbs per unit, { exalted: 1, chaos, divine }.
// opt: { now, basis: 'day' (default) or 'figure', skip(check) }. basis 'figure': the level of the stored figures (tests).
// Returns null when nothing can be said. Otherwise {
//   kind    'same'    this item was measured before
//           'low'     1 Exalted
//           'band'    lo to hi
//           'unique'  a list price
//           'none'    text is empty. line says why there is no figure
//   ex      the middle figure in Exalted Orbs, at the level of a sale in about a day. null for 'none'
//   lo, hi  the band in Exalted Orbs. hi is null for "or more"
//   low, dear   the share of the weight under 3 Ex and at 20 Ex or more, 0 to 1. Not for 'same', 'unique', 'none'
//   checks, same   stored checks of the kind, and those of the same item class
//   more    the figure is a lower limit
//   text    "1 Exalted", "about 9 Chaos", "20 Ex to 5 Divine", "12 Ex or more"
//   line    one line on where the figure comes from
//   wait    true when the figure says little about this item. The card adds "Wait for the search." while the search runs
// }
function estimate(p, store, rates, opt) {
  opt = opt || {};
  store = store || {};
  if (!p || !p.item) return null;
  if (/^Unique/.test(p.item.rarity || '')) return p.unidentified || p.tablet ? null : uniqueEstimate(p, store, rates);
  if (!p.ok || p.tablet || p.other || !p.group) return null;
  const me = fieldsOf(p);
  const now = opt.now || Date.now();

  // The same item, measured before.
  if (me.ln.length >= 2) {
    const mine = signature(me.ln);
    let hit = null;
    for (const c of store.checks || []) {
      if (!c.ln || c.unique || c.bound || c.cls !== me.cls || c.ln.length !== me.ln.length || !!c.co !== !!me.co || (opt.skip && opt.skip(c))) continue;
      if (now - timeOf(c) > SAME_DAYS * DAY || (hit && timeOf(c) < timeOf(hit)) || signature(c.ln) !== mine) continue;
      hit = c;
    }
    if (hit) {
      const ex = Math.exp(levelOf(hit, rates, opt.basis));
      return { kind: 'same', ex, lo: ex, hi: ex, more: false, text: (ex < LEAST ? '' : 'about ') + amount(ex, rates), line: 'This item was measured on ' + when(hit) + '.' };
    }
  }

  // Jewels: checks stored before JEWEL_METHOD are left out. Their price came from groups that share one or two lines with the
  // jewel, or from jewels with 20 exact matches. Both are at 1 Ex on most jewels.
  const jewel = p.group === 'jewel';
  const r = prices(me, store, rates, jewel ? Object.assign({}, opt, { skip: (c) => !(c.m >= JEWEL_METHOD) || !!(opt.skip && opt.skip(c)) }) : opt);
  if (!r) return null;
  const total = r.set.reduce((s, w) => s + w[1], 0);
  const share = (test) => r.set.reduce((s, w) => s + (test(w[0]) ? w[1] : 0), 0) / total;
  const ex = Math.exp(at(r.set, 0.5));
  const lo = Math.max(1, Math.min(ex / NARROW, Math.exp(at(r.set, BAND[0]))));
  const hi = Math.max(ex * NARROW, Math.exp(at(r.set, BAND[1])));
  const low = share((y) => y < Math.log(LEAST));
  const dear = share((y) => y >= Math.log(20) - 1e-9);
  const out = { kind: 'band', ex, lo, hi, low, dear, checks: r.used, same: r.same, more: false, text: '', line: '' };
  // No check of the kind: the start values alone. The shares were measured on estimates with checks.
  const from = r.used ? 'Estimate from ' + words(r.used, 'earlier check') + '.' : 'Estimate without an earlier check.', known = (t) => from + (r.used ? ' ' + t : '');
  // An Exceptional base or item without a stored one like it: its sockets or quality are not in the comparison.
  const bare = !!me.exc && !(store.checks || []).some((c) => c.exc && c.cls === me.cls);
  if (low >= LOW_SURE) { out.kind = 'low'; out.text = '1 Exalted'; out.line = known(Math.round(low * 100) + '% of the similar ones were under ' + LEAST + ' Ex.'); }
  else { out.text = bandText(lo, hi, rates); out.line = known('Right in about ' + (/^(?:Rings|Amulets)$/.test(me.cls) ? 5 : 8) + ' of 10 cases.'); }
  // The logged jewels show no link between the points of the lines and the asks.
  if (jewel) { out.line = 'Same estimate for every jewel.'; out.wait = true; }
  const top = me.grp === 'weapon' && out.kind === 'band' && Math.exp(measure(me).dps) >= TOP_SHARE;
  if (top && !bare) {
    out.more = true;
    out.hi = null;
    out.text = edgeText(lo, false, rates).join(' ') + ' or more';
    out.line = 'Few earlier checks had DPS this high.';
    out.wait = true;
  }
  const lead = me.cls === 'Rings' && ((p.value || {}).lines || []).filter((l) => l.tier > 0 && l.tier <= 2 && DEAR_RING.test(l.tpl)).length >= DEAR_LINES;
  if (lead && !bare) {
    out.more = true;
    out.hi = null;
    out.text = edgeText(lo, false, rates).join(' ') + ' or more';
    out.line = 'Few earlier checks had lines this good.';
    out.wait = true;
  }
  if (bare) {
    out.more = true;
    out.hi = null;
    out.text = (out.kind === 'band' ? edgeText(lo, false, rates).join(' ') : out.text) + ' or more';
    out.line = 'No earlier check had an Exceptional item.';
    out.wait = true;
  }
  return out;
}

function warm(store) {
  const list = ((store && store.checks) || []).concat(store && store.targets === null ? [] : targetRows(store && store.targets));
  for (const c of list) rowOf(c);
  return list.length;
}

module.exports = { estimate, record, targetRows, warm, fieldsOf, measure, bandText, timeOf, when, LEAST, BAND, LOW_SURE, NARROW, SAME_DAYS, DAY_SHARE, START, TARGET };
