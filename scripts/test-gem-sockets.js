'use strict';
// Checks of the sockets of the skills panel: src/gemSockets.js on drawn panels, the marks of src/guideParts.js, and the skill of a shield. No window, no request.
// Run: node scripts/test-gem-sockets.js
const fs = require('fs'), os = require('os'), path = require('path'), { makeStub } = require('./lib/electron-stub'), { openApp } = require('./lib/app-page'), G = require('../src/gemSockets'), P = require('../src/guideParts'), scan = require('../src/gemScan');
let failed = 0;
const js = JSON.stringify, check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (ok ? '' : ' | ' + (typeof note === 'string' ? note : js(note)))); };
const set = G.load(path.join(__dirname, '..', 'data', 'gem-pictures.json'));

// A panel of a screen with this height. rows: [{ y, text, gems }] in points of 720. gems: the name of a support, '' for an open socket. shift: the way of the panel to the right.
function draw(H, rows, shift) {
  const u = H / 720, W = Math.round((440 + (shift || 0)) * u), b = Buffer.alloc(W * H * 4, 12), words = [];
  const dot = (x, y, r, g, l) => { const p = (y * W + x) * 4; if (x >= 0 && y >= 0 && x < W && y < H) { b[p] = l; b[p + 1] = g; b[p + 2] = r; } };
  const say = (text, x, y, h) => { for (const t of text.split(' ')) { const w = t.length * 7 * u; words.push({ x: (x + (shift || 0)) * u, y: (y - h / 2) * u, w, h: h * u, line: words.length, text: t }); x += t.length * 7 + 5; } };
  say('SUPPORT GEM CAPACITY:', 150.5, 73, 10);
  for (const r of rows) {
    r.text.forEach((t, k) => say(t, 112, r.y - 43 + 30 * (k - r.text.length + 1), 11));
    // The head of a row is a grey bar.
    for (let y = Math.round((r.y - 58) * u); y < (r.y - 27) * u; y++) for (let x = Math.round((36 + (shift || 0)) * u); x < W; x++) dot(x, y, 52, 50, 48);
    r.gems.forEach((name, k) => {
      const cx = (142.5 + (shift || 0) + 53.5 * k) * u, cy = r.y * u, pic = name && set.pics.find((p) => p.names.includes(name)), hue = pic ? pic.hue / 60 : 0;
      const part = (n) => { const t = (n + hue) % 6; return Math.max(0, Math.min(1, Math.abs(t - 3) - 1)); }, tint = [part(0), part(4), part(2)];
      for (let y = Math.floor(cy - 16 * u); y <= cy + 16 * u; y++) for (let x = Math.floor(cx - 16 * u); x <= cx + 16 * u; x++) {
        const d = Math.hypot(x - cx, y - cy) / u;
        if (d > 11.2 && d < 15) dot(x, y, 100, 95, 85);
        else if (d <= 11.2 && d > 9.6) dot(x, y, 30, 28, 25);
        else if (d <= 9.6 && pic) { const i = Math.min(31, Math.max(0, Math.round(15.5 + (x - cx) / u / 9.3 * 16))), j = Math.min(31, Math.max(0, Math.round(15.5 + (y - cy - 0.5 * u) / u / 9.3 * 16))), l = 30 + pic.grey[j * 32 + i] * 0.7; dot(x, y, l * (0.35 + 0.65 * tint[0]), l * (0.35 + 0.65 * tint[1]), l * (0.35 + 0.65 * tint[2])); }
      }
    });
  }
  return { b, W, H, words };
}
const WANT = { 'Skeletal Warrior': ['Sacrificial Lamb I', 'Meat Shield I'], 'Skeletal Arsonist': ['Multishot I', 'Magnified Area I', 'Fire Attunement'], 'Flame Wall': ['Fortress I', 'Rapid Casting I'], 'Pain Offering': ['Prolonged Duration I', 'Prolonged Duration II', 'Danse Macabre'], Contagion: ['Profanity'] };
const read = (s, all) => G.read(s.b, s.W, s.H, s.words, set, WANT, all || Object.keys(WANT), scan.findGems);
const ROWS = [
  { y: 180, text: ['SKELETAL WARRIOR'], gems: ['Sacrificial Lamb I', ''] }, { y: 309, text: ['SKELETAL ARSONIST', 'COMMAND: EXPLOSIVE'], gems: ['Multishot I', 'Magnified Area I', 'Fire Attunement'] },
  { y: 408, text: ['FLAME WALL'], gems: ['Rapid Casting I', 'Electrocute'] }, { y: 507, text: ['PAIN OFFERING'], gems: ['', ''] }];

