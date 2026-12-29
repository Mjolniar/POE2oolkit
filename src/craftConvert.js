'use strict';
// Fixed conversions: a number of one item becomes one of another by a game rule. Priced from the currency price
// table (poe.ninja), one price for each item. The table price of an item with few trades can be far from a sale.
// Each side of a trade costs the exchange share of the settings: the cost is higher by it and the sale lower. The Currency Exchange also charges
// gold for each trade. Gold is not counted.
// Rules read 2026-12-26: poe2db.tw (Forgemaster's Bench 3 to 1, splinters, shards), Maxroll (bench).
// sure: false when sources disagree on the result of the recipe, or a cost is not known. Such a row is in no count of gains.
// open: a row with sure false that the page shows with the gains. Its rule names what is not known.
// Emotions, catalysts and soul cores: Maxroll reforging bench guide, read 2026-12-27.
// Essences: the bench gives a random essence of the next tier (Maxroll). A row counts equal odds, as in RANDOM.
// CATALYST_SHARE: share of each kind in percent, from the bench column of one player sheet (video of 2026-06-22, game 0.5). The sheet
// does not state the number of reforges. 3,411 catalysts from 1,000 Lavish Wombgifts in the same sheet have near equal shares.
// RANDOM: 3 of one kind make a random other one. Without share, no count of the odds was found. The row counts equal odds for every item of
// the list that has a price. It has no rank: it stands under the fixed conversions and is in no count of gains.
const BENCH = 'Forgemaster\'s Bench: 3 of one kind make 1 of the next tier.';
const ESSENCES = ['the Body', 'the Mind', 'Enhancement', 'Abrasion', 'Flames', 'Ice', 'Electricity', 'Ruin', 'Battle', 'Sorcery', 'Haste', 'the Infinite', 'Seeking', 'Insulation', 'Thawing', 'Grounding', 'Alacrity', 'Opulence', 'Command'];
const RUNES = ['Desert', 'Glacial', 'Storm', 'Iron', 'Body', 'Mind', 'Rebirth', 'Inspiration', 'Stone', 'Robust', 'Adept', 'Resolve', 'Ward', 'Charging'];
const RULES = [];
for (const [shard, orb] of [['Transmutation Shard', 'Orb of Transmutation'], ['Regal Shard', 'Regal Orb'], ['Chance Shard', 'Orb of Chance'], ['Artificer\'s Shard', 'Artificer\'s Orb']]) {
  RULES.push({ kind: 'Shards', n: 10, from: shard, to: orb, sure: true, rule: '10 shards make 1 orb.' });
}
RULES.push({ kind: 'Splinters', n: 300, from: 'Simulacrum Splinter', to: 'Simulacrum', sure: true, rule: '300 splinters make 1 Simulacrum.' });
RULES.push({ kind: 'Splinters', n: 300, from: 'Breach Splinter', to: 'Breachstone', sure: false, open: true, rule: 'The Genesis Tree makes 1 Breachstone of 300 splinters. It also takes Hiveblood: the amount in game 1.0.1 was not read, and it is not in the cost. poe2db.tw names a Revelatory Wombgift as the step in game 1.0. Not tried in the game, no sale checked.' });
for (const r of RUNES) {
  RULES.push({ kind: 'Runes', n: 3, from: 'Lesser ' + r + ' Rune', to: r + ' Rune', sure: true, rule: BENCH });
  RULES.push({ kind: 'Runes', n: 3, from: r + ' Rune', to: 'Greater ' + r + ' Rune', sure: true, rule: BENCH });
}
// Three emotions of one kind make one of the next tier.
const EMOTIONS = ['Diluted Liquid Ire', 'Diluted Liquid Guilt', 'Diluted Liquid Greed', 'Liquid Paranoia', 'Liquid Envy', 'Liquid Disgust', 'Liquid Despair', 'Concentrated Liquid Fear', 'Concentrated Liquid Suffering', 'Concentrated Liquid Isolation'];
EMOTIONS.slice(0, -1).forEach((e, i) => RULES.push({ kind: 'Emotions', n: 3, from: e, to: EMOTIONS[i + 1], sure: true, rule: '3 of one kind make 1 of the next tier (Maxroll).' }));
const CATALYSTS = ['Flesh', 'Neural', 'Carapace', 'Uul-Netol\'s', 'Xoph\'s', 'Tul\'s', 'Esh\'s', 'Chayula\'s', 'Reaver', 'Sibilant', 'Skittering', 'Adaptive', 'Necrotic'].map((x) => x + ' Catalyst');
const CATALYST_SHARE = { Adaptive: 10.6, Carapace: 12.5, 'Chayula\'s': 3.1, 'Esh\'s': 7.8, Flesh: 12.5, Necrotic: 5, Neural: 12, Reaver: 5.5, Sibilant: 4, Skittering: 3.2, 'Tul\'s': 7.1, 'Uul-Netol\'s': 6.7, 'Xoph\'s': 10 };
const RANDOM = [
  { kind: 'Essences', name: 'a random Essence', from: ESSENCES.map((x) => 'Lesser Essence of ' + x), of: ESSENCES.map((x) => 'Essence of ' + x) },
  { kind: 'Essences', name: 'a random Greater Essence', from: ESSENCES.map((x) => 'Essence of ' + x), of: ESSENCES.map((x) => 'Greater Essence of ' + x) },
  { kind: 'Catalysts', name: 'a random catalyst', of: CATALYSTS, share: CATALYST_SHARE },
  { kind: 'Catalysts', name: 'a random refined catalyst', of: CATALYSTS.map((x) => 'Refined ' + x) },
  { kind: 'Soul cores', name: 'a random Soul Core', of: ['Tacati', 'Opiloti', 'Jiquani', 'Zalatl', 'Citaqualotl', 'Puhuarte', 'Tzamoto', 'Xopec', 'Azcapa', 'Topotante', 'Quipolatl', 'Ticaba', 'Atmohua', 'Cholotl', 'Zantipi', 'Vizoma'].map((x) => 'Soul Core of ' + x) }
];
// GIFTS: the gift is traded on the trade site and has no table price. The row shows the value of its catalysts and the highest gift price that
// still leaves nothing lost when the catalysts sell 40% lower. count: catalysts of 164 gifts, game 1.0 (devilcatpoe.com, test of 2026-12-17).
// 1,000 gifts in game 0.5 gave 3,411 catalysts with the same shares inside the sampling error (chi-square 19.6, 12 degrees of freedom).
const DROP = 0.4;
const GIFTS = [{ name: 'Lavish Wombgift', gifts: 164, count: { Flesh: 83, Neural: 63, Adaptive: 56, 'Uul-Netol\'s': 29, 'Xoph\'s': 49, 'Tul\'s': 52, 'Esh\'s': 48, 'Chayula\'s': 26, Carapace: 60, Reaver: 30, Sibilant: 17, Skittering: 14, Necrotic: 36 } }];
// TABLETS: 3 used tablets of one type and rarity make a new one. Its uses are the sum of the three, 10 at most. Sources: poe2wiki.net (search extract),
// elrincondelexiliado.com, Maxroll tablet farming (2026-12-22: 3 bad tablets make a Rare one). cfnboost.com states a random type. Not tried in the game.
// Used tablets have no table price. The row shows the most the three may cost together, from the average price of the types while the type of the
// result is not settled. The types with the highest price are shown.
const TABLETS = ['Abyss', 'Breach', 'Delirium', 'Expedition', 'Irradiated', 'Overseer', 'Ritual', 'Temple'];
const TABLET_ROWS = 3;

