'use strict';
// Imports the official passive tree export and the atlas stat texts, and lists every difference from the current data.
// Usage: node scripts/import-tree.js <folder with data.json> [--atlas=<Atlas.min.json>] [--art=<assets folder>] [--write]
//        node scripts/import-tree.js --fetch <empty folder>   downloads data.json and assets/ of the pinned commit
//        node scripts/import-tree.js --fetch-atlas <empty folder>       downloads the images of the atlas trees, the Genesis Tree and the Atlas Masters
//        node scripts/import-tree.js --atlas-art=<that folder> [--write]  checks these images and copies them to data/tree-art
//        node scripts/import-tree.js --atlas-plan=<folder with Atlas.min.json and BrequelTree.min.json> [--write]  writes the list of these images
// Without --write nothing is changed. Exit code: 0 no difference, 1 differences found, 2 the export is not usable.
// Sources:
//   passive tree and art: github.com/grindinggear/poe2-skilltree-export, tag 1.0.1 (COMMIT below)
//   atlas stat texts:     repoe-fork.github.io/poe2/passive_skill_trees/Atlas.min.json, game 1.0.1.2.2
//   atlas icons, frames:  poe2db.tw/data/atlas-skill-tree/1.0/assets/, coordinates in data/atlas-tree.json (sprites)
//   other atlas images:   cdn.poe2db.tw/image/, one file per image. The game export names the frames, backgrounds and start pictures.
// Writes: data/tree.js, data/tree-index.json, data/atlas-tree.json, data/tree-art.json, data/tree-art/*.webp.
// The images stay out of git (data/tree-art/.gitignore). The export states no licence.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const VERSION = '1.0.1';
const COMMIT = '1a72b08b75823aae3110523a81f164a99511e7e7';
const RAW = 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/' + COMMIT + '/';
const SHEETS = ['skills', 'skills-disabled', 'frame', 'line', 'group-background', 'jewel', 'jewel-radius', 'mastery-effect-active', 'mastery-effect-disabled', 'background', 'background-duelist'];
const KIND = ['small', 'notable', 'keystone', 'jewel', 'mastery', 'start', 'attribute'];
// Orbit radii of the game. Orbits 1 to 8: node positions of the official export. Orbit 9: its arc centres. The tables of poe2db and of the
// game export differ from the official positions by up to 12 units on orbits 2 to 9, so the atlas files get this table too.
const RADII = [0, 82, 164, 334, 488, 657, 839, 250, 1076, 1320];

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const r1 = (n) => Math.round(n * 10) / 10;
// Removes markup. Line breaks inside a stat stay.
const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1')
  .split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
const lines = (a) => (a || []).flatMap((s) => clean(s).split('\n')).filter(Boolean);
const key = (a, b) => (+a < +b ? a + '-' + b : b + '-' + a);

function kindOf(n) {
  if (n.classStartIndex !== undefined || n.isAscendancyStart) return 5;
  return n.isMastery ? 4 : n.isKeystone ? 2 : n.isNotable ? 1 : n.isJewelSocket ? 3 : n.isGenericAttribute ? 6 : 0;
}

// The drawn link from a to b: [a, b] for a straight line, [a, b, cx, cy, r, dir] for an arc.
// dir is the SVG sweep flag from a to b: 1 clockwise on screen, 0 counterclockwise.
function linkOf(G, a, b, problems) {
  const from = G.nodes[a], to = G.nodes[b];
  const c = (from.connections || []).find((x) => String(x.to) === String(b));
  let cx, cy;
  if (c && c.orbitX !== undefined) { cx = c.orbitX; cy = c.orbitY; }
  else if (!c && from.group === to.group && from.orbit === to.orbit && from.orbit > 0) { const g = G.groups[from.group]; cx = g.x; cy = g.y; }
  else return [+a, +b]; // no centre, or an entry with orbit 0: a straight line
  const ra = Math.hypot(from.x - cx, from.y - cy), rb = Math.hypot(to.x - cx, to.y - cy);
  if (Math.abs(ra - rb) > 1.5) { problems.push(`link ${a}-${b}: the arc centre is ${r1(ra)} and ${r1(rb)} from its ends`); return [+a, +b]; }
  let da = Math.atan2(to.y - cy, to.x - cx) - Math.atan2(from.y - cy, from.x - cx);
  while (da <= -Math.PI) da += 2 * Math.PI;
  while (da > Math.PI) da -= 2 * Math.PI;
  return [+a, +b, r1(cx), r1(cy), r1((ra + rb) / 2), da > 0 ? 1 : 0];
}

// The options of a choice node, one text for each: its stats, or "Grants Skill: <name>" and the text of the skill. "; " stands between the parts.
const skillLine = (g) => 'Grants Skill: {' + clean(g.typeLine || g.baseType) + '}';
const optionsOf = (n) => (n.variantEffects || []).map((v) => {
  const own = (v.stats || []).map((s) => clean(s).replace(/\n/g, ' ')).filter(Boolean), g = v.grantedSkill;
  return [...new Set([...(g ? [skillLine(g), clean(g.secDescrText).replace(/\n/g, ' ')] : []), ...own])].filter(Boolean).join('; ');
});

