'use strict';
// Offline test of src/otherPrice.js: the price check of Waystones, Trial Coins, Logbooks, relics, wombgifts, charms, flasks, gems and unidentified
// gear. Made answers, no request. Run: node scripts/test-other-price.js
// With the item log of the app as argument it also makes the plan of every item in it: node scripts/test-other-price.js <items.log>
const fs = require('fs');
const pc = require('../src/priceCheck');
const op = require('../src/otherPrice');
const show = require('../src/priceShow');
const exact = require('../src/exactSearch');
const cv = require('../src/main/checkView');
op.OTHER_SEARCH.on = true; // the searches are tested here, also in a copy that ships with the switch off
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (ok || note === undefined ? '' : ' | ' + (typeof note === 'string' ? note : JSON.stringify(note)))); };
const same = (name, a, b) => check(name, require('util').isDeepStrictEqual(a, b), a);

// ---------- the items ----------
const text = (...parts) => parts.map((x) => (Array.isArray(x) ? x.join('\n') : x)).join('\n--------\n');
const top = (cls, rarity, ...names) => ['Item Class: ' + cls, 'Rarity: ' + rarity, ...names];
const T = {
  waystone: text(top('Waystones', 'Rare', 'Test Vector', 'Waystone (Tier 15)'), ['Monster Level: 79', 'Revives Available: 0 (augmented)', 'Item Rarity: +36% (augmented)', 'Monster Rarity: +18% (augmented)', 'Monster Effectiveness: +29% (augmented)', 'Waystone Drop Chance: +85% (augmented)'], 'Item Level: 83',
    ['{ Suffix Modifier "of the Unwavering" (Tier: 1) }', 'Monsters have 77(70-79)% increased Ailment Threshold', 'Monsters have 61(60-69)% increased Stun Threshold', '{ Suffix Modifier "of Enfeebling" (Tier: 1) }', 'Players are periodically Cursed with Enfeeble \u2014 Unscalable Value'], 'Can be used in a Map Device.', 'Corrupted'),
  whiteStone: text(top('Waystones', 'Normal', 'Waystone (Tier 15)'), ['Monster Level: 79', 'Revives Available: 5'], 'Item Level: 79', 'Can be used in a Map Device.'),
  hiddenStone: text(top('Waystones', 'Rare', 'Waystone (Tier 14)'), 'Item Level: 78', 'Unidentified'),
  coin: text(top('Trial Coins', 'Currency', 'Djinn Barya'), ['Area Level: 80', 'Number of Trials: 4'], 'Item Level: 80', 'Take this item to the Relic Altar.', 'Note: ~b/o 2 exalted'),
  ultimatum: text(top('Trial Coins', 'Currency', 'Inscribed Ultimatum'), ['Area Level: 72', 'Number of Trials: 7'], 'Item Level: 72'),
  banded: text(top('Wombgifts', 'Currency', 'Banded Wombgift'), ['Item Level: 79', 'Requires 846 Hiveblood'], 'Can grow into a Belt on the Genesis Tree'),
  lavish: text(top('Wombgifts', 'Currency', 'Lavish Wombgift'), ['Item Level: 80', 'Requires 846 Hiveblood'], 'Can grow into a Currency item on the Genesis Tree'),
  revelatory: text(top('Wombgifts', 'Currency', 'Revelatory Wombgift'), ['Item Level: 80', 'Requires 900 Hiveblood'], 'Can grow into a Breachstone on the Genesis Tree'),
  logbook: text(top('Expedition Logbooks', 'Currency', 'Expedition Logbook'), 'Area Level: 79', 'Item Level: 79'),
  thawing: text(top('Charms', 'Magic', 'Tidebound Thawing Charm of the Verdant'), ['Lasts 3 Seconds', 'Consumes 40 of 40 Charges on use'], 'Item Level: 38', ['{ Implicit Modifier }', 'Used when you become Frozen'],
    ['{ Prefix Modifier "Tidebound" (Tier: 5) \u2014 Charm, Mana }', 'Recover 80(80-110) Mana when Used', '{ Suffix Modifier "of the Verdant" (Tier: 2) }', 'Gains 0.20 Charges per Second']),
  silver: text(top('Charms', 'Magic', 'Natural Silver Charm of the Perpetual'), ['Lasts 3 Seconds', 'Consumes 20 of 40 Charges on use'], 'Item Level: 72', ['{ Implicit Modifier }', 'Used when you are affected by a Slow'],
    ['{ Prefix Modifier "Natural" (Tier: 2) \u2014 Charm, Life }', 'Recover 271(235-280) Life when Used', '{ Suffix Modifier "of the Perpetual" (Tier: 2) }', '61(55-62)% increased Charges gained']),
  whiteCharm: text(top('Charms', 'Normal', 'Golden Charm'), ['Lasts 1 Second', 'Consumes 80 of 80 Charges on use'], 'Item Level: 86', ['{ Implicit Modifier }', 'Used when you kill a Rare or Unique enemy']),
  life: text(top('Life Flasks', 'Magic', 'Substantial Ultimate Life Flask of the Verdant'), ['Quality: +20% (augmented)', 'Recovers 1822 (augmented) Life over 3 Seconds'], 'Item Level: 65', ['{ Prefix Modifier "Substantial" (Tier: 4) }', '65(61-65)% increased Amount Recovered', '{ Suffix Modifier "of the Verdant" (Tier: 2) }', 'Gains 0.20 Charges per Second']),
  mana: text(top('Mana Flasks', 'Magic', 'Turbid Ultimate Mana Flask of the Apprentice'), ['Quality: +20% (augmented)', 'Recovers 699 (augmented) Mana over 3 Seconds'], 'Item Level: 77',
    ['{ Prefix Modifier "Turbid" (Tier: 2) \u2014 Life, Mana }', '88(85-92)% increased Mana Recovered', 'Removes 15% of Mana Recovered from Life when used', '{ Suffix Modifier "of the Apprentice" (Tier: 6) }', '17(17-15)% reduced Charges per use']),
  relic: text(top('Relics', 'Magic', 'Test Seal Relic of the Sun'), 'Item Level: 80', ['{ Prefix Modifier "Test" (Tier: 1) }', 'Monsters deal 6(6-5)% reduced Damage', '{ Suffix Modifier "of the Sun" (Tier: 1) }', '+9(8-10)% to Honour Resistance']),
  whiteRelic: text(top('Relics', 'Normal', 'Urn Relic'), 'Item Level: 45'),
  skill: text(top('Skill Gems', 'Gem', 'Spark'), ['Spell, Projectile, Lightning', 'Level: 19', 'Quality: +20% (augmented)'], 'Requires: Level 84, 80 Int', 'Sockets: G G G G G', 'A spell.'),
  geared: text(top('Skill Gems', 'Gem', 'Blasphemy'), ['Buff, Persistent, Aura', 'Level: 17 (augmented)', '14 Levels from Gem', '3 Levels from Gear'], 'Requires: Level 58'),
  vaal: text(top('Skill Gems', 'Gem', 'Spark'), ['Spell, Projectile', 'Level: 21', 'Quality: +20% (augmented)'], 'Corrupted'),
  support: text(top('Support Gems', 'Gem', 'Test Support II'), ['Support, Attack', 'Category: Test'], ['Requires: Level 65', 'Support Requirements: +5 Int'], 'Supports attacks.'),
  sword: text(top('Two Hand Swords', 'Rare', 'Greatsword'), ['Physical Damage: 81-190', 'Critical Hit Chance: 7.50%', 'Attacks per Second: 1.00'], 'Item Level: 81', ['{ Implicit Modifier \u2014 Attack }', '25% increased Melee Strike Range with this weapon'], 'Unidentified'),
  spear: text(top('Spears', 'Magic', 'Akoyan Spear'), ['Physical Damage: 37-69', 'Attacks per Second: 1.55'], 'Item Level: 81', 'Grants Skill: Spear Throw', 'Unidentified (Tier 5)'),
  lowSword: text(top('Two Hand Swords', 'Rare', 'Greatsword'), 'Item Level: 60', 'Unidentified'),
  oneUnique: text(top('Body Armours', 'Unique', 'Anchorite Garb'), ['Evasion Rating: 132', 'Energy Shield: 46'], 'Item Level: 81', 'Unidentified'),
  moreUniques: text(top('Body Armours', 'Unique', 'Knight Armour'), 'Armour: 195', 'Item Level: 81', 'Unidentified'),
  kalguur: text(top('Skill Gems', 'Gem', 'Repulsion'), ['Spell, Area', 'Level: 20'], 'Requires: Level 78'),
  kalguurSupport: text(top('Support Gems', 'Gem', 'Fist of Kalguur'), ['Support, Attack', 'Category: Test'], 'Supports attacks.'),
  quest: text(top('Quest Items', 'Quest', 'Test Letter'), 'A letter.')
};
const rates = { exalted: 1, chaos: 17.88, divine: 356.9, regal: 0.05 };
const cat = (names) => Object.fromEntries(names.map((n) => [n + ' Catalyst', { value: 20 }]));
const table = { asOf: '2026-12-28T18:08:54Z', items: Object.assign({
  'Uncut Skill Gem (Level 19)': { value: 12 }, 'Uncut Spirit Gem (Level 14)': { value: 95 }, 'Uncut Skill Gem (Level 14)': { value: 0.4 }, 'Gemcutter\'s Prism': { value: 4 }, 'Perfect Jeweller\'s Orb': { value: 100 }, Breachstone: { value: 336 }, 'Expedition Logbook': { value: 20.6 },
  'Uncut Support Gem (Level 1)': { value: 0.2 }, 'Uncut Support Gem (Level 2)': { value: 0.6 }, 'Uncut Support Gem (Level 3)': { value: 3.5 }, 'Uncut Support Gem (Level 4)': { value: 4.5 }, 'Uncut Support Gem (Level 5)': { value: 7 }
}, cat(['Flesh', 'Neural', 'Adaptive', 'Uul-Netol\'s', 'Xoph\'s', 'Tul\'s', 'Esh\'s', 'Chayula\'s', 'Carapace', 'Reaver', 'Sibilant', 'Skittering', 'Necrotic'])) };
const store = { checks: [], uniquesAsOf: '2026-12-28', uniques: { 'Test Conduit': [{ base: 'Anchorite Garb', ex: 5 }], 'Test Grasp': [{ base: 'Knight Armour', ex: 136 }], 'Test Reign': [{ base: 'Knight Armour', ex: 1 }] } };
const P = Object.fromEntries(Object.entries(T).map(([k, t]) => [k, pc.plan(t)]));
const body = (p, opt) => pc.buildQuery(p, p.picks, 'securable', opt), filters = (k) => body(P[k]).query.filters, stat = (k) => body(P[k]).query.stats;
const only = (o) => ({ filters: o });

