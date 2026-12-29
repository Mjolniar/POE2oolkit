'use strict';
// StashSage's model figure beside the overlay's price.
//
// Back-test of 2026-12-26: 71 price checks of Rare items with a model figure (capture\prices.log, 2026-12-25 and
// 2026-12-26), against the measured price of the same check (the price level of the cheapest comparable asks).
//   Measured under 10 Ex (40 checks): the model is 31 times over at the median. None is within 2 times.
//     The overlay's own estimate: 1.8 times off at the median, 54% within 2 times.
//   Measured 10 to 100 Ex (12 checks): the model is 3 times over at the median, 42% within 2 times.
//   Measured 5 Divine or more (12 checks of 4 items): the model is 1.4 times off at the median, 92% within
//     2 times. The overlay's own estimate is 47 times under at the median.
//   Model figure of 10 Divine or more: all 4 items measured 15 Divine or more.
//   The weighted figure of versions 1.0.60 to 1.2.1 moved 13 of 16 weighted verdicts up.
//   StashSage is trained on asking prices of unsold listings. It does not see item level, base type, modifier
//   tiers or the corrupted flag.
// Rules since 1.2.2: it has no part in the measured price, and from 10 Divine Orbs up it is shown as a flag.
//   Measured price (beside): the model figure has no weight. It is one labelled line.
//   Estimate (asEstimate): the overlay's own estimate. The model figure replaces it when it is FLAG_DIV Divine or
//     more: while the trade search runs, and as the result when no price was measured.
//   Check line: the model figure is FLAG_DIV Divine or more and CHECK_GAP times the measured price.
const { money } = require('./priceCheck');
const { listAs } = require('./sellPrice');

const FLAG_DIV = 10;    // the model figure counts from this many Divine
const DRIVER_MIN = 1.3; // a modifier is named as a driver from this price factor
const LEFT_MIN = 1.5;   // a left-out modifier is named from this price factor
const CHECK_GAP = 3;    // the check line needs a model figure of this many times the measured price

// The model figure in the overlay's Exalted. Listings priced in Divine were converted at the rate of the model's
// training day, so a figure of 1 Divine or more is carried over in Divine.
function modelEx(ss, rates) {
  if (!ss || !ss.ok || !(ss.xgb > 0)) return null;
  const then = ss.rates && ss.rates.divine_exalt;
  const now = rates && rates.divine;
  return then && now && ss.xgb >= then ? ss.xgb * now / then : ss.xgb;
}
// The model figure is FLAG_DIV Divine or more, at the rate of the model's training day.
function flagged(ss, rates) {
  if (modelEx(ss, rates) == null) return false;
  const then = (ss.rates && ss.rates.divine_exalt) || (rates && rates.divine) || 335;
  return ss.xgb / then >= FLAG_DIV;
}

const PSEUDO = {
  dps_total: 'total DPS', dps_physical: 'physical DPS', dps_fire: 'fire DPS', dps_cold: 'cold DPS', dps_lightning: 'lightning DPS',
  dps_chaos: 'chaos DPS', dps_elemental: 'elemental DPS', crit_chance: 'critical hit chance', ar_norm: 'armour', ev_norm: 'evasion',
  es_norm: 'energy shield', block_norm: 'block chance', extra_sockets: 'extra sockets'
};
// "#% increased rarity of items found" becomes "rarity of items found".
function modName(name) {
  const n = String(name || '');
  if (PSEUDO[n]) return PSEUDO[n];
  const t = n.replace(/^adds # to # /, '').replace(/^#%? (?:to |increased |of )?/, '').replace(/\+?#%?/g, ' ').replace(/\s+/g, ' ').trim() || n;
  return t.length > 46 ? t.slice(0, 44).trim() + '...' : t;
}
// A modifier line without its numbers, its tier and the mark of a corruption line, for matching the model's column names.
const normMod = (s) => String(s || '').toLowerCase().replace(/\((?:t\d+|corruption)\)/g, '').replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
const factorText = (f) => 'x' + (f >= 10 ? String(Math.round(f)) : String(Math.round(f * 10) / 10));

// The model's largest price factors on this item, and those among them that the search left out.
function drivers(p, ss) {
  const mods = ((ss && ss.drivers && ss.drivers.mods) || []).filter((m) => m && m.factor >= DRIVER_MIN).sort((a, b) => b.factor - a.factor);
  const rest = ((p && p.rest) || []).filter((r) => r && r.why !== 'counted in DPS').map((r) => normMod(r.label));
  const left = mods.filter((m) => m.factor >= LEFT_MIN && rest.includes(normMod(m.name)));
  return { top: mods.slice(0, 4), left };
}

// "10 nearest listings ask a median of 35 Divine." Empty without neighbours.
function nearText(ss, rates) {
  return (ss.knn || []).length && ss.knnMedian > 0 ? ss.knn.length + ' nearest listings ask a median of ' + money(modelEx({ ok: true, xgb: ss.knnMedian, rates: ss.rates }, rates), rates) + '.' : '';
}
const driverLine = (top) => 'Drivers: ' + top.map((m) => modName(m.name) + ' ' + factorText(m.factor)).join(', ') + '. Price factors in the StashSage model.';

// The model figure as one labelled line, for a card that shows the overlay's own estimate.
function sideLine(ss, rates) {
  const b = modelEx(ss, rates);
  return b == null ? '' : 'StashSage: model ' + money(b, rates) + (flagged(ss, rates) ? '.' : ', not used under ' + FLAG_DIV + ' Divine.');
}

// The model figure as the estimate, when it is FLAG_DIV Divine or more. It is the head of the price window while
// the trade search runs, and the result when no price was measured.
// Returns null when there is no model figure or it is under FLAG_DIV Divine, else { head, kind, est, lines }.
function asEstimate(p, ss, rates) {
  const b = modelEx(ss, rates);
  if (b == null || !flagged(ss, rates)) return null;
  const lines = [];
  const near = nearText(ss, rates);
  if (near) lines.push('StashSage: ' + near);
  const drv = drivers(p, ss);
  if (drv.top.length) lines.push(driverLine(drv.top));
  if (drv.left.length) lines.push('Unsearched: the search has no filter for ' + drv.left.map((m) => modName(m.name) + ' (' + factorText(m.factor) + ')').join(', ') + '.');
  if (ss.unused && ss.unused.length) lines.push('Unseen: the model has no column for ' + ss.unused.slice(0, 3).join('; ') + '.');
  // The head names a whole amount, as listings do.
  return { head: 'Estimated: about ' + listAs(b, rates).text + ' (StashSage)', kind: 'est', est: b, lines };
}

// The model figure beside a measured price. v: the overlay's verdict (est in Exalted). The verdict is not changed.
// Returns null when there is no model figure, else { lines }: the model line, and a check line when the model
// figure is FLAG_DIV Divine or more and CHECK_GAP times the measured price.
function beside(v, ss, rates) {
  const b = modelEx(ss, rates);
  if (b == null) return null;
  const a = v && v.est > 0 ? v.est : null;
  const lines = ['StashSage: model ' + money(b, rates) + ', not counted in the measured price.'];
  if (flagged(ss, rates) && a != null && b >= CHECK_GAP * a) lines.push('Check: StashSage puts this item at ' + money(b, rates) + ', far above the listings found. Open the trade search before listing.');
  return { lines };
}

module.exports = { beside, asEstimate, sideLine, flagged, modelEx, drivers, modName, normMod, FLAG_DIV, CHECK_GAP };
