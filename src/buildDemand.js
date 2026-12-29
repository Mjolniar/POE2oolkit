'use strict';
// Which builds want an item. The rows are in data/build-demand.json: one for each kind of item that build guides and ladder
// characters wear, with its lines, the builds and a price where one was read.
//   wanted(text, o)    the rows that fit the item, best first: [{ id, name, state, share, builds, have, missing, low, open, price,
//                      expensive, targets }]. [] when no build wants it.
//     state    'wanted': everything the row needs is on the item. 'near': one needed line is missing and its side has an open slot
//     share    0 to 1, how much of the optimal item it is. A line counts by its weight, and by its value up to the best tier.
//              null for a unique item
//     builds   [{ name, effort, share, use, own }], the one with the most wearers first. effort: how much the player does, 'low' first
//     have     [{ text, value }] the lines of the optimal item it has
//     missing  [{ text, first, side, must, weight, low, item, least, again }] the lines it lacks, the most important first. first: the same
//              line with one modifier. side: 'p', 's', '' for a figure of the item, 'ps' for either side. low: the item has the line
//              under the least value, item is its text, least the value it
//              needs in the unit of that text. again: the item has one line of this kind, a second one is missing
//     low      the entries of missing that are low
//     open     { p, s } open slots. null when the copied text has no modifier headers. A Magic item counts as the Rare it can become
//     roll     unique items: { text, met, part, of } the wanted roll. met false: this copy has less, part: the wanted lines it has, of: how many
//              the roll needs. null when every copy fits
//   brief(text, o)     one line for a card, '' when no build wants the item:
//                      "Wanted by: <build>, <build> and 3 more. Match 71%. Missing: <line>. A prefix is open."
//                      "Wanted by: <build>. Match 80%. Low: <line of the item>, wanted <least value>."
//                      "Wanted by: <build>, <build> with one more line: <line>. A suffix is open."
//                      "Wanted by: <build>, <build>. Wanted roll: <line of the item>."
//                      "Wanted by: <build>, <build>. 1 of 2 wanted lines: <line of the item>."
//   ownOf(build)       the name of the data for a build of the app: by its profile (builds[].buildId, src/buildProfile.js), else by its
//                      skills and its ascendancy or class. '' when there is none
//   ownName(skill, ...names)   the build of the data that has the skill and one of the names in its name, '' when there is none
//   valuable(o)        the rows of the list "Valuable items of builds", by demand and difficulty: [{ id, kind, cls, made, lines, builds,
//                      more, price, note, at, search }]. search: the craft target whose search would price a row without a price. o.max: how many (60). o.divine: Exalted Orbs for one Divine Orb. o.read: { ver, of(id) } the
//                      readings of the craft searches (readings() in src/craftApp.js). A row with no price of its own takes one of them
//   byId(id), rows()
// o.item: the item of priceCheck.parse(text), when it was read before. o.own: the name of the user's build (ownOf). It stands first.
// Prices are asks. An ask is an unsold offer. An item whose price was read and is under CHEAP is no match.
// demand null: no share of the players was read for the builds of the row (rules.noDemand in the data). It stands after the rows with a
// demand. A build with read: false has no share. For the user of such a build the rows that name it stand first.
const fs = require('fs');
const path = require('path');
const pc = require('./priceCheck');
const { mainSkill } = require('./ledger');
const { profileOf } = require('./buildProfile');
const { RADIUS } = require('./itemValue'); // "Notable Passive Skills in Radius also grant ...", the start of a Time-Lost jewel line

