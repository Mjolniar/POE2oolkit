'use strict';
// The choice "No build": a first start without a guide, the choice in Settings and the way back, two players. Run: node scripts/test-no-build.js
const fs = require('fs'), os = require('os'), path = require('path');
const { makeStub } = require('./lib/electron-stub'), { openApp } = require('./lib/app-page');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (!ok && note != null ? ' | ' + note : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), root = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-none-'));
const until = async (fn, ms) => { for (const end = Date.now() + (ms || 20000); Date.now() < end; await wait(20)) if (fn()) return true; return !!fn(); };
const NONE = { urls: [], levels: {}, preset: 'none' }, EMPTY = { urls: [], levels: {} };
const HELMET = ['Item Class: Helmets', 'Rarity: Rare', 'Dread Crown', 'Soldier Greathelm', '--------', 'Armour: 300', '--------', 'Requires: Level 40, 60 Str', '--------', 'Item Level: 80', '--------', '{ Prefix Modifier "Virile" (Tier: 2) — Life }', '+129(120-139) to maximum Life'].join('\n');
function folder(name, state) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'My Games', 'Path of Exile 2'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Client.txt'), '');
  fs.writeFileSync(path.join(dir, 'userData', 'state.json'), JSON.stringify(Object.assign({ logPath: path.join(dir, 'Client.txt') }, state)));
  return dir;
}
async function app(name, state) {
  const dir = folder(name, state), stub = makeStub({ dir }), m = stub.load('get state() { return state; }, BUILDS, judgeItem, pickBuild, writeFilter, filterStatus, charOf, buildsThere, buildMissing');
  await stub.boot();
  await wait(100);
  return { dir, stub, m };
}
const FILTERS = (dir) => fs.readdirSync(path.join(dir, 'docs', 'My Games', 'Path of Exile 2')).filter((x) => /\.filter$/.test(x));
const setupWin = (stub) => stub.windows.find((w) => !w.dead && /setup\.html$/.test(w.webContents.url || ''));

(async () => {
  // ---------- first start ----------
  let x = await app('first', { setup: { count: 1, players: [EMPTY, EMPTY] }, players: [{}, {}] }), win = setupWin(x.stub);
  check('first start: Build setup opens', !!win && !x.m.BUILDS.length);
  let r = await x.stub.invoke('setup:save', win.webContents, { setup: { count: 1, players: [EMPTY, EMPTY] }, charNames: ['', ''] });
  check('Save and start without a link still asks for one', /Player 1/.test(r.error || ''), JSON.stringify(r));
  r = await x.stub.invoke('setup:save', win.webContents, { setup: { count: 1, players: [EMPTY, EMPTY] }, charNames: ['', ''], noBuild: true });
  check('Start without a build: the main window opens', r.ok === true && x.m.BUILDS.length === 1 && x.m.BUILDS[0].free === true && x.m.state.setup.players[0].preset === 'none', JSON.stringify(r));
  let p = openApp(x.stub);
  await p.wait(300);
  check('Home: no build, no step, a button that adds one', /No build is in use/.test(p.text('#homeStep')) && !!p.button('Add a build', '#homeStep') && !p.text('#homeRead'), p.text('#homeStep') + ' / ' + p.text('#homeRead'));
  check('no line says that a guide is not stored', !x.stub.view(0).faults.some((f) => /guide/i.test(f.text)), JSON.stringify(x.stub.view(0).faults));
  for (const page of ['prices', 'build', 'settings']) { await p.go(page); await p.wait(150); check('page ' + page + ' has text', p.words() > 10 && !/undefined|NaN|\[object/.test(p.text(p.doc.body)), p.words()); }
  await p.go('build');
  await p.wait(150);
  check('Build: says what needs a guide', /No build is in use/.test(p.text('#bdNone')) && !!p.button('Add a build', '#bdNone'), p.text('#bdNone'));
  x.m.writeFilter(true);
  await wait(50);
  check('no loot filter is written', !FILTERS(x.dir).length, FILTERS(x.dir).join());
  const item = require('../src/engine').parseItem(HELMET);
  check('an item is no upgrade', x.m.judgeItem(item, 0, true) === null);
  const log = (() => { try { return fs.readFileSync(path.join(x.dir, 'docs', 'PoE2 Build Overlay', 'capture', 'exit.log'), 'utf8'); } catch (_) { return ''; } })();
  check('no fault in the log', !/failed|TypeError|Error:/.test(log), (log.match(/.*(?:failed|Error).*/g) || []).slice(0, 3).join(' / '));

  // ---------- Settings: a build, No build, the build again ----------
  x = await app('pick', { filterAuto: false, setup: { count: 1, players: [{ urls: [], levels: {}, preset: 'cyclone-duelist' }, EMPTY] }, players: [{ charName: 'Tester', level: 90, gemsOwned: { Cyclone: true } }] });
  if (x.m.BUILDS.length) {
    p = openApp(x.stub);
    await p.go('settings');
    await p.wait(150);
    check('Settings: No build stands in the list', p.doc.querySelectorAll('option').some((o) => o.value === 'preset:none' && o.textContent === 'No build'));
    await x.m.pickBuild(0, 'preset:none');
    await p.wait(200);
    check('No build: the character name and the level stay, the gems do not', x.m.BUILDS[0].free === true && x.m.state.players[0].charName === 'Tester' && x.m.state.players[0].level === 90 && !x.m.state.players[0].gemsOwned.Cyclone);
    await x.m.pickBuild(0, 'preset:cyclone-duelist');
    check('the build again: its progress is back', !x.m.BUILDS[0].free && x.m.state.players[0].gemsOwned.Cyclone === true && x.m.state.players[0].level === 90);
  }

  // ---------- two players, one without a build; a start with the saved choice ----------
  x = await app('two', { filterAuto: false, setup: { count: 2, players: [NONE, { urls: [], levels: {}, preset: 'cyclone-duelist' }] }, players: [{ charName: 'One', level: 20 }, { charName: 'Two', level: 90 }] });
  const other = x.m.BUILDS.length === 2 && !x.m.BUILDS[1].free; // a copy without ready-made builds has player 1 only
  check('the saved choice opens with no Build setup', x.m.BUILDS[0].free === true && !setupWin(x.stub) && (!other || !x.m.buildMissing()));
  if (other) {
    p = openApp(x.stub);
    await p.go('build');
    await p.wait(200);
    check('two players: the choice of the player stays on the Build page', p.doc.querySelectorAll('option').some((o) => /No build/.test(o.textContent)) && p.doc.querySelectorAll('option').some((o) => /Duelist/.test(o.textContent)), p.text(p.doc.body).slice(0, 300));
    x.m.writeFilter(true);
    await wait(100);
    check('two players: the filter is made for the one with a build', FILTERS(x.dir).length > 0 && !x.m.filterStatus.error, x.m.filterStatus.error);
  }

  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL | ' + e.stack); process.exit(1); });
