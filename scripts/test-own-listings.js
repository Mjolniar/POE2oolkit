'use strict';
// Checks of src/main/ownListings.js: the user's own listings. Files go to a temporary folder. No request.
// Run: node scripts/test-own-listings.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const safeFile = require('../src/safeFile');
const { makeOwnListings } = require('../src/main/ownListings');

let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const HOUR = 3600e3;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-own-')), file = path.join(root, 'capture', 'own-listings.json');
let t = Date.UTC(2026, 11, 27, 12);
const log = [];
const open = (f) => makeOwnListings({ file: f || file, safeFile, rates: () => ({ exalted: 1, chaos: 15, divine: 360 }), now: () => t, log: (x) => log.push(x) });
const textOf = (name, note) => 'Item Class: Rings\r\nRarity: Rare\r\n' + name + '\r\nGold Ring\r\n--------\r\nItem Level: 80\r\n' + (note ? '--------\r\nNote: ' + note + '\r\n' : '');
const item = (name, o) => Object.assign({ id: 1, at: t, name: name + ', Gold Ring', sub: 'Rings, Rare', cls: 'Rings', est: 20, low: null, high: null, text: textOf(name, o && o.note) }, o);

const own = open();
const a = item('A', { amount: { value: 2, currency: 'divine', ex: 720, text: '2 Divine' }, day: 700, slow: 900, confidence: 'High' });

// the ask
check('ask: the amount of the check', own.listed(a).ask.text === '2 Divine' && own.of(a).ask.ex === 720 && own.of(a).day === 700);
check('listed twice: no second entry', own.listed(a) === null && own.view().listed.length === 1);
check('ask: the price note comes first', own.listed(item('B', { note: '~b/o 40 chaos', amount: a.amount })).ask.ex === 600);
check('ask: from the measured price', own.listed(item('C')).ask.text === '20 Exalted', own.of(item('C')).ask.text);
check('ask: a range gives none', own.listed(item('D', { est: 300, low: 100, high: 900 })).ask === null);
check('ask: another currency has no value', own.listed(item('E', { note: '~price 3 annul' })).ask.ex === null && own.of(item('E')).ask.text === '3 annul');
check('no item text, no entry', own.listed(item('F', { text: '' })) === null && own.sold(null) === null && own.listed(null) === null);
check('typed asks', ['15 ex', '1.5 div', '40 Chaos', '2 divine orbs', '3c', '1,500 ex', '12,000.5 ex'].every(own.isAsk) && !['', '15', '0 ex', '1,50 ex', '15,00 ex', '1500,000 ex', 'x div', '-2 ex', '5 annul'].some(own.isAsk));

// the times
t += 5 * HOUR;
check('a new ask keeps the old one', own.setAsk(1, '1.5 div').ask.ex === 540 && own.of(a).was.length === 1 && own.of(a).was[0].to - own.of(a).was[0].at === 5 * HOUR);
check('the same ask changes nothing', own.setAsk(1, '1.5 divine') === null && own.of(a).was.length === 1);
t += 20 * HOUR;
check('a sale 20 hours after the last ask counts as within a day', own.sold(a).state === 'sold' && own.view().sold === 1 && own.view().day === 1);
check('an ended entry takes no ask and no second end', own.setAsk(1, '9 ex') === null && own.end(1, 'removed') === null && own.sold(a) === null);
t += 30 * HOUR;
const b = own.of(item('B', { note: '~b/o 40 chaos' }));
own.end(b.n, 'sold');
check('a sale after 55 hours does not', own.view().sold === 2 && own.view().day === 1);
check('the ended list: newest first', own.view().ended.map((e) => e.name[0]).join('') === 'BA');

// the same text again
const again = Object.assign({}, a, { id: 9, at: t + 1 });
check('an item checked again after its sale is a new item', own.of(a).state === 'sold' && own.of(again) === null);
t += HOUR;
const second = own.listed(again);
check('it gets an entry of its own', second.n !== 1 && second.key === own.of(a).key);
check('the old sale cannot be taken back while the new entry is listed', own.undo(1) === null);
own.end(second.n, 'removed');
check('taken down: free for a new report', own.of(again) === null && own.view().ended[0].state === 'removed');
check('undo puts the listing back', own.undo(second.n).state === 'listed' && own.of(again).end === null);

