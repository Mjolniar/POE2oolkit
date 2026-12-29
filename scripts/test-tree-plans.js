'use strict';
// Passive tree of every class: the ascendancy trees of data/tree.js, the tree data of src/treeMaps.js, the suggestions and the route of
// src/treeOptimize.js for one or more builds of each of the 27 ascendancies, and three builds with missing data. Run: node scripts/test-tree-plans.js
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 500))); } };
const none = (list, name) => ok(!list.length, name, list.slice(0, 6));
const flat = (o) => JSON.stringify(o), ms = (t) => Number(process.hrtime.bigint() - t) / 1e6, str = String;
const to = require('../src/treeOptimize'), tm = require('../src/treeMaps'), B = require('../src/buildProfile'), G = require('../src/gemData'), { readTree } = require('./import-tree');
const T = readTree(path.join(ROOT, 'data', 'tree.js')), IDX = read('data/tree-index.json'), W = read('data/tree-weights.json');
const ASCS = B.roster().classes.flatMap((c) => c.ascendancies.map((a) => [c.name, a]));
const flags = (n) => Object.assign({}, ...n.slice(7).filter(Boolean));

// The page data of a character. take: passive node ids, asc: ascendancy node ids.
const page = (cls, take, asc, level, routes, whole) => tm.buildTrees({ name: 'Tester', className: cls, saved: { passives: take, asc, level }, routes: routes || {}, whole });
const treeOf = (d, key) => d.trees.find((t) => t.key === key);
const joined = (tree, set) => { // the nodes of set that connect to a start inside set
  const adj = new Map(); for (const e of tree.edges) for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) { if (!adj.has(str(a))) adj.set(str(a), []); adj.get(str(a)).push(str(b)); }
  const seen = new Set(tree.nodes.filter((n) => n.k === 'start' && n.t).map((n) => str(n.id))), q = [...seen]; let n = 0;
  while (q.length) for (const b of adj.get(q.pop()) || []) if (set.has(b) && !seen.has(b)) { seen.add(b); q.push(b); n++; }
  return n;
};

// ---- data: 27 ascendancy trees, options, locks ----
none(ASCS.filter(([, a]) => !T.asc[a]).map((x) => x[1]), 'each ascendancy has a tree');
ok(ASCS.length === 27 && Object.keys(T.asc).length >= 27, '27 ascendancies', Object.keys(T.asc).length);
const rows = Object.entries(T.asc).flatMap(([a, t]) => Object.entries(t.nodes).map(([id, n]) => ({ a, id, n, f: flags(n), t })));
const picks = rows.filter((x) => x.f.o), locks = rows.filter((x) => x.f.need);
ok(picks.length === 14, '14 nodes with options', picks.length);
none(picks.filter((x) => x.f.o.length < 2 || x.f.o.some((s) => typeof s !== 'string' || s.length < 5) || new Set(x.f.o).size !== x.f.o.length).map((x) => x.id), 'each option has its own text');
ok(locks.length === 13, '13 locked nodes', locks.length);
none(locks.filter((x) => x.f.need.some((id) => !x.t.nodes[id])).map((x) => x.id), 'a locked node names nodes of its own tree');
none(locks.filter((x) => x.f.opt && !(flags(x.t.nodes[x.f.need[0]]).o || [])[x.f.opt - 1]).map((x) => x.id), 'the option a lock needs is there');
const AL = T.asc['Abyssal Lich'], LI = T.asc.Lich;
ok(AL && AL.of === 'Lich' && AL.cls === LI.cls && Object.keys(AL.nodes).length === 19, 'Abyssal Lich: 19 nodes on the places of the Lich');
ok(Object.entries(AL.nodes).filter(([id, n]) => n[2] !== 5 && n[3] !== LI.nodes[id][3]).length >= 5, 'Abyssal Lich: nodes with their own names');
none(Object.values(IDX.ascAlt['Abyssal Lich'].ids).filter(([id, n]) => AL.nodes[id][3] !== n).map((x) => x[1]), 'Abyssal Lich: the names of the log ids fit the tree');
for (const [c, a] of ASCS) {
  const d = page(a, [], [], 1), t = treeOf(d, 'ascendancy'), p = treeOf(d, 'passive');
  ok(t && t.nodes.length === Object.keys(T.asc[a].nodes).length && t.nodes.find((n) => n.k === 'start').t && d.cls === a && !d.problems.length, a + ': page data of a new character', d.problems);
  ok(p.nodes.filter((n) => n.k === 'start').length === 1 && str(p.nodes.find((n) => n.k === 'start').id) === str(IDX.starts[c]), a + ': starts at the ' + c + ' start');
}

