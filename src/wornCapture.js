'use strict';
// Finds out which copied items are worn. Pure functions, no game access: input is copied item text with its time and,
// when known, the pointer position at the copy.
// Two ways:
//   guided capture (newCapture, placeIn, onCopy)   the user hovers the slots and copies them, in any order, with Ctrl+C or Ctrl+D.
//              With the pointer on the saved place of its slot an item is always taken, also in a slot that was read or is not asked for.
//              A sale note, an unidentified item, the side of the stash and the inventory grid (gridTop) are left out.
//              Some copies need a second one within 15 s (ASK_MS): an item off the saved place of its slot, another item in a slot that
//              is not asked for with no place known, and a jewel at a place where a stash or the inventory can be (jewelSpot).
//              A capture that saved nothing for 2 minutes (FRESH_MS) is one with price checks in between: a new item then needs the second copy
//              too, except on its saved place in a town or hideout.
//              Weapon sets: both sets lie at the same places of the screen. The main set comes first, then the page asks for the other set
//              (setHint). An item that fits both sets goes to the main set until its hand is read there, then to the other set (groupFor).
//              A read weapon is not replaced by such an item. An item that fits one set goes there in any order.
//              Before the first saved hand the set on the screen is not known. The bases and lines of the guide tell it for an item that fits both
//              sets (stageGear.closerTo). Else the card asks for the set, and a press saves the item (askSet, chooseSet).
//              Two equal items: with the pointer away from the place of the first one the copy counts as the second one. A jewel does that only
//              while the guide has more of it than are saved.
//   gear page (wornPlace)                 no capture runs and the page with the worn items is open: a copy with the pointer on a saved
//              place, or of a saved item outside the stash and the grid, is worn. In a zone with loot (ctx.loot) another item than the saved
//              one needs a second copy: the inventory can be closed there and a drop can lie under the pointer. A new item that fits both weapon
//              sets is not saved: the page asks for the set (choose).
//   ordinary copies (onItem)              every other copy goes through the rules below. The first that fits decides.
//              With the pointer on the side of the stash no rule but note saves anything.
//     note     The text has a "Note:" line: the item is in a sale tab. Not worn.
//     pointer  The pointer was on a slot place saved by a guided capture and the item class fits the slot. In a zone with loot this
//              counts for the saved item only.
//     charges  A charm or flask with charges over 0. The item text says it holds charges in the belt only. A fourth
//              charm within a minute of the other three has no known place: the card asks.
//     refresh  The item is one of the worn items, copied again: runes, quality and time are updated.
//     pass     A run of copies over the worn slots: 5 or more kinds of gear slot, under 12 s between two copies, no
//              slot twice with another item. 2 of the gear pieces have to be saved as worn already. With 1 known
//              piece, or with fewer than 5 saved gear slots, the run needs 7 kinds. Charms and flasks do not count.
//              A slot that has more items than places in the whole chain of copies is not saved, for example the worn
//              gloves and a stash pair right after the pass. A copy with the pointer off the slot places is left out
//              when another copy of the chain was on one.
//              A jewel is no part of a pass: the passive tree is another screen and a stash page of jewels looks the same.
//     swap     The item was copied within 60 s of the worn item of its slot and it was bought or improved: the copy
//              before it had a sale note, or quality, sockets or runes changed since, or it is new with catalyst
//              quality. Saved as likely. The page offers Undo. An item the user sells gives no sign: it was seen with
//              no note before the note, or it had the note for over 30 minutes. A likely item that is seen with a
//              sale note goes out and the item before it comes back. The rule is a guess: it is used for the item log only
//              (replay). A copy made now (ctx.live) asks.
//   A jewel is saved by a capture, by the button and by refresh. Its text does not say that it is in the tree.
const ch = require('./character');
const eng = require('./engine');
const stageGear = require('./stageGear');

const GAP_MS = 12000;        // longest time between two copies of a pass
const PASS_KINDS = 5;        // kinds of slot in a pass with 2 known pieces
const PASS_KINDS_NEW = 7;    // kinds of slot in a pass with 1 known piece, or for a record with few saved slots
const COMPARE_MS = 60000;    // two pieces of one slot copied within this time count as compared
const BUY_MS = 30 * 60000;   // longest time between the first copy with a sale note and the copy after the purchase
const KEEP = 60;             // copies kept for the pass rule
const KEEP_SEEN = 400;       // items remembered for the swap rule
const POINT_RADIUS = { weapon: 0.075, offhand: 0.075, body: 0.06, helmet: 0.045, gloves: 0.045, boots: 0.045, belt: 0.03, amulet: 0.022, ring: 0.022, charm: 0.018, life: 0.03, mana: 0.03, quiver: 0.075, weapon3: 0.075 };
const MAIN = ['weapon', 'weapon2', 'offhand', 'quiver'], OTHER = ['weapon3', 'weapon4', 'offhand3'], THIRD = ['weapon3b', 'weapon4b', 'offhand3b'], LEFT = ['weapon', 'weapon3', 'weapon3b'], RIGHT = ['weapon2', 'offhand', 'quiver', 'weapon4', 'offhand3', 'weapon4b', 'offhand3b'];
const groupOf = (slot, own) => (MAIN.includes(slot) ? 0 : OTHER.includes(slot) && !own ? 1 : THIRD.includes(slot) ? 3 : 2); // of a hand: 0 the main set, 1 the other set, 2 the Squire, 3 the third set. own: the Squire has the places of the other set (stageGear.companionInOther)
const ownIn = (ctx) => stageGear.companionInOther(ctx.build, ctx.phase);
// The points with the ones of the same hand of the other set: both sets lie at the same places of the screen.
function bothSets(points) {
  const out = Object.assign({}, points);
  for (const hand of [LEFT, RIGHT]) { const p = hand.map((k) => out[k]).find(Boolean); if (p) for (const k of hand) if (!out[k]) out[k] = p; }
  return out;
}

