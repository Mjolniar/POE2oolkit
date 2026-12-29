// The two loot filter files in the filter folder of the game, and the filter of NeverSink that both are made from.
//   makeFilterFiles(d)  d: what the module needs of main.js. See the call there.
//   filterStatus        what the Settings page shows: { at, path, error, maps }. maps: the result of filterGen.saveMaps, from the first write on
//   writeFilter(manual, wait)   the filter by player. manual: the user pressed the button, so a message always comes. wait: see mapsFilterSoon in main.js
//   writeMapsFilter(manual)     the filter for maps
'use strict';

const fs = require('fs');
const path = require('path');
const filterGen = require('../filterGen');
const safeFile = require('../safeFile');

const NEWEST = "https://raw.githubusercontent.com/NeverSinkDev/NeverSink-PoE2litefilter/main/NeverSink's%20filter%202%20-%200-SOFT.filter";
const LOOK_AGAIN = 6 * 3600e3; // time between two looks for a new version, when the user does not ask for one
const LEAST = 50000;           // characters. A shorter answer is no whole filter
const DATA = path.join(__dirname, '..', '..', 'data');
const NO_FOLDER = 'PoE2 filter folder not found';

const textOf = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return ''; } };
// The version in the head of a NeverSink filter as numbers, or null.
function versionOf(text) {
  const line = text.slice(0, 4000).split('\n').find((l) => /^#\s*VERSION:/i.test(l)), found = line && line.match(/\d+(?:\.\d+)*/);
  return found ? found[0].split('.').map(Number) : null;
}
function isNewer(a, b) {
  if (!a || !b) return !!a;
  for (let k = 0; k < Math.max(a.length, b.length); k++) if ((a[k] || 0) !== (b[k] || 0)) return (a[k] || 0) > (b[k] || 0);
  return false;
}

function makeFilterFiles(d) {
  const filterStatus = { at: null, path: null, error: null };
  const filterPath = () => path.join(d.documents(), 'My Games', 'Path of Exile 2', d.name + '.filter');
  const nsCachePath = () => path.join(d.userData(), 'neversink-latest.filter');
  const toast = (text) => d.builds().forEach((_, i) => d.send(i, 'toast', { text }));
  let looked = 0; // the time of the last look for a new version

  // The newer one of the bundled filter and the stored copy.
  function nsBaseText() {
    const bundled = textOf(path.join(DATA, 'neversink-soft.filter')), stored = textOf(nsCachePath());
    return isNewer(versionOf(stored), versionOf(bundled)) ? stored : bundled;
  }
  // Stores the filter of NeverSink's GitHub page when it is newer than the one in use. Returns true then.
  async function lookForNewer() {
    looked = Date.now();
    try {
      const answer = await d.fetch(NEWEST, { cache: 'no-store' });
      if (!answer.ok) return false;
      const text = await answer.text();
      if (text.length < LEAST || !isNewer(versionOf(text), versionOf(nsBaseText()))) return false;
      safeFile.writeText(nsCachePath(), text, { backup: false });
      return true;
    } catch (_) { return false; } // the filter in use stays
  }

  function writeFilter(manual, wait) {
    if (manual || Date.now() - looked > LOOK_AGAIN) lookForNewer().then((got) => { if (got) writeFilter(false); });
    if (!d.builds().length) return;
    const stop = d.stop(), file = filterPath();
    if (stop || !fs.existsSync(path.dirname(file))) {
      filterStatus.error = stop || NO_FOLDER;
      d.pushAll();
      return;
    }
    try {
      const old = textOf(file), text = filterGen.generate(nsBaseText(), d.builds().map(d.filterBuild)), same = old === text;
      if (!same) safeFile.writeText(file, text, { backup: false });
      if (!same || manual) {
        Object.assign(filterStatus, { at: new Date().toISOString(), path: file });
        toast(same ? 'Loot filter already up to date' : old ? 'Loot filter updated. Reload it in Options > Game.' : 'Loot filter saved. Pick "' + d.name + '" in Options > Game.');
      }
      filterStatus.error = null;
    } catch (e) { filterStatus.error = String((e && e.message) || e); }
    d.mapsFilterSoon(manual, wait);
    d.pushAll();
  }

  // The second file, from the level of the first maps on. inputs: prices, checks and builds of now (see filterGen.saveMaps).
  function writeMapsFilter(manual) {
    const file = path.join(path.dirname(filterPath()), filterGen.MAPS_FILE);
    if (!d.builds().length || d.stop() || !fs.existsSync(path.dirname(file))) return;
    try {
      const done = filterGen.saveMaps({
        file, base: textOf(path.join(DATA, 'neversink-maps.filter')), newest: nsBaseText(), league: d.league(), level: d.topLevel(),
        write: (to, text) => safeFile.writeText(to, text, { backup: false }), inputs: d.mapsInputs
      });
      filterStatus.maps = done;
      if (done.error) d.log('filter for maps: ' + done.error);
      // The first file always has a message. A change by itself has none: the prices change twice a day. The game reads the file again at its next start or with the reload button.
      else if (manual || done.first) toast(done.first ? 'Loot filter for maps saved. Pick "' + path.basename(file, '.filter') + '" in Options > Game.' : done.written ? 'Loot filter for maps updated. Reload it in Options > Game.' : 'Loot filter for maps already up to date');
    } catch (e) {
      filterStatus.maps = { path: file, error: String((e && e.message) || e) };
      d.log('filter for maps not written ' + ((e && e.stack) || e));
    }
  }

  return { filterStatus, filterPath, nsCachePath, nsBaseText, writeFilter, writeMapsFilter };
}

module.exports = { makeFilterFiles };
