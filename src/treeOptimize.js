'use strict';
// Suggests changes to the passive tree and an order for the atlas points.
//   optimizePassive(o)   the best connected set of passive nodes for a profile (Damage or Defence), as a list of moves
//   effectOf(o, c)       what one change does: { refund: [ids], take: [ids] }
//   orderAtlas(o)        a connected order for each atlas tree, from the user's ranking of content
//   routesOf(p)          the results in the form of data/tree-routes.json, for treeMaps.buildTrees
//   orderPage(d, o)      writes the atlas order into the page data. keepRoute, withRoute: a plan as the route of the passive tree
//   runInWorker(job)     the same calls on a worker thread
//   hasModel(skill, p)   false for a skill without damage data: optimizePassive makes no plan for it. p: the profile of the build
//   profileRoute(o)      a route from the class start, or from the taken nodes, to the passives of the build data
// Rules, assumptions and the content list: data/tree-weights.json. Every figure is a model estimate. The result
// lists the assumptions it was made with. Plain data in and out. No game, page or network access.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isMainThread, parentPort, workerData, Worker } = require('worker_threads');
const routeCheck = require('./routeCheck');
const attrCheck = require('./attrCheck');

const DATA = path.join(__dirname, '..', 'data');
const str = (v) => String(v);
const ATTR = { s: 'str', d: 'dex', i: 'int' };
const ATTR_NAME = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' };
const ATTR_KEYS = ['str', 'dex', 'int'];
const r1 = (n) => Math.round(n * 10) / 10;
const MAX_WAY = 7; // longest way to a new node that is looked at

let files = null;
function load() {
  if (!files) {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
    files = { W: read('tree-weights.json'), gates: read('atlas-gates.json') };
    for (const k of ['read', 'only', 'shares']) files[k] = files.W.general[k].map((r) => Object.assign({}, r, { rx: new RegExp(r.re, 'i') }));
    files.rules = files.W.rules.map((r) => Object.assign({}, r, { rx: new RegExp(r.re) }));
    files.conditions = files.W.conditions.map((c) => Object.assign({}, c, { rx: new RegExp(c.re, 'i') }));
    files.contents = files.W.atlas.contents.map((c) => Object.assign({}, c, { rx: new RegExp(c.re, 'i') }));
  }
  return files;
}

// ---------- stat lines ----------
// The conditions of one stat line and what it adds: [{ k, v, part, type, share, gear, tag }], or null when no rule reads it.
const lineCache = new Map();
function scoreLine(line) {
  const text = str(line).replace(/\s+/g, ' ').trim();
  if (lineCache.has(text)) return lineCache.get(text);
  const { W, rules, conditions } = load();
  const used = { share: '', gear: '', tag: '' };
  let core = text, m;
  for (const c of conditions) if (c.rx.test(core)) { core = core.replace(c.rx, ''); if (c.share) used.share = c.share; else used.gear = c.gear; break; }
  if ((m = core.match(/ with ([A-Z][A-Za-z ]+)$/)) && W.allTags.includes(m[1])) { used.tag = m[1]; core = core.slice(0, m.index); }
  let out = null;
  for (const r of rules) {
    m = core.match(r.rx);
    if (!m || (r.share && used.share)) continue;
    const v = (r.value !== undefined ? r.value : Number(m[1])) * (r.sign || 1) * (r.scale || 1);
    out = r.to.map((k) => ({ k, v, part: r.part || '', type: r.type ? m[r.type].toLowerCase() : '', share: r.share || used.share, gear: used.gear, tag: r.tag || used.tag }));
    break;
  }
  lineCache.set(text, out);
  return out;
}
const linesOf = (n) => (n.s || []).flatMap((s) => str(s).split('\n')).map((s) => s.trim()).filter(Boolean);
// A new node with one of these lines is not suggested: the line can cost something the model does not count.
const DRAWBACK = /\b(cannot|never|deal no|\d+% less (?!Knockback)|unlucky|convert(?:s|ed)?|lose)\b|also applied to You|increased Mana Cost|^\d+% reduced (?!Slowing|Movement Speed Penalty|effect of|Magnitude of|Charm|Armour Break taken|additional Life Loss)/i;

// The notables of the passive tree by name, for "Allocates <name>" on an item: name -> { id, n, k, s }. cls: the class. Some notables have
// another name and other lines for it.
let notables = null;
function notableOf(name, cls) {
  if (!notables) {
    notables = new Map();
    const text = fs.readFileSync(path.join(DATA, 'tree.js'), 'utf8'), T = JSON.parse(text.slice(text.indexOf('{', text.indexOf('POE2_TREE')), text.lastIndexOf('}') + 1));
    const put = (key, id, name, s) => { if (!notables.has(key)) notables.set(key, { id, n: name, k: 'notable', s: s || [] }); };
    for (const [id, n] of Object.entries(T.nodes)) if (n[2] === 1) { put(n[3], id, n[3], n[4]); for (const [c, x] of Object.entries(n[7] || {})) { put(c + '|' + n[3], id, x[0], x[1]); put(c + '|' + x[0], id, x[0], x[1]); } }
  }
  return notables.get(cls + '|' + name) || notables.get(name) || null;
}

// ---------- gear ----------
// What the saved items give. equipped: { slot: item or [items] } with the copied text in raw, or a list of texts.
function gearFacts(equipped) {
  const list = (Array.isArray(equipped) ? equipped : Object.values(equipped || {}).flat()).filter(Boolean).map((x) => (typeof x === 'string' ? x : x.raw)).filter((x) => typeof x === 'string');
  const g = { items: list.length, jewels: list.filter((x) => /^Item Class: Jewels/m.test(x)).length, tags: [], shield: false, dual: false, block: 0, perBlock: 0, crit: 0, armour: 0, evasion: 0, es: 0, shieldArmour: 0, shieldEvasion: 0, shieldEs: 0, life: 0, damage: { physical: 0, lightning: 0, fire: 0, cold: 0, chaos: 0 }, inc: { inc: [], spd: 0, cb: 0, cbInc: 0, cc: 0, extra: 0, armEle: 0, defl: 0, life: 0, blk: 0, maxBlk: 0 }, allocates: [] };
  const { W } = load();
  let weapons = 0;
  for (const raw of list) {
    const text = raw.replace(/\r/g, '').replace(/(\d)\(-?[\d.]+-[\d.]+\)/g, '$1'), cls = (text.match(/^Item Class: (.+)$/m) || [])[1] || '';
    const prop = (name) => { const m = text.match(new RegExp('^' + name + ': \\+?([\\d.]+)', 'm')); return m ? Number(m[1]) : 0; };
    const weapon = /^Attacks per Second:/m.test(text), shield = /^Block chance:/m.test(text), own = { armour: prop('Armour'), evasion: prop('Evasion Rating'), es: prop('Energy Shield') };
    if (weapon) {
      weapons++;
      g.tags = [...new Set(g.tags.concat(W.tags[cls] || []))]; // two weapons: the lines of both classes count
      if (weapons === 1) {
        g.held = cls;
        g.crit = prop('Critical Hit Chance');
        for (const t of Object.keys(g.damage)) for (const m of text.matchAll(new RegExp('^' + t + ' Damage: (\\d+)-(\\d+)', 'gmi'))) g.damage[t] += (Number(m[1]) + Number(m[2])) / 2;
      }
      continue;
    }
    if (shield) { g.shield = true; g.block = prop('Block chance'); g.shieldArmour += own.armour; g.shieldEvasion += own.evasion; g.shieldEs += own.es; }
    else { g.armour += own.armour; g.evasion += own.evasion; g.es += own.es; }
    const defence = own.armour || own.evasion || own.es;
    for (const line of text.split('\n').map((x) => x.replace(/ \((?:rune|implicit|enchant|crafted|fractured|desecrated)\)$/, '').trim())) {
      let m;
      if ((m = line.match(/^Adds (\d+) to (\d+) (\w+) damage to Attacks$/i))) { const t = m[3].toLowerCase(); if (t in g.damage) g.damage[t] += (Number(m[1]) + Number(m[2])) / 2; continue; }
      if ((m = line.match(/^Gain (\d+)% of damage as \w+ damage per 1% Chance to Block$/i))) { g.perBlock += Number(m[1]); continue; }
      if ((m = line.match(/^\+(\d+) to maximum Life$/))) { g.life += Number(m[1]); continue; }
      if (!defence && (m = line.match(/^\+(\d+) to Armour$/))) { g.armour += Number(m[1]); continue; }
      if (!defence && (m = line.match(/^\+(\d+) to Evasion Rating$/))) { g.evasion += Number(m[1]); continue; }
      if ((m = line.match(/^Allocates (.+)$/))) { g.allocates.push(m[1]); continue; }
      for (const e of scoreLine(line) || []) {
        if (shield && e.k === 'blk') continue; // part of the block chance of the shield
        if (e.k === 'inc') g.inc.inc.push(e);
        else if (e.k in g.inc) g.inc[e.k] += e.v;
      }
    }
  }
  g.dual = weapons > 1;
  return g;
}

// ---------- model ----------
// The sums that are the same in every damage case. The damage terms of the build stand before them, once for each case.
const REST = ['blk', 'maxBlk', 'arm', 'eva', 'es', 'shieldDef', 'armEle', 'defl', 'life', 'lifeFlat', 'str', 'dex', 'int', 'evaToArm', 'tie'];
const AT = Object.fromEntries(REST.map((k, i) => [k, i]));

// Is there a damage model for this skill. p: buildProfile of optimizePassive.
const hasModel = (skill, p) => !!skillFor(skill, p);
function makeModel(o) {
  const { W } = load(), who = skillFor(o.skill, o.buildProfile), skillName = who ? who.name : o.skill || '';
  if (!who) return { ok: false, text: !skillName ? 'The main skill is not known. Pick it in Settings.' : 'No damage data for ' + skillName + ', so no passives are suggested.' };
  const profile = W.profiles[o.profile || 'damage'];
  if (!profile) return { ok: false, text: 'Unknown profile: ' + o.profile };
  const gear = o.gear || gearFacts(o.equipped);
  const assume = W.assume, userSet = Object.assign({}, o.assume), base = {};
  for (const a of assume) base[a.id] = a.value;
  const enemy = W.enemy[o.enemy] ? o.enemy : 'mixed';
  Object.assign(base, W.enemy[enemy].set);
  for (const a of assume) if (Number.isFinite(userSet[a.id])) base[a.id] = Math.min(a.max, Math.max(a.min, userSet[a.id])); else delete userSet[a.id];
  // Cases change one assumption each. A value the user set is not changed.
  const cases = { damage: [{ id: 'base', name: 'the stated assumptions', v: base }], defence: [{ id: 'base', name: 'the stated assumptions', v: base }] };
  for (const c of W.cases) {
    if (c.enemy && enemy !== 'mixed') continue;
    const set = Object.assign({}, c.enemy ? W.enemy[c.enemy].set : c.set);
    for (const k of Object.keys(set)) if (k in userSet) delete set[k];
    if (Object.keys(set).length) cases[c.for].push({ id: c.id, name: c.name, v: Object.assign({}, base, set) });
  }
  // Chance to block with the sums of a set. at: where the sums that are the same in every case start.
  const blockAt = (T, at) => Math.min(50 + T[at + AT.maxBlk] + (gear.inc.maxBlk || 0), gear.block * (1 + (T[at + AT.blk] + (gear.inc.blk || 0)) / 100));
  const parts = generalParts(o, who, { gear, cases, base, block: blockAt });
  return scoring(Object.assign({ W, skillName, profile, profileId: o.profile || 'damage', gear, enemy, assume, base, userSet, cases, block: (T) => blockAt(T, parts.R0) }, parts));
}
// The score of a set of nodes. x: { nD, size, R0, damage(T, i), taken(T, i), cases, profile, ... }, the parts of a model.
function scoring(x) {
  const { nD, size, R0, damage, taken, cases, profile } = x;
  // The logarithms of a set: damage in each damage case, then one through the damage taken in each defence case.
  const nT = cases.defence.length, TIE = R0 + AT.tie;
  const logs = (T) => { const l = new Float64Array(nD + nT + 1); for (let i = 0; i < nD; i++) l[i] = Math.log(damage(T, i)); for (let i = 0; i < nT; i++) l[nD + i] = -Math.log(taken(T, i)); l[nD + nT] = T[TIE]; return l; };
  // The gain that holds in every case: the lowest gain of the cases, plus 5% of their mean. The tie part is far below
  // any real difference: it makes equal nodes come out the same way on each run.
  const MEAN = 0.05;
  const gain = (A, B) => {
    let lo = Infinity, sum = 0, v = 0;
    for (let i = 0; i < nD; i++) { const d = B[i] - A[i]; sum += d; if (d < lo) lo = d; }
    v += profile.damage * (lo + MEAN * sum / nD); lo = Infinity; sum = 0;
    for (let i = nD; i < nD + nT; i++) { const d = B[i] - A[i]; sum += d; if (d < lo) lo = d; }
    return v + profile.defence * (lo + MEAN * sum / nT) + B[nD + nT] - A[nD + nT];
  };
  // The gain of single nodes near T, from the slope of each case. V: sums of the nodes. Returns lists of node gains:
  // the gain in every case, the mean of the cases, then each case alone. A node with no gain in one case can still
  // raise the lowest case of a set, so the search uses all lists.
  const weigh = (T, V, count) => {
    const T2 = Float64Array.from(T), L0 = logs(T), slope = [];
    for (let k = 0; k < size; k++) { T2[k] = T[k] + 0.01; const l = logs(T2); for (let i = 0; i < l.length; i++) l[i] = (l[i] - L0[i]) * 100; slope.push(l); T2[k] = T[k]; }
    const zero = new Float64Array(L0.length), l = new Float64Array(L0.length), out = Array.from({ length: 2 + nD + nT }, () => new Float64Array(count));
    for (let n = 0; n < count; n++) {
      l.fill(0);
      for (let k = 0, a = n * size; k < size; k++) { const v = V[a + k]; if (v) for (let i = 0; i < l.length; i++) l[i] += v * slope[k][i]; }
      let mD = 0, mT = 0;
      for (let i = 0; i < nD; i++) mD += l[i] / nD;
      for (let i = nD; i < nD + nT; i++) mT += l[i] / nT;
      const tie = l[nD + nT];
      out[0][n] = gain(zero, l);
      out[1][n] = profile.damage * mD + profile.defence * mT + tie;
      for (let i = 0; i < nD; i++) out[2 + i][n] = profile.damage * l[i] + profile.defence * mT + tie;
      for (let i = nD; i < nD + nT; i++) out[2 + i][n] = profile.damage * mD + profile.defence * l[i] + tie;
    }
    return out;
  };
  const span = (cs, f) => {
    const rows = cs.map((c, i) => ({ v: f(i), name: c.name })), low = rows.reduce((a, b) => (b.v < a.v ? b : a)), high = rows.reduce((a, b) => (b.v > a.v ? b : a));
    return { base: r1(rows[0].v), min: r1(low.v), max: r1(high.v), low: low.name, high: high.name };
  };
  // Percent change from sums A to sums B. damage: more damage. defence: less damage taken per point of life.
  const compare = (A, B) => ({ damage: span(cases.damage, (i) => (damage(B, i) / damage(A, i) - 1) * 100), defence: span(cases.defence, (i) => (1 - taken(B, i) / taken(A, i)) * 100) });
  return Object.assign({ ok: true, logs, gain, weigh, compare }, x);
}