// data.json -> { tree (data/tree.js), index (data/tree-index.json), left: nodes left out with the reason, problems }.
function buildPassive(G) {
  const problems = [], left = [];
  const all = Object.values(G.nodes).filter((n) => n && n.skill !== undefined && n.skill !== null);
  if (all.length < 4000) throw new Error('data.json holds ' + all.length + ' nodes');
  const isAsc = (n) => !!n.ascendancyId;
  const main = all.filter((n) => !isAsc(n));
  const T = { v: VERSION, nodes: {}, edges: [], startEdges: [], groups: {}, radii: [0], starts: {}, bounds: [0, 0, 0, 0], free: {}, locked: {}, lockedEdges: [], asc: {} };
  const I = { v: VERSION, sid: {}, adj: [], starts: {}, names: {}, opts: {}, kind: {}, classBase: {}, ascClass: {}, asc: {}, ascAlt: {} };

  const ascOf = {}; // ascendancy id -> { name, cls, over: pairs of an ascendancy that takes the tree of another one }
  const effect = new Map(); // id of an option -> [node, number of the option]
  for (const n of all) (n.variantEffects || []).forEach((v, i) => effect.set(v.effect, [n.skill, i + 1]));
  const start = {}; // class number -> start node
  for (const n of main) if (n.classStartIndex !== undefined) for (const i of [].concat(n.classStartIndex)) start[i] = n.skill;
  G.classes.forEach((c, i) => {
    T.starts[c.name] = I.starts[c.name] = start[i];
    I.classBase[c.name] = [c.base_str, c.base_dex, c.base_int];
    for (const a of c.ascendancies || []) if (a.name) { I.ascClass[a.name] = c.name; ascOf[a.id] = { name: a.name, cls: c.name, over: a.overridePairs }; }
    for (const [id, over] of Object.entries(c.overridePairs || {})) {
      const o = G.skillOverrides[over];
      if (!o || !G.nodes[id]) { left.push([id, o ? clean(o.name) : '?', `${c.name} name for a node that is not in the export`]); continue; }
      (I.opts[id] = I.opts[id] || {})[c.name] = [clean(o.name), (o.stats || []).map(clean).filter(Boolean)];
    }
  });

  const shown = new Set();
  // The lock of a node: it can be taken after every node of need is taken, for an Ascendancy class or for all. null: no lock.
  // Nodes of an Ascendancy style are options of another node and are left out.
  const lockOf = (n) => { const u = n.unlockConstraint; return u ? { need: (u.nodes || []).map(Number), asc: u.ascendancy ? (ascOf[u.ascendancy] || {}).name || u.ascendancy : '' } : null; };
  for (const n of main) {
    const k = kindOf(n), name = clean(n.name), lock = lockOf(n);
    if (n.id) I.sid[n.id] = n.skill;
    if (n.isFree) { T.free[n.skill] = [r1(n.x), r1(n.y), name, (n.stats || []).map(clean).filter(Boolean)]; left.push([n.skill, name, 'quest reward node, costs 0 points']); continue; }
    I.names[n.skill] = name; I.kind[n.skill] = k;
    if (lock && (/^Ascendancy/.test(n.id || '') || !(lock.need.length || lock.asc))) { left.push([n.skill, name, 'locked: needs node ' + lock.need.join(', ')]); continue; }
    if (!lock) shown.add(String(n.skill));
    const row = [r1(n.x), r1(n.y), k, name, k === 5 || k === 6 ? 0 : (n.stats || []).map(clean).filter(Boolean), n.group, n.orbit];
    if (I.opts[n.skill]) row.push(I.opts[n.skill]);
    if (lock) { row[7] = row[7] || 0; row.push(lock); T.locked[n.skill] = row; continue; }
    T.nodes[n.skill] = row;
    if (G.groups[n.group]) T.groups[n.group] = [r1(G.groups[n.group].x), r1(G.groups[n.group].y)];
  }
  // Links. A mastery is a picture in the game: it has no link here, so no path goes through it.
  // Its row keeps the ids of the nodes it belongs to, in the last field.
  const seen = new Set();
  for (const n of main) for (const o of n.out || []) {
    const m = G.nodes[o];
    if (m && !!n.isMastery !== !!m.isMastery) {
      const [pic, own] = n.isMastery ? [n, m] : [m, n], row = T.nodes[pic.skill] || T.locked[pic.skill];
      if (row) (row[7] = row[7] || []).push(own.skill);
    }
    if (!m || isAsc(m) || n.isMastery || m.isMastery || n.isFree || m.isFree) continue;
    const e = key(n.skill, m.skill);
    if (seen.has(e)) continue;
    seen.add(e);
    I.adj.push([n.skill, m.skill]);
    const known = (x) => shown.has(String(x.skill)) || !!T.locked[x.skill];
    if (!known(n) || !known(m)) continue;
    const l = linkOf(G, n.skill, m.skill, problems);
    if (T.locked[n.skill] || T.locked[m.skill]) T.lockedEdges.push(l);
    else (kindOf(n) === 5 || kindOf(m) === 5 ? T.startEdges : T.edges).push(l);
  }
  for (const n of main) if (n.orbit && !T.radii[n.orbit] && G.groups[n.group]) T.radii[n.orbit] = Math.round(Math.hypot(n.x - G.groups[n.group].x, n.y - G.groups[n.group].y));
  const xs = Object.values(T.nodes);
  T.bounds = [Math.min(...xs.map((p) => p[0])), Math.min(...xs.map((p) => p[1])), Math.max(...xs.map((p) => p[0])), Math.max(...xs.map((p) => p[1]))].map(Math.round);

  // Ascendancy trees, one per ascendancy name. Positions are those of the export.
  for (const n of all.filter(isAsc)) {
    const a = ascOf[n.ascendancyId];
    if (!a) { left.push([n.skill, clean(n.name), 'ascendancy ' + n.ascendancyId + ' has no name']); continue; }
    const t = T.asc[a.name] = T.asc[a.name] || { cls: a.cls, start: 0, nodes: {}, edges: [] };
    const k = kindOf(n);
    if (k === 5) t.start = n.skill;
    t.nodes[n.skill] = [r1(n.x), r1(n.y), k, clean(n.name) || a.name, (n.stats || []).map(clean).filter(Boolean), n.group, n.orbit];
    if (n.isFree) t.nodes[n.skill].push({ free: 1 });
    if (n.isMultipleChoice || n.isMultipleChoiceOption) t.nodes[n.skill].push({ choice: n.isMultipleChoice ? 1 : 2 });
    if (n.variantEffects) t.nodes[n.skill].push({ o: optionsOf(n) });
    // A lock names nodes, or one option of a node.
    const need = ((n.unlockConstraint || {}).nodes || []).map((x) => effect.get(x) || [x, 0]);
    if (need.length) t.nodes[n.skill].push(Object.assign({ need: need.map((x) => Number(x[0])) }, need.some((x) => x[1]) ? { opt: need[0][1] } : {}));
    for (const x of need) if (!G.nodes[x[0]]) problems.push(`${n.skill} ${clean(n.name)}: the lock names ${x[0]}, that is no node`);
    I.asc[n.id] = [n.skill, clean(n.name) || a.name, a.name];
    for (const o of n.out || []) if (G.nodes[o] && G.nodes[o].ascendancyId === n.ascendancyId && !G.nodes[o].isMastery && !n.isMastery) t.edges.push(linkOf(G, n.skill, G.nodes[o].skill, problems));
  }
  // An ascendancy without nodes of its own: the tree of another one, with other names and texts on some nodes. The node ids stay.
  for (const a of Object.values(ascOf)) {
    const pairs = Object.entries(a.over || {}).filter(([id]) => G.nodes[id] && G.nodes[id].ascendancyId), from = pairs.length ? ascOf[G.nodes[pairs[0][0]].ascendancyId] : null;
    if (!from || from === a || T.asc[a.name]) continue;
    const base = T.asc[from.name], nodes = Object.assign({}, base.nodes), ids = {};
    for (const [id, over] of pairs) {
      const o = G.skillOverrides[over], row = nodes[id];
      if (!o || !row) { problems.push(`${a.name}: no text for node ${id}`); continue; }
      nodes[id] = Object.assign(row.slice(), { 3: clean(o.name), 4: [...new Set([...(o.stats || []).map(clean), ...(o.grantedSkill ? [skillLine(o.grantedSkill)] : [])])].filter(Boolean) });
      if (o.id) ids[o.id] = [Number(id), clean(o.name)];
    }
    T.asc[a.name] = { cls: a.cls, of: from.name, start: base.start, nodes, edges: base.edges };
    I.ascAlt[a.name] = { of: from.name, ids };
  }
  return { tree: T, index: I, left, problems };
}

