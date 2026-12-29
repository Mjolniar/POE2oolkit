'use strict';
// Offline test for the valuation method of 1.0.52 (src/priceCheck.js, src/itemValue.js). No trade site request.
// Run: node scripts/test-valuation.js
const pc = require('../src/priceCheck');
const iv = require('../src/itemValue');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const rates = { exalted: 1, divine: 300, chaos: 12.5 };
const item = (cls, rarity, name, base, ilvl, mods, more) => ['Item Class: ' + cls, 'Rarity: ' + rarity, name].concat(base ? [base] : [], ['--------', 'Item Level: ' + ilvl, '--------'], more || [], mods).join('\n');
const ids = (p) => p.picks.map((k) => k.id);
const filters = (q) => q.query.filters.type_filters.filters;
// Expected figures since 2026-12-28. v.est is the amount of the day price: 0.95 x the second lowest ask after the
// comparison, rounded down to a whole amount (src/sellPrice.js). The figure before that date was the group price or the
// fourth lowest compared ask. It is the slow sale level now (v.slow), and it is null within 10% of the day price.
// Heads name whole amounts in the currency of the listings. Fewer than four sellers give no day price.

// 1. Weights: lines that carry the price in the comparison table are searched.
check('ring: increased fire damage is searched', pc.weigh('#% increased fire damage', 'jewellery').weight >= 2);
// Quiver lines. Bow Skills damage is a lead line on a quiver and no searched line on other items.
check('quiver: Bow Skills damage is a lead line', pc.weigh('#% increased damage with bow skills', 'quiver').weight === 3 && pc.weigh('#% increased damage with bow skills', 'jewellery').weight === 1 && iv.valueRule('#% increased damage with bow skills', 'quiver').key === 'bowdmg');
check('quiver: critical lines for attacks and the additional projectile line are searched', pc.weigh('#% increased critical hit chance for attacks', 'quiver').weight === 2 && pc.weigh('#% increased critical damage bonus for attack damage', 'quiver').weight >= 2 && pc.weigh('bow attacks have #% surpassing chance to fire an additional projectile', 'quiver').weight === 3);
{
  const quiver = ['Item Class: Quivers', 'Rarity: Rare', 'Apocalypse Spear', 'Visceral Quiver', '--------', 'Item Level: 82', '--------', '{ Implicit Modifier }', '20(20-30)% increased Critical Hit Chance for Attacks', '--------',
    '{ Prefix Modifier "Impaling" (Tier: 1) }', '41(41-45)% increased Damage with Bow Skills', '{ Crafted Prefix Modifier "Hunter\'s" (Tier: 3) }', '+258(237-346) to Accuracy Rating',
    '{ Suffix Modifier "of the Archer" (Tier: 1) }', '+1 to Level of all Projectile Skills', '{ Suffix Modifier "of Mastery" (Tier: 2) }', '12(11-13)% increased Attack Speed'].join('\n');
  const qp = pc.plan(quiver);
  check('quiver: Bow Skills damage, Projectile Skills and attack speed are searched together', ['explicit.stat_1241625305', 'explicit.stat_1202301673', 'explicit.stat_681332047'].every((id) => qp.picks.some((k) => k.id === id && k.weight === 3)) && qp.picks.find((k) => k.id === 'explicit.stat_1241625305').min === 41 && !qp.rest.some((r) => /Bow Skills/.test(r.label)), qp.picks.map((k) => k.id + ':' + k.min).join(' ') + ' | ' + qp.rest.map((r) => r.label).join('; '));
}
check('ring: added damage to attacks is weight 3', pc.weigh('adds # to # cold damage to attacks', 'jewellery').weight === 3);
check('amulet: increased maximum life is weight 3', pc.weigh('#% increased maximum life', 'jewellery').weight === 3);
check('jewel: a listed low line is searched', pc.weigh('#% increased evasion rating', 'jewel').weight === 2);
check('light radius: searched on rings and amulets, left out elsewhere', pc.weigh('#% increased light radius', 'jewellery').weight === 2 && pc.weigh('#% increased light radius', 'armour').weight === 0);
check('rarity is a lead line', pc.weigh('#% increased rarity of items found', 'armour').weight === 3 && iv.valueRule('#% increased rarity of items found', 'jewellery').w === 6);

// 2. Fractured lines are searched as fractured.
let p = pc.plan(item('Rings', 'Rare', 'Test Loop', 'Gold Ring', 79, [
  '{ Fractured Prefix Modifier "Glaciated" (Tier: 3) \u2014 Damage, Elemental, Cold, Attack }', 'Adds 14(14-15) to 22(22-24) Cold damage to Attacks',
  '{ Fractured Prefix Modifier "Annealed" (Tier: 4) \u2014 Damage, Physical, Attack }', 'Adds 8(6-10) to 13(12-17) Physical Damage to Attacks',
  '{ Prefix Modifier "Volcanic" (Tier: 2) \u2014 Damage, Elemental, Fire }', '34(29-34)% increased Fire Damage',
  '{ Suffix Modifier "of the Maelstrom" (Tier: 3) \u2014 Elemental, Lightning, Resistance }', '+34(31-35)% to Lightning Resistance',
  '{ Suffix Modifier "of the Polar Bear" (Tier: 3) \u2014 Elemental, Cold, Resistance }', '+31(31-35)% to Cold Resistance',
  '{ Suffix Modifier "of Kindling" (Tier: 2) \u2014 Mana }', '13(13-17)% increased Mana Regeneration Rate', '10% increased Light Radius',
  '--------', 'Fractured Item']));
const fr = p.picks.filter((k) => k.fractured);
check('fractured ring: both fractured lines searched by fractured id', fr.length === 2 && fr.every((k) => /^fractured\.stat_\d+$/.test(k.id) && !k.alt), p.picks.map((k) => k.label).join('; '));
check('fractured ring: fire damage and resistance searched', ids(p).includes('pseudo.pseudo_total_elemental_resistance') && p.picks.some((k) => /Fire Damage/.test(k.label)));
check('full ring: no open slot filter', !p.picks.some((k) => k.open));

// 3. A Magic item is compared with Magic items.
p = pc.plan(item('Rings', 'Magic', 'Vile Gold Ring of Archaeology', '', 83, [
  '{ Prefix Modifier "Vile" (Tier: 1) \u2014 Damage, Chaos }', '38(35-40)% increased Chaos Damage',
  '{ Suffix Modifier "of Archaeology" (Tier: 1) }', '18(15-18)% increased Rarity of Items found']));
let q = pc.buildQuery(p, p.picks, 'securable');
check('Magic ring: both lines searched among Magic items', p.picks.length === 2 && filters(q).rarity.option === 'magic', p.picks.map((k) => k.label).join('; '));

// 4. A Normal item of a high item level is searched by base type and item level.
p = pc.plan(item('Rings', 'Normal', 'Pearl Ring', '', 83, []));
q = pc.buildQuery(p, p.picks, 'securable');
check('Normal ring, item level 83: base search', p.baseOnly && q.query.type === 'Pearl Ring' && filters(q).rarity.option === 'normal' && filters(q).ilvl.min === 82, JSON.stringify(filters(q)));
p = pc.plan(item('Rings', 'Normal', 'Pearl Ring', '', 60, []));
check('Normal ring, item level 60: no search', !p.baseOnly && !p.picks.length);

