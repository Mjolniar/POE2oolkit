'use strict';
// Checks of the price window's card list, check order and result store (src/priceStack.js) and of the column
// layout (renderer/priceLayout.js). Run: node scripts/test-price-stack.js
const ps = require('../src/priceStack');
const lay = require('../renderer/priceLayout');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };

// ---- requests
let s = ps.makeStack();
const T = 1000000;
check('new item: a check is queued', s.decide('A', T).kind === 'new');
const a = s.add({ key: 'A' }), b = s.add({ key: 'B' }), c = s.add({ key: 'C' });
check('cards keep the order they were asked for', s.cards.map((x) => x.key).join() === 'A,B,C' && a.id < b.id && b.id < c.id);
check('the same item while queued: dropped', s.decide('A', T).kind === 'ignore' && s.decide('C', T).kind === 'ignore');
check('the oldest queued check runs first', s.next() === a);
a.state = 'running';
check('the same item while running: dropped', s.decide('A', T).kind === 'ignore');
check('one check at a time: the next queued one is B', s.next() === b);
check('checks ahead of a card', s.ahead(a.id) === 0 && s.ahead(b.id) === 1 && s.ahead(c.id) === 2);
a.state = 'done'; a.kept = true;
check('finished card on screen: the card stays', s.decide('A', T).kind === 'shown' && s.decide('A', T).card === a);
check('checks ahead after one finished', s.ahead(b.id) === 0 && s.ahead(c.id) === 1 && s.busy());
b.state = 'done'; b.kept = false;
check('finished card with a result that was not kept: checked again', s.decide('B', T).kind === 'retry');
c.cancelled = true;
check('a dropped check does not run', s.next() === null);
s.remove(c.id);
check('no queued or running card: not busy', !s.busy() && s.cards.length === 2 && s.get(c.id) === null);

// ---- result store
s.store.put('A', { payload: { head: 'x' }, url: 'u' }, T);
s.clear();
check('stored result is shown again', s.decide('A', T + 60000).kind === 'stored' && s.decide('A', T + 60000).entry.payload.head === 'x' && s.decide('A', T + 60000).entry.at === T);
check('stored result ends after 30 minutes', s.decide('A', T + ps.STORE_MS - 1).kind === 'stored' && s.decide('A', T + ps.STORE_MS).kind === 'new' && s.store.size === 0);
check('an item with no stored result is new', s.decide('Z', T).kind === 'new');
s = ps.makeStack({ storeMax: 3 });
for (const k of ['a', 'b', 'c', 'd']) s.store.put(k, { payload: {} }, T);
check('the store drops its oldest result when full', s.store.size === 3 && s.decide('a', T).kind === 'new' && s.decide('d', T).kind === 'stored');
s.store.put('b', { payload: { n: 2 } }, T + 5);
s.store.put('e', { payload: {} }, T + 6);
check('a result stored again counts as new', s.decide('b', T + 7).kind === 'stored' && s.decide('c', T + 7).kind === 'new');
check('time text', ps.agoText(20000) === 'under a minute ago' && ps.agoText(61000) === '1 minute ago' && ps.agoText(12.5 * 60000) === '12 minutes ago');

// ---- card limit
s = ps.makeStack({ cardMax: 3 });
const x1 = s.add({ key: '1' }), x2 = s.add({ key: '2' }), x3 = s.add({ key: '3' });
check('full stack of unfinished checks: the request is not taken', s.add({ key: '4' }) === null && s.cards.length === 3);
x2.state = 'done';
const x4 = s.add({ key: '4' });
check('full stack: the oldest finished card leaves', !!x4 && s.cards.map((x) => x.key).join() === '1,3,4' && x1.id && x3.id);
{
  let on = 0;
  const h = ps.makeStack({ cardMax: 3, held: () => on });
  for (const k of ['1', '2', '3']) h.add({ key: k, state: 'done' });
  on = h.cards[0].id;
  h.add({ key: '4', state: 'done' });
  const first = h.cards.map((x) => x.key).join();
  on = 0;
  h.add({ key: '5', state: 'done' });
  check('full stack: the card under the pointer stays, the next oldest leaves', first === '1,3,4' && h.cards.map((x) => x.key).join() === '3,4,5', first + ' ' + h.cards.map((x) => x.key).join());
}