// Every difference between two passive trees, as lines grouped by topic.
function diffPassive(oldT, newT, oldI, newI) {
  [oldT, newT] = [oldT, newT].map((T) => Object.assign({}, T, { nodes: Object.assign({}, T.nodes, T.locked), edges: [...T.edges, ...(T.lockedEdges || [])] }));
  const out = { 'nodes added': [], 'nodes removed': [], names: [], stats: [], kinds: [], positions: [], 'links added': [], 'links removed': [], curves: [], 'class names and stats': [], ascendancies: [], index: [] };
  const nm = (T, id) => id + ' ' + (T.nodes[id] ? T.nodes[id][3] : '?');
  for (const id of Object.keys(newT.nodes)) if (!oldT.nodes[id]) out['nodes added'].push(nm(newT, id) + ' (' + KIND[newT.nodes[id][2]] + ')');
  for (const [id, o] of Object.entries(oldT.nodes)) {
    const n = newT.nodes[id];
    if (!n) { out['nodes removed'].push(nm(oldT, id)); continue; }
    if (o[3] !== n[3]) out.names.push(`${id}: "${o[3]}" -> "${n[3]}"`);
    if (lines(o[4] || []).join(' | ') !== lines(n[4] || []).join(' | ')) out.stats.push(`${id} ${n[3]}: "${lines(o[4] || []).join(' | ')}" -> "${lines(n[4] || []).join(' | ')}"`);
    if (o[2] !== n[2]) out.kinds.push(`${id} ${n[3]}: ${KIND[o[2]]} -> ${KIND[n[2]]}`);
    const d = Math.hypot(o[0] - n[0], o[1] - n[1]);
    if (d > 1.5) out.positions.push(`${id} ${n[3]}: ${o[0]}, ${o[1]} -> ${n[0]}, ${n[1]}`);
  }
  const links = (T) => new Map([...T.edges, ...T.startEdges].map((e) => [key(e[0], e[1]), e]));
  const a = links(oldT), b = links(newT);
  const isMastery = (e) => e.some((id, i) => i < 2 && newT.nodes[id] && newT.nodes[id][2] === 4);
  for (const [k, e] of b) if (!a.has(k)) out['links added'].push(nm(newT, e[0]) + ' to ' + nm(newT, e[1]));
  for (const [k, e] of a) if (!b.has(k)) out['links removed'].push(nm(oldT, e[0]) + ' to ' + nm(oldT, e[1]) + (isMastery(e) ? ' (mastery picture)' : ''));
  const curve = (e) => e.slice(2).join(' ');
  for (const [k, e] of b) if (a.has(k) && curve(a.get(k)) !== curve(e)) out.curves.push(nm(newT, e[0]) + ' to ' + nm(newT, e[1]) + ': ' + (e.length > 2 ? 'arc, radius ' + e[4] : 'straight'));
  for (const id of new Set([...Object.keys(oldI.opts), ...Object.keys(newI.opts)])) {
    const x = oldI.opts[id] || {}, y = newI.opts[id] || {};
    for (const c of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const f = (v) => (v ? v[0] + ' [' + lines(v[1]).join(' | ') + ']' : 'none');
      if (f(x[c]) !== f(y[c])) out['class names and stats'].push(`${id} ${c}: ${f(x[c])} -> ${f(y[c])}`);
    }
  }
  for (const k of ['starts', 'classBase', 'ascClass']) for (const c of new Set([...Object.keys(oldI[k] || {}), ...Object.keys(newI[k] || {})])) {
    if (JSON.stringify((oldI[k] || {})[c]) !== JSON.stringify((newI[k] || {})[c])) out.index.push(`${k} ${c}: ${JSON.stringify((oldI[k] || {})[c])} -> ${JSON.stringify((newI[k] || {})[c])}`);
  }
  for (const g of new Set([...Object.keys(oldI.sid), ...Object.keys(newI.sid)])) if (oldI.sid[g] !== newI.sid[g]) out.index.push(`id ${g}: ${oldI.sid[g]} -> ${newI.sid[g]}`);
  for (const a of new Set([...Object.keys(oldT.asc || {}), ...Object.keys(newT.asc || {})])) {
    const x = (oldT.asc || {})[a], y = (newT.asc || {})[a];
    if (!x || !y) { out.ascendancies.push(a + (y ? ': added, ' + Object.keys(y.nodes).length + ' nodes' : ': removed')); continue; }
    for (const id of new Set([...Object.keys(x.nodes), ...Object.keys(y.nodes)])) {
      const p = x.nodes[id], q = y.nodes[id], text = (n) => (n ? n[3] + ' ' + JSON.stringify([n[4], ...n.slice(7)]) : 'none');
      if (text(p) !== text(q)) out.ascendancies.push(`${a} ${id}: ${text(p)} -> ${text(q)}`);
    }
    if (JSON.stringify([x.start, x.edges]) !== JSON.stringify([y.start, y.edges])) out.ascendancies.push(a + ': other links');
  }
  const an = Object.keys(newI.asc || {}).length, ao = Object.keys(oldI.asc || {}).length;
  if (an !== ao) out.index.push(`ascendancy node ids: ${ao} -> ${an}`);
  return out;
}