// 4b. A Magic item of a high item level with no valued modifier is searched as a base.
p = pc.plan(item('Rings', 'Magic', 'Phased Prismatic Ring of the Panther', '', 82, [
  '{ Prefix Modifier "Phased" (Tier: 4) \u2014 Defences }', '+140(124-151) to Evasion Rating',
  '{ Suffix Modifier "of the Panther" (Tier: 4) \u2014 Attribute }', '+22(21-24) to Dexterity']));
q = pc.buildQuery(p, p.picks, 'securable');
check('Magic ring with low lines, item level 82: base search among Magic items', p.baseOnly && q.query.type === 'Prismatic Ring' && filters(q).rarity.option === 'magic' && filters(q).ilvl.min === 82, JSON.stringify([q.query.type, filters(q)]));
p = pc.plan(item('Rings', 'Magic', 'Prismatic Ring of Enveloping', '', 82, ['{ Suffix Modifier "of Enveloping" (Tier: 3) \u2014 Mana }', 'Gain 13(10-15) Mana per enemy killed']));
check('Magic ring with a suffix only: base type read from the name', p.baseOnly && p.baseType === 'Prismatic Ring', p.baseType);

// 5. Crafting base: open slots are searched when the item has a strong line.
p = pc.plan(item('Amulets', 'Rare', 'Test Collar', 'Gold Amulet', 82, [
  '{ Prefix Modifier "Thirsting" (Tier: 1) \u2014 Spirit }', '+50(45-50) to Spirit',
  '{ Suffix Modifier "of War" (Tier: 1) \u2014 Attack }', '+3 to Level of all Melee Skills']));
const op = p.picks.find((k) => k.id === 'pseudo.pseudo_number_of_empty_prefix_mods');
const os = p.picks.find((k) => k.id === 'pseudo.pseudo_number_of_empty_suffix_mods');
check('amulet with two tier 1 lines: 2 open prefixes and 2 open suffixes searched', !!op && op.min === 2 && !!os && os.min === 2, p.picks.map((k) => k.label).join('; '));
check('amulet crafting base at item level 82: item level is not searched', !p.ilvlMin && !p.baseOnly && !filters(pc.buildQuery(p, p.picks, 'securable')).ilvl);
p = pc.plan(item('Amulets', 'Rare', 'Test Collar', 'Gold Amulet', 82, [
  '{ Prefix Modifier "Stout" (Tier: 6) \u2014 Life }', '+40(40-49) to maximum Life',
  '{ Suffix Modifier "of the Lynx" (Tier: 6) \u2014 Attribute }', '+12(9-12) to Dexterity']));
check('amulet with low lines: open slots are not searched', !p.picks.some((k) => k.open));

// 6. Group price: the first three close asks.
const lv = (a) => pc.lowLevel(a);
check('group price skips single low asks', lv([62, 112, 187, 250, 262, 301, 301, 301, 301, 301]) === 250 && lv([50, 125, 125, 301, 301, 301, 301, 301, 602, 602]) === 125 && lv([1806, 2107, 2107, 2107]) === 2107 && lv([25, 25, 37, 41, 62, 301]) === 25 && lv([1, 1, 1, 5, 5]) === 1);
check('group price: at most two low asks are passed over, a quarter of a longer list', lv([17, 20, 30, 52, 54, 55, 60, 60, 60, 60]) === 30 && lv([1, 3, 9, 27, 81, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]) === 100);
check('group price with no close asks', lv([10, 30, 100]) === 30 && lv([7]) === 7 && lv([]) === null);

// 7. A full group of 5 to 19 listings gives an estimate and is named as one.
const jewel = item('Jewels', 'Rare', 'Test Scar', 'Emerald', 81, [
  '{ Prefix Modifier "Shanking" (Tier: 1) \u2014 Physical }', '9(8-12)% increased Impale Magnitude',
  '{ Prefix Modifier "Spearheaded" (Tier: 1) \u2014 Damage, Attack }', '12(9-12)% increased Damage with Spears',
  '{ Suffix Modifier "of Scavenging" (Tier: 1) }', '10(6-10)% increased Cooldown Recovery Rate for throwing Traps']);
