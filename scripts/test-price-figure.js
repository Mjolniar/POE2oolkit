'use strict';
// Offline test for the figures of a price check (src/priceCheck.js with src/sellPrice.js): the day price in the verdict,
// one ask per seller, the read of ten more listings, catalysts, fractured lines, corrupted uniques, the stat of a line
// per item class, and the group choice. No trade site request: the market is a stand-in.
// Run: node scripts/test-price-figure.js
const pc = require('../src/priceCheck');
const show = require('../src/priceShow');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const rates = { exalted: 1, divine: 359, chaos: 15.4 };
const D = '\u2014';
const HOUR = 3600e3;
const gear = (cls, rarity, name, base, ilvl, mods, more) => ['Item Class: ' + cls, 'Rarity: ' + rarity, name, base, '--------', 'Item Level: ' + ilvl, '--------'].concat(mods, more || []).join('\n');
const pick = (p, re) => p.picks.find((k) => re.test(k.label));
const stat = (k) => (k ? k.id : '');

// ---------- catalysts ----------
// The game writes the roll without the catalyst's bonus. A listing shows the raised roll. Texts of two copied items.
const AMULET = ['Item Class: Amulets', 'Rarity: Rare', 'Test Beads', 'Bloodstone Amulet', '--------', 'Quality (Attack Modifiers): +34% (augmented)', '--------', 'Requires: Level 60', '--------', 'Item Level: 79', '--------',
  `{ Implicit Modifier ${D} Life }`, '+30(30-40) to maximum Life', '--------',
  '{ Fractured Crafted Prefix Modifier "Breachlord\'s" (Tier: 1) }', `+20% to Maximum Quality ${D} Unscalable Value`,
  `{ Prefix Modifier "Dauntless" (Tier: 3) ${D} Energy Shield }`, '33(33-38)% increased maximum Energy Shield',
  `{ Prefix Modifier "Rotund" (Tier: 3) ${D} Life }`, '+109(100-119) to maximum Life',
  `{ Fractured Suffix Modifier "of the Jaguar" (Tier: 2) ${D} Attribute }`, '+29(28-30) to Dexterity',
  `{ Suffix Modifier "of Battle" (Tier: 1) ${D} Attack ${D} 34% Increased }`, '+3 to Level of all Melee Skills',
  `{ Suffix Modifier "of the Volcano" (Tier: 3) ${D} Elemental, Fire, Resistance }`, '+32(31-35)% to Fire Resistance', '--------', 'Fractured Item'].join('\n');
const RING = ['Item Class: Rings', 'Rarity: Rare', 'Test Knuckle', 'Sapphire Ring', '--------', 'Quality (Life Modifiers): +20% (augmented)', '--------', 'Item Level: 81', '--------',
  `{ Implicit Modifier ${D} Elemental, Cold, Resistance }`, '+30(20-30)% to Cold Resistance', '--------',
  `{ Prefix Modifier "Virile" (Tier: 1) ${D} Life ${D} 20% Increased }`, '+139(120-139) to maximum Life',
  `{ Prefix Modifier "Tempered" (Tier: 2) ${D} Damage, Physical, Attack }`, 'Adds 13(10-15) to 25(18-26) Physical Damage to Attacks',
  `{ Suffix Modifier "of the Ice" (Tier: 2) ${D} Elemental, Cold, Resistance }`, '+39(36-40)% to Cold Resistance'].join('\n');
let p = pc.plan(AMULET);
const melee = pick(p, /Melee Skills/);
check('catalyst: +3 melee skills with 34% is searched at +4', melee && melee.min === 4 && /^\+4 to Level of all Melee Skills/.test(melee.label), melee && melee.label + ' >= ' + melee.min);
check('catalyst: the header keeps its tags without the bonus', pc.parse(AMULET).mods.some((m) => m.boost === 34 && m.tags === 'Attack') && pc.parse(AMULET).mods.filter((m) => m.boost).length === 1);
check('catalyst: the parsed roll stays as the game wrote it', pc.parse(AMULET).mods.find((m) => m.boost).lines[0].values[0] === 3);
p = pc.plan(RING);
const life = pick(p, /^Life /);
check('catalyst: life 139 with 20% is searched without the bonus, so rings without a catalyst are found', life && /^Life 139 /.test(life.label) && life.min === Math.floor(139 * 0.9), life && life.label + ' >= ' + life.min);
check('catalyst: the lines for the comparison carry the raised roll', p.value.lines.some((l) => l.value === 166 && l.text === '+166 to maximum Life') && p.value.lines.some((l) => l.value === 19));

// ---------- fractured lines ----------
p = pc.plan(AMULET);
const dex = pick(p, /Dexterity/);
check('fractured line of weight 2 on a full item: searched as a normal line, a wider group can leave it out', dex && dex.id === 'explicit.stat_3261801346' && !dex.alt && !dex.fractured && !pc.loosen(p.picks, 1).must.length, dex && dex.id);
const open = gear('Amulets', 'Rare', 'Test Beads', 'Bloodstone Amulet', 79, [
  `{ Fractured Suffix Modifier "of the Jaguar" (Tier: 2) ${D} Attribute }`, '+29(28-30) to Dexterity',
  `{ Suffix Modifier "of Battle" (Tier: 1) ${D} Attack }`, '+3 to Level of all Melee Skills']);