// ---------- pointer ----------
// Pointer position relative to the game window: distance from the right edge and from the top, divided by the window
// height. The inventory panel is fixed to the right edge.
function pointOf(cursor, bounds) {
  if (!cursor || !bounds || !(bounds.height > 0)) return null;
  const x = (bounds.x + bounds.width - cursor.x) / bounds.height, y = (cursor.y - bounds.y) / bounds.height;
  return x < 0 || y < 0 || y > 1 ? null : { x: +x.toFixed(4), y: +y.toFixed(4) };
}
// How far the pointer was from the middle of the game window, in window heights. Under 0: the left side. The stash and the shops open there,
// the inventory on the right side.
function sideOf(cursor, bounds) { return cursor && bounds && bounds.height > 0 && bounds.width > 0 ? +((cursor.x - bounds.x - bounds.width / 2) / bounds.height).toFixed(4) : null; }
const MIDDLE = 0.2; // a panel is under 0.69 window heights wide: this far from the middle of a 16:9 window there is none
const PANEL = 0.62; // width of a panel in window heights: the stash and the shops on the left edge, the inventory on the right edge
const holdsCharges = (kind, item) => isFlask(kind) && !!item.charges && item.charges.now > 0;
const onStash = (kind, item, side) => side != null && side < 0 && !isJewel(kind) && !holdsCharges(kind, item);
// The place of this kind the pointer was on, or null. places: the places to look at (character.placesOf with the record knows a second weapon).
function placeAt(points, point, kind, places) {
  if (!points || !point) return null;
  const d = (places || ch.placesOf(kind)).filter((p) => points[p]).map((p) => [p, Math.hypot(points[p].x - point.x, points[p].y - point.y)]).sort((a, b) => a[1] - b[1])[0];
  return d && d[1] <= (POINT_RADIUS[kind] || 0.03) ? d[0] : null;
}
// Width and height of a slot. Estimate: a cell of the inventory is 0.05 window heights wide. A saved place can be anywhere in its slot, so the
// slot ends at most this far from it. Charms stand side by side: they have the radius only.
const SIZE = { weapon: [0.1, 0.2], offhand: [0.1, 0.2], quiver: [0.1, 0.2], weapon3: [0.1, 0.2], body: [0.1, 0.15], helmet: [0.1, 0.1], gloves: [0.1, 0.1], boots: [0.1, 0.1], belt: [0.1, 0.05], amulet: [0.05, 0.05], ring: [0.05, 0.05], life: [0.05, 0.1], mana: [0.05, 0.1] };
const FLASK_PLACES = ['charm1', 'charm2', 'charm3', 'life', 'mana'], GEAR_PLACES = ['weapon', 'offhand', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2'];
// Where the inventory grid begins, as a part of the window height, from the saved places. null: not known. Assumed: the flasks and charms stand between
// the worn gear and the grid. One gear place below the line is a wrong one. With two of them the line is not used.
function gridTop(points) {
  const y = (list) => list.map((s) => points && points[s]).filter((p) => p && Number.isFinite(p.y)).map((p) => p.y), row = y(FLASK_PLACES), low1 = y(['gloves', 'boots', 'belt']);
  const top = row.length ? Math.min(Math.min(...row) + 0.1, Math.max(...row) + 0.02) : low1.length ? Math.max(...low1) + 0.1 : null;
  return top != null && y(GEAR_PLACES).filter((v) => v > top).length > 1 ? null : top;
}
// The place of this kind whose slot can hold the pointer, or null: near the saved place, or in the slot around it.
function slotAt(points, point, kind, places = ch.placesOf(kind)) {
  if (!points || !point) return null;
  const top = gridTop(points), good = Object.assign({}, points);
  if (top != null && !isFlask(kind)) for (const p of places) if (good[p] && good[p].y > top) delete good[p];
  const near = placeAt(good, point, kind, places), size = SIZE[kind];
  if (near || !size || (top != null && point.y > top)) return near;
  const d = places.filter((p) => good[p] && Math.abs(good[p].x - point.x) <= size[0] && Math.abs(good[p].y - point.y) <= size[1]).map((p) => [p, Math.hypot(good[p].x - point.x, good[p].y - point.y)]).sort((a, b) => a[1] - b[1])[0];
  return d ? d[0] : null;
}
// Where the pointer was: 'gear' over the worn items, 'grid' over the inventory, 'low' likely over the inventory: no place is saved that shows its
// line, '' not known.
const GRID_LEAST = 0.54; // estimate for a screen with no saved place: the flasks were saved at 0.50 of the height (2026-12-28), a cell is 0.05 high
function areaOf(points, point, side) {
  const top = gridTop(points);
  if (!point || point.x > PANEL || (side != null && side < 0)) return '';
  if (top == null) return point.y > GRID_LEAST ? 'low' : '';
  return point.y > top ? 'grid' : 'gear';
}
// True when a jewel at this place is in the passive tree: no stash and no inventory can be there. ctx.town false: the zone has no stash.
function jewelSpot(points, ctx) {
  const { point, side } = ctx;
  if (side == null || Math.abs(side) <= MIDDLE) return true;
  const left = point ? point.x + 2 * side : null; // the distance from the left edge
  if (point && point.x > PANEL && left > PANEL) return true;
  return side < 0 ? ctx.town === false : areaOf(points, point, side) === 'gear';
}

// ---------- guided capture ----------
const OPTIONAL = new Set(['charm1', 'charm2', 'charm3', 'life', 'mana', 'weapon3', 'weapon4', 'offhand3', 'weaponExtra', 'offhandExtra', 'ring3'].concat(THIRD, ch.placesOf('jewel'))); // a capture can end without these
// character: the record with the jewel sockets of the tree. Each socket is one step. o.open: the capture asks only for the places that are not
// read: nothing saved, old, likely or with a sale note. With all of them read it asks for every place. o.charms: the charm slots of the character.
// o.phase: the stage of the character. sets: the numbers of the weapon sets { main, other }, null for a stage with one. labels: { place: name at this stage }
function newCapture(build, now, character, o) {
  const phase = o && o.phase, all = ch.slotsFor(build, character, phase), states = o && o.open ? ch.slotStates(character, build, phase) : [], charms = states.filter((x) => x.kind === 'charm');
  let room = Math.max(0, (o && o.charms != null ? o.charms : charms.length) - charms.filter((x) => x.name).length);
  const open = states.filter((x) => (x.state !== 'missing' ? x.state !== 'read' : x.kind === 'charm' ? room-- > 0 : !/^weapon(?:3|Extra)$/.test(x.kind) || !!x.asked)).map((x) => x.slot), slots = open.length ? open : all;
  return Object.assign({ slots, left: all.filter((s) => !slots.includes(s)), read: {}, skipped: {}, changes: [], onPlace: 0, savedAt: now, last: now, message: '', spots: {} }, namesAt(build, phase));
}
function namesAt(build, phase) {
  const h = (phase && stageGear.handsAt(build, phase)) || [], set = (list) => (h.find((x) => list.includes(x.save)) || {}).set, main = set(MAIN), other = set(OTHER), third = set(THIRD);
  return { labels: Object.fromEntries(ch.HANDS.map((k) => [k, ch.labelOf(k, build, phase)])), sets: stageGear.itemsOf(phase) && main && other ? Object.assign({ main, other }, third ? { third } : null) : null, own: stageGear.companionInOther(build, phase) };
}
const nameIn = (cap, slot) => (cap.labels && cap.labels[slot]) || ch.LABEL[slot];
const isJewel = (kind) => kind === 'jewel';
// The places of the build an item of this class fits in.
const hereOf = (item, build, character, phase) => { const fit = ch.placesFor(item, build, character, phase); return ch.SLOTS.map(([k]) => k).filter((s) => fit.includes(s)); };
// The jewel sockets of the tree or the stage changed while the capture runs: its places follow.
function sameSlots(cap, build, character, phase) {
  const slots = ch.slotsFor(build, character, phase).filter((s) => cap.slots.includes(s) || ((isJewel(ch.kindOf(s)) || isHand(s)) && !(cap.left || []).includes(s))), named = Object.assign({}, cap, namesAt(build, phase));
  return slots.join() !== cap.slots.join() ? Object.assign(named, { slots }) : JSON.stringify([named.labels, named.sets]) === JSON.stringify([cap.labels, cap.sets]) ? cap : named;
}
// The other weapon set stays the next one while it is on the screen.
const nextSlot = (cap) => { const open = cap.slots.filter((s) => !cap.read[s] && !cap.skipped[s]); return ((cap.shown === 1 || cap.shown === 3) && open.find((s) => isHand(s) && groupOf(s, cap.own) === cap.shown)) || open[0] || null; };
// The jewels are read on another screen: the step names it.
const stepName = (cap, slot) => nameIn(cap, slot) + (isJewel(ch.kindOf(slot)) ? ' in the passive tree' : '');
// What to do in the game before the next place can be copied, '' for nothing. The other weapon set and the Squire are not on the screen of the main set.
const isHand = (slot) => ch.HANDS.includes(slot);
function setHint(cap) {
  const next = nextSlot(cap), at = next && isHand(next) ? groupOf(next, cap.own) : -1, rest = cap.slots.filter((s) => at >= 0 && isHand(s) && groupOf(s, cap.own) === at && !cap.read[s] && !cap.skipped[s]).length, seen = cap.shown == null ? (cap.sets ? -1 : 0) : cap.shown;
  if (at < 0 || at === seen) return '';
  if (at === 2) return 'Open the gear of the Squire in the game.';
  if (!at) return cap.sets ? (seen === 1 || seen === 3 ? 'Switch back to weapon set ' : 'Show weapon set ') + cap.sets.main + ' in the game.' : seen === 1 ? 'Switch the weapon set back in the game.' : '';
  return (cap.sets && cap.sets.third ? 'Switch to weapon set ' + (at === 3 ? cap.sets.third : cap.sets.other) : 'Switch the weapon set') + ' in the game, then copy ' + (rest < 2 ? 'the ' + (/^weapon/.test(next) ? 'weapon.' : 'off-hand.') : 'both weapons.');
}
const low = (s) => s[0].toLowerCase() + s.slice(1);
const readCount = (cap) => cap.slots.filter((s) => cap.read[s]).length;

const MANY_NAME = { ring: 'rings', charm: 'charms', jewel: 'jewels', weapon: 'weapons', weapon3: 'weapons' };
const ASK_MS = 15000; // time for the second copy of an item whose place is not clear
const TREE_MS = 20000; // a jewel read in the passive tree: the tree counts as open this long
const FRESH_MS = 120000; // the time after the start or a saved copy (cap.savedAt) in which a new item is saved at its first copy
// Two copies of equal items: true when the second one was at another place. spot: { point, at } of the first copy. far: the least distance. The tree can move
// under the pointer: an equal jewel at the same place counts after AGAIN_MS too.
const AGAIN_MS = 3000, JEWEL_FAR = 0.03;
const moved = (spot, ctx, far, jewel) => (!!spot && !!spot.point && !!ctx.point && Math.hypot(spot.point.x - ctx.point.x, spot.point.y - ctx.point.y) > far) || (jewel && !!spot && (ctx.now || 0) - spot.at > AGAIN_MS);
// The places of one weapon set, or of the Squire, for an item that fits more than one: { here, twice, none }.
//   The set that has the item saved comes first. Then the first set with an open place for it, at the hand under the pointer when its place is known.
//   twice: the item is read in one set and the capture asks for the other one, for this hand or for the other hand first. none: every place it fits is read or not asked for.
//   A unique the guide has in one set only goes to that set. flip: a capture of every place starts with an item that is saved in the other set. The second
//   copy changes the two sets, cap.flip: the off-hands follow the weapons.
function groupFor(cap, here, points, slots, item, ctx) {
  const group = (p) => groupOf(p, cap.own), groups = [...new Set(here.map(group))].sort(), of = (g) => here.filter((p) => group(p) === g), want = nextSlot(cap), todo = (p) => cap.slots.includes(p) && !cap.read[p] && !cap.skipped[p];
  if (groups.length < 2) return { here };
  const has = here.filter((p) => ch.sameItem(ch.itemOf(slots[p]), item)), inSet = (k) => of(k).some((p) => has.includes(p)), hers = item.rarity !== 'Unique' ? [] : [...new Set(((ctx.phase && stageGear.handsAt(ctx.build, ctx.phase)) || []).filter((h) => h.save && h.item.unique && eng.uniqueName(h.item.name).toLowerCase() === eng.uniqueName(item.name).toLowerCase()).map((h) => group(h.save)))];
  if (hers.length === 1 && of(hers[0]).some(todo)) return { here: of(hers[0]) };
  const main = groups[0] === 0 && has.length > 0 && !inSet(0) && of(0).some(todo) && has.every(todo);
  if (main && cap.flip && cap.shown === 0) return { here: of(0) };
  if (main && !cap.slots.some((p) => isHand(p) && (cap.read[p] || cap.skipped[p]))) return { here: of(0), twice: has[0], flip: true };
  const left = has.find(todo) || has.find((p) => !cap.read[p] && !cap.slots.includes(p));
  if (left && !(cap.slots.length === 1 && !has.includes(want))) return { here: of(group(left)) };
  if (has.length) { const other = !want || !isHand(want) || has.some((p) => group(p) === group(want)) ? null : here.includes(want) ? want : of(group(want)).find(todo) || null; return other ? { here: of(group(other)), twice: has[0] } : { here: of(group(has[0])) }; }
  const at = slotAt(points, ctx.point, 'weapon', ['weapon', 'offhand']), hand = !at ? null : at === 'weapon' ? LEFT : RIGHT;
  const first = cap.shown != null ? cap.shown : guideSet(cap, item, ctx, of), order = first == null ? groups : [first].concat(groups).filter((k, i, all) => groups.includes(k) && all.indexOf(k) === i);
  const g = [hand, null].map((side) => order.find((k) => of(k).some((p) => todo(p) && (!side || side.includes(p) || k === 2)))).find((k) => k != null);
  return g != null ? { here: of(g) } : { here: of(groups[0]), none: true };
}
// The weapon set whose guide items are nearer to this item, 0 or 1. null: the guide does not tell. of: the places the item fits in each set.
function guideSet(cap, item, ctx, of) {
  if (!cap.sets || !ctx.phase) return null;
  const hands = (stageGear.handsAt(ctx.build, ctx.phase) || []).filter((h) => h.save), at = (k) => hands.filter((h) => of(k).includes(h.save)).map((h) => h.item), n = stageGear.closerTo(item, at(0), at(1));
  return n < 0 ? null : n;
}
// The places to choose from when nothing tells the weapon set of this item, one for each set, else null: no hand was saved in this capture, both sets have an
// open place for it, the record does not have it, and the guide does not tell. A unique the guide names goes to its set, or to the main set when both have it. place: where it would go.
function askSet(cap, character, item, ctx, place) {
  if (!cap.sets || cap.shown != null || !isHand(place) || groupOf(place, cap.own) === 2) return null;
  const slots = (character && character.slots) || {}, all = hereOf(item, ctx.build, character, ctx.phase), of = (k) => all.filter((p) => groupOf(p, cap.own) === k), side = LEFT.includes(place) ? LEFT : RIGHT, open = (k) => of(k).filter((p) => cap.slots.includes(p) && !cap.read[p] && !cap.skipped[p]);
  if (!open(0).length || !open(1).length || all.some((p) => ch.sameItem(ch.itemOf(slots[p]), item)) || guideSet(cap, item, ctx, of) != null) return null;
  const one = item.rarity === 'Unique' ? [0, 1].filter((k) => (stageGear.handsAt(ctx.build, ctx.phase) || []).some((h) => of(k).includes(h.save) && h.item.unique && eng.uniqueName(h.item.name).toLowerCase() === eng.uniqueName(item.name).toLowerCase())) : [];
  return one.length ? null : [0, 1].map((k) => open(k).find((p) => side.includes(p)) || open(k)[0]);
}
// The place a copy of a running capture is for: { place }, or { why, say, ask } with the reason it is not saved. That copy is an ordinary one: it
// gets a price check and goes through the rules below.
//   why   the reason with the item name, for the page. say: the same without the name, for the card on the game screen
//   ask   the place a second copy of the same item saves it in
//   keep  true: the saved place of the pointer stays. on: the pointer was on the saved place of this slot. tree: the passive tree is open
//   stay  [places] whose equal item is another one: it stays there
//   choose  [places] with one for each weapon set: the player says which set it is. ctx.put: the answer
// ctx: { point, side: sideOf(), now, town: false in a zone with no stash, loot: true in a zone with loot on the ground, noted: true when the item was
// seen with a sale note before, build, phase: the stage of the character }.
function placeIn(cap, character, item, ctx) {
  const p = findPlace(cap, character, item, ctx), at = p.place || p.ask, two = at ? askSet(cap, character, item, ctx, at) : null;
  if (ctx.put) return Object.assign({}, p, { place: ctx.put, why: '', say: '', ask: null });
  return two ? { place: null, ask: null, choose: two, say: WHICH_SET, why: item.name + '. ' + WHICH_SET } : p;
}
const WHICH_SET = 'Which weapon set is this?';
function findPlace(cap, character, item, ctx) {
  const kind = ch.slotKind(item, ctx.build, ctx.phase), all = kind ? hereOf(item, ctx.build, character, ctx.phase) : [], want = nextSlot(cap), side = ctx.side == null ? null : ctx.side, now = ctx.now || 0;
  const hands = all.length > 0 && isHand(all[0]), points = hands ? bothSets((character && character.points) || {}) : (character && character.points) || {}, slots = (character && character.slots) || {}, G = hands ? groupFor(cap, all, points, slots, item, ctx) : { here: all }, here = G.here;
  const what = here.length ? ch.LABEL[here[0]].replace(/ \d+$| of the .*$/, '').toLowerCase() : '', no = (say, why, ask) => ({ place: null, say, why: why || item.name + ': ' + low(say), ask: ask || null });
  if (!here.length) { const say = (isJewel(kind) ? 'no jewel socket is taken in the passive tree' : 'no slot in this build') + '. Not saved.' + (want ? ' Next: ' + low(stepName(cap, want)) + '.' : ''); return no(say[0].toUpperCase() + say.slice(1), item.name + ' (' + item.itemClass + '): ' + say); }
  if (item.note) return no('In a sale tab. Not saved.', item.name + ' is in a sale tab. Not saved.');
  if (item.unidentified) return no('Unidentified. Not saved.', 'Unidentified item. Not saved.');
  // The place that has the item, or the first place not read. A jewel with "Limited to: 1" goes in the place of the one with its name.
  const places = here.filter((p) => cap.slots.includes(p)), open = places.filter((p) => !cap.read[p]), only = String((item.props || {})['Limited to'] || '') === '1';
  const equal = here.filter((p) => ch.sameItem(ch.itemOf(slots[p]), item)), last = [], spots = cap.spots || {};
  let same = here.find((p) => { const it = ch.itemOf(slots[p]); return ch.sameItem(it, item) || (only && it && it.name === item.name); });
  // An equal item at another place of the screen is a second one. A jewel is, as long as the guide has more of them than are read.
  if (same && equal.length && !only && equal.some((p) => cap.read[p])) {
    const readOnes = equal.filter((p) => cap.read[p]), free = open.filter((p) => !equal.includes(p)), kept = equal.find((p) => !cap.read[p] && places.includes(p)), far = isJewel(kind) ? JEWEL_FAR : 2 * (POINT_RADIUS[kind] || 0.03), away = readOnes.every((p) => moved(spots[p], ctx, far, isJewel(kind)));
    const more = !isJewel(kind) || wantedOf(ctx.phase, item) > readOnes.length, next = away && more ? kept || free.find((p) => !slots[p]) || free[0] : null;
    if (next) { last.push(...readOnes); same = next; } else same = readOnes[0];
  }
  const again = !!cap.asked && cap.asked.text === item.raw && now - cap.asked.at <= ASK_MS; // the second copy
  const idle = now - cap.savedAt > FRESH_MS, IDLE = 'No item was saved for 2 minutes.', LOOT = 'This zone has loot on the ground.';
  const second = (place, reason) => (again && here.includes(cap.asked.place) ? { place: cap.asked.place, why: '', say: '', keep: true, stay: cap.asked.stay || [], flip: cap.asked.flip } : Object.assign(no(reason + ' Not saved. Copy it again to save it as ' + nameIn(cap, place) + '.', '', place), { stay: last.concat(cap.read[G.twice] && !(cap.redo || {})[place] ? G.twice : []), flip: G.flip }));
  if (isJewel(kind)) {
    const tree = !!cap.tree && now - cap.tree <= TREE_MS && !ctx.noted;
    if (same) return { place: same, why: '', say: '', tree: true, stay: last, more: !last.length && !!cap.read[same] && wantedOf(ctx.phase, item) > equal.length };
    const place = open.find((p) => !slots[p]) || open[0] || here.find((p) => ch.isFurther(p, character) && !slots[p]); // a jewel of the guide with no socket in its lists
    if (!place) return no(places.length ? 'All jewels are read. Not saved. Press Read again at the one it replaces.' : 'The capture asks for no jewel. Not saved.');
    // A jewel that is taken for the open tree alone does not start the 20 seconds again: a stash tab can be open by then.
    const spot = jewelSpot(points, ctx);
    return tree || (spot && !idle) ? { place, why: '', say: '', tree: spot } : Object.assign(second(place, spot ? IDLE : 'A stash or the inventory can be at this place.'), { tree: again });
  }
  // The gear of the Squire is on another screen: the place of the pointer says nothing.
  if (hands && groupOf(here[0], cap.own) === 2) {
    const place = same || (here.includes(want) ? want : open[0] || here[0]);
    if (areaOf(points, ctx.point, side) === 'grid' && !again) return no('The pointer was on the inventory. Not saved. Hover the weapon the Squire wears.');
    return Object.assign(same || (place === want && !idle) ? { place, why: '', say: '' } : second(place, idle ? IDLE : 'It can be the ' + low(nameIn(cap, place)) + '.'), { keep: true });
  }
  if (G.twice) return second(open.find((p) => slotAt(points, ctx.point, 'weapon', [p])) || (here.includes(want) ? want : here[0]), 'It is saved as ' + nameIn(cap, G.twice) + '. ' + (G.flip && cap.sets ? 'Weapon set ' + cap.sets.main + ' has to be on the screen.' : 'Switch the weapon set in the game first.'));
  const at = slotAt(points, ctx.point, hands ? 'weapon' : kind, here), on = last.length && same !== at && cap.read[at] ? null : at, area = areaOf(points, ctx.point, side), sure = !!same || holdsCharges(kind, item);
  if (hands && all.length > here.length && !same && (G.none || (on && cap.read[on]))) return no('Both weapon sets are read. Not saved. Press Read again at the weapon it replaces.');
  if (on) return idle && ctx.loot && !sure ? second(on, LOOT) : { place: on, why: '', say: '', on: true, keep: true, stay: last };
  if (onStash(kind, item, side)) return no('The pointer was on the left side of the screen. The worn items are on the right side. Not saved.');
  if ((area === 'grid' || (area === 'low' && idle && !same)) && !holdsCharges(kind, item)) return no('The pointer was on the inventory. Not saved. Hover the worn ' + what + '.');
  if (same) return { place: same, why: '', say: '', stay: last };
  // Every place of this kind is known and the pointer was on none of them.
  const known = GEAR_PLACES.filter((p) => ((character && character.points) || {})[p]).length > 2 || cap.onPlace > 1;
  if (known && ctx.point && !holdsCharges(kind, item) && here.every((p) => points[p])) {
    if (idle) return no('The pointer was not on the place of the worn ' + what + '. Not saved. Hover the worn ' + what + '.');
    const r = second(open[0] || here[0], 'The pointer was not on the place of the worn ' + what + '.');
    return r.place && area === 'gear' ? Object.assign(r, { keep: false }) : r;
  }
  // The place is not known. Over the likely inventory grid, and with price checks in between, one copy is not enough.
  if (open.length && !sure && (idle || area === 'low')) return Object.assign(second(open[0], idle ? IDLE : 'The pointer can be on the inventory.'), { keep: !idle });
  if (open.length) return { place: open[0], why: '', say: '' };
  // Another item in a slot that was read or is not asked for, with no saved place of the slot.
  if (here.length === 1) return area === 'gear' && !idle ? { place: here[0], why: '', say: '' } : second(here[0], places.length ? nameIn(cap, here[0]) + ' is read.' : 'The capture asks for no ' + what + '.');
  return places.length ? no('All ' + (MANY_NAME[kind] || kind) + ' are read. Not saved. Press Read again at the one it replaces.', 'All ' + (MANY_NAME[kind] || kind) + ' are read. Press Read again at the one it replaces.') : no('The capture asks for no ' + what + '. Not saved.');
}
// How many of this jewel the stage uses.
const wantedOf = (phase, item) => (((phase || {}).jewels) || []).filter((j) => eng.uniqueName(j.name || '').toLowerCase() === eng.uniqueName(item.name).toLowerCase()).length;
// One copied item during a guided capture. ctx: placeIn() and { now }.
// Returns { cap, character, saved, change, message, say, ask, done }. saved is the slot or null. say: the message for the card on the game screen.
// Every copy counts against the idle time.
function onCopy(cap, character, item, ctx) {
  const c = Object.assign({}, cap, { read: Object.assign({}, cap.read), also: Object.assign({}, cap.also), changes: cap.changes.slice(), last: ctx.now });
  const out = (message, more) => { c.message = message; return Object.assign({ cap: c, character, saved: null, change: null, message, say: message, ask: null, done: !nextSlot(c) }, more || {}); };
  const kind = ch.slotKind(item, ctx.build, ctx.phase), p = placeIn(c, character, item, ctx), place = p.place;
  c.asked = !place && p.ask ? { text: item.raw, place: p.ask, at: ctx.now, stay: p.stay || [], flip: p.flip } : null;
  if (p.choose || (c.choose && c.choose.item.raw === item.raw)) c.choose = p.choose ? { item, places: p.choose, ctx } : null;
  if (!place) return out(p.why, { say: p.say, ask: p.ask, choose: p.choose || null });
  c.savedAt = ctx.now;
  if (p.tree) c.tree = ctx.now;
  if (p.on) c.onPlace = (c.onPlace || 0) + 1;
  if (p.flip) c.flip = true;
  // A copy over the inventory grid teaches no place: every later item of the kind there would count as worn.
  const teach = !isJewel(kind) && !p.keep && !(ctx.side != null && ctx.side < 0) && (isFlask(kind) || !['grid', 'low'].includes(areaOf(character && character.points, ctx.point, ctx.side)));
  const r = ch.moveTo(character, place, item, { at: ctx.now, source: 'capture', point: teach ? ctx.point : null, stay: p.stay });
  for (const x of r.changes) x.label = nameIn(c, x.slot);
  c.spots = Object.assign({}, c.spots, { [place]: { point: ctx.point || null, at: ctx.now } });
  if (isHand(place)) c.shown = groupOf(place, c.own);
  if (!c.slots.includes(place)) {
    if (r.change) c.also[place] = ctx.now;
    return out(nameIn(c, place) + ': ' + item.name + (r.change && r.change.from ? ' in place of ' + r.change.from + '.' : '. It was read before.'), { say: item.name + (r.change && r.change.from ? '. In place of ' + r.change.from + '.' : '. It was read before.'), character: r.character, saved: place, change: r.change });
  }
  c.read[place] = ctx.now;
  // A weapon place that is read again took the item of the other set: that set is asked for again.
  if (c.redo && c.redo[place]) { if (isHand(place) && r.change && r.change.also) delete c.read[r.change.also.slot]; c.redo = Object.assign({}, c.redo, { [place]: false }); }
  if (r.change) c.changes = c.changes.filter((x) => x.slot !== place).concat(r.change);
  const next = nextSlot(c), count = readCount(c) + ' of ' + c.slots.length + '.', hint = setHint(c), more = p.more ? ' The guide has more of them: hover the next one.' : '';
  return out(nameIn(c, place) + ': ' + item.name + '. ' + count + more + (next ? ' Next: ' + low(stepName(c, next)) + '.' : ''), { say: (isJewel(kind) ? item.name + '. ' : '') + count + more + (hint ? ' ' + hint : next ? ' Next: ' + stepName(c, next) + '.' : ''), step: !!hint, character: r.character, saved: place, change: r.change });
}
// The answer to the question for the weapon set: the item is saved in this place, and its set counts as the one on the screen. The same result as onCopy(),
// null when the question has no such place.
function chooseSet(cap, character, place, now) {
  const q = cap.choose;
  return q && q.places.includes(place) ? onCopy(Object.assign({}, cap, { shown: groupOf(place, cap.own), choose: null }), character, q.item, Object.assign({}, q.ctx, { now, put: place })) : null;
}
// The question that is open: { text, name, places: [{ slot, label, set }] } by the number of the set, or null.
const questionOf = (cap) => (cap && cap.choose && cap.sets ? { text: WHICH_SET, name: cap.choose.item.name, places: cap.choose.places.map((slot) => ({ slot, label: nameIn(cap, slot), set: cap.sets[{ 1: 'other', 3: 'third' }[groupOf(slot, cap.own)] || 'main'] })).sort((a, b) => a.set - b.set) } : null);
// The place of a copy made while the page with the worn items is open and no capture runs: { place, ask }. place null: an ordinary copy. ask: the place
// a second copy saves it in. The same ctx as placeIn(), with { level, asked: { text, place, at } }: the ask of the copy before.
// choose: [places], with the pointer over the worn items and a new item that fits both weapon sets: the player says which one.
function wornPlace(character, item, ctx) {
  const kind = ch.slotKind(item, ctx.build, ctx.phase), all = kind ? hereOf(item, ctx.build, character, ctx.phase) : [], is = (place) => ({ place: place || null, ask: null }), hands = all.length > 0 && isHand(all[0]), group = (p) => groupOf(p, ownIn(ctx));
  if (!all.length || item.note || item.unidentified) return is(null);
  const own = (character && character.points) || {}, points = hands ? bothSets(own) : own, slots = (character && character.slots) || {}, same = all.find((p) => ch.sameItem(ch.itemOf(slots[p]), item)) || null;
  const here = hands && all.some((p) => group(p) !== 2) ? all.filter((p) => group(p) !== 2) : all; // the Squire is on another screen
  if (isJewel(kind)) return is(same);
  const on = slotAt(points, ctx.point, kind, here), area = areaOf(points, ctx.point, ctx.side);
  if (holdsCharges(kind, item)) return is(on || same || ch.placeFor(character, kind, item, justSeen(slots, kind, ctx.now))); // it is in the belt
  if (!on && (onStash(kind, item, ctx.side) || area === 'grid' || area === 'low')) return is(null);
  if (same) return is(hands ? same : on || same);
  if (hands && group(here[0]) === 2) return is(null);
  if (hands && new Set(here.map(group)).size > 1) return Object.assign(is(null), on || area === 'gear' ? { choose: here } : null);
  // Over the worn items, with no saved place of the slot: the one slot of the kind, or the empty one.
  const place = on || (area === 'gear' && !here.every((p) => points[p]) ? (here.length === 1 ? here[0] : here.find((p) => !slots[p])) : null) || null, a = ctx.asked;
  if (ctx.loot && ctx.level && item.req && item.req.level > ctx.level) return is(null); // a drop above the level of the character
  return !place || !ctx.loot || (a && a.text === item.raw && a.place === place && ctx.now - a.at <= ASK_MS) ? is(place) : { place: null, ask: place };
}
// Skip and Read again. The message of the last copy named another next slot: the new one takes its place.
function told(cap, slot, what) { const next = nextSlot(cap); return Object.assign(cap, { message: nameIn(cap, slot) + what + (next ? ' Next: ' + low(stepName(cap, next)) + '.' : '') }); }
function skipSlot(cap, slot) { return told(Object.assign({}, cap, { skipped: Object.assign({}, cap.skipped, { [slot]: true }) }), slot, ': skipped.'); }
function rereadSlot(cap, slot) { const read = Object.assign({}, cap.read), skipped = Object.assign({}, cap.skipped); delete read[slot]; delete skipped[slot]; return told(Object.assign({}, cap, { read, skipped, redo: Object.assign({}, cap.redo, { [slot]: true }) }), slot, ': read again.'); }
// A capture of one place, or null when the capture has no such place.
function oneSlot(cap, slot) { return cap.slots.includes(slot) ? Object.assign({}, cap, { left: cap.left.concat(cap.slots.filter((s) => s !== slot)), slots: [slot] }) : null; }
const changeText = (x) => x.label + ': ' + (x.from ? x.from + ' to ' + x.to : x.to);
// End of a capture: { character, lines, saved, open }. lines: how many items were saved and how many slots are open. open: their labels.
function endCapture(cap, character, now) {
  const n = readCount(cap) + Object.keys(cap.also || {}).length, open = cap.slots.filter((s) => !cap.read[s]);
  return { saved: n, open: open.map((s) => nameIn(cap, s)), character: n ? Object.assign({}, character, { capturedAt: now }) : character, lines: [n ? n + ' saved' + (open.length ? ', ' + open.length + ' open' : '') + '.' : 'Nothing saved.'] };
}
// Data for the page while a capture runs.
function captureView(cap, character) {
  if (!cap) return null;
  const next = nextSlot(cap), needed = cap.slots.some((s) => !OPTIONAL.has(s)); // a capture for charms or jewels only has no slot it can end without
  return {
    read: readCount(cap), of: cap.slots.length, next, nextLabel: next ? stepName(cap, next) : null, message: cap.message,
    hint: next && isJewel(ch.kindOf(next)) ? 'Open the passive tree.' : setHint(cap), question: questionOf(cap),
    complete: cap.slots.every((s) => cap.read[s] || (needed && OPTIONAL.has(s)) || cap.skipped[s]),
    slots: cap.slots.map((slot) => {
      const r = character && character.slots[slot];
      return { slot, label: nameIn(cap, slot), state: cap.read[slot] ? 'read' : cap.skipped[slot] ? 'skipped' : slot === next ? 'next' : 'open', name: r ? r.name : null, optional: OPTIONAL.has(slot) };
    })
  };
}

// ---------- ordinary copies ----------
// track: what the rules need from earlier copies. It lives in memory. A replay of the item log rebuilds it.
//   recent: [{ at, kind, item, fit, proof, on, off, places }]   on: the slot place the pointer was on. off: true when the places of
//           this kind are known and the pointer was on none of them. places: the places the item can be worn in. both: a weapon or off-hand of both weapon
//           sets, or one of the Squire: no rule can tell its place.
//   seen:   [{ item, at, note, noted, own }]            noted: time of the first copy with a sale note. own: the user sells it.
const newTrack = () => ({ recent: [], seen: [] });
const runeText = (it) => (it.mods || []).filter((m) => m.rune).map((m) => m.text).sort().join('\n');
const ITEM = (it) => it.itemClass + '|' + it.name + '|' + it.itemLevel;
const placesIn = (r, character) => r.places || ch.placesOf(r.kind, character || {});

const NOTE_GONE = 'the sale note is gone';
// What the track keeps of an item. before: what it kept at the copy before this one, or null.
function seenOf(item, before, now) {
  const s = { item, at: now, note: item.note || null, noted: before ? before.noted || null : null, own: !!(before && before.own) };
  if (item.note && before && !before.note) s.own = true; // the user had it, then put a price on it
  if (item.note && !s.noted) s.noted = now;
  if (!item.note && s.noted && now - s.noted > BUY_MS) s.own = true;
  return s;
}
// Why an item counts as bought or improved at this copy, or ''. before: the copy of the same item before this one.
function proofOf(item, before) {
  if (item.note || (before && before.own)) return '';
  if (!before) return item.qualityType && item.quality > 0 ? 'new with catalyst quality' : '';
  if (before.note) return NOTE_GONE;
  if (item.quality > before.item.quality) return 'quality ' + before.item.quality + '% to ' + item.quality + '%';
  if (item.sockets > before.item.sockets) return 'sockets ' + before.item.sockets + ' to ' + item.sockets;
  if (runeText(item) !== runeText(before.item)) return 'other runes';
  return '';
}
// The chain of copies that ends with the last one: under 12 s between two copies, each of an item that can be worn.
function chainOf(recent) {
  const out = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const r = recent[i];
    if (!r.fit || (out.length && out[0].at - r.at > GAP_MS)) break;
    out.unshift(r);
  }
  // The saved places fit the screen when one copy was on a place. Copies off the places are then other items.
  return out.some((r) => r.on) ? out.filter((r) => !r.off) : out;
}
// The end of the chain a pass over the worn slots can hold: no slot has more items than places.
function runOf(chain, character) {
  const out = [];
  for (let i = chain.length - 1; i >= 0; i--) {
    const r = chain[i];
    if (!out.some((x) => ch.sameItem(x.item, r.item)) && distinct(out.filter((x) => x.kind === r.kind)).length >= placesIn(r, character).length) break;
    out.unshift(r);
  }
  return out;
}
const distinct = (list) => list.filter((r, i) => !list.slice(i + 1).some((x) => ch.sameItem(x.item, r.item))); // the last copy of each item
const isFlask = (kind) => kind === 'charm' || kind === 'life' || kind === 'mana';

