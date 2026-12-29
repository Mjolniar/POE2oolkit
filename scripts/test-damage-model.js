'use strict';
// The damage and survival model: formulas, every kind of build, and the same figures as src/swapScore.js for the worn set, the purchases
// and the helmets of test-swap-score.js. Run: node scripts/test-damage-model.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), src = (f) => require(path.join(ROOT, 'src', f)), data = (f) => require(path.join(ROOT, 'data', f));
const M = src('damageModel'), L = src('ledger'), S = src('swapScore'), eng = src('engine'), FIX = require('./test-ledger');
const SKILLS = data('skills.json').skills, SUPPORTS = data('supports.json').supports, MINIONS = data('minions.json').minions, RULES = data('score-rules.json');
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got))); } };
const near = (name, got, want, by = 0.01) => ok(typeof got === 'number' && Math.abs(got - want) <= by, name + ' (expected ' + want + ')', got);
const same = (name, got, want) => ok(got > 0 && Math.abs(got / want - 1) < 1e-6, name + ' (expected ' + want + ')', got);
const sum = M.sum;

// ---------- 1. formulas ----------
const none = M.noEnemy(82), boss = M.enemy({ level: 82, kind: 'boss' });
const bare = (o) => M.enemy(Object.assign({ level: 82, armour: 0, resist: { fire: 0, cold: 0, lightning: 0, chaos: 0 } }, o));
near('base hit: (100 + 20 x 0.5) x 203%', sum(M.baseHit({ base: { phys: 100 }, added: { phys: 20 }, addedMult: 0.5, skill: 203 })), 223.3);
const c1 = M.convert({ phys: 100 }, { skill: { phys: { lightning: 75 } }, other: { phys: { fire: 40 }, lightning: { cold: 50 } }, gain: { all: { chaos: 10 } } });
near('conversion: physical left', sum(c1, ['phys']), 15); near('conversion: fire', sum(c1, ['fire']), 10); near('conversion: lightning', sum(c1, ['lightning']), 37.5);
near('conversion: cold from converted lightning', sum(c1, ['cold']), 37.5); near('extra damage: 10% of all of it', sum(c1, ['chaos']), 10);
const c2 = M.convert({ phys: 100 }, { other: { phys: { fire: 90, cold: 60 } } });
near('shares above 100% are scaled', sum(c2, ['fire']), 60); near('nothing left', sum(c2, ['phys']), 0); near('no share is lost', sum(c2), 100);
near('increases add, more multiplies', sum(M.hitOf({ base: { fire: 100 }, inc: { all: 50, fire: 30, ele: 20, phys: 99 }, more: { all: 1.2, ele: 1.25 } })), 300);
near('more maximum physical damage: the high end only', M.hitOf({ base: { phys: [100, 200] }, more: { physMax: 1.3 } }).phys.join() === '100,260' ? 1 : 0, 1);

near('hit chance 2000 against 941', M.hitChance(2000, 941), 1); near('hit chance 500 against 941', M.hitChance(500, 941), 1.25 * 500 / (500 + 0.3 * 941), 1e-9);
near('hit chance at 9 m', M.hitChance(2000, 941, { distance: 9 }), 1.25 * 200 / (200 + 0.3 * 941), 1e-9); near('hit chance floor', M.hitChance(1, 1e6), 0.05); near('spells hit', M.hitChance(0, 1e6, { always: true }), 1);
near('critical: 9% base, 200% increased', M.critical({ base: 9, inc: 200 }).chance, 0.27, 1e-9); near('critical factor', M.critical({ base: 9, inc: 200, bonusAdd: 50 }).factor, 1.405, 1e-9);
near('critical: Critical Weakness adds at the end', M.critical({ base: 9, inc: 200, total: 10 }).chance, 0.37, 1e-9); near('critical: lucky', M.critical({ base: 30, lucky: true }).chance, 0.51, 1e-9);
near('critical: second accuracy roll', M.critical({ base: 50 }, 0.8).chance, 0.4, 1e-9); near('critical: cap', M.critical({ base: 90, inc: 100 }).chance, 1);

near('attack rate', M.rateOf({ time: 1 / 1.5, inc: 40, more: 1.1 }), 2.31, 1e-9); near('attack rate with 15% more of the skill', M.rateOf({ time: 1 / 1.65, skillSpeed: 115, inc: 44 }), 2.7324, 1e-4);
near('added attack time', M.rateOf({ time: 0.8, addedTime: 0.2 }), 1); near('added attack time gets the attack speed too', M.rateOf({ time: 0.8, addedTime: 0.2, inc: 50 }), 1.5, 1e-9);
near('seconds added to the cast time come after the speed', M.rateOf({ time: 1, inc: 100, timeAdd: 0.5 }), 1, 1e-9); near('cooldown', M.rateOf({ time: 0.5, cooldown: 4 }), 0.25);
near('crossbow: 5 bolts, 0.2 s each, 1 s reload', M.rateOf({ time: 0.2, bolts: 5, reload: 1 }), 2.5, 1e-9); near('server tick', M.rateOf({ time: 0.01 }), 1 / 0.033, 1e-9);
near('two weapons: the average time', M.rateOfTwo(2, 1), 4 / 3, 1e-9);

near('boss fire resistance', boss.resist.fire, 30); near('Exposure on a boss: 15', M.enemy({ kind: 'boss', exposure: true }).resist.fire, 15); near('Exposure can go under 0', M.enemy({ exposure: true }).resist.cold, -30);
near('curse on a boss counts half', M.enemy({ kind: 'boss', curse: { fire: 40 } }).resist.fire, 10);
near('penetration', M.afterPen(50, 20), 30); near('penetration stops at 0', M.afterPen(10, 30), 0); near('no penetration under 0', M.afterPen(-20, 30), -20);
near('armour: 5375 against 1000', M.armourShare(5375, 1000), 0.3496, 1e-4); near('armour cap of a monster', M.armourShare(1e9, 1, 75), 0.75); near('negative armour', M.armourShare(-5375, 1000), -0.3496, 1e-4);
const fire = { fire: 1000 };
near('boss takes 700 of 1000 fire', M.takenHit(fire, boss).total, 700); near('with 20% penetration', M.takenHit(fire, boss, { fire: 20 }).total, 900); near('with Shock', M.takenHit(fire, M.enemy({ kind: 'boss', shock: true })).total, 840);
near('Broken Armour and Shock add up', M.takenHit({ phys: 1000 }, M.enemy({ broken: true, shock: true })).total, 1450); near('uber: 70% less', M.takenHit(fire, M.enemy({ kind: 'uber' })).total, 150);
near('Withered does not count for hits', M.takenHit({ chaos: 1000 }, M.enemy({ withered: 10 })).total, 1000); near('Withered counts for hits with the keystone', M.takenHit({ chaos: 1000 }, M.enemy({ withered: 10, witheredHits: true })).total, 1500);
near('Withered: 50% for damage over time', M.takenDot(1000, 'chaos', M.enemy({ withered: 12 })), 1500); near('armour does not count for Bleeding', M.takenDot(100, 'phys', M.enemy({ broken: true })), 100);

