'use strict';
// Offline test for src/itemValue.js. No trade site request. Run: node scripts/test-item-value.js
const iv = require('../src/itemValue');
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); };
const near = (a, b, tol) => Math.abs(a / b - 1) <= (tol || 0.01);
const L = (text, tpl, value) => ({ text, tpl, value, tier: 0 });
const life = (v) => L('+' + v + ' to maximum Life', '# to maximum life', v);
const spirit = (v) => L('+' + v + ' to Spirit', '# to spirit', v);
const melee = (v) => L('+' + v + ' to Level of all Melee Skills', '# to level of all melee skills', v);
const cold = (v) => L('+' + v + '% to Cold Resistance', '#% to cold resistance', v);
const spell = (v) => L(v + '% increased Spell Damage', '#% increased spell damage', v);
const base = [melee(3), spirit(33), cold(40)];
const asks = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190];
const same = (extra) => asks.map((ex, i) => ({ ex, hours: 2, lines: base.concat(extra ? extra(i) : []), seller: 's' + i }));
const amulet = (lines, more) => Object.assign({ cls: 'Amulets', group: 'jewellery', lines }, more || {});

// 1. Equal listings: the level is the 4th cheapest. The cap from the second cheapest does not reach under the group price.
let v = iv.appraise(amulet(base.concat([life(1)])), same(), { floor: 130 });
check('equal listings: level is the 4th cheapest', near(v.level, 130), 'level ' + v.level.toFixed(1));
check('equal listings: price is the group price', near(v.price, 130) && !v.lines.some((l) => /^Cap:/.test(l)), 'price ' + v.price.toFixed(1));

// 2. A junk line lowers the level by BETA x JUNK.
v = iv.appraise(amulet(base.concat([spell(31)])), same(), { floor: 130 });
check('junk line on an amulet: level drops by exp(BETA x JUNK_JEWELLERY)', near(v.level, 130 * Math.exp(iv.BETA * iv.JUNK_JEWELLERY)) && iv.JUNK_JEWELLERY > iv.JUNK, 'level ' + v.level.toFixed(1));
check('junk line is named', v.lines.some((l) => /^No use: Spell Damage/.test(l)));

// 3. A stronger item is raised, at most to twice the group price, and marked "or more".
v = iv.appraise(amulet([melee(3), spirit(50), cold(40), life(159)]), same(), { floor: 130 });
check('stronger item: raised, 2x at most', v.price > 130 && v.price <= 260.01 && v.more, 'price ' + v.price.toFixed(1) + ', more ' + v.more);

// 4. The copied item's own listing is left out.
const withOwn = same().concat([{ ex: 50, hours: 1, lines: base.concat([life(77)]), seller: 'me' }]);
v = iv.appraise(amulet(base.concat([life(77)])), withOwn, { floor: 130 });
check('own listing left out', v.ownAt === 50 && v.sellers === 10, 'ownAt ' + v.ownAt + ', sellers ' + v.sellers);

// 5. One listing per seller.
v = iv.appraise(amulet(base.concat([life(60)])), same().map((l, i) => Object.assign(l, { seller: i < 6 ? 'one' : 's' + i })), { floor: 130 });
check('one listing per seller', v.sellers === 5, 'sellers ' + v.sellers);

