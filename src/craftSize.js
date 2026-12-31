'use strict';
// Size of a trade search. Without a login the trade site refuses a search over LIMIT: "Query is too complex".
//   sizeOf(body)   every stat filter, every filter of the filter groups, and the groups of the kinds "count" and "not": 1 for the first one,
//                  2 for each further one. The name, the base type and the listing status are not counted.
//   fit(body)      the same search inside the limit: { body, left }. left: what was taken out, in words for a check by hand.
//                  A search inside the limit comes back as it is.
// Measured on the searches of the 12-hour craft run from 2026-12-30T21:00Z to 2026-12-31T21:04Z: 42 accepted shapes reach 12 at most, each of the 25
// refusals has a search over 12. The site took larger searches on 2026-12-29. The weight of a further group fits these figures and is an estimate.
const LIMIT = 12;
const ELE = 'pseudo.pseudo_total_elemental_resistance';
const RES = new Set(['explicit.stat_3372524247', 'explicit.stat_4220027924', 'explicit.stat_1671376347']); // fire, cold, lightning
const groupCost = (n) => (n > 0 ? 2 * n - 1 : 0);
function sizeOf(body) {
  const q = (body && body.query) || {}, own = (q.stats || []).filter((g) => (g.filters || []).length);
  let n = groupCost(own.filter((g) => g.type !== 'and').length);
  for (const g of own) n += g.filters.length;
  for (const g of Object.values(q.filters || {})) n += Object.keys((g && g.filters) || {}).length;
  return n;
}
// The filters that go last, in this order: [group, filter, what to look at on the item].
const LAST = [['misc_filters', 'crafted', 'no crafted modifier'], ['misc_filters', 'desecrated', 'no desecrated modifier'], ['type_filters', 'ilvl', 'the item level'], ['type_filters', 'rarity', 'the rarity'], ['misc_filters', 'corrupted', 'not corrupted']];
function fit(body) {
  if (sizeOf(body) <= LIMIT) return { body, left: [] };
  const out = JSON.parse(JSON.stringify(body)), q = out.query, F = q.filters || {}, left = [];
  const over = () => sizeOf(out) > LIMIT;
  const type = (F.type_filters || {}).filters || {};
  const gone = [], drop = ([group, key, text]) => { const x = F[group] && F[group].filters; if (over() && x && x[key]) { const said = key === 'ilvl' ? 'item level ' + x[key].min + ' or higher' : text; left.push(said); gone.push({ x, key, value: x[key], said }); delete x[key]; } };
  // An item level of 1 is on every item. A base type has one category.
  if (type.ilvl && !(type.ilvl.min > 1) && !type.ilvl.max) delete type.ilvl;
  if (over() && q.type && type.category) delete type.category;
  // "1 of" a single line is that line.
  const and = q.stats.find((g) => g.type === 'and');
  if (over() && and) for (const g of q.stats) if (g.type === 'count' && g.filters.length === 1 && g.value && g.value.min === 1 && !g.value.max) and.filters.push(g.filters.pop());
  // The search for an explicit line finds a fractured one too.
  if (over()) for (const g of q.stats) if (g.type === 'count') { const own = new Set(g.filters.map((f) => f.id)); g.filters = g.filters.filter((f) => !/^fractured\./.test(f.id) || !own.has(f.id.replace(/^fractured\./, 'explicit.'))); }
  // A total of the elemental resistances next to the single resistances that reach most of it.
  const res = q.stats.find((g) => g.type === 'count' && g.filters.length && g.filters.every((f) => RES.has(f.id)));
  if (over() && and && res) {
    const total = and.filters.find((f) => f.id === ELE), least = Math.min(...res.filters.map((f) => (f.value && f.value.min) || 0)) * ((res.value && res.value.min) || 1);
    if (total && total.value && least >= 0.85 * total.value.min) { and.filters = and.filters.filter((f) => f !== total); left.push('elemental resistances of ' + total.value.min + '% together'); }
  }
  // Low rolls that must be absent.
  if (over()) for (const g of q.stats) if (g.type === 'not') {
    const low = g.filters.filter((f) => f.value && f.value.max != null);
    if (low.length) { g.filters = g.filters.filter((f) => !low.includes(f)); left.push(low.every((f) => RES.has(f.id)) ? 'no elemental resistance of ' + Math.max(...low.map((f) => f.value.max)) + '% or less' : 'no low roll of a wanted line'); }
  }
  drop(['misc_filters', 'fractured_item', 'no fractured modifier']);
  // The lines that must be absent.
  if (over() && q.stats.some((g) => g.type === 'not' && g.filters.length)) { for (const g of q.stats) if (g.type === 'not') g.filters = []; left.push('the line the craft adds is not on the item yet'); }
  LAST.forEach(drop);
  // A filter that fits again after a later step.
  for (const g of gone.reverse()) if (sizeOf(out) < LIMIT) { g.x[g.key] = g.value; left.splice(left.indexOf(g.said), 1); }
  q.stats = q.stats.filter((g) => g.type === 'and' || g.filters.length);
  return { body: out, left };
}
module.exports = { LIMIT, sizeOf, groupCost, fit };