// ---- tree data: options, locks, class versions, more starts, points of ascendancy nodes ----
{
  const t = treeOf(page('Master at Arms', [], [635], 40), 'ascendancy'), n = t.nodes.find((x) => x.id === '2349');
  ok(t.nodes.find((x) => x.id === '635').o.length === 3 && n.nd[0] === '635' && t.nodes.find((x) => x.id === '635').o.some((o) => o.startsWith(n.lk)), 'locked node: its need and the option it needs', [n.nd, n.lk]);
  const own = Object.entries(IDX.opts).slice(0, 400).flatMap(([id, by]) => Object.keys(by).map((c) => [id, c, by[c][0]]));
  const at = {}; for (const [, c] of own) at[c] = at[c] || treeOf(page(c, [], [], 1, {}, true), 'passive');
  none(own.filter(([id, c, name]) => at[c].nodes.some((x) => x.id === id && x.n !== name)), 'class versions: the name of the class');
  const s = (asc) => treeOf(page('Pathfinder', [], asc, 60), 'passive'), a = s([12795]), b = s([]);
  ok(a.nodes.filter((x) => x.k === 'start').length === 2 && b.nodes.filter((x) => x.k === 'start').length === 1, 'Path of the Sorceress opens a second start');
  const steps = (p, asc) => { const tr = treeOf(page('Pathfinder', [], asc, 60, {}, true), 'passive'); return to.profileRoute({ tree: tr, buildProfile: p }); };
  const near = T.startEdges.map((e) => [str(e[0]), str(e[1])]).flatMap(([x, y]) => (x === str(IDX.starts.Sorceress) ? [y] : y === str(IDX.starts.Sorceress) ? [x] : []));
  const far = steps({ notables: near.slice(0, 1) }, []), open = steps({ notables: near.slice(0, 1) }, [12795]);
  ok(open.steps.length === 1 && far.steps.length > 3, 'the second start counts for the route', [open.steps.length, far.steps.length]);
  const R = treeOf(page('Titan', [], [30115], 60), 'passive'), R0 = treeOf(page('Titan', [], [], 60), 'passive');
  ok(R.rules.small === 50 && R0.rules.small === undefined, 'Hulking Form: small nodes are 50% stronger');
}