const h = { rate: 1, hit: 1 }, ail = M.ailment;
near('bleed: 30% each second', ail('bleed', { phys: 1000 }, bare(), h, { chance: 1 }).dps, 300); near('bleed: moving target', ail('bleed', { phys: 1000 }, bare(), h, { chance: 1, moving: true }).dps, 600);
near('poison: 20% of physical and chaos', ail('poison', { phys: 600, chaos: 400, fire: 999 }, bare(), h, { chance: 1 }).dps, 200);
near('poison: 3 places, 2 hits a second', ail('poison', { chaos: 1000 }, bare(), { rate: 2, hit: 1 }, { chance: 1, stacks: 2 }).dps, 600);
near('poison: too few hits to keep it', ail('poison', { chaos: 1000 }, bare(), { rate: 1, hit: 1 }, { chance: 0.1 }).active, 0.4, 1e-9);
near('ignite: strong hit', ail('ignite', { fire: 400000 }, bare(), h).dps, 80000); near('ignite: resistance counts, penetration does not', ail('ignite', { fire: 400000 }, boss, h).dps, 56000);
near('ignite chance: 7130 of 71303 is 2%, 8 hits', M.igniteChance(7130.3, 1, bare()), 0.16, 1e-6);
near('critical hits raise an ailment', ail('bleed', { phys: 1000 }, bare(), { rate: 0.125, hit: 1, crit: { chance: 0.5, bonus: 1 } }, { chance: 1 }).dps, 450);
near('faster ailment: less time', ail('ignite', { fire: 400000 }, bare(), h, { faster: 100 }).time, 2.5); near('faster ailment: more damage', ail('ignite', { fire: 400000 }, bare(), h, { faster: 100 }).dps, 160000);
near('strong rolls stay', ail('poison', { chaos: [0, 1000] }, bare(), { rate: 1, hit: 1 }, { chance: 1 }).one, 160, 1e-6);

const spell = M.dpsOf({ kind: 'spell', base: { fire: [266, 399] }, inc: { all: 200, fire: 100 }, more: { all: 1.3 }, crit: { base: 7, inc: 100 }, rate: { time: 1.2, inc: 50 }, pen: { fire: 20 } }, boss);
near('spell: hit', sum(spell.raw), 332.5 * 4 * 1.3, 1e-6); near('spell: damage per second', spell.hitDps, 332.5 * 4 * 1.3 * 0.9 * 1.14 * 1.25, 1e-6);
near('damage over time of a skill', M.dpsOf({ kind: 'dot', dots: [{ base: 454.8, type: 'chaos', inc: 200, more: 1.3 }] }, M.enemy({ kind: 'boss', withered: 10 })).total, 454.8 * 3 * 1.3 * 1.5, 1e-6);
near('stacking damage over time', M.dotOf({ base: 100, type: 'chaos', stacks: 3, rate: 1, duration: 2 }, bare()), 200);
const slam = M.dpsOf({ always: true, base: { phys: 1000 }, rate: { time: 1 }, crit: { never: true }, slam: { aftershock: 50, boost: 1, warcry: { gain: { phys: { fire: 49 } }, count: 2, cooldown: 8, cast: 0.8 } } }, none);
near('slam: uptime of the Warcry', slam.warcry, 2 / 8.8, 1e-9); near('slam: Aftershock, Ancestral Boost, Warcry', slam.hitDps, 1000 * 1.3 * (1 + 0.49 * 2 / 8.8) * 1.5, 1e-6); near('empowered attacks: one boss, 10 power each', M.empowered(20, 10, 50), 2);
const hitBase = { always: true, base: { phys: 1000 }, rate: { time: 1 }, crit: { never: true } };
near('totems multiply', M.dpsOf(Object.assign({ uses: 2 }, hitBase), none).hitDps, 2000); near('hits for each use', M.dpsOf(Object.assign({ hitsPerUse: 3 }, hitBase), none).hitDps, 3000);
near('Culling Strike on a boss', M.dpsOf(Object.assign({ cull: true }, hitBase), M.enemy({ kind: 'boss', armour: 0 })).hitDps, 1000 * 100 / 95, 1e-6);
const half = M.dpsOf({ base: { fire: 1000 }, rate: { time: 1 }, crit: { base: 50 }, accuracy: 300 }, M.enemy({ level: 82, resist: { fire: 0 } })), hc = M.hitChance(300, M.enemy({ level: 82 }).evasion);
near('attacks that miss: a critical hit needs a second roll', half.hitDps, 1000 * hc * (1 + 0.5 * hc), 1e-6);

near('Life at level 90, 100 Strength', M.lifeOf({ level: 90, str: 100, flat: 500, inc: 50 }), 2694); near('Life with 1 for each Strength', M.lifeOf({ level: 90, str: 100, perStr: 1 }), 1196); near('Life of 1', M.lifeOf({ level: 90, flat: 500, ci: true }), 1);
near('Mana', M.manaOf({ level: 90, int: 200 }), 790); near('accuracy', M.accuracyOf({ level: 90, dex: 100 }), 1134);
near('evade: 10000 against 2114', M.evadeChance(10000, 2114), 0.95 * 10000 / (10000 + 4 * 2114), 1e-9); near('evade cap', M.evadeChance(1e12, 1), 0.95, 1e-6); near('evade: unlucky', M.evadeChance(10000, 2114, -1), 0.5147 ** 2, 1e-3);
near('deflect: 8000 against 2114', M.deflectChance(8000, 2114), 1.5 - 1.5 * 2114 / (2114 + 960), 1e-9); near('deflect cap', M.deflectChance(1e9, 2114), 0.95); near('no deflection rating', M.deflectChance(0, 2114), 0);
near('block: maximum 50%', M.blockChance({ shield: 30, inc: 100 }), 0.5); near('block', M.blockChance({ shield: 26, added: 5, inc: 20 }), 0.372, 1e-9);
const P0 = { life: 2000, es: 1000, armour: 10000, resist: { fire: 75, chaos: 0 } };
near('fire hit of 4000', 4000 * M.share(P0, 'fire', 4000), 1000); near('fire hit with 8% penetration', 4000 * M.share(P0, 'fire', 4000, 8), 1320);
near('armour on fire works on the hit before resistance', M.share(Object.assign({}, P0, { armourOn: { fire: 50 } }), 'fire', 1000), 0.25 * (1 - 5000 / 15000), 1e-9);
near('chaos takes the shield twice', M.poolOf(P0, 'chaos'), 2500); near('poison goes past the shield', M.poolOf(P0, 'chaos', { bypass: true }), 2000); near('Ward adds to the pool', M.poolOf({ life: 1000, ward: 300 }), 1300);
near('40% from Mana: Life sets the limit', M.poolOf({ life: 1000, mana: 2000, manaFirst: 40 }), 1666.67); near('40% from Mana: Mana sets the limit', M.poolOf({ life: 1000, mana: 300, manaFirst: 40 }), 1300); near('all from Mana', M.poolOf({ life: 1000, mana: 700, manaFirst: 100 }), 1700);
ok(M.hitsSurvived({ life: 1, es: 5000, immune: true }, 'chaos', 500, bare()) === Infinity, 'immune to chaos: no chaos damage');
near('hits survived: evade, deflect and block', M.hitsSurvived({ life: 2000, evasion: 10000, deflect: 8000, block: 40 }, 'phys', 500, bare(), { blockable: 0.8 }), 4 / ((1 - M.evadeChance(10000, 2114)) * (1 - M.deflectChance(8000, 2114) * 0.4) * (1 - 0.32)), 1e-6);

