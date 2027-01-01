'use strict';
// Price check for one copied item (the game's Ctrl+C text, which carries modifier tiers).
//   plan(text)          reads the item, picks the modifiers a buyer pays for and builds a trade search.
//   appraise(plan, o)   measures the item's market on the official trade site and returns the verdict.
//   firstFigure(plan, store, rates, o)   the estimate before any search (src/firstEstimate.js, tablets here).
//   stackFigure(text, table, rates)      the table price of a stackable item: currency, omens, runes, gems.
// Waystones, Trial Coins, relics, wombgifts, charms, flasks, gems and unidentified gear: src/otherPrice.js makes their plan (p.other).
// Nothing here touches the game. A search holds item filters only. An ask is an unsold offer.
const fs = require('fs');
const itemValue = require('./itemValue');
const sellPrice = require('./sellPrice');
const path = require('path');

const TRADE = 'https://www.pathofexile.com';
const EDITION = require('./edition'), UA = EDITION.isPublic ? EDITION.agent : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) price-check-tool';
const MAX_STATS = 6;      // stat filters in one search: every valued line of a full item
const TOP_ILVL = 82;      // item level at which every modifier tier can roll
const BASE_ILVL = 75;     // a Normal item is searched as a crafting base from this item level
const METHOD = 4;         // version of the valuation method, stored with every measured check. 4: the figure is the day price
const SHOWN = 10;         // listings read per search

let STATS = null;
function stats() {
  if (STATS) return STATS;
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'trade-stats.json'), 'utf8'));
  STATS = { explicit: j.explicit || {}, implicit: j.implicit || {}, allocates: j.allocates || {}, asOf: j.asOf, kinds: {} };
  for (const k of ['fractured', 'desecrated', 'crafted']) STATS.kinds[k] = new Set(j[k] || []);
  return STATS;
}
// Texts with a second stat number, and stats that are chosen from a list: data/trade-stats-extra.json, made by
// scripts/build-trade-stats-extra.js. Without the file each text has its one number of trade-stats.json.
let EXTRA = null;
function extra() {
  if (EXTRA) return EXTRA;
  let j = {};
  try { j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'trade-stats-extra.json'), 'utf8')); } catch (_) { /* no such file */ }
  EXTRA = { same: j.same || {}, local: j.local || {}, options: j.options || {} };
  return EXTRA;
}

