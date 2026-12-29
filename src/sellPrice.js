'use strict';
// The price at which an item sells in about a day, from the asks of one search group.
//
// An ask is an unsold offer. No sale price is known, so the rule uses what the asks show:
//   second   the second lowest ask, after each ask is adjusted to the item (src/itemValue.js). With an ask under it
//            the item is one of the two cheapest comparable offers.
//   stale    the lowest adjusted ask among listings that have stood STALE_HOURS or more. That offer did not sell in a
//            day at that ask.
//   wall     two cheap asks, then WALL_ASKS or more equal asks from WALL_GAP times the second ask. The two cheap asks leave
//            first. The next buyer takes the lowest ask of the wall.
//   better   a listing that is as good as the item or better in every lead line, in DPS and in defence (compareRows). It is
//            bought before the item when it asks less.
//   Day price = SHIFT x the second lowest ask, or UNDER x the lowest adjusted ask of a wall. At most UNDER x the lowest stale ask.
//   The user's own ask of this item, unsold for OWN_HOURS to STALE_HOURS: a day price over it, up to OWN_NEAR times it, is that ask. From
//   STALE_HOURS up: at most UNDER x that ask.
//   One better listing: at most its ask. Two or more: at most UNDER x the cheapest of them. Cheap asks that stand apart and are
//   under a day old are left out of this: the first one with the second at GAP times it or more, and the two under a wall.
// The day price is rounded to a whole amount. Rounding up goes to the second lowest ask at most, and stays
// 1 - ROUND_UNDER under every ask that caps the day price. One better listing: rounding up may reach its ask.
// One seller counts once. The group price is no lower limit.
// A listing time can be reset by a relist, so an age under a day says nothing about the time on the market.
//
// Back-test of 2026-12-27 (scripts/test-sell-price.js --table): each listing of 48 groups was priced from the other
// listings of its group.
//   97 listings of price rank 1 to 10 had stood a day or more: the day price is under their ask in 91%.
//   9 items the user bought within a day of the listing time: the day price is 0.75 times the price paid at the median.
//   32 pairs of the same search, 5 to 30 hours apart: the cheapest ask was gone in 59% per day, the second in 45%.
//   Gone means sold, removed or repriced.
// Ages of 2026-12-28, groups of six sellers or more from 5 Exalted Orbs (the test file has the rules only):
//   17 groups with a wall over two cheap asks: 12% of the 34 cheap asks had stood a day, and 25% of the first four asks of each
//   wall. Of the second lowest asks of all 191 groups 18% had stood a day. An ask of the wall stands little longer than those.
//   A lone cheap ask, with the second ask at 1.5 times or more: 16 of 46 were gone at the next read, 13 hours later at the mean.
//   Of the second asks of the same groups 11 of 44 were gone.
//   395 listings with a better and cheaper one in their search: 2.8 points more of them had stood a day than of the others at the
//   same place, with a 95% range of -5 to 11. The limit follows from the comparison. No age or sale confirms it.
// Hours of an own ask. Read again after 4 to 6 hours on 2026-12-28: 20 of 51 listings under 6 hours old were gone, 8 of 56 older ones. At these
// rates 55% of new asks still stand after 6 hours, 44% after 13 and 32% after 24. Six hours without a sale hold about half of what a day says.
//   Estimate, with a spread of the day price of 0.6 (ln) and a rate of leaving 2.5 times lower at far asks: with a figure of 1.16 times the ask the
//   middle price is 0.98 times the ask after 6 hours and 0.93 after 13. With a figure of 1.35 times it is 1.12 and 1.06, with 2 times 1.57 and
//   1.47. So a figure near the ask goes to the ask, and one far over it stays. Sales of the user have not tested this.
//   46 checks of own asks on 2026-12-27 and 28: the figure was over the ask in 15, up to 1.26 times it in 10 of them.
// SHIFT has no measured basis yet. The sell-through log gives a measured value through opt.shift.
//
// Rows: [{ ex, adj, d, hours, seller, own, amount, currency }]
//   ex        the ask in Exalted Orbs
//   adj       the ask adjusted to the item, in Exalted Orbs. Missing: ex is used (uniques, bases)
//   d         ln(value of the listing / value of the item). Missing: not compared
//   better    true for a listing that is as good as the item or better in every lead line
//   hours     age of the listing when it was read. null: unknown
//   seller    any key that is the same for one seller. Empty: the listing counts as its own seller
//   own       the user's own listing of this item
//   amount, currency   the ask as listed. They set the currency of the suggested amount
const TEN = 10;               // cheapest sellers that are read
const MIN_SELLERS = 4;        // fewer sellers give a range and no day price
const MORE_SELLERS = 5;       // fewer sellers than this: ten more listings are worth a read
const STALE_HOURS = 24;
const OWN_HOURS = 6;          // the user's own ask that stood this long is not raised to a figure near it
const OWN_NEAR = 1.35;        // figures up to this multiple of it
const SHIFT = Math.log(0.95); // start value of ln(day price / second lowest ask)
const SHIFT_MIN = Math.log(0.6);
const SHIFT_MAX = Math.log(1.2);
const UNDER = 0.95;           // step under an ask that caps the day price
const ROUND_UNDER = 0.98;     // an amount that is rounded up stays this far under such an ask
const LEAST = 3;              // Exalted Orbs. Under this the item is listed at 1 or 2 Exalted Orbs
const TWO = 1.8;              // from this price the amount under LEAST is 2 Exalted Orbs
const WHOLE_DIVINE = 5;       // from this many Divine Orbs up the amount is in Divine Orbs. A whole number of them is near every price from here
const SLOW_GAP = 1.1;         // the slow sale level is given from this multiple of the day price
const NEAR = Math.log(1.35);  // a listing within 35% of the item's value is comparable
const CUT = 0.1;              // largest cut from rounding down before another whole amount is used
const WIDE = [1.6, 2];        // middle ask / day price from which the confidence is Medium at most, and Low
const GAP = 1.3;              // second ask / lowest ask from which the confidence is Medium at most
const BREAK = 5;              // second ask / lowest ask from which it is Low
const LIMIT = 10000;          // the trade site counts at most this many matches
const WALL_GAP = 1.2;         // third ask / second ask from which two cheap asks stand apart
const WALL_ASKS = 4;          // equal asks that make a wall
const WALL_SAME = 1.02;       // asks up to this multiple of the third ask are equal
const WEAKER = -0.15;         // d of the best listing under which the confidence is Low: every one is 14% or more under the item's value