// 6. A listing as good or better that has stood a day caps the price.
const stale = same((i) => (i >= 3 ? [life(150)] : []));
stale.forEach((l, i) => { l.lines = i < 3 ? [melee(3), spirit(31)] : l.lines; l.hours = i === 3 ? 30 : 2; });
v = iv.appraise(amulet(base.concat([life(140)])), stale, { floor: 100 });
check('stale cap', v.lines.some((l) => /^Cap: A listing as good or better has stood unsold/.test(l)) && near(v.price, 130 * 0.95), 'price ' + v.price.toFixed(1));
// 6b. The same cap under the group price. A wider group with fewer than 7 of 10 sellers stronger: the figure stays
// at the group price. Listings with every searched modifier (exact): the figure is the cap.
const mixed = same((i) => (i >= 3 && i <= 6 ? [life(150)] : i > 6 ? [life(100)] : []));
mixed.forEach((l, i) => { l.lines = i < 3 ? [melee(3), spirit(31)] : l.lines; l.hours = i === 3 ? 30 : 2; });
v = iv.appraise(amulet(base.concat([life(140)])), mixed, { floor: 130 });
check('wider group: cap does not reach under the group price', near(v.price, 130) && v.bounded !== 'stronger', 'price ' + v.price.toFixed(1) + ' stronger ' + v.stronger);
check('wider group: the cap that is not used is named', v.lines.some((l) => /^Floor: .* A listing as good or better has stood unsold for over a day at 130 Ex\./.test(l)), v.lines.filter((l) => /^Floor/.test(l)).join(''));
// 6b2. A wider group with 7 of 10 sellers stronger: the group price is no lower bound, the cap is the figure.
v = iv.appraise(amulet(base.concat([life(140)])), stale, { floor: 130 });
check('wider group, most sellers stronger: the figure goes under the group price', v.stronger === 7 && near(v.price, 130 * 0.95) && v.bounded === 'stronger' && v.lines.some((l) => /^Sellers: 7 of the 10 sellers read are stronger/.test(l)) && !v.lines.some((l) => /^Floor:/.test(l)), 'price ' + v.price.toFixed(1) + ' stronger ' + v.stronger + ' ' + v.bounded);
// 6b3. Read 2026-12-27: ten sellers of a wider group, all stronger, from 40 Divine. The group price was 54.
const beads = [40, 54, 55, 60, 80, 80, 100, 140, 190, 250].map((ex, i) => ({ ex, hours: 2, lines: [melee(3), spirit(40), life(150), cold(30)], seller: 'b' + i }));
v = iv.appraise(amulet([melee(3), life(109), cold(32)]), beads, { floor: 54 });
check('wider group, every seller stronger: the adjusted level is the figure', v.stronger === 10 && v.price < 54 * 0.95 && v.price > 54 * 0.5 && v.bounded === 'stronger', 'price ' + v.price.toFixed(1));
check('adjusted asks are returned, the range starts at the second', v.asks.length === 10 && near(v.range[0], v.asks[1]) && v.asks[0] <= v.asks[1], v.asks.map((a) => a.toFixed(1)).join(' '));
v = iv.appraise(amulet(base.concat([life(140)])), stale, { floor: 150, exact: true });
check('exact group: cap under the group price is the figure', near(v.price, 130 * 0.95) && v.lines.some((l) => /^Cap: /.test(l)), 'price ' + v.price.toFixed(1));
// 6c. A wider group: the cheapest listing with every searched modifier is the upper limit.
v = iv.appraise(amulet([melee(3), spirit(50), cold(40), life(159)]), same(), { floor: 130, ceil: 150 });
check('upper limit from an exact listing', near(v.price, 150) && v.bounded === 'ceil', 'price ' + v.price.toFixed(1));

// 6d. The compared listings, for the day price (src/sellPrice.js): any number of them, one per seller, cheapest first.
v = iv.appraise(amulet(base.concat([life(140)])), stale, { floor: 130 });
check('appraise returns the compared listings', v.rows.length === 10 && v.rows.every((q) => q.adj > 0 && Number.isFinite(q.d) && q.hours != null && q.seller) && near(v.rows.map((q) => q.adj).sort((p, q) => p - q)[1], v.asks[1]));
let c0 = iv.compareRows(amulet(base.concat([life(140)])), same().slice(0, 2).map((l, i) => Object.assign(l, { id: 'id' + i, amount: 9, currency: 'chaos' })));
check('compared listings: two are enough, id and ask are passed through', c0.rows.length === 2 && c0.rows[0].id === 'id0' && c0.rows[0].amount === 9 && c0.rows[0].currency === 'chaos' && c0.rows[0].d < 0 && c0.rows[0].adj > c0.rows[0].ex);
c0 = iv.compareRows(amulet(base), same((i) => [life(150)]));
check('compared listings: the difference agrees with gap()', near(c0.rows[0].d, iv.gap(amulet(base), { lines: base.concat([life(150)]) })), c0.rows[0].d.toFixed(3));
check('compared listings: an item with no lines and no DPS has none', iv.compareRows(amulet([]), same()) === null);
const shoes = (def, more) => Object.assign({ cls: 'Boots', group: 'armour', sockets: 1, lines: [life(110)], def }, more);
check('gap(): the defence total counts for the same defence types only', iv.gap(shoes({ ar: 0, ev: 244, es: 0 }), shoes({ ar: 336, ev: 0, es: 0 })) === 0 && iv.gap(shoes({ ar: 0, ev: 244, es: 0 }), shoes({ ar: 0, ev: 122, es: 0 })) < 0);

