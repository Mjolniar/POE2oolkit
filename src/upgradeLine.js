'use strict';
// The line of the price card for a Rare or Unique item that is an upgrade for the build:
//   "Upgrade for Gloves: damage +4.2%, life +3%, survival +5.1% (estimate)"
// r: the result of the gear check (gearPlan.judge). Its figures come from src/swapScore.js, against the worn item of the slot.
//   damage     damage of the main skill
//   life       maximum Life after the swap against now
//   survival   Life and Energy Shield against the damage taken from a hit. It is named when it differs from the change in Life
// A build with no damage figure, and a swap that leaves damage and survival level, are rated by the stat weights of the guide.
// who: { level, attrs, name }. attrs(): the attributes of the character are known. name: the build, with two players.
const ATTR = ['str', 'dex', 'int'];
const LEAST = 0.05; // percent. A smaller change is none

const text = (v) => (v > 0 ? '+' : '') + (Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v)) + '%';
const moves = (v) => v != null && Math.abs(v) >= LEAST;
// The character can wear the item now: its level, and its attributes after the swap. A need with an attribute total that is not known does not fit.
function fits(item, r, who) {
  const req = item.req || {};
  if (item.unidentified || req.level > (who.level || 1)) return false;
  if ((r.risks || []).some((t) => t.startsWith(item.name + ' needs '))) return false;
  return !ATTR.some((k) => req[k] > 0) || !!(r.change && r.change.attrs) || !!(who.attrs && who.attrs());
}
// The line, '' when the item is no upgrade, is worn, does not fit, or no worn item of the slot is saved.
function upgradeLine(item, r, who) {
  if (!item || !/^(?:Rare|Unique)$/.test(item.rarity) || !r || r.kind !== 'item' || r.flask || r.verdict !== 'upgrade' || !r.hasEquipped || r.isWorn || !fits(item, r, who || {})) return '';
  const L = (r.change && r.change.life) || [], life = L[0] > 0 && L[1] > 0 ? (L[1] / L[0] - 1) * 100 : null, parts = [];
  if (r.by === 'guide' && r.pctEq > 0) parts.push('guide stat weights ' + text(r.pctEq));
  if (moves(r.damage)) parts.push('damage ' + text(r.damage));
  if (moves(life)) parts.push('life ' + text(life));
  if (moves(r.survival) && Math.abs(r.survival - (life || 0)) >= 1) parts.push('survival ' + text(r.survival));
  if (!parts.length) return '';
  return 'Upgrade for ' + (r.slotLabel || r.slot) + (who && who.name ? ' (' + who.name + ')' : '') + ': ' + parts.join(', ') + ' (estimate)';
}
module.exports = { upgradeLine, fits };