const FILE = path.join(__dirname, '..', 'data', 'build-demand.json');
const EFFORT = { low: 2, medium: 1, high: 0.5 }; // the factor of the demand figure (rules.demand in the data)
const WHOLE = 3;     // an item with everything a row needs stands before one that lacks a line, unless that row counts three times as much (assumed)
const LEAST = { rare: 0.6, magic: 0.5, main: 0.5 }; // an item under this share of the optimal item is no match. main: with three main lines. A flask holds two lines
const STRONG = 8;    // a line of this weight or more is a main line
const NATURAL = new Set(['explicit', 'fractured', 'desecrated', 'crafted']);
const SLOTS = { Jewels: 2, Charms: 1, 'Life Flasks': 1, 'Mana Flasks': 1 }; // prefixes and suffixes of a full item, else 3
const EXTRA = [[/^# suffix modifiers? allowed$/, 's'], [/^# prefix modifiers? allowed$/, 'p']]; // a line of a Time-Lost jewel that adds a slot
const CHEAP = 20;    // Exalted Orbs. Under this price a card has no line (assumed)
const LEVEL = /to Level of all .* Skills/;
const NO_DEMAND = 0.001; // the demand of a row without a figure: under every figure of the data
const FULL = 1.25;   // a weapon at this part of the needed DPS has all its damage lines. At the needed DPS it has 80% of them (assumed)
const LIFT = 1.2;    // the trade site counts weapons and armour at 20% quality

let DATA = null, INDEX = null, BY_ID = null, UNREAD = null; // BY_ID: { profile id: build name }. UNREAD: the builds without a share
function load() {
  if (!DATA) {
    try { DATA = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) { DATA = { rows: [] }; } // no file: no build wants anything
    INDEX = new Map();
    for (const r of DATA.rows) { const k = r.class; if (!INDEX.has(k)) INDEX.set(k, []); INDEX.get(k).push(r); }
    BY_ID = new Map((DATA.builds || []).flatMap((b) => (b.buildId || []).map((id) => [id, b.name])));
    UNREAD = new Set((DATA.builds || []).filter((b) => b.read === false).map((b) => b.name));
  }
  return DATA;
}
const rows = () => load().rows;
const byId = (id) => rows().find((r) => r.id === id) || null;

// ---------- one line of a row ----------
// A line can name several modifiers ("a | b"), each with its own range. A modifier with two lines has both in one text ("a, b").
// alts: [{ parts: [template], best: [[lo, hi] or null], least: number or null, text }]
// Armour rows: the defence lines fit in the form of the item (sameDefence below).
// The parser writes a negative number as # too.
const template = (t) => pc.norm(t).replace(/-#/g, '#');
const altCache = new WeakMap();
function altsOf(line) {
  if (altCache.has(line)) return altCache.get(line);
  const texts = String(line.text || '').split(' | '), best = line.best || null, nested = best && best.some(Array.isArray);
  const out = texts.map((text, i) => {
    const b = !nested ? best : texts.length > 1 ? best[i] || null : best; // the range of this modifier, or one range for each of its two lines
    const two = b && Array.isArray(b[0]) ? b : null, parts = two && text.split(', ').length === two.length ? text.split(', ') : [text];
    const least = Array.isArray(line.least) ? (texts.length > 1 ? line.least[i] : line.least[0]) : line.least;
    return { text, parts: parts.map(template), best: two ? two : [b || null], least: Array.isArray(least) ? least[0] : least == null ? null : least };
  });
  altCache.set(line, out);
  return out;
}
// "Adds # to # ..." counts at the mean of its numbers. Every other line at its first number.
const valueOf = (l) => { const v = l.values || []; return !v.length ? null : /# to # /.test(l.tpl) ? (v[0] + (v[1] == null ? v[0] : v[1])) / 2 : v[0]; };
// The modifiers of the item that a build can want: no runes, no implicit lines, no enchantments.
const modsOf = (item) => item.mods.filter((m) => NATURAL.has(m.kind) && m.lines.length);
// A fixed number in a row ("retain 40% of Glory") is a # in the plain template of the item line.
const fits = (l, tpl) => { const t = l.tpl.replace(RADIUS, ''); return t === tpl || l.tplRanged.replace(RADIUS, '') === tpl || t === tpl.replace(/\d+(?:\.\d+)?/g, '#'); };
// The defence line of an item has the words of its own types: "#% increased Armour" is "#% increased Armour and Evasion" on another
// base, with the same range. A flat line for two types gives about half of each (data/mod-tiers.json: boots 160 to 190 Armour,
// or 72 to 85 with 65 to 78 Evasion). The result: the template of the row, and the factor on the number of the item.
const PERCENT = /^#% increased (?:armour|evasion rating|evasion|energy shield)(?:(?:,| and|, and) (?:armour|evasion rating|evasion|energy shield))*$/, FLATDEF = /^# to (?:armour|evasion rating|maximum energy shield)$/;
function sameDefence(mod, l, alt, i) {
  const t = alt.parts[i];
  if (PERCENT.test(t)) return PERCENT.test(l.tpl) ? 1 : 0;
  if (!FLATDEF.test(t) || !FLATDEF.test(l.tpl)) return 0;
  const two = mod.lines.filter((x) => FLATDEF.test(x.tpl)).length > 1, pair = alt.parts.filter((x) => FLATDEF.test(x)).length > 1;
  if (l.tpl === t) return two === pair ? 1 : two ? 2 : 0.5;
  return pair && !two ? 0.5 : 0; // a row for two types, an item with the other one of them
}
// The value of a row line on one modifier: { alt, value, ratio } or null. ratio: 1 at the best tier.
function onMod(alt, mod, armour) {
  let first = null, factor = 1;
  for (let i = 0; i < alt.parts.length; i++) {
    let l = mod.lines.find((x) => fits(x, alt.parts[i])), f = 1;
    if (armour && l) f = sameDefence(mod, l, alt, i) || 1;
    if (!l && armour) for (const x of mod.lines) { f = sameDefence(mod, x, alt, i); if (f) { l = x; break; } }
    if (!l && alt.parts.length === 1 && mod.lines.length > 1 && mod.lines.map((x) => x.tpl).sort().join(', ') === alt.parts[0].split(', ').sort().join(', ')) { l = mod.lines.find((x) => x.values.length) || mod.lines[0]; f = 1; }
    if (!l) return null;
    if (!i) { first = l; factor = f; }
  }
  const v = valueOf(first), value = v == null ? null : v * factor, lo = alt.best[0] && alt.best[0][0];
  const ratio = !(lo > 0) || value == null ? 1 : Math.max(0, Math.min(1, Math.abs(value) / lo));
  return { alt, value, ratio, text: first.text, least: amountText(first, alt.least == null ? null : alt.least / factor) };
}
function onItem(line, mods, used, armour) {
  let top = null;
  for (const m of mods) {
    if (used.has(m)) continue;
    for (const alt of altsOf(line)) { const x = onMod(alt, m, armour); if (x && (!top || enough(x) - enough(top) > 0 || (enough(x) === enough(top) && x.ratio > top.ratio))) top = Object.assign(x, { mod: m }); }
  }
  return top;
}
// "20 or more on average", "38% or more": the least value in the unit of the item line.
const amountText = (l, least) => (least == null ? '' : num(least) + (/^(?:-?#|# to #)%|^[a-z' ]*#%/.test(l.tpl) ? '%' : '') + ' or more' + (/# to # /.test(l.tpl) ? ' on average' : ''));
const enough = (x) => x.alt.least == null || x.value == null || Math.abs(x.value) >= x.alt.least;

// ---------- conditions that are no line ----------
// "Physical DPS 600 or more", "Energy Shield 400 to 500 or more". Figures count at 20% quality, the scale of the trade site.
// A condition in other words is passed on as text and does not decide.
// feeds: the lines that make the figure. They are not asked for when the item has the figure.
const PROPS = { Armour: 'Armour', Evasion: 'Evasion Rating', 'Energy Shield': 'Energy Shield' };
const DAMAGE = { physical: /^#% increased physical damage|^adds # to # physical damage$/, any: /^#% increased physical damage|^adds # to # (?:physical|fire|cold|lightning) damage$/ };
const DEFENCE = { Armour: /^#% increased armour(?! rating)|^# to armour$/, Evasion: /^#% increased evasion|^# to evasion rating$/, 'Energy Shield': /^#% increased energy shield|^# to maximum energy shield$/ };
function condition(text, item) {
  let m = /^(Physical )?DPS ([\d,]+)/.exec(text);
  if (m) return { text, what: m[1] ? 'Physical DPS' : 'DPS', feeds: m[1] ? DAMAGE.physical : DAMAGE.any, have: m[1] ? item.pdpsQ || 0 : item.dpsQ || 0, need: +m[2].replace(/,/g, '') };
  m = /^(Armour|Evasion|Energy Shield) ([\d,]+)/.exec(text);
  if (m) return { text, what: m[1], feeds: DEFENCE[m[1]], have: (item.props[PROPS[m[1]]] || 0) * (item.quality >= 20 || item.corrupted ? 1 : LIFT / (1 + (item.quality || 0) / 100)), need: +m[2].replace(/,/g, '') };
  return null;
}

// ---------- the text of a line ----------
const num = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 100) / 100));
const ELE = /^\+#% to (Fire|Cold|Lightning) Resistance$/, FLAT = /^Adds # to # (Fire|Cold|Lightning) damage to Attacks$/i, ALL = /^\+#% to all Elemental Resistances$/;
const listOf = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1] : a[0] || '');
// The modifiers of one line in fewer words: three resistances are "an Elemental Resistance". say(alt) gives the text of one.
// n: how many are named (2).
function shortly(line, say, n) {
  const alts = altsOf(line), out = [], ele = alts.filter((a) => ELE.test(a.text)), flat = alts.filter((a) => FLAT.test(a.text));
  if (ele.length > 1) out.push(say(Object.assign({}, ele[0], { text: '+#% to an Elemental Resistance' })));
  if (flat.length > 1) out.push(say(Object.assign({}, flat[0], { text: 'Adds # to # ' + listOf(flat.map((a) => FLAT.exec(a.text)[1])) + ' damage to Attacks' })));
  for (const a of alts) if (!(ele.length > 1 && (ele.includes(a) || ALL.test(a.text))) && !(flat.length > 1 && flat.includes(a))) out.push(say(a));
  return out.slice(0, n || 2).join(' or ') + (out.length > (n || 2) ? ' or a line like ' + (n === 1 ? 'it' : 'them') : '');
}
// The least value in the text: "11% or more increased Attack Speed", "+2 to Level of all Melee Skills".
function lineText(text, least, best) {
  const same = best && best[0] === best[1] && best[0] === least, amount = least == null ? '' : num(least), more = same ? '' : ' or more';
  if (least == null || !/#/.test(text)) return text;
  if (/^Adds # to # /.test(text)) return text.slice(12) + ', ' + amount + more + ' on average';
  if (/# to # /.test(text)) return text.replace('# to # ', amount + more + ' ');
  return text.replace(/#(%?)/, amount + '$1' + more).replace(/#/g, 'n');
}
// The least value of a modifier with two lines is the one of its first line.
const needText = (line, n) => shortly(line, (a) => a.parts.length > 1 ? a.text.split(', ').map((t, i) => (i ? t.replace(/\+?#%? (?:to |of |increased )?/, '') : lineText(t, a.least, a.best[0]))).join(' with ') : lineText(a.text, a.least, a.best[0]), n);
// The best tier in the text, for the list: "+140 to 159 to maximum Life".
function bestText(line) {
  return shortly(line, (a) => {
    const texts = a.parts.length > 1 ? a.text.split(', ') : [a.text];
    return texts.map((t, i) => {
      const b = a.best[i];
      if (!b || !/#/.test(t)) return t;
      const v = b[0] === b[1] ? num(b[0]) : num(b[0]) + ' to ' + num(b[1]);
      return /^Adds # to # /.test(t) ? t.slice(12) + ', ' + v + ' on average' : /# to # /.test(t) ? t.replace('# to # ', v + ' ') : t.replace(/#(%?)/, v + '$1').replace(/#/g, 'n');
    }).join(' with ');
  });
}

// ---------- the builds ----------
const wearers = (b) => b.share * b.use * (EFFORT[b.effort] || 1);
function buildsOf(row, own, only) {
  const list = row.builds.filter((b) => !only || only.has(b.name)).sort((a, b) => (own ? (b.name === own) - (a.name === own) : 0) || wearers(b) - wearers(a));
  return list.map((b) => ({ name: b.name, effort: b.effort, share: b.share, use: b.use, own: !!own && b.name === own }));
}
// The build of the data for a skill and an ascendancy or a class: its name holds both. "Master of Arms" and "Master at Arms" are one.
const plainWords = (t) => ' ' + String(t || '').toLowerCase().replace(/\b(?:of|at|the)\b/g, ' ').replace(/[^a-z']+/g, ' ').trim() + ' ';
const hasWords = (t, w) => plainWords(w).trim() && plainWords(t).includes(plainWords(w));
function named(skill, names, only) {
  const list = skill ? (load().builds || []).filter((b) => (!only || only(b)) && hasWords(b.name, skill)) : [];
  for (const n of names) { const b = list.find((x) => hasWords(x.name, n)); if (b) return b.name; }
  return '';
}
const ownName = (skill, ...names) => named(skill, names);
// The build of the data that has the profile of this build. A profile of another ascendancy is another build. Without an ascendancy the
// names decide.
function byProfile(build, phase) {
  load();
  if (!BY_ID.size) return '';
  let r = null;
  try { r = profileOf(build, phase, {}); } catch (_) { return ''; } // no profile: the names decide
  return (r && r.base && r.match === 'ascendancy-skill' && BY_ID.get(r.base.id)) || '';
}
// The same for a build of the app: its profile first, then the names: its main skill, then the skills of its last stage, the one with the
// most supports first. A side skill counts for the builds with a share only.
const OWN = new WeakMap(); // build: { key, name }
function ownOf(build) {
  if (!build || typeof build !== 'object') return '';
  const last = [...(build.phases || [])].reverse().find((p) => p.gems && p.gems.length), gems = ((last && last.gems) || []).slice().sort((a, b) => (b[1] || []).length - (a[1] || []).length).map((g) => g[0]);
  const main = mainSkill(build, last), key = [main, build.ascendancy, build.className].concat(gems).join('|'), old = OWN.get(build);
  if (old && old.key === key) return old.name;
  let name = byProfile(build, last) || ownName(main, build.ascendancy) || ownName(main, build.className);
  for (const s of name ? [] : gems) { const read = (b) => b.read !== false; name = named(s, [build.ascendancy], read) || named(s, [build.className], read); if (name) break; }
  OWN.set(build, { key, name });
  return name;
}
// The price that tells the most about this kind of item: { what, ex, div, listings, at, cover } or null. An equal item stands first,
// the newest reading of it. Weaker items are low ends, so the highest of them counts. cover 'near' is another item: no price.
const COVER = { same: 0, like: 1, less: 2, 'any roll': 3 };
// base: a unique item can have two bases with two prices.
function priceOf(row, base) {
  const list = (row.price || []).filter((p) => p.ex > 0 && p.cover in COVER);
  const own = base && list.find((p) => p.what === base);
  return own || list.sort((a, b) => COVER[a.cover] - COVER[b.cover] || (a.cover === 'less' ? b.ex - a.ex : a.at < b.at ? 1 : -1))[0] || null;
}

// A price that was read and is low. "less" and "near" are readings of other items, they say nothing about this one.
const cheap = (row, base) => { const p = priceOf(row, base); return !!p && p.ex < CHEAP && p.cover !== 'less'; };

// ---------- the wanted rolls of a unique item ----------
// row.rolls: see rules.rolls in the data. The result: { met: true, builds: Set or null, text } or { met: false, part, of }: the most lines of one roll the item has.
const ROLLED = new Set(['rune', 'augment']);
// raw: the kind of a catalyst. The number counts without the quality of that catalyst.
function lineMeets(l, a, item) {
  if (l.tpl !== a.line && l.tplRanged !== a.line && l.tpl !== a.line.replace(/\d+(?:\.\d+)?/g, '#')) return false;
  const lift = a.raw && item && String(item.catalyst || '').toLowerCase() === a.raw.toLowerCase() ? 1 + (item.quality || 0) / 100 : 1, v = lift > 1 ? Math.round(l.values[a.at || 0] / lift) : l.values[a.at || 0];
  return (a.min == null || v >= a.min) && (a.max == null || v <= a.max);
}
function meets(a, lines, taken, item, raw) {
  if (a.sockets) return item.sockets >= a.sockets ? { text: a.sockets + (a.sockets > 1 ? ' sockets' : ' socket') } : null;
  if (a.crit) return (item.props.crit || 0) >= a.crit ? { text: 'Critical Hit Chance ' + item.props.crit + '%' } : null;
  if (a.skill) { const m = new RegExp('Grants Skill: (?:Level (\\d+) )?' + a.skill, 'i').exec(raw); return m && (!a.min || +m[1] >= a.min) ? { text: 'Level ' + m[1] + ' ' + a.skill } : null; }
  const l = lines.find((x) => !taken.has(x) && lineMeets(x, a, item));
  return l ? { text: l.text, line: l } : null;
}
function setMet(set, lines, item, raw, i, taken) {
  if (i === set.all.length) return [];
  for (const a of set.all[i]) {
    const x = meets(a, lines, taken, item, raw);
    if (!x) continue;
    const next = new Set(taken); if (x.line) next.add(x.line);
    const rest = setMet(set, lines, item, raw, i + 1, next);
    if (rest) return [x.text].concat(rest);
  }
  return null;
}
function rollOf(row, item, raw) {
  const lines = item.mods.filter((m) => !ROLLED.has(m.kind)).flatMap((m) => m.lines), got = row.rolls.map((s) => ({ s, t: setMet(s, lines, item, raw, 0, new Set()) })).filter((x) => x.t);
  if (!got.length) {
    const most = (s, i, taken) => (i === s.all.length ? [] : s.all[i].reduce((best, a) => {
      const x = meets(a, lines, taken, item, raw), next = new Set(taken);
      if (!x) return best;
      if (x.line) next.add(x.line);
      const r = [x.text].concat(most(s, i + 1, next));
      return r.length > best.length ? r : best;
    }, most(s, i + 1, taken)));
    const near = row.rolls.map((s) => ({ part: most(s, 0, new Set()), of: s.all.length })).sort((a, b) => b.part.length / b.of - a.part.length / a.of)[0];
    return { met: false, part: near ? near.part : [], of: near ? near.of : 0 };
  }
  return { met: true, builds: got.some((x) => !x.s.builds) ? null : new Set(got.flatMap((x) => x.s.builds)), text: [...new Set(got.flatMap((x) => x.t))].join(' and ') };
}

// ---------- the item against one row ----------
const TYPES = { Armour: 'ar', 'Evasion Rating': 'ev', 'Energy Shield': 'es' };
const defenceOf = (item) => Object.keys(TYPES).filter((k) => item.props[k] > 0).map((k) => TYPES[k]);
function unique(row, item, o, raw) {
  if (item.rarity !== 'Unique' || item.name.toLowerCase() !== row.name.toLowerCase()) return null;
  const roll = Array.isArray(row.rolls) ? rollOf(row, item, raw) : null, look = row.lines.map((l) => l.text), price = priceOf(row, item.base);
  // A copy without the wanted roll, and one whose roll the text does not tell, count by the price of any copy.
  if ((!roll || !roll.met) && (cheap(row, item.base) || ((roll || row.rolls === 'unknown') && !price))) return null;
  return { id: row.id, name: row.name, state: 'wanted', share: null, builds: buildsOf(row, o.own, roll && roll.met ? roll.builds : null), have: [], missing: [], low: [], open: null, look, roll: roll && (roll.met ? { text: roll.text, met: true } : { text: rollText(look), met: false, part: roll.part, of: roll.of }), price, expensive: row.expensive, targets: row.targets || [] };
}
const isFlask = (cls) => /Flasks$|^Charms$/.test(cls);
function match(row, item, mods, o, raw) {
  const has = defenceOf(item);
  if (row.rarity === 'unique') return unique(row, item, o, raw);
  if (!/^(?:Rare|Magic)$/.test(item.rarity) || (row.rarity === 'magic' && item.rarity !== 'Magic')) return null;
  if (row.class === 'Jewels' && row.bases.length && !row.bases.includes(item.base)) return null;
  if (isFlask(row.class) && row.bases.length && !row.bases.some((b) => item.name.includes(b) || item.base === b)) return null; // a Magic item has its base in the name
  if (row.defence && !row.defence.some((d) => d.split('+').every((t) => has.includes(t)))) return null; // every type of one of the combinations
  if (row.expensive === 'no' && cheap(row)) return null;
  const used = new Set(), have = [], missing = [], armour = !!row.defence;
  let got = 0, all = 0, main = 0, one = 0, start = false; // start: a Magic item with the skill level of the row, the start of a craft
  const lack = { p: 0, s: 0 }; // the weight a side still misses, for the filler lines
  const conds = (row.must || []).map((t) => condition(t, item)).filter(Boolean), kinds = [];
  // The lines behind a DPS figure or a defence figure count together: part is how much of them the figure stands for.
  const figures = conds.map((c) => ({ c, part: Math.min(1, c.have / (c.need * FULL)), weight: 0, got: 0 }));
  const figureOf = (l) => figures.find((f) => altsOf(l).every((a) => f.c.feeds.test(a.parts[0]) && !(a.parts[1] && /life$/.test(a.parts[1]))));
  // Lines with two parts take their modifier first. Then the needed lines, then the rest by weight.
  const order = row.lines.filter((l) => l.stat).sort((a, b) => altsOf(b)[0].parts.length - altsOf(a)[0].parts.length || (b.must ? 1 : 0) - (a.must ? 1 : 0) || (b.one ? 1 : 0) - (a.one ? 1 : 0) || b.weight - a.weight);
  for (const l of order) {
    const x = onItem(l, mods, used, armour), side = l.side === 'prefix' ? 'p' : 's', fig = figureOf(l), ok = x && enough(x);
    all += l.weight;
    const gain = x ? l.weight * x.ratio * (ok ? 1 : 0.5) : 0;
    if (x) used.add(x.mod);
    if (fig) { fig.weight += l.weight; fig.got += gain; } else got += gain;
    if (ok) { have.push({ text: x.text, value: x.value }); kinds.push(l.text); if (l.weight >= STRONG || l.must) main++; if (l.must && LEVEL.test(x.text)) start = item.rarity === 'Magic'; if (l.one) one++; continue; }
    if (fig && (fig.c.have >= fig.c.need || /DPS/.test(fig.c.what))) { if (fig.c.have >= fig.c.need && (l.weight >= STRONG || l.must)) main++; continue; } // the figure tells it
    missing.push({ text: needText(l), first: needText(l, 1), side, must: !!l.must, one: !!l.one, weight: l.weight, low: !!x, item: x ? x.text : '', least: x ? x.least : '', kind: l.text });
    lack[side] += x ? 0 : l.weight;
  }
  for (const f of figures) got += Math.max(f.got, f.weight * f.part);
  for (const m of missing) m.again = !m.low && kinds.includes(m.kind);
  // A filler line of the same side fills a missing one that is not needed.
  for (const l of row.others || []) {
    const x = l.stat && onItem(l, mods, used, armour), side = l.side === 'prefix' ? 'p' : 's';
    if (!x || !enough(x) || !(lack[side] > 0)) continue;
    used.add(x.mod);
    const w = Math.min(l.weight, lack[side]);
    lack[side] -= w; got += w * x.ratio;
    have.push({ text: x.text, value: x.value });
  }
  if (!all || !have.length) return null;
  // Open slots. A Magic item can become a Rare one, flasks and charms stay Magic.
  const cap = SLOTS[row.class] || 3, more = (s) => mods.reduce((n, m) => n + m.lines.filter((l) => EXTRA.some(([re, side]) => side === s && re.test(l.tpl))).length, 0);
  const count = (s) => mods.filter((m) => m.side === s).length, open = mods.every((m) => m.side) ? { p: Math.max(0, cap + more('p') - count('p')), s: Math.max(0, cap + more('s') - count('s')) } : null;
  const free = (side) => !!open && !item.corrupted && [...side].some((s) => open[s] > 0);
  // One of several lines: when none is there they are one entry.
  const ones = missing.filter((m) => m.one).sort((a, b) => b.weight - a.weight);
  if (ones.length && !one) {
    const pick = ones.filter((m) => !m.low).slice(0, 2), show = pick.length ? pick : ones.slice(0, 1);
    missing.push({ text: show.map((m) => m.first).join(', or '), first: show[0].first, side: [...new Set(show.map((m) => m.side))].sort().join(''), must: true, weight: 10, low: !pick.length, item: pick.length ? '' : show[0].item, least: pick.length ? '' : show[0].least, again: false });
    for (const m of show) missing.splice(missing.indexOf(m), 1);
  }
  const need = missing.filter((m) => m.must);
  for (const c of conds) if (c.have < c.need) missing.push({ text: c.text, first: c.text, side: '', must: true, weight: 10, low: c.have > 0, item: c.have > 0 ? c.what + ' ' + num(Math.round(c.have)) : '', least: num(c.need) + ' or more', again: false, part: c.have / c.need });
  // Near: one needed line is missing altogether, its side has an open slot, and two main lines are there. A start needs no second one.
  const near = need.length === 1 && !need[0].low && free(need[0].side) && (main >= 2 || start);
  if (need.length && !near) return null;
  if (missing.some((m) => m.part < 0.8) && !near) return null; // far under the figure the build needs
  // An open slot is no lost line: when everything needed is there, the lines that still find a place do not count against the item. A near item
  // is measured without the one line it lacks.
  let room = 0;
  if (near) room = need[0].weight;
  else if (!need.length && open && !item.corrupted && (main >= 2 || start)) {
    const left = { p: open.p, s: open.s };
    for (const m of missing.filter((x) => (x.side === 'p' || x.side === 's') && !x.low).sort((a, b) => b.weight - a.weight)) if (left[m.side] > 0) { left[m.side]--; room += m.weight; }
  }
  const share = got / all;
  if (!(near && start) && got / (all - room) < (main >= 3 ? LEAST.main : LEAST[row.rarity])) return null;
  missing.sort((a, b) => (b.must ? 1 : 0) - (a.must ? 1 : 0) || b.weight - a.weight);
  const clean = missing.map(({ kind, one: _one, part, ...m }) => m);
  return { id: row.id, name: row.name, state: near ? 'near' : 'wanted', share: Math.round(Math.min(1, share) * 100) / 100, builds: buildsOf(row, o.own), have, missing: clean, low: clean.filter((m) => m.low), open, price: priceOf(row), expensive: row.expensive, targets: row.targets || [] };
}
function wanted(text, opt) {
  const o = opt || {}, item = o.item || pc.parse(text);
  if (!item || item.unidentified) return [];
  load();
  const list = INDEX.get(item.itemClass) || [], mods = modsOf(item);
  const out = list.map((r) => { const m = match(r, item, mods, o, String(text || '')); return m && { m, r }; }).filter(Boolean);
  const rank = ({ m, r }) => (m.state === 'wanted' ? WHOLE : 1) * (r.demand || NO_DEMAND) * (m.share == null ? 1 : m.share * m.share);
  const mine = UNREAD.has(o.own) ? ({ m }) => (m.builds.some((b) => b.own) ? 1 : 0) : () => 0;
  return out.sort((a, b) => mine(b) - mine(a) || rank(b) - rank(a)).map((x) => x.m);
}

const NAMES = 2; // builds named on a card
const CARD = 80; // a missing line longer than this names one modifier on a card
const names = (builds, n) => builds.slice(0, n).map((b) => b.name + (b.own ? ' (your build)' : '')).join(', ') + (builds.length > n ? ' and ' + (builds.length - n) + ' more' : '');
// The first wanted roll of a unique item, short enough for a card. A note that no roll counts is left out. A long list ends at one
// of its entries with "and more".
const LONG = 110;
function rollText(look) {
  const t = (look.find((x) => !/^No |\(fixed\)|No roll that counts/.test(x)) || '').replace(/\.$/, '');
  if (t.length <= LONG) return t;
  const head = t.slice(0, LONG), at = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf('. '));
  return at > 20 ? head.slice(0, at) + (head[at] === '.' ? '' : ' and more') : head.slice(0, head.lastIndexOf(' ')) + ' and more';
}
const SIDES = { p: 'prefix', s: 'suffix', ps: 'prefix or suffix' };
// The state of the side a missing line needs.
function sideText(m, side) {
  if (!m.open || !side) return '';
  const has = [...side].filter((s) => m.open[s] > 0);
  return has.length ? ' A ' + SIDES[has.join('')] + ' is open.' : ' No open ' + SIDES[side] + '.';
}
const short = (m) => (m.text.length > CARD ? m.first : m.text);
function gapText(m, lack) {
  if (!lack) return '';
  if (lack.low) return ' Low: ' + lack.item + ', wanted ' + (lack.least || short(lack)) + '.';
  return ' Missing: ' + (lack.again ? 'a second line, ' : '') + short(lack) + '.' + sideText(m, lack.side);
}
function brief(text, o) {
  const m = wanted(text, o)[0];
  if (!m) return '';
  const who = 'Wanted by: ' + names(m.builds, NAMES), lack = m.missing[0];
  if (m.share == null) {
    if (m.roll) return who + '. ' + (m.roll.met ? 'Wanted roll: ' + m.roll.text + '.' : m.roll.part.length ? m.roll.part.length + ' of ' + m.roll.of + ' wanted lines: ' + m.roll.part.join(' and ') + '.' : 'Low roll' + (m.roll.text ? ', wanted: ' + m.roll.text : '') + '.');
    const roll = rollText(m.look);
    return who + '.' + (roll ? ' Best roll: ' + roll + '.' : '');
  }
  if (m.state === 'near') return who + ' with one more line: ' + short(lack) + '.' + sideText(m, lack.side);
  return who + '. Match ' + Math.round(m.share * 100) + '%.' + gapText(m, lack);
}

// ---------- a price from the searches of the Craft page ----------
// The trade site writes "30% reduced" as a maximum of -30. A search of a craft target of the row gives its price when it asks for every needed line of the row at NEARLY the least value or more. Its
// items can have fewer or lower lines than the row, so the price is that of a weaker item. A row that needs a figure of the item (Physical
// DPS, Armour) takes none: no line of the search shows it. The result: { prices, open }. open: the target of a fitting search that was not read.
const NEARLY = 0.85; // a search for 8% finds the same items as one for 9%, where the only tier starts at 9%
function asks(line, stats) {
  const alts = (line.ids || [[line.stat || []]]).map((a) => (a.length === 1 ? a[0] : [])); // an alternative with two lines counts for none
  const fits = (f) => alts.some((ids, i) => { const least = line.any && Array.isArray(line.least) ? line.least[i] : line.least, v = f.value || {}, min = v.min == null && v.max < 0 ? -v.max : v.min; return ids.includes(f.id) && (typeof least !== 'number' || min >= least * NEARLY); });
  return stats.some((g) => (g.type === 'and' ? g.filters.some(fits) : g.type === 'count' && g.value && g.value.min >= 1 && g.filters.length > 0 && g.filters.every(fits)));
}
function readPrices(row, read) {
  const must = row.lines.filter((l) => l.stat && l.must), one = row.lines.filter((l) => l.stat && l.one);
  if (!must.length || (row.must || []).length !== must.length + (one.length ? 1 : 0)) return { prices: [], open: '' };
  const fit = (row.targets || []).flatMap((id) => (read.of(id) || []).filter((r) => must.every((l) => asks(l, r.stats)) && (!one.length || one.some((l) => asks(l, r.stats)))).map((r) => Object.assign({ id }, r)));
  return {
    prices: fit.filter((r) => r.ex > 0).map((r) => ({ what: 'Ask of the craft group ' + r.id + ':' + r.key + ' (' + r.label + ')', ex: r.ex, listings: r.total, at: new Date(r.at).toISOString().slice(0, 16), cover: 'less' })),
    open: (fit.find((r) => !(r.ex > 0)) || {}).name || ''
  };
}

// ---------- the list of the Prices page ----------
// Equal lines are one line: "+41 to 45% to an Elemental Resistance, twice".
const TIMES = ['', '', ', twice', ', three times'];
const twice = (lines) => [...new Set(lines)].map((t) => t + (TIMES[lines.filter((x) => x === t).length] || ''));
const LISTED = 60;
const listCache = new Map();
function valuable(o) {
  const n = (o && o.max) || LISTED, rate = o && o.divine > 0 ? o.divine : 0, read = (o && o.read) || null, key = n + ':' + rate + ':' + (read ? read.ver : '');
  if (listCache.has(key)) return listCache.get(key);
  const list = rows().filter((r) => !(r.expensive === 'no' && cheap(r))).sort((a, b) => a.rank - b.rank).slice(0, n).map((r) => {
    const own = priceOf(r), other = !own && read && r.rarity !== 'unique' ? readPrices(r, read) : null, p = own || (other ? priceOf({ price: other.prices }) : null), builds = buildsOf(r);
    return {
      id: r.id, kind: r.name, cls: r.class, made: r.made, lines: twice(r.lines.map((l) => (l.stat ? bestText(l) : l.text))), builds: builds.slice(0, 3).map((b) => b.name), more: Math.max(0, builds.length - 3),
      price: p ? amount(p.ex, rate || (p.div > 0 ? p.ex / p.div : 0)) : '', note: p ? NOTE[p.cover] || '' : '', at: (p && p.at) || '', search: !p && other ? other.open : ''
    };
  });
  listCache.clear();
  listCache.set(key, list);
  return list;
}
const NOTE = { less: 'weaker item', like: 'similar item', 'any roll': 'cheapest copy' };
const amount = (ex, divine) => (divine > 0 && ex >= divine ? num(Math.round(ex / divine * 10) / 10) + ' Divine' : num(Math.round(ex)) + ' Ex');

module.exports = { wanted, brief, ownName, ownOf, rollText, valuable, byId, rows, lineText, needText, bestText, FILE };
