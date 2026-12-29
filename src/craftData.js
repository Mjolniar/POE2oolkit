'use strict';
// Craft data: the modifier list of each base with roll weights, the essences, the catalysts and the base items.
// Files: data/craft-weights.json, built by scripts/build-craft-weights.js. Pools, levels, ranges and tags come from the
// game files (RePoE export), roll weights from Craft of Exile (https://www.craftofexile.com, community estimates).
// data/craft-odds.json: every other chance the game does not publish. Nothing here sends a request.
//   baseOf(item)          the base (modifier list) of a parsed item: { base, name, drop, props, implicits, exact }
//   pool(base)            every modifier of the base: { ref, name, key, side, kind, groups, tags, tiers }
//                         kind: 'b' ordinary, 'd' desecrated, 'e' essence or alloy only.
//                         tiers go from the lowest to the best: { lvl, w, r: [[lo, hi], ...] }.
//                         The game's tier number of tiers[i] is tiers.length - i (tier 1 is the best).
//                         src: { code, from, lo, hi, trust } says where the weights come from. lo and hi are factors.
//   extra(base, key)      modifiers of the base that need a special step, same form as pool(). Keys: mark, corrupt,
//                         corruptUp, breach, genCaster, genMinion, soul, berserking, decay, marksman, destruction,
//                         chronomancy
//   weightOf(base, ref, t)  { w, lo, hi, code, from, trust } of one tier of a line
//   odds(key)             one entry of data/craft-odds.json: { what, trust, p, lo, hi, rows, rule, src, url }, or null
//   matchMod(base, mod)   the pool modifier and tier index of one modifier of a parsed item, or null
//   essences(base)        [{ name, corrupt, adds: [{ mod, t }] }] for the base
//   emotions(base)        the same for the Liquid Emotions of a jewel
//   catalysts(jewel)      [[name, [tags]], ...]. jewel: the Refined Catalysts
const fs = require('fs');
const path = require('path');

let DATA = null;
function data() {
  if (!DATA) {
    try { DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'craft-weights.json'), 'utf8')); } catch (_) { DATA = {}; }
    for (const k of ['bases', 'items']) DATA[k] = DATA[k] || {};
    for (const k of ['mods', 'pool', 'src', 'essences', 'catalysts', 'emotions']) DATA[k] = DATA[k] || [];
    addTablets(DATA);
  }
  return DATA;
}

let ODDS = null;
function odds(key) {
  if (!ODDS) { try { ODDS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'craft-odds.json'), 'utf8')); } catch (_) { ODDS = { odds: {} }; } }
  return key ? ODDS.odds[key] || null : ODDS;
}
// Trust of a weight by its source code. No roll weight has a test with a stated number of tries behind it.
const TRUST = { own: 'estimate', patch: 'estimate', sibling: 'estimate', median: 'estimate', default: 'assumed', equal: 'assumed' };
const NO_SOURCE = { code: 'default', from: '', lo: 0, hi: 1, trust: 'assumed' };
const sourceOf = (row) => (row ? { code: row[0], from: row[1], lo: row[2], hi: row[3], trust: TRUST[row[0]] || 'assumed' } : NO_SOURCE);

// Precursor Tablets (src/craftTablets.js): one base for each tablet type. Every modifier has modifier level 1 and
// weight 1, and carries its trade stat id, because tablet lines are not in the item lists of the trade ids.
function addTablets(d) {
  const tb = require('./craftTablets');
  // The range of a line with no known weight, as on every other base with equal weights.
  let src = d.src.findIndex((r) => r[0] === 'equal' && r[3] > 1);
  if (src < 0) src = d.src.push(['equal', '', 0.33, 2.67]) - 1;
  for (const type of tb.TYPES) {
    const m = [];
    for (const row of tb.poolOf(type)) {
      const ref = d.mods.length;
      d.mods.push({ n: row.name, a: row.side, k: 'b', g: ['tablet_' + (row.group || ref)], y: [], i: row.id });
      d.pool.push([[1, 1, row.ranges]]);
      m.push([ref, d.pool.length - 1, src]);
    }
    d.bases[tb.baseName(type)] = { m, w: 'even' };
  }
}