// 7. Weapons: 5% less DPS than every listing lowers the level by 0.95 ^ DPS_K. The ask of a stronger listing falls by DOWN at most,
// the ask of a weaker one rises by NEAR at most.
const sword = (dps) => ({ cls: 'Two Hand Swords', group: 'weapon', lines: [L('+30 to Strength', '# to strength', 30)], dps, sockets: 2 });
const swords = asks.map((ex, i) => ({ ex, hours: 2, lines: [L('+30 to Strength', '# to strength', 30)], dps: 800, sockets: 2, seller: 's' + i }));
v = iv.appraise(sword(760), swords, { floor: 130 });
check('weapon DPS', near(v.level, 130 * Math.pow(0.95, iv.DPS_K)), 'level ' + v.level.toFixed(1));
const adj = (item, list) => iv.compareRows(item, list).rows[0].adj / 100;
check('stronger listings: the ask falls by a factor of 1.35 at most', near(adj(sword(500), swords), 1 / 1.35), adj(sword(500), swords).toFixed(3));
check('weaker listings: the ask rises by a factor of 2 at most', near(adj(sword(1200), swords), 2), adj(sword(1200), swords).toFixed(3));
v = iv.appraise(Object.assign(sword(800), { lines: [L('+30 to Strength', '# to strength', 30), melee(5), spell(31)] }), swords.map((l) => Object.assign({}, l, { lines: l.lines.concat([melee(5)]) })), { floor: 130 });
check('junk line on a weapon: JUNK', near(v.level, 130 * Math.exp(iv.BETA * iv.JUNK)), 'level ' + v.level.toFixed(1));

// 7b. Bows and crossbows from 290 physical DPS: a steeper step.
const bow = (dps, pdps) => ({ cls: 'Bows', group: 'weapon', lines: [L('+30 to Dexterity', '# to dexterity', 30)], dps, pdps, sockets: 2 });
const bows = asks.map((ex, i) => ({ ex, hours: 2, lines: [L('+30 to Dexterity', '# to dexterity', 30)], dps: 400, sockets: 2, seller: 's' + i }));
check('bow of 390 physical DPS: price moves with DPS ^ 8', near(adj(bow(390, 390), bows), Math.pow(390 / 400, 8)), adj(bow(390, 390), bows).toFixed(3));
check('bow of 390 DPS, 200 of it physical: DPS ^ 4', near(adj(bow(390, 200), bows), Math.pow(390 / 400, 4)), adj(bow(390, 200), bows).toFixed(3));

// 7c. Armour: the total defence replaces the points of the defence lines when every listing has one.
const helmet = (es, pct) => ({ cls: 'Helmets', group: 'armour', lines: [cold(40), L(pct + '% increased Energy Shield', '#% increased energy shield', pct)], def: { es }, sockets: 1 });
const helmets = (es, pct) => asks.map((ex, i) => ({ ex, hours: 2, lines: helmet(es, pct).lines, def: { es }, sockets: 1, seller: 's' + i }));
check('armour: the price moves with the total defence', near(adj(helmet(300, 60), helmets(330, 60)), 300 / 330) && near(adj(helmet(330, 60), helmets(300, 60)), 330 / 300), adj(helmet(300, 60), helmets(330, 60)).toFixed(3));
check('armour: equal totals from unequal lines are equal', near(adj(helmet(300, 60), helmets(300, 100)), 1) && iv.compareRows(helmet(300, 60), helmets(300, 100)).byDef === true);
check('armour: one listing without a total: the lines are compared', iv.compareRows(helmet(300, 60), helmets(300, 100).map((l, i) => (i ? l : Object.assign({}, l, { def: null })))).byDef === false);

// 7d. A rarity or Spirit implicit on a ring or amulet.
const gold = asks.map((ex, i) => ({ ex, hours: 2, lines: base, premium: i > 0, seller: 's' + i }));
check('an amulet with a base implicit of value: the ask of another base rises by PREMIUM', near(adj(amulet(base, { premium: true }), gold), 1.25) && near(iv.compareRows(amulet(base, { premium: true }), gold).rows[1].adj, 110));
check('a ring: the base implicit makes no step', near(iv.compareRows(Object.assign(amulet(base, { premium: false }), { cls: 'Rings' }), gold).rows.find((x) => x.ex === 110).adj, 110));
check('body armour: the defence lines are compared, the total is not', iv.compareRows(Object.assign(helmet(300, 60), { cls: 'Body Armours' }), helmets(300, 100)).byDef === false);
check('the reverse: the ask of a Gold Amulet falls for another base', near(iv.compareRows(amulet(base, { premium: false }), gold).rows.find((x) => x.ex === 110).adj, 110 / 1.25));

// 8. One rune socket fewer lowers the level by exp(-SOCKET).
v = iv.appraise(Object.assign(sword(800), { sockets: 1 }), swords, { floor: 130 });
check('rune socket', near(v.level, 130 * Math.exp(-iv.SOCKET)), 'level ' + v.level.toFixed(1));

