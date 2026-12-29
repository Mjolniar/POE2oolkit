'use strict';
// Builds data/base-skills.json: the skills a base item grants, { base: [skill] }. A base with several has one of them. src/stageGear.js reads it.
// Source: Path of Building PoE2 (licence MIT), src/Data/Bases, the implicit "Grants Skill: Level (1-20) <skill>". The skills every shield, buckler, spear and
// trap has (Raise Shield, Parry, Spear Throw, Shrapnel Trap) are left out. No request.
// Run: node scripts/build-base-skills.js <folder with the .lua files of src/Data/Bases> <commit>
const fs = require('fs'), path = require('path');
const [dir, commit] = process.argv.slice(2), out = {}, items = require('../src/craftData').data().items;
for (const f of fs.readdirSync(dir).filter((n) => /\.lua$/.test(n))) {
  for (const b of fs.readFileSync(path.join(dir, f), 'utf8').split(/\nitemBases\[/).slice(1)) {
    const name = (/name = "([^"]+)"/.exec(b) || [])[1], line = (/implicit = "([^"]*)"/.exec(b) || [])[1] || '', skills = [...line.matchAll(/Grants Skill: Level \(\d+-\d+\) ([^\\]+)/g)].map((m) => m[1].replace(/ Minion$/, '').trim());
    if (name && skills.length && items[name]) out[name] = [...new Set((out[name] || []).concat(skills))];
  }
}
const rows = Object.keys(out).sort().map((n) => JSON.stringify(n) + ': ' + JSON.stringify(out[n]));
fs.writeFileSync(path.join(__dirname, '..', 'data', 'base-skills.json'), ['{', '"source": "Path of Building PoE2, src/Data/Bases, commit ' + (commit || 'not named') + '",', '"bases": {', rows.join(',\r\n'), '}}'].join('\r\n') + '\r\n');
console.log(rows.length + ' bases -> data/base-skills.json');
