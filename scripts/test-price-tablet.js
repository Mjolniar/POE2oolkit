'use strict';
// Offline test for the price check of tablets (src/priceCheck.js). No trade site request.
// Run: node scripts/test-price-tablet.js
const pc = require('../src/priceCheck');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const rates = { exalted: 1, divine: 358, chaos: 14 };
const END = ['--------', 'Can be used in a personal Map Device to add modifiers to a Map.'];
const tablet = (rarity, names, mods, uses, more) => ['Item Class: Tablet', 'Rarity: ' + rarity].concat(names, ['--------', 'Item Level: 82', '--------', '{ Implicit Modifier }', 'Adds Abysses to a Map', (uses == null ? 10 : uses) + ' uses remaining', '--------'], mods, more || [], END).join('\n');
const RARE = tablet('Rare', ['Mythic Edict', 'Abyss Tablet'], [
  '{ Prefix Modifier "Breeding" (Tier: 1) }', '6(5-7)% increased Pack Size in Map',
  '{ Prefix Modifier "Bountiful" (Tier: 1) }', '31(25-35)% increased Gold found in Map',
  '{ Suffix Modifier "of the Antiquarian" (Tier: 1) }', 'Map contains an additional Strongbox',
  '{ Suffix Modifier "of the Depths" (Tier: 1) }', 'Abysses in Map have 13(10-20)% increased chance to lead to an Abyssal Depths']);
const MAGIC = tablet('Magic', ['Challenger\'s Abyss Tablet of Escalation'], [
  '{ Prefix Modifier "Challenger\'s" (Tier: 1) }', 'Monsters have 14(10-15)% increased Effectiveness',
  '{ Suffix Modifier "of Escalation" (Tier: 1) }', 'Abyssal Monsters have 11(8-12)% increased Effectiveness for each closed Pit, up to 100%'], 10, ['--------', 'Note: ~b/o 75 exalted']);
const CHESTS = tablet('Rare', ['Cosmic Emblem', 'Abyss Tablet'], [
  '{ Prefix Modifier "Challenger\'s" (Tier: 1) }', 'Monsters have 14(10-15)% increased Effectiveness',
  '{ Prefix Modifier "Hoarding" (Tier: 1) }', 'Map contains 3(2-3) additional Rare Chests',
  '{ Suffix Modifier "of Plunder" (Tier: 1) }', 'Abyss Pits in Map are twice as likely to have Rewards \u2014 Unscalable Value'], 4);
const NORMAL = tablet('Normal', ['Breach Tablet'], []);
const UNIQUE = ['Item Class: Tablet', 'Rarity: Unique', 'Freedom of Faith', 'Ritual Tablet', '--------', 'Item Level: 79', '--------', '{ Implicit Modifier }', 'Adds Ritual Altars to a Map', '5 uses remaining', '--------', '{ Unique Modifier }', 'Favours at Ritual Altars in Area costs 11(10-15)% increased Tribute'].concat(END).join('\n');
const RITUAL = tablet('Rare', ['Mythic Project', 'Ritual Tablet'], [
  '{ Prefix Modifier "of Study" (Tier: 1) }', '13(12-18)% increased Experience gain in Map',
  '{ Suffix Modifier "of Patience" (Tier: 1) }', 'Deferring Favours at Ritual Altars in Map costs 28(30-20)% reduced Tribute',
  '{ Suffix Modifier "of Choice" (Tier: 1) }', 'Ritual Altars in Map allow rerolling Favours 2(1-3) additional times']);
const UNID = ['Item Class: Tablet', 'Rarity: Rare', 'Abyss Tablet', '--------', 'Item Level: 80', '--------', 'Unidentified'].concat(END).join('\n');
const num = (k) => k.id.replace('explicit.stat_', '');

