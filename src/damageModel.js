'use strict';
// Damage and survival of one build. Pure functions: numbers and data in, numbers out. No class, ascendancy or skill name is in here:
// the differences are in data/score-rules.json, and the caller gives the data of the skill, the supports and the minion.
//
// Formulas and level tables: Path of Building PoE2 (PathOfBuildingCommunity/PathOfBuilding-PoE2, licence MIT), commit
//   cce19dded62c037ef570ebbcb7080dc18adb83cb of 2026-12-24. src/Modules/CalcOffence.lua (hit, conversion, rate, critical hits, enemy,
//   ailments, damage over time, two weapons), CalcDefence.lua (survival), CalcPerform.lua (enemy debuffs), src/Data/Misc.lua (tables).
//   The code is written new. No code was copied.
// Difference to Path of Building: the chances to hit, evade and deflect are not rounded to whole percent. A small swap stays visible.
//
// Units: percent figures are whole numbers (20 = 20%). Chances in results are shares from 0 to 1. Times are seconds.
// A damage map is { phys, fire, cold, lightning, chaos }, each a number or a [min, max] pair. "inc" values of one term add up.
// "more" values are factors (1.3 = 30% more) and multiply.
//
// Main calls: damageOf(input, options), survivalOf(layers, options), notCounted(input, options). inputOf() and layersOf() make their
// input from a ledger model and ledger.figures(). Input that is not known stays out, and notCounted() names it.
// options: named corrections of src/swapScore.js 1.5.3. All are off when not given, and the figures equal that version. The option sets in use are
// in data/score-rules.json (figure).
//   skillSpeed    the attack speed of the skill, its added attack time and its own attack time
//   monsterEvade  the chance to evade a monster: 95 x evasion / (evasion + 4 x accuracy)
//   deflectCap    a hit is deflected 95% of the time at most
//   allLayers     Ward, Mana, keystones and the further defence lines in the survival figure
//   supportRange  support effects with a condition widen the range: of the supports of the skill, and effects on the character from the supports of all gems
//   lineTypes     extra and converted damage with both of their types, attack damage for attacks only, levels of one kind of skill (parts and names of
//                 the stat lines, src/itemText.js). Lines that are read without them count as before
//   weaponCheck   a weapon the skill does not work with deals no damage. With two weapons the other one counts alone

const TYPES = ['phys', 'fire', 'cold', 'lightning', 'chaos'];
const ELEMENTS = ['fire', 'cold', 'lightning'];
const K = {
  hitBase: 125, hitEvasion: 0.3, hitMin: 5,               // player against monster
  monsterEvade: 95, monsterAcc: 4, evadeCap: 95,          // monster against player
  deflectTop: 150, deflectRating: 0.12, deflectCap: 95, deflectLess: 40,
  armourRatio: 10, armourCapPlayer: 90, armourCapEnemy: 75,
  resCap: 75, resCapMax: 90, resFloor: -200, blockCap: 50, blockCapMax: 90,
  lifeBase: 16, lifeLevel: 12, lifeStr: 2, manaBase: 30, manaLevel: 4, manaInt: 2, accBase: -6, accLevel: 6, accDex: 6,
  igniteShare: 20, igniteTime: 5, bleedShare: 30, bleedTime: 8, poisonShare: 20, poisonTime: 4,
  igniteStep: 20, flammabilityTime: 8, shockTaken: 20, exposure: 30, witheredEach: 5, witheredMax: 10, brokenArmour: 25,
  impaleShare: 30, critBonus: 100, tick: 0.033, dotCap: 35791394, boost: 30
};
// Exposure and curses have less effect on a monster of a higher rarity. power: Monster Power. cull: threshold in percent of the Life.
const RARITY = { normal: { debuff: 1, power: 1, cull: 35 }, magic: { debuff: 0.85, power: 2, cull: 20 }, rare: { debuff: 0.7, power: 5, cull: 10 }, unique: { debuff: 0.5, power: 20, cull: 5 } };
// Enemy settings of Path of Building. ele: elemental resistance. less: less damage taken. hit: factor on the damage table.
// The uber row is marked there as an estimate.
const ENEMY = {
  normal: { rarity: 'normal', ele: 0, chaos: 0, pen: 0, hit: 1.5 / 4.4, less: 0 },
  boss: { rarity: 'unique', ele: 30, chaos: 0, pen: 0, hit: 1.5 * 4 / 4.4, less: 0 },
  pinnacle: { rarity: 'unique', ele: 50, chaos: 0, pen: 3, hit: 8 / 4.4, less: 0 },
  uber: { rarity: 'unique', ele: 50, chaos: 0, pen: 8, hit: 10 / 4.25, less: 70 }
};
// Monster level 1 to 100. ailment: ailment threshold.
const TABLE = {
  evasion: [
    24, 30, 36, 43, 49, 56, 63, 70, 77, 84, 91, 98, 105, 113, 120, 128, 136, 144, 152, 160, 168, 176, 185, 193, 202, 211, 220, 229, 238, 247, 257, 266, 276,
    286, 296, 306, 316, 326, 337, 347, 358, 369, 380, 391, 403, 414, 426, 438, 449, 462, 474, 486, 499, 511, 524, 537, 551, 564, 578, 591, 605, 619, 634, 648,
    663, 677, 692, 708, 723, 738, 754, 770, 786, 803, 819, 836, 853, 870, 887, 905, 923, 941, 959, 977, 996, 1015, 1034, 1053, 1073, 1093, 1113, 1133, 1154,
    1174, 1195, 1217, 1238, 1260, 1282, 1304
  ],
  accuracy: [
    32, 35, 39, 43, 48, 52, 57, 62, 67, 72, 78, 84, 90, 96, 103, 110, 117, 124, 132, 140, 149, 158, 167, 176, 186, 196, 207, 218, 230, 242, 254, 267, 281,
    295, 309, 325, 340, 356, 373, 391, 409, 428, 447, 468, 489, 511, 533, 557, 581, 606, 632, 659, 688, 717, 747, 778, 810, 844, 878, 914, 951, 990, 1030,
    1071, 1114, 1158, 1204, 1251, 1300, 1351, 1403, 1457, 1514, 1572, 1632, 1694, 1758, 1824, 1893, 1964, 2038, 2114, 2192, 2273, 2357, 2444, 2534, 2626,
    2722, 2821, 2923, 3029, 3138, 3251, 3368, 3488, 3613, 3741, 3874, 4011
  ],
  damage: [
    9.16, 10.26, 11.39, 12.57, 13.78, 15.03, 16.32, 17.65, 19.02, 20.44, 21.9, 23.41, 24.97, 26.57, 28.23, 29.93, 31.69, 33.5, 35.37, 37.29, 39.27, 41.31,
    43.41, 45.57, 47.8, 50.09, 52.45, 54.88, 57.37, 59.94, 62.59, 65.31, 68.1, 70.98, 73.94, 76.98, 80.11, 83.32, 86.63, 90.02, 93.51, 97.1, 100.79, 104.57,
    108.46, 112.46, 116.57, 120.78, 125.12, 129.56, 134.13, 138.82, 143.64, 148.58, 153.66, 158.87, 164.21, 169.7, 175.34, 181.12, 187.05, 193.14, 199.38,
    205.79, 212.36, 219.11, 226.03, 233.12, 240.4, 247.86, 255.52, 263.37, 271.42, 279.68, 288.14, 296.82, 305.72, 314.84, 324.19, 333.78, 343.6, 353.67, 364,
    374.58, 385.42, 396.53, 407.92, 419.58, 431.54, 443.79, 456.34, 469.2, 482.38, 495.87, 509.7, 523.86, 538.37, 553.23, 568.46, 584.05
  ],
  armour: [
    3, 6, 8, 10, 13, 16, 19, 22, 26, 30, 34, 39, 43, 49, 54, 60, 67, 73, 81, 89, 97, 106, 116, 126, 137, 149, 161, 174, 189, 204, 220, 237, 255, 274, 295,
    317, 340, 364, 391, 418, 448, 479, 512, 547, 585, 624, 666, 711, 758, 808, 861, 917, 976, 1039, 1105, 1176, 1250, 1329, 1412, 1500, 1594, 1692, 1796,
    1906, 2023, 2146, 2276, 2413, 2558, 2712, 2874, 3044, 3225, 3416, 3617, 3829, 4053, 4290, 4540, 4803, 5081, 5375, 5684, 6011, 6355, 6718, 7101, 7505,
    7930, 8379, 8852, 9351, 9877, 10431, 11015, 11630, 12279, 12962, 13682, 14441
  ],
  ailment: [
    15, 20, 24, 28, 34, 39, 46, 52, 60, 70, 81, 95, 110, 126, 144, 171, 193, 218, 245, 275, 306, 340, 376, 413, 455, 497, 543, 590, 641, 695, 752, 812, 874,
    950, 1033, 1123, 1220, 1326, 1442, 1568, 1705, 1854, 2015, 2192, 2384, 2564, 2757, 2966, 3188, 3426, 3681, 3955, 4247, 4560, 4895, 5254, 5638, 6049, 6489,
    6959, 7462, 8001, 8576, 9193, 9649, 10228, 10841, 11492, 12181, 18272, 19369, 20531, 21763, 23068, 34602, 36679, 38879, 41212, 43685, 65527, 68415, 71303,
    74191, 77079, 79967, 82855, 85743, 88631, 91519, 94407, 97295, 100183, 103071, 105959, 108847, 111735, 114623, 117511, 120399, 123287
  ]
};

// ---------- small helpers ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pair = (v) => (Array.isArray(v) ? [v[0], v[1]] : [v || 0, v || 0]);
const mid = (v) => (Array.isArray(v) ? (v[0] + v[1]) / 2 : v || 0);
const eachType = (f) => Object.fromEntries(TYPES.map((t) => [t, f(t)]));
const sum = (map, types = TYPES) => types.reduce((n, t) => n + mid(map[t]), 0);
const scale = (map, f) => eachType((t) => pair(map[t]).map((v) => v * f));
const at = (name, level) => TABLE[name][clamp(Math.round(level), 1, 100) - 1];
const incFactor = (v) => Math.max(0, 1 + (v || 0) / 100);
const incOf = (inc, t) => (inc.all || 0) + (inc[t] || 0) + (ELEMENTS.includes(t) ? inc.ele || 0 : 0);
const factor = (v) => (v == null ? 1 : v);
const moreOf = (more, t) => factor(more.all) * factor(more[t]) * (ELEMENTS.includes(t) ? factor(more.ele) : 1);

// ---------- 1. the hit ----------
// Base damage of a use: (weapon or spell damage + added damage x its effectiveness) x the percent of the skill.
function baseHit({ base = {}, added = {}, addedMult = 1, skill = 100 }) {
  return eachType((t) => { const b = pair(base[t]), a = pair(added[t]); return [0, 1].map((i) => (b[i] + a[i] * addedMult) * skill / 100); });
}
// Shares of one type: { to: percent }. Above 100% together they are scaled down to 100%.
function shares(list = {}) {
  const total = Object.values(list).reduce((n, v) => n + v, 0), f = total > 100 ? 100 / total : 1;
  return { to: Object.entries(list).map(([t, v]) => [t, v * f / 100]), left: 1 - Math.min(1, total / 100) };
}
// One conversion step. rules: { from: { to: percent } }. Damage converted in this step is not converted again in it.
function step(map, rules = {}) {
  const out = eachType(() => [0, 0]);
  for (const from of TYPES) {
    const v = pair(map[from]), s = shares(rules[from]);
    for (const [t, share] of [[from, s.left], ...s.to]) out[t] = out[t].map((x, i) => x + v[i] * share);
  }
  return out;
}
// The conversion of the skill, then the conversion of every other source, then damage gained as extra damage.
function convert(map, { skill, other, gain } = {}) {
  const done = step(step(map, skill), other), out = eachType((t) => done[t].slice());
  for (const from of Object.keys(gain || {})) for (const [t, v] of Object.entries(gain[from])) {
    for (const s of from === 'all' ? TYPES : from === 'ele' ? ELEMENTS : [from]) out[t] = out[t].map((x, i) => x + done[s][i] * v / 100);
  }
  return out;
}
// The hit before the enemy reduces it. more.physMax: factor on the highest physical damage only.
function hitOf(o) {
  const conv = convert(baseHit(o), o.convert), inc = o.inc || {}, more = o.more || {};
  const out = eachType((t) => conv[t].map((v) => v * incFactor(incOf(inc, t)) * moreOf(more, t)));
  out.phys[1] *= factor(more.physMax);
  return out;
}

