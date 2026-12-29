'use strict';
// What is known about a build of any class: the kind of its damage, its skills, weapons, defence, passives, needs and the lines its gear has.
//
// profileOf(build, phase, settings) joins the loaded guide with the closest build of data/class-builds.json:
//     { profile, match, sure, note, skill, from, base, guess }
//     guess     true: the guide does not name its main skill, and it is not sure which one it is
//     match     'ascendancy-skill' | 'class-skill' | 'skill': a build with the main skill of the guide, from the same ascendancy, class or any class. A build of the
//               data made from the page of the guide goes first (profile.address)
//               'ascendancy': no build has the skill. The closest build of the ascendancy by weapon and skill tags. What the guide lacks comes from it
//               'class': only the class is known. 'none': only the facts of the guide
//     sure      'high' | 'medium' | 'low' | 'none'
//     note      what matched, in one or two sentences, for the page
//     skill     the main skill of the guide, or null
//     from      { field: 'user' | 'guide' | 'profile' | 'class' }. A field that is not listed is not known
//     base      the profile as the data file has it, without the guide, or null
// Order of facts: typed by the user, the loaded guide, the profile, the class. The inputs are not changed and every result is a new object.
// The main skill comes from the first of these that names a skill of the stage: the user, the build of the data with the same page (from.skill 'profile'), the title of the
// guide, the name of the stage, the first of the priority gems of the page (stage.priority). Without one the closest build decides among the skills with the most supports.
// A skill in another gem counts like any other (gemData.rowsOf). An earlier stage has the main skill of the last one, or the one its name says. A leveling stage without
// that skill in the first place has its own: the skill with the most supports (stageSkill).
//
// Fields of a profile:
//     id, class, ascendancy, name, confidence, complete, url
//     address   true: the build was made from the page of the guide
//     host      the gem that holds the main skill, or null: the skill has sockets of its own
//     kind      'attack' | 'spell' | 'dot' | 'ignite' | 'bleed' | 'poison' | 'totem' | 'minion', or null: what a damage figure has to work out
//     skill, skillText, damageSkill, minion, count, granted    the skill of the guide, its name in the game, the skill that deals the damage, the minion,
//               the number in use, and [[support or item, granted skill]] for builds that deal damage only through those
//     part      label of the part of damageSkill that carries the damage, or null: the main part
//     gems      [[skill, [supports], weapon set or nothing]], the main skill first
//     weapons   { set1, set2, set3, extra, use }: { main: [item classes], off: [item classes] } or null. use: the set of the main skill.
//               extra: the weapons of the Squire. alt: another choice for the first set. null: not known. []: an empty hand
//     defence   the types of defence, the most important first
//     keystones, keystoneIds, notables, ascNodes, anoint
//     attrs { str, dex, int }, spirit { need, have, open, sum, want }, minAps. sum: worked out from the gems. want: need is the maximum Spirit the page asks for
//     countFrom 'calc': the number is an own calculation. A result of profileOf() leaves it out
//     weights   { stat key: value of one unit }, the scale of build.weights
//     gear      { slot: { bases, uniques, lines, alt: [the same form] } }. 'weapon' and 'offhand' are the set of the main skill, 'weapon2' and
//               'offhand2' the next one, 'weapon3' and 'offhand3' the last. Slots with Extra: worn by the Squire
//     a line    { text, key, stat: [trade ids], side, weight, must, least, best: [low, high], ilvl, from }. A line with parts has each: [{ text, key,
//               stat, least, best }]: any part will do, with all: true the item needs every part. keys: all stat keys of a line that has several
//     missing   the facts that are not known, in words. A result of profileOf() leaves out what the guide has and the notes about the sources of the data file
const fs = require('fs');
const path = require('path');
const engine = require('./engine');
const gemData = require('./gemData');
const TREE_KINDS = { notable: 1, keystone: 2 };

