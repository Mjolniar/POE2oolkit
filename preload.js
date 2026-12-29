'use strict';
// The bridge between the pages (renderer folder) and main.js. A page sees window.overlay and nothing else of the program.
// main.js answers the pages of the renderer folder only.
const { contextBridge, ipcRenderer } = require('electron');

const hear = (channel) => (fn) => { ipcRenderer.on(channel, (_event, data) => fn(data)); }; // main.js sends, the page listens
const tell = (channel) => (data) => ipcRenderer.send(channel, data);                       // the page sends, no answer
const ask = (channel) => (data) => ipcRenderer.invoke(channel, data);                      // the page asks: a promise with the answer
const get = (channel) => () => ipcRenderer.invoke(channel);
const press = (channel) => (id, at) => ipcRenderer.send(channel, { id, at });              // a button of a price card. at: the time of the press

contextBridge.exposeInMainWorld('overlay', {
  // Every page: an action of the table in src/main/actions.js.
  act: tell('action'),

  // Main window
  onApp: hear('app'),
  onToast: hear('toast'),

  // Price window
  onPrice: hear('price'),
  onPriceOver: hear('price:over'),
  onPriceBudget: hear('price:budget'),
  onPriceOpened: hear('price:opened'),
  onPricePress: hear('price:press'),
  priceZones: tell('price:zones'),
  priceDid: tell('price:did'),
  priceOpen: press('price:open'),
  priceCraft: press('price:craft'),
  priceClose: press('price:close'),
  priceMiss: (at, x, y) => ipcRenderer.send('price:miss', { at, x, y }), // x, y: the place in the window

  // Craft
  craftGet: get('craft:get'),
  craftAct: tell('craft:act'),
  onCraft: hear('craft'),

  // Atlas and passive trees
  treesGet: get('trees:get'),
  treeGate: (id, on) => ipcRenderer.invoke('trees:gate', { id, on: !!on }),
  treeOptimize: get('trees:optimize'),
  treeChoose: (key, value) => ipcRenderer.invoke('trees:choose', { key, value }),
  onTrees: hear('trees'),

  // Build setup
  setupGet: get('setup:get'),
  setupPreview: ask('setup:preview'),
  setupSave: ask('setup:save'),

  // Runeshape rewards
  onRune: hear('rune')
});

// Craft and Atlas have pages of their own. Keys 1 to 6 open the pages of the main window from there, Escape leaves an
// own window. A key the page used itself, a key with Ctrl, Alt or Win and a key typed into a field stay with the page.
if (/\/(?:craft|trees)\.html$/.test(location.pathname)) {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || !/^(?:[1-6]|Escape)$/.test(e.key)) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    ipcRenderer.send('app:key', e.key);
  });
}
