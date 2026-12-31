'use strict';
// What the pages can ask for: one table, type -> { check(a, i), run(a, i, p) }.
//   makeActions(d) -> { table, run(a) }
//   run(a)   a: { type, pid, ... }. pid: the player, 0 when it is missing. An unknown type and a refused value are
//            logged and change nothing
//   check    false: the values of the message are not usable
// d: functions and values of main.js, see the call there. d.state and d.gemPick are read and written
// through it.
const engine = require('../engine');
const character = require('../character');
const guideParts = require('../guideParts');
const gemData = require('../gemData');
const scanFit = require('../scanFit');
const nextPiece = require('../nextPiece');

const TRADE = /^https:\/\/www\.pathofexile\.com\/trade2\//;
const ATTR = ['str', 'dex', 'int'];
const RES = 'fire cold lightning chaos'.split(' ');
const UNDO_FOR = 10000; // the Undo button of a cleared item stays this long
const TICK_AGAIN = 600, TICK_NEXT = 350; // milliseconds between two ticks of the same row, and of two rows
const NODE = /^\d{1,6}$/;  // id of a passive
const GEM_TOP = 40;     // highest gem level that can be typed, the limit of the Atlas page

function makeActions(d) {
  const BUILDS = d.BUILDS;
  const toast = (i, t) => d.send(i, 'toast', t);
  const all = (t) => BUILDS.forEach((_, k) => toast(k, t));
  const ui = (changed) => { d.state.ui = { ...d.state.ui, ...changed }; };
  const flip = (map, key) => { if (map[key]) delete map[key]; else map[key] = true; };
  const without = (pins, a) => (pins || []).filter((pin) => pin.k !== a.k || String(pin.id) !== String(a.id));
  const between = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const text = (v) => String(v == null ? '' : v);
  // run, then nothing: the action stores and shows its result itself.
  const plain = (run, check) => ({ check: check || (() => true), run });
  // run, then the state is saved and the player's page is drawn. run returns false: nothing changed.
  const saved = (run, check) => ({ check: check || (() => true), run: (a, i, p) => { if (run(a, i, p) === false) return; d.saveState(); d.pushAll(); } });
  // The settings: saved, then every page is drawn.
  const setting = (run, check) => ({ check: check || (() => true), run: (a, i, p) => { if (run(a, i, p) === false) return; d.saveState(); d.pushAll(); } });
  // A report on the user's own listings: the module stores it, then the page is drawn.
  const report = (run) => plain((a) => { if (run(a)) d.pushAll(); }, (a) => +a.id > 0);
  const phaseOf = (i, level) => engine.phaseFor(BUILDS[i], level);
  const place = (i, p, name) => guideParts.placeSupport(p, BUILDS[i], engine.phaseFor(BUILDS[i], p.level), name);
  const store = (p, key) => { p[key] = Object.assign({}, p[key] || {}); return p[key]; };
  // The copied item is judged again after a change of the worn gear.
  const again = () => { if (d.lastItem() && d.lastEval()) d.judgeAgain(); };
  // A press on a button that opens the search of a check: one log line, then the browser.
  // text: the item text of a check. The link then shows the listings with its own modifiers (exactUrl in main.js).
  const openSearch = (url, text) => { const ok = TRADE.test(url); d.logSearch(ok); if (!ok) return; if (text && d.exactUrl) d.exactUrl(text, url).then((u) => d.openExternal(u)); else d.openExternal(url); };
  let cleared = null; // { i, recs: { slot: record } }: the worn items that were cleared last
  let ticked = { key: '', at: 0 }; // the row that was ticked last

  const table = {
    // The 12-hour run of the Craft page, from the home page.
    priceRun: plain((a, i) => { d.setPriceRun(!!a.on); toast(i, a.on ? { text: 'Price run is on.' } : { text: 'Price run is off.', act: { type: 'priceRun', on: true, label: 'Turn on' }, ms: UNDO_FOR }); }),
    moveDash: plain(() => d.moveDashNext()),
    // The five pins that were set last. The newest is first.
    pin: saved((a, i, p) => {
      const id = String(a.id);
      p.pins = [{ k: a.k === 'gem' ? 'gem' : 'node', id, name: String(a.name || id) }, ...without(p.pins, a)].slice(0, 5);
    }, (a) => a.id != null),
    unpin: saved((a, i, p) => { p.pins = without(p.pins, a); }),

    // ---------- the character ----------
    level: saved((a, i, p) => {
      const from = p.level, to = between(from + Math.round(+a.delta), 1, 100);
      p.level = to;
      const names = engine.newlyUnlocked(BUILDS[i], from, to);
      if (names.length > 0) toast(i, { kind: 'unlock', text: 'Unlocked: ' + names.join(', ') });
      if (phaseOf(i, from) !== phaseOf(i, to)) { delete p.view; d.stageMoved(i); }
    }, (a) => Number.isFinite(+a.delta)),
    charName: saved((a, i, p) => { d.setCharName(p, a.value); }),
    // The stage shown on the page. It is saved, so a restart keeps it.
    view: saved((a, i, p) => {
      const last = BUILDS[i].phases.length - 1, v = a.idx == null ? null : Math.max(0, Math.min(last, a.idx | 0));
      if (v == null || v === phaseOf(i, p.level)) delete p.view; else p.view = v;
    }),
    // The stage of the guide that counts as the current one. Without idx the level of the character chooses it.
    ownStage: saved((a, i) => {
      const had = Object.assign({}, d.state.players[i].ownStage), ok = d.setOwnStage(i, a.idx == null ? null : +a.idx);
      if (ok && a.idx != null) toast(i, { text: 'Current stage: ' + BUILDS[i].phases[+a.idx].name + '.' });
      else if (ok && had.key) toast(i, { text: 'The level of the character chooses the stage again.' });
      return ok;
    }),
    tick: saved((a, i, p) => { flip(p.ticks, a.kind + ':' + a.name); }, (a) => !!a.kind && !!a.name),
    // A row of the checklist or a step. The second press of a double click falls on the row that took its place: it is dropped.
    // undo: the button of the message.
    egTick: saved((a, i, p) => {
      const t = p.endgame = p.endgame || {}, k = String(a.key), now = Date.now(), row = d.tickOf(i, k);
      if (!a.undo && now - ticked.at < (k === ticked.key ? TICK_AGAIN : TICK_NEXT)) return false;
      ticked = { key: k, at: now };
      if (t[k]) delete t[k]; else t[k] = true;
      if (row) toast(i, t[k] ? { text: (row.skip ? 'Step skipped: ' : 'Step done: ') + row.text, act: { type: 'egTick', key: k, label: 'Undo', undo: 1 }, ms: UNDO_FOR } : { text: 'Step open: ' + row.text });
      return true;
    }, (a) => !!a.key),
    setsDone: saved((a, i, p) => { if (p.mainSet) p.mainSet = Object.assign({}, p.mainSet, { from: 0 }); }), // the main weapons are in the set of the stage
    flaskAck: saved((a, i, p) => { if (+a.level > (p.flaskAck || 0)) p.flaskAck = +a.level; }),
    variant: saved((a, i, p) => { const v = p.variants = p.variants || {}; v[a.key] = !v[a.key]; }, (a) => !!a.key),
    quest: setting((a, i) => {
      const row = d.questView(i).find(({ key }) => key === a.key);
      if (!row) return false;
      d.questsOf(i).manual[row.key] = !row.done;
      return true;
    }),

    // ---------- worn gear ----------
    // slot: a place such as ring2 or charm1. Without it the item goes in place of the piece it was compared with.
    // name: the item the button of a message names. Another item was copied since: nothing is saved.
    equip: saved((a, i) => {
      const item = d.lastItem(), last = d.lastEval();
      if (!item || !last) return false;
      if (a.name && a.name !== item.name) { toast(i, { text: 'Another item was copied since. Copy ' + a.name + ' again.' }); return false; }
      const stage = d.liveStage(i), r = character.wear(d.charOf(i), item, BUILDS[i], Date.now(), a.slot || (last.results[i] || {}).place, stage);
      if (!r.slot) return false;
      if (r.change) d.recap.upgrades++;
      d.setChar(i, r.character);
      if (last.worn) last.worn = Object.assign({}, last.worn, { rule: 'button', ask: false });
      d.judgeAgain(); // the shown item against the new worn item, for both players
      toast(i, { text: 'Saved as worn: ' + character.labelOf(r.slot, BUILDS[i], stage) + ', ' + item.name + '.', act: r.change ? { type: 'undoWorn', slot: r.slot, label: 'Undo' } : null, ms: UNDO_FOR });
      return true;
    }),
    // slot: a place (ring2) or a kind (ring). idx: the place of a ring, 0 for Ring 1. Without it every place of the kind is
    // cleared.
    unequip: saved((a, i) => {
      let c = d.charOf(i);
      const places = character.placesOf(String(a.slot)), gone = (a.idx == null ? places : [places[+a.idx]]).filter((k) => k && c.slots[k]);
      if (!gone.length) return false;
      cleared = { i, recs: Object.fromEntries(gone.map((k) => [k, c.slots[k]])) };
      for (const k of gone) c = character.clearSlot(c, k);
      d.setChar(i, c);
      again();
      toast(i, { text: 'Cleared: ' + gone.map((k) => character.labelOf(k, BUILDS[i], d.liveStage(i)) + ', ' + cleared.recs[k].name).join('. '), act: { type: 'gearUndo', label: 'Undo' }, ms: UNDO_FOR });
      return true;
    }, (a) => !!a.slot),
    gearUndo: saved((a, i) => {
      if (!cleared || cleared.i !== i) return false;
      const c = d.charOf(i);
      d.setChar(i, Object.assign({}, c, { slots: Object.assign({}, cleared.recs, c.slots) })); // a slot filled since then keeps its item
      cleared = null;
      again();
      return true;
    }),
    // Takes one entry of the change list back (player.worn.changes).
    undoWorn: saved((a, i) => {
      const r = character.undo(d.charOf(i), String(a.slot), Date.now());
      if (!r.change) return false;
      d.setChar(i, r.character);
      again();
      return true;
    }, (a) => !!a.slot),
    // key: weaponApsMin, mainSkill, minion or "count:" with the name of a gem. A blank value goes back to the guide. A value that is not in the choices is not saved.
    wornSetting: saved((a, i) => {
      if (!d.guideSetting(i, String(a.key), a.value)) toast(i, { text: 'Not saved. ' + String(a.value).slice(0, 60) + ' is not in the choices of this guide.' });
      again();
      return true;
    }, (a) => !!a.key),
    captureStart: plain((a, i) => d.captureStart(i, !!a.open, a.slot ? String(a.slot) : '', a.slot ? 'Read this slot' : a.open ? 'Home' : 'Gear page')), // open: only the places that are not read. slot: this place alone
    captureStop: plain((a) => d.captureStop('Gear capture stopped.', false, !!a.home)), // home: the button stands where the start button was
    // The page on screen with its sub page, such as build:gear.
    place: plain((a) => d.setPlace(String(a.place)), (a) => /^[a-z]{1,12}:[a-z]{0,12}$/.test(a.place)),
    captureSkip: plain((a) => d.captureSlot('skip', String(a.slot)), (a) => !!a.slot),
    captureAgain: plain((a) => d.captureSlot('again', String(a.slot)), (a) => !!a.slot),
    captureSet: plain((a) => d.captureSet(String(a.slot)), (a) => !!a.slot), // the weapon set of the copied item, one of the places of the question
    // Opens the trade site with the search of a charm or flask row (slot) or of an effect (effect).
    flaskTrade: plain((a, i) => d.openFlaskSearch(i, a), (a) => !!(a.slot || a.effect || a.guide)),
    // What the socketed gems need. An empty box or 0 goes back to the guide figure.
    attrNeed: saved((a, i, p) => {
      const v = Math.round(+a.value), n = store(p, 'attrNeed');
      if (text(a.value).trim() === '' || !(v > 0)) delete n[a.k]; else n[a.k] = Math.min(999, v);
      if (!Object.keys(n).length) delete p.attrNeed;
    }, (a) => ATTR.includes(a.k)),
    // Resistance from charms and reward choices. It is added to the estimate. Saved jewels are counted already.
    resExtra: saved((a, i, p) => {
      const v = Math.round(+a.value), n = store(p, 'resExtra');
      if (text(a.value).trim() === '' || !v) delete n[a.k]; else n[a.k] = Math.max(-100, Math.min(100, v));
      if (!Object.keys(n).length) delete p.resExtra;
    }, (a) => RES.includes(a.k)),
    // Opens the trade site in the browser with a search for this slot (gearPlan.search). The program sends no search.
    trade: plain((a, i) => d.openSlotSearch(i, String(a.slot), +a.idx || 0), (a) => !!a.slot),
    // The next slot of the button "Find next piece of gear", its highest price, and the list from its start.
    nextPiece: saved((a, i) => d.openNextPiece(i)),
    nextWide: saved((a, i) => d.openNextPiece(i, true)), // the last slot again, wider
    nextMax: saved((a, i, p) => { const v = +String(a.value).replace(',', '.'), n = store(p, 'nextPiece'); if (v > 0) n.max = Math.min(99999, Math.round(v * 100) / 100); else delete n.max; }),
    nextCur: saved((a, i, p) => { store(p, 'nextPiece').cur = String(a.value); }, (a) => Object.keys(nextPiece.CURRENCY).includes(a.value)),
    nextStart: saved((a, i, p) => { const n = store(p, 'nextPiece'); delete n.done; delete n.last; delete n.key; delete n.wide; }),
    // The same for a step of the goals. key: the step, id: one of its items. The address comes from data/gear-goals.json, never from the page.
    stepTrade: plain((a, i) => d.openStepSearch(i, String(a.key), a.id == null ? undefined : String(a.id)), (a) => /^[\w:]{1,40}$/.test(a.key) && (a.id == null || /^\w{1,20}$/.test(a.id))),
    // What a taken attribute node gives: s, d or i, read in the game by the user. The log does not state it. The same value again takes it back.
    nodeAttr: saved((a, i, p) => {
      const m = store(p, 'treeNodeAttr'), id = String(a.id);
      if (m[id] === a.value) delete m[id]; else m[id] = a.value;
      p.treeNodeAt = Date.now();
      d.pushTrees();
    }, (a) => NODE.test(a.id) && ['s', 'd', 'i'].includes(a.value)),
    // A node the plan may not refund. on: the wanted state.
    nodeKeep: saved((a, i, p) => {
      const id = String(a.id), rest = (p.treePins || []).map(String).filter((x) => x !== id);
      p.treePins = a.on ? rest.concat(id).slice(-200) : rest;
      d.pushTrees();
    }, (a) => NODE.test(a.id)),

    // ---------- gems ----------
    gemPick: saved((a, i, p) => {
      const pick = d.gemPick;
      if (!pick) return;
      const players = a.who === 'all' ? pick.who : a.who === 'skip' ? [] : [Number(a.who)];
      players.forEach((n) => d.markGem(n, pick.name));
      d.gemPick = null;
    }),
    gemsBulk: saved((a, i, p) => { for (const name of [].concat(Array.isArray(a.names) ? a.names : []).slice(0, 80)) guideParts.clearSockets(p, String(name)); p.gemsOwned = { ...p.gemsOwned, ...Object.fromEntries([].concat(Array.isArray(a.names) ? a.names : []).slice(0, 80).map((name) => [String(name), true])) }; for (const name of [].concat(Array.isArray(a.names) ? a.names : []).slice(0, 80)) place(i, p, String(name)); }),
    gemOwned: saved((a, i, p) => { p.gemsOwned = p.gemsOwned || {}; if (guideParts.marksOf(p, a.name).length) { guideParts.clearSockets(p, a.name); if (!a.off) { p.gemsOwned[a.name] = true; place(i, p, a.name); return; } } flip(p.gemsOwned, a.name); place(i, p, a.name); }, (a) => !!a.name),
    // The place of a skill on the skill bar, 0 for no key. Another skill with that place gets the next free one.
    skillKey: saved((a, i, p) => { const n = +a.slot; p.skillKeys = Object.assign(Object.fromEntries(Object.entries(p.skillKeys || {}).filter(([s, k]) => s !== a.skill && (!n || +k !== n))), { [a.skill]: n }); }, (a, i) => /^(\d|1[0-3])$/.test(String(a.slot)) && BUILDS[i].phases.some((ph) => (ph.gems || []).some(([s]) => s === a.skill))),
    skillKeysReset: saved((a, i, p) => { delete p.skillKeys; }),
    gemHeld: saved((a, i, p) => { p.gemsIn = Object.assign({}, p.gemsIn); flip(p.gemsIn, a.skill + '|' + a.name); }, (a, i) => BUILDS[i].phases.some((ph) => (ph.hosted || {})[a.name] === a.skill)),
    gemIdea: saved((a, i, p) => guideParts.flipIdea(p, BUILDS[i], a.skill, a.name), (a, i) => !!gemData.supportOf(a.name) && BUILDS[i].phases.some((ph) => (ph.gems || []).some(([s]) => s === a.skill))),
    gemSocket: saved((a, i, p) => guideParts.flipSocket(p, BUILDS[i], a.skill, a.name), (a, i) => BUILDS[i].phases.some((ph) => (ph.gems || []).some(([s, sups]) => s === a.skill && (sups || []).includes(a.name)))),
    // The level of a skill gem as the user typed it. The gem counts as in hand. An empty field takes the typed level back to the one of
    // the last copy. A copied level is removed with its copy. A skill can stand among the supports of another one: a curse in Ezomyte Standard.
    gemLevel: saved((a, i, p) => {
      const n = Math.round(+a.value), l = store(p, 'gemLevels'), copies = store(p, 'gemCopies'), c = copies[a.name];
      if (text(a.value).trim() !== '' && n > 0) { l[a.name] = Math.min(GEM_TOP, n); store(p, 'gemsOwned')[a.name] = true; } else if (c && c.level && c.level !== l[a.name]) l[a.name] = c.level; else { delete l[a.name]; delete copies[a.name]; }
    }, (a, i) => BUILDS[i].phases.some((ph) => ph.gems.some((g) => g[0] === a.name || (g[1] || []).includes(a.name))) || Object.values(BUILDS[i].optional || {}).some((o) => (o.steps || []).some((s) => s.gem && s.gem[0] === a.name))),
    // The refused resistances of the last scan are right: they count as read.
    resUse: saved((a, i, p) => { if (!(p.sheet || {}).resOff) return false; p.sheet = scanFit.useRead(p.sheet); }),
    // from: 'button' for a button of a page. The main window is minimized for the picture then.
    scanGems: plain((a) => d.scanGems(a.from === 'button' ? 'button' : '')),

    // ---------- pages ----------
    // tree: the tree the Atlas page opens.
    page: plain((a) => { if (a.page === 'atlas' && a.tree) d.openTree(a.tree); d.views.go(a.page); }, (a) => d.PAGES.includes(a.page) && (a.tree === undefined || /^[a-z]{2,20}$/.test(a.tree))),
    ownWindow: plain((a) => d.views.setOwn(a.page, !!a.on), (a) => a.page === 'craft' || a.page === 'atlas'),
    showWindow: plain((a) => d.views.go(a.page), (a) => a.page === 'craft' || a.page === 'atlas'),
    top: plain((a) => d.views.setTop(+a.height), (a) => +a.height > 0),
    player: plain((a) => d.setPlayer(+a.i), (a) => +a.i >= 0 && +a.i < BUILDS.length),
    pageReload: plain((a) => d.reloadPage(String(a.file)), (a) => !!a.file),
    craft: plain(() => d.toggleCraft()),
    trees: plain(() => d.toggleTrees()),
    closeWindow: plain(() => d.closeWindow()),
    closeStay: plain(() => d.closeStay()),
    quit: plain(() => d.quit()),

    // ---------- price checks ----------
    // on: the wanted state. Without it the switch changes.
    priceToggle: plain((a) => { d.setPriceOn(a.on == null ? !d.priceOn() : !!a.on); d.updateTray(); d.pushAll(); }),
    copyKeyToggle: plain((a) => { d.setCopyKey(a.on == null ? !d.copyKeyOn() : !!a.on); d.updateTray(); d.pushAll(); }),
    sellToggle: plain(() => { d.setSellOn(!d.sellOn()); d.updateTray(); d.pushAll(); }),
    stashToggle: plain(() => { d.setStashOn(!d.stashOn()); d.updateTray(); d.pushAll(); }),
    stashStart: plain(() => { d.setStashOn(false); d.setStashOn(true); d.pushAll(); }),
    // on: true opens the row, false closes the open row, whichever check it shows. Without it the row changes.
    checkShow: plain((a) => d.showCheck(a.on === false ? 0 : +a.id || 0, a.on === true)),
    // The search of the check list. A new search shows the first rows again. todo: 'list' for the items to put up for sale.
    checkFind: plain((a) => {
      const o = { all: a.all === true };
      for (const k of ['find', 'day', 'cls', 'todo']) if (typeof a[k] === 'string') o[k] = a[k].slice(0, 80);
      d.findChecks(o);
    }, (a) => a.todo === undefined || a.todo === '' || a.todo === 'list'),
    indexFind: plain((a) => d.findIndex(a.find), (a) => typeof a.find === 'string'), // listing index 30: the search field of the price index
    checkTrade: plain((a) => { const c = d.checks.byId(+a.id); if (c) openSearch(c.url, c.text); }, (a) => +a.id > 0),
    checkCraft: plain((a) => { const c = d.checks.byId(+a.id); if (c && c.text) d.craftTake(c); }, (a) => +a.id > 0),
    checkCopy: plain((a, i) => {
      const c = d.checks.byId(+a.id);
      if (!c || !c.text) return;
      d.copyText(c.text);
      toast(i, { kind: 'copy', text: 'Item text copied' });
    }, (a) => +a.id > 0),
    // The user's own listings. A second press of Listed or Sold takes the report back.
    checkListed: report((a) => { const c = d.checks.byId(+a.id), e = d.ownListings.of(c); return e ? e.state === 'listed' && d.ownListings.undo(e.n) : d.ownListings.listed(c); }),
    checkSold: report((a) => { const c = d.checks.byId(+a.id), e = d.ownListings.of(c); return e && e.state === 'sold' ? d.ownListings.undo(e.n) : d.ownListings.sold(c); }),
    ownSold: report((a) => d.ownListings.end(a.id, 'sold')),
    ownRemoved: report((a) => d.ownListings.end(a.id, 'removed')),
    ownUndo: report((a) => d.ownListings.undo(a.id)),
    ownStand: plain((a) => { if (d.ownListings.stand(String(a.id).split(','))) d.pushAll(); }, (a) => /^\d+(?:,\d+)*$/.test(String(a.id))),
    ownAsk: plain((a, i) => {
      if (!d.ownListings.isAsk(a.value)) { toast(i, { text: 'Write the price as 15 ex, 40 chaos or 2 divine.' }); return; }
      d.ownListings.setAsk(a.id, a.value);
      d.pushAll();
    }, (a) => +a.id > 0),
    tableRefresh: plain((a) => d.refreshTable(a.table), (a) => ['stacks', 'uniques', 'all'].includes(a.table)),

    // ---------- settings ----------
    ui: setting((a) => {
      const take = {
        league: (v) => String(v).trim().slice(0, 60) || 'Standard',
        theme: (v) => (d.THEMES.includes(v) ? v : undefined),
        scale: (v) => (+v > 0 ? between(+v, 0.8, 1.5) : undefined),
        popSeconds: (v) => between(Math.round(+v) || 5, 2, 120)
      };
      const changed = {};
      for (const [key, read] of Object.entries(take)) {
        const v = a[key] == null ? undefined : read(a[key]);
        if (v !== undefined) changed[key] = v;
      }
      ui(changed);
      if (changed.scale) d.zoom();
    }),
    keyWait: plain((a) => d.waitKey(a.id || ''), (a) => !a.id || d.canSetKey(a.id)),
    keySet: plain((a) => d.setKey(a.id, a.accel), (a) => d.canSetKey(a.id) && typeof a.accel === 'string' && a.accel.length < 60),
    logPath: plain((a) => { d.state.logPath = text(a.value).trim(); d.saveState(); d.startLog(); }),
    filter: plain(() => d.writeFilter(true)),
    filterAuto: saved(() => { d.state.filterAuto = d.state.filterAuto === false; }),
    refreshGuides: plain(() => d.refreshGuides(true)),
    changeBuild: plain((a, i) => d.changeBuild(i, a.urls, a.preset)),
    pickBuild: plain((a, i) => d.pickBuild(i, a.id), (a) => !!a.id),
    beside: plain((a) => d.setBeside(!!+a.on)),
    plays: plain((a) => d.playsNow(+a.i), (a) => +a.i === 0 || +a.i === 1),
    playerCount: plain((a) => { setTimeout(() => d.setPlayerCount(+a.n), 0); }, (a) => +a.n === 1 || +a.n === 2),
    openCapture: plain(() => d.openCapture()),
    copy: plain((a, i) => { d.copyText(text(a.text)); toast(i, { kind: 'copy', text: 'Copied: ' + (a.label || 'text') }); }),
    checkUpdate: plain(() => d.checkForUpdate(true)),
    installUpdate: plain(() => d.installUpdate()),
    updateAuto: saved(() => { d.state.updateAuto = d.state.updateAuto === false; d.autoLook(); d.updateTray(); }),
    restartNow: plain(() => d.restartNow())
  };

  function run(a) {
    const type = a && typeof a.type === 'string' ? a.type : '', i = a && a.pid != null ? Number(a.pid) : 0;
    const t = Object.prototype.hasOwnProperty.call(table, type) ? table[type] : null, p = d.state.players[i];
    if (!t) { d.log('page action unknown: ' + (type || '(no type)').slice(0, 40)); return false; }
    if (!p || !BUILDS[i]) return false;
    if (!t.check(a, i)) { d.log('page action refused: ' + type); return false; }
    t.run(a, i, p);
    return true;
  }
  return { table, run };
}

module.exports = { makeActions, UNDO_FOR };