const file = (name) => path.join(__dirname, '..', 'data', name);
const load = (name, none) => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (_) { return none; } };
// One form for the address of a page: without protocol, "www.", language part, query, place in the page and slash at the end. '' for a text that is no address of a page.
function addressOf(url) {
  const m = /^\s*(?:https?:)?(?:\/\/)?(?:www\.)?([^/?#\s]+\.[^/?#\s]+)(\/[^?#\s]*)/i.exec(String(url || '')), at = m ? m[2].replace(/^\/[a-z]{2}(?:[_-][a-z0-9]{2,4})?(?=\/)/i, '').replace(/\/+$/, '') : '';
  return at ? (m[1] + at).toLowerCase() : '';
}
let DATA = null, ROSTER = null, SKILLS = null, TREE = null;
const data = () => {
  if (!DATA) {
    DATA = load('class-builds.json', { lines: [], pieces: [], builds: [], aliases: {} });
    DATA.at = new Map(DATA.builds.map((b) => [b.id, b]));
    DATA.alias = new Map(Object.entries(DATA.aliases || {}).map(([k, v]) => [k.toLowerCase(), v.toLowerCase()]));
    DATA.deals = new Set(DATA.builds.filter((b) => b.skill && !b.granted && b.kind).map((b) => norm(b.skill))); // main skills of builds that deal damage
    DATA.byGrant = new Set(DATA.builds.filter((b) => b.skill && b.granted).map((b) => norm(b.skill))); // main skills that deal damage through a support or an item only
    DATA.page = new Map(); // address -> the builds that were made from the page
    for (const b of DATA.builds) if (b.url && !b.url.includes('?')) { const a = addressOf(b.url); if (!DATA.page.has(a)) DATA.page.set(a, []); DATA.page.get(a).push(b); }
  }
  return DATA;
};
const roster = () => (ROSTER = ROSTER || load('class-roster.json', { classes: [], altAscendancies: [] }));
// The kind and the tags of a skill that no profile has: data/skills.json, or the gem list of the app without that file.
const skillTable = () => (SKILLS = SKILLS || { full: load('skills.json', { skills: {} }).skills || {}, gems: load('build-data.json', { gems: {} }).gems || {} });
const tree = () => {
  if (!TREE) {
    TREE = load('tree-index.json', { kind: {}, names: {}, asc: {}, ascClass: {} });
    TREE.byName = {}; TREE.ascIds = new Set(); TREE.ascName = {};
    for (const [id, k] of Object.entries(TREE.kind)) if (k === TREE_KINDS.notable || k === TREE_KINDS.keystone) (TREE.byName[TREE.names[id]] = TREE.byName[TREE.names[id]] || []).push(+id);
    for (const [id, name, asc] of Object.values(TREE.asc)) { TREE.ascIds.add(id); const k = asc + '|' + name; if (!TREE.ascName[k]) TREE.ascName[k] = id; }
  }
  return TREE;
};

// ---------- reading the packed file ----------
const uniq = (l) => [...new Set(l)];
const isPair = (v) => Array.isArray(v) && typeof v[0] === 'number';
const copy = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const SIDE = [null, 'prefix', 'suffix'];
function lineOf([at, weight, must, least, best, ilvl]) {
  const [parts, all, side] = data().lines[at];
  const list = parts.map(([text, key, stat], i) => ({
    text, key: Array.isArray(key) ? key[0] : key || null, stat: (stat || []).map((s) => (/^\d/.test(s) ? 'explicit.stat_' + s : s)),
    least: Array.isArray(least) ? least[i] : least == null ? null : least, best: best == null ? null : isPair(best) ? best.slice() : best[i] ? best[i].slice() : null
  }));
  const keys = uniq(parts.flatMap(([, key]) => (Array.isArray(key) ? key : key ? [key] : [])));
  const out = { text: list.map((x) => x.text).join(all ? ', ' : ' | '), key: list[0].key, stat: uniq(list.flatMap((x) => x.stat)), side: SIDE[side || 0], weight, must: !!must, least: list[0].least, best: list[0].best, ilvl: ilvl || null, from: 'profile' };
  if (keys.length > 1) out.keys = keys;
  if (list.length > 1) { out.each = list; if (all) out.all = true; }
  return out;
}
const pieceOf = (at) => { const [bases, uniques, lines] = data().pieces[at]; return { bases: bases.slice(), uniques: uniques.slice(), lines: lines.map(lineOf) }; };
// The packed row of a build in full. A field the file leaves out is null or an empty list.
function expand(b) {
  const p = Object.assign({ id: null, class: null, ascendancy: null, name: null, confidence: null, complete: false, url: null, kind: null, skill: null, skillText: null, damageSkill: null, part: null, minion: null, count: null, granted: null, gems: [], weapons: { set1: null, set2: null, use: 'set1' }, defence: [], keystones: [], keystoneIds: [], notables: [], ascNodes: [], anoint: [], attrs: null, spirit: null, minAps: null, weights: null, missing: [] }, copy(Object.assign({}, b, { gear: null })));
  for (const [k, v] of Object.entries(data().aliases || {})) if (v === p.skill) p.skillText = k;
  p.skillText = p.skillText || p.skill;
  p.gear = {};
  for (const [slot, list] of Object.entries(b.gear || {})) { const [first, ...alt] = list.map(pieceOf); p.gear[slot] = Object.assign(first, { alt }); }
  if (p.spirit && !p.spirit.open) p.spirit.open = [];
  return p;
}
// A profile by its id. The part after the class is enough when one build has it.
function byId(id) {
  const d = data(), b = d.at.get(id) || (() => { const l = d.builds.filter((x) => x.id.slice(x.id.indexOf('/') + 1) === id || x.id.endsWith('/' + id)); return l.length === 1 ? l[0] : null; })();
  return b ? expand(b) : null;
}
const ids = () => data().builds.map((b) => b.id);
const ofAscendancy = (name) => data().builds.filter((b) => b.ascendancy === name).map(expand);
// One short row for each build: for a list to pick from.
const heads = () => data().builds.map((b) => ({ id: b.id, class: b.class, ascendancy: b.ascendancy, name: b.name, kind: b.kind || null, skill: b.skill || null, complete: b.complete }));

// ---------- the skills of a guide ----------
// One name for one skill: "Spectre: Quill Crab", "Spectre: {0}" and "Bind Spectre" are the same.
function norm(name) {
  let n = String(name || '').replace(/[\u2018\u2019]/g, "'").replace(/\s*\([^)]*\)$/, '').trim().toLowerCase();
  const a = data().alias; n = a.get(n) || n;
  const m = n.match(/^(.+?): /);
  return m && data().alias.size && [...a.values()].includes(m[1] + ': {0}') ? m[1] + ': {0}' : n;
}
let LOWER = null; // norm name -> [row of skills.json, row of build-data.json]
function factsOf(skill) {
  if (!LOWER) { const t = skillTable(); LOWER = new Map(); for (const [k, v] of Object.entries(t.full)) LOWER.set(norm(k), { full: v, name: k }); for (const [k, v] of Object.entries(t.gems)) { const n = norm(k), o = LOWER.get(n) || { name: k }; o.gem = v; LOWER.set(n, o); } }
  const o = LOWER.get(norm(skill)); if (!o) return null;
  const f = o.full || {}, tags = uniq((f.tags || []).concat((o.gem || {}).tags || []).map((t) => t.toLowerCase()));
  const part = o.full && f.main >= 0 ? (f.parts || [])[f.main] || {} : null; // the part with the damage. A buff or a warcry can have one
  const kind = f.kind === 'minion' || f.kind === 'companion' || tags.includes('minion') ? 'minion' : f.kind === 'totem' || tags.includes('totem') ? 'totem' : f.kind === 'attack' || f.kind === 'blocking' ? 'attack' : f.kind === 'spell' ? 'spell'
    : part ? (part.damage ? 'attack' : 'spell') : o.full ? null : tags.includes('attack') ? 'attack' : tags.includes('spell') ? 'spell' : null;
  const summons = kind === 'minion' && !!o.full && (!!f.binds || !!gemData.boundOf(skill) || !!gemData.boundOf(o.name + ': {0}') || gemData.minionsOf(o.name).length > 0);
  // Without the skill table every attack and spell counts. aid: a curse, a mark, a buff or a trigger, it can deal damage too
  return { name: o.name, kind, tags, hits: o.full ? !!part || summons : !!kind, aid: !!o.full && !summons && (AID_KIND.test(f.kind) || kind === 'minion' || tags.some((t) => AID_TAG.test(t))), support: !!(o.gem && o.gem.support), helps: f.kind === 'warcry' || (!!o.full && !part && !summons) };
}
const AID_KIND = /^(?:buff|banner|warcry|link|mark|trigger|meta|command|shapeshift)$/, AID_TAG = /^(?:curse|mark|herald|aura)$/;
const rowsOf = (ph) => gemData.rowsOf(ph).map((r) => Object.assign(r, { id: norm(r.skill) }));
const lastOf = (build) => { const l = (build && build.phases) || []; return l[l.length - 1] || null; };
function stageOf(build, phase) {
  if (phase && typeof phase === 'object') return phase;
  return (phase != null && ((build && build.phases) || []).find((p) => p.key === phase || p.name === phase)) || lastOf(build);
}

// ---------- the main skill ----------
// Supports that give a skill with damage: those of the data file and of data/skills.json (by).
let GRANTS = null;
const grants = (row) => {
  if (!GRANTS) GRANTS = new Set(data().builds.flatMap((b) => (b.granted || []).map((g) => g[0])).concat(Object.values(skillTable().full).filter((s) => s.by && s.main >= 0).map((s) => s.by)).map(norm));
  return row.sups.some((s) => GRANTS.has(norm(s)));
};
const isAid = (row) => { const f = factsOf(row.skill); return !!f && f.aid && !grants(row); };
// Can the skill of a row deal damage: { skill, sups, held } of gemData.rowsOf().
function plays(row) {
  const f = factsOf(row.skill), id = norm(row.skill);
  if (f && f.support) return false;
  return !!(f && f.hits) || data().deals.has(id) || (!!f && grants(row)) || (gemData.holderOf(row.skill) === 'totem' && (row.held || []).some((n) => (factsOf(n) || {}).hits));
}
// The skills of a stage that can deal damage, the strongest first: a curse, a mark, a buff or a trigger last, then by the number of supports, then as the guide lists them.
const strongest = (rows) => rows.filter(plays).sort((a, b) => isAid(a) - isAid(b) || b.sups.length - a.sups.length || a.i - b.i);
// The row of a skill. One with sockets of its own goes before one in another gem.
const rowOf = (rows, name) => { const l = rows.filter((r) => r.id === norm(name)); return l.find((r) => !r.host) || l[0] || null; };
const wordsOf = (t) => ' ' + String(t || '').normalize('NFD').replace(/[\u0300-\u036f\u2018\u2019']/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// The skill a title names: the first one in the text, of two at one place the longer name. A curse, a mark or a buff counts when the title names no other skill.
function namedIn(title, rows) {
  const t = wordsOf(title), can = rows.filter(plays), hit = (list) => list.map((r) => { const n = wordsOf(r.skill.replace(/:.*$/, '')); return { r, n: n.length, at: n.length < 5 ? -1 : Math.max(t.indexOf(n), t.indexOf(n.trimEnd() + 's ')) }; }).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at || b.n - a.n)[0];
  return t.length < 5 ? null : (hit(can.filter((r) => !isAid(r))) || hit(can.filter(isAid)) || { r: null }).r;
}
// The gems whose name shares a word with a text: "Zombies" and Raise Zombie. Words of a class, an ascendancy, an element or a kind of damage do not count.
// Of these the ones with the most supports. A gem whose damage is not known counts when no gem with damage has as many supports as the other ones.
const COMMON = new Set('the of and with for from into to in on a an fire cold ice frost lightning storm chaos physical elemental blood poison shock spell spells attack attacks minion minions spirit shield magic rare form day night'.split(' '));
const stem = (w) => w.replace(/(?:mers?|ers?|ing|s)$/, (e, at) => (at < 3 ? e : ''));
let BASE = null; // the attacks a weapon comes with
const isBase = (r) => (BASE = BASE || new Set((load('score-rules.json', {}).baseAttacks || []).map(norm))).has(r.id);
// Two words with one end of five letters or more: Bleedquake and Earthquake.
const sameEnd = (a, b) => a.length > 6 && b.length > 6 && a !== b && a.slice(-5) === b.slice(-5);
function wordRows(text, rows, build) {
  const no = wordsOf([build && build.className, build && build.ascendancy].filter(Boolean).join(' ')).trim().split(' ');
  const said = [...new Set(wordsOf(text).trim().split(' '))].filter((w) => w.length > 2 && !COMMON.has(w) && !no.includes(w)).map(stem).filter((w) => w.length > 3);
  const use = rows.filter((r) => { const f = factsOf(r.skill); return r.sups.length && !isBase(r) && (!isAid(r) || f.kind === 'minion') && !(f && f.support); }), deal = use.filter(plays), least = Math.max(0, ...use.map((r) => r.sups.length)) - 1;
  const can = deal.some((r) => r.sups.length >= least) ? deal : use;
  const hit = can.filter((r) => wordsOf(r.skill.replace(/:.*$/, '')).trim().split(' ').some((n) => !COMMON.has(n) && said.some((w) => stem(n) === w || (n.length > w.length + 3 && n.startsWith(w)) || sameEnd(n, w))));
  const most = Math.max(0, ...hit.map((r) => r.sups.length));
  return hit.filter((r) => r.sups.length === most && most >= Math.max(...can.map((x) => x.sups.length)) - 1);
}
const titleOf = (build, ph) => [(build && build.title) || (build && build.name), ph && ph.name].filter(Boolean).join(' ');
// The builds of the data that were made from the page of the guide. A guide of several pages: the page of the stage counts (its key starts with the address).
function recordsAt(build, ph) {
  const own = addressOf(String((ph && ph.key) || '').split('#')[0]), at = (own ? [own] : [build && build.url].concat((build && build.urls) || []).map(addressOf)).filter(Boolean);
  return at.map((a) => data().page.get(a)).find(Boolean) || [];
}
const LEVELING = /\b(?:level(?:l?ing)|campaign|story|acts?|interludes?)\b/i, SPAN = /\b(?:lvls?|levels?)\b|\b\d{1,2}\s*[-\u2013]\s*\d{1,2}\b/i, MAPS = 65;
const isLeveling = (ph) => LEVELING.test(ph.name || '') || (SPAN.test(ph.name || '') && ph.max < MAPS);
// The main skill of a stage: { row, how, tie }. how: 'user', 'guide' (the field mainSkill of a build), 'address', 'title', 'stage', 'priority', 'last' (the skill of the last stage) or 'supports'.
// tie: another skill has as many supports. null: nothing names one, the closest build of the data decides (find).
function skillIn(build, ph, settings, rows, records) {
  const own = (build && build.settings) || {}, typed = (settings && settings.mainSkill) || own.mainSkill || null, last = lastOf(build), none = (name) => ({ skill: name, id: norm(name), sups: [], set: undefined, i: -1, host: null, held: [] });
  if (typed) return { row: rowOf(rows, typed) || none(typed), how: 'user' };
  if (ph && ph !== last && ((build && build.phases) || []).includes(ph)) {
    const named = namedIn(ph.name, rows), first = rows.filter((r) => plays(r) && !isAid(r))[0], list = strongest(rows);
    if (named) return { row: named, how: 'stage' };
    const end = (settings && settings.lastSkill) || mainOf(build), row = end ? rowOf(rows, end) : null;
    if (row && (!isLeveling(ph) || (first && first.id === row.id))) return { row, how: 'last' };
    if (isLeveling(ph) && list.length && list[0].sups.length) return { row: list[0], how: 'supports', tie: list.slice(1).some((r) => r.sups.length === list[0].sups.length && isAid(r) === isAid(list[0])) };
    return null;
  }
  if (build && build.mainSkill) return { row: rowOf(rows, build.mainSkill) || none(build.mainSkill), how: 'guide' };
  const said = records.flatMap((b) => [b.skill, b.damageSkill]).filter(Boolean).map((n) => rowOf(rows, n)).find(Boolean); if (said) return { row: said, how: 'address' };
  const title = namedIn((build && build.title) || (build && build.name), rows); if (title) return { row: title, how: 'title' };
  const stage = namedIn(ph && ph.name, rows); if (stage) return { row: stage, how: 'stage' };
  const top = ph && Array.isArray(ph.priority) && ph.priority[0] ? rowOf(rows, ph.priority[0]) : null; if (top && plays(top)) return { row: top, how: 'priority' };
  const words = wordRows(titleOf(build, ph), rows, build); if (words.length && words.every((r) => r.id === words[0].id)) return { row: words[0], how: 'title' };
  return null;
}
// The main skill of the last stage, as the guide writes it, or null.
function mainOf(build) {
  const ph = lastOf(build); if (!ph) return null;
  const g = guideOf(build, ph, null), hit = g.known ? null : find(build, g);
  return g.known ? g.strong[0].skill : (hit.row && hit.row.skill) || g.guess;
}
// The main skill of a stage, as the guide writes it. null: nothing names one and the skill of the last stage is not in it. lastSkill: the main skill of the last stage when it is known.
function stageSkill(build, phase, lastSkill) {
  const ph = stageOf(build, phase), hit = ph && skillIn(build, ph, lastSkill ? { lastSkill } : null, rowsOf(ph), recordsAt(build, ph));
  return hit ? hit.row.skill : null;
}

// ---------- the match ----------
const share = (a, b) => { const x = new Set(a), y = new Set(b), n = [...x].filter((k) => y.has(k)).length; return x.size + y.size ? n / (x.size + y.size - n) : 0; };
const SHIELD = (c) => /Shields$|^Targes$|^Bucklers$/.test(c);
const sameClass = (a, b) => a === b || (a === 'Shields' && SHIELD(b)) || (b === 'Shields' && SHIELD(a));
const roleOf = (build, role) => Object.entries((build && build.weaponClasses) || {}).filter(([, r]) => r === role).map(([c]) => c);
// A skill in a gem that a companion uses: the weapons of the guide are the ones of the character, those of the profile are in its first set then.
const byCompanion = (row) => !!(row && row.host) && gemData.holderOf(row.host) === 'minion';
// 0 to 1: how much of the guide a build has: its skills and the supports of the main skill.
const likeness = (g, b, row) => (share(g.rows.map((r) => r.id), skillsOf(b).ids) + share(row.sups.map(norm), skillsOf(b).sups)) / 2;
// 0 to 1: the weapons of the guide against those of a profile. null: one of them is not known. row: the gem of the main skill.
function weaponFit(g, b, row) {
  const W = b.weapons || {}, use = W.use === 'extra' && byCompanion(row) ? W.set1 : W[W.use], sets = ['set1', 'set2', 'set3', 'extra', 'alt'].map((k) => W[k]).filter(Boolean);
  if (!g.main.length || !use || !use.main || !use.main.length) return null;
  const hit = (l) => g.main.some((c) => (l || []).some((x) => sameClass(c, x))), main = sameClass(g.main[0], use.main[0]) ? 1 : hit(use.main) ? 0.8 : sets.some((s) => hit(s.main)) ? 0.4 : 0;
  const off = !g.off.length || !use.off ? 0.5 : g.off.some((c) => use.off.some((x) => sameClass(c, x))) ? 1 : 0;
  return main * 0.8 + off * 0.2;
}
const RANK = { high: 0.2, medium: 0.1 };
// The skills of a build of the data and the supports of its main skill. A skill in another gem stands by itself here, as in the rows of the guide.
const SKILLS_OF = new WeakMap();
function skillsOf(b) {
  if (!SKILLS_OF.has(b)) { const rows = rowsOf(b); SKILLS_OF.set(b, { ids: rows.map((r) => r.id), sups: ((rows[0] || {}).sups || []).map(norm) }); }
  return SKILLS_OF.get(b);
}
// How close a profile is to the guide. row: the gem of the guide that is the main skill of the profile.
function closeness(g, b, row) {
  const w = weaponFit(g, b, row), own = skillsOf(b);
  let n = (b.complete ? 0.3 : 0) + (RANK[b.confidence] || 0) + (w == null ? 1 : w * 3) + share(g.rows.map((r) => r.id), own.ids) * 3;
  if (row) n += share(row.sups.map(norm), own.sups) * 3 + (g.known ? 0 : row.sups.length / Math.max(1, g.most) * 2) + (norm(b.skill) === row.id ? 0.5 : 0);
  return n;
}
const helps = (row) => isAid(row) && !!(factsOf(row.skill) || {}).helps; // a warcry, or an aid with no damage of its own in the data
const CLOSE = 8; // from here on a guide is nearly the build of the profile: a curse, a warcry or a trigger can be its main skill
// The best profile of a list whose skill the guide has. rows: the gems that can be the main skill.
function bySkill(g, list, rows) {
  let best = null;
  for (const b of list) {
    const own = [b.skill, b.damageSkill].filter(Boolean).map(norm);
    for (const row of rows) if (own.includes(row.id)) { const s = closeness(g, b, row); if (!g.known && s < CLOSE && helps(row) && rows.some((r) => !helps(r))) continue; if (!best || s > best.s) best = { b, row, s }; }
  }
  return best;
}
const BASIC = { ignite: 'spell', dot: 'spell', poison: 'attack', bleed: 'attack' };
// The closest build by weapon, kind of skill and tags.
function byShape(g, list) {
  let best = null;
  for (const b of list) {
    const f = factsOf(b.damageSkill || b.skill), kind = (f && f.kind) || BASIC[b.kind] || b.kind;
    const s = closeness(g, b, null) + (g.kind && g.kind === kind ? 2 : 0) + (g.known || !g.all ? 0 : (g.votes[kind] || 0) / g.all * 3) + (g.style && g.style === kind ? 1 : 0) + (g.tags.length && f ? share(g.tags, f.tags) * 3 : 0);
    if (!best || s > best.s) best = { b, row: null, s };
  }
  return best;
}
const STYLE = { melee: 'attack', ranged: 'attack', spell: 'spell', minion: 'minion' };
function guideOf(build, ph, settings) {
  const rows = rowsOf(ph), records = recordsAt(build, ph), said = skillIn(build, ph, settings, rows, records), typed = said && said.how === 'user' ? (settings && settings.mainSkill) || build.settings.mainSkill : null;
  const g = { typed, known: !!said, how: said ? said.how : null, tie: !!(said && said.tie), records, rows, main: roleOf(build, 'weapon'), off: roleOf(build, 'offhand').concat(roleOf(build, 'quiver')), most: Math.max(0, ...rows.map((r) => r.sups.length)) };
  if (said) { g.strong = [said.row]; g.any = [said.row]; } else {
    g.any = rows.filter((r) => { const f = factsOf(r.skill); return (!f || !f.support) && (plays(r) || !data().byGrant.has(r.id)); });
    const from = (most) => g.any.filter((r) => r.sups.length >= Math.max(Math.min(1, most), most - 1) && /* a guide that names no supports: every gem */ plays(r));
    g.strong = from(g.most); if (!g.strong.length) g.strong = from(Math.max(0, ...g.any.filter(plays).map((r) => r.sups.length)));
    const sum = (id) => g.strong.filter((r) => r.id === id).reduce((n, r) => n + r.sups.length, 0), top = Math.max(0, ...g.strong.map((r) => sum(r.id)));
    if (top > g.most * 2) g.strong = g.strong.filter((r) => sum(r.id) === top); // several copies of one gem: the build is about it
    const words = wordRows(titleOf(build, ph), g.strong, build); if (words.length) g.strong = words;
  }
  const f = g.strong[0] && factsOf(g.strong[0].skill);
  g.guess = g.strong[0] ? (said ? g.strong[0].skill : strongest(g.strong)[0].skill) : null;
  const guess = g.guess ? factsOf(g.guess) : f;
  g.votes = {}; g.all = 0; // the kinds of all gems, by their number of supports
  for (const r of g.any) { const k = (factsOf(r.skill) || {}).kind; if (k) { g.votes[k] = (g.votes[k] || 0) + 1 + r.sups.length; g.all += 1 + r.sups.length; } }
  g.style = STYLE[build && build.style] || null;
  g.kind = (guess && guess.kind) || (g.guess && guess ? null : g.style) || null; g.tags = (guess && guess.tags) || [];
  return g;
}
function find(build, g) {
  const all = data().builds, cls = (build && build.className) || (build && build.ascendancy && tree().ascClass[build.ascendancy]) || null, asc = (build && build.ascendancy) || null;
  const inAsc = asc ? all.filter((b) => b.ascendancy === asc) : [], inClass = cls ? all.filter((b) => b.class === cls) : [], deals = (l) => (g.known ? l : l.filter((b) => b.damageSkill || b.minion || b.kind === 'minion')), page = g.records[0];
  const steps = [
    [!page ? '' : page.ascendancy === asc ? 'ascendancy-skill' : page.class === cls ? 'class-skill' : 'skill', () => (page ? bySkill(g, g.records, g.strong) : null)], ['ascendancy-skill', () => bySkill(g, inAsc, g.strong)], ['class-skill', () => bySkill(g, deals(inClass), g.strong)],
    ['ascendancy-skill', () => (g.known ? null : bySkill(g, inAsc, g.any.filter((r) => r.sups.length)))], ['skill', () => bySkill(g, deals(all), g.strong)],
    ['ascendancy', () => (page && page.ascendancy === asc ? { b: page, row: null } : inAsc.length ? byShape(g, inAsc) : null)]
  ];
  for (const [match, run] of steps) { const hit = run(); if (hit) return Object.assign(hit, { match, cls, asc }); }
  return { match: roster().classes.some((c) => c.name === cls) ? 'class' : 'none', b: null, row: null, cls, asc };
}

// ---------- the facts of a guide ----------
// Notables, keystones and ascendancy nodes: the tree of the stage with the passives of the main weapon set, or the names the stage lists.
function passivesOf(build, ph) {
  const out = { notables: [], keystones: [], keystoneIds: [], ascNodes: [] };
  if (!ph) return out;
  const t = ph.tree && typeof ph.tree === 'object' ? uniq(Object.entries(ph.tree).flatMap(([k, l]) => (Array.isArray(l) && (!/^set\d$/.test(k) || k === 'set' + (ph.mainSet || 1)) ? l : [])).map(Number).filter((n) => n > 0)) : [], names = (ph.passives || []).filter((x) => typeof x === 'string'), asc = (ph.ascendancy || []).filter((x) => typeof x === 'string');
  if (!t.length && !names.length && !asc.length) return out;
  const T = tree(), list = t.length ? t : names.flatMap((n) => (T.byName[n] || []).slice(0, 1));
  for (const id of list) {
    if (T.ascIds.has(id)) out.ascNodes.push(id);
    else if (T.kind[id] === TREE_KINDS.keystone) { out.keystoneIds.push(id); out.keystones.push(T.names[id]); } else if (T.kind[id] === TREE_KINDS.notable) out.notables.push(id);
  }
  if (!out.ascNodes.length) out.ascNodes = asc.map((n) => T.ascName[build.ascendancy + '|' + n.replace(/\s*\([^)]*\)$/, '')]).filter(Boolean);
  return out;
}
const SLOTS = [[/^ring/, 'ring'], [/^jewel/, 'jewel'], [/^charm/, 'charm'], [/flask/, 'flask']];
const slotOf = (s) => (SLOTS.find(([re]) => re.test(s)) || [null, s])[1];
// The gear lines of a stage: "!" stands before a line the guide needs, "U:" before a unique item.
function gearOf(ph) {
  const out = {};
  for (const [s, list] of Object.entries((ph && ph.gear) || {})) {
    const p = (out[slotOf(s)] = out[slotOf(s)] || { bases: [], uniques: [], lines: [] });
    for (const raw of Array.isArray(list) ? list : []) {
      if (typeof raw !== 'string') continue;
      if (/^U:/.test(raw)) { p.uniques.push(engine.uniqueName(raw.slice(2))); continue; }
      const text = raw.replace(/^!/, ''), st = engine.lineStats(text), keys = uniq(st.map((x) => x.id));
      const line = { text, key: keys[0] || null, stat: [], side: null, weight: null, must: raw[0] === '!', least: null, best: null, ilvl: null, value: st[0] ? st[0].value : null, from: 'guide' };
      if (keys.length > 1) line.keys = keys;
      p.lines.push(line);
    }
    p.uniques = uniq(p.uniques);
  }
  for (const s of Object.keys(out)) if (!out[s].uniques.length && !out[s].lines.length) delete out[s];
  return out;
}
// A guide line gets the weight, the trade ids and the top roll of the same line of the profile. The other lines of the profile follow.
function joinPiece(guide, base) {
  if (!base) return Object.assign({}, guide, { alt: [] });
  const pool = [base].concat(base.alt).flatMap((p) => p.lines), used = new Set();
  const lines = guide.lines.map((l) => {
    const keys = l.keys || (l.key ? [l.key] : []), at = pool.find((x) => !used.has(x) && keys.length && (x.each && !x.all ? x.each.some((e) => e.key === l.key) : x.key === l.key));
    if (!at) return l;
    used.add(at);
    const part = at.each && !at.all ? at.each.find((e) => e.key === l.key) : at;
    return Object.assign({}, l, { stat: part.stat.slice(), side: at.side, weight: at.weight, must: l.must || at.must, least: part.least, best: part.best && part.best.slice(), ilvl: at.ilvl });
  });
  return { bases: base.bases, uniques: uniq(guide.uniques.concat(base.uniques)), lines: lines.concat(base.lines.filter((x) => !used.has(x))), alt: base.alt };
}

// ---------- the result ----------
const EMPTY = { id: null, class: null, ascendancy: null, name: null, confidence: null, complete: false };
const LIST = (l) => l.join(', ');
// The topic of a text about a missing fact: the table missingKeys of the data file, else its first words. 'source': a note about the sources of the data file.
const TOPICS = [[/^Main skill/, 'skill'], [/^Support gems/, 'gems'], [/^Number of/, 'count'], [/^Kind of damage/, 'kind'], [/^Damage| deals no damage/, 'damage'], [/^Spirit/, 'spirit'], [/^Attribute need/, 'attrs'], [/^Weapons/, 'weapons'], [/^Notables/, 'notables'], [/^Ascendancy nodes/, 'ascNodes']];
const topicOf = (text) => (data().missingKeys || {})[text] || (TOPICS.find(([re]) => re.test(text)) || [null, ''])[1];
const named = (b) => b.ascendancy + ', ' + b.name;
function profileOf(build, phase, settings) {
  const ph = stageOf(build, phase), g = guideOf(build, ph, settings), hit = find(build, g), base = hit.b ? expand(hit.b) : null, from = {}, bySkillMatch = /skill$/.test(hit.match);
  const p = base ? copy(base) : Object.assign(expand({}), copy(EMPTY)), set = (k, v, who) => { p[k] = v; from[k] = who; };
  for (const k of Object.keys(p)) { const v = p[k]; if (v != null && k !== 'missing' && !(Array.isArray(v) && !v.length) && !(k === 'gear' && !Object.keys(v).length) && !(k === 'weapons' && !v.set1 && !v.set2)) from[k] = 'profile'; }
  const drop = (keys, none) => { for (const k of keys) { p[k] = none === undefined ? null : copy(none); delete from[k]; } };
  const lack = (topics, text) => { if (topics) p.missing = p.missing.filter((m) => !topics.includes(topicOf(m))); if (text && !p.missing.includes(text)) p.missing.push(text); };
  lack(['source']);
  if (base && g.records.includes(hit.b)) p.address = true;
  if (hit.cls) set('class', hit.cls, build.className ? 'guide' : 'class');
  if (hit.asc) set('ascendancy', hit.asc, 'guide'); else if (!base) p.ascendancy = null;

  // skill
  const main = g.known ? g.strong[0] : hit.row || rowOf(g.rows, g.guess), skill = g.typed || (main ? main.skill : null), who = g.typed ? 'user' : g.how === 'address' ? 'profile' : 'guide', companion = byCompanion(main);
  if (!bySkillMatch) {
    const f = skill ? factsOf(skill) : null;
    drop(['skill', 'skillText', 'damageSkill', 'part', 'minion', 'count', 'granted', 'kind', 'minAps', 'spirit', 'attrs']); drop(['gems'], []);
    lack(['skill', 'damage', 'kind', 'count', 'gems', 'spirit', 'attrs']);
    if (g.kind) set('kind', g.kind, 'guide');
    const inside = main && gemData.holderOf(main.skill) === 'totem' ? main.held.find((n) => (factsOf(n) || {}).hits) : null; // a totem uses the skill it holds
    if (skill) { set('skill', f ? f.name : skill, who); set('skillText', skill, who); if (inside) set('damageSkill', factsOf(inside).name, 'guide'); else if (f && f.hits && f.kind !== 'minion') set('damageSkill', f.name, 'guide'); if (!f) lack(null, 'Skill data: ' + skill + ' is not in the skill list'); else if (!p.kind) lack(null, 'Kind of damage: ' + skill + ' deals none of its own'); } else lack(null, 'Main skill: the guide does not name one');
  } else { from.skill = from.skillText = who; }
  if (base && base.class !== p.class) { drop(['spirit']); lack(['spirit']); }
  if (p.countFrom) { if (p.count != null) lack(['count'], 'Number of ' + (p.kind === 'totem' ? 'totems' : 'minions') + ' in use'); drop(['count', 'countFrom']); }
  if (p.kind === 'minion') p.missing = [...new Set(p.missing.map((m) => (m === 'Number of minions in use' ? m + ': not known, one counts' : m)))]; // the words of the note on the damage figure: the page shows the two as one line
  if (main && main.host) set('host', main.host, 'guide');
  if (g.rows.length) { // the gems of the guide, the main skill first. One that sits in another gem has the supports of that gem here
    const first = main ? main.id : null, held = !!(main && main.host), l = ph.gems.filter((r) => Array.isArray(r) && r[0]).map(([s, sups, set], i) => ({ id: norm(s), i, row: [s, (sups || []).map(String)].concat(set ? [set] : []) }));
    const rest = held ? l.filter((r) => r.id !== first || r.row[1].length) : l.sort((a, b) => (b.id === first) - (a.id === first) || a.i - b.i);
    set('gems', (held ? [[main.skill, main.sups.slice()].concat(main.set ? [main.set] : [])] : []).concat(rest.map((r) => r.row)), 'guide'); lack(['gems', 'spirit']);
  }
  // weapons
  const W = p.weapons, third = roleOf(build, 'weapon3');
  if (companion) { // the weapons of the companion: the guide, the profile, the classes the skill works with
    const at = (slot) => uniq(((ph.squire || {}).items || []).filter((x) => x && x.slot === slot && x.cls).map((x) => x.cls)), hand = at('weapon'), k = gemData.skillOf(skill);
    if (hand.length) { W.extra = { main: hand, off: at('offhand') }; from.weapons = 'guide'; } else if (W.use !== 'extra' || !W.extra) W.extra = { main: k && k.weapons.length ? k.weapons.slice() : null, off: null };
    W.use = 'extra';
  }
  const use = companion ? 'set1' : W.use || 'set1';
  if (g.main.length || g.off.length) {
    const old = W[use] || { main: null, off: null };
    W[use] = { main: g.main.length ? g.main.slice() : old.main, off: g.off.length ? g.off.slice() : g.main.length && old.main && !g.main.some((c) => old.main.some((x) => sameClass(c, x))) ? null : old.off };
    from.weapons = 'guide'; lack(['weapons']);
  }
  if (third.length && !['set1', 'set2', 'set3'].some((k) => k !== use && W[k] && third.some((c) => (W[k].main || []).includes(c)))) { W[W.set2 ? 'set3' : 'set2'] = { main: third, off: null }; from.weapons = 'guide'; }
  if (hit.match === 'class') { const c = roster().classes.find((x) => x.name === hit.cls); if (!W[use] && c && c.weapons.length) { W[use] = { main: c.weapons.slice(), off: null }; from.weapons = 'class'; } }
  // defence
  if (build && typeof build.defence === 'string' && build.defence) set('defence', uniq([build.defence].concat(p.defence)), 'guide');
  // passives
  const own = passivesOf(build, ph);
  if (base && p.ascendancy !== base.ascendancy) { drop(['ascNodes'], []); lack(['ascNodes'], own.ascNodes.length ? null : 'Ascendancy nodes'); }
  if (base && p.class !== base.class) { drop(['notables', 'keystones', 'keystoneIds', 'anoint'], []); lack(['notables'], own.notables.length ? null : 'Notables of the tree'); }
  for (const k of ['notables', 'ascNodes']) if (own[k].length) set(k, own[k], 'guide');
  if (own.keystones.length || own.notables.length) { set('keystones', own.keystones, 'guide'); set('keystoneIds', own.keystoneIds, 'guide'); }
  if (own.notables.length) lack(['notables']);
  if (own.ascNodes.length) lack(['ascNodes']);
  // needs
  const a = (ph && ph.attrs) || {}, keys = ['str', 'dex', 'int'];
  if (keys.some((k) => a[k] > 0)) {
    set('attrs', Object.fromEntries(keys.map((k) => [k, a[k] > 0 ? a[k] : p.attrs && p.attrs[k] != null ? p.attrs[k] : a[k] === 0 ? 0 : null])), 'guide'); lack(['attrs']);
    const no = keys.filter((k) => p.attrs[k] == null); if (no.length) lack(null, 'Attribute need: ' + LIST(no.map((k) => ({ str: 'Strength', dex: 'Dexterity', int: 'Intelligence' })[k])));
  }
  const aps = (settings && settings.weaponApsMin) || ((build && build.settings) || {}).weaponApsMin;
  if (aps > 0) set('minAps', +aps, 'user');
  // gear
  const worn = Object.entries(gearOf(ph));
  for (const [slot, piece] of worn) { p.gear[slot] = joinPiece(piece, p.gear[slot]); from.gear = 'guide'; }
  const has = Object.keys(p.gear); p.missing = p.missing.map((m) => (/^Gear lines: /.test(m) ? 'Gear lines: ' + LIST(m.slice(12).split(', ').filter((s) => !has.includes(s))) : m)).filter((m) => m !== 'Gear lines: ');
  // weights: those of the build stay. The profile fills the keys that are missing or 0
  const w = (build && build.weights) || {}, full = Object.assign({}, w);
  for (const [k, v] of Object.entries((base && base.weights) || {})) if (!full[k]) full[k] = v;
  if (Object.keys(full).length) set('weights', full, Object.keys(w).length ? 'guide' : 'profile'); else drop(['weights']);

  // how sure, and what the page says
  const row = hit.row, weak = row && (g.known ? g.tie : row.sups.length < Math.max(3, g.most - 1) || (likeness(g, hit.b, row) < 0.5 && g.strong.some((r) => r.id !== row.id && r.sups.length >= row.sups.length && !isAid(r)))), other = base && weaponFit(g, hit.b, main);
  let sure = { 'ascendancy-skill': 'high', 'class-skill': 'medium', skill: 'low', ascendancy: 'low', class: 'low', none: 'none' }[hit.match];
  if (sure === 'high' && (weak || !hit.b.complete || hit.b.confidence === 'low' || (other != null && other < 0.3))) sure = 'medium';
  if (hit.match === 'class-skill' && other != null && other < 0.3) sure = 'low';
  const place = hit.asc || hit.cls, text = p.skillText || skill, gear = worn.length > 0, passives = own.notables.length + own.ascNodes.length > 0;
  const parts = !gear && !passives ? 'Gear and passives come from the closest build: ' : !gear ? 'Gear lines come from the closest build: ' : (passives ? '' : 'Passives come from the closest build. ') + 'Gear lines come from the guide and the closest build: ';
  const note = hit.match === 'ascendancy-skill' ? 'Build data: ' + named(base) + '.' + (weak ? ' The guide does not name its main skill. ' + text + ' is a guess.' : '')
    : hit.match === 'class-skill' ? 'Build data: ' + named(base) + '.' + (hit.asc ? ' No build of ' + hit.asc + ' has ' + text + '. The ascendancy nodes are not used.' : '')
      : hit.match === 'skill' ? 'Build data: ' + named(base) + '. No ' + (hit.cls || 'build of this class') + ' build has ' + text + '. Its passives are not used.'
        : hit.match === 'ascendancy' ? 'No build data for ' + (text || 'the main skill') + ' of ' + hit.asc + '. ' + parts + named(base) + '.'
          : hit.match === 'class' ? 'No build data for ' + (text ? text + ' of ' : '') + place + '. Only the class is known.' : 'No build data: the class of the build is not known.';
  return { profile: p, match: hit.match, sure, note, skill: skill || null, from, base, guess: !!weak || (!g.known && !hit.row && !!skill) };
}

module.exports = { profileOf, stageSkill, plays, addressOf, byId, ofAscendancy, ids, heads, roster };
