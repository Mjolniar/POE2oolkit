'use strict';
// The ascendancy of the guide as a plan of its own: the points in the order they are taken, and the trial that gives them.
//   planOf(o, at)          o: { build, player: { level, ascIds, ascTaken, ticks }, tree }, at: the index of the stage
//   granterOf(tree, ascendancy, skill)   { id, name } of the notable that grants a skill, or null
//   hasSkill(o, skill)     true: its notable is taken, false: it is not, null: no notable of this ascendancy grants it
// A stage of a guide without ascendancy points gets them from its skills (a skill of the ascendancy needs its notable) and then from the next stage that has points.

const MOST = 8;
// Two points each. level: the lowest area level of the trial.
const TRIALS = [
  { level: 22, text: 'Trial of the Sekhemas, 1 floor' },
  { level: 38, text: 'Trial of Chaos with 4 rooms or Trial of the Sekhemas with 2 floors' },
  { level: 60, text: 'Trial of the Sekhemas with 3 floors or Trial of Chaos with 10 rooms' },
  { level: 75, text: 'Trial of the Sekhemas with 4 floors or the Trialmaster' }
];
const low = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const capAt = (level) => 2 * TRIALS.filter((t) => t.level <= level).length;
const trialOf = (point) => TRIALS[Math.min(TRIALS.length, Math.max(1, Math.ceil(point / 2))) - 1];

// The tree of one ascendancy with its links: { start, name(id), kind(id), cost(id), near(id), lines(id), skills(id), ids }. Kept for each data object.
const kept = new WeakMap();
function treeOf(tree, ascendancy) {
  const A = ((tree && tree.asc) || {})[ascendancy];
  if (!A) return null;
  if (kept.has(A)) return kept.get(A);
  const near = new Map(), flags = (id) => Object.assign({}, ...((A.nodes[id] || []).slice(7).filter((f) => f && typeof f === 'object')));
  for (const e of A.edges) for (const [x, y] of [[e[0], e[1]], [e[1], e[0]]]) { if (!near.has(+x)) near.set(+x, []); near.get(+x).push(+y); }
  const text = (id) => ((A.nodes[id] || [])[4] || []).concat(flags(id).o || []);
  const out = {
    start: +A.start, ids: Object.keys(A.nodes).map(Number), near: (id) => near.get(+id) || [], has: (id) => !!A.nodes[id],
    name: (id) => (A.nodes[id] || [])[3] || '', kind: (id) => (A.nodes[id] ? A.nodes[id][2] : -1),
    // The second choice under a notable and a passive that comes with another one cost no point.
    cost: (id) => (!A.nodes[id] || A.nodes[id][2] === 5 || flags(id).free || flags(id).choice === 2 ? 0 : 1),
    lines: (id) => text(id).map((t) => String(t).replace(/[{}]/g, '')),
    skills: (id) => text(id).flatMap((t) => [...String(t).matchAll(/Grants Skill: \{?([^};\n]+)/g)].map((m) => m[1].trim()))
  };
  kept.set(A, out);
  return out;
}
function granterOf(tree, ascendancy, skill) {
  const A = treeOf(tree, ascendancy), id = A && A.ids.find((n) => A.skills(n).some((s) => low(s) === low(skill)));
  return id == null ? null : { id, name: A.name(id) };
}
// The nodes of a stage: its ids, and the names that have no id there.
function idsOf(A, ph) {
  const ids = ((ph && ph.tree && ph.tree.asc) || []).map(Number).filter((n) => A.has(n) && n !== A.start), names = new Set(ids.map((n) => low(A.name(n))));
  for (const name of (ph && ph.ascendancy) || []) if (!names.has(low(name))) { const n = A.ids.find((x) => A.kind(x) === 1 && low(A.name(x)) === low(name)); if (n != null) ids.push(n); }
  return new Set(ids);
}
// The shortest way from the taken nodes to a node: [ids], the node last. It uses the nodes of the guide first and the whole ascendancy after that. null: no way.
function wayTo(A, have, goal, inside) {
  for (const ok of [(n) => inside.has(n), () => true]) {
    const from = new Map([...have].map((n) => [n, null])), q = [...have];
    while (q.length) {
      const x = q.shift();
      if (x === goal) { const out = []; for (let n = x; !have.has(n); n = from.get(n)) out.unshift(n); return out; }
      for (const y of A.near(x)) if (!from.has(y) && (y === goal || ok(y))) { from.set(y, x); q.push(y); }
    }
  }
  return null;
}
// The taken nodes: the ids of the game log, and the notables the player ticked, with the way to them.
function takenOf(A, p, guide) {
  const ids = new Set((p.ascIds || []).map(Number).filter((n) => A.has(n))), names = new Set([...ids].map((n) => low(A.name(n)))), start = [A.start];
  const ticked = Object.keys(p.ticks || {}).filter((k) => k.startsWith('a:') && p.ticks[k]).map((k) => k.slice(2)).concat(p.ascTaken || []);
  for (const name of ticked) {
    if (names.has(low(name))) continue;
    const n = A.ids.find((x) => low(A.name(x)) === low(name) && A.kind(x) === 1), way = n == null ? null : wayTo(A, new Set([...start, ...ids]), n, guide);
    for (const x of way || []) ids.add(x);
  }
  return ids;
}
function hasSkill(o, skill) {
  const b = o.build, g = granterOf(o.tree, b.ascendancy, skill);
  return !g ? null : takenOf(treeOf(o.tree, b.ascendancy), o.player, new Set()).has(g.id);
}

