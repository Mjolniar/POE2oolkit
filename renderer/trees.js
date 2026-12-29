'use strict';
// Tree maps page: the tabs, the picture (treeDraw.js) and the route column.
// The overlay shows it with live data (window.overlay). scripts/trees/build-trees.js makes the web copy.
// Data: src/treeMaps.js, buildTrees. Every text of a node, step or gate comes from there.
// The steps: RouteCheck.planTree (src/routeCheck.js). It runs again on the page after a mark by hand.
// Suggested points: the plans of src/treeOptimize.js. Where to spend points: DATA.order, from orderPage in the same file. Both need the overlay.
// In the main window the page runs under the bar with ?docked in its address: the title row is hidden there.
// Temple rooms: a page without a map, from DATA.temple (templeRooms in src/treeMaps.js). Its tab stands behind the Temple tree.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== '').map((k) => (typeof k === 'string' ? plain(k) : k))); return e; };
const KIND = { small: 'Small node', attribute: 'Attribute node', notable: 'Notable', keystone: 'Keystone', choice: 'Choice node', jewel: 'Jewel socket', start: 'Start', option: 'Atlas Master option' };
const STORE = 'knight-tree-maps-v1', NAMES = 'knight-tree-maps-names', AIM = 'knight-tree-maps-aim';
const LIVE = !!(window.overlay && window.overlay.treesGet), CHOOSE = LIVE && !!window.overlay.treeOptimize && !!window.overlay.treeChoose;

let DATA = null, tree = null, sc = null, map = null, marks = {}, picture = '', art = null;
const state = { tree: '', find: '', sel: '' };
const kept = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } };
const keep = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (_) { /* no storage */ } };
marks = kept(STORE) || {};

// Marks by hand: on Atlas Master boards, on the web copy, and in the overlay while the game log is missing.
const canMark = (t) => !LIVE || !DATA.log || !!t.board;
const nodesOf = (key) => (treeOf(key) || { nodes: [] }).nodes;
const treeOf = (key) => DATA.trees.find((t) => t.key === key);
// The texts of the data name a node with its id behind it. The page shows the name.
const plain = (s) => (DATA && DATA.trees && s ? RouteCheck.plain(s, (id) => DATA.trees.flatMap((t) => t.nodes.filter((n) => n.id === id))) : s);
// Writes the steps of a tree again with the marks by hand. all: every tree with marks, after new data.
function replan(t) { if (t.rules) RouteCheck.planTree(t, canMark(t) ? marks[t.key] : null); }
function replanAll() { for (const t of DATA.trees) if (canMark(t) && marks[t.key] && Object.keys(marks[t.key]).length) replan(t); }
const isTaken = (n, key) => { const t = treeOf(key), m = canMark(t) && marks[key] && marks[key][n.id]; return m === undefined || m === false ? !!n.t : !!m; };
const taken = (n) => isTaken(n, tree.key);
// The attribute of the attribute nodes: the one that was read, else the one the guide sets. The log does not record it. DATA.attr: { read, guide }, { node id: s, d or i }
const ATTR = { s: 'Strength', d: 'Dexterity', i: 'Intelligence' }, BY_GUIDE = 'The guide sets it. The log does not record it.';
function attributes() {
  const A = DATA.attr, t = treeOf('passive'), R = (t && t.route) || {};
  // A refund of the route that names an attribute that was not read: the node keeps the icon of the open choice.
  const open = new Set([...(R.refund || []), ...((R.alt || {}).refund || [])].filter((r) => r.attr).map((r) => String(r.id)));
  if (A && t) for (const n of t.nodes) if (n.k === 'attribute') { n.at = A.read[n.id] || (open.has(n.id) ? '' : A.guide[n.id]) || ''; n.guided = !!n.at && !A.read[n.id]; }
}
const statsOf = (n) => (ATTR[n.at] ? ['+5 to ' + ATTR[n.at] + (n.guided ? '. ' + BY_GUIDE : '')] : n.s || []);
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// ---------- texts ----------
// What pays for a step, in a few letters.
function payTag(pay, by) {
  if (by) return 'refund';
  const lv = /level (\d+)/i.exec(pay || '');
  if (lv) return 'level ' + lv[1];
  return /^Uses a free/.test(pay) ? 'free point' : /^Costs 0/.test(pay) ? '0 points' : /^Needs a new/.test(pay) ? 'new point' : '';
}
// A choice node shows its pick: the option the route names, or the text of the route.
const pickOf = (n) => (n.k !== 'choice' ? '' : (n.v && (n.o || [])[n.v - 1]) || n.c || '');
const statText = (n) => (pickOf(n) ? 'Choose: ' + pickOf(n) : n.c || (ATTR[n.at] ? '+5 to ' + ATTR[n.at] : (n.s || []).join('; ') || (n.o && n.o.length ? 'One of ' + n.o.length + ' options' : '')));
// The points of a tree: used, total, free. A number the log does not hold is '?'. The passive tree counts nodes against the level.
// Without the game log: a tree with no saved points. Its count is not known.
const unread = (t) => LIVE && !DATA.log && !t.board && !t.nodes.some((n) => n.k !== 'start' && isTaken(n, t.key));
const usedText = (t, sum) => (unread(t) ? '?' + (sum.total ? '/' + sum.total : '') : sum.used + '/' + sum.total);
function pointsOf(p) {
  if (!p) return null;
  const has = (x) => x !== undefined && x !== null, sum = has(p.free) && typeof p.free === 'object' ? Object.values(p.free).reduce((a, b) => a + b, 0) : p.free;
  if (has(p.tracked)) return { used: p.tracked, total: p.level ? p.expected : '?', free: p.level && has(sum) ? sum : '?' };
  return { used: has(p.used) ? p.used : '?', total: has(p.total) ? p.total : '?', free: has(sum) ? sum : has(p.used) && p.used >= p.total ? 0 : '?' }; // a full tree has no free point
}
// Gates. A map to enter or complete, births in the Genesis Tree, or another goal: a boss, a quest step.
const GATE = { map: { a: 'a map', one: 'map', many: 'maps', title: 'Maps to enter first', first: 'map first', say: 'A map must be entered first' }, births: { a: 'births', one: 'group of births', many: 'groups of births', title: 'Births needed first', first: 'births first', say: 'Births are needed first' }, goal: { a: 'a goal', one: 'goal', many: 'goals', title: 'Goals needed first', first: 'goal first', say: 'A goal is needed first' } };
const isShut = (g) => g.state !== 'proven' && g.state !== 'manual';
const kindOf = (list) => (list.length && list.every((g) => g.map) ? 'map' : list.length && list.every((g) => g.each) ? 'births' : 'goal');
const gateOf = (n) => GATE[kindOf((n.g || []).filter(isShut))]; // of a node that waits (n.ask)
const gateWord = (g) => (g.state === 'proven' ? (g.map ? 'entered' : 'done') : g.state === 'manual' ? 'ticked' : g.state === 'entered' ? 'entered' : g.map ? 'not entered' : 'not known');
// What to do for a gate, from its text: 'Requires defeating Atziri in the Temple.' gives 'Defeat Atziri in the Temple.'
const DO = { entering: 'Enter', completing: 'Complete', defeating: 'Defeat', closing: 'Close', starting: 'Start', activating: 'Activate', revealing: 'Reveal' };
function gateText(g) {
  if (g.state === 'proven') return g.text + ' ' + g.why;
  if (g.each) return g.text + ' Tick it if the node is shown.';
  const all = g.text.split(' Or: ').map((t) => t.replace(/^Requires (\w+) /, (m, w) => (DO[w] ? DO[w] + ' ' : m))), enter = all.length === 1 && /^Enter /.test(all[0]);
  const todo = enter ? 'Enter it once.' : all.map((t, i) => (i ? t[0].toLowerCase() + t.slice(1) : t).replace(/\.$/, '')).join(' or ') + '.';
  return (g.state === 'entered' ? g.why + ' ' : '') + todo + (g.state === 'manual' ? '' : ' Tick it if you did.');
}
// ws: a passive of a weapon set of the guide. 1, 2 or 3 for both.
const setName = (n) => (!n.ws ? '' : n.ws === 3 ? 'both weapon sets' : 'weapon set ' + n.ws);
function statusOf(v) { return stateOf(v) + (v.n.ws ? (/\.$/.test(stateOf(v)) ? '' : '.') + ' The guide has it in ' + setName(v.n) + '.' : ''); }
function stateOf(v) {
  const n = v.n;
  if (n.k === 'start') return 'Start';
  if (v.t) return v.st === 'refund' ? 'Taken. Refund it for the route.' : v.st === 'off' ? 'Taken. Not in the guide.' : ((tree.rules || {}).stages || []).includes(n.id) ? 'Taken. The last stage of the guide does not have it, another stage has it.' : n.t ? 'Taken' : 'Taken, marked by hand';
  if (n.p) {
    if (n.k === 'option') return 'Pick ' + n.p + ' of 4';
    return 'Step ' + n.p + (n.st === 'next' ? ', the next one' : n.st === 'later' ? (/level \d/i.test(n.pay || '') ? ', at a later level' : ', needs a new point') : n.st === 'blocked' ? ', failed the route check' : '') + (n.ask ? '. ' + gateOf(n).say : '') + (n.ck ? '. Check first' : '');
  }
  if (n.a) return n.k === 'option' ? 'Swap-in option ' + n.a : (tree.alt || 'Second plan') + ', step ' + n.a;
  return v.lone ? 'No link to the tree' + (n.k === 'notable' ? '. An anointment gives it.' : '.') : 'Not taken';
}

