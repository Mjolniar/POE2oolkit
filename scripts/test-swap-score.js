'use strict';
// Damage and survival of a swap, on real purchases. Run: node scripts/test-swap-score.js [--table]
// The items and the character come from test-ledger.js.
const path = require('path');
const ROOT = path.join(__dirname, '..');
const eng = require(path.join(ROOT, 'src', 'engine'));
const L = require(path.join(ROOT, 'src', 'ledger'));
const S = require(path.join(ROOT, 'src', 'swapScore'));
const gp = require(path.join(ROOT, 'src', 'gearPlan'));
const F = require('./test-ledger');
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got))); } };
const near = (v, want, by) => v != null && Math.abs(v - want) <= by;
const item = F.item;
const eq2 = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, a);
const pct = (v) => (v == null ? '-' : (v > 0 ? '+' : '') + v.toFixed(1) + '%');

// ---- the panel ----
const real = F.wornSet(), C = F.modelFor(real), now = S.figuresNow(C);
ok(now.reduction === 49 && near(now.armour, 4572, 3), 'armour: 49% as on the character panel', now);
ok(near(now.block, 39, 3), 'block: within 3 points of the 39% of the panel. Jewels are not in the figure', now);
ok(now.level === 29 && now.speed[0] === 44 && now.speed[1] === 97, 'skill level 29. Attack speed 44% with no condition: gloves 23, tree 1, Rapid Attacks II 20. 97% with kills and the banner', now);
// The same armour with 12 for the 10 of the formula gives 44%.
ok(Math.round(100 * now.armour / (now.armour + 12 * S.hitAt(93))) === 44, 'the other published ratio does not give the panel figure');

// ---- the corrections of the formulas, for the test character ----
{
  ok(near(now.rate[0], 1.65 * 1.15 * 1.44, 0.01) && near(now.rate[1], 1.65 * 1.15 * 1.97, 0.01), 'attack rate: the sword, the 115% attack speed of the skill and the increases', now.rate);
  // The character panel at level 90 gives 12% chance to evade. The gear and the passives of that day give 1,514 Evasion.
  const M = require('../src/damageModel'), acc = M.at('accuracy', 90); ok(near(100 * M.evadeChance(1514, acc), 12, 1), 'chance to evade: within 1 point of the 12% of the panel', 100 * M.evadeChance(1514, acc));
  const ring = real.ring[0], more = (l) => { const r = S.score(C, 'ring', eng.parseItem(ring.raw + '\n' + l), 0); return [r.damageRange[0], r.damageRange[1]]; };
  const YES = ['20% increased Attack Damage', '20% increased Critical Hit Chance for Attacks', '20% increased Melee Damage', '20% increased Damage with Swords', '20% increased Area Damage', '20% increased Lightning Damage', '+1 to Level of all Projectile Skills', 'Attack Skills deal 20% increased Damage while holding a Shield'];
  const NO = ['20% increased Spell Damage', '20% increased Projectile Damage', '20% increased Damage with Bows', '20% increased Chaos Damage', '+1 to Level of all Cold Skills'];
  const got = YES.map((l) => [l, ...more(l)]), none = NO.map((l) => [l, ...more(l)]);
  ok(got.every((x) => x[1] > 0.1 && x[2] > 0.1), 'lines that raise the damage of the skill', got); ok(none.every((x) => x[1] === 0 && x[2] === 0), 'lines that do not', none);
}

// ---- the share of the hits that can be blocked ----
{
  const share = require('../data/tree-weights.json').assume.find((a) => a.id === 'blockable').value, F0 = L.figures(C, real), F1 = Object.assign({}, F0, { gear: Object.assign({}, F0.gear, { block: F0.gear.block + 5 }) });
  const b0 = S.blockOf(C, F0), b1 = S.blockOf(C, F1), more = S.survivalOf(C, F1).pool / S.survivalOf(C, F0).pool;
  ok(share === 0.8 && b1 > b0 + 2 && near(more, (1 - share * b0 / 100) / (1 - share * b1 / 100), 0.0001), 'survival: block counts for the hits that can be blocked, 80% of them', [b0, b1, more]);
}