// 9. Fewer than five sellers: no comparison.
check('fewer than five sellers', iv.appraise(amulet(base), same().slice(0, 4), { floor: 130 }) === null);

// 10. Rolls are scored against the best roll of the item class.
const r = iv.rate([spirit(50), spirit(25)], 'Amulets', 'jewellery');
// Two lines with the same text are one line with the sum, as on a listing. The sum counts up to 1.3 times the best roll per family.
check('roll against best roll', near(r.x.spirit, 1.3 * 1.3), 'spirit ' + r.x.spirit.toFixed(3) + ', best roll ' + iv.topRoll('Amulets', '# to spirit'));
const two = iv.rate([{ tpl: '#% increased rarity of items found', text: '16% increased Rarity of Items found', value: 16, tier: 1 }, { tpl: '#% increased rarity of items found', text: '16% increased Rarity of Items found', value: 16, tier: 1 }], 'Rings', 'jewellery');
const one = iv.rate([{ tpl: '#% increased rarity of items found', text: '32% increased Rarity of Items found', value: 32, tier: 1 }], 'Rings', 'jewellery');
check('prefix and suffix rarity rate the same as one merged line', near(two.x.rarity, one.x.rarity) && one.x.rarity > 2, 'two ' + two.x.rarity.toFixed(2) + ', one ' + one.x.rarity.toFixed(2));

// 10b. The tier of a life total and the number of tiers of a line.
check('life tier of a total', iv.lifeTier('Rings', 500) === 1 && iv.lifeTier('Rings', 1) === 0 && iv.lifeTier('Rings', 30) > iv.lifeTier('Rings', 100), [500, 100, 30, 1].map((v) => iv.lifeTier('Rings', v)).join(' '));
check('tiers of a line: one for +1 Projectile Skills on a quiver, more on an amulet, 0 for an unknown line', iv.tierCount('Quivers', '# to level of all projectile skills') === 1 && iv.tierCount('Amulets', '# to level of all melee skills') > 1 && iv.tierCount('Rings', 'no such line') === 0);

// 11. Build type: spell lines are junk beside melee skill levels, and the reverse.
const a = iv.rate([melee(3), spell(31)], 'Amulets', 'jewellery');
const c = iv.rate([L('+3 to Level of all Spell Skills', '# to level of all spell skills', 3), L('12% increased Attack Speed', '#% increased attack speed', 12)], 'Amulets', 'jewellery');
check('build type', a.arch === 'attack' && a.x.junk === 1 && c.arch === 'caster' && c.x.junk === 1, a.arch + ' / ' + c.arch);

// The name of a line: a number at its start goes, a percentage inside it leaves its sign.
const nameOf = [['+130 to maximum Life', 'maximum Life'], ['120% increased Energy Shield', 'Energy Shield'], ['Adds 28 to 40 Fire damage to Attacks', 'Fire damage to Attacks'], ['Gain 25% of Damage as Extra Lightning Damage', 'Gain % of Damage as Extra Lightning Damage'], ['Gain Deflection Rating equal to 20% of Evasion Rating', 'Gain Deflection Rating equal to % of Evasion Rating'], ['Minions have +22% to Chaos Resistance', 'Minions have % to Chaos Resistance'], ['11.8 Life Regeneration per second', 'Life Regeneration per second']];
check('the name of a line keeps the percent sign inside a sentence', nameOf.every(([t, want]) => iv.lineName(t) === want), nameOf.map(([t]) => iv.lineName(t)).join(' ; '));

// 12. Jewels. The table holds the roll of a normal and of a Time-Lost jewel under one text, in either order.
const J = (tpl, value) => ({ tpl, text: tpl.replace('#', value), value, tier: 1 });
const small = 'small passive skills in radius also grant ';
check('jewel: best roll of a normal line', iv.topRoll('Jewels', '#% increased attack damage') === 12 && iv.topRoll('Jewels', '#% increased damage with spears') === 12, iv.topRoll('Jewels', '#% increased attack damage') + ' and ' + iv.topRoll('Jewels', '#% increased damage with spears'));
check('jewel: best roll of a Time-Lost line', iv.topRoll('Jewels', small + '#% increased attack damage') === 2 && iv.topRoll('Jewels', small + '#% increased damage with spears') === 2, String(iv.topRoll('Jewels', small + '#% increased attack damage')));
const jx = (tpl, value) => { const q = iv.rate([J(tpl, value)], 'Jewels', 'jewel'); const k = Object.keys(q.x)[0]; return q.x[k] * q.w[k]; };
check('jewel: a high roll is worth more than a low one', jx('#% increased attack damage', 12) > jx('#% increased attack damage', 8) * 2, jx('#% increased attack damage', 12).toFixed(2) + ' and ' + jx('#% increased attack damage', 8).toFixed(2));
check('jewel: a first line is over a strong line, a line of one weapon type and filler', jx('#% increased attack speed', 4) > jx('#% increased attack damage', 12) && jx('#% increased attack damage', 12) > jx('#% increased damage with spears', 12) && jx('#% increased damage with spears', 12) > jx('#% increased freeze buildup', 18));
check('jewel: the weights of the search are not changed', iv.valueRule('#% increased attack speed', 'jewel').w === 6 && iv.valueRule('#% increased attack damage', 'jewel').key === 'other' && iv.lineRule('# to spirit', 'jewellery').w === iv.valueRule('# to spirit', 'jewellery').w);

