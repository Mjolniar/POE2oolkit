'use strict';
// The state of one character against the build guide, and the ranked next steps. Plain data in, plain data out: no page,
// no file, no window. The Build page and Home read it (src/main/appState.js).
//   stepsOf(o)        [{ tag, kind, text, note, buy, cost, short, gain, needs, info, page, sub, trade, idx, slot, key, search, options, nodes, act }], most urgent first
//   stepsNote(o)      where the prices of the steps come from, and that gains are estimates. '' for a build with no goals
//   treeOf(o, idx)    guide points taken, next points, refunds
//   withoutSkipped(route, goals, ticks)   the route with the figures for a character that skips an item of the goals
//   routeOf(t, d)     next points and refunds of a checked route, and the next atlas node. It comes before the points of the guide
//   gemsOf(o, idx)    skills of a stage, gems not in hand
//   flaskStep(o)      the flask base to change to
//   checksOf(o)       endgame checklist from level 65, quest rewards before
//   resOf(o), attrsOf(o)   figures of the character, null when nothing was read
//   readTree(text)    the data of data/tree.js
// o: { build, player, gear, res, quests, flaskPlan, tree, route, zone, item, now }
//   player   the page's player view (playerView in main.js), gear: gearView, res: resView, quests: questView
//   gear.goals   the ordered steps of a build with goals (gearPlan.goalList). They stand in that order, with the next passive and the next atlas node
//   player.endgame   ticks of the user: rows of the checklist, and 'step:<key>' for a step of the goals
//   route    routeOf of the passive tree, or null. flaskPlan: flasksView of main.js, or null
//   tree     data/tree.js, zone: zoneView, item: { name, base, result } of the last copied item, now: ms
//   idx      stage of the build. Without it: the stage of the level
// step: kind 'warn' or 'info'. page, sub: where the details are. trade: slot for a trade search, idx: which piece.
//   note: the step in one line, for Home and the strips. buy, cost, gain, needs: its parts, '' without one. short: the cost in a few words. info: what else to
//   know, null when the note has everything. search: true when the step has a search of its own, options: the items to pick from (gearPlan.goalList).
//   nodes: the taken passive nodes the step depends on, see routeOf. act: { type, label, ... } a button that ends the step, hint: when to use it.
const engine = require('./engine');
const { bestBase, DATA: { bases: BASES } } = require('./flaskPlan');
const attrCheck = require('./attrCheck');
const guideParts = require('./guideParts');
const gemData = require('./gemData');
const { rowPlace } = require('./character');
const ledger = require('./ledger');
const canUse = require('./canUse');
const ascPlan = require('./ascPlan');
const supportPick = require('./supportPick');
const gemSource = require('./gemSource');
const { questRows, CAMPAIGN_LEVEL } = ledger;
const routeCheck = require('./routeCheck');

const ELE = ['fire', 'cold', 'lightning'];
const ATTR = ['str', 'dex', 'int'];
const NAME = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos', str: 'Strength', dex: 'Dexterity', int: 'Intelligence', s: 'Strength', d: 'Dexterity', i: 'Intelligence' };
const CAP = 75;
const LOW = 30;                  // a resistance under this is urgent
const ENDGAME = 65;              // level from which the endgame checklist shows
const POINTS_FOR = 30 * 60000;   // a scan of unspent points counts this long
const ITEM_FOR = 15 * 60000;     // an upgrade in the clipboard counts this long
const UPGRADE_FROM = 15;         // score of the upgrade order from which a slot is a step
const FAR = 99;
const QUEST_POINTS = 24;         // passive points of quests in the game log of 2026-12-21: 12 quests with 2 each. With these and one for each level used, a new node needs a free point first
const LINKS = 2;                 // the gaps in the tree of a guide are closed when this many passives outside the guide are enough for it
const PLAN_RANK = 72;            // the first step of the goals. The others follow it in their order

const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const upper = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const stageOf = (o, idx) => (idx == null ? engine.phaseFor(o.build, o.player.level) : idx);

// ---------- passive tree ----------
// Tree node: [x, y, kind, name, stats, group, orbit, { class: [name, stats] }]
// kind: 0 small, 1 notable, 2 keystone, 3 jewel, 4 mastery, 5 start, 6 attribute
// locked: nodes that need other nodes first (an ascendancy point), lockedEdges: their links.
// The data of the text of data/tree.js. Its comment lines hold braces too, so the read starts at the assignment.
function readTree(text) {
  const from = text.indexOf('{', text.indexOf('POE2_TREE ='));
  return JSON.parse(text.slice(from, text.lastIndexOf('}') + 1));
}
const nodeOf = (tree, id) => tree.nodes[id] || (tree.locked || {})[id];
const links = new WeakMap(); // tree data -> node -> neighbours
function linksOf(tree) {
  if (links.has(tree)) return links.get(tree);
  const m = new Map();
  const put = (a, b) => { if (!m.has(a)) m.set(a, []); m.get(a).push(b); };
  for (const [a, b] of tree.edges.concat(tree.startEdges || [], tree.lockedEdges || [])) { put(a, b); put(b, a); }
  links.set(tree, m);
  return m;
}
const nodeName = (tree, id, cls) => { const n = nodeOf(tree, id); return !n ? 'Node ' + id : (n[7] && n[7][cls] && n[7][cls][0]) || n[3]; };
// The stats of a notable or keystone by its name: statsOf(tree, class)(name) gives a list of lines, [] for an unknown name.
const byName = new WeakMap(); // tree data -> name -> node
const statsOf = (tree, cls) => (name) => {
  if (!tree) return [];
  if (!byName.has(tree)) byName.set(tree, new Map(Object.values(tree.nodes).filter((n) => n[2] === 1 || n[2] === 2).map((n) => [n[3].toLowerCase(), n])));
  const n = byName.get(tree).get(String(name).toLowerCase());
  return !n ? [] : ((n[7] && n[7][cls] && n[7][cls][1]) || n[4] || []).slice();
};
// Points from the taken nodes to each node of the guide, over nodes of the guide.
function distances(tree, guide, taken, start) {
  const near = linksOf(tree), dist = new Map(), q = [];
  const reach = (n, points) => { dist.set(n, points); q.push(n); };
  for (const n of new Set([...taken, start])) if (n != null) reach(n, 0);
  for (let k = 0; k < q.length; k++) {
    for (const y of near.get(q[k]) || []) {
      if (!guide.has(y) || dist.has(y)) continue;
      dist.set(y, dist.get(q[k]) + 1);
      q.push(y);
    }
  }
  return dist;
}
// The passives outside the guide that close the gaps in its tree: a passive of the guide that no way over the guide reaches. The shortest gap comes first.
// only: the passives to reach, without it every one of guide. max: how many in all. A gap that needs more stays open.
function linkUp(tree, guide, taken, start, max, only) {
  const out = [], near = linksOf(tree), walk = new Set(guide), fits = (n) => { const x = nodeOf(tree, n); return !!x && x[2] !== 5; };
  while (out.length < max) {
    const dist = distances(tree, walk, taken, start), cut = new Set([...(only || guide)].filter((n) => fits(n) && !dist.has(n)));
    if (!cut.size || !dist.size) break;
    const from = new Map([...dist.keys()].map((n) => [n, null])), deep = new Map([...dist.keys()].map((n) => [n, 0])), q = [...dist.keys()];
    let end = null;
    for (let k = 0; k < q.length && end === null; k++) for (const y of near.get(q[k]) || []) {
      if (from.has(y) || !fits(y)) continue;
      from.set(y, q[k]); deep.set(y, deep.get(q[k]) + 1);
      if (cut.has(y)) { end = y; break; }
      if (deep.get(y) <= max) q.push(y);
    }
    if (end === null) break;
    const way = [];
    for (let n = from.get(end); n !== null && !dist.has(n); n = from.get(n)) way.push(n);
    if (out.length + way.length > max) break;
    for (const n of way) { out.push(n); walk.add(n); }
  }
  return out;
}
const jumpOf = (ph) => (((ph && ph.jewels) || []).find((j) => (j.lines || []).some((t) => /without being\s+connected/i.test(t))) || {}).name || '';
// The first passive to take on the way to a goal: back from the goal over passives that are one point nearer each time.
function firstTo(tree, walk, dist, goal) {
  const near = linksOf(tree);
  let n = goal;
  while (dist.get(n) > 1) { const y = (near.get(n) || []).find((x) => walk.has(x) && dist.get(x) === dist.get(n) - 1); if (y === undefined) return null; n = y; }
  return dist.get(n) === 1 ? n : null;
}
// The classes the taken nodes start at, when none of them is the class of the build. [] when it fits, and with too few nodes to tell.
function otherClass(tree, cls, taken) {
  const have = new Set(taken || []), at = tree && tree.starts && tree.starts[cls];
  if (at == null || have.size < 5) return [];
  const from = new Set((tree.startEdges || []).flatMap(([a, b]) => (have.has(b) ? [a] : have.has(a) ? [b] : [])));
  return !from.size || from.has(at) ? [] : Object.keys(tree.starts).filter((k) => from.has(tree.starts[k]));
}
// Names with their number, in the order they come: "Strength x2".
function named(names) {
  const n = new Map();
  for (const x of names) n.set(x, (n.get(x) || 0) + 1);
  return [...n].map(([k, c]) => (c > 1 ? k + ' x' + c : k));
}
// null when the stage has no tree or the tree data is missing. Otherwise:
// { size, taken, used, ahead, next: [name], nextIds, goals: [{ id, name, points, set }], first, sets, refund: [name], refundIds, off: [name],
//   offIds, done: [name], links, unlinked, unknown, guideIds }
//   size, taken   passives of the main tree of the stage. sets: [{ set, size, taken, goals: [name] }], the passives of a weapon set. [] for a guide without them
//   used    points of the taken passives. A weapon set point gives one passive in each set, so the larger set counts
//   ahead   name of the later stage the next points come from, when every point of this stage is taken
//   goals   notables, keystones and jewel sockets not taken, nearest first. points: null with no link yet. set: 'weapon set 1', only for a passive of a set
//   first   { id, name, goal, points, set, moved }: the next passive on the way to the nearest goal, null without one. moved: the weapon sets it is taken for now
//   links   [{ id, name }]: passives outside the guide that close a gap in its tree. unlinked: passives with no link after that. unknown: passives without data
//   jump    the jewel of the guide that lets passives be taken without a link, '' without one
function treeOf(o, at) {
  const { build: b, player: p, tree } = o, idx = stageOf(o, at), ph = b.phases[idx];
  if (!tree || !ph || !ph.tree) return null;
  const cls = b.className, taken = new Set(p.taken || []), start = (tree.starts || {})[cls], attr = Object.fromEntries(ph.tree.attr || []);
  // The nodes that quests give cost no point. The start of the class is left out for a stage with a known number of points.
  const costs = (n) => !(tree.free || {})[n] && !(ph.points && n === start), main = new Set(ph.tree.main.filter(costs)), sets = guideParts.setsOf(ph).map((s) => ({ set: s.set, ids: new Set(s.ids.filter(costs)) })), guide = new Set(guideParts.nodesOf(ph).filter(costs));
  const kind = (n) => (nodeOf(tree, n) ? nodeOf(tree, n)[2] : -1);
  const all = new Set(b.phases.flatMap(guideParts.nodesOf));
  const later = new Set(b.phases.slice(idx + 1).filter((x) => !x.older).flatMap(guideParts.nodesOf));
  const off = [...taken].filter((n) => !all.has(n));
  const refund = [...taken].filter((n) => all.has(n) && !guide.has(n) && !later.has(n) && kind(n) >= 0 && kind(n) !== 5);
  const size = main.size, have = [...main].filter((n) => taken.has(n)).length;
  const inSets = sets.map((s) => ({ set: s.set, size: s.ids.size, taken: [...s.ids].filter((n) => taken.has(n)).length, goals: [...s.ids].filter((n) => kind(n) === 1 || kind(n) === 2).map((n) => nodeName(tree, n, cls)) }));
  const inSet = new Set(sets.flatMap((s) => [...s.ids]).filter((n) => !main.has(n) && taken.has(n))), larger = Math.max(0, ...sets.map((s) => [...s.ids].filter((n) => inSet.has(n)).length));
  let ahead = '';
  const moved = new Map(); // passive of a weapon set -> its sets, for one that is a main passive in the next stage
  if ([...guide].every((n) => taken.has(n))) {
    for (const nx of b.phases.slice(idx + 1)) {
      const own = nx.tree && new Set(nx.tree.main), extra = guideParts.nodesOf(nx).filter((n) => costs(n) && !taken.has(n));
      if (nx.older) continue;
      for (const n of own || []) if (inSet.has(n)) moved.set(n, sets.filter((s) => s.ids.has(n)).map((s) => s.set));
      if (!extra.length && !moved.size) continue;
      for (const n of [...extra, ...moved.keys()]) { guide.add(n); if (own.has(n)) main.add(n); }
      for (const s of guideParts.setsOf(nx)) { const mine = sets.find((x) => x.set === s.set); if (mine) s.ids.forEach((n) => mine.ids.add(n)); else sets.push({ set: s.set, ids: new Set(s.ids) }); }
      ahead = nx.name;
      for (const [n, a] of nx.tree.attr || []) attr[n] = a;
      break;
    }
  }
  // A passive of a weapon set can hang on the main tree and on its own set. A passive of the main tree hangs on the main tree only.
  const setOf = (n) => (main.has(n) ? [] : sets.filter((s) => s.ids.has(n)).map((s) => s.set)), setText = (n) => { const l = setOf(n); return !l.length ? '' : l.length > 1 ? 'both weapon sets' : 'weapon set ' + l[0]; };
  const has = new Set([...taken].filter((n) => !moved.has(n))), shared = new Set([...has].filter((n) => !setOf(n).length)), jump = jumpOf(ph), unknown = [...guide].filter((n) => kind(n) < 0).length;
  // A passive without data can be a link. With a jewel that gives passives without a link, only those count.
  const max = Math.max(jump ? 0 : LINKS, unknown), links = linkUp(tree, main, shared, start, max), walk = new Set([...main, ...links]), dist = distances(tree, walk, shared, start), ways = [];
  for (const s of sets) {
    const from = new Set([...shared, ...[...s.ids].filter((n) => has.has(n))]), more = linkUp(tree, new Set([...walk, ...s.ids]), from, start, Math.max(0, max - links.length), s.ids), own = new Set([...walk, ...s.ids, ...more]), d = distances(tree, own, from, start);
    links.push(...more.filter((n) => !links.includes(n)));
    ways.push({ set: s.set, walk: own, dist: d });
    for (const n of [...s.ids, ...more]) if (d.has(n) && !main.has(n) && !(dist.get(n) <= d.get(n))) dist.set(n, d.get(n));
  }
  const open = [...guide].filter((n) => !has.has(n)), plan = open.concat(links.filter((n) => !has.has(n)));
  const far = (n) => (dist.has(n) ? dist.get(n) : FAR);
  const goals = open.filter((n) => [1, 2, 3].includes(kind(n))).sort((x, y) => far(x) - far(y));
  const label = (n) => (kind(n) === 6 && attr[n] ? '+5 ' + NAME[attr[n]] : nodeName(tree, n, cls)), withSet = (n, t) => t + (setText(n) ? ' (' + setText(n) + ')' : moved.has(n) ? ' (as a main passive)' : '');
  // The next passive on the way to the nearest goal.
  const near = goals.find((n) => dist.has(n)), way = near == null ? null : ways.find((w) => setOf(near).includes(w.set) && w.dist.get(near) === dist.get(near)) || { walk, dist }, step = way ? firstTo(tree, way.walk, way.dist, near) : null;
  const first = step == null ? null : Object.assign({ id: step, name: label(step), goal: nodeName(tree, near, cls), points: dist.get(near) }, setText(step) ? { set: setText(step) } : {}, moved.has(step) ? { moved: moved.get(step) } : {});
  const nextIds = plan.filter((n) => dist.get(n) === 1 && (guide.has(n) || n === step)).sort((x, y) => (y === step) - (x === step));
  const mine = (k) => [...taken].filter((n) => kind(n) === k).map((n) => nodeName(tree, n, cls));
  return {
    size, taken: have, used: taken.size - inSet.size + larger, ahead, next: named(nextIds.map((n) => withSet(n, label(n)))), nextIds, first, sets: inSets,
    goals: goals.map((n) => Object.assign({ id: n, name: nodeName(tree, n, cls), points: dist.has(n) ? dist.get(n) : null }, setText(n) ? { set: setText(n) } : {})),
    links: links.map((n) => ({ id: n, name: nodeName(tree, n, cls) })), unlinked: open.filter((n) => kind(n) >= 0 && !dist.has(n)).length, jump, unknown,
    refund: named(refund.map((n) => nodeName(tree, n, cls))), refundIds: refund,
    off: named(off.map((n) => nodeName(tree, n, cls))), offIds: off,
    notables: mine(1), keystones: mine(2),
    guideIds: [...guide]
  };
}

