'use strict';
// Checks the planned steps of a tree: links, points and refunds, choices, gates and the ascendancy limit.
// Works on plain data. Reads no file and no game memory.
// Used by src/treeMaps.js (the app), scripts/trees/build-trees.js (the build), scripts/test-trees.js and the tree page:
// renderer/trees.html loads this file as a plain script, and planTree writes the steps again after a mark by hand.
const RouteCheck = (() => {
const ATTR = { s: 'Strength', d: 'Dexterity', i: 'Intelligence' };
const ASC_POINTS = 8;
const CLASS_TREES = ['passive', 'ascendancy']; // the other trees count for every character: their state has no class and no level
const str = (v) => String(v);

// Passive points: levels give one point each from level 2. quest: points the log reports as received.
// scan: { unspent, at } from the tree screen, only when it is newer than the last change in the log.
function pointsCheck({ level, quest, tracked, weapon, scan }) {
  const fromLevels = level ? level - 1 : 0, fromQuests = quest || 0, expected = fromLevels + fromQuests;
  let free = Math.max(0, expected - tracked), match = !!level && tracked <= expected, text;
  if (!level) text = 'Points: ' + tracked + ' used. The level is not known, so free points are not known.';
  else text = 'Points: ' + tracked + ' of ' + expected + ' used, ' + free + ' free.';
  if (level && tracked > expected) text += ' The log shows ' + (tracked - expected) + ' more nodes than points. Scan the tree screen to check.';
  if (scan && Number.isFinite(scan.unspent) && scan.unspent !== free) {
    text += ' The screen scan shows ' + scan.unspent + ' unspent, so the scan is used.';
    free = scan.unspent; match = false;
  }
  const out = { level: level || 0, fromLevels, fromQuests, expected, tracked, free, match, weapon: weapon || 0, text };
  if (scan && Number.isFinite(scan.unspent)) out.unspent = scan.unspent;
  return out;
}

// Gate states. table: data/atlas-gates.json. known:
//   taken: Set of node ids; areas: Map(area id or name -> { at, n }); lines: Map(gate id -> date);
//   points: { breach: [{ n, at }] }; objectives: Map(quest text -> date); manual: { gate id: true }.
// state: proven (the log or a scan shows it), manual (ticked), entered (the area was entered, nothing shows the result), unknown.
function gateState(table, known) {
  const k = Object.assign({ taken: new Set(), areas: new Map(), lines: new Map(), points: {}, objectives: new Map(), manual: {} }, known);
  const nodes = (table && table.nodes) || {}, gates = {};
  const names = k.names || (() => '');
  const owned = {}; // gate id, or ids joined with | -> taken node that needs it
  for (const [id, g] of Object.entries(nodes)) if (k.taken.has(id)) for (const group of g.need || []) owned[group.join('|')] = id;
  const own = (key) => 'The taken node ' + (names(owned[key]) || owned[key]) + ' needs it.';
  for (const [id, g] of Object.entries((table && table.gates) || {})) {
    const out = { id, name: g.name, text: g.text, state: 'unknown', why: g.unknown || 'No line in the log shows it.' };
    if (g.areas && /^Requires (entering|completing) /.test(g.text || '')) out.map = 1;
    const seen = (g.areas || []).filter((a) => k.areas.has(a)).map((a) => k.areas.get(a)).sort((a, b) => (a.at < b.at ? -1 : 1));
    const pts = (g.points && k.points[g.points]) || [];
    const obj = (g.after || []).find((t) => k.objectives.has(t));
    if (owned[id] && !g.each) { out.state = 'proven'; out.why = own(id); }
    else if (k.lines.has(id)) { out.state = 'proven'; out.why = 'Log line of ' + k.lines.get(id) + '.'; }
    else if (pts.length) { out.state = 'proven'; out.why = 'The log shows ' + pts[0].n + ' points for it on ' + pts[0].at + '.'; }
    else if (obj) { out.state = 'proven'; out.why = 'The quest step "' + obj + '" was read on ' + k.objectives.get(obj) + '. It comes later in the quest.'; }
    else if (g.enter && seen.length) { out.state = 'proven'; out.why = (g.areaName || 'The area') + ' was entered on ' + seen[0].at + '.'; }
    else if (k.manual && k.manual[id]) { out.state = 'manual'; out.why = 'Ticked by hand.'; }
    else if (seen.length) { out.state = 'entered'; out.why = 'The area was entered on ' + seen[0].at + (seen[0].n > 1 ? ' (' + seen[0].n + ' entries)' : '') + '. The log has no line for the result.'; }
    gates[id] = out;
  }
  // The gates of one node: null, or { open, level, need: [{ ids, name, text, state, why, ticked, each }] }. One gate of a group is enough.
  // ticked: the gates of the group that are ticked by hand. each: every node with this gate needs its own.
  // map: each gate of the group is a map to enter or to complete.
  const ofNode = (id) => {
    const g = nodes[str(id)];
    if (!g) return null;
    const need = (g.need || []).map((group) => {
      const list = group.map((x) => gates[x]).filter(Boolean), key = group.join('|');
      const hit = list.find((x) => x.state === 'proven') || list.find((x) => x.state === 'manual');
      const best = hit || list.find((x) => x.state === 'entered') || list[0] || { state: 'unknown', why: '' };
      const both = group.length > 1, byNode = !hit && both && owned[key];
      const state = byNode ? 'proven' : best.state;
      const row = { ids: group, name: list.map((x) => x.name).join(' or '), text: list.map((x) => x.text).join(' Or: '), state, why: byNode ? own(key) : (both && hit ? hit.name + ': ' : '') + best.why }, ticked = group.filter((x) => k.manual && k.manual[x]);
      if (ticked.length) row.ticked = ticked;
      if (list.length && list.every((x) => x.map)) row.map = 1;
      if (group.some((x) => table.gates[x] && table.gates[x].each)) row.each = 1;
      return row;
    });
    return { open: need.every((n) => n.state === 'proven' || n.state === 'manual'), level: g.level || 0, need };
  };
  return { gates, ofNode };
}

// Every node of `set` that connects to a start node.
function reach(set, starts, adj) {
  const seen = new Set(starts), q = [...starts];
  while (q.length) for (const b of adj.get(q.pop()) || []) if (!seen.has(b) && set.has(b)) { seen.add(b); q.push(b); }
  return seen;
}
function adjacency(nodes, links) {
  const adj = new Map([...nodes.keys()].map((id) => [id, []]));
  for (const e of links) { const a = str(e.a), b = str(e.b); if (adj.has(a) && adj.has(b)) { adj.get(a).push(b); adj.get(b).push(a); } }
  return adj;
}
// The option of a choice node that a route names: 1 for the first, 0 when none or more than one fits.
// An option can hold several stats joined with "; ". The route names the whole option or one of its stats.
function optionOf(node, choice) {
  const f = (s) => str(s).toLowerCase().replace(/[^a-z0-9%+]+/g, ' ').trim(), c = f(choice), hits = [];
  if (!c) return 0;
  (node.o || []).forEach((o, i) => { if (f(o) === c || str(o).split('; ').some((x) => f(x) === c)) hits.push(i + 1); });
  return hits.length === 1 ? hits[0] : 0;
}

// o: { nodes: Map(id -> { n, k, o, free, asc, ex, pool, nd }), links: [{ a, b }], starts: [ids], taken: Set of ids,
//      steps: [{ id, reason, choice, refund, level, check }], refunds: [{ id, reason, attr, typed, first, check, short, lose }],
//      checks: { s, d, i: [text for the first refund of that attribute, for the second, ...] }, lost: { s, d, i: refunds done before the first step },
//      free: number, or { pool: number }, or null when the count is not known,
//      level, gates: result of gateState, pinned: Set of ids that stay, limit: highest number of taken nodes,
//      soft: true when a step whose refund cannot pay waits for a new point }
// nd: ids of nodes that have to be taken before the node.
// attr: the attribute the refund takes. typed: the user has read it on the node. first: what to do before the refund. It stands before the check.
// check: what to check before a refund. It belongs to the refund: the step that is paid by it gets it, also when the route planned
//   another payment for that step. A step in the route file holds the text for the refund it names. checks goes before these texts.
// short: the refunded node in a few words, for the player. lose: what the refund takes. Without them: the name of the node, and the attribute.
// Returns { steps: [{ id, status, why, paidBy, gates, option }], refunds: [{ id, status, pays, why }], next, problems }.
//   next: the first step that can be done in the state of taken, or ''. A step with a check comes after the ones without. A step that hangs on another
//     step of the route, or whose refund needs another step first, is not next.
//   status: done | open | gated | later | noPoint | unreachable | excluded | missing
//   paidBy: { kind: none | free | refund | level | point, id, name, short, lose, level, check }. point: one point, the count is not known.
//     level 0: the next point that comes.
//   problems: [{ level: error | note, code, id, text }]
function checkRoute(o) {
  const nodes = o.nodes, adj = o.adj || adjacency(nodes, o.links || []), starts = (o.starts || []).map(str);
  const have = new Set([...o.taken].map(str)); // taken now, then changed step by step
  const sure = new Set(have); // the same without gated steps
  const pinned = o.pinned || new Set();
  const problems = [], out = [];
  const add = (level, code, id, text) => problems.push({ level, code, id: str(id), text });
  const nm = (id) => (nodes.get(str(id)) || {}).n || str(id);
  const pools = o.free === null || o.free === undefined ? null : typeof o.free === 'object' ? Object.assign({}, o.free) : { '': o.free };
  const poolOf = (n) => (pools && n.pool !== undefined && n.pool in pools ? n.pool : '');

  // Refunds: listed nodes that are still taken.
  const refunds = [], lost = Object.assign({}, o.lost), named = new Map();
  for (const s of o.steps || []) if (s.check && s.refund !== undefined && !named.has(str(s.refund))) named.set(str(s.refund), s.check);
  const checkOf = (r) => { const own = o.checks && o.checks[r.attr]; if (r.attr) lost[r.attr] = (lost[r.attr] || 0) + 1; return [r.first, own ? own[lost[r.attr] - 1] || '' : r.check].filter(Boolean).join(' '); };
  for (const r of o.refunds || []) {
    const id = str(r.id), n = nodes.get(id), row = { id, reason: r.reason || '', attr: r.attr || '', typed: !!r.typed, first: r.first || '', check: r.check || named.get(id) || '', short: r.short || (!n ? id : n.k === 'attribute' ? n.n + ' node ' + id : n.n), lose: r.lose || (ATTR[r.attr] ? '5 ' + ATTR[r.attr] + (r.typed ? '' : ' if the node is set to it') : ''), status: 'ready', pays: '', why: '' };
    refunds.push(row);
    if (!n) { row.status = 'missing'; add('error', 'missing', id, 'Refund ' + id + ' is not in this tree.'); continue; }
    if (!have.has(id)) { row.status = 'done'; add('note', 'done', id, 'Refund of ' + n.n + ' is done.'); continue; }
    if (pinned.has(id)) { row.status = 'blocked'; row.why = 'Pinned.'; add('error', 'pinned', id, 'Refund of ' + n.n + ': the node is pinned.'); continue; }
    if (n.k === 'attribute' && !ATTR[r.attr]) { row.status = 'blocked'; row.why = 'No attribute named.'; add('error', 'attribute', id, 'Refund of attribute node ' + id + ': the route names no attribute.'); }
  }
  // Takes one point for a step. Returns the payment, or null when there is none.
  const pay = (step, n) => {
    if (n.free) return { kind: 'none' };
    if (pools === null) return { kind: 'point' };
    const pool = poolOf(n);
    if (pools[pool] > 0) { pools[pool]--; return { kind: 'free' }; }
    const want = step.refund !== undefined ? str(step.refund) : '';
    // A step that names no refund and waits for a level leaves the refund of another open step to that step.
    const kept = (r) => !want && step.level > (o.level || 0) && o.steps.some((s) => s !== step && s.refund !== undefined && str(s.refund) === r.id && !have.has(str(s.id)));
    const list = refunds.filter((r) => r.status === 'ready' && !r.pays && !kept(r) && str(poolOf(nodes.get(r.id))) === pool);
    for (const r of [...list.filter((x) => x.id === want), ...list.filter((x) => x.id !== want)]) {
      // The tree stays connected without the refunded node and with the new one.
      const after = new Set(have); after.delete(r.id); after.add(str(step.id));
      const ok = reach(after, starts, adj), before = reach(new Set([...have, str(step.id)]), starts, adj);
      const lost = [...after].filter((x) => (before.has(x) && !ok.has(x)) || ((nodes.get(x) || {}).nd || []).includes(r.id));
      if (lost.length) { r.why = 'It would cut off ' + lost.map(nm).join(', ') + '.'; continue; }
      r.pays = str(step.id);
      have.delete(r.id); sure.delete(r.id);
      return { kind: 'refund', id: r.id, name: nm(r.id), short: r.short, lose: r.lose, attr: r.attr ? ATTR[r.attr] : '', typed: r.typed, reason: r.reason, check: checkOf(r) };
    }
    return null;
  };
  // Why the refund a step names does not pay for it: ' ...', or '' when it is still there. A route with two steps for one refund is a mistake
  // of the route, so it gets no text here.
  const goneText = (step) => {
    const id = step.refund === undefined ? '' : str(step.refund);
    if (!id || !nodes.has(id) || have.has(id)) return '';
    const r = refunds.find((x) => x.id === id && x.pays), by = r && o.steps.find((s) => str(s.id) === r.pays);
    if (!by) return o.taken.has(id) ? '' : ' The refund of ' + nm(id) + ' is used already.';
    return by.level || (by.refund !== undefined && str(by.refund) !== id) ? ' The refund of ' + nm(id) + ' (' + id + ') pays for ' + nm(by.id) + '.' : '';
  };

  let last = o.level || 0; // the last level whose point is planned for a step
  let used = have.size - starts.filter((s) => have.has(s)).length;
  for (const step of o.steps || []) {
    const id = str(step.id), n = nodes.get(id), twice = out.some((x) => x.id === id);
    const row = { id, status: 'open', why: '', paidBy: null, gates: null, option: 0 };
    out.push(row);
    const fail = (status, code, why) => { row.status = status; row.why = why; add('error', code, id, (n ? n.n : id) + ': ' + why); };
    if (!n) { fail('missing', 'missing', 'The node is not in this tree.'); continue; }
    if (twice) { fail('excluded', 'twice', 'The route lists the node twice.' + (n.k === 'choice' ? ' One option is active at a time.' : '')); continue; }
    if (n.k === 'mastery' || n.k === 'start') { fail('missing', 'notTakeable', 'This node cannot be taken.'); continue; }
    if (step.choice) { row.option = optionOf(n, step.choice); if (!row.option) add('error', 'badChoice', id, n.n + ': no option reads "' + step.choice + '".'); }
    else if (n.k === 'choice') add('error', 'noChoice', id, n.n + ': the route names no option.');
    if (have.has(id)) { row.status = 'done'; add('note', 'done', id, n.n + ' is taken.'); continue; }
    if (n.ex) { const other = [...have].find((x) => x !== id && (nodes.get(x) || {}).ex === n.ex); if (other) { fail('excluded', 'excluded', nm(other) + ' is taken. Only one of the two can be active.'); continue; } }
    const near = adj.get(id) || [], touch = (set) => !near.length || near.some((b) => set.has(b) || starts.includes(b));
    if (!near.length && !n.free) { fail('unreachable', 'unreachable', 'The node has no link.'); continue; }
    const lacks = (n.nd || []).filter((x) => !have.has(str(x)));
    if (lacks.length) { fail('unreachable', 'unreachable', 'It needs ' + lacks.map(nm).join(' and ') + ' first.'); continue; }
    if (!touch(have)) { fail('unreachable', 'unreachable', 'It touches no node that is taken before it. Neighbours: ' + near.map(nm).join(', ') + '.'); continue; }
    if (o.limit && used >= o.limit) { fail('noPoint', 'limit', 'The tree holds ' + o.limit + ' points and all are used.'); continue; }
    row.gates = o.gates ? o.gates.ofNode(id) : null;
    const closed = row.gates && !row.gates.open, behind = !touch(sure);
    if (closed || behind) {
      row.status = 'gated';
      row.why = closed ? row.gates.need.filter((g) => g.state !== 'proven' && g.state !== 'manual').map((g) => g.text + ' ' + g.why).join(' ') : 'The way to it goes through a node that waits for a gate.';
      row.paidBy = pay(step, n);
      if (!row.paidBy) { fail('noPoint', 'noPoint', 'No free point pays for it.'); continue; }
      have.add(id); if (row.paidBy.kind !== 'refund') used++;
      continue;
    }
    row.paidBy = pay(step, n);
    if (!row.paidBy) {
      // The step waits for a level: the route says so, or the refund that should pay for it is used already. Each level gives one point.
      const spent = goneText(step);
      const stuck = o.soft && step.refund !== undefined && refunds.find((x) => x.id === str(step.refund) && x.why);
      if (step.level || spent || stuck) {
        const level = step.level > (o.level || 0) ? Math.max(step.level, last + 1) : 0;
        last = Math.max(level, last + 1);
        row.status = 'later'; row.paidBy = { kind: 'level', level };
        row.why = level ? 'Level ' + level + '.' : 'Needs a new point.' + (spent ? spent : stuck ? ' Refund of ' + nm(stuck.id) + ' (' + stuck.id + '): ' + stuck.why : '');
        if (!level) add('note', 'waits', id, n.n + ': ' + row.why);
      } else {
        const r = refunds.find((x) => x.status === 'ready' && !x.pays && x.why);
        fail('noPoint', r ? 'refundBreaks' : 'noPoint', 'No free point and no refund pays for it.' + (r ? ' Refund of ' + nm(r.id) + ': ' + r.why : ''));
        continue;
      }
    }
    have.add(id); sure.add(id);
    if (row.paidBy.kind !== 'refund') used++;
  }
  for (const r of refunds) if (r.status === 'ready' && !r.pays) add('note', 'spare', r.id, 'Refund of ' + nm(r.id) + ' pays for no step.');
  // A step with a check to make first comes after the steps without one.
  const waits = (s) => !!(s.paidBy && s.paidBy.check), taken = new Set([...o.taken].map(str));
  const now = (s) => {
    const n = nodes.get(s.id), near = adj.get(s.id) || [], back = s.paidBy && s.paidBy.kind === 'refund' ? s.paidBy.id : '';
    if ((near.length && !near.some((b) => b !== back && (taken.has(b) || starts.includes(b)))) || (n.nd || []).some((x) => !taken.has(str(x)))) return false;
    if (!back) return true;
    const set = new Set([...taken, s.id]), all = reach(set, starts, adj); set.delete(back);
    const left = reach(set, starts, adj);
    return ![...set].some((x) => all.has(x) && !left.has(x));
  };
  const next = out.find((s) => s.status === 'open' && !waits(s) && now(s)) || out.find((s) => s.status === 'open' && now(s)) || out.find((s) => s.status === 'gated' && now(s)) || null;
  return { steps: out, refunds, next: next ? next.id : '', problems };
}

// Groups the steps: small nodes stay with the notable they lead to. Returns lists of step indexes.
function legsOf(steps, nodes, adj) {
  const legs = [];
  let leg = [];
  steps.forEach((s, i) => {
    leg.push(i);
    const id = str(s.id), k = (nodes.get(id) || {}).k, next = steps[i + 1];
    if ((k === 'small' || k === 'attribute') && next && (adj.get(id) || []).includes(str(next.id))) return;
    legs.push(leg); leg = [];
  });
  return legs;
}
// Puts the steps that wait for a gate behind the open ones, with the small nodes that lead to them.
function orderSteps(steps, checked, nodes, adj) {
  const legs = legsOf(steps, nodes, adj), wait = (l) => l.some((i) => checked.steps[i].status === 'gated');
  return [...legs.filter((l) => !wait(l)), ...legs.filter(wait)].flat().map((i) => steps[i]);
}

// ---------- the plan of one tree ----------
const POOL_NAME = { amulets: 'Amulet', rings: 'Ring', belts: 'Belt', currency: 'Currency' };
const poolText = (free) => 'Free points: ' + Object.keys(POOL_NAME).filter((k) => k in free).map((k) => POOL_NAME[k] + ' ' + free[k]).join(', ') + '.';
const PAY = {
  none: () => 'Costs 0 points.',
  free: () => 'Uses a free point.',
  refund: (p) => 'Refund first: ' + p.short + '.',
  level: (p) => (p.level ? 'Level ' + p.level + '.' : 'Needs a new point.'),
  point: () => 'Needs 1 point. The log does not report free points of this tree.',
};
// The payment as text. A step that waits says why.
const payText = (r) => (!r.paidBy ? r.why : r.paidBy.kind === 'level' && r.why ? r.why : PAY[r.paidBy.kind](r.paidBy));
// Error codes that come from the state of the character. The other codes are mistakes in the route file.
const STATE = new Set(['unreachable', 'noPoint', 'refundBreaks', 'excluded', 'limit']);
const PLAN_FIELDS = ['p', 'st', 'ask', 'ck', 'pay', 'by', 'lose', 'v', 'c', 'w', 'h', 'a', 'aw', 'ack', 'apay', 'aby', 'alose', 'rf', 'rw', 'rp', 'rn', 'rl', 'g', 'u'];

// The points of a tree after marks by hand. by: { pool or '': nodes marked as taken minus nodes marked as not taken }.
function movePoints(p, by) {
  const d = Object.values(by).reduce((a, b) => a + b, 0), marked = ' Marks by hand are counted.';
  if (!p || !Object.values(by).some(Boolean)) return p;
  if (p.tracked !== undefined) {
    const out = pointsCheck({ level: p.level, quest: p.fromQuests, tracked: p.tracked + d, weapon: p.weapon, scan: p.unspent === undefined ? null : { unspent: Math.max(0, p.unspent - d) } });
    out.text += marked;
    return out;
  }
  const out = Object.assign({}, p, { used: p.used + d });
  if (p.free && typeof p.free === 'object') { out.free = Object.fromEntries(Object.entries(p.free).map(([k, n]) => [k, Math.max(0, n - (by[k] || 0))])); out.text = poolText(out.free); }
  else out.text = p.text.replace(/^Points: \d+/, 'Points: ' + out.used);
  out.text += marked;
  return out;
}

// Writes the plan of one tree into its nodes. The page calls it again when a node is marked by hand.
// t: { key, nodes, edges, route, rules }
//   route: { title, steps, refund, followed, notes, keep, alt: { title, steps, refund, followed }, about: { date, level, cls, base, used } }, entries of data/tree-routes.json
//     followed: taken steps of the other plan that are no longer in the file (make-routes.js --prune)
//   rules: { free, level, limit, pinned: [ids], guide: [ids] or null, cls, base, points, notes: [text], checks }, for the state in the log
//     checks: see checkRoute, for the attribute totals of the character. Without it the texts of the route count
// marks: { node id: 1 taken, 0 not taken }, over the state in the log (n.t).
// Node fields: t taken, q order taken, z costs 0 points, nd nodes it needs, gate its gates, and from here:
//   st state, p step number, a step number in the second plan, c choice, v number of the chosen option, w reason,
//   pay what pays for the step, by the refund that pays, lose what that refund takes, ck what to check before the refund, g gates, ask 1 when a
//   gate is not proven, u gate text, h harder monsters, rf refund, rn the refund in a few words, rl what it takes, rw refund reason, rp the step it
//   pays for, aw, apay, aby, alose, ack: the second plan.
// st: taken | off (taken, not in the guide) | refund | next | planned | later | blocked | '' (not planned)
// Sets on t: next, problems, altProblems (second plan), notes, points, plan and alt (titles), swapped 1: the second plan of the
//   file is shown first, altClosed 1: the second plan cannot be followed any more, noRoute: why no route is shown.
function planTree(t, marks) {
  const o = t.rules || {}, m = marks || {}, byId = new Map(t.nodes.map((n) => [n.id, n]));
  const isOn = (n) => (m[n.id] === undefined || m[n.id] === false ? !!n.t : !!m[n.id]);
  for (const n of t.nodes) for (const k of PLAN_FIELDS) delete n[k];
  const known = new Map(t.nodes.map((n) => [n.id, { n: n.n, k: n.k, o: n.o, free: n.z, pool: n.pool, ex: n.ex, nd: n.nd }]));
  const adj = adjacency(known, t.edges), starts = t.nodes.filter((n) => n.k === 'start' && n.t).map((n) => n.id);
  const taken = new Set(t.nodes.filter((n) => n.k !== 'start' && isOn(n)).map((n) => n.id));

  // points, with the marks
  const by = {};
  for (const n of t.nodes) if (n.k !== 'start' && !n.z && isOn(n) !== !!n.t) { const k = n.pool || ''; by[k] = (by[k] || 0) + (isOn(n) ? 1 : -1); }
  const all = Object.values(by).reduce((a, b) => a + b, 0);
  const free = o.free === null || o.free === undefined ? null : typeof o.free === 'object' ? Object.fromEntries(Object.entries(o.free).map(([k, n]) => [k, Math.max(0, n - (by[k] || 0))])) : Math.max(0, o.free - all);
  if (o.points) t.points = movePoints(o.points, by);

  // gates. A node marked as taken shows that its gates are open.
  const shown = new Map();
  for (const n of t.nodes) if (n.gate && isOn(n) && !n.t) for (const g of n.gate.need) if (!g.each) shown.set(g.ids.join('|'), n.n);
  const gateOf = new Map();
  for (const n of t.nodes) if (n.gate) {
    const need = n.gate.need.map((g) => (g.state !== 'proven' && shown.has(g.ids.join('|')) ? Object.assign({}, g, { state: 'proven', why: 'You marked ' + shown.get(g.ids.join('|')) + ' as taken. It needs this.' }) : g));
    gateOf.set(n.id, { open: need.every((g) => g.state === 'proven' || g.state === 'manual'), level: n.gate.level || 0, need });
  }
  const gates = gateOf.size ? { ofNode: (id) => gateOf.get(str(id)) || null } : null;

  // plans
  const find = (s) => (s.id !== undefined ? byId.get(str(s.id)) : s.gid ? t.nodes.find((x) => x.gid === s.gid) : null) || null;
  const list = (l) => (l || []).map((s) => { const n = find(s); return Object.assign({}, s, { id: n ? n.id : str(s.id || s.gid || '') }); });
  const run = (plan, set, points, soft) => {
    const arg = { nodes: known, adj, starts, taken: set, refunds: plan.refund, free: points, level: o.level, gates, pinned: new Set(o.pinned || []), limit: o.limit, soft, checks: o.checks, lost: marked };
    const first = checkRoute(Object.assign({ steps: plan.steps }, arg)), order = orderSteps(plan.steps, first, known, adj);
    return { order, res: checkRoute(Object.assign({ steps: order }, arg)) };
  };
  const errors = (r) => r.res.problems.filter((p) => p.level === 'error'), stateErrors = (r) => errors(r).filter((p) => STATE.has(p.code)).length;
  const planOf = (x, title) => { const p = { title, steps: list(x.steps), refund: list(x.refund), followed: (x.followed || []).map(str) }; p.now = run(p, taken, free); return p; };
  let R = t.route || {};
  const problems = [], altProblems = [], notes = [...(o.notes || [])];
  // Attribute nodes marked as refunded: the totals of the character still hold them.
  const marked = {}, attrs = new Map([...(R.refund || []), ...((R.alt || {}).refund || [])].filter((r) => r.attr).map((r) => [str(r.id), r.attr]));
  for (const [id, k] of attrs) { const n = byId.get(id); if (n && n.t && !isOn(n)) marked[k] = (marked[k] || 0) + 1; }
  let main = planOf(R, R.title || ''), alt = R.alt ? planOf(R.alt, R.alt.title || 'Second plan') : null;
  for (const k of ['swapped', 'altClosed', 'noRoute', 'plan', 'alt']) delete t[k];

  // The route was made for another character or another state: it is not shown.
  const about = R.about;
  if (about && (main.steps.length || alt)) {
    const other = (a, b) => !!a && !!b && a !== b, own = t.key === 'passive' ? other(about.base, o.base) : t.key === 'ascendancy' && other(about.cls, o.cls), mine = CLASS_TREES.includes(t.key);
    const was = (about.used || {})[t.key] || 0, early = taken.size < was / 2 || (mine && (!o.level || o.level < (about.level || 0) || other(about.cls, o.cls)));
    if (own || (early && (stateErrors(main.now) || (alt && stateErrors(alt.now))))) {
      const count = was + ' nodes taken in this tree' + (about.date ? ' (' + about.date + ')' : '') + '. Now: ';
      t.noRoute = mine ? 'No route for this character. The saved route was made for ' + (about.cls || 'a character') + ', level ' + about.level + ', with ' + count + (o.cls ? o.cls + ', ' : '') + (o.level ? 'level ' + o.level : 'level not known') + ', ' + taken.size + ' nodes.'
        : 'No route for this state of the tree. The saved route was made with ' + count + taken.size + ' nodes.';
      R = Object.assign({}, R, { steps: [], refund: [], alt: null, keep: [] }); if (own) R.notes = [];
      main = planOf(R, ''); alt = null;
    }
  }

  // Two plans use the same refunds, so the steps of one plan can close the other one. The plan with more own steps taken is shown first.
  if (alt) {
    const only = (a, b) => a.steps.filter((s) => !b.steps.some((x) => x.id === s.id)), done = (a, b) => only(a, b).filter((s) => taken.has(s.id)).length;
    const mine = done(main, alt), theirs = done(alt, main);
    if (theirs > mine || (theirs && stateErrors(main.now) && !stateErrors(alt.now))) { [main, alt] = [alt, main]; t.swapped = 1; }
    // The steps of plan b that are taken and not in plan a, and the refunds of b that are done.
    const doneOf = (a, b) => ({ steps: [...new Set([...only(b, a).map((s) => s.id), ...a.followed])].filter((id) => taken.has(id)), refunds: b.refund.filter((r) => byId.has(r.id) && !taken.has(r.id)).map((r) => r.id) });
    // The state without the steps and refunds of the other plan. A plan with no error there was closed by them.
    const without = (a, b) => {
      const x = doneOf(a, b), set = new Set(taken);
      for (const id of x.steps) set.delete(id);
      for (const id of x.refunds) set.add(id);
      return run(a, set, typeof free === 'number' ? Math.max(0, free + x.steps.length - x.refunds.length) : free);
    };
    for (const [a, b] of [[main, alt], [alt, main]]) {
      if (!stateErrors(a.now) || stateErrors(without(a, b))) continue;
      const soft = run(a, taken, free, true);
      if (!stateErrors(soft)) a.now = soft; else if (a === alt) a.closed = true;
    }
    if (alt.closed) { t.altClosed = 1; const x = doneOf(alt, main), names = x.refunds.map((id) => byId.get(id).n + ' (' + id + ')'); notes.push(alt.title + ': closed by ' + (x.steps.length ? 'the steps taken from the ' + (main.title || 'first plan') : 'the refund of ' + names.join(' and ')) + '.'); alt = null; }
  }
  const read = (plan, to, what) => { for (const p of plan.now.res.problems) { if (p.level === 'error') to.push(what + p.text); else if (p.code === 'waits') notes.push(what + p.text); } };

  read(main, problems, '');
  let order = 0, next = null;
  const { order: steps, res } = main.now;
  steps.forEach((step, i) => {
    const n = byId.get(step.id), r = res.steps[i];
    if (!n) return;
    if (step.choice) n.c = step.choice;
    if (r.option) n.v = r.option;
    if (step.reason) n.w = step.reason;
    if (step.harder) n.h = 1;
    if (r.status === 'done') return; // taken: the note stays, no step number
    n.p = ++order;
    n.st = r.id === res.next ? 'next' : r.status === 'open' || r.status === 'gated' ? 'planned' : r.status === 'later' ? 'later' : 'blocked';
    if (r.status === 'gated') n.ask = 1;
    n.pay = payText(r);
    if (r.paidBy && r.paidBy.kind === 'refund') { n.by = r.paidBy.id; if (r.paidBy.lose) n.lose = r.paidBy.lose; if (r.paidBy.check) n.ck = r.paidBy.check; }
    if (n.st === 'next') next = { id: n.id, n: n.n, pay: n.pay, ask: n.ask || 0, by: n.by || '', ck: n.ck || '' };
  });
  // gates and needed nodes of every node of the tree
  for (const n of t.nodes) {
    if (isOn(n)) continue;
    const g = gateOf.get(n.id), lacks = (n.nd || []).filter((x) => !taken.has(x));
    if (g) {
      n.g = g.need;
      const wait = g.need.filter((x) => x.state !== 'proven' && x.state !== 'manual');
      if (wait.length) { n.ask = 1; n.u = wait.map((x) => x.text + ' ' + x.why).join(' '); }
      else if (g.level) n.u = 'Works in areas of level ' + g.level + ' or higher.';
    }
    if (lacks.length) n.u = 'Needs ' + lacks.map((x) => (byId.get(x) || { n: x }).n).join(' and ') + ' first.';
  }
  // Small nodes that only lead to a node with an unproven gate carry the same mark.
  for (const leg of legsOf(steps, known, adj)) {
    const goal = byId.get(steps[leg[leg.length - 1]].id);
    if (!goal || !goal.ask || !goal.g) continue;
    for (const i of leg) { const x = byId.get(steps[i].id); if (x && x !== goal && !isOn(x) && !x.ask) { x.ask = 1; x.g = goal.g; x.u = 'Path to ' + goal.n + (/[.!?]$/.test(goal.n) ? ' ' : '. ') + (goal.u || ''); } }
  }
  if (next && byId.get(next.id).ask) next.ask = 1;
  // notes on nodes outside the route: { id, choice, reason, harder }
  for (const info of R.notes || []) {
    const n = find(info);
    if (!n) continue;
    if (info.choice) { n.c = info.choice; n.v = optionOf(n, info.choice); if (!n.v) problems.push(n.n + ': no option reads "' + info.choice + '".'); }
    if (info.reason) n.w = info.reason;
    if (info.harder) n.h = 1;
  }
  if (alt) {
    read(alt, altProblems, alt.title + ': ');
    let k = 0;
    alt.now.order.forEach((step, i) => {
      const n = byId.get(step.id), r = alt.now.res.steps[i];
      if (!n || r.status === 'done') return;
      n.a = ++k;
      if (step.reason) n.aw = step.reason;
      n.apay = payText(r);
      if (r.paidBy && r.paidBy.kind === 'refund') { n.aby = r.paidBy.id; if (r.paidBy.lose) n.alose = r.paidBy.lose; if (r.paidBy.check) n.ack = r.paidBy.check; }
    });
  }
  // taken nodes to refund: { id, reason, attr }
  const reason = new Map(main.refund.map((r) => [r.id, r.reason]));
  for (const r of res.refunds) {
    const n = byId.get(r.id);
    if (!n || !isOn(n) || r.status !== 'ready') continue;
    n.rf = 1; n.rn = r.short;
    if (r.lose) n.rl = r.lose;
    if (reason.get(r.id)) n.rw = reason.get(r.id);
    if (r.pays) n.rp = r.pays;
  }
  const guide = o.guide ? new Set(o.guide.map(str)) : null, keep = new Set([...(R.keep || []), ...(R.steps || []), ...((R.alt || {}).steps || [])].map((s) => str(s.id)).concat((o.stages || []).map(str))); // stages: passives that only another stage of the guide has
  for (const n of t.nodes) {
    if (n.k === 'start' || n.st) continue;
    n.st = !isOn(n) ? '' : n.rf ? 'refund' : guide && !guide.has(n.id) && !keep.has(n.id) ? 'off' : 'taken';
  }
  Object.assign(t, { next, problems, altProblems, notes });
  if (main.title) t.plan = main.title;
  if (alt) t.alt = alt.title;
  return t;
}

// A text for a page: the node ids in it are left out. nodesOf(id): the nodes with that id. An attribute node has its longer name:
// "Attribute (54818) stays." gives "Attribute node stays.", "Set Attribute (54818) from" gives "Set the attribute node from".
function plain(text, nodesOf) {
  const s = String(text), ids = s.match(/\(\d+\)|\bnode \d+/g);
  if (!ids) return s;
  const quote = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...new Set(ids.map((x) => x.replace(/\D/g, '')))].reduce((t, id) => (nodesOf(id) || []).reduce((u, n) => {
    const own = n.k === 'attribute', name = own ? n.rn || 'Attribute node' : n.n, low = name.charAt(0).toLowerCase() + name.slice(1);
    const out = u.replace(new RegExp('([a-z] )?(?:' + quote(n.n) + '|Node) \\(' + id + '\\)', 'g'), (m, at) => (own && at ? at + 'the ' + low : (at || '') + name));
    return own ? out.replace(new RegExp('\\bof node ' + id + '\\b', 'g'), 'of the ' + low).replace(new RegExp('(ttribute node) ' + id + '\\b', 'g'), '$1') : out;
  }, t), s);
}

return { pointsCheck, gateState, checkRoute, orderSteps, legsOf, adjacency, reach, optionOf, planTree, plain, poolText, ATTR, ASC_POINTS, CLASS_TREES };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RouteCheck;