check('fractured line on an item with two or more open slots: searched as fractured', stat(pick(pc.plan(open), /Dexterity/)) === 'fractured.stat_3261801346' && pc.plan(open).picks.some((k) => k.open));
const strong = gear('Amulets', 'Rare', 'Test Beads', 'Bloodstone Amulet', 79, [
  `{ Prefix Modifier "Rotund" (Tier: 3) ${D} Life }`, '+109(100-119) to maximum Life', `{ Prefix Modifier "Dauntless" (Tier: 3) ${D} Energy Shield }`, '33(33-38)% increased maximum Energy Shield',
  `{ Prefix Modifier "Azure" (Tier: 3) ${D} Mana }`, '+110(100-119) to maximum Mana', `{ Fractured Suffix Modifier "of Battle" (Tier: 1) ${D} Attack }`, '+3 to Level of all Melee Skills',
  `{ Suffix Modifier "of the Volcano" (Tier: 3) ${D} Elemental, Fire, Resistance }`, '+32(31-35)% to Fire Resistance']);
check('fractured line of weight 3: searched as fractured, kept in every group', /^fractured\./.test(stat(pick(pc.plan(strong), /Melee/))) && pc.loosen(pc.plan(strong).picks, 1).must.length === 1);

// Explicit ids find fractured and desecrated lines. A ring with two fractured lines, a desecrated and a crafted line has
// one group with a second id, for the crafted line. The site refused a search with four such groups on 2026-12-27.
const many4 = pc.plan(gear('Rings', 'Rare', 'Test Loop', 'Ruby Ring', 80, [
  `{ Fractured Prefix Modifier "Azure" (Tier: 3) ${D} Mana }`, '+145(125-149) to maximum Mana', `{ Crafted Prefix Modifier "Collector's" (Tier: 1) }`, '19(16-19)% increased Rarity of Items found',
  `{ Prefix Modifier "Virile" (Tier: 1) ${D} Life }`, '+130(120-139) to maximum Life', `{ Fractured Suffix Modifier "of the Jaguar" (Tier: 2) ${D} Attribute }`, '+29(28-30) to Dexterity',
  `{ Desecrated Suffix Modifier "of Skill" (Tier: 1) ${D} Critical }`, '30(26-30)% increased Critical Damage Bonus', `{ Suffix Modifier "of the Ice" (Tier: 2) ${D} Elemental, Cold, Resistance }`, '+39(36-40)% to Cold Resistance']));
const pairs = pc.buildQuery(many4, many4.picks, 'securable').query.stats.filter((g) => g.type === 'count');
check('fractured and desecrated lines have no second id, a crafted line has one', many4.picks.length >= 5 && pairs.length === 1 && /^crafted\./.test(pairs[0].filters[1].id) && many4.picks.filter((k) => /Dexterity|Mana|Critical/.test(k.label)).every((k) => /^explicit\./.test(k.id) && !k.alt), JSON.stringify(many4.picks.map((k) => [k.id, k.alt])));

// ---------- the stat of a line per item class ----------
// Attack speed and accuracy have a local stat on weapons. Gloves, quivers and jewels carry the global stat.
const speed = (cls, base) => pc.plan(gear(cls, 'Rare', 'Test Hand', base, 80, [`{ Suffix Modifier "of Mastery" (Tier: 1) ${D} Attack, Speed }`, '15(14-16)% increased Attack Speed']));
check('gloves: attack speed is the global stat', stat(pick(speed('Gloves', 'Massive Mitts'), /Attack Speed/)) === 'explicit.stat_681332047', stat(speed('Gloves', 'Massive Mitts').picks[0]));
check('quiver: attack speed is the global stat', stat(pick(speed('Quivers', 'Visceral Quiver'), /Attack Speed/)) === 'explicit.stat_681332047');
check('sceptre: attack speed is the local stat', speed('Sceptres', 'Omen Sceptre').feats.every((f) => f.n === '210067635'));
check('helmet: accuracy is the global stat', pc.plan(gear('Helmets', 'Rare', 'Test Dome', 'Imperial Greathelm', 80, [`{ Prefix Modifier "Ranger's" (Tier: 1) ${D} Attack }`, '+320(300-350) to Accuracy Rating'])).feats[0].n === '803737631');
check('body armour: armour stays the local stat', pc.plan(gear('Body Armours', 'Rare', 'Test Coat', 'Vaal Cuirass', 80, [`{ Prefix Modifier "Fortified" (Tier: 1) ${D} Armour }`, '105(101-110)% increased Armour'])).feats[0].n === '1062208444');
check('listing: a jewel socket is no rune socket, the id is kept', pc.listingDetail({ id: 'x1', item: { sockets: [{ group: 0, type: 'rune' }, { group: 1, type: 'jewel' }] } }).sockets === 1 && pc.listingDetail({ id: 'x1', item: { sockets: ['rune', 'jewel', 'rune'] } }).sockets === 2 && pc.listingDetail({ id: 'x1' }).id === 'x1');

// ---------- corrupted uniques ----------
const vertex = (line) => ['Item Class: Helmets', 'Rarity: Unique', 'The Vertex', 'Tribal Mask', '--------', 'Item Level: 79', '--------', '{ Corruption Enhancement }', line, '--------',
  `{ Unique Modifier ${D} Evasion, Energy Shield }`, '124(100-150)% increased Evasion and Energy Shield', `{ Unique Modifier ${D} Critical }`, '27(20-30)% increased Critical Hit Chance', '--------', 'Corrupted'].join('\n');