// ---------- the damage of a build ----------
// Every skill is scored with src/damageModel.js: each stat line of a node is added to the build
// and the change of the damage figure is measured. All kinds of builds use the formulas of the gear pages this way. A line counts in the term
// of its stat key (general.fields). Lines of one term add up, the terms multiply. A line that changes nothing counts as not scored.
let libs = null;
const lib = () => libs || (libs = { G: require('./gemData'), M: require('./damageModel'), L: require('./ledger'), S: require('./swapScore'), I: require('./itemText') });
// The enemy and the corrections of the formulas are the same as for the gear pages: the sets of "figure" in data/score-rules.json, as in swapScore.planOf().
const ruleOf = (who) => { const { G, M } = lib(); return M.rules().figure[who.kind === 'attack' && G.GEMS.ownAttacks.includes(who.name) ? 'own' : 'all']; };
const listOf = (v) => (Array.isArray(v) ? v : v ? [v] : []);
// What is scored: { name, entry, kind }, null when neither the build data nor the gem data know the skill. p: the profile of the build
// (buildProfile.profileOf), none for a build without one. kind null: the build deals no damage of its own.
function skillFor(skill, p) {
  p = p || {};
  const { G } = lib(), name = G.nameOf(p.damageSkill || p.skill || skill || '', 'skill'), entry = name ? G.skillOf(name) : null;
  if (p.id) return { name: name || p.skillText || p.skill || skill || p.name, entry, kind: p.kind || null };
  const m = entry && entry.main, own = m && !m.noDamage && (m.damage || m.base || m.dot || m.dotPerSecond || m.ownWeapon || m.ownOffHand);
  const kind = !entry ? null : /^(?:minion|companion|totem)$/.test(entry.kind) ? entry.kind.replace('companion', 'minion') : !own ? null : entry.kind === 'attack' || entry.kind === 'spell' ? entry.kind : m.kind === 'attack' ? 'attack' : 'spell';
  return kind ? { name, entry, kind } : null;
}
// The stat key of a line -> its term, from the pools of data/score-rules.json.
let fieldOf = null;
function termOf(key) {
  if (!fieldOf) {
    fieldOf = new Map();
    const { fields } = load().W.general, R = lib().M.rules();
    const put = (row) => { for (const [f, v] of Object.entries(row || {})) if (fields[f]) for (const k of Array.isArray(v) ? v : Object.values(v).flat()) if (typeof k === 'string' && !fieldOf.has(k.replace('@', ''))) fieldOf.set(k.replace('@', ''), fields[f]); };
    for (const [form, row] of Object.entries(R.pools)) { if (form === 'survival') continue; put(form === 'accuracy' ? { accuracy: Object.values(row).flat() } : form === 'aftershock' || form === 'exposure' || form === 'curse' ? { [form]: Object.values(row).flat() } : row); for (const w of Object.values(row.weapon || {})) put(w); }
    const types = Object.keys(R.pools.attack.type);
    for (const from of ['all', 'ele'].concat(types)) for (const t of types) for (const k of ['extra_', 'convert_']) fieldOf.set(k + from + '_' + t, fields.gain); // extra and converted damage with both types
    for (const row of Object.values(R.tags)) for (const form of Object.values(row)) if (form && typeof form === 'object') put(form);
  }
  return fieldOf.get(key) || '';
}
// The stats of a line: [{ key, value, cond, parts }]. general.read goes first: lines the item reader does not know or reads without their kind.
function statsOf(text) {
  for (const r of load().read) { const m = text.match(r.rx); if (m) { const cond = (r.cond || '').replace(/\$(\d)/g, (_, i) => (m[i] || '').toLowerCase()).trim(); return r.keys.map((key) => ({ key, value: r.value || Number(m[r.n || 1]), cond })); } }
  return lib().L.linesOf(text);
}
// An ascendancy node can make the small nodes stronger (rules.small of treeMaps.buildTrees, in percent).
const effectOn = (tree, n) => (n.k === 'small' && ((tree || {}).rules || {}).small ? 1 + tree.rules.small / 100 : 1);
const PLAIN = { phys: [100, 150], fire: [0, 0], cold: [0, 0], lightning: [0, 0], chaos: [0, 0] };
// The build as input of damageModel.damageOf. It is the input of the gear pages (swapScore.inputFor): the same gem with its supports, level, weapon set, trigger, Warcry
// and companion. o.stage: { gems, hosted, mainSet, squire } of the stage of the guide, else the gems of the profile. Returns { ratio(sums): the figure with more stat lines
// against the figure now, plain: what stands in for missing data, missed: texts of what the figure leaves out, gear: the stats of the worn gear } or { none: reason }.
function measureOf(o, who, nodes) {
  const { G, M, L, S, I: T } = lib(), p = o.buildProfile || {}, stage = o.stage || { hosted: o.hosted }, gems = (stage.gems || []).length ? stage.gems : p.gems || [], entry = who.entry;
  const item = (x) => (typeof x === 'string' ? T.readItem(x) : x && !x.itemClass && x.raw ? T.readItem(x.raw) : x);
  const equipped = Array.isArray(o.equipped) ? {} : Object.fromEntries(Object.entries(o.equipped || {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(item).filter(Boolean) : item(v)]));
  const set = (p.weapons || {})[(p.weapons || {}).use || 'set1'] || {}, tree = { stats: {}, cond: [], keystones: nodes.filter((n) => n.t && n.k === 'keystone').map((n) => n.n) };
  // The lines of the taken nodes are part of the present figure. They are there before the first figure: damageModel.js reads the sums of the tree once.
  for (const n of nodes) if (n.t) for (const line of linesOf(n)) for (const x of statsOf(line)) {
    const f = effectOn(o.tree, n);
    if (x.cond) tree.cond.push(f === 1 ? x : Object.assign({}, x, { value: x.value * f })); else for (const [k, v] of Object.entries(Object.assign({ [x.key]: x.value }, x.parts))) tree.stats[k] = (tree.stats[k] || 0) + v * f;
  }
  // A build without a profile counts with its main skill.
  const C = { gems, main: who.name, level: o.level || 90, gemLevels: o.gemLevels || {}, equipped, tree, style: '', phase: stage, profile: p.id ? p : Object.assign({}, p, { kind: who.kind, skill: p.skill || who.name, gems }) };
  const plan = S.planOf(C), rule = plan.args ? plan.rule : ruleOf(who), F = { gear: L.gearSums(equipped), attrs: (o.attrs || {}).have || (o.attrs || {}).about || null };
  const I = plan.args ? S.inputFor(C, F, equipped) : M.inputOf(C, F, equipped, { kind: who.kind, name: who.name, gem: who.name, entry: entry || undefined, tags: rule.tags ? (entry && entry.tags) || [] : null, enemy: rule.enemy, set: 1 });
  const weapon = (listOf(set.main)[0] || ((entry || {}).weapons || [])[0] || (I.weapons[0] || {}).class || I.held || '');
  let plain = '', r = M.damageOf(I, rule.options);
  const wrong = r.wrongWeapon && I.weapons.length > 0;
  if (r.lo === null && (!I.weapons.length || wrong)) { I.weapons = [{ class: weapon, aps: 1.4, crit: 5, reload: weapon === 'Crossbows' ? 1 : 0, damage: PLAIN }]; r = M.damageOf(I, rule.options); if (r.lo !== null) plain = (wrong ? who.name + ' does not work with the saved weapon.' : 'No weapon is saved.') + ' A plain weapon' + (weapon ? ' of the class ' + weapon : '') + ' counts.'; }
  // No figure for the skill: the lines are weighed with a plain hit of the same kind.
  if (r.lo === null || !(r.hi > 0)) {
    const why = r.reason || 'No damage figure for ' + who.name, spell = who.kind === 'spell' || who.kind === 'dot' || (entry && entry.kind === 'spell');
    if (who.kind === 'minion') I.minion = { hit: [100, 150], attackTime: 1, critChance: 5 };
    else { I.entry = { kind: spell ? 'spell' : 'attack', castTime: 1, parts: [Object.assign({ label: '' }, spell ? { base: { physical: [100, 150] }, crit: 5 } : { damage: 100 })], main: 0 }; I.part = 0; if (I.kind !== 'totem') I.kind = spell ? 'spell' : 'attack'; }
    r = M.damageOf(I, rule.options); plain = why + '. A plain hit counts, so the figures are rough.';
  }
  const of = { I, tree, gear: F.gear.stats };
  if (r.lo === null || !(r.hi > 0)) return Object.assign(of, { none: r.reason || 'No damage figure for ' + who.name });
  // The passives are the ones of the character: with a companion that has gear of its own they are in "master".
  const add = (s) => (I.master ? { master: I.master.concat(s) } : { sums: I.sums.concat(s) }), figure = (s) => { const f = M.damageOf(s ? Object.assign({}, I, add(s)) : I, rule.options); return [f.lo, f.hi]; }, now = figure();
  // Lines like "1% increased Damage per 1% Chance to Block": what 10 points of block more change, for each point. The block of the character changes nothing for a companion.
  const more = I.master ? r : M.damageOf(Object.assign({}, I, { block: (I.block || 0) + 10 }), rule.options), perBlock = [more.lo, more.hi].map((v, i) => (now[i] > 0 ? (v / now[i] - 1) / 10 : 0));
  return Object.assign(of, { plain, perBlock: Math.min(...perBlock), missed: M.damageOf(I, rule.options).notCounted, ratio: (s) => { const f = figure(s); return [now[0] > 0 ? f[0] / now[0] : f[1] / now[1], f[1] / now[1]]; } });
}
// The sums of one stat with the value v. The finer keys keep their share of it.
const sumsOf = (x, v) => {
  const parts = x.parts && (v === x.value ? x.parts : Object.fromEntries(Object.entries(x.parts).map(([k, p]) => [k, p * v / x.value])));
  return x.cond ? { stats: {}, cond: [{ key: x.key, value: v, cond: x.cond, parts }] } : { stats: Object.assign({ [x.key]: v }, parts), cond: [] };
};
const MORE = ['mana', 'manaPct', 'manaFirst', 'esFlat', 'arFlat', 'evFlat', 'physRed', 'esLife', 'armEva', 'prevent', 'ward', 'wardPct', 'maxRes', 'deflInc'];
const AX = Object.fromEntries(MORE.map((k, i) => [k, REST.length + i]));
// The parts of makeModel. c: { gear, cases, base, block (for the sums of a set) }.
function generalParts(o, who, c) {
  const { M } = lib(), { W } = load(), W1 = W.general, nodes = o.nodes || (o.tree || {}).nodes || [], { cases, gear } = c, nD = cases.damage.length;
  const X = who.kind ? measureOf(o, who, nodes) : { none: who.name + ' deals no damage of its own in the build data', tree: { keystones: nodes.filter((n) => n.t && n.k === 'keystone').map((n) => n.n) }, I: null };
  const I = X.I, measured = new Map(), bend = {}, lineTo = new Map(), terms = [];
  // The facts of the character for a defence line. The input of a companion has the facts of the companion.
  const ctx = I && I.master ? { weaponClass: gear.held || '', kinds: [], tags: null, shield: gear.shield, dual: gear.dual, block: gear.block } : I ? { weaponClass: (I.weapons[0] || {}).class || I.held || '', kinds: [who.kind, ((who.entry || {}).kind) || who.kind], tags: I.tags ? I.tags.map((t) => t.toLowerCase()) : null, form: I.form, dual: I.dual, shield: I.shield, block: I.block || 0 } : { kinds: [], tags: null, shield: gear.shield, dual: gear.dual };
  const attack = who.kind && !((who.entry || {}).kind === 'spell' || who.kind === 'minion' || who.kind === 'dot');
  // The change of the damage from one stat, as a share: { g: term, lo, hi } without and with its condition. null: none.
  const effect = (x) => {
    const g = X.ratio && termOf(x.key), id = g && [x.key, x.value, x.cond || '', Object.keys(x.parts || {})].join('|');
    if (!g) return null;
    if (!measured.has(id)) {
      const r = X.ratio(sumsOf(x, x.value)).map((v) => v - 1), on = r.some((v) => Math.abs(v) > 1e-9);
      if (on && !terms.includes(g)) terms.push(g);
      // A term that runs into a limit (cooldown, chance of 100%) gains less from each further line: measured once with a large value.
      if (on && !bend[g] && r[1] > 0) { const n = 300 / Math.abs(x.value), big = X.ratio(sumsOf(x, x.value * n))[1] - 1, far = r[1] * n; bend[g] = { q: big > 0 ? Math.max(0, far / big - 1) / far : 1e3, x }; }
      measured.set(id, on ? { g, lo: r[0], hi: r[1] } : null);
    }
    return measured.get(id);
  };
  // How often a condition holds: a number, or the id of an assumption.
  const tagged = (gem) => ((o.buildProfile || {}).gems || []).some(([g]) => { const x = lib().G.skillOf(g) || {}; return (x.tags || []).includes(gem) || x.kind === gem.toLowerCase(); });
  const shareAt = (text) => { const r = load().shares.find((x) => x.rx.test(text)); if (r) return r.gem ? (tagged(r.gem) ? 1 : 0) : r.share; const c1 = load().conditions.find((x) => x.share && x.rx.test(text)); return c1 ? c1.share : 'cond'; };
  // One line: what it adds to the terms, null when nothing reads it or it changes nothing.
  const read = (line) => {
    if (lineTo.has(line)) return lineTo.get(line);
    const text = line.replace(/[{}]/g, ''), out = [], only = load().only.find((r) => r.rx.test(text)), share = shareAt(text);
    const f = !only || (only.attack ? attack : (ctx.tags || []).includes(only.tag));
    for (const x of statsOf(text)) {
      const e = f ? effect(x) : null, to = W1.defence[x.key];
      if (e) out.push(Object.assign({}, e, { share }));
      // A defence line with a condition counts when the build always meets it.
      if (to) { const s = !x.cond ? 1 : typeof share === 'number' && !/^for /.test(x.cond) ? share : M.condShare(x.cond, x.value, ctx)[0]; if (s) for (const [k, by] of to) out.push({ at: k in AX ? AX[k] : AT[k], v: x.value * by * s }); }
    }
    lineTo.set(line, out.length ? out : null);
    return lineTo.get(line);
  };
  for (const n of nodes) for (const line of linesOf(n)) read(line);
  for (const name of gear.allocates || []) { const n = notableOf(name, ((o.tree || {}).rules || {}).base); if (n) for (const line of linesOf(n)) read(line); }
  const nT = terms.length, at = Object.fromEntries(terms.map((g, i) => [g, i])), R0 = nD * nT, size = R0 + REST.length + MORE.length;
  // How often a condition holds. A build with a gem that summons a minion has an ally in its Presence.
  const minions = who.kind === 'minion' || tagged('Minion');
  const shareOf = (e, v) => (typeof e.share === 'number' ? e.share : e.share === 'ally' && minions ? 1 : v[e.share] === undefined ? v.cond : v[e.share]);
  const vec = (n, attr) => {
    const v = new Float64Array(size), open = [];
    if (n.k === 'attribute') { if (attr) v[R0 + AT[attr]] += 5; return { v, open }; }
    for (const line of linesOf(n)) {
      const list = read(line);
      if (!list || list.some((e) => e.g && at[e.g] === undefined)) { open.push(line); continue; }
      for (const e of list) if (e.g) cases.damage.forEach((c1, i) => { v[i * nT + at[e.g]] += e.lo + (e.hi - e.lo) * (e.lo ? c1.v.cond : shareOf(e, c1.v)); }); else v[R0 + e.at] += e.v;
    }
    return { v, open };
  };
  // Critical hits: the figure without them and with a chance of 100% gives the chance and the bonus of now.
  let crit = null;
  if (bend.cc) {
    const u = 1 / X.ratio(sumsOf(bend.cc.x, -1e6))[1] - 1, b = X.ratio(sumsOf(bend.cc.x, 1e6))[1] * (1 + u) - 1;
    if (u > 1e-6 && b > 0) crit = { u, b, c: Math.min(1, u / b) };
  }
  const unit = X.ratio ? Math.max(...['dmg_pct', 'minion_dmg'].map((k) => (X.ratio(sumsOf({ key: k }, 100))[1] - 1) / 100)) : 0;
  let T0 = new Float64Array(size), str0 = 0, int0 = 0;
  const damage = (T, i) => {
    let d = X.perBlock ? Math.max(0.01, 1 + X.perBlock * (c.block(T, R0) - c.block(T0, R0))) : 1;
    const a = i * nT, x = (g) => (at[g] === undefined ? 0 : T[a + at[g]] - T0[a + at[g]]), off = cases.damage[i].v.incOther * unit;
    for (const g of terms) {
      if (crit && (g === 'cc' || g === 'cb' || g === 'cbInc')) continue;
      const v = x(g);
      d *= Math.max(0.01, g === 'inc' ? (1 + v + off) / (1 + off) : 1 + (v > 0 ? v / (1 + ((bend[g] || {}).q || 0) * v) : v));
    }
    if (crit) { const k = 1 + crit.u, c1 = Math.min(1, Math.max(0, crit.c + x('cc') * k / crit.b)), b = (crit.b + x('cb') * k / crit.c) * (1 + x('cbInc') * k / crit.c / crit.b); d *= (1 + c1 * Math.max(0, b)) / k; }
    return d;
  };
  // The defence layers of damageModel: Life, Energy Shield, Mana that is lost before Life, Ward, armour, evasion, deflection, block.
  const stones = Object.assign({}, ...X.tree.keystones.map((k) => M.rules().keystones[k]).filter(Boolean)), sheet = (o.attrs || {}).have || (o.attrs || {}).about || {}, more = X.gear || {};
  const life0 = o.life || 12 * (o.level || 90) + gear.life + (o.lifePerStr || 2) * (sheet.str || 0), known = !!(o.life || (o.attrs || {}).have || (o.attrs || {}).about);
  const taken = (T, i) => {
    const v = cases.defence[i].v, t = (k) => T[R0 + (k in AX ? AX[k] : AT[k])], all = 1 + t('arm') / 100, alle = 1 + t('eva') / 100, s = t('shieldDef') / 100, moved = stones.evasionToArmour || t('evaToArm') > 0;
    const ev = 7 + gear.evasion + t('evFlat'), eva = moved ? 0 : ev * alle + gear.shieldEvasion * (alle + s);
    const arm = (gear.armour + t('arFlat') + (moved ? ev : 0)) * all + (gear.shieldArmour + (moved ? gear.shieldEvasion : 0)) * (all + s) + eva * t('armEva') / 100;
    const life = stones.life === 1 ? 1 : (life0 + t('lifeFlat') + (o.lifePerStr || 2) * (t('str') - str0)) * (1 + (t('life') + gear.inc.life) / 100);
    let es = (gear.es + t('esFlat')) * (1 + t('es') / 100) + gear.shieldEs * (1 + (t('es') + t('shieldDef')) / 100) + life * t('esLife') / 100, mana = 0;
    if (stones.esToMana || stones.manaFirst || t('manaFirst')) {
      mana = stones.noMana ? 0 : M.manaOf({ level: o.level || 90, int: (sheet.int || 0) + t('int') - int0, flat: (more.mana || 0) + t('mana'), inc: (more.mana_pct || 0) + t('manaPct') });
      if (stones.esToMana) { mana += es; es = 0; }
    }
    const pool = M.poolOf({ life, es, mana, manaFirst: (stones.manaFirst || 0) + t('manaFirst') + (more.mana_first || 0), ward: ((more.ward_flat || 0) + t('ward')) * (1 + ((more.ward_pct || 0) + t('wardPct')) / 100) });
    const lands = 1 - M.evadeChance(eva, v.accuracy, stones.evadeLuck), defl = M.deflectChance(eva * (t('defl') + gear.inc.defl) / 100 * (1 + t('deflInc') / 100), v.accuracy, { lucky: stones.deflectLuck });
    const part = v.phys * Math.max(0.1, 1 - M.armourShare(arm, v.hit) - t('physRed') / 100) + (1 - v.phys) * Math.max(0.1, 0.25 - t('maxRes') / 100) * (1 - M.armourShare(arm * (t('armEle') + gear.inc.armEle) / 100, v.hit));
    return part * lands * (1 - (M.K.deflectLess + t('prevent')) / 100 * defl) * (1 - v.blockable * c.block(T, R0) / 100) / Math.max(1, pool);
  };
  const attr = (who.entry || {}).attr || [0, 0, 0], need = attr.map((v) => lib().L.gemNeed(v, 20)), said = need.map((n, i) => (n ? n + ' ' + ATTR_NAME[ATTR_KEYS[i]] : '')).filter(Boolean);
  const skill = { require: { str: need[0], dex: need[1], int: need[2], text: said.length ? who.name + ' level 20 needs ' + attrCheck.and(said) + '.' : '' }, weak: attr.some(Boolean) ? ATTR_KEYS[attr.indexOf(Math.max(...attr))] : 'str' };
  const about = [{ id: 'skill', name: 'Skill', text: X.none ? X.none + '. Only the defence of a node counts.' : 'Skill: ' + who.name + '. ' + W1.kinds[who.kind] + (X.plain ? ' ' + X.plain : '') }];
  if (X.missed && X.missed.length) about.push({ id: 'missed', name: 'Not in the damage figure', text: 'Not in the damage figure: ' + X.missed.join(', ') + '.' });
  return { nD, size, R0, vec, damage, taken, life0, skill, about, weapon: ctx.weaponClass, setStart: (T) => { T0 = Float64Array.from(T); str0 = known ? T[R0 + AT.str] : 0; int0 = known ? T[R0 + AT.int] : 0; } };
}

