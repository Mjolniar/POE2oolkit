'use strict';
// What a stage of a guide holds next to its gear: passives of the weapon sets, jewels, the anointment and the gear of the Squire. Pure functions.
// Charms and flasks are in src/flaskPlan.js (guideRows).
// The fields of a stage are optional (src/importer.js): items, jewels, anoint, squire, hosted, tree.set1, tree.set2. A stage without them gives empty lists.
//   setsOf(ph)            [{ set: 1 | 2, ids: [node id] }]: passives of a weapon set that are not in the main tree. A set without one is left out
//   nodesOf(ph)           node ids of the main tree and of both sets
//   unlistedJewels, furtherPlaces   the jewels whose socket is in no passive list, and the places the record gets for them
//   supportsOf(gems)      Map skill -> Set of supports. A skill can have a row for each weapon set: the supports of its rows count together
//   compare(want, worn)   each item of the guide against the worn ones
//   gearOf(ph, o)         { jewels, anoint, squire, squireSaved } for the Gear page, null for a stage with none of them. o.squireSaved: the saved weapons
//                         of the Squire, [{ slot, label, name, held }], it stands in the result as it is
//   squireGear(build)     { classes, bases }: item classes and base names of the gear of the Squire in every stage, for the loot filter
const stageGear = require('./stageGear');
const gemData = require('./gemData');
const gemSource = require('./gemSource');
const list = (v) => (Array.isArray(v) ? v : []);

// ---------- passives ----------
function setsOf(ph) {
  const T = (ph && ph.tree) || {}, main = new Set(list(T.main));
  return [1, 2].map((set) => ({ set, ids: [...new Set(list(T['set' + set]))].filter((n) => !main.has(n)) })).filter((s) => s.ids.length);
}
const nodesOf = (ph) => (ph && ph.tree ? [...new Set(list(ph.tree.main).concat(...setsOf(ph).map((s) => s.ids)))] : []);

// ---------- gems ----------
function supportsOf(gems) {
  const m = new Map();
  for (const [skill, sups] of list(gems)) { if (!m.has(skill)) m.set(skill, new Set()); for (const s of list(sups)) m.get(skill).add(s); }
  return m;
}

// ---------- items ----------
// A line without its numbers: "+(10-15)% to Fire Resistance" and "+12% to Fire Resistance" are the same line.
const bare = (t) => String(t || '').toLowerCase().replace(/\(\s*[+-]?\d+(?:\.\d+)?\s*(?:-|to)\s*[+-]?\d+(?:\.\d+)?\s*\)/g, '#').replace(/\d+(?:\.\d+)?/g, '#').replace(/\+/g, '').replace(/\s+/g, ' ').trim();
const same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
const linesOf = (item) => new Set(list(item && item.mods).map((m) => bare(m.shownText || m.text)));
// want: items of the guide { name, base, unique, lines }. worn: [{ item, place }]. o.base: the base has to be the same (charms, flasks).
// Result, in the order of want: { want, state, place, name, hit, of }
//   state   'worn' the unique of the guide, or every line of its item. 'part' a worn item with some of the lines. 'open' none
//   hit, of the lines the worn item has, and the lines of the guide. of 0: the guide names no line
// A worn item counts for one item of the guide. A unique jewel with another base, or without a passive the guide has on it, is not the one of the guide: 'open' or 'part'.
const GIVES = /^!?(?:Allocates |Passives in Radius of )/;
function compare(want, worn, o) {
  const free = new Set(list(worn).filter((w) => w && w.item)), out = list(want).map((w) => ({ want: w, state: 'open', place: '', name: '', hit: 0, of: w.unique ? 0 : list(w.lines).length }));
  const put = (r, w, state, hit) => { free.delete(w); Object.assign(r, { state, place: w.place || '', name: w.item.name || '', hit }); };
  for (const r of out) if (r.want.unique) {
    const gives = list(r.want.lines).filter((t) => GIVES.test(t)), has = (x) => { const l = linesOf(x.item); return gives.filter((t) => l.has(bare(t.replace(/^!/, '')))).length; };
    const all = [...free].filter((x) => same(x.item.name, r.want.name) && !(x.item.itemClass === 'Jewels' && r.want.base && x.item.base && !same(x.item.base, r.want.base))).map((x) => [x, has(x)]).sort((a, b) => b[1] - a[1]);
    if (all.length) { if (gives.length) r.of = gives.length; put(r, all[0][0], all[0][1] >= gives.length ? 'worn' : 'part', all[0][1]); }
  }
  const pairs = [];
  out.forEach((r, i) => {
    if (r.want.unique || r.state !== 'open') return;
    for (const w of free) {
      if (w.item.rarity === 'Unique' || ((o && o.base) || !r.of) && !same(w.item.base, r.want.base || r.want.name)) continue;
      const have = linesOf(w.item), hit = list(r.want.lines).filter((t) => have.has(bare(t))).length;
      if (hit || (o && o.base) || !r.of) pairs.push({ r, w, hit, i });
    }
  });
  pairs.sort((a, b) => b.hit - a.hit || a.i - b.i);
  for (const { r, w, hit } of pairs) if (r.state === 'open' && free.has(w)) put(r, w, hit >= r.of || (o && o.base) ? 'worn' : 'part', hit);
  return out;
}