// ---------- the search bodies ----------
same('Waystone: tier and each bonus at 90%', filters('waystone'), { type_filters: only({ category: { option: 'map.waystone' }, rarity: { option: 'nonunique' } }), map_filters: only({ map_tier: { min: 15, max: 15 }, map_bonus: { min: 76 }, map_iir: { min: 32 }, map_rare_monsters: { min: 16 }, map_magic_monsters: { min: 26 } }) });
check('Waystone: the modifiers are named and not searched', P.waystone.rest.length === 3 && !P.waystone.picks.length && P.waystone.other.mixed === 'The modifiers are not compared.', P.waystone.rest);
same('Normal Waystone: tier, rarity, not corrupted', filters('whiteStone'), { type_filters: only({ category: { option: 'map.waystone' }, rarity: { option: 'normal' } }), misc_filters: only({ corrupted: { option: 'false' } }), map_filters: only({ map_tier: { min: 15, max: 15 } }) });
check('unidentified Waystone: its tier, unidentified', filters('hiddenStone').misc_filters.filters.identified.option === 'false' && filters('hiddenStone').map_filters.filters.map_tier.max === 14 && P.hiddenStone.ok);
same('Djinn Barya: the type alone, area levels with 4 trials', [body(P.coin).query.type, filters('coin')], ['Djinn Barya', { misc_filters: only({ area_level: { min: 75, max: 80 } }) }]);
same('Inscribed Ultimatum: area level 60 to its own', [body(P.ultimatum).query.type, filters('ultimatum').misc_filters.filters.area_level], ['Inscribed Ultimatum', { min: 60, max: 72 }]);
same('Wombgift: type and item level', [body(P.banded).query.type, filters('banded')], ['Banded Wombgift', { type_filters: only({ ilvl: { min: 79 } }) }]);
same('charm: base type and its two lines', [body(P.thawing).query.type, stat('thawing')], ['Thawing Charm', [{ type: 'and', filters: [{ id: 'explicit.stat_1120862500', value: { min: 80 } }, { id: 'explicit.stat_1873752457', value: { min: 0.2 } }] }]]);
same('charm: 90% of the roll', stat('silver')[0].filters.map((f) => f.value.min), [244, 55]);
same('Normal charm: base type and item level, at most the level of the best tier', [body(P.whiteCharm).query.type, filters('whiteCharm').type_filters.filters], ['Golden Charm', { category: { option: 'flask.charm' }, rarity: { option: 'normal' }, ilvl: { min: 83 } }]);
same('life flask: either number of the recovery line', stat('life')[1], { type: 'count', value: { min: 1 }, filters: [{ id: 'explicit.stat_700317374', value: { min: 61 } }, { id: 'explicit.stat_1261982764', value: { min: 61 } }] });
same('mana flask: fewer charges per use are a value of -15 or less', stat('mana')[0].filters, [{ id: 'explicit.stat_1811130680', value: { min: 85 } }, { id: 'explicit.stat_388617051', value: { max: -15 } }]);
same('relic: base type and its lines, a reduced line as the site has it', [body(P.relic).query.type, stat('relic')[0].filters], ['Seal Relic', [{ id: 'sanctum.stat_1890519597', value: { max: -5 } }, { id: 'sanctum.stat_2287831219', value: { min: 9 } }]]);
check('Normal relic: base type and item level', body(P.whiteRelic).query.type === 'Urn Relic' && filters('whiteRelic').type_filters.filters.rarity.option === 'normal' && filters('whiteRelic').type_filters.filters.ilvl.min === 45);
same('skill gem: name, level, quality, sockets', [body(P.skill).query.type, filters('skill')], ['Spark', { misc_filters: only({ gem_level: { min: 19, max: 19 }, corrupted: { option: 'false' }, gem_sockets: { min: 5 } }), type_filters: only({ quality: { min: 20 } }) }]);
check('skill gem: levels from gear do not count', filters('geared').misc_filters.filters.gem_level.min === 14 && filters('vaal').misc_filters.filters.corrupted.option === 'true');
same('unidentified Rare: base type, item level, unidentified', [body(P.sword).query.type, filters('sword')], ['Greatsword', { type_filters: only({ category: { option: 'weapon.twosword' }, rarity: { option: 'rare' }, ilvl: { min: 81 } }), misc_filters: only({ identified: { option: 'false' } }) }]);
check('unidentified Magic: its tier too', filters('spear').misc_filters.filters.unidentified_tier.min === 5 && filters('spear').type_filters.filters.rarity.option === 'magic');
for (const k of ['lowSword', 'support', 'oneUnique', 'quest']) check(k + ': no search and a reason', !P[k].ok && P[k].reason.length > 10, P[k]);
check('these plans have no search by modifier lines', Object.values(P).every((p) => !exact.steps(p).length && !pc.exactLines(p).length));