// The assumptions as text, for the page: [{ id, name, value, set, text }]. set: the user gave the value.
function assumptionsOf(model) {
  const { W, base, gear, enemy } = model, out = [];
  out.push({ id: 'enemy', name: 'Enemy', value: enemy, text: 'Enemy: ' + W.enemy[enemy].name + '.' });
  for (const a of model.about || []) out.push(a);
  for (const a of model.assume) {
    const v = base[a.id], shown = a.unit === undefined ? Math.round(v * 100) + '%' : v.toLocaleString('en-US') + a.unit;
    out.push({ id: a.id, name: a.name, value: v, min: a.min, max: a.max, for: a.for, set: a.id in model.userSet, text: a.text.replace('{v}', shown) });
  }
  if (gear.items) out.push({ id: 'gear', name: 'Gear', text: 'Gear: ' + gear.items + ' saved items. Weapon ' + (model.weapon || gear.tags[0] || 'not saved') + ', block ' + gear.block + '%, Armour ' + (gear.armour + gear.shieldArmour).toLocaleString('en-US') + ', Evasion ' + (gear.evasion + gear.shieldEvasion).toLocaleString('en-US') + '. ' + (gear.jewels ? gear.jewels + ' of the items are jewels. Their lines for passives in a radius are not counted.' : 'No jewel is saved.') + ((gear.allocates || []).length ? ' Allocated by an item: ' + gear.allocates.join(', ') + '.' : '') });
  else out.push({ id: 'gear', name: 'Gear', text: 'Gear: no saved items. Block, Armour and Evasion count as 0, so the defence figures are not usable.' });
  return out;
}

// ---------- graph ----------
// Nodes on an index, so a search works on small arrays. near: only nodes up to this many links from the taken ones.
function makeGraph(tree, near) {
  let nodes = tree.nodes.filter((n) => n.k !== 'mastery');
  if (near) {
    const all = routeCheck.adjacency(new Map(nodes.map((n) => [str(n.id), n])), tree.edges), far = new Map(nodes.filter((n) => n.t).map((n) => [str(n.id), 0])), q = [...far.keys()];
    for (let i = 0; i < q.length; i++) if (far.get(q[i]) < near) for (const b of all.get(q[i])) if (!far.has(b)) { far.set(b, far.get(q[i]) + 1); q.push(b); }
    nodes = nodes.filter((n) => far.has(str(n.id)));
  }
  const at = new Map(nodes.map((n, i) => [str(n.id), i]));
  const adj = nodes.map(() => []);
  for (const e of tree.edges) { const a = at.get(str(e.a)), b = at.get(str(e.b)); if (a !== undefined && b !== undefined && a !== b) { adj[a].push(b); adj[b].push(a); } }
  return { nodes, at, adj, starts: nodes.map((n, i) => i).filter((i) => nodes[i].k === 'start' && nodes[i].t) };
}
// Marks what connects to a start inside set. Returns the count. seen: Int32Array, tag: a new number for each call.
function flood(G, set, seen, tag, queue) {
  let n = 0, head = 0, tail = 0;
  for (const s of G.starts) { seen[s] = tag; queue[tail++] = s; }
  while (head < tail) for (const b of G.adj[queue[head++]]) if (set[b] && seen[b] !== tag) { seen[b] = tag; queue[tail++] = b; n++; }
  return n;
}

