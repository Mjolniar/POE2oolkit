'use strict';
// The link of the trade search button: the listings that have the item's own modifiers, each at 90% of its roll or more
// (priceCheck.exactLines). A Rare item with 6 modifiers seldom has a listing with all 6, so the search asks again with one line less.
// The lead lines (weight 3 in the price check) stay in every search.
//   steps(p)          [{ have, of, body }] in the order they run: all lines, then one less each. 3 searches at most
//   find(p, search)   { url, total, have, of } of the first step with a listing, or null. search(body) is the search of the price check
//                     (priceCheck.makeMarket). An answer with an error ends it: the caller opens the link of the check
// Uniques and tablets have no steps: the link of their check asks for all rolls already.
const priceCheck = require('./priceCheck');

const MOST = 3;  // searches for one press
const LINES = 8; // lines in one search

function steps(p) {
  if (!p || !p.ok || p.unique || p.tablet) return [];
  const lines = priceCheck.exactLines(p).sort((a, b) => (b.lead ? 1 : 0) - (a.lead ? 1 : 0)).slice(0, LINES), of = lines.length, out = [];
  let lead = lines.filter((k) => k.lead), rest = lines.filter((k) => !k.lead);
  if (!rest.length) { rest = lead; lead = []; } // only lead lines: any of them can be the one that is left out
  for (let have = of; have > 0 && out.length < MOST && (have === of || (have >= Math.max(2, of / 2) && have >= lead.length)); have--) {
    out.push({ have, of, body: priceCheck.buildQuery(p, lines, 'securable', { loose: { must: lead, lead: [], leadMin: 0, rest, min: have - lead.length }, anyLevel: true }) });
  }
  return out;
}
async function find(p, search) {
  for (const s of steps(p)) {
    const r = await search(s.body);
    if (!r || r.error || r.cancelled) return null;
    if (r.total > 0) return { url: r.url, total: r.total, have: s.have, of: s.of };
  }
  return null;
}

module.exports = { steps, find };