const NAMES = { divine: 'Divine', chaos: 'Chaos', exalted: 'Exalted' };
// One decimal. A value under 0.1 keeps its first digit.
const num = (n) => String(n > 0 && n < 0.1 ? +n.toPrecision(1) : Math.round(n * 10) / 10);
function money(ex, rates) {
  const div = (rates && rates.divine) || 0;
  return div && ex >= div ? num(ex / div) + ' Divine' : (ex >= 10 ? String(Math.round(ex)) : num(ex)) + ' Ex';
}
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

// ---------- the listings ----------
// The asks without the user's own listing, cheapest first, one per seller.
function bySeller(rows) {
  const seen = new Set();
  const out = [];
  for (const r of (rows || []).filter((x) => x && !x.own && x.ex > 0).sort((a, b) => a.ex - b.ex)) {
    if (r.seller) { if (seen.has(r.seller)) continue; seen.add(r.seller); }
    out.push(Object.assign({}, r, { adj: r.adj > 0 ? r.adj : r.ex }));
  }
  return out;
}
// The slow sale level when the caller gives none: the 4th lowest adjusted ask, the rule of itemValue.appraise.
const slowLevel = (adj) => adj[Math.min(3, Math.max(0, adj.length - 2))];

// opt.shift: ln(day price / second lowest ask), a number or a function of the second lowest ask in Exalted Orbs.
// gone rate 1: src/goneRate.js dayStep supplies it when a lower ask is gone sooner in searches that were left out of its fit.
// opt.ceil: the cheapest ask of a listing with every searched line that is as good as the item, for a wider group.
// opt.unsold: { ex, hours }, an ask of another group that is as good as the item and has stood a day.
// opt.list: the price of a unique in the price table, for a group whose cheapest listings were not read.
// Returns null with fewer than opt.minSellers sellers. Otherwise { ex, by, at, top, hours, sellers, stale, first, second }.
// by: 'second', 'wall', 'better', 'stale', 'match' (opt.ceil), 'unsold', 'list' or 'own'. at: the ask the price is taken from. top:
// the highest amount that rounding up may reach. n: the number of asks in the wall, or of better listings under the price.
function dayPrice(rows, opt) {
  opt = opt || {};
  const all = bySeller(rows);
  const min = opt.minSellers || MIN_SELLERS;
  if (all.length < min || all.length < 2) return null;
  const ten = all.slice(0, TEN);
  const byAdj = ten.slice().sort((a, b) => a.adj - b.adj);
  const first = byAdj[0].adj;
  const second = byAdj[1].adj;
  const given = typeof opt.shift === 'function' ? opt.shift(second) : opt.shift;
  const measured = Number.isFinite(given);
  const shift = Math.max(SHIFT_MIN, Math.min(SHIFT_MAX, measured ? given : SHIFT));
  const old = opt.staleHours || STALE_HOURS;
  const isOld = (r) => r.hours != null && r.hours >= old;
  const fresh = (r) => r.hours != null && r.hours < old;
  const out = { ex: second * Math.exp(shift), by: 'second', at: second, top: second, hours: null, sellers: ten.length, stale: ten.filter(isOld).length, first, second, measured };
  // The two cheap asks must be under a day old. An older one is a stale ask, and that limit is lower.
  const wall = ten.length >= WALL_ASKS + 2 && ten[2].ex >= ten[1].ex * WALL_GAP ? ten.slice(2).filter((r) => r.ex <= ten[2].ex * WALL_SAME) : [];
  if (wall.length >= WALL_ASKS && ten.slice(0, 2).every(fresh)) {
    const at = Math.min(...wall.map((r) => r.adj));
    if (at * UNDER > out.ex) Object.assign(out, { ex: at * UNDER, by: 'wall', at, top: at * ROUND_UNDER, n: wall.length });
  }
  const cap = (at, by, hours, step, reach) => {
    if (!(at > 0)) return;
    out.top = Math.min(out.top, at * (reach || ROUND_UNDER));
    if (at * (step || UNDER) < out.ex) Object.assign(out, { ex: at * (step || UNDER), by, at, hours: hours == null ? null : hours });
  };
  // A lone cheap ask or two under a wall, listed within the day, leave first. They are no limit, also when they are better.
  const apart = out.by === 'wall' ? 2 : fresh(ten[0]) && ten[1].ex >= ten[0].ex * GAP ? 1 : 0;
  const better = all.slice(apart).filter((r) => r.better);
  if (better.length === 1) cap(better[0].ex, 'better', null, 1, 1);
  if (better.length > 1) cap(better[0].ex, 'better');
  if (out.by === 'better') out.n = better.length;
  const stale = byAdj.find(isOld);
  if (stale) cap(stale.adj, 'stale', stale.hours);
  if (opt.ceil > 0) cap(opt.ceil, 'match');
  if (opt.unsold && opt.unsold.ex > 0) cap(opt.unsold.ex, 'unsold', opt.unsold.hours);
  if (opt.list > 0 && opt.list < out.ex) Object.assign(out, { ex: opt.list, by: 'list', at: opt.list, top: Math.min(out.top, opt.list), hours: null });
  // The user's own listing is no competitor. When it has stood a day, the item did not sell in a day at that ask.
  const mine = (rows || []).filter((r) => r && r.own && r.ex > 0 && isOld(r)).sort((a, b) => a.ex - b.ex)[0];
  if (mine) cap(mine.ex, 'own', mine.hours);
  const held = heldAsk(rows, out.ex, old);
  if (held) Object.assign(out, { ex: held.ex, by: 'own', at: held.ex, top: held.ex, hours: held.hours, held });
  return out;
}