// a copied item
check('a copied listing with a new note', own.seen(textOf('C', '~b/o 12 exalted')).ask.text === '12 Exalted' && own.of(item('C')).was.length === 1);
check('a copied item with a note that is not listed here is left alone', own.seen(textOf('Z', '~b/o 12 exalted')) === null && own.seen('') === null);
check('a copy without its note: a listing with a note was taken down, a reported one without a note stays', own.seen(textOf('C')).state === 'removed' && own.of(item('C')) === null && own.seen(textOf('E')).state === 'removed' && own.view().listed.length === 2 && own.seen(textOf('D')) === null && own.of(item('D')).state === 'listed');
own.listed(item('D', { est: 300, low: 100, high: 900 }));
const d = own.view().listed.find((e) => e.name[0] === 'D');
check('a first ask later: no old ask', own.setAsk(d.n, '1 div').was.length === 0);

// the file
const before = JSON.stringify(own.view());
check('a restart keeps the list', JSON.stringify(open().view()) === before && JSON.parse(fs.readFileSync(file, 'utf8')).note.length > 0);
const next = open();
check('numbers go on after a restart', next.sold(item('G')).n === 7, String(next.view().ended[0].n));
fs.copyFileSync(file, file + '.bak'); // safeFile makes it at the first save after a start
fs.writeFileSync(file, '{"listings":[{"key"');
check('a damaged file: the copy is read', open().view().listed.length > 0 && log.some((x) => /own listings/.test(x)), log[log.length - 1]);
const lone = path.join(root, 'lone', 'own-listings.json');
fs.mkdirSync(path.dirname(lone));
fs.writeFileSync(lone, 'x');
const l = open(lone);
check('a damaged file with no copy: an empty list, the file is kept beside it', l.view().listed.length === 0 && !!l.listed(a) && fs.readFileSync(lone + '.damaged', 'utf8') === 'x');

// a file of the version before the sell-through fields, and what the sell-through log reads
const first = path.join(root, 'first', 'own-listings.json');
fs.mkdirSync(path.dirname(first));
const up = { value: 20, currency: 'exalted', ex: 20, text: '20 Exalted' };
fs.writeFileSync(first, JSON.stringify({ note: 'x', listings: [
  { n: 1, key: 'k1', name: 'A', sub: 'Rings, Rare', cls: 'Rings', state: 'sold', at: t - 30 * HOUR, ask: up, askAt: t - 20 * HOUR, was: [{ text: '30 Exalted', ex: 30, at: t - 30 * HOUR, to: t - 20 * HOUR }], end: t - 2 * HOUR, day: 20, slow: 30, confidence: 'High' },
  { n: 2, key: 'k2', name: 'B', sub: '', cls: 'Belts', state: 'listed', at: t - 5 * HOUR, ask: up, askAt: t - 5 * HOUR, was: [], end: null, day: null, slow: null, confidence: '' }
] }));
const older = open(first), res = older.results();
check('older file: every row is read', older.view().listed.length === 1 && older.view().ended.length === 1 && older.stateOf('k1') === 'sold' && !fs.existsSync(first + '.damaged'));
check('older file: the asks are results, the place in the market is not known', res.map((x) => x.out + ' ' + x.h1).join() === 'cut 10,sold 18' && res.every((x) => x.band === 0 && x.z === null), JSON.stringify(res));
older.mark('k2', { seen: t });
check('a read of the trade site: the listing stands', older.results().some((x) => x.out === 'stand' && x.h0 === 5) && !older.view().listed[0].left);
older.mark('k2', { left: t });
check('a read of the trade site: the listing left, the user decides on Sold or Removed', older.view().listed[0].left === true && older.stateOf('k2') === 'listed');
check('sales: hours from the last ask to the sale', older.sales().length === 1 && older.sales()[0].hours === 18);
{
  const r0 = older.rev(), o1 = open(path.join(root, 'more', 'own-listings.json')), c = item('H', { cls: 'Rings', market: { second: 25, query: 'Q1', group: 'jewellery' } });
  const e = o1.listed(c), at = e.seen;
  t += HOUR;
  o1.seen(c.text, c);
  check('a copy of a listed item: unsold up to now, with its place in the market', older.rev() === r0 && o1.of(c).seen === at + HOUR && o1.of(c).second === 25 && o1.of(c).query === 'Q1' && o1.of(c).group === 'jewellery');
  check('a copy with a new price note is a new ask', o1.seen(textOf('H', '~b/o 15 exalted'), c).ask.text === '15 Exalted' && o1.of(c).was.length === 1 && o1.of(c).was[0].second === 25);
}

