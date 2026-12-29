'use strict';
// The offers of the Favours window (Ritual) with their prices, for the scan key. The items come from src/offerMatch.js.
// The game shows the tribute cost of an offer under the pointer only, so the cost is no part of the result.
//   isOpen(text)     the text of the scan has the title of the window and the tribute
//   tribute(text)    the tribute the player has, or null
//   altars(text)     { done, all }: the altars of the map, or null
//   rate(o)          { title, sub, rows, steps, pick, best, take, text, asOf, tags }, the form of the reward window (renderer/rune.js)
//     o: { found: result of offerMatch.find, table: price table of src/runeshape.js, uniques: table of src/uniquePrices.js, tribute, altars, divine }
//     steps: what to do in order, { head, text }. The first one is the next move
// The rules behind the steps, read 2026-12-29 (allthings.how and rankedboost.com for 1.0, guides-factory.com for 1.0.1, poe2db.tw):
//   A defer costs 10% of the original cost and takes 6% of it off. Two older pages say 15% and 10%. The atlas node Patient Devotion halves the cost.
//   A deferred offer stays through a reroll and comes back in a later map. When it is not deferred again in a map it loses one step of the
//   discount, and with no discount left it is gone. A reroll costs about 1,000 tribute and takes every offer that is not deferred.
//   Tribute that is not spent is lost at the end of the map. Offered to the King it counts toward An Audience with the King.
const { norm, fmt } = require('./runeshape');

const HIGH = 59, TAKE = 17, LOW = 2.8; // Exalted Orbs, the limits of the Runeshape rewards
const MAX_ROWS = 9;
const REROLL = 1000, KEEP = 1000; // tribute: the cost of a reroll, and what stays for the defers after it

const isOpen = (text) => /\bfavou?rs\b/i.test(text) && /\btribute\b/i.test(text);
function tribute(text) {
  const m = /(\d[\d,. ]*)\s*tribute\b/i.exec(text), n = m ? Number(m[1].replace(/\D/g, '')) : NaN;
  return n >= 0 && n < 1e7 ? n : null;
}

// The game shows "2/3" beside the tribute at the foot of the screen. A charm has "1/2" there.
function altars(text) {
  const m = /^\s*([0-9])\/([3-9])\s*$/m.exec(text);
  return m && +m[1] <= +m[2] ? { done: +m[1], all: +m[2] } : null;
}

// What to do, in order. rows: all offers, the best first. Labels of equal offers carry their number.
const named = (rows, most) => rows.slice(0, most).map((r) => r.label + (r.count > 1 ? ' (' + r.count + ')' : '')).join(', ') + (rows.length > most ? ' and ' + (rows.length - most) + ' more' : '');
function stepsOf(rows, have, map) {
  const out = [], step = (head, text, price) => out.push({ head, text, price: price || '' }), sure = rows.filter((r) => r.tier !== 'Check' && r.tier !== '?'), t = have == null ? '' : have.toLocaleString('en-US');
  const fresh = sure.filter((r) => !r.deferred), framed = sure.filter((r) => r.deferred), of = (list, from, to) => list.filter((r) => r.total >= from && r.total < (to || Infinity));
  if (map && map.done < map.all) step('Finish the altars', 'Finish the other altars first, ' + map.done + ' of ' + map.all + ' are done. Each one adds tribute.');
  for (const r of rows.filter((x) => x.tier === 'Check' && !x.deferred && x.most >= HIGH).slice(0, 2)) step('Check ' + r.label, r.label + ': point at it and press Ctrl+D. It can be worth ' + fmt(r.most) + ' Ex.', 'up to ' + fmt(r.most) + ' Ex');
  for (const r of of(framed, HIGH).slice(0, 2)) step('Buy or defer again: ' + r.label, r.label + ': buy it' + (t ? ' if it costs up to ' + t + ' tribute' : ' if you have the tribute') + '. If not, defer it again.', r.price);
  for (const r of of(fresh, HIGH).slice(0, 3)) step('Buy or defer ' + r.label, r.label + ': buy it' + (t ? ' if it costs up to ' + t + ' tribute' : ' if you have the tribute') + '. If not, defer it now.', r.price);
  const keep = of(fresh, TAKE, HIGH);
  if (keep.length) step('Defer ' + named(keep, 1), 'Defer before a reroll: ' + named(keep, 4) + '.', keep.length === 1 ? keep[0].price : '');
  // A reroll leaves tribute for the offers that have to be deferred again.
  const again = of(framed, LOW, HIGH), hold = framed.some((r) => r.total >= LOW) ? KEEP : 0;
  if (have == null || have >= REROLL + hold) step('Reroll', 'Reroll for about ' + REROLL.toLocaleString('en-US') + ' tribute if the dice has a number. Then press the scan key again.');
  if (again.length) step('Defer again: ' + named(again, 1), 'Once in this map, defer again or buy: ' + named(again, 4) + '.' + (have != null && have >= REROLL && have < REROLL + hold ? ' Do not reroll before that.' : ''));
  const drop = framed.filter((r) => r.total < LOW), small = of(fresh, LOW, TAKE);
  if (small.length) step('Buy small offers', 'With tribute left at the end of the map, buy or defer: ' + named(small, 4) + '.');
  if (drop.length) step('Let go', 'Not worth another defer: ' + named(drop, 3) + '.');
  step('Offer the rest to the King', 'Offer the last tribute to the King. It is lost when you leave the map.');
  return out;
}

