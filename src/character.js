'use strict';
// The worn items of one character. Pure functions: a record goes in, a new record comes out.
//
// character = {
//   v: 1,
//   slots:    { weapon: rec, ring1: rec, ... },   a slot with nothing saved has no entry
//   points:   { weapon: { x, y }, ... },          where the pointer was on the slot (wornCapture.pointOf)
//   settings: { weaponApsMin },                   only what differs from the default
//   changes:  [{ at, slot, from, to, source, before, point, also }],  newest first, for the change list and Undo
//             also = { slot, before }: the other place of a ring or charm that moved. Undo restores both places.
//             point: the place of the pointer before this change, there when the change saved a new one. null: none.
//   jewels:   { ids, gone, more },                the jewel sockets taken in the passive tree (setSockets). gone: time of the
//             last refund of one. The first ids.length places of the kind jewel are in use. No text names the socket of a jewel.
//             more: further places for jewels of the guide whose socket is in none of its passive lists (guideParts.unlistedJewels). Absent for none.
//   hands     [places],                           the places of EXTRA the stage uses (setHands): a second weapon, the other weapon set, a third ring, the Squire.
//             Without it such a place is in use when it holds an item.
//   refused:  [{ slot, rec, at }],   items the user took out with Undo or replaced with the button. The swap and pass
//             rules do not save them again from copies up to that time.
//   capturedAt                                    end of the last guided capture
// }
// rec = { raw, name, base, rarity, itemClass, at, source, sure, sale }
//   at      time of the last copy that showed the item worn, or null when it is not known
//   source  'capture' guided capture, 'pass' a run over the worn slots, 'pointer' pointer on the slot, 'charges' a
//           charm or flask with charges, 'swap' compared with the worn item and then bought or improved,
//           'button' the user said so, 'saved' from before this record
//   sure    false for 'swap': likely. A pass, a capture, the pointer or the button makes it sure.
//   sale    { at, note } when the item was seen with a sale note after it was saved
const eng = require('./engine');
const ledger = require('./ledger');
const stageGear = require('./stageGear');
const { WEAPON_CLASS } = require('./itemText');

// weapon2: a second weapon of the main set. In the game it is in the off-hand slot, so it takes the place of a shield. weapon3, weapon4 and offhand3
// have one kind, 'weapon3': the weapons and the off-hand of the other weapon set. ring3: a third ring, for a guide that has one. weaponExtra and
// offhandExtra: the weapons of the Squire. phase in the functions below: the stage of the character. It says which hands there are and which classes they
// hold (stageGear.handsAt). Without it, and for a stage without a list of items, every stage of the build counts.
const SLOTS = [
  ['weapon', 'Weapon'], ['weapon2', 'Second weapon'], ['offhand', 'Off-hand'], ['helmet', 'Helmet'], ['body', 'Body armour'], ['gloves', 'Gloves'], ['boots', 'Boots'], ['belt', 'Belt'], ['amulet', 'Amulet'],
  ['ring1', 'Ring 1'], ['ring2', 'Ring 2'], ['ring3', 'Ring 3'], ['charm1', 'Charm 1'], ['charm2', 'Charm 2'], ['charm3', 'Charm 3'], ['life', 'Life flask'], ['mana', 'Mana flask'],
  ['quiver', 'Quiver']
].concat(['weapon3', 'weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b', 'weaponExtra', 'offhandExtra'].map((k) => [k, eng.SLOT_LABEL[k]]), Array.from({ length: 12 }, (_, i) => ['jewel' + (i + 1), 'Jewel ' + (i + 1)]));
const LABEL = Object.fromEntries(SLOTS);
const PLACES = { ring: ['ring1', 'ring2'], charm: ['charm1', 'charm2', 'charm3'], jewel: SLOTS.map(([k]) => k).filter((k) => /^jewel/.test(k)) };
const EXTRA = { weapon: ['weapon2'], ring: ['ring3'], weapon3: ['weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b'], weaponExtra: ['offhandExtra'] }, KIND = { weapon2: 'weapon', weapon4: 'weapon3', offhand3: 'weapon3', weapon3b: 'weapon3', weapon4b: 'weapon3', offhand3b: 'weapon3', offhandExtra: 'weaponExtra' };
const FURTHER = new Set(['weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b']); // the places of the other weapon sets with no entry of their own in toEquipped()
const SQUIRE = ['weaponExtra', 'offhandExtra'], IS_EXTRA = new Set(Object.values(EXTRA).flat().concat(SQUIRE)), HANDS = ['weapon', 'weapon2', 'offhand', 'quiver', 'weapon3', 'weapon4', 'offhand3', 'weapon3b', 'weapon4b', 'offhand3b'].concat(SQUIRE);
const uses = (character, place) => !!character && (character.hands ? character.hands.includes(place) : !!(character.slots || {})[place]);
const socketsOf = (character) => ((character && character.jewels && character.jewels.ids) || []).length;
// The places of a kind. With a character the jewel places are the ones with a socket in its tree and the further ones of the guide, and a kind of weapons or rings has the further places
// the character uses.
const placesOf = (kind, character) => (kind === 'jewel' && character ? PLACES.jewel.slice(0, socketsOf(character) + (((character.jewels || {}).more) || 0)) : EXTRA[kind] ? (PLACES[kind] || [kind]).concat(EXTRA[kind].filter((p) => uses(character, p))) : PLACES[kind] || (LABEL[kind] ? [kind] : []));
// A jewel place with no taken socket (more).
const isFurther = (slot, character) => PLACES.jewel.indexOf(slot) >= socketsOf(character);
const kindOf = (slot) => KIND[slot] || String(slot).replace(/^(ring|charm|jewel)\d+$/, '$1');
const FLASK_KIND = { Charms: 'charm', 'Life Flasks': 'life', 'Mana Flasks': 'mana' };
const OLD_MS = 3 * 24 * 3600 * 1000; // a piece this much older than the newest one is marked old
const MAX_CHANGES = 20;
const MAX_REFUSED = 10;
const { APS_MIN } = ledger;          // attacks per second a Two Hand Sword needs, unless the build or the user sets another