// { name, used, most, taken: [step], steps: [step], off: [{ id, name }], order: [ids], next, from, tracked }
//   step    { ids, id, name, small: [names], cost, points: [first, last], lines, skills, choose: the skill to pick, trial: { level, text }, stage, level }   level: the character level the step is for
//           or { refund: [names], ids, cost, stage, level }: a later stage of the guide has other points
//           until: the level at which a later stage refunds the step (also on a taken notable)
//   temporary  the refunds of the plan: [{ names, points, level, stage }]
//   off     taken nodes that no stage from here on has
//   from    the stage the first open step comes from, when it is a later one than the shown stage
function planOf(o, at) {
  const { build: b, player: p } = o, A = treeOf(o.tree, b.ascendancy), stages = b.phases;
  if (!A) return null;
  const ahead = stages.map((ph, i) => ({ ph, i })).filter((x) => x.i >= at && (x.i === at || !x.ph.older)), sets = new Map(stages.map((ph) => [ph, idsOf(A, ph)]));
  if (!ahead.some((x) => sets.get(x.ph).size)) { const back = stages.slice(0, at).filter((ph) => sets.get(ph).size).pop(); if (back) sets.set(stages[at], sets.get(back)); }
  const skillNodes = (ph) => (ph.gems || []).map(([s]) => granterOf(o.tree, b.ascendancy, s)).filter(Boolean).map((g) => g.id);
  const all = new Set(ahead.flatMap((x) => [...sets.get(x.ph), ...skillNodes(x.ph)])), taken = takenOf(A, p, all), start = [A.start], sum = (l) => [...l].reduce((n, id) => n + A.cost(id), 0);
  // A node on the way to a node of the guide is no wrong one.
  const wanted = new Set(all);
  for (const n of all) for (const x of wayTo(A, new Set(start), n, all) || []) wanted.add(x);
  const off = [...taken].filter((n) => !wanted.has(n) && A.cost(n)), have = new Set([...start, ...[...taken].filter((n) => !off.includes(n))]);
  const steps = [], order = [];
  let points = sum(have);
  const orderOf = (ph) => { const l = ((ph && ph.ascendancy) || []).map(low); return (n) => { const i = l.indexOf(low(A.name(n))); return i < 0 ? 99 : i; }; };
  // A notable with a choice of skills: the one the guide lists from here on is the choice.
  const gems = new Set(ahead.flatMap((x) => (x.ph.gems || []).map(([s]) => low(s))));
  const gives = (id) => {
    const skills = [...new Set(A.skills(id))], mine = skills.length > 1 ? skills.filter((s) => gems.has(low(s))) : [];
    return { skills: mine.length ? mine : skills, choose: mine.length === 1 ? mine[0] : '', lines: A.lines(id).filter((t) => !mine.length || !/^Grants Skill: /.test(t) || mine.some((s) => low(t).startsWith('grantsskill' + low(s)))) };
  };
  const make = (way, ph) => {
    const id = way[way.length - 1], cost = sum(way), first = points + 1;
    for (const n of way) { have.add(n); order.push(n); }
    points += cost;
    const trial = trialOf(points), min = Math.max(ph.min || 1, trial.level);
    steps.push({ ids: way, id, name: A.name(id), small: way.slice(0, -1).map(A.name), cost, points: [Math.min(first, points), points], ...gives(id), trial, stage: ph.name, level: min });
  };
  // Takes the goals in their order. A way over another notable gives a step for that one first.
  const take = (goals, inside, ph, most) => {
    for (const goal of goals) {
      if (have.has(goal)) continue;
      const way = wayTo(A, have, goal, inside);
      if (!way || points + sum(way) > most) continue;
      let part = [];
      for (const n of way) { part.push(n); if (n === goal || A.kind(n) === 1) { make(part, ph); part = []; } }
    }
  };
  for (const { ph, i } of ahead) {
    const own = sets.get(ph), mine = skillNodes(ph), full = own.size ? own : ((ahead.find((x) => x.i > i && sets.get(x.ph).size) || {}).ph && sets.get(ahead.find((x) => x.i > i && sets.get(x.ph).size).ph)) || new Set(), source = own.size ? ph : (ahead.find((x) => x.i > i && sets.get(x.ph).size) || {}).ph;
    if (own.size && i > at) {
      const drop = [...have].filter((n) => A.cost(n) && !own.has(n) && ![...own].some((g) => (wayTo(A, new Set(start), g, own) || []).includes(n)));
      if (drop.length) { steps.push({ refund: drop.map(A.name), ids: drop, cost: sum(drop), stage: ph.name, level: ph.min }); for (const n of drop) have.delete(n); points -= sum(drop); }
    }
    const rank = orderOf(source), far = (n) => (wayTo(A, have, n, full) || { length: 99 }).length, big = (n) => (A.kind(n) === 1 ? 0 : 1);
    const rest = [...full].filter((n) => !have.has(n)).sort((x, y) => mine.includes(y) - mine.includes(x) || big(x) - big(y) || rank(x) - rank(y) || far(x) - far(y));
    const most = i === stages.length - 1 ? MOST : capAt(Math.min(100, ph.max || 100)); // a stage before the trial has no points yet
    take([...new Set((own.size ? [] : mine).concat(rest))], new Set([...full, ...(own.size ? [] : mine)]), ph, Math.max(most, 0));
  }
  // The points a later stage refunds: each step and each taken notable gets the level of the refund.
  const short = steps.filter((s) => s.refund), until = (ids) => (short.find((s) => ids.some((n) => s.ids.includes(n))) || {}).level || 0;
  for (const s of steps) if (!s.refund) { const lv = until(s.ids); if (lv) s.until = lv; }
  const open = steps.filter((s) => !s.refund), next = open[0] || null, now = stages[at];
  const done = [...taken].filter((n) => A.cost(n) || A.kind(n) === 1), big = done.filter((n) => A.kind(n) === 1);
  return {
    name: b.ascendancy, used: sum(taken), most: MOST, taken: big.map((id) => ({ id, name: A.name(id), ...(until([id]) ? { until: until([id]) } : null), ...gives(id) })), small: done.filter((n) => A.kind(n) !== 1).map(A.name), takenIds: [...taken],
    temporary: short.map((s) => ({ names: s.refund, points: s.cost, level: s.level, stage: s.stage })), steps, off: off.map((id) => ({ id, name: A.name(id) })), order, next, from: next && next.stage !== now.name ? next.stage : '', tracked: !!(p.ascIds || []).length
  };
}

module.exports = { planOf, granterOf, hasSkill, treeOf, trialOf, capAt, TRIALS, MOST };