// ---- conditions ----
const two = { weaponClass: 'Two Hand Swords', block: 36 };
const cond = (t, v) => S.condShare(t, v || 10, two).join();
ok(cond('with Two Handed Weapons') === '1,1' && cond('with Two Handed Melee Weapons') === '1,1' && cond('with Swords') === '1,1' && cond('with One Handed Melee Weapons') === '0,0' && cond('with Bows') === '0,0' && cond('with Maces') === '0,0', 'weapon conditions: met or not');
ok(cond("if you've killed Recently") === '0,1' && cond('while moving') === '0,1' && cond('with Swords per Enemy killed Recently, up to a maximum of 20%', 2) === '0,10' && cond('per 1% Chance to Block') === '36,36' && cond('for Companions') === '0,0', 'other conditions: a range, a maximum, block, someone else');

ok(cond('while Shapeshifted') === '0,0' && cond('for Fragment Skills') === '0,0' && S.condShare('while Shapeshifted', 10, { weaponClass: 'Talismans', block: 0 }).join() === '0,1', 'a shapeshift line counts with a talisman only');

// ---- the real purchases, in the order of the review ----
let eq = {
  weapon: item('HORROR_BEAK'), offhand: item('CHERNOBOG'), helmet: item('VERTEX'), body: item('SOL_VEIL_OLD'), gloves: item('RUNE_GRIP'), boots: item('SPARK_OLD'), belt: item('SOUL_SNARE'),
  amulet: item('STORM_BEADS'), ring: [item('WRATH_NAIL'), item('SOUL_KNUCKLE_OLD')]
};
const table = [];
function step(name, slot, it, idx) {
  const c = F.modelFor(eq), r = S.score(c, slot, it, idx);
  table.push([name, r]);
  eq = L.withPiece(eq, slot, it, idx);
  return r;
}
const r1 = step('Wrath Nail to Honour Loop', 'ring', item('HONOUR_LOOP'), 0);
const r2 = step('Horror Beak to Phoenix Sever', 'weapon', item('PHOENIX_BOUGHT'));
const r3 = step('Rune Grip to Soul Caress', 'gloves', item('SOUL_CARESS'));
const r4 = step('Storm Beads to Rage Beads', 'amulet', item('RAGE_BEADS'));
const r5 = step('Pandemonium Spark to Vortex Track', 'boots', item('VORTEX_TRACK'));
const from = (name, slot, it) => { const r = S.score(C, slot, it); table.push([name, r]); return r; };
const HELMETS = ['PLAGUE_DOME', 'PANDEMONIUM_DOME', 'SMILING_KNIGHT', 'GLYPH_STAR', 'BLOOD_PRICE'];
const helmets = HELMETS.map((k) => from('The Vertex to ' + item(k).name, 'helmet', item(k)));
const slowText = F.ITEMS.PHOENIX.replace(/Attacks per Second: [\d.]+/, 'Attacks per Second: 1.50').replace(/Physical Damage: (\d+)-(\d+)/, (m, a, b) => 'Physical Damage: ' + Math.round(a * 1.3) + '-' + Math.round(b * 1.3));
const slow = from('Weapon at 1.50 attacks per second, +30% physical', 'weapon', eng.parseItem(slowText));

