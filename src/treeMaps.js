// Tree maps: builds the data drawn by renderer/trees.html.
// Trees: the passive tree (the character's side of it), the ascendancy tree, the main atlas tree, the six league
// atlas trees and the Genesis Tree. Each node carries its state, read from the game log and the planned route.
// Reads files only.
//   data/tree.js, data/tree-index.json   passive and ascendancy trees (official export, scripts/import-tree.js)
//   data/atlas-tree.json                 atlas trees (poe2db export 1.0, stat texts of game 1.0.1.2.2, orbit radii of the official export)
//   data/genesis-tree.json               Genesis Tree (poe2db export, 1.0, orbit radii of the official export)
//   data/atlas-gates.json                what each atlas node requires, and how the log shows it
//   data/tree-routes.json                planned next nodes per tree (optional)
//   data/tree-art.json, data/tree-art/   image coordinates and images. The images are not in git.
//   data/temple-rooms.json               rooms and cards of Atziri's Temple for the page Temple rooms

'use strict';

const fs = require('fs');
const path = require('path');
const routeCheck = require('./routeCheck');
const attrCheck = require('./attrCheck');

const DATA = path.join(__dirname, '..', 'data');
// The text of the game starts after the first bracket. A chat line has a name there and is read as nothing.
const PASSIVE_RE = /^(?<at>\S+ \S+) [^\]]*\] Successfully (?<what>(?:un)?allocated) passive skill id: (?<id>[^,]+), name: (?<title>.*\S)\s*$/;
const LEVEL_RE = /^[^\]]*\] : (?<who>.+?) \((?<cls>[^)]+)\) is now level (?<level>\d+)/;
const LOGIN = '.login.pathofexile'; // a line with it starts a login: the game reads the character list again
const PARTY_RE = /^[^\]]*\] : (\S+) has (?:joined|left) the area\./; // another player
const POINT_RE = /^(\S+ \S+) [^\]]*\] : You have received (an?|\d+) (.+?) Skill Points?\./;
const AREA_RE = /^(\S+ \S+) [^\]]*\] (?:Generating level \d+ area "([^"]+)"|\[SCENE\] Set Source \[(?!\(null\))(.+?)\])/;
const LEAGUE = /^Atlas(Breach|Expedition|Delirium|Abyss|Incursion|Ritual)/;

const clean = (s) => String(s || '')
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, '')
  .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
  .replace(/\[([^\]]+)\]/g, '$1')
  .replace(/''/g, '"') // the name of a modifier
  .replace(/\s+/g, ' ').trim();
const r1 = (n) => Math.round(n * 10) / 10;

