'use strict';
// What a character has, what it needs and what one swap changes. Pure functions: data in, data out.
//
// model(o) collects the inputs in one object. totals(model) gives the figures now. swap(model, slot, item) gives each
// figure before and after a swap, the limits the swap breaks and single changes that repair one.
//
// A figure read from the character panel is the base, and gear changes since then move it by the difference. With no
// panel reading the figure is an estimate from gear, passives and quest rewards. `from` says which one it is.
//
// Every class: the gems and their costs come from src/gemData.js, the keystones, the weapon rules and the sockets that waive a need from
// data/score-rules.json. The profile of the build (src/buildProfile.js) is the field `profile` of the model or of the build. Without one
// the figures stay, and what is not known is null or named.
const itemText = require('./itemText');
const gemData = require('./gemData');
const OWN = require('../data/gem-needs.json');
const { GEMS } = gemData; // the form of gem-needs.json with the skills and supports of every class
const TAGS = require('../data/build-data.json').gems; // name -> { tags, support, tier, level }
let RULES = null;
const rules = () => RULES || (RULES = require('../data/score-rules.json'));
// The present name of a skill, null when the data has none.
const NAMES = new Map();
const skillName = (n) => { if (!NAMES.has(n)) NAMES.set(n, gemData.nameOf(n, 'skill')); return NAMES.get(n); };
// Attribute shares of a skill gem: [Strength, Dexterity, Intelligence, tier]. null: not in the data.
const sharesOf = (n) => GEMS.skills[n] || GEMS.skills[skillName(n)] || null;
const profileFor = (build, profile) => profile || (build && build.profile) || null;

const ELE = ['fire', 'cold', 'lightning'];
const ALL_RES = ELE.concat('chaos');
const ATTR = ['str', 'dex', 'int'];
const ATTR_NAME = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' };
const RES_NAME = { fire: 'Fire resistance', cold: 'Cold resistance', lightning: 'Lightning resistance', chaos: 'Chaos resistance' };
const RES_CAP = 75;      // maximum resistance with nothing that raises it
const RES_MAX = 90;      // the highest a maximum can go
const APS_MIN = 1.65;    // weapon attacks per second the user asks for with a Two Hand Sword, a setting (character.settingsOf)
// The attack rate minimum of a build: the setting of the build, or the figure of the profile for the weapons
// of the profile. The main weapon is the one of the stage, the last weapon class the guide adds, or the one the profile uses for its main skill. Another
// weapon and a build without a figure have none: 0. No build: APS_MIN.
function apsDefault(build, phase, profile) {
  if (build && build.settings && build.settings.weaponApsMin) return build.settings.weaponApsMin;
  const P = profileFor(build, profile), W = (P && P.weapons) || {}, mine = [/^set/.test(W.use) ? W[W.use] : null, W.set1, W.set2, W.set3].flatMap((s) => (s && s.main) || []), classes = (build && build.weaponClasses) || null;
  if (!classes && !mine.length) return P ? P.minAps || 0 : build ? 0 : APS_MIN;
  const own = ((phase && phase.classes) || {}).weapon || Object.entries(classes || {}).filter(([, role]) => role === 'weapon').map(([c]) => c).pop() || mine[0];
  return P && P.minAps && (!own || mine.includes(own)) ? P.minAps : 0;
}
const NODE = 5;          // one attribute passive
const ARMOUR_SLOTS = new Set(['body', 'helmet', 'gloves', 'boots', 'offhand']);
// A second weapon stands under the off-hand slot, and the shield of another weapon set under a weapon slot: the item class says what it is.
const isWeapon = (slot, item) => slot === 'weapon' || (/^(weapon|offhand)/.test(slot) && (item && item.itemClass ? itemText.WEAPON_CLASS.test(item.itemClass) : /^weapon/.test(slot)));
// Pieces that give nothing to the totals: the ones of the other weapon set, and the ones the Squire wears ("Extra").
const OTHER_SET = /^(?:weapon|offhand)\d$/, NOT_WORN = /Extra$/;
// Lines that are part of the item's own figures. They are read from the item's properties.
const LOCAL_ARMOUR = new Set(['arm', 'eva', 'es'].flatMap((k) => [k + '_flat', k + '_pct']).concat('block'));
const LOCAL_WEAPON = new Set(['phys', 'fire', 'cold', 'lightning', 'chaos'].map((k) => 'flat_' + k).concat('phys_pct', 'attack_speed', 'crit_chance', 'accuracy'));
const round = Math.round;
const LETTER = { s: 'str', d: 'dex', i: 'int' };
const MANY = new Set(['ring', 'jewel']); // slots with a list of pieces
const listOf = (v) => [].concat(v || []).filter(Boolean);
const intOf = (s) => parseInt(String(s || '').replace(/[^\d]/g, ''), 10) || 0;

// ---------- lines the item reader has no key for ----------
// Tree lines, and lines whose split between "+N%" and "N% increased" matters here.
// The last entry: the part of the sum that counts for attacks only (itemText.readStats, field parts).
const EXTRA = [
  [/^(\d+)% (increased|reduced) Armour and Evasion Rating$/i, ['arm_pct', 'eva_pct']],
  [/^(\d+)% (increased|reduced) Critical Damage Bonus$/i, ['crit_dmg_pct']],
  [/^Skills used while Readied have (\d+)% (increased|reduced) Critical Damage Bonus$/i, ['crit_dmg_pct'], 'while Readied'],
  [/^(\d+)% (increased|reduced) Area Damage$/i, ['dmg_pct']],
  [/^(\d+)% (increased|reduced) Attack Area Damage$/i, ['dmg_pct'], null, 'dmg_attack'],
  [/^Ancestrally Boosted Attacks deal (\d+)% (increased|reduced) Damage$/i, ['dmg_pct'], 'while Ancestrally Boosted', 'dmg_attack'],
  [/^Consuming Glory grants you \d+% (increased) Attack damage per Glory consumed for \d+ seconds, up to (\d+)%$/i, ['dmg_pct'], 'after Glory is consumed', 'dmg_attack']
];
// Lines on the pools (Life, Mana, Energy Shield, Runic Ward, Spirit) and on what skills reserve. Keys:
//   ward_flat, ward_pct          maximum Runic Ward. local: the line is in the figure of its armour piece
//   life_more, mana_more, spirit_more, attrs_more   "more" and "less"
//   life_to_es, mana_to_es       converted: the source loses it. life_as_es, life_as_ward, ...: gained, the source keeps it
//   reserve_eff, reserve_more    Reservation Efficiency, increased and more. With _minion, _companion, _herald, _meta, _totem, _remnant or _non_minion and so on: for
//                                these skills only. reserve_cost_buff: more or less Reservation
//   mana_first_ele               share of elemental damage taken from Mana first
//   attr_bonus                   raises what an attribute gives by itself: Life from Strength, Mana from Intelligence
//   eva_pieces, eva_body         percent of the Evasion Rating of helmet, gloves and boots, and of the body armour, that counts more
//   arm_req_str                  percent of the Strength that helmet, gloves and boots need, as Armour
//   life_reserved                percent of Life reserved. totem_spirit: Spirit each totem reserves. no_spirit, no_gear_spirit: flags
const SHORT = { life: 'life', mana: 'mana', spirit: 'spirit', attributes: 'attrs', 'energy shield': 'es', 'runic ward': 'ward' }, FLAT = { life: 'life', mana: 'mana', spirit: 'spirit', 'energy shield': 'es_flat', 'runic ward': 'ward_flat' };
const signed = (n, word) => (/^(?:reduced|less)$/i.test(word) ? -n : +n), short = (w) => SHORT[w.toLowerCase()];
const reserveKey = (word, non, who) => (/^(?:more|less)$/i.test(word) ? 'reserve_more' : 'reserve_eff') + (who ? (non ? '_non_' : '_') + who.toLowerCase() : '');
const one = (key, value, cond, more) => [Object.assign({ key, value, cond: cond || null }, more)];
const POOLS = [
  [/^\+(\d+) to (maximum )?Runic Ward$/i, (m) => one('ward_flat', +m[1], null, { local: !m[2] })],
  [/^(\d+)% (increased|reduced) (maximum )?Runic Ward$/i, (m) => one('ward_pct', signed(m[1], m[2]), null, { local: !m[3] })],
  [/^\+(\d+) to Maximum (Runic Ward|Spirit) (per \d+ .+)$/i, (m) => one(FLAT[m[2].toLowerCase()], +m[1], m[3])],
  [/^Gain additional maximum (Life|Mana) equal to (\d+)% of the (Item (?:Energy Shield|Armour|Evasion Rating) on Equipped .+)$/i, (m) => one(FLAT[m[1].toLowerCase()], m[2] / 100, 'per 1 ' + m[3])],
  [/^Gain (\d+)% of maximum (Life|Mana) as Extra maximum (Energy Shield|Runic Ward|Mana)$/i, (m) => one(short(m[2]) + '_as_' + short(m[3]), +m[1])],
  [/^(\d+)% of maximum (Life|Mana) Converted to (?:maximum )?Energy Shield$/i, (m) => one(short(m[2]) + '_to_es', +m[1])],
  [/^(\d+)% (more|less) (?:maximum (?=Life|Mana))?(Life|Mana|Spirit|Attributes)$/i, (m) => one(short(m[3]) + '_more', signed(m[1], m[2]))],
  [/^(\d+)% (increased|reduced|more|less) (?:Spirit )?Reservation Efficiency of (?:(non-)?(Minion|Companion|Herald|Meta) )?Skills$/i, (m) => one(reserveKey(m[2], m[3], m[4]), signed(m[1], m[2]))],
  [/^(Non-)?(Minion|Companion|Herald|Meta) Skills have (\d+)% (increased|reduced|more|less) (?:Spirit )?Reservation Efficiency$/i, (m) => one(reserveKey(m[4], m[1], m[2]), signed(m[3], m[4]))],
  [/^Persistent Buffs have (\d+)% (more|less) Reservation$/i, (m) => one('reserve_cost_buff', signed(m[1], m[2]))],
  [/^(\d+)% (increased|reduced) maximum Life, Mana and Energy Shield$/i, (m) => ['life_pct', 'mana_pct', 'es_pct'].flatMap((k) => one(k, signed(m[1], m[2])))],
  [/^(\d+)% of Elemental Damage is taken from Mana before Life$/i, (m) => one('mana_first_ele', +m[1])],
  [/^Inherent bonuses gained from Attributes are (doubled)$/i, () => one('attr_bonus', 100)],
  [/^Evasion Rating from Equipped Helmet, Gloves and Boots is (doubled)$/i, () => one('eva_pieces', 100)],
  [/^Evasion Rating from Equipped Body Armour is (halved)$/i, () => one('eva_body', -50)],
  [/^Gain Armour equal to (\d+)% of total Strength Requirements of Equipped Boots, Gloves and Helmet$/i, (m) => one('arm_req_str', +m[1])],
  [/^Reserves (\d+)% of (?:maximum )?Life$/i, (m) => one('life_reserved', +m[1])],
  [/^Totems reserve (\d+) Spirit each$/i, (m) => one('totem_spirit', +m[1])],
  [/^You have no (Spirit)$/i, () => one('no_spirit', 1)],
  [/^Cannot gain (Spirit) from Equipment$/i, () => one('no_gear_spirit', 1)],
  // The passives of a smith work through the body armour. The character wears one at all times, so the line counts like one without this start.
  [/^Body Armour grants (.+)$/i, (m) => linesOf(m[1][0].toUpperCase() + m[1].slice(1))]
];
const poolLine = (text) => { const t = String(text).replace(/^\u2022\s*/, '').trim(); for (const [re, fn] of POOLS) { const m = t.match(re); if (m) return fn(m); } return []; };
function linesOf(text) {
  for (const [re, keys, cond, part] of EXTRA) {
    const m = String(text).match(re);
    if (!m) continue;
    const n = /^\d/.test(m[1]) ? +m[1] : +m[2], value = /^reduced$/i.test(m[2]) ? -n : n;
    return keys.map((key) => Object.assign({ key, value, cond: cond || null }, part ? { parts: { [part]: value } } : null));
  }
  const pool = poolLine(text);
  if (pool.length) return pool;
  // "+N% to Critical Damage Bonus" adds to the bonus. "N% increased" raises the whole bonus, with a condition and in a jewel radius too.
  const more = CRIT_INCREASED.test(text), own = itemText.readStats(text).map((s) => (more && s.key === 'crit_dmg' ? Object.assign({}, s, { key: 'crit_dmg_pct' }) : s));
  // A text of several lines with no key as a whole: each line on a pool counts.
  return own.length || !/\n/.test(text) ? own : String(text).split('\n').flatMap(poolLine);
}
// Adds a stat with its parts to a sum.
const addTo = (sums, s, times) => { const x = times === undefined ? 1 : times; sums[s.key] = (sums[s.key] || 0) + s.value * x; if (s.parts) for (const [k, v] of Object.entries(s.parts)) sums[k] = (sums[k] || 0) + v * x; };
const condOf = (s) => Object.assign({ key: s.key, value: s.value, cond: s.cond }, s.parts ? { parts: s.parts } : null);
const CRIT_INCREASED = /\d% (?:increased|reduced) Critical (?:Damage Bonus|Strike Multiplier)/i;
// Maximum resistance lines name the element.
function maxResOf(text) {
  const m = String(text).match(/^\+(\d+)% to (?:(all) )?Maximum (?:(Elemental|Fire|Cold|Lightning|Chaos) )?Resistances?$/i);
  if (!m) return null;
  const v = +m[1], w = (m[3] || 'all').toLowerCase();
  return Object.fromEntries((w === 'all' ? ALL_RES : w === 'elemental' ? ELE : [w]).map((e) => [e, v]));
}

