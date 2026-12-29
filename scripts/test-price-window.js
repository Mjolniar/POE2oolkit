'use strict';
// Checks of the price window: its pointer zones (src/pricePointer.js), the short form of a card (src/priceShow.js) and the page
// itself (renderer/price.html, price.js) in the small DOM. No window, no request. Run: node scripts/test-price-window.js
const path = require('path');
const pp = require('../src/pricePointer');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };

// Two columns of 520 px. Column 0 is at the right edge. One card in each column, a second card under the first.
const card = (x, y, h) => ({ box: { x: x + 6, y: y + 6, w: 508, h: h - 12 }, rows: [{ x: x + 21, y: y + 17, w: 478, h: 20 }, { x: x + 13, y: y + h - 56, w: 494, h: 43 }] });
const zones = pp.cleanZones({ cards: [card(520, 0, 228), card(520, 228, 300), card(0, 0, 228)], hidden: [] });
const win = { x: 171, y: 24, width: 1040, height: 1352 };
const at = (x, y) => pp.pointerState({ x: win.x + x, y: win.y + y }, win, zones);
check('zones: three cards kept, two rows each', zones.cards.length === 3 && zones.cards.every((c) => c.rows.length === 2));
check('pointer on the trade button of the first card: clicks go to the window', at(520 + 94, 193).hover && at(520 + 94, 193).over);
check('pointer on the close button of the first card', at(520 + 490, 27).hover);
check('pointer on the trade button of the second card', at(520 + 94, 228 + 265).hover);
check('pointer on the close button of the card in the next column', at(490, 27).hover);
check('pointer 5 px above a bottom row still takes clicks', at(520 + 94, 167).hover);
check('pointer on result text: clicks pass to the game, the stack stays', !at(520 + 200, 100).hover && at(520 + 200, 100).over);
check('pointer under the last card of a column: clicks pass, the stack is not held', !at(200, 600).hover && !at(200, 600).over);
check('pointer left of the window', !at(-30, 100).hover && !at(-30, 100).over);
check('pointer below the window', !at(520 + 94, 1400).hover && !at(520 + 94, 1400).over);
check('pointer on a card edge inside the pad', at(520 + 4, 100).over);
check('no report yet: no clicks taken, the stack is not held', !pp.pointerState({ x: 700, y: 100 }, win, null).hover && !pp.pointerState({ x: 700, y: 100 }, win, null).over);
check('empty report: nothing is held', !pp.pointerState({ x: 700, y: 100 }, win, pp.cleanZones({ cards: [] })).over);
check('the card under the pointer is named', pp.pointerState({ x: 90, y: 90 }, { x: 0, y: 0 }, pp.cleanZones({ cards: [Object.assign(card(0, 0, 228), { id: 7 })] })).id === 7 && pp.pointerState({ x: 90, y: 193 }, { x: 0, y: 0 }, pp.cleanZones({ cards: [Object.assign(card(0, 0, 228), { id: 7 })] })).id === 7 && at(200, 600).id === 0);
{
  const p = pp.makePointer(), on = (x, y, over) => p.see({ x, y }, over);
  p.start({ x: 50, y: 50 });
  check('a pointer that lies still since the window opened under it does not count', [0, 1, 2, 3].every(() => !on(50, 50, true)));
  check('it counts from its first movement on the card', on(51, 50, true) && on(51, 50, true));
  check('off the cards it does not count, also with movement', !on(51, 900, false) && !on(60, 900, false));
  check('a pointer that comes on a card counts at once', on(60, 80, true));
  p.start({ x: 60, y: 80 });
  check('a window opened again starts anew', !on(60, 80, true) && on(60, 81, true));
  p.start(null);
  check('no place known at the start: the first look sets it', !on(5, 5, true) && !on(5, 5, true) && on(5, 6, true));
  on(5, 6, false);
  check('a card that comes under a still pointer does not count', !on(5, 6, true) && on(6, 6, true));
}
check('bad report is refused', pp.cleanZones(null) === null && pp.cleanZones({ cards: 'x' }) === null && pp.cleanZones({ rows: [] }) === null);
check('a card without a box is dropped', pp.cleanZones({ cards: [{ box: { x: 'a' }, rows: [] }, null, card(0, 0, 100)] }).cards.length === 1);
check('bad rows are dropped', pp.cleanZones({ cards: [{ box: { x: 0, y: 0, w: 9, h: 9 }, rows: [{ x: 1, y: 1, w: 0, h: 5 }, { x: 1, y: 1, w: 5, h: 5 }, null] }] }).cards[0].rows.length === 1);
// The buttons of a card: the place of a press the clipboard helper reports.
{
  const b = (x, y, w, h) => ({ x, y, w: w || 100, h: h || 32 });
  const z = pp.cleanZones({ cards: [Object.assign(card(0, 0, 228), { id: 4, buttons: { open: b(20, 180), craft: b(126, 180), close: b(470, 12, 32, 26), copy: { x: 232, y: 180, w: 0, h: 32 }, more: 'x', other: b(0, 0) } }), Object.assign(card(0, 228, 228), { id: 5, buttons: { open: b(20, 408) } }), card(0, 456, 100)] });
  const hit = (x, y) => { const r = pp.buttonAt({ x, y }, z); return r ? r.kind + ' ' + r.id : 'none'; };
  check('buttons: known ones with a size are kept, a card without buttons is allowed', z.cards.map((c) => c.buttons.map((x) => x.kind).join('+')).join(' / ') === 'open+craft+close / open / ', JSON.stringify(z.cards.map((c) => c.buttons)));
  check('buttons: the one at a place, by card', [hit(70, 196), hit(130, 200), hit(486, 25), hit(119, 439)].join() === 'open 4,craft 4,close 4,open 5', [hit(70, 196), hit(130, 200), hit(486, 25), hit(119, 439)].join());
  check('buttons: the reported places count to the pixel, the page has put the press area into them', [hit(20, 196), hit(119.9, 196), hit(120, 196), hit(19, 196), hit(70, 100), hit(400, 196)].join() === 'open 4,open 4,none,none,none,none', [hit(20, 196), hit(119.9, 196), hit(120, 196), hit(19, 196), hit(70, 100), hit(400, 196)].join());
  // The press area of the close button reaches 9 px over the top row with its 6 px. The window takes the clicks there too.
  const wide = pp.cleanZones({ cards: [{ id: 6, box: b(6, 6, 508, 216), rows: [b(21, 17, 478, 20), b(13, 172, 494, 43)], buttons: { close: b(465, 11, 49, 32), open: b(7, 166, 117, 55) } }] }), on = (x, y) => { const s = pp.pointerState({ x, y }, { x: 0, y: 0 }, wide); return s.hover + ' ' + s.row + ' ' + s.id; };
  check('buttons: the window takes the clicks on a whole press area', [on(513, 12), on(506, 30), on(8, 168), on(513, 60)].join() === 'true 0 6,true 0 6,true 1 6,false -1 6', [on(513, 12), on(506, 30), on(8, 168), on(513, 60)].join());
  check('buttons: no report, no button', pp.buttonAt({ x: 5, y: 5 }, null) === null);
}
// One press, two reports (src/main/pricePress.js), with a clock moved by hand.
{
  const { makePresses } = require('../src/main/pricePress');
  let t = 1000, gone = new Set();
  const lay = (list) => pp.cleanZones({ cards: list.map(([id, y]) => ({ id, box: { x: 0, y, w: 520, h: 200 }, rows: [], buttons: { open: { x: 20, y: y + 150, w: 100, h: 32 }, more: { x: 300, y: y + 150, w: 100, h: 32 }, close: { x: 470, y: y + 12, w: 32, h: 26 } } })) });
  const fresh = (list) => { t += 5000; gone = new Set(); const p = makePresses({ has: (id) => !gone.has(id), now: () => t }); p.report(lay(list)); t += 1000; return p; };
  const say = (r) => (r === null ? 'none' : r === true || r === false ? String(r) : r.same ? 'same' : r.wait ? 'wait' : r.gone ? 'gone' : r.kind + ' ' + r.id), OPEN = { x: 70, y: 166 }, CLOSE = { x: 486, y: 25 };
  const run = (list, steps) => { const p = fresh(list); return steps.map((f) => say(f(p))).join(); }, after = (ms, f) => (p) => { t += ms; return f(p); };
  const two = [[1, 0], [2, 200]], one = [[1, 0]], H = (q) => (p) => p.helper(q), P = (k, id) => (p) => p.page(k, id);
  const eqs = (name, got, want) => check('presses: ' + name, got === want, got);
  eqs('the page 399 ms after the helper is the same press', run(two, [H(OPEN), after(399, P('open', 1))]), 'open 1,false');
  eqs('the helper 399 ms after the page is the same press', run(two, [P('open', 1), after(399, H(OPEN))]), 'true,same');
  eqs('600 ms later it is a new press', run(two, [P('open', 1), after(600, H(OPEN))]), 'true,open 1');
  eqs('another button 100 ms later is a new press', run(two, [P('open', 1), after(100, H(CLOSE))]), 'true,close 1');
  eqs('the pointer slid to the next button inside 70 ms: one press', run(two, [P('open', 1), after(30, H({ x: 350, y: 166 }))]), 'true,same');
  eqs('each report of the page pairs once', run(two, [P('open', 1), after(20, H(OPEN)), after(580, H(OPEN)), after(20, P('open', 1))]), 'true,same,open 1,false');
  eqs('a second press on the same button inside half a second is dropped, as on the page', run(two, [H(OPEN), after(300, H(OPEN)), after(250, H(OPEN))]), 'open 1,same,open 1');
  eqs('a press beside the buttons', run(two, [H({ x: 200, y: 80 }), (p) => p.page()]), 'none,true');
  eqs('a card that is gone and no new layout: the press is dropped after 0.3 seconds', run(one, [(p) => { gone.add(1); return p.helper(CLOSE); }, after(301, (p) => p.report(lay([[2, 0]])))]), 'wait,none');
  eqs('a card that is gone: the next layout decides', run(one, [(p) => { gone.add(1); return p.helper(CLOSE); }, after(100, (p) => p.report(lay([[2, 0]])))]), 'wait,close 2');
  eqs('a waiting press the page reports itself acts once', run(one, [(p) => { gone.add(1); return p.helper(CLOSE); }, after(100, P('close', 2)), (p) => p.report(lay([[2, 0]]))]), 'wait,true,none');
  // The times of the press: the page was busy, the helper was, or the program was and heard of both late.
  const L = (q, ago, late) => (p) => p.helper(q, { from: t - ago - 16, at: t - ago, to: t - (late || 0) }), E = (k, id, ago) => (p) => p.page(k, id, t - ago);
  const late = [100, 390, 410, 600, 1500, 4000];
  eqs('the event of a busy page comes late: one press', late.map((ms) => run(two, [L(OPEN, 0), after(ms, E('open', 1, ms))])).join(' '), late.map(() => 'open 1,false').join(' '));
  eqs('the helper\'s line comes late: one press', late.map((ms) => run(two, [P('open', 1), after(ms, L(OPEN, ms, ms - 5))])).join(' '), late.map(() => 'true,same').join(' '));
  eqs('the close button, the line comes late and the next card stands there: it stays', late.map((ms) => run(two, [P('close', 1), after(20, (p) => { gone.add(1); return p.report(lay([[2, 0]])); }), after(ms, L(CLOSE, ms + 20, ms))])).join(' '), late.map(() => 'true,none,same').join(' '));
  eqs('the program stood still for 600 ms, and the event has the time of its end: one press', [run(two, [L(OPEN, 600, 0), after(8, E('open', 1, 3))]), run(two, [E('open', 1, 3), after(8, L(OPEN, 600, 0))])].join(' '), 'open 1,false true,same');
  eqs('three presses in that time: three', run([[1, 0], [2, 200], [3, 400]], [L(CLOSE, 600), (p) => { gone.add(1); p.report(lay([[2, 0], [3, 200]])); return p.page('close', 1, t); }, L(CLOSE, 450), (p) => { gone.add(2); p.report(lay([[3, 0]])); return p.page('close', 2, t); }, L(CLOSE, 300), P('close', 3)]), 'close 1,false,close 2,false,close 3,false');
  eqs('two presses 91 ms apart, both reports of each: two', run(two, [P('close', 1), after(60, (p) => { gone.add(1); p.report(lay([[2, 0]])); return p.helper(CLOSE, { from: t - 70, at: t - 55, to: t - 50 }); }), after(31, P('close', 2)), after(60, L(CLOSE, 55, 50))]), 'true,same,true,same');
  eqs('the layout at the time of the press counts, a newer one does not', run(two, [after(0, (p) => p.report(lay([[2, 0]]))), after(100, (p) => { p.report(lay([[1, 0]])); t += 50; return p.helper(OPEN, { from: t - 76, at: t - 60, to: t - 50 }); })]), 'none,open 2');
  eqs('Trade search of a card that is gone: nothing opens, also with a new layout', run(one, [(p) => { gone.add(1); return p.helper(OPEN); }, after(100, (p) => p.report(lay([[2, 0]]))), (p) => p.helper(OPEN, { from: t - 116, at: t - 100, to: t - 95 })]), 'gone,none,gone');
  eqs('a press on the close button of a card that is gone does not reach another button', run(one, [(p) => { gone.add(1); return p.helper(CLOSE); }, after(100, (p) => p.report(lay([[2, -141]]))), after(50, (p) => p.report(lay([[2, 0]])))]), 'wait,none,none');
  eqs('no card left: no button', run(two, [(p) => { p.clear(); return p.helper(OPEN); }]), 'none');
}
check('at most four rows a card and 64 cards', pp.cleanZones({ cards: new Array(80).fill({ box: { x: 0, y: 0, w: 9, h: 9 }, rows: new Array(9).fill({ x: 0, y: 0, w: 5, h: 5 }) }) }).cards.length === 64 && pp.cleanZones({ cards: [{ box: { x: 0, y: 0, w: 9, h: 9 }, rows: new Array(9).fill({ x: 0, y: 0, w: 5, h: 5 }) }] }).cards[0].rows.length === 4);
// The short form of a card (src/priceShow.js).
const ps = require('../src/priceShow');
const full = ['Slow sale: 2 Divine or more', 'Confidence: Medium. 9 sellers read, 3 comparable, 41 listings.', 'Basis: 41 listings have at least 3 of 4 (Monsters have increased Effectiveness, Life (fractured), Strongbox) on the base type Abyss Tablet. Cheapest 10: 77, 92, 92, 154, 154, 154, 308, 359, 359, 1,076 Ex.',
  'This item has every searched modifier. Each listing of the group lacks at least one.', 'Day price: 5% under the second lowest ask, 1.2 Divine.', 'Reasons: Fewer than 20 listings in the group.', 'StashSage: model 3 Divine, not counted in the measured price.', 'Check: StashSage puts this item at 40 Divine.',
  'Exact match: 2 listings, asking 216 Ex to 246 Ex. Too few to set a price.', 'This item\'s own listing: 14 Ex. It is left out.', 'Group price: 1 Ex, the middle.', 'Compared: 9 sellers. 6 stronger, 1 similar, 2 weaker.',
  'Carries: Movement Speed 67%.', 'Subtracts: Life -5%.', 'Cap: Two listings.', 'Range: 1 Ex to 2 Ex.', 'History: 8 listed under a day.', 'Groups read: all.', 'Estimate was about 2 Ex.', 'Rates: 1 Divine = 359 Ex.',
  'Price note on the item: ~b/o 4 divine. The figure is 50% of the note.', 'The trade site refuses searches from this address for now. Next search in 111 seconds.', 'The item is corrupted. Listings are not filtered by that.'];