ok(near(r1.damage, 2.6, 0.3) && near(r1.survival, 4.3, 1) && r1.verdict === 'upgrade' && !r1.breaks.length, 'Honour Loop: an upgrade', r1);
ok(near(r2.damage, 30.7, 0.5) && r2.survival > -2 && r2.survival < 0 && r2.verdict === 'upgrade' && r2.ledger.aps.join() === '1.56,1.65,1.65', 'Phoenix Sever: an upgrade, the small loss of Life from Strength is under a tenth of the gain', r2);
// Gloves: 23% attack speed on a pool of 121% to 174%. The flat damage of both pairs is level.
ok(near(r3.damage, 16.1, 0.5) && near(r3.damageRange[0], 13.2, 0.5) && near(r3.damageRange[1], 19, 0.5), 'Soul Caress: 13% to 19% more damage. The prototype gave 21.8% with 6% attack speed in the pool', r3);
ok(near(S.score(C, 'gloves', eng.parseItem(F.ITEMS.SOUL_CARESS.replace(/\d+(\([^)]*\))?% increased Attack Speed/g, '0% increased Attack Speed'))).damage, -100 * (1 - (1 / (1 + 23 / 121) + 1 / (1 + 23 / 174)) / 2), 0.4), 'attack speed counts against the pool of the tree, the support gem and the banner');
ok(r3.breaks.some((t) => /^Fire resistance falls/.test(t)) && r3.verdict === 'side' && r3.trade && r3.fixes.join() === 'A +18% Fire Resistance rune in place of one of the 2 runes "36% increased Armour, Evasion and Energy Shield" on Sol Veil. That piece goes from armour 1224 to 1062', 'Soul Caress: fire resistance breaks, a rune repairs it and costs armour', r3);
ok(near(r4.damage, 10.5, 0.5) && r4.breaks.some((t) => /^Lightning resistance falls/.test(t)) && r4.verdict === 'side', 'Rage Beads: 2 skill levels, lightning resistance breaks', r4);
ok(r5.damage === 0 && r5.survival > 3 && r5.verdict === 'upgrade', 'Vortex Track: no damage change, more survival', r5);
ok(slow.damage > 5 && slow.verdict === 'side' && slow.breaks.join() === 'Attack rate 1.50 is under the minimum of 1.65', 'a slower weapon with more damage is no upgrade', slow);
ok(helmets.every((r) => r.verdict !== 'upgrade' && r.hard && /^Without The Vertex/.test(r.breaks[0])), 'no helmet of the log is an upgrade over The Vertex, and the reason is first', helmets.map((r) => r.verdict));
ok(/^Damage \+16\.\d% \(estimate, \+13% to \+19%\)$/.test(r3.text.damage) && /^Survival -\d+\.\d% \(estimate\)$/.test(r3.text.survival), 'card text: both figures are marked as estimates', r3.text);