// The user's own ask that holds a price of ex: unsold for OWN_HOURS or more and under a day, and not far under ex. rows: as for dayPrice. Or null.
function heldAsk(rows, ex, stale) {
  const r = (rows || []).filter((x) => x && x.own && x.ex > 0 && x.hours != null && x.hours >= OWN_HOURS && x.hours < (stale || STALE_HOURS)).sort((a, b) => a.ex - b.ex)[0];
  return r && ex > r.ex && ex <= r.ex * OWN_NEAR ? r : null;
}
// The ask as it is listed: { value, currency, ex, text, note, also }, or null when the row has no amount of a known currency.
function amountOf(r, rates) {
  if (!r || !(r.amount > 0) || !NAMES[r.currency]) return null;
  const div = (rates && rates.divine) || 0;
  return { value: r.amount, currency: r.currency, ex: r.ex, text: r.amount + ' ' + NAMES[r.currency], note: '~b/o ' + r.amount + ' ' + r.currency, also: r.currency !== 'divine' && div > 0 && r.ex >= div ? num(r.ex / div) + ' Divine' : '' };
}

// ---------- whole amounts ----------
// Read 2026-12-28: 3662 asks of the trade site, every amount is a whole number. Under 1 Chaos Orb all 630 are in Exalted Orbs. From 1 Chaos
// to 1 Divine 1532 of 1615 are in Chaos Orbs. From 1 Divine up 1175 of 1417 are in Divine Orbs. The asks between two whole numbers of them
// are in Chaos Orbs: 51 of 51 from 1.3 to 1.7 Divine, 15 of 15 from 2.05 to 2.6.
// The unit follows from the size of the price, so two near prices away from a limit have one unit: Exalted Orbs under about 1 Chaos Orb, Chaos Orbs from
// there, Divine Orbs from WHOLE_DIVINE Divine Orbs up. Without a Chaos rate Divine Orbs start at 1. Where more than half of the
// listings near the price ask in Exalted Orbs that is the unit (opt.rows, three listings or more).
// Before 1.5.2 Divine Orbs were the unit too when most listings near the price asked in them. Two copies of one shield at 1.8 and 1.9 Divine
// then had "40 Chaos" and "2 Divine" as their amounts.
function usualCurrency(ex, rates, rows) {
  const near = (rows || []).filter((r) => NAMES[r.currency] && r.ex >= ex / 2 && r.ex <= ex * 2);
  if (near.length >= 3 && near.filter((r) => r.currency === 'exalted').length > near.length / 2) return 'exalted';
  if (rates.divine > 0 && ex >= rates.divine * (rates.chaos > 0 ? WHOLE_DIVINE : 1)) return 'divine';
  return rates.chaos > 0 && ex * (1 + CUT) >= rates.chaos ? 'chaos' : 'exalted';
}
// A whole amount to list at, in the unit of usualCurrency. It is rounded down. When that cuts more than CUT:
//   the next whole amount up, when it is within CUT and not over opt.top
//   else the next smaller currency. That happens under 10 Chaos Orbs, and from 5 to 9 Divine Orbs when a cheaper ask limits the price
// From WHOLE_DIVINE Divine Orbs up it is the nearest whole Divine that is not over opt.top.
// Under LEAST the amount is LEAST when that is within CUT and not over opt.top, 2 Exalted Orbs from TWO up when that is not
// over opt.top, or 1 Exalted Orb.
// rates: Exalted Orbs per unit, { exalted: 1, chaos, divine }. opt: { rows, top, bound }. Without top nothing is rounded
// up. bound: the price is a lower bound, so an amount under LEAST keeps its number.
// Returns { value, currency, ex, text, note, also }. ex: the amount in Exalted Orbs. note: the price note of a listing.
// also: the same amount in Divine Orbs, for an amount in another currency from 1 Divine up, or ''.
function listAs(ex, rates, opt) {
  opt = opt || {};
  if (!(ex > 0)) return null;
  const R = Object.assign({ exalted: 1 }, rates || {});
  const make = (value, currency) => {
    const all = value * R[currency];
    return { value, currency, ex: all, text: value + ' ' + NAMES[currency], note: '~b/o ' + value + ' ' + currency, also: currency !== 'divine' && R.divine > 0 && all >= R.divine ? num(all / R.divine) + ' Divine' : '' };
  };
  const under = (amount) => amount <= (opt.top || 0) * 1.001;
  const up = (amount) => amount / ex - 1 <= CUT && under(amount);
  if (ex < LEAST && !opt.bound) return make(up(LEAST) ? LEAST : ex >= TWO && (ex >= 2 || under(2)) ? 2 : 1, 'exalted');
  const order = ['divine', 'chaos', 'exalted'].filter((c) => R[c] > 0);
  const want = usualCurrency(ex, R, opt.rows);
  if (want === 'divine' && ex >= R.divine * WHOLE_DIVINE) { const n = Math.round(ex / R.divine), low = Math.floor(ex / R.divine + 1e-6); if (n > low && under(n * R.divine)) return make(n, 'divine'); if (1 - (low * R.divine) / ex <= CUT) return make(low, 'divine'); }
  for (const cur of order.slice(Math.max(0, order.indexOf(want)))) {
    const n = Math.floor(ex / R[cur] + 1e-6);
    if (n >= 1 && 1 - (n * R[cur]) / ex <= CUT) return make(n, cur);
    if (up((n + 1) * R[cur])) return make(n + 1, cur);
  }
  return make(Math.max(1, Math.floor(ex + 1e-6)), 'exalted');
}

