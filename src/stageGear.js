'use strict';
// The gear of one stage of a guide: the places it uses, its item for each place, and that item as a piece with the rolls of a level.
// A stage from src/importer.js has `items` [{ slot, name, base, cls, unique, lines, set }], `mainSet` and `jewels` [{ name, base, unique, lines, node }].
// Pure functions: no game and no network access.
const fs = require('fs'), path = require('path');
const eng = require('./engine');
const craftData = require('./craftData');
const itemText = require('./itemText');

const GOOD_TIER = 2; // the lowest roll worth a buy is the one of the third best tier a level can have
const PIECE_CLASS = { helmet: 'Helmets', body: 'Body Armours', gloves: 'Gloves', boots: 'Boots', belt: 'Belts', amulet: 'Amulets', ring: 'Rings', jewel: 'Jewels', quiver: 'Quivers' };
const midOf = (r) => (r.length > 1 ? (r[0][0] + r[1][0]) / 2 : r[0][0]), midTop = (r) => (r.length > 1 ? (r[0][1] + r[1][1]) / 2 : r[0][1]);
const partial = (v) => (v >= 10 ? Math.max(5, Math.floor(v * 0.7 / 5) * 5) : Math.max(1, Math.floor(v * 0.7))); // the part of a guide line a search asks for when its tiers are not known
const isArmClass = (cls) => itemText.WEAPON_CLASS.test(cls || '');
const RULES = require('../data/gear-goals.json').rules || {};
const dataOf = (file, key) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', file), 'utf8'))[key] || {}; } catch (_) { return {}; } }; // {} without the file

// ---------- bases ----------
// The class of a base type of the craft data: "Lightning Wand" is a wand, "Helmet (INT)" a helmet.
function classOfType(type) {
  const plain = type.replace(/ \(.*\)$/, ''), armour = Object.keys(craftData.ARMOUR).find((c) => craftData.ARMOUR[c] === plain);
  return armour || Object.keys(craftData.ONE).find((c) => craftData.ONE[c] === type) || Object.keys(craftData.ONE).find((c) => type.endsWith(' ' + craftData.ONE[c])) || (/^Time-Lost |^(?:Ruby|Emerald|Sapphire|Diamond)$/.test(type) ? PIECE_CLASS.jewel : '');
}
const poolOf = new Map(); // base type -> { line text: modifier }
function modsOf(type) {
  if (!poolOf.has(type)) poolOf.set(type, new Map(craftData.pool(type).map((m) => [craftData.norm(m.name), m])));
  return poolOf.get(type);
}
// The name in the base data: a guide can write "Expert Feathered Tiara" for a Feathered Tiara and "Time Lost Sapphire" for a Time-Lost Sapphire. '' when it is not there.
const QUALITY_WORD = /^(?:Expert|Advanced|Runeforged|Runemastered|Exceptional|Superior) /;
function baseNamed(name) {
  const items = craftData.data().items, plain = eng.uniqueName(name), short = plain.replace(QUALITY_WORD, '');
  return [plain, short, short.replace(/^Time Lost /, 'Time-Lost ')].find((n) => items[n]) || '';
}
// The item class of a guide item: the one of the page. "Shields" is no class of its own: the base decides then.
function classOf(item) {
  const base = item.unique || (item.cls && item.cls !== 'Shields') ? '' : baseNamed(item.base || item.name);
  return (base && classOfType(craftData.data().items[base][0])) || item.cls || PIECE_CLASS[String(item.slot || '').replace(/\d+$/, '')] || '';
}
// The base of a rare item for a level: the base of the guide, or the best one of its type the level can wear. Rings, amulets and belts have one type for all
// bases: with a guide base over the level there is no base of the same kind, name is '' then. guide: the base the guide names. needs: its level, 0 when it is not known.
const ONE_TYPE = /^(?:Ring|Amulet|Belt|Quiver)$/;
function baseAt(item, cls, level, key) {
  const items = craftData.data().items, guide = eng.uniqueName(item.base || item.name), named = baseNamed(guide), own = named && (!cls || classOfType(items[named][0]) === cls) ? named : '', exact = own && own === guide.replace(/^Time Lost /, 'Time-Lost '), type = own ? items[own][0] : craftData.classBase(cls, key || '') || '';
  const can = !type || ONE_TYPE.test(type) ? [] : craftData.baseItems(type).filter((b) => b.drop <= level), plain = QUALITY_WORD.test(own) ? null : can.find((b) => !QUALITY_WORD.test(b.name));
  const name = exact && items[own][1] <= level ? own : (plain || can[0] || {}).name || '';
  return { name, type, guide, needs: exact ? items[own][1] : 0, props: (items[name] || [])[2] || {}, implicits: (items[name] || [])[3] || [] };
}

