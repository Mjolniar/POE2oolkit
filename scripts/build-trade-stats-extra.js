'use strict';
// Builds data/trade-stats-extra.json from a saved copy of the trade site's stat list. No request is sent.
// Source: https://www.pathofexile.com/api/trade2/data/stats, saved as a file.
// Run: node scripts/build-trade-stats-extra.js <saved-stats.json>
// data/trade-stats.json (scripts/fetch-trade-stats.js) keeps one number for a text and no stat with an option. This file
// has the rest:
//   same     { '<text>': [numbers] }          explicit texts with two or more stat numbers, in the order of the list
//   local    { '<text>': number }             the number of a text on a weapon, when the list has a second one for it
//   options  { '<text>': '<number>|<option>' } explicit stats that are chosen from a list: one skill, one affinity. An array
//            when the list has the text more than once. A passive ("Allocates ...") stands here only
//            when trade-stats.json (allocates) does not have its number
const fs = require('fs');
const path = require('path');
const { norm } = require('../src/priceCheck');
const known = require('../data/trade-stats.json').allocates || {};

// Critical Hit Chance has two numbers with one text. 587431675 is the first entry. Read in the game data of 2026-12-23
// (data/repoe): weapons roll the local modifier, helmets, gloves and amulets the global one. 2375316951 is the number that
// the saved listings of weapons carry.
const LOCAL = { '#% increased critical hit chance': '2375316951' };

function build(json, asOf) {
  const group = (json.result || []).find((g) => g.id === 'explicit') || { entries: [] };
  const all = {};
  const options = {};
  for (const e of group.entries || []) {
    const text = norm(e.text);
    let m;
    if ((m = /^explicit\.stat_(\d+\|\d+)$/.exec(e.id))) { options[text] = (options[text] || []).concat(m[1]); continue; }
    if (!(m = /^explicit\.stat_(\d+)$/.exec(e.id)) || e.option) continue;
    if (!all[text]) all[text] = [];
    if (!all[text].includes(m[1])) all[text].push(m[1]);
  }
  for (const t of Object.keys(options)) {
    if (options[t].length > 1) continue;
    const passive = /^allocates (.+)$/.exec(t);
    if (passive && String(known[passive[1]]) === options[t][0].split('|')[1]) delete options[t]; else options[t] = options[t][0];
  }
  const same = {};
  for (const t of Object.keys(all)) if (all[t].length > 1) same[t] = all[t];
  const local = {};
  for (const t of Object.keys(LOCAL)) if ((same[t] || []).includes(LOCAL[t])) local[t] = LOCAL[t];
  return { asOf, source: 'https://www.pathofexile.com/api/trade2/data/stats', same, local, options };
}

if (require.main === module) {
  const saved = process.argv[2];
  if (!saved) { console.error('Usage: node scripts/build-trade-stats-extra.js <saved-stats.json>'); process.exit(1); }
  const out = build(JSON.parse(fs.readFileSync(saved, 'utf8')), fs.statSync(saved).mtime.toISOString().slice(0, 10));
  const file = path.join(__dirname, '..', 'data', 'trade-stats-extra.json');
  fs.writeFileSync(file, JSON.stringify(out));
  console.log('same', Object.keys(out.same).length, 'local', Object.keys(out.local).length, 'options', Object.keys(out.options).length, 'bytes', fs.statSync(file).size);
}
module.exports = { build };