// ---- layout. Heights in pixels, column height 1000.
const item = (full, done, short) => ({ full, short: short || 140, done: !!done });
let o = lay.columns([item(300), item(300), item(300)], 1000, 2);
check('cards fill one column from the top', o.cols === 1 && o.pos.map((p) => p.col + ':' + p.y).join() === '0:0,0:300,0:600' && o.height === 900);
o = lay.columns([item(300), item(300), item(300), item(300), item(300)], 1000, 2);
check('a card that does not fit starts the next column', o.cols === 2 && o.pos.map((p) => p.col + ':' + p.y).join() === '0:0,0:300,0:600,1:0,1:300' && o.pos.every((p) => !p.short));
o = lay.columns([item(1400)], 1000, 2);
check('a card taller than the column stands alone', o.cols === 1 && o.pos[0].y === 0);
// seven finished cards of 300 need three columns; two are allowed
o = lay.columns(new Array(7).fill(0).map(() => item(300, true)), 1000, 2);
check('finished cards only: the oldest take the short form', o.cols === 2 && o.pos.every(Boolean) && o.pos[0].short && !o.pos[6].short, o.pos.map((p) => (p.short ? 's' : 'f') + p.col).join(' '));
check('only as many cards are shortened as needed', o.pos.filter((p) => p.short).length === 2, String(o.pos.filter((p) => p.short).length));
// twenty finished cards: all short is 2800 px, two columns hold 2000
o = lay.columns(new Array(20).fill(0).map(() => item(300, true)), 1000, 2);
check('still too many: the oldest finished cards are left out', o.cols === 2 && o.pos[0] === null && o.pos[19] !== null && o.pos.filter(Boolean).length === 14, String(o.pos.filter(Boolean).length));
// two finished and three unfinished cards of 300 in one column of 1000: 1500 is too much
o = lay.columns([item(300, true), item(300, true), item(300), item(300), item(300)], 1000, 1);
check('columns full: unfinished cards are shortened first, then the oldest finished', o.cols === 1 && o.pos.map((p) => (p.short ? 's' : 'f')).join('') === 'sfsss', o.pos.map((p) => (p.short ? 's' : 'f')).join(''));
o = lay.columns([item(300, true), item(300, true), item(300), item(300)], 1000, 1);
check('unfinished cards shortened are enough: finished cards stay full', o.pos.map((p) => (p.short ? 's' : 'f')).join('') === 'ffss' && o.height === 880, o.pos.map((p) => (p.short ? 's' : 'f')).join('') + ' ' + o.height);
// nine unfinished cards and one column: all short is 1260
o = lay.columns(new Array(9).fill(0).map(() => item(300, false)), 1000, 1);
check('unfinished cards only: all short, the newest are left out', o.cols === 1 && o.pos[0] !== null && o.pos[0].short && o.pos[8] === null && o.pos.filter(Boolean).length === 7, String(o.pos.filter(Boolean).length));
o = lay.columns([item(300, true)].concat(new Array(8).fill(0).map(() => item(300, false))), 1000, 1);
check('finished cards are left out before unfinished ones', o.pos[0] === null && o.pos.slice(1, 8).every(Boolean) && o.pos[8] === null, o.pos.map((p) => (p ? 1 : 0)).join(''));
// a card with open details, 600 high, and three finished ones of 300 in one column of 1000
o = lay.columns([Object.assign(item(600, true), { open: true }), item(300, true), item(300, true)], 1000, 1);
check('a card with open details keeps its full form, the others are shortened', o.pos[0] && !o.pos[0].short && o.pos.slice(1).every((p) => p && p.short), o.pos.map((p) => (p ? (p.short ? 's' : 'f') : '-')).join(''));
o = lay.columns([Object.assign(item(800, true), { open: true }), item(300, true), item(300, true)], 1000, 1);
check('no room: a card with open details is the last one to leave', o.pos[0] && !o.pos[0].short && !o.pos[1] && !!o.pos[2], o.pos.map((p) => (p ? (p.short ? 's' : 'f') : '-')).join(''));
o = lay.columns([item(300, true), item(300, true), item(300, true), Object.assign(item(90, true, 90), { notice: true })], 900, 1);
check('no room for a message: it is left out, no card is changed', o.pos.slice(0, 3).every((p) => p && !p.short) && o.pos[3] === null, o.pos.map((p) => (p ? (p.short ? 's' : 'f') : '-')).join(''));
// a result that came a moment ago, and the cards the pointer holds
const form = (x) => x.pos.map((p) => (p ? (p.short ? 's' : 'f') : '-')).join('');
const FRESH = { fresh: true }, HELD = { held: true };
o = lay.columns([Object.assign(item(300, true), FRESH)].concat(new Array(8).fill(0).map(() => item(300, false))), 1000, 1);
check('a new result stays, the newest queued cards are left out', form(o) === 'sssssss--', form(o));
o = lay.columns([item(300, true), Object.assign(item(300, true), FRESH)].concat(new Array(7).fill(0).map(() => item(300, false))), 1000, 1);
check('an older finished card leaves before a queued one', form(o) === '-sssssss-', form(o));
o = lay.columns(new Array(9).fill(0).map(() => Object.assign(item(300, true), FRESH)), 1000, 1);
check('new results only: the oldest are left out', form(o) === '--sssssss', form(o));
o = lay.columns([Object.assign(item(140, true), HELD), Object.assign(item(140), HELD)].concat(new Array(7).fill(0).map(() => Object.assign(item(300, true), FRESH))), 1000, 1);
check('the card under the pointer and the ones before it stay', form(o) === 'ff--sssss', form(o));
o = lay.columns(new Array(9).fill(0).map(() => Object.assign(item(140), HELD)), 1000, 1);
check('held cards only: the newest are left out', form(o) === 'fffffff--', form(o));
// The third card is fixed at y 280, under the pointer. The others go around it.
const place = (x) => x.pos.map((p) => (p ? p.col + ':' + p.y : '-')).join(' ');
const AT = { held: true, at: { col: 0, y: 280 } }, was = (y) => ({ was: { col: 0, y } });
o = lay.columns([item(140, true), item(140, true), Object.assign(item(140, true), AT), item(140, true), item(140, true)], 1000, 1);
check('a fixed card: the others take the free places in order', place(o) === '0:0 0:140 0:280 0:420 0:560', place(o));
o = lay.columns([Object.assign(item(140, true), was(140)), Object.assign(item(140, true), AT), Object.assign(item(140, true), was(420)), item(140, true)], 700, 1);
check('a fixed card: a new card takes the place that got free, the others stay', place(o) === '0:140 0:280 0:420 0:0', place(o));
o = lay.columns([Object.assign(item(140, true), was(100)), Object.assign(item(140, true), AT), item(140, true), item(140, true)], 560, 1);
check('a fixed card: with too little room for the last places the others move', place(o) === '0:0 0:280 0:140 0:420', place(o));
o = lay.columns([item(140, true), item(140, true), Object.assign(item(140, true), AT), item(140, true), item(140, true)], 560, 1);
check('a fixed card: with no room the oldest finished one leaves', place(o) === '- 0:0 0:280 0:140 0:420', place(o));
o = lay.columns([Object.assign(item(140, true), { held: true, at: { col: 1, y: 0 } }), item(300, true), item(300, true), item(300, true), item(300, true)], 700, 2);
check('a fixed card in the second column', o.pos[0].col === 1 && o.pos[0].y === 0 && o.cols === 2 && o.pos.every(Boolean), place(o));
o = lay.columns([Object.assign(item(900, true), { held: true, at: { col: 0, y: 0 } }), item(300, true), item(300, true)], 1000, 1);
check('a fixed card with no room beside it: it is the last one', place(o) === '0:0 - -', place(o));
check('no cards', lay.columns([], 1000, 2).cols === 0 && lay.columns([], 1000, 2).pos.length === 0);
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