for (const H of [720, 1080, 1440, 2160]) {
  const r = read(draw(H, ROWS)), of = (n) => r.rows.find((x) => x.skill === n) || {};
  check(H + ' points: four skills', r.rows.length === 4 && r.unread === 0, r);
  check(H + ': a support of the guide is in, the other one is not', js([of('Skeletal Warrior').on, of('Skeletal Warrior').off]) === js([['Sacrificial Lamb I'], ['Meat Shield I']]), of('Skeletal Warrior'));
  check(H + ': three supports, with a second line of text over them', js(of('Skeletal Arsonist').on.slice().sort()) === js(['Fire Attunement', 'Magnified Area I', 'Multishot I']) && !of('Skeletal Arsonist').other.length, of('Skeletal Arsonist'));
  check(H + ': two supports of one colour are told apart', js([of('Flame Wall').on, of('Flame Wall').off]) === js([['Rapid Casting I'], ['Fortress I']]), of('Flame Wall'));
  check(H + ': a support that is not in the guide is named', of('Flame Wall').other.length === 1 && of('Flame Wall').other[0].includes('Electrocute'), of('Flame Wall'));
  check(H + ': open sockets with no gem: no support is in', of('Pain Offering').used === 0 && !of('Pain Offering').on.length && of('Pain Offering').off.length === 3, of('Pain Offering'));
}
{
  const r = read(draw(1440, ROWS, 60));
  check('a panel at another place is found by its label', r.rows.length === 4 && r.rows[0].on[0] === 'Sacrificial Lamb I', r);
  const twice = read(draw(1080, [{ y: 180, text: ['CONTAGION'], gems: ['Profanity', ''] }, { y: 279, text: ['CONTAGION'], gems: ['', ''] }, { y: 378, text: ['~~~'], gems: ['Profanity'] }]));
  check('a skill with two rows counts once, a row with no name is counted', twice.rows.length === 1 && js(twice.rows[0].on) === '["Profanity"]' && !twice.rows[0].off.length && twice.unread === 1, twice);
  const none = draw(1080, []);
  check('a panel without sockets', read(none).found === 0);
  const cut = draw(1080, [{ y: 180, text: ['CONTAGION'], gems: [''] }]); cut.words.forEach((w) => { w.text = w.text.replace('CONTAGION', 'UNEARTH'); });
  check('a skill of no guide changes nothing', read(cut, Object.keys(WANT).concat('Unearth')).rows.length === 0 && read(cut, Object.keys(WANT).concat('Unearth')).unread === 0);
}

