'use strict';
// Charms and flasks: reading, comparison with the worn ones, what each charm covers, upgrade steps, trade searches.
// Pure functions. Data: data/flask-mods.json, built by scripts/build-flask-mods.js.
//
// ctx = {
//   character,   the record of src/character.js
//   build,       the build of the player
//   level,       character level
//   tree,        lines of the taken passives: treeLinesOf(...), or null when the tree is not known
//   quests,      [{ name, act, area, reward, done, manual }]   the rows that count: ledger.questRows()
//   res,         { fire, cold, lightning, chaos } or null
//   cap,         { fire, ... } maximum resistances, 75 when left out
//   league       for the search links
//   live, view   the stage of the character, and the stage on the page when it is another one: guideRows() is made for these
// }
//
// Formulas
//   Life or Mana per use = base x (1 + amount) x (1 + quality), rounded. Checked on two worn flasks: 1822 and 699.
//   Seconds = base / (1 + recovery rate), one decimal. Charges per use = base x (1 - reduction), rounded down.
//   The last two formulas come from Path of Building (source.formula in the data file).
const DATA = require('../data/flask-mods.json');
const character = require('./character');
const ledger = require('./ledger');
const tradeLink = require('./tradeLink');
const craftSize = require('./craftSize'); // the size of a trade search
const guideParts = require('./guideParts');

const KIND = { Charms: 'charm', 'Life Flasks': 'life', 'Mana Flasks': 'mana' };
const BASE = new Map(DATA.bases.map((b) => [b.name, b]));
const CAP = 75, FULL_QUALITY = 20;
const BIG = 10;      // percent: a step under this is small
const NEAR = 2;      // tier 1 and 2 are near the best
const UP = 3, DOWN = 1; // percent: a figure that counts as better, as worse

const r1 = (v) => Math.round(v * 10) / 10;
const down = (v) => Math.floor(v + 1e-9);
const pct = (from, to) => (from ? Math.round((to / from - 1) * 100) : null);
const signed = (p) => (p > 0 ? '+' : '') + p + '%';
const span = (lo, hi) => (lo === hi ? String(lo) : lo + ' to ' + hi);
const low1 = (s) => s[0].toLowerCase() + s.slice(1);
const qualityOf = (item) => (typeof item.quality === 'number' ? item.quality : (item.quality && item.quality.value) || 0);
const POOL = { life: 'Life', mana: 'Mana' };

// ---------- bases ----------
// The base with the most recovery a character of this level can use.
function bestBase(kind, level) {
  return DATA.bases.filter((b) => b.kind === kind && !b.uniqueOnly && b.level <= (level || 1)).sort((a, b) => b.level - a.level)[0] || null;
}
function nextBase(kind, level) {
  return DATA.bases.filter((b) => b.kind === kind && !b.uniqueOnly && b.level > (level || 1)).sort((a, b) => a.level - b.level)[0] || null;
}
function baseOf(item) {
  if (BASE.has(item.base)) return BASE.get(item.base);
  const name = ' ' + item.name + ' ' + item.base + ' ';
  return DATA.bases.filter((b) => name.includes(' ' + b.name + ' ')).sort((a, b) => b.name.length - a.name.length)[0] || null;
}

// ---------- figures of a base with modifiers ----------
// m: { amount, more, rate, low, instant, gained, max, used, kill, second, duration, life, mana, guard } in the units of
// the item text. used is the reduction. instant is the share of the recovery applied at once.
function figures(base, m, quality) {
  const v = (k) => m[k] || 0;
  const use = down(base.use * (1 - v('used') / 100)), max = down(base.max * (1 + v('max') / 100));
  const f = { use, max, uses: use > 0 ? Math.floor(max / use) : null, second: v('second'), gained: v('gained'), kill: v('kill') };
  if (base.kind === 'charm') { f.duration = r1(base.seconds * (1 + v('duration') / 100)); f.life = v('life'); f.mana = v('mana'); f.guard = v('guard'); }
  else {
    f.per = Math.round((base.life || base.mana) * (1 + v('amount') / 100) * (1 + v('more') / 100) * (1 + (quality || 0) / 100));
    f.instant = Math.min(100, v('instant')); f.low = v('low');
    f.over = f.instant >= 100 ? 0 : r1((base.seconds * (1 + v('duration') / 100)) / (1 + v('rate') / 100));
  }
  return f;
}
// Seconds the charges per second need for one use, and the charges from kills for one use before "Charges gained".
const secondsPerUse = (f) => (f.second > 0 ? Math.round(f.use / f.second) : null);
const killCost = (f) => r1(f.use / (1 + f.gained / 100));