// What the game log says, in the order it was written. The log is read in 8 MB pieces.
// state: {
//   taken: Map internal id -> { name, at, seq }      allocated nodes of every tree, for the character below
//   character: { name, cls, level }                  the character with the most level lines
//   quest, weapon: number                            passive and weapon set points the character received
//   levels: Map name -> { name, cls, level, n, first }  every name with a level line. n lines, first: the first level seen
//   parts: [{ names, area, zones, ev, own }]         the log from one login to the next. zones: the names of the areas in their order
//   party: Set of names                              players that joined or left an area. The user's own character never does
//   points: { breach: [{ n, at }], ... }             league atlas points from pinnacle bosses. Points from maps are not logged.
//   womb: { rings, belts, amulets, currency }        Genesis Tree points received
//   areas: Map area id or name -> { at, n }          first entry and number of entries
//   lines: Map gate id -> date                       log lines that open a gate
//   objectives: Map quest step -> date               quest steps read by a screen scan
//   changed: date of the last level, point or node change of the character
// }
// The lines for passive nodes and passive points name no character. They count for the character that levels between the
// same two logins, see ownersOf. The Atlas trees and the Genesis Tree count for every character.
const newPart = () => ({ names: new Map(), area: 0, zones: [], ev: [], own: '' });
function newState() {
  return { taken: new Map(), character: null, seq: 0, levels: new Map(), quest: 0, weapon: 0, points: {}, womb: {}, areas: new Map(), lines: new Map(), objectives: new Map(), changed: '', read: {}, parts: [newPart()], party: new Set(), stale: false };
}
const partOf = (st) => { st.parts = st.parts && st.parts.length ? st.parts : [newPart()]; return st.parts[st.parts.length - 1]; };
let shared = null; // internal ids of the Atlas trees and the Genesis Tree
const isShared = (id) => { if (!shared) { const c = load(); shared = new Set([...Object.values(c.atlas.nodes), ...Object.values(c.genesis.nodes)].filter((n) => n && n.id).map((n) => n.id)); } return shared.has(id); };
function applyPassive(st, kind, id, name, at) {
  id = String(id).trim();
  const seq = kind === 'allocated' ? st.seq++ : st.seq;
  partOf(st).ev.push({ kind, id, name, at: at || '', seq });
  if (kind === 'allocated') st.taken.set(id, { name, at: at || '', seq });
  else st.taken.delete(id);
  if (at) st.changed = at;
}
// The names of the user's own characters: first level line at level 2 or lower, or the most level lines. A party member's
// level lines are in the log too: a name that joined or left an area is left out.
function ownNames(st) {
  const all = [...st.levels.values()], most = all.reduce((a, b) => (!a || b.n > a.n ? b : a), null);
  return new Set(all.filter((c) => (c.first <= 2 && !(st.party && st.party.has(c.name))) || c === most).map((c) => c.name));
}
// Sets own on each part. want: the character the caller asks for. A part with a level line of it is its part. Else the own
// character with the most level lines there. Without a level line: the one character whose level fits the areas, else the
// character of the part before. Such a part goes to another character when its nodes fit that one better.
// The passives beside each passive, by the names of the log. A passive beside a class start has its own name in the list.
let beside = null;
function besideOf() {
  if (beside) return beside;
  const { idx } = load(), log = new Map(Object.entries(idx.sid).map(([k, v]) => [String(v), k])), starts = new Set(Object.values(idx.starts).map(String));
  beside = new Map();
  const add = (a, b) => { const x = log.get(String(a)), y = starts.has(String(b)) ? x : log.get(String(b)); if (!x || !y) return; if (!beside.has(x)) beside.set(x, []); beside.get(x).push(y); };
  for (const [a, b] of idx.adj) { add(a, b); add(b, a); }
  return beside;
}
function ownersOf(st, want) {
  const names = ownNames(st), level = new Map(), has = new Map();
  if (want && st.levels.has(want)) names.add(want);
  const nodesOf = (n) => { if (!has.has(n)) has.set(n, new Set()); return has.get(n); };
  const each = (p, set) => { let odd = 0; for (const e of p.ev) { if (e.id === undefined || isShared(e.id)) continue; const on = e.kind === 'allocated'; if (set.has(e.id) === on) odd++; else if (on && besideOf().has(e.id) && !besideOf().get(e.id).some((x) => x === e.id || set.has(x))) odd++; if (on) set.add(e.id); else set.delete(e.id); } return odd; };
  // Lines that do not fit a character: a refund of a node it does not have, a new node it has already or has none beside.
  const odd = (p, n) => each(p, new Set(nodesOf(n)));
  let last = '';
  for (const p of st.parts) {
    const here = [...p.names].filter(([n]) => names.has(n)).sort((a, b) => (b[0] === want) - (a[0] === want) || b[1].n - a[1].n || (b[0] === last) - (a[0] === last));
    if (here.length) p.own = here[0][0];
    else {
      const fits = p.area && level.size > 1 ? [...level].filter(([, lv]) => (p.area >= 65 ? lv >= 60 : Math.abs(lv - p.area) <= 10)) : [];
      p.own = fits.length === 1 ? fits[0][0] : last;
      const off = p.own && level.size > 1 ? odd(p, p.own) : 0;
      if (off) p.own = [...level.keys()].map((n) => [n, odd(p, n)]).reduce((a, b) => (b[1] < a[1] ? b : a), [p.own, off])[0];
    }
    for (const [n, x] of p.names) if (names.has(n)) level.set(n, x.level);
    if (p.own && names.size > 1) each(p, nodesOf(p.own));
    last = p.own || last;
  }
  const first = (st.parts.find((p) => p.own) || {}).own || '';
  for (const p of st.parts) if (!p.own) p.own = first;
  return names;
}
// What one character has: { taken, quest, weapon, changed, character, others: number of the user's other characters in the log }.
function viewOf(st, name) {
  const names = ownersOf(st, name), c = st.levels.get(name), one = names.size <= 1 && (!name || names.has(name));
  const v = { taken: new Map(), quest: 0, weapon: 0, changed: '', character: c ? { name: c.name, cls: c.cls, level: c.level } : null, others: [...names].filter((n) => n !== name).length };
  for (const p of st.parts) for (const e of p.ev) {
    const mine = one || p.own === name;
    if (e.id !== undefined) {
      if (!mine && !isShared(e.id)) continue;
      if (e.kind === 'allocated') v.taken.set(e.id, { name: e.name, at: e.at, seq: e.seq }); else v.taken.delete(e.id);
    } else if (e.n && !mine) continue;
    else if (e.n) v[e.what] += e.n;
    else if (e.level && e.level !== name) continue;
    if (e.at) v.changed = e.at;
  }
  return v;
}
// The names of the areas one character was in, in the order of the log.
function zonesOf(st, name) {
  const names = ownersOf(st, name), one = names.size <= 1 && names.has(name);
  return st.parts.filter((p) => one || p.own === name).flatMap((p) => p.zones || []);
}
// Brings taken, quest, weapon, changed and character up to date after new log lines.
function settle(st) {
  if (!st.stale) return;
  st.stale = false;
  const best = [...st.levels.values()].reduce((a, b) => (!a || b.n > a.n ? b : a), null), v = viewOf(st, best ? best.name : '');
  st.taken = v.taken; st.quest = v.quest; st.weapon = v.weapon; st.changed = v.changed; st.character = v.character;
}
const WOMB = { ring: 'rings', belt: 'belts', amulet: 'amulets', currency: 'currency', breachstone: 'breachstones' };
function applyPoints(st, at, n, what) {
  const mine = what === 'Passive' ? 'quest' : what === 'Weapon Set Passive' ? 'weapon' : '';
  partOf(st).ev.push(mine ? { at, n, what: mine } : { at });
  if (mine) return;
  let m = what.match(/^(\w+) Atlas$/);
  if (m) { const k = m[1].toLowerCase(); (st.points[k] = st.points[k] || []).push({ n, at }); return; }
  m = what.match(/^Genesis Tree (\w+)$/);
  if (m) { const k = WOMB[m[1].toLowerCase()] || m[1].toLowerCase(); st.womb[k] = (st.womb[k] || 0) + n; }
}
// A new character with the name of a deleted one: the lines so far belong to the old one. It keeps its level in its name.
function retire(st, c) {
  const old = c.name + ' (' + c.level + ')';
  st.levels.delete(c.name);
  st.levels.set(old, Object.assign({}, c, { name: old }));
  for (const p of st.parts) {
    if (p.names.has(c.name)) { p.names.set(old, p.names.get(c.name)); p.names.delete(c.name); }
    for (const e of p.ev) if (e.level === c.name) e.level = old;
  }
  st.parts.push(newPart());
}
function applyLine(st, line) {
  let m;
  if (line.indexOf('passive skill id') >= 0) {
    const g = (PASSIVE_RE.exec(line) || {}).groups;
    if (g) { applyPassive(st, g.what, g.id, g.title, g.at); st.stale = true; }
  } else if (line.indexOf(' is now level ') > 0) {
    const g = (LEVEL_RE.exec(line) || {}).groups;
    if (!g) return;
    const level = Number(g.level), before = st.levels.get(g.who);
    if (before && level <= 2 && before.level > 2) retire(st, before);
    const part = partOf(st), char = st.levels.get(g.who) || { name: g.who, n: 0, first: level }, seen = part.names.get(g.who) || { n: 0 };
    Object.assign(char, { cls: g.cls, level, n: char.n + 1 });
    Object.assign(seen, { level, n: seen.n + 1 });
    st.levels.set(g.who, char);
    part.names.set(g.who, seen);
    part.ev.push({ at: line.slice(0, 19), level: g.who });
    st.stale = true;
  } else if (line.indexOf('You have received ') > 0) {
    m = line.match(POINT_RE);
    if (m) { applyPoints(st, m[1], /^an?$/.test(m[2]) ? 1 : Number(m[2]), m[3]); st.stale = true; }
  } else if (line.indexOf('Generating level ') > 0 || line.indexOf('[SCENE] Set Source [') > 0) {
    m = line.match(AREA_RE);
    if (!m) return;
    const k = m[2] || m[3], a = st.areas.get(k), lv = line.match(/Generating level (\d+) area/);
    if (lv) partOf(st).area = Math.max(partOf(st).area, Number(lv[1]));
    if (m[3]) { const z = partOf(st).zones; if (z[z.length - 1] !== m[3]) z.push(m[3]); }
    if (a) a.n++; else st.areas.set(k, { at: m[1], n: 1 });
  } else if (line.indexOf('Async connecting to ') > 0 && line.indexOf(LOGIN) > 0) {
    const p = partOf(st);
    if (p.ev.length || p.area) st.parts.push(newPart());
  } else if (line.indexOf(' the area.') > 0) {
    m = line.match(PARTY_RE);
    if (m && !st.party.has(m[1])) { st.party.add(m[1]); if (st.levels.has(m[1])) st.stale = true; }
  } else if (line.indexOf('[Ritual] ') > 0) {
    for (const [id, g] of Object.entries(load().gates.gates || {})) if (g.line && !st.lines.has(id) && line.indexOf(g.line) > 0) st.lines.set(id, line.slice(0, 19));
  }
}
// Quest steps in the text of a screen scan. at: date text.
function applyScan(st, text, at) {
  const t = String(text || '').replace(/\s+/g, ' ');
  for (const side of ['Northern', 'Southern', 'Eastern']) {
    const key = 'Close the ' + side + ' Abyssal Wounds';
    if (!st.objectives.has(key) && new RegExp(side + '.{0,3}abyssal.{0,3}wounds', 'i').test(t)) st.objectives.set(key, at || '');
  }
}
// Reads what a file gained since the last call. A file that got shorter is read from the start.
function readNew(st, key, file, onLine) {
  const r = st.read[key] && st.read[key].file === file ? st.read[key] : (st.read[key] = { file, pos: 0 });
  const fd = fs.openSync(file, 'r');
  let got = false;
  try {
    const size = fs.fstatSync(fd).size, CH = 8 * 1024 * 1024;
    if (size < r.pos) r.pos = 0;
    while (r.pos < size) {
      const len = Math.min(CH, size - r.pos), buf = Buffer.alloc(len), last = r.pos + len === size;
      fs.readSync(fd, buf, 0, len, r.pos);
      const end = buf.lastIndexOf(10) + 1; // the rest of an unfinished line is read again next time
      if (!end) break;
      r.pos += end; got = true;
      for (const line of buf.toString('utf8', 0, end).split(/\r?\n/)) onLine(line);
      if (last) break;
    }
  } finally { fs.closeSync(fd); }
  return got;
}
// Brings the state up to date. files: { log: Client.txt, scans: scans.log of the capture folder }. A missing file is skipped.
// A log that is shorter than what was read is a new log: what the old one said is dropped, so no line counts twice.
function refresh(st, files) {
  let got = false;
  const f = files || {}, r = f.log && st.read.log;
  if (r && r.file === f.log) { try { if (fs.statSync(f.log).size < r.pos) { const { scans } = st.read; Object.assign(st, newState(), { objectives: st.objectives, read: scans ? { scans } : {} }); } } catch (_) { /* no log */ } }
  if (f.log) { try { got = readNew(st, 'log', f.log, (line) => applyLine(st, line)) || got; } catch (_) { /* no log */ } }
  if (f.scans) {
    let at = '';
    try {
      got = readNew(st, 'scans', f.scans, (line) => {
        const m = line.match(/^===== (\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
        if (m) at = m[1] + ' ' + m[2] + ' UTC'; else if (/abyssal/i.test(line)) applyScan(st, line, at);
      }) || got;
    } catch (_) { /* no scans */ }
  }
  settle(st);
  return got;
}
function readTakenFile(file) { const st = newState(); if (!fs.existsSync(file)) throw new Error('not found: ' + file); refresh(st, { log: file }); return st; }

let cache = null; // parsed data files
function load() {
  if (cache) return cache;
  const src = fs.readFileSync(path.join(DATA, 'tree.js'), 'utf8');
  cache = {
    T: JSON.parse(src.slice(src.indexOf('{', src.indexOf('POE2_TREE')), src.lastIndexOf('}') + 1)),
    idx: JSON.parse(fs.readFileSync(path.join(DATA, 'tree-index.json'), 'utf8')),
    atlas: JSON.parse(fs.readFileSync(path.join(DATA, 'atlas-tree.json'), 'utf8')),
    genesis: JSON.parse(fs.readFileSync(path.join(DATA, 'genesis-tree.json'), 'utf8')),
    gates: JSON.parse(fs.readFileSync(path.join(DATA, 'atlas-gates.json'), 'utf8')),
  };
  return cache;
}

// A tree from a poe2db export: positions from group, orbit and orbit index.
function fromExport(d, pick, startName, taken) {
  const R = d.constants.orbitRadii, SP = d.constants.skillsPerOrbit;
  const all = Object.values(d.nodes).filter((n) => n && n.id && d.groups[n.group]);
  const pos = new Map();
  for (const n of all) {
    const g = d.groups[n.group];
    const a = 2 * Math.PI * n.orbitIndex / SP[n.orbit];
    pos.set(String(n.skill), { x: g.x + R[n.orbit] * Math.sin(a), y: g.y - R[n.orbit] * Math.cos(a), g, r: R[n.orbit], n });
  }
  const mine = all.filter(pick);
  const ids = new Set(mine.map((n) => String(n.skill)));
  const nodes = [], edges = [], seen = new Set();
  for (const n of mine) {
    const p = pos.get(String(n.skill));
    const isSlot = /Slot$/.test(n.id), isStart = isSlot || /Start/.test(n.id);
    const t = taken.get(n.id);
    const node = {
      id: String(n.skill), gid: n.id, x: r1(p.x), y: r1(p.y),
      k: isStart ? 'start' : n.isMultipleChoiceVariant ? 'choice' : n.isKeystone ? 'keystone' : n.isNotable ? 'notable' : 'small',
      n: isStart ? startName(n) : clean(n.name),
      s: (n.stats || []).map(clean).filter(Boolean),
    };
    if (/^AtlasUnique/.test(n.id)) node.z = 1; // costs 0 points, has no link
    const womb = n.id.match(/^BrequelTree(Rings|Belts|Amulets|Currency|Breachstones)/);
    if (womb) node.pool = womb[1].toLowerCase();
    if (n.variantEffects) node.o = n.variantEffects.map((v) => { const l = (v.stats || []).map(clean).filter(Boolean), shown = l.filter((x) => !/^map [a-z ]+/.test(x)); return (shown.length ? shown : l).join('; '); }); // lines with an internal stat name are left out
    if (t) { node.t = 1; node.q = t.seq; }
    if (isStart) node.t = 1; // a Womb slot is the start of its tree
    nodes.push(node);
    for (const c of n.connections || []) {
      const b = String(c.id);
      if (!ids.has(b)) continue;
      const key = [node.id, b].sort().join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      const pb = pos.get(b);
      const e = { a: node.id, b };
      // An arc: a connection that names an orbit radius, or two nodes on the same group and orbit.
      // A positive orbit bends counterclockwise on screen (sweep 0). An orbit above the table marks a straight line.
      let rad = 0, sweep = 1;
      if (c.orbit) { if (Math.abs(c.orbit) < R.length) { rad = R[Math.abs(c.orbit)]; sweep = c.orbit > 0 ? 0 : 1; } }
      else if (p.n.group === pb.n.group && p.n.orbit === pb.n.orbit && p.r > 0) {
        rad = p.r;
        const a1 = Math.atan2(p.y - p.g.y, p.x - p.g.x), a2 = Math.atan2(pb.y - pb.g.y, pb.x - pb.g.x);
        let da = a2 - a1; while (da <= -Math.PI) da += 2 * Math.PI; while (da > Math.PI) da -= 2 * Math.PI;
        sweep = da > 0 ? 1 : 0;
      }
      const dist = Math.hypot(p.x - pb.x, p.y - pb.y);
      if (rad && dist <= 2 * rad + 1) { e.r = r1(Math.max(rad, dist / 2)); e.w = sweep; }
      edges.push(e);
    }
  }
  return { nodes, edges };
}

// ---------- the class of a tree ----------
const low = (s) => String(s || '').trim().toLowerCase();
// The first of the names that the tree data has, an ascendancy or a class, as the data writes it. '' when it has none of them.
function classOf(...names) {
  const { idx } = load(), all = [...Object.keys(idx.ascClass), ...Object.keys(idx.starts)];
  for (const n of names) { const hit = low(n) && all.find((x) => low(x) === low(n)); if (hit) return hit; }
  return '';
}
const baseOf = (...names) => { const n = classOf(...names); return load().idx.ascClass[n] || n; };
// The class of the trees for a character of the log. cls: the class in its level lines. b: the guide, { className, ascendancy }.
// The log names the base class until the next level after the ascension. The ascendancy of the guide counts then, when it belongs to that class.
function characterClass(cls, b) {
  const own = classOf(cls), asc = classOf(b.ascendancy);
  if (!own) return asc || classOf(b.className);
  return own === baseOf(own) && asc && baseOf(asc) === own ? asc : own;
}
// Is a character of the log one for this guide: both have the same class. A class the tree data does not have is compared by its name.
const fitsGuide = (c, b) => !!c && (!b || (baseOf(c.cls) ? baseOf(c.cls) === baseOf(b.className, b.ascendancy) : !!low(c.cls) && low(c.cls) === low(b.ascendancy)));

const KIND = ['small', 'notable', 'keystone', 'jewel', 'mastery', 'start', 'attribute'];
// [a, b] or [a, b, cx, cy, radius, dir] of data/tree.js -> the page's link.
const pageLink = (e) => (e.length > 2 ? { a: String(e[0]), b: String(e[1]), r: e[4], w: e[5], x: e[2], y: e[3] } : { a: String(e[0]), b: String(e[1]) });
const statLines = (s) => (s ? s.flatMap((x) => String(x).replace(/[{}]/g, '').split('\n')) : []); // {Name}: the link of a skill

// What the taken ascendancy nodes change in the passive tree: { starts: classes whose start is open too, points: passive points they grant,
// loose: the radius around a taken keystone in which nodes need no link, 0 without such a node, small: percent more effect of small nodes }.
const GRANTS = /^Grants (\d+) Passive Skill Points?$/, OPENS = /^Can Allocate Passive Skills from the (.+)'s starting point$/, LOOSE = /^Non-Keystone Passive Skills in (.+) Radius of allocated Keystone Passive Skills can be allocated without being connected/, SMALLS = /^(\d+)% increased effect of Small Passive Skills$/;
const RADIUS = { Small: 1000, Medium: 1150, Large: 1300, 'Very Large': 1500 }, RADIUS_FACTOR = 0.84; // as in src/ledger.js
function ascRules(c, taken) {
  const out = { starts: [], points: 0, loose: 0, small: 0 };
  for (const [g, [id, , asc]] of Object.entries(c.idx.asc || {})) {
    if (!taken.has(g)) continue;
    for (const t of statLines(((((c.T.asc || {})[asc] || {}).nodes || {})[id] || [])[4])) {
      const p = t.match(GRANTS), o = t.match(OPENS), l = t.match(LOOSE), e = t.match(SMALLS);
      if (p) out.points += Number(p[1]); else if (o) out.starts.push(o[1]); else if (l) out.loose = RADIUS[l[1]] || 0; else if (e) out.small += Number(e[1]);
    }
  }
  return out;
}

// The passive tree. whole: every node. Without it: the allocated nodes plus a margin. route: node ids that are there in any case.
// Mastery pictures are in `masteries`: they are not nodes, cost no point and are on no path. on: a node they belong to is taken.
// Nodes with a lock (T.locked) are there with nd, the nodes they need. Nodes locked to an ascendancy node are there when that node is taken.
// className: a name of classOf. '': the class is not known. The tree then has no start node, and the taken nodes may connect to any class start.
// guide: node ids of the guide, every stage. One of them that has no link over the guide (a node without data, or a jewel that gives it) counts without a link.
function passiveTree(c, taken, className, whole, route, guide) {
  const { T, idx } = c, locked = {}, ascTaken = new Set(Object.entries(idx.asc || {}).filter(([g]) => taken.has(g)).map(([, v]) => v[0]));
  for (const [id, n] of Object.entries(T.locked || {})) { const l = n[8]; if (!l.asc || (l.asc === className && l.need.every((x) => ascTaken.has(x)))) locked[id] = n; }
  const all = Object.assign({}, T.nodes, locked);
  const base = idx.ascClass[className] || className;
  const start = idx.starts[base] !== undefined ? String(idx.starts[base]) : '';
  const links = [...T.edges, ...T.startEdges, ...(T.lockedEdges || []).filter((e) => all[e[0]] && all[e[1]])];
  const adj = new Map();
  const link = (a, b) => { a = String(a); b = String(b); if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push(b); adj.get(b).push(a); };
  for (const e of links) link(e[0], e[1]);
  // Allocated nodes are kept only where they connect to the class start. This drops another character's nodes.
  const raw = new Map();
  for (const [gid, v] of taken) { const id = idx.sid[gid]; if (id !== undefined && !(T.free || {})[id]) raw.set(String(id), v); }
  const more = ascRules(c, taken), opened = new Map(more.starts.filter((k) => idx.starts[k] !== undefined).map((k) => [String(idx.starts[k]), k])), from = start ? [...new Set([start, ...opened.keys()])] : Object.values(idx.starts).map(String);
  let joined = routeCheck.reach(new Set(raw.keys()), from, adj);
  if (more.loose) {
    const keys = [...joined].map((id) => all[id]).filter((n) => n && n[2] === 2), near = (n) => keys.some((k) => (n[0] - k[0]) ** 2 + (n[1] - k[1]) ** 2 <= more.loose ** 2 * RADIUS_FACTOR);
    joined = routeCheck.reach(new Set(raw.keys()), [...from, ...[...raw.keys()].filter((id) => !joined.has(id) && all[id] && all[id][2] !== 2 && near(all[id]))], adj);
  }
  const planned = new Set((guide || []).map(String)), linked = planned.size ? routeCheck.reach(planned, from, adj) : planned, alone = [...raw.keys()].filter((id) => planned.has(id) && !linked.has(id) && !joined.has(id));
  if (alone.length) joined = routeCheck.reach(new Set(raw.keys()), [...from, ...joined, ...alone], adj);
  const mine = new Map([...raw].filter(([id]) => joined.has(id) && all[id]));
  const own = [...mine.keys(), start, ...opened.keys()].filter(Boolean).map((k) => all[k]), pts = own.length ? own : [[0, 0]];
  const M = whole || !own.length ? 1e6 : 2200;
  const box = [Math.min(...pts.map((p) => p[0])) - M, Math.min(...pts.map((p) => p[1])) - M, Math.max(...pts.map((p) => p[0])) + M, Math.max(...pts.map((p) => p[1])) + M];
  // A step of the route outside this region makes the region larger.
  for (const id of route || []) { const p = all[String(id)]; if (p && (p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3])) { box[0] = Math.min(box[0], p[0] - 500); box[1] = Math.min(box[1], p[1] - 500); box[2] = Math.max(box[2], p[0] + 500); box[3] = Math.max(box[3], p[1] + 500); } }
  const nodes = [], masteries = [], keep = new Set();
  for (const [id, p] of Object.entries(all)) {
    if (p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]) continue;
    if (p[2] === 5 && id !== start && !opened.has(id)) continue;
    if (p[2] === 4) { masteries.push(Object.assign({ id, x: p[0], y: p[1], n: p[3] }, (p[7] || []).some((x) => mine.has(String(x))) ? { on: 1 } : {})); continue; }
    keep.add(id);
    const node = { id, x: p[0], y: p[1], k: KIND[p[2]] || 'small', n: p[3], s: p[2] === 6 ? ['+5 to one attribute'] : statLines(p[4]) };
    const opt = p[7] && p[7][base];
    if (opt) { node.n = opt[0]; node.s = statLines(opt[1]); }
    if (id === start || opened.has(id)) { node.n = (id === start ? base : opened.get(id)) + ' start'; node.t = 1; }
    if (p[8] && !p[8].asc) node.nd = p[8].need.map(String);
    const t = mine.get(id);
    if (t) { node.t = 1; node.q = t.seq; }
    nodes.push(node);
  }
  const edges = links.map(pageLink).filter((e) => keep.has(e.a) && keep.has(e.b));
  return { nodes, edges, masteries, granted: more.points, small: more.small, tracked: mine.size, dropped: [...raw.keys()].filter((k) => !mine.has(k)).map((k) => (all[k] || [0, 0, 0, idx.names[k] || k])[3]) };
}