// The rule that shows a copied item is worn. recent ends with this copy.
// Returns { rule, saves: [{ slot, item, at }], proof, ask } or null. ask: this copy is not among the saves. ctx: { point, live }.
function detectWorn(recent, character, ctx) {
  const now = recent[recent.length - 1];
  if (!now || !now.fit) return null;
  const { kind, item, at } = now, slots = (character && character.slots) || {};
  const at0 = (places) => places.filter((p) => slots[p]).map((p) => ({ slot: p, item: ch.itemOf(slots[p]) })), worn = (k) => at0(ofKind(k)), here = placesIn(now, character), both = !!now.both;
  const ofKind = (k) => [...new Set(recent.filter((r) => r.kind === k).flatMap((r) => placesIn(r, character)))];
  const mine = at0(here).find((w) => ch.sameItem(w.item, item));
  const saved = Object.keys(slots).filter((k) => !isFlask(ch.kindOf(k)) && !isJewel(ch.kindOf(k))).length;
  if (isJewel(kind)) return mine ? { rule: 'refresh', saves: [{ slot: mine.slot, item, at }] } : null;

  if (ctx && ctx.place) return { rule: 'pointer', saves: [{ slot: ctx.place, item, at }] };
  const own = character && character.points, points = isHand(here[0]) ? bothSets(own) : own, look = both ? (mine ? [mine.slot] : []) : here, at1 = (mine || !(ctx && ctx.loot) ? placeAt(points, ctx && ctx.point, kind, look) : null) || (mine && slotAt(points, ctx && ctx.point, kind, look) === mine.slot ? mine.slot : null);
  if (at1) return { rule: 'pointer', saves: [{ slot: at1, item, at }] };
  if (isFlask(kind) && item.charges && item.charges.now > 0) {
    const slot = mine ? mine.slot : ch.placeFor(character, kind, item, justSeen(slots, kind, at));
    return slot ? { rule: 'charges', saves: [{ slot, item, at }] } : null;
  }

  const chain = chainOf(recent.filter((r) => !isJewel(r.kind))), run = runOf(chain, character), saves = [];
  // Slots with more items than places in the chain. Which of them is worn is not known.
  const crowded = (k) => distinct(chain.filter((r) => r.kind === k)).length > ofKind(k).length;
  const kinds = new Set(run.map((r) => r.kind)), count = [...kinds].filter((k) => !isFlask(k) && !/^weapon(?:3|Extra)$/.test(k) && !crowded(k)).length;
  const known = distinct(run).filter((r) => !isFlask(r.kind) && worn(r.kind).some((w) => ch.sameItem(w.item, r.item))).length;
  const need = known >= 2 ? PASS_KINDS : known === 1 || saved < PASS_KINDS ? PASS_KINDS_NEW : Infinity;
  if (count >= need) {
    for (const k of kinds) {
      const got = distinct(run.filter((r) => r.kind === k)), places = ofKind(k);
      const left = [], free = new Set(places);
      for (const r of got) { const w = worn(k).find((x) => free.has(x.slot) && ch.sameItem(x.item, r.item)); if (w) { free.delete(w.slot); saves.push({ slot: w.slot, item: r.item, at: r.at }); } else left.push(r); }
      // A new ring or charm with other places not seen in the run: the place is known only when it is empty or when
      // the run holds as many pieces as there are places.
      for (const r of left) {
        if (crowded(k)) {
          // The run began with another item of this slot. The piece saved before the run comes back.
          const p = (character.changes || []).filter((x) => x.source === 'pass' && x.at >= chain[0].at && free.has(x.slot) && ch.sameItem(ch.itemOf(x.before), r.item)).map((x) => x.slot)[0];
          if (p) { free.delete(p); saves.push({ slot: p, item: r.item, at: r.at }); }
          continue;
        }
        if (/^weapon(?:3|Extra)$/.test(k) || r.both || places.some((x) => ch.isRefused(character, x, r.item, r.at))) continue; // a new weapon of the other set is saved by the pointer, a capture or the button
        const p = [...free].find((x) => !slots[x] && placesIn(r, character).includes(x)) || (free.size <= left.length ? [...free].find((x) => placesIn(r, character).includes(x)) : null);
        if (p) { free.delete(p); saves.push({ slot: p, item: r.item, at: r.at }); }
      }
    }
    if (saves.some((s) => ch.sameItem(s.item, item))) return { rule: 'pass', saves };
  }
  if (mine) {
    // The worn item copied right after a bought or improved one of the same slot: the two were compared.
    const other = !(ctx && ctx.live) && places1(kind, character) && lastProof(recent, character, kind, at, item);
    if (other) return { rule: 'swap', saves: [{ slot: mine.slot, item: other.item, at: other.at }], proof: other.proof };
    return { rule: 'refresh', saves: [{ slot: mine.slot, item, at }] };
  }
  if (now.proof && places1(kind, character) && !(ctx && ctx.live)) {
    const w = worn(kind)[0];
    if (w && !ch.isRefused(character, w.slot, item, at) && compared(recent, item, w.item)) return { rule: 'swap', saves: [{ slot: w.slot, item, at }], proof: now.proof };
  }
  return saves.length ? { rule: 'pass', saves, ask: true } : null;
}
const places1 = (kind, character) => ch.placesOf(kind, character || {}).length === 1;
// Charm places seen within the last minute stay when a new charm needs a place.
const justSeen = (slots, kind, at) => ch.placesOf(kind).filter((p) => slots[p] && slots[p].at && at - slots[p].at < COMPARE_MS);
// The bought or improved item of this slot copied before the worn one. The end of a sale note counts only when that
// copy comes last.
function lastProof(recent, character, kind, at, item) {
  for (let i = recent.length - 2; i >= 0 && at - recent[i].at <= COMPARE_MS; i--) {
    const r = recent[i];
    if (r.kind === kind && r.fit && r.proof && r.proof !== NOTE_GONE && !ch.sameItem(r.item, item) && !ch.isRefused(character, kind, r.item, r.at)) return r;
  }
  return null;
}
// True when the two items were copied within COMPARE_MS of each other, in any order.
function compared(recent, a, b) {
  const A = recent.filter((r) => ch.sameItem(r.item, a)), B = recent.filter((r) => ch.sameItem(r.item, b));
  return A.some((x) => B.some((y) => Math.abs(x.at - y.at) <= COMPARE_MS));
}

