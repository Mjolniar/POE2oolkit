'use strict';
// Builds data/jewel-text.json: the text of the prefixes and suffixes of jewels, flasks and charms that data/mod-text.json does not have, by the id
// of the game files. Values are the range of the tier. src/importer.js reads it: a guide page names the lines of a jewel by their id only.
// A modifier of a jewel with a radius works on the passives in its radius. The export has its text without these words. The trade site has them:
// "notable passive skills in radius also grant #% increased critical damage bonus". The file has these modifiers with the words, the desecrated ones too.
// Source: data/repoe/mods.min.json (RePoE export), data/trade-stats.json. No request. Run: node scripts/build-jewel-text.js
const fs = require('fs'), path = require('path');
const DATA = path.join(__dirname, '..', 'data'), KINDS = new Set(['misc', 'flask']);
const read = (...f) => JSON.parse(fs.readFileSync(path.join(DATA, ...f), 'utf8')), mods = read('repoe', 'mods.min.json'), gear = read('mod-text.json').mods, trade = read('trade-stats.json'), rows = [], open = [];

// One form for both sources: numbers, sign words and the plural of a charge are off.
const form = (t) => t.toLowerCase().replace(/\+?(?:\(-?[\d.]+--?[\d.]+\)|\d+(?:\.\d+)?)/g, '#').replace(/\breduced\b/g, 'increased').replace(/\bcharges\b/g, 'charge');
const words = new Map(), desecrated = new Set(trade.desecrated);
for (const [text, id] of Object.entries(trade.explicit)) {
  const m = /^(small|notable) passive skills in radius also grant (.+)$/.exec(text);
  if (m) words.set(form(m[2]), (words.get(form(m[2])) || []).concat({ word: m[1] === 'small' ? 'Small' : 'Notable', id }));
}
// 'Small', 'Notable', or '' when the trade site has no such line. A line with both words: a desecrated modifier has the one that the trade site lists as desecrated.
function wordOf(text, domain) {
  const all = words.get(form(text)) || [], own = all.length > 1 && domain === 'desecrated' ? all.filter((x) => desecrated.has(x.id)) : all;
  return own.length === 1 ? own[0].word : '';
}
const inRadius = (m) => (m.spawn_weights || []).some((w) => /radius_jewel$/.test(w.tag) && w.weight > 0);
for (const [id, m] of Object.entries(mods)) {
  const radius = inRadius(m);
  if (!(KINDS.has(m.domain) || radius) || !/^(?:prefix|suffix)$/.test(m.generation_type) || !m.text || (Object.hasOwn(gear, id) && !radius)) continue;
  let text = m.text.replace(/\[(?:[^[\]|]*\|)?([^[\]]*)\]/g, '$1'); // "[Spell|Spells]" is a link of the game text: its label stays
  if (radius && !/\bRadius\b/.test(text)) { // a line that names the radius itself is for the jewel
    const word = wordOf(text, m.domain);
    if (word) text = word + ' Passive Skills in Radius also grant ' + text; else open.push(id);
  }
  rows.push(JSON.stringify(id) + ': ' + JSON.stringify(text));
}
fs.writeFileSync(path.join(DATA, 'jewel-text.json'), ['{', '"source": "RePoE export of the Path of Exile 2 game data, https://repoe-fork.github.io/poe2/, game 1.0.1.2.2. Words for the radius: data/trade-stats.json",', '"mods": {', rows.join(',\r\n'), '}}'].join('\r\n') + '\r\n');
console.log(rows.length + ' modifiers -> data/jewel-text.json. For the radius without its word: ' + (open.join(', ') || 'none'));