// Everything a search needs: the graph, the numbers of each node, and what may be moved.
// near: see makeGraph.
function prepare(o, near) {
  const tree = o.tree;
  if (!tree || !Array.isArray(tree.nodes) || !Array.isArray(tree.edges)) return { ok: false, text: 'No passive tree data.' };
  const G = makeGraph(tree, near), N = G.nodes.length;
  if (!G.starts.length) return { ok: false, text: 'The tree has no class start.' };
  const mine = G.nodes.map((n) => !!n.t && n.k !== 'start');
  if (!mine.some(Boolean) && !o.empty) return { ok: false, text: 'No taken passive nodes in the game log.' };
  const halved = G.nodes.some((n, i) => mine[i] && linesOf(n).some((s) => /Life granted by Strength is halved/.test(s)));
  const model = makeModel(Object.assign({ lifePerStr: halved ? 1 : 2, nodes: G.nodes }, o));
  if (!model.ok) return model;
  const { W } = model;

  // Attributes: what the character has, what the gems need, and how much a plan can take away.
  // need: with the gems at the highest level the total allows, when no level is known. firm: without those gems.
  // slack: what a move can take without a check: the total minus the need, minus the spare points of data/tree-weights.json.
  // room: what a move can take when the player checks the totals and the gem levels first: down to the need.
  const A = o.attrs || {}, have = A.have || null, from = have ? (A.from === 'panel' ? 'panel' : 'estimate') : '', typed = new Set(A.set || []);
  const need = {}, firm = {}, why = {}, open_ = {}, slack = {}, room = {}, inUse = [...new Set([model.skillName, ...(o.gems || []), ...(o.guideGems || [])])];
  const waived = attrCheck.waived(inUse, o.guideGems, o.gemLevels, o.hosted), gems = inUse.filter((g) => !waived.some((w) => w.gem === g));
  const protect = new Set(o.protect || []);
  for (const k of ATTR_KEYS) {
    const own = (A.need || {})[k] || 0, arg = { key: k, have: have ? have[k] || 0 : null, gemLevels: o.gemLevels, level: o.level };
    const known = typed.has(k) ? { need: 0 } : attrCheck.gemNeed(Object.assign({ gems: [] }, arg)), all = typed.has(k) ? { need: 0, open: [] } : attrCheck.gemNeed(Object.assign({ gems }, arg));
    const least = typed.has(k) ? own : Math.max(own, model.skill.require[k] || 0);
    firm[k] = Math.max(least, known.need); need[k] = Math.max(least, all.need); open_[k] = all.open;
    why[k] = typed.has(k) ? 'Typed by you.' : all.need && all.need >= least ? all.why : least > own ? model.skill.require.text : own ? ((A.worn || {})[k] ? A.worn[k] + ' needs it.' : 'The guide states it.') : '';
    const over = (n) => Math.max(0, (have[k] || 0) - n);
    slack[k] = protect.has(k) || from !== 'panel' ? 0 : over(need[k] + W.attributes.spare);
    room[k] = protect.has(k) ? 0 : have ? over(firm[k]) : Infinity;
  }
  const guideAttr = Object.fromEntries((o.guideAttr || []).map(([id, a]) => [str(id), a])), userAttr = o.nodeAttr || {};
  const attrOf = (n) => ATTR[userAttr[n.id] || guideAttr[n.id]] || '';
  const attrFrom = (n) => (userAttr[n.id] ? 'user' : guideAttr[n.id] ? 'guide' : '');
  // Which attribute the refund of a node can take. A scan gives the number of nodes for each attribute. The nodes themselves are not
  // named, so a node with the attribute of the guide can have each attribute the scan found.
  const split = A.split || null, takes = (n) => (split && attrFrom(n) === 'guide' ? ATTR_KEYS.filter((k) => split[k] > 0) : [attrOf(n)]);
  // New attribute nodes are set to the attribute with the least room.
  const weak = have ? ATTR_KEYS.reduce((a, b) => ((have[b] || 0) - need[b] < (have[a] || 0) - need[a] ? b : a)) : model.skill.weak || 'int';

  const guide = new Set([...(o.guide || [])].map(str)), pins = new Set([...(o.pins || [])].map(str)), unpin = new Set([...(o.unpin || [])].map(str));
  // A guide notable that the route on the page refunds is free here too: releasePins has taken its pin off.
  const R = (!o.tree.noRoute && o.tree.route) || {}, still = new Set(((o.tree.rules || {}).pinned || []).map(str));
  for (const r of [...(R.refund || []), ...((R.alt || {}).refund || [])]) { const id = str(r.id), n = G.nodes[G.at.get(id)]; if (n && n.k === 'notable' && guide.has(id) && !pins.has(id) && !still.has(id)) unpin.add(id); }
  // The notables and keystones of the build data. They count when the call names no route: a taken one stays, and among moves that gain the
  // one with such a notable goes first (general.wanted of the weights). The figures of a move are without it.
  const B = o.buildProfile || {}, wanted = new Set((o.prefer || []).length ? [] : [...(B.notables || []), ...(B.keystoneIds || [])].map(str));
  const prefer = new Set((o.prefer || []).map(str)), V = new Float64Array(N * model.size), open = [], hold = new Array(N).fill('');
  G.nodes.forEach((n, i) => {
    const x = model.vec(n, n.k === 'attribute' ? (mine[i] ? attrOf(n) : weak) : ''), f = effectOn(o.tree, n);
    if (f !== 1) for (let k = 0; k < x.v.length; k++) x.v[k] *= f;
    x.v[model.R0 + AT.tie] = (prefer.has(str(n.id)) ? 1e-6 : wanted.has(str(n.id)) ? W.general.wanted : 0) - i * 1e-10;
    V.set(x.v, i * model.size); open.push(x.open);
    if (!mine[i] || unpin.has(n.id)) return;
    if (pins.has(n.id)) hold[i] = 'pinned';
    else if ((n.k === 'notable' || n.k === 'keystone') && guide.has(n.id)) hold[i] = 'guide';
    else if ((n.k === 'notable' || n.k === 'keystone') && wanted.has(str(n.id))) hold[i] = 'build data';
    else if (n.k === 'jewel') hold[i] = 'jewel';
    else if (n.k === 'keystone') hold[i] = 'keystone';
    else if (n.k === 'attribute') hold[i] = !attrOf(n) ? 'attribute not known' : takes(n).some((k) => slack[k] < 5) ? 'attribute needed' : '';
    else if (x.open.length) hold[i] = 'not scored';
  });
  // A node that a taken node needs stays with it.
  G.nodes.forEach((n, i) => { if (mine[i]) for (const id of n.nd || []) { const x = G.at.get(str(id)); if (x !== undefined && !hold[x]) hold[x] = 'needed'; } });
  // The route on the page: a step that is taken stays, and so does each node that an open step hangs on. A plan that refunds one of them
  // takes back a paid step or cuts the route.
  const gives = new Set((R.refund || []).map((r) => str(r.id))), steps = (R.steps || []).map((s) => G.at.get(str(s.id))).filter((i) => i !== undefined && !gives.has(G.nodes[i].id));
  const forRoute = []; // the nodes that only the route keeps
  if (steps.length) {
    const all = new Uint8Array(N), seen = new Int32Array(N), queue = new Int32Array(N + G.starts.length + 1), todo = steps.filter((i) => !mine[i]);
    mine.forEach((t, i) => { if (t && !gives.has(G.nodes[i].id)) all[i] = 1; }); for (const i of steps) all[i] = 1;
    const cut = (tag) => { flood(G, all, seen, tag, queue); return todo.filter((i) => seen[i] !== tag).length; }, before = cut(1);
    G.nodes.forEach((n, i) => {
      if (!mine[i] || !all[i] || hold[i] || unpin.has(n.id)) return;
      if (steps.includes(i)) hold[i] = 'route';
      else { all[i] = 0; if (cut(i + 2) > before) { hold[i] = 'route'; if (!mine.some((t, x) => t && all[x] && seen[x] !== i + 2)) forRoute.push(i); } all[i] = 1; }
    });
  }
  // Small nodes that only lead to an unpinned node are released with it.
  const start = new Uint8Array(N); mine.forEach((t, i) => { if (t) start[i] = 1; });
  const freed = [...unpin].map((id) => G.at.get(id)).filter((i) => i !== undefined && start[i]);
  for (let q = [...freed], gone = new Set(freed); q.length;) {
    const i = q.pop();
    for (const b of G.adj[i]) if (start[b] && !gone.has(b) && (G.nodes[b].k === 'small' || G.nodes[b].k === 'attribute') && hold[b] !== 'pinned' && G.adj[b].filter((x) => (start[x] && !gone.has(x)) || G.starts.includes(x)).length <= 1) { gone.add(b); if (hold[b] === 'not scored') hold[b] = ''; q.push(b); }
  }
  // Nodes a plan can add: no keystone, no jewel socket, no node that needs others first, no line with a drawback.
  const can = new Uint8Array(N);
  G.nodes.forEach((n, i) => { if (!start[i] && n.k !== 'start' && n.k !== 'keystone' && n.k !== 'jewel' && !(n.nd || []).length && !open[i].some((s) => DRAWBACK.test(s))) can[i] = 1; });
  for (const id of o.never || []) { const i = G.at.get(str(id)); if (i !== undefined) can[i] = 0; }
  // A notable that a worn item allocates counts as taken. No point is spent on it.
  const extra = new Float64Array(model.size);
  for (const name of new Set(model.gear.allocates || [])) {
    const n = notableOf(name, ((o.tree || {}).rules || {}).base), own = G.nodes.findIndex((x) => x.k === 'notable' && (x.n === name || (n && str(x.id) === n.id)));
    if (own >= 0) can[own] = 0;
    if (n && !(own >= 0 && start[own])) model.vec(n, '').v.forEach((v, k) => { extra[k] += v; });
  }
  const P = { ok: true, G, N, model, wanted, forRoute, V, extra, open, hold, start, can, attrOf, attrFrom, weak, have, from, typed, need, firm, why, unread: open_, slack, room, protect, gems, waived, gemLevels: o.gemLevels || {}, level: o.level || 0, halved };
  model.setStart(sumOf(P, start));
  return P;
}
const sumOf = (P, set) => { const T = Float64Array.from(P.extra); for (let i = 0; i < P.N; i++) if (set[i]) for (let k = 0; k < T.length; k++) T[k] += P.V[i * T.length + k]; return T; };

// ---------- search ----------
// Finds the set with the highest score: start set plus `spare` points, held nodes stay, connected to the class start.
// Each round takes out up to 6 nodes, or most of the added nodes, then fills the points with ways of new nodes. Some rounds
// first go to a notable picked at random. The same seed and the same number of rounds give the same result. limitMs stops a
// slow run; the result then says so.
// elite: the best sets of the run, the best one first.
function search(P, spare, opt) {
  const { G, N, model, V, hold, can } = P, K = model.size, R0 = model.R0;
  const budget = P.start.reduce((a, b) => a + b, 0) + spare;
  let seed = (opt.seed || 1) >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const seen = new Int32Array(N), queue = new Int32Array(N);
  const dist = new Int32Array(N), prev = new Int32Array(N), gain = new Float64Array(N), mark = new Int32Array(N);
  let tag = 0;
  const T0 = sumOf(P, P.start), L0 = model.logs(T0), scoreOf = (T) => model.gain(L0, model.logs(T)), floor = ATTR_KEYS.map((k) => T0[R0 + AT[k]] - P.slack[k]);
  let lists = model.weigh(T0, V, N);
  const add = (T, i, sign) => { for (let k = 0, a = i * K; k < K; k++) T[k] += sign * V[a + k]; };
  const attrsOk = (T) => ATTR_KEYS.every((k, i) => T[R0 + AT[k]] >= floor[i] - 1e-9);
  const U = new Float64Array(K), TOP = 6, near = new Int32Array(TOP), nearV = new Float64Array(TOP);
  // Adds ways with the most value for each point until the points are used. Returns the number of nodes.
  // exact: the best few ways by slope are compared by their real gain from T. far: the first way goes to a random notable.
  const fill = (set, T, count, noise, worth, exact, far) => {
    for (; count < budget; far = false) {
      const room = Math.min(budget - count, far ? MAX_WAY + 3 : MAX_WAY), id = ++tag;
      let head = 0, tail = 0, best = -1, top = 2e-6;
      for (const s of G.starts) { mark[s] = id; dist[s] = 0; gain[s] = 0; queue[tail++] = s; }
      for (let i = 0; i < N; i++) if (set[i]) { mark[i] = id; dist[i] = 0; gain[i] = 0; queue[tail++] = i; }
      while (head < tail) {
        const a = queue[head++], d = dist[a] + 1;
        if (d > room) break;
        for (const b of G.adj[a]) {
          if (set[b] || !(can[b] || P.start[b])) continue;
          const v = gain[a] + worth[b];
          if (mark[b] !== id) { mark[b] = id; dist[b] = d; gain[b] = v; prev[b] = a; queue[tail++] = b; }
          else if (dist[b] === d && v > gain[b]) { gain[b] = v; prev[b] = a; }
        }
      }
      let n = 0;
      if (far) { let c = 0; for (let i = 0; i < tail; i++) if (dist[queue[i]] && big[queue[i]] && rnd() * ++c < 1) best = queue[i]; if (best < 0) continue; }
      else for (let i = 0; i < tail; i++) {
        const b = queue[i]; if (!dist[b]) continue;
        const v = gain[b] / dist[b] * (noise ? 1 + noise * rnd() : 1);
        if (!exact) { if (v > top) { top = v; best = b; } continue; }
        if (v <= 2e-6 || (n === TOP && v <= nearV[n - 1])) continue;
        let j = n < TOP ? n++ : n - 1;
        for (; j > 0 && nearV[j - 1] < v; j--) { near[j] = near[j - 1]; nearV[j] = nearV[j - 1]; }
        near[j] = b; nearV[j] = v;
      }
      if (exact && n) {
        const L = model.logs(T);
        for (let j = 0; j < n; j++) {
          U.set(T); for (let x = near[j]; dist[x]; x = prev[x]) add(U, x, 1);
          const v = model.gain(L, model.logs(U)) / dist[near[j]] * (1 + noise * rnd());
          if (v > top) { top = v; best = near[j]; }
        }
      }
      if (best < 0) break;
      for (let x = best; dist[x]; x = prev[x]) { set[x] = 1; add(T, x, 1); count++; }
    }
    return count;
  };
  const big = G.nodes.map((n, i) => n.k === 'notable' && !!can[i] && model.vec(n, '').v.some((v, k) => v > 0 && k !== R0 + AT.tie));
  const held = []; for (let i = 0; i < N; i++) if (P.start[i] && hold[i]) held.push(i);
  let best = Uint8Array.from(P.start), bestT = Float64Array.from(T0), bestS = 0, bestN = budget - spare;
  const elite = [], keep = (set, v) => { if (elite.length < 4 || v > elite[elite.length - 1].v) { elite.push({ set, v }); elite.sort((x, y) => y.v - x.v); elite.length = Math.min(4, elite.length); } };
  { const s = Uint8Array.from(P.start), T = Float64Array.from(T0), n = fill(s, T, bestN, 0, lists[0], true), v = scoreOf(T); if (v > bestS && attrsOk(T)) { best = s; bestT = T; bestS = v; bestN = n; keep(s, v); } }
  let cur = best, curT = bestT, curS = bestS;
  const t0 = Date.now(), rounds = opt.rounds || 20000, limit = opt.limitMs || 1500, lap = Math.max(1, Math.floor(rounds / 4));
  let it = 0, complete = true;
  for (; it < rounds; it++) {
    if ((it & 63) === 0 && Date.now() - t0 > limit) { complete = false; break; }
    if (it % lap === lap - 1) { cur = best; curT = bestT; curS = bestS; }
    if (it % 1000 === 999) lists = model.weigh(rnd() < 0.5 ? bestT : curT, V, N);
    const move = []; for (let i = 0; i < N; i++) if (cur[i] && !(P.start[i] && hold[i])) move.push(i);
    if (!move.length && bestN >= budget) break;
    const s = Uint8Array.from(cur), T = Float64Array.from(curT), k = 1 + Math.floor(rnd() * 6);
    let x = move.length ? move[Math.floor(rnd() * move.length)] : -1;
    if (rnd() < 0.15) { const part = 0.3 + 0.7 * rnd(); for (const i of move) if (!P.start[i] && rnd() < part) { s[i] = 0; add(T, i, -1); } } // most of the added nodes
    for (let i = 0; i < k && x >= 0; i++) {
      if (s[x]) { s[x] = 0; add(T, x, -1); }
      const by = G.adj[x].filter((y) => s[y] && !(P.start[y] && hold[y]));
      x = by.length && rnd() < 0.75 ? by[Math.floor(rnd() * by.length)] : move[Math.floor(rnd() * move.length)];
    }
    const id = ++tag, n0 = flood(G, s, seen, id, queue);
    if (!held.every((i) => seen[i] === id)) continue;
    const far = rnd() < 0.15;
    for (let i = 0; i < N; i++) if (s[i] && seen[i] !== id) { s[i] = 0; add(T, i, -1); }
    const n = fill(s, T, n0, rnd() < 0.4 ? 0 : rnd() < 0.5 ? 0.6 : 1.5, lists[rnd() < 0.5 ? 0 : 1 + Math.floor(rnd() * (lists.length - 1))], rnd() < 0.6, far);
    if (!attrsOk(T)) continue;
    const v = scoreOf(T), heat = 0.012 * (1 - (it % lap) / lap) + 1e-6;
    if (v >= curS || rnd() < Math.exp((v - curS) / heat)) { cur = s; curT = T; curS = v; }
    if (v > bestS + 1e-11) { best = s; bestT = T; bestS = v; bestN = n; keep(s, v); }
  }
  return { set: best, score: bestS, count: bestN, rounds: it, complete, elite: elite.map((x) => x.set) };
}