// 1. the plan
let p = pc.plan(RARE);
check('rare tablet: type, rarity, uses, category', p.ok && !p.unique && p.tablet.type === 'Abyss Tablet' && p.tablet.rarity === 'rare' && p.tablet.uses === 10 && p.category === 'map.tablet' && p.baseType === 'Abyss Tablet' && p.rarityOpt === '' && !p.baseOnly, JSON.stringify(p.tablet));
check('rare tablet: every line is searched', p.picks.length === 4 && !p.rest.length && p.picks.map(num).join() === '2722831300,2017682521,1276056105,3040603554', p.picks.map(num).join());
check('the line that carries the price has weight 3 and stands first', p.picks.map((k) => k.weight).join() === '3,2,2,2', p.picks.map((k) => k.weight).join());
check('rolls: the tier minimum or 90% of the roll', p.picks[1].min === 6 && p.picks[2].min === 28 && p.picks[0].min === 12, p.picks.map((k) => k.min).join());
check('a line with no number is searched as present, with the second stat number of the same line', p.picks[3].flag === true && p.picks[3].alts.join() === 'explicit.stat_3240183538');
check('uses remaining is a filter of every search', p.fixed.length === 1 && p.fixed[0].id === 'pseudo.pseudo_number_of_uses_remaining' && p.fixed[0].min === 10);
check('a tablet has no item comparison, no index features, no DPS', p.value === null && !p.feats.length && p.dps === null && p.exc === null);
p = pc.plan(MAGIC);
check('magic tablet: the type comes from the name', p.ok && p.tablet.type === 'Abyss Tablet' && p.tablet.rarity === 'magic' && p.baseType === 'Abyss Tablet' && p.item.note === '~b/o 75 exalted', p.tablet.type);
check('magic tablet: a line with a fixed number is matched', p.picks.length === 2 && num(p.picks[1]) === '664606484' && p.picks[1].min === 10, p.picks.map((k) => num(k) + ':' + k.min).join());
p = pc.plan(CHESTS);
check('"3 additional Rare Chests" is matched to the stat for one, with its number', p.picks.length === 3 && num(p.picks[1]) === '231864447' && p.picks[1].min === 3 && !p.picks[1].flag, p.picks.map(num).join());
check('"Unscalable Value" is left out of the line', num(p.picks[2]) === '4256531808' && p.picks[2].flag && p.picks[2].label === 'Abyss Pits in Map are twice as likely to have Rewards', p.picks[2].label);
check('uses remaining: 4', p.tablet.uses === 4 && p.fixed[0].min === 4);
p = pc.plan(NORMAL);
check('normal tablet: searched by type and rarity', p.ok && p.baseOnly && !p.picks.length && p.rarityOpt === 'normal' && p.tablet.type === 'Breach Tablet' && p.baseType === 'Breach Tablet');
p = pc.plan(UNIQUE);
check('unique tablet: searched by name', p.ok && p.unique && p.tablet.rarity === 'unique' && p.tablet.uses === 5 && p.category === 'map.tablet');
let q = pc.buildQuery(p, [], 'securable').query;
check('unique tablet: the query', q.name === 'Freedom of Faith' && q.type === 'Ritual Tablet' && q.filters.type_filters.filters.rarity.option === 'unique');
check('unique tablet: the uses are a filter', q.stats.some((s) => s.filters.some((f) => /uses_remaining/.test(f.id) && f.value.min === 5)), JSON.stringify(q.stats));
p = pc.plan(RITUAL);
check('a "reduced" line that the site lists as "increased": searched as present, with no least value', p.picks.some((k) => num(k) === '1345835998' && k.flag) && !p.rest.length && !p.blind.length, p.picks.map((k) => num(k) + ':' + (k.flag ? 'on' : k.min)).join());
check('"2 additional times" finds the stat of "an additional time", weight 3', p.picks.some((k) => num(k) === '120737942' && k.min === 2 && k.weight === 3), p.picks.map((k) => num(k) + ':' + k.min + ' w' + k.weight).join());
const line = (type, text) => pc.plan(tablet('Rare', ['Test Name', type + ' Tablet'], ['{ Suffix Modifier "of Test" (Tier: 1) }', text])).picks[0];
const FORMS = [['Breach', 'Unstable Breaches in Map spawn 2(1-2) additional Rare Monsters when Stabilised', '3762913035'], ['Delirium', 'Delirium Fog in Map dissipates 22(30-20)% slower', '3350944114'],
  ['Delirium', 'Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for 4(3-5) seconds', '2323782229'], ['Expedition', 'Expeditions contain 2(1-2) Additional Verisium Sentries in Map', '1109460697'],
  ['Expedition', 'Expeditions contain 2(1-2) buried Strongboxes in Map', '181823691'], ['Expedition', 'Expeditions contain 2(1-2) Vaal Relics in Map', '2852112245'], ['Expedition', 'The first 2(1-2) unearthed Runic Monsters will be Rare Monsters in Map', '3963944561']];