// Atlas texts the game export leaves out. From poe2db.tw/us/Atlas_passive_skill, read 2026-12-27.
const ATLAS_KEEP = { 20254: ['Ezomyte Cities contain Reactivation Runes'] };
const ATLAS_OPTIONS = { 59874: ['Add a Desecrated Modifier', '10% chance to add 2 Desecrated Modifiers', 'Guarantee maximum Sockets'] };
// Puts the stat texts of the game export (R) into the atlas data (A). Returns { atlas, list, changed }: list names each change.
function mergeAtlas(A, R) {
  const list = [], changed = new Set();
  const atlas = JSON.parse(JSON.stringify(A));
  for (const n of Object.values(atlas.nodes)) {
    const r = n && n.id && R.passives[n.skill];
    if (!r || !Array.isArray(r.stat_text)) continue;
    const next = r.stat_text.slice();
    for (const k of ATLAS_KEEP[n.skill] || []) if (!lines(next).includes(k)) next.push(k);
    if (lines(n.stats).join('\n') !== lines(next).join('\n')) {
      const o = lines(n.stats), w = lines(next), same = o.slice().sort().join('\n') === w.slice().sort().join('\n');
      list.push(`${n.skill} ${clean(n.name)}: ${same ? 'line order' : '"' + o.filter((x) => !w.includes(x)).join(' | ') + '" -> "' + w.filter((x) => !o.includes(x)).join(' | ') + '"'}`);
      n.stats = next;
      changed.add(n);
    }
    const opt = ATLAS_OPTIONS[n.skill];
    if (opt && !n.variantEffects) {
      n.variantEffects = opt.map((s) => ({ stats: [s] }));
      n.isMultipleChoiceVariant = true; n.isKeystone = true; delete n.isNotable;
      changed.add(n);
      list.push(`${n.skill} ${clean(n.name)}: choice node with ${opt.length} options`);
    }
  }
  return { atlas, list, changed: [...changed] };
}
// Replaces the changed nodes in the text of atlas-tree.json. The rest of the file stays as it is.
function patchAtlasText(text, atlas, changed) {
  for (const n of changed) {
    const head = text.indexOf('"' + n.skill + '": {'), from = text.lastIndexOf('\n', head) + 1, pad = text.slice(from, head);
    const end = text.indexOf('\n' + pad + '}', head) + 1 + pad.length + 1;
    text = text.slice(0, head) + '"' + n.skill + '": ' + JSON.stringify(n, null, 4).split('\n').join('\n' + pad) + text.slice(end);
  }
  return text;
}
// Puts the orbit radii of the game into the text of atlas-tree.json or genesis-tree.json.
function patchRadii(text) {
  const from = text.indexOf('[', text.indexOf('"orbitRadii"')), to = text.indexOf(']', from) + 1;
  if (from < 0 || text.indexOf('"orbitRadii"') < 0) throw new Error('no orbitRadii in the file');
  let i = 0;
  const next = text.slice(from, to).replace(/[\d.]+/g, () => String(RADII[i++]));
  if (i !== RADII.length) throw new Error('orbitRadii holds ' + i + ' values');
  return text.slice(0, from) + next + text.slice(to);
}
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);

