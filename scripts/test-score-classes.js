'use strict';
// Damage and survival of a swap for every ascendancy: a worn set is made from the gear lines of a build profile, then one piece is changed.
// Run: node scripts/test-score-classes.js (add "all" for every profile). The values of the formulas are in test-damage-model.js.
const path = require('path');
const ROOT = path.join(__dirname, '..'), src = (n) => require(path.join(ROOT, 'src', n));
const S = src('swapScore'), L = src('ledger'), M = src('damageModel'), B = src('buildProfile'), G = src('gemData'), eng = src('engine');
const FIX = require('./test-ledger'), IDX = require(path.join(ROOT, 'data', 'tree-index.json'));

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('FAIL ' + msg); } };
const same = (msg, a, b) => ok(JSON.stringify(a) === JSON.stringify(b), msg + ': ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b));
const near = (msg, a, b, tol = 1e-6) => ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), msg + ': ' + a + ', expected ' + b);

// ---------- the test builds ----------
// One build for each ascendancy, and further ones for damage kinds. [profile, kind, what the figure is about, or null: no figure and the start of the reason].
const BUILDS = [
  ['duelist/charged-slash', 'attack', 'Charged Slash'],
  ['duelist/squire-strength', 'attack', 'Sunder'],
  ['duelist/maa-eviscerate-rare', 'attack', 'Eviscerate'],
  ['duelist/maa-perforate-start', 'bleed', 'Perforate'],
  ['shadow/eclipse', 'attack', 'Blade of Night'],
  ['shadow/gas-arrow', 'attack', 'Gas Arrow'],
  ['ranger/ice-shot-end', 'attack', 'Ice Shot'],
  ['ranger/poisonburst-bow', 'poison', 'Poisonburst Arrow'],
  ['witch/infernalist/minion', 'minion', 'Spectre'],
  ['witch/blood-mage/exsanguinate-pin', 'spell', 'Exsanguinate'],
  ['witch/lich/ed-lich-low-gear', 'dot', 'Essence Drain'],
  ['witch/abyssal-lich/plants', 'spell', 'Entangle'],
  ['warrior/titan-sunder-earthshatter-dual', 'attack', 'Sunder'],
  ['warrior/warbringer-awt-sunder-spirit', 'totem', 'Sunder'],
  ['warrior/smith-shield-wall-fire', 'attack', 'Shield Wall'],
  ['sorceress/storm-arc-archmage', 'spell', 'Arc'],
  ['sorceress/chrono-ice-nova-low-gear', 'spell', 'Ice Nova'],
  ['sorceress/varashta-cold-djinn', 'minion', "Navira's Fracturing"],
  ['huntress/amazon-lightning-spear', 'attack', 'Lightning Spear'],
  ['huntress/sw-companion-starter', 'minion', 'Tame Beast'],
  ['huntress/rit-gloomform', 'attack', 'Shadow Illusion'],
  ['mercenary/tactician-glacial-lance', 'attack', 'Glacial Lance'],
  ['mercenary/witchhunter-galvanic-stormblast', 'attack', 'Galvanic Rounds'],
  ['mercenary/gemling-oil-ignite-endgame', 'ignite', 'Incendiary Shot'],
  ['monk/falling-thunder', 'attack', 'Falling Thunder'],
  ['monk/oil-barrage-wyvern', 'attack', 'Oil Barrage'],
  ['monk/ice', 'attack', 'Ice Strike'],
  ['monk/decay', 'attack', null, 'No damage data for Herald of Chayula'],
  ['druid/oracle-entangle-budget', 'spell', 'Entangle'],
  ['druid/radiance-ignite', 'ignite', 'Radiance'],
  ['druid/rampage-bear', 'attack', 'Rampage']
];