// The text of an estimate as a whole amount. From WHOLE_DIVINE Divine Orbs up it may be rounded up by CUT.
function wholeText(ex, rates) {
  const a = listAs(ex, rates, { top: rates && rates.divine > 0 && ex >= rates.divine * WHOLE_DIVINE ? ex * (1 + CUT) : 0 });
  return a ? a.text : '';
}

// ---------- confidence ----------
// info: { exact, anyRoll, total, sellers, first, second, ex, middle, complete, weak, limit, wall }. wall: the day price comes from a wall. exact: the listings carry every
// searched line. anyRoll: a unique whose group holds every roll of it. total: listings the search found. first, second, middle:
// the two cheapest asks and the middle one of the ten cheapest, the third one of four, as they are listed. complete: the
// listings under the cheapest ask of a search at the site's limit were read. weak: a text that sets the level to Low. limit: one that sets
// it to Medium at most. weaker: every one of the ten cheapest listings is weaker than the item by WEAKER or more.
// The limits come from 1072 raw listings read 2026-12-23 to 28. Each was priced from the other listings. With 173 listings read
// later the share with a figure within 2 times the ask is: High 87% of 119, Medium 78% of 499, Low 53% of 627.
// The asks are unsold offers and the pool holds about 1 of 1000 listings of the site. Counts of listings and of comparable
// listings did not separate good from bad. An exact group of four sellers was in the pool 7 times, so it stays at Medium.
// The shares are from before the rule for a middle ask under LEAST. That rule changes the level of cheap items only.
// Returns { level: 'High' | 'Medium' | 'Low', why: [what keeps the level from the next one] }.
function confidence(info) {
  const i = info || {};
  const total = i.total || 0;
  const capped = total >= LIMIT && i.ex > LEAST && !i.complete;
  const low = [];
  if (i.weak) low.push(i.weak);
  // Left-out test 2026-12-28, whole searches left out: 48 such figures of High or Medium confidence were within 2 times the ask in 6%, the
  // other 252 in 35%. 95% range of the difference: 16 to 38 points.
  if (i.weaker) low.push('Every listing read is weaker than this item.');
  const spread = i.middle >= LEAST && i.ex > 0 ? i.middle / i.ex : 0; // a middle ask under LEAST: the verdict is Skip at each of the asks
  const far = 'The middle ask is ' + num(spread) + ' times the day price.';
  if (spread > WIDE[1]) low.push(far);
  // Left-out test 2026-12-28, figures of Medium confidence within 2 times the ask: 68% with a gap of 2 to 3, 57% with 3 to 5, 40%
  // of 84 from 5.
  const gap = !i.wall && i.first > 0 && i.second > i.first ? i.second / i.first : 1, under = 'The lowest ask is ' + Math.round((1 - 1 / gap) * 100) + '% under the second.';
  if (gap >= BREAK && i.second >= LEAST) low.push(under);
  if (capped) low.push('The site counts at most ' + LIMIT + ' matches. Cheaper listings may be missing from the group.');
  if (low.length) return { level: 'Low', why: low };
  const medium = [];
  if (i.anyRoll) medium.push('The group holds every roll of this unique.');
  else if (!i.exact) medium.push('The listings of this group lack a searched line.');
  if (total > 5000 && !i.complete) medium.push('More than 5000 listings in the group.');
  if (i.sellers < MORE_SELLERS) medium.push('Fewer than ' + MORE_SELLERS + ' sellers.');
  if (spread > WIDE[0]) medium.push(far);
  if (i.limit) medium.push(i.limit);
  if (i.wall) medium.push('Two asks stand ' + Math.round((1 - 1 / i.wall) * 100) + '% or more under the asks that set the price.');
  else if (gap > GAP) medium.push(under);
  return medium.length ? { level: 'Medium', why: medium } : { level: 'High', why: [] };
}