// ---------- route column ----------
// The tree of the class has no route for this guide, and points can still go into it. The Build page lists the points of every guide.
const noPlan = (t) => { const R = t.route || {}; return (t.key === 'passive' || t.key === 'ascendancy') && !t.noRoute && !R.steps && !R.alt && !(t.points && t.points.used >= t.points.total); };
// DATA.routeText: what the route from the build data says (treeOptimize.profileRoute), also when there is none.
const noPlanText = () => DATA.routeText || 'No route is saved for this guide.' + (!LIVE ? '' : ((treeOf('passive') || {}).rules || {}).guide ? ' The Build page lists the next points.' : ' The guide has no passive tree.');
function counts() {
  const box = $('counts'), p = tree.points, planned = tree.nodes.filter((n) => n.p && !taken(n)), cells = [], typed = typedPoints(tree.key);
  const cell = (v, t, title) => { const d = el('div', '', el('b', '', String(v)), el('span', '', t)); if (title) d.title = title; cells.push(d); };
  let text = '';
  if (tree.board) {
    cell(tree.nodes.filter((n) => n.p).length, 'picks'); cell(tree.nodes.filter((n) => n.a).length, 'swap-ins'); cell(tree.nodes.length, 'options');
  } else {
    const cost = planned.filter((n) => !n.z), pool = p && p.free && typeof p.free === 'object', sum = pointsOf(p);
    cell(sum ? usedText(tree, sum) : tree.nodes.filter((n) => n.k !== 'start' && taken(n)).length, 'used', /Marks by hand/.test((p || {}).text) ? 'Marks by hand are counted.' : '');
    if (typed) {
      const i = pointsEntry(tree, 'free '), d = el('label', '', el('span', 'in', i, el('span', 'hint', 'from the game')), el('span', '', 'Free points')); d.title = NO_POINTS; cells.push(d);
    } else cell(sum && !unread(tree) ? sum.free : '?', 'free', sum && sum.free !== '?' ? '' : NO_POINTS);
    if (!noPlan(tree)) cell(unread(tree) && !planned.length ? '?' : cost.length, 'to go', 'Points for the steps that are left.');
    if (p && p.match === false) text = p.text;
    else if (pool) text = unread(tree) ? '' : p.text;
    else if (tree.key === 'passive') {
      const n = { refund: 0, free: 0, level: 0, new: 0 };
      for (const x of cost) n[x.by ? 'refund' : /^Uses a free/.test(x.pay) ? 'free' : /level \d/i.test(x.pay) ? 'level' : 'new']++;
      text = [n.free && plural(n.free, 'free now', 'free now'), n.refund && n.refund + ' from ' + (n.refund === 1 ? 'a refund' : 'refunds'), n.level && n.level + ' from ' + (n.level === 1 ? 'a level' : 'levels'), n.new && n.new + ' without a point'].filter(Boolean).join(', ');
      text = text ? plural(cost.length, 'point', 'points') + ' to go: ' + text + '.' + (cost.some((x) => gainOf(x)) ? ' Gains are estimates.' : '') : '';
    } else if (p && p.typed) text = 'Free points: typed by you. A point used since then is taken off.';
  }
  box.textContent = ''; box.append(...cells);
  $('points').textContent = text;
  const bad = [...new Set([...(tree.data || []), ...(tree.problems || [])])], notes = (tree.notes || []).filter((x) => !ofAlt(x)).join(' ');
  $('check').textContent = tree.board ? '' : plain([LIVE && !DATA.log && 'The game log was not found. ' + (unread(tree) ? 'No nodes are marked as taken.' : 'The marked nodes are the saved ones.'), bad.length && 'Route check: ' + plural(bad.length, 'problem', 'problems') + '.', notes].filter(Boolean).join(' '));
  $('problems').hidden = !bad.length;
  $('problems').textContent = '';
  for (const t of bad) $('problems').append(el('li', '', t));
}

// What a step of the passive tree gains, from the route: an estimate. second: the step of the second plan. '' without a figure.
function gainOf(n, second) {
  if (tree.key !== 'passive') return '';
  const R = tree.route || {}, plans = [R.steps || [], (R.alt || {}).steps || []], s = plans[!!second === !tree.swapped ? 1 : 0].find((x) => String(x.id) === n.id);
  return s ? plain(s.short || s.effect || (/ Estimate: (.+?)\.?$/.exec(s.reason || '') || [])[1] || '') : '';
}
// One line per step. The rest of its text is in the details box after a click.
// name, said: another name and text for the row, for a refund. same: every step waits, the line of the gates says it.
function row(n, num, tag, tone, name, said, same) {
  const b = el('button', n.id === state.sel ? 'on' : '', el('span', 'num', num), el('span', 'nm' + (/^Path to /.test(n.w || '') ? ' via' : ''), name || n.n), el('span', 'st' + (said && !name ? ' gain' : ''), said || statText(n)));
  if (n.ask && !taken(n) && !same) b.append(el('span', 'chip q', gateOf(n).first));
  if ((num === n.p ? n.ck : num === n.a ? n.ack : '') && !taken(n)) b.append(el('span', 'chip q', 'check'));
  if (n.h && !taken(n)) b.append(el('span', 'chip h', 'harder monsters'));
  if (tag) b.append(el('span', 'tag' + (tone ? ' ' + tone : ''), tag));
  b.dataset.id = n.id; b.title = plain((name || n.n) + ': ' + (said ? said + '. ' : '') + statText(n));
  if (n.id === state.sel) b.setAttribute('aria-current', 'true');
  b.addEventListener('click', () => select(n.id, true));
  return el('li', '', b);
}
function fill(list, rows, empty) { list.textContent = ''; if (!rows.length && empty) list.append(el('li', 'empty', empty)); else list.append(...rows); }

// A note about the second plan stands in the box of that plan.
function ofAlt(note) { return !!tree.alt && note.startsWith(tree.alt + ': ') && tree.nodes.some((n) => n.a && !taken(n)); }
function lists() {
  const by = (k) => (a, b) => a[k] - b[k];
  const steps = tree.nodes.filter((n) => n.p && !taken(n)).sort(by('p'));
  $('planName').textContent = (tree.plan || 'Steps') + (steps.length && !tree.board ? ': ' + steps.length : '');
  const same = steps.length > 1 && steps.every((n) => n.ask);
  fill($('route'), steps.map((n) => row(n, n.p, payTag(n.pay, n.by), n.by ? 'bad' : '', '', gainOf(n), same)), tree.noRoute || (noPlan(tree) ? noPlanText() : 'No steps are left in the plan for this tree.'));
  const note = tree.key === 'passive' && !noPlan(tree) ? DATA.routeText || '' : '';
  $('routeNote').hidden = !note;
  $('routeNote').textContent = plain(note);
  const alt = tree.nodes.filter((n) => n.a && !taken(n)).sort(by('a'));
  $('altBox').hidden = !alt.length; map.alt = !!$('altBox').open; // its numbers are on the map while its list is open
  $('altName').textContent = (tree.alt || 'Second plan') + ': ' + alt.length;
  fill($('altRoute'), alt.map((n) => row(n, n.a, payTag(n.apay, n.aby), n.aby ? 'bad' : '', '', gainOf(n, true))));
  const bad = tree.altProblems || [], said = (tree.notes || []).filter(ofAlt).map((x) => x.slice(tree.alt.length + 2));
  $('altNote').hidden = !said.length;
  $('altNote').textContent = plain(said.join(' '));
  $('altBad').hidden = !bad.length;
  $('altBad').textContent = ''; $('altBad').append(...bad.map((x) => el('li', '', x)));
  const stepOf = (n) => (tree.nodes.find((x) => x.id === n.rp) || {}).p || 999, refund = tree.nodes.filter((n) => n.rf && taken(n)).sort((a, b) => stepOf(a) - stepOf(b));
  $('refundBox').hidden = !refund.length;
  fill($('refund'), refund.map((n) => { const s = tree.nodes.find((x) => x.id === n.rp); return row(n, '\u2212', s && s.p ? 'step ' + s.p : '', '', n.rn, n.rl ? 'Lose: ' + n.rl : ''); }));
  const off = tree.nodes.filter((n) => n.st === 'off' && taken(n));
  $('offBox').hidden = !off.length;
  $('offName').textContent = 'Taken, not in the guide: ' + off.length;
  fill($('off'), off.map((n) => row(n, '!', '', '')));
}

