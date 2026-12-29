'use strict';
// Checks of the line "To repair it" of a copied item (ledger.swap): each named rune change is made on a copy of the worn set, the
// resistances are counted again from the item texts, and the sockets are counted. Made rings and made runes, both ring places.
// Run: node scripts/test-repairs.js
const F = require('./test-ledger');
const L = require('../src/ledger');
const eng = require('../src/engine');

const ELE = ['fire', 'cold', 'lightning'], ALL = ELE.concat('chaos'), CAP = 75;
const up = (e) => e[0].toUpperCase() + e.slice(1);
const line = (text, rune) => ({ text, rune: !!rune, stats: eng.statsFromLine(text) });
const figure = (text) => +(/\d+/.exec(text) || [0])[0];

// The set with the named runes in it. runes: Map from a rune line to the number of runes in it. Result: { set, faults }.
// faults: a line that lost more runes than it had, an item with more runes than sockets.
function apply(set, repairs, runes) {
  const faults = [], out = new Map(), gone = new Map(), added = new Map();
  for (const r of repairs) {
    const old = r.from == null ? null : (r.item.mods || []).find((m) => m.rune && m.text === r.from);
    if (r.from != null && !old) { faults.push('no rune line "' + r.from + '" on ' + r.item.name); continue; }
    if (old) gone.set(old, (gone.get(old) || 0) + 1);
    added.set(r.item, (added.get(r.item) || []).concat(line('+' + r.value + '% to ' + up(r.el) + ' Resistance', true)));
  }
  for (const [m, n] of gone) if (n > runes.get(m)) faults.push(n + ' runes out of "' + m.text + '" with ' + runes.get(m));
  for (const [it, more] of added) {
    let count = more.length;
    const mods = [];
    for (const m of it.mods) {
      if (!m.rune) { mods.push(m); continue; }
      const had = runes.get(m), n = had - (gone.get(m) || 0);
      count += Math.max(0, n);
      if (n === had) mods.push(m); else if (n > 0) mods.push(line(m.text.replace(/\d+/, String(figure(m.text) / had * n)), true));
    }
    if (count > (it.sockets || 0)) faults.push(it.name + ' has ' + count + ' runes in ' + it.sockets + ' sockets');
    out.set(it, Object.assign({}, it, { mods: mods.concat(more) }));
  }
  const change = (x) => out.get(x) || x;
  return { set: Object.fromEntries(Object.entries(set).map(([k, v]) => [k, Array.isArray(v) ? v.map(change) : change(v)])), faults };
}
// One swap checked. model: ledger.model() of the worn set. Result: { faults: [text], repairs, breaks, left }.
function check(C, slot, piece, idx, runes) {
  const r = L.swap(C, slot, piece, idx), next = L.withPiece(C.equipped, slot, piece, idx), faults = [];
  if (!r.res) return { faults, repairs: [], breaks: r.breaks, left: r.left };
  const a = apply(next, r.repairs, runes), was = L.gearSums(next).stats, now = L.gearSums(a.set).stats;
  faults.push(...a.faults);
  const after = Object.fromEntries(ALL.map((e) => [e, r.res[e][1] + (now['res_' + e] || 0) - (was['res_' + e] || 0)]));
  for (const x of r.repairs) if (after[x.el] < CAP) faults.push(up(x.el) + ' is ' + after[x.el] + '% with its repair');
  for (const e of ALL) {
    const start = r.res[e][1];
    if (start >= CAP && after[e] < CAP) faults.push('a repair takes ' + up(e) + ' from ' + start + '% to ' + after[e] + '%');
    if (start < CAP && after[e] < start) faults.push('a repair takes ' + up(e) + ' from ' + start + '% to ' + after[e] + '%');
  }
  const short = ELE.filter((e) => after[e] < CAP && r.res[e][1] < r.res[e][0]), told = r.left.filter((t) => /resistance falls to/.test(t)).length;
  if (r.fixes.length && short.length !== told) faults.push('the text leaves ' + told + ' resistances open, the figures ' + short.length);
  if (new Set(r.fixes).size !== r.fixes.length) faults.push('a text is there twice');
  return { faults, repairs: r.repairs, breaks: r.breaks, left: r.left, fixes: r.fixes, after };
}
// The runes of a set by the values of data/craft-items.json: how many one line holds.
function runesOf(set) {
  const out = new Map();
  for (const v of Object.values(set)) for (const it of [].concat(v)) {
    const lines = ((it && it.mods) || []).filter((m) => m.rune);
    for (const m of lines) out.set(m, lines.length === 1 ? Math.max(1, m.count || (it.sockets && figure(m.text) >= 28 ? it.sockets : 1)) : 1);
  }
  return out;
}
module.exports = { apply, check, runesOf };