// item class -> [group, trade category]
const CLASSES = {
  'Two Hand Swords': ['weapon', 'weapon.twosword'], 'One Hand Swords': ['weapon', 'weapon.onesword'],
  'Two Hand Maces': ['weapon', 'weapon.twomace'], 'One Hand Maces': ['weapon', 'weapon.onemace'],
  'Two Hand Axes': ['weapon', 'weapon.twoaxe'], 'One Hand Axes': ['weapon', 'weapon.oneaxe'],
  Spears: ['weapon', 'weapon.spear'], Bows: ['weapon', 'weapon.bow'], Crossbows: ['weapon', 'weapon.crossbow'],
  Quarterstaves: ['weapon', 'weapon.warstaff'], Flails: ['weapon', 'weapon.flail'], Daggers: ['weapon', 'weapon.dagger'],
  Claws: ['weapon', 'weapon.claw'], Talismans: ['weapon', 'weapon.talisman'], Traps: ['weapon', 'weapon.trap'],
  Wands: ['caster', 'weapon.wand'], Staves: ['caster', 'weapon.staff'], Sceptres: ['caster', 'weapon.sceptre'],
  Shields: ['offhand', 'armour.shield'], 'Tower Shields': ['offhand', 'armour.towershield'], 'Crest Shields': ['offhand', 'armour.crestshield'],
  Targes: ['offhand', 'armour.targe'], Bucklers: ['offhand', 'armour.buckler'], Foci: ['offhand', 'armour.focus'],
  Quivers: ['quiver', 'armour.quiver'],
  Helmets: ['armour', 'armour.helmet'], 'Body Armours': ['armour', 'armour.chest'], Gloves: ['armour', 'armour.gloves'], Boots: ['armour', 'armour.boots'],
  Amulets: ['jewellery', 'accessory.amulet'], Rings: ['jewellery', 'accessory.ring'], Belts: ['jewellery', 'accessory.belt'],
  Jewels: ['jewel', 'jewel']
};
const LOCAL_GROUPS = new Set(['weapon', 'caster', 'offhand', 'armour']);
// Exceptional items. The game writes "Exceptional" before the base type of an item with more rune sockets than its
// item class has otherwise, or with quality over 20%. The trade site lists the base type without the word.
// Socket counts per class: the Exceptional Items rules of NeverSink's filter (three sockets on SOCKETS_2 classes,
// two on SOCKETS_1 classes). Read 2026-12-25: Normal Cinquedea of item level 81 or more, 3961 listings from 3 Ex;
// the same with two sockets, 658 listings from 4 Chaos, most at 5 to 6 Chaos.
const EXCEPTIONAL = /^Exceptional /;
const QUALITY_CAP = 20;
const SOCKETS_2 = new Set(['Body Armours', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords', 'Two Hand Axes']);
const SOCKETS_1 = new Set(['Boots', 'Bucklers', 'Crest Shields', 'Daggers', 'Foci', 'Gloves', 'Helmets', 'One Hand Maces', 'One Hand Swords', 'One Hand Axes', 'Sceptres', 'Spears', 'Targes', 'Tower Shields', 'Shields', 'Wands', 'Claws', 'Flails']);
const socketCap = (cls) => (SOCKETS_2.has(cls) ? 2 : SOCKETS_1.has(cls) ? 1 : 0);
// The groups a figure can come from besides the full group, nearest first.
const NEAR_KIND = /^(anysockets|anydef|defs|dps|relaxed|anylevel|anybase|lower|type|near)$/;

// Same normal form as scripts/fetch-trade-stats.js.
function norm(text) {
  return String(text || '').toLowerCase().replace(/\+#/g, '#').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n');
}

// A roll range can carry signs on both ends: "+33(-40-+40)%", "1(25--25)%".
const NUM = /([+-]?\d+(?:\.\d+)?)(?:\(([+-]?\d+(?:\.\d+)?)-([+-]?\d+(?:\.\d+)?)\))?/g;
const MARK = / \((rune|implicit|enchant|fractured|desecrated|crafted|mutated)\)$/;

// The note at the end of a line that no catalyst raises. A listing shows the line without it.
const UNSCALABLE = /\s+\u2014\s+unscalable value$/i;
const HINT = /\(\.\.\.\)$/; // the game's mark for a line with a further description

// One modifier line -> its text without roll ranges, a template with # for numbers, the rolled values and the tier ranges.
function readLine(line) {
  const mark = (MARK.exec(line) || [])[1] || '';
  const whole = line.replace(MARK, '');
  const unscalable = UNSCALABLE.test(whole);
  const body = whole.replace(UNSCALABLE, '').replace(HINT, '');
  const values = [];
  const ranges = [];
  const ranged = [];
  const tplAll = body.replace(NUM, (m, v, a, b) => { values.push(+v); ranges.push(a === undefined ? null : [+a, +b]); return (m[0] === '+' ? '+' : '') + '#'; });
  // Second form: only numbers that carry a roll range become #. Fixed numbers stay ("per 10 Dexterity").
  const tplRanged = body.replace(NUM, (m, v, a) => { if (a === undefined) return m; ranged.push(+v); return (m[0] === '+' ? '+' : '') + '#'; });
  const text = body.replace(NUM, (m, v) => v);
  return { text, mark, tpl: norm(tplAll), tplRanged: norm(tplRanged), values, ranges, ranged, unscalable };
}

// The bonus of a catalyst at the end of a header: "Attack \u2014 34% Increased".
const BOOST = /(?:^|\s*\u2014\s*)(\d+)% Increased$/;
const HEADER = /^\{ (.+?)(?: "([^"]*)")?(?: \(Tier: (\d+)\))?(?: \u2014 ([^}]*?))? \}$/;
function headerKind(label) {
  const l = label.toLowerCase();
  if (/corruption/.test(l)) return 'corruption';
  if (/implicit/.test(l)) return 'implicit';
  if (/unique/.test(l)) return 'unique';
  if (/fractured/.test(l)) return 'fractured';
  if (/desecrated/.test(l)) return 'desecrated';
  if (/crafted/.test(l)) return 'crafted';
  if (/enchant|enhancement/.test(l)) return 'enchant';
  return 'explicit';
}

// Lines that hold one figure of the item: [pattern, what it sets].
const FIELDS = [
  [/^Item Level: (\d+)/, (it, v) => { it.ilvl = Number(v); }],
  [/^(?:Twice )?Corrupted$/, (it) => { it.corrupted = true; }],
  [/^(?:Sanctified|Mirrored|Unmodifiable)$/, (it) => { it.sealed = true; }],
  [/^Note: (.+)$/, (it, v) => { it.note = v; }],
  [/^Quality: \+?(\d+)%/, (it, v) => { it.quality = Number(v); }],
  // Jewellery quality names the modifier type a catalyst raised: "Quality (Life Modifiers): +20%".
  [/^Quality \(([^)]+)\): \+?(\d+)%/, (it, type, v) => { it.quality = Number(v); it.catalyst = type.replace(/ Modifiers?$/i, ''); }],
  [/^Sockets: (.+)$/, (it, v) => { it.sockets = v.split('S').length - 1; }],
  [/^(Armour|Evasion Rating|Energy Shield|Runic Ward|Spirit): (\d+)/, (it, name, v) => { it.props[name] = Number(v); }],
  [/^Block chance: (\d+)%/, (it, v) => { it.props.Block = Number(v); }],
  [/^Attacks per Second: ([\d.]+)/, (it, v) => { it.props.aps = Number(v); }],
  [/^Critical Hit Chance: ([\d.]+)%/, (it, v) => { it.props.crit = Number(v); }],
  [/^(Physical|Fire|Cold|Lightning|Chaos|Elemental) Damage: (.*)$/, (it, type, v) => {
    const kind = { Physical: 'p', Chaos: 'c' }[type] || 'e';
    for (const [, lo, hi] of v.matchAll(/(\d+)-(\d+)/g)) it.damage.push([Number(lo), Number(hi), kind]);
  }]
];
function readField(item, line) {
  for (const [pattern, set] of FIELDS) {
    const m = pattern.exec(line);
    if (m) { set(item, ...m.slice(1)); return true; }
  }
  return false;
}

function parse(text) {
  const raw = String(text || '').replace(/\r/g, '').trim();
  if (!/^Item Class: /m.test(raw) || !/^Rarity: /m.test(raw)) return null;
  const sections = raw.split(/\n-{4,}\n?/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean)).filter((s) => s.length);
  const item = {
    itemClass: '', rarity: '', name: '', base: '', ilvl: 0, quality: 0, corrupted: false, unidentified: false,
    advanced: /^\{ .*Modifier/m.test(raw), props: {}, damage: [], mods: [], note: ''
  };
  // The first part: the class, the rarity and one or two name lines.
  const LABEL = { itemClass: 'Item Class: ', rarity: 'Rarity: ' }, labels = Object.values(LABEL);
  for (const [key, label] of Object.entries(LABEL)) item[key] = (sections[0].find((l) => l.startsWith(label)) || label).slice(label.length);
  const names = sections[0].filter((l) => !labels.some((label) => l.startsWith(label)));
  item.name = names.length ? names[0] : '';
  item.base = (names[1] || item.name).replace(EXCEPTIONAL, '');
  // The game writes one name line on a Magic item. The craft planner's text (src/craftText.js) has the base on a second line.
  if (names.length > 1 && /^Magic/.test(item.rarity)) item.baseLine = true;
  const cls = CLASSES[item.itemClass];
  item.group = cls ? cls[0] : '';
  item.category = cls ? cls[1] : '';

  const table = stats();
  for (const part of sections.slice(1)) {
    let cur = null;
    for (const l of part) {
      const closed = cur ? null : /^Unidentified\b(?:.*?Tier:? (\d+))?/i.exec(l);
      if (closed) { item.unidentified = true; if (closed[1]) item.unidTier = Number(closed[1]); continue; }
      if (readField(item, l)) continue;
      if (/^(Requires|Requirements|Level|Str|Dex|Int|Sockets|Limited to|Reload Time|Stack Size|Charm Slots?):?/.test(l) && !/^\{/.test(l) && !MARK.test(l) && !cur) continue;
      if (l[0] === '{') {
        const h = HEADER.exec(l);
        cur = h ? { kind: headerKind(h[1]), desecrated: /desecrated/i.test(h[1]), mutated: /^vaal unique/i.test(h[1]), side: /prefix/i.test(h[1]) ? 'p' : /suffix/i.test(h[1]) ? 's' : '', name: h[2] || '', tier: h[3] ? +h[3] : 0, tags: (h[4] || '').replace(BOOST, ''), boost: +((BOOST.exec(h[4] || '') || [])[1] || 0), lines: [] } : null;
        if (cur) item.mods.push(cur);
        continue;
      }
      if (l[0] === '(') continue; // hint text under a modifier
      if (cur) { cur.lines.push(readLine(l)); continue; }
      // A line with no header: a rune or enchant line, or any modifier in the plain Ctrl+C text.
      const r = readLine(l);
      if (r.mark) item.mods.push({ kind: r.mark, name: '', tier: 0, tags: '', lines: [r] });
      else if (!item.advanced && (table.explicit[r.tpl] || table.explicit[r.tpl + ' (local)'])) item.mods.push({ kind: 'explicit', name: '', tier: 0, tags: '', lines: [r] });
    }
  }
  const cap = socketCap(item.itemClass);
  item.overSockets = cap && (item.sockets || 0) > cap ? item.sockets : 0;
  item.overQuality = !item.catalyst && item.quality > QUALITY_CAP ? item.quality : 0;
  if (item.damage.length && item.props.aps) {
    const per = (kind) => Math.round(item.damage.filter((d) => !kind || d[2] === kind).reduce((s, d) => s + (d[0] + d[1]) / 2, 0) * item.props.aps * 10) / 10;
    item.dps = per('');
    item.pdps = per('p');
    item.edps = per('e');
    // The trade site compares weapons at 20% quality unless the item is corrupted. Quality multiplies physical
    // damage. Checked on 12 listings, 2026-12-24: site physical DPS over shown physical DPS is 1.199 at 0% quality
    // and 1.000 at 20% quality or when corrupted. dpsQ and pdpsQ are this item's figures on the site's scale.
    const lift = item.corrupted || item.quality >= 20 ? 1 : 1.2 / (1 + item.quality / 100);
    item.pdpsQ = Math.round(item.pdps * lift * 10) / 10;
    item.dpsQ = Math.round((item.dps - item.pdps + item.pdpsQ) * 10) / 10;
    const own = [], rune = [];
    for (const mod of item.mods) for (const ln of mod.lines) if (ln.values.length) (mod.kind === 'rune' ? rune : own).push([ln.tpl, ln.values]);
    item.noRunes = dpsWithoutRunes({ dps: item.dpsQ, pdps: item.pdpsQ, aps: item.props.aps }, own, rune);
  }
  return item;
}

// One line of a modifier with the roll the item has. A catalyst raises every line of one modifier type. The game
// writes the roll without the bonus and names the bonus in the header. A listing shows the raised roll.
// Read 2026-12-28: "+3 to Level of all Melee Skills" under "34% Increased" is +4 on the listing of the same amulet.
// The raised roll is cut to the decimals of the roll: 3 x 1.34 = 4.02 gives 4, 139 x 1.2 = 166.8 gives 166.
// Numbers with a roll range are raised. In a line with no range the first number is raised.
function raised(mod, ln) {
  if (!(mod.boost > 0) || !ln.values.length || ln.unscalable) return ln;
  const up = (n, like) => { const k = Math.pow(10, (/\.(\d+)/.exec(String(like == null ? n : like)) || ['', ''])[1].length); return Math.trunc(n * (1 + mod.boost / 100) * k + Math.sign(n) * 1e-6) / k; };
  const some = ln.ranges.some(Boolean);
  const hit = (i) => (some ? !!ln.ranges[i] : i === 0);
  const values = ln.values.map((v, i) => (hit(i) ? up(v) : v));
  let i = -1;
  const text = ln.text.replace(NUM, (m) => { i++; return hit(i) ? (m[0] === '+' ? '+' : '') + values[i] : m; });
  return Object.assign({}, ln, { text, values, ranges: ln.ranges.map((g, k) => (g ? [up(g[0], ln.values[k]), up(g[1], ln.values[k])] : g)), ranged: values.filter((v, k) => ln.ranges[k]) });
}

// ---------- which modifiers count ----------
// weight 3: a buyer searches for it. weight 2: adds value at a high tier. weight 1: no value alone. weight 0: junk.
// Each rule: [pattern on the template, weight or { group: weight, any: weight }, extra]
const RULES = [
  [/^#% to (fire|cold|lightning) resistance$/, 2, { agg: 'ele' }],
  [/^#% to all elemental resistances$/, 3, { agg: 'ele', times: 3 }],
  [/^#% to chaos resistance$/, 2, { agg: 'chaos' }],
  // One line with two resistances counts in the total of each. Two elements on one line count twice in the elemental total.
  [/^#% to (fire|cold|lightning) and (fire|cold|lightning) resistances$/, 2, { agg: 'ele', times: 2 }],
  [/^#% to (fire|cold|lightning) and chaos resistances$/, 2, { pair: true }],
  [/^# to maximum life$/, { weapon: 1, caster: 1, any: 3 }, { agg: 'life', maxTier: 5 }],
  [/^#% increased movement speed$/, 3],
  [/^# to level of all .*(skills?|skill gems)$/, 3, { maxTier: 9 }],
  [/^# to spirit$/, 3, { maxTier: 6 }],
  [/^#% increased spirit$/, 3],
  [/^#% increased rarity of items found$/, 3],
  [/^#% increased attack speed$/, 3],
  [/^#% increased attack speed \(local\)$/, 3, { dps: true }],
  [/^#% increased physical damage$/, { weapon: 3, any: 1 }, { dps: true }],
  [/^adds # to # (physical|fire|cold|lightning|chaos) damage$/, { weapon: 3, any: 1 }, { dps: true }],
  [/^adds # to # (physical|fire|cold|lightning|chaos) damage to attacks$/, 2],
  [/^#% increased cast speed$/, 3],
  [/^#% (increased|more) spell damage$/, { caster: 3, offhand: 3, any: 2 }],
  // Jewellery: 2. Measured 2026-12-24 on rings: one such prefix at T2 alone lists from 1 Ex, three together from 10 Ex
  // (536 listings), three with 58% total elemental resistance from 30 Ex (194 listings).
  [/^#% increased (fire|cold|lightning|chaos|elemental|spell physical) damage$/, { caster: 3, offhand: 2, jewellery: 2, any: 1 }],
  [/^gain #% of damage as extra (fire|cold|lightning|chaos|physical) damage$/, 3],
  [/^#% increased critical hit chance( for spells| for attacks)?$/, 2],
  [/^#% increased critical (spell )?damage bonus( for attack damage)?$/, 2],
  [/^#% to critical hit chance( \(local\))?$/, 2],
  [/^#% to critical damage bonus$/, 2],
  [/^damage penetrates #% (fire|cold|lightning) resistance$/, 2],
  [/^# to maximum energy shield( \(local\))?$/, 2],
  [/^#% increased (maximum )?energy shield( \(local\))?$/, 2],
  [/^#% increased (armour|evasion rating|armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)( \(local\))?$/, { armour: 2, offhand: 2, any: 1 }],
  [/^# to (armour|evasion rating)( \(local\))?$/, { armour: 2, offhand: 2, any: 1 }],
  [/^#% of armour also applies to elemental damage$/, { armour: 2, any: 1 }],
  [/^#% (increased|to) block chance( \(local\))?$/, { offhand: 2, any: 1 }],
  // Weapons: 1. A fit on three groups of weapon listings of 2026-12-24 found no effect of an attribute on the ask.
  [/^# to (strength|dexterity|intelligence)$/, { weapon: 1, any: 2 }],
  [/^# to all attributes$/, 2],
  [/^# to maximum mana$/, { jewellery: 2, caster: 2, offhand: 2, any: 1 }],
  [/^#% increased mana regeneration rate$/, { caster: 2, any: 1 }],
  [/^bow attacks fire # additional arrows?$/, 3],
  [/^bow attacks have #% surpassing chance to fire an additional projectile$/, 3],
  // Quivers: 3. Measured 2026-12-26 at item level 82 or more: +1 Projectile Skills with open slots, 1283 listings
  // from 1 Ex. The same with Bow Skills damage of 41% or more, 4714 listings from 1 Chaos. The same with attack
  // speed of 11% or more, 702 listings asking 3, 4, 5, 5, 5 Divine.
  [/^#% increased damage with bow skills$/, { quiver: 3, any: 1 }],
  [/^#% increased projectile speed$/, { quiver: 2, any: 1 }],
  [/^#% increased skill speed$/, 2],
  [/^minions (deal|have) #% increased (damage|maximum life)$/, { caster: 2, any: 1 }],
  [/^allies in your presence deal #% increased damage$/, { caster: 2, any: 1 }],
  // Radiance builds (Radiant Grief Ritualist) scale with Light Radius and wear it on rings and amulets.
  [/^#% increased light radius$/, { jewellery: 2, any: 0 }],
  // Thorns Ritualist: belt, shield and body armour.
  [/thorns/, { jewellery: 2, offhand: 2, armour: 2, jewel: 2, any: 0 }],
  [/attribute requirements/, 0]
];
// The comparison table (src/itemValue.js) rates the same lines from 0 to 10. A line it rates 5 or more is searched
// like a weight 3 line, 2.5 or more like a weight 2 line, so a line that carries the price in the comparison is
// never left out of the search. Jewel lines are searched from weight 2: each jewel line serves one build.
// Checked 2026-12-24 on 221 logged checks: 125 left a tier 1 or 2 line out, and 85 of the 93 checks that searched a
// group of 10000 or more listings came out at 1 Ex.
// The line of a Time-Lost jewel is rated by the line that its passives grant.
function weigh(text, group) {
  const tpl = group === 'jewel' ? text.replace(itemValue.RADIUS, '') : text;
  let out = null;
  for (const [re, w, extra] of RULES) {
    if (!re.test(tpl)) continue;
    const weight = typeof w === 'number' ? w : (group in w ? w[group] : w.any);
    out = Object.assign({ weight }, extra || {});
    break;
  }
  if (!out) out = { weight: 1 };
  if (out.weight > 0) {
    const v = itemValue.valueRule(tpl.replace(/ \(local\)$/, ''), group);
    if (v.key !== 'other' && v.w != null) out.weight = Math.max(out.weight, v.w >= 5 ? 3 : v.w >= 2.5 ? 2 : 0);
    if (group === 'jewel' && out.weight < 2) out.weight = 2;
  }
  return out;
}
// A modifier is searched when its tier is at least this good. No tier in the text: weight 3 only.
function tierOk(weight, tier, maxTier) {
  if (weight <= 1) return false;
  if (!tier) return weight >= 3;
  if (maxTier) return tier <= maxTier;
  return weight >= 3 ? tier <= 4 : tier <= 3;
}

// Attack speed and accuracy have a local stat on weapons only. On gloves, helmets and shields the line is the global
// stat. Source: the modifier list of the game (data/repoe), and accuracy on six helmet listings.
const LOCAL_WEAPON = /^(#% increased attack speed|# to accuracy rating)$/;
// Texts with several numbers where the item text does not tell which one it is. A search asks for any of them. "#% more Spell
// Damage" has one number for staves, one for wands and one for foci.
const ANY_NUMBER = /^#% more spell damage$|^map contains an additional |^delirium fog in /;
const others = (form, number) => (ANY_NUMBER.test(form) ? (extra().same[form] || []).filter((n) => n !== number) : []);
// The same line in the other direction: "#% reduced ..." for "#% increased ...", "slower" for "faster".
const TURN = [[/\breduced\b/, 'increased'], [/\bincreased\b/, 'reduced'], [/\bslower\b/, 'faster'], [/\bfaster\b/, 'slower'], [/\bless\b/, 'more'], [/\bmore\b/, 'less']];
function turned(form) { for (const [re, word] of TURN) if (re.test(form)) return form.replace(re, word); return ''; }
// A text without the count of things and in the singular: "map contains # additional strongboxes" and "map contains an additional
// strongbox" are the same here. The site has a line in one of the two forms.
function loose(form) {
  const one = (w) => (/ies$/.test(w) ? w.slice(0, -3) + 'y' : /(x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : /[^s]s$/.test(w) ? w.slice(0, -1) : w);
  return form.replace(/\n/g, ' \n ').split(/ +/).filter((w) => !/^(#|1|an?|the)$/.test(w)).map((w) => one(w.replace(/^#/, '')) || w).join(' ');
}
let LOOSE = null;
// Every stat number of the texts that are the same in that form: { form, numbers }, or null.
function looseStat(form) {
  if (!LOOSE) {
    LOOSE = new Map();
    const ex = stats().explicit;
    for (const f of Object.keys(ex)) {
      if (/ \((local|jewel)\)$/.test(f)) continue;
      const key = loose(f);
      const e = LOOSE.get(key) || { form: f, numbers: [] };
      for (const n of [ex[f]].concat(extra().same[f] || [])) if (!e.numbers.includes(n)) e.numbers.push(n);
      LOOSE.set(key, e);
    }
  }
  return LOOSE.get(loose(form)) || null;
}
// The stat number of a line on the trade site, or null. forms are tried in this order: the text as it is, a stat that is chosen
// from a list, one or several of a thing, the other direction.
//   number   the number, "<number>|<option>" for a stat of a list
//   form     the text of the stat   neg   the site lists the line in the other direction: its value is negative there
//   option   a stat of a list       alts  further numbers with the same text
// The same modifier in the words of the trade site, where the game data has other words.
const SITE_WORDS = { 'always poison on hit with attacks': '#% chance to poison on hit with attacks', '#% chance to daze on hit': 'dazes on hit', 'ambushing hits inflict corrupted blood equal to #% of damage': 'ambushing hits are corrupting' };
// Lines that are searched as present, without their number: the roll is negative or the same on every item.
const PRESENT = /^(enemies in your storms have -?#%|inflict haunted for # seconds? on blinding)/;
function statNumber(tpl, tplRanged, item, kind) {
  const table = stats();
  const maps = kind === 'implicit' ? [table.implicit, table.explicit] : [table.explicit];
  const local = (f) => LOCAL_GROUPS.has(item.group) && (!LOCAL_WEAPON.test(f) || item.group === 'weapon' || item.group === 'caster');
  const forms = [];
  // A jewel line has its own stat number, with "(jewel)" at the end of its name.
  for (const f of [tpl, tplRanged]) { if (item.group === 'jewel') forms.push(f + ' (jewel)'); if (local(f)) forms.push(f + ' (local)'); forms.push(f); }
  if (SITE_WORDS[tpl]) forms.push(SITE_WORDS[tpl]);
  if (item.group === 'weapon' && kind !== 'implicit' && extra().local[tpl]) return { number: extra().local[tpl], form: tpl, fromImplicit: false, alts: [] };
  // The site writes one line with "(Global)" at its end: "# Charm Slot (Global)".
  const look = (list) => {
    for (const map of maps) for (const f of list) if (map[f + ' (global)'] && !map[f]) return { number: map[f + ' (global)'], form: f, fromImplicit: map === table.implicit, alts: [] };
    for (const map of maps) for (const f of list) if (map[f]) return { number: map[f], form: f, fromImplicit: map === table.implicit, alts: map === table.explicit ? others(f, map[f]) : [] };
    return null;
  };
  const hit = look(forms);
  if (hit) return hit;
  for (const f of [tpl, tplRanged]) if (extra().options[f]) { const [number, ...alts] = [].concat(extra().options[f]); return { number, form: f, fromImplicit: false, option: true, alts }; }
  const passive = /^allocates (.+)$/.exec(tpl);
  if (passive && table.allocates[passive[1]]) return { number: '2954116742|' + table.allocates[passive[1]], form: tpl, fromImplicit: false, option: true, alts: [] };
  for (const f of kind === 'implicit' ? [] : [tpl, tplRanged]) { const near = looseStat(f); if (near && near.numbers.length === 1) return { number: near.numbers[0], form: near.form, fromImplicit: false, alts: [] }; }
  const back = look(forms.map(turned).filter(Boolean));
  return back ? Object.assign(back, { neg: true }) : null;
}

function lower(range) { return range ? Math.min(range[0], range[1]) : null; }
function avg(a) { return a.reduce((s, v) => s + v, 0) / (a.length || 1); }
function cleanNum(n) { return Math.round(n * 10) / 10; }
// The least value a search asks for: 90% of the roll, or the bottom of its tier when that is higher. The roll is the
// limit, so the search finds the item itself.
function least(value, floor) {
  const raw = Math.min(value, Math.max(floor == null ? 0 : floor, value * 0.9));
  const min = Math.ceil(raw - 1e-9);
  return min <= value ? Math.max(1, min) : Math.max(0.1, Math.floor(raw * 10 + 1e-9) / 10);
}

// ---------- DPS without runes ----------
// The DPS of the trade site has the bonus of the runes in the item. Read 2026-12-28 on 269 weapon listings with a rune that adds
// physical damage: the site's DPS is 1.13 times the DPS without runes at the median, 1.06 to 1.18 for the middle 80%. 46 of 315
// listings with rune sockets have no such rune. The item and every listing are compared at their DPS without runes. A socket
// counts on its own (SOCKET in src/itemValue.js).
const RUNE_PHYS = /^#% increased physical damage( \(local\))?$/;
const RUNE_FAST = /^#% increased attack speed( \(local\))?$/;
const RUNE_ADDS = /^adds # to # (fire|cold|lightning|chaos) damage( \(local\))?$/;
// w: { dps, pdps, aps } at 20% quality. own, rune: [[template, values], ...] of the item's lines and of its runes.
// Returns { dps, pdps, rest }. rest: the elemental and chaos part.
function dpsWithoutRunes(w, own, rune) {
  const sum = (list, re) => list.reduce((s, [tpl, v]) => s + (re.test(tpl) ? v[0] : 0), 0);
  const step = (re) => { const a = sum(own, re), b = sum(rune, re); return (1 + a / 100) / (1 + (a + b) / 100); };
  const speed = step(RUNE_FAST);
  const flat = rune.reduce((s, [tpl, v]) => s + (RUNE_ADDS.test(tpl) && v.length > 1 ? (v[0] + v[1]) / 2 : 0), 0);
  const pdps = w.pdps * step(RUNE_PHYS) * speed;
  const rest = Math.max(0, w.dps - w.pdps - flat * w.aps) * speed;
  const one = (n) => Math.round(n * 10) / 10;
  return { dps: one(pdps + rest), pdps: one(pdps), rest: one(rest) };
}

// ---------- defence totals ----------
// The trade site filters armour by the total Armour, Evasion and Energy Shield of an item at 20% quality. Read on 27 values
// of listings at 0% quality: the site's value is 1.200 times the shown one, and 1.000 times at 20% quality or corrupted.
// The site's total has the bonus of runes in it. Here it is taken out, so items are compared without their runes.
const DEFENCE = [['ar', 'Armour', /^#% increased (armour|armour and evasion|armour and energy shield|armour, evasion and energy shield)$/],
  ['ev', 'Evasion Rating', /^#% increased (evasion rating|armour and evasion|evasion and energy shield|armour, evasion and energy shield)$/],
  ['es', 'Energy Shield', /^#% increased ((maximum )?energy shield|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)$/]];
const DEFENCE_LINE = /^(#% increased ((maximum )?energy shield|armour|evasion rating|armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)|# to (armour|evasion rating|maximum energy shield))( \(local\))?$/;
const DEFENCE_SHARE = 0.85; // share of the total that a search asks for. A choice, it waits for a live test
// totals: { ar, ev, es } at 20% quality. own, rune: [[template, value], ...] of the item's lines and of its runes.
function withoutRunes(totals, own, rune) {
  const out = {};
  for (const [key, , re] of DEFENCE) {
    if (!(totals[key] > 0)) continue;
    const sum = (list) => list.reduce((s, [tpl, v]) => s + (re.test(tpl) ? v : 0), 0);
    const a = sum(own), b = sum(rune);
    out[key] = Math.round(totals[key] * (1 + a / 100) / (1 + (a + b) / 100));
  }
  return Object.keys(out).length ? out : null;
}
function defences(item) {
  const lift = item.corrupted || item.quality >= 20 ? 1 : 1.2 / (1 + item.quality / 100);
  const totals = {};
  for (const [key, prop] of DEFENCE) if (item.props[prop] > 0) totals[key] = item.props[prop] * lift;
  const own = [], rune = [];
  for (const mod of item.mods) for (const ln of mod.lines) if (ln.values.length) (mod.kind === 'rune' ? rune : own).push([ln.tpl, ln.values[0]]);
  return withoutRunes(totals, own, rune);
}
const defenceName = { ar: 'Armour', ev: 'Evasion', es: 'Energy Shield' };
const defenceText = (d) => Object.keys(d || {}).map((k) => defenceName[k] + ' ' + d[k] + ' or more').join(', ');

// ---------- slots and base types ----------
// Open prefix and suffix slots of a Rare item, from the advanced item text. A Rare item holds 3 prefixes and 3
// suffixes, a Rare jewel 2 and 2. A line such as "-1 Prefix Modifier allowed" changes a limit. Returns null for
// other rarities, for items that take no craft (corrupted, sanctified, mirrored), and for item text without modifier headers.
const SLOT_LINE = /^([+-]\d+) (Prefix|Suffix) Modifiers? allowed$/i;
function openSlots(item) {
  if (!item.advanced || !/^Rare/.test(item.rarity) || item.corrupted || item.sealed) return null;
  const cap = item.group === 'jewel' ? 2 : 3;
  const n = { p: cap, s: cap };
  for (const mod of item.mods) {
    for (const ln of mod.lines) { const m = SLOT_LINE.exec(ln.text); if (m) n[m[2][0].toLowerCase()] += +m[1]; }
    if (NOT_EXPLICIT.has(mod.kind)) continue;
    if (mod.side === 'p' || mod.side === 's') n[mod.side]--;
  }
  return { p: Math.max(0, n.p), s: Math.max(0, n.s) };
}

// Base type of a Magic item: its name without the names of its prefix and suffix modifiers. Needs the advanced
// item text, which names each modifier. Returns '' when a name does not fit. An item with no modifier has its base as its name.
const noMods = (item) => !item.mods.some((m) => !NOT_EXPLICIT.has(m.kind)) && !item.unidentified;
function magicBaseType(item) {
  if (item.baseLine) return item.base;
  let name = (item.name || '').replace(EXCEPTIONAL, '');
  const whole = name;
  if (noMods(item)) return whole.trim();
  for (const mod of item.mods) {
    if (NOT_EXPLICIT.has(mod.kind) || !mod.name) continue;
    if (mod.side === 'p' && name.startsWith(mod.name + ' ')) name = name.slice(mod.name.length + 1);
    else if (mod.side === 's' && name.endsWith(' ' + mod.name)) name = name.slice(0, -mod.name.length - 1);
    else if (mod.side) return '';
  }
  return name === whole ? '' : name.trim().replace(EXCEPTIONAL, '');
}

const PREMIUM_IMPLICIT = /rarity of items found|to spirit/i;   // Gold Ring, Gold Amulet, Solar Amulet

// ---------- tablets ----------
// A tablet is searched by its type (the base type), its modifiers and its uses remaining. The trade category, the
// filter for uses remaining and the stat number of the gold line are the ones in the data files of Exiled Exchange 2
// (read 2026-12-26).
const TABLET_CLASS = 'Tablet';
const TABLET_CATEGORY = 'map.tablet';
const USES_STAT = 'pseudo.pseudo_number_of_uses_remaining';
// Lines whose text on a tablet differs from the text in the trade site's stat list.
const TABLET_STATS = { '#% increased gold found in map': '1276056105' };
function tabletType(item) {
  const m = /([A-Z][A-Za-z']+ Tablet)\b/.exec((/^Magic/.test(item.rarity) && !item.baseLine ? item.name : item.base) || '');
  return m ? m[1] : item.base || '';
}
// The stat number of one tablet line. forms: the line with # for every number, then with # for rolled numbers only.
// alts: further numbers of the same text, a search asks for any of them. The list has "Map contains an additional Strongbox" and
// "Map contains # additional Strongboxes" as two entries, one of them for maps with a powerful boss.
// neg: the site has the line in the other direction ("costs #% increased Tribute").
function tabletStat(forms) {
  const ex = stats().explicit;
  const one = (f) => { const any = looseStat(f); const n = ex[f] || TABLET_STATS[f] || (any && any.numbers[0]) || ''; return n ? { number: n, alts: any && any.numbers.includes(n) ? any.numbers.filter((x) => x !== n) : [] } : null; };
  for (let i = 0; i < forms.length; i++) { const hit = one(forms[i]); if (hit) return Object.assign(hit, { ranged: i === 1 && forms[1] !== forms[0], neg: false }); }
  for (const f of forms) { const back = turned(f); const hit = back && one(back); if (hit) return Object.assign(hit, { ranged: false, neg: true }); }
  return null;
}
// Lines that carry the price of a tablet, by stat number. Two numbers: both lines together carry it. Asks read by the Craft
// window from 2026-12-26 to 28, in Exalted Orbs, against any tablet of the type (10 uses):
//   Favour rerolls 2429 to 2712, Omen chance 254 to 310, any Ritual Tablet 71 to 114
//   Abyssal Depths 358 to 537, number of Rare Monsters with Monster Rarity 154 to 268, any Abyss Tablet 85 to 123
//   Hiveblood or Wombgifts 46, any Breach Tablet 15 to 31. Waystones with Monster Effectiveness 46 to 108, any Irradiated 31
const TABLET_LEAD = [['120737942'], ['4219853180'], ['2722831300'], ['3793155082', '4142653832'], ['2778285247'], ['472809816'], ['2777224821', '2065500219', 'Irradiated Tablet']];
function tabletPlan(item, head, text) {
  const rarity = /^Unique/.test(item.rarity) ? 'unique' : /^Rare/.test(item.rarity) ? 'rare' : /^Magic/.test(item.rarity) ? 'magic' : 'normal';
  const tablet = { type: tabletType(item), rarity, uses: +((/^(\d+) uses? remaining/im.exec(String(text || '').replace(/\r/g, '')) || [])[1] || 0) };
  if (item.unidentified) return { ok: false, unidentified: true, item: head, reason: 'The item is unidentified.', tablet };
  const fixed = tablet.uses ? [{ id: USES_STAT, min: tablet.uses }] : [];
  if (rarity === 'unique') return { ok: true, item: head, unique: true, picks: [], extra: [], rest: [], dps: null, dpsMin: 0, category: TABLET_CATEGORY, group: 'tablet', feats: [], props: {}, exc: null, fixed, tablet };
  const picks = [];
  const rest = [];
  const blind = [];
  const kinds = stats().kinds;
  const found = item.mods.filter((m) => !NOT_EXPLICIT.has(m.kind)).map((m) => m.lines.map((ln) => tabletStat([ln.tpl, ln.tplRanged])));
  const numbers = new Set([].concat(...found).filter(Boolean).map((h) => h.number));
  const leads = new Set([].concat(...TABLET_LEAD.map(([a, b, type]) => (numbers.has(a) && (!b || numbers.has(b)) && (!type || type === tablet.type) ? [a, b] : []))));
  for (const mod of item.mods) {
    if (NOT_EXPLICIT.has(mod.kind)) continue;
    for (const ln of mod.lines) {
      const label = ln.text;
      const hit = tabletStat([ln.tpl, ln.tplRanged]);
      if (!hit) { rest.push({ label, why: 'not on the trade site' }); blind.push(label); continue; }
      const vals = hit.ranged ? ln.ranged : ln.values;
      const ranges = ln.ranges.filter(Boolean);
      const value = vals.length ? avg(vals) : 0;
      const tierMin = ranges.length && ranges.length === vals.length ? avg(ranges.map(lower)) : null;
      // Weight 3 for a line that carries the price: a wider group keeps it. Every other line has weight 2.
      const pick = { id: 'explicit.stat_' + hit.number, weight: leads.has(hit.number) ? 3 : 2, tier: mod.tier || 9, label, text: label };
      // A line with no number is searched as present, and so is a line that the site has in the other direction.
      if (value > 0 && !hit.neg) Object.assign(pick, { min: least(value, tierMin), value, floor: tierMin });
      else Object.assign(pick, { flag: true, min: 1 });
      if (hit.alts.length) pick.alts = hit.alts.map((n) => 'explicit.stat_' + n);
      else if (kinds[mod.kind] && kinds[mod.kind].has(hit.number)) pick.alt = mod.kind + '.stat_' + hit.number;
      picks.push(pick);
    }
  }
  picks.sort((a, b) => b.weight - a.weight);
  const used = picks.slice(0, MAX_STATS);
  // With no searched line the search is the type and the rarity.
  return {
    ok: true, item: head, unique: false, picks: used, extra: picks.slice(MAX_STATS), rest, dps: null, dpsMin: 0, category: TABLET_CATEGORY, group: 'tablet', value: null, ownLines: ownLines(item), feats: [], props: {},
    baseType: tablet.type, rarityOpt: used.length ? '' : rarity, ilvlMin: 0, baseOnly: !used.length, exc: null, open: null, parsed: item,
    fixed, blind, tablet
  };
}
// The measured prices of tablets with one line, from the Craft window: [{ type, all, any, uses, name, ex, at }]. all: [[stat id,
// least value]] every one of them, any: one of them.
// targets: craftTargets.ALL. values: the table of capture/craft-values.json, { groups: { 'tablet-abyss:depths': [reading] } }.
function tabletValues(targets, values) {
  const out = [];
  for (const t of targets || []) {
    if (!t.tablet || !t.typeAll) continue;
    for (const g of t.ladder || []) {
      const lines = (g.stats || []).filter(([id]) => id !== USES_STAT);
      const any = (g.count && g.count.of) || [];
      const last = (((values && values.groups) || {})[t.id + ':' + g.key] || []).slice(-1)[0];
      const ex = last && (last.day || last.price);
      if (ex > 0 && (lines.length || any.length)) out.push({ type: t.typeAll, all: lines, any, uses: ((g.stats || []).find(([id]) => id === USES_STAT) || [])[1] || 0, name: g.label || g.name || '', ex, at: last.at || 0 });
    }
  }
  return out;
}
const TABLET_DAYS = 3; // days for which such a price counts
// The first figure of a tablet: the measured price of its dearest line (o.values, see tabletValues), or the poe.ninja price of its
// type and rarity. A unique tablet has a price under its own name.
// table: the stack price table, { asOf, items: { 'Abyss Tablet Rare': { value, listings } } }, values in Exalted Orbs. A row of
// fewer than 20 listings is not used. listings can be missing.
function tabletEstimate(p, table, rates, o) {
  const t = p && p.tablet;
  if (!t) return null;
  const now = (o && o.now) || Date.now();
  const has = ([id, min]) => (p.picks || []).concat(p.extra || []).some((k) => idsOf(k).includes(id) && (min == null || k.flag || k.value >= min));
  const line = ((o && o.values) || []).filter((v) => v.type === t.type && t.uses >= v.uses && now - v.at < TABLET_DAYS * 24 * 3600e3 && v.all.every(has) && (!v.any.length || v.any.some(has))).sort((a, b) => b.ex - a.ex)[0];
  if (line) return { ex: line.ex, text: 'about ' + sellPrice.wholeText(line.ex, rates), line: 'Asks of ' + new Date(line.at).toISOString().slice(0, 10) + ' for: ' + line.name + '. The other modifiers are not compared.' };
  if (!table || !table.items) return null;
  const word = t.rarity[0].toUpperCase() + t.rarity.slice(1);
  const name = t.rarity === 'unique' ? p.item.name : t.type + ' ' + word;
  const e = table.items[name];
  if (!e || !(e.value > 0) || (e.listings > 0 && e.listings < 20)) return null;
  if (t.rarity === 'unique') return { ex: e.value, text: 'about ' + sellPrice.wholeText(e.value, rates), line: 'poe.ninja price of ' + name + ', ' + (table.asOf || 'unknown date') + '. Uses are not compared.' };
  return { ex: e.value, text: 'about ' + sellPrice.wholeText(e.value, rates) + ' (type only)', line: 'poe.ninja price of a ' + word + ' ' + t.type + ', ' + (table.asOf || 'unknown date') + '. Modifiers and uses are not compared.' };
}

// ---------- unidentified items ----------
// The card of an unidentified item: { kind: 'none', head, lines, url }. No search runs. A unique: the uniques of its base type
// with their prices in the price table, dearest first. A base named "Runemastered ..." has rows of its own there. One unique of the
// base in the table: its price is the figure, kind 'est'.
// store: { uniques: { '<name>': [{ base, ex, corrupted, listings }] }, uniquesAsOf }.
function unidentifiedCard(p, store, rates) {
  if (!p || !p.unidentified) return null;
  const it = p.item || {};
  const lines = [];
  if (/^Unique/.test(it.rarity || '')) {
    const rows = [];
    for (const [name, list] of Object.entries((store && store.uniques) || {})) {
      const fits = (list || []).filter((r) => r.base === it.name && r.ex > 0);
      const row = fits.find((r) => !!r.corrupted === !!it.corrupted) || fits[0];
      if (row) rows.push({ name, ex: row.ex });
    }
    rows.sort((a, b) => b.ex - a.ex);
    const day = String((store && store.uniquesAsOf) || '').slice(0, 10) || 'unknown date';
    if (rows.length === 1) return { kind: 'est', head: 'Estimated: about ' + require('./otherPrice').sum(rows[0].ex, rates), lines: ['poe.ninja price of ' + rows[0].name + ', ' + day + ', any roll. No other unique of this base is in the list.', 'Unidentified: no search.'], url: '' };
    const more = rows.length - 8;
    if (rows.length) lines.push('Uniques of this base: ' + rows.slice(0, 8).map((r) => r.name + ' ' + money(r.ex, rates)).join(', ') + (more > 0 ? ' and ' + more + ' more' : '') + '.', 'poe.ninja prices of ' + day + ' for any roll.');
  } else if (p.other && p.reason) lines.push(p.reason);
  lines.push('No price check. Identify the item and check it again.');
  return { kind: 'none', head: 'Unidentified ' + (/^Unique/.test(it.rarity || '') ? 'unique' : 'item') + (it.unidTier ? ', tier ' + it.unidTier : ''), lines, url: '' };
}

// ---------- items with a table price ----------
// Currency, omens, runes, soul cores, essences, support gems, keys and other items with one price for every copy.
// table: the stack price table, { asOf, items: { '<name>': { value } } }, values in Exalted Orbs.
// stackEntry(text, table) -> { name, each, n, asOf, category }, or null for gear, tablets and items with no table price. n: the
// stack size. Uncut gems and fluxes stand in the table with their level: "Uncut Skill Gem (Level 19)".
function stackEntry(text, table) {
  const items = table && table.items;
  const raw = String(text || '').replace(/\r/g, '').trim();
  const cls = (/^Item Class: (.+)/.exec(raw) || [])[1];
  if (!items || !cls || CLASSES[cls] || cls === TABLET_CLASS) return null;
  const names = raw.split(/\n-{4,}/)[0].split('\n').filter((l) => !/^(Item Class|Rarity): /.test(l)).map((l) => l.trim()).filter(Boolean);
  const level = (/^(?:Gem )?Level: (\d+)/m.exec(raw) || [])[1];
  if (level) names.unshift(...names.map((n) => n + ' (Level ' + level + ')'));
  const name = names.find((n) => Object.prototype.hasOwnProperty.call(items, n) && items[n] && items[n].value > 0);
  if (!name) return null;
  const n = +String((/^Stack Size: ([\d,.]+)\//m.exec(raw) || [])[1] || '1').replace(/[,.]/g, '') || 1;
  return { name, each: items[name].value, n, asOf: table.asOf || '', category: items[name].category || '' };
}
// Whole amounts that a listing takes, within 10% of the price: "52 Chaos each", "4 for 1 Exalted", else "10 for 38 Exalted" or
// "10 for 56 Divine". The last two are the price of the head, "About 3.8 Ex each". { text, ex }: ex of one item.
function amountOf(each, rates) {
  const near = (v) => Math.abs(v / each - 1) <= 0.1;
  const one = each >= 1 ? sellPrice.listAs(each, rates, { bound: true }) : null;
  const lots = Math.round(1 / each);
  if (one && near(one.ex)) return { text: one.text + ' each', ex: one.ex };
  if (lots > 1 && near(1 / lots)) return { text: lots + ' for 1 Exalted', ex: 1 / lots };
  if (near(1)) return { text: '1 Exalted each', ex: 1 };
  const unit = rates && rates.divine > 0 && each >= rates.divine ? rates.divine : 1, name = unit > 1 ? ' Divine' : ' Exalted', tenths = Math.max(1, Math.round((each / unit) * 10));
  return { text: tenths % 10 ? '10 for ' + tenths + name : tenths / 10 + name + ' each', ex: tenths / 10 * unit };
}
// The card of such an item: { kind, head, lines, url, each, n } or null. The lists of EXCHANGE in src/currencyPrices.js are prices of the
// currency exchange in the game.
// The item text of src/exchangeRead.js ends with EXCHANGE_TEXT: the player stands in the exchange window, so the card has no list amount. It has
// the number of items that one Divine and one Chaos Orb buy.
const EXCHANGE_TEXT = /^Read in the currency exchange$/m;
function buysLine(e, rates) {
  const got = [['Divine', rates && rates.divine], ['Chaos', rates && rates.chaos], ['Exalted', 1]].filter(([, v]) => v > 0 && v / e.each >= 1.05).map(([name, v]) => '1 ' + name + ' buys about ' + (v / e.each >= 10 ? Math.round(v / e.each).toLocaleString('en-US') : Math.round(v / e.each * 10) / 10));
  return got.length ? [got.join('. ') + '.'] : [];
}
function stackFigure(text, table, rates) {
  const e = stackEntry(text, table);
  if (!e) return null;
  const traded = require('./currencyPrices').EXCHANGE.includes(e.category);
  if (EXCHANGE_TEXT.test(text)) return { kind: 'est', head: 'About ' + money(e.each, rates) + ' each', lines: buysLine(e, rates).concat('poe.ninja price of ' + (String(e.asOf).slice(0, 10) || 'unknown date') + (traded ? ', from the currency exchange in the game.' : ', from trade listings.')), url: '', each: e.each, n: 1 };
  const list = amountOf(e.each, rates), off = Math.abs(list.ex / e.each - 1) > 0.05 ? ' Its price is ' + money(e.each, rates) + ' each. The amount is rounded.' : '';
  const lines = ['List: ' + list.text + '.', 'poe.ninja price of ' + (String(e.asOf).slice(0, 10) || 'unknown date') + (traded ? ', from the currency exchange in the game. The item sells there.' : ', from trade listings.') + off];
  if (e.n > 1) lines.push('Stack of ' + e.n + ': about ' + money(e.each * e.n, rates) + '.');
  return { kind: 'est', head: 'About ' + money(e.each, rates) + ' each', lines, url: '', each: e.each, n: e.n };
}

// ---------- rolls of a unique ----------
// A unique is compared with the same unique, so its price is in its rolls. Each line with a roll range is placed in
// that range: 0 is the worst roll, 1 the best. A higher number counts as better. A "reduced" line is read as a
// negative "increased" line, and it is searched only when its range reaches over 0. A roll at ROLL_HIGH of its range or
// better is searched at the roll less a tenth of the range. Two or more elemental resistance lines are searched as one
// total. Needs the advanced item text.
// A desecrated line is searched at any roll: which lines a copy carries sets its price. A line that is a stat of a list (a
// skill, an affinity, a passive) and the extra line of a Cultivated unique are part of every search (keep).
// Read 2026-12-27: a Ventor's Gamble with rarity 25 of -25 to 25, Spirit 19 of 20 and +97% resistances came out at
// 77 Ex, the cheapest of 10000 listings of any roll.
const ROLL_HIGH = 0.6;
// A line of a unique that adds levels to a skill, with a range: "+2(1-3) to Level of all Charged Slash Skills" on Prism of Belief. The search
// asks for the lowest level of the range. LEVEL_ROLL.on: it asks for the level of the item. Off: it changes a search and waits for a live test.
// Asks read 2026-12-28: from 65 Exalted Orbs at +1, from 5 Divine Orbs at +2 (59 listings), from 70 Divine Orbs at +3 (8 listings).
const LEVEL_ROLL = { on: false };
const LEVEL_LINE = /^\+?# to level of all .+ skills$/;
const atLevel = (tpl, value, low) => LEVEL_ROLL.on && value > low && LEVEL_LINE.test(tpl);
// A corruption line is an enchant on a listing (read 2026-12-24: enchant.stat_210067635 on two corrupted swords). It is
// searched when its weight is 3, at the bottom of its range: a copy with +20 Spirit is another item than a copy with none.
// CORRUPT_STATS: the numbers of such lines that the trade site has as enchant filters (stat list of 2026-12-23). Added
// damage on a weapon is left out.
const CORRUPT_STATS = new Set(('3299347043 4015621042 3981240776 3984865854 2694482655 3556824919 210067635 1509134228 970213192 2891184298 2250533757 ' +
  '3676141501 1011760251 4095671657 1978899297 3917489142 2974417149 2162097452 9187492 4283407333 1545858329 1600707273 4226189338 2254480358 591105508 ' +
  '2901986750 1798257884 3885405204 3398787959 1999113824 124859000 1062208444 3321629045 2482852589 2866361420 2106365538 2481353198 2451402625').split(' '));
// "+1% to all Maximum Elemental Resistances" has weight 1 as a line of the item class. As a corruption line it is
// searched like a line of weight 3.
const CORRUPT_HEAVY = '1978899297';
// A higher number may be worse. Cost efficiency and damage equal to a share of the life cost are better with a higher number.
const ROLL_UNSURE = /(?<!life )cost(?! efficiency)|requirement|damage taken|charges used|on you$|penalt|you take/;
// Uniques with modifiers from a pool whose lines stand under a plain "Unique Modifier" header. The value: the lines that every
// copy has. The lines a copy carries set its price. Read on poe2db.tw on 2026-12-28: Grip of Kulemak has three fixed lines and
// up to four added modifiers, Against the Darkness has two modifiers from a pool of 25.
const POOL_UNIQUES = { 'Grip of Kulemak': /presence area of effect|light radius/, 'Against the Darkness': null };
// The lines of a modifier. Two lines that are one stat on the trade site are joined. asRead: without the bonus of a catalyst.
function joined(mod, asRead) {
  const up = (l) => (asRead ? l : raised(mod, l));
  const table = stats();
  const known = (tpl) => !!(table.explicit[tpl] || table.explicit[tpl + ' (local)'] || extra().options[tpl]);
  const out = [];
  for (let i = 0; i < mod.lines.length; i++) {
    const a = up(mod.lines[i]);
    const b = mod.lines[i + 1] && up(mod.lines[i + 1]);
    if (b && !known(a.tpl)) {
      const two = Object.assign({}, a, { text: a.text + ' ' + b.text, tpl: a.tpl + '\n' + b.tpl, tplRanged: a.tplRanged + '\n' + b.tplRanged, values: a.values.concat(b.values), ranges: a.ranges.concat(b.ranges), ranged: a.ranged.concat(b.ranged) });
      if (known(two.tpl) || known(two.tplRanged)) { out.push(two); i++; continue; }
    }
    out.push(a);
  }
  return out;
}
function uniqueRolls(item) {
  const rolls = [];
  const out = { picks: [], extra: [], rest: [], rolls, line: '', mutated: false, blind: [] };
  if (!item.advanced) return out;
  const table = stats();
  const n1 = (v) => String(Math.abs(v) < 2 ? Math.round(v * 100) / 100 : cleanNum(v));
  const range = (r) => n1(r.lo) + ' to ' + n1(r.hi);
  const fixedLines = POOL_UNIQUES[item.name];
  let eleFixed = 0; // elemental resistance of lines with no roll range
  const corrupt = [];
  // Lines that every search of the item asks for: a line chosen from a list, and the extra line of a Cultivated unique.
  const must = [];
  for (const mod of item.mods) {
    if (mod.kind === 'corruption') {
      for (const ln of mod.lines) {
        const hit = statNumber(ln.tpl, ln.tplRanged, item, 'explicit');
        const value = ln.values.length ? avg(ln.values) : 0;
        if (hit && !hit.neg && value > 0 && (hit.number === CORRUPT_HEAVY || weigh(hit.form, item.group).weight >= 3) && CORRUPT_STATS.has(hit.number)) {
          const lows = ln.ranges.filter(Boolean).map(lower);
          const min = Math.max(1, Math.floor(lows.length ? avg(lows) : value * 0.9));
          corrupt.push({ id: 'enchant.stat_' + hit.number, min, weight: 3, tier: 1, pos: 1, corruption: true, label: ln.text + ' (corruption)', text: ln.text, value, floor: null });
        } else out.rest.push({ label: ln.text + ' (corruption)', why: '' });
      }
      continue;
    }
    if (mod.kind !== 'unique' && mod.kind !== 'implicit') continue;
    for (const ln of joined(mod)) {
      const at = ln.ranges.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
      const hit = statNumber(ln.tpl, ln.tplRanged, item, mod.kind === 'implicit' ? 'implicit' : 'explicit');
      // neg: the site has the line in the other direction ("increased" for "reduced"). Its value is negative there.
      const sign = hit && hit.neg ? -1 : 1;
      const form = hit ? hit.form : ln.tpl;
      const rule = weigh(form, item.group);
      if (hit && hit.option && mod.kind === 'unique') {
        const lows = ln.ranges.filter(Boolean).map(lower);
        const k = { id: 'explicit.stat_' + hit.number, weight: 3, tier: 1, pos: 1, keep: true, option: true, label: ln.text, text: ln.text };
        if (hit.alts.length) k.alts = hit.alts.map((n) => 'explicit.stat_' + n);
        const own = avg(ln.values), least = lows.length ? avg(lows) : own;
        must.push(Object.assign(k, ln.values.length && /#/.test(form) ? { min: atLevel(form, own, least) ? own : least, value: own, floor: null } : { flag: true, min: 0 }));
        continue;
      }
      if (mod.mutated) {
        out.mutated = true;
        if (!hit) { out.rest.push({ label: ln.text, why: 'not on the trade site' }); continue; }
        const lows = ln.ranges.filter(Boolean).map((g) => Math.min(sign * g[0], sign * g[1]));
        const k = { id: 'explicit.stat_' + hit.number, weight: 3, tier: 1, pos: 1, keep: true, label: ln.text + ' (Cultivated)', text: ln.text };
        must.push(Object.assign(k, ln.values.length ? { min: lows.length ? avg(lows) : sign * avg(ln.values), value: sign * avg(ln.values), floor: null } : { flag: true, min: 0 }));
        continue;
      }
      if (mod.kind === 'implicit' || !at.length) {
        if (rule.agg === 'ele' && ln.values.length) eleFixed += avg(ln.values) * (rule.times || 1);
        // A jewel line without a roll can differ between copies. It is named.
        else if (item.group === 'jewel' && mod.kind === 'unique' && !hit) { out.rest.push({ label: ln.text, why: 'not on the trade site' }); out.blind.push(ln.text); }
        continue;
      }
      // The site compares the mean of all numbers of a line. "Adds 1 to 40(30-50)": the fixed 1 is one of them.
      const all = (form.match(/#/g) || []).length === ln.values.length ? ln.values.map((v, i) => i) : at;
      const end = (i, k) => (ln.ranges[i] ? ln.ranges[i][k] : ln.values[i]);
      const value = sign * avg(all.map((i) => ln.values[i]));
      const a = sign * avg(all.map((i) => end(i, 0)));
      const b = sign * avg(all.map((i) => end(i, 1)));
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (!(hi > lo)) { if (rule.agg === 'ele') eleFixed += value * (rule.times || 1); continue; }
      const fixed = !!(fixedLines && fixedLines.test(form));
      const pooled = !!mod.desecrated || (item.name in POOL_UNIQUES && !fixed);
      rolls.push({ text: ln.text, tpl: form, number: hit ? hit.number : '', value, lo, hi, pos: Math.max(0, Math.min(1, (value - lo) / (hi - lo))), weight: rule.weight, agg: rule.agg || '', times: rule.times || 1, unsure: ROLL_UNSURE.test(form), less: hi <= 0, desecrated: pooled, listed: !!mod.desecrated, fixed });
    }
  }
  // Two or more lines of a list and nothing else (Megalomaniac): each line has its own price, like the lines of a pool.
  const list = must.filter((k) => k.option);
  if (list.length >= 2 && list.length === must.length && !rolls.length && !corrupt.length) { for (const k of list) k.keep = false; out.pool = true; }
  if (!rolls.length) { out.picks = must.concat(corrupt).slice(0, MAX_STATS); return out; }
  out.line = 'Rolls: ' + rolls.map((r) => itemValue.lineName(r.text.replace(/\breduced\b/, 'increased')) + ' ' + n1(r.value) + ' of ' + range(r)).join('; ') + '.';
  const picks = [];
  const left = (r, why) => out.rest.push({ label: r.text + ' (' + why + ', range ' + range(r) + ')', why });
  // Elemental resistances on two or more lines: one total, as buyers filter it.
  const ele = rolls.filter((r) => r.agg === 'ele');
  const eleTotal = ele.length >= 2;
  if (eleTotal) {
    const sum = (f) => ele.reduce((s, r) => s + f(r) * r.times, 0);
    const total = sum((r) => r.value) + eleFixed, lo = sum((r) => r.lo) + eleFixed, hi = sum((r) => r.hi) + eleFixed;
    const pos = (total - lo) / (hi - lo);
    if (pos >= ROLL_HIGH && total > 0) picks.push({ id: 'pseudo.pseudo_total_elemental_resistance', min: Math.floor(total * 0.9), weight: 3, tier: 1, pos, label: 'Elemental resistance, total ' + n1(total) + '% (range ' + n1(lo) + ' to ' + n1(hi) + ')' });
    else out.rest.push({ label: 'Elemental resistance, total ' + n1(total) + '% (low roll, range ' + n1(lo) + ' to ' + n1(hi) + ')', why: 'low roll' });
  }
  for (const r of rolls) {
    if (eleTotal && r.agg === 'ele') continue;
    if (!r.number) { left(r, 'not on the trade site'); continue; }
    // A line that is negative on the site at every roll ("reduced ...") can be a drawback or a benefit. Every copy has it.
    if (!r.desecrated && (r.unsure || r.less || r.fixed || !r.weight)) { left(r, 'not searched'); continue; }
    // A desecrated line of a unique comes from a pool: another copy of the unique carries other lines. The line
    // is part of the price at any roll, so a low roll is searched at the bottom of its range.
    // Read 2026-12-27: a Heart of the Well with extra cold damage, cooldown recovery, critical damage and a top
    // roll of spell critical chance was compared on the spell line alone and came out at 139 Ex.
    const level = atLevel(r.tpl, r.value, r.lo), low = r.pos < ROLL_HIGH && !level;
    if (low && !r.desecrated) { left(r, 'low roll'); continue; }
    const whole = Number.isInteger(r.value) && Number.isInteger(r.lo) && Number.isInteger(r.hi);
    const raw = low ? r.lo : level ? r.value : r.value - 0.1 * (r.hi - r.lo);
    const unit = r.hi - r.lo < 1 ? 100 : 10;
    const min = whole ? Math.ceil(raw - 1e-9) : Math.min(r.value, Math.ceil(raw * unit - 1e-9) / unit);
    if (min < 0 && !r.desecrated) { left(r, 'not searched'); continue; }
    const pick = { id: 'explicit.stat_' + r.number, min, weight: Math.max(2, r.weight), tier: 1, pos: r.pos, label: r.text + ' (' + (low ? 'any roll, ' : '') + 'range ' + range(r) + ')', text: r.text, value: r.value, floor: null };
    // Read on the trade site 2026-12-27: a listing of Heart of the Well carries these lines under desecrated.stat_N.
    // explicit.stat_N finds the same listings (3473 for Skill Speed 8 under either id). A group that asked for 4 of
    // the 8 ids of four lines was filled by two lines and returned 1483 listings. One id is searched.
    // A line of a pool with a negative value: a higher number can be worse, so the search asks for the line alone.
    if (min < 0) Object.assign(pick, { flag: true, min: 0 });
    if (r.listed && table.kinds.desecrated && table.kinds.desecrated.has(r.number)) pick.id = 'desecrated.stat_' + r.number;
    picks.push(pick);
  }
  picks.sort((x, y) => y.weight - x.weight || y.pos - x.pos);
  out.picks = picks.slice(0, MAX_STATS);
  out.extra = picks.slice(MAX_STATS);
  // Every line is from a pool (Heart of the Well): the lines a copy carries set its price. Each line is priced alone.
  out.pool = out.picks.length >= 2 && !must.length && rolls.every((r) => r.desecrated || r.fixed);
  if (corrupt.length || must.length) { const all = must.concat(corrupt, picks); out.picks = all.slice(0, MAX_STATS); out.extra = all.slice(MAX_STATS); }
  return out;
}

const LIFE_LEAST = 60; // on armour, a life total from this size is searched at any tier
const CHAOS_LEAD = Infinity; // a chaos resistance total from this size is a lead line at any tier

// Reads the item and decides what to search for.
function plan(text) {
  const item = parse(text);
  if (!item) return { ok: false, reason: 'No item text on the clipboard.' };
  const head = { name: item.name, base: item.base, itemClass: item.itemClass, rarity: item.rarity, ilvl: item.ilvl, corrupted: item.corrupted, note: item.note, advanced: item.advanced, dps: item.dps || 0, pdps: item.pdps || 0, edps: item.edps || 0, dpsQ: item.dpsQ || item.dps || 0, pdpsQ: item.pdpsQ || item.pdps || 0, noRunes: item.noRunes || null, quality: item.quality || 0 };
  if (item.itemClass === TABLET_CLASS) return tabletPlan(item, head, text);
  // A unique is searched by its name, so its class does not matter: charms, flasks and relics are searched too.
  const unique = /^Unique/.test(item.rarity);
  if (item.unidentified) head.unidTier = item.unidTier || 0;
  if (unique ? !item.group && !item.unidentified && (!item.base || item.base === item.name) : !item.group || item.unidentified) return require('./otherPrice').plan(item, head, text);
  if (item.unidentified) return { ok: false, unidentified: true, item: head, reason: 'The item is unidentified.' };

  if (/^Unique/.test(item.rarity)) {
    const u = uniqueRolls(item);
    return { ok: true, item: head, unique: true, pool: !!u.pool, mutated: u.mutated, blind: u.blind, picks: u.picks, extra: u.extra, rest: u.rest, rolls: u.rolls, rollLine: u.line, ownLines: u.rolls.length ? ownLines(item) : null, dps: null, dpsMin: 0, category: item.category, group: item.group, feats: [], props: {}, exc: item.overSockets ? { sockets: item.overSockets, quality: 0 } : null };
  }

  const entries = [];   // one per modifier line that the trade site knows
  const rest = [];      // lines that are not searched
  const feats = [];     // stat numbers with tiers, for the price index
  const totals = { ele: 0, chaos: 0, life: 0 };
  const best = { ele: 99, chaos: 99, life: 99 };
  let strength = 0;     // of every line: the site's life total counts 2 for each point
  // Open modifier slots. Two or more make the item a crafting base.
  const open = openSlots(item);
  const craftBase = !!open && open.p + open.s >= 2;
  for (const mod of item.mods) {
    // Few listings carry the same corruption line, so it is no part of the search. The card names it.
    if (mod.kind === 'corruption') for (const ln of mod.lines) rest.push({ label: ln.text + ' (corruption)', why: 'not searched' });
    if (mod.kind === 'rune' || mod.kind === 'enchant' || mod.kind === 'corruption' || mod.kind === 'mutated') continue;
    for (const raw of joined(mod, true)) {
      const ln = raised(mod, raw);
      const hit = statNumber(ln.tpl, ln.tplRanged, item, mod.kind);
      const useRanged = hit && (hit.form === ln.tplRanged || hit.form === ln.tplRanged + ' (local)') && ln.tplRanged !== ln.tpl;
      const vals = useRanged ? ln.ranged : ln.values;
      const ranges = ln.ranges.filter(Boolean);
      const value = vals.length ? avg(vals) : 0;
      const tierMin = ranges.length && ranges.length === vals.length ? avg(ranges.map(lower)) : null;
      // The roll without the bonus of a catalyst. A search asks for no more than that: buyers find rings and amulets of any
      // quality with the same filter. A whole skill level keeps the bonus.
      const plain = ranges.length ? avg(useRanged ? raw.ranged : raw.values) : value;
      const plainMin = tierMin == null ? null : avg(raw.ranges.filter(Boolean).map(lower));
      // The site lists such a line in the other direction. A least value would find other items.
      const rated = hit && hit.neg ? { weight: 0 } : weigh(hit ? hit.form : ln.tpl, item.group);
      // The line of a Bloodvial. The item was made for it, so no group leaves it out. Read 2026-12-31: a staff was priced at 14 Exalted Orbs by 344
      // listings without its line.
      const rule = hit && !hit.neg && mod.kind === 'fractured' && mod.name === 'of Blood' ? Object.assign({}, rated, { weight: 3 }) : rated;
      const e = { text: ln.text, tpl: hit && !hit.neg ? hit.form : ln.tpl, own: ln.tpl, tier: mod.tier, kind: mod.kind, value: plain, on: !vals.length || PRESENT.test(ln.tpl) || !!SITE_WORDS[ln.tpl], tierMin: plainMin, number: hit ? hit.number : '', alts: (hit && hit.alts) || [], implicit: !!(hit && hit.fromImplicit), weight: rule.weight, agg: rule.agg || '', pair: !!rule.pair, dps: !!rule.dps, maxTier: rule.maxTier || 0 };
      for (const agg of rule.pair ? ['ele', 'chaos'] : rule.agg ? [rule.agg] : []) {
        if (!(plain > 0)) continue;
        totals[agg] += plain * (rule.times || 1);
        if (mod.kind !== 'implicit' && (mod.tier || 99) < best[agg]) best[agg] = mod.tier || 99;
        if (!mod.tier && mod.kind !== 'implicit') best[agg] = Math.min(best[agg], item.advanced ? 99 : 3);
      }
      if (ln.tpl === '# to strength') strength += plain;
      entries.push(e);
      if (hit && !hit.neg && !hit.fromImplicit && mod.kind !== 'implicit') feats.push({ n: hit.number, tier: mod.tier, label: ln.text + (mod.tier ? ' (T' + mod.tier + ')' : '') });
    }
  }

  // Two modifiers with the same text are one line with the sum on a listing. The tier test reads the better tier of the two.
  for (const e of entries) {
    if (e.agg || e.pair || e.dps || e.kind === 'implicit' || !e.number || !(e.value > 0)) continue;
    const twin = entries.find((x) => x !== e && x.kind !== 'implicit' && x.number === e.number && x.value > 0 && x.tier && (!e.tier || x.tier < e.tier));
    if (twin) e.best = twin.tier;
  }
  const dead = deadTest(entries.map((e) => e.tpl));
  for (const e of entries) if (dead(e.tpl)) { e.weight = 0; e.dead = true; }
  // A line that the comparison counts as useless for the build of the item (src/itemValue.js) is not searched.
  // points: what each line adds in the comparison. The wider searches leave the lines with the fewest points out first.
  let points = null;
  if (item.advanced) {
    const rated = itemValue.rate(ownLines(item), item.itemClass, item.group);
    const useless = new Set(rated.parts.filter((q) => q.junk && q.other).map((q) => q.tpl));
    for (const e of entries) if (e.kind !== 'implicit' && e.weight > 1 && useless.has(e.own)) { e.weight = 1; e.useless = true; }
    points = (test) => rated.parts.reduce((s, q) => s + (!q.junk && !q.neutral && test(q.tpl) ? (rated.w[q.key] || 0) * q.x : 0), 0);
  }
  // The Radiance set on a ring or amulet: fire damage with Light Radius. Both are lead lines then. Two rings of a
  // Radiance build read 2026-12-24 carry 37% and 39% fire damage, life, resistances and 18% Light Radius.
  const fireLine = entries.find((e) => e.kind !== 'implicit' && /^#% increased fire damage$/.test(e.tpl));
  const lightLine = entries.find((e) => e.kind !== 'implicit' && /^#% increased light radius$/.test(e.tpl));
  if (item.group === 'jewellery' && fireLine && lightLine && fireLine.weight > 0) { fireLine.weight = 3; lightLine.weight = 3; lightLine.maxTier = 3; }

  const picks = [];
  const spare = [];     // lines with a roll that are not searched. The group choice adds one of them to a group that is too large
  const tierText = (t) => (t && t !== 99 ? ' (T' + t + ')' : '');
  // Totals first: they match the same value from any source on other listings.
  // The site's life total counts 2 Life for a point of Strength. Read on 50 ring listings of 2026-12-24 under a filter of 125
  // Life: 18 of them have 63 to 122 Life in their lines and 20 to 33 Strength, and all 18 reach 125 that way.
  // On armour, life can be the second half of a defence modifier, 49 Life at its best tier. The tier of the total is the one
  // of the plain life modifier, and a total under LIFE_LEAST and under tier 5 is not searched.
  const body = item.group === 'armour';
  const lifeTier = body && best.life !== 99 && item.advanced ? itemValue.lifeTier(item.itemClass, totals.life) : best.life;
  if (totals.life > 0 && item.group !== 'weapon' && item.group !== 'caster' && best.life <= 5 && (!body || !item.advanced || totals.life >= LIFE_LEAST || (lifeTier && lifeTier <= 5))) {
    const all = totals.life + 2 * strength;
    picks.push({ id: 'pseudo.pseudo_total_life', min: Math.floor(all * 0.9), weight: 3, tier: lifeTier || 9, name: 'Life', label: 'Life ' + Math.round(all) + (strength > 0 ? ', ' + Math.round(2 * strength) + ' of it from Strength' : '') + tierText(lifeTier), pts: points && points((t) => t === '# to maximum life') });
  }
  if (totals.ele >= 30 && (best.ele <= 5 || totals.ele >= 60)) {
    picks.push({ id: 'pseudo.pseudo_total_elemental_resistance', min: Math.floor(totals.ele * 0.9), weight: totals.ele >= 60 ? 3 : 2, tier: best.ele, label: 'Elemental resistance, total ' + Math.round(totals.ele) + '%', pts: points && points((t) => /resistances?$/.test(t) && !/^#% to chaos |maximum/.test(t)) });
  }
  // From CHAOS_LEAD the total is a lead line at any tier. Left-out test 2026-12-28 on 1160 raw listings of rings, amulets, belts,
  // gloves, boots and helmets: belts with 145 Life, 70% elemental and 20% chaos resistance ask 740 to 1850 Exalted Orbs. The same
  // without chaos resistance start at 11. Mean error with the whole search left out: 1.83 to 1.79, 95% range of the change -0.076 to -0.004.
  const chaosLead = totals.chaos >= CHAOS_LEAD;
  if (totals.chaos > 0 && (best.chaos <= 3 || chaosLead)) {
    picks.push({ id: 'pseudo.pseudo_total_chaos_resistance', min: Math.floor(totals.chaos * 0.9), weight: chaosLead ? 3 : 2, mark: chaosLead || undefined, tier: best.chaos, label: 'Chaos resistance ' + Math.round(totals.chaos) + '%' + tierText(best.chaos), pts: points && points((t) => /^#% to chaos resistance$/.test(t)) });
  }
  const has = (id) => picks.some((p) => p.id === id);
  const bothTotals = has('pseudo.pseudo_total_elemental_resistance') && has('pseudo.pseudo_total_chaos_resistance');
  // Weapons are compared by damage per second. Physical and elemental damage each get a bar when they are a
  // quarter of the total or more, so a physical weapon is not compared with an elemental one. The bars use the
  // figures at 20% quality (dpsQ, pdpsQ): that is the scale of the trade site's DPS filters.
  // A bar is 90% of the figure, and at most the figure without runes. A listing without runes that is as strong as the item
  // is found that way. Read 2026-12-28 on 269 weapons with runes: the bar falls on 175 of them, by 3% at the median and 16% at
  // most. The number of searches is the same.
  let dps = null;
  if (item.group === 'weapon' && item.dps) {
    const w = item.noRunes;
    const bar = (site, bare) => Math.floor(Math.min(site * 0.9, bare));
    dps = { dps: bar(item.dpsQ, w.dps) };
    if (item.pdpsQ >= item.dpsQ * 0.25) dps.pdps = bar(item.pdpsQ, w.pdps);
    if (item.edps >= item.dpsQ * 0.25) dps.edps = bar(item.edps, item.edps * (w.rest / (item.dpsQ - item.pdpsQ)));
  }

  // A finished piece of armour with a strong defence line is searched by its total defence. The same total comes from
  // different lines on different bases. Read 2026-12-28: boots with 68% increased Armour and Evasion were compared with
  // boots of the same line only, from 11 Divine. Boots of the same total started at 3.5 Divine. They were bought at 2 Divine.
  // A Magic item and a crafting base keep the line: there it is a modifier slot.
  let defs = null;
  let defPts = 0; // the points of the defence lines that the total stands for
  const named = [];
  const total = body || item.group === 'offhand' ? defences(item) : null;
  const byTotal = !!total && /^Rare/.test(item.rarity) && !craftBase;
  for (const e of entries) {
    if (e.agg || (e.pair && bothTotals)) continue; // counted in the totals
    const label = e.text + tierText(e.tier);
    if (byTotal && e.kind !== 'implicit' && DEFENCE_LINE.test(e.tpl)) {
      if (e.value > 0 && tierOk(e.weight, e.best || e.tier, e.maxTier)) defs = {};
      rest.push({ label, why: '', defence: true });
      if (points && e.value > 0) defPts += points((t) => t === e.own);
      continue;
    }
    if (e.dps && item.group === 'weapon') { if (e.weight >= 2 && (!e.tier || e.tier <= 4)) rest.push({ label, why: 'counted in DPS' }); else rest.push({ label, why: '' }); continue; }
    // Belt implicit: two charm slots or more are named. Their price is not measured, so they are no filter.
    if (/^has \d+ charm slots?$/i.test(e.text)) { if (e.value >= 2) rest.push({ label: e.text, why: 'not searched' }); continue; }
    if (e.kind === 'implicit') {
      // The implicit is the base type. It is named when the search does not ask for the base type.
      if (PREMIUM_IMPLICIT.test(e.text) || /maximum quality/i.test(e.text)) named.push({ label: e.text + ' (implicit)', why: 'not searched' });
      continue;
    }
    // A line without a number ("Minions' Strikes have Melee Splash") is searched like the others when it has a weight.
    const searched = e.number && (e.value > 0 || e.on) && tierOk(e.weight, e.best || e.tier, e.maxTier);
    if (!searched) rest.push({ label, why: e.dead ? 'no use with the skill levels on this item' : e.useless ? 'no use for the build of this item' : !e.number ? 'not on the trade site' : e.weight < 1 ? 'no trade value' : '' });
    // A rolled line of a weapon that src/itemValue.js does not rate. 'effect': a line without a number, "Trigger Skittering Stone on Slam".
    if (!searched && item.group === 'weapon' && !e.dead && !e.useless && !/^#% reduced /.test(e.own) && itemValue.valueRule(e.own, item.group).key === 'other') Object.assign(rest[rest.length - 1], { unrated: e.on ? 'effect' : 'number', text: e.text });
    if (!searched && (!e.number || !(e.value > 0 || (e.on && e.weight >= 2)) || e.weight < 1 || e.useless)) continue;
    const pick = { id: 'explicit.stat_' + e.number, min: least(e.value, e.tierMin), weight: e.weight, tier: e.tier || 9, label, text: e.text, value: e.value, floor: e.tierMin };
    if (e.on) { pick.flag = pick.on = true; delete pick.min; delete pick.value; }
    if (e.alts.length) pick.alts = e.alts.map((n) => 'explicit.stat_' + n);
    if (points) {
      pick.pts = points((t) => t === e.own);
      const rule = itemValue.lineRule(e.own, item.group);
      // heavy: a line that sets the price of an item. filler: a jewel line that no source names as wanted.
      if (e.weight >= 3 && (rule.w >= 10 || (rule.key === 'aspd' && e.tier === 1))) pick.heavy = true;
      if (item.group === 'jewel' && rule.w <= 1) pick.filler = true;
    }
    const table = stats();
    const own = table.kinds[e.kind] && table.kinds[e.kind].has(e.number);
    // A fractured line that carries value (weight 3), or one on a crafting base, is searched as fractured: it is
    // locked, and the item is bought as a crafting base.
    // Measured 2026-12-24 on a ring: the same three lines found 4079 listings from 1 Ex with the cold damage line
    // as explicit or fractured, and 87 listings from 63 Ex (lowest close asks 250 Ex) with it as fractured.
    // Any other fractured line is searched like a line that is not fractured, and a wider group can leave it out.
    // Read 2026-12-28: an amulet with a fractured +29 Dexterity had 11 listings with that line fractured, from 40
    // Divine, and 279 without the line, from 20 Divine. It was bought at 28 Divine.
    // explicit.stat_N alone finds listings that carry the line as fractured or desecrated. Read 2026-12-24 on two saved
    // searches with such ids in one group of required filters: 24 lines of the 100 listings were fractured, 19 were
    // desecrated. A crafted line keeps its second id: no saved search shows what explicit.stat_N finds there.
    if (own && e.kind === 'fractured' && (e.weight >= 3 || craftBase)) { pick.id = 'fractured.stat_' + e.number; pick.fractured = true; pick.label = label + ' (fractured)'; }
    else if (own && e.kind === 'crafted') pick.alt = e.kind + '.stat_' + e.number;
    (searched ? picks : spare).push(pick);
  }
  if (defs) {
    for (const k of Object.keys(total)) defs[k] = Math.max(1, Math.floor(total[k] * DEFENCE_SHARE));
    // The window shows the label of a line that is no filter. This one names the filter that stands for it.
    for (const r of rest) if (r.defence) Object.assign(r, { label: r.label + ', searched as a total: ' + defenceText(defs), why: 'counted in the defence total' });
  }
  // Life and resistance lines that did not reach a total go to the rest list.
  for (const e of entries) {
    if (!e.agg || e.kind === 'implicit') continue;
    const used = picks.some((p) => (e.agg === 'life' && p.id === 'pseudo.pseudo_total_life') || (e.agg === 'ele' && p.id === 'pseudo.pseudo_total_elemental_resistance') || (e.agg === 'chaos' && p.id === 'pseudo.pseudo_total_chaos_resistance'));
    if (!used) rest.push({ label: e.text + tierText(e.tier), why: '' });
  }

  // Two modifiers with the same stat are one total on the trade site.
  const merged = [];
  for (const k of picks) {
    const same = k.value == null ? null : merged.find((x) => x.id === k.id && x.value != null);
    if (!same) { merged.push(k); continue; }
    same.value += k.value;
    same.floor = same.floor == null || k.floor == null ? null : same.floor + k.floor;
    same.min = least(same.value, same.floor);
    same.tier = Math.min(same.tier, k.tier);
    same.weight = Math.max(same.weight, k.weight);
    same.parts = (same.parts || 1) + 1;
    same.label = 'Total ' + cleanNum(same.value) + ' from ' + same.parts + ' modifiers: ' + same.text;
    if (k.pts > same.pts) same.pts = k.pts;
    if (k.heavy) same.heavy = true;
    if (k.alt && !same.alt) same.alt = k.alt;
  }
  // The order decides which modifiers are searched when there are more than MAX_STATS: common buyer filters first,
  // then the better tier. It does not set a price.
  merged.sort((a, b) => (b.fractured ? 1 : 0) - (a.fractured ? 1 : 0) || b.weight - a.weight || a.tier - b.tier);
  const used = merged.slice(0, MAX_STATS);
  const extra = merged.slice(MAX_STATS);
  // Allocated passives (amulet enchant lines). Each passive is its own stat on the trade site, with no number.
  // They are searched when the item has no other searched modifier and no DPS bar. A Normal item is searched
  // with its base type, which decides how many passives the amulet can hold.
  const ALLOC = 'enchant.stat_2954116742';
  const allocs = [];
  for (const mod of item.mods) {
    if (mod.kind !== 'enchant') continue;
    for (const ln of mod.lines) {
      const m = /^allocates (.+)$/i.exec(ln.text);
      if (!m) continue;
      const opt = stats().allocates[m[1].trim().toLowerCase()];
      if (opt) allocs.push({ id: ALLOC + '|' + opt, flag: true, min: 0, weight: 3, tier: 1, label: ln.text });
      else rest.push({ label: ln.text, why: 'not on the trade site' });
    }
  }
  let baseType = '';
  if (allocs.length && !used.length && !dps && !defs) {
    used.push(...allocs.slice(0, MAX_STATS));
    if (item.rarity === 'Normal' && item.base) baseType = item.base;
  } else for (const k of allocs) rest.push({ label: k.label, why: '' });
  // A Magic item with searched lines is compared with Magic items: it is bought as a crafting base.
  // Measured 2026-12-24: a Magic ring with tier 1 chaos damage and tier 1 rarity had 10000 or more listings from
  // 1 Ex among all rarities and 268 from 10 Ex among Magic rings.
  // A Normal item of item level BASE_ILVL or more is searched by base type and item level (116 Normal Pearl Rings
  // of item level 82 or more were listed from 6 Ex, lowest close asks 8 Ex).
  let rarityOpt = '';
  let ilvlMin = 0;
  // Item level is searched on a Magic item of the top item level: it decides which tiers the open slots can roll.
  // On a ring, amulet or belt it is left out: the top tiers of their lines need item level 40 to 80.
  const levelCounts = item.group !== 'jewellery';
  if (/^Magic/.test(item.rarity) && used.length && !allocs.length) { rarityOpt = 'magic'; if (levelCounts && (item.ilvl || 0) >= TOP_ILVL) ilvlMin = TOP_ILVL; }
  // A ring, amulet or belt whose implicit carries price is compared with the same base type.
  // Measured 2026-12-24: a Magic ring with tier 1 chaos damage and tier 1 rarity had 271 Magic listings from 10 Ex
  // on any base (no Gold Ring among the 20 cheapest) and 84 on Gold Rings, the ten cheapest at 1 Divine each.
  // Amulets with the same five lines: Gold and Solar bases from 75 Divine, other bases from 37 Divine.
  const ownBase = /^Magic/.test(item.rarity) ? magicBaseType(item) : /^Rare/.test(item.rarity) ? item.base : '';
  // A Rare amulet is searched on any base type, and the comparison counts the implicit (PREMIUM in src/itemValue.js).
  const premium = item.group === 'jewellery' && entries.some((e) => e.kind === 'implicit' && PREMIUM_IMPLICIT.test(e.text));
  const anyBase = /^Rare/.test(item.rarity) && /^Amulets?$/.test(item.itemClass);
  if (ownBase && !anyBase && used.length && !allocs.length && item.group === 'jewellery' && entries.some((e) => e.kind === 'implicit' && PREMIUM_IMPLICIT.test(e.text))) baseType = ownBase;
  // Crafting base: a Rare item with two or more open modifier slots and a strong line. Buyers search such items by
  // their empty prefixes and suffixes, so the open slots are searched too. A strong line: a fractured line, a
  // weight 3 line at tier 1 or 2, or two searched lines at tier 1 or 2. With one open slot the filter is left out:
  // measured 2026-12-24 on an amulet with one open prefix, it cut a group of 53 listings to 1.
  const strong = used.filter((k) => !k.flag && k.tier <= 2);
  if (craftBase && !allocs.length && used.length && (used.some((k) => k.fractured) || strong.some((k) => k.weight >= 3) || strong.length >= 2)) {
    if (open.p > 0) used.push({ id: 'pseudo.pseudo_number_of_empty_prefix_mods', min: open.p, weight: 2, tier: 1, open: true, label: 'Open prefixes: ' + open.p });
    if (open.s > 0) used.push({ id: 'pseudo.pseudo_number_of_empty_suffix_mods', min: open.s, weight: 2, tier: 1, open: true, label: 'Open suffixes: ' + open.s });
  }
  // A crafting base with open slots at the top item level: the item level is searched too. It decides which
  // tiers the open slots can roll.
  if (levelCounts && used.some((k) => k.open) && (item.ilvl || 0) >= TOP_ILVL) ilvlMin = TOP_ILVL;
  // An Exceptional base is searched at any item level: its sockets or quality carry the price.
  const exceptional = !!(item.overSockets || item.overQuality);
  if (/^Normal/.test(item.rarity) && !used.length && item.base && ((item.ilvl || 0) >= BASE_ILVL || exceptional)) {
    rarityOpt = 'normal';
    baseType = item.base;
    ilvlMin = Math.min(item.ilvl, TOP_ILVL);
    dps = null;
  }
  // A Magic item of a high item level with no valued modifier: its price is the price of the base. Searched by
  // base type, item level and rarity Magic. The cheapest such listings are the ones without a valued modifier.
  // A Magic weapon is compared by DPS with other Magic weapons.
  if (/^Magic/.test(item.rarity) && !used.length && dps) rarityOpt = 'magic';
  const magicBase = /^Magic/.test(item.rarity) && !used.length && !allocs.length && !dps ? magicBaseType(item) : '';
  if (magicBase && ((item.ilvl || 0) >= BASE_ILVL || exceptional)) {
    rarityOpt = 'magic';
    baseType = magicBase;
    ilvlMin = Math.min(item.ilvl, TOP_ILVL);
    dps = null;
  }
  const bare = noMods(item);
  if (!baseType) rest.push(...named);
  const props = { dps: item.dps || 0, pdps: item.pdps || 0, edps: item.edps || 0, ar: item.props.Armour || 0, ev: item.props['Evasion Rating'] || 0, es: item.props['Energy Shield'] || 0 };
  // The item's explicit lines in the form its listings are compared in (src/itemValue.js). The price check runs on
  // the advanced item text, which carries every line with its roll.
  const value = item.advanced ? { lines: ownLines(item), sockets: item.sockets || 0, def: total, premium } : null;
  const baseOnly = !!baseType && !used.length && (!!ilvlMin || exceptional);
  // Exceptional traits as search filters. The socket count is a filter on every item. The quality is a filter on a
  // crafting base only: on other items the DPS and the defences carry it.
  const exc = { sockets: item.overSockets || 0, quality: baseOnly ? item.overQuality || 0 : 0 };
  return { ok: true, item: head, unique: false, picks: used, extra, rest, dps, dpsMin: dps ? dps.dps : 0, defs, defLead: !!defs && defPts > 0 && used.every((k) => k.open || !(k.pts > defPts)), category: item.category, group: item.group, value, feats, props, baseType, rarityOpt, ilvlMin, baseOnly, exc: exc.sockets || exc.quality ? exc : null, bare, corrupted: bare && item.corrupted, open, parsed: item, spare: spare.sort((a, b) => b.weight - a.weight || a.tier - b.tier) };
}

// ---------- lines of an item or a listing ----------
// Skill levels for attacks make spell lines useless on the same item, and the reverse.
const SKILL_ATTACK = /^# to level of all (melee|projectile|attack) skills$/;
const SKILL_SPELL = /^# to level of all (.*spell|minion) skills$/;
const ONLY_SPELL = /spell damage|cast speed|for spells/;
const ONLY_ATTACK = /attack speed|to attacks|attack damage/;
function deadTest(tpls) {
  const attack = tpls.some((t) => SKILL_ATTACK.test(t));
  const spell = tpls.some((t) => SKILL_SPELL.test(t));
  if (attack === spell) return () => false;
  return attack ? (t) => ONLY_SPELL.test(t) : (t) => ONLY_ATTACK.test(t);
}
// Explicit lines of a parsed item: [{ tpl, text, tier, value }]. Implicit, rune, enchant and corruption lines are left out.
const NOT_EXPLICIT = new Set(['implicit', 'rune', 'enchant', 'corruption', 'mutated']);
function ownLines(item) {
  const out = [];
  for (const mod of item.mods) {
    if (NOT_EXPLICIT.has(mod.kind)) continue;
    for (const raw of mod.lines) { const ln = raised(mod, raw); out.push({ tpl: ln.tpl, text: ln.text, tier: mod.tier || 0, value: ln.values.length ? avg(ln.values) : 0 }); }
  }
  return out;
}
// Lines as one string, for the test whether a listing is the copied item itself.
const lineKey = (l) => l.tpl + '=' + Math.round(l.value * 10) / 10;
const lineSig = (lines) => lines.map(lineKey).sort().join('|');
// How many lines of a are also in b with the same roll.
function shared(a, b) {
  const have = new Set(b.map(lineKey));
  return a.filter((l) => have.has(lineKey(l))).length;
}
// The price of an item's price note ("~b/o 58 divine", "~price 10 exalted") in Exalted Orbs, or null.
function notePrice(note, rates) {
  const m = /^~(?:b\/o|price)\s+([\d.]+)\s+([a-z-]+)/i.exec(String(note || '').trim());
  if (!m || !rates) return null;
  const rate = rates[m[2].toLowerCase()];
  return rate && +m[1] > 0 ? +m[1] * rate : null;
}
// Returns own(listing, ex, total): true when a listing is the copied item itself. Null when the item gives no test.
// known: listing ids that are the user's own. A listing that passes is remembered by its id for the next groups.
//   four lines or more   the same lines with the same rolls
//   three rolled lines   the same on an item with a price note, in a search of one or two listings (total)
//   a price note         a listing at that price with the same number of lines and at most one line different
const OWN_MOST = 10;
function ownTest(p, rates, known) {
  const ids = new Set(known || []);
  // A unique: its lines carry the rolls. The exact test needs three rolled lines, so two copies seldom match.
  const src = p && (p.unique || p.tablet || p.other ? p.ownLines : p.value && p.value.lines);
  if (!src || !src.length) {
    // An item without lines (a Trial Coin): one listing at the price of its note, in a search of OWN_MOST listings or fewer.
    const ask = p && p.other ? notePrice(p.item && p.item.note, rates) : null;
    let mine = '';
    if (ask == null) return ids.size ? (l) => ids.has(l.id) : null;
    return (l, ex, total) => ids.has(l.id) || (!!l.id && (!mine || mine === l.id) && total > 0 && total <= OWN_MOST && Math.abs(ex / ask - 1) < 0.005 && !!(mine = l.id));
  }
  const exactOk = !p.unique || (p.rolls || []).length >= 3;
  // Two modifiers with the same text are one line with the sum on a listing, so both sides are merged first.
  const own = itemValue.mergeLines(src);
  const mine = lineSig(own);
  const noteEx = notePrice(p.item && p.item.note, rates);
  const three = !p.unique && own.length === 3 && own.every((l) => l.value > 0) && noteEx != null;
  const test = (l, ex, total) => {
    if (l.id && ids.has(l.id)) return true;
    if (!(l.mods || []).length) return false;
    const theirs = itemValue.mergeLines(listingLines(l.mods));
    if (exactOk && (own.length >= 4 || (three && total > 0 && total <= 2)) && lineSig(theirs) === mine) return true;
    return noteEx != null && Math.abs(ex / noteEx - 1) < 0.005 && theirs.length === own.length && shared(theirs, own) >= theirs.length - 1;
  };
  return (l, ex, total) => { const yes = test(l, ex, total); if (yes && l.id) ids.add(l.id); return yes; };
}
// A listing's modifiers as listingDetail keeps them ([[text, tier], ...]) in the same form.
function listingLines(mods) {
  return (mods || []).map(([d, t]) => { const r = readLine(d); return { tpl: r.tpl, text: r.text, tier: t, value: r.values.length ? avg(r.values) : 0 }; });
}

// ---------- trade search ----------
const DEPTH = 20;          // listings a group needs before its cheapest prices count as a market price
const USABLE = 5;          // asks a thinner full group needs before it gives an estimate
const MAX_WIDE = 5;        // wider searches for one item, at most
const LONE = 20;           // two asks of a wider group over this many times the next group's level are no price
const NEAR_ASKS = 3;       // listings read in a wider group that end the wider searches, from two sellers or more
const PEER = 1.5;          // lead lines within this factor in points stand for each other when one of them has to leave
const CLUSTER = 1.6;       // three asks within this factor of each other are a price level
const POOL_CORE = 0.3;     // a line of a pool unique joins the combined search at this share of the dearest line's price
const RANGE_ASKS = 2;      // this many asks or fewer with every searched modifier give a range when a wider group was read
const RANGE_TOP = 5;       // the figure of such a range is at most this many times the wider group's level, with better exact asks only
// Place of the first ask between the level of the wider group (0) and the exact ask (1), on a log scale. fresh, old: one of the exact
// matches is no better than the item, and the cheapest has stood under a day, or a day or more. better: all of them are better.
// open: they are not compared.
const PLACE = { fresh: 0.95, old: 0.6, better: 1 / 3, open: 0.5 };
const OWN_DAYS = 4;        // days for which the user's own unsold ask of an item counts
const POOL_WAIT = 25000;   // a search for one line of a pool unique waits in the queue up to this long
const UNIQUE_DEPTH = 5;    // a unique is compared with the same unique, so fewer listings are enough
const JUNK = sellPrice.LEAST; // Exalted Orbs. Under this the item is listed at 1 Exalted Orb.
const MORE_WAIT = 8000;    // the read of ten more listings waits in the queue up to this long
// The group choice (o.groupChoice, off by default): the first search can find a group that is too small or too large
// for a day price. One more search is made then. The limits are choices and wait for a live test.
const CHOICE = { least: 20, most: 600, large: 1000, share: 0.85 };
const SHORT = 10 * 60e3;   // a search for one item is kept this long
const LONG = 24 * 3600e3;  // a search for one modifier at its tier is kept this long
const EMPTY = 3600e3;      // a first search that found nothing is kept this long
const MAX_GROUPS = 3;      // stat groups in one search. The site refused 5 on 2026-12-27. The logged searches it took have 3 at most

// flag: a line without a number. The filter asks for the line alone. max: a line that the site has in the other direction, for its value or less.
function statFilter(k) { return k.flag ? { id: k.id } : { id: k.id, value: k.max != null ? { max: k.max } : { min: k.min } }; }
// The item's own modifier lines as filters, for the link of the trade search button (src/exactSearch.js). No totals: a listing has the line
// itself. The damage lines of a weapon stand in the DPS filter, the defence lines of a Rare piece in the defence filter. lead: a line of weight 3.
function exactLines(p) {
  const item = p && p.parsed, out = [];
  if (!item || p.unique || p.tablet || p.other) return out;
  for (const mod of item.mods) {
    if (/^(?:implicit|rune|enchant|corruption|mutated)$/.test(mod.kind)) continue;
    for (const raw of mod.lines) {
      const ln = raised(mod, raw), hit = statNumber(ln.tpl, ln.tplRanged, item, mod.kind);
      if (!hit || hit.neg) continue;
      const rule = weigh(hit.form, item.group);
      if ((p.dps && rule.dps) || (p.defs && DEFENCE_LINE.test(hit.form))) continue;
      const wide = (hit.form === ln.tplRanged || hit.form === ln.tplRanged + ' (local)') && ln.tplRanged !== ln.tpl;
      const had = (wide ? raw.ranged : raw.values) || [], value = had.length ? avg(had) : 0, id = 'explicit.stat_' + hit.number;
      if (had.length && !(value > 0)) continue;
      const same = out.find((x) => x.id === id);
      if (!same) out.push(had.length ? { id, value, min: least(value, null), text: ln.text, lead: rule.weight >= 3 } : { id, flag: true, text: ln.text, lead: rule.weight >= 3 });
      else if (!same.flag) { same.value += value; same.min = least(same.value, null); }
    }
  }
  return out;
}
// Every id a line can have on a listing. A search asks for at least one of them.
const idsOf = (k) => [k.id].concat(k.alt ? [k.alt] : [], k.alts || []);
// opt.count: at least that many of the picks. opt.loose: the groups from loosen(). opt.dpsScale: a lower DPS bar.
// opt.noDps: no DPS filter. opt.noDefs: no filter for the defence total. opt.defScale: a lower bar for it.
// opt.under: { amount, currency }, only listings that ask that much or less.
// opt.anyLevel: no item level filter. opt.anyBase: no base type filter. opt.anySockets: no rune socket filter.
// opt.rarity: the rarity of the search. p.fixed: filters of every search of the item (a tablet's uses remaining).
// p.filters, opt.filters in its place: further filters of the site, { map_filters: { map_tier: { min, max } } }. p.byType: the item type
// alone, with no category and no rarity.
function buildQuery(p, picks, status, opt) {
  const body = buildBody(p, picks, status, opt || {});
  const u = opt && opt.under;
  if (u) body.query.filters.trade_filters = { filters: { price: { max: u.amount, option: u.currency } } };
  return body;
}
function buildBody(p, picks, status, opt) {
  const exc = opt.anySockets ? null : p.exc;
  const query = { status: { option: status || 'securable' }, stats: [], filters: {} };
  const uniqueFilters = () => {
    query.name = p.item.name;
    query.type = p.item.base;
    query.filters.type_filters = { filters: { rarity: { option: 'unique' } } };
    query.filters.misc_filters = { filters: { corrupted: { option: p.item.corrupted ? 'true' : 'false' } } };
    // A Cultivated unique has an extra line. The site has a filter for such items.
    if (p.mutated) query.filters.misc_filters.filters.mutated = { option: 'true' };
    if (exc && exc.sockets) query.filters.equipment_filters = { filters: { rune_sockets: { min: exc.sockets } } };
    if (p.fixed && p.fixed.length) query.stats.push({ type: 'and', filters: p.fixed.map(statFilter) });
  };
  if (p.unique && !picks.length) {
    query.stats.push({ type: 'and', filters: [] });
    uniqueFilters();
    return { query, sort: { price: 'asc' } };
  }
  if (opt.count) query.stats.push({ type: 'count', value: { min: opt.count }, filters: picks.map(statFilter) });
  else {
    const and = [];
    const L = opt.loose;
    const whole = (list, min) => (min >= list.length ? list : []);
    const several = []; // lines with more than one id
    for (const k of L ? L.must.concat(whole(L.lead, L.leadMin), whole(L.rest, L.min)) : picks) (k.alt || k.alts ? several : and).push(k);
    query.stats.push({ type: 'and', filters: and.map(statFilter) });
    // Each line with more than one id is a group of its own. Lines over MAX_GROUPS share one group that asks for as many matches as
    // it has lines.
    const part = (list, min) => (min > 0 && min < list.length ? 1 : 0);
    const room = Math.max(1, MAX_GROUPS - 1 - (L ? part(L.lead, L.leadMin) + part(L.rest, L.min) : 0) - (p.fixed && p.fixed.length ? 1 : 0));
    const single = several.length > room ? room - 1 : several.length;
    for (const list of several.slice(0, single).map((k) => [k]).concat(single < several.length ? [several.slice(single)] : [])) {
      query.stats.push({ type: 'count', value: { min: list.length }, filters: [].concat(...list.map((k) => idsOf(k).map((id) => statFilter(Object.assign({}, k, { id }))))) });
    }
    // A group with a count: the second numbers of a line are filters of their own. A crafted id is left out there.
    const both = (list) => [].concat(...list.map((k) => idsOf(k).filter((id) => id === k.id || /^explicit\./.test(id)).map((id) => statFilter(Object.assign({}, k, { id })))));
    if (L && L.leadMin > 0 && L.leadMin < L.lead.length) query.stats.push({ type: 'count', value: { min: L.leadMin }, filters: both(L.lead) });
    if (L && L.min > 0 && L.min < L.rest.length) query.stats.push({ type: 'count', value: { min: L.min }, filters: both(L.rest) });
  }
  // A unique with searched rolls: the same unique, with the rolls as stat filters.
  if (p.unique) { uniqueFilters(); return { query, sort: { price: 'asc' } }; }
  query.filters.type_filters = { filters: p.byType ? {} : { category: { option: p.category }, rarity: { option: opt.rarity || p.rarityOpt || 'nonunique' } } };
  if (p.corrupted) query.filters.misc_filters = { filters: { corrupted: { option: 'true' } } };
  if (p.ilvlMin && !opt.anyLevel) query.filters.type_filters.filters.ilvl = { min: p.ilvlMin };
  if (p.baseType && !opt.anyBase) query.type = p.baseType;
  const f = {};
  if (p.dps && !opt.noDps) for (const [k, v] of Object.entries(p.dps)) f[k] = { min: Math.floor(v * (opt.dpsScale || 1)) };
  if (p.defs && !opt.noDefs) for (const [k, v] of Object.entries(p.defs)) f[k] = { min: Math.max(1, Math.floor(v * (opt.defScale || 1))) };
  if (exc && exc.sockets) f.rune_sockets = { min: exc.sockets };
  if (Object.keys(f).length) query.filters.equipment_filters = { filters: f };
  if (exc && exc.quality) query.filters.type_filters.filters.quality = { min: exc.quality };
  if (p.fixed && p.fixed.length) query.stats.push({ type: 'and', filters: p.fixed.map(statFilter) });
  for (const [group, list] of Object.entries(opt.filters || p.filters || {})) query.filters[group] = { filters: Object.assign({}, (query.filters[group] || {}).filters, list) };
  if (!Object.keys(query.filters.type_filters.filters).length) delete query.filters.type_filters;
  return { query, sort: { price: 'asc' } };
}
// A wider search leaves `drop` lines out. Lines leave in this order: the other lines first (weight 2), then the
// lead lines (weight 3: the lines buyers filter by). Fractured lines always stay. The site picks which lines of a
// kind are missing: "at least n of these".
// A group that may leave the one lead line out is a group of other items. Read 2026-12-24: a Gold Ring with 32%
// rarity and four weight 2 lines had 251 listings from 10 Ex in the group "any 4 of the 5", where the cheapest
// listings carry no rarity line, and 140 listings from 1 Divine with rarity kept.
// Order in detail:
//   1. the open slots, all of them as one step. A buyer who wants a finished item does not ask for them
//   2. on a jewel the lines that no source names as wanted
//   3. the other weight 2 lines. On an item with no lead line, the line with the most points stays
//   4. the lead lines, the one with the fewest points first. Lines within PEER of each other in points are one group: the
//      site picks which of them is missing. A heavy line (skill levels, movement speed, additional
//      arrows, attack speed of tier 1) stays while another lead line can leave
//      Read 2026-12-27: gloves with +3 melee skills and tier 1 attack speed were compared with 359 listings that have one
//      of the two, from 2 Divine, and came out at 4 Divine. 59 listings with both started at 25 Divine. Paid: 30 Divine.
// opt.leads: every weight 2 line leaves, and no lead line.
// Lines with no points (a unique, an item without modifier headers): the site picks the lead line that is missing.
// Returns { must, lead, leadMin, rest, min, gone, k }: every must line, at least leadMin of lead, at least min of rest.
// gone: the lines that are left out. k: the number of lines asked for.
function loosen(picks, drop, opt) {
  opt = opt || {};
  const open = picks.filter((k) => k.open);
  const lines = picks.filter((k) => !k.open);
  let must = lines.filter((k) => k.fractured || k.keep);
  let lead = lines.filter((k) => !k.fractured && !k.keep && k.weight >= 3);
  let rest = lines.filter((k) => !k.fractured && !k.keep && k.weight < 3);
  const gone = [];
  let left = drop;
  if (open.length && left > 0) { gone.push(...open); left--; } else must = must.concat(open);
  if (opt.leads) { gone.push(...rest); return { must, lead, leadMin: lead.length, rest: [], min: 0, gone, k: must.length + lead.length }; }
  if (!lead.length && !must.length && rest.length >= 2 && left < rest.length && rest.every((k) => k.pts != null)) {
    const top = rest.slice().sort((a, b) => b.pts - a.pts)[0];
    must = [top];
    rest = rest.filter((k) => k !== top);
  }
  const filler = rest.filter((k) => k.filler);
  if (filler.length && filler.length < rest.length) {
    if (left < filler.length) { must = must.concat(rest.filter((k) => !k.filler)); rest = filler; } else { gone.push(...filler); left -= filler.length; rest = rest.filter((k) => !k.filler); }
  }
  const fromRest = Math.min(left, rest.length);
  const min = rest.length - fromRest;
  left -= fromRest;
  let leadMin = Math.max(0, lead.length - left);
  if (left > 0 && lead.length > 1 && lead.every((k) => k.pts != null)) {
    const light = lead.filter((k) => !k.heavy);
    if (light.length > left) {
      // Lines of nearly the same points stand for each other: the site picks which of them are missing.
      const cut = light.slice().sort((a, b) => a.pts - b.pts)[left - 1].pts;
      const out = light.filter((k) => k.pts * PEER < cut);
      const peers = light.filter((k) => !out.includes(k) && k.pts <= cut * PEER);
      gone.push(...out);
      must = must.concat(lead.filter((k) => !out.includes(k) && !peers.includes(k)));
      lead = peers;
      leadMin = peers.length - (left - out.length);
      if (leadMin === 0) { gone.push(...peers); lead = []; }
    } else {
      const order = lead.slice().sort((a, b) => (a.heavy ? 1 : 0) - (b.heavy ? 1 : 0) || a.pts - b.pts);
      gone.push(...order.slice(0, left));
      lead = lead.filter((k) => !gone.includes(k));
      leadMin = lead.length;
    }
  }
  return { must, lead, leadMin, rest, min, gone, k: must.length + leadMin + min };
}
// The heavy lines and the chaos resistance total (mark) that a listing of such a group can lack. They set the confidence to Low.
const lacks = (L) => (L ? L.gone.concat(L.leadMin < L.lead.length ? L.lead : []).filter((k) => k.heavy || k.mark) : []);
// The lead line group: every lead line and no weight 2 line. It is read when the weight 2 lines are attributes, one
// resistance or increased Energy Shield, and the item has two lead lines or a skill level line.
// Read 2026-12-27: an amulet with +4 melee skills, Life, Dexterity and one resistance had no exact listing. The group
// with one line fewer gave 51 Divine. The group with the two lead lines had 279 listings from 20 Divine. Paid: 28 Divine.
const LIGHT = /^#% increased (maximum )?energy shield$|^# to (strength|dexterity|intelligence)$/;
const isLight = (k) => /^pseudo\.pseudo_total_(elemental|chaos)_resistance$/.test(k.id) || (!!k.text && LIGHT.test(readLine(k.text).tpl));
function leadGroup(p) {
  if (p.unique || p.tablet || p.other || p.baseOnly || p.picks.some((k) => k.open || (k.flag && !k.on))) return null;
  const lead = p.picks.filter((k) => k.weight >= 3);
  const rest = p.picks.filter((k) => k.weight < 3);
  if (!rest.length || !rest.every((k) => !k.fractured && isLight(k))) return null;
  if (!(lead.length >= 2 || lead.some((k) => k.text && /^# to level of all /.test(readLine(k.text).tpl)))) return null;
  return loosen(p.picks, 0, { leads: true });
}
function searchUrl(league, body, id) {
  const base = TRADE + '/trade2/search/poe2/' + encodeURIComponent(league || 'Standard');
  return id ? base + '/' + encodeURIComponent(id) : base + '?q=' + encodeURIComponent(JSON.stringify(body));
}
// One pick alone is measured at the bottom of its tier, so one measurement serves every roll in that tier.
function soloPick(k) {
  if (k.flag) return k;
  if (/^pseudo\./.test(k.id)) {
    const size = /life/.test(k.id) ? 10 : 5;
    return { id: k.id, min: Math.max(size, Math.floor(k.min / size) * size) };
  }
  return { id: k.id, min: k.floor != null ? Math.max(1, Math.ceil(k.floor)) : k.min };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- site limits ----------
// The trade site allows a number of requests per time window and locks the address out when one is passed
// (30 searches in 300 seconds: 30 minutes). Every response reports the counts for this address, which include
// other tools on the same connection. The limiter uses a share of each window and waits or refuses beyond it.
// The site also refuses an address that sends requests in a burst (seen: 10 minutes, with no counts in the answer),
// so every two requests are also a set gap apart, searches and listing fetches alike.
// Requests take their slot one at a time, in the order asked. A request that must wait is queued; it leaves the
// queue when its check is no longer wanted (alive() is false).
// Another tool on the same key press (Exiled Exchange 2) sends its own search. ghost() counts one such request
// until the next response from the site reports the real count.
// back(kind, at): a request that never left the computer gives the slot it took at that time back.
// user: a request of a price check the user started (opt.user in take). Its searches may use USER_SHARE of the 5-minute window. Every
// other request keeps share there, so a run in the background leaves room for the user. The two kinds have a queue each, and a request in
// the background waits while one of the user waits.
// auto: a search the program sends by itself, the 12-hour run (opt.auto). It keeps share in the windows over 5 minutes. Every other search
// may use USER_SHARE there. play: the game is open. The run then gets PLAY_MOST searches in such a window, at most PLAY_SHARE of its limit.
// The searches of the run are counted for this. Where user is an argument it is true, or an object with user, auto and play.
// budget(kind, user): what is left, for the line of the price window. See there.
// shut(): milliseconds until a refusal of the site ends, 0 with none. Every other wait comes from the app's own share of the limits.
// snapshot() and restore() carry the counts and a refusal's end time across a restart of the program.
// onChange() is called after every change, so the caller can save the snapshot.
function parseRules(text) {
  return String(text || '').split(',').map((s) => s.split(':').map(Number)).filter((r) => r.length >= 2 && r.every((n) => n >= 0));
}
const USER_SHARE = [26, 30], PERIOD = 300; // 26 of 30 searches in 300 seconds, 260 of 300 in 6 hours
const PLAY_MOST = 120, PLAY_SHARE = 0.4;
function makeLimiter(share, gap, onChange) {
  share = share || 0.7;
  const by = (user) => (user === true ? { user: true } : user || {});
  const more = (secs, w) => (secs === PERIOD ? !!w.user : secs > PERIOD && !w.auto);
  const allowed = (kind, limit, secs, user) => Math.max(1, Math.floor(limit * share), kind === 'search' && more(secs, by(user)) ? Math.floor(limit * USER_SHARE[0] / USER_SHARE[1]) : 0);
  const changed = () => { try { if (onChange) onChange(); } catch (_) { /* saving only */ } };
  gap = gap == null ? 1000 : gap; // milliseconds between any two requests
  let lastAt = 0;
  let clockAt = 0;
  const lanes = { user: Promise.resolve(), rest: Promise.resolve() };
  let asked = 0; // requests of the user that wait for their slot
  // own: the time of every request. auto: the times of the 12-hour run among them.
  const S = {
    search: { rules: [[5, 10], [15, 60], [30, 300]], own: [], auto: [], ghosts: [], extra: {}, at: 0, until: 0 },
    fetch: { rules: [[12, 4], [16, 12], [50, 300]], own: [], auto: [], ghosts: [], extra: {}, at: 0, until: 0 }
  };
  // The counts with every time moved back.
  function moved(s, back) {
    const shift = (x) => (x > 0 ? x - back : 0);
    return Object.assign({}, s, { own: s.own.map(shift), auto: s.auto.map(shift), ghosts: s.ghosts.map(shift), at: shift(s.at), until: shift(s.until) });
  }
  // The time now. When the system clock was set back, every stored time moves back by the same amount: a request
  // leaves its window after the usual wait.
  function clock() {
    const t = Date.now();
    const back = clockAt - t;
    clockAt = t;
    if (back > 2000) {
      lastAt = lastAt > 0 ? lastAt - back : 0;
      for (const s of Object.values(S)) Object.assign(s, moved(s, back));
    }
    return t;
  }
  // Requests inside one window: own, and others (the site's last report plus ghosts since then).
  function used(s, secs, t) {
    const span = secs * 1000;
    const own = s.own.filter((x) => t - x < span);
    const ghosts = s.ghosts.filter((x) => x > s.at && t - x < span);
    const extra = (t - s.at < span ? s.extra[secs] || 0 : 0) + ghosts.length;
    return { own, extra, since: Math.max(s.at, ghosts.length ? ghosts[ghosts.length - 1] : 0) };
  }
  // Milliseconds until a window has room for n requests. u: used() of it. most: the requests it takes.
  function freeIn(u, secs, most, n, t) {
    const over = u.own.length + u.extra - most + n; // requests that must leave the window first
    return over <= 0 ? 0 : (u.own.length >= over ? u.own[over - 1] : u.since) + secs * 1000 - t;
  }
  function waitMs(kind, user) {
    const s = S[kind];
    const t = clock();
    let wait = Math.max(0, s.until - t);
    for (const [limit, secs] of s.rules) wait = Math.max(wait, freeIn(used(s, secs, t), secs, allowed(kind, limit, secs, user), 1, t));
    const w = by(user);
    if (kind === 'search' && w.auto && w.play) for (const [limit, secs] of s.rules) if (secs > PERIOD) wait = Math.max(wait, freeIn({ own: s.auto.filter((x) => t - x < secs * 1000), extra: 0, since: 0 }, secs, Math.max(1, Math.min(PLAY_MOST, Math.floor(limit * PLAY_SHARE))), 1, t));
    return wait;
  }
  // Requests that fit right now, across all windows.
  function room(kind, user) {
    const s = S[kind];
    const t = clock();
    if (s.until > t) return 0;
    let n = Infinity;
    for (const [limit, secs] of s.rules) { const u = used(s, secs, t); n = Math.min(n, allowed(kind, limit, secs, user) - u.own.length - u.extra); }
    return Math.max(0, n);
  }
  // What is left in the windows of 5 minutes and longer, the fullest of them. It counts like waitMs and changes no count.
  //   left    requests that fit now, 0 while the site refuses. top: the same with nothing used
  //   back    milliseconds until each further one fits, up to top. next: the first of them, all: the last of them, 0 with none
  //   tight   requests that fit now in the shorter windows. soon: milliseconds until those take the next one
  //   shut    milliseconds until a refusal of the site ends, 0 with none
  //   hour    requests of this program in the last hour, in the background too: the site counts them all for the address
  function budget(kind, user) {
    const t = Date.now(), set = clockAt - t, s = set > 2000 ? moved(S[kind], set) : S[kind]; // the clock was set back, see clock()
    const all = s.rules.map(([limit, secs]) => ({ secs, most: allowed(kind, limit, secs, user), u: used(s, secs, t) }));
    const longest = Math.max(...all.map((w) => w.secs)), long = all.filter((w) => w.secs >= Math.min(PERIOD, longest)), short = all.filter((w) => !long.includes(w));
    const least = (list) => Math.max(0, Math.min(...list.map((w) => w.most - w.u.own.length - w.u.extra)));
    const wait = (list, n) => Math.max(0, ...list.map((w) => freeIn(w.u, w.secs, w.most, n, t)));
    const shut = Math.max(0, s.until - t), left = shut ? 0 : least(long), top = Math.min(...long.map((w) => w.most)), back = [];
    for (let n = left + 1; n <= top; n++) back.push(Math.max(shut, back[back.length - 1] || 0, wait(long, n)));
    return { left, top, back, next: back[0] || 0, all: back[back.length - 1] || 0, tight: shut ? 0 : short.length ? least(short) : left, soon: Math.max(shut, wait(short, 1)), shut, hour: s.own.filter((x) => t - x < 3600e3).length };
  }
  function ghost(kind) {
    const s = S[kind];
    const t = clock();
    s.ghosts.push(t);
    if (s.ghosts.length > 200) s.ghosts = s.ghosts.filter((x) => t - x < 600e3);
  }
  // Takes one request slot. Returns 0; the milliseconds to wait when that is longer than maxWait; or -1 when
  // opt.alive() turned false while it waited. opt.onWait(seconds) reports a wait, and 0 when the wait is over.
  function take(kind, maxWait, opt) {
    const lane = opt && opt.user ? 'user' : 'rest', job = lanes[lane].then(() => takeNow(kind, maxWait, opt || {}));
    if (lane === 'user') asked++;
    lanes[lane] = job.catch(() => 0).then((w) => { if (lane === 'user') asked--; return w; });
    return job;
  }
  async function takeNow(kind, maxWait, opt) {
    let told = -1;
    for (;;) {
      if (opt.alive && !opt.alive()) return -1;
      const w = Math.max(waitMs(kind, opt), lastAt + gap - Date.now(), !opt.user && asked ? 250 : 0);
      if (w > maxWait) return w;
      if (w <= 0) break;
      const secs = Math.ceil(w / 1000);
      if (opt.onWait && w > 1500 && secs !== told) { told = secs; try { opt.onWait(secs); } catch (_) { /* display only */ } }
      await sleep(Math.min(w + 20, 250));
    }
    if (told >= 0 && opt.onWait) { try { opt.onWait(0); } catch (_) { /* display only */ } }
    const s = S[kind];
    const t = clock();
    lastAt = t;
    s.own.push(t);
    if (opt.auto) s.auto.push(t);
    for (const k of ['own', 'auto']) if (s[k].length > 800) s[k] = s[k].filter((x) => t - x < 21600e3);
    changed();
    return 0;
  }
  function note(kind, headers) {
    const s = S[kind];
    const t = clock();
    const rules = parseRules(headers.get('x-rate-limit-ip'));
    if (rules.length) s.rules = rules.map((r) => [r[0], r[1]]);
    s.at = t;
    s.extra = {};
    for (const [count, secs, lock] of parseRules(headers.get('x-rate-limit-ip-state'))) {
      s.extra[secs] = Math.max(0, count - s.own.filter((x) => t - x < secs * 1000).length);
      if (lock > 0) s.until = Math.max(s.until, t + lock * 1000);
    }
    changed();
  }
  // A refusal covers the address, so it stops searches and listing fetches alike.
  function block(kind, seconds) { const t = clock(); for (const k of Object.keys(S)) S[k].until = Math.max(S[k].until, t + seconds * 1000); changed(); }
  const shut = () => { const t = clock(); return Math.max(0, S.search.until - t, S.fetch.until - t); };
  function back(kind, at) {
    const own = S[kind].own;
    let i = own.length - 1;
    while (i > 0 && own[i] > at) i--;
    if (i < 0) return;
    const auto = S[kind].auto, j = auto.lastIndexOf(own[i]);
    if (j >= 0) auto.splice(j, 1);
    own.splice(i, 1);
    changed();
  }
  // Milliseconds until a request of this kind may leave.
  const next = (kind, user) => Math.max(0, waitMs(kind, user), lastAt + gap - Date.now());
  function snapshot() {
    const t = clock();
    const out = { at: t, lastAt, kinds: {} };
    for (const [k, s] of Object.entries(S)) out.kinds[k] = { own: s.own.filter((x) => t - x < 21600e3).slice(-400), auto: s.auto.filter((x) => t - x < 21600e3).slice(-400), rules: s.rules, extra: s.extra, seen: s.at, until: s.until };
    return out;
  }
  // Values from a file are checked: times in the future are dropped and a refusal ends within 2 hours. A file of an older version does not
  // name the searches of the run: every one of them counts as one.
  function restore(j) {
    const t = Date.now();
    if (!j || !j.kinds || !(j.at <= t)) return false;
    for (const [k, s] of Object.entries(S)) {
      const o = j.kinds[k];
      if (!o) continue;
      const times = (list, span) => list.filter((x) => Number.isFinite(x) && x <= t && t - x < span).sort((a, b) => a - b);
      if (Array.isArray(o.own)) { s.own = times(o.own, 21600e3); s.auto = Array.isArray(o.auto) ? times(o.auto, 21600e3) : s.own.slice(); }
      if (Array.isArray(o.rules) && o.rules.length && o.rules.every((r) => Array.isArray(r) && r[0] > 0 && r[1] > 0)) s.rules = o.rules.map((r) => [+r[0], +r[1]]);
      if (o.seen > 0 && o.seen <= t && o.extra && typeof o.extra === 'object') {
        s.at = o.seen;
        s.extra = {};
        for (const [secs, count] of Object.entries(o.extra)) if (+count >= 0) s.extra[secs] = +count;
      }
      if (o.until > t) s.until = Math.min(o.until, t + 7200e3);
    }
    if (j.lastAt > 0 && j.lastAt <= t) lastAt = j.lastAt;
    return true;
  }
  return { waitMs, take, note, block, back, shut, room, ghost, next, budget, gap, snapshot, restore };
}

// What a listing carries besides its price: its id, when it was listed, its seller, its DPS at 20% quality, its rune sockets,
// its corrupted state and its explicit modifiers with their tiers ("S2" in the answer is tier 2, the same numbering
// as the item text). The seller name is used to count one listing per seller. It is kept in memory only.
function listingDetail(r) {
  const it = (r && r.item) || {};
  const mods = [];
  for (const arr of [it.explicitMods, it.fracturedMods, it.desecratedMods, it.craftedMods]) {
    for (const m of arr || []) {
      const text = String((typeof m === 'string' ? m : m && m.description) || '').replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2');
      const tiers = typeof m === 'string' ? [] : ((m && m.mods) || []).map((x) => +String(x.tier || '').replace(/\D/g, '')).filter(Boolean);
      for (const part of text.split('\n')) if (part.trim()) mods.push([part.trim(), tiers.length ? Math.min(...tiers) : 0]);
    }
  }
  const acc = (r && r.listing && r.listing.account) || {};
  // A jewel socket is no rune socket.
  const runes = (it.sockets || []).filter((x) => (x && x.type ? x.type : x) !== 'jewel').length;
  // The defence totals of the site without the bonus of the runes in the item. null on an item with none.
  const ext = it.extended || {};
  const lines = (list) => list.map((d) => readLine(d)).filter((x) => x.values.length).map((x) => [x.tpl, x.values[0]]);
  const plain = (list) => (list || []).map((m) => String((typeof m === 'string' ? m : m && m.description) || '').replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2'));
  const def = ext.ar > 0 || ext.ev > 0 || ext.es > 0 ? withoutRunes({ ar: +ext.ar || 0, ev: +ext.ev || 0, es: +ext.es || 0 }, lines(mods.map((m) => m[0]).concat(plain(it.implicitMods))), lines(plain(it.runeMods))) : null;
  const premium = plain(it.implicitMods).some((t) => PREMIUM_IMPLICIT.test(t));
  // The DPS without the bonus of the runes. null on an item without DPS.
  const all = (list) => list.map((d) => readLine(d)).filter((x) => x.values.length).map((x) => [x.tpl, x.values]);
  const speed = (it.properties || []).find((q) => q && plain([q.name])[0] === 'Attacks per Second');
  const noRunes = +ext.dps > 0 ? dpsWithoutRunes({ dps: +ext.dps, pdps: +ext.pdps || 0, aps: speed ? parseFloat(((speed.values || [])[0] || [])[0]) || 0 : 0 }, all(mods.map((m) => m[0]).concat(plain(it.implicitMods), plain(it.enchantMods))), all(plain(it.runeMods))) : null;
  return { id: (r && r.id) || '', at: Date.parse(r.listing && r.listing.indexed) || 0, dps: +ext.dps || 0, noRunes, def, premium, mods, seller: acc.name || '', sockets: runes, corrupted: !!it.corrupted };
}

// Returns market(body, opt): runs one search and reads its ten cheapest listings.
// o: { fetch, league, cache: { get, set }, limiter, timeout, maxWait }
// opt: { ttl, empty, maxWait, alive, onWait, again, raw, user }: how long the search may wait in the queue, and when to leave it. empty: how
// long a result with no listing is kept, when it is not ttl. A request that runs is ended too when alive() is false. onWait(seconds, why)
// reports a wait. why is 'silent' in the pause after a site fault. again: a refusal that ends inside maxWait is waited for, then the
// request leaves once more. Without it the refusal ends the search.
// Errors: refused is true when the site read the search and does not take it. Every other error is one of the site, the connection
// or a limit, and says nothing about the search. wait: seconds until the next search. own: the wait comes from the app's own share of
// the limit, the site refuses nothing.
// Result: { total, id, url, listings: [{ id, amount, currency, at, dps, noRunes, def, premium, mods, seller, sockets, corrupted }], rest, blank, sent, cached }, { error, wait, sent, url } or { cancelled, sent, url }.
// rest: the next listing ids of the search, for market.more. sent: the searches that left the computer for this result.
// blank: { none, gone }, listings read without a price, and listings that left the site before the read.
// A search whose listings were not read (a refusal, a fault, a closed card) is kept for SHORT. The next try reads its listings only.
// user: the search belongs to a price check of the user (makeLimiter). market.user is the same market with it set.
// market.cached(body) tells whether a result is stored. market.shut(): milliseconds until a refusal of the site ends.
const ANSWER = 15000;       // milliseconds for one answer with its body
const SILENCE = 30000;      // after an answer that did not come, or two unusable ones, no request leaves for this time
const DENIED = [600, 3600]; // seconds without a request after a 401 or 403. Doubled at each repeat, up to the second value
// Faults before a request leaves the computer: no network, no address of the site, no connection.
const NOT_SENT = /ERR_(?:INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|CONNECTION_REFUSED|NETWORK_ACCESS_DENIED)|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH/;
function makeMarket(o) {
  const league = o.league || 'Standard';
  const limiter = o.limiter || makeLimiter();
  const headers = { 'Content-Type': 'application/json', 'User-Agent': UA, Accept: 'application/json' };
  const pending = new Map();
  // Request times in milliseconds, for the time estimate. Start values: checks of 2026-12-24 took 1.67 seconds
  // for one search and one listing read, a second apart. Each answer updates them.
  const took = { search: 400, fetch: 170, n: { search: 0, fetch: 0 } };
  let silentUntil = 0;
  let pauses = 0; // pauses since the last usable answer
  let denied = 0;
  const pause = () => { silentUntil = Date.now() + SILENCE; pauses++; };
  const waitOf = (q) => (q && q.maxWait != null ? q.maxWait : o.maxWait == null ? 20000 : o.maxWait);
  // The pause after a site fault: false when the check was closed in it.
  async function hush(q) {
    for (let told = -1, left; (left = silentUntil - Date.now()) > 0;) {
      if (q.alive && !q.alive()) return false;
      const secs = Math.ceil(left / 1000);
      if (q.onWait && secs !== told) { told = secs; try { q.onWait(secs, 'silent'); } catch (_) { /* display only */ } }
      await sleep(Math.min(left + 20, 250));
    }
    if (q.onWait) { try { q.onWait(0); } catch (_) { /* display only */ } }
    return true;
  }
  // Returns { res, data }, { limited, shut, status }: seconds to wait, shut when the site refuses, { failed, silent, unsent } or
  // { cancelled }. sent: 1 when the request left the computer.
  // In the first pause after a fault the request waits when its maxWait allows it. When the fault is still there after that pause, the
  // requests of the next pauses end at once: { failed, silent, pause: seconds }.
  async function request(kind, url, init, q) {
    q = q || {};
    const start = Date.now(), most = waitOf(q);
    let t0 = 0;
    const back = () => { if (limiter.back) limiter.back(kind, t0); };
    for (;;) {
      const quiet = silentUntil - Date.now(), left = Math.max(0, most - (Date.now() - start));
      if (quiet > 0) {
        if (pauses > 1 || quiet > left) return { failed: true, silent: true, pause: Math.ceil(quiet / 1000), sent: 0 };
        if (!(await hush(q))) return { cancelled: true, sent: 0 };
        continue;
      }
      const w = await limiter.take(kind, left, q);
      if (w < 0) return { cancelled: true, sent: 0 };
      if (w > 0) return { limited: Math.ceil(w / 1000), shut: !!limiter.shut && limiter.shut() > 0, sent: 0 };
      t0 = Date.now();
      if (t0 >= silentUntil) break;
      back(); // the site went silent while this one waited
    }
    const stop = new AbortController();
    let why = '';
    let end;
    const ended = new Promise((_, no) => { end = (w1) => { why = why || w1; stop.abort(); no(new Error(w1)); }; });
    ended.catch(() => {});
    const timer = setTimeout(end, o.timeout || ANSWER, 'time');
    const watch = q.alive ? setInterval(() => { if (!q.alive()) end('closed'); }, 200) : null;
    try {
      const res = await Promise.race([o.fetch(url, Object.assign({ headers, signal: stop.signal }, init || {})), ended]);
      limiter.note(kind, res.headers);
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        const secs = res.status === 429 ? +(res.headers.get('retry-after') || 0) || 60 : Math.min(DENIED[1], DENIED[0] * Math.pow(2, denied++));
        limiter.block(kind, secs);
        return { limited: secs, shut: true, status: res.status, sent: 1 };
      }
      if (res.ok) denied = 0;
      let data = null;
      try { data = await Promise.race([res.json(), ended]); } catch (e) { if (why) throw e; /* an answer that is no JSON: handled by the caller */ }
      const ms = Date.now() - t0;
      took[kind] = took.n[kind]++ ? Math.round(took[kind] * 0.6 + ms * 0.4) : ms;
      if (data && res.status < 500) { pauses = 0; silentUntil = 0; }
      return { res, data, sent: 1 };
    } catch (e) {
      if (why === 'closed') return { cancelled: true, sent: 1 };
      if (why === 'time') { pause(); return { failed: true, silent: true, sent: 1 }; }
      if (NOT_SENT.test(String((e && e.message) || e) + ' ' + ((e && e.cause && e.cause.code) || ''))) { back(); return { failed: true, unsent: true, sent: 0 }; }
      return { failed: true, sent: 1 };
    } finally {
      clearTimeout(timer);
      clearInterval(watch);
    }
  }
  // No answer, a server error (500 to 504) or an answer that is no JSON: one more try after 1.5 seconds. The retry takes its own slot.
  // After a time limit there is no second try. Two such answers in a row start the pause of SILENCE.
  // q.again: a refusal with a time inside the wait of this request is waited for, once.
  async function requestTwice(kind, url, init, q) {
    const start = Date.now();
    const first = await request(kind, url, init, q);
    const both = (r) => Object.assign(r, { sent: r.sent + first.sent });
    const left = waitOf(q) - (Date.now() - start);
    if (first.status === 429 && q && q.again && first.limited * 1000 <= left) return both(await request(kind, url, init, Object.assign({}, q, { maxWait: left })));
    const bad = (r) => r.failed || (r.res && ((r.res.status >= 500 && r.res.status <= 504) || (r.res.ok && !r.data)));
    if (!bad(first) || first.silent || (q && q.alive && !q.alive())) return first;
    await sleep(1500);
    const second = await request(kind, url, init, q);
    if (bad(second) && !second.silent && !second.unsent) pause();
    return both(second);
  }
  // listing index 4: o.onRead({ body, total, at, rows }) gets each answer with its rows as the site sent them. A fault in it leaves the check as it is.
  const tell = (of, rows) => { if (o.onRead) try { o.onRead({ body: of && of.body, total: of ? of.total : 0, at: of ? of.at : Date.now(), rows }); } catch (_) { /* the check goes on */ } };
  const limitText = (n) => (n > 90 ? Math.ceil(n / 60) + ' minutes' : n + ' seconds');
  // A refusal of the site is named as one. The app's own share of the limits is called near.
  const waitText = (r) => (r.shut ? 'The trade site refuses searches from this address for now' + (r.status && r.status !== 429 ? ' (' + r.status + ')' : '') + '.' : 'The trade site limit is near.') + ' Next search in ' + limitText(r.limited) + '.';
  const failText = (r) => (r.unsent ? 'No connection to the trade site.' : 'The trade site did not answer.' + (r.pause ? ' Next search in ' + limitText(r.pause) + '.' : ''));
  // Searches whose listings were not read: key -> { data, at }.
  const found = new Map();
  const unread = (key) => { const e = found.get(key); return e && Math.abs(Date.now() - e.at) < SHORT ? e.data : null; };
  async function run(body, key, ttl, q) {
    const url = searchUrl(league, body);
    let data = unread(key), sent = 0;
    if (!data) {
      const s = await requestTwice('search', TRADE + '/api/trade2/search/poe2/' + encodeURIComponent(league), { method: 'POST', body: key }, q);
      sent = s.sent;
      if (s.cancelled) return { cancelled: true, error: 'Cancelled.', sent, url };
      if (s.limited) return { error: waitText(s), wait: s.limited, own: !s.shut, sent, url };
      if (s.failed) return { error: failText(s), sent, url };
      if (!s.res.ok || !s.data || s.data.error) {
        const said = s.data && s.data.error && s.data.error.message;
        return { error: said || (s.res.ok ? 'The answer of the trade site is not readable.' : 'The trade site ' + (s.res.status >= 500 ? 'did not answer' : 'refused') + ' the search (' + s.res.status + ').'), refused: !!said && (s.res.ok || s.res.status === 400 || s.res.status === 422), sent, url };
      }
      data = s.data;
      for (const k of found.keys()) if (!unread(k)) found.delete(k);
      found.set(key, { data, at: Date.now() });
    }
    const out = { total: data.total || 0, id: data.id, url: searchUrl(league, body, data.id), listings: [], blank: { none: 0, gone: 0 }, sent, at: Date.now() };
    // q.count: listings to read (the craft finder reads 20, in two requests). The ids not read are kept in
    // out.rest for market.more.
    const all = data.result || [];
    const count = Math.min(all.length, Math.max(1, (q && q.count) || SHOWN));
    if (all.length > count) out.rest = q && q.count ? all.slice(count) : all.slice(count, count + SHOWN);
    const of = { body, total: out.total, at: out.at }; // listing index 1: what the read listings belong to
    if (!count) tell(of, []);
    for (let i = 0; i < count; i += SHOWN) {
      const got = await listings(all.slice(i, Math.min(count, i + SHOWN)), data.id, q, undefined, of);
      if (got.lost) found.delete(key); // the site does not know the search any more
      if (got.error && (!i || got.cancelled)) return Object.assign(out, got);
      if (got.error) { out.rest = all.slice(i); out.partial = got.error; break; } // the first part is kept
      out.listings.push(...got.rows);
      for (const k of Object.keys(out.blank)) out.blank[k] += got.blank[k];
    }
    found.delete(key);
    if (o.cache) o.cache.set(key, out, q.empty && !out.total ? q.empty : ttl);
    return out;
  }
  // One listing read of up to 10 ids: { rows, blank } or { error, wait, own, lost }. lost: the site does not know the search.
  // wait: { maxWait, alive }, how long the read may wait in the queue. Without it the read ends with the check of its search, and it
  // waits as long as the search may, at least the usual time: the search is made.
  // of: { body, total, at } of the search, for o.onRead. market.more has none.
  const readWait = (q) => (q && (q.alive || q.maxWait != null) ? { alive: q.alive, onWait: q.onWait, again: q.again, user: q.user, auto: q.auto, maxWait: Math.max(waitOf(null), waitOf(q)) } : null);
  async function listings(ids, queryId, q, wait, of) { // listing index 2
    const f = await requestTwice('fetch', TRADE + '/api/trade2/fetch/' + ids.join(',') + '?query=' + encodeURIComponent(queryId) + '&realm=poe2', null, wait || readWait(q));
    if (f.cancelled) return { cancelled: true, error: 'Cancelled.' };
    if (f.limited) return { error: waitText(f), wait: f.limited, own: !f.shut };
    if (f.failed || !f.data || !Array.isArray(f.data.result)) return { error: f.failed && f.unsent ? failText(f) : 'The listings did not load.', lost: !!f.res && f.res.status >= 400 && f.res.status < 500 };
    tell(of, f.data.result); // listing index 3
    const rows = [], blank = { none: 0, gone: Math.max(0, ids.length - f.data.result.length) };
    for (const r of f.data.result) {
      const price = r && r.listing && r.listing.price;
      if (!r || !r.listing) blank.gone++;
      else if (!(price && price.amount > 0)) blank.none++;
      // q.raw: the listing's item as the site gave it, for the craft finder. The seller stays out of it.
      else rows.push(Object.assign({ amount: price.amount, currency: price.currency }, listingDetail(r), q && q.raw ? { raw: r.item } : {}));
    }
    return { rows, blank };
  }
  function market(body, opt) {
    const key = JSON.stringify(body);
    const hit = o.cache && o.cache.get(key);
    if (hit) return Promise.resolve(Object.assign({}, hit, { cached: true, sent: 0 }));
    // The same search of another check. When that check was closed, this one makes the search itself.
    if (pending.has(key)) return pending.get(key).then((r) => (r.cancelled && opt && opt.alive && opt.alive() ? market(body, opt) : r));
    const job = run(body, key, (opt && opt.ttl) || SHORT, opt || {}).finally(() => pending.delete(key));
    pending.set(key, job);
    return job;
  }
  market.cached = (body) => !!(o.cache && o.cache.get(JSON.stringify(body)));
  // The next listings of a search that was already made: one listing read, no new search.
  // opt: { raw, maxWait, alive, user }.
  market.more = (queryId, ids, opt) => listings((ids || []).slice(0, SHOWN), queryId, opt || {}, opt && (opt.maxWait != null || opt.alive) ? { maxWait: opt.maxWait, alive: opt.alive, user: opt.user } : undefined);
  market.timing = () => ({ search: took.search, fetch: took.fetch, gap: limiter.gap == null ? 1000 : limiter.gap });
  const wait = (user) => () => Math.max(silentUntil - Date.now(), limiter.next ? limiter.next('search', user) : 0); // milliseconds until the next search may leave
  market.wait = wait(false);
  market.shut = () => (limiter.shut ? limiter.shut() : 0);
  const mine = (opt) => Object.assign({}, opt, { user: true });
  market.user = Object.assign((body, opt) => market(body, mine(opt)), market, { more: (queryId, ids, opt) => market.more(queryId, ids, mine(opt)), wait: wait(true) });
  return market;
}

// Trade currency ids -> names in the price table (data/runeshape-prices.json).
const CURRENCY_NAMES = {
  exalted: 'Exalted Orb', chaos: 'Chaos Orb', divine: 'Divine Orb', regal: 'Regal Orb', alch: 'Orb of Alchemy', vaal: 'Vaal Orb',
  annul: 'Orb of Annulment', gcp: "Gemcutter's Prism", aug: 'Orb of Augmentation', transmute: 'Orb of Transmutation', chance: 'Orb of Chance', mirror: 'Mirror of Kalandra'
};
// rates: Exalted Orbs per unit of each trade currency id.
function ratesFrom(items) {
  const rates = { exalted: 1 };
  for (const [id, name] of Object.entries(CURRENCY_NAMES)) {
    const v = items && items[name] && +items[name].value;
    if (v > 0) rates[id] = v;
  }
  return rates;
}
// A price in words: Exalted Orbs under one Divine Orb, Divine Orbs above. exText: the number of Exalted Orbs alone.
const money = sellPrice.money;
const exText = (n) => money(n).replace(/ Ex$/, '');
// The rates line of a card: Divine and Chaos Orbs, and each other currency the asks of its groups use.
function ratesLine(v, rates) {
  const n = (x) => String(x >= 10 ? Math.round(x) : Math.round(x * 100) / 100), list = ['1 Divine = ' + n(rates.divine) + ' Ex'];
  if (rates.chaos) list.push('1 Chaos = ' + Math.round(rates.chaos * 10) / 10 + ' Ex');
  const used = new Set((v.rows || []).flatMap((r) => (r.out && r.out.used) || []));
  for (const id of used) if (!/^(exalted|divine|chaos)$/.test(id)) list.push('1 ' + (CURRENCY_NAMES[id] || id) + ' = ' + (rates[id] > rates.divine ? n(rates[id] / rates.divine) + ' Divine' : n(rates[id]) + ' Ex'));
  return 'Rates: ' + list.join(', ') + '. Asks in other currencies are converted at these rates.';
}

// ---------- verdict ----------
// A measured price comes only from a group of comparable listings with depth: 20 or more listings, bought on click.
// In such a group sellers undercut each other, so its cheapest prices are what the item sells for.
// A full group with 5 to 19 listings gives an estimate from its asks: every listing in it has each searched
// modifier, so it is closer to the item than any wider group. The window names it as an estimate.
// Checked 2026-12-24: five logged jewel checks had full matches asking 5 to 894 Ex and came out at 1 Ex, the price
// of a wider group of 1755 to 2304 listings with one modifier fewer.
// Groups checked for one item, nearest first:
//   full        every searched modifier at 90% of the roll or better, and the defence total of finished armour
//   anysockets  the same with any number of rune sockets
//   anydef      the same with any defence total. defs: 80% of the total, for armour with no searched modifier
//   anylevel    any item level. anybase: any base type
//   relaxed     one searched modifier fewer, then two, then three (loosen), or the lead lines alone (leadGroup)
//   lower       the one searched modifier at 80% of the roll. dps: the DPS alone, or 80% of it
//   solo        one modifier alone, for modifiers that are often bought alone
//   core        the modifiers that have a price alone, together
//   type        every tablet of the type. anyroll: every copy of the unique
//   side        the lead lines alone, read beside a full group of 5 to 19 listings
//   choice      the one more search of the group choice
// The item qualifies for each group, so its price is a lower bound.
// One seller counts once: ten listings of one seller are one offer. Read 2026-12-27: a Ventor's Gamble had ten asks at
// 71 Ex, and ten hours later asks of 8, 8, 9 and 10 Ex.
// Returns {
//   kind, total, url, error, cached   the group and its search
//   ex        the asks in Exalted Orbs, one per seller, rising. asks: the same as facts (id, amount, currency, hours, seller)
//   items     the asks that came with modifiers, for the comparison
//   read      listings read. double: the listings of a seller who is counted already
//   total     listings of the search without the own one. The site counts at most sellPrice.LIMIT: that count stays
//   floor     the group price. counted: need listings or more in the search and 5 or more read. deep: counted, and
//             enough sellers for a day price (sellPrice.MIN_SELLERS). usable: USABLE sellers or more
//   ownEx, ownRow, ownId   the copied item's own listing, left out of the asks
//   queryId, at   the search id and the time of the read
//   out       the listings read that give no ask: { none, gone, rate: [currency ids without a rate], rated: their count }, and used:
//             the currency ids of the asks
// }
function readRow(kind, found, rates, need, extra, own) {
  // own(listing, ex, total): true for the copied item's own listing. The first match is left out of the asks.
  let ownEx = null;
  let ownRow = null;
  const priced = (found.listings || []).map((l) => ({ l, ex: rates[l.currency] ? l.amount * rates[l.currency] : null })).filter((x) => x.ex != null).sort((a, b) => a.ex - b.ex);
  // hours: how long the listing stood when it was read.
  const seen = found.at || Date.now();
  const facts = (x) => ({ id: x.l.id || '', amount: x.l.amount, currency: x.l.currency, ex: x.ex, hours: x.l.at ? Math.max(0, (seen - x.l.at) / 3600e3) : null, seller: x.l.seller || '' });
  const strange = (found.listings || []).filter((l) => !rates[l.currency]), blank = found.blank || {};
  const out = { none: blank.none || 0, gone: blank.gone || 0, rate: [...new Set(strange.map((l) => String(l.currency)))], rated: strange.length, used: [...new Set(priced.map((x) => x.l.currency))] };
  if (own) { const i = priced.findIndex((x) => own(x.l, x.ex, found.total)); if (i >= 0) { ownEx = priced[i].ex; ownRow = Object.assign(facts(priced[i]), { own: true }); priced.splice(i, 1); } }
  const read = priced.length;
  const names = new Set();
  const each = priced.filter((x) => { const n = x.l.seller; if (!n) return true; if (names.has(n)) return false; names.add(n); return true; });
  const ex = each.map((x) => x.ex);
  const has = (x) => (x.l.mods || []).length > 0;
  const items = each.filter(has).map((x) => Object.assign(facts(x), { mods: x.l.mods, dps: x.l.dps || 0, noRunes: x.l.noRunes || null, def: x.l.def || null, premium: x.l.premium, sockets: x.l.sockets || 0, corrupted: !!x.l.corrupted }));
  const asks = each.map((x) => Object.assign(facts(x), has(x) ? {} : { bare: true }));
  const listed = priced.map((x) => { const f = facts(x); return { ex: f.ex, hours: f.hours }; }); // every ask read, also the further ones of a seller
  const matches = found.total || 0;
  const total = Math.max(0, matches - (ownEx != null && matches < sellPrice.LIMIT ? 1 : 0));
  const counted = total >= need && read >= 5;
  return Object.assign({
    kind, total, ex, asks, items, listed, read, double: read - each.length, ownEx, ownRow, ownId: ownRow ? ownRow.id : '', queryId: found.id || '', at: seen,
    floor: lowLevel(ex), counted, deep: counted && ex.length >= sellPrice.MIN_SELLERS, usable: ex.length >= USABLE, url: found.url || '', error: found.error || '', refused: !!found.refused, cached: !!found.cached, out
  }, extra || {});
}
// The listings read that give no ask, as text, or ''.
function blankText(r) {
  const o = (r && r.out) || {}, part = (n, one, many) => (n ? n + (n === 1 ? one : many) : '');
  return [o.rated ? o.rated + ' ask' + (o.rated === 1 ? 's' : '') + ' in ' + o.rate.join(', ') + ' (no rate in the price table)' : '', part(o.none, ' has no price', ' have no price'), part(o.gone, ' left the site before the read', ' left the site before the read')].filter(Boolean).join('; ');
}
// The group price from asks in rising order: the middle of the first three asks that lie within a factor of
// CLUSTER of each other. A single low ask is a mistake or is bought first, so up to two asks under the first such level
// are passed over, or a quarter of the asks when that is more. With no such level: the 3rd cheapest of five or more, the
// 2nd of fewer.
// Groups read on 2026-12-24 (asks in Ex): 62 112 187 250 262 301... gives 250; 50 125 125 301 301 301... gives 125;
// 1806 2107 2107 2107... gives 2107; 25 25 37 41 62 301... gives 25; 6 7 8 8 8... gives 7.
// With no limit the level of a sword with asks of 17, 20 and 30 Divine and then 52, 54 and 55 Divine was 54 Divine. The
// sword was bought at 16.8 Divine.
const passed = (n) => Math.max(2, Math.floor(n / 4));
// The rule that gave lowLevel(ex), as text for the window.
function levelWhy(ex, rates) {
  if (!ex.length) return '';
  for (let i = 0; i + 2 < ex.length && i <= passed(ex.length); i++) if (ex[i + 2] <= ex[i] * CLUSTER) return 'the middle of the lowest three asks that lie close together (' + [ex[i], ex[i + 1], ex[i + 2]].map((x) => money(x, rates)).join(', ') + ')' + (i ? '. ' + i + ' lower ask' + (i === 1 ? ' is' : 's are') + ' passed over' : '');
  const n = ex.length;
  return n >= 5 ? 'the 3rd cheapest of ' + n + ' asks. No three of the lowest asks lie close together' : n >= 2 ? 'the 2nd cheapest of ' + n + ' asks' : 'the only ask';
}
function lowLevel(ex) {
  for (let i = 0; i + 2 < ex.length && i <= passed(ex.length); i++) if (ex[i + 2] <= ex[i] * CLUSTER) return ex[i + 1];
  if (!ex.length) return null;
  return ex.length >= 5 ? ex[2] : ex.length >= 2 ? ex[1] : ex[0];
}
// A wider group counts when it holds a listing that the full group does not have.
function wider(r, full) {
  const ids = new Set((full.asks || []).map((a) => a.id).filter(Boolean));
  return !ids.size || (r.asks || []).some((a) => !a.id || !ids.has(a.id));
}

// Measures the item's market. o: { market, rates, status, onStep }. Returns the verdict with its rows of evidence.
// o.wideWait: a wider search waits in the queue up to this many milliseconds, and o.room is not asked. Without it a
// wider search is skipped when the site limit has no room.
// o.shift: the measured step to the day price, src/goneRate.js dayStep(item class).
// gone rate 3: o.gone(second lowest ask, amount) -> the line about listings at this place that were gone after a day, or ''.
// o.mine: [{ ex, hours, at, id }], the user's own asks of this item: the ask in Exalted Orbs, the hours it stood unsold, the
// time it was seen last, and the id of the listing when it is known. An ask that stood a day caps the day price for OWN_DAYS.
// o.listPrice: the price of a unique in the price table, in Exalted Orbs. It caps the figure of a group at the site's
// count limit when the search for cheaper listings could not run.
// o.moreListings: false leaves out the read of ten more listings when fewer than five sellers were read.
// o.groupChoice: true makes one more search when the first group is too small or too large. Off: no live test yet. A group at the
// site's limit that a second search did not complete gets the search for a too large group in any case.
async function appraise(p, o) {
  const rates = o.rates || { exalted: 1 };
  if (!p.ok) return { kind: 'none', head: p.reason, lines: [], rows: [], url: '' };
  if (!p.unique && !p.picks.length && !p.dps && !p.defs && !p.baseOnly) return { kind: 'skip', head: 'Skip', lines: [p.bare ? 'No search: the item has no modifiers.' : 'No search: no modifier is at a high tier.'], rows: [], url: '' };
  const step = (s) => { try { if (o.onStep) o.onStep(s); } catch (_) { /* display only */ } };
  const rows = [];
  const m = p.picks.length;
  const alive = () => !o.alive || o.alive();
  const gone = { kind: 'none', cancelled: true, head: 'Cancelled', lines: [], rows: [], url: '' };
  const stored = (body) => !!(o.market.cached && o.market.cached(body));
  const exactBody = buildQuery(p, p.picks, o.status);
  const own = ownTest(p, rates, (o.mine || []).map((r) => r.id).filter(Boolean)); // the copied item's own listing
  // Wider searches, in the order they run. One runs when its result is stored, or when the site limit has room
  // for it and for `spare` more searches (o.room()). A skipped search is named in the result.
  let relaxed = null;
  const alone = m >= 2 && !p.tablet ? p.picks.filter((k) => k.weight >= 3).slice(0, 2) : []; // often bought alone: measured alone
  const wide = [];
  // An item with more rune sockets than its class has otherwise: the full search asks for the socket count. The
  // nearest wider group is the same search with any socket count. Every later group leaves the count out too.
  // A crafting base keeps its Exceptional filters in the wider search: they carry its price.
  const sock = !!(p.exc && p.exc.sockets);
  // The filter for the defence total leaves first too.
  const W = (opt) => (p.baseOnly ? opt : Object.assign({ anySockets: true, noDefs: true }, opt));
  if (p.unique && p.pool) {
    // A unique whose lines come from a pool. The full search asks for every line. Then each line is searched alone:
    // the unique with that line and any other lines. The dearest of those groups is the nearest lower bound. Last,
    // the lines that carry a price alone are searched together. When every line is at a similar price, no line
    // stands out: the last search is the unique with all lines but one.
    // Read 2026-12-27: Heart of the Well with extra cold damage 15 of 9 to 15 came out at the price of any copy.
    for (const k of p.picks) wide.push({ kind: 'solo', body: buildQuery(p, [k], o.status, { anySockets: true }), extra: { pick: k }, ttl: LONG, spare: 0, need: UNIQUE_DEPTH });
    wide.push({ kind: 'core', ttl: 0, spare: 0, need: UNIQUE_DEPTH, make: () => {
      const solo = rows.filter((r) => r.kind === 'solo' && r.floor != null && r.ex.length >= 2);
      const top = Math.max(0, ...solo.map((r) => r.floor));
      const core = solo.filter((r) => r.floor >= JUNK && r.floor >= top * POOL_CORE).map((r) => r.pick);
      return core.length >= 2 && core.length < m ? { body: buildQuery(p, core, o.status, { anySockets: true }), extra: { picks: core } } : null;
    } });
    // With too few sellers of that search the lines are searched in pairs: the two dearest, then the first with the third.
    const pair = (at) => () => {
      if (rows.some((r) => r.kind === 'core' && r.ex.length >= sellPrice.MIN_SELLERS)) return null;
      const solo = rows.filter((r) => r.kind === 'solo' && r.floor != null && r.ex.length >= 2).sort((a, b) => b.floor - a.floor);
      const two = [solo[0], solo[at]];
      if (m < 3 || two.some((r) => !r) || two[1].floor < JUNK) return null;
      const picks = p.picks.filter((k) => two.some((r) => r.pick === k));
      if (rows.some((r) => r.kind === 'core' && r.picks.length === 2 && picks.every((k) => r.picks.includes(k)))) return null;
      return { body: buildQuery(p, picks, o.status, { anySockets: true }), extra: { picks } };
    };
    for (const at of [1, 2]) wide.push({ kind: 'core', ttl: 0, spare: 0, need: UNIQUE_DEPTH, make: pair(at) });
    wide.push({ kind: 'relaxed', ttl: 0, spare: 0, need: UNIQUE_DEPTH, extra: { k: m - 1 }, make: () => {
      const solo = rows.filter((r) => r.kind === 'solo' && r.floor != null && r.ex.length >= 2);
      const top = Math.max(0, ...solo.map((r) => r.floor));
      const level = solo.filter((r) => r.floor >= top * POOL_CORE).length;
      return m >= 3 && solo.length === m && level === m ? { body: buildQuery(p, p.picks, o.status, { loose: { must: [], lead: [], leadMin: 0, rest: p.picks, min: m - 1 }, anySockets: true }) } : null;
    } });
  } else if (p.unique && m) {
    // Every searched roll with any socket count, then one roll fewer, then two fewer, then every roll of the unique. A line
    // that every search asks for (keep) stays: another skill or affinity is another item.
    const keep = p.picks.filter((k) => k.keep);
    if (sock) wide.push({ kind: 'anysockets', body: buildQuery(p, p.picks, o.status, { anySockets: true }), extra: {}, ttl: 0, spare: 0, need: UNIQUE_DEPTH });
    const u1 = m >= 2 ? loosen(p.picks, 1) : null;
    const u2 = m >= 3 ? loosen(p.picks, 2) : null;
    if (u1) wide.push({ kind: 'relaxed', body: buildQuery(p, p.picks, o.status, { loose: u1, anySockets: true }), extra: { k: m - 1, loose: u1 }, ttl: 0, spare: 0, need: UNIQUE_DEPTH, then: (r) => { relaxed = r; } });
    if (u2) wide.push({ kind: 'relaxed', body: buildQuery(p, p.picks, o.status, { loose: u2, anySockets: true }), extra: { k: m - 2, loose: u2 }, ttl: 0, spare: 0, need: UNIQUE_DEPTH, when: () => relaxed && !relaxed.deep && !relaxed.error });
    if (keep.length) { const L = loosen(p.picks, m); wide.push({ kind: 'relaxed', body: buildQuery(p, p.picks, o.status, { loose: L, anySockets: true }), extra: { k: keep.length, loose: L }, ttl: 0, spare: 0, need: UNIQUE_DEPTH }); }
    else wide.push({ kind: 'anyroll', body: buildQuery(p, [], o.status, { anySockets: true }), extra: {}, ttl: 0, spare: 0, need: UNIQUE_DEPTH });
  } else if (p.unique && sock) wide.push({ kind: 'anysockets', body: buildQuery(p, [], o.status, { anySockets: true }), extra: {}, ttl: 0, spare: 0, need: UNIQUE_DEPTH });
  if (!p.unique) {
    const add = (kind, body, extra, o2) => wide.push(Object.assign({ kind, body, extra: extra || {}, ttl: 0, spare: 0 }, o2 || {}));
    const build = (picks, opt) => buildQuery(p, picks, o.status, opt);
    const flags = m > 0 && p.picks.every((k) => k.flag && !k.on);
    const opens = p.picks.some((k) => k.open);
    const lines = p.picks.filter((k) => !k.open);
    const steps = lines.length + (opens ? 1 : 0); // the open slots leave as one step
    if (sock && !p.baseOnly) add('anysockets', build(p.picks, { anySockets: true }));
    // A tablet modifier has one tier. The same modifiers at any roll are closer than one modifier fewer.
    if (p.tablet && m) add('lower', build(p.picks.map((k) => (k.floor != null && k.floor < k.min ? Object.assign({}, k, { min: Math.max(1, Math.floor(k.floor)) }) : k)), {}), { all: true });
    // The defence total leaves first. An item with nothing else to search is read again at 80% of its total.
    // An item whose defence lines carry more than each of its other lines keeps the total: one and two of the other lines
    // leave first. Tested 2026-12-28 on 90 helmets: such helmets with asks of 80 to 230 Exalted Orbs came out at 1 to 2 with
    // the total left out.
    // With one other line the total alone is read, at 80%.
    const totalAlone = (when) => add('defs', build([], { anySockets: true, anyLevel: true, defScale: 0.8 / DEFENCE_SHARE }), {}, when ? { when } : {});
    if (p.defs && m && p.defLead) for (const drop of [1, 2]) {
      if (steps <= drop) { if (drop === 1) totalAlone(); break; }
      const L = loosen(p.picks, drop);
      add('relaxed', build(p.picks, W({ loose: L, anyLevel: true, noDefs: false })), { k: L.k, loose: L, defs: true });
    }
    if (p.defs && m) add('anydef', build(p.picks, { anySockets: true, noDefs: true }));
    else if (p.defs) totalAlone();
    // Two other lines and no exact listing: the total alone comes before the two lines without the total. Measured 2026-12-28 on
    // 3 raw listings, asks of 1, 163 and 196 Exalted Orbs: 370, 29 and 2 without this step, 1, 114 and 82 with it.
    if (p.defs && m && p.defLead && steps === 2) totalAlone(() => !rows[0].ex.length);
    // Then any item level. On a crafting base the open slots and the item level leave together, in the next step.
    if ((m || (p.baseOnly && p.exc)) && p.ilvlMin && !flags && !opens && !p.other) add('anylevel', build(p.picks, W({ anyLevel: true })));
    // Three searched lines or more: the same lines on any base type are closer than fewer lines on the base type. With
    // one or two lines the base type sets the price, and any base comes last.
    const anyBase = m && p.baseType && !flags && !p.tablet && !p.other ? () => add('anybase', build(p.picks, W({ anyLevel: true, anyBase: true }))) : null;
    const early = !!anyBase && lines.length >= 3;
    if (early) anyBase();
    // The lead line group comes after one line fewer, so it is read when that group is small. Measured 2026-12-28 on 6 raw
    // listings that the order changes: mean abs ln of figure / ask 1.47 with the lead lines first, 0.57 with one line fewer first.
    const lead = lines.filter((k) => k.weight < 3).length >= 2 ? leadGroup(p) : null; // with one such line the next step is the same
    const leadSlot = { row: null };
    const readLead = () => { if (lead) add('relaxed', build(p.picks, W({ loose: lead, anyLevel: true })), { k: lead.k, loose: lead }, { then: (r) => { leadSlot.row = r; } }); };
    // One line and a damage bar: the damage bar alone. One line and nothing else: the line at 80% of the roll.
    if (m === 1 && !flags && !opens && !p.tablet) {
      const k = p.picks[0];
      if (p.dps) add('dps', build([], W({ anyLevel: true })), { scale: 1 });
      else if (!isWeapon(p.category) && !k.on) {
        // A line with whole numbers has a whole minimum. A minimum of 0 and the first minimum find nothing new.
        const least = k.min * 0.8 / 0.9, whole = Number.isInteger(k.min) && (k.value == null || Number.isInteger(k.value));
        const low = Object.assign({}, k, { min: whole ? Math.floor(least) : Math.max(0.1, cleanNum(least)) });
        if (k.max != null) low.max = -low.min;
        if (low.min > 0 && low.min < k.min) add('lower', build([low], W({ anyLevel: true })), { pick: low });
      }
    } else if (m === 0 && p.dps) add('dps', build([], W({ dpsScale: 0.89 })));
    // Then one, two and three steps fewer.
    let last = null;
    for (const drop of [1, 2, 3]) {
      if (p.tablet && lines.some((k) => k.weight >= 3) && drop > lines.filter((k) => k.weight < 3).length) break; // the line that carries the price stays
      if (steps < (drop === 3 ? 5 : drop + 1)) break;
      const L = loosen(p.picks, drop);
      const before = last;
      const slot = { row: null };
      // A step that keeps every lead line is a part of the lead line group. After that group it finds nothing new.
      const inside = !!lead && !L.gone.some((k) => k.weight >= 3 && !k.open) && L.leadMin === L.lead.length;
      const done = () => inside && leadSlot.row && !leadSlot.row.error;
      add('relaxed', build(p.picks, W({ loose: L, anyLevel: true })), { k: L.k, loose: L }, { then: (r) => { slot.row = r; }, when: () => { if (done()) { slot.row = leadSlot.row; return false; } return !before || (before.row && !before.row.deep && !before.row.error); } });
      last = slot;
      if (drop === 1) readLead();
    }
    if (!last) readLead();
    // Another base type comes last: on a base with a valued implicit, the same lines on other bases sell for less.
    if (anyBase && !early) anyBase();
    for (const k of alone) add('solo', build([soloPick(k)], W({ noDps: true, anyLevel: true, anyBase: true })), { pick: k }, { ttl: LONG, spare: 2 });
    if (alone.length >= 2 && m >= 3) {
      add('core', null, null, { spare: 1, make: () => {
        const core = rows.filter((r) => r.kind === 'solo' && r.deep && r.floor >= JUNK).map((r) => r.pick);
        return core.length >= 2 && core.length < m ? { body: build(core, W({})), extra: { picks: core } } : null;
      } });
    }
    // A tablet: the lines that carry its price alone, then every tablet of its type, rarity and uses.
    if (p.tablet && lines.some((k) => k.weight >= 3) && lines.some((k) => k.weight < 3)) { const L = loosen(p.picks, 0, { leads: true }); add('relaxed', build(p.picks, { loose: L }), { k: L.k, loose: L }); }
    if (p.tablet && m) add('type', build([], { rarity: p.tablet.rarity }), {}, { ttl: LONG });
    if (p.other) for (const w of p.other.wide) add('near', build([], { filters: w.filters, rarity: w.rarity }), { what: w.what, why: w.why || '', flat: !!w.flat });
  }
  // One search is made once. Its result also counts for the later step with the same search.
  const known = new Map([[JSON.stringify(exactBody), null]]);
  for (let i = 0; i < wide.length; i++) {
    const w = wide[i];
    if (!w.body) continue;
    const key = JSON.stringify(w.body);
    if (!known.has(key)) { known.set(key, w); continue; }
    const first = known.get(key);
    if (first && w.then) { const then = first.then; first.then = (r) => { if (then) then(r); w.then(r); }; }
    wide.splice(i--, 1);
  }
  // o.onEta(ms): the time until the verdict. It counts the searches still ahead that are not stored and that the
  // site limit has room for, at the measured request times. from: the next wider search, -1 before the first search.
  const waitMs = () => (o.market.wait ? o.market.wait() : 0);
  const eta = (from, wait) => {
    if (!o.onEta) return;
    if (from < 0 && o.queueWait != null && wait > o.queueWait) return; // the search is refused, no wait to count
    const t = (o.market.timing && o.market.timing()) || { search: 400, fetch: 170, gap: 1000 };
    let r = o.room ? o.room() : Infinity;
    let n = 0;
    // Before the first result only the first search is counted: most items need no wider search.
    if (from < 0) { if (!stored(exactBody)) n++; }
    else {
      for (const w of wide.slice(from)) {
        if (w.body && stored(w.body)) continue;
        if (r >= 1 + w.spare) { n++; r--; }
      }
    }
    const a = Math.max(t.gap, t.search);
    const b = Math.max(t.gap, t.fetch);
    try { o.onEta(n ? Math.round(wait + n * (a + b) - b + t.fetch) : 0); } catch (_) { /* display only */ }
  };
  eta(-1, Math.max(o.delay || 0, waitMs()));
  // A newer copy within o.delay replaces this check before any request is sent.
  if (o.delay) { await sleep(o.delay); if (!alive()) return gone; }
  // The first search may wait in the queue (o.queueWait). o.onWait(seconds) reports the wait.
  // again: a refusal of the site that ends inside that wait is waited for, then the search leaves once more.
  const first = { alive: o.alive, maxWait: o.queueWait, empty: EMPTY, again: true, onWait: (secs, why) => { if (o.onWait) o.onWait(secs, why); eta(-1, waitMs()); } };
  const reads = new Map(); // row -> what it was read from, for a second reading with more listings
  const readGroup = (kind, found, need, extra) => { const x = readRow(kind, found, rates, need, extra, own); reads.set(x, { found, need, extra }); return x; };
  // gone rate 4
  const judge = () => verdict(p, rows, rates, { gone: o.gone, shift: o.shift, mine: o.mine, listPrice: o.listPrice });
  let exact = await o.market(exactBody, first);
  if (exact.cancelled && alive()) exact = await o.market(exactBody, first); // it shared an older check's search
  if (exact.cancelled) return gone;
  let skipped = ''; // 'group' when a wider group was left out, 'single' when only single-modifier searches were
  let cheaper = false; // the listings at the cheapest ask or less, or the lead lines alone, were not searched
  let besides = false;
  // A search that failed through the site, the connection or a limit. Such a result is not kept: a repeat makes the missing searches.
  const broke = (f) => !!f.error && !f.refused && !f.cancelled;
  let fault = false;
  let stopped = false; // a wider group was left out after a fault
  let short = ''; // why the next ten listings of a group were not read
  let full = readGroup('full', exact, p.unique ? UNIQUE_DEPTH : DEPTH, null);
  rows.push(full);
  // The next ten listings of a group with fewer than five sellers in the listings read. This is one listing read and
  // no search, once for a group. The listings are added to the stored search, so a repeat does not read them again.
  const extended = new Set();
  const extend = async (i) => {
    const row = rows[i];
    const src = row && o.moreListings !== false && o.market.more ? reads.get(row) : null;
    if (!src || row.error || !row.total || row.ex.length >= sellPrice.MORE_SELLERS || !src.found.id || !(src.found.rest || []).length || extended.has(src.found)) return false;
    extended.add(src.found);
    const more = await o.market.more(src.found.id, src.found.rest, { maxWait: MORE_WAIT, alive: o.alive });
    if (!alive() || !more || !more.rows) {
      if (more && more.error && !more.cancelled) { short = more.error; fault = fault || !more.wait; }
      return false;
    }
    src.found.rest.splice(0, SHOWN);
    src.found.listings.push(...more.rows);
    if (src.found.blank && more.blank) for (const k of Object.keys(more.blank)) src.found.blank[k] += more.blank[k];
    rows[i] = readGroup(row.kind, src.found, src.need, src.extra);
    if (row.chosen) rows[i].chosen = true;
    return true;
  };
  // The site counts at most sellPrice.LIMIT matches and sorts only those, so cheaper listings can be missing. One more
  // search asks for the listings at the cheapest ask read or less. They are added to the group. Prices of the filter are
  // in Exalted Orbs, other currencies at the site's rate.
  // Read 2026-12-26 to 28: ten searches for a Ventor's Gamble with 10000 matches each gave 9 to 77 Ex.
  if (full.total >= sellPrice.LIMIT && full.ex.length && full.ex[0] >= JUNK && !exact.refused) {
    const body = buildQuery(p, p.picks, o.status, { under: { amount: Math.floor(full.ex[0]) } });
    if (stored(body) || !o.room || o.room() >= 1) {
      const f = await o.market(body, { ttl: 0, alive: o.alive, maxWait: o.wideWait != null ? o.wideWait : MORE_WAIT });
      if (!alive()) return gone;
      if (!f.cancelled && !f.error) {
        const src = reads.get(full).found;
        const ids = new Set(f.listings.map((l) => l.id));
        const all = Object.assign({}, src, { listings: f.listings.concat(src.listings.filter((l) => !l.id || !ids.has(l.id))), rest: (f.rest || []).slice(), id: f.total ? f.id : src.id });
        full = readGroup('full', all, p.unique ? UNIQUE_DEPTH : DEPTH, { under: { ex: full.ex[0], total: f.total }, complete: f.total < sellPrice.LIMIT });
        rows[0] = full;
      } else if (broke(f)) cheaper = fault = true;
    } else cheaper = true;
  }
  // The group choice: one more search with fewer or more lines.
  let chosen = null;
  // It also runs when the first group and the listings at its cheapest ask or less both reach the site's limit: one more line
  // of the item gives a group that can be read. In 25 raw groups that were read whole the one more line gave no better figure
  // (mean abs ln 1.02 without it, 1.15 with it), so it does not run for those.
  const want = !full.error && (o.groupChoice === true || (full.under && !full.complete)) ? choiceQuery(p, full, () => judge().est) : null;
  if (want) {
    const body = buildQuery(p, want.picks, o.status, want.opt);
    if (!stored(body) && o.room && o.room() < 1) skipped = 'group';
    else {
      const f = await o.market(body, { ttl: 0, alive: o.alive, maxWait: o.wideWait != null ? o.wideWait : MORE_WAIT });
      if (!f.cancelled) {
        const x = readGroup('choice', f, DEPTH, { picks: want.picks, tighter: want.tighter });
        x.chosen = !x.error && x.ex.length > 0 && x.total >= CHOICE.least && (x.total <= CHOICE.most || (want.tighter && x.total < full.total));
        rows.push(x);
        if (broke(f)) fault = true;
        if (x.chosen) chosen = x;
      }
    }
  }
  // Few sellers in the full group: more of its listings are read before a wider search.
  if (!chosen && await extend(0)) full = rows[0];
  if (!alive()) return gone;
  // A full group with asks of USABLE sellers or more gives the figure itself. Wider groups run only below that. Ten
  // listings of one seller are one offer.
  // After a fault of the site no further search leaves. Stored searches are still read.
  if (!chosen && !full.deep && !full.usable && wide.length && (!exact.error || exact.refused)) {
    eta(0, waitMs());
    step({ stage: 'wider', exact: full });
    let ran = 0;
    for (let i = 0; i < wide.length && alive(); i++) {
      // The searches run from the closest group outward. The first group with NEAR_ASKS listings read from two sellers
      // or more is the nearest evidence: later searches would add requests and no closer group. A group of one seller
      // gives one ask, so the next search runs. One line alone at 1 Exalted Orb gives no level: the next line is read too.
      // At most MAX_WIDE run for one item (o.maxWide lowers it for the craft window).
      if (rows.some((r) => r !== full && r.floor != null && wider(r, full) && ((r.deep && !(r.kind === 'solo' && (p.pool || r.floor < JUNK))) || (r.read >= NEAR_ASKS && r.ex.length >= 2 && NEAR_KIND.test(r.kind)))) || ran >= (o.maxWide != null ? o.maxWide : p.pool ? m + 3 : MAX_WIDE)) break;
      const w = wide[i];
      let q = w;
      if (w.when && !w.when()) q = null;
      else if (w.make) { const made = w.make(); q = made ? Object.assign({}, w, made) : null; }
      // A pool unique: every line is read. Its searches wait in the queue and are not skipped.
      if (q && fault && !stored(q.body)) { q = null; stopped = true; }
      if (q && o.wideWait == null && !p.pool && !stored(q.body) && o.room && o.room() < 1 + q.spare) skipped = q.kind === 'solo' || q.kind === 'core' ? skipped || 'single' : 'group';
      else if (q) {
        const f = await o.market(q.body, { ttl: q.ttl, alive: o.alive, maxWait: o.wideWait != null ? o.wideWait : p.pool ? POOL_WAIT : 8000 });
        ran++;
        if (broke(f)) fault = true;
        if (!f.cancelled) { const r = readGroup(q.kind, f, q.need || DEPTH, q.extra); rows.push(r); if (w.then) w.then(r); }
      }
      eta(i + 1, waitMs());
    }
  }
  if (!alive()) return gone;
  // A full group of 5 to 19 listings: one more search without the weight 2 lines. Its listings give the level of the lead
  // lines, and an ask in it that is as good as the item and unsold for a day caps the day price.
  // Rings are left out. Read 2026-12-28 on 3 rings with asks of 740 to 1480 Exalted Orbs: 109 to 155 with this cap, 260 to 553
  // without it.
  const side = !chosen && !full.deep && full.usable && o.maxWide == null && p.category !== 'accessory.ring' ? leadGroup(p) : null;
  if (side) {
    const body = buildQuery(p, p.picks, o.status, W({ loose: side, anyLevel: true }));
    if (stored(body) || !o.room || o.room() >= 1) {
      const f = await o.market(body, { ttl: 0, alive: o.alive, maxWait: o.wideWait != null ? o.wideWait : MORE_WAIT });
      if (broke(f)) fault = true;
      if (!f.cancelled) rows.push(readGroup('side', f, DEPTH, { k: side.k, loose: side }));
    } else besides = true;
  }
  if (!alive()) return gone;
  let v = judge();
  // Few sellers in the group behind the figure.
  if (v.sell && v.sell.readMore && await extend(v.from)) v = judge();
  if (!alive()) return gone;
  const why = o.market.shut && o.market.shut() > 0 ? ' not checked: the trade site refuses searches for now.' : ' not checked: the trade site limit is near.';
  if (skipped || stopped) v.lines = v.lines.filter((l) => !/^No wider group/.test(l));
  if (stopped && !v.lines.some((l) => /^One wider search did not run/.test(l))) v.lines.push('Wider groups not checked: the trade site did not answer.');
  if (skipped) {
    v.lines.push((skipped === 'group' ? 'Wider groups' : 'Single modifiers') + why);
  }
  if (cheaper) v.lines.push('Cheaper listings' + why);
  if (besides) v.lines.push('Lead lines alone' + why);
  if (short) v.lines.push('The next listing read did not run: ' + short);
  if (skipped) v.partial = true;
  v.again = !!(skipped || cheaper || besides || fault || short);
  return v;
}

// ---------- the item against the cheapest listings ----------
// The group price reads only prices. This reads what the cheapest listings are and converts each ask to the copied
// item (src/itemValue.js has the method and its numbers). Returns null when the item or the listings carry no lines.
// bare: the DPS without runes on both sides. A stored listing of an older version has the site's DPS only: then both sides use that.
const bareOf = (p, items) => !!p.item.noRunes && (items || []).every((l) => l.noRunes || !(l.dps > 0));
const mineOf = (p, bare) => ({ cls: p.item.itemClass, group: p.group, lines: p.value.lines, dps: isWeapon(p.category) ? (bare ? p.item.noRunes.dps : p.item.dpsQ) || 0 : 0, runes: !!bare && p.item.noRunes.dps < p.item.dpsQ - 0.1, pdps: p.item.pdpsQ || 0, def: p.value.def || null, premium: !!p.value.premium, sockets: p.value.sockets, corrupted: !!p.item.corrupted });
const theirOf = (p, l, bare) => Object.assign({}, l, { lines: listingLines(l.mods), dps: isWeapon(p.category) ? (bare && l.noRunes ? l.noRunes.dps : l.dps) : 0 });
// The group of a crafting base without its open slots holds filled items. The comparison does not rate an open slot, so the
// asks are used as they are.
const filled = (row) => !!(row && row.loose && row.loose.gone && row.loose.gone.some((k) => k.open));
function compare(p, row, rates, ceil) {
  if (!p || p.unique || !p.value || filled(row) || !row || !row.items || row.items.length < 5 || row.floor == null) return null;
  const bare = bareOf(p, row.items);
  return itemValue.appraise(mineOf(p, bare), row.items.map((l) => theirOf(p, l, bare)), { floor: row.floor, ceil: ceil || 0, exact: row.kind === 'full' || !!row.tighter, money: (v) => money(v, rates) });
}

// The one more search of the group choice, or null. est(): the figure of the first group in Exalted Orbs.
//   under CHOICE.least listings   the 3 or 4 heaviest lines at CHOICE.share of the roll
//   over CHOICE.large listings and a figure of JUNK or more   the same search with one more line of the item
function choiceQuery(p, full, est) {
  if (!p || !p.ok || p.unique || p.tablet || p.other || p.baseOnly || p.picks.some((k) => k.flag || k.open)) return null;
  if (full.total < CHOICE.least && p.picks.length >= 3) {
    const heavy = p.picks.slice().sort((a, b) => b.weight - a.weight || a.tier - b.tier).slice(0, p.picks.length >= 5 ? 4 : 3);
    const picks = heavy.map((k) => Object.assign({}, k, { min: Math.max(1, Math.floor(k.value != null ? k.value * CHOICE.share : (k.min / 0.9) * CHOICE.share)) }));
    return { picks, tighter: false, opt: { anyLevel: true, anySockets: true, dpsScale: CHOICE.share / 0.9 } };
  }
  const next = (p.extra || [])[0] || (p.spare || [])[0];
  if (full.total > CHOICE.large && next && est() >= JUNK) return { picks: p.picks.concat([next]), tighter: true, opt: {} };
  return null;
}

// The asks of a group as src/sellPrice.js and the sell-through log read them: one per seller, each with adj, the ask
// adjusted to the item. A unique, a base and a tablet are compared by their search only: their asks are used as they are.
// The own listing is not among them.
function figureRows(p, row) {
  const asks = (row && row.asks) || [];
  if (p.unique || !p.value || !row || !(row.items || []).length || filled(row)) return asks;
  const bare = bareOf(p, row.items);
  const c = itemValue.compareRows(mineOf(p, bare), row.items.map((l) => theirOf(p, l, bare)));
  return c && c.rows.length ? c.rows.concat(asks.filter((a) => a.bare)) : asks;
}
// The price for a sale in about a day from one group of listings (src/sellPrice.js).
// o: { slow, ceil, shift, ... }, the options of sellPrice.sellPrice. mine: the user's own asks from the listing log.
function sellFigures(p, row, rates, o, mine) {
  let rows = figureRows(p, row);
  if (!rows.length) return null;
  if (row.ownRow) rows = rows.concat([row.ownRow]);
  if (mine && mine.length) rows = rows.concat(mine);
  // A unique with rolls and no searched roll: its group holds every roll of the unique.
  const anyRoll = p.unique && (p.rolls || []).length > 0 && !p.picks.some((k) => !k.corruption);
  return sellPrice.sellPrice(rows, Object.assign({ rates, total: row.total, exact: (row.kind === 'full' || !!row.tighter) && !anyRoll, anyRoll }, o || {}));
}

// One to four listings carry every searched modifier: the cheapest of them that is as good as the item or better
// is the nearest price evidence. weaker: every one of them is weaker than the item. good: how many of them set that evidence.
// start: the cheapest exact ask when one or more of them are no better than the item. 0: all are better, or one is not compared. The
// second lowest of three or four was tested 2026-12-28 on 44 stored listings: mean abs ln of figure / ask 0.65, the cheapest 0.45.
// With the whole search left out (12 listings): 1.71 and 1.00.
// old: that ask has stood for STALE_HOURS or more. better: every one of them is better than the item. first: the figure when no wider
// group is deep: start, or with better ones only the lowest ask adjusted to the item (1.35 times lower at most), or ex.
// Left-out test 2026-12-28, mean abs ln of figure / ask, no wider group. One no better, 73 items: ex 0.97, start 0.82, 95% range of
// the change -0.42 to 0.04. Whole search left out, 20 items: 2.25 and 0.98, -2.49 to -0.30. All better, 72 items: ex 0.58, adjusted
// 0.69, and 2.45 to 2.25 with the whole search left out (37 items). Of the asks that had stood a day the figure reached 59%, now 24%.
function nearest(p, full) {
  if (!full || !full.ex.length) return null;
  const bare = bareOf(p, full.items);
  const item = p.value ? mineOf(p, bare) : null;
  const read = (full.items || []).map((l) => ({ ex: l.ex, hours: l.hours, d: item ? itemValue.gap(item, theirOf(p, l, bare)) : null }));
  const good = read.filter((r) => r.d != null && r.d >= -itemValue.SAME).sort((a, b) => a.ex - b.ex);
  const n = full.ex.length, known = read.length === n && read.every((r) => r.d != null);
  const start = known && read.some((r) => r.d <= itemValue.SAME) ? full.ex[0] : 0, better = known && !start;
  const low = start ? read.find((r) => r.ex === start) : null;
  const out = { ex: good.length ? good[0].ex : full.ex[0], weaker: !good.length && known, n, good: good.length || n, start, old: !!low && low.hours >= sellPrice.STALE_HOURS, better };
  out.first = start || (better ? Math.min(...read.map((r) => r.ex * Math.exp(-Math.min(r.d, itemValue.DOWN)))) : out.ex);
  return out;
}

// Every group read for the item, with its listing count and price level. One line for the window.
function groupsLine(p, rows, rates) {
  if (!rows || rows.length < 2) return '';
  const m = (p.picks || []).length;
  const word = p.pool ? 'line' : p.unique ? 'roll' : 'modifier';
  const lineAt = (k) => (k.text ? itemValue.lineName(k.text) : k.label) + (k.flag ? '' : ' ' + cleanNum(k.min) + ' or more');
  const name = (r) => (r.kind === 'full' ? (m ? (m === 1 ? 'the searched ' + word : 'all ' + m + ' ' + word + 's') : p.unique ? 'this unique' : 'the search')
    : r.kind === 'relaxed' ? (r.k ? r.k + ' of ' + m + ' ' + word + 's' : 'one ' + word + ' fewer') + (r.defs ? ' with the defence total' : '')
    : r.kind === 'anysockets' ? 'any socket count' : r.kind === 'anydef' ? 'any defence total' : r.kind === 'defs' ? '80% of the defence total' : r.kind === 'lower' ? (r.all ? 'any roll' : lineAt(r.pick)) : r.kind === 'side' ? 'the lead lines alone' : r.kind === 'anylevel' ? 'any item level' : r.kind === 'anybase' ? 'any base type'
    : r.kind === 'anyroll' ? 'any roll' : r.kind === 'solo' ? (p.unique && r.pick ? lineAt(r.pick) : 'one modifier alone')
    : r.kind === 'core' ? (p.unique && r.picks ? r.picks.map(lineAt).join(' and ') : 'the modifiers with a price alone')
    : r.kind === 'choice' ? (r.tighter ? 'one ' + word + ' more' : 'the ' + r.picks.length + ' heaviest ' + word + 's at ' + CHOICE.share * 100 + '% of the roll') : r.kind === 'dps' ? (r.scale === 1 ? 'the DPS alone' : '80% of the DPS') : r.kind === 'type' ? 'the tablet type' : r.kind === 'near' ? r.what : r.kind);
  const one = (r) => name(r) + ': ' + (r.error && !r.total ? 'not read' : r.total + (r.total >= 10000 ? ' or more' : '') + (!r.ex.length ? '' : r.ex.length >= USABLE ? ' at ' + money(r.floor, rates) : ' from ' + money(r.ex[0], rates)));
  return 'Groups read: ' + rows.map(one).join('; ') + '. Each entry: listings, then the group price ("at") or the cheapest ask ("from").';
}
// The verdict: {
//   kind        'skip' under JUNK, 'ex' under 1 Divine, 'div' from 1 Divine, 'est' an upper bound, 'unknown', 'none'
//   head        "Sell in a day: 28 Divine", with " or more" when the figure is a lower bound. Other heads: "List at 1
//               Exalted", also with " or more", "Estimated from 3 listings: about 45 Divine", "Estimated: 40 Ex or less",
//               "Estimated: 12 Ex to 5 Divine" for a range, "Estimated: 1 Exalted or more" for a weapon to price by hand
//   lines       text lines. The first are "Slow sale: ..." and "Confidence: ..."
//   est         the figure in Exalted Orbs: the amount of the day price. With no day price: the nearest ask. Missing when
//               nothing was measured
//   day, slow   the day price and the slow sale level, unrounded, in Exalted Orbs, or null
//   amount      the amount to list at, { value, currency, ex, text, note }, or null
//   low, high   the ends of a range, in Exalted Orbs: the level of weaker items and the cheapest exact ask. est and amount
//               are the first ask between them. Missing without a range
//   todo        { key: 'list', text } when the head ends with "or more", and for a range. Missing otherwise,
//               src/main/checkView.js then makes the text from the figures
//   confidence  'High', 'Medium', 'Low', or '' when nothing was measured
//   sell        the whole result of sellPrice.sellPrice, or null
//   from        index in rows of the group behind the figure
//   deep        true when the group has its full count of listings and a day price exists
//   group, basis, rows, url
//   partial     true when wider groups were left out
//   again       true when a search or a listing read is missing: the result is not stored, so a repeat makes the missing part
// }
//   fresh       { n, asks, next, held, ex } when fresh asks far under the group were left out. ex: the figure with them
// o.shift: see appraise.
function verdict(p, rows, rates, o) {
  const v = judged(p, rows, rates, o);
  return withoutFresh(p, rows, rates, o, v) || v;
}
// Fresh asks far under the group. The day price is taken from the second lowest ask, so one low ask is passed over and two are not. Two
// asks are left out when all of this holds:
//   both were listed within the last `hours` hours, and the higher one is at most `pair` times the lower one
//   the next ask is `gap` times the higher one or more, under `far` times, and at least `from` Exalted Orbs
//   an ask at the price of the next one has stood `stood` hours or more: that level was there before the two asks came
//   `rest` sellers are left
// The figure is then at most 5% under the next ask. An older low ask is an offer that nobody took: it stays. Three low offers are a level,
// also when one seller has two of them. An ask with no listing time stays. A new price starts the listing time again (18 of 18 read twice).
// Left-out test 2026-12-28 on the stored listings, mean abs ln of figure / ask with the two asks and without them. One pair of asks can
// change many figures (one pair: 24 of 73), so each pair counts once. Own listing left out, then a half or a quarter of the listings kept:
//   without `far`, `pair` and `stood`: 29 pairs, 1.22 and 1.22. 78 pairs, 1.20 and 1.75, 95% range of the change 0.31 to 0.82, and the
//     figures over 5 times the ask rose from 12% to 34%.
//   with them: 3 pairs, 1.05 and 0.43. 15 pairs, 0.97 and 0.86, -0.50 to 0.27. Over 5 times the ask: none and 2%.
//   with them and the whole search left out: 6 pairs, 1.89 and 1.59. 15 pairs, 1.45 and 1.27, -0.58 to 0.23.
// So a gain is not proven. The confidence does not rise with the rule, and from `wide` times on it is Low.
// Read again 4 to 6 hours later: of 5 low asks under 3 hours old 3 were gone and 1 had a higher price. Of 6 older ones 1 was gone.
const FRESH = { least: 2, most: 2, hours: 6, gap: 2, far: 10, pair: 2, stood: sellPrice.STALE_HOURS, rest: 3, wide: 4, from: 10 };
// The same for an item with a price note, when the figure is under half of the note with those asks, and between half of the note and 2 times
// the note without them. One low ask counts here too. The note stands for the level, so `far`, `pair` and `stood` do not apply. Two asks
// under a day old: 184 items, 1.48 and 1.36, -0.28 to 0.07.
const FRESH_NOTE = Object.assign({}, FRESH, { least: 1, hours: sellPrice.STALE_HOURS, far: Infinity, pair: Infinity, stood: 0 });
// row: a row of readRow. Returns { asks: the low asks, next: the ask above them, gap } or null.
function freshLow(row, set) {
  const asks = (row && row.asks) || [];
  for (let n = Math.min(set.most, asks.length - set.rest); n >= set.least; n--) {
    const next = asks[n], gap = next.ex / asks[n - 1].ex;
    if (gap < set.gap || gap >= set.far || next.ex < set.from || (n > 1 && asks[n - 1].ex > asks[n - 2].ex * set.pair * 1.001)) continue;
    if (set.stood && !asks.slice(n).some((x) => x.ex <= next.ex * 1.02 && x.hours != null && x.hours >= set.stood)) continue;
    const low = (row.listed || asks).filter((x) => x.ex < next.ex);
    if (low.length <= set.most && low.every((x) => x.hours != null && x.hours < set.hours)) return { asks: asks.slice(0, n), next, gap };
  }
  return null;
}
// The asks as they are listed: "8 and 12 Chaos", "300 Ex and 1 Divine".
function listedText(asks) {
  const name = (c) => (c === 'exalted' ? 'Ex' : c === 'divine' ? 'Divine' : c === 'chaos' ? 'Chaos' : CURRENCY_NAMES[c] || c);
  return asks.map((x, i) => cleanNum(x.amount) + (asks[i + 1] && asks[i + 1].currency === x.currency ? '' : ' ' + name(x.currency))).join(' and ');
}
// The verdict without the fresh asks, or null when it stays as it is. v: the verdict with them.
function withoutFresh(p, rows, rates, o, v) {
  if (!v || v.day == null || !(v.from >= 0) || p.tablet || p.baseOnly) return null;
  const row = rows[v.from];
  if (row.total >= sellPrice.LIMIT) return null; // the cheapest listings of such a group can be missing
  const half = (notePrice(p.item && p.item.note, rates) || 0) / 2;
  const at = (set, held) => {
    const low = freshLow(row, set);
    if (!low) return null;
    const ids = new Set(low.asks.map((x) => x.id)), stay = (x) => !ids.has(x.id);
    const used = rows.map((r) => {
      const asks = (r.asks || []).filter(stay), ex = asks.map((x) => x.ex);
      return ex.length === r.ex.length || (r !== row && ex.length < set.rest) ? r : Object.assign({}, r, { asks, ex, items: r.items.filter(stay), floor: lowLevel(ex) });
    });
    const fresh = { n: low.asks.length, asks: low.asks, next: low.next, held, level: held || low.gap >= set.wide || v.confidence === 'Low' ? 'Low' : 'Medium', ex: v.est, was: v.amount ? v.amount.text : money(v.est, rates) };
    const w = judged(p, used, rates, o, fresh);
    return w && w.day != null && w.from === v.from && w.est > v.est * 1.01 && (!held || (w.est >= half && w.est <= half * 4)) ? w : null;
  };
  return at(FRESH, false) || (v.est < half ? at(FRESH_NOTE, true) : null);
}
function judged(p, rows, rates, o, fresh) {
  const v = verdictCore(p, rows, rates);
  if (!v) return v;
  const core = v.core;
  delete v.core;
  if (fresh && core && core.from) Object.assign(core, { fresh, minSellers: Math.min(core.minSellers || sellPrice.MIN_SELLERS, FRESH.rest) });
  Object.assign(v, { day: null, slow: null, amount: null, confidence: '', sell: null });
  if (!v.lines || v.kind === 'none') return v;
  const top = core && core.from ? figures(v, p, core, rates, o || {}) : [];
  if (fresh) {
    const one = fresh.n === 1;
    v.fresh = { n: fresh.n, asks: fresh.asks, next: fresh.next, held: fresh.held, ex: fresh.ex };
    v.lines.unshift(fresh.n + ' fresh ask' + (one ? '' : 's') + ' at ' + listedText(fresh.asks) + (one ? ' is' : ' are') + ' left out. The next ask is ' + listedText([fresh.next]) + '. ' + (one ? 'It' : 'The two') + ' may sell first.');
    v.lines.push('Price with the fresh ask' + (one ? '' : 's') + ': ' + fresh.was + (fresh.held ? '. That is under half of the price note.' : '.'));
  }
  if (core && core.from) v.from = rows.indexOf(core.from);
  if (v.amount && / or more$/.test(v.head)) v.todo = { key: 'list', text: 'List at ' + v.amount.text + ' or more' + (core.apart ? '. ' + core.apart : '') };
  v.lines.unshift(...top);
  // A unique: its rolls in their ranges, under the basis line.
  if (p.unique && p.rollLine) v.lines.splice(Math.min(top.length + 1, v.lines.length), 0, p.rollLine);
  const g = groupsLine(p, v.rows || rows, rates);
  if (g) v.lines.push(g);
  return v;
}
const SLOW_PAYS = 2 * JUNK; // Exalted Orbs. A slow sale level from here on is worth a listing beside a day price under JUNK
const kindOf = (ex, rates) => (ex < JUNK ? 'skip' : !rates.divine || ex < rates.divine ? 'ex' : 'div');
// Puts the day price into the verdict: head, figures and detail lines. v.est comes in as the slow sale level, or with
// one to three sellers as the nearest ask. Returns the lines for the top. core: {
//   from         the group behind the figure
//   ceil         the cheapest ask with every searched line, for a wider group
//   bound, less  the figure is a lower bound, an upper bound
//   rows         the compared listings, for the History line
//   minSellers   sellers that a day price needs, when it is not sellPrice.MIN_SELLERS
//   weak         a text that says why the confidence is low, or ''
//   side         the group of the lead lines beside a full group of 5 to 19 listings
//   capped       the group is at the site's count limit and cheaper listings were not read
//   range        { low, high, at, n }: the level of the wider group, the cheapest of the n exact asks, and the figure between them
//   apart        a text that names an exact ask far over the figure, or ''
//   fresh        see withoutFresh. The next ask caps the figure
// }
// Rolled weapon lines that are not rated and not searched (rest[].unrated, see plan). The group sells for its DPS alone.
// Left-out test 2026-12-28 on 818 raw weapons, share of figures within 2 times the ask:
//   High, no such line 90% of 82, with one 40% of 43. Medium: 71% of 177, with one 46% of 106.
//   A line without a number and a figure under HAND_UNDER: 70 weapons of 21 searches, none asked under 3 Exalted Orbs, 57 asked 100
//   or more. No such line and a figure under 3: all 40 asked under 3.
// So a line with a number gives Medium at most. A line without one gives Low, and under HAND_UNDER no price to list at.
const HAND_UNDER = 100; // Exalted Orbs
const unratedOf = (p) => (p.rest || []).filter((r) => r.unrated && !(p.picks || []).some((k) => k.text === r.text));
// The rolls of a unique beside the rolls of the listings at ask or less. true: every one of them stands ROLLS_WORSE or more under the
// item, as the mean place of the rated lines in their ranges (0 the worst roll, 1 the best). A listing that lacks a line gives false.
// Left-out test 2026-12-28 on 296 raw listings of 25 uniques: the figure without the worse listings had a mean abs ln of figure / ask of
// 0.212, without as many listings picked at random 0.210, with all 0.233. So the rolls change the confidence and leave the figure.
// Figures under half the ask: 19% of the 31 raw uniques with this mark, 5% of the 332 others.
const ROLLS_WORSE = 0.05; // half of the tenth of a range that a search lets a roll fall. Not measured
function worseRolls(p, row, ask) {
  const rolls = (p.rolls || []).filter((r) => r.weight > 0 && !r.unsure && !r.less && !r.fixed), low = (row.items || []).filter((l) => l.ex <= ask * 1.001);
  if (!rolls.length || !low.length) return false;
  const place = (valueOf) => {
    let sum = 0, all = 0;
    for (const r of rolls) {
      const x = valueOf(r), w = Math.max(1, r.weight);
      if (x == null) return null;
      sum += w * Math.max(0, Math.min(1, (x - r.lo) / (r.hi - r.lo)));
      all += w;
    }
    return sum / all;
  };
  const own = place((r) => r.value);
  return low.every((l) => {
    const lines = listingLines(l.mods);
    const x = place((r) => {
      const tpl = r.tpl.replace(/ \((?:local|jewel)\)$/, ''), same = lines.find((q) => q.tpl === tpl), other = same ? null : lines.find((q) => q.tpl.replace(/\breduced\b/, 'increased') === tpl);
      return same ? same.value : other ? -other.value : null;
    });
    return x != null && x <= own - ROLLS_WORSE;
  });
}
// The skill level lines of a unique over the lowest level of their range (LEVEL_LINE). Returns null when a listing at ask or less has the
// levels of the item. Otherwise the text that names them, with the cheapest listing read that has them.
function underLevel(p, row, ask, rates) {
  const lines = !p.unique ? [] : p.picks.filter((k) => k.option && k.text && k.value > k.min).map((k) => ({ text: k.text, value: k.value }))
    .concat((p.rolls || []).filter((r) => r.weight > 0 && r.value > r.lo && !p.picks.some((k) => k.text === r.text && k.min >= r.value)).map((r) => ({ text: r.text, value: r.value })))
    .map((k) => Object.assign(k, { tpl: readLine(k.text).tpl })).filter((k) => LEVEL_LINE.test(k.tpl));
  const items = (row.items || []).filter((l) => (l.mods || []).length);
  if (!lines.length || !items.length) return null;
  const same = items.filter((l) => { const has = listingLines(l.mods); return lines.every((k) => has.some((q) => q.tpl === k.tpl && q.value >= k.value)); }).sort((a, b) => a.ex - b.ex)[0];
  if (same && same.ex <= ask * 1.001) return null;
  return 'The listings at this price have a lower level than ' + lines.map((k) => k.text).join(' and ') + '.' + (same ? ' With this level: from ' + money(same.ex, rates) + '.' : '');
}
function figures(v, p, core, rates, o) {
  const row = core.from;
  const unrated = unratedOf(p), effect = unrated.some((r) => r.unrated === 'effect');
  const notRated = unrated.length ? 'Not in the search and not rated: ' + unrated.map((r) => r.text).join('; ') + '.' : '';
  // A group of lead lines beside a full group of 5 to 19 listings: its lowest ask that is as good as the item and stood
  // unsold for a day.
  const beside = core.side ? figureRows(p, core.side).filter((r) => r.d != null && r.d >= -itemValue.SAME && r.hours != null && r.hours >= sellPrice.STALE_HOURS).sort((a, b) => a.ex - b.ex)[0] || null : null;
  // The user's own unsold ask of this item, for OWN_DAYS after it was seen last.
  const mine = (o.mine || []).filter((r) => r && r.ex > 0 && (r.at == null || Date.now() - r.at < OWN_DAYS * 24 * 3600e3)).map((r) => ({ ex: r.ex, hours: r.hours, own: true }));
  // The same limit as in sellPrice.dayPrice, for a range and for one to four sellers: the item did not sell in a day at that ask.
  const listed = (v.rows || []).filter((r) => r !== row && r.ownRow).map((r) => r.ownRow).concat(mine); // also the own listing of another group
  const kept = listed.concat(row.ownRow || []).filter((r) => r.ex > 0 && r.hours != null && r.hours >= sellPrice.STALE_HOURS).sort((a, b) => a.ex - b.ex)[0] || null;
  const under = (ex) => !!kept && kept.ex * sellPrice.UNDER < ex, keptText = kept ? 'Your own listing: unsold for ' + Math.floor(kept.hours) + ' hours at ' + money(kept.ex, rates) + '. The figure is 5% under it.' : '';
  // Under a day: a figure near that ask is the ask (heldAsk in src/sellPrice.js).
  const heldOf = (ex) => sellPrice.heldAsk(listed.concat(row.ownRow || []), ex), hold = (h) => { v.lines.push('Your own listing: unsold for ' + Math.floor(h.hours) + ' hours at ' + money(h.ex, rates) + '. The figure is that price.'); return sellPrice.amountOf(h, rates); };
  const next = core.fresh && !(core.ceil > 0 && core.ceil <= core.fresh.next.ex) ? core.fresh.next.ex : 0;
  const opt = { slow: v.est, ceil: next || core.ceil, shift: o.shift, minSellers: core.minSellers, weak: core.weak || (effect ? notRated : ''), limit: notRated, complete: !!row.complete, unsold: beside, list: core.capped && p.unique ? o.listPrice || 0 : 0, low: core.range ? core.range.low : 0, high: core.range ? core.range.high : 0 };
  const s = sellFigures(p, row, rates, opt, listed);
  if (!s || s.kind === 'none') return [];
  const byNext = !!next && s.by === 'match';
  if (byNext) s.reasons[1] = s.reasons[1].replace('the cheapest listing with every searched line', 'the lowest ask without the fresh ones');
  if (core.fresh && s.day != null) {
    const text = core.fresh.n === 1 ? 'A fresh ask is far under the group.' : 'Two fresh asks are far under the group.', level = core.fresh.level;
    if (s.confidence === 'High' || (level === 'Low' && s.confidence !== 'Low')) { s.confidence = level; s.reasons.splice(2, 0, text); } else s.reasons.push(text);
  }
  // The lead lines alone at less than half the figure: both levels are shown.
  const level = core.side && s.day != null ? sellFigures(p, core.side, rates, {}) : null;
  if (core.side) {
    const L = core.side.loose;
    const names = (list) => list.map((k) => k.name || itemValue.lineName(k.text || k.label)).join(', ');
    v.lines.push('Lead lines: ' + core.side.total + ' listings with ' + names(L.must.concat(L.lead)) + ', without a filter for ' + names(L.gone) + '.' + (level && level.day != null ? ' Day price there: ' + level.amount.text + '.' : ' From ' + money(core.side.ex[0], rates) + '.'));
    if (level && level.day != null && s.day > level.day * 2) { s.confidence = 'Low'; s.reasons.splice(2, 0, 'The lead lines alone are at ' + level.amount.text + '.'); }
  }
  const lessLevel = underLevel(p, row, s.day != null ? s.at : v.est, rates);
  if (lessLevel && s.day != null) { s.confidence = 'Low'; s.reasons.splice(2, 0, lessLevel); }
  // The text stands before the reasons about the distance of the asks.
  if (p.unique && s.day != null && /^(second|stale|wall)$/.test(s.by) && worseRolls(p, row, s.at)) {
    if (s.confidence === 'High') s.confidence = 'Medium';
    const at = s.reasons.findIndex((t, i) => i >= 2 && /^The (?:middle|lowest) ask /.test(t));
    s.reasons.splice(at < 0 ? s.reasons.length : at, 0, 'Listings with worse rolls set this price.');
  }
  // Open modifier slots that the search of this group does not ask for. Read 2026-12-28 on 1679 raw listings with a tier 1 line, 246 of
  // them with two or more open slots: inside one search and at the same value of the lines those slots changed the ask by 0.2%, with
  // a 95% range of -11% to 14%. They are no part of the figure.
  const slots = filled(row) ? p.picks.filter((k) => k.open).map((k) => k.min + (/prefix/.test(k.id) ? ' prefix' : ' suffix') + (k.min === 1 ? '' : 'es')) : [];
  if (slots.length) v.lines.push('Open slots: ' + slots.join(', ') + '. Not counted' + (core.range ? ' in the lowest price.' : '.'));
  // The card shows the first reason for a low level. The counts are in Details then.
  const why = s.confidence !== 'Low' ? '' : lessLevel ? lessLevel : s.kind === 'few' ? 'A day price needs ' + (core.minSellers || sellPrice.MIN_SELLERS) + ' sellers.' : s.kind === 'range' ? 'The ' + core.range.name + ' asks ' + cleanNum(core.range.high / core.range.low) + ' times the level of this group.' : s.reasons[2] || '';
  const conf = 'Confidence: ' + s.confidence + '. ' + (why || s.reasons[0]);
  if (why) v.lines.push('Counts: ' + s.reasons[0]);
  if (row.double > 0) v.lines.push('Sellers: ' + row.double + ' more listing' + (row.double === 1 ? '' : 's') + ' of the same sellers. Each seller counts once, at the cheapest ask.');
  v.confidence = s.confidence;
  if (core.less) { v.confidence = 'Low'; return ['Confidence: Low. ' + (why || s.reasons[0])]; }
  v.sell = s;
  const top = [];
  if (s.day != null) {
    // A figure set by a listing as good as the item, by the cheapest listing with every searched line, by an unsold ask, or by the
    // price table is no lower bound.
    const more = effect || (core.bound && (byNext || !/^(better|match|own|unsold|list)$/.test(s.by))) ? ' or more' : '';
    Object.assign(v, { day: s.day, slow: s.slow, amount: s.amount, est: s.amount.ex });
    v.kind = s.kind !== 'least' ? kindOf(v.est, rates) : more || s.slow >= SLOW_PAYS ? 'ex' : 'skip';
    v.head = (s.kind === 'least' ? 'List at ' : 'Sell in a day: ') + s.amount.text + more;
    if (v.kind === 'skip') top.push('Or skip: the day price is under ' + JUNK + ' Ex.');
    if (s.slowAmount && s.slowAmount.text !== s.amount.text) top.push('Slow sale: ' + s.slowAmount.text + more);
    const at = core.rows ? v.lines.findIndex((l) => /^History: /.test(l)) : -1;
    if (at >= 0) v.lines[at] = itemValue.historyLine(core.rows, v.est, (x) => money(x, rates), 'this price');
  } else if (s.kind === 'range') {
    let r = under(core.range.at) ? Object.assign({}, core.range, { at: kept.ex * sellPrice.UNDER, low: Math.min(core.range.low, kept.ex * sellPrice.UNDER), kept: true }) : core.range;
    const held = heldOf(r.at), same = held && hold(held);
    if (held) r = Object.assign({}, r, { at: held.ex });
    const low = money(r.low, rates), high = money(r.high, rates);
    if (r.kept) v.lines.push(keptText);
    Object.assign(v, { low: r.low, high: r.high, est: r.at, amount: same || sellPrice.listAs(r.at, rates, { rows: row.asks, bound: true }) });
    v.kind = kindOf(Math.max(JUNK, r.at), rates);
    v.head = 'Estimated: ' + low + ' to ' + high;
    const steps = v.amount.text + (r.kept && r.at <= r.low ? '. Your own listing is unsold at ' + money(kept.ex, rates) + '.' : r.at > r.low ? '. Lower it after a day. Lowest: ' + low + '.' : ' or more. ' + (r.n === 1 ? 'One exact match asks ' : 'The ' + r.name + ' asks ') + high + '.');
    v.todo = { key: 'list', text: 'List at ' + steps };
    top.push('First ask: ' + steps);
  } else {
    // One to three sellers, or one to four with every searched line beside a wider group: no day price. The figure is
    // v.est. A lower bound under 3 Exalted Orbs keeps its number: the item is worth more than those listings.
    if (under(v.est)) { v.est = kept.ex * sellPrice.UNDER; core.bound = false; v.lines.push(keptText); }
    const held = heldOf(v.est), same = held && hold(held);
    if (held) { v.est = held.ex; core.bound = false; }
    v.amount = same || sellPrice.listAs(v.est, rates, { rows: row.asks, bound: core.bound });
    v.kind = core.bound && v.est < JUNK ? 'ex' : kindOf(v.est, rates);
    const n = row.asks.length;
    v.head = v.kind === 'skip' ? 'List at ' + v.amount.text : 'Estimated from ' + n + (n === 1 ? ' listing: ' : ' listings: ') + (core.bound ? v.amount.text + ' or more' : 'about ' + v.amount.text);
  }
  if (s.kind !== 'range' && (lessLevel || (effect && v.est < HAND_UNDER))) {
    // No day price: an own listing of the item is not told to go down to it. bound: the estimates of other items count it less.
    Object.assign(v, { kind: 'ex', head: 'Estimated: ' + v.amount.text + ' or more', amount: null, day: null, slow: null, basis: 'bound', todo: { key: 'list', text: 'Price it by hand' } });
    top.length = 0;
  }
  v.deep = !!v.deep && s.day != null;
  if (s.comparable < s.sellers && / comparable, /.test(s.reasons[0])) v.lines.push('Comparable: a listing with a value within 35% of this item, from its lines.');
  top.push(conf);
  if (s.reasons[1]) v.lines.push(s.reasons[1]);
  const more = s.reasons.slice(why && s.day != null ? 3 : 2);
  if (more.length) v.lines.push('Reasons: ' + more.join(' '));
  if (o.gone && s.day != null) { const line = o.gone(s.second, s.amount.ex); if (line) v.lines.push(line); } // gone rate 5
  return top;
}
function verdictCore(p, rows, rates) {
  const full = rows[0];
  const m = p.picks.length;
  // A group of one line alone is a lower bound at any size from USABLE sellers. The dearest of them is the nearest.
  const deep = rows.filter((r) => (r.deep || (r.kind === 'solo' && r.usable && !p.unique)) && r.floor != null && !/^(choice|side)$/.test(r.kind)).sort((a, b) => b.floor - a.floor);
  const choice = rows.find((r) => r.chosen) || null; // the group of the group choice
  // thin: the full group has USABLE asks or more and fewer than DEPTH listings. It gives an estimate.
  const thin = !p.unique && !full.deep && full.usable && full.floor != null;
  // The nearest group: the first wider group in search order with two asks or more. Its listings lack the fewest
  // lines, so its asks are the closest lower bound. Read 2026-12-24 on a Gold Ring with a fractured mana line and
  // four lead lines: three listings with three of the four asked 19, 60 and 199 Divine; 91 listings with two of
  // the four started at 1 Divine. The deeper group was shown and the figure was 1 Divine.
  // A group with the listings of the full group alone is no wider group.
  // Two asks over LONE times the level of the next group are no price. The next group gives the figure and the two are named.
  // Read 2026-12-28: a robe with two listings one line short at 10 and 20 Divine, 27 listings two lines short at 16 Ex. Robes
  // with the same lines were listed at 49 Ex. In 3 such cases of 744 listings the two asks were a median 75 times the ask.
  const nears = rows.filter((r) => r !== full && NEAR_KIND.test(r.kind) && r.floor != null && r.ex.length >= 2 && wider(r, full));
  const lonely = nears.length > 1 && nears[0].ex.length === 2 && nears[1].ex.length >= sellPrice.MIN_SELLERS && nears[0].ex[0] > nears[1].floor * LONE ? nears[0] : null;
  const nearRow = (lonely ? nears[1] : nears[0]) || null;
  // A pool unique: five listings or more with every line are the price. Else the dearest group of single lines.
  // Every group shares lines with the item, so each group price is a lower bound. The dearest one is the nearest.
  const poolBest = () => rows.filter((r) => r !== full && r.floor != null && (r.deep || (r.kind === 'relaxed' && r.ex.length >= 2))).sort((a, b) => b.floor - a.floor)[0] || null;
  // Listings enough and one to three sellers: such a group is used when no group with more sellers was read.
  const lone = () => rows.filter((r) => r !== full && r.counted && r.floor != null && !/^(choice|side)$/.test(r.kind)).sort((a, b) => b.floor - a.floor)[0] || (p.unique && !m && full.counted && full.floor != null ? full : null);
  const best = choice ? choice : thin ? full : p.pool ? (full.deep && full.floor != null ? full : poolBest()) : nearRow || deep[0] || lone();
  const count = (r) => r.total + (r.total >= 10000 ? ' or more' : '');
  // Asks are shown in Divine Orbs when the cheapest is 1 Divine or more.
  const inDiv = (r) => rates.divine > 0 && r.ex[0] >= rates.divine;
  const list = (r) => 'Cheapest ' + r.ex.length + ': ' + r.ex.map((x) => (inDiv(r) ? String(cleanNum(x / rates.divine)) : exText(x))).join(', ') + (inDiv(r) ? ' Divine.' : ' Ex.');
  // Exceptional traits that are search filters.
  const traits = p.exc ? [p.exc.sockets ? p.exc.sockets + ' rune sockets or more' : '', p.exc.quality ? 'quality ' + p.exc.quality + '% or more' : ''].filter(Boolean) : [];
  const baseWhat = 'the base type' + traits.map((t) => ', ' + t).join('');
  const word = p.pool || (p.unique && p.picks.some((k) => k.corruption || k.keep)) ? 'line' : p.unique ? 'roll' : 'modifier';
  const depthN = p.unique ? UNIQUE_DEPTH : DEPTH;
  const state = p.item.corrupted ? 'corrupted' : 'not corrupted';
  const what = m ? (m === 1 ? 'the searched ' + word : 'all ' + m + ' searched ' + word + 's') : p.other ? p.other.what : p.tablet ? 'the tablet type and rarity' : p.baseOnly ? baseWhat + ' and item level' : p.defs ? 'the defence total' : 'the DPS';
  const uses = p.tablet && p.tablet.uses ? ' with ' + p.tablet.uses + (p.tablet.uses === 1 ? ' use' : ' uses') + ' remaining or more' : '';
  // On an item that is not a crafting base the socket count is a filter of the full group only.
  const withSockets = p.exc && p.exc.sockets && !p.baseOnly ? ' with ' + p.exc.sockets + ' rune sockets or more' : '';
  // The defence total is a filter of the full group only too.
  const withDefs = p.defs ? ' with ' + defenceText(p.defs) : '';
  // Base type and item level, when they are filters beside the modifiers.
  const onBase = (m && p.baseType && !p.baseOnly ? ' on the base type ' + p.baseType : '') + uses;
  const onPlain = onBase + (m && p.ilvlMin && !p.baseOnly ? ' at item level ' + p.ilvlMin + ' or more' : '');
  const on = onPlain + withSockets + withDefs;
  const ownRow = rows.find((r) => r.ownEx != null);
  const ownLine = () => { if (ownRow) lines.push('This item\'s own listing: ' + money(ownRow.ownEx, rates) + '. It is left out.'); };
  const lines = [];
  const exact = () => {
    if (full.error) return;
    if (!full.total) lines.push('Exact match: no ' + (full.ownEx != null ? 'other ' : '') + 'listing.');
    else if (full.ex.length) lines.push('Exact match: ' + full.total + ' listing' + (full.total === 1 ? '' : 's') + ', asking ' + (full.ex.length < USABLE ? full.ex.map((x) => money(x, rates)).join(', ') : money(full.ex[0], rates) + ' to ' + money(full.ex[full.ex.length - 1], rates)) + (near && near.weaker ? ', all weaker than this item' : '') + (best && best.chosen && best.tighter ? (full.total >= sellPrice.LIMIT ? '. The site counts at most ' + sellPrice.LIMIT + ' matches, so the' : '. The') + ' group with one more line is read.' : '. Too few ' + (full.total >= depthN ? 'sellers ' : '') + 'to set a price.'));
    else lines.push('Exact match: ' + count(full) + ' listing' + (full.total === 1 ? '' : 's') + ', none of the listings read has an ask that counts.');
  };
  // The listings read that give no ask, of the group behind the figure or of the first group.
  const blank = (r) => { const t = blankText(r); if (t) lines.push('Not counted: ' + t + '.'); };
  const short = (k) => (k.name ? k.name : k.text ? itemValue.lineName(k.text) : String(k.label).replace(/\(range [^)]*\)|\(T\d+\)|\(fractured\)|,? ?total|[\d.]+%?/gi, '').replace(/\s+/g, ' ').trim()) + (k.fractured ? ' (fractured)' : '');
  const wideLine = (r) => {
    const n = count(r) + ' listing' + (r.total === 1 ? '' : 's');
    const has = (p.unique ? ' of this unique' : '') + (r.total === 1 ? ' has ' : ' have ');
    const lineAt = (k) => short(k) + (k.flag ? '' : ' ' + cleanNum(k.min) + ' or more');
    if (p.unique && r.kind === 'solo') return 'Basis: ' + n + has + lineAt(r.pick) + ', with any other lines. ' + list(r);
    if (p.unique && r.kind === 'core') return 'Basis: ' + n + has + r.picks.map(lineAt).join(' and ') + ', with any other lines. ' + list(r);
    if (r.kind === 'choice') return 'Basis: ' + n + has + (r.tighter ? 'every searched modifier and ' + lineAt(r.picks[r.picks.length - 1]) : r.picks.map(lineAt).join(', ')) + '. ' + list(r);
    if (r.kind === 'anydef') return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + what + onPlain + ' with any defence total. ' + list(r);
    if (r.kind === 'lower' && r.all) return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + what + ' at any roll' + onBase + '. ' + list(r);
    if (r.kind === 'lower') return 'Basis: ' + n + has + lineAt(r.pick) + ', 80% of the roll' + onBase + '. ' + list(r);
    if (r.kind === 'defs') return 'Basis: ' + n + ' with 80% of the defence total or more. ' + list(r);
    if (r.kind === 'dps') return 'Basis: ' + n + (r.scale === 1 ? ' with 90% of this DPS or more, without the searched modifier. ' : ' with 80% of this DPS or more. ') + list(r);
    if (r.kind === 'anyroll') return 'Basis: ' + n + ' of this unique with any roll, ' + state + '. ' + list(r);
    if (r.kind === 'type') return 'Basis: ' + n + ' of ' + p.tablet.rarity[0].toUpperCase() + p.tablet.rarity.slice(1) + ' ' + p.tablet.type + 's' + uses + ', any modifiers. ' + list(r);
    if (r.kind === 'near') return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + r.what + '. ' + list(r);
    if (r.kind === 'anysockets') return 'Basis: ' + n + (p.unique ? ' of this unique, ' + state + ',' + (m ? ' with ' + what + ',' : '') : (r.total === 1 ? ' matches ' : ' match ') + what + onPlain) + ' with any number of rune sockets. ' + list(r);
    if (r.kind === 'anylevel' && p.baseOnly) return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + baseWhat + ' at any item level. ' + list(r);
    if (r.kind === 'relaxed' && r.loose) {
      const L = r.loose;
      const names = (list) => list.map(short).join(', ');
      const part = (list, min) => (!list.length || min <= 0 ? '' : min >= list.length ? names(list) : 'at least ' + min + ' of ' + list.length + ' (' + names(list) + ')');
      const parts = [names(L.must), part(L.lead, L.leadMin), part(L.rest, L.min)].filter(Boolean);
      if (parts.length) return 'Basis: ' + n + has + parts.join('; ') + onBase + (r.defs ? withDefs : '') + '. ' + list(r);
    }
    if (r.kind === 'relaxed') return 'Basis: ' + n + has + 'at least ' + r.k + ' of the ' + m + ' searched ' + word + 's' + onBase + '. ' + list(r);
    if (r.kind === 'anylevel') return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + what + onBase + ' at any item level. ' + list(r);
    return 'Basis: ' + n + (r.total === 1 ? ' matches ' : ' match ') + what + ' on any base type. ' + list(r);
  };
  // The few listings with every searched modifier, as the basis of the figure.
  // A unique is read this way only when the full search asks for a socket count: then few listings are usual.
  const near = !p.unique || withSockets || m ? nearest(p, full) : null;
  // The lines that set the price of an item and that the listings of the group can lack.
  const missing = best && best !== full && best.kind === 'relaxed' && best.loose ? lacks(best.loose) : [];
  // Why the figure has low confidence at any count of listings.
  const weak = p.other && ((best && best.why) || p.other.mixed) ? (best && best.why) || p.other.mixed : (p.blind || []).length ? 'Not on the trade site and not compared: ' + p.blind.join('; ') + '.' : missing.length ? 'The listings of this group can lack ' + missing.map(short).join(' and ') + '.' : best && best.kind === 'solo' ? 'The group shares one line with this item.' : best && /^(type|anyroll)$/.test(best.kind) ? 'The searched ' + word + 's are not in the search of this group.' : best && best.kind === 'relaxed' && best.k > 0 && m - best.k >= 3 ? 'The listings can lack ' + (m - best.k) + ' of the ' + m + ' searched ' + word + 's.' : '';
  const nearLine = () => 'Basis: ' + full.total + (full.ownEx != null ? ' other' : '') + ' listing' + (p.unique ? (full.total === 1 ? '' : 's') + ' of this unique' + (m ? (full.total === 1 ? ' has ' : ' have ') + what : '') + withSockets : (full.total === 1 ? ' has ' : 's have ') + what + on) + ', asking ' + full.ex.map((x) => money(x, rates)).join(', ') + '.';
  // The figures, the head and the kind come from figures(). core: the group behind the figure.
  const nearCore = () => ({ from: full, bound: near.weaker });
  // An upper bound is the ask as it is listed: 40 Ex stays 40 Ex.
  const orLess = (r) => money(r.ex[0], rates);
  const failed = rows.filter((r) => r.error).map((r) => (r.refused ? 'The trade site does not take this search. Its answer: ' : '') + r.error)[0] || '';
  const url = (best && best.url) || full.url || '';
  if (!best) {
    const asks = m && !p.tablet && p.picks.every((k) => k.flag && !k.on) ? rows.filter((r) => r.ex.length).sort((a, b) => a.ex[0] - b.ex[0])[0] : null;
    if (asks) {
      exact();
      lines.push('Cheapest ask of ' + count(asks) + ' listing' + (asks.total === 1 ? '' : 's') + (asks.kind === 'full' ? ' with ' + (m === 1 ? 'this passive' : 'these passives') : ' with one of the passives') + '. Fewer than ' + DEPTH + ' listings: no price is measured.');
      return { kind: 'est', head: 'Estimated: ' + orLess(asks) + ' or less', lines, est: asks.ex[0], core: { from: asks, less: true }, rows, url: asks.url || url };
    }
    // One to four listings carry every searched modifier and no wider group is deep: those asks are the evidence.
    if (near) {
      lines.push(nearLine());
      ownLine();
      if (near.weaker) lines.push('Every one of them is weaker than this item.');
      if (near.better) lines.push('Every one of them is better than this item. The figure is the lowest ask adjusted to this item.');
      else if (near.start && !near.weaker && near.ex > near.start) lines.push('As good as this item: an exact match asks ' + money(near.ex, rates) + '.');
      // After a failed search it is not known what the wider groups hold.
      const none = [failed ? '' : 'No wider group of ' + (p.unique ? 'this unique' : 'similar items') + ' has ' + (rows.some((r) => r !== full && r.total >= depthN) ? 'enough asks that count.' : depthN + ' listings.'), near.n >= sellPrice.MIN_SELLERS ? '' : 'The figure comes from asks. No price is measured.'].filter(Boolean).join(' ');
      if (none) lines.push(none);
      blank(full);
      if (failed) lines.push('One wider search did not run: ' + failed);
      return { lines, est: near.first, basis: 'few', core: nearCore(), rows, url };
    }
    // No listing has every searched modifier and no wider group has USABLE asks. The closest group with an ask is
    // named: its listings lack a searched line or sit on another base, so the item is above them.
    const other = p.unique && !m ? null : rows.filter((r) => r !== full && r.ex.length && r.floor != null && (NEAR_KIND.test(r.kind) || (p.pool && /^(solo|core)$/.test(r.kind)))).sort((a, b) => b.floor - a.floor)[0];
    if (other) {
      exact();
      lines.push(wideLine(other).replace(/^Basis:/, 'Nearest:'));
      ownLine();
      lines.push('No listing is as good as this item. The price is the seller\'s choice above the nearest listings.');
      blank(other);
      if (failed) lines.push('One wider search did not run: ' + failed);
      return { lines, est: other.floor, basis: 'few', core: { from: other, bound: true }, rows, url: other.url || url };
    }
    exact();
    ownLine();
    blank(full);
    if (failed) lines.push(full.error ? failed : 'One wider search did not run: ' + failed);
    else if (p.unique) lines.push('Fewer than ' + UNIQUE_DEPTH + ' priced listings of this unique.');
    else if (rows.some((r) => r.total >= DEPTH)) lines.push('No group has an ask that counts. Price it by hand.');
    else if (full.total || rows.length > 1) lines.push('No wider group of similar items has ' + DEPTH + ' listings. Price it by hand.');
    return { kind: 'unknown', head: 'No market price', lines, rows, url };
  }
  if (best === full) {
    // The site counts no further and the search for cheaper listings reached the limit too: the figure is an upper bound.
    if (full.under && !full.complete) {
      lines.push('Basis: ' + count(full) + ' listings ' + (p.unique ? 'of this unique' + (m ? ' have ' + what : '') + ', ' + state + withSockets : 'match ' + what + on) + '. A second search for asks of ' + money(full.under.ex, rates) + ' or less has ' + sellPrice.LIMIT + ' matches or more too. ' + list(full));
      ownLine();
      return { kind: 'est', head: 'Estimated: ' + orLess(full) + ' or less', lines, est: full.ex[0], basis: 'full', core: { from: full, less: true }, rows, url };
    }
    if (p.unique) {
      lines.push('Basis: ' + count(best) + ' listings of this unique' + (m ? ' have ' + what : '') + ', ' + state + withSockets + '. ' + list(best));
      if (!m) lines.push((p.rolls || []).length ? 'No roll of this item is in the upper part of its range. The group is every roll of this unique.' : 'Rolls are not compared.');
    } else {
      lines.push('Basis: ' + count(best) + ' listings match ' + what + on + '. ' + list(best));
      if (thin) lines.push('Fewer than ' + DEPTH + ' listings: the figure is an estimate from asking prices.');
    }
  } else {
    if (NEAR_KIND.test(best.kind) || best.kind === 'choice' || (p.unique && /^(solo|core)$/.test(best.kind))) lines.push(wideLine(best));
    else if (best.kind === 'solo') lines.push('Basis: ' + count(best) + ' listings with one modifier alone: ' + best.pick.label + '. ' + list(best));
    else if (best.kind === 'anyroll') lines.push(wideLine(best), 'No group with the searched rolls has ' + depthN + ' listings. The figure is the level of any roll.');
    else if (best.kind === 'core') lines.push('Basis: ' + count(best) + ' listings with ' + best.picks.map((k) => k.label).join(' and ') + '. ' + list(best));
    if (!best.deep) lines.push('Fewer than ' + (best.counted ? sellPrice.MIN_SELLERS + ' sellers' : depthN + ' listings') + ' in this group: the figure is an estimate from asking prices.');
    if (best.kind === 'relaxed') lines.push('This item has every searched ' + word + '. ' + (full.total ? 'The group also holds listings that lack one or more of them.' : 'Each listing of the group lacks at least one.'));
    if (missing.length) lines.push('Missing: the listings can lack ' + missing.map(short).join(' and ') + '.');
    if (p.pool && /^(solo|core)$/.test(best.kind)) lines.push('This is the dearest group that shares lines with this item. Its listings can lack the other lines, so the figure is a lower bound.');
    if (best.kind === 'type') lines.push('The modifiers of this tablet are not in that search. The figure is the price level of its type.');
    if (withSockets) lines.push('This item has ' + p.exc.sockets + ' rune sockets, one more than its item class has otherwise. The group is searched without the socket count.');
    if (lonely && best === nearRow) lines.push(wideLine(lonely).replace(/^Basis:/, 'Nearer:'));
    const wider = deep.find((r) => r !== best && r !== full && r !== lonely && NEAR_KIND.test(r.kind));
    if (wider) lines.push(wideLine(wider).replace(/^Basis:/, 'Wider:'));
    exact();
  }
  if (best === full && full.under) lines.push('Cheaper listings: a second search for asks of ' + money(full.under.ex, rates) + ' or less has ' + full.under.total + ' listings.');
  ownLine();
  blank(best);
  if (failed) lines.push('One wider search did not run: ' + failed);
  // A wider group is a lower bound. The cheapest listing that has every searched modifier is an upper bound.
  const ceil = best !== full && near && !near.weaker ? near.ex : 0;
  const cmp = compare(p, best, rates, ceil);
  // The figure is the cheapest ask with two asks, and with one to three asks of the full group. With three asks of a wider
  // group of gear it is the group price, and at most the cheapest ask that stood unsold for a day.
  // Measured 2026-12-28 on 64 raw listings, mean abs ln of figure / ask and the share within 2 times: the group price 0.76 and
  // 73%, the cheapest ask 0.88 and 67%, this rule 0.68 and 78%.
  const nearestOnly = best.ex.length <= (best === full ? sellPrice.MIN_SELLERS - 1 : 2);
  const three = best !== full && !cmp && !p.unique && !p.tablet && best.ex.length === 3;
  const old = three ? best.asks.find((a) => a.hours != null && a.hours >= sellPrice.STALE_HOURS) : null;
  const stood = old && old.ex < best.floor ? old.ex : 0;
  if (cmp) {
    lines.push('Group price: ' + money(best.floor, rates) + ', ' + levelWhy(best.ex, rates) + '.' + (Math.abs(Math.log(cmp.price / best.floor)) > 0.03 ? ' Slow sale level for this item: ' + money(cmp.price, rates) + ', after the comparison below.' : ''));
    lines.push(...cmp.lines);
  } else if (nearestOnly) lines.push('Group price: ' + money(best.ex[0], rates) + ', ' + (best.ex.length === 2 ? 'the cheaper of two asks.' : best.ex.length === 1 ? 'the only ask.' : 'the cheapest of ' + best.ex.length + ' asks.'));
  else if (stood) lines.push('Group price: ' + money(stood, rates) + ', the cheapest of three asks that has stood unsold for a day.');
  else lines.push('Group price: ' + money(best.floor, rates) + ', ' + levelWhy(best.ex, rates) + '.');
  const est = cmp ? cmp.price : nearestOnly ? best.ex[0] : stood || best.floor;
  // Listings with every searched modifier ask twice the wider group's figure or more. They are near evidence, and asks far over a
  // level leave slowly. The figure stands between that level and the exact ask, at PLACE on a log scale. The level is the lower end.
  // Three or four of them, with one that is no better than the item: UNDER times the cheapest, and no range.
  // Better ones only: at most RANGE_TOP times the level, and the level itself on an amulet.
  // Left-out test 2026-12-28 on 2735 stored listings, full and thinned pools. Mean abs ln of figure / ask, and the share of listings that
  // had stood a day at their ask while the figure was that ask or more:
  //   one or two asks, one no better than the item, under a day old (147 items): the ask itself 0.61 and 60%, this figure 0.65 and 33%.
  //     Whole search left out (67 items): 1.20 and 1.17, 95% range of the change -0.07 to -0.01.
  //   the same, a day old or more (63 items): 0.92 and 53%, this figure 1.00 and 32%. Whole search left out (22 items): 1.56 and 1.16,
  //     -0.79 to -0.04.
  //   one or two better ones only, without amulets (328 items): the geometric middle 1.40, this figure 1.41. Whole search left out
  //     (260 items): 1.92 and 1.81, -0.15 to -0.07.
  //   three or four better ones only (133 items): the cheapest 1.82, this figure 1.68. Whole search left out (114 items): 2.81 and 1.79,
  //     -1.29 to -0.69. The median figure / ask fell from 10.0 to 1.6.
  // The weights were read from the same listings. Read on one half of the sellers, 200 splits, the lowest error is at 0.95 for fresh (middle
  // 80%: 0.90 to 1.00), at 0.60 for old (0.45 to 0.85) and at 0.25 for better (0.10 to 0.30).
  // A tablet keeps the wider group's figure at any count: unsold tablets stood beside such asks at a quarter of them.
  const far = best !== full && !choice && !!near && near.ex >= est * 2;
  const start = far && !p.tablet && near.start > est ? near.start : 0, top = near ? start || near.ex : 0;
  if (far && !p.tablet && near.good > RANGE_ASKS && !near.better) {
    const keep = lines.filter((l) => /^(This item's own listing|One wider search)/.test(l)).concat((cmp ? cmp.lines : []).filter((l) => /^Carries:/.test(l)));
    const basis = lines.find((l) => /^Basis:/.test(l)) || '';
    const out = [nearLine()].concat(keep), step = start && !near.weaker ? sellPrice.UNDER : 1;
    if (near.weaker) out.push('Every one of them is weaker than this item.');
    if (basis) out.push(basis.replace(/^Basis:/, 'Weaker:'));
    out.push('Level: weaker items ' + money(est, rates) + '. The figure is ' + (step < 1 ? '5% under ' : '') + 'the ' + (top === full.ex[0] ? 'cheapest' : 'cheapest as good as this item') + ' of ' + near.n + ' asks. No price is measured.');
    return { lines: out, est: Math.max(est, top * step), group: best.floor, basis: 'few', core: Object.assign(nearCore(), { minSellers: USABLE }), rows, url };
  }
  const name = !near ? '' : near.n === 1 ? 'one exact match' : 'cheapest exact match' + (top > full.ex[0] ? ' as good as this item' : '');
  if (start && !near.weaker && near.ex > start) lines.push('As good as this item: an exact match asks ' + money(near.ex, rates) + '.');
  const apart = far ? 'The ' + name + ' asks ' + money(top, rates) + ', ' + cleanNum(top / est) + ' times the level of this group.'
    : lonely && best === nearRow ? 'Two nearer listings ask ' + money(lonely.ex[0], rates) + ' or more, ' + cleanNum(lonely.ex[0] / est) + ' times the level of this group.' : '';
  const between = (w) => est * Math.pow(top / est, w);
  const range = far && !p.tablet ? { low: est, high: top, at: start ? between(near.old ? PLACE.old : PLACE.fresh) : p.category === 'accessory.amulet' ? est : Math.min(est * RANGE_TOP, between(near.better ? PLACE.better : PLACE.open)), n: near.n, name } : null;
  const atCeil = !!(cmp && cmp.bounded === 'ceil');
  // Most sellers of a wider group are stronger than the item: the figure is the adjusted level, with no "or more".
  const outclassed = !!(cmp && cmp.bounded === 'stronger');
  const allLines = best === full || !!best.tighter;
  const bound = !(atCeil || outclassed || best.flat || (allLines && !(cmp && cmp.more))); // flat: a group of other items (src/otherPrice.js)
  // deep: the group behind the figure has the full count of listings (DEPTH, or UNIQUE_DEPTH for a unique).
  const side = best === full ? rows.find((r) => r.kind === 'side' && r.floor != null) || null : null;
  return {
    lines, est, group: nearestOnly || three ? est : best.floor, basis: thin && best === full ? 'thin' : best.kind, deep: !!best.deep, rows, url,
    core: { from: best, ceil, bound, range, rows: cmp ? cmp.rows : null, weak: apart || weak, apart: far ? apart : '', side, capped: best.total >= sellPrice.LIMIT && !best.complete }
  };
}

// ---------- price index ----------
// data/price-index.json is built by scripts/build-price-index.js from sampled listings in five price bands per
// item type. Each modifier at a tier range has points: how much more often it is on listings of 150 Ex and up than on
// listings of 15 Ex and under. An item's points are added and read off the band curve. The result is a rough first figure.
function tierBucket(t) { return !t ? 'b' : t <= 2 ? 'a' : t <= 4 ? 'b' : 'c'; }
function indexKeys(feats, props, cat) {
  const keys = [];
  for (const f of feats || []) keys.push({ key: f.n + '|' + tierBucket(f.tier), label: f.label || '' });
  for (const [name, cuts] of Object.entries((cat && cat.props) || {})) {
    const v = props && +props[name];
    if (!(v > 0) || !cuts) continue;
    if (v >= cuts[1]) keys.push({ key: name + '|a', label: name + ' ' + v });
    else if (v >= cuts[0]) keys.push({ key: name + '|b', label: name + ' ' + v });
  }
  return keys;
}
function scoreKeys(keys, cat) {
  let score = 0;
  const drivers = [];
  for (const k of keys) {
    const pts = cat.points[k.key] || 0;
    if (pts > 0) { score += pts; drivers.push({ label: k.label, pts }); }
  }
  return { score, drivers: drivers.sort((a, b) => b.pts - a.pts) };
}
// curve: [[points, Exalted Orbs], ...] by rising points. Between two bands the price moves on a log scale.
function curvePrice(curve, score) {
  if (!curve || !curve.length) return null;
  if (score <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [s0, p0] = curve[i - 1];
    const [s1, p1] = curve[i];
    if (score > s1) continue;
    const t = s1 > s0 ? (score - s0) / (s1 - s0) : 1;
    return Math.exp(Math.log(p0) + t * (Math.log(p1) - Math.log(p0)));
  }
  return curve[curve.length - 1][1];
}
// The index is built from asking prices. Measured against 12 rings on 2026-12-23 they ran 4 to 50 times above the
// measured price, so the overlay does not show index figures. scripts/build-price-index.js still uses the code above.

// ---------- the figure before a search ----------
// p: a plan. A Unique of any class works, also a flask or a relic, which plan() refuses.
// store: { checks, uniques, uniquesAsOf, targets }, see src/firstEstimate.js. o: { table, tablets, now }. table: the stack price
// table, for tablets. tablets: tabletValues(). Returns { ex, text, line, ... } or null. text is '' when line says why there is no figure.
function firstFigure(p, store, rates, o) {
  if (p && p.tablet) return tabletEstimate(p, o && o.table, rates, { values: o && o.tablets, now: o && o.now });
  if (p && p.other) return require('./otherPrice').figure(p, o && o.table, rates);
  const e = require('./firstEstimate').estimate(p, store, rates, o); // that file reads CLASSES of this one
  const row = !(e && e.text) && p && p.unique && o && o.table && o.table.items && o.table.items[p.item.name];
  return row && row.value > 0 ? { ex: row.value, text: 'about ' + sellPrice.wholeText(row.value, rates), line: 'poe.ninja price of ' + p.item.name + ', ' + (o.table.asOf || 'unknown date') + '. Rolls are not compared.' } : e;
}

// ---------- the estimate up to version 1.4.5 ----------
// firstFigure() replaces it on the card. It stays for the comparison in scripts/test-first-estimate.js and for
// scripts/seed-price-checks.js.
// Every measured check is stored as a record: item type, the searched modifiers with their tiers, the DPS and the
// measured price. A new item is compared with every record. Distance: the difference in modifier strength (rule
// weight times a tier factor, summed over the searched modifiers), the difference in the count of strong T1-T2
// modifiers, another item type, and the DPS ratio for weapons. A shared modifier at a near tier pulls two items
// together. The estimate is the geometric mean of the three nearest measured prices.
// Tested on 58 checks of 2026-12-23, each left out in turn: 47 within a factor of 3; 10 of the 13 items of 5 Ex
// or more came out at 2.5 Ex or more; 1 item under 5 Ex came out at 5 Ex or more.
// Uniques: the poe.ninja price of the unique, by name, base type and corrupted state.
const TIER_FACTOR = (t) => (t && t <= 2 ? 1 : t && t <= 4 ? 0.6 : 0.25);
const isWeapon = (cat) => /^weapon\./.test(cat || '');
function features(p) {
  const picks = p.picks || [];
  return {
    cat: p.category || '',
    w: Math.round(picks.reduce((a, k) => a + (k.flag ? 0 : (k.weight || 1) * TIER_FACTOR(k.tier)), 0) * 100) / 100,
    top: picks.filter((k) => !k.flag && k.tier && k.tier <= 2 && (k.weight || 1) >= 2).length,
    dps: (p.item && (p.item.dpsQ || p.item.dps)) || 0, // at 20% quality, the trade site's scale
    ids: picks.map((k) => [k.id, k.tier || 9]),
    exc: p.exc ? 1 : 0 // an Exceptional item: sockets or quality above the usual limit are search filters
  };
}
function distance(a, b) {
  let x = Math.abs(a.w - b.w) + Math.abs(a.top - b.top) * 0.5;
  if (a.cat !== b.cat) x += 1.5;
  if (!!a.exc !== !!b.exc) x += 3;
  if (isWeapon(a.cat) && isWeapon(b.cat) && a.dps && b.dps) x += Math.abs(Math.log(a.dps / b.dps)) * 3;
  const tiers = new Map(b.ids || []);
  for (const [id, t] of a.ids) if (tiers.has(id) && Math.abs(tiers.get(id) - t) <= 1) x -= 0.3;
  return x;
}
// store: { checks: [record], uniques: { '<name>': [{ base, ex, corrupted, listings }] }, uniquesAsOf }
// Returns { ex, text, line } or null. text reads "about 5 Ex" or "5 Ex or more".
function estimate(p, store, rates) {
  if (!p || !p.ok || !store) return null;
  const it = p.item || {};
  if (p.unique) {
    // The stored figures are for the unique by name. A result measured with searched rolls (c.rolls) is not one.
    const anyRoll = (p.picks || []).length ? 'The figure is for any roll. The measured price searches the high rolls of this item.' : 'Rolls are not compared.';
    const rows = (store.uniques && store.uniques[it.name]) || [];
    const fits = rows.filter((r) => !r.base || !it.base || r.base === it.base);
    const row = fits.find((r) => !!r.corrupted === !!it.corrupted) || fits[0] || rows[0];
    if (row) return { ex: row.ex, text: 'about ' + money(row.ex, rates), line: 'poe.ninja price of ' + (store.uniquesAsOf || 'unknown date') + (row.listings ? ', ' + row.listings + ' listings' : '') + '. ' + anyRoll };
    const before = (store.checks || []).filter((c) => c.unique && !c.rolls && c.item === it.name && c.ex > 0).pop();
    if (before) return { ex: before.ex, text: 'about ' + money(before.ex, rates), line: 'Measured on ' + before.at + ' for this unique. ' + anyRoll };
    return null;
  }
  const f = features(p);
  // Nothing to compare (no searched modifier with a number, no DPS): the item is compared with the weakest
  // stored checks of its own type.
  const plain = !f.w && !f.dps;
  let pool = (store.checks || []).filter((c) => !c.unique && c.ex > 0);
  // Records measured with an older method ran low. They are used only until eight records of this method exist.
  const current = pool.filter((c) => c.m >= METHOD);
  if (current.length >= 8) pool = current;
  if (plain) { const same = pool.filter((c) => c.cat === f.cat); if (same.length >= 3) pool = same; }
  if (pool.length < 3) return null;
  const near = pool.map((c) => ({ c, x: distance(f, c) })).sort((a, b) => a.x - b.x).slice(0, 3).map((n) => n.c);
  const ex = Math.exp(near.reduce((a, c) => a + Math.log(c.ex), 0) / near.length);
  // Stronger than the three nearest records: the figure is a floor.
  const byDps = isWeapon(f.cat) && f.dps > 0 && !f.ids.length;
  // An Exceptional item with no Exceptional record among the three nearest: the figure is a floor.
  const noExc = !!f.exc && !near.some((c) => c.exc);
  const more = noExc ? true : plain ? false : byDps ? f.dps > 1.15 * Math.max(...near.map((c) => c.dps || 0)) : f.w > 1.5 + Math.max(...near.map((c) => c.w || 0));
  const prices = near.map((c) => exText(c.ex)).sort((a, b) => a - b);
  return {
    ex,
    text: more ? money(ex, rates) + ' or more' : 'about ' + money(ex, rates),
    line: (plain ? 'No modifier with a compared roll. From the 3 weakest of ' : 'From the 3 most similar of ') + pool.length + ' measured checks: ' + prices[0] + ', ' + prices[1] + ' and ' + prices[2] + ' Ex.' +
      (noExc ? ' None of them is an Exceptional item.' : more ? (byDps ? ' No stored check has this much DPS.' : ' No stored check has modifiers this strong.') : '')
  };
}

// listing index 5: magicBaseType and raised read a copied item like the listings of the site
module.exports = { ratesLine, blankText, magicBaseType, raised, statNumber, firstFigure, unidentifiedCard, tabletValues, stackEntry, stackFigure, defenceText, choiceQuery, sellFigures, figureRows, CHOICE, tabletEstimate, TABLET_CATEGORY, CLUSTER, socketCap, loosen, nearest, ownTest, notePrice, weigh, tierOk, CLASSES, plan, appraise, verdict, freshLow, FRESH, FRESH_NOTE, readRow, compare, ownLines, listingLines, listingDetail, estimate, features, distance, makeMarket, makeLimiter, parse, buildQuery, exactLines, searchUrl, ratesFrom, money, norm, readLine, tierBucket, indexKeys, scoreKeys, curvePrice, lowLevel, LEVEL_ROLL, UA, DEPTH, USABLE, JUNK, METHOD };
