'use strict';
// Gear rating and upgrade planning for one build and one character. Pure functions: no game, file or network access.
// Inputs: the build (the guide's item for each slot and the stat weights), the worn items (copied item text parsed
// by engine.js) and the character's needs (resistances and attributes).
// Outputs: a grade for each worn item, the slots to upgrade first, a comparison of a copied item with the worn one,
// and a trade site search for one slot.
// The verdict of a copied item comes from ledger.js (limits a swap breaks) and swapScore.js (damage and survival). The
// guide's stat weights decide between items those two figures rate as equal, and for builds with no damage figure.
const eng = require('./engine');
const tradeLink = require('./tradeLink');
const itemText = require('./itemText');
const ledger = require('./ledger');
const canUse = require('./canUse');
const craftSize = require('./craftSize'); // the size of a trade search
const swapScore = require('./swapScore');
const scanFit = require('./scanFit');
const gemData = require('./gemData');
const damageModel = require('./damageModel');
const craftData = require('./craftData'); // base items and their modifier lists
const stageGear = require('./stageGear'); // the items of a stage of the guide, by place
const guideParts = require('./guideParts');
const { GOOD_TIER, PIECE_CLASS, midOf, midTop, classOfType, modsOf, partial } = stageGear;
const { POLISH, groupOf } = require('./craftRules'); // the quality currency of each item class
const GOALS = require('../data/gear-goals.json');