// The next step with its reason, what pays for it, and the gate when the log does not prove it.
function nextStep() {
  const box = $('nextBox'), nx = tree.next && tree.nodes.find((n) => n.id === tree.next.id), left = tree.nodes.filter((n) => n.p && !taken(n)).sort((a, b) => a.p - b.p);
  $('goNext').disabled = !left.length || !!tree.board;
  box.textContent = '';
  box.hidden = !!tree.board || !left.length;
  if (box.hidden) return;
  const wait = left[0], gain = (n) => (gainOf(n) ? [el('p', 'gain', 'Gain: ' + gainOf(n) + ' (estimate).')] : []);
  if ((!nx || taken(nx)) && wait.st === 'later' && /^Level \d+\.$/.test(wait.pay || '')) { // no free point: the step for the next level
    const b = el('button', 'go', el('span', 'num', wait.p), el('span', 'nm', wait.n)); b.addEventListener('click', () => select(wait.id, true));
    box.append(el('h2', '', 'Next step'), b, el('p', '', 'At level ' + wait.pay.replace(/\D/g, '') + '. ' + (wait.w || statText(wait))), ...gain(wait));
    return;
  }
  if (!nx || taken(nx)) { box.append(el('h2', '', 'Next step'), el('p', '', 'No step can be taken now. Step ' + left[0].p + ', ' + left[0].n + ': ' + (left[0].pay || ''))); return; }
  const go = el('button', 'go', el('span', 'num', nx.p), el('span', 'nm', nx.n));
  if (nx.ask) go.append(el('span', 'chip q', gateOf(nx).first));
  if (nx.ck) go.append(el('span', 'chip q', 'check'));
  go.addEventListener('click', () => select(nx.id, true));
  const pick = pickOf(nx) ? statText(nx) : '';
  box.append(el('h2', '', 'Next step'), go);
  if (pick) box.append(el('p', 'choose', pick));
  if (nx.w || !pick) box.append(el('p', '', plain(nx.w || statText(nx))), ...gain(nx));
  if (nx.pay && !/^Needs 1 point/.test(nx.pay)) box.append(el('p', nx.by ? 'pay' : '', nx.pay + (nx.lose && !nx.ck ? ' Lose: ' + nx.lose + '.' : '')));
  if (nx.ck) box.append(el('p', 'ask', 'Check first. ' + nx.ck));
  if (nx.ask) box.append(el('p', 'ask', nx.u || ''));
}

// A gate the log cannot prove. The tick opens the steps behind it.
function gateRow(g, more) {
  const words = el('span', '', el('b', '', g.name), el('span', 'chip ' + (g.state === 'manual' ? 'ok' : 'q'), gateWord(g)), more ? el('span', 'more', more) : null, el('span', 'why', gateText(g)));
  if (!LIVE || !window.overlay.treeGate || g.state === 'proven') return el('li', 'gate', words);
  const box = el('input'); box.type = 'checkbox'; box.checked = g.state === 'manual';
  box.addEventListener('change', async () => {
    // A row can hold two gates. A tick opens the first one. Without the tick every ticked gate of the row is closed.
    const at = g.ids.join('|'), on = box.checked;
    for (const id of on ? [g.ids[0]] : g.ticked || g.ids) update(await window.overlay.treeGate(id, on));
    const again = [...document.querySelectorAll('.gate input')].find((x) => x.dataset.at === at); if (again) again.focus();
  });
  box.dataset.at = g.ids.join('|');
  return el('li', 'gate', el('label', '', box, words));
}
function gates() {
  const all = new Map(), waits = tree.nodes.filter((n) => n.p && n.ask && !taken(n)).length;
  for (const n of tree.nodes) if (n.g && !taken(n)) for (const g of n.g) {
    if (g.state === 'proven') continue;
    const k = g.ids.join('|'), x = all.get(k) || { g, steps: 0 };
    if (n.p) x.steps++;
    all.set(k, x);
  }
  const list = [...all.values()].sort((a, b) => b.steps - a.steps);
  $('gateBox').hidden = !list.length;
  // The words name what the steps wait for. Without such a step they name what the other nodes wait for.
  const shut = list.filter((x) => isShut(x.g) && (x.steps || !waits)).map((x) => x.g), kind = GATE[kindOf(shut.length ? shut : list.map((x) => x.g))];
  $('gateName').textContent = waits ? plural(waits, 'step needs ', 'steps need ') + kind.a + ' the log does not show' : shut.length ? plural(shut.length, kind.one, kind.many) + ' the log does not show' : 'Ticked by hand';
  $('gateTitle').textContent = kind.title;
  fill($('gates'), list.map((x) => gateRow(x.g, x.steps ? plural(x.steps, 'step', 'steps') : '')));
}

// ---------- suggested points ----------
// PLAN: the last result { state, damage, defence } of the optimiser. DATA.plan: { state, enemy, enemies, gemLevels, used }, the input it belongs to now.
// used: the plan that is the route: { profile, name, state, at }, or null. A result with another state is out of date.
let PLAN = null, busy = 0, asked = '', aim = '', pair = [];
// failed: the text after a message without an answer, for the suggested points and for the points of the trees.
const failed = { plan: '', order: '' };
// WANT: the last choice of each key that is sent and not answered yet, { key: { value } }. The page shows it, and the next message starts from it.
const WANT = {};
const want = (key, saved) => (WANT[key] ? WANT[key].value : saved);
const gemLevels = () => want('gemLevels', DATA.plan.gemLevels);
const enemy = () => want('enemy', DATA.plan.enemy);
const freePoints = () => want('points', Object.fromEntries(DATA.order.trees.filter((t) => t.free !== null).map((t) => [t.key, t.free])));
const ranking = () => want('rank', DATA.order.ranking.map((x) => x.id));
const canPlan = () => CHOOSE && !!DATA.log && !!DATA.plan && tree.key === 'passive' && !inRooms();
const current = () => !!PLAN && PLAN.state === DATA.plan.state;
// Sends one message to the overlay. The answer holds the page data, and the plans when they were made again.
// At the start only the state lines and the buttons change: the browser moves the focus to the next entry after this call.
async function send(call, key, value) {
  const part = key === 'rank' || key === 'points' ? 'order' : 'plan', mine = { value }, answered = () => { if (WANT[key] === mine) delete WANT[key]; };
  if (key) WANT[key] = mine;
  failed[part] = ''; busy++; holdFocus(heads);
  try {
    const r = await call();
    if (!r || !r.data) throw new Error('no data');
    answered();
    if (r.plan) PLAN = r.plan;
    update(r.data);
  } catch (_) {
    answered();
    failed[part] = key ? 'The change failed. The saved values are shown.' : 'The calculation failed.';
    if (key) { let d = DATA; try { d = (await window.overlay.treesGet()) || d; } catch (_e) { /* the last data stays */ } update(d); }
  } finally { busy--; holdFocus(heads); }
  keepPlan();
}
const choose = (key, value) => send(() => window.overlay.treeChoose(key, value), key, value);
const calculate = () => { asked = DATA.plan.state; return send(() => window.overlay.treeOptimize()); };
// The plans are made when the passive tree is on screen and its nodes, the gear or a choice changed. One try for each state.
function keepPlan() { if (canPlan() && !busy && !current() && asked !== DATA.plan.state && document.visibilityState !== 'hidden') calculate(); }

const pct = (n) => (n > 0 ? '+' : '') + (n || 0).toFixed(1) + '%';
const range = (a, b) => (a === b ? '' : ' (' + pct(a) + ' to ' + pct(b) + ')');
// Damage, and the damage taken, each with its low and high end. The figure of the goal comes first.
function gainText(e) {
  const d = e.damage, t = e.defence, l = ['Damage ' + pct(d.base) + range(d.min, d.max) + '.', 'Damage taken ' + pct(-t.base) + range(-t.max, -t.min) + '.'];
  return (aim === 'defence' ? l.reverse() : l).join(' ');
}
const casesOf = (e) => { const x = aim === 'defence' ? e.defence : e.damage; return x.min === x.max ? '' : 'Lowest: ' + x.low + '. Highest: ' + x.high + '.'; };
const ATTRS = [['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence']];
const attrText = (a) => ATTRS.filter(([k]) => a[k]).map(([k, name]) => name + ' ' + (a[k] > 0 ? '+' : '') + a[k]).join(', ');
const sentences = (t) => t.split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean);
const attrName = (n) => (ATTRS.find(([k]) => k === n.attr) || [])[1];
// wanted: the build data name this node.
const named = (n) => (n.k !== 'attribute' ? [n.n, (n.s || []).join('; ')].filter(Boolean).join(': ') : 'Attribute node' + (attrName(n) ? ', ' + attrName(n) : '')) + (n.wanted ? ' (in the build data)' : '');
// What the player reads in the game before the move, one sentence for each line. '' when nothing is open.
const readFirst = (m) => sentences([...m.refund.filter((n) => n.attrFrom === 'guide').map((n) => 'Attribute node: the guide sets it to ' + (attrName(n) || 'an attribute') + '. The log does not record it.'), m.check || ''].filter(Boolean).join(' '));
const movesOf = (r) => (r && r.ok ? [...r.moves, ...r.checks] : []);
const idsOf = (m) => [...m.refund, ...m.take].map((n) => n.id);
// Rows of a label and its text. A list as text: one line for each entry.
function facts(rows) { return rows.filter((r) => r[1] && r[1].length).flatMap(([a, b]) => [el('span', a === 'check' ? 'chip q' : 'lab', a), Array.isArray(b) ? el('span', 'val', ...b.map((t) => el('span', 'ln', t))) : el('span', 'val', b)]); }