// One line on the passives of the stage that have no way to the class start, '' with none. T: treeOf().
function linkText(T) {
  if (!T) return '';
  const one = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  return [
    T.links.length > 3 ? 'The guide tree has gaps in the tree data. ' + T.links.length + ' passives outside the guide close them.' : T.links.length ? 'The guide tree has a gap. Missing ' + (T.links.length === 1 ? 'link' : 'links') + ': ' + named(T.links.map((x) => x.name)).join(', ') + '.' : '',
    T.unlinked ? one(T.unlinked, 'passive of the guide has', 'passives of the guide have') + ' no link to the class start in the tree data.' + (T.jump ? ' The jewel ' + T.jump + ' of the guide gives passives without a link.' : '') : '',
    T.unknown ? one(T.unknown, 'passive of the guide is', 'passives of the guide are') + ' not in the tree data.' : ''
  ].filter(Boolean).join(' ');
}
// The weapon set points a character has: two for each quest that gives them (data/quests.json). From CAMPAIGN_LEVEL on every quest counts that is not taken off.
// quests: every quest with a reward, those no guide lists too. The log of 2026-12-21 shows QUEST_POINTS at the end, so the figure ends there.
const weaponPoints = (quests, level) => Math.min(QUEST_POINTS, 2 * questRows(quests, level >= CAMPAIGN_LEVEL).filter((q) => /Weapon Set Passive/.test(q.reward)).length);
// The ascendancy notables of a stage: [{ name, id }]. The names of the guide first, then the notables of its node ids (tree.asc) that have no name there.
// Names are compared without case and signs.
function ascOf(tree, build, ph) {
  const names = (ph && ph.ascendancy) || [], T = tree && tree.asc && tree.asc[build.ascendancy], out = names.map((name) => ({ name, id: null })), low = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!T) return out;
  for (const id of (ph.tree && ph.tree.asc) || []) {
    const n = T.nodes[id];
    if (!n || n[2] !== 1) continue;
    const had = out.find((x) => low(x.name) === low(n[3]));
    if (had) had.id = +id; else out.push({ name: n[3], id: +id });
  }
  return out;
}

