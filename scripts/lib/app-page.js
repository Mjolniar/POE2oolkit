'use strict';
// The page of the main window (renderer/app.html) in the small DOM, joined to main.js in the Electron stub.
//   const page = openApp(stub)   after stub.boot()
//   page.click('#homeStep [data-act]')   presses the first match. page.text('#homeLast'), page.words(), page.controls()
//   page.go('build')             opens a page of the navigation bar and waits for its data
//   page.messages                every message of the channel "app"
const path = require('path');
const { loadPage, visText } = require('./dom');
const { REPO } = require('./electron-stub');

const PAUSE = 80; // longer than the wait between two messages (WAIT in src/main/appState.js)
function openApp(stub, globals) {
  const win = stub.windows.find((w) => !w.dead && w.opt.title === 'Exile Toolkit'), wc = win.contentView.children[0].webContents;
  const on = {}, messages = [], sent = [];
  const overlay = { onApp: (f) => { on.app = f; }, onToast: (f) => { on.toast = f; }, act: (a) => { sent.push(a); stub.send('action', wc, JSON.parse(JSON.stringify(a))); } };
  const p = loadPage(path.join(REPO, 'renderer', 'app.html'), { overlay, globals });
  // The messages sent before the page was joined, then every new one, as copies like the real channel makes them.
  const take = (ch, m) => { if (ch === 'app') messages.push(m); if (on[ch]) on[ch](JSON.parse(JSON.stringify(m))); };
  const real = wc.send.bind(wc);
  for (const x of wc.sent.slice()) take(x.channel, x.payload);
  wc.send = (ch, m) => { real(ch, m); take(ch, m); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms == null ? PAUSE : ms));
  const find = (s) => p.doc.querySelector(s);
  return Object.assign(p, {
    main: win, wc, messages, sent, wait, find, toast: (t) => on.toast(t),
    text: (s) => { const e = typeof s === 'string' ? find(s) : s; return e ? visText(e) : null; },
    click(s) { const e = typeof s === 'string' ? find(s) : s; if (!e) throw new Error('no element ' + s); e.focus(); p.fire(e, 'click'); return e; },
    button(label, within) { return (within ? find(within) : p.doc).querySelectorAll('button').find((b) => b.textContent === label) || null; },
    async go(name) { this.click('#nav [data-page="' + name + '"]'); await wait(); },
    words: () => visText(p.doc.body).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
    controls: () => p.doc.body.querySelectorAll('button, input, select, textarea, summary').filter((e) => { for (let x = e; x; x = x.parentNode) if (x.attrs && x.hidden) return false; return true; }).length
  });
}
module.exports = { openApp, PAUSE };