// Every filter and stat stands in the lists of the site. data/trade-stats.json has the explicit numbers.
{
  const known = new Set(Object.values(JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'trade-stats.json'), 'utf8')).explicit).flat().map(String)), bad = [];
  for (const p of Object.values(P)) for (const k of p.picks || []) { const [, group, n] = /^(\w+)\.stat_(\d+)$/.exec(k.id); if (group === 'sanctum' ? !Object.values(op.RELIC_STATS).includes(+n) : !known.has(n)) bad.push(k.id); }
  same('every stat number is known', bad, []);
}

// ---------- the first figure, no search ----------
const fig = (k, t) => pc.firstFigure(P[k], store, rates, { table: t === undefined ? table : t });
{
  const g = fig('skill');
  check('skill gem: the cost of a new one is the upper bound, with source and date', g.ex === 12 + 16 + 100 && g.text === '7 Chaos or less' && /^poe\.ninja prices of 2026-12-28\. Cost of a new gem of this level or higher: Uncut Skill Gem \(Level 19\) 12 Ex, 4 Gemcutter's Prism 16 Ex, Perfect Jeweller's Orb 100 Ex\.$/.test(g.line), g);
  check('spirit gem: the price of an uncut spirit gem', fig('geared').ex === 95, fig('geared'));
  const low = pc.firstFigure(pc.plan(T.geared.replace('14 Levels', '8 Levels')), store, rates, { table: Object.assign({}, table, { items: Object.assign({}, table.items, { 'Uncut Spirit Gem (Level 8)': { value: 540 }, 'Uncut Spirit Gem (Level 10)': { value: 6 } }) }) });
  check('a low level: a cheaper uncut gem of a higher level counts', low.ex === 6 && /Uncut Spirit Gem \(Level 10\) 6 Ex\.$/.test(low.line), low);
  const flux = { asOf: table.asOf, items: Object.assign({ 'Thaumaturgic Flux (Level 20)': { value: 22 }, 'Uncut Skill Gem (Level 20)': { value: 1228 } }, table.items) };
  check('a Kalguuran skill gem: the gem and a Flux, no uncut gem', fig('kalguur', flux).ex === 23.5 && /the gem \(assumed\) 1\.5 Ex, Thaumaturgic Flux \(Level 20\) 22 Ex\.$/.test(fig('kalguur', flux).line) && fig('kalguur') === null, fig('kalguur', flux));
  check('a Kalguuran support gem: no uncut gem makes it, no figure', P.kalguurSupport.other.kind === 'support' && fig('kalguurSupport') === null, fig('kalguurSupport'));
  check('a corrupted gem has no such cost', fig('vaal') === null);
  check('support gem: at most the dearest uncut support gem', fig('support').text === '7 Exalted or less' && /0\.2 Ex to 7 Ex\.$/.test(fig('support').line), fig('support'));
  check('Lavish Wombgift: its average content', Math.abs(fig('lavish').ex - 563 / 164 * 20) < 0.01 && / or less$/.test(fig('lavish').text) && /3\.4 catalysts, from 164 gifts/.test(fig('lavish').line), fig('lavish'));
  check('Revelatory Wombgift: the Breachstone', fig('revelatory').text === '18 Chaos or less', fig('revelatory'));
  check('Logbook: the row of the table wins', pc.stackFigure(T.logbook, table, rates).each === 20.6 && fig('logbook').ex === 20.6);
  check('no figure without a source', ['waystone', 'coin', 'banded', 'thawing', 'life', 'relic', 'sword', 'quest'].every((k) => fig(k) === null) && ['skill', 'support', 'lavish', 'revelatory'].every((k) => fig(k, null) === null && fig(k, { items: {} }) === null));
}