p = pc.plan(vertex('+20(20-30) to Spirit'));
const spirit = pick(p, /Spirit/);
check('corrupted unique: a corruption line of weight 3 is searched as an enchant, at the bottom of its range', spirit && spirit.id === 'enchant.stat_3981240776' && spirit.min === 20 && p.picks[0] === spirit, JSON.stringify(p.picks.map((k) => [k.id, k.min])));
check('corrupted unique: the search asks for corrupted copies', pc.buildQuery(p, p.picks, 'securable').query.filters.misc_filters.filters.corrupted.option === 'true');
check('corrupted unique: a corruption line of low weight is named and left out', !pick(pc.plan(vertex('15(10-20)% increased Stun Threshold')), /Stun/) && pc.plan(vertex('15(10-20)% increased Stun Threshold')).rest.some((r) => /Stun Threshold \(corruption\)/.test(r.label)));

const loop = (line) => pc.plan(['Item Class: Rings', 'Rarity: Unique', 'Test Gamble', 'Gold Ring', '--------', 'Item Level: 80', '--------', '{ Corruption Enhancement }', line, '--------', `{ Unique Modifier ${D} Life }`, '+59(0-60) to maximum Life', '--------', 'Corrupted'].join('\n'));
const corr = (q) => q.picks.filter((k) => k.corruption).map((k) => k.id + '>=' + k.min).join();
check('corrupted unique: all elemental resistances is searched', corr(loop('+10(5-10)% to all Elemental Resistances')) === 'enchant.stat_2901986750>=5', corr(loop('+10(5-10)% to all Elemental Resistances')));
check('corrupted unique: all maximum elemental resistances is searched', corr(loop('+1% to all Maximum Elemental Resistances')) === 'enchant.stat_1978899297>=1', corr(loop('+1% to all Maximum Elemental Resistances')));

// ---------- items with a table price ----------
const scroll = pc.stackFigure('Item Class: Stackable Currency\nRarity: Currency\nScroll of Wisdom\n--------\nStack Size: 7/40', { asOf: '2026-12-27', items: { 'Scroll of Wisdom': { value: 0.01 } } }, rates);
check('table price under 0.05 Ex: the head keeps a digit', scroll.head === 'About 0.01 Ex each' && scroll.lines.includes('Stack of 7: about 0.07 Ex.'), scroll.head + ' | ' + scroll.lines.join(' | '));

// ---------- the verdict ----------
const NOW = Date.now();
const ask = (ex, seller, more) => Object.assign({ id: 'id' + seller + ex, amount: ex, currency: 'exalted', at: NOW - HOUR, dps: 0, mods: [], seller, sockets: 0, corrupted: false }, more || {});
const UNIQUE = ['Item Class: Rings', 'Rarity: Unique', 'Test Gamble', 'Gold Ring', '--------', 'Item Level: 80', '--------', '+62 to maximum Life'].join('\n');
const u = pc.plan(UNIQUE);
const group = (list, total) => ({ total: total || list.length, id: 'q1', url: 'u1', at: NOW, listings: list });
const names = 'abcdefghijklmnop'.split('');
let v = pc.verdict(u, [pc.readRow('full', group([100, 200, 210, 220, 230, 240, 250, 260, 270, 280].map((x, i) => ask(x, names[i])), 60), rates, 5)], rates);
check('verdict: day, slow, confidence, amount and est', Math.abs(v.day - 190) < 1e-9 && v.slow === 210 && v.confidence === 'Medium' && v.amount.text === '190 Exalted' && v.amount.note === '~b/o 190 exalted' && v.est === v.amount.ex && v.from === 0 && v.deep === true, JSON.stringify([v.day, v.slow, v.confidence, v.amount && v.amount.text, v.est]));
check('verdict: the head is the day price, slow sale and confidence are the first lines', v.head === 'Sell in a day: 190 Exalted' && v.lines[0] === 'Slow sale: 210 Exalted' && v.lines[1] === 'Confidence: Medium. 10 sellers read, 10 comparable, 60 listings.' && /^Basis: 60 listings of this unique/.test(v.lines[2]), v.lines.slice(0, 3).join(' | '));
check('verdict: the step to the day price is in the lines of Details', v.lines.some((l) => l === 'Day price: 5% under the second lowest ask, 200 Ex.') && v.lines.some((l) => /^Reasons: /.test(l)));
check('short card: figure lines only', show.lines(v.lines).length === 4 && show.lines(v.lines).every((l) => /^(Slow sale|Confidence|Found|Cheapest): /.test(l)), show.lines(v.lines).join(' | '));
v = pc.verdict(u, [pc.readRow('full', group([100, 200, 210, 220, 230, 240].map((x, i) => ask(x, names[i], i === 2 ? { at: NOW - 30 * HOUR } : { at: NOW - HOUR }))), rates, 5)], rates);
check('verdict: an ask under the day price that stood a day is a cap', v.day === 190 || v.day === 210 * 0.95, String(v.day));
v = pc.verdict(u, [pc.readRow('full', group([150, 200, 210, 220, 230, 240].map((x, i) => ask(x, names[i], i === 0 ? { at: NOW - 30 * HOUR } : null))), rates, 5)], rates);
check('verdict: the lowest ask stood a day, the day price is 5% under it', Math.abs(v.day - 142.5) < 1e-9 && /stood unsold for a day/.test(v.lines.join(' ')), String(v.day));
v = pc.verdict(u, [pc.readRow('full', group([1, 2, 2, 2, 3, 3].map((x, i) => ask(x, names[i]))), rates, 5)], rates);
check('verdict: under 3 Exalted Orbs: List at, no slow sale line', v.kind === 'skip' && v.head === 'List at 2 Exalted' && v.est === 2 && v.slow === null && !v.lines.some((l) => /^Slow sale/.test(l)), v.head);
v = pc.verdict(u, [pc.readRow('full', group([1, 1, 2, 2, 3, 3].map((x, i) => ask(x, names[i]))), rates, 5)], rates);
check('verdict: a day price under 1.8 Ex: List at 1 Exalted', v.kind === 'skip' && v.head === 'List at 1 Exalted' && v.est === 1, v.head);
check('verdict: under 3 Ex the card names the ask, the step and the amount', v.lines[0] === 'Or skip: the day price is under 3 Ex.' && v.lines.includes('Day price: 5% under the second lowest ask, 1 Ex. That is under 3 Ex, so the amount is 1 Exalted.'), v.lines.join(' | '));
check('verdict: every seller is comparable: no line on it', !v.lines.some((l) => /^Comparable: /.test(l)));
v = pc.verdict(u, [pc.readRow('full', group([9000, 10000, 10500, 11000, 12000, 13000].map((x, i) => ask(x / 359, names[i], { amount: Math.round(x / 359), currency: 'divine' }))), rates, 5)], rates);
check('verdict: whole Divines for listings in Divines', v.kind === 'div' && /^Sell in a day: \d+ Divine$/.test(v.head), v.head);
v = pc.verdict(u, [pc.readRow('full', { total: 0, listings: [], error: 'The trade site did not answer.' }, rates, 5)], rates);
check('verdict: a failed search has no figure', v.kind === 'unknown' && v.est == null && v.day === null && v.slow === null && v.amount === null && v.confidence === '' && v.sell === null);
check('verdict: the measured step of the sell-through log', Math.abs(pc.verdict(u, [pc.readRow('full', group([100, 200, 210, 220, 230].map((x, i) => ask(x, names[i]))), rates, 5)], rates, { shift: () => Math.log(0.8) }).day - 160) < 1e-9);

