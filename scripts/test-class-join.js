'use strict';
// The parts for all classes together: stat keys from the item reader to the pools of the damage model and the tree weights, the weapons of a companion in the
// slots of the app, names of ascendancy nodes, trade categories, lines of a guide against the profile. Run: node scripts/test-class-join.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), src = (n) => require(path.join(ROOT, 'src', n)), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'), json = (f) => JSON.parse(read(f));
const L = src('ledger'), S = src('swapScore'), M = src('damageModel'), B = src('buildProfile'), eng = src('engine'), T = src('itemText'), FIX = require('./test-ledger');
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + (JSON.stringify(got) || '').slice(0, 400))); } };
const same = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, got);

// ---------- 1. every key of a damage line has a reader ----------
{
  const lines = new Set(), put = (s) => { if (s) lines.add(String(s).replace(/#/g, '10')); }, tree = read('data/tree.js'), TREE = JSON.parse(tree.slice(tree.indexOf('{', tree.indexOf('POE2_TREE')), tree.lastIndexOf('}') + 1));
  for (const id of B.ids()) for (const [slot, g] of Object.entries(B.byId(id).gear)) if (!/flask|charm/.test(slot)) for (const p of [g].concat(g.alt || [])) for (const l of p.lines) for (const x of l.each || [l]) put(x.text);
  for (const n of Object.values(TREE.nodes).concat(...Object.values(TREE.asc).map((a) => Object.values(a.nodes)))) for (const s of (n[4] || []).concat(...Object.values((typeof n[7] === 'object' && n[7]) || {}).map((c) => (c && c[1]) || []))) put(s);
  const keys = new Map(), R = M.rules(), pools = new Set(), W = json('data/tree-weights.json').general, typed = /^(?:extra|convert)_(?:all|ele|phys|fire|cold|lightning|chaos)_/;
  for (const s of lines) for (const x of L.linesOf(s)) for (const k of [x.key].concat(Object.keys(x.parts || {}))) if (!keys.has(k)) keys.set(k, s);
  (function walk(v) { if (typeof v === 'string') pools.add(v.replace(/^[@-]/, '')); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })([R.pools, R.tags]);
  // Keys with the look of damage. The rest is no damage of the main skill: thorns, a taken hit, the finer half of a key with a reader, Parry.
  const damage = [...keys.keys()].filter((k) => /_(?:dmg|pct)$|^dmg_|^crit_|_speed$|^pen_|^lvl_|^flat_|_mag$|_faster$/.test(k)), REST = /^(?:thorns|stun|str|dex|int|spirit|block|life|mana|es|eva|arm|max|res|deflect|accuracy|break|ward|attrs|explicit|recoup|leech|crit_dmg_(?:inc|add)$|crit_(?:taken|hits_taken)|curse|shock|chill|freeze|impale|wither|parried|slow|daze|aura|banner|ail_non|ignite_mag_taken|parry_dmg|minion_(?:life|temp)|dmg_per_ailment|proj_speed|use_speed|warcry_speed|lvl_named|aoe|charm|flask|rarity|quality|totem_life|bleed_chance_pct|glory|mark|move)/;
  const open = damage.filter((k) => !pools.has(k) && !typed.test(k) && !REST.test(k));
  ok(lines.size > 2500 && damage.length > 60 && !open.length, 'a damage line whose key no pool reads', open.map((k) => k + ' (' + keys.get(k) + ')'));
  const lost = Object.keys(W.defence).filter((k) => !keys.has(k) && !W.read.some((r) => r.keys.includes(k)) && !L.linesOf('Gain 10% of maximum Life as Extra maximum Energy Shield').some((x) => x.key === k) && k !== 'es_from_life');
  ok(!lost.length, 'a row of general.defence that no line reaches', lost);
  ok(W.only.every((r) => r.attack || r.tag) && !W.read.some((r) => r.keys.includes('extra_dmg')), 'the types of extra damage come from the item reader');
}

// ---------- 2. the test character ----------
const IDX = json('data/tree-index.json'), LEVEL = 90;
const WEAPON = { 'One Hand Maces': [70, 86, 5, 1.3], 'Two Hand Swords': [64, 119, 7, 1.25], Crossbows: [24, 114, 5, 1.55], Bows: [45, 75, 6.5, 1.2], Quarterstaves: [63, 104, 10, 1.3] };
const item = (cls, ...lines) => { const w = WEAPON[cls]; return T.readItem(['Item Class: ' + cls, 'Rarity: Rare', 'Test Piece', 'Test Base', '--------', ...(w ? ['Physical Damage: ' + w[0] * 2 + '-' + w[1] * 2, 'Critical Hit Chance: ' + w[2] + '%', 'Attacks per Second: ' + w[3]].concat(cls === 'Crossbows' ? ['Reload Time: 0.75'] : []) : ['Quality: 0%']), '--------', 'Item Level: 82', '--------', ...lines].join('\n')); };
const model = (id, worn, more) => { const p = Object.assign({}, B.byId(id), more), tree = L.readTree(FIX.TREE, p.notables, { cls: p.class, base: IDX.classBase[p.class], ascendancy: p.ascendancy, asc: [] }); return L.model({ equipped: worn, level: LEVEL, build: { style: 'melee', weaponClasses: {}, settings: {}, profile: p }, phase: { gems: p.gems }, res: null, attrs: tree.attrs, tree, quest: FIX.REWARDS }); };
const figure = (C) => S.figureOf(C, L.figures(C, C.equipped), C.equipped), gain = (id, cls, line, off, more) => { const f = (...l) => { const d = figure(model(id, { weapon: item(cls), offhand: off, ring: [item('Rings', ...l)] }, more)); return d.lo + d.hi; }; return (f(line) / f() - 1) * 100; };

// Lines for one kind of attack count there and nowhere else.
{
  const SWORD = ['duelist/maa-eviscerate-rare', 'Two Hand Swords', item('Tower Shields')], BOW = ['ranger/ice-shot-end', 'Bows'], OIL = ['mercenary/gemling-oil-ignite-endgame', 'Crossbows', undefined, { skillText: 'Oil Grenade', damageSkill: 'Oil Grenade' }], of = (b, line) => gain(b[0], b[1], line, b[2], b[3]);
  ok(of(SWORD, '20% increased Melee Attack Speed') > 5 && Math.abs(of(BOW, '20% increased Melee Attack Speed')) < 1e-9, 'melee attack speed: melee only', [of(SWORD, '20% increased Melee Attack Speed'), of(BOW, '20% increased Melee Attack Speed')]);
  ok(of(OIL, '40% increased Grenade Damage') > 5 && Math.abs(of(BOW, '40% increased Grenade Damage')) < 1e-9, 'grenade damage: grenades only', of(OIL, '40% increased Grenade Damage'));
  ok(of(BOW, '40% increased Attack Cold Damage') > 1 && Math.abs(of(BOW, '40% increased Attack Chaos Damage')) < 1e-9, 'attack damage of a type', [of(BOW, '40% increased Attack Cold Damage'), of(BOW, '40% increased Attack Chaos Damage')]);
  // The set figure.own reads the same lines.
  const K = model('duelist/charged-slash', { weapon: item('Two Hand Swords') }), a = figure(K), b = figure(Object.assign({}, K, { equipped: Object.assign({}, K.equipped, { ring: [item('Rings', '20% increased Melee Attack Speed')] }) })); ok(b.lo > a.lo * 1.05 && b.hi > a.hi * 1.05, 'figure.own reads melee attack speed', [a.lo, b.lo]);
}

// ---------- 3. the weapons of a companion ----------
{
  const id = 'duelist/squire-strength', mace = item('One Hand Maces'), own = item('Sceptres'), f = (worn) => figure(model(id, worn)), a = f({ weaponExtra: mace, offhandExtra: mace }), hand = f({ weapon: mace, offhand: mace }), b = f({ weapon: own, weapon3: mace, weapon4: mace }), one = f({ weapon: own, weapon3: mace }), none = f({ weapon: own });
  ok(a.lo > 0 && a.lo === b.lo && a.hi === b.hi, 'the weapons of the other set are the ones of the companion', [a.lo, b.lo]); ok(one.lo > 0 && one.lo < b.lo, 'one weapon gives less than two', [one.lo, b.lo]);
  same([none.lo, none.reason, hand.lo, hand.reason], [null, 'The weapon of the Squire is not saved', null, 'The weapon of the Squire is not saved'], 'no weapon of it saved. The weapon in the hand of the character is not the one of the companion');
  same([figure(model('druid/radiance-ignite', {}, { kind: null, skill: 'Made-up Skill', skillText: 'Made-up Skill', damageSkill: null })).reason, figure(model('druid/radiance-ignite', {}, { kind: null, skill: 'War Banner', skillText: 'War Banner', damageSkill: null })).reason], ['No damage data for Made-up Skill', 'War Banner deals no damage of its own'], 'a skill that is not in the data, and one without damage');
  const C = model(id, { weapon: own, weapon3: mace, weapon4: mace }), up = S.score(C, 'weapon3', item('One Hand Maces', 'Adds 30 to 50 Fire Damage'), 0); ok(up.damage !== null && up.survival === 0, 'a swap in its slot has a figure', [up.damage, up.survival]);
}

// ---------- 4. survival: Life that passives reserve ----------
{
  const C = model('witch/lich/ed-lich-low-gear', { body: item('Body Armours', '+100 to maximum Life') }), F = L.figures(C, C.equipped), all = S.survivalOf(C, Object.assign({}, F, { lifeReserved: 0 })), less = S.survivalOf(C, Object.assign({}, F, { lifeReserved: 25 }));
  ok(less.pool < all.pool, 'reserved Life is no part of the pool', [all.pool, less.pool]);
  const K = model('duelist/charged-slash', { body: item('Body Armours', '+100 to maximum Life') }), G = L.figures(K, K.equipped); same(S.survivalOf(K, Object.assign({}, G, { lifeReserved: 25 })).pool, S.survivalOf(K, G).pool, 'the rules of the Knight have no such layer');
}

// ---------- 5. names, trade, lines of a guide ----------
{
  const { PassiveTracker } = src('passiveTracker'), one = (cls, asc) => new PassiveTracker([{ className: cls, ascendancy: asc, phases: [{ passives: [], ascendancy: [] }] }]);
  const alt = Object.entries(IDX.ascAlt);
  ok(alt.length > 0, 'an ascendancy on the places of another one');
  for (const [asc, a] of alt) { const t = one(IDX.ascClass[asc], asc), [log, [id, name]] = Object.entries(a.ids)[0], of = t.nameOf(id, a.of); same([t.apply('allocated', log, name), [...t.asc[0]], [...t.ascIds[0]], t.nameOf(id, asc)], [0, [name], [id], name], asc + ': a node of the game log'); ok(of && of !== name, a.of + ' keeps its own name', of); t.apply('unallocated', log, name); same([t.asc[0].size, t.ascIds[0].size], [0, 0], asc + ': the node is taken back'); }
  const cat = src('tradeLink').categoryFor, b = (id, wc) => ({ className: '', weaponClasses: wc || {}, profile: B.byId(id) });
  same([cat('weapon', b('ranger/ice-shot-end')), cat('offhand', b('witch/lich/ed-lich-low-gear')), cat('weapon', b('monk/ice', { Quarterstaves: 'weapon' })), cat('weapon', { weaponClasses: {} })], ['weapon.bow', 'armour.focus', 'weapon.warstaff', null], 'trade categories with the profile');
  // A guide line with a condition gets the weight of the same line of the profile.
  const hit = B.ids().map((id) => [id, B.byId(id)]).flatMap(([id, p]) => Object.entries(p.gear).flatMap(([slot, g]) => g.lines.filter((l) => /\|/.test(l.key || '') && l.weight > 0 && !/#.*#/.test(l.text)).map((l) => [id, p, slot, l]))).slice(0, 5);
  ok(hit.length === 5, 'profiles with weighted lines that have a condition', hit.length);
  for (const [id, p, slot, l] of hit) {
    const text = l.text.replace('#', '10'), r = B.profileOf({ className: p.class, ascendancy: p.ascendancy, mainSkill: p.skill, weaponClasses: {}, phases: [{ key: 'end', gems: p.gems, gear: { [slot]: [text] } }] }, null, {}).profile, got = ((r.gear[slot] || { lines: [] }).lines[0] || {});
    ok(got.text === text && got.key === l.key && got.weight > 0, id + ': "' + text + '" of a guide', [got.text, got.key, got.weight]);
  }
}
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
