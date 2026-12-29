'use strict';
// What fewer points of an attribute do to the skill gems in use. The needs come from src/ledger.js and data/gem-needs.json. waived and uncounted are
// the functions of src/ledger.js: the gear page and the tree pages count the same gems.
// No file states the gem levels. A gem with no known level counts with the highest level that the present total allows.
const ledger = require('./ledger');

const KEYS = ['str', 'dex', 'int'];
const NAME = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' };
const { andList: and, shareOf, waived, uncounted } = ledger;
const topOf = (level) => (level ? ledger.maxGemLevel(level) : 20);

// The need of the gems for one attribute. o: { key, have, gems: [names], gemLevels: { name: level }, level (character) }
// Returns { need, why, open }. open: gems whose level is not known. have null: a gem with no known level counts at the highest level.
function gemNeed(o) {
  const levels = o.gemLevels || {}, top = topOf(o.level), rows = [], open = [];
  for (const gem of new Set([...(o.gems || []), ...Object.keys(levels)])) {
    const share = shareOf(gem, o.key);
    if (!share) continue;
    if (!levels[gem]) open.push(gem);
    const lv = levels[gem] || (o.have === null || o.have === undefined ? top : ledger.gemLevelAt(share, o.have, top));
    if (lv) rows.push({ gem, lv, known: !!levels[gem], need: ledger.gemNeed(share, lv) });
  }
  const need = Math.max(0, ...rows.map((r) => r.need)), at = rows.filter((r) => need && r.need === need);
  const why = !at.length ? '' : and(at.map((r) => r.gem)) + ' at gem level ' + [...new Set(at.map((r) => r.lv))].join(' or ') + (at.some((r) => !r.known) ? (o.have === null || o.have === undefined ? '. The level is not known.' : ', the highest level the total allows. The level is not known.') : '.');
  return { need, why, open };
}

// What a lower total does, as text. '' when every gem still runs at its level.
// o: { key, have, after, gems, gemLevels, level, from: 'panel' | 'estimate' }. have null: the total is not known.
function dropText(o) {
  const name = NAME[o.key], levels = o.gemLevels || {}, top = topOf(o.level), used = [...new Set(o.gems || [])].filter((g) => shareOf(g, o.key));
  if (o.have === null || o.have === undefined) return used.length ? 'The ' + name + ' total is not known. Scan the character panel first. ' + and(used.length > 4 ? used.slice(0, 3).concat(used.length - 3 + ' more gems') : used) + ' need' + (used.length === 1 ? 's' : '') + ' ' + name + '.' : '';
  const groups = new Map();
  for (const gem of used) {
    const share = shareOf(gem, o.key), now = levels[gem] || ledger.gemLevelAt(share, o.have, top), then = ledger.gemLevelAt(share, o.after, top);
    if (then >= now) continue;
    const k = levels[gem] ? 'k' + now : then + '|' + now;
    if (!groups.has(k)) groups.set(k, { gems: [], now, then, known: !!levels[gem], need: ledger.gemNeed(share, now) });
    groups.get(k).gems.push(gem);
  }
  if (!groups.size) return '';
  const list = [...groups.values()], est = o.from !== 'panel';
  return name + ' ' + (est ? 'about ' : '') + o.have + ' to ' + (est ? 'about ' : '') + o.after + '. ' +
    list.map((g) => (g.known ? and(g.gems) + ' (gem level ' + g.now + ') need' + (g.gems.length === 1 ? 's ' : ' ') + g.need + ' and turn' + (g.gems.length === 1 ? 's' : '') + ' off.' : and(g.gems) + ': gem level ' + g.then + ' at most, ' + g.now + ' before.')).join(' ') +
    (list.some((g) => !g.known) ? ' Read the gem levels first.' : '') + (est ? ' The total is an estimate. Scan the character panel first.' : '');
}

// The gems that a lower total limits. o: { key, have, after, gems, gemLevels, level }. have null: every gem that needs the attribute.
// Returns [{ gem, level, known, need }]. level: the known one, or the highest one the present total allows. A gem with a known level is
// always there, so the level can be changed.
function limits(o) {
  const levels = o.gemLevels || {}, top = topOf(o.level), out = [];
  for (const gem of new Set([...(o.gems || []), ...Object.keys(levels)])) {
    const share = shareOf(gem, o.key);
    if (!share) continue;
    const none = o.have === null || o.have === undefined, level = levels[gem] || (none ? top : ledger.gemLevelAt(share, o.have, top)), need = level ? ledger.gemNeed(share, level) : 0;
    if (levels[gem] || (need && (none || need > o.after))) out.push({ gem, level, known: !!levels[gem], need });
  }
  return out;
}

// The check of a step in one line. text: a result of dropText or the text of a route.
//   First the node of the refund (src/treeMaps.js): to read it, and with which attribute to go on or which one stays, or the node to set first.
//   A node with the attribute that needs another change first is no "go on": the page of the tree has that change.
//   Then a gem that turns off, or the reason and the action. After a node to read the action is enough.
function brief(text) {
  const l = (String(text || '').match(/[^.]+(?:\.\d[^.]*)*(?:\.|$)/g) || []).map((x) => x.trim()).filter(Boolean), out = [];
  if (/^Read the attribute of the node/.test(l[0])) {
    const set = l.map((x) => /^\w+: set one (\w+) attribute node/.exec(x)).find(Boolean);
    out.push('Read the attribute of the node.', ...(set ? ['Go on only with ' + set[1] + '.'] : l.map((x) => /^(\w+): keep the node/.exec(x)).filter(Boolean).map((m) => m[1] + ': keep it.')));
    l.splice(0, 1); while (/^(?:Strength|Dexterity|Intelligence): /.test(l[0])) l.shift();
  } else if (/^Set /.test(l[0])) out.push(l.shift());
  const off = l.find((x) => / turns? off\.$/.test(x)), act = l.find((x) => /^(?:Scan|Read) /.test(x));
  if (act && /^Scan /.test(act) && out.length && /^Read /.test(out[0]) && !off) out[0] = 'Scan the panel, read the node.'; // both in one line
  else if (off) out.push(...new Set([l[0], off])); else if (l.length < 3 && !out.length) out.push(...l); else if (l.length) out.push(...(out.length && act ? [act] : [l[0], act || l[1]].filter(Boolean)));
  return out.join(' ');
}

module.exports = { uncounted, gemNeed, dropText, brief, limits, waived, and, KEYS, NAME };