// ---------- one ask per seller ----------
const one = Array.from({ length: 10 }, (_, i) => ask(71, 'one', { id: 'o' + i }));
let row = pc.readRow('full', group(one, 9000), rates, 5);
// deep and usable count sellers since 2026-12-27.
check('ten asks of one seller are one ask', row.ex.length === 1 && row.asks.length === 1 && row.read === 10 && row.double === 9 && row.counted && !row.deep && !row.usable, JSON.stringify([row.ex, row.read]));
row = pc.readRow('full', group([71, 71, 71, 71, 71, 71, 300, 310, 320].map((x, i) => ask(x, i < 6 ? 'one' : names[i], { id: 'k' + i })), 60), rates, 20);
check('four sellers in ten listings of a large group: a day price exists', row.deep && !row.usable && row.ex.length === 4);
// The nearest ask with one to three sellers.
const few = (list, o) => pc.verdict(u, [pc.readRow('full', group(list.map((x, i) => ask(x[0], x[1], { id: 'w' + i })), (o || {}).total || 60), rates, 5)], rates);
const nine = Array.from({ length: 9 }, () => [71, 'one']);
v = few(nine.concat([[300, 'two']]));
check('two sellers at 71 and 300 Ex: the figure is the cheaper ask', v.est === 71 && v.group === 71 && v.head === 'Estimated from 2 listings: about 71 Exalted' && v.lines.includes('Group price: 71 Ex, the cheaper of two asks.'), v.head + ' | ' + v.lines.join(' | '));
v = few(nine.concat([[300, 'two'], [310, 'three']]));
check('three sellers of the full group: the figure is the cheapest ask', v.est === 71 && v.head === 'Estimated from 3 listings: about 71 Exalted' && v.lines.includes('Group price: 71 Ex, the cheapest of 3 asks.'), v.head);
check('no line repeats the confidence', !v.lines.some((l) => /The estimate is weak/.test(l)));

// The own listing in a group at the count limit of the site.
const atLimit = (own, total) => pc.readRow('full', group([ask(60, 'me', { id: 'mine' })].concat([60, 62, 64, 66, 68].map((x, i) => ask(x, names[i]))), total), rates, 5, null, own ? (l) => l.id === 'mine' : null);
check('own listing: the count at the site limit stays, a lower count is one less', atLimit(true, 10000).total === 10000 && atLimit(false, 10000).total === 10000 && atLimit(true, 500).total === 499);
check('own listing at the site limit: the confidence stays Low', [true, false].every((own) => pc.verdict(u, [atLimit(own, 10000)], rates).confidence === 'Low'));

// An item better than every listing found, with a level under 3 Exalted Orbs.
const NONE = { total: 0, listings: [] };
const plain = pc.plan(gear('Rings', 'Rare', 'Test Coil', 'Ruby Ring', 80, [`{ Prefix Modifier "Virile" (Tier: 1) ${D} Life }`, '+130(120-139) to maximum Life',
  `{ Prefix Modifier "Blasting" (Tier: 1) ${D} Damage, Elemental, Fire }`, '40(35-40)% increased Fire Damage', `{ Suffix Modifier "of the Jaguar" (Tier: 2) ${D} Attribute }`, '+30(28-30) to Dexterity']));