// rows with a state of a later version, with fields that are missing or of another kind
const odd = path.join(root, 'odd', 'own-listings.json');
fs.mkdirSync(path.dirname(odd));
fs.writeFileSync(odd, JSON.stringify({ listings: [
  { key: 'a', state: 'listed', n: 1, name: 'A', at: t, askAt: t, ask: { value: 5, currency: 'exalted', ex: 5, text: '5 Exalted' } }, { key: 'b', state: 'odd', n: 2, name: 'B' }, null, 7, { state: 'listed', n: 3 },
  { key: 'c', state: 'sold', n: 1, name: 'C', at: 'x', askAt: t, end: 'y', ask: '9 ex', was: 'z' }, { key: 'd', state: 'removed', name: 7, at: t, end: t + HOUR }, { key: 'e', state: 'listed' }
] }));
const o = open(odd), v = o.view();
check('damaged rows: the known states stay, the others are left out', v.listed.map((e) => e.name).join() === 'A,Item' && v.ended.map((e) => e.name).sort().join() === '7,C' && v.sold === 1 && v.day === 0, JSON.stringify(v));
check('damaged rows: each row has a number of its own', new Set(v.listed.concat(v.ended).map((e) => e.n)).size === 4);
check('damaged rows: a row with no list of old asks takes a new ask', o.setAsk(1, '9 ex').was.length === 1 && o.setAsk(v.listed.find((e) => e.name === 'Item').n, '2 div').ask.text === '2 Divine');
check('an ask with a comma, as the pages write it', o.setAsk(1, '1,850 ex').ask.ex === 1850);
check('damaged rows: the file is kept beside the list', JSON.parse(fs.readFileSync(odd + '.damaged', 'utf8')).listings.length === 8 && log.some((x) => /4 rows not read/.test(x)), log[log.length - 1]);