// The ascendancy tree. Nodes are matched by id, so small nodes count too. An ascendancy with the tree of another one (of) has the ids of that one.
// o: the texts of the options of a node, one is active. The log does not say which. nd: the nodes a locked node needs. lk: the option the needed node has to have.
function ascendancyTree(c, taken, ascName) {
  const a = (c.T.asc || {})[ascName];
  if (!a) return null;
  const gid = new Map(Object.entries(c.idx.asc || {}).filter(([, v]) => v[2] === (a.of || ascName)).map(([g, v]) => [String(v[0]), g]));
  const flags = (id) => Object.assign({}, ...((a.nodes[id] || []).slice(7).filter(Boolean)));
  const nodes = Object.entries(a.nodes).map(([id, p]) => {
    const node = { id, gid: gid.get(id) || '', x: p[0], y: p[1], k: KIND[p[2]] || 'small', n: p[3], s: statLines(p[4]) };
    if (p[2] === 5) { node.n = ascName + ' start'; node.t = 1; }
    const f = flags(id);
    if (f.free) node.z = 1;
    if (f.o) node.o = f.o.map((x) => x.replace(/[{}]/g, ''));
    if (f.need) node.nd = f.need.map(String);
    if (f.opt) node.lk = ((flags(f.need[0]).o || [])[f.opt - 1] || '').replace(/[{}]/g, '').split('; ')[0];
    const t = taken.get(node.gid);
    if (t) { node.t = 1; node.q = t.seq; }
    return node;
  });
  const edges = a.edges.map(pageLink);
  // Options of a choice node: one of them can be taken.
  for (const e of edges) for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) if (flags(x).choice === 1 && flags(y).choice === 2) nodes.find((n) => n.id === y).ex = x;
  return { nodes, edges };
}