// ---------- items ----------
// Item class -> [base, low, high physical damage, critical hit chance, attacks per second, reload time] or [base, armour, evasion, energy shield, block].
const WEAPONS = {
  'One Hand Swords': ['Molten Shortsword', 43, 79, 5, 1.45], 'Two Hand Swords': ['Primordial Blade', 64, 119, 7, 1.25], 'One Hand Axes': ['Dread Hatchet', 32, 74, 5, 1.5], 'Two Hand Axes': ['Vile Greataxe', 51, 134, 5, 1.2],
  'One Hand Maces': ['Fortified Hammer', 70, 86, 5, 1.3], 'Two Hand Maces': ['Ruination Maul', 95, 116, 8, 1.1], Quarterstaves: ['Aegis Quarterstaff', 63, 104, 10, 1.3], Spears: ['Grand Spear', 56, 84, 5, 1.4], Daggers: ['Crescent Dagger', 22, 50, 15, 1.8],
  Claws: ['Talon Claw', 23, 79, 5, 1.65], Flails: ['Abyssal Flail', 34, 63, 10, 1.45], Talismans: ['Maji Talisman', 62, 115, 8, 1.2], Traps: ['Mechanised Trap', 41, 75, 10, 1.75], Bows: ['Fanatic Bow', 45, 75, 6.5, 1.2], Crossbows: ['Siege Crossbow', 24, 114, 5, 1.55, 0.75],
  Wands: ['Twisted Wand'], Staves: ['Permafrost Staff'], Sceptres: ['Hallowed Sceptre'], Quivers: ['Visceral Quiver'], Belts: ['Loaded Belt'], Amulets: ['Scarlet Pendant'], Rings: ['Biostatic Ring'], Jewels: ['Ruby']
};
const ARMOUR = { 'Body Armours': ['Test Coat', 496, 451, 153], Helmets: ['Test Helm', 374, 340, 109], Gloves: ['Test Gloves', 187, 170, 54], Boots: ['Test Boots', 280, 255, 83] };
const SHIELDS = { 'Tower Shields': ['Tawhoan Tower Shield', 264, 0, 0, 26], Shields: ['Tawhoan Tower Shield', 264, 0, 0, 26], 'Crest Shields': ['Blacksteel Crest Shield', 145, 0, 40, 25], Targes: ['Golden Targe', 145, 132, 0, 25], Bucklers: ['Desert Buckler', 0, 192, 0, 20], Foci: ['Tasalian Focus', 0, 0, 91, 0] };
const SLOT = { helmet: 'Helmets', body: 'Body Armours', gloves: 'Gloves', boots: 'Boots', belt: 'Belts', amulet: 'Amulets', ring: 'Rings', jewel: 'Jewels' };
const NAMES = { armour: 1, evasion: 2, es: 3 }, PROPS = [null, 'Armour', 'Evasion Rating', 'Energy Shield'], KEYS = [null, 'arm', 'eva', 'es'];
// An item with the lines, all local ones counted in its properties. defence: the defences of the build in order.
function make(cls, lines = [], defence = []) {
  const st = lines.flatMap((t) => eng.statsFromLine(t)), sum = (k) => st.filter((x) => x.key === k).reduce((n, x) => n + x.value, 0), props = [], W = WEAPONS[cls];
  if (W && W[1]) {
    const flat = (t) => lines.map((x) => x.match(new RegExp('^Adds (\\d+) to (\\d+) ' + t + ' Damage$'))).filter(Boolean).reduce((a, m) => [a[0] + +m[1], a[1] + +m[2]], [0, 0]), p = flat('Physical'), inc = 1.2 + sum('phys_pct') / 100;
    props.push('Physical Damage: ' + [0, 1].map((i) => Math.round((W[1 + i] + p[i]) * inc)).join('-') + ' (augmented)');
    for (const t of ['Fire', 'Cold', 'Lightning', 'Chaos']) if (flat(t)[1]) props.push(t + ' Damage: ' + flat(t).join('-') + ' (' + t.toLowerCase() + ')');
    const crit = lines.map((x) => x.match(/^\+([\d.]+)% to Critical Hit Chance$/)).filter(Boolean).reduce((n, m) => n + +m[1], 0);
    props.push('Critical Hit Chance: ' + (W[3] + crit).toFixed(2) + '%', 'Attacks per Second: ' + (W[4] * (1 + sum('attack_speed') / 100)).toFixed(2));
    if (W[5]) props.push('Reload Time: ' + W[5]);
  }
  const A = SHIELDS[cls] || ARMOUR[cls], two = defence.filter((d) => NAMES[d]).slice(0, 2).map((d) => NAMES[d]);
  if (A) {
    if (A[4]) props.push('Block chance: ' + A[4] + '%');
    for (const i of [1, 2, 3]) if (A[i] && (SHIELDS[cls] || !two.length || two.includes(i))) props.push(PROPS[i] + ': ' + Math.round((A[i] / (SHIELDS[cls] ? 1 : two.length || 3) + sum(KEYS[i] + '_flat')) * 1.2 * (1 + sum(KEYS[i] + '_pct') / 100)) + ' (augmented)');
  }
  const item = eng.parseItem(['Item Class: ' + cls, 'Rarity: Rare', 'Test Piece', (W || A)[0], '--------', 'Quality: +20% (augmented)', ...props, '--------', 'Item Level: 82', '--------', ...lines].join('\n'));
  if (!item) throw new Error('no item: ' + cls);
  return item;
}
// The lines the profile asks for on a piece, at a share of the best roll. Three prefixes and three suffixes at most.
function linesOf(p, slot, share) {
  const g = p.gear[slot] || { lines: [], alt: [] }, of = [g, ...(g.alt || [])].find((x) => x.lines.length) || g, out = [], used = new Set(), sides = { prefix: 0, suffix: 0 };
  for (const l of of.lines.slice().sort((a, b) => (b.must ? 20 : 0) + b.weight - (a.must ? 20 : 0) - a.weight)) {
    const parts = l.each ? (l.all ? l.each : [l.each[0]]) : [l], text = [];
    if (out.length >= 6 || (l.side && sides[l.side] >= 3) || used.has(parts[0].text)) continue;
    for (const x of parts) {
      const best = x.best && x.best[1];
      if (/#/.test(x.text) && !best) continue;
      const v = best * share, n = best <= 6 ? Math.max(1, Math.round(v)) : Math.round(v), two = [Math.round(v * 0.65), Math.round(v * 1.35)];
      text.push(/# to #/.test(x.text) ? x.text.replace(/#/g, () => two.shift()) : x.text.replace(/#/g, n));
    }
    if (!text.length) continue;
    used.add(parts[0].text); if (l.side) sides[l.side]++; out.push(...text);
  }
  return out;
}
const setOf = (p) => p.weapons[p.weapons.use] || { main: [], off: [] };
// The weapons of a companion are in the slots of the other set. hand: the slot as the profile names it.
const hand = (slot) => ({ weapon3: 'weapon', weapon4: 'offhand', offhand3: 'offhand' })[slot] || slot, place = (p, slot) => (p.weapons.use !== 'extra' ? slot : { weapon: 'weapon3', offhand: (WEAPONS[classOf(p, 'offhand')] || [])[1] ? 'weapon4' : 'offhand3' }[slot] || slot);
const classOf = (p, at, slot = hand(at)) => (slot === 'weapon' ? (setOf(p).main || [])[0] : slot === 'offhand' ? (setOf(p).off || [])[0] : SLOT[slot]);
const gearOf = (p, at, slot = hand(at)) => (slot === 'offhand' && classOf(p, slot) === 'Quivers' ? 'quiver' : p.weapons.use === 'extra' && /^(weapon|offhand)$/.test(slot) ? 'weaponExtra' : slot);
const pieceOf = (p, slot, share, lines) => make(classOf(p, slot), lines || linesOf(p, gearOf(p, slot), share), p.defence || []);
function wornOf(p, share) {
  const worn = {};
  for (const s of ['weapon', 'offhand'].concat(Object.keys(SLOT))) if (classOf(p, s)) worn[place(p, s)] = s === 'ring' || s === 'jewel' ? [pieceOf(p, s, share), pieceOf(p, s, share)] : pieceOf(p, s, share);
  return worn;
}
const LEVEL = 90;
function modelOf(p, worn, more) {
  const alt = B.roster().altAscendancies.find((a) => a.name === p.ascendancy), tree = L.readTree(FIX.TREE, p.notables.concat(p.keystoneIds), { cls: p.class, base: IDX.classBase[p.class], ascendancy: alt ? alt.of : p.ascendancy, asc: p.ascNodes }), g = L.gearSums(worn).stats;
  const res = Object.fromEntries(['fire', 'cold', 'lightning', 'chaos'].map((e) => [e, (g['res_' + e] || 0) + tree.res[e] - (e === 'chaos' ? 0 : 60)])), attrs = Object.fromEntries(['str', 'dex', 'int'].map((k) => [k, Math.max((p.attrs && p.attrs[k]) || 0, tree.attrs[k] + (g[k] || 0))]));
  return L.model(Object.assign({ equipped: worn, level: LEVEL, build: { style: { attack: 'melee', bleed: 'melee', poison: 'melee', totem: 'melee', minion: 'minion' }[p.kind] || 'spell', weaponClasses: {}, settings: { mainSkill: p.skill }, profile: p }, phase: { gems: p.gems }, res, attrs, tree, quest: FIX.REWARDS }, more));
}
// The figures of a worn set.
const now = (C) => { const F = L.figures(C, C.equipped); return { d: S.figureOf(C, F, C.equipped), s: S.survivalOf(C, F) }; };
const text = (o) => { const out = []; (function walk(v) { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(o); return out; };
const plain = (msg, list) => list.forEach((t) => ok(t.trim() && !/undefined|NaN|null|\[object|\u2014|\{|\}/.test(t), msg + ': text "' + t + '"'));
// Lines that do nothing for a build of the kind.
const OTHER = {
  attack: ['35% increased Spell Damage', '+3 to Level of all Spell Skills', 'Minions deal 40% increased Damage', '20% increased Cast Speed'],
  spell: ['+3 to Level of all Melee Skills', 'Minions deal 40% increased Damage', 'Adds 20 to 40 Physical Damage to Attacks', '15% increased Attack Speed'],
  minion: ['35% increased Spell Damage', '+3 to Level of all Melee Skills', '20% increased Cast Speed', '40% increased Critical Hit Chance for Spells']
};
OTHER.own = OTHER.attack.filter((t) => !/Minions/.test(t)); // the weapon of a companion with gear of its own
const formOf = (p, plan, slot, kinds) => (plan.companion ? (/^(weapon|offhand)$/.test(hand(slot)) ? 'own' : 'minion') : p.kind === 'minion' ? 'minion' : kinds.includes('spell') ? 'spell' : 'attack');

// ---------- every test build ----------
const joined = !L.gearSums({ offhand: make('One Hand Swords', ['100% increased Physical Damage']) }).stats.phys_pct; // ledger.js reads the lines of a weapon in the off hand as local
const all = process.argv.includes('all'), rows = all ? B.ids().map((id) => [id]) : BUILDS;
let swaps = 0, figures = 0;
for (const [id, kind, skill, why] of rows) {
  const p = B.byId(id);
  if (!p) { ok(false, 'no profile ' + id); continue; }
  const worn = wornOf(p, 0.7), C = modelOf(p, worn), n = S.figuresNow(C), plan = S.planOf(C), has = !!n.damage, kinds = (S.contextOf(C) || { kinds: [] }).kinds;
  if (has) figures++;
  if (!all) {
    same(id + ': kind', n.kind, kind);
    if (skill) { same(id + ': skill', n.skill, skill); ok(has, id + ': a damage figure (' + n.reasons.damage + ')'); } else ok(!has && n.reasons.damage.startsWith(why), id + ': reason "' + n.reasons.damage + '"');
  }
  ok(has ? n.damage[0] > 0 && n.damage[1] >= n.damage[0] && n.damage.every(Number.isFinite) && n.reasons.damage === null : !!n.reasons.damage, id + ': damage ' + JSON.stringify(n.damage) + ' ' + n.reasons.damage);
  ok(n.pool > 0 && n.reasons.survival === null, id + ': survival ' + n.pool);
  plain(id, n.notes.concat(n.reasons.damage || [], n.upper || []));
  ok(!!S.contextOf(C) === !!plan.args, id + ': context');
  for (const slot of Object.keys(worn)) {
    if (slot === 'offhand' && !joined && L.listOf(worn.offhand).some((x) => WEAPONS[x.itemClass] && WEAPONS[x.itemClass][1])) continue;
    const up = S.score(C, slot, pieceOf(p, slot, 1), 0), down = S.score(C, slot, pieceOf(p, slot, 0.35), 0), bare = S.score(C, slot, pieceOf(p, slot, 0, []), 0), odd = S.score(C, slot, pieceOf(p, slot, 0, OTHER[formOf(p, plan, slot, kinds)]), 0);
    swaps += 4;
    same(id + ' ' + slot + ': a figure or a reason', [up.damage !== null, up.survival !== null, !!up.text.reason, up.reasons.survival], [has, true, !has, null]);
    ok(up.damage >= 0 && up.survival >= 0, id + ' ' + slot + ': better lines, damage ' + up.damage + ', survival ' + up.survival);
    ok(down.damage <= 0 && down.survival <= 0, id + ' ' + slot + ': lower lines, damage ' + down.damage + ', survival ' + down.survival);
    same(id + ' ' + slot + ': lines for other builds', [odd.damage, odd.survival], [bare.damage, bare.survival]);
    same(id + ' ' + slot + ': note', up.text.note || null, n.upper ? 'The damage figure is an upper value. ' + n.upper : null);
    plain(id + ' ' + slot, text(up.text).concat(text(up.reasons)));
  }
}
const covered = new Set(rows.map(([id]) => (B.byId(id) || {}).ascendancy)), every = B.roster().classes.filter((c) => c.playable).flatMap((c) => c.ascendancies);
same('ascendancies without a test build', every.filter((a) => !covered.has(a)), []);
same('number of ascendancies', every.length, 27);

const at = (id, more, share = 0.7) => { const p = Object.assign({}, B.byId(id), more), worn = wornOf(p, share); return { p, worn, C: modelOf(p, worn) }; };
const wear = (C, worn) => Object.assign({}, C, { equipped: Object.assign({}, C.equipped, worn) });
const mid = (d) => (d.lo + d.hi) / 2;
const plus = (item, ...lines) => Object.assign({}, item, { mods: (item.mods || []).concat(lines.map((text) => ({ text }))) });

{ // ---------- a line that is made for one kind of damage ----------
  const LINES = [
    ['witch/lich/ed-lich-low-gear', '40% increased Chaos Damage'], ['sorceress/chrono-ice-nova-low-gear', '40% increased Cold Damage'],
    ['sorceress/storm-arc-archmage', '40% increased Critical Hit Chance for Spells'], ['witch/blood-mage/exsanguinate-pin', '30% increased Spell Damage'], ['witch/abyssal-lich/plants', '20% increased Cast Speed'],
    ['druid/radiance-ignite', '40% increased Fire Damage'], ['druid/rampage-bear', '15% increased Attack Speed'], ['monk/ice', 'Adds 10 to 20 Cold Damage to Attacks'], ['huntress/amazon-lightning-spear', '30% increased Projectile Damage'], ['duelist/squire-strength', 'Minions deal 40% increased Damage']
  ];
  for (const [id, line] of LINES) { const { p, C } = at(id), r = S.score(C, 'ring', make('Rings', [line], p.defence), 0), bare = S.score(C, 'ring', make('Rings', [], p.defence), 0); ok(r.damage > bare.damage, id + ': "' + line + '" gives ' + r.damage + ', without it ' + bare.damage); }
  // Lines of the ailments. A line the reader does not know yet is left out of the check.
  for (const [id, line] of [['druid/radiance-ignite', '40% increased Magnitude of Ignite you inflict'], ['ranger/poisonburst-bow', '40% increased Magnitude of Poison you inflict'], ['duelist/maa-perforate-start', '40% increased Magnitude of Bleeding you inflict'], ['ranger/poisonburst-bow', '24% increased Magnitude of Ailments you inflict']]) {
    if (!L.linesOf(line).length) { console.log('Not read yet: ' + line); continue; }
    const { C, worn } = at(id), a = now(C).d, b = now(wear(C, { amulet: plus(worn.amulet, line) })).d; ok(a.ailment[1] > 0 && b.hi > a.hi * 1.01 && b.lo >= a.lo, id + ': "' + line + '" ' + a.hi + ' to ' + b.hi);
  }
}

{ // ---------- lines with a type: the keys of the field parts of src/itemText.js ----------
  // The gear sums of the worn set with further stats, names and conditions.
  const more = (C, stats, names = [], cond = []) => { const F = L.figures(C, C.equipped), g = F.gear, s = Object.assign({}, g.stats); for (const [k, v] of Object.entries(stats)) s[k] = (s[k] || 0) + v; return S.figureOf(C, Object.assign({}, F, { gear: Object.assign({}, g, { stats: s, names: g.names.concat(names), cond: g.cond.concat(cond) }) }), C.equipped); };
  // from: the stats of the set that counts as 0. A tiny typed line there leaves out the lines that are read without their types.
  const gain = (id, stats, names, cond, from = {}) => { const { C } = at(id); return (mid(more(C, stats, names, cond)) / mid(more(C, from)) - 1) * 100; }, TYPES = { extra_phys_cold: 1e-9 };
  const ARC = 'sorceress/storm-arc-archmage', BOW = 'ranger/ice-shot-end', SLAM = 'warrior/titan-sunder-earthshatter-dual';
  for (const k of ['dmg_attack', 'dmg_weapon', 'dmg_melee', 'dmg_phys']) near('a spell does not use ' + k, gain(ARC, { dmg_pct: 40, [k]: 40 }), 0, 1e-6);
  ok(gain(ARC, { dmg_pct: 40 }) > 3, 'a spell uses increased Damage');
  near('a spell does not use the critical hits of attacks', gain(ARC, { crit_chance: 40, crit_attack: 40 }), 0, 1e-6);
  near('a bow does not use melee damage', gain(BOW, { dmg_pct: 40, dmg_melee: 40 }), 0, 1e-6); ok(gain(SLAM, { dmg_pct: 40, dmg_melee: 40 }) > 3 && gain(BOW, { dmg_pct: 40, dmg_attack: 40 }) > 3, 'a slam uses melee damage, a bow attack damage');
  const cold = gain(ARC, { extra_dmg: 20, extra_all_cold: 20 }, [], [], TYPES), two = gain(ARC, { extra_dmg: 20, extra_all_cold: 10, extra_all_fire: 10 }, [], [], TYPES); ok(cold > 5 && two > 5, 'extra damage of one type and of two types: ' + cold + ', ' + two);
  near('extra damage of Physical Damage does nothing for a skill without it', gain(ARC, { extra_dmg: 50, extra_phys_fire: 50 }, [], [], TYPES), 0, 1e-6);
  near('a line for a condition hands its parts on', gain(ARC, {}, [], [{ key: 'dmg_pct', value: 40, cond: 'with Spells', parts: { dmg_attack: 40 } }]), 0, 1e-6);
  ok(gain(ARC, {}, [{ key: 'lvl_named', name: 'Lightning', value: 2 }]) > 5 && gain(ARC, {}, [{ key: 'lvl_named', name: 'Fire', value: 2 }]) === 0, 'levels of Lightning Skills count for Arc, levels of Fire Skills do not');
  const { C } = at(SLAM), typed = more(C, { extra_dmg: 20, extra_all_cold: 20, convert: 50, convert_phys_fire: 50 }).notCounted, open = more(C, { extra_dmg: 20, convert: 50 }).notCounted;
  const parts = !!L.gearSums({ ring: make('Rings', ['Gain 20% of Damage as Extra Cold Damage']) }).stats.extra_all_cold; // the reader and the ledger hand the types on
  same('the note about types is there only without the types', [typed, open].map((l) => l.filter((x) => /read without their type/.test(x)).length), [0, parts ? 0 : 2]);
  if (parts) {
    const ring = (id, line) => { const { p, C } = at(id), r = (lines) => S.score(C, 'ring', make('Rings', lines, p.defence), 0).damage; return r([line]) - r([]); };
    same('attack damage on a ring for a spell', ring(ARC, '30% increased Attack Damage'), 0); ok(ring(SLAM, '30% increased Attack Damage') > 1 && ring(ARC, 'Gain 20% of Damage as Extra Cold Damage') > 3, 'attack damage for a slam, extra damage for a spell');
  } else console.log('Skipped: item lines with a type. The item reader does not give them yet');
}

if (joined) { // ---------- two weapons ----------
  const id = 'warrior/titan-sunder-earthshatter-dual', { C, worn, p } = at(id), a = now(C).d, swapped = now(wear(C, { weapon: worn.offhand, offhand: worn.weapon })).d;
  near(id + ': the hand of a weapon does not matter', mid(swapped), mid(a), 1e-9);
  const strong = pieceOf(p, 'offhand', 1), up = S.score(C, 'offhand', strong), both = now(wear(C, { weapon: strong, offhand: strong })).d, one = now(wear(C, { offhand: strong })).d;
  ok(up.damage > 0 && up.survival === 0, id + ': a better weapon in the off hand, damage ' + up.damage);
  ok(mid(one) > mid(a) && mid(one) < mid(both), id + ': one better weapon is between none and two');
  const low = Object.assign({}, strong, { quality: 0 }), raised = S.atQuality(low, 'offhand');
  ok(raised !== low && parseFloat(raised.props['Physical Damage']) > parseFloat(low.props['Physical Damage']) && raised.props['Attacks per Second'] === low.props['Attacks per Second'], 'a weapon in the off hand counts at 20% quality');
} else console.log('Skipped: two weapons. src/ledger.js reads a weapon in the off hand as armour');

{ // ---------- a skill in another gem ----------
  // The supports of the gem count. A trigger gem: how often it uses the skill is not known, the figure is for one use.
  const id = 'sorceress/chrono-ice-nova-low-gear', { C, p } = at(id), stage = (gems, hosted, more, x) => S.figuresNow(Object.assign({}, C, { gems, phase: { gems, hosted }, build: Object.assign({}, C.build, { settings: {} }), profile: Object.assign({}, p, { skill: 'Comet', skillText: 'Comet', damageSkill: 'Comet' }, more) }, x));
  const SUP = ['Magnified Area I', 'Cold Mastery'], held = stage([['Cast on Elemental Ailment', SUP], ['Comet', []]], { Comet: 'Cast on Elemental Ailment' }, { host: 'Cast on Elemental Ailment' }), old = stage([['Cast on Elemental Ailment', SUP.concat('Comet')]], undefined, { host: 'Cast on Elemental Ailment' }), own = stage([['Comet', SUP]]), bare = stage([['Cast on Elemental Ailment', []], ['Comet', []]], { Comet: 'Cast on Elemental Ailment' }, { host: 'Cast on Elemental Ailment' });
  const often = 'How often Cast on Elemental Ailment uses Comet: not known, the figure is the damage of one use';
  same('a skill in a trigger gem: one use, with the reason', [held.perUse, held.rate, held.upper, held.notes.includes(often), held.skill], [true, null, null, true, 'Comet']);
  same('both forms of a held skill give the same figure', old.damage, held.damage);
  ok(held.damage[0] > 0 && held.damage[1] > bare.damage[1] && !own.perUse && !own.notes.includes(often), 'the supports of the gem count: ' + JSON.stringify([held.damage, bare.damage, own.damage]));
  // A trigger with a rate of its own in the rules has a figure for each second.
  const R = M.rules(), E = Object.keys(R.parts).find((n) => Object.values(R.parts[n]).some((x) => x.every) && G.skillOf(n) && G.skillOf(n).kind !== 'minion'), timed = E && M.damageOf(Object.assign({ kind: 'spell', name: E, entry: G.skillOf(E), level: 20, tags: G.skillOf(E).tags, sums: [], supports: [], weapons: [], charLevel: 90 }, { trigger: 'Cast on Elemental Ailment' }), { lineTypes: true });
  ok(!E || !timed.perUse, 'a skill with a rate in the data: ' + E);
}

{ // ---------- a number of minions or totems ----------
  const { C, p } = at('witch/infernalist/minion'), early = { gems: C.gems }, late = { gems: C.gems }, B1 = Object.assign({}, C.build, { phases: [early, late] }), run = (phase, more) => S.figuresNow(Object.assign({}, C, { build: B1, phase, profile: Object.assign({}, p, more) })), number = (r) => r.notes.filter((t) => /^Number of minions/.test(t));
  same('the number of the build data counts at the last stage, a typed one at each', [run(late), run(early), run(early, { count: 5, countTyped: true })].map(number), [['Number of minions in use: ' + p.count + ', from the build data'], ['Number of minions in use: not known, one counts'], ['Number of minions in use: 5, typed']]);
  if (run(late).damage) ok(run(late).damage[1] > run(early).damage[1], 'more minions, more damage');
}

{ // ---------- totems ----------
  const LINE = '+1 to maximum number of Summoned Totems', one = (id, more) => { const x = at(id, more); return [mid(now(x.C).d), S.score(x.C, 'amulet', plus(x.worn.amulet, LINE)).damage]; };
  // The guide uses 3 totems, 1 of them is known from the skill. With Ancestral Bond the number doubles: 2 x 2 is more than the 3 of the guide.
  for (const [id, n, next] of [['duelist/shockwave-totem', 3, 4], ['warrior/warbringer-awt-sunder-spirit', 4, 6]]) { same(id + ': totems of the guide', B.byId(id).count, 3); near(id + ': one more totem', one(id)[1], (next / n - 1) * 100, 0.05); }
  near('twice the totems', one('duelist/shockwave-totem', { count: 6 })[0], one('duelist/shockwave-totem')[0] * 2, 1e-6);
}

{ // ---------- minions ----------
  const id = 'witch/infernalist/minion', { C } = at(id), named = Object.assign({}, C, { build: Object.assign({}, C.build, { settings: { minion: 'Vaal Guard' } }) }), n = S.figuresNow(named);
  ok(n.damage && n.damage[0] > 0 && n.reasons.damage === null, id + ': the monster typed by the user gives a figure ' + n.reasons.damage);
  ok(n.notes.some((t) => /^\d+ monsters have the name Vaal Guard/.test(t)), id + ': several monsters of one name are noted');
  const up = S.score(named, 'amulet', make('Amulets', ['+2 to Level of all Minion Skills'])), bare = S.score(named, 'amulet', make('Amulets'));
  ok(up.damage > bare.damage + 5, id + ': levels of minion skills, ' + up.damage + ' and ' + bare.damage);
  const own = B.ids().map((x) => B.byId(x)).find((p) => p.kind === 'minion' && p.count > 1 && S.planOf(modelOf(p, {})).args && !S.planOf(modelOf(p, {})).reason && p.minion);
  if (own) { const a = now(modelOf(own, wornOf(own, 0.7))).d, twice = now(modelOf(Object.assign({}, own, { count: own.count * 2 }), wornOf(own, 0.7))).d; if (a.lo) near(own.id + ': twice the minions', mid(twice), mid(a) * 2, 1e-6); }
}

{ // ---------- upper values and figures for each use ----------
  const note = (id) => { const { C, worn } = at(id); return [S.figuresNow(C).upper, S.score(C, 'amulet', worn.amulet).text.note || null]; };
  for (const [id, re] of [['shadow/gas-arrow', /^Gas Arrow, Explosion: one for each arrow counts/], ['druid/walking-calamity-bear', /^Walking Calamity, Small Meteor/]]) {
    const [u, t] = note(id); ok(re.test(u || ''), id + ': upper value "' + u + '"'); same(id + ': the note of a swap', t, 'The damage figure is an upper value. ' + u);
  }
  for (const id of ['shadow/viper', 'druid/werewolf-shred', 'huntress/rit-gloomform', 'monk/ice']) same(id + ': no upper value', note(id), [null, null]);
  const aura = S.figuresNow(at('druid/radiance-ignite').C); ok(aura.damage && !aura.perUse, 'an ignite that is always there has a figure for each second');
}

{ // ---------- a weapon the skill does not work with ----------
  const { p, C } = at('monk/ice'), r = S.score(C, 'weapon', make('One Hand Maces', ['170% increased Physical Damage'], p.defence)), t = 'Ice Strike does not work with One Hand Maces';
  same('a wrong weapon', [r.damage, r.breaks.includes(t), r.verdict !== 'upgrade', r.text.reason], [null, true, true, 'No damage figure. ' + t]);
  const gone = S.score(C, 'weapon', null); ok(gone.damage === null && /^No damage figure\. No worn weapon is saved$/.test(gone.text.reason), 'no weapon: ' + gone.text.reason);
  ok(/^Flame Breath does not work with One Hand Maces$/.test(S.figuresNow(at('druid/oracle-flame-breath-strength').C).reasons.damage), 'the weapon of a guide that does not fit its skill');
}

{ // ---------- missing data ----------
  // 1. A guide without a profile.
  const { p, worn } = at('sorceress/storm-arc-archmage'), bare = (style, more) => L.model(Object.assign({ equipped: worn, level: LEVEL, build: { style, weaponClasses: {} }, phase: { gems: [] } }, more));
  for (const style of ['spell', 'minion']) {
    const n = S.figuresNow(bare(style)), r = S.score(bare(style), 'body', pieceOf(p, 'body', 1));
    same('no profile, ' + style, [n.damage, n.rate, n.kind, n.pool > 0, r.damage, r.survival > 0, r.text.damage === undefined], [null, null, null, true, null, true, true]);
    ok(/^The build is not known/.test(n.reasons.damage) && r.text.reason === 'No damage figure. ' + n.reasons.damage && r.reasons.damage === n.reasons.damage, 'no profile, ' + style + ': reason "' + n.reasons.damage + '"');
    ok(S.contextOf(bare(style)) === null && S.levelWorth(bare(style), 2) > 1.05, 'no profile, ' + style + ': no context, a weapon level counts 5%');
  }
  const mace = make('Two Hand Maces'), melee = S.figuresNow(L.model({ equipped: { weapon: mace }, level: LEVEL, build: { style: 'melee', weaponClasses: {} }, phase: { gems: [] } }));
  ok(melee.damage && melee.kind === 'attack', 'no profile, melee: the attack with the weapon counts');
  // 2. A profile with a skill that is in no data file, and one with no skill.
  const odd = (more) => S.figuresNow(modelOf(Object.assign({}, p, { skill: 'Made-up Skill', skillText: 'Made-up Skill', damageSkill: null, part: null, granted: [], gems: [['Made-up Skill', ['Made-up Support']]] }, more), worn));
  for (const kind of ['spell', 'dot', 'ignite', 'totem', 'minion']) { const n = odd({ kind }); ok(n.damage === null && /Made-up Skill/.test(n.reasons.damage) && n.pool > 0, 'unknown skill, ' + kind + ': reason "' + n.reasons.damage + '"'); plain('unknown skill, ' + kind, [n.reasons.damage]); }
  const swing = S.figuresNow(modelOf(Object.assign({}, B.byId('monk/ice'), { skill: 'Made-up Skill', skillText: null, damageSkill: null, part: null, gems: [] }), at('monk/ice').worn));
  ok(swing.damage && swing.notes.some((t) => t === 'No damage data for Made-up Skill. The figure is the one of the weapon'), 'unknown attack: the weapon counts, with a note ' + swing.notes.join(', '));
  for (const kind of [null, 'spell', 'minion']) { const n = odd({ kind, skill: null, skillText: null }); same('no skill, ' + kind, [n.damage, n.reasons.damage], [null, 'The main skill of the build is not known']); }
  // 3. A character with no gear, no level.
  const fresh = modelOf(B.byId('monk/ice'), {}), f = S.figuresNow(fresh), first = S.score(fresh, 'body', pieceOf(B.byId('monk/ice'), 'body', 0.7));
  same('no gear', [f.damage, f.pool, f.reasons.damage, f.reasons.survival], [null, null, 'No worn weapon is saved', 'No worn gear is saved']);
  same('no gear, first piece', [first.damage, first.survival, first.reasons.survival], [null, null, 'No worn gear is saved']);
  const young = Object.assign({}, at('sorceress/storm-arc-archmage').C, { level: null, life: null }), y = S.figuresNow(young); ok(y.pool === null && y.reasons.survival === 'The level of the character is not known' && (y.damage || y.reasons.damage), 'no level: ' + y.reasons.survival);
}

{ // ---------- the Knight, and the figures that other files use ----------
  const p = B.byId('duelist/charged-slash'), worn = FIX.wornSet(), C = FIX.modelFor(worn), withIt = Object.assign({}, C, { profile: p });
  same('own values with and without the profile', ['weapon', 'body', 'ring'].map((s) => S.score(withIt, s, pieceOf(p, s, 1), 0).text), ['weapon', 'body', 'ring'].map((s) => S.score(C, s, pieceOf(p, s, 1), 0).text));
  same('the set of the rules', [S.planOf(withIt).set, S.planOf(C).set, S.planOf(at('duelist/maa-eviscerate-rare').C).set, S.planOf(at('duelist/squire-strength').C).set], ['own', 'own', 'all', 'all']);
  const worth = B.ids().filter((_, i) => i % 7 === 0).map((id) => [id, S.levelWorth(at(id).C, 1)]).filter(([, v]) => !(v > 1 && v < 1.5)); same('a skill level is worth 0% to 50%', worth, []);
  same('no levels', S.levelWorth(C, 0), 1);
  same('condShare without a build', [S.condShare('with Two Handed Melee Weapons', 10, { weaponClass: 'Two Hand Swords', block: 0 }), S.condShare('with Two Handed Melee Weapons', 10, { weaponClass: 'Bows', block: 0 })], [[1, 1], [0, 0]]);
  const spell = S.contextOf(at('sorceress/storm-arc-archmage').C); ok(spell.kinds.includes('spell') && !spell.kinds.includes('attack') && spell.tags.length > 0, 'the context of a spell build ' + JSON.stringify(spell.kinds));
  same('the caller keeps its set', [Object.keys(C.equipped).length, C.equipped === worn || Object.keys(worn).length], [Object.keys(worn).length, C.equipped === worn || Object.keys(worn).length]);
}

{ // ---------- speed ----------
  const { C, worn } = at('huntress/rit-gloomform'), t = process.hrtime.bigint(); for (let i = 0; i < 300; i++) S.score(C, 'amulet', worn.amulet);
  const ms = Number(process.hrtime.bigint() - t) / 3e8; console.log('one swap: ' + ms.toFixed(2) + ' ms'); ok(ms < 3, 'one swap takes ' + ms.toFixed(2) + ' ms');
}

console.log((all ? 'all profiles' : 'test builds') + ': ' + rows.length + ', ' + figures + ' with a damage figure, ' + swaps + ' swaps');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