// ---------- moves ----------
// Splits the change from the present set to the best set into moves. Each move leaves a connected tree and refunds only
// nodes that hang on nothing else. Order: fewest refunds first, then the highest gain.
function splitMoves(P, target, spare, minGain) {
  const { G, N, model } = P, seen = new Int32Array(N), queue = new Int32Array(N);
  let tag = 0;
  const cur = Uint8Array.from(P.start), moves = [];
  let free = spare;
  const whole = (set) => { let n = 0; for (let i = 0; i < N; i++) n += set[i]; return flood(G, set, seen, ++tag, queue) === n; };
  const T0 = sumOf(P, P.start), slackOk = (T) => ATTR_KEYS.every((k) => T[model.R0 + AT[k]] >= T0[model.R0 + AT[k]] - P.slack[k] - 1e-9);
  const rest = (a, b) => { const l = []; for (let i = 0; i < N; i++) if (a[i] && !b[i]) l.push(i); return l; };
  // Ways of exactly n new nodes from the set, through nodes of the target only.
  const ways = (set, ins, n) => {
    const inn = new Set(ins), out = [];
    const walk = (list) => {
      if (list.length === n) { out.push(list); return; }
      for (const b of G.adj[list[list.length - 1]]) if (inn.has(b) && !list.includes(b)) walk([...list, b]);
    };
    for (const i of ins) if (G.adj[i].some((b) => set[b] || G.starts.includes(b))) walk([i]);
    return out.slice(0, 200);
  };
  // Refunds up to n nodes one at a time, the least valuable first. Each refund leaves the tree connected.
  const sub = (t, i, sign) => { for (let k = 0; k < t.length; k++) t[k] += sign * P.V[i * t.length + k]; };
  const outsOf = (set, outs, n, T, L) => {
    const s = Uint8Array.from(set), t = Float64Array.from(T), steps = [{ list: [], s: Uint8Array.from(s), t: Float64Array.from(t) }];
    while (steps.length <= n) {
      let best = -1, top = -Infinity;
      for (const i of outs) {
        if (!s[i]) continue;
        s[i] = 0;
        if (whole(s)) { sub(t, i, -1); const v = model.gain(L, model.logs(t)); sub(t, i, 1); if (v > top) { top = v; best = i; } }
        s[i] = 1;
      }
      if (best < 0) break;
      s[best] = 0; sub(t, best, -1);
      steps.push({ list: [...steps[steps.length - 1].list, best], s: Uint8Array.from(s), t: Float64Array.from(t) });
    }
    return steps;
  };
  const aim = model.profileId === 'defence' ? 'defence' : 'damage';
  for (let guard = 0; guard < 60; guard++) {
    const ins = rest(target, cur), outs = rest(cur, target), T = sumOf(P, cur), L = model.logs(T);
    if (!ins.length) break;
    const drops = outsOf(cur, outs, Math.max(0, ins.length - free), T, L);
    let pick = null;
    for (let n = 1; n <= ins.length && !pick; n++) {
      const pay = Math.max(0, n - free), drop = drops[pay];
      if (!drop) break;
      for (const way of n > MAX_WAY ? [] : ways(cur, ins, n)) {
        const s = Uint8Array.from(drop.s), t = Float64Array.from(drop.t);
        for (const i of way) { s[i] = 1; sub(t, i, 1); }
        if (!whole(s) || !slackOk(t)) continue;
        const v = model.gain(L, model.logs(t)) * 100 / n;
        if (v >= minGain && (!pick || v > pick.v)) pick = { v, n, way, out: drop.list, s, pay };
      }
      if (n === ins.length && !pick && outs.length === pay) { // what is left has no smaller part that gains
        const t = sumOf(P, target), v = model.gain(L, model.logs(t)) * 100 / n;
        if (v >= minGain && slackOk(t)) pick = { v, n, way: orderIns(G, cur, ins), out: drop.list, s: Uint8Array.from(target), pay };
      }
    }
    if (!pick) break;
    const next = sumOf(P, pick.s), effect = model.compare(T, next);
    if (!(effect[aim].min > 0)) break; // the gain has to hold in every case
    moves.push({ refund: pick.out, take: pick.way, effect, total: model.compare(T0, next), attrs: attrDelta(P, T, next) });
    cur.set(pick.s); free -= pick.n - pick.pay;
  }
  return { moves, set: cur, free, dropped: rest(target, cur), score: model.gain(model.logs(T0), model.logs(sumOf(P, cur))) };
}
function orderIns(G, cur, ins) {
  const have = new Set(), left = new Set(ins), out = [];
  while (left.size) { const i = [...left].find((x) => G.adj[x].some((b) => cur[b] || have.has(b) || G.starts.includes(b))); if (i === undefined) break; left.delete(i); have.add(i); out.push(i); }
  return [...out, ...left];
}
const attrDelta = (P, A, B) => Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.round(B[P.model.R0 + AT[k]] - A[P.model.R0 + AT[k]])]));

// Search and split. A node of the best set that no move can take is closed and the points are searched again, until no
// round gives a better list of moves. o: { seeds, rounds, minGain, ms }. Returns the result of splitMoves with complete.
function planMoves(P, free, o) {
  const until = Date.now() + o.ms, can = Uint8Array.from(P.can);
  let top = null, complete = true;
  for (let round = 0; round < 5; round++) {
    const seeds = round ? o.seeds.slice(0, 2) : o.seeds, Q = Object.assign({}, P, { can }), seen = new Set(), left = until - Date.now();
    if (round && left < 60) { complete = false; break; }
    let best = null;
    for (const seed of seeds) {
      const run = search(Q, free, { seed, rounds: round ? Math.ceil(o.rounds / 2) : o.rounds, limitMs: Math.max(30, left * (round ? 0.5 : 0.7) / seeds.length) });
      complete = complete && run.complete;
      for (const set of [run.set, ...run.elite].slice(0, 3)) {
        const key = set.join('');
        if (seen.has(key)) continue;
        seen.add(key);
        const x = splitMoves(Q, set, free, o.minGain);
        if (!best || x.score > best.score + 1e-11) best = x;
      }
    }
    const better = !top || best.score > top.score + 1e-11;
    if (better) top = best;
    if (!best.dropped.length || (!better && round > 1)) break;
    for (const i of best.dropped) can[i] = 0;
  }
  return Object.assign(top, { complete });
}
// The same numbers with another start: the set after some moves. The added nodes stay, the refunded ones are not taken again.
// slack: what the attributes can still lose from there.
function goOn(P, set, slack) {
  const hold = P.hold.slice(), can = Uint8Array.from(P.can);
  for (let i = 0; i < P.N; i++) {
    if (set[i] && !P.start[i]) hold[i] = 'this plan';
    if (!set[i] && P.start[i]) can[i] = 0;
    if (set[i] && P.start[i] && P.G.nodes[i].k === 'attribute' && hold[i] === 'attribute needed' && slack[P.attrOf(P.G.nodes[i])] >= 5) hold[i] = '';
  }
  return Object.assign({}, P, { start: Uint8Array.from(set), hold, can, slack });
}

// The best next points after the plan, one way at a time.
function nextPoints(P, set, ahead) {
  const { G, N, model } = P, out = [], cur = Uint8Array.from(set);
  let left = ahead;
  while (left > 0) {
    const T = sumOf(P, cur), L = model.logs(T), prev = new Map(), val = new Map(), q = [];
    for (let i = 0; i < N; i++) if (cur[i] || G.starts.includes(i)) { prev.set(i, -1); val.set(i, { d: 0, T }); q.push(i); }
    let best = null;
    while (q.length) {
      const a = q.shift(), v = val.get(a);
      if (v.d >= Math.min(left, MAX_WAY)) continue;
      for (const b of G.adj[a]) {
        if (prev.has(b) || !(P.can[b] || P.start[b])) continue;
        const t = Float64Array.from(v.T); for (let k = 0; k < t.length; k++) t[k] += P.V[b * t.length + k];
        prev.set(b, a); val.set(b, { d: v.d + 1, T: t }); q.push(b);
        const g = model.gain(L, model.logs(t)) / (v.d + 1);
        if (g > 1e-5 && (!best || g > best.g + 1e-12)) best = { g, b, d: v.d + 1 };
      }
    }
    if (!best) break;
    const way = []; for (let x = best.b; prev.get(x) !== -1; x = prev.get(x)) way.unshift(x);
    for (const i of way) cur[i] = 1;
    out.push({ take: way, effect: model.compare(T, sumOf(P, cur)) });
    left -= way.length;
  }
  return out;
}

// Nodes next to the plan that gain with the stated assumptions and gain nothing in one of the cases. The user can
// set that assumption: then the case is dropped and the node counts.
function dependOn(P, set) {
  const { G, N, model } = P, aim = model.profileId === 'defence' ? 'defence' : 'damage', T = sumOf(P, set), rows = [];
  for (let i = 0; i < N; i++) {
    if (set[i] || !(P.can[i] || P.start[i]) || !G.adj[i].some((b) => set[b] || G.starts.includes(b))) continue;
    const t = Float64Array.from(T); for (let k = 0; k < t.length; k++) t[k] += P.V[i * t.length + k];
    const e = model.compare(T, t);
    if (e[aim].min <= 0 && e[aim].base >= 1) rows.push({ node: nodeRow(P, i), effect: e, text: G.nodes[i].n + ' (' + G.nodes[i].id + '): ' + effectText(e) + ' No gain in this case: ' + e[aim].low + '.' });
  }
  return rows.sort((a, b) => b.effect[aim].base - a.effect[aim].base).slice(0, 5);
}

// Taken notables with the points only they need, lowest value for each point first.
function branchValues(P) {
  const { G, N, model } = P, seen = new Int32Array(N), queue = new Int32Array(N), T0 = sumOf(P, P.start), rows = [];
  for (let i = 0; i < N; i++) {
    if (!P.start[i] || G.nodes[i].k !== 'notable') continue;
    const s = Uint8Array.from(P.start); s[i] = 0;
    const count = s.reduce((a, b) => a + b, 0);
    if (flood(G, s, seen, 1 + rows.length + i * 2, queue) !== count) continue; // other nodes hang on it
    const gone = [i];
    for (let more = true; more;) {
      more = false;
      for (const x of [...gone]) for (const b of G.adj[x]) {
        if (!s[b] || (G.nodes[b].k !== 'small' && G.nodes[b].k !== 'attribute')) continue;
        if (G.adj[b].filter((y) => s[y] || G.starts.includes(y)).length > 1) continue;
        s[b] = 0; gone.push(b); more = true;
      }
    }
    const e = model.compare(T0, sumOf(P, s)), v = model.gain(model.logs(sumOf(P, s)), model.logs(T0));
    rows.push({ id: G.nodes[i].id, n: G.nodes[i].n, points: gone.length, nodes: gone.map((x) => G.nodes[x].id), hold: P.hold[i], effect: e, perPoint: v / gone.length, notScored: [...new Set(gone.flatMap((x) => P.open[x]))] });
  }
  return rows.sort((a, b) => a.perPoint - b.perPoint);
}

// ---------- passive optimiser ----------
const pct = (n) => (n > 0 ? '+' : '') + n.toFixed(1) + '%';
// The effect of a change in words. Damage first, then the damage taken.
function effectText(e) {
  const d = e.damage, t = e.defence, part = [];
  part.push('Damage ' + pct(d.base) + (d.min !== d.max ? ' (' + pct(d.min) + ' to ' + pct(d.max) + ')' : ''));
  part.push(t.base === 0 && t.min === 0 && t.max === 0 ? 'damage taken unchanged' : 'damage taken ' + pct(t.base === 0 ? 0 : -t.base) + (t.min !== t.max ? ' (' + pct(-t.max || 0) + ' to ' + pct(-t.min || 0) + ')' : ''));
  return part.join(', ') + '.';
}
// out: the node is refunded. Else it is taken.
function nodeRow(P, i, out) {
  const n = P.G.nodes[i], row = { id: n.id, n: n.n, k: n.k, s: linesOf(n), notScored: P.open[i] };
  if (P.wanted.has(str(n.id))) row.wanted = 1;
  if (n.k === 'attribute') {
    const a = (P.start[i] && P.attrOf(n)) || P.weak;
    row.attr = a; row.attrFrom = P.start[i] ? P.attrFrom(n) : 'plan';
    row.text = out
      ? 'Takes 5 ' + ATTR_NAME[a] + (row.attrFrom === 'guide' ? ' if the node is set as in the guide. Read the node first.' : '.')
      : 'Set it to ' + ATTR_NAME[a] + '. Gives 5.';
  }
  return row;
}

