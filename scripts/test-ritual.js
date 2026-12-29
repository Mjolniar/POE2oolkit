'use strict';
// Tests of the Ritual offers on the scan key: the match of the pictures (src/offerMatch.js) on a drawn window, the prices and the advice
// (src/ritual.js), and the way through the scan (src/main/screenScan.js) with a stand-in picture. No screen is read. Usage: node scripts/test-ritual.js
const path = require('path'), zlib = require('zlib'), fs = require('fs'), os = require('os');
const match = require('../src/offerMatch'), ritual = require('../src/ritual'), runeshape = require('../src/runeshape');
let good = 0, bad = 0;
const ok = (n, c, got) => { if (c) good++; else { bad++; console.log('FAIL ' + n + ' | got: ' + JSON.stringify(got)); } };
const eq = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), a);

const FILE = path.join(__dirname, '..', 'data', 'offer-pictures.json'), raw = JSON.parse(fs.readFileSync(FILE, 'utf8')), all = zlib.inflateSync(Buffer.from(raw.data, 'base64')), set = match.load(FILE);
let at = 0;
const PICS = raw.pics.map(([names, list, w, h]) => { const n = w * h === 1 ? raw.one : raw.more, size = n * w * n * h * 4, rgba = all.subarray(at, at += size); return { names, list, w, h, n, rgba }; });
const pic = (name) => PICS.find((p) => p.names.includes(name));

// A drawn screen with the grid of the window at x: lines, empty cells, blue cells, and the pictures of the file enlarged.
function draw(W, H, offers, left) {
  const b = Buffer.alloc(W * H * 4), cell = 70.1 / 1440 * H, X = left == null ? 0.16 * W : left, Y = 355.6 / 1440 * H;
  const put = (x, y, r, g, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const p = (y * W + x) * 4; b[p] = c; b[p + 1] = g; b[p + 2] = r; };
  for (let y = 0; y < 10 * cell; y++) for (let x = 0; x < 12 * cell; x++) put(X + x, Y + y, 6, 6, 6);
  for (const o of offers) {
    const p = o.pic, w = Math.round(p.w * cell), h = Math.round(p.h * cell), x0 = Math.round(X + o.x * cell), y0 = Math.round(Y + o.y * cell), g = o.red ? [43, 3, 3] : [4, 4, 34];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (Math.min(p.n * p.h - 1, Math.floor(y / h * p.n * p.h)) * p.n * p.w + Math.min(p.n * p.w - 1, Math.floor(x / w * p.n * p.w))) * 4, a = p.rgba[k + 3] / 255;
      put(x0 + x, y0 + y, p.rgba[k] * a + g[0] * (1 - a), p.rgba[k + 1] * a + g[1] * (1 - a), p.rgba[k + 2] * a + g[2] * (1 - a));
    }
    if (o.deferred) {
      const t = Math.max(2, Math.round(3 * H / 1440));
      for (let q = 2; q < w - 2; q++) for (let k = 2; k < 2 + t; k++) { put(x0 + q, y0 + k, 205, 150, 40); put(x0 + q, y0 + h - 1 - k, 205, 150, 40); }
      for (let q = 2; q < h - 2; q++) for (let k = 2; k < 2 + t; k++) { put(x0 + k, y0 + q, 205, 150, 40); put(x0 + w - 1 - k, y0 + q, 205, 150, 40); }
      for (let y = Math.round(cell * 0.64); y < cell - 6; y++) for (let x = Math.round(cell * 0.64); x < cell - 6; x++) if ((x + y) % 3) put(x0 + w - cell + x, y0 + h - cell + y, 240, 210, 120);
    }
  }
  for (let i = 0; i <= 12; i++) for (let y = 0; y < 10 * cell; y++) put(X + i * cell, Y + y, 34, 28, 22);
  for (let j = 0; j <= 10; j++) for (let x = 0; x < 12 * cell; x++) put(X + x, Y + j * cell, 34, 28, 22);
  return b;
}
const short = (r) => r && r.offers.map((o) => [o.x, o.y, o.w + 'x' + o.h, o.deferred ? 'deferred' : '', o.names[0]].join(' ').replace(/ {2,}/g, ' '));