// ---------- the passive tree ----------
// tree: tree.js data. taken: node ids. o: { cls, base: [str, dex, int], guideAttr: { id: 's'|'d'|'i' }, nodes: a solved
// split { str, dex, int } of the attribute nodes, ascendancy, asc: taken ascendancy node ids }.
// Result: { res, attrs, fixed, flex, count, nodesFrom, stats, cond, maxRes, keystones, names, attrIds, guideOf, sockets, radius }.
// names: the lines that name something: [{ key, name, value }], "+1 to Level of all Fire Skills" is { key: 'lvl_named', name: 'Fire', value: 1 }.
// `fixed` is attrs without the attribute nodes. `flex` is the number of attribute nodes with no known attribute.
// attrIds: the taken attribute nodes. guideOf: { id: 'str' } for the ones the guide names. sockets: the taken jewel sockets.
// radius: radiusCounts() of them.
function readTree(tree, taken, o) {
  const opt = o || {}, base = opt.base || [];
  const out = { res: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, attrs: {}, fixed: { str: base[0] || 0, dex: base[1] || 0, int: base[2] || 0 }, flex: 0, count: 0, nodesFrom: null, stats: {}, cond: [], maxRes: {}, keystones: [], names: [], attrIds: [], guideOf: {}, sockets: [], radius: null };
  const guide = { str: 0, dex: 0, int: 0 };
  let guided = 0;
  const line = (text) => {
    const mr = maxResOf(text);
    if (mr) { for (const [e, v] of Object.entries(mr)) out.maxRes[e] = (out.maxRes[e] || 0) + v; return; }
    for (const s of linesOf(text)) {
      if (s.name) { out.names.push({ key: s.key, name: s.name, value: s.value }); continue; }
      if (s.cond) { out.cond.push(condOf(s)); continue; }
      if (s.key.startsWith('res_') && s.key.slice(4) in out.res) out.res[s.key.slice(4)] += s.value;
      else if (ATTR.includes(s.key)) out.fixed[s.key] += s.value;
      else addTo(out.stats, s);
    }
  };
  const nodes = (tree && tree.nodes) || {};
  for (const id of taken || []) {
    const n = nodes[id];
    if (!n) continue;
    if (n[2] === 6) { out.count++; out.attrIds.push(+id); const a = LETTER[(opt.guideAttr || {})[id]]; if (a) { guide[a]++; guided++; out.guideOf[id] = a; } continue; }
    if (n[2] === 3) out.sockets.push(+id);
    if (n[2] === 2) out.keystones.push(n[3]);
    for (const t of (n[7] && n[7][opt.cls] && n[7][opt.cls][1]) || n[4] || []) line(String(t));
  }
  const an = (((tree && tree.asc) || {})[opt.ascendancy] || {}).nodes || {};
  for (const id of opt.asc || []) for (const t of (an[id] && an[id][4]) || []) line(String(t));
  out.radius = radiusCounts(nodes, taken, out.sockets);
  // A split solved from the panel holds for as many nodes as it was solved with. Nodes taken later have no attribute yet.
  const n = opt.nodes, solved = n ? ATTR.reduce((s, k) => s + (n[k] || 0), 0) : 0;
  const use = n && solved > 0 && solved <= out.count ? n : guide;
  out.nodesFrom = use === n ? 'panel' : guided ? 'guide' : null;
  out.flex = out.count - (use === n ? solved : guided);
  for (const k of ATTR) out.attrs[k] = out.fixed[k] + (use[k] || 0) * NODE;
  return out;
}
// ---------- jewels with a radius ----------
// "Small Passive Skills in Radius also grant ..." counts once for each taken small passive in the radius of the socket.
// Source of the radii: Path of Building PoE2, src/Modules/Data.lua (jewelRadii) and src/Data/Misc.lua
// (PassiveTreeJewelDistanceMultiplier 0.84). A node is inside when its squared distance is at most radius x radius x 0.84.
// data/tree.js has its positions in the same unit: its orbits measure 82, 164, 334, 488 and 657.
// No text names the socket a jewel is in, so the lowest count of the taken sockets is used. Attribute nodes are left out: no source
// says that they are Small Passive Skills. Both make the figure a lower limit.
const RADII = { Small: 1000, Medium: 1150, Large: 1300, 'Very Large': 1500 };
const RADIUS_FACTOR = 0.84;
function radiusCounts(nodes, taken, sockets) {
  if (!sockets.length) return null;
  const out = {};
  for (const [name, r] of Object.entries(RADII)) {
    const all = sockets.map((id) => {
      const c = nodes[id], n = { small: 0, notable: 0 };
      for (const t of taken || []) { const x = nodes[t]; if (x && x[2] < 2 && (x[0] - c[0]) ** 2 + (x[1] - c[1]) ** 2 <= r * r * RADIUS_FACTOR) n[x[2] ? 'notable' : 'small']++; }
      return n;
    });
    out[name] = { small: Math.min(...all.map((x) => x.small)), notable: Math.min(...all.map((x) => x.notable)) };
  }
  return out;
}
const RADIUS_COND = /^for (Small|Notable) Passive Skills in Radius$/i;
// The jewel with the number of passives its radius lines count for. counts: readTree().radius. An item with no radius is
// returned as it is.
const inTree = new WeakMap();
function withRadius(item, counts) {
  const own = item && (item.props || {}).Radius;
  if (!own || !counts) return item;
  const up = (item.mods || []).flatMap((m) => m.stats || []).map((s) => ({ radius_medium: 'Medium', radius_large: 'Large' })[s.key]).find(Boolean), n = counts[up || own];
  if (!n || (item.inRadius && item.inRadius.small === n.small && item.inRadius.notable === n.notable)) return item;
  const last = inTree.get(item);
  if (last && last.inRadius.small === n.small && last.inRadius.notable === n.notable) return last;
  const x = Object.assign({}, item, { inRadius: n });
  inTree.set(item, x);
  return x;
}
// The worn set with its jewels as they count in this tree.
const inSockets = (equipped, tree) => (equipped && equipped.jewel && tree && tree.radius ? Object.assign({}, equipped, { jewel: listOf(equipped.jewel).map((j) => withRadius(j, tree.radius)) }) : equipped || {});

// How many attribute nodes went to each attribute. panel, gear and fixed: { str, dex, int }. count: attribute nodes taken.
// null when a rest does not divide by 5, is under 0, or the sum differs from the count.
function solveAttrNodes(panel, gear, fixed, count) {
  if (!panel) return null;
  const out = {};
  for (const k of ATTR) {
    if (panel[k] == null) return null;
    const rest = panel[k] - ((gear || {})[k] || 0) - ((fixed || {})[k] || 0);
    if (rest < 0 || rest % NODE) return null;
    out[k] = rest / NODE;
  }
  return ATTR.reduce((s, k) => s + out[k], 0) === count ? out : null;
}

// ---------- quest rewards ----------
// rows: [{ act, reward, done, manual }]. past: the campaign is over, so a row counts unless it was unticked by hand.
// The Spirit row of the Interlude is left out when the list has Act 5: the panel of 2026-12-27 shows 169 Spirit with 69 from
// gear, which leaves 100 for the rewards. Acts 1 to 6 give 100. The Interlude row would make it 140. Its Life row counts:
// four panels of 2026-12-26 and 2026-12-27 give their Life only with "5% increased Maximum Life" (scanFit.js).
const CAMPAIGN_LEVEL = 70; // from this level on the campaign counts as over
// The quest list of a guide with the rewards of the game. game: the rows of data/quests.json, guide: the rows of the guide or null, each
// [act, area, name, reward]. Result: [{ act, area, name, reward, key, listed }].
//   A guide can name another reward for a quest and can leave quests out. The reward of the game counts. For a quest with a choice
//   of rewards the choice of the guide stands. listed false: the guide has no such row. It counts for the totals and is on no list.
const CHOICE = new Set(['the venom crypts|venom draught']);
function questList(game, guide) {
  const row = ([act, area, name, reward], listed) => ({ act, area, name, reward, key: area + '|' + name, listed }), id = (r) => (r[1] + '|' + r[2]).toLowerCase();
  if (!guide || !guide.length) return game.map((r) => row(r, true));
  const own = new Map(game.map((r) => [id(r), r])), has = new Set(guide.map(id));
  return guide.map((r) => { const g = own.get(id(r)); return row(g && !CHOICE.has(id(r)) ? [r[0], r[1], r[2], g[3]] : r, true); }).concat(game.filter((r) => !has.has(id(r))).map((r) => row(r, false)));
}
function questRows(rows, past) {
  const act5 = (rows || []).some((q) => q.act === 'Act 5');
  return (rows || []).filter((q) => (q.done || (past && !q.manual)) && !(act5 && q.act === 'Interlude' && /Spirit/i.test(q.reward)));
}
// What a reward text gives: [key of the sum, pattern of the amount].
const REWARD = [['spirit', /\+(\d+) to Spirit/i], ['life', /\+(\d+) to maximum Life/i], ['life_pct', /(\d+)% increased maximum Life/i], ['arm_pct', /(\d+)% increased Global Armour/i], ['charm_slots', /\+(\d+) Charm Slot/i]];
function questTotals(rows, past) {
  const sum = Object.fromEntries(REWARD.map(([key]) => [key, 0]));
  for (const { reward } of questRows(rows, past)) for (const [key, amount] of REWARD) sum[key] += Number((amount.exec(String(reward)) || [0, 0])[1]);
  return sum;
}