// o: { tree        the passive tree of treeMaps.buildTrees (nodes with id, k, n, s, t; edges with a, b),
//      profile     'damage' | 'defence',
//      free        points that are not used now, level,
//      guide       node ids of the guide's last stage: its taken notables and keystones are pinned, but not a notable that the route of the tree refunds,
//      guideAttr   [[node id, 's' | 'd' | 'i']] of the guide, nodeAttr { node id: 's' | 'd' | 'i' } set by the user,
//      pins, unpin, never     node ids: keep, release, do not suggest, prefer: ids that win a tie,
//      equipped    saved items, or gear: result of gearFacts, gems: names of owned gems, guideGems: names of the guide's gems,
//      gemLevels   { gem name: level } of the gems with a known level,
//      attrs       { have, need, from, set, about, split }: the totals and needs of gearPlan.needsOf, from: its attrFrom ('panel' or 'estimate'),
//                  have null: a total is not known. No move without a check touches an attribute node then. about: the assumed totals, for the
//                  Life of the character only. split: { str, dex, int } the attribute nodes a scan found,
//                  set: the attributes ('str', 'dex', 'int') whose need the user typed. protect: attributes that must not fall,
//      buildProfile  the profile of src/buildProfile.js, none for a build without one,
//      empty       true: also without a taken node,
//      enemy       'mixed' | 'packs' | 'boss', assume: { assumption id: value }, skill, ahead, seeds, rounds, limitMs }
// Returns { ok, profile, points, moves, checks, later, depends, total, attrs, gems, branches, held, assumptions, sources, notes, text, ms }.
//   move: { n, changes, refund: [node], take: [node], effect, text, total, attrs, lost }. Every move gains in every case.
//   checks: more moves, after the ones in moves. They take an attribute that the gems can need, so each has check: what to
//     check first. They are not part of total.
//   effect: { damage, defence }, each { base, min, max, low, high } in percent. low and high name the case.
//   depends: nodes that gain only with one of the assumptions. later: nodes for the next levels.
//   gems: [{ name, level, counted, needs: [{ attr, need }] }], the gems whose attribute need limits a refund, and the gems with a typed level. level: the typed one, or 0.
//     counted: the level the search used.
//   attrs: the attribute totals before and after, with the warnings. branches: taken notables with the points only they use.
function optimizePassive(o) {
  const t0 = Date.now(), P = prepare(o, MAX_WAY + 3);
  if (!P.ok) return { ok: false, text: P.text };
  const { model, G, have } = P, { W } = model, ms = Math.min(o.limitMs || 1400, 1600), minGain = W.limits.minGain;
  const free = Math.max(0, o.free || 0), used = P.start.reduce((a, b) => a + b, 0), T0 = sumOf(P, P.start), opt = { seeds: o.seeds || [1, 7, 11, 29], rounds: o.rounds || 20000, minGain };
  const plan = planMoves(P, free, Object.assign({ ms: ms * 0.75 }, opt)), lossOf = (T) => attrDelta(P, T0, T);
  // More moves that take an attribute the gems can need: the player reads the totals and the gem levels first.
  const loss = lossOf(sumOf(P, plan.set)), room = Object.fromEntries(ATTR_KEYS.map((k) => [k, Math.max(0, P.room[k] + Math.min(0, loss[k]))]));
  const more = ATTR_KEYS.some((k) => room[k] >= 5 && room[k] > P.slack[k]) ? planMoves(goOn(P, plan.set, room), plan.free, Object.assign({}, opt, { ms: ms * 0.25, seeds: opt.seeds.slice(0, 2), rounds: Math.ceil(opt.rounds / 2) })) : null;
  const set = Uint8Array.from(P.start);
  const row = (m, i) => {
    for (const x of m.refund) set[x] = 0;
    for (const x of m.take) set[x] = 1;
    return { n: i + 1, changes: m.refund.length, refund: m.refund.map((x) => nodeRow(P, x, true)), take: m.take.map((x) => nodeRow(P, x)), effect: m.effect, text: effectText(m.effect), total: model.compare(T0, sumOf(P, set)), attrs: m.attrs,
      lost: [...new Set(m.refund.filter((x) => G.nodes[x].k !== 'attribute').flatMap((x) => linesOf(G.nodes[x])))] };
  };
  // Moves of the second search that take no attribute and hang on no such move need no check. Without a scan the attribute of a node is the one of
  // the guide, so its refund needs a check too when the move gives the same attribute back.
  const guessed = (m) => (P.from === 'panel' ? [] : m.refund.filter((x) => G.nodes[x].k === 'attribute' && P.attrFrom(G.nodes[x]) !== 'user'));
  const extra = more ? more.moves : [], at = extra.findIndex((m) => ATTR_KEYS.some((k) => m.attrs[k] < 0) || guessed(m).length);
  const moves = [...plan.moves, ...(at < 0 ? extra : extra.slice(0, at))].map(row);
  const T1 = sumOf(P, set), after = set.reduce((a, b) => a + b, 0), total = model.compare(T0, T1), delta = attrDelta(P, T0, T1);
  const checks = (at < 0 ? [] : extra.slice(at)).map((m, i) => { const x = row(m, moves.length + i); x.check = checkText(P, lossOf(sumOf(P, set))) || guessed(m).map((g) => 'Read the attribute of node ' + G.nodes[g].id + ' first. The plan counts it as ' + ATTR_NAME[P.attrOf(G.nodes[g])] + '. Another attribute falls by 5.').join(' '); return x; });
  const level = o.level || 0, space = level ? Math.max(0, 100 - level) : W.limits.ahead;
  let lv = level;
  const later = nextPoints(P, set, Math.min(o.ahead === undefined ? W.limits.ahead : o.ahead, space)).map((x) => {
    const take = x.take.map((i) => nodeRow(P, i));
    for (const n of take) if (level) n.level = ++lv;
    return { take, effect: x.effect, text: effectText(x.effect) };
  });
  // attributes
  const count1 = (n, word) => n + ' ' + word + (n === 1 ? '' : 's'), names = (l) => attrCheck.and(l.map((k) => ATTR_NAME[k])), left = ATTR_KEYS.filter((k) => !P.typed.has(k));
  const ledger = { from: P.from, rows: ATTR_KEYS.map((k) => ({ attr: ATTR_NAME[k], have: have ? have[k] || 0 : null, estimate: P.from === 'estimate', need: P.need[k] || 0, why: P.why[k], change: delta[k], after: have ? (have[k] || 0) + delta[k] : null, protected: P.protect.has(k) })), warnings: [] };
  if (!have) ledger.warnings.push('The attribute totals are not known. Scan the character panel, then compare with what the gems need.');
  else if (P.from !== 'panel') ledger.warnings.push('The attribute totals are an estimate from the saved gear and the tree. Scan the character panel first.');
  if (left.some((k) => P.unread[k].length)) ledger.warnings.push('Not every gem level is known. ' + (have ? 'A gem with no known level counts at the highest level the present total allows.' : 'A gem with no known level counts at the highest level the character can use.'));
  if (left.length) ledger.warnings.push('Needs of ' + names(left) + ': the guide figures, the gems and the level 20 needs of ' + model.skillName + '.' + (P.protect.size ? ' ' + names(ATTR_KEYS.filter((k) => P.protect.has(k))) + ' nodes are not refunded.' : ''));
  if (left.length && P.waived.length) ledger.warnings.push(attrCheck.and(P.waived.map((w) => w.gem + ' in ' + w.host)) + (P.waived.length === 1 ? ' needs' : ' need') + ' no attributes of the character. The program does not read the sockets. Read them in game before a refund.');
  if (have) ledger.warnings.push(W.attributes.text.replace('{v}', W.attributes.spare));
  if (moves.concat(checks).some((m) => m.refund.some((x) => x.attrFrom === 'guide'))) ledger.warnings.push('The log does not record which attribute a node gives. The guide\'s choice is used. Read each attribute node before the refund.');
  const count = {}; for (const h of P.hold) if (h) count[h] = (count[h] || 0) + 1;
  // The gems that limit a refund: with every move done, or with one attribute node less, the total is under what the gem needs and the spare points.
  // A gem with a typed level stays in the list, so the level can be changed.
  const gems = [], end = lossOf(sumOf(P, set));
  for (const k of left) {
    const fixed = P.protect.has(k) || !G.nodes.some((n, i) => P.start[i] && n.k === 'attribute' && P.attrOf(n) === k), now = have ? have[k] || 0 : null;
    for (const g of attrCheck.limits({ key: k, have: now, after: (now || 0) + Math.min(-5, end[k]) - W.attributes.spare, gems: P.gems, gemLevels: P.gemLevels, level: P.level })) {
      if (fixed && !g.known) continue;
      let x = gems.find((y) => y.name === g.gem);
      if (!x) gems.push(x = { name: g.gem, level: g.known ? g.level : 0, counted: g.level, needs: [] });
      x.counted = Math.min(x.counted, g.level);
      x.needs.push({ attr: ATTR_NAME[k], need: g.need });
    }
  }
  gems.sort((a, b) => b.needs[0].need - a.needs[0].need || (a.name < b.name ? -1 : 1));
  const branches = o.branches === false ? [] : branchValues(P).slice(0, 6).map((b) => Object.assign(b, { text: b.points + (b.points === 1 ? ' point. ' : ' points. ') + 'Without it: ' + effectText(b.effect), perPoint: undefined }));
  // Attribute nodes that no move can refund, because the total would fall under the need.
  const stay = have ? ATTR_KEYS.filter((k) => !P.protect.has(k) && P.room[k] < 5 && G.nodes.some((n, i) => P.start[i] && n.k === 'attribute' && P.attrOf(n) === k)).map((k) => ' ' + ATTR_NAME[k] + ' nodes stay: the total is ' + (P.from === 'panel' ? '' : 'about ') + (have[k] || 0) + ', the need is ' + P.firm[k] + '.') : [];
  const notes = [];
  notes.push('Each move gains in every case. The range in brackets is the lowest and the highest case.');
  if (checks.length && !have) notes.push('After a scan: the moves with a check take an attribute whose total is not known. No move before them touches an attribute.');
  else if (checks.length) notes.push('Moves with a check take an attribute that the gems can need. Do the check first. The later steps come after them.');
  const again = moves.concat(checks).flatMap((m) => m.refund).filter((x) => later.some((l) => l.take.some((n) => n.id === x.id)));
  for (const x of again) notes.push(x.n + ' (' + x.id + ') is refunded here and taken again in a later step. Keep it if the later steps are wanted.');
  const kept = P.forRoute.map((i) => G.nodes[i]); if (kept.length) notes.push(attrCheck.and(kept.map((n) => n.n + ' (' + n.id + ')')) + (kept.length === 1 ? ' stays' : ' stay') + ': the route on this page needs ' + (kept.length === 1 ? 'it.' : 'them.'));
  if (plan.dropped.length) notes.push(W.limits.minGainText.replace('{v}', minGain));
  if (!plan.complete || (more && !more.complete)) notes.push('The search was stopped by its time limit. A better set can exist.');
  notes.push('Lines the model does not count, such as area, stun and movement, are named on each node. Taken nodes with such a line stay.');
  return {
    ok: true, profile: { id: model.profileId, name: model.profile.name, text: model.profile.text }, skill: model.skillName,
    points: { used, free, after }, moves, checks, later, depends: dependOn(P, set), total, attrs: ledger, gems, branches, held: count,
    assumptions: assumptionsOf(model), sources: W.sources, notes,
    text: (moves.length ? count1(moves.length, 'move') + ', ' + count1(moves.reduce((s, m) => s + m.changes, 0), 'refund') + '. ' + effectText(total) : 'No move ' + (checks.length ? 'without a check ' : '') + 'gives ' + minGain + '% or more per point in every case.' + stay.join('')) +
      (checks.length ? ' ' + count1(checks.length, 'more move') + (have ? (checks.length === 1 ? ' needs' : ' need') + ' a check of the attributes first: ' : ' after a scan of the character panel: ') + effectText(checks[checks.length - 1].total).replace(/\.$/, '') + ' with ' + (moves.length ? 'all moves.' : (checks.length === 1 ? 'it.' : 'them.')) : ''),
    ms: Date.now() - t0
  };
}
// What to check before a move. loss: { str, dex, int }, the change of each attribute since the start.
function checkText(P, loss) {
  const out = [];
  for (const k of ATTR_KEYS) {
    if (loss[k] >= 0) continue;
    const have = P.have ? P.have[k] || 0 : null, t = attrCheck.dropText({ key: k, have, after: (have || 0) + loss[k], gems: P.typed.has(k) ? [] : P.gems, gemLevels: P.gemLevels, level: P.level, from: P.from });
    out.push(t || ATTR_NAME[k] + (have === null ? ' ' + loss[k] + ' after a scan. The total is not known.' : ' ' + have + ' to ' + (have + loss[k]) + '. The need is ' + P.need[k] + '.' + (P.from === 'panel' ? '' : ' The total is an estimate.')) + (P.from === 'panel' ? '' : ' Scan the character panel first.'));
    const w = P.typed.has(k) ? [] : P.waived.filter((x) => x.keys.includes(k));
    if (w.length) out.push(attrCheck.and(w.map((x) => x.gem)) + ' counts as socketed in ' + attrCheck.and(w.map((x) => x.host)) + '. Read the socket in game first.');
  }
  return out.join(' ');
}

// The effect of one change, without a search. c: { refund: [ids], take: [ids] }.
// Returns { ok, connected, effect, text, attrs, check, notScored: { lost, gained } } or { ok: false, text }.
// check: what the change does to the gems when it takes an attribute, or ''.
function effectOf(o, c) {
  const P = prepare(o);
  if (!P.ok) return { ok: false, text: P.text };
  const set = Uint8Array.from(P.start), pick = (list) => (list || []).map((id) => P.G.at.get(str(id)));
  const out = pick(c.refund), ins = pick(c.take);
  if ([...out, ...ins].includes(undefined)) return { ok: false, text: 'A node is not in the tree.' };
  for (const i of out) set[i] = 0;
  for (const i of ins) set[i] = 1;
  const A = sumOf(P, P.start), B = sumOf(P, set), n = set.reduce((a, b) => a + b, 0), effect = P.model.compare(A, B);
  return { ok: true, connected: flood(P.G, set, new Int32Array(P.N), 1, new Int32Array(P.N)) === n, count: n, effect, text: effectText(effect), attrs: attrDelta(P, A, B), check: checkText(P, attrDelta(P, A, B)), notScored: { lost: out.flatMap((i) => P.open[i]), gained: ins.flatMap((i) => P.open[i]) }, assumptions: assumptionsOf(P.model) };
}

// ---------- atlas ----------
// The content list for the ranking controls: [{ id, name, tree }]. tree: the content has its own atlas tree.
const contentList = () => load().contents.map((c) => ({ id: c.id, name: c.name, tree: c.tree || '' }));
const tagsOf = (text) => load().contents.filter((c) => c.rx.test(text)).map((c) => c.id);
// 'Path to X.' without a second end mark: names like 'Get out of my head!' have one.
const pathText = (n) => 'Path to ' + n + (/[.!?]$/.test(n) ? '' : '.');
const nodeText = (n) => [n.n, ...(n.s || []), ...(n.o || [])].join('\n');