// One move: what is refunded, what is taken, the gain, the attributes and what to read first. A click shows its nodes on the map.
function moveRow(m) {
  const first = readFirst(m), free = m.take.length - m.refund.length, on = idsOf(m).join() === pair.join();
  const refund = [...m.refund.map(named), free > 0 ? 'Uses ' + plural(free, 'free point', 'free points') : ''].filter(Boolean);
  const loses = m.refund.flatMap((n) => n.notScored || []), gains = m.take.flatMap((n) => n.notScored || []);
  const b = el('button', on ? 'on' : '', el('span', 'num', m.n), el('span', 'facts', ...facts([
    ['Refund', refund], ['Take', m.take.map(named)], ['Estimate', gainText(m.effect)], ['Attributes', attrText(m.attrs)],
    ['Not counted', [gains.length ? 'Gained: ' + gains.join('; ') + '.' : '', loses.length ? 'Lost: ' + loses.join('; ') + '.' : ''].filter(Boolean)], ['check', first.length ? ['Read first:', ...first] : '']
  ])));
  b.dataset.id = 'move-' + m.n; b.title = casesOf(m.effect);
  if (on) b.setAttribute('aria-current', 'true');
  b.addEventListener('click', () => showMove(m));
  return el('li', '', b);
}
// Both ends of a move: the refunded and the taken nodes are marked and fill the map. The details show the taken node.
function showMove(m) {
  const ids = idsOf(m).filter((id) => sc.byId.has(id));
  state.find = ''; $('find').value = ''; search();
  select(m.take[m.take.length - 1].id, false, ids);
  map.fit(ids.map((id) => sc.byId.get(id)), 400, .3);
}

// The state lines and the buttons of both sections. No list and no entry is written.
function heads() {
  $('orderState').textContent = failed.order;
  if (!canPlan()) return;
  const r = PLAN && PLAN[aim], old = !!PLAN && !current(), list = movesOf(r), used = DATA.plan.used, same = !!r && !!used && used.profile === aim && used.state === PLAN.state;
  $('planState').textContent = busy ? 'Calculating.' : failed.plan || (old ? 'The tree, the gear or a choice changed since this result.' : !PLAN ? 'No result yet.' : r.ok && list.length ? '' : plain(r.text));
  $('again').hidden = !!busy || !(failed.plan || old || !PLAN);
  $('usePlan').hidden = !r || !r.ok;
  $('usePlan').disabled = !r || !r.ok || !!busy || old || same || !(list.length || r.later.length);
  $('usePlan').textContent = same ? 'This plan is the route' : 'Use as the route';
}
function better() {
  const box = $('betterBox');
  box.hidden = !canPlan();
  heads();
  if (box.hidden) return;
  const P = DATA.plan, r = PLAN && PLAN[aim], list = movesOf(r), used = P.used;
  for (const b of $('aims').children) b.setAttribute('aria-pressed', String(b.dataset.key === aim));
  if ($('enemy').children.length !== P.enemies.length) { $('enemy').textContent = ''; for (const x of P.enemies) { const o = el('option', '', x.name); o.value = x.id; $('enemy').append(o); } }
  $('enemy').value = enemy();
  $('planBody').hidden = !r || !r.ok;
  $('gemBox').hidden = !r || !r.ok || !r.gems.length;
  $('baseBox').hidden = !r || !r.ok;
  const ofData = !!used && used.profile === 'build'; // the route comes from the build data
  $('fileRoute').hidden = !used || ofData;
  $('fileRoute').textContent = DATA.routeText ? 'Use the route of the build data' : 'Use the saved route';
  if (!r || !r.ok) return;
  $('routeNow').textContent = 'Route now: ' + (ofData || (!used && DATA.routeText && !noPlan(tree)) ? 'from the build data' : used ? used.name + ' plan of ' + new Date(used.at).toLocaleDateString('sv') : tree.noRoute || noPlan(tree) ? 'none' : 'the saved route') + '.';
  const last = list[list.length - 1], moved = list.reduce((s, m) => s + m.changes, 0), free = list.reduce((s, m) => s + m.take.length - m.refund.length, 0), later = r.later.reduce((s, x) => s + x.take.length, 0);
  $('planSum').hidden = !last;
  $('planSum').textContent = '';
  if (last) $('planSum').append(...facts([['Estimate', gainText(last.total)], ['Moves', list.length + (r.checks.length ? ', ' + r.checks.length + ' with a check' : '')], ['Points moved', String(moved)], ['Free points', free ? free + ' used' : '']]));
  fill($('moves'), list.map(moveRow));
  $('planLater').textContent = later ? 'The route also gets ' + plural(later, 'step', 'steps') + ' for later levels.' : '';
  // The gems of an attribute that a move takes, and the gems with a typed level. The other gems limit refunds that are not in the plan.
  const takes = new Set(ATTRS.filter(([k]) => list.some((m) => m.attrs[k] < 0)).map((x) => x[1])), near = r.gems.filter((g) => g.level || g.needs.some((x) => takes.has(x.attr))), rest = near.length ? r.gems.filter((g) => !near.includes(g)) : [];
  fill($('gems'), (near.length ? near : r.gems).map(gemRow));
  fill($('gemsMore'), rest.map(gemRow));
  $('gemMore').hidden = !rest.length;
  $('gemRest').textContent = 'Other gems (' + rest.length + ')';
  const end = (k) => list.reduce((s, m) => s + (m.attrs[k] || 0), 0), about = r.attrs.from === 'estimate' ? 'about ' : '';
  $('basis').textContent = '';
  $('basis').append(...[
    last ? casesOf(last.total) : '',
    ...r.attrs.rows.map((x, i) => x.attr + ': ' + (x.have === null ? 'the total is not known' : about + x.have + (end(ATTRS[i][0]) ? ', ' + about + (x.have + end(ATTRS[i][0])) + ' after all moves' : '')) + '. Need ' + x.need + '. ' + x.why).map((t) => t.trim()),
    ...r.attrs.warnings, ...r.assumptions.map((x) => x.text), ...r.notes
  ].filter(Boolean).map((t) => el('li', '', t)));
}
// One gem whose attribute need limits a refund. An empty entry: the level is not known.
function gemRow(g) {
  const i = entry('gem ' + g.name, gemLevels()[g.name], 1, 40, (n) => choose('gemLevels', withKey(gemLevels(), g.name, n)));
  return el('li', '', el('label', '', el('span', 'nm', g.name), i), el('span', 'st', (g.level ? '' : 'Counted at level ' + g.counted + ': ') + g.needs.map((x) => x.need + ' ' + x.attr).join(', ') + (g.level ? ' needed.' : '.')));
}
const withKey = (all, key, n) => { const o = Object.assign({}, all); if (n === null) delete o[key]; else o[key] = n; return o; };
// A number entry. save(n) runs once for each new number, n is null for an empty entry. dataset.was: the number that is saved or sent.
// An entry that is written again while it is typed gets no change event from the browser, so the end of the focus counts too.
let writing = false; // a list is being written: the events of its old entries do not count
function entry(key, value, low, high, save) {
  const i = el('input'); i.type = 'number'; i.min = String(low); i.max = String(high); i.placeholder = '?'; i.dataset.key = key;
  i.value = i.dataset.was = value === undefined || value === null ? '' : String(value);
  const done = () => {
    if (writing || i.value === i.dataset.was) return;
    const n = whole(i, low, high);
    if (i.value === i.dataset.was) return;
    i.dataset.was = i.value; save(n);
  };
  i.addEventListener('change', done); i.addEventListener('blur', done);
  return i;
}
// The whole number in an entry, held between two limits. null when the entry is empty. The entry shows the result.
function whole(i, low, high) {
  const n = i.value.trim() === '' ? NaN : Math.round(Number(i.value)), v = Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : null;
  i.value = v === null ? '' : String(v);
  return v;
}

// ---------- where to spend points ----------
const NO_POINTS = 'The game log does not hold this number. Read it on the atlas screen.';
// The free points of a tree are typed: an atlas tree of the order.
const typedPoints = (key) => !!(CHOOSE && DATA.log && DATA.order && DATA.order.trees.some((t) => t.key === key));
function pointsEntry(t, id) {
  const i = entry(id + t.key, freePoints()[t.key], 0, 100, (n) => choose('points', withKey(freePoints(), t.key, n)));
  i.setAttribute('aria-label', (t.name || t.title) + ': free points'); i.title = NO_POINTS;
  return i;
}
function order() {
  const o = DATA.order, box = $('orderBox');
  box.hidden = !typedPoints(tree.key);
  if (box.hidden) return;
  heads();
  fill($('orders'), o.trees.map(orderRow));
  ranks();
}
// The ranking. A click shows its new order before the answer comes.
function rankBy(l) { choose('rank', l); holdFocus(ranks); }
function ranks() {
  const o = DATA.order, reset = !ranking().length; // reset: the default order is asked for and not known yet, the buttons wait
  const all = [...o.ranking, ...o.rest], ids = reset ? o.ranking.map((x) => x.id) : ranking(), rest = all.filter((x) => !ids.includes(x.id)), byUser = WANT.rank ? !reset : o.byUser;
  $('orderFrom').textContent = byUser ? 'Your order' : 'Default order';
  fill($('ranks'), ids.map((id) => all.find((x) => x.id === id)).filter(Boolean).map((x, i) => {
    const b = (key, sign, label, off, l) => { const e = el('button', '', sign); e.dataset.key = key + ' ' + x.id; e.setAttribute('aria-label', label); e.title = label; e.disabled = off || reset; e.addEventListener('click', () => rankBy(l())); return e; };
    const swap = (to) => () => { const l = ids.slice(); [l[i], l[to]] = [l[to], l[i]]; return l; };
    return el('li', '', el('span', 'num', i + 1), el('span', 'nm', x.name), b('up', '\u2191', 'Move ' + x.name + ' up', i === 0, swap(i - 1)), b('down', '\u2193', 'Move ' + x.name + ' down', i === ids.length - 1, swap(i + 1)), b('out', '\u00d7', 'Remove ' + x.name + ' from the ranking', ids.length === 1, () => ids.filter((y) => y !== x.id)));
  }));
  const was = $('rankMore').value;
  $('rankMore').textContent = '';
  for (const x of rest) { const e = el('option', '', x.name); e.value = x.id; $('rankMore').append(e); }
  if (rest.length) $('rankMore').value = rest.some((x) => x.id === was) ? was : rest[0].id;
  $('rankMore').hidden = $('rankAdd').hidden = !rest.length;
  $('rankAdd').disabled = reset;
  $('rankReset').hidden = !byUser;
}
// One atlas tree: its free points and the steps they pay for. Without a number: the first step.
function orderRow(t) {
  const at = (id) => (treeOf(t.key) || tree).nodes.find((n) => n.id === id) || {}, names = t.next.map((n) => n.n + (n.ask ? ' (' + gateOf(at(n.id)).first + ')' : '')), i = pointsEntry(t, 'points ');
  const go = t.next.length ? el('button', t.free !== null && !t.paid ? 'wait' : '', names.join(', ')) : el('span', 'st', 'No step is left.');
  if (t.next.length) {
    go.title = (t.free === null ? 'First step: ' : t.paid ? 'Next steps: ' : 'No free point. First step: ') + names.join(', ') + '. Steps left: ' + t.left + '.'; go.dataset.key = 'next ' + t.key;
    go.addEventListener('click', () => { if (t.key !== tree.key) { location.hash = t.key; show(t.key); } select(t.next[0].id, true); });
  }
  const li = el('li', t.key === tree.key ? 'on' : '', el('span', 'nm', t.name), i, go);
  if (t.key === tree.key) li.setAttribute('aria-current', 'true');
  return li;
}