// The level of a unique, by its base in data/unique-bases.json or in the rows of data/build-demand.json. 0 when none names it. The lowest base counts: a unique
// can stand there with a runeforged base too.
let LEVELS = null, UNIQUES = null, GRANTS = null;
const uniqueBases = () => (UNIQUES = UNIQUES || dataOf('unique-bases.json', 'bases'));
function uniqueLevel(name) {
  if (!LEVELS) {
    const items = craftData.data().items, rows = require('./buildDemand').rows().filter((r) => r.rarity === 'unique').map((r) => [r.name, r.bases || []]);
    LEVELS = new Map(rows.concat(Object.entries(uniqueBases())).map(([n, bases]) => [n.toLowerCase(), Math.min(...bases.map((b) => (items[b] || [])[1]).filter((l) => l > 0))]));
  }
  const n = LEVELS.get(eng.uniqueName(name).toLowerCase());
  return Number.isFinite(n) ? n : 0;
}

// ---------- what makes an item the one of the guide ----------
// The skill of a stage that the base of its item grants, '' for none. Only a skill that comes from items alone counts (data/skills.json: from): a skill with a gem
// of its own can be that gem. Bases: data/base-skills.json.
const grantsOf = (base) => (GRANTS = GRANTS || dataOf('base-skills.json', 'bases'))[base] || [], bareSkill = (n) => String(n).replace(/ Minion$/, '').toLowerCase();
function grantOf(item, phase) {
  const own = item.unique ? [] : grantsOf(baseNamed(item.base || item.name)), gems = own.length ? ((phase && phase.gems) || []).map((g) => bareSkill(g[0])) : [];
  return own.find((s) => gems.includes(bareSkill(s)) && (require('./gemData').skillOf(s) || {}).from === 'item') || '';
}
// A skill of the stage the base of its item can grant next to others, '' for none.
function canGrant(item, phase) {
  const own = !item || item.unique ? [] : grantsOf(baseNamed(item.base || item.name)), gems = own.length > 1 ? ((phase && phase.gems) || []).map((g) => bareSkill(g[0])) : [];
  return own.find((s) => gems.includes(bareSkill(s))) || '';
}
// The base that grants a skill at a level: the one of the guide, else the best one of its type.
function grantBase(skill, type, guide, level) {
  const items = craftData.data().items;
  return items[guide] && items[guide][1] <= level ? guide : (craftData.baseItems(type).find((b) => b.drop <= level && grantsOf(b.name).length === 1 && grantsOf(b.name)[0] === skill) || {}).name || '';
}
// The lines of a unique that differ from one copy to the next and make it the one of the guide: the passive it gives.
const PASSIVE = /^(?:Allocates |Passives in Radius of .+ can be Allocated)/, passiveOf = (l) => l.replace(/^Allocates /, '').replace(/^Passives in Radius of (.+?) can be Allocated.*$/, '$1');
const namedAs = (a, b) => String(a || '').toLowerCase().endsWith(String(b || '?').toLowerCase());
// What the item of a place has to have: [{ text, short, line | skill | base }]. A trigger or a skill among its lines, the skill its base grants, the passive a unique
// gives, and the base of a unique that has several. short: the words behind the name of a unique.
function keysOf(at, lines) {
  if (at.item.unique) {
    const bases = uniqueBases()[eng.uniqueName(at.item.name)] || [], base = bases.length > 1 && bases.find((b) => namedAs(at.item.base, b));
    return (base ? [{ text: 'base ' + base, short: base, base }] : []).concat((at.item.lines || []).map(plainLine).filter((l) => PASSIVE.test(l)).map((l) => ({ text: l, short: passiveOf(l), line: l })));
  }
  return (at.grants ? [{ text: baseNamed(at.item.base || at.item.name) + ' (grants ' + at.grants + ')', skill: at.grants }] : []).concat(lines.filter((l) => l.key).map((l) => ({ text: l.guide.replace(/^\d+(?:\.\d+)?% (?=chance )/, ''), line: l.guide })));
}
// The filter of the trade site for a passive of a unique: "<number>|<passive>". null when the data has no number for it.
let OPTIONS = null;
function optionId(line) {
  const PC = require('./priceCheck'), t = PC.norm(line), hit = PC.statNumber(t, t, { group: '' }, 'explicit');
  if (!OPTIONS) OPTIONS = new Map(Object.entries(dataOf('trade-stats-extra.json', 'options')).map(([k, v]) => [k.replace(/\s+/g, ' '), [].concat(v)[0]]));
  const n = (hit && hit.option && hit.number) || OPTIONS.get(line.toLowerCase().replace(/\s+/g, ' '));
  return n ? 'explicit.stat_' + n : null;
}
// true: the item has it. A line counts with any roll.
function hasKey(item, key) {
  if (key.base) return namedAs(item.base, key.base);
  if (key.skill) return ((item.grantsSkill || []).length ? item.grantsSkill : grantsOf(baseNamed(item.base || item.name))).some((n) => bareSkill(n) === bareSkill(key.skill)); // a text without the line: the base says it
  const want = loose(plainLine(key.line));
  return (item.mods || []).some((m) => loose(plainLine(itemText.stripRanges(m.text))) === want) || (item.grantsSkill || []).some((n) => loose('Grants Skill: ' + n) === want);
}