// Fits the steps of a plan to the nodes that are taken now. plan: { steps, refund }. o: { level, paid: a level gives a point for this tree, notes: the notes of the route file, taboo: ids that are not used
// as a way, said: list for the texts }. Returns the steps.
//   A step with no link to a taken node or an earlier step gets the nodes on the shortest way as steps before it. This happens when the player refunds a node
//   the route hangs on. The payments move up: the first added node takes the refund or the level of the step, the last step takes one level more.
//   A finished step frees its level, so the levels are counted again from the next level.
const MAX_WAY = 5;
function joinSteps(t, plan, o) {
  const at = new Map(t.nodes.map((n) => [n.id, n])), adj = routeCheck.adjacency(at, t.edges), have = new Set(t.nodes.filter((n) => n.t).map((n) => n.id));
  const id = (s) => String(s.id), open = (n) => n && !n.t && !n.z && !(n.nd || []).length && ['small', 'attribute', 'notable', 'choice'].includes(n.k) && !o.taboo.has(n.id);
  const way = (to) => {
    const from = new Map([[to, '']]), q = [[to, 0]];
    while (q.length) {
      const [a, d] = q.shift();
      for (const b of adj.get(a) || []) {
        if (from.has(b)) continue;
        if (have.has(b)) { const out = []; for (let x = a; x !== to; x = from.get(x)) out.push(x); return out; }
        if (d < MAX_WAY && open(at.get(b))) { from.set(b, a); q.push([b, d + 1]); }
      }
    }
    return null;
  };
  const out = [], pays = ['refund', 'check', 'level', 'hold'], payOf = (s) => Object.fromEntries(pays.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
  let rest = plan.steps.map((s) => (s.level && o.level ? Object.assign({}, s, { level: o.level + 1 }) : s));
  while (rest.length) {
    const s = rest[0], n = at.get(id(s)), near = n ? adj.get(n.id) || [] : [];
    const add = !n || n.t || !near.length || near.some((b) => have.has(b)) || (n.nd || []).some((x) => !have.has(String(x))) ? null : way(n.id);
    if (add && add.length) {
      const own = add.map((x) => rest.find((r) => id(r) === x) || Object.assign({ id: Number(x), reason: 'Path to ' + n.n + '.' }, ...(o.notes || []).filter((r) => id(r) === x).map((r) => ({ choice: r.choice, reason: r.reason || '' }))));
      const list = [...own, ...rest.filter((r) => !own.includes(r))], money = rest.filter((r) => !have.has(id(r))).map(payOf);
      let k = 0;
      rest = list.map((r) => { if (have.has(id(r))) return r; const x = Object.assign({}, r); for (const p of pays) delete x[p]; return Object.assign(x, k < money.length ? money[k++] : o.level && o.paid ? { level: o.level + 1 } : {}); });
      o.said.push(add.map((x) => at.get(x).n + ' (' + x + ')').join(' and ') + (add.length === 1 ? ' is' : ' are') + ' in the plan again. ' + (add.length === 1 ? 'It leads' : 'They lead') + ' to ' + n.n + ' (' + n.id + ').');
      continue;
    }
    out.push(s); have.add(id(s)); rest = rest.slice(1);
  }
  return out;
}
// Is the route made for a state like this one: the same class, no lower level, and at most 10 nodes less. Another route is not repaired.
// The atlas trees and the Genesis Tree count for every character, so only their nodes are compared.
const sameState = (about, key, o, count) => !about || ((!routeCheck.CLASS_TREES.includes(key) || (!(about.base && o.base && about.base !== o.base) && !(about.cls && o.cls && about.cls !== o.cls) && !(o.level && about.level && o.level < about.level))) && count >= ((about.used || {})[key] || 0) - 10);

// Makes one tree for the page: the nodes, the raw route entries and the rules of the plan. routeCheck.planTree writes the steps.
// ctx: { problems (list of all trees), free, level, limit, gates (result of gateState), pinned (Set), guide (Set or null), cls, base,
//        points, notes, strict: no repair of the steps, data: problems of the tree data, attrs: the totals a refund of an attribute node is compared with, see buildTrees }
function finish(key, title, note, t, routes, ctx) {
  const o = Object.assign({ problems: [], free: null }, ctx), about = routes[key + ':about'] || routes.about, alt = routes[key + ':alt'];
  const out = { key, title, note, nodes: t.nodes, edges: t.edges, route: {}, rules: { free: o.free, level: o.level || 0, cls: o.cls || '', base: o.base || '' } };
  if (t.masteries) out.masteries = t.masteries;
  const have = new Set(t.nodes.filter((n) => n.t).map((n) => n.id));
  if (routes[key]) out.route = Object.assign({ title: routes[key + ':title'] || '', steps: routes[key], refund: routes[key + ':refund'] || [] }, routes[key + ':followed'] ? { followed: routes[key + ':followed'] } : {});
  if (alt) out.route.alt = Object.assign({ title: alt.title || 'Second plan', steps: alt.steps || [], refund: alt.refund || [] }, alt.followed ? { followed: alt.followed } : {});
  const plans = [out.route, out.route.alt].filter((x) => x && x.steps), taboo = new Set(plans.flatMap((p) => p.refund).map((r) => String(r.id))), said = [];
  if (!o.strict && sameState(about, key, o, t.nodes.filter((n) => n.t && n.k !== 'start').length)) for (const p of plans) p.steps = joinSteps(t, p, { level: o.level || 0, paid: key === 'passive', notes: routes[key + ':notes'], taboo, said });
  if (said.length && key === 'passive') o.notes = [...(o.notes || []), ...new Set(said)];
  if (o.attrs) out.rules.checks = checksOf([out.route, out.route.alt].filter((x) => x && x.steps), have, o.attrs, o.level || 0);
  for (const k of ['notes', 'keep']) if (routes[key + ':' + k]) out.route[k] = routes[key + ':' + k];
  if (about && about.used) out.route.about = about;
  if (o.limit) out.rules.limit = o.limit;
  if (o.small) out.rules.small = o.small; // an ascendancy node makes the small nodes stronger by this percent
  if (o.pinned) out.rules.pinned = [...o.pinned];
  if (o.guide) out.rules.guide = [...o.guide];
  if (o.guide && o.stages) out.rules.stages = [...o.stages].map(String).filter((id) => !o.guide.has(id));
  if (o.points) out.rules.points = o.points;
  if (o.notes && o.notes.length) out.rules.notes = o.notes;
  if (o.gates) for (const n of t.nodes) { const g = o.gates.ofNode(n.id); if (g) n.gate = { level: g.level, need: g.need }; }
  if (o.data && o.data.length) out.data = o.data;
  routeCheck.planTree(out);
  o.problems.push(...[...(o.data || []), ...out.problems, ...out.altProblems].map((x) => key + ': ' + x));
  return out;
}
// The checks to make before the refunds that take an attribute, for the totals of the character: { s, d, i: [text for the first refund, for the
// second, ...] }. '' where no check is needed. The route checker gives them to the steps in the order the refunds are used.
// plans: [{ steps, refund }]. The refund lists are copied when a text is added. have: the taken ids.
// a: { have: { str, dex, int } or null, low: the lowest totals the character can have, from: 'panel' | 'estimate', gems: [names], skills: [names], gemLevels: { name: level } }
// skills: the skills of the guide. A gem that needs no attributes in the socket of one of them does not count (waived in src/ledger.js).
// have null: no figure is stated. A refund that leaves the lowest total over the need of every gem needs no check.
function checksOf(plans, have, b, level) {
  const out = {}, off = attrCheck.waived(b.gems, b.skills, b.gemLevels, b.hosted).map((w) => w.gem), a = off.length ? Object.assign({}, b, { gems: b.gems.filter((g) => !off.includes(g)) }) : b;
  for (const [attr, key] of [['s', 'str'], ['d', 'dex'], ['i', 'int']]) {
    const count = new Set(plans.flatMap((p) => p.refund).filter((r) => r.attr === attr && have.has(String(r.id))).map((r) => String(r.id))).size;
    if (!count) continue;
    const now = a.have ? a.have[key] : null, gone = now === null || now === undefined, scan = 'The ' + attrCheck.NAME[key] + ' total is ' + (gone ? 'not known' : 'an estimate') + '. Scan the character panel first.';
    const top = gone && a.low ? attrCheck.gemNeed({ key, have: null, gems: a.gems, gemLevels: a.gemLevels, level }).need : 0, safe = (i) => gone && !!a.low && a.low[key] - 5 * (i + 1) >= top && !!(a.gems || []).length;
    const list = Array.from({ length: count }, (_, i) => safe(i) ? '' : attrCheck.dropText({ key, have: now, after: (now || 0) - 5 * (i + 1), gems: a.gems, gemLevels: a.gemLevels, level, from: a.from }));
    if (!gone || list.some(Boolean) || safe(0)) { out[attr] = list.map((x, i) => x || (a.from === 'panel' || safe(i) ? '' : scan)); continue; }
    // No total and no gem that needs it: the text of the route counts, or the text to scan the panel.
    for (const p of plans) p.refund = p.refund.map((r) => (r.attr !== attr || r.check || p.steps.some((s) => s.check && String(s.refund) === String(r.id)) ? r : Object.assign({}, r, { check: scan })));
  }
  return out;
}

const READ_NODE = 'Read the attribute of the node in the game.';
const ATTR_WORD = { s: 'Strength', d: 'Dexterity', i: 'Intelligence' }, ATTR_KEY = { s: 'str', d: 'dex', i: 'int' };
// The passive plans for what the user knows of the tree. The file stays as it is. o:
//   nodeAttr  { node id: 's' | 'd' | 'i' } the attribute the user has read on a node. It takes the place of the attribute of the refund in the file.
//   pins      node ids the user keeps. The refund of such a node is left out, and its step waits for a new point.
//   nodes     the nodes of the tree, level, split: { str, dex, int } the attribute nodes of the character when they are known
//   attrs     { have, need, why } of buildTrees. A refund that puts a known total under its need stays, and its step waits for a new point. The step has the
//             reason in hold.
// A refund of the file can say what each attribute means: when: { ask, s, d, i }, each letter { reason, keep, skip, from, none }
//   ask    what to do first while the attribute is not known. Every other refund with an attribute says READ_NODE. When each attribute with a refund
//          takes the same one, the refund counts as known
//   keep   the node stays. The text says why. skip: the steps that are left out with it, and the refunds they name
//   from   the change takes this attribute: one of its nodes is set to the attribute of the refunded node first. none: the text of keep when no node gives it
// Returns { routes, notes: [text] }.
function fitRoutes(routes, o) {
  const typed = o.nodeAttr || {}, pins = new Set((o.pins || []).map(String)), at = new Map((o.nodes || []).map((n) => [n.id, n])), notes = new Set(), told = new Map();
  if (!routes.passive && !routes['passive:alt']) return { routes, notes: [] };
  const mine = (o.nodes || []).filter((n) => n.t && n.k === 'attribute').map((n) => n.id), name = (id) => ((at.get(String(id)) || {}).n || 'Node') + ' (' + id + ')';
  const known = new Map((routes['passive:refund'] || []).filter((r) => r.when).map((r) => [String(r.id), r.when])); // the second plan of the file uses the same texts
  const fit = (p) => {
    let steps = p.steps || [], refund = p.refund || [];
    const lost = {}, A = o.attrs || {};
    // The node stays and the step it would pay for waits for a new point.
    const stay = (r, text, hold) => {
      const by = steps.filter((s) => String(s.refund) === String(r.id));
      refund = refund.filter((x) => x.id !== r.id);
      steps = steps.map((s) => { if (!by.includes(s)) return s; const x = Object.assign({}, s, { level: (o.level || 0) + 1 }, hold ? { hold } : {}); delete x.refund; delete x.check; return x; });
      notes.add(text + (by.length ? ' ' + by.map((s) => name(s.id)).join(' and ') + (by.length === 1 ? ' needs' : ' need') + ' another point.' : ''));
    };
    // Why the refund of an attribute cannot be made with the known total, or ''.
    const under = (r) => {
      const k = ATTR_KEY[r.attr], have = (A.have || {})[k], need = +(A.need || {})[k] || 0, after = have - 5 * ((lost[k] || 0) + 1);
      if (have === null || have === undefined || !(need > after)) { lost[k] = (lost[k] || 0) + 1; return ''; }
      const why = String((A.why || {})[k] || '').split('. ')[0];
      return name(r.id) + ' stays. ' + ATTR_WORD[r.attr] + ' ' + have + ' to ' + after + ' is under the ' + need + (why ? ' for ' + why : ' it needs');
    };
    const drop = (id, text, skip) => {
      const gone = new Set((skip || []).map(String)), free = new Set([String(id), ...steps.filter((s) => gone.has(String(s.id)) && s.refund !== undefined).map((s) => String(s.refund))]);
      steps = steps.filter((s) => !gone.has(String(s.id))); refund = refund.filter((r) => !free.has(String(r.id)));
      notes.add(text); told.set(String(id), text);
    };
    for (const r of p.refund || []) {
      const id = String(r.id), a = typed[id], w = (r.when || known.get(id) || {})[a] || {};
      if (!at.has(id) || !at.get(id).t || !refund.includes(r)) continue;
      if (pins.has(id)) { stay(r, 'You keep ' + name(id) + '.'); continue; }
      if (at.get(id).k !== 'attribute') continue;
      if (!ATTR_WORD[a]) {
        const W = r.when || known.get(id) || null, takes = W ? [...new Set(Object.keys(ATTR_WORD).filter((k) => W[k] && !W[k].keep).map((k) => W[k].from || k))] : [], sure = takes.length === 1;
        if (!r.attr) continue;
        const x = Object.assign({}, r, { first: (W || {}).ask || READ_NODE }, sure ? { attr: takes[0], typed: 1 } : {}), stop = sure ? under(x) : '';
        if (stop) stay(r, stop + '.', stop); else refund = refund.map((y) => (y === r ? x : y));
        continue;
      }
      if (w.keep) { drop(id, w.keep, w.skip); continue; }
      const x = Object.assign({}, r, { attr: a, typed: 1 }, w.reason ? { reason: w.reason } : {});
      if (w.from) {
        const own = mine.filter((n) => n !== id && typed[n] === w.from), none = !own.length && ((o.split && !o.split[ATTR_KEY[w.from]]) || mine.every((n) => typed[n]));
        if (none) { drop(id, w.none, w.skip); continue; }
        Object.assign(x, { attr: w.from, first: own.length ? 'Set ' + name(own[0]) + ' from ' + ATTR_WORD[w.from] + ' to ' + ATTR_WORD[a] + ' first.' : 'Set one ' + ATTR_WORD[w.from] + ' attribute node to ' + ATTR_WORD[a] + ' first.' });
      }
      const stop = under(x);
      if (stop) stay(r, stop + '.', stop); else refund = refund.map((y) => (y === r ? x : y));
    }
    return { steps, refund };
  };
  const main = fit({ steps: routes.passive, refund: routes['passive:refund'] }), alt = routes['passive:alt'], out = Object.assign({}, routes, { passive: main.steps, 'passive:refund': main.refund });
  if (alt) out['passive:alt'] = Object.assign({}, alt, fit(alt));
  if (told.size) out['passive:notes'] = (routes['passive:notes'] || []).concat([...told].map(([id, reason]) => ({ id: Number(id), reason })));
  return { routes: out, notes: [...notes] };
}

// Atlas Master boards (data/atlas-masters.json): 12 options in four rows of three, 4 points each.
// The game log does not record Master picks, so no option is marked as taken.
// A board page has board: 1 and rows (the row labels). Picks carry p (1 to 4), swap-in options carry a.
const BOARD_DX = 620, BOARD_DY = 380;
function masterBoards(problems) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(DATA, 'atlas-masters.json'), 'utf8')); } catch (_) { problems.push('masters: the Atlas Master boards did not load'); return []; }
  const out = [];
  for (const b of d.boards || []) {
    const nodes = [], rows = [];
    (b.rows || []).forEach((row, r) => {
      rows.push({ x: -110, y: r * BOARD_DY, t: 'Row ' + (r + 1) });
      (row.options || []).forEach((o, c) => {
        const n = { id: b.key + '-' + (r + 1) + '-' + (c + 1), k: 'option', n: o.name, s: o.stats || [], x: c * BOARD_DX, y: r * BOARD_DY };
        if (row.unlock) n.u = row.unlock;
        if (o.pick) { n.p = o.pick; n.w = o.reason || ''; }
        else if (o.alt) { n.a = o.alt; n.aw = o.reason || ''; }
        else if (o.reason) n.w = o.reason;
        if (o.harder) n.h = 1;
        nodes.push(n);
      });
    });
    const picks = nodes.filter((n) => n.p).map((n) => n.p).sort().join();
    if (nodes.length !== 12 || picks !== '1,2,3,4') problems.push(b.key + ': a board needs 12 options and picks 1 to 4 (has ' + nodes.length + ' options, picks ' + picks + ')');
    out.push({ key: b.key, title: b.title, note: b.note || '', nodes, edges: [], board: 1, rows, plan: b.plan || 'Picks for the 4 points', alt: b.alt || 'Swap-in options' });
  }
  return out;
}

