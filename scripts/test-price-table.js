'use strict';
// Offline test for the prices that need no search: stackable items (src/priceCheck.js stackEntry, stackFigure) and the
// first figure of an item (firstFigure). Run: node scripts/test-price-table.js
const pc = require('../src/priceCheck');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const rates = { exalted: 1, divine: 358.5, chaos: 15.4 };
const table = { asOf: '2026-12-28T08:00:00.000Z', items: {
  'Orb of Extraction': { value: 817.38 }, 'Omen of Greater Exaltation': { value: 5.15 }, "Farrul's Rune of the Hunt": { value: 10.06 }, "Bhatair's Vengeance": { value: 1.82 },
  'Twilight Reliquary Key': { value: 13.43 }, 'Greater Essence of Ruin': { value: 4.23 }, 'Uncut Skill Gem (Level 19)': { value: 9.94 }, 'Rite of Passage': { value: 61418 }, 'Abyss Tablet Rare': { value: 151.96 }, 'Chaos Orb': { value: 0 } } };
const stack = (cls, rarity, name, more) => ['Item Class: ' + cls, 'Rarity: ' + rarity, name, '--------'].concat(more || ['Stack Size: 1/10']).join('\r\n');

// The texts have no "{ ... Modifier" line and are not Unique.
for (const [cls, rarity, name, head, list] of [
  ['Stackable Currency', 'Currency', 'Orb of Extraction', 'About 2.3 Divine each', '53 Chaos each'], ['Omen', 'Currency', 'Omen of Greater Exaltation', 'About 5.2 Ex each', '5 Exalted each'], ['Augment', 'Currency', "Farrul's Rune of the Hunt", 'About 10 Ex each', '10 Exalted each'],
  ['Support Gems', 'Gem', "Bhatair's Vengeance", 'About 1.8 Ex each', '10 for 18 Exalted'], ['Vault Keys', 'Currency', 'Twilight Reliquary Key', 'About 13 Ex each', '13 Exalted each']]) {
  const c = pc.stackFigure(stack(cls, rarity, name), table, rates);
  check(cls + ': a table price, and an amount that can be typed in a listing', c && c.kind === 'est' && c.head === head && c.lines.join('|') === 'List: ' + list + '.|poe.ninja price of 2026-12-28, from trade listings.', c && c.head + ' | ' + c.lines.join(' | '));
}
let c = pc.stackFigure(stack('Stackable Currency', 'Currency', 'Greater Essence of Ruin', ['Stack Size: 1,200/5,000']), table, rates);
check('a stack: the price of the whole stack', c.n === 1200 && c.lines[2] === 'Stack of 1200: about 14.2 Divine.', c.lines.join(' '));
const priced = (value, category) => pc.stackFigure(stack('Stackable Currency', 'Currency', 'Test Orb'), { asOf: '2026-12-28', items: { 'Test Orb': { value, category } } }, rates).lines;
for (const [value, list] of [[0.25, '4 for 1 Exalted'], [0.97, '1 Exalted each'], [3.95, '4 Exalted each'], [1.28, '10 for 13 Exalted'], [2.44, '10 for 24 Exalted'], [2016, '130 Chaos each'], [3600, '10 Divine each']]) check('list amount of ' + value + ' Ex: ' + list, priced(value)[0] === 'List: ' + list + '.', priced(value)[0]);
// From 1 Exalted Orb: the amount to list and the price in the head are the same figure, or the card names the rounding.
{
  const bad = [], figure = (t, r) => { const m = /^(?:(\d+) for )?([\d.]+) (Ex|Exalted|Chaos|Divine)(?: each)?$/.exec(t); return m ? +m[2] / (+m[1] || 1) * (m[3] === 'Divine' ? r.divine : m[3] === 'Chaos' ? r.chaos : 1) : NaN; };
  for (let v = 1; v < 4000; v *= 1.013) {
    const x = pc.stackFigure(stack('Stackable Currency', 'Currency', 'Test Orb'), { asOf: '2026-12-28', items: { 'Test Orb': { value: v } } }, rates), a = figure(x.lines[0].slice(6, -1), rates), b = figure(x.head.slice(6), rates);
    const named = / Its price is [\d.]+ (?:Ex|Divine) each\. The amount is rounded\.$/.test(x.lines[1]);
    if (!(Math.abs(a / v - 1) <= 0.1001) || (Math.abs(a / b - 1) > 0.09 && !named) || (/^List: 10 for /.test(x.lines[0]) && Math.abs(a / b - 1) > 0.001)) bad.push(v.toFixed(2) + ': ' + x.head + ', ' + x.lines[0]);
  }
  check('a stack: the amount to list is the price of the head, or the card names the rounding', bad.length === 0, bad.slice(0, 4).join(' | '));
}
const category = require('../src/currencyPrices').EXCHANGE[0];
check('an item of the currency exchange: the line says where it sells', /^poe\.ninja price of 2026-12-28, from the currency exchange in the game\. The item sells there\.$/.test(priced(5, category)[1]), category + ': ' + priced(5, category)[1]);
check('an uncut gem is found by its level, in the name or on its own line', pc.stackEntry(stack('Uncut Skill Gems', 'Currency', 'Uncut Skill Gem', ['Level: 19']), table).each === 9.94 && pc.stackEntry(stack('Uncut Skill Gems', 'Currency', 'Uncut Skill Gem (Level 19)', ['Level: 19']), table).each === 9.94);
check('a unique charm has a table price', pc.stackEntry(stack('Charms', 'Unique', 'Rite of Passage', ['Item Level: 80']), table).each === 61418);
check('no table price: an unknown name, a price of 0, no table, no item text', pc.stackEntry(stack('Wombgifts', 'Currency', 'Banded Wombgift'), table) === null && pc.stackEntry(stack('Stackable Currency', 'Currency', 'Chaos Orb'), table) === null && pc.stackEntry(stack('Omen', 'Currency', 'Omen of Greater Exaltation'), null) === null && pc.stackEntry('Orb of Extraction', table) === null && pc.stackEntry(stack('Omen', 'Currency', 'constructor'), table) === null);
check('gear and tablets are priced by a search', pc.stackEntry(stack('Rings', 'Rare', 'Orb of Extraction'), table) === null && pc.stackEntry(stack('Tablet', 'Rare', 'Orb of Extraction'), table) === null);

