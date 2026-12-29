'use strict';
// Reads the "Runeshape Combinations" reward list from the OCR text of one screen scan and prices each reward.
// Prices come from a saved table (data/runeshape-prices.json), in Exalted Orbs. Nothing here reads the game.
// A reward "Unique <class>" gets the middle ask of the Uniques of that class (uniqueAsks). The odds of each Unique are not known, so it is no
// expected value. A gem reward gets an estimate (GEM_VALUE).
const fs = require('fs');

// Value bands, in Exalted Orbs for the whole stack.
const TIERS = [[59, 'High'], [17, 'Take'], [2.8, 'Low'], [0, 'Skip']];
const TAKE_FROM = 17;
// Rewards with no market price. '?': the item is in no price list.
const SPECIAL = {
  'very rare unique item': 'Always',
  'krillson s bay key': 'Always',
  'medved s boon': 'Always', 'uhtred s boon': 'Always', 'vorana s boon': 'Always', 'olroth s boon': 'Always',
  'rare unique item': 'Gamble',
  'random currency': 'Gamble', 'random rune': 'Gamble', 'random augment': 'Gamble',
  'aldur s saga': '?',
};
// Rewards of one random Unique: the item classes it can be. Names: poe2db.tw, Runeshape Combinations, read 2026-12-28.
const UNIQUE = {
  jewellery: ['Rings', 'Amulets', 'Belts'], ring: ['Rings'], belt: ['Belts'], amulet: ['Amulets'],
  'body armour': ['Body Armours'], helmet: ['Helmets'], gloves: ['Gloves'], boots: ['Boots'],
  shield: ['Tower Shields', 'Crest Shields', 'Bucklers', 'Targes'], focus: ['Foci'], quiver: ['Quivers'],
  sword: ['One Hand Swords', 'Two Hand Swords'], 'one hand mace': ['One Hand Maces'], 'two hand mace': ['Two Hand Maces'], spear: ['Spears'],
  quarterstaff: ['Quarterstaves'], talisman: ['Talismans'], bow: ['Bows'], crossbow: ['Crossbows'], wand: ['Wands'], staff: ['Staves'], sceptre: ['Sceptres']
};
for (const k of Object.keys(UNIQUE)) SPECIAL['unique ' + k] = 'Gamble';
const GEM_VALUE = 1.5; // assumed: the ask of a skill or support gem reward without a level, 1 to 2 Exalted Orbs. No list has these gems
// "Skill Level 20: <gem>": the gem and one Thaumaturgic Flux (Level 20), which sets a Kalguuran skill gem to that level (data/craft-items.json).
// A buyer can make it for that, so the sum is the most it is worth.
const FLUX = (level) => norm('Thaumaturgic Flux (Level ' + level + ')');

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const digitsOf = (s) => (s.match(/\d+/g) || []).join(',');

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// { asOf, byKey: Map(normalised name -> { name, value }), list }
function loadTable(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byKey = new Map();
  for (const [name, row] of Object.entries(raw.items || {})) {
    const entry = { name, value: row.value };
    byKey.set(norm(name), entry);
    // "Uncut Skill Gem (Level 19)" can also read "Level 19 Uncut Skill Gem".
    const m = name.match(/^(.*) \(Level (\d+)\)$/);
    if (m) byKey.set(norm('Level ' + m[2] + ' ' + m[1]), entry);
  }
  return { asOf: raw.asOf || '', byKey, list: [...byKey.entries()].map(([key, entry]) => ({ key, entry })) };
}