// o: { price(name) -> Exalted or 0, money(ex) -> text, exchange: share of each trade }. Rows with both prices, the largest gain first.
function view(o) {
  const rows = [];
  let unpriced = 0;
  const share = o.exchange > 0 && o.exchange < 1 ? +o.exchange : 0;
  const add = (r, a, b) => {
    const cost = a * r.n * (1 + share), back = b * (1 - share);
    const gain = back - cost;
    rows.push({ kind: r.kind, text: r.n + ' ' + r.from, to: r.to, costText: o.money(cost), saleText: o.money(back), gainText: (gain >= 0 ? '+' : '-') + o.money(Math.abs(gain)), sign: Math.round(gain * 100) / 100, pctText: (gain >= 0 ? '+' : '-') + Math.round(Math.abs(gain) / cost * 100) + '%', pct: gain / cost, sure: r.sure, open: !!r.open, rule: r.rule });
  };
  for (const r of RULES) {
    const a = +o.price(r.from) || 0, b = +o.price(r.to) || 0;
    if (!(a > 0) || !(b > 0)) unpriced++; else add(r, a, b);
  }
  for (const r of RANDOM) {
    const priced = (names) => names.map((name) => ({ name, ex: +o.price(name) || 0 })).filter((x) => x.ex > 0).sort((x, y) => x.ex - y.ex);
    const known = r.from ? priced(r.from).slice(0, 1).concat(priced(r.of)) : priced(r.of);
    if (known.length < 3 || (r.from && !priced(r.from).length)) { unpriced++; continue; }
    const others = known.slice(1); // of one list: the result is another kind
    const part = (x) => (r.share ? r.share[x.name.replace(/ Catalyst$/, '')] || 0 : 1), all = others.reduce((s, x) => s + part(x), 0);
    const mean = others.reduce((s, x) => s + x.ex * part(x), 0) / all;
    const top = others[others.length - 1];
    const need = Math.max(0, known[0].ex * 3 - others[0].ex) / Math.max(0.01, top.ex - others[0].ex);
    add({ kind: r.kind, n: 3, from: known[0].name, to: r.name + ', average', sure: false, rule: (r.share ? 'Shares of ' + others.length + ' kinds from one player test in game 0.5, not counted again in game 1.0. No odds are published. ' : 'Equal odds over ' + others.length + ' kinds, assumed. No odds are published. ') + (need <= 1 ? 'Break-even: ' + Math.round(need * 1000) / 10 + '% must give ' + top.name + ' when every other result is the cheapest one.' : 'No share of ' + top.name + ' pays.') }, known[0].ex, mean);
    Object.assign(rows[rows.length - 1], { random: true, sign: 0 });
  }
  // A row with no price for the item to use: the highest cost that leaves nothing lost at a sale DROP lower than sale. It counts as no gain.
  const cap = (kind, text, to, back, unread, rule, sale) => {
    const limit = (sale || back) * (1 - DROP);
    rows.push({ kind, text, to, costText: 'at most ' + o.money(limit), saleText: o.money(back), gainText: unread, sign: 0, pctText: '', pct: -1, limit, sure: false, open: true, rule });
  };
  const low = Math.round(DROP * 100) + '% lower';
  for (const g of GIFTS) {
    const kinds = Object.keys(g.count), all = kinds.reduce((s, k) => s + g.count[k], 0), ex = kinds.map((k) => +o.price(k + ' Catalyst') || 0);
    if (ex.some((x) => !(x > 0))) { unpriced++; continue; }
    const back = kinds.reduce((s, k, i) => s + g.count[k] * ex[i], 0) / g.gifts * (1 - share);
    cap('Wombgifts', '1 ' + g.name, (all / g.gifts).toFixed(1) + ' catalysts, average', back, 'gift price not read',
      'Genesis Tree set for catalysts. ' + all + ' catalysts from ' + g.gifts + ' gifts, counted in game 1.0. Highest gift price: the point with no loss when the catalysts sell ' + low + '. Each gift also takes 555 to 1,000 Hiveblood. Hiveblood has no price here.');
  }
  const types = TABLETS.map((x) => ({ name: x + ' Tablet', ex: +o.price(x + ' Tablet Rare') || 0 })).filter((x) => x.ex > 0).sort((x, y) => y.ex - x.ex), mean = types.reduce((s, x) => s + x.ex, 0) / types.length;
  for (const t of types.slice(0, TABLET_ROWS)) {
    cap('Tablets', '3 used Rare ' + t.name + 's with 10 uses in total', '1 Rare ' + t.name + ', 10 uses, new modifiers', t.ex, 'used tablets not read',
      'Forgemaster\'s Bench: 3 tablets of one type and rarity make a new one. Its uses are the sum of the three, 10 at most. One guide states a random type for the result. Highest cost: the three together, with no loss when the result sells ' + low + ' than ' + (mean < t.ex ? 'the average of ' + types.length + ' types, ' + o.money(mean) : 'its ask') + '. Try it once with your own used tablets. The sale column holds the ask of any Rare tablet of the type. No sale was checked.', Math.min(t.ex, mean));
  }
  // Sources disagree on the result: no gain is counted.
  for (const x of rows) if (!x.sure) x.sign = 0;
  rows.sort((x, y) => (x.sure ? 0 : 1) - (y.sure ? 0 : 1) || y.pct - x.pct);
  const caps = rows.filter((r) => r.limit).length;
  const odds = rows.filter((r) => !r.sure).length - caps, pairs = rows.length - caps;
  const up = rows.filter((r) => r.sign > 0).length;
  return {
    rows,
    summary: pairs + ' conversions with both prices in the table: ' + up + ' show a gain, ' + (pairs - up - odds) + ' show a loss or none. ' + (caps ? caps + ' more show the highest price to pay for an item with no table price. ' : '') + (odds ? odds + ' have no certain result and no rank. ' : '') + unpriced + ' have no price.',
    notes: [
      share > 0 ? 'The cost and the sale hold ' + Math.round(share * 100) + '% exchange cost each (assumed).' : 'No exchange cost is counted.',
      'Prices: the currency price table, one price for each item. It is the price of one trade direction. Check both sides on the Currency Exchange before a trade.',
      'A gain on an item with few trades can be a wrong table price.',
      'The Currency Exchange charges gold for each trade. Gold is not counted here.',
      'An exchange loop (A to B to A) needs the buy and the sell ratio of each pair. The table has one price for each item, so loops are not shown.'
    ]
  };
}
module.exports = { RULES, RANDOM, GIFTS, TABLETS, view };
