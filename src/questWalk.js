'use strict';
// The areas a character has left, from the zone names of the game log. An area with a quest reward counts as done when the character is in the next area.
// A town is no next area. Another town than the last one is: the next act has begun.
const TOWN_ZONE = /\b(?:camp|town)\b|encampment|hideout|outpost|refuge|sanctuary/i;
const newWalk = () => ({ field: '', town: '' });
// One zone name. Returns the area that was left with it, in small letters, or ''.
function step(w, name) {
  const zone = String(name || '').toLowerCase();
  if (!zone) return '';
  if (TOWN_ZONE.test(zone)) {
    const left = w.town && w.town !== zone ? w.field : '';
    w.town = zone;
    return left;
  }
  const left = w.field !== zone ? w.field : '';
  w.field = zone;
  return left;
}
// Every area that was left on this way. zones: the names in the order of the log.
function leftAreas(zones) {
  const w = newWalk(), left = new Set();
  for (const z of zones) { const a = step(w, z); if (a) left.add(a); }
  return left;
}

module.exports = { TOWN_ZONE, newWalk, step, leftAreas };
