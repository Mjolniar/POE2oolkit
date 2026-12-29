'use strict';
// Builds data/mod-text.json: the text of every prefix and suffix that gear can have, by the id of the game files. Values are the range of the tier.
// src/importer.js reads it for the character pages of Mobalytics: they name a modifier by its id only.
// Source: data/repoe/mods.min.json (RePoE export). No request. Run: node scripts/build-mod-text.js
const fs = require('fs'), path = require('path');
const DATA = path.join(__dirname, '..', 'data'), GEAR = new Set(['item', 'desecrated', 'crafted', 'conquerors', 'veiled', 'reforged']);
const mods = JSON.parse(fs.readFileSync(path.join(DATA, 'repoe', 'mods.min.json'), 'utf8')), rows = [];
for (const [id, m] of Object.entries(mods)) {
  if (!GEAR.has(m.domain) || !/^(?:prefix|suffix)$/.test(m.generation_type) || !m.text) continue;
  rows.push(JSON.stringify(id) + ': ' + JSON.stringify(m.text.replace(/\[(?:[^[\]|]*\|)?([^[\]]*)\]/g, '$1'))); // "[Spell|Spells]" is a link of the game text: its label stays
}
fs.writeFileSync(path.join(DATA, 'mod-text.json'), ['{', '"source": "RePoE export of the Path of Exile 2 game data, https://repoe-fork.github.io/poe2/, game 1.0.1.2.2",', '"mods": {', rows.join(',\r\n'), '}}'].join('\r\n') + '\r\n');
console.log(rows.length + ' modifiers -> data/mod-text.json');