// o: { trees     the result of treeMaps.buildTrees (its trees list),
//      routes    data/tree-routes.json: reasons, picks and the order inside a league tree,
//      ranking   content ids, the most wanted first. Without it the default ranking is used and the result says so,
//      points    { tree key: unspent points } typed by the user. The log does not report them,
//      picks     { node id: option number from 1 } }
// Returns { ok, ranking, byUser, trees: [{ key, title, rank, points, steps, next, asks, problems }], notes }.
//   step: { id, n, k, cost, status, content, why, gates, pick, harder }
//   status: open (a point can go there), later (no point left), gated (behind a gate that is not proven)
function orderAtlas(o) {
  const { W, contents, gates: table } = load(), A = W.atlas, known = new Set(contents.map((c) => c.id));
  const byUser = Array.isArray(o.ranking) && o.ranking.some((x) => known.has(x));
  const ranking = [...new Set((byUser ? o.ranking : A.defaultRanking).filter((x) => known.has(x)))];
  const weight = Object.fromEntries(ranking.map((id, i) => [id, ranking.length - i])), name = Object.fromEntries(contents.map((c) => [c.id, c.name]));
  const place = (id) => ranking.indexOf(id) + 1, points = o.points || {}, picks = o.picks || {}, routes = o.routes || {};
  const atlasKeys = new Set(['atlas', ...contents.map((c) => c.tree).filter(Boolean)]), out = [];
  for (const t of (o.trees || []).filter((x) => atlasKeys.has(x.key))) {
    const nodes = new Map(t.nodes.map((n) => [str(n.id), n])), adj = routeCheck.adjacency(nodes, t.edges), own = contents.find((c) => c.tree === t.key);
    const route = Array.isArray(routes[t.key]) ? routes[t.key] : [], pos = new Map(route.map((s, i) => [str(s.id), i])), info = new Map([...(routes[t.key + ':notes'] || []), ...route].map((s) => [str(s.id), s]));
    const have = new Set(t.nodes.filter((n) => n.t).map((n) => str(n.id))), cost = (n) => (n.z ? 0 : 1);
    // A gate of the node itself. The page also marks the small nodes that lead to it.
    const gateOf = (n) => { const g = table.nodes[n.id] ? n.g || [] : []; return g.filter((x) => x.state !== 'proven' && x.state !== 'manual'); };
    const chosen = new Map(t.nodes.filter((n) => n.k === 'choice').map((n) => [str(n.id), pickOf(n, info.get(str(n.id)) || {}, picks[n.id], byUser ? weight : null)]));
    // What the node names, without the content of its own tree. Of a choice node with a pick, only the picked option counts.
    const tags = new Map(t.nodes.map((n) => { const c = chosen.get(str(n.id)); return [str(n.id), tagsOf(c && c.n ? [n.n, ...(n.s || []), c.text].join('\n') : nodeText(n)).filter((x) => !own || x !== own.id)]; }));
    const best = (n) => tags.get(str(n.id)).filter((x) => weight[x]).sort((a, b) => weight[b] - weight[a]);
    const worth = (n) => best(n).reduce((s, x) => s + weight[x], 0);
    // Small nodes the route takes for themselves, for example to fill the tree. The reason of the other small nodes starts with "Path to".
    const alone = new Set(own ? route.filter((s) => s.reason && !/^Path to /.test(s.reason)).map((s) => str(s.id)) : []);
    const goalOf = (n) => !have.has(str(n.id)) && n.k !== 'start' && (n.k !== 'small' || n.z || alone.has(str(n.id)));
    const steps = [];
    let free = Number.isFinite(points[t.key]) ? Math.max(0, points[t.key]) : null;
    const total = free;
    // Shortest ways from the taken nodes. With gated false, a node behind an unproven gate is closed.
    const reach = (gated) => {
      const prev = new Map([...have].map((id) => [id, ''])), q = [...have];
      while (q.length) for (const a = q.shift(), l = adj.get(a) || [], z = l.length, i = { v: 0 }; i.v < z; i.v++) { const b = l[i.v], n = nodes.get(b); if (prev.has(b) || n.k === 'start' || (!gated && gateOf(n).length)) continue; prev.set(b, a); q.push(b); }
      return prev;
    };
    // A route reason starts with "Path to <node>." when the node leads to another one. The goal can differ here.
    const noPath = (text) => { const g = /^Path to /.test(text) && t.nodes.map((x) => 'Path to ' + x.n).find((x) => text.startsWith(x) && (/^\.(\s|$)/.test(text.slice(x.length)) || (/[.!?]$/.test(x) && /^(\s|$)/.test(text.slice(x.length))))); return g ? text.slice(g.length).replace(/^\./, '').trim() : text; };
    const wayTo = (prev, id) => { const w = []; for (let x = id; x && !have.has(x); x = prev.get(x)) w.unshift(x); return w; };
    for (let guard = 0; guard < 200; guard++) {
      const goals = t.nodes.filter(goalOf);
      if (!goals.length) break;
      let pick = null, gated = false;
      for (gated of [false, true]) {
        const prev = reach(gated);
        for (const n of goals) {
          const id = str(n.id), bare = !(adj.get(id) || []).length && n.z; // a node with no link that costs 0 points
          if (!prev.has(id) && !bare) continue;
          if (bare && !gated && gateOf(n).length) continue;
          const way = bare ? [id] : wayTo(prev, id), c = way.reduce((s, x) => s + cost(nodes.get(x)), 0);
          const value = byUser ? way.reduce((s, x) => s + worth(nodes.get(x)), 0) / Math.max(c, 0.5) : 0, at = pos.has(id) ? pos.get(id) : 999;
          // Main tree: the value of the user's ranking for each point, then the route. League tree: the route, then the fewest points.
          const key = own ? [at, c, id] : [c ? 1 : 0, -value, at, c, id];
          if (!pick || key.some((v, i) => key.slice(0, i).every((x, j) => x === pick.key[j]) && v < pick.key[i])) pick = { key, way, id };
        }
        if (pick) break;
      }
      if (!pick) break;
      const goal = nodes.get(pick.id), waits = gated ? pick.way.flatMap((x) => gateOf(nodes.get(x))) : [];
      for (const id of pick.way) {
        const n = nodes.get(id), s = info.get(id) || {}, mine = best(n), row = { id, n: n.n, k: n.k, cost: cost(n), status: 'open', content: tags.get(id), why: '', gates: waits.map((g) => ({ ids: g.ids, name: g.name, text: g.text, state: g.state, why: g.why })) };
        if (n.k === 'choice') row.pick = chosen.get(id);
        // The reason in the route file is about the option it names. For another option it does not apply.
        const why = [], other = row.pick && row.pick.n && (row.pick.by === 'user' || row.pick.by === 'ranking') && s.choice && routeCheck.optionOf(n, s.choice) !== row.pick.n;
        if (id !== pick.id) why.push(pathText(goal.n));
        if (mine.length && !own && byUser) why.push('Names ' + mine.slice(0, 3).map((x) => name[x] + ' (rank ' + place(x) + ')').join(', ') + '.');
        if (other) why.push(row.pick.by === 'user' ? 'Your pick.' : 'The pick names ' + tagsOf(row.pick.text).filter((x) => weight[x]).map((x) => name[x] + ' (rank ' + place(x) + ')').join(', ') + '.');
        else if (s.reason) why.push(noPath(s.reason).replace(/(^|\s)Costs 0 points\.\s*/, '$1'));
        if (n.h || s.harder) row.harder = true;
        if (waits.length) row.status = 'gated'; // row.gates has the text
        else if (free !== null && row.cost) { if (free > 0) free--; else row.status = 'later'; }
        for (const x of A.together) if (x.node === id) why.push(x.text);
        row.why = why.join(' ');
        steps.push(row);
        have.add(id);
      }
    }
    // The order is checked again by the route checker: links, repeats and dead ends.
    const checked = routeCheck.checkRoute({ nodes, adj, starts: t.nodes.filter((n) => n.k === 'start' && n.t).map((n) => str(n.id)), taken: new Set(t.nodes.filter((n) => n.t && n.k !== 'start').map((n) => str(n.id))), steps: steps.map((s) => ({ id: s.id, choice: s.pick && s.pick.n ? (nodes.get(s.id).o || [])[s.pick.n - 1] : undefined })), refunds: [], free: null });
    const problems = checked.problems.filter((p) => p.level === 'error' && p.code !== 'noChoice' && p.code !== 'badChoice').map((p) => p.text);
    const ranks = own ? [place(own.id)] : contents.filter((c) => !c.tree && place(c.id)).map((c) => place(c.id));
    const first = steps.find((s) => s.status === 'open') || steps.find((s) => s.status === 'gated') || null;
    out.push({
      key: t.key, title: t.title, rank: ranks.length && Math.min(...ranks) > 0 ? Math.min(...ranks) : 0,
      points: { used: (t.points || {}).used, total: (t.points || {}).total, free: total, text: total === null ? 'Unspent points are not known. The log does not report them.' : total + ' unspent, typed by you.' },
      steps, next: first ? { id: first.id, n: first.n, ask: first.status === 'gated' ? 1 : 0 } : null,
      asks: steps.filter((s) => s.pick && !s.pick.n).map((s) => s.id), problems
    });
  }
  out.sort((a, b) => (a.rank || 99) - (b.rank || 99));
  const notes = [A.note, 'Each tree has its own points. A step behind a gate that the log does not prove comes after the open steps.'];
  const open = contents.filter((c) => !place(c.id)).map((c) => c.name);
  if (open.length) notes.push('Not in the ranking: ' + open.join(', ') + '.');
  if (!byUser) notes.unshift('You have not set a ranking. The main tree follows the saved route. The other trees follow the default ranking: ' + ranking.map((x) => name[x]).join(', ') + '.');
  return { ok: out.length > 0, text: out.length ? '' : 'No atlas trees.', ranking: ranking.map((id, i) => ({ id, name: name[id], rank: i + 1 })), byUser, trees: out, notes };
}
// The option of a choice node: the user's pick, then the option that names the highest ranked content, then the route.
// n 0: nothing decides it. The page asks. weight null: the user has no ranking.
function pickOf(node, step, user, weight) {
  const list = node.o || [], res = (n, by) => ({ n, by, text: n ? list[n - 1] : '', options: list });
  if (user >= 1 && user <= list.length) return res(Number(user), 'user');
  if (weight) {
    const v = list.map((x) => tagsOf(x).reduce((s, id) => Math.max(s, weight[id] || 0), 0)), top = Math.max(0, ...v);
    if (top > 0 && v.filter((x) => x === top).length === 1) return res(v.indexOf(top) + 1, 'ranking');
  }
  const n = step.choice ? routeCheck.optionOf(node, step.choice) : 0;
  return res(n, n ? 'route' : 'ask');
}

// ---------- routes ----------
// The results as entries of data/tree-routes.json. p: { damage, defence: results of optimizePassive, atlas: result of
// orderAtlas, base: the routes of the file, about: the about of treeMaps.buildTrees, the state the plans were made for }.
// The first profile given is the main plan, the other one the second plan. A move with a check keeps it: the page shows
// such a step with the mark "check".
function routesOf(p) {
  const out = Object.assign({}, p.base), plans = [p.damage, p.defence].filter((x) => x && x.ok);
  const entries = (r) => {
    const steps = [], refund = [];
    for (const m of [...r.moves, ...(r.checks || [])]) {
      m.take.forEach((n, i) => { const x = { id: Number(n.id), reason: [n.s.join('. ') + '.', i === m.take.length - 1 ? 'Estimate: ' + m.text : 'Same move as ' + m.take[m.take.length - 1].n + '.'].join(' ') }; if (m.refund[i]) { x.refund = Number(m.refund[i].id); if (m.check) x.check = m.check; } steps.push(x); });
      for (const n of m.refund) refund.push(Object.assign({ id: Number(n.id), reason: n.text || 'Loses: ' + n.s.join('. ') + '.' }, n.attr ? { attr: n.attr[0] } : {}));
    }
    for (const l of r.later) for (const n of l.take) steps.push(Object.assign({ id: Number(n.id), reason: n.s.join('. ') + '. Estimate: ' + l.text }, n.level ? { level: n.level } : {}));
    return { steps, refund };
  };
  if (plans[0]) { const e = entries(plans[0]); out.passive = e.steps; out['passive:refund'] = e.refund; out['passive:title'] = plans[0].profile.name + ' plan'; delete out['passive:alt']; delete out['passive:followed']; }
  if (plans[1]) out['passive:alt'] = Object.assign({ title: plans[1].profile.name + ' plan' }, entries(plans[1]));
  if (plans[0] && p.about) out['passive:about'] = p.about; else if (plans[0]) delete out['passive:about'];
  if (p.atlas && p.atlas.ok) for (const t of p.atlas.trees) out[t.key] = t.steps.map((s) => Object.assign({ id: Number(s.id), reason: s.why }, s.pick && s.pick.n ? { choice: s.pick.text } : {}, s.harder ? { harder: true } : {}));
  return out;
}

