'use strict';
// Writes data/build-data.json: the short table of all gems. { gems: { name: { tier, support, level, tags } }, source }
//   tier     the uncut gem it is cut from. 0: none (lineage supports, skills of items and of other skills)
//   level    the character level of a skill gem of that tier (levelReq of data/gem-needs.json)
//   tags     the types the program asks for (TAGS)
// Input: data/skills.json and data/supports.json (scripts/build-gem-data.js) and data/gem-needs.json. Run: node scripts/build-gem-table.js
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const read = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));

const TAGS = ['attack', 'spell', 'melee', 'projectile', 'minion', 'companion', 'persistent', 'buff', 'herald', 'mark', 'meta', 'physical', 'fire', 'cold', 'lightning', 'chaos'];
// Tags the export does not give a gem. Marks: poe2db.tw, read 2026-12-28.
const MORE = [[/\bMark$/, 'mark'], [/^Animus Splinters$/, 'meta']];

const { skills } = read('skills.json'), { supports } = read('supports.json'), { levelReq } = read('gem-needs.json');
const tagsOf = (name, given) => {
  const have = new Set((given || []).map((t) => t.toLowerCase()));
  for (const [re, tag] of MORE) if (re.test(name)) have.add(tag);
  return TAGS.filter((t) => have.has(t));
};
const gems = {};
for (const [name, s] of Object.entries(skills)) {
  const tier = s.from ? 0 : s.tier || 0;
  gems[name] = Object.assign({ tier, support: false }, tier > 0 ? { level: levelReq[tier - 1] } : null, { tags: tagsOf(name, s.tags) });
}
for (const [name, s] of Object.entries(supports)) {
  const tags = tagsOf(name, s.tags);
  gems[name] = Object.assign({ tier: s.source === 'lineage' ? 0 : s.tier || 0, support: true }, tags.length ? { tags } : null);
}
// The names the export has for the gem of a monster: "Spectre: {0}".
for (const [name, own] of Object.entries(read('skills.json').aliases || {})) if (name.includes('{0}') && gems[own]) gems[name] = Object.assign({}, gems[own], { tier: 0, level: undefined });
// Names with an accent also stand here without it. Lineage supports that build guides name and the export lacks.
for (const name of Object.keys(gems)) { const plain = name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); if (!gems[plain]) gems[plain] = gems[name]; }
for (const name of ["Morrigan's Insight"]) if (!gems[name]) gems[name] = { tier: 0, support: true };
const sorted = Object.fromEntries(Object.keys(gems).sort().map((n) => [n, gems[n]]));
fs.writeFileSync(path.join(DATA, 'build-data.json'), JSON.stringify({ gems: sorted, source: 'data/skills.json and data/supports.json: Path of Building PoE2 (MIT) and the RePoE export' }) + '\n');
console.log(Object.values(gems).filter((g) => !g.support).length + ' skills, ' + Object.values(gems).filter((g) => g.support).length + ' supports');