// ---------- 2. the same figures as src/swapScore.js ----------
const BLOCKABLE = data('tree-weights.json').assume.find((a) => a.id === 'blockable').value;
const gems = (C) => ({ entry: L.GEMS.attacks[C.main], effects: L.GEMS.effects, buffs: L.GEMS.buffs, level: (C.gemLevels || {})[C.main] || L.maxGemLevel(C.level || 1) });
function equal(name, C, eq) {
  const F = L.figures(C, eq), plan = S.planOf(C), on = plan.rule.options, I = M.inputOf(C, F, eq, plan.args), a = M.damageOf(I, on), b = S.damageOf(C, F, eq), p = M.survivalOf(M.layersOf(C, F, { block: I.block }), on, BLOCKABLE), q = S.survivalOf(C, F);
  same(name + ': low end', a.lo, b.lo); same(name + ': high end', a.hi, b.hi); same(name + ': survival', p.pool, q.pool);
  ok(a.level === b.level && a.speed.join() === b.speed.join() && Math.abs(a.rate[0] - b.rate[0]) + Math.abs(a.rate[1] - b.rate[1]) < 1e-9 && I.block === S.blockOf(C, F) && ['armour', 'reduction', 'es', 'evasion'].every((k) => Math.abs(p[k] - q[k]) < 1e-9), name + ': level, speed, rate, block, armour', [a, b, p, q]);
}
const worn = FIX.wornSet(), item = FIX.item, C0 = FIX.modelFor(worn), put = (slot, it, idx) => L.withPiece(worn, slot, it, idx);
equal('worn set', C0, worn);
{
  let eq = { weapon: item('HORROR_BEAK'), offhand: item('CHERNOBOG'), helmet: item('VERTEX'), body: item('SOL_VEIL_OLD'), gloves: item('RUNE_GRIP'), boots: item('SPARK_OLD'), belt: item('SOUL_SNARE'), amulet: item('STORM_BEADS'), ring: [item('WRATH_NAIL'), item('SOUL_KNUCKLE_OLD')] };
  const swaps = [['ring', 'HONOUR_LOOP', 0], ['weapon', 'PHOENIX_BOUGHT'], ['gloves', 'SOUL_CARESS'], ['amulet', 'RAGE_BEADS'], ['boots', 'VORTEX_TRACK']];
  equal('set before the purchases', FIX.modelFor(eq), eq);
  for (const [slot, k, idx] of swaps) { eq = L.withPiece(eq, slot, item(k), idx); equal('purchase ' + k, FIX.modelFor(eq), eq); }
  for (const k of ['PLAGUE_DOME', 'PANDEMONIUM_DOME', 'SMILING_KNIGHT', 'GLYPH_STAR', 'BLOOD_PRICE']) equal('helmet ' + k, C0, put('helmet', item(k)));
  equal('no shield', C0, put('offhand', null)); equal('no amulet', C0, put('amulet', null));
  const sword = (line) => eng.parseItem(FIX.ITEMS.PHOENIX.replace('Cold Damage: 110-173 (cold)', line));
  for (const t of ['Elemental Damage: 110-173 (cold), 4-236 (lightning)', 'Elemental Damage: 79-123 (fire), 69-104 (cold), 1-55 (lightning)', 'Elemental Damage: 110-173 (augmented) (cold), 4-236 (lightning)', 'Chaos Damage: 40-80 (chaos)'])
    equal('weapon with ' + t, C0, put('weapon', sword(t)));
  // The charges of a buff, no tree, a bow with a sword skill.
  equal('no tree', FIX.modelFor(worn, { tree: null }), worn);
  const bow = put('weapon', eng.parseItem('Item Class: Bows\nRarity: Rare\nA B\nHeavy Bow\n--------\nPhysical Damage: 100-200\nCritical Hit Chance: 6.50%\nAttacks per Second: 1.20\n--------\nItem Level: 80\n--------\n+2 to Level of all Bow Skills\n60% increased Damage with Bow Skills\n+1 to Level of all Projectile Skills'));
  const Cb = FIX.modelFor(bow, { style: 'ranged', tree: null }), fb = S.figureOf(Cb, L.figures(Cb, bow), bow);
  ok(S.damageOf(Cb, L.figures(Cb, bow), bow) === null && fb.lo === null && fb.wrongWeapon && /Charged Slash/.test(fb.reason), 'a bow with a sword skill: no figure, the reason is given', fb);
}
// Conditions: every phrase of the tree has the same share, but for two phrases that name the weapon.
{
  const t = fs.readFileSync(path.join(ROOT, 'data', 'tree.js'), 'utf8'), T = JSON.parse(t.slice(t.indexOf('{', t.indexOf('POE2_TREE')), t.lastIndexOf('}') + 1)), seen = new Map();
  const eat = (x) => { for (const l of String(x).split('\n')) for (const s of L.linesOf(l)) if (s.cond) seen.set(s.cond + '|' + s.value, s); };
  for (const n of Object.values(T.nodes)) (n[4] || []).forEach(eat);
  for (const a of Object.values(T.asc)) for (const n of Object.values(a.nodes)) (n[4] || []).forEach(eat);
  const old = { weaponClass: 'Two Hand Swords', block: 36 }, now = Object.assign({ kinds: ['attack'], tags: null }, old), diff = [...seen.values()].filter((s) => S.condShare(s.cond, s.value, old).join() !== M.condShare(s.cond, s.value, now).join()).map((s) => s.cond);
  ok(seen.size > 300 && [...new Set(diff)].every((c) => /^(while wielding a Martial Weapon|with Melee Weapons)$/.test(c)), 'conditions: ' + seen.size + ' lines of the tree as in swapScore', [...new Set(diff)]);
  const share = (c, o, v) => M.condShare(c, v || 10, Object.assign({ weaponClass: '', block: 0, kinds: ['attack'], tags: [] }, o)).join();
  ok(share('for Minions', { kinds: ['minion'] }) === '1,1' && share('for Minions') === '0,0' && share('for Totems', { kinds: ['attack', 'totem'] }) === '1,1' && share('for Companions', { kinds: ['minion'], tags: ['minion'] }) === '0,0' && share('for Companions', { kinds: ['minion'], tags: ['companion'] }) === '1,1', 'lines about minions and totems count for such a build');
  ok(share('with Lightning Skills', { tags: ['lightning'] }) === '1,1' && share('with Elemental Skills', { tags: ['cold'] }) === '1,1' && share('with Lightning Skills', { tags: ['cold'] }) === '0,0' && share('for Grenade Skills', { tags: ['grenade'] }) === '1,1' && share('with Spells', { kinds: ['spell'] }) === '1,1' && share('with Spells') === '0,0', 'lines for one kind of skill follow the tags');
  ok(share('with Two Handed Weapons', { weaponClass: 'Talismans' }) === '1,1' && share('with Two Handed Melee Weapons', { weaponClass: 'Bows' }) === '0,0' && share('with Quarterstaves', { weaponClass: 'Quarterstaves' }) === '1,1' && share('with One Handed Weapons', { weaponClass: 'Wands' }) === '1,1' && share('while wielding a Martial Weapon', { weaponClass: 'Staves' }) === '0,0', 'weapon classes');
  ok(share('while wielding a Staff', { weaponClass: 'Staves' }) === '1,1' && share('while wielding a Quarterstaff', { weaponClass: 'Staves' }) === '0,0' && share('while wielding a Wand', { weaponClass: 'Wands' }) === '1,1', 'weapons of spell builds');
  ok(share('with Two Handed Weapons', { weaponClass: 'Traps' }) === '1,1' && share('with Two Handed Melee Weapons', { weaponClass: 'Traps' }) === '0,0' && share('while wielding a Martial Weapon', { weaponClass: 'Traps' }) === '1,1' && share('for throwing Traps', { tags: ['trap'] }) === '1,1' && share('for throwing Traps') === '0,0' && share('for Triggered Spells', { kinds: ['spell'], trigger: true }) === '1,1' && share('for Triggered Spells', { kinds: ['spell'], trigger: false }) === '0,0', 'traps are two-handed ranged Martial Weapons');
  ok(share('while Dual Wielding', { dual: true }) === '1,1' && share('while Dual Wielding', { dual: false }) === '0,0' && share('while Dual Wielding') === '0,1' && share('while holding a Shield', { shield: true }) === '1,1' && share('while Shapeshifted', { weaponClass: 'Talismans', form: true }) === '1,1' && share('while Shapeshifted', { weaponClass: 'Talismans' }) === '0,1', 'a fact nobody gave leaves a range');
  ok(share('with Attack Skills', { tags: null }) === '0,1' && share('for Projectiles', { tags: null }) === '0,0' && share('for Projectiles', { tags: ['projectile'] }) === '1,1' && share('for Projectiles', { tags: [] }) === '0,0', 'tags that are not known, and no tags');
  ok(share('for Empowered Attacks', { empowered: 0.25 }) === '0.25,0.25' && share('for Empowered Attacks') === '0,0' && share('for each Rage') === '0,1', 'empowered attacks count with their share');
}