// ---------- 2. to hit, critical hits, rate ----------
// Chance of a player attack to hit a monster. Spells and minions always hit. distance in metres: more than 2 m costs accuracy.
function hitChance(accuracy, evasion, { always = false, distance = 0 } = {}) {
  if (always) return 1;
  const far = clamp(distance * 10, 20, 90), acc = accuracy * (1 - (far - 20) / 70 * 0.9);
  return acc <= 0 ? K.hitMin / 100 : clamp(K.hitBase * acc / (acc + K.hitEvasion * evasion), K.hitMin, 100) / 100;
}
// base and added in percent points. total: percent points added at the end (Critical Weakness). hit: chance to hit, a critical hit of an attack
// needs a second roll.
function critical({ base = 5, added = 0, inc = 0, more = 1, total = 0, bonusAdd = 0, bonusInc = 0, bonusMore = 1, lucky = false, never = false } = {}, hit = 1) {
  if (never) return { chance: 0, bonus: 0, factor: 1 };
  let c = clamp((base + added) * incFactor(inc) * more + total, 0, 100) / 100;
  if (lucky) c = 1 - (1 - c) ** 2;
  c *= hit;
  const bonus = Math.max(0, (K.critBonus + bonusAdd) / 100 * incFactor(bonusInc) * bonusMore);
  return { chance: c, bonus, factor: 1 + c * bonus };
}
// Uses per second. time: attack time of the weapon (1 / attacks per second) or cast time. skillSpeed: attack speed of the skill in
// percent. addedTime: added attack time of the skill, attack speed shortens it too. timeAdd: seconds added after all speed.
// bolts, reload: shots of a crossbow until it reloads, reloadSpeed: factor. cooldown: seconds.
function rateOf({ time, skillSpeed = 100, addedTime = 0, timeAdd = 0, inc = 0, more = 1, cooldown = 0, bolts = 0, reload = 0, reloadSpeed = 1 }) {
  const mult = incFactor(inc) * more * skillSpeed / 100;
  let rate = mult / (time + addedTime);
  if (timeAdd) rate = 1 / Math.max(K.tick, 1 / rate + timeAdd);
  if (bolts > 0 && reload > 0) rate = bolts / (bolts / rate + reload / reloadSpeed);
  if (cooldown > 0) rate = Math.min(rate, 1 / cooldown);
  return Math.min(rate, 1 / K.tick);
}
// Two weapons take turns: the time of one attack is the average of both.
const rateOfTwo = (a, b) => 2 / (1 / a + 1 / b);

// ---------- 3. the enemy ----------
// kind: normal, boss, pinnacle, uber. Any field can be given: level, resist { fire, ... }, armour, evasion, ailment, rarity, less.
// Debuffs: exposure (percent, true = 30), exposureInc, curse { type: percent }, shock (percent, true = 20), withered (stacks),
// witheredHits (Withered counts for chaos hits too), broken (true = fully broken armour), taken { all, hit, dot, phys, ... } in percent.
function enemy(o = {}) {
  const level = o.level || 82, set = ENEMY[o.kind || 'normal'], rarity = o.rarity || set.rarity, r = RARITY[rarity];
  const expo = o.exposure ? Math.floor((o.exposure === true ? K.exposure : o.exposure) * incFactor(o.exposureInc) * r.debuff) : 0, resist = {};
  for (const t of ELEMENTS.concat('chaos')) {
    const start = Math.min(K.resCap, o.resist && o.resist[t] != null ? o.resist[t] : t === 'chaos' ? set.chaos : set.ele);
    resist[t] = clamp(start - (t === 'chaos' ? 0 : expo) - ((o.curse && o.curse[t]) || 0) * r.debuff, K.resFloor, K.resCapMax);
  }
  const taken = Object.assign({ all: 0, hit: 0, dot: 0 }, o.taken), withered = Math.min(o.withered || 0, K.witheredMax) * K.witheredEach;
  taken.all += o.shock === true ? K.shockTaken : o.shock || 0;
  taken.dot += withered;
  return {
    level, rarity, resist, taken, less: 1 - (o.less == null ? set.less : o.less) / 100, pen: set.pen, power: r.power, cull: r.cull, chaosHit: o.witheredHits ? withered : 0,
    armour: o.broken ? 0 : o.armour == null ? at('armour', level) : o.armour, brokenHit: o.broken ? K.brokenArmour : 0,
    evasion: o.evasion == null ? at('evasion', level) : o.evasion, accuracy: at('accuracy', level), ailment: o.ailment || at('ailment', level), hit: at('damage', level) * set.hit
  };
}
// A monster that reduces nothing. Used when no enemy is set.
const noEnemy = (level) => enemy({ level, armour: 0, evasion: 0, resist: { fire: 0, cold: 0, lightning: 0, chaos: 0 } });
// Resistance after penetration. Penetration stops at 0 and does nothing at 0 or less.
const afterPen = (res, pen) => (res > 0 ? Math.max(res - (pen || 0), 0) : res);
// Share of a hit that armour prevents, 0 to 1. Negative armour gives a negative share.
function armourShare(armour, hit, cap = K.armourCapPlayer) {
  if (!armour || hit <= 0) return 0;
  return armour < 0 ? -armourShare(-armour, hit, cap) : Math.min(cap / 100, armour / (armour + K.armourRatio * hit));
}
// What the enemy takes from one hit. pen: { fire, ele, ... }.
function takenHit(map, E, pen = {}) {
  const by = eachType((t) => {
    const v = mid(map[t]), kept = t === 'phys' ? 1 - armourShare(E.armour, v, K.armourCapEnemy) : 1 - afterPen(E.resist[t], (pen[t] || 0) + (ELEMENTS.includes(t) ? pen.ele || 0 : 0)) / 100;
    return v * kept * incFactor(E.taken.all + E.taken.hit + (E.taken[t] || 0) + (t === 'phys' ? E.brokenHit : t === 'chaos' ? E.chaosHit : 0)) * E.less;
  });
  return { total: sum(by), by };
}
// What the enemy takes from damage over time of one type. Penetration, armour and Broken Armour do not count.
const takenDot = (dps, type, E) => dps * (1 - (type === 'phys' ? 0 : E.resist[type]) / 100) * incFactor(E.taken.all + E.taken.dot + (E.taken[type] || 0)) * E.less;

// ---------- 4. ailments ----------
const NO_CHANCE = { ignite: 'Ignite: no chance to Ignite is known', bleed: 'Bleeding: no chance to inflict it is known', poison: 'Poison: no chance to inflict it is known' };
const AILMENT = {
  ignite: { type: 'fire', from: ['fire'], share: K.igniteShare, time: K.igniteTime },
  bleed: { type: 'phys', from: ['phys'], share: K.bleedShare, time: K.bleedTime },
  poison: { type: 'chaos', from: ['phys', 'chaos'], share: K.poisonShare, time: K.poisonTime }
};
// raw: hit before the enemy, without critical hits. hits: { rate, hit, crit }. o: { inc, more, duration (inc), durationMore, faster,
// stacks (added), chance (share per hit), always, from, type, time, moving }. Result: damage per second the enemy takes.
function ailment(name, raw, E, hits, o = {}) {
  const A = AILMENT[name], v = (o.from || A.from).map((t) => pair(raw[t])).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const crit = hits.crit || { chance: 0, bonus: 0 }, landed = hits.rate * hits.hit, faster = incFactor(o.faster) * factor(o.fasterMore);
  const time = (o.time || A.time) * incFactor(o.duration) * factor(o.durationMore) / faster, max = 1 + (o.stacks || 0);
  const chance = o.never ? 0 : o.always ? 1 : name === 'ignite' ? igniteChance(mid(v) * (1 + crit.chance * crit.bonus), landed, E, o) : clamp(o.chance || 0, 0, 1);
  const active = landed * chance * time, over = Math.max(active / max, 1);
  // With more applications than places the strong ones stay: the used point of the damage range moves up.
  const roll = active > max ? (active - (max - 1) / 2) / (active + 1) : 0.5;
  const c = 1 - (1 - crit.chance) ** over, source = (v[0] + (v[1] - v[0]) * roll) * (1 + c * crit.bonus);
  const one = source * A.share / 100 * incFactor(o.inc) * factor(o.more) * faster * (name === 'bleed' && o.moving ? 2 : 1);
  return { chance, one, active: Math.min(active, max), time, dps: takenDot(one * Math.min(active, max), o.type || A.type, E) };
}
// Chance of a hit to ignite: the Flammability of this hit and of the hits of the last 8 seconds.
function igniteChance(fire, landed, E, o = {}) {
  return Math.min(1, fire / E.ailment * K.igniteStep * incFactor(o.chanceInc) * factor(o.chanceMore) * Math.max(landed * K.flammabilityTime, 1) / 100);
}

// ---------- 5. damage per second ----------
// o.kind: attack, spell, warcry, totem, minion, dot.
// Hit: base, added, addedMult, skill, convert, inc, more, crit, rate (fields of rateOf), accuracy, distance, always, pen, noHit.
// impale: { times, factor }: physical damage one hit stores in the enemy, each part taken by a hit of another Attack: a share of the hit before the enemy reduces it.
// hitsPerUse: hits on one target for each use. Projectiles of one group count once. uses: active totems or minions.
// ailments: { ignite: {...}, bleed: {...}, poison: {...} }. dots: [{ base (per second), type, inc, more, duration, stacks, rate }].
// slam: { aftershock (percent), warcry { gain, count, cooldown, cast, stored, inc }, boost (share of the hits with Ancestral Boost) }.
function dpsOf(o, E) {
  const kind = o.kind || 'attack', out = { kind, rate: 0, hit: 1, crit: null, raw: null, perHit: 0, hitDps: 0, ailments: {}, dotDps: 0, total: 0 };
  out.dotDps = (o.dots || []).reduce((n, d) => n + dotOf(d, E), 0) * (o.uses || 1);
  if (o.base) {
    const rate = rateOf(o.rate), slam = o.slam || {}, w = slam.warcry;
    let convertOf = o.convert, inc = o.inc || {}, more = o.more || {};
    if (w) {
      out.warcry = warcryUptime(w, rate);
      if (w.gain) convertOf = Object.assign({}, convertOf, { gain: mergeGain((convertOf || {}).gain, w.gain, out.warcry) });
      if (w.inc) inc = Object.assign({}, inc, { all: (inc.all || 0) + w.inc * out.warcry });
    }
    if (slam.boost) more = Object.assign({}, more, { all: factor(more.all) * (1 + K.boost / 100 * slam.boost) });
    out.rate = rate;
    out.hit = hitChance(o.accuracy || 0, E.evasion, { always: o.always || kind === 'spell' || kind === 'minion', distance: o.distance });
    out.crit = critical(o.crit, out.hit);
    out.raw = hitOf(Object.assign({}, o, { convert: convertOf, inc, more }));
    // The armour of the enemy counts less against a critical hit, so both are worked out apart.
    const plain = takenHit(out.raw, E, o.pen), crit = takenHit(scale(out.raw, 1 + out.crit.bonus), E, o.pen);
    out.perHit = plain.total * (1 - out.crit.chance) + crit.total * out.crit.chance;
    const perSecond = rate * (o.hitsPerUse || 1) * (o.uses || 1) * (1 + (slam.aftershock || 0) / 100);
    out.hitDps = o.noHit ? 0 : out.perHit * out.hit * perSecond * (o.cull ? 100 / (100 - E.cull) : 1);
    if (o.impale) out.hitDps += takenHit({ phys: mid(out.raw.phys) * out.crit.factor * K.impaleShare / 100 * o.impale.factor }, E).total * o.impale.times * out.hit * perSecond;
    for (const [name, a] of Object.entries(o.ailments || {})) out.ailments[name] = ailment(name, out.raw, E, { rate: perSecond, hit: out.hit, crit: out.crit }, a);
  }
  out.total = out.hitDps + out.dotDps + Object.values(out.ailments).reduce((s, a) => s + a.dps, 0);
  return out;
}
function mergeGain(a = {}, b = {}, share = 1) {
  const out = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Object.assign({}, v)]));
  for (const [from, to] of Object.entries(b)) for (const [t, v] of Object.entries(to)) { out[from] = out[from] || {}; out[from][t] = (out[from][t] || 0) + v * share; }
  return out;
}
// Share of the attacks a Warcry empowers. count: attacks for each use of it.
const warcryUptime = ({ count = 1, cooldown = 8, cast = 0.8, stored = 1 }, rate) => Math.min(1, Math.min(count / rate / (cooldown + cast), 1) * stored);
// Attacks a Warcry empowers: one for every "per" of Monster Power, up to the cap.
const empowered = (power, per, cap) => Math.floor(Math.min(power, cap) / per);
// Damage over time of a skill. It never crits and does not use accuracy, penetration or added damage.
function dotOf(d, E) {
  const active = d.stacks ? Math.min(d.stacks, d.rate && d.duration ? d.rate * d.duration : d.stacks) : 1;
  return Math.min(takenDot(mid(d.base) * incFactor(d.inc) * factor(d.more) * active, d.type || 'chaos', E), K.dotCap);
}