// Finds the table entry for a reward name read by OCR. The text may carry a few stray words after the name.
function matchName(part, table, exactOnly) {
  const full = norm(part).replace(/\b(01|0rb|orh|or6|0r6)\b/g, 'orb');
  if (!full) return null;
  const toks = full.split(' ');
  for (let drop = 0; drop <= 2 && toks.length - drop >= 1; drop++) {
    const key = toks.slice(0, toks.length - drop).join(' ');
    const hit = table.byKey.get(key);
    if (hit) return { entry: hit, key };
    if (SPECIAL[key]) return { special: SPECIAL[key], key };
  }
  if (exactOnly) return null;
  // One or two wrong letters. Numbers must agree, so "Level 18" never matches "Level 19".
  for (let drop = 0; drop <= 2 && toks.length - drop >= 1; drop++) {
    const want = toks.slice(0, toks.length - drop).join(' ');
    const limit = want.length >= 12 ? 2 : want.length >= 6 ? 1 : 0;
    if (!limit) continue;
    let best = null;
    for (const { key, entry } of table.list) {
      if (Math.abs(key.length - want.length) > limit) continue;
      if (digitsOf(key) !== digitsOf(want)) continue;
      const d = lev(key, want);
      if (d <= limit && (!best || d < best.d)) best = { d, entry, key };
    }
    if (best) return { entry: best.entry, key: best.key };
  }
  if (toks.length >= 2 && full.length >= 10) {
    const starts = table.list.filter(({ key }) => key.startsWith(full + ' '));
    if (starts.length === 1) return { entry: starts[0].entry, key: starts[0].key };
  }
  return null;
}

// The middle of the lowest asks of the Uniques of some item classes: { n, half } in Exalted Orbs, or null. uniques: the table of
// src/uniquePrices.js. A corrupted copy counts when a Unique has no other one, a Runemastered or Runeforged base likewise.
const askSets = new WeakMap();
function uniqueAsks(uniques, classes) {
  const items = uniques && uniques.items;
  if (!items || typeof items !== 'object') return null;
  if (!askSets.has(items)) {
    const bases = require('./craftData').data().items, { classOf } = require('./craftRules'), by = {};
    for (const list of Object.values(items)) {
      const all = (Array.isArray(list) ? list : []).filter((x) => x && x.ex > 0), some = (l, f) => (l.some(f) ? l.filter(f) : l);
      const l = some(some(all, (x) => !x.corrupted), (x) => !/^Rune(?:forged|mastered) /.test(x.base)), base = l.length ? bases[String(l[0].base).replace(/^Rune(?:forged|mastered) /, '')] : null;
      if (base) { const c = classOf(base[0]); (by[c] = by[c] || []).push(Math.min(...l.map((x) => x.ex))); }
    }
    askSets.set(items, by);
  }
  const v = classes.flatMap((c) => askSets.get(items)[c] || []).sort((a, b) => a - b);
  return v.length ? { n: v.length, half: Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) * 50) / 100 } : null;
}

const tierOf = (total) => TIERS.find(([min]) => total >= min)[1];
function fmt(v) {
  if (v == null) return '';
  if (v >= 100) return Math.round(v).toLocaleString('en-US');
  if (v >= 10) return String(Math.round(v));
  return (Math.round(v * 10) / 10).toFixed(1);
}

const QTY = /(?:^|[^A-Za-z0-9])([1-9Il|]\d?|n)\s?[xX\u00d7]\s+(\S.*)$/; // n: a count the text recognition did not read
const GEM = /\b(Skill Level\s*\d+|Skill|Support)\s*[:;]\s*(\S.*)$/i;
const HEADER = /runeshape/i;

