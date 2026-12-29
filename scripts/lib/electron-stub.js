'use strict';
// Loads main.js in node with a stand-in for Electron. No window, no hotkey, no network request and no child
// process. Every file the program writes goes to the folder given in opt.dir.
//   const stub = makeStub({ dir })
//   const m = stub.load('registerHotkeys, get state() { return state; }')   names of main.js to read from outside
//   await stub.boot()          runs the code behind app.whenReady
//   stub.spawned               child processes asked for: { cmd, args, proc }. proc.line('ready') writes one output line
//   stub.shortcuts             Map of the registered keys. stub.press('Home') runs one. stub.taken holds keys of other programs
//   stub.send(channel, wc, payload, url) / stub.invoke(...)   a message of a page. url: the address of the sending frame
//   stub.windows               every window made. stub.calls: exit, quit, relaunch, error boxes and link openings, in order
//   stub.watchers              folder watches asked for: { dir, cb, emitter }
//   stub.exec                  a test can set it: (cmd, args, options, callback) in place of execFile
//   stub.displays              the monitors. A test can add one. stub.electron.screen.emit('display-removed') reports a change
const Module = require('module');
const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
// A test reads only the log it made: the places of an installed game are left out.
require('../../src/logWatcher').CANDIDATES.length = 0;

const REPO = path.join(__dirname, '..', '..');

// The window of a guide page waits 3 minutes for a person. In the checks it has no person.
Object.assign(require('../../src/pageFetch').LIMIT, { ms: 1500, look: 40 });

