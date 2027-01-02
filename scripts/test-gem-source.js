'use strict';
// Gems that no uncut gem gives: where they come from, and the supports that nobody can obtain (src/gemSource.js). Run: node scripts/test-gem-source.js
const fs = require('fs'), path = require('path');
const SRC = require('../src/gemSource'), G = require('../src/gemData'), P = require('../src/guideParts'), E = require('../src/engine');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (!ok && note != null ? ' | ' + note : '')); };
const js = JSON.stringify, supports = require('../data/supports.json').supports, list = require('../data/gem-sources.json'), skills = require('../data/skills.json').skills;

// ---------- the table ----------
const lineage = Object.keys(supports).filter((n) => supports[n].source === 'lineage'), runic = Object.keys(supports).filter((n) => supports[n].source === 'runeshape');
check('every Lineage support has an entry', lineage.every((n) => list.lineage[n]) && Object.keys(list.lineage).every((n) => lineage.includes(n)), lineage.filter((n) => !list.lineage[n]).join());
check('every runic support has its runes', runic.every((n) => list.runes[n]), runic.filter((n) => !list.runes[n]).join());
check('every other gem with runes is a skill of the data', Object.keys(list.runes).every((n) => runic.includes(n) || skills[n]), Object.keys(list.runes).filter((n) => !runic.includes(n) && !skills[n]).join());
check('a replacement comes from an uncut gem, its old name does not', Object.entries(list.now).every(([old, now]) => SRC.isGone(old) && (G.supportOf(now) || {}).source === 'cut'));

// ---------- the source of a gem ----------
const text = (n, price) => SRC.textOf(SRC.placeOf(n), price);
check('a support from an uncut gem has no other source', SRC.placeOf('Prolonged Duration II') === null);
check('a Lineage support names its level, its drop and its price', text("Romira's Requital", { text: '2.5 Ex', day: '2027-01-01' }) === 'Lineage support, character level 65. Currency Exchange: about 2.5 Ex (poe.ninja, 2027-01-01). Any monster in maps can drop it.', text("Romira's Requital", { text: '2.5 Ex', day: '2027-01-01' }));
check('a boss drop names the boss', /Dropped by Xesht, We That Are One \(Twisted Domain\)\.$/.test(text("Xoph's Pyre")) && /no price known/.test(text("Xoph's Pyre")), text("Xoph's Pyre"));
check('a place that one site names says so', /named by one source only\.$/.test(text("Silas' Hunger")), text("Silas' Hunger"));
check('a runic support names its runes', text('Scouring Flame') === 'Runic gem. A Verisium Remnant makes it with the runes Volcanic, Fire, Ward in this order, from area level 23.', text('Scouring Flame'));
check('two Lineage supports need another level', SRC.levelOf("Kurgal's Leash") === 25 && SRC.levelOf("Zarokh's Revolt") === 1 && SRC.levelOf('Prolonged Duration II') === 1);

// ---------- supports that nobody can obtain ----------
check('a tier without a source gives the highest tier that has one', SRC.isGone('Prolonged Duration III') && SRC.insteadOf('Prolonged Duration III', 'Contagion', []) === 'Prolonged Duration II', SRC.insteadOf('Prolonged Duration III', 'Contagion', []));
check('no replacement that is in the skill already', SRC.insteadOf('Prolonged Duration III', 'Contagion', ['Prolonged Duration II']) === '');
check('no replacement without a present gem', SRC.isGone('Pinpoint Critical') && SRC.insteadOf('Pinpoint Critical', 'Spark', []) === '');
const b = P.dropGoneSupports({ phases: [{ gems: [['Contagion', ['Prolonged Duration III', 'Magnified Area II'], 'Set 1'], ['Spark', ['Pinpoint Critical', 'Chain I']]] }] }), ph = b.phases[0];
check('the replacement takes the same socket', js(ph.gems) === js([['Contagion', ['Prolonged Duration II', 'Magnified Area II'], 'Set 1'], ['Spark', ['Chain I']]]), js(ph.gems));
check('the page gets the old and the new name', js(ph.gone) === js([['Contagion', 'Prolonged Duration III', 'Prolonged Duration II'], ['Spark', 'Pinpoint Critical', '']]), js(ph.gone));
check('a first tier is known without its numeral', G.nameOf('Durability', 'support') === 'Durability I');

// ---------- a support for the time without a Lineage support ----------
check('a stand-in is of the same family and from an uncut gem', SRC.standIn("Rigwald's Ferocity", 'Spear Throw', [], 90) === 'Rapid Attacks II' || SRC.standIn("Rigwald's Ferocity", 'Whirling Slash', [], 90) === 'Rapid Attacks II', SRC.standIn("Rigwald's Ferocity", 'Whirling Slash', [], 90));
check('no stand-in of a tier that is not found at the level', SRC.standIn("Rigwald's Ferocity", 'Whirling Slash', [], 10) !== 'Rapid Attacks II');

// ---------- every stored build ----------
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'build-data.json'), 'utf8')), folder = path.join(__dirname, '..', 'builds'), bad = [];
const builds = require('../data/class-builds.json').builds.map((x) => ({ id: x.id, phases: [{ name: 'End', gems: JSON.parse(js(x.gems || [])) }] })).concat(fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => Object.assign(JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')), { id: f })) : []);
for (const x of builds) { P.dropGoneSupports(x); for (const p of x.phases) for (const [skill, sups] of p.gems || []) { if (new Set(sups).size !== (sups || []).length) bad.push(x.id + ' twice ' + skill); for (const n of sups || []) if (SRC.isGone(n)) bad.push(x.id + ' ' + n); } }
check('no stored build asks for a support that nobody can obtain (' + builds.length + ' builds)', builds.length > 50 && !bad.length, bad.slice(0, 5).join('; '));
const gems = Object.fromEntries(lineage.map((n) => [n, { support: true, tier: 0 }])), one = E.enrichBuild({ className: 'Witch', phases: [{ name: 'A', min: 1, max: 100, gems: [['Spark', ["Esh's Radiance"]]] }] }, Object.assign({}, DATA, { gems: Object.assign({}, DATA.gems, gems) }));
check('a Lineage support waits for level 65', one.gemInfo["Esh's Radiance"].level === 65 && one.gemInfo["Esh's Radiance"].special === true, js(one.gemInfo["Esh's Radiance"]));

console.log(failed ? failed + ' failed' : 'all passed');
process.exitCode = failed ? 1 : 0;