// ---------- slots ----------
// The slots a build uses, in the order the guided capture asks for them. A second weapon and the slots of another weapon set are there only for a
// build that has them (engine.handsOf), a third ring only for a guide with a third ring. With a stage its items count: the off-hand of a stage that names
// none is the one of the build when the stage has one weapon set.
function slotsFor(build, character, phase) {
  const H = eng.handsOf(build), quiver = H.off.includes('Quivers'), at = (phase && stageGear.itemsOf(phase) && stageGear.handsAt(build, phase)) || [], hands = at.map((h) => h.save), sets = new Set(at.map((h) => h.set)).size, team = phase ? stageGear.companionHands(build, phase).map((h) => h.place) : [];
  const has = { offhand: H.off.some((c) => c !== 'Quivers'), quiver, weapon2: H.second.length > 0, weapon3: H.otherMain.length > 0, weapon4: H.otherSecond.length > 0, offhand3: H.otherOff.length > 0, weapon3b: false, weapon4b: false, offhand3b: false, weaponExtra: false, offhandExtra: false,
    ring3: (phase && stageGear.itemsOf(phase) ? [phase] : (build && build.phases) || []).some((ph) => ph && (ph.items || []).some((x) => x.slot === 'ring3')) };
  if (hands.length) for (const side of [['weapon2', 'offhand', 'quiver'], ['weapon3', 'weapon4', 'offhand3'], ['weapon3b', 'weapon4b', 'offhand3b']]) if (side[0] !== 'weapon2' || sets > 1 || side.some((k) => hands.includes(k))) for (const k of side) has[k] = hands.includes(k);
  if (hands.includes('weapon') && !hands.includes('weapon2')) has.weapon2 = false;
  for (const k of team) has[k] = true;
  return SLOTS.map(([k]) => k).filter((k) => (k in has ? has[k] : kindOf(k) === 'jewel' ? placesOf('jewel', character || {}).includes(k) : true));
}
// The name of a place at a stage: "Weapon of set 2" for a guide with two weapon sets.
const labelOf = (slot, build, phase) => (HANDS.includes(slot) && build ? stageGear.labelAt(build, phase, slot) : LABEL[slot] || slot);
// Keeps the further places of the build in the record. Returns the record itself when nothing changed.
function setHands(character, build, phase) {
  const next = slotsFor(build, character, phase).filter((k) => IS_EXTRA.has(k)), old = (character && character.hands) || [];
  if (next.join() === old.join()) return character;
  return Object.assign(copyOf(character), { hands: next });
}
// A weapon or off-hand saved in a place that is none for its class in this stage goes to the first free place that is one. Older versions had one place for each
// class. item: this one alone. Returns the record itself when nothing changed.
function fitHands(character, build, phase, item) {
  let c = character;
  for (const k of stageGear.itemsOf(phase) ? HANDS : []) {
    const it = itemOf(((c && c.slots) || {})[k]), fit = it && (!item || sameItem(it, item)) ? atStage(it, build, phase).filter((p) => HANDS.includes(p)) : [], to = fit.includes(k) ? null : fit.find((p) => !c.slots[p]);
    if (!to) continue;
    c = copyOf(c);
    c.slots[to] = c.slots[k];
    delete c.slots[k];
  }
  return c;
}
// The places an item of this class can be worn in, the usual one first: a second sword has weapon and weapon2, the shield of the other set offhand3. With a
// stage the hands that hold the class there: a staff in both weapon sets has weapon and weapon3. A class the stage does not have goes by its role in the build.
// A weapon a companion can hold has the places of the companion too, behind the others.
const atStage = (item, build, phase) => (phase && item && !FLASK_KIND[item.itemClass] ? stageGear.placesForClass(build, phase, item.itemClass) : []);
function placesFor(item, build, character, phase) {
  const here = atStage(item, build, phase);
  if (here.length && stageGear.itemsOf(phase)) return here;
  const all = [...new Set(roleIn(item, build, character).concat(here))];
  return all.length || !phase || !(phase.min < CAMPAIGN) ? all : anyHand(item && item.itemClass);
}
// In the campaign a character wears what drops: a weapon or off-hand of another class than the guide has a place too.
const CAMPAIGN = 65;
const anyHand = (c) => (WEAPON_CLASS.test(c || '') ? ['weapon'] : OFF_CLASS.test(c || '') ? ['offhand'] : []);
const OFF_CLASS = /Shields$|^(?:Targes|Bucklers|Foci)$/;
function roleIn(item, build, character) {
  const kind = slotKind(item, build), H = eng.handsOf(build), c = item && item.itemClass;
  if (kind === 'weapon') return ['weapon'].concat(H.second.includes(c) ? 'weapon2' : []);
  if (kind === 'weapon3') { const l = [].concat(H.otherMain.includes(c) ? 'weapon3' : [], H.otherSecond.includes(c) ? 'weapon4' : [], H.otherOff.includes(c) || (/Shields$|^Targes$/.test(c) && H.otherOff.some((x) => /Shields$|^Targes$/.test(x))) ? 'offhand3' : []); return l.length ? l : ['weapon3']; }
  return kind ? placesOf(kind, character) : [];
}
// The kind of slot an item goes in ('ring', 'charm', 'weapon', ...), or null when the build has no slot for it.
function slotKind(item, build, phase) {
  if (!item) return null;
  if (FLASK_KIND[item.itemClass]) return FLASK_KIND[item.itemClass];
  if (phase) { const here = placesFor(item, build, null, phase)[0]; return here ? kindOf(here) : null; }
  const s = eng.slotFor(item, Object.assign({ weaponClasses: {} }, build));
  return s && LABEL[s] ? s : PLACES[s] ? s : null;
}