// Which of two lists of guide items is nearer to a copied item: 0, 1, or -1 when they do not tell. Uniques are left out. The base counts when one list has it. Of
// the lines only those that one list has: two more of them on the item, or all of one list and none of the other. A base and lines that point to different lists tell nothing.
function closerTo(item, first, second) {
  const lists = [first, second].map((l) => l.filter((x) => !x.unique)), base = lists.map((l) => l.some((x) => namedAs(item.base, x.base || x.name))), has = new Set((item.mods || []).map((m) => loose(plainLine(itemText.stripRanges(m.text)))));
  const lines = lists.map((l) => new Set(l.flatMap((x) => x.lines || []).map((t) => loose(plainLine(t))))), own = lines.map((s, i) => [...s].filter((t) => !lines[1 - i].has(t))), hit = own.map((l) => l.filter((t) => has.has(t)).length);
  const by = [0, 1].find((i) => hit[i] - hit[1 - i] > 1 || (hit[i] > 0 && hit[i] === own[i].length && !hit[1 - i])), at = base[0] === base[1] ? -1 : base[0] ? 0 : 1;
  return at < 0 ? (by == null ? -1 : by) : hit[1 - at] > hit[at] ? -1 : at;
}

// ---------- places ----------
const HAND = new Set(['weapon', 'offhand']), setOf = (x) => x.set || 1;
const itemsOf = (phase) => (phase && Array.isArray(phase.items) && phase.items.length ? phase.items : null);
// The items of a stage without `items`: a finished build and a page read by an older version have the lines of each slot (gear), "U:" before a unique.
const fromGear = new WeakMap(); // stage -> items
function gearItems(build, phase) {
  const gear = (phase && phase.gear) || {}, C = (phase && phase.classes) || {}, H = eng.handsOf(build), put = [];
  if (phase && fromGear.has(phase)) return fromGear.get(phase);
  for (const slot of Object.keys(gear)) {
    const lines = gear[slot] || [], unique = lines.find((l) => /^U:/.test(l)), other = slot === 'weapon3', cls = PIECE_CLASS[slot] || C[slot] || (slot === 'weapon' ? H.main : slot === 'offhand' ? H.off.concat(H.second) : H.otherMain.concat(H.otherOff))[0] || '';
    if (!lines.length || slot === 'jewel') continue;
    put.push(Object.assign({ slot: other ? 'weapon' : slot === 'quiver' ? 'offhand' : slot, name: unique ? eng.uniqueName(unique.slice(2)) : '', base: '', cls, lines: unique ? [] : lines }, unique ? { unique: true } : null, other ? { set: 2 } : null));
  }
  if (phase) fromGear.set(phase, put);
  return put;
}
// The main weapon set of a stage: mainSet of the importer, absent for set 1. A stage with no weapon in that set: its first set with one.
function mainSet(phase, hands) {
  const sets = [...new Set(hands.map(setOf))].sort((a, b) => a - b), named = phase.mainSet || 1;
  return sets.includes(named) ? named : sets[0];
}
const sameItem = (a, b) => !!a && !!b && eng.uniqueName(a.name) === eng.uniqueName(b.name) && ['lines', 'runes'].every((k) => (a[k] || []).join('\n') === (b[k] || []).join('\n')); // with other runes it is a second item
// The hands of a stage: [{ place, slot, set, cls, item, label, save, same }], the main set first. null for a stage without items (gear: see placesOf).
//   save    the place of the character record (src/character.js) for this hand: weapon2 and weapon4 when both hands of the set hold one weapon class, weapon3b, weapon4b and offhand3b for a third set, '' for a further one
//   label   with two sets among the items the number of the page is in it: "Weapon of set 2"
function handsAt(build, phase, gear) {
  const items = itemsOf(phase) || (gear ? gearItems(build, phase) : null), hands = (items || []).filter((x) => HAND.has(x.slot)), out = [];
  if (!items) return null;
  const main = hands.length ? mainSet(phase, hands) : 1, sets = [main].concat([...new Set(hands.map(setOf))].filter((s) => s !== main).sort((a, b) => a - b)), told = !!itemsOf(phase) && sets.length > 1, at = (slot, set) => hands.find((x) => x.slot === slot && setOf(x) === set);
  const w = at('weapon', main), o = at('offhand', main), off = (x) => (classOf(x) === PIECE_CLASS.quiver ? 'quiver' : 'offhand'), twin = (x, y) => !!x && !!y && isArmClass(classOf(y)) && classOf(x) === classOf(y);
  const add = (place, slot, set, item, save, same) => out.push({ place, slot, set, item, cls: classOf(item), label: eng.placeLabel(save || (slot === 'weapon3' && item.slot === 'offhand' ? 'offhand3' : slot), told ? set : 0), save, same: same || '' });
  if (w) add('weapon', 'weapon', main, w, 'weapon');
  if (o) add(off(o), off(o), main, o, twin(w, o) ? 'weapon2' : off(o));
  sets.slice(1).forEach((set, i) => {
    const x = at('weapon', set), y = at('offhand', set), nth = i ? String.fromCharCode(97 + i) : '', far = twin(x, y) ? 'weapon4' : 'offhand3'; // weapon3b: a third set
    if (x) add('weapon3' + nth, 'weapon3', set, x, i > 1 ? '' : 'weapon3' + nth, sameItem(x, w) ? 'weapon' : '');
    if (y) add(far + nth, 'weapon3', set, y, i > 1 ? '' : far + nth, sameItem(y, o) ? off(o) : '');
  });
  return out;
}
// The weapons of a companion that fights with gear of its own: { page, main: [class], off: [class] } or null. page: the guide names them (phase.squire). Else they come from the build data.
function companionOf(build, phase) {
  const held = (((phase && phase.squire) || {}).items || []).filter((x) => HAND.has(x.slot)), of = (slot) => [...new Set(held.filter((x) => x.slot === slot).map(classOf).filter(Boolean))], W = ((build && build.profile) || {}).weapons || {};
  if (of('weapon').length) return { page: true, main: of('weapon'), off: of('offhand') };
  return W.use === 'extra' && W.extra && (W.extra.main || []).length ? { page: false, main: W.extra.main, off: W.extra.off || [] } : null;
}
// Where the weapons of a companion are saved: 'weaponExtra', a place of its own, or 'weapon3' for a build without a second weapon set of the character. '' without a companion.
// A second set in another stage of the guide counts too.
function companionPlace(build, phase) {
  const c = companionOf(build, phase), list = c && !c.page ? handsAt(build, phase) : null;
  return !c ? '' : c.page || (list && (otherSetOf(build) || list.some((h) => h.slot === 'weapon3'))) ? 'weaponExtra' : 'weapon3';
}
// The places of its weapons: [{ place, classes }], the main hand first.
function companionHands(build, phase) {
  const c = companionOf(build, phase), at = companionPlace(build, phase);
  return !c ? [] : [{ place: at, classes: c.main }].concat(c.off.length ? { place: at === 'weaponExtra' ? 'offhandExtra' : c.off.some((x) => c.main.includes(x)) ? 'weapon4' : 'offhand3', classes: c.off } : []);
}
// The places of the record an item of this class can be worn in at this stage: the main set first, the companion last. []: the stage has no item of the class.
const shield = (c) => /Shields$|^Targes$/.test(c);
function placesForClass(build, phase, cls) {
  const list = (handsAt(build, phase) || []).filter((h) => h.save), fit = list.filter((h) => eng.sameHand(h.cls, cls)), team = companionHands(build, phase).filter((h) => h.classes.some((c) => eng.sameHand(c, cls)));
  return [...new Set((fit.length ? fit : list.filter((h) => /^offhand3b?$/.test(h.save) && shield(h.cls) && shield(cls))).map((h) => h.save).concat(team.map((h) => h.place)))];
}
// True when the places of the other weapon set hold the weapons of a companion: the build has no second set.
const companionInOther = (build, phase) => !!companionOf(build, phase) && !otherSetOf(build);
// The label of a place at a stage.
function labelAt(build, phase, place) {
  const h = (handsAt(build, phase) || []).find((x) => x.save === place), team = !h && /^(?:weapon[34]|offhand3)$/.test(place) && companionInOther(build, phase);
  return h ? h.label : eng.placeLabel(team ? (place === 'weapon3' ? 'weaponExtra' : 'offhandExtra') : place);
}
// True for a build whose data or guide name a second weapon set of the character.
const otherSetOf = (build) => { const W = ((build && build.profile) || {}).weapons || {}, R = (build && build.weaponClasses) || {}; return Object.values(R).includes('weapon3') || ['set2', 'set3'].some((k) => W[k] && (W[k].main || []).length > 0); };
const kept = new WeakMap(); // stage -> { items, jewels, main, list }
// [{ place, slot, idx, label, item, cls, n, same }] in the order of the page.
//   place   weapon, offhand, quiver, weapon3, weapon4, offhand3 (the other weapon set), helmet .. amulet, ring, ring2, ring3, jewel, jewel2 ..
//   slot    the slot the item counts in: weapon3 for the other weapon set, ring, jewel. idx: its place among several, from 0
//   n       how many of this jewel the stage uses. same: the place with the same item in the main set. save, set: see handsAt
// null for a stage without items. gear true: the lines of its slots count then.
function placesOf(build, phase, gear) {
  const items = itemsOf(phase) || (gear ? gearItems(build, phase) : null);
  if (!items || (!items.length && !gear)) return null;
  const old = kept.get(phase);
  if (old && old.items === items && old.jewels === phase.jewels && old.main === phase.mainSet) return old.list;
  const out = [], add = (place, slot, item, label, more) => out.push(Object.assign({ place, slot, idx: 0, label: label || eng.SLOT_LABEL[place] || place, item, cls: classOf(item), n: 1, same: '', grants: grantOf(item, phase) }, more));
  for (const h of handsAt(build, phase, gear)) add(h.place, h.slot, h.item, h.label, { same: h.same, save: h.save, set: h.set });
  for (const slot of ['helmet', 'body', 'gloves', 'boots', 'belt', 'amulet']) { const x = items.find((y) => y.slot === slot); if (x) add(slot, slot, x); }
  const rings = items.filter((x) => /^ring\d?$/.test(x.slot)).sort((a, b) => (a.slot < b.slot ? -1 : 1));
  rings.forEach((x, i) => add(i ? 'ring' + (i + 1) : 'ring', 'ring', x, rings.length > 1 ? 'Ring ' + (i + 1) : '', { idx: i }));
  const jewels = [];
  for (const j of phase.jewels || []) { const same = jewels.find((x) => sameItem(x.item, j)); if (same) same.n++; else jewels.push({ item: Object.assign({ slot: 'jewel', cls: PIECE_CLASS.jewel }, j), n: 1 }); }
  jewels.forEach((x, i) => add(i ? 'jewel' + (i + 1) : 'jewel', 'jewel', x.item, eng.SLOT_LABEL.jewel, { idx: i, n: x.n }));
  kept.set(phase, { items, jewels: phase.jewels, main: phase.mainSet, list: out });
  return out;
}
// Slots the build data may fill at this stage: the ones the guide leaves empty. A stage that names a weapon leaves no hand open. A guide that names jewels at
// any stage says itself when they come, and without them the build data gives jewels for the last stage.
function openSlots(build, phase, slots, gear) {
  const list = placesOf(build, phase, gear), hands = !!list && list.some((x) => /^(weapon|offhand|quiver|weapon3)$/.test(x.slot)), extra = ((build.profile || {}).weapons || {}).use === 'extra' && !((phase || {}).squire || {}).items;
  const phases = build.phases || [], jewels = phases.some((p) => (p.jewels || []).length), last = phase === phases[phases.length - 1];
  if (!list || !list.length) return slots;
  return slots.filter((s) => !list.some((x) => x.slot === s) && !(hands && /^(weapon|offhand|quiver)$/.test(s)) && !(s === 'weapon3' && hands && !extra) && !(s === 'jewel' && (jewels || !last)));
}