// Coordinates of the images. One pixel of a sheet is `unit` units of the tree.
function buildArt(G, dir) {
  const problems = [], sheets = {}, fr = {};
  for (const s of SHEETS) {
    const j = read(path.join(dir, s + '.json')), img = fs.readFileSync(path.join(dir, s + '.webp'));
    if (img.toString('latin1', 0, 4) !== 'RIFF' || img.toString('latin1', 8, 12) !== 'WEBP') problems.push(s + '.webp is not a WebP image');
    sheets[s] = { file: s + '.webp', w: j.meta.size.w, h: j.meta.size.h, bytes: img.length };
    fr[s] = {};
    for (const [k, v] of Object.entries(j.frames)) fr[s][k.slice(k.indexOf(':') + 1) + (/^skills/.test(s) ? '|' + k.split(/Active|Inactive/)[0] : '')] = [v.frame.x, v.frame.y, v.frame.w, v.frame.h];
  }
  const icons = [], at = new Map(), nodes = {};
  const add = (rect) => { const k = rect.join(); if (!at.has(k)) { at.set(k, icons.length); icons.push(rect); } return at.get(k); };
  const mastery = [], mAt = new Map();
  for (const n of Object.values(G.nodes)) {
    if (!n || n.skill === undefined || (!n.icon && !n.isMastery)) continue;
    if (n.isMastery) {
      const rect = fr['mastery-effect-active'][n.activeEffectImage];
      if (!rect) { problems.push(`${n.skill}: no mastery image`); continue; }
      const k = rect.join(); if (!mAt.has(k)) { mAt.set(k, mastery.length); mastery.push(rect); }
      nodes[n.skill] = mAt.get(k);
      continue;
    }
    const rect = fr.skills[n.icon + '|' + (n.isKeystone ? 'keystone' : n.isNotable ? 'notable' : 'normal')];
    if (!rect) { problems.push(`${n.skill} ${clean(n.name)}: no icon`); continue; }
    nodes[n.skill] = add(rect);
  }
  // class names change the icon too
  const cls = {};
  for (const c of G.classes) for (const [id, over] of Object.entries(c.overridePairs || {})) {
    const o = G.skillOverrides[over], n = G.nodes[id];
    if (!n) continue;
    const rect = o && o.icon && fr.skills[o.icon + '|' + (n.isKeystone ? 'keystone' : n.isNotable ? 'notable' : 'normal')];
    if (rect && nodes[id] !== add(rect)) (cls[c.name] = cls[c.name] || {})[id] = add(rect);
  }
  for (const a of G.classes.flatMap((c) => c.ascendancies || [])) for (const [id, over] of Object.entries((a.name && a.overridePairs) || {})) {
    const o = G.skillOverrides[over], n = G.nodes[id], rect = o && o.icon && n && fr.skills[o.icon + '|' + (n.isNotable ? 'notable' : 'normal')];
    if (rect && nodes[id] !== add(rect)) (cls[a.name] = cls[a.name] || {})[id] = add(rect);
  }
  const f = fr.frame, tri = (a, b, c) => ({ no: f[a], can: f[b], taken: f[c] });
  const frames = {
    small: tri('PSSkillFrame', 'PSSkillFrameHighlighted', 'PSSkillFrameActive'),
    notable: tri('NotableFrameUnallocated', 'NotableFrameCanAllocate', 'NotableFrameAllocated'),
    keystone: tri('KeystoneFrameUnallocated', 'KeystoneFrameCanAllocate', 'KeystoneFrameAllocated'),
    jewel: tri('JewelFrameUnallocated', 'JewelFrameCanAllocate', 'JewelFrameAllocated'),
    ascSmall: tri('AscendancyFrameNormalUnallocated', 'AscendancyFrameNormalCanAllocate', 'AscendancyFrameNormalAllocated'),
    ascNotable: tri('AscendancyFrameNotableUnallocated', 'AscendancyFrameNotableCanAllocate', 'AscendancyFrameNotableAllocated'),
    ascStart: f.AscendancyStartNode,
    anoint: tri('BlightedNotableFrameUnallocated', 'BlightedNotableFrameCanAllocate', 'BlightedNotableFrameAllocated'),
  };
  for (const [k, v] of Object.entries(frames)) if ([].concat(Array.isArray(v) ? [v] : Object.values(v)).some((x) => !x)) problems.push('frame not found: ' + k);
  const art = { v: VERSION, source: RAW + 'assets/', dir: 'data/tree-art', unit: 2, sheets, icons, mastery, nodes, cls, frames, lines: fr.line, jewels: fr.jewel, jewelRadius: fr['jewel-radius'], groupBackground: fr['group-background'], background: fr['background-duelist'] };
  return { art, problems };
}