for (const [type, text, n] of FORMS) { const k = line(type, text); check('tablet line: ' + text, k && num(k) === n, k && num(k)); }
const both = line('Overseer', 'Map contains 2(1-2) additional Shrines');
check('a text with two stat numbers is searched under both', both.min === 2 && [num(both)].concat(both.alts.map((x) => x.replace('explicit.stat_', ''))).sort().join() === '1468737867,3042527515', JSON.stringify(both.alts));
p = pc.plan(tablet('Rare', ['Test Name', 'Abyss Tablet'], ['{ Prefix Modifier "Odd" (Tier: 1) }', 'Map contains 3 unheard of Things', '{ Suffix Modifier "of Test" (Tier: 1) }', 'Map contains an additional Shrine']));
check('a line the site does not know is named', p.picks.length === 1 && p.blind.join() === 'Map contains 3 unheard of Things' && p.rest[0].why === 'not on the trade site', p.blind.join());
p = pc.plan(tablet('Rare', ['Test Name', 'Abyss Tablet'], ['{ Prefix Modifier "A" (Tier: 1) }', 'Map has 28(25-35)% increased number of Rare Monsters', '{ Prefix Modifier "B" (Tier: 1) }', 'Map has 17(15-20)% increased Monster Rarity', '{ Suffix Modifier "C" (Tier: 1) }', 'Map contains an additional Shrine']));
check('two lines that carry a price together: weight 3 for both', p.picks.map((k) => k.weight).join() === '3,3,2');
p = pc.plan(tablet('Rare', ['Test Name', 'Abyss Tablet'], ['{ Prefix Modifier "B" (Tier: 1) }', 'Map has 17(15-20)% increased Monster Rarity']));
check('one of the two alone: weight 2', p.picks[0].weight === 2);
p = pc.plan(UNID);
check('unidentified tablet: no search, type and rarity are known', !p.ok && p.unidentified && p.tablet.type === 'Abyss Tablet' && p.tablet.rarity === 'rare');
check('gear is not a tablet', !pc.plan(['Item Class: Rings', 'Rarity: Normal', 'Pearl Ring', '--------', 'Item Level: 82'].join('\n')).tablet);
check('other classes: no search, and the reason', /^The price table has no row for this item\.$/.test(pc.plan(['Item Class: Omen', 'Rarity: Currency', 'Omen of Amelioration'].join('\n')).reason));

// 2. the searches
p = pc.plan(RARE);
q = pc.buildQuery(p, p.picks, 'securable').query;
check('full search: category, type, any rarity but unique', q.type === 'Abyss Tablet' && q.filters.type_filters.filters.category.option === 'map.tablet' && q.filters.type_filters.filters.rarity.option === 'nonunique' && !q.filters.equipment_filters);
check('full search: three rolled lines, one line as either stat, the uses', q.stats.length === 3 && q.stats[0].type === 'and' && q.stats[0].filters.length === 3 && q.stats[1].type === 'count' && q.stats[1].filters.length === 2 && !q.stats[1].filters[0].value && q.stats[2].filters[0].id === 'pseudo.pseudo_number_of_uses_remaining' && q.stats[2].filters[0].value.min === 10, JSON.stringify(q.stats));
q = pc.buildQuery(p, p.picks, 'securable', { loose: pc.loosen(p.picks, 1), anyLevel: true }).query;
check('one line fewer: the line that carries the price stays, at least 2 of the 3 others, the uses stay', q.stats[0].filters.length === 1 && q.stats[0].filters[0].id === 'explicit.stat_2722831300' && q.stats.some((s) => s.type === 'count' && s.value.min === 2 && s.filters.length === 4) && q.stats.some((s) => s.type === 'and' && s.filters.some((f) => /uses_remaining/.test(f.id))));
q = pc.buildQuery(p, [], 'securable', { rarity: 'rare' }).query;
check('type search: type, rarity and uses only', q.type === 'Abyss Tablet' && q.filters.type_filters.filters.rarity.option === 'rare' && q.stats.reduce((a, s) => a + s.filters.length, 0) === 1);
q = pc.buildQuery(pc.plan(NORMAL), [], 'securable').query;
check('normal tablet: rarity normal', q.filters.type_filters.filters.rarity.option === 'normal' && q.type === 'Breach Tablet');