const brief = ps.lines(full);
// A card with a Confidence line shows, in this order: the range, the slow sale level, the confidence with one reason, the group with its five
// cheapest asks, the asks of equal items, the missing line and the main lines, the own listing, the price note, search problems.
check('short form: slow sale and confidence come first, the confidence with one reason', brief[0] === full[0] && brief[1] === 'Confidence: Medium. 9 sellers compared.', brief.slice(0, 2).join(' / '));
check('short form: the group in a few words, five asks on a line of their own', brief[2] === 'Found: 41 listings, 3 lines equal.' && brief[3] === 'Cheapest: 77, 92, 92, 154, 154 Ex.', brief.slice(2, 4).join(' / '));
check('short form: the asks of the equal items', brief[4] === 'Equal items: 2, asking 216 to 246 Ex.', brief[4]);
check('short form: own listing and note are cut to the figure', brief[5] === 'Own listing: 14 Ex.' && brief[6] === 'Price note: ~b/o 4 divine. The figure is 50% of the note.', brief.join(' / '));
check('short form: search problems stay, every other line goes', brief.length === 8 && /^The trade site takes no search for 111 seconds\./.test(brief[7]), brief.length + ' lines');
const missing = ps.lines(['Slow sale: 2 Divine', 'Confidence: Low. The middle ask is 2.4 times the day price.', 'Basis: 30 listings. Cheapest 2: 4, 5 Ex.', 'Missing: the listings can lack Life.', 'Lead lines: 400 listings with +3 Melee Skills, without a filter for Life. Day price there: 60 Exalted.', 'Cheaper listings: 2 under 40 Ex.', 'Exact match: no listing.']);
check('short form: the missing line and the main lines stay, no equal item and cheaper listings are in Details', missing.slice(-2).join(' / ') === 'Missing: some listings lack Life. / Main lines: price 60 Ex with these lines alone.' && missing.length === 6, missing.join(' / '));
check('short form: a refusal and a limit of the app stay, with their time', ps.lines(['Confidence: Low.', 'The trade site refuses searches from this address for now (403). Next search in 10 minutes.', 'The trade site limit is near. Next search in 3 minutes.', 'Groups read: 1.']).length === 3);
check('short form: a wider search that did not run, a skipped group and a stored result are named', ps.lines(['Stored: result of 12:00, 5 minutes ago. No new search.', 'Confidence: Low. 1 seller read.', 'Weaker: 30 listings. Cheapest 2: 4, 5 Ex.', 'One wider search did not run: The listings did not load.', 'Wider groups not checked: the trade site limit is near.']).length === 5);
check('short form: a refusal beside a figure, a lost connection and a search the site does not take stay, the listings left out are in Details', ps.lines(['Confidence: Low.', 'Wider groups not checked: the trade site refuses searches for now.', 'Cheaper listings not checked: the trade site limit is near.', 'No connection to the trade site.', 'The answer of the trade site is not readable.', 'The trade site does not take this search. Its answer: Query is too complex.', 'Not counted: 3 have no price.']).length === 6 && ps.lines(['Exact match: 120 listings, none of the listings read has an ask that counts.', 'Not counted: 20 have no price.']).length === 2);
// The first ask of a range, the reason for a skip and the reason for a low confidence are on the card. The counts are in Details.
const ranged = ps.lines(['First ask: 5 Exalted. Lower it after a day. Lowest: 1 Ex.', 'Confidence: Low. The cheapest exact match asks 25 times the level of this group.', 'Basis: 1755 listings. Cheapest 2: 1, 1 Ex.', 'Exact match: 3 listings, asking 25 Ex, 2 Divine. Too few to set a price.', 'Weaker items: 1 Ex. Cheapest ask with every searched line: 25 Ex. No price is measured between them.', 'Counts: 10 sellers read, 0 comparable, 1755 listings.']);
check('short form: a range has both ends, and the reason for the low confidence names the equal items', ranged.join(' / ') === 'Range: 1 to 25 Ex. Lower the ask after a day. / Confidence: Low. 3 equal items ask 25 Ex or more. / Found: 1,755 listings. / Cheapest: 1, 1 Ex.', ranged.join(' / '));
const slotsOn = ps.lines(['First ask: 5 Exalted. Lower it after a day. Lowest: 1 Ex.', 'Confidence: Low. The cheapest exact match as good as this item asks 25 times the level of this group.', 'Exact match: 2 listings, asking 5 Ex, 25 Ex. Too few to set a price.', 'As good as this item: an exact match asks 25 Ex.', 'Open slots: 1 prefix, 2 suffixes. Not counted in the lowest price.']);
check('short form: an exact match as good as the item and the open slots stay', slotsOn.join(' / ') === 'Range: from 1 Ex. Lower the ask after a day. / Confidence: Low. 2 equal items ask 5 Ex or more. / As good as this item: an exact match asks 25 Ex. / Open slots: 1 prefix, 2 suffixes. Not counted in the lowest price.', slotsOn.join(' / '));
const rolled = ['Low. Listings with worse rolls set this price.', 'Medium. 10 sellers read, 10 comparable, 175 listings.'].map((t) => ps.lines(['Confidence: ' + t, 'Reasons: Listings with worse rolls set this price. The middle ask is 1.6 times the day price.'])[0]);
check('short form: worse rolls are the reason for the confidence', rolled.join(' / ') === 'Confidence: Low. Listings with worse rolls set this price. / Confidence: Medium. Listings with worse rolls set this price.', rolled.join(' / '));
check('short form: a listing read that did not run stays', ps.lines(['Confidence: Low.', 'The next listing read did not run: The listings did not load.']).length === 2);
check('short form: the advice of a stored check stays, on the card the head has it', ps.lines(['Do: Price it by hand. The estimate is 5 Ex.', 'Not measured on the trade site.', 'Exact match: no listing.', 'No wider group of similar items has 20 listings. Price it by hand.']).join(' / ') === 'Do: Price it by hand. The estimate is 5 Ex. / Under 20 similar listings on the trade site.' && ps.lines(['Do: Price it by hand. The estimate is 5 Ex.', 'Fewer than 5 priced listings of this unique.'], null, { act: { key: 'list', text: 'Price it by hand.' } }).join() === 'Fewer than 5 priced listings of this unique.');
check('short form: the meaning of comparable is in Details', ps.lines(['Confidence: Medium. 10 sellers read, 0 comparable, 484 listings.', 'Comparable: a listing with a value within 35% of this item, from its lines.']).length === 1);
check('short form: the limit for listing is in Details', ps.lines(['Or skip: the day price is under 3 Ex.', 'Confidence: Medium. 9 sellers read, 41 listings.']).join(' / ') === 'Confidence: Medium. 9 sellers compared.' && ps.details(['Or skip: the day price is under 3 Ex.', 'Confidence: Medium. 9 sellers read, 41 listings.'])[0] === 'Limit for listing: 3 Ex.');
// An amount in Chaos Orbs has its value in Exalted Orbs beside it.
const orbs = { divine: 359, chaos: 15.4 };
const inEx = [ps.withEx('Sell in a day: 6 Chaos', orbs), ps.withEx('Sell in a day: 6 Chaos or more', orbs), ps.withEx('Sell in a day: 6 Chaos (92 Ex)', orbs), ps.withEx('Sell in a day: 2 Divine', orbs), ps.withEx('Sell in a day: 6 Chaos', {}), ps.lines(['Slow sale: 8 Chaos', 'Confidence: High. 9 sellers read.'], orbs)[0]];
check('card: Chaos Orbs with their value in Exalted Orbs', inEx.join(' / ') === 'Sell in a day: 6 Chaos (92 Ex) / Sell in a day: 6 Chaos (92 Ex) or more / Sell in a day: 6 Chaos (92 Ex) / Sell in a day: 2 Divine / Sell in a day: 6 Chaos / Slow sale: 8 Chaos (123 Ex)', inEx.join(' / '));
// A card with no measured figure keeps the lines that say where the figure comes from or why there is none.
check('short form: a card with no measured figure keeps its lines', ps.lines(['poe.ninja price of 2026-12-26.', 'Stack of 7: about 5.7 Divine.']).length === 2 && ps.lines(['Fewer than 5 priced listings of this unique.']).length === 1 && ps.lines(['From 40 measured checks.', 'Queued: next to run.', 'StashSage: model 3 Ex.', 'Rates: 1 Divine = 359 Ex.']).length === 2);
// The head: what to do, with the amount. v is a stored check, a payload or a verdict.
{
  const { checkView } = require('../src/main/checkView'), rate = { divine: 370, chaos: 15.4 };
  const head = (v) => ps.headOf(v, rate), amount = (ex, text) => ({ ex, text, note: '~b/o ' + text.toLowerCase() });
  const eq = (name, v, want) => { const got = head(v); check('head: ' + name, got === want, got); };
  eq('a day price', { kind: 'div', day: 10360, head: 'Sell in a day: 28 Divine', amount: amount(10360, '28 Divine') }, 'List at 28 Divine');
  eq('Chaos Orbs with the value in Exalted Orbs', { kind: 'ex', day: 108, head: 'Sell in a day: 7 Chaos', amount: amount(107.8, '7 Chaos') }, 'List at 7 Chaos (108 Ex)');
  eq('a lower bound', { kind: 'ex', day: 108, head: 'Sell in a day: 7 Chaos or more', amount: amount(107.8, '7 Chaos') }, 'List at 7 Chaos (108 Ex) or more');
  eq('under 3 Ex', { kind: 'skip', day: 0.6, head: 'List at 1 Exalted', amount: amount(1, '1 Exalted') }, 'Skip. Worth about 1 Ex');
  eq('one listing at 1 Ex is an estimate', { kind: 'skip', day: null, head: 'List at 1 Exalted', amount: amount(1, '1 Exalted') }, 'Skip. Worth about 1 Ex (estimate)');
  eq('Chaos Orbs from 1 Divine up with the value in Divine Orbs', { kind: 'div', day: 667, head: 'Sell in a day: 43 Chaos', amount: amount(662.2, '43 Chaos') }, 'List at 43 Chaos (1.8 Divine)');
  eq('the same for an estimate', { kind: 'div', head: 'Estimated from 2 listings: about 43 Chaos', amount: amount(662.2, '43 Chaos') }, 'List at 43 Chaos (1.8 Divine, estimate)');
  eq('a range has its first ask', { kind: 'ex', low: 92, high: 2960, head: 'Estimated: 92 Ex to 8 Divine', amount: amount(462, '30 Chaos'), lines: ['First ask: 30 Chaos. Lower it after a day. Lowest: 92 Ex.'] }, 'List at 30 Chaos (1.2 Divine)');
  eq('a range with the lower end as the first ask', { kind: 'ex', low: 92, high: 2960, head: 'Estimated: 92 Ex to 8 Divine', amount: amount(92.4, '6 Chaos'), lines: ['First ask: 6 Chaos or more. One exact match asks 8 Divine.'] }, 'List at 6 Chaos (92 Ex) or more');
  eq('two listings', { kind: 'ex', head: 'Estimated from 2 listings: about 45 Exalted', amount: amount(45, '45 Exalted') }, 'List at 45 Ex (estimate)');
  eq('two listings, in Chaos Orbs', { kind: 'ex', head: 'Estimated from 2 listings: about 9 Chaos', amount: amount(138.6, '9 Chaos') }, 'List at 9 Chaos (139 Ex, estimate)');
  eq('no search', { kind: 'est', head: 'Estimated: 5 to 290 Ex' }, 'Worth 5 to 290 Ex (estimate)');
  eq('no search, the lowest figure', { kind: 'est', head: 'Estimated: 1 Exalted', act: { key: 'skip' } }, 'Skip. Worth about 1 Ex (estimate)');
  eq('the lowest figure while the search runs', { kind: 'est', head: 'Estimated: 1 Exalted', done: false }, 'Worth about 1 Ex (estimate)');
  eq('no answer of the trade site', { kind: 'est', head: 'Estimated: about 152 Ex', act: { key: 'measure' } }, 'Check again. Worth about 152 Ex (estimate)');
  eq('no answer, and a line names the time', { kind: 'est', head: 'Estimated: about 152 Ex', act: { key: 'measure' }, lines: ['The trade site did not answer. Next search in 30 seconds.'] }, 'Worth about 152 Ex (estimate)');
  eq('too few listings', { kind: 'est', head: 'Estimated: 270 Ex to 60 Divine', act: { key: 'list' } }, 'Price it by hand. Worth 270 Ex to 60 Divine (estimate)');
  eq('the price of a tablet type', { kind: 'est', head: 'Estimated: about 15 Exalted (type only)', act: { key: 'list' }, lines: ['poe.ninja price of a Rare Temple Tablet, 2026-12-28. Modifiers and uses are not compared.'] }, 'List at 15 Ex (estimate)');
  eq('an upper bound', { kind: 'est', head: 'Estimated: 40 Exalted or less' }, 'List under 40 Ex (estimate)');
  eq('a stack', { kind: 'ex', head: 'About 1.3 Exalted each', lines: ['List: 10 for 12 Exalted.'] }, 'List 10 for 12 Ex');
  for (const h of ['Queued', 'Searching the trade site', 'Unidentified unique', 'No list price']) eq(h + ' stays', { kind: 'none', head: h, done: false }, h);

  // The stored check keeps its texts, and the Prices page reads the same bound from it.
  const stored = [
    { kind: 'ex', day: 108, est: 107.8, head: 'Sell in a day: 7 Chaos or more', lines: ['Slow sale: 9 Chaos or more', 'Confidence: Medium. 10 sellers read, 41 listings.'], amount: amount(107.8, '7 Chaos'), at: 1, url: 'https://x' },
    { kind: 'skip', day: 0.6, est: 1, head: 'List at 1 Exalted', lines: ['Or skip: the day price is under 3 Ex.', 'Confidence: High. 10 sellers read, 41 listings.'], amount: amount(1, '1 Exalted'), at: 1 },
    { kind: 'est', head: 'Estimated: 5 to 290 Ex', lines: ['Do: Check it again. No price was measured.', 'The trade site limit is near. Next search in 3 minutes.'], at: 1 }
  ];
  const before = JSON.stringify(stored), views = JSON.stringify(stored.map((c) => checkView(c, rate)));
  for (const c of stored) { ps.headOf(c, rate); ps.lines(c.lines, rate, c); ps.details(c.lines, rate, c); }
  check('head: the texts for the card change no stored check', JSON.stringify(stored) === before && JSON.stringify(stored.map((c) => checkView(c, rate))) === views && / or more$/.test(checkView(stored[0], rate).price), checkView(stored[0], rate).price);
}
// The range, the confidence and the group behind the figure in a few words.
{
  const rate = { divine: 370, chaos: 15.4 }, C = (why, more, v) => ps.lines(['Confidence: ' + why].concat(more || []), rate, v), counts = 'Counts: 10 sellers read, 3 comparable, 41 listings.';
  const eq = (name, got, want) => check(name, got === want, got);
  eq('confidence: high', C('High. 10 sellers read, 41 listings.')[0], 'Confidence: High. 10 sellers compared.');
  eq('confidence: asks far apart', C('Low. The middle ask is 3.5 times the day price.', [counts])[0], 'Confidence: Low. Asks differ widely.');
  eq('confidence: one equal item asks more', C('Low. The one exact match asks 8 Divine, 31 times the level of this group.', [counts, 'Exact match: 1 listing, asking 8 Divine. Too few to set a price.']).join(' / '), 'Confidence: Low. One equal item asks 8 Divine.');
  eq('confidence: under 4 sellers', C('Low. A day price needs 4 sellers.')[0], 'Confidence: Low. Under 4 sellers.');
  eq('confidence: the count limit of the site', C('Low. The site counts at most 10000 matches. Cheaper listings may be missing from the group.')[0], 'Confidence: Low. Too many listings to read.');
  eq('confidence: a wider group', C('Medium. 10 sellers read, 3 comparable, 41 listings.', ['Reasons: The listings of this group lack a searched line.'])[0], 'Confidence: Medium. No equal item among 10 sellers.');
  eq('confidence: a wider group beside equal items', C('Medium. 10 sellers read, 3 comparable, 41 listings.', ['Exact match: 2 listings, asking 216 Ex, 246 Ex. Too few to set a price.', 'Reasons: The listings of this group lack a searched line.'])[0], 'Confidence: Medium. 10 sellers of similar items.');
  eq('confidence: few sellers', C('Medium. 5 sellers read, 41 listings.', ['Reasons: Fewer than 7 sellers.'])[0], 'Confidence: Medium. 5 sellers compared.');
  eq('confidence: two asks far under the others', C('Medium. 10 sellers read, 41 listings.', ['Reasons: Two asks stand 40% or more under the asks that set the price.'])[0], 'Confidence: Medium. Two asks are 40% or more under the price.');
  eq('confidence: a reason without a short text stays', C('Low. A new reason.')[0], 'Confidence: Low. A new reason.');
  eq('confidence: the full reason is in Details', ps.details(['Confidence: Low. The middle ask is 3.5 times the day price.', counts], rate, { amount: { ex: 4440, text: '12 Divine' } }).join(' / '), 'Confidence: Low. Asks are far apart: the middle one is 3.5 times the price. / Sellers read: 10, 3 of them comparable. / Listings found: 41.');
  const look = 'Open the trade search before listing.', dear = { kind: 'div', url: 'https://x', amount: { ex: 4440, text: '12 Divine' } };
  check('a price from 100 Ex with a low confidence asks for a look at the trade search', C('Low. A new reason.', [], dear)[1] === look && !C('Medium. 5 sellers read, 41 listings.', [], dear).includes(look) && !C('Low. A new reason.', [], Object.assign({}, dear, { amount: { ex: 99, text: '99 Exalted' } })).includes(look) && !C('Low. A new reason.', [], Object.assign({}, dear, { url: '' })).includes(look));
  const G = (text, more) => C('High. 10 sellers read, 41 listings.', [text].concat(more || [])).slice(1).join(' / ');
  eq('group: every line', G('Basis: 10000 or more listings match all 3 searched modifiers. Cheapest 10: 1, 1, 2, 2, 2, 3 Ex.'), 'Found: 10,000 or more listings, all 3 lines equal. / Cheapest: 1, 1, 2, 2, 2 Ex.');
  eq('group: some of the lines', G('Basis: 41 listings have at least 3 of the 4 searched modifiers on the base type Abyss Tablet. Cheapest 2: 123, 154 Ex.'), 'Found: 41 listings, 3 of 4 lines equal. / Cheapest: 123, 154 Ex.');
  eq('group: named lines, the number of searched lines from the list of groups', G('Basis: 22 listings have Life, Spirit; at least 1 of 2 (Open prefixes:, Open suffixes:). Cheapest 2: 28, 30 Divine.', ['Groups read: all 5 modifiers: 0; 3 of 5 modifiers: 22 at 28 Divine. Each entry: x.']), 'Found: 22 listings, 3 of 5 lines equal. / Cheapest: 28, 30 Divine.');
  eq('group: a unique with one line', G('Basis: 17 listings of this unique have maximum Life 9 or more, with any other lines. Cheapest 2: 15, 77 Ex.', ['Groups read: all 6 lines: 1 from 1 Divine; maximum Life 9 or more: 17 at 154 Ex. Each entry: x.']), 'Found: 17 listings of this unique, 1 of 6 lines equal. / Cheapest: 15, 77 Ex.');
  eq('group: the DPS', G('Basis: 27 listings match the DPS. Cheapest 2: 10, 20 Divine.'), 'Found: 27 listings, DPS equal or higher. / Cheapest: 10, 20 Divine.');
  eq('group: listings with every line', G('Basis: 2 listings have all 4 searched modifiers, asking 15 Ex, 25 Ex.'), 'Equal items: 2, asking 15, 25 Ex.');
  eq('group: the equal items alone', C('Low. A day price needs 4 sellers.', ['Basis: 2 listings have Movement Speed, Life; Chaos resistance. Cheapest 2: 4, 45 Divine.', 'Exact match: 2 listings, asking 4 Divine, 45 Divine. Too few to set a price.']).join(' / '), 'Confidence: Low. Under 4 sellers. / Equal items: 2, asking 4, 45 Divine.');
  eq('group: unknown words are left out', G('Basis: 12 listings in a new way. Cheapest 2: 1, 2 Ex.'), 'Found: 12 listings. / Cheapest: 1, 2 Ex.');
  eq('Details: the searches', ps.details(['Confidence: High. 10 sellers read, 41 listings.', 'Groups read: all 4 modifiers: 1 from 1 Divine; 3 of 4 modifiers: 231 at 8 Ex. Each entry: listings, then the group price ("at") or the cheapest ask ("from").'], rate)[1], 'Searches: all 4 lines: 1 listing, from 1 Divine. 3 of 4 lines: 231 listings, price 8 Ex.');
  eq('Details: the search for the main lines is a sentence of its own', ps.details(['Confidence: High. 10 sellers read, 41 listings.', 'Groups read: all 4 modifiers: 17 at 7 Divine; the lead lines alone: 0. Each entry: x.'], rate)[1], 'Searches: all 4 lines: 17 listings, price 7 Divine. The main lines alone: 0 listings.');
  eq('Details: the ask behind the price, and the number of listings without a second word for the price', ps.details(['Confidence: High. 10 sellers read, 41 listings.', 'Day price: 5% under the second lowest ask, 6 Divine. Rounded up 5% to 6 Divine.', 'Fewer than 20 listings: the figure is an estimate from asking prices.', 'The site counts at most 10000 matches.'], rate).slice(1).join(' / '), 'Day price: 5% under the second lowest ask of 6 Divine. Rounded up 5% to 6 Divine. / Fewer than 20 listings. / The site counts at most 10,000 matches.');
  // One word for the listings found and one for the sellers compared.
  const wide = C('Medium. 10 sellers read, 10 comparable, 10000 or more listings.', ['Basis: 10000 or more listings match all 3 searched modifiers. Cheapest 2: 1, 1 Ex.', 'Reasons: More than 5000 listings in the group.']);
  check('a large group: the listings found and the listings compared have two words', wide[0] === 'Confidence: Medium. 10 of 10,000 or more listings compared.' && wide[1] === 'Found: 10,000 or more listings, all 3 lines equal.' && wide.filter((l) => /compared/i.test(l)).length === 1, wide.join(' / '));
  // An estimate under 3 Ex is a skip, as a measured price under 3 Ex is. A lower bound is none.
  const est = (head, more) => ps.headOf({ kind: 'est', head, act: { key: 'list' }, lines: more || [] }, rate), table = ['poe.ninja price of 2026-12-28, 40 listings.'];
  check('head: an estimate under 3 Ex says Skip, also with a table price', est('Estimated: about 1 Exalted', table) === 'Skip. Worth about 1 Ex (estimate)' && est('Estimated: about 2.4 Ex') === 'Skip. Worth about 2.4 Ex (estimate)' && est('Estimated: about 3 Exalted', table) === 'List at 3 Ex (estimate)' && est('Estimated: 1 Exalted or more', table) === 'Price it by hand. Worth 1 Ex or more (estimate)' && est('Estimated: 1 to 95 Ex') === 'Price it by hand. Worth 1 to 95 Ex (estimate)', [est('Estimated: about 1 Exalted', table), est('Estimated: about 3 Exalted', table), est('Estimated: 1 Exalted or more', table)].join(' ; '));
  eq('head: an item to wear keeps its action', ps.headOf({ kind: 'est', head: 'Estimated: about 2 Ex', act: { key: 'wear', text: 'Wear it' }, lines: [] }, rate), 'Wear it. Worth about 2 Ex (estimate)');
  eq('a search that found no equal item', ps.lines(['Do: Skip.', 'Not measured on the trade site.', 'Exact match: no listing.'], rate, { act: { key: 'list' } }).join(' / '), 'No equal item is on the trade site.');
  // A search the trade site did not take. at: the time of the result, 04:22.
  const at = new Date(2026, 11, 28, 4, 22, 0).getTime(), no = 'The trade site refuses searches from this address for now (403). Next search in 10 minutes.';
  eq('refusal: first on the card, with the time', ps.lines(['Do: Check it again. No price was measured.', 'Estimate from 185 earlier checks. Right in about 8 of 10 cases.', 'Not measured on the trade site.', no], rate, { at, act: { key: 'measure' } }).join(' / '), 'The trade site takes no search until 04:32. No price was measured. Check it again after that. / Estimate from 185 earlier checks. Right in about 8 of 10 cases.');
  eq('refusal: beside a measured price it is the last line', C('High. 10 sellers read, 41 listings.', ['One wider search did not run: ' + no], { at }).slice(-1)[0], 'One wider search did not run: the trade site takes no search until 04:32.');
  eq('request limit', ps.lines(['The trade site limit is near. Next search in 3 minutes.'], rate, { at })[0], 'The trade site limit is near. No price was measured. Check it again after 04:25.');
  eq('no connection', ps.lines(['Estimate from 9 earlier checks.', 'No connection to the trade site.'], rate, {})[0], 'No connection to the trade site. No price was measured.');
}
check('short form: craft base block without the repeated lines', ps.baseLines(['Open: 1 prefix, 2 suffixes.', 'Strong: x.', 'As is: y.', 'Steps and figures: z.']).join() === 'Open: 1 prefix, 2 suffixes.');