// The first figure.
const store = { checks: [], targets: null, uniquesAsOf: '2026-12-27', uniques: {
  "Olroth's Resolve": [{ base: 'Ultimate Life Flask', ex: 30.02, corrupted: false, listings: 12 }], 'The Vertex': [{ base: 'Tribal Mask', ex: 3400, corrupted: false, listings: 40 }] } };
const flask = pc.plan(['Item Class: Life Flasks', 'Rarity: Unique', "Olroth's Resolve", 'Ultimate Life Flask', '--------', 'Item Level: 80'].join('\n'));
let e = pc.firstFigure(flask, store, rates, { table });
check('a unique flask: the list price is the figure', flask.ok && e && e.ex === 30.02 && e.text === 'about 30 Exalted' && /^poe\.ninja price of 2026-12-27, 12 listings\./.test(e.line), e && e.text);
const vertex = (more) => pc.plan(['Item Class: Helmets', 'Rarity: Unique', 'The Vertex', 'Tribal Mask', '--------', 'Item Level: 79'].concat(more).join('\n'));
e = pc.firstFigure(vertex(['--------', 'Corrupted']), store, rates, { table });
check('a corrupted unique: no figure from the price of a copy that is not corrupted', e && e.ex === null && e.text === '' && /^No list price for a corrupted copy/.test(e.line), e && e.line);
check('the same unique, not corrupted: its list price', pc.firstFigure(vertex([]), store, rates, { table }).ex === 3400);
const tablet = pc.plan(['Item Class: Tablet', 'Rarity: Rare', 'Mythic Edict', 'Abyss Tablet', '--------', '10 uses remaining'].join('\n'));
e = pc.firstFigure(tablet, store, rates, { table });
check('a tablet: the table price of its type and rarity, as a whole amount', e && e.ex === 151.96 && e.text === 'about 9 Chaos (type only)', e && e.text);
const charm = pc.plan(['Item Class: Charms', 'Rarity: Unique', 'Rite of Passage', 'Golden Charm', '--------', 'Item Level: 80'].join('\n'));
e = pc.firstFigure(charm, store, rates, { table });
check('a unique charm without a row in the unique list: the row of the stack table', charm.ok && charm.unique && e && e.ex === 61418 && e.text === 'about 171 Divine', e && e.text);
// An unidentified item has no search. Its card names the uniques of the base, or the tier.
const unid = (rarity, base, tier) => pc.plan(['Item Class: Helmets', 'Rarity: ' + rarity, base, '--------', 'Item Level: 79', '--------', 'Unidentified' + (tier ? ' (Tier ' + tier + ')' : '')].join('\n'));
let u = pc.unidentifiedCard(unid('Unique', 'Tribal Mask', 5), store, rates);
check('unidentified unique, one unique of its base: its price is the figure', u && u.kind === 'est' && u.head === 'Estimated: about 9 Divine' && /^poe\.ninja price of The Vertex, 2026-12-27, any roll\./.test(u.lines[0]), u && u.head + ' | ' + u.lines.join(' | '));
u = pc.unidentifiedCard(unid('Unique', 'Iron Hat'), store, rates);
check('unidentified unique of a base without a priced unique: no figure', u && !u.lines.some((l) => /Divine|Exalted/.test(l)), u && u.head + ' | ' + u.lines.join(' | '));
u = pc.unidentifiedCard(unid('Unique', 'Tribal Mask', 5), Object.assign({}, store, { uniques: Object.assign({ 'Test Mask': [{ base: 'Tribal Mask', ex: 12 }] }, store.uniques) }), rates);
check('unidentified unique, two uniques of its base: both with their prices', u && u.kind === 'none' && /^Unidentified unique, tier 5/.test(u.head) && u.lines[0] === 'Uniques of this base: The Vertex 9.5 Divine, Test Mask 12 Ex.', u && u.head + ' | ' + u.lines.join(' | '));
u = pc.unidentifiedCard(unid('Rare', 'Tribal Mask', 5), store, rates);
check('unidentified rare item: its tier', u && /tier 5/.test(u.head), u && u.head + ' | ' + u.lines.join(' | '));
check('an identified item has no such card', pc.unidentifiedCard(vertex([]), store, rates) === null);
const ring = pc.plan(['Item Class: Rings', 'Rarity: Rare', 'Test Nail', 'Ruby Ring', '--------', 'Item Level: 80', '--------', '{ Prefix Modifier "Virile" (Tier: 1) \u2014 Life }', '+130(120-139) to maximum Life'].join('\n'));
e = pc.firstFigure(ring, store, rates, { table });
check('a rare item: the estimate of src/firstEstimate.js', e && e.ex > 0 && e.text.length > 0 && JSON.stringify(e) === JSON.stringify(require('../src/firstEstimate').estimate(ring, store, rates)), e && e.text);
// The stat list of the trade site: both files are made in one run, and a text with several numbers keeps every one.
{
  const fs = require('fs'), path = require('path'), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'xt-stats-')), read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const list = { result: [{ id: 'explicit', entries: [['explicit.stat_1', '+# to Spirit'], ['explicit.stat_2', '# to Spirit'], ['explicit.stat_3', '# to  Spirit'], ['explicit.stat_4', '# to maximum Life'], ['explicit.stat_5|7', 'Grants Skill']].map(([id, text]) => ({ id, text })) },
    { id: 'implicit', entries: [{ id: 'implicit.stat_1', text: '# to Spirit' }] }, { id: 'fractured', entries: [{ id: 'fractured.stat_4', text: '# to maximum Life' }] }] };
  const { save } = require('./fetch-trade-stats');
  save(list, '2026-12-28', dir, 1);
  const a = read('trade-stats.json'), b = read('trade-stats-extra.json');
  check('stat list: the first number of a text, and every number of a text with several', a.explicit['# to spirit'] === '1' && b.same['# to spirit'].join() === '1,2,3' && !b.same['# to maximum life'] && a.explicit['# to maximum life'] === '4' && b.options['grants skill'] === '5|7' && a.asOf === b.asOf, JSON.stringify([a.explicit, b.same, b.options]));
  let why = ''; try { save({ error: 'x' }, '2026-12-29', dir); } catch (e) { why = e.message; }
  check('stat list: an answer without stats writes nothing', /Nothing was written/.test(why) && read('trade-stats.json').asOf === '2026-12-28', why);
  fs.rmSync(dir, { recursive: true, force: true });
}
// The list from poe.ninja: a tablet price has the count of its listings. A price behind fewer than 20 listings is not used.
(async () => {
  const cur = require('../src/currencyPrices');
  const site = async (url) => {
    const type = /type=(\w+)/.exec(url)[1], core = { rates: { exalted: 400 } };
    const rows = type === 'Currency' ? ['Divine Orb'].concat(Array.from({ length: 320 }, (_, i) => 'Test Orb ' + i)) : [];
    const data = /exchange/.test(url) ? { core, items: rows.map((name, i) => ({ id: 'i' + i, name })), lines: rows.map((_, i) => ({ id: 'i' + i, primaryValue: i ? 0.01 : 1 })) }
      : { core, lines: type === 'PrecursorTablets' ? [{ name: 'Overseer Tablet', variant: 'Rare', primaryValue: 2, listingCount: 6 }, { name: 'Abyss Tablet', variant: 'Rare', primaryValue: 0.4, listingCount: 900 }] : [] };
    return { ok: true, json: async () => data };
  };
  const t = await cur.fetchAll(site, 'Test', 0);
  check('price list: the listing count of a tablet, none for currency', t.items['Overseer Tablet Rare'].listings === 6 && t.items['Abyss Tablet Rare'].listings === 900 && !('listings' in t.items['Divine Orb']), JSON.stringify([t.items['Overseer Tablet Rare'], t.items['Divine Orb']]));
  const of = (type) => pc.tabletEstimate(pc.plan(['Item Class: Tablet', 'Rarity: Rare', 'Mythic Edict', type, '--------', '10 uses remaining'].join('\n')), t, rates);
  check('a tablet price behind 6 listings is not used, one behind 900 is', of('Overseer Tablet') === null && of('Abyss Tablet').ex === 160, JSON.stringify([of('Overseer Tablet'), of('Abyss Tablet')]));
  // The rates alone: one request, the Currency list. The rows of the other lists and the time of the whole table stay.
  {
    const orbs = (rate, chaos, more) => { let n = 0; const f = async (url) => { n++; f.url = url; const rows = [['Divine Orb', 1], ['Exalted Orb', 1 / rate], ['Chaos Orb', chaos], ['Regal Orb', 0.0026]].concat(more || []).filter((r) => r[1]); return { ok: true, json: async () => ({ core: { rates: { exalted: rate } }, items: rows.map((r, i) => ({ id: 'o' + i, name: r[0] })), lines: rows.map((r, i) => ({ id: 'o' + i, primaryValue: r[1] })) }) }; }; f.count = () => n; return f; };
    const at = '2026-12-28T05:18:58.877Z', was = { asOf: '2026-12-28', at, league: 'Test', count: 6, items: { 'Divine Orb': { value: 370, category: 'Currency' }, 'Exalted Orb': { value: 1, category: 'Currency' }, 'Chaos Orb': { value: 16.34, category: 'Currency' }, 'Old Orb': { value: 3, category: 'Currency' }, 'Test Rune': { value: 12, category: 'Runes' }, 'Shared Name': { value: 80, category: 'Runes' } } }, before = JSON.stringify(was);
    const f = orbs(350, 0.0512, [['Shared Name', 0.1]]), now = await cur.fetchRates(f, was), v = (n) => now.items[n].value;
    check('rates: one request for the Currency list, with the league of the table', f.count() === 1 && /exchange\/current\/overview\?league=Test&type=Currency$/.test(f.url), f.url);
    // poe.ninja on 2026-12-28 at 17:15Z: 350 Exalted and 19.53 Chaos Orbs for a Divine Orb.
    check('rates: the orbs have the new rates', v('Divine Orb') === 350 && v('Chaos Orb') === 17.92 && v('Exalted Orb') === 1 && v('Regal Orb') === 0.91, JSON.stringify(now.items));
    check('rates: the rows of the other lists and the time of the table stay', v('Test Rune') === 12 && v('Shared Name') === 80 && v('Old Orb') === 3 && now.at === at && now.ratesAt > at && now.count === 7 && JSON.stringify(was) === before, now.at + ' ' + now.ratesAt);
    const t0 = Date.parse(at);
    check('rates: due after 50 minutes, by the time of the rates when there is one', !cur.ratesDue(was, t0 + 49 * 60e3) && cur.ratesDue(was, t0 + 51 * 60e3) && !cur.ratesDue(now, Date.now() + 40 * 60e3) && cur.ratesDue(now, Date.now() + 51 * 60e3) && cur.ratesDue({}, t0) && cur.ratesDue(null, t0));
    const fault = async (fn) => { try { await cur.fetchRates(fn, was); return 'no error'; } catch (e) { return e.message; } }, many = Object.assign({}, was, { items: Object.assign({}, was.items, Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['Orb ' + i, { value: 1, category: 'Currency' }]))) });
    const said = [await fault(async () => ({ ok: false, status: 503 })), await fault(orbs(3, 0.0512)), await fault(orbs(350, 0)), await cur.fetchRates(orbs(350, 0.0512), many).then(() => 'no error', (e) => e.message)];
    check('rates: a failed, an empty or a wrong list is an error, and the caller keeps its table', said.join(' | ') === 'Currency: HTTP 503 | Divine Orb rate out of range: 3 | Currency: no Chaos Orb | Currency: only 4 of 44 rows', said.join(' | '));
  }
  // One list that fails: the other lists are used, and the old rows of that list stay.
  let asked = [];
  const without = (bad) => async (url) => { const type = /type=(\w+)/.exec(url)[1]; asked.push(type); if (bad.includes(type)) return { ok: false, status: 404 }; const r = await site(url), j = await r.json(); if (type === 'Currency') j.core.rates.exalted = 500; return { ok: true, json: async () => j }; };
  const old = { league: 'Test', items: Object.assign({}, t.items, { 'Test Alloy': { value: 7, category: 'Verisium' } }) };
  const gap = await cur.fetchAll(without(['Verisium', 'Idols']), 'Test', 0), keptOf = cur.keepLists(old, gap);
  check('price list: one list that fails leaves the others in use', gap.items['Divine Orb'].value === 500 && gap.missing.join() === 'Idols,Verisium' && asked.length === cur.EXCHANGE.length + cur.STASH.length, gap.missing.join() + ', ' + asked.length + ' requests');
  check('price list: the failed list keeps its older rows and is named', gap.items['Test Alloy'].value === 7 && cur.gapText(gap, keptOf) === 'Not read this time: Verisium. The older prices of this list are kept. Not read: Idols. No older prices of this list are stored.', cur.gapText(gap, keptOf));
  check('price list: rows of another league are not kept', cur.keepLists(Object.assign({}, old, { league: 'Other' }), await cur.fetchAll(without(['Verisium']), 'Test', 0)).length === 0);
  check('price list: a whole table has no such text', cur.gapText(t, cur.keepLists(t, t)) === '' && cur.gapText({ missing: [] }, ['Runes']) === 'poe.ninja sent under half of Runes. The older prices of this list are kept.');
  const fails = async (bad) => { asked = []; try { await cur.fetchAll(without(bad), 'Test', 0); return 'no error'; } catch (e) { return e.message; } };
  check('price list: without the Currency list the old table stays', (await fails(['Currency'])) === 'Currency: HTTP 404' && asked.length === 1);
  asked = []; const down = await cur.fetchAll(without(cur.EXCHANGE.slice(1).concat(cur.STASH)), 'Test', 0);
  check('price list: three failures in a row end the read', asked.length === 4 && down.missing.length === cur.EXCHANGE.length + cur.STASH.length - 1, asked.join());
  // The unique lists: the same rules.
  const uni = require('../src/uniquePrices'), rowsOf = (type) => Array.from({ length: 10 }, (_, i) => ({ name: type + ' ' + i, baseType: 'Base', primaryValue: 0.1, listingCount: 30 }));
  const lists = (bad, how) => async (url) => { const type = /type=(\w+)/.exec(url)[1]; asked.push(type); if (bad.includes(type)) { if (how === 'offline') throw new Error('no network'); return how === 'half' ? { ok: true, json: async () => { throw new Error('Unexpected end of JSON input'); } } : { ok: false, status: 503 }; } return { ok: true, json: async () => ({ core: { rates: { exalted: 400 } }, lines: rowsOf(type) }) }; };
  const read = async (bad, how) => { asked = []; try { return await uni.fetchAll(lists(bad, how), 'Test', 0); } catch (e) { return { error: e.message, items: {} }; } };
  const whole = await read([]), before = JSON.parse(JSON.stringify(whole)); for (const l of Object.values(before.items)) l[0].ex = 7;
  check('unique lists: a whole table', whole.count === 60 && !whole.missing.length && uni.keepLists(before, whole).length === 0 && uni.gapText(whole, []) === '', whole.count);
  for (const how of ['status', 'offline', 'half']) {
    const part = await read(['UniqueArmours'], how), kept = part.error ? [] : uni.keepLists(before, part);
    check('unique lists: one list that fails (' + how + ') keeps its older rows and is named, the others are new', !part.error && asked.length === 6 && part.count === 60 && part.items['UniqueArmours 3'][0].ex === 7 && part.items['UniqueJewels 3'][0].ex === 40 &&
      uni.gapText(part, kept) === 'Not read this time: Unique armour. The older prices of this list are kept.', part.error || uni.gapText(part, kept));
  }
  const plain = JSON.parse(JSON.stringify(before)); for (const l of Object.values(plain.items)) delete l[0].list; // a table of an older version
  const p1 = await read(['UniqueArmours']), k1 = p1.error ? [] : uni.keepLists(plain, p1);
  check('unique lists: an older table without list numbers gives the rows too', !p1.error && p1.count === 60 && p1.items['UniqueArmours 3'][0].ex === 7 && k1.join() === 'Unique armour', p1.error || p1.count + ' ' + k1);
  const p2 = await read(['UniqueArmours']), k2 = p2.error || p1.error ? [] : uni.keepLists(p1, p2);
  check('unique lists: the list fails again: the rows stay', !p2.error && p2.count === 60 && p2.items['UniqueArmours 3'][0].ex === 7 && k2.join() === 'Unique armour', p2.error || p2.count + ' ' + k2);
  const p3 = await read(['UniqueArmours', 'UniqueFlasks']);
  check('unique lists: no older table', !p3.error && p3.count === 40 && uni.gapText(p3, uni.keepLists(null, p3)) === 'Not read: Unique armour, Unique flasks. No older prices of these lists are stored.', p3.error || uni.gapText(p3, []));
  const p4 = await read(uni.TYPES), p5n = asked.length;
  check('unique lists: every list fails: an error, after three requests', p4.error === 'UniqueAccessories: HTTP 503' && p5n === 3, p4.error + ', ' + p5n);
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
