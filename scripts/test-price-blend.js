'use strict';
// Checks of the model figure beside the overlay's price (src/priceBlend.js). Run: node scripts/test-price-blend.js
const pb = require('../src/priceBlend');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const rates = { divine: 335, chaos: 14 };
const ssR = { chaos_exalt: 14.57, divine_exalt: 352.86 };
const ss = (xgb, more) => Object.assign({ ok: true, xgb, knn: new Array(10).fill({ ex: 1 }), knnMedian: 50, rates: ssR }, more || {});
const V = (est, kind, head) => ({ est, kind: kind || 'ex', head: head || 'Sell in a day: ' + est + ' Exalted', rows: [{}], lines: [] });
const has = (r, re) => r.lines.some((l) => re.test(l));

check('model figure under 1 Divine stays in Exalted', pb.modelEx(ss(200), rates) === 200);
check('model figure of 1 Divine or more is carried in Divine', Math.abs(pb.modelEx(ss(3528.6), rates) - 3350) < 0.01, String(pb.modelEx(ss(3528.6), rates)));
check('no answer gives no figure', pb.modelEx(null, rates) === null && pb.modelEx({ ok: false }, rates) === null && pb.beside(V(5), null, rates) === null && pb.sideLine(null, rates) === '' && pb.flagged(null, rates) === false);
check('flag from 10 Divine at the rate of the training day', [45, 3528, 3528.5, 3528.6, 3529, 90000].map((b) => pb.flagged(ss(b), rates)).join() === 'false,false,false,true,true,true' && pb.FLAG_DIV === 10);

// measured price: the verdict is the overlay's own
let r = pb.beside(V(1, 'skip', 'List at 1 Exalted'), ss(45), rates);
check('measured, model 45 Ex: one line, no head', r.head === undefined && r.kind === undefined && r.est === undefined && r.lines.length === 1 && r.lines[0] === 'StashSage: model 45 Ex, not counted in the measured price.', r.lines.join(' | '));
r = pb.beside(V(335, 'div', 'Sell in a day: 1 Divine or more'), ss(4621.06), rates);
check('measured 1 Divine, model 13 Divine: the model line and the check line', r.head === undefined && r.lines.length === 2 && r.lines[0] === 'StashSage: model 13.1 Divine, not counted in the measured price.' && /^Check: StashSage puts this item at 13\.1 Divine, far above the listings found\. Open the trade search before listing\.$/.test(r.lines[1]), r.lines.join(' | '));
r = pb.beside(V(14000, 'div', 'Sell in a day: 41 Divine'), ss(12900), rates);
check('measured 42 Divine, model 37 Divine: no check line', r.lines.length === 1 && /^StashSage: model 36\.\d Divine, not counted/.test(r.lines[0]), r.lines[0]);
r = pb.beside(V(6000, 'div', 'x'), ss(17000), rates);
check('model under 3 times the measured price: no check line', r.lines.length === 1);
r = pb.beside(V(1, 'skip', 'x'), ss(3000), rates);
check('model under 10 Divine: no check line at any gap', r.lines.length === 1 && !has(r, /^Check:/));
r = pb.beside({ kind: 'unknown', head: 'No market price', lines: [] }, ss(20882), rates);
check('no overlay figure: the model line alone', r.lines.length === 1 && /^StashSage: model 59\.\d Divine, not counted/.test(r.lines[0]), r.lines[0]);
check('every line with a label fits the price window', pb.beside(V(1, 'skip', 'x'), ss(20882), rates).lines.every((l) => /^([A-Z][A-Za-z ]{1,12}): (.+)$/.test(l)));

// the side line of a card that shows the overlay's own estimate
check('side line under 10 Divine', pb.sideLine(ss(45), rates) === 'StashSage: model 45 Ex, not used under 10 Divine.' && pb.sideLine(ss(1100), rates) === 'StashSage: model 3.1 Divine, not used under 10 Divine.', pb.sideLine(ss(1100), rates));
check('side line from 10 Divine', pb.sideLine(ss(4621.06), rates) === 'StashSage: model 13.1 Divine.', pb.sideLine(ss(4621.06), rates));