// The plan of a tree that src/routeCheck.js checked (planTree). null when no route fits the character, or its open steps cannot be followed. With no point to spend
// now the next one is the first later step. Its pay text names the level. d: the data of the tree page, for the atlas.
// { done, next: { id, name, pay, check, brief, ask, effect, refund }, steps: [{ id, name, pay }], refund: [{ id, name, why, at, lose }], refundIds, off: [name], offIds, atlas, nodes }
//   done   every step of the route is taken. next then has no id, and its name says so
//   check   what to check before the refund that pays for the point. brief: the same in one line
//   hold   why a node stays that the plan of the file refunds for the point, '' without one (treeMaps.fitRoutes)
//   pay    where the point comes from: a refund or a level. check: what to read in the game before the refund
//   ask    a gate of the point that is not proven, '' without one
//   effect the expected effect as the route file names it, or the estimate of a plan of the page. short: the same in a few words, or ''. refund: the id of the refund that pays, or ''
//   steps  every planned point that is not taken, in order. The first one is next
//   points { used, total } of the character: every taken node, and the points from levels and quests. null without a level
//   refund in the order of the steps they pay for. name: the node in a few words, at: the step, lose: what the refund takes
//   nodes  the taken nodes of the plan that the user can set: nodesOf()
//   atlas  atlasOf(d)
// own: { refunds: the refunds of the route before the choices of the user, attr: { id: 's' | 'd' | 'i' } the typed attributes, pins: [ids] }
function routeOf(t, d, own) {
  if (!t || t.noRoute) return null;
  const open = t.nodes.filter((n) => n.p && !n.t), ids = (list) => list.map((n) => n.id), x = t.next && t.next.id ? t.next : open.filter((n) => n.st === 'later').sort((a, b) => a.p - b.p)[0], R = t.route || {};
  if (!x && (open.length || !Array.isArray(R.steps))) return null;
  const steps = t.nodes.filter((n) => n.p && !n.t).sort((a, b) => (x ? (b.id === x.id) - (a.id === x.id) : 0) || a.p - b.p);
  const refund = t.nodes.filter((n) => n.t && n.rf), off = t.nodes.filter((n) => n.st === 'off');
  const gate = x && x.ask ? (t.nodes.find((n) => n.id === x.id) || {}).u || '' : '', P = (t.rules || {}).points;
  const step = x && [...(R.steps || []), ...((R.alt || {}).steps || [])].find((s) => String(s.id) === String(x.id)), hold = (step && step.hold) || '', said = step ? step.effect || (/ Estimate: (.+)$/.exec(step.reason || '') || [])[1] || '' : '';
  const say = (s) => routeCheck.plain(s || '', (id) => t.nodes.filter((n) => String(n.id) === id)); // the pages show no node id
  const place = new Map(steps.map((n, i) => [String(n.id), i])), paid = (n) => (place.has(String(n.rp)) ? place.get(String(n.rp)) : FAR), nameOf = (id) => (steps.find((n) => String(n.id) === String(id)) || {}).n || '';
  return {
    done: !x, atlas: atlasOf(d), points: P && P.level ? { used: P.tracked, total: P.expected } : null,
    next: x ? { id: x.id, name: x.n, pay: say(x.pay), check: say(x.ck), brief: attrCheck.brief(say(x.ck)), ask: say(gate), effect: say(said), short: say(step && step.short), refund: x.by || '', hold: say(hold) } : { id: '', name: 'No point, the plan is complete', pay: '', check: '', brief: '', ask: '', effect: '', short: '', refund: '', hold: '' }, steps: steps.map((n) => ({ id: n.id, name: n.n, pay: say(n.pay) })),
    refund: refund.slice().sort((a, b) => paid(a) - paid(b)).map((n) => ({ id: n.id, name: say(n.rn || n.n), why: say(n.rw), at: nameOf(n.rp), lose: say(n.rl) })), refundIds: ids(refund), off: named(off.map((n) => n.n)), offIds: ids(off),
    nodes: nodesOf(t, own || {}, nameOf)
  };
}
// The route for a character that skips an item of the goals: "block 51% with Ox Idol, 45% without it" gives "block 45%". A figure that is known only
// with the item is left out. goals: gear.goals, ticks: player.endgame.
function withoutSkipped(route, goals, ticks) {
  const off = (goals || []).filter((g) => g.tick === 'Skip step' && g.buy && (ticks || {})['step:' + g.key]).map((g) => g.buy.replace(/[^\w ]/g, '.'));
  if (!route || !route.next || !off.length) return route;
  const fit = (s) => off.reduce((t, name) => t.replace(new RegExp('\\S+ with ' + name + ', (\\S+) without it', 'g'), '$1').replace(new RegExp(',? ?\\w+ [\\d.]+% with ' + name + '(?!\\w)', 'g'), ''), s || '');
  return Object.assign({}, route, { next: Object.assign({}, route.next, { effect: fit(route.next.effect), short: fit(route.next.short) }) });
}
// The taken nodes a route wants to refund, as the user can set them: [{ id, name, attribute, attr, keep, text, lines }]. The game log does not state the attribute of
// a node, so the user types it. attribute: the node has one. attr: the typed one, '' without. keep: the user keeps the node.
//   text   what the plan does with the node now. lines: what each attribute means, while none is typed
function nodesOf(t, { refunds, attr, pins }, nameOf) {
  const kept = new Set((pins || []).map(String)), bare = (s) => s.replace(/ \(\d+\)/g, ''), low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  return (refunds || []).map((r) => {
    const n = t.nodes.find((x) => String(x.id) === String(r.id));
    if (!n || !n.t) return null;
    const id = String(n.id), attribute = n.k === 'attribute', typed = (attribute && (attr || {})[id]) || '', keep = kept.has(id), W = r.when || {}, at = nameOf(n.rp), first = typed && (/^Set [^.]+ first\./.exec(n.ck || (t.nodes.find((x) => String(x.id) === String(n.rp)) || {}).ck || '') || [])[0];
    const stays = (n.w && /\bKeep it\./.test(n.w) ? n.w : (t.notes || []).find((s) => s.includes('(' + id + ')'))) || 'The node stays.';
    const said = (k) => (new RegExp(NAME[k] + ': ([^.]+)\\.').exec(W.ask || '') || [])[1] || (W[k] && !W[k].keep ? 'refund it' : '');
    return {
      id, name: r.short || n.n, attribute, attr: typed, keep, text: !keep && !typed ? '' : n.rf ? (first ? first + ' Then refund it' : 'Refund it') + (at ? '. It pays for ' + at : '') + '.' + (n.rl ? ' You lose ' + n.rl + '.' : '') : bare(stays).replace(/^You keep [^.]+\./, 'The plan keeps it.'),
      lines: attribute && !typed && !keep ? ['s', 'd', 'i'].filter(said).map((k) => NAME[k] + ': ' + low(said(k)).replace('keep the node and skip', 'keep it, skip') + '.') : []
    };
  }).filter(Boolean);
}
// The next node of the atlas trees, from the order of the tree page (d.order of treeOptimize.orderPage). A node that costs no point comes first, then a tree
// with free points the user typed, then the main tree. null without an order, and when the user typed that no tree has a free point.
// { id, name, tree, key: the key of the tree on the Atlas page, zero: true when it costs no point, free: the typed points or null, why }
function atlasOf(d) {
  const node = (r) => (((d.trees.find((t) => t.key === r.key) || {}).nodes || []).find((n) => n.id === r.next[0].id) || {});
  const open = ((d && d.order && d.order.trees) || []).filter((r) => r.next.length && !r.next[0].ask && (r.free === null || r.paid > 0 || node(r).z));
  const r = open.find((x) => node(x).z) || open.find((x) => x.paid > 0) || open.find((x) => x.key === 'atlas') || open[0];
  return r ? { id: r.next[0].id, name: r.next[0].n, tree: r.name, key: r.key, zero: !!node(r).z, free: r.free, why: node(r).w || '' } : null;
}

