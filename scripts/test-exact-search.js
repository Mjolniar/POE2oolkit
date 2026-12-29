'use strict';
// Checks of the link of the trade search button (src/exactSearch.js): what it asks for, in which order, and when it gives up. No request.
const pc = require('../src/priceCheck'), exact = require('../src/exactSearch');
let bad = 0, n = 0;
const check = (name, ok, more) => { n++; if (!ok) { bad++; console.log('FAIL ' + name + (more === undefined ? '' : ': ' + JSON.stringify(more))); } };
const item = (cls, name, base, lines, head) => ['Item Class: ' + cls, 'Rarity: Rare', name, base, '--------', ...(head || []), 'Requires: Level 70', '--------', 'Item Level: 80', '--------', ...lines].join('\n');
const mod = (side, tier, text) => '{ ' + side + ' Modifier "Test" (Tier: ' + tier + ') }\n' + text;
const amulet = item('Amulets', 'Test Rosary', 'Azure Amulet', ['{ Implicit Modifier }\n25(20-30)% increased Mana Regeneration Rate', '--------', mod('Prefix', 1, '+115(100-119) to maximum Life'), mod('Prefix', 5, '+31(30-33) to Spirit'), mod('Suffix', 1, '+3 to Level of all Melee Skills'), mod('Suffix', 6, '+12(10-14) to Strength')]);
const groups = (b) => b.query.stats.map((g) => ({ type: g.type, min: g.value && g.value.min, ids: g.filters.map((f) => f.id), least: g.filters.map((f) => f.value && f.value.min) }));

const p = pc.plan(amulet), lines = pc.exactLines(p), s = exact.steps(p);
check('every own line is a filter, the implicit is none', p.ok && lines.length === 4, lines);
check('a line asks for 90% of its roll or more', lines[0].min === 104 && lines.find((k) => /Melee/.test(k.text)).min === 3, lines);
check('the first search asks for all lines', s[0].have === 4 && s[0].of === 4 && groups(s[0].body)[0].type === 'and' && groups(s[0].body)[0].ids.length === 4, groups(s[0].body));
check('no total of the price check is in it', !/pseudo/.test(JSON.stringify(s.map((x) => x.body))));
check('the second search keeps the lead lines', s[1].have === 3 && lines.filter((k) => k.lead).every((k) => groups(s[1].body)[0].ids.includes(k.id)), groups(s[1].body));
check('3 searches at most, 3 groups at most', s.length <= 3 && s.every((x) => x.body.query.stats.length <= 3), s.length);
check('the link shows listings with instant buyout, cheapest first', s.every((x) => x.body.query.status.option === 'securable' && x.body.sort.price === 'asc'));
check('a unique keeps the link of its check', !exact.steps({ ok: true, unique: true, picks: [] }).length && !exact.steps({ ok: true, tablet: {} }).length && !exact.steps(null).length && !exact.steps(pc.plan('text')).length);
const two = exact.steps(pc.plan(item('Rings', 'Test Loop', 'Ruby Ring', [mod('Prefix', 2, '+90(85-99) to maximum Life'), mod('Suffix', 2, '+30(28-30) to Dexterity')])));
check('an item with two lines gets one search', two.length === 1 && two[0].have === 2, two.length);

(async () => {
  let asked = [];
  const site = (answers) => async (body) => { asked.push(body); return answers[asked.length - 1]; };
  let r = await exact.find(p, site([{ total: 7, url: 'A' }]));
  check('a search with listings ends it', r.url === 'A' && r.total === 7 && r.have === 4 && asked.length === 1, r);
  asked = []; r = await exact.find(p, site([{ total: 0, url: 'A' }, { total: 2, url: 'B' }]));
  check('no listing: one line less', r.url === 'B' && r.have === 3 && asked.length === 2, r);
  asked = []; r = await exact.find(p, site([{ total: 0 }, { total: 0 }, { total: 0 }]));
  check('no listing at all: the link of the check', r === null && asked.length === s.length, asked.length);
  asked = []; r = await exact.find(p, site([{ error: 'The trade site limit is near.' }]));
  check('an error ends it with no second search', r === null && asked.length === 1, asked.length);
  console.log(bad ? bad + ' of ' + n + ' checks failed' : n + ' checks passed');
  process.exit(bad ? 1 : 0);
})();