// ---------- gems ----------
const maxGemLevel = (level) => { let n = 1; GEMS.levelReq.forEach((r, i) => { if ((level || 1) >= r) n = i + 1; }); return n; };
// Attribute need of a skill gem at a gem level. share: percent of the attribute in the gem. Source: data/gem-needs.json.
function gemNeed(share, gemLevel) {
  if (!share) return 0;
  const lv = GEMS.levelReq[Math.min(GEMS.levelReq.length, Math.max(1, gemLevel)) - 1];
  const v = round((5 + (lv - 3) * 1.7) * Math.pow(share / 100, 0.9)) + 4;
  return v < 8 ? 0 : v;
}
// The highest level a gem runs at with this much of the attribute. 0: under the need of level 1.
function gemLevelAt(share, have, top) {
  let n = 0;
  for (let g = 1; g <= (top || 20); g++) if (gemNeed(share, g) <= have) n = g;
  return n;
}
// ---------- the gems that limit an attribute ----------
// One source for every page: swap() here, the gear plan, the next steps and the tree checks (src/attrCheck.js) use these functions.
// No file states the gem levels. A gem with no known level counts at the highest level that the present total allows.
const shareOf = (gem, key) => (sharesOf(gem) || [])[ATTR.indexOf(key)] || 0;
// A gem that is bound to a monster has a place for its name in the data: "Spectre: {0}". A text leaves it out.
const shown = (name) => String(name).replace(/:?\s*\{\d+\}/g, '');
const andList = (list) => ((l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join('')))(list.map(shown));
const namesOf = (gems) => (gems || []).map((g) => g[0]);
// The skills that sit in another gem of the stage: { skill: gem }. One with sockets of its own too is not in it.
function hostsOf(gems, hosted) {
  const rows = gemData.rowsOf({ gems, hosted }), own = new Set(rows.filter((r) => !r.host).map((r) => r.skill));
  return Object.fromEntries(rows.filter((r) => r.host && !own.has(r.skill)).map((r) => [r.skill, r.host]));
}
// Gems that need no attributes of the character while they sit in another gem: gem -> that gem. The table heldIn of data/score-rules.json.
// Ezomyte Standard: "Socketed Curse Skills ignore Attribute Requirements". Summon Squire: the Squire uses its own attributes.
const hostOf = (gem) => (rules().heldIn || {})[gem];
const frees = (host) => Object.values(rules().heldIn || {}).includes(host); // such a gem frees every skill in it
// The gems of the list that need nothing: [{ gem, host, keys: the attributes the gem needs in a socket of its own }]. skills: the skills of the guide with sockets of their own. A gem that is one of
// them counts, and so does a gem with a typed level. The sockets in game are not read.
// hosted: hostsOf() of the stage. A skill the guide puts in one of these gems needs nothing, with a typed level too.
function waived(gems, skills, gemLevels, hosted) {
  const own = new Set(skills || []), levels = gemLevels || {}, held = hosted || {}, sits = (g) => has(held, g) && frees(held[g]);
  return [...new Set(gems || [])].filter((g) => sits(g) || (own.has(hostOf(g)) && !own.has(g) && !levels[g])).map((gem) => ({ gem, host: sits(gem) ? held[gem] : hostOf(gem), keys: ATTR.filter((k) => shareOf(gem, k)) }));
}
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// The gems with no known level that need more than a figure counts: { need, gems, level }, null with none.
// o: { key, need: the figure, have, gems: [names], gemLevels: { name: level }, level (character) }. With a total they count at the highest level it
// allows, with have null at the highest level of the character.
function uncounted(o) {
  const levels = o.gemLevels || {}, none = o.have === null || o.have === undefined, top = o.level ? maxGemLevel(o.level) : 20;
  const rows = [...new Set(o.gems || [])].filter((g) => shareOf(g, o.key) && !levels[g]).map((gem) => { const share = shareOf(gem, o.key), level = none ? top : gemLevelAt(share, o.have, top); return { gem, level, need: level ? gemNeed(share, level) : 0 }; });
  const need = Math.max(0, ...rows.map((r) => r.need)), at = rows.filter((r) => r.need === need);
  return need > (o.need || 0) ? { need, gems: at.map((r) => r.gem), level: at[0].level } : null;
}
// The gems that can be in use: the gems of the stage without the ones that need nothing, and C.more, the gems the goals of the build name for the same stage.
function inUse(C) {
  const names = namesOf(C.gems), all = names.concat(C.more || []), off = waived(all, names, C.gemLevels, hostsOf(C.gems, C.phase && C.phase.hosted));
  return all.filter((g) => !off.some((w) => w.gem === g));
}
// uncounted() for the model of a character. null with none, and for a need the user typed.
function openNeed(C, k, have) {
  const n = C && C.need && C.need[k];
  return !n || n.from === 'set' ? null : uncounted({ key: k, need: n.need, have, gems: inUse(C), gemLevels: C.gemLevels, level: C.level });
}
const openText = (x) => (x ? 'Not counted: ' + andList(x.gems) + ' at gem level ' + x.level + ' need' + (x.gems.length === 1 ? 's ' : ' ') + x.need : '');
// The build's main skill, as the stage spells it: the setting, the skill the stage plays (buildProfile.stageSkill), the skill of the profile when the stage has it, the
// attack of gem-needs.json that the stage links the most supports to, the skill of the profile. A skill in another gem counts too. null: not known.
function mainSkill(build, phase, profile) {
  const set = build && ((build.settings || {}).mainSkill || build.mainSkill), gems = (phase && phase.gems) || [], P = profileFor(build, profile), own = P && P.skill;
  if (set) return set;
  const names = own ? gemData.rowsOf(phase).map((r) => r.skill) : [], early = own && names.length && !isLast(build, phase) ? require('./buildProfile').stageSkill(build, phase, own) : null;
  if (early) return early;
  const same = names.find((s) => s === own) || names.find((s) => gemData.fold(s) === gemData.fold(own) || (skillName(s) && skillName(s) === skillName(own)));
  if (same) return same;
  const c = gems.filter(([s]) => OWN.attacks[s]).sort((a, b) => (b[1] || []).length - (a[1] || []).length)[0];
  return c ? c[0] : own || null;
}
// The need of the support gems: 5 of its attribute for each one, all links added up. gems: [[skill, [supports]]].
// Result: { str, dex, int, n: { str: number of gems }, open: [supports with two attributes: the data does not say which one counts] }.
// A guide can name a support without its tier ("Durability"). Every tier has the same attribute.
const SUPPORTS = new Map(); // support -> its attribute, '' for none
const supportAttr = (n) => { if (!SUPPORTS.has(n)) SUPPORTS.set(n, (['', ' I', ' II'].map((x) => gemData.supportOf(n + x)).find(Boolean) || {}).attr || ''); return SUPPORTS.get(n); };
function supportNeeds(gems) {
  const out = { str: 0, dex: 0, int: 0, n: { str: 0, dex: 0, int: 0 }, open: [] };
  for (const x of (gems || []).flatMap((g) => g[1] || [])) {
    const a = supportAttr(x);
    if (a in out.n) { out[a] += GEMS.supportNeed; out.n[a]++; } else if (a && !out.open.includes(x)) out.open.push(x);
  }
  return out;
}
// The need for each attribute: { str: { need, why }, ... }. The highest of the guide's figure (the sum of its supports),
// the main skill at its level and gems with a known level. A figure the user typed takes the place of all three.
// A guide with no figure: the sum of the support gems it lists.
// o: { guide, typed, gems: [[skill, [supports]]], main, level (character), gemLevels: { name: level } }
function attrNeeds(o) {
  const out = {}, top = maxGemLevel(o.level), levels = o.gemLevels || {}, sums = ATTR.some((k) => +((o.guide || {})[k] || 0) > 0) ? null : supportNeeds(o.gems);
  for (const k of ATTR) {
    const i = ATTR.indexOf(k), typed = +((o.typed || {})[k] || 0);
    let need = +((o.guide || {})[k] || 0), why = need ? 'the support gems of the guide' : '', from = need ? 'guide' : null;
    if (sums && sums[k]) { need = sums[k]; why = sums.n[k] === 1 ? 'one support gem' : 'the ' + sums.n[k] + ' support gems'; from = 'gem'; }
    for (const name of new Set((o.gems || []).map((g) => g[0]).concat(Object.keys(levels)))) {
      const g = sharesOf(name), known = levels[name] || (name === o.main && o.level ? top : 0);
      if (!g || !known) continue;
      const v = gemNeed(g[i], known);
      if (v > need) { need = v; why = shown(name) + ' level ' + known + (levels[name] ? '' : ', assumed'); from = 'gem'; } // assumed: the highest level the character can use
    }
    out[k] = typed > 0 ? { need: typed, why: 'the typed need', from: 'set' } : { need, why, from };
  }
  return out;
}
// What a copied gem says about the character. item: the read text (itemText.readItem). build: the guide. o: { level (character),
// gemLevels: { name: level }, gemCopies: { name: { level, quality, at } } }. null for an item that is no gem.
// Result: { name, sets, level, quality, why }. sets: the gem goes to the list of owned gems. name: as the guide spells it.
// level: the level it runs at, null when the text does not name one. why: the reason nothing or no level was set, as text.
//   A gem with a price note, and a gem no stage of the guide names, set nothing.
//   The level of a gem is the one its required character level belongs to (levelReq). The number in the text can hold levels
//   from gear. A corrupted gem can be one level over it.
//   A gem over the character level has no level: it does not run. A lower copy than the known level, copied or typed, leaves it: a
//   gem does not lose levels, the copy is another one.
function gemCopy(item, build, o) {
  const g = item && item.gem;
  if (!g) return null;
  const want = String(item.name).toLowerCase(), P = o || {}, opt = Object.values((build && build.optional) || {}).flatMap((x) => (x.steps || []).map((s) => s.gem).filter(Boolean));
  const name = ((build && build.phases) || []).flatMap((p) => p.gems || []).concat(opt).flatMap(([s, sup]) => [s].concat(sup || [])).find((x) => x.toLowerCase() === want);
  const out = { name: name || item.name, sets: false, level: null, quality: g.quality || 0, why: '' };
  if (!name) return Object.assign(out, { why: 'Not in this build' });
  if (item.note) return Object.assign(out, { why: 'It has a price note' });
  out.sets = true;
  if (g.kind !== 'skill') return out;
  const req = (item.req || {}).level || 0, by = req ? GEMS.levelReq.indexOf(req) + 1 : 0, top = GEMS.levelReq.length;
  let own = g.own || by || null;
  if (own && item.corrupted && g.level === own + 1) own = g.level;
  if (!own && g.level && g.level <= top) own = g.level;
  if (!own) return Object.assign(out, { why: 'The text names no level' });
  if (P.level && req > P.level) return Object.assign(out, { why: 'It needs level ' + req });
  const old = (P.gemCopies || {})[name], now = (P.gemLevels || {})[name];
  if (now > own) return Object.assign(out, { why: 'Level ' + own + ' copied. Level ' + now + (old && old.level === now ? ' was read before' : ' is typed') + ' and stays' });
  return Object.assign(out, { level: own });
}
// The known gem levels that count for the needs of a stage. A level read from a copy counts for a gem of the stage only: a gem
// of another stage can lie in the stash. A typed level counts always. The level of a gem that needs no attributes in its socket (waived)
// counts for no need. gems: [[skill, [supports]]]. hosted: the table of the stage (phase.hosted).
function stageLevels(levels, copies, gems, hosted) {
  const here = new Set(namesOf(gems)), off = waived(Object.keys(levels || {}), namesOf(gems), null, hostsOf(gems, hosted)).map((w) => w.gem);
  return Object.fromEntries(Object.entries(levels || {}).filter(([k, v]) => !off.includes(k) && (here.has(k) || !((copies || {})[k] && copies[k].level === v))));
}
// Spirit the skills of a stage reserve: gemData.spiritOf() with the supports, the level and the lines on Reservation Efficiency.
// The sum is a minimum: a minion counts once when the player gave no number, a skill with no known cost counts with its lowest one or with 0.
// A skill in another gem reserves nothing of its own. Blasphemy and Enduring Legacy reserve for each skill in them.
// gems: [[skill, [supports], weapon set]]. A skill with a weapon set is on in that set only: the higher sum of the two sets counts.
// o: { levels: { name: gem level }, level (character), counts: { name: number of minions }, typed by the player, used: the number of the main minion that the damage figure counts, profile, maximum: the total Spirit, for costs in percent,
//   sum: (key) => value of a stat of the character, hosted: the table of the stage, quality: { name: gem quality }, bound: phase.bound, the monster a build file names for a bound gem }. A gem with no known level counts at the highest
//   one the character can use.
// Result: { amount, life: percent of Life reserved, rows: [{ name, amount, each, count, percent, life, low, high, why, set }], open: [skills with no
//   known cost], each: [minions that count once], further: [{ gem, each: Spirit for one more, count: the number in the sum, typed,
//   free: how many more cost nothing }] of the minions that reserve Spirit }.
const REACH = { minion: (t) => t.includes('Minion'), companion: (t) => t.includes('Companion'), herald: (t) => t.includes('Herald'), meta: (t) => t.includes('Meta'), totem: (t) => t.includes('Totem'), remnant: (t) => t.includes('Remnant') };
// The tags of a skill. A skill that summons totems can lack the tag: its types have it.
const summons = (k) => (k.types || []).flat().includes('SummonsTotem');
const tagsOf = (k) => (!k ? [] : summons(k) && !k.tags.includes('Totem') ? k.tags.concat('Totem') : k.tags || []);
// Reservation Efficiency of a skill with these tags in percent, "more" lines and "less Reservation" in it.
function efficiencyOf(tags, sum, own) {
  let inc = sum('reserve_eff') + (own || 0), more = 1 + sum('reserve_more') / 100;
  for (const [k, is] of Object.entries(REACH)) { const own = is(tags) ? '_' + k : '_non_' + k; inc += sum('reserve_eff' + own); more *= 1 + sum('reserve_more' + own) / 100; }
  if (tags.includes('Persistent') && tags.includes('Buff')) more /= Math.max(0.01, 1 + sum('reserve_cost_buff') / 100);
  return ((1 + inc / 100) * more - 1) * 100;
}
function spiritNeed(gems, o) {
  const x = o || {}, levels = x.levels || {}, P = x.profile || {}, sum = x.sum || (() => 0), sets = [0, 0, 0], lives = [0, 0, 0], out = { amount: 0, life: 0, rows: [], open: [], each: [], further: [] };
  const say = (list, n) => { if (!list.includes(n)) list.push(n); };
  for (const { skill: s, sups: sup, set, host, held } of gemData.rowsOf({ gems, hosted: x.hosted })) {
    if (host) continue;
    const name = skillName(s), k = name ? gemData.skillOf(name) : null, tags = tagsOf(k), minions = !!(GEMS.spiritByLevel[s] || GEMS.spiritByLevel[name]);
    const main = P.kind === 'minion' && [P.skill, P.minion].some((n) => n && (n === s || skillName(n) === name)), typed = (x.counts || {})[s], count = typed || (main && x.used) || undefined, bound = !!gemData.boundOf(s) || !!(k && k.binds), own = (bound && (x.bound || []).find((b) => b.skill === name)) || null, set1 = own && !x.monster ? { monster: own.monster, row: own.row } : null;
    const c = gemData.spiritOf(s, { level: levels[s] || levels[name] || maxGemLevel(x.level || 100), supports: sup, sockets: Math.max(1, held.length), count: minions ? count || 1 : count, efficiency: efficiencyOf(tags, sum, gemData.qualityReserve(name, (x.quality || {})[s])), maximum: x.maximum, monster: (main && bound && (x.monster || P.minion)) || undefined, ...set1 });
    // A name that is no skill of the data: a support or a text of the guide. It is not known when nothing else has it.
    if (!name) { if (!TAGS[s] || (!TAGS[s].support && (TAGS[s].tags || []).includes('persistent'))) { say(out.open, s); out.rows.push({ name: s, amount: null, why: c.why }); } continue; }
    const amount = c.amount != null ? c.amount : c.low || 0, at = gemData.setNo(set);
    if (!amount && !c.life && c.amount != null && !minions) continue;
    out.rows.push(Object.assign({ name: s }, c, count ? { count } : null, at ? { set: at } : null));
    if (c.amount == null) say(out.open, s); else if (minions || (bound && c.each !== undefined)) {
      const one = c.each !== undefined ? c.each : amount;
      if (amount && !count) say(out.each, s);
      if (one > 0) out.further.push(Object.assign({ gem: s, each: one, count: count || 1, typed: !!typed }, c.free > (count || 1) ? { free: c.free - (count || 1) } : null));
    }
    sets[at] += amount; lives[at] += c.life || 0;
  }
  out.amount = sets[0] + Math.max(sets[1], sets[2]);
  out.life = lives[0] + Math.max(lives[1], lives[2]);
  return out;
}
const spiritCost = (gems, levels, level, o) => spiritNeed(gems, Object.assign({ levels, level }, o)).amount;
// The skills that can reserve Spirit and have no known cost.
const spiritOpen = (gems, o) => spiritNeed(gems, o).open;
// Spirit from the text of a scan: the screen shows "7/169", free and total, under the word Spirit. expect: the
// calculated total. A pair counts when its second number is within 15 of it.
function spiritPair(text, expect) {
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/\bSpirit\b/i.test(lines[i])) continue;
    for (const l of lines.slice(i, i + 4)) {
      const m = l.trim().match(/^(\d{1,3})\s*\/\s*(\d{1,3})$/);
      if (m && +m[1] <= +m[2] && (!expect || Math.abs(+m[2] - expect) <= 15)) return { free: +m[1], total: +m[2], reserved: +m[2] - +m[1] };
    }
  }
  return null;
}