// The runes of a guide item with their number: "2 Greater Iron Rune, Fox Idol". '' for an item without one.
const runesOf = (x) => { const l = list(x && x.runes); return [...new Set(l)].map((n) => { const k = l.filter((y) => y === n).length; return (k > 1 ? k + ' ' : '') + n; }).join(', '); };
const titleOf = (x) => (x.unique && x.base && !same(x.base, x.name) ? x.name + ', ' + x.base : x.name || x.base || '');
// A line of a rare jewel with a figure no roll of its base reaches: "25% increased Cold Damage (best roll 12%)".
function withBest(line, x) {
  const l = x.unique ? null : stageGear.lineOf(line, x.base || x.name || '', 'Jewels', 100), p = l && l.known && l.capped ? l.parts[0] : null;
  return p ? line + ' (best roll ' + p.high + (/#%/.test(p.text) ? '%' : '') + ')' : line;
}
// The jewels of a stage whose socket is in no passive list of the guide.
function unlistedJewels(build, ph) {
  const named = list(ph && ph.jewels).filter((j) => j.node != null), listed = new Set(named.length ? list(build && build.phases).flatMap(nodesOf) : []);
  return named.filter((j) => !listed.has(+j.node));
}
// The places for jewels of a stage beyond the taken sockets. taken: the passives taken now, sockets: the ones among them that are jewel sockets. 0 before every
// jewel of the stage with a listed socket has it and half of the passives are taken. A socket the player took in place of an unlisted one counts for it.
function furtherPlaces(build, ph, taken, sockets) {
  const has = new Set(taken), none = unlistedJewels(build, ph), nodes = nodesOf(ph), mine = list(ph && ph.jewels).filter((j) => j.node != null && !none.includes(j));
  if (!none.length || !mine.every((j) => has.has(+j.node)) || nodes.filter((n) => has.has(n)).length * 2 < nodes.length) return 0;
  return Math.max(0, mine.length + none.length - sockets.length);
}
// The jewels, the anointment and the Squire gear of a stage against the worn items. null for a stage without them.
// o: { equipped (character.toEquipped), taken: Set of node ids, stats: (name of a notable) => its lines }
//   jewels   [{ name, lines, unique, state, on, hit, of, node, socket }]. socket: 'taken', 'open', 'none' for one in none of the passive lists of the guide
//            (o.build), or '' without a node
//   anoint   { want: [{ name, stats }], state, now: [names] } or null. state 'worn', 'open', 'unknown' (no amulet saved)
//   squire   [{ slot, set, name, cls, unique, lines }] or null
function gearOf(ph, o) {
  if (!ph) return null;
  const none = new Set(o && o.build ? unlistedJewels(o.build, ph).map((j) => +j.node) : []);
  const E = (o && o.equipped) || {}, taken = (o && o.taken) || new Set(), stats = (o && o.stats) || (() => []);
  const jewels = compare(list(ph.jewels), list(E.jewel).map((item) => ({ item }))).map((r) => ({
    name: titleOf(r.want), lines: list(r.want.lines).map((l) => withBest(l, r.want)), ...(r.want.unread ? { unread: r.want.unread } : null), unique: !!r.want.unique, state: r.state, on: r.name, hit: r.hit, of: r.of, node: r.want.node || null, socket: r.want.node == null ? '' : taken.has(+r.want.node) ? 'taken' : none.has(+r.want.node) ? 'none' : 'open'
  }));
  const want = list(ph.anoint).filter(Boolean), amulet = [].concat(E.amulet || [])[0] || null;
  const now = amulet ? [...new Set(list(amulet.mods).flatMap((m) => list(m.stats).filter((s) => s.key === 'allocates').map((s) => s.name).concat((/^Allocates (.+?)(?: \(.+\))?$/.exec(m.shownText || m.text || '') || [])[1] || [])))] : [];
  const have = linesOf(amulet), has = (t) => now.some((n) => same(n, t)) || have.has(bare(t));
  const anoint = want.length ? { want: want.map((name) => ({ name, stats: stats(name) })), state: !amulet ? 'unknown' : want.every(has) ? 'worn' : 'open', now } : null;
  const S = ph.squire || {}, squire = list(S.items).map((x) => ({ slot: x.slot, set: x.set || 1, name: titleOf(x), cls: x.cls || '', unique: !!x.unique, lines: list(x.lines), ...(x.unread ? { unread: x.unread } : null), ...(runesOf(x) ? { runes: runesOf(x) } : null) })).concat(list(S.jewels).map((x) => ({ slot: 'jewel', set: 1, name: titleOf(x), cls: 'Jewels', unique: !!x.unique, lines: list(x.lines) })));
  const saved = (o && o.squireSaved) || null;
  return jewels.length || anoint || squire.length || saved ? Object.assign({ jewels, anoint, squire: squire.length ? squire : null }, saved ? { squireSaved: saved } : null) : null;
}

// The items of a stage without charms and flasks, the main weapon set first: [{ slot, label, item, unique, want: lines, runes: text, unread }]. null for a stage without a list of items.
const PLACE = { helmet: 'Helmet', body: 'Body', gloves: 'Gloves', boots: 'Boots', belt: 'Belt', amulet: 'Amulet', ring: 'Ring' };
function stageItems(ph) {
  const items = list(ph && ph.items).filter((x) => x && !/^(?:charm|flask)/.test(x.slot)), hands = stageGear.handsAt(null, ph) || [], main = (hands[0] || {}).set || 1, rings = items.filter((x) => /^ring/.test(x.slot));
  if (!items.length) return null;
  const hand = (x) => /^(?:weapon|offhand)$/.test(x.slot), other = (x) => (x.set || 1) !== main;
  const label = (x) => (hand(x) ? (hands.find((h) => h.item === x) || {}).label || 'Weapon' : rings.length > 1 && rings.includes(x) ? 'Ring ' + (rings.indexOf(x) + 1) : PLACE[x.slot] || x.slot);
  return items.filter((x) => hand(x) && !other(x)).concat(items.filter((x) => hand(x) && other(x)), items.filter((x) => !hand(x)))
    .map((x) => ({ slot: hand(x) && other(x) ? 'weapon3' : x.slot.replace(/^ring\d$/, 'ring'), label: label(x), item: titleOf(x), unique: !!x.unique, want: list(x.lines), ...(x.unread ? { unread: x.unread } : null), ...(runesOf(x) ? { runes: runesOf(x) } : null) }));
}

// The change of the main weapon set between two stages with two sets each, '' without one: "Put the main weapons in set 2. Set 1: ... Set 2: ...".
const setChange = (ph, next) => { const now = mainSetOf(ph), then = mainSetOf(next); return now && then && now !== then ? setsText(next) : ''; };
// The number of the main weapon set of a stage with two sets, 0 for a stage with one.
function mainSetOf(ph) { const l = stageGear.handsAt(null, ph) || []; return new Set(l.map((h) => h.set)).size > 1 ? l[0].set : 0; }
// The weapons of both sets as text: "Put the main weapons in set 2. Set 1: ... Set 2: ...".
function setsText(ph) {
  const l = stageGear.handsAt(null, ph) || [], names = (set) => l.filter((h) => h.set === set).map((h) => h.item.name || titleOf(h.item)).join(', ');
  return 'Put the main weapons in set ' + l[0].set + '. ' + [...new Set(l.map((h) => h.set))].sort().map((s) => 'Set ' + s + ': ' + names(s)).join('. ');
}

function squireGear(build) {
  const items = list(build && build.phases).flatMap((ph) => list(ph.squire && ph.squire.items)), pick = (k) => [...new Set(items.map((x) => x[k]).filter(Boolean))];
  return { classes: pick('cls'), bases: [...new Set(items.filter((x) => !x.unique).map((x) => x.base || x.name).filter(Boolean))] };
}

// Which sockets have their support gem. p.gemsIn: { 'skill|support': true }, the sockets the user marked one by one. Without a mark of a support its name in
// p.gemsOwned counts for every socket.
const socketKey = (skill, support) => skill + '|' + support;
const marksOf = (p, support) => Object.keys((p && p.gemsIn) || {}).filter((k) => k.endsWith('|' + support));
const inSocket = (p, skill, support) => (marksOf(p, support).length ? !!p.gemsIn[socketKey(skill, support)] : !!((p && p.gemsOwned) || {})[support]);
// Turns one socket on or off. build: for the other skills with the same support.
function flipSocket(p, build, skill, support) {
  const on = inSocket(p, skill, support), key = socketKey(skill, support), all = [...new Set(build.phases.flatMap((ph) => (ph.gems || []).filter(([, sups]) => (sups || []).includes(support)).map(([s]) => s)))];
  p.gemsIn = Object.assign({}, p.gemsIn);
  p.gemsOwned = Object.assign({}, p.gemsOwned);
  if (on && !marksOf(p, support).length) for (const s of all) p.gemsIn[socketKey(s, support)] = true;
  if (on) delete p.gemsIn[key]; else p.gemsIn[key] = true;
  if (marksOf(p, support).length) p.gemsOwned[support] = true; else delete p.gemsOwned[support];
}
// Turns the mark of a suggested support on or off: a socket the guide has no support for. A support that counts by its name keeps the sockets of the guide.
function flipIdea(p, build, skill, support) {
  const key = socketKey(skill, support), on = !!((p.gemsIn || {})[key]), homes = [...new Set(build.phases.flatMap((ph) => (ph.gems || []).filter(([, sups]) => (sups || []).includes(support)).map(([s]) => s)))];
  p.gemsIn = Object.assign({}, p.gemsIn, !marksOf(p, support).length && (p.gemsOwned || {})[support] ? Object.fromEntries(homes.map((s) => [socketKey(s, support), true])) : null);
  if (on) delete p.gemsIn[key]; else p.gemsIn[key] = true;
  p.gemsOwned = Object.assign({}, p.gemsOwned);
  if (marksOf(p, support).length) p.gemsOwned[support] = true; else delete p.gemsOwned[support];
}
// The skills of the stage that have this support. Without one in this stage: those of the last stage before it, else of the first one after it.
function homesOf(build, idx, support) {
  const at = build.phases.map((ph) => [...new Set((ph.gems || []).filter(([, sups]) => (sups || []).includes(support)).map(([s]) => s))]);
  for (let k = Math.min(idx, at.length - 1); k >= 0; k--) if (at[k].length) return at[k];
  return at.find((l) => l.length) || [];
}
// A support that is only known by its name gets marks for its sockets, when more than one skill of the guide has it. one: a single gem was seen. It
// goes to the skill that had it first in the guide.
function placeSupport(p, build, idx, support, one) {
  const all = [...new Set(build.phases.flatMap((ph) => (ph.gems || []).filter(([, sups]) => (sups || []).includes(support)).map(([s]) => s)))];
  if (all.length < 2 || marksOf(p, support).length || !((p.gemsOwned || {})[support])) return;
  const homes = homesOf(build, idx, support), put = one ? [all.find((s) => homes.includes(s))] : homes;
  p.gemsIn = Object.assign({}, p.gemsIn, Object.fromEntries(put.map((s) => [socketKey(s, support), true])));
}
// What a scan saw in the sockets of one skill. seen: { on, off, open, used, other } of src/gemSockets.js. The tiers of a support look the same: a marked or
// owned one stays, else it is the one of this stage. Returns true when a mark changed.
function setSockets(p, build, idx, seen, tierOf) {
  const before = JSON.stringify([p.gemsIn || {}, p.gemsOwned || {}]), skill = seen.skill, base = (n) => n.replace(/ [IVX]+$/, ''), now = (build.phases[idx].gems || []).filter(([s]) => s === skill).flatMap(([, sups]) => sups || []);
  const mark = (support, on) => { placeSupport(p, build, idx, support); if (inSocket(p, skill, support) !== on) flipSocket(p, build, skill, support); };
  for (const name of [...new Set(seen.on.map(base))]) {
    const tiers = seen.on.filter((n) => base(n) === name), pick = tiers.find((n) => marksOf(p, n).includes(socketKey(skill, n))) || tiers.find((n) => inSocket(p, skill, n)) || tiers.find((n) => now.includes(n)) || tiers.slice().sort((a, b) => tierOf(a) - tierOf(b))[0];
    mark(pick, true);
  }
  for (const n of seen.off) mark(n, false);
  p.socketsSeen = Object.assign({}, p.socketsSeen, { [skill]: { at: Date.now(), used: seen.used, other: seen.other } });
  return JSON.stringify([p.gemsIn || {}, p.gemsOwned || {}]) !== before;
}
// The name alone counts again: every socket, or none.
function clearSockets(p, support) { for (const k of marksOf(p, support)) delete p.gemsIn[k]; }

// Takes the skill of a shield out of each stage whose weapons have no shield: the character cannot have it then.
function dropShieldSkills(build) {
  const shield = (t) => /shield|buckler|targe/i.test(String(t || '')), ofShield = (name) => { const k = gemData.skillOf(name); return !!k && k.from === 'item' && (k.weapons || []).length > 0 && k.weapons.every(shield); };
  for (const ph of build.phases || []) {
    const hands = (ph.items || []).filter((x) => x && /^(?:weapon|offhand)/.test(x.slot));
    if (hands.length && (ph.gems || []).some(([s]) => ofShield(s)) && !hands.some((x) => shield(x.cls) || shield(x.base) || shield(x.name) || x.unread)) ph.gems = ph.gems.filter(([s]) => !ofShield(s));
  }
  return build;
}
// Takes the supports out of the stages that nobody can obtain (gemSource.isGone). The present support with the same effect takes the socket when it works there.
// ph.gone: [[skill, support, present support or '']], for the note on the Gems page.
function dropGoneSupports(build) {
  for (const ph of build.phases || []) {
    const gone = [];
    const gems = (ph.gems || []).map(([skill, sups, ...rest]) => {
      const list = (sups || []).slice();
      for (const name of (sups || []).filter(gemSource.isGone)) {
        const at = list.indexOf(name), now = gemSource.insteadOf(name, skill, list.filter((x) => !gemSource.isGone(x)));
        list.splice(at, 1, ...(now ? [now] : []));
        gone.push([skill, name, now]);
      }
      return [skill, list, ...rest];
    });
    if (gone.length) Object.assign(ph, { gone: (ph.gone || []).concat(gone), gems });
  }
  return build;
}

module.exports = { dropGoneSupports, homesOf, placeSupport, setSockets, dropShieldSkills, marksOf, inSocket, flipSocket, flipIdea, clearSockets, unlistedJewels, furtherPlaces, setsOf, nodesOf, supportsOf, compare, gearOf, stageItems, setChange, mainSetOf, setsText, squireGear, bare, titleOf, runesOf };
