// The Build setup window (renderer/setup.html) and what its page asks for: setup:get, setup:preview and setup:save.
//   makeSetupWindow(d)  d: what the module needs of main.js. See the call there.
//   openSetup(count)    opens the window, or brings the open one to the front. count 2: the page starts with two builds
//   showSetup()         brings the open window to the front
//   win()               the window, null when it is closed
'use strict';

const path = require('path');
const { snapKeyOf, sameBuild, linksOf } = require('./buildStore');

const { NONE } = require('../readyBuilds');
const PAGE = path.join(__dirname, '..', '..', 'renderer', 'setup.html');
const NO_LINKS = { error: 'Paste at least one build link.' };
const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const failed = (e) => ({ error: String((e && e.message) || e) });

// What the page shows of a build.
function previewOf(b) {
  return {
    className: b.className, ascendancy: b.ascendancy, title: b.title, style: b.style, vendor: (b.vendor || []).length,
    phases: b.phases.map((x) => ({ key: x.key, name: x.name, min: x.min, max: x.max, guessed: !!x.guessed, older: !!x.older, gems: (x.gems || []).length, tree: ((x.tree || {}).main || []).length }))
  };
}

function makeSetupWindow(d) {
  let win = null;
  let asked = 0; // the number of builds the window was opened with. 0: the stored one

  function showSetup() { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  function openSetup(count) {
    if (win && !win.isDestroyed()) { showSetup(); return; }
    asked = count === 2 ? 2 : 0;
    win = new d.BrowserWindow({ width: 860, height: 760, title: 'Build setup', backgroundColor: d.background, autoHideMenuBar: true, icon: d.icon, webPreferences: d.webPrefs() });
    win.loadFile(PAGE);
    win.on('closed', () => {
      win = null;
      if (!d.hasMain()) d.quit(); // the first start was ended with no build
    });
  }

  d.handleApp('setup:get', () => {
    const { setup, players } = d.state();
    return { setup: { count: asked || setup.count, players: setup.players }, players: players.map((p) => ({ charName: p.charName })) };
  });

  // The start levels of a build: the ones that were typed before for these links, then what the page sends.
  const levelsOf = (i, urls, typed) => Object.assign({}, d.typedLevels(i, urls), isObject(typed) ? typed : null);

  d.handleApp('setup:preview', async (_e, { urls, levels, index }) => {
    const { urls: links, bad } = linksOf(urls, d.isStored);
    if (bad.length) return { error: d.noLink(bad[0]) };
    if (!links.length) return NO_LINKS;
    try {
      await d.needPages(links);
      const i = index === 1 ? 1 : 0, b = d.buildFor(i, { urls: links, levels: levelsOf(i, links, levels) });
      return b ? { build: previewOf(b) } : NO_LINKS;
    } catch (e) { return failed(e); }
  });

  // A build is read before anything is stored: links that give no build leave the setup as it was. A player with
  // another build than before keeps the old build's gear and passives under that build, the same as Change build. A page
  // added to the build or taken from it is no other build: the player stays as it is.
  // noBuild: a player who is shown and has no link gets the choice "No build".
  d.handleApp('setup:save', async (_e, { setup, charNames, noBuild }) => {
    if (!setup || !Array.isArray(setup.players)) return NO_LINKS;
    const state = d.state(), prev = state.setup.players, names = state.players.map((p) => p.charName), count = setup.count === 1 ? 1 : 2, pair = [0, 1];
    let wrong = '';
    // A player with no link keeps the ready-made build. A bad link of a player who is not shown is left out.
    const next = pair.map((k) => {
      const typed = setup.players[k] || {}, { urls, bad } = linksOf(typed.urls, d.isStored), preset = noBuild === true && k < count ? NONE : (prev[k] || {}).preset;
      if (bad.length && k < count) wrong = wrong || bad[0];
      return urls.length || !preset ? { urls, levels: urls.length ? levelsOf(k, urls, typed.levels) : {} } : { urls: [], levels: {}, preset };
    });
    if (wrong) return { error: d.noLink(wrong) };
    const builds = [];
    let old = false;
    try {
      for (let k = 0; k < count; k++) {
        if (!d.hasBuild(next[k])) return { error: 'Paste a build link for Player ' + (k + 1) + '.' };
        if (await d.needPages(next[k].urls)) old = true;
        builds[k] = d.buildFor(k, next[k]);
        if (!builds[k]) throw new Error('No builds could be loaded from those links.');
      }
    } catch (e) { return failed(e); }

    d.captureStop('Gear capture stopped. Build setup was saved.', true);
    const changed = pair.filter((k) => snapKeyOf(prev[k]) !== snapKeyOf(next[k])), other = changed.filter((k) => !sameBuild(prev[k], next[k]));
    for (const k of other) if (d.hasBuild(prev[k])) d.saveSnap(k);
    if (count === 1) d.onePlayer(); // the quests of player 1 come back
    state.setup = Object.assign({}, state.setup, { count, players: next }); // the player in the game and the one on the page stay
    for (const k of changed) if (builds[k] && next[k].urls.length) d.rememberLinks(builds[k], next[k].urls);
    for (const k of other) if (d.hasBuild(prev[k]) || d.snapFor(next[k])) d.loadSnap(k);
    // The page sends the name it was given back. After a change of the build that name belongs to the old character.
    (Array.isArray(charNames) ? charNames : []).slice(0, 2).forEach((name, k) => {
      const given = String(name || '').trim() === names[k];
      if (!other.includes(k) || !d.hasBuild(prev[k]) || !given) d.setCharName(state.players[k], name);
    });
    d.saveState();
    d.relayout();
    if (other.includes(0) && d.characterBack(0)) { d.saveState(); d.pushAll(); }
    if (win && !win.isDestroyed()) win.close();
    if (old) d.readBehind();
    return { ok: true };
  });

  return { openSetup, showSetup, win: () => win };
}

module.exports = { makeSetupWindow };