// ---------- the same item ----------
// Runes, quality and enchants can change on an item. A rare item keeps its name, base and item level. A unique or
// magic item has a common name, so its own lines have to match too. The plain text (copied with no Alt) names no base
// for a magic item and reads the flavour text of a unique as lines: the base of a magic item is not compared, and with
// a plain text only the lines with a known stat are. Nothing on a jewel changes and its names repeat: the lines of a rare one have to
// match too. Two jewels with the same text count as one.
const ownLines = (it, known) => (it.mods || []).filter((m) => !m.socketed && !m.implicit && (!known || (m.stats || []).length)).map((m) => m.shownText || m.text).sort().join('\n');
function sameItem(a, b) {
  if (!a || !b) return false;
  if (a.raw && a.raw === b.raw) return true;
  if (a.itemClass !== b.itemClass || a.name !== b.name || a.itemLevel !== b.itemLevel || a.rarity !== b.rarity) return false;
  if (a.rarity !== 'Magic' && a.base !== b.base) return false;
  const known = !a.advanced || !b.advanced;
  return a.rarity === 'Rare' && a.itemClass !== 'Jewels' ? true : ownLines(a, known) === ownLines(b, known);
}

// ---------- records ----------
const parsed = new Map(); // item text -> parsed item
function itemOf(rec) {
  if (!rec) return null;
  if (typeof rec.raw !== 'string') return rec.item || null;
  if (!parsed.has(rec.raw)) { if (parsed.size > 300) parsed.clear(); parsed.set(rec.raw, eng.parseItem(rec.raw)); }
  return parsed.get(rec.raw) || rec.item || null;
}
const newCharacter = () => ({ v: 1, slots: {}, points: {}, settings: {}, changes: [], refused: [], jewels: { ids: [], gone: null }, capturedAt: null });
const copyOf = (c) => {
  const s = c || newCharacter();
  return Object.assign(newCharacter(), s, { slots: Object.assign({}, s.slots), points: Object.assign({}, s.points), settings: Object.assign({}, s.settings), changes: (s.changes || []).slice(), refused: (s.refused || []).slice() });
};
// A saved record with every field in its shape. Parts that can not be read are left out: a damaged file, or a record of
// another version.
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isItem = (x) => isObj(x) && !!x.name && (x.itemClass === undefined || typeof x.itemClass === 'string') && (x.mods === undefined || (Array.isArray(x.mods) && x.mods.every(isObj)));
function clean(saved) {
  const s = isObj(saved) ? saved : {}, c = newCharacter(), list = (v) => (Array.isArray(v) ? v : []).filter((x) => isObj(x) && LABEL[x.slot]);
  const isRec = (r) => isObj(r) && !!r.name && (isItem(r.item) || (typeof r.raw === 'string' && !!eng.parseItem(r.raw)));
  for (const k of Object.keys(LABEL)) {
    if (isObj(s.slots) && isRec(s.slots[k])) c.slots[k] = s.slots[k];
    if (isObj(s.points) && isObj(s.points[k])) c.points[k] = s.points[k];
  }
  if (isObj(s.settings)) c.settings = s.settings;
  if (Array.isArray(s.hands)) c.hands = s.hands.filter((k) => IS_EXTRA.has(k));
  c.changes = list(s.changes).map((x) => Object.assign({}, x, { before: isRec(x.before) ? x.before : null })).slice(0, MAX_CHANGES);
  c.refused = list(s.refused).filter((x) => isRec(x.rec)).slice(0, MAX_REFUSED);
  if (isObj(s.jewels) && Array.isArray(s.jewels.ids)) c.jewels = { ids: s.jewels.ids.filter(Number.isFinite).slice(0, PLACES.jewel.length), gone: s.jewels.gone || null, ...(s.jewels.more > 0 ? { more: Math.min(PLACES.jewel.length, Math.round(s.jewels.more)) } : null) };
  c.capturedAt = s.capturedAt || null;
  return c;
}
function recordOf(item, o) {
  const r = { raw: item.raw, name: item.name, base: item.base, rarity: item.rarity, itemClass: item.itemClass, at: o.at == null ? null : o.at, source: o.source || 'button', sure: o.sure !== false, sale: null };
  if (typeof item.raw !== 'string' || !eng.parseItem(item.raw)) r.item = item; // a text the parser does not read: the item is kept as it was
  return r;
}
// Saves an item in one slot. o: { at, source, sure, point }. Returns { character, change }: change is null when the
// slot already held the item. The point is kept for the pointer rule.
function setSlot(character, slot, item, o) {
  const c = copyOf(character), old = c.slots[slot] || null, was = itemOf(old);
  const same = sameItem(was, item);
  const rec = recordOf(item, o || {});
  // A second look at the same item keeps a sure record sure. o.keep: the source and the certainty stay as they were.
  if (same && old.sure) rec.sure = true;
  if (same && o && o.keep) { rec.source = old.source; rec.sure = old.sure; }
  c.slots[slot] = rec;
  // A jewel left in a place with no socket: it is in this one now.
  if (kindOf(slot) === 'jewel') for (const p of PLACES.jewel) if (p !== slot && !placesOf('jewel', c).includes(p) && sameItem(itemOf(c.slots[p]), item)) delete c.slots[p];
  if (!o || !o.keep) c.refused = c.refused.filter((x) => x.slot !== slot || !sameItem(itemOf(x.rec), item)); // shown worn again
  const place = c.points[slot] || null;
  if (o && o.point) c.points[slot] = o.point;
  let change = null;
  if (!same) {
    change = { at: rec.at, slot, label: LABEL[slot] || slot, from: was ? was.name : null, to: item.name, source: rec.source, sure: rec.sure, before: old };
    if (o && o.point) change.point = place;
    c.changes = [change].concat(c.changes).slice(0, MAX_CHANGES);
  }
  return { character: c, change };
}
// The place of the pointer goes back with the change that saved it: a wrong copy teaches no place.
const putPoint = (c, x) => { if (x && x.point !== undefined) { if (x.point) c.points[x.slot] = x.point; else delete c.points[x.slot]; } };
function clearSlot(character, slot) {
  const c = copyOf(character), x = c.changes.find((k) => k.slot === slot);
  if (x && c.slots[slot] && x.to === c.slots[slot].name && x.point !== undefined) { putPoint(c, x); c.changes = c.changes.map((k) => (k === x ? Object.assign({}, x, { point: undefined }) : k)); }
  delete c.slots[slot];
  return c;
}
// Saves an item in one place of its kind. An item that was in the other place moves: the piece that was in this place
// takes the place it left. One Undo restores both places. Returns { character, change, changes }.
// A weapon or off-hand can come from any hand of both sets. A piece of another class does not take its place then.
// o.stay: [places] whose item stays: an equal item there is another one.
function moveTo(character, slot, item, o) {
  const slots = (character && character.slots) || {}, near = placesOf(kindOf(slot), character), far = HANDS.includes(slot) ? HANDS.filter((p) => !near.includes(p)) : [], stay = (o && o.stay) || [];
  const from = near.concat(far).find((p) => p !== slot && !stay.includes(p) && sameItem(itemOf(slots[p]), item)), held = slots[slot] || null, here = held && far.includes(from) && held.itemClass !== item.itemClass ? null : held;
  const r = setSlot(character, slot, item, o);
  if (!from || !r.change) return { character: r.character, change: r.change, changes: r.change ? [r.change] : [] };
  const left = slots[from], c = r.character;
  r.change.also = { slot: from, before: left };
  if (!here) { delete c.slots[from]; return { character: c, change: r.change, changes: [r.change] }; }
  c.slots[from] = here;
  const back = { at: r.change.at, slot: from, label: LABEL[from], from: left.name, to: here.name, source: r.change.source, sure: r.change.sure, before: left, also: { slot, before: here } };
  c.changes = [r.change, back].concat(c.changes.slice(1)).slice(0, MAX_CHANGES);
  return { character: c, change: r.change, changes: [r.change, back] };
}
function refuse(c, slot, rec, at) { if (rec) c.refused = [{ slot, rec, at }].concat(c.refused).slice(0, MAX_REFUSED); }
// True when the user took this item out of the slot at or after the time of the copy.
const isRefused = (character, slot, item, at) => ((character && character.refused) || []).some((x) => x.slot === slot && at <= x.at && sameItem(itemOf(x.rec), item));
// The places of a kind that hold an item, in order: ['ring2'] with Ring 1 empty. The rings of toEquipped() have this order.
const filledOf = (character, kind) => placesOf(kind, character || {}).filter((p) => itemOf(((character && character.slots) || {})[p]));
// The place this item is worn in, or null.
const wornAt = (character, kind, item) => filledOf(character, kind).find((p) => sameItem(itemOf(character.slots[p]), item)) || null;
// Puts back what a slot held before its last change. now: the time of the Undo. With no time it counts from the copy
// that saved the item.
function undo(character, slot, now) {
  const c = copyOf(character), i = c.changes.findIndex((x) => x.slot === slot);
  if (i < 0) return { character: c, change: null };
  const ch = c.changes[i], put = (k, rec) => { if (rec) c.slots[k] = rec; else delete c.slots[k]; };
  if (!ch.also) refuse(c, slot, c.slots[slot], Math.max(now || 0, (c.slots[slot] && c.slots[slot].at) || 0, ch.at || 0));
  put(slot, ch.before);
  putPoint(c, ch);
  c.changes.splice(i, 1);
  if (ch.also) {
    // The other place goes back too, unless it changed again since.
    const k = ch.also.slot, j = c.changes.findIndex((x) => x.slot === k), pair = j >= 0 && c.changes[j].at === ch.at && !!c.changes[j].also && c.changes[j].also.slot === slot;
    if (pair) { put(k, c.changes[j].before); c.changes.splice(j, 1); } else if (!c.slots[k]) put(k, ch.also.before);
  }
  return { character: c, change: ch };
}
function markSale(character, slot, at, note) { const c = copyOf(character); if (c.slots[slot]) c.slots[slot] = Object.assign({}, c.slots[slot], { sale: { at, note } }); return c; }

