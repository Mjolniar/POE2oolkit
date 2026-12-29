'use strict';
// Damage and survival of one swap, in percent of the current character. Pure functions: data in, data out.
// The character is a ledger.model(). Both figures are estimates: the game shows neither of them.
//
// The formulas are in src/damageModel.js. This file says what they work out for a build:
//   The profile of the build (src/buildProfile.js) names the kind of the damage, the skill, the minion and the number in use. It is the field `profile`
//   of the model, or of its build. Without one a melee or ranged build counts as attacks with its main skill, and another build has no damage figure.
//   The enemy, the skill tags and the corrections of the formulas are in "figure" of data/score-rules.json. The set "own" is for a skill that has its
//   values in data/gem-needs.json and for a build without a profile, the set "all" for every other build. "own" has no enemy: every attack hits and
//   nothing resists. The boss of "all" has 30% of each elemental resistance, a setting of Path of Building.
// A figure that is not known is null. figureOf() and score() give the reason as text.
//
// Damage = hits, damage over time and ailments for each second. The increases of the passive tree and the support gems are in the pools, so a further
//   increase counts for less. Lines, support effects and parts of a skill with a condition (kills, a banner, the ready stance) give a range: the low end has none of them, the high end
//   has all. figuresNow() names the conditions of the high end. Both sides of a swap have the same ones. The damage figure is the middle of the range.
// Survival = Life and shields / damage taken from one hit of the character's level of each type.
// Both pieces of a swap count at 20% quality when they can still get it, as on the trade site.
//
// Sources, read 2026-12-27:
//   Armour: Path of Building PoE2, src/Modules/Data.lua (ArmourRatio 10): reduction = armour / (armour + 10 x hit), 90% at
//     most. The Maxroll defence guide (maxroll.gg/poe2/getting-started/defence-guide) prints 12 for the 10. With the
//     worn set of 2026-12-27 the 10 gives the 49% of the character panel. The 12 gives 44%.
//   Block: poe2db.tw/us/Block: a blocked hit deals no damage. Maximum 50% (Path of Building PoE2, src/Data/Misc.lua,
//     and the Maxroll defence guide). The share of the hits that can be blocked is an assumption: "blockable" of
//     data/tree-weights.json, the same figure as in the tree plans.
//   Damage types: Path of Building PoE2, src/Modules/ConfigOptions.lua: physical, fire, cold and lightning count the same,
//     chaos counts 1 / 2.5.
//   Skill levels, attack speed and conversion: data/skills.json. Support gems: data/supports.json. Charged Slash: the same as on poe2db.tw/us/Charged_Slash.
const L = require('./ledger');
const G = require('./gemData');
const M = require('./damageModel');
const { WEAPON_CLASS } = require('./itemText');
const BLOCKABLE = require('../data/tree-weights.json').assume.find((a) => a.id === 'blockable').value;

// percent: a gain that counts. A jewel has four modifiers at most and moves a figure by about 1%.
const UP = 3, UP_JEWEL = 1;
// A loss that still counts as level: a third of a gain that counts, or a tenth of the gain of the other figure.
const slack = (gain, up) => Math.max(up / 3, gain / 10);
const hitAt = (level) => M.at('damage', level || 85);