// The gate on a path, for the text of its cost.
const waitOn = (p) => { const x = p.ids.map((i) => sc.byId.get(i).n).find((n) => n.ask); return x ? ' ' + gateOf(x).say + '.' : ''; };
function details() {
  const box = $('sel'), v = state.sel && sc.byId.get(state.sel);
  box.textContent = ''; box.hidden = !v;
  if (!v) return;
  const n = v.n, x = el('button', 'x', '\u00d7'); x.setAttribute('aria-label', 'Close the details'); x.addEventListener('click', () => { select(''); $('map').focus(); });
  box.append(el('div', 'top', el('h3', '', n.n), x), el('div', 'kind', KIND[n.k] || 'Node'));
  if (statsOf(n).length) box.append(el('ul', '', ...statsOf(n).map((s) => el('li', '', s))));
  if (n.o && n.o.length) box.append(el('div', 'kind', 'Options'), el('ul', '', ...n.o.map((o, i) => el('li', n.v === i + 1 ? 'pick' : '', o))));
  const dl = el('dl'), line = (a, b) => { if (b) dl.append(el('dt', '', a), el('dd', '', b)); };
  line('Status', statusOf(v));
  line('Pick', n.o && n.v ? '' : n.c);
  if (!v.t) line('Points', n.p ? n.pay : n.apay);
  if (!v.t && !n.p && !n.a) { const p = TreeDraw.pathTo(sc, v.id); if (p) line('Path', plural(p.cost, 'point', 'points') + ' from the taken nodes.' + waitOn(p)); }
  if (!v.t && (n.p || n.a) && gainOf(n, !n.p)) line('Gain', gainOf(n, !n.p) + ' (estimate)');
  if (!v.t) line('Check first', n.p ? n.ck : n.ack);
  line(v.st === 'refund' ? 'Refund' : 'Reason', v.st === 'refund' ? n.rw : plain((n.s || []).reduce((t, s) => t.replace(s + '.', ''), n.w || n.aw || '').trim())); // the stats stand above
  if (v.st === 'refund' && n.rp && sc.byId.has(n.rp)) line('Pays for', sc.byId.get(n.rp).n.n);
  if (n.u && (!(n.g || []).length || (n.nd || []).length)) line('First', n.u);
  // A node with a lock: the nodes it needs, and the option one of them needs. The log does not say which option is active.
  const byId = new Map(nodesOf(v.key).map((x) => [x.id, x])), needs = (n.nd || []).map((id) => byId.get(id)).filter(Boolean), lacks = needs.filter((x) => !isTaken(x, v.key));
  if (!v.t && !n.u && lacks.length) line('First', 'Needs ' + lacks.map((x) => x.n).join(' and ') + ' first.');
  if (n.lk && needs[0]) line('Option', needs[0].n + ': ' + n.lk);
  line('Note', n.h && !v.t ? 'Harder monsters.' : '');
  if (v.st === 'refund') line('Lose', n.rl);
  box.append(dl);
  if (!v.t && n.g && n.g.length) box.append(el('ul', 'gates', ...n.g.map((g) => gateRow(g))));
  const t = treeOf(v.key);
  if (n.k !== 'start' && canMark(t)) {
    const b = el('button', 'mark', v.t ? 'Mark as not taken' : 'Mark as taken');
    b.addEventListener('click', () => {
      const m = marks[t.key] || (marks[t.key] = {}), want = !v.t;
      if (want === !!n.t) delete m[n.id]; else m[n.id] = want ? 1 : 0;
      remark(t);
    });
    box.append(b);
  }
}

// A mark changed: the steps, the points and the states are written again.
function remark(t) { keep(STORE, marks); replan(t); TreeDraw.setStates(sc, isTaken); holdFocus(header); refresh(); }

// The column is written again after a change. The focus stays on the same row, also when the row moved to another list. When the row is gone,
// the row at its place gets the focus, on the same kind of button. A button that hides or stops hands the focus to a control beside it.
function holdFocus(write) {
  const a = document.activeElement, box = a && a.closest ? a.closest('ol, ul, nav, #counts') : null, key = box && (a.dataset.id || a.dataset.key), at = box && box.id, typed = a && a.value;
  const li = key && at ? a.closest('li') : null, place = li ? [...$(at).children].indexOf(li) : -1, outer = writing, name = (x) => x.dataset.id || x.dataset.key || '';
  writing = true;
  try { write(); } finally { writing = outer; }
  if (a && /^(rankAdd|rankReset|usePlan|fileRoute|again)$/.test(a.id) && (a.hidden || a.disabled)) {
    const c = a.id.startsWith('rank') ? $('rankMore') : [...$('aims').children].find((x) => x.dataset.key === aim);
    if (!c.hidden) c.focus({ preventScroll: true });
    return;
  }
  if (!key || !at) return;
  let b = [...$(at).querySelectorAll('button, input'), ...$('lists').querySelectorAll('button, input')].find((x) => name(x) === key);
  if (!b) {
    const rows = [...$(at).children], row = rows[Math.min(place, rows.length - 1)], all = row ? [...row.querySelectorAll('button, input')].filter((x) => !x.disabled) : [];
    b = all.find((x) => name(x).split(' ')[0] === key.split(' ')[0]) || all[0] || (at === 'ranks' && !$('rankMore').hidden ? $('rankMore') : null);
    if (b) b.focus({ preventScroll: true });
    return;
  }
  if (b.type === 'number' && typed !== a.dataset.was) b.value = typed; // typed and not in the new data
  if (b.disabled) b = [...b.closest('li').querySelectorAll('button')].find((x) => !x.disabled) || b;
  b.focus({ preventScroll: true });
}

function refresh() {
  holdFocus(() => { counts(); nextStep(); gates(); better(); order(); lists(); details(); });
  $('reset').hidden = !(canMark(tree) && marks[tree.key] && Object.keys(marks[tree.key]).length);
  $('treeNote').textContent = tree.note || '';
  // The passive tree and the ascendancy have one set of images, the other trees have a second one (DATA.art.atlas).
  const drawn = tree.key === 'passive' || tree.key === 'ascendancy', set = drawn ? DATA.art : DATA.art && DATA.art.atlas, bare = !!set && !(art && art[drawn ? 'ok' : 'atlas']);
  $('artNote').hidden = !bare;
  $('artNote').textContent = !bare ? '' : set.ok ? (art && art.done ? 'The tree images did not load. The nodes are drawn as shapes.' : '') : set.text;
  const v = DATA.version;
  $('keyNote').textContent = (LIVE && DATA.log ? 'Taken nodes follow the game log.' : 'Marks by hand are saved in this ' + (LIVE ? 'window' : 'browser') + ' only.') + (v && v.passive ? ' Tree data ' + v.passive + '.' : '') +
    (drawn && DATA.attr && Object.keys(DATA.attr.guide).length ? ' Attribute nodes: red Strength, green Dexterity, blue Intelligence, as the guide sets them. The log does not record the attribute.' : '');
  map.path = pathOf(state.sel); map.redraw();
  keepPlan();
}