// The images: { ok, url, v, unit, dir, sheets, ..., atlas } of data/tree-art.json when every sheet is on disk, or { ok: false, text, url, atlas }.
// atlas: the images of the atlas trees, the Genesis Tree and the Atlas Masters, { ok: true, unit, px, sheets, icons, nodes, frames, trees } or { ok: false, text }.
// Each of the two sets works without the other.
function artInfo() {
  let a = null;
  try { a = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-art.json'), 'utf8')); } catch (_) { /* no file */ }
  const dir = path.join(DATA, 'tree-art');
  const gone = (sheets) => Object.values(sheets).some((s) => { try { return fs.statSync(path.join(dir, s.file)).size !== s.bytes; } catch (_) { return true; } });
  const url = '../data/tree-art/', text = 'Tree images are not installed. The nodes are drawn as shapes.';
  const atlas = a && a.atlas && !gone(a.atlas.sheets) ? Object.assign({ ok: true }, a.atlas) : { ok: false, text: 'The images of this tree are not installed. The nodes are drawn as shapes.' };
  if (!a || gone(a.sheets)) return { ok: false, text, url, atlas };
  return Object.assign({ ok: true, url }, a, { atlas });
}
// Gives the nodes of the atlas trees, the Genesis Tree and the Atlas Masters their icon number (ic). A: atlas of tree-art.json.
function atlasIcons(trees, A) {
  for (const t of trees) {
    if (t.key === 'passive' || t.key === 'ascendancy') continue;
    const table = t.board ? A.nodes.masters : t.key === 'genesis' ? A.nodes.genesis : A.nodes.atlas;
    for (const n of t.nodes) if (table[n.id] !== undefined) n.ic = table[n.id];
  }
}

// The rooms of Atziri's Temple with the stored prices, or null without the file. The page Temple rooms draws it (renderer/trees.js).
// stacks: { asOf, items: { name: { value, category } } } in Exalted Orbs. uniques: { asOf, items: { name: [{ ex, corrupted, listings }] } }. Both can be left out.
// Adds prices: { at, uniquesAt, div, items: { name: Ex }, lists: { category: { n, half, over } }, uniques: { name: [lowest Ex, highest Ex, listings] }, uniqueList }
//   lists: the rows of a category, the middle price, and the number of rows at 1 Divine Orb or more. Drop chances are not in it
//   uniques: prices of asks. A Unique with only corrupted rows keeps these. Unique Charms and Unique Tablets are in the table of stacks
let templeData, templeKept = { key: '', out: null };
function templeRooms(stacks, uniques) {
  if (templeData === undefined) { try { templeData = JSON.parse(fs.readFileSync(path.join(DATA, 'temple-rooms.json'), 'utf8')); } catch (_) { templeData = null; } }
  if (!templeData) return null;
  const S = (stacks && stacks.items) || {}, U = (uniques && uniques.items) || {}, day = (t) => String((t && (t.asOf || t.at)) || '').slice(0, 10);
  const key = [stacks && (stacks.at || stacks.asOf), stacks && stacks.ratesAt, uniques && uniques.asOf, Object.keys(S).length, Object.keys(U).length].join('|');
  if (templeKept.out && templeKept.key === key) return templeKept.out;
  const ex = (name) => (S[name] && S[name].value > 0 ? S[name].value : 0), div = ex('Divine Orb'), items = {}, lists = {}, uni = {};
  for (const n of new Set([...templeData.restricted, ...templeData.rooms].flatMap((r) => r.item || []))) if (ex(n)) items[n] = ex(n);
  const sum = (l) => { const v = l.filter((x) => x > 0).sort((a, b) => a - b); return v.length ? { n: v.length, half: Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) * 50) / 100, over: div ? v.filter((x) => x >= div).length : 0 } : null; };
  for (const r of templeData.restricted) if (r.list) { const s = sum(Object.values(S).filter((x) => x && x.category === r.list).map((x) => x.value)); if (s) lists[r.list] = s; }
  for (const [name, rows] of Object.entries(U)) {
    const all = (Array.isArray(rows) ? rows : []).filter((x) => x && x.ex > 0), l = all.some((x) => !x.corrupted) ? all.filter((x) => !x.corrupted) : all;
    if (l.length) uni[name] = [Math.min(...l.map((x) => x.ex)), Math.max(...l.map((x) => x.ex)), l.reduce((s, x) => s + (x.listings || 0), 0)];
  }
  const uniqueList = sum(Object.values(uni).map((x) => x[0]));
  for (const [name, x] of Object.entries(S)) if (x && /^Unique(?:Charms|Tablets)$/.test(x.category) && x.value > 0 && !uni[name]) uni[name] = [x.value, x.value, x.listings || 0];
  templeKept = { key, out: Object.assign({}, templeData, { prices: { at: day(stacks), uniquesAt: day(uniques), div, items, lists, uniques: uni, uniqueList } }) };
  return templeKept.out;
}