// drivers and left-out modifiers
const drv = { mods: [{ name: '# to maximum life', value: 137, factor: 3.314 }, { name: '#% increased fire damage', value: 40, factor: 3.058 }, { name: '#% to all elemental resistances', value: 14, factor: 2.974 }, { name: '#% increased rarity of items found', value: 29, factor: 2.396 }, { name: '# to maximum mana', value: 169, factor: 1.9 }, { name: '# to strength', value: 20, factor: 1.1 }] };
const plan = { rest: [{ label: '+14% to all Elemental Resistances (T2)', why: '' }, { label: '18% increased Mana Regeneration Rate (T1)', why: '' }, { label: 'Adds 14 to 22 Cold damage to Attacks (T3)', why: 'counted in DPS' }] };
const d = pb.drivers(plan, ss(1000, { drivers: drv }));
check('drivers: four largest factors, left-out modifiers', d.top.length === 4 && d.top[0].name === '# to maximum life' && d.left.length === 1 && d.left[0].name === '#% to all elemental resistances');
const vaal = pb.drivers({ rest: [{ label: '+25 to Spirit (corruption)', why: 'not searched' }] }, ss(9000, { drivers: { mods: [{ name: '# to spirit', value: 25, factor: 2.2 }] } }));
check('a corruption line that the search left out is found by its model name', vaal.left.length === 1 && vaal.left[0].name === '# to spirit' && has(pb.asEstimate({ rest: [{ label: '+25 to Spirit (corruption)', why: 'not searched' }] }, ss(9000, { drivers: { mods: [{ name: '# to spirit', value: 25, factor: 2.2 }] } }), rates), /^Unsearched: the search has no filter for spirit \(x2\.2\)\.$/));
check('names', pb.modName('adds # to # cold damage to attacks') === 'cold damage to attacks' && pb.modName('# to level of all melee skills') === 'level of all melee skills' && pb.modName('dps_total') === 'total DPS' && pb.modName('#% to chaos resistance') === 'chaos resistance');
check('modifier matching', pb.normMod('+110 to maximum Mana (T1)') === pb.normMod('# to maximum mana') && pb.normMod('Adds 14 to 22 Cold damage to Attacks') === 'adds # to # cold damage to attacks' && pb.normMod('10% increased Cast Speed (T5)') === '#% increased cast speed');

// the model figure as the estimate, from 10 Divine. The head names a whole amount since 2026-12-28
r = pb.asEstimate(plan, ss(4621.06, { drivers: drv }), rates);
check('estimate: head, kind and figure', r.head === 'Estimated: about 13 Divine (StashSage)' && r.kind === 'est' && Math.abs(r.est - 4621.06 * 335 / 352.86) < 0.01, r.head);
check('estimate: nearest listings, drivers and left-out rows', r.lines.length === 3 && r.lines[0] === 'StashSage: 10 nearest listings ask a median of 50 Ex.' && /^Drivers: maximum life x3\.3, fire damage x3\.1, all elemental resistances x3, rarity of items found x2\.4\. Price factors in the StashSage model\.$/.test(r.lines[1]) && /^Unsearched: the search has no filter for all elemental resistances \(x3\)\.$/.test(r.lines[2]), r.lines.join(' | '));
r = pb.asEstimate({}, ss(9000, { unused: ['purifies on killing blow'] }), rates);
check('estimate: unseen modifiers are named', has(r, /^Unseen: the model has no column for purifies on killing blow\.$/));
check('estimate: every line with a label fits the price window', pb.asEstimate(plan, ss(20000, { drivers: drv, unused: ['a'] }), rates).lines.every((l) => /^([A-Z][A-Za-z ]{1,12}): (.+)$/.test(l)));
check('estimate under 10 Divine: none', pb.asEstimate(plan, ss(45, { drivers: drv }), rates) === null && pb.asEstimate(plan, ss(900), rates) === null && pb.asEstimate(plan, ss(3528), rates) === null);
check('estimate: no answer gives none', pb.asEstimate({}, null, rates) === null && pb.asEstimate({}, { ok: false }, rates) === null);
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