// ---------- the pictures ----------
const OFFERS = [
  { x: 0, y: 0, pic: pic('Omen of Resurgence'), deferred: true }, { x: 0, y: 1, pic: pic('Omen of Sinistral Erasure'), deferred: true }, { x: 0, y: 2, pic: pic('Omen of Light') },
  { x: 1, y: 0, pic: pic('Nightwalker') }, { x: 1, y: 2, pic: pic('Divine Orb') }, { x: 2, y: 2, pic: pic('Omen of Bartering'), red: true }, { x: 3, y: 0, pic: PICS.find((p) => p.w === 2 && p.h === 4) }, { x: 5, y: 0, pic: PICS.find((p) => p.w === 2 && p.h === 3) }
];
const want = OFFERS.map((o) => [o.x, o.y, o.pic.w + 'x' + o.pic.h, o.deferred ? 'deferred' : '', o.pic.names[0]].join(' ').replace(/ {2,}/g, ' ')).sort();
for (const [W, H, left] of [[2560, 1440], [1920, 1080], [3840, 2160], [3440, 1440, 850]]) eq('every offer of a drawn window, ' + W + ' x ' + H, (short(match.find(draw(W, H, OFFERS, left), W, H, set)) || []).sort(), want);
{
  const H = 1440, W = 2560, odd = { names: ['?'], w: 1, h: 1, n: 12, rgba: Buffer.from(Array.from({ length: 144 }, (_, i) => ((i ^ (i >> 4)) & 1 ? [250, 20, 240, 255] : [20, 250, 30, 255])).flat()) };
  const r = match.find(draw(W, H, [{ x: 4, y: 4, pic: odd }, { x: 0, y: 0, pic: pic('Omen of Light') }]), W, H, set);
  eq('an item that is in no list: counted, no name', [r.offers.filter((o) => o.names.length).map((o) => o.names[0]), r.unknown], [['Omen of Light'], 1]);
  eq('an empty window: no offer', [match.find(draw(W, H, []), W, H, set).offers.length, match.find(draw(W, H, []), W, H, set).unknown], [0, 0]);
  ok('no window: null', match.find(Buffer.alloc(W * H * 4), W, H, set) === null);
}

// ---------- the text of the window ----------
ok('the window is known by its title and the tribute', ritual.isOpen('INVENTORY\nFAVOURS\n1,820 TRIBUTE\nOFFER TRIBUTE TO THE KING') && !ritual.isOpen('INVENTORY\n1,820 TRIBUTE') && !ritual.isOpen('FAVOURS'));
eq('the tribute', ['FAVOURS\n1,820 TRIBUTE', '2.567 Tribute', 'OFFER TRIBUTE TO THE KING'].map(ritual.tribute), [1820, 2567, null]);

eq('the altars of the map', ['1/1\n1/2\n2/3\n2,567', '3/3\r\n1,820', '1/2\n59/80', '4/3'].map(ritual.altars), [{ done: 2, all: 3 }, { done: 3, all: 3 }, null, null]);