// The place for an item the user says is worn: the place that already has it, an empty place, or for rings, charms and jewels
// the place seen longest ago. A jewel with "Limited to: 1" takes the place of the one with its name.
// kind: a list of places counts as it is.
function placeFor(character, kind, item, skip) {
  const places = Array.isArray(kind) ? kind : placesOf(kind, character || {}), slots = (character && character.slots) || {};
  const has = places.find((p) => sameItem(itemOf(slots[p]), item)) || onlyOne(places, slots, item);
  if (has) return has;
  const free = places.filter((p) => !(skip || []).includes(p));
  return free.find((p) => !slots[p]) || free.sort((a, b) => (slots[a].at || 0) - (slots[b].at || 0))[0] || null;
}
const onlyOne = (places, slots, item) => (String((item.props || {})['Limited to'] || '') === '1' ? places.find((p) => slots[p] && slots[p].name === item.name) : undefined);
// slot: the place the user names. An item of both weapon sets without one goes to the set that has it, to an empty place, else to the main set.
function wear(character, item, build, now, slot, phase) {
  character = setHands(character, build, phase);
  const kind = slotKind(item, build, phase), fit = placesFor(item, build, character, phase), one = kind === 'jewel' ? onlyOne(placesOf(kind, character || {}), (character && character.slots) || {}, item) : undefined, sets = new Set(fit.map(kindOf)), own = (character && character.slots) || {};
  const full = sets.size > 1 && !fit.some((p) => !own[p] || sameItem(itemOf(own[p]), item)), hands = sets.size > 1 ? (full ? fit.filter((p) => kindOf(p) === kindOf(fit[0])) : fit) : null;
  const place = one || !kind ? one || null : fit.includes(slot) || placesOf(kind, character || {}).includes(slot) ? slot : hands ? placeFor(character, hands, item) : placeFor(character, kind, item, placesOf(kind, character || {}).filter((p) => EXTRA[kind] && !fit.includes(p)));
  if (!place) return { character: copyOf(character), slot: null, change: null };
  const was = character && character.slots && character.slots[place], r = moveTo(character, place, item, { at: now, source: 'button' });
  if (r.change && !r.change.also) refuse(r.character, place, was, now);
  return { character: r.character, change: r.change, slot: place };
}