if (require.main === module) {
  let passed = 0, failed = 0;
  const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got))); } };
  const ring = (name, res) => eng.parseItem(['Item Class: Rings', 'Rarity: Rare', name, 'Iron Ring', '--------', 'Item Level: 80', '--------', ...ALL.filter((e) => res[e]).map((e) => '+' + res[e] + '% to ' + up(e) + ' Resistance'), '+20 to maximum Life'].join('\n'));
  // A piece with two sockets. runes: [[text of the line, runes in it]].
  const CLS = { body: ['Body Armours', 'Test Plate'], helmet: ['Helmets', 'Test Helm'], gloves: ['Gloves', 'Test Gauntlets'], boots: ['Boots', 'Test Greaves'] };
  const counted = new Map();
  const piece = (slot, sockets, runes, corrupt) => {
    const [cls, name] = CLS[slot], it = eng.parseItem(['Item Class: ' + cls, 'Rarity: Rare', name + ' Made', 'Test Base', '--------', 'Armour: 1000', '--------', 'Sockets: ' + 'S '.repeat(sockets), '--------', 'Item Level: 80', '--------', ...runes.map(([t]) => t + ' (rune)'), '--------', '+50 to maximum Life'].concat(corrupt ? ['--------', 'Corrupted'] : []).join('\n'));
    const lines = it.mods.filter((m) => m.rune);
    if (lines.length !== runes.length || it.sockets !== sockets) throw new Error('made item: ' + JSON.stringify([lines, it.sockets]));
    lines.forEach((m, i) => counted.set(m, runes[i][1]));
    return it;
  };
  const resLine = (e, n) => ['+' + 18 * n + '% to ' + up(e) + ' Resistance', n], ARM = (n) => [18 * n + '% increased Armour, Evasion and Energy Shield', n];
  const SETS = {
    'armour runes': [[2, [ARM(2)]], [1, [ARM(1)]], [1, [ARM(1)]], [1, [ARM(1)]]],
    'empty sockets': [[2, []], [1, []], [1, [ARM(1)]], [1, [ARM(1)]]],
    'resistance runes': [[2, [resLine('fire', 2)]], [1, [resLine('cold', 1)]], [1, [resLine('lightning', 1)]], [1, [resLine('chaos', 1)]]],
    'both': [[2, [resLine('cold', 1), ARM(1)]], [1, [resLine('fire', 1)]], [1, [resLine('fire', 1)]], [1, []]],
    'one armour rune': [[2, [ARM(1), resLine('cold', 1)]], [1, [resLine('cold', 1)]], [0, []], [0, []]],
    'corrupted': [[2, [ARM(2)], true], [1, [resLine('fire', 1)], true], [1, [ARM(1)], true], [1, [resLine('cold', 1)]]]
  };
  const V = [0, 12, 30, 45], WORN = [{ fire: 30, cold: 30 }, { lightning: 30, chaos: 12 }];
  let swaps = 0, repaired = 0, twice = 0, open = 0;
  const bad = [], kinds = new Set();
  for (const [name, parts] of Object.entries(SETS)) {
    const eq = { ring: WORN.map((r, i) => ring('Worn Loop ' + (i + 1), r)) };
    Object.keys(CLS).forEach((slot, i) => { eq[slot] = piece(slot, ...parts[i]); });
    // Totals of the worn set: at the cap, and with points to spare.
    for (const start of [{ fire: 75, cold: 75, lightning: 75, chaos: 20 }, { fire: 80, cold: 94, lightning: 77, chaos: 75 }, { fire: 99, cold: 76, lightning: 95, chaos: 94 }, { fire: 74, cold: 77, lightning: 78, chaos: 79 }]) {
      const C = L.model({ equipped: eq, level: 90, res: start, resFrom: 'panel' });
      for (const fire of V) for (const cold of V) for (const lightning of V) for (const chaos of [0, 12]) for (const idx of [0, 1]) {
        const r = check(C, 'ring', ring('New Loop', { fire, cold, lightning, chaos }), idx, counted);
        swaps++; if (r.repairs.length) repaired++; if (r.repairs.length > 1) twice++; if (r.left.length) open++;
        for (const x of r.repairs) kinds.add(x.from == null ? 'empty' : Object.keys(x.less).length ? 'resistance' : 'armour');
        if (r.faults.length) bad.push([name, start, { fire, cold, lightning, chaos }, idx, r.faults, r.fixes]);
      }
    }
  }
  ok(!bad.length, bad.length + ' of ' + swaps + ' ring swaps with a wrong repair', bad.slice(0, 3));
  ok(swaps === 6 * 4 * 128 * 2 && repaired > 1000 && twice > 50 && open > 100, 'the swaps hold single repairs, two repairs at once and breaks with no repair', [swaps, repaired, twice, open]);
  ok(['empty', 'resistance', 'armour'].every((k) => kinds.has(k)), 'every kind of rune change is used', [...kinds]);

  // One case in full: two resistances break, and one piece has two armour runes.
  const one = { ring: [ring('Worn Loop', { fire: 16, cold: 16 })], body: piece('body', 2, [ARM(2)]) };
  const C1 = L.model({ equipped: one, level: 90, res: { fire: 80, cold: 80, lightning: 75, chaos: 0 }, resFrom: 'panel' }), r1 = check(C1, 'ring', ring('New Loop', {}), 0, counted);
  ok(r1.repairs.length === 2 && !r1.left.length && r1.fixes[0].endsWith('goes from armour 1000 to 868') && r1.fixes[1].endsWith('goes from armour 868 to 735'), 'two repairs on one piece: the second starts from the first', r1.fixes);
  // The second repair has no socket left.
  const two = Object.assign({}, one, { body: piece('body', 1, [ARM(1)]) }), r2 = check(L.model({ equipped: two, level: 90, res: { fire: 80, cold: 80, lightning: 75, chaos: 0 }, resFrom: 'panel' }), 'ring', ring('New Loop', {}), 0, counted);
  ok(r2.repairs.length === 1 && r2.left.length === 1 && /^Cold resistance falls to 64%/.test(r2.left[0]), 'one socket for two breaks: the other break is named as open', [r2.fixes, r2.left]);
  // A cold rune can go out only while Cold stays at 75.
  const spare = (cold) => { const eq = { ring: [ring('Worn Loop', { fire: 16 })], body: piece('body', 1, [resLine('cold', 1)]) }; return check(L.model({ equipped: eq, level: 90, res: { fire: 80, cold, lightning: 75, chaos: 0 }, resFrom: 'panel' }), 'ring', ring('New Loop', {}), 0, counted); };
  ok(spare(93).repairs.length === 1 && spare(93).after.cold === 75 && !spare(92).repairs.length, 'a resistance rune goes out only with 18 points past 75', [spare(93).fixes, spare(92).fixes]);
  // No socket at all: every break is open.
  const bare = check(L.model({ equipped: { ring: one.ring }, level: 90, res: { fire: 80, cold: 80, lightning: 75, chaos: 0 }, resFrom: 'panel' }), 'ring', ring('New Loop', {}), 0, counted);
  ok(!bare.repairs.length && bare.breaks.length === 2 && bare.left.join() === bare.breaks.join(), 'no repair for any break: every break is named as open', [bare.breaks, bare.left]);

  console.log(passed + ' passed, ' + failed + ' failed (' + swaps + ' swaps, ' + repaired + ' with a repair, ' + twice + ' with two or more, ' + open + ' with a break that stays open)');
  process.exit(failed ? 1 : 0);
}