// ---------- worn gear ----------
const read = new WeakMap(); // item -> its sums, once for armour slots, once for weapon slots, once for the others
function itemSums(item, slot) {
  const kind = isWeapon(slot, item) ? 'w' : ARMOUR_SLOTS.has(slot) || /^(weapon|offhand)/.test(slot) ? 'a' : 'j';
  const seen = read.get(item) || {};
  if (seen[kind]) return seen[kind];
  const s = { stats: {}, cond: [], maxRes: {}, names: [], unread: [], armour: 0, evasion: 0, es: 0, ward: 0, block: 0 };
  for (const m of item.mods || []) {
    const mr = maxResOf(m.text);
    if (mr) { for (const [e, v] of Object.entries(mr)) s.maxRes[e] = (s.maxRes[e] || 0) + v; continue; }
    const st = linesOf(m.text);
    if (!st.length) s.unread.push(m.text);
    for (const x of st) {
      if (x.name) { s.names.push({ key: x.key, name: x.name, value: x.value }); continue; }
      const near = x.cond && item.inRadius ? x.cond.match(RADIUS_COND) : null;
      if (near) { addTo(s.stats, x, item.inRadius[near[1].toLowerCase()]); continue; }
      if (x.cond) { s.cond.push(condOf(x)); continue; }
      if ((kind === 'a' && (LOCAL_ARMOUR.has(x.key) || (x.local && /^ward_/.test(x.key)))) || (kind === 'w' && LOCAL_WEAPON.has(x.key))) continue;
      addTo(s.stats, x);
    }
  }
  const p = item.props || {};
  if (intOf(p.Spirit) > 0) { s.stats.spirit = intOf(p.Spirit); delete s.stats.spirit_pct; } // the figure of a sceptre. Its own Spirit lines are in it
  if (kind === 'a') { s.armour = intOf(p.Armour); s.evasion = intOf(p['Evasion Rating']); s.es = intOf(p['Energy Shield']); s.ward = intOf(p['Runic Ward']); s.block = intOf(p['Block chance']); }
  seen[kind] = s; read.set(item, seen);
  return s;
}
// Sums over the worn set. pieces: [{ slot, idx, item }]. steps: the lines of perLines(). A piece of the other weapon set is in the list for its attribute need. Its lines do not
// count while the first set is in hand.
function gearSums(equipped) {
  const out = { stats: {}, cond: [], maxRes: {}, names: [], unread: [], armour: 0, evasion: 0, es: 0, ward: 0, block: 0, pieces: [], steps: [] };
  for (const [slot, val] of Object.entries(equipped || {})) if (!NOT_WORN.test(slot)) listOf(val).forEach((item, idx) => {
    out.pieces.push({ slot, idx, item });
    if (OTHER_SET.test(slot)) return;
    const s = itemSums(item, slot);
    for (const [k, v] of Object.entries(s.stats)) out.stats[k] = (out.stats[k] || 0) + v;
    for (const [k, v] of Object.entries(s.maxRes)) out.maxRes[k] = (out.maxRes[k] || 0) + v;
    for (const k of ['armour', 'evasion', 'es', 'ward', 'block']) out[k] += s[k];
    out.cond.push(...s.cond); out.unread.push(...s.unread);
    if (s.cond.length) out.steps.push(...stepsIn(s.cond));
    out.names.push(...s.names.map((n) => Object.assign({ slot }, n)));
  });
  return out;
}
// A set with one piece replaced. idx: the place in the list of rings or jewels. item null: the piece is taken off.
function withPiece(equipped, slot, item, idx) {
  const eq = Object.assign({}, equipped);
  if (MANY.has(slot)) { const l = listOf(eq[slot]).slice(); if (item) l[Math.min(idx || 0, l.length)] = item; else l.splice(idx || 0, 1); eq[slot] = l; }
  else if (item) eq[slot] = item; else delete eq[slot];
  return eq;
}

// A piece as it counts in the slot: a jewel with a radius counts the passives of this tree.
const inTreeOf = (C, slot, item) => (slot === 'jewel' && item && C.tree ? withRadius(item, C.tree.radius) : item);