// 3. the first figure
const table = { asOf: '2026-12-26', items: { 'Abyss Tablet Rare': { value: 68.61 }, 'Abyss Tablet Magic': { value: 68.61 }, 'Breach Tablet Normal': { value: 28.96 } } };
let e = pc.tabletEstimate(pc.plan(RARE), table, rates);
check('estimate: the poe.ninja price of the type and rarity', e.ex === 68.61 && e.text === 'about 68 Exalted (type only)' && e.line === 'poe.ninja price of a Rare Abyss Tablet, 2026-12-26. Modifiers and uses are not compared.', e.line);
check('estimate: unidentified and normal tablets', pc.tabletEstimate(pc.plan(UNID), table, rates).ex === 68.61 && pc.tabletEstimate(pc.plan(NORMAL), table, rates).text === 'about 2 Chaos (type only)'); // 28.96 Ex is 2 Chaos at 14 Ex. Amounts are whole and rounded down
check('estimate: none for a type not in the table, a unique, gear', pc.tabletEstimate(pc.plan(UNIQUE), table, rates) === null && pc.tabletEstimate(pc.plan(RARE), { items: {} }, rates) === null && pc.tabletEstimate({ ok: true }, table, rates) === null);

e = pc.tabletEstimate(pc.plan(UNIQUE), { asOf: '2026-12-26', items: { 'Freedom of Faith': { value: 60.92 } } }, rates);
check('estimate: a unique tablet has a price under its own name', e.ex === 60.92 && e.text === 'about 4 Chaos' && /^poe\.ninja price of Freedom of Faith, 2026-12-26\./.test(e.line), e.text + ' | ' + e.line);
check('estimate: a table row of fewer than 20 listings is not used', pc.tabletEstimate(pc.plan(RARE), { items: { 'Abyss Tablet Rare': { value: 700, listings: 5 } } }, rates) === null);
const USES = ['pseudo.pseudo_number_of_uses_remaining', 10];
const targets = [{ id: 'tablet-abyss', tablet: true, typeAll: 'Abyss Tablet', ladder: [{ key: 'plain', stats: [USES] }, { key: 'depths', label: 'Abyssal Depths 10% or more', stats: [USES, ['explicit.stat_2722831300', 10]] }, { key: 'gifts', label: 'one of two', stats: [USES], count: { min: 1, of: [['explicit.stat_1', 5], ['explicit.stat_2017682521', 5]] } }] }];
const at = Date.now() - 5 * 3600e3;
const values = pc.tabletValues(targets, { groups: { 'tablet-abyss:plain': [{ price: 90, at }], 'tablet-abyss:depths': [{ price: 537, at: 1 }, { price: 358, at }], 'tablet-abyss:gifts': [{ price: 100, day: 80, at }] } });
check('measured tablet lines: the last reading, the group with no line is left out', values.length === 2 && values[0].ex === 358 && values[1].ex === 80, JSON.stringify(values));
e = pc.firstFigure(pc.plan(RARE), {}, rates, { table, tablets: values });
check('estimate: the dearest measured line of the tablet', e.ex === 358 && e.text === 'about 25 Chaos' && /Abyssal Depths/.test(e.line), e.text + ' | ' + e.line);
check('estimate: a tablet without such a line keeps the type price', pc.firstFigure(pc.plan(CHESTS), {}, rates, { table, tablets: values }).ex === 68.61);
check('estimate: a reading of more than 3 days is not used', pc.tabletEstimate(pc.plan(RARE), table, rates, { values, now: at + 4 * 864e5 }).ex === 68.61);