// ---------- gems ----------
const KIND = { skill: 'Skill gem', spirit: 'Spirit gem', support: 'Support gem' };
const FROM = { skill: 'Uncut Skill Gem', spirit: 'Uncut Spirit Gem', support: 'Uncut Support Gem' };
// as: what the guide uses the gem as, for a gem with no data.
const kindOf = (u, as) => (!u ? as : ['special', 'support', 'spirit'].find((k) => u[k]) || 'skill');
// The gem to cut for a skill that is bound to a monster: { gem: 'Bind Spectre', skill: 'Spectre', monster: the one the guide names, or '' }, else null.
// A build file can name the monster of a stage: phase.bound = [{ skill, monster, spirit, which: a sentence on the right one, at: the place }].
const bindOf = (name, u, ph) => { if (!u || !u.cutAs) return null; const b = gemData.boundOf(name), skill = b ? b.gem : gemData.nameOf(name, 'skill') || name, own = ((ph && ph.bound) || []).find((x) => x.skill === skill) || {}; return Object.assign({ gem: u.cutAs, skill }, own, { monster: (b && b.monster) || own.monster || '' }); };
// How a bound gem is made, and its Spirit: the cost depends on the monster. S: the Spirit of canUse.skillCheck, or null. of: the monster that figure counts for.
function bindText(x, S, of) {
  if (x.spirit) { const free = S ? S.free : null, off = free == null ? 0 : Math.max(0, x.spirit - free); S = { cost: x.spirit, free, off }; of = ''; }
  return 'Cut ' + x.gem + '. ' + (x.skill === 'Spectre' ? 'Use it on the corpse of ' + (x.monster || 'a monster') : 'Capture ' + (x.monster || 'a beast') + ' with it') + ': the gem becomes ' + x.skill + ' with that monster. ' + [x.at, x.which].filter(Boolean).map((t) => t + '. ').join('') +
    (x.monster ? '' : 'The guide names no monster for this stage. ') + (S ? 'It reserves ' + S.cost + ' Spirit' + (of ? ' with ' + of : '') + (S.free == null ? '.' : ', ' + S.free + ' free.') + (S.off ? ' Turn off ' + S.off + ' Spirit of other skills first.' : '') : 'It reserves Spirit.') + (x.monster ? '' : ' Another monster has another cost.');
}
// { rows: [{ skill, set, supports: [{ name, isNew, later, own }], level, isNew, locked, tag, own }], notes, options,
//   missing: [{ name, kind, from, level, later }], have, need, got: [name], usable: [name] }
//   later   level the gem can be used or found at, 0 when it can be used now
//   tag     'opt' a gem of a chosen variant, or a gem the goals of the build name (gearPlan.withGoalGems). 'swap' the gem the variant replaces
//   A gem of the goals is always in the list. It is not missing: the guide does not ask for it.
//   step    the open step of the goals for this skill (gear.goals), for the stage of the level: 'Rage III in the fifth socket, 4.4 Ex', or ''
//   type    the level of this skill is asked for: an attribute need or a step depends on it. A gem of such a step that is no skill of the stage gets a row
//   isNew   the stage before does not have the gem, and it is not in hand
//   inside  the gem or the item a skill sits in: it has a row of its own and the supports of its host
//   attr    the attribute of a gem, its colour in the game. have: it is in hand, a support: in this socket. cut: the level of the uncut gem, 0 for a gem with none
//   capacity  { str, dex, int: { need, have } }: the support gems of each colour, and how many the attributes allow (5 points each). have null: not known
//   into    the skills a gem to cut goes in
//   aim     the gem level for the level of the character (canUse.levelAim), null for a skill with no gem or from a later level. Another stage: for its first level
//   made    where a skill comes from that a Verisium Remnant makes, '' for every other one
//   own     the gem in hand: { level, quality, from: 'copy' or 'typed', at }, or null. level and quality are null when not known
//   holds   the skill gems that sit in this one: [{ name, attr, second, have, cut, later, fit }]. ideas: supports for sockets the stage leaves empty (src/supportPick.js)
// fit, state, lacks: what the character can use now (src/canUse.js), in the current stage. A gem with state 'no' waits for an attribute or for Spirit.
function gemsOf(o, at) {
  const { build: b, player: p } = o, idx = stageOf(o, at), ph = b.phases[idx], prev = engine.stageBeside(b, idx, -1);
  const info = b.gemInfo || {}, owned = p.gemsOwned || {}, lv = p.level;
  const before = guideParts.supportsOf(prev ? prev.gems : []), hosted = ph.hosted || {};
  const later = (g) => (info[g] && info[g].level > lv ? info[g].level : 0);
  const inHand = (g) => {
    const lvl = (p.gemLevels || {})[g] || null, c = (p.gemCopies || {})[g] || null, copy = !!c && (lvl == null || c.level === lvl);
    return !owned[g] && !lvl && !c ? null : { level: lvl, quality: c && c.quality != null ? c.quality : null, from: copy ? 'copy' : lvl ? 'typed' : '', at: copy ? c.at : null };
  };
  // The steps the user has done changed the supports of these skills.
  const ticks = p.endgame || {}, put = idx === stageOf(o) ? ((o.gear || {}).goals || []).filter((g) => g.puts && ticks['step:' + g.key]) : [];
  // A skill with sockets of its own that sits in another gem too has two rows. The last one without supports is the one in the other gem.
  const housed = (skill) => { const at = ph.gems.map((r, i) => (r[0] === skill ? i : -1)).filter((i) => i >= 0), bare = at.filter((i) => !(ph.gems[i][1] || []).length); return !hosted[skill] ? -1 : bare.length ? bare[bare.length - 1] : at[at.length - 1]; };
  const gone = (skill, support) => put.some((x) => x.skill === skill && x.puts.instead === support); // a done step took this support out
  let gems = ph.gems.map(([skill, sups, set], i) => Object.assign({ skill, sups: (sups || []).filter((name) => !gone(skill, name)), set, tag: '' }, housed(skill) === i ? { inside: hosted[skill] } : {}));
  const notes = [], options = [], extra = [];
  for (const [key, opt] of Object.entries(b.optional || {})) {
    if (opt.goal) {
      const s = opt.steps.find((x) => x.from <= ph.max);
      if (s) { extra.push({ skill: s.gem[0], sups: [], set: '', tag: 'opt' }); notes.push(opt.note); }
      continue;
    }
    const on = !!(p.variants || {})[key];
    options.push({ key, label: opt.label, on });
    if (!on) continue;
    const step = opt.steps.filter((x) => x.from <= ph.max).pop();
    if (!step) { notes.push(opt.label + ' starts at level ' + opt.steps[0].from + '.'); continue; }
    gems.push({ skill: step.gem[0], sups: step.gem[1] || [], set: '', tag: 'opt' });
    if (opt.replaces) gems = gems.map((g) => (g.skill === opt.replaces ? Object.assign({}, g, { tag: 'swap' }) : g));
    if (opt.note) notes.push(opt.note);
  }
  const either = new Set(Object.values(b.optional || {}).filter((x) => x.goal && x.replaces).map((x) => x.replaces)), open = new Set(Object.values(((o.gear || {}).needs || {}).needOpen || {}).filter(Boolean).flatMap((x) => x.gems));
  const laterIn = (g, name) => Math.max(later(name), later(g.skill)); // a support waits for its skill
  const cutOf = (name) => (info[name] && !info[name].special ? info[name].tier || info[name].level || 0 : 0);
  const rows = gems.concat(extra).map((g) => {
    const was = before.get(g.skill), u = info[g.skill];
    return Object.assign({
      skill: g.skill, set: String(g.set || '').replace(/^(?:set)?(?=\d)/, 'Set '), tag: g.tag, isNew: !!prev && !was && !g.tag && !owned[g.skill], step: '', type: g.tag === 'opt' || either.has(g.skill) || open.has(g.skill),
      level: u && u.level > 1 ? u.level : 0, locked: !!later(g.skill), own: inHand(g.skill), attr: gemData.attrOf(g.skill, 'skill'), have: !!owned[g.skill] || !!inHand(g.skill), other: ((p.socketsSeen || {})[g.skill] || {}).other || [], gone: (ph.gone || []).filter(([s]) => s === g.skill).map(([, name, now]) => ({ name, now: now || '', cut: now ? cutOf(now) : 0 })), cut: cutOf(g.skill), from: FROM[kindOf(u, 'skill')] || '', made: u && u.special && gemSource.placeOf(g.skill) ? gemSource.textOf(gemSource.placeOf(g.skill)) : '', bind: bindOf(g.skill, u, ph),
      supports: g.sups.map((name) => ({ name, isNew: !!was && !was.has(name) && !owned[name], later: laterIn(g, name), own: inHand(name), attr: gemData.attrOf(name, 'support'), have: guideParts.inSocket(p, g.skill, name), cut: cutOf(name) }))
        .concat(put.filter((x) => x.skill === g.skill && !g.sups.includes(x.puts.name)).map((x) => ({ name: x.puts.name, isNew: false, later: 0, own: inHand(x.puts.name), attr: gemData.attrOf(x.puts.name, 'support'), have: true, cut: cutOf(x.puts.name) })))
    }, g.inside ? { inside: g.inside } : {});
  });
  if (idx === stageOf(o)) for (const g of openGoals(o)) {
    if (!g.skill) continue;
    let r = rows.find((x) => x.skill === g.skill);
    const home = r ? null : rows.find((x) => x.supports.some((s) => s.name === g.skill));
    if (!r && home) rows.splice(rows.indexOf(home) + 1, 0, r = { skill: g.skill, set: '', tag: '', inside: home.skill, isNew: false, level: 0, locked: false, own: inHand(g.skill), attr: gemData.attrOf(g.skill, 'skill'), have: !!owned[g.skill], cut: 0, supports: [], step: '', type: true });
    if (r) Object.assign(r, { step: g.text.replace(' of ' + g.skill, '').replace(' in ' + g.skill, '').replace(g.skill + ' at ', '') + (g.puts && g.puts.instead && !/ in place of /.test(g.text) && r.supports.some((s) => s.name === g.puts.instead) ? ' (guide: ' + g.puts.instead + ')' : '') + ', ' + g.short, type: r.type || !!g.gem });
  }
  const needs = (o.gear || {}).needs || null, H = idx === stageOf(o) && needs ? canUse.haveOf({ needs, level: lv, cap: p.supportCap, owned: rows.filter((r) => r.have).map((r) => r.skill), marked: marksOf(rows), stale: gearBehind(p) }) : null;
  if (H) {
    const main = ledger.mainSkill(b, ph);
    for (const r of rows) {
      const gate = sourceOf(o, H, r.skill) || (r.inside && sourceOf(o, H, r.inside)) || null;
      if (!r.have && !r.locked && !(info[r.skill] || {}).special) r.fit = canUse.skillCheck(H, { name: r.skill, level: r.cut || 1 });
      if (gate && (!r.fit || r.fit.state !== 'no')) r.fit = Object.assign({ lacks: [] }, r.fit, gate);
    }
    const plan = canUse.supportPlan(H, rows.map((r) => ({ skill: r.skill, have: r.have, main: r.skill === main, gate: r.fit && r.fit.state !== 'yes' ? r.fit : null, supports: r.supports })));
    rows.forEach((r, i) => r.supports.forEach((s, j) => { const x = plan.get(i + '|' + j); if (x) s.fit = x; }));
  }
  for (const r of rows) r.aim = (info[r.skill] || {}).special || (r.locked && idx === stageOf(o)) ? null : canUse.levelAim(r.skill, idx === stageOf(o) ? lv : Math.max(ph.min || 1, 1), H);
  for (const r of rows) if (r.bind && !r.have) r.bind.text = bindText(r.bind, (r.fit && r.fit.spirit) || null, r.bind.monster || ((H && H.C && H.C.profile) || {}).minion || '');
  const placed = (skill, name) => !!(p.gemsIn || {})[skill + '|' + name], ideas = supportPick.ideasOf({ build: b, idx, level: idx === stageOf(o) ? lv : Math.max(ph.min || 1, 1), rows, H, marked: placed });
  // second: the skill has a gem with supports of its own too, so the one in this gem is another gem with a mark of its own.
  const canUseSecond = (x) => (H && !(info[x.skill] || {}).special ? canUse.skillCheck(H, { name: x.skill, level: x.cut || 1 }) : null);
  rows.forEach((r, i) => {
    r.ideas = ideas.get(i) || [];
    r.holds = r.inside ? [] : rows.filter((x) => x.inside === r.skill && x !== r).map((x) => { const second = rows.some((y) => y.skill === x.skill && !y.inside); return { name: x.skill, attr: x.attr, second, have: second ? placed(r.skill, x.skill) : x.have, cut: x.cut, made: x.made, later: x.locked ? x.level : 0, fit: second && x.have ? canUseSecond(x) : x.fit || null }; });
  });
  // The state of a support gem in a skill of this stage.
  const fitIn = (skill, name) => { for (const r of rows) { const s = r.skill === skill && r.supports.find((x) => x.name === name); if (s && s.fit) return s.fit; } return null; };
  const seen = new Set(), groups = { skill: [], spirit: [], support: [], special: [] };
  for (const g of gems) for (const name of [g.skill].concat(g.sups)) {
    if (seen.has(name)) continue;
    seen.add(name);
    const u = info[name], kind = kindOf(u, gems.some((x) => x.skill === name) ? 'skill' : 'support');
    const homes = kind === 'support' ? gems.filter((x) => x.sups.includes(name) && !guideParts.inSocket(p, x.skill, name)) : [], wait = homes.map((x) => laterIn(x, name)), first = homes.filter((x, k) => wait[k] === Math.min(...wait));
    const g = { name, kind, type: KIND[kind] || '', from: FROM[kind] || '', cutAs: (u && u.cutAs) || '', level: u ? u.tier || u.level || 0 : 0, later: homes.length ? Math.min(...wait) : later(name), into: homes.length ? first.concat(homes.filter((x) => !first.includes(x))).map((x) => x.skill) : kind === 'support' ? [] : hosted[name] ? [hosted[name]] : [] };
    if (H && !g.later) {
      if (homes.length) {
        const spots = first.map((x) => ({ skill: x.skill, fit: fitIn(x.skill, name) || { state: 'yes' } })), no = spots.filter((x) => x.fit.state === 'no'), lack = no.find((x) => x.fit.key), via = no.find((x) => x.fit.via);
        Object.assign(g, { state: ['yes', 'maybe', 'no'].find((s) => spots.some((x) => x.fit.state === s)), ready: spots.filter((x) => x.fit.state !== 'no').map((x) => x.skill), held: no.map((x) => x.skill), check: (spots.find((x) => x.fit.state === 'maybe') || {}).fit || null, lacks: lack ? [lack.fit] : [], via: !lack && via ? via.fit.via : '' });
        if (g.check && !g.check.key) g.via = g.check.via;
        g.into = g.ready.concat(g.held, g.into.filter((s) => !first.some((x) => x.skill === s)));
      } else { const r = rows.find((x) => x.skill === name && x.fit); if (r) Object.assign(g, { state: r.fit.state, lacks: r.fit.lacks, top: r.fit.top, needs: r.fit.needs, spirit: r.fit.spirit || null, via: r.fit.via || '' }); }
    }
    groups[kind].push(g);
  }
  groups.support.sort((x, y) => x.level - y.level);
  const cut = groups.skill.concat(groups.spirit, groups.support);
  // A skill that sits in another gem and has sockets of its own is two gems.
  for (const [skill, l] of gemSpots(ph)) if (l.length > 1) { const g = cut.find((x) => x.name === skill); if (g) g.copies = l.length + ' gems: ' + l.map((x) => (x.host ? 'one in ' + x.host : 'one with its own supports')).reverse().join(', '); }
  const done = (g) => !!owned[g.name] && !(g.kind === 'support' && g.into.length), missing = cut.filter((g) => !done(g));
  const points = ((((o.gear || {}).needs || {}).attrs) || {}).have || {}, capacity = {};
  for (const k of ['str', 'dex', 'int']) {
    const s = H && H.attrs ? H.supports[k] : null; // the range of a total that is not known
    capacity[k] = Object.assign({ need: rows.reduce((n, r) => n + r.supports.filter((x) => x.attr === k).length, 0), have: s ? (s.low === s.high ? s.low : null) : points[k] == null ? null : Math.floor(points[k] / 5) }, s && s.low !== s.high ? { low: s.low, high: s.high } : null);
  }
  return {
    rows, notes, options, missing, capacity, special: groups.special.map((g) => g.name), buy: buyOf(gems, rows, groups.special, idx === stageOf(o) ? lv : Math.max(ph.min || 1, lv)),
    have: cut.length - missing.length, need: cut.length, got: cut.filter(done).map((g) => g.name),
    usable: missing.filter((g) => !g.later && g.state !== 'no').map((g) => g.name)
  };
}
// The gems of a stage that no uncut gem gives and that are not placed, supports and runic skills. into is empty for a skill with a box of its own: [{ name, into: [skills], later, place (gemSource.placeOf), until: { skill: support } }].
// until: a support from an uncut gem for the same socket, for the time without the Lineage support. later: its character level, 0 when it is reached.
function buyOf(gems, rows, special, level) {
  return special.map((g) => {
    const into = gems.filter((x) => x.sups.includes(g.name) && !rows.some((r) => r.skill === x.skill && r.supports.some((s) => s.name === g.name && s.have))), row = rows.find((r) => r.skill === g.name && r.made && !r.have), place = into.length || row ? gemSource.placeOf(g.name) : null;
    if (!place) return null;
    if (row && !into.length) return { name: g.name, into: row.inside ? [row.inside] : [], later: 0, place, until: {} };
    const until = Object.fromEntries(into.map((x) => [x.skill, gemSource.standIn(g.name, x.skill, x.sups, level)]).filter(([, n]) => n));
    return { name: g.name, into: into.map((x) => x.skill), later: place.level > level ? place.level : 0, place, until };
  }).filter(Boolean);
}
// A skill that no uncut gem gives: { state, via } while the character does not have it, else null. An ascendancy skill waits for the notable that grants it.
// The skill of an item is 'maybe' while no saved item has it: the saved gear can be older than the worn one.
function sourceOf(o, H, skill) {
  const k = gemData.skillOf(skill) || {}, p = o.player;
  if (k.from === 'passive tree' && (k.ascendancy || []).length) {
    const from = ascPlan.granterOf(o.tree, o.build.ascendancy, skill);
    return !(p.taken || []).length || (from ? ascPlan.hasSkill(o, skill) : (p.ascTaken || []).length) ? null : { state: 'no', via: skill + ': ' + (from ? from.name + ' of the ascendancy gives it' : 'it comes from the ascendancy') };
  }
  return k.from === 'item' && H.C && Object.keys(H.C.equipped || {}).length && !ledger.isGranted(H.C, skill) ? { state: 'maybe', via: 'No saved item grants ' + skill } : null;
}
// True when the saved worn items are not the ones the character wears: an old copy, or the last scan found figures that they do not give.
const gearBehind = (p) => ((p.worn || {}).slots || []).some((x) => x.name && x.state === 'old') || ((p.sheet || {}).refused || []).some((t) => /no split of the attribute passives/.test(t));
// The support gems in the sockets of the skills in hand, for each attribute.
function marksOf(rows) {
  const n = { str: 0, dex: 0, int: 0 };
  for (const r of rows) if (r.have) for (const s of r.supports) if (s.have && s.attr in n) n[s.attr]++;
  return n;
}
// The gems of a stage: skill -> [{ host, sups }], one entry for each other gem it sits in and one for sockets of its own ('' as host). Rows for two weapon sets count together.
function gemSpots(ph) {
  const m = new Map(), hosted = ph.hosted || {}, last = new Map(ph.gems.map(([skill, sups], i) => [skill + ((sups || []).length ? '' : '|bare'), i]));
  ph.gems.forEach(([skill, sups], i) => {
    const two = ph.gems.filter(([n]) => n === skill).length > 1, host = hosted[skill] && (!two || last.get(skill + '|bare') === i || (!last.has(skill + '|bare') && last.get(skill) === i)) ? hosted[skill] : '';
    if (!m.has(skill)) m.set(skill, []);
    let e = m.get(skill).find((x) => x.host === host);
    if (!e) m.get(skill).push(e = { host, sups: [] });
    for (const s of sups || []) if (!e.sups.includes(s)) e.sups.push(s);
  });
  return m;
}
// What the next stage changes: [{ text, note }].
function nextStage(o, at) {
  const { build: b, player: p } = o, idx = stageOf(o, at), ph = b.phases[idx], nx = engine.stageBeside(b, idx);
  if (!nx) return null;
  const now = gemSpots(ph), then = gemSpots(nx), rows = [], home = (x) => (x.host ? 'In ' + x.host : '');
  for (const [skill, want] of then) {
    // The gem at the same place first: in the same other gem, or in sockets of its own. One gem in both stages is the same gem at another place.
    const have = (now.get(skill) || []).slice(), take = (f) => { const i = have.findIndex(f); return i < 0 ? null : have.splice(i, 1)[0]; }, pairs = want.map((x) => [x, take((y) => y.host === x.host)]);
    if (want.length === 1 && !pairs[0][1]) pairs[0][1] = take(() => true);
    for (const [x, y] of pairs) {
      if (!y) { rows.push({ text: (now.has(skill) ? 'Add a second ' : 'Add ') + skill, note: x.sups.join(', ') || home(x) }); continue; }
      const add = x.sups.filter((s) => !y.sups.includes(s)), drop = y.sups.filter((s) => !x.sups.includes(s)), move = x.host === y.host ? '' : x.host ? 'Put it in ' + x.host : 'Take it out of ' + y.host;
      if (add.length || drop.length || move) rows.push({ text: skill + (want.length > 1 && x.host ? ' in ' + x.host : ''), note: [move, add.length ? 'Add ' + add.join(', ') : '', drop.length ? 'Remove ' + drop.join(', ') : ''].filter(Boolean).join('. ') });
    }
    for (const y of have) rows.push({ text: 'Remove the second ' + skill, note: y.host ? 'The one in ' + y.host : 'The one with its own supports' });
  }
  for (const skill of now.keys()) if (!then.has(skill)) rows.push({ text: 'Remove ' + skill, note: '' });
  const asc = (nx.ascendancy || []).filter((name) => !(ph.ascendancy || []).includes(name));
  if (asc.length) rows.push({ text: 'Ascendancy', note: asc.join(', ') });
  const sets = guideParts.setChange(ph, nx);
  if (sets) rows.push({ text: 'Weapon sets', note: sets });
  return { name: nx.name, level: nx.min, inLevels: Math.max(0, nx.min - p.level), rows };
}