// ---------- 6. defence ----------
const lifeOf = ({ level, str = 0, flat = 0, inc = 0, more = 1, perStr = K.lifeStr, ci = false }) => (ci ? 1 : Math.round((K.lifeBase + K.lifeLevel * level + perStr * str + flat) * incFactor(inc) * more));
const manaOf = ({ level, int = 0, flat = 0, inc = 0, more = 1 }) => Math.round((K.manaBase + K.manaLevel * level + K.manaInt * int + flat) * incFactor(inc) * more);
const accuracyOf = ({ level, dex = 0, flat = 0, inc = 0, more = 1 }) => Math.round((K.accBase + K.accLevel * level + K.accDex * dex + flat) * incFactor(inc) * more);
const luck = (p, n) => (n > 0 ? 1 - (1 - p) ** 2 : n < 0 ? p * p : p);
// Chance to evade a hit of a monster, 0 to 1. It counts for attacks and spells. lucky: 1 lucky, -1 unlucky.
const evadeChance = (evasion, accuracy, lucky) => luck(clamp(K.monsterEvade * evasion / (evasion + K.monsterAcc * accuracy) || 0, 0, K.evadeCap) / 100, lucky);
const deflectChance = (rating, accuracy, { lucky = 0, cap = K.deflectCap } = {}) => luck(rating > 0 ? clamp(K.deflectTop - K.deflectTop * accuracy / (accuracy + K.deflectRating * rating), 0, cap) / 100 : 0, lucky);
const blockChance = ({ shield = 0, added = 0, inc = 0, more = 1, max = K.blockCap }) => clamp((shield + added) * incFactor(inc) * more, 0, Math.min(max, K.blockCapMax)) / 100;
// Share of one hit that gets through resistance and armour. P: { armour, armourOn { fire: percent }, resist, maxRes, less, immune }.
function share(P, type, hit, pen = 0) {
  if (type === 'chaos' && P.immune) return 0;
  const applied = (P.armour || 0) * (type === 'phys' ? 100 : (P.armourOn && P.armourOn[type]) || 0) / 100;
  let kept = 1;
  if (type !== 'phys') {
    const cap = clamp((P.maxRes && P.maxRes[type]) || K.resCap, 0, K.resCapMax);
    kept = 1 - afterPen(clamp((P.resist && P.resist[type]) || 0, K.resFloor, cap), pen) / 100;
  }
  return kept * (1 - armourShare(applied, hit)) * (1 - (P.less || 0) / 100); // armour works on the size of the hit before resistance
}
// Life with the Mana that is lost before it. first: percent of the damage taken from Mana before Life.
function behind(life, mana, first) {
  const m = clamp(first || 0, 0, 100) / 100;
  return m >= 1 ? life + (mana || 0) : m > 0 ? Math.min(life / (1 - m), life + (mana || 0)) : life;
}
// How much of one type of damage the pools take. Chaos counts twice against Energy Shield. bypass: Bleeding and Poison go past it.
function poolOf(P, type = 'phys', { bypass = false } = {}) {
  return (bypass ? 0 : (P.es || 0) / (type === 'chaos' ? 2 : 1)) + behind(P.life || 0, P.mana, P.manaFirst) + (P.ward || 0);
}
// Average hits of one type that the pools survive. blockable: share of the hits that can be blocked. P.block and P.deflect in percent and rating.
function hitsSurvived(P, type, hit, E, { blockable = 1 } = {}) {
  const lands = 1 - evadeChance(P.evasion || 0, E.accuracy, P.evadeLuck), deflect = 1 - deflectChance(P.deflect || 0, E.accuracy, { lucky: P.deflectLuck }) * K.deflectLess / 100;
  const each = hit * share(P, type, hit, E.pen) * lands * deflect * (1 - (P.block || 0) / 100 * blockable);
  return each > 0 ? poolOf(P, type) / each : Infinity;
}