// ---------- the model ----------
// o: {
//   equipped   { weapon: item, ring: [item, item], ... }            gearPlan / character.toEquipped shape
//   level      character level
//   build, phase                                                     phase.gems and phase.attrs of the guide's stage
//   res        { fire, cold, lightning, chaos } now, past the cap    gearPlan.needsOf
//   resFrom    'panel' | 'estimate'
//   attrs      { str, dex, int } now, flex: attribute nodes with no known attribute, attrFrom
//   attrLow, attrHigh, attrKnown   the range of the totals and whether it is one figure (scanFit.rangeOf). Without them attrs is
//              known and flex nodes can be added to any attribute. With attrKnown false attrs is an assumption: no limit is
//              read from it, only from the range
//   need       attrNeeds() result
//   tree       readTree() result
//   quest      questTotals() result
//   panel      { life, spirit, gearLife, gearStr, gearSpirit, lifeStr, lifePct, lifeLevel } from the last scan, or null
//   reserved   Spirit reserved, from a scan (spiritPair), or null
//   charms     number of charms worn
//   gemLevels  { name: level } of gems with a known level
//   more       names of gems that can be in use and are not in the guide (gearPlan.withGoalGems)
//   style      'melee' | 'ranged' | 'spell' | 'minion', build.style when it is not given, then the one of the profile
//   apsMin     weapon attack rate minimum. It counts for melee and ranged builds only. Not given: apsDefault(). 0: no minimum
//   profile    the profile of the build (buildProfile.profileOf), build.profile when it is not given
//   counts     { name: number } of minions in use, typed by the player
//   gemQuality { name: quality } of gems with a known quality. It counts for the Spirit they reserve
// }
function styleFor(P) {
  if (!P || !P.kind) return null;
  if (P.kind === 'minion') return 'minion';
  const k = P.skill && gemData.skillOf(P.damageSkill || P.skill), tags = (k && k.tags) || [];
  return tags.includes('Attack') ? (tags.includes('Melee') ? 'melee' : 'ranged') : P.kind === 'attack' || P.kind === 'bleed' ? 'melee' : 'spell';
}
// The stage is the last one of the guide, or the guide has no stages. The figures of the profile belong to that state.
const isLast = (build, phase) => !build || !(build.phases || []).length || build.phases[build.phases.length - 1] === phase;
// The gems of the stage. A last stage that names none has the ones of the profile. profile: build.profile when it is not given.
// A skill in a gem that frees it (Summon Squire) needs nothing and has no row here.
const gemsFor = (build, phase, profile) => {
  const own = (phase && phase.gems) || [], P = profileFor(build, profile);
  if (!own.length) return !P || !isLast(build, phase) ? own : P.gems || own;
  const held = phase.hosted ? hostsOf(own, phase.hosted) : {};
  return Object.keys(held).some((s) => frees(held[s])) ? own.filter((g) => !(has(held, g[0]) && frees(held[g[0]]))) : own;
};
function model(o) {
  const profile = profileFor(o.build, o.profile), style = o.style || (o.build && o.build.style) || styleFor(profile) || 'melee', main = mainSkill(o.build, o.phase, profile), gems = (o.phase && o.phase.gems) || [];
  const more = (o.flex || 0) * NODE, plus = o.attrs ? Object.fromEntries(ATTR.map((k) => [k, (o.attrs[k] || 0) + more])) : null;
  const C = Object.assign({ flex: 0, attrLow: o.attrs || null, attrHigh: plus, attrKnown: true, charms: 0, reserved: null, panel: null, gemLevels: {}, life: null, spirit: null, mana: null }, o, {
    equipped: o.equipped || {}, tree: o.tree || null, quest: o.quest || null, main, gems, style, profile, apsMin: /^(melee|ranged)$/.test(style) ? o.apsMin || apsDefault(o.build, o.phase, profile) : 0,
    need: o.need || attrNeeds({ guide: o.phase && o.phase.attrs, gems: gemsFor(o.build, o.phase, profile), main, level: o.level, gemLevels: o.gemLevels })
  });
  // The panel figures, moved by what the gear changed since the scan. A Life figure far from the sum of the known parts and
  // a Spirit figure under the Spirit of the gear are misreads of the scan and are not used.
  const p = C.panel;
  if (p && (p.life || p.spirit != null || p.mana)) {
    const G = gearSums(C.equipped), g = G.stats, X = poolsOf(C, G);
    const sum = 16 + 12 * (C.level || 1) + (g.life || 0);
    // Much Strength or a "more Life" passive puts the Life far over that sum. The figure is then compared with the full estimate.
    const est = C.attrs ? (sum + ((C.quest && C.quest.life) || 0) + lineSum(C.tree, null, 'life') + X.life.add + (C.attrs.str || 0) * lifePerStr(C, G)) * X.life.k : 0, wide = est > sum * 1.8 ? [est * 0.7, est * 1.3] : est && est < sum * 0.75 ? [est * 0.8, sum * 1.8] : [sum * 0.6, sum * 1.8];
    if (p.life > wide[0] && p.life < wide[1]) {
      // Strength: the change of the total when both are known, else the change of the gear.
      const str = p.lifeStr != null && C.attrs && C.attrKnown ? C.attrs.str - p.lifeStr : (g.str || 0) - (p.gearStr || 0), pct1 = pctOf(C, G, 'life_pct'), pct0 = p.lifePct == null ? pct1 : p.lifePct, other = X.life.k / (1 + pct1 / 100);
      const move = p.gearLife == null ? 0 : (g.life || 0) - p.gearLife + str * lifePerStr(C, G), up = p.lifeLevel && C.level > p.lifeLevel ? 12 * (C.level - p.lifeLevel) : 0;
      C.life = round((p.life / (1 + pct0 / 100) / other + move + up) * (1 + pct1 / 100) * other);
    }
    if (p.spirit != null && p.spirit >= (X.gearSpirit ? p.gearSpirit || 0 : 0)) C.spirit = p.spirit + (p.gearSpirit == null || !X.gearSpirit ? 0 : round(((g.spirit || 0) - p.gearSpirit) * X.spirit.k));
    // Mana counts with the gear figures of its scan only, and when it is near the estimate.
    if (p.mana && p.gearMana != null && C.attrs) {
      const base = 30 + 4 * (C.level || 1) + lineSum(C.tree, G, 'mana') + X.mana.add + (C.attrs.int || 0) * manaPerInt(C, G), raw = p.mana / X.mana.k;
      if (raw > base * 0.7 && raw < base * 1.4) C.mana = round((raw + (g.mana || 0) - p.gearMana + ((g.int || 0) - (p.gearInt || 0)) * manaPerInt(C, G) + (p.lifeLevel && C.level > p.lifeLevel ? 4 * (C.level - p.lifeLevel) : 0)) * X.mana.k);
    }
  }
  return C;
}
// Quality an item can still get: the factor from its quality to 20%. 1 for an item at 20% or more and for one that takes no currency.
const qualityFactor = (item) => (item.corrupted || item.mirrored || item.unmodifiable || !((item.quality || 0) < 20) ? 1 : 1.2 / (1 + (item.quality || 0) / 100));
const hasKeystone = (C, G, name) => !!(C.tree && C.tree.keystones.includes(name)) || G.names.some((n) => n.key === 'keystone' && n.name.toLowerCase() === name.toLowerCase());
// What the keystones of the tree and the gear change, from the table keystones of data/score-rules.json: { life, lifePerStr, weaponReq, manaFirst, noMana, ... }.
// by: the keystone each value comes from.
const STONES = new Map(), NO_STONE = { by: {} };
function stonesOf(C, G) {
  const own = ((C.tree && C.tree.keystones) || []).concat(G.names.filter((n) => n.key === 'keystone').map((n) => n.name));
  if (!own.length) return NO_STONE;
  const id = own.join('|');
  if (!STONES.has(id)) {
    const T = rules().keystones, out = { by: {} };
    for (const n of own) { const k = T[n] ? n : Object.keys(T).find((x) => x.toLowerCase() === n.toLowerCase()); if (k) for (const [key, v] of Object.entries(T[k])) { out[key] = v; out.by[key] = k; } }
    STONES.set(id, out);
  }
  return STONES.get(id);
}
// The value of a stat of the tree and the gear. Either one can be null.
const statOf = (x, key) => (x && x.stats && x.stats[key]) || 0;
const lineSum = (tree, G, key) => statOf(tree, key) + statOf(G, key);
// Life for each point of Strength: 2, or the figure of a keystone (Giant's Blood halves it, as its text says). Mana for each point of Intelligence: 2, or none
// with "Gain no inherent bonus from Intelligence". The formulas are in scanFit.js. attr_bonus: a passive that raises both.
const bonus = (C, G) => 1 + lineSum(C.tree, G, 'attr_bonus') / 100;
const lifePerStr = (C, G) => (stonesOf(C, G).lifePerStr || 2) * bonus(C, G);
const manaPerInt = (C, G) => (lineSum(C.tree, G, 'no_int_bonus') ? 0 : 2 * bonus(C, G));
// Percent lines on one attribute: "15% increased Dexterity" and "5% increased Attributes", from gear and passives. "20% less Attributes" is in the figure.
const attrPct = (tree, stats, k) => {
  const inc = ['attrs_pct', k + '_pct'].reduce((n, x) => n + ((tree && tree.stats[x]) || 0) + (stats[x] || 0), 0), less = ((tree && tree.stats.attrs_more) || 0) + (stats.attrs_more || 0);
  return less ? ((1 + inc / 100) * (1 + less / 100) - 1) * 100 : inc;
};
const pctOf = (C, G, key) => ((C.tree && C.tree.stats[key]) || 0) + (G.stats[key] || 0) + ((C.quest && C.quest[key]) || 0);
// "more" and "less" lines of the tree and of the gear. Lines of one of the two add up here: the data has one line of a kind.
const moreOf = (C, G, key) => (1 + ((C.tree && C.tree.stats[key]) || 0) / 100) * (1 + (G.stats[key] || 0) / 100);
// ---------- lines that count for each part of another figure ----------
// "+1 to Maximum Energy Shield per 8 Maximum Life", "+1 to Spirit for every 20 Evasion Rating on Equipped Body Armour". "3% increased Evasion Rating per 10 Intelligence". Parts under a
// full step do not count.
const PER = /^(?:per|for every) (\d+) (?:(Maximum Life|Strength|Dexterity|Intelligence)|(?:Item )?(Armour and Evasion|Armour|Evasion(?: Rating)?|Energy Shield) on Equipped (Body Armour|Helmet|Gloves|Boots))$/i, PER_CHARM = /^for each of your empty Charm slots$/i;
const PIECE = { 'body armour': 'body', helmet: 'helmet', gloves: 'gloves', boots: 'boots' }, OF_PIECE = { armour: ['armour'], evasion: ['evasion'], 'evasion rating': ['evasion'], 'armour and evasion': ['armour', 'evasion'], 'energy shield': ['es'] };
const STEPS = new WeakMap(), NONE = [];
// The lines of a list that count this way: [{ key, value, charms } or { key, value, step, of: [sums of the piece], slot } or { key, value, step, by: 'life' or an attribute }].
function stepsIn(list) {
  if (!list || !list.length) return NONE;
  const old = STEPS.get(list);
  if (old && old.n === list.length) return old.rows;
  const rows = list.map((s) => {
    const m = PER.exec(s.cond);
    return m && m[2] ? { key: s.key, value: s.value, step: +m[1], by: ATTR.find((k) => ATTR_NAME[k].toLowerCase() === m[2].toLowerCase()) || 'life' } : m ? { key: s.key, value: s.value, step: +m[1], of: OF_PIECE[m[3].toLowerCase()], slot: PIECE[m[4].toLowerCase()] } : PER_CHARM.test(s.cond) ? { key: s.key, value: s.value, charms: true } : null;
  }).filter(Boolean);
  STEPS.set(list, { n: list.length, rows });
  return rows;
}
// The sum of these lines for one stat. at: { life, str, dex, int, charms: empty charm slots }.
function perLines(C, G, key, at) {
  let sum = 0;
  for (const list of [C.tree ? stepsIn(C.tree.cond) : NONE, G.steps || NONE]) for (const s of list) {
    if (s.key !== key) continue;
    if (s.charms) { sum += s.value * Math.max(0, (at && at.charms) || 0); continue; }
    const piece = s.slot && G.pieces.find((x) => x.slot === s.slot), sums = piece && itemSums(piece.item, piece.slot);
    sum += Math.floor((s.by ? (at && at[s.by]) || 0 : sums ? s.of.reduce((n, k) => n + sums[k], 0) : 0) / s.step) * s.value;
  }
  return sum;
}
// The factors of the pools with this set, for scanFit.js too. C needs tree and quest. life.k: increased, more, and the share that is not converted. add: what lines give for each part of a worn piece.
function poolsOf(C, G) {
  const turned = (k) => 1 - Math.min(100, lineSum(C.tree, G, k)) / 100;
  return {
    life: { k: (1 + pctOf(C, G, 'life_pct') / 100) * moreOf(C, G, 'life_more') * turned('life_to_es'), add: perLines(C, G, 'life', null) },
    mana: { k: (1 + lineSum(C.tree, G, 'mana_pct') / 100) * moreOf(C, G, 'mana_more') * turned('mana_to_es'), add: 0 },
    spirit: { k: (1 + lineSum(C.tree, G, 'spirit_pct') / 100) * moreOf(C, G, 'spirit_more') }, gearSpirit: !lineSum(C.tree, G, 'no_gear_spirit')
  };
}

