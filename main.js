// Exile Toolkit (the name of its files and folders: src/edition.js): tracks one or two builds imported from Mobalytics links.
// One window with the pages Home, Prices, Craft, Build, Atlas and Settings.
// Input: the text the game puts on the clipboard for a copied item, the log file of the game (Client.txt), and one screenshot for each press of the scan key.
// The memory of the game is not read, no code goes into the game, no mouse input is sent.
// Keys: one case. With the copy key on (Ctrl+D), the helper script registers Ctrl+D as a Windows hotkey while the game
// window is in front and Exiled Exchange 2 is not running. On each Ctrl+D press it releases D and presses C once.
// With the user's Ctrl that is the game's own Ctrl+C, which copies the hovered item.
// Price check: the clipboard is read when it changes while the game window is in front. Text that is not an item text is ignored.
// A helper script reports clipboard changes and whether the Ctrl key is down. It reads the copy key and no other key.

'use strict';

// Text copies of what the overlay read (copied items, screen scans, character summary), for reading outside the overlay.
let capLog = null;
function cap() {
  if (!capLog) capLog = require('./src/captureLog').makeCaptureLog(captureDir());
  return capLog;
}
const captureDir = () => require('path').join(require('electron').app.getPath('documents'), require('./src/edition').name, 'capture');
// Exit log: one line per hotkey press and per exit path, appended to capture\exit.log.
function exitLog(what) { try { cap().line('exit.log', new Date().toISOString() + ' ' + what + '\r\n'); } catch (_) {} }
// An error before the start is done, for example a missing program file, ends the program with a message. A later one is written to
// the log. These lines stand before the first program file is loaded.
let started = false;
function startFailed(e) {
  exitLog('start failed ' + ((e && e.stack) || e));
  if (started) return;
  started = true; // one message
  const { app: self, dialog } = require('electron');
  const title = 'Exile Toolkit did not start', text = String((e && e.message) || e).split('\n')[0] + '\n\nThe program ended. Install it again when this message comes back.\nLog: ' + require('path').join(captureDir(), 'exit.log');
  try { if (self.isReady()) dialog.showMessageBoxSync({ type: 'none', title, message: title, detail: text }); else dialog.showErrorBox(title, text); } catch (_) { /* the log has it */ } // a box of the type none has no sound
  self.exit(1);
}
process.on('uncaughtException', (e) => { if (started) exitLog('uncaughtException ' + ((e && e.stack) || e)); else startFailed(e); });
process.on('unhandledRejection', (e) => exitLog('unhandledRejection ' + ((e && e.stack) || e)));
process.on('exit', (c) => exitLog('exit code ' + c));
// An update that was stopped in the middle left files of two versions: the old ones are put back and the program starts again.
const updater = require('./src/updater');
const updateFault = updater.repair(__dirname);
if (updateFault) exitLog('update: ' + (updateFault === 'back' ? 'the last one was stopped in the middle, the old files are back' : updateFault));
if (updateFault === 'back') { started = true; require('electron').app.relaunch(); require('electron').app.exit(0); return; }

const { app, BrowserWindow, WebContentsView, Menu, Tray, clipboard, desktopCapturer, globalShortcut, ipcMain, nativeImage, net, screen, shell } = require('electron');
const path = require('path');
const { execFile, spawn } = require('child_process');
const engine = require('./src/engine');
const runeshape = require('./src/runeshape');
const exchangeRead = require('./src/exchangeRead');
const gearPlan = require('./src/gearPlan');
const nextPiece = require('./src/nextPiece');
const stageGear = require('./src/stageGear');
const flaskPlan = require('./src/flaskPlan');
const character = require('./src/character');
const wornLib = require('./src/wornCapture');
const { LogWatcher } = require('./src/logWatcher');
const { PassiveTracker, nodeName } = require('./src/passiveTracker');
const importer = require('./src/importer');
const fs = require('fs');
const filterGen = require('./src/filterGen');
const treeMaps = require('./src/treeMaps');
const questWalk = require('./src/questWalk');
const panelWho = require('./src/panelWho');
const screenRead = require('./src/screenRead');
const treeOptimize = require('./src/treeOptimize');
const ledger = require('./src/ledger');
const scanFit = require('./src/scanFit');
const { makeSession } = require('./src/main/session');
const { makeResists } = require('./src/main/resists');
const { makeScreenScan } = require('./src/main/screenScan');
const { makeOnePlays } = require('./src/main/onePlays');
const { makeFilterFiles } = require('./src/main/filterFiles');
const { makeBuildStore, pageId, linksOf } = require('./src/main/buildStore');
const { makeSetupWindow } = require('./src/main/setupWindow');
const { makeLogEvents } = require('./src/main/logEvents');
const buildSteps = require('./src/buildSteps');
const guideParts = require('./src/guideParts');

const BUILD_DATA = require('./data/build-data.json');
const TREE_INDEX = require('./data/tree-index.json');
const GAME_QUESTS = require('./data/quests.json'); // [act, area, name, reward]
// The passive tree with the stat lines of each node (the file the pages load): resistances and attributes of taken nodes.
let treeError = '';
const TREE_DATA = (() => {
  try {
    const text = fs.readFileSync(path.join(__dirname, 'data', 'tree.js'), 'utf8'), from = text.indexOf('{', text.indexOf('POE2_TREE'));
    return JSON.parse(text.slice(from, text.lastIndexOf('}') + 1));
  } catch (e) { treeError = String((e && e.message) || e); return null; }
})();
const APP_TITLE = 'Exile Toolkit'; // display name. productName stays: it names the settings folder and the program file.
// Windows takes each size it needs from the .ico (16 px for the tray and title bar, up to 256 px for the taskbar). Drawn by scripts/make-icon.js.
const EDITION = require('./src/edition'); // the parts the public edition leaves out
const APP_ICON = path.join(__dirname, 'assets', 'icon.ico');
const APP_PAGE = path.join(__dirname, 'renderer', 'app.html');
const webPrefs = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true });
const THEMES = ['gold', 'vaal', 'azure', 'verdant', 'midnight']; // names of the color themes in renderer/tokens.css
const ACCENTS = ['#e3a54a', '#55c3e8']; // the color of each player
const DASH_BG = '#16181c';  // --xt-bg in renderer/tokens.css

Menu.setApplicationMenu(null); // the standard menu has keys of its own: Ctrl+R loads a page again, Ctrl+W closes a window
// Chromium can count a window as covered while it is on top. It then takes away the child window that gets the mouse and stops drawing the page.
// Recorded 2026-12-28: that child was gone at two dead clicks on the price window and present at three clicks that worked. This turns the
// calculation of covered windows off for all windows of the program. It has to be set before the program is ready.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('mute-audio'); // the program makes no sound, and no page it opens does
const firstStart = app.requestSingleInstanceLock();
if (!firstStart) app.exit(0); // the program runs: that one comes to the front ('second-instance'), this start ends here

const safeFile = require('./src/safeFile');
const currencyPrices = require('./src/currencyPrices');
// Every web request but the trade searches goes through webFetch: 30 seconds without an answer end it
// (src/main/fetchLimit.js). The trade searches have a limit of their own (src/priceCheck.js).
const webFetch = require('./src/main/fetchLimit').limitFetch((u, o) => net.fetch(u, o));
const windows = require('./src/main/windows');
const { makePageViews, PAGES: PAGE_LIST } = require('./src/main/pageViews');
const appState = require('./src/main/appState');
const { adviceLine, todoOf } = require('./src/main/checkView');
const { trayItems } = require('./src/main/tray');
const { makeActions } = require('./src/main/actions');
const guideSettings = require('./src/main/guideSettings');

// ---------- persistent state ----------
const statePath = () => path.join(app.getPath('userData'), 'state.json');
const settingsPlace = require('./src/settingsPlace');
let place = { hidden: false }; // where the settings really are. hidden: a private copy of a packaged app
const DEFAULT_STATE = {
  logPath: '',
  hotkeys: { visible: 'Control+Home', trees: 'Control+Alt+T', craft: 'Control+Alt+C' },
  bounds: {},
  questManual: {},
  setup: { count: 2, players: [{ urls: [], levels: {} }, { urls: [], levels: {} }] },
  players: [1, 2].map(() => ({ charName: '', level: 1, equipped: {}, ticks: {}, variants: {} }))
};
let state = structuredClone(DEFAULT_STATE);
const SETTINGS = { keep: 'settings file', wait: 2500, valid: (j) => !Array.isArray(j) && Array.isArray(j.players) };
function loadState() {
  place = settingsPlace.look(app.getPath('userData'), 'state.json');
  exitLog('start ' + app.getVersion() + ', settings ' + place.file + (place.at ? ' of ' + new Date(place.at).toISOString() : ', no file yet') + (place.hidden ? '. A private copy: another program started this one' : ''));
  // An import waits (capture/craft-import.json): the settings are copied before this start saves anything. A copy of an earlier start stays.
  if (!place.hidden && fs.existsSync(path.join(captureDir(), 'craft-import.json'))) try { fs.copyFileSync(statePath(), path.join(captureDir(), 'settings-before-import.json'), fs.constants.COPYFILE_EXCL); } catch (_) { /* no file yet, or the copy is there */ }
  try {
    const s = safeFile.readJson(statePath(), (m) => exitLog('state: ' + m), SETTINGS);
    const base = structuredClone(DEFAULT_STATE);
    state = Object.assign({}, base, s);
    for (const k of ['hotkeys', 'bounds', 'questManual', 'setup']) state[k] = Object.assign({}, base[k], s[k]);
    state.players = base.players.map((p, i) => Object.assign(p, s.players[i]));
    if (!Array.isArray(state.setup.players)) state.setup.players = DEFAULT_STATE.setup.players;
    for (const p of state.players) {
      if (p.character) p.character = character.clean(p.character);
      if ('sheet' in p) p.sheet = scanFit.cleanSheet(p.sheet);
      for (const k of ['treePins', 'treeUnpin', 'pins']) if (p[k] && !Array.isArray(p[k])) delete p[k];
    }
    character.keepApsMin(state);
    for (const k of ['mode', 'interact', 'collapse']) delete (k === 'mode' ? state : state.hotkeys)[k]; // settings of the layouts of version 1.5
    if (state.ui) { delete state.ui.oldLayout; delete state.ui.tv; }
    if (s.resume && Math.abs(Date.now() - s.resume.at) < 60000) resume = s.resume;
    delete state.resume;
  } catch (e) { if (!e || e.code !== 'ENOENT') exitLog('state not read: ' + ((e && e.stack) || e)); } // no file: the first run
  state.apsKept = true; // a new file starts with it: keepApsMin is for the files of version 1.5
}
let saveTimer = null;
// The settings file also holds the progress: passives, ascendancy and the quests the log ticked, with the place in the log up to which they are true.
// The next start goes on from that place.
let progressRead = false; // startLog has read the saved progress back. Before that the tracker is empty and is not saved.
let logRead = false; // the lines of the game log up to the start are read
function syncProgress() {
  if (!progressRead) return;
  try {
    state.players.forEach((p, i) => {
      if (!tracker.taken[i]) return;
      p.savedPassives = [...tracker.taken[i]];
      p.savedAsc = [...tracker.asc[i]];
      if (logRead || p.savedAscIds) p.savedAscIds = [...tracker.ascIds[i]]; // no list: the game log was not read for it yet
    });
    state.questAutoSaved = [...questAuto];
    if (logRead && watcher.file) state.logResume = { file: watcher.file, offset: watcher.offset, head: watcher.head };
  } catch (e) { exitLog('progress not taken over: ' + ((e && e.message) || e)); }
}
// Several changes in a row make one write.
function saveState() {
  syncProgress();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    writeState();
    if (!place.hidden) try { cap().character(characterText()); } catch (_) {}
  }, 300);
}
// A save that fails is tried again after 5 seconds. The fault line says so.
// A private copy of the settings makes no backup: the backup file can be the one of the normal settings folder.
let saveFailed = false;
function writeState() {
  let why = '';
  try { safeFile.writeText(statePath(), JSON.stringify(state, null, 2), { keep: SETTINGS.keep, backup: !place.hidden, wait: quitting ? 1500 : 0 }); } catch (e) { why = String((e && e.message) || e); }
  if (why && !quitting) { clearTimeout(saveTimer); saveTimer = setTimeout(writeState, 5000); }
  if (!!why === saveFailed) return;
  saveFailed = !!why;
  exitLog(why ? 'settings not saved: ' + why : 'settings saved again');
  if (!quitting) pushAll();
}

// Plain-text summary of each player: level, character panel numbers, worn items, gems and passives.
function characterText() {
  const out = ['Written ' + new Date().toISOString()];
  const when = (t) => (t ? new Date(t).toISOString() : 'unknown time');
  state.players.forEach((p, i) => {
    const b = BUILDS[i] || {};
    if (!p || (i > 0 && state.setup && state.setup.count === 1)) return;
    if (p.follow && !p.nameSeen) out.push('', 'Saved name "' + p.charName + '" has no level line in the game log. Level follows ' + p.follow + '.');
    out.push('', '===== Player ' + (i + 1) + ': ' + (logName(p) || '(no character name)') + ' | ' + (b.label || b.className || '') + ' | level ' + p.level + ' =====');
    const sh = p.sheet;
    let A = null;
    try { A = needsFor(i).attrs; } catch (_) {}
    if (sh) {
      out.push(sh.at || !sh.globesAt ? 'Character panel (screen scan at ' + when(sh.at || (sh.resOff || {}).at) + ', level ' + (sh.level || (sh.resOff || {}).resLevel || '?') + '):' : 'Life and Mana over the globes (screen scan at ' + when(sh.globesAt) + '). The character panel was not scanned:');
      const nums = ['life', 'mana', 'spirit', 'es'].filter((k) => sh[k] != null).map((k) => k + ' ' + sh[k]);
      if (nums.length) out.push('  ' + nums.join(', '));
      if (sh.attrs) out.push('  attributes: ' + Object.entries(sh.attrs).map(([k, v]) => k + ' ' + v).join(', '));
      if (sh.res) out.push('  resistances: ' + Object.entries(sh.res).map(([k, v]) => k + ' ' + v).join(', '));
    } else out.push('Character panel: not scanned yet');
    if (A) {
      const say = (f) => ['str', 'dex', 'int'].map((k) => k + ' ' + f(k)).join(', ');
      if (A.known === false) out.push('Attributes now: not known. Range: ' + say((k) => A.low[k] + ' to ' + A.high[k]) + '. Assumed split of the attribute passives: ' + say((k) => A.use[k]) + ', which gives ' + say((k) => A.have[k]));
      else out.push('Attributes now: ' + say((k) => A.have[k]) + (A.use ? '. Attribute passives: ' + say((k) => A.use[k]) : ''));
    }
    if (p.resExtra && Object.keys(p.resExtra).length) out.push('Other resistance set in the Gear tab: ' + Object.entries(p.resExtra).map(([k, v]) => k + ' ' + v).join(', '));
    if (p.attrNeed && Object.keys(p.attrNeed).length) out.push('Gem attribute needs set in the Gear tab: ' + Object.entries(p.attrNeed).map(([k, v]) => k + ' ' + v).join(', '));
    if (p.treePoints) out.push('Passive points (screen scan at ' + when(p.treePoints.at) + '): ' + Object.entries(p.treePoints).filter(([k]) => k !== 'at').map(([k, v]) => k + ' ' + v).join(', '));
    const live = typeof tracker !== 'undefined' && tracker && tracker.taken && tracker.taken[i];
    const taken = live ? [...live] : p.savedPassives || [], names = {};
    for (const id of taken) { const n = nodeName(TREE_INDEX, id, b.className) || 'node ' + id; names[n] = (names[n] || 0) + 1; }
    out.push('Passive tree from the game log: ' + taken.length + ' nodes');
    if (taken.length) out.push('  ' + Object.entries(names).sort((a, c) => c[1] - a[1]).map(([n, k]) => (k > 1 ? n + ' x' + k : n)).join(', '));
    const asc = live && tracker.asc[i] ? [...tracker.asc[i]] : p.savedAsc || [];
    if (asc.length) out.push('Ascendancy: ' + asc.join(', '));
    const gems = Object.keys(p.gemsOwned || {});
    out.push('Gems ticked as owned: ' + (gems.length ? gems.join(', ') : 'none'));
    const lv = Object.entries(p.gemLevels || {}), from = (g, n) => { const c = (p.gemCopies || {})[g]; return c && c.level === n ? ' (copied, quality ' + (c.quality || 0) + '%)' : ' (typed)'; };
    if (lv.length) out.push('Gem levels: ' + lv.map(([g, n]) => g + ' ' + n + from(g, n)).join(', '));
    const worn = character.slotStates(charOf(i), b, liveStage(i)).filter((x) => x.name);
    out.push('Worn items saved: ' + (worn.length ? worn.length + ' slots' : 'none'));
    for (const x of worn) {
      const it = character.itemOf(charOf(i).slots[x.slot]);
      out.push('', '--- ' + x.label + ' (' + x.state + (x.at ? ', ' + new Date(x.at).toISOString() : '') + ') ---', String((it && it.raw) || x.name).replace(/\r\n/g, '\n').trim());
    }
  });
  return out.join('\n');
}
// A save that does not wait, for the end of the program.
function saveStateNow() {
  clearTimeout(saveTimer);
  writeState();
}

// ---------- runtime ----------
const BUILDS = []; // the builds in use, one for each player
const views = [];  // the page of the main window
let dashWin = null;
let switching = false;
const watcher = new LogWatcher();
const tracker = new PassiveTracker(BUILDS);
let lastItem = null;
let lastEval = null;
let tray = null;
let zone = ''; // the zone of the last zone line
let logStatus = { ok: false, path: null };
let trackingLive = false;
// The quest of an area is ticked when the character enters the next area. A town does not count as one.
let QUESTS = [];                // ledger.questList: the rows of the guide, then the other rows of the game
const questAreas = new Set();   // the areas of the rows of the guide
const questAuto = new Set();    // the areas that are done by the log
function rebuildQuests() {
  const guide = BUILDS.map((b) => b.quests).find((rows) => rows && rows.length);
  QUESTS = ledger.questList(GAME_QUESTS, guide || null);
  questAreas.clear();
  for (const q of QUESTS) if (q.listed) questAreas.add(q.area.toLowerCase());
}
// ---------- the character that plays ----------
// The game log names a character only when it levels, and it has the level lines of the party too. The user plays another character when
// a name that is none of the players has two level lines since a login, with no line that it joined or left the area and with no level
// line of a player. Its passives, areas and copies are not saved until the next login, a level line of a player or a line that it joined
// or left. A party member that was in the area first has no line that it joined.
// held: the work on the passives and areas since then. It is done when a line shows that the name is another player.
// took: a character of level 2 or lower took the place of the followed one since the login.
// start: the passives, ascendancy points and quests at the login. since: the work on them since then. The other character can take passives
// before its level lines, so the state of the login comes back when the program knows that it plays (undoLogin).
const plays = { login: false, own: false, once: '', other: '', party: new Set(), held: [], took: false, start: null, since: [] };
function newLogin() {
  onePlays.login();
  const copy = (list) => (list || []).map((s) => new Set(s));
  const start = progressRead ? { taken: copy(tracker.taken), asc: copy(tracker.asc), ascIds: copy(tracker.ascIds), quests: [...questAuto], players: state.players.map((p) => ({ sheet: p.sheet, attr: p.treeNodeAttr, attrAt: p.treeNodeAt, since: (p.before || {}).since })) } : null;
  Object.assign(plays, { login: true, own: false, once: '', other: '', party: new Set(), held: [], took: false, start, since: [] });
}
// undo: undoLogin takes this work back.
function whenOurs(work, undo) {
  if (plays.other) { plays.held.push(work); return; }
  if (undo && plays.start) plays.since.push(work);
  work();
}
const noUndo = () => Object.assign(plays, { start: null, since: [] });
function undoLogin(live) {
  const s = plays.start, list = plays.since;
  noUndo();
  if (!s || s.taken.length !== tracker.taken.length) refill.add(0);
  else if (list.length) {
    for (const k of ['taken', 'asc', 'ascIds']) tracker[k] = s[k];
    questAuto.clear();
    for (const q of s.quests) questAuto.add(q);
    state.players.forEach((p, i) => {
      const x = s.players[i];
      if (!x) return;
      if (x.sheet && p.sheet && x.sheet.at === p.sheet.at) p.sheet = x.sheet; // a newer scan stays
      if (x.attr && x.attrAt === p.treeNodeAt) p.treeNodeAttr = x.attr;
      if (x.since && p.before) p.before.since = x.since;
    });
    plays.held = list;
  }
  if (live) { refillNow(); pushAll(); saveState(); }
}
// The name of plays.other is another player: the work that was held is done now.
function notOther() {
  const list = plays.held, was = plays.other;
  Object.assign(plays, { other: '', held: [] });
  for (const work of list) work();
  if (was && logRead) { refill.add(0); refillNow(); }
  if (list.length && logRead) { pushAll(); saveState(); }
}
// An earlier run has read this line: the saved state has its effect.
const readBefore = (ev) => !!ev.backfill && !ev.fresh && !wholeLog;
function partyLine(ev) {
  const n = String(ev.name || '').toLowerCase(), p = state.players[0];
  plays.party.add(n);
  if (plays.other.toLowerCase() === n) notOther();
  if (setupCountNow() !== 1 || !p.before || p.nameSeen || (p.follow || '').toLowerCase() !== n) return;
  // The followed character is another player: the one before it comes back, with the passives that were taken since.
  p.follows = (p.follows || []).filter((x) => x.toLowerCase() !== n);
  if (p.before.name) p.follow = p.before.name; else delete p.follow;
  p.level = p.before.level;
  Object.assign(plays, { own: false, took: false });
  if (!(p.before.taken && readBefore(ev))) bringBack(0, true);
  if (logRead) { pushAll(); saveState(); }
}
// Puts back what newCharacter took out. since: with the passives and quests of the time after it.
function bringBack(i, since) {
  const p = state.players[i], b = p.before || {};
  delete p.before;
  if (!b.taken) return;
  for (const k of ['taken', 'asc', 'ascIds']) tracker[k][i] = new Set(b[k]);
  const later = since ? [...questAuto] : [];
  questAuto.clear();
  for (const area of (b.quests || []).concat(later)) questAuto.add(area);
  if (since) for (const [kind, id, name] of b.since || []) tracker.apply(kind, id, name);
}
// own: the line is of one of the players.
function levelOf(ev, own) {
  const n = ev.name.toLowerCase();
  if (own) { plays.own = true; noUndo(); notOther(); return; }
  if (!plays.login || plays.own || plays.other || plays.party.has(n)) return;
  if (plays.once !== n) { plays.once = n; return; }
  plays.other = ev.name;
  undoLogin(!ev.backfill);
  if (!ev.backfill) BUILDS.forEach((_, i) => send(i, 'toast', { text: 'Another character plays: ' + ev.name + '. Its passives and copies are not saved until the next login.', ms: 9000 }));
}
// ---------- quests by the zones ----------
let walk = questWalk.newWalk();
// A zone line. An area with a quest reward counts as done when the player goes on to another area. old: an earlier run has read the line, and the saved
// list has its effect. It can be of another character than the one that plays now.
function questZone(name, old) {
  const left = questWalk.step(walk, name);
  if (!old) areaLeft(left);
}
// The quests of a player from the areas its character has left in the game log. Two people on one screen share one list: it stays.
function questsFromLog(i, log, name) {
  const n = onePlays.now(), p = state.players[i], done = [...questWalk.leftAreas(treeMaps.zonesOf(log, name))].filter((a) => questAreas.has(a));
  if (n < 0) return;
  if (i !== n) { p.quests = { manual: (p.quests || {}).manual || {}, auto: done }; return; }
  questAuto.clear();
  for (const a of done) questAuto.add(a);
}
function areaLeft(area) { if (area && questAreas.has(area) && trackingLive) whenOurs(() => questAuto.add(area), true); }
// ---------- two characters of one person (src/main/onePlays.js) ----------
const onePlays = makeOnePlays({ state: () => state, builds: () => BUILDS, tracker, gems: (i) => screenScan.gemsOf(i), moved: (i, was) => characterMoved(i, was) });
// Another character is in the game: the quests that are done belong to one character, and its page is shown. Its passives are read from the log.
function characterMoved(i, was) {
  const from = state.players[was], to = state.players[i], own = to.quests || {};
  from.quests = { manual: Object.assign({}, state.questManual), auto: progressRead ? [...questAuto] : [...(state.questAutoSaved || [])] };
  delete to.quests;
  state.questManual = Object.assign({}, own.manual);
  state.questAutoSaved = [...(own.auto || [])];
  questAuto.clear();
  for (const area of state.questAutoSaved) questAuto.add(area);
  walk = questWalk.newWalk();
  show(i);
  noUndo();
  exitLog('player ' + (i + 1) + ' is in the game');
  if (!logRead) return;
  readBothFromLog();
  saveState();
  pushAll();
  pushTrees();
}
function readBothFromLog() { BUILDS.forEach((_, i) => refill.add(i)); refillNow(); }

// ---------- session figures (src/main/session.js) ----------
const session = makeSession({ builds: () => BUILDS, players: () => state.players, quests: () => QUESTS, questRows: () => questView(), zone: () => zone, logName: (p) => logName(p), lastLine: () => watcher.lastTs });
const { stats, recap, resetStats, statsView, recapView, recapWorth, zoneView } = session;

// ---------- shutdown ----------
// A quit, a restart after a file change and an installed update run the same steps: saveForEnd, then stopParts.
// app.exit sends no quit event, so restartProgram calls them itself.
// restart: the recap is saved as seen. Its box opens at the next start after a quit only.
function saveForEnd(restart) {
  try { syncProgress(); } catch (_) {}
  saveStateNow();
  try {
    if (recapWorth()) { state.lastRecap = Object.assign(recapView(), { seen: !!restart }); saveStateNow(); }
  } catch (e) { exitLog('recap not saved: ' + ((e && e.message) || e)); }
}
// Ends every part of the program. One that fails does not stop the others.
function stopParts() {
  const step = (name, fn) => { try { fn(); } catch (e) { exitLog('shutdown: ' + name + ' failed ' + ((e && e.message) || e)); } };
  step('keys', () => { keysLive = false; globalShortcut.unregisterAll(); });
  step('log watcher', () => watcher.stop());
  step('clipboard watcher', () => stopPriceWatch());
  step('StashSage', () => { if (ssEngine) ssEngine.stop(); });
  step('price evidence', () => { if (priceSaveTimer) { clearTimeout(priceSaveTimer); savePriceEvidence(); } });
  step('trade limits', () => { if (limitSaveTimer) saveLimits(); limitSaver.flush(); });
  step('recent checks', () => checks.flush());
  step('own listings', () => ownListings.flush());
  step('price checks', () => checkSaver.flush());
  step('sell-through log', () => { if (sellLogObj) sellLogObj.flush(); });
  step('craft session', () => { if (craftCtl) craftCtl.flush(); });
  step('craft files', () => craftFiles.flush());
  if (EDITION.craft) step('craft solver', () => { require('./src/craftWorker').close(); });
  step('settings', () => { if (saveFailed) writeState(); }); // the last save of saveForEnd failed: one more try
  step('gear capture', () => { if (capture) exitLog('gear capture ended: the program ends. ' + captureSaved()); });
  step('capture log', () => cap().flush());
}
let quitting = false; // the program ends: the main window closes for real
app.on('before-quit', () => { exitLog('before-quit'); if (sessionEnded) return; quitting = true; saveForEnd(false); });
app.on('will-quit', stopParts);
// Windows shuts down or the user signs out: Electron sends no before-quit and no will-quit then. Each window reports it.
let sessionEnded = false;
function endSession() {
  if (sessionEnded) return;
  sessionEnded = true;
  quitting = true;
  saveForEnd(false);
  stopParts();
  exitLog('session-end');
}
app.on('second-instance', () => { if (dashWin || setupShown()) showMain(); }); // the program was started again: the running one comes to the front
// What was on screen before a restart: { at, page, own: ['craft', 'atlas'], min, capture }. capture: a gear capture ran and ended with it. own: windows of their own. min: the main window
// was minimized. The next start reads it within a minute and opens the same, once and without the focus.
let resume = null;
let quietTool = false; // the own window that opens now takes no focus
const onView = (w) => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
function openAgain() {
  const r = resume;
  resume = null;
  if (!r) return;
  quietTool = true;
  try {
    if ((r.own || []).includes('craft')) showCraft();
    if ((r.own || []).includes('atlas')) showTrees();
    appPages.start(r.page);
    if (r.capture) gearCard('Gear capture ended', 'The program was restarted. The saved items stay saved. Press Capture gear to go on.', STEP_MS);
  } catch (e) { exitLog('pages of the last run not opened: ' + ((e && e.message) || e)); }
  quietTool = false;
}
// quiet: the new start does not take the focus from the game.
function restartProgram(quiet) {
  quitting = true; // the last saves wait for a held file
  if (dashWin && !dashWin.isDestroyed()) state.resume = { at: Date.now(), page: appPages.page(), own: [onView(craftWin) && 'craft', onView(treesWin) && 'atlas'].filter(Boolean), min: dashWin.isMinimized(), capture: !!capture };
  saveForEnd(true);
  stopParts();
  try { relaunchApp(quiet); } catch (e) { quitting = false; throw e; }
  app.exit(0);
}
// No restart after a file change is made while the user plays or works on a page of the program.
//   'play'   the last copy, scan or card is under 5 minutes old and the game is in front, or was a minute ago
//   'use'    the last click on a page is under a minute old, or under 5 minutes with a window of the program in front
let gameFront = null; // the clipboard helper reports it. null: not known, the 5 minutes count alone
let frontEnd = 0;     // the game left the front
let playAt = 0;       // the last copy, scan or card
let useAt = 0;        // the last action a page sent
const PLAY_STILL = 5 * 60000, FRONT_STILL = 60000;
function notePlay() { playAt = Date.now(); }
function inPlay() {
  const now = Date.now();
  if (now - playAt < PLAY_STILL && (gameFront !== false || now - frontEnd < FRONT_STILL)) return 'play';
  return now - useAt < (BrowserWindow.getFocusedWindow() ? PLAY_STILL : FRONT_STILL) ? 'use' : '';
}
// The button of the fault line. It ends the wait for play and for a check. An install of an update restarts the program itself.
function restartNow() { if (!restartWait || updateStatus.busy || quitting) return; exitLog('restart: the user pressed Restart now'); restartProgram(false); }
let restartWait = ''; // what a restart after a file change waits for: 'play', 'use', or what runs. The pages name it (faultsView)
const WAIT_TEXT = { play: 'until the game was not in front for 1 minute, or until 5 minutes pass without a copy, scan or card.', use: 'until 5 minutes pass without a click on a page of this program. With another window in front it waits 1 minute.' };
// What runs now, for the restart after a file change. '' when nothing does.
function busyNow() {
  if (scanning()) return 'screen scan';
  if (priceBusy || priceStack.busy() || priceTail) return 'price check';
  if (priceStack.cards.length) return 'price cards on screen';
  if (capture) return 'gear capture';
  if (updateStatus.busy) return 'update install';
  return craftCtl ? craftCtl.busy() : '';
}

