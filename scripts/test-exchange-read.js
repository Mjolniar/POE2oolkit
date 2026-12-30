'use strict';
// Checks of the item under the pointer in the currency exchange (src/exchangeRead.js) and of Ctrl+D there (main.js). The words are those the text
// recognition of Windows gave for a picture of the window. No window, no network request, no child process. Run: node scripts/test-exchange-read.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const X = require('../src/exchangeRead');
const R = require('../src/runeshape');
const S = require('../src/screenRead');
const { makeStub } = require('./lib/electron-stub');
const FOLDER = require('../src/edition').name;

let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note && !ok ? ' | ' + note : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) { const end = Date.now() + 30000; while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); }
const js = JSON.stringify;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-exchange-'));
// The program keeps the last part it read in its logs folder. What was there before the test is put back.
const logs = path.join(__dirname, '..', 'logs'), kept = path.join(logs, 'last-exchange.png'), hadLogs = fs.existsSync(logs), old = fs.existsSync(kept) ? fs.readFileSync(kept) : null;
function restore() { try { if (old) fs.writeFileSync(kept, old); else if (fs.existsSync(kept)) fs.unlinkSync(kept); if (!hadLogs && fs.existsSync(logs)) fs.rmdirSync(logs); } catch (_) { /* the folder is in use */ } }
// A price table of its own: the public copy has none before its first download.
const NAMES = ['Orb of Augmentation', 'Greater Orb of Augmentation', 'Perfect Orb of Augmentation', 'Orb of Transmutation', 'Greater Orb of Transmutation', 'Perfect Orb of Transmutation', 'Regal Orb', 'Greater Regal Orb', 'Perfect Regal Orb',
  'Exalted Orb', 'Greater Exalted Orb', 'Perfect Exalted Orb', 'Chaos Orb', 'Greater Chaos Orb', 'Perfect Chaos Orb', 'Divine Orb', 'Vaal Orb', 'Orb of Alchemy', 'Orb of Chance', 'Orb of Annulment', "Hinekora's Lock", 'Mirror of Kalandra'];
for (let n = 1; n <= 20; n++) for (const kind of ['Skill', 'Support', 'Spirit', 'Meta']) NAMES.push('Uncut ' + kind + ' Gem (Level ' + n + ')');
const PRICES = { asOf: new Date().toISOString().slice(0, 10), at: new Date().toISOString(), items: Object.fromEntries(NAMES.map((n) => [n, { value: n === 'Divine Orb' ? 350 : n === 'Chaos Orb' ? 24 : n === 'Exalted Orb' ? 1 : 0.5, category: 'Currency' }])) };
fs.writeFileSync(path.join(root, 'prices.json'), js(PRICES));
const table = R.loadTable(path.join(root, 'prices.json'));
// The names of the table that comes with the program, when it has one.
const full = path.join(__dirname, '..', 'data', 'runeshape-prices.json'), big = fs.existsSync(full) ? R.loadTable(full) : table;

// One line of the window: x of its first word, its middle, the words. Each word takes 9 pixels for a letter.
let lineNo = 0;
function line(x, mid, text, h) { const n = lineNo++; return text.split(' ').map((t) => { const w = { x, y: mid - (h || 14) / 2, w: t.length * 9, h: h || 14, line: n, text: t }; x += w.w + 6; return w; }); }
const at = (words, x, y, unit) => { const r = X.itemAt(words, { x, y }, unit || 1, table); return r && (r.name || '? ' + r.text); };

// Three cells of a row, the first with a name in one line.
const ROW = [].concat(line(446, 198, 'Orb of Augmentation'), line(669, 189, 'Greater Orb of'), line(669, 208, 'Augmentation'), line(892, 189, 'Perfect Orb of'), line(892, 208, 'Augmentation'), line(446, 246, 'Orb of Transmutation'), line(690, 161, 'CURRENCY'));
check('a name in one line', at(ROW, 520, 198) === 'Orb of Augmentation', at(ROW, 520, 198));
check('the pointer on the icon', at(ROW, 415, 205) === 'Orb of Augmentation', at(ROW, 415, 205));
check('the pointer on the first line of a name in two lines', at(ROW, 700, 186) === 'Greater Orb of Augmentation', at(ROW, 700, 186));
check('the pointer on the second line', at(ROW, 700, 212) === 'Greater Orb of Augmentation', at(ROW, 700, 212));
check('the pointer at the right edge of a cell', at(ROW, 1060, 200) === 'Perfect Orb of Augmentation', at(ROW, 1060, 200));
check('the cell under it', at(ROW, 520, 240) === 'Orb of Transmutation', at(ROW, 520, 240));
check('a place with no cell', at(ROW, 520, 300) === null && at(ROW, 300, 198) === null && at([], 10, 10) === null);
check('a heading is no item', at(ROW, 700, 155) === '? CURRENCY', at(ROW, 700, 155));

