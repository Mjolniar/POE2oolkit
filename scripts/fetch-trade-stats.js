'use strict';
// Builds data/trade-stats.json: the trade site's stat text mapped to its stat number, the first one of the list. In the same run it
// builds data/trade-stats-extra.json (scripts/build-trade-stats-extra.js), which has every number of a text with several.
// Source: https://www.pathofexile.com/api/trade2/data/stats (public, no login).
// Run: node scripts/fetch-trade-stats.js [saved-stats.json]
// With a saved file no request is sent and the file's date is the table's date.
const fs = require('fs');
const path = require('path');

const URL_STATS = 'https://www.pathofexile.com/api/trade2/data/stats';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) price-check-tool';

// Same normal form as src/priceCheck.js: lower case, "+#" as "#", single spaces.
function norm(text) {
  return String(text || '').toLowerCase().replace(/\+#/g, '#').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n');
}

const LEAST = 500; // explicit texts. The list of 2026-12-23 has over 2000: a shorter answer is not written
function tables(json, asOf) {
  const groups = json.result || [];
  const out = { asOf, source: URL_STATS, explicit: {}, implicit: {}, allocates: {}, kinds: {} };
  const numbers = {};
  for (const g of groups) {
    numbers[g.id] = new Set();
    for (const e of g.entries || []) {
      // Allocated passives: one enchant entry per passive, "enchant.stat_2954116742|<passive number>".
      const al = g.id === 'enchant' && /^enchant\.stat_2954116742\|(\d+)$/.exec(e.id);
      const name = al && /^Allocates (.+)$/.exec(e.text || '');
      if (name) out.allocates[name[1].trim().toLowerCase()] = al[1];
      const m = /\.stat_(\d+)$/.exec(e.id);
      if (!m) continue;
      numbers[g.id].add(m[1]);
      if (g.id !== 'explicit' && g.id !== 'implicit') continue;
      if (e.option) continue;
      const key = norm(e.text);
      if (!(key in out[g.id])) out[g.id][key] = m[1];
    }
  }
  // Which explicit stat numbers also exist as fractured, desecrated and crafted filters.
  for (const kind of ['fractured', 'desecrated', 'crafted']) {
    const have = numbers[kind] || new Set();
    out.kinds[kind] = Object.values(out.explicit).filter((n) => have.has(n)).length;
    out[kind] = Array.from(have);
  }
  return out;
}
// Writes both files to a folder. least: see LEAST.
function save(json, asOf, dir, least) {
  const out = tables(json, asOf), n = Object.keys(out.explicit).length;
  if (n < (least == null ? LEAST : least)) throw new Error('The answer has ' + n + ' explicit stats. Nothing was written.');
  const file = path.join(dir, 'trade-stats.json');
  fs.writeFileSync(file, JSON.stringify(out));
  const extra = require('./build-trade-stats-extra').build(json, asOf); // loaded here: it reads the passives of the new trade-stats.json
  fs.writeFileSync(path.join(dir, 'trade-stats-extra.json'), JSON.stringify(extra));
  return { out, extra, file };
}

async function main() {
  const saved = process.argv[2];
  const json = saved ? JSON.parse(fs.readFileSync(saved, 'utf8')) : await (await fetch(URL_STATS, { headers: { 'User-Agent': UA } })).json();
  const { out, extra, file } = save(json, (saved ? fs.statSync(saved).mtime : new Date()).toISOString().slice(0, 10), path.join(__dirname, '..', 'data'));
  console.log('explicit', Object.keys(out.explicit).length, 'implicit', Object.keys(out.implicit).length, 'allocates', Object.keys(out.allocates).length, 'kinds', JSON.stringify(out.kinds), 'bytes', fs.statSync(file).size);
  console.log('texts with several numbers', Object.keys(extra.same).length, 'stats with options', Object.keys(extra.options).length);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { tables, save };