const WOMB_NAME = { amulets: 'Amulet', rings: 'Ring', belts: 'Belt', currency: 'Currency' };
const NO_CLASS = 'The class is not known. The passive tree has no class start. Type the character name in Settings: its level line in the game log names the class.';
const NO_CHARACTER = 'The game log has no character for this guide yet. Its first level line gives the name and the level.';
const NO_NAMES = 'The log does not name the character of a passive node. Nodes and points count for the character that levelled between the same two logins.';
const ms = (s) => { const m = String(s || '').match(/^(\d+)\/(\d+)\/(\d+) (\d+):(\d+):(\d+)/); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };

// The routes of data/tree-routes.json, or {} without the file.
function shippedRoutes() { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'tree-routes.json'), 'utf8')); } catch (_) { return {}; } }

// The nodes of an ascendancy with the tree of another one, under the ids of that tree. The export has an own id for such a node, and no log
// shows which of the two the game writes.
function treeIds(c, taken) {
  const own = Object.assign({}, ...Object.values(c.idx.ascAlt || {}).map((a) => a.ids));
  if (![...taken.keys()].some((g) => own[g])) return taken;
  const at = new Map(Object.entries(c.idx.asc || {}).map(([g, v]) => [Number(v[0]), g]));
  return new Map([...taken].map(([g, v]) => [own[g] ? at.get(own[g][0]) || g : g, v]));
}