// ---- single rules ----
const self = S.score(C, 'body', real.body);
ok(self.damage === 0 && self.survival === 0 && self.verdict === 'side' && !self.breaks.length, 'the worn piece against itself: 0 and level', self);
const cold = S.score(C, 'weapon', eng.parseItem(F.ITEMS.PHOENIX.replace(/Cold Damage: 110-173/, 'Cold Damage: 220-346')));
ok(cold.damage > 15, 'cold damage on a weapon counts in full', cold);
// A weapon with two or three elements prints them in one property.
const sword = (line) => eng.parseItem(F.ITEMS.PHOENIX.replace('Cold Damage: 110-173 (cold)', line));
const both = S.score(C, 'weapon', sword('Elemental Damage: 110-173 (cold), 4-236 (lightning)')), split = S.score(C, 'weapon', sword('Cold Damage: 110-173 (cold)\nLightning Damage: 4-236 (lightning)'));
ok(both.damage > 15 && both.damage === split.damage && both.verdict === 'upgrade', 'the same sword with lightning damage added is an upgrade', both);
eq2(S.printed(sword('Elemental Damage: 79-123 (fire), 69-104 (cold), 1-55 (lightning)')), { phys: 437, fire: 101, cold: 86.5, lightning: 28, chaos: 0 }, 'three elements in one property');
eq2(S.printed(sword('Elemental Damage: 110-173 (augmented) (cold), 4-236 (lightning)')), { phys: 437, fire: 0, cold: 141.5, lightning: 120, chaos: 0 }, 'elements with a second mark');
eq2(S.printed(eng.parseItem('Item Class: Bows\nRarity: Rare\nA B\nHeavy Bow\n--------\nElemental Damage: 10-20 (augmented), 1-39 (augmented)\nAttacks per Second: 1.20\n--------\nItem Level: 80\n--------\nAdds 10 to 20 Cold Damage\nAdds 1 to 39 Lightning Damage')), { phys: 0, fire: 0, cold: 15, lightning: 20, chaos: 0 }, 'elements with no name go by the lines of the weapon');
// quality: 20% for both pieces
const q0 = eng.parseItem(F.ITEMS.PHOENIX.replace('Quality: +20% (augmented)\n', '').replace('Physical Damage: 310-564', 'Physical Damage: 284-517')), q20 = eng.parseItem(F.ITEMS.PHOENIX.replace('Physical Damage: 310-564', 'Physical Damage: 341-620'));
ok(q0.quality === 0 && S.score(C, 'weapon', q0).damage > 5 && near(S.score(C, 'weapon', q0).damage, S.score(C, 'weapon', q20).damage, 0.2), 'a sword with no quality counts at 20%', [S.score(C, 'weapon', q0).damage, S.score(C, 'weapon', q20).damage]);
ok(S.score(C, 'weapon', eng.parseItem(q0.raw + '\n--------\nCorrupted')).damage < -5, 'a corrupted sword counts as it is');
const plainBoots = eng.parseItem(real.boots.raw.replace(/Quality: \+20% \(augmented\)\n/, '').replace(/Armour: (\d+)/, (m, n) => 'Armour: ' + Math.round(n / 1.2)).replace(/Evasion Rating: (\d+)/, (m, n) => 'Evasion Rating: ' + Math.round(n / 1.2)));
ok(near(S.score(C, 'boots', plainBoots).survival, 0, 0.1) && real.boots.quality === 20 && plainBoots.quality === 0, 'boots with no quality count at 20%', S.score(C, 'boots', plainBoots));
ok(S.figuresNow(F.modelFor(Object.assign({}, real, { boots: plainBoots }))).armour < now.armour, 'the figures of the current set use the armour as printed');
// monster tables, level 1 to 100
eq2([1, 20, 40, 60, 80, 93, 100, 120].map(S.hitAt), [9.16, 37.29, 90.02, 181.12, 333.78, 482.38, 584.05, 584.05], 'hit size by level');
const bodyOf = (a) => eng.parseItem('Item Class: Body Armours\nRarity: Rare\nX Y\nRusted Cuirass\n--------\nQuality: +20% (augmented)\nArmour: ' + a + '\n--------\nItem Level: 20\n--------\n+40 to maximum Life');
ok(S.figuresNow(L.model({ equipped: { body: bodyOf(80) }, level: 20, res: { fire: 0, cold: 0, lightning: 0, chaos: 0 } })).reduction === Math.round(100 * 80 / (80 + 372.9)), 'level 20: 80 armour reduce a hit of 37 by 18%');
// armour against one element
const errant = (line) => S.score(C, 'boots', eng.parseItem(real.boots.raw + '\n' + line)).survival;
ok(errant('{ Unique Modifier }\n+25% of Armour also applies to Fire Damage') > 0.3 && near(3 * errant('{ Unique Modifier }\n+25% of Armour also applies to Cold Damage'), errant('{ Unique Modifier }\n+25% of Armour also applies to Elemental Damage'), 0.6), 'armour that applies to one element counts for that element', errant('{ Unique Modifier }\n+25% of Armour also applies to Fire Damage'));
const lv = S.score(C, 'weapon', eng.parseItem(F.ITEMS.PHOENIX.replace(/\+3(\([^)]*\))? to Level of all Attack Skills/, '+3 to Dexterity')));
ok(near(lv.damage, (272 / 315 - 1) * 100, 0.2), 'three skill levels: the table of Charged Slash, level 29 to 26', lv);
ok(near(S.levelWorth(C, 3), 315 / 272, 0.001), 'what a weapon needs in place of three skill levels');
const noShield = S.score(C, 'offhand', null);
ok(noShield.survival < -40 && noShield.hard && noShield.damage < 0, 'no shield: block, armour and the fire damage of Chernobog\'s Pillar are gone', noShield);
const life = S.score(C, 'belt', eng.parseItem(F.ITEMS.SOUL_SNARE.replace('+158(', '+58(').replace('+158 ', '+58 ')));
ok(near(life.survival, -100 * 100 / (2466 + 200), 0.6), '100 Life less: about 4% less survival', life);
const spell = S.score(F.modelFor(real, { style: 'spell' }), 'weapon', eng.parseItem(slowText));
ok(spell.damage === null && spell.damageRange === null && spell.survival != null, 'a spell build: no damage figure', spell);
const blank = S.score(L.model({ equipped: {}, level: 20 }), 'helmet', item('PLAGUE_DOME'));
ok(blank.damage === null && blank.survival === null, 'nothing worn: no figure', blank);