// 13. A listing that is as good as the item or better in every lead line, in DPS, in defence and in its sockets.
const rowOf = (item, l) => iv.compareRows(item, [Object.assign({ ex: 10, hours: 1, seller: 'x' }, l)]).rows[0];
const isBetter = (item, l) => rowOf(item, l).better;
const skill = (v) => L('+' + v + ' to Level of all Attack Skills', '# to level of all attack skills', v);
const dex = (v) => L('+' + v + ' to Dexterity', '# to dexterity', v);
const blade = { cls: 'Two Hand Swords', group: 'weapon', lines: [skill(3), dex(33)], dps: 830, pdps: 770, sockets: 3 };
const other = (more) => Object.assign({ lines: [skill(3)], dps: 850, sockets: 3 }, more || {});
check('better: more DPS, the same skill line, no Dexterity', isBetter(blade, other()));
check('better: a DPS 1% lower counts as the same, 3% lower does not', isBetter(blade, other({ dps: 822 })) && !isBetter(blade, other({ dps: 805 })));
check('better: fewer rune sockets, a corrupted listing or a missing skill line are not', !isBetter(blade, other({ sockets: 2 })) && !isBetter(blade, other({ corrupted: true })) && !isBetter(blade, other({ lines: [dex(33)], dps: 1500 })));
check('better: a corrupted item compares with corrupted listings', isBetter(Object.assign({}, blade, { corrupted: true }), other({ corrupted: true })));
const neck = amulet([melee(3), life(130), cold(40)]);
check('better: every lead line at the roll or higher', isBetter(neck, { lines: [melee(3), life(135), cold(41)] }) && !isBetter(neck, { lines: [melee(3), life(100), cold(41)] }) && !isBetter(neck, { lines: [melee(3), spirit(50), cold(41)] }));
check('better: the skill line must be for the same skills', !isBetter(neck, { lines: [L('+3 to Level of all Minion Skills', '# to level of all minion skills', 3), life(135), cold(41)] }));
const dome = { cls: 'Helmets', group: 'armour', lines: [life(120)], def: { es: 300 }, sockets: 1 };
check('better: the defence total at the item or higher', isBetter(dome, { lines: [life(121)], def: { es: 310 }, sockets: 1 }) && !isBetter(dome, { lines: [life(121)], def: { es: 250 }, sockets: 1 }));

// 14. An attribute line on a weapon has no value and no penalty. On jewellery it keeps its value.
check('weapon: Dexterity changes nothing', near(rowOf(blade, { lines: [skill(3)], dps: 830, sockets: 3 }).adj, 10) && iv.rate([dex(33)], 'Two Hand Swords', 'weapon').parts[0].neutral === true, String(rowOf(blade, { lines: [skill(3)], dps: 830, sockets: 3 }).adj));
check('jewellery: Dexterity counts', iv.rate([dex(33)], 'Rings', 'jewellery').w.attr === 1.5);

// 15. Lines with a price of their own, read with and without the line.
const weightOf = (tpl, group) => iv.valueRule(tpl, group).w;
check('measured lines: the weight goes by the item group', weightOf('grants skill: heart of ice', 'armour') === 10 && weightOf('grants skill: level # heart of ice', 'caster') === 1 && weightOf('# to maximum number of summoned totems', 'offhand') === 10
  && weightOf('#% increased cooldown recovery rate', 'offhand') === 10 && weightOf('#% increased cooldown recovery rate', 'armour') === 3 && weightOf('trigger ice fragments when you hit a frozen enemy', 'weapon') === 10 && weightOf('corrupted blood cannot be inflicted on you', 'armour') === 3);

console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