// ---------- what the figures work out ----------
const andList = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join(''));
const profileIn = (C) => C.profile || (C.build && C.build.profile) || null;
const levelOf = (C, ...names) => names.map((n) => (C.gemLevels || {})[n]).find(Boolean) || L.maxGemLevel(C.level || 1);
// The plan of a build: { set: 'own' | 'all', kind, skill, reason, notes, args, companion, inUse }. args: the input of damageModel.inputOf() that stays the
// same with every set of gear. reason: why there is no figure. inUse: the number of totems of the profile, typed: the player gave it. companion: it attacks with weapons of its own.
// It is kept with the model.
const PLANS = new WeakMap(), FACTS = ['gems', 'main', 'level', 'gemLevels', 'style', 'build', 'profile', 'phase'];
function planOf(C) {
  const p = profileIn(C), old = PLANS.get(C);
  if (old && FACTS.every((k, i) => old.of[i] === C[k])) return old;
  const plan = p ? profilePlan(C, p) : plainPlan(C, /^(melee|ranged)$/.test(C.style) ? C.main : null, /^(melee|ranged)$/.test(C.style));
  plan.rule = M.rules().figure[plan.set]; plan.of = FACTS.map((k) => C[k]);
  if (plan.args) { plan.args.enemy = plan.rule.enemy; if (!plan.rule.tags) plan.args.tags = null; }
  PLANS.set(C, plan);
  return plan;
}
// Attacks with the main skill. The skill, its support gems and the buffs of all gems have the values of the gem data (gemData.js). A skill the gem data do not
// know has the ones of ledger.GEMS.
function plainPlan(C, name, attacks) {
  const plan = { set: 'own', kind: attacks ? 'attack' : null, skill: name || null, reason: attacks ? null : 'The build is not known: its main skill and the kind of its damage are missing', notes: [], args: null };
  if (!attacks) return plan;
  const sup = [...new Set((C.gems || []).filter((g) => Array.isArray(g) && g[0] === name).flatMap((g) => g[1] || []))], entry = name ? G.skillOf(name) : null;
  const row = (C.gems || []).find((g) => Array.isArray(g) && g[0] === name) || [];
  plan.args = entry ? { kind: 'attack', name, gem: name, entry, level: levelOf(C, name), tags: entry.tags || [], set: G.setNo(row[2]) || G.setNo((C.phase || {}).mainSet) || 1, helpers: G.helpersOf(C.gems, name), effects: Object.fromEntries(sup.map((n) => [n, G.supportOf(n)]).filter((x) => x[1])), buffs: Object.fromEntries((C.gems || []).map(([g]) => [g, G.buffsOf(g, levelOf(C, g))])) }
    : { kind: 'attack', name, gem: name, entry: L.GEMS.attacks[name], level: levelOf(C, name), effects: L.GEMS.effects, buffs: L.GEMS.buffs };
  return plan;
}
// What the gems of a stage do to the enemy, from the table debuffs of data/score-rules.json: [{ name, exposure or curse, value, inc, more }]. rows: gemData.rowsOf(), a gem in
// another one has the supports of that gem. inc: increased effect from the supports of the gem. more: from the gem that holds it. levelAt: (...names) => gem level.
function debuffsOf(rows, levelAt) {
  const R = M.rules(), out = new Map(), at = (list, level) => (list ? list[Math.min(list.length, Math.max(1, level)) - 1] : 0);
  for (const r of rows) {
    const name = G.nameOf(r.skill, 'skill'), d = R.debuffs[name];
    if (!d) continue;
    const key = d.curse ? 'curse_mag' : 'exposure', inc = r.sups.reduce((n, s) => n + (((G.supportOf(s) || {}).effect || {})[key] || 0), 0), more = d.curse && r.host ? at(R.curseHost[G.nameOf(r.host, 'skill')], levelAt(r.host)) : 0;
    const x = d.armour ? { name, armour: true } : { name, ...(d.curse ? { curse: d.curse } : { exposure: true }), value: d.curse ? at(d.value, levelAt(r.skill, name, r.host)) : d.exposure, inc, more }, w = (y) => (y.value || 0) * (1 + y.inc / 100) * (1 + y.more / 100), old = out.get(name);
    if (!old || w(x) > w(old)) out.set(name, x);
  }
  return [...out.values()];
}
function profilePlan(C, p) {
  const said = p.damageSkill || p.skill || null, companion = (p.weapons || {}).use === 'extra';
  if (p.kind === 'attack' && !companion && G.GEMS.ownAttacks.includes(said)) return plainPlan(C, said, true);
  const own = !!(C.gems && C.gems.length), list = own ? C.gems : p.gems || [], rows0 = G.rowsOf({ gems: list, hosted: own && C.phase ? C.phase.hosted : null });
  // The row of a skill: the one in the gem the profile names, the one with sockets of its own, any other.
  const same = (n) => { const l = n ? rows0.filter((r) => r.skill === n || G.fold(r.skill) === G.fold(n) || (G.nameOf(n, 'skill') && G.nameOf(r.skill, 'skill') === G.nameOf(n, 'skill'))) : []; return l.find((r) => p.host && r.host === p.host) || l.find((r) => !r.host) || l[0] || null; };
  const last = !C.build || !(C.build.phases || []).length || !C.phase || C.build.phases[C.build.phases.length - 1] === C.phase, inUse = p.countTyped || last ? p.count || null : null;
  const name = said && G.nameOf(said, 'skill'), skill = name && G.skillOf(name), tags = skill ? skill.tags || [] : null, text = p.skillText && !/\{/.test(p.skillText) ? p.skillText : name || said;
  const plan = { set: 'all', kind: p.kind || null, skill: name || said, reason: null, notes: [], args: null, companion, inUse: p.kind === 'totem' ? inUse : null, typed: !!p.countTyped };
  const none = (reason) => Object.assign(plan, { reason }), granted = p.damageSkill ? [] : (p.granted || []).map((g) => g[1]);
  if (!p.kind) return none(!text ? 'The main skill of the build is not known' : skill ? text + ' deals no damage of its own' : 'No damage data for ' + text);
  if (granted.length) return none('No damage data for ' + andList(granted) + '. ' + text + ' deals no damage of its own');
  if (!said && p.kind !== 'attack' && !p.minion) return none('The main skill of the build is not known');
  // The gem with the supports. A totem or a form holds the skill that deals the damage. A skill in another gem has the supports of that gem.
  const row = same(p.skillText) || same(p.skill) || same(said), at = row ? list.filter((g) => Array.isArray(g) && g[0])[row.i] : null, host = at, held = (row && row.host) || null;
  const sup = row ? [...new Set(row.sups)] : [], gems = host ? list.map((g) => (g === host ? [g[0], sup] : g)) : list, level = held ? levelOf(C, row.skill, name, held) : levelOf(C, ...(host ? [host[0]] : []), name);
  const trigger = held && !companion && p.kind !== 'minion' && p.kind !== 'totem' && G.holderOf(held) === 'trigger' ? held : undefined;
  if (!said) plan.notes.push('The main skill of the build is not known. The figure is the one of the weapon');
  else {
    if (!skill && p.kind === 'attack') plan.notes.push('No damage data for ' + text + '. The figure is the one of the weapon');
    if (!host) plan.notes.push('Support gems of ' + text + ': not known');
  }
  const a = plan.args = {
    kind: p.kind, name: name || said || 'the main skill', gems, gem: host ? host[0] : '', trigger, entry: skill || undefined, part: p.part || undefined, level, tags, set: (host && G.setNo(host[2])) || (own && G.setNo((C.phase || {}).mainSet)) || G.setNo((p.weapons || {}).use) || 1, helpers: G.helpersOf(gems, host ? host[0] : ''), debuffs: debuffsOf(rows0, (...names) => levelOf(C, ...names.filter(Boolean))),
    effects: Object.fromEntries(sup.map((n) => [n, G.supportOf(n)]).filter((x) => x[1])), buffs: Object.fromEntries(gems.map(([g]) => [g, G.buffsOf(g, levelOf(C, g))])), form: tags && tags.includes('Shapeshift') ? true : undefined
  };
  if (p.kind === 'minion') {
    // The minion: typed by the user, of the guide, of the profile, the one the skill summons.
    const bound = [row && row.skill, p.skillText].map((n) => n && G.boundOf(n)).find((b) => b && b.monster), who = ((C.build || {}).settings || {}).minion || (bound && bound.monster) || p.minion || (name && G.minionsOf(name)[0]) || null, companionOf = !!tags && tags.includes('Companion');
    if (!who && name && ((skill && skill.binds) || G.boundOf(name + ': {0}'))) return none('No damage data for ' + text + ': the monster it is bound to is not known');
    const own = who && G.minionOf(who, 1), rows = who && !(own && own.hit) ? G.monstersOf(who, 1, { companion: companionOf }).length : 0;
    a.minionName = who || undefined; a.count = inUse || undefined;
    a.minion = rows ? (l) => G.monstersOf(who, l, { companion: companionOf })[0] : own && own.hit ? (l) => G.minionOf(who, l) : undefined;
    if (rows > 1) plan.notes.push(rows + ' monsters have the name ' + who + '. The first one counts');
    plan.notes.push('Number of minions in use: ' + (!inUse ? 'not known, one counts' : inUse + (p.countTyped ? ', typed' : ', from the build data')));
  } else if (p.kind !== 'totem' && !companion && !trigger) {
    // One Warcry empowers attacks. One with extra damage goes first.
    const cries = [...new Set(gems.map((g) => g[0]))].map((g) => M.warcryOf(g, G.skillOf(g), levelOf(C, g))).filter((w) => w && (!w.tag || (tags || []).some((t) => t.toLowerCase() === w.tag)));
    a.warcry = cries.find((w) => Object.keys(w.gain).length) || cries[0] || null;
    if (cries.length > 1 && !(skill && skill.kind === 'spell')) plan.notes.push('Warcries: ' + a.warcry.name + ' counts, ' + andList(cries.filter((w) => w !== a.warcry).map((w) => w.name)) + ' not');
  }
  if (p.kind === 'totem' && inUse && !p.countTyped) plan.notes.push('Number of totems in use: ' + inUse + ', from the build data');
  if (companion) plan.notes.push('A companion attacks with gear of its own. Your own gear and passives count only with the lines about minions and companions');
  return plan;
}
// The gear of a companion: the slots with Extra. Without them the weapons of the other set (weapon3, weapon4, offhand3) when the companion uses that class. The weapon in
// the hand of the character is not the one of the companion. W: weapons of the profile. With nothing saved the weapon of the guide counts, with its lines (guide: its name).
// bare: without it, for a check of a weapon of the companion.
function ownGear(equipped, W, phase, bare) {
  const extra = Object.entries(equipped || {}).filter(([k, v]) => /Extra$/.test(k) && L.listOf(v).length).map(([k, v]) => [k.slice(0, -5), v]), E = equipped || {}, use = (W.extra || {}).main || [], fits = (v) => L.listOf(v).slice(0, 1).some((x) => !use.length || use.includes(x.itemClass));
  const set = extra.length ? Object.fromEntries(extra) : fits(E.weapon3) ? { weapon: E.weapon3, offhand: E.weapon4 || E.offhand3 } : {};
  const named = ((phase || {}).squire || {}).items || [], of = (slot) => (bare || set.weapon ? null : require('./stageGear').sampleOf(named.find((x) => x.slot === slot && (x.set || 1) === 1))), first = of('weapon');
  if (first) return { weapon: first, offhand: of('offhand'), gear: L.gearSums({ weapon: first, offhand: of('offhand') }), guide: first.name };
  return { weapon: set.weapon, offhand: set.offhand, gear: L.gearSums(set) };
}
// Totems in use of the guide that the worn gear and the passives do not explain. A piece with one more totem adds to them. A typed number can be lower than the
// limit of the character: the result is under 0 then.
const SPARE = new WeakMap();
function spareOf(C, plan) {
  if (!(plan.inUse > 0)) return 0;
  if (!SPARE.has(C)) SPARE.set(C, Math.max(plan.typed ? -Infinity : 0, plan.inUse - M.totemsOf(M.inputOf(C, { gear: L.gearSums(C.equipped) }, C.equipped, Object.assign({ block: 0 }, plan.args)), plan.rule.options)));
  return SPARE.get(C);
}
const BLOCKS = new WeakMap(); // figures of a set -> { C, v }: the chance to block of the character
function inputFor(C, F, equipped, bare) {
  const plan = planOf(C), own = plan.companion ? ownGear(equipped, profileIn(C).weapons || {}, C.phase, bare) : undefined, I = M.inputOf(C, F, equipped, Object.assign({ spare: spareOf(C, plan), own }, plan.args));
  if (!plan.companion) BLOCKS.set(F, { C, v: I.block }); else if (own.guide) I.ofGuide = true;
  return I;
}
// The facts of the build for condShare(): { weaponClass, kinds, tags, form, block, ... }. null for a build with no damage figure.
const contextOf = (C) => { const plan = planOf(C); return plan.args ? M.contextOf(inputFor(C, L.figures(C, C.equipped), C.equipped)) : null; };
// What a conditional line counts for: [low, high], as a share of its value. ctx: contextOf(), or { weaponClass, block } for attacks.
const condShare = (cond, value, ctx) => M.condShare(cond, value, Object.assign({ kinds: ['attack'] }, ctx));

// ---------- damage ----------
// Damage per second at both ends of the range: { lo, hi, rate: [low, high], speed, level, part, upper, perUse, reason, wrongWeapon, notCounted, ... } of
// damageModel.damageOf(). lo and hi are null when there is no figure, reason says why.
function figureOf(C, F, equipped, bare) {
  const plan = planOf(C);
  if (!plan.args || plan.reason) return { lo: null, hi: null, rate: null, speed: null, level: null, part: null, upper: null, perUse: false, reason: plan.reason, wrongWeapon: false, notCounted: [] };
  const I = inputFor(C, F, equipped, bare), f = M.damageOf(I, plan.rule.options);
  if (f.lo != null && I.ofGuide) f.ofGuide = I.ofGuide;
  return f.lo == null && plan.companion && !I.weapons.length ? Object.assign({}, f, { reason: 'The weapon of the Squire is not saved' }) : f;
}
// The same, and null with no figure.
function damageOf(C, F, equipped) { const f = figureOf(C, F, equipped); return f.lo == null ? null : f; }
// The printed damage of a weapon by type, the average of the range.
const printed = (w) => Object.fromEntries(Object.entries(M.printedOf(w)).map(([t, v]) => [t, (v[0] + v[1]) / 2]));

// ---------- survival ----------
// Chance to block in percent. The figure is kept with the figures of the set.
function blockOf(C, F) {
  if (!(F.gear.block > 0)) return 0;
  let k = BLOCKS.get(F);
  if (!k || k.C !== C) { BLOCKS.set(F, k = { C, v: M.blockOf(M.inputOf(C, F, null, Object.assign({ block: 0 }, planOf(C).args)), F.gear) }); }
  return k.v;
}
function layersOf(C, F, block) {
  const o = planOf(C).rule.options, g = F.gear.stats, t = (C.tree && C.tree.stats) || {}, sum = (k) => (g[k] || 0) + (t[k] || 0);
  const mana = !o.allLayers ? 0 : F.mana != null ? F.mana : M.manaOf({ level: C.level || 1, int: (F.attrs || {}).int || 0, flat: sum('mana'), inc: sum('mana_pct') });
  return M.layersOf(C, F, { block, mana, ward: F.ward || 0, manaFirst: F.manaFirst || 0 }, o);
}
const armourOf = (C, F) => layersOf(C, F, 0).armour;
// null when the Life is not known. With no resistances known all of them count as at the maximum.
const survivalOf = (C, F) => (F.life ? M.survivalOf(layersOf(C, F, blockOf(C, F)), planOf(C).rule.options, BLOCKABLE) : null);
const lifeWhy = (C, F) => (F.life ? null : !C.level ? 'The level of the character is not known' : 'No worn gear is saved');

// ---------- quality ----------
// Quality multiplies the physical damage of a weapon and the defences of an armour piece: base x (1 + quality) x
// (1 + increases). The armour figures of 18 logged items on 3 bases agree with that.
const QUALITY_PROPS = { w: ['Physical Damage'], a: ['Armour', 'Evasion Rating', 'Energy Shield'] };
const raised = new WeakMap();
// The item as it is at 20% quality, or the item itself when it has 20% or cannot get it.
function atQuality(item, slot) {
  const f = item ? L.qualityFactor(item) : 1, keys = /^weapon/.test(slot) || (/^offhand/.test(slot) && item && WEAPON_CLASS.test(item.itemClass)) ? QUALITY_PROPS.w : /^(body|helmet|gloves|boots|offhand)(Extra|\d)?$/.test(slot) ? QUALITY_PROPS.a : [];
  if (f === 1 || !keys.some((k) => (item.props || {})[k])) return item;
  if (!raised.has(item)) {
    const props = Object.assign({}, item.props);
    for (const k of keys) if (props[k]) props[k] = String(props[k]).replace(/\d[\d,]*/g, (n) => String(Math.round(+n.replace(/,/g, '') * f)));
    raised.set(item, Object.assign({}, item, { props }));
  }
  return raised.get(item);
}

// ---------- one swap ----------
const one = (v) => Math.round(v * 10) / 10 || 0;
const sign = (v) => (v > 0 ? '+' : '') + v + '%';
// The figures of the worn set with the piece of one slot at 20% quality. They are the same for every item of a list and are kept with the model.
// A place whose piece a companion can wear: it is compared with what is saved there, the weapon of the guide does not count.
const ofCompanion = (C, slot) => planOf(C).companion && /^(?:weapon3|weapon4|offhand3|.*Extra)$/.test(slot);
const WORN = new WeakMap(), KEEPS = ['equipped', 'res', 'attrs', 'life', 'tree', 'quest'];
function wornOf(C, slot, idx, old20, was) {
  const of = [planOf(C), old20].concat(KEEPS.map((k) => C[k]), Object.values(C.equipped || {})), id = slot + '|' + (idx || 0);
  if (!WORN.has(C)) WORN.set(C, new Map());
  let w = WORN.get(C).get(id);
  if (!w || w.of.length !== of.length || !w.of.every((x, i) => x === of[i])) {
    const now = L.gearSums(C.equipped), A = L.figures(C, was, now);
    WORN.get(C).set(id, w = { of, now, A, da: figureOf(C, A, was, ofCompanion(C, slot)), sa: survivalOf(C, A) });
  }
  return w;
}
// idx: the place in the list of rings or jewels. Result: {
//   damage, damageRange: [low, high], survival    percent of the current character, null when there is no figure
//   overall     both figures as one percent
//   verdict     'upgrade' | 'side' | 'skip', trade: true when one rises and the other falls
//   breaks, risks, fixes, unread, hard            from ledger.swap
//   text        { damage, survival, quality, reason, note } for the card. quality: the new piece counts at 20% and has less. reason: there is no damage
//               figure, and why. note: the damage figure is an upper value, and why. A text that does not apply is missing
//   reasons     { damage, survival }: why a figure is null, null with a figure
//   ledger      the ledger.swap() result
// }
// A weapon the main skill does not work with is a break.
// 'upgrade': no break, one figure up by 3% or more (a jewel 1%), and the other down by no more than a third of that or a tenth of the
// gain.
function score(C, slot, piece, idx) {
  const item = L.inTreeOf(C, slot, piece), led = L.swap(C, slot, item, idx);
  const old = L.listOf(C.equipped[slot])[slot === 'ring' || slot === 'jewel' ? idx || 0 : 0] || null, old20 = atQuality(old, slot), new20 = atQuality(item, slot);
  const was = old20 === old ? C.equipped : L.withPiece(C.equipped, slot, old20, idx), next = L.withPiece(C.equipped, slot, new20, idx);
  const { now, A, da, sa } = wornOf(C, slot, idx, old20, was), B = L.figures(C, next, now), db = figureOf(C, B, next, ofCompanion(C, slot)), sb = survivalOf(C, B), has = da.lo != null && db.lo != null && da.hi > 0;
  const out = { damage: null, damageRange: null, survival: null, overall: 0, verdict: 'side', trade: false, breaks: led.breaks, risks: led.risks, fixes: led.fixes, left: led.left, unread: led.unread, hard: led.hard, text: {}, reasons: { damage: has ? null : da.reason || db.reason || 'The damage with the worn set is 0', survival: sa && sb ? null : lifeWhy(C, sa ? B : A) }, ledger: led };
  if (has) {
    const r = [((da.lo > 0 ? db.lo / da.lo : db.hi / da.hi) - 1) * 100, (db.hi / da.hi - 1) * 100].sort((x, y) => x - y);
    out.damageRange = r.map(one); out.damage = one((r[0] + r[1]) / 2);
    const [x, y] = r.map((v) => Math.round(v) || 0);
    out.text.damage = 'Damage ' + sign(out.damage) + ' (estimate' + (x === y ? '' : ', ' + sign(x) + ' to ' + sign(y)) + ')';
    if (da.upper || db.upper) out.text.note = 'The damage figure is an upper value. ' + (db.upper || da.upper);
  } else out.text.reason = 'No damage figure. ' + out.reasons.damage;
  if (item && db.wrongWeapon && !da.wrongWeapon) { out.breaks.push(db.reason); if (out.left !== out.breaks) out.left.push(db.reason); }
  if (sa && sb) { out.survival = one((sb.pool / sa.pool - 1) * 100); out.text.survival = 'Survival ' + sign(out.survival) + ' (estimate)'; }
  if (new20 !== item) out.text.quality = 'Counted at 20% quality. The item has ' + (item.quality || 0) + '%';
  const d = out.damage || 0, s = out.survival || 0;
  out.overall = one(((1 + d / 100) * (1 + s / 100) - 1) * 100);
  const least = slot === 'jewel' ? UP_JEWEL : UP, up = d >= least || s >= least, down = Math.min(d, s) < -slack(Math.max(d, s), least);
  out.trade = up && down;
  out.verdict = led.breaks.length ? (up ? 'side' : 'skip') : up ? (down ? 'side' : 'upgrade') : out.overall <= -least ? 'skip' : 'side';
  return out;
}
// The figures of the current set: { rate: [low, high] attacks per second of the main skill before its own multiplier,
// speed: [low, high] increased attack speed, level, armour, reduction, block, es, evasion }. A figure that is not known is null. For the page also:
//   kind, skill, part   what the damage figure is about. damage: [low, high] for each second, against the enemy of the rules
//   ofGuide             true: the weapon of the companion is not saved, the figure counts the one of the guide
//   perUse              true: the time of one use is not known, damage is the damage of one use. upper: why damage is an upper value, or null
//   pool                the survival figure. reasons: { damage, survival } why a figure is null
//   notes               what the figures leave out or assume, as texts
//   upTo                the conditions of the high end of the damage: [{ text, less }] of damageModel.upperEnd(), the largest first
function figuresNow(C) {
  const F = L.figures(C, C.equipped), d = figureOf(C, F, C.equipped), s = survivalOf(C, F), on = d.lo != null, plan = planOf(C);
  return {
    rate: on && d.rate ? d.rate.map((v) => +v.toFixed(2)) : null, speed: on ? d.speed : null, level: on ? d.level : null, armour: s ? Math.round(s.armour) : null, reduction: s ? Math.round(s.reduction * 100) : null, block: s ? Math.round(s.block) : null, es: s ? Math.round(s.es) : null, evasion: s ? Math.round(s.evasion) : null,
    ...(d.ofGuide ? { ofGuide: true } : null), kind: plan.kind, skill: plan.skill, part: d.part, damage: on ? [d.lo, d.hi].map(Math.round) : null, perUse: d.perUse, upper: d.upper, get upTo() { return on ? M.upperEnd(inputFor(C, F, C.equipped), plan.rule.options) : []; }, pool: s ? Math.round(s.pool) : null, reasons: { damage: on ? null : d.reason, survival: s ? null : lifeWhy(C, F) },
    notes: on ? plan.notes.concat(d.notCounted.filter((t) => t !== d.upper), s && !F.res ? ['Resistances: not known, they count at the maximum'] : []) : []
  };
}
// How much more damage per second a weapon needs in place of `levels` skill levels: 1.15 is 15% more. Without a damage figure: 5% for each level.
function levelWorth(C, levels) {
  if (!(levels > 0)) return 1;
  const plan = planOf(C), step = Math.pow(M.rules().levelStep, levels);
  if (!plan.args || plan.reason) return step;
  const I = inputFor(C, L.figures(C, C.equipped), C.equipped), a = M.damageOf(I, plan.rule.options), b = M.damageOf(Object.assign({}, I, { level: I.level - levels }), plan.rule.options);
  return a.lo > 0 && b.lo > 0 ? a.lo / b.lo : step;
}

module.exports = { score, inputFor, figureOf, damageOf, survivalOf, figuresNow, planOf, contextOf, condShare, armourOf, blockOf, printed, atQuality, hitAt, levelWorth, ARMOUR_RATIO: M.K.armourRatio, BLOCK_CAP: M.K.blockCap };