// Returns null when the text does not show the reward list. Otherwise { rows, best, text, asOf }.
// rows are sorted best first: { label, qty, name, unit, total, tier, known, price, note }.
//   price  the text of the price. note: what the price is when it is no table price of the whole reward, else ''
//   ask    the middle ask of a Unique reward. total is null for it
// uniques: the table of Unique prices (src/uniquePrices.js), or nothing.
const UNREAD = 'no count'; // the price is that of one
function read(text, table, uniques) {
  const lines = String(text || '').split(/\r?\n/);
  const header = lines.some((l) => HEADER.test(l));
  const rows = [];
  const seen = new Set();
  const add = (row) => { const k = row.qty + '|' + norm(row.name); if (!seen.has(k)) { seen.add(k); rows.push(row); } };
  const special = (qty, name, hit) => {
    const classes = UNIQUE[hit.key.replace(/^unique /, '')], ask = classes && hit.key.startsWith('unique ') ? uniqueAsks(uniques, classes) : null;
    add({ label: qty + 'x ' + name, qty, name, unit: null, total: null, tier: hit.special, known: true, ask: ask ? ask.half : null, note: ask ? ask.n + ' asks, odds unknown' : '' });
  };
  const one = (entry) => add({ label: '1x ' + entry.name, qty: 1, name: entry.name, unit: entry.value, total: entry.value, tier: tierOf(entry.value), known: true, note: UNREAD });
  const unread = [];
  for (const line of lines) {
    const g = line.match(GEM);
    if (g) {
      const kind = g[1].replace(/\s+/g, ' ');
      const hit = matchName(g[2], table);
      const level = +(/\d+/.exec(kind) || [])[0], flux = level && !(hit && hit.entry) ? table.byKey.get(FLUX(level)) : null;
      const unit = hit && hit.entry ? hit.entry.value : GEM_VALUE;
      const name = hit && hit.entry ? hit.entry.name : g[2].trim();
      // With a level the price is an upper end. The row keeps the place of the gem alone.
      if (flux) add({ label: kind + ': ' + name, qty: 1, name, unit: null, total: null, most: unit + flux.value, tier: 'Check', known: true, gem: true, note: 'estimate' });
      else add({ label: kind + ': ' + name, qty: 1, name, unit, total: unit, tier: tierOf(unit), known: true, gem: true, note: hit && hit.entry ? '' : 'estimate' });
      continue;
    }
    const m = line.match(QTY);
    if (!m) {
      // Under the panel title, a reward name read without its count is one item. The game shows no count at a random Unique.
      const bare = header && /[a-z]{3}/.test(line) ? matchName(line, table, true) : null;
      if (bare && bare.entry && !rows.some((r) => r.name === bare.entry.name)) one(bare.entry);
      else if (bare && bare.special) special(1, line.trim(), bare);
      continue;
    }
    const qty = Number(m[1].replace(/[Il|]/g, '1')) || 1;
    const hit = matchName(m[2], table);
    if (m[1] === 'n') { if (hit && hit.entry) unread.push(hit.entry); else if (hit) special(1, m[2].trim(), hit); continue; }
    if (hit && hit.entry) {
      const total = Math.round(hit.entry.value * qty * 100) / 100;
      add({ label: qty + 'x ' + hit.entry.name, qty, name: hit.entry.name, unit: hit.entry.value, total, tier: tierOf(total), known: true });
    } else if (hit && hit.special) {
      special(qty, m[2].trim(), hit);
    } else {
      const name = m[2].trim();
      if (/[A-Za-z]{3}/.test(name)) add({ label: qty + 'x ' + name, qty, name, unit: null, total: null, tier: '?', known: false });
    }
  }
  // The panel is read twice. The other reading can have the count.
  for (const e of unread) if (!rows.some((r) => r.name === e.name)) one(e);
  const known = rows.filter((r) => r.known && !r.gem).length + rows.filter((r) => r.gem).length;
  // One priced line is enough under the panel's title. Without the title, two are needed.
  if (known < (header ? 1 : 2)) return null;
  const score = (r) => r.tier === 'Always' ? 1e9 : r.total != null ? r.total : r.ask != null ? r.ask : r.most ? GEM_VALUE : r.tier === 'Gamble' ? TAKE_FROM - 0.1 : -1;
  rows.sort((a, b) => score(b) - score(a));
  const best = rows[0];
  const price = (r) => r.total != null ? (r.note === 'estimate' ? 'about ' : '') + fmt(r.total) + ' Ex' : r.ask != null ? 'middle ' + fmt(r.ask) + ' Ex' : r.most ? 'up to ' + fmt(r.most) + ' Ex' : r.tier === 'Always' ? 'always take' : r.tier === 'Gamble' ? 'gamble' : 'no price';
  const msg = score(best) >= TAKE_FROM
    ? 'Runeshape: take ' + best.label + ' (' + price(best) + ')'
    : 'Runeshape: nothing above ' + TAKE_FROM + ' Ex. Best: ' + best.label + ' (' + price(best) + ')';
  const next = rows.slice(1, 3).filter((r) => r.total != null && r.total >= 2.8).map((r) => r.label + ' ' + fmt(r.total));
  const open = rows.filter((r) => !r.known || r.tier === '?').length;
  const full = msg + (next.length ? '. Next: ' + next.join(', ') : '') + (open ? '. ' + open + ' not priced' : '');
  return { rows: rows.map((r) => Object.assign({ price: price(r), note: '' }, r)), best: best.label, take: score(best) >= TAKE_FROM, text: full, asOf: table.asOf };
}

module.exports = { read, loadTable, matchName, uniqueAsks, norm, fmt, UNIQUE, GEM_VALUE };