// ---------- screen scan: one screenshot per key press, read with the OCR of Windows (src/main/screenScan.js) ----------
// One press gives one picture. Nothing is read without a press.
// With two players on one screen the left half belongs to the first and the right half to the second.
// Runeshape reward prices: a saved table in Exalted Orbs, loaded on the first scan.
let runeTable = null;
function runePrices() {
  if (runeTable === null) { try { runeTable = runeshape.loadTable(loadStackTable().file); } catch (_) { runeTable = false; } }
  return runeTable || null;
}
// Result window for Runeshape rewards and Ritual offers: a small panel at the top centre of the game's screen. It takes no focus and no clicks.
let runeWin = null;
let runeTimer = null;
const STEPS_MS = 15000; // a list of steps takes longer to read
let lastRune = null; // the rewards of the last scan, for the Prices page
// Result windows (Runeshape rewards, price check) close this long after they appear.
function popMs() { const n = Number(state.ui && state.ui.popSeconds); return (n >= 2 && n <= 120 ? n : 5) * 1000; }
function showRuneResult(rune) {
  lastRune = { at: Date.now(), asOf: String(loadStackTable().at || rune.asOf || ''), title: rune.title || '', steps: (rune.steps || []).map((s) => s.text), rows: rune.rows.map((r) => ({ label: r.label, price: r.price, note: r.note, tier: r.tier === '?' ? '' : r.tier, tag: r.tag || '' })) };
  appPush.dirty('prices');
  const d = gameDisplay();
  // The steps of the Ritual offers take one or two lines each. The window is clear below its box, so it can be too high.
  const steps = rune.steps || [], width = rune.tags ? 600 : 470, ms = steps.length ? Math.max(popMs(), STEPS_MS) : popMs();
  const height = Math.min(d.workArea.height - 40, 118 + rune.rows.length * 25 + steps.length * 38);
  const bounds = { x: Math.round(d.workArea.x + (d.workArea.width - width) / 2), y: d.workArea.y + 24, width, height };
  const payload = { title: rune.title || 'Runeshape rewards', sub: rune.sub, pick: rune.pick, steps: steps.map((s) => s.text), tags: !!rune.tags, rows: rune.rows, asOf: rune.asOf, take: rune.take, ms, key: (state.hotkeys.scan || 'Control+Shift+G').replace('Control', 'Ctrl') };
  // The close timer starts when the window is on screen.
  const fill = () => {
    if (!runeWin || runeWin.isDestroyed()) return;
    runeWin.setBounds(bounds); runeWin.showInactive(); runeWin.setAlwaysOnTop(true, 'screen-saver'); runeWin.webContents.send('rune', payload);
    clearTimeout(runeTimer);
    runeTimer = setTimeout(() => { if (runeWin && !runeWin.isDestroyed()) runeWin.destroy(); }, ms);
  };
  clearTimeout(runeTimer);
  if (runeWin && !runeWin.isDestroyed()) { fill(); return; }
  runeWin = new BrowserWindow(Object.assign({
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false,
    show: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, webPreferences: webPrefs()
  }, bounds));
  runeWin.setIgnoreMouseEvents(true);
  runeWin.setVisibleOnAllWorkspaces(true);
  runeWin.loadFile(path.join(__dirname, 'renderer', 'rune.html'));
  runeWin.webContents.once('did-finish-load', fill);
  runeWin.on('closed', () => { runeWin = null; });
}
// ---------- price check ----------
// Trigger: the game puts an item text with modifier tiers on the clipboard. That happens on a manual Ctrl+C and on
// the Exiled Exchange 2 price key (Ctrl+D by default), which makes the game do the same copy. With the copy key on,
// the helper script makes that copy on Ctrl+D when Exiled Exchange 2 has not made it.
// scripts/clipwatch.ps1 reports each clipboard change made while the game window is in front. The overlay then reads the
// clipboard once. Text that does not start with "Item Class:" is ignored and not kept.
// If the watcher cannot start, the clipboard is checked twice a second.
// One item runs one to five searches on the official trade site, inside a share of the site's request limits.
// The result window sits beside the Exiled Exchange 2 price panel. It shows the price index figure first, then the measured price.
const priceCheck = require('./src/priceCheck');
// StashSage engine: a background process with StashSage's models. It adds one line to the price window: the model
// figure and the median of the nearest listings in the model's data. It sends nothing over the network.
const stashSage = EDITION.engine ? require('./src/stashSage') : null;
const priceBlend = require('./src/priceBlend');
const firstEstimate = require('./src/firstEstimate');
const sellThrough = require('./src/sellThrough');
const buildDemand = require('./src/buildDemand');
let ssEngine = null;
function stashOn() { return EDITION.engine && (!state.ui || state.ui.stashSage !== false); }
function stashEngine() {
  if (!ssEngine) {
    ssEngine = stashSage.makeEngine({
      dir: path.join(app.getPath('documents'), EDITION.name, 'stashsage'),
      script: path.join(__dirname, 'scripts', 'stashsage', 'stashsage_engine.py'),
      log: (t) => exitLog(t),
      onChange: () => { try { updateTray(); pushAll(); } catch (_) {} }
    });
  }
  return ssEngine;
}
function startStash() { if (stashOn() && priceOn()) stashEngine().start(); }
function stashView() { return Object.assign({ on: stashOn() }, ssEngine ? ssEngine.view() : { state: 'off', trained: '', stashsage: '', league: '' }); }
function setStashOn(on) {
  state.ui = Object.assign({}, state.ui, { stashSage: !!on });
  saveState();
  if (on) startStash(); else if (ssEngine) ssEngine.stop();
}
const uniquePrices = require('./src/uniquePrices');
let priceWin = null;
let priceTimer = null;
let pricePoll = null;
let priceSeen = '';
let priceSeenAt = 0;
let ctrlDown = null;    // from the clipboard helper: true, false, or null when it is not running
let priceHold = false;  // Ctrl was down at the copy and has stayed down
let priceHover = false; // the pointer is on a row of the window that takes clicks
let priceOver = false;  // the pointer is on the window
let priceHeld = false;  // this result was shown with Ctrl held
let selfCopyAt = 0;     // when the helper pressed the game's copy key
let copySentAt = 0;     // the same time, cleared when the clipboard change arrives
let hotLogged = false;  // the hotkey registration was written to the log once
let copyKeyTaken = false; // another program holds Ctrl+D
let copySentAtPoint = null; // the same place as a point
let exchangeAt = 0;     // when an item of the currency exchange was read
const COPY_WAIT = 1200, COPY_WAIT_EXCHANGE = 450; // the time a copy has. In the exchange window the game makes none, so the next press waits less
let copySentFrom = '';  // where the pointer was at the press
function pointerAt() { try { return screen.getCursorScreenPoint(); } catch (_) { return null; } }
function pointerText() { const p = pointerAt(); return p ? p.x + ', ' + p.y : 'unknown'; }
// A press with no clipboard change after it is written to the log and shown on a small card: the game made no copy
// (no item under the pointer, or the game did not take the key). The currency exchange of the game makes no copy of its items: the name under
// the pointer is read from one picture of the screen, and its price is shown.
function copyCheck(wait) {
  if (!copySentAt || Date.now() - copySentAt < wait - 100) return;
  copySentAt = 0;
  exitLog('copy key: the clipboard did not change after the press. Pointer at ' + copySentFrom);
  exchangeItem(copySentAtPoint).then((item) => {
    if (item && item.name) { exchangeAt = Date.now(); priceRequest(exchangeRead.itemText(item.name)); return; }
    const text = item && item.text.length >= 4 ? item.text.slice(0, 60) : '';
    showNoItem('No item read', 'The game made no copy. ' + (text ? 'The text under the pointer is in no price list: ' + text + '.' : 'Hover an item and press Ctrl+D.'), NO_ITEM_MS);
  });
}
async function exchangeItem(point) {
  if (!point || !priceOn() || capture) return null;
  try {
    const item = await screenScan.readItemAt(screen.getDisplayNearestPoint(point), point, runePrices());
    if (item) exitLog('copy key: text under the pointer: ' + (item.name || item.text + ' (in no price list)'));
    return item;
  } catch (e) { exitLog('copy key: the screen was not read. ' + ((e && e.message) || e)); return null; }
}
let priceShow = false;  // cards were sent to the page and the window waits for its layout report
let priceStay = 0;      // the results on screen stay until this time
let priceOverId = 0;    // the card the pointer is on, as the page was told. 0: none
let priceRight = true;  // the cursor was on the right half of the game (inventory side) when the stack began
let priceBusy = false;  // one trade-site check runs at a time
let priceSide = null;   // the screen area of the stack on screen, set by its first card
let priceZones = null;  // { cards: [{ box, rows }] }: rectangles the page reported, in window coordinates
const PRICE_W = 520;    // width of one card
const PRICE_COLS = 4;   // columns of cards at most
const priceStackLib = require('./src/priceStack');
const priceStack = priceStackLib.makeStack({ held: () => priceOverId });
function priceOn() { return !state.ui || state.ui.priceCheck !== false; }
// Ctrl+D copies the hovered item: the helper presses the game's Ctrl+C. Off: another tool or the user makes the copy.
function copyKeyOn() { return !state.ui || state.ui.copyKey !== false; }
function priceRates() {
  try { return priceCheck.ratesFrom(loadStackTable().items); } catch (_) { return { exalted: 1 }; }
}
let otherTool = null; // Exiled Exchange 2 runs: the clipboard helper reports it once a second. null: not known, it counts as running
// Font size of Exiled Exchange 2, read from its settings file. Its price panel is 28.4 times this wide.
let eeFont = 0;
function eeFontSize() {
  if (eeFont) return eeFont;
  eeFont = 16;
  try {
    const n = Number(JSON.parse(fs.readFileSync(path.join(app.getPath('appData'), 'exiled-exchange-2', 'apt-data', 'config.json'), 'utf8')).fontSize);
    if (n >= 8 && n <= 40) eeFont = n;
  } catch (_) { /* it is not installed */ }
  return eeFont;
}
// The stack of cards stands beside the Exiled Exchange 2 panel, on the side away from the game's inventory or stash
// panel. While that program does not run, the stack stands beside the game's panel. Further columns go toward the middle of the screen: to the left
// when the stack began on the inventory side, to the right when it began on the stash side.
// The window covers every column and the full height. It passes clicks to the game outside the cards' button rows.
function priceArea() {
  const d = gameDisplay();
  const g = d.bounds, wa = d.workArea;
  const panel = Math.round(g.height * 986 / 1600); // the game's side panel
  const ee = otherTool === false ? 0 : Math.round(28.4 * eeFontSize());
  let x = priceRight ? g.x + g.width - panel - ee - 8 - PRICE_W : g.x + panel + ee + 8;
  x = Math.max(wa.x, Math.min(wa.x + wa.width - PRICE_W, x));
  const room = priceRight ? x + PRICE_W - wa.x : wa.x + wa.width - x;
  const cols = Math.max(1, Math.min(PRICE_COLS, Math.floor(room / PRICE_W)));
  return { x: priceRight ? x + PRICE_W - cols * PRICE_W : x, y: wa.y + 24, width: cols * PRICE_W, height: Math.max(200, wa.height - 40), cols, dir: priceRight ? 'left' : 'right' };
}
const priceWinBounds = (a) => ({ x: a.x, y: a.y, width: a.width, height: a.height });
// A new stack: its side comes from where the pointer is.
function startStack() {
  clearTimeout(closeTimer);
  closeTimer = null;
  try { const c = screen.getCursorScreenPoint(); const g = gameDisplay().bounds; priceRight = c.x >= g.x + g.width / 2; } catch (_) {}
  priceSide = priceArea();
  if (priceWin && !priceWin.isDestroyed()) priceWin.setBounds(priceWinBounds(priceSide));
}
// A monitor went away or has another size now: the cards on screen get the place a new stack has.
function movePrice() {
  if (!priceStack.cards.length || !priceSide || !priceWin || priceWin.isDestroyed()) return;
  const was = JSON.stringify(priceSide);
  priceSide = priceArea();
  if (JSON.stringify(priceSide) === was) return;
  priceWin.setBounds(priceWinBounds(priceSide));
  pushPrice();
}
// The window is made once and hidden between results.
let priceReady = false; // the page has loaded and takes results
function ensurePriceWin(then) {
  if (priceWin && !priceWin.isDestroyed()) {
    if (then) { if (priceReady) then(); else priceWin.webContents.once('did-finish-load', then); }
    return;
  }
  priceReady = false;
  priceWin = new BrowserWindow(Object.assign({
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, movable: false,
    show: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, webPreferences: webPrefs()
  }, priceWinBounds(priceArea())));
  priceWin.setIgnoreMouseEvents(true); // no { forward: true }: it makes a mouse hook for the whole system, also for a hidden window, and passes on moves only, no click. pricePointerCheck follows the pointer
  priceWin.setVisibleOnAllWorkspaces(true);
  priceWin.loadFile(path.join(__dirname, 'renderer', 'price.html'));
  priceWin.webContents.once('did-finish-load', () => { priceReady = true; if (then) then(); });
  priceWin.webContents.on('before-input-event', priceKey);
  priceWin.on('closed', () => { priceWin = null; priceReady = false; });
}
function revealPrice() {
  if (!priceShow || !priceWin || priceWin.isDestroyed()) return;
  priceShow = false;
  if (!priceStack.cards.length) return;
  showPriceWin();
  // The time of a result starts when it is on screen. A redraw with nothing new does not start it again.
  const fresh = priceStack.cards.filter((c) => c.state === 'done' && !c.notice && !c.seen);
  for (const c of fresh) c.seen = true;
  if (fresh.length) priceStay = Date.now() + popMs();
  armPriceClose();
  setTimeout(rateCards, 0);
}
// When the stack of cards closes:
//   a check is queued or running: it stays, five and a half minutes at most after the last change. A finished card leaves after a minute.
//   otherwise: after the "Result windows" seconds, counted from the newest result.
//   Ctrl has been down since the last copy: it stays longer than that, until Ctrl is released.
// The pointer on a card holds the stack open. A pointer that lies still since the card came under it does not (pricePoint). After a
// check with Ctrl held it closes 0.8 seconds after the pointer leaves at the earliest, after any other check the full time after that.
function armPriceClose() {
  clearTimeout(priceTimer);
  if (!priceWin || priceWin.isDestroyed() || !priceWin.isVisible() || priceHover || priceOver) return;
  if (priceStack.busy()) { priceTimer = setTimeout(hidePrice, BUSY_MS); dropDone(); return; }
  if (priceHold) return;
  priceTimer = setTimeout(hidePrice, Math.max(800, priceStay - Date.now()));
}
const BUSY_MS = 330000, DONE_MS = 60000, DONE_STEP = 5000;
let doneTimer = null;
// While other checks wait or run, a finished card leaves DONE_MS after its end. The pointer on a card and a held Ctrl keep it.
function dropDone() {
  clearTimeout(doneTimer);
  doneTimer = null;
  if (!priceStack.busy()) return; // the close time of the stack counts
  const now = Date.now(), done = priceStack.cards.filter((c) => c.state === 'done');
  for (const c of done) if (!c.doneAt) c.doneAt = now;
  const old = priceHover || priceOver || priceHold ? [] : done.filter((c) => now - c.doneAt >= DONE_MS);
  for (const c of old) priceStack.remove(c.id);
  if (done.length > old.length) doneTimer = setTimeout(dropDone, DONE_STEP);
  if (old.length) pushPrice();
}
// The clipboard helper reports the Ctrl key going down and up. A release counts after a quarter second:
// a tool that presses the copy keys for the user can lift Ctrl for an instant.
let ctrlUpTimer = null;
function onCtrlLine(down) {
  clearTimeout(ctrlUpTimer);
  ctrlUpTimer = null;
  if (down) { if (ctrlDown !== true) onCtrl(true); return; }
  ctrlUpTimer = setTimeout(() => { ctrlUpTimer = null; onCtrl(false); }, 250);
}
function onCtrl(down) {
  ctrlDown = down;
  if (down || !priceHold) return;
  priceHold = false;
  if (!priceStack.cards.length) return;
  // A result that had its time closes at the release. A newer one stays for the rest of it, with another closing line.
  if (!priceStack.busy() && !priceHover && !priceOver && !priceShow && Date.now() >= priceStay) hidePrice(); else pushPrice();
}
// One card as the page draws it. The closing line is the stack's.
// The builds that want the item of a card and the line it lacks (src/buildDemand.js), '' when no build wants it. Worked out once for
// each card. A craft card and a notice have no item text.
function wantedLine(card) {
  if (card.craft || card.notice || !card.key) return '';
  if (card.wanted == null) {
    try { card.wanted = buildDemand.brief(card.key, { own: buildDemand.ownOf(BUILDS[playsOrFirst()]) }); } catch (e) { card.wanted = ''; exitLog('builds of an item failed ' + ((e && e.message) || e)); }
  }
  return card.wanted;
}
// The line of a card whose item is an upgrade for the build (src/upgradeLine.js), '' for any other one. The gear check of the same copy has the
// figures (lastEval), so the first draw waits for nothing. A card without them, and a unique the guide names, are rated by rateCards.
const { upgradeLine } = require('./src/upgradeLine');
// A result for a unique item says nothing about an upgrade yet.
const byName = (results) => results.some((r) => r && r.kind === 'unique');
// Two copies of one item. The line ends and the blanks around the text do not count.
const plainText = (text) => String(text || '').replace(/\r/g, '').trim();
const sameText = (a, b) => plainText(a) === plainText(b);
function upgradeText(item, results) {
  const n = visibleCount(), found = results.slice(0, n).map((r, i) => ({ r, line: upgradeLine(item, r, { level: state.players[i].level, attrs: () => !!needsFor(i).attrs, name: n > 1 ? BUILDS[i].label : '' }) })).filter((x) => x.line);
  return found.length ? found.sort((a, b) => (b.r.pctEq || 0) - (a.r.pctEq || 0))[0].line : '';
}
function upgradeOf(card) {
  if (card.craft || card.notice || !card.key) return '';
  const r = lastEval && lastItem && lastEval.name === lastItem.name && sameText(lastItem.raw, card.key) ? lastEval.results : null;
  if (r && card.upFrom !== r) {
    card.upFrom = r;
    card.rated = !byName(r);
    if (card.rated) { try { card.up = upgradeText(lastItem, r); } catch (e) { card.up = ''; exitLog('upgrade line failed ' + ((e && e.message) || e)); } }
  }
  return card.up || '';
}
// The gear check of a copy ended. A card of this item that was drawn before gets its line.
function cardJudged() {
  const c = priceStack.cards.find((x) => (x.state === 'done' || x.drawn) && !x.craft && !x.notice && sameText(x.key, lastItem.raw)), was = c && c.up;
  if (c && upgradeOf(c) !== (was || '')) pushPrice();
}
// The cards are on screen: the gear check of each one that has none.
function rateCards() {
  let news = false;
  for (const c of priceStack.cards) {
    if (c.craft || c.notice || !c.key) continue;
    const was = upgradeOf(c);
    if (c.rated) continue;
    c.rated = true;
    try {
      const item = engine.parseItem(c.key);
      c.up = item && /^(?:Rare|Unique)$/.test(item.rarity) ? upgradeText(item, BUILDS.slice(0, visibleCount()).map((_, i) => judgeItem(item, i, true))) : '';
    } catch (e) { c.up = ''; exitLog('upgrade line failed ' + ((e && e.message) || e)); }
    if (c.up !== was) news = true;
  }
  if (news) pushPrice();
}
function cardPayload(card) {
  let pl;
  try { pl = card.fixed || pricePayload(card.p, card.make(), card.state === 'done', card.est, card.ss); } catch (e) {
    exitLog('price card failed ' + ((e && e.message) || e));
    pl = { name: 'Item', sub: '', kind: 'unknown', head: 'No market price', lines: ['The result could not be drawn.'], picks: [], rest: '', url: false, eta: null };
  }
  const foot = card.state !== 'done' ? (card.craft ? 'Open while the plan is worked out.' : 'Open while the search runs.')
    : priceStack.busy() ? 'Open for a minute while checks run.'
      : priceHold ? 'Open while Ctrl is held.' : 'Closes after ' + Math.round(popMs() / 1000) + ' seconds.';
  // brief, base.brief: the lines of the card's short form (src/priceShow.js). The Details button shows the rest.
  const base = card.base ? Object.assign({}, card.base, { brief: cardLines.baseLines(card.base.lines) }) : null;
  const want = wantedLine(card), withWant = (l) => (want ? (l || []).concat(want) : l);
  const done = card.state === 'done', out = Object.assign({}, pl, { id: card.id, done, foot, base, craft: EDITION.craft && !!card.base });
  if (card.craft || card.notice) return Object.assign(out, { lines: withWant(pl.lines), brief: pl.lines });
  out.up = upgradeOf(card);
  const rates = priceRates(); // the stored check and the log keep pl.head and pl.lines
  return Object.assign(out, { head: cardLines.headOf(out, rates), lines: withWant(cardLines.details(pl.lines, rates, out)), brief: withWant(cardLines.lines(pl.lines, rates, out)), note: pl.kind === 'skip' ? '' : pl.note });
}
// The craft base check of one copied item (src/craftBase.js): { level, head, lines } or null. No search is sent.
function craftBaseOf(text, p) {
  if (!EDITION.craft || !p || !p.ok || p.unique || p.other) return null;
  try { const r = craftApp().baseAdvice(text, p); return r ? { level: r.level, head: r.head, lines: r.lines, targets: r.targets || [] } : null; } catch (e) { exitLog('craft base check failed ' + ((e && e.message) || e)); return null; }
}
// A small card after a copy key press that started no check: "No item read" for 1.5 seconds when the game made no copy, or
// the reason for 3 seconds. It has a close button and no other one. It is not part of the stack: with cards on screen
// stackNotice shows it. A price check replaces it.
const NO_ITEM = 0; // its card id. The stack's ids start at 1.
const NO_ITEM_MS = 1500, REASON_MS = 3000;
let noItemWait = 0; // the card was sent to the page and waits for the layout report: its time on screen
let noItemTimer = null;
function endNoItem() { noItemWait = 0; clearTimeout(noItemTimer); noItemTimer = null; }
// still: a card of the gear capture. It has no close button, and it is shown with the price check off too. asks: its question has two buttons at most:
// [{ kind: 'one' or 'two', label, slot }] (askPressed).
let cardAsks = null;
function showNoItem(name, line, ms, still, asks) {
  if (!priceOn() && !still) return;
  dropNotice();
  endNoItem(); // the closing time of the card before it would close this one
  cardAsks = asks || null;
  if (priceStack.cards.length) { stackNotice(name, line, ms, still, asks); return; }
  startStack();
  noItemWait = ms;
  ensurePriceWin(() => {
    if (!noItemWait || priceStack.cards.length || !priceWin || priceWin.isDestroyed()) return;
    const a = priceSide || (priceSide = priceArea());
    const card = { id: NO_ITEM, notice: true, still: !!still, asks, done: true, name, lines: [line] };
    priceWin.webContents.send('price', { cards: [card], maxH: a.height, maxCols: a.cols, dir: a.dir, colW: PRICE_W });
    setTimeout(revealNoItem, 200); // the page reports its layout first; this covers a missing report
  });
}
function revealNoItem() {
  if (!noItemWait || priceStack.cards.length || !priceWin || priceWin.isDestroyed()) return;
  const ms = noItemWait;
  endNoItem();
  showPriceWin();
  noItemTimer = setTimeout(hidePrice, ms);
}
// The same message while the stack has cards: a small card at its end. A newer message takes its place. The other cards keep
// their closing time and stay at least as long as the message. A full stack shows none.
let stackNoticeTimer = null;
function dropNotice() {
  clearTimeout(stackNoticeTimer);
  for (const c of priceStack.cards.filter((x) => x.notice)) priceStack.remove(c.id);
}
function stackNotice(name, line, ms, still, asks) {
  if (priceStack.cards.length >= priceStackLib.CARD_MAX) return;
  const card = priceStack.add({ key: 'notice', state: 'done', kept: false, notice: true, url: '', fixed: { notice: true, still: !!still, asks, name, sub: '', kind: 'none', head: '', lines: [line], picks: [], rest: '', url: false, eta: null } });
  priceStay = Math.max(priceStay, Date.now() + ms);
  pushPrice();
  stackNoticeTimer = setTimeout(() => {
    if (!priceStack.get(card.id)) return;
    dropNotice();
    const last = !priceStack.busy() && !priceHold && !priceHover && !priceOver && priceStay - Date.now() < 300;
    if (last) hidePrice(); else pushPrice();
  }, ms);
}
// The copy came and started no check: the item and the reason.
function showNoCheck(text) {
  let p = null;
  try { p = priceCheck.plan(text); } catch (_) { /* the text is not read */ }
  const it = (p && p.item) || {}, rarity = (/^Rarity: (.+)$/m.exec(text) || [])[1];
  const why = !p || !p.item ? 'The item text was not read.' : !p.ok ? p.reason : rarity === 'Normal' ? 'A Normal item has no modifiers to compare.' : 'The copied text has no modifier lines.';
  showNoItem([...new Set([it.name, it.base].filter(Boolean))].join(', ') || 'Item', 'No price check. ' + why, REASON_MS);
}
// The searches that are left, for the line under the newest card (renderer/priceBudget.js). The page counts down by itself, so the figures are
// sent with the cards and after a change of the limiter while the window is on screen.
const PER_ITEM = 1.7; // searches one item takes, before enough checks are stored (12 items of 2026-12-28 sent 21)
let perItem = PER_ITEM, budgetTimer = null;
const needsSearch = (c) => !c.fixed && (c.state !== 'done' || c.sent > 0);
function budgetView() {
  const newest = priceStack.cards.filter((c) => !c.notice).pop(), b = priceLimiter.budget('search', true);
  return { left: b.left, back: b.back, soon: b.soon, shut: limitsRead ? b.shut : 0, hour: b.hour, per: perItem, queued: priceStack.cards.filter((c) => c.state === 'queued' && !c.cancelled).length, search: !!newest && needsSearch(newest) };
}
const budgetShown = () => priceStack.cards.length > 0 && !!priceWin && !priceWin.isDestroyed() && priceWin.isVisible();
function budgetSoon() {
  if (budgetTimer || !budgetShown()) return;
  budgetTimer = setTimeout(() => { budgetTimer = null; if (budgetShown()) priceWin.webContents.send('price:budget', budgetView()); }, 50);
}
// Sends every card to the page. The page lays them out and reports back; then the window is shown.
function pushPrice() {
  clearTimeout(priceTimer);
  clearTimeout(closeTimer);
  closeTimer = null;
  endNoItem();
  notePlay();
  if (!priceStack.cards.length) { hidePrice(); return; }
  priceShow = true;
  ensurePriceWin(() => {
    if (!priceShow || !priceWin || priceWin.isDestroyed() || !priceStack.cards.length) return;
    const a = priceSide || (priceSide = priceArea());
    if (priceWin.isVisible()) pricePointerCheck(); // the pointer can have reached a card since the last look: the page keeps its place then
    priceWin.webContents.send('price', { cards: priceStack.cards.map(cardPayload), maxH: a.height, maxCols: a.cols, dir: a.dir, colW: PRICE_W, budget: budgetView() });
    setTimeout(revealPrice, 200); // the page reports its layout first; this covers a missing report
  });
}
// Closes the stack. Checks that are queued or running are dropped.
function hidePrice() {
  clearTimeout(priceTimer);
  endNoItem();
  clearTimeout(closeTimer);
  closeTimer = closeAt = null;
  if (priceStack.cards.length) notePlay();
  for (const c of priceStack.cards) if (c.state !== 'done') { c.cancelled = true; craftCheckEnded(c.key); }
  priceStack.clear();
  priceSide = null;
  priceShow = false;
  priceHover = false;
  priceOver = false;
  priceOverId = 0; // the empty list tells the page the same
  priceStay = 0;
  priceZones = null;
  presses.clear();
  if (priceWin && !priceWin.isDestroyed()) {
    priceWin.setIgnoreMouseEvents(true);
    priceWin.hide();
    if (priceReady) priceWin.webContents.send('price', { cards: [] });
  }
}
// The close button of one card. Its check is dropped when it is queued or running.
function closePriceCard(id) {
  if (id === NO_ITEM && !priceStack.cards.length) { hidePrice(); return; }
  const c = priceStack.remove(id);
  if (!c) return;
  if (c.state !== 'done') { c.cancelled = true; craftCheckEnded(c.key); }
  if (priceStack.cards.length) pushPrice(); else hidePrice();
}
// Presses on the close buttons follow each other fast: the middle gap in the program log is 185 ms. After such a press the window takes
// the clicks at that place for half a second more, also when no card is left there. Then none of them goes to the game. A further
// click there starts the half second again, up to one second after the press. A pointer that leaves the place ends it.
const CLOSE_STAY = 500, CLOSE_MOST = 1000, CLOSE_NEAR = 40;
let closeAt = null;    // { x, y, at, until } of the last press on a close button
let closeTimer = null; // no card is left: the window is hidden at the end of that time
function closeKeeps(p) { return !!closeAt && Date.now() < closeAt.until && Math.hypot(p.x - closeAt.x, p.y - closeAt.y) <= CLOSE_NEAR; }
function closeByButton(id) {
  const now = Date.now();
  try { closeAt = Object.assign({ at: now, until: now + CLOSE_STAY }, screen.getCursorScreenPoint()); } catch (_) { closeAt = null; }
  const c = priceStack.get(id), last = c ? priceStack.cards.length === 1 : id === NO_ITEM && !priceStack.cards.length;
  if (!last || !closeAt) { closePriceCard(id); return; }
  clearTimeout(priceTimer);
  endNoItem();
  if (c && c.state !== 'done') { c.cancelled = true; craftCheckEnded(c.key); }
  priceStack.clear();
  priceShow = false;
  priceZones = null;
  presses.clear();
  if (priceReady) priceWin.webContents.send('price', { cards: [] });
  closeTimer = setTimeout(hidePrice, CLOSE_STAY);
}
// A click on the page where no card is. true: it came at the place of the last press.
function closeAgain() {
  if (!closeAt || Date.now() >= closeAt.until) return false;
  closeAt.until = Math.min(Date.now() + CLOSE_STAY, closeAt.at + CLOSE_MOST);
  if (closeTimer) { clearTimeout(closeTimer); closeTimer = setTimeout(hidePrice, Math.max(0, closeAt.until - Date.now())); }
  return true;
}
const fromPriceWin = (e) => priceWin && !priceWin.isDestroyed() && e.sender === priceWin.webContents;
// The pointer is followed from here while the window is shown, 50 times a second. The page reports where each card
// and its two button rows are. The window takes clicks while the pointer is on a button row and passes them to the game elsewhere.
// Before 1.0.60 the page's own mouseenter events switched the window. Those depend on mouse moves that Electron
// forwards to a click-through window. Reported 2026-12-25: the buttons could not be clicked with the game in front.
const pricePointerLib = require('./src/pricePointer');
const cardLines = require('./src/priceShow');
let pricePointer = null;
// A pointer that lies still since a card came under it takes no clicks and holds nothing open. It counts from its first movement there.
const pricePoint = pricePointerLib.makePointer();
function showPriceWin() {
  if (!priceWin.isVisible()) {
    try { pricePoint.start(screen.getCursorScreenPoint()); } catch (_) { pricePoint.start(null); }
    priceWin.showInactive();
    wakePriceMouse();
  }
  priceWin.setAlwaysOnTop(true, 'screen-saver');
  trackPricePointer();
}
// The mouse goes to a child window of the price window. After a hide and a show Windows can leave that child hidden: the page is drawn and
// every click is dropped (github.com/electron/electron/issues/56379). A change of the size shows the child again while the page counts as
// visible. So each showing makes the window 1 px lower and gives it its size back. The page places its cards from the top, so nothing moves.
function wakePriceMouse() {
  try { const b = priceSide ? priceWinBounds(priceSide) : priceWin.getBounds(); priceWin.setBounds(Object.assign({}, b, { height: b.height - 1 })); priceWin.setBounds(b); } catch (_) { /* the window is closing */ }
}
// A press on a button reaches the program in two ways: the message of the page, and the line of the clipboard helper, which reads the mouse
// button while the window takes the clicks. It acts once. The helper's line acts when the page had no event of the press
// (src/main/pricePress.js). by, for the log: page, helper or hotkey. Reported 2026-12-28: clicks on Trade search did not reach the page while
// the window lay on top and took the clicks.
const pricePress = require('./src/main/pricePress'), presses = pricePress.makePresses({ has: (id) => (id === NO_ITEM ? !priceStack.cards.length : !!priceStack.get(id)) });
function pressButton(kind, id, by) {
  if (kind === 'close') { exitLog('price window: close button (' + by + ')'); closeByButton(id); }
  else if (kind === 'open') openTrade(id, by);
  else if (kind === 'craft') openCraft(id, by);
  else if (kind === 'one' || kind === 'two') askPressed(kind, by);
  else exitLog('price window: ' + (kind === 'copy' ? 'Copy' : 'Details') + ' clicked (' + by + ')'); // the page does these two
}
// The page's message: { id, at }, at: the time of the press. An answer goes back for a press on Trade search that acted before: its button
// reads "Opening".
function pagePress(e, kind, a) {
  if (!fromPriceWin(e)) return;
  const p = typeof a === 'object' ? a : { id: a }, id = Number(p.id);
  if (presses.page(kind, id, p.at)) { pressButton(kind, id, 'page'); return; }
  const last = tradeOpened && tradeOpened.id === id ? tradeOpened : { id, state: 'back' };
  if (kind === 'open' && last.state) { try { e.sender.send('price:opened', last); } catch (_) { /* the page is closing */ } }
}
// The page is told first: it drops its own event of this press, and it does Details and the copy button. The page had no event of the press:
// its child window can be hidden, so it is shown again for the next press, and the log gets the state of the page.
function helperPress(b) {
  const page = priceWin.webContents;
  try { page.send('price:press', { id: b.id, kind: b.kind, x: b.p.x, y: b.p.y, from: b.from, to: b.to }); } catch (_) { /* the page is closing */ }
  pressButton(b.kind, b.id, 'helper');
  wakePriceMouse();
  try { page.executeJavaScript('document.visibilityState').then((s) => exitLog('price window: the page had no event of this press. Page: ' + s), () => {}); } catch (_) { /* the page is closing */ }
}
// px: the place on the screen in physical pixels, with the time (clipWatch.js). The windows count in units of the monitor's scale. The page's
// event goes first, it has the exact place. A line that is older than 2 seconds is dropped: the program stood still in between.
const HEAD_LEAST = 15; // after a pause of the program both reports wait. The page's message gets this long
function onHelperPress(px) {
  if (!priceWin || priceWin.isDestroyed() || !priceWin.isVisible()) return;
  const to = Date.now(), at = Math.min(to, px.at), late = to - at;
  if (late > 2000) return;
  let p;
  try { const d = screen.screenToDipPoint({ x: px.x, y: px.y }), b = priceWin.getBounds(); p = { x: d.x - b.x, y: d.y - b.y }; } catch (_) { return; }
  setTimeout(() => {
    if (!priceWin || priceWin.isDestroyed()) return;
    const r = presses.helper(p, { from: at - px.gap, at, to });
    if (!r) missedPress('helper', p); else if (r.kind) helperPress(r); else if (r.gone) exitLog('price window: a press on a card that is gone (helper)');
  }, Math.max(HEAD_LEAST, pricePress.HEAD_MS - late));
}
onApp('price:zones', (e, z) => {
  if (!fromPriceWin(e)) return;
  const zones = pricePointerLib.cleanZones(z), late = zones && presses.report(zones, z.at); // late: a press that waited for this layout
  priceZones = zones || priceZones;
  // Finished cards the page had no room for leave the stack. Their results stay stored.
  for (const id of (z && Array.isArray(z.hidden) ? z.hidden.slice(0, 64) : [])) { const c = priceStack.get(Number(id)); if (c && c.state === 'done') priceStack.remove(c.id); }
  revealPrice();
  revealNoItem();
  if (late) helperPress(late);
});
function pricePointerCheck() {
  if (!priceWin || priceWin.isDestroyed() || !priceWin.isVisible()) { clearInterval(pricePointer); pricePointer = null; return; }
  let st, kept, on;
  try { const p = screen.getCursorScreenPoint(); st = pricePointerLib.pointerState(p, priceWin.getBounds(), priceZones); on = pricePoint.see(p, st.over); kept = closeKeeps(p); } catch (_) { return; }
  if (closeTimer && !kept) { hidePrice(); return; }
  const over = on || kept, hover = (on && st.hover) || kept, id = on ? st.id : 0;
  // The pointer came on the bottom row of a card, where the trade search button is: one log line.
  const tradeRow = on && st.row === 1 ? id : 0;
  if (tradeRow !== priceTradeRow) { priceTradeRow = tradeRow; if (tradeRow) exitLog('price window: pointer on the trade search row'); }
  if (hover !== priceHover) {
    priceHover = hover;
    priceWin.setIgnoreMouseEvents(!hover);
    // Another always-on-top window can lie above this one and take the click. The window goes to the top of them.
    if (hover) priceWin.moveTop();
    if (hover && !priceHoverLogged) { priceHoverLogged = true; exitLog('price window: pointer on a button row, clicks go to the window'); }
  }
  // The page keeps the height and the place of this card: no button leaves the pointer when a result comes.
  if (id !== priceOverId) { priceOverId = id; try { priceWin.webContents.send('price:over', id); } catch (_) { /* the page is loading */ } }
  if (over === priceOver && !hover) return;
  const was = priceOver;
  priceOver = over;
  if (over || hover) clearTimeout(priceTimer);
  else if (was) { priceStay = Math.max(priceStay, Date.now() + (priceHeld ? 800 : popMs())); armPriceClose(); }
}
let priceHoverLogged = false; // one log line per program start
let priceTradeRow = 0;        // the card with the pointer on its trade search row. 0: none
let priceMissAt = 0;          // last log line for a click beside a button
function trackPricePointer() { if (!pricePointer) pricePointer = setInterval(pricePointerCheck, 20); }
onApp('price:close', (e, a) => pagePress(e, 'close', a));
onApp('price:open', (e, a) => pagePress(e, 'open', a));
onApp('price:craft', (e, a) => pagePress(e, 'craft', a));
onApp('price:did', (e, a) => { if (/^(?:copy|more|one|two)$/.test(a.kind)) pagePress(e, a.kind, a); });
const isSearch = (url) => /^https:\/\/www\.pathofexile\.com\/trade2\/search\//.test(String(url || ''));
// The link of a trade search button: the listings with the item's own modifiers (src/exactSearch.js). With no such listing, no search left or no
// answer in EXACT_WAIT it is the link of the check. text: the item text of the check. The price window has the keyboard in this time (takeFocus).
// Three searches with a second between them take 2 to 4 seconds. No further search starts after the wait.
const exactSearch = require('./src/exactSearch');
const EXACT_WAIT = 4000;
function exactUrl(text, url) {
  let p = null, timer = null, over = false;
  try { p = priceCheck.plan(String(text || '')); } catch (_) { /* the link of the check stays */ }
  if (!p || !exactSearch.steps(p).length) return Promise.resolve(url);
  const site = priceMarket().user, end = new Promise((res) => { timer = setTimeout(() => { over = true; res(null); }, EXACT_WAIT); });
  return Promise.race([exactSearch.find(p, (body) => (over ? null : site(body, { maxWait: 2500 }))), end]).catch((e) => { exitLog('trade search: ' + ((e && e.message) || e)); return null; }).then((r) => {
    clearTimeout(timer);
    exitLog('trade search: ' + (r ? r.total + ' listings with ' + r.have + ' of ' + r.of + ' modifiers' : 'no exact listing read, the link of the check opens'));
    return r && isSearch(r.url) ? r.url : url;
  });
}
let tradeOpened = null; // the last press on a trade search button: { id, state }. state: ok, fail, none, or '' until the browser has the link
function openTrade(id, by) {
  // The search for the link takes some seconds. A further press on the button in this time starts no second one.
  if (tradeOpened && tradeOpened.id === id && !tradeOpened.state) { exitLog('price window: Open trade search clicked (' + by + '), the link of the press before is on its way'); return true; }
  const c = priceStack.get(id), ok = !!c && isSearch(c.url), mine = tradeOpened = { id, state: '' };
  exitLog('price window: Open trade search clicked (' + by + ')' + (ok ? '' : ', no search link for this item'));
  const tell = (state) => { mine.state = state; try { priceWin.webContents.send('price:opened', { id, state }); } catch (_) { /* the window is closed */ } };
  if (ok) { takeFocus(); exactUrl(c.key, c.url).then((url) => openLink(url, tell)); } else tell('none');
  return ok;
}
// A browser started by a program that is not in front opens behind the game. The price window takes the focus for the hand-over and gives it
// up 1.5 seconds after it. The press on the button or the key allows this for a moment, so it takes the focus at the press and keeps it while
// the search for the link runs. The game gets no key in this time. The first key pressed then is meant for the game: the game window gets the
// focus back at once, and the browser opens without it. That key itself is lost.
let focusHeld = false;  // the price window took the focus and has not given it up
let focusGiven = false; // the game got it back before the link was there
let focusTimer = null;
const FOCUS_REST = 1000;
const priceFocused = () => !!priceWin && !priceWin.isDestroyed() && priceWin.isVisible() && priceWin.isFocused();
function takeFocus() {
  focusGiven = false;
  clearTimeout(focusTimer);
  if (!priceWin || priceWin.isDestroyed() || !priceWin.isVisible()) return;
  focusHeld = true;
  if (priceWin.isFocused()) return;
  priceWin.setFocusable(true);
  priceWin.focus();
}
function dropFocus() {
  focusHeld = false;
  if (priceWin && !priceWin.isDestroyed()) priceWin.setFocusable(false);
}
// Without the focus Windows would give it to the next window on top, which can be another overlay. The clipboard helper names the game window to
// Windows. setFocusable(false) passes the focus on too, when the last key or click went to this program. So it comes FOCUS_REST later: the game has
// had a key or a click by then.
function focusBack() {
  if (!focusHeld) return;
  if (priceFocused() && clipWatch.say('back')) { focusHeld = false; clearTimeout(focusTimer); focusTimer = setTimeout(dropFocus, FOCUS_REST); } else dropFocus();
}
// A key while the price window has the focus. The page takes no keys. Shift, Ctrl and Alt can be held since the press on the button, and a key
// that is held repeats: they do not count.
function priceKey(e, k) {
  e.preventDefault();
  if (!focusHeld || !k || k.type !== 'keyDown' || k.isAutoRepeat || /^(?:Shift|Control|Alt|AltGraph|Meta)$/.test(k.key)) return;
  focusGiven = true;
  exitLog('price window: a key was pressed while it had the focus, the game gets the focus back');
  focusBack();
}
function openLink(url, tell) {
  if (!focusGiven) { takeFocus(); focusTimer = setTimeout(focusBack, 1500); }
  shell.openExternal(url).then(() => tell('ok'))
    .catch((err) => { exitLog('price window: the browser did not open: ' + ((err && err.message) || err)); tell('fail'); focusBack(); });
}
// The hotkey: the search of the newest card, with no card the one of the last check. A small card names the item, and it is the window that
// hands the focus to the browser.
function openLastSearch() {
  const card = priceStack.cards.filter((c) => !c.notice && !c.craft).pop();
  if (card) { if (!openTrade(card.id, 'hotkey')) showNoItem('No trade search', card.state === 'done' ? 'This item has no trade search.' : 'The trade search of this item is not ready.', REASON_MS); return; }
  const ok = isSearch(priceLastUrl), name = (priceLast && priceLast.name) || 'Trade search';
  exitLog('trade search of the last check opened (hotkey)' + (ok ? '' : ', no search link'));
  showNoItem(ok ? name : 'No trade search', ok ? 'The trade search opens in the browser.' : priceLast ? 'The last check has no trade search.' : 'No item was checked yet.', REASON_MS);
  if (ok) setTimeout(takeFocus, NOTICE_WAIT);
  if (ok) exactUrl((checks.list()[0] || {}).text, priceLastUrl).then((url) => setTimeout(() => openLink(url, (state) => { if (state === 'fail') showNoItem(name, 'The browser did not open.', REASON_MS); }), NOTICE_WAIT));
}
const NOTICE_WAIT = 250; // the small card is on screen by then
// The Craft button of a card with a craft base block: the item goes to the Craft window. The start of a craft
// target opens the Targets tab at that target. Any other base opens the Item tab. The card stays, so a running
// search ends and its price reaches the Craft window.
function openCraft(id, by) {
  const c = priceStack.get(id);
  if (!c || !c.base || c.craft) return;
  exitLog('price window: Craft clicked (' + by + '), ' + c.base.level);
  craftTake(c.key, { measured: c.measured, measuredAt: c.measuredAt, target: c.base.level === 'start' ? c.base.targets[0] : '' });
}
// An item text for the Craft page, with its measured price. The page opens on the tab that fits.
function craftTake(text, o) {
  let tab = '';
  try { tab = craftApp().take(text, o); if (tab) openCraftTab(tab); }
  catch (err) { exitLog('the Craft page did not take the item: ' + ((err && err.message) || err)); }
  if (!tab) send(0, 'toast', { text: 'Not sent. Craft covers gear of Normal, Magic and Rare rarity.' });
}
// A press on a button row beside the buttons, and at the place of a close button whose card is gone.
// p: its place in the window. The log names the nearest press area of a button and the way to it, in pixels of the window.
function missedPress(by, p) {
  if (closeAgain() || Date.now() - priceMissAt < 1000) return;
  priceMissAt = Date.now();
  exitLog('price window: click on a button row beside the buttons (' + by + ')' + missedPlace(p));
}
const BUTTON_NAME = { open: 'Trade search', craft: 'Craft', copy: 'Copy', more: 'Details', close: 'Close' };
function missedPlace(p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return '';
  let best = null;
  for (const c of (priceZones && priceZones.cards) || []) for (const b of c.buttons) {
    const x = p.x < b.x ? b.x - p.x : Math.min(0, b.x + b.w - 1 - p.x), y = p.y < b.y ? b.y - p.y : Math.min(0, b.y + b.h - 1 - p.y), far = Math.hypot(x, y);
    if (!best || far < best.far) best = { kind: b.kind, x, y, far };
  }
  const say = (n, plus, minus) => (n ? Math.abs(Math.round(n)) + ' px ' + (n > 0 ? plus : minus) : '');
  return '. Place ' + Math.round(p.x) + ',' + Math.round(p.y) + (best ? ', ' + BUTTON_NAME[best.kind] + ' is ' + ([say(best.x, 'right', 'left'), say(best.y, 'down', 'up')].filter(Boolean).join(' and ') || '0 px away') : ', no button on screen');
}
onApp('price:miss', (e, a) => { if (fromPriceWin(e) && presses.page('', 0, a.at)) missedPress('page', { x: a.x, y: a.y }); });