// Same normal form as the item reader of src/priceCheck.js: lower case, "+#" as "#", single spaces.
const norm = (s) => String(s || '').toLowerCase().replace(/\+#/g, '#').replace(/\s+/g, ' ').trim();

// ---------- item class -> base ----------
const ONE = {
  Rings: 'Ring', Amulets: 'Amulet', Belts: 'Belt', Quivers: 'Quiver', Foci: 'Focus',
  'Tower Shields': 'Shield (STR)', Bucklers: 'Shield (DEX)', Targes: 'Shield (STR/DEX)', 'Crest Shields': 'Shield (STR/INT)',
  Claws: 'Claw', Daggers: 'Dagger', 'One Hand Swords': 'One Hand Sword', 'One Hand Axes': 'One Hand Axe', 'One Hand Maces': 'One Hand Mace',
  Sceptres: 'Sceptre', Bows: 'Bow', Crossbows: 'Crossbow', 'Two Hand Swords': 'Two Hand Sword', 'Two Hand Maces': 'Two Hand Mace',
  'Two Hand Axes': 'Two Hand Axe', Quarterstaves: 'Warstaff', Spears: 'Spear', Flails: 'Flail', Talismans: 'Talisman',
  Wands: 'Wand', Staves: 'Staff', Traps: 'Trap', 'Life Flasks': 'Life Flask', 'Mana Flasks': 'Mana Flask', Charms: 'Charm'
};
const ARMOUR = { 'Body Armours': 'Body Armour', Helmets: 'Helmet', Gloves: 'Gloves', Boots: 'Boots' };
const DEFENCE = { str: 'STR', dex: 'DEX', int: 'INT', str_dex: 'STR/DEX', str_int: 'STR/INT', dex_int: 'DEX/INT' };
// Item classes the finder and the planner cover, in menu order.
const CLASS_LIST = ['Rings', 'Amulets', 'Belts', 'Boots', 'Gloves', 'Helmets', 'Body Armours', 'Tower Shields', 'Bucklers', 'Targes', 'Crest Shields', 'Foci', 'Quivers',
  'One Hand Swords', 'One Hand Axes', 'One Hand Maces', 'Daggers', 'Claws', 'Flails', 'Spears', 'Two Hand Swords', 'Two Hand Axes', 'Two Hand Maces', 'Quarterstaves',
  'Bows', 'Crossbows', 'Wands', 'Staves', 'Sceptres', 'Talismans'];

// The base of an armour piece from its defence lines: Armour is strength, Evasion dexterity, Energy Shield intelligence.
function defenceKey(props) {
  const pr = props || {};
  return [pr.Armour || pr.a ? 'str' : '', pr['Evasion Rating'] || pr.e ? 'dex' : '', pr['Energy Shield'] || pr.es ? 'int' : ''].filter(Boolean).join('_');
}
function classBase(cls, defence) {
  if (ONE[cls]) return ONE[cls];
  if (ARMOUR[cls]) return DEFENCE[defence] ? ARMOUR[cls] + ' (' + DEFENCE[defence] + ')' : '';
  return '';
}

// A base item named in a longer name ("Sturdy Unset Ring of the Fox"): the longest base item name inside it.
let NAMES = null;
function itemNamed(text) {
  const d = data();
  const t = String(text || '').replace(/^Exceptional /, '').trim();
  if (!t) return '';
  if (d.items[t]) return t;
  if (!NAMES) NAMES = Object.keys(d.items).sort((a, b) => b.length - a.length);
  const low = ' ' + t.toLowerCase() + ' ';
  for (const n of NAMES) if (low.includes(' ' + n.toLowerCase() + ' ')) return n;
  return '';
}

function baseOf(item) {
  if (!item) return null;
  const d = data();
  const name = itemNamed(item.base) || itemNamed(item.name);
  const row = name ? d.items[name] : null;
  let base = row ? row[0] : '';
  let exact = !!base;
  if (!base) {
    if (item.itemClass === 'Jewels') {
      const m = /(Time-Lost )?(Ruby|Emerald|Sapphire|Diamond)/i.exec(item.base);
      base = m ? (m[1] ? 'Time-Lost ' : '') + m[2][0].toUpperCase() + m[2].slice(1).toLowerCase() : '';
    }
    else if (item.itemClass === 'Tablet') base = (/\b([A-Z]\w+ Tablet)\b/.exec(item.base || item.name) || [])[1] || '';
    else base = classBase(item.itemClass, defenceKey(item.props));
  }
  if (!base || !d.bases[base]) return null;
  return { base, name: name || '', drop: row ? row[1] : 0, props: (row && row[2]) || {}, implicits: (row && row[3]) || [], exact };
}

// ---------- modifier lists ----------
const POOLS = new Map();
function pool(base) {
  if (POOLS.has(base)) return POOLS.get(base);
  const entry = data().bases[base];
  const out = rowsOf((entry && entry.m) || []);
  POOLS.set(base, out);
  return out;
}
// Lines that raise or lower the number of modifiers an item can hold: { p, s } of one line, or null.
function liftOf(name) {
  const m = /^\+?([#\d-]+) (prefix|suffix) modifiers? allowed$/i.exec(String(name || '').trim());
  return m ? m[2][0].toLowerCase() : '';
}
function rowsOf(list) {
  const d = data();
  const out = [];
  for (const [ref, pi, si] of list) {
    const m = d.mods[ref];
    const tiers = (d.pool[pi] || []).map((t) => ({ lvl: t[0], w: t[1], r: t[2] || [] }));
    if (!m || !tiers.length) continue;
    out.push({
      ref, name: m.n, key: norm(m.n), side: m.a === 'p' || m.a === 'c' ? m.a : 's', kind: m.k, groups: m.g && m.g.length ? m.g : ['mod' + ref], tags: m.y || [], tiers,
      ids: m.i != null ? [m.i] : null, src: sourceOf(d.src[si]), game: m.r || '', from: m.f != null ? m.f : -1, lift: liftOf(m.n)
    });
  }
  return out;
}
const EXTRA = new Map();
function extra(base, key) {
  const id = base + '|' + key;
  if (!EXTRA.has(id)) EXTRA.set(id, rowsOf((((data().bases[base] || {}).x || {})[key]) || []));
  return EXTRA.get(id);
}
const extraKeys = (base) => Object.keys((data().bases[base] || {}).x || {});
const REFS = new Map();
// A line of the base by its number: the ordinary list first, then the special lists.
function byRef(base, ref) {
  let map = REFS.get(base);
  if (!map) {
    map = new Map();
    for (const key of extraKeys(base)) for (const m of extra(base, key)) map.set(m.ref, m);
    for (const m of pool(base)) map.set(m.ref, m);
    REFS.set(base, map);
  }
  return map.get(ref) || null;
}
// 'own': the weights were measured on this base. Another name: taken from that base. 'none': no weights known.
const weightSource = (base) => { const w = (data().bases[base] || {}).w || 'none'; return w === 'equal' || w === 'even' ? 'none' : w; };
function weightOf(base, ref, t) {
  const m = byRef(base, ref);
  if (!m || !m.tiers[t]) return null;
  const w = m.tiers[t].w;
  return { w, lo: w * m.src.lo, hi: w * m.src.hi, code: m.src.code, from: m.src.from, trust: m.src.trust };
}

// Tier index (from the lowest) whose range holds the rolled values, or -1.
function tierByValue(mod, values) {
  if (!values || !values.length) return -1;
  let best = -1, bestMiss = Infinity;
  mod.tiers.forEach((t, i) => {
    let miss = 0;
    t.r.forEach((r, k) => { const v = values[k]; if (v == null) return; const lo = Math.min(r[0], r[1]), hi = Math.max(r[0], r[1]); miss += v < lo ? lo - v : v > hi ? v - hi : 0; });
    if (miss < bestMiss - 1e-9) { bestMiss = miss; best = i; }
  });
  return best;
}

// Every order of up to three things.
function orders(a) {
  if (a.length <= 1 || a.length > 3) return [a];
  const out = [];
  a.forEach((x, i) => { for (const rest of orders(a.filter((_, k) => k !== i))) out.push([x].concat(rest)); });
  return out;
}
const inRange = (tier, values) => tier.r.every((r, k) => values[k] == null || (values[k] >= Math.min(r[0], r[1]) - 0.01 && values[k] <= Math.max(r[0], r[1]) + 0.01));

// Time-Lost jewels write who gets the line before it. The list holds the line alone.
const bare = (s) => String(s || '').replace(/^(small|notable) passive skills in radius also grant:? /, '');
// One modifier of a parsed item (src/priceCheck.js parse) -> { mod, t, values }. The list can name the lines of a
// modifier in another order than the item text: values come back in the list's order. The kind of the item's
// header picks between an ordinary and a desecrated modifier with the same text.
function matchMod(base, m) {
  if (!m || !m.lines || !m.lines.length) return null;
  const found = [];
  const seek = (list) => {
    for (const order of orders(m.lines)) {
      const keys = [order.map((l) => bare(l.tpl)).join(', '), order.map((l) => bare(l.tplRanged)).join(', ')];
      const values = [].concat(...order.map((l) => l.values));
      for (const x of list) {
        if (!keys.includes(x.key) || (m.side && x.side !== m.side) || found.some((f) => f.x === x)) continue;
        found.push({ x, values });
      }
    }
  };
  seek(pool(base));
  // Lines of a special step (Bloodforged, rune pools, Genesis Tree, Breach) are looked up when the list has no match.
  if (!found.length) for (const key of extraKeys(base)) if (key !== 'corrupt' && key !== 'corruptUp') seek(extra(base, key));
  if (!found.length) return null;
  const want = m.kind === 'desecrated' ? 'd' : m.kind === 'crafted' ? 'e' : 'b';
  const fits = (f) => { const t = tierByValue(f.x, f.values); return t < 0 ? 0 : inRange(f.x.tiers[t], f.values) ? 2 : 1; };
  found.sort((a, b) => (b.x.kind === want ? 4 : 0) + fits(b) - ((a.x.kind === want ? 4 : 0) + fits(a)));
  const mod = found[0].x, values = found[0].values;
  let t = tierByValue(mod, values);
  // The header's tier number is used when that tier holds the values too (tiers can overlap), and when the values do not
  // point at a tier of this list.
  const named = m.tier > 0 && m.tier <= mod.tiers.length ? mod.tiers.length - m.tier : -1;
  if (named >= 0 && (t < 0 || inRange(mod.tiers[named], values) || !inRange(mod.tiers[t], values))) t = named;
  if (t < 0) t = 0;
  return { mod, t, values };
}

// ---------- essences and catalysts ----------
const ESS = new Map();
const essences = (base) => fixedLines(base, 'essences');
const emotions = (base) => fixedLines(base, 'emotions');
// The steps of one table that add a set line to an item of the base.
function fixedLines(base, table) {
  const id = table + '|' + base;
  if (ESS.has(id)) return ESS.get(id);
  const list = pool(base);
  const out = [];
  for (const e of data()[table]) {
    const rows = (e.b || {})[base];
    if (!rows) continue;
    const adds = [];
    for (const [ref, lvl, at] of rows) {
      const mod = list.find((m) => m.ref === ref);
      if (!mod) continue;
      // The tier of the essence: the tier the table names, the tier with that modifier level, or the best tier at or under it.
      let t = at >= 0 ? at : mod.tiers.findIndex((x) => x.lvl === lvl);
      if (t < 0) { t = 0; mod.tiers.forEach((x, i) => { if (x.lvl <= lvl) t = i; }); }
      adds.push({ mod, t, lvl });
    }
    if (adds.length) out.push({ name: e.n, corrupt: !!e.c, adds });
  }
  ESS.set(id, out);
  return out;
}
const catalysts = (jewel) => data().catalysts.map(([n, tags]) => [(jewel ? 'Refined ' : '') + n + ' Catalyst', tags]);

// Base items of a base, highest drop level first: [{ name, drop, props, implicits }].
function baseItems(base) {
  const out = [];
  for (const [name, row] of Object.entries(data().items)) if (row[0] === base) out.push({ name, drop: row[1], props: row[2] || {}, implicits: row[3] || [] });
  return out.sort((a, b) => b.drop - a.drop || a.name.localeCompare(b.name));
}

module.exports = { data, odds, norm, baseOf, classBase, defenceKey, itemNamed, pool, extra, extraKeys, byRef, weightSource, weightOf, liftOf, matchMod, tierByValue, essences, emotions, catalysts, baseItems, CLASS_LIST, ARMOUR, ONE, DEFENCE };