// ---------- lines ----------
const RANGE = /\((-?\d+(?:\.\d+)?)\s*[-\u2013\u2014]\s*(-?\d+(?:\.\d+)?)\)/g, NUM = /\d+(?:\.\d+)?/g;
// A guide line without its mark. A range counts with its lower number: "(2-3)% increased Cast Speed".
const plainLine = (t) => String(t).replace(/^!/, '').replace(RANGE, '$1').trim();
const loose = (t) => craftData.norm(t.replace(NUM, '#'));
const looseOf = new Map(); // base type -> { line text with every number as #: [text of the line, modifier, place of its first number, part] }
function linesOf(type) {
  if (looseOf.has(type)) return looseOf.get(type);
  const out = new Map(), pool = [...modsOf(type).values()], put = (text, row) => { if (!out.has(loose(text))) out.set(loose(text), row); };
  for (const m of pool) put(m.name, [m.name, m, 0, false]);
  // A modifier with several lines stands in a guide with each line on its own.
  for (const m of pool) { let at = 0; const bits = m.name.split(/, (?=[+#\dA-Z])/); if (bits.length > 1) for (const b of bits) { put(b, [b, m, at, true]); at += (b.match(/#/g) || []).length; } }
  looseOf.set(type, out);
  return out;
}
// The number of ordinary modifiers of a base that give a line. Two can have the same line: item rarity as a prefix and as a suffix, Physical Damage alone and with
// Accuracy.
const giving = new Map(); // base type -> { line text with every number as #: modifiers }
function giversOf(type, text) {
  if (!giving.has(type)) {
    const all = new Map(), put = (t, m) => all.set(loose(t), (all.get(loose(t)) || new Set()).add(m));
    for (const m of craftData.pool(type)) if (m.kind === 'b') [m.name].concat(m.name.split(/, (?=[+#\dA-Z])/)).forEach((t) => put(t, m));
    giving.set(type, all);
  }
  return (giving.get(type).get(loose(text)) || new Set()).size;
}
// The numbers of a line at the # of its text. "5% increased Spell Damage per 100 maximum Mana" has one: 5.
function numbersAt(text, line) {
  const marks = text.match(/#|\d+(?:\.\d+)?/g) || [], nums = line.match(NUM) || [];
  return nums.filter((_, i) => marks[i] === '#').map(Number);
}
const ids = new Map(); // item class and text -> stat numbers of the trade site
function statIds(text, cls) {
  const key = cls + '|' + text;
  if (!ids.has(key)) {
    const PC = require('./priceCheck'), t = PC.norm(text), hit = PC.statNumber(t, t, { group: (PC.CLASSES[cls] || [])[0] || '' }, 'explicit');
    ids.set(key, hit && !hit.neg && !hit.option ? [hit.number].concat(hit.alts || []).map((n) => 'explicit.stat_' + n) : []);
  }
  return ids.get(key);
}
// A line that counts without a damage figure: Life, resistances, Spirit, attributes and movement speed. GIVES: a line that gives or triggers something
// the figures do not have. Both stay in a goal.
const GIVES = /^(?:Trigger |Grants Skill: |Gain \d+ (?!Life\b|Mana\b|Energy\b)[A-Z]\w+ on )/;
const BASIC = /^(?:life|life_pct|res_\w+|max_res|spirit|str|dex|int|ms)$/;
const KEY = new RegExp((RULES.keyLines || []).join('|') || '$^'); // lines that make an item the one of the guide: rules of data/gear-goals.json
const LEVELS_OF = /^\+# to Level of /;
// Armour has "increased Energy Shield" for its own Energy Shield. A guide can write the line of a jewel or an amulet: "increased maximum Energy Shield".
const localLine = (line, cls) => (/^(?:armour|offhand)$/.test((require('./priceCheck').CLASSES[cls] || [])[0]) ? line.replace(/^(\d+(?:\.\d+)?% increased) maximum (Energy Shield)$/, '$1 $2') : line);
// One line of a guide item with its rolls for a level. low: the lowest roll worth a buy, high: the roll of the guide, or the best one the level can have.
// The same form as a line of the build data in gearPlan.js.
// before: an earlier stage has the line as a must.
function lineOf(raw, type, cls, level, before) {
  const line = localLine(plainLine(raw), cls), hit = type ? linesOf(type).get(loose(line)) : null;
  // A line the base does not know: its first number is the roll, two numbers with "to" between them are both.
  const text = hit ? hit[0] : line.replace(/\d+(?:\.\d+)? to \d+(?:\.\d+)?|\d+(?:\.\d+)?/, (m) => (/ to /.test(m) ? '# to #' : '#')), nums = numbersAt(text, line), mod = hit ? hit[1] : null;
  const v = !nums.length ? null : / to #/.test(text) && nums.length > 1 ? (nums[0] + nums[1]) / 2 : nums[0], wide = nums.length > 1 && / to #/.test(text) ? 2 : 1;
  const tiers = mod && nums.length ? mod.tiers.map((t) => ({ lvl: t.lvl, r: t.r.slice(hit[2], hit[2] + wide) })).filter((t) => t.r.length === wide) : [], can = tiers.filter((t) => t.lvl <= level), top = can[can.length - 1] || tiers[0], good = can[Math.max(0, can.length - 1 - GOOD_TIER)] || tiers[0];
  // More than one modifier can give: two of them have the same line (item rarity as a prefix and as a suffix). A part of the roll is the lowest one then. With one
  // modifier a number over its best roll is no roll of this base: the best roll counts.
  const full = can.length === tiers.length, past = full && !!top && v > midTop(top.r) * 1.1, levels = LEVELS_OF.test(text), named = levels && (/^!/.test(raw) || !!before) && (full || (!!top && v <= midTop(top.r))), over = past && (levels || giversOf(type, text) > 1), high = v == null ? null : top && !full ? Math.min(v, midTop(top.r)) : past && !over ? midTop(top.r) : v;
  // levels: a skill level is asked for with the number of the guide when the guide marks it as a must, here or in an earlier stage. A line with three rolls or less asks for one level less, since
  // two tiers under the best one is the worst one there. It can stand over the best roll: a corrupted item and the quality of an amulet give more.
  const low = v == null ? null : named && tiers.length ? high : levels && tiers.length && tiers.length < 4 ? Math.max(1, high - 1) : good ? Math.min(high, Math.max(midOf(good.r), over ? partial(v) : 0)) : Math.min(high, partial(v));
  const st = eng.lineStats(line), key = (eng.statsFromLine(line)[0] || {}).key || '', own = KEY.test(line);
  return {
    text, must: /^!/.test(raw) || own, key: own, weight: 0, side: mod ? mod.side : '', all: false, groups: mod ? mod.groups : [], known: !!mod, guide: line, capped: high != null && high < v, late: tiers.length > 0 && !can.length, // late: no roll of it exists at this level
    gives: GIVES.test(line), basic: GIVES.test(line) || (st.length > 0 && st.every((s) => BASIC.test(s.key))), cost: st.length > 0 && st.every((s) => s.value < 0) && !/^\s*-/.test(line), // cost: the drawback of a modifier, "15% reduced Attack Speed"
    parts: [{ text, key, stats: st.map((s) => s.key), ids: statIds(text, cls), low, high }]
  };
}
// The lines of an item with the ones of the same text as one: two modifiers can give "increased Physical Damage", the item has their sum.
function joined(lines) {
  const out = [];
  for (const raw of lines) {
    const line = plainLine(raw), i = out.findIndex((x) => loose(plainLine(x)) === loose(line)), sum = i < 0 ? [] : (plainLine(out[i]).match(NUM) || []).map(Number);
    if (i < 0) { out.push(raw); continue; }
    if (!sum.length || / per \d/.test(line)) continue;
    let k = 0;
    out[i] = (/^!/.test(raw) || /^!/.test(out[i]) ? '!' : '') + line.replace(NUM, (m) => String(Math.round((+m + sum[k++]) * 100) / 100));
  }
  return out;
}
// The lines a piece of this level can be asked for: no drawback, and no line that comes at a later level when others are left.
function pickOf(lines) {
  const list = lines.filter((l) => !l.cost), now = list.filter((l) => !l.late);
  return now.length ? now : list;
}
// The texts of the lines that are a must on the item of a slot in the stages before the one of this item.
function mustsBefore(build, item) {
  const phases = build.phases || [], n = phases.findIndex((p) => (p.items || []).includes(item)), kind = (x) => String(x.slot).replace(/\d$/, '');
  return new Set(phases.slice(0, Math.max(0, n)).flatMap((p) => p.items || []).filter((x) => kind(x) === kind(item)).flatMap((x) => x.lines || []).filter((l) => /^!/.test(l)).map((l) => loose(plainLine(l))));
}
const pieces = new WeakMap(); // guide item -> { level and defence: piece }
// The guide's item of a place as a piece: { slot, place, label, cls, base, uniques, lines, pick, from: 'guide', item }. A unique has its name and no lines to ask for.
function pieceFor(build, at, level) {
  const lv = Math.max(1, Math.min(100, Math.round(level || 100))), def = eng.defencesOf(build).map((d) => ({ armour: 'str', evasion: 'dex', es: 'int', energy_shield: 'int' })[d]).filter(Boolean), dkey = ['str', 'dex', 'int'].filter((k) => def.slice(0, 2).includes(k)).join('_'), key = [at.place, at.label, lv, dkey].join('|');
  if (!pieces.has(at.item)) pieces.set(at.item, {});
  const had = pieces.get(at.item);
  if (had[key]) return had[key];
  const own = { slot: at.slot, place: at.place, label: at.label, cls: at.cls, from: 'guide', item: at.item, n: at.n };
  if (at.item.unique) return (had[key] = Object.assign(own, { base: { name: '', type: '', guide: '', needs: 0, props: {}, implicits: [] }, uniques: [eng.uniqueName(at.item.name)], lines: [], pick: [], keys: keysOf(at, []) }));
  const base = baseAt(at.item, at.cls, lv, dkey), before = mustsBefore(build, at.item), lines = joined(at.item.lines || []).map((l) => lineOf(l, base.type, at.cls, lv, before.has(loose(plainLine(l)))));
  // A base that grants a skill of the stage: another base with the skill counts below the level of the one of the guide.
  const grant = at.grants ? grantBase(at.grants, base.type, baseNamed(at.item.base || at.item.name), lv) : '';
  if (grant && base.name !== grant) { const b = craftData.data().items[grant]; Object.assign(base, { name: grant, props: b[2] || {}, implicits: b[3] || [] }); }
  return (had[key] = Object.assign(own, { base, uniques: [], lines, pick: pickOf(lines), keys: keysOf(grant ? at : Object.assign({}, at, { grants: '' }), lines), grant: grant ? at.grants : '' }));
}
// The level the goals of a stage count with: the level of the character, moved into the range of the stage. first: the stage is the first one of the guide. A
// character under it gets goals for its own level then.
const levelAt = (phase, level, first) => Math.max(first && level ? 1 : (phase && phase.min) || 1, Math.min((phase && phase.max) || 100, level || (phase && phase.max) || 100));
// The best roll of one resistance at a level, and whether an item class has these lines at all.
const RES_LINE = '+#% to Fire Resistance', topRes = new Map();
function resTop(level) {
  const lv = Math.max(1, Math.min(100, Math.round(level || 100)));
  if (!topRes.has(lv)) { const m = modsOf('Ring').get(craftData.norm(RES_LINE)), t = m ? m.tiers.filter((x) => x.lvl <= lv).pop() : null; topRes.set(lv, t ? midTop(t.r) : 45); }
  return topRes.get(lv);
}

// A weapon of the guide as an item, with its figures at 20% quality: base x quality x increases. null: the guide names no lines, or the data has no figures of the base.
const SAMPLES = new WeakMap();
function sampleOf(it) {
  if (!it || !(it.lines || []).length) return null;
  if (!SAMPLES.has(it)) {
    const base = baseNamed(eng.uniqueName(it.base || it.name)), v = (base && craftData.data().items[base][2]) || {}, lines = it.lines.map((l) => l.replace(/^!/, '').replace(/\((\d[\d.]*)-(\d[\d.]*)\)/g, (m, a, b) => String(Math.round((+a + +b) * 5) / 10)));
    const stats = lines.flatMap((l) => eng.statsFromLine(l)), sum = (key) => stats.filter((s) => s.key === key).reduce((n, s) => n + s.value, 0);
    const flat = (t) => lines.map((l) => l.match(new RegExp('^Adds ([\\d.]+) to ([\\d.]+) ' + t + ' Damage$'))).filter(Boolean).reduce((n, m) => [n[0] + +m[1], n[1] + +m[2]], [0, 0]), up = 1.2 * (1 + sum('phys_pct') / 100);
    SAMPLES.set(it, !v.pd || !v.at ? null : eng.parseItem(['Item Class: ' + (it.cls || classOf(it)), 'Rarity: ' + (it.unique ? 'Unique' : 'Rare'), it.name, base, '--------', 'Quality: +20% (augmented)']
      .concat(/^No Physical Damage$/m.test(lines.join('\n')) ? [] : ['Physical Damage: ' + v.pd.map((n, i) => Math.round((n + flat('Physical')[i]) * up)).join('-') + ' (augmented)'])
      .concat(['Fire', 'Cold', 'Lightning', 'Chaos'].map((t) => [t, flat(t)]).filter(([, f]) => f[1] > 0).map(([t, f]) => t + ' Damage: ' + f.map(Math.round).join('-') + ' (' + t.toLowerCase() + ')'))
      .concat(['Critical Hit Chance: ' + ((v.cr || 5) * (1 + sum('crit_chance') / 100)).toFixed(2) + '%', 'Attacks per Second: ' + ((1000 / v.at) * (1 + sum('attack_speed') / 100)).toFixed(2)], v.re ? ['Reload Time: ' + (v.re / 1000).toFixed(2)] : [], ['--------', 'Item Level: 82', '--------'], lines).join('\n')));
  }
  return SAMPLES.get(it);
}

module.exports = { closerTo, sampleOf, GOOD_TIER, partial, loose, PIECE_CLASS, midOf, midTop, classOfType, modsOf, classOf, itemsOf, placesOf, handsAt, placesForClass, companionOf, companionHands, companionInOther, labelAt, openSlots, uniqueLevel, uniqueBases, pieceFor, lineOf, plainLine, levelAt, resTop, isArmClass, sameItem, hasKey, canGrant, optionId };