// ---------- images of the atlas trees, the Genesis Tree and the Atlas Masters ----------
const SITE = 'https://poe2db.tw', CDN = 'https://cdn.poe2db.tw/image/', ICONS = 'Art/2DArt/SkillIcons/passives/';
const LEAGUES = { breach: 'Breach', expedition: 'Expedition', temple: 'Incursion', delirium: 'Delirium', abyss: 'Abyss', ritual: 'Ritual' }; // page tree -> subtree of the game
// Atlas Master icons: <Master>Keystone<1 to 12>.webp, in the order of poe2db.tw/us/Atlas_Masters (read 2026-12-27). That page lists the last
// row of Doryani in another order than data/atlas-masters.json.
const MASTER_ORDER = { 'doryani-4-1': 12, 'doryani-4-2': 10, 'doryani-4-3': 11 };
const SCALE = 'AtlasPassiveSkillScreenKeystoneFrameNormal'; // a frame that is on the atlas sheet too: it gives the scale of the single images
// The list of images and which node uses which. A: atlas-tree.json, N: genesis-tree.json, R and B: the game export of both trees, M: atlas-masters.json.
// Returns { atlas, problems }. atlas: { unit (tree units per sheet pixel), px (tree units per pixel of a single image), sheets, icons, nodes, frames, trees }
//   sheets: name -> { file, url, w, h, bytes }. w, h and bytes are 0 until the images are imported.
//   icons:  [kind, sheet, x, y, w, h] a part of a sheet, [kind, sheet] a whole image, [kind] a node with a frame only. kind: small | notable | keystone | slot
//   nodes:  { atlas, genesis, masters }: node id -> icon number
//   frames: { atlas, genesis }: kind -> { no, can, taken }, each [sheet, x, y, w, h] or [sheet]
//   trees:  page tree -> { bg: [sheet, x, y] middle of the background from the start node, start: sheet, counter: [x, y] }
function planAtlasArt(A, N, R, B, M) {
  const problems = [], sheets = {}, icons = [], at = new Map(), nodes = { atlas: {}, genesis: {}, masters: {} };
  const sheet = (url, more) => { const file = path.posix.basename(url), name = file.replace(/(-4)?\.webp$/, ''); if (sheets[name] && sheets[name].url !== url) problems.push('two images are named ' + name); sheets[name] = Object.assign({ file, url, w: 0, h: 0, bytes: 0 }, more); return name; };
  const single = (art) => sheet(CDN + art.replace(/\.(dds|png)$/, '') + '.webp');
  const add = (row) => { const k = row.join(); if (!at.has(k)) { at.set(k, icons.length); icons.push(row); } return at.get(k); };
  const kind = (n) => (n.isKeystone ? 'keystone' : n.isNotable ? 'notable' : 'small');
  const sp = A.sprites, on = (s) => s['0.5'], big = { small: sp.normalActive, notable: sp.notableActive, keystone: sp.keystoneActive };
  for (const [k, s] of [['small', sp.normalActive], ['notable', sp.notableActive], ['keystone', sp.keystoneActive], ['frame', sp.frame]]) if (!s) problems.push('no sheet for ' + k);
  const main = sheet(SITE + on(sp.normalActive).filename, { w: on(sp.normalActive).w, h: on(sp.normalActive).h }), fr = sheet(SITE + on(sp.frame).filename, { w: on(sp.frame).w, h: on(sp.frame).h });
  const rect = (name, c) => [name, c.x, c.y, c.w, c.h];
  for (const n of Object.values(A.nodes)) {
    if (!n || !n.id || /Start_?$/.test(n.id)) continue;
    // The icon name of the game export goes first: the sheet is from an earlier version. An icon that is not there in the size of the
    // node is taken in another size, then as a single image.
    const g = R.passives[n.skill], icon = g && g.icon ? g.icon.replace(/\.dds$/, '.png') : n.icon, k = kind(n), c = [k, 'notable', 'keystone', 'small'].map((x) => on(big[x]).coords[icon]).find(Boolean);
    if (!c && !/^Art\//.test(icon || '')) { problems.push(`${n.skill} ${clean(n.name)}: no icon`); continue; }
    nodes.atlas[n.skill] = add(c ? [k, ...rect(main, c)] : [k, single(icon)]);
  }
  for (const n of Object.values(N.nodes)) {
    if (!n || !n.id || /StartNode_?$/.test(n.id)) continue;
    if (/Slot$/.test(n.id)) { nodes.genesis[n.skill] = add(['slot']); continue; } // the slot shows the Wombgift that lies in it
    if (!/^Art\//.test(n.icon || '')) { problems.push(`${n.skill} ${clean(n.name)}: no icon`); continue; }
    nodes.genesis[n.skill] = add([kind(n), single(n.icon)]);
  }
  for (const b of M.boards) b.rows.forEach((row, r) => row.options.forEach((o, c) => {
    const id = b.key + '-' + (r + 1) + '-' + (c + 1);
    nodes.masters[id] = add(['keystone', single(ICONS + 'AtlasMasters/' + b.key[0].toUpperCase() + b.key.slice(1) + 'Keystone' + (MASTER_ORDER[id] || r * 3 + c + 1))]);
  }));
  const F = on(sp.frame).coords, tri = (a, b, c) => { const l = [a, b, c].map((k) => { if (!F[k]) problems.push('frame not found: ' + k); return F[k] && rect(fr, F[k]); }); return { no: l[0], can: l[1], taken: l[2] }; };
  const game = (f) => ({ no: [single(f.unallocated)], can: [single(f.allocatable)], taken: [single(f.allocated)] });
  const frames = {
    atlas: {
      small: tri('PSSkillFrame', 'PSSkillFrameHighlighted', 'PSSkillFrameActive'),
      notable: tri('NotableFrameUnallocated', 'NotableFrameCanAllocate', 'NotableFrameAllocated'),
      keystone: tri('KeystoneFrameUnallocated', 'KeystoneFrameCanAllocate', 'KeystoneFrameAllocated'),
    },
    genesis: { small: game(B.art.passive_frame), notable: game(B.art.notable_frame), slot: game(B.art.keystone_frame) },
  };
  if (path.posix.basename(R.art.keystone_frame.unallocated) !== SCALE) problems.push('the keystone frame of the atlas has another name: ' + R.art.keystone_frame.unallocated);
  single(R.art.keystone_frame.unallocated);
  const trees = {};
  for (const [key, id] of Object.entries(LEAGUES)) {
    const p = Object.values(R.passives).find((x) => x.is_atlas_root && x.atlas_subtree && x.atlas_subtree.id === id), s = p && p.atlas_subtree;
    if (!s) { problems.push('no subtree ' + id); continue; }
    trees[key] = { bg: [single(s.background), s.illustration.x, s.illustration.y], start: single(s.image), counter: [s.counter.x, s.counter.y] };
  }
  return { atlas: { v: '1.0', unit: 2, px: 1, sheets, icons, nodes, frames, trees }, problems };
}
// Width and height of a WebP image, from its header. null: no WebP image.
function webpSize(b) {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const k = b.toString('latin1', 12, 16);
  if (k === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (k === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1]; }
  if (k === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  return null;
}
// Reads the size of every image of the list from a folder. Returns { atlas, problems }. A sheet with other measures than its coordinates is a problem.
function readAtlasArt(atlas, dir) {
  const out = JSON.parse(JSON.stringify(atlas)), problems = [];
  for (const [name, s] of Object.entries(out.sheets)) {
    let b = null;
    try { b = fs.readFileSync(path.join(dir, s.file)); } catch (_) { problems.push(s.file + ' is not in the folder'); continue; }
    const size = webpSize(b);
    if (!size) { problems.push(s.file + ' is not a WebP image'); continue; }
    if (/^atlas-(skills|frame)$/.test(name) && (size[0] !== s.w || size[1] !== s.h)) problems.push(`${s.file} is ${size.join(' x ')}, the coordinates are for ${s.w} x ${s.h}`);
    [s.w, s.h] = size; s.bytes = b.length;
  }
  // The keystone frame is on the sheet and a single image. Both show the same width in the tree.
  const one = out.sheets[SCALE], part = out.frames.atlas.keystone.no;
  if (one.w) out.px = Math.round((part[3] * out.unit / one.w) * 1e4) / 1e4;
  return { atlas: out, problems };
}

const ascii = (s) => s.replace(/[^\x00-\x7f]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const treeText = (T) => ['// PoE2 passive tree (main tree), official export ' + VERSION + ' (grindinggear/poe2-skilltree-export). Written by scripts/import-tree.js.',
  '// free: quest reward nodes. asc: one tree per ascendancy. locked, lockedEdges: nodes that need other nodes first, and their links.',
  '// node: [x, y, kind, name, stats|0, group, orbit, classNames?]  kind: 0 small, 1 notable, 2 keystone, 3 jewel, 4 mastery picture, 5 class start, 6 attribute',
  '// mastery picture: field 7 holds the ids of the nodes it belongs to.',
  '// locked node: classNames is 0 when there are none. Field 8 is { need: [ids, all of them], asc: ascendancy or "" }.',
  '// asc: { cls, start, nodes, edges, of? }. of: the ascendancy whose tree it takes, with other names and texts on some nodes. The node ids are the same.',
  '// ascendancy node: fields 0 to 6 as above, then flags: { free: 1 } costs 0 points, { choice: 1 } one of the nodes behind it can be taken, { choice: 2 } such a node,',
  '//   { o: [text of each option] } one option is active, { need: [ids, all of them], opt: number of the option the needed node has to have }.',
  '// edge: [a, b] straight, [a, b, cx, cy, radius, dir] arc. dir: SVG sweep flag from a to b.',
  'window.POE2_TREE = ' + ascii(JSON.stringify(T)) + ';', ''].join('\r\n');
const readTree = (file) => { const s = fs.readFileSync(file, 'utf8'); return JSON.parse(s.slice(s.indexOf('{', s.indexOf('POE2_TREE')), s.lastIndexOf('}') + 1)); };

// Downloads the images of the list one by one into an empty folder. The first refusal ends the run.
async function fetchAtlas(dir) {
  if (!dir) throw new Error('Give an empty folder.');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length) throw new Error('The folder is not empty: ' + dir);
  const list = Object.values(read(path.join(DATA, 'tree-art.json')).atlas.sheets);
  let sum = 0;
  for (const s of list) {
    const r = await fetch(s.url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; tree-import)' } });
    if (!r.ok) throw new Error(s.url + ': HTTP ' + r.status + '. Stopped.');
    const b = Buffer.from(await r.arrayBuffer());
    if (!webpSize(b)) throw new Error(s.url + ' is not a WebP image. Stopped.');
    fs.writeFileSync(path.join(dir, s.file), b);
    sum += b.length;
    console.log([s.file, b.length, webpSize(b).join(' x '), s.url].join('  '));
    await new Promise((done) => setTimeout(done, 150));
  }
  console.log(list.length + ' files, ' + sum + ' bytes');
}
// --atlas-plan and --atlas-art: the atlas part of tree-art.json. The passive part stays as it is.
function mainAtlas(plan, dir, write) {
  const file = path.join(DATA, 'tree-art.json'), art = read(file);
  let next = art.atlas, problems = [];
  if (plan) {
    const p = planAtlasArt(read(path.join(DATA, 'atlas-tree.json')), read(path.join(DATA, 'genesis-tree.json')), read(path.join(plan, 'Atlas.min.json')), read(path.join(plan, 'BrequelTree.min.json')), read(path.join(DATA, 'atlas-masters.json')));
    next = p.atlas; problems = p.problems;
    for (const [k, s] of Object.entries((art.atlas || {}).sheets || {})) if (next.sheets[k] && s.url === next.sheets[k].url && s.bytes) Object.assign(next.sheets[k], { w: s.w, h: s.h, bytes: s.bytes }); // sizes of images that are imported
    if (art.atlas) next.px = art.atlas.px;
  }
  if (!next) { console.error('tree-art.json has no list of atlas images. Run --atlas-plan first.'); return 2; }
  if (dir) { const r = readAtlasArt(next, dir); next = r.atlas; problems.push(...r.problems); }
  console.log(`Atlas images: ${Object.keys(next.sheets).length} files, ${next.icons.length} icons. Nodes with an icon: atlas ${Object.keys(next.nodes.atlas).length}, Genesis Tree ${Object.keys(next.nodes.genesis).length}, Atlas Masters ${Object.keys(next.nodes.masters).length}. Scale of the single images: ${next.px}.`);
  for (const p of problems) console.log('PROBLEM: ' + p);
  if (problems.length) return 2;
  if (!write) return JSON.stringify(next) === JSON.stringify(art.atlas) ? 0 : 1;
  if (dir) {
    const to = path.join(DATA, 'tree-art');
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, '.gitignore'), '*\n');
    for (const s of Object.values(next.sheets)) fs.copyFileSync(path.join(dir, s.file), path.join(to, s.file));
  }
  art.atlas = next;
  fs.writeFileSync(file, JSON.stringify(art));
  console.log('written');
  return 0;
}

async function fetchAll(dir) {
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const files = ['data.json', ...SHEETS.flatMap((s) => ['assets/' + s + '.json', 'assets/' + s + '.webp'])];
  for (const f of files) {
    const r = await fetch(RAW + f);
    if (!r.ok) throw new Error(f + ': HTTP ' + r.status);
    fs.writeFileSync(path.join(dir, f), Buffer.from(await r.arrayBuffer()));
    console.log('saved ' + f);
  }
}

function main(argv) {
  const opt = (k) => { const a = argv.find((x) => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : ''; };
  const dir = argv.find((x) => !x.startsWith('--')), write = argv.includes('--write');
  if (opt('atlas-plan') || opt('atlas-art')) return mainAtlas(opt('atlas-plan'), opt('atlas-art'), write);
  if (!dir) { console.error('Give the folder that holds data.json of the official export.'); return 2; }
  const G = read(path.join(dir, 'data.json'));
  const next = buildPassive(G);
  const problems = next.problems.slice();
  let oldT = { nodes: {}, edges: [], startEdges: [] }, oldI = { sid: {}, opts: {} };
  try { oldT = readTree(path.join(DATA, 'tree.js')); oldI = read(path.join(DATA, 'tree-index.json')); } catch (e) { console.log('current data not read: ' + e.message); }
  let count = 0;
  const print = (title, list) => { console.log(`${title}: ${list.length}`); for (const l of list) console.log('  ' + l); count += list.length; };
  console.log(`Passive tree: ${oldT.v || 'none'} -> ${next.tree.v}. ${Object.keys(next.tree.nodes).length} nodes, ${next.tree.edges.length + next.tree.startEdges.length} links, ${[...next.tree.edges, ...next.tree.startEdges].filter((e) => e.length > 2).length} arcs, ${Object.keys(next.tree.asc).length} ascendancies.`);
  for (const [k, v] of Object.entries(diffPassive(oldT, next.tree, oldI, next.index))) print(k, v);
  console.log('left out: ' + next.left.length);
  for (const l of next.left) console.log('  ' + l[0] + ' ' + l[1] + ' (' + l[2] + ')');
  let atlas = null;
  if (opt('atlas')) {
    atlas = mergeAtlas(read(path.join(DATA, 'atlas-tree.json')), read(opt('atlas')));
    print('atlas stat texts', atlas.list);
    print('orbit radii', ['atlas-tree.json', 'genesis-tree.json'].filter((f) => read(path.join(DATA, f)).constants.orbitRadii.join() !== RADII.join()).map((f) => f + ': the table of the game'));
  }
  let art = null;
  if (opt('art')) {
    art = buildArt(G, opt('art'));
    problems.push(...art.problems);
    console.log(`art: ${art.art.icons.length} icons, ${art.art.mastery.length} mastery pictures, ${Object.keys(art.art.nodes).length} nodes with an image`);
  }
  for (const p of problems) console.log('PROBLEM: ' + p);
  if (problems.length) return 2;
  if (write) {
    fs.writeFileSync(path.join(DATA, 'tree.js'), treeText(next.tree));
    fs.writeFileSync(path.join(DATA, 'tree-index.json'), JSON.stringify(next.index));
    if (atlas) {
      atlas.atlas.constants.orbitRadii = RADII;
      const f = path.join(DATA, 'atlas-tree.json'), text = patchRadii(patchAtlasText(fs.readFileSync(f, 'utf8'), atlas.atlas, atlas.changed)), g = path.join(DATA, 'genesis-tree.json');
      fs.writeFileSync(g, patchRadii(fs.readFileSync(g, 'utf8')));
      if (JSON.stringify(sorted(JSON.parse(text))) !== JSON.stringify(sorted(atlas.atlas))) throw new Error('atlas-tree.json: the patched text differs from the merged data');
      fs.writeFileSync(f, text);
    }
    if (art) {
      const to = path.join(DATA, 'tree-art');
      fs.mkdirSync(to, { recursive: true });
      fs.writeFileSync(path.join(to, '.gitignore'), '*\n');
      for (const s of SHEETS) fs.copyFileSync(path.join(opt('art'), s + '.webp'), path.join(to, s + '.webp'));
      const was = path.join(DATA, 'tree-art.json');
      try { const more = read(was).atlas; if (more) art.art.atlas = more; } catch (_) { /* no file yet */ }
      fs.writeFileSync(was, JSON.stringify(art.art));
    }
    console.log('written');
    return 0;
  }
  console.log(`differences: ${count}`);
  return count ? 1 : 0;
}

module.exports = { RADII, patchRadii, planAtlasArt, readAtlasArt, webpSize, buildPassive, diffPassive, mergeAtlas, buildArt, readTree, linkOf, kindOf, clean, lines };
if (require.main === module) {
  const a = process.argv.slice(2);
  const fail = (e) => { console.error(e.message); process.exitCode = 2; };
  if (a[0] === '--fetch') fetchAll(a[1] || '').catch(fail);
  else if (a[0] === '--fetch-atlas') fetchAtlas(a[1] || '').catch(fail);
  else process.exitCode = main(a);
}