// ---------- the result ----------
// opt: {
//   rates       Exalted Orbs per unit, { exalted: 1, chaos, divine }
//   exact       the listings carry every searched line
//   anyRoll     a unique whose group holds every roll of it
//   total       listings the search found
//   slow        the slow sale level in Exalted Orbs (itemValue.appraise price, or the group price of a unique)
//   low, high   a range: the level of weaker items, and the cheapest ask with every searched line
//   ceil, shift, minSellers, staleHours, unsold, list   see dayPrice
//   weak, limit, complete   see confidence
// }
// Returns {
//   kind        'day'    a day price
//               'least'  the amount is 1 or 2 Exalted Orbs: the day price is under 3 Exalted Orbs
//               'range'  low and high from the caller. No day price
//               'few'    one to three sellers. No day price
//               'none'   no priced listing
//   day, slow   unrounded, in Exalted Orbs, or null. slow is null within 10% of the day price, and for 'least' under LEAST
//   amount      { value, currency, ex, text, note } of the day price, or null
//   slowAmount  the same for the slow sale level, or null
//   range       null, or { low, high, lowAmount, highAmount } in Exalted Orbs, for 'range' and 'few'
//   confidence  'High', 'Medium' or 'Low'
//   reasons     [text], the first line has the counts
//   by, at      the ask behind the day price, see dayPrice
//   second      the second lowest adjusted ask in Exalted Orbs, or null
//   z           ln(amount / second lowest ask), the price position for the chance of the sell-through log, or null
//   sellers, comparable, stale   counts
//   readMore    fewer than 5 sellers in the listings read, and the search has more listings
// }
function sellPrice(rows, opt) {
  opt = opt || {};
  const rates = Object.assign({ exalted: 1 }, opt.rates || {});
  const all = bySeller(rows);
  const ten = all.slice(0, TEN);
  const readN = (rows || []).filter((r) => r && !r.own && r.ex > 0).length;
  const total = opt.total > 0 ? opt.total : readN;
  const comparable = ten.filter((r) => (r.d == null ? !!opt.exact : Math.abs(r.d) <= NEAR)).length;
  const out = {
    kind: 'none', day: null, slow: null, amount: null, slowAmount: null, range: null, confidence: 'Low', reasons: [], by: '', at: null, second: null, z: null,
    sellers: ten.length, comparable, stale: 0, readMore: all.length > 0 && all.length < MORE_SELLERS && total > readN
  };
  const cash = (ex) => money(ex, rates);
  const counts = plural(ten.length, 'seller') + ' read, ' + (opt.anyRoll ? '' : comparable + ' comparable, ') + (total >= LIMIT ? LIMIT + ' or more' : total) + ' listing' + (total === 1 ? '' : 's') + '.';
  if (!ten.length) { out.reasons.push('No priced listing.'); return out; }
  const adj = ten.map((r) => r.adj).sort((a, b) => a - b);

  const d = opt.high > 0 && opt.low > 0 && opt.high > opt.low ? null : dayPrice(rows, opt);
  if (!d) {
    const asked = opt.high > 0 && opt.low > 0 && opt.high > opt.low;
    const low = asked ? opt.low : opt.low > 0 ? Math.min(opt.low, adj[0]) : adj[0];
    const high = asked ? opt.high : adj[adj.length - 1];
    out.kind = asked ? 'range' : 'few';
    out.range = { low, high, lowAmount: listAs(low, rates, { rows: ten }), highAmount: listAs(high, rates, { rows: ten }) };
    out.reasons.push(counts);
    if (asked) out.reasons.push('Weaker items: ' + cash(low) + '. Cheapest ask with every searched line: ' + cash(high) + '. No price is measured between them.');
    else out.reasons.push('No day price: it needs ' + (opt.minSellers || MIN_SELLERS) + ' sellers. ' + (ten.length === 1 ? 'One ask: ' + cash(high) + '.' : 'Asks: ' + cash(adj[0]) + ' to ' + cash(high) + '.'));
    return out;
  }

  out.day = d.ex;
  out.by = d.by;
  out.at = d.at;
  out.stale = d.stale;
  out.amount = amountOf(d.held, rates) || listAs(d.ex, rates, { rows: ten, top: d.top });
  out.kind = out.amount.ex < LEAST ? 'least' : 'day';
  out.second = d.second;
  out.z = Math.log(out.amount.ex / d.second);
  const slow = opt.slow > 0 ? opt.slow : slowLevel(adj);
  // Two cheap asks can stand under a group at a far higher level. Read 2026-12-28: asks of 1, 1 and seven of 14 Exalted Orbs.
  if (slow > d.ex * SLOW_GAP && (out.kind === 'day' || slow >= LEAST)) { out.slow = slow; out.slowAmount = listAs(slow, rates, { rows: ten, top: slow * (1 + CUT) }); }

  const c = confidence({ exact: opt.exact, anyRoll: opt.anyRoll, total, sellers: ten.length, first: ten[0].ex, second: ten[1].ex, ex: d.ex, middle: ten[Math.max(2, Math.floor((ten.length - 1) / 2))].ex, complete: opt.complete, weak: opt.weak, limit: opt.limit, weaker: ten.every((r) => r.d != null && r.d < WEAKER), wall: d.by === 'wall' ? ten[2].ex / ten[1].ex : 0 });
  out.confidence = c.level;
  out.reasons.push(counts);
  const off = Math.round((d.ex / d.at - 1) * 100);
  const step = off === 0 ? 'Day price: at ' : 'Day price: ' + Math.abs(off) + '% ' + (off < 0 ? 'under ' : 'over ');
  const ask = ten.some((r) => Math.abs(r.adj / r.ex - 1) > 0.005) ? 'ask adjusted to this item' : 'ask';
  const age = d.hours == null ? '' : Math.floor(d.hours) + ' hours';
  const moved = out.amount.ex / d.ex - 1;
  const rounded = Math.abs(moved) < 0.045 ? '' : ' Rounded ' + (moved < 0 ? 'down' : 'up') + ' ' + Math.round(Math.abs(moved) * 100) + '% to ' + out.amount.text + '.';
  if (d.by === 'second') out.reasons.push(step + 'the second lowest ' + ask + ', ' + cash(d.at) + '.' + (d.measured ? ' The step comes from listings that were gone after a day.' : '')); // gone rate 2
  else if (d.by === 'stale') out.reasons.push(step + 'the lowest ' + ask + ' that has stood unsold for a day, ' + cash(d.at) + ' (' + age + ').');
  else if (d.by === 'unsold') out.reasons.push(step + 'the lowest ask as good as this item in the group of the lead lines, unsold for ' + age + ' at ' + cash(d.at) + '.');
  else if (d.by === 'list') out.reasons.push('Day price: the price of this unique in the price table, ' + cash(d.at) + '. The search is at the site limit of ' + LIMIT + ' matches.');
  else if (d.by === 'wall') out.reasons.push(step + 'the lowest of ' + d.n + ' equal asks, ' + (ask === 'ask' ? '' : 'adjusted to this item, ') + cash(d.at) + '. Two cheaper asks are bought first.');
  else if (d.by === 'better') out.reasons.push(step + (d.n === 1 ? 'the ask of a listing as good as this item or better, ' + cash(d.at) + '.' : 'the cheapest of ' + d.n + ' listings as good as this item or better, ' + cash(d.at) + '.'));
  else if (d.by === 'match') out.reasons.push(step + 'the cheapest listing with every searched line, ' + cash(d.at) + '.');
  else out.reasons.push(step + 'your own listing, unsold for ' + age + ' at ' + cash(d.at) + '.');
  if (out.kind === 'least') out.reasons[1] += ' That is under ' + LEAST + ' Ex, so the amount is ' + out.amount.text + '.';
  if (out.kind === 'day') out.reasons[1] += rounded + (out.amount.also ? ' ' + out.amount.text + ' is ' + out.amount.also + '.' : '');
  out.reasons.push(...c.why);
  return out;
}

