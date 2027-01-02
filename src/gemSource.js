'use strict';
// Where a gem comes from that no uncut gem gives (data/gem-sources.json).
//   placeOf(name)                 { kind: 'lineage' | 'runes' | 'none', level, drop, unsure, runes, area } or null for a gem that an uncut gem gives.
//                                 kind 'none': no source is known for this support
//   levelOf(name)                 the character level a support without an uncut gem needs, 1 when the data has none
//   isGone(name)                  true for a support nobody can obtain: taken out of the game, switched off, or without any known source
//   insteadOf(name, skill, others)  the present support for one that is gone, or ''. It has to work with the skill and the other supports
//   standIn(name, skill, others, level)   a support from an uncut gem of the same family for the time without the Lineage support, or ''
//   textOf(place, price)          the sentence for the page. whereOf(place): the place alone
const fs = require('fs');
const path = require('path');
const gemData = require('./gemData');

let data = null;
const file = () => { if (!data) data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'gem-sources.json'), 'utf8')); return data; };
const own = (o, k) => (k && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
const present = (name) => gemData.nameOf(name, 'support') || name;
const baseOf = (name) => String(name).replace(/ (?:I{1,3}|IV|V)$/, '');
const isCut = (name) => (gemData.supportOf(name) || {}).source === 'cut';
const TIER_FROM = { 1: 1, 2: 16, 3: 33, 4: 45, 5: 55 }; // engine.js, SUPPORT_LEVEL
const GONE = ['old', 'disabled', 'none'];

const isGone = (name) => GONE.includes((gemData.supportOf(name) || {}).source);
const levelOf = (name) => { const n = present(name); return own(file().lineage, n) ? own(file().levels, n) || file().level : 1; };
function placeOf(name) {
  const n = present(name), l = own(file().lineage, n), r = own(file().runes, n) || own(file().runes, gemData.nameOf(name, 'skill'));
  if (l) return { kind: 'lineage', level: levelOf(n), drop: l.drop, unsure: !!l.unsure };
  if (r) return { kind: 'runes', level: 1, area: r[0], runes: r[1] };
  const s = gemData.supportOf(n), KIND = { lineage: 'lineage', runeshape: 'runes' };
  return s && s.source !== 'cut' ? { kind: KIND[s.source] || 'none', level: s.source === 'lineage' ? file().level : 1 } : null;
}
// The supports of the same name from an uncut gem, the highest tier first.
function tiersOf(base) {
  return ['', ' I', ' II', ' III', ' IV', ' V'].map((t) => base + t).filter((n) => gemData.nameOf(n, 'support') === n && isCut(n)).sort((a, b) => (gemData.supportOf(b).tier || 1) - (gemData.supportOf(a).tier || 1));
}
const works = (name, skill, others) => gemData.fits(name, skill, others).ok !== false;
function insteadOf(name, skill, others) {
  const n = present(name), list = [own(file().now, n)].concat(tiersOf(baseOf(n))).filter((x) => x && x !== n && isCut(x));
  return list.find((x) => !(others || []).includes(x) && works(x, skill, others)) || '';
}
function standIn(name, skill, others, level) {
  const s = gemData.supportOf(name), rest = (others || []).filter((x) => x !== name);
  if (!s || s.source !== 'lineage') return '';
  const found = gemData.supportsOfFamily(s.family).filter((x) => x !== s.name && isCut(x) && (TIER_FROM[gemData.supportOf(x).tier || 1] || 1) <= level && !rest.includes(x) && works(x, skill, rest));
  const at = (x) => s.family.findIndex((f) => gemData.supportOf(x).family.includes(f));
  return found.sort((a, b) => at(a) - at(b) || (gemData.supportOf(b).tier || 1) - (gemData.supportOf(a).tier || 1))[0] || '';
}
// price: { text, day } of poe.ninja, or null.
function textOf(x, price) {
  if (!x) return '';
  if (x.kind === 'runes') return x.runes ? 'Runic gem. A Verisium Remnant makes it with the runes ' + x.runes + ' in this order, from area level ' + x.area + '.' : 'Runic gem. A Verisium Remnant makes it.';
  if (x.kind === 'none') return 'No source is known for this gem.';
  return 'Lineage support, character level ' + x.level + '. Currency Exchange: ' + (price ? 'about ' + price.text + ' (poe.ninja, ' + price.day + ')' : 'no price known') + '. ' +
    (x.drop == null ? '' : x.drop ? 'Dropped by ' + x.drop + (x.unsure ? ', named by one source only.' : '.') : 'Any monster in maps can drop it' + (x.unsure ? ', named by one source only.' : '.'));
}

// The place alone, for a table.
const whereOf = (x) => (x.kind === 'runes' ? 'Verisium Remnant' + (x.runes ? ': ' + x.runes + ', from area level ' + x.area : '') : x.kind === 'none' ? 'no source known' : (x.drop || 'Any monster in maps').replace(/^./, (c) => c.toUpperCase()) + (x.unsure ? ' (one source)' : ''));

module.exports = { whereOf, placeOf, levelOf, isGone, insteadOf, standIn, textOf };