// Measured searches are kept in memory. A search for one modifier at its tier is kept a day and saved to
// capture/price-evidence.json, so the same question is not asked twice. Expired searches leave the memory once a minute.
const priceMem = new Map(); // question -> { v, until, keep }
let priceSwept = 0;
let priceSaveTimer = null;
function loadPriceEvidence() {
  try {
    const j = safeFile.readJson(path.join(captureDir(), 'price-evidence.json'));
    const now = Date.now();
    for (const [k, e] of Object.entries(j.entries || {})) if (e && e.until > now && e.v) priceMem.set(k, { v: e.v, until: e.until, keep: true });
  } catch (_) { /* no file yet */ }
}
function savePriceEvidence() {
  const entries = {};
  const now = Date.now();
  for (const [k, e] of priceMem) if (e.keep && e.until > now) entries[k] = { v: e.v, until: e.until };
  try {
    fs.mkdirSync(captureDir(), { recursive: true });
    safeFile.writeText(path.join(captureDir(), 'price-evidence.json'), JSON.stringify({ note: 'Trade searches for single modifiers, measured by the overlay. Each entry expires after a day.', entries }), { sync: false });
  } catch (e) { exitLog('price evidence not saved: ' + ((e && e.message) || e)); }
}
const priceCache = {
  get(key) {
    const e = priceMem.get(key);
    if (!e) return null;
    if (e.until < Date.now()) { priceMem.delete(key); return null; }
    return e.v;
  },
  set(key, v, ttl) {
    const keep = ttl >= 3600e3;
    priceMem.set(key, { v, until: Date.now() + ttl, keep });
    const now = Date.now();
    if (Math.abs(now - priceSwept) > 60000) { priceSwept = now; for (const [k, e] of priceMem) if (e.until < now) priceMem.delete(k); }
    if (keep) { clearTimeout(priceSaveTimer); priceSaveTimer = setTimeout(savePriceEvidence, 5000); }
  }
};
// One limiter for every search: it keeps the overlay inside a share of the trade site's request limits. A price check of the user may use more
// of the 5-minute window (priceMarket().user) than the searches in the background. The 12-hour run may use less of the 6 hours than the rest.
// Its request counts and the end time of a refusal are saved to capture/trade-limits.json a fifth of a second after a
// change and when the program exits, and read back at the start. A file that is there and cannot be read can hold the end of a refusal: it
// is tried again for a minute, and no search leaves and nothing is saved until then.
let limitSaveTimer = null;
let limitsRead = true;
const LIMITS_AGAIN = 3000, LIMITS_WAIT = 60000;
const limitsPath = () => path.join(captureDir(), 'trade-limits.json');
const limitSaver = safeFile.makeSaver({ file: limitsPath(), name: 'trade limits file', text: () => JSON.stringify(priceLimiter.snapshot()), log: exitLog, changed: () => faultsChanged(),
  opt: { backup: false, get sync() { return priceLimiter.shut() > 0; } } }); // the counts are saved several times in a check. The end of a refusal is on the disk before the next step
function saveLimits() {
  clearTimeout(limitSaveTimer);
  limitSaveTimer = null;
  if (limitsRead) limitSaver.save();
}
const priceLimiter = priceCheck.makeLimiter(0.7, 1000, () => { if (!limitSaveTimer) limitSaveTimer = setTimeout(saveLimits, 200); shutLine(); budgetSoon(); });
// A refusal of the trade site that lasts over 2 minutes has a line on the Home page. The line is drawn again when the refusal starts and ends.
const SHUT_LINE = 120e3;
let shutEnd = 0, shutTimer = null;
function shutLine() {
  const left = limitsRead ? priceLimiter.shut() : 0, end = left > SHUT_LINE ? Date.now() + left : 0;
  if (!end || Math.abs(end - shutEnd) < 1000) return;
  shutEnd = end;
  clearTimeout(shutTimer);
  shutTimer = setTimeout(() => { shutEnd = 0; faultsChanged(); }, left + 500);
  shutTimer.unref();
  faultsChanged();
}
const shutText = () => (shutEnd > Date.now() ? 'The trade site refuses searches from this address until ' + new Date(shutEnd).toTimeString().slice(0, 5) + '. A price check shows the estimate until then.' : '');
function loadLimits(since) {
  let j = null;
  try { j = safeFile.readJson(limitsPath(), (m) => exitLog('trade limits: ' + m), { valid: (x) => !!x.kinds, wait: since ? 0 : 1000 }); }
  catch (e) {
    const gone = !!e && e.code === 'ENOENT', first = since || Date.now(), why = (e && e.message) || e; // gone: no file yet
    limitsRead = gone || Date.now() - first >= LIMITS_WAIT;
    if (!gone && (!since || limitsRead)) exitLog('trade limits not read' + (limitsRead ? ' for a minute, searches start: ' : ', tried again for a minute, no search meanwhile: ') + why);
    if (limitsRead) return;
    priceLimiter.block('search', LIMITS_AGAIN / 1000 + 1);
    setTimeout(() => loadLimits(first), LIMITS_AGAIN);
    return;
  }
  limitsRead = true;
  if (!priceLimiter.restore(j)) return;
  const wait = Math.ceil(priceLimiter.waitMs('search') / 1000);
  if (wait > 0) exitLog('trade limits restored: next search in ' + wait + ' seconds');
  shutLine();
}
process.on('exit', () => { if (limitSaveTimer) saveLimits(); });
let priceNetAt = 0; // time of the last trade request of a check
let priceMarketFn = null;
let priceMarketLeague = '';
// The sell-through log (src/sellThrough.js) reads the listings of a check again later. Off until the user turns it on.
let sellLogObj = null, sellTimer = null;
const sellOn = () => EDITION.salesLog && !!(state.ui && state.ui.sellLog === true);
function sellLog() {
  if (!sellLogObj) sellLogObj = sellThrough.makeSellLog({
    file: path.join(captureDir(), 'sell-log.json'), own: ownListings, fetch: (u, o) => net.fetch(u, o), limiter: priceLimiter, share: 0.7,
    on: () => sellOn() && priceOn(), busy: () => priceBusy || !!priceStack.next() || Date.now() - priceNetAt < 15000,
    league: () => uiState().league, rates: () => priceRates(), log: (t) => exitLog(t), changed: () => faultsChanged()
  });
  return sellLogObj;
}
function startSellLog() {
  if (sellTimer || !sellOn()) return;
  sellTimer = setInterval(() => sellLog().tick()
    .catch((e) => exitLog('sell-through log failed ' + ((e && e.message) || e))), 60000);
}
function setSellOn(on) {
  state.ui = Object.assign({}, state.ui, { sellLog: !!on });
  saveState();
  if (on) startSellLog(); else { clearInterval(sellTimer); sellTimer = null; }
}
const sellView = () => {
  if (!EDITION.salesLog) return { on: false, about: '', text: '' };
  const s = sellLog().status(); return { on: sellOn(), about: sellThrough.ABOUT, text: sellOn() ? sellThrough.statusText(s) : '' }; }; // for the Prices and the Settings page