// ---------- the older shape: { weapon: item, ring: [item, item], ... } ----------
// Gear saved before this record had no times. The slots then read as old until they are seen again.
function fromEquipped(equipped, character) {
  const c = copyOf(character);
  for (const [key, val] of Object.entries(equipped || {})) {
    // Two weapons of one class: the item under offhand is the second one.
    const both = key === 'offhand' && val && !Array.isArray(val) && equipped.weapon && val.itemClass === equipped.weapon.itemClass, places = both ? ['weapon2'] : placesOf(key);
    [].concat(val || []).filter(Boolean).slice(0, places.length).forEach((it, i) => {
      const item = typeof it.raw === 'string' ? eng.parseItem(it.raw) || it : it;
      if (item && item.name && !c.slots[places[i]]) c.slots[places[i]] = recordOf(item, { at: null, source: 'saved' });
    });
  }
  return c;
}
// The off-hand slot of the game holds a second weapon or a shield. With both saved the one seen last counts. This is the other one, or null.
function setAside(character) {
  const s = (character && character.slots) || {}, two = uses(character, 'weapon2');
  if (!s.weapon2 || !s.offhand) return s.weapon2 && !two ? 'weapon2' : null;
  return two && (s.weapon2.at || 0) >= (s.offhand.at || 0) ? 'offhand' : 'weapon2';
}
// What gearPlan.js and the other readers of the worn gear take. Charms and flasks are left out: they have no gear slot there. A second weapon stands
// under offhand: its item class says that it is a weapon. The further places of the other weapon set are in otherSet().
function toEquipped(character) {
  const out = {}, slots = (character && character.slots) || {}, aside = setAside(character);
  for (const [k] of SLOTS) {
    const it = k === aside || FURTHER.has(k) || (SQUIRE.includes(k) && !uses(character, k)) ? null : itemOf(slots[k]), kind = kindOf(k);
    if (it && k === 'weapon2') { out.offhand = it; continue; }
    if (!it || kind === 'charm' || kind === 'life' || kind === 'mana' || ((kind === 'jewel' || k === 'ring3') && !placesOf(kind, character).includes(k))) continue;
    if (kind === 'ring' || kind === 'jewel') (out[kind] = out[kind] || []).push(it); else out[k] = it;
  }
  return out;
}
// The saved items of the other weapon sets: { weapon, second, offhand, weaponB, secondB, offhandB }, B: the third set. null for a place with nothing saved.
const otherSet = (character) => { const s = (character && character.slots) || {}, at = (k) => itemOf(s[k]); const has = (k) => (uses(character, k) ? at(k) : null); return { weapon: at('weapon3'), second: has('weapon4'), offhand: has('offhand3'), weaponB: has('weapon3b'), secondB: has('weapon4b'), offhandB: has('offhand3b') }; };
// The worn charms and flasks: { charms: [{ slot, item }], life: item | null, mana: item | null }.
function flasksOf(character) {
  const s = (character && character.slots) || {};
  return { charms: PLACES.charm.map((slot) => ({ slot, item: itemOf(s[slot]) })).filter((x) => x.item), life: itemOf(s.life), mana: itemOf(s.mana) };
}