const one = (text, h) => at(line(446, 100, text, h), 500, 100);
check('the tier mark of the icon before a name', at([].concat(line(655, 293, 'II'), line(669, 293, 'Greater Regal Orb')), 700, 293) === 'Greater Regal Orb');
check('a tier mark read as a word, on the second line', at([].concat(line(892, 237, 'Perfect Orb of'), [{ x: 860, y: 248, w: 28, h: 14, line: 90, text: 'tSMlil' }], [{ x: 893, y: 248, w: 100, h: 14, line: 90, text: 'Transmutation' }]), 960, 246) === 'Perfect Orb of Transmutation');
check('wrong letters', one('Exa1ted Orb') === 'Exalted Orb' && one("Hinekcra's Lock") === "Hinekora's Lock" && one('Grcater Exalted Orb') === 'Greater Exalted Orb', js([one('Exa1ted Orb'), one("Hinekcra's Lock"), one('Grcater Exalted Orb')]));
check('a wrong letter in Greater does not give the item without it', at([].concat(line(669, 189, 'Grcater Orb of'), line(669, 208, 'Augmentation')), 700, 198) === 'Greater Orb of Augmentation');
check('a lost Greater gives no name', !/^(?!\?)/.test(at([].concat(line(738, 189, 'Orb of'), line(669, 208, 'Augmentation')), 760, 198) || '?'));
check('a name that is in no list', one('Unknown Relic Thing') === '? Unknown Relic Thing', one('Unknown Relic Thing'));
check('a level has to be right', one('Uncut Skill Gem (Level 19)') === 'Uncut Skill Gem (Level 19)' && /^\?/.test(one('Uncut Skill Gem (Level 99)')), js([one('Uncut Skill Gem (Level 19)'), one('Uncut Skill Gem (Level 99)')]));
check('a word with a wrong height stays in its line', at([{ x: 172, y: 47, w: 50, h: 22, line: 0, text: 'Exalted' }, { x: 227, y: 41, w: 25, h: 16, line: 0, text: 'orb' }], 140, 52) === 'Exalted Orb');
check('sizes grow with the screen', at(ROW.map((w) => Object.assign({}, w, { x: w.x * 2, y: w.y * 2, w: w.w * 2, h: w.h * 2 })), 1400, 424, 2) === 'Greater Orb of Augmentation');
const own = [...new Set(big.list.map((x) => x.entry.name))], wrong = own.filter((n) => { const r = X.itemAt(line(446, 100, n), { x: 500, y: 100 }, 1, big); return !r || r.name !== n; });
check('every name of the price table is read as itself', own.length > 90 && !wrong.length, wrong.slice(0, 5).join(', '));