// ---------- reading ----------
const OWN = { own_amount: 'amount', own_rate: 'rate', own_low: 'low', own_instant: 'instant', own_charges: 'gained', own_max: 'max', own_use: 'used', own_kill: 'kill', own_sec: 'second', own_duration: 'duration', own_life: 'life', own_mana: 'mana', own_guard: 'guard' };
const template = (t) => String(t).toLowerCase().replace(/\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
const FAMILY = {};
for (const [kind, list] of Object.entries(DATA.mods)) FAMILY[kind] = new Map(list.map((f) => [template(f.text), f]));
const SECOND = new Set(Object.values(DATA.mods).flat().filter((f) => f.also).map((f) => template(f.also)));
// Tier 1 is the best. A roll between two tiers of the list counts as the lower one.
function tierOf(fam, value, name) {
  let i = name ? fam.tiers.findIndex((t) => t[3] === name) : -1;
  if (i < 0) i = fam.tiers.findIndex((t) => t[1] == null || value >= t[1]);
  return i < 0 ? fam.tiers.length : i + 1;
}

// item: the result of itemText.readItem or engine.parseItem. null when it is no charm or flask, or the base is unknown.
function readFlask(item) {
  const kind = item && KIND[item.itemClass];
  if (!kind) return null;
  const base = baseOf(item);
  if (!base) return null;
  const quality = qualityOf(item), sum = {}, mods = [], special = [], count = { prefix: 0, suffix: 0 };
  for (const m of item.mods || []) {
    if (m.implicit) continue;
    const stats = (m.stats || []).filter((s) => OWN[s.key] && !s.cond);
    for (const s of stats) sum[OWN[s.key]] = (sum[OWN[s.key]] || 0) + s.value;
    const less = m.text.match(/^([\d.]+)% (more|less) (?:Life|Mana) Recovered$/i);
    if (less) sum.more = +less[1] * (/^l/i.test(less[2]) ? -1 : 1);
    if (m.unique || item.rarity === 'Unique') { if (!stats.length || less) special.push(m.text); continue; }
    const fam = FAMILY[kind].get(template(m.text));
    if (fam) {
      count[fam.side]++;
      const value = m.value == null ? null : m.value;
      const tier = tierOf(fam, value, m.modName), t = fam.tiers[tier - 1];
      mods.push({ key: fam.key, side: fam.side, text: m.text, value, tier, tiers: fam.tiers.length, name: t[3], best: { level: fam.tiers[0][0], lo: fam.tiers[0][1], hi: fam.tiers[0][2] } });
    } else if (!SECOND.has(template(m.text))) special.push(m.text);
  }
  const f = figures(base, sum, quality);
  // The printed figures replace the calculated ones.
  if (item.charges && item.charges.max) { f.use = item.charges.use; f.max = item.charges.max; f.uses = f.use > 0 ? Math.floor(f.max / f.use) : null; }
  if (kind === 'charm') { if (item.duration) f.duration = item.duration; }
  else if (item.recovers && item.recovers[kind]) { f.per = item.recovers[kind]; f.over = item.recovers.over; }
  else if (special.some((t) => /^No (?:Life|Mana) Recovery$/i.test(t))) f.per = 0;
  const magic = item.rarity === 'Magic' && !item.unidentified && !item.corrupted;
  const have = item.affixes || count;
  return Object.assign({
    kind, name: item.name, base: base.name, rarity: item.rarity, unique: item.rarity === 'Unique', itemLevel: item.itemLevel || 0, level: (item.req && item.req.level) || base.level,
    quality, corrupted: !!item.corrupted, unidentified: !!item.unidentified, covers: base.covers || null, buff: base.buff || null, now: item.charges ? item.charges.now : null,
    sum, mods, special, open: magic ? { prefix: have.prefix ? 0 : 1, suffix: have.suffix ? 0 : 1 } : { prefix: 0, suffix: 0 }
  }, f, { secondsPerUse: secondsPerUse(f), killCost: killCost(f) });
}

// One line per fact, for the page.
function factsOf(f) {
  const out = [];
  if (f.kind === 'charm') {
    if (f.buff) out.push(f.buff + ' for ' + f.duration + ' s');
    const on = [f.life && f.life + ' Life', f.mana && f.mana + ' Mana', f.guard && f.guard + ' Guard'].filter(Boolean);
    if (on.length) out.push('On use: ' + on.join(', '));
  } else {
    const pool = POOL[f.kind];
    if (f.per) out.push(f.per + ' ' + pool + (f.instant >= 100 ? ' at once' : ' over ' + f.over + ' s') + (f.instant > 0 && f.instant < 100 ? ', ' + f.instant + '% at once' : ''));
    if (f.low) out.push('On low ' + pool + ': ' + Math.round(f.per * (1 + f.low / 100)) + ' ' + pool);
  }
  out.push(f.use + ' of ' + f.max + ' charges, ' + f.uses + (f.uses === 1 ? ' use' : ' uses') + ' when full');
  if (f.second) out.push(f.second.toFixed(2) + ' charges per second: one use each ' + f.secondsPerUse + ' s');
  if (f.gained) out.push(signed(f.gained) + ' charges gained');
  if (f.kill) out.push(f.kill + '% chance for a charge on a kill');
  return out.concat(f.special);
}

// ---------- lines of the character ----------
// Lines of the taken passives: [{ from, text }]. tree: data/tree.js. taken: node ids. o: { className, ascIds, ascNames,
// allocates } where allocates names passives given by items ("Allocates <name>").
function treeLinesOf(tree, taken, o) {
  const out = [], opt = o || {};
  if (!tree || !tree.nodes) return out;
  const put = (n, note) => {
    if (!n) return;
    const own = n[7] && n[7][opt.className];
    const lines = (Array.isArray(own) && own[1]) || n[4];
    for (const l of Array.isArray(lines) ? lines : []) for (const text of String(l).split('\n')) out.push({ from: ((Array.isArray(own) && own[0]) || n[3]) + (note || ''), text });
  };
  for (const id of taken || []) put(tree.nodes[id]);
  // Ascendancy nodes are found by id in every ascendancy: the guide can name another one than the character has. A saved
  // build holds names only. They are read from the ascendancy with the most of them, and nodes with one name count once.
  const lists = Object.values(tree.asc || {}).map((a) => a.nodes || {}), names = opt.ascNames || [];
  const have = (opt.ascIds || []).map((id) => (lists.find((n) => n[id]) || {})[id]).filter(Boolean);
  const hits = (n) => names.filter((name) => Object.values(n).some((x) => x[3] === name)).length;
  const own = lists.slice().sort((a, b) => hits(b) - hits(a))[0] || {};
  for (const name of names) {
    const n = !have.some((x) => x[3] === name) && Object.values(own).find((x) => x[3] === name);
    if (n) have.push(n);
  }
  have.forEach((n) => put(n));
  for (const name of opt.allocates || []) put(Object.values(tree.nodes).find((n) => n[3] === name), ' (item)');
  return out;
}
// Worn gear and jewels without charms and flasks: [{ slot, item }].
function gearOf(c) {
  return Object.keys((c && c.slots) || {}).filter((s) => !['charm', 'life', 'mana'].includes(character.kindOf(s)) && character.placesOf(character.kindOf(s), c).includes(s)).map((slot) => ({ slot, item: character.itemOf(c.slots[slot]) })).filter((x) => x.item);
}
const allocatesOf = (c) => gearOf(c).flatMap((x) => x.item.mods || []).flatMap((m) => (m.stats || []).filter((s) => s.key === 'allocates').map((s) => s.name));
// The quest rewards the character has, by the rule of the ledger: from level 70 on a row counts unless it was unticked.
const questsOf = (ctx) => ledger.questRows(ctx.quests, (ctx.level || 0) >= ledger.CAMPAIGN_LEVEL);
// Every line that can change a charm or flask or cover an effect.
function linesOf(ctx) {
  // A line for the passives in the radius of a jewel is no line of its own.
  const gear = gearOf(ctx.character).flatMap((x) => (x.item.mods || []).filter((m) => !/Passive Skills in Radius/i.test(m.text)).map((m) => ({ from: x.item.name, text: m.text, slot: x.slot, rune: !!m.socketed })));
  const quests = questsOf(ctx).flatMap((q) => String(q.reward).split(/,\s+/).map((text) => ({ from: 'Quest: ' + q.name, text })));
  return gear.concat(quests, ctx.tree || []);
}

// Charm slots a line gives.
const slotLine = (t) => { const m = String(t).match(/^(?:Has )?\+?(\d+)(?: to)? Charm Slots?$/i); return m ? +m[1] : 0; };
const BONUS = [
  [/^([\d.]+)% (increased|reduced) (Life|Mana|Life and Mana) Recovery from Flasks$/i, (m, v) => (/^Life$/i.test(m[3]) ? { lifeAmount: v } : /^Mana$/i.test(m[3]) ? { manaAmount: v } : { lifeAmount: v, manaAmount: v })],
  [/^([\d.]+)% (increased|reduced) Flask (Life|Mana) Recovery rate$/i, (m, v) => ({ [m[3].toLowerCase() + 'Rate']: v })],
  [/^([\d.]+)% (increased|reduced) (Flask|Charm|Flask and Charm|Life Flask|Mana Flask) Charges gained$/i, (m, v) => spread(m[3], 'Gained', v)],
  [/^([\d.]+)% (increased|reduced) (Flask|Charm) Charges used$/i, (m, v) => spread(m[3], 'Used', -v)],
  [/^([\d.]+)% (increased|reduced) Flask Charges used from (Life|Mana) Flasks$/i, (m, v) => ({ [m[3].toLowerCase() + 'Used']: -v })],
  [/^()()(Flasks|Charms|Life Flasks|Mana Flasks) gain ([\d.]+) charges? per Second$/i, (m) => spread(m[3].replace(/s$/i, ''), 'Second', +m[4])],
  [/^([\d.]+)% (increased|reduced) Charm Effect Duration$/i, (m, v) => ({ charmDuration: v })]
];
function spread(who, what, v) {
  const w = who.toLowerCase(), out = {};
  if (w === 'life flask' || w === 'flask' || w === 'flask and charm') out['life' + what] = v;
  if (w === 'mana flask' || w === 'flask' || w === 'flask and charm') out['mana' + what] = v;
  if (/charm/.test(w)) out['charm' + what] = v;
  return out;
}
// What gear, quests and passives add to charms and flasks. sum: { lifeAmount, manaAmount, lifeRate, manaRate,
// lifeGained, manaGained, charmGained, lifeUsed, manaUsed, charmUsed, lifeSecond, manaSecond, charmSecond,
// charmDuration }. Used is the reduction. other: lines with a condition or an effect that is not counted.
function bonusesOf(lines) {
  const sum = {}, counted = [], other = [];
  for (const l of lines) {
    if (!/\b(?:flask|charm)s?\b/i.test(l.text) || slotLine(l.text)) continue;
    const hit = BONUS.map(([re, fn]) => { const m = l.text.match(re); return m && fn(m, +m[1] * (/^reduced$/i.test(m[2]) ? -1 : 1)); }).find(Boolean);
    if (!hit) { other.push({ from: l.from, text: l.text }); continue; }
    for (const [k, v] of Object.entries(hit)) sum[k] = r1((sum[k] || 0) * 100 + v * 100) / 100;
    counted.push({ from: l.from, text: l.text });
  }
  return { sum, counted: merge(counted), other: merge(other), noCharms: lines.some((l) => /^(?:Cannot use Charms|Charms cannot be Used)$/i.test(l.text)) };
}
// Lines with the same words become one line with the sum of their first number.
function merge(list) {
  const by = new Map();
  for (const l of list) {
    const k = template(l.text), v = parseFloat((l.text.match(/\d+(?:\.\d+)?/) || [])[0]);
    const e = by.get(k);
    if (!e) by.set(k, { text: l.text, value: v, from: [l.from], n: 1 });
    else { e.n++; if (!e.from.includes(l.from)) e.from.push(l.from); if (v === v) { e.value = +(e.value + v).toFixed(2); e.text = l.text.replace(/\d+(?:\.\d+)?/, String(e.value)); } }
  }
  return [...by.values()].map((e) => ({ text: e.text, from: e.from }));
}
// The figures of a worn flask or charm with the bonuses of the character.
function withBonus(f, b) {
  const s = b.sum, k = f.kind, v = (w) => s[k + w] || 0;
  const use = r1(f.use * (1 - v('Used') / 100)), second = +(f.second + v('Second')).toFixed(2);
  const out = { use, uses: use > 0 ? Math.floor(f.max / use + 1e-9) : null, second, secondsPerUse: second > 0 ? Math.round(use / second) : null };
  if (k === 'charm') out.duration = r1(f.duration * (1 + (s.charmDuration || 0) / 100));
  else { out.per = Math.round(f.per * (1 + v('Amount') / 100)); out.over = f.over ? r1(f.over / (1 + v('Rate') / 100)) : 0; }
  return out;
}

// ---------- charm slots ----------
// { total, max, worn, free, parts: [{ from, n }], more: [{ name, n, where, text }], note }
function charmSlots(ctx) {
  const c = ctx.character, parts = [], more = [];
  for (const l of linesOf(ctx)) { const n = slotLine(l.text); if (n) parts.push({ from: l.from + (l.rune ? ' (rune)' : ''), n, slot: l.slot || null, rune: !!l.rune }); }
  const max = DATA.slots.max, known = Math.min(max, parts.reduce((s, p) => s + p.n, 0));
  const worn = character.flasksOf(c).charms.length;
  const slots = (c && c.slots) || {};
  const got = questsOf(ctx);
  for (const q of ctx.quests || []) if (!got.includes(q)) for (const t of String(q.reward).split(/,\s+/)) if (slotLine(t)) more.push({ name: 'Quest: ' + q.name, n: slotLine(t), where: q.act + ', ' + q.area, text: '+' + slotLine(t) + ' from the quest ' + q.name + ' in ' + q.area });
  for (const a of DATA.slots.augments) {
    const item = character.itemOf(slots[a.into]);
    if (parts.some((p) => p.rune && p.slot === a.into) || (ctx.level || 0) < a.level) continue;
    const label = character.LABEL[a.into];
    more.push({ name: a.name, n: a.n, where: label, text: '+' + a.n + ' from ' + a.name + ' in a socket of the ' + label.toLowerCase() + (item ? ' (' + item.name + ', ' + (item.sockets || 0) + (item.sockets === 1 ? ' socket' : ' sockets') + ')' : '') + '. A rune in that socket is lost. Limit ' + a.limit + '.' });
  }
  const P = DATA.slots.passive;
  if (ctx.tree && !ctx.tree.some((l) => l.from.startsWith(P.name))) more.push({ name: P.name, n: 1, where: 'Passive tree', text: '+1 from the passive ' + P.name });
  const belt = character.itemOf(slots.belt), beltN = parts.filter((p) => p.slot === 'belt').reduce((s, p) => s + p.n, 0);
  if (belt && belt.rarity !== 'Unique' && beltN < 2) more.push({ name: 'Belt', n: 2 - beltN, where: 'Belt', text: '+' + (2 - beltN) + ' from a belt with 2 charm slots. ' + belt.name + ' has ' + beltN + '.' });
  const total = Math.max(known, worn);
  return { total, max, worn, free: Math.max(0, total - worn), parts: parts.map((p) => ({ from: p.from, n: p.n })), more: total < max ? more : [], note: worn > known ? worn + (worn === 1 ? ' charm is' : ' charms are') + ' saved, ' + known + (known === 1 ? ' charm slot is' : ' charm slots are') + ' known. Copy the worn belt or tick the quest.' : !total ? 'No charm slot is known. Copy the worn belt.' : '' };
}

// ---------- effects and what covers them ----------
const EFFECTS = [['freeze', 'Freeze', 'main'], ['shock', 'Shock', 'main'], ['stun', 'Stun', 'main'], ['slow', 'Slow', 'main'], ['curse', 'Curse', 'main'], ['bleed', 'Bleeding', 'main'],
  ['poison', 'Poison', 'other'], ['ignite', 'Ignite', 'other'], ['fire', 'Fire resistance', 'resistance'], ['cold', 'Cold resistance', 'resistance'], ['lightning', 'Lightning resistance', 'resistance'], ['chaos', 'Chaos resistance', 'resistance'],
  ['rarity', 'Item rarity', 'other']];
const LABEL = Object.fromEntries(EFFECTS.map(([k, l]) => [k, l]));
const NAMES = { freeze: 'Freeze and Chill|Chill and Freeze|Freeze|Frozen', shock: 'Shock(?:ed)?', stun: 'Stun(?:s|ned)?', slow: 'Slows?', curse: 'Curses|Cursed', bleed: 'Bleeding', poison: 'Poison(?:ed)?', ignite: 'Ignited?' };
const FULL = Object.fromEntries(Object.entries(NAMES).map(([k, w]) => [k, new RegExp('^(?:You (?:are )?)?(?:Immune to|cannot be) (?:' + w + ')\\b(.*)$', 'i')]));
const FULL_TOO = { bleed: /^Bleeding cannot be inflicted on you\b(.*)$/i, slow: /^Your speed is unaffected by Slows\b(.*)$/i };
// Immunity to a part of the effect.
const PART = { stun: /^(?:You )?cannot be (Light|Heavy) Stunned\b(.*)$/i, slow: /^(?:You (?:are )?)?(?:Immune to|cannot be) (Hinder|Maim|Chill)(?:ed)?\b(.*)$/i };
// Lines that make the effect weaker, shorter or rarer, and flasks that remove it.
const WEAKER = { freeze: /\bfreeze duration on you\b|\bfreeze threshold$/i, shock: /\bshock duration on you\b|\beffect of shock on you\b/i, stun: /\bstun threshold$/i, slow: /\bslowing potency of debuffs on you$/i, curse: /\beffect of curses on you$/i,
  bleed: /\bbleeding on you\b/i, poison: /\bpoison duration on you\b/i, ignite: /\bignite (?:duration )?on you\b/i };

// One row per effect. The order is fixed and is no ranking.
// { key, label, group, base, buff, seconds, state, by: [{ from, text }], also: [{ text, from: [name] }], uniques, search }
// state: 'charm' a worn charm covers it, 'immune' gear, passives or quests cover it, 'part' covered in part or under a
// condition, 'open' nothing covers it. Resistances: 'capped' at the cap, 'short' under it, 'unknown'. Rarity: 'info'.
// skip: a worn charm to leave out.
function charmWants(ctx, skip) {
  const lines = linesOf(ctx), charms = character.flasksOf(ctx.character).charms.filter((x) => x.slot !== skip).map((x) => Object.assign({ slot: x.slot }, readFlask(x.item))).filter((x) => x.covers);
  return EFFECTS.map(([key, label, group]) => {
    const base = DATA.bases.find((b) => b.covers === key);
    const row = { key, label, group, base: base.name, level: base.level, buff: base.buff, seconds: base.seconds, state: 'open', by: [], also: [], text: '', uniques: DATA.uniques.filter((u) => u.base === base.name).map((u) => ({ name: u.name, lines: u.lines })) };
    const own = charms.filter((x) => x.covers === key);
    if (NAMES[key]) {
      const full = [], part = [], weak = [], types = new Set();
      for (const l of lines) {
        const m = l.text.match(FULL[key]) || (FULL_TOO[key] && l.text.match(FULL_TOO[key]));
        const p = !m && PART[key] && l.text.match(PART[key]);
        if (m) (m[1].trim() ? part : full).push({ from: l.from, text: l.text });
        else if (p) { part.push({ from: l.from, text: l.text }); if (!p[2].trim()) types.add(p[1].toLowerCase()); }
        else if (WEAKER[key].test(l.text)) weak.push(l);
      }
      if (key === 'stun' && types.has('light') && types.has('heavy')) full.push(...part);
      row.also = merge(weak);
      row.immune = full.length > 0;
      row.state = full.length ? 'immune' : own.length ? 'charm' : part.length ? 'part' : 'open';
      row.by = (full.length ? full : part).concat(own.map((x) => ({ from: x.name, text: x.buff, slot: x.slot })));
      row.text = full.length ? 'Covered by ' + [...new Set(full.map((x) => x.from))].join(', ') : own.length ? 'Covered by the charm ' + own.map((x) => x.name).join(', ')
        : part.length ? 'Covered in part: ' + part.map((x) => x.text + ' (' + x.from + ')').join(', ') : 'Not covered';
    } else if (group === 'resistance') {
      const have = ctx.res ? ctx.res[key] : null, limit = (ctx.cap && ctx.cap[key]) || CAP, add = +(base.buff.match(/\d+/) || [0])[0];
      row.state = have == null ? 'unknown' : have >= limit ? 'capped' : 'short';
      row.by = own.map((x) => ({ from: x.name, text: x.buff, slot: x.slot }));
      row.text = have == null ? 'The resistance is not known' : have >= limit ? 'At the cap (' + have + '%). The charm adds no resistance.' : have + '%, cap ' + limit + '%.' + (' The charm adds ' + Math.min(add, limit - have) + '% for ' + base.seconds + ' s.');
    } else { row.state = own.length ? 'charm' : 'info'; row.by = own.map((x) => ({ from: x.name, text: x.buff, slot: x.slot })); row.effect = base.buff + ' for ' + base.seconds + ' s after a Rare or Unique enemy dies'; row.text = own.length ? 'Covered by the charm ' + own.map((x) => x.name).join(', ') : 'Not covered'; }
    row.offer = ['open', 'part', 'short'].includes(row.state) && (ctx.level || 1) >= base.level;
    if (row.offer && !own.length) row.search = flaskSearch({ kind: 'charm', base: base.name, level: ctx.level, league: ctx.league });
    return row;
  });
}

// ---------- modifier options ----------
// The figures of a base with one modifier at its best tier. o: { quality, level }. level: item level (left out: every tier).
// [{ key, side, tier, level, text, per, over, instant, low, use, uses, second, secondsPerUse, killCost, note }]
function optionsFor(baseName, o) {
  const base = BASE.get(baseName), opt = o || {};
  if (!base) return [];
  return DATA.mods[base.kind].map((fam) => {
    const i = fam.tiers.findIndex((t) => t[0] <= (opt.level || 100));
    if (i < 0) return null;
    const [level, lo, hi] = fam.tiers[i], at = (v) => figures(base, modSum(fam.key, v), opt.quality);
    const a = at(lo), b = at(hi), row = { key: fam.key, side: fam.side, tier: i + 1, tiers: fam.tiers.length, level, text: rangeText(fam, lo, hi), also: fam.also || '' };
    if (fam.side === 'prefix' && base.kind !== 'charm') {
      Object.assign(row, { per: [a.per, b.per], over: b.over, instant: b.instant });
      if (fam.key === 'low') row.lowPer = [a, b].map((x) => Math.round(x.per * (1 + x.low / 100)));
    }
    if (fam.side === 'suffix') {
      Object.assign(row, { use: b.use, max: b.max, uses: b.uses, second: b.second, secondsPerUse: secondsPerUse(b), killCost: killCost(b) });
      if (fam.key === 'kill') row.note = 'Equal to 0.25 charges per second at ' + (0.25 / (hi / 100)).toFixed(1) + ' kills per second';
    }
    return row;
  }).filter(Boolean);
}
// The sum a modifier family adds. "extra" is an amount, "partial" is a share applied at once.
function modSum(key, v) {
  if (key === 'instant') return { instant: 100, amount: -50 };
  return { [key === 'extra' ? 'amount' : key === 'partial' ? 'instant' : key]: v };
}
const rangeText = (fam, lo, hi) => (lo == null ? fam.text : fam.text.replace('#', fam.key === 'second' ? lo.toFixed(2) : span(lo, hi)));

// ---------- upgrade steps ----------
// The figure a modifier changes: [label, value]. less: a lower figure is better.
const EFFECT_OF = {
  amount: ['per use', 'per'], extra: ['per use', 'per'], rate: ['Seconds of recovery', 'over', true], low: ['More recovery on low', 'low'], partial: ['Applied at once', 'instant'], minions: ['For minions', 'minions'],
  gained: ['Charges needed from kills for one use', 'killCost', true], max: ['Uses when full', 'uses'], used: ['Charges per use', 'use', true], kill: ['Chance for a charge on a kill', 'kill'], second: ['Charges per second', 'second'],
  duration: ['Seconds of effect', 'duration'], life: ['Life on use', 'life'], mana: ['Mana on use', 'mana'], guard: ['Guard on use', 'guard']
};
// { gain, text, more }. text: the step in a few words, with the figure now and at the best tier. more: the tier, for the open row
function stepText(f, mod) {
  const base = BASE.get(f.base), fam = DATA.mods[f.kind].find((x) => x.key === mod.key), key = mod.key === 'extra' ? 'amount' : mod.key === 'partial' ? 'instant' : mod.key;
  const at = (v) => { const g = figures(base, Object.assign({}, f.sum, { [key]: v }), f.quality); return Object.assign(g, { killCost: killCost(g), minions: v }); };
  const [label, k, less] = EFFECT_OF[mod.key], now = Object.assign({ minions: mod.value }, f)[k], lo = at(mod.best.lo)[k], hi = at(mod.best.hi)[k];
  const name = label === 'per use' ? POOL[f.kind] + ' per use' : k === 'low' ? label + ' ' + POOL[f.kind] : label;
  const gain = !now ? null : Math.round((less ? now / hi - 1 : hi / now - 1) * 100);
  return { gain, text: 'Better ' + mod.side + ': ' + name.replace(/^(?!Life|Mana|Guard)./, (c) => c.toLowerCase()) + ', now ' + now + ', best ' + hi + (less ? ' (lower is better)' : ''), more: mod.text + ', tier ' + mod.tier + ' of ' + mod.tiers + '. Tier 1: ' + rangeText(fam, mod.best.lo, mod.best.hi) + ', from item level ' + mod.best.level };
}
// Steps for one worn or copied piece, the largest first: [{ kind, side, text, more, gain, main }]. more: what else to know, '' without.
// kind: base | quality | open | tier.
// main: a step of 10% or more on the base, the quality, an open modifier or a modifier at tier 3 or lower.
function stepsFor(f, level) {
  const out = [], put = (kind, text, gain, main, side, more) => out.push({ kind, side: side || null, text, more: more || '', gain, main });
  if (f.kind !== 'charm' && !f.unique) {
    const best = bestBase(f.kind, level), base = BASE.get(f.base), k = f.kind;
    if (best && best.level > base.level && best[k] >= base[k]) { const g = pct(base[k], best[k]); put('base', 'Better base: ' + best.name, g, true, null, 'From level ' + best.level + '. ' + POOL[k] + ' before modifiers: ' + base[k] + ' over ' + base.seconds + ' s to ' + best[k] + ' over ' + best.seconds + ' s'); }
  }
  if (f.kind !== 'charm' && !f.corrupted && f.per > 0 && f.quality < FULL_QUALITY) {
    const to = Math.round((f.per / (1 + f.quality / 100)) * (1 + FULL_QUALITY / 100));
    put('quality', 'Quality: now ' + f.quality + '%, best ' + FULL_QUALITY + '%', pct(f.per, to), true, null, "Glassblower's Baubles. " + POOL[f.kind] + ' per use: ' + f.per + ' to ' + to);
  }
  if (f.rarity === 'Normal' && !f.corrupted) put('open', 'No modifiers: use an Orb of Transmutation', null, true, null, 'An Orb of Augmentation adds the second modifier');
  for (const side of ['prefix', 'suffix']) if (f.open[side]) put('open', 'Open ' + side + ': use an Orb of Augmentation', null, true, side);
  for (const m of f.mods) if (m.tier > 1 && m.best.lo != null) { const s = stepText(f, m); put('tier', s.text, s.gain, m.tier > NEAR && s.gain >= BIG, m.side, s.more); }
  return out.sort((a, b) => b.main - a.main || (b.gain == null ? 1e3 : b.gain) - (a.gain == null ? 1e3 : a.gain));
}

// ---------- trade search ----------
// o: { kind, base, name (a unique), all: [{ id, min | max }], any: [{ id, min | max }], need, itemLevel, level, league, text }
// Returns { url, text, body }. Nothing is sent: the page opens the address in the browser.
function flaskSearch(o) {
  const filter = (x) => (x.min == null && x.max == null ? { id: x.id } : { id: x.id, value: x.max != null ? { max: x.max } : { min: x.min } });
  const query = { status: { option: 'securable' }, stats: [{ type: 'and', filters: (o.all || []).map(filter) }], filters: {} };
  if (o.name) query.name = o.name;
  if (o.base) query.type = o.base;
  if (o.any && o.any.length) query.stats.push({ type: 'count', value: { min: o.need || 1 }, filters: o.any.map(filter) });
  const tf = { category: { option: 'flask.' + o.kind }, rarity: { option: o.name ? 'unique' : 'nonunique' } };
  if (o.itemLevel) tf.ilvl = { min: o.itemLevel };
  query.filters.type_filters = { filters: tf };
  if (o.level) query.filters.req_filters = { filters: { lvl: { max: o.level } } };
  const body = { query, sort: { price: 'asc' } };
  const said = (list) => list.map((x) => x.text).filter(Boolean);
  const all = said(o.all || []), any = said(o.any || []);
  return { url: tradeLink.urlFor(o.league, body), body, text: 'Search: ' + [o.name || o.base || 'any base', all.join(', '), any.length ? (o.need || 1) + ' of: ' + any.join(', ') : ''].filter(Boolean).join('; ') };
}
const WORDS = { amount: 'Amount Recovered', rate: 'Recovery rate', partial: 'Recovery applied Instantly', minions: 'Life Recovery to Minions', gained: 'Charges gained', max: 'maximum Charges', used: 'reduced Charges per use', kill: 'Chance for a charge on a kill',
  second: 'Charges per Second', duration: 'Duration', life: 'Life when used', mana: 'Mana when used', guard: 'Guard' };
// One modifier family at a minimum roll. A "reduced" line has a negative value on the trade site.
function ask(kind, key, v) {
  const f = DATA.mods[kind].find((x) => x.key === key), words = key === 'extra' ? POOL[kind] + ' Recovered' : key === 'low' ? 'more Recovery on Low ' + POOL[kind] : WORDS[key];
  if (v == null) return { id: f.id, text: f.text };
  return Object.assign({ id: f.id, text: words + ' ' + (key === 'second' ? v.toFixed(2) : v) + (/#%/.test(f.text) ? '%' : '') + '+' }, f.neg ? { max: -v } : { min: v });
}
const lowOf = (kind, key, tier) => { const f = DATA.mods[kind].find((x) => x.key === key); return f.tiers[Math.min(f.tiers.length, tier) - 1][1]; };
// A better one of the same kind: the side to improve at tier 2 or better, the other side at its own tier.
function betterSearch(f, steps, ctx) {
  if (f.unique) return null;
  const kind = f.kind, base = kind === 'charm' ? f.base : (bestBase(kind, ctx.level) || BASE.get(f.base)).name;
  const by = Object.fromEntries(f.mods.map((m) => [m.side, m]));
  const main = steps.filter((s) => s.main && s.side).map((s) => s.side);
  const aim = f.rarity === 'Normal' || !f.mods.length ? ['prefix', 'suffix'] : main.length ? main : ['prefix', 'suffix'].filter((s) => !by[s] || by[s].tier === Math.max(...f.mods.map((m) => m.tier)) && by[s].tier > 1).slice(0, 1);
  const all = [], any = [];
  if (!aim.length && !steps.length) return null;
  const at = (m, side) => (aim.includes(side) ? Math.max(1, Math.min(NEAR, m.tier - 1)) : m.tier);
  // Prefix: the same modifier. "Amount Recovered" and "Life Recovered" give the same figure, so either counts.
  const p = by.prefix;
  const groups = [];
  if (p && (p.key === 'amount' || p.key === 'extra')) { const v = lowOf(kind, p.key, at(p, 'prefix')); groups.push([ask(kind, 'amount', v), ask(kind, 'extra', v)]); }
  else if (p) all.push(ask(kind, p.key, p.best.lo == null ? null : lowOf(kind, p.key, at(p, 'prefix'))));
  else if (kind !== 'charm') { const v = lowOf(kind, 'amount', NEAR); groups.push([ask(kind, 'amount', v), ask(kind, 'extra', v)]); }
  // Suffix: any charge modifier at tier 2 or better when it is the side to improve.
  const s = by.suffix;
  if (s && !aim.includes('suffix')) all.push(ask(kind, s.key, lowOf(kind, s.key, s.tier)));
  else any.push(...DATA.mods[kind].filter((x) => x.side === 'suffix').map((x) => ask(kind, x.key, lowOf(kind, x.key, NEAR))));
  const out = flaskSearch({ kind, base, all, any, level: ctx.level, league: ctx.league });
  if (groups.length) {
    for (const g of groups) out.body.query.stats.push({ type: 'count', value: { min: 1 }, filters: g.map((x) => ({ id: x.id, value: { min: x.min } })) });
    out.text = out.text.replace(base, base + '; ' + groups.map((g) => '1 of: ' + g.map((x) => x.text).join(', ')).join('; '));
    out.body = craftSize.fit(out.body).body; // the category goes when the search is too big: the base has one
    out.url = tradeLink.urlFor(ctx.league, out.body);
  }
  return out;
}

// What a resistance charm gives besides the resistance. It is used on every hit of its element, at the cap too.
const otherLines = (f) => [f.life && f.life + ' Life', f.mana && f.mana + ' Mana', f.guard && f.guard + ' Guard'].filter(Boolean).concat(f.special);

// ---------- worn pieces ----------
// One row per charm place, the life flask and the mana flask.
// { slot, label, kind, state (character.slotStates), stateText, name, base, rarity, covers, coversLabel, facts, withBonus,
//   verdict, why, mods, steps, search }
// verdict: 'improve' a main step exists, 'keep' none, 'replace' a charm whose effect is covered or capped,
// 'empty' nothing saved.
function planFlasks(ctx, parts) {
  const c = ctx.character, slots = (parts && parts.slots) || charmSlots(ctx), bonus = (parts && parts.bonuses) || bonusesOf(linesOf(ctx));
  const states = Object.fromEntries(character.slotStates(c, ctx.build).map((s) => [s.slot, s]));
  const places = character.placesOf('charm').filter((s, i) => i < slots.total || states[s] && states[s].name);
  return places.concat('life', 'mana').map((slot) => {
    const st = states[slot] || {}, kind = character.kindOf(slot), item = character.itemOf(((c && c.slots) || {})[slot]), f = item && readFlask(item);
    const row = { slot, label: character.LABEL[slot] || slot, kind, state: st.state || 'missing', stateText: st.why || '', name: item ? item.name : null, verdict: 'empty', why: '', facts: [], steps: [], search: null };
    if (!f) {
      const best = kind === 'charm' ? null : bestBase(kind, ctx.level);
      row.why = item ? 'The base is not known' : best ? 'Nothing saved. Best base at level ' + ctx.level + ': ' + best.name + '.' : 'Nothing saved';
      return row;
    }
    const steps = stepsFor(f, ctx.level), main = steps.filter((s) => s.main);
    Object.assign(row, { base: f.base, rarity: f.rarity, itemLevel: f.itemLevel, covers: f.covers, coversLabel: f.covers ? LABEL[f.covers] : null, facts: factsOf(f), withBonus: withBonus(f, bonus), mods: f.mods, steps });
    row.verdict = f.unidentified ? 'keep' : main.length ? 'improve' : 'keep';
    row.why = f.unidentified ? 'Unidentified' : main.length ? main[0].text : f.unique ? 'Unique. No step for its modifiers.' : steps.length ? 'No step of ' + BIG + '% or more on a modifier at tier 3 or lower' : 'Every modifier is tier 1';
    if (kind === 'charm') {
      const w = charmWants(ctx, slot).find((x) => x.key === f.covers);
      const other = w.state === 'capped' ? otherLines(f) : [];
      if (w.state === 'immune') { row.verdict = 'replace'; row.why = w.label + ' is covered without the charm: ' + w.by.map((x) => x.from).join(', '); }
      else if (w.state === 'capped' && !other.length) { row.verdict = 'replace'; row.why = w.label + ': ' + low1(w.text); }
      else if (w.state === 'capped') row.why = w.label + ': ' + low1(w.text) + ' It still gives: ' + other.join(', ') + '. ' + row.why;
      else if (w.state === 'charm') row.why += (row.why ? '. ' : '') + 'A second charm covers ' + w.label.toLowerCase() + '.';
    }
    row.search = betterSearch(f, steps, ctx);
    return row;
  });
}

// ---------- a copied charm or flask ----------
const COMPARE = {
  flask: [['per', (k) => POOL[k] + ' per use'], ['over', () => 'Seconds of recovery', true], ['instant', () => 'Applied at once, %'], ['low', (k) => 'More recovery on low ' + POOL[k] + ', %']],
  charm: [['duration', () => 'Seconds of effect'], ['life', () => 'Life on use'], ['mana', () => 'Mana on use'], ['guard', () => 'Guard on use']],
  charges: [['uses', () => 'Uses when full'], ['second', () => 'Charges per second'], ['killCost', () => 'Charges from kills for one use', true], ['kill', () => 'Chance for a charge on a kill, %']]
};
// a: the copied piece, b: the worn one. { change: [text], up, down }
function compareFlask(a, b) {
  const change = []; let up = 0, dn = 0;
  for (const [k, label, less] of COMPARE[a.kind === 'charm' ? 'charm' : 'flask'].concat(COMPARE.charges)) {
    const x = b[k] || 0, y = a[k] || 0;
    if (x === y) continue;
    const better = less ? y < x : y > x, p = x ? Math.abs(pct(x, y)) : 100;
    if (better && p >= UP) up++; else if (!better && p > DOWN) dn++;
    change.push(label(a.kind) + ': ' + x + ' to ' + y + (x && y ? ' (' + signed(pct(x, y)) + ')' : ''));
  }
  return { change, up, down: dn };
}
// The verdict for a copied charm or flask, in the shape engine.evaluate returns, or null for any other item.
// More fields: change: [text], breaks: [text], facts: [text], steps, covers, isWorn, place (the slot of the worn piece it was
// compared with, or the free slot), places (the charm slots of the character).
// verdict: 'upgrade' a figure is better and none worse, 'side' a trade or no difference, 'skip' worse or no use.
function judgeFlask(item, ctx) {
  const f = readFlask(item);
  if (!f) return null;
  const c = ctx.character, worn = character.flasksOf(c), level = ctx.level || 1;
  const out = { kind: 'item', flask: true, verdict: 'side', title: item.name, slot: f.kind, slotLabel: f.kind === 'charm' ? 'Charm' : character.LABEL[f.kind], pctEq: null, pctTarget: null, matched: [], notes: [], change: [], breaks: [], facts: factsOf(f), steps: stepsFor(f, level), covers: f.covers, hasEquipped: false, isWorn: false, place: null };
  const done = () => {
    if (f.level > level) { out.notes.push('Needs level ' + f.level); if (out.verdict === 'upgrade' || out.verdict === 'good') out.verdict = 'side'; }
    if (f.unidentified) out.notes.push('Unidentified');
    out.notes.push(...out.breaks, ...out.change);
    return out;
  };
  const against = (w, slot) => {
    out.hasEquipped = true; out.place = slot;
    if (character.sameItem(item, w)) { out.isWorn = true; out.notes.push('Worn: ' + (character.LABEL[slot] || slot)); return done(); }
    const b = readFlask(w);
    if (!b) { out.notes.push('The base of the worn item is not known: ' + w.name); return done(); }
    const d = compareFlask(f, b);
    out.change = d.change;
    const words = (x) => template(x), lost = b.special.filter((t) => !f.special.some((s) => words(s) === words(t))), got = f.special.filter((t) => !b.special.some((s) => words(s) === words(t)));
    for (const t of lost) out.breaks.push('Loses: ' + t);
    for (const t of got) out.change.push('Adds: ' + t);
    out.verdict = d.up && !d.down ? 'upgrade' : d.up || got.length || (!d.down && !lost.length) ? 'side' : 'skip';
    if (lost.length && out.verdict === 'upgrade') out.verdict = 'side';
    out.notes.push('Compared with ' + w.name);
    return done();
  };
  if (f.kind !== 'charm') {
    if (worn[f.kind]) return against(worn[f.kind], f.kind);
    out.verdict = 'good'; out.notes.push('No ' + character.LABEL[f.kind].toLowerCase() + ' is saved');
    return done();
  }
  out.hasEquipped = worn.charms.length > 0;
  const slots = charmSlots(ctx), isFull = (s) => worn.charms.some((x) => x.slot === s);
  out.places = character.placesOf('charm').filter((s, i) => i < slots.total || isFull(s));
  const same = worn.charms.find((x) => character.sameItem(item, x.item)) || worn.charms.find((x) => (readFlask(x.item) || {}).covers === f.covers);
  if (same) return against(same.item, same.slot);
  if (slots.free > 0) out.place = out.places.find((s) => !isFull(s));
  const w = charmWants(ctx).find((x) => x.key === f.covers), name = w.label.toLowerCase();
  if (w.state === 'immune') { out.verdict = 'skip'; out.notes.push(w.label + ': covered by ' + w.by.map((x) => x.from).join(', ')); return done(); }
  if (w.state === 'capped') { const other = otherLines(f); out.verdict = other.length ? 'side' : 'skip'; out.notes.push(w.label + ': ' + low1(w.text) + (other.length ? ' It still gives: ' + other.join(', ') + '.' : '')); return done(); }
  if (w.state === 'unknown') { out.notes.push(w.label + ': not known'); return done(); }
  out.notes.push(w.group === 'main' || w.group === 'other' && w.key !== 'rarity' ? 'Covers ' + name + '. ' + (w.state === 'part' ? w.text + '.' : 'Nothing else covers it.') : w.label + ': ' + (w.effect || w.text));
  if (slots.free > 0) { out.verdict = w.key === 'rarity' ? 'side' : 'upgrade'; out.notes.push(slots.free + (slots.free === 1 ? ' charm slot is free' : ' charm slots are free')); }
  else {
    out.notes.push('No free charm slot. It takes the place of one of: ' + worn.charms.map((x) => { const r = readFlask(x.item); return r ? LABEL[r.covers].toLowerCase() : x.item.name; }).join(', ') + '.');
    if (slots.more.length) out.notes.push('More slots: ' + slots.more.map((x) => x.name).join(', '));
  }
  return done();
}

// ---------- the guide ----------
// The charms and flasks of a stage (ph.items: charm1 to charm6, flask1, flask2) against the worn ones.
// [{ slot, label, kind, name, base, unique, lines, state, on, now, later }]
//   state   'worn' the unique, or a charm or flask of the same base. 'open' another one or none
//   on      the place it is worn in. now: the worn flask that stands in its place, '' without one or for a charm
//   later   the level of its base while the character is lower, else 0
//   rolls   true: the lines come from the data of the unique and show every roll it can have
// The kind of a flask comes from its class, then from its base, then from the slot: flask1 is the life flask.
function guideRows(ph, ctx) {
  const all = ((ph && ph.items) || []).filter((x) => /^(charm|flask)\d$/.test(x.slot)), worn = character.flasksOf(ctx.character), uniqueOf = (x) => (x.unique && DATA.uniques.find((u) => u.name.toLowerCase() === String(x.name).toLowerCase())) || null;
  const known = (x) => baseOf({ base: (uniqueOf(x) || {}).base || x.base || '', name: x.name || '' });
  const kindOf = (x) => KIND[x.cls] || (known(x) || {}).kind || (/^charm/.test(x.slot) ? 'charm' : x.slot === 'flask2' ? 'mana' : 'life');
  const list = all.map((x) => ({ x, kind: kindOf(x), base: known(x) })), out = new Map();
  for (const kind of ['charm', 'life', 'mana']) {
    const mine = list.filter((r) => r.kind === kind), have = kind === 'charm' ? worn.charms.map((w) => ({ item: w.item, place: w.slot })) : worn[kind] ? [{ item: worn[kind], place: kind }] : [];
    guideParts.compare(mine.map((r) => ({ name: r.x.name, base: (r.base || {}).name || r.x.base || r.x.name, unique: r.x.unique, lines: r.x.lines })), have, { base: true }).forEach((c, k) => {
      const { x, base } = mine[k];
      out.set(x, { slot: x.slot, label: kind === 'charm' ? 'Charm' : character.LABEL[kind], kind, name: x.name || c.want.base, base: c.want.base || '', unique: !!x.unique, lines: x.lines && x.lines.length ? x.lines.slice() : ((uniqueOf(x) || {}).lines || []).slice(), rolls: !(x.lines && x.lines.length) && ((uniqueOf(x) || {}).lines || []).some((t) => /\(-?[\d.]+-[\d.]+\)/.test(t)), covers: (base && LABEL[base.covers]) || '', state: c.state === 'open' ? 'open' : 'worn', on: c.place ? character.LABEL[c.place] || c.place : '', now: c.state === 'open' && kind !== 'charm' && worn[kind] ? worn[kind].name : '', later: base && base.level > (ctx.level || 1) ? base.level : 0 });
    });
  }
  return all.map((x) => out.get(x));
}
// The search for one of them on the trade site: the unique by its name, any other one by its base.
function guideSearch(ph, slot, ctx) {
  const r = guideRows(ph, ctx).find((x) => x.slot === slot);
  return r && (r.unique || BASE.has(r.base)) ? Object.assign(flaskSearch({ kind: r.kind, base: BASE.has(r.base) ? r.base : '', name: r.unique ? r.name : '', level: ctx.level, league: ctx.league }), { label: r.name }) : null;
}

// ---------- the page ----------
// { slots: charmSlots(), effects: charmWants(), rows: planFlasks(), options: { <base>: optionsFor() }, bonuses: { counted, other },
//   guide: { live, <stage>: guideRows() }, next: { life, mana } (the next base by level), notes: [text], source }
// A search holds url and text here. The body is left out: the page only opens the address.
function flaskView(ctx) {
  const slots = charmSlots(ctx), bonuses = bonusesOf(linesOf(ctx)), rows = planFlasks(ctx, { slots, bonuses }), places = character.placesOf('charm').length;
  const brief = (x) => Object.assign(x, { search: x.search ? { url: x.search.url, text: x.search.text } : null });
  const options = {};
  for (const r of rows) if (r.base && !options[r.base]) options[r.base] = optionsFor(r.base, { quality: r.kind === 'charm' ? 0 : FULL_QUALITY });
  const notes = ['The order of the effects is fixed. It is no ranking.', 'Charges per second are shown without the bonus from "increased Charges gained". No source states that the bonus applies to them.'];
  if (bonuses.noCharms) notes.unshift('A worn item or passive turns charms off.');
  if (slots.note) notes.unshift(slots.note);
  if (slots.total > places) notes.unshift('The app stores ' + places + ' charms. The character has ' + slots.total + ' slots.');
  if (!ctx.tree) notes.unshift('The passive tree is not known. Passives are left out.');
  const phases = (ctx.build && ctx.build.phases) || [], guide = { live: ctx.live || 0 };
  for (const k of [ctx.live || 0, ctx.view]) if (phases[k]) guide[k] = guideRows(phases[k], ctx);
  return { slots, guide, effects: charmWants(ctx).map(brief), rows: rows.map(brief), options, bonuses: { counted: bonuses.counted, other: bonuses.other }, next: { life: nextBase('life', ctx.level), mana: nextBase('mana', ctx.level) }, notes, source: { bases: DATA.source.bases, mods: DATA.source.mods } };
}

module.exports = { DATA, LABEL, readFlask, factsOf, figures, bestBase, nextBase, optionsFor, treeLinesOf, allocatesOf, linesOf, bonusesOf, withBonus, charmSlots, charmWants, stepsFor, planFlasks, compareFlask, judgeFlask, flaskSearch, betterSearch, guideRows, guideSearch, flaskView };