// The prices one name can have: { low, high, few } or null. few: the number of listings when it is under 10.
function priceOf(name, table, uniques) {
  const list = uniques && uniques.items && uniques.items[name];
  if (Array.isArray(list) && list.length) {
    const some = (l, f) => (l.some(f) ? l.filter(f) : l), l = some(some(list.filter((x) => x && x.ex > 0), (x) => !x.corrupted), (x) => !/^Rune(?:forged|mastered) /.test(x.base));
    if (l.length) { const x = l.reduce((a, b) => (b.ex < a.ex ? b : a)); return { low: x.ex, high: x.ex, few: x.listings > 0 && x.listings < 10 ? x.listings : 0 }; }
  }
  // A tablet has a price for each rarity.
  const v = ['', ' normal', ' magic', ' rare'].map((s) => table && table.byKey.get(norm(name) + s)).filter(Boolean).map((e) => e.value);
  return v.length ? { low: Math.min(...v), high: Math.max(...v), few: 0 } : null;
}
// Several names with one picture: "Exalted Orb, Greater, Perfect" and "Uncut Skill Gem (Level 1 to 20)".
function labelOf(names) {
  const level = names.map((n) => /^(.*) \(Level (\d+)\)$/.exec(n));
  if (names.length > 1 && level.every(Boolean)) { const l = level.map((m) => +m[2]); return level[0][1] + ' (Level ' + Math.min(...l) + ' to ' + Math.max(...l) + ')'; }
  const plain = names.slice().sort((a, b) => a.length - b.length)[0];
  return names.length > 1 && names.every((n) => n.endsWith(plain)) ? plain + ', Greater, Perfect' : names.join(' or ');
}
const bandOf = (v) => (v >= HIGH ? 'High' : v >= TAKE ? 'Take' : v >= LOW ? 'Low' : 'Skip');

function rate({ found, table, uniques, tribute: have, altars: map, divine }) {
  const groups = new Map();
  for (const o of found.offers) {
    if (!o.names.length) continue;
    const names = o.other ? [...new Set(o.names.concat(o.other))] : o.names, key = names.join('|') + '|' + o.deferred + '|' + o.stack, g = groups.get(key);
    if (g) g.count++; else groups.set(key, { names, deferred: o.deferred, stack: o.stack, count: 1 });
  }
  const rows = [...groups.values()].map((g) => {
    const all = g.names.map((n) => priceOf(n, table, uniques)), known = all.filter(Boolean), low = known.length ? Math.min(...known.map((p) => p.low)) : null, high = known.length ? Math.max(...known.map((p) => p.high)) : null;
    const open = known.length < all.length || (known.length > 0 && bandOf(low) !== bandOf(high)), band = low == null ? '?' : open ? 'Check' : bandOf(low);
    const tag = band === 'Check' || band === '?' ? 'Ctrl+D' : band === 'High' ? 'Buy or defer' : g.deferred ? (band === 'Skip' ? 'Let go' : 'Defer again') : band === 'Take' ? 'Defer' : band === 'Low' ? 'Leftovers' : 'Skip';
    const note = [g.deferred ? 'deferred' : '', g.count > 1 ? g.count + ' of them, price of each' : g.stack ? 'price of one' : '', known.length === 1 && known[0].few ? known[0].few + ' listed' : ''].filter(Boolean).join(', ');
    const price = low == null ? 'no price' : fmt(low) + (fmt(high) !== fmt(low) ? ' to ' + fmt(high) : '') + ' Ex';
    return { label: labelOf(g.names), name: g.names[0], qty: 1, count: g.count, deferred: g.deferred, total: low, most: high, tier: band, tag, note, price, known: low != null };
  });
  // The best sure price first. An open one stands by its lowest price.
  rows.sort((a, b) => (b.total == null ? -1 : b.total) - (a.total == null ? -1 : a.total));
  const worth = rows.filter((r) => r.tier !== 'Skip'), skip = rows.filter((r) => r.tier === 'Skip'), shown = worth.slice(0, MAX_ROWS), hidden = worth.length - shown.length;
  const line = (label, price, tag, tier) => ({ label, name: '', qty: 1, total: null, tier, tag, note: '', price, known: false });
  if (hidden) shown.push(line(hidden + ' more', '', '', 'Low'));
  if (skip.length) shown.push(line(skip.length <= 3 ? skip.map((r) => r.label).join(', ') : skip.length + ' other offers', 'under ' + fmt(LOW) + ' Ex', 'Skip', 'Skip'));
  if (found.unknown) shown.push(line(found.unknown + (found.unknown === 1 ? ' offer' : ' offers') + ' without a known picture', '', 'Ctrl+D', '?'));
  const best = worth.find((r) => r.tier !== 'Check' && r.tier !== '?'), take = !!best && best.total >= TAKE, top = take && divine > 0 && best.total >= divine;
  const steps = found.offers.length || found.unknown ? stepsOf(rows, have, map) : [], pick = steps.length ? { say: top && steps[0].head.endsWith(best.label) ? 'Very valuable. ' : 'Next: ', label: steps[0].head, price: steps[0].price } : null;
  return {
    title: 'Ritual offers', sub: (have != null ? 'Tribute ' + have.toLocaleString('en-US') + '. ' : '') + (table && table.asOf ? 'Prices of ' + table.asOf : ''), tags: true, pick, steps, rows: shown, best: best ? best.label : '', take, asOf: table ? table.asOf : '',
    text: 'Ritual: ' + (steps.length ? 'next: ' + steps[0].head + (steps[0].price ? ' (' + steps[0].price + ')' : '') : 'no offer seen')
  };
}

module.exports = { isOpen, tribute, altars, rate, priceOf, labelOf };