// ---------- 7. rules and stat lines ----------
let RULES = null;
function rules() {
  if (!RULES) { RULES = require('../data/score-rules.json'); RULES.conditions.concat(RULES.supportWhen).forEach((c) => { c.rx = new RegExp(c.re); }); RULES.uncounted.forEach((u) => { if (u.skills) u.skills = new Set(u.skills); }); }
  return RULES;
}
const lower = (list) => list && list.map((t) => String(t).toLowerCase());
// The facts of one row against the build: true, false, or null when the caller did not give one of them.
// ctx: { weaponClass, kinds [], tags [] or null, form, dual, shield, trigger, block, empowered }.
function fits(need, m, ctx) {
  let open = false;
  for (const [k, v] of Object.entries(need)) {
    let ok = null;
    if (k === 'kind') ok = v.some((x) => (ctx.kinds || []).includes(x));
    else if (k === 'weapon') ok = v.some((x) => (rules().weapons[x] || [x]).includes(ctx.weaponClass || ''));
    else if (k === 'tag') ok = ctx.tags ? v.map((x) => (x === '$1' ? m[1] : x)).some((x) => (rules().tagWords[x] || [x]).some((y) => ctx.tags.includes(y))) : null;
    else ok = ctx[k] == null ? null : !!ctx[k] === v;
    if (ok === false) return false;
    if (ok === null) open = true;
  }
  return open ? null : true;
}
// What a line with a condition counts for: { share: [low, high] of its value, owner: true for a line about minions, totems or spells }.
// The answers are kept: the same lines come back with every swap. fact: the share is a number of the build (block, empowered).
const SEEN = new Map(), idOf = (ctx) => [ctx.weaponClass, ctx.kinds, ctx.tags ? 'tags ' + ctx.tags : '', ctx.form, ctx.dual, ctx.shield, ctx.trigger].join('|');
function readCond(cond, value, ctx, of = idOf(ctx)) {
  const id = cond + '|' + value + '|' + of;
  let r = SEEN.get(id);
  if (!r) { if (SEEN.size > 5000) SEEN.clear(); SEEN.set(id, r = judge(cond, value, ctx)); }
  const v = r.fact && (ctx[r.fact] || 0);
  return r.fact ? { share: [v, v], owner: r.owner } : r;
}
function judge(cond, value, ctx) {
  let c = ' ' + String(cond).toLowerCase() + ' ', owner = false;
  for (const row of rules().conditions) {
    const m = c.match(row.rx);
    if (!m) continue;
    const ok = row.need ? fits(row.need, m, ctx) : true;
    if (ok === false) return { share: [0, 0], owner: false };
    if (ok === null) { if (row.open) return { share: row.open, owner: false }; continue; }
    if (row.owner) owner = true;
    if (row.share === 'cap') { if (value) return { share: [0, Math.abs(+m[1] / value)], owner }; continue; }
    if (typeof row.share === 'string') return { fact: row.share, owner };
    if (row.share) return { share: row.share, owner };
    c = c.replace(row.rx, ' ');
  }
  return { share: c.replace(/[\s,]/g, '') ? [0, 1] : [1, 1], owner };
}
const condShare = (cond, value, ctx) => readCond(cond, value, ctx).share.slice();
// The support effects with a condition of one input: { stats: [{ key, value, share: [low, high], own }], gain: [{ map, share }] }. own: a support of the skill itself.
// The others are effects on the character from the supports of all gems (helpers), the Exposure they and other gems inflict (exposure: [{ value, inc }], inc: its increased effect) and the Curses of the gems (curses). The rows of supportWhen in score-rules.json decide some conditions by the use.
// ids: the texts of the conditions that are open. A text in I.without counts at its low end only.
const WHEN = new Map(), ROWS = new WeakMap();
const short = (when) => String(when).replace(/, scaling .*$|,? with Supported Skills/g, '').replace(/^attacks, /, '');
function whenOf(text) {
  if (!WHEN.has(text)) { const r = rules().supportWhen.find((x) => x.rx.test(text)); WHEN.set(text, r ? { r, n: +(text.match(r.rx)[1] || 1) } : null); }
  return WHEN.get(text);
}
const ROWS_OF = ['kind', 'entry', 'part', 'supports', 'helpers', 'debuffs', 'enemy', 'set', 'without']; // the fields of an input the rows depend on
function supportRows(I) {
  const had = ROWS.get(I);
  if (had && ROWS_OF.every((k, i) => had.of[i] === I[k])) return had.out;
  const out = { stats: [], gain: [], exposure: [], curses: [], ids: [] }, P = partOf(I), attack = P.form === 'attack' && I.kind !== 'totem', hand = I.kind !== 'totem' && I.kind !== 'minion', off = I.without || [];
  const free = P.form !== 'minion' || !((ownSkill(P.part, I.name) || {}).skill || {}).command, facts = { totem: I.kind === 'totem', free, set: I.set || 1, supports: (I.supports || []).length, part: (P.part || {}).label || '' };
  const judged = (when) => {
    const w = when ? whenOf(when) : { r: { share: [1, 1] } }, r = w && w.r;
    if (!r) return { share: [0, 1], steps: 1 };
    const yes = r.share || r.steps || r.of || r.most ? null : r.is ? facts[r.is] : r.part ? new RegExp(r.part).test(facts.part) : ['set', 'supports'].every((k) => r[k] == null || r[k] === facts[k]);
    return { share: r.share || (yes === null ? [0, 1] : yes ? [1, 1] : [0, 0]), steps: r.steps || (r.of ? r.of / w.n : r.most ? w.n : 1) };
  };
  const add = (list, name, when, own, row) => {
    const w = judged(when), id = name + (when ? ': ' + short(when) : ''), open = w.share[0] !== w.share[1];
    if (w.share[1] === 0) return;
    if (open && !out.ids.includes(id)) out.ids.push(id);
    list.push(Object.assign({ own, share: open && off.includes(id) ? [w.share[0], w.share[0]] : w.share }, row(w.steps)));
  };
  // top: the highest total of a value for each step. A pair is the range of a random value, its middle counts.
  const stat = (name, [key, value, when, top], own) => add(out.stats, name, when, own, (n) => ({ key, value: top != null && !Array.isArray(top) ? top : value * n }));
  const gain = (name, g, own) => add(out.gain, name, g.when, own, (n) => ({ map: mapOf(Object.assign({}, g, { share: g.max || ([].concat(g.share).length > 1 ? g.share : g.share * n) }), I.level || 1) }));
  for (const s of I.supports || []) { for (const c of s.cond || []) stat(s.name, c, true); for (const g of [].concat(s.gain || [])) if (g.when && !g.self) gain(s.name, g, true); }
  for (const h of I.helpers || []) {
    const only = (when) => (/^attacks, /.test(when || '') ? attack : true);
    for (const r of h.self || []) if ((hand || /^minion_/.test(r[0])) && only(r[2])) stat(h.name, r, false);
    for (const g of h.gain || []) if (hand && only(g.when)) gain(h.name, g, false);
    if (h.exposure && I.enemy) { const id = h.name + ': ' + short(h.exposure.when); out.ids.push(id); if (!off.includes(id)) out.exposure.push({ value: K.exposure, inc: h.exposure.inc || 0 }); }
  }
  for (const d of (I.enemy && I.debuffs) || []) {
    if (!d.exposure && !d.curse) continue;
    const id = d.name + ': the enemy ' + (d.curse ? 'is Cursed' : 'has Exposure'); out.ids.push(id);
    if (!off.includes(id)) (d.curse ? out.curses : out.exposure).push(d);
  }
  ROWS.set(I, { of: ROWS_OF.map((k) => I[k]), out });
  return out;
}
// All stat lines of the build by key: [{ key: { all: [low, high], own: [low, high] } }, ...], to add up. own: only the lines about minions,
// totems, spells and the lines of the supports. A sum with "fixed" stays the same with every set of gear (the tree): its lines are read once.
const FIXED = new WeakMap();
function gather(I, ctx, opt) {
  const of = idOf(ctx), out = {}, sums = [];
  for (const s of I.sums || []) {
    if (!s.fixed || !s.stats || I.linesOff) { sums.push(s); continue; }
    const id = of + '|' + ctx.block + '|' + ctx.empowered;
    let k = FIXED.get(s.stats);
    if (!k || k.cond !== s.cond || k.rows.size > 200) FIXED.set(s.stats, k = { cond: s.cond, rows: new Map() });
    if (!k.rows.has(id)) k.rows.set(id, { rows: read({}, [s], {}, ctx, of, {}) });
    sums.push(k.rows.get(id));
  }
  return [read(out, sums.filter((s) => !s.rows), I, ctx, of, opt), ...sums.filter((s) => s.rows).map((s) => s.rows)];
}
function read(out, sums, I, ctx, of, opt) {
  const scales = rules().scale;
  const put = (key, v, sh, owner) => {
    const e = out[key] || (out[key] = { all: [0, 0], own: [0, 0] }), a = v * sh[0] || 0, b = v * sh[1] || 0, lo = a < b ? a : b, hi = a < b ? b : a;
    e.all[0] += lo; e.all[1] += hi;
    if (owner) { e.own[0] += lo; e.own[1] += hi; }
  };
  for (const s of sums) {
    for (const [k, v] of Object.entries(s.stats || {})) put(k, v * (scales[k] || 1), [1, 1]);
    for (const x of s.cond || []) { const c = readCond(x.cond, x.value, ctx, of), r = I.linesOff ? { share: [c.share[0], c.share[0]], owner: c.owner } : c; put(x.key, x.value * (scales[x.key] || 1), r.share, r.owner); for (const [k, v] of Object.entries(x.parts || {})) put(k, v * (scales[k] || 1), r.share, r.owner); }
  }
  for (const s of I.supports || []) {
    for (const [k, v] of Object.entries(s.effect || {})) put(k, v, [1, 1], true);
  }
  if (opt.supportRange) for (const r of supportRows(I).stats) put(r.key, r.value, r.share, r.own);
  for (const [k, v, when, gem] of I.buffs || []) put(k, v, !when ? [1, 1] : (I.without || []).includes(gem + ': ' + short(when)) ? [0, 0] : [0, 1]);
  return out;
}
// One term: [low, high]. "@key" counts the own lines only, "-key" takes the lines of a finer key off.
function pool(S, keys) {
  const out = [0, 0];
  for (const k of keys || []) for (const rows of S) {
    const own = k[0] === '@', less = k[0] === '-', e = rows[own || less ? k.slice(1) : k], v = e && (own ? e.own : e.all), n = less ? -1 : 1;
    if (v) { out[0] += v[0] * n; out[1] += v[1] * n; }
  }
  return out;
}
// Extra and converted damage with both types: keys like extra_all_cold and convert_phys_fire. False: no line has them.
const TYPED = /^(?:extra|convert)_(?:all|ele|phys|fire|cold|lightning|chaos)_/, hasTypes = (S) => S.some((rows) => Object.keys(rows).some((k) => TYPED.test(k)));
// Levels of the lines that name a kind of skill: "+1 to Level of all Fire Skills". Every word has to be a tag of the skill.
const namedLevels = (sums, ctx) => (!ctx.tags ? 0 : (sums || []).flatMap((s) => s.names || []).reduce((n, x) => n + (x.key === 'lvl_named' && x.value && String(x.name).toLowerCase().split(' ').every((w) => ctx.tags.includes(w)) ? x.value : 0), 0));
// The own factors ("more") of the supports, by term: { all: [low, high], hit, dot, ele, speed, crit, mag, ... }.
function factors(I, ctx, opt, ail) {
  const out = {}, table = rules().more;
  const put = (k, v, range) => {
    const r = table[k];
    if (!r || (r.trigger && !I.trigger) || (r.kind && !r.kind.some((x) => ctx.kinds.includes(x))) || (r.tag && !(ctx.tags && r.tag.some((x) => ctx.tags.includes(x)))) || (r.ailment && r.ailment !== ail)) return;
    const f = Math.max(0, 1 + v / 100), e = out[r.to] || (out[r.to] = [1, 1]);
    e[0] *= range ? Math.min(1, f) : f; e[1] *= range ? Math.max(1, f) : f;
  };
  for (const s of I.supports || []) for (const [k, v] of Object.entries(s.effect || {})) put(k, v);
  if (opt.supportRange) for (const r of supportRows(I).stats) if (r.share[1] && (r.own || I.kind !== 'minion')) put(r.key, r.value, r.share[0] !== 1);
  return out;
}

// ---------- 8. the damage of a build ----------
// input: {
//   kind       attack, spell, dot, ignite, bleed, poison, totem, minion
//   name       the skill that deals the damage, for the texts and the part values of score-rules.json
//   entry      its data: { kind, tags, parts, main, castTime, cooldown } of skills.json or of gemData.skillOf(), or { damage[40], convert } of
//              gem-needs.json. main: the index of the part or the part itself
//   part       index or label of the part. Not given: the main part, or the part with the ailment or the damage over time
//   level      gem level before the levels of the gear
//   trigger    the gem that uses the skill by itself (Cast on ...). Without a rate in the data the figure is for one use
//   sums       [{ stats, cond, names }]: tree and gear
//   supports   [{ name, effect, cond, gain, convert, flags }] of the skill. buffs: [[key, value, when]] of all gems
//   weapons    [weaponOf(item)], one or two. held: item class of a weapon without an attack rate (a wand). shieldArmour: armour on the shield. block: percent
//   tags       tags of the skill. null: lines for one kind of skill count for nothing, and "ranged" picks the level line
//   helpers    [{ name, self: [[key, value, when]], gain: [{ from, to, share, when }], exposure: { when, inc } }]: effects of the supports of all gems on the character
//   debuffs    [{ name, exposure or curse [types], value, inc, more } or { name, armour }]: what the gems do to the enemy (swapScore.debuffsOf). It counts at the upper end
//              (gemData.helpersOf). set: the weapon set of the skill, 1 or 2. without: texts of conditions that do not count (upperEnd). linesOff: true: no condition of a
//              line of gear and passives is met (upperEnd)
//   form       true in a shapeshifted form. dual, shield: true or false. Not given: such a line widens the range
//   minion     its data in minions.json { hitMin[40], hitMax[40], attackTime, critChance, parts }, or a function: gem level to
//              { hit: [low, high], attackTime, critChance }. count: minions or totems without the ones the gear adds
//   total      totems in use with the ones the gear and the passives add (count of a build profile). It counts when it is higher
//              than the number the model works out
//   spare      totems in use over the number the model works out for the worn set (totemsOf). A line with one more totem counts then
//   master     [{ stats, cond, names }] of the character, for a companion that attacks with gear of its own. sums is the gear of the companion
//              then. Of the character only the lines about minions count, and no levels
//   keystones  names. charLevel, dex, accuracy: for the chance to hit. warcry: warcryOf(). enemy: fields of enemy(), or null
// }
// Result: { lo, hi, rate: [low, high], speed, level, part, hit, dot, ailment: [low, high], chance, upper, perUse, reason, notCounted }.
// lo and hi are null when there is no figure, reason says why. upper: why the figure is an upper value, as text, or null.
// perUse: true when the time of one use is not known. The figure is the damage of one use then.
const plainType = (t) => (t === 'physical' ? 'phys' : t === 'elemental' ? 'ele' : t);
const byPlainType = (map, f) => Object.fromEntries(Object.entries(map || {}).map(([t, v]) => [plainType(t), f(v)]));
const atLevel = (v, level) => (Array.isArray(v) && v.length > 2 ? v[clamp(Math.round(level), 1, v.length) - 1] : v);
// Conversion rows [{ from, to, share }], or one row, as { from: { to: percent } }.
function mapOf(list, level) {
  const out = {};
  for (const c of [].concat(list || [])) { const from = c.from ? plainType(c.from) : 'all', to = plainType(c.to); out[from] = out[from] || {}; out[from][to] = (out[from][to] || 0) + atLevel(c.share, level); }
  return out;
}
const dotIn = (p) => p.dot || p.dotPerSecond; // damage per second by type
const usable = (p) => !!p && !p.noDamage && !!(p.damage || p.base || dotIn(p) || p.ownWeapon || p.ownOffHand);
// The skill a minion uses by itself: { skill, part }, {} when the data names no skill, null when none of them deals damage. named: the main skill of the build.
// A command skill with that name and a cooldown goes first.
function ownSkill(m, named) {
  if (!(m.parts || []).length) return {};
  const hits = (x) => (x.parts || []).find((y) => y.hit || y.damage), skill = m.parts.find((x) => x.command && x.name === named && x.cooldown && hits(x)) || m.parts.find((x) => !x.command && hits(x));
  return skill ? { skill, part: hits(skill) } : null;
}
// The part the figure is about: { part, index, form } or { reason }.
function partOf(I) {
  const e = I.entry, none = { reason: 'No damage data for ' + (I.name || 'the main skill') };
  if (I.kind === 'minion') {
    const m = typeof I.minion === 'function' ? I.minion(1) : I.minion;
    if (m && (m.hitMin || m.hit) && ownSkill(m, I.name)) return { part: m, index: 0, form: 'minion' };
    const who = I.minionName || I.name || 'the minion', command = m && (m.parts || []).some((x) => x.command && (x.parts || []).some((y) => y.hit || y.damage));
    return { reason: command ? who + ' deals damage with a Command Skill. How often it is used is not known' : 'No damage data for ' + who };
  }
  if (!e) return !I.kind || I.kind === 'attack' ? { part: {}, index: 0, form: 'attack', step: true } : none;
  if (!e.parts) return usable(e) ? { part: e, index: 0, form: e.kind === 'spell' ? 'spell' : 'attack' } : none;
  const values = rules().parts[I.name] || {}, has = (p) => usable(p) && ((values[p.label || ''] || {})[I.kind] > 0 || (I.kind === 'ignite' && p.ailmentOnly));
  let i = typeof I.part === 'string' ? e.parts.findIndex((p) => p.label === I.part) : I.part;
  if (i == null && I.kind === 'dot') i = e.parts.findIndex(dotIn);
  else if (i == null) { i = AILMENT[I.kind] ? e.parts.findIndex(has) : -1; if (i < 0) i = e.main == null ? e.parts.findIndex(usable) : typeof e.main === 'object' ? e.parts.indexOf(e.main) : e.main; }
  const part = e.parts[i];
  if (!usable(part) || (I.kind === 'dot' && !dotIn(part))) return I.kind === 'dot' ? { reason: 'No damage over time data for ' + I.name } : none;
  if (AILMENT[I.kind] && !part.damage && !part.base && !part.ownWeapon && !part.ownOffHand) return { reason: 'No hit of ' + I.name + ' in the data' };
  const own = part.kind || e.kind, form = own === 'attack' || own === 'spell' || own === 'warcry' ? own : part.base || dotIn(part) ? 'spell' : 'attack';
  return { part, index: i, form };
}
// The keys of one term: the pool of the form, of the weapon class, of the tags, of the totem.
function keysOf(form, field, ctx, part, kind, values = {}) {
  const R = rules(), P = R.pools[form], out = [].concat(P[field] || [], ((P.weapon || {})[ctx.weaponClass] || {})[field] || []);
  for (const t of ctx.poolTags) {
    const row = R.tags[t], keys = row && row[form] && row[form][field];
    if (keys && (field !== 'inc' || !ctx.poolTags.includes(row.unless) || (row.part && part[row.part] != null)) && !(field === 'inc' && values[row.except])) out.push(...keys);
  }
  return kept(ctx, kind === 'totem' ? out.concat(R.pools.totem[field] || []) : out);
}
// A skill with own damage that is no attack and no Spell: the lines for Spells do not count.
const kept = (ctx, keys) => (ctx.noSpell ? keys.filter((k) => !rules().spellOnly.includes(k)) : keys);
const ctxOf = (I, form, weapon, up) => {
  const tags = lower(I.tags) || null, noSpell = form === 'spell' && !!tags && !tags.includes('spell') && (I.entry || {}).kind !== 'spell';
  return { noSpell, weaponClass: weapon ? weapon.class : I.held || '', kinds: [noSpell ? 'buff' : form, I.kind || 'attack'], tags, poolTags: tags || (form === 'attack' ? [I.ranged ? 'projectile' : 'melee'] : []), form: I.form, dual: I.dual, shield: I.shield, trigger: I.trigger ? true : tags ? tags.includes('trigger') : undefined, block: I.block || 0, empowered: up };
};