// One ordinary copy. ctx: { now, point, side, build, phase, level, live, loot, place }. place: the slot wornPlace() found. Returns
//   { track, character, rule, saved: [slot], changes: [change], proof, kind, ask }
// ask is true when no rule fits and the item has a slot: the card then shows "Wearing this".
function onItem(track, character, item, ctx) {
  const t = { recent: track.recent.slice(-KEEP), seen: track.seen.slice(-KEEP_SEEN) };
  const kind = ch.slotKind(item, ctx.build, ctx.phase);
  const res = { track: t, character: character || ch.newCharacter(), rule: null, saved: [], changes: [], proof: '', kind, ask: false };
  // The Squire is not on the screen of the worn items: its places count only for the weapon that is saved there.
  const fits = !kind ? [] : isHand(kind) ? ch.placesFor(item, ctx.build, res.character, ctx.phase) : ch.placesOf(kind, res.character), group = (p) => groupOf(p, ownIn(ctx)), own0 = fits.filter((p) => isHand(p) && group(p) === 2 && ch.sameItem(ch.itemOf(res.character.slots[p]), item));
  const places = own0.length ? own0 : isHand(kind) && fits.some((p) => group(p) !== 2) ? fits.filter((p) => group(p) !== 2) : fits, both = isHand(kind) && (new Set(places.map(group)).size > 1 || (places.length > 0 && group(places[0]) === 2)), textOf = (x) => changeText(isHand(x.slot) ? Object.assign({}, x, { label: ch.labelOf(x.slot, ctx.build, ctx.phase) }) : x);
  const fit = !!ctx.place || (!!kind && places.length > 0 && !item.note && !item.unidentified && !(ctx.level && item.req && item.req.level > ctx.level) && !onStash(kind, item, ctx.side));
  const i = kind ? t.seen.map((s) => ITEM(s.item) === ITEM(item) && ch.sameItem(s.item, item)).lastIndexOf(true) : -1;
  const before = i >= 0 ? t.seen[i] : null;
  const mark = kind ? seenOf(item, before, ctx.now) : null;
  const own = res.character.points || {}, points = kind && isHand(kind) ? bothSets(own) : own, on = kind ? placeAt(points, ctx.point, kind, places) : null;
  const off = !!kind && !on && !!ctx.point && places.every((p) => points[p]);
  t.recent.push({ at: ctx.now, kind, item, fit, proof: fit && !mark.own ? proofOf(item, before) : '', on, off, places, both });
  if (!kind) return res;
  if (i >= 0) t.seen.splice(i, 1);
  t.seen.push(mark);
  if (item.note) {
    const p = places.find((x) => ch.sameItem(ch.itemOf(res.character.slots[x]), item));
    if (!p) return res;
    res.rule = 'note';
    const rec = res.character.slots[p];
    // A likely item with a sale note was a wrong guess: the item before it comes back.
    if (rec.source === 'swap' && !rec.sure) {
      const u = ch.undo(res.character, p, ctx.now), was = u.change && u.change.before;
      if (was) {
        const x = { at: ctx.now, slot: p, label: ch.LABEL[p], from: item.name, to: was.name, source: 'note', sure: true };
        res.character = u.character; res.saved.push(p); res.changes.push(Object.assign({ text: textOf(x) }, x));
        return res;
      }
    }
    res.character = ch.markSale(res.character, p, ctx.now, item.note);
    return res;
  }
  const hit = detectWorn(t.recent, res.character, ctx);
  if (!hit) { res.ask = fit; return res; }
  res.rule = hit.rule; res.proof = hit.proof || ''; res.ask = !!hit.ask && fit;
  for (const s of hit.saves) {
    const point = ctx.place && !isJewel(kind) && !(ctx.side < 0) && !points[s.slot] && !(isHand(s.slot) && group(s.slot) === 2) ? ctx.point : null; // the gear page: the first copy teaches the place
    const r = ch.moveTo(res.character, s.slot, s.item, { at: s.at, source: hit.rule, sure: hit.rule !== 'swap', keep: hit.rule === 'refresh', point });
    res.character = r.character; res.saved.push(s.slot);
    for (const x of r.changes) res.changes.push(Object.assign({ text: textOf(x) }, x));
  }
  return res;
}