// ---- which skills have a model ----
ok(to.hasModel('Charged Slash') && to.hasModel('Fireball') && !to.hasModel('') && !to.hasModel(undefined), 'without build data every skill with damage');
ok(['Fireball', 'Ice Nova', 'Sunder', 'Skeletal Sniper'].every((s) => to.hasModel(s, {})), 'with build data every skill with damage, also without a profile');
ok(!to.hasModel('No Such Skill', {}) && !to.hasModel('', {}) && !to.hasModel(undefined, { id: null }), 'an unknown skill has none');
{
  const t = treeOf(page('Invoker', [], [], 1), 'passive');
  const a = to.optimizePassive({ tree: t }), b = to.optimizePassive({ tree: t, skill: 'No Such Skill', buildProfile: {} }), c = to.optimizePassive({ tree: t, skill: 'No Such Skill' });
  ok(!a.ok && !b.ok && !c.ok && [a, b, c].every((r) => r.text && !/undefined|null/.test(r.text)), 'no skill or an unknown one: a text and no plan', [a.text, b.text, c.text]);
}
{ // no class, ascendancy or skill decides anything in the code
  const code = ['treeOptimize', 'treeMaps'].map((f) => fs.readFileSync(path.join(ROOT, 'src', f + '.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '')).join('\n');
  const names = [...ASCS.map((x) => x[1]), ...B.roster().classes.map((x) => x.name), ...new Set(B.ids().map((id) => B.byId(id).skill).filter(Boolean))];
  none(names.filter((n) => new RegExp("['\"`]" + n.replace(/[^\w ]/g, '.') + "['\"`]").test(code)), 'no name of a class, ascendancy or skill in the code');
}

// ---- the builds ----
const IDS = ('duelist/charged-slash duelist/squire-strength duelist/maa-eviscerate-rare shadow/eclipse shadow/gas-arrow ranger/ice-shot-end ranger/poisonburst-bow witch/infernalist/minion witch/blood-mage/exsanguinate-pin ' +
  'witch/lich/ed-lich-low-gear witch/abyssal-lich/plants warrior/titan-sunder-earthshatter-dual warrior/warbringer-awt-sunder-spirit warrior/smith-shield-wall-fire sorceress/storm-arc-archmage sorceress/chrono-ice-nova-low-gear ' +
  'sorceress/varashta-cold-djinn huntress/amazon-lightning-spear huntress/sw-companion-starter huntress/rit-gloomform mercenary/tactician-glacial-lance mercenary/witchhunter-galvanic-stormblast mercenary/gemling-oil-ignite-endgame ' +
  'monk/falling-thunder monk/ice monk/decay druid/oracle-entangle-budget druid/radiance-ignite duelist/maa-perforate-start druid/rampage-bear monk/oil-barrage-wyvern').split(' ');
none(IDS.filter((id) => !B.byId(id)), 'each test build has a profile');
none(ASCS.filter(([, a]) => !IDS.some((id) => (B.byId(id) || {}).ascendancy === a)).map((x) => x[1]), 'the test builds cover the 27 ascendancies');
const ONLY = W.general.only.concat(W.general.shares).map((r) => new RegExp(r.re, 'i')), READ = W.general.read.map((r) => Object.assign({}, r, { rx: new RegExp(r.re, 'i') })), L = require('../src/ledger');
// The stats of a line, read here on their own: the figure of damageModel has to agree with the one of the tree.
const stats = (t) => { for (const r of READ) { const m = t.match(r.rx); if (m) return r.keys.map((key) => ({ key, value: r.value || Number(m[r.n || 1]), cond: (r.cond || '').replace(/\$(\d)/g, (_, i) => (m[i] || '').toLowerCase()).trim() })); } return L.linesOf(t); };
const WEAPON = (cls, more) => 'Item Class: ' + cls + '\nRarity: Rare\nTest Grip\nTest Base\n--------\nPhysical Damage: 100-200\nCritical Hit Chance: 8.00%\nAttacks per Second: 1.50\n--------\nItem Level: 80\n--------\n' + (more || '60% increased Elemental Damage with Attacks');
const off = [], times = [];
let plans = 0, slow = 0;
for (const id of IDS) {
  const p = B.byId(id), cls = p.ascendancy, named = new RegExp(p.skill === 'Charged Slash' ? 'Ready Stance' : 'Charged Slash|Squire|Ready Stance'), d0 = page(cls, [], [], 1, {}, true), whole = treeOf(d0, 'passive'), asc = treeOf(d0, 'ascendancy');
  // The route from the class start.
  const t0 = process.hrtime.bigint(), r = to.profileRoute({ tree: whole, ascendancy: asc, buildProfile: p, skill: p.skill, level: 1, free: 0, about: d0.about, state: 's', at: 5 });
  slow = Math.max(slow, ms(t0));
  const at = new Map(whole.nodes.map((n) => [str(n.id), n])), ids = r.steps.map((s) => str(s.id)), set = new Set(), known = new Set(p.keystoneIds.map(str)), bad = [];
  ok(r.ok && r.steps.length > 40 && r.routes.passive === r.steps && r.profile === 'build' && r.state === 's' && r.at === 5, id + ': a route', [r.ok, r.text]);
  for (const s of r.steps) { const n = at.get(str(s.id)); set.add(str(s.id)); if (!n || joined(whole, set) !== set.size || (n.k === 'keystone' && !known.has(str(n.id))) || (n.nd || []).some((x) => !set.has(str(x))) || !s.reason || /[{}]|undefined/.test(s.reason)) bad.push(s); }
  ok(!bad.length && new Set(ids).size === ids.length, id + ': each step connects to the one before, no foreign keystone, no locked node', bad.slice(0, 2));
  ok(r.steps.every((s, i) => s.level === Math.min(100, i + 2)) && r.steps.length <= 123, id + ': one level for each point, at most 123 points', r.steps.slice(-1));
  const want = [...new Set([...p.notables, ...p.keystoneIds].map(str))], got = want.filter((x) => set.has(x)).length;
  ok(got + r.missing.filter((n) => !(p.ascNodes || []).some((x) => (T.asc[cls].nodes[x] || [])[3] === n)).length + r.left.length >= want.length && got >= want.length * 0.5, id + ': the passives of the build data are in the route or named', [got, want.length, r.missing, r.left]);
  const a = (r.routes.ascendancy || []).map((s) => str(s.id)), as = new Map(asc.nodes.map((n) => [str(n.id), n])), aset = new Set();
  ok(a.length && a.filter((x) => !as.get(x).z).length <= 8 && a.every((x) => { aset.add(x); return as.get(x) && (as.get(x).nd || []).every((y) => aset.has(str(y))); }) && (p.ascNodes || []).every((x) => aset.has(str(x))), id + ': the ascendancy nodes, at most 8 points', [a, p.ascNodes]);
  // The route on the page.
  const cut = Math.floor(ids.length * 0.6), some = r.steps.slice(0, cut).map((s) => s.id), level = cut + 1;
  const kept = to.profileRoute({ tree: treeOf(page(cls, some, [], level, {}, true), 'passive'), ascendancy: asc, buildProfile: p, skill: p.skill, level, free: 0, about: page(cls, some, [], level).about });
  const d1 = page(cls, some, [], level, to.withRoute({ passive: [{ id: 1, reason: 'x' }], 'passive:alt': {} }, kept)), pt = treeOf(d1, 'passive'), numbered = pt.nodes.filter((n) => n.p);
  ok(!d1.problems.length && !pt.noRoute && numbered.length === kept.steps.length && numbered.find((n) => n.p === 1).id === str(kept.steps[0].id), id + ': the route on the page, with the next step', [d1.problems, pt.noRoute, numbered.length, kept.steps.length]);
  // The suggestions.
  const now = treeOf(page(cls, some, [], level), 'passive'), args = { tree: now, buildProfile: p, skill: p.skill, level, free: 3, equipped: {}, gems: p.gems.map((g) => g[0]), attrs: null, seeds: [1], rounds: 1500 };
  ok(to.hasModel(p.skill, p), id + ': has a model');
  for (const profile of ['damage', 'defence']) {
    const x = to.optimizePassive(Object.assign({ profile }, args)), text = flat([x.text, x.notes, x.assumptions, x.attrs]);
    ok(x.ok && x.skill && !/undefined|null%|NaN/.test(text) && !named.test(text), id + ': ' + profile + ' plan', x.ok ? text.match(/.{40}(?:undefined|NaN|Charged Slash|Squire|Ready Stance).{20}/) : x.text);
    if (!x.ok) continue;
    plans++; times.push(x.ms);
    const have = new Set(now.nodes.filter((n) => n.t && n.k !== 'start').map((n) => str(n.id))), faults = [], need = new Set(want);
    for (const m of [...x.moves, ...x.checks]) {
      for (const n of m.refund) { have.delete(str(n.id)); if (need.has(str(n.id))) faults.push('refund of ' + n.n); }
      for (const n of m.take) have.add(str(n.id));
      if (joined(now, have) !== have.size) faults.push('cut after move ' + m.n);
      if (!(m.effect[profile === 'damage' ? 'damage' : 'defence'].min > -0.05)) faults.push('move ' + m.n + ' loses');
    }
    none(faults, id + ': ' + profile + ' plan: each move connects and gains, no passive of the build data is refunded');
    ok(profile !== 'damage' || x.moves.length + x.checks.length + x.later.length > 0, id + ': free points get a suggestion', x.text);
  }
  // The model against damageModel: eight more nodes, every condition met.
  const full = Object.assign({}, args, { assume: { cond: 1, kill: 1, boss: 1, moving: 1, ally: 1, ancestral: 1 }, equipped: { weapon: { raw: WEAPON(((p.weapons[p.weapons.use] || {}).main || [])[0] || 'Staves') } } });
  const P = to.inner.prepare(full), X = to.inner.measureOf(full, to.inner.skillFor(p.skill, p), P.G.nodes);
  ok(P.ok && X.ratio, id + ': the damage model gives a figure', X.none);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; X.ratio && k < 4; k++) {
    const more = Uint8Array.from(P.start), add = { stats: {}, cond: [] };
    for (let t = 0, c = 0; t < 500 && c < 8; t++) {
      const i = Math.floor(rnd() * P.N), n = P.G.nodes[i];
      if (more[i] || !['small', 'notable'].includes(n.k) || !n.s.length || n.s.some((l) => ONLY.some((x) => x.test(l))) || !P.model.vec(n, '').v.slice(0, P.model.R0).some(Boolean)) continue;
      more[i] = 1; c++;
      for (const l of n.s) for (const x of stats(l)) if (x.cond) add.cond.push(x); else for (const [a1, v] of Object.entries(Object.assign({ [x.key]: x.value }, x.parts))) add.stats[a1] = (add.stats[a1] || 0) + v;
    }
    const mine = Math.exp(P.model.logs(to.inner.sumOf(P, more))[0] - P.model.logs(to.inner.sumOf(P, P.start))[0]);
    off.push([Math.abs(mine / X.ratio(add)[1] - 1), id, k]);
  }
}
off.sort((a, b) => a[0] - b[0]);
ok(off.length >= 110 && off[off.length >> 1][0] < 0.01 && off[Math.floor(off.length * 0.9)][0] < 0.06, 'tree model and damage model agree: half of the sets within 1%, 9 of 10 within 6%', [off.length, off[off.length >> 1], off[Math.floor(off.length * 0.9)], off[off.length - 1]]);

// ---- what counts for which kind of build ----
{
  const wide = {}, gain = (id, line, o) => { const p = B.byId(id), t = wide[p.ascendancy] || (wide[p.ascendancy] = treeOf(page(p.ascendancy, [], [], 1, {}, true), 'passive')), P = to.inner.prepare(Object.assign({ tree: t, buildProfile: p, skill: p.skill, level: 80, equipped: {}, empty: true }, o)), T0 = to.inner.sumOf(P, P.start), v = P.model.vec({ k: 'small', s: [line] }, '').v, e = P.model.compare(T0, T0.map((x, i) => x + v[i])); return [e.damage.base, e.defence.base]; };
  const zero = (x) => Math.abs(x[0]) < 1e-9 && Math.abs(x[1]) < 1e-9;
  ok(gain('sorceress/storm-arc-archmage', '10% increased Spell Damage')[0] > 1 && zero(gain('sorceress/storm-arc-archmage', '10% increased Attack Damage')) && zero(gain('sorceress/storm-arc-archmage', '10% increased Fire Damage')), 'Arc: spell damage counts, attack and fire damage do not');
  ok(gain('monk/ice', '10% increased Attack Damage')[0] > 1 && zero(gain('monk/ice', '10% increased Spell Damage')) && gain('monk/ice', '10% increased Damage with Quarterstaves')[0] > 1 && zero(gain('monk/ice', '10% increased Damage with Bows')), 'Ice Strike: attack damage and its own weapon class');
  ok(gain('witch/infernalist/minion', 'Minions deal 10% increased Damage')[0] > 1 && zero(gain('witch/infernalist/minion', '10% increased Damage')) && gain('huntress/sw-companion-starter', 'Companions deal 10% increased Damage')[0] > 1 && zero(gain('witch/infernalist/minion', 'Companions deal 10% increased Damage')), 'minions: only lines for minions, companion lines for companions');
  ok(gain('druid/radiance-ignite', '10% increased Ignite Magnitude')[0] > 1 && gain('duelist/maa-perforate-start', '10% increased Magnitude of Bleeding you inflict')[0] > 1 && gain('ranger/poisonburst-bow', 'Poisons you inflict deal Damage 5% faster')[0] > 1 && zero(gain('monk/ice', '10% increased Ignite Magnitude')), 'ignite, bleed and poison lines count for their builds');
  ok(gain('warrior/warbringer-awt-sunder-spirit', '20% increased Totem Damage')[0] > 1 && zero(gain('monk/ice', '20% increased Totem Damage')), 'totem damage counts for totems');
  ok(gain('druid/rampage-bear', '10% increased Damage while Shapeshifted')[0] > 1 && zero(gain('sorceress/storm-arc-archmage', '10% increased Damage while Shapeshifted')), 'shapeshift lines count for shapeshift skills');
  const life = 'witch/lich/ed-lich-low-gear', def = (l) => gain(life, l, { life: 1500, gear: Object.assign(to.gearFacts({}), { es: 800, evasion: 2000, armour: 1500 }) })[1];
  ok(def('10% increased maximum Energy Shield') > 0.5 && def('10% increased maximum Life') > 0.5 && def('20% increased Evasion Rating') > 0.5 && def('20% increased Armour') > 0.5 && def('+1% to all Maximum Elemental Resistances') > 0.5 && def('+20 to maximum Energy Shield') > 0, 'defence lines lower the damage taken', ['10% increased maximum Energy Shield', '10% increased maximum Life', '20% increased Evasion Rating', '20% increased Armour', '+1% to all Maximum Elemental Resistances', '+20 to maximum Energy Shield'].map(def));
  const small = (asc) => { const p = B.byId('warrior/titan-sunder-earthshatter-dual'), r = to.profileRoute({ tree: treeOf(page('Titan', [], [], 1, {}, true), 'passive'), buildProfile: p, skill: p.skill }), t = treeOf(page('Titan', r.steps.slice(0, 30).map((s) => s.id), asc, 31), 'passive'), P = to.inner.prepare({ tree: t, buildProfile: p, skill: p.skill, level: 31, equipped: {} }), i = P.G.nodes.findIndex((n, k) => !P.start[k] && n.k === 'small' && /^12% increased Attack Damage$/.test(n.s[0])); return P.V[i * P.model.size + P.V.subarray(i * P.model.size, i * P.model.size + P.model.R0).findIndex(Boolean)]; };
  const a = small([]), b = small([30115]);
  ok(b > a * 1.15, 'Hulking Form: a small node gives more', [a, b]);
}

// ---- weapons and gear ----
{
  const two = to.gearFacts([WEAPON('One Hand Maces'), WEAPON('One Hand Axes')]);
  ok(two.dual && two.tags.includes('Maces') && two.tags.includes('Axes') && two.tags.filter((t) => t === 'Melee Weapons').length === 1, 'two weapons: the tags of both', two.tags);
  none(['Two Hand Swords', 'One Hand Swords', 'Two Hand Axes', 'One Hand Axes', 'Two Hand Maces', 'One Hand Maces', 'Quarterstaves', 'Talismans', 'Spears', 'Flails', 'Daggers', 'Claws', 'Bows', 'Crossbows', 'Traps', 'Staves', 'Wands', 'Sceptres'].filter((c) => !to.gearFacts([WEAPON(c)]).tags.length), 'each weapon class has tags');
  const p = B.byId('monk/ice'), t = treeOf(page('Invoker', [], [], 1), 'passive'), say = (equipped) => to.optimizePassive({ empty: true, tree: t, buildProfile: p, skill: p.skill, level: 60, free: 1, equipped, seeds: [1], rounds: 300 }).assumptions.map((a) => a.text).join(' ');
  ok(/No weapon is saved\. A plain weapon of the class Quarterstaves counts\./.test(say({})) && !/No weapon is saved/.test(say({ weapon: { raw: WEAPON('Quarterstaves') } })), 'no saved weapon: a plain one of its class counts, and the page says so');
}

// ---- builds with missing data ----
{
  // 1. A build no profile knows, with a skill the gem data know.
  const u = B.profileOf({ name: 'Own build', phases: [{ key: 'x', name: 'x', gems: [['Fireball', []]] }] }), t = treeOf(page('Stormweaver', [], [], 1), 'passive'), x = to.optimizePassive({ tree: t, buildProfile: Object.assign({}, u.profile, { id: null }), skill: 'Fireball', empty: true, level: 20, free: 5, equipped: {}, seeds: [1], rounds: 500 });
  ok(x.ok && x.skill === 'Fireball' && x.moves.length + x.later.length > 0, 'a build with no profile: the skill alone gives a plan', x.text);
  const r = to.profileRoute({ tree: t, buildProfile: { id: null, notables: [], keystoneIds: [] }, skill: 'Fireball', level: 20 });
  ok(!r.ok && /name no passives/.test(r.text) && r.steps.length === 0, 'a build with no profile: no route, with the reason', r.text);
  // 2. A profile without damage of its own.
  const s = B.ids().map(B.byId).find((p) => p.kind === null), st = treeOf(page(s.ascendancy, [], [], 1), 'passive'), y = to.optimizePassive({ tree: st, buildProfile: s, skill: s.skill, empty: true, level: 60, free: 5, equipped: {}, profile: 'defence', seeds: [1], rounds: 500 });
  ok(y.ok && /deals no damage of its own/.test(flat(y.assumptions)) && y.moves.every((m) => m.effect.damage.base === 0) && y.total.defence.base > 0, 'a build with no damage of its own: only defence is scored', [s.id, y.text]);
  // 3. A profile with holes: no gems, no weapon, no attributes, ids that are not in the tree.
  const h = { id: 'test/holes', class: 'Monk', ascendancy: null, name: 'Holes', kind: 'attack', skill: 'Ice Strike', gems: [], weapons: { set1: null, set2: null, use: 'set1' }, notables: [1, 2], keystoneIds: [], ascNodes: [99999] }, ht = treeOf(page('Monk', [], [], 1), 'passive');
  const z = to.optimizePassive({ tree: ht, buildProfile: h, skill: 'Ice Strike', empty: true, level: 10, free: 2, equipped: null, seeds: [1], rounds: 300 }), q = to.profileRoute({ tree: ht, buildProfile: h, skill: 'Ice Strike', level: 10 });
  ok(z.ok && z.moves.length > 0 && q.ok && q.steps.length === 0 && q.missing.length === 2 && !/undefined/.test(q.text), 'a profile with holes: a plan, and the route names what it lacks', [z.text, q.text]);
  ok(!to.profileRoute({ buildProfile: h }).ok && !to.profileRoute({ tree: treeOf(tm.buildTrees({ routes: {} }), 'passive') || { nodes: [] }, buildProfile: B.byId('monk/ice') }).ok, 'no tree or no class: no route, with a text');
}

// ---- the state key, the worker, speed ----
{
  const p = B.byId('monk/ice'), t = treeOf(page('Invoker', [], [], 1), 'passive'), a = { tree: t, level: 5, skill: 'Charged Slash' }, b = { tree: t, level: 5, skill: p.skill };
  ok(to.stateKey(a) !== to.stateKey(Object.assign({ buildProfile: p }, a)) && to.stateKey(b) !== to.stateKey(Object.assign({ buildProfile: p }, b)), 'state key: the profile counts for every skill');
  const t0 = process.hrtime.bigint(); for (let i = 0; i < 10; i++) { to.hasModel(p.skill, p); to.stateKey(Object.assign({ buildProfile: p }, b)); }
  ok(ms(t0) / 10 < 20, 'the two calls of the page stay under 20 ms', ms(t0) / 10);
  ok(slow < 1500 && Math.max(...times) < 2500, 'a route under 1.5 s and a plan under 2.5 s, both on the worker', [slow, Math.max(...times)]);
}
(async () => {
  const p = B.byId('monk/ice'), d = page('Invoker', [], [], 1, {}, true), args = { tree: treeOf(d, 'passive'), ascendancy: treeOf(d, 'ascendancy'), buildProfile: p, skill: p.skill, level: 1 };
  const r = await to.runInWorker({ kind: 'route', args }), here = to.profileRoute(args);
  ok(flat(r.steps) === flat(here.steps) && r.steps.length > 0, 'worker: the same route');
  console.log('\n' + plans + ' plans, median set ' + (off[off.length >> 1][0] * 100).toFixed(1) + '% off, slowest route ' + Math.round(slow) + ' ms, slowest plan ' + Math.max(...times) + ' ms');
  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