// ---------- text for the card and the log ----------
// r: a result of sellPrice. chance: the text of sellThrough.chanceText, '' without a log.
// Returns [{ label, value }] in the order the card shows them.
function cardRows(r, chance) {
  if (!r || r.kind === 'none') return [];
  const rows = [];
  const add = (label, value) => rows.push({ label, value });
  const conf = () => add('Confidence', r.confidence + '. ' + r.reasons[0]);
  if (r.kind === 'day') {
    add('Sell in a day', r.amount.text);
    if (r.slowAmount && r.slowAmount.text !== r.amount.text) add('Slow sale', r.slowAmount.text);
    conf();
    add('Chance', String(chance || 'Not measured yet.').replace(/^Chance: /, '').replace(/^not/, 'Not'));
  } else if (r.kind === 'least') {
    add('List at', r.amount.text);
    if (r.slowAmount) add('Slow sale', r.slowAmount.text);
    conf();
  } else {
    add('Sell in a day', 'No price');
    if (r.kind === 'range') { add('Weaker items', r.range.lowAmount.text); add('Cheapest ask', r.range.highAmount.text); }
    else add(r.sellers === 1 ? 'One ask' : 'Asks', r.sellers === 1 || r.range.lowAmount.text === r.range.highAmount.text ? r.range.highAmount.text : r.range.lowAmount.text + ' to ' + r.range.highAmount.text);
    conf();
  }
  return rows;
}

module.exports = { heldAsk, amountOf, OWN_HOURS, OWN_NEAR, sellPrice, cardRows, dayPrice, listAs, wholeText, confidence, bySeller, usualCurrency, money, TEN, MIN_SELLERS, MORE_SELLERS, STALE_HOURS, SHIFT, SHIFT_MIN, SHIFT_MAX, UNDER, ROUND_UNDER, LEAST, SLOW_GAP, NEAR, LIMIT, WALL_GAP, WALL_ASKS };