p = pc.plan(jewel);
const asks = (list, total) => ({ total, listings: list.map((ex) => ({ amount: ex, currency: 'exalted' })) });
let v = pc.verdict(p, [pc.readRow('full', asks([25, 25, 37.5, 41, 62.5, 301, 602, 903, 903], 9), rates, pc.DEPTH)], rates);
check('9 full matches: estimate from their asks', v.basis === 'thin' && v.est === 23 && Math.abs(v.day - 23.75) < 1e-9 && v.slow === null && v.head === 'Sell in a day: 23 Exalted' && v.confidence === 'Low' && v.lines[0] === 'Confidence: Low. The middle ask is 2.6 times the day price.' && v.lines.includes('Counts: 9 sellers read, 9 comparable, 9 listings.'), v.head + ' | ' + v.lines.join(' / ')); // 0.95 x the second ask of 25 Ex. The group price of 25 Ex is within 10%
v = pc.verdict(p, [pc.readRow('full', asks([25, 60], 2), rates, pc.DEPTH), pc.readRow('relaxed', asks([1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 1755), rates, pc.DEPTH, { k: 3 })], rates);
// Since 2026-12-28 one or two asks set no figure and no range. The figure is the wider group's, and the asks have their own line.
check('2 full matches far above a deep wider group: both levels, the figure is at most 5 times the level', v.basis === 'relaxed' && v.head === 'Estimated: 1 Ex to 25 Ex' && v.confidence === 'Low' && v.kind === 'ex' && v.day === null && v.low === 1 && v.high === 25 && v.est === 5 && v.amount.note === '~b/o 5 exalted' && v.todo.text === 'List at 5 Exalted. Lower it after a day. Lowest: 1 Ex.' && v.lines[0] === 'First ask: 5 Exalted. Lower it after a day. Lowest: 1 Ex.' && v.lines[1] === 'Confidence: Low. The cheapest exact match asks 25 times the level of this group.' && v.lines.some((l) => /^Exact match: 2 listings, asking 25 Ex, 60 Ex\./.test(l)) && v.lines.some((l) => /The group also holds listings that lack one or more of them\.$/.test(l)), v.head + ' | ' + v.lines.join(' / '));
v = pc.verdict(p, [pc.readRow('full', asks([25, 30, 60], 3), rates, pc.DEPTH), pc.readRow('relaxed', asks([1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 1755), rates, pc.DEPTH, { k: 3 })], rates);
check('3 full matches far above a deep wider group: the cheapest full match is the figure', v.basis === 'few' && v.head === 'Estimated from 3 listings: about 2 Chaos' && v.est === 25 && v.day === null && v.amount.note === '~b/o 2 chaos' && v.low == null, v.head); // three sellers: the cheapest ask, as a whole amount
v = pc.verdict(p, [pc.readRow('full', asks([25, 60], 2), rates, pc.DEPTH), pc.readRow('relaxed', asks([20, 20, 22, 22, 25, 25, 30, 30, 30, 30], 400), rates, pc.DEPTH, { k: 3 })], rates);
check('2 full matches near a deep wider group: lower bound', v.basis === 'relaxed' && v.head === 'Sell in a day: 19 Exalted or more', v.head); // 0.95 x the second ask of 20 Ex

// 8. The figure does not fall under the price of a group the item belongs to.
const mace = ['Item Class: One Hand Maces', 'Rarity: Rare', 'Test Burst', 'Flanged Mace', '--------', 'Physical Damage: 48-72', 'Cold Damage: 17-32 (cold)', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.45', '--------', 'Item Level: 83', '--------',
  '{ Prefix Modifier "Freezing" (Tier: 6) \u2014 Damage, Elemental, Cold, Attack }', 'Adds 17(17-20) to 32(26-32) Cold Damage',
  '{ Suffix Modifier "of War" (Tier: 1) \u2014 Attack }', '+4 to Level of all Melee Skills'].join('\n');
p = pc.plan(mace);
const strong = { total: 851, listings: [1806, 2107, 2107, 2107, 2107, 2107, 2107, 2107, 2408, 2408].map((ex, i) => ({ amount: ex, currency: 'exalted', at: Date.now() - 3600e3, dps: 233, seller: 's' + i, sockets: 0, corrupted: false, mods: [['+4 to Level of all Melee Skills', 1], ['120% increased Physical Damage', 3]] })) };
v = pc.verdict(p, [pc.readRow('full', strong, rates, pc.DEPTH)], rates);
// The slow sale level is the figure of before: 5% under the second cheapest stronger listing. The day price reads each
// ask after the comparison. Every seller is stronger by the largest factor, 1.35, so the second ask counts at 1561 Ex.
// The stand-in listings ask in Exalted Orbs, so the amount does too.
check('mace under stronger sellers: just under the second cheapest stronger listing', v.basis === 'full' && Math.abs(v.slow - 2107 * 0.95) < 1 && Math.abs(v.day - 2107 / 1.35 * 0.95) < 1 && v.head === 'Sell in a day: 1482 Exalted' && v.kind === 'div' && v.lines.some((l) => /^Cap: Two listings as good or better/.test(l)), v.head);

// 9. Base type: a ring whose implicit carries price is searched on its base type. Other bases are not.
const goldRare = item('Rings', 'Rare', 'Test Nail', 'Gold Ring', 80, [
  '{ Implicit Modifier }', '14(6-15)% increased Rarity of Items found',
  '{ Prefix Modifier "Striking" (Tier: 2) \u2014 Damage, Elemental, Lightning }', '33(29-34)% increased Lightning Damage',
  '{ Prefix Modifier "Hoarder\'s" (Tier: 1) }', '16(16-19)% increased Rarity of Items found',
  '{ Suffix Modifier "of the Jaguar" (Tier: 2) \u2014 Attribute }', '+30(28-30) to Dexterity',
  '{ Suffix Modifier "of the Ice" (Tier: 2) \u2014 Elemental, Cold, Resistance }', '+40(36-40)% to Cold Resistance',
  '{ Suffix Modifier "of Archaeology" (Tier: 1) }', '16(15-18)% increased Rarity of Items found',
  '--------', 'Note: ~b/o 10 divine']);
p = pc.plan(goldRare);
q = pc.buildQuery(p, p.picks, 'securable');
check('Gold Ring: base type is searched', p.baseType === 'Gold Ring' && q.query.type === 'Gold Ring' && !p.baseOnly && !pc.buildQuery(p, p.picks, 'securable', { anyBase: true }).query.type, p.baseType);
p = pc.plan(goldRare.replace('Gold Ring', 'Ruby Ring').replace('14(6-15)% increased Rarity of Items found', '+25(20-30)% to Fire Resistance'));
check('Ruby Ring: no base type filter', !p.baseType && !pc.buildQuery(p, p.picks, 'securable').query.type, p.baseType);
p = pc.plan(item('Rings', 'Magic', 'Vile Gold Ring of Archaeology', '', 83, [
  '{ Implicit Modifier }', '7(6-15)% increased Rarity of Items found',
  '{ Prefix Modifier "Vile" (Tier: 1) \u2014 Damage, Chaos }', '38(35-40)% increased Chaos Damage',
  '{ Suffix Modifier "of Archaeology" (Tier: 1) }', '18(15-18)% increased Rarity of Items found']));
q = pc.buildQuery(p, p.picks, 'securable');
check('Magic Gold Ring, item level 83: base type and Magic searched, item level left out', q.query.type === 'Gold Ring' && filters(q).rarity.option === 'magic' && !filters(q).ilvl && !p.baseOnly, JSON.stringify([q.query.type, filters(q)]));
// 9b. A Radiance ring: fire damage and Light Radius are lead lines. A wider search keeps the lead lines.
p = pc.plan(item('Rings', 'Rare', 'Test Hold', 'Gold Ring', 79, [
  '{ Implicit Modifier }', '14(6-15)% increased Rarity of Items found',
  '{ Prefix Modifier "Blasting" (Tier: 1) \u2014 Damage, Elemental, Fire }', '40(35-40)% increased Fire Damage',
  '{ Prefix Modifier "Fecund" (Tier: 1) \u2014 Life }', '+137(130-149) to maximum Life',
  '{ Suffix Modifier "of Archaeology" (Tier: 1) }', '15(15-18)% increased Rarity of Items found',
  '{ Suffix Modifier "of the Volcano" (Tier: 3) \u2014 Elemental, Fire, Resistance }', '+30(26-30)% to Fire Resistance',
  '{ Suffix Modifier "of Shining" (Tier: 1) \u2014 Mana }', '18(18-22)% increased Mana Regeneration Rate', '15% increased Light Radius']));
const lightPick = p.picks.find((k) => /light radius/i.test(k.label));
const firePick = p.picks.find((k) => /fire damage/i.test(k.label));
check('Radiance ring: Light Radius and fire damage are searched as lead lines', !!lightPick && lightPick.weight === 3 && !!firePick && firePick.weight === 3, p.picks.map((k) => k.label + ' w' + k.weight).join('; '));
let loose = pc.loosen(p.picks, 1);
check('one line out: the weight 2 line leaves first, every lead line stays', loose.lead.length === p.picks.length - 1 && loose.leadMin === loose.lead.length && loose.rest.length === 1 && /resistance/i.test(loose.rest[0].label) && loose.min === 0, loose.lead.map((k) => k.label).join('; ') + ' | ' + loose.rest.map((k) => k.label).join('; '));
const groups = (body) => body.query.stats.filter((x) => x.type === 'count' && x.filters.length > 2);
q = pc.buildQuery(p, p.picks, 'securable', { loose });
check('one line out: no "at least" group', !groups(q).length, JSON.stringify(q.query.stats).slice(0, 300));
loose = pc.loosen(p.picks, 2);
q = pc.buildQuery(p, p.picks, 'securable', { loose });
check('two lines out: lead lines of nearly the same points stand for each other, one of them can be missing', loose.gone.length === 0 && loose.min === 0 && loose.lead.length === p.picks.length - 1 && loose.leadMin === loose.lead.length - 1 && groups(q).length === 1 && groups(q)[0].value.min === loose.leadMin, JSON.stringify(q.query.stats).slice(0, 300));
p = pc.plan(goldRare);
loose = pc.loosen(p.picks, 1);
check('Gold Ring with double rarity: the wider search keeps rarity', loose.lead.length === 1 && loose.leadMin === 1 && /rarity/i.test(loose.lead[0].label) && loose.min === loose.rest.length - 1, loose.lead.map((k) => k.label).join('; ') + ' | min ' + loose.min + ' of ' + loose.rest.length);

// 10. The whole check with a stand-in market: the item's own listing is left out, and looser searches run in order.
const ownMods = [['33% increased Lightning Damage', 2], ['16% increased Rarity of Items found', 1], ['+30 to Dexterity', 2], ['+40% to Cold Resistance', 2], ['16% increased Rarity of Items found', 1]];
const other = (ex, i) => ({ amount: ex, currency: 'exalted', at: Date.now() - 3600e3, dps: 0, seller: 's' + i, sockets: 0, corrupted: false, mods: [['34% increased Lightning Damage', 2], ['35% increased Rarity of Items found', 1], ['+30 to Dexterity', 2], ['+40% to Cold Resistance', 2], ['+' + (90 + i) + ' to maximum Life', 3]] });
const mine = { amount: 10, currency: 'divine', at: Date.now() - 3600e3, dps: 0, seller: 'me', sockets: 0, corrupted: false, mods: ownMods };
(async () => {
  p = pc.plan(goldRare);
  let calls = [];
  const kindOf = (body) => (body.query.stats.some((x) => x.type === 'count' && x.value.min > 1) ? 'fewer' : body.query.type ? 'base' : 'any base');
  let market = async (body) => { calls.push(kindOf(body)); return kindOf(body) === 'base' ? { total: 3, listings: [other(900, 1), mine, other(1500, 2)] } : { total: 60, listings: [300, 320, 330, 340, 350, 360, 370, 380, 390, 400].map(other) }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 5 });
  check('own listing is left out of the exact matches', v.rows[0].ownEx === 3000 && v.rows[0].total === 2 && v.rows[0].ex.join() === '900,1500' && v.lines.some((l) => /^This item's own listing: 10 Divine\. It is left out\.$/.test(l)), JSON.stringify([v.rows[0].ownEx, v.rows[0].ex]));
  // Three searched lines or more: the same lines on any base run before fewer lines on the base.
  // Both exact asks are better than the item: a third of the way from 252 to 900 Exalted Orbs on a log scale is 385.
check('thin base group: the same modifiers on any base run next; the two exact asks are named', calls.join() === 'base,any base' && v.basis === 'anybase' && v.head === 'Estimated: 252 Ex to 3 Divine' && Math.round(v.est) === 385 && v.lines.some((l) => /^Basis: 60 listings match all 4 searched modifiers on any base type/.test(l)) && v.lines.some((l) => /^Exact match: 2 listings, asking 3 Divine, 5 Divine\./.test(l)), calls.join() + ' | ' + v.head + ' | ' + v.lines.join(' / '));
  calls = [];
  market = async (body) => { calls.push(kindOf(body)); return kindOf(body) === 'fewer' && calls.filter((c) => c === 'fewer').length === 1 ? { total: 4, listings: [other(700, 1), other(800, 2), other(900, 3), mine] } : { total: 1, listings: [mine] }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 5 });
  // Three sellers give no day price. The figure is the group price, 800 Ex. The stand-in listings ask in Exalted Orbs.
  check('three asks in the nearest group: it is the lower bound and the searches stop', calls.join() === 'base,any base,fewer' && v.basis === 'relaxed' && v.head === 'Estimated from 3 listings: 800 Exalted or more' && v.est === 800 && v.day === null && v.lines.some((l) => /^Basis: 3 listings have Rarity of Items found; at least \d of \d/.test(l)) && v.lines.some((l) => /^This item has every searched modifier/.test(l)) && v.lines.some((l) => /^Exact match: no other listing\.$/.test(l)), calls.join() + ' | ' + v.head + ' | ' + v.lines.join(' / '));
  // Ten sellers of the wider group, each stronger than the item: the group price is no lower bound.
  const strongOne = (ex, i) => ({ amount: ex, currency: 'exalted', at: Date.now() - 3600e3, dps: 0, seller: 't' + i, sockets: 0, corrupted: false, mods: [['34% increased Lightning Damage', 2], ['19% increased Rarity of Items found', 1], ['+30 to Dexterity', 2], ['+40% to Cold Resistance', 2], ['19% increased Rarity of Items found', 1], ['+' + (150 + i) + ' to maximum Life', 1], ['+40% to Fire Resistance', 1]] });
  market = async (body) => (kindOf(body) === 'fewer' ? { total: 30, listings: [12000, 16200, 16500, 18000, 24000, 24000, 30000, 42000, 57000, 75000].map(strongOne) } : { total: 1, listings: [mine] });
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 5 });
  check('wider group, every seller stronger: no "or more", the figure is under the group price', v.basis === 'relaxed' && !/or more/.test(v.head) && v.est < 16200 && v.lines.some((l) => /^Sellers: 10 of the 10 sellers read are stronger/.test(l)) && !v.lines.some((l) => /^Floor:/.test(l)), v.head + ' | ' + v.est + ' | ' + v.lines.join(' / '));
  // The day price is the headline now, so the "Quick sale" line is gone. The older figure is the "Slow sale" line.
  check('slow sale: the older figure is the first line, the day price is the head', v.slow > v.day * 1.1 && v.est <= v.day * 1.0001 && v.head === 'Sell in a day: ' + v.amount.text && v.lines[0] === 'Slow sale: ' + v.sell.slowAmount.text && v.lines[1] === 'Confidence: Low. The middle ask is 2.1 times the day price.' && /^Basis: /.test(v.lines[2]) && v.quick === undefined && !v.lines.some((l) => /^Quick sale/.test(l)), v.head + ' | ' + v.lines.slice(0, 3).join(' | '));
  calls = [];
  market = async (body) => { calls.push(kindOf(body)); return kindOf(body) === 'any base' ? { total: 40, listings: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190].map(other) } : { total: 1, listings: [mine] }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  // Every listing of that group has Life beside the four lines and is stronger, so the figure is the compared level with no "or more".
check('no listing on the base: the any-base group gives the figure', calls.join() === 'base,any base' && v.basis === 'anybase' && v.head === 'Sell in a day: 77 Exalted' && v.lines.some((l) => /on any base type/.test(l)), calls.join() + ' | ' + v.head);
  calls = [];
  const far = [other(300, 1), other(310, 2), other(320, 3), other(330, 4), other(340, 5), other(350, 6), other(360, 7), other(370, 8), other(380, 9), other(390, 10)];
  market = async (body) => { calls.push(kindOf(body)); return calls.length === 2 ? { total: 3, listings: [other(6000, 1), other(18000, 2), mine] } : kindOf(body) === 'fewer' ? { total: 91, listings: far } : { total: 1, listings: [mine] }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('two asks in the nearest group and a deep wider group: the nearest group gives the figure', calls.join() === 'base,any base,fewer' && v.basis === 'anybase' && v.head === 'Estimated from 2 listings: 20 Divine or more' && v.est === 6000 && v.day === null && v.lines.some((l) => /^Wider: 91 listings/.test(l)), calls.join() + ' | ' + v.head + ' | ' + v.lines.join(' / '));
  // A listing with the price of the item's note and one line that reads differently is still the item's own.
  const near = Object.assign({}, mine, { mods: ownMods.slice(0, 4).concat([['32% increased Rarity of Items found', 1]]).slice(0, 5) });
  const row = pc.readRow('full', { total: 2, listings: [other(900, 1), near] }, rates, pc.DEPTH, null, pc.ownTest(p, rates));
  check('own listing found by its note price', row.ownEx === 3000 && row.total === 1, String(row.ownEx));
  // 11. Exceptional items: more rune sockets than the item class has otherwise, or quality over 20%.
  // The dagger is the item of 2026-12-25 in the capture log. The asks are the trade site's on that day, in Chaos.
  const ask = (amount, currency, sockets) => ({ amount, currency, at: Date.now() - 3600e3, mods: [], seller: 's' + amount + currency + sockets, sockets, corrupted: false });
  const dagger = ['Item Class: Daggers', 'Rarity: Normal', 'Exceptional Cinquedea', '--------', 'Physical Damage: 15-45', 'Critical Hit Chance: 15.00%', 'Attacks per Second: 1.75', '--------', 'Requires: Level 61', '--------', 'Sockets: S S ', '--------', 'Item Level: 81', '--------', '{ Implicit Modifier }', 'Extracts an additional Impale on Hit'].join('\n');
  p = pc.plan(dagger);
  q = pc.buildQuery(p, p.picks, 'securable');
  check('exceptional base: the word is left out of the base type', p.ok && p.item.base === 'Cinquedea' && p.baseType === 'Cinquedea' && q.query.type === 'Cinquedea', p.baseType);
  check('exceptional base: Normal, item level and two sockets are filters', p.baseOnly && filters(q).rarity.option === 'normal' && filters(q).ilvl.min === 81 && q.query.filters.equipment_filters.filters.rune_sockets.min === 2 && !filters(q).quality, JSON.stringify(q.query.filters));
  calls.length = 0;
  market = async (body) => { calls.push(JSON.stringify(body.query.filters)); return { total: 658, listings: [4, 5, 5, 5, 5, 6, 6, 6, 6].map((c) => ask(c, 'chaos', 2)).concat([ask(70, 'exalted', 2)]) }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('exceptional base: the figure is the price of its own group', calls.length === 1 && v.basis === 'full' && v.est >= 50 && v.est <= 75 && v.lines.some((l) => /match the base type, 2 rune sockets or more and item level/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  // A plain base of a low item level is still left out. An Exceptional one of the same level is searched.
  const low = (name, sockets) => ['Item Class: Daggers', 'Rarity: Normal', name, '--------', 'Sockets: ' + sockets, '--------', 'Item Level: 60'].join('\n');
  check('plain base of item level 60: no search', !pc.plan(low('Cinquedea', 'S ')).baseOnly && !pc.plan(low('Cinquedea', 'S ')).exc);
  p = pc.plan(low('Exceptional Cinquedea', 'S S '));
  q = pc.buildQuery(p, p.picks, 'securable');
  check('exceptional base of item level 60: searched at its item level', p.baseOnly && filters(q).ilvl.min === 60 && q.query.filters.equipment_filters.filters.rune_sockets.min === 2);
  // Quality over 20% on a crafting base is a filter. Sockets within the class limit are not.
  p = pc.plan(['Item Class: Body Armours', 'Rarity: Normal', 'Exceptional Vaal Cuirass', '--------', 'Quality: +28%', 'Armour: 500', '--------', 'Sockets: S S ', '--------', 'Item Level: 82'].join('\n'));
  q = pc.buildQuery(p, p.picks, 'securable');
  check('exceptional quality: quality is a filter, two sockets on a body armour are not', p.baseOnly && p.exc.quality === 28 && !p.exc.sockets && filters(q).quality.min === 28 && !q.query.filters.equipment_filters && q.query.type === 'Vaal Cuirass', JSON.stringify(q.query.filters));
  check('socket limits by item class', pc.socketCap('Body Armours') === 2 && pc.socketCap('Two Hand Swords') === 2 && pc.socketCap('Daggers') === 1 && pc.socketCap('Rings') === 0);
  // A Rare item with a third socket: the full search asks for three sockets, the wider searches leave the count out.
  const armour = (sockets) => item('Body Armours', 'Rare', 'Test Shell', 'Vaal Cuirass', 80, [
    '{ Prefix Modifier "Prime" (Tier: 1) \u2014 Life }', '+190(175-189) to maximum Life',
    '{ Suffix Modifier "of the Rainbow" (Tier: 2) \u2014 Elemental, Resistance }', '+15(13-15)% to all Elemental Resistances',
    '{ Suffix Modifier "of Tzteosh" (Tier: 1) \u2014 Elemental, Fire, Resistance }', '+44(41-45)% to Fire Resistance',
    '{ Prefix Modifier "Unassailable" (Tier: 2) \u2014 Defences }', '95(92-100)% increased Armour'], ['Sockets: ' + sockets, '--------']);
  p = pc.plan(armour('S S S '));
  const plainArmour = pc.plan(armour('S S '));
  q = pc.buildQuery(p, p.picks, 'securable');
  check('rare with a third socket: sockets are a filter of the full search', p.picks.length >= 2 && p.exc && p.exc.sockets === 3 && !p.exc.quality && q.query.filters.equipment_filters.filters.rune_sockets.min === 3, JSON.stringify(p.exc));
  check('rare with two sockets: the search is unchanged', !plainArmour.exc && JSON.stringify(pc.buildQuery(plainArmour, plainArmour.picks, 'securable')) === JSON.stringify(pc.buildQuery(p, p.picks, 'securable', { anySockets: true })));
  calls.length = 0;
  const withMods = (ex, sockets) => ({ amount: ex, currency: 'exalted', at: Date.now() - 3600e3, mods: [['+180 to maximum Life', 1], ['+14% to all Elemental Resistances', 2], ['+42% to Fire Resistance', 1], ['93% increased Armour', 2]], seller: 'w' + ex, sockets, corrupted: false });
  market = async (body) => { const eq = body.query.filters.equipment_filters; calls.push(eq ? 'sockets' : 'any'); return eq ? { total: 0, listings: [] } : { total: 40, listings: [100, 105, 110, 120, 130, 140, 150, 160, 170, 180].map((x) => withMods(x, 2)) }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('rare with a third socket: no exact listing, the same search with any sockets is the lower bound', calls.join(',') === 'sockets,any' && v.basis === 'anysockets' && / or more$/.test(v.head) && v.est >= 100 && v.lines.some((l) => /with any number of rune sockets/.test(l)) && v.lines.some((l) => /^This item has 3 rune sockets/.test(l)), calls.join(',') + ' | ' + v.head + ' | ' + v.lines.join(' | '));
  // A unique with a third socket: the unique with three sockets first, then the unique with any socket count.
  p = pc.plan(['Item Class: Body Armours', 'Rarity: Unique', 'Test Unique', 'Vaal Cuirass', '--------', 'Sockets: S S S ', '--------', 'Item Level: 80'].join('\n'));
  q = pc.buildQuery(p, [], 'securable');
  calls.length = 0;
  market = async (body) => { const eq = body.query.filters.equipment_filters; calls.push(eq ? 'sockets' : 'any'); return eq ? { total: 1, listings: [ask(900, 'exalted', 3)] } : { total: 30, listings: [200, 210, 220, 230, 240, 250, 260, 270, 280, 290].map((x) => ask(x, 'exalted', 2)) }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('unique with a third socket: one listing with three sockets far above the plain unique: both levels', q.query.filters.equipment_filters.filters.rune_sockets.min === 3 && calls.join(',') === 'sockets,any' && v.head === 'Estimated: 210 Ex to 3 Divine' && v.amount.text === '434 Exalted' && v.confidence === 'Low' && v.lines.some((l) => /^Exact match: 1 listing, asking 3 Divine/.test(l)) && v.lines.some((l) => /^Basis: 30 listings of this unique, not corrupted, with any number of rune sockets/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  market = async (body) => { const eq = body.query.filters.equipment_filters; return eq ? { total: 1, listings: [ask(250, 'exalted', 3)] } : { total: 30, listings: [200, 210, 220, 230, 240, 250, 260, 270, 280, 290].map((x) => ask(x, 'exalted', 2)) }; };
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('unique with a third socket: one listing near the plain unique, the plain group is the lower bound', v.head === 'Sell in a day: 199 Exalted or more' && v.lines.some((l) => /with any number of rune sockets/.test(l)) && v.lines.some((l) => /^Exact match: 1 listing, asking 250 Ex/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  market = async () => ({ total: 12, listings: [600, 620, 640, 650, 660, 700, 720, 750, 800, 900].map((x) => ask(x, 'exalted', 3)) });
  market.cached = () => false;
  v = await pc.appraise(p, { market, rates, room: () => 9 });
  check('unique with a third socket: five listings or more with three sockets give the price', v.basis === 'full' && v.est === 589 && v.lines.some((l) => /of this unique, not corrupted with 3 rune sockets or more/.test(l)), v.head + ' | ' + v.lines.join(' | ')); // 0.95 x 620
  // ----- rolls of a unique -----
  const ventor = (rar, spirit, life, f, c, l) => ['Item Class: Rings', 'Rarity: Unique', "Ventor's Gamble", 'Gold Ring', '--------', 'Item Level: 80', '--------',
    '{ Implicit Modifier }', '6(6-15)% increased Rarity of Items found', '--------',
    '{ Unique Modifier \u2014 Life }', '+' + life + '(0-80) to maximum Life', '{ Unique Modifier }', '+' + spirit + '(0-20) to Spirit',
    '{ Unique Modifier }', rar >= 0 ? rar + '(-25-25)% increased Rarity of Items found' : -rar + '(25--25)% reduced Rarity of Items found',
    '{ Unique Modifier \u2014 Elemental, Fire, Resistance }', (f >= 0 ? '+' : '') + f + '(-40-+40)% to Fire Resistance',
    '{ Unique Modifier \u2014 Elemental, Cold, Resistance }', (c >= 0 ? '+' : '') + c + '(-40-+40)% to Cold Resistance',
    '{ Unique Modifier \u2014 Elemental, Lightning, Resistance }', (l >= 0 ? '+' : '') + l + '(-40-+40)% to Lightning Resistance'].join('\n');
  const uMods = (rar, spirit, life, f, c, l) => [['+' + life + ' to maximum Life', 0], ['+' + spirit + ' to Spirit', 0], [rar + '% increased Rarity of Items found', 0], ['+' + f + '% to Fire Resistance', 0], ['+' + c + '% to Cold Resistance', 0], ['+' + l + '% to Lightning Resistance', 0]];
  const uAsk = (ex, m, i) => ({ amount: ex, currency: 'exalted', at: Date.now() - 3600e3 * (i + 1), mods: m, seller: 'u' + ex + '_' + i, sockets: 0, corrupted: false });
  const uKind = (body) => { const st = body.query.stats; return st[0].filters.length + st.slice(1).map((s) => '&' + s.value.min + '/' + s.filters.length).join(''); };
  const anyRoll = { total: 10000, listings: [31, 77, 77, 77, 77, 77, 77, 77, 77, 77].map((x, i) => uAsk(x, uMods(-3, 9, 70, -32, -27, -11), i)) };
  const good = pc.plan(ventor(25, 19, 62, 33, 25, 39));
  const ids = good.picks.map((k) => k.id + '>=' + k.min).join(' ');
  check('unique rolls: a range with signs on both ends is read', good.rolls.length === 6 && good.rolls.every((r) => r.hi > r.lo) && good.rolls.find((r) => /Fire/.test(r.text)).lo === -40 && good.rolls.find((r) => /Fire/.test(r.text)).hi === 40, JSON.stringify(good.rolls.map((r) => [r.value, r.lo, r.hi])));
  check('unique rolls: high rolls are searched, resistances as one total', good.unique && good.picks.length === 4 && /explicit\.stat_3917489142>=20/.test(ids) && /explicit\.stat_3981240776>=17/.test(ids) && /pseudo\.pseudo_total_elemental_resistance>=87/.test(ids) && /explicit\.stat_3299347043>=54/.test(ids), ids);
  q = pc.buildQuery(good, good.picks, 'securable');
  check('unique rolls: the search keeps the name, the base and the rarity', q.query.name === "Ventor's Gamble" && q.query.type === 'Gold Ring' && q.query.filters.type_filters.filters.rarity.option === 'unique' && q.query.stats[0].filters.length === 4, JSON.stringify(q.query).slice(0, 300));
  const bad = pc.plan(ventor(-1, 9, 20, -32, -27, -11));
  check('unique rolls: a reduced line is a negative roll, low rolls are not searched', bad.picks.length === 0 && bad.rolls.find((r) => /Rarity/.test(r.text)).value === -1 && bad.rest.some((r) => /low roll/.test(r.label)) && JSON.stringify(pc.buildQuery(bad, bad.picks, 'securable').query.stats) === '[{"type":"and","filters":[]}]', JSON.stringify(bad.rest));
  const plainU = pc.plan(['Item Class: Rings', 'Rarity: Unique', "Ventor's Gamble", 'Gold Ring', '--------', 'Item Level: 80', '--------', '+62 to maximum Life', '+19 to Spirit'].join('\n'));
  check('unique rolls: the plain item text has no ranges, the search is by name', plainU.unique && plainU.picks.length === 0 && !plainU.rollLine);
  const runU = async (p0, answer) => { calls.length = 0; market = async (body) => { const k = uKind(body); calls.push(k); return answer(k); }; market.cached = () => false; return pc.appraise(p0, { market, rates, room: () => 9 }); };
  v = await runU(good, (k) => (k === '4' ? { total: 8, listings: [9000, 12000, 15000, 15000, 16000, 20000, 24000, 30000].map((x, i) => uAsk(x, uMods(22, 18, 60, 30, 30, 35), i)) } : anyRoll));
  check('unique rolls: five listings or more with every searched roll give the price', calls.join(',') === '4' && v.basis === 'full' && v.est === 11400 && v.slow === 15000 && v.lines.some((l) => /^Basis: 8 listings of this unique have all 4 searched rolls/.test(l)) && v.lines.some((l) => /^Rolls: .*Spirit 19 of 0 to 20/.test(l)) && !v.lines.some((l) => /Rolls are not compared/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  // Above: 0.95 x the second ask of 12000 Ex. The group price of 15000 Ex is the slow sale level.
  v = await runU(good, (k) => (k === '4' ? { total: 0, listings: [] } : k === '0&3/4' ? { total: 6, listings: [3000, 3300, 3600, 5000, 6000, 9000].map((x, i) => uAsk(x, uMods(22, 5, 60, 30, 30, 35), i)) } : anyRoll));
  check('unique rolls: no exact listing, the group with one roll fewer is the lower bound', calls.join(',') === '4,0&3/4' && v.basis === 'relaxed' && / or more$/.test(v.head) && v.est === 3135 && v.lines.some((l) => /^Groups read: all 4 rolls: 0; 3 of 4 rolls: 6 at 11 Divine/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  v = await runU(good, (k) => (k === '0' ? anyRoll : { total: 0, listings: [] }));
  check('unique rolls: no group with the rolls, the level of any roll is the lower bound', calls.join(',') === '4,0&3/4,0&2/4,0' && v.basis === 'anyroll' && v.head === 'Sell in a day: 73 Exalted or more' && v.lines.some((l) => /The figure is the level of any roll/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  v = await runU(good, (k) => (k === '4' ? { total: 2, listings: [uAsk(12000, uMods(25, 20, 70, 30, 30, 35), 0), uAsk(18000, uMods(25, 20, 70, 30, 30, 35), 1)] } : k === '0&3/4' ? { total: 6, listings: [3000, 3300, 3600, 5000, 6000, 9000].map((x, i) => uAsk(x, uMods(22, 5, 60, 30, 30, 35), i)) } : anyRoll));
  check('unique rolls: two exact listings far above the wider group: both levels', v.basis === 'relaxed' && Math.round(v.est) === 6293 && v.head === 'Estimated: 11 Divine to 40 Divine' && v.confidence === 'Low' && v.lines.some((l) => /^Exact match: 2 listings, asking 40 Divine, 60 Divine/.test(l)) && v.lines.some((l) => /^Groups read: all 4 rolls: 2 from 40 Divine; 3 of 4 rolls: 6 at 11 Divine/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  // The site counts 10000 matches at most. A second search asks for the listings at the cheapest ask or less.
  const bodies = [];
  const runB = async (p0, answers) => { bodies.length = 0; market = async (body) => { bodies.push(body); return answers[bodies.length - 1] || answers[answers.length - 1]; }; market.cached = () => false; return pc.appraise(p0, { market, rates, room: () => 9, listPrice: 60 }); };
  v = await runB(bad, [anyRoll, anyRoll]);
  check('group at the site limit, the second search at the limit too: the cheapest ask is an upper bound', bodies.length === 2 && bodies[1].query.filters.trade_filters.filters.price.max === 31 && bodies[1].query.filters.trade_filters.filters.price.option === undefined && v.head === 'Estimated: 31 Ex or less' && v.day === null && v.confidence === 'Low', [bodies.length, v.head, v.day, v.confidence, JSON.stringify(bodies[1].query.filters.trade_filters)].join(' | '));
  v = await runB(bad, [anyRoll, { total: 3, listings: [20, 22, 25].map((x, i) => uAsk(x, uMods(-3, 9, 70, -32, -27, -11), i + 20)) }]);
  check('group at the site limit: the cheaper listings of the second search are part of the group', bodies.length === 2 && v.rows[0].ex.slice(0, 5).join() === '20,22,25,31,77' && v.est === 20 && v.lines.some((l) => /^Cheaper listings: a second search for asks of 31 Ex or less has 3 listings\./.test(l)), v.head + ' | ' + v.rows[0].ex.join());
  market = async () => anyRoll; market.cached = () => false;
  v = await pc.appraise(bad, { market, rates, room: () => 0, listPrice: 60 });
  check('group at the site limit, no room for the second search: the price table caps the figure', v.est === 60 && v.day === 60 && v.sell.by === 'list', v.head);
  v = await runU(bad, () => Object.assign({}, anyRoll, { total: 9000 }));
  check('unique rolls: no high roll, one search by name', calls.join(',') === '0' && v.est === 73 && v.lines.some((l) => /No roll of this item is in the upper part of its range/.test(l)) && v.lines.some((l) => /^Group price: 77 Ex, the middle of the lowest three asks that lie close together .*1 lower ask is passed over/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  // A desecrated line of a unique is searched under its desecrated stat id, at any roll.
  const heart = pc.plan(['Item Class: Jewels', 'Rarity: Unique', 'Heart of the Well', 'Diamond', '--------', 'Item Level: 80', '--------',
    '{ Desecrated Unique Modifier }', 'Gain 15(9-15)% of Damage as Extra Lightning Damage', '{ Desecrated Unique Modifier }', '5(5-10)% of Physical Damage prevented Recouped as Life'].join('\n'));
  q = pc.buildQuery(heart, heart.picks, 'securable');
  check('unique rolls: a desecrated line is searched under its desecrated stat id', heart.picks.length === 2 && heart.picks[0].id === 'desecrated.stat_3278136794' && !heart.picks[0].alt && q.query.stats.length === 1 && q.query.stats[0].type === 'and' && q.query.stats[0].filters.length === 2, JSON.stringify(q.query.stats));
  const lowLine = heart.picks.find((k) => /Recouped/.test(k.text));
  check('unique rolls: a desecrated line with a low roll is searched at any roll', !!lowLine && lowLine.min === 5 && /any roll, range 5 to 10/.test(lowLine.label) && !heart.rest.some((r) => /low roll/.test(r.label)), JSON.stringify(heart.picks.map((k) => [k.label, k.min])) + ' ' + JSON.stringify(heart.rest));
  // Read 2026-12-27: Heart of the Well. Its four lines come from a pool. The check searched one line: 139 Ex.
  const heartText = (cold, cdr, crit, spell) => ['Item Class: Jewels', 'Rarity: Unique', 'Heart of the Well', 'Diamond', '--------', 'Limited to: 1', '--------', 'Item Level: 82', '--------',
    '{ Desecrated Unique Modifier \u2014 Damage, Elemental, Cold }', 'Gain ' + cold + '(9-15)% of Damage as Extra Cold Damage', '{ Desecrated Unique Modifier }', cdr + '(10-18)% increased Cooldown Recovery Rate',
    '{ Desecrated Unique Modifier \u2014 Damage, Critical }', crit + '(6-12)% increased Critical Damage Bonus', '{ Desecrated Unique Modifier \u2014 Caster, Critical }', spell + '(4-8)% increased Critical Hit Chance for Spells'].join('\n');
  const heart4 = pc.plan(heartText(15, 16, 8, 8));
  const COLD = '2505884597', CDR = '1004011302', CRIT = '3556824919', SPELL = '737908626';
  const mins = heart4.picks.map((k) => k.id.replace('desecrated.stat_', '') + '>=' + k.min).sort().join(' ');
  check('pool unique: every line is searched, the unique is marked as a pool unique', heart4.pool && heart4.picks.length === 4 && mins === '1004011302>=16 2505884597>=15 3556824919>=6 737908626>=8' && !heart4.rest.length, mins + ' ' + JSON.stringify(heart4.rest));
  check('pool unique: a unique with fixed lines is not a pool unique', !good.pool && !pc.plan(ventor(-1, 9, 20, -32, -27, -11)).pool);
  const hKey = (body) => body.query.stats.flatMap((g) => g.filters.map((x) => x.id.split('_')[1])).sort().join('+') + (body.query.stats[0].filters[0] && /^explicit/.test(body.query.stats[0].filters[0].id) ? ' explicit' : '');
  const hAsk = (list, total) => ({ total: total || list.length, listings: list.map((x, i) => uAsk(x, [['Gain 15% of Damage as Extra Cold Damage', 0]], i)) });
  const runH = async (p0, answer) => { calls.length = 0; market = async (body) => { const k = hKey(body); calls.push(k); return answer(k); }; market.cached = () => false; return pc.appraise(p0, { market, rates, room: () => 9 }); };
  const all4 = [CDR, COLD, CRIT, SPELL].sort().join('+');
  const soloAsks = { [COLD]: hAsk([9000, 10000, 10500, 11000, 12000, 14000, 15000, 16000, 20000, 25000], 212), [CRIT]: hAsk([3000, 3300, 3500, 4000, 4000, 5000], 900), [SPELL]: hAsk([139, 139, 154, 154, 154, 154], 3502), [CDR]: hAsk([150, 160, 170, 200, 220, 250], 2100) };
  v = await runH(heart4, (k) => (soloAsks[k] || (k === [COLD, CRIT].sort().join('+') ? hAsk([16000, 18000, 18000, 21000, 25000, 30000], 31) : { total: 0, listings: [] })));
  check('pool unique: each line is searched alone, then the lines with a price together, no pair after a full group', calls[0] === all4 && calls.slice(1, 5).slice().sort().join(',') === [CDR, COLD, CRIT, SPELL].sort().join(',') && calls[5] === [COLD, CRIT].sort().join('+') && calls.length === 6, calls.join(','));
  check('pool unique: the dearest group that shares lines is the lower bound', v.basis === 'core' && v.est === 17100 && / or more$/.test(v.head) && v.lines.some((l) => /^Basis: 31 listings of this unique have .*Extra Cold Damage 15 or more and .*Critical Damage Bonus 6 or more, with any other lines/.test(l)) && v.lines.some((l) => /lower bound/.test(l)) && v.lines.some((l) => /^Groups read: all 4 lines: 0; .*Extra Cold Damage 15 or more: 212 at /.test(l)), v.head + ' | ' + v.lines.join(' | '));
  v = await runH(heart4, (k) => (k === COLD ? soloAsks[COLD] : k === all4 || /\+/.test(k) ? { total: 0, listings: [] } : hAsk([139, 139, 154, 154, 154, 154], 3000)));
  check('pool unique: one line carries the price, the figure is that line alone', v.basis === 'solo' && v.est === 9500 && v.head === 'Sell in a day: 9500 Exalted or more' && calls.length === 7 && calls.slice(5).every((c) => c.split('+').length === 2 && c.includes(COLD)) && v.lines.some((l) => /^Basis: 212 listings of this unique have .*Extra Cold Damage 15 or more, with any other lines/.test(l)), calls.length + ' | ' + v.head + ' | ' + v.lines.join(' | '));
  v = await runH(heart4, (k) => (k === all4 ? hAsk([20000, 21000, 22000, 23000, 26000, 30000]) : { total: 0, listings: [] }));
  check('pool unique: five listings or more with every line give the price, no other search', calls.join(',') === all4 && v.basis === 'full' && v.est === 19950 && v.lines.some((l) => /^Basis: 6 listings of this unique have all 4 searched lines/.test(l)), calls.join(',') + ' | ' + v.head + ' | ' + v.lines.join(' | '));
  v = await runH(heart4, (k) => (k === all4 ? hAsk([23000, 30000]) : soloAsks[k] || { total: 0, listings: [] }));
  check('pool unique: two listings with every line, far above the single lines: both levels', v.basis === 'solo' && Math.round(v.est) === 15166 && v.head === 'Estimated: 33.3 Divine to 76.7 Divine' && v.confidence === 'Low' && v.lines.some((l) => /^Exact match: 2 listings, asking 76\.7 Divine, 100 Divine/.test(l)), v.head + ' | ' + v.lines.join(' | '));
  // The site limit has no room: the single lines of a pool unique wait in the queue and still run.
  calls.length = 0; market = async (body) => { const k = hKey(body); calls.push(k); return soloAsks[k] || { total: 0, listings: [] }; }; market.cached = () => false;
  v = await pc.appraise(heart4, { market, rates, room: () => 0 });
  check('pool unique: no room at the site limit, every line is still searched', calls.length >= 6 && [COLD, CDR, CRIT, SPELL].every((n) => calls.includes(n)) && v.basis === 'solo' && v.est === 9500 && !v.partial, calls.join(',') + ' | ' + v.head);
  // No line stands out: every line alone is at a similar price. The last search is all lines but one.
  const flat = hAsk([123, 123, 123, 139, 139, 139, 154, 154], 3473);
  const hShape = (body) => { const st = body.query.stats; return st[0].filters.length + st.slice(1).map((g) => '&' + g.value.min + '/' + g.filters.length).join(''); };
  const shapes = [];
  calls.length = 0; market = async (body) => { const sh = hShape(body); shapes.push(sh); calls.push(hKey(body)); return sh === '4' ? hAsk([717]) : sh === '1' ? flat : sh === '0&3/4' ? hAsk([300, 320, 330, 400, 450, 500], 14) : { total: 0, listings: [] }; }; market.cached = () => false;
  v = await pc.appraise(heart4, { market, rates, room: () => 9 });
  check('pool unique: no line stands out, the last search is all lines but one', shapes.join(',') === '4,1,1,1,1,2,2,0&3/4' && v.lines.some((l) => /^(Basis|Weaker): 14 listings of this unique have at least 3 of the 4 searched lines/.test(l)), shapes.join(',') + ' | ' + v.head + ' | ' + v.lines.join(' | '));
  check('pool unique: one listing with every line, twice the nearest group or more: both levels', v.basis === 'relaxed' && Math.round(v.est) === 479 && v.lines.some((l) => /^Exact match: 1 listing, asking 2\.4 Divine/.test(l)), v.head + ' | ' + v.basis + ' ' + v.est);
  shapes.length = 0; market = async (body) => { const sh = hShape(body); shapes.push(sh); return sh === '1' ? flat : sh === '0&3/4' ? hAsk([300, 320, 330, 400, 450, 500], 14) : { total: 0, listings: [] }; }; market.cached = () => false;
  v = await pc.appraise(heart4, { market, rates, room: () => 9 });
  check('pool unique: no listing with every line, the group with one line fewer is the lower bound', v.basis === 'relaxed' && v.est === 304 && / or more$/.test(v.head) && v.lines.some((l) => /Each listing of the group lacks at least one/.test(l)), v.head + ' | ' + v.basis + ' ' + v.est + ' | ' + v.lines.join(' | '));
  // The estimate of the versions up to 1.4.5 (the card uses firstFigure): an Exceptional item is compared with Exceptional records first.
  const fx = pc.features(pc.plan(dagger));
  const rec = (ex, exc) => ({ cat: 'weapon.dagger', w: 0, top: 0, dps: fx.dps, ids: [], ex, exc, m: pc.METHOD });
  let e = pc.estimate(pc.plan(dagger), { checks: [rec(1, 0), rec(1, 0), rec(2, 0), rec(60, 1), rec(62, 1), rec(65, 1)] }, rates);
  check('estimate: Exceptional records are the nearest', fx.exc === 1 && e && e.ex > 55 && e.ex < 70 && /^about /.test(e.text), e && e.text);
  e = pc.estimate(pc.plan(dagger), { checks: [rec(1, 0), rec(1, 0), rec(2, 0)] }, rates);
  check('estimate: no Exceptional record, the figure is a floor', e && / or more$/.test(e.text) && /None of them is an Exceptional item/.test(e.line), e && e.text + ' | ' + e.line);
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