// The conditions of a part that raise the upper end (up in score-rules.json), without the ones in I.without. The flag of a support can give the skill
// such a row (flagUps).
function upsOf(I, part, all) {
  const own = marksOf(I.name, part).up || [], flags = I.kind === 'minion' ? [] : Object.entries(rules().flagUps).filter(([k]) => !own.some((u) => u[k]) && (I.supports || []).some((s) => (s.flags || []).some((f) => f[0] === k))), given = flags.map((f) => f[1]);
  return own.concat(given).filter((u) => all || !(I.without || []).includes(u.when));
}
// Parts that hit the same enemy with each use (with) count together. Those that need a condition (with of a row in up) count at the upper end. An ailment comes from
// the part that makes the stronger one, the other parts add their hits.
function damageOf(I, opt = {}) {
  const P = partOf(I), can = P.part && P.form !== 'minion', more = (can && marksOf(I.name, P.part).with) || [], late = can && opt.supportRange ? upsOf(I, P.part).flatMap((u) => u.with || []) : [];
  if (!more.length && !late.length) return partDamage(I, opt);
  const of = (part) => partDamage(Object.assign({}, I, { part }), opt), labels = [P.part.label].concat(more), list = labels.map(of), first = list[0];
  if (first.lo == null) return first;
  const added = late.map(of).filter((x) => x.lo != null), counted = labels.concat(late);
  if (AILMENT[I.kind]) {
    const best = list.reduce((x, y) => (y.lo != null && y.lo + y.hi > x.lo + x.hi ? y : x)), rest = list.filter((x) => x !== best && x.lo != null), hit = [0, 1].map((i) => rest.concat(i ? added : []).reduce((n, x) => n + x.hit[i], 0));
    return { lo: best.lo + hit[0], hi: best.hi + hit[1], rate: best.rate, speed: best.speed, level: best.level, part: best.part, hit: best.hit.map((v, i) => v + hit[i]), dot: best.dot, ailment: best.ailment, chance: best.chance, upper: best.upper, perUse: best.perUse, reason: null, wrongWeapon: false,
      get notCounted() { return (best.chance[1] > 0 ? [] : [NO_CHANCE[I.kind]]).concat(notCounted(Object.assign({}, I, { part: best.part, counted }), opt)); } };
  }
  const sum = (k) => first[k].map((v, i) => list.concat(i ? added : []).reduce((n, x) => n + (x[k] ? x[k][i] : 0), 0)), all = (k) => list.concat(k === 'hi' ? added : []).reduce((n, x) => n + (x[k] || 0), 0);
  return { lo: all('lo'), hi: all('hi'), rate: first.rate, speed: first.speed, level: first.level, part: labels.length > 1 ? labels.slice(0, -1).join(', ') + ' and ' + labels[labels.length - 1] : first.part, hit: sum('hit'), dot: sum('dot'), ailment: sum('ailment'), chance: null, upper: first.upper, perUse: first.perUse, reason: null, wrongWeapon: false, get notCounted() { return notCounted(Object.assign({}, I, { counted }), opt); } };
}
// The conditions that raise the upper end: [{ text, less }], the largest first. less: percent the upper end loses without it. The lines of gear and passives with a
// condition are one entry: without it each line counts as if its condition is not met (linesOff). A line whose condition the build always meets stays.
const LINES_WHEN = 'lines of gear and passives with a condition';
function upperEnd(I, opt = {}) {
  const full = opt.supportRange ? damageOf(I, opt).hi : 0;
  if (!(full > 0)) return [];
  const P = partOf(I), first = P.form === 'minion' ? [] : upsOf(I, P.part, true), others = P.form === 'minion' ? [] : (marksOf(I.name, P.part).with || []).concat(first.flatMap((u) => u.with || [])).flatMap((label) => upsOf(I, { label }, true));
  const ids = new Set(supportRows(I).ids.concat((I.buffs || []).filter((b) => b[2]).map((b) => b[3] + ': ' + short(b[2])), first.concat(others).map((u) => u.when)));
  const row = (text, less) => ({ text, less: Math.round((1 - damageOf(Object.assign({}, I, less), opt).hi / full) * 1000) / 10 });
  const out = [...ids].map((text) => row(text, { without: [text] }));
  if ((I.sums || []).concat(I.master || []).some((s) => (s.cond || []).length)) out.push(row(LINES_WHEN, { linesOff: true }));
  return out.filter((r) => r.less >= 0.5).sort((a, b) => b.less - a.less);
}
function partDamage(I, opt = {}) {
  const R = rules(), kind = I.kind || 'attack', P = partOf(I), held = (I.weapons || []).filter((w) => w && w.aps > 0), can = (I.entry && I.entry.weapons) || [];
  const fail = (reason, wrongWeapon) => ({ lo: null, hi: null, rate: null, speed: null, level: null, part: null, hit: null, dot: null, ailment: null, chance: null, upper: null, perUse: false, reason, wrongWeapon: !!wrongWeapon, notCounted: [] });
  if (P.reason) return fail(P.reason);
  const { part, form } = P, { none, armed: copy } = marksOf(I.name, part);
  if (none) return fail(none);
  const ownHand = part.ownWeapon || part.ownOffHand, armed = form === 'attack' && !ownHand;
  if (armed && part.weaponDamage === false) return fail('No damage data for ' + I.name);
  const weapons = opt.weaponCheck && armed && can.length && !can.includes('Unarmed') ? held.filter((w) => can.includes(w.class)) : held;
  if (armed && !weapons.length) return held.length ? fail(I.name + ' does not work with ' + [...new Set(held.map((w) => w.class))].join(' and '), true) : fail(I.held ? 'No weapon with an attack rate' : 'No worn weapon is saved');
  if (copy && form === 'minion' && !held.length) return fail(I.held ? I.name + ' does not work with ' + I.held : 'No worn weapon is saved');
  const stones = (I.keystones || []).map((k) => R.keystones[k]).filter(Boolean);
  if (stones.some((k) => k.noDot) && (kind === 'dot' || AILMENT[kind])) return fail('A keystone removes all damage over time');
  // The enemy at the upper end can have Exposure and a Curse from the gems, and no Armour left. The strongest Exposure counts. The Curses with the most damage count, up to the limit.
  // Exposure and Curses are of the character: the lines of a companion and the supports of the main gem do not count for them. The supports of their own gem are in "inc".
  const open = I.enemy && opt.supportRange ? { exposure: supportRows(I).exposure, curses: supportRows(I).curses, broken: upsOf(I, part).some((u) => u.broken) } : { exposure: [], curses: [] };
  const hands = armed ? weapons.slice(0, 2) : [weapons[0] || null], debuffed = I.enemy && (I.enemy.exposure || open.exposure.length || open.curses.length) ? gather(Object.assign({}, I, { sums: I.master || I.sums, supports: [] }), ctxOf(I, form, hands[0]), opt) : [];
  const expo = pool(debuffed, R.pools.exposure.inc), magnitude = pool(debuffed, R.pools.curse.inc)[1], limit = 1 + pool(debuffed, R.pools.curse.limit)[1];
  const enemyWith = (more) => enemy(Object.assign({ level: I.charLevel, exposureInc: expo[0], witheredHits: stones.some((k) => k.witheredHits) }, I.enemy, more)), E = I.enemy ? enemyWith() : noEnemy(I.charLevel || 82);
  const best = open.exposure.reduce((x, y) => (x && x.value * incFactor(expo[1] + x.inc) >= y.value * incFactor(expo[1] + y.inc) ? x : y), null);
  const cursed = (list) => list.reduce((o, c) => { for (const t of c.curse) o[t] = (o[t] || 0) + c.value * incFactor(magnitude + c.inc) * incFactor(c.more); return o; }, {});
  const topWith = (curses) => (best || open.broken || curses.length ? enemyWith(Object.assign({}, best ? { exposure: best.value, exposureInc: expo[1] + best.inc } : null, curses.length ? { curse: cursed(curses) } : null, open.broken ? { broken: true } : null)) : E);
  const runs = hands.map((w) => handOf(I, P, w, stones, opt, hands.length));
  if (runs[0].reason) return fail(runs[0].reason);
  const side = (i, on) => {
    const rate = runs.length > 1 ? rateOfTwo(runs[0].rate(i), runs[1].rate(i)) : runs[0].rate(i), all = runs.map((r) => dpsOf(r.build(i, rate, on), on)), n = all.length;
    const avg = (f) => all.reduce((s, x) => s + f(x), 0) / n, ail = (x) => x.ailments[kind];
    return { rate, total: avg((x) => x.total), hit: avg((x) => x.hitDps), dot: avg((x) => x.dotDps), ailment: avg((x) => (ail(x) ? ail(x).dps : 0)), chance: AILMENT[kind] ? avg((x) => ail(x).chance) : null };
  };
  const curses = open.curses.length > limit ? open.curses.map((c) => ({ c, v: side(1, topWith([c])).total })).sort((x, y) => y.v - x.v).slice(0, limit).map((x) => x.c) : open.curses;
  const a = side(0, E), b = side(1, topWith(curses)), both = (k) => [a[k], b[k]];
  return { lo: a.total, hi: b.total, rate: runs[0].timed ? both('rate') : null, speed: runs[0].speed, level: runs[0].level, part: part.label || null, hit: both('hit'), dot: both('dot'), ailment: both('ailment'), chance: AILMENT[kind] ? both('chance') : null, upper: upperOf(I, P), perUse: !runs[0].timed && !part.ailmentOnly, reason: null, get notCounted() { return (AILMENT[kind] && !(b.chance > 0) ? [NO_CHANCE[kind]] : []).concat(notCounted(I, opt)); } };
}
const triggered = (e) => (e.tags || []).some((t) => /^trigger$/i.test(t));
// The cooldown of a part. A triggered skill can have it on the part that starts it.
const startOf = (e) => e.cooldown || (triggered(e) && ((e.parts || []).find((p) => p.cooldown && p.noDamage) || {}).cooldown) || 0;
const cooldownOf = (e, part) => part.cooldown || startOf(e);
// A triggered part with no rate in the data: the figure is the damage of one use. A cooldown of the part alone says how close two starts can be.
function rateless(I, P) {
  const e = I.entry || {}, p = P.part, m = p ? marksOf(I.name, p) : {};
  return !!p && !I.trigger && (P.form === 'attack' || P.form === 'spell') && I.kind !== 'dot' && triggered(e) && !m.used && !m.every && !p.ailmentOnly && (!startOf(e) || !!p.cooldown);
}
// Seconds between two uses that the data names: for the part of the skill, or for the gem that triggers it (I.trigger).
const everyOf = (I, part) => marksOf(I.name, part).every || (I.trigger ? marksOf(I.trigger, {}).every : 0) || 0;
const timeOf = (e, part) => (part.castTime == null ? e.castTime : part.castTime) || 0;
const marksOf = (name, part) => (rules().parts[name] || {})[part.label || ''] || {};
// Why the figure is an upper value: a rate that is not known counts at its highest. null: it is none.
function upperOf(I, P) {
  const mark = marksOf(I.name, P.part || {}).upper;
  if (mark) return mark;
  if (I.trigger) return null; // the figure is for one use
  if (P.part && P.form === 'minion' && ((ownSkill(P.part, I.name) || {}).skill || {}).command) return 'How often ' + I.name + ' is commanded: not known, one for each cooldown counts';
  return null;
}
// The totems in use: the ones of the skill, and the ones of gear and passives. S: gather() of the input.
const countTotems = (I, S, stones) => ((I.count || ((I.entry || {}).parts || []).map((p) => atLevel(p.totems, I.level || 1)).find((n) => n > 0) || 1) + pool(S, rules().pools.totem.count)[0]) * (stones.some((k) => k.totemLimit) ? 2 : 1);
const totemsOf = (I, opt = {}) => countTotems(I, gather(I, ctxOf(I, 'attack', (I.weapons || [])[0]), opt), (I.keystones || []).map((k) => rules().keystones[k]).filter(Boolean));
// One weapon: { level, speed, timed, rate(side), build(side, rate, enemy) }. hands: the number of weapons in use.
function handOf(I, P, w, stones, opt, hands = 1) {
  const R = rules(), kind = I.kind || 'attack', { form } = P, e = I.entry || {}; let part = P.part;
  const two = hands > 1 && form === 'attack' && !part.ownWeapon && !part.ownOffHand;
  const values = marksOf(I.name, part), every = everyOf(I, part), minion = form === 'minion', once = (!!I.trigger && !every) || rateless(I, P), copy = minion && values.armed && w ? w : null, ups = opt.supportRange && !minion ? upsOf(I, part) : [], merge = (i) => (i ? ups.reduce((n, u) => n * (u.merge || 1), 1) : 1); // ups: conditions of the upper end. merge: hits of one use that count as one. once: how often the skill is triggered is not known. copy: the weapon the minion attacks with
  let ctx = ctxOf(I, form, w), S = gather(I, ctx, opt);
  // A companion with gear of its own: the lines of the character about minions count too.
  const mine0 = R.pools.minion, MS = I.master ? gather({ sums: I.master, linesOff: I.linesOff }, Object.assign({}, ctx, { kinds: ['minion'], tags: (ctx.tags || []).concat('companion') }), {}) : null;
  const both = (a, keys) => { if (!MS || !keys) return a; const b = pool(MS, keys); return [a[0] + b[0], a[1] + b[1]]; };
  const term = (field) => both(pool(S, keysOf(form, field, ctx, part, kind, values)), field === 'level' ? null : mine0[field]), F = factors(I, ctx, opt, kind), more = (k, i) => (F[k] ? F[k][i] : 1);
  const level = (I.level || 1) + term('level')[0] + (opt.lineTypes && !minion ? namedLevels(I.sums, ctx) : 0), fine = (opt.lineTypes && (R.pools[form] || {}).fine) || null;
  if (minion && typeof I.minion === 'function') part = I.minion(level) || part;
  const mine = minion ? ownSkill(part, I.name) || {} : {}, first = mine.part || {}; // percent of the hit of the minion, or own damage of its skill
  const num = (v) => atLevel(v, level), melee = fine && ctx.poolTags.includes('melee') ? pool(S, fine.speedMelee) : [0, 0], speed = term('speed').map((v, i) => v + melee[i] + (copy ? Math.floor((I.dex || 0) * (values.perDex || 0)) : 0)), timeAdd = term('timeAdd');
  // Uses per second.
  const cd = (once || values.noCooldown ? 0 : mine.skill && mine.skill.command ? num(mine.skill.cooldown) : num(cooldownOf(e, part))) || 0, cdInc = term('cooldown'), reload = term('reload');
  const ammo = form === 'attack' && w && w.reload ? (e.parts || [part]).map((p) => num(p.bolts)).find((n) => n > 0) || 0 : 0, moreBolts = ammo ? pool(S, ['bolts']) : [0, 0];
  const ownTime = num(part.attackTime) || 0, castTime = num(part.castTime == null ? e.castTime : part.castTime) || 0;
  const time = once ? 0 : every || (minion ? (mine.skill && mine.skill.castTime) || (copy ? 1 / copy.aps : part.attackTime) : form === 'attack' ? ((opt.skillSpeed || !w) && ownTime) || (w && 1 / w.aps) || ownTime : castTime);
  const cool = (i) => (cd && !(i && time && ups.some((u) => u.noCooldown)) ? cd / incFactor(cdInc[i]) / more('cooldown', i) : 0);
  // A part that hits by itself while it lasts: the hits of all that are active, up to the limit.
  const again = (r) => (part.hitEvery && part.duration ? Math.min(num(values.limit) || Infinity, r * num(part.duration)) / Math.max(num(part.hitEvery), values.enemyEvery || 0) : r);
  const rate = (i) => {
    if (!time) return again(cd ? 1 / cool(i) : 1);
    if (every) return again(1 / time);
    return again(rateOf({
      time, inc: speed[i], more: more('speed', i), timeAdd: timeAdd[i], cooldown: cool(i), bolts: ammo && ammo + moreBolts[i], reload: ammo ? w.reload : 0, reloadSpeed: incFactor(reload[i]) * more('speed', i) * more('reload', i),
      skillSpeed: form === 'attack' && opt.skillSpeed ? num(part.attackSpeed) || 100 : 100, addedTime: form === 'attack' ? (opt.skillSpeed && num(part.addedAttackTime)) || 0 : num(part.addedCastTime) || 0
    }));
  };
  // Base damage.
  const hitPart = kind !== 'dot' && !(form !== 'attack' && !minion && !part.base), added = Object.keys((R.pools[form] || {}).flat || {});
  let base = {}, skill = 100, addedMult = 1;
  if (minion) { base = first.damage ? byPlainType(first.damage, num) : copy ? copy.damage : { phys: part.hit || [num(part.hitMin), num(part.hitMax)] }; skill = first.damage ? 100 : num(first.hit) || 100; }
  else if (form === 'attack') {
    base = part.ownWeapon ? byPlainType(part.ownWeapon, num) : part.ownOffHand ? byPlainType(part.ownOffHand, num) : w.damage;
    if (part.perShieldArmour) for (const [t, v] of Object.entries(part.perShieldArmour)) if (t !== 'armour') { const k = plainType(t), n = (I.shieldArmour || 0) / part.perShieldArmour.armour; base = Object.assign({}, base, { [k]: pair(base[k]).map((x, i) => x + num(v)[i] * n) }); }
    skill = part.damage ? num(part.damage) : Math.pow(R.levelStep, level) * 100;
    if (two && part.dualWield) skill *= part.dualWield / 100;
  } else { base = byPlainType(part.base, num); addedMult = (part.addedEffect == null ? 100 : num(part.addedEffect)) / 100; }
  // Conversion and extra damage. Rows with a condition are left out, notCounted() names them.
  const other = {}, sure = (g) => !g.when;
  const stonesOf = stones.filter((k) => (!k.kind || k.kind.includes(form)) && (!k.tag || k.tag.some((t) => ctx.poolTags.includes(t))));
  const addTo = (m) => { for (const [f, to] of Object.entries(m)) for (const from of f === 'all' ? TYPES : [f]) for (const [t, v] of Object.entries(to)) if (t !== from) { other[from] = other[from] || {}; other[from][t] = (other[from][t] || 0) + v; } };
  for (const s of I.supports || []) addTo(mapOf([].concat(s.convert || []).filter(sure), level));
  for (const k of stonesOf) { if (k.convert) addTo(k.convert); if (k.convertAll) addTo({ all: k.convertAll }); }
  let gain0 = values.gainWhen ? {} : mapOf([].concat(part.gain || []).filter(sure), level);
  for (const s of I.supports || []) gain0 = mergeGain(gain0, mapOf([].concat(s.gain || []).filter(sure), level));
  const slam = ctx.poolTags.includes('slam') || kind === 'slam', cry = I.warcry && (!I.warcry.tag || ctx.poolTags.includes(I.warcry.tag)) && form === 'attack' ? I.warcry : null;
  const never = stones.some((k) => k.noCrit), only = stones.map((k) => k.only).find(Boolean), rule = stonesOf.map((k) => k[kind]).filter(Boolean);
  const crit0 = minion ? num(first.crit) || (copy && copy.crit) || part.critChance || 5 : part.crit != null ? num(part.crit) : (form === 'attack' && w && w.crit) || (form === 'attack' ? 5 : 0);
  const rows = opt.supportRange ? supportRows(I).gain : [];
  for (const g of rows) if (g.share[0]) gain0 = mergeGain(gain0, g.map);
  const gainUp = rows.filter((g) => g.share[1] && !g.share[0]).map((g) => g.map).concat(ups.filter((u) => u.gain).map((u) => ({ all: u.gain }))).reduce((a, b) => mergeGain(a, b), {});
  const uses = kind === 'totem' ? Math.max(I.total || 1, countTotems(I, S, stones) + (I.spare || 0)) : minion ? I.count || 1 : 1;

  const build = (i, r, E) => {
    let warcry = null;
    if (cry) {
      const cries = R.pools.warcry, faster = incFactor(pool(S, cries.speed)[i]);
      warcry = { gain: cry.gain, count: empowered(E.power > 1 ? E.power : RARITY.unique.power, cry.per, cry.cap), cooldown: cry.cooldown / incFactor(pool(S, cries.cooldown)[i]), cast: cry.cast / faster, stored: cry.stored || 1 };
      ctx = ctxOf(I, form, w, warcryUptime(warcry, r)); S = gather(I, ctx, opt);
    }
    const inc = { all: term('inc')[i] + (copy ? (I.str || 0) * (values.perStr || 0) : 0) }, types = (field, f) => { const m = (R.pools[form] || {})[field] || {}; for (const t of Object.keys(m)) f(t, both(pool(S, kept(ctx, m[t])), (mine0[field] || {})[t])[i]); };
    types('type', (t, v) => { inc[t] = v; });
    if (fine) { inc.all += pool(S, fine.inc.concat(ctx.poolTags.includes('melee') ? [] : fine.notMelee))[i]; for (const [t, keys] of Object.entries(fine.type)) inc[t] = (inc[t] || 0) + pool(S, keys)[i]; }
    const M = { all: more('all', i) * incFactor(term('more')[i]), physMax: more('physMax', i) };
    if (i) for (const u of ups) for (const v of u.more || []) M.all *= 1 + v / 100;
    for (const k of stones) for (const [t, v] of Object.entries(k.more || {})) if (ctx.poolTags.includes(t)) M.all *= 1 + v / 100;
    for (const t of TYPES.concat('ele')) M[t] = more(t, i);
    types('moreType', (t, v) => { M[t] *= incFactor(v); });
    if (only) for (const t of TYPES) if (t !== only) M[t] = 0;
    const o = { kind: form, uses };
    if (dotIn(part) && (kind === 'dot' || form === 'spell')) o.dots = stones.some((k) => k.noDot) ? [] : dotsOf(i, inc, M);
    if (!hitPart) return o;
    const gain = mergeGain(gain0, i ? gainUp : {}), pen = {}, flat = {}, turned = Object.assign({}, other);
    if (opt.lineTypes && (hasTypes(S) || (MS && hasTypes(MS)))) for (const from of ['all', 'ele'].concat(TYPES)) for (const t of TYPES) {
      const get = (key) => both(pool(S, [(minion ? '@' : '') + key + from + '_' + t]), ['@' + key + from + '_' + t])[i], v = get('extra_'), c = get('convert_');
      if (v) gain[from] = Object.assign({}, gain[from], { [t]: ((gain[from] || {})[t] || 0) + v });
      if (c) for (const a of from === 'ele' ? ELEMENTS : from === 'all' ? TYPES : [from]) if (a !== t) turned[a] = Object.assign({}, turned[a], { [t]: ((turned[a] || {})[t] || 0) + c });
    } else types('gain', (t, v) => { if (v) gain.all = Object.assign({}, gain.all, { [t]: ((gain.all || {})[t] || 0) + v }); });
    types('pen', (t, v) => { pen[t] = v; });
    for (const t of added) flat[t] = both(pool(S, R.pools[form].flat[t]), mine0.flat[t])[i];
    Object.assign(o, {
      base, added: flat, addedMult, skill: skill * merge(i), inc, more: Object.assign({}, M, { all: M.all * more('hit', i) }), pen, noHit: !!(part.ailmentOnly || values.noHit), convert: { skill: mapOf(part.converts || part.convert, level), other: turned, gain },
      crit: { base: crit0, inc: term('crit')[i], more: more('crit', i), bonusAdd: term('critAdd')[i], bonusInc: term('critInc')[i], bonusMore: more('critBonus', i), never },
      rate: { time: 1 / r }, hitsPerUse: (two && part.bothWeapons ? 2 : 1) * (num(values.hits) || 1), always: form !== 'attack' || !!I.master || !I.enemy || !(I.accuracy || I.charLevel), accuracy: I.enemy ? accuracyFor(i) : 0,
      slam: { aftershock: slam && kind !== 'totem' ? pool(S, R.pools.aftershock.inc)[i] : 0, warcry }
    });
    const imp = i && (ups.find((u) => u.impale) || {}).impale;
    if (imp) o.impale = { times: imp.times, factor: incFactor((imp.inc || 0) + pool(S, ['impale_mag'])[i]) * (1 + (imp.more || 0) / 100) };
    if (AILMENT[kind]) o.ailments = { [kind]: ailmentFor(i) };
    return o;
  };
  const accuracyFor = (i) => {
    const A = R.pools.accuracy, twice = (pool(S, A.double)[i] ? 2 : 1) * (stones.some((k) => k.accuracyMore) ? 2 : 1);
    return I.accuracy || accuracyOf({ level: I.charLevel || 1, dex: I.dex || 0, flat: pool(S, A.flat)[i], inc: pool(S, A.inc)[i], more: twice * more('accuracy', i) });
  };
  const ailmentFor = (i) => {
    const A = R.pools[kind], get = (f) => pool(S, A[f])[i], r = rule[0] || {}, chanceMore = more('chance', i) * (kind === 'ignite' ? 1 + (values.flammabilityMore || 0) / 100 : 1);
    return {
      inc: get('mag'), more: more('mag', i) * (1 + (values[kind + 'More'] || 0) / 100) * (i && kind === 'ignite' ? ups.reduce((n, u) => n * (1 + (u.mag || 0) / 100), 1) : 1) * (1 + (r.more || 0) / 100), duration: get('dur'), durationMore: more('dur', i) * (1 + (values[kind + 'TimeMore'] || 0) * (values.perFragment ? merge(i) : 1) / 100), fasterMore: 1 + (values[kind + 'Faster'] || 0) / 100, faster: get('faster'), stacks: get('stacks'),
      chance: ((values[kind] || 0) + get('chance')) / 100 * incFactor(get('chanceInc')) * chanceMore, chanceInc: get('chanceInc'), chanceMore, always: values[kind] >= 100 || !!part.ailmentOnly, never: !!values.noIgnite && kind === 'ignite', from: r.from, type: r.type, time: r.time, moving: !!r.moving
    };
  };
  // Damage over time: the increases of the skill, and those of spells or projectiles when the text of the skill says so.
  const dotsOf = (i, inc0, M) => {
    const D = R.pools.dot, inc = pool(S, D.inc.concat(values.dotSpell ? D.spell : [], values.dotProjectile ? D.projectile : [], kind === 'totem' ? R.pools.totem.inc : []))[i];
    const own = M.all * more('dot', i) * (values.dotSpell ? 1 : 1 / incFactor(term('more')[i]));
    return Object.entries(dotIn(part)).map(([t0, v]) => { const t = plainType(t0); return { base: num(v), type: t, inc: inc + pool(S, D.type[t])[i], more: own * M[t] * (ELEMENTS.includes(t) ? M.ele : 1) }; });
  };
  const known = !!time || !!cd || kind === 'dot';
  if (minion && !(sum(base) > 0)) return { reason: 'No damage data for ' + (I.minionName || I.name) };
  return { level, speed, timed: known, rate, build };
}