// The figures with another set worn. now: gearSums of the set the known figures belong to.
// Result: { gear, res, attrs, low, high, max, life, spirit, charmSlots, aps, ward, mana, manaFirst, immune, ... }.
//   lifeStep   Life for one more point of Strength. lifeFrom: Life before increases, the base of what is gained or converted from it
//   ward       maximum Runic Ward, 0 without any
//   mana       maximum Mana before Energy Shield turns into it (damageModel.layersOf counts that). null: Intelligence is not known
//   manaFirst  percent of damage taken from Mana before Life. manaFirstEle: the figure for elemental damage where it is higher
//   lifeReserved   percent of Life that passives reserve
//   apsOff     attack rate of a second weapon
// Energy Shield that comes from Life, Mana or another piece is in gear.stats.es_flat: increases of Energy Shield count for it. Armour and evasion the same.
function figures(C, equipped, now) {
  const G = gearSums(equipped), was = now || G, X = poolsOf(C, G), X0 = now ? poolsOf(C, was) : X, stones = stonesOf(C, G);
  const d = (k) => (G.stats[k] || 0) - (was.stats[k] || 0);
  const out = { gear: G, res: null, attrs: null, low: null, high: null, max: {}, life: null, spirit: null, charmSlots: null, aps: null, ward: 0, mana: null, manaFirst: 0 };
  for (const e of ALL_RES) out.max[e] = Math.min(RES_MAX, RES_CAP + (G.maxRes[e] || 0) + ((C.tree && C.tree.maxRes[e]) || 0));
  if (C.res) out.res = Object.fromEntries(ALL_RES.map((e) => [e, (C.res[e] || 0) + d('res_' + e)]));
  const move = (from) => Object.fromEntries(ATTR.map((k) => {
    const p0 = attrPct(C.tree, was.stats, k), p1 = attrPct(C.tree, G.stats, k), have = from[k] || 0;
    return [k, p0 || p1 ? round((have / (1 + p0 / 100) + d(k)) * (1 + p1 / 100)) : have + d(k)];
  }));
  if (C.attrs) { out.attrs = move(C.attrs); out.low = move(C.attrLow); out.high = move(C.attrHigh); }
  const strUp = out.attrs ? out.attrs.str - (C.attrs.str || 0) : d('str');
  // Life: the panel figure moved by the flat Life and the Strength of the gear, or a sum of the known parts.
  const per = lifePerStr(C, G), treeSum = (k) => (C.tree && C.tree.stats[k]) || 0;
  let from = null;
  if (C.life) from = C.life / X0.life.k + d('life') + strUp * per + X.life.add - X0.life.add;
  else if (C.level && G.pieces.length) from = 16 + 12 * C.level + (G.stats.life || 0) + ((C.quest && C.quest.life) || 0) + treeSum('life') + X.life.add + ((out.attrs && out.attrs.str) || 0) * per;
  if (from !== null) { out.life = round(from * X.life.k); out.lifeFrom = from; }
  out.lifeStep = per * X.life.k;
  if (C.quest) out.charmSlots = C.quest.charm_slots + (G.stats.charm_slots || 0) + treeSum('charm_slots');
  // Lines that count for each part of the Life, of a worn piece or of the empty charm slots.
  const at = { ...out.attrs, life: out.life || 0, charms: C.quest ? out.charmSlots - (C.charms || 0) : 0 }, gained = (S, P, a) => (P.gearSpirit ? S.stats.spirit || 0 : 0) + perLines(C, S, 'spirit', a);
  const up = gained(G, X, at);
  if (C.spirit != null) { const old = X0.spirit.k, was0 = now ? gained(was, X0, at) : up; out.spirit = old === 1 && X.spirit.k === 1 ? C.spirit + up - was0 : round(((old ? C.spirit / old : 0) + up - was0) * X.spirit.k); }
  else if (C.quest) { const sum = C.quest.spirit + up + treeSum('spirit'); out.spirit = X.spirit.k === 1 ? sum : round(sum * X.spirit.k); }
  if (out.spirit !== null && lineSum(C.tree, G, 'no_spirit')) out.spirit = 0;
  // Mana: "5% increased Maximum Mana" of the quests is in no panel figure that was read (scanFit.js), so it is left out here too.
  const each = manaPerInt(C, G), int = out.attrs ? out.attrs.int : null, mana0 = 30 + 4 * (C.level || 1) + lineSum(C.tree, G, 'mana') + perLines(C, G, 'mana', at) + (int || 0) * each;
  const manaFrom = C.mana ? C.mana / X0.mana.k + d('mana') + (int === null ? 0 : int - (C.attrs.int || 0)) * each : mana0;
  if (stones.noMana) out.mana = 0; else if (C.mana || int !== null) out.mana = round(manaFrom * X.mana.k);
  const gain = (to) => ((from || 0) * lineSum(C.tree, G, 'life' + to) + (stones.noMana ? 0 : manaFrom * lineSum(C.tree, G, 'mana' + to))) / 100;
  out.ward = round((G.ward + lineSum(C.tree, G, 'ward_flat') + perLines(C, G, 'ward_flat', at) + gain('_as_ward')) * (1 + lineSum(C.tree, G, 'ward_pct') / 100));
  const es = perLines(C, G, 'es_flat', at) + gain('_as_es') + gain('_to_es');
  if (es) G.stats.es_flat = (G.stats.es_flat || 0) + es;
  // Armour and evasion that come from another piece, an attribute or the figures of some pieces. Increases count for them.
  for (const k of ['arm_flat', 'eva_flat', 'arm_pct', 'eva_pct']) { const n = perLines(C, G, k, at); if (n) G.stats[k] = (G.stats[k] || 0) + n; }
  const share = (key, slots, of) => { const n = lineSum(C.tree, G, key); return n ? G.pieces.reduce((s, p) => s + (slots.test(p.slot) ? of(p) : 0), 0) * n / 100 : 0; }, small = /^(helmet|gloves|boots)$/, eva = (p) => itemSums(p.item, p.slot).evasion;
  G.evasion += share('eva_pieces', small, eva) + share('eva_body', /^body$/, eva);
  const req = share('arm_req_str', small, (p) => (p.item.req || {}).str || 0);
  if (req) G.stats.arm_flat = (G.stats.arm_flat || 0) + round(req);
  out.manaFirst = Math.min(100, (stones.manaFirst || 0) + lineSum(C.tree, G, 'mana_first'));
  const ele = Math.min(100, out.manaFirst + lineSum(C.tree, G, 'mana_first_ele')), held = lineSum(C.tree, G, 'life_reserved');
  if (ele > out.manaFirst) out.manaFirstEle = ele;
  if (held) out.lifeReserved = held;
  if (stones.life) { out.life = stones.life; out.immune = !!stones.immuneChaos; } // "Maximum Life is 1. Immune to Chaos Damage and Bleeding"
  const rate = (slot) => { const w = listOf((equipped || {})[slot])[0]; return w && isWeapon(slot, w) && !(slot === 'offhand' && CASTER.test(w.itemClass)) ? parseFloat((w.props || {})['Attacks per Second']) || null : null; };
  out.aps = rate('weapon');
  if (rate('offhand')) out.apsOff = rate('offhand');
  return out;
}
// "tripled by Giant's Blood": the factor of a keystone on the attribute need of Martial Weapons, as text.
const TIMES = { 2: ['doubles', 'doubled'], 3: ['triples', 'tripled'] };
const onWeapon = (st) => '. ' + st.by.weaponReq + ' ' + (TIMES[st.weaponReq] || ['multiplies'])[0] + ' them on the weapon';
const timesText = (q) => (q.tripled ? ' (' + (TIMES[q.times] || [0, 'multiplied'])[1] + ' by ' + q.by + ')' : '');
// "Equipment has no Attribute Requirements" is a dependency: with the piece off, every worn piece needs its attributes.
function depsOf(C, G) {
  const out = [];
  for (const p of G.pieces) {
    if (itemSums(p.item, p.slot).stats.no_req_all) {
      const st = stonesOf(C, G);
      out.push({ key: 'no_req_all', slot: p.slot, name: p.item.name, text: p.item.name + ' removes the attribute requirements of all worn equipment' + (st.weaponReq ? onWeapon(st) : '') });
    }
  }
  return out;
}
// Attributes the worn pieces need: [{ slot, name, k, need, tripled, times, by }]. The figures are the ones of the item text. The game
// leaves them out of the text while a worn piece removes all requirements: such an item has no figure here.
// tripled: a keystone multiplies the need of Martial Weapons (Giant's Blood: "Triple Attribute requirements of Martial Weapons"), times and by say
// which one. The item text shows the figure before that. It counts for a weapon in the off-hand too.
const CASTER = /^(Wands|Staves|Sceptres|Foci)$/;
function reqsOf(C, G) {
  if (G.stats.no_req_all) return [];
  const out = [], st = stonesOf(C, G), times = st.weaponReq || 1;
  for (const p of G.pieces) {
    const own = itemSums(p.item, p.slot).stats, weapon = isWeapon(p.slot, p.item);
    if (own.no_req_own) continue;
    for (const k of ATTR) {
      const n = (p.item.req || {})[k] || 0, tripled = weapon && times > 1 && !CASTER.test(p.item.itemClass);
      if (n > 0 && !(weapon && k === 'str' && G.stats.no_req_str_weapon)) out.push(Object.assign({ slot: p.slot, item: p.item, name: p.item.name, k, need: n * (tripled ? times : 1), tripled }, tripled ? { times, by: st.by.weaponReq } : null));
    }
  }
  return out;
}
// The same list for a worn set, with the reason as text: [{ item, slot, k, need, why }].
const wornReqs = (equipped, tree) => reqsOf({ tree: tree || null }, gearSums(equipped)).map((q) => ({ item: q.item, slot: q.slot, k: q.k, need: q.need, why: q.name + timesText(q) }));
// The attributes the character has at least: it wears its gear and runs the gems with a known level.
// Result: { str: { need, why }, dex, int }. tree: readTree() result. gemLevels: { name: level }.
function leastAttrs(equipped, tree, gemLevels) {
  const C = { tree: tree || null }, G = gearSums(equipped), out = Object.fromEntries(ATTR.map((k) => [k, { need: 0, why: '' }]));
  const put = (k, need, why) => { if (need > out[k].need) out[k] = { need, why }; };
  for (const q of reqsOf(C, G)) put(q.k, q.need, q.name + timesText(q));
  for (const [name, lv] of Object.entries(gemLevels || {})) ATTR.forEach((k, i) => { const g = sharesOf(name); if (g && lv) put(k, gemNeed(g[i], lv), shown(name) + ' level ' + lv); });
  return out;
}
// Spirit the stage reserves with this set: { amount, open, each, further, life, rows, guide | buildData, aim, passives }. A scan of the reserve takes the place of the sum.
// The last stage of the guide has the figure of the build data beside the sum when they differ: guide when the build was made from the page of the guide, else buildData. An
// own calculation of the build data is left out. aim: the maximum Spirit the page of the guide asks for.
// passives: 'guide' when no passive of the character is known and the ones of the stage change the sum.
// The sum is kept with the model: it moves only with the lines on the reserve, and with the total when a cost is in percent of it.
const HELD = new WeakMap(), HELD_BY = ['gems', 'gemLevels', 'gemQuality', 'level', 'counts', 'profile', 'tree', 'build', 'phase'];
function reservedOf(C, f) {
  const g = f.gear.stats, old = HELD.get(C);
  let id = '';
  for (const k in g) if (RESERVE.test(k)) id += k + g[k] + '|';
  if (old && old.id === id && (!old.part || old.spirit === f.spirit) && HELD_BY.every((k, i) => old.of[i] === C[k])) return old.x;
  const x = reserveOf(C, f);
  HELD.set(C, { id, x, spirit: f.spirit, part: x.rows.some((r) => r.percent !== undefined), of: HELD_BY.map((k) => C[k]) });
  return x;
}
// False for a skill that comes from an item alone when no worn item grants it.
const isGranted = (C, gem) => (gemData.skillOf(skillName(gem)) || {}).from !== 'item' || Object.values(C.equipped || {}).flat().some((it) => !!it && require('./stageGear').hasKey(it, { skill: skillName(gem) }));
const RESERVE = /^(?:reserve_|totem_spirit$)/; // the stats that change what a skill reserves
// The lines on the reserve of the passives the stage names. The passives of one weapon set are not in it.
const PLANNED = new WeakMap();
let TREE = null;
function plannedReserve(C) {
  const t = C.phase && C.phase.tree, ids = t ? [].concat(t.main || [], t.asc || []) : [];
  if (!ids.length) return null;
  if (!PLANNED.has(t)) {
    if (!TREE) { try { const s = require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'tree.js'), 'utf8'), from = s.indexOf('{', s.indexOf('POE2_TREE =')); TREE = JSON.parse(s.slice(from, s.lastIndexOf('}') + 1)); } catch (e) { TREE = { nodes: {} }; } }
    const stats = readTree(TREE, t.main || [], { cls: (C.build || {}).className, ascendancy: (C.build || {}).ascendancy, asc: t.asc || [] }).stats;
    PLANNED.set(t, { stats: Object.fromEntries(Object.entries(stats).filter(([k]) => RESERVE.test(k))) });
  }
  return PLANNED.get(t);
}
function reserveOf(C, f) {
  const G = f.gear, P = C.profile || null, list = C.gems.length ? C.gems : gemsFor(C.build, C.phase, C.profile), hosted = C.gems.length ? (C.phase || {}).hosted : null;
  const used = P && (P.countTyped || isLast(C.build, C.phase)) ? P.count || 0 : 0; // the number in use that the damage figure counts
  const need = (tree) => {
    const x = spiritNeed(list, { levels: C.gemLevels, level: C.level, counts: C.counts, used, profile: P, maximum: f.spirit || 0, hosted, quality: C.gemQuality, bound: (C.phase || {}).bound, monster: ((C.build || {}).settings || {}).minion, sum: (k) => lineSum(tree, G, k) });
    const each = lineSum(tree, G, 'totem_spirit'), totem = each && list.find(([s]) => skillName(s) && summons(gemData.skillOf(s))), typed = totem ? (C.counts || {})[totem[0]] || (P && P.kind === 'totem' && P.countTyped && P.count) || 0 : 0, n = typed || (P && P.kind === 'totem' && used) || 0;
    if (totem) { x.amount += each * (n || 1); x.further.push({ gem: totem[0], each, count: n || 1, typed: !!typed }); if (!n) x.each.push(totem[0]); }
    return x;
  };
  const plan = C.tree ? null : plannedReserve(C), x = need(plan || C.tree), S = P && P.spirit, page = !!(S && S.want && P.address && C.phase && C.phase.max >= CAMPAIGN_LEVEL), said = (page || isLast(C.build, C.phase)) && S; // the maximum the page of the guide asks for counts for each stage after the campaign
  if (plan && Object.keys(plan.stats).length && need(null).amount !== x.amount) x.passives = 'guide';
  if (said && said.need != null && !said.sum && said.need !== x.amount) { if (said.want) { if (P.address) x.aim = said.need; } else x[P.address ? 'guide' : 'buildData'] = said.need; }
  return x;
}