// ---------- temple rooms ----------
// The user ticks the cards of Xipocado's Console. HAND: { cards: { room id: number of cards }, n: placements, 0 for the default, atziri: true or false,
// names: [the Unique on each Reliquary card] }, saved in this window.
const ROOMS = 'rooms', HAND_STORE = 'knight-temple-cards', MOST_CARDS = 6, LAST = 90;
let HAND = null;
const inRooms = () => state.tree === ROOMS;
const isPage = (key) => (key === ROOMS ? !!DATA.temple : !!treeOf(key));
function readHand() {
  const k = kept(HAND_STORE) || {}, whole_ = (v, most) => (Number.isInteger(v) && v > 0 && v <= most ? v : 0), cards = {};
  for (const r of DATA.temple.restricted) { const n = whole_((k.cards || {})[r.id], r.max || MOST_CARDS); if (n) cards[r.id] = n; }
  HAND = { cards, n: whole_(k.n, MOST_CARDS), atziri: k.atziri !== false, names: (Array.isArray(k.names) ? k.names : []).slice(0, MOST_CARDS).map((x) => String(x || '').slice(0, 60)) };
}
// true or false for a node of a tree. null: the log was not read.
function nodeTaken(key, n) { const t = treeOf(key); return !t || !n || unread(t) ? null : isTaken(n, key); }
const templeNode = (id) => { const t = treeOf('temple'); return nodeTaken('temple', t && t.nodes.find((n) => n.id === id)); };
const placements = () => HAND.n || 1 + (templeNode('56804') ? 1 : 0);
// 858 Ex (2.3 Div)
function money(ex) { const div = DATA.temple.prices.div, r = (v) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10)); return r(ex) + ' Ex' + (div && ex >= div ? ' (' + r(ex / div) + ' Div)' : ''); }
// The Unique with this name: the whole name, else the one name that starts with it.
function uniqueOf(text) {
  const U = DATA.temple.prices.uniques, q = String(text || '').trim().toLowerCase().replace(/\u2019/g, "'"), all = q ? Object.keys(U) : [], hit = all.find((n) => n.toLowerCase() === q), near = hit || q.length < 3 ? [] : all.filter((n) => n.toLowerCase().startsWith(q)), name = hit || (near.length === 1 ? near[0] : '');
  return name ? { name, low: U[name][0], high: U[name][1], listings: U[name][2] } : null;
}
// The biome nodes of the atlas tree: { got: taken nodes, or null without the log, text }
function biomeOf(r) {
  const t = treeOf('atlas'), l = t ? t.nodes.filter((n) => n.n === r.biome + ' Adept' || n.n === r.biome + ' Mastery') : [];
  if (!l.length || unread(t)) return { got: null, text: 'It adds the taken ' + r.biome + ' nodes of the atlas tree.' };
  const got = l.filter((n) => isTaken(n, 'atlas'));
  if (!got.length) return { got, text: 'No ' + r.biome + ' node of the atlas tree is taken. It adds nothing.' };
  return { got, text: got.map((n) => (n.k !== 'choice' ? n.n + ': ' + r.gain + '.' : n.n + ': ' + (pickOf(n) ? pickOf(n) + ', if you picked the option of the guide.' : 'the option you picked.'))).join(' ') };
}
// One card with its place in the order: { r, i, at, ex, name, why, info }. i: 0 for the first card of a room, 1 for the second. A low place is better.
// why: the reason in one or two sentences. info: the part of it that comes from the prices or the atlas tree.
// The places are the ranks of data/temple-rooms.json. A card with a known price goes by the price: 1 Divine Orb or more stands before the vaults with a
// random reward, under a tenth of it stands behind the biomes.
function cardOf(r, i, name) {
  const P = DATA.temple.prices, u = r.unique ? uniqueOf(name) : null, ex = u ? u.low : (r.item && P.items[r.item]) || 0, out = { r, i, at: r.rank, ex, name: r.name, why: r.why || '', info: '' };
  const tab = DATA.temple.restricted.find((x) => x.id === 'tablets');
  if (r.id === 'royal') { if (HAND.atziri) out.at = 0; else { out.at = LAST + 9; out.why = 'Fight Atziri is off. The room has no other use.'; } return out; }
  if (r.biome) {
    const b = biomeOf(r); out.why = out.info = b.text;
    if (b.got && !b.got.length) out.at = LAST;
    if (i) { out.at = LAST + 5; out.why = 'The biome counts once.'; }
    return out;
  }
  if (ex && P.div) out.at = ex >= P.div ? 2 : ex >= P.div / 10 ? tab.rank : 12.5;
  if (u) { out.name = r.name + ': ' + u.name; out.why = out.info = 'It asks ' + (u.high > u.low ? money(u.low) + ' to ' + money(u.high) + ' by base' : money(u.low)) + '. ' + plural(u.listings, 'unsold offer', 'unsold offers') + '.'; }
  else if (r.unique) {
    out.info = P.uniqueList ? P.uniqueList.over + ' of ' + P.uniqueList.n + ' Uniques ask 1 Div or more, half ask under ' + money(P.uniqueList.half) + '.' : '';
    out.why = (name && name.trim() ? 'No price for "' + name.trim() + '". ' : 'Type the Unique on the card. ') + out.info;
  } else if (ex) { out.info = r.item + ': ' + money(ex) + '.'; out.why = r.why.replace(/\.$/, '') + ': ' + money(ex) + '.'; }
  const l = r.list && P.lists[r.list];
  if (l) { out.info = l.over + ' of the ' + l.n + ' ' + r.listName + ' with a price are at 1 Div or more, half are under ' + money(l.half) + '. Chances are not known.'; out.why = r.why + ' ' + out.info; }
  return out;
}
const byPlace = (a, b) => a.at - b.at || b.ex - a.ex || a.r.rank - b.r.rank || a.i - b.i;
function handCards() { return DATA.temple.restricted.flatMap((r) => Array.from({ length: HAND.cards[r.id] || 0 }, (_, i) => cardOf(r, i, r.unique ? HAND.names[i] : ''))).sort(byPlace); }