// ---------- the route from the build data ----------
// The passive route of a build whose guide shows no tree. It starts at the class start, or at the taken nodes, and goes to the notables and
// keystones of the build data (buildProfile.notables, keystoneIds). First the shortest ways join all of them, then the order goes by the gain per
// point. Without a damage model the shortest way goes first. The ascendancy nodes (ascNodes) follow in the order of the build data.
// o: the input of optimizePassive with buildProfile. ascendancy: the ascendancy tree of treeMaps.buildTrees. about: the about of buildTrees.
//    state, at: see keepRoute. o.tree needs every node (whole of buildTrees), else the far ones are missing. Without o.level the levels count from 2.
// Returns { ok, text, profile, name, state, at, routes, steps, missing: [names], left: [names] }. The object goes to withRoute like the one of
// keepRoute. missing: nodes that are not in the tree or that need others first. left: nodes with no point left up to level 100.
function profileRoute(o) {
  const p = o.buildProfile || {}, want = [...new Set([...(p.notables || []), ...(p.keystoneIds || [])].map(str))], base = { profile: 'build', name: 'Build data', state: o.state, at: o.at, steps: [], missing: [], left: [] };
  if (!o.tree || !(o.tree.nodes || []).length) return Object.assign({ ok: false, text: 'No tree.' }, base);
  if (!want.length) return Object.assign({ ok: false, text: 'The build data name no passives' + (p.name ? ' for ' + p.name : '') + '.' }, base);
  const P0 = prepare(Object.assign({ empty: true }, o)), P = P0.ok ? P0 : null, G = P ? P.G : makeGraph(o.tree), N = G.nodes.length, max = load().W.general;
  if (!G.starts.length) return Object.assign({ ok: false, text: 'The class of the character is not known.' }, base);
  const have = new Uint8Array(N), nameOf = (id) => { const i = G.at.get(id); return i !== undefined ? G.nodes[i].n : (passiveNames()[id] || 'node ' + id); };
  G.nodes.forEach((n, i) => { if (n.t && n.k !== 'start') have[i] = 1; });
  const met = (set, n) => (n.nd || []).every((x) => set[G.at.get(str(x))]);
  const aims = new Set(want.map((id) => G.at.get(id)).filter((i) => i !== undefined && !have[i])), missing = want.filter((id) => !G.at.has(id)).map(nameOf);
  const wayOk = (set, i) => G.nodes[i].k !== 'start' && (G.nodes[i].k !== 'keystone' || aims.has(i)) && met(set, G.nodes[i]);
  const T0 = P ? sumOf(P, P.start) : null, L0 = P ? P.model.logs(T0) : null, single = P ? P.model.weigh(T0, P.V, N)[0] : new Float64Array(N);
  // Ways from set to every node, the shortest first, the ones with more gain first among equal lengths. only: the nodes a way may use.
  const ways = (set, only) => {
    const dist = new Int32Array(N).fill(-1), prev = new Int32Array(N).fill(-1), gain = new Float64Array(N), queue = [];
    for (const s of G.starts) { dist[s] = 0; queue.push(s); }
    for (let i = 0; i < N; i++) if (set[i]) { dist[i] = 0; queue.push(i); }
    for (let q = 0; q < queue.length; q++) {
      const a = queue[q];
      for (const b of G.adj[a]) {
        if ((only && !only[b]) || (dist[b] < 0 && !wayOk(set, b))) continue;
        const g = gain[a] + single[b];
        if (dist[b] < 0) { dist[b] = dist[a] + 1; prev[b] = a; gain[b] = g; queue.push(b); } else if (dist[b] === dist[a] + 1 && g > gain[b] + 1e-12) { prev[b] = a; gain[b] = g; }
      }
    }
    return { dist, to: (i) => { const w = []; for (let x = i; x >= 0 && dist[x] > 0; x = prev[x]) w.unshift(x); return w; } };
  };
  // 1. the nodes that join all of them
  const all = Uint8Array.from(have), open = new Set(aims);
  while (open.size) {
    const w = ways(all); let best = -1;
    for (const i of open) if (w.dist[i] >= 0 && (best < 0 || w.dist[i] < w.dist[best])) best = i;
    if (best < 0) break;
    for (const x of w.to(best)) { all[x] = 1; open.delete(x); }
    open.delete(best);
  }
  for (const i of open) { missing.push(G.nodes[i].n); aims.delete(i); }
  // 2. the order
  const set = Uint8Array.from(have), steps = [], left = [], todo = new Set(aims), level = o.level || 1, room = Math.max(0, max.maxLevel - 1 + max.quests - have.reduce((a, b) => a + b, 0));
  let T = T0, L = L0, free = Math.max(0, o.free || 0), lv = level;
  while (todo.size) {
    const w = ways(set, all); let pick = null;
    for (const i of todo) {
      const way = w.to(i); if (!way.length) continue;
      let v = 0;
      if (P) { const T1 = Float64Array.from(T); for (const x of way) for (let k = 0, a = x * T1.length; k < T1.length; k++) T1[k] += P.V[a + k]; v = Math.max(0, P.model.gain(L, P.model.logs(T1))); }
      const s = (v + 1e-4) / way.length;
      if (!pick || s > pick.s) pick = { s, i, way };
    }
    if (!pick) { left.push(...[...todo].map((i) => G.nodes[i].n)); break; } // a node that needs one of the nodes left out
    if (steps.length + pick.way.length > room) { left.push(G.nodes[pick.i].n); todo.delete(pick.i); continue; }
    for (const x of pick.way) {
      const n = G.nodes[x], aim = aims.has(x), lines = linesOf(n).join('. ');
      set[x] = 1; todo.delete(x);
      if (P) for (let k = 0, a = x * T.length; k < T.length; k++) T[k] += P.V[a + k];
      const e = { id: Number(n.id), reason: (aim ? 'In the build data. ' + lines : 'Path to ' + G.nodes[pick.i].n + '. ' + (n.k === 'attribute' ? '+5 ' + (P ? ATTR_NAME[P.weak] : 'to one attribute') : lines)).trim().replace(/([^.])$/, '$1.') };
      if (free > 0) free--; else e.level = Math.min(max.maxLevel, ++lv);
      steps.push(e);
    }
    if (P) L = P.model.logs(T);
  }
  const routes = { passive: steps, 'passive:refund': [], 'passive:title': 'Build data' };
  if (o.about) routes['passive:about'] = o.about;
  // The ascendancy: each named node with the nodes before it.
  const A = o.ascendancy && makeGraph(o.ascendancy), asc = [];
  if (A) {
    const own = new Uint8Array(A.nodes.length); A.nodes.forEach((n, i) => { if (n.t && n.k !== 'start') own[i] = 1; });
    const reach = (i, deep) => { // the way to a node. A node that needs others takes them first.
      const need = (A.nodes[i].nd || []).map((x) => A.at.get(str(x))).filter((x) => x !== undefined && !own[x]);
      if (need.length) { if (deep > 4) return; for (const x of need) reach(x, deep + 1); }
      const prev = new Map(A.starts.map((s) => [s, -1])), q = [...A.starts]; own.forEach((t, x) => { if (t) { prev.set(x, -1); q.push(x); } });
      for (let k = 0; k < q.length && !prev.has(i); k++) for (const b of A.adj[q[k]]) if (!prev.has(b) && A.nodes[b].k !== 'start' && (b === i || !(A.nodes[b].nd || []).some((x) => !own[A.at.get(str(x))]))) { prev.set(b, q[k]); q.push(b); }
      const w = []; for (let x = i; prev.has(x) && prev.get(x) >= 0; x = prev.get(x)) w.unshift(x);
      for (const x of w) if (!own[x]) { own[x] = 1; asc.push({ id: Number(A.nodes[x].id), reason: ((x === i ? '' : 'Path to ' + A.nodes[i].n + '. ') + linesOf(A.nodes[x]).join('. ')).trim().replace(/([^.])$/, '$1.') }); }
    };
    for (const id of p.ascNodes || []) { const i = A.at.get(str(id)); if (i === undefined) missing.push(passiveNames()[str(id)] || 'node ' + id); else if (!own[i]) reach(i, 0); }
    if (asc.length) routes.ascendancy = asc;
  }
  const count = steps.length, named = aims.size - left.length, text = count ? count + (count === 1 ? ' point' : ' points') + ' to ' + named + (named === 1 ? ' passive' : ' passives') + ' of the build data' + (p.name ? ' (' + p.name + ')' : '') + '.' : 'Every passive of the build data that can be reached is taken.';
  return Object.assign({ ok: true }, base, { routes, steps, missing, left, text: text + (missing.length ? ' Not reached: ' + attrCheck.and([...new Set(missing)]) + '. A passive that opens with an ascendancy node joins the route once that node is taken.' : '') + (left.length ? ' No point is left for ' + attrCheck.and(left) + '.' : '') });
}
// The names of all passives by node id. Read only for a node that the tree on the page does not have.
let names = null;
function passiveNames() {
  if (!names) { const I = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-index.json'), 'utf8')); names = Object.assign({}, I.names); for (const x of [I, ...Object.values(I.ascAlt || {}).map((a) => ({ asc: a.ids }))]) for (const v of Object.values(x.asc || {})) names[v[0]] = names[v[0]] || v[1]; }
  return names;
}

// ---------- the tree page ----------
const enemyList = () => Object.entries(load().W.enemy).map(([id, e]) => ({ id, name: e.name }));
// A short text for the input of optimizePassive. The page compares it: another text means that a result is out of date.
function stateKey(o) {
  const items = Object.values(o.equipped || {}).flat().filter(Boolean).map((x) => (typeof x === 'string' ? x : x.raw)), T = o.tree || { nodes: [] };
  const own = [T.nodes.filter((n) => n.t && n.k !== 'start').map((n) => str(n.id)).sort(), o.level, o.free, items, o.gems, o.guideGems, o.gemLevels, o.attrs, o.enemy, o.assume, o.pins, o.unpin, o.nodeAttr, o.skill];
  if (o.buildProfile) own.push(o.buildProfile.id || '', o.buildProfile.skill || '');
  return crypto.createHash('sha1').update(JSON.stringify(own)).digest('hex').slice(0, 16);
}
// A plan as the route of the passive tree, in a form that is saved. r: a result of optimizePassive.
// o: { about: the about of treeMaps.buildTrees, state: stateKey of the input, at: time in ms }
const keepRoute = (r, o) => ({ profile: r.profile.id, name: r.profile.name, state: o.state, at: o.at, routes: routesOf({ damage: r, base: {}, about: o.about }) });
// The routes for treeMaps.buildTrees: the saved plan takes the place of both passive plans of the file.
function withRoute(base, kept) {
  if (!kept || !kept.routes || !Array.isArray(kept.routes.passive)) return base;
  const out = Object.assign({}, base);
  for (const k of ['passive:alt', 'passive:followed', 'passive:refund', 'passive:about', 'passive:title', 'passive:unpin']) delete out[k];
  return Object.assign(out, kept.routes);
}
// Free points typed by the user pay for the first steps of a tree. The other steps wait for a new point.
function payTyped(t, free) {
  const steps = t.nodes.filter((n) => n.p).sort((a, b) => a.p - b.p);
  let left = free;
  t.points = t.rules.points = Object.assign({}, t.points, { free, typed: 1, text: 'Points: ' + t.points.used + ' of ' + t.points.total + ' used, ' + free + ' free. The free points are typed by you.' });
  t.next = null;
  for (const n of steps) {
    if (n.z) n.st = 'planned';
    else if (left > 0) { left--; n.pay = 'Uses a free point.'; n.st = 'planned'; }
    else { n.pay = 'Needs a new point.'; n.st = 'later'; }
  }
  const n = steps.find((x) => x.st === 'planned' && !x.ask) || steps.find((x) => x.st === 'planned');
  if (n) { n.st = 'next'; t.next = { id: n.id, n: n.n, pay: n.pay, ask: n.ask || 0, by: '', ck: '' }; }
}
// treeMaps.buildTrees pins every taken notable of the guide. A route can refund one of them on purpose: passive:unpin of data/tree-routes.json
// names it. Its pin is taken off when the plan on the page refunds it, and the plan is checked again. own: node ids the user has pinned. They stay pinned.
function releasePins(d, base, own) {
  const t = d.trees.find((x) => x.key === 'passive'), R = (t && t.route) || {}, pins = (t && t.rules && t.rules.pinned) || [];
  const gone = new Set([...(R.refund || []), ...((R.alt || {}).refund || [])].map((r) => str(r.id))), off = new Set(((base || {})['passive:unpin'] || []).map(str).filter((id) => gone.has(id) && !(own || []).map(str).includes(id)));
  if (!pins.some((id) => off.has(str(id)))) return;
  t.rules.pinned = pins.filter((id) => !off.has(str(id)));
  routeCheck.planTree(t);
  d.problems = [...(d.problems || []).filter((p) => !p.startsWith('passive: ')), ...[...(t.data || []), ...t.problems, ...t.altProblems].map((p) => 'passive: ' + p)];
}
// Orders the atlas trees and writes the order into them, so the steps and the next step on the page follow the ranking.
// d: the result of treeMaps.buildTrees. It is changed. o: { base: the routes of the file, ranking, picks (see orderAtlas), pins: node ids the user has pinned,
//      points: { tree key: { n, used } } }. n: free points typed by the user. used: the taken nodes at that time. A point used since then is taken off.
// Returns { byUser, ranking: [{ id, name, rank }], rest: [{ id, name }], trees: [{ key, name, rank, free, left, paid, next: [{ id, n, ask }] }] }.
//   rest: content that is not ranked. free: null when not typed. left: steps in the order. paid: steps that can be taken now with the typed points, also the ones
//   that cost no point. next: the first 5 of them, or the first step when paid is 0.
function orderPage(d, o) {
  const c = o || {}, free = {};
  releasePins(d, c.base, c.pins);
  for (const t of d.trees) { const s = (c.points || {})[t.key]; if (s && Number.isInteger(s.n) && t.points) free[t.key] = Math.max(0, s.n - ((t.points.used || 0) - (s.used || 0))); }
  const r = orderAtlas({ trees: d.trees, routes: c.base, ranking: c.ranking, points: free, picks: c.picks }), entries = routesOf({ atlas: r, base: {} }), rows = [], noPick = / the route names no option\.$/;
  for (const x of r.trees) {
    const t = d.trees.find((y) => y.key === x.key), typed = free[x.key] !== undefined;
    t.route = Object.assign({}, t.route, { title: '', steps: entries[x.key], refund: [] });
    delete t.route.about; delete t.route.alt; // the order is made for the present state
    x.steps.forEach((s, i) => { if (s.pick && !s.pick.n) entries[x.key][i].reason = (s.why + ' No option is picked. Read the options.').trim(); });
    routeCheck.planTree(t);
    t.problems = t.problems.filter((p) => !noPick.test(p)); // the text of the step says it
    if (typed) payTyped(t, free[x.key]);
    const steps = t.nodes.filter((n) => n.p).sort((a, b) => a.p - b.p), wait = steps.findIndex((n) => n.st === 'later'), paid = typed ? steps.slice(0, wait < 0 ? steps.length : wait) : [];
    rows.push({ key: t.key, name: t.key === 'atlas' ? 'Main tree' : t.title.replace(/^Atlas: /, ''), rank: x.rank, free: typed ? free[x.key] : null, left: steps.length, paid: paid.length, next: (paid.length ? paid : steps).slice(0, paid.length ? 5 : 1).map((n) => ({ id: n.id, n: n.n, ask: n.ask || 0 })) });
    d.problems = [...(d.problems || []).filter((p) => !p.startsWith(t.key + ': ')), ...[...(t.data || []), ...t.problems, ...t.altProblems].map((p) => t.key + ': ' + p)];
  }
  const ranked = new Set(r.ranking.map((x) => x.id));
  return { byUser: r.byUser, ranking: r.ranking, rest: contentList().filter((x) => !ranked.has(x.id)).map((x) => ({ id: x.id, name: x.name })), trees: rows };
}

// ---------- worker ----------
// job: { kind: 'passive' | 'both' | 'route' | 'atlas', args }. both: the Damage and the Defence plan in one call. route: profileRoute.
function run(job) {
  if (job.kind === 'atlas') return orderAtlas(job.args);
  if (job.kind === 'route') return profileRoute(job.args);
  if (job.kind === 'both') return { damage: optimizePassive(Object.assign({}, job.args, { profile: 'damage' })), defence: optimizePassive(Object.assign({}, job.args, { profile: 'defence' })) };
  return optimizePassive(job.args);
}
function runInWorker(job) {
  return new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { treeOptimize: job } });
    w.once('message', (m) => { if (m.error) reject(new Error(m.error)); else resolve(m.result); });
    w.once('error', reject);
    w.once('exit', (code) => { if (code) reject(new Error('tree worker stopped with code ' + code)); });
  });
}
if (!isMainThread && workerData && workerData.treeOptimize) {
  try { parentPort.postMessage({ result: run(workerData.treeOptimize) }); } catch (e) { parentPort.postMessage({ error: String((e && e.message) || e) }); }
}

module.exports = { optimizePassive, profileRoute, hasModel, effectOf, orderAtlas, contentList, enemyList, routesOf, orderPage, keepRoute, withRoute, stateKey, runInWorker, run, gearFacts, scoreLine, effectText, inner: { prepare, search, splitMoves, planMoves, sumOf, measureOf, skillFor } };