// ---------- 3. the corrections, off at first ----------
{
  const F = L.figures(C0, worn), g = Object.assign(gems(C0), { entry: SKILLS[C0.main] }), I = M.inputOf(C0, F, worn, g), base = M.damageOf(I), own = SKILLS[C0.main].parts[SKILLS[C0.main].main];
  const plan = S.planOf(C0), on = plan.rule.options, set = (o) => M.damageOf(Object.assign({}, I, { tags: plan.args.tags }), o);
  ok(plan.set === 'own' && Object.keys(on).join() === 'skillSpeed,monsterEvade,deflectCap,supportRange,lineTypes,weaponCheck' && Object.values(on).every((v) => v === true) && plan.rule.enemy === null, 'the set of the test character: six corrections, no enemy', plan.rule);
  same('the skill data of skills.json gives the same figure', set(on).lo, S.damageOf(C0, F, worn).lo); same('the same without the correction of the attack speed', set(Object.assign({}, on, { skillSpeed: false })).lo * own.attackSpeed / 100, S.damageOf(C0, F, worn).lo);
  same('skillSpeed: the attack speed of the skill', M.damageOf(I, { skillSpeed: true }).lo / base.lo, own.attackSpeed / 100); ok(base.notCounted.includes('Attack speed of ' + C0.main) && !M.damageOf(I, { skillSpeed: true }).notCounted.includes('Attack speed of ' + C0.main), 'the attack speed of the skill is named while it is off');
  const lay = M.layersOf(C0, F, { block: I.block }), off = M.survivalOf(lay, {}, BLOCKABLE), acc = M.at('accuracy', 93);
  same('monsterEvade: 95 x evasion / (evasion + 4 x accuracy)', M.survivalOf(lay, { monsterEvade: true }, BLOCKABLE).pool / off.pool, 1 / (1 - 0.95 * lay.evasion / (lay.evasion + 4 * acc)));
  const high = Object.assign({}, lay, { deflect: 1e9 }); near('without deflectCap: 100%', M.survivalOf(high).deflected, 1, 1e-4); near('deflectCap: 95%', M.survivalOf(high, { deflectCap: true }).deflected, 0.95, 1e-9);
  const cond = Object.assign({}, I, { supports: I.supports.concat([Object.assign({ name: 'Close Combat II' }, SUPPORTS['Close Combat II'])]) }), wide = M.damageOf(cond, { supportRange: true });
  same('supportRange: the low end stays', wide.lo, base.lo); same('supportRange: the high end has the 30% more', wide.hi / base.hi, 1.3); same('without it the support counts for nothing', M.damageOf(cond).hi, base.hi);
  ok(M.damageOf(cond).notCounted.includes('Support effects with a condition: Close Combat II'), 'the support with a condition is named', M.damageOf(cond).notCounted);
}

