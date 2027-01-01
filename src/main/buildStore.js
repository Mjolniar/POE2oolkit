// The stored builds: the links a player had, the progress of a player on each build, and the choices of the build menu.
//   makeBuildStore(d)  d: what the module needs of main.js. See the call there.
//   state.savedBuilds  [{ title, cls, urls, at }], the newest first
//   state.buildSnaps   { key of the build: the player on it }. The key comes from snapKeyOf
'use strict';

const character = require('../character');
const importer = require('../importer');
const scanFit = require('../scanFit');

const LISTED = 15; // links in the menu
// Fields of a character that are there only when they were read or typed: name link, picked stage, Gear tab entries, the
// screen scans, pins, endgame ticks and the flask note.
const CHAR_FIELDS = ['treePins', 'mainSet', 'treeUnpin', 'treeNodeAttr', 'treeNodeAt', 'treeRoute', 'gemLevels', 'gemCopies', 'gemsIn', 'socketsSeen', 'skillKeys', 'nameSeen', 'follow', 'follows', 'before', 'view', 'ownStage', 'attrNeed', 'resExtra', 'sheet', 'supportCap', 'nextPiece', 'spirit', 'treePoints', 'pins', 'endgame', 'flaskAck'];
const { NONE } = require('../readyBuilds');
const PRESET = 'preset:', LINKS = 'urls:', SAVED = 'saved:';

const snapKeyOf = (choice) => (choice && choice.preset ? PRESET + choice.preset : LINKS + ((choice && choice.urls) || []).join('|'));
// A guide page: the address without its query. Two link lists with a page in common are the same build. A guide can have
// a leveling page and an endgame page, and the second link can be added later.
const pageId = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase(); } catch (_) { return String(u); } };
const pagesOfKey = (key) => (key.startsWith(LINKS) ? key.slice(LINKS.length).split('|').filter(Boolean).map(pageId) : []);
function sameBuildKey(a, b) {
  if (a === b) return true;
  const have = pagesOfKey(b);
  return pagesOfKey(a).some((x) => have.includes(x));
}
const sameBuild = (a, b) => sameBuildKey(snapKeyOf(a), snapKeyOf(b));
const copyOf = (value) => Object.assign({}, value);
// Links as the user typed them: { urls, bad }. urls: as they are stored. A link that has a stored page stays as it is. bad: text that is no build link.
function linksOf(list, isStored) {
  const given = (Array.isArray(list) ? list : []).map((u) => String(u).trim()).filter(Boolean), linkOf = (u) => (isStored(u) ? u : importer.cleanLink(u));
  return { urls: [...new Set(given.map(linkOf).filter(Boolean))], bad: given.filter((u) => !linkOf(u)) };
}