// The rows are written again after a change. The focus stays on the control with the same key.
function redo(write) {
  const a = document.activeElement, key = a && a.dataset && a.dataset.key;
  write();
  const b = key && [...$('rooms').querySelectorAll('button, input')].find((x) => x.dataset.key === key);
  if (b && b !== document.activeElement) b.focus({ preventScroll: true });
}
function change(f) { f(HAND); keep(HAND_STORE, HAND); redo(roomsTop); }
function keyed(b, name) { b.dataset.key = name; return b; }
function handRow(r) {
  const n = HAND.cards[r.id] || 0, b = keyed(el('button', 'card', el('span', 'nm', r.name.replace(' Research:', ':')), n > 1 ? el('span', 'num', 'x' + n) : r.biome || !r.kind ? null : el('span', 'st', r.kind)), 'card ' + r.id), li = el('li', n ? 'on' : '', b);
  b.setAttribute('aria-pressed', String(!!n)); b.title = r.name + '. ' + r.effect + ' ' + r.reward;
  b.addEventListener('click', () => change((H) => { if (n) delete H.cards[r.id]; else H.cards[r.id] = 1; }));
  if (n && (r.max || MOST_CARDS) > n) { const m = keyed(el('button', 'more', '+'), 'more ' + r.id); m.setAttribute('aria-label', 'One more card: ' + r.name); m.title = 'One more card of this room'; m.addEventListener('click', () => change((H) => { H.cards[r.id] = n + 1; })); li.append(m); }
  return li;
}
// The name on each Reliquary card. A letter writes the picks again, the fields stay.
function nameRows() {
  const r = DATA.temple.restricted.find((x) => x.unique), n = (r && HAND.cards[r.id]) || 0;
  return Array.from({ length: n }, (_, i) => {
    const f = keyed(el('input'), 'name ' + i), say = 'Unique on Reliquary card' + (n > 1 ? ' ' + (i + 1) : '');
    f.type = 'text'; f.value = HAND.names[i] || ''; f.placeholder = 'Name on the card'; f.setAttribute('list', 'uniqueNames'); f.setAttribute('aria-label', say); f.spellcheck = false;
    f.addEventListener('input', () => { HAND.names[i] = f.value.slice(0, 60); keep(HAND_STORE, HAND); picks(); });
    return el('li', '', el('label', 'field', el('span', '', say), f));
  });
}
function picks() {
  const all = handCards(), n = placements(), top = all.slice(0, n), rest = all.slice(n), names = rest.map((c) => c.name), div = DATA.temple.prices.div;
  const open = all.length > n && all.some((c) => c.r.unique && !c.ex); // a Unique without a price can change the picks
  fill($('picks'), top.map((c, i) => el('li', '', el('span', 'num', i + 1), el('span', 'nm', c.name), el('span', 'why', c.why))), 'Tick the cards that the console shows.');
  $('pickLeft').textContent = !all.length ? '' : rest.length ? 'Not placed, in order: ' + [...new Set(names)].map((x) => { const k = names.filter((y) => y === x).length; return x + (k > 1 ? ' x' + k : ''); }).join(', ') + '.' + (open && div ? ' A Unique of 1 Div or more goes before the vaults with a random reward. One of ' + money(div / 10) + ' or more goes level with the Tablet Research Vault, the higher price first.' : '') : all.length < n ? plural(n - all.length, 'placement is', 'placements are') + ' left.' : '';
  $('pickSaid').textContent = top.map((c, i) => i + 1 + ': ' + c.name).join('. ');
}
function roomsTop() {
  const n = placements();
  $('placeN').textContent = '';
  for (let i = 1; i <= MOST_CARDS; i++) { const b = keyed(el('button', '', i), 'place ' + i); b.setAttribute('aria-pressed', String(i === n)); b.addEventListener('click', () => change((H) => { H.n = i; })); $('placeN').append(b); }
  $('atziri').checked = HAND.atziri;
  $('handClear').disabled = !Object.keys(HAND.cards).length;
  fill($('hand'), DATA.temple.restricted.map(handRow));
  fill($('named'), nameRows());
  picks();
  restrictedList();
}
function roomRow(num, name, kind, lines, r) {
  return el('li', '', el('span', 'num', num), el('div', 'what', el('b', '', name), kind ? el('span', 'chip', kind) : null, ...lines.filter(Boolean).map((t) => el('span', 'ln', t))), el('div', 'facts', ...facts([['Place if', r.good], ['Skip if', r.skip]]), el('span', 'lab', 'Source'), el('span', 'val src', r.src.map((k) => DATA.temple.sources[k].short).join(', '))));
}
function restrictedList() {
  const l = DATA.temple.restricted.map((r) => cardOf(r, 0, '')).sort(byPlace);
  fill($('restricted'), l.map((c, i) => roomRow(i + 1, c.r.name, c.r.kind, [c.r.effect, 'Reward: ' + c.r.reward, c.info], c.r)));
}
// A room card: its values up to the tier that can be reached, what it gives at Tier 3, its neighbours.
function cardList() {
  const T = DATA.temple, P = T.prices, top = templeNode('9471') === false ? 3 : 4;
  $('roomTiers').textContent = 'A card shows the name of its tier. ' + (top === 3 ? 'Rooms stop at Tier 3: Transcendent Progress is not taken.' : 'Tier 4 needs the node Transcendent Progress.');
  fill($('roomCards'), T.rooms.map((r) => {
    const upTo = r.values ? r.values.slice(0, top - r.from + 1) : [], cost = (r.item || []).filter((n) => P.items[n]).map((n) => n + ' ' + money(P.items[n]));
    return roomRow(r.rank, r.name, r.also || '', [
      r.names ? r.names.slice(0, upTo.length).join(', ') : '',
      r.values ? r.stat + ': ' + upTo.join(', ') + ' at Tier ' + r.from + ' to ' + (r.from + upTo.length - 1) + '.' : r.stat + '.',
      r.three ? 'Tier 3: ' + r.three : '', r.device || '',
      r.item ? 'The Tier 3 device as an item: ' + (cost.length ? cost.join(', ') : r.item.join(', ')) + '.' + (r.oneOf ? ' Which one the forge gives is not known before.' : '') : '',
      'Upgraded by: ' + r.up.replace(/\.$/, '') + '.' + (r.gives ? ' Upgrades: ' + r.gives + '.' : ''), r.turns || ''
    ], r);
  }).concat(T.fixed.map((r) => el('li', 'fixed', el('span', 'num', ''), el('div', 'what', el('b', '', r.name), el('span', 'chip', 'Fixed place'), el('span', 'ln', r.text))))));
}
function roomsPage() {
  const T = DATA.temple, P = T.prices;
  if (!HAND) readHand();
  redo(() => {
    const names = Object.keys(P.uniques).sort(); // one entry for each Unique, written once for each price table
    if ($('uniqueNames').children.length !== names.length) { $('uniqueNames').textContent = ''; for (const n of names) { const o = el('option'); o.value = n; $('uniqueNames').append(o); } }
    roomsTop();
  });
  $('roomJudged').textContent = 'The order is a judgement for ' + T.for + '. No source has drop counts. Rooms: game ' + T.game + '. ' + (P.at ? 'Prices: poe.ninja. Currency, runes and gems: exchange rates of ' + P.at + '. ' : 'No stored prices. ') + (P.uniquesAt ? 'Uniques: asks of ' + P.uniquesAt + ', these are unsold offers.' : '');
  $('templeNodes').textContent = '';
  $('templeNodes').append(...facts(T.nodes.map((n) => { const on = templeNode(n.id); return [n.name, (on === null ? 'The log was not read. ' : on ? 'Taken. ' : 'Not taken. ') + (on ? n.yes : n.no)]; })));
  cardList();
  $('medallions').textContent = ''; $('medallions').append(...facts(T.medallions.map((m) => [m.name, m.text])));
  fill($('roomRules'), T.rules.map((t) => el('li', '', t)));
  fill($('roomSources'), Object.values(T.sources).map((s) => el('li', '', s.name + ': ' + s.of + ', read ' + s.read + '.')));
  fill($('roomOpen'), T.open.map((t) => el('li', '', t)));
}
// The map and the route column make room for the page, and come back with the next tree.
function showRooms() {
  state.tree = ROOMS;
  tree = treeOf('temple') || DATA.trees[0];
  for (const [id, off] of [['stage', true], ['side', true], ['rooms', false]]) $(id).hidden = off;
  markTab();
  roomsPage();
}

// ---------- picture ----------
const pathOf = (id) => { const p = id && TreeDraw.pathTo(sc, id); return p ? new Set(p.ids) : null; };
const real = () => sc.nodes.filter((v) => v.key === tree.key);
function fitMine() {
  if (tree.board) return map.fit(sc.nodes, 160);
  if (tree.key === 'ascendancy') return map.fit([{ x: 0, y: 0, r: 1600 }], 0);
  const mine = real().filter((v) => v.t || v.n.p || v.n.a);
  map.fit(mine.length > 1 ? mine : real(), 260);
}
// both: the nodes of a move, marked together on the map.
function select(id, go, both) {
  state.sel = id && sc.byId.has(id) ? id : '';
  if (both || pair.length) { pair = both || []; mark(); }
  map.sel = state.sel;
  if (state.sel && go && !tree.board) map.focus(state.sel);
  holdFocus(() => { better(); lists(); details(); });
  const line = $('lists').querySelectorAll('ol.route button.on')[0];
  if (line && line.scrollIntoView && line.getClientRects().length) line.scrollIntoView({ block: 'nearest' });
  map.path = pathOf(state.sel); map.redraw();
  const v = state.sel && sc.byId.get(state.sel);
  $('said').textContent = v ? plain(v.n.n + (/[.!?]$/.test(v.n.n) ? ' ' : '. ') + statusOf(v) + '. ' + statsOf(v.n).join('. ')) : '';
}
let tipId = '';
function hover(v, x, y) {
  const tip = $('tip'), id = v ? v.id : '';
  if (id !== tipId) {
    tipId = id;
    map.path = pathOf(v && !v.t ? id : state.sel); map.redraw();
    tip.textContent = '';
    if (v) {
      tip.append(el('b', '', v.n.n), ...statsOf(v.n).slice(0, 12).map((s) => el('span', '', s)), !v.t && pickOf(v.n) ? el('span', 'choose', statText(v.n)) : '', el('span', 'state', statusOf(v)));
      if (!v.t && !v.n.p && !v.n.a) { const p = TreeDraw.pathTo(sc, id); if (p) tip.append(el('span', 'state', 'Path: ' + plural(p.cost, 'point', 'points'))); }
    }
  }
  tip.style.display = v ? 'block' : 'none';
  if (!v) return;
  const { w, h } = map.size();
  tip.style.left = Math.max(4, Math.min(x + 14, w - (tip.offsetWidth || 300) - 8)) + 'px';
  tip.style.top = (y + 18 + (tip.offsetHeight || 60) > h ? Math.max(4, y - 12 - (tip.offsetHeight || 60)) : y + 18) + 'px';
}
function build() {
  const both = tree.key === 'passive' || tree.key === 'ascendancy';
  picture = both ? 'passive' : tree.key;
  sc = TreeDraw.scene(both ? DATA.trees.filter((t) => t.key === 'passive' || t.key === 'ascendancy') : [tree], { art: DATA.art, cls: DATA.cls || '' });
  TreeDraw.setStates(sc, isTaken);
  map.set(sc);
  if (!sc.byId.has(state.sel)) state.sel = '';
  map.sel = state.sel; tipId = '';
  search();
}
// The marked nodes: what the search found, else the nodes of the chosen move.
function mark() { const l = found.length || state.find.trim() ? found : pair.filter((id) => sc.byId.has(id)); map.hits = l === found || l.length ? new Set(l) : null; }
// The nodes that hold the search text. Enter goes to the next one.
let found = [];
function search() {
  const q = state.find.trim().toLowerCase();
  found = q ? sc.nodes.filter((v) => v.n.k !== 'start' && [v.n.n, ...(v.n.s || []), ...(v.n.o || [])].some((s) => String(s || '').toLowerCase().includes(q))).map((v) => v.id) : [];
  mark();
  const i = found.indexOf(state.sel);
  $('hits').textContent = q ? (i >= 0 ? i + 1 + ' of ' + found.length : found.length + ' found') : '';
  map.redraw();
}