// ---------- the page ----------
{
  const { loadPage, visText } = require('./lib/dom'), on = {}, sent = [], later = [];
  const stop = () => 0;
  const p = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), {
    globals: { setInterval: stop, setTimeout: (f, ms) => { later.push({ f, ms }); return later.length; }, clearTimeout: stop },
    overlay: { onPrice: (f) => { on.price = f; }, onPriceOpened: (f) => { on.opened = f; }, onPriceOver: (f) => { on.over = f; }, act: (a) => sent.push(a), priceClose: (id) => sent.push({ type: 'close', id }), priceOpen: (id) => sent.push({ type: 'open', id }), priceCraft: (id) => sent.push({ type: 'craft', id }), priceMiss: () => { on.miss = (on.miss || 0) + 1; }, priceZones: (z) => { on.zones = z; } }
  });
  const base = { name: 'Storm Finger, Gold Ring', sub: 'Rings, Rare', kind: 'div', head: 'Sell in a day: 28 Divine', done: true, url: 'https://x', craft: true, lines: ['Slow sale: 36 Divine', 'Confidence: Medium. 14 asks.', 'Asks: 30'], brief: ['Slow sale: 36 Divine', 'Confidence: Medium. 14 asks.'], picks: [], foot: '' };
  const send = (cards) => on.price({ cards, maxH: 900, maxCols: 1, dir: 'left', colW: 520 });
  const find = (sel) => p.doc.querySelector(sel), shown = (sel) => find(sel).style.display !== 'none';
  send([Object.assign({ id: 1, note: '~b/o 28 divine' }, base)]);
  check('card: Sell in a day, Slow sale, Confidence, in this order', /Sell in a day: 28 Divine\s+Slow sale\s+36 Divine\s+Confidence\s+Medium\. 14 asks\./.test(visText(find('.card'))), visText(find('.card')).replace(/\n/g, ' | '));
  check('card: a copy button with the text of the price note', shown('.copy') && find('.copy').textContent === 'Copy ~b/o 28 divine');
  check('card: the copy button says where the text goes', find('.copy').title === 'Copies the price note. Paste it as the note of the item in the stash.', find('.copy').title);
  // The level of the confidence has a colour, a card that says Skip has none. A search the trade site did not take has the warning colour.
  const tone = (kind, brief) => { send([Object.assign({ id: 1, note: '~b/o 28 divine' }, base, { kind, brief })]); return p.doc.querySelectorAll('.lines .warn, .lines .good').map((e) => e.className + ': ' + e.textContent).join(' | '); };
  const tones = [tone('div', ['Confidence: Low. Asks differ widely.', 'Open the trade search before listing.']), tone('div', ['Confidence: High. 10 sellers compared.']), tone('div', ['Confidence: Medium. 5 sellers compared.']), tone('skip', ['Confidence: Low. Asks differ widely.']), tone('est', ['The trade site takes no search until 04:32. No price was measured. Check it again after that.', 'Estimate from 9 earlier checks.'])];
  // The short form of a card keeps a low confidence. price.css hides every other line there.
  const kept = (kind, level) => { send([Object.assign({ id: 1 }, base, { kind, brief: ['Slow sale: 7 Divine', 'Confidence: ' + level + '. Asks differ widely.', 'Found: 17 listings.'] })]); return p.doc.querySelectorAll('.lines .low').map((e) => e.textContent).join(); };
  const css = require('fs').readFileSync(path.join(__dirname, '..', 'renderer', 'price.css'), 'utf8');
  check('card: the short form keeps the low confidence of a price', kept('div', 'Low') === 'ConfidenceLow. Asks differ widely.' && kept('div', 'Medium') === '' && kept('skip', 'Low') === '' && /\.card\.short \.lines > :not\(\.low\)[^{]*\{ display: none; \}/.test(css) && !/\.card\.short \.lines[,\s{]*(?:,|\{)/.test(css), kept('div', 'Low') + ' | ' + kept('skip', 'Low'));
  check('card: the colours of the confidence and of a refusal', tones.join(' / ') === 'lv warn: Low. | warn: Open the trade search before listing. / lv good: High. /  /  / warn: The trade site takes no search until 04:32. No price was measured. Check it again after that.', tones.join(' / '));
  send([Object.assign({ id: 1, note: '~b/o 28 divine' }, base)]);
  p.fire(find('.copy'), 'pointerdown');
  p.fire(find('.copy'), 'click');
  check('card: one press copies once and says so for 3 seconds', sent.length === 1 && sent[0].type === 'copy' && sent[0].text === '~b/o 28 divine' && find('.copy').textContent === 'Copied' && later.some((t) => t.ms === 3000), JSON.stringify(sent));
  send([Object.assign({ id: 1, note: '~b/o 28 divine' }, base, { foot: 'Closes in 5 s' })]);
  check('card: new data in these 3 seconds keeps the word', find('.copy').textContent === 'Copied');
  later.filter((t) => t.ms === 3000).pop().f();
  check('card: then the button has its text again', find('.copy').textContent === 'Copy ~b/o 28 divine');
  check('card: no Listed or Sold on the card', !p.doc.querySelectorAll('button').some((b) => /Listed|Sold/.test(b.textContent)));
  send([Object.assign({ id: 2, note: '' }, base, { head: 'List within 5 Ex to 9 Ex', kind: 'ex' })]);
  check('card: no copy button without an amount', !shown('.copy') && p.doc.querySelectorAll('.card').length === 1);
  check('card: the zones of the card are reported', !!on.zones && on.zones.cards.length === 1 && on.zones.cards[0].rows.length === 2);
  // The window takes clicks for a moment after a press on a close button. A click where no card is any more is reported, and a click on the
  // text of a card that moved up to that place.
  p.fire(p.doc.body, 'pointerdown');
  const beside = on.miss || 0;
  p.fire(find('.lines'), 'pointerdown');
  const text = on.miss;
  for (const sel of ['.x', '.btn', '.more']) p.fire(find(sel), 'pointerdown');
  check('a click beside the buttons is reported once: beside the cards and on the text of a card', beside === 1 && text === 2 && on.miss === 2, [beside, text, on.miss].join(' '));
  // An upgrade for the build: one line between the price and the other lines. It stays in the short form.
  const UP = 'Upgrade for Gloves: damage +4.2%, life +3% (estimate)';
  send([Object.assign({ id: 3 }, base, { kind: 'skip', head: 'Worth about 1 Ex', up: UP, brief: ['Found: 12 listings.'] })]);
  check('card: the line of an upgrade stands under the price', new RegExp('Worth about 1 Ex\\s+' + UP.replace(/[+().]/g, '\\$&') + '\\s+Found').test(visText(find('.card'))), visText(find('.card')).replace(/\n/g, ' | '));
  check('card: the short form keeps this line', !/\.card\.short[^{]*\.up/.test(css) && /\.up:empty \{ display: none; \}/.test(css));
  send([Object.assign({ id: 3 }, base, { up: '' })]);
  check('card: no upgrade, no line', find('.up').textContent === '');
  check('card: no page errors', !p.errors.length, p.errors.join(' | '));
}

// ---------- the page with heights: a result under the pointer, a long press ----------
// 20 px a line or searched row, 60 px for the head, 40 px for the button row. A height set by the page counts as it is.
{
  const { loadPage, El } = require('./lib/dom'), on = {}, sent = [], px = (v) => parseInt(v, 10) || 0;
  const own = Object.getOwnPropertyDescriptor(El.prototype, 'offsetHeight'), rectOf = El.prototype.getBoundingClientRect;
  const isCard = (e) => e.classList.contains('card'), up = (e) => { while (e && !isCard(e)) e = e.parentNode; return e; };
  const foot = (c) => px(c.querySelector('.ft').style.height) || 40;
  const high = (c) => px(c.style.height) || (c.classList.contains('short') ? 100 : 100 + 20 * c.querySelectorAll('.lines > div').length);
  Object.defineProperty(El.prototype, 'offsetHeight', { configurable: true, get() { return isCard(this) ? high(this) : this.classList.contains('ft') ? foot(up(this)) : 20; } });
  El.prototype.getBoundingClientRect = function () {
    const c = up(this), y = px(c.style.top), h = high(c), b = this.classList.contains('ft') ? { y: y + h - foot(c), h: foot(c) } : this.classList.contains('hd') ? { y, h: 20 } : { y, h };
    return { left: px(c.style.left), top: b.y, width: px(c.style.width), height: b.h };
  };
  let clock = 1e6, later = [];
  const pass = (ms) => { clock += ms; const due = later.filter((t) => t.at <= clock); later = later.filter((t) => t.at > clock); due.forEach((t) => t.f()); };
  const p = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), {
    globals: { setInterval: () => 0, setTimeout: (f, ms) => { const t = { f, at: clock + ms }; later.push(t); return t; }, clearTimeout: (t) => { later = later.filter((x) => x !== t); }, Date: { now: () => clock } },
    overlay: { onPrice: (f) => { on.price = f; }, onPriceOpened() {}, onPriceOver: (f) => { on.over = f; }, act() {}, priceClose() {}, priceCraft() {}, priceMiss() {}, priceOpen: (id) => sent.push(id), priceZones: (z) => { on.zones = z; } }
  });
  const text = (n) => Array.from({ length: n }, (_, i) => 'line ' + i);
  const run = (id, n) => ({ id, name: 'Item ' + id, head: 'Estimated: 1 Divine', kind: 'est', done: false, url: true, lines: text(n), picks: [], foot: '' });
  const fin = (id, n) => ({ id, name: 'Item ' + id, head: 'Sell in a day: 1 Divine', kind: 'div', done: true, url: true, lines: text(n), brief: text(n), picks: [], foot: '' });
  const send = (cards, maxH) => on.price({ cards, maxH: maxH || 900, maxCols: 1, dir: 'left', colW: 520 });
  const zone = (id) => { const z = on.zones.cards.find((x) => x.id === id); return z ? z.box.y + ' ' + z.box.h + ' ' + z.rows[1].y : 'none'; };
  const over = (id) => { if (on.over) on.over(id); };
  send([run(1, 5)]);
  const at = zone(1);
  over(1);
  send([fin(1, 2)]);
  check('pointer on a card: a shorter result leaves its button row in place', zone(1) === at && at === '0 200 160', at + ' -> ' + zone(1));
  send([fin(1, 8)]);
  check('pointer on a card: a longer result leaves its button row in place', zone(1) === at, zone(1));
  over(0);
  pass(200);
  const soon = zone(1);
  pass(200);
  check('pointer off the card: it gets the height of its text after 0.3 seconds', soon === at && zone(1) === '0 260 220', soon + ' -> ' + zone(1));
  send([run(1, 5), fin(2, 3)]);
  const below = zone(2);
  over(2);
  send([fin(1, 2), fin(2, 3)]);
  check('pointer on the second card: a result in the first one does not move it', zone(2) === below && below === '200 160 320', below + ' -> ' + zone(2));
  send([fin(1, 2), fin(2, 3), run(3, 4)]);
  check('pointer on a card: a new card stands under it', zone(2) === below && zone(3) === '360 180 500', zone(3));
  over(0);
  pass(200);
  over(3); // the pointer went to the third card beside the cards
  send([fin(1, 2), fin(2, 6), run(3, 4)]);
  pass(400);
  check('pointer on its way to another card: no card moves', zone(2) === below && zone(3) === '360 180 500', zone(2) + ' / ' + zone(3));
  send([fin(1, 2), fin(2, 3), run(3, 4)]);
  over(0);
  pass(400);
  check('pointer off the cards: they close up', zone(2) === '140 160 260' && zone(3) === '300 180 440', zone(2) + ' / ' + zone(3));
  over(1);
  send([fin(1, 9), fin(2, 3), run(3, 4)], 420);
  check('no room at the kept heights: the cards are laid out as they are', on.zones.cards.length === 3 && on.zones.cards.every((z) => z.box.y + z.box.h <= 420), on.zones.cards.map((z) => z.box.y + '+' + z.box.h).join(' '));
  send([]);
  send([Object.assign(fin(5, 6), { brief: text(1) })]);
  over(5);
  p.fire(p.doc.querySelector('.more'), 'pointerdown');
  p.fire(p.doc.querySelector('.more'), 'click');
  check('Details under the pointer opens the card', zone(5) === '0 220 180', zone(5));
  // a press that is held for 0.7 seconds, two presses after another, a click with no press before it
  const btn = p.doc.querySelector('.btn');
  p.fire(btn, 'pointerdown'); clock += 700; p.fire(btn, 'click');
  check('a long press opens the trade search once', sent.length === 1, sent.length + ' times');
  clock += 2000;
  p.fire(btn, 'pointerdown'); clock += 90; p.fire(btn, 'click'); clock += 110; p.fire(btn, 'pointerdown'); clock += 90; p.fire(btn, 'click');
  check('a double click opens it once', sent.length === 2, sent.length + ' times');
  clock += 2000;
  p.fire(btn, 'click');
  check('a click with no press before it counts', sent.length === 3, sent.length + ' times');
  // nine checks and room for six short cards, the pointer on the third one
  send([]); over(0); pass(9000);
  const nine = (n) => Array.from({ length: 9 }, (_, i) => (i < n ? fin(i + 21, 2) : run(i + 21, 5)));
  send(nine(0), 600);
  const third = zone(23);
  over(23);
  send(nine(1), 600); pass(3100); send(nine(2), 600); pass(3100);
  check('more cards than room, pointer on one: results before it do not move it', third === '200 100 260' && zone(23) === third, third + ' -> ' + zone(23));
  check('more cards than room, pointer on one: the oldest finished cards leave, queued ones take their places', zone(21) === 'none' && zone(22) === 'none' && zone(27) === '0 100 60' && zone(28) === '100 100 160' && zone(29) === 'none', [21, 22, 27, 28, 29].map(zone).join(' / '));
  check('more cards than room, pointer on one: the cards after it keep their places', zone(24) === '300 100 360' && zone(25) === '400 100 460' && zone(26) === '500 100 560', [24, 25, 26].map(zone).join(' / '));
  over(0);
  pass(400);
  check('more cards than room, pointer off: the finished ones leave and the queued ones come', zone(23) === '0 100 60' && zone(21) === 'none' && zone(28) === '500 100 560', [23, 21, 28].map(zone).join(' / '));
  const fifth = zone(25);
  over(25);
  send(nine(3), 600); pass(3100);
  check('a finished card before the pointer leaves for lack of room: the others keep their places', fifth === '200 100 260' && zone(25) === fifth && zone(24) === '100 100 160' && zone(26) === '300 100 360' && zone(21) === 'none' && on.zones.hidden.includes(23), fifth + ' -> ' + zone(25) + ' ' + on.zones.hidden.join());
  over(0); pass(400);
  // Six finished cards fill the column. The pointer is on the fourth one, the first three are the oldest. Three new results follow one by one.
  send([]); pass(9000);
  let done = [31, 32, 33, 34, 35, 36].map((id) => fin(id, 5));
  send(done, 600); pass(3100);
  const fourth = zone(34), gone = [];
  over(34);
  for (const id of [37, 38, 39]) {
    done = done.concat(fin(id, 5));
    send(done, 600);
    gone.push(on.zones.hidden.join());
    done = done.filter((c) => !on.zones.hidden.includes(c.id)); // the main process takes them out of the stack
    pass(3100);
  }
  check('full column, pointer on a card: the oldest finished card leaves first, one for each new one', gone.join(' ') === '31 32 33', gone.join(' '));
  check('full column, pointer on a card: this card stays at its place', fourth === '300 100 360' && zone(34) === fourth && [35, 36, 37, 38, 39].every((id) => zone(id) !== 'none'), fourth + ' -> ' + zone(34) + ' | ' + [35, 36, 37, 38, 39].map(zone).join(' / '));
  over(0); pass(400);
  check('full column, pointer off: the cards stand in their order again', [34, 35, 36, 37, 38, 39].map((id) => parseInt(zone(id), 10)).join() === '0,100,200,300,400,500', [34, 35, 36, 37, 38, 39].map(zone).join(' / '));
  // The same with no pointer on a card, as for a pointer that lies still under the window.
  done = done.concat(fin(40, 5));
  send(done, 600);
  check('full column, no pointer: the oldest finished card leaves', on.zones.hidden.join() === '34' && zone(40) !== 'none', on.zones.hidden.join());
  // fourteen checks that end 1.2 seconds after another, room for six
  send([]); pass(9000);
  let cards = Array.from({ length: 14 }, (_, i) => run(i + 41, 5));
  const from = {}, to = {}, look = () => { cards = cards.filter((c) => !on.zones.hidden.includes(c.id) || !c.done); for (const c of cards) if (c.done && zone(c.id) !== 'none') { from[c.id] = from[c.id] || clock; to[c.id] = clock; } };
  send(cards, 600);
  for (let k = 0; k < 14; k++) { for (let t = 0; t < 12; t++) { pass(100); look(); } cards = cards.map((c) => (c.id === k + 41 ? fin(c.id, 2) : c)); send(cards, 600); look(); }
  pass(3100); look();
  const time = Array.from({ length: 14 }, (_, i) => (from[i + 41] ? to[i + 41] - from[i + 41] : -1));
  check('a dense series: each result is on screen for 3 seconds at least', time.every((t) => t >= 2900), time.join(' '));
  check('page with heights: no page errors', !p.errors.length, p.errors.join(' | '));
  Object.defineProperty(El.prototype, 'offsetHeight', own);
  El.prototype.getBoundingClientRect = rectOf;
}
// ---------- the page with widths: the word of a pressed button ----------
// 7 px a character of a button and 26 px around it. The closing line stands beside the buttons with 150 px left, else under them.
{
  const { loadPage, El } = require('./lib/dom'), on = {}, px = (v) => parseFloat(v) || 0;
  const own = Object.getOwnPropertyDescriptor(El.prototype, 'offsetHeight'), rectOf = El.prototype.getBoundingClientRect;
  const up = (e) => { while (e && !e.classList.contains('card')) e = e.parentNode; return e; };
  const wide = (b) => (b.style.display === 'none' ? 0 : Math.max(px(b.style.minWidth), b.textContent.length * 7 + 26));
  const foot = (c) => (c.querySelector('.ft').querySelectorAll('button').reduce((n, b) => n + wide(b), 0) + 150 > 494 ? 58 : 40);
  Object.defineProperty(El.prototype, 'offsetHeight', { configurable: true, get() { return this.classList.contains('card') ? px(this.style.height) || 160 + foot(this) : this.classList.contains('ft') ? foot(up(this)) : 20; } });
  El.prototype.getBoundingClientRect = function () { const c = up(this); return { left: 0, top: px(c.style.top), width: this.tag === 'button' ? wide(this) : 508, height: this.tag === 'button' ? 32 : c.offsetHeight }; };
  let later = [];
  const p = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), {
    globals: { setInterval: () => 0, setTimeout: (f, ms) => { later.push({ f, ms }); return later.length; }, clearTimeout() {} },
    overlay: { onPrice: (f) => { on.price = f; }, onPriceOpened: (f) => { on.opened = f; }, onPriceOver() {}, act() {}, priceClose() {}, priceOpen() {}, priceCraft() {}, priceMiss() {}, priceZones() {} }
  });
  const item = (id, done) => ({ id, name: 'Item ' + id, head: 'x', kind: 'ex', done, url: true, craft: true, note: '~b/o 1130 exalted', lines: [], picks: [], foot: '' });
  const under = () => { const c = p.doc.querySelectorAll('.card').map((e) => ({ y: px(e.style.top), h: e.offsetHeight })); return c.slice(1).every((x, i) => x.y >= c[i].y + c[i].h) ? '' : c.map((x) => x.y + '+' + x.h).join(' '); };
  for (const [sel, word] of [['.copy', 'Copied'], ['.btn', 'Opened']]) {
    on.price({ cards: [item(1, true), item(2, false)], maxH: 900, maxCols: 1, dir: 'left', colW: 520 });
    const b = p.doc.querySelector(sel), was = b.textContent;
    later = [];
    p.fire(b, 'pointerdown'); p.fire(b, 'click');
    if (sel === '.btn') on.opened({ id: 1, state: 'ok' });
    const said = b.textContent;
    on.price({ cards: [item(1, true), item(2, true)], maxH: 900, maxCols: 1, dir: 'left', colW: 520 }); // a result while the word stands
    later.filter((t) => t.ms === 3000).forEach((t) => t.f());
    check('after the word ' + word + ' no card lies over the next one', said === word && b.textContent === was && under() === '', under());
    on.price({ cards: [] });
  }
  // The small cards: "No item read" has its close button, a card of the gear capture (still) has none and reports no button row, so the window passes every click on.
  {
    let zones = null;
    const s = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), { globals: { setInterval: () => 0, setTimeout: () => 0, clearTimeout() {} }, overlay: { onPrice: (f) => { on.still = f; }, onPriceOpened() {}, onPriceOver() {}, act() {}, priceClose() {}, priceOpen() {}, priceCraft() {}, priceMiss() {}, priceZones: (z) => { zones = z; } } });
    const small = (still) => { on.still({ cards: [{ id: 0, notice: true, still, done: true, name: 'Boots saved', lines: ['8 of 18. Next: Helmet.'] }], maxH: 900, maxCols: 1, dir: 'left', colW: 520 }); const c = zones.cards[0]; return [s.doc.querySelector('.x').style.display === 'none', c.rows.length, Object.keys(c.buttons).length]; };
    const with1 = small(false), without = small(true), back = small(false), P = require('../src/pricePointer'), clean = P.cleanZones(zones), b = zones.cards[0].box;
    small(true);
    const at = P.pointerState({ x: b.x + 5, y: b.y + 5 }, { x: 0, y: 0 }, P.cleanZones(zones));
    check('a card of the gear capture takes no clicks and has no close button', !with1[0] && with1[1] === 2 && without[0] && without[1] === 0 && without[2] === 0 && !back[0] && back[1] === 2 && !!clean && at.over && !at.hover, JSON.stringify([with1, without, back, at]));
  }
  check('page with widths: no page errors', !p.errors.length, p.errors.join(' | '));
  // A press the main process acted for (onPricePress), and the page's own event of the same press.
  const sent = [], told = {};
  let clock = 1e6;
  const q = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), {
    globals: { setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, Date: { now: () => clock } },
    overlay: { onPrice: (f) => { told.price = f; }, onPriceOpened: (f) => { told.opened = f; }, onPricePress: (f) => { told.press = f; }, onPriceOver() {}, act: (a) => sent.push(a.type), priceClose: (id) => sent.push('close ' + id), priceOpen: (id) => sent.push('open ' + id), priceCraft: (id) => sent.push('craft ' + id), priceMiss: () => sent.push('miss'), priceDid: (r) => sent.push('did ' + r.kind + ' ' + r.id), priceZones: (z) => { told.zones = z; } }
  });
  const show = () => { clock += 5000; sent.length = 0; told.price({ cards: [item(1, true), item(2, true)], maxH: 900, maxCols: 1, dir: 'left', colW: 520 }); };
  const one = (sel) => q.doc.querySelector('.card').querySelector(sel), fire = (el, x, y) => { q.fire(el, 'pointerdown', { button: 0, clientX: x, clientY: y }); q.fire(el, 'click', { button: 0, clientX: x, clientY: y }); }, tell = (kind, id) => told.press({ kind, id, x: 70, y: 166 });
  show();
  check('page: the places of the buttons go with the layout', told.zones.cards.length === 2 && Object.keys(told.zones.cards[0].buttons).length > 0, JSON.stringify(told.zones.cards[0].buttons));
  tell('open', 1);
  const word = one('.btn').textContent;
  clock += 40; fire(one('.btn'), 70, 166);
  check('page: a told press on Trade search: the word Opening, and the own event after it sends nothing', word === 'Opening' && sent.join() === '', word + ' ' + sent.join());
  told.opened({ id: 1, state: 'back' });
  check('page: the state back gives the button its label at once', one('.btn').textContent === 'Trade search', one('.btn').textContent);
  show(); tell('open', 1); clock += 450; fire(one('.btn'), 70, 166);
  check('page: 450 ms later the event is a new press', sent.join() === 'open 1', sent.join());
  show(); tell('more', 1); const less = one('.more').textContent; clock += 30; fire(one('.more'), 350, 166);
  check('page: a told press on Details opens them once', less === 'Less' && one('.more').textContent === 'Less' && sent.join() === 'did more 1', less + ' ' + sent.join());
  show(); fire(one('.copy'), 240, 166); clock += 30; tell('copy', 1);
  check('page: the own event first, then the told press: one copy', sent.join() === 'did copy 1,copy', sent.join());
  show(); tell('close', 1); clock += 100; fire(q.doc.querySelectorAll('.card')[1].querySelector('.x'), 72, 168);
  check('page: the event of a told press on the next card at the same place is dropped', sent.join() === '', sent.join());
  show(); tell('close', 1); clock += 185; fire(q.doc.querySelectorAll('.card')[1].querySelector('.x'), 486, 225);
  check('page: a press at another place counts', sent.join() === 'close 2', sent.join());
  check('page with told presses: no page errors', !q.errors.length, q.errors.join(' | '));
  Object.defineProperty(El.prototype, 'offsetHeight', own);
  El.prototype.getBoundingClientRect = rectOf;
}
// ---------- the page with places: the press areas of the buttons ----------
// The card of 2026-12-28T17:46:24Z with the places the page has in Chrome at 100%: four buttons, the closing line under them.
{
  const { loadPage, El } = require('./lib/dom'), fs = require('fs'), { makePresses, LAG_MS } = require('../src/main/pricePress'), on = {}, sent = [], px = (v) => parseFloat(v) || 0;
  const own = Object.getOwnPropertyDescriptor(El.prototype, 'offsetHeight'), rectOf = El.prototype.getBoundingClientRect, up = (e) => { while (e && !e.classList.contains('card')) e = e.parentNode; return e; };
  let high = 434, two = false, clock = 1e6; // two: Details stands on a second line
  const AT = { hd: [15, 11, 478, 20], x: [473, 9, 28, 26], ft: [7, -66.27, 494, 61], btn: [15, -61.27, 99.7, 33], craft: [120.7, -60.77, 52.86, 32], copy: [179.56, -60.77, 140.86, 32], more: [326.42, -60.77, 63.03, 32], box: [0, 0, 508, 0] }; // under 0: from the lower edge of the box
  Object.defineProperty(El.prototype, 'offsetHeight', { configurable: true, get() { return this.classList.contains('card') ? high : this.classList.contains('ft') ? 61 : 20; } });
  El.prototype.getBoundingClientRect = function () {
    const c = up(this), k = c && Object.keys(AT).find((n) => this.classList.contains(n));
    if (!k || this.style.display === 'none') return { left: 0, top: 0, width: 0, height: 0 };
    const [x, y, w, h] = k === 'more' && two ? [15, -60.77, 63.03, 32] : AT[k], more = two && k !== 'more' && y < 0 ? 35 : 0, top = px(c.style.top) + 6;
    return { left: px(c.style.left) + 6 + x, top: top + (y < 0 ? high - 12 + y - more : y), width: w, height: k === 'box' ? high - 12 : k === 'ft' ? h + more : h };
  };
  const p = loadPage(path.join(__dirname, '..', 'renderer', 'price.html'), {
    globals: { setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, Date: { now: () => clock } },
    overlay: { onPrice: (f) => { on.price = f; }, onPriceOpened() {}, onPricePress: (f) => { on.press = f; }, onPriceOver() {}, act: (a) => sent.push(a.type), priceClose: (id) => sent.push('close ' + id), priceOpen: (id) => sent.push('open ' + id), priceCraft: (id) => sent.push('craft ' + id), priceMiss: () => sent.push('miss'), priceDid: (r) => sent.push(r.kind + ' ' + r.id), priceZones: (z) => { on.zones = z; } }
  });
  const item = (id, more) => Object.assign({ id, name: 'Item ' + id, head: 'List at 11 Ex', kind: 'ex', done: true, url: true, craft: true, note: '~b/o 11 exalted', lines: ['a', 'b'], brief: ['a'], picks: [], foot: 'Closes after 5 seconds.' }, more);
  const send = (list) => { clock += 5000; on.price({ cards: list, maxH: 1352, maxCols: 1, dir: 'left', colW: 520 }); clock += 5000; }, zones = () => pp.cleanZones(on.zones), areas = (i) => Object.entries(on.zones.cards[i || 0].buttons).map(([k, r]) => k + ' ' + [r.x, r.y, r.w, r.h].join(' ')).join(', ');
  // A press at a place: on the button that holds it, else on the row or the text. Returns what the page did.
  const CLS = { x: 'close', btn: 'open', craft: 'craft', copy: 'copy', more: 'more' };
  const press = (x, y, button) => {
    const inside = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height; };
    const card = p.doc.querySelectorAll('.card').find((c) => c.style.display !== 'none' && inside(c.querySelector('.box'))), el = card ? card.querySelectorAll('button').find(inside) || card.querySelector('.ft') : p.doc.body;
    sent.length = 0;
    const e = { button: button || 0, clientX: x, clientY: y };
    p.fire(el, 'pointerdown', e); p.fire(el, 'click', e);
    return sent.filter((s) => s !== 'copy').join('+');
  };
  const one = (x, y, button) => { clock += 1000; return press(x, y, button); };
  send([item(1)]);
  check('press area: the row of a button, 14 px to its sides, the middle of the gap between two', areas() === 'close 465 11 49 32, open 7 356 117 72, craft 124 356 59 72, copy 183 356 147 72, more 330 356 79 72', areas());
  const c = on.zones.cards[0].buttons.close;
  check('press area: the close button has 28 by 28 px or more', c.w >= 28 && c.h >= 28, c.w + ' by ' + c.h);
  const near = [one(70, 383), one(8, 383), one(70, 358), one(70, 411), one(70, 426), one(150, 411), one(408, 383), one(466, 28), one(513, 12)].join();
  check('page: a press beside a button acts on it: left, over and under Trade search, under Craft, right of Details, left of close and in the corner', near === 'open 1,open 1,open 1,open 1,open 1,craft 1,more 1,close 1,close 1', near);
  const gap = [one(121, 383), one(123, 383), one(124, 383), one(126, 383)].join();
  check('page: the border between Trade search and Craft is the middle of the gap', gap === 'open 1,open 1,craft 1,craft 1', gap);
  const far = [one(415, 383), one(480, 383), one(100, 28), one(460, 28), one(70, 200), one(70, 340), one(70, 600)].join();
  check('page: a press far from every button does nothing and is reported', far === 'miss,miss,miss,miss,miss,miss,miss', far);
  check('page: the right mouse button beside a button does nothing', one(8, 383, 2) === 'miss' && one(70, 411, 2) === 'miss');
  // Every place of the card: the page and the helper's line press the same button. The program takes the clicks at each of them.
  let differ = [], outside = 0, took = 0;
  for (let y = 2; y < 434; y += 3) for (let x = 1; x < 520; x += 3) {
    const got = one(x, y), b = pp.buttonAt({ x, y }, zones()), st = pp.pointerState({ x, y }, { x: 0, y: 0 }, zones());
    if (got !== 'miss') { took++; if (!st.hover) outside++; if (/more/.test(got)) one(x, y); } // Details is closed again
    if ((got === 'miss' ? '' : got) !== (b ? b.kind + ' 1' : '')) differ.push(x + ',' + y + ' ' + got + '/' + (b && b.kind));
  }
  check('page and helper: the same button at every place of the card, and the window takes the clicks there', !differ.length && !outside && took > 2000, differ.length + ' differ, ' + outside + ' outside, ' + took + ' on a button ' + differ.slice(0, 3).join(' | '));
  // One press, two reports, beside a button.
  clock += 1000; sent.length = 0; on.press({ kind: 'open', id: 1, x: 8, y: 383 }); clock += 40;
  check('page: a told press beside Trade search and the own event of it act once', press(8, 383) === '', sent.join());
  { let t = 5000; const m = makePresses({ has: () => true, now: () => t }); m.report(zones()); t += 1000; const a = m.page('open', 1, t); t += 30; const b = m.helper({ x: 8, y: 383 }); t += 1000; const d = m.helper({ x: 123, y: 411 }), e = m.page('open', 1, t), f = m.helper({ x: 480, y: 383 }); check('program: the same press beside a button by both ways acts once', a === true && !!b.same && !!d && d.kind === 'open' && e === false && f === null, JSON.stringify([a, b, d, e, f])); }
  // A running card has Trade search alone. A card without a link starts with Craft. A small card has no row.
  send([item(2, { done: false, craft: false, note: '', brief: null })]);
  check('press area: Trade search alone', areas() === 'close 465 11 49 32, open 7 356 128 72' && one(125, 383) === 'open 2' && one(136, 383) === 'miss', areas());
  send([item(3, { url: false })]);
  check('press area: a button that is hidden has none', areas() === 'close 465 11 49 32, craft 113 356 70 72, copy 183 356 147 72, more 330 356 79 72' && one(70, 383) === 'miss', areas());
  send([item(4, { notice: true })]);
  check('press area: a small card has its close button only', areas() === 'close 465 11 49 32', areas());
  two = true; send([item(5)]);
  check('press area: buttons on two lines have the border in the middle between the lines', areas() === 'close 465 11 49 32, open 7 321 117 45, craft 124 321 59 107, copy 183 321 158 107, more 7 366 91 62' && one(40, 365) === 'open 5' && one(40, 366) === 'more 5', areas());
  two = false;
  // Two cards: no area reaches the other card. The cards change places in the moment of a press: the layout before counts for LAG_MS, as for the helper's line.
  send([item(6), item(7)]);
  const low = on.zones.cards[0].buttons.open, top = on.zones.cards[1].buttons.close;
  check('press area: none leaves the box of its card', low.y + low.h <= 428 && top.y >= 440 && one(70, 429) === 'miss', low.y + low.h + ' ' + top.y);
  const swap = (ms) => { send([item(6), item(7)]); on.price({ cards: [item(8), item(6)], maxH: 1352, maxCols: 1, dir: 'left', colW: 520 }); clock += ms; return press(70, 383) + ' ' + pp.buttonAt({ x: 70, y: 383 }, zones()).id; };
  check('page: a card changed its place just before the press: the button that stood there counts, later the one that stands there', [swap(10), swap(LAG_MS - 1), swap(LAG_MS + 1)].join() === 'open 6 8,open 6 8,open 8 8', [swap(10), swap(LAG_MS - 1), swap(LAG_MS + 1)].join());
  send([item(6), item(7)]); clock += 1000; press(487, 28); on.price({ cards: [item(7)], maxH: 1352, maxCols: 1, dir: 'left', colW: 520 }); clock += 40;
  check('page: a card that is closed does not count: the next one at its place does', press(487, 28) === 'close 7', sent.join());
  // The button row of a held card keeps its place: every other part stands in .mid, which is cut.
  const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'price.css'), 'utf8'), box = p.doc.querySelector('.box').children.map((e) => e.className).join();
  check('held card: what grows is cut in .mid and moves no button row', box === 'hd,mid,ft' && /\.card\.keep \.mid \{ flex: 0 1 auto; min-height: 0;[^}]*overflow: hidden; \}/.test(css), box);
  const pad = (f) => (/\bROW_PAD = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')) || [])[1], lag = (/\bLAG_MS = (\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'renderer/price.js'), 'utf8')) || [])[1];
  check('page and program: the same space round a row and the same time for the layout before', pad('renderer/price.js') === pad('src/pricePointer.js') && Number(lag) === LAG_MS, [pad('renderer/price.js'), pad('src/pricePointer.js'), lag, LAG_MS].join());
  check('page with places: no page errors', !p.errors.length, p.errors.join(' | '));
  Object.defineProperty(El.prototype, 'offsetHeight', own);
  El.prototype.getBoundingClientRect = rectOf;
}
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