// The Spirit that these skills of the stage reserve, each with its number in use. names: skills. A skill the stage does not have counts nothing.
function spiritFor(C, names) {
  const has2 = new Set(names || []), all = C.gems.length ? C.gems : gemsFor(C.build, C.phase, C.profile), gems = all.filter(([s]) => has2.has(s));
  return gems.length ? reserveOf(Object.assign({}, C, { gems }), figures(C, C.equipped)).amount || 0 : 0;
}

// The Spirit of the character and the need of any gems with any number of minions, for src/minionPlan.js. total: the maximum for a cost in percent.
function spiritCalc(C) {
  const f = figures(C, C.equipped), none = { amount: 0, life: 0, rows: [], open: [], each: [], further: [] };
  return { total: f.spirit, from: C.spirit != null ? 'panel' : 'estimate', need: (gems, counts, total) => (gems.length ? reserveOf(Object.assign({}, C, { gems, counts }), Object.assign({}, f, total == null ? null : { spirit: total })) : none) };
}

// The parts of the Spirit need, for the page: { rows: [{ name, amount, each, n: how often each counts, held: true when it counts for each skill in the gem, set: the weapon set it counts in }], quality: the need with 20% quality on
// the gems whose quality is not known, other: the total with the other weapon set in hand }. quality and other are left out when they change nothing.
// other: otherSet() of src/character.js. No rows with a scan of the reserved Spirit. null: nothing to show.
function spiritParts(C, other) {
  const f = figures(C, C.equipped), need = C.reserved == null ? reservedOf(C, f) : null, o = other || {}, out = { rows: [] };
  if (need) out.rows = need.rows.filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount).map((r) => ({ name: r.name, amount: r.amount, ...(r.each > 0 && r.amount > r.each ? { each: r.each, n: round(r.amount / r.each), ...(r.count ? null : { held: true }) } : null), ...(r.set ? { set: r.set } : null) }));
  if (need && need.amount) {
    const best = reserveOf(Object.assign({}, C, { gemQuality: Object.assign(Object.fromEntries(need.rows.map((r) => [r.name, 20])), C.gemQuality) }), f).amount;
    if (best < need.amount) out.quality = best;
  }
  if ((o.weapon || o.offhand) && f.spirit != null) {
    const { offhand, quiver, ...rest } = C.equipped, t = figures(C, Object.assign(rest, { weapon: o.weapon || null, offhand: o.second || o.offhand || null }), gearSums(C.equipped)).spirit;
    if (t != null && t !== f.spirit) out.other = t;
  }
  return out.rows.length || out.other != null ? out : null;
}

function totals(C) {
  const f = figures(C, C.equipped);
  const need = C.reserved == null ? reservedOf(C, f) : null, reserved = need ? need.amount || null : C.reserved, open = need ? need.open : [], each = need ? need.each : [], str = (n) => round(f.life + (n - f.attrs.str) * f.lifeStep);
  return {
    // Life with no panel figure and a Strength total that is not known: from the lowest to the highest total.
    lifeRange: C.life || C.attrKnown || !f.attrs || f.life == null || f.immune ? null : [str(f.low.str), str(f.high.str)],
    res: f.res, max: f.max, attrs: f.attrs, attrRange: f.attrs ? Object.fromEntries(ATTR.map((k) => [k, [f.low[k], f.high[k]]])) : null, attrKnown: C.attrKnown, life: f.life, charmSlots: listOf(C.equipped.belt).length ? f.charmSlots : null, charms: C.charms || 0,
    // free: from a scan only. The sum of the guide's gems is a minimum. open: skills with no known cost, each: minions that count once, further: the cost of one more of
    // each minion, guide, buildData, aim and passives: see reservedOf(). life: percent of Life reserved in place of Spirit.
    spirit: f.spirit == null ? null : { total: f.spirit, reserved, free: C.reserved == null ? null : f.spirit - reserved, ...(open.length ? { open } : null), ...(each.length ? { each } : null), ...(need && need.further.length ? { further: need.further.map((x) => (x.free && !isGranted(C, x.gem) ? Object.assign({}, x, { unworn: true }) : x)) } : null), ...(need && need.life ? { life: need.life } : null), ...(need ? Object.fromEntries(['guide', 'buildData', 'aim', 'passives'].filter((k) => need[k] != null).map((k) => [k, need[k]])) : null) }, ...(f.immune ? { immune: true } : null),
    // Pools a build can have beside Life and Energy Shield. A build without them has no such field.
    ...(f.ward ? { ward: f.ward } : null), ...(f.mana !== null ? { mana: f.mana } : null), ...(f.manaFirst ? { manaFirst: f.manaFirst } : null),
    needs: C.need, deps: depsOf(C, f.gear), aps: f.aps, apsMin: C.apsMin, unread: f.gear.unread,
    from: { res: C.resFrom || null, attrs: C.attrFrom || null, life: C.life ? 'panel' : 'estimate', spirit: C.spirit != null ? 'panel' : 'estimate', reserved: C.reserved != null ? 'panel' : !reserved ? null : C.gems.length ? 'guide' : 'buildData' }
  };
}

// The skills that turn off without a shield: the list of gem-needs.json and every skill of the gem data that works with a shield only. A skill of a companion
// uses the shield of the companion. A skill that a shield grants, like Raise Shield, is left out.
function shieldSkills(C) {
  const held = hostsOf(C.gems, C.phase && C.phase.hosted);
  return GEMS.needsShield.filter((n) => (gemData.skillOf(n) || {}).from !== 'item' && !(has(held, n) && gemData.holderOf(held[n]) === 'minion'));
}

// ---------- one swap ----------
// slot: 'ring' and 'jewel' take idx, the place in their list. item null: the piece is taken off.
// Result: { res: { fire: [before, after] }, attrs: { str: [before, after, need] } or null when the totals are not known, spirit: [before, after, reserved],
//   charmSlots: [before, after, charms], life: [before, after], aps: [before, after, min] of the weapon in this slot,
//   ward, mana: [before, after] for a build that has them, reserved: [before, after] when the piece changes what the skills reserve,
//   breaks: [text], risks: [text], fixes: [text], repairs: [the runes of fixes as data, see repairs()], left: [breaks no fix ends,
//   while there are fixes for others], unread: [text],
//   hard: true when a dependency is lost }
// breaks: a limit that held before, or a figure under its limit that falls further. The weapon attack rate minimum
// counts for every weapon. An attribute under what the new piece needs, or under what a kept piece needs and had before,
// is a break and sets `hard`. risks: gems of the guide with no known level that the swap can turn off, and an attribute that
// falls while its total is not known. Only the highest total it can have is compared with a need then.
function swap(C, slot, piece, idx) {
  const item = inTreeOf(C, slot, piece);
  const G0 = gearSums(C.equipped), a = figures(C, C.equipped, G0), next = withPiece(C.equipped, slot, item, idx), b = figures(C, next, G0);
  const out = { res: null, attrs: null, spirit: null, charmSlots: null, life: [a.life, b.life], aps: null, breaks: [], risks: [], fixes: [], repairs: [], left: [], unread: item ? itemSums(item, slot).unread : [], hard: false };
  const R = repairs(C, next, b, out), done = new Set(), open = (fixed) => { if (fixed) done.add(out.breaks[out.breaks.length - 1]); };
  // Lost dependency first: it is the reason a swap fails as a whole.
  const kept = new Set(depsOf(C, b.gear).map((x) => x.key));
  for (const x of depsOf(C, a.gear)) if (!kept.has(x.key)) { out.breaks.push('Without ' + x.name + ' all worn equipment needs its attributes again' + (stonesOf(C, b.gear).weaponReq ? onWeapon(stonesOf(C, b.gear)) : '')); out.hard = true; }
  if (slot === 'offhand' && !(b.gear.block > 0)) for (const n of shieldSkills(C)) if (a.gear.block > 0 && C.gems.some((g) => g[0] === n)) { out.breaks.push(n + ' needs a shield'); out.hard = true; }
  if (a.res) {
    out.res = {};
    for (const e of ALL_RES) {
      const x = a.res[e], y = b.res[e];
      out.res[e] = [x, y];
      if (e !== 'chaos' && y < RES_CAP && y < x) { out.breaks.push(RES_NAME[e] + ' falls to ' + round(y) + '%'); open(R.res(e)); }
    }
  }
  const span = (k) => round(b.low[k]) + ' to ' + round(b.high[k]) + ' with this swap', needText = (n) => n.need + (n.from === 'gem' ? ' for ' + n.why : n.from === 'set' ? ', the typed need' : ', the guide figure');
  if (a.attrs && !C.attrKnown) for (const k of ATTR) {
    const n = (C.need && C.need[k]) || { need: 0 }, down = round(a.attrs[k] - b.attrs[k]), x = openNeed(C, k, null), most = Math.max(n.need, x ? x.need : 0);
    if (down <= 0 || !most || b.low[k] >= most) continue;
    if (b.high[k] < n.need) out.breaks.push(ATTR_NAME[k] + ' falls to ' + round(b.high[k]) + ' at most. The need is ' + needText(n));
    else out.risks.push(ATTR_NAME[k] + ' falls by ' + down + '. The total is not known: ' + span(k) + '.' + (n.need ? ' The need is ' + needText(n) + (x ? '. ' : '') : ' ') + openText(x));
  }
  if (a.attrs && C.attrKnown) {
    out.attrs = {};
    const lost = new Map();
    for (const k of ATTR) {
      const n = (C.need && C.need[k]) || { need: 0, why: '' }, flex = (C.flex || 0) * NODE, x = a.attrs[k], y = b.attrs[k];
      out.attrs[k] = [x, y, n.need];
      if (y >= x) continue;
      if (n.need && y + flex < n.need) { out.breaks.push(ATTR_NAME[k] + ' falls to ' + round(y) + ', ' + round(n.need - y - flex) + ' under ' + (n.from === 'set' ? 'what the gems need' : n.from === 'gem' ? 'the need of ' + n.why + ' (' + n.need + ')' : 'the guide figure')); open(R.attr(k, n.need)); }
      const top = maxGemLevel(C.level);
      if (n.from !== 'set') for (const name of inUse(C)) {
        const g = shareOf(name, k);
        if (!g || name === C.main || (C.gemLevels || {})[name]) continue;
        const p = gemLevelAt(g, x + flex, top), q = gemLevelAt(g, y + flex, top);
        if (q < p) { const key = k + p + '/' + q; if (!lost.has(key)) lost.set(key, { k, x, y, p, q, names: [] }); lost.get(key).names.push(name); }
      }
    }
    for (const l of lost.values()) out.risks.push(ATTR_NAME[l.k] + ' ' + round(l.x) + ' to ' + round(l.y) + ': ' + l.names.map(shown).join(', ') + (l.names.length > 1 ? ' run' : ' runs') + ' at gem level ' + l.q + ' at most, ' + l.p + ' before. The levels of these gems are not read');
  }
  if (a.attrs) {
    const short = (f, q) => q.need - f.high[q.k];
    const before = reqsOf(C, a.gear).filter((q) => short(a, q) > 0);
    for (const q of reqsOf(C, b.gear)) {
      if (short(b, q) <= 0) {
        if (!C.attrKnown && b.low[q.k] < q.need && (q.item === item || b.attrs[q.k] < a.attrs[q.k])) out.risks.push(q.name + ' needs ' + q.need + ' ' + ATTR_NAME[q.k] + timesText(q) + '. The total is not known: ' + span(q.k));
        continue;
      }
      if (before.some((x) => x.item === q.item && x.k === q.k)) continue;
      out.breaks.push(q.name + ' needs ' + q.need + ' ' + ATTR_NAME[q.k] + timesText(q) + ', ' + round(C.attrKnown ? b.attrs[q.k] : b.high[q.k]) + (C.attrKnown ? '' : ' at most') + ' with this swap');
      out.hard = true;
      if (C.attrKnown) open(R.attr(q.k, q.need));
    }
  }
  if (a.spirit != null) {
    // Reservation Efficiency on the piece, or a cost in percent of the Spirit, changes the reserve too. A scanned reserve moves by the same share.
    const r0 = reservedOf(C, a).amount, r1 = reservedOf(C, b).amount, was = C.reserved == null ? r0 || null : C.reserved, r = r0 === r1 ? was : C.reserved == null ? r1 || null : r0 ? round(C.reserved * r1 / r0) : was;
    out.spirit = [a.spirit, b.spirit, r];
    if (r !== was) out.reserved = [was, r];
    // The reserved Spirit of the guide's gems is an estimate. It counts only for a character that has that much.
    if (r != null && b.spirit < r && (b.spirit < a.spirit || r > was) && (C.reserved != null || a.spirit >= was)) out.breaks.push((b.spirit < a.spirit ? 'Spirit falls to ' + b.spirit + '. ' + r + ' is reserved' : 'The skills reserve ' + r + ' Spirit in place of ' + was + '. The total is ' + b.spirit) + (C.reserved == null ? ' (estimate)' : '') + ': a reserved skill turns off');
  }
  // A set with no belt saved has no known number of charm slots.
  if (a.charmSlots != null && listOf(C.equipped.belt).length) {
    out.charmSlots = [a.charmSlots, b.charmSlots, C.charms || 0];
    if (b.charmSlots < a.charmSlots && (C.charms || 0) > b.charmSlots) out.breaks.push('Charm slots fall to ' + b.charmSlots + ' for ' + C.charms + ' charms');
  }
  for (const k of ['ward', 'mana']) if (a[k] || b[k]) out[k] = [a[k], b[k]];
  // With two weapons the attacks take turns: each weapon has to reach the minimum.
  const rate = slot === 'weapon' ? 'aps' : slot === 'offhand' ? 'apsOff' : null;
  if (rate && (a[rate] || b[rate])) {
    out.aps = [a[rate] || null, b[rate] || null, C.apsMin];
    if (b[rate] && b[rate] < C.apsMin - 0.004) out.breaks.push('Attack rate ' + b[rate].toFixed(2) + ' is under the minimum of ' + C.apsMin.toFixed(2));
  }
  out.left = out.breaks.filter((t) => !done.has(t)); // the breaks no known change repairs
  return out;
}