// ---- through gearPlan ----
const tree = F.treeOf(null), sheet = L.readPanel(Object.assign({ level: 93 }, F.PANEL), real, tree);
const needs = gp.needsOf({
  sheet, equipped: real, tree: F.treeOf(sheet.nodes), quest: { fire: 15, cold: 15, lightning: 15, chaos: 0 }, extra: {}, penalty: -60, build: F.BUILD, phase: F.BUILD.phases[0], level: 93,
  rewards: F.REWARDS, reserved: 162, charms: 3, apsMin: 1.65, needFrom: 'guide'
});
ok(needs.resFrom === 'panel' && needs.attrs.need.dex === 86 && needs.needWhy.dex === 'Charged Slash level 20, assumed' && needs.ledger.life === 2466, 'needsOf: the need of the main skill, the panel Life', [needs.attrs, needs.needWhy]);
const player = { level: 93, equipped: real, needs };
const jv = eng.evaluate(item('PLAGUE_DOME'), F.BUILD, player);
ok(jv.verdict !== 'upgrade' && /^Without The Vertex/.test(jv.breaks[0]) && jv.notes.indexOf(jv.breaks[0]) <= 1 && jv.damage < 0 && jv.survival > 0, 'card: The Vertex stays, the reason is at the top', jv.notes);
const jp = eng.evaluate(item('PHOENIX'), F.BUILD, Object.assign({}, player, { equipped: Object.assign({}, real, { weapon: item('HORROR_BEAK') }), needs: gp.needsOf({ sheet: null, equipped: Object.assign({}, real, { weapon: item('HORROR_BEAK') }), tree: F.treeOf(sheet.nodes), quest: {}, penalty: 45 - 60 - 30, build: F.BUILD, phase: F.BUILD.phases[0], level: 93, rewards: F.REWARDS, reserved: 162, charms: 3 }) }));
ok(jp.verdict === 'upgrade' && jp.pctEq > 15 && jp.by === 'figures' && jp.against === 'Horror Beak' && jp.notes.some((t) => /^Damage \+\d/.test(t)), 'card: Phoenix Sever is an upgrade over Horror Beak', jp);
ok(eng.evaluate(q0, F.BUILD, player).notes.includes('Counted at 20% quality. The item has 0%') && !eng.evaluate(q20, F.BUILD, player).notes.some((t) => /quality/.test(t)), 'card: a piece with no quality says how it was counted', eng.evaluate(q0, F.BUILD, player).notes);
const ring = eng.evaluate(item('WRATH_NAIL'), F.BUILD, player);
ok(ring.verdict !== 'upgrade' && ring.notes.some((t) => /^In place of (Honour Loop|Soul Knuckle)$/.test(t)), 'card: a ring names the ring it replaces', ring.notes);
const own = eng.evaluate(real.ring[1], F.BUILD, player);
ok(own.against === 'Soul Knuckle' && own.pctEq === 0 && own.verdict === 'side', 'card: a copy of a worn ring is compared with itself', own);
const rows = gp.check(F.BUILD, 0, real, needs), row = (s) => rows.find((r) => r.slot === s);
ok(/removes the attribute requirements/.test(row('helmet').dep) && row('amulet').holds.some((t) => /^Fire resistance falls to 47%/.test(t)) && !row('weapon').problems.length && row('belt').holds.some((t) => /^Charm slots/.test(t)), 'rows: what each piece holds, and the dependency', rows.map((r) => [r.slot, r.holds]));
const old = Object.assign({}, real, { weapon: item('HORROR_BEAK') });
const n2 = Object.assign({}, needs, { ledger: Object.assign({}, needs.ledger, { equipped: old, reserved: 175 }) });
const plan = gp.plan(gp.check(F.BUILD, 0, old, n2), n2);
ok(plan.short.includes('Attack rate 1.56 is under the minimum of 1.65') && plan.short.includes('Spirit 169 of 175 reserved') && /Attack rate 1\.56/.test(plan.order.find((o) => o.slot === 'weapon').why), 'plan: the attack rate minimum and Spirit are slot problems', plan.short);
const se = gp.search({ league: 'L', build: F.BUILD, phase: F.BUILD.phases[0], slot: 'weapon', level: 93, worn: real.weapon, needs });
ok(se.body.query.filters.equipment_filters.filters.aps.min === 1.65 && /without the \+3 skill levels needs damage per second \d+\+ \(estimate\)/.test(se.text), 'weapon search: the minimum, and what a weapon with no skill levels needs', se.text);
ok(se.body.query.stats[0].filters.some((f) => f.id === gp.STAT_ID.dex && f.value.min === 6) && /dexterity 6\+/.test(se.text), 'weapon search: the Dexterity the worn weapon gives and Charged Slash needs', se.text);
ok(row('weapon').holds.join() === 'Dexterity falls to 80, 6 under the need of Charged Slash level 20, assumed (86)', 'weapon row: what the weapon holds', row('weapon').holds);
const find = (slot, worn) => gp.search({ league: 'L', build: F.BUILD, phase: F.BUILD.phases[0], slot, level: 93, worn, needs });
const sb = find('body', real.body), sr = find('ring', real.ring[1]), sl = find('belt', real.belt);
ok(sb.warn === 'Lightning resistance: 52% needed from this piece, the search asks for 45%. The other 7% has to come from a rune or another piece' && sb.text.endsWith(sb.warn), 'body search: the part of the need past 45% is told', sb);
ok(/^Cold resistance: 63% needed/.test(sr.warn) && sr.body.query.stats[0].filters.some((f) => f.id === gp.STAT_ID.res_cold && f.value.min === 45), 'ring search: the same', sr.warn);
ok(sl.body.query.stats[0].filters.some((f) => f.id === gp.STAT_ID.charm_slots && f.value.min === 2) && /charm slots 2\+/.test(sl.text) && sl.warn === null, 'belt search: the 2 charm slots three charms need', sl.text);
const two2 = gp.search({ league: 'L', build: F.BUILD, phase: F.BUILD.phases[0], slot: 'belt', level: 93, worn: real.belt, needs: Object.assign({}, needs, { ledger: Object.assign({}, needs.ledger, { charms: 2 }) }) });
ok(two2.body.query.stats[0].filters.some((f) => f.id === gp.STAT_ID.charm_slots && f.value.min === 1), 'belt search: two charms need one slot of the belt', two2.text);
const sh = gp.search({ league: 'L', build: F.BUILD, phase: F.BUILD.phases[0], slot: 'helmet', level: 93, worn: real.helmet, needs });
ok(/removes the attribute requirements/.test(sh.warn) && sh.body.query.stats[0].filters.some((f) => f.id === gp.STAT_ID.spirit && f.value.min >= 13), 'helmet search: a warning, and the Spirit that is reserved', sh.text);
const sum = gp.summaryOf(needs);
ok(sum.reduction === 49 && sum.spirit.free === 7 && sum.nodes.str === 23 && sum.deps.length === 1 && sum.attrs.dex.why === 'Charged Slash level 20, assumed' && gp.summaryOf({}) === null, 'summary for the page', sum);