// ---------- 4. every kind of build ----------
const weapon = (o) => Object.assign({ class: 'Two Hand Maces', aps: 1, crit: 5, reload: 0, damage: { phys: [100, 200] } }, o), gear = (stats, cond) => [{ stats, cond: cond || [], names: [] }];
const run = (I, opt) => M.damageOf(Object.assign({ level: 20, charLevel: 82 }, I), opt), withSupports = (...n) => n.map((k) => Object.assign({ name: k }, SUPPORTS[k]));
const c5 = 1 + 0.05, tagsOf = (n) => SKILLS[n].tags, use = (n, o) => Object.assign({ name: n, entry: SKILLS[n], tags: tagsOf(n) }, o);
const at20 = (v) => (Array.isArray(v) && v.length === 40 ? v[19] : v), midOf = (v) => (v[0] + v[1]) / 2;
{ // attack
  const E = SKILLS['Leap Slam'], p = E.parts[E.main], r = run(use('Leap Slam', { weapons: [weapon()], sums: gear({ dmg_pct: 100, flat_fire: 50, fire_pct: 50, attack_speed: 20 }) }));
  same('attack: weapon and added damage', r.lo, (150 * 2 + 50 * 2.5) * at20(p.damage) / 100 * 1.2 * c5);
  same('attack: the added attack time of the skill', run(use('Leap Slam', { weapons: [weapon()] }), { skillSpeed: true }).lo / run(use('Leap Slam', { weapons: [weapon()] })).lo, 1 / (1 + p.addedAttackTime));
  same('attack: levels for melee skills', run(use('Leap Slam', { weapons: [weapon()], sums: gear({ lvl_melee: 2, lvl_projectile: 3 }) })).lo / run(use('Leap Slam', { weapons: [weapon()] })).lo, p.damage[21] / p.damage[19]);
  const e = run(use('Leap Slam', { weapons: [weapon({ damage: { fire: [100, 100] } })], sums: gear({ pen_fire: 20, exposure: 0 }), enemy: { kind: 'boss' }, accuracy: 1e9 }));
  same('attack: enemy with 30% resistance, 20% penetration', e.lo, 100 * at20(p.damage) / 100 * 0.9 * c5);
  same('attack: Exposure on a boss', run(use('Leap Slam', { weapons: [weapon({ damage: { fire: [100, 100] } })], enemy: { kind: 'boss', exposure: true }, accuracy: 1e9 })).lo / e.lo, 0.85 / 0.9);
  same('attack: a line for more Exposure', run(use('Leap Slam', { weapons: [weapon({ damage: { fire: [100, 100] } })], enemy: { kind: 'boss', exposure: true }, accuracy: 1e9, sums: gear({ exposure: 40 }) })).lo / e.lo, 0.91 / 0.9);
  const low = run(use('Leap Slam', { weapons: [weapon({ damage: { fire: [100, 100] } })], enemy: { kind: 'boss' }, dex: 0, charLevel: 82 })); same('attack: chance to hit from level and Dexterity', low.lo / (100 * at20(p.damage) / 100 * 0.7), M.hitChance(486, boss.evasion) * (1 + 0.05 * M.hitChance(486, boss.evasion)));
  ok(run(use('Leap Slam', {})).reason === 'No worn weapon is saved' && run(use('Leap Slam', { held: 'Shields' })).reason === 'No weapon with an attack rate' && run(use('Leap Slam', {})).lo === null, 'attack without a weapon: no figure, the reason is given');
}
{ // spell
  const p = SKILLS.Fireball.parts[0], b = midOf(at20(p.base.fire)), t = SKILLS.Fireball.castTime, c7 = 1 + p.crit / 100;
  same('spell: base damage, cast time and critical hits of the gem', run(use('Fireball', { kind: 'spell' })).lo, b / t * c7);
  const sums = gear({ spell_dmg: 100, fire_pct: 50, ele_atk_pct: 500, attack_speed: 500, cast_speed: 50, crit_spell: 100 }, [{ key: 'flat_fire', value: 20, cond: 'to Spells' }, { key: 'spell_dmg', value: 40, cond: 'if you have Consumed a Corpse Recently' }]);
  const r = run(use('Fireball', { kind: 'spell', sums }));
  same('spell: increases, added damage to spells, cast speed', r.lo, (b + 20) * 2.5 / t * 1.5 * (1 + 2 * p.crit / 100)); same('spell: a line with a condition gives the high end', r.hi / r.lo, 2.9 / 2.5);
  same('spell: levels of fire spells', run(use('Fireball', { kind: 'spell', sums: gear({ lvl_spell_fire: 1, lvl_spell: 1, lvl_spell_cold: 5 }) })).lo / run(use('Fireball', { kind: 'spell' })).lo, midOf(p.base.fire[21]) / midOf(p.base.fire[19]));
  same('spell: seconds added to the cast time', run(use('Fireball', { kind: 'spell', sums: gear({ cast_add: 1.2, cast_speed: 100 }) })).lo, b * c7 / (t / 2 + 1.2));
  same('spell: more spell damage, by type too', run(use('Fireball', { kind: 'spell', sums: gear({ spell_more: 20, spell_more_fire: 10, spell_more_cold: 90 }) })).lo, b / t * c7 * 1.2 * 1.1);
  same('spell: projectile damage', run(use('Fireball', { kind: 'spell', sums: gear({ proj_dmg: 30 }) })).lo, b / t * c7 * 1.3);
  const s = SKILLS.Thunderstorm.parts[0]; same('spell that hits by itself, one at a time, the same enemy once in 0.5 seconds', run(use('Thunderstorm', { kind: 'spell' })).lo, midOf(at20(s.base.lightning)) / 0.5 * (1 + s.crit / 100));
}
{ // slam with a Warcry
  const p = SKILLS.Earthquake.parts[0], cry = M.warcryOf('Infernal Cry', SKILLS['Infernal Cry'], 20), I = { weapons: [weapon()], sums: gear({}) }, plain = run(use('Earthquake', I)).lo;
  ok(cry.per === 10 && cry.cap === 50 && cry.cooldown === 8 && cry.cast === 0.8 && cry.gain.all.fire === at20(SKILLS['Infernal Cry'].parts[0].gain[0].share), 'the Warcry from the data', cry);
  same('slam', plain, 150 * at20(p.damage) / 100 * c5); same('slam: Aftershocks', run(use('Earthquake', Object.assign({}, I, { sums: gear({ aftershock: 25 }) }))).lo / plain, 1.25);
  const up = 2 / 8.8; same('slam: extra fire damage of the empowered attacks', run(use('Earthquake', Object.assign({}, I, { warcry: cry }))).lo / plain, 1 + cry.gain.all.fire / 100 * up);
  same('slam: a line for empowered attacks', run(use('Earthquake', Object.assign({}, I, { warcry: Object.assign({}, cry, { gain: {} }), sums: gear({}, [{ key: 'dmg_pct', value: 60, cond: 'for Empowered Attacks' }]) }))).lo / plain, 1 + 0.6 * up);
  const seismic = M.warcryOf('Seismic Cry', SKILLS['Seismic Cry'], 20); ok(seismic.tag === 'slam' && M.warcryOf('Leap Slam', SKILLS['Leap Slam'], 20) === null, 'a Warcry for slams only', seismic);
  same('a Warcry for slams does nothing for another attack', run(use('Whirling Slash', Object.assign({}, I, { warcry: Object.assign({ gain: { all: { fire: 50 } } }, { per: 10, cap: 50, tag: 'slam', cooldown: 8, cast: 0.8 }) }))).lo, run(use('Whirling Slash', I)).lo);
}
{ // totem
  const e = SKILLS['Dark Effigy'], p = e.parts[e.main], one = midOf(at20(p.base.chaos)) / p.castTime * (1 + p.crit / 100), I = { kind: 'totem', sums: gear({ totem_dmg: 40, spell_dmg: 10, totem_max: 1 }, [{ key: 'chaos_pct', value: 50, cond: 'for Totems' }, { key: 'spell_dmg', value: 99, cond: 'for Minions' }]) };
  same('totem: totem and spell damage, one more totem', run(use('Dark Effigy', I)).lo, one * 2 * 2); same('totem: two placed', run(use('Dark Effigy', Object.assign({}, I, { count: 2 }))).lo, one * 2 * 3);
  same('totem: attack with the weapon', run(use('Shockwave Totem', { kind: 'totem', weapons: [weapon()] })).lo, 150 * at20(SKILLS['Shockwave Totem'].parts[1].damage) / 100 * c5);
  same('totem: the limit is doubled', run(use('Dark Effigy', Object.assign({}, I, { keystones: ['Ancestral Bond'] }))).lo, one * 2 * 4);
}
{ // the total of a build profile, skills of src/gemData.js, triggered skills, a buff with damage
  const I = { kind: 'totem', sums: gear({ totem_max: 1 }) }, two = run(use('Dark Effigy', I)).lo, bow = weapon({ class: 'Bows' });
  same('totem: a total above the own number counts', run(use('Dark Effigy', Object.assign({ total: 3 }, I))).lo, two * 1.5); same('totem: a total below it does not', run(use('Dark Effigy', Object.assign({ total: 1 }, I))).lo, two);
  for (const n of ['Sunder', 'Gas Arrow', 'Fireball', 'Essence Drain']) { const kind = SKILLS[n].kind === 'attack' ? 'attack' : 'spell', o = { kind, weapons: [bow] }; same('entry from gemData.skillOf: ' + n, run(use(n, Object.assign({}, o, { entry: src('gemData').skillOf(n) }))).lo, run(use(n, o)).lo); }
  const burst = SKILLS['Poisonburst Arrow'].parts.find((x) => x.ailmentOnly), pb = run(use('Poisonburst Arrow', { kind: 'poison', weapons: [bow] }));
  ok(pb.part === burst.label && pb.hit[0] === 0 && pb.chance[0] === 1, 'a part that poisons without a hit', pb); same('its poison comes from the damage of the part', run(use('Poisonburst Arrow', { kind: 'poison', weapons: [weapon({ class: 'Bows', damage: { phys: [150, 150] } })], keystones: ['Resolute Technique'] })).lo, 150 * at20(burst.damage) / 100 * M.K.poisonShare / 100);
  const idle = run(use('Fireball', { kind: 'poison' })); ok(idle.notCounted.some((t) => /no chance/.test(t)), 'an ailment without a chance is named', idle.notCounted);
  const shade = SKILLS['Shadow Illusion'], cd = shade.parts.find((x) => x.cooldown).cooldown; near('a triggered skill waits for the cooldown of its first part', run(use('Shadow Illusion', { weapons: [weapon()] })).rate[0], 1 / cd, 1e-6);
  ok(run(use('Thunderous Impact', { weapons: [weapon()] })).notCounted.some((t) => /is triggered: not known/.test(t)), 'a triggered skill without a cooldown is named');
  const light = (stats) => run(use('Radiance', { kind: 'ignite', sums: gear(stats) })).lo; same('a buff that is no Spell: spell lines do nothing', light({ spell_dmg: 90, lvl_spell: 5, lvl_spell_fire: 4 }), light({})); same('a buff that is no Spell: fire damage counts', light({ fire_pct: 50 }), light({}) * 1.5);
}
{ // minion
  const m = MINIONS['Skeletal Arsonist'], hit = (l) => (m.hitMin[l - 1] + m.hitMax[l - 1]) / 2, I = { kind: 'minion', name: 'Skeletal Arsonist', minion: m, count: 4 };
  same('minion: own damage, attack time and critical hits', run(I).lo, hit(20) * 4 / m.attackTime * c5);
  same('minion: only the lines for minions count', run(Object.assign({}, I, { sums: gear({ minion_dmg: 80, dmg_pct: 500, attack_speed: 500, crit_chance: 900, minion_speed: 25 }, [{ key: 'crit_chance', value: 100, cond: 'for Minions' }, { key: 'dmg_pct', value: 20, cond: 'for Companions' }]), tags: tagsOf('Skeletal Arsonist') })).lo, hit(20) * 4 / m.attackTime * 1.8 * 1.25 * 1.1);
  same('minion: levels of minion skills', run(Object.assign({}, I, { sums: gear({ lvl_minion: 3, lvl_spell: 9 }) })).lo / run(I).lo, hit(23) / hit(20));
  const ally = run(Object.assign({}, I, { sums: gear({}, [{ key: 'dmg_pct', value: 30, cond: 'for Allies in your Presence' }]) })); same('minion: a line for allies widens the range', ally.hi / ally.lo, 1.3);
  const mage = MINIONS['Skeletal Storm Mage'], arc = mage.parts[0]; same('minion with a spell of its own', run({ kind: 'minion', name: 'Skeletal Storm Mage', minion: mage }).lo, midOf(at20(arc.parts[0].damage.lightning)) / arc.castTime * (1 + arc.parts[0].crit / 100));
  same('minion from a function of the gem level', run({ kind: 'minion', name: 'Beast', minion: (l) => ({ hit: [l, 3 * l], attackTime: 0.5, critChance: 5 }), sums: gear({ lvl_minion: 5 }) }).lo, 50 / 0.5 * c5);
  const none1 = run({ kind: 'minion', name: 'Wolf Pack', entry: SKILLS['Wolf Pack'] }), none2 = run({ kind: 'minion', name: 'Skeletal Cleric', minion: MINIONS['Skeletal Cleric'] });
  ok(/^Artillery Squad deals damage with a Command Skill/.test(run({ kind: 'minion', name: 'Artillery Squad', minion: MINIONS['Artillery Squad'] }).reason), 'a minion with a Command Skill only: the reason says so');
  ok(none1.lo === null && none1.reason === 'No damage data for Wolf Pack' && none2.reason === 'No damage data for Skeletal Cleric', 'no numbers: an empty figure with the reason', [none1.reason, none2.reason]);
}
{ // damage over time of a skill
  const e = SKILLS['Essence Drain'], p = e.parts.find((x) => x.dot), b = at20(p.dot.chaos), I = { kind: 'dot', sums: gear({ spell_dmg: 100, chaos_pct: 50, dot_dmg: 50, crit_chance: 500, cast_speed: 90, extra_dmg: 50 }) };
  same('damage over time: spell, chaos and damage over time increases', run(use('Essence Drain', I)).lo, b * 3); same('damage over time: Withered', run(use('Essence Drain', Object.assign({}, I, { enemy: { kind: 'boss', withered: 10 } }))).lo, b * 3 * 1.5);
  same('damage over time: a support for all damage', run(use('Essence Drain', Object.assign({}, I, { supports: [{ name: 'x', effect: { dot_more: 30, hit_more: 90 } }] }))).lo, b * 3 * 1.3);
  const w = SKILLS['Flame Wall'].parts.find((x) => x.dot); if (w) same('damage over time without the text on spells: no spell damage', run(use('Flame Wall', { kind: 'dot', sums: gear({ spell_dmg: 100, burn_dmg: 40 }) })).lo, at20(w.dot.fire) * 1.4);
  ok(run(use('Fireball', { kind: 'dot' })).reason === 'No damage over time data for Fireball' && run(use('Essence Drain', Object.assign({}, I, { keystones: ['Withering Disintegration'] }))).lo === null, 'no damage over time: the reason is given');
}
{ // ignite, bleed, poison
  const strong = { phys: [0, 0], fire: [4e5, 4e5] }, mace = weapon({ damage: strong }), p = SKILLS.Earthquake.parts[0], hit = 4e5 * at20(p.damage) / 100;
  const ig = run(use('Earthquake', { kind: 'ignite', weapons: [mace], sums: gear({ ignite_mag: 50, ail_dur: 30, ail_faster: 20 }) }));
  ok(ig.chance[0] === 1, 'ignite: a strong hit always ignites', ig.chance); same('ignite: 20% of the hit, magnitude, faster', ig.ailment[0], hit * 0.2 * 1.5 * 1.2 * (1 + (1 - 0.95 ** (5 * 1.3 / 1.2)))); same('ignite: the hit counts too', ig.lo, ig.hit[0] + ig.ailment[0]);
  const weak = run(use('Earthquake', { kind: 'ignite', weapons: [weapon({ damage: { fire: [100, 100] } })] })); ok(weak.chance[0] > 0 && weak.chance[0] < 0.2, 'ignite: a weak hit has a small chance', weak.chance);
  const inc = SKILLS.Incinerate.parts[0], is = run(use('Incinerate', { kind: 'ignite' })); ok(is.hit[0] === 0 && is.chance[0] === 1 && is.ailment[0] > midOf(at20(inc.base.fire)) * 0.2, 'ignite: a part that only ignites has no hit', is);
  const v = SKILLS['Viper Strike'].parts[0], dagger = weapon({ class: 'Daggers', damage: { phys: [100, 100] }, crit: 1e-9 }), po = run(use('Viper Strike', { kind: 'poison', weapons: [dagger] })), b = 100 * at20(v.damage) / 100;
  same('poison: 100% chance and 120% more magnitude of the skill', po.ailment[0], b * 0.2 * 2.2); same('poison: one more place', run(use('Viper Strike', { kind: 'poison', weapons: [dagger], sums: gear({ poison_max: 1 }) })).ailment[0] / po.ailment[0], 2);
  same('poison: chance from the gear', run(use('Leap Slam', { kind: 'poison', weapons: [dagger], sums: gear({ poison_chance: 10 }) })).chance[0], 0.1);
  same('bleed: an item that says it inflicts Bleeding', run(use('Leap Slam', { kind: 'bleed', weapons: [dagger], sums: gear({ bleed_chance: 1 }) })).chance[0], 1); const g = run(use('Guillotine', { kind: 'bleed', weapons: [dagger] })); same('bleed: from the text of the skill', g.chance[0], 1);
  const cr = run(use('Guillotine', { kind: 'bleed', weapons: [dagger], keystones: ['Crimson Assault'] })); ok(cr.ailment[0] > 0 && cr.ailment[0] < g.ailment[0], 'bleed keystone: 1 second, always as on a moving target, 50% more. One use in 10 seconds: less in total', [g.ailment, cr.ailment]);
}
{ // two weapons
  const a = weapon({ class: 'One Hand Maces', aps: 1.5, damage: { phys: [100, 100] } }), b = weapon({ class: 'One Hand Swords', aps: 1, damage: { phys: [300, 300] } }), rate = 2 / (1 / 1.5 + 1), p = SKILLS['Whirling Slash'].parts[0];
  same('two weapons: average damage and average attack time', run(use('Whirling Slash', { weapons: [a, b] })).lo, 200 * at20(p.damage) / 100 * rate * c5);
  const q = SKILLS.Earthquake.parts[0]; same('two weapons that both hit, with the factor of the skill', run(use('Earthquake', { weapons: [a, b] })).lo, 200 * at20(q.damage) / 100 * rate * c5 * 2 * q.dualWield / 100);
  same('two weapons: a line for one weapon class counts for that hand', run(use('Whirling Slash', { weapons: [a, b], sums: gear({}, [{ key: 'dmg_pct', value: 100, cond: 'with Swords' }]) })).lo, (100 + 600) / 2 * at20(p.damage) / 100 * rate * c5);
}
{ // crossbow, shield, weapon of the skill
  const bow = weapon({ class: 'Crossbows', aps: 1.6, reload: 0.8 }), e = SKILLS['Ice Shards'], n = at20(e.parts.find((p) => p.bolts).bolts), r = run(use('Ice Shards', { weapons: [bow] })).rate[0]; same('crossbow: reload after the last bolt', r, n / (n / 1.6 + 0.8));
  same('crossbow: attack speed also shortens the reload', run(use('Ice Shards', { weapons: [bow], sums: gear({ attack_speed: 50 }) })).rate[0], r * 1.5); ok(run(use('Ice Shards', { weapons: [bow], sums: gear({ bolts: 4 }) })).rate[0] > r, 'crossbow: more bolts');
  const s = SKILLS['Shield Charge'].parts[0], sh = run(use('Shield Charge', { weapons: [weapon()], shieldArmour: 1500 })); same('shield skill: own damage and the armour of the shield', sh.lo, (midOf(at20(s.ownOffHand.phys)) + 100 * midOf(s.perShieldArmour.phys)) * at20(s.damage) / 100 * c5);
  const f = SKILLS['Fulminating Concoction'].parts[0], c = run(use('Fulminating Concoction', {})); same('a skill with a weapon of its own needs no weapon', c.lo, midOf(at20(f.ownWeapon.lightning)) * at20(f.damage) / 100 / f.attackTime * (1 + f.crit / 100));
}
{ // trap: the weapon gives the damage, the cooldown gives the rate
  const e = SKILLS['Null Trap'], p = e.parts[e.main], I = { weapons: [weapon({ class: 'Traps', aps: 1.7, crit: 14 })] };
  same('trap: one use for each cooldown', run(use('Null Trap', I)).lo, 150 * at20(p.damage) / 100 / e.cooldown * 1.14);
  same('trap: trap damage, levels and cooldown recovery', run(use('Null Trap', Object.assign({}, I, { sums: gear({ trap_dmg: 50, lvl_trap: 2 }, [{ key: 'cooldown', value: 25, cond: 'for throwing Traps' }]) }))).lo, 150 * p.damage[21] / 100 / e.cooldown * 1.14 * 1.5 * 1.25);
}
{ // conversion, extra damage, supports, keystones
  const p = SKILLS['Leap Slam'].parts[0], w = [weapon()], b = 150 * at20(p.damage) / 100 * c5, one = (o) => run(use('Leap Slam', Object.assign({ weapons: w }, o))).lo;
  same('extra damage of an item counts as fire damage', one({ sums: gear({ extra_dmg: 20, fire_pct: 100 }) }), b * 1.4);
  same('extra damage of a support', one({ supports: [{ name: 'x', gain: [{ from: 'all', to: 'cold', share: 25 }, { from: 'all', to: 'fire', share: 99, when: 'on a full moon' }] }], sums: gear({ cold_pct: 100 }) }), b * 1.5);
  same('two supports with more damage multiply', one({ supports: [{ effect: { dmg_more: 20 } }, { effect: { atk_more: 10, spell_more: 90, dot_more: 90 } }] }), b * 1.32);
  same('a support for melee skills', one({ supports: [{ effect: { melee_more: 30, proj_more: 90, minion_more: 90 } }] }), b * 1.3); same('Heft: 30% more maximum physical damage', one({ supports: withSupports('Heft') }), b * (100 + 260) / 300);
  same('Avatar of Fire: 75% to fire, nothing else is left', one({ keystones: ['Avatar of Fire'], sums: gear({ fire_pct: 100, phys_pct: 300 }) }), b * 0.75 * 2); same('Resolute Technique: no critical hits', one({ keystones: ['Resolute Technique'] }), b / c5);
  const f = SKILLS.Fireball.parts[0], s = run(use('Fireball', { kind: 'spell', keystones: ['Blackflame Covenant'], sums: gear({ chaos_pct: 100, fire_pct: 900 }) })); same('Blackflame Covenant: fire spells deal chaos damage', s.lo, midOf(at20(f.base.fire)) * 2 / 1.2 * (1 + f.crit / 100));
  const wild = Object.keys(SKILLS).find((n) => SKILLS[n].kind === 'spell' && (SKILLS[n].tags || []).includes('Storm') && run(use(n, { kind: 'spell' })).lo); same('Wildsurge Incantation: 50% more with ' + wild, run(use(wild, { kind: 'spell', keystones: ['Wildsurge Incantation'] })).lo / run(use(wild, { kind: 'spell' })).lo, 1.5);
}
// ---------- 5. survival layers ----------
{
  const F = L.figures(C0, worn), full = (tree, o, more) => { const C = Object.assign({}, C0, { tree: Object.assign({}, C0.tree, tree) }); return M.survivalOf(Object.assign(M.layersOf(C, F, Object.assign({ block: 30 }, o), { allLayers: true }), more), { allLayers: true }, BLOCKABLE); };
  const base = full({}), stone = (...k) => full({ keystones: k }, { mana: 1000 }), es = base.es;
  ok(full({}, { ward: 500 }).pool > base.pool && full({}, { mana: 1000 }).pool === base.pool, 'Ward counts, Mana alone does not');
  const mom = stone('Mind Over Matter'), eb = stone('Mind Over Matter', 'Eldritch Battery'); near('Mana before Life: 1000 more', mom.pool / base.pool, 1 + 1000 / (2466 + es), 0.005); ok(eb.es === 0 && eb.pool > mom.pool, 'Energy Shield as Mana: chaos damage does not count twice against it', [eb, mom]);
  const iron = stone('Iron Reflexes'); ok(iron.evasion === 0 && iron.armour > base.armour, 'all evasion as armour', iron); ok(full({ keystones: ['Glancing Blows'] }).deflected > base.deflected, 'lucky deflection');
  const arm = Object.assign({}, C0.tree.stats, { deflect_arm: 100 }); ok(full({ stats: arm }).deflected > base.deflected && full({ stats: Object.assign({}, C0.tree.stats, { phys_reduction: 10 }) }).pool > base.pool && full({ stats: Object.assign({}, C0.tree.stats, { blocked_taken: 50 }) }).pool < base.pool, 'deflection from armour, physical reduction, damage of blocked hits');
  ok(M.survivalOf(Object.assign(M.layersOf(C0, F), { life: null })) === null, 'no Life: no figure');
  const immune = Object.assign(M.layersOf(C0, F), { life: 1, es: 5000, immune: true }), s = M.survivalOf(immune); near('immune to chaos: the shield counts in full', s.pool, 5001 / ((s.pool && (1 - s.reduction + 3 * 0.25 * (1 - M.armourShare(s.armour * 1.49, M.at('damage', 93)))) / 4.4)) / s.lands / (1 - 0.4 * s.deflected), 1);
}
// ---------- 6. what is not counted ----------
{
  const F = L.figures(C0, worn), note = (I) => M.notCounted(Object.assign({ level: 20 }, I)), ed = note(use('Essence Drain', { kind: 'dot' }));
  ok(ed.includes('Decay') && ed.includes('Other parts of Essence Drain: Projectile'), 'Decay and the hit of the skill', ed); ok(note(use('Leap Slam', { weapons: [weapon()], supports: withSupports('Impale') })).includes('Impale'), 'Impale of a support');
  const l = note(use('Leap Slam', { weapons: [weapon()], sums: [{ stats: { leech: 5, pen_fire: 10, bleed_chance: 1, convert: 20, extra_dmg: 5 }, cond: [], names: [{ key: 'lvl_named', name: 'x' }] }], keystones: ['Vaal Pact', 'Resolute Technique'] }));
  ok(['Leech', 'Penetration and Exposure: no enemy is set', 'Bleeding and Poison', 'Keystone Vaal Pact', 'Converted damage: the lines are read without their types', 'Levels for one kind of skill: the lines are read without their number', 'Attack speed of Leap Slam'].every((t) => l.includes(t)) && !l.some((t) => /Resolute/.test(t)), 'leech, penetration without an enemy, ailments, keystone, lines without a type', l);
  ok(note(use('Flameblast', { kind: 'spell' })).includes('Damage for each stage') && note(use('Detonate Dead', { kind: 'spell' })).includes('Damage from the Life of a corpse') && note({ name: 'Unknown Strike', weapons: [weapon()] }).includes('Level table of Unknown Strike: not known, 5% for each level'), 'stages, corpses, a skill without a table');
  ok(run({ name: 'Unknown Bolt', kind: 'spell' }).reason === 'No damage data for Unknown Bolt' && run({ name: 'Unknown Strike', weapons: [weapon()], sums: gear({ lvl_melee: 1 }) }).lo / run({ name: 'Unknown Strike', weapons: [weapon()] }).lo - 1.05 < 1e-9, 'a skill without data: an attack uses the step of 5%, a spell has no figure');
  ok(M.damageOf(M.inputOf(C0, F, worn, gems(C0))).notCounted.every((t) => typeof t === 'string' && t.length > 3), 'the notes of the worn set are texts');
}
// Every skill, support and minion of the data: a figure or a reason, never NaN.
{
  let figures = 0, reasons = 0; const bad = [], base = { weapons: [weapon({ reload: 0.8 })], shieldArmour: 1000, sums: gear({ dmg_pct: 100, attack_speed: 10 }) };
  const check = (n, I) => { let r; try { r = run(I); } catch (e) { bad.push(n + ': ' + e.message); return; } if (r.lo === null) { reasons++; if (!r.reason) bad.push(n + ': no reason'); } else { figures++; if (!(r.lo >= 0 && r.hi >= r.lo - 1e-9 && Number.isFinite(r.hi)) || r.notCounted.some((t) => /undefined|NaN/.test(t))) bad.push(n + ': ' + JSON.stringify(r).slice(0, 200)); } };
  for (const [n, e] of Object.entries(SKILLS)) for (const kind of ['attack', 'spell', 'dot', 'ignite', 'bleed', 'poison', 'totem']) for (const part of [undefined].concat(kind === 'attack' ? (e.parts || []).map((p, i) => i) : [])) check(n + ' as ' + kind, use(n, Object.assign({ kind, part }, base)));
  for (const [n, s] of Object.entries(SUPPORTS)) check('support ' + n, use('Leap Slam', Object.assign({}, base, { supports: [Object.assign({ name: n }, s)] })));
  for (const [n, m] of Object.entries(MINIONS)) check('minion ' + n, { kind: 'minion', name: n, minion: m });
  ok(!bad.length && figures > 1000, 'all data runs: ' + figures + ' figures, ' + reasons + ' reasons', bad.slice(0, 8)); console.log('all data: ' + figures + ' figures, ' + reasons + ' without a figure and with a reason');
}
// ---------- 7. rules as data ----------
{
  const code = fs.readFileSync(path.join(ROOT, 'src', 'damageModel.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/ .*$/gm, ''), roster = JSON.stringify(data('class-roster.json'));
  const names = Object.keys(SKILLS).concat(Object.keys(SUPPORTS), Object.keys(MINIONS), Object.keys(RULES.keystones), RULES.keystonesOther, [...roster.matchAll(/"name":"([^"]+)"/g)].map((m) => m[1])), texts = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1]);
  ok(names.length > 1200 && !names.some((n) => texts.some((t) => (n.length > 4 && t.includes(n)) || t === n)), 'no class, ascendancy, skill, support or keystone name in src/damageModel.js', names.filter((n) => texts.some((t) => (n.length > 4 && t.includes(n)) || t === n)).slice(0, 5));
  const keys = new Set(Object.values(SUPPORTS).flatMap((s) => Object.keys(s.effect || {}).concat((s.cond || []).map((c) => c[0])))); ok(Object.keys(RULES.more).filter((k) => !keys.has(k)).length === 0, 'every own factor of the rules is a key of a support', Object.keys(RULES.more).filter((k) => !keys.has(k)));
  ok(L.apsDefault({ weaponClasses: { 'Two Hand Swords': 'weapon' } }) === 0 && RULES.keystones["Giant's Blood"].lifePerStr === L.lifePerStr({ tree: { keystones: ["Giant's Blood"] } }, { names: [] }), 'attack rate minimum and Life for each Strength as in the ledger');
}
{ // load time, best of 5
  const time = (f) => { let best = 1e9; for (let i = 0; i < 5; i++) { delete require.cache[require.resolve(f)]; const t0 = process.hrtime.bigint(); const m = require(f); if (m.rules) m.rules(); best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6); } return best; };
  const a = time(path.join(ROOT, 'src', 'damageModel.js')), b = time(path.join(ROOT, 'data', 'score-rules.json')); ok(a < 60 && b < 60, 'load time under 60 ms', [a, b]); console.log('load time: damageModel.js with its rules ' + a.toFixed(2) + ' ms, score-rules.json ' + b.toFixed(2) + ' ms');
}
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
