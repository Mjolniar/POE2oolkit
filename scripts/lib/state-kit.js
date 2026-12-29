'use strict';
// Shared parts of scripts/test-log-state.js and scripts/test-saved-files.js: a program folder, a start of main.js with a stand-in for Electron,
// lines of the game log and a guide page as the site sends it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeStub, REPO } = require('./electron-stub');
const importer = require('../../src/importer');

process.setMaxListeners(0); // each start of main.js adds its own
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note !== undefined && !ok ? ' | ' + (typeof note === 'string' ? note : JSON.stringify(note)) : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) { const end = Date.now() + (ms || 5000); while (Date.now() < end) { if (fn()) return true; await wait(20); } return !!fn(); }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-state-'));

// ---------- lines of the game log ----------
let seq = 0;
const two = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return d.getFullYear() + '/' + two(d.getMonth() + 1) + '/' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };
const at = (t, text) => stamp(t) + ' ' + (1000 + ++seq) + ' 3ef23181 [INFO Client 12740] ' + text + '\r\n';
const now = (text) => at(Date.now(), text);
const level = (name, cls, n) => ': ' + name + ' (' + cls + ') is now level ' + n;
const taken = (id, name) => 'Successfully allocated passive skill id: ' + id + ', name: ' + (name || 'Node');
const refunded = (id, name) => 'Successfully unallocated passive skill id: ' + id + ', name: ' + (name || 'Node');
const LOGIN = 'Async connecting to sjc.login.pathofexile2.com:21269';
const OPEN = (t) => stamp(t) + ' ***** LOG FILE OPENING *****\r\n';
// Passives next to the class start of the Duelist, in the order they can be taken. side: the number of the first one on their way.
const INDEX = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'tree-index.json'), 'utf8'));
const WAY = (() => {
  const log = new Map(Object.entries(INDEX.sid).map(([k, v]) => [v, k])), near = new Map();
  for (const [a, b] of INDEX.adj) for (const [x, y] of [[a, b], [b, a]]) { if (!near.has(x)) near.set(x, []); near.get(x).push(y); }
  const start = INDEX.starts.Duelist, seen = new Set([start]), line = [start], out = [];
  while (line.length && out.length < 24) { const x = line.shift(), from = out.find((n) => n.id === x); for (const y of near.get(x) || []) if (!seen.has(y) && log.has(y)) { seen.add(y); line.push(y); out.push({ id: y, log: log.get(y), side: from ? from.side : out.length }); } }
  return out;
})();

// ---------- program folder and start ----------
function folder(name, state, log) {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'PoE2 Build Overlay', 'capture'), { recursive: true });
  if (log !== null) fs.writeFileSync(path.join(dir, 'Client.txt'), log || '');
  if (state !== null) fs.writeFileSync(path.join(dir, 'userData', 'state.json'), JSON.stringify(Object.assign({
    ui: {}, logPath: path.join(dir, 'Client.txt'), filterAuto: false,
    setup: { count: 1, players: [{ urls: [], levels: {}, preset: 'cyclone-duelist' }, { urls: [], levels: {} }] },
    players: [{ charName: 'Mainone', nameSeen: true, level: 90 }, { charName: '', level: 1 }]
  }, state)));
  return dir;
}
const capture = (dir, name) => path.join(dir, 'docs', 'PoE2 Build Overlay', 'capture', name);
const saved = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'userData', 'state.json'), 'utf8'));
const exitLog = (dir) => { try { return fs.readFileSync(capture(dir, 'exit.log'), 'utf8'); } catch (_) { return ''; } };
const NAMES = 'itemsLogText, BUILDS, tracker, plays, questAuto, questView, resView, watcher, stats, recap, recapView, treesData, playerView, faultsView, appPages, saveState, saveStateNow, changeBuild, refreshGuides, guideStatus, refreshStacks, refreshUniques, priceStack, priceRequest, hidePrice, updateStatus, checkForUpdate, installUpdate, restartProgram, watchForUpdates, ownListings, sellLog, priceLimiter, loadLimits, writeFilter, filterPath, craftApp, pushTrees, checks, loadChecks, addCheck, get PAGES() { return PAGES; }, get state() { return state; }, get stackTable() { return loadStackTable(); }, get uniqueTable() { return loadUniques(); }, ' +
  'craftCard, setCharName, armPriceClose: () => armPriceClose(), later: (id) => { const c = priceStack.get(id); c.doneAt = Date.now() - 61000; }, get priceMarket() { return priceMarket; }';