// The Life of the note is the Life of the character: a weapon with 33 Strength and no Life line changes it, times 1.05 of the rewards.
const beak = eng.evaluate(item('HORROR_BEAK'), F.BUILD, { level: 93, equipped: F.wornSet(), needs: { ledger: F.modelFor(F.wornSet()), res: null } }), lifeOf = beak.change.life;
ok(lifeOf[1] - lifeOf[0] === 35 && beak.notes.includes('Life +35') && !/to maximum Life/.test(F.ITEMS.HORROR_BEAK), 'Life note: the change of the character, from Strength too', [lifeOf, beak.notes]);

{ // a bow, projectiles and Chaos Inoculation. The items are made up
  const it = (cls, name, base, props, mods) => eng.parseItem(['Item Class: ' + cls, 'Rarity: Rare', name, base, '--------'].concat(props, props.length ? ['--------'] : [], ['Item Level: 80', '--------'], mods).join('\n'));
  const bow = it('Bows', 'Test Bow', 'Warden Bow', ['Physical Damage: 50-100', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.20'], ['+10 to maximum Mana']), quiver = (l) => it('Quivers', 'Test Quiver', 'Broadhead Quiver', [], [l]);
  const model = (style, l, keys) => L.model({ equipped: { weapon: bow, quiver: quiver(l), body: it('Body Armours', 'Test Robe', 'Silk Robe', ['Energy Shield: 300', 'Evasion Rating: 200'], ['+10 to maximum Mana']) }, tree: { count: 0, nodes: [], stats: {}, cond: [], attrs: { str: 0, dex: 0, int: 0 }, fixed: { str: 20, dex: 40, int: 60 }, res: {}, flex: 0, maxRes: {}, keystones: keys || [], notables: [] }, level: 90, style, main: 'Lightning Arrow', build: { style, weaponClasses: { Bows: 'weapon' } }, quest: {}, res: { fire: 0, cold: 0, lightning: 0, chaos: 0 }, attrs: { str: 20, dex: 40, int: 60 } });
  const gain = (style, l) => { const C = model(style, '+10 to maximum Mana'); return S.score(C, 'quiver', quiver(l), 0).damage; };
  const G = ['50% increased Damage with Bow Skills', '50% increased Projectile Damage', '+2 to Level of all Projectile Skills'].map((l) => gain('ranged', l));
  ok(G.every((v) => v > 0) && gain('melee', '50% increased Projectile Damage') === 0, 'bow: bow damage, projectile damage and projectile levels raise the damage figure', G);
  const plain = model('ranged', '+10 to maximum Mana'), ci = model('ranged', '+10 to maximum Mana', ['Chaos Inoculation']), chaos = (C) => S.score(C, 'quiver', quiver('+40% to Chaos Resistance'), 0).survival, now = S.figuresNow(ci);
  ok(L.figures(ci, ci.equipped).life === 1 && chaos(plain) > 0 && !chaos(ci) && now.es >= 300 && now.evasion >= 200, 'Chaos Inoculation: Life is 1, chaos resistance changes nothing, Energy Shield and Evasion have a figure', [L.figures(ci, ci.equipped).life, chaos(plain), chaos(ci), now]);
}

if (process.argv.includes('--table')) for (const [n, r] of table) console.log([n, pct(r.damage) + (r.damageRange && r.damageRange[0] !== r.damageRange[1] ? ' (' + r.damageRange.map(pct).join(' to ') + ')' : ''), pct(r.survival), r.verdict + (r.trade ? ', trade-off' : ''), r.breaks.concat(r.fixes.map((t) => 'Repair: ' + t)).join('; ') || '-'].join(' | '));
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