// 4. the verdict, with a stand-in for the trade site
// Expected figures since 2026-12-28: the day price, 0.95 x the second lowest ask, rounded down to a whole amount
// (src/sellPrice.js). The group price of before is the slow sale level. Here it is within 10% of the day price, so it is
// not shown. The confidence line comes before the basis line.
const basis = (v) => v.lines.find((l) => /^Basis: /.test(l)) || '';
const asks = (list, total) => ({ total, listings: list.map((ex) => ({ amount: ex, currency: 'exalted' })) });
// The name of a search: 'type' with no modifier, 'any n' with n of the other lines, 'roll' with every line at the bottom of its
// range, 'lead' with the line that carries the price alone, 'full'.
const kindOf = (body) => {
  const s = body.query.stats;
  const all = [].concat(...s.map((g) => g.filters)).filter((f) => !/uses_remaining/.test(f.id));
  // A count group of two filters whose first has no value is one line under its two stat numbers.
  const some = s.find((g) => g.type === 'count' && g.filters.length > g.value.min && !(g.filters.length === 2 && !g.filters[0].value));
  if (!all.length) return 'type';
  if (some) return 'any ' + some.value.min;
  const low = { 'explicit.stat_1276056105': 25, 'explicit.stat_664606484': 8, 'explicit.stat_231864447': 2 };
  if (all.some((f) => f.value && low[f.id] === f.value.min)) return 'roll';
  return all.length === 1 && all[0].id === 'explicit.stat_2722831300' ? 'lead' : 'full';
};
(async () => {
  const run = async (text, answers) => {
    const calls = [];
    const bodies = [];
    const market = async (body) => { const k = kindOf(body); calls.push(k); bodies.push(body); return answers[k] || asks([], 0); };
    const v = await pc.appraise(pc.plan(text), { market, rates, room: () => 9 });
    return { v, calls, bodies };
  };
  let r = await run(RARE, { full: asks([150, 160, 170, 180, 190, 200, 210, 220, 230, 240], 25) });
  check('25 exact matches: one search, the group price', r.calls.join() === 'full' && r.v.basis === 'full' && r.v.est === 152 && r.v.head === 'Sell in a day: 152 Exalted' && r.v.slow === null && r.v.confidence === 'High', r.calls.join() + ' | ' + r.v.head);
  check('the basis line names the type and the uses', r.v.lines.indexOf(basis(r.v)) === 1 && basis(r.v) === 'Basis: 25 listings match all 4 searched modifiers on the base type Abyss Tablet with 10 uses remaining or more. Cheapest 10: 150, 160, 170, 180, 190, 200, 210, 220, 230, 240 Ex.', r.v.lines.slice(0, 2).join(' | '));
  r = await run(RARE, { roll: asks([95, 100, 100, 110, 120], 9) });
  check('no exact match: the same lines at any roll are the nearest group', r.calls.join() === 'full,roll' && r.v.est === 95 && / or more$/.test(r.v.head) && /^Basis: 9 listings match all 4 searched modifiers at any roll on the base type Abyss Tablet with 10 uses remaining or more\. /.test(basis(r.v)), r.calls.join() + ' | ' + r.v.head + ' | ' + basis(r.v));
  r = await run(RARE, { 'any 2': asks([90, 95, 100, 110, 120], 8) });
  check('no match at any roll: one line fewer is the nearest group, the line that carries the price stays', r.calls.join() === 'full,roll,any 2' && r.v.est === 90 && /or more$/.test(r.v.head) && r.v.lines.some((l) => /^Basis: 8 listings have .*Abyssal Depths.*; at least 2 of 3 .* with 10 uses remaining or more\. /.test(l)), r.calls.join() + ' | ' + r.v.head + ' | ' + r.v.lines[0]);
  r = await run(RARE, { type: asks([60, 66, 68, 69, 70, 70, 72, 75, 80, 80], 640) });
  check('no near group: the type group runs last', r.calls.join() === 'full,roll,any 2,any 1,lead,type' && r.v.est === 62 && r.v.head === 'Sell in a day: 62 Exalted or more', r.calls.join() + ' | ' + r.v.head);
  check('the type group is named, and the modifiers are said to be outside it', basis(r.v) === 'Basis: 640 listings of Rare Abyss Tablets with 10 uses remaining or more, any modifiers. Cheapest 10: 60, 66, 68, 69, 70, 70, 72, 75, 80, 80 Ex.' && r.v.lines.includes('The modifiers of this tablet are not in that search. The figure is the price level of its type.'), r.v.lines.join(' | '));
  check('every search of a tablet keeps the type and the category', r.bodies.every((b) => b.query.type === 'Abyss Tablet' && b.query.filters.type_filters.filters.category.option === 'map.tablet'));
  check('the type search asks for the tablet\'s own rarity', r.bodies[5].query.filters.type_filters.filters.rarity.option === 'rare');
  r = await run(RARE, {});
  check('no listing in any group: no market price', r.v.kind === 'unknown' && r.v.est == null && r.calls.join() === 'full,roll,any 2,any 1,lead,type', r.v.head);
  r = await run(RARE, { lead: asks([340, 350, 358, 358, 360, 370, 380, 390, 400, 410], 10000), type: asks([60, 66, 68, 69, 70, 70], 640) });
  check('the line that carries the price alone sets the figure before the type does', r.calls.pop() === 'lead' && r.v.est > 300 && / or more$/.test(r.v.head), r.v.head);
  const own = asks([150, 160, 170, 180, 190], 5);
  const mods = ['6% increased Pack Size in Map', '31% increased Gold found in Map', 'Map contains an additional Strongbox', 'Abysses in Map have 13% increased chance to lead to an Abyssal Depths'].map((t) => [t, 1]);
  own.listings[1].mods = mods; own.listings[1].id = 'mine';
  r = await run(RARE, { full: own });
  check('the own listing of a tablet is found by its lines and left out', r.v.rows[0].ownId === 'mine' && r.v.rows[0].ex.length === 4 && r.v.lines.some((l) => /^This item's own listing: 160 Ex/.test(l)), r.v.rows[0].ownId + ' ' + r.v.rows[0].ex.join());
  const noted = asks([75, 80, 80, 90, 95], 5);
  noted.listings[0].mods = [['Monsters have 14% increased Effectiveness', 1], ['Abyssal Monsters have 11% increased Effectiveness for each closed Pit, up to 100%', 1]];
  r = await run(MAGIC, { full: noted });
  check('a tablet of two lines: the own listing is found by the price note', r.v.rows[0].ownEx === 75, String(r.v.rows[0].ownEx));
  r = await run(MAGIC, { full: asks([75], 1), type: asks([60, 66, 68, 69, 70, 70, 72, 75, 80, 80], 300) });
  check('magic tablet with one exact match: one line fewer, then the type group', r.calls.join() === 'full,roll,any 1,type' && r.v.est === 62 && r.v.head === 'Sell in a day: 62 Exalted or more' && r.v.lines.includes('Exact match: 1 listing, asking 75 Ex. Too few to set a price.') && /^Basis: 300 listings of Magic Abyss Tablets /.test(basis(r.v)), r.calls.join() + ' | ' + r.v.head + ' | ' + r.v.lines.join(' | '));
  r = await run(NORMAL, { type: asks([25, 28, 29, 29, 30, 30, 31, 32, 35, 40], 412) });
  check('normal tablet: one search', r.calls.join() === 'type' && r.v.basis === 'full' && r.v.est === 26 && basis(r.v) === 'Basis: 412 listings match the tablet type and rarity with 10 uses remaining or more. Cheapest 10: 25, 28, 29, 29, 30, 30, 31, 32, 35, 40 Ex.', r.calls.join() + ' | ' + r.v.lines[0]);
  r = await run(CHESTS, { full: asks([40, 44, 45, 46, 50, 52], 6) });
  check('6 exact matches: an estimate from their asks, uses 4 in the line', r.v.basis === 'thin' && r.v.est === 41 && /with 4 uses remaining or more\./.test(basis(r.v)), r.v.head + ' | ' + r.v.lines[0]);
  r = await run(UNIQUE, { type: asks([300, 320, 330, 350, 400, 420], 14) });
  check('unique tablet: one search by name', r.calls.length === 1 && r.bodies[0].query.name === 'Freedom of Faith' && r.v.est === 304, r.v.head);
  console.log(failed ? failed + ' FAILED' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