v = pc.verdict(plain, [pc.readRow('full', NONE, rates, 20), pc.readRow('relaxed', group([ask(2, 'a')]), rates, 20, { k: 2 })], rates);
check('one weaker listing at 2 Ex: the head keeps the lower bound', v.head === 'Estimated from 1 listing: 2 Exalted or more' && v.kind === 'ex' && v.est === 2 && v.amount.note === '~b/o 2 exalted' && v.todo.text === 'List at 2 Exalted or more', v.head);
v = pc.verdict(plain, [pc.readRow('full', NONE, rates, 20), pc.readRow('relaxed', group([1, 1, 2, 2, 2, 2].map((x, i) => ask(x, names[i])), 60), rates, 20, { k: 2 })], rates);
check('a weaker group under 3 Ex: the head keeps the lower bound', v.head === 'List at 1 Exalted or more' && v.kind === 'ex' && v.todo.key === 'list' && v.todo.text === 'List at 1 Exalted or more', v.head);

// ---------- a weapon line that is not rated ----------
// The search has the DPS alone. Maces of one DPS were listed at 1 Exalted Orb, and those with "Trigger ..." at 370 and more.
const mace = (suffix) => pc.plan(['Item Class: One Hand Maces', 'Rarity: Rare', 'Test Crack', 'Marauding Mace', '--------', 'Physical Damage: 122-215 (augmented)', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.69 (augmented)', '--------', 'Item Level: 81', '--------',
  `{ Prefix Modifier "Cruel" (Tier: 3) ${D} Damage, Physical, Attack }`, '96(95-109)% increased Physical Damage'].concat(suffix).join('\n'));
const maceFor = (suffix, asks) => { const q = mace(suffix); return { p: q, v: pc.verdict(q, [pc.readRow('full', group(asks.map((x, i) => ask(x, names[i])), 90), rates, 20)], rates) }; };
const TRIGGER = ['{ Suffix Modifier "of Blood" (Tier: 1) }', 'Hits with Empowered Attacks Impale'], NUMBER = ['{ Suffix Modifier "of Fissures" (Tier: 1) }', 'Skills which create Fissures have a 53(40-60)% chance to create an additional Fissure'], KILL = ['{ Suffix Modifier "of Triumph" (Tier: 1) }', 'Gain 82(69-84) Life per enemy killed'];
const cheap = [1, 1, 1, 1, 1, 1, 1, 1], view = require('../src/main/checkView');
const rowOf = (w) => view.checkRow(Object.assign({ id: 'x', at: NOW, name: 'Test Crack', sub: 'One Hand Maces, Rare' }, w), rates);
let w = maceFor(TRIGGER, cheap);
check('weapon with a trigger line and asks of 1 Ex: by hand, with the line in the reason', w.v.kind === 'ex' && w.v.confidence === 'Low' && w.v.head === 'Estimated: 1 Exalted or more' && w.v.amount === null && w.v.day === null && w.v.est === 1 && w.v.basis === 'bound' && w.v.lines.some((l) => l === 'Confidence: Low. Not in the search and not rated: Hits with Empowered Attacks Impale.'), w.v.head + ' | ' + w.v.lines.slice(0, 2).join(' | '));
check('its card and its row', show.headOf(Object.assign({ act: w.v.todo }, w.v), rates) === 'Price it by hand. Worth 1 Ex or more (estimate)' && rowOf(w.v).verdict === 'By hand' && show.lines(w.v.lines, rates, w.v).some((l) => l === 'Confidence: Low. Not compared: Hits with Empowered Attacks Impale.'), show.headOf(Object.assign({ act: w.v.todo }, w.v), rates) + ' | ' + rowOf(w.v).verdict + ' | ' + show.lines(w.v.lines, rates, w.v).join(' | '));
w = maceFor(TRIGGER, [400, 410, 420, 430, 440, 450, 460, 470]);
check('the same at 400 Ex: a price to list at, a lower bound of low confidence', w.v.amount && / or more$/.test(w.v.head) && w.v.confidence === 'Low' && rowOf(w.v).verdict === 'List', w.v.head);
w = maceFor(NUMBER, cheap);
check('a line with a number that is not rated: Skip stays, Medium at most', w.v.kind === 'skip' && w.v.confidence === 'Medium' && rowOf(w.v).verdict === 'Skip', w.v.head + ' ' + w.v.confidence);
w = maceFor(KILL, cheap);
check('a rated line of no value changes nothing', w.v.kind === 'skip' && w.v.confidence === 'High' && !w.p.rest.some((r) => r.unrated), w.v.confidence);
check('the search is the same with and without the mark', JSON.stringify(pc.buildQuery(mace(TRIGGER), [], 'securable')) === JSON.stringify(pc.buildQuery(mace(KILL), [], 'securable')));

// ---------- DPS without runes ----------
// One sword with two sets of runes. Its DPS on the site changes with them. The DPS without runes does not.
const blade = (phys, runes, sockets) => pc.plan(['Item Class: Two Hand Swords', 'Rarity: Rare', 'Test Edge', 'Lithe Blade', '--------', 'Quality: +20% (augmented)', 'Physical Damage: ' + phys + ' (augmented)', 'Cold Damage: 110-173 (cold)', 'Attacks per Second: 1.65 (augmented)', '--------', 'Sockets: ' + (sockets || 'S S S'), '--------', 'Item Level: 82', '--------'].concat(runes, runes.length ? ['--------'] : [],
  [`{ Prefix Modifier "Bloodthirsty" (Tier: 4) ${D} Damage, Physical, Attack }`, '125(110-134)% increased Physical Damage', `{ Prefix Modifier "Crystalising" (Tier: 1) ${D} Damage }`, 'Adds 110(102-114) to 173(154-173) Cold Damage', `{ Suffix Modifier "of the Essence" (Tier: 1) ${D} Attack }`, '+3 to Level of all Attack Skills']).join('\n'));