const ELE = ['fire', 'cold', 'lightning'];
const ATTR = ['str', 'dex', 'int'];
const CAP = 75;
const ARMOUR_SLOTS = new Set(['helmet', 'body', 'gloves', 'boots', 'offhand']);
const WEAPON_SLOTS = new Set(['weapon', 'weapon3']);
// The slot that says how a piece counts. A weapon in the off hand counts like the weapon. A shield, focus or quiver of another set (weapon3) counts like the off hand.
const isArm = (item) => itemText.WEAPON_CLASS.test(String((item && item.itemClass) || ''));
const asSlot = (slot, item) => (!item || !item.itemClass ? slot : slot === 'offhand' && isArm(item) ? 'weapon' : slot === 'weapon3' && !isArm(item) ? 'offhand' : /Extra$/.test(slot) ? (isArm(item) ? 'weapon' : 'offhand') : slot);
const DEF_PROP = { armour: 'Armour', evasion: 'Evasion Rating', es: 'Energy Shield', energy_shield: 'Energy Shield' }; // defence type of a build -> the property of an item
const DEF_NAME = { armour: 'Armour', evasion: 'Evasion', es: 'Energy Shield', energy_shield: 'Energy Shield' }; // the same for a text
// Local lines of an armour piece or a weapon are part of the item's own Armour, Evasion, Energy Shield or damage.
const DEF_FIELD = { arm: ['Armour', 'ar'], eva: ['Evasion Rating', 'ev'], es: ['Energy Shield', 'es'] }; // the property of a piece and its field on the trade site
const LOCAL_DEF = new Set(['arm_flat', 'arm_pct', 'eva_flat', 'eva_pct', 'es_flat', 'es_pct', 'block']);
const WEAPON_LOCAL = new Set(['phys_pct', 'flat_phys', 'flat_fire', 'flat_cold', 'flat_lightning', 'flat_chaos', 'attack_speed', 'crit_chance', 'accuracy']);
// Skill level lines that raise the build's main skills.
const LEVEL_KEYS = { melee: ['lvl_melee', 'lvl_attack', 'lvl_all'], ranged: ['lvl_projectile', 'lvl_bow', 'lvl_attack', 'lvl_all'], spell: ['lvl_spell', 'lvl_all'], minion: ['lvl_minion', 'lvl_all'] };
const SLOT_ORDER = ['weapon', 'offhand', 'weapon3', 'quiver', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring', 'jewel']; // the order of the rows in the gear table
const COMMON = ['weapon', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring']; // slots every character has: a row stands for them with no item too
const BASE_DEF_WEIGHT = { armour: 0.35, evasion: 0.35, es: 0.9, energy_shield: 0.9 };

// [label, unit]. The labels of itemText.js cover the keys that have none here.
const LABEL = Object.assign({}, itemText.LABEL, {
  life: ['Life', ''], mana: ['Mana', ''], spirit: ['Spirit', ''], res_ele: ['Fire, cold and lightning resistance in total', '%'], res_chaos: ['Chaos resistance', '%'],
  res_fire: ['Fire resistance', '%'], res_cold: ['Cold resistance', '%'], res_lightning: ['Lightning resistance', '%'],
  str: ['Strength', ''], dex: ['Dexterity', ''], int: ['Intelligence', ''], ms: ['Movement speed', '%'], attack_speed: ['Attack speed', '%'],
  skill_speed: ['Skill speed', '%'], cast_speed: ['Cast speed', '%'], lvl_skill: ['Skill levels', ''], crit_chance: ['Critical hit chance', '%'],
  crit_dmg: ['Critical damage', '%'], rarity: ['Item rarity', '%'], accuracy: ['Accuracy', ''], flat_phys: ['Physical damage to attacks', ''],
  flat_fire: ['Fire damage to attacks', ''], flat_cold: ['Cold damage to attacks', ''], flat_lightning: ['Lightning damage to attacks', ''],
  flat_chaos: ['Chaos damage to attacks', ''], arm_ele: ['Armour applies to elemental damage', '%'], life_regen: ['Life regeneration', ''],
  mana_regen: ['Mana regeneration', '%'], flask_life: ['Flask life recovery', '%'], flask_charges: ['Flask charges', '%'], charm_charges: ['Charm charges', '%'],
  charm_duration: ['Charm duration', '%'], charm_slots: ['Charm slots', ''], stun: ['Stun threshold', ''], leech: ['Life leech', '%'], deflect: ['Deflection from evasion', '%'],
  arm_flat: ['Armour', ''], arm_pct: ['Armour', '%'], eva_flat: ['Evasion', ''], eva_pct: ['Evasion', '%'], es_flat: ['Energy Shield', ''], es_pct: ['Energy Shield', '%'],
  spell_dmg: ['Spell damage', '%'], minion_dmg: ['Minion damage', '%'], phys_pct: ['Physical damage', '%'], splash: ['Strikes deal splash damage', ''], life_kill: ['Life on kill', '%'],
  life_pct: ['Maximum life', '%'], dmg_pct: ['Damage', '%'], ele_atk_pct: ['Elemental damage with attacks', '%'], max_res: ['Maximum resistances', '%'],
  mana_eff: ['Mana cost efficiency', '%'], extra_dmg: ['Damage gained as extra', '%'], aoe: ['Area of effect', '%'], block: ['Block chance', '%'],
  fire_pct: ['Fire damage', '%'], cold_pct: ['Cold damage', '%'], lightning_pct: ['Lightning damage', '%'], chaos_pct: ['Chaos damage', '%'], ele_pct: ['Elemental damage', '%'],
  proj_speed: ['Projectile speed', '%'], bow_dmg: ['Bow damage', '%'], minion_life: ['Minion life', '%'], minion_res: ['Minion resistances', '%'], minion_speed: ['Minion speed', '%'],
  mana_kill: ['Mana on kill', ''], attr_req: ['Reduced attribute requirements', '%'], deflect_flat: ['Deflection', ''], lvl_melee: ['Melee skill levels', ''],
  lvl_attack: ['Attack skill levels', ''], lvl_projectile: ['Projectile skill levels', ''], lvl_bow: ['Bow skill levels', ''], lvl_spell: ['Spell skill levels', ''],
  lvl_minion: ['Minion skill levels', ''], lvl_all: ['Skill levels', ''], ally_dmg: ['Damage of allies in your presence', '%']
});
const ownLabel = (k) => { const x = eng.labelOfId(k, LABEL); return [x.label, x.unit]; }; // "dmg_pct|with Maces", "grants_skill:Purity of Ice"
const labelOf = (k) => (LABEL[k] || (/^lvl_named:/.test(k) ? [k.slice(10) + ' skill levels'] : ownLabel(k)))[0];
const unitOf = (k) => (LABEL[k] || (/^lvl_named:/.test(k) ? [k, ''] : ownLabel(k)))[1];
const round = (n) => Math.round(n);
// needs.attrs with known false holds a range (needsOf). The highest total decides if the character is short of an attribute.
// The lowest total decides what a replacement has to keep. have is an assumption then and decides nothing.
const mostOf = (A, k) => (A.known === false ? A.high[k] : (A.have[k] || 0) + (A.flex || 0) * 5);
const leastOf = (A, k) => (A.known === false ? A.low[k] : mostOf(A, k));

// The style of the guide counts. With a profile it has to fit the damage of the build: a guide style for attacks is no style for spells and minions.
const CAST = /^(spell|minion)$/;
function styleOf(build) {
  const own = build.profile && (!build.style || CAST.test(build.style) !== !!(build.noAttack || build.profile.kind === 'minion')) ? eng.styleFrom(build.profile, ledger.TAGS) : '';
  if (own) return own;
  if (build.style) return build.style;
  const w = build.weights || {};
  const top = [['minion', w.lvl_minion || 0], ['spell', w.lvl_spell || 0], ['ranged', w.lvl_projectile || 0], ['melee', w.lvl_melee || 0]].sort((a, b) => b[1] - a[1])[0];
  return top[1] > 0 ? top[0] : 'melee';
}
// ---------- the lines of spell and minion builds ----------
// Skill levels, spell damage, spell critical hits and damage of allies count when they fit the main skills of the stage. The main skills are the
// spell and minion skills with the most support gems. Their types are the tags in data/build-data.json. A line on the guide's own items of the stage fits too.
// A skill with no gem data has no known type: the lines of the guide decide then.
const ELEMENT = { fire: ['fire', 'Fire'], cold: ['cold', 'Cold'], lightning: ['lightning', 'Lightning'], chaos: ['chaos', 'Chaos'], phys: ['physical', 'Physical'] };
const isCaster = (build) => CAST.test(styleOf(build));
// With a profile the skills it names count: the skill with the damage for spells, and with the guide's minion skills for minions.
function mainSkillsOf(phase, build) {
  const P = build && build.profile, told = P && isCaster(build) ? [...new Set([P.damageSkill, P.skill])].filter((n) => n && ledger.TAGS[n] && !ledger.TAGS[n].support).map((name) => ({ name, n: 0, tags: ledger.TAGS[name].tags || [] })).filter((r) => r.tags.includes('spell') || r.tags.includes('minion')) : [];
  if (told.length && P.kind !== 'minion') return told;
  // A skill that sits in another gem (phase.hosted) uses the supports of that gem.
  const gems = (build ? ledger.gemsFor(build, phase) : (phase && phase.gems) || []), hosts = (phase && phase.hosted) || {}, supsOf = (name, sup) => ((sup || []).length ? sup : (hosts[name] && (gems.find((g) => g[0] === hosts[name]) || [])[1]) || []); // its own supports first
  const rows = gems.map(([name, sup]) => ({ name, n: supsOf(name, sup).length, tags: ledger.TAGS[name] ? ledger.TAGS[name].tags || [] : null }))
    .filter((r) => !(ledger.TAGS[r.name] || {}).support && (!r.tags || r.tags.includes('minion') || (r.tags.includes('spell') && !r.tags.some((t) => /^(persistent|buff|mark|meta|herald)$/.test(t)))));
  const most = Math.max(0, ...rows.map((r) => r.n));
  return told.filter((r) => !rows.some((x) => x.name === r.name)).concat(rows.filter((r) => r.n === most));
}
// Life is 1 and chaos damage does nothing: a keystone of the tree or of the worn gear says so (keystones of data/score-rules.json). With no tree read
// the keystones of the profile count at the last stage.
const NO_LIFE_KEYSTONES = Object.entries(damageModel.rules().keystones || {}).filter(([, r]) => r.life && r.immuneChaos).map(([name]) => name);
function immune(needs, build, phase) {
  const C = needs && needs.ledger;
  if (!C) return false;
  const G = ledger.gearSums(C.equipped), P = build && build.profile, last = build && (build.phases || [])[build.phases.length - 1];
  return NO_LIFE_KEYSTONES.some((k) => ledger.hasKeystone(C, G, k) || (!C.tree && !!P && !!phase && phase === last && (P.keystones || []).includes(k)));
}
// The build with the weights of one stage. A melee build stays as it is. A ranged build gets weights for projectile damage and additional arrows.
// levelKeys: the skill level lines that count. main: the main skills, open: the ones with no known type. With Chaos Inoculation taken the Life and chaos resistance lines count 0: "Maximum Life is 1. Immune to Chaos Damage and Bleeding".
const NO_LIFE = ['life', 'life_pct', 'life_regen', 'life_kill', 'flask_life', 'leech', 'res_chaos'];
const staged = new WeakMap(); // build -> stage -> [with Life, with Chaos Inoculation]
function forStage(build, phase, needs) {
  const ci = immune(needs, build, phase) ? 1 : 0;
  if (!phase || build.staged || (!ci && styleOf(build) === 'melee')) return build;
  if (!staged.has(build)) staged.set(build, new WeakMap());
  const of = staged.get(build);
  if (!of.has(phase)) of.set(phase, []);
  return (of.get(phase)[ci] = of.get(phase)[ci] || stageOf(build, phase, ci));
}
function stageOf(build, phase, ci) {
  const w = Object.assign({}, build.weights), out = Object.assign({}, build, { weights: w, staged: true });
  if (ci) { for (const k of NO_LIFE) w[k] = 0; out.noLife = true; }
  if (styleOf(build) === 'ranged') {
    const roles = eng.rolesOf(build), bow = ARROW_CLASSES.some((c) => roles[c] === 'weapon'), put = (k, v) => { if (w[k] == null) w[k] = v; };
    put('proj_dmg', w.dmg_pct || 1); put('arrows', bow ? ARROW_WEIGHT : 0); put('arrow_chance', bow ? ARROW_WEIGHT / 100 : 0);
    if (!bow) w.bow_dmg = 0;
  }
  if (!isCaster(build)) return out;
  const style = styleOf(build), main = mainSkillsOf(phase, build), known = main.filter((r) => r.tags), open = known.length < main.length || !main.length, own = LEVEL_KEYS[style];
  const items = stageGear.itemsOf(phase), texts = items ? items.concat(phase.jewels || []).filter((it) => !it.unique).flatMap((it) => it.lines || []) : Object.values((phase && phase.gear) || {}).flat();
  const lines = texts.filter((l) => l && !/^U:/.test(l)).map((l) => l.replace(/^!/, ''));
  const asked = new Set(lines.flatMap((l) => eng.statsFromLine(l, build)).map((s) => s.key)), guide = (re) => [...asked].some((k) => re.test(k));
  const spells = known.filter((r) => r.tags.includes('spell')), has = (list, tag) => list.some((r) => r.tags.includes(tag));
  const spell = !!spells.length || guide(/^(lvl_spell|spell_|crit_spell)/) || (style === 'spell' && open), minion = has(known, 'minion') || guide(/^(lvl_minion|minion_|ally_dmg)/) || (style === 'minion' && open);
  const levels = own.filter((k) => k === 'lvl_all').concat(spell ? 'lvl_spell' : [], minion ? 'lvl_minion' : [], main.map((r) => 'lvl_named:' + r.name), [...asked].filter((k) => /^lvl_named:/.test(k)));
  const per = (k, on, value) => { w[k] = on ? w[k] || value : 0; };
  per('spell_dmg', spell, SPELL_WEIGHT); per('minion_dmg', minion, SPELL_WEIGHT); per('minion_speed', minion, w.skill_speed || 3); per('minion_life', minion, 1); per('minion_res', minion, 0.5);
  w.ally_dmg = minion ? w.minion_dmg : 0; w.spell_more = w.spell_dmg; w.crit_spell = spell ? w.crit_chance || 0 : 0; w.crit_spell_dmg = spell ? w.crit_dmg || 0 : 0;
  let ele = false;
  for (const [e, [tag, name]] of Object.entries(ELEMENT)) {
    const cast = has(spells, tag) || asked.has('lvl_spell_' + e) || asked.has('spell_more_' + e), any = cast || has(known, tag) || asked.has('lvl_named:' + name), pct = e === 'phys' ? 'phys_pct_global' : e + '_pct';
    if (cast) levels.push('lvl_spell_' + e);
    if (any) levels.push('lvl_named:' + name);
    w['spell_more_' + e] = cast ? w.spell_dmg : 0;
    if (!any && !open && !asked.has(e === 'phys' ? 'phys_pct' : pct)) w[pct] = 0;
    if (any && !/^(chaos|phys)$/.test(e)) ele = true;
  }
  if (ele) levels.push('lvl_named:Elemental'); else if (!open && !asked.has('ele_pct')) w.ele_pct = 0;
  return Object.assign(out, { levelKeys: [...new Set(levels)], main: main.map((r) => r.name), open: main.filter((r) => !r.tags).map((r) => r.name) });
}
const SPELL_WEIGHT = 1.5; // the weight of Spell damage and Minion damage in src/importer.js
const ARROW_WEIGHT = 50;  // an estimate: one more arrow counts like one skill level
const RULES = GOALS.rules || {}, ARROW_CLASSES = RULES.arrowClasses || []; // arrowClasses: the item classes that fire arrows
const levelKeysOf = (build) => build.levelKeys || LEVEL_KEYS[styleOf(build)] || [];
// The lines of an item that a spell or minion build does not use, as text: levels of another element, attack damage. [] for the other builds.
const FITS = /^(lvl_|spell_|crit_spell|cast_speed$|attack_speed$|flat_|ele_atk_pct$|minion_|ally_dmg$|bow_dmg$|proj_dmg$|(fire|cold|lightning|chaos|phys|ele)_pct$)/;
const inUse = (build, k) => (/^lvl_/.test(k) ? levelKeysOf(build).includes(k) : ((build.weights || {})[k === 'phys_pct' ? 'phys_pct_global' : k] || 0) > 0);
const isAttackLine = (text, build) => !!build.noAttack && eng.statsFromLine(text).length > 0 && (/ damage to attacks\b/i.test(text) || !eng.statsFromLine(text, build).length); // a line for attacks alone, on a build with no attack damage
function unusedLines(item, build, slot) {
  if (!build.levelKeys || item.rarity === 'Unique') return [];
  const at = asSlot(slot, item);
  return (item.mods || []).filter((m) => {
    const st = eng.statsFromLine(m.text, build);
    if (!st.length) return isAttackLine(m.text, build);
    const on = st.filter((s) => !(WEAPON_SLOTS.has(at) && WEAPON_LOCAL.has(s.key)));
    return on.length && on.every((s) => FITS.test(s.key) && !inUse(build, s.key));
  }).map((m) => itemText.stripRanges(m.text));
}
// The parse a worn item was saved with can be older than the parser: read the item text again.
const freshCache = new Map(); // item text -> the item
function fresh(it) {
  if (!it || typeof it.raw !== 'string') return it || null;
  if (!freshCache.has(it.raw)) { if (freshCache.size > 400) freshCache.clear(); freshCache.set(it.raw, eng.parseItem(it.raw) || it); }
  return freshCache.get(it.raw);
}
const listOf = (v) => [].concat(v || []).filter(Boolean).map(fresh);

// ---------- what an item gives ----------
// Every line counts: implicit, rune and explicit.
function itemStats(item, build) {
  const stats = {}; const unknown = [];
  for (const m of (item && item.mods) || []) {
    const st = eng.statsFromLine(m.text, build);
    if (!st.length) unknown.push(m.text);
    for (const s of st) stats[s.key] = (stats[s.key] || 0) + s.value;
  }
  // The Spirit of a sceptre is a figure of the item. Its own lines are in it.
  const spirit = parseInt(((item && item.props) || {}).Spirit, 10);
  if (spirit > 0) stats.spirit = spirit;
  return { stats, unknown };
}
const resOf = (stats) => ({ fire: stats.res_fire || 0, cold: stats.res_cold || 0, lightning: stats.res_lightning || 0, chaos: stats.res_chaos || 0 });
const attrOf = (stats) => ({ str: stats.str || 0, dex: stats.dex || 0, int: stats.int || 0 });
// Stats as the guide comparison counts them: the three elemental resistances are one total, the skill level lines
// that raise the build's skills are one total, and local lines are left to the item's own properties.
function fold(stats, slot, build) {
  const out = {};
  const lv = levelKeysOf(build);
  for (const [k, v] of Object.entries(stats)) {
    if (ARMOUR_SLOTS.has(slot) && LOCAL_DEF.has(k)) continue;
    if (WEAPON_SLOTS.has(slot) && WEAPON_LOCAL.has(k)) continue;
    if (k === 'res_fire' || k === 'res_cold' || k === 'res_lightning') { out.res_ele = (out.res_ele || 0) + v; continue; }
    if (/^lvl_/.test(k)) { if (lv.includes(k)) out.lvl_skill = (out.lvl_skill || 0) + v; continue; }
    out[k] = (out[k] || 0) + v;
  }
  return out;
}
function weightOf(build, key) {
  const w = build.weights || {};
  if (key === 'res_ele') return w.res_fire != null ? w.res_fire : 1.2;
  if (key === 'lvl_skill') return Math.max(50, ...(LEVEL_KEYS[styleOf(build)] || []).map((k) => w[k] || 0));
  return w[key] != null ? w[key] : 0;
}

// ---------- the item of the build profile for a slot ----------
// src/buildProfile.js gives each slot its lines: least, the lowest roll worth a buy, best, the top roll, stat, the stat numbers of the trade site. One piece
// has room for a part of them (MOST). The lines it has to have come first, then the heaviest. Two lines of one modifier group do not fit on one piece.
// Side, group and tiers of a line come from the modifier list of the base (data/craft-weights.json).
const MOST = { jewel: 2, flask: 1, charm: 1 }; // prefixes, and suffixes. 3 for the other pieces
const JEWEL_TYPES = ['Ruby', 'Emerald', 'Sapphire']; // the plain jewels. With no base in the profile the one that has most of the lines
const DEF_ATTR = { armour: 'str', evasion: 'dex', es: 'int', energy_shield: 'int' };
// true: the profile stands in for a guide with no lines. A guide of an attack build decides alone.
const byProfile = (build) => !!(build && build.profile && (build.weightsFrom === 'profile' || build.missing));
// The item class of a slot for this build. The first class of the hand counts. phase: the class the stage has in the slot counts before it.
function classAt(build, slot, phase) {
  if (PIECE_CLASS[slot]) return PIECE_CLASS[slot];
  const at = phase ? placeFor(build, phase, slot) : null;
  if (at && at.cls) return at.cls;
  const H = eng.handsOf(build);
  return (slot === 'weapon' ? H.main : slot === 'offhand' ? H.off.filter((c) => !PIECE_QUIVER.test(c)).concat(H.second) : slot === 'weapon3' ? H.otherMain.concat(H.otherOff) : [])[0] || '';
}
const PIECE_QUIVER = /^Quivers$/;
// The lines of the profile for a slot. The other weapon set, or the weapon of a companion, stands in weapon3.
function groupAt(P, slot) {
  const G = P.gear || {}, all = (slot === 'weapon3' ? [G.weaponExtra, G.weapon2, G.weapon3] : [G[slot]]).filter(Boolean).flatMap((g) => [g].concat(g.alt || []));
  return all.find((x) => x.lines.length) || all.find((x) => (x.uniques || []).length) || null;
}
// The base item of a sample: the first base of the profile the level allows, else the best one of the class with the defences of the build.
function baseAt(build, slot, g, cls, level) {
  const items = craftData.data().items, jewel = cls === PIECE_CLASS.jewel, fits = (n) => items[n] && items[n][1] <= level && (jewel ? JEWEL_TYPES.includes(items[n][0]) : !cls || classOfType(items[n][0]) === cls), own = (g.bases || []).find(fits);
  const defs = eng.defencesOf(build).map((d) => DEF_ATTR[d]).filter(Boolean), key = ATTR.filter((k) => defs.slice(0, 2).includes(k)).join('_');
  const know = (t) => g.lines.filter((l) => (l.each || [l]).some((x) => modsOf(t).has(craftData.norm(x.text)))).length;
  const type = own ? items[own][0] : jewel ? JEWEL_TYPES.map((t) => [t, know(t)]).sort((x, y) => y[1] - x[1])[0][0] : craftData.classBase(cls, key) || '', name = own || (type ? (craftData.baseItems(type).find((b) => b.drop <= level) || {}).name : '') || '';
  return { name, type, props: (items[name] || [])[2] || {}, implicits: (items[name] || [])[3] || [] };
}
const LEVEL_LINE = /^\+# to Level of /;
// One part of a line with its rolls for a level: low, the lowest one worth a buy, high, the best one. null when it is not known.
// i: the place of the part in a modifier with several lines ("#% increased Physical Damage, +# to Accuracy Rating"). ilvl: the item level the build data has for the line.
function partOf(x, mod, level, i, ilvl) {
  const tiers = !mod ? [] : i == null ? mod.tiers.filter((t) => t.r.length && t.r.length <= 2) : mod.tiers.filter((t) => t.r[i]).map((t) => ({ lvl: t.lvl, r: [t.r[i]] })), can = tiers.filter((t) => t.lvl <= level), full = can.length === tiers.length, top = can[can.length - 1] || tiers[0], good = can[Math.max(0, can.length - 1 - GOOD_TIER)] || tiers[0];
  const best = x.best && x.best[1] != null ? x.best[1] : null, least = x.least != null ? x.least : !top && best == null && LEVEL_LINE.test(x.text) ? 1 : null; // a skill level line with no known roll: +1 is the lowest there is
  const high = full || !top ? (best != null ? best : top ? midTop(top.r) : least) : midTop(top.r), low = full && least != null ? least : good ? midOf(good.r) : least;
  return { text: x.text, key: x.key || '', ids: x.stat || [], low: low != null && high != null ? Math.min(low, high) : low, high, late: tiers.length ? !can.length : !mod && ilvl > level }; // late: no roll of it at this level
}
const PIECES = new WeakMap(); // profile -> { slot, class and level: piece }
// { slot, cls, base, uniques, lines: [line], pick: [line] }: lines, every line of the profile, pick, the ones of one piece. A line: { text, must, weight, side,
// all, parts: [part] }. More than one part: one of them will do, with all: each of them. null with no lines and no unique of the level.
function pieceOf(build, slot, level) {
  const P = build && build.profile, g = P ? groupAt(P, slot) : null;
  if (!g) return null;
  const at = Math.max(1, Math.min(100, Math.round(level || 100))), cls = classAt(build, slot), key = [slot, cls, at, eng.defencesOf(build).join('+'), build.noLife ? 'no life' : ''].join('|');
  if (!PIECES.has(P)) PIECES.set(P, {});
  const kept = PIECES.get(P);
  if (key in kept) return kept[key];
  const uniques = (g.uniques || []).filter((u) => at === 100 || stageGear.uniqueLevel(u) <= at); // a unique for a later level is no item of this one
  if (!g.lines.length && !uniques.length) return (kept[key] = null);
  const base = baseAt(build, slot, g, cls, at), mods = base.type ? modsOf(base.type) : new Map(), most = MOST[slot] || 3, find = (t) => mods.get(craftData.norm(t)) || null;
  const lines = g.lines.map((l) => {
    // A line of a later stage of the guide has the number of that stage: its rolls at this level count.
    if (l.from === 'guide' && !l.each && !/#/.test(l.text)) { const own = stageGear.lineOf((l.must ? '!' : '') + l.text, base.type, cls, at); return Object.assign(own, { weight: l.weight || 0, side: l.side ? l.side[0] : own.side, later: true }, (l.stat || []).length ? { parts: [Object.assign({}, own.parts[0], { ids: l.stat })] } : null); }
    const whole = l.all ? find(l.text) : null, all = (l.each || [l]).map((x, i) => (whole ? partOf(x, whole, at, i, l.ilvl) : partOf(x, find(x.text), at, null, x.ilvl || l.ilvl))), can = all.filter((x) => !x.late), parts = l.all || !can.length ? all : can, mod = whole || (l.each || [l]).map((x) => find(x.text)).find(Boolean) || null;
    return { text: l.text, must: !!l.must, weight: l.weight || 0, side: l.side ? l.side[0] : mod ? mod.side : '', all: !!l.all, parts, groups: mod ? mod.groups : [], known: !!mod, late: l.all ? all.some((x) => x.late) : !can.length };
  }).filter((l) => !l.late && !l.cost);
  if (!lines.length && !uniques.length) return (kept[key] = null);
  const pick = [], used = new Set(), sides = { p: 0, s: 0 }, texts = new Map(), some = lines.some((l) => l.known || l.must); // a line the base does not know is left out when others are known
  // With Life at 1 the lines of Life and chaos resistance are left out: forStage says so.
  const dead = (x) => { const keys = build.noLife ? eng.statsFromLine(lineAt(x, x.low), build).map((s) => s.key) : []; return !!keys.length && keys.every((k) => NO_LIFE.includes(k)); };
  const fit = !build.noLife ? lines : lines.map((l) => (l.all ? l : Object.assign({}, l, { parts: l.parts.filter((x) => !dead(x)) }))).filter((l) => l.parts.length && !(l.all && l.parts.every(dead)));
  for (const l of fit.slice().sort((a, b) => (b.must ? 1 : 0) - (a.must ? 1 : 0) || b.weight - a.weight)) {
    const many = l.parts.length > 1 && !l.all; // a choice of several lines can stand twice: "+#% to Fire, Cold or Lightning Resistance"
    if (pick.length >= most * 2 || (l.side && sides[l.side] >= most) || (some && !l.known && !l.must) || (texts.get(l.text) || 0) >= (many ? l.parts.length : 1) || (!many && l.groups.some((x) => used.has(x)))) continue;
    if (l.side) sides[l.side]++;
    texts.set(l.text, (texts.get(l.text) || 0) + 1);
    if (!many) l.groups.forEach((x) => used.add(x));
    pick.push(l);
  }
  return (kept[key] = { slot, cls, base, uniques, lines, pick });
}
// A line with a roll written in. Two numbers ("Adds # to # Physical Damage"): the roll is the middle of both.
const withRoll = (text, v) => text.replace(/#/g, () => String(Math.round(v * 100) / 100));
const lineAt = (part, v) => (!/#/.test(part.text) ? part.text : v == null ? '' : withRoll(part.text, v));

// ---------- the guide's item for a slot ----------
// A stage with items (stageGear.placesOf) has one for each place. place: the place. Without it the item the piece is compared with decides: the unique
// with its name, a weapon with the weapon of the other set and a shield with its off-hand, a ring with the ring of the guide it comes closest to (of two that are
// as near the one with its base).
// null for a stage without items, and for a slot the guide leaves empty.
const sameBase = (place, item) => !!item.base && String((place.item || {}).base || '').toLowerCase() === item.base.toLowerCase();
function placeFor(build, phase, slot, item, place) {
  const list = phase && stageGear.placesOf(build, phase);
  if (!list) return null;
  if (place) return list.find((x) => x.place === place) || null;
  const here = list.filter((x) => x.slot === slot), kind = item && slot === 'weapon3' ? here.filter((x) => stageGear.isArmClass(x.cls) === isArm(item)) : here;
  if (!item || kind.length < 2) return kind[0] || null;
  const same = item.rarity === 'Unique' ? kind.find((x) => x.item.unique && isNamed(item, [x.item.name])) : null, rare = kind.filter((x) => !x.item.unique);
  if (same || rare.length < 2) return same || rare[0] || kind[0];
  const at = asSlot(slot, item), have = fold(itemStats(item, build).stats, at, build), share = (x) => { const w = Object.entries(guideWants(x, build, at, phase).stats); return w.length ? w.reduce((n, [k, v]) => n + (v > 0 ? Math.min(1, (have[k] || 0) / v) : 0), 0) / w.length : 0; };
  return rare.map((x) => [x, share(x), sameBase(x, item) ? 1 : 0]).sort((a, b) => b[1] - a[1] || b[2] - a[2])[0][0];
}
// The lines of a guide item without the ones that do nothing for the build: Life with a Life of 1, attack damage without attacks, damage with a weapon class that no
// hand of the stage has. An item with such lines alone keeps them.
const WITH_CLASS = /\|.*\bwith (?:(?:One|Two)[- ]Handed )?(?:Melee )?(Swords|Maces|Axes|Bows|Crossbows|Spears|Quarterstaves|Staves|Daggers|Claws|Flails|Talismans|Wands|Sceptres|Traps)\b/;
const noLifeLine = (l, build) => !!build.noLife && l.parts[0].stats.length > 0 && l.parts[0].stats.every((k) => NO_LIFE.includes(k));
function useful(piece, build, phase) {
  if (piece.from !== 'guide' || piece.pick.length < 2) return piece;
  const list = (phase && stageGear.placesOf(build, phase)) || [], H = eng.handsOf(build), hands = list.length ? list.filter((x) => /^(?:weapon|offhand)/.test(x.place)).map((x) => x.cls) : [].concat(H.main, H.off, H.second, H.otherMain, H.otherOff);
  const other = (l) => { const ids = eng.lineStats(l.guide).map((s) => WITH_CLASS.exec(s.id)); return ids.length > 0 && hands.length > 0 && ids.every((m) => m && !hands.some((c) => c.endsWith(m[1]))); };
  const pick = piece.pick.filter((l) => l.key || !(noLifeLine(l, build) || isAttackLine(l.guide, build) || other(l)));
  return pick.length && pick.length < piece.pick.length ? Object.assign({}, piece, { pick }) : piece;
}
// The item of a place in the form of wants(). at: the place. local: the lines that count in the item's own damage, defence or block, as text.
// A roll over the best one the last level of the stage can have is that best roll.
function guideWants(at, build, slot, phase) {
  const piece = useful(stageGear.pieceFor(build, at, stageGear.levelAt(phase, 100)), build, phase), out = { unique: piece.uniques[0] || null, stats: {}, must: new Set(), other: [], lines: piece.uniques.length ? ['U:' + piece.uniques[0]] : piece.pick.map((l) => l.guide), levels: {}, local: [], at, keys: piece.keys || [] };
  if (!piece.uniques.length) out.piece = piece;
  for (const l of piece.pick) {
    const text = l.capped ? lineAt(l.parts[0], l.parts[0].high) : l.guide, one = {};
    for (const s of eng.statsFromLine(text, build)) one[s.key] = (one[s.key] || 0) + s.value;
    const f = fold(one, slot, build);
    if (f.lvl_skill) for (const [k, v] of Object.entries(one)) if (/^lvl_/.test(k)) out.levels[k] = Math.max(out.levels[k] || 0, v);
    if (!Object.keys(f).length) { (Object.keys(one).length ? out.local : out.other).push(text); continue; }
    for (const [k, v] of Object.entries(f)) { out.stats[k] = (out.stats[k] || 0) + v; if (l.must) out.must.add(k); }
  }
  return out;
}
// item: the piece it is compared with. A weapon in the off hand counts like the weapon.
function wants(build, phase, slot, item, place) {
  const at = placeFor(build, phase, slot, item, place), full = !!stageGear.itemsOf(phase);
  if (at) return guideWants(at, build, item ? asSlot(at.slot, item) : at.slot === 'offhand' && stageGear.isArmClass(at.cls) ? 'weapon' : at.slot === 'weapon3' && !stageGear.isArmClass(at.cls) ? 'offhand' : at.slot, phase);
  const own = full ? [] : ((phase && phase.gear) || {})[slot] || [], fill = !own.length && byProfile(build) && (!full || stageGear.openSlots(build, phase, [slot]).length > 0), piece = fill ? pieceOf(build, slot, (phase && phase.max) || 100) : null;
  slot = item ? asSlot(slot, item) : slot === 'offhand' && itemText.WEAPON_CLASS.test(classAt(build, slot)) ? 'weapon' : slot;
  if (piece) return wantsOf(piece, build, slot);
  const lines = own;
  const out = { unique: null, stats: {}, must: new Set(), other: [], lines, levels: {} }; // levels: the skill level lines by their own key
  for (const raw of lines) {
    if (raw.startsWith('U:')) { out.unique = eng.uniqueName(raw.slice(2).trim()); continue; }
    const must = raw.startsWith('!'), text = must ? raw.slice(1) : raw;
    const one = {};
    for (const s of eng.statsFromLine(text, build)) one[s.key] = (one[s.key] || 0) + s.value;
    const f = fold(one, slot, build);
    if (f.lvl_skill) for (const [k, v] of Object.entries(one)) if (/^lvl_/.test(k)) out.levels[k] = Math.max(out.levels[k] || 0, v);
    if (!Object.keys(f).length) { if (!Object.keys(one).length) out.other.push(text); continue; }
    for (const [k, v] of Object.entries(f)) { out.stats[k] = (out.stats[k] || 0) + v; if (must) out.must.add(k); }
  }
  return out;
}
// The same from the profile. The lowest roll worth a buy counts as the whole line. any: { key: { key: roll } } the lines that will do in place of one.
// ids: { key: the stat numbers of the trade site }.
function wantsOf(piece, build, slot) {
  const out = { unique: piece.pick.length ? null : eng.uniqueName(piece.uniques[0]), stats: {}, must: new Set(), other: [], lines: piece.pick.map((l) => l.text), levels: {}, any: {}, ids: {}, piece };
  for (const l of piece.pick) {
    const rows = (l.all ? [l.parts] : l.parts.map((x) => [x])).map((parts) => {
      const one = {};
      for (const x of parts) for (const s of eng.statsFromLine(lineAt(x, x.low), build)) { one[s.key] = (one[s.key] || 0) + s.value; if (x.ids.length) out.ids[s.key] = x.ids; }
      return { one, f: fold(one, slot, build) };
    });
    const first = rows.find((r) => Object.keys(r.f).length);
    if (!first) { if (!rows.some((r) => Object.keys(r.one).length)) out.other.push(plainText(l)); continue; }
    for (const [k, v] of Object.entries(first.one)) if (/^lvl_/.test(k)) out.levels[k] = Math.max(out.levels[k] || 0, v);
    for (const [k, v] of Object.entries(first.f)) { out.stats[k] = (out.stats[k] || 0) + v; if (l.must) out.must.add(k); }
    const k0 = Object.keys(first.f)[0], more = rows.filter((r) => r !== first).flatMap((r) => Object.entries(r.f)).filter(([k]) => k !== k0);
    if (more.length && !(k0 in out.any)) out.any[k0] = Object.fromEntries(more);
  }
  return out;
}
// A line with no roll, for a list: "maximum Mana", "Fire, Cold or Lightning Resistance" stays as the parts with "or".
const bare = (text) => text.replace(/^Adds # to # /, '').replace(/\+?#%? (?:to )?/g, ''); // a line with no numbers
const plainText = (l) => l.parts.map((x) => (/#/.test(x.text) ? bare(x.text) : x.text)).join(l.all ? ' and ' : ' or ');
const FROM_DATA = ' (build data)', FROM_LATER = ' (later stage of the guide)'; // behind a text whose lines come from the profile. FROM_LATER: all of them are the ones of a later stage
const markOf = (piece, lines) => { const l = lines || piece.pick; return piece.from === 'guide' ? '' : l.length && l.every((x) => x.later) ? FROM_LATER : FROM_DATA; }; // lines: the ones the text shows
const FLAG = new Set(['splash', 'mana_kill']); // a line shown with no number. mana_kill: the weights count "Gain 3 Mana" and "Recover 2% of Mana" as one figure
const SHOWN = { leech: 0.1 }, shown = (k, v) => v * (SHOWN[k] || 1); // the weights count 8% leech as 80
const put = (k, v) => (unitOf(k) ? round(v) + unitOf(k) : '+' + round(v)), amount = (k, v) => put(k, shown(k, v));
const named = (k, v) => (FLAG.has(k) ? labelOf(k) : labelOf(k) + ' ' + amount(k, v));
const nameWith = (name, keys) => { const l = (keys || []).map((k) => k.short).filter(Boolean); return name + (l.length ? ' (' + l.join(', ') + ')' : ''); }; // "Megalomaniac (Rhythm of Ice, Lord of Horrors)"
const keysLeft = (item, keys) => (keys || []).filter((k) => !stageGear.hasKey(item, k)); // what makes an item the one of the guide and this one has not
function wantText(w) {
  if (w.unique) return [nameWith(w.unique, w.keys)];
  return (w.keys || []).filter((k) => k.skill).map((k) => k.text).concat(Object.entries(w.stats).map(([k, v]) => named(k, v)).concat(w.local || [])); // a local line of the guide ("20% increased Block chance") has no figure of its own here: it stands as text
}

const uniqueShown = (w) => (w.unique ? nameWith(w.unique, w.keys) : null);
// The same for a row of the gear table: the lines of the profile say where they are from.
function wantShown(w) {
  const list = wantText(w);
  return w.piece && w.piece.from !== 'guide' && list.length ? list.slice(0, -1).concat(list[list.length - 1] + markOf(w.piece)) : list;
}

// Grade of one item against the guide's item for the slot, 0 to 100. null when the guide gives no numbers for it.
// Each stat counts by its share of the guide item. With the character's resistances known and all three at the cap,
// the resistance part counts as met.
function rate(item, build, phase, slot, needs, place) {
  const w = wants(build, phase, slot, item, place);
  slot = asSlot(slot, item);
  const { stats } = itemStats(item, build);
  const have = fold(stats, slot, build);
  const out = { grade: null, rows: [], miss: [], unique: w.unique, isUnique: false, other: w.other, want: w };
  if (w.unique) {
    out.isUnique = item.rarity === 'Unique' && isNamed(item, [w.unique]) && !keysLeft(item, w.keys).length;
    if (out.isUnique) out.grade = 100;
    return out;
  }
  const capped = !!(needs && needs.res) && ELE.every((e) => needs.res[e] >= CAP);
  // An attribute the gems need and the character already has counts as met.
  const attrMet = (k) => ATTR.includes(k) && !!(needs && needs.attrs) && leastOf(needs.attrs, k) >= needOf(needs, k, item);
  let sum = 0, got = 0;
  for (const [k, want] of Object.entries(w.stats)) {
    const wt = weightOf(build, k) * want;
    if (!(wt > 0)) continue;
    const h = have[k] || 0, other = Math.max(0, ...Object.entries((w.any || {})[k] || {}).map(([j, v]) => (v > 0 ? (have[j] || 0) / v : 0)));
    const cov = (k === 'res_ele' && capped) || attrMet(k) ? 1 : Math.min(1, Math.max(h / want, other));
    out.rows.push({ key: k, label: labelOf(k), unit: unitOf(k), have: round(shown(k, h) * 10) / 10, want: round(shown(k, want) * 10) / 10, cov, weight: wt, must: w.must.has(k), capped: k === 'res_ele' && capped });
    sum += wt; got += wt * cov;
  }
  if (sum > 0) {
    out.share = round(100 * got / sum);
    // The weapon of an attack build is judged by its damage. The guide's weapon lines that are no damage line are listed as missing.
    if (!WEAPON_SLOTS.has(slot) || build.levelKeys) out.grade = round(100 * got / sum);
    out.miss = out.rows.filter((r) => r.cov < 0.75 && (r.must || r.weight / sum >= 0.05)).sort((a, b) => b.weight * (1 - b.cov) - a.weight * (1 - a.cov));
  }
  // Without a trigger or a skill of the guide item it is not as good as that one.
  out.lack = keysLeft(item, w.keys).map((k) => k.text);
  if (out.lack.length && out.grade != null) out.grade = Math.min(out.grade, SETTLED - 1);
  return out;
}

// ---------- base type, cheap fixes, low rolls ----------
const defProps = (build) => eng.defencesOf(build).map((t) => DEF_PROP[t]).filter(Boolean); // the defence types of the build, as the game names them on an item
// 'match' the base has only defence types of the build, 'hybrid' one of them with another type, 'off' none of them.
function baseFit(item, build, slot) {
  slot = asSlot(slot, item);
  if (!ARMOUR_SLOTS.has(slot) || (slot === 'offhand' && !build.levelKeys)) return null;
  const want = defProps(build);
  const has = ['Armour', 'Evasion Rating', 'Energy Shield'].filter((p) => parseInt(item.props[p], 10) > 0);
  if (!want.length || !has.length) return null;
  const fits = has.filter((p) => want.includes(p)).length;
  return !fits ? 'off' : fits < has.length ? 'hybrid' : 'match';
}
const baseText = (item) => ['Armour', 'Evasion Rating', 'Energy Shield'].filter((p) => item.props[p]).map((p) => p.replace(' Rating', '')).join(' and ');
function fixesFor(item, slot) {
  const out = [];
  if (!item || item.corrupted || item.unidentified) return out;
  slot = asSlot(slot, item);
  const weapon = WEAPON_SLOTS.has(slot), armour = ARMOUR_SLOTS.has(slot);
  if ((weapon || armour) && item.quality < 20) out.push('Quality ' + item.quality + '% of 20%: ' + (POLISH[groupOf(item.itemClass)] || (weapon ? 'Blacksmith\'s Whetstone' : 'Armourer\'s Scrap')));
  if (item.sockets > 0 && !item.mods.some((m) => m.rune)) out.push(item.sockets + ' empty rune socket' + (item.sockets > 1 ? 's' : ''));
  if (item.rarity === 'Magic') out.push('Magic item: a Regal Orb makes it rare');
  if (item.rarity === 'Rare' && item.affixes) {
    const most = slot === 'jewel' ? 2 : 3, p = Math.max(0, most - item.affixes.prefix), s = Math.max(0, most - item.affixes.suffix); // a rare jewel has 2 prefixes and 2 suffixes at most
    if (p + s > 0) out.push([p ? p + ' open prefix' + (p > 1 ? 'es' : '') : '', s ? s + ' open suffix' + (s > 1 ? 'es' : '') : ''].filter(Boolean).join(', ') + ': an Exalted Orb adds a modifier');
  }
  return out;
}
// A stat with a weight of 0.3 or under does nothing for the build.
const DEAD_WEIGHT = 0.3;
// Explicit modifiers of tier 4 or lower on a stat the build weights. Tier 1 is the best roll of the slot.
function weakRolls(item, build, slot) {
  const out = [], seen = new Set();
  if (!item || !item.advanced || item.rarity === 'Unique') return out; // the side and the tier of a line come from the advanced copy alone
  slot = asSlot(slot, item);
  for (const m of item.mods) {
    if (!m.side || !(m.tier >= 4) || seen.has(m.group)) continue;
    const st = eng.statsFromLine(m.text, build);
    if (!st.length) continue;
    const f = fold({ [st[0].key]: st[0].value }, 'none', build);
    const key = Object.keys(f)[0] || st[0].key;
    const local = (ARMOUR_SLOTS.has(slot) && LOCAL_DEF.has(st[0].key)) || (WEAPON_SLOTS.has(slot) && WEAPON_LOCAL.has(st[0].key));
    if (!local && !(weightOf(build, key) > DEAD_WEIGHT)) continue;
    seen.add(m.group);
    out.push({ label: labelOf(st[0].key), tier: m.tier, kind: m.kind || '' });
  }
  return out;
}
// Explicit modifiers on stats the build does not weight: a slot a better modifier could fill. asked: the stats of the
// guide's item for the slot (wants). A line on one of them is in use at any weight. weaponClass: the class of the worn weapon.
// facts: the build for swapScore.condShare (contextOf), or null for a build with no damage figure.
function deadMods(item, build, slot, asked, weaponClass, facts) {
  const groups = new Map(); // modifier group -> { worth, known, label }
  if (!item || !item.advanced || item.rarity === 'Unique') return [];
  slot = asSlot(slot, item);
  const ctx = Object.assign({}, facts, { weaponClass, block: 0 }); // the share of a line that grows with the block chance is not counted here
  const own = eng.defencesOf(build).map((t) => ({ armour: 'arm', evasion: 'eva', es: 'es', energy_shield: 'es' })[t]).filter(Boolean), want = own.length ? new RegExp('^(?:' + own.join('|') + ')_') : null;
  for (const m of item.mods) {
    if (!m.side || m.implicit || m.socketed) continue;
    const st = eng.statsFromLine(m.text, build);
    const g = groups.get(m.group) || { worth: 0, known: true, label: '' };
    if (!st.length && isAttackLine(m.text, build)) g.label = g.label || lineOf(m.text);
    else if (!st.length) {
      // A line with a condition that never holds for this weapon: "11% increased Damage while Shapeshifted". It is named with its text.
      const s = itemText.readStats(m.text), never = s.length && s.every((x) => x.cond && !swapScore.condShare(x.cond, x.value, ctx)[1]);
      if (never) g.label = g.label || lineOf(m.text); else g.known = false;
    }
    for (const s of st) {
      if (!build.levelKeys && /^lvl_named:/.test(s.key)) { g.known = false; continue; } // levels of a named skill: the damage figure reads them
      g.label = g.label || (s.key === 'ally_dmg' ? lineOf(m.text) : labelOf(s.key));
      if (WEAPON_SLOTS.has(slot) && WEAPON_LOCAL.has(s.key)) g.worth += 100;
      else if (ARMOUR_SLOTS.has(slot) && LOCAL_DEF.has(s.key)) g.worth += !want || want.test(s.key) || s.key === 'block' ? 100 : 0;
      else {
        const f = fold({ [s.key]: s.value }, 'none', build);
        const key = Object.keys(f)[0];
        g.worth += key && (weightOf(build, key) > DEAD_WEIGHT || (asked && asked[key])) ? 100 : 0;
      }
    }
    groups.set(m.group, g);
  }
  return [...groups.values()].filter((g) => g.known && g.worth < 100).map((g) => g.label);
}
// Damage per second as the trade site shows it: physical damage at 20% quality for an item that can still get it.
const lineOf = (text) => eng.stripRanges(text).trim(); // a modifier line with its rolls and no ranges
function dpsOf(item, build) {
  const d = eng.weaponDps(item, (build && build.dpsWeights) || {});
  if (!d.total) return null;
  const phys = ((d.parts || {}).phys || 0) * (d.aps || 0);
  const at20 = d.total + phys * (ledger.qualityFactor(item) - 1);
  return { total: d.total, at20: round(at20), aps: d.aps || 0, weighted: d.weighted };
}

// ---------- need-aware score of an item in a slot ----------
// ctx: the character without the piece in this slot. { res: {fire..}, attrs: { have, need } } or empty.
// A resistance point that closes a gap to the cap counts 3. A point past the cap counts 0.3.
// An attribute point the gems need counts 3. Other points count half the build weight.
function power(item, build, slot, ctx) {
  const w = build.weights || {};
  slot = asSlot(slot, item);
  const { stats } = itemStats(item, build);
  const weapon = WEAPON_SLOTS.has(slot), armour = ARMOUR_SLOTS.has(slot), figure = (prop) => parseInt(String(item.props[prop] || '').replace(/,/g, ''), 10) || 0;
  let total = 0;
  for (const [k, v] of Object.entries(stats)) {
    if (weapon && WEAPON_LOCAL.has(k)) continue;
    if (armour && LOCAL_DEF.has(k)) continue;
    const el = k.startsWith('res_') ? k.slice(4) : '';
    if (ELE.includes(el) && ctx && ctx.res) {
      const part = Math.min(v, Math.max(0, CAP - ctx.res[el]));
      total += part * 3 + (v - part) * 0.3;
    } else if (ATTR.includes(k) && ctx && ctx.attrs) {
      const part = Math.min(v, Math.max(0, (ctx.attrs.need[k] || 0) - (ctx.attrs.have[k] || 0)));
      total += part * 3 + (v - part) * (w[k] || 0) * 0.5;
    } else if (/^lvl_/.test(k)) {
      if (levelKeysOf(build).includes(k)) total += v * weightOf(build, 'lvl_skill');
    } else total += v * (w[k === 'phys_pct' ? 'phys_pct_global' : k] || 0);
  }
  if (weapon && !build.levelKeys && !build.noAttack) total += ((dpsOf(item, build) || {}).weighted || 0) * 1.5;
  if (armour && slot !== 'offhand') {
    const want = defProps(build);
    for (const [type, prop] of Object.entries({ armour: 'Armour', evasion: 'Evasion Rating', es: 'Energy Shield' })) {
      const v = figure(prop);
      total += v * (want.includes(prop) ? Math.max(w['base_' + type] || 0, BASE_DEF_WEIGHT[type]) : (w['base_' + type] || 0));
    }
  }
  if (slot === 'offhand') total += figure('Block chance') * 4 + figure('Armour') * Math.max(w.base_armour || 0, 0.2);
  // The Energy Shield of a focus and the Evasion of a shield, for a build that uses them.
  if (slot === 'offhand' && (build.levelKeys || eng.defencesOf(build).join() !== 'armour')) {
    for (const type of ['evasion', 'es']) total += figure(DEF_PROP[type]) * Math.max(w['base_' + type] || 0, defProps(build).includes(DEF_PROP[type]) ? BASE_DEF_WEIGHT[type] : 0);
  }
  return total;
}
const { openNeed } = ledger; // the gems with no known level that need more of an attribute than the needs count
const sureAttrs = (needs) => !!(needs && needs.attrs && ['panel', 'typed'].includes(needs.attrFrom) && needs.attrs.known !== false);
// An attribute has to reach the need of the gems and what every worn item asks for. off: the piece that comes off, its own need does not count.
const WORN = new WeakMap();
function wornNeeds(needs) {
  const C = needs && needs.ledger;
  if (!C || !C.equipped) return [];
  if (!WORN.has(C)) WORN.set(C, ledger.wornReqs(C.equipped, C.tree));
  return WORN.get(C);
}
const needOf = (needs, k, off) => Math.max(((needs.attrs || {}).need || {})[k] || 0, ...wornNeeds(needs).filter((q) => q.k === k && q.item !== off).map((q) => q.need));
// What a replacement has to keep: the need, and with a known total also what the gems with no known level can need at that total.
const floorOf = (needs, k, off) => { const need = needOf(needs, k, off), x = sureAttrs(needs) ? openNeed(needs.ledger, k, needs.attrs.have[k]) : null; return x ? Math.max(need, x.need) : need; };
// The character with one worn piece taken off. low: with the lowest attribute totals it can have.
function without(needs, worn, low) {
  if (!needs) return {};
  const { stats } = itemStats(worn);
  const ctx = {};
  if (needs.res) { const r = resOf(stats); ctx.res = {}; for (const e of ELE.concat('chaos')) ctx.res[e] = (needs.res[e] || 0) - r[e]; }
  if (needs.attrs) { const a = attrOf(stats); ctx.attrs = { need: Object.fromEntries(ATTR.map((k) => [k, needOf(needs, k, worn)])), gems: needs.attrs.need || {}, have: {}, guide: needs.needFrom !== 'set' }; for (const k of ATTR) ctx.attrs.have[k] = (low ? leastOf : mostOf)(needs.attrs, k) - a[k]; }
  return ctx;
}

// A copied item against the worn one, by the guide's stat weights. pct: change of the need-aware score. breaks: what the
// swap would cost. lower: the part of breaks that is no limit (a slower weapon, slower boots). total: Life of the
// character before and after the swap (ledger.swap). Without it the note counts the Life lines of the two items.
function compare(item, worn, build, slot, needs, total) {
  const ctx = without(needs, worn);
  const pNew = power(item, build, slot, ctx), pOld = power(worn, build, slot, ctx);
  const a = itemStats(item, build).stats, b = itemStats(worn, build).stats;
  const notes = [], breaks = [], lower = [];
  if (WEAPON_SLOTS.has(asSlot(slot, item)) && !build.noAttack) {
    const dn = dpsOf(item, build), dw = dpsOf(worn, build);
    if (dn && dw) {
      notes.push('Damage per second ' + dn.at20 + ' against ' + dw.at20 + ' worn (' + (dn.at20 >= dw.at20 ? '+' : '') + round((dn.at20 / dw.at20 - 1) * 100) + '%)');
      if (dn.aps < dw.aps - 0.005) lower.push('Slower: ' + dn.aps.toFixed(2) + ' attacks per second against ' + dw.aps.toFixed(2));
    }
  }
  const life = total && total[0] != null && total[1] != null ? round(total[1]) - round(total[0]) : (a.life || 0) - (b.life || 0);
  if (life) notes.push('Life ' + (life > 0 ? '+' : '') + life);
  if (ctx.res) {
    const rn = resOf(a);
    for (const e of ELE) {
      const before = needs.res[e], after = ctx.res[e] + rn[e];
      if (before >= CAP && after < CAP) breaks.push(labelOf('res_' + e) + ' falls to ' + round(after) + '%');
      else if (before < CAP && after > before) notes.push(labelOf('res_' + e) + ' ' + round(before) + '% to ' + round(Math.min(after, CAP)) + '%');
    }
  }
  if (ctx.attrs) {
    const an = attrOf(a);
    for (const k of ATTR) {
      const need = ctx.attrs.gems[k] || 0, before = ctx.attrs.have[k] + attrOf(b)[k], after = ctx.attrs.have[k] + an[k];
      if (need && before >= need && after < need) breaks.push(labelOf(k) + ' falls ' + round(need - after) + (ctx.attrs.guide ? ' under the guide figure' : ' under what the gems need'));
    }
  }
  if (slot === 'boots' && (a.ms || 0) < (b.ms || 0)) lower.push('Movement speed ' + (a.ms || 0) + '% against ' + b.ms + '% worn');
  // The largest differences in the other stats the build uses.
  const fa = fold(a, asSlot(slot, item), build), fb = fold(b, asSlot(slot, worn), build);
  const diff = [];
  for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
    if (k === 'life' || ATTR.includes(k) || (k === 'res_ele' && ctx.res)) continue;
    const d = (fa[k] || 0) - (fb[k] || 0), w = weightOf(build, k);
    if (d && w > DEAD_WEIGHT) diff.push([k, d, Math.abs(d) * w]);
  }
  diff.sort((x, y) => y[2] - x[2]);
  const say = (list) => list.slice(0, 3).map(([k, d]) => (FLAG.has(k) ? labelOf(k) : labelOf(k) + ' ' + round(Math.abs(shown(k, d))) + unitOf(k))).join(', ');
  const more = diff.filter((x) => x[1] > 0), less = diff.filter((x) => x[1] < 0);
  if (more.length) notes.push('More: ' + say(more));
  if (less.length) notes.push('Less: ' + say(less));
  return { pct: pOld > 0 ? round((pNew - pOld) / pOld * 100) : null, pNew, pOld, notes, breaks: breaks.concat(lower), lower };
}

// The character as ledger.js reads it. needsOf() makes it. Needs with no model (no scan and no tree given) get a small one.
function modelOf(build, phase, player) {
  const n = player.needs || {};
  if (n.ledger) return n.ledger;
  const a = n.attrs || null;
  return ledger.model({
    equipped: player.equipped, level: player.level, build, style: styleOf(build), phase, res: n.res || null, resFrom: n.resFrom || null, attrs: a ? a.have : null, attrFrom: n.attrFrom || null, flex: a ? a.flex || 0 : 0,
    ...(a && a.known === false ? { attrLow: a.low, attrHigh: a.high, attrKnown: false } : {}),
    need: a ? ledger.attrNeeds(n.needFrom === 'set' ? { typed: a.need } : { guide: a.need, gems: ledger.gemsFor(build, phase), main: ledger.mainSkill(build, phase), level: player.level }) : undefined,
    apsMin: (build.settings || {}).weaponApsMin
  });
}
// ---------- lines the two figures do not read ----------
// ledger.js and swapScore.js count no line that only names something, and no Rage. These lines count here, as lines they read:
//   Allocates <notable>          the lines of that notable, when the tree has not taken it
//   + levels of the main skill   levels of attack, spell or minion skills
//   Rage                         1% more attack damage for each Rage, 30 at most before "+n to Maximum Rage" (data/gear-goals.json,
//                                sources). The bar is not read, so it counts from empty to full. One source is enough for a full bar.
// The notables of the passive tree by name -> lines. treeTotals fills it. A class can have its own name and lines for a notable: linesOfNotable reads those of the build.
const passives = new Map(), ofClass = new Map(); // ofClass: class -> its own notables
const linesOfNotable = (name, build) => (ofClass.get((build || {}).className) || passives).get(name) || passives.get(name) || null;
const RAGE_MAX = 30;
const givesRage = (name) => (((gemData.supportOf(name) || {}).effect || {}).rage_hit || 0) > 0; // a support that gives Rage on hit: rage_hit in data/supports.json
// "+4 to Level of all Charged Slash Skills" counts like a line for the kind of the main skill.
const kindWord = (name) => { const t = (ledger.TAGS[name] || {}).tags || []; return t.includes('minion') ? 'Minion' : t.includes('spell') ? 'Spell' : 'Attack'; };
const modOf = (text, more) => Object.assign({ text, stats: itemText.readStats(text) }, more);
const withMods = (item, mods, props) => Object.assign({}, item, { mods, raw: null }, props ? { props } : {});
function namedLines(item, C) {
  const taken = (C.tree && C.tree.notables) || [], st = (item.mods || []).flatMap((m) => itemText.readStats(m.text));
  return st.filter((s) => s.key === 'allocates' && !taken.includes(s.name)).flatMap((s) => linesOfNotable(s.name, C.build) || [])
    .concat(st.filter((s) => s.key === 'lvl_named' && s.name === C.main).map((s) => '+' + s.value + ' to Level of all ' + kindWord(s.name) + ' Skills'));
}
const countedAs = new WeakMap(); // item -> { key, item }
function counted(item, C) {
  const lines = item ? namedLines(item, C) : [], key = lines.join('\n'), old = item && countedAs.get(item);
  if (!lines.length) return item;
  if (!old || old.key !== key) countedAs.set(item, { key, item: withMods(item, item.mods.concat(lines.map((t) => modOf(t)))) });
  return countedAs.get(item).item;
}
const countedSet = (C) => Object.fromEntries(Object.entries(C.equipped).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => counted(x, C)) : counted(v, C)]));
// The Rage of a full bar with this set worn. 0 with no source of Rage.
function rageOf(C, set) {
  if ((C.build || {}).noAttack) return 0; // Rage gives attack damage
  const g = ledger.gearSums(set).stats, t = (C.tree && C.tree.stats) || {}, sum = (k) => (g[k] || 0) + (t[k] || 0);
  return sum('rage_hit') > 0 || C.gems.some(([, s]) => (s || []).some(givesRage)) ? RAGE_MAX + sum('rage_max') : 0;
}
// The high end of the damage of a set with one sum of its gear raised.
function highWith(C, set, key, n) {
  const F = ledger.figures(C, set, ledger.gearSums(C.equipped)), stats = Object.assign({}, F.gear.stats);
  if (key) for (const k of key === 'extra_dmg' ? [key, 'extra_all_fire'] : [key]) stats[k] = (stats[k] || 0) + n; // extra damage: the sum of all lines, and the key with its type
  const d = swapScore.damageOf(C, Object.assign({}, F, { gear: Object.assign({}, F.gear, { stats }) }), set);
  return d ? d.hi : 0;
}
// The points of "damage gained as extra" that give pct percent more damage. null with no damage figure.
function asExtra(C, set, pct) {
  const now = highWith(C, set), one = now ? highWith(C, set, 'extra_dmg', 100) / now - 1 : 0;
  return one > 0 ? pct / one : null;
}
// The scorer counts damage gained as extra like damage of an element. n points of extra chaos damage have the increases of chaos damage and
// no "more elemental damage": the points of the scorer that are worth the same.
// A build whose figure reads the type of extra damage needs no such step.
function chaosAsExtra(C, set, n) {
  if (swapScore.planOf(C).rule.options.lineTypes) return n;
  const w = ledger.listOf(set.weapon)[0], g = ledger.gearSums(set).stats, now = highWith(C, set), raw = w ? Object.entries(swapScore.printed(w)).reduce((s, [k, v]) => s + v + (g['flat_' + k] || 0), 0) : 0;
  const all = highWith(C, set, 'extra_dmg', 100) - now, apart = highWith(C, set, 'flat_chaos', 1) - highWith(C, set, 'flat_fire', 1);
  return now && all > 0 ? n * (1 + apart * raw / all) : n;
}
// The model and the piece for swapScore.score(). rage: [full bar now, with the piece] when it changes.
function scored(C, slot, item, idx) {
  const K = Object.assign({}, C, { equipped: countedSet(C) }), next = counted(item, C), after = ledger.withPiece(K.equipped, slot, next, idx), a = rageOf(K, K.equipped), b = rageOf(K, after);
  if (a === b) return { C: K, item: next };
  const full = (x, set, n) => { const v = x && n ? asExtra(K, set, n) : null; return v ? withMods(x, x.mods.concat(modOf('Gain ' + v.toFixed(2) + '% of Damage as Extra Fire Damage while you have Rage'))) : x; };
  const old = ledger.listOf(K.equipped[slot])[slot === 'ring' || slot === 'jewel' ? idx || 0 : 0], old2 = full(old, K.equipped, a);
  return { C: old2 === old ? K : Object.assign({}, K, { equipped: ledger.withPiece(K.equipped, slot, old2, idx) }), item: full(next, after, b), rage: [a, b] };
}

// ---------- the goals of one build ----------
// data/gear-goals.json. null for a build with no written goals: goalList gives the ones of its profile then. A build fits with its ascendancy and its guide address,
// or with its main skill for goals with no address. A main skill the user has picked has to be the one of the goals.
const skillOf = (build) => (build.settings || {}).mainSkill || (build.profile || {}).skill || '';
const goalsOf = (build) => (!build ? null : GOALS.builds.find((g) => build.ascendancy === g.ascendancy && (g.guide ? String(build.url || '').includes(g.guide) : skillOf(build) === g.skill) && (!g.skill || [undefined, null, '', g.skill].includes((build.settings || {}).mainSkill))) || null);
const isKept = (goal, slot, name) => !!(goal && goal.keep && goal.keep[slot] && goal.keep[slot] === name);
// The stats of the guide's item, and Chaos damage for a build whose goals socket a rune with extra Chaos damage.
const usedStats = (build, asked) => (((goalsOf(build) || {}).sockets || []).some((s) => s.put.some((p) => /as Extra Chaos Damage$/.test(p.line))) ? Object.assign({ chaos_pct: 1 }, asked) : asked);
// The properties of a piece that its own percent lines raise.
const RAISED = [['Physical Damage', 'phys_pct'], ['Armour', 'arm_pct'], ['Evasion Rating', 'eva_pct'], ['Energy Shield', 'es_pct'], ['Block chance', 'block']];
// The piece with other runes: the line `drop` out, the lines `put` in.
function resocket(item, drop, put) {
  const mods = item.mods.filter((m) => m !== drop).concat(put.map((t) => modOf(t, { rune: true }))), props = Object.assign({}, item.props);
  const sum = (list, key) => list.flatMap((m) => itemText.readStats(m.text)).reduce((n, s) => n + (s.key === key && !s.cond ? s.value : 0), 0);
  for (const [name, key] of RAISED) {
    const a = sum(item.mods, key), b = sum(mods, key);
    if (props[name] && a !== b) props[name] = String(props[name]).replace(/\d[\d,]*/g, (n) => String(round(+n.replace(/,/g, '') * (100 + b) / (100 + a))));
  }
  return withMods(item, mods, props);
}
// What a changed set does: { damage: [low, high], survival } in percent, or null, block: [now, then], res: the four values then or null.
function effectOf(C, next) {
  const now = ledger.gearSums(C.equipped), A = ledger.figures(C, C.equipped, now), B = ledger.figures(C, next, now), one = (v) => Math.round(v * 10) / 10 || 0;
  const da = swapScore.damageOf(C, A, C.equipped), db = swapScore.damageOf(C, B, next), sa = swapScore.survivalOf(C, A), sb = swapScore.survivalOf(C, B);
  // A figure can have no low end: the change of its high end counts for both then.
  const at = (k) => (da[k] > 0 ? db[k] / da[k] : da.hi > 0 ? db.hi / da.hi : null), both = da && db && at('hi') !== null ? [at('lo'), at('hi')] : null;
  return { damage: both ? both.map((v) => (v - 1) * 100).sort((x, y) => x - y).map(one) : null, survival: sa && sb ? one((sb.pool / sa.pool - 1) * 100) : null, block: [round(swapScore.blockOf(C, A)), round(swapScore.blockOf(C, B))], res: B.res };
}
const signed = (v) => (v > 0 ? '+' : '') + v + '%';
const RES4 = ELE.concat('chaos');
const resText = (res) => RES4.map((e) => e[0].toUpperCase() + e.slice(1) + ' ' + round(res[e]) + '%').join(', ');
function figureText(e, goal) {
  const out = [];
  if (goal.block && e.block[0]) out.push('block ' + e.block[0] + '% to ' + e.block[1] + '%');
  if (e.damage && (e.damage[0] || e.damage[1])) out.push('damage ' + signed(e.damage[0]) + (e.damage[0] === e.damage[1] ? '' : ' to ' + signed(e.damage[1])));
  if (e.survival) out.push('survival ' + signed(e.survival));
  const t = out.join(', ');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) + ' (estimate).' : '';
}
// The figures of a change in a few words, for the list of steps: "block 38% to 44%, damage up to +5.5%". An estimate.
function shortFigures(e, goal) {
  const d = e.damage && (e.damage[0] || e.damage[1]) ? 'damage ' + (e.damage[0] === e.damage[1] ? signed(e.damage[1]) : 'up to ' + signed(e.damage[1])) : '';
  return [goal.block && e.block[0] ? 'block ' + e.block[0] + '% to ' + e.block[1] + '%' : '', d].filter(Boolean).join(', ');
}
// The open steps of the goals for the worn set: { slot: [text] }. A step whose lines are on the piece is done.
function goalSteps(build, equipped, needs) {
  const out = {};
  for (const p of goalParts(build, equipped, needs)) (out[p.slot] = out[p.slot] || []).push([p.text, p.old, p.effect, p.leech, p.fall, p.when].filter(Boolean).join(' ').replace(/\.$/, '')); // the page puts the full stop between two texts
  return out;
}
// The same as data: [{ slot, kind: 'socket' | 'instil' | 'read', text, old, effect, leech, fall, when, gain, first, wait, gives }]. effect: the figures of the
// change, for this set. fall: a resistance that falls. old: what an instil takes away. when: what the figures leave out.
// gain: the figures in a few words. first: another step has to come before it. wait: the change puts a resistance under its goal and no other step
// repairs it, so it is no next step. gives: { cold: 11 } the part of a missing resistance that the change gives.
// A step the user has skipped is left out (needs.off, the ticks of the page).
function goalParts(build, equipped, needs) {
  const goal = goalsOf(build), out = [], C = needs && needs.ledger;
  if (!goal) return out;
  const put = (slot, kind, text, more) => out.push(Object.assign({ slot, kind, text }, more));
  const wornIn = (slot) => listOf((equipped || {})[slot])[0] || null, named = (it, name) => !name || eng.uniqueName(it.name).toLowerCase() === name.toLowerCase();
  const K = C ? Object.assign({}, C, { equipped: countedSet(C) }) : null, changed = {}; // the pieces a step before this one changed
  const has = (it, line) => it.mods.some((m) => m.rune && m.text === line);
  const stepOf = (s) => { const it = wornIn(s.slot); if (!it || !named(it, s.item) || s.put.every((p) => has(it, p.line))) return null; const drop = it.mods.find((m) => m.rune && new RegExp(s.over).test(m.text)); return drop ? { it, drop } : null; };
  const off = (kind, slot) => { const s = (goal.steps || []).find((y) => y.kind === kind && y.slot === slot); return !!s && !!((needs && needs.off) || {})['step:' + s.key]; };
  const under = (res, than) => (res && needs.res ? RES4.filter((k) => res[k] < goal.res[k] && res[k] < (than || needs.res)[k]) : []); // under the goal and lower than before the change
  for (const s of goal.sockets || []) {
    const x = stepOf(s);
    if (!x || off('socket', s.slot)) continue;
    if (s.before) { // a rune with a resistance that a later step takes away. It also repairs one that is short already
      const last = goal.sockets.find((y) => y.slot === s.before), y = last && !off('socket', last.slot) ? stepOf(last) : null, lines = s.put.map((p) => p.line), el = (lines.join(' ').match(/to (Fire|Cold|Lightning|Chaos) Resistance/) || [])[1];
      const with1 = resocket(x.it, x.drop, lines), key = String(el || '').toLowerCase(), now = K && needs.res ? needs.res[key] : null, short = now !== null && now < goal.res[key];
      const set = K ? Object.assign({}, K.equipped, { [s.slot]: with1 }) : null, both = y && K ? effectOf(K, Object.assign({}, set, { [last.slot]: resocket(counted(y.it, C), y.drop, last.put.map((p) => p.line)) })).res : null, only = set ? effectOf(K, set).res : null, serves = !!y && !under(both, only).length;
      if (!serves && !short) continue;
      changed[s.slot] = with1;
      const then = !serves ? only[key] : both ? both[key] : null, to = then === null ? '' : round(Math.min(then, goal.res[key])) + '%', effect = !to ? '' : serves ? labelOf('res_' + key) + (short ? ' ' : ' stays at ') + to + ' after ' + last.put[0].name : labelOf('res_' + key) + ' ' + round(now) + '% to ' + to;
      put(s.slot, 'socket', serves ? s.text : s.alone || s.text, { effect: effect ? effect + '.' : '', gain: effect.charAt(0).toLowerCase() + effect.slice(1), ...(serves ? null : { gives: { [key]: Math.min(then, goal.res[key]) - now } }) });
      continue;
    }
    if (!K) { put(s.slot, 'socket', s.text); continue; }
    const piece = ledger.listOf(K.equipped[s.slot])[0], swapIn = (set, lines) => Object.assign({}, set, { [s.slot]: resocket(counted(x.it, C), x.drop, lines) });
    const base = s.slot === 'offhand' && Object.keys(changed).length ? Object.assign({}, K.equipped, changed) : K.equipped, plain = swapIn(base, []), lines = s.put.map((p) => {
      const m = p.line.match(/^Gain (\d+)% of Damage as Extra Chaos Damage$/);
      return m ? 'Gain ' + chaosAsExtra(K, plain, +m[1]).toFixed(2) + '% of Damage as Extra Chaos Damage' : p.line;
    });
    const e = effectOf(K, swapIn(base, lines)), alone = Object.keys(changed).length && s.slot === 'offhand' ? effectOf(K, swapIn(K.equipped, lines)) : e;
    const first = goal.sockets.find((y) => y.before === s.slot);
    const phys = (it) => parseInt(String((it.props || {})['Physical Damage'] || '').replace(/,/g, ''), 10) || 0, a = phys(piece), b = phys(ledger.listOf(plain[s.slot])[0]);
    const leech = s.slot === 'weapon' && b < a && x.it.mods.some((m) => /^Leeches \d+% of Physical Damage as Mana$/.test(m.text)) ? 'Mana leech ' + round((b / a - 1) * 100) + '%.' : '';
    const fall = under(alone.res), wait = under(e.res, base === K.equipped ? null : effectOf(K, base).res).length > 0, rune = fall.length && !wait && first && changed[first.slot] ? first : null;
    put(s.slot, 'socket', s.text, {
      effect: figureText(e, s), leech, wait, first: !!rune, gain: [shortFigures(e, s), leech.charAt(0).toLowerCase() + leech.slice(1, -1)].filter(Boolean).join(', '),
      fall: !fall.length ? '' : fall.map((k) => labelOf('res_' + k).replace(' resistance', '') + ' falls to ' + round(alone.res[k]) + '%').join(', ') + (rune ? ': ' + rune.slot + ' rune first.' : ': wait until other gear gives it.')
    });
  }
  const n = goal.instil, it = n && wornIn(n.slot);
  if (it && !off('instil', n.slot) && !((C && C.tree && C.tree.notables) || []).includes(n.name)) {
    const old = it.mods.find((m) => /^Allocates /.test(m.text));
    if (!old || old.text !== 'Allocates ' + n.name) {
      const next = withMods(it, it.mods.filter((m) => m !== old).concat(modOf('Allocates ' + n.name))), e = K && linesOfNotable(n.name, build) ? effectOf(K, Object.assign({}, K.equipped, { [n.slot]: counted(next, C) })) : null;
      put(n.slot, 'instil', n.text, { old: old ? 'It replaces ' + old.text.replace(/^Allocates /, '') + '.' : '', effect: e ? figureText(e, {}) : '', when: n.when, gain: e && shortFigures(e, {}) ? shortFigures(e, {}) + ' on Rare and Unique enemies' : '' });
    }
  }
  for (const r of goal.read || []) { const x = wornIn(r.slot); if (x && named(x, r.item)) put(r.slot, 'read', r.text); }
  return out;
}
// The price of a list of names in the table of stack prices (src/currencyPrices.js: { at, asOf, items: { name: { value } } }, in Exalted Orbs): '38 Ex' or
// '1.2 Divine'. '' when one name is not in the table.
function priceOf(names, table) {
  const items = (table && table.items) || {}, all = (names || []).map((n) => +(items[n] || {}).value), ex = all.reduce((a, b) => a + b, 0), div = +(items['Divine Orb'] || {}).value;
  if (!all.length || all.some((v) => !(v > 0))) return '';
  return div > 0 && ex >= div ? (ex / div).toFixed(1) + ' Divine' : (ex < 10 ? String(+ex.toFixed(1)) : round(ex)) + ' Ex';
}
// The steps of the goals in the order of the file, for the list of next steps (src/buildSteps.js). [] for a build with no goals.
// table: the stack prices, or null. A step the worn items show as done is left out.
// Result: [{ key, tag, text, buy, cost, short, gain, needs, info, note, options, day, sub, slot, tick, gem, level, serves, blocked }]
//   buy     the names to buy. cost: the price of all of them, and what one more item costs. short: the price alone. Month and day stand with a price
//           from this age on (OLD_PRICE). day: the day of the table
//   gain    what the step does, an estimate. needs: what has to be true for it. info: what else to know. note: the three in one line
//   options the jewels to buy for the step, most damage for each Divine first: [{ id, buy, asks, limit, gain }]. The first one is the buy of the step
//   blocked true: an attribute total is under what the step needs. It comes after the steps that can be done
//   sub     the page with the details. tick: the label of the button that takes the step off the list, '' for a step the worn items show
//   skill   the skill gem the step is about. puts: { name, instead } the support gem it puts in and the one that leaves, null for another step
//   gem, level   the step is done when this gem is known to have this level. serves: the key of the step this one is for
//   text '' for 'passive' and 'atlas': the place of the next point of the tree plans. gold: { character level: gold for one refund }
const OLD_PRICE = 2 * 86400e3;
const NO_PRICE = 'price not measured', NOTE_MAX = 105; // a longer note keeps the attribute of its needs and leaves out the rest
// The jewels of a step, most damage for each Divine first. worth: percent of damage for one Divine, the middle of both ranges.
// A buy with no measured ask comes last.
const middle = (l) => (l[0] + l[1]) / 2, worth = (o) => (o.ask ? middle(o.damage) / middle(o.ask) : 0);
const ranked = (s) => (s.options || []).slice().sort((x, y) => worth(y) - worth(x));
const spanOf = (l) => { const [a, b] = l.map((v) => signed(round(v))); return a === b ? a : a + ' to ' + b; };
const jewelGain = (o) => 'damage ' + spanOf(o.damage) + ' against an empty socket, ' + spanOf(o.rare) + ' against a good rare jewel' + (o.also ? '. ' + o.also : '');
const askText = (o) => (o.asks ? o.asks + ', ' + o.count + ' listings' : NO_PRICE);
// The steps of a build in their order. The jewel steps stand among themselves in the order of damage for each Divine.
function orderedSteps(goal) {
  const list = (goal && goal.steps) || [], jewels = list.filter((s) => s.kind === 'jewel').sort((x, y) => worth(ranked(y)[0]) - worth(ranked(x)[0]));
  return list.map((s) => (s.kind === 'jewel' ? jewels.shift() : s));
}
// The trade search of a jewel step: { url, text, body }, null for a step without one. o: { league, build, key, id: the option, '' for the first one, table }.
// The highest price is the limit in Exalted Orbs. The trade site has a rate of its own: OVER leaves room for it.
const OVER = 1.02;
function stepSearch(o) {
  if (!goalsOf(o.build) || /^piece:/.test(o.key || '')) return pieceSearch(o);
  const goal = goalsOf(o.build), s = goal && (goal.steps || []).find((x) => x.key === o.key), x = s && ranked(s).find((y) => !o.id || y.id === o.id);
  if (!x) return null;
  const body = JSON.parse(JSON.stringify(x.trade)), div = +(((o.table || {}).items || {})['Divine Orb'] || {}).value || goal.divine;
  body.query.filters = { trade_filters: { filters: { price: { max: Math.ceil(x.limit * div * OVER) } } } };
  if (s.rare) body.query.filters.type_filters = { filters: { category: { option: 'jewel' }, rarity: { option: 'rare' } } };
  return { url: tradeLink.urlFor(o.league, body), text: s.name + ', ' + x.buy + ', ' + x.limit + ' Divine or less', body };
}
// What a support gem of the goals does to an attribute need: { text: 'Strength 101', short: 'Strength 86 of 101', lack }. null when the lowest total covers it.
// The need of the skill at its known or highest level, 5 for each of its supports with the attribute, and 5 for the new one. An estimate: the supports in game are not read.
function needWith(build, adds, levels, charLevel) {
  const k = adds.attr, ph = (build.phases || [])[build.phases.length - 1] || {}, n5 = ledger.GEMS.supportNeed, level = (levels || {})[adds.gem] || ledger.maxGemLevel(charLevel || 100), of = (list) => (list || []).filter((s) => ledger.GEMS.supports[s] === k).length;
  return { level, need: Math.max(ledger.gemNeed(ledger.shareOf(adds.gem, k), level) + n5 * of(((ph.gems || []).find((g) => g[0] === adds.gem) || [])[1]), n5 * of((ph.gems || []).flatMap((g) => g[1] || []))) + n5 };
}
function supportNeed(build, needs, adds) {
  const A = needs && needs.attrs, k = adds.attr, C = needs && needs.ledger, { need } = needWith(build, adds, C && C.gemLevels, C && C.level);
  const known = !!A && A.known !== false && !!A.have, have = known ? A.have[k] : null, low = known ? have : A && A.low ? A.low[k] : null, name = labelOf(k);
  return low !== null && low >= need ? null : { text: name + ' ' + need, short: known ? name + ' ' + round(have) + ' of ' + need : name + ' ' + need, lack: known };
}
// phase: the stage the goals are for. Without it the stage of the character (needs.ledger) counts. The written goals are for the last stage.
// other: the saved items of the other weapon set, as in check().
function goalList(build, equipped, needs, table, now, phase, other) {
  if (!goalsOf(build) || !atEnd(build, phase)) return pieceGoals(build, equipped, needs, phase, other);
  const goal = goalsOf(build), parts = goalParts(build, equipped, needs), ticks = (needs && needs.off) || {}, all = Object.keys(ticks).length ? goalParts(build, equipped, Object.assign({}, needs, { off: {} })) : parts, jw = listOf((equipped || {}).jewel), jewels = openJewels(goal, jw, needs), out = [];
  const up = (t) => t.charAt(0).toUpperCase() + t.slice(1), day = table && table.at ? new Date(table.at).toLocaleDateString('sv') : (table && table.asOf) || '', join = (l, by) => l.filter(Boolean).join(by);
  for (const s of orderedSteps(goal)) {
    const part = s.kind === 'socket' || s.kind === 'instil' ? (ticks['step:' + s.key] ? all : parts).find((p) => p.kind === s.kind && p.slot === s.slot) : null; // a ticked step stays: the checklist takes it back
    if ((s.kind === 'socket' || s.kind === 'instil') && !part) continue;
    if (part && part.wait) continue; // the change would put a resistance under its goal
    if (s.kind === 'jewel' && !jewels.includes(s)) continue;
    const base = { key: s.key, tag: s.tag || '', text: named2(String(s.text || ''), goal, s, jw, needs).replace('{item}', () => (listOf((equipped || {})[s.slot])[0] || {}).name || ''), sub: s.sub || 'gear', slot: s.slot || '', tick: s.tick || '', skill: s.adds ? s.adds.gem : s.gem || '', puts: s.adds ? { name: s.adds.name, instead: s.adds.instead || '' } : null, gem: s.gem || '', level: s.level || 0, serves: part && part.gives ? '' : s.serves || '' };
    if (s.kind === 'plan') { out.push(Object.assign(base, { buy: '', cost: '', short: '', gain: '', needs: '', info: '', note: '', day: '', blocked: false }, s.key === 'passive' && GOALS.gold ? { gold: GOALS.gold } : null)); continue; }
    const jewel = ranked(s)[0], own = priceOf(s.buy, table), old = own && (now || Date.now()) - new Date(table.at || table.asOf).getTime() > OLD_PRICE ? ' (' + day.slice(5) + ')' : '', at = s.adds ? supportNeed(build, needs, s.adds) : null;
    const rare = s.rare ? rareGain(goal, s, jw, needs) : null;
    const short = rare ? NO_PRICE : jewel ? 'asks ' + [...new Set(jewel.ask)].join(' to ') + ' Divine' : own ? own + old : NO_PRICE, more = s.before ? s.more.replace('{before}', () => priceOf(s.before, table) || s.before.join(', ') + ', ' + NO_PRICE + ',') : '';
    const gain = rare ? 'damage ' + spanOf(rare.damage) + ' against ' + rare.name : jewel ? jewelGain(jewel) : part ? part.gain : s.gain || '', said = rare ? 'damage ' + spanOf(rare.damage) : jewel ? 'damage ' + spanOf(jewel.damage) : gain, need = join([(part && (part.gives || (s.slot === 'offhand' && !part.first)) ? s.alone : s.needs) || '', at && at.short], ', ');
    const line = (n) => join([up(short), said && up(said) + (s.sure || part && part.gives ? '' : ' (estimate)'), up(n)], '. ');
    out.push(Object.assign(base, {
      buy: jewel ? s.name + ', ' + jewel.buy : (s.buy || []).join(', '), short, gain, needs: need, info: join([part && part.old && part.old.replace(/\.$/, ''), s.info, rare && rare.kill.length ? rare.name + ' gives ' + rare.kill.join(' and ') + ' on kill. Put it back if your Mana runs out' : ''], '. '), day: own ? day : '', blocked: !!(at && at.lack),
      cost: rare ? NO_PRICE + ', limit ' + jewel.limit + ' Divine' : jewel ? 'limit ' + jewel.limit + ' Divine. Asks on ' + s.asked + ': ' + askText(jewel) : join([own ? own + (s.unit ? ' ' + s.unit : '') + old : NO_PRICE, more], ', '),
      note: at && line(need).length > NOTE_MAX ? line(at.short) : line(need),
      ...(jewel ? { options: ranked(s).map((o) => ({ id: o.id, buy: o.buy, asks: askText(o), limit: o.limit, gain: (rare ? 'damage ' + spanOf(rare.damage) : 'damage ' + spanOf(o.damage)) + (o.also ? ', ' + o.also : '') })), asked: s.asked } : {})
    }));
  }
  return out;
}
// ---------- goals from the items of a stage and from the profile of a build ----------
// A build with no written goals: one goal for each place of the stage. The item of the guide counts: a unique by its name, a rare item with its own lines.
// Only a slot the guide leaves empty takes the lines the profile knows, and that goal says "build data". The goal names the lines of one piece with the lowest
// roll worth a buy. Its gain is the damage and survival of two samples against the worn piece: every line at its lowest roll, and at its best roll. The order
// is the middle of both. A worn piece with the lines, or one the best sample does not beat, is no goal. A slot with no saved piece has no gain and comes last.
// key: piece:<place>. The plan steps for the next passive and the next atlas node stand first and last. The atlas step is there at the last stage and from ENDGAME on.
const PIECE_SLOTS = SLOT_ORDER, ENDGAME = 65, LINES = 5; // LINES: the most lines a goal names
const TEXT_MAX = 220 - FROM_DATA.length;
const isFirst = (build, phase) => { const all = build.phases || []; return phase === (all.find((p) => !p.older) || all[0]); }; // older: an older version of a stage
// The pieces of a stage: [{ place, label, slot, piece, same }]. slot: the slot of the worn gear and of the figures. level: the one of the character.
function piecesOf(build, phase, level) {
  const gear = !!build.profile, list = stageGear.placesOf(build, phase, gear) || [], lv = list.length ? stageGear.levelAt(phase, level, isFirst(build, phase)) : level || 100;
  const own = list.map((at) => ({ place: at.place, label: at.label, slot: at.slot, idx: at.idx, same: at.same, piece: useful(stageGear.pieceFor(build, at, lv), build, phase) }));
  const data = !build.profile ? [] : stageGear.openSlots(build, phase, PIECE_SLOTS, gear).map((slot) => ({ place: slot, label: eng.SLOT_LABEL[slot] || slot, slot, idx: 0, same: '', piece: pieceOf(build, slot, lv) })).filter((x) => x.piece && (x.piece.pick.length || x.piece.uniques.length) && x.piece.cls); // cls '': the build has no such place
  const at = (x) => { const i = PIECE_SLOTS.indexOf(x.slot); return i < 0 ? PIECE_SLOTS.length : i; };
  return own.concat(data).map((x, i) => [x, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map((x) => x[0]);
}
// The worn items with the ones of the other weapon set in the places weapon4 and offhand3. For wornFor only: they do not count in the figures of the main set.
const withOther = (equipped, other) => (!other ? equipped : Object.assign({}, equipped, listOf((equipped || {}).weapon3).length || !other.weapon ? null : { weapon3: other.weapon }, other.second ? { weapon4: other.second } : null, other.offhand ? { offhand3: other.offhand } : null, other.weaponB ? { weapon3b: other.weaponB } : null, other.secondB ? { weapon4b: other.secondB } : null, other.offhandB ? { offhand3b: other.offhandB } : null));
// The worn items a piece is compared with: Map piece row -> [{ x, idx }]. A ring or jewel that is the item of one place is not compared with another place.
function wornFor(rows, equipped, build) {
  const out = new Map(), eq = equipped || {};
  for (const slot of new Set(rows.map((r) => r.slot))) {
    const here = rows.filter((r) => r.slot === slot), worn = listOf(eq[slot]).map((x, idx) => ({ x, idx }));
    if (/^(?:weapon|offhand|weapon3)$/.test(slot)) {
      for (const r of here) { const arm = stageGear.isArmClass(r.piece.cls), own = listOf(eq[r.place]).map((x) => ({ x, idx: 0 })); out.set(r, r.piece.from !== 'guide' || r.place === 'weapon3' ? worn.filter((w) => r.piece.from !== 'guide' || isArm(w.x) === arm).slice(0, 1) : own.length || r.place === 'weapon3' ? own : worn.filter((w) => isArm(w.x) === arm).slice(arm ? 1 : 0, arm ? 2 : 1)); }
      continue;
    }
    if (here.length < 2 && !(here[0].piece.from === 'guide' && slot === 'jewel')) { out.set(here[0], worn); continue; }
    const free = worn.slice(), take = (r, fit) => { const i = free.findIndex((w) => fit(w.x, r.piece)); if (i >= 0) out.set(r, (out.get(r) || []).concat(free.splice(i, 1))); return i >= 0; };
    // An item with every line of a place goes first: two jewels of the guide can differ in one line.
    for (const fit of [allLines, hasLines]) for (const r of here.slice().sort((a, b) => (b.piece.uniques.length ? 1 : 0) - (a.piece.uniques.length ? 1 : 0))) for (let n = (r.piece.n || 1) - (out.get(r) || []).length; n > 0 && take(r, fit); n--);
    const open = here.filter((r) => (out.get(r) || []).length < (r.piece.n || 1));
    // The rest: a ring for each place in turn. A jewel fits every socket, so each open place is compared with all of them. owned: the items of the place that are worn.
    for (const r of open) { r.owned = (out.get(r) || []).length; out.set(r, slot === 'jewel' ? free : free.splice(0, 1)); }
  }
  return out;
}
const list3 = (list, word) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' ' + word + ' ' + list[list.length - 1]);
// "+31% to Fire, Cold or Lightning Resistance" from the texts of a choice.
function orText(texts) {
  const w = texts.map((t) => t.split(' ')), least = Math.min(...w.map((x) => x.length));
  let a = 0, b = 0;
  if (texts.length < 2) return texts.join('');
  while (a < least - 1 && w.every((x) => x[a] === w[0][a])) a++;
  while (b < least - 1 - a && w.every((x) => x[x.length - 1 - b] === w[0][w[0].length - 1 - b])) b++;
  return a + b < 2 || w.some((x) => x.slice(a, x.length - b).includes('and')) ? list3(texts, 'or') : [w[0].slice(0, a).join(' '), list3(w.map((x) => x.slice(a, x.length - b).join(' ')), 'or'), w[0].slice(w[0].length - b).join(' ')].filter(Boolean).join(' ');
}
const rollText = (v) => String(v >= 10 ? round(v) : Math.round(v * 100) / 100);
const partText = (x) => (!/#/.test(x.text) ? x.text : x.low == null ? bare(x.text) : /# to #/.test(x.text) ? x.text.replace('# to #', rollText(x.low)) + ' on average' : x.text.replace(/#/g, rollText(x.low)));
const lineText = (l) => (l.all ? list3(l.parts.map(partText), 'and') : orText(l.parts.map(partText)));
// The part of a choice the character is shortest of comes first: the element furthest under its cap, the attribute furthest under its need. ctx: without().
function byLack(parts, ctx) {
  const lack = (x) => { const e = /^res_/.test(x.key) ? x.key.slice(4) : ''; return e && ctx.res ? CAP - (ctx.res[e] || 0) : ATTR.includes(x.key) && ctx.attrs ? (ctx.attrs.need[x.key] || 0) - (ctx.attrs.have[x.key] || 0) : 0; };
  return parts.slice().sort((x, y) => lack(y) - lack(x));
}
// A rare piece with the lines of the profile. which: 'low' every line at its lowest roll worth a buy, 'high' at its best roll. A line with no known roll is left out.
function samplePiece(piece, which, ctx, worn) {
  const lines = [], seen = {}, b = piece.base.props;
  for (const l of piece.pick) {
    const n = (seen[l.text] = (seen[l.text] || 0) + 1);
    for (const x of l.all ? l.parts : [byLack(l.parts, ctx)[Math.min(n, l.parts.length) - 1]]) {
      const v = x[which], t = !/#/.test(x.text) ? x.text : v == null ? '' : x.text.replace(/#/g, rollText(v));
      if (t) lines.push(t);
    }
  }
  const all = piece.base.implicits.map((t) => t.replace(/\(([\d.]+)-([\d.]+)\)/g, (m, x, y) => String(which === 'low' ? x : y))).concat(lines), st = lines.flatMap((t) => eng.statsFromLine(t)), sum = (k) => st.reduce((n, s) => n + (s.key === k ? s.value : 0), 0), props = {}, up = (k) => 1.2 * (1 + sum(k) / 100);
  if (b.pd) {
    const flat = (t) => all.reduce((n, x) => { const m = x.match(new RegExp('^Adds ([\\d.]+) to ([\\d.]+) ' + t + ' Damage$')); return m ? [n[0] + +m[1], n[1] + +m[2]] : n; }, [0, 0]), p = flat('Physical'), crit = all.reduce((n, x) => n + +((/^\+([\d.]+)% to Critical Hit Chance$/.exec(x) || [])[1] || 0), 0);
    props['Physical Damage'] = [0, 1].map((i) => round((b.pd[i] + p[i]) * up('phys_pct'))).join('-');
    for (const t of ['Fire', 'Cold', 'Lightning', 'Chaos']) { const f = flat(t); if (f[1]) props[t + ' Damage'] = f.map(round).join('-'); }
    props['Critical Hit Chance'] = ((b.cr + crit) * (1 + sum('crit_chance') / 100)).toFixed(2) + '%';
    props['Attacks per Second'] = (1000 / b.at * (1 + sum('attack_speed') / 100)).toFixed(2);
    if (worn && worn.props['Reload Time']) props['Reload Time'] = worn.props['Reload Time'];
  }
  for (const [k, name, key] of [['a', 'Armour', 'arm'], ['e', 'Evasion Rating', 'eva'], ['es', 'Energy Shield', 'es']]) { const v = (b[k] || 0) + (b.a || b.e || b.es ? sum(key + '_flat') : 0); if (v) props[name] = String(round(v * up(key + '_pct'))); }
  if (b.b) props['Block chance'] = round(b.b * (1 + sum('block') / 100)) + '%';
  return { name: 'Rare ' + piece.cls, rarity: 'Rare', itemClass: piece.cls, base: piece.base.name, props, quality: 20, req: {}, mods: all.map((t) => modOf(t)), raw: null };
}
// true: the item has every line the profile asks for first and half of the others, at the lowest roll or more.
// A skill of its base, the passive of a unique and the base of a unique with several count first: keys of the piece. all true: it has every line.
const allLines = (item, piece) => hasLines(item, piece, true);
function hasLines(item, piece, all) {
  if (item && (piece.keys || []).some((k) => !(k.line && piece.pick.length) && !stageGear.hasKey(item, k))) return false;
  if (item && !piece.pick.length && !piece.uniques.length) return baseIs(item, piece); // a base of the guide with no lines
  if (!item || !piece.pick.length) return !!item && piece.uniques.some((u) => eng.uniqueName(u).toLowerCase() === eng.uniqueName(item.name).toLowerCase());
  const have = {}, add = (o, t) => { for (const s of eng.lineStats(t)) o[s.id] = (o[s.id] || 0) + s.value; return o; };
  for (const m of item.mods || []) add(have, m.text);
  // A line of the guide with no stat the app reads: the item has the same text.
  const same = (x) => piece.from === 'guide' && (item.mods || []).some((m) => stageGear.loose(stageGear.plainLine(m.text)) === stageGear.loose(x.text));
  const part = (x) => { const want = Object.entries(add({}, lineAt(x, x.low == null ? 1 : x.low))); return want.length > 0 ? want.every(([k, v]) => (have[k] || 0) >= v * 0.995) : same(x); };
  const ok = (l) => (l.key ? stageGear.hasKey(item, { line: l.guide }) : l.all ? l.parts.every(part) : l.parts.some(part)), rest = piece.pick.filter((l) => !l.must);
  return piece.pick.every((l) => !l.must || ok(l)) && rest.filter(ok).length >= (all ? rest.length : Math.ceil(rest.length / 2));
}
const baseIs = (item, piece) => String(item.base || item.name || '').toLowerCase().endsWith(String((piece.base || {}).guide || '?').toLowerCase());
// The lines of a guide item in the order of a goal. gains: percent damage and survival for each line, null when they are not known: the weights of the build
// order the lines then. Lines with a gain come first, the highest one before the others, then Life, resistances, Spirit, attributes and Movement speed,
// then the rest by the weights of the build, lower attribute requirements last. show: the LINES lines the goal names. A line the guide marks and a basic line leave last.
const LEAST_GAIN = 0.05;
function orderedLines(piece, gains, build) {
  const off = (l) => noLifeLine(l, build) || isAttackLine(l.guide, build); // lines that do nothing: Life with a Life of 1, attack damage without attacks
  const worth = (l) => l.parts[0].stats.reduce((n, k) => n + (k === 'attr_req' ? 0 : 1) * Math.max(0, weightOf(build, k === 'phys_pct' ? 'phys_pct_global' : /^lvl_/.test(k) && levelKeysOf(build).includes(k) ? 'lvl_skill' : k)) * (l.parts[0].high || 1), 0);
  const rows = piece.pick.map((l, i) => ({ l, i, w: off(l) ? 0 : worth(l), g: off(l) ? 0 : gains && gains[i] != null ? gains[i] : gains ? 0 : worth(l) })), up = (r) => r.g > LEAST_GAIN;
  const keep = (r) => (r.l.must ? 3 : off(r.l) ? 0 : r.l.basic ? 2 : up(r) ? 1 : 0), left = rows.slice();
  while (left.length > LINES) left.splice(left.indexOf(left.slice().sort((a, b) => keep(a) - keep(b) || a.g - b.g || a.w - b.w || b.i - a.i)[0]), 1);
  const order = (a, b) => (up(b) ? 1 : 0) - (up(a) ? 1 : 0) || (up(a) ? b.g - a.g : 0) || (off(a.l) ? 1 : 0) - (off(b.l) ? 1 : 0) || (b.l.basic ? 1 : 0) - (a.l.basic ? 1 : 0) || (a.l.basic ? 0 : b.w - a.w) || a.i - b.i;
  return { pick: rows.slice().sort(order).map((r) => r.l), show: left.sort(order).map((r) => r.l) };
}
// The gain of each line alone on the base of the piece at the roll of the guide, in percent damage and survival together: [n]. null without a model, or for a place the figures do not count.
function lineGains(piece, slot, C, needs, worn, idx) {
  if (!C || slot === 'weapon3' || !piece.pick.length || (NEEDS_RELOAD.has(piece.cls) && !(worn && worn.props['Reload Time']))) return null;
  const ctx = without(needs, worn || { mods: [], props: {} }), one = (pick) => samplePiece(Object.assign({}, piece, { pick }), 'high', ctx, worn), at = idx || 0;
  const base = Object.assign({}, C, { equipped: ledger.withPiece(C.equipped, slot, one([]), at) });
  const of = (pick) => { const s = scored(base, slot, one(pick), at), f = swapScore.score(s.C, slot, s.item, at); return f.damage == null && f.survival == null ? null : (f.damage || 0) + (f.survival || 0); };
  return piece.pick.map((l) => of([l]));
}
const lastOf = (build) => (build && (build.phases || [])[build.phases.length - 1]) || null;
// The last stage of the build, or a copy of it. Stages can start at the same level: the key counts, and for a stage with no key its name and level.
const atEnd = (build, phase) => { const l = lastOf(build); return !phase || !l || phase === l || (phase.key != null ? phase.key === l.key : phase.min === l.min && phase.name === l.name); };
const NEEDS_RELOAD = new Set(RULES.reloadClasses || []); // item classes whose time to reload is not in the base data
const RARE_UP = 1; // percent: the best sample has to give more than this
// The goals of a build are kept while the gear and the figures of the character stay the same: they are asked for with every state of the pages.
const MADE = new WeakMap(); // build -> { profile, equipped, id, phase, list }
function pieceGoals(build, equipped, needs, stage, other) {
  const C = (needs && needs.ledger) || {}, phase = stage || (build && build.phases && build.phases.includes(C.phase) ? C.phase : lastOf(build));
  if (!build || !phase || (!build.profile && !stageGear.itemsOf(phase))) return [];
  const old = MADE.get(build), id = JSON.stringify([Object.assign({}, C, { build: 0, profile: 0, phase: 0, equipped: 0 }), needs && [needs.res, needs.attrs, needs.off], other && [other.weapon, other.second, other.offhand].map((x) => x && (x.raw || x.name))]);
  if (old && old.profile === build.profile && old.equipped === equipped && old.phase === phase && old.id === id) return old.list.slice();
  const list = makePieceGoals(build, equipped, needs, phase, other);
  MADE.set(build, { profile: build.profile, equipped, id, phase, list });
  return list.slice();
}
function makePieceGoals(build, equipped, needs, phase, other) {
  const C = needs && needs.ledger, out = [], staged = forStage(build, phase, needs), level = (C && C.level) || 0;
  const up = (t) => t.charAt(0).toUpperCase() + t.slice(1), join = (l) => l.filter(Boolean).join('. ');
  const rows = piecesOf(staged, phase, level), own = wornFor(rows, withOther(equipped, other), staged);
  for (const row of rows) {
    if (row.same) continue; // the goal of the main set names it
    const { slot } = row, guide = row.piece.from === 'guide', worn = own.get(row) || [], many = row.piece.n || 1, twin = rows.find((r) => r.same === row.place), label = twin && !worn.length && !(own.get(twin) || []).length ? row.label + ' and ' + twin.label.replace(/^.* of (?=set)/, '') : row.label;
    const isOf = (w, r) => !!(r.piece.item || {}).unique && eng.uniqueName(w.x.name) === eng.uniqueName(r.piece.item.name), HAND = /^(?:weapon|offhand)/;
    // The unique of the guide is saved in a hand the guide has another item for.
    const kept = guide && HAND.test(row.place) && !worn.some((w) => isOf(w, row)) ? rows.find((r) => r !== row && HAND.test(r.place) && (own.get(r) || []).some((w) => isOf(w, row) && !isOf(w, r))) : null;
    if (worn.length && worn.filter((w) => hasLines(w.x, row.piece)).length >= Math.min(many, guide ? many : worn.length) && (guide || worn.every((w) => hasLines(w.x, row.piece)))) continue;
    const gains = guide ? lineGains(row.piece, slot, C, needs, worn[0] && worn[0].x, worn[0] && worn[0].idx) : null, piece = guide ? Object.assign({}, row.piece, orderedLines(row.piece, gains, staged)) : Object.assign({}, row.piece, { show: row.piece.pick.slice(0, LINES) });
    const said = (list) => { const texts = list.map(lineText); return [...new Set(texts)].map((t) => { const n = texts.filter((x) => x === t).length; return n > 1 ? t + ' (' + n + ' lines)' : t; }); };
    const lines = said(piece.show), all = guide ? lines : said(piece.pick), more = markOf(piece, piece.show.slice(0, Math.max(2, Math.min(LINES, piece.pick.filter((l) => l.must).length)))), lack = worn.length > 0 && worn.every((w) => keysLeft(w.x, piece.keys).length > 0), g = { slot, piece, order: 0, rank: 2, gain: '', why: '', keep: [] }, name = piece.uniques[0] ? nameWith(piece.uniques[0], piece.keys) : !lines.length ? piece.base.guide || piece.base.name : '', count = many - (row.owned || 0) > 1 ? (/\)$/.test(name) ? ', ' : ' (') + (many - (row.owned || 0)) + ' of them' + (/\)$/.test(name) ? '' : ')') : '';
    if (!lines.length && !name) continue;
    if (kept) g.why = 'It is saved as ' + kept.label + '. The guide has it as ' + row.label;
    else if (!worn.length) g.why = 'No worn piece is saved. Copy it for the gain';
    else if (!piece.pick.length) { g.why = piece.uniques.length ? 'No figure: the lines of the unique are not in the data' : 'The guide names no lines for it'; g.rank = 1; }
    else if (row.place !== slot && slot === 'weapon3') { g.why = 'No figure: the damage and survival are those of the main weapon set'; g.rank = 1; }
    else if (NEEDS_RELOAD.has(piece.cls) && !worn[0].x.props['Reload Time']) { g.why = 'No figure: the reload time of the class is not in the data'; g.rank = 1; }
    else if (C) {
      const of = (which) => worn.map(({ x, idx }) => swaps(samplePiece(piece, which, without(needs, x), x), [x], staged, slot, slot === 'ring' || slot === 'jewel' ? withFirst(C, slot, idx) : C, needs, slot === 'jewel' ? 0 : undefined)[0]).filter(Boolean).sort((p, q) => q.f.overall - p.f.overall)[0];
      const a = of('low'), b = of('high');
      if (a && b) {
        const lacks = worn.some(({ x }) => rate(x, staged, phase, slot, needs, guide && stageGear.itemsOf(phase) ? row.place : '').rows.some((r) => (r.must || (guide && BASIC_KEY.test(r.key))) && r.cov < 0.75));
        // A line the figures do not count (Movement speed, Spirit) is a goal when it is missing and the piece costs little of both.
        if (!(b.f.overall > RARE_UP) && !(b.by === 'guide' && b.pct > RARE_UP) && !(lacks && b.f.overall > -3 * RARE_UP) && !lack) continue; // lack: what makes it the item of the guide is missing
        const none = a.f.damage == null && !(b.f.survival > 0), both = none ? [] : ['damage', 'survival'].map((k) => [k, a.f[k], b.f[k]]).filter(([, x, y]) => x != null && y != null && (round(x) || round(y)));
        g.gain = both.map(([k, x, y]) => k + ' ' + spanOf([x, y].sort((p, q) => p - q))).join(', ');
        g.order = (a.f.overall + b.f.overall) / 2 || (b.pct || 0) / 100; g.rank = g.gain ? 0 : 1;
        g.why = a.f.damage == null && a.f.text.reason ? a.f.text.reason.replace(/\.$/, '') : g.gain ? '' : 'The figures of damage and survival do not count these lines';
        g.keep = b.f.breaks.slice(0, 2);
        if (worn.length > 1 || slot === 'ring') g.against = b.x.name;
      }
    }
    const need = g.keep.length ? 'With these lines alone ' + list3(g.keep.map((t) => t.charAt(0).toLowerCase() + t.slice(1)), 'and') : '', must = piece.pick.filter((l) => l.must).length;
    let names = lines.length ? (piece.grant ? [piece.base.name] : []).concat(guide ? lines : lines.slice(0, Math.max(2, Math.min(LINES, must)))) : [name + count];
    while (names.length > 2 && (label + ': ' + names.join(', ')).length > TEXT_MAX - Math.max(0, more.length - FROM_DATA.length)) names = names.slice(0, -1);
    const B = piece.base, bases = piece.grant ? B.name + ' grants ' + piece.grant : !lines.length || !(B.name || B.guide) ? '' : !guide ? 'Counted on ' + B.name : !B.guide ? (B.name ? 'Counted on ' + B.name : '') : B.name === B.guide ? 'Base of the guide: ' + B.guide : 'Base of the guide: ' + B.guide + (B.needs ? ', from level ' + B.needs : '') + (B.name ? '. Counted on ' + B.name : '');
    const fits = (lines.length ? piece.uniques : piece.uniques.slice(1)).slice(0, 3), least = !lines.length && piece.uniques[0] ? stageGear.uniqueLevel(piece.uniques[0]) : 0, early = least > level && level > 0, gives = guide && !piece.grant && lines.length ? stageGear.canGrant(piece.item, phase) : '', off = kept || early, buy = lines.length ? (guide && B.name || label) + ' with ' + all.join(', ') + '. Lowest rolls' : name + count;
    out.push(Object.assign(g, { goal: {
      key: 'piece:' + row.place, tag: 'Gear', text: label + ': ' + names.join(', ') + more, sub: 'gear', slot: slot === 'weapon3' ? row.place : slot, idx: row.idx || 0, tick: '', skill: '', puts: null, gem: '', level: 0, serves: '', from: guide ? 'guide' : 'build data',
      buy: buy.startsWith(label + ' with ') ? pieceName(label) + buy.slice(label.length) : buy, short: kept ? '' : NO_PRICE, gain: g.gain, needs: need,
      info: join([g.against && 'Against ' + g.against, g.why, bases + (gives && B.guide ? ', it can grant ' + gives : ''), guide && piece.item && !(piece.item.lines || []).length && (piece.item.unread ? 'The app can not read the lines of the guide' : slot === 'jewel' && 'The guide names no line'), guide && piece.item && guideParts.runesOf(piece.item) && 'Runes of the guide: ' + guideParts.runesOf(piece.item), early && 'You can wear it from level ' + least, twin && 'The guide has it in the other weapon set too', !guide && (more === FROM_LATER ? 'The guide has no item for this slot at this stage. The lines are from a later stage' : 'The lines are from the build data: the guide has no item for this slot'), fits.length && 'Unique that fits: ' + list3(fits, 'or')]),
      day: '', blocked: false, cost: kept ? '' : NO_PRICE, note: join([gives && 'Base of the guide: ' + B.guide + ', it can grant ' + gives, early && 'From level ' + least].concat(g.gain ? [up(NO_PRICE), up(g.gain) + ' (estimate)'] : [g.why, !kept && up(NO_PRICE)])), // the page shows the first sentence of a goal with no gain
      act: kept ? { type: 'captureStart', slot: row.place, label: 'Read this slot' } : null, // the item is there: its place has to be read
      options: off ? null : [{ id: '', buy: lines.length ? (piece.grant ? B.name + ' with ' : '') + list3(all, 'and') : name + count, asks: NO_PRICE, limit: 0, gain: g.gain }], asked: ''
    } }));
  }
  const plan = (key, more) => Object.assign({ key, tag: '', text: '', sub: 'gear', slot: '', tick: '', skill: '', puts: null, gem: '', level: 0, serves: '', buy: '', cost: '', short: '', gain: '', needs: '', info: '', note: '', day: '', blocked: false }, more);
  return !out.length ? out : [plan('passive', GOALS.gold ? { gold: GOALS.gold } : null)].concat(out.sort((x, y) => x.rank - y.rank || y.order - x.order).map((x) => x.goal), phase === lastOf(build) || level >= ENDGAME ? plan('atlas') : []);
}
// The name of a place as a piece to buy: "Ring 1" is "a ring", "Gloves" stays "gloves".
const pieceName = (label) => { const t = label.replace(/ (?:\d+|of (?:set \d(?: and set \d)?|the .*))$/, '').replace(/^Second weapon$/, 'weapon').toLowerCase(); return (/s$/.test(t) ? '' : /^[aeiou]/.test(t) ? 'an ' : 'a ') + t; };
const BASIC_KEY = /^(?:life|res_\w+|spirit|str|dex|int|ms)$/;
// The model with the ring or jewel at a place put first: swapsIn compares with the first one then.
function withFirst(C, slot, idx) {
  const l = ledger.listOf(C.equipped[slot]);
  return !idx || !l[idx] ? C : Object.assign({}, C, { equipped: Object.assign({}, C.equipped, { [slot]: [l[idx]].concat(l.filter((_, i) => i !== idx)) }) });
}
// The trade search of such a goal: every line that has to be on the piece, and half of the others, at the lowest roll or more. o: { league, build, key }, and
// when they are known phase, level, equipped and needs: the search asks for a resistance the character is short of then, and a weapon for more damage per second than the worn one.
// A piece of the guide: the lines the goal names, 1 of 1, 2 of 2 or 3, 3 of 4 or 5. Two resistances or more of fire, cold and lightning are one filter for their total.
function pieceSearch(o) {
  const place = (/^piece:(\w+)$/.exec(o.key || '') || [])[1], C = o.needs && o.needs.ledger, phase = o.phase || (o.build && lastOf(o.build)), build = place && phase ? forStage(o.build, phase, o.needs) : null, row = build ? piecesOf(build, phase, o.level || (C && C.level) || 0).find((r) => r.place === place) : null;
  if (!row) return null;
  const { slot, label } = row, guide = row.piece.from === 'guide', worn = ((wornFor([row], withOther(o.equipped, o.other), build).get(row) || [])[0] || {}).x || null, piece = guide ? Object.assign({}, row.piece, { pick: orderedLines(row.piece, lineGains(row.piece, slot, C, o.needs, worn, 0), build).show }) : row.piece, level = o.level && (guide || stageGear.itemsOf(phase)) ? stageGear.levelAt(phase, o.level, isFirst(build, phase)) : o.level;
  const cat = (row.piece.cls && categoryOfClass(row.piece.cls, slot)) || categoryAt(build, slot, worn, phase), query = { status: { option: 'securable' }, stats: [], filters: {} }, tf = cat ? { category: { option: cat } } : {};
  const site = () => {
    if (Object.keys(tf).length) query.filters.type_filters = { filters: tf };
    const req = reqFilters(o.needs, slot, worn, WEAPON_SLOTS.has(slot), level, !!query.name);
    if (Object.keys(req.filters).length) query.filters.req_filters = { filters: req.filters };
    return req;
  };
  const done = (text, asks) => {
    const req = site();
    const body = { query, sort: { price: 'asc' } };
    return { url: tradeLink.urlFor(o.league, body), text, body, asks: req.text ? (asks || []).concat(req.text) : asks };
  };
  if (!piece.pick.length && !piece.uniques.length) { query.type = piece.base.name || piece.base.guide; query.stats.push({ type: 'and', filters: [] }); return done(label + ', ' + query.type, [query.type]); }
  if (!piece.pick.length) { const text = nameWith(piece.uniques[0], piece.keys); uniqueQuery(query, piece.uniques[0], piece.keys); return done(label + ', ' + text, [text]); }
  tf.rarity = { option: 'nonunique' };
  const and = [], either = [], some = [], used = new Set(), asks = [], more = [], per = []; // per: the filters of each line of more
  if (piece.grant) { query.type = piece.base.name; asks.push(piece.base.name + ' (grants ' + piece.grant + ')'); }
  const ele = guide ? piece.pick.filter((l) => /^res_(fire|cold|lightning)$/.test(l.parts[0].key) && l.parts[0].stats.length === 1 && l.parts[0].low) : [];
  if (ele.length > 1) {
    const min = round(ele.reduce((n, l) => n + l.parts[0].low, 0)), text = list3(ele.map((l) => l.parts[0].key.slice(4)), 'and') + ' resistance ' + min + '% in total', f = { id: STAT_ID.res_ele, value: { min } };
    if (ele.some((l) => l.must)) { and.push(f); asks.push(up1(text)); } else { some.push(f); more.push(up1(text)); per.push(1); }
  }
  for (const l of piece.pick) {
    if (ele.length > 1 && ele.includes(l)) continue;
    const list = (l.all ? l.parts.slice(0, 1) : guide ? l.parts.map(withTotal) : l.parts).flatMap((x) => x.ids.filter((id) => !used.has(id)).map((id) => Object.assign({ id }, /#/.test(x.text) && x.low != null ? { value: { min: x.low } } : null)));
    if (!list.length && !l.parts.some((x) => x.ids.length)) continue; // a line the trade site has no number for
    list.forEach((f) => used.add(f.id));
    const twice = either.find((g) => g.text === l.text); // a choice that stands twice: two of its lines
    if (l.must && twice) { twice.value.min++; asks.push(lineText(l)); continue; }
    if (!l.must) { some.push(...list); more.push(lineText(l)); per.push(list.length); continue; }
    asks.push(lineText(l));
    if (list.length === 1) and.push(list[0]); else if (list.length) either.push({ type: 'count', value: { min: 1 }, filters: list, text: l.text });
  }
  if (WEAPON_SLOTS.has(kindAt(slot, cat)) && !build.levelKeys && !build.noAttack) {
    const d = worn && isArm(worn) ? dpsOf(worn, build) : null, aps = (C && C.apsMin) || (build.settings || {}).weaponApsMin || 0, ef = Object.assign({}, d ? { dps: { min: Math.ceil(d.at20 * 1.05) } } : null, aps ? { aps: { min: aps } } : null);
    if (Object.keys(ef).length) query.filters.equipment_filters = { filters: ef };
    if (d) asks.push('Damage per second ' + ef.dps.min + ' or more');
    if (aps) asks.push('Attacks per second ' + aps.toFixed(2) + ' or more');
  }
  // Over the size the trade site takes: the lines of least use stand last.
  site();
  const whole = more.length, big = () => craftSize.sizeOf({ query: { stats: [{ type: 'and', filters: and }, ...either, { type: 'count', filters: some }], filters: query.filters } }) > craftSize.LIMIT, unread = [];
  while (more.length && (big() || (more.length < whole && more.length < 2))) { const k = per.pop(); if (k) some.splice(-k); more.pop(); }
  while (either.length && big()) { const g = either.pop(), l = piece.pick.find((x) => x.text === g.text), i = l ? asks.indexOf(lineText(l)) : -1; if (i >= 0) unread.push(...asks.splice(i, 1)); }
  const need = Math.min(Math.ceil(more.length * (guide ? 0.6 : 0.5)), some.length);
  query.stats.push({ type: 'and', filters: and }, ...either.map(({ text, ...g }) => g));
  if (need) { query.stats.push({ type: 'count', value: { min: need }, filters: some }); asks.push(more.length > need ? need + ' of these: ' + more.join(', ') : more.join(', ')); }
  if (unread.length) asks.push('Look for it on the item: ' + unread.join(', '));
  return done(label + ', ' + asks.join(', '), asks);
}
const up1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// A unique in a query: its name, its base when it has several, and the passives it has to give.
function uniqueQuery(query, name, keys) {
  const base = (keys || []).find((k) => k.base);
  query.name = eng.uniqueName(name);
  if (base) query.type = base.base;
  query.stats.push({ type: 'and', filters: (keys || []).filter((k) => k.line).map((k) => stageGear.optionId(k.line)).filter(Boolean).map((id) => ({ id })) });
}
// The part of a guide line with the stat number of the total for Life, a resistance or an attribute: it counts every line of the item.
const withTotal = (x) => (x.stats.length === 1 && /^pseudo\./.test(STAT_ID[x.key] || '') ? Object.assign({}, x, { ids: [STAT_ID[x.key]] }) : x);
// Gems the goals name for the last stage and the guide does not: they go to the optional gems of the build. The list of gems shows them with a field for
// the level, and their needs count like the ones of a guide gem with no known level. Changes the build and returns it.
function withGoalGems(build) {
  const goal = goalsOf(build), last = build && (build.phases || [])[build.phases.length - 1];
  if (!goal || !goal.gems || !last) return build;
  build.optional = Object.assign({}, build.optional);
  for (const g of goal.gems) build.optional['goal:' + g.name] = { label: g.name, goal: true, replaces: g.instead || '', note: g.text, steps: [{ from: last.min, gem: [g.name, []] }] };
  return build;
}
// The support gems of the steps the user has done: their needs count from then on. off: the ticks. [{ attr, gem, name, instead }]
const doneGems = (build, off) => orderedSteps(goalsOf(build)).filter((s) => s.adds && (off || {})['step:' + s.key]).map((s) => s.adds);
// The names of those gems for a stage: they can be in use. stageGems: the gems of the stage with them.
const stageGems = (build, phase) => ((phase && phase.gems) || []).concat(goalGems(build, phase).map((g) => [g, []]));
const goalGems = (build, phase) => Object.values((build && build.optional) || {}).filter((o) => o.goal).flatMap((o) => o.steps).filter((s) => phase && s.from <= phase.max).map((s) => s.gem[0]);
// A jewel is the one of a step with its name and its line: a Prism of Belief for another skill is not. least: the line has the lowest roll to buy too.
// A rare jewel (s.rare) is the one of its step with enough of the lines: s.lines [{ has, min }], s.least of them.
const jewelFits = (s, x, least) => (s.rare ? x.rarity === 'Rare' && s.lines.filter((l) => (x.mods || []).some((m) => m.text.includes(l.has) && parseFloat(m.text.replace(/^\D+/, '')) >= l.min)).length >= s.least : uniqueFits(s, x, least));
const uniqueFits = (s, x, least) => eng.uniqueName(x.name).toLowerCase() === s.name.toLowerCase() && (!s.line || (x.mods || []).some((m) => m.text.includes(s.line.has) && (!least || parseFloat(m.text.replace(/^\D+/, '')) >= s.line.min)));
const jewelSteps = (goal) => orderedSteps(goal).filter((s) => s.kind === 'jewel');
// The jewel steps whose jewel is not worn yet, and the same as text with the most to pay. off: the ticks, a step the user has done is no goal of a socket.
// A rare jewel is a step while a worn jewel is no goal and the lowest rolls of the step still give RARE_LEAST percent more damage than it.
// The unique jewels of the goals come first: it needs a worn jewel that none of them replaces.
function openJewels(goal, worn, needs) {
  const open = jewelSteps(goal).filter((s) => !worn.some((x) => jewelFits(s, x))), own = jewelSteps(goal).filter((s) => !s.rare), off = (needs && needs.off) || {};
  const free = worn.filter((x) => !own.some((s) => jewelFits(s, x))).length - open.filter((s) => !s.rare && !off['step:' + s.key]).length;
  return open.filter((s) => !s.rare || (free > 0 && !!rareGain(goal, s, worn, needs)));
}
const goalJewels = (goal, worn, needs) => openJewels(goal, worn, needs).filter((s) => !(((needs && needs.off) || {})['step:' + s.key])).map((s) => named2(s.text, goal, s, worn, needs) + ', limit ' + ranked(s)[0].limit + ' Divine');
const RARE_LEAST = 1;
const sample = (lines) => eng.parseItem(['Item Class: Jewels', 'Rarity: Rare', 'Rare jewel', 'Emerald', '--------'].concat(lines).join('\n'));
// { idx, name, damage: [lowest rolls, best rolls], dead, kill } for the worn jewel a rare one replaces: the one that loses least. null with no such jewel or no gain.
function rareGain(goal, s, worn, needs) {
  const C = needs && needs.ledger, steps = jewelSteps(goal).filter((x) => !x.rare);
  if (!C || !worn.length) return null;
  const all = worn.map((x, idx) => ({ x, idx })).filter((w) => !steps.some((y) => jewelFits(y, w.x))).map((w) => {
    const of = (lines) => { const k = scored(C, 'jewel', sample(lines), w.idx); return swapScore.score(k.C, 'jewel', k.item, w.idx); }, a = of(s.low), b = of(s.high);
    return a.breaks.length || a.damage == null ? null : { idx: w.idx, name: w.x.name, damage: [a.damage, b.damage], kill: (w.x.mods || []).filter((m) => /^Recover .* on Kill$/.test(m.text)).map((m) => (/(Life|Mana)/.exec(m.text) || [])[1]).filter(Boolean) };
  }).filter((r) => r && r.damage[0] >= RARE_LEAST).sort((p, q) => q.damage[0] - p.damage[0]);
  return all[0] || null;
}
const named2 = (text, goal, s, worn, needs) => (s.rare ? text.replace('{jewel}', () => (rareGain(goal, s, worn, needs) || {}).name || 'a worn jewel') : text);

// The copied item against each worn piece of the slot. Rings and jewels: the place where the swap is best. A copy of a worn
// item is compared with itself. A jewel of the goals stays: another jewel goes in the place of one that is no goal. sockets: the jewel sockets of the character.
// [] when each saved jewel is a goal and a socket has no saved jewel: the jewel that leaves is not known.
const VERDICT_RANK = { upgrade: 2, side: 1, skip: 0 };
// Additional arrows of a set with a weapon that fires arrows: "fire 2 additional Arrows" counts 2, "50% Surpassing chance to fire an additional Projectile" counts 0.5.
const arrowsOf = (set) => { const g = ledger.gearSums(set).stats; return ARROW_CLASSES.includes((listOf(set.weapon)[0] || {}).itemClass) ? (g.arrows || 0) + (g.arrow_chance || 0) / 100 : 0; };
// The off-hand of a spell or minion build: the guide's weights and survival together. pct: the change by the weights, s: of survival, in percent.
// 3% survival is a gain that counts. A loss is a third of that or a tenth of the other gain.
function bothOf(byGuide, pct, s) {
  const up = s >= 3, down = s < -Math.max(1, (pct || 0) / 10);
  return byGuide === 'upgrade' ? (down ? 'side' : 'upgrade') : byGuide === 'side' ? (up && (pct == null || pct >= -1) ? 'upgrade' : s <= -3 && !(pct >= 3) ? 'skip' : 'side') : up ? 'side' : 'skip';
}
// Two weapons: the item against each hand. The off hand is a place of its own in the scorer.
function swapsIn(item, equipped, build, slot, C, needs, sockets, phase) {
  const at = (s) => swaps(item, listOf((equipped || {})[s]), build, s, C, needs, sockets, phase).map((x) => Object.assign(x, { slot: s })), arm = (s) => isArm(listOf((equipped || {})[s])[0]);
  const here = ['weapon', 'offhand'].find((s) => listOf((equipped || {})[s]).some((x) => x.raw === item.raw));
  return slot === 'weapon' && arm('offhand') && eng.handsOf(build).second.includes(item.itemClass) ? (here ? at(here) : at('weapon').concat(at('offhand')).sort(bestFirst)) : at(slot);
}
// Why a worn item of the guide stays: it is the unique the stage names, or it has a trigger, a skill or a passive the new item has not. '' without a reason.
// The written goals of a build (data/gear-goals.json) have rules of their own.
const isNamed = (x, names) => names.some((u) => eng.uniqueName(u).toLowerCase() === eng.uniqueName(x.name).toLowerCase());
const needText = (keys) => 'The guide needs: ' + keys.map((k) => k.text).join(', ');
// The weapons of a companion have places of their own.
const ofCompanion = (phase, slot) => (((phase.squire || {}).items) || []).filter((it) => it.slot + 'Extra' === slot).map((item) => ({ place: slot, slot, idx: 0, label: eng.placeLabel(slot), item, cls: stageGear.classOf(item), n: 1, same: '', grants: '' }));
const piecesAt = (build, phase, slot) => (!phase || goalsOf(build) ? [] : (/Extra$/.test(slot) ? ofCompanion(phase, slot) : stageGear.placesOf(build, phase) || []).filter((at) => at.slot === slot).map((at) => stageGear.pieceFor(build, at, stageGear.levelAt(phase, 100))));
// has: x is the copied item. The text says what it has then.
function heldBy(pieces, build, x, item, has) {
  for (const p of x.raw === item.raw ? [] : pieces) {
    const own = p.uniques.length > 0 && !p.pick.length;
    if (keysLeft(x, p.keys).length || (own ? !isNamed(x, p.uniques) : !(p.keys || []).length)) continue;
    if (own && !isNamed(item, p.uniques)) return 'The guide uses ' + eng.uniqueName(x.name) + ' here' + (!has && itemStats(x, build).unknown.length ? '. The figures do not count every line of it' : '');
    const left = keysLeft(item, p.keys);
    if (left.length) return has ? HAS + left.map((k) => k.text).join(', ') : needText(left);
  }
  return '';
}
const HAS = 'It has: ';
// Lines of the guide no figure counts, and the anointment: the worn item has them and the new one has not.
function leaves(pieces, x, item) {
  const given = (y) => (y.mods || []).some((m) => (m.stats || []).some((s) => s.key === 'allocates')), one = (l) => ({ line: l.guide });
  const lines = pieces.flatMap((p) => p.pick).filter((l) => l.gives && !l.key && stageGear.hasKey(x, one(l)) && !stageGear.hasKey(item, one(l))).map((l) => l.guide);
  return x.raw === item.raw ? [] : [...new Set(lines)].map((t) => 'A line of the guide is missing: ' + t).concat(pieces.length && x.itemClass === 'Amulets' && given(x) && !given(item) ? ['The anointment of the worn amulet is not on this one'] : []);
}
const bestFirst = (p, q) => (p.f.breaks.length ? 1 : 0) - (q.f.breaks.length ? 1 : 0) || VERDICT_RANK[q.verdict] - VERDICT_RANK[p.verdict] || (q.mine ? 1 : 0) - (p.mine ? 1 : 0) || (p.held ? 1 : 0) - (q.held ? 1 : 0) || (q.pct == null ? 1e9 : q.pct) - (p.pct == null ? 1e9 : p.pct);
// The ring of the guide each worn ring stands for: { of: index of the worn ring -> place of the guide, left: [places with no worn ring] }. The unique with its name
// first, then the rare one it comes closest to.
function ringGoals(build, phase, list, worn) {
  const left = list.slice(), of = new Map(), take = (i, at) => { of.set(i, at); left.splice(left.indexOf(at), 1); };
  worn.forEach((x, i) => { const at = left.find((y) => y.item.unique && x.rarity === 'Unique' && eng.uniqueName(y.item.name).toLowerCase() === eng.uniqueName(x.name).toLowerCase()); if (at) take(i, at); });
  worn.forEach((x, i) => { if (of.has(i) || !left.length) return; const near = placeFor(build, phase, 'ring', x), rare = left.filter((y) => !y.item.unique); take(i, left.includes(near) ? near : rare[0] || left[0]); });
  return { of, left };
}
// The worn rings a ring is compared with, for a stage with a goal for each ring: the one of its own goal (mine), and another one when it is as near to that goal
// as the worn ring there. Its own goal is the only one with its base, else the one it comes closest to. A build with written goals compares every ring.
function ringsFor(item, list, worn, build, phase, needs) {
  const places = goalsOf(build) || !phase ? [] : (stageGear.placesOf(build, phase) || []).filter((x) => x.slot === 'ring');
  if (places.length < 2 || list.length < 2) return list;
  const { of } = ringGoals(build, phase, places, worn), named = item.rarity === 'Unique' && places.find((x) => x.item.unique && isNamed(item, [x.item.name])), based = places.filter((x) => sameBase(x, item)), own = named || (based.length === 1 ? based[0] : placeFor(build, phase, 'ring', item)), grade = (x, at) => rate(x, build, phase, 'ring', needs, at.place).grade;
  const out = list.map((w) => Object.assign({ mine: of.get(w.idx) === own }, w)).filter((w) => { const at = of.get(w.idx), a = w.mine || !at ? null : grade(item, at), b = a == null ? null : grade(w.x, at); return a == null || b == null || a >= b; });
  return out.length ? out : list;
}
function swaps(item, worn, build, slot, C, needs, sockets, phase) {
  const pieces = piecesAt(build, phase, slot);
  const nameOf = (x) => eng.uniqueName(x.name).toLowerCase(), all = worn.map((x, idx) => ({ x, idx })).filter((w, _, l) => w.x.raw === item.raw || !l.some((y) => y.x.raw === item.raw));
  const stays = slot === 'jewel' ? jewelSteps(goalsOf(build)) : [], free = all.filter((w) => w.x.raw === item.raw || nameOf(w.x) === nameOf(item) || !stays.some((s) => jewelFits(s, w.x))), list = free.length || sockets > worn.length ? free : all;
  const once = slot === 'jewel' && ((goalsOf(build) || {}).jewels || []).find((j) => j.limit === 1 && j.name.toLowerCase() === nameOf(item));
  return (slot === 'ring' ? ringsFor(item, list, worn, build, phase, needs) : list).map(({ x, idx, mine }) => {
    const s = scored(C, slot, item, idx), f = swapScore.score(s.C, slot, s.item, idx), c = compare(item, x, build, slot, needs, f.ledger && f.ledger.life);
    if (s.rage) f.rage = s.rage;
    if (once && x.raw !== item.raw && worn.some((y, k) => k !== idx && nameOf(y) === nameOf(item))) { f.breaks.push(once.name + ' is worn. Limit 1'); f.left.push(f.breaks[f.breaks.length - 1]); }
    // Damage and survival both level: the guide's weights decide. A build with no damage figure uses them too. The figures of a jewel are
    // small: they are level only with no change.
    const same = slot === 'jewel' ? 0 : 1, level = Math.abs(f.damage || 0) <= same && Math.abs(f.survival || 0) <= same;
    const off = asSlot(slot, item) === 'offhand', guide = level || (f.damage == null && !off);
    const byGuide = c.pct == null ? (c.pNew > 0 ? 'upgrade' : 'side') : c.pct >= 10 ? 'upgrade' : c.pct <= -10 ? 'skip' : 'side';
    const pair = off && !!build.levelKeys;
    let verdict = pair ? bothOf(byGuide, c.pct, f.survival || 0) : guide ? byGuide : f.verdict;
    // The weapon of the other set: the damage figure is one of the main skill. The share of the guide item of that place decides, for a sceptre of an attack build too.
    const share = slot === 'weapon3' && pieces.length ? [item, x].map((y) => { const r = rate(y, build, phase, slot, needs); return r.grade == null && !dpsOf(y, build) ? r.share : r.grade; }) : [], far = share.length > 0 && share.every((g) => g != null);
    if (far) {
      verdict = share[0] >= share[1] + 10 ? 'upgrade' : share[0] <= share[1] - 10 ? 'skip' : 'side';
      Object.assign(f, { damage: null, damageRange: null, survival: null, trade: false, text: {} });
      c.lower.unshift(share[0] + '% of the guide item, ' + share[1] + '% now');
    } else if (share.length && !dpsOf(item, build) && !Math.round(f.damage || 0) && !Math.round(f.survival || 0)) c.notes.unshift('The figures do not count the lines of this ' + (/Sceptre/.test(item.itemClass) ? 'sceptre' : 'item') + '. Compare them with the guide');
    // The damage figure counts one arrow: more arrows lift a verdict and fewer lower it. The number of arrows of the skill is not known.
    const shots = [arrowsOf(C.equipped), arrowsOf(ledger.withPiece(C.equipped, slot, item, idx))];
    if (shots[0] !== shots[1]) {
      c.notes.push('Additional arrows ' + shots[0] + ' to ' + shots[1] + '. The damage figure counts one arrow');
      if (shots[1] < shots[0]) verdict = verdict === 'upgrade' ? 'side' : verdict;
      else verdict = verdict === 'skip' ? 'side' : (f.damage || 0) >= -1 && (f.survival || 0) >= -1 ? 'upgrade' : verdict;
    }
    // An attribute that falls with no limit named: the guide does not name every gem of the character.
    const now = attrOf(itemStats(x).stats), then = attrOf(itemStats(item).stats), A = (needs && needs.attrs) || null;
    if (A) for (const k of ATTR) if (now[k] - then[k] >= 5 && ![...f.breaks, ...f.risks].some((t) => t.startsWith(labelOf(k)))) {
      const v = f.ledger && f.ledger.attrs && f.ledger.attrs[k];
      f.risks.push(labelOf(k) + (v ? ' ' + round(v[0]) + ' to ' + round(v[1]) : ' falls by ' + round(now[k] - then[k])) + '. A gem the guide does not name is not counted. Read your gems first');
    }
    // A gem of the guide that can turn off is no upgrade before its level is read.
    // Slower boots are no plain upgrade.
    const slower = slot === 'boots' && c.lower.length > 0;
    if (verdict === 'upgrade' && (slower || f.breaks.length || f.risks.some((t) => !ATTR_FALLS.test(t)))) verdict = 'side';
    // The item of the guide against another one: no plain upgrade away from it, no plain no to it.
    const held = heldBy(pieces, build, x, item), has = held ? '' : heldBy(pieces, build, item, x, true), wanted = has && verdict === 'skip' && !f.breaks.length ? has : '';
    if (has.startsWith(HAS) && !wanted) c.notes.unshift(has);
    c.notes.push(...leaves(pieces, x, item));
    if (held && verdict === 'upgrade') verdict = 'side';
    if (wanted) verdict = 'side';
    return { x, idx, c, f, verdict, ...(mine ? { mine } : {}), ...(held || wanted ? { held, own: held || wanted } : {}), pct: far ? null : guide || pair ? c.pct : round(f.overall), by: far || guide || pair ? 'guide' : 'figures' };
  }).sort(bestFirst);
}

// ---------- one copied item for one player ----------
const OF_COMPANION = /^weapon(?:3|Extra)?$/; // the hands of a companion that deals the damage of the build (profile.weapons.use 'extra')
// player: { level, equipped, needs }. The result has the fields the item card reads. With a worn item saved it also has:
//   damage, damageRange: [low, high], survival   percent, estimates, null when there is no figure
//   trade      true when one of them rises and the other falls
//   breaks     limits the swap breaks, the reason for a verdict under 'upgrade'
//   fixes      single changes that repair one of them
//   risks      gems with no known level that the swap can turn off (no upgrade then), and an attribute that falls with no limit named
//   against    name of the worn item it is compared with, by: 'figures' | 'guide', change: the ledger.swap() result
//   idx        its place in the list of worn items of the slot (rings and jewels)
// The slot of an item at a stage. A stage with items: a hand item goes where the stage has its class, the main set first.
function slotAt(item, build, phase) {
  const slot = eng.slotFor(item, build), hands = slot && /^(?:weapon|offhand)/.test(slot) && stageGear.itemsOf(phase) ? stageGear.placesOf(build, phase).filter((at) => /^(?:weapon|offhand)/.test(at.place) && at.cls === item.itemClass) : [];
  return hands.length && !hands.some((at) => at.slot === slot) ? hands[0].slot : slot;
}
// The off-hand of the other set has no figure: the damage counts the main hand alone. True for an item that goes there.
const isOther = (slot, item) => slot === 'weapon3' && !isArm(item);
// [{ key: 'level' | 'str' | 'dex' | 'int', need, have, most }] of an item the character cannot equip now, [] for one it can. worn: the piece that comes off.
function cannotEquip(item, level, needs, slot, worn) {
  const req = item.req || {}, lim = canUse.itemLimits(needs, slot, worn, WEAPON_SLOTS.has(asSlot(slot, item))), most = !!(needs && needs.attrs && needs.attrs.known === false), own = ledger.itemSums(item, slot).stats;
  return ((req.level || 0) > level ? [{ key: 'level', need: req.level, have: level }] : []).concat(!lim || own.no_req_own || own.no_req_all ? [] : ATTR.filter((k) => lim[k] != null && (req[k] || 0) > lim[k]).map((k) => ({ key: k, need: req[k], have: lim[k], most })));
}
const ATTR_FALLS = /^\S+ falls by |Read your gems first$/; // the risks that name no gem of the guide: an attribute that falls
function judge(item, build, player) {
  const level = player.level;
  const phase = build.phases[eng.phaseFor(build, level)];
  build = forStage(build, phase, player.needs);
  let slot = player.slot || slotAt(item, build, phase); // player.slot: the slot of the place the item is compared in
  const goal = goalsOf(build);
  if (!slot) {
    // A rune or an idol of the goals: the step it is for.
    const s = goal && (goal.sockets || []).find((x) => x.put.some((p) => p.name === item.name)), open = s && (goalSteps(build, player.equipped, player.needs)[s.slot] || []);
    return { kind: 'item', verdict: 'na', title: item.name, lines: [open && open.length ? 'Goal for the ' + (eng.SLOT_LABEL[s.slot] || s.slot).toLowerCase() + '. ' + open.join('. ') : 'Not for this build'] };
  }
  // A slot the build keeps empty (profile.none): a unique of the build forbids the item.
  if (byProfile(build) && (build.profile.none || []).includes(slot) && !(stageGear.placesOf(build, phase) || []).some((x) => x.slot === slot)) return { kind: 'item', verdict: 'na', title: item.name, lines: ['The build wears no item in the slot ' + (eng.SLOT_LABEL[slot] || slot)] };
  const needs = player.needs || null, C = modelOf(build, phase, player);
  const far = isOther(slot, item), there = far ? listOf((player.equipped || {})[slot])[0] || fresh((player.other || {}).offhand) : null;
  const best = !far && listOf((player.equipped || {})[slot]).length ? swapsIn(item, player.equipped, build, slot, C, needs, player.sockets, phase)[0] || null : null;
  if (best) slot = best.slot;
  const r = rate(item, build, phase, slot, needs);
  const notes = [];
  if (((item.req || {}).level || 0) > level) notes.push('Needs level ' + item.req.level);
  if (item.corrupted) notes.push('Corrupted');
  if (item.unidentified) notes.push('Unidentified');
  const d = WEAPON_SLOTS.has(asSlot(slot, item)) && !build.noAttack ? dpsOf(item, build) : null;
  const fit = baseFit(item, build, slot);
  if (fit === 'off') notes.push('Base is ' + baseText(item) + '. The guide uses ' + eng.defencesOf(build).map((t) => DEF_NAME[t] || t).join(' and ') + '.');
  const worn = listOf((player.equipped || {})[slot]);
  let verdict, pctEq = null, hasWorn = false;
  if (best) {
    hasWorn = true;
    const { c, f } = best;
    pctEq = best.pct; verdict = best.verdict;
    // The reasons first, then the two figures, then the lines behind them.
    notes.push(...(best.own ? [best.own] : []), ...f.breaks, ...c.lower);
    if (worn.length > 1 || (slot === 'offhand' && isArm(item))) notes.push('In place of ' + best.x.name);
    if (f.text.damage && f.damage) notes.push(f.text.damage);
    if (f.text.survival && f.survival) notes.push(f.text.survival);
    if (f.text.quality && (f.damage || f.survival)) notes.push(f.text.quality);
    if (f.text.reason) notes.push(f.text.reason);
    if (f.text.note && f.damage) notes.push(f.text.note);
    if (f.rage) notes.push('Rage counts from 0 to a full bar: ' + f.rage[1] + ' with this item, ' + f.rage[0] + ' now. Each Rage is 1% more attack damage');
    if (goal && f.ledger && f.ledger.res) notes.push('After the swap: ' + resText(Object.fromEntries(RES4.map((e) => [e, f.ledger.res[e][1]]))) + '. The goal is ' + (new Set(Object.values(goal.res)).size === 1 ? goal.res.fire + '% each' : resText(goal.res)));
    notes.push(...c.notes, ...f.fixes.map((t) => 'Repair: ' + t), ...f.risks);
  } else {
    if (goal && slot === 'jewel') notes.push((worn.length ? 'The jewel that leaves is not saved. Copy it' : 'No worn jewel is saved. Copy the jewel that leaves') + ' first. A gain without it is too high');
    if (d) notes.push('Damage per second ' + d.at20);
    if (OF_COMPANION.test(slot) && ((build.profile || {}).weapons || {}).use === 'extra') { const why = swapScore.figuresNow(C).reasons.damage; if (why) notes.push(why); }
    if (r.unique) verdict = r.isUnique ? 'unique' : 'side';
    else if (there && there.raw !== item.raw && r.grade != null) {
      const was = rate(there, build, phase, slot, needs), up = r.grade - (was.grade || 0);
      verdict = up >= 10 ? 'upgrade' : up <= -10 ? 'skip' : 'side';
      notes.push('In place of ' + there.name, r.grade + '% of the guide item, ' + (was.grade || 0) + '% now');
    } else if (r.grade == null) verdict = power(item, build, slot, {}) > 0 ? 'side' : 'skip';
    else verdict = r.grade >= 70 ? 'good' : r.grade >= 35 ? 'side' : 'skip';
    // The jewel of an open step.
    const s = slot === 'jewel' && openJewels(goal, worn, needs).find((x) => eng.uniqueName(item.name).toLowerCase() === x.name.toLowerCase());
    if (s) { const fits = jewelFits(s, item, true); verdict = fits ? 'unique' : 'side'; notes.unshift(fits ? 'A goal of this build' : 'The goal is ' + s.text); }
  }
  // A base the character cannot wear is a sidegrade at most. With a worn piece the swap names the missing attribute. A base of another defence type is one too,
  // unless the worn piece has another type too.
  const lacks = !hasWorn && needs && needs.ledger ? ledger.swap(needs.ledger, slot, item, 0).breaks.filter((t) => t.startsWith(item.name + ' needs ')) : [];
  notes.unshift(...lacks);
  if ((lacks.length || (fit === 'off' && !(best && baseFit(best.x, build, slot) === 'off'))) && (verdict === 'upgrade' || verdict === 'good')) verdict = 'side';
  const unused = unusedLines(item, build, slot);
  if (unused.length) notes.push('Unused: ' + unused.join(', ') + ((build.open || []).length ? '. No gem data for ' + build.open.join(', ') + ': the type is not known' : ''));
  // Without what makes the item the one of the guide it is no upgrade, except in place of an item that has it not too.
  const lack = keysLeft(item, r.want.keys), had = best ? keysLeft(best.x, r.want.keys).length : there ? keysLeft(there, r.want.keys).length : 0;
  if (lack.length && !goal && !(best && best.own)) { notes.unshift(needText(lack)); if (!had && (verdict === 'upgrade' || verdict === 'good')) verdict = 'side'; }
  const missingMust = !lack.length && r.rows.some((x) => x.must && x.cov < 0.5);
  // A must-have of the guide with a lower roll.
  if (!goal) notes.push(...r.rows.filter((x) => x.must && !FLAG.has(x.key) && x.cov >= 0.5 && x.cov < 0.75).map((x) => 'Must-have under the figure of the guide: ' + x.label + ' ' + x.have + x.unit + ' of ' + x.want + x.unit));
  if (missingMust) notes.push('Missing a must-have mod');
  // What the character lacks to equip it now: the level or an attribute.
  const cannot = cannotEquip(item, level, needs, slot, best ? best.x : null), wait = cannot.length > 0 && (verdict === 'upgrade' || verdict === 'unique') && !missingMust;
  if (verdict === 'upgrade' ? cannot.length > 0 || missingMust || (hasWorn && ((item.req || {}).level || 0) > level) : verdict === 'good' && missingMust) verdict = 'side';
  // A white item of the right type is a crafting base.
  if (item.rarity === 'Normal' && verdict === 'skip' && fit !== 'off') verdict = 'base';
  const matched = r.rows.map((x) => ({ text: FLAG.has(x.key) ? x.label : x.label + ' ' + (x.unit ? x.have + x.unit + ' of ' + x.want + x.unit : x.have + ' of ' + x.want), must: x.must, ok: x.cov >= 0.75 }));
  const out = {
    kind: 'item', verdict, title: item.name, slot, slotLabel: eng.SLOT_LABEL[slot] || slot,
    pctEq, pctTarget: r.grade, matched, notes, total: round(power(item, build, slot, {})), hasEquipped: hasWorn, ...(cannot.length ? { cannot, wait } : null)
  };
  if (best) Object.assign(out, { damage: best.f.damage, damageRange: best.f.damageRange, survival: best.f.survival, trade: best.f.trade && verdict === 'side', breaks: best.f.breaks, fixes: best.f.fixes, left: best.f.left, risks: best.f.risks, against: best.x.name, idx: best.idx, by: best.by, change: best.f.ledger });
  return out;
}

// ---------- every worn item against the guide ----------
// facts: swapScore.contextOf of the worn set.
function rowFor(item, build, phase, slot, needs, idx, facts, place) {
  const r = rate(item, build, phase, slot, needs, place);
  const { stats, unknown } = itemStats(item, build);
  const d = WEAPON_SLOTS.has(asSlot(slot, item)) && !build.noAttack ? dpsOf(item, build) : null;
  const named = (build.uniques || []).find((u) => item.rarity === 'Unique' && isNamed(item, [u])) || null;
  return {
    slot, idx, label: eng.SLOT_LABEL[slot] || slot, empty: false,
    name: item.name, base: item.base, rarity: item.rarity, ilvl: item.itemLevel || 0, corrupted: !!item.corrupted,
    grade: r.grade, miss: r.miss.map((m) => ({ key: m.key, label: m.label, unit: m.unit, have: m.have, want: m.want, must: m.must })),
    guideUnique: uniqueShown(r.want), isGuideUnique: r.isUnique, buildUnique: named, ...((r.lack || []).length ? { lack: r.lack } : {}), ...(slot === 'offhand' && (isArm(item) || stageGear.isArmClass((r.want.at || {}).cls)) ? { noRes: true } : {}), want: wantShown(r.want), other: r.other,
    res: resOf(stats), attrs: attrOf(stats), life: stats.life || 0, ms: stats.ms || 0, unknown,
    fit: baseFit(item, build, slot), baseText: baseText(item), fixes: fixesFor(item, slot), weak: weakRolls(item, build, slot), dead: build.levelKeys && !item.advanced ? unusedLines(item, build, slot) : deadMods(item, build, slot, usedStats(build, r.want.stats), ((listOf(((needs && needs.ledger && needs.ledger.equipped) || {}).weapon)[0] || {}).itemClass), facts),
    dps: d ? d.at20 : null, aps: d ? d.aps : null, power: round(power(item, build, slot, without(needs, item))),
    problems: problemsOf(slot, d, needs), holds: holdsOf(slot, idx, item, needs), dep: depOf(slot, item, needs)
  };
}
// What is wrong with the worn piece itself.
function problemsOf(slot, d, needs) {
  const C = needs && needs.ledger;
  return C && /^(weapon|offhand)$/.test(slot) && d && d.aps && d.aps < C.apsMin - 0.004 ? ['Attack rate ' + d.aps.toFixed(2) + ' is under the minimum of ' + C.apsMin.toFixed(2)] : [];
}
// The limits the worn piece holds: what breaks with the piece off. A replacement has to cover these.
const holdsOf = (slot, idx, item, needs) => (needs && needs.ledger && !/^(?:weapon4|offhand3|weapon3b)/.test(slot) && (slot !== 'weapon3' || needs.ledger.build.profile && needs.ledger.build.profile.weapons && needs.ledger.build.profile.weapons.use === 'extra') ? ledger.swap(needs.ledger, slot, null, idx).breaks : []);
// The dependency the worn piece carries, as text, or null.
function depOf(slot, item, needs) {
  const d = needs && needs.ledger ? ledger.totals(needs.ledger).deps.find((x) => x.slot === slot && x.name === item.name) : null;
  return d ? d.text : null;
}
// places: { ring: [1], jewel: [0, 2] } the places the worn rings and jewels are in, in the order of equipped.ring: [1] for a ring
// in Ring 2 with Ring 1 empty. A list counts for the rings. idx of such a row is its place: 0 is Ring 1. The other slots have
// one place. sockets: jewel sockets taken in the passive tree. A socket with no saved jewel is an empty row.
// A stage with items has a row for each place the guide uses: the second weapon, the other weapon set (slots weapon3, weapon4, offhand3) and each ring.
// place of such a row: the place of the guide it is compared with (ring3, jewel2). search() takes it as place.
// places.other: { weapon, second, offhand } the saved items of the other weapon set, otherSet() of src/character.js.
function check(build, phaseIdx, equipped, needs, places, sockets) {
  const at = Array.isArray(places) ? { ring: places } : places || {}, NAMES = { ring: 'Ring', jewel: 'Jewel' };
  const phase = build.phases[phaseIdx];
  build = forStage(build, phase, needs);
  const goal = goalsOf(build), steps = goalSteps(build, equipped, needs), gives = Object.fromEntries(goalParts(build, equipped, needs).filter((p) => p.gives).map((p) => [p.slot, p.gives]));
  const eq = equipped || {}, all = Object.values(gives); // a resistance that a rune of the goals gives counts for the grade of the other pieces
  if (all.length && needs.res) needs = Object.assign({}, needs, { res: Object.assign({}, needs.res, ...all.map((g) => Object.fromEntries(Object.entries(g).map(([k, n]) => [k, needs.res[k] + n])))) });
  const offhand = Object.values(eng.rolesOf(build)).includes('offhand'), facts = needs && needs.ledger ? swapScore.contextOf(needs.ledger) : null;
  const list = stageGear.placesOf(build, phase), other = at.other || {}, hands = eng.handsOf(build), inStage = (s) => (list ? list.some((x) => x.slot === s) : (phase.gear || {})[s]);
  const slots = SLOT_ORDER.filter((s) => inStage(s) || listOf(eq[s]).length || COMMON.includes(s) || (s === 'offhand' && !list && (offhand || (byProfile(build) && hands.second.length > 0))) || (s === 'weapon3' && !list && byProfile(build) && !!pieceOf(build, s, phase.max || 100)) || (s === 'jewel' && sockets));
  const rows = [];
  for (const slot of slots) {
    const worn = listOf(eq[slot]);
    if (list && /^(?:weapon|offhand|quiver|weapon3|ring)$/.test(slot) && list.some((x) => x.slot === slot)) { rows.push(...placeRows(slot, list.filter((x) => x.slot === slot), worn, { build, phase, needs, facts, other, eq, ring: at.ring, goal })); continue; }
    // The jewels of the guide, one for each worn jewel or empty socket: the worn one with its lines first. NO_PLACE: the guide names no further jewel.
    const jewels = list && slot === 'jewel' ? jewelPlaces(build, phase, list.filter((x) => x.slot === slot), worn) : null, w = jewels ? wants(build, phase, slot, null, NO_PLACE) : wants(build, phase, slot), none = (idx, label) => ({ slot, idx, label, empty: true, target: !!w.lines.length, guideUnique: uniqueShown(w), want: wantShown(w), other: w.other, miss: [], fixes: [], weak: [], grade: null });
    if (slot === 'jewel') {
      const own = at.jewel || worn.map((_, i) => i), here = worn.map((it, i) => Object.assign(rowFor(it, build, phase, slot, needs, i, facts, jewels ? jewels.of[i] : undefined), { target: !!w.lines.length, idx: own[i], label: 'Jewel ' + (own[i] + 1) }, jewels && jewels.of[i] !== NO_PLACE ? { target: true, place: jewels.of[i] } : null));
      for (let k = 0; k < (sockets || 0); k++) if (!own.includes(k)) { const place = jewels && jewels.left.length ? jewels.left.shift() : '', g = place ? wants(build, phase, slot, null, place) : null; here.push(Object.assign(none(k, 'Jewel ' + (k + 1)), g ? { target: true, place, guideUnique: uniqueShown(g), want: g.piece && !g.piece.pick.length ? [g.piece.base.guide] : wantShown(g), other: g.other } : null)); }
      const names = goalJewels(goal, worn, needs), others = here.filter((r) => !r.empty && !jewelSteps(goal).some((s) => jewelFits(s, worn[own.indexOf(r.idx)]))).sort((x, y) => x.power - y.power), open = names.length ? here.find((r) => r.empty) || others[0] || null : null;
      if (open) Object.assign(open, { target: true, goals: names }, open.empty ? { want: names } : null);
      rows.push(...here.sort((x, y) => x.idx - y.idx));
      continue;
    }
    if (!worn.length) { const own = ((goal && goal.keep) || {})[slot]; rows.push(Object.assign(none(0, eng.SLOT_LABEL[slot] || slot), own ? { target: true, want: [own] } : null)); continue; } // the piece the goals keep is worn and not saved
    const set = at[slot] || [], own = worn.map((_, i) => (set[i] == null ? i : set[i])), here = worn.map((it, i) => Object.assign(rowFor(it, build, phase, slot, needs, i, facts), { target: !!w.lines.length, idx: own[i] }, NAMES[slot] ? { label: NAMES[slot] + ' ' + (own[i] + 1) } : null));
    if (slot === 'ring' && worn.length === 1) { const k = own[0] ? 0 : 1; here.push(none(k, 'Ring ' + (k + 1))); }
    rows.push(...here.sort((x, y) => x.idx - y.idx));
  }
  for (const r of rows) {
    if (steps[r.slot] && !r.empty && !r.idx) r.fixes = r.fixes.concat(steps[r.slot]);
    if (gives[r.slot] && !r.empty) r.gives = gives[r.slot];
    if (!r.empty && isKept(goal, r.slot, r.name)) r.keep = true;
    if (goal && !r.empty && r.grade >= SETTLED) r.settled = true;
  }
  return rows;
}

const NO_PLACE = 'none'; // the place of a jewel the guide does not name
// { of: [place of each worn jewel], left: [places no worn jewel has] }. A jewel the stage uses twice has its place twice.
function jewelPlaces(build, phase, list, worn) {
  const left = list.flatMap((x) => Array(x.n).fill(x)), of = worn.map(() => ''), take = (i, at) => { of[i] = at.place; left.splice(left.indexOf(at), 1); };
  for (const fit of [allLines, hasLines]) worn.forEach((x, i) => { const at = of[i] ? null : left.find((y) => fit(x, useful(stageGear.pieceFor(build, y, stageGear.levelAt(phase, 0)), build, phase))); if (at) take(i, at); });
  // A unique with another passive or base takes the place of the one with its name.
  worn.forEach((x, i) => { const at = of[i] || x.rarity !== 'Unique' ? null : left.find((y) => y.item.unique && eng.uniqueName(y.item.name) === eng.uniqueName(x.name)); if (at) take(i, at); });
  worn.forEach((x, i) => { if (of[i]) return; const at = left.find((y) => !y.item.unique) || left[0]; if (at) take(i, at); else of[i] = NO_PLACE; });
  return { of, left: left.map((x) => x.place) };
}
// The rows of a slot the guide has items for at this stage, one for each place. A worn ring stands in its own place and is compared with the ring of the guide
// it comes closest to. The ring of the guide with no worn one stands in the free place.
function placeRows(slot, list, worn, o) {
  const { build, phase, needs, facts } = o;
  const none = (at, idx, label) => { const w = wants(build, phase, slot, null, at.place), own = slot === 'ring' ? null : ((o.goal && o.goal.keep) || {})[slot]; return { slot: slot === 'weapon3' ? at.place : slot, place: at.place, idx, label, empty: true, target: true, guideUnique: uniqueShown(w), want: own ? [own] : wantShown(w), other: w.other, miss: [], fixes: [], weak: [], grade: null }; };
  const full = (at, x, i, idx, label) => Object.assign(rowFor(x, build, phase, slot, needs, i, facts, at.place), { slot: slot === 'weapon3' ? at.place : slot, place: at.place, idx, label, target: true });
  if (slot === 'ring') {
    const place = (i) => (o.ring && o.ring[i] != null ? o.ring[i] : i), { of, left } = ringGoals(build, phase, list, worn);
    const rows = worn.map((x, i) => full(of.get(i) || list[0], x, i, place(i), 'Ring ' + (place(i) + 1))), used = new Set(rows.map((r) => r.idx));
    for (let k = 0; left.length; k++) if (!used.has(k)) rows.push(none(left.shift(), k, list.length > 1 || worn.length ? 'Ring ' + (k + 1) : 'Ring'));
    return rows.sort((a, b) => a.idx - b.idx);
  }
  const key = { weapon3: 'weapon', weapon4: 'second', offhand3: 'offhand', weapon3b: 'weaponB', weapon4b: 'secondB', offhand3b: 'offhandB' };
  const rows = list.map((at) => { const x = slot !== 'weapon3' ? worn[0] : at.place === 'weapon3' ? worn.find((y) => isArm(y)) || fresh(o.other.weapon) : listOf(o.eq[at.place])[0] || fresh(o.other[key[at.place]]) || (at.place === 'offhand3' ? worn.find((y) => !isArm(y)) : null); return x ? full(at, x, 0, 0, slot === 'offhand' && stageGear.isArmClass(at.cls) && !isArm(x) ? at.label.replace(/^Second weapon/, 'Off-hand') : at.label) : none(at, 0, at.label); }); // a shield in the place of a second weapon
  return rows;
}

// ---------- which slot to upgrade first ----------
// needs: { res: {fire, cold, lightning, chaos} | null, resFrom: 'panel' | 'estimate', attrs: { have, need, flex } | null }
// A resistance or attribute the character is short on goes to the two worn pieces that give least of it. The
// build's uniques are left out. A need from an estimate counts half: jewels and charms are not in the estimate.
// needs.ledger adds the attack rate minimum, Spirit and charm slots.
// open: openOf(), what the character panel did not give. A total that is an estimate changes no place in the order: the row keeps the line to look for with "(estimate)",
// its reason comes after the others, and the total stands in unread of the result in place of short. That goes for each resistance without a figure of the panel, and while none has one
// for the attributes and the charm slots too. The panel does not show the charm slots, so these are not in unread. Attribute totals that the player typed count in full.
// Result: { order: [{ slot, idx, label, name, score, why, look, fixes, keep }], short: [text], from, nodes, unread: [text] }. keep: the goals of the build keep the piece. It has
// steps of its own (fixes) and nothing to look for.
// nodes: attributes that attribute nodes of the tree can give, see nodeFix. They are no reason to change a piece, and neither is a resistance that a rune of the goals gives.
// A need the user typed, a need of a gem (Charged Slash level 20), or the figure of the guide.
const underText = (needs, k) => {
  const w = wornNeeds(needs).filter((q) => q.k === k && q.need > ((needs.attrs || {}).need || {})[k]).sort((a, b) => b.need - a.need)[0];
  if (w) return ' under the need of ' + w.why;
  const n = needs.ledger && needs.ledger.need[k];
  return needs.needFrom === 'set' && !(n && n.from !== 'set') ? ' under what the gems need' : n && n.from === 'gem' ? ' under the need of ' + n.why : ' under the guide figure';
};
// A build with goals buys the goals first. A worn piece from this percent of the guide's item on waits, when the character is short of nothing it can give.
const SETTLED = 75;
// From this percent on a piece is as good as the guide's item. A single missing line, such as Flask life recovery, is no reason to look for another one.
const FULL = 90;
const SPIRIT_SLOTS = new Set(['body', 'amulet']);
// Missing attributes that nodes of the other attributes cover: [{ to, have, need, n, from: [{ key, n }], check }]. A node gives 5. Only with a known split of
// the nodes. The other attributes stay at their need, the need of the worn items included. check: a gem with no known level needs more than the rest leaves from this level on, or ''.
function nodeFix(needs) {
  const A = needs && needs.attrs, out = [];
  if (!A || A.known === false || (!A.use && !needs.loose) || !A.have) return out;
  const want = Object.fromEntries(ATTR.map((k) => [k, needOf(needs, k)]));
  // A scan with no split (scanFit): each attribute can have all of the passives, together not more than were taken.
  let room = A.use ? Infinity : A.count || 0;
  const nodes = A.use ? Object.assign({}, A.use) : Object.fromEntries(ATTR.map((k) => [k, room])), have = Object.assign({}, A.have);
  for (const k of ATTR) {
    const n = Math.ceil((want[k] - mostOf(A, k)) / 5), from = {}, open = [];
    if (!(n > 0) || n > room) continue;
    let left = n;
    const take = (floor, j, x) => { const c = Math.max(0, Math.min(left, nodes[j] - (from[j] || 0), Math.floor((have[j] - 5 * (from[j] || 0) - floor) / 5))); if (c) { from[j] = (from[j] || 0) + c; left -= c; if (x) open.push(x); } };
    const others = ATTR.filter((j) => j !== k).map((j) => ({ j, x: needs.ledger ? openNeed(needs.ledger, j, have[j]) : null })).sort((p, q) => have[q.j] - want[q.j] - have[p.j] + want[p.j]);
    for (const { j, x } of others) take(Math.max(want[j], x ? x.need : 0), j, null);
    for (const { j, x } of others) take(want[j], j, x);
    if (left > 0) continue;
    for (const j of Object.keys(from)) { nodes[j] -= from[j]; have[j] -= 5 * from[j]; }
    room -= n;
    out.push({ to: k, have: round(A.have[k]), need: want[k], n, ...(A.use ? null : { guess: true }), from: Object.entries(from).map(([key, c]) => ({ key, n: c })), check: open.map((x) => ledger.shown(x.gems[0]) + (x.gems.length > 1 ? ' and ' + (x.gems.length - 1) + ' more' : '') + ' under gem level ' + x.level).join(', ') });
  }
  return out;
}
const OTHER_ROWS = new Set(['weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b']); // rows of the other weapon set: their attributes do not count in the main set
const RES_SLOTS = new Set(['offhand', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring']); // slots that can have a resistance
// The level of the character sets the best roll of a resistance: 15% at level 15, 45% from level 82.
const resAsk = (needs) => Math.min(RES_ASK, stageGear.resTop(levelIn(needs))), levelIn = (needs) => ((needs && needs.ledger) || {}).level || 100;
const CAMPAIGN = 65; // under it a piece of the guide is not replaced for a missing resistance
const GUESS = ' (estimate)';
// The resistances without a figure of the panel: [element], all three with no scan and after a change of the gear or the passives. null: every one was read.
function openOf(needs) {
  const res = needs && needs.resFrom === 'panel' ? ELE.filter((e) => (needs.resOpen || []).includes(e)) : ELE;
  return res.length ? res : null;
}
function plan(rows, needs, open) {
  const worn = rows.filter((r) => !r.empty);
  const add = new Map(); // row -> { score, why, look }
  const bump = (r, score, why, look, est) => { const x = add.get(r) || { score: 0, why: [], look: [], guess: [] }; x.score += est ? 0 : score; (est ? x.guess : x.why).push(why + (est ? GUESS : '')); x.look.push(look + (est ? GUESS : '')); add.set(r, x); };
  const short = [], guess = [], nodes = nodeFix(needs), given = (e) => rows.reduce((n, r) => n + ((r.gives || {})[e] || 0), 0);
  const free = (r) => !r.isGuideUnique && !r.buildUnique && !r.keep; // a kept piece is no piece to change
  if (needs && needs.res) {
    const soft = needs.resFrom !== 'panel' ? 0.5 : 1;
    for (const e of ELE) {
      const est = !!open && open.includes(e);
      const gap = CAP - needs.res[e] - given(e), name = labelOf('res_' + e), lack = name + ' ' + round(needs.res[e]) + '% of ' + CAP + '%';
      if (est && needs.res[e] < CAP) guess.push(lack);
      if (!(gap > 0)) continue;
      if (!est) short.push(lack);
      worn.filter((r) => RES_SLOTS.has(r.slot) && !r.noRes && free(r) && !(r.grade >= SETTLED && levelIn(needs) < CAMPAIGN)).sort((x, y) => x.res[e] - y.res[e] || (x.grade == null ? 100 : x.grade) - (y.grade == null ? 100 : y.grade)).slice(0, 2)
        .forEach((r, i) => bump(r, Math.min(gap, 40) * 0.8 * soft * (i ? 0.5 : 1), name + ' is ' + round(needs.res[e]) + '% of ' + CAP + '%', name + ' ' + Math.min(resAsk(needs), Math.ceil(gap) + r.res[e]) + '% or more', est));
    }
  }
  if (needs && needs.attrs) {
    const soft = needs.attrFrom !== 'panel' ? 0.5 : 1, est = !!open && needs.resFrom !== 'panel' && !sureAttrs(needs);
    for (const k of ATTR) {
      const need = needOf(needs, k), gap = need - mostOf(needs.attrs, k), known = needs.attrs.known !== false;
      if (!(gap > 0) || nodes.some((x) => x.to === k)) continue;
      (est ? guess : short).push(labelOf(k) + ' ' + (known ? round(needs.attrs.have[k] || 0) : round(needs.attrs.high[k]) + ' at most') + ' of ' + need);
      worn.filter((r) => !OTHER_ROWS.has(r.slot) && !WEAPON_SLOTS.has(r.slot) && !r.noRes && r.slot !== 'jewel' && free(r)).sort((x, y) => x.attrs[k] - y.attrs[k] || (x.grade == null ? 100 : x.grade) - (y.grade == null ? 100 : y.grade)).slice(0, 2)
        .forEach((r, i) => bump(r, Math.min(20, gap) * soft * (i ? 0.5 : 1), labelOf(k) + ' is ' + gap + (known ? '' : ' or more') + underText(needs, k), labelOf(k) + ' +' + gap + ' or more', est));
    }
  }
  for (const r of worn) for (const t of r.problems || []) { short.push(t); bump(r, 25, t, 'Attacks per second ' + needs.ledger.apsMin.toFixed(2) + ' or more'); }
  if (needs && needs.ledger) {
    const t = ledger.totals(needs.ledger), sp = t.spirit;
    if (sp && sp.reserved != null && t.from.reserved === 'panel' && sp.free < 0) {
      short.push('Spirit ' + sp.total + ' of ' + sp.reserved + ' reserved');
      worn.filter((r) => SPIRIT_SLOTS.has(r.slot) && free(r)).forEach((r) => bump(r, 15, 'Spirit is ' + -sp.free + ' under what is reserved', 'Spirit +' + -sp.free + ' or more'));
    }
    if (t.charmSlots != null && t.charms > t.charmSlots) {
      const est = !!open && needs.resFrom !== 'panel';
      if (!est) short.push('Charm slots ' + t.charmSlots + ' for ' + t.charms + ' charms');
      worn.filter((r) => r.slot === 'belt').forEach((r) => bump(r, 15, 'Charm slots: ' + t.charmSlots + ' for ' + t.charms + ' charms', 'Charm slots', est));
    }
  }
  const order = [];
  for (const g of rows) {
    let score = 0; const why = [], look = [];
    if (g.empty) {
      if (g.target) order.push({ slot: g.slot, idx: g.idx, label: g.label, name: '', score: 12, why: 'No worn item saved', look: g.want.slice(0, 4), fixes: [], ...(g.place ? { place: g.place } : {}) });
      continue;
    }
    const x = add.get(g);
    if (x) { score += x.score; why.push(...x.why); look.push(...x.look); }
    if (g.guideUnique && !g.isGuideUnique) { score += 12; why.push('The guide uses ' + g.guideUnique); look.unshift(g.guideUnique); }
    if (g.grade != null && !g.guideUnique) {
      score += (100 - g.grade) * 0.6;
      if (g.grade < 75) why.push(g.grade + '% of the guide item');
    }
    // The single resistances the row names. A total they reach together is not named.
    const keys = new Map(), miss = (m) => { const t = FLAG.has(m.key) ? labelOf(m.key) : labelOf(m.key) + ' ' + put(m.key, m.want) + (m.have ? ' (worn ' + put(m.key, m.have) + ')' : ''); keys.set(t, m.key); return t; }; // keys: line of the row -> its stat
    const singles = () => ELE.reduce((n, e) => n + +((look.map((t) => t.startsWith(labelOf('res_' + e) + ' ') && / (\d+)%/.exec(t)).find(Boolean) || [])[1] || 0), 0);
    for (const m of g.grade >= FULL ? [] : g.miss.slice(0, 3)) if (!look.some((t) => t.startsWith(labelOf(m.key) + ' '))) if (m.key !== 'res_ele' || m.want > singles()) look.push(miss(m));
    if (g.grade == null && !g.guideUnique) score += g.miss.length * 8;
    if (g.dead && g.dead.length) { score += Math.min(24, g.dead.length * 8); why.push('Unused line' + (g.dead.length > 1 ? 's' : '') + ': ' + g.dead.join(', ')); }
    if (g.weak.length) {
      score += Math.min(20, g.weak.reduce((s, w) => s + Math.min(6, w.tier - 1) * 1.5, 0));
      why.push('Weak line' + (g.weak.length > 1 ? 's' : '') + ': ' + g.weak.slice(0, 3).map((w) => w.label + ' (tier ' + w.tier + ')').join(', '));
    }
    if (g.fit === 'off' && !g.buildUnique && !g.isGuideUnique) { score += g.slot === 'body' ? 15 : 6; why.push('Base is ' + g.baseText); }
    if (g.goals) look.push(...g.goals);
    if (g.dep) why.unshift(g.dep);
    if (g.keep) why.unshift('The goals of this build keep it');
    if (g.buildUnique || g.isGuideUnique || g.dep || g.keep || (g.goals && g.goals.length)) score *= 0.3; // a unique the build names stays, and so does a dependency. A jewel of the goals is a step of its own
    else if (g.settled && !(x && x.score)) score *= 0.6;
    order.push({ slot: g.slot, idx: g.idx, label: g.label, name: g.name, score: round(score), why: [...new Set(why.concat(x ? x.guess : []))].slice(0, 3).join('. '), look: g.keep ? [] : [...new Set(look)].slice(0, 4), fixes: g.fixes, ...(g.place ? { place: g.place } : {}), ...(g.keep ? { keep: true } : {}) });
    const named = order[order.length - 1].look.slice(0, NAMED).filter((t) => keys.has(t)).map((t) => keys.get(t));
    if (named.length) order[order.length - 1].named = named;
  }
  order.sort((p, q) => q.score - p.score);
  return { order, short, from: needs ? (needs.resFrom || needs.attrFrom || null) : null, nodes, ...(open ? { unread: guess } : null) };
}

// ---------- trade site search for one slot ----------
const P = 'pseudo.pseudo_total_';
const STAT_ID = {
  life: P + 'life', res_ele: P + 'elemental_resistance', res_fire: P + 'fire_resistance', res_cold: P + 'cold_resistance', res_lightning: P + 'lightning_resistance',
  res_chaos: P + 'chaos_resistance', str: P + 'strength', dex: P + 'dexterity', int: P + 'intelligence',
  mana: 'explicit.stat_1050105434', spirit: 'explicit.stat_3981240776', ms: 'explicit.stat_2250533757',
  lvl_melee: 'explicit.stat_9187492', lvl_attack: 'explicit.stat_3035140377', lvl_projectile: 'explicit.stat_1202301673', lvl_spell: 'explicit.stat_124131830', lvl_minion: 'explicit.stat_2162097452',
  crit_chance: 'explicit.stat_587431675', crit_dmg: 'explicit.stat_3556824919', attack_speed: 'explicit.stat_681332047', skill_speed: 'explicit.stat_970213192',
  rarity: 'explicit.stat_3917489142', accuracy: 'explicit.stat_803737631', flat_phys: 'explicit.stat_3032590688', flat_fire: 'explicit.stat_1573130764',
  flat_cold: 'explicit.stat_4067062424', flat_lightning: 'explicit.stat_1754445556', arm_ele: 'explicit.stat_3362812763', life_regen: 'explicit.stat_3325883026',
  charm_slots: 'implicit.stat_1416292992', // "Has # Charm Slots" of a belt, as in the listings of 2026-12-24
  spell_dmg: 'explicit.stat_2974417149', spell_more: 'explicit.stat_2886964002', spell_more_fire: 'explicit.stat_2819922232', spell_more_cold: 'explicit.stat_1545988421', spell_more_phys: 'explicit.stat_3353271318',
  cast_speed: 'explicit.stat_2891184298', crit_spell: 'explicit.stat_737908626', crit_spell_dmg: 'explicit.stat_274716455', lvl_all: 'explicit.stat_4283407333',
  lvl_spell_fire: 'explicit.stat_591105508', lvl_spell_cold: 'explicit.stat_2254480358', lvl_spell_lightning: 'explicit.stat_1545858329', lvl_spell_chaos: 'explicit.stat_4226189338', lvl_spell_phys: 'explicit.stat_1600707273',
  'lvl_named:Fire': 'explicit.stat_599749213', 'lvl_named:Cold': 'explicit.stat_1078455967', 'lvl_named:Lightning': 'explicit.stat_1147690586', 'lvl_named:Chaos': 'explicit.stat_67169579', 'lvl_named:Elemental': 'explicit.stat_2901213448',
  minion_dmg: 'explicit.stat_1589917703', minion_life: 'explicit.stat_770672621', minion_speed: 'explicit.stat_3091578504', minion_res: 'explicit.stat_1423639565', ally_dmg: 'explicit.stat_1798257884',
  bow_dmg: 'explicit.stat_1241625305', proj_dmg: 'explicit.stat_1839076647', proj_speed: 'explicit.stat_3759663284', arrows: 'explicit.stat_3885405204', arrow_chance: 'explicit.stat_2463230181',
  arm_flat: 'explicit.stat_3484657501', mana_regen: 'explicit.stat_789117908', stun: 'explicit.stat_915769802', flask_life: 'explicit.stat_51994685', deflect: 'explicit.stat_3033371881', life_kill: 'explicit.stat_2023107756'
};
const LEVEL_ID = { melee: 'lvl_melee', ranged: 'lvl_projectile', spell: 'lvl_spell', minion: 'lvl_minion' };
const five = (n) => Math.max(5, Math.floor(n / 5) * 5);
// o: { league, build, phase, slot, level, worn (the item to replace, or null), needs, apsMin (attack rate minimum of a
// weapon; from needs.ledger, the build setting or ledger.apsDefault when it is not given) }
// The weapon of a spell or minion build is searched by the guide's lines, as the other slots.
// The search keeps what the worn piece gives that the character needs (life, resistances up to the cap, attributes
// the gems need, movement speed on boots, damage and attack rate on a weapon) and asks for some of the guide's
// other stats. Result: { url, text, body, asks, warn }. asks: the filters, one text for each: ['Strength 23 or more']. warn: what a replacement of this
// piece breaks, and the part of a need the filters do not ask for, or null. Listings are instant buyout, cheapest first.
const NAMED = 2; // the lines of a row that stand in its step ("Look for: ...")
const RES_ASK = 45, ATTR_ASK = 40; // the most a search asks of one piece: about one top modifier
// A character that levels: few listings of its level have many certain lines. The part of the listings with a line at a lowest roll is an estimate.
const LEVELS = 65, ANY_PART = 0.25, RARE_PART = 0.1, ENOUGH = 0.004; // ENOUGH: under this part of the listings a search counts as empty
const FIRM = /^(?:str|dex|int|spirit|ms|charm_slots)$/; // what a gem, a skill or a charm of now needs, and Movement Speed: these stay required
function shareOf(x, cls, level) {
  const top = reachOf(cls, x.key, level) * 1.3, base = /^(?:lvl_|spirit|rarity)/.test(x.key) ? RARE_PART : ANY_PART; // reachOf: the lowest roll of the best tier. Its highest one is about 1.3 times that
  return isFinite(top) && top > 0 ? base * Math.max(0.1, Math.min(1, (top - x.min + 1) / top)) : base;
}
// The part of the listings with at least n of the lines.
function shareWith(parts, n) {
  let odds = [1]; for (const p of parts) odds = odds.concat(0).map((v, i) => v * (1 - p) + (i ? odds[i - 1] : 0) * p);
  return odds.slice(n).reduce((t, v) => t + v, 0);
}
// How many of the lines a search of this level asks for: { n, soft: the lines of which n will do }. null: it can ask for all of them.
// named: the search is for one base. Few of a base are listed while a character levels.
const NAMED_PART = 0.05, NAMED_LEVEL = 60;
function thinned(took, cls, level, named) {
  if (!(level > 0 && level < LEVELS)) return null;
  const firm = took.filter((x) => FIRM.test(x.key)), soft = took.filter((x) => !firm.includes(x)), part = (l) => l.map((x) => shareOf(x, cls, level)), base = part(firm).reduce((t, p) => t * p, named ? NAMED_PART : 1), of = part(soft);
  if (soft.length < 2 || base * shareWith(of, soft.length) >= ENOUGH) return null;
  const count = (list) => { const p = part(list); let n = Math.min(list.length, soft.length - 1); while (n > 1 && base * shareWith(p, n) < ENOUGH) n--; return n; };
  return { n: count(soft), soft, count };
}
const heaviest = (stats, build) => Object.entries(stats).map(([k, v]) => [k, v, weightOf(build, k) * v]).filter((x) => x[2] > 0).sort((x, y) => y[2] - x[2]); // [[key, value, weight]]
// The trade category of an item class of the guide.
const categoryOfClass = (cls, slot) => (/^(?:weapon|offhand|quiver|weapon3)$/.test(slot) ? tradeLink.categoryFor('weapon', { weaponClasses: { [cls]: 'weapon' } }) : tradeLink.categoryFor(slot, {}));
// The trade category of a slot. Two weapons of one class: the off hand has the category of its own class. A jewel has no entry in tradeLink.js.
function categoryAt(build, slot, worn, phase) {
  if (slot === 'jewel') return 'jewel';
  const H = slot === 'offhand' && !Object.values(eng.rolesOf(build)).includes('offhand') ? eng.handsOf(build).second : [], c = worn && H.includes(worn.itemClass) ? worn.itemClass : H[0];
  return tradeLink.categoryFor(c ? 'weapon' : slot, build, c || (worn && worn.itemClass), phase);
}
const kindAt = (slot, cat) => (/^(?:weapon|offhand|weapon3)$/.test(slot) ? (/^weapon\./.test(cat || '') || (!cat && slot !== 'offhand') ? 'weapon' : 'offhand') : slot); // the slot a search counts as: a weapon in the off hand is a weapon, a shield of the other weapon set is an off hand
// The stat numbers of the profile for the lines of a slot: { key: [id] }. {} for a build whose guide decides. The totals of STAT_ID (Life, resistances,
// attributes) stay: they count every line of the item.
function idsAt(build, slot, level) {
  const p = byProfile(build) ? pieceOf(build, slot, level) : null, out = {};
  if (p && !p.ids) p.ids = Object.fromEntries(p.lines.flatMap((l) => l.parts).filter((x) => x.ids.length && x.key).map((x) => [x.key, x.ids]).reverse());
  return p ? p.ids : out;
}
const idsOf = (piece) => Object.fromEntries(piece.pick.flatMap((l) => l.parts).filter((x) => x.ids.length && x.key && x.stats.length === 1).map((x) => [x.key, x.ids]).reverse());
// The place of a stage a slot search is for, or null.
function searchPlace(build, phase, o, slot, worn) {
  const list = phase && stageGear.placesOf(build, phase);
  if (!list) return null;
  if (o.place || slot !== o.slot) return list.find((x) => x.place === (o.place || o.slot)) || null;
  const row = o.asked && o.asked.place && list.find((x) => x.place === o.asked.place && x.slot === slot); // the guide item the row of the table shows
  if (row) return row;
  return worn ? placeFor(build, phase, slot, worn) : slot === 'ring' && o.idx ? list.find((x) => x.slot === slot && x.idx === o.idx) || placeFor(build, phase, slot) : placeFor(build, phase, slot);
}
const idOf = (key, own) => (/^pseudo\./.test(STAT_ID[key] || '') || !own[key] ? [STAT_ID[key]].filter(Boolean) : own[key]);
// The most a search asks of a line the row names: the lowest roll of the best tier at this level. Infinity: the tiers are not known.
const REQ_MOST = 200; // no item asks for more of an attribute
const NO_REQ = /^(?:ring|amulet|belt|quiver|jewel)/; // no copied piece of these classes asks for an attribute (more than 590 pieces)
const reqTop = (level) => level * 2 + 10; // no armour piece of a level asks for more of an attribute: the highest of 97 copied pieces was 2 x level - 1
// What the character can equip, as filters of the trade site: its level and its attributes without the piece that comes off. text: the attributes as a line.
// named: the search is for one unique. Its requirements are fixed, so they are named and hide no listing.
function reqFilters(needs, slot, worn, weapon, level, named) {
  const lim = canUse.itemLimits(needs, slot, worn, weapon), keys = lim && !NO_REQ.test(slot) ? ATTR.filter((k) => lim[k] != null && lim[k] < REQ_MOST && !(level && !weapon && !named && lim[k] >= reqTop(level))) : [];
  return { filters: Object.assign(level ? { lvl: { max: level } } : {}, named ? null : Object.fromEntries(keys.map((k) => [k, { max: lim[k] }]))), text: keys.length ? (named ? 'Not in the search: the character can equip ' : 'Requirements up to ') + keys.map((k) => labelOf(k) + ' ' + lim[k]).join(', ') : '' };
}
const reachMaps = new Map();
function reachOf(cls, key, level) {
  if (!reachMaps.has(cls)) {
    const out = new Map();
    for (const type of Object.keys(craftData.data().bases)) if (classOfType(type) === cls) for (const m of craftData.pool(type)) if (m.side !== 'c') for (const t of m.tiers || []) {
      let i = 0;
      for (const s of eng.statsFromLine(m.name.replace(/#/g, () => ((t.r || [])[i++] || [0])[0]))) out.set(s.key, (out.get(s.key) || []).concat([[t.lvl, s.value]]));
    }
    reachMaps.set(cls, out);
  }
  const list = (reachMaps.get(cls).get(key) || []).filter(([lvl, v]) => lvl <= (level || 100) && v > 0);
  return list.length ? Math.max(...list.map((x) => x[1])) : Infinity;
}
// The stats of a piece without the part a catalyst adds: a listing has none, and the same catalyst works on it.
const bareStats = (item, build) => itemStats(Object.assign({}, item, { mods: (item.mods || []).map((m) => (m.raise ? Object.assign({}, m, { text: m.shownText || m.text }) : m)) }), build).stats;
// The side of each stat key on an item class: 's' suffix, 'p' prefix, 'ps' both.
const sideMaps = new Map(), SUFFIXES = 3, PREFIXES = 3; // suffixes and prefixes an item can have
function sidesOf(cls) {
  if (!sideMaps.has(cls)) {
    const out = new Map();
    for (const type of Object.keys(craftData.data().bases)) if (classOfType(type) === cls) for (const m of craftData.pool(type)) if (m.side !== 'c') for (const s of eng.statsFromLine(m.name.replace(/#/g, '10'))) if (!(out.get(s.key) || '').includes(m.side)) out.set(s.key, [out.get(s.key) || '', m.side].sort().join(''));
    sideMaps.set(cls, out);
  }
  return sideMaps.get(cls);
}
// What the row of a place names for its next piece: { ele: the elements, total: the figure for the three together, 0 without one, place: the guide item the row is
// compared with, named: the stats of the guide item in its step }. plan: the result of plan(). fix: the resistance step, { el, slot, idx }.
function askedIn(plan, slot, idx, fix) {
  const x = ((plan && plan.order) || []).find((y) => y.slot === slot && y.idx === (idx || 0)), look = (x && x.look) || [], of = (k) => look.find((t) => t.startsWith(labelOf(k) + ' ')) || '', here = fix && fix.slot === slot && (fix.idx || 0) === (idx || 0);
  return { ele: ELE.filter((e) => of('res_' + e) || (here && fix.el === e)), total: +(/ (\d+)%/.exec(of('res_ele')) || [])[1] || 0, place: (x && x.place) || '', named: (x && x.named) || [] };
}
// A stage with items: the class of the guide item of the place counts. slot can be a place of the other weapon set (weapon4, offhand3). idx: the place of a ring,
// it counts when no ring is worn there: else the ring of the guide counts that the worn one comes closest to.
// asked: askedIn() of the row. A resistance it does not name is asked with the figure of the worn piece at most. Without asked every short resistance is asked in full.
function search(o) {
  const { phase, level, needs } = o, build = forStage(o.build, phase, needs), slot = /^(?:weapon4|offhand3|weapon3b)/.test(o.slot) ? 'weapon3' : o.slot;
  const at = searchPlace(build, phase, o, slot, o.worn), worn = o.worn || null, cat = (at && at.cls && categoryOfClass(at.cls, slot)) || categoryAt(build, slot, worn, phase) || (slot === 'offhand' && worn && !isArm(worn) ? categoryOfClass(worn.itemClass, slot) : null), kind = kindAt(slot, cat);
  const w = at ? wants(build, phase, slot, null, at.place) : wants(build, phase, slot, kind === 'weapon' && slot === 'offhand' ? { itemClass: classAt(build, slot) } : null), own = at && w.piece ? idsOf(w.piece) : idsAt(build, slot, level);
  const said = [], asks = [];
  let none = ''; // why the page can be empty
  // One filter: in the line of the search, and as a text of its own.
  const say = (label, min) => { said.push(label + ' ' + min + '+'); asks.push(label.charAt(0).toUpperCase() + label.slice(1) + ' ' + min + ' or more'); };
  const cls = (at && at.cls) || (worn && worn.itemClass) || PIECE_CLASS[slot], named = o.asked && o.asked.named && !w.unique ? o.asked.named.filter((k) => w.stats[k] > 0) : [];
  const nameAsk = (k) => (named.includes(k) ? Math.max(1, Math.floor(Math.min(w.stats[k], reachOf(cls, k, level)))) : 0); // what the row asks of a stat, 0 for one it does not name
  const unasked = (used) => { for (const k of named) if (k !== 'res_ele' && !used(k)) warns.push(labelOf(k) + ' is not in the search'); };
  const C = (needs && needs.ledger) || null;
  const warns = [worn ? depOf(slot, worn, needs) : null, worn && isKept(goalsOf(build), slot, worn.name) ? 'The goals of this build keep ' + worn.name : null].filter(Boolean);
  // The part of an attribute of the worn piece that the search does not ask for.
  const less = (k, has, ask) => { if (has - Math.max(0, ask) >= 10) warns.push('The worn piece gives ' + round(has) + ' ' + labelOf(k) + ', the search asks for ' + Math.max(0, ask) + '. A gem the guide does not name is not counted'); };
  const query = { status: { option: 'securable' }, stats: [], filters: {} };
  const site = () => { // the filters of every search: class, rarity, level, attributes
    const tf = {};
    if (cat) tf.category = { option: cat };
    if (!query.name) tf.rarity = { option: 'nonunique' };
    if (Object.keys(tf).length) query.filters.type_filters = { filters: tf };
    const req = reqFilters(needs, slot, worn, WEAPON_SLOTS.has(kind), level, !!query.name);
    if (Object.keys(req.filters).length) query.filters.req_filters = { filters: req.filters };
    return req;
  };
  const tooBig = (stats) => craftSize.sizeOf({ query: { stats, filters: query.filters } }) > craftSize.LIMIT, unread = []; // unread: lines the search has no room for
  const done = (text) => {
    const req = site();
    if (unread.length) warns.push('No room in the search. Look for it on the item: ' + unread.join(', '));
    const body = { query, sort: { price: 'asc' } }, warn = warns.join('. ') || null;
    return { url: tradeLink.urlFor(o.league, body), text: text + (warn ? '. ' + warn : ''), body, asks: asks.concat(level ? 'Level ' + level + ' or lower' : [], req.text || []), warn, none };
  };
  if (w.unique && !(worn && worn.rarity === 'Unique' && eng.uniqueName(worn.name).toLowerCase() === w.unique.toLowerCase() && !keysLeft(worn, w.keys).length)) {
    uniqueQuery(query, w.unique, w.keys);
    asks.push(uniqueShown(w));
    return done('The guide\'s unique: ' + uniqueShown(w));
  }
  // What makes the item the one of the guide: the base with its skill, a trigger, a line for a skill.
  const grants = w.piece && w.piece.grant, keyLines = w.piece && !w.unique ? w.piece.pick.filter((l) => l.key && l.parts[0].ids.length) : [], keyFilters = keyLines.map((l) => ({ id: l.parts[0].ids[0] }));
  if (grants) { query.type = w.piece.base.name; said.push(w.piece.base.name); asks.push(w.piece.base.name + ' (grants ' + grants + ')'); }
  for (const l of keyLines) { said.push(bare(l.text)); asks.push(l.guide); }
  if (WEAPON_SLOTS.has(kind) && !build.levelKeys && !build.noAttack) {
    const d = worn ? dpsOf(worn, build) : null;
    const ef = {}, aps = o.apsMin || (C && C.apsMin) || (build.settings || {}).weaponApsMin || ledger.apsDefault(build, phase);
    if (d) { ef.dps = { min: Math.ceil(d.at20 * 1.05) }; say('damage per second', ef.dps.min); }
    if (aps) { ef.aps = { min: aps }; say('attacks per second', ef.aps.min.toFixed(2)); }
    const st = worn ? itemStats(worn, build).stats : {}, lv = (st.lvl_attack || 0) + (st.lvl_melee || 0) + (st.lvl_all || 0);
    if (Object.keys(ef).length) query.filters.equipment_filters = { filters: ef };
    // Attributes the worn weapon gives and the gems need.
    const held = worn ? without(needs, worn, true) : {}, wa = attrOf(st), filters = keyFilters.slice(), used = new Set(ATTR);
    if (held.attrs) for (const k of ATTR) {
      const gap = Math.ceil(floorOf(needs, k, worn) - (held.attrs.have[k] || 0)), ask = Math.max(sureAttrs(needs) ? gap : Math.min(gap, wa[k]), nameAsk(k));
      less(k, wa[k], ask);
      if (!(ask > 0) || !(wa[k] > 0 || nameAsk(k))) continue;
      filters.push({ id: STAT_ID[k], value: { min: Math.min(ATTR_ASK, ask) } });
      say(labelOf(k).toLowerCase(), Math.min(ATTR_ASK, ask));
      if (ask > ATTR_ASK) warns.push(labelOf(k) + ': ' + ask + ' needed from this piece, the search asks for ' + ATTR_ASK);
    }
    // The lines the step of the row names.
    const groups = [];
    for (const k of named) {
      const ids = k === 'lvl_skill' ? [] : idOf(k, own), min = nameAsk(k), f = ids.map((id) => ({ id, value: { min } }));
      if (!ids.length || (ATTR.includes(k) ? filters.some((x) => x.id === STAT_ID[k]) : used.has(k))) continue;
      used.add(k);
      if (f.length > 1) groups.push({ type: 'count', value: { min: 1 }, filters: f }); else filters.push(...f);
      say(labelOf(k).toLowerCase(), min);
    }
    unasked((k) => k === 'lvl_skill' || (ATTR.includes(k) ? filters.some((f) => f.id === STAT_ID[k]) : used.has(k)));
    query.stats.push({ type: 'and', filters }, ...groups);
    // A build with the lines of its profile: two of them, at a part of the lowest roll worth a buy.
    if (at ? !d : byProfile(build)) {
      const some = [], per = [], mark = asks.length, n = said.length; // per: the filters of each line
      for (const [k, v] of heaviest(w.stats, build).slice(0, 5)) for (const [j, min] of k === 'lvl_skill' ? Object.entries(w.levels).map(([x, y]) => [x, Math.max(1, y - 1)]) : [[k, partial(v)]]) if (!used.has(j)) { const ids = idOf(j, own); used.add(j); ids.forEach((id) => some.push({ id, value: { min } })); if (ids.length) { say(labelOf(j).toLowerCase(), min); per.push(ids.length); } }
      site();
      const whole = per.length;
      while (per.length && (tooBig(query.stats.concat({ type: 'count', filters: some })) || (per.length < whole && per.length < 2))) { some.splice(-per.pop()); asks.pop(); said.pop(); } // the heaviest stand first
      const min = Math.min(per.length < whole ? per.length - 1 : 2, 2, asks.length - mark);
      if (min) { query.stats.push({ type: 'count', value: { min }, filters: some }); if (asks.length - mark > min) { asks.splice(mark, asks.length, min + ' of these: ' + asks.slice(mark).join(', ')); said.splice(n, said.length, min + ' of: ' + said.slice(n).join(', ')); } }
    }
    // Skill levels of the worn weapon are worth damage. A weapon with none has to make up for them.
    if (d && C && lv) said.push('a weapon without the +' + lv + ' skill levels needs damage per second ' + Math.ceil(d.at20 * swapScore.levelWorth(C, lv)) + '+ (estimate)');
    return done(said.length ? 'Search: ' + said.join(', ') : 'Search: the weapon class of the build');
  }
  const must = keyFilters.slice(), some = [], took = [], free = [], loose = []; // loose: the lines of some, { key, min, n: filters }
  // took and free: what stands in must and in some, for the limit of the suffixes
  const used = new Set(must.map((f) => f.id)), sides = sidesOf((at && at.cls) || (worn && worn.itemClass) || PIECE_CLASS[slot]), ofSuffix = (key) => sides.get(key === 'res_ele' ? 'res_fire' : key) === 's'; // an empty hand with no place in the stage has no class: no line counts as a suffix there
  const ws = worn ? itemStats(worn, build).stats : {};
  const wf = fold(ws, asSlot(slot, worn), build), wb = worn ? bareStats(worn, build) : {}, bf = fold(wb, asSlot(slot, worn), build); // wb and bf: without the catalyst
  const sure = sureAttrs(needs);
  const ctx = worn ? without(needs, worn, true) : (needs ? { res: needs.res || undefined, attrs: needs.attrs ? { need: Object.fromEntries(ATTR.map((k) => [k, needOf(needs, k)])), have: Object.fromEntries(ATTR.map((k) => [k, mostOf(needs.attrs, k)])) } : undefined } : {});
  // A line with several stat numbers: one of them will do. It is a group of its own next to the others.
  const either = [];
  const add = (list, key, min, label) => {
    const ids = idOf(key, own).filter((id) => !used.has(id));
    if (!ids.length || used.has(key) || !(min > 0)) return;
    ids.forEach((id) => used.add(id)); used.add(key);
    const f = ids.map((id) => ({ id, value: { min } }));
    const group = list === must && f.length > 1 ? { type: 'count', value: { min: 1 }, filters: f } : null;
    if (group) either.push(group); else list.push(...f);
    say(label || labelOf(key).toLowerCase(), min);
    if (list === must) took.push({ key, min, label, ids, f, group, said: said[said.length - 1], asked: asks[asks.length - 1] }); else { free.push(key); loose.push({ key, min, n: f.length }); }
  };
  if (ws.life > 0 && !build.noLife) add(must, 'life', Math.max(five(wb.life * 0.9), nameAsk('life')));
  // Resistances: what the character is short of with this piece off, up to the best roll of the level. The row of the gear table names the same figure (plan).
  const wr = resOf(ws), row = o.asked || null;
  if (ctx.res) {
    let sum = 0;
    for (const e of ELE) {
      const gap = Math.max(0, CAP - ctx.res[e]), ask = Math.ceil(gap), top = resAsk(needs), here = !row || row.ele.includes(e), min = Math.min(top, ask, here ? top : wr[e]);
      add(must, 'res_' + e, min);
      sum += Math.max(0, min);
      if (here && ask > top) warns.push(labelOf('res_' + e) + ': ' + ask + '% needed from this piece, the search asks for ' + top + '%. The other ' + (ask - top) + '% has to come from a rune or another piece');
    }
    if (row && row.total > sum) add(must, 'res_ele', row.total);
  } else if (wr.fire + wr.cold + wr.lightning > 0) add(must, 'res_ele', five((wr.fire + wr.cold + wr.lightning) * 0.8));
  if (ctx.attrs) {
    const wa = attrOf(ws);
    for (const k of ATTR) { const gap = floorOf(needs, k, worn) - (ctx.attrs.have[k] || 0), ask = Math.max(Math.ceil(sure ? gap : Math.min(gap, wa[k])), nameAsk(k)); less(k, wa[k], ask); add(must, k, Math.min(ATTR_ASK, ask)); if (ask > ATTR_ASK) warns.push(labelOf(k) + ': ' + ask + ' needed from this piece, the search asks for ' + ATTR_ASK); }
  }
  // The off-hand of a spell or minion build keeps its Energy Shield.
  const es = kind === 'offhand' && build.levelKeys && worn ? parseInt(String((worn.props || {})['Energy Shield'] || '').replace(/,/g, ''), 10) || 0 : 0;
  if (es > 0) { query.filters.equipment_filters = { filters: { es: { min: five(es * 0.9) } } }; say('energy shield', five(es * 0.9)); }
  // A piece of armour for a build with the lines of its profile: the defences these lines raise, at 90% of the worn piece.
  const guards = w.piece && ARMOUR_SLOTS.has(slot) && !es ? [...new Set(w.piece.pick.flatMap((l) => l.parts).map((x) => (LOCAL_DEF.has(x.key) ? x.key.split('_')[0] : '')))].filter((k) => DEF_FIELD[k]) : [], lacking = [];
  for (const k of guards) {
    const [prop, field] = DEF_FIELD[k], v = worn ? parseInt(String((worn.props || {})[prop] || '').replace(/,/g, ''), 10) || 0 : 0;
    if (!(v > 0)) { lacking.push(k); continue; }
    query.filters.equipment_filters = { filters: Object.assign({}, (query.filters.equipment_filters || {}).filters, { [field]: { min: five(v * 0.9) || 1 } }) };
    say(prop.toLowerCase(), five(v * 0.9) || 1);
  }
  if (slot === 'boots' && ws.ms > 0) add(must, 'ms', ws.ms);
  // A belt: the charm slots the worn charms need, past the ones from quests, passives and other gear.
  if (slot === 'belt' && C) {
    const t = ledger.totals(C), own = ws.charm_slots || 0;
    if (t.charmSlots != null && (own > 0 || t.charms > t.charmSlots)) add(must, 'charm_slots', Math.min(2, Math.max(0, t.charms - (t.charmSlots - own))), 'charm slots');
  }
  // Skill levels and Spirit the worn piece has are kept.
  const lvKey = LEVEL_ID[styleOf(build)] || 'lvl_melee';
  if (build.levelKeys) { for (const k of build.levelKeys) if (ws[k] > 0) add(must, k, ws[k]); } else if (wf.lvl_skill > 0 && ws[lvKey] > 0) add(must, lvKey, Math.max(ws[lvKey], nameAsk('lvl_skill')), 'skill levels');
  // The lines the step of the row names.
  for (const k of named) {
    if (k === 'res_ele' || used.has(k)) continue;
    if (k !== 'lvl_skill') add(must, k, nameAsk(k));
    else if (!build.levelKeys) add(must, lvKey, nameAsk(k), 'skill levels');
    else if (Object.keys(w.levels).length === 1) add(must, Object.keys(w.levels)[0], Object.values(w.levels)[0]);
  }
  const met = took.some((x) => named.includes(x.key) || (named.includes('lvl_skill') && /^lvl_/.test(x.key)));
  // Spirit: with the reserved Spirit known, the part a reserved skill needs.
  const spi = C ? ledger.totals(C).spirit : null, held = spi && spi.reserved != null ? Math.max(0, spi.reserved - (spi.total - (ws.spirit || 0))) : 0;
  if (ws.spirit > 0 && !((worn.props || {}).Spirit)) add(must, 'spirit', Math.min(ws.spirit, Math.max(held, five(ws.spirit * 0.8))));
  // A guide stat the worn piece covers is kept, three at most. An off-hand or a quiver with no lines in the guide: the lines the build uses.
  let kept = 0;
  const covers = !w.lines.length && /^(offhand|quiver)$/.test(kind) && (build.levelKeys || styleOf(build) === 'ranged') ? wf : w.stats;
  for (const [k, v] of heaviest(covers, build)) {
    if (kept >= 3 || k === 'res_ele' || k === 'lvl_skill' || used.has(k) || !idOf(k, own).length || !(weightOf(build, k) > DEAD_WEIGHT) || !((wf[k] || 0) >= v * 0.75)) continue;
    { const v = bf[k] || wf[k]; add(must, k, v >= 10 ? five(v * 0.8) : Math.max(1, Math.floor(v * 0.8))); }
    kept++;
  }
  // More suffixes than an item can have: the ones the row does not name stand with the other stats, of which a part will do. A worn piece with every figure shows
  // that one item can have them: all of them stay.
  const head = keyLines.filter((l) => ofSuffix(l.parts[0].key)).length, byName = (x) => named.includes(x.key) || (named.includes('lvl_skill') && /^lvl_/.test(x.key)), rank = (x) => (byName(x) || (row && /^res_/.test(x.key) && (x.key === 'res_ele' || row.ele.includes(x.key.slice(4)))) ? 0 : x.key === 'life' || ATTR.includes(x.key) ? 1 : /^res_/.test(x.key) ? (row ? 3 : 2) : /^lvl_/.test(x.key) ? 2 : 4);
  const all = took.filter((x) => ofSuffix(x.key)), has = Object.assign({}, ws, attrOf(ws), { res_ele: wr.fire + wr.cold + wr.lightning, res_fire: wr.fire, res_cold: wr.cold, res_lightning: wr.lightning, res_chaos: wr.chaos }), real = !!all.length && all.every((x) => x.min <= (has[x.key] || 0)), ends = (real ? [] : all).sort((x, y) => rank(x) - rank(y) || (rank(x) === rank(y) && /^res_/.test(x.key) ? y.min - x.min : 0)), over = ends.slice(Math.max(0, SUFFIXES - head));
  // The same for the prefixes.
  const heads = keyLines.filter((l) => sides.get(l.parts[0].key) === 'p').length, fronts = took.filter((x) => sides.get(x.key) === 'p');
  if (!fronts.every((x) => x.min <= (has[x.key] || 0))) over.push(...fronts.sort((x, y) => rank(x) - rank(y)).slice(Math.max(0, PREFIXES - heads)));
  const thin = thinned(took.filter((x) => !over.includes(x)), cls, level, !!grants), extra = thin ? thin.soft.concat(over.filter((x) => !ATTR.includes(x.key))) : over;
  if (thin) over.push(...thin.soft);
  // A search that no listing can match, or nearly none.
  const high = level > 0 && level < LEVELS ? took.find((x) => !over.includes(x) && FIRM.test(x.key) && x.min > reachOf(cls, x.key, level) * 1.5) : null;
  if (high) none = 'No piece of level ' + level + ' rolls ' + labelOf(high.key) + ' ' + high.min + '. With an empty page the worn piece stays';
  else if (grants && level > 0 && level < NAMED_LEVEL) none = 'Few ' + w.piece.base.name + ' are listed at this level. With an empty page the worn piece stays';
  if (none) warns.unshift(none);
  for (const x of over) {
    if (x.group) either.splice(either.indexOf(x.group), 1); else for (const f of x.f) must.splice(must.indexOf(f), 1);
    said.splice(said.indexOf(x.said), 1); asks.splice(asks.indexOf(x.asked), 1);
    used.delete(x.key); x.ids.forEach((id) => used.delete(id));
    if (ATTR.includes(x.key)) warns.push(labelOf(x.key) + ': ' + x.min + ' needed from this piece, it is not in the search. It has to come from another piece');
  }
  unasked((k) => (k === 'lvl_skill' ? took.some((x) => /^lvl_/.test(x.key)) : used.has(k) || (thin && extra.some((x) => x.key === k))));
  // the guide's other stats, the heaviest first
  const rest = thin ? [] : heaviest(w.stats, build).filter(([k]) => k !== 'res_ele' && !used.has(k) && !(k === 'lvl_skill' && used.has(lvKey))).slice(0, 5);
  let mark = said.length;
  for (const x of extra) add(some, x.key, x.min, x.label);
  const first = loose.length; // the lines before the ones of the guide
  // No worn piece with this defence: the lines that raise it.
  for (const x of lacking.length && !thin ? w.piece.pick.flatMap((l) => l.parts) : []) if (LOCAL_DEF.has(x.key) && lacking.includes(x.key.split('_')[0]) && x.low) add(some, x.key, partial(x.low));
  for (const [k, v] of rest) {
    if (k === 'lvl_skill' && build.levelKeys) for (const [lk, lv] of Object.entries(w.levels)) add(some, lk, Math.max(1, lv - 1));
    else if (k === 'lvl_skill') add(some, lvKey, Math.max(1, v - 1), 'skill levels');
    else add(some, k, partial(v));
  }
  // The part that will do is one an item can have next to the suffixes it must have. With the lines the row names in the search, none of the others is asked.
  const count = said.length - mark;
  let need = thin ? Math.min(thin.n, count) : met && !lacking.length ? 0 : Math.min(count >= 3 ? 2 : count ? 1 : 0, real ? 2 : free.filter((k) => !ofSuffix(k)).length + Math.max(0, SUFFIXES - head - ends.length));
  if (!need) { some.length = loose.length = 0; said.length = asks.length = mark; }
  // Over the size the trade site takes: the lines of least use go, then the own figures of the piece, then the other lines.
  site();
  const guide = new Set(loose.slice(first)), big = () => tooBig([{ type: 'and', filters: must }, ...either, { type: 'count', filters: some }]);
  const lose = () => {
    const use = loose.map((x) => (guide.has(x) ? 10 : rank(x))), i = use.lastIndexOf(Math.max(...use));
    some.splice(loose.slice(0, i).reduce((n, x) => n + x.n, 0), loose[i].n);
    loose.splice(i, 1); said.splice(mark + i, 1); asks.splice(mark + i, 1);
  };
  const leave = (text) => { const i = asks.indexOf(text); if (i < 0) return; unread.push(text); asks.splice(i, 1); said.splice(i, 1); mark--; };
  const whole = loose.length; // a shorter group keeps a choice: at least one of its lines more than the search needs
  while (loose.length > (thin ? 2 : need + 1) && big()) lose();
  for (const [prop, field] of Object.values(DEF_FIELD)) { const ef = (query.filters.equipment_filters || {}).filters; if (!es && ef && ef[field] && big()) { leave(prop.charAt(0) + prop.slice(1).toLowerCase() + ' ' + ef[field].min + ' or more'); delete ef[field]; if (!Object.keys(ef).length) delete query.filters.equipment_filters; } }
  while (loose.length > 2 && big()) lose();
  if (big()) while (loose.length) lose();
  for (const x of took.filter((y) => !over.includes(y)).sort((a, b) => rank(b) - rank(a))) if (big()) { if (x.group) either.splice(either.indexOf(x.group), 1); else for (const f of x.f) must.splice(must.indexOf(f), 1); leave(x.asked); }
  if (loose.length < whole) need = Math.max(0, Math.min(thin && loose.length ? thin.count(loose) : need, loose.length - 1));
  const lines = said.length - mark;
  const text = 'Search: ' + [said.slice(0, mark).join(', '), some.length ? need + ' of: ' + said.slice(mark).join(', ') : ''].filter(Boolean).join('; ');
  if (lines > need) asks.splice(mark, asks.length, need + ' of these: ' + asks.slice(mark).join(', '));
  query.stats.push({ type: 'and', filters: must }, ...either);
  if (some.length) query.stats.push({ type: 'count', value: { min: need }, filters: some });
  return done(must.length || either.length || some.length || es || guards.length > lacking.length ? text : 'Search: every ' + (eng.SLOT_LABEL[slot] || slot).toLowerCase() + ' at or under your level');
}

// ---------- the character's needs ----------
// Passive tree totals. tree: the tree data ({ nodes: { id: [x, y, kind, name, stats, ...] } }), taken: node ids,
// cls: class name, base: [str, dex, int] of the class, guideAttr: { node id: 's' | 'd' | 'i' } for attribute nodes.
// more: { nodes: the split of the attribute nodes solved from a panel scan, ascendancy, asc: taken ascendancy node ids, sets: { 1: [node ids], 2: [node ids] } the passives of
// each weapon set in the guide }.
// Result: ledger.readTree(). forSet: { 1, 2 }: the same without the passives that only the other set has, for the damage figure. A set with nothing to leave out is missing.
// notables: the names of the taken notables.
let learned = null; // the tree data the notables were read from
function treeTotals(tree, taken, cls, base, guideAttr, more) {
  const nodes = (tree && tree.nodes) || {};
  if (tree && learned !== tree) {
    learned = tree; passives.clear(); ofClass.clear();
    for (const n of Object.values(nodes)) {
      if (n[2] !== 1) continue;
      if (!passives.has(n[3])) passives.set(n[3], n[4] || []);
      for (const [c, [name, lines]] of Object.entries(n[7] || {})) { if (!ofClass.has(c)) ofClass.set(c, new Map()); ofClass.get(c).set(name || n[3], lines || []); }
    }
  }
  const opt = Object.assign({ cls, base, guideAttr }, more), sets = opt.sets || {}, forSet = {};
  for (const n of [1, 2]) {
    const own = new Set((sets[n] || []).map(Number)), other = new Set((sets[3 - n] || []).map(Number).filter((id) => !own.has(id))), all = [...(taken || [])], rest = all.filter((id) => !other.has(+id));
    if (rest.length < all.length) forSet[n] = ledger.readTree(tree, rest, opt);
  }
  return Object.assign(ledger.readTree(tree, taken, opt), Object.keys(forSet).length ? { forSet } : null, { notables: [...(taken || [])].map((id) => nodes[id]).filter((n) => n && n[2] === 1).map((n) => ((n[7] || {})[cls] || [])[0] || n[3]) });
}
// Resistance and attribute totals of the worn items: { gear: { fire, cold, lightning, chaos, str, dex, int }, count }.
function gearTotals(equipped) {
  const G = ledger.gearSums(equipped);
  return { gear: Object.assign(resOf(G.stats), attrOf(G.stats)), count: G.pieces.length };
}
// o: { sheet (a scan: scanFit.readScan(), or { res, attrs, gearRes, gearAttr }) or null, equipped, tree: treeTotals() result,
//      quest: {fire..}, extra: {fire..} (typed in the Gear tab: charms, reward choices), penalty,
//      need: { str, dex, int }, needFrom: 'set' | 'guide',
//      build, phase, level, typed: { str, dex, int } the needs the user typed, rewards: ledger.questTotals(), reserved: Spirit
//      reserved, off: { 'step:<key>': true } the steps of the goals the user has ticked, charms: number of charms worn, gemLevels: { name: level }, apsMin, marks: { node id: 's' | 'd' | 'i' } set by the user }
// With build and phase given, a gem need over the guide figure raises the need, and the result has `ledger`: the model
// for ledger.js and swapScore.js.
// attrs: { have, need, flex, low, high, known, use, open }. known false: the attribute of a taken passive is not known. low to high
//   is the range then: gear and fixed passives, plus every open passive on that attribute. have is the figure with the split of the
//   guide: an assumption. use: the passives have counts for each attribute, open: passives whose attribute is not known.
//   What the worn gear and the gems with a known level need lifts the range. least: { str: { need, why } }.
// attrFrom: 'panel' when a scan of the character panel gave the split of the passives (src/scanFit.js), 'globes' when Life and Mana over
//   the globes gave it with sure items, 'likely' when an item was not sure: the totals are not known then. 'typed' when the typed needs are
//   the totals of the character (splitOfTyped). Else 'estimate'.
// sheet.gearRes and sheet.gearAttr are the worn totals saved with the scan. The panel shows resistances capped, so a
// scan from before a gear change is not used for resistances: the estimate is. Attributes move by the gear difference.
// resOpen: with resFrom 'panel' the resistances the scan did not give. resOff: the refused ones of the last scan while the gear and the passives are the same (scanFit.readScan).
// Charms and reward choices give far less than this. A higher typed figure is the total of the character panel: it is not added a second time.
const PANEL_TOTAL = 60;
const otherRes = (x) => Object.fromEntries(Object.entries(x || {}).filter(([, v]) => v < PANEL_TOTAL));
// The typed needs can be the attribute totals of the character panel. They are when all three fit the gear, the fixed passives and the number of taken
// attribute passives exactly: { str, dex, int } passives of each attribute, else null. The figures stay the needs too.
function splitOfTyped(tree, gear, typed) {
  if (!tree || !(tree.count > 0) || !typed || !ATTR.every((k) => typed[k] > 0)) return null;
  const b = scanFit.baseOf({ tree, gear, level: 1 }), out = {};
  for (const k of ATTR) { let n = 0; while (n <= tree.count && scanFit.figuresAt(b, { str: 0, dex: 0, int: 0, [k]: n })[k] < typed[k]) n++; if (scanFit.figuresAt(b, { str: 0, dex: 0, int: 0, [k]: n })[k] !== typed[k]) return null; out[k] = n; }
  return ATTR.reduce((s, k) => s + out[k], 0) === tree.count ? out : null;
}
function needsOf(o) {
  const panelRes = RES4.filter((k) => (o.extra || {})[k] >= PANEL_TOTAL);
  o = Object.assign({}, o, { extra: otherRes(o.extra) });
  const worn = ledger.inSockets(o.equipped, o.tree), { gear, count } = gearTotals(worn);
  const t = o.tree || { res: {}, attrs: {}, flex: 0 };
  const out = { res: null, resFrom: null, resStale: false, attrs: null, attrFrom: null, needFrom: o.needFrom === 'set' ? 'set' : 'guide', gearItems: count, off: o.off || {} };
  const sr = o.sheet && o.sheet.res ? o.sheet.gearRes : null;
  const estimate = () => Object.fromEntries([...ELE, 'chaos'].map((e) => [e, gear[e] + ((o.quest || {})[e] || 0) + ((o.extra || {})[e] || 0) + (t.res[e] || 0) + (e === 'chaos' ? 0 : o.penalty || 0)]));
  const tr = o.sheet && o.sheet.treeRes && o.tree ? o.sheet.treeRes : null;
  out.resStale = (!!sr && count > 0 && [...ELE, 'chaos'].some((e) => (sr[e] || 0) !== gear[e])) || (!!tr && [...ELE, 'chaos'].some((e) => (tr[e] || 0) !== (t.res[e] || 0)));
  if (o.sheet && o.sheet.res && !out.resStale) { out.res = Object.assign(count ? estimate() : { fire: 0, cold: 0, lightning: 0, chaos: 0 }, o.sheet.res); out.resFrom = 'panel'; } // a figure the scan did not give stays the estimate
  else if (count) { out.res = estimate(); out.resFrom = 'estimate'; }
  if (out.resFrom === 'panel' && RES4.some((e) => o.sheet.res[e] == null)) out.resOpen = RES4.filter((e) => o.sheet.res[e] == null);
  const off = o.sheet && o.sheet.resOff;
  if (off && RES4.every((e) => (off.gearRes[e] || 0) === gear[e] && (!off.treeRes || !o.tree || (off.treeRes[e] || 0) === (t.res[e] || 0)))) out.resOff = off;
  let need = o.need || {}, needs = null;
  const sums = ledger.gearSums(worn), lines = sums.stats, pct = (k) => ledger.attrPct(t.stats ? t : null, lines, k);
  if (o.build && o.phase) {
    needs = ledger.attrNeeds({ guide: o.phase.attrs, typed: o.typed || (o.needFrom === 'set' ? o.need : null), gems: ledger.gemsFor(o.build, o.phase), main: ledger.mainSkill(o.build, o.phase), level: o.level, gemLevels: o.gemLevels });
    for (const x of !atEnd(o.build, o.phase) ? [] : doneGems(o.build, o.off)) {
      const w = needWith(o.build, x, o.gemLevels, o.level), n = needs[x.attr];
      if (n.from !== 'set' && w.need > n.need) needs[x.attr] = { need: w.need, why: x.gem + ' with ' + x.name + ', level ' + w.level + ((o.gemLevels || {})[x.gem] ? '' : ' assumed'), from: 'gem' };
    }
    need = Object.fromEntries(ATTR.map((k) => [k, needs[k].need]));
  }
  if (o.sheet && o.sheet.loose && o.tree) o.sheet = scanFit.refit(o.sheet, { tree: o.tree, gear: sums });
  const solved = !!(o.sheet && (o.sheet.split || o.sheet.nodes));
  let tree = o.tree || null;
  if (tree && count && (solved || !(o.sheet && o.sheet.attrs))) {
    const least = ledger.leastAttrs(worn, tree, o.gemLevels), read = scanFit.splitNow({ tree, sheet: o.sheet, marks: o.marks, gear: sums, floor: Object.fromEntries(ATTR.map((k) => [k, least[k].need])) });
    const own = read.known ? null : splitOfTyped(tree, sums, o.typed), split = own ? { pts: Object.fromEntries(ATTR.map((k) => [k, [own[k], own[k]]])), use: own, open: 0, unknown: 0, known: true, from: 'typed' } : read;
    const r = scanFit.rangeOf({ tree, gear: sums, split });
    out.attrs = { have: r.have, need, flex: split.open, low: r.low, high: r.high, known: r.known, use: split.use, open: split.unknown, least };
    out.attrFrom = ['panel', 'globes', 'likely', 'typed'].includes(split.from) ? split.from : 'estimate';
    tree = Object.assign({}, tree, { attrs: Object.fromEntries(ATTR.map((k) => [k, tree.fixed[k] + split.use[k] * 5])), flex: split.open, nodesFrom: split.from });
  } else if (o.sheet && o.sheet.attrs) {
    const have = Object.assign({ str: 0, dex: 0, int: 0 }, o.sheet.attrs);
    const sa = o.sheet.gearAttr;
    // The saved gear did not give the attributes of the panel (scanFit.refit): the panel counts. A change of the saved gear since then can be a
    // later copy of the same item, so it moves no figure. A passive taken after the scan can be any attribute.
    if (o.sheet.loose) {
      const was = new Set(((o.sheet.solve || {}).ids) || []), more = ((o.tree || {}).attrIds || []).filter((id) => !was.has(id)).length;
      out.loose = true;
      out.attrs = { have, need, flex: more, count: t.count || 0 }; out.attrFrom = 'panel';
    } else if (sa && count) for (const k of ATTR) {
      // Percent lines on an attribute raise the whole sum: once with the lines at the scan, once with the lines now.
      const p1 = pct(k), p0 = o.sheet.attrPct ? o.sheet.attrPct[k] || 0 : p1;
      have[k] = p0 || p1 ? round((have[k] / (1 + p0 / 100) + gear[k] - (sa[k] || 0)) * (1 + p1 / 100)) : have[k] + gear[k] - (sa[k] || 0);
    }
    if (!out.loose) { out.attrs = { have, need, flex: 0 }; out.attrFrom = 'panel'; }
  }
  if (needs) {
    out.ledger = ledger.model({
      equipped: worn, level: o.level, build: o.build, style: styleOf(o.build), phase: o.phase, res: out.res ? pastCap(out.res, out.resFrom, o, gear, t) : null, resFrom: out.resFrom,
      attrs: out.attrs ? out.attrs.have : null, attrFrom: out.attrFrom, flex: out.attrs ? out.attrs.flex : 0, need: needs, tree, quest: o.rewards || null,
      ...(out.attrs && out.attrs.low ? { attrLow: out.attrs.low, attrHigh: out.attrs.high, attrKnown: out.attrs.known } : {}),
      panel: o.sheet && (o.sheet.life || o.sheet.spirit != null) ? o.sheet : null, reserved: o.reserved == null ? null : o.reserved, charms: o.charms || 0, gemLevels: o.gemLevels || {}, gemQuality: o.gemQuality || {}, counts: o.counts || {}, more: goalGems(o.build, o.phase), apsMin: o.apsMin || (goalsOf(o.build) || {}).minAttackSpeed
    });
    // The need counts the gems with a known level and the main skill. The others are named with what they can need.
    // needOpen: the same as data, { str: { gems, level, need } | null }.
    const known = out.attrs && out.attrs.known !== false;
    out.needOpen = Object.fromEntries(ATTR.map((k) => [k, out.attrs ? openNeed(out.ledger, k, known ? out.attrs.have[k] : null) : null]));
    // all: the need of the gems or of the worn item that asks for the most, the higher one. worn: the item when it sets the figure.
    const top = Object.fromEntries(ATTR.map((k) => [k, wornNeeds(out).filter((q) => q.k === k && q.need > needs[k].need).sort((a, b) => b.need - a.need)[0] || null]));
    if (out.attrs) { out.attrs.all = Object.fromEntries(ATTR.map((k) => [k, top[k] ? top[k].need : needs[k].need])); out.attrs.worn = Object.fromEntries(ATTR.filter((k) => top[k]).map((k) => [k, top[k].why])); }
    for (const k of ATTR) if (out.needOpen[k] && top[k] && out.needOpen[k].need <= top[k].need) out.needOpen[k] = null;
    out.needWhy = Object.fromEntries(ATTR.map((k) => [k, [(top[k] || needs[k]).why, ledger.openText(out.needOpen[k])].filter(Boolean).join('. ')]));
    // What the typed figures were taken as, for the page.
    out.typedNotes = [];
    if (out.attrFrom === 'typed') {
      const g = ledger.attrNeeds({ guide: o.phase.attrs, gems: ledger.gemsFor(o.build, o.phase), main: ledger.mainSkill(o.build, o.phase), level: o.level, gemLevels: o.gemLevels });
      out.typedNotes.push('The three figures are the attribute totals of the character. They count as totals and as needs. The gems with a known level need ' + ATTR.map((k) => labelOf(k) + ' ' + g[k].need).join(', ') + '. Clear the fields to use these.');
    }
    if (panelRes.length) out.typedNotes.push('Other resistance from ' + PANEL_TOTAL + '% on is the total of the character panel. It is not added: ' + panelRes.map((k) => labelOf('res_' + k).replace(' resistance', '').toLowerCase()).join(', ') + '.');
  }
  return out;
}
// The panel can show a resistance at its cap. The points past the cap then come from the estimate, when that is higher.
function pastCap(res, from, o, gear, t) {
  if (from !== 'panel') return res;
  const out = Object.assign({}, res);
  for (const e of ELE) if (out[e] === CAP) out[e] = Math.max(CAP, gear[e] + ((o.quest || {})[e] || 0) + ((o.extra || {})[e] || 0) + ((t.res || {})[e] || 0) + (o.penalty || 0));
  return out;
}
// The figures of the character for the Gear page. null with no model. The first line of the result has the damage and survival of the worn set:
//   kind, skill, part   what the damage is about. damage: [low, high] for each second, null when it is not known. ofGuide true: with the weapon of the guide in place of one that is not saved. perUse true: damage of one use
//   upper               true: damage is an upper value, the reason is the first of notes. survival: number, null when it is not known
//   upTo                the conditions of the high end of the damage: [{ text, less }], the largest first. less: percent the high end loses without it
//   reasons             { damage, survival } why a figure is null. notes: [text] what the figures leave out
//   ward, mana, manaFirst   only for a character that has them. manaFirst: percent of damage that goes to Mana first
// spirit has also guide: the reserved Spirit comes from the gems of the build, open: reservations with no known figure, each: what reserves how much, life
// { res: { fire: n, ... }, attrs: { str: { have, need, why, low, high } }, attrKnown, spirit: { total, reserved, free }, life, lifeRange: [low, high] or
//   null, charmSlots, charms, deps: [text], rate: [low, high], armour, reduction, block, es, evasion, immune: Chaos Inoculation is taken, nodes: { str, dex, int } | null, apsMin, from }
// attrKnown false: have and nodes are an assumption, low to high is what is known (needsOf).
function summaryOf(needs) {
  const C = needs && needs.ledger;
  if (!C) return null;
  const t = ledger.totals(C), f = swapScore.figuresNow(C), T = C.tree;
  const nodes = T && T.nodesFrom ? Object.fromEntries(ATTR.map((k) => [k, (T.attrs[k] - T.fixed[k]) / 5])) : null;
  const notes = (f.notes || []).slice();
  if (f.upper) notes.unshift('The damage is an upper value. ' + f.upper);
  return {
    kind: f.kind || null, skill: f.skill || null, part: f.part || null, damage: f.damage, ...(f.perUse && f.damage ? { perUse: true } : null), ...(f.ofGuide ? { ofGuide: true } : null), ...(f.upper ? { upper: true } : null), ...((up) => (up.length ? { upTo: up } : null))(f.damage ? f.upTo : []), survival: f.pool, reasons: f.reasons, notes,
    ...(t.ward ? { ward: t.ward } : null), ...(t.mana ? { mana: t.mana } : null), ...(t.manaFirst ? { manaFirst: t.manaFirst } : null),
    res: t.res, attrs: t.attrs ? Object.fromEntries(ATTR.map((k) => [k, { have: t.attrs[k], need: C.need[k].need, why: C.need[k].why, low: t.attrRange[k][0], high: t.attrRange[k][1] }])) : null, attrKnown: t.attrKnown, spirit: t.spirit, life: t.life, lifeRange: t.lifeRange,
    charmSlots: t.charmSlots, charms: t.charms, deps: t.deps.map((d) => d.text), rate: f.rate, armour: f.armour, reduction: f.reduction, block: f.block, es: f.es, evasion: f.evasion, immune: !!t.immune,
    typedNotes: needs.typedNotes || [], nodes, nodesFrom: T ? T.nodesFrom : null, nodesOpen: T ? T.flex : 0, apsMin: C.apsMin, from: t.from
  };
}

// For src/nextPiece.js.
const parts = { forStage, weightOf, levelKeysOf, classAt, categoryAt, kindAt, idsAt, idOf, reachOf, sidesOf, reqFilters, leastOf, defProps, PIECE_CLASS, DEF_FIELD, LOCAL_DEF, WEAPON_LOCAL };
module.exports = { parts, fresh, goalsOf, isKept, goalSteps, goalList, stepSearch, withGoalGems, goalGems, stageGems, priceOf, listOf, itemStats, fold, wants, wantText, rate, baseFit, fixesFor, weakRolls, deadMods, dpsOf, power, without, compare, judge, check, plan, openOf, askedIn, search, treeTotals, gearTotals, needsOf, modelOf, summaryOf, styleOf, labelOf, STAT_ID, CAP };