// ---------- unidentified uniques ----------
{
  const one = pc.unidentifiedCard(P.oneUnique, store, rates), more = pc.unidentifiedCard(P.moreUniques, store, rates), low = pc.unidentifiedCard(P.lowSword, store, rates);
  check('one unique of the base: its price is the figure', one.kind === 'est' && one.head === 'Estimated: about 5 Exalted' && /^poe\.ninja price of Test Conduit, 2026-12-28, any roll\./.test(one.lines[0]), one);
  check('more uniques of the base: their prices, no figure', more.kind === 'none' && /^Uniques of this base: Test Grasp 136 Ex, Test Reign 1 Ex\.$/.test(more.lines[0]), more);
  check('unidentified, low item level: the reason', low.kind === 'none' && /from item level 75\.$/.test(low.lines[0]), low);
  const card = (v) => show.headOf(Object.assign({ done: true, act: cv.todoOf(v, rates) || null }, v), rates);
  check('its card: the amount to list at', card(one) === 'List at 5 Ex (estimate)', card(one));
}

// ---------- the searches, made answers ----------
const H = 3600e3;
const found = (asks, total) => ({ total, id: 'q' + total, url: 'https://www.pathofexile.com/trade2/search/poe2/Test/q' + total, at: Date.now(), listings: asks.map(([amount, currency, hours], i) => ({ id: total + '_' + i, amount, currency: currency || 'exalted', at: Date.now() - (hours == null ? 30 : hours) * H, seller: 'seller' + i, mods: [['x', 0]] })) });
const ten = (a, c) => Array.from({ length: 10 }, (_, i) => [a + (i > 4 ? 1 : 0), c]);
async function run(k, ...answers) {
  const bodies = [], v = await pc.appraise(P[k], { rates, room: () => 9, market: async (b) => { bodies.push(b); return answers[Math.min(bodies.length, answers.length) - 1]; } });
  v.bodies = bodies;
  v.card = [show.headOf(Object.assign({ done: true }, v), rates)].concat(show.lines(v.lines, rates, v));
  return v;
}
(async () => {
  let v = await run('waystone', found(ten(40), 60));
  check('Waystone, 60 listings: a price with low confidence', v.est > 30 && v.confidence === 'Low' && v.bodies.length === 1 && v.card.includes('Confidence: Low. The modifiers are not compared.') && v.card.includes('Found: 60 listings, the same tier and 4 bonuses.'), v.card);
  v = await run('waystone', found([[90]], 1), found(ten(20), 400));
  same('Waystone, one listing: the second search has tier, drop chance and item rarity', v.bodies[1].query.filters.map_filters.filters, { map_tier: { min: 15, max: 15 }, map_bonus: { min: 76 }, map_iir: { min: 32 } });
  check('Waystone, one listing: a range', v.low > 0 && v.high === 90 && v.bodies.length === 2, v.card);
  v = await run('whiteStone', found(ten(5), 10000), found([], 0));
  check('Normal Waystone, more listings than the site counts: a price', v.est > 0 && v.bodies.length === 2 && v.bodies[1].query.filters.trade_filters.filters.price.max === 5, v.card);
  v = await run('coin', found([[2], [2], [2], [3], [3], [3]], 6));
  check('Djinn Barya: under 3 Exalted Orbs it is a Skip', v.kind === 'skip' && /^Skip\. Worth about /.test(v.card[0]), v.card);
  check('Djinn Barya with a note: one listing at that price is the own one', v.rows[0].ownEx === 2 && v.rows[0].total === 5, v.rows[0].total);
  v = await run('coin', found(ten(2), 60));
  check('a large search has no own listing', v.rows[0].ownEx === null);
  v = await run('ultimatum', found(ten(30), 80));
  check('Inscribed Ultimatum: a price, not low', v.est >= 25 && v.confidence !== 'Low' && v.card.includes('Found: 80 listings, the same item type and number of trials.'), v.card);
  v = await run('banded', found(ten(9), 44));
  check('Banded Wombgift: a price', v.est >= 8 && v.card.includes('Found: 44 listings, the same item type and item level.'), v.card);
  v = await run('banded', found([], 0));
  check('no listing: no price, and the reason', v.kind === 'unknown' && v.est == null && v.head === 'No market price' && v.lines.length > 0, v);
  v = await run('thawing', found([[25]], 1), found(ten(5), 435));
  check('charm, one listing: one of its two lines next, a range', v.bodies[1].query.stats.some((g) => g.type === 'count' && g.value.min === 1 && g.filters.length === 2) && v.low > 0 && v.high === 25, v.card);
  v = await run('silver', found(ten(60), 89));
  check('charm: a price', v.est >= 55 && v.confidence !== 'Low' && v.card.includes('Found: 89 listings, both lines equal.'), v.card);
  v = await run('mana', found([], 0), found(ten(8), 90));
  check('mana flask: the wider search keeps the direction of the line', v.est > 0 && v.bodies[1].query.stats.some((g) => g.filters.some((f) => f.value && f.value.max === -15)), v.bodies[1]);
  v = await run('relic', found(ten(12), 30));
  check('relic: a price', v.est >= 10, v.card);
  v = await run('skill', found([[400]], 1), found(ten(12), 300));
  same('skill gem: the second search has name and level', v.bodies[1].query.filters, { misc_filters: only({ gem_level: { min: 19, max: 19 }, corrupted: { option: 'false' } }) });
  check('skill gem: a range between them', v.low > 0 && v.high === 400, v.card);
  v = await run('sword', found([], 0), found(ten(6), 900));
  check('unidentified, no such listing: the Normal base, low confidence, no lower bound', v.bodies[1].query.filters.type_filters.filters.rarity.option === 'normal' && !v.bodies[1].query.filters.misc_filters && v.confidence === 'Low' && !/ or more/.test(v.head) && v.card.includes('Confidence: Low. The listings are Normal items of this base.'), v.card);
  v = await run('spear', found(ten(6), 40));
  check('unidentified: a price from unidentified ones', v.est >= 5 && v.card.includes('Found: 40 listings, the same base type and item level, unidentified.'), v.card);
  v = await run('banded', { total: 0, listings: [], error: 'The trade site limit is near. Next search in 40 seconds.' });
  check('the site limit: no price, and the time of the next search', v.est == null && v.lines.some((l) => /Next search in 40 seconds/.test(l)), v.lines);

  // The switch: no search, the table figure or the reason.
  op.OTHER_SEARCH.on = false;
  check('OTHER_SEARCH off: a Waystone still has its search', op.OTHER_SEARCH.kinds.join() === 'waystone' && pc.plan(T.waystone).ok === true);
  op.OTHER_SEARCH.kinds = [];
  const off = Object.fromEntries(Object.entries(T).map(([k, t]) => [k, pc.plan(t)]));
  op.OTHER_SEARCH.on = true;
  op.OTHER_SEARCH.kinds = ['waystone'];
  check('OTHER_SEARCH off: no plan has a search', Object.values(off).every((p) => !p.ok && p.reason), Object.keys(off).filter((k) => off[k].ok));
  check('OTHER_SEARCH off: the table figure stays', pc.firstFigure(off.skill, store, rates, { table }).ex === 128 && pc.firstFigure(off.lavish, store, rates, { table }).ex > 60);
  check('OTHER_SEARCH off: an unidentified item has its card with the reason', pc.unidentifiedCard(off.sword, store, rates).lines[0] === op.NO_SEARCH);

  // Every item of a log: a search, a table row, a figure or a reason.
  const log = process.argv[2];
  if (log) {
    const texts = [...new Set(fs.readFileSync(log, 'utf8').replace(/\r/g, '').split(/^=====.*$/m).map((t) => t.trim()).filter((t) => /^Rarity: /m.test(t)))], out = [];
    for (const t of texts) { const p = pc.plan(t); if (!p.ok && !p.reason) out.push(t.split('\n')[2]); }
    check('every item of the log has a search or a reason (' + texts.length + ')', !out.length, out);
  }
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