// The saved nodes under their names in the log: Map name -> { name, at, seq }.
function savedNodes(c, saved) {
  const out = new Map(), s = saved || {}, main = new Set((s.passives || []).map(Number)), asc = new Set((s.asc || []).map(Number));
  if (main.size) for (const [g, id] of Object.entries(c.idx.sid)) if (main.has(+id)) out.set(g, { name: '', at: '', seq: 0 });
  if (asc.size) for (const [g, v] of Object.entries(c.idx.asc || {})) if (asc.has(+v[0])) out.set(g, { name: '', at: '', seq: 0 });
  return out;
}

// opts: { state (from refresh or readTakenFile), className (a name the tree data does not have counts as none), name (character to follow), routes, built,
//         none: true when no character of the log belongs to the guide. Only the trees that count for every character have taken nodes then,
//         guide: node ids of the guide's last stage, sets: [{ set, ids }] the ones of the weapon sets among them (guideParts.setsOf) in the stage in use, setStage: the name of this stage when it is not the last one, stages: node ids of every stage, pins: node ids that stay, unpin: node ids that can go, manual: { gate id: true },
//         nodeAttr: { node id: 's' | 'd' | 'i' } the attributes the user has read on taken nodes, see fitRoutes,
//         scan: { unspent, at } of the passive tree screen, art: true to add the image data,
//         attrs: { have: { str, dex, int } or null, low, from: 'panel' | 'estimate', gems: [names], skills: [names], gemLevels: { name: level }, split,
//           need: { str, dex, int }, why: { str, dex, int } the needs of the gear page and what they are for }: the totals that a refund of an attribute node is
//           compared with, see checksOf and fitRoutes. Without it the checks of the route file are shown,
//         whole: true for every node of the passive tree,
//         strict: true leaves the steps as the route file has them, see joinSteps. The check of a new route file uses it,
//         saved: { passives: [node ids], asc: [node ids], level }: what the program knows of the character. It counts when the log shows fewer
//           nodes and no other one: a Client.txt that was made again has only the lines since then }
// Returns { built, version, character, cls, about, trees, gates, problems, art }. cls: the class of the trees, '' when it is not known. about: the state a route made now belongs to.
function buildTrees(opts) {
  const c = load();
  if (opts.state && opts.state.parts) settle(opts.state);
  const state = Object.assign(newState(), opts.state || {}), want = String(opts.name || ''), notes = [];
  // The character: the one named in opts, else the one with the most level lines.
  if (want && !(state.character && state.character.name.toLowerCase() === want.toLowerCase())) {
    const name = [...state.levels.keys()].find((n) => n.toLowerCase() === want.toLowerCase()) || want, v = viewOf(state, name);
    if (!v.character) { v.character = { name, cls: opts.className || '', level: 0 }; notes.push('The log has no level line of ' + name + ', so its passive nodes are not known.'); }
    Object.assign(state, v);
  }
  if (opts.none) Object.assign(state, viewOf(state, ' ')); // no character has this name
  else if (state.levels.size > 1 && ownNames(state).size > 1) notes.push(NO_NAMES);
  const { character } = state;
  let taken = treeIds(c, state.taken);
  const old = savedNodes(c, opts.saved), inLog = [...taken.keys()].filter((g) => !isShared(g)), more = old.size > inLog.length && inLog.every((g) => old.has(g));
  if (more) {
    taken = new Map([...old.entries(), ...taken]);
    if (character && !character.level) character.level = opts.saved.level || 0;
    notes.splice(0, notes.length, ...notes.filter((n) => !/^The log has no level line/.test(n)), 'The game log has no line for ' + (old.size - inLog.length) + ' of the nodes. They come from the saved progress of the program.');
  }
  const routes = opts.routes || shippedRoutes();
  const problems = [], trees = [];
  const cls = classOf(opts.className, character && character.cls), base = baseOf(cls);
  if (!cls) notes.push(NO_CLASS); else if (opts.none) notes.push(NO_CHARACTER);
  const level = (character && character.level) || 0, own = { cls, base, strict: !!opts.strict };

  const names = new Map();
  for (const n of [...Object.values(c.atlas.nodes), ...Object.values(c.genesis.nodes)]) if (n && n.id) names.set(String(n.skill), n);
  const takenIds = new Set([...names].filter(([, n]) => taken.has(n.id)).map(([id]) => id));
  const gates = routeCheck.gateState(c.gates, { taken: takenIds, areas: state.areas, lines: state.lines, points: state.points, objectives: state.objectives, manual: opts.manual || {}, names: (id) => clean((names.get(String(id)) || {}).name) });

  const p = passiveTree(c, taken, cls, opts.whole, [...(routes.passive || []), ...((routes['passive:alt'] || {}).steps || [])].map((x) => x.id), opts.stages);
  const data = [];
  if (p.dropped.length) data.push(`${p.dropped.length} allocated nodes do not connect to the class start and are left out: ${p.dropped.join(', ')}`);
  const guide = opts.guide ? new Set([...opts.guide].map(String)) : null;
  const pinned = new Set([...(opts.pins || []), ...(routes['passive:pins'] || [])].map(String));
  if (guide) for (const n of p.nodes) if (guide.has(n.id) && (n.k === 'notable' || n.k === 'keystone')) pinned.add(n.id);
  // passive:unpin of the route file: guide nodes that the plan refunds. A node the user pins stays pinned.
  const own1 = new Set((opts.pins || []).map(String));
  for (const id of [...(opts.unpin || []), ...(routes['passive:unpin'] || []).filter((x) => !own1.has(String(x)))]) pinned.delete(String(id));
  const fitted = fitRoutes(routes, { nodeAttr: opts.nodeAttr, pins: opts.pins, nodes: p.nodes, level, split: (opts.attrs || {}).split || null, attrs: opts.attrs || null });
  notes.push(...fitted.notes);
  const scan = opts.scan && opts.scan.at > ms(state.changed) ? opts.scan : null;
  // A weapon set point gives one passive in each weapon set: of the passives of both sets the larger number counts as points.
  const inSet = (opts.sets || []).map((s) => { const ids = new Set(s.ids.map(String)); return { set: s.set, size: ids.size, gone: [...ids].filter((id) => !c.T.nodes[id]).length, nodes: p.nodes.filter((n) => ids.has(n.id)) }; }), both = new Set(inSet.flatMap((s) => s.nodes.filter((n) => n.t))), tracked = p.tracked - both.size + Math.max(0, ...inSet.map((s) => s.nodes.filter((n) => n.t).length));
  for (const s of inSet) for (const n of s.nodes) n.ws = n.ws ? 3 : s.set;
  if (inSet.length) notes.push(inSet.map((s) => 'Weapon set ' + s.set + ': ' + s.nodes.filter((n) => n.t).length + ' of ' + s.size + ' passives of ' + (opts.setStage ? 'the stage ' + opts.setStage : 'the guide') + ' taken' + (s.gone ? ', ' + s.gone + (s.gone === 1 ? ' is' : ' are') + ' not in the tree data' : '') + '.').join(' '));
  // Nodes of the saved progress were paid with points of quests that the log does not show.
  // The same for points of ascendancy nodes: no log shows whether the game writes a line for them, so they count as far as nodes are taken.
  const past = level ? tracked - (level - 1) : 0, quest = more && level ? Math.max(state.quest, past) : Math.max(state.quest, Math.min(state.quest + p.granted, past));
  const points = routeCheck.pointsCheck({ level, quest, tracked, weapon: state.weapon, scan });
  if (level && tracked > points.expected) data.push(points.text);
  trees.push(finish('passive', 'Passive tree', opts.whole ? '' : 'The character\'s side of the passive tree. Nodes outside this region are not drawn.', p, fitted.routes,
    Object.assign({ problems, small: p.small, free: level ? points.free : null, points, level, pinned, guide, stages: opts.stages, notes, data }, own, opts.attrs ? { attrs: opts.attrs } : {})));
  const asc = ascendancyTree(c, taken, cls);
  if (asc) {
    const used = asc.nodes.filter((n) => n.t && n.k !== 'start' && !n.z).length, total = routeCheck.ASC_POINTS;
    const gifts = asc.nodes.filter((n) => n.z && (n.t || (routes.ascendancy || []).some((x) => String(x.id) === n.id))).length; // nodes that cost no point
    trees.push(finish('ascendancy', 'Ascendancy: ' + cls, 'Nodes are matched by their id in the log.', asc, routes,
      { problems, free: Math.max(0, total - used), limit: total + gifts, level, cls, base, strict: own.strict, points: { used, total, free: null, text: 'Points: ' + used + ' of ' + total + ' used.' } }));
  }
  const add = (key, title, note, t, more) => {
    const cost = t.nodes.filter((n) => n.k !== 'start' && !n.z), used = cost.filter((n) => n.t).length, boss = (state.points[key] || []).reduce((s, x) => s + x.n, 0);
    const pts = { used, total: cost.length, free: null, boss, text: 'Points: ' + used + ' of ' + cost.length + ' used.' + (boss ? ' ' + boss + ' came from the pinnacle boss.' : '') + ' The log does not report points from maps, so free points are not known.' };
    trees.push(finish(key, title, note, t, routes, Object.assign({ problems, free: null, level, gates, points: pts }, own, more)));
  };
  add('atlas', 'Atlas: main tree', 'Choice nodes hold several options. One option is active at a time.', fromExport(c.atlas, (n) => !LEAGUE.test(n.id), () => 'Atlas start', taken));
  for (const [key, title, pre] of [
    ['breach', 'Atlas: Breach', 'AtlasBreach'], ['expedition', 'Atlas: Expedition', 'AtlasExpedition'],
    ['temple', 'Atlas: Temple', 'AtlasIncursion'], ['delirium', 'Atlas: Delirium', 'AtlasDelirium'],
    ['abyss', 'Atlas: Abyss', 'AtlasAbyss'], ['ritual', 'Atlas: Ritual', 'AtlasRitual'],
  ]) add(key, title, '', fromExport(c.atlas, (n) => n.id.startsWith(pre), () => 'Start', taken));
  // Genesis Tree: the log reports every point, per Womb. The export has a node without a name and a picture beside each Womb slot (StartNode). It is left out.
  const g = fromExport(c.genesis, (n) => !/StartNode_?$/.test(n.id), (n) => clean(n.name), taken), free = {}, over = [];
  for (const [k, name] of Object.entries(WOMB_NAME)) {
    const used = g.nodes.filter((n) => n.pool === k && n.t && n.k !== 'start').length, got = state.womb[k] || 0;
    free[k] = Math.max(0, got - used);
    if (used > got) over.push(`${name} Womb: ${used} nodes taken, ${got} points in the log`);
  }
  add('genesis', 'Genesis Tree', 'The Breach crafting tree. Each Womb has its own points.', g, { free, data: over, points: { used: g.nodes.filter((n) => n.t && n.k !== 'start').length, total: Object.values(state.womb).reduce((a, b) => a + b, 0), free, text: routeCheck.poolText(free) } });
  const about = { date: (state.changed || '').slice(0, 10).replace(/\//g, '-'), level, cls, base, used: Object.fromEntries(trees.map((t) => [t.key, t.nodes.filter((n) => n.t && n.k !== 'start').length])) };
  for (const b of masterBoards(problems)) trees.push(b);
  const out = { built: opts.built || '', version: { passive: c.T.v, atlasTexts: '1.0.1.2.2' }, character, cls, about, trees, gates: gates.gates, problems };
  const rooms = templeRooms();
  if (rooms) out.temple = rooms; // without prices. main.js puts the one with the stored prices in its place
  if (opts.art) {
    out.art = artInfo();
    if (out.art.ok) {
      const t = trees[0], own = Object.assign({}, (out.art.cls || {})[c.idx.ascClass[cls] || cls], (out.art.cls || {})[cls]);
      for (const tr of trees.filter((x) => x.key === 'passive' || x.key === 'ascendancy')) for (const n of tr.nodes) { const i = own[n.id] !== undefined ? own[n.id] : out.art.nodes[n.id]; if (i !== undefined) n.ic = i; }
      for (const m of t.masteries) m.ic = out.art.nodes[m.id];
      delete out.art.nodes; delete out.art.cls;
    }
    if (out.art.atlas.ok) { atlasIcons(trees, out.art.atlas); delete out.art.atlas.nodes; }
  }
  return out;
}

module.exports = { zonesOf, buildTrees, classOf, characterClass, fitsGuide, readTakenFile, refresh, applyPassive, applyLine, applyScan, newState, artInfo, atlasIcons, shippedRoutes, templeRooms };
