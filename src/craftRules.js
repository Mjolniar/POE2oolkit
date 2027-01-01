'use strict';
// Craft rules for Path of Exile 2, version 1.0: the state of an item being crafted and what each currency does to it.
// Pure code. Nothing here sends a request.
//   fromItem(item, text)     state of a parsed item (src/priceCheck.js parse), or null for an item class with no list
//   slots(state)             used and open prefix and suffix slots
//   addable(state, opt)      modifiers an orb can add: [{ mod, tiers: [{ t, w }], w }] with roll weights
//   actions(state)           every currency step the planner knows, with can: '' or the reason it cannot be used
//   apply(state, action, rng)   one random result of a step (a new state)
//   addTable(state, action)  every single modifier a step can add, with its chance: [{ mod, t, p, lo, hi, src }]
//   odds(state, action, test)  chance that a step adds a modifier test(mod, t) accepts: { p, lo, hi, trust, src }, or null
//   boneOdds(state, action, test)  the same for a desecration reveal, low and high end by both reveal models
//   lockOdds(state, actions, test)  chance that one of the steps shown by Hinekora's Lock gives such a modifier
//   unranked(state)          why a plan for the item gets no profit rank ('' when its roll weights have a source)
//   sample(state, action, test, runs, seed)  the chance from runs, for a step with no exact form
//   props(state)             damage and defence property values of the state
// state.odds = { end: 'lo' | 'hi', want: [ref, ...] } runs every step at one end of its range: the wanted lines at the low
// or high end of their weight, the others at the opposite end, and the reveal model of that end.
// Marks and the bench: src/craftMarks.js. Vaal Orb and its follow-up items: src/craftCorrupt.js.
// Sources of the rules, read 2026-12-25 to 2026-12-27: the game's keyword texts (RePoE export 1.0.1.2.2), poe2db.tw, the
// rule tables of POE2 How To Craft (game 1.0.1), LazyPoe2 0.3.45 and pyoe2-craftpath. Chances that no source publishes are
// in data/craft-odds.json.
const cd = require('./craftData');
const { CLASSES } = require('./priceCheck');

