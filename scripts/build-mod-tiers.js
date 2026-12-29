'use strict';
// Builds data/mod-tiers.json from the RePoE export of the PoE2 game data (https://repoe-fork.github.io/poe2/).
// Usage: node scripts/build-mod-tiers.js <folder with mods.min.json and mods_by_base.min.json> <out.json> <version text>
// For every item class the price check covers: each prefix and suffix line, its family, tags, and its tiers best first.
// A tier is [required item level, lowest roll, highest roll]. A line with two numbers ("Adds # to # Fire Damage")
// stores the mean of its numbers, the same figure the price check reads from an item.
// For the craft panel (src/craft.js) the file also holds:
//   classes[cls].v   base variants of the class: { '<variant>': { p: [family], s: [family] } }. A variant is the
//                    set of bases that share one modifier pool (armour by attribute type, jewels by colour,
//                    caster weapons by implicit skill). 'all' when the class has one pool.
//   groups           { family: [group] } for every family. One item holds one modifier per group.
const fs = require('fs');
const path = require('path');
const { CLASSES, norm } = require('../src/priceCheck');

const dir = process.argv[2];
const mods = JSON.parse(fs.readFileSync(path.join(dir, 'mods.min.json'), 'utf8'));
const byBase = JSON.parse(fs.readFileSync(path.join(dir, 'mods_by_base.min.json'), 'utf8'));

// One text line of a modifier -> { tpl, lo, hi }. Numbers: "(10-19)" is a roll range, a bare number is fixed.
const NUMBER = /\((-?\d+(?:\.\d+)?)[-\u2013](-?\d+(?:\.\d+)?)\)|[+-]?\d+(?:\.\d+)?/g;
function readText(line) {
  const clean = line.replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2');
  const los = [];
  const his = [];
  const tpl = clean.replace(NUMBER, (m, a, b) => {
    if (a !== undefined) { los.push(Math.min(+a, +b)); his.push(Math.max(+a, +b)); } else { los.push(Math.abs(+m)); his.push(Math.abs(+m)); }
    return '#';
  });
  const mean = (x) => (x.length ? Math.round((x.reduce((s, v) => s + v, 0) / x.length) * 100) / 100 : 0);
  return { tpl: norm(tpl.replace(/\+#/g, '#')), lo: mean(los), hi: mean(his) };
}

const out = { source: 'RePoE export of the Path of Exile 2 game data, https://repoe-fork.github.io/poe2/', version: process.argv[4] || '', classes: {}, groups: {} };
// The name of a base variant, from the tags of its bases. null: bases that do not drop (not_for_sale, demigods).
function variantOf(tagText) {
  const tags = tagText.split(',');
  const radius = tags.find((t) => /^(str|dex|int)_radius_jewel$/.test(t)); // Time-Lost jewels carry not_for_sale
  if (radius) return 'radius_' + radius.split('_')[0];
  if (tags.includes('not_for_sale') || tags.includes('demigods')) return null;
  const armour = tags.find((t) => /^(str|dex|int)(_(str|dex|int))*_armour$/.test(t));
  if (armour) return armour.replace(/_armour$/, '');
  const jewel = tags.filter((t) => /^(str|dex|int)jewel$/.test(t)).map((t) => t.replace('jewel', ''));
  if (jewel.length) return jewel.length === 1 ? jewel[0] : 'all';
  const skill = tags.find((t) => /_implicit_skill$/.test(t));
  if (skill) return skill.replace(/_implicit_skill$/, '');
  return 'all';
}
let lines = 0;
for (const cls of Object.keys(CLASSES)) {
  const sets = byBase[cls];
  if (!sets) continue;
  const table = { p: {}, s: {}, v: {} };
  for (const [tagText, set] of Object.entries(sets)) {
    const name = variantOf(tagText);
    if (!name) continue;
    // Several tag sets can share a variant name. The set with the most bases is the pool of that variant.
    const n = (set.bases || []).length;
    if (table.v[name] && table.v[name].n >= n) continue;
    table.v[name] = { n, p: Object.keys((set.mods && set.mods.prefix) || {}), s: Object.keys((set.mods && set.mods.suffix) || {}) };
  }
  for (const side of ['prefix', 'suffix']) {
    const families = new Map(); // family -> Map(mod id -> level)
    for (const set of Object.values(sets)) {
      for (const [fam, ids] of Object.entries((set.mods && set.mods[side]) || {})) {
        if (!families.has(fam)) families.set(fam, new Map());
        for (const [id, level] of Object.entries(ids)) families.get(fam).set(id, level);
      }
    }
    for (const [fam, ids] of families) {
      const tiers = [...ids].map(([id, level]) => ({ id, level, mod: mods[id] })).filter((t) => t.mod && t.mod.text).sort((a, b) => b.level - a.level || String(b.id).localeCompare(String(a.id), 'en', { numeric: true }));
      if (!tiers.length) continue;
      out.groups[fam] = [...new Set(tiers.flatMap((t) => t.mod.groups || []))];
      const parts = tiers[0].mod.text.split('\n').length;
      for (let i = 0; i < parts; i++) {
        const first = readText(tiers[0].mod.text.split('\n')[i] || '');
        if (!first.tpl.includes('#')) continue;
        const rows = tiers.map((t) => { const r = readText(t.mod.text.split('\n')[i] || ''); return [t.level, r.lo, r.hi]; });
        const entry = { f: fam, g: tiers[0].mod.implicit_tags || [], t: rows };
        if (parts > 1) entry.n = parts; // a hybrid modifier: this line is one of n
        const slot = table[side[0]];
        (slot[first.tpl] = slot[first.tpl] || []).push(entry);
        lines++;
      }
    }
  }
  out.classes[cls] = table;
}
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log(Object.keys(out.classes).length + ' item classes, ' + lines + ' lines -> ' + process.argv[3] + ' (' + fs.statSync(process.argv[3]).size + ' bytes)');