// names: more names of main.js to read, as the text of an object literal.
async function start(dir, before, names) {
  const stub = makeStub({ dir });
  if (before) before(stub);
  const m = stub.load(NAMES + (names ? ', ' + names : ''));
  await stub.boot();
  await wait(60);
  const add = (t) => fs.appendFileSync(path.join(dir, 'Client.txt'), t);
  const page = () => { const w = stub.windows.find((x) => !x.dead && x.opt.title === 'Exile Toolkit'); return w && w.contentView.children[0].webContents; };
  const toasts = () => { const p = page(); return p ? p.sent.filter((x) => x.channel === 'toast').map((x) => x.payload.text) : []; };
  return { stub, m, dir, add, page, toasts };
}
const stop = (x) => { x.stub.electron.app.emit('before-quit'); x.stub.electron.app.emit('will-quit'); x.stub.unload(); };
const faults = (m) => m.faultsView().map((f) => f.text).join(' | ');
// Another program holds a file: the calls fail until free() is called. of: names of fs functions.
function hold(file, of) {
  const old = {}, busy = () => Object.assign(new Error('EBUSY: resource busy or locked, open \'' + file + '\''), { code: 'EBUSY' });
  for (const k of of) { old[k] = fs[k]; fs[k] = function (a, b) { if ([a, b].some((x) => typeof x === 'string' && path.resolve(x) === path.resolve(file))) throw busy(); return old[k].apply(fs, arguments); }; }
  return () => { for (const k of of) fs[k] = old[k]; };
}

// ---------- guides ----------
const LINK = 'https://mobalytics.gg/poe-2/builds/test-guide';
const guide = (over) => Object.assign({ v: importer.PAGE_V, url: LINK, name: 'Test guide', className: 'Duelist', ascendancy: 'Knight', vendor: [], quests: [], variants: ['ACT 1', 'Early Endgame'].map((title, k) => ({
  id: String(k + 1), title, note: '', gems: [['Cyclone', []], ['Charged Slash', []]], passives: [], ascendancy: [], attrs: { str: 0, dex: 0, int: 0 }, gear: { helmet: ['+100 to maximum Life'] }, uniques: [], tree: { main: [WAY[0].id, WAY[1].id], asc: [], attr: [] } })) }, over);
// The page as the site sends it. mode: 'gems', 'tree', 'gear' or 'class': this field has another name.
function html(mode) {
  const v = (id) => ({ id, [mode === 'gems' ? 'skillGemSetup' : 'skillGems']: { gems: ['Cyclone', 'Charged Slash'].map((name) => ({ activeSkill: { name, gemSlug: name.toLowerCase() }, subSkills: [] })) },
    [mode === 'tree' ? 'passives' : 'passiveTree']: { mainTree: { selectedSlugs: ['node-' + WAY[0].id, 'node-' + WAY[1].id], priorityList: [] } }, [mode === 'gear' ? 'items' : 'equipment']: { helmet: { commonItem: { name: 'x', explicitDescriptions: [{ description: '+100 to maximum Life' }] } } } });
  const data = { name: 'Test guide', buildVariants: { values: [v('1'), v('2')] } }, tags = mode === 'class' ? {} : { a: [{ groupSlug: 'class', name: 'Duelist' }, { groupSlug: 'ascendancy', name: 'Knight' }] };
  const titles = [{ __typename: 'NgfDocumentCmWidgetContentVariantsV1', data: { childrenVariants: [{ id: '1', title: 'ACT 1' }, { id: '2', title: 'Early Endgame' }] } }];
  const st = { poe2State: { apollo: { graphqlV2: { queries: { a: { state: { data: [{ game: { documents: { userGeneratedDocumentBySlug: { data: { data, tags, content: titles } } } } }] } } } } } } };
  return '<html><script>window.__PRELOADED_STATE__=' + JSON.stringify(st) + ';</script></html>';
}
const reply = (status, body) => ({ ok: status === 200, status, text: async () => String(body), json: async () => JSON.parse(body), arrayBuffer: async () => body, headers: { get: () => null } });
function guideFolder(name, page, state, hours) {
  const dir = folder(name, Object.assign({ setup: { count: 1, players: [{ urls: [LINK], levels: {} }, { urls: [], levels: {} }] } }, state));
  fs.writeFileSync(path.join(dir, 'userData', 'pages.json'), JSON.stringify({ [LINK]: { fetchedAt: new Date(Date.now() - (hours == null ? 21 : hours) * 3600e3).toISOString(), page } }));
  return dir;
}

// Runs the parts one after another, then ends the process. Names after the file name on the command line: these parts only.
async function run(parts) {
  const only = process.argv.slice(2);
  for (const part of parts.filter((f) => !only.length || only.includes(f.name))) {
    try { await part(); } catch (e) { check((part.name || 'part') + ' runs to its end', false, (e && e.stack) || String(e)); }
  }
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* a file in use */ }
  console.log(failed ? failed + ' FAILED' : 'all passed');
  process.exit(failed ? 1 : 0);
}

module.exports = { REPO, INDEX, check, wait, until, root, now, at, level, taken, refunded, LOGIN, OPEN, WAY, folder, capture, saved, exitLog, start, stop, faults, hold, LINK, guide, html, reply, guideFolder, run };