const three = blade('331-603', ['54% increased Physical Damage (rune)']), two = blade('310-564', ['36% increased Physical Damage (rune)', 'Leeches 7% of Physical Damage as Mana (rune)']), none = blade('267-486', []);
check('the same sword with three runes, two and none has one DPS without runes', Math.abs(three.item.noRunes.dps - two.item.noRunes.dps) < 1 && Math.abs(three.item.noRunes.dps - none.item.noRunes.dps) < 1 && none.item.noRunes.dps === none.item.dpsQ && three.item.dpsQ > 1000, [three, two, none].map((x) => x.item.dpsQ + ' ' + x.item.noRunes.dps).join(' | '));
check('DPS bars: 90% of the figure, and at most the figure without runes', three.dps.dps === Math.floor(three.item.noRunes.dps) && three.dps.pdps === Math.floor(three.item.noRunes.pdps) && none.dps.dps === Math.floor(none.item.dpsQ * 0.9), JSON.stringify([three.dps, none.dps]));
check('a sword without runes that is as strong passes the bars of the one with runes', none.item.dpsQ >= three.dps.dps && none.item.pdpsQ >= three.dps.pdps && none.item.dpsQ < three.item.dpsQ * 0.9);
const onSite = (dps, pdps, runes) => ({ id: 'w' + dps, listing: { indexed: new Date(NOW - HOUR).toISOString(), account: { name: 'w' + dps } }, item: { extended: { dps, pdps, edps: dps - pdps }, properties: [{ name: 'Attacks per Second', values: [['1.65', 1]] }], sockets: ['rune', 'rune', 'rune'], runeMods: runes,
  explicitMods: ['125% increased [Physical] Damage', 'Adds 110 to 173 [ColdDamage|Cold] Damage', '+3 to Level of all Attack Skills'].map((description) => ({ description })) } });
const siteRune = pc.listingDetail(onSite(1004, 770.6, ['54% increased [Physical] Damage'])), siteBare = pc.listingDetail(onSite(854.7, 621.2, []));
check('listing: the DPS without runes from the rune lines', Math.abs(siteRune.noRunes.dps - siteBare.noRunes.dps) < 1 && siteRune.dps === 1004 && siteBare.noRunes.dps === 854.7, JSON.stringify([siteRune.noRunes, siteBare.noRunes]));
const siteFlat = pc.listingDetail(onSite(1004, 770.6, ['Adds 10 to 20 [Fire] Damage']));
check('listing: a rune with flat damage takes its damage times the attacks per second out', Math.abs(siteFlat.noRunes.dps - (1004 - 15 * 1.65)) < 0.2, JSON.stringify(siteFlat.noRunes));
check('listing: an item without DPS has none', pc.listingDetail({ item: { explicitMods: ['+30 to Dexterity'] } }).noRunes === null);
const swords = (list) => pc.readRow('full', group(list.map((d, i) => Object.assign({}, d, { amount: 100 + i * 10, currency: 'exalted', seller: names[i] })), 60), rates, 20);
const fig = (row) => pc.figureRows(three, row).map((x) => x.adj);
check('comparison: a listing with runes and one without are the same sword', fig(swords([siteRune, siteBare, siteRune, siteBare, siteRune])).every((a, i) => Math.abs(a / (100 + i * 10) - 1) < 0.01), fig(swords([siteRune, siteBare, siteRune, siteBare, siteRune])).map((a) => a.toFixed(1)).join());
const oldRow = swords([siteRune, siteBare, siteRune, siteBare, siteRune].map((d) => Object.assign({}, d, { noRunes: undefined })));
check('comparison: a stored listing without the figure: the site figure on both sides', Math.abs(fig(oldRow)[0] - 100) < 1 && fig(oldRow)[1] > 150, fig(oldRow).map((a) => a.toFixed(1)).join());

// The lines of Details name the slow sale level. History counts against the figure of the card.
const LIFE = [['+130 to maximum Life', 1], ['40% increased Fire Damage', 1], ['+30 to Dexterity', 2]];
const aged = (hours) => pc.verdict(plain, [pc.readRow('full', group([100, 200, 210, 220, 230, 240, 250].map((x, i) => ask(x, names[i], { mods: LIFE, at: NOW - (hours[i] || 1) * HOUR })), 60), rates, 20)], rates);
v = aged([1, 1, 30]);
let hist = v.lines.find((l) => /^History: /.test(l));
check('history: an ask over the figure is not counted at this price', v.est === 190 && hist === 'History: 6 listed under a day, 1 over a day. Unsold for over a day: from 210 Ex.', v.est + ' | ' + hist);
v = aged([1, 60, 1]);
hist = v.lines.find((l) => /^History: /.test(l));
check('history: the figure is under every ask that stood a day', v.est < 200 && /Unsold for over a day: from 200 Ex\.$/.test(hist), v.est + ' | ' + hist);
// A wider group with a day price of 95 Ex and a slow sale level of 210 Ex. The one ask that stood a day is 100 Ex.
v = pc.verdict(plain, [pc.readRow('full', NONE, rates, 20), pc.readRow('relaxed', group([97, 100, 205, 210, 215, 220, 230].map((x, i) => ask(x, names[i], { mods: LIFE, at: NOW - (i === 1 ? 30 : 1) * HOUR })), 60), rates, 20, { k: 2 })], rates);
hist = v.lines.find((l) => /^History: /.test(l));
check('history: an ask between the day price and the slow sale level is not at this price', v.est < 100 && v.slow > 200 && / Unsold for over a day: from 100 Ex\.$/.test(hist), v.est + ' | ' + v.slow + ' | ' + hist);
check('the Floor line names the slow sale level', v.lines.some((l) => /^Floor: the slow sale level stays at the group price of 210 Ex\./.test(l)) && !v.lines.some((l) => /^(Floor|Limit|Sellers): .*the figure/i.test(l) || / For this item: /.test(l)), v.lines.find((l) => /^Floor/.test(l)));
row = pc.readRow('full', group([ask(5, ''), ask(5, ''), ask(6, '')], 3), rates, 5);
check('asks with no seller name count one each', row.ex.length === 3 && row.double === 0);