// ---------- the marks ----------
const build = () => ({ phases: [{ gems: [['Unearth', ['Prolonged Duration I']], ['Contagion', ['Profanity']]] }, { gems: [['Pain Offering', ['Prolonged Duration I', 'Danse Macabre']], ['Unearth', ['Prolonged Duration I']]] }, { gems: [['Pain Offering', ['Prolonged Duration II']]] }] });
const tier = (n) => (/ II$/.test(n) ? 5 : 1), seen = (skill, on, off, more) => Object.assign({ skill, on, off, open: [], used: on.length, other: [] }, more);
{
  const b = build(), p = { gemsOwned: { 'Prolonged Duration I': true, Profanity: true } };
  P.placeSupport(p, b, 0, 'Prolonged Duration I'); P.placeSupport(p, b, 0, 'Profanity');
  check('a tick in Act 1 counts for the skill of Act 1', js(p.gemsIn) === '{"Unearth|Prolonged Duration I":true}' && !P.inSocket(p, 'Pain Offering', 'Prolonged Duration I') && P.inSocket(p, 'Contagion', 'Profanity'), p.gemsIn);
  const q = { gemsOwned: { 'Prolonged Duration I': true } }; P.placeSupport(q, b, 1, 'Prolonged Duration I', true);
  check('one gem that was seen goes to one skill, the first of the guide', js(q.gemsIn) === '{"Unearth|Prolonged Duration I":true}', q.gemsIn);
  const all = { gemsOwned: { 'Prolonged Duration I': true } }; P.placeSupport(all, b, 1, 'Prolonged Duration I');
  check('a tick of the user counts for each skill of the stage', Object.keys(all.gemsIn).length === 2, all.gemsIn);
}
{
  const b = build(), p = { gemsOwned: { 'Prolonged Duration I': true } };
  check('Pain Offering without it: only that mark goes', P.setSockets(p, b, 1, seen('Pain Offering', ['Danse Macabre'], ['Prolonged Duration I', 'Prolonged Duration II']), tier) && !P.inSocket(p, 'Pain Offering', 'Prolonged Duration I') && P.inSocket(p, 'Unearth', 'Prolonged Duration I') && P.inSocket(p, 'Pain Offering', 'Danse Macabre'), p);
  check('the same scan again changes nothing', !P.setSockets(p, b, 1, seen('Pain Offering', ['Danse Macabre'], ['Prolonged Duration I', 'Prolonged Duration II']), tier));
  P.setSockets(p, b, 1, seen('Unearth', [], ['Prolonged Duration I']), tier);
  check('in no socket at all: it is to cut again', !p.gemsOwned['Prolonged Duration I'] && !P.inSocket(p, 'Unearth', 'Prolonged Duration I'), p);
  P.setSockets(p, b, 1, seen('Pain Offering', ['Prolonged Duration I', 'Prolonged Duration II'], ['Danse Macabre']), tier);
  check('tiers with one picture: the one of the stage', P.inSocket(p, 'Pain Offering', 'Prolonged Duration I') && !P.inSocket(p, 'Pain Offering', 'Prolonged Duration II'), p);
  P.setSockets(p, b, 2, seen('Pain Offering', ['Prolonged Duration I', 'Prolonged Duration II'], []), tier);
  check('a marked tier stays when the next stage wants a higher one', P.inSocket(p, 'Pain Offering', 'Prolonged Duration I') && !P.inSocket(p, 'Pain Offering', 'Prolonged Duration II'), p);
  P.setSockets(p, b, 1, Object.assign(seen('Unearth', [], [], { open: ['Prolonged Duration I'], used: 1, other: [[]] })), tier);
  check('an open question changes no mark', p.socketsSeen.Unearth.other.length === 1 && !P.inSocket(p, 'Unearth', 'Prolonged Duration I'));
}

// ---------- the skill of a shield ----------
{
  const stage = (cls) => ({ items: [{ slot: 'weapon', name: 'Rattling Sceptre', cls: 'Sceptres' }].concat(cls ? [{ slot: 'offhand', name: 'x', cls }] : []), gems: [['Raise Shield', []], ['Unearth', []]] });
  const names = (ph) => ph.gems.map((g) => g[0]).join(), b = P.dropShieldSkills({ phases: [stage('Foci'), stage('Shields'), stage('Bucklers'), { gems: [['Raise Shield', []]] }] });
  check('Raise Shield is out with a focus, and stays with a shield or without a list of items', js(b.phases.map(names)) === js(['Unearth', 'Raise Shield,Unearth', 'Raise Shield,Unearth', 'Raise Shield']), b.phases.map(names));
}