// ---------- jewel sockets ----------
// The jewel sockets taken in the passive tree now. ids: their node ids. now: the time of the change. A refund takes one jewel
// out of the tree and no text says which one: every jewel read before it counts as old. more: see the record. Returns the record itself when
// nothing changed.
function setSockets(character, ids, now, more) {
  const old = (character && character.jewels) || { ids: [], gone: null }, next = [...new Set(ids)].sort((a, b) => a - b).slice(0, PLACES.jewel.length);
  if (character && next.join() === old.ids.join() && (more || 0) === (old.more || 0)) return character;
  const c = copyOf(character);
  c.jewels = { ids: next, gone: old.ids.some((x) => !next.includes(x)) ? now : old.gone || null, ...(more > 0 ? { more } : null) };
  return c;
}

// ---------- settings ----------
// weaponApsMin: the typed figure, the one of the build, or the default of its main weapon (ledger.apsDefault). null: no minimum.
const SETTINGS = { weaponApsMin: { min: 0.5, max: 5, step: 0.01, label: 'Weapon attack rate minimum' } };
// phase: the stage the character is in.
function settingsOf(character, build, phase) {
  const own = (character && character.settings) || {}, b = (build && build.settings) || {};
  return { weaponApsMin: own.weaponApsMin != null ? own.weaponApsMin : b.weaponApsMin != null ? b.weaponApsMin : ledger.apsDefault(build, phase) || null };
}
// What the player typed about the build of the guide: { mainSkill, minion, counts: { gem: number } }. A field with a bad value is left out.
const TEXTS = ['mainSkill', 'minion'], TEXT_MAX = 80, COUNT_MAX = 50;
const isText = (v) => typeof v === 'string' && !!v.trim() && v.length <= TEXT_MAX;
const isCount = (n) => Number.isInteger(n) && n >= 1 && n <= COUNT_MAX;
function typedOf(character) {
  const s = (character && character.settings) || {}, out = { mainSkill: null, minion: null, counts: {} };
  for (const k of TEXTS) if (isText(s[k])) out[k] = s[k];
  if (isObj(s.counts)) for (const [gem, n] of Object.entries(s.counts)) if (isText(gem) && isCount(n)) out.counts[gem] = n;
  return out;
}
// The record with these typed values in place of its own. typed: a result of typedOf, or nothing: the record as it is.
function withTyped(character, typed) {
  if (!typed) return character;
  const c = copyOf(character), t = typedOf({ settings: typed });
  for (const k of TEXTS.concat('counts')) delete c.settings[k];
  for (const k of TEXTS) if (t[k]) c.settings[k] = t[k];
  if (Object.keys(t.counts).length) c.settings.counts = t.counts;
  return c;
}
// Up to version 1.5 every Two Hand Sword had the minimum APS_MIN. A saved character that wears one gets it as a typed figure, once for each settings file.
function keepApsMin(state) {
  if (!isObj(state) || state.apsKept) return false;
  for (const p of Array.isArray(state.players) ? state.players : []) {
    const c = isObj(p) && isObj(p.character) ? p.character : null, sword = c && itemOf((c.slots || {}).weapon);
    if (sword && sword.itemClass === 'Two Hand Swords' && (c.settings || {}).weaponApsMin == null) p.character = setSetting(c, 'weaponApsMin', APS_MIN);
  }
  return (state.apsKept = true);
}
// key: weaponApsMin, mainSkill, minion or "count:" with the name of the gem. A blank or bad value goes back to the default.
function setSetting(character, key, value) {
  const c = copyOf(character), spec = SETTINGS[key];
  if (TEXTS.includes(key)) { const v = String(value == null ? '' : value).trim(); if (isText(v)) c.settings[key] = v; else delete c.settings[key]; return c; }
  if (/^count:/.test(key)) {
    const n = Math.round(Number(value)), gem = key.slice(6), counts = Object.assign({}, isObj(c.settings.counts) ? c.settings.counts : {});
    if (!isText(gem)) return c;
    if (String(value == null ? '' : value).trim() && isCount(n)) counts[gem] = n; else delete counts[gem];
    if (Object.keys(counts).length) c.settings.counts = counts; else delete c.settings.counts;
    return c;
  }
  if (!spec) return c;
  const v = Math.round(parseFloat(String(value).replace(',', '.')) / spec.step) * spec.step;
  if (!(v >= spec.min && v <= spec.max)) delete c.settings[key]; else c.settings[key] = +v.toFixed(2);
  return c;
}

