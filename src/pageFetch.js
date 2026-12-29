'use strict';
// Reads the page of a Mobalytics link for src/importer.js.
//   1. One request under the name of the program. A page that answers with its data is done.
//   2. Mobalytics answers most programs with a browser check (HTTP 403). When a person pressed a button for the guide, the page opens in a
//      window on the screen. The person sees the site, passes its check when there is one, and the program reads the build data of the open
//      page. The window closes by itself after that.
//   3. Without a press no window opens: the error is NEEDS_PRESS.
// Some pages come without their data and ask the site for it. The answer the page gets is read from the network events of the window.
const { extractState, hasData, NO_DATA, NO_PAGE } = require('./importer');

const LIMIT = { ms: 180000, call: 3000, look: 500 }; // for the window, for one question to its page, between two questions
const NEEDS_PRESS = 'Mobalytics opens this page in a browser window only. Press Refresh in Settings, Build';
const SHUT = 'The window of the guide was closed before the page was read';
const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// The value of a promise, or null after ms or when it fails. A page that hangs or moves on never answers.
function orNull(promise, ms) {
  let clock;
  const late = new Promise((go) => { clock = setTimeout(go, ms, null); });
  return Promise.race([promise.catch(() => null), late]).finally(() => clearTimeout(clock));
}

// The window shows a page of the web with scripts of others: no permission, no second window, no saved file.
function lockDown(contents) {
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const session = contents.session, refuse = (event, _file, from) => { if (from === contents) event.preventDefault(); };
  session.setPermissionRequestHandler((_from, _what, answer) => answer(false));
  session.setPermissionCheckHandler(() => false);
  session.on('will-download', refuse);
  return () => session.removeListener('will-download', refuse);
}

const partsOf = (address) => { try { const u = new URL(address); return { host: u.hostname.replace(/^www\./, ''), path: u.pathname }; } catch (_) { return {}; } };
// The text of an answer to a query of the page, in the form of the data a page comes with.
function stateOfAnswer(text) {
  const queries = [].concat(JSON.parse(text)).filter((a) => a && a.data).map((a) => ({ state: { data: [a.data] } }));
  return { poe2State: { apollo: { graphqlV2: { queries } } } };
}

// Listens to the answers the page gets to its own queries (/api/.../graphql/...). The program sends nothing to that address.
// state: the first answer with the data of the link. deaf: no events come.
class AnswerEar {
  constructor(contents, url) {
    Object.assign(this, { url, host: partsOf(url).host, wire: contents.debugger, open: false, deaf: false, state: null, waiting: new Set() });
    this.hear = (_event, name, info) => this.take(name, info);
    this.lose = () => { this.deaf = true; };
  }
  start() {
    if (this.open || this.deaf) return;
    try {
      this.wire.attach('1.3');
      this.open = true;
      this.wire.on('message', this.hear);
      this.wire.on('detach', this.lose);
      this.wire.sendCommand('Network.enable').catch(this.lose);
    } catch (_) { this.lose(); }
  }
  take(name, info) {
    if (name === 'Network.responseReceived') {
      const from = partsOf(info.response.url);
      if (info.response.status === 200 && from.host === this.host && /^\/api\/.*graphql/.test(from.path)) this.waiting.add(info.requestId);
    } else if (name === 'Network.loadingFinished' && this.waiting.delete(info.requestId)) this.read(info.requestId).catch(() => {}); // not readable: not the one
  }
  async read(requestId) {
    const { body, base64Encoded } = await this.wire.sendCommand('Network.getResponseBody', { requestId });
    const state = stateOfAnswer(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body);
    if (!this.state && hasData(this.url, state)) this.state = state;
  }
  stop() {
    if (!this.open) return;
    this.open = false;
    this.wire.removeListener('message', this.hear);
    this.wire.removeListener('detach', this.lose);
    try { this.wire.detach(); } catch (_) { /* the page is gone */ }
  }
}

const PAGE_DATA = 'window.__PRELOADED_STATE__ ? JSON.stringify(window.__PRELOADED_STATE__) : null';
// Opens the page in a window and returns its data. A page with data of another kind gives that after the time is over: the importer names the fault.
async function stateFromWindow(BrowserWindow, url, limit = LIMIT.ms) {
  const win = new BrowserWindow({
    width: 1100, height: 800, show: true, autoHideMenuBar: true, title: 'Exile Toolkit: build guide',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: 'persist:guides' }
  });
  const page = win.webContents, unlock = lockDown(page), ear = new AnswerEar(page, url), end = Date.now() + limit;
  let missing = false, other = null;
  // A browser check answers 403 and goes on to the page. 404 is final.
  page.on('did-navigate', (_event, _address, code) => { missing = code === 404; if (code === 200) ear.start(); });
  try {
    win.loadURL(url).catch(() => {});
    for (;;) {
      await pause(LIMIT.look);
      if (missing) throw new Error(NO_PAGE);
      if (win.isDestroyed()) throw new Error(SHUT);
      const left = end - Date.now(), text = await orNull(page.executeJavaScript(PAGE_DATA, true), Math.max(1, Math.min(LIMIT.call, left)));
      if (text) {
        other = JSON.parse(text);
        if (hasData(url, other)) return other;
      }
      if (ear.state) return ear.state;
      if (other && (ear.deaf || Date.now() >= end)) return other;
      if (Date.now() >= end) throw Object.assign(new Error('The Mobalytics page did not load in ' + Math.round(limit / 1000) + ' seconds'), { late: true });
    }
  } finally {
    ear.stop();
    unlock();
    if (!win.isDestroyed()) win.destroy();
  }
}

// Returns the fetch function for importer.importPage: { ok, status, state, text }.
// person: true when the user asked for this page, so a window may open.
function makePageFetch({ net, BrowserWindow, person }) {
  const fromText = (html, url) => { try { const state = extractState(html); return hasData(url, state) ? state : null; } catch (_) { return null; } };
  return async (url, options) => {
    let html = null, status = 0;
    try {
      const answer = await net.fetch(url, options);
      status = answer.status;
      if (answer.ok) html = await answer.text();
    } catch (_) { /* no answer */ }
    if (status === 404) throw new Error(NO_PAGE);
    let state = html === null ? null : fromText(html, url);
    if (!state && !person) throw Object.assign(new Error(html === null ? NEEDS_PRESS : NO_DATA), { press: html === null });
    if (!state) {
      try { state = await stateFromWindow(BrowserWindow, url); } catch (e) { throw html !== null && e.late ? new Error(NO_DATA) : e; }
    }
    return { ok: true, status: 200, state, text: async () => html || '' };
  };
}

module.exports = { makePageFetch, stateFromWindow, LIMIT, NEEDS_PRESS };