// ---------- prices and advice ----------
const tableFile = path.join(os.tmpdir(), 'test-ritual-' + process.pid + '.json');
fs.writeFileSync(tableFile, JSON.stringify({ asOf: '2026-01-02', items: { 'Divine Orb': { value: 350 }, 'Omen A': { value: 2000 }, 'Omen B': { value: 100 }, 'Omen C': { value: 20 }, 'Omen D': { value: 5 }, 'Omen E': { value: 1 }, 'Exalted Orb': { value: 1 }, 'Greater Exalted Orb': { value: 4 }, 'Perfect Exalted Orb': { value: 90 }, 'Lost Tablet Normal': { value: 3 }, 'Lost Tablet Rare': { value: 6 } } }));
const T = runeshape.loadTable(tableFile);
fs.unlinkSync(tableFile);
const U = { items: { 'Boots U': [{ base: 'Boots', ex: 70, listings: 4 }, { base: 'Boots', ex: 30, corrupted: true, listings: 50 }, { base: 'Runeforged Boots', ex: 10, listings: 9 }] } };
const offer = (names, more) => Object.assign({ names: [].concat(names), deferred: false, other: null, stack: false }, more);
const rate = (offers, unknown, more) => ritual.rate(Object.assign({ found: { offers, unknown: unknown || 0 }, table: T, uniques: U, tribute: 2567, altars: { done: 3, all: 3 }, divine: 350 }, more)), row = (r, label) => r.rows.find((x) => x.label === label) || {};
let r = rate([offer('Omen B'), offer('Omen A'), offer('Omen C', { deferred: true }), offer('Omen C', { deferred: true }), offer('Omen B', { deferred: true }), offer('Omen D'), offer('Omen E'), offer('Boots U')], 2);
eq('the order goes by the price', r.rows.map((x) => x.label), ['Omen A', 'Omen B', 'Omen B', 'Boots U', 'Omen C', 'Omen D', 'Omen E', '2 offers without a known picture']);
eq('the advice', ['Omen A', 'Boots U', 'Omen C', 'Omen D', 'Omen E', '2 offers without a known picture'].map((l) => row(r, l).tag), ['Buy or defer', 'Buy or defer', 'Defer again', 'Leftovers', 'Skip', 'Ctrl+D']);
eq('an offer in both forms: two rows', r.rows.filter((x) => x.label === 'Omen B').map((x) => x.note).sort(), ['', 'deferred']);
eq('two equal offers are one row with the price of one', [row(r, 'Omen C').note, row(r, 'Omen C').price], ['deferred, 2 of them, price of each', '20 Ex']);
eq('a unique: the lowest ask that is not corrupted, on its own base', [row(r, 'Boots U').price, row(r, 'Boots U').note], ['70 Ex', '4 listed']);
eq('the head: the offers that came back stand first, the tribute is named', [r.pick, r.take, r.sub], [{ say: 'Next: ', label: 'Buy or defer again: Omen B', price: '100 Ex' }, true, 'Tribute 2,567. Prices of 2026-01-02']);
r = rate([offer('Omen A'), offer('Omen C')]);
eq('the head names an offer over one Divine Orb', r.pick, { say: 'Very valuable. ', label: 'Buy or defer Omen A', price: '2,000 Ex' });
r = rate([offer(['Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb']), offer('Omen B', { other: ['Omen E'] }), offer('Nothing Known'), offer('Lost Tablet')]);
eq('one picture for several items: the range, and a check', [row(r, 'Exalted Orb, Greater, Perfect').price, row(r, 'Exalted Orb, Greater, Perfect').tag, row(r, 'Omen B or Omen E').price, row(r, 'Omen B or Omen E').tag], ['1.0 to 90 Ex', 'Ctrl+D', '1.0 to 100 Ex', 'Ctrl+D']);
eq('an item in no price list, and a tablet without its rarity', [row(r, 'Nothing Known').price, row(r, 'Nothing Known').tag, row(r, 'Lost Tablet').price], ['no price', 'Ctrl+D', '3.0 to 6.0 Ex']);
eq('an unsure picture that can be worth a lot is checked first', r.steps.slice(0, 2).map((s) => s.head), ['Check Exalted Orb, Greater, Perfect', 'Check Omen B or Omen E']);
eq('gem levels', ritual.labelOf(['Uncut Skill Gem (Level 3)', 'Uncut Skill Gem (Level 19)', 'Uncut Skill Gem (Level 7)']), 'Uncut Skill Gem (Level 3 to 19)');
eq('no offer', [rate([]).rows, rate([]).pick, rate([]).steps, rate([]).text], [[], null, [], 'Ritual: no offer seen']);

// ---------- what to do, in order ----------
const heads = (offers, more) => rate(offers, 0, more).steps.map((s) => s.head), KING = 'Offer the rest to the King';
eq('altars are left: finish them first', heads([offer('Omen E')], { altars: { done: 1, all: 3 } }), ['Finish the altars', 'Reroll', KING]);
eq('no good offer and enough tribute: reroll', heads([offer('Omen E')]), ['Reroll', KING]);
eq('a good offer is secured before the reroll', heads([offer('Omen A'), offer('Omen C')]), ['Buy or defer Omen A', 'Defer Omen C', 'Reroll', KING]);
eq('deferred offers keep 1,000 tribute back', [heads([offer('Omen C', { deferred: true })], { tribute: 2000 }), heads([offer('Omen C', { deferred: true })], { tribute: 1999 })], [['Reroll', 'Defer again: Omen C', KING], ['Defer again: Omen C', KING]]);
ok('and the step says so', / Do not reroll before that\.$/.test(rate([offer('Omen C', { deferred: true })], 0, { tribute: 1999 }).steps[0].text));
eq('no deferred offer: a reroll from 1,000 tribute', [heads([offer('Omen E')], { tribute: 1000 }), heads([offer('Omen E')], { tribute: 999 })], [['Reroll', KING], [KING]]);
eq('small offers wait for the end, a deferred one under the limit is let go', heads([offer('Omen D'), offer('Omen E', { deferred: true })], { tribute: 500 }), ['Buy small offers', 'Let go', KING]);
eq('the tribute was not read: the steps name no number', rate([offer('Omen A')], 0, { tribute: null, altars: null }).steps.map((s) => /\d,?\d{3} tribute\. If/.test(s.text)), [false, false, false]);
{
  const many = PICS.filter((p) => p.list === 'Ritual').map((p) => offer(p.names)), t2 = { asOf: '', byKey: new Map(many.map((o, i) => [runeshape.norm(o.names[0]), { name: o.names[0], value: 20 + i }])) };
  const x = ritual.rate({ found: { offers: many, unknown: 0 }, table: t2, uniques: null, tribute: null, divine: 0 });
  eq('a long list is cut, the rest is counted', [x.rows.length, x.rows[9].label, x.sub], [10, many.length - 9 + ' more', '']);
}
console.log(good + ' passed, ' + bad + ' failed');
process.exit(bad ? 1 : 0);