// The Warcry as input for damageOf(). entry: its data in skills.json, level: its gem level, stored: uses.
function warcryOf(name, entry, level) {
  const row = rules().warcries[name];
  if (!row || !entry) return null;
  const main = (entry.parts || []).find((p) => p.gain) || {};
  return { name, per: row.per, cap: row.cap, tag: row.tag || null, gain: mapOf(main.gain, level), cooldown: atLevel(entry.cooldown, level) || 0, cast: entry.castTime || 0, stored: entry.uses || 1 };
}

// ---------- 9. what the figure leaves out ----------
// Texts for the page: parts of the build that are not in the damage figure.
function notCounted(I, opt = {}) {
  const R = rules(), out = [], kind = I.kind || 'attack', P = partOf(I), sup = I.supports || [], keys = new Set(), names = new Set();
  for (const s of I.sums || []) { for (const [k, v] of Object.entries(s.stats || {})) if (v) keys.add(k); for (const x of s.cond || []) keys.add(x.key); for (const n of s.names || []) if (!opt.lineTypes || !n.value) names.add(n.key); }
  for (const s of sup) { for (const k of Object.keys(s.effect || {})) keys.add(k); for (const c of s.cond || []) keys.add(c[0]); }
  const flags = new Set(sup.flatMap((s) => (s.flags || []).map((f) => f[0]))), skills = [I.name].concat(I.gemNames || []);
  const typed = opt.lineTypes && [...keys].concat((I.sums || []).flatMap((s) => (s.cond || []).flatMap((x) => Object.keys(x.parts || {})))).some((k) => TYPED.test(k));
  const p = P.part || {}, w = (I.weapons || [])[0], values = marksOf(I.name, p), upper = upperOf(I, P), ups = opt.supportRange && kind !== 'minion' && P.part ? upsOf(I, p, true) : [];
  for (const u of R.uncounted) if (!(typed && u.untyped) && !(u.impale && ups.some((x) => x.impale))) if ((u.keys || []).some((k) => keys.has(k)) || (u.flags || []).some((f) => flags.has(f)) || (u.names || []).some((k) => names.has(k)) || (u.skills && u.skills.has(I.name))) out.push(u.text);
  if (opt.lineTypes) for (const u of R.uncounted) for (const n of u.buffs || []) if (n !== I.name && (I.gemNames || []).includes(n)) out.push(n + ': ' + u.text.charAt(0).toLowerCase() + u.text.slice(1));
  const e = I.entry || {}, label = (p, i) => p.label || 'part ' + (i + 1), others = (e.parts || []).filter((p, i) => usable(p) && i !== P.index && !(I.counted || []).includes(p.label)).map(label);
  if (others.length && kind !== 'minion') out.push('Other parts of ' + I.name + ': ' + [...new Set(others)].join(', '));
  const more = kind === 'minion' && P.part ? (P.part.parts || []).filter((x) => x !== (ownSkill(P.part, I.name) || {}).skill).map((x) => x.name).filter(Boolean) : [];
  if (more.length) out.push('Other skills of ' + (I.minionName || I.name) + ': ' + [...new Set(more)].join(', '));
  if (P.step) out.push('Level table of ' + (I.name || 'the skill') + ': not known, 5% for each level');
  const factorOf = (I.buffs || []).filter(([k, , , gem]) => gem && R.more[k] && (!R.more[k].kind || R.more[k].kind.includes(P.form))).map((b) => b[3]);
  if (opt.supportRange) for (const n of new Set(factorOf)) out.push('More damage from ' + n);
  if (!opt.supportRange) { const c = sup.filter((s) => (s.cond || []).length).map((s) => s.name).filter(Boolean); if (c.length) out.push('Support effects with a condition: ' + c.join(', ')); }
  if (values.gainWhen === 1 || [].concat(p.gain || []).some((g) => g.when)) out.push('Extra damage of ' + I.name + ' with a condition');
  if (!I.tags && sup.some((s) => Object.keys(s.effect || {}).some((k) => R.more[k] && R.more[k].tag))) out.push('Support effects for one kind of skill: the tags of the skill are not known');
  for (const k of I.keystones || []) if (!R.keystones[k]) out.push('Keystone ' + k);
  if (!AILMENT[kind] && kind !== 'dot' && ['bleed', 'poison'].some((a) => (R.pools[a].chance || []).some((k) => keys.has(k)))) out.push('Bleeding and Poison');
  if (!I.enemy && (Object.values(R.pools.attack.pen).flat().some((k) => keys.has(k)) || R.pools.exposure.inc.some((k) => keys.has(k)))) out.push('Penetration and Exposure: no enemy is set');
  if (I.enemy) for (const d of I.debuffs || []) if (d.armour) out.push('Armour of the enemy lowered by ' + d.name);
  if (I.enemy && P.form === 'attack' && !I.accuracy && !I.charLevel) out.push('Chance to hit: the accuracy is not known');
  if (P.form === 'attack' && !opt.skillSpeed && (p.attackSpeed || p.addedAttackTime || (p.attackTime && w))) out.push('Attack speed of ' + I.name);
  if (p.perShieldArmour && !I.shieldArmour) out.push('Damage from the armour of the shield: not known');
  if (p.hitEvery && !p.duration) out.push('Number of hits of one use of ' + I.name + ': not known, one hit counts');
  if (values.several) out.push(values.several + ' of ' + I.name + ': one hit counts');
  else if (opt.lineTypes && !values.hits && !ups.some((u) => u.merge) && P.form !== 'minion' && atLevel(p.projectiles, I.level || 1) > 1) out.push('Projectiles of ' + I.name + ': ' + atLevel(p.projectiles, I.level || 1) + ', one hit counts');
  if (rateless(I, P)) out.push('How often ' + I.name + ' is triggered: not known, the figure is the damage of one use');
  else if (I.trigger && P.part && !everyOf(I, p)) out.push('How often ' + I.trigger + ' uses ' + I.name + ': not known, the figure is the damage of one use');
  else if (P.part && P.form !== 'attack' && P.form !== 'minion' && kind !== 'dot' && !p.ailmentOnly && !values.every && !timeOf(e, p) && !cooldownOf(e, p)) out.push('Use time of ' + I.name + ': not known, the figure is the damage of one use');
  if (upper) out.push(upper);
  return out;
}