// ---------- replay of the item log ----------
// Entries of capture\items.log: [{ at, text }]. A repeated copy is logged with no text: it gets the text before it.
function readLog(text) {
  const out = []; let last = '';
  const parts = String(text || '').replace(/\r/g, '').split(/^===== (?=\d{4}-\d\d-\d\dT)/m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf('\n'), head = nl < 0 ? p : p.slice(0, nl), body = nl < 0 ? '' : p.slice(nl + 1).trim();
    const at = Date.parse(head.slice(0, 24));
    if (body) last = body;
    if (Number.isFinite(at) && last) out.push({ at, text: last });
  }
  return out;
}
// Runs the rules over logged copies. ctx: { build, level, since }. Entries before since only fill the track.
// Returns { track, character, events: [{ at, rule, saved, changes, name }] }.
function replay(entries, character, ctx) {
  let track = newTrack(), c = character || ch.newCharacter(); const events = [];
  for (const e of entries) {
    const item = eng.parseItem(e.text);
    if (!item) continue;
    const r = onItem(track, c, item, { now: e.at, point: e.point || null, build: ctx.build, level: ctx.level });
    track = r.track;
    if (ctx.since && e.at < ctx.since) continue;
    c = r.character;
    if (r.rule) events.push({ at: e.at, rule: r.rule, saved: r.saved, changes: r.changes, proof: r.proof, name: item.name });
  }
  return { track, character: c, events };
}
// The first record of a character: the log is replayed, then a slot the log does not show takes the older saved item.
// o: { equipped, logText, build, level }. Returns { character, track, lines }. lines name the slots that differ from
// the older saved gear.
function firstRecord(o) {
  const old = ch.fromEquipped(o.equipped);
  const r = o.logText ? replay(readLog(o.logText), null, o) : { character: ch.newCharacter(), track: newTrack() };
  const c = ch.fromEquipped(o.equipped, r.character), lines = [];
  for (const slot of ch.slotsFor(o.build, c)) {
    const a = ch.itemOf(old.slots[slot]), b = ch.itemOf(c.slots[slot]);
    if (!b || ch.placesOf(ch.kindOf(slot)).some((p) => ch.sameItem(ch.itemOf(old.slots[p]), b))) continue;
    lines.push(changeText({ label: ch.LABEL[slot], from: a ? a.name : null, to: b.name }));
  }
  c.changes = [];
  return { character: c, track: r.track, lines };
}

module.exports = { firstRecord, newCapture, sameSlots, placeIn, onCopy, chooseSet, oneSlot, wornPlace, slotAt, gridTop, skipSlot, rereadSlot, endCapture, captureView, changeText, newTrack, detectWorn, onItem, pointOf, sideOf, placeAt, readLog, replay, proofOf, GAP_MS, COMPARE_MS };