// ---------- Ctrl+D in the program ----------
const names = 'priceStack, state, get capture() { return capture; }, set capture(v) { capture = v; }';
async function run() {
  const dir = path.join(root, 'a');
  fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', FOLDER, 'capture'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Client.txt'), '');
  fs.writeFileSync(path.join(dir, 'userData', 'state.json'), js({ logPath: path.join(dir, 'Client.txt'), filterAuto: false, setup: { count: 1, players: [{ urls: [], levels: {}, preset: 'cyclone-duelist' }, { urls: [], levels: {} }] }, players: [{ charName: 'Tester', level: 90 }] }));
  fs.writeFileSync(path.join(dir, 'docs', FOLDER, 'capture', 'currency-prices.json'), js(PRICES));
  const stub = makeStub({ dir }), m = stub.load(names);
  await stub.boot();
  const priceWin = () => stub.windows.find((w) => !w.dead && /price\.html$/.test(w.webContents.url)), cards = () => { const w = priceWin(), p = w && w.webContents.last('price'); return p ? p.cards : []; };
  const helper = stub.spawned.filter((s) => s.args.some((a) => /clipwatch\.ps1$/.test(a)))[0].proc, log = () => { try { return fs.readFileSync(path.join(dir, 'docs', FOLDER, 'capture', 'exit.log'), 'utf8'); } catch (_) { return ''; } };
  helper.line('ready');
  await until(priceWin);
  // A picture that knows its place on the screen. The text recognition gives the words of the window that stand in it.
  let words = ROW, shots = 0, reads = [];
  const img = (x, y, w, h, up) => ({ getSize: () => ({ width: Math.round(w * up), height: Math.round(h * up) }), crop: (r) => img(x + r.x / up, y + r.y / up, r.width / up, r.height / up, up), resize: (r) => img(x, y, w, h, r.width / w), toPNG: () => Buffer.from(js({ x, y, w, h, up })), toJPEG: () => Buffer.from('') });
  stub.electron.desktopCapturer.getSources = async (o) => { shots++; return [{ display_id: '1', thumbnail: img(0, 0, o.thumbnailSize.width, o.thumbnailSize.height, 1) }]; };
  stub.exec = (cmd, args, o, done) => {
    const p = JSON.parse(fs.readFileSync(args[args.indexOf('-File') + 2], 'utf8'));
    reads.push(p.up);
    const out = words.filter((w) => w.x >= p.x && w.x + w.w <= p.x + p.w && w.y >= p.y && w.y + w.h <= p.y + p.h).map((w) => [Math.round((w.x - p.x) * p.up), Math.round((w.y - p.y) * p.up), Math.round(w.w * p.up), Math.round(w.h * p.up)].join(',') + '\t' + w.line + '\t' + w.text);
    setImmediate(() => done(null, out.join('\n')));
  };
  const unit = stub.electron.screen.getPrimaryDisplay().size.height / 1080;
  const scaled = (list) => list.map((w) => Object.assign({}, w, { x: w.x * unit, y: w.y * unit, w: w.w * unit, h: w.h * unit }));
  words = scaled(ROW);
  check('the line format is the one of the program', (S.parseBoxes('1,2,3,4\t5\tOrb')[0] || {}).text === 'Orb');
  const press = (x, y) => { stub.cursor = { x: Math.round(x * unit), y: Math.round(y * unit) }; helper.line('sent hot'); stub.cursor = { x: 5, y: 5 }; };
  const asked = stub.calls.filter((c) => c[0] === 'fetch').length;
  press(700, 198);
  await until(() => cards().length);
  const c = cards()[0] || {};
  check('Ctrl+D on an item of the exchange shows its price card', !c.notice && /Greater Orb of Augmentation/.test(js(c)) && /About /.test(js(c)), js(c).slice(0, 400));
  check('one picture, one text recognition', shots === 1 && reads.length === 1 && reads[0] === 2, js([shots, reads]));
  check('the log has the name', /text under the pointer: Greater Orb of Augmentation/.test(log()));
  check('no request to a site for it', stub.calls.filter((x) => x[0] === 'fetch').length === asked);
  const t = Date.now();
  press(520, 246);
  await until(() => cards().some((x) => /Orb of Transmutation/.test(js(x))));
  check('the next press in the window waits less', Date.now() - t < 1100 && cards().length === 2, js([Date.now() - t, cards().length]));
  // No item under the pointer
  shots = 0; reads = [];
  press(520, 300);
  await until(() => cards().some((x) => x.notice));
  const none = cards().find((x) => x.notice) || {};
  check('no item: the small card, after a second reading', none.name === 'No item read' && none.lines[0] === 'The game made no copy. Hover an item and press Ctrl+D.' && js(reads) === '[2,3]' && shots === 1, js([none, reads, shots]));
  words = scaled(line(446, 198, 'Unknown Relic Thing'));
  await wait(400);
  press(500, 198);
  await until(() => cards().some((x) => x.notice && /price list/.test(x.lines[0])));
  check('a name in no list stands on the card', cards().some((x) => x.notice && x.lines[0] === 'The game made no copy. The text under the pointer is in no price list: Unknown Relic Thing.'), js(cards().filter((x) => x.notice)));
  // A copy that arrives, and a picture that fails
  shots = 0;
  stub.electron.desktopCapturer.getSources = async () => { shots++; return []; };
  await wait(400);
  press(520, 198);
  await until(() => /the screen was not read\. no screen/.test(log()));
  check('a failed picture gives the small card', shots === 1 && await until(() => cards().some((x) => x.notice && /Hover an item/.test(x.lines[0]))));
  check('no file of the reading stays in the temporary folder', !fs.readdirSync(os.tmpdir()).some((f) => /^poe2-overlay-exchange-/.test(f)));
}
const quit = () => { restore(); try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* a file is in use */ } console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0); };
run().then(quit, (e) => { failed++; console.log('FAIL | ' + (e && e.stack)); quit(); });