// ---------- 10. survival ----------
// P: { level, life, es, ward, mana, manaFirst, armour, evasion, deflect (rating), block (percent), armourOn { type: percent }, resist, maxRes,
// immune, physReduction, prevent, blockedTaken, evadeLuck, deflectLuck }. blockable: share of the hits that can be blocked, 0 to 1.
// Result: { pool, armour, reduction, block, es, evasion, deflected, lands }, null when the Life is not known. pool: Life and shields divided by
// the share of the average hit that gets through. The hit has the size of the monster damage table at the character level.
function survivalOf(P, opt = {}, blockable = 1) {
  if (!P.life) return null;
  const all = !!opt.allLayers, hit = at('damage', P.level || 85), acc = at('accuracy', P.level || 85), chaosPart = rules().chaosShare;
  const lands = opt.monsterEvade ? 1 - evadeChance(P.evasion, acc, all ? P.evadeLuck : 0) : Math.min(1, K.hitBase / 100 * acc / (acc + K.hitEvasion * P.evasion));
  const deflected = deflectChance(P.deflect, acc, { cap: opt.deflectCap ? K.deflectCap : 100, lucky: all ? P.deflectLuck : 0 });
  const through = (t) => share(P, t, hit), phys = 1 - armourShare(P.armour, hit);
  let taken = all && P.physReduction ? Math.max(1 - K.armourCapPlayer / 100, phys - P.physReduction / 100) : phys;
  for (const e of ELEMENTS) taken += through(e);
  const chaos = chaosPart * through('chaos'), n = 1 + ELEMENTS.length + chaosPart;
  taken += chaos;
  const life = all ? behind(P.life, P.mana, P.manaFirst) + (P.ward || 0) : P.life, prevent = (K.deflectLess + (all ? P.prevent || 0 : 0)) / 100;
  const blocked = blockable * P.block / 100 * (1 - (all ? P.blockedTaken || 0 : 0) / 100);
  const pool = (life + P.es * taken / (taken + chaos)) / (taken / n) / (1 - blocked) / lands / (1 - prevent * deflected);
  return { pool, armour: P.armour, reduction: armourShare(P.armour, hit), block: P.block, es: P.es, evasion: P.evasion, deflected, lands };
}

