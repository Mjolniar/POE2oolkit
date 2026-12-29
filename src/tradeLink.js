'use strict';
// Trade site categories for gear slots and the address of a search. A search is built in gearPlan.js. This file
// makes an address only: the browser opens it.
const { rolesOf } = require('./engine');

const SITE = 'https://www.pathofexile.com/trade2/search/poe2/';
// Slots with one category for every build.
const SLOT_CAT = new Map([
  ['amulet', 'accessory.amulet'], ['ring', 'accessory.ring'], ['belt', 'accessory.belt'], ['jewel', 'jewel'], ['quiver', 'armour.quiver'],
  ['helmet', 'armour.helmet'], ['body', 'armour.chest'], ['gloves', 'armour.gloves'], ['boots', 'armour.boots']
]);
// Item classes a hand can hold.
const HAND_CAT = {
  'One Hand Swords': 'weapon.onesword', 'Two Hand Swords': 'weapon.twosword', 'One Hand Axes': 'weapon.oneaxe', 'Two Hand Axes': 'weapon.twoaxe',
  'One Hand Maces': 'weapon.onemace', 'Two Hand Maces': 'weapon.twomace', Bows: 'weapon.bow', Crossbows: 'weapon.crossbow', Spears: 'weapon.spear',
  Quarterstaves: 'weapon.warstaff', Staves: 'weapon.staff', Daggers: 'weapon.dagger', Claws: 'weapon.claw', Flails: 'weapon.flail', Wands: 'weapon.wand',
  Sceptres: 'weapon.sceptre', Talismans: 'weapon.talisman', Traps: 'weapon.trap', Quivers: 'armour.quiver', Shields: 'armour.shield', 'Tower Shields': 'armour.towershield',
  'Crest Shields': 'armour.crestshield', Targes: 'armour.targe', Bucklers: 'armour.buckler', Foci: 'armour.focus'
};

// [class, role] of the guide, the last stage of an imported guide first, then the classes only the profile names.
function classesOf(build) {
  const guide = Object.entries(build.weaponClasses || {}), named = new Set(guide.map(([c]) => c));
  if (build.urls) guide.reverse();
  return guide.concat(Object.entries(rolesOf(build)).filter(([c]) => !named.has(c)));
}
// cls: the item class of the worn piece. It counts when the guide uses it. Else the class of the stage counts (phase.classes of an imported guide). Without a
// stage it is the last class an imported guide adds for the slot: its stages stand in order. The classes of the build profile follow (engine.rolesOf).
function categoryFor(slot, build, cls, phase) {
  if (SLOT_CAT.has(slot)) return SLOT_CAT.get(slot);
  const want = slot === 'offhand' || slot === 'weapon3' ? slot : 'weapon', stage = (phase && phase.classes) || {}, wc = classesOf(build);
  const of = (role) => wc.find(([c, r]) => r === role && c === cls) || (stage[role] ? [stage[role]] : wc.find(([, r]) => r === role)), hit = of(want) || (want === 'weapon3' ? of('weapon') : null);
  return (hit && HAND_CAT[hit[0]]) || null;
}
// The address of a search in a league. No league: Standard.
// body: { query, sort }
function urlFor(league, body) {
  return SITE + encodeURIComponent(league || 'Standard') + '?q=' + encodeURIComponent(JSON.stringify(body));
}

module.exports = { categoryFor, urlFor };