const OWN = new Set(['explicit', 'fractured', 'desecrated', 'crafted']);
const RARE_CAP = { jewel: 2, tablet: 2 };
// Item classes the price check does not read, and their group here.
const OTHER = { 'Life Flasks': 'flask', 'Mana Flasks': 'flask', Charms: 'charm', Tablet: 'tablet', Waystones: 'waystone', Relics: 'relic' };
const groupOf = (cls) => (CLASSES[cls] ? CLASSES[cls][0] : OTHER[cls] || '');
// Steps the item groups below take. Sources: https://poe2db.tw/us/Tablet and the relic page of Maxroll's bench guide.
// A relic changes at the bench only (3 relics make 1).
const TAKES = { tablet: new Set(['transmute', 'augment', 'regal', 'alch', 'exalt', 'chaos', 'annul', 'lock']), relic: new Set() };
const NO_RARE = { flask: 'Flasks are Normal or Magic.', charm: 'Charms are Normal or Magic.', relic: 'Relics are Normal or Magic.' };
// Lowest modifier level each orb grade can add. The orb cannot be used on an item below that item level.
// Transmutation and Augmentation: 44 in the item text of game 1.0.1 (LazyPoe2), 55 in two older tools.
const GRADES = {
  transmute: [['Orb of Transmutation', 0], ['Greater Orb of Transmutation', 44], ['Perfect Orb of Transmutation', 70]],
  augment: [['Orb of Augmentation', 0], ['Greater Orb of Augmentation', 44], ['Perfect Orb of Augmentation', 70]],
  regal: [['Regal Orb', 0], ['Greater Regal Orb', 35], ['Perfect Regal Orb', 50]],
  exalt: [['Exalted Orb', 0], ['Greater Exalted Orb', 35], ['Perfect Exalted Orb', 50]],
  chaos: [['Chaos Orb', 0], ['Greater Chaos Orb', 35], ['Perfect Chaos Orb', 50]]
};
const OMEN = {
  exaltP: 'Omen of Sinistral Exaltation', exaltS: 'Omen of Dextral Exaltation', exalt2: 'Omen of Greater Exaltation',
  eraseP: 'Omen of Sinistral Erasure', eraseS: 'Omen of Dextral Erasure', whittle: 'Omen of Whittling',
  annulP: 'Omen of Sinistral Annulment', annulS: 'Omen of Dextral Annulment', light: 'Omen of Light',
  crystP: 'Omen of Sinistral Crystallisation', crystS: 'Omen of Dextral Crystallisation',
  necroP: 'Omen of Sinistral Necromancy', necroS: 'Omen of Dextral Necromancy', echoes: 'Omen of Abyssal Echoes',
  ulaman: 'Omen of the Sovereign', amanamu: 'Omen of the Liege', kurgal: 'Omen of the Blackblooded',
  catalyse: 'Omen of Catalysing Exaltation', sanctify: 'Omen of Sanctification', blessed: 'Omen of the Blessed', putrefy: 'Omen of Putrefaction'
};
const LORDS = ['ulaman', 'amanamu', 'kurgal'];
// Item groups the lord omens name: "Weapon or Jewellery Desecration".
const LORD_GROUPS = new Set(['weapon', 'caster', 'jewellery']);
// Abyssal bone of each item group. Gnawed bones need item level 64 or lower. Ancient bones add modifier level 40 or more.
// Jewels take the Preserved Cranium only.
const BONE = { weapon: 'Jawbone', caster: 'Jawbone', quiver: 'Jawbone', offhand: 'Rib', armour: 'Rib', jewellery: 'Collarbone', jewel: 'Cranium' };
// Essences that work as Perfect Essences do: on a Rare item, 1 modifier is replaced. The first six come from corrupted
// essence monsters. The last two came with game 1.0.1 and are not named by the omens of Crystallisation.
const CORRUPT_ESSENCE = /^Essence of (Hysteria|Delirium|Horror|Insanity|the Abyss|the Breach)$/;
const BLOOD_ESSENCE = /^(Essence of the Sanguar|Bloodbound Essence)$/;
const FRACTURED = new Set(['Essence of the Breach', 'Potent Liquid Contempt', 'Ancient Potent Liquid Contempt']); // their modifier arrives fractured (game 1.0.0)
const ABYSS_MARK = 'EssenceAbyss';              // group of the Mark of the Abyssal Lord
// The game text gives a modifier "of a higher tier" for the Mark and no number. Counted in game 1.0 by another craft planner: 5 reveals at
// item level 78 to 80, all 15 choices at modifier level 32 or higher. 40% of the item level fits them. Lower item levels were not counted.
const MARK_LEVEL = 0.4;
const markOf = (state) => state.mods.find((m) => { const mod = modOf(state, m); return mod && mod.groups.includes(ABYSS_MARK); });
const onMark = (state, a) => Object.assign({}, a, { min: Math.max(a.min || 0, Math.ceil(MARK_LEVEL * state.ilvl)) });
const FRACTURE_MIN = 4;
const CRAFTED_MAX = 1;      // keyword text: an item can only have one Crafted Modifier. Astrid's Creativity adds one
const QUALITY_CAP = 50;     // most quality an item can have of its own (game 1.0.0, 40 before)
const CATALYST_MAX = 20;    // default maximum quality. qualityMax(state) adds the lines that raise it
// Runes that open a modifier pool: [rune, pool key, item test, item text]. One of each kind on an item.
const POOL_RUNES = [
  ["Medved's Tending", 'soul', (s) => s.cls === 'Body Armours', 'a body armour'], ["Vorana's Carnage", 'berserking', (s) => s.cls === 'Helmets', 'a helmet'],
  ["Katla's Gloom", 'decay', (s) => s.cls === 'Gloves', 'gloves'], ["Kolr's Hunt", 'marksman', (s) => s.cls === 'Gloves', 'gloves'],
  ["Thrud's Might", 'destruction', (s) => s.group === 'weapon' || s.group === 'caster', 'a martial or caster weapon'], ["Uhtred's Sidereus", 'chronomancy', (s) => s.cls === 'Boots', 'boots']
];
const FLUX = { 'Blazing Flux': 'fire', 'Chilling Flux': 'cold', 'Crackling Flux': 'lightning', 'Void Flux': 'chaos' };
// Quality items by item group. The quality of one use is not known: uses counts 1% a use, the highest number.
const POLISH = { weapon: "Blacksmith's Whetstone", caster: "Arcanist's Etcher", armour: "Armourer's Scrap", offhand: "Armourer's Scrap", flask: "Glassblower's Bauble" };
// Augment sockets an item can have. Exceptional bases have one more, which the item text shows.
const TWO_SOCKETS = new Set(['Body Armours', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords', 'Two Hand Axes']);
const socketMax = (state) => (TWO_SOCKETS.has(state.cls) ? 2 : ['weapon', 'offhand', 'armour'].includes(state.group) || state.cls === 'Wands' ? 1 : 0);
const CATALYST = cd.odds('catalystUses') || {};
const CATALYST_USES = CATALYST.value || 17; // catalysts to reach 20% quality on average: 1% a use, 2% in 20% of the uses (57 uses counted)
const CATALYST_DOUBLE = CATALYST.double || 0.2;
// Desecration reveal: how many of the 3 choices are desecrated modifiers (915 reveals counted). With a lord omen all 3 are
// modifiers of that lord (9 reveals counted). The low end of the range with a lord omen: one of them.
const DES_COUNT = ((cd.odds('reveal') || {}).models || { main: { count: [[1, 0.851], [2, 0.14], [3, 0.009]] } }).main.count;

// ---------- lines of a list name ----------
// A list name joins the lines of a modifier with ", ". A part with no number belongs to the part beside it
// ("#% increased Global Armour, Evasion and Energy Shield" is one line).
function nameLines(name) {
  const out = [];
  for (const part of String(name || '').split(', ')) {
    if (out.length && (!/#/.test(part) || !/#/.test(out[out.length - 1]))) out[out.length - 1] += ', ' + part;
    else out.push(part);
  }
  return out;
}
const hashes = (s) => (s.match(/#/g) || []).length;

// ---------- local modifiers: lines that change the item's own damage and defence values ----------
const DEF_INC = {
  '#% increased armour': ['a'], '#% increased evasion rating': ['e'], '#% increased energy shield': ['es'],
  '#% increased armour and evasion': ['a', 'e'], '#% increased armour and energy shield': ['a', 'es'], '#% increased evasion and energy shield': ['e', 'es'],
  '#% increased armour, evasion and energy shield': ['a', 'e', 'es']
};
const DEF_FLAT = { '# to armour': 'a', '# to evasion rating': 'e', '# to maximum energy shield': 'es' };
const ELEMENTS = ['fire', 'cold', 'lightning', 'chaos'];
const DEF_GROUPS = new Set(['armour', 'offhand']);
// The local effects of one line template on an item group: [{ kind, stat, n }] where n is the count of numbers. sign -1: the line lowers it.
function lineEffect(tpl, group) {
  const t = cd.norm(tpl).replace(/ \(local\)$/, '');
  if (DEF_GROUPS.has(group)) {
    if (DEF_INC[t]) return { kind: 'inc', stats: DEF_INC[t] };
    if (DEF_FLAT[t]) return { kind: 'flat', stats: [DEF_FLAT[t]] };
    if (t === '#% increased block chance') return { kind: 'inc', stats: ['b'] };
  }
  if (group === 'weapon') {
    if (t === '#% increased physical damage') return { kind: 'inc', stats: ['pd'] };
    if (t === 'adds # to # physical damage') return { kind: 'adds', stats: ['pd'] };
    const m = /^adds # to # (fire|cold|lightning|chaos) damage$/.exec(t);
    if (m) return { kind: 'adds', stats: [m[1]] };
    if (t === '#% increased attack speed') return { kind: 'inc', stats: ['aps'] };
    if (t === '#% reduced attack speed') return { kind: 'inc', stats: ['aps'], sign: -1 };
    if (t === '#% to critical hit chance') return { kind: 'flat', stats: ['cr'] };
  }
  return null;
}
const FX = new Map();
// Local effects of a list modifier: [{ kind, stats, at }] where at is the index of the line's first number.
function modEffects(mod, group) {
  const key = mod.ref + '|' + group;
  if (FX.has(key)) return FX.get(key);
  const out = [];
  let at = 0;
  for (const line of nameLines(mod.name)) {
    const e = lineEffect(line, group);
    if (e) out.push(Object.assign({ at }, e));
    at += hashes(line);
  }
  FX.set(key, out);
  return out;
}

// ---------- values ----------
const isInt = (r) => Number.isInteger(r[0]) && Number.isInteger(r[1]);
// The values of a tier at a roll position (0 lowest, 1 highest).
function valuesAt(tier, roll) {
  return tier.r.map((r) => { const lo = Math.min(r[0], r[1]), hi = Math.max(r[0], r[1]); const v = lo + (hi - lo) * roll; return isInt(r) ? Math.round(v) : Math.round(v * 100) / 100; });
}
// Where rolled values sit in their tier range, 0 to 1. null with no range to roll in.
function rollOf(tier, values) {
  const parts = [];
  tier.r.forEach((r, k) => { const lo = Math.min(r[0], r[1]), hi = Math.max(r[0], r[1]); if (hi > lo && values[k] != null) parts.push(Math.min(1, Math.max(0, (values[k] - lo) / (hi - lo)))); });
  return parts.length ? parts.reduce((s, v) => s + v, 0) / parts.length : null;
}

// ---------- state ----------
// A state modifier: { ref, side, t, kind, frac, vals, name, shown, raw }.
//   ref   list modifier (craftData pool), or -1 for a line the list does not hold
//   t     tier index from the lowest; kind 'b' ordinary, 'd' desecrated, 'e' essence or alloy, 'x' not in the list
//   vals  rolled values in the list's order; shown: the tier number the game wrote; raw: the item's own lines
function fromItem(item, text) {
  if (!item || !groupOf(item.itemClass)) return null;
  const group = groupOf(item.itemClass);
  const b = cd.baseOf(item);
  const rarity = /^Rare/.test(item.rarity) ? 'rare' : /^Magic/.test(item.rarity) ? 'magic' : /^Normal/.test(item.rarity) ? 'normal' : '';
  const t = String(text || '');
  const unrevealed = /Unrevealed Desecrated/i.test(t);
  const blocked = item.unidentified ? 'Unidentified' : item.corrupted ? 'Corrupted' : /^Mirrored$/m.test(t) ? 'Mirrored' : /^Sanctified$/m.test(t) ? 'Sanctified'
    : !rarity ? 'Not a Normal, Magic or Rare item' : !b ? 'No modifier list for this item class' : '';
  const lift = { p: 0, s: 0 };  // changes to the modifier count by implicit, rune and enchantment lines
  const pools = [];             // modifier pools a rune opened
  let craftedMax = CRAFTED_MAX;
  let enchants = 0;
  const mods = [];
  const fixed = []; // implicit, rune and enchant lines: kept as they are
  for (const m of item.mods) {
    if (!OWN.has(m.kind) || !m.side) {
      for (const ln of m.lines) {
        addLift(lift, ln.text);
        const open = /^Can roll (\w+) modifiers$/i.exec(ln.text);
        if (open && b && cd.extra(b.base, open[1].toLowerCase()).length) pools.push(open[1].toLowerCase());
        if (/^Can have 1 additional Crafted Modifier$/i.test(ln.text)) craftedMax++;
      }
      if (m.kind === 'enchant') enchants++;
      fixed.push({ kind: m.kind, lines: m.lines.map((l) => ({ text: l.text, tpl: l.tpl, values: l.values })) });
      continue;
    }
    const hit = b ? cd.matchMod(b.base, m) : null;
    const raw = m.lines.map((l) => l.text);
    if (!hit) for (const ln of m.lines) addLift(lift, ln.text);
    if (!hit) { mods.push({ ref: -1, side: m.side, t: 0, kind: 'x', frac: m.kind === 'fractured', vals: null, name: m.name || '', shown: m.tier || 0, raw, des: m.kind === 'desecrated', crafted: m.kind === 'crafted' }); continue; }
    mods.push({ ref: hit.mod.ref, side: hit.mod.side, t: hit.t, kind: hit.mod.kind, frac: m.kind === 'fractured', vals: hit.values, name: m.name || '', shown: m.tier || 0, raw, des: m.kind === 'desecrated', crafted: m.kind === 'crafted' });
  }
  const state = {
    cls: item.itemClass, group, base: b ? b.base : '', baseItem: (b && b.name) || item.base || '', exact: !!(b && b.exact), name: item.name || '',
    ilvl: item.ilvl || 0, rarity, caps: { p: 0, s: 0 }, lift, pools, craftedMax, mods, fixed, blocked, unrevealed,
    quality: item.quality || 0, catalyst: item.catalyst || '', sockets: item.sockets || 0, corrupted: !!item.corrupted, enchants, core: null
  };
  if (group === 'tablet') state.capAll = 4; // with both atlas passives. Without them a Rare tablet holds 2 or 3
  state.caps = rarity === 'rare' ? rareCaps(state) : rarity === 'magic' ? magicCaps(state) : { p: 0, s: 0 };
  state.core = coreOf(state, item, b, t);
  return state;
}

// Adds the change of a line such as "-1 Prefix Modifier allowed" to a count per side.
function addLift(lift, text) {
  const m = /^([+-]?\d+) (Prefix|Suffix) Modifiers? allowed$/i.exec(String(text || '').trim());
  if (m) lift[m[2][0].toLowerCase()] += +m[1];
}
// The item class of a base (modifier list).
const ONE_OF = { 'Grasping Mail': 'Body Armours' };
function classOf(base) {
  if (ONE_OF[base]) return ONE_OF[base];
  if (/ Wand$/.test(base)) return 'Wands';
  if (/ Staff$/.test(base)) return 'Staves';
  if (/^(Time-Lost )?(Ruby|Emerald|Sapphire|Diamond)$/.test(base)) return 'Jewels';
  if (/^Waystone/.test(base)) return 'Waystones';
  if (/^Relic/.test(base)) return 'Relics';
  return Object.keys(CLASSES).concat(Object.keys(OTHER)).find((c) => cd.ONE[c] === base || (cd.ARMOUR[c] && base.startsWith(cd.ARMOUR[c] + ' ('))) || '';
}

// A state built from scratch: a Normal item of a base item name, for the finder's base table.
function blank(baseItem, ilvl) {
  const d = cd.data().items[baseItem];
  if (!d) return null;
  const cls = classOf(d[0]);
  if (!cls) return null;
  const pr = d[2] || {};
  const lift = { p: 0, s: 0 };
  for (const line of d[3] || []) addLift(lift, line);
  const state = {
    cls, group: groupOf(cls), base: d[0], baseItem, exact: true, name: baseItem, ilvl, rarity: 'normal', caps: { p: 0, s: 0 }, lift, pools: [], craftedMax: CRAFTED_MAX, mods: [],
    corrupted: false, enchants: 0, fixed: (d[3] || []).map((line) => ({ kind: 'implicit', lines: [{ text: line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (m, a, c) => String(Math.round((+a + +c) / 2))), tpl: '', values: [] }] })),
    blocked: '', unrevealed: false, quality: 0, catalyst: '', sockets: 0,
    core: { q: 1, a: pr.a || 0, e: pr.e || 0, es: pr.es || 0, b: pr.b || 0, pd: pr.pd ? pr.pd.slice() : null, aps: pr.at ? 1000 / pr.at : 0, cr: pr.cr || 0, ele: {}, inc: {} }
  };
  return state;
}

const clone = (s) => Object.assign({}, s, { caps: Object.assign({}, s.caps), pools: s.pools ? s.pools.slice() : [], mods: s.mods.map((m) => Object.assign({}, m)) });
const modOf = (state, m) => (m.ref >= 0 ? cd.byRef(state.base, m.ref) : null);
const tierOf = (state, m) => { const mod = modOf(state, m); return mod ? mod.tiers[m.t] : null; };
// Required modifier level of a state modifier. A line outside the list counts as level 0.
const levelOf = (state, m) => { const t = tierOf(state, m); return t ? t.lvl : 0; };

function slots(state) {
  const used = { p: 0, s: 0 };
  let caps = state.rarity === 'rare' ? state.caps : state.rarity === 'magic' ? magicCaps(state) : { p: 0, s: 0 };
  for (const m of state.mods) {
    used[m.side]++;
    // Lines of jewels such as "+1 Suffix Modifier allowed" count while they are on the item.
    if (state.group === 'jewel' && m.ref >= 0 && m.vals) { const mod = modOf(state, m); if (mod && mod.lift) { caps = Object.assign({}, caps); caps[mod.lift] += m.vals[0] || 0; } }
  }
  const open = { p: Math.max(0, caps.p - used.p), s: Math.max(0, caps.s - used.s) };
  // capAll: the most modifiers the item holds in all. A Rare tablet holds 2 to 4, by atlas passives.
  if (state.capAll > 0 && state.rarity === 'rare') { const left = Math.max(0, state.capAll - used.p - used.s); open.p = Math.min(open.p, left); open.s = Math.min(open.s, left); }
  return { used, caps, open };
}

// ---------- damage and defence values ----------
// Sum of the local effects of the state's modifiers: { inc: { stat: % }, flat: { stat: n }, adds: { stat: [lo, hi] } }.
function localSum(state, list) {
  const out = { inc: {}, flat: {}, adds: {} };
  for (const m of list) {
    const mod = modOf(state, m);
    if (!mod || !m.vals) continue;
    for (const e of modEffects(mod, state.group)) {
      for (const stat of e.stats) {
        if (e.kind === 'inc') out.inc[stat] = (out.inc[stat] || 0) + (e.sign || 1) * (m.vals[e.at] || 0);
        else if (e.kind === 'flat') out.flat[stat] = (out.flat[stat] || 0) + (m.vals[e.at] || 0);
        else { const a = out.adds[stat] || [0, 0]; out.adds[stat] = [a[0] + (m.vals[e.at] || 0), a[1] + (m.vals[e.at + 1] || 0)]; }
      }
    }
  }
  return out;
}
// Local effects of the lines that crafting does not change (implicit, rune, enchant).
function fixedSum(state) {
  const out = { inc: {}, flat: {}, adds: {} };
  for (const f of state.fixed || []) for (const ln of f.lines) {
    const e = ln.tpl ? lineEffect(ln.tpl, state.group) : null;
    if (!e) continue;
    for (const stat of e.stats) {
      if (e.kind === 'inc') out.inc[stat] = (out.inc[stat] || 0) + (e.sign || 1) * (ln.values[0] || 0);
      else if (e.kind === 'flat') out.flat[stat] = (out.flat[stat] || 0) + (ln.values[0] || 0);
      else { const a = out.adds[stat] || [0, 0]; out.adds[stat] = [a[0] + (ln.values[0] || 0), a[1] + (ln.values[1] || 0)]; }
    }
  }
  return out;
}
// Damage lines of an item text other than physical: { fire: [lo, hi], cold, lightning, chaos }.
function shownDamage(text) {
  const out = {};
  const t = String(text || '');
  const ele = /^Elemental Damage: (.+)$/m.exec(t);
  if (ele) for (const part of ele[1].split(',')) { const m = /(\d+)-(\d+)[^,]*\((fire|cold|lightning)\)/i.exec(part); if (m) out[m[3].toLowerCase()] = [+m[1], +m[2]]; }
  for (const k of ELEMENTS) { const m = new RegExp('^' + k + ' Damage: (\\d+)-(\\d+)', 'im').exec(t); if (m) out[k] = [+m[1], +m[2]]; }
  return out;
}
// The item's values with its own modifiers taken out: what the base, quality, runes and implicits give.
//   shown = (base + flat) * (1 + increased / 100) * quality factor. Increases add up. Quality multiplies.
function coreOf(state, item, b, text) {
  const own = localSum(state, state.mods);
  const fix = fixedSum(state);
  const inc = (s) => (own.inc[s] || 0) + (fix.inc[s] || 0);
  const pr = item.props || {};
  const dp = (b && b.props) || {};
  const q = 1 + Math.min(state.catalyst ? 0 : state.quality, QUALITY_CAP) / 100;
  const core = { q: 1, a: 0, e: 0, es: 0, b: 0, pd: null, aps: 0, cr: 0, ele: {}, inc: fix.inc };
  const back = (shown, stat) => Math.max(0, shown / (1 + inc(stat) / 100) - (own.flat[stat] || 0));
  // Defences: the base value times quality is one number here. Quality stays on the item, so it is kept inside.
  if (pr.Armour) core.a = back(pr.Armour, 'a');
  if (pr['Evasion Rating']) core.e = back(pr['Evasion Rating'], 'e');
  if (pr['Energy Shield']) core.es = back(pr['Energy Shield'], 'es');
  if (pr.Block) core.b = pr.Block / (1 + inc('b') / 100);
  if (state.group === 'weapon') {
    const phys = (item.damage || []).filter((d) => d[2] === 'p');
    if (phys.length) {
      const add = own.adds.pd || [0, 0];
      core.pd = [Math.max(0, phys[0][0] / (1 + inc('pd') / 100) - add[0]), Math.max(0, phys[0][1] / (1 + inc('pd') / 100) - add[1])];
    } else if (dp.pd) core.pd = [dp.pd[0] * q, dp.pd[1] * q];
    if (pr.aps) core.aps = pr.aps / (1 + inc('aps') / 100);
    else if (dp.at) core.aps = 1000 / dp.at;
    core.cr = pr.crit != null ? Math.max(0, pr.crit - (own.flat.cr || 0)) : dp.cr || 0;
    // Damage of each other type the item shows beyond its own modifiers (runes, implicits).
    core.ele = {};
    const shown = shownDamage(text);
    for (const k of ELEMENTS) {
      const a = own.adds[k] || [0, 0];
      if (shown[k] && shown[k][1] - a[1] > 0.5) core.ele[k] = [Math.max(0, shown[k][0] - a[0]), Math.max(0, shown[k][1] - a[1])];
    }
  }
  core.shown = !!(pr.Armour || pr['Evasion Rating'] || pr['Energy Shield'] || (item.damage || []).length);
  return core;
}
// Property values of a state: { a, e, es, b, pd: [lo, hi], ele: { fire: [lo, hi], ... }, aps, cr }.
function props(state) {
  const core = state.core;
  if (!core) return {};
  const own = localSum(state, state.mods);
  const inc = (s) => (own.inc[s] || 0) + ((core.inc && core.inc[s]) || 0);
  const out = {};
  for (const s of ['a', 'e', 'es']) {
    const v = (core[s] + (own.flat[s] || 0)) * (1 + inc(s) / 100);
    if (v > 0.5) out[s] = Math.round(v);
  }
  if (core.b) out.b = Math.round(core.b * (1 + inc('b') / 100));
  if (state.group === 'weapon' && core.pd) {
    const add = own.adds.pd || [0, 0];
    out.pd = [Math.round((core.pd[0] + add[0]) * (1 + inc('pd') / 100)), Math.round((core.pd[1] + add[1]) * (1 + inc('pd') / 100))];
    out.ele = {};
    for (const k of ELEMENTS) {
      const a = own.adds[k] || [0, 0], c = (core.ele && core.ele[k]) || [0, 0];
      if (a[1] + c[1] > 0.5) out.ele[k] = [Math.round(a[0] + c[0]), Math.round(a[1] + c[1])];
    }
    if (core.aps) out.aps = Math.round(core.aps * (1 + inc('aps') / 100) * 100) / 100;
    out.cr = Math.round((core.cr + (own.flat.cr || 0)) * 100) / 100;
  }
  return out;
}

// ---------- what can be added ----------
// Modifier groups on the item. Two modifiers sharing a group cannot be on one item.
function takenGroups(state) {
  const out = new Set();
  for (const m of state.mods) { const mod = modOf(state, m); if (mod) for (const g of mod.groups) out.add(g); }
  return out;
}
// The lines a kind of step draws from: the ordinary or desecrated list, plus the pools a rune opened.
function linesFor(state, kind, more) {
  let list = cd.pool(state.base);
  for (const key of kind === 'b' ? state.pools || [] : []) list = list.concat(cd.extra(state.base, key));
  return more && more.length ? list.concat(more) : list;
}
// Desecrated modifiers above the item level. The game files give them level 65 and more. Reveals of Preserved bones on rings of
// item level 22, 49 and 64 showed them (odds entry desLevel). Preserved, Ancient and Altered bones: no level limit. On other
// classes than rings one end of the range obeys the level: the low end when a wanted modifier is desecrated, else the high
// end. Gnawed bones were not counted: the stated chance obeys the level, and one end leaves it out. bone: the item of the
// step, or '' when it is not known.
function anyDesLevel(state, bone) {
  const o = state.odds, gnawed = /^Gnawed/.test(bone || '');
  if (!gnawed && bone && state.cls === 'Rings') return true;
  if (!o || !o.end) return !gnawed;
  const wanted = o.want.some((ref) => { const m = cd.byRef(state.base, ref); return !!m && m.kind === 'd'; });
  return wanted === (o.end === 'hi');
}
// The modifiers a step can add. opt: { side: 'p' | 's' | null, min: lowest modifier level, kind: 'b' | 'd', open: open slots,
// boost: { tags, f } weight factor of the lines with one of the tags, more: further lines, bone: item name of a desecration }.
// Keyword text of the game: added modifiers are at least of the minimum level, except when a modifier type would be left
// out entirely. Such a modifier keeps its best tier.
// Precursor Tablets: each line takes the weight of its count (data/craft-weights.json, tablets). A line with no row has the weight 1.
const TABLET_FROM = { rolled: 'count of 19,147 tablet modifiers, game 0.5', listed: 'number of tablets for sale with the line, 2026-12-24', abyss: 'count of 1,788 suffixes on Abyss Tablets, game 0.5' };
let weighed = false;
function weighTablets() {
  weighed = true;
  const d = cd.data(), counts = d.tablets || [];
  for (const base of counts.length ? Object.keys(d.bases).filter((b) => / Tablet$/.test(b)) : []) for (const mod of cd.pool(base)) {
    const of = counts.filter((x) => x[0] === mod.side && x[1] === mod.name), c = of.find((x) => base === x[2] + ' Tablet') || of.find((x) => x[2] === '*');
    if (c) { mod.src = { code: 'own', from: TABLET_FROM[c[6]] || '', lo: c[4], hi: c[5], trust: 'estimate', share: true }; for (const t of mod.tiers) t.w = c[3]; }
  }
}
// A count gives the share of a line among the modifiers of its side. At an end of the range the counted lines follow the weight of
// the lines with no count, so that the share stays inside the range of the count.
function keepShares(rows) {
  for (const side of ['p', 's']) {
    const list = rows.filter((r) => r.mod.side === side), counted = list.filter((r) => r.mod.src.share), rest = list.filter((r) => !r.mod.src.share);
    if (!counted.length || !rest.length) continue;
    const k = rest.reduce((n, r) => n + r.w, 0) / rest.reduce((n, r) => n + r.tiers.reduce((x, y) => x + r.mod.tiers[y.t].w, 0), 0);
    for (const r of counted) { r.w *= k; for (const x of r.tiers) x.w *= k; }
  }
  rows.total = rows.reduce((n, r) => n + r.w, 0);
}
function addable(state, opt) {
  if (!weighed) weighTablets();
  const o = opt || {};
  const kind = o.kind || 'b';
  const open = o.open || slots(state).open;
  const taken = takenGroups(state);
  const out = [];
  const end = state.odds && state.odds.end;
  const anyLevel = kind === 'd' && anyDesLevel(state, o.bone);
  let total = 0;
  for (const mod of linesFor(state, kind, o.more)) {
    if (mod.kind !== kind || open[mod.side] <= 0 || (o.side && mod.side !== o.side)) continue;
    if (mod.groups.some((g) => taken.has(g))) continue;
    let tiers = [];
    mod.tiers.forEach((t, i) => { if (t.lvl <= state.ilvl || anyLevel) tiers.push({ t: i, w: t.w }); });
    if (!tiers.length) continue;
    if (o.min) { const above = tiers.filter((x) => mod.tiers[x.t].lvl >= o.min); tiers = above.length ? above : [tiers[tiers.length - 1]]; }
    let f = end ? (state.odds.want.includes(mod.ref) === (end === 'lo') ? mod.src.lo : mod.src.hi) : 1;
    if (o.boost && mod.tags.some((x) => o.boost.tags.includes(x))) f *= o.boost.f;
    if (f !== 1) for (const x of tiers) x.w *= f;
    const w = tiers.reduce((s, x) => s + x.w, 0);
    if (w <= 0) continue;
    out.push({ mod, tiers, w });
    total += w;
  }
  out.total = total;
  if (end && / Tablet$/.test(state.base)) keepShares(out);
  return out;
}

// ---------- random numbers ----------
function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function pick(list, weightOf, rand) {
  let total = 0;
  for (const x of list) total += weightOf(x);
  let r = rand() * total;
  for (const x of list) { r -= weightOf(x); if (r <= 0) return x; }
  return list[list.length - 1];
}

// A new modifier at the middle of its tier range. The planner values every result at that roll.
function made(mod, t, extra) {
  return Object.assign({ ref: mod.ref, side: mod.side, t, kind: mod.kind, frac: false, vals: valuesAt(mod.tiers[t], 0.5), name: '', shown: 0, raw: null, fresh: true }, extra || {});
}
// Adds one random modifier. Returns false when nothing can be added.
function addRandom(state, opt, rand) {
  const list = addable(state, opt);
  if (!list.length) return false;
  const row = pick(list, (x) => x.w, rand);
  const tier = pick(row.tiers, (x) => x.w, rand);
  state.mods.push(made(row.mod, tier.t));
  return true;
}
const removable = (state, side) => state.mods.filter((m) => !m.frac && (!side || m.side === side));
// The modifier Omen of Whittling removes: the lowest modifier level. Ties are random (not confirmed in game).
function whittled(state, side) {
  const list = removable(state, side);
  if (!list.length) return [];
  const low = Math.min(...list.map((m) => levelOf(state, m)));
  return list.filter((m) => levelOf(state, m) === low);
}

// ---------- actions ----------
// An action: { id, kind, orb, omens: [name], min, side, whittle, two, ess: { mod, t, lvl }, alts, lord, echo, breach, catalyse,
// sanctify, blessed, catalyst, tags, key }. alts: every line the essence can give, when it can give more than one.
const actionName = (a) => (a.omens && a.omens.length ? a.omens.join(' + ') + ' + ' : '') + a.orb;
function gradeActions(kind, state) {
  return GRADES[kind].map(([orb, min], i) => ({ id: kind + (i ? i + 1 : ''), kind, orb, omens: [], min, grade: i, need: state.ilvl >= min ? '' : 'Needs item level ' + min + '.' }));
}

// Why an action cannot be used on the state, or ''.
function can(state, a) {
  if (state.blocked) return state.blocked + '.';
  if (TAKES[state.group] && !TAKES[state.group].has(a.kind)) return state.group === 'relic' ? 'Relics take no crafting currency.' : 'Not usable on tablets.';
  if (a.need) return a.need;
  if (state.mods.some((m) => m.mark)) return 'The item has a mark. The Reforging Bench comes first.'; // other steps on a marked item: not stated by any source
  const sl = slots(state);
  const n = state.mods.length;
  switch (a.kind) {
    case 'transmute': return state.rarity === 'normal' ? '' : 'Needs a Normal item.';
    case 'augment': return state.rarity !== 'magic' ? 'Needs a Magic item.' : sl.open.p + sl.open.s <= 0 ? 'Both sides are full.' : '';
    case 'regal': return NO_RARE[state.group] || (state.rarity === 'magic' ? '' : 'Needs a Magic item.');
    case 'alch': return NO_RARE[state.group] || (state.rarity === 'normal' || state.rarity === 'magic' ? '' : 'Needs a Normal or Magic item.');
    case 'exalt':
      if (state.rarity !== 'rare') return 'Needs a Rare item.';
      if (a.side && sl.open[a.side] < (a.two ? 2 : 1)) return a.two ? 'Needs 2 open ' + (a.side === 'p' ? 'prefixes' : 'suffixes') + '.' : 'No open ' + (a.side === 'p' ? 'prefix' : 'suffix') + '.';
      if (sl.open.p + sl.open.s < (a.two ? 2 : 1)) return a.two ? 'Needs 2 open slots.' : 'No open slot.';
      if (a.catalyse && !(state.catalyst && state.quality > 0)) return 'Needs catalyst quality on the item.';
      return '';
    case 'chaos':
      if (state.rarity !== 'rare') return 'Needs a Rare item.';
      return removable(state, a.side).length ? '' : 'No modifier can be removed.';
    case 'annul':
      if (state.rarity === 'normal') return 'Needs a Magic or Rare item.';
      if (a.light) return state.mods.some((m) => (m.kind === 'd' || m.des) && !m.frac) ? '' : 'No desecrated modifier.';
      return removable(state, a.side).length ? '' : 'No modifier can be removed.';
    case 'essence': {
      if (state.rarity !== 'magic') return 'Needs a Magic item.';
      if (state.ilvl < a.ess.lvl) return 'Needs item level ' + a.ess.lvl + '.';
      if (craftedFull(state)) return 'The item has a crafted modifier.';
      return a.ess.mod.groups.some((g) => takenGroups(state).has(g)) ? 'The item has that modifier type.' : '';
    }
    case 'emotion':
    case 'perfect': {
      if (state.rarity !== 'rare') return 'Needs a Rare item.';
      if (state.ilvl < a.ess.lvl) return 'Needs item level ' + a.ess.lvl + '.';
      if (craftedFull(state)) return 'The item has a crafted modifier.';
      if (a.ess.mod.groups.some((g) => takenGroups(state).has(g))) return 'The item has that modifier type.';
      if (a.side && a.side !== a.ess.mod.side && sl.open[a.ess.mod.side] <= 0) return 'No open ' + (a.ess.mod.side === 'p' ? 'prefix' : 'suffix') + '.';
      if (a.side && !removable(state, a.side).length) return 'No modifier can be removed.';
      return perfectRemovals(state, a).length || sl.open[a.ess.mod.side] > 0 ? '' : 'No modifier can be removed.';
    }
    case 'bone':
      if (state.rarity !== 'rare') return 'Needs a Rare item.';
      if (a.putrefy) return a.gnawed && state.ilvl > 64 ? 'Needs item level 64 or lower.' : '';
      if (state.unrevealed || state.mods.some((m) => m.kind === 'd' || m.des)) return 'The item has a desecrated modifier.';
      if (a.lord && !LORD_GROUPS.has(state.group)) return 'The omen names weapons and jewellery only.';
      if (a.gnawed && state.ilvl > 64) return 'Needs item level 64 or lower.';
      return sl.open.p + sl.open.s > 0 || removable(state).length ? '' : 'No modifier can be removed.';
    case 'fracture':
      if (state.rarity !== 'rare') return 'Needs a Rare item.';
      if (state.mods.some((m) => m.frac)) return 'The item has a fractured modifier.';
      return state.mods.filter((m) => m.kind !== 'd' && !m.des).length >= FRACTURE_MIN ? '' : 'Needs ' + FRACTURE_MIN + ' modifiers.';
    case 'divine':
      if (a.blessed) return state.fixed.some((x) => x.kind === 'implicit') ? '' : 'No implicit modifier.';
      if (a.sanctify && state.rarity !== 'rare') return 'Needs a Rare item.';
      return state.mods.some((m) => (a.sanctify || !m.frac) && modOf(state, m)) ? '' : 'No value to reroll.';
    case 'catalyst':
      if (a.jewel ? state.group !== 'jewel' : !takesCatalyst(state)) return a.jewel ? 'Jewels only.' : 'Rings and amulets only.';
      if (sameCatalyst(state, a) && state.quality >= qualityMax(state)) return 'The quality is at its maximum.';
      return catalystHits(state, a).length ? '' : 'No modifier of that type.';
    case 'flux':
      if (state.rarity === 'normal') return 'Needs a Magic or Rare item.';
      return fluxHits(state, a.to).length ? '' : takenByName(state, RESIST[a.to]) ? 'The item has that resistance.' : 'No resistance modifier it can change.';
    case 'skill': return state.fixed.some((x) => x.lines.some((l) => SKILL.test(l.text) && +SKILL.exec(l.text)[1] < 20)) ? '' : 'The item grants no skill under level 20.';
    case 'polish': return state.catalyst ? 'The item has catalyst quality.' : state.quality >= qualityMax(state) ? 'The quality is at its maximum.' : '';
    case 'socket': return socketMax(state) <= 0 ? 'The item class has no augment socket.' : state.sockets >= socketMax(state) ? 'The item has all its augment sockets.' : '';
    case 'rune':
      if (state.sockets <= 0) return 'Needs an augment socket.';
      if (a.key && !a.fits(state)) return 'Needs ' + a.fitsText + '.';
      return (state.runes || []).includes(a.orb) || (a.key && (state.pools || []).includes(a.key)) ? 'One of this rune on an item.' : '';
    case 'lock': return state.lock ? 'The item is locked.' : '';
    default: return 'Not known.';
  }
}

// The modifiers a Perfect Essence or Alloy can remove. With the receiving side full, the removal is on that side
// (a ruling of POE2 How To Craft, 2026-12-21). An omen of Crystallisation sets the side. A Liquid Emotion removes on the side of its
// line with a slot open too (rule of Craft of Exile since 2026-12-31, one report of a refused jewel).
function perfectRemovals(state, a) {
  const side = a.side || (a.kind === 'emotion' || slots(state).open[a.ess.mod.side] <= 0 ? a.ess.mod.side : null);
  return removable(state, side);
}
// A Crafted modifier: from an essence, an alloy or a Liquid Emotion. One on an item, two with Astrid's Creativity.
const craftedFull = (state) => state.mods.filter((m) => m.kind === 'e' || m.crafted).length >= (state.craftedMax || CRAFTED_MAX);
const takesCatalyst = (state) => state.cls === 'Rings' || state.cls === 'Amulets' || (state.fixed || []).some((x) => x.lines.some((l) => /^Catalysts can be applied/i.test(l.text)));
// Tags of the catalyst whose quality the item has. The game names the modifier type ("Life"), this file the catalyst.
function qualityTags(state) {
  const c = String(state.catalyst || '').toLowerCase();
  if (!c) return [];
  const row = cd.catalysts().find(([n, tags]) => n.toLowerCase().startsWith(c.split(' ')[0]) || tags[0].slice(0, 5) === c.slice(0, 5));
  return row ? row[1] : [];
}
const sameCatalyst = (state, a) => state.quality > 0 && qualityTags(state).length > 0 && qualityTags(state)[0] === a.tags[0];
// The most quality catalysts give: 20%, plus the lines "+20% to Maximum Quality" (Breach Ring, Essence of the Breach).
function qualityMax(state) {
  let v = CATALYST_MAX;
  for (const x of state.fixed || []) for (const l of x.lines) { const m = /^\+(\d+)% to Maximum Quality$/i.exec(l.text); if (m) v += +m[1]; }
  for (const m of state.mods) { const mod = modOf(state, m); if (mod && mod.groups.includes('LocalMaximumQuality') && m.vals) v += m.vals[0] || 0; }
  return Math.min(QUALITY_CAP, v);
}
// Uses of a catalyst from one quality to another: { mean, within(n) }. within: the chance that n uses are enough.
function catalystNeed(from, to) {
  const need = Math.max(0, Math.ceil(to - from)), q = CATALYST_DOUBLE;
  // at[n][k]: chance that n uses gave k more than 1% each
  const within = (n) => { if (n * 2 < need) return 0; let p = 0, c = Math.pow(1 - q, n); for (let k = 0; k <= n; k++) { if (n + k >= need) p += c; c *= (n - k) / (k + 1) * q / (1 - q); } return Math.min(1, p); };
  let mean = 0;
  for (let n = 0; n < need; n++) mean += 1 - within(n);
  return { mean, within };
}
// Weight factor of Omen of Catalysing Exaltation at a quality: the community formula, at the ends the range of the counts.
function catalysingFactor(quality, end) {
  const o = cd.odds('catalysing') || { points: [[0, 1]] };
  const pts = (end === 'lo' && o.low) || (end === 'hi' && o.high) || o.points;
  for (let i = 1; i < pts.length; i++) if (quality <= pts[i][0]) return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (quality - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
  return pts[pts.length - 1][1];
}
// ---------- fluxes ----------
const RESIST = { fire: '#% to fire resistance', cold: '#% to cold resistance', lightning: '#% to lightning resistance', chaos: '#% to chaos resistance' };
const SKILL = /^Grants Skill: Level (\d+) /i;
// The desecrated line of an element and Chaos Resistance.
const PAIR = { fire: '#% to fire and chaos resistances', cold: '#% to cold and chaos resistances', lightning: '#% to lightning and chaos resistances' };
// Void Flux: the tier of Chaos Resistance for each tier of an elemental resistance, both counted from the best one. A line of two
// resistances gives the best tier. Game data, table "Mod Equivalencies" of poe2db.tw/us/Void_Flux (read 2026-12-28).
const TO_CHAOS = [0, 1, 1, 2, 2, 3, 4, 5];
const takenByName = (state, key) => state.mods.some((m) => { const mod = modOf(state, m); return !!mod && mod.key === key; });
// The modifier a flux makes of a line: { mod, t }. null: no elemental resistance of another type, a fractured line, or the item has
// the target resistance. An implicit line is no modifier it changes (poe2wiki.net/wiki/Void_Flux, 2026-12-16).
function fluxOf(state, m, to) {
  const from = modOf(state, m), has = (map) => Object.keys(map).find((k) => k !== 'chaos' && map[k] === from.key);
  if (!from || m.frac) return null;
  const one = has(RESIST), pair = one ? '' : has(PAIR), el = one || pair, key = pair && to !== 'chaos' ? PAIR[to] : RESIST[to];
  if (!el || el === to || takenByName(state, key)) return null;
  const mod = cd.pool(state.base).find((x) => x.key === key && x.kind === (key === RESIST[to] ? 'b' : 'd')), down = from.tiers.length - 1 - m.t;
  return mod ? { mod, t: Math.max(0, mod.tiers.length - 1 - (to !== 'chaos' ? down : pair ? 0 : TO_CHAOS[down] == null ? down : TO_CHAOS[down])) } : null;
}
const fluxHits = (state, to) => state.mods.filter((m) => fluxOf(state, m, to));
// The state's modifiers a catalyst raises: those carrying one of its tags.
function catalystHits(state, a) {
  return state.mods.filter((m) => { const mod = modOf(state, m); return mod && !m.frac && mod.tags.some((t) => a.tags.includes(t)); });
}

// Every step the planner knows for this state. Each carries can: '' or the reason it cannot be used.
// opt.all adds the steps no plan uses yet: bones with a lord omen, Abyssal Echoes or Putrefaction, Altered Collarbone,
// Omens of Catalysing Exaltation, Sanctification and the Blessed, fluxes, sockets, pool runes and Hinekora's Lock.
function actions(state, opt) {
  const all = !!(opt && opt.all);
  const out = [];
  const push = (a) => { a.name = actionName(a); a.can = can(state, a); out.push(a); };
  for (const kind of ['transmute', 'augment', 'regal']) for (const a of gradeActions(kind, state)) push(a);
  push({ id: 'alch', kind: 'alch', orb: 'Orb of Alchemy', omens: [], min: 0 });
  for (const a of gradeActions('exalt', state)) {
    push(a);
    push(Object.assign({}, a, { id: a.id + '-p', omens: [OMEN.exaltP], side: 'p' }));
    push(Object.assign({}, a, { id: a.id + '-s', omens: [OMEN.exaltS], side: 's' }));
    push(Object.assign({}, a, { id: a.id + '-2', omens: [OMEN.exalt2], two: true }));
    push(Object.assign({}, a, { id: a.id + '-2p', omens: [OMEN.exalt2, OMEN.exaltP], side: 'p', two: true }));
    push(Object.assign({}, a, { id: a.id + '-2s', omens: [OMEN.exalt2, OMEN.exaltS], side: 's', two: true }));
    if (all && (takesCatalyst(state) || state.group === 'jewel')) {
      push(Object.assign({}, a, { id: a.id + '-c', omens: [OMEN.catalyse], catalyse: true }));
      push(Object.assign({}, a, { id: a.id + '-cp', omens: [OMEN.catalyse, OMEN.exaltP], side: 'p', catalyse: true }));
      push(Object.assign({}, a, { id: a.id + '-cs', omens: [OMEN.catalyse, OMEN.exaltS], side: 's', catalyse: true }));
    }
  }
  for (const a of gradeActions('chaos', state)) {
    push(a);
    push(Object.assign({}, a, { id: a.id + '-w', omens: [OMEN.whittle], whittle: true }));
    push(Object.assign({}, a, { id: a.id + '-wp', omens: [OMEN.whittle, OMEN.eraseP], whittle: true, side: 'p' }));
    push(Object.assign({}, a, { id: a.id + '-ws', omens: [OMEN.whittle, OMEN.eraseS], whittle: true, side: 's' }));
    push(Object.assign({}, a, { id: a.id + '-p', omens: [OMEN.eraseP], side: 'p' }));
    push(Object.assign({}, a, { id: a.id + '-s', omens: [OMEN.eraseS], side: 's' }));
  }
  push({ id: 'annul', kind: 'annul', orb: 'Orb of Annulment', omens: [], min: 0 });
  push({ id: 'annul-p', kind: 'annul', orb: 'Orb of Annulment', omens: [OMEN.annulP], side: 'p', min: 0 });
  push({ id: 'annul-s', kind: 'annul', orb: 'Orb of Annulment', omens: [OMEN.annulS], side: 's', min: 0 });
  push({ id: 'annul-l', kind: 'annul', orb: 'Orb of Annulment', omens: [OMEN.light], light: true, min: 0 });
  if (state.base) {
    for (const e of cd.essences(state.base)) for (const ess of e.adds) {
      const blood = BLOOD_ESSENCE.test(e.name);
      const perfect = /^Perfect |Alloy$/.test(e.name) || e.corrupt || CORRUPT_ESSENCE.test(e.name) || blood;
      const a = { id: 'ess:' + e.name + ':' + ess.mod.ref, kind: perfect ? 'perfect' : 'essence', orb: e.name, omens: [], min: 0, ess };
      if (e.adds.length > 1) a.alts = e.adds;
      if (FRACTURED.has(e.name)) a.frac = true;
      push(a);
      if (perfect && !blood) {
        push(Object.assign({}, a, { id: a.id + '-p', omens: [OMEN.crystP], side: 'p' }));
        push(Object.assign({}, a, { id: a.id + '-s', omens: [OMEN.crystS], side: 's' }));
      }
    }
    if (state.group === 'jewel') for (const e of cd.emotions(state.base)) for (const ess of e.adds) {
      const a = { id: 'emo:' + e.name + ':' + ess.mod.ref, kind: 'emotion', orb: e.name, omens: [], min: 0, ess };
      if (FRACTURED.has(e.name)) a.frac = true;
      if (e.adds.length > 1) a.alts = e.adds;
      push(a);
    }
    const bone = BONE[state.group];
    if (bone === 'Cranium') {
      push({ id: 'bone', kind: 'bone', orb: 'Preserved Cranium', omens: [], min: 0 });
      push({ id: 'bone-p', kind: 'bone', orb: 'Preserved Cranium', omens: [OMEN.necroP], side: 'p', min: 0 });
      push({ id: 'bone-s', kind: 'bone', orb: 'Preserved Cranium', omens: [OMEN.necroS], side: 's', min: 0 });
    } else if (bone) {
      push({ id: 'bone', kind: 'bone', orb: 'Preserved ' + bone, omens: [], min: 0 });
      push({ id: 'bone-g', kind: 'bone', orb: 'Gnawed ' + bone, omens: [], min: 0, gnawed: true });
      push({ id: 'bone-a', kind: 'bone', orb: 'Ancient ' + bone, omens: [], min: 40 });
      push({ id: 'bone-p', kind: 'bone', orb: 'Preserved ' + bone, omens: [OMEN.necroP], side: 'p', min: 0 });
      push({ id: 'bone-s', kind: 'bone', orb: 'Preserved ' + bone, omens: [OMEN.necroS], side: 's', min: 0 });
    }
    if (all && bone) for (const a of boneActions(state, bone)) push(a);
    const jewel = state.group === 'jewel';
    for (const [name, tags] of cd.catalysts(jewel)) push({ id: 'cat:' + name, kind: 'catalyst', orb: name, omens: [], min: 0, tags, uses: CATALYST_USES, jewel });
  }
  push({ id: 'divine', kind: 'divine', orb: 'Divine Orb', omens: [], min: 0 });
  push({ id: 'fracture', kind: 'fracture', orb: 'Fracturing Orb', omens: [], min: 0 });
  if (!all) return out;
  push({ id: 'divine-s', kind: 'divine', orb: 'Divine Orb', omens: [OMEN.sanctify], sanctify: true, min: 0 });
  push({ id: 'divine-b', kind: 'divine', orb: 'Divine Orb', omens: [OMEN.blessed], blessed: true, min: 0 });
  for (const orb of Object.keys(FLUX)) push({ id: 'flux:' + FLUX[orb], kind: 'flux', orb, omens: [], to: FLUX[orb], min: 0 });
  if (POLISH[state.group]) push({ id: 'quality', kind: 'polish', orb: POLISH[state.group], omens: [], min: 0, uses: Math.max(1, qualityMax(state) - state.quality) });
  push({ id: 'skill', kind: 'skill', orb: 'Perfect Flux', omens: [], min: 0 });
  push({ id: 'socket', kind: 'socket', orb: "Artificer's Orb", omens: [], min: 0 });
  for (const [orb, key, fits, fitsText] of POOL_RUNES) push({ id: 'rune:' + key, kind: 'rune', orb, omens: [], key, fits, fitsText, min: 0 });
  push({ id: 'rune:suffix', kind: 'rune', orb: "Serle's Triumph", omens: [], lift: 's', min: 0 });
  push({ id: 'rune:crafted', kind: 'rune', orb: "Astrid's Creativity", omens: [], craft: true, min: 0 });
  push({ id: 'lock', kind: 'lock', orb: "Hinekora's Lock", omens: [], min: 0 });
  return out;
}
// Bones with every set of omens that the plain list leaves out. Ids: bone, then g or a for the grade, p or s for the side,
// the lord, and e for Abyssal Echoes. "bone-x": Omen of Putrefaction. "bone-b": Altered Collarbone.
function boneActions(state, bone) {
  const out = [];
  const grades = bone === 'Cranium' ? [['', 'Preserved ', 0]] : [['', 'Preserved ', 0], ['-g', 'Gnawed ', 0], ['-a', 'Ancient ', 40]];
  const lords = LORD_GROUPS.has(state.group) ? [''].concat(LORDS) : [''];
  for (const [g, word, min] of grades) for (const side of ['', 'p', 's']) for (const lord of lords) for (const echo of [false, true]) {
    if (!lord && !echo && (!g || !side)) continue; // in the plain list
    const omens = [];
    if (side) omens.push(side === 'p' ? OMEN.necroP : OMEN.necroS);
    if (lord) omens.push(OMEN[lord]);
    if (echo) omens.push(OMEN.echoes);
    out.push({ id: 'bone' + g + (side ? '-' + side : '') + (lord ? '-' + lord : '') + (echo ? '-e' : ''), kind: 'bone', orb: word + bone, omens, side: side || undefined, lord, echo, min, gnawed: g === '-g' || undefined });
  }
  out.push({ id: 'bone-x', kind: 'bone', orb: 'Preserved ' + bone, omens: [OMEN.putrefy], putrefy: true, min: 0 });
  if (state.group === 'jewellery') out.push({ id: 'bone-b', kind: 'bone', orb: 'Altered Collarbone', omens: [], breach: true, min: 0 });
  return out;
}

// ---------- applying a step ----------
// One random result of a step: a new state. The caller checks can() first.
function apply(state, a, rand) {
  const s = clone(state);
  delete s.lock; // any change ends the preview of Hinekora's Lock
  const end = state.odds && state.odds.end;
  const add = (opt) => addRandom(s, Object.assign({ min: a.min }, opt), rand);
  const drop = (m) => { s.mods.splice(s.mods.indexOf(m), 1); };
  switch (a.kind) {
    case 'transmute': s.rarity = 'magic'; add({}); break;
    case 'augment': add({}); break;
    case 'regal': s.rarity = 'rare'; s.caps = rareCaps(s); add({}); break;
    case 'alch': s.rarity = 'rare'; s.caps = rareCaps(s); s.mods = []; for (let i = 0; i < 4; i++) add({ min: 0 }); break;
    case 'exalt': {
      const boost = a.catalyse ? { tags: qualityTags(s), f: catalysingFactor(s.quality, end) } : undefined;
      add({ side: a.side, boost });
      if (a.two) add({ side: a.side });
      if (a.catalyse) Object.assign(s, dropQuality(s));
      break;
    }
    case 'chaos': {
      const list = a.whittle ? whittled(s, a.side) : removable(s, a.side);
      if (list.length) drop(list[Math.floor(rand() * list.length)]);
      add({});
      break;
    }
    case 'annul': {
      const list = a.light ? s.mods.filter((m) => (m.kind === 'd' || m.des) && !m.frac) : removable(s, a.side);
      if (list.length) drop(list[Math.floor(rand() * list.length)]);
      break;
    }
    case 'essence': { const ess = lineOf(s, a, rand); s.rarity = 'rare'; s.caps = rareCaps(s); s.mods.push(made(ess.mod, ess.t, { crafted: true })); break; }
    case 'emotion':
    case 'perfect': {
      const ess = lineOf(s, a, rand);
      const list = perfectRemovals(s, ess === a.ess ? a : Object.assign({}, a, { ess }));
      if (list.length) drop(list[Math.floor(rand() * list.length)]);
      s.mods.push(made(ess.mod, ess.t, { crafted: true, frac: !!a.frac }));
      break;
    }
    case 'fracture': {
      const list = s.mods.filter((m) => m.kind !== 'd' && !m.des);
      if (list.length) list[Math.floor(rand() * list.length)].frac = true;
      break;
    }
    case 'bone': {
      // The new modifier goes to the omen's side, or to an open side. With no open slot there, a random modifier
      // of that side is removed first (poe2db: a full item loses a random modifier). Fractured modifiers stay.
      if (a.putrefy) { putrefied(s, a, rand); break; }
      // The Mark of the Abyssal Lord is the modifier the desecration removes, and its side is used.
      const mark = markOf(s), bone = mark ? onMark(s, a) : a;
      if (mark) drop(mark);
      const open = slots(s).open;
      let side = mark ? mark.side : a.side || (open.p > 0 && open.s > 0 ? (rand() < 0.5 ? 'p' : 's') : open.p > 0 ? 'p' : open.s > 0 ? 's' : '');
      if (!side || open[side] <= 0) {
        const list = removable(s, side || null);
        if (!list.length) break;
        const gone = list[Math.floor(rand() * list.length)];
        side = gone.side;
        drop(gone);
      }
      // The reveal: 3 choices, one is kept. a.pick names the wanted choice, a.rest the next best. With Omen of
      // Abyssal Echoes (a.echo) a reveal with no wanted choice is rolled once more.
      let ch = boneChoices(s, bone, side, rand);
      let got = a.pick ? a.pick(ch, s) : null;
      if (!got && a.echo && a.pick) { ch = boneChoices(s, bone, side, rand); got = a.pick(ch, s); }
      if (!got) got = (a.rest && a.rest(ch, s)) || ch[0];
      if (got) s.mods.push(made(got.mod, got.t, { des: true }));
      break;
    }
    case 'divine':
      if (a.blessed) break; // implicit values only: this state holds no range for them
      if (a.sanctify) {
        // One factor in steps of 1% for each modifier. A whole number is rounded to the nearest whole number.
        const o = cd.odds('sanctify') || { lo: 0.78, hi: 1.22 };
        const low = Math.round(o.lo * 100), steps = Math.round(o.hi * 100) - low + 1;
        for (const m of s.mods) if (m.vals) { const k = low + Math.min(steps - 1, Math.floor(rand() * steps)); m.vals = m.vals.map((v) => (Number.isInteger(v) ? Math.sign(v) * Math.round(Math.abs(v) * k / 100) : Math.round(v * k) / 100)); m.raw = null; }
        s.blocked = 'Sanctified';
        break;
      }
      for (const m of s.mods) { const t = tierOf(s, m); if (t && !m.frac) { m.vals = valuesAt(t, rand()); m.raw = null; } }
      break;
    case 'flux': {
      const list = fluxHits(s, a.to);
      if (!list.length) break;
      const m = list[Math.floor(rand() * list.length)];
      const x = fluxOf(s, m, a.to);
      s.mods[s.mods.indexOf(m)] = made(x.mod, x.t, { vals: valuesAt(x.mod.tiers[x.t], rand()), crafted: !!m.crafted, des: !!m.des }); // the value is rolled anew
      break;
    }
    case 'skill': s.fixed = s.fixed.map((x) => Object.assign({}, x, { lines: x.lines.map((l) => (SKILL.test(l.text) ? Object.assign({}, l, { text: l.text.replace(/Level \d+/, 'Level 20') }) : l)) })); break;
    case 'polish': {
      const max = qualityMax(s), k = (1 + max / 100) / (1 + s.quality / 100);
      if (s.core) { s.core = Object.assign({}, s.core); for (const x of ['a', 'e', 'es']) s.core[x] *= k; if (s.core.pd) s.core.pd = s.core.pd.map((v) => v * k); }
      s.quality = max;
      break;
    }
    case 'socket': s.sockets++; break;
    case 'rune':
      s.runes = (s.runes || []).concat(a.orb);
      if (a.key) s.pools.push(a.key);
      if (a.lift) { s.lift = Object.assign({ p: 0, s: 0 }, s.lift); s.lift[a.lift]++; if (s.rarity === 'rare') s.caps[a.lift]++; }
      if (a.craft) s.craftedMax = (s.craftedMax || CRAFTED_MAX) + 1;
      break;
    case 'lock': s.lock = true; break;
    case 'catalyst': Object.assign(s, quality(s, a)); break;
    default: break;
  }
  s.name = s.rarity === 'normal' ? s.baseItem : s.name;
  return s;
}
const capsOf = (s, c) => ({ p: Math.max(0, c + ((s.lift && s.lift.p) || 0)), s: Math.max(0, c + ((s.lift && s.lift.s) || 0)) });
// Modifier slots by rarity, with the item's own changes. Keyword text: "+1 Suffix Modifier allowed" gives 1 prefix and 2
// suffixes on a Magic item, 3 and 4 on a Rare one.
const rareCaps = (s) => capsOf(s, RARE_CAP[s.group] || 3);
const magicCaps = (s) => capsOf(s, 1);
// The line an essence gives: the action's own, or one at random when it can give more than one.
function lineOf(state, a, rand) {
  if (!a.alts) return a.ess;
  const taken = takenGroups(state);
  const list = a.alts.filter((x) => x.lvl <= state.ilvl && !x.mod.groups.some((g) => taken.has(g)));
  return list.length ? list[Math.floor(rand() * list.length)] : a.ess;
}
// Omen of Putrefaction: every slot gets a revealed modifier, and the item is corrupted. The 3 choices of each reveal are
// ordinary modifiers: none of 201 counted choices was a desecrated one.
function putrefied(s, a, rand) {
  s.mods = s.mods.filter((m) => m.frac);
  const n = (cd.odds('putrefaction') || { value: 6 }).value;
  const step = Object.assign({}, a, { ordinary: true });
  for (let i = 0; i < n; i++) {
    const open = slots(s).open;
    if (open.p + open.s <= 0) break;
    const side = open.p > 0 && open.s > 0 ? (rand() < 0.5 ? 'p' : 's') : open.p > 0 ? 'p' : 's';
    const ch = boneChoices(s, step, side, rand);
    const got = (a.pick && a.pick(ch, s)) || (a.rest && a.rest(ch, s)) || ch[0];
    if (!got) break;
    s.mods.push(made(got.mod, got.t, { des: true }));
  }
  s.blocked = 'Corrupted';
  s.corrupted = true;
}
// The item without its catalyst quality: the raised values fall back.
function dropQuality(state) {
  const tags = qualityTags(state);
  const k = 1 + state.quality / 100;
  return { quality: 0, catalyst: '', mods: state.mods.map((m) => { const mod = modOf(state, m); return mod && m.vals && m.lifted && mod.tags.some((x) => tags.includes(x)) ? Object.assign({}, m, { vals: m.vals.map((v) => Math.round(v / k * 100) / 100), raw: null, lifted: false }) : m; }) };
}

// A ring, amulet or jewel at its maximum quality of a catalyst: the values of the matching modifiers rise with the quality.
function quality(state, a) {
  const from = sameCatalyst(state, a) ? state.quality : 0;
  const max = Math.max(qualityMax(state), from);
  const lift = (1 + max / 100) / (1 + from / 100);
  const hit = new Set(catalystHits(state, a));
  return { quality: max, catalyst: a.orb.replace(/^Refined /, '').replace(/ Catalyst$/, ''), mods: state.mods.map((m) => (hit.has(m) && m.vals ? Object.assign({}, m, { vals: m.vals.map((v) => Math.round(v * lift * 100) / 100), raw: null, lifted: true }) : Object.assign({}, m))) };
}

// The state a step adds its modifiers to: the rarity it makes, the lines it takes away.
function before(state, a) {
  const s = clone(state);
  if (a.kind === 'transmute') s.rarity = 'magic';
  if (a.kind === 'regal' || a.kind === 'essence' || a.kind === 'alch') { s.rarity = 'rare'; s.caps = rareCaps(s); }
  if (a.kind === 'alch') s.mods = [];
  return s;
}
const boostOf = (s, a, end) => (a.catalyse ? { tags: qualityTags(s), f: catalysingFactor(s.quality, end) } : undefined);
// Every single modifier a step can add and its chance: [{ mod, t, p, lo, hi, src }]. For the steps that add one modifier to
// the state as it is (Transmutation, Augmentation, Regal, Exalted without the Greater omen).
// lo: this line at the low end of its weight and every other line at the high end. hi: the reverse.
function addTable(state, a) {
  const s = before(state, a);
  return tableOf(addable(s, { side: a.side, min: a.min, boost: boostOf(s, a) }));
}
function tableOf(list) {
  let lows = 0, highs = 0;
  for (const row of list) { lows += row.w * row.mod.src.lo; highs += row.w * row.mod.src.hi; }
  const out = [];
  for (const row of list) {
    const { lo, hi } = row.mod.src;
    const a = row.w * lo, b = row.w * hi;
    const low = a + highs - b > 0 ? a / (a + highs - b) : 0, high = b + lows - a > 0 ? b / (b + lows - a) : 0;
    for (const tr of row.tiers) { const part = tr.w / row.w; out.push({ mod: row.mod, t: tr.t, p: tr.w / list.total, lo: low * part, hi: high * part, src: row.mod.src }); }
  }
  return out;
}

// ---------- the chance of a wanted modifier ----------
// test(mod, t): true for a wanted modifier and tier.
const wantedRefs = (state, test) => {
  const out = [];
  const seen = (m) => { if (!out.includes(m.ref) && m.tiers.some((_, i) => test(m, i))) out.push(m.ref); };
  cd.pool(state.base).forEach(seen);
  for (const key of cd.extraKeys(state.base)) cd.extra(state.base, key).forEach(seen);
  return out;
};
const partIn = (row, test) => row.tiers.reduce((s, x) => s + (test(row.mod, x.t) ? x.w : 0), 0);
// Chance that n modifiers added one after the other hold a wanted one.
function addExact(s, opt, test, n) {
  const list = addable(s, opt);
  if (!list.length || n <= 0) return 0;
  let p = 0;
  for (const row of list) {
    const hit = partIn(row, test);
    p += hit / list.total;
    if (n > 1 && row.w > hit) {
      const next = clone(s);
      next.mods.push(made(row.mod, row.tiers[row.tiers.length - 1].t));
      p += (row.w - hit) / list.total * addExact(next, Object.assign({}, opt, { boost: undefined }), test, n - 1);
    }
  }
  return p;
}
// Chance that n choices drawn without a repeat hold no wanted one. rows: [{ w, hit }]
function missDraw(rows, n) {
  if (n <= 0 || !rows.length) return 1;
  const total = rows.reduce((s, r) => s + r.w, 0);
  if (n === 1) return 1 - rows.reduce((s, r) => s + r.hit, 0) / total;
  let p = 0;
  rows.forEach((r, i) => { if (r.w > r.hit) p += (r.w - r.hit) / total * missDraw(rows.filter((_, k) => k !== i), n - 1); });
  return p;
}
// The model of a reveal at one end of its range. More desecrated choices raise the chance of a desecrated line and lower the
// chance of an ordinary one: with ordinary lines wanted alone the two ends change places. want: [ref].
const ordinaryOnly = (base, want) => !!want && want.length > 0 && !want.some((ref) => { const m = cd.byRef(base, ref); return !!m && m.kind === 'd'; });
// No end: the counted figures.
function revealModel(base, o) {
  const m = (cd.odds('reveal') || {}).models, end = o && o.end;
  return !m ? { count: DES_COUNT, lordAll: true } : !end ? m.main : (end === 'hi') !== ordinaryOnly(base, o.want) ? m.hi : m.lo;
}
// Desecrated modifiers a reveal can show on a side. An Altered Collarbone adds the Breach modifiers to them.
function desRows(s, a, side) {
  const all = addable(s, { side, kind: 'd', more: a.breach ? cd.extra(s.base, 'breach') : null, bone: a.orb });
  return a.lord ? all.filter((r) => r.mod.tags.includes(a.lord + '_mod')) : all;
}
// Chance that a desecration on one side shows a wanted choice.
function revealExact(s, a, side, test) {
  const m = revealModel(s.base, s.odds);
  const rows = (list) => list.map((r) => ({ w: r.w, hit: partIn(r, test) }));
  const des = rows(desRows(s, a, side)), ord = rows(addable(s, { side, min: a.min }));
  let miss = 0;
  for (const [n, p] of m.lordAll && a.lord ? [[3, 1]] : m.count) { const k = Math.min(n, des.length); miss += p * missDraw(des, k) * missDraw(ord, 3 - k); }
  return 1 - (a.echo ? miss * miss : miss);
}
function boneExact(state, step, test) {
  const mark = markOf(state), a = mark ? onMark(state, step) : step;
  const s = mark ? without(state, mark) : state;
  const open = slots(s).open;
  const sides = mark ? [mark.side] : a.side ? [a.side] : ['p', 's'].filter((x) => open[x] > 0);
  if (sides.length && open[sides[0]] > 0) return sides.reduce((sum, side) => sum + revealExact(s, a, side, test) / sides.length, 0);
  const list = removable(s, sides[0] || null);
  return list.length ? list.reduce((sum, m) => sum + revealExact(without(s, m), a, m.side, test), 0) / list.length : 0;
}
// The exact chance of one step at the end of the range the state is set to. null: no exact form, use sample().
function exact(state, a, test) {
  const s = before(state, a);
  const end = state.odds && state.odds.end;
  const opt = { side: a.side, min: a.min, boost: boostOf(s, a, end) };
  switch (a.kind) {
    case 'transmute': case 'augment': case 'regal': return addExact(s, opt, test, 1);
    case 'exalt': return addExact(s, opt, test, a.two ? 2 : 1);
    case 'chaos': {
      const list = a.whittle ? whittled(s, a.side) : removable(s, a.side);
      return list.length ? list.reduce((sum, m) => sum + addExact(without(s, m), { min: a.min }, test, 1), 0) / list.length : 0;
    }
    case 'essence': case 'perfect': case 'emotion': {
      const taken = takenGroups(state);
      const list = a.alts ? a.alts.filter((x) => x.lvl <= state.ilvl && !x.mod.groups.some((g) => taken.has(g))) : [a.ess];
      return list.length ? list.filter((x) => test(x.mod, x.t)).length / list.length : 0;
    }
    case 'bone': return a.putrefy ? null : boneExact(state, a, test);
    default: return null;
  }
}
// Share of the ordinary roll weight of the item that has a source.
function knownShare(state) {
  let known = 0, all = 0;
  for (const m of linesFor(state, 'b')) { const w = m.tiers.reduce((x, r) => x + r.w, 0); all += w; if (m.src.trust !== 'assumed') known += w; }
  return all > 0 ? known / all : 0;
}
// Why a plan for the item gets no profit rank, or ''. Jewels, waystones, tablets and relics have no known roll weight.
const unranked = (state) => (knownShare(state) >= 0.5 ? '' : 'No roll weight is known for this item class. Chances are assumed.');
// Trust of a chance: 'assumed' when a wanted line, or most of the weight beside it, has no source. 'fixed': the item text of an
// essence, alloy or emotion with one line gives the result.
function trustOf(state, a, refs) {
  if (a.alts) return 'assumed';
  if (a.kind === 'essence' || a.kind === 'perfect' || a.kind === 'emotion') return 'fixed';
  // A desecrated line with a count (rings, greatsword suffixes) and an ordinary line with a weight have a source.
  const lines = a.kind === 'bone' ? linesFor(state, 'b', a.breach ? cd.extra(state.base, 'breach') : null) : linesFor(state, 'b');
  const wanted = lines.every((m) => m.src.trust !== 'assumed' || !refs.includes(m.ref));
  const gnawed = a.gnawed && refs.some((ref) => { const m = cd.byRef(state.base, ref); return !!m && m.kind === 'd'; });
  return wanted && !gnawed && !unranked(state) ? 'estimate' : 'assumed';
}
// Chance that a step adds a modifier test(mod, t) accepts: { p, lo, hi, trust, src }. p is the chance at the stated weights and
// the counted reveal model. An essence with one line is certain. null: a step with no exact form.
function odds(state, a, test) {
  const want = wantedRefs(state, test);
  const at = (end) => { const v = exact(Object.assign({}, state, { odds: end ? { end, want } : null }), a, test); return v == null ? null : v < 1e-12 ? 0 : Math.min(1, v); };
  const p = at('');
  if (p == null) return null;
  const lo = at('lo'), hi = at('hi');
  const key = a.kind === 'bone' ? (a.breach ? 'breach' : 'reveal') : a.catalyse ? 'catalysing' : a.alts ? 'essencePick' : a.ess ? '' : 'weights';
  return { p, lo: Math.min(p, lo, hi), hi: Math.max(p, lo, hi), trust: trustOf(state, a, want), src: key };
}
const boneOdds = (state, a, test) => (a.kind === 'bone' ? odds(state, a, test) : null);
// Hinekora's Lock shows the result of each currency before it is used. The chance that at least one of the steps shown has a
// wanted modifier. The first step used ends the preview.
function lockOdds(state, list, test) {
  const rows = list.map((a) => odds(state, a, test)).filter(Boolean);
  if (!rows.length) return null;
  const any = (k) => 1 - rows.reduce((m, r) => m * (1 - r[k]), 1);
  return { p: any('p'), lo: any('lo'), hi: any('hi'), trust: rows.some((r) => r.trust === 'assumed') ? 'assumed' : 'estimate', src: rows.map((r) => r.src).find(Boolean) || '' };
}
// Share of the modifiers a removal can take that test(m) accepts: { p, lo, hi, trust, src }.
function removeOdds(state, a, test) {
  const list = a.light ? state.mods.filter((m) => (m.kind === 'd' || m.des) && !m.frac) : a.kind === 'fracture' ? state.mods.filter((m) => m.kind !== 'd' && !m.des)
    : a.kind === 'perfect' || a.kind === 'emotion' ? perfectRemovals(state, a) : a.whittle ? whittled(state, a.side) : removable(state, a.side);
  if (!list.length) return null;
  const share = (rows) => rows.filter(test).length / rows.length;
  // A Perfect Essence on a full side: the item text names a random modifier and no side. The range holds both readings.
  const all = (a.kind === 'perfect' || a.kind === 'emotion') && !a.side ? removable(state) : list;
  const p = share(list), q = share(all);
  return { p, lo: Math.min(p, q), hi: Math.max(p, q), trust: list.length === 1 && all.length === 1 ? 'fixed' : 'assumed', src: a.kind === 'fracture' ? 'fracture' : 'removal' };
}
// The chance from runs of apply(), for steps with no exact form and for checks: { p, err, runs }. err: standard error.
function sample(state, a, test, runs, seed) {
  const rand = rng(seed || 1);
  const keys = new Set(state.mods.map((m) => m.ref));
  let hits = 0;
  for (let i = 0; i < runs; i++) if (apply(state, a, rand).mods.some((m) => m.fresh && m.ref >= 0 && (!keys.has(m.ref) || m.des) && test(modOf(state, m), m.t))) hits++;
  const p = hits / runs;
  return { p, err: Math.sqrt(Math.max(p * (1 - p), 1 / runs) / runs), runs };
}
// The state after a step added one given modifier.
function withMod(state, a, mod, t) {
  const s = clone(state);
  if (a && a.kind === 'transmute') s.rarity = 'magic';
  if (a && (a.kind === 'regal' || a.kind === 'essence')) { s.rarity = 'rare'; s.caps = rareCaps(s); }
  s.mods.push(made(mod, t, a && a.ess ? { crafted: true, frac: !!a.frac } : null));
  return s;
}
const without = (state, m) => { const s = clone(state); s.mods.splice(state.mods.indexOf(m), 1); return s; };

// The three choices of a desecration reveal on one side: [{ mod, t }]. Both kinds follow their weights in
// data/craft-weights.json. All three choices are on one side (counted). a.ordinary: no choice is a desecrated modifier.
function boneChoices(state, a, side, rand) {
  // A lord omen (a.lord: ulaman, amanamu or kurgal) leaves that lord's desecrated modifiers only.
  const des = a.ordinary ? [] : desRows(state, a, side);
  const ord = addable(state, { side, min: a.min });
  const model = revealModel(state.base, state.odds);
  let k = a.ordinary ? 0 : model.lordAll && a.lord ? 3 : pick(model.count, (x) => x[1], rand)[0];
  const out = [];
  const used = new Set();
  const draw = (list) => {
    const rows = list.filter((r) => !used.has(r.mod.ref));
    if (!rows.length) return false;
    const row = pick(rows, (x) => x.w, rand);
    used.add(row.mod.ref);
    out.push({ mod: row.mod, t: pick(row.tiers, (x) => x.w, rand).t });
    return true;
  };
  for (let i = 0; i < 3; i++) { if (k > 0 && draw(des)) k--; else if (!draw(ord)) draw(des); }
  return out;
}

module.exports = {
  markOf, onMark,
  fromItem, blank, clone, slots, addable, actions, boneActions, gradeActions, can, apply, addTable, odds, boneOdds, lockOdds, removeOdds, sample, unranked, withMod, without, props, rng, pick, made,
  removable, whittled, perfectRemovals, catalystHits, quality, boneChoices, takenGroups, modOf, tierOf, levelOf,
  valuesAt, rollOf, nameLines, hashes, modEffects, lineEffect, actionName, rareCaps, magicCaps, groupOf, classOf, linesFor, tableOf,
  craftedFull, qualityMax, qualityTags, catalysingFactor, catalystNeed, fluxHits, fluxOf, socketMax,
  GRADES, OMEN, LORDS, BONE, POOL_RUNES, POLISH, FLUX, CRAFTED_MAX, QUALITY_CAP, FRACTURE_MIN, CATALYST_MAX, CATALYST_USES, CATALYST_DOUBLE, DES_COUNT, revealModel, ELEMENTS
};