// ---------- slot states for the page ----------
// state: 'read' seen worn, 'likely' saved by the swap rule, 'sale' seen with a sale note after it was saved,
// 'old' no date or 3 days older than the newest piece, or a jewel read before a socket was refunded, 'missing' nothing saved.
// A further place for a jewel of the guide is in the list when it has one.
// asked: true for a place of the other weapon set or of the Squire that has an item in this stage of the guide. A saved weapon in a place this stage does not
// use is in the list too, as 'read': nothing asks for it.
function slotStates(character, build, phase) {
  const slots = (character && character.slots) || {};
  const newest = Math.max(0, ...Object.values(slots).map((r) => r.at || 0));
  const gone = (character && character.jewels && character.jewels.gone) || 0;
  // The second weapon and the shield share a slot of the game: only one of them can be missing or worn.
  // A shield of another stage is worn there while no second weapon is saved: its place is the off-hand.
  const all = slotsFor(build, character, phase), other = all.includes('weapon2') && !all.includes('offhand') && slots.offhand && !slots.weapon2 && !stageGear.isArmClass(slots.offhand.itemClass), list = other ? all.map((k) => (k === 'weapon2' ? 'offhand' : k)) : all, pair = list.includes('weapon2') && list.includes('offhand'), drop = !pair ? null : slots.weapon2 && slots.offhand ? setAside(setHands(character, build, phase)) : slots.weapon2 ? 'offhand' : 'weapon2';
  const told = phase && stageGear.itemsOf(phase) ? new Set(stageGear.handsAt(build, phase).map((h) => h.save).concat((stageGear.companionOf(build, phase) || {}).page ? SQUIRE : [])) : new Set();
  const more = !phase ? [] : HANDS.filter((k) => /^weapon(?:3|Extra)$/.test(kindOf(k)) && slots[k] && !list.includes(k));
  return list.filter((slot) => slot !== drop && (slots[slot] || !isFurther(slot, character))).concat(more).map((slot) => {
    const r = slots[slot], base = Object.assign({ slot, label: labelOf(slot, build, phase), kind: kindOf(slot) }, /^weapon(?:3|Extra)$/.test(kindOf(slot)) && told.has(slot) ? { asked: true } : null);
    if (!r) return Object.assign(base, { state: 'missing', name: null, at: null, source: null, why: 'Nothing saved' });
    const [state, why] = more.includes(slot) ? ['read', ''] : r.sale ? ['sale', 'Seen with a sale note: ' + r.sale.note]
      : r.at == null ? ['old', 'Saved with no date']
      : base.kind === 'jewel' && r.at <= gone ? ['old', 'A jewel socket was refunded after this jewel was read']
      : newest - r.at > OLD_MS ? ['old', 'Last seen ' + Math.floor((newest - r.at) / 86400000) + ' days before the newest item']
      : !r.sure ? ['likely', 'Compared with the worn item, then bought or improved']
      : ['read', ''];
    return Object.assign(base, { state, why, name: r.name, base: r.base, rarity: r.rarity, at: r.at, source: r.source });
  });
}

// The place a row of gearPlan.check stands for: its off-hand can be a second weapon. states: slotStates().
const rowPlace = (slot, states) => { const has = (k) => states.some((x) => x.slot === k); return slot === 'offhand' && !has('offhand') && has('weapon2') ? 'weapon2' : slot; };

module.exports = { SLOTS, LABEL, HANDS, labelOf, rowPlace, placesOf, socketsOf, isFurther, placesFor, setSockets, setHands, fitHands, otherSet, kindOf, slotsFor, slotKind, sameItem, itemOf, newCharacter, clean, filledOf, wornAt, setSlot, moveTo, clearSlot, undo, isRefused, markSale, placeFor, wear, fromEquipped, toEquipped, flasksOf, SETTINGS, typedOf, withTyped, settingsOf, setSetting, keepApsMin, slotStates, APS_MIN };