function priceMarket() {
  const league = uiState().league;
  if (!priceMarketFn || priceMarketLeague !== league) {
    priceMarketLeague = league;
    priceMarketFn = priceCheck.makeMarket({ fetch: (u, o) => { priceNetAt = Date.now(); return net.fetch(u, o); }, league, cache: priceCache, limiter: priceLimiter, onRead: (a) => { listingIndex.add(a); } }); // listing index 9
  }
  return priceMarketFn;
}
// Estimates need no request. Rare items: every measured check is stored (capture/price-checks.json; the app's
// data folder holds a starting set) and a new item is compared with them. Uniques: the poe.ninja price list
// (capture/unique-prices.json), read again when it is 12 hours old.
let priceChecks = null;
function loadChecks() {
  if (priceChecks) return priceChecks;
  const by = new Map(); // name -> check. The own checks replace those of the program
  for (const f of [path.join(__dirname, 'data', 'price-checks-seed.json'), path.join(captureDir(), 'price-checks.json')]) {
    try { for (const c of safeFile.readJson(f, (m) => exitLog('price checks: ' + m), f.startsWith(__dirname) ? null : { keep: 'list of price checks' }).checks || []) if (c && c.name && c.ex > 0) by.set(c.name, c); } catch (_) {}
  }
  priceChecks = [...by.values()];
  return priceChecks;
}
function addCheck(p, v, name) {
  const list = loadChecks();
  const rec = Object.assign(firstEstimate.record(p, v, { rates: priceRates() }), priceCheck.features(p), { name, item: (p.item && p.item.name) || '', unique: !!p.unique, rolls: p.unique ? (p.picks || []).length : 0, ex: Math.round(v.est * 10) / 10, bound: v.basis !== 'full', m: priceCheck.METHOD, at: new Date().toISOString().slice(0, 10) });
  const i = list.findIndex((c) => c.name === name);
  if (i >= 0) list[i] = rec; else list.push(rec);
  if (list.length > 3000) list.splice(0, list.length - 3000);
  checkSaver.save();
}
const checkSaver = safeFile.makeSaver({
  file: path.join(captureDir(), 'price-checks.json'), name: 'list of price checks', log: exitLog, changed: () => faultsChanged(), opt: { sync: false }, // scripts/seed-price-checks.js makes it from prices.log
  text: () => JSON.stringify({ note: 'Measured price checks, written by the overlay. ex: measured price in Exalted Orbs. w, top, dps, ids: the item features the estimate compares.', checks: priceChecks })
});
let uniqueTable = null;
let uniqueBusy = false;
function loadUniques() {
  if (uniqueTable) return uniqueTable;
  try { uniqueTable = safeFile.readJson(path.join(captureDir(), 'unique-prices.json')); } catch (_) { uniqueTable = { asOf: '', items: {} }; }
  if (!uniqueTable || !uniqueTable.items) uniqueTable = { asOf: '', items: {} };
  return uniqueTable;
}
const tableError = { stacks: '', uniques: '' }; // why the last refresh failed
const tablePart = { stacks: false, uniques: false }; // the last refresh is in use and lacks a list
async function refreshUniques(force) {
  const t = loadUniques();
  const league = uiState().league;
  if (uniqueBusy || (force !== true && t.asOf && t.league === league && Date.now() - Date.parse(t.asOf) < 12 * 3600e3)) return;
  uniqueBusy = true;
  try {
    const fresh = await uniquePrices.fetchAll(webFetch, league);
    const kept = fresh.count ? uniquePrices.keepLists(t, fresh) : [];
    if (fresh.count) {
      uniqueTable = fresh;
      fs.mkdirSync(captureDir(), { recursive: true });
      safeFile.writeText(path.join(captureDir(), 'unique-prices.json'), JSON.stringify(fresh), { sync: false });
      exitLog('unique prices: ' + fresh.count + ' rows from poe.ninja');
      mapsFilterSoon(false);
    }
    tableError.uniques = fresh.count ? uniquePrices.gapText(fresh, kept) : 'the list came back empty.';
    tablePart.uniques = fresh.count > 0 && !!tableError.uniques;
  } catch (e) { tableError.uniques = String((e && e.message) || e); exitLog('unique prices failed ' + tableError.uniques); }
  uniqueBusy = false;
  appPush.dirty('prices', 'faults');
}
// Stack prices (currency, runes, essences, tablets): the newer of the table in the app's data folder and
// capture/currency-prices.json. The capture file is read again from poe.ninja when it is 12 hours old, and the rates of the
// orbs in it once an hour. The app's data folder is not written: a change there restarts the program.
let stackTable = null;
let stackBusy = false;
const stackPath = () => path.join(captureDir(), 'currency-prices.json');
function loadStackTable() {
  if (stackTable) return stackTable;
  let best = null;
  for (const file of [path.join(__dirname, 'data', 'runeshape-prices.json'), stackPath()]) {
    try {
      const t = safeFile.readJson(file);
      if (t && t.items && Object.keys(t.items).length >= 100 && (!best || String(t.at || t.asOf || '') >= String(best.at || best.asOf || ''))) best = Object.assign(t, { file });
    } catch (_) { /* the other file is used */ }
  }
  stackTable = best || { asOf: '', items: {}, file: '' };
  return stackTable;
}
// The price of a Lineage support at the currency exchange: { text: '2.5 Ex' or '47.7 Div', day }, or null without one in the table.
function gemPriceOf(name) {
  const t = loadStackTable(), x = (t.items || {})[name], divine = ((t.items || {})['Divine Orb'] || {}).value, n = (v) => String(v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  if (!x || x.category !== 'LineageSupportGems' || !(x.value > 0)) return null;
  return { text: divine > 0 && x.value >= divine ? n(x.value / divine) + ' Div' : x.value < 0.1 ? 'under 0.1 Ex' : n(x.value) + ' Ex', day: String(t.at || t.asOf || '').slice(0, 10) };
}
async function refreshStacks(force) {
  const t = loadStackTable();
  const league = uiState().league;
  if (stackBusy) return;
  if (force !== true && t.at && t.league === league && Date.now() - Date.parse(t.at) < 12 * 3600e3) return currencyPrices.ratesDue(t, Date.now()) ? refreshRates(t) : undefined;
  stackBusy = true;
  try {
    const fresh = await currencyPrices.fetchAll(webFetch, league), kept = currencyPrices.keepLists(t, fresh);
    stackTable = Object.assign({ file: stackPath() }, fresh); // in use also when the file cannot be written
    runeTable = null;
    try { fs.mkdirSync(captureDir(), { recursive: true }); safeFile.writeText(stackPath(), JSON.stringify(fresh), { sync: false }); }
    catch (e) { exitLog('stack prices not saved: ' + ((e && e.message) || e)); }
    if (craftCtl) craftCtl.pricesChanged();
    mapsFilterSoon(false);
    exitLog('stack prices: ' + fresh.count + ' rows from poe.ninja, Divine Orb ' + fresh.items['Divine Orb'].value + ' Ex');
    tableError.stacks = currencyPrices.gapText(fresh, kept);
    tablePart.stacks = !!tableError.stacks;
    pushAll();
  } catch (e) { tableError.stacks = String((e && e.message) || e); exitLog('stack prices failed ' + tableError.stacks); }
  stackBusy = false;
  appPush.dirty('prices', 'faults');
}
// The rates alone (fetchRates in src/currencyPrices.js). After a failed read the table stays as it is, and the next hour tries again.
async function refreshRates(t) {
  stackBusy = true;
  try {
    const fresh = Object.assign(await currencyPrices.fetchRates(webFetch, t), { file: stackPath() }), v = (name) => fresh.items[name].value;
    stackTable = fresh;
    runeTable = null;
    try { safeFile.writeText(stackPath(), JSON.stringify(Object.assign({}, fresh, { file: undefined })), { sync: false }); }
    catch (e) { exitLog('rates not saved: ' + ((e && e.message) || e)); }
    if (craftCtl) craftCtl.pricesChanged();
    exitLog('rates from poe.ninja: Divine Orb ' + v('Divine Orb') + ' Ex, Chaos Orb ' + v('Chaos Orb') + ' Ex');
    pushAll();
  } catch (e) { exitLog('rates not read: ' + ((e && e.message) || e)); }
  stackBusy = false;
  appPush.dirty('prices');
}
// The price tables for the Prices page and the fault line.
function tablesView() {
  const s = loadStackTable(), u = loadUniques();
  const row = (key, name, at, count, busy) => ({ key, name, at: String(at || ''), count, busy, error: tableError[key], part: tablePart[key] });
  return [row('stacks', 'Currency', s.at || s.asOf, Object.keys(s.items || {}).length, stackBusy), row('uniques', 'Uniques', u.asOf, Object.keys(u.items || {}).length, uniqueBusy)];
}
// The measured checks the estimates are made from. at: the local day of the newest one.
function knownView() {
  const list = loadChecks(), last = list.reduce((a, c) => (!a || firstEstimate.timeOf(c) > firstEstimate.timeOf(a) ? c : a), null);
  return { count: list.length, at: last ? firstEstimate.when(last) : '' };
}
function priceStore() {
  const u = loadUniques();
  return { checks: loadChecks(), uniques: u.items, uniquesAsOf: String(u.asOf || '').slice(0, 10) };
}
function priceEstInfo() {
  const u = loadUniques();
  return { checks: loadChecks().length, uniques: Object.keys(u.items).length, uniquesAsOf: String(u.asOf || '').slice(0, 10) };
}
// The figure that the price table gives for an item of src/otherPrice.js or for a unique flask or relic, or null.
function tableFigure(p) {
  try { return priceCheck.firstFigure(p, priceStore(), priceRates(), { table: loadStackTable() }); } catch (e) { exitLog('estimate failed ' + ((e && e.message) || e)); return null; }
}
// Stackable items (currency, runes, essences and the like): the price table in the app's data folder.
const stackFigure = (text) => priceCheck.stackFigure(text, loadStackTable(), priceRates());

function pricePayload(p, v, done, est, ss) {
  const it = p.item || {};
  const picks = (p.picks || []).map((k) => ({ label: k.label, min: !k.flag ? k.min + ' or more' : p.tablet ? 'on the tablet' : 'on the item' }));
  if (p.dps) picks.unshift({ label: 'DPS ' + it.dps + (it.dpsQ && it.dpsQ !== it.dps ? ' (' + it.dpsQ + ' at 20% quality)' : '') + (p.dps.pdps ? ', physical ' + it.pdps : '') + (p.dps.edps ? ', elemental ' + it.edps : ''), min: p.dps.dps + ' or more' });
  if (p.defs) picks.unshift({ label: 'Defence total', min: priceCheck.defenceText(p.defs) });
  if (p.tablet) { // a tablet: its type, and its rarity when no modifier is searched
    if (p.ok && !p.unique) {
      if (p.tablet.uses) picks.unshift({ label: 'Uses remaining', min: p.tablet.uses + ' or more' });
      picks.unshift({ label: 'Tablet type', min: (p.baseOnly ? p.tablet.rarity[0].toUpperCase() + p.tablet.rarity.slice(1) + ' ' : '') + p.tablet.type });
    }
  } else if (p.other) picks.unshift(...(p.ok ? p.other.shown.concat(p.picks.length ? { label: 'Base type', min: p.baseType } : []) : [])); // src/otherPrice.js
  else if (p.baseOnly) picks.unshift({ label: 'Base type ' + p.baseType + (p.rarityOpt === 'magic' ? ', Magic' : ', Normal'), min: 'item level ' + p.ilvlMin + ' or more' });
  else {
    if (p.ilvlMin) picks.unshift({ label: 'Item level', min: p.ilvlMin + ' or more' });
    if (p.baseType && p.picks.length) picks.unshift({ label: 'Base type', min: p.baseType });
    if (p.rarityOpt === 'magic') picks.unshift({ label: 'Rarity', min: 'Magic' });
  }
  // Exceptional traits that are search filters.
  if (p.exc && p.exc.quality) picks.unshift({ label: 'Quality', min: p.exc.quality + '% or more' });
  if (p.exc && p.exc.sockets) picks.unshift({ label: 'Rune sockets', min: p.exc.sockets + ' or more' });
  for (const k of p.extra || []) picks.push({ label: k.label, min: 'not searched', off: true });
  let lines = (v.lines || []).slice();
  // A range has no price for a sale in a day. The first line says why.
  const why = v.sell && v.sell.kind === 'range' && !(v.day > 0) ? v.sell.reasons[1] : '';
  if (why && !lines.includes(why)) lines.unshift(why);
  // StashSage (src/priceBlend.js). With a measured price the model figure is one labelled line and has no weight.
  // Without one (the search is running, or nothing was measured) a model figure of 10 Divine or more is the
  // estimate, and the overlay's own estimate moves to a line. A lower model figure is one labelled line.
  let head = v.head, kind = v.kind;
  const rates = priceRates();
  const model = ss && ss.ok ? priceBlend.modelEx(ss, rates) : null;
  if (model != null) {
    let w = null;
    try {
      if (v.est != null) { if (done) w = priceBlend.beside(v, ss, rates); }
      else if (v.kind === 'est' || v.kind === 'wait' || v.kind === 'unknown') w = priceBlend.asEstimate(p, ss, rates);
    } catch (e) { exitLog('price weight failed ' + ((e && e.message) || e)); }
    if (w && w.head && v.est == null && est) lines = lines.map((l) => (l === est.line ? 'First estimate: ' + est.text + '. ' + l : l));
    if (w) { lines.push(...w.lines); if (w.head) { head = w.head; kind = w.kind; } }
    else { const l = priceBlend.sideLine(ss, rates); if (l) lines.push(l); }
  }
  if (done && v.est != null) {
    if (model != null && priceBlend.flagged(ss, rates)) lines.push('Estimate was about ' + priceCheck.money(model, rates) + ' (StashSage).' + (est ? ' The first estimate was ' + est.text + '.' : ''));
    else if (est) lines.push('Estimate was ' + est.text + '.');
  }
  if (it.note) {
    const noted = done && v.est > 0 && v.low == null ? priceCheck.notePrice(it.note, rates) : null; // a range has no one figure to compare
    const ratio = noted > 0 ? v.est / noted : 0;
    lines.push('Price note on the item: ' + it.note + (ratio ? '. The figure is ' + (ratio >= 1.05 ? (Math.round(ratio * 10) / 10) + ' times the note.' : ratio > 0.95 ? 'the same as the note.' : (ratio < 0.01 ? 'under 1' : Math.round(ratio * 100)) + '% of the note.') : ''));
  }
  if (done && v.est != null && rates.divine) lines.push(priceCheck.ratesLine(v, rates));
  if (it.corrupted && !p.unique && !(p.other && (!p.ok || p.other.filtered))) lines.push('The item is corrupted. Listings are not filtered by that.');
  const seen = { kind, head, lines: lines.slice(), est: v.est, day: v.day, low: v.low, high: v.high, amount: v.amount, todo: v.todo };
  if (done) { const a = adviceLine(seen, rates); if (a) lines.unshift(a); }
  const rest = (p.rest || []).map((r) => r.label);
  return {
    name: it.name && it.base && it.name !== it.base ? it.name + ', ' + it.base : it.name || it.base || 'Item',
    sub: [it.itemClass, it.rarity, it.ilvl ? 'item level ' + it.ilvl : ''].filter(Boolean).join(', '),
    kind, head, lines, picks,
    rest: rest.length ? 'Left out: ' + rest.join('; ') : '',
    url: !!v.url,
    note: done && v.amount ? v.amount.note : '', // "~b/o 28 divine", for a Copy button
    day: v.day, low: v.low, high: v.high, amount: done ? v.amount : null, at: v.at, act: done ? todoOf(seen, rates) : null, // for the head of the card (src/priceShow.js)
    eta: !done && v.eta != null ? v.eta : null, // milliseconds until the measured price is expected
    foot: !done ? 'Stays open while the search runs.' : priceHold ? 'Closes when Ctrl is released. Stays while the pointer is on it.' : 'Closes after ' + Math.round(popMs() / 1000) + ' seconds.'
  };
}
// The Craft window: the measured price of an item text, and the end of its check.
function craftMeasured(text, ex, at) { if (craftCtl && ex > 0) { try { craftCtl.onMeasured(text, ex, at); } catch (_) {} } }
function craftCheckEnded(text) { if (craftCtl) { try { craftCtl.onCheckEnded(text); } catch (_) {} } }
// One copied item. Each item has one card in the price window. Checks run one at a time, in the order they were
// asked for (src/priceStack.js):
//   the item is queued or running: the request is dropped.
//   its card is on screen with a result: the card stays.
//   its result is stored (30 minutes): the stored result is shown again, with no search.
function priceRequest(text) {
  let p;
  try { p = priceCheck.plan(text); } catch (e) { exitLog('price check failed ' + ((e && e.message) || e)); craftCheckEnded(text); return; }
  if (!p.item) return;
  let sp = null, ue = null;
  // Not gear: an item with a row in the price table gets that price and no search. Without a row: the trade search of src/otherPrice.js, the
  // figure that the table gives for it, or no card here (showNoCheck has the reason). An item that costs under the limit for listing when it
  // is made new gets no search.
  if (!p.unidentified && (p.other || !p.ok)) {
    sp = stackFigure(text);
    if (!sp) ue = tableFigure(p);
    if (p.ok && ue && !(ue.most && ue.ex < priceCheck.JUNK)) ue = null;
    if (!sp && !ue && !p.ok) return;
    if (sp || ue) p = Object.assign({}, p, { ok: false, picks: [], rest: [] });
  }
  priceHold = ctrlDown === true;
  priceHeld = priceHold;
  // Exiled Exchange 2 sends its own search and listing read for the same key press. A copy the helper made itself
  // has no such requests beside it. While that program does not run, no copy has.
  if (p.ok && otherTool !== false && Date.now() - selfCopyAt > 3000) {
    priceLimiter.ghost('search');
    priceLimiter.ghost('fetch');
  }
  const now = Date.now();
  const what = priceStack.decide(text, now);
  if (what.kind === 'ignore') return;
  dropNotice();
  if (what.kind === 'shown') { checkAgain(text, now); craftMeasured(text, what.card.measured, what.card.measuredAt); Object.assign(what.card, { seen: false, doneAt: 0 }); pushPrice(); return; } // its time on screen starts again
  if (what.kind === 'retry') priceStack.remove(what.card.id);
  if (!priceStack.cards.length) startStack();
  const base = craftBaseOf(text, p);
  if (p.ok && ownText(p)) ownListings.seen(text);
  const fixed = (v) => priceStack.add({ key: text, state: 'done', kept: true, url: '', base, fixed: pricePayload(p, v, true, null) });
  let card;
  if (sp) card = fixed(sp);
  else if (ue) card = fixed({ kind: ue.text ? 'est' : 'none', head: ue.text ? 'Estimated: ' + ue.text : 'No list price', lines: [ue.line, 'No search for this item type' + (ue.most && ue.ex < priceCheck.JUNK ? ' under ' + priceCheck.JUNK + ' Ex.' : '.')], url: '' });
  else if (!p.ok && p.tablet && priceCheck.tabletEstimate(p, loadStackTable(), priceRates())) { // unidentified tablet: the price of its type and rarity
    const te = priceCheck.tabletEstimate(p, loadStackTable(), priceRates());
    card = fixed({ kind: 'est', head: 'Estimated: ' + te.text, lines: [te.line, 'Unidentified: no search.'], url: '' });
  } else if (!p.ok) { // unidentified gear: no search, a short card says so
    card = fixed(priceCheck.unidentifiedCard(p, priceStore(), priceRates()));
  } else if (what.kind === 'stored') {
    const e = what.entry;
    const stored = 'Stored: result of ' + new Date(e.at).toTimeString().slice(0, 5) + ', ' + priceStackLib.agoText(now - e.at) + '. No new search.';
    craftMeasured(text, e.est, e.measuredAt);
    checkAgain(text, now);
    card = priceStack.add({ key: text, state: 'done', kept: true, url: e.url || '', base, measured: e.est, measuredAt: e.measuredAt, fixed: Object.assign({}, e.payload, { lines: [stored].concat(e.payload.lines || []) }) });
  } else {
    card = priceStack.add({ key: text, state: 'queued', p, est: null, ss: null, url: '', base });
    if (card) queuePriceCard(card); else { exitLog('price check: every card is queued or running, the request was dropped'); fullStack(p.item); craftCheckEnded(text); }
    return;
  }
  if (card) pushPrice();
}
// An item with a kept result was copied again: its check stands first in the lists again, with the time of now.
function checkAgain(text, now) {
  const all = checks.list(), old = all.find((c) => c.text === text);
  if (!old || old === all[0]) return;
  checks.add(Object.assign({}, old, { id: 0, at: now }));
  recentView();
  pushAll();
}
// Every card is queued or running: the copied item gets no check. The last card says so for 5 seconds, and the main window has a message,
// one in 3 seconds.
let fullAt = 0, fullTimer = null;
function fullStack(it) {
  const text = 'Not checked: ' + (it.name || it.base || 'Item') + '. ' + priceStack.cards.length + ' checks are pending.', last = priceStack.cards[priceStack.cards.length - 1];
  if (last) {
    for (const c of priceStack.cards) c.over = c === last ? text : '';
    clearTimeout(fullTimer);
    fullTimer = setTimeout(() => { last.over = ''; if (priceStack.get(last.id)) pushPrice(); }, 5000);
    pushPrice();
  }
  if (Date.now() - fullAt < 3000) return;
  fullAt = Date.now();
  send(0, 'toast', { text });
}
// The clock time at which a refusal of the trade site ends, on the next full minute.
const shutUntil = () => new Date(Date.now() + priceLimiter.shut() + 59999).toTimeString().slice(0, 5);
// A new check. Its estimate and its StashSage figure are asked for at once and drawn on its card. The trade-site
// search waits for its turn.
function queuePriceCard(card) {
  const p = card.p;
  // The first draw comes up to 300 ms from now. The close timers of what is on screen end here: one that ran out
  // before the first draw closed the window and dropped this check.
  endNoItem();
  clearTimeout(priceTimer);
  // A tablet's estimate is the poe.ninja price of its type and rarity.
  card.estNote = ''; // the reason when there is no figure
  try {
    const tablets = EDITION.craft && p.tablet ? priceCheck.tabletValues(require('./src/craftTargets').ALL, loadCraftValues()) : null; // measured tablets of the Craft page
    const e = priceCheck.firstFigure(p, priceStore(), priceRates(), { table: loadStackTable(), tablets });
    card.est = e && e.text ? e : null;
    if (e && !e.text) card.estNote = e.line;
  } catch (e) { exitLog('estimate failed ' + ((e && e.message) || e)); }
  // listing index 10: the dearest read search that finds this item. It is no figure of the card
  card.others = null;
  try { card.others = listingIndex.item(p); } catch (e) { exitLog('listing index: ' + ((e && e.message) || e)); }
  // Rare items only: the StashSage models are trained on rare items.
  const ssWanted = !!(stashOn() && ssEngine && p.item.rarity === 'Rare' && !p.unique && !p.tablet && !p.other);
  card.ssAsk = ssWanted ? ssEngine.predict(card.key).catch(() => null) : Promise.resolve(null);
  // The link of the full search is on the button while the card waits.
  card.firstUrl = '';
  if (p.unique || p.picks.length || p.dps || p.defs || p.baseOnly) { try { card.firstUrl = priceCheck.searchUrl(uiState().league, priceCheck.buildQuery(p, p.picks, 'securable')); } catch (_) {} }
  card.url = card.firstUrl;
  card.status = 'Measuring on the trade site.';
  card.etaAt = 0;
  // Until the measured price: the estimate, and where the check stands. The page counts down to etaAt.
  card.make = () => {
    const est = card.est;
    const queued = card.state === 'queued';
    const ahead = queued ? priceStack.ahead(card.id) : 0;
    let status = queued ? 'Queued: ' + (ahead > 0 ? ahead + (ahead === 1 ? ' check' : ' checks') + ' ahead of this one.' : 'next to run.') + (priceLimiter.shut() > 0 ? ' The trade site takes no search until ' + shutUntil() + '.' : '') : card.status;
    if (card.over) status = card.over + ' ' + status;
    return {
      kind: est ? 'est' : 'wait',
      head: est ? 'Estimated: ' + est.text : queued ? 'Queued' : 'Searching the trade site',
      lines: (/^Waiting: the trade site takes no search /.test(status) ? [status] : []).concat(est ? est.line : card.estNote, est && est.wait ? 'Wait for the search.' : '', listingIndex.itemText(card.others), status).filter((l, i, a) => l && a.indexOf(l) === i), // listing index 11
      eta: !queued && card.etaAt ? Math.max(0, card.etaAt - Date.now()) : null,
      url: card.firstUrl
    };
  };
  // A StashSage figure of 10 Divine or more is the estimate. The first draw waits up to 300 ms for the engine. A later answer redraws the card.
  card.ssAsk.then((a) => { if (a && a.ok) { card.ss = a; card.seen = false; if (card.drawn && priceStack.get(card.id)) pushPrice(); } });
  card.ready = Promise.race([card.ssAsk, new Promise((res) => setTimeout(res, 300))]).then(() => { card.drawn = true; if (priceStack.get(card.id)) pushPrice(); });
  pricePump();
}
// Starts the oldest queued check when none is running.
function pricePump() {
  if (priceBusy) return;
  const card = priceStack.next();
  if (!card) return;
  priceBusy = true;
  card.state = 'running';
  runPriceJob(card).catch((e) => {
    exitLog('price check failed ' + ((e && e.message) || e));
    if (card.state === 'done') return;
    card.state = 'done';
    card.make = () => ({ kind: 'unknown', head: 'No market price', lines: ['The price check failed.'], url: card.firstUrl || '' });
    if (priceStack.get(card.id)) pushPrice();
  }).finally(() => { priceBusy = false; pricePump(); });
}
// An own listing is known by its item text. Trial Coins, Wombgifts and gems of one kind have the same text, so their copies are no listing.
const ownText = (p) => !p.other || (p.ownLines || []).length > 0;
// The user's own asks of an item that is listed now, with the hours each stood unsold (src/main/ownListings.js).
function ownAsks(text) {
  const e = ownListings.of({ text, at: Date.now() });
  if (!e || e.state !== 'listed') return [];
  return e.was.concat({ ex: e.ask && e.ask.ex, at: e.askAt, seen: e.seen }).filter((a) => a.ex > 0 && a.at > 0 && a.seen > a.at).map((a) => ({ ex: a.ex, hours: (a.seen - a.at) / 3600e3, at: a.seen }));
}
const QUEUE_WAIT = 290000; // a check of the user waits this long for the trade site limit. The limit of 5 minutes is free again then
async function runPriceJob(card) {
  const p = card.p, est = card.est;
  const rates = priceRates();
  const alive = () => !card.cancelled; // false after its card or the stack was closed
  const draw = () => { if (alive() && priceStack.get(card.id)) pushPrice(); };
  const say = (line) => { if (line !== card.status) { card.status = line; draw(); } };
  const mine = priceMarket().user, site = Object.assign((body, q) => mine(body, q).then((r) => { card.sent = (card.sent || 0) + (r.sent || 0); return r; }), mine); // card.sent: the searches of this check
  await card.ready; // the first draw
  if (!alive()) return;
  draw(); // "Queued" becomes "Measuring"
  let v;
  try {
    v = await priceCheck.appraise(p, {
      market: site, rates, alive, queueWait: QUEUE_WAIT, delay: 500,
      room: () => priceLimiter.room('search', true),
      shift: goneRate.dayStep(p.unique ? 'unique' : p.tablet ? 'tablet' : p.group), gone: (second, ex) => goneRate.line(p.unique ? 'unique' : p.tablet ? 'tablet' : p.group, second, ex), // gone rate 7
      mine: ownAsks(card.key), listPrice: est && est.kind === 'unique' && !est.more ? est.ex : 0,
      onWait: (secs, why) => { if (alive()) say(secs > 0 ? 'Waiting: the trade site ' + (why === 'silent' ? 'did not answer.' : priceLimiter.shut() > 0 ? 'takes no search until ' + shutUntil() + '.' : 'limit is near.') : 'Measuring on the trade site.'); },
      onStep: (s) => { if (s.stage === 'wider' && alive()) say('Exact match: ' + s.exact.total + ' listings. Checking wider groups.'); },
      onEta: (ms) => {
        if (!(ms > 0) || !alive()) return;
        const at = Date.now() + ms;
        if (Math.abs(at - card.etaAt) > 1200) { card.etaAt = at; draw(); } // small shifts keep the running countdown
      }
    });
  } catch (e) {
    exitLog('price check failed ' + ((e && e.message) || e));
    v = { kind: 'unknown', head: 'No market price', lines: ['The price check failed.'], rows: [], url: '' };
  }
  if (v.cancelled || !alive()) return; // its card was closed
  v.at = Date.now();
  // No measured price (site limit, failed search, too few listings, nothing to search): the estimate is the result.
  if (est && v.est == null) v = Object.assign({}, v, { kind: 'est', head: 'Estimated: ' + est.text, lines: [est.line, 'Not measured on the trade site.'].concat(v.lines || []) });
  else if (card.estNote && v.est == null) v = Object.assign({}, v, { lines: [card.estNote].concat(v.lines || []) });
  try { // listing index 12: the figure of the check stays as it is
    for (const r of v.rows || []) if (r.ownId) listingIndex.mine(r.ownId);
    const other = listingIndex.itemText(card.others, v.est);
    if (other) v = Object.assign({}, v, { lines: (v.lines || []).concat([other]) });
    if (v.est > 0 && !v.partial && v.kind !== 'est' && !/^(few|bound)$/.test(v.basis)) listingIndex.noteItem(card.others, v.est); // a measured price
  } catch (e) { exitLog('listing index: ' + ((e && e.message) || e)); }
  let market = null; // the place of the item in the market, for the own listings and the sell-through log
  if (v.amount) try {
    const c = sellThrough.fromVerdict(p, v, { ownKey: sellThrough.ownKey(card.key) });
    if (c) {
      market = { second: c.a2, query: c.queryId, group: c.group };
      if (EDITION.salesLog) sellLog().add(c);
      const ch = EDITION.salesLog && v.day > 0 ? sellLog().chanceAt(c, v.amount.ex) : null;
      if (ch && (ch.ready || sellOn())) v.lines.push(sellThrough.chanceText(ch));
    }
  } catch (e) { exitLog('sell-through log failed ' + ((e && e.message) || e)); }
  card.state = 'done';
  card.kept = v.est != null && !v.again; // a measured result with every search is stored and shown again on a repeat request
  card.url = v.url || '';
  card.make = () => v;
  draw();
  if (card.kept) { card.measured = v.est; card.measuredAt = Date.now(); craftMeasured(card.key, v.est, card.measuredAt); }
  // The log, the estimate index and the result store are written beside the next check: the StashSage answer can
  // arrive after the measured price.
  priceTail++;
  card.ssAsk.then(() => {
    let payload;
    try { payload = pricePayload(p, v, true, est, card.ss); } catch (_) { return; }
    // A tablet and an item of src/otherPrice.js are not stored among the measured checks: those are the basis of gear estimates.
    if (v.est != null && v.basis && !v.partial && !p.tablet && !p.other) { try { addCheck(p, v, payload.name); } catch (_) {} }
    if (card.kept) priceStack.store.put(card.key, { payload, url: v.url || '', est: card.measured, measuredAt: card.measuredAt }, Date.now());
    const stored = checks.add({
      at: Date.now(), name: payload.name || 'Item', sub: payload.sub, cls: (p.item || {}).itemClass, kind: payload.kind, head: payload.head,
      est: v.est, low: v.low, high: v.high, lines: payload.lines, search: payload.picks.map((k) => k.label + ': ' + k.min), url: v.url, text: card.key,
      day: v.day, slow: v.slow, slowText: v.sell && v.sell.slowAmount ? v.sell.slowAmount.text : '', confidence: v.confidence, amount: v.amount, todo: v.todo, market, sent: card.sent
    });
    if (ownText(p)) ownListings.seen(card.key, Object.assign({}, stored, { site: (v.rows || []).map((r) => r.ownRow).find((r) => r && r.ex > 0 && r.hours > 0) }));
    recentView();
    pushAll();
    try {
      cap().price([payload.name + ' | ' + payload.sub, 'Verdict: ' + payload.head].concat(payload.lines, card.base ? [card.base.head + '.'].concat(card.base.lines) : [], payload.picks.map((k) => 'Search: ' + k.label + ' | ' + k.min), payload.rest ? [payload.rest] : [], v.url ? [v.url] : []).join('\n'));
    } catch (_) { /* the log is not written */ }
  }).finally(() => { priceTail--; });
}
// A text with no modifier lines that has a card: a Normal base with a search by its type and item level, an unidentified item, and an item of
// src/otherPrice.js with a search or a figure.
function bareCheck(t) {
  try { const p = priceCheck.plan(t); return !!p.unidentified || (p.other ? !!p.ok || !!tableFigure(p) : !!p.ok && !!p.baseOnly && /^Rarity: Normal/m.test(t)); } catch (_) { return false; }
}
// again: the same item text counts as a new copy (the watcher saw the clipboard change). given: text already read.
function priceClip(again, given) {
  if (!priceOn()) return;
  let t = given;
  if (t == null) { try { t = clipboard.readText() || ''; } catch (_) { return; } }
  if (!/^Item Class: /.test(t)) return;
  if (!again && t === pageCopy) return;
  const now = Date.now();
  if (t === priceSeen && (!again || now - priceSeenAt < 700)) return; // one copy can raise two change reports
  priceSeen = t;
  priceSeenAt = now;
  // A copy of the craft session's item gets the craft card. With the setting on, its trade search is left out.
  if (craftCtl) {
    let took = '';
    try { took = craftCtl.onCopy(t); } catch (e) { exitLog('craft copy failed ' + ((e && e.message) || e)); }
    if (took === 'session') return;
  }
  const key = t === lastCopy.text && now - lastCopy.at < 3000 ? lastCopy.key : '';
  // A worn item of a gear capture asks for no price, with both keys. The watcher can report the copy that ended the capture once more.
  if (captureTakes(t) || (t === captureCopy.text && now - captureCopy.at < (key === 'd' ? 700 : 3000))) { craftCheckEnded(t); return; }
  // The gear page is open and the item is worn: Ctrl+C saves it (wornItem). Ctrl+D and a copy with no known key ask for the price too.
  if (key === 'c' && gearPagePlace(engine.parseItem(t)).place) { craftCheckEnded(t); return; }
  if (/^\{ .*Modifier/m.test(t) || /^Rarity: Unique/m.test(t) || priceCheck.stackEntry(t, loadStackTable()) || bareCheck(t)) priceRequest(t);
  else {
    craftCheckEnded(t);
    if (now - selfCopyAt < 3000) exitLog('copy key: the copied item text has no modifier headers, no price check');
  }
  // No card of this item: no check was started. The reason is shown for a press of the copy key and for a copy made by hand with the game in front.
  if ((now - selfCopyAt < 3000 || gameFront === true) && !priceStack.byKey(t)) showNoCheck(t);
}
function startPricePoll() {
  if (pricePoll || !priceOn() || !EDITION.clipPoll) return;
  try { const t = clipboard.readText(); if (/^Item Class: /.test(t)) priceSeen = t; } catch (_) {} // an item already on the clipboard is not checked
  // A capture reads its copies here too: priceClip starts no check for a worn item, so nothing else would take it.
  pricePoll = setInterval(() => { const was = priceSeen; priceClip(false); if (capture && priceSeen !== was) readClipboardOnce(false, priceSeen); }, 500);
}
function stopPricePoll() { clearInterval(pricePoll); pricePoll = null; }
// The clipboard helper (src/main/clipWatch.js). It starts again after it ended. Until it answers again the clipboard
// is checked twice a second.
const clipWatch = require('./src/main/clipWatch').makeClipWatch({
  spawn, script: path.join(__dirname, 'scripts', 'clipwatch.ps1'),
  args: () => ['-ParentId', String(process.pid), '-CopyKey', priceOn() && copyKeyOn() ? '68' : '0'],
  label: () => (copyKeyOn() ? 'Copy key' : 'Clipboard watcher'),
  onLine: onClipLine, onPress: onHelperPress, onState: onClipState, log: (t) => exitLog(t)
});
function onClipLine(line) {
  const clip = /^clip(?: ([cd]))?$/.exec(line); // the key that was down at the copy, when the helper saw it
  if (clip || line.startsWith('sent')) notePlay();
  if (line === 'front 1' || line === 'front 0') { if (gameFront && line === 'front 0') frontEnd = Date.now(); gameFront = line === 'front 1'; }
  else if (line === 'other 1' || line === 'other 0') otherTool = line === 'other 1';
  else if (clip) { const sent = copySentAt; if (onClipChange(!!sent && Date.now() - sent < 1500, 0, clip[1])) copySentAt = 0; }
  else if (line === 'ctrl 1') onCtrlLine(true);
  else if (line === 'ctrl 0') onCtrlLine(false);
  else if (line.startsWith('sent')) { selfCopyAt = Date.now(); copySentAt = Date.now(); copySentFrom = pointerText(); copySentAtPoint = pointerAt(); const wait = Date.now() - exchangeAt < 60000 ? COPY_WAIT_EXCHANGE : COPY_WAIT; setTimeout(() => copyCheck(wait), wait); exitLog('copy key: Ctrl+C sent to the game' + (line === 'sent hot' ? ' (hotkey)' : line === 'sent poll' ? ' (key state)' : '')); }
  else if (line === 'miss ctrl') { exitLog('copy key: Ctrl+D seen, no copy sent. Ctrl was released before the copy'); showNoItem('No item read', 'Ctrl was released too early. Hold Ctrl and press D.', REASON_MS); }
  else if (line === 'miss front') { exitLog('copy key: Ctrl+D seen, no copy sent. The game window was not in front'); showNoItem('No item read', 'The game was not in front. Go back to the game and press Ctrl+D.', REASON_MS); }
  else if (line === 'back 0') exitLog('price window: Windows did not give the focus to the game');
  else if (line === 'press off') exitLog('price window: the clipboard helper does not read the mouse button, presses come from the page only');
  else if (line === 'skip repeat') exitLog('copy key: a press at the repeat time of a held key was left out');
  else if (line === 'hot take') { copyKeyTaken = false; exitLog('copy key: Exiled Exchange 2 runs and did not answer Ctrl+D. Ctrl+D registered as a hotkey until the game leaves the front'); }
  else if (line === 'hot 1') { if (copyKeyTaken) { copyKeyTaken = false; pushAll(); } if (!hotLogged) { hotLogged = true; exitLog('copy key: Ctrl+D registered as a hotkey while the game is in front'); } }
  else if (line === 'hot fail') { copyKeyTaken = true; exitLog('copy key: Ctrl+D is held by another program, key state is used'); pushAll(); }
}
function onClipState(s) {
  if (s.state === 'waiting') { // the helper ended: the Ctrl key is not followed until it runs again
    clearTimeout(ctrlUpTimer);
    onCtrl(false);
    ctrlDown = null;
    copySentAt = 0;
  }
  if (!s.up) gameFront = otherTool = null;
  if (s.down) startPricePoll(); else stopPricePoll();
  if (s.up) ensurePriceWin(); // the window is ready before the first copy
  if (!s.up) copyKeyTaken = false;
  if (keysLive) registerHotkeys(); // Ctrl+Shift+C is held only while the helper is not running
  if (s.state !== 'starting' || s.down) pushAll();
}
// With the price check off the helper runs during a gear capture: it reports the copies.
function startPriceWatch() {
  if (!priceOn() && !capture) return;
  if (process.platform !== 'win32') startPricePoll(); else clipWatch.start();
}
function stopPriceWatch() {
  stopPricePoll();
  clipWatch.stop();
  clearTimeout(ctrlUpTimer);
  ctrlDown = null;
  priceHold = false;
}
// The game put something on the clipboard. One read serves both checks:
// the price check (item text with tiers) and the build's item check (any item text).
let itemClipText = '';
let itemClipAt = 0;
let pageCopy = '';   // the text a page put on the clipboard (Copy text). It is no copy of the game: no check runs for it
let pageCopyAt = 0;
function copyText(t) { lastClip = t; pageCopy = t; pageCopyAt = Date.now(); clipboard.writeText(t); }
let keyCopy = { text: '', at: 0 }; // the last copy the helper made for Ctrl+D
let lastCopy = { text: '', at: 0, key: '' }; // the last copy of an item and its key: 'c', 'd', or '' when it is not known
// Another program can hold the clipboard at the moment of the copy: the read gives no text. After a press of the copy key it is read again.
const CLIP_AGAIN = [30, 80, 200];
// Returns true when an item text was read.
function onClipChange(byKey, again, key) {
  let t = '';
  try { t = clipboard.readText() || ''; } catch (_) { /* another program holds the clipboard */ }
  if (!t && byKey && (again || 0) < CLIP_AGAIN.length) { setTimeout(() => { if (copySentAt && onClipChange(true, (again || 0) + 1)) copySentAt = 0; }, CLIP_AGAIN[again || 0]); return false; }
  if (!/^(?:Item Class: |Rarity: Gem)/.test(t)) return false;
  onItemCopy(t, byKey, key);
  return true;
}
function onItemCopy(t, byKey, key) {
  if (byKey) keyCopy = { text: t, at: Date.now() };
  lastCopy = { text: t, at: Date.now(), key: byKey ? 'd' : key || '' };
  if (t === pageCopy && Date.now() - pageCopyAt < 2000) return;
  if (byKey || /^\{ .*Modifier/m.test(t)) noteGameDisplay(); // a copy of the game: the item text of the trade site has no modifier headers
  priceClip(true, t);
  const now = Date.now();
  if (t === itemClipText && now - itemClipAt < 700) return;
  itemClipText = t;
  itemClipAt = now;
  readClipboardOnce(false, t);
}
// Finished price checks. The newest 300 are kept in capture/recent-checks.json (src/main/checks.js).
const checks = require('./src/main/checks').makeCheckStore({ file: path.join(captureDir(), 'recent-checks.json'), safeFile, log: exitLog, changed: () => faultsChanged(), first: () => require('./src/main/checks').fromFolder(captureDir(), priceRates()),
  hold: (c) => (ownListings.of(c) || {}).state === 'sold' }); // the row of a sale stays
// The user's own listings, reported on the Prices page: capture/own-listings.json (src/main/ownListings.js).
const ownListings = require('./src/main/ownListings').makeOwnListings({ file: path.join(captureDir(), 'own-listings.json'), safeFile, rates: () => priceRates(), league: () => uiState().league, log: exitLog, changed: () => faultsChanged(), copies: () => itemsLogText() });
// listing index 8: the asks of every search the app made (src/listingIndex.js), folder capture/listing-index. It sends no request.
const listingIndex = require('./src/listingIndex').makeIndex({
  dir: path.join(captureDir(), 'listing-index'), rates: () => priceRates(), league: () => uiState().league, log: exitLog,
  estimate: (p) => { const e = firstEstimate.estimate(p, { checks: loadChecks(), targets: null }, priceRates(), { basis: 'figure' }); return e && e.ex; }
});
// gone rate 6: how many listings are gone after a day, by their place in the group (src/goneRate.js). It reads the listing index and sends no request.
const goneRate = require('./src/goneRate').makeGoneRate({ index: listingIndex, rates: () => priceRates(), more: () => (EDITION.salesLog ? sellLog().cases() : []), log: exitLog });
let priceTail = 0;      // finished checks whose result is not stored yet
let priceLast = null;
let priceLastUrl = '';
let priceRecent = [];   // the newest check of each item, newest first, for the home page
function recentView() {
  const all = checks.list();
  priceRecent = [];
  for (const c of all) {
    if (priceRecent.length === 8) break;
    if (!priceRecent.some((x) => x.name === c.name && x.sub === c.sub)) priceRecent.push({ at: c.at, name: c.name, sub: c.sub, kind: c.kind, head: c.head });
  }
  perItem = checks.perItem() || PER_ITEM;
  const c = all[0];
  priceLast = c ? { at: c.at, name: c.name, sub: c.sub, kind: c.kind, head: c.head, line: c.lines[0] || '', url: !!c.url } : null;
  priceLastUrl = c ? c.url : '';
}
function craftBriefView() { try { return craftCtl ? craftCtl.brief() : null; } catch (_) { return null; } }
function setCopyKey(on) {
  state.ui = Object.assign({}, state.ui, { copyKey: !!on });
  saveState();
  if (clipWatch.state().state !== 'off') { stopPriceWatch(); setTimeout(startPriceWatch, 1700); } // the helper restarts with the new setting
}
function setPriceOn(on) {
  state.ui = Object.assign({}, state.ui, { priceCheck: !!on });
  saveState();
  if (on) { if (capture) stopPriceWatch(); startPriceWatch(); startStash(); } else { stopPriceWatch(); hidePrice(); if (ssEngine) ssEngine.stop(); startPriceWatch(); }
}
// The monitor of the game: where the pointer was at the last copy in the game. It is saved for the next start. Before the first
// copy, or with that monitor gone: the one that does not hold the main window.
function noteGameDisplay() {
  try {
    const id = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
    if (id !== state.gameDisplay) { state.gameDisplay = id; saveState(); }
  } catch (_) { /* no display is known */ }
}
function gameDisplay() {
  const all = screen.getAllDisplays();
  const seen = all.find((d) => d.id === state.gameDisplay);
  if (seen) return seen;
  if (dashWin && !dashWin.isDestroyed() && all.length > 1) {
    const used = screen.getDisplayMatching(dashWin.getBounds()).id, free = all.find((d) => d.id !== used);
    if (free) return free;
  }
  return screen.getPrimaryDisplay();
}
// Minimizes the main window when it stands on this display. Returns what brings it back, or null.
async function clearView(d) {
  const w = dashWin;
  if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized() || screen.getDisplayMatching(w.getBounds()).id !== d.id) return null;
  w.minimize();
  await new Promise((r) => setTimeout(r, 400)); // the end of the animation
  return () => { if (!w.isDestroyed() && w.isMinimized()) w.restore(); };
}

// ---------- screen scan (src/main/screenScan.js) ----------
const screenScan = makeScreenScan({
  tracker, execFile, desktopCapturer, exitLog, logDir: path.join(__dirname, 'logs'), ocrScript: path.join(__dirname, 'scripts', 'ocr.ps1'),
  state: () => state, builds: () => BUILDS, visibleCount: () => visibleCount(), playing: () => onePlays.now(), playsIn: (text) => onePlays.scanned(text), needsFor: (i) => needsFor(i), questView: () => questView(), otherPlays: () => plays.other,
  scanSheet: (i, sheet, hud) => scanSheet(i, sheet, hud), markGem: (i, name) => markGem(i, name), runePrices: () => runePrices(), uniques: () => loadUniques(), offerPictures: path.join(__dirname, 'data', 'offer-pictures.json'), gemPictures: path.join(__dirname, 'data', 'gem-pictures.json'), stageAt: (i) => engine.phaseFor(BUILDS[i], state.players[i].level),
  send, cap: () => cap(), notePlay, gameDisplay, clearView, showRuneResult: (rune) => showRuneResult(rune), closeRune: () => { if (!runeWin || runeWin.isDestroyed()) return false; runeWin.destroy(); return true; },
  pushTrees: () => pushTrees(), saveState: () => saveState(), pushAll: () => pushAll(), startCapture: () => startGearCaptureIfNeeded()
});
const { scanGems, pointsSeen, nothingRead, scanText, scanning } = screenScan;

// ---------- a copied gem ----------
let gemPick = null; // { name, who: [player indexes], copy } when more than one player can have the gem. copy: ledger.gemCopy
// copy: the level and quality of a copied gem. Without it the gem is only marked as owned.
function markGem(i, name, copy) {
  const p = state.players[i];
  p.gemsOwned = Object.assign({}, p.gemsOwned, { [name]: true });
  guideParts.placeSupport(p, BUILDS[i], engine.phaseFor(BUILDS[i], p.level), name, true);
  if (!copy) return;
  const old = (p.gemCopies || {})[name];
  if (copy.level) p.gemLevels = Object.assign({}, p.gemLevels, { [name]: copy.level });
  // A copy with no level that counts leaves what an earlier copy gave.
  if (copy.level || !old) p.gemCopies = Object.assign({}, p.gemCopies, { [name]: { level: copy.level, quality: copy.quality, at: Date.now() } });
}
// A copied gem of the build: owned, with its level and quality. A price note or a gem of no stage sets nothing.
function onGemCopied(item) {
  const all = BUILDS.map((b, i) => ({ i, p: state.players[i], c: ledger.gemCopy(item, b, state.players[i]) })).filter((x) => x.c), mine = plays.other ? [] : all.filter((x) => x.c.sets);
  const tell = (i, text) => send(i, 'toast', { text });
  const open = mine.filter((x) => !(x.p.gemsOwned || {})[x.c.name]), who = open.length ? open : mine;
  if (!who.length) { for (const x of all) tell(x.i, x.c.name + ': ' + (plays.other ? plays.other + ' plays now' : all[0].c.why) + '. Not saved.'); return; }
  const c = who[0].c;
  gemPick = who.length > 1 ? { name: c.name, who: who.map((x) => x.i), copy: c } : null; // the page asks whose gem it is
  if (!gemPick) {
    markGem(who[0].i, c.name, c);
    tell(who[0].i, 'In hand: ' + c.name + (c.level ? ', level ' + c.level + (c.quality ? ', quality ' + c.quality + '%' : '') : '') + (c.why ? '. ' + c.why : '') + '.');
  }
  saveState();
  pushAll();
}

// ---------- resistances (src/main/resists.js) ----------
const { resView, resFix } = makeResists({
  player: (i) => state.players[i], build: (i) => BUILDS[i], act: () => stats.curAct, quests: (i) => questAll(i), needs: (i) => needsFor(i),
  charOf: (i) => charOf(i), liveStage: (i) => liveStage(i), ringPlaces: (i) => ringPlaces(i)
});
// One screen scan for the character (src/scanFit.js). sheet: the character panel or null, hud: Life, Mana and Spirit over the globes.
// Result: { said: the parts for the message, refused: figures that were read and not used }. The globes are on every scan, so
// they are named only when they change the attribute passives.
function scanSheet(i, sheet, hud) {
  const p = state.players[i], b = BUILDS[i], was = JSON.stringify(((p.sheet || {}).split || {}).pts);
  syncJewels(i);
  const tree = treeFor(i), est = needsFor(i, true), places = character.slotStates(charOf(i), b, liveStage(i));
  const r = scanFit.readScan({
    sheet, hud, equipped: p.equipped, tree, quest: ledger.questTotals(questAll(i), p.level >= 70), level: p.level, at: Date.now(), estimate: { res: est.res }, prev: p.sheet || null, marks: p.treeNodeAttr || {},
    missing: places.filter((x) => !x.name).map((x) => x.slot), unsure: places.filter((x) => x.name && x.state !== 'read').map((x) => x.slot)
  });
  if (r.sheet) p.sheet = r.sheet;
  const split = JSON.stringify(((p.sheet || {}).split || {}).pts) !== was;
  return { said: sheet ? r.took.concat(r.refused.length ? ['not used: ' + r.refused.join('; ')] : [], r.notes) : split ? ['attribute passives from Life and Mana'] : [], refused: r.refused };
}

// The places the worn rings or jewels are in, in the order of equipped.ring: [1] for a ring in Ring 2 with Ring 1 empty.
const placesIn = (i, kind) => character.filledOf(charOf(i), kind).map((k) => +(/\d+$/.exec(k) || [1])[0] - 1);
const ringPlaces = (i) => placesIn(i, 'ring');
const MANY = ['ring', 'jewel'];
// Every quest with a reward, for the totals. questView: the rows of the guide, for the pages.
// i: the player. The one that is not in the game has a list of its own (characterMoved). Without i: the one in the game.
function questsOf(i) {
  const n = onePlays.now(), held = i == null || n < 0 || i === n || !state.players[i] ? null : state.players[i].quests || (state.players[i].quests = { manual: {}, auto: [] });
  return held ? { manual: held.manual, auto: new Set(held.auto) } : { manual: state.questManual || (state.questManual = {}), auto: questAuto };
}
function questAll(i) {
  const own = questsOf(i);
  return QUESTS.map((q) => {
    const manual = q.key in own.manual;
    return { act: q.act, area: q.area, name: q.name, reward: q.reward, key: q.key, done: manual ? !!own.manual[q.key] : own.auto.has(q.area.toLowerCase()), manual };
  });
}
function questView(i) { return questAll(i).filter((_, k) => QUESTS[k].listed); } // allocations count only after one of our characters shows up in the log

// The main window has one page for every player.
function wc() {
  const t = views[0];
  if (!t || t.webContents.isDestroyed()) return null;
  return t.webContents;
}
function send(i, ch, payload) {
  if (ch === 'item') { appPush.dirty('nav', 'home', 'build'); return; } // the page reads the last item in its sections
  const w = wc();
  if (w) w.send(ch, payload);
}

function playerView(i) {
  const p = state.players[i], taken = tracker.taken[i] || new Set();
  const eq = {};
  for (const [slot, worn] of Object.entries(p.equipped || {})) eq[slot] = gearPlan.listOf(worn).map((it) => it.name);
  return {
    charName: logName(p), nameSeen: !!(p.nameSeen || p.follow), level: p.level, view: p.view == null ? null : p.view, ticks: p.ticks, equipped: eq,
    taken: [...taken], ascTaken: [...(tracker.asc[i] || [])], ascIds: [...((tracker.ascIds || [])[i] || [])], tracking: trackingLive, variants: p.variants || {}, gemsOwned: p.gemsOwned || {}, gemsIn: p.gemsIn || {}, socketsSeen: p.socketsSeen || {}, skillKeys: p.skillKeys || {}, gemLevels: p.gemLevels || {}, gemCopies: p.gemCopies || {},
    pins: p.pins || [], flaskAck: p.flaskAck || 0, endgame: p.endgame || {}, capture: captureView(i), worn: wornView(i), sheet: p.sheet || null, supportCap: p.supportCap || null, attrNeed: p.attrNeed || {}, resExtra: p.resExtra || {},
    treePoints: p.treePoints ? buildSteps.openPoints(p.treePoints, taken.size, p.level) : null, resFix: resFix(i, true),
    ...(BUILDS[i] && setsOpen(i) && guideParts.mainSetOf(liveStage(i)) ? { setMove: guideParts.setsText(liveStage(i)) } : null) // the main weapons go to the other set
  };
}
// The settings of the look, for every page: colour, text size, league.
function uiState() {
  const ui = state.ui || {}, size = Number(ui.scale) || 1;
  return { theme: THEMES.includes(ui.theme) ? ui.theme : 'gold', scale: Math.min(1.5, Math.max(0.8, size)), league: ui.league || 'Conquerors of Wraeclast', tourDone: !!ui.tourDone, tv: false };
}
// ---------- build check: worn gear against this stage's targets ----------
// What the character has and needs: resistances and attributes. A character panel scan of this level is exact.
// With none, the figures are an estimate from the saved gear and jewels, quest rewards, the passive tree and the act penalty.
// Charms are not in the estimate. The log does not name the attribute of a passive: without a scan the attributes are a range.
function treeFor(i) {
  const p = state.players[i], b = BUILDS[i];
  const live = typeof tracker !== 'undefined' && tracker && tracker.taken && tracker.taken[i];
  const taken = live ? [...live] : p.savedPassives || [], ph = liveStage(i) || {};
  const guideAttr = Object.fromEntries((ph.tree || {}).attr || []);
  const asc = live && tracker.ascIds && tracker.ascIds[i] ? [...tracker.ascIds[i]] : (p.savedAscIds || []);
  return taken.length ? gearPlan.treeTotals(TREE_DATA, taken, b.className, b.classBase, guideAttr, { nodes: (p.sheet || {}).nodes || null, ascendancy: b.ascendancy, asc, sets: ph.tree ? { 1: ph.tree.set1 || [], 2: ph.tree.set2 || [] } : null }) : null;
}
// bare: without the last scan.
function needsFor(i, bare) {
  const p = state.players[i], b = BUILDS[i];
  const ph = liveStage(i) || {};
  const sheet = bare ? null : scanFit.sheetNow(p.sheet, p.level);
  const R = resView(i), c = charOf(i);
  return gearPlan.needsOf({
    sheet, equipped: p.equipped, tree: treeFor(i), quest: R.quest, extra: R.extra, penalty: R.penalty, need: Object.assign({}, ph.attrs || {}, p.attrNeed || {}), needFrom: p.attrNeed && Object.keys(p.attrNeed).length ? 'set' : 'guide',
    build: guideSettings.inStage(b, ph), phase: ph, level: p.level, typed: p.attrNeed || null, counts: (b.settings || {}).counts || {}, gemLevels: ledger.stageLevels(p.gemLevels, p.gemCopies, gearPlan.stageGems(b, ph), ph.hosted), gemQuality: Object.fromEntries(Object.entries(p.gemCopies || {}).map(([g, c]) => [g, c.quality || 0])), rewards: ledger.questTotals(questAll(), p.level >= 70), reserved: spiritKept(p),
    charms: character.flasksOf(c).charms.length, apsMin: character.settingsOf(c, b, ph).weaponApsMin, marks: p.treeNodeAttr || {}, off: p.endgame || {}
  });
}
// The reserved Spirit of the last scan, or null. With another total since then a skill can have been added: the sum of the gems counts again.
const spiritKept = (p) => { const s = p.spirit, n = p.sheet || {}; return !s || (n.spirit != null && n.at > s.at && n.spirit !== s.total) ? null : s.reserved; };
// The stage the level of the character is in, or null without a build.
const liveStage = (i) => (BUILDS[i] ? BUILDS[i].phases[engine.phaseFor(BUILDS[i], state.players[i].level)] || null : null);
// The number of the main weapon set of the stage stands in the player: { set, from, at }. from: the number of the stage before, 0 with nothing to change.
function seeSets(i) {
  const p = state.players[i], old = p.mainSet || {}, set = guideParts.mainSetOf(liveStage(i));
  if (set && set !== old.set) p.mainSet = { set, from: old.set && !(old.from === set && setsOpen(i)) ? old.set : 0, at: Date.now() };
}
// True while the main weapons have to go to the other set: the step is not ticked and no weapon was copied after the change.
const setsOpen = (i) => { const s = state.players[i].mainSet || {}, w = charOf(i).slots.weapon; return !!s.from && !((w || {}).at > s.at); };
// The jewel sockets taken in the tree and the weapon places of the stage go to the character record: each one is a place for a piece.
// fit: at the start and after a guide was read, a weapon in a place that is none for it moves to the one of the stage.
function syncJewels(i, fit) {
  seeSets(i);
  const set = tracker && tracker.taken && tracker.taken[i], read = !!TREE_DATA && !!set && !!set.size; // false: no tree file, or the log was not read
  const c = charOf(i), sockets = read ? [...set].filter((n) => (TREE_DATA.nodes[n] || [])[2] === 3) : [], sized = character.setHands(read ? character.setSockets(c, sockets, Date.now(), guideParts.furtherPlaces(BUILDS[i], liveStage(i), set, sockets)) : c, BUILDS[i], liveStage(i)), next = fit ? character.fitHands(sized, BUILDS[i], liveStage(i)) : sized;
  if (next === c) return;
  setChar(i, next);
  if (capture && capture.i === i && capture.guide) capture.guide = wornLib.sameSlots(capture.guide, BUILDS[i], next, liveStage(i));
}
// Another stage is the current one: the places of the weapons follow it, also in a capture that runs.
function stageMoved(i) { syncJewels(i); captureFits(); }
// A line of the log about a passive. An attribute passive that is chosen again or refunded after the scan has no known attribute.
// A mark the user set on it is taken off. Returns the player the line belongs to, or -1.
function passiveSeen(ev) {
  const id = TREE_INDEX.sid[ev.id], held = tracker.taken.findIndex((s) => s.has(id)), i = tracker.apply(ev.kind, ev.id, ev.name), who = i < 0 ? held : i;
  if (!TREE_DATA || who < 0 || held < 0 || (TREE_DATA.nodes[id] || [])[2] !== 6) return i;
  const p = state.players[who], at = ev.ts || Date.now();
  if (p.sheet) p.sheet = scanFit.nodeChosen(p.sheet, id, at);
  if ((p.treeNodeAttr || {})[id] && at > (p.treeNodeAt || 0)) { p.treeNodeAttr = Object.assign({}, p.treeNodeAttr); delete p.treeNodeAttr[id]; }
  return who;
}
// Charms and flasks: what src/flaskPlan.js reads, and the data of the page section.
function flaskCtx(i) {
  const p = state.players[i], b = BUILDS[i], c = charOf(i);
  const live = typeof tracker !== 'undefined' && tracker && tracker.taken && tracker.taken[i];
  const taken = live ? [...live] : p.savedPassives || [];
  const ascIds = live && tracker.ascIds && tracker.ascIds[i] ? [...tracker.ascIds[i]] : (p.savedAscIds || []);
  const ascNames = live && tracker.asc && tracker.asc[i] ? [...tracker.asc[i]] : (p.savedAsc || []);
  let res = null;
  try { res = needsFor(i).res; } catch (e) { exitLog('gear needs failed ' + ((e && e.message) || e)); }
  return {
    character: c, build: b, level: p.level, quests: questAll(i), res, league: uiState().league, live: engine.phaseFor(b, p.level), view: p.view,
    tree: taken.length ? flaskPlan.treeLinesOf(TREE_DATA, taken, { className: b.className, ascIds, ascNames, allocates: flaskPlan.allocatesOf(c) }) : null
  };
}
function flasksView(i) {
  try { return flaskPlan.flaskView(flaskCtx(i)); } catch (e) { exitLog('charms and flasks failed ' + ((e && e.stack) || e)); return null; }
}
// One copied item for one player, against the worn gear and the character's needs.
// isWorn: it is one of the worn items. unsure: its place says likely, or has a sale note. place: the place of the worn piece it was compared with, for a jewel with none the first free socket. places: the places to choose
// from for a ring, a jewel or a charm, and for a weapon or off-hand with more than one place, [{ slot, label, name }]. A jewel has a place for each jewel socket taken in the tree.
// figures: a unique the guide names is compared with the worn item too.
function judgeItem(item, i, figures) {
  if ((BUILDS[i] || {}).free) return null; // no build: an item is no upgrade and no step
  const c = charOf(i), hands = character.placesFor(item, BUILDS[i], c, liveStage(i)).filter((k) => character.HANDS.includes(k));
  if (hands.length) return judgeHand(item, i, figures, c, hands);
  const r = judgeOnly(item, i, figures), kind = r && r.slot;
  if (!kind) return r;
  const at = character.wornAt(c, kind, item), many = character.placesOf(kind).length > 1, list = MANY.includes(kind);
  r.isWorn = !!at && !item.note;
  r.unsure = r.isWorn && (c.slots[at].sure === false || !!c.slots[at].sale);
  r.place = at || (list ? (r.idx != null ? kind + (placesIn(i, kind)[r.idx] + 1) : (kind === 'jewel' && character.placesOf(kind, c).find((k) => !c.slots[k])) || null) : many ? r.place || null : kind);
  r.places = many ? (r.places || character.placesOf(kind, c)).map((k) => ({ slot: k, label: character.LABEL[k], name: (c.slots[k] || {}).name || '' })) : null;
  if (many && r.place) r.slotLabel = character.LABEL[r.place];
  return r;
}
// A weapon or an off-hand. With places in both weapon sets it is compared in each one. The place that has it counts, else the first one where it is better,
// else the first one where it is a sidegrade, else the one whose guide item it is clearly closer to, else the one of the main set. places: the hands it fits (character.placesFor).
const RATED = { weapon2: 'weapon', weapon4: 'weapon3', offhand3: 'weapon3', weapon3b: 'weapon3', weapon4b: 'weapon3', offhand3b: 'weapon3' }, BETTER = ['upgrade', 'unique', 'good']; // place -> slot of gearPlan.judge
function judgeHand(item, i, figures, c, places) {
  const b = BUILDS[i], stage = liveStage(i), eq = state.players[i].equipped || {}, has = places.find((k) => character.sameItem(character.itemOf(c.slots[k]), item)) || null, role = character.slotKind(item, b, stage), slots = places.filter((k) => k !== 'weapon2' || !places.includes('weapon'));
  const all = slots.map((k) => {
    const slot = RATED[k] || k, r = judgeOnly(item, i, figures, slot === role ? '' : slot, RATED[k] && k !== 'weapon3' ? Object.assign({}, eq, { weapon3: character.itemOf(c.slots[k]) || undefined }) : eq);
    return { r, place: k !== 'weapon' ? k : r.slot === 'offhand' && places.includes('weapon2') ? 'weapon2' : 'weapon' };
  }), first = (list) => all.find((x) => x.r && list.includes(x.r.verdict) && (x === all[0] || !/Extra$/.test(x.place) || c.slots[x.place]));
  const best = all.find((x) => has && (x.place === has || (RATED[has] === 'weapon' && x.place === 'weapon'))) || first(BETTER) || (all[0].r && all[0].r.verdict === 'skip' && (first(['side']) || all.find((x) => x.r && all[0].r.pctTarget != null && x.r.pctTarget - all[0].r.pctTarget >= 10 && (!/Extra$/.test(x.place) || c.slots[x.place])))) || all[0], r = best.r;
  if (!r) return r;
  r.place = has || best.place;
  r.isWorn = !!has && !item.note;
  r.unsure = r.isWorn && (c.slots[has].sure === false || !!c.slots[has].sale);
  r.places = places.length > 1 ? places.map((k) => ({ slot: k, label: character.labelOf(k, b, stage), name: (c.slots[k] || {}).name || '' })) : null;
  r.slotLabel = character.labelOf(r.place, b, stage);
  return r;
}
// slot: the slot the item is compared in, '' for the one of its class. eq: the worn gear it is compared with, without it the gear of the player.
function judgeOnly(item, i, figures, slot, eq) {
  const p = state.players[i];
  try { const f = flaskPlan.judgeFlask(item, flaskCtx(i)); if (f) return f; } catch (e) { exitLog('charm or flask not judged ' + ((e && e.stack) || e)); }
  let needs = null;
  try { needs = needsFor(i); } catch (e) { exitLog('gear needs failed ' + ((e && e.message) || e)); }
  return (figures ? gearPlan.judge : engine.evaluate)(item, BUILDS[i], { level: p.level, equipped: eq || p.equipped || {}, needs, sockets: character.socketsOf(charOf(i)), slot: slot || undefined, other: character.otherSet(charOf(i)) });
}
// Jewels, anointment and Squire gear of the guide: { live, <stage>: guideParts.gearOf() }, for the stage of the character and the one on the page.
function guideView(i, live) {
  const b = BUILDS[i], p = state.players[i], taken = tracker.taken[i], out = { live };
  for (const k of [live, p.view]) if (b.phases[k]) out[k] = guideParts.gearOf(b.phases[k], { build: b, equipped: p.equipped || {}, taken, stats: buildSteps.statsOf(TREE_DATA, b.className), squireSaved: k === live ? squireSaved(i, b.phases[k]) : null });
  return out;
}
// The weapons of the Squire of this stage: [{ slot, label, name, held }], name '' with nothing saved. held: the place that has it, for one an older version
// saved a place of the other weapon set. null: the stage has none.
const HELD_IN = { weaponExtra: ['weapon3'], offhandExtra: ['weapon4', 'offhand3'] };
function squireSaved(i, stage) {
  const c = charOf(i), b = BUILDS[i], l = stageGear.companionHands(b, stage), at = stageGear.handsAt(b, stage) || [], cls = (k) => (character.itemOf(c.slots[k]) || {}).itemClass;
  const its = (k, h) => !!cls(k) && h.classes.some((x) => engine.sameHand(x, cls(k))) && !at.some((x) => x.save === k && engine.sameHand(x.cls, cls(k)));
  return l.length ? l.map((h) => { const held = (!c.slots[h.place] && (HELD_IN[h.place] || []).find((k) => its(k, h))) || h.place; return { slot: h.place, label: character.labelOf(h.place, b, stage), name: (c.slots[held] || {}).name || '', held }; }) : null;
}
// Every worn item graded against the guide, and the slots to upgrade first.
// The summary with the parts of the Spirit need (ledger.spiritParts).
function withParts(sum, needs, other) {
  const parts = sum && sum.spirit && needs && needs.ledger ? ledger.spiritParts(needs.ledger, other) : null;
  return parts ? Object.assign(sum, { spirit: Object.assign({}, sum.spirit, { parts }) }) : sum;
}
function gearView(i) {
  const p = state.players[i], b = BUILDS[i];
  try {
    const needs = needsFor(i);
    const at = engine.phaseFor(b, p.level), phase = b.phases[at], worn = p.equipped || {}, c = charOf(i), other = character.otherSet(c);
    const rows = gearPlan.check(b, at, worn, needs, { ring: placesIn(i, 'ring'), jewel: placesIn(i, 'jewel'), other }, character.socketsOf(c));
    const { res, resFrom, resStale, attrs, attrFrom, needFrom, needWhy, needOpen, resOpen, resOff } = needs;
    const out = {
      rows, guide: guideView(i, at), goals: gearPlan.goalList(b, worn, needs, loadStackTable(), Date.now(), undefined, other), plan: gearPlan.plan(rows, needs, gearPlan.openOf(needs)),
      needs: { res, resFrom, resStale, attrs, attrFrom, needFrom, needWhy, needOpen, guideNeed: attrs ? attrs.need : phase.attrs || {}, ...(resOpen ? { resOpen } : null), ...(resOff ? { resOff } : null) }, summary: withParts(gearPlan.summaryOf(needs), needs, other),
      profile: guideSettings.viewOf(b, phase), defence: b.defence || ''
    };
    Object.defineProperty(out.needs, 'ledger', { value: needs.ledger, enumerable: false }); // for the Spirit of the gems (src/canUse.js). It is not sent to a window
    return out;
  } catch (e) {
    exitLog('gear check failed ' + ((e && e.stack) || e));
    return { rows: [], plan: { order: [], short: [], from: null }, needs: {}, defence: '', summary: null, profile: null };
  }
}

function pushAll() { appPush.dirty(); }

// ---------- places in the main window ----------
function layoutViews() {
  if (!dashWin || dashWin.isDestroyed()) return;
  appPages.layout();
}

// The page of a view does not end with its window. Every view of the main window is closed here.
function dropViews() {
  for (const v of views) if (!v.webContents.isDestroyed()) v.webContents.close();
  views.length = 0;
  appPages.reset();
}
const mainPlace = (saved) => windows.mainPlace({ saved, displays: screen.getAllDisplays(), primary: screen.getPrimaryDisplay(), matching: (b) => screen.getDisplayMatching(b) });
function createDashboard() {
  const place = mainPlace(state.bounds.dash);
  dashWin = new BrowserWindow({
    x: place.x, y: place.y, width: place.width, height: place.height, minWidth: place.minWidth, minHeight: place.minHeight,
    title: APP_TITLE, backgroundColor: DASH_BG, autoHideMenuBar: true, show: false,
    icon: APP_ICON
  });
  dashWin.setMenuBarVisibility(false);
  const v = new WebContentsView({ webPreferences: webPrefs() });
  v.setBackgroundColor(DASH_BG);
  dashWin.contentView.addChildView(v);
  v.webContents.loadFile(APP_PAGE);
  v.webContents.on('did-finish-load', () => { zoomApp(); appPush.open(); });
  views[0] = v;
  appPages.restore();
  layoutViews();
  dashWin.on('resize', layoutViews);
  const quiet = quietStart, hidden = hiddenStart, low = quiet && !!resume && !!resume.min; // only the first window of a restart
  quietStart = false;
  hiddenStart = false;
  // maximize() on a hidden window shows it and asks for the focus. At a quiet start the window is shown in the size of
  // the work area and is maximized when it gets the focus.
  let toMax = false, presented = false;
  const present = () => {
    presented = true;
    if (hidden) toMax = place.maximized; // it was in the tray before the restart
    else if (quiet) { toMax = place.maximized; if (low) dashWin.minimize(); else dashWin.showInactive(); }
    else { if (place.maximized) dashWin.maximize(); dashWin.show(); }
    layoutViews();
  };
  dashWin.on('focus', () => { if (toMax) { toMax = false; dashWin.maximize(); } appPages.focus(true); });
  dashWin.once('ready-to-show', () => { if (!presented) present(); });
  wakeOn(dashWin);
  // The page of this window is empty, so Electron can leave out ready-to-show. The timer shows the window then.
  setTimeout(() => { if (dashWin && !dashWin.isDestroyed() && !presented) present(); }, 800);
  // The place of the window for the next start.
  const keepPlace = () => {
    if (!dashWin || dashWin.isDestroyed() || dashWin.isMinimized()) return;
    state.bounds.dash = Object.assign(dashWin.getNormalBounds(), { maximized: toMax || dashWin.isMaximized() });
    saveState();
  };
  for (const name of ['moved', 'resized', 'maximize', 'unmaximize', 'close']) dashWin.on(name, keepPlace);
  dashWin.on('close', (e) => { if (keepRunning()) e.preventDefault(); });
  dashWin.on('session-end', endSession);
  dashWin.on('closed', () => {
    if (switching) return; // teardown clears the rest
    dashWin = null;
    dropViews();
    appPush.close();
    app.quit();
  });
}

// ---------- pages of the main window ----------
// The main window has one page (renderer/app.html) with Home, Prices, Build and Settings. Craft and Atlas run as views
// under its navigation bar or in own windows (src/main/pageViews.js). With one monitor an own window is the start value. A page that is open stays where it is when the number of
// monitors changes.
const appPages = makePageViews({
  WebContentsView, prefs: webPrefs(), background: DASH_BG,
  tools: {
    craft: { file: path.join(__dirname, 'renderer', 'craft.html'), start: () => craftApp(), shown: () => craftApp().push(), win: () => craftWin, open: () => showCraft(), hide: () => craftWin.hide(), close: () => { if (craftWin && !craftWin.isDestroyed()) craftWin.close(); } },
    atlas: { file: path.join(__dirname, 'renderer', 'trees.html'), hash: 'atlas', shown: () => pushTrees(), win: () => treesWin, open: () => showTrees(), hide: () => treesWin.hide(), close: () => { if (treesWin && !treesWin.isDestroyed()) treesWin.close(); } }
  },
  win: () => dashWin, main: () => views[0] || null, scale: () => uiState().scale,
  choice: (name) => ((state.ui || {}).own || {})[name],
  choose: (name, on) => {
    const own = Object.assign({}, (state.ui || {}).own, { [name]: on });
    if (on === undefined) delete own[name];
    state.ui = Object.assign({}, state.ui, { own });
    saveState();
  },
  alone: () => screen.getAllDisplays().length < 2,
  onPage: (name) => {
    if (keyEdit.wait) waitKey('');
    if (name === 'settings' && updateStatus.failed) { updateStatus.failed = false; appPush.dirty('faults'); } // the reason stands on that page
    appPush.show(name);
  }, front: () => showMain()
});
function zoomApp() { try { if (views[0]) views[0].webContents.setZoomFactor(uiState().scale); } catch (_) { /* the window is closing */ } appPages.zoom(); }
// The text size of the own windows of Craft and Atlas.
function zoomTools() { for (const w of [craftWin, treesWin]) if (w && !w.isDestroyed()) w.webContents.setZoomFactor(uiState().scale); }
// An own window was closed.
function toolClosed(name) {
  if (quitting) return;
  appPages.closed(name);
  appPush.dirty('nav');
  if (pageFaults.size) pushAll();
}
let appPlayer = 0; // the player the main window shows. Saved as setup.shown: a restart opens on the same one
const show = (i) => { appPlayer = i; state.setup.shown = i; };
// The player of the last run. A file without one: the player in the game.
const showLast = () => { const n = state.setup.shown == null ? onePlays.now() : +state.setup.shown; appPlayer = n === 1 ? 1 : 0; };
const whoShown = () => Math.max(0, Math.min(BUILDS.length - 1, appPlayer));
let openCheckId = 0; // the open row of the check list
const checkFilter = { find: '', day: '', cls: '', todo: '', all: false }; // the search of the check list
const KEYS_SET = ['visible', 'craft', 'trees', 'scan', 'lastSearch']; // keys the Settings page can change
const gameKeys = require('./src/gameKeys').makeReader({ file: () => path.join(app.getPath('documents'), 'My Games', 'Path of Exile 2', 'poe2_production_Config.ini'), now: Date.now });
const appSections = appState.sections({
  gameKeys, gemPrice: gemPriceOf,
  title: APP_TITLE, themes: THEMES, treeData: TREE_DATA, checks,
  who: whoShown, page: () => appPages.page(), own: (name) => appPages.own(name), ownOpen: (name) => appPages.open(name), closing: () => closeNote,
  builds: () => BUILDS, players: () => visibleCount(), beside: () => !!state.setup.beside, plays: () => Math.max(0, onePlays.now()), player: playerView, gear: gearView, slotSearch, nextPiece: nextView, needs: needsFor, flaskPlan: flasksView, res: resView, quests: questView, questsAll: questAll, zone: zoneView,
  route: passiveRoute, phase: (b, level) => engine.phaseFor(b, level), recap: recapView, lastRecap: () => state.lastRecap || null,
  lastItem: () => (lastEval ? Object.assign({ raw: lastItem ? lastItem.raw : '' }, lastEval) : null), gemPick: (i) => (gemPick && gemPick.who.includes(i) ? gemPick : null),
  features: EDITION, rates: priceRates, craft: craftBriefView, openCheck: () => checks.idOf(openCheckId), checkFilter: () => checkFilter, ownListings, known: knownView, craftRead: () => (craftCtl ? craftCtl.readings() : null), uniques: loadUniques, rune: () => lastRune, tables: tablesView, index: () => listingIndex.view(), // listing index 13
  priceOn, copyKeyOn, popSeconds: () => Math.round(popMs() / 1000), stash: stashView, sell: sellView, faults: faultsView, keys: keysView,
  key: (id) => state.hotkeys[id] || (id === 'scan' ? 'Control+Shift+G' : ''), canSet: (id) => KEYS_SET.includes(id), keyEdit: () => keyEdit,
  ui: uiState, update: () => Object.assign({ auto: autoOn(), canAuto: canAuto() }, updateStatus), log: () => logStatus, logPath: () => state.logPath || (logStatus && logStatus.path) || '', logTyped: () => !!state.logPath,
  filter: () => Object.assign({ auto: state.filterAuto !== false }, filterStatus), guides: () => guideStatus, links: (i) => buildLinks(i), screens: () => screen.getAllDisplays().length
});
const appPush = appState.makePusher({ send: (m) => { const w = wc(); if (!w) return false; w.send('app', m); return true; }, sections: appSections, page: appPages.page(), log: exitLog });
// Closing the main window: the program stays in the tray. The first time a box on the page says so and the window stays
// open. Returns false when the program ends: a quit, a layout change, no tray icon.
let closeNote = false;
function keepRunning() {
  if (quitting || switching || !tray) return false;
  const seen = !!(state.ui && state.ui.closeSeen);
  if (seen || !appPush.live() || !seenNow()) { closeToTray(); return true; } // a minimized window or a stopped page cannot show the box
  state.ui = Object.assign({}, state.ui, { closeSeen: true });
  saveState();
  closeNote = true;
  appPages.cover(true);
  appPush.dirty('nav');
  return true;
}
function endNote() { closeNote = false; appPages.cover(false); appPush.dirty('nav'); pageWake(); }
function closeToTray() { if (closeNote) endNote(); if (dashWin && !dashWin.isDestroyed()) dashWin.hide(); }
// Keys 1 to 6 on the Craft and Atlas pages open the other pages. Escape in an own window gives the page back.
onApp('app:key', (e, key) => {
  const own = craftWin && !craftWin.isDestroyed() && e.sender === craftWin.webContents ? 'craft' : treesWin && !treesWin.isDestroyed() && e.sender === treesWin.webContents ? 'atlas' : '';
  if (!own && !appPages.names().some((n) => appPages.web(n) === e.sender)) return;
  if (key === 'Escape') { if (own) appPages.leave(own); return; }
  const name = PAGE_LIST[Number(key) - 1];
  if (!name) return;
  if (own) showMain();
  appPages.go(name);
});
// Another key for one of KEYS_SET. A key without Ctrl or Alt would be taken from every program, also from the chat of
// the game. The copy and paste keys stay free. ` is the key next to 1.
const KEY_FREE = /^(?:(?:Control|Alt|Shift|Super)\+)*(?:F\d{1,2}|Home|End|Insert|PageUp|PageDown|Pause|`)$/;
const KEY_MOD = /^(?:Shift\+)?(?:Control|Alt)\+/;
const KEY_WAIT = 15000;
const keyEdit = { wait: '', id: '', error: '' }; // wait: the key that is changed now. id, error: the last change that failed
let keyTimer = null;
// The Settings page waits for the new keys. A key that is held here would not reach the page, so all are given back
// until the key press, at most KEY_WAIT. '' ends the wait.
function waitKey(id) {
  clearTimeout(keyTimer);
  Object.assign(keyEdit, { wait: id, id: '', error: '' });
  hotkeys.pause(!!id);
  if (id) keyTimer = setTimeout(() => waitKey(''), KEY_WAIT);
  else registerHotkeys();
  pushAll();
}
function setKey(id, accel) {
  waitKey('');
  const r = !accel ? { error: 'This key cannot be used.' }
    : !KEY_FREE.test(accel) && !KEY_MOD.test(accel) ? { error: 'Use Ctrl, Alt, a function key or the key next to 1.' }
    : accel === 'Control+D' ? { error: 'Price check has this key.' }
      : /^Control\+[ACVXZ]$/.test(accel) ? { error: 'This key is used for copy and paste.' } : hotkeys.set(id, accel);
  if (r.ok) { state.hotkeys[id] = accel; saveState(); updateTray(); } else Object.assign(keyEdit, { id, error: r.error });
  registerHotkeys();
  pushAll();
}
function showMain() {
  if (!dashWin || dashWin.isDestroyed()) {
    if (setupShown()) showSetup();
    return;
  }
  reloadPage('app.html'); // a main page that stopped twice cannot show its own fault
  if (dashWin.isMinimized()) dashWin.restore();
  windows.bringBack(dashWin, screen.getAllDisplays(), mainPlace);
  dashWin.show();
  dashWin.focus();
  appPages.focus(true);
}

// ---------- the main window for the builds ----------
function buildLayout() {
  if (!BUILDS.length) { openSetup(); updateTray(); return; }
  createDashboard();
  updateTray();
}

function teardown() {
  switching = true;
  if (dashWin && !dashWin.isDestroyed()) dashWin.destroy();
  dashWin = null;
  dropViews();
  appPush.close();
  switching = false;
}

// The window can be hidden or minimized without this key, so its own state is read.
const seenNow = () => !!dashWin && !dashWin.isDestroyed() && dashWin.isVisible() && !dashWin.isMinimized();
function setVisible(on) {
  if (!dashWin || dashWin.isDestroyed()) return;
  if (!on) { dashWin.hide(); return; }
  reloadPage('app.html');
  if (dashWin.isMinimized()) dashWin.restore();
  windows.bringBack(dashWin, screen.getAllDisplays(), mainPlace);
  dashWin.showInactive();
}

// The global keys (src/main/hotkeys.js). Called at the start and when the clipboard helper starts or ends. Ctrl+Shift+C reads a copied item while the
// clipboard helper is not running. With the helper every copy is read.
const hotkeys = require('./src/main/hotkeys').makeHotkeys({ globalShortcut, log: (t) => exitLog(t) });
let keysLive = false; // the first registration was made
function registerHotkeys() {
  keysLive = true;
  const hk = Object.assign({}, DEFAULT_STATE.hotkeys, state.hotkeys);
  hotkeys.apply({
    scan: { accel: hk.scan || 'Control+Shift+G', label: 'Scan the screen', run: () => scanGems() },
    visible: { accel: hk.visible, label: 'Show or hide the app', run: () => setVisible(!seenNow()) },
    trees: { accel: hk.trees, label: 'Atlas', run: toggleTrees },
    ...(EDITION.craft ? { craft: { accel: hk.craft, label: 'Craft', run: toggleCraft } } : null),
    lastSearch: { accel: hk.lastSearch, label: 'Open the trade search of the last check', run: openLastSearch }, // no key at first
    readCopy: { accel: 'Control+Shift+C', label: 'Read the copied item', on: !clipWatch.state().up, run: () => readClipboardOnce(true) }
  });
}
// The keys that read an item, for messages. With the clipboard helper every copy is read.
const readKeys = () => (clipWatch.state().up ? 'Ctrl+C' : 'Ctrl+C, then Ctrl+Shift+C');
// Every key with its state for the pages. Ctrl+D is held by the clipboard helper while the game is in front. why: the
// reason when Ctrl+D is off. 'price' the price check is off, 'key' the copy key is off, 'start' the helper is starting,
// 'down' the helper stopped.
function keysView() {
  const h = clipWatch.state(), why = !priceOn() ? 'price' : !copyKeyOn() ? 'key' : h.up ? '' : h.down ? 'down' : 'start';
  return [{ id: 'copyKey', label: 'Price check', accel: 'Control+D', state: why ? 'off' : copyKeyTaken ? 'taken' : 'ok', why }].concat(hotkeys.state());
}
// Faults for the pages: [{ key, text, act, until }]. Empty while everything runs. until: the page counts down to it.
const pageFaults = new Map(); // page -> { file, text }
// A page in use. After its window was closed or the layout was made again, a new page is loaded and the fault ends.
function pageInUse(page) {
  if (page.isDestroyed()) return false;
  return [priceWin, runeWin, treesWin, craftWin, setupWindow.win()].concat(views).some((w) => w && !(w.isDestroyed && w.isDestroyed()) && w.webContents === page) || appPages.names().some((n) => appPages.web(n) === page);
}
// Loads a page again that stopped twice (button of the fault line).
function reloadPage(file) {
  const list = [...pageFaults].filter(([, f]) => f.file === file);
  for (const [page] of list) {
    pageFaults.delete(page);
    if (page.isDestroyed()) continue;
    pageEnds.delete(page);
    page.reload();
  }
  if (list.length) pushAll();
}
// A file was not saved, or it is saved again: the fault lines on screen change.
function faultsChanged() { if (!quitting) pushAll(); }
function faultsView() {
  const out = [];
  for (const [page, f] of pageFaults) {
    if (!pageInUse(page)) pageFaults.delete(page);
    else if (!out.some((x) => x.key === 'page-' + f.file)) out.push({ key: 'page-' + f.file, text: f.text, act: null });
  }
  if (updateFault) out.push({ key: 'update', text: updateFault, act: null });
  if (treeError) out.push({ key: 'tree', text: 'The passive tree file was not read. The figures leave the passives out. Start the program again, and install it again when this line comes back.', act: null });
  if (restartWait) out.push({ key: 'restart', text: 'The program files changed. The restart waits ' + (WAIT_TEXT[restartWait] || 'for: ' + restartWait + '.'), act: { type: 'restartNow', label: 'Restart now', off: !!updateStatus.busy } });
  if (priceOn() && shutText()) out.push({ key: 'trade', text: shutText(), act: null });
  const old = settingsPlace.textOf(place);
  if (old) out.push({ key: 'settings', text: old, act: null });
  for (const f of safeFile.faults()) if (f.file === statePath() || path.dirname(f.file) === captureDir()) out.push({ key: 'file-' + path.basename(f.file), text: f.text, act: null });
  if (!guideStatus.busy) state.setup.players.slice(0, setupCountNow()).forEach((sp, i) => {
    if (hasBuild(sp) && (!BUILDS[i] || (BUILDS[i].missing && !BUILDS[i].free))) out.push({ key: 'guide-' + i, text: 'The guide of player ' + (i + 1) + ' is not stored and the site did not answer. Refresh the guides on the Settings page.', act: null });
  });
  const helper = clipWatch.state();
  if (helper.text) out.push(helper.restartAt ? { key: 'watcher', text: helper.text.replace(/ Restart in .*$/, ''), act: null, until: helper.restartAt } : { key: 'watcher', text: helper.text, act: null });
  // Keys with the same fault share one line. Ctrl+D has its own: it works all the same, and the Settings page cannot change it.
  const keys = { taken: [], twice: [], bad: [] }, MANY_KEYS = { taken: 'Hotkeys held by another program: ', twice: 'Hotkeys set twice: ', bad: 'Hotkeys without a key name: ' };
  for (const k of keysView()) {
    if (k.state !== 'taken' && k.state !== 'bad') continue;
    const name = k.accel.replace('Control', 'Ctrl') + ' (' + k.label + ')';
    if (k.id === 'copyKey') out.push({ key: 'key-copyKey', text: name + ' is held by another program. The key state is read, and the game also receives the key.', act: null });
    else keys[k.state === 'bad' ? 'bad' : k.by ? 'twice' : 'taken'].push({ id: k.id, name, one: k.state === 'bad' ? ' is not a key name.' : k.by ? ' is also set for ' + k.by + '.' : ' is held by another program.' });
  }
  for (const [why, list] of Object.entries(keys)) if (list.length) out.push({ key: 'key-' + list[0].id, text: list.length === 1 ? list[0].name + list[0].one : MANY_KEYS[why] + list.map((k) => k.name).join(', ') + '.', act: null });
  return out;
}

// ---------- copied items ----------
// The clipboard helper reports each copy of an item, one read for one copy. While it does not run, Ctrl+Shift+C reads the copied item.
let lastClip = ''; // the text of the last item that was read
// manual: the user pressed the key. given: the text of the copy, when the caller has it.
function readClipboardOnce(manual, given) {
  try { readClipboardInner(manual, given); } catch (e) { exitLog('copied item not read ' + ((e && e.stack) || e)); }
}

// ---------- worn items ----------
// players[i].character is the record (src/character.js). players[i].equipped is made from it for the older readers.
const wornTracks = []; // per player: the earlier copies the rules of src/wornCapture.js need
// The record of a player. Settings with the older list of worn items alone get their record from it.
function charOf(i) {
  const p = state.players[i];
  if (!p.character) p.character = character.fromEquipped(p.equipped, character.newCharacter());
  return p.character;
}
function setChar(i, c) {
  const p = state.players[i];
  p.character = c; p.equipped = character.toEquipped(c);
  // The first item read into a place that was empty at the scan was worn at the scan too. An item that is taken out again leaves the scan.
  if (p.sheet && (p.sheet.open || scanFit.openPlaces(p.sheet).length)) p.sheet = scanFit.fillNow(p.sheet, (k) => character.itemOf(c.slots[k]), treeFor(i));
}
// The newest 4 MB of the item log. A log over 4 MB is renamed with its date and a new one starts (src/captureLog.js). While the new one is short the
// newest older one goes in front of it.
function itemsLogText() {
  const dir = captureDir(), text = (name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch (_) { return ''; } };
  let all = text('items.log');
  if (all.length < 1e6) try {
    const old = fs.readdirSync(dir).filter((f) => /^items-\d{4}-\d{2}-\d{2}(-\d+)?\.log$/.test(f)).map((f) => [f, fs.statSync(path.join(dir, f)).mtimeMs]).sort((a, b) => b[1] - a[1])[0];
    if (old) all = text(old[0]) + all;
  } catch (_) { /* no older log */ }
  return all.slice(-4e6);
}
// Once per start. The first start with this record reads the worn set from the item log. Later starts read the log
// for the earlier copies only. With two players the log does not say who copied an item: the log is not used.
function initWorn() {
  BUILDS.forEach((b, i) => {
    const p = state.players[i];
    if (wornTracks[i]) return;
    wornTracks[i] = wornLib.newTrack();
    try {
      const text = visibleCount() === 1 && i === 0 ? itemsLogText() : '';
      if (!p.character && Object.keys(p.equipped || {}).length) {
        const r = wornLib.firstRecord({ equipped: p.equipped, logText: text, build: b, level: p.level });
        setChar(i, r.character); wornTracks[i] = r.track;
        if (r.lines.length) exitLog('worn items read from the item log: ' + r.lines.join('; '));
        saveState();
      } else if (text) wornTracks[i] = wornLib.replay(wornLib.readLog(text), charOf(i), { build: b, level: p.level, since: Infinity }).track;
    } catch (e) { exitLog('worn items not read ' + ((e && e.stack) || e)); }
  });
}
function pointerPoint() { try { return wornLib.pointOf(screen.getCursorScreenPoint(), gameDisplay().bounds); } catch (_) { return null; } }
// How far the pointer is from the middle of its screen (wornCapture.sideOf). The pointer is over the game at a copy.
function pointerSide() {
  try { const c = screen.getCursorScreenPoint(), d = screen.getAllDisplays().find(({ bounds: b }) => c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height); return d ? wornLib.sideOf(c, d.bounds) : null; } catch (_) { return null; }
}
// What is known of a copy for src/wornCapture.js: the place of the pointer, whether the zone has a stash, whether the item had a sale note before.
const STASH_ZONE = /caravan|kingsmarch|^atlas$|^the hideaway$|^all that remains$|monastery of the keepers|vaal ruins|well of souls/i; // zones with a stash that TOWN_ZONE does not name, and places where one can stand
const LOOT_ZONE = /^(?:bandit|hostage|imperilled|forest outpost|the sanguar|ruins of)|monastery of the keepers|vaal ruins|well of souls/i; // named like a town, with monsters, or not known (area names of the game log, 2026-12-28)
const seenNoted = (i, item) => !!wornTracks[i] && wornTracks[i].seen.some((s) => s.noted && character.sameItem(s.item, item));
function copyCtx(i, item) {
  const known = !!zone && logStatus.ok, town = known ? questWalk.TOWN_ZONE.test(zone) || STASH_ZONE.test(zone) : null;
  return { now: Date.now(), point: pointerPoint(), side: pointerSide(), town, loot: known && (!town || LOOT_ZONE.test(zone)), noted: seenNoted(i, item), build: BUILDS[i], phase: liveStage(i), level: state.players[i].level };
}
// The page with the worn items is on screen: Build with Gear, or with Charms and flasks. The page reports its sub page.
let appPlace = '';
const gearPageShown = () => appPages.page() === 'build' && /^build:(?:gear|flasks)$/.test(appPlace) && seenNow();
// The place of a copied item that is worn, with that page on screen and no capture: { place, ask }. place null: an ordinary copy. ask: the place a
// second copy saves it in (src/wornCapture.js wornPlace). pageAsked: the ask of the copy before.
let pageAsked = null;
function gearPagePlace(item) {
  const n = onePlays.now();
  return !capture && item && !item.gem && n >= 0 && n === whoShown() && !plays.other && gearPageShown() ? wornLib.wornPlace(charOf(n), item, Object.assign(copyCtx(n, item), { asked: pageAsked })) : { place: null, ask: null };
}
// The small card on the game screen for a saved or refused copy.
const SAVED_MS = 2000, REFUSED_MS = 4000;
const gearCard = (name, line, ms, asks) => showNoItem(name, line, ms, true, asks);
// An ordinary copy. Returns what the item card shows: { rule, kind, ask, changes: [{ slot, label, text, sure }] } or null.
function wornItem(item) {
  const n = onePlays.now();
  if (n < 0) return null;
  if (plays.other) return { rule: null, kind: character.slotKind(item, BUILDS[n], liveStage(n)), ask: false, changes: [] };
  // A copy of a weapon that is saved in a place that is none for it at this stage.
  const old = charOf(n), fitted = item.note ? old : character.fitHands(old, BUILDS[n], liveStage(n), item);
  if (fitted !== old) { setChar(n, fitted); saveState(); pushAll(); send(n, 'toast', { text: handName(n, character.HANDS.find((k) => fitted.slots[k] && !old.slots[k])) + ': ' + item.name + '.' }); }
  const { place, ask, choose } = gearPagePlace(item);
  pageAsked = ask ? { text: item.raw, place: ask, at: Date.now() } : null;
  const r = wornLib.onItem(wornTracks[n] || wornLib.newTrack(), charOf(n), item, Object.assign(copyCtx(n, item), { live: true, place }));
  wornTracks[n] = r.track;
  if (r.rule) { setChar(n, r.character); recap.upgrades += r.changes.length; saveState(); pushAll(); }
  if (r.changes.length) send(n, 'toast', { text: (r.rule === 'note' ? 'Seen with a sale note, taken off again. ' : 'Saved as worn. ') + r.changes.map((x) => x.text + (x.sure ? '' : ' (likely)')).join('. ') });
  if (place) { const x = r.changes.find((c) => c.slot === place); gearCard(handName(n, place) + ' saved', item.name + (x && x.from ? ' in place of ' + x.from + '.' : x ? '.' : '. The same item as before.'), SAVED_MS); }
  else if (ask) gearCard(item.name, 'This zone has loot on the ground. Not saved. Copy it again to save it as ' + handName(n, ask) + '.', REFUSED_MS);
  else if (choose) gearCard(item.name, 'It fits both weapon sets. Not saved. Press the button of its set in the app.', REFUSED_MS);
  return { rule: r.rule, kind: r.kind, ask: r.ask, changes: r.changes.map((x) => ({ slot: x.slot, label: x.label, text: x.text, sure: x.sure })) };
}
const playsOrFirst = () => Math.max(0, onePlays.now()); // the player in the game, the first one with two people on one screen
const handName = (i, place) => character.labelOf(place, BUILDS[i], liveStage(i));
function wornView(i) {
  const c = charOf(i), b = BUILDS[i], stage = liveStage(i);
  return { slots: character.slotStates(c, BUILDS[i], stage), changes: c.changes.map((x) => ({ at: x.at, slot: x.slot, label: x.label, from: x.from, to: x.to, source: x.source, sure: x.sure })), settings: character.settingsOf(c, b, stage), capturedAt: c.capturedAt };
}

// ---------- gear capture ----------
// While on, a copy of a worn item with Ctrl+C or Ctrl+D is saved for one player with no price check (wornCapture.placeIn). Every other copy is
// an ordinary one. Ends when every slot is read, 10 minutes after the last copy of an item, or 20 minutes after the last saved one. The gear page on
// screen takes the place of the copies: it holds a capture open for the 20 minutes.
// Each copy, the start and the end give a small card on the game screen and the start, the end and a refused copy a line in the program log.
let capture = null; // { i, last, guide, one, at } guide: src/wornCapture.js newCapture. at: the start
const IDLE_MS = 600000, LONGEST_MS = 1200000, STEP_MS = 5000;
const COPY_KEYS = 'Ctrl+C or Ctrl+D';
// open: it asks only for the places that are not read. slot: it asks for this place alone. from: the button, for the log.
function captureStart(i, open, slot, from) {
  syncJewels(i);
  let charms = null;
  try { charms = (gearPlan.summaryOf(needsFor(i)) || {}).charmSlots; } catch (_) {}
  const all = wornLib.newCapture(BUILDS[i], Date.now(), charOf(i), { open: open === true && !slot, charms, phase: liveStage(i) }), guide = slot ? wornLib.oneSlot(all, slot) : all;
  if (!guide) {
    exitLog('gear capture: not started (' + (from || 'page') + '), the build has no place ' + slot);
    pushAll();
    send(i, 'toast', { text: 'Capture not started. The build has no place for ' + handName(i, slot) + ' now.' });
    return;
  }
  if (capture) exitLog('gear capture ended: a new one starts. ' + captureSaved());
  capture = { i, last: Date.now(), guide, one: !!slot, at: Date.now() };
  exitLog('gear capture started (' + (from || 'page') + '), ' + guide.slots.length + (guide.slots.length === 1 ? ' place' : ' places'));
  if (!priceOn()) startPriceWatch();
  pushAll();
  const who = visibleCount() > 1 ? ' for ' + BUILDS[i].label : '', first = captureView(i).hint, how = (first ? first + ' ' : '') + 'Hover ' + (slot ? 'the worn item (' + captureView(i).nextLabel + ')' : 'each worn item') + ' and press ' + COPY_KEYS + '.';
  send(i, 'toast', { text: 'Capture on' + who + '. ' + how });
  gearCard('Gear capture on' + who, how + (slot ? '' : ' Places: ' + guide.slots.length + '. Next: ' + captureView(i).nextLabel + '.'), STEP_MS);
}
const captureSaved = () => (capture.guide ? wornLib.endCapture(capture.guide, charOf(capture.i), Date.now()).lines[0] : '');
function captureView(i) {
  if (!capture || !capture.guide || !BUILDS[capture.i]) return null;
  const v = wornLib.captureView(capture.guide, charOf(capture.i));
  return Object.assign(v, { mine: capture.i === i, who: BUILDS[capture.i].label, saved: v.read, need: v.of });
}
// After a full scan: each player with an empty gear slot gets a capture, one after the other.
let captureQueue = []; // players whose capture comes next
let captureCopy = { text: '', at: 0 }; // the last copy a capture took: the clipboard watcher can report it after the capture ended
function gearStale(i) { return character.slotStates(charOf(i), BUILDS[i], liveStage(i)).some((x) => x.state === 'missing' && !['charm', 'life', 'mana', 'weapon3', 'weaponExtra', 'jewel'].includes(x.kind)); }
function startGearCaptureIfNeeded() {
  if (capture || plays.other) return;
  captureQueue = [];
  const n = onePlays.now();
  for (let i = 0; i < visibleCount(); i++) if ((n < 0 || i === n) && gearStale(i)) captureQueue.push(i);
  nextCapture();
}
function nextCapture() { const k = captureQueue.shift(); if (k != null && BUILDS[k] && !capture) captureStart(k, true, '', 'after a scan'); }
// With every needed slot read or skipped the next player follows. end: true when nobody follows: the build or the number of
// players changes. twice: false or true for a press on the button. true: it stands where the start button was, so the second press of a double
// click does not end the capture.
function captureStop(msg = 'Gear capture stopped.', end, twice) {
  if (end) captureQueue = [];
  if (!capture) return;
  if (twice && Date.now() - capture.at < 600) { exitLog('gear capture: a second press right after the start was left out'); return; }
  const { i, guide, one } = capture, complete = !end && !!guide && !!BUILDS[i] && wornLib.captureView(guide, charOf(i)).complete;
  capture = null;
  if (!priceOn()) stopPriceWatch();
  let lines = [], left = [];
  if (guide && BUILDS[i]) { const r = wornLib.endCapture(guide, charOf(i), Date.now()); setChar(i, r.character); lines = r.lines; left = r.open; }
  exitLog('gear capture ended' + (twice != null ? ' (button)' : '') + ': ' + msg + ' ' + lines.join(' '));
  const [title, ...why] = msg.split(/\. /), more = left.length - 4;
  gearCard(title.replace(/\.$/, ''), why.map((t) => t.replace(/\.?$/, '. ')).join('') + lines.join(' ') + (left.length ? ' Open: ' + left.slice(0, 4).join(', ') + (more > 0 ? ' and ' + more + ' more' : '') + '.' : ''), STEP_MS);
  if (complete) setTimeout(nextCapture, 1500); else captureQueue = [];
  pushAll();
  send(i, 'toast', { text: [msg].concat(lines, complete && !one ? 'Next: open the character panel and scan the screen.' : []).filter(Boolean).map((t) => t.replace(/\.?$/, '.')).join(' '), ms: 12000 });
}
// The Skip and Read again buttons of a slot.
function captureSlot(what, slot) {
  if (!capture || !capture.guide) return;
  capture.guide = what === 'skip' ? wornLib.skipSlot(capture.guide, slot) : wornLib.rereadSlot(capture.guide, slot);
  capture.last = Date.now();
  pushAll();
  send(capture.i, 'toast', { text: capture.guide.message });
}
// True when a capture runs and this copy is one of the worn items it asks for, or the player has to say its weapon set.
function captureTakes(text) {
  if (!capture || !capture.guide) return !!capture;
  const item = engine.parseItem(text);
  if (!item || item.gem) return false;
  const p = wornLib.placeIn(capture.guide, charOf(capture.i), item, copyCtx(capture.i, item));
  return !!(p.place || p.choose);
}
// The question for the weapon set of a copied item: one button for each set, on the card and on the page.
const ASK_SET_MS = 15000;
function askSet() {
  const i = capture.i, q = captureView(i).question;
  exitLog('gear capture: ' + q.name + ' fits both weapon sets. The card asks for the set');
  gearCard(q.name, q.text, ASK_SET_MS, q.places.map((x, k) => ({ kind: k ? 'two' : 'one', label: 'Weapon set ' + x.set, slot: x.slot })));
  pushAll();
  send(i, 'toast', { text: q.name + '. ' + q.text, acts: q.places.map((x) => ({ type: 'captureSet', label: 'Weapon set ' + x.set, slot: x.slot })), ms: ASK_SET_MS });
}
function askPressed(kind, by) {
  const x = (cardAsks || []).find((a) => a.kind === kind);
  exitLog('price window: ' + (x ? x.label : 'a button') + ' clicked (' + by + ')');
  if (x) captureSet(x.slot);
}
// The answer: the item is saved in this place.
function captureSet(slot) {
  const r = capture && capture.guide ? wornLib.chooseSet(capture.guide, charOf(capture.i), slot, Date.now()) : null;
  if (!r) return;
  const text = capture.guide.choose.item.raw;
  capture.guide = r.cap;
  captureTook(r, text);
}
// Returns true when the copy is saved or its weapon set is asked for. Every copy renews the idle time.
function captureItem(item) {
  const i = capture.i, r = wornLib.onCopy(capture.guide, charOf(i), item, copyCtx(i, item));
  capture.guide = r.cap;
  capture.last = Date.now();
  if (r.choose) { askSet(); return true; }
  if (!r.saved) {
    exitLog('gear capture: ' + item.name + ' not saved. ' + r.say);
    gearCard(item.name, r.say, REFUSED_MS);
    pushAll();
    send(i, 'toast', { text: r.message });
    return false;
  }
  captureTook(r, lastClip);
  return true;
}
// A saved item: the record, the card and the page.
function captureTook(r, text) {
  const i = capture.i;
  captureCopy = { text, at: Date.now() };
  capture.last = Date.now();
  setChar(i, r.character);
  if (r.change) recap.upgrades++;
  saveState();
  if (r.done) { captureStop('Gear capture complete.'); return; }
  gearCard(handName(i, r.saved) + ' saved', r.say, r.step ? STEP_MS : SAVED_MS);
  pushAll();
  send(i, 'toast', { text: r.message });
}
setInterval(() => {
  if (!capture || !capture.guide) return;
  if (Date.now() - capture.guide.savedAt > LONGEST_MS) { captureStop('Gear capture ended. No item was saved for 20 minutes.'); return; }
  if (gearPageShown()) capture.last = Date.now();
  else if (Date.now() - capture.last > IDLE_MS) captureStop('Gear capture ended. No item was copied for 10 minutes.');
}, 10000);

function readClipboardInner(manual, given) {
  let text = given;
  if (text == null) { try { text = clipboard.readText() || ''; } catch (_) { text = ''; } }
  // The copy was rated a moment ago by the clipboard watcher: the key press shows that result again.
  if (manual && text && text === lastClip && Date.now() - itemClipAt < 5000) { BUILDS.forEach((_, i) => send(i, 'item')); return; }
  // The clipboard holds no new item, so this press asks for a screen scan.
  const item = text ? engine.parseItem(text) : null;
  if (!item || (manual && text === lastClip)) {
    if (manual) scanGems();
    return;
  }
  lastClip = text;
  if (item.gem) onGemCopied(item);
  const worn = capture && !item.gem && captureItem(item) ? null : wornItem(item);
  lastItem = item;
  const results = BUILDS.map((b, i) => judgeItem(item, i));
  try {
    const r0 = results[playsOrFirst()] || {};
    cap().item(text, [item.itemClass, item.rarity, r0.slotLabel ? 'slot ' + r0.slotLabel : '', r0.verdict ? 'overlay verdict ' + r0.verdict : ''].filter(Boolean).join(' | '));
  } catch (_) { /* the log is not written */ }
  lastEval = { at: Date.now(), name: item.name, base: item.base, rarity: item.rarity, itemClass: item.itemClass, results, worn };
  BUILDS.forEach((_, i) => send(i, 'item'));
  cardJudged();
  askWorn(item, playsOrFirst(), results[playsOrFirst()], worn, text);
}
// A copy with Ctrl+C that no rule could place: the message of the main window has the button that saves it as worn. A copy of the price
// check key is a question for the price. i: the player in the game. pid: the button saves for that one, whichever is on the page.
function askWorn(item, i, r, worn, text) {
  if (!worn || !worn.ask || !r || !r.place || r.isWorn || (text === keyCopy.text && Date.now() - keyCopy.at < 3000)) return;
  // A weapon with more than one place: one button for each.
  if (r.places && character.HANDS.includes(r.place)) { send(i, 'toast', { text: item.name + ' copied. Wearing this in:', acts: r.places.map((x) => ({ type: 'equip', pid: i, label: x.label + ', ' + (x.name || 'empty'), slot: x.slot, name: item.name })), ms: 12000 }); return; }
  const old = charOf(i).slots[r.place];
  send(i, 'toast', { text: item.name + ' copied. ' + handName(i, r.place) + ' now: ' + (old ? old.name : 'nothing saved') + '.', act: { type: 'equip', pid: i, label: 'Wearing this', slot: r.place, name: item.name }, ms: 12000 });
}

// ---------- events of the game log ----------
// The class of a level line fits the build. A guide without a class fits none: its player needs a typed name. A page stored before has '.' there.
const namesClass = (b) => !!b.classMatch && b.classMatch !== '.';
// The name counts from its start and as whole words: "Witch" is no "Witchhunter", "Lich" is no "Abyssal Lich". A finished build has the first word only.
const classFits = (b, cls) => namesClass(b) && new RegExp('^(?:' + b.classMatch + ')\\b', 'i').test(String(cls).trim());
// A saved name that is only the class or ascendancy name ("Duelist") counts as no name: the log then binds the real one.
function nameUnset(p, b) {
  if (!p.charName) return true;
  if (!namesClass(b)) return false;
  try { return new RegExp('^(?:' + b.classMatch + ')$', 'i').test(p.charName.trim()); } catch (_) { return false; }
}
// The name the log uses for this player: the saved name, or the followed character while the saved name has no level line.
function logName(p) { return (p.follow && !p.nameSeen ? p.follow : p.charName) || ''; }
function setCharName(p, value) {
  const v = String(value || '').trim();
  if (v === p.charName) return;
  p.charName = v; delete p.nameSeen; delete p.follow; delete p.follows; delete p.before;
  const level = p.level;
  if (v && takeFromLog(state.players.indexOf(p), { level: true })) { syncJewels(state.players.indexOf(p)); mapsLevel(level, p.level); }
}
// A level line of a name that is not saved, while the player has no saved name that the log knows. The game log has the level lines of the
// party too, so the class alone is not enough:
//   a name that joined or left the area is another player. With two players it can be the second one.
//   a name that is followed stays. A character of level 2 or lower takes its place when no player had a level line since the login, a name
//   that was followed before comes back, and in a read of the whole log the name with more level lines counts.
const lastLevels = new Map(), levelLines = new Map(); // name in lower case -> its last level, the number of its level lines
let wholeLog = false; // the first read takes the whole log
const partyName = (ev) => setupCountNow() === 1 && plays.party.has(ev.name.toLowerCase());
// While a character is followed only a new line binds a name. The lines that are read again are of older characters too. A read of the whole
// log for one player binds none: the character with the most level lines is followed.
const isFollowed = (ev, p) => [p.follow].concat(p.follows || []).some((n) => !!n && n.toLowerCase() === ev.name.toLowerCase());
const canBind = (ev, b, p) => nameUnset(p, b) && (classFits(b, ev.cls) || isFollowed(ev, p)) && !partyName(ev) && (ev.fresh || (!p.follow && !(wholeLog && ev.backfill && setupCountNow() === 1)));
function canFollow(ev, b, p) {
  if (p.nameSeen || partyName(ev)) return false;
  const who = ev.name.toLowerCase(), now = (p.follow || '').toLowerCase(), whole = wholeLog && ev.backfill, lines = (n) => levelLines.get(n) || 0;
  if (now === who || (p.follows || []).some((n) => n.toLowerCase() === who)) return true; // its ascendancy can be another one than that of the guide
  if (!classFits(b, ev.cls) && !(whole && setupCountNow() === 1 && ((TREE_INDEX.ascClass || {})[ev.cls] || ev.cls) === b.className)) return false;
  return !now || (ev.level <= 2 && !plays.own) || (whole && lines(who) > lines(now));
}
// A character of level 2 or lower where a higher one was: the old character is deleted, or another one is played now. The passives of the old
// one do not count for it. Lines that an earlier run has read (no ev.fresh) changed the saved state then. before: a place for the old state.
function newCharacter(i, ev, was, before) {
  const known = ev.fresh ? state.players[i].level : was;
  if (!(ev.level <= 2 && known > 2)) return;
  const p = state.players[i];
  if (before) Object.assign(before, { taken: [...tracker.taken[i]], asc: [...tracker.asc[i]], ascIds: [...tracker.ascIds[i]], quests: [...questAuto], since: [] });
  for (const set of [tracker.taken, tracker.asc, tracker.ascIds]) if (set && set[i]) set[i].clear();
  p.savedPassives = []; p.savedAsc = []; p.savedAscIds = [];
  delete p.ownStage; if (BUILDS[i]) withStage(i, BUILDS[i]);
  if (onePlays.now() === i) { questAuto.clear(); state.questAutoSaved = []; }
  exitLog('level ' + ev.level + ' after ' + known + ': a new character, the passives start empty');
}
// One player: the passives and ascendancy points come from the game log, by the name of the character. The lines of the log name no
// character, and the tree reader (src/treeMaps.js) sorts them by the logins. This is done at each start, at each login, and when another
// character is followed, a name is typed or another guide is loaded. A log that does not have the character from level 2 on changes nothing.
const refill = new Set(); // players whose passives are read again
function refillNow() { for (const i of [...refill]) { refill.delete(i); takeFromLog(i); } }
// pick: with no name the character of the guide's class with the most level lines is followed, until a level line binds a name.
// level: its level is taken over too. Returns true when the character was read.
function takeFromLog(i, { pick, level } = {}) {
  const p = state.players[i], b = BUILDS[i];
  if (!p || !b || !logStatus.ok) return false;
  try {
    readTreeLog();
    if (treesBehind()) { refill.add(i); return false; } // the log is held: the next login or level line reads it
    const base = TREE_INDEX.ascClass || {}, name = nameUnset(p, b) && !p.follow ? '' : logName(p).toLowerCase(), all = [...treeState.levels.values()].filter((x) => x.first <= 2);
    const own = name ? all.find((x) => x.name.toLowerCase() === name)
      : pick ? all.filter((x) => (base[x.cls] || x.cls) === b.className && !treeState.party.has(x.name) && !/ \(/.test(x.name)).sort((x, y) => y.n - x.n)[0] : null; // 'Name (90)' is a deleted character
    if (!own) return false;
    const log = logState(own.name), trees = treeMaps.buildTrees({ state: log, name: own.name, className: treeMaps.characterClass(own.cls, b) }).trees;
    const ids = (key) => ((trees.find((t) => t.key === key) || {}).nodes || []).filter((n) => n.t && n.k !== 'start').map((n) => +n.id), asc = ids('ascendancy');
    tracker.taken[i] = new Set(ids('passive'));
    tracker.ascIds[i] = new Set(asc);
    tracker.asc[i] = new Set(asc.map((n) => tracker.nameOf(n, b.ascendancy)).filter(Boolean));
    questsFromLog(i, log, own.name);
    noUndo();
    if (!name) p.follow = own.name;
    else if (p.charName.toLowerCase() === name) { p.nameSeen = true; delete p.follow; }
    if (level) { // a stage picked by hand stays while the level is in the same stage
      if (engine.phaseFor(b, own.level) !== engine.phaseFor(b, p.level)) delete p.view;
      p.level = own.level;
    }
    return true;
  } catch (e) { exitLog('passives of the character not read ' + ((e && e.stack) || e)); return false; }
}
// The state of the log for the trees of one character. The tree reader takes a name whose first level line is above 2 for a party member. A
// name with two level lines in a login that has none of this character, and with no line that it joined or left, is another character of
// the user (levelOf): its passives do not count for this one.
function logState(name) {
  const st = treeState, who = name.toLowerCase(), other = new Set();
  for (const part of st.parts) {
    const here = [...part.names];
    if (!here.some(([n]) => n.toLowerCase() === who)) for (const [n, x] of here) if (x.n > 1 && !st.party.has(n) && (st.levels.get(n) || {}).first > 2) other.add(n);
  }
  if (!other.size) return st;
  return Object.assign({}, st, { levels: new Map([...st.levels].map(([n, c]) => [n, other.has(n) ? Object.assign({}, c, { first: 2 }) : c])), stale: true });
}
// The ids of the ascendancy points of a player with no saved list (saved before 2026-12-27, or with no game log): from the
// log, by the name of the character. The passives stay as they are saved: a second read of the whole log for them would add
// the nodes of an older character.
function fillAscIds(i) {
  const p = state.players[i], b = BUILDS[i], name = p ? logName(p).toLowerCase() : '';
  if (!p || p.savedAscIds || !name || !logStatus.ok) return;
  try {
    readTreeLog();
    const own = [...treeState.levels.values()].find((x) => x.name.toLowerCase() === name);
    if (!own) return;
    const asc = treeMaps.buildTrees({ state: logState(own.name), name: own.name, className: treeMaps.characterClass(own.cls, b) }).trees.find((t) => t.key === 'ascendancy');
    for (const n of asc ? asc.nodes : []) if (n.t && n.k !== 'start') tracker.ascIds[i].add(+n.id);
  } catch (e) { exitLog('ascendancy points not read ' + ((e && e.stack) || e)); }
}
// What happens at each event of the log (src/main/logEvents.js).
const notNew = (ev) => !!ev.backfill && (!ev.fresh || wholeLog); // the line says nothing about the character that plays now
const { bindAndLevel, listen } = makeLogEvents({
  tracker, watcher, session, plays, refill, lastLevels, levelLines, state: () => state, builds: () => BUILDS, bringBack, canBind, canFollow, logName, readBefore, levelOf, newCharacter, stageMoved, refillNow,
  saveState: () => saveState(), pushAll: () => pushAll(), pushTrees: () => pushTrees(), mapsLevel: (was, level) => mapsLevel(was, level), send, questZone, whenOurs, passiveSeen, newLogin, partyLine,
  playsNow: (i, ev) => onePlays.level(i, notNew(ev)), areaSeen: (ev) => onePlays.area(ev.level, ev.id, notNew(ev)), refillAll: () => { if (onePlays.now() < 0) return; readBothFromLog(); },
  setZone: (name) => { zone = name; }, nodeSeen: () => { nodesSeen++; }, tracking: () => trackingLive, ours: () => { trackingLive = true; }, setStatus: (s) => { logStatus = s; if (!s.ok) exitLog('game log not read: ' + [s.error || 'no file', s.path].filter(Boolean).join(', ')); },
  firstReadDone: () => {
    logRead = true;
    wholeLog = false;
    onePlays.read();
    if (onePlays.now() >= 0) readBothFromLog();
    BUILDS.forEach((_, i) => fillAscIds(i));
    try { takeBackPanels(); } catch (e) { exitLog('scans of another character not taken back ' + ((e && e.stack) || e)); }
  }
});
// Scans that an earlier version saved for the wrong one of two characters (src/panelWho.js). Once: the panel figures of that time are those of the
// last panel of the right character again, and each piece of gear saved in that time goes back to the one before.
function takeBackPanels() {
  if (state.panelsChecked) return;
  state.panelsChecked = 1;
  if (BUILDS.length < 2) return;
  const read = (name) => { try { return fs.readFileSync(path.join(captureDir(), name), 'utf8'); } catch (_) { return ''; } }, scans = read('scans.log');
  // The figures of a panel in the log, for the player it belongs to.
  const again = (i, scan) => {
    const p = state.players[i], sheet = screenRead.readCharSheet(scan.text), at = (p.sheet || {}).at;
    if (sheet) scanSheet(i, sheet, screenRead.readHud(scan.text, { level: p.level }));
    if (p.sheet && p.sheet.at !== at) p.sheet.at = scan.at;
  };
  for (const t of panelWho.wrongTimes({ exit: read('exit.log'), scans, builds: BUILDS.slice(0, 2) })) {
    const p = state.players[t.i], then = (at) => at >= t.from && at <= t.to, done = [];
    for (const x of (charOf(t.i).changes || []).filter((c) => then(c.at))) { setChar(t.i, character.undo(charOf(t.i), x.slot, Date.now()).character); done.push(x.label + ': ' + (x.from || 'nothing') + ' is back'); }
    if (p.sheet && then(p.sheet.at)) {
      const good = panelWho.lastGood(scans, BUILDS[t.i], t.from);
      delete p.sheet;
      if (good) again(t.i, good);
      done.push('panel figures' + (p.sheet ? ', those of ' + new Date(good.at).toISOString() + ' are back' : ''));
    }
    for (const k of ['spirit', 'supportCap', 'treePoints']) if (p[k] && then(p[k].at)) { delete p[k]; done.push(k); }
    if (t.to === Infinity && onePlays.now() === t.i) onePlays.level(t.own); // that character is still in the game
    const own = state.players[t.own], last = panelWho.lastGood(scans, BUILDS[t.own], Infinity);
    if (last && last.at >= t.from && last.at <= t.to && last.at > ((own.sheet || {}).at || 0) && panelWho.panelOf(last.text).level === own.level) { again(t.own, last); exitLog('player ' + (t.own + 1) + ': panel figures of ' + new Date(last.at).toISOString()); }
    if (done.length) exitLog('player ' + (t.i + 1) + ': scans of another character taken back: ' + done.join('; '));
  }
}
function startLog() {
  logRead = false;
  // A name that no level line had yet: the whole log is read once more. The passives of that read are of every character in it, so the
  // saved ones stay and takeFromLog reads those of the character.
  const rebind = state.players.slice(0, setupCountNow()).some((p) => p.charName && !p.nameSeen && !p.follow);
  const keepSaved = rebind && setupCountNow() === 1 && (state.players[0].savedPassives || []).length > 0;
  initWorn();
  watcher.stop();
  watcher.removeAllListeners();
  watcher.log = exitLog;
  lastLevels.clear(); levelLines.clear(); refill.clear();
  walk = questWalk.newWalk();
  if (state.players.slice(0, BUILDS.length).some((p) => p.charName)) trackingLive = true;
  // The saved progress first, then the new lines of the log.
  tracker.setBuilds(BUILDS);
  onePlays.start();
  tracker.reset();
  BUILDS.forEach((_, i) => {
    const p = state.players[i];
    for (const [kind, list] of [['taken', p.savedPassives], ['asc', p.savedAsc], ['ascIds', p.savedAscIds]]) for (const one of list || []) tracker[kind][i].add(one);
  });
  questAuto.clear();
  for (const area of state.questAutoSaved || []) questAuto.add(area);
  progressRead = true;
  BUILDS.forEach((_, i) => syncJewels(i, true));
  resetStats();
  listen(keepSaved);
  treeState = null; treePlan = null;
  // No saved place in the log: it is read from its start, once. Later starts go on from the saved place.
  // A class name saved as the character name never matched a level line: read the whole log once to bind it and set the level.
  wholeLog = rebind || !state.logResume;
  watcher.start(state.logPath, Object.assign({}, state.logResume, wholeLog ? { full: true } : null));
  pushAll();
}

// ---------- actions of the pages ----------
// Every type a page can send is in one table (src/main/actions.js).
const actions = makeActions({
  get state() { return state; }, get gemPick() { return gemPick; }, set gemPick(v) { gemPick = v; },
  BUILDS, THEMES, PAGES: PAGE_LIST, recap, checks, views: appPages, log: exitLog,
  saveState, pushAll, send, updateTray, readKeys, questView, questsOf, setCharName, lastItem: () => lastItem, lastEval: () => lastEval, lastUrl: () => priceLastUrl,
  openSlotSearch, openNextPiece, openStepSearch, pushTrees, captureStart, captureStop, captureSlot, captureSet, setPlace: (at) => { appPlace = at; }, charOf, setChar, liveStage, stageMoved, guideSetting, setOwnStage, openFlaskSearch, markGem: (i, name) => markGem(i, name, gemPick && gemPick.name === name ? gemPick.copy : null), scanGems: (from) => scanGems(from), readClipboard: () => readClipboardOnce(true),
  // The copied item against the worn gear of now, for both players.
  judgeAgain: () => { lastEval = Object.assign({}, lastEval, { results: BUILDS.map((b, i) => judgeItem(lastItem, i)) }); BUILDS.forEach((_, i) => send(i, 'item')); },
  setPlayer: (i) => { show(i); onePlays.shown(i); saveState(); pushAll(); }, setBeside, playsNow: (i) => { onePlays.level(i); pushAll(); }, openTree, reloadPage, toggleCraft, toggleTrees, closeWindow: () => closeToTray(), closeStay: () => endNote(), quit: () => app.quit(),
  priceOn, setPriceOn, copyKeyOn, setCopyKey, stashOn, setStashOn, sellOn, setSellOn, showCheck: (id, on) => { openCheckId = !on && checks.idOf(openCheckId) === id ? 0 : id; appPush.dirty('prices'); }, tickOf: (i, key) => appSections.tickOf(i, key),
  findChecks: (o) => { Object.assign(checkFilter, o); appPush.dirty('prices'); }, ownListings, waitKey,
  findIndex: (t) => { listingIndex.find(t); appPush.dirty('prices'); }, // listing index 14
  craftTake: (c) => craftTake(c.text, { measured: c.est || 0, measuredAt: c.at }), refreshTable: (key) => { if (key !== 'stacks') refreshUniques(true); if (key !== 'uniques') refreshStacks(true); appPush.dirty('prices', 'faults'); },
  zoom: () => { zoomApp(); zoomTools(); }, setKey, canSetKey: (id) => KEYS_SET.includes(id), openCraftTab, setPriceRun: (on) => { craftApp().act({ type: 'setting', key: 'autoMeasure', value: on }); pushAll(); }, moveDashNext, startLog,
  writeFilter: (manual) => writeFilter(manual), refreshGuides, changeBuild, pickBuild: (i, id) => pickBuild(i, id), openSetup: () => openSetup(), setPlayerCount, checkForUpdate, installUpdate, autoLook, updateTray, restartNow,
  openExternal: (u) => shell.openExternal(u), exactUrl, logSearch, openCapture: () => shell.openPath(captureDir()), copyText
});
onApp('action', (_e, a) => actions.run(a));
// Upgrade finder: a search of the trade site for this slot, opened in the browser. It keeps what the
// worn piece gives that the character needs and asks for the guide's other stats (gearPlan.search). idx: the place of a ring.
// needs: needsFor(i), when the caller has it. Returns null when the search cannot be made.
// asked: what the row of the place names (gearPlan.askedIn), when the caller has it.
function slotSearch(i, slot, idx, needs, asked) {
  const p = state.players[i], b = BUILDS[i], ph = liveStage(i), c = charOf(i);
  const at = MANY.includes(slot) ? placesIn(i, slot).indexOf(idx) : idx;
  // The further places of the other weapon set. open: a ring place of the guide with nothing saved.
  const further = ['weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b'].includes(slot), worn = further ? [character.itemOf(c.slots[slot])] : gearPlan.listOf((p.equipped || {})[slot]), open = slot === 'ring' && at < 0 && !!stageGear.placesOf(b, ph);
  try { return gearPlan.search({ league: uiState().league, build: b, phase: ph, slot, idx, asked: asked || gearPlan.askedIn(gearView(i).plan, slot, idx, resFix(i, true)), level: p.level, worn: open ? null : worn[at] || worn[0] || null, needs: needs || needsFor(i) }); } catch (e) { exitLog('gear search failed ' + ((e && e.stack) || e)); return null; }
}
// The log line of a Search button of the main window, with its page.
function logSearch(ok, name) { exitLog('main window: Search clicked (' + appPages.page() + ')' + (ok ? '' : ', no search link') + (name ? ': ' + name : '')); }
// Opens the address of a search in the browser and says which one. Only an address of the trade site opens. The page shows what the search asks for.
function openSearch(i, s, name) {
  const ok = !!s && isSearch(s.url);
  logSearch(ok, name);
  if (ok) Promise.resolve(shell.openExternal(s.url)).catch((e) => exitLog('the browser did not open: ' + ((e && e.message) || e)));
  send(i, 'toast', { text: ok ? 'Search opened: ' + name + '.' + (s.none ? ' ' + s.none + '.' : '') : 'No search for this slot.' });
}
function openSlotSearch(i, slot, idx) { openSearch(i, slotSearch(i, slot, idx), (MANY.includes(slot) && character.LABEL[slot + (idx + 1)]) || handName(i, character.rowPlace(slot, character.slotStates(charOf(i), BUILDS[i], liveStage(i))))); }
// The button "Find next piece of gear": the slot with the largest estimated gain that was not searched yet, and its search. p.nextPiece: { max, cur, done }.
// wide: the last slot again with a wider search, for an empty page.
function nextOf(i, step, wide) {
  const p = state.players[i], b = BUILDS[i], own = p.nextPiece || {}, needs = needsFor(i), G = gearView(i), o = { league: uiState().league, build: b, phase: liveStage(i), level: p.level, needs, max: own.max || nextPiece.START.max, cur: own.cur || nextPiece.START.cur, table: loadStackTable() };
  const itemOf = (r) => { const l = gearPlan.listOf((p.equipped || {})[r.slot]); return (r.slot === 'ring' ? l[placesIn(i, 'ring').indexOf(r.idx)] : l[0]) || null; };
  const { list, stay } = nextPiece.look(Object.assign({ rows: G.rows.map((r) => Object.assign({}, r, { item: r.name ? itemOf(r) : null })) }, o)), n = nextPiece.next(list, own.done, p.level), x = wide ? list.find((y) => y.key === own.key) : n.at;
  // The slot of the last search: its place, and the piece that was saved in it since.
  const sought = own.key && (own.done || {})[own.key], row = sought && G.rows.find((r) => r.slot + ':' + (r.idx || 0) === own.key.replace(/:u$/, '')), now = (row && row.name) || '';
  const last = row ? { last: own.last || '', place: MANY.includes(row.slot) ? row.slot + ((row.idx || 0) + 1) : character.rowPlace(row.slot, character.slotStates(charOf(i), b, liveStage(i))), got: now && now !== sought.worn ? now : '' } : { last: (own.key && own.last) || '', place: '', got: '' };
  if (!x) return Object.assign({ max: o.max, cur: o.cur, at: null, stay }, last);
  const s = x.unique ? nextPiece.priced(slotSearch(i, x.slot, x.idx, needs), o) : nextPiece.search(Object.assign({ row: x.row, wide }, o));
  if (step && s && !wide) {
    const done = n.again ? {} : Object.assign({}, own.done);
    done[x.key] = { worn: x.worn, level: p.level || 0 };
    p.nextPiece = Object.assign({}, own, { done, key: x.key, wide: !x.unique && nextPiece.search(Object.assign({ row: x.row, wide: true }, o)).url !== s.url, last: x.label + (x.unique ? ', ' + x.unique : '') });
  }
  return Object.assign(last, { max: o.max, cur: o.cur, at: { label: x.label, worn: x.worn, unique: x.unique || '' }, left: n.again ? list.length : n.left, of: list.length, wider: !!own.wide && list.some((y) => y.key === own.key), stay, asks: (s && s.asks) || [], warn: (s && s.warn) || '', search: s });
}
function nextView(i) { try { const x = nextOf(i); delete x.search; return x; } catch (e) { exitLog('next piece failed ' + ((e && e.stack) || e)); return null; } }
function openNextPiece(i, wide) {
  let x = null; try { x = nextOf(i, true, !!wide); } catch (e) { exitLog('next piece failed ' + ((e && e.stack) || e)); }
  openSearch(i, x && x.search, x && x.at ? x.at.label + (x.at.unique ? ', ' + x.at.unique : '') : '');
}
// The search of a goal step, from data/gear-goals.json. id: one of the items to pick from.
function openStepSearch(i, key, id) {
  const p = state.players[i], b = BUILDS[i], phase = liveStage(i);
  let needs = null;
  try { needs = needsFor(i); } catch (e) { exitLog('gear needs failed ' + ((e && e.message) || e)); }
  const s = gearPlan.stepSearch({ league: uiState().league, build: b, key, id, table: loadStackTable(), phase, level: p.level, equipped: p.equipped || {}, other: character.otherSet(charOf(i)), needs });
  openSearch(i, s, s ? s.text : '');
}

// The search buttons of the charm and flask section: a.slot (a row), a.effect (an effect) or a.guide (a charm or flask of the stage on the page). The program sends no search.
function openFlaskSearch(i, a) {
  if (a.guide) {
    const c = flaskCtx(i), s = flaskPlan.guideSearch(BUILDS[i].phases[c.view == null ? c.live : c.view], String(a.guide), c);
    return openSearch(i, s, s ? s.label : '');
  }
  const v = flasksView(i);
  const x = v && (a.slot ? v.rows.find((r) => r.slot === String(a.slot)) : v.effects.find((e) => e.key === String(a.effect)));
  openSearch(i, x && x.search, x ? x.label : '');
}

// ---------- tray ----------
// ---------- updates ----------
// failed: the last install failed and the Settings page, which shows error, was not opened since. none: there is no public release.
// still: until then the file watch starts no restart, the files of a failed install are put back.
// wait: what the automatic install waits for ('play', 'use' or what runs). tried: { version, text }, the version whose install failed in this run.
const updateStatus = { current: app.getVersion(), available: null, busy: false, error: null, checkedAt: null, failed: false, none: false, still: 0, wait: '', tried: null };
const gitHub = updater.makeGh({ execFile });
let updateNote = ''; // the last result of a check in the log
// manual: the user asked, so a message says what came of it.
async function checkForUpdate(manual) {
  updateStatus.checking = true;
  if (manual) updateStatus.failed = false; // the message names the result
  pushAll();
  let why = '';
  try {
    const found = await updater.check(webFetch, updateStatus.current, gitHub);
    updateStatus.none = !!(found && found.none);
    updateStatus.available = updateStatus.none ? null : found;
    const note = !found ? '' : found.none ? 'no release found: ' + found.why : 'version ' + found.version + ' found' + (found.gh ? ' through gh' : '');
    if (note && note !== updateNote) exitLog('update: ' + note);
    updateNote = note;
  } catch (e) { why = String((e && e.message) || e); }
  const next = updateStatus.available, again = !!next && !!updateStatus.tried && updateStatus.tried.version === next.version;
  if (!again) updateStatus.failed = false;
  updateStatus.error = again ? updateStatus.tried.text : next ? null : why || null;
  updateStatus.checkedAt = new Date().toISOString();
  updateStatus.checking = false;
  autoLook();
  if (manual) {
    const msg = why ? 'Update check failed: ' + why
      : updateStatus.none ? 'No public release was found.'
      : next ? 'Version ' + next.version + ' is ready. ' + (autoOn() ? 'It installs by itself.' : 'Install it on the Settings page.')
      : 'You have the newest version (' + updateStatus.current + ').';
    BUILDS.forEach((_, i) => send(i, 'toast', { text: msg }));
  }
  updateTray();
  pushAll();
}
// Portable build (one exe): the launcher sets this to its own path. The app itself runs from a temporary folder
// that the launcher removes on exit, so a restart starts the launcher again.
const PORTABLE_EXE = process.env.PORTABLE_EXECUTABLE_FILE || '';
// quiet: the new start shows its window without the focus (argument --after-restart).
// A window that was in the tray stays there (argument --in-tray).
const QUIET_ARG = '--after-restart', TRAY_ARG = '--in-tray';
let quietStart = process.argv.includes(QUIET_ARG);
let hiddenStart = process.argv.includes(TRAY_ARG);
function relaunchApp(quiet) {
  const inTray = quiet && !!dashWin && !dashWin.isDestroyed() && !dashWin.isVisible();
  const args = (PORTABLE_EXE ? [] : process.argv.slice(1)).filter((a) => a !== QUIET_ARG && a !== TRAY_ARG).concat(quiet ? [QUIET_ARG] : [], inTray ? [TRAY_ARG] : []);
  app.relaunch(PORTABLE_EXE ? { execPath: PORTABLE_EXE, args } : { args });
}
// The automatic install. A run from source and the portable build install nothing by themselves.
const canAuto = () => app.isPackaged && !PORTABLE_EXE;
const autoOn = () => canAuto() && state.updateAuto !== false;
// What it waits for. The game in front counts as play at any time, and for 1 minute after it left the front.
function updateHold() {
  const why = gameFront === true || Date.now() - frontEnd < FRONT_STILL ? 'play' : inPlay() || busyNow();
  return why === 'update install' ? (craftCtl ? craftCtl.busy() : '') : why;
}
const autoUpdate = updater.makeAuto({ hold: updateHold, install: () => installUpdate(true), log: exitLog, waits: (why) => { if (updateStatus.wait === why) return; updateStatus.wait = why; pushAll(); } });
function autoLook() { autoUpdate.set(updateStatus.available && autoOn() ? updateStatus.available.version : ''); }
// alone: the automatic install. It ends when the user is back before a file is replaced, and the new start does not take the focus.
// Gives 'done', 'held' or 'failed' (makeAuto in src/updater.js).
async function installUpdate(alone) {
  const info = updateStatus.available, auto = alone === true;
  if (!info || updateStatus.busy) return 'held';
  const fail = (why) => {
    const text = autoOn() ? why.replace(/\.?$/, '.') + ' The next start of the program tries it again.' : why;
    exitLog('update: ' + info.version + ' not installed: ' + why);
    Object.assign(updateStatus, { busy: false, still: Date.now() + 5000, error: text, tried: { version: info.version, text }, failed: appPages.page() !== 'settings' || !seenNow() });
    autoUpdate.failed(info.version);
    pushAll();
    return 'failed';
  };
  if (!app.isPackaged) return fail('Running from source: use git pull instead');
  // A portable build unpacks to a temporary folder on every start, so an update written there is lost.
  if (PORTABLE_EXE) return fail('Portable build: download the new exe from the releases page');
  exitLog('update: installs ' + info.version + (auto ? '' : ', the user pressed the button'));
  Object.assign(updateStatus, { busy: true, error: null, failed: false });
  pushAll();
  try {
    const go = () => !quitting && autoOn() && !updateHold();
    if (await updater.install(webFetch, info, __dirname, { gh: gitHub, go: auto ? go : null }) === false) { updateStatus.busy = false; pushAll(); return 'held'; }
    restartProgram(auto);
    return 'done';
  } catch (e) { return fail(String((e && e.message) || e)); }
}
// The first start with a newer version: one log line, and one message when the window is on screen.
function noteVersion() {
  const was = state.lastVersion, is = app.getVersion();
  if (was === is) return;
  state.lastVersion = is; // no version yet: it is stored with the next save
  if (!was) return;
  saveState();
  if (!updater.newer(is, was)) return;
  exitLog('update: installed, from ' + was + ' to ' + is);
  const tell = () => {
    if (quitting) return;
    if (!BUILDS.length || !seenNow() || !appPush.live()) { setTimeout(tell, 2000); return; }
    BUILDS.forEach((_, i) => send(i, 'toast', { text: 'Updated from ' + was + ' to ' + is + '.' }));
  };
  setTimeout(tell, 1000);
}
// An update line of the tray menu: the Settings page shows what comes of it.
function fromTray(run) { if (dashWin) { showMain(); appPages.go('settings'); } run(); }

function updateTray() {
  if (!tray) return;
  const shown = (fn) => (on) => { fn(on); pushAll(); };
  tray.setContextMenu(Menu.buildFromTemplate(trayItems({
    hotkeys: state.hotkeys, update: updateStatus,
    priceOn: priceOn(), copyKeyOn: copyKeyOn(), setPriceOn: shown(setPriceOn), setCopyKey: shown(setCopyKey),
    toggleVisible: () => (seenNow() ? setVisible(false) : showMain()), toggleTrees, toggleCraft: EDITION.craft ? toggleCraft : null,
    checkUpdate: () => fromTray(() => checkForUpdate(true)), installUpdate: () => fromTray(installUpdate), quit: () => app.quit()
  })));
}

function moveDashNext() {
  if (!dashWin || dashWin.isDestroyed()) return;
  const all = screen.getAllDisplays(), at = all.findIndex((d) => d.id === screen.getDisplayMatching(dashWin.getBounds()).id);
  dashWin.unmaximize();
  dashWin.setBounds(all[(at + 1) % all.length].workArea);
  dashWin.maximize();
}

function makeTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(APP_ICON));
    tray.setToolTip(APP_TITLE);
    tray.on('click', showMain);
    updateTray();
  } catch (e) { exitLog('tray icon not made ' + ((e && e.message) || e)); }
}

app.whenReady().then(() => {
  if (!firstStart) return;
  loadState();
  if (treeError) exitLog('passive tree data not read: ' + treeError);
  loadPageCache();
  rebuildBuilds();
  showLast();
  recentView();
  makeTray();
  if (buildMissing()) readSavedLinks();
  else { buildLayout(); if (BUILDS.length) startLog(); }
  registerHotkeys();
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => { appPages.restore(); pushAll(); movePrice(); });
  setInterval(() => { if (keysLive && hotkeys.retry()) pushAll(); }, 20000); // a key that another program held is free now
  registerHotkeys();
  { const busy = () => priceBusy, daily = () => listingIndex.daily(busy); setTimeout(() => listingIndex.warm(busy).catch((e) => exitLog('listing index: ' + ((e && e.message) || e))), 8000); setTimeout(daily, 60000); setInterval(daily, 3600e3); } // listing index 15
  { const count = () => goneRate.refresh(() => priceBusy); setTimeout(count, 30000); setInterval(count, 3600e3); } // gone rate 8
  { loadPriceEvidence(); loadLimits(); setTimeout(() => { try { firstEstimate.warm(priceStore()); } catch (e) { exitLog('estimate tables: ' + ((e && e.message) || e)); } }, 5000); warmCraft(); startPriceWatch(); startStash(); startSellLog(); setTimeout(refreshUniques, 15000); setInterval(refreshUniques, 3600e3); setTimeout(refreshStacks, 40000); setInterval(refreshStacks, 3600e3); }
  // A craft session of the last run goes on: a copy of its item is read as its next step.
  { try { if (EDITION.craft && loadSession()) craftApp(); } catch (e) { exitLog('craft session not read ' + ((e && e.message) || e)); } }
  // The 12-hour run of the craft targets starts with the overlay when its box is ticked (Craft window, Targets tab).
  if (EDITION.craft && (state.craft || {}).autoMeasure === true) setTimeout(() => { try { craftApp(); } catch (e) { exitLog('craft 12-hour run not started ' + ((e && e.message) || e)); } }, 20000);
  if (!PORTABLE_EXE) watchForUpdates(); // the files of the portable build are a temporary copy
  setTimeout(() => refreshGuides(false), 8000);
  if (state.filterAuto !== false) setTimeout(() => writeFilter(false), 4000);
  noteVersion();
  setTimeout(() => checkForUpdate(false), 10000);
  const SIX_HOURS = 6 * 3600e3;
  setInterval(() => checkForUpdate(false), SIX_HOURS);
  setInterval(() => refreshGuides(false), SIX_HOURS);
  openAgain();
  started = true;
}).catch(startFailed);

// ---------- the guides ----------
// Every page that was read is stored: userData/pages.json, { url: { fetchedAt, page, ranges } }. ranges: see rangesFor.
let PAGES = {};
const guideStatus = { fetchedAt: null, stages: 0, errors: [], busy: false };
const pagesPath = () => path.join(app.getPath('userData'), 'pages.json');
function loadPageCache() {
  PAGES = {};
  try { const j = safeFile.readJson(pagesPath(), (m) => exitLog('build pages: ' + m)); if (j && typeof j === 'object') PAGES = Object.fromEntries(Object.entries(j).filter(([, p]) => p && p.page && typeof p.page === 'object')); }
  catch (e) { if (fs.existsSync(pagesPath())) exitLog('build pages not read: ' + ((e && e.message) || e)); }
}
function savePageCache() { try { safeFile.writeText(pagesPath(), JSON.stringify(PAGES), { keep: 'The stored guides' }); } catch (e) { exitLog('build pages not saved: ' + ((e && e.message) || e)); } }

// shown: the user pressed a button for this page, so it may open in a window on the screen. quiet: one request, no window.
const pageReader = (person) => require('./src/pageFetch').makePageFetch({ net: { fetch: webFetch }, BrowserWindow, person }), shownFetch = pageReader(true), quietFetch = pageReader(false);

// A page that comes without the gems, the passives or the gear it had is not stored: the site changed its form, and the stored guide stays.
// A page with no usable stage is not stored either: it is read again at the next load.
async function fetchPage(url, quiet) {
  const page = await importer.importPage(url, quiet ? quietFetch : shownFetch), old = PAGES[url] && PAGES[url].page, lost = importer.lossOf(old, page);
  if (lost) {
    exitLog('build page not stored, it came without ' + lost + ': ' + url);
    throw new Error((old.name || 'The guide') + ': the page came without ' + lost + '. The stored guide stays in use.');
  }
  if (!importer.usable(page)) {
    exitLog('build page not stored, no stage has skill gems: ' + url);
    throw Object.assign(new Error(importer.NO_GEMS), { noGems: true });
  }
  PAGES[url] = Object.assign({}, PAGES[url], { fetchedAt: new Date().toISOString(), page });
  savePageCache();
  return page;
}
const pageFits = (page) => !!page && page.v === importer.PAGE_V && importer.usable(page);

// Reads the pages of the links that are not stored. A stored page is used as it is. A page with no usable stage is left out while another link has one.
// Returns true when an older version of the program stored one of the pages: readBehind() reads it again after the guide is loaded.
async function needPages(urls) {
  let empty = null, old = false;
  for (const u of urls) {
    const page = PAGES[u] && PAGES[u].page;
    if (importer.usable(page)) { if (!pageFits(page)) old = true; continue; }
    try { await fetchPage(u); } catch (e) { if (e && e.noGems) empty = e; else throw e; }
  }
  if (empty && !urls.some((u) => PAGES[u] && importer.usable(PAGES[u].page))) throw empty;
  return old;
}
let readNext = false; // a guide was loaded with a page of an older version while other pages were read
function readBehind() { if (guideStatus.busy) readNext = true; else refreshGuides(false, true).catch((e) => exitLog('stored page not read again: ' + ((e && e.message) || e))); }
// The levels the stages of a guide had. They stay when its pages are read again (importer.stagesOf).
const rangesFor = (urls) => (((PAGES[(urls || [])[0]] || {}).ranges) || {})[(urls || []).join('|')];
function keepRanges(urls) {
  const at = PAGES[urls[0]], pages = urls.map((u) => (PAGES[u] || {}).page).filter(importer.usable);
  if (!at || pages.length < urls.length) return;
  const now = importer.rangesOf(pages, rangesFor(urls));
  if (JSON.stringify(now) === JSON.stringify(rangesFor(urls))) return;
  at.ranges = Object.assign({}, at.ranges, { [urls.join('|')]: now });
  savePageCache();
}

// ---------- ready-made builds (folder builds/, src/readyBuilds.js) ----------
const readyBuilds = require('./src/readyBuilds'), ready = readyBuilds.open();
// The choice "No build": an empty build, so every page and window has a player. free: no guide is expected. The Build page, the loot filter and the gear advice leave it out.
const freeBuild = (i) => withFacts(Object.assign(importer.emptyBuild({ id: 'p' + (i + 1), label: 'P' + (i + 1), accent: ACCENTS[i], title: 'No build', urls: [] }), { free: true, preset: readyBuilds.NONE }));
// The facts of the build data come from the guide as it is loaded, before enrichBuild. char: the character with the typed settings of this guide.
function withFacts(b, char) { b.classBase = TREE_INDEX.classBase[b.className] || [0, 0, 0]; guideSettings.use(b, char); return engine.enrichBuild(guideParts.dropGoneSupports(guideParts.dropShieldSkills(b)), BUILD_DATA); }
function presetBuild(i, key, char) {
  if (key === readyBuilds.NONE) return freeBuild(i);
  const b = ready.read(key);
  if (!b) return null;
  Object.assign(b, { label: 'P' + (i + 1), accent: ACCENTS[i], preset: key });
  return withFacts(b, char);
}

// char: not given for a guide that is only looked at.
function buildFor(i, setupPlayer, char) {
  const { preset, urls, levels } = setupPlayer || {};
  if (preset) return presetBuild(i, preset, char);
  const pages = (urls || []).map((u) => (PAGES[u] || {}).page).filter(importer.usable);
  if (!pages.length) return null;
  const b = importer.buildFromPages(pages, { id: 'p' + (i + 1), label: 'P' + (i + 1), accent: ACCENTS[i], gemData: BUILD_DATA.gems, levelOverrides: levels || {}, kept: rangesFor(urls) });
  return withFacts(b, char);
}
// The last steps for a build in use. defenceGuess: the guide names no defence, so the type is no fact of the guide.
function readyBuild(b) {
  b.defenceGuess = !b.defence;
  b.defence = guideSettings.defenceOf(b);
  return gearPlan.withGoalGems(b);
}
// The stage the player chose for this guide counts before the level (engine.phaseFor). idx: its place in the list, null takes the choice back.
function setOwnStage(i, idx) {
  const p = state.players[i], b = BUILDS[i], ph = b && idx != null ? b.phases[idx] : null;
  if (!b || (idx != null && !ph)) return false;
  if (ph) p.ownStage = { key: engine.stageKey(ph), level: p.level || 1 }; else delete p.ownStage;
  withStage(i, b);
  delete p.view;
  stageMoved(i);
  if (state.filterAuto !== false) writeFilter(false, SETTING_MS);
  pushTrees();
  return true;
}
function withStage(i, b) { const own = (state.players[i] || {}).ownStage; if (own) b.ownStage = own; else delete b.ownStage; return b; }
// A setting of the Gear page: main skill, minion, number of minions, attack rate. The build is made again, so the pages, the trees and both filters
// use it at once. Returns false for a value that is not in the choices of the page.
function guideSetting(i, key, value) {
  const c = BUILDS[i] ? guideSettings.set(charOf(i), BUILDS[i], liveStage(i), key, value) : null;
  if (!c) return false;
  setChar(i, c);
  const b = buildFor(i, state.setup.players[i] || {}, c);
  if (b) BUILDS[i] = withStage(i, readyBuild(b));
  syncJewels(i);
  captureFits();
  if (state.filterAuto !== false) writeFilter(false, SETTING_MS);
  pushTrees();
  return true;
}

// ---------- loot filter ----------
const MAPS_MS = 6000, SETTING_MS = 300; // wait before the filter for maps is written: after a change of prices or guides, after a setting
// The weapon and off-hand classes of the stage in use and the stages after it. All classes of the guide when one of these stages has no list of items.
function filterClasses(b, level) {
  const at = engine.phaseFor(b, level), stages = b.phases.filter((x, k) => k === at || (k > at && !x.older)), all = b.weaponClasses || {};
  if (!stages.every((x) => (x.items || []).length)) return all;
  const use = new Set(stages.flatMap((x) => Object.values(x.classes || {}).concat(x.items.map((it) => it.cls)))), own = Object.entries(all).filter(([c]) => use.has(c));
  return own.length ? Object.fromEntries(own) : all;
}
// What both filters need of a build. A guessed defence is not handed over as a fact of the guide.
function filterBuild(b, i) {
  return { label: b.label, className: b.className, ascendancy: b.ascendancy, title: b.title, accent: b.accent, defence: b.defence || guideSettings.defenceOf(b), defences: b.defenceGuess ? [] : engine.defencesOf(b), weaponClasses: filterClasses(b, (state.players[i] || {}).level || 1), squire: guideParts.squireGear(b), profile: b.profile, match: b.match };
}
// The two filter files (src/main/filterFiles.js).
const filterFiles = makeFilterFiles({
  name: EDITION.name, documents: () => app.getPath('documents'), userData: () => app.getPath('userData'), builds: () => BUILDS.filter((b) => !b.free), send, fetch: webFetch, filterBuild: (b) => filterBuild(b, BUILDS.indexOf(b)), mapsFilterSoon: (manual, wait) => mapsFilterSoon(manual, wait), mapsInputs: () => mapsInputs(),
  pushAll: () => pushAll(), league: () => uiState().league, topLevel: () => Math.max(...state.players.slice(0, BUILDS.length).map((p) => p.level || 1)), log: exitLog,
  // The filter of the last run has both players. The one of another folder is of the present character.
  stop: () => (buildMissing() ? 'Not written. A guide is not stored' : place.hidden ? 'Not written with the settings of another folder' : '')
});
const { filterStatus, filterPath, writeFilter, writeMapsFilter } = filterFiles;
// The filter for maps (src/filterMaps.js): a second file, from character level 65. Written with the other one and after a new price table.
let mapsTimer = null;
function mapsFilterSoon(manual, wait) {
  if (!manual && state.filterAuto === false) return;
  clearTimeout(mapsTimer);
  mapsTimer = setTimeout(() => writeMapsFilter(manual), manual ? 0 : wait || MAPS_MS);
}
// A build loaded with a low level has no filter for maps yet. It is written when the level of the first maps is read.
const mapsLevel = (was, now) => { if (was < filterGen.MAPS_LEVEL && now >= filterGen.MAPS_LEVEL) mapsFilterSoon(false); };
// What the filter for maps is made from (filterGen.saveMaps).
function mapsInputs() {
  const league = uiState().league, players = state.players.slice(0, BUILDS.length), fm = require('./src/filterMaps');
  const prices = loadStackTable();
  return { prices, uniques: loadUniques(), demand: require('./src/buildDemand').rows(), checks: loadChecks(), targets: EDITION.craft ? require('./src/craftTargets').ALL : [], pay: fm.passing({ table: loadCraftValues(), prices, league, craft: state.craft, ledger: loadLedger() }),
    builds: BUILDS.map((b, i) => (b.free ? null : filterBuild(b, i))).filter(Boolean), worn: players.map((_, i) => fm.weaponOf(((charOf(i).slots || {}).weapon || {}).raw)).filter(Boolean),
    sword: players.map((_, i) => fm.swordOf(((charOf(i).slots || {}).weapon || {}).raw)).find(Boolean) || null };
}

// Marks of the player at a gem name of the page go to the name of the data (importer.buildFromPages, renamed).
function carryNames(p, renamed) {
  for (const [old, now] of Object.entries(renamed || {})) {
    for (const k of ['gemsOwned', 'gemLevels', 'gemCopies']) {
      if (!p[k] || !Object.hasOwn(p[k], old)) continue;
      const { [old]: v, ...rest } = p[k];
      p[k] = Object.hasOwn(rest, now) ? rest : Object.assign(rest, { [now]: v });
    }
    if (p.gemsIn) p.gemsIn = Object.fromEntries(Object.entries(p.gemsIn).map(([k, v]) => [k.split('|').map((n) => (n === old ? now : n)).join('|'), v]));
    if (Array.isArray(p.pins)) p.pins = p.pins.map((x) => (x && x.k !== 'node' && x.id === old ? Object.assign({}, x, { id: now, name: x.name === old ? now : x.name }) : x));
  }
}
function rebuildBuilds() {
  // The stage on the page: its place in the list can change when the pages are read again.
  const n = setupCountNow(), list = [];
  const shown = BUILDS.map((b, i) => { const ph = b.phases[(state.players[i] || {}).view]; return ph && b.urls ? { urls: b.urls.join('|'), key: engine.stageKey(ph) } : null; });
  guideStatus.errors = [];
  for (let i = 0; i < n; i++) {
    try { list.push(buildFor(i, state.setup.players[i], state.players[i].character)); } catch (e) { list.push(null); guideStatus.errors.push(String((e && e.message) || e)); }
  }
  // The other player has a build: this one keeps its place. Without it the level lines and passives of the other one would be saved for it.
  if (list[1] && !list[0]) {
    const urls = (state.setup.players[0] || {}).urls || [], known = (state.savedBuilds || []).find((x) => x.urls.join('|') === urls.join('|'));
    list[0] = importer.emptyBuild({ id: 'p1', label: 'P1', accent: ACCENTS[0], title: known ? known.title : 'Guide not stored', cls: known && known.cls, urls });
    list[0].missing = true;
    withFacts(list[0]);
  }
  BUILDS.length = 0;
  list.filter(Boolean).forEach((b, i) => {
    carryNames(state.players[i], b.renamed);
    BUILDS.push(withStage(i, readyBuild(b)));
    const p = state.players[i], was = shown[i];
    for (const name of Object.keys(p.gemsOwned || {})) guideParts.placeSupport(p, b, engine.phaseFor(b, p.level), name); // a tick without a socket
    if (was && b.urls && was.urls === b.urls.join('|') && p.view != null) { const at = b.phases.findIndex((ph) => engine.stageKey(ph) === was.key); if (at >= 0) p.view = at; else delete p.view; }
    if (!b.missing && !b.preset) try { keepRanges(b.urls); } catch (e) { exitLog('levels of the stages not stored: ' + ((e && e.message) || e)); }
  });
  if (BUILDS.length) guideSettings.warm(); // the first page state has every figure of the build
  tracker.setBuilds(BUILDS);
  BUILDS.forEach((_, i) => { if (state.players[i].character) syncJewels(i, true); }); // initWorn makes the record of older settings
  const dates = BUILDS.flatMap((b) => (b.preset ? [] : b.urls || [])).map((u) => (PAGES[u] || {}).fetchedAt).filter(Boolean).sort();
  Object.assign(guideStatus, { fetchedAt: dates[0] || null, stages: BUILDS.reduce((sum, b) => sum + b.phases.length, 0) });
  rebuildQuests();
}
// The number of players of the setting: 1 or 2.
function setupCountNow() { return state.setup.count === 1 ? 1 : 2; }
// The player has a link or a ready-made build.
const hasBuild = (sp) => !!sp && !!(sp.preset || (sp.urls || []).length);
// A player with saved links has no build: the page of the links is not stored (pages.json is new or was damaged).
const buildsThere = () => BUILDS.filter((b) => !b.missing || b.free).length;
const buildMissing = () => buildsThere() < state.setup.players.slice(0, setupCountNow()).filter(hasBuild).length;
// Reads the saved links at the start when a build is missing. The windows are made when the pages are there, or
// after 20 seconds with what is there. With no build at all Build setup opens.
let loadingPages = false; // the hidden window that reads a page can be the only window now
async function readSavedLinks() {
  loadingPages = true;
  exitLog('a saved build link has no stored page, reading it');
  const show = () => { if (dashWin || setupShown()) return; buildLayout(); if (BUILDS.length) startLog(); };
  const late = setTimeout(show, 20000);
  try { await refreshGuides(false); } catch (e) { exitLog('saved links not read: ' + ((e && e.message) || e)); }
  clearTimeout(late);
  show();
  loadingPages = false;
}
// The builds or their number changed: the windows are made again. keep: a capture goes on when its build is still there.
function relayout(keep) {
  if (!keep) captureStop('Gear capture stopped. The builds changed.', true);
  switching = true;
  teardown();
  rebuildBuilds();
  captureFits();
  switching = false;
  buildLayout();
  if (BUILDS.length) startLog();
}

// The builds were made again while a capture runs: its places follow the build. Without the build it ends.
function captureFits() {
  if (!capture || !capture.guide) return;
  const b = BUILDS[capture.i];
  if (!b) captureStop('Gear capture stopped. The build is gone.', true); else capture.guide = wornLib.sameSlots(capture.guide, b, charOf(capture.i), liveStage(capture.i));
}

// The line of a page that was not read, with the name of its guide.
function readFault(u, e) {
  const page = PAGES[u] && PAGES[u].page, why = String((e && e.message) || e), name = page && page.name;
  if (!importer.usable(page)) return pageId(u) + ': ' + why;
  return why.startsWith(name + ':') ? why : (name || pageId(u)) + ': ' + why.replace(/\.?$/, '.') + ' The stored guide stays in use.';
}
// force: the user pressed Refresh. byUser: a press of the user led here. Without one no window opens, and a stored guide stays without a message.
async function refreshGuides(force, byUser) {
  const quiet = !force && !byUser;
  if (guideStatus.busy) return;
  const links = [...new Set(state.setup.players.slice(0, setupCountNow()).flatMap((sp) => (sp && !sp.preset && sp.urls) || []))];
  const old = (u) => { const at = PAGES[u]; return !at || !pageFits(at.page) || !(Date.now() - Date.parse(at.fetchedAt) < 20 * 3600e3); };
  const due = force ? links : links.filter(old), errors = [];
  if (!due.length) return;
  guideStatus.busy = true;
  pushAll();
  const stored = Object.assign({}, PAGES), had = buildsThere();
  for (const u of due) { try { await fetchPage(u, quiet); } catch (e) { errors.push(readFault(u, e)); } }
  rebuildBuilds();
  if (buildsThere() < had) { // the new pages give no build: the stored ones come back
    errors.push(...guideStatus.errors);
    PAGES = Object.assign({}, PAGES, stored);
    savePageCache();
    rebuildBuilds();
    exitLog('build pages: the new ones give no build, the stored ones are used again');
  }
  captureFits();
  if (buildsThere() !== had) relayout(true); // a build that was missing is there now
  Object.assign(guideStatus, { busy: false, errors: [...new Set(errors.concat(guideStatus.errors))] });
  if (state.filterAuto !== false) writeFilter(false);
  if (force) BUILDS.forEach((_, i) => send(i, 'toast', { kind: 'guide', text: errors.length ? 'Some builds failed to refresh' : 'Builds refreshed' }));
  pushAll();
  if (readNext) { readNext = false; readBehind(); }
}

// ---------- another build for a player ----------
// The stored builds and the progress on each one (src/main/buildStore.js).
const isStored = (url) => !!(PAGES[url] && PAGES[url].page);
const buildStore = makeBuildStore({
  tracker, questAuto, holdsQuests: (i) => i === Math.max(0, onePlays.now()), ready, noUndo, state: () => state, builds: () => BUILDS, setChar: (i, c) => setChar(i, c), charOf: (i) => charOf(i), newWorn: (i) => { wornTracks[i] = wornLib.newTrack(); },
  dropPick: () => { gemPick = null; }, progressRead: () => progressRead, logRead: () => logRead, fillAscIds: (i) => fillAscIds(i), changeBuild: (i, urls, preset) => changeBuild(i, urls, preset)
});
const { snapFor, saveSnap, loadSnap, typedLevels, rememberLinks, buildLinks, pickBuild } = buildStore;
// Another guide for a character the log knows: its level and passives come from the log. Returns a text for the toast, or ''.
function characterBack(i) {
  if (!takeFromLog(i, { pick: true, level: true })) return '';
  syncJewels(i);
  return '. Level and passives of ' + logName(state.players[i]) + ' come from the game log.';
}
const noLink = (u) => 'No build link: ' + u.slice(0, 120) + '. ' + importer.linkHint(u);
let changing = false;
async function changeBuild(i, urls, preset) {
  const say = (text, more) => send(i, 'toast', Object.assign({ text }, more));
  if (changing) { send(i, 'toast', { text: 'Another guide is still loading. Try again when it is there.' }); return; }
  if (preset && ready.has(preset)) {
    captureStop('Gear capture stopped. Another build was loaded.', true);
    const who = { charName: state.players[i].charName, level: state.players[i].level };
    saveSnap(i);
    state.setup.players[i] = { urls: [], levels: {}, preset };
    const back = loadSnap(i);
    rebuildBuilds();
    if (preset === readyBuilds.NONE && !back) Object.assign(state.players[i], who);
    const known = characterBack(i);
    saveState();
    updateTray();
    pushAll();
    pushTrees();
    if (state.filterAuto !== false) writeFilter(false);
    say(preset === readyBuilds.NONE ? 'No build is in use. The progress on your build is saved. Settings, Build takes it back.' : 'Loaded: ' + ready.nameOf(preset) + (back ? '. Your progress on it is back.' : known));
    refreshGuides(false);
    return;
  }
  const given = linksOf(urls, isStored), left = given.bad.concat(given.urls.slice(4));
  urls = given.urls.slice(0, 4);
  if (!urls.length) { say(given.bad.length ? noLink(given.bad[0]) : 'Paste a mobalytics.gg/poe-2/builds/ link'); return; }
  changing = true;
  say('Loading the new build...');
  let old = false;
  try {
    old = await needPages(urls);
    const levels = typedLevels(i, urls), b = buildFor(i, { urls, levels });
    if (!b) throw new Error('No builds could be loaded from those links.');
    captureStop('Gear capture stopped. Another build was loaded.', true);
    saveSnap(i);
    state.setup.players[i] = { urls, levels };
    const back = loadSnap(i);
    rememberLinks(b, urls);
    rebuildBuilds();
    const known = characterBack(i);
    saveState();
    updateTray();
    pushAll();
    pushTrees();
    if (state.filterAuto !== false) writeFilter(false);
    const text = 'Loaded: ' + b.title + (back ? '. Your progress on it is back.' : known || '. Level up once in game to link your character.');
    say(left.length ? text + ' Not used: ' + left.join(', ') : text, left.length ? { ms: 9000 } : null);
  } catch (e) { say('Could not load that build: ' + ((e && e.message) || e)); }
  changing = false;
  if (old) readBehind();
}

// One player or two.
// The second player keeps the links and the progress in the settings file while one player is set.
// BUILDS has as many entries as players are set.
function visibleCount() { return Math.max(1, BUILDS.length); }

function setPlayerCount(n) {
  n = n === 1 ? 1 : 2;
  if (n === setupCountNow()) return;
  if (n === 2 && !hasBuild(state.setup.players[1])) { openSetup(2); updateTray(); return; } // P2 needs a build link first. The 2 is stored when Build setup is saved.
  if (n === 1) onePlays.level(0); // the quests of player 1 come back
  state.setup.count = n;
  saveState();
  relayout();
  if (buildMissing()) refreshGuides(false).catch(() => {}); // the page of P2's link is not stored
}

// on: two people on one screen, each with a half of it. Off: two characters of one person (src/main/onePlays.js).
function setBeside(on) {
  if (!!state.setup.beside === !!on) return;
  if (on) onePlays.level(0);
  state.setup.beside = !!on;
  tracker.only = onePlays.now();
  saveState();
  pushAll();
}

// ---------- tree maps window ----------
// A normal window that stays above the game. It shows the passive tree, the atlas trees and the Genesis Tree
// with the nodes the character has taken. The whole log is read once on first use; live log lines keep it current.
let treesWin = null;
let treeState = null;
let treePlan = null; // { who, state, about, damage, defence }, the last result of planTrees. who: the character it was made for
let treeRun = null, treeAgain = null; // the run of the optimiser that is going, and the call that waits for it
let treesTimer = null;
// The next passive points of player 1 from the route check of the trees (src/routeCheck.js), for every page. Shape: steps.routeOf.
// null: no route fits the character, or the game log was not read. The pages then show the points of the guide.
// The view is kept until something the check reads changes. G: gearView, for the attribute totals.
let routeKept = { b: null, key: '', view: null, again: 0, tries: 0 };
let nodesSeen = 0; // lines of the log about a passive or an atlas node. The tracker does not hold the atlas nodes
const ROUTE_AGAIN = 2000, ROUTE_TRIES = 5; // after a failed read of the log
function passiveRoute(i, G) {
  const p = state.players[i], N = (G && G.needs) || {};
  if (i !== 0 || !BUILDS[0] || !p || !(logStatus.ok ? logRead : progressRead) || !(tracker.taken[0].size || noTree(BUILDS[0]))) return null; // with no game log the saved progress counts
  const key = JSON.stringify([logStatus.path, BUILDS[0].title, logName(p), p.level, [...tracker.taken[0]], tracker.ascIds[0].size, questView(0).filter((q) => q.done).length, (N.attrs || {}).have, (N.attrs || {}).low, (N.attrs || {}).known, (N.attrs || {}).need, N.attrFrom,
    p.treePoints, p.treePins, p.treeUnpin, p.treeGates, p.treeNodeAttr, (routeInUse(BUILDS[0], p) || {}).at, p.gemLevels, p.gemCopies, Object.keys(p.gemsOwned || {}).length, p.atlasRank, p.atlasPoints, p.atlasPicks, nodesSeen]);
  const same = routeKept.b === BUILDS[0] && key === routeKept.key;
  if (!same || (routeKept.again && Date.now() >= routeKept.again)) {
    let view = null, late = false;
    try { const d = treesData(); view = buildSteps.routeOf(d.trees[0], d, { refunds: treeOptimize.withRoute(routesFor(BUILDS[0]), routeInUse(BUILDS[0], p))['passive:refund'], attr: p.treeNodeAttr, pins: p.treePins }); late = treesBehind(); } catch (e) { exitLog('passive route not read ' + ((e && e.stack) || e)); }
    const tries = late ? (same ? routeKept.tries : 0) + 1 : 0, more = tries > 0 && tries < ROUTE_TRIES;
    routeKept = { b: BUILDS[0], key, view, tries, again: more ? Date.now() + ROUTE_AGAIN : 0 };
    if (more) setTimeout(pushAll, ROUTE_AGAIN + 50);
  }
  return routeKept.view;
}
// Reads the lines added since the last call. The first call reads the whole log.
function readTreeLog() {
  treeState = treeState || treeMaps.newState();
  treeMaps.refresh(treeState, { log: logStatus && logStatus.ok ? logStatus.path : null, scans: path.join(cap().dir, 'scans.log') });
}
// The log watcher has read further than the trees: the last read of the trees failed, for example on a locked file.
const treesBehind = () => { const r = treeState && treeState.read.log; return !r || r.pos < watcher.offset; };
// The tree another page asked for. The Atlas page opens it once for each n. A page that starts later opens its own first tree.
let treesOpen = null; // { key, n, at }
function openTree(key) { treesOpen = { key, n: ((treesOpen || {}).n || 0) + 1, at: Date.now() }; pushTrees(); }
// ---------- the passive route of a guide without a tree ----------
// It comes from the build data (treeOptimize.profileRoute) and is worked out on a worker, again for each change of the character. It is kept in memory. A plan the
// user picks on the Trees page takes its place.
let dataRoute = null; // { b, key, at, route, text } of the build b. route null: none yet, or none is possible and text says why
const noTree = (b) => !b.missing && !b.phases.some((ph) => ph.tree && ph.tree.main && ph.tree.main.length) && !(routesFor(b).passive || []).length;
const routeInUse = (b, p) => p.treeRoute || (dataRoute && dataRoute.b === b ? dataRoute.route : null);
// The key of the input of a plan. The typed minion and numbers of minions are in it: they change the figures.
function planKey(args) {
  const own = (args.buildProfile && (BUILDS[0] || {}).settings) || {};
  return treeOptimize.stateKey(args) + (own.minion || own.counts ? ':' + JSON.stringify([own.minion || '', own.counts || {}]) : '');
}
function askRoute(b, d, args) {
  const key = planKey(args), old = dataRoute && dataRoute.b === b ? dataRoute : null;
  if (old && old.key === key) return;
  const mine = (dataRoute = { b, key, at: old ? old.at : 0, route: old ? old.route : null, text: old ? old.text : '' }), at = Date.now();
  treeOptimize.runInWorker({ kind: 'route', args: Object.assign({}, args, { ascendancy: d.trees.find((t) => t.key === 'ascendancy'), about: d.about, state: key, at }) }).then((r) => {
    Object.assign(mine, { at, text: r.text || '', route: r.ok ? { profile: r.profile, name: r.name, state: r.state, at: r.at, routes: r.routes } : null });
  }, (e) => { mine.text = 'No route from the build data.'; exitLog('route from the build data failed ' + ((e && e.stack) || e)); }).then(() => { if (dataRoute === mine) { pushAll(); pushTrees(); } });
}
// The stage whose passives have the most of the taken ones, the live stage first: the tree can be the one of the stage before.
function stageOfTree(b, live, taken) {
  const count = (x) => guideParts.nodesOf(x).filter((n) => taken.has(n)).length, all = b && taken && taken.size ? b.phases.filter((x) => x !== live && !x.older && guideParts.setsOf(x).length) : [];
  return all.reduce((best, x) => (count(x) > count(best) ? x : best), live);
}
function treesData() {
  const file = logStatus && logStatus.ok ? logStatus.path : null;
  readTreeLog();
  const c = treeContext(), { b, p, last, live, n } = c, name = logName(p), want = name.toLowerCase(), inTree = stageOfTree(b, live, tracker.taken && tracker.taken[0]);
  // With no name the character with the most level lines counts, when it has the class of the guide.
  const own = name ? [...treeState.levels.values()].find((x) => x.name.toLowerCase() === want) : treeMaps.fitsGuide(treeState.character, b) ? treeState.character : null;
  const d = treeMaps.buildTrees({
    state: logState(name), name, none: !name && !own && !!treeState.character, className: treeMaps.characterClass(own && own.cls, b || {}), built: 'live', routes: treeOptimize.withRoute(c.base, routeInUse(b, p)),
    guide: last ? guideParts.nodesOf(last) : null, sets: guideParts.setsOf(inTree), setStage: inTree !== last ? inTree.name : '', stages: b ? b.phases.filter((x) => !x.older || x === live).flatMap(guideParts.nodesOf) : [], pins: p.treePins || [], unpin: p.treeUnpin || [], nodeAttr: p.treeNodeAttr || {}, manual: p.treeGates || {}, scan: p.treePoints || null, art: true, whole: true,
    saved: progressRead && tracker.taken[0] ? { passives: [...tracker.taken[0]], asc: [...tracker.ascIds[0]], level: p.level } : null,
    attrs: { have: totalsKnown(n), low: n && n.attrs ? n.attrs.low : null, from: totalsFrom(n), split: n && n.attrs && n.attrs.known ? n.attrs.use : null, need: n && n.attrs ? n.attrs.all || n.attrs.need : null, why: (n && n.needWhy) || null, skills: ((last && last.gems) || []).map((g) => g[0]),
      gems: [...new Set([...Object.keys(p.gemsOwned || {}), ...gearPlan.stageGems(b, last).map((g) => g[0])])], gemLevels: ledger.stageLevels(p.gemLevels, p.gemCopies, gearPlan.stageGems(b, last), last && last.hosted), hosted: ledger.hostsOf(last && last.gems, last && last.hosted) }
  });
  d.log = !!file;
  if (d.temple) d.temple = treeMaps.templeRooms(loadStackTable(), loadUniques()); // the page Temple rooms with the stored prices
  d.attr = { read: p.treeNodeAttr || {}, guide: Object.fromEntries((last && last.tree.attr) || []) }; // the attribute of the attribute nodes: s, d or i
  if (treesOpen && Date.now() - treesOpen.at < 30000) d.open = { key: treesOpen.key, n: treesOpen.n };
  if (file) d.order = treeOptimize.orderPage(d, { base: c.base, ranking: p.atlasRank || [], points: p.atlasPoints || {}, picks: p.atlasPicks || {}, pins: p.treePins || [] });
  // No suggested points for a build without a damage model. A plan that is in use keeps the box: its button brings the saved route back.
  const args = treeArgs(d, c);
  if (b && noTree(b)) { askRoute(b, d, args); d.routeText = dataRoute.text; }
  const r = routeInUse(b, p);
  d.plan = r || treeOptimize.hasModel(args.skill, args.buildProfile) ? { state: planKey(args), enemy: p.treeEnemy || 'mixed', enemies: treeOptimize.enemyList(), gemLevels: p.gemLevels || {}, used: r ? { profile: r.profile, name: r.name, state: r.state, at: r.at } : null } : null;
  return d;
}
// The attribute totals for the tree pages: null while the attribute of a passive is not known. An assumption is no total.
const totalsKnown = (n) => (n && n.attrs && n.attrs.known !== false ? n.attrs.have : null);
const totalsFrom = (n) => (n && n.attrs && n.attrs.known && n.attrFrom !== 'globes' ? 'panel' : n && n.attrFrom === 'panel' ? 'panel' : 'estimate');
// The build, the last stage of the guide with a tree, the stage in use (the last one when it has no tree), the attribute totals and the routes of the file.
// The passive plan of the route file is for one guide (about.guide). A build of another guide gets none.
function routesFor(b) {
  const r = treeMaps.shippedRoutes(), g = (r.about || {}).guide;
  return !b || !g || String(b.url || '').includes(g) ? r : Object.fromEntries(Object.entries(r).filter(([k]) => !/^passive/.test(k)));
}
function treeContext() {
  const b = BUILDS[0] || null, p = state.players[0], now = liveStage(0), treed = (ph) => !!(ph && ph.tree && (ph.tree.main || []).length), last = (b && b.phases.filter(treed).pop()) || null;
  let n = null;
  if (b) try { n = needsFor(0); } catch (e) { exitLog('tree needs failed ' + ((e && e.message) || e)); }
  return { b, p, n, last, live: treed(now) ? now : last, base: routesFor(b) };
}
// The input of the optimiser. d: the page data.
function treeArgs(d, { b, p, last, live, n, base }) {
  const T = d.trees[0], tree = (last && last.tree) || {};
  return {
    tree: T, level: (d.character && d.character.level) || p.level, free: (T.points && T.points.free) || 0,
    guide: guideParts.nodesOf(last), guideAttr: tree.attr || [], nodeAttr: p.treeNodeAttr || {}, pins: [...(base['passive:pins'] || []), ...(p.treePins || []), ...guideParts.setsOf(last).concat(live === last ? [] : guideParts.setsOf(live)).flatMap((s) => s.ids)], unpin: p.treeUnpin || [],
    prefer: [...(base.passive || []), ...((base['passive:alt'] || {}).steps || [])].map((s) => s.id),
    equipped: p.equipped || {}, gems: [...new Set([...Object.keys(p.gemsOwned || {}), ...gearPlan.goalGems(b, last)])], guideGems: ((last && last.gems) || []).map((g) => g[0]), gemLevels: ledger.stageLevels(p.gemLevels, p.gemCopies, gearPlan.stageGems(b, last), last && last.hosted), hosted: ledger.hostsOf(last && last.gems, last && last.hosted), skill: ledger.mainSkill(b, last) || '', buildProfile: (b || {}).profile || null,
    stage: last ? { gems: last.gems || [], hosted: last.hosted || null, mainSet: last.mainSet || 0, squire: last.squire || null } : null,
    attrs: n && n.attrs ? { have: totalsKnown(n), about: n.attrs.have, split: n.attrs.known ? n.attrs.use : null, need: n.attrs.all || n.attrs.need, worn: n.attrs.worn || {}, from: totalsFrom(n), set: Object.keys(p.attrNeed || {}) } : null,
    enemy: p.treeEnemy || 'mixed', assume: p.treeAssume || {}
  };
}
// The page of the own window and of the view under the navigation bar.
// The pages of a tool on screen. A hidden page gets nothing: the state is worked out and sent when it comes on screen again (pageWake).
function pagesOn(name, win) {
  const web = appPages.web(name);
  return [win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() ? win.webContents : null, web && appPages.shown(name) && seenNow() ? web : null].filter(Boolean);
}
const behind = { atlas: false, craft: false }; // a hidden page has old data
function pageWake() {
  if (behind.atlas && pagesOn('atlas', treesWin).length) pushTrees();
  if (behind.craft && pagesOn('craft', craftWin).length) craftApp().push();
}
const wakeOn = (win) => { for (const ev of ['show', 'restore']) win.on(ev, pageWake); };
const treesPages = () => [treesWin && !treesWin.isDestroyed() ? treesWin.webContents : null, appPages.web('atlas')].filter(Boolean);
function pushTrees() {
  if (!treesPages().length) return;
  behind.atlas = true;
  if (!pagesOn('atlas', treesWin).length) return;
  clearTimeout(treesTimer);
  treesTimer = setTimeout(() => { try { const to = pagesOn('atlas', treesWin), d = to.length ? treesData() : null; for (const w of to) w.send('trees', d); if (to.length) behind.atlas = false; } catch (e) { exitLog('tree page not sent ' + ((e && e.message) || e)); } }, 400);
}
handleApp('trees:get', () => treesData());
// Ticks a gate the log cannot prove. a: { id: gate id of data/atlas-gates.json, on: true or false }.
handleApp('trees:gate', (_e, a) => {
  const p = state.players[0], id = String(a.id || '');
  if (!p || !/^[a-z-]{2,40}$/.test(id)) return treesData();
  p.treeGates = Object.assign({}, p.treeGates);
  if (a.on) p.treeGates[id] = true; else delete p.treeGates[id];
  saveState();
  return treesData();
});
// Runs both profiles on a worker thread. Calls during a run wait for it. One more run then answers all of them.
function planTrees() {
  if (treeRun) return treeAgain || (treeAgain = treeRun.catch(() => {}).then(() => { treeAgain = null; return planTrees(); }));
  const d = treesData();
  if (!d.plan) return null; // no damage model for the build
  const args = treeArgs(d, treeContext()), plan = { who: logName(state.players[0] || {}), state: planKey(args), about: d.about };
  treeRun = treeOptimize.runInWorker({ kind: 'both', args }).then((r) => (treePlan = Object.assign(plan, { damage: r.damage, defence: r.defence }))).finally(() => { treeRun = null; });
  return treeRun;
}
// The answer of trees:optimize and trees:choose: { data: the page data, plan: { state, damage, defence } or null }. A second tree page gets the data too.
function treesReply(plan) {
  if (treesPages().length > 1) pushTrees();
  return { data: treesData(), plan: plan ? { state: plan.state, damage: plan.damage, defence: plan.defence } : null };
}
handleApp('trees:optimize', async () => treesReply(await planTrees()));
// One choice of the user. a: { key, value }. key: pins | unpin | nodeAttr | gemLevels | enemy | assume (these run the optimiser again),
// gates | rank | points | picks (atlas), route: 'damage' or 'defence' makes the last plan the route, '' brings back the route of the file.
handleApp('trees:choose', async (_e, a) => {
  const p = state.players[0], id = (v) => /^\d{1,6}$/.test(String(v)), ids = (l) => (Array.isArray(l) ? [...new Set(l.map(String))].filter(id).slice(0, 200) : []);
  const map = (o, ok) => Object.fromEntries(Object.entries(o || {}).slice(0, 200).filter(([k, v]) => ok(k, v)));
  const known = new Set(treeOptimize.contentList().map((c) => c.id)), v = a.value;
  if (a.key === 'pins') p.treePins = ids(v);
  else if (a.key === 'unpin') p.treeUnpin = ids(v);
  else if (a.key === 'nodeAttr') p.treeNodeAt = Date.now(), p.treeNodeAttr = map(v, (k, x) => id(k) && ['s', 'd', 'i'].includes(x));
  else if (a.key === 'gemLevels') p.gemLevels = map(v, (k, x) => k.length <= 60 && Number.isInteger(x) && x >= 1 && x <= 40);
  else if (a.key === 'enemy') p.treeEnemy = ['mixed', 'packs', 'boss'].includes(v) ? v : 'mixed';
  else if (a.key === 'assume') p.treeAssume = map(v, (k, x) => /^\w{1,20}$/.test(k) && Number.isFinite(x));
  else if (a.key === 'gates') p.treeGates = map(v, (k, x) => /^[a-z-]{2,40}$/.test(k) && x === true);
  else if (a.key === 'rank') p.atlasRank = [...new Set((Array.isArray(v) ? v : []).filter((x) => known.has(x)))];
  else if (a.key === 'points') { // used: the taken nodes now. A point that is used later is taken off
    const used = Object.fromEntries(treesData().trees.map((t) => [t.key, (t.points && t.points.used) || 0]));
    p.atlasPoints = Object.fromEntries(Object.entries(map(v, (k, x) => k in used && Number.isInteger(x) && x >= 0 && x <= 100)).map(([k, n]) => [k, { n, used: used[k] }]));
  }
  else if (a.key === 'picks') p.atlasPicks = map(v, (k, x) => id(k) && Number.isInteger(x) && x >= 1 && x <= 10);
  else if (a.key === 'route') {
    const r = (v === 'damage' || v === 'defence') && treePlan && treePlan.who === logName(p) ? treePlan[v] : null;
    if (r && r.ok) p.treeRoute = treeOptimize.keepRoute(r, { about: treePlan.about, state: treePlan.state, at: Date.now() });
    else if (!v) delete p.treeRoute;
  }
  else return null;
  saveState();
  return treesReply(['gates', 'rank', 'points', 'picks', 'route'].includes(a.key) ? null : await planTrees());
});
const treesPlace = (saved) => windows.toolPlace({ saved, displays: screen.getAllDisplays(), game: gameDisplay(), part: { x: 0.08, y: 0.06, w: 0.84, h: 0.88 } });
function showTrees() {
  if (treesWin && !treesWin.isDestroyed()) { reloadPage('trees.html'); if (treesWin.isMinimized()) treesWin.restore(); windows.bringBack(treesWin, screen.getAllDisplays(), treesPlace); treesWin.show(); treesWin.focus(); pageWake(); return; }
  treesWin = windows.openTool({
    BrowserWindow, prefs: webPrefs(), icon: APP_ICON, background: DASH_BG, title: 'Atlas', min: [520, 420],
    place: treesPlace(state.bounds.trees), quiet: quietTool, scale: () => uiState().scale,
    file: path.join(__dirname, 'renderer', 'trees.html'), hash: 'atlas',
    save: (b) => { state.bounds.trees = b; saveState(); },
    closed: () => { treesWin = null; toolClosed('atlas'); }
  });
  wakeOn(treesWin);
  appPush.dirty('nav');
}
function toggleTrees() { appPages.toggle('atlas'); }

// ---------- Craft window ----------
// Plans the next currency step on an item and follows a craft session (src/craftApp.js). The window opens on a
// monitor the game is not on, if there is one. The page draws the state it is given and sends actions.
const craftAppLib = EDITION.craft ? require('./src/craftApp') : null;
let craftWin = null;
let craftCtl = null;
let craftCardRef = null; // the craft card in the price window
// Crafts ledger of the Craft window: capture/craft-ledger.json. The user types every entry.
// An unreadable file is copied to a dated name before the next save (src/craftFiles.js).
const craftFiles = !EDITION.craft ? { read: () => null, write() {}, flush() {}, faults: () => [] } : require('./src/craftFiles').makeFiles({ dir: () => captureDir(), safeFile, log: exitLog, changed: () => faultsChanged() });
let ledgerList = null;
function loadLedger() {
  if (ledgerList) return ledgerList;
  const j = craftFiles.read('craft-ledger.json', 'crafts ledger', (x) => Array.isArray(x.crafts));
  ledgerList = j ? j.crafts : [];
  return ledgerList;
}
function saveLedger(list) {
  craftFiles.write('craft-ledger.json', { note: 'Crafts ledger of the Craft window. cost, list, sold, ask: Divine Orbs. spent: Exalted Orbs. rate: Exalted Orbs for one Divine Orb when the entry was made.', crafts: list }, 1);
  ledgerList = list;
}
// Measured values of the Craft window: capture/craft-values.json, a history of readings for each price group.
const loadCraftValues = () => craftFiles.read('craft-values.json', 'table of measured values', (x) => !!x.groups && typeof x.groups === 'object');
const saveCraftValues = (table) => craftFiles.write('craft-values.json', Object.assign({ note: 'Measured prices of the Craft window. Exalted Orbs. An ask is an unsold offer.' }, table));
// The craft session of the Craft window: capture/craft-session.json. It goes on after a restart.
const sessionPath = () => path.join(captureDir(), 'craft-session.json');
function loadSession() {
  if (!fs.existsSync(sessionPath())) return null;
  const j = craftFiles.read('craft-session.json', 'craft session', (x) => 'session' in x);
  return j && j.session ? j : null;
}
function saveSession(obj) {
  if (!obj && !fs.existsSync(sessionPath())) return;
  craftFiles.write('craft-session.json', Object.assign({ note: 'The craft session of the Craft window. session null: none runs.' }, obj || { session: null }), 0, { backup: false });
}
let craftBrief = '';
const gameOpen = require('./src/main/gameOpen').makeGameOpen({ execFile, log: (t) => exitLog(t) }); // for the pace of the 12-hour run
// The state of the Craft page and its value table are built after the start in two steps, before the first price check needs them. With the
// 12-hour run on, its own start at 20 seconds makes the state.
function warmCraft() {
  const step = (f) => () => { try { f(); } catch (e) { exitLog('craft tables: ' + ((e && e.message) || e)); } };
  if (!EDITION.craft) return;
  const at = (state.craft || {}).autoMeasure === true ? 20500 : 6500;
  setTimeout(step(() => craftApp()), at);
  setTimeout(step(() => craftApp().warm()), at + 500);
}
const craftPages = () => [craftWin && !craftWin.isDestroyed() ? craftWin.webContents : null, appPages.web('craft')].filter(Boolean);
function craftApp() {
  if (craftCtl) return craftCtl;
  craftCtl = craftAppLib.makeCraftApp({
    index: listingIndex, // listing index 16
    gone: goneRate, // gone rate 9
    price: (name) => { const e = loadStackTable().items[name]; return e ? +e.value || 0 : 0; },
    rates: () => priceRates(),
    pricesAsOf: () => { const t = loadStackTable(); return String(t.at || t.asOf || '').slice(0, 16).replace('T', ' '); },
    pricesState: () => { const t = loadStackTable(); return { at: t.at || t.asOf || '', error: tablePart.stacks ? '' : tableError.stacks }; },
    uniques: () => loadUniques(), copyText,
    league: () => uiState().league,
    market: () => priceMarket(),
    game: gameOpen,
    runWait: (q) => (priceLimiter.shut() > 0 ? 0 : priceLimiter.waitMs('search', q)), // a refusal of the site is handled by the search itself
    // One price check of an item text for the Craft window, through the same limiter and result store as Ctrl+D.
    // A run sends its checks one after another, so a wider search waits for its slot in the limiter's queue.
    measure: (text, opt) => priceCheck.appraise(priceCheck.plan(text), {
      market: priceMarket(), rates: priceRates(), alive: opt && opt.alive, queueWait: 45000, delay: 500,
      wideWait: 45000, maxWide: opt && opt.maxWide
    }),
    settings: () => Object.assign({}, state.craft || {}),
    saveSettings: (o) => { state.craft = Object.assign({}, state.craft || {}, o); saveState(); },
    ledger: () => loadLedger(),
    saveLedger: (list) => saveLedger(list),
    loadSession, saveSession,
    // capture/craft-import.json, read once. loadState has copied the settings of before to capture/settings-before-import.json. The file stays
    // for the next start when the settings were not saved. It changes nothing the second time.
    loadImport: () => (place.hidden ? null : craftFiles.read('craft-import.json', 'results of another copy', (x) => !!x.targets && !!x.values)),
    importDone: () => {
      saveStateNow();
      if (!saveFailed) fs.renameSync(path.join(captureDir(), 'craft-import.json'), path.join(captureDir(), 'craft-import-done.json'));
    },
    loadValues: () => loadCraftValues(), saveValues: (t) => saveCraftValues(t), faults: () => craftFiles.faults(),
    // Read once, when no table of measured values exists: the log lines of earlier target runs.
    logText: () => { try { return fs.readFileSync(path.join(captureDir(), 'exit.log'), 'utf8'); } catch (_) { return ''; } },
    onScreen: () => pagesOn('craft', craftWin).length > 0,
    // s: the state for the pages on screen, or null when there is none.
    send: (s) => {
      behind.craft = !s;
      if (s) for (const w of pagesOn('craft', craftWin)) { try { w.send('craft', s); } catch (_) { /* the page is closing */ } }
      const b = JSON.stringify(craftBriefView()); // the home page shows the same summary
      if (b !== craftBrief) { craftBrief = b; try { appPush.dirty('home'); } catch (_) {} }
    },
    openUrl: (url) => { if (isSearch(url)) shell.openExternal(url); },
    log: (t) => exitLog(t),
    lastText: () => priceSeen,
    checkAt: () => priceSeenAt, // the time of the last copied item: the 12-hour run of the Craft window waits after it
    priceCheck: (text) => priceRequest(text),
    refreshPrices: () => refreshStacks().catch(() => {}), // a new table calls pricesChanged
    card: (payload) => craftCard(payload),
    windowOpen: () => !!(craftWin && !craftWin.isDestroyed() && craftWin.isVisible()) || (appPages.shown('craft') && seenNow())
  });
  return craftCtl;
}
// The craft card of the price window. payload.first: a new copy of the session item, the card is added. Later
// payloads change that card while it is on screen. null removes it.
function craftCard(payload) {
  const live = craftCardRef && priceStack.get(craftCardRef.id) ? craftCardRef : null;
  if (!payload) { craftCardRef = null; if (live) closePriceCard(live.id); return; }
  const fixed = { name: payload.name, sub: payload.sub, kind: payload.kind, head: payload.head, lines: payload.lines || [], picks: [], rest: '', url: false, eta: null };
  const st = payload.done ? 'done' : 'running';
  if (!payload.first) { if (live) { live.fixed = fixed; live.state = st; Object.assign(live, { seen: false, doneAt: 0 }); pushPrice(); } return; }
  if (live) priceStack.remove(live.id);
  dropNotice();
  priceHold = ctrlDown === true;
  priceHeld = priceHold;
  if (!priceStack.cards.length) startStack();
  craftCardRef = priceStack.add({ key: 'craft card ' + Date.now(), craft: true, state: st, kept: false, url: '', fixed });
  if (craftCardRef) pushPrice();
}
handleApp('craft:get', () => (EDITION.craft ? craftApp().view() : null));
onApp('craft:act', (e, a) => {
  if (!craftPages().includes(e.sender)) return;
  if (a && a.type === 'close') { if (craftWin && !craftWin.isDestroyed()) craftWin.hide(); return; }
  try { craftApp().act(a); } catch (err) { exitLog('craft action failed ' + ((err && err.stack) || err)); }
});
// Opens the Craft page on one tab, in the window it runs in. An open window stays open.
function openCraftTab(tab) {
  craftApp().act({ type: 'tab', tab });
  if (appPages.own('craft') || !dashWin) showCraft(); else { showMain(); appPages.go('craft'); }
}
const craftPlace = (saved) => windows.toolPlace({ saved, displays: screen.getAllDisplays(), game: gameDisplay(), part: { x: 0.12, y: 0.06, w: 0.76, h: 0.88, most: 1500 } });
function showCraft() {
  if (craftWin && !craftWin.isDestroyed()) { reloadPage('craft.html'); if (craftWin.isMinimized()) craftWin.restore(); windows.bringBack(craftWin, screen.getAllDisplays(), craftPlace); craftWin.show(); craftWin.focus(); craftApp().push(); return; }
  craftApp();
  craftWin = windows.openTool({
    BrowserWindow, prefs: webPrefs(), icon: APP_ICON, background: DASH_BG, title: 'Craft', min: [720, 480],
    place: craftPlace(state.bounds.craft), quiet: quietTool, scale: () => uiState().scale,
    file: path.join(__dirname, 'renderer', 'craft.html'),
    save: (b) => { state.bounds.craft = b; saveState(); },
    closed: () => { craftWin = null; toolClosed('craft'); }
  });
  wakeOn(craftWin);
  appPush.dirty('nav');
}
function toggleCraft() { if (EDITION.craft) appPages.toggle('craft'); }

// ---------- Build setup (src/main/setupWindow.js) ----------
const setupWindow = makeSetupWindow({
  BrowserWindow, background: DASH_BG, icon: APP_ICON, webPrefs, hasMain: () => !!dashWin, quit: () => { if (!loadingPages) app.quit(); }, handleApp, state: () => state, isStored, noLink, needPages, buildFor, hasBuild,
  captureStop, onePlayer: () => onePlays.level(0), saveSnap, rememberLinks, snapFor, loadSnap, typedLevels, setCharName, saveState: () => saveState(), relayout, characterBack, pushAll, readBehind
});
const { openSetup, showSetup } = setupWindow;
const setupShown = () => { const w = setupWindow.win(); return !!w && !w.isDestroyed(); };

// Auto-restart: when the app's own files change (an update was copied in), save and relaunch. The restart waits for the end of play
// and of the work on a page (inPlay), then for what runs (busyNow), 10 minutes at most for that. A line on the pages names the wait.
// Windows also reports a change when a file is only read, so each event is checked against the file's size and write time.
function watchForUpdates() {
  const lib = require('./src/updateWatch');
  const changed = lib.makeChangeFilter(__dirname);
  const waits = (what) => { if (restartWait === what) return; restartWait = what; pushAll(); };
  const note = (t) => { exitLog(t); const m = /^restart waits: (.+)$/.exec(t); if (m) waits(m[1]); };
  const make = () => lib.makeRestart({ busy: busyNow, log: note, run: () => {
    if (inPlay()) { restart = make(); hold(); return; } // the user went back to the game in the meantime
    exitLog('restart: app files changed');
    restartProgram(true);
  } });
  let restart = make(), timer = null;
  function hold() {
    clearTimeout(timer);
    timer = null;
    const why = inPlay();
    if (!why) { restart.change(); return; }
    if (restartWait !== why) { exitLog('restart waits: the user ' + (why === 'play' ? 'plays' : 'works on a page')); waits(why); }
    timer = setTimeout(hold, 1000);
  }
  try {
    const w = fs.watch(__dirname, { recursive: true }, (_e, file) => {
      if (!changed(file) || updateStatus.busy || Date.now() < updateStatus.still) return; // an install restarts the program itself
      exitLog('app file changed: ' + file);
      hold();
    });
    w.on('error', (e) => exitLog('file watch ended, no restart after a file change: ' + ((e && e.message) || e)));
  } catch (e) { exitLog('file watch not started, no restart after a file change: ' + ((e && e.message) || e)); }
}

app.on('window-all-closed', () => { if (!switching && !loadingPages) app.quit(); });

// Windows show the program's own pages. No page can open a window. A window on a program page cannot leave the
// renderer folder. The hidden window that reads a Mobalytics page (src/pageFetch.js) starts on a web address and
// follows that site's own redirects.
const RENDERER_DIR = path.join(__dirname, 'renderer').toLowerCase() + path.sep;
function inRenderer(url) {
  try { return path.resolve(require('url').fileURLToPath(url)).toLowerCase().startsWith(RENDERER_DIR); } catch (_) { return false; }
}
// Messages of the pages. Only a page of the renderer folder is answered. A message without data gives {}.
function fromApp(e, channel) {
  let ok = false;
  try { ok = inRenderer(e.senderFrame.url); } catch (_) { /* the frame is gone */ }
  if (!ok) exitLog('message refused: ' + channel);
  return ok;
}
// noteUse: a click or an entry of the user. A page sends its size by itself.
const USED = /^(?:action|craft:act|trees:(?:gate|optimize|choose)|setup:(?:preview|save))$/;
function noteUse(channel, a) { if (USED.test(channel) && !(a && ['resize', 'top', 'place'].includes(a.type))) useAt = Date.now(); }
function onApp(channel, fn) { ipcMain.on(channel, (e, a) => { if (!fromApp(e, channel)) return; noteUse(channel, a); fn(e, a == null ? {} : a); }); }
function handleApp(channel, fn) { ipcMain.handle(channel, (e, a) => { if (!fromApp(e, channel)) throw new Error('refused'); noteUse(channel, a); return fn(e, a == null ? {} : a); }); }
app.on('web-contents-created', (_e, wc) => {
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (ev, url) => {
    let from = '';
    try { from = wc.getURL(); } catch (_) { /* window is closing */ }
    if (/^file:/i.test(from) && !inRenderer(url)) { ev.preventDefault(); exitLog('navigation blocked'); }
  });
});
// A page whose process ended is loaded again once. The second time within a minute it is a fault on the other pages
// (faultsView), until its window is made again. The price window is closed then and made again at the next check.
const PAGE_NAMES = { 'app.html': 'The main page', 'price.html': 'The price window', 'craft.html': 'The Craft window', 'trees.html': 'The Tree maps window', 'setup.html': 'Build setup', 'rune.html': 'The Runeshape window' };
const REOPEN = ['craft.html', 'trees.html', 'setup.html']; // windows the user opens and closes
const pageEnds = new WeakMap(); // page -> { n: times its process ended with under a minute between them, at: the last time }
app.on('render-process-gone', (_e, page, d) => {
  exitLog('render-process-gone ' + d.reason + ' ' + d.exitCode);
  if (d.reason === 'clean-exit' || !page || page.isDestroyed()) return;
  const url = page.getURL();
  if (!inRenderer(url)) return;
  const file = path.basename(new URL(url).pathname).toLowerCase();
  const was = pageEnds.get(page), n = was && Date.now() - was.at < 60000 ? was.n + 1 : 1;
  pageEnds.set(page, { n, at: Date.now() });
  if (n > 1 && priceWin && !priceWin.isDestroyed() && page === priceWin.webContents) { // the next check makes a new window
    exitLog('price window stopped twice, the window is closed');
    hidePrice();
    priceWin.destroy();
    return;
  }
  const main = !!views[0] && page === views[0].webContents;
  if (main) appPush.close(); // its load opens it again
  if (n > 1) {
    pageFaults.set(page, { file, text: (PAGE_NAMES[file] || file) + ' stopped twice. ' + (REOPEN.includes(file) ? 'Close it and open it again.' : 'Restart the program.') });
    pushAll();
    return;
  }
  const price = !!priceWin && !priceWin.isDestroyed() && page === priceWin.webContents;
  if (price) priceReady = false;
  page.once('did-finish-load', () => {
    exitLog('page loaded again: ' + file);
    if (price) { priceReady = true; priceOverId = 0; if (priceStack.cards.length) pushPrice(); }
    pushAll();
  });
  setImmediate(() => { if (!page.isDestroyed()) page.reload(); });
});
app.on('child-process-gone', (_e, d) => exitLog('child-process-gone ' + d.type + ' ' + d.reason + ' ' + d.exitCode));