// ---------- the scan key in the program ----------
// It needs a ready-made build. The public edition has none: this part is left out there.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const end = () => { console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0); };
(async () => {
  if (!fs.existsSync(path.join(__dirname, '..', 'builds', 'la-deadeye.js')) && !fs.existsSync(path.join(__dirname, '..', 'builds', 'la-deadeye.json'))) { console.log('left out | the scan key: no ready-made build here'); end(); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-sock-'));
  for (const f of ['userData', 'docs/PoE2 Build Overlay/capture']) fs.mkdirSync(path.join(dir, f), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Client.txt'), '');
  fs.writeFileSync(path.join(dir, 'userData', 'state.json'), js({ logPath: path.join(dir, 'Client.txt'), filterAuto: false, setup: { count: 1, players: [{ urls: [], levels: {}, preset: 'la-deadeye' }, { urls: [], levels: {} }] }, players: [{ charName: 'Tester', level: 90 }] }));
  const stub = makeStub({ dir }), m = stub.load('BUILDS, scanGems, liveStage, pushAll, get state() { return state; }');
  await stub.boot(); await wait(300);
  const p = m.state.players[0], ph = m.liveStage(0), rows = ph.gems.filter(([, sups]) => (sups || []).filter((n) => set.pics.some((x) => x.names.includes(n))).length >= 2).slice(0, 2), [a, b] = rows, known = (r) => r[1].filter((n) => set.pics.some((x) => x.names.includes(n)));
  // The first skill has one of its supports and one of no guide, the second one has none.
  const other = 'Electrocute', panel = draw(1080, [{ y: 180, text: [a[0].toUpperCase()], gems: [known(a)[0], other] }, { y: 279, text: [b[0].toUpperCase()], gems: ['', ''] }]);
  p.gemsOwned = Object.fromEntries(rows.flatMap((r) => [r[0]].concat(r[1])).map((n) => [n, true])); delete p.gemsIn;
  const img = (x, y, w, h, up) => ({
    getSize: () => ({ width: Math.round(w * up), height: Math.round(h * up) }), crop: (r) => img(x + r.x / up, y + r.y / up, r.width / up, r.height / up, up), resize: (r) => img(x, y, w, h, r.width / w), toPNG: () => Buffer.from(js({ x, y, w, h, up })), toJPEG: () => Buffer.from(''),
    toBitmap: () => { const out = Buffer.alloc(Math.round(w) * Math.round(h) * 4, 12); for (let j = 0; j < Math.round(h); j++) panel.b.copy(out, j * Math.round(w) * 4, ((j + Math.round(y)) * panel.W + Math.round(x)) * 4, ((j + Math.round(y)) * panel.W + Math.round(x) + Math.min(Math.round(w), panel.W)) * 4); return out; }
  });
  stub.electron.screen.getPrimaryDisplay().size = { width: 1920, height: 1080 };
  stub.electron.desktopCapturer.getSources = async () => [{ display_id: '1', thumbnail: img(0, 0, 1920, 1080, 1) }];
  stub.exec = (cmd, args, o, done) => {
    const q = JSON.parse(fs.readFileSync(args[args.indexOf('-File') + 2], 'utf8')), words = panel.words.filter((w) => w.x >= q.x && w.x + w.w <= q.x + q.w && w.y >= q.y && w.y + w.h <= q.y + q.h);
    const boxes = words.map((w) => [(w.x - q.x) * q.up, (w.y - q.y) * q.up, w.w * q.up, w.h * q.up].map(Math.round).join(',') + '\t' + w.line + '\t' + w.text).join('\n'), text = [...new Set(words.map((w) => Math.round(w.y)))].map((y) => words.filter((w) => Math.round(w.y) === y).map((w) => w.text).join(' ')).join('\n');
    setImmediate(() => done(null, args.includes('-Boxes') ? boxes : text));
  };
  const page = openApp(stub), wc = page.wc, said = [], send = wc.send; wc.send = (ch, x) => { if (ch === 'toast') said.push(x.text); return send.call(wc, ch, x); };
  await m.scanGems(''); await wait(100);
  const on = (r) => r[1].filter((n) => P.inSocket(p, r[0], n));
  check('scan key: only the support in the socket is marked', js(on(a)) === js([known(a)[0]]), js([on(a), known(a), said]));
  check('scan key: a skill with open sockets loses its marks', !on(b).filter((n) => known(b).includes(n)).length, js([on(b), said]));
  check('scan key: the message names the skills', said.some((t) => t.includes('sockets of ') && t.includes(a[0]) && t.includes(b[0])), said);
  await page.go('build'); page.click('#bdSubs [data-sub="gems"]'); await page.wait(200);
  check('the page names the support that the guide does not have', new RegExp('Seen in a socket: ' + other).test(page.doc.body.textContent), page.text('#bdGems') || '');
  end();
})().catch((e) => { console.log('FAIL | ' + e.stack); process.exit(1); });