// Listings from the price notes, and the question about the ones that were not copied again.
{
  const f = path.join(root, 'notes', 'own-listings.json'), stamp = (at, text) => '===== ' + new Date(at).toISOString() + ' | Rings | Rare | slot Ring 1 | overlay verdict skip =====\r\n' + text + '\r\n\r\n', from = t;
  const lines = [[0, textOf('N1')], [1, textOf('N2')], [2, textOf('N3')], [3, textOf('N4')], [4, textOf('N5')], [40, textOf('N1', '~b/o 3 divine')], [41, textOf('N2', '~b/o 20 chaos')], [42, textOf('N3', '~b/o 2 exalted')], [43, textOf('N4', '~b/o 1 divine')],
    [120, textOf('S1', '~b/o 9 divine')], [121, textOf('S2', '~b/o 9 divine')], [122, textOf('S3')], [123, textOf('S4', '~b/o 9 divine')], [124, textOf('S3', '~b/o 400 divine')]].map(([m, x]) => stamp(from + m * 60e3, x)).join('');
  let reads = 0;
  const start = () => makeOwnListings({ file: f, safeFile, rates: () => ({ exalted: 1, chaos: 15, divine: 360 }), now: () => t, log: (x) => log.push(x), copies: () => { reads++; return lines; } });
  t = from + 125 * 60e3;
  let n = start();
  const names = (list) => list.map((e) => e.name.split(',')[0]).join();
  check('notes: an item copied without a note before is listed at its note', names(n.view().listed) === 'N4,N3,N2,N1' && n.of(item('N1')).ask.text === '3 Divine' && n.of(item('N1')).cls === 'Rings' && n.of(item('N1')).name === 'N1, Gold Ring', names(n.view().listed));
  check('notes: items of another shop are left out', !n.of(item('S1')) && !n.of(item('S3')));
  check('notes: the log is read once', (n = start(), n.view().listed.length === 4) && reads === 1, String(reads));
  check('question: none before a later round', n.asks().length === 0);
  t = from + 6 * HOUR;
  n.seen(textOf('N1', '~b/o 3 divine')); n.seen(textOf('N3', '~b/o 2 exalted')); n.seen(textOf('N5', '~b/o 5 exalted'));
  check('question: the items a round of three left out, the dearest first', names(n.asks()) === 'N4,N2' && n.view().listed[0].open && n.view().listed[0].worth && names(n.view().listed.filter((e) => e.open)) === 'N4,N2', names(n.asks()));
  const e4 = n.of(item('N4')), e2 = n.of(item('N2'));
  n.end(e4.n, 'sold');
  check('question: Sold is a sale at the note, unsold up to the last copy', n.sales().length === 1 && n.sales()[0].ex === 360 && n.results().some((r) => r.out === 'sold' && r.h0 === 0 && r.h1 > 5));
  check('question: Still listed is an answer for 20 hours', n.stand([e2.n, 'x', 99]).n === e2.n && n.asks().length === 0 && n.of(item('N2')).seen === t);
  t += 21 * HOUR;
  for (const x of [['N1', '~b/o 3 divine'], ['N3', '~b/o 2 exalted'], ['N5', '~b/o 5 exalted']]) n.seen(textOf(...x));
  check('question: it comes again after the next round', names(n.asks()) === 'N2');
  check('a sold item that is copied with its note again is listed', n.seen(textOf('N4', '~b/o 1 divine')).state === 'listed' && n.view().sold === 0);
  n.end(n.of(item('N4')).n, 'sold');
  const old = Object.assign(item('N4'), { at: t - HOUR });
  t += HOUR;
  check('a sold item at another note is a new listing, the sale stays', n.seen(textOf('N4', '~b/o 2 divine')) !== null && n.view().sold === 1 && n.of(old).state === 'sold' && n.of(item('N4')).state === 'listed');
  n.undo(n.of(item('N4')).n);
  n.mark(n.of(item('N3')).key, { left: t });
  check('question: an item that left the trade site stands first', names(n.asks()) === 'N3,N2');
  const asked = [], rows = n.view((key, e) => { asked.push(e.state); return key === n.of(item('N3')).key ? { text: '5 Ex', at: t } : null; });
  check('view: the figure of a price check stands in the row of a listed item', rows.listed.filter((e) => e.market).map((e) => e.n + ' ' + e.market.text).join() === n.of(item('N3')).n + ' 5 Ex' && asked.every((x) => x === 'listed') && rows.ended.every((e) => e.market === null) && n.view().listed.every((e) => e.market === null), JSON.stringify(rows.listed.map((e) => e.market)));
  n.seen(textOf('N1', '~b/o 2 divine'));
  n.seen(textOf('N1', '~b/o 2 divine'), Object.assign(item('N1'), { site: { ex: 725, hours: 2 } }));
  check('the trade site gives the time of the ask', t - n.of(item('N1')).askAt === 2 * HOUR, String((t - n.of(item('N1')).askAt) / HOUR));
  n.seen(textOf('N1', '~b/o 2 divine'), Object.assign(item('N1'), { site: { ex: 900, hours: 9 } }));
  check('a listing at another ask gives no time', t - n.of(item('N1')).askAt === 2 * HOUR);
  n.flush();
  check('notes: a restart keeps them', names(start().asks()) === 'N3,N2' && reads === 1);
}

fs.rmSync(root, { recursive: true, force: true });
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exitCode = failed ? 1 : 0;