// ---------- gear of a stage ----------
// The guide's items of one stage: [{ slot, label, want: [text] }]. "U:" marks a unique, "!" a modifier the build needs.
const SLOTS = ['weapon', 'offhand', 'weapon3', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring', 'jewel']; // the order of the rows
// A stage with a list of items gives a row for each item, with the fields item and unique.
function guideGear(b, idx) {
  const gear = (b.phases[idx] || {}).gear || {}, items = guideParts.stageItems(b.phases[idx]);
  if (items) return items;
  return Object.keys(gear).sort((x, y) => SLOTS.indexOf(x) - SLOTS.indexOf(y))
    .map((slot) => ({ slot, label: (engine.SLOT_LABEL || {})[slot] || slot, want: (gear[slot] || []).map((m) => String(m).replace(/^(U:|!)/, '')) }));
}

// ---------- resistances and attributes ----------
// { fire, cold, lightning, chaos, from: 'panel' | 'estimate', stale, penalty, quests, low: [element] } or null
function resOf(o) {
  const N = (o.gear && o.gear.needs) || {};
  if (!N.res) return null;
  const v = N.res, R = o.res || {}, sum = (x) => ELE.reduce((s, k) => s + ((x || {})[k] || 0), 0);
  return {
    fire: Math.round(v.fire || 0), cold: Math.round(v.cold || 0), lightning: Math.round(v.lightning || 0), chaos: Math.round(v.chaos || 0),
    from: N.resFrom || 'estimate', stale: !!N.resStale, penalty: R.penalty || 0, quests: sum(R.quest),
    low: ELE.filter((k) => (v[k] || 0) < CAP).sort((x, y) => v[x] - v[y])
  };
}
// { str: { have, need, short, why, low, high }, dex, int, from, known, use, open } or null
//   known false: the attribute of a taken passive is not known. low to high is the range, have an assumption with use passives for each
//   attribute. short: the highest total is under the need. open: passives with no known attribute
function attrsOf(o) {
  const N = (o.gear && o.gear.needs) || {};
  if (!N.attrs || !N.attrs.have) return null;
  const known = N.attrs.known !== false, flex = known ? (N.attrs.flex || 0) * 5 : 0, out = { from: N.attrFrom || 'estimate', known, use: N.attrs.use || null, open: N.attrs.open || 0 };
  for (const k of ATTR) {
    const have = Math.round(N.attrs.have[k] || 0), need = Math.round((N.attrs.all || N.attrs.need || {})[k] || 0);
    const low = known ? have : Math.round(N.attrs.low[k]), high = known ? have + flex : Math.round(N.attrs.high[k]);
    out[k] = { have, need, gems: Math.round((N.attrs.need || {})[k] || 0), short: high < need, why: (N.needWhy || {})[k] || '', low, high };
  }
  return out;
}

// ---------- flasks ----------
// The charms and flasks of the guide for the stage of the character (flaskPlan.guideRows).
const guideFlasks = (o) => { const g = o.flaskPlan && o.flaskPlan.guide; return (g && g[g.live]) || []; };
// The flask step: a flask of the guide that is not worn. For a kind the guide does not name, or from a later level: a worn flask with an older base, or the newest base while no
// flask is saved. A worn flask with a newer base than the one of the guide stays. null: nothing to do.
// { names, note, level }   level: the user can tick the step off for this base level. 0: it ends when the new base is worn
function flaskStep(o) {
  const rows = (o.flaskPlan && o.flaskPlan.rows) || [], old = [], open = [], own = guideFlasks(o).filter((r) => r.kind !== 'charm' && !r.later), levelOf = (name) => (BASES.find((b) => b.name === name) || {}).level || 0;
  const rowOf = (kind) => rows.find((r) => r.slot === kind && r.name), want = own.filter((r) => r.state !== 'worn' && (r.unique || (rowOf(r.kind) && levelOf(rowOf(r.kind).base) < levelOf(r.base))));
  for (const kind of ['life', 'mana']) {
    const g = own.find((r) => r.kind === kind), best = !g ? bestBase(kind, o.player.level) : g.unique ? null : { name: g.name, level: levelOf(g.base) }, row = rowOf(kind);
    if (!best) continue;
    if (row) { if (!g && row.steps.some((s) => s.kind === 'base')) old.push({ name: best.name, worn: row.base }); }
    else if (best.level > 1 && best.level > (o.player.flaskAck || 0)) open.push(best);
  }
  if (want.length) return { names: want.concat(old, open).map((x) => x.name), note: line(want.length === 1 ? want[0].name + ' is in the guide' : 'Flasks of the guide', want.some((r) => r.now) && 'Worn: ' + want.map((r) => r.now).filter(Boolean).join(', ')), level: 0 };
  if (old.length) return { names: old.map((x) => x.name), note: 'Worn: ' + old.map((x) => x.worn).join(', '), level: 0 };
  return open.length ? { names: open.map((x) => x.name), note: 'Newest base for level ' + o.player.level, level: Math.max(...open.map((x) => x.level)) } : null;
}

// The charms of the guide to wear: { names, note }, as many as the character has slots for. null: nothing to do, or no slot is known.
function charmStep(o) {
  const all = guideFlasks(o).filter((r) => r.kind === 'charm'), slots = ((o.flaskPlan || {}).slots || {}).total || 0, room = slots - all.filter((r) => r.state === 'worn').length, want = all.filter((r) => r.state !== 'worn' && !r.later);
  if (room <= 0 || !want.length) return null;
  return { names: want.slice(0, room).map((r) => r.name), note: line(slots < all.length ? 'The guide has ' + count(all.length, 'charm') + ', the character ' + count(slots, 'charm slot') : 'Charms of the guide') };
}
// The jewels of the guide for the sockets that are taken, and its anointment: { jewel: { name, lines, more }, anoint: { names, now, known } }. null for what is done or not in the guide.
// taken: a guide without the socket of a jewel counts as one with a taken socket.
function jewelStep(o) {
  const g = o.gear && o.gear.guide, G = (g && g[g.live]) || {}, open = (G.jewels || []).filter((j) => j.state !== 'worn' && j.socket !== 'open' && j.socket !== 'none'), A = G.anoint;
  return {
    jewel: open.length ? { name: open[0].name, lines: open[0].lines, more: open.length - 1 } : null,
    anoint: A && A.state !== 'worn' ? { names: A.want.map((w) => w.name), now: A.now, known: A.state !== 'unknown' } : null
  };
}

// ---------- checklist ----------
// { title, done, total, rows: [{ key, act, text, note, done }], note }
//   act   the action that ticks the row, '' for a row that is checked by the program
//   step  a next step with this tag covers the row
function checksOf(o) {
  return o.player.level >= ENDGAME ? endgame(o) : rewards(o);
}
function endgame(o) {
  const ticks = o.player.endgame || {}, rows = (o.gear && o.gear.rows) || [], R = resOf(o);
  const auto = (text, done, note, step) => ({ key: '', act: '', text, note: done ? '' : note || '', done: !!done, step: step || '' });
  const hand = (key, text) => ({ key, act: 'egTick', text, note: '', done: !!ticks[key] });
  const under = rows.filter((g) => !g.keep && (g.empty || (g.grade != null && g.grade < 70))); // a piece the goals keep is no piece to change
  const off = ((o.gear && o.gear.goals) || []).filter((g) => ticks['step:' + g.key]).map((g) => hand('step:' + g.key, g.text)); // steps the user took off the list
  const list = [
    hand('maps', 'Reach the map device and run the first Waystones'),
    auto('Fire, cold and lightning resistance at 75%', R && !R.low.length, R && R.low.length ? NAME[R.low[0]] + ' ' + R[R.low[0]] + '%' : 'No figures yet', 'Resistance'),
    auto('Chaos resistance at 0% or more', R && R.chaos >= 0, R ? 'Chaos ' + R.chaos + '%' : 'No figures yet'),
    auto('Last stage of the guide', !engine.stageBeside(o.build, stageOf(o)) || (!!o.build.phases[stageOf(o)].older && !engine.stageBeside(o.build, o.build.phases.indexOf(engine.stageBeside(o.build, stageOf(o))))), 'Stage: ' + o.build.phases[stageOf(o)].name),
    auto('Worn items at 70% of the guide or more', rows.length && !under.length, !rows.length ? 'No worn item saved' : 'Open: ' + [[under.filter((g) => !g.empty), ''], [under.filter((g) => g.empty), ' (not saved)']].filter(([l]) => l.length).map(([l, why]) => l.map((g) => g.label).join(', ') + why).join(', '), 'Upgrade'),
    Object.assign(hand('trials', 'Third and fourth ascendancy trial, 8 points'), (ascPlan.planOf(o, stageOf(o)) || {}).used >= ascPlan.MOST ? { key: '', act: '', done: true } : null),
    hand('atlas', 'Atlas passive points spent'),
    hand('t5', 'Waystones tier 1 to 5'),
    hand('t10', 'Waystones tier 6 to 10'),
    hand('t15', 'Waystones tier 11 to 15'),
    hand('t16', 'Tier 16 Waystones, pinnacle boss')
  ].concat(off);
  return { title: 'Endgame checklist', rows: list, done: list.filter((x) => x.done).length, total: list.length, note: '' };
}
// The rewards of the act the character is in: the act of the zone, or the first act with an open reward.
function rewards(o) {
  const all = o.quests || [], at = String((o.zone && o.zone.zone) || '').toLowerCase();
  const here = at && all.find((q) => String(q.area).toLowerCase() === at);
  const act = (here || all.find((q) => !q.done) || all[all.length - 1] || {}).act || '';
  const list = all.filter((q) => act && q.act === act);
  const got = all.filter((q) => q.done), spirit = got.reduce((n, q) => n + +((/\+(\d+) to Spirit/.exec(q.reward) || [])[1] || 0), 0);
  const points = weaponPoints(all, 0);
  return {
    title: 'Quest rewards' + (act ? ', ' + act : ''), done: got.length, total: all.length,
    rows: list.map((q) => ({ key: q.key, act: 'quest', text: q.area + ': ' + q.name, note: q.reward, done: q.done, here: q === here })),
    note: spirit || points ? [spirit ? spirit + ' Spirit' : '', points ? points + ' weapon set points' : ''].filter(Boolean).join(', ') + ' earned' : ''
  };
}

// The unspent points of the last scan of the tree screen, with what the log shows since: a taken node takes one, a level
// gives one. s: { unspent, weapon, at, taken, level }, taken and level at the scan. taken, level: now.
function openPoints(s, taken, level) {
  if (!s) return null;
  const left = (s.unspent || 0) - (s.taken == null ? 0 : taken - s.taken) + (s.level == null ? 0 : level - s.level);
  // Past the unspent points a node was paid with a weapon set point.
  return Object.assign({}, s, { unspent: Math.max(0, left), weapon: s.weapon == null ? s.weapon : Math.max(0, s.weapon + Math.min(0, left)), taken, level });
}

// ---------- next steps ----------
const line = (...parts) => parts.filter(Boolean).map((t) => String(t).replace(/\.$/, '')).join('. ');
// The steps of the goals that are open: not ticked, not for a ticked step, and with no gem that has its level.
function openGoals(o) {
  const ticks = o.player.endgame || {}, levels = o.player.gemLevels || {};
  return ((o.gear && o.gear.goals) || []).filter((g) => g.key !== 'passive' && g.key !== 'atlas' && !ticks['step:' + g.key] && !(g.serves && ticks['step:' + g.serves]) && !(g.gem && levels[g.gem] >= g.level));
}
// What the attributes and the Spirit say about a gem of the list that can be cut.
function useText(g) {
  const S = g.spirit, c = g.check, list = g.state !== 'maybe' || g.via ? [] : c ? [canUse.NAME[c.key] + ' ' + c.need] : Object.entries(g.needs || {}).map(([k, n]) => canUse.NAME[k] + ' ' + n);
  return line(g.via, S && 'Reserves ' + S.cost + ' Spirit, ' + S.free + ' free' + (S.off ? '. Turn off ' + S.off + ' Spirit of other skills first' : ''), list.length && 'Needs ' + list.join(' and ') + '. The total is not known: scan the character panel');
}
// The gold for a refund: the figure of the character level, or of the nearest level under it.
const goldText = (gold, level) => { const at = Object.keys(gold || {}).map(Number).filter((l) => l <= level).pop(); return at ? gold[at].toLocaleString('en-US') + ' gold' + (at < level ? ' at level ' + at : '') : 'gold not measured'; };
// In the campaign the gems, the passives and the quests come before a search on the trade site. The gem of the main skill comes first.
const pointText = (s) => (s.points[0] === s.points[1] ? 'Point ' + s.points[0] : 'Points ' + s.points[0] + ' and ' + s.points[1]);
const EARLY = { main: 74, resistance: 49, upgrade: 48, save: 47, piece: 46 };
function stepsOf(o) {
  const { build: b, player: p } = o, now = o.now || Date.now(), idx = stageOf(o), ph = b.phases[idx], early = p.level < ENDGAME;
  const out = [];
  const add = (rank, tag, text, more) => {
    const s = Object.assign({ rank, tag, kind: 'info', text, note: '', buy: '', cost: '', short: '', gain: '', needs: '', info: null, page: 'build', sub: 'character', trade: null, idx: 0, act: null }, more);
    for (const k of ['cost', 'gain', 'needs']) s[k] = upper(s[k]); // each stands alone on Home and in the open step
    out.push(s);
  };
  const gear = o.gear || {}, rows = gear.rows || [], order = ((gear.plan && gear.plan.order) || []).filter((x) => !x.keep), goals = gear.goals || [], plan = gear.plan || {};
  const keeps = (name) => !!name && rows.some((g) => g.keep && g.name === name);

  const it = o.item, r = it && it.result;
  if (r && now - it.at < ITEM_FOR && !r.isWorn && (['upgrade', 'unique'].includes(r.verdict) || r.wait) && (!keeps(r.against) || r.against === it.name)) {
    // place: where the button saves the item. Without one the user picks a ring or a charm on the page.
    if ((r.cannot || []).length) add(47, 'Gear', 'Keep ' + it.name + ' for later', { note: line(canUse.lackText(r.cannot), ...r.cannot.map(canUse.wayText)), sub: r.flask ? 'flasks' : 'gear' });
    else add(100, 'Gear', 'Wear ' + it.name, { note: (r.slotLabel || r.slot) + (r.pctEq != null ? ', ' + r.pctEq + '% over ' + (r.against || 'the worn item') : ''), sub: r.flask ? 'flasks' : 'gear', act: r.place ? { type: 'equip', label: 'Save as worn', slot: r.place } : undefined });
  }
  const z = o.zone;
  if (z) {
    const open = (z.quests || []).filter((q) => !q.done), danger = z.deathsHere >= 2;
    if (open.length || danger) {
      add(open.length ? 88 : 40, 'Zone', z.zone + ': ' + (open.length ? open.map((q) => q.name).join(', ') : count(z.deathsHere, 'death') + ' here'), {
        kind: danger ? 'warn' : 'info', note: [open.length ? open.map((q) => q.reward).join(', ') : '', open.length && danger ? count(z.deathsHere, 'death') + ' here' : ''].filter(Boolean).join('. '),
        act: open.length === 1 && open[0].key ? { type: 'quest', key: open[0].key, label: 'Done' } : null
      });
    }
  }
  // With a route its next point names the refund that pays for it.
  // The tree of another class: nothing of the guide fits the character.
  const other = otherClass(o.tree, b.className, p.taken);
  if (other.length) add(95, 'Build', 'This build is for ' + b.className, { kind: 'warn', note: 'The passives of the character start at ' + other.join(' or ') + '. Pick the build in Settings' });
  // The stage has its main weapons in the other set. p.setMove: "Put the main weapons in set 2. Set 1: ... Set 2: ...".
  if (p.setMove) add(94, 'Gear', p.setMove.split('. ')[0], { note: p.setMove.split('. ').slice(1).join('. '), sub: 'gear', act: { type: 'setsDone', label: 'Done' } });
  const T = other.length ? null : treeOf(o, idx), R = other.length ? null : o.route || null, route = R && !R.done ? R.next : null;
  if (!R && T && T.refundIds.length) add(90, 'Refund', 'Refund ' + count(T.refundIds.length, 'point'), { kind: 'warn', note: T.refund.slice(0, 3).join(', '), sub: 'tree' });
  // A total is short in the estimate and the character panel did not give it (gearPlan.plan): the scan is the step, and no step asks for an item because of that total.
  // The last scan gave figures that do not fit the saved items (scanFit.readScan): both figures stand in the step, and the player says which one is right.
  const guess = plan.unread || [], N = gear.needs || {}, sh = p.sheet || {}, named = (e) => guess.some((t) => t.startsWith(NAME[e] + ' resistance ')), off = N.resOff && N.resOff.off.some(named) ? N.resOff.off : [];
  const since = !sh.res || N.resFrom === 'panel' ? '' : N.resStale ? 'The worn items or the passives changed after the last scan' : sh.resLevel ? 'The last scan is from level ' + sh.resLevel : '';
  if (off.length) add(early ? EARLY.resistance : 93, 'Totals', 'Check the resistances of the last scan', { kind: 'warn', sub: '', act: { type: 'resUse', label: 'Use the panel' }, hint: 'The figures of the last scan count from now on',
    note: line(...off.map((e, k) => (k ? '' : 'The panel gives ') + NAME[e] + ' resistance ' + N.resOff.res[e] + '%, the saved items give ' + Math.round(N.res[e]) + '%'), 'Copy the worn items and jewels again. When the panel is right, press Use the panel') });
  else if ((gear.needs || {}).loose && !(p.capture && p.capture.mine)) add(early ? EARLY.resistance : 93, 'Totals', 'Copy the worn gear again', { kind: 'warn', note: 'The attributes of the panel do not fit the saved items. The panel counts until then', sub: 'gear', act: { type: 'captureStart', label: 'Capture gear' } });
  else if (guess.length) add(early ? EARLY.resistance : 93, 'Totals', 'Scan the character panel', { kind: 'warn', sub: '', note: line(since, 'Press C in the game, then Scan: ' + guess[0] + ' is an estimate', guess.length > 1 && 'Estimates too: ' + guess.slice(1).join(', ')), act: { type: 'scanGems', label: 'Scan', from: 'button' }, hint: 'Reads the game screen. The character panel has to be open in the game' });
  // A weapon row without a place in the character record can not be saved: the third weapon set of a guide.
  const places = (p.worn || {}).slots, canSave = (g) => !places || !/^(?:weapon|offhand)/.test(g.slot) || places.some((x) => x.slot === rowPlace(g.slot, places));
  // A worn piece that is not saved: the totals leave it out, so no step about a total stands on the list before it is read.
  const gone = p.level >= ENDGAME && rows.some((g) => !g.empty) ? rows.filter((g) => g.empty && g.target && g.slot !== 'jewel' && canSave(g)) : [];
  if (gone.length && !(p.capture && p.capture.mine)) add(87, 'Gear', 'Copy the worn ' + gone.map((g) => g.label).join(', '), { note: 'Not saved. The totals leave the ' + (gone.length === 1 ? 'slot' : 'slots') + ' out', sub: 'gear' });
  // An upgrade step that names this resistance covers it, and so does a rune of the goals.
  const fix = p.resFix, top = !gone.length && !other.length && order[0] && order[0].score >= UPGRADE_FROM && rows.some((g) => !g.empty) ? order[0] : null;
  const rune = goals.find((g) => rows.some((r) => r.gives && r.slot === g.slot)), given = (el) => rows.reduce((n, r) => n + ((r.gives || {})[el] || 0), 0);
  if (fix && !gone.length && !(fix.val + given(fix.el) >= CAP) && !(top && String(top.why || '').includes(NAME[fix.el] + ' resistance'))) {
    add(early ? EARLY.resistance : fix.val < LOW ? 80 : 30, 'Resistance', NAME[fix.el] + ' ' + Math.round(fix.val) + ' of ' + CAP, {
      kind: fix.val < LOW ? 'warn' : 'info', sub: 'gear', trade: fix.slot, idx: fix.idx || 0,
      note: upper(fix.slotName) + (fix.itemName ? ', ' + fix.itemName : ', empty slot') + ': +' + fix.add + ' possible'
    });
  }
  const tp = p.treePoints, free = !!route && /^Uses a free/.test(route.pay); // the next point of the route is the step for a free one
  if (tp && tp.unspent > 0 && !(free && !tp.weapon) && now - tp.at < POINTS_FOR) add(78, 'Points', count(tp.unspent, 'unspent passive point'), { kind: 'warn', note: tp.weapon ? count(tp.weapon, 'weapon set point') : '', sub: 'tree' });
  // Attribute nodes of the tree that give a missing attribute come before a new piece. A change of attribute costs half the gold of a refund (poe2db.tw/us/Gold).
  const gold = (goals.find((g) => g.key === 'passive') || {}).gold, change = (n) => { const at = gold && Object.keys(gold).map(Number).filter((l) => l <= p.level).pop(); return at ? Math.round(gold[at] * n / 2).toLocaleString('en-US') + ' gold' : ''; };
  for (const x of gone.length ? [] : plan.nodes || []) {
    const from = x.from.map((f) => (x.from.length > 1 ? f.n + ' ' : '') + NAME[f.key]).join(' and ');
    add(86, 'Attributes', 'Set ' + count(x.n, 'attribute node').replace(/^(\d+) /, '$1 ' + (x.from.length > 1 ? '' : from + ' ')) + ' to ' + NAME[x.to] + (x.from.length > 1 ? ': ' + from : ''), { kind: 'warn', note: line(NAME[x.to] + ' ' + x.have + ' of ' + x.need + (x.check ? '' : ' for ' + String(((gear.needs || {}).needWhy || {})[x.to] || 'the gems').split('. ')[0]), change(x.n), x.check && 'Check first: ' + x.check, x.guess && 'Which nodes these are is not known: read them on the tree. The next free attribute nodes can go to ' + NAME[x.to] + ' too'), sub: 'tree' });
  }
  const A = attrsOf(o), short = A && !gone.length ? ATTR.filter((k) => A[k].short && !(plan.nodes || []).some((x) => x.to === k)) : [];
  // The gem level that runs now while the need is the one of a higher level, and the next free attribute node: no other node can change (gearPlan.nodeFix).
  const runs = (k) => { const m = /^(.+) level (\d+), assumed/.exec(A[k].why), n = m && A.known ? ledger.gemLevelAt(ledger.shareOf(m[1], k), A[k].have, +m[2]) : 0; return n ? m[1] + ' runs at gem level ' + n + ' now' : ''; };
  const hint = (k) => [runs(k), A.use && A.known ? 'Set the next free attribute node to ' + NAME[k] : ''].filter(Boolean);
  if (short.length) add(75, 'Attributes', short.map((k) => NAME[k] + ' ' + (A.known ? A[k].have : A[k].high + ' at most') + ' of ' + A[k].need).join(', '), { kind: 'warn', note: short.filter((k) => A[k].why).map((k) => NAME[k] + ' for ' + A[k].why).concat(short.flatMap(hint), A.from === 'panel' ? 'From the character panel' : 'Estimate, gear included').join('. ') });
  // With a check: the refund and what to check. Without one: the effect. The page of the tree has both. A free point costs nothing, so it comes first.
  const G0 = goals.find((g) => g.key === 'passive'), rankOf = (key) => PLAN_RANK - goals.findIndex((g) => g.key === key) / 10, pay = !route ? '' : route.brief ? route.pay.split(/\. /)[0] : route.pay || route.ask;
  // The refunded node: "Refund first: Channelled Heritage." of the route. "Read the attribute of the node" follows it.
  const node = ((route && route.refund && /^Refund (?:first: )?(.+?)(?: first)?\.?$/.exec(pay.split(/\. /)[0])) || [])[1] || '', what = node.replace(/^Attribute node/, 'the attribute node').replace(/ \(\d+\)$/, '');
  const cost = node ? 'Refund ' + what + (G0 ? ', ' + goldText(G0.gold, p.level) : '') : pay, own2 = (route && route.brief) || '', told = own2.replace(/^Read the attribute of the node\./, 'Read its attribute first.').replace(/^Set (.+?) first\./, (m, x) => 'First set ' + x.replace(' attribute node', ' node') + '.');
  const check = !own2 ? '' : told !== own2 || /^Scan the panel, read the node\./.test(own2) ? told : 'Check first: ' + own2, estimate = route && (route.short || route.effect) ? line(route.short || route.effect) + ' (estimate)' : '';
  // nodes: the node that pays, and every node the user has set. They stay in reach when the plan changes with them.
  const price = node && G0 ? goldText(G0.gold, p.level) : '', stays = route && route.hold ? 'No refund: ' + route.hold.split('. ').slice(1).join('. ').replace(/\.$/, '') : '', nodes = ((R && R.nodes) || []).filter((x) => x.attr || x.keep || (route && x.id === String(route.refund)));
  // The first line says what to do now: "Shield Block: read the attribute node beside Vaal Pact first", "Take Shield Block", "Attack Speed at level 95".
  const set = (/^Set (.+?) first\./.exec(own2) || [])[1], from = (/\blevel (\d+)/i.exec(pay) || [])[1];
  const todoNow = !route ? '' : free ? 'Take ' + route.name : node ? route.name + ': ' + (set ? 'set ' + set : (/\bread the (?:attribute of the )?node\b/i.test(own2) ? 'read ' : 'refund ') + what) + ' first' : from ? route.name + ' at level ' + from : route.name;
  if (route) add(free ? 78 : G0 ? rankOf('passive') : 70, 'Passive', todoNow, {
    note: route.hold ? line(pay.replace(/^Uses the point from/, 'From'), stays) : G0 ? line(cost, check || estimate) : line(pay, route.brief), sub: 'tree', nodes,
    cost: price || line(cost), short: price || line(route.pay.split('. ')[0]).replace(/^Refund .*/, '1 refund').replace(/^Uses a free point/, 'free point'), gain: line(route.short || route.effect), needs: line(check, stays, route.ask), info: ''
  });
  else if (R) { if (R.points && R.points.total > R.points.used) add(70, 'Passive', 'Plan the next passives', { note: count(R.points.total - R.points.used, 'free point') + '. Every point of the plan is taken', sub: 'tree', nodes }); }
  else if (T && T.next.length) {
    const F1 = T.first, note = line(T.used >= p.level - 1 + QUEST_POINTS && 'Needs a free point. ' + T.used + ' are used', T.ahead && 'From stage ' + T.ahead, F1 && F1.set && 'A passive of ' + F1.set, F1 && F1.moved && 'It is taken for weapon set ' + F1.moved.join(' and ') + ' now. Refund it there and take it with a passive point', F1 && T.links.some((x) => x.id === F1.id) && 'Not in the guide. It is the link to the next passives of the guide');
    add(70, 'Passive', !F1 ? T.next.slice(0, 3).join(', ') : F1.points === 1 ? F1.name + (F1.moved ? ' as a main passive' : '') : F1.name + (F1.moved ? ' as a main passive' : '') + ', 1 of ' + F1.points + ' points to ' + F1.goal, { note, sub: 'tree' });
  }
  else if (T && T.goals.length) add(70, 'Passive', T.goals[0].name, { note: T.goals[0].points == null ? '' : count(T.goals[0].points, 'point') + ' away', sub: 'tree' });
  // The ascendancy: the next points when their trial is open at this level, and points the stage of the guide does not have.
  const Y = other.length || !(p.taken || []).length ? null : ascPlan.planOf(o, idx), a1 = Y && Y.next, due = a1 && Y.steps[0] === a1 && a1.level <= p.level;
  if (due) add(early ? 73 : 69, 'Ascendancy', 'Take ' + a1.name, { sub: 'asc', act: { type: 'tick', kind: 'a', name: a1.name, label: 'Taken' }, hint: 'For a point the game log does not show',
    note: line(a1.choose ? 'Choose the skill ' + a1.choose : a1.skills.length === 1 && 'Gives the skill ' + a1.skills[0], a1.small.length && 'First ' + a1.small.join(', '), a1.cost ? pointText(a1) + ': ' + a1.trial.text + ', from area level ' + a1.trial.level : 'Costs no point', Y.from && 'From stage ' + Y.from) });
  if (Y && Y.off.length) add(46, 'Ascendancy', 'Refund ' + Y.off.map((x) => x.name).join(', '), { note: 'The guide has other ascendancy points', sub: 'asc' });
  // blocked: an attribute is short for it, so it comes after the steps that can be done. A rune that repairs a resistance comes before a new piece.
  for (const g of openGoals(o)) {
    if (rune === g && (gone.length || rows.some((r) => r.gives && r.slot === g.slot && Object.keys(r.gives).some(named)))) continue; // its figures need every piece and the scan
    const known = g.gem ? (p.gemLevels || {})[g.gem] || 0 : 0;
    add(rune === g ? 86 : (early && /^piece:/.test(g.key) ? rankOf(g.key) - PLAN_RANK + EARLY.piece : rankOf(g.key)) - (g.blocked ? 2 : 0), g.tag, g.text, {
      note: line(g.note, known && 'Gem level now: ' + known), buy: g.buy, cost: g.cost, short: g.short, gain: g.gain, needs: g.needs, info: line(g.info, known && 'Gem level now: ' + known), sub: g.sub, slot: g.slot, key: g.key,
      search: !!g.options, options: g.options || null, asked: g.asked || '', act: g.act ? g.act : g.tick ? { type: 'egTick', key: 'step:' + g.key, label: g.tick } : null, hint: g.tick && g.tick !== 'Done' ? 'Use it when the game refuses the item. The step leaves the list.' : ''
    });
  }
  const X = goals.some((g) => g.key === 'atlas') && R ? R.atlas : null;
  if (X) add(rankOf('atlas'), 'Atlas', X.name + ', ' + X.tree, { tree: X.key,
    note: line(X.tree, X.zero ? 'Costs 0 points' : X.free ? count(X.free, 'free point') + ' typed' : 'Needs 1 point', X.why, X.zero || X.free ? '' : 'Check first: the free points in the game. The log does not report them'), page: 'atlas', sub: '',
    cost: X.zero ? '0 points' : '1 point', short: X.zero ? '0 points' : '1 point', gain: line(X.why), needs: X.zero ? '' : X.free ? count(X.free, 'free point') + ' typed' : 'a free point. Read it in the game: the log does not report it', info: ''
  });
  const F = flaskStep(o);
  if (F) add(65, 'Flask', F.names.join(', '), { note: F.note, sub: 'flasks', act: F.level ? { type: 'flaskAck', level: F.level, label: 'Done' } : null });
  // Charms, jewels and the anointment of the guide. A jewel goal of the goals covers the jewels.
  const C1 = other.length ? null : charmStep(o), J = other.length ? {} : jewelStep(o);
  if (C1) add(64, 'Charm', C1.names.join(', '), { note: C1.note, sub: 'flasks' });
  if (J.jewel && !openGoals(o).some((g) => g.slot === 'jewel')) add(63, 'Jewel', J.jewel.name, { note: line(J.jewel.lines.slice(0, 4).join(', '), J.jewel.more && count(J.jewel.more, 'more jewel') + ' of the guide open'), sub: 'gear' });
  if (J.anoint) add(62, 'Anointment', J.anoint.names.join(', '), { note: J.anoint.known ? line('Anoint the amulet', J.anoint.now.length ? 'Now: ' + J.anoint.now.join(', ') : 'It has none') : 'Anoint the amulet. The worn amulet is not saved', sub: 'gear' });
  const G = gemsOf(o, idx), main = early ? ledger.mainSkill(b, ph) : '', own = main ? [main].concat(...((gemSpots(ph).get(main) || []).map((x) => x.sups))) : [], open1 = G.missing.filter((g) => !g.later), can = open1.filter((g) => g.state !== 'no'), held = open1.filter((g) => g.state === 'no'), sure = (g) => g.state !== 'maybe', mine = (g) => own.includes(g.name);
  const cut = can.find((g) => mine(g) && g.name === main) || can.find((g) => mine(g) && sure(g)) || can.find(mine) || can.find(sure) || can[0], into = cut ? cut.ready || cut.into || [] : [];
  if (cut && !other.length) add(own.includes(cut.name) ? EARLY.main : 60, cut.type || 'Gem', 'Cut ' + (cut.cutAs || cut.name) + (into.length ? ' for ' + into[0] + (into.length > 1 ? ' and ' + (into.length - 1) + ' more' : '') : '') + ' (' + [(cut.type || '').toLowerCase(), cut.level && 'level ' + cut.level].filter(Boolean).join(', ') + ')', { note: line(cut.from + (cut.level ? ', level ' + cut.level + (cut.top > 0 && cut.top < ledger.maxGemLevel(p.level) ? ' to ' + cut.top : ' or higher') : ''), into.length && 'Put ' + (into.length > 1 ? 'one in each: ' : 'it in ') + into.join(', '), cut.cutAs ? ((G.rows.find((r) => r.skill === cut.name) || {}).bind || {}).text : useText(cut)), sub: 'gems' });
  // A skill that has a gem of its own and sits in another gem too needs two gems.
  const twin = other.length ? null : G.rows.filter((r) => r.have || G.special.includes(r.skill) && !(r.fit && r.fit.state === 'no')).flatMap((r) => r.holds.filter((h) => h.second && !h.have && !h.later && !(h.fit && h.fit.state === 'no') && G.rows.some((x) => x.skill === h.name && x.have)).map((h) => ({ r, h })))[0];
  if (twin) add(cut ? 59 : 60, 'Skill gem', 'Cut a second ' + twin.h.name + ' for ' + twin.r.skill + ' (skill gem, level ' + (twin.h.cut || 1) + ')', { note: 'Uncut Skill Gem, level ' + (twin.h.cut || 1) + ' or higher. The first one keeps its own supports', sub: 'gems' });
  // A support for a socket the guide leaves empty. It comes after the gems of the guide. The skill of the ascendancy first.
  const spare = other.length || cut ? [] : G.rows.filter((r) => r.have || G.special.includes(r.skill)).flatMap((r) => r.ideas.filter((x) => !x.have && (!x.fit || x.fit.state === 'yes')).map((x) => ({ r, x }))), idea = spare.find((e) => (gemData.skillOf(e.r.skill) || {}).from === 'passive tree') || spare[0];
  if (idea) add(44, 'Support gem', 'Cut ' + idea.x.name + ' for ' + idea.r.skill + ' (support gem, level ' + idea.x.cut + ')', { note: line('Suggestion for an empty socket', idea.x.why), sub: 'gems' });
  // The first gem that waits. The Attributes step has the figure of the whole stage.
  const stop = held.find(mine) || held[0];
  if (stop && !other.length) add(45, 'Gem', 'Not yet: ' + stop.name + ((stop.held || []).length ? ' for ' + stop.held[0] : '') + (held.length > 1 ? ' and ' + count(held.length - 1, 'more gem') : ''), { note: stop.via && !(stop.lacks || []).length ? stop.via : line(canUse.lackText(stop.lacks), ...(stop.lacks || []).map(canUse.wayText)), sub: 'gems' });
  const C = checksOf(o), open = C.rows.filter((x) => !x.done && !x.step), todo = open.find((x) => x.here) || open[0];
  if (todo) add(50, o.player.level >= ENDGAME ? 'Checklist' : 'Quest', todo.text, { note: todo.note, act: todo.act ? { type: todo.act, key: todo.key, label: 'Done' } : null });
  if (!rows.some((g) => !g.empty)) { if (!(p.capture && p.capture.mine)) add(!goals.some((g) => /^piece:/.test(g.key)) ? 35 : early ? EARLY.save : 87, 'Gear', /* goals of the build data have no gain without saved gear */ 'Save your worn gear', { note: 'Upgrade steps need it', sub: 'gear', act: { type: 'captureStart', label: 'Capture gear' } }); }
  else if (top) add(early ? EARLY.upgrade : goals.length && !(plan.short || []).length ? 68 : 85, 'Upgrade', /* with goals and no shortage the goals come first */ top.label + (top.name ? ', ' + top.name : ''), { note: String(top.why || '').split('. ').find((t) => !/ \(estimate\)$/.test(t)) || '', sub: 'gear', trade: top.slot, idx: top.idx || 0 });
  const nx = engine.stageBeside(b, idx);
  if (nx) add(20, 'Next stage', nx.name, { note: nx.min > p.level ? 'In ' + count(nx.min - p.level, 'level') : 'Now' });
  for (const x of p.pins || []) {
    const done = x.k === 'node' ? (p.taken || []).includes(+x.id) : !!(p.gemsOwned || {})[x.id];
    add(200, 'Pinned', x.name, { note: done ? 'Done' : '', sub: x.k === 'node' ? 'tree' : 'gems', act: { type: 'unpin', k: x.k, id: String(x.id), label: 'Unpin' } });
  }
  return out.sort((x, y) => y.rank - x.rank).map(({ rank, ...step }) => step);
}
// The line over the steps: the source and the day of the prices.
function stepsNote(o) {
  const goals = openGoals(o), day = (goals.find((g) => g.day) || {}).day;
  return !goals.length ? '' : (day ? 'Prices: poe.ninja, ' + day + '. ' : '') + 'Gains are estimates.';
}

module.exports = { statsOf, linkText, ascOf, weaponPoints, charmStep, stageOf, stepsOf, stepsNote, openPoints, treeOf, routeOf, withoutSkipped, gemsOf, nextStage, guideGear, readTree, resOf, attrsOf, flaskStep, checksOf, CAP };