// ---------- one change that repairs a break ----------
// Runes: the resistance rune the worn set uses (18%), in an empty socket, in place of a resistance rune whose loss breaks
// nothing, or in place of an armour rune. The repairs of one swap are worked out one after the other on one set of figures:
// a rune that went out is not named again, and its resistance is gone for the next repair.
const RUNE_RES = 18;
// Values of one rune on armour, from data/craft-items.json. The game adds equal runes to one line: two runes of 18% read
// "36% increased Armour, Evasion and Energy Shield".
const RUNE_VALUES = { res: [10, 14, 18, 22], arm: [14, 16, 18, 20] };
const runeKind = (st) => (!st.length ? null : st.every((x) => /^res_/.test(x.key)) ? 'res' : st.every((x) => /^(arm|eva|es)_pct$/.test(x.key)) ? 'arm' : null);
// The sockets of the worn armour: [{ item, slot, rune, count, value, stats }]. rune null: an empty socket. count: runes in
// the line, null when it is not known. value: figure of one rune. With a line of unknown count no socket counts as empty.
function sockets(equipped) {
  const out = [];
  for (const [slot, val] of Object.entries(equipped || {})) {
    if (!ARMOUR_SLOTS.has(slot)) continue;
    for (const it of listOf(val)) {
      if (it.corrupted) continue;
      const lines = (it.mods || []).filter((m) => m.rune), more = Math.max(0, (it.sockets || 0) - lines.length);
      const got = lines.map((rune) => {
        const stats = linesOf(rune.text), steps = RUNE_VALUES[runeKind(stats)] || [], v = stats.length ? stats[0].value : 0;
        let count = more ? null : 1;
        for (let n = 1; n <= more + 1 && steps.length; n++) if (steps.includes(v / n)) { count = n; break; }
        return { item: it, slot, rune, stats, count, value: count ? v / count : v };
      });
      if (got.every((x) => x.count)) for (let n = got.reduce((s, x) => s + x.count, 0); n < (it.sockets || 0); n++) out.push({ item: it, slot, rune: null, stats: [], count: 0, value: 0 });
      out.push(...got);
    }
  }
  return out;
}
// Armour, evasion and Energy Shield of a piece with one armour rune less: "armour 1224 to 1062". gone: runes of the line that
// an earlier repair took out.
function lessDefence(s, gone) {
  const p = s.item.props || {}, out = [];
  for (const [prop, key, name] of [['Armour', 'arm_pct', 'armour'], ['Evasion Rating', 'eva_pct', 'evasion'], ['Energy Shield', 'es_pct', 'Energy Shield']]) {
    const v = intOf(p[prop]);
    if (!v) continue;
    const inc = (s.item.mods || []).reduce((n, m) => n + (m.stats || []).reduce((t, x) => t + (x.key === key && !x.cond ? x.value : 0), 0), 0);
    const at = (n) => round(v * (1 + (inc - s.value * n) / 100) / (1 + inc / 100));
    out.push(name + ' ' + at(gone) + ' to ' + at(gone + 1));
  }
  return out.join(', ');
}
// The repairs of one swap. equipped, b: the set and the figures after it. out: gets the texts (fixes) and the data (repairs):
// { el, slot, item, from, value, less }. from: the rune line that loses a rune, null for an empty socket. value: points of the new
// rune. less: { cold: 18 } the resistances that go with the old rune. res() and attr() return true when the break is repaired.
function repairs(C, equipped, b, out) {
  const res = b.res ? Object.assign({}, b.res) : null, attrs = b.attrs ? Object.assign({}, b.attrs) : null, taken = new Map(), moved = {};
  // Attribute passives set to x now. A tree with no split gives no limit.
  const nodesOf = (x) => (C.tree.attrs && C.tree.attrs[x] != null && C.tree.fixed ? (C.tree.attrs[x] - C.tree.fixed[x]) / NODE + (moved[x] || 0) : Infinity);
  let all = null;
  const used = (s) => taken.get(s) || 0, say = (t) => { if (!out.fixes.includes(t)) out.fixes.push(t); };
  return {
    res(e) {
      const gap = RES_CAP - res[e];
      if (gap <= 0 || gap > RUNE_RES) return gap <= 0;
      all = all || sockets(equipped);
      const word = e[0].toUpperCase() + e.slice(1), rune = 'A +' + RUNE_RES + '% ' + word + ' Resistance rune in ';
      const place = (s) => 'place of ' + (s.count === 1 ? '' : s.count ? 'one of the ' + s.count + ' runes ' : 'a rune of ') + '"' + s.rune.text + '" on ' + s.item.name;
      const take = (s, less, text) => {
        taken.set(s, used(s) + 1); res[e] += RUNE_RES;
        for (const [k, v] of Object.entries(less)) res[k] -= v;
        out.repairs.push({ el: e, slot: s.slot, item: s.item, from: s.rune ? s.rune.text : null, value: RUNE_RES, less });
        say(rune + text);
      };
      const free = all.filter((s) => used(s) < Math.max(1, s.count || 0)), empty = free.find((s) => !s.rune);
      if (empty) { take(empty, {}, 'the empty socket of ' + empty.item.name); return true; }
      for (const s of free) {
        // A resistance rune with points past the cap to spare. Chaos resistance counts like the others here.
        if (runeKind(s.stats) !== 'res' || s.stats.some((x) => x.key === 'res_' + e)) continue;
        const less = Object.fromEntries(s.stats.map((x) => [x.key.slice(4), s.value]));
        if (Object.keys(less).every((k) => res[k] - less[k] >= RES_CAP)) { take(s, less, place(s)); return true; }
      }
      const arm = free.find((s) => s.count && runeKind(s.stats) === 'arm');
      if (arm) { const less = lessDefence(arm, used(arm)); take(arm, {}, place(arm) + (less ? '. That piece goes from ' + less : '')); }
      return !!arm;
    },
    // Attribute nodes: one or two passives moved from an attribute with points to spare.
    attr(k, need) {
      const n = Math.ceil((need - attrs[k] - (C.flex || 0) * NODE) / NODE);
      if (n < 1 || n > 2 || !(C.tree && C.tree.count)) return n < 1;
      // An attribute can go down to the need of the gems and of the worn items, not under it. A gem with no known level counts at the level the total allows.
      const least = (x) => Math.max(((C.need || {})[x] || {}).need || 0, (openNeed(C, x, attrs[x]) || { need: 0 }).need, ...reqsOf(C, b.gear).filter((q) => q.k === x).map((q) => q.need));
      const spare = ATTR.filter((x) => x !== k).map((x) => [x, attrs[x] - least(x)]).filter((x) => x[1] >= n * NODE && nodesOf(x[0]) >= n).sort((x, y) => y[1] - x[1])[0];
      if (!spare) return false;
      attrs[k] += n * NODE; attrs[spare[0]] -= n * NODE; moved[k] = (moved[k] || 0) + n; moved[spare[0]] = (moved[spare[0]] || 0) - n;
      say(n + ' attribute passive' + (n > 1 ? 's' : '') + ' changed from ' + ATTR_NAME[spare[0]] + ' to ' + ATTR_NAME[k]);
      return true;
    }
  };
}

// ---------- a panel scan ----------
// The scan with the gear figures it belongs to and the split of the attribute nodes. tree: readTree() result.
// Result: the scan plus { gearRes, gearAttr, attrPct, gearLife, gearStr, gearSpirit, gearMana, gearInt, nodes }. attrPct: percent lines on each
// attribute at the scan.
function readPanel(sheet, equipped, tree) {
  const g = gearSums(equipped).stats, out = Object.assign({}, sheet);
  if (sheet.res) out.gearRes = Object.fromEntries(ALL_RES.map((e) => [e, g['res_' + e] || 0]));
  if (sheet.attrs) {
    out.gearAttr = Object.fromEntries(ATTR.map((k) => [k, g[k] || 0]));
    // A percent line on attributes makes the rest no multiple of 5: no split then.
    out.attrPct = Object.fromEntries(ATTR.map((k) => [k, attrPct(tree, g, k)]));
    const n = tree && !ATTR.some((k) => out.attrPct[k]) ? solveAttrNodes(sheet.attrs, out.gearAttr, tree.fixed, tree.count) : null;
    out.nodes = n; // null takes the place of an older split
  }
  if (sheet.life) { out.gearLife = g.life || 0; out.gearStr = g.str || 0; }
  if (sheet.spirit != null) out.gearSpirit = g.spirit || 0;
  if (sheet.mana) { out.gearMana = g.mana || 0; out.gearInt = g.int || 0; }
  return out;
}

module.exports = { model, totals, spiritParts, spiritFor, spiritCalc, isGranted, swap, inTreeOf, inSockets, withRadius, leastAttrs, wornReqs, lifePerStr, manaPerInt, poolsOf, gemsFor, figures, gearSums, itemSums, withPiece, readTree, solveAttrNodes, questRows, questTotals, questList, CAMPAIGN_LEVEL, attrNeeds, supportNeeds, mainSkill, hostsOf, shown, gemNeed, gemLevelAt, maxGemLevel, shareOf, andList, waived, uncounted, inUse, openNeed, openText, gemCopy, stageLevels, spiritNeed, spiritCost, spiritOpen, efficiencyOf, spiritPair, readPanel, linesOf, attrPct, reqsOf, sockets, qualityFactor, hasKeystone, stonesOf, isWeapon, listOf, GEMS, TAGS, RES_CAP, APS_MIN, apsDefault, ATTR_NAME, RES_NAME };