(async () => {
  const ids = ['r1', 'r2', 'r3', 'r4', 'r5'];
  const rest = [71, 90, 95, 99, 120].map((x, i) => ask(x, i ? names[i] : 'one', { id: ids[i] }));
  let reads = 0, searches = 0, asked = null;
  const mk = () => { const stored = Object.assign(group(one.slice(), 9000), { rest: ids.slice() }); const m = async () => { searches++; return Object.assign({}, stored, { cached: searches > 1 }); }; m.more = async (id, list, opt) => { reads++; asked = [id, list.slice(), opt]; return { rows: rest }; }; return m; };
  let market = mk();
  v = await pc.appraise(u, { market, rates });
  check('fewer than five sellers: the next listings are read once, with no second search', searches === 1 && reads === 1 && asked[0] === 'q1' && asked[1].join() === ids.join() && asked[2].maxWait === 8000 && v.sell.sellers === 5 && Math.abs(v.day - 0.95 * 90) < 1e-9, [searches, reads, v.head].join(' | '));
  check('the listings of a seller who counts already are named', v.lines.some((l) => /^Sellers: 10 more listings of the same sellers\. Each seller counts once/.test(l)));
  v = await pc.appraise(u, { market, rates });
  check('a repeat of the stored search does not read them again', reads === 1 && Math.abs(v.day - 0.95 * 90) < 1e-9);
  market = mk(); reads = 0;
  v = await pc.appraise(u, { market, rates, moreListings: false });
  check('moreListings false: no further read, no day price from one seller', reads === 0 && v.day === null && v.head === 'Estimated from 1 listing: about 71 Exalted' && v.est === 71 && v.deep === false, v.head);
  market = mk(); market.more = async () => ({ error: 'The listings did not load.' });
  v = await pc.appraise(u, { market, rates });
  check('the further read fails: the first ten stand', v.est === 71 && v.day === null);
  // Five listings of one seller are one ask: the wider groups are searched, as for one listing.
  const fakes = async (list) => { let n = 0; const m = async () => { n++; return n === 1 ? group(list) : group([200, 210, 220, 230, 240, 250].map((x, i) => ask(x, names[i])), 60); }; m.more = async () => ({ rows: [] }); const r = await pc.appraise(plain, { market: m, rates, room: () => 9 }); return { n, r }; };
  const five = await fakes([9000, 9100, 9200, 9300, 9400].map((x, i) => ask(x, 'one', { id: 's' + i })));
  const single = await fakes([ask(9000, 'one')]);
  check('five listings of one seller: the same searches and head as one listing', five.n === single.n && five.n === 2 && five.r.head === single.r.head && five.r.head === 'Estimated: 210 Ex to 25.1 Divine', [five.n, five.r.head, single.n, single.r.head].join(' | '));
  // The further listings of the exact group come before a wider search.
  const order = [];
  const deepOne = async (b) => { order.push('search'); return order.length === 1 ? Object.assign(group(one.slice(), 60), { rest: ids.slice() }) : group([], 0); };
  deepOne.more = async () => { order.push('read'); return { rows: [80, 90, 95, 99, 120].map((x, i) => ask(x, names[i], { id: ids[i] })) }; };
  v = await pc.appraise(plain, { market: deepOne, rates, room: () => 9 });
  check('one seller in ten of 60 listings: ten more are read, then no wider search', order.join() === 'search,read' && v.sell.sellers === 6 && v.deep, order.join() + ' | ' + v.head);

  // The end of the wider searches: three listings of two sellers. A group of one seller gives one ask.
  const widen = async (sellers) => { let n = 0; const m = async () => { n++; return n === 1 ? NONE : group([50, 55, 60].map((x, i) => ask(x, sellers[i], { id: 'z' + n + i }))); }; const r = await pc.appraise(p5, { market: m, rates, room: () => 9 }); return [n, r.head]; };
  const p5 = pc.plan(AMULET);
  const byTwo = await widen(['a', 'a', 'b']), byOne = await widen(['a', 'a', 'a']);
  check('a wider group of two sellers ends the searches', byTwo[0] === 2, byTwo.join(' | '));
  check('a wider group of one seller: the next groups are searched, four at most', byOne[0] > 2 && byOne[0] <= 5, byOne.join(' | '));

  // The system clock is set back: the requests of the last minutes stay counted for the usual time.
  const realNow = Date.now;
  try {
    let t = realNow();
    Date.now = () => t;
    const lim = pc.makeLimiter(0.7, 0);
    for (let i = 0; i < 3; i++) await lim.take('search', 0);
    const before = lim.waitMs('search');
    lim.block('search', 600);
    t -= 6 * HOUR;
    const w = lim.waitMs('search');
    t += 601e3;
    check('clock set back 6 hours: waits keep their length', before > 0 && before <= 10e3 && w === 600e3 && lim.waitMs('search') === 0, [before, w, lim.waitMs('search')].join());
  } finally { Date.now = realNow; }

  market = async () => group([100, 200, 210, 220, 230].map((x, i) => ask(x, names[i])), 40); market.more = async () => { throw new Error('read'); };
  v = await pc.appraise(u, { market, rates });
  check('five sellers: no further read', v.day === 190);

  // The market keeps the next ten ids of a search and reads them on request, with one request.
  const sent = [];
  const res = (data) => ({ ok: true, status: 200, headers: new Map(), json: async () => data });
  const fetch = async (url) => { sent.push(url); return /\/search\//.test(url) ? res({ id: 'Q', total: 40, result: Array.from({ length: 40 }, (_, i) => 'n' + i) }) : res({ result: url.split('/fetch/')[1].split('?')[0].split(',').map((id) => ({ id, listing: { price: { amount: 5, currency: 'exalted' }, account: { name: id } }, item: {} })) }); };
  const real = pc.makeMarket({ fetch, league: 'T', limiter: pc.makeLimiter(0.7, 0) });
  const first = await real({ query: { a: 1 } });
  check('market: ten listings read, the next ten ids kept', first.listings.length === 10 && first.listings[0].id === 'n0' && first.rest.length === 10 && first.rest[0] === 'n10' && sent.length === 2, String(sent.length));
  const more = await real.more(first.id, first.rest, { maxWait: 1000 });
  check('market: the next ten are one listing read', more.rows.length === 10 && more.rows[0].id === 'n10' && sent.length === 3 && /\/fetch\//.test(sent[2]));
  const many = await real({ query: { a: 2 } }, { count: 20 });
  check('market: a search with a count keeps every other id', many.listings.length === 20 && many.rest.length === 20);

  // ---------- the group choice ----------
  // One lead line and four other lines. weak: a tier 5 line, not searched, kept as a spare line.
  const RARE = gear('Rings', 'Rare', 'Test Grip', 'Ruby Ring', 80, [
    `{ Prefix Modifier "Virile" (Tier: 1) ${D} Life }`, '+130(120-139) to maximum Life',
    `{ Prefix Modifier "Tempered" (Tier: 2) ${D} Damage, Physical, Attack }`, 'Adds 13(10-15) to 25(18-26) Physical Damage to Attacks',
    `{ Prefix Modifier "Blasting" (Tier: 1) ${D} Damage, Elemental, Fire }`, '40(35-40)% increased Fire Damage',
    `{ Suffix Modifier "of the Ice" (Tier: 2) ${D} Elemental, Cold, Resistance }`, '+39(36-40)% to Cold Resistance',
    `{ Suffix Modifier "of the Jaguar" (Tier: 2) ${D} Attribute }`, '+30(28-30) to Dexterity',
    `{ Suffix Modifier "of the Fox" (Tier: 5) ${D} Attribute }`, '+15(13-16) to Intelligence']);
  p = pc.plan(RARE);
  check('group choice: lines that are not searched are kept as spare lines', p.picks.length === 5 && p.spare.length === 1 && /Intelligence/.test(p.spare[0].label), p.picks.map((k) => k.label).join('; '));
  const calls = [];
  const lines = (b) => b.query.stats.reduce((n, g) => n + (g.type === 'count' && g.value.min === 1 ? 1 : g.filters.length), 0);
  const deal = (total, from) => group([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ask(from + i * 5, names[i])), total);
  const run = async (totals, opt) => { calls.length = 0; const m = async (b) => { calls.push(lines(b)); return deal(totals[calls.length - 1], calls.length === 1 ? 300 : 200); }; return pc.appraise(p, Object.assign({ market: m, rates, room: () => 9 }, opt)); };
  v = await run([12]);
  check('group choice is off by default: 12 listings, one search', calls.length === 1 && v.basis === 'thin', calls.join());
  v = await run([12, 140], { groupChoice: true });
  check('group choice, 12 listings: one more search with the 4 heaviest lines at 85% of the roll', calls.join() === '5,4' && v.basis === 'choice' && v.from === 1 && / or more$/.test(v.head) && v.lines.some((l) => /^Basis: 140 listings have /.test(l)), calls.join() + ' | ' + v.head + ' | ' + v.lines.join(' | '));
  const small = pc.choiceQuery(p, { total: 12 }, () => 100);
  check('group choice: the lower rolls', small.picks.length === 4 && small.picks.every((k) => k.min < p.picks.find((x) => x.label === k.label).min || k.min <= Math.ceil((k.value || 0) * 0.85)), small.picks.map((k) => k.label + ' >= ' + k.min).join('; '));
  v = await run([12, 9], { groupChoice: true });
  check('group choice: a second group under 20 listings is not used', calls.length === 2 && v.basis === 'thin' && v.from === 0, v.basis);
  v = await run([4000, 300], { groupChoice: true });
  check('group choice, 4000 listings at 3 Ex or more: one more search with one more line', calls.join() === '5,6' && v.basis === 'choice' && !/or more$/.test(v.head) && v.confidence !== 'Low', calls.join() + ' | ' + v.head);
  v = await run([300], { groupChoice: true });
  check('group choice, 300 listings: no further search', calls.length === 1 && v.basis === 'full');
  check('group choice: none for a unique, a base, open slots', pc.choiceQuery(u, { total: 3 }, () => 9) === null && pc.choiceQuery(pc.plan(open), { total: 3 }, () => 9) === null);
  check('group choice: over 1000 listings and under 3 Ex, no further search', pc.choiceQuery(p, { total: 4000 }, () => 1) === null);
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