// ---------- 11. input from the ledger ----------
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const PROP = { phys: 'Physical Damage', fire: 'Fire Damage', cold: 'Cold Damage', lightning: 'Lightning Damage', chaos: 'Chaos Damage' };
const rangeOf = (s) => { const out = [0, 0]; for (const m of String(s || '').matchAll(/(\d+)-(\d+)/g)) { out[0] += +m[1]; out[1] += +m[2]; } return out; };
// The printed damage of a weapon by type, [low, high]. A weapon with two or three elements prints them in one property:
// "Elemental Damage: 110-173 (cold), 4-236 (lightning)". A part with no name goes to the elements of the weapon's own lines in order.
function printedOf(item) {
  const p = item.props || {}, damage = eachType((t) => rangeOf(p[PROP[t]])), parts = [...String(p['Elemental Damage'] || '').matchAll(/(\d+)-(\d+)((?: \([a-z]+\))*)/g)];
  const lines = ELEMENTS.filter((e) => (item.mods || []).some((m) => (m.stats || []).some((s) => s.key === 'flat_' + e)));
  parts.forEach((m, i) => { const e = ELEMENTS.find((x) => m[3].includes(x)) || (lines.length === parts.length ? lines[i] : ELEMENTS[i]) || 'fire'; damage[e] = [damage[e][0] + +m[1], damage[e][1] + +m[2]]; });
  return damage;
}
// The weapon of an item: { class, aps, crit, reload, damage }. null: no attack rate.
function weaponOf(item) {
  const p = (item && item.props) || {}, aps = parseFloat(p['Attacks per Second']) || 0;
  return !aps ? null : { class: item.itemClass, aps, crit: parseFloat(p['Critical Hit Chance']) || 5, reload: parseFloat(p['Reload Time']) || 0, damage: printedOf(item) };
}
// C: ledger.model(), F: ledger.figures(C, equipped). o: { kind, name, trigger, entry, level, minion, minionName, count, total, spare, tags, enemy, form, warcry, part,
//   gems: the list of gems in place of C.gems, gem: the one that holds the supports, block: percent when it is known, own: { weapon, offhand, gear: ledger.gearSums() } of a companion with gear of its own,
//   helpers  gemData.helpersOf(), set: the weapon set of the skill. The passives of the other set do not count (tree.forSet, gearPlan.treeTotals),
//   effects  { support name: { effect, ... } or { key: value } of gem-needs.json }, buffs { gem: [[key, value, when]] } }.
function inputOf(C, F, equipped, o = {}) {
  const gems = o.gems || C.gems || [], main = gems.find((g) => g[0] === (o.gem || C.main)), tree = ((C.tree || {}).forSet || {})[o.set] || C.tree || {}, effects = o.effects || {}, own = o.own || null, off = list((own || equipped || {}).offhand)[0], hand = list((own || equipped || {}).weapon)[0], gear = own ? own.gear : F.gear;
  const weapons = [weaponOf(hand), weaponOf(off)].filter(Boolean), known = !!o.tags;
  const supports = ((main && main[1]) || []).filter((s) => effects[s]).map((s) => Object.assign({ name: s }, effects[s].effect || effects[s].cond || effects[s].lines ? effects[s] : { effect: effects[s] }));
  const I = {
    kind: o.kind || 'attack', name: o.name || C.main, trigger: o.trigger, entry: o.entry, part: o.part, level: o.level, sums: own ? [gear] : [{ stats: tree.stats, cond: tree.cond, names: tree.names || [], fixed: true }, gear], master: own ? [{ stats: tree.stats, cond: tree.cond }, F.gear] : undefined, supports, weapons, held: hand ? hand.itemClass : '',
    buffs: own ? [] : gems.flatMap(([g]) => ((o.buffs || {})[g] || []).map((b) => [b[0], b[1], b[2], g])), helpers: own ? [] : o.helpers || [], debuffs: o.debuffs || [], set: o.set, gemNames: gems.map((g) => g[0]), tags: o.tags || null, ranged: C.style === 'ranged', form: o.form, minion: o.minion, minionName: o.minionName, count: o.count, total: o.total, spare: o.spare,
    keystones: own ? [] : (tree.keystones || []).concat((F.gear.names || []).filter((n) => n.key === 'keystone').map((n) => n.name)), charLevel: C.level, dex: F.attrs ? F.attrs.dex : 0, str: F.attrs ? F.attrs.str : 0, warcry: o.warcry || null, enemy: o.enemy || null,
    dual: known ? weapons.length > 1 : undefined, shield: known ? gear.block > 0 : undefined, shieldArmour: off ? parseFloat(String((off.props || {}).Armour || '').replace(/,/g, '')) || 0 : 0
  };
  I.block = o.block == null || own ? blockOf(I, gear) : o.block;
  return I;
}
// The facts of the build for condShare(): weapon class, kinds, tags, form.
function contextOf(I) {
  const P = partOf(I), c = ctxOf(I, P.form && P.form !== 'minion' ? P.form : I.kind === 'minion' ? 'minion' : 'attack', (I.weapons || [])[0]);
  return { weaponClass: c.weaponClass, kinds: c.kinds, tags: c.tags, form: c.form, dual: c.dual, shield: c.shield, trigger: c.trigger, block: c.block };
}
// Chance to block in percent. The increases with a condition count at their low end.
function blockOf(I, gear) {
  if (!(gear.block > 0)) return 0;
  const B = rules().pools.survival.block, few = (I.sums || []).map((s) => ({ stats: Object.fromEntries(B.inc.map((k) => [k, (s.stats || {})[k] || 0])), cond: (s.cond || []).filter((x) => B.inc.includes(x.key)) }));
  const S = gather(Object.assign({}, I, { sums: few }), ctxOf(Object.assign({}, I, { block: 0 }), 'attack', null), {}), add = (keys) => (I.sums || []).reduce((n, s) => n + keys.reduce((m, k) => m + ((s.stats || {})[k] || 0), 0), 0);
  return Math.min(K.blockCap + add(B.max), (gear.block + add(B.flat)) * (1 + pool(S, B.inc)[0] / 100));
}
// The layers of the survival figure. o: { ward, mana, block (percent, blockOf of the input), manaFirst }. Only lines without a condition count.
function layersOf(C, F, o = {}, opt = {}) {
  const D = rules().pools.survival, tree = (C.tree && C.tree.stats) || {}, g = F.gear, gs = g.stats, all = !!opt.allLayers, quest = (C.quest && C.quest.arm_pct) || 0;
  const pct = (keys) => keys.reduce((n, k) => n + (tree[k] || 0) + (gs[k] || 0), 0), flat = (keys) => (all ? pct(keys) : keys.reduce((n, k) => n + (gs[k] || 0), 0));
  const stones = {}; // the keystones count with allLayers only
  if (all) for (const k of ((C.tree && C.tree.keystones) || []).concat((g.names || []).filter((n) => n.key === 'keystone').map((n) => n.name))) Object.assign(stones, rules().keystones[k]);
  const moved = stones.evasionToArmour ? g.evasion + flat(D.evasion.flat) : 0;
  let armour = (g.armour + flat(D.armour.flat) + moved) * (1 + (pct(D.armour.inc) + quest) / 100), es = (g.es + flat(D.es.flat)) * (1 + (pct(D.es.inc) + quest) / 100), mana = o.mana || 0;
  const evasion = moved ? 0 : (g.evasion + flat(D.evasion.flat)) * (1 + (pct(D.evasion.inc) + quest) / 100), f = D.deflect;
  if (all) { armour += evasion * pct(D.armourFromEvasion) / 100; es += (F.life || 0) * pct(D.esFromLife) / 100; }
  if (stones.esToMana) { mana += es * stones.esToMana / 100; es *= 1 - stones.esToMana / 100; }
  return {
    level: C.level, life: all && F.lifeReserved ? F.life * (1 - Math.min(100, F.lifeReserved) / 100) : F.life, es, ward: o.ward || (all ? flat(D.ward.flat) * (1 + pct(D.ward.inc) / 100) : 0), mana: stones.noMana ? 0 : mana, manaFirst: Math.max(stones.manaFirst || 0, all ? pct(D.manaFirst) : 0, o.manaFirst || 0), armour, evasion,
    deflect: (evasion * pct(f.ofEvasion) / 100 + pct(f.flat) + (all ? armour * pct(f.ofArmour) / 100 : 0)) * (1 + (all ? pct(f.inc) : 0) / 100), prevent: pct(f.prevent), block: o.block || 0, blockedTaken: pct(D.block.taken), physReduction: pct(D.physReduction),
    armourOn: Object.fromEntries(Object.entries(D.armourOn).map(([t, keys]) => [t, t === 'chaos' && !all ? 0 : pct(keys)])), resist: F.res || F.max, maxRes: F.max, immune: !!F.immune, evadeLuck: stones.evadeLuck || 0, deflectLuck: stones.deflectLuck || 0
  };
}

module.exports = {
  damageOf, upperEnd, survivalOf, notCounted, inputOf, contextOf, layersOf, weaponOf, printedOf, warcryOf, blockOf, totemsOf, condShare, rules,
  dpsOf, dotOf, enemy, noEnemy, baseHit, convert, hitOf, hitChance, critical, rateOf, rateOfTwo, afterPen, armourShare, takenHit, takenDot, ailment, igniteChance, warcryUptime, empowered,
  lifeOf, manaOf, accuracyOf, evadeChance, deflectChance, blockChance, share, poolOf, hitsSurvived, at, sum, TYPES, K, ENEMY, RARITY
};