function makeStub(opt) {
  const dir = opt.dir;
  const calls = [];
  const windows = [];
  const spawned = [];
  const watchers = [];
  const shortcuts = new Map();
  const taken = new Set();
  const handlers = { on: new Map(), handle: new Map() };
  const display = { id: 1, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 2560, height: 1392 }, size: { width: 2560, height: 1440 }, scaleFactor: 1 };
  const displays = [display];
  // The monitor with the largest part of the bounds. None: the nearest centre.
  const matching = (b) => {
    const part = (d) => Math.max(0, Math.min(b.x + b.width, d.bounds.x + d.bounds.width) - Math.max(b.x, d.bounds.x)) * Math.max(0, Math.min(b.y + b.height, d.bounds.y + d.bounds.height) - Math.max(b.y, d.bounds.y));
    const far = (d) => Math.hypot(b.x + b.width / 2 - d.bounds.x - d.bounds.width / 2, b.y + b.height / 2 - d.bounds.y - d.bounds.height / 2);
    return displays.slice().sort((x, y) => part(y) - part(x) || far(x) - far(y))[0];
  };
  // A place in physical pixels as a place in the units of the windows. A monitor starts at d.px in physical pixels, without it at its scaled place.
  const toDip = (p) => {
    const px = (d) => { const s = d.scaleFactor || 1, o = d.px || { x: d.bounds.x * s, y: d.bounds.y * s }; return { x: o.x, y: o.y, w: d.bounds.width * s, h: d.bounds.height * s, s }; };
    const d = displays.find((k) => { const r = px(k); return p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h; }) || displays[0], r = px(d);
    return { x: Math.floor(d.bounds.x + (p.x - r.x) / r.s), y: Math.floor(d.bounds.y + (p.y - r.y) / r.s) };
  };
  // The monitor a point is on, else the one with the nearest edge.
  const nearest = (p) => {
    const far = (d) => Math.hypot(Math.max(d.bounds.x - p.x, 0, p.x - (d.bounds.x + d.bounds.width - 1)), Math.max(d.bounds.y - p.y, 0, p.y - (d.bounds.y + d.bounds.height - 1)));
    return displays.slice().sort((x, y) => far(x) - far(y))[0];
  };
  const stub = { calls, switches: [], windows, spawned, watchers, shortcuts, taken, handlers, display, displays, cursor: { x: 0, y: 0 }, clip: '', fetch: async () => { throw new Error('no network'); }, inject: null };

  const app = new EventEmitter();
  let ready;
  const readyPromise = new Promise((r) => { ready = r; });
  const folder = (k) => { const f = path.join(dir, k === 'documents' ? 'docs' : k); fs.mkdirSync(f, { recursive: true }); return f; };
  Object.assign(app, {
    isPackaged: true, requestSingleInstanceLock: () => true, whenReady: () => readyPromise,
    commandLine: { appendSwitch: (k, v) => stub.switches.push([k, v, calls.length]) },
    getVersion: () => JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version,
    getPath: folder,
    quit: () => calls.push(['quit']), exit: (c) => calls.push(['exit', c]), relaunch: (o) => calls.push(['relaunch', o])
  });

  let ids = 0;
  stub.session = Object.assign(new EventEmitter(), { asked: null, checked: null, setPermissionRequestHandler(f) { this.asked = f; }, setPermissionCheckHandler(f) { this.checked = f; } });
  class WebContents extends EventEmitter {
    constructor() { super(); this.id = ++ids; this.session = stub.session; this.sent = []; this.reloads = 0; this.url = ''; this.dead = false; app.emit('web-contents-created', {}, this); }
    send(channel, payload) { this.sent.push({ channel, payload }); }
    last(channel) { const all = this.sent.filter((x) => x.channel === channel); return all.length ? all[all.length - 1].payload : null; }
    isDestroyed() { return this.dead; }
    getURL() { return this.url; }
    loadFile(file, o) { this.url = pathToFileURL(file).href + (o && o.query ? '?' + new URLSearchParams(o.query) : '') + (o && o.hash ? '#' + o.hash : ''); setImmediate(() => this.emit('did-finish-load')); return Promise.resolve(); }
    reload() { this.reloads++; setImmediate(() => this.emit('did-finish-load')); }
    close() { this.dead = true; this.emit('destroyed'); }
    focus() { stub.focused = this; } isFocused() { return stub.focused === this; }
    setZoomFactor(z) { this.zoom = z; } setWindowOpenHandler(f) { this.opens = f; } setAudioMuted() {}
    executeJavaScript() { return Promise.resolve(stub.inject); }
  }
  class WebContentsView {
    constructor() { this.webContents = new WebContents(); this.visible = true; this.box = null; }
    setBackgroundColor() {} setBounds(b) { this.box = Object.assign({}, b); } getBounds() { return Object.assign({}, this.box); } setVisible(on) { this.visible = !!on; }
  }
  class BrowserWindow extends EventEmitter {
    constructor(o) {
      super();
      this.opt = o || {};
      this.webContents = new WebContents();
      this.contentView = { children: [], addChildView(v) { this.children.push(v); }, removeChildView(v) { this.children = this.children.filter((x) => x !== v); } };
      this.box = { x: this.opt.x || 0, y: this.opt.y || 0, width: this.opt.width || 800, height: this.opt.height || 600 };
      this.visible = false; this.dead = false; this.max = false; this.min = false;
      this.log = []; // show, showInactive, maximize, focus and hide calls, in order
      windows.push(this);
    }
    static getAllWindows() { return windows.filter((w) => !w.dead); }
    static getFocusedWindow() { return stub.front && !stub.front.dead ? stub.front : null; } // a test sets stub.front
    loadFile(file, o) { const p = this.webContents.loadFile(file, o); setImmediate(() => { if (!this.dead) this.emit('ready-to-show'); }); return p; }
    loadURL(url) { this.webContents.url = url; return Promise.resolve(); }
    seen() { const was = this.visible; this.visible = true; if (!was) this.emit('show'); } // Windows reports a hidden window that is shown
    show() { this.log.push('show'); this.seen(); }
    showInactive() { this.log.push('showInactive'); this.seen(); }
    focus() { this.log.push('focus'); stub.keys = this; } // stub.keys: the window that has the keyboard
    isFocused() { return stub.keys === this && this.visible; }
    hide() { this.log.push('hide'); this.visible = false; if (stub.keys === this) stub.keys = null; }
    // Windows: a hidden window is shown and asks for the focus.
    maximize() { this.log.push(this.visible ? 'maximize' : 'maximize hidden'); this.visible = true; this.max = true; this.emit('maximize'); }
    minimize() { this.min = true; this.emit('minimize'); } restore() { const was = this.min; this.min = false; if (was) this.emit('restore'); }
    unmaximize() { this.max = false; } moveTop() {}
    isVisible() { return this.visible; } isMinimized() { return this.min; } isMaximized() { return this.max; } isDestroyed() { return this.dead; }
    getBounds() { return Object.assign({}, this.box); } getNormalBounds() { return Object.assign({}, this.box); } getContentSize() { return [this.box.width, this.box.height]; }
    setBounds(b) { Object.assign(this.box, b); }
    setFocusable(on) { this.log.push('focusable ' + on); if (!on && stub.keys === this) stub.keys = null; }
    setAlwaysOnTop() {} setIgnoreMouseEvents() {} setSkipTaskbar() {} setVisibleOnAllWorkspaces() {} setMenuBarVisibility() {}
    close() { let stop = false; this.emit('close', { preventDefault() { stop = true; } }); if (!stop) this.destroy(); }
    destroy() { if (this.dead) return; this.dead = true; this.visible = false; this.webContents.dead = true; this.emit('closed'); }
  }

  const electron = {
    app, BrowserWindow, WebContentsView,
    shell: { openExternal: async (u) => { calls.push(['openExternal', u]); }, openPath: async (p) => { calls.push(['openPath', p]); } },
    globalShortcut: {
      register: (a, fn) => { if (typeof a !== 'string' || !a) throw new TypeError('bad accelerator'); if (taken.has(a) || shortcuts.has(a)) return false; shortcuts.set(a, fn); return true; },
      isRegistered: (a) => shortcuts.has(a), unregister: (a) => { shortcuts.delete(a); }, unregisterAll: () => { shortcuts.clear(); }
    },
    clipboard: { readText: () => stub.clip, writeText: (t) => { stub.clip = String(t); } },
    desktopCapturer: { getSources: async () => [] },
    ipcMain: { on: (c, fn) => handlers.on.set(c, fn), handle: (c, fn) => handlers.handle.set(c, fn) },
    screen: Object.assign(new EventEmitter(), { getAllDisplays: () => displays.slice(), getPrimaryDisplay: () => display, getDisplayMatching: matching, getDisplayNearestPoint: nearest, screenToDipPoint: toDip, getCursorScreenPoint: () => Object.assign({}, stub.cursor) }),
    Tray: class extends EventEmitter { constructor() { super(); stub.tray = this; } setToolTip() {} setContextMenu(m) { this.menu = m; } },
    Menu: { buildFromTemplate: (x) => x, setApplicationMenu: (m) => { stub.menu = m; } },
    dialog: { showErrorBox: (title, text) => calls.push(['errorBox', title, text]) },
    nativeImage: { createFromPath: () => ({}) },
    net: { fetch: (u, o) => stub.fetch(u, o) }
  };

  function spawn(cmd, args) {
    const proc = new EventEmitter();
    const input = new EventEmitter();
    Object.assign(input, { write(t) { (proc.told = proc.told || []).push(String(t)); }, end() { proc.stdinEnded = true; } });
    const pipe = () => Object.assign(new EventEmitter(), { setEncoding() {} });
    Object.assign(proc, {
      stdin: input, stdout: pipe(), stderr: pipe(), exitCode: null, killed: false,
      line(t) { proc.stdout.emit('data', t + '\n'); },
      end(code) { if (proc.exitCode != null) return; proc.exitCode = code; proc.emit('exit', code); },
      kill() { proc.killed = true; setImmediate(() => proc.end(1)); }
    });
    spawned.push({ cmd, args, proc });
    return proc;
  }
  // With no callback of its own, a program run by execFile fails at once.
  const execFile = (cmd, args, o, cb) => { const done = typeof o === 'function' ? o : cb; if (stub.exec) stub.exec(cmd, args, o, done); else if (done) setImmediate(() => done(new Error('no child process in this test'), '', '')); };

  // What main.js knows of one player, in one object for the checks: stub.view(i).
  const VIEW = `stubView(i) {
    const helper = clipWatch.state(), gear = gearView(i), flasks = flasksView(i);
    return JSON.parse(JSON.stringify({
      pid: i, build: Object.assign({}, BUILDS[i], { profile: undefined }), player: playerView(i), zone, logStatus, phaseIdx: engine.phaseFor(BUILDS[i], state.players[i].level),
      hotkeys: state.hotkeys, logPath: state.logPath, guides: guideStatus, quests: questView(), stats: statsView(i), res: resView(i), gemPick: gemPick && gemPick.who.includes(i) ? gemPick : null,
      playerCount: BUILDS.length, update: updateStatus, filter: Object.assign({ auto: state.filterAuto !== false }, filterStatus), ui: uiState(), gear, route: passiveRoute(i, gear), flaskPlan: flasks,
      flaskStep: buildSteps.flaskStep({ player: state.players[i], flaskPlan: flasks }), buildLinks: buildLinks(i), keys: keysView(), faults: faultsView(), zoneInfo: zoneView(i),
      lastRecap: state.lastRecap && !state.lastRecap.seen ? state.lastRecap : null, recapNow: recapView(),
      tools: {
        price: { on: priceOn(), watch: pricePoll ? 'poll' : helper.state !== 'off' ? 'watcher' : 'off', helper: { state: helper.state, restartAt: helper.restartAt, text: helper.text }, last: priceLast, recent: priceRecent, est: priceEstInfo(), stash: stashView() },
        craft: craftBriefView(), itemAuto: !pricePoll && helper.state !== 'off', popSeconds: Math.round(popMs() / 1000), captureDir: captureDir()
      }
    }));
  }`;

  // names: the text between the braces of an object literal, evaluated at the end of main.js.
  stub.load = (names) => {
    const load = Module._load;
    const watch = fs.watch;
    const file = path.join(REPO, 'main.js');
    Module._load = function (request) {
      if (request === 'electron') return electron;
      if (request === 'child_process') return { spawn, execFile };
      return load.apply(this, arguments);
    };
    fs.watch = (d, o, cb) => { const emitter = new EventEmitter(); emitter.close = () => {}; watchers.push({ dir: d, cb, emitter }); return emitter; };
    stub.unload = () => { Module._load = load; fs.watch = watch; };
    const m = new Module(file, null);
    m.filename = file;
    m.paths = [];
    m._compile(fs.readFileSync(file, 'utf8') + '\nmodule.exports = { ' + (names ? names + ', ' : '') + VIEW + ' };', file);
    stub.view = (i) => m.exports.stubView(i || 0);
    return m.exports;
  };
  stub.boot = async () => { ready(); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  stub.press = (accel) => { const fn = shortcuts.get(accel); if (!fn) return false; fn(); return true; };
  const event = (wc, url) => ({ sender: wc, senderFrame: { url: url == null ? wc.getURL() : url } });
  stub.send = (channel, wc, payload, url) => { const fn = handlers.on.get(channel); if (!fn) throw new Error('no handler ' + channel); return fn(event(wc, url), payload); };
  stub.invoke = async (channel, wc, payload, url) => { const fn = handlers.handle.get(channel); if (!fn) throw new Error('no handler ' + channel); return fn(event(wc, url), payload); };
  stub.electron = electron;
  return stub;
}

module.exports = { makeStub, REPO };