function makeBuildStore(d) {
  const { tracker, questAuto } = d;
  const choiceOf = (i) => (d.state().setup.players || [])[i] || {};
  const setPart = (i, change) => Object.assign(d.state().players[i], change);

  // Clears what belongs to the old character: gems in hand, saved gear, name, passive tracking and CHAR_FIELDS. The quests
  // in the settings are those of the player in the game. The other player keeps its own in players[i].quests.
  function resetPlayer(i) {
    const state = d.state();
    setPart(i, { charName: '', level: 1, equipped: {}, ticks: {}, variants: {}, gemsOwned: {}, savedPassives: [], savedAsc: [] });
    for (const key of CHAR_FIELDS.concat('savedAscIds', 'quests')) delete state.players[i][key]; // with no list of the ascendancy fillAscIds reads it from the log
    d.setChar(i, character.newCharacter());
    d.newWorn(i);
    d.noUndo();
    for (const taken of [tracker.taken, tracker.asc, tracker.ascIds]) if (taken && taken[i]) taken[i].clear();
    if (d.holdsQuests(i)) { state.questManual = {}; state.questAutoSaved = []; questAuto.clear(); }
    d.dropPick();
  }

  // The newest saved progress on a build, or null.
  function snapFor(choice) {
    const key = snapKeyOf(choice);
    return Object.entries(d.state().buildSnaps || {}).filter(([k, snap]) => snap && sameBuildKey(k, key)).map(([, snap]) => snap).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
  }

  // Stores the progress of a player on the build it has now. Before the log was read the lists of the last run count.
  function saveSnap(i) {
    const state = d.state(), p = state.players[i], choice = choiceOf(i), read = d.progressRead(), record = d.charOf(i), older = snapFor(choice) || {};
    const live = (kind, saved) => [...((read && tracker[kind] && tracker[kind][i]) || saved || [])];
    const snap = {
      charName: p.charName, level: p.level, equipped: copyOf(p.equipped), character: structuredClone(record), ticks: copyOf(p.ticks), gemsOwned: copyOf(p.gemsOwned), variants: copyOf(p.variants),
      taken: live('taken', p.savedPassives), asc: live('asc', p.savedAsc), at: Date.now(),
      typed: Object.assign({}, older.typed, { [i]: character.typedOf(record) }) // of each player: both can have the same guide
    };
    if (p.savedAscIds) snap.ascIds = live('ascIds', p.savedAscIds);
    for (const key of CHAR_FIELDS) if (p[key] != null) snap[key] = p[key];
    if (!d.holdsQuests(i)) { if (p.quests) snap.quests = { manual: copyOf(p.quests.manual), auto: [...(p.quests.auto || [])] }; } else snap.quests = { manual: copyOf(state.questManual), auto: [...(read ? questAuto : state.questAutoSaved || [])] };
    if (choice.urls && Object.keys(choice.levels || {}).length) snap.starts = { urls: choice.urls, levels: choice.levels };
    state.buildSnaps = Object.assign({}, state.buildSnaps, { [snapKeyOf(choice)]: snap });
  }

  // An empty player, or the saved progress of an earlier time with the same build. true: there was one.
  function loadSnap(i) {
    const state = d.state(), snap = snapFor(choiceOf(i));
    resetPlayer(i);
    if (!snap) return false;
    setPart(i, {
      charName: snap.charName || '', level: snap.level || 1, ticks: copyOf(snap.ticks), gemsOwned: copyOf(snap.gemsOwned), variants: copyOf(snap.variants),
      savedPassives: [...(snap.taken || [])], savedAsc: [...(snap.asc || [])]
    });
    if (snap.ascIds) setPart(i, { savedAscIds: [...snap.ascIds] });
    for (const key of CHAR_FIELDS) if (snap[key] != null && snap[key] !== '' && snap[key] !== false) setPart(i, { [key]: snap[key] });
    if (state.players[i].sheet) setPart(i, { sheet: scanFit.cleanSheet(state.players[i].sheet) });
    d.setChar(i, character.withTyped(character.fromEquipped(snap.equipped, character.clean(snap.character)), (snap.typed || {})[i])); // the older shape fills the slots the record does not have
    if (snap.quests && !d.holdsQuests(i)) setPart(i, { quests: { manual: copyOf(snap.quests.manual), auto: [...(snap.quests.auto || [])] } });
    else if (snap.quests) {
      state.questManual = copyOf(snap.quests.manual);
      state.questAutoSaved = [...(snap.quests.auto || [])];
      for (const area of state.questAutoSaved) questAuto.add(area);
    }
    for (const kind of ['taken', 'asc', 'ascIds']) if (tracker[kind]) tracker[kind][i] = new Set(snap[kind] || []);
    if (d.logRead()) d.fillAscIds(i);
    return true;
  }

  // The start levels that were typed in Build setup for these links: of the build the player has now, or of its saved progress. A key is
  // link#stage. The same page can come back with another query, and its key then gets the new link.
  function typedLevels(i, urls) {
    const now = choiceOf(i), from = (sameBuild(now, { urls }) ? now : (snapFor({ urls }) || {}).starts) || {}, out = {};
    for (const [key, level] of Object.entries(from.levels || {})) {
      const old = (from.urls || []).find((u) => key.startsWith(u + '#')), link = old && urls.find((u) => pageId(u) === pageId(old));
      if (link && Number.isFinite(+level)) out[link + key.slice(old.length)] = +level;
    }
    return out;
  }

  const savedAt = (urls) => (d.state().savedBuilds || []).findIndex((x) => x.urls.join('|') === urls.join('|'));
  // Puts the links of a build at the top of the list.
  function rememberLinks(build, urls) {
    const state = d.state(), at = savedAt(urls);
    const others = (state.savedBuilds || []).filter((_, k) => k !== at);
    state.savedBuilds = [{ title: build.title, cls: [build.className, build.ascendancy].filter(Boolean).join(' / '), urls: [...urls], at: Date.now() }, ...others].slice(0, LISTED);
  }
  // The build menu of a player: { links, preset, choices: [{ id, label, group }], current }.
  function buildLinks(i) {
    const { urls = [], preset } = choiceOf(i), links = preset ? [] : urls, build = d.builds()[i];
    if (links.length && build && !build.missing && savedAt(links) < 0) rememberLinks(build, links);
    const at = links.length ? savedAt(links) : -1;
    return {
      links, preset: preset ? d.ready.nameOf(preset) : null,
      choices: d.ready.list().map((x) => ({ id: PRESET + x.id, label: x.name, group: x.id === NONE ? 'Without a guide' : 'Ready-made' }))
        .concat((d.state().savedBuilds || []).map((x, k) => ({ id: SAVED + k, label: x.title + ' (' + x.cls + ')', group: 'Your saved links' }))),
      current: preset ? PRESET + preset : at < 0 ? '' : SAVED + at
    };
  }
  // A choice of the menu. An id that is not in it changes nothing.
  function pickBuild(i, id) {
    const text = String(id || '');
    if (text.startsWith(PRESET)) return d.changeBuild(i, null, text.slice(PRESET.length));
    const saved = text.startsWith(SAVED) ? (d.state().savedBuilds || [])[+text.slice(SAVED.length)] : null;
    return saved ? d.changeBuild(i, saved.urls) : undefined;
  }

  return { resetPlayer, snapFor, saveSnap, loadSnap, typedLevels, rememberLinks, buildLinks, pickBuild };
}

module.exports = { makeBuildStore, snapKeyOf, sameBuild, pageId, linksOf, CHAR_FIELDS };