const markTab = () => { for (const b of $('tabs').children) { const on = b.dataset.key === state.tree; b.setAttribute('aria-current', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; } };
function show(key, stay) {
  if (key === ROOMS && DATA.temple) { if (!stay) $('rooms').scrollTop = 0; return showRooms(); }
  for (const [id, off] of [['stage', false], ['side', false], ['rooms', true]]) $(id).hidden = off;
  tree = treeOf(key) || DATA.trees[0];
  state.tree = tree.key;
  if (!sc || picture !== (tree.key === 'ascendancy' ? 'passive' : tree.key)) build();
  markTab();
  for (const id of ['fitMine', 'goNext', 'names']) $(id).hidden = !!tree.board; // a board has no points, no next step, and always its names
  $('map').setAttribute('aria-label', tree.title + ' map');
  legend();
  if (!stay) {
    if (state.sel && !tree.nodes.some((n) => n.id === state.sel)) { state.sel = ''; map.sel = ''; } // a node of the tab that was left
    fitMine(); $('lists').scrollTop = 0;
  }
  refresh();
}
// The tree another page asked for, once: DATA.open = { key, n }, n counts the requests. '' without a new one.
let asks = 0;
function opened() { const o = DATA.open; if (!o || o.n === asks) return ''; asks = o.n; if (!isPage(o.key)) return ''; if (location.hash !== '#' + o.key) location.hash = o.key; return o.key; }
// New data from the overlay: the view, the selection and the tab stay.
// The page Temple rooms has no map: the next tree is drawn again when it is opened.
function update(d) { if (!d) return; DATA = d; attributes(); replanAll(); const to = opened(); if (to) state.tree = to; holdFocus(header); if (inRooms() && DATA.temple) { picture = ''; show(ROOMS, !to); return; } tree = treeOf(state.tree) || DATA.trees[0]; build(); show(tree.key, !to); images(); }

function images() {
  if (art || !DATA.art) return;
  art = { ok: false, done: false };
  TreeDraw.loadArt(DATA.art, (i) => { art = Object.assign(i, { done: true }); map.img = i; legend(); if (tree && !inRooms()) refresh(); });
}

// The key is drawn with the same code as the map. A dashed mark: what the steps of this tree wait for.
function legend() {
  const waits = tree ? tree.nodes.filter((n) => n.p && n.ask && !taken(n)) : [], say = waits.length ? gateOf(waits[0]).say : tree && tree.nodes.some((n) => n.p && n.ck && !taken(n)) ? 'Read the check of the step first' : GATE.map.say;
  const rows = [
    [{ k: 'small', t: 1 }, 'Taken'],
    [{ k: 'small', p: 1, st: 'next' }, 'Next step'],
    [{ k: 'small', p: 2, st: 'planned' }, 'Planned step with its number'],
    [{ k: 'small', p: 3, st: 'planned', ask: 1 }, 'Dashed: ' + say[0].toLowerCase() + say.slice(1)],
    [{ k: 'small', p: 4, st: 'later' }, 'Needs a later level'],
    [{ k: 'small', a: 1 }, 'Second plan'],
    [{ k: 'small', t: 1, rf: 1 }, 'Refund'],
    [{ k: 'small', t: 1, st: 'off' }, 'Taken, not in the guide'],
    ...(art && (art.ok || art.atlas) ? [] : [[{ k: 'choice' }, 'Diamond: keystone or choice node']]), // the images have round frames
  ];
  const dpr = window.devicePixelRatio || 1;
  $('legend').textContent = '';
  for (const [n, text] of rows) {
    const c = el('canvas'); c.width = 34 * dpr; c.height = 34 * dpr; c.setAttribute('aria-hidden', 'true');
    const one = TreeDraw.scene([{ key: 'key', nodes: [Object.assign({ id: 'k', x: 0, y: 0, n: '', s: [] }, n)], edges: [] }], {});
    TreeDraw.paint(c.getContext('2d'), one, { x: 15, y: 19, s: n.k === 'choice' ? .15 : .225 }, { w: 34, h: 34, dpr, names: false });
    $('legend').append(c, el('span', '', text));
  }
}

function header() {
  const c = DATA.character, cls = (c && c.cls) || DATA.cls || (DATA.cls !== '' ? '' : c && c.name ? 'class not known' : 'Class not known'), who = [c && c.name, cls, c && 'level ' + c.level].filter(Boolean).join(', '); // the web copy has no name
  $('sub').textContent = (who ? who + '. ' : '') +
    (LIVE ? '' : `Taken nodes read from the game log on ${DATA.built}.`);
  const tabs = $('tabs'); tabs.textContent = '';
  for (const t of DATA.trees) {
    const name = t.key === 'atlas' ? 'Atlas' : t.title.replace(/^(?:Atlas(?: Master)?|Ascendancy): /, '');
    const b = el('button', '', el('span', '', name), t.points ? el('span', 'ct', usedText(t, pointsOf(t.points))) : null);
    b.dataset.key = t.key;
    b.setAttribute('aria-current', t.key === state.tree ? 'true' : 'false'); b.tabIndex = t.key === state.tree ? 0 : -1;
    b.addEventListener('click', () => { if (location.hash !== '#' + t.key) location.hash = t.key; show(t.key); });
    tabs.append(b);
    if (t.key === 'temple' && DATA.temple) tabs.append(roomsTab());
  }
}
function roomsTab() {
  const b = keyed(el('button', '', el('span', '', 'Temple rooms')), ROOMS), on = inRooms();
  b.title = 'Which rooms to place in Atziri\'s Temple'; b.setAttribute('aria-current', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1;
  b.addEventListener('click', () => { if (location.hash !== '#' + ROOMS) location.hash = ROOMS; show(ROOMS); });
  return b;
}

// Arrow keys move through the buttons of a list.
function arrows(box, back, on) {
  box.addEventListener('keydown', (e) => {
    const d = e.key === on ? 1 : e.key === back ? -1 : 0, all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement);
    if (!d || i < 0) return;
    const b = all[(i + d + all.length) % all.length]; e.preventDefault(); b.focus(); if (box.id === 'tabs') b.click();
  });
}
function wire() {
  map = TreeDraw.attach($('map'), { onSelect: (id) => { select(id); if (state.find) search(); }, onHover: hover });
  map.top = () => (($('tools') && $('tools').offsetHeight) || 34) + 10; // the tools take one or two rows
  const mid = () => { const { w, h } = map.size(); return [w / 2, h / 2]; };
  $('zin').addEventListener('click', () => map.zoomAt(...mid(), 1.35));
  $('zout').addEventListener('click', () => map.zoomAt(...mid(), 1 / 1.35));
  $('fitMine').addEventListener('click', fitMine);
  $('fitAll').addEventListener('click', () => map.fit(sc.nodes, 300));
  $('altBox').addEventListener('toggle', () => { map.alt = !!$('altBox').open; map.redraw(); });
  $('goNext').addEventListener('click', () => { const n = (tree.next && tree.nodes.find((x) => x.id === tree.next.id && !taken(x))) || tree.nodes.filter((x) => x.p && !taken(x)).sort((a, b) => a.p - b.p)[0]; if (n) select(n.id, true); });
  const names = (on) => { map.names = on; $('names').setAttribute('aria-pressed', String(on)); map.redraw(); };
  names(kept(NAMES) !== false);
  $('names').addEventListener('click', () => { names(!map.names); keep(NAMES, map.names); });
  $('find').addEventListener('input', (e) => { state.find = e.target.value; search(); });
  $('find').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !found.length) return;
    const i = found.indexOf(state.sel), n = e.shiftKey ? (i <= 0 ? found.length : i) - 1 : (i + 1) % found.length;
    select(found[n], true); search();
  });
  $('reset').addEventListener('click', () => { delete marks[tree.key]; remark(tree); });
  arrows($('tabs'), 'ArrowLeft', 'ArrowRight');
  aim = kept(AIM) === 'defence' ? 'defence' : 'damage';
  for (const b of $('aims').children) b.addEventListener('click', () => { aim = b.dataset.key; keep(AIM, aim); if (pair.length) select(state.sel); else better(); });
  $('enemy').addEventListener('change', (e) => choose('enemy', e.target.value));
  $('usePlan').addEventListener('click', () => choose('route', aim));
  $('fileRoute').addEventListener('click', () => choose('route', ''));
  $('again').addEventListener('click', calculate);
  addEventListener('visibilitychange', keepPlan);
  $('rankAdd').addEventListener('click', () => rankBy([...ranking(), $('rankMore').value]));
  $('rankReset').addEventListener('click', () => rankBy([]));
  for (const id of ['route', 'altRoute', 'refund', 'off', 'moves']) arrows($(id), 'ArrowUp', 'ArrowDown');
  $('atziri').addEventListener('change', () => change((H) => { H.atziri = $('atziri').checked; }));
  $('handClear').addEventListener('click', () => { change((H) => { H.cards = {}; H.names = []; }); $('hand').querySelectorAll('button')[0].focus(); });
  addEventListener('hashchange', () => { const k = location.hash.slice(1); if (k && k !== state.tree && isPage(k)) show(k); });
}

async function start(saved) {
  if (/[?&]docked\b/.test(location.search || '')) document.body.className = 'docked';
  try {
    DATA = LIVE ? await window.overlay.treesGet() : await (await fetch('trees.json')).json();
    $('wait').hidden = true;
  } catch (err) {
    $('wait').hidden = true; document.body.className = ''; // the title row holds the text
    $('sub').textContent = 'The tree data did not load. Reload the page.';
    return;
  }
  attributes(); replanAll();
  legend(); wire(); header();
  if (LIVE) window.overlay.onTrees(update);
  if (saved && saved.find) { state.find = saved.find; $('find').value = saved.find; }
  show(opened() || location.hash.slice(1) || (saved && saved.tree) || 'passive');
  images();
  if (saved && saved.sel) select(saved.sel);
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => state);
}
if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start); else start((window.claude && window.claude.hot && window.claude.hot.data) || {});
