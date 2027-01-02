'use strict';
// How many of each minion a stage should have and how much Spirit that uses.
//   planOf(C, o)   C: the model of src/ledger.js. o: { phase, live, counts: typed by the player, level }
// null for a stage without a minion that reserves Spirit for each one. Else {
//   total, from: 'panel' | 'estimate' | 'guide', used, free, one: the Spirit with one of each, inUse: reserved by the last scan or null,
//   rows: [{ name, count, each, spirit, main, from: 'typed' | 'guide' | 'rest' | 'one' | 'free', free: how many need no Spirit, off, lack: Spirit it is short, why, item: an item grants the skill }],
//   next: { name, lack } the Spirit for one more of the main minion, fits: [{ name, n }] what the free Spirit still holds }
// The order: what the player typed or the guide states, one of the main minion, one of each other skill in the order of the guide (in a minion build the minions
// stand before the buffs), then the rest of the
// Spirit for the main minion. A skill with no room is off. The main minion: the main skill of the stage, else the minion with the most support gems.
const gemData = require('./gemData');
const ledger = require('./ledger');

const nameOf = (s) => gemData.nameOf(s, 'skill'), fold = (s) => gemData.fold(nameOf(s) || s);
const MOST = 60; // more of one minion than any total of Spirit holds

// The Spirit entry of a gem: per minion, by the monster in it, or neither.
function entryOf(gem) {
  const b = gemData.boundOf(gem), n = b ? b.gem : nameOf(gem), k = n && gemData.skillOf(n), e = n && gemData.spiritEntry((k && k.binds) || n);
  return !e ? null : { each: e.per === 'minion' || (!!e.byMonster && !e.percentOfMaximum), bound: !!e.byMonster, free: e.freeMinions || 0, item: !!k && k.from === 'item' };
}
// The model for a stage that is not the current one: its gems at the highest level of that stage, its passives, no scan.
function modelFor(C, o) {
  if (o.live) return C;
  return Object.assign({}, C, { gems: o.phase.gems || [], phase: o.phase, level: o.level, gemLevels: {}, tree: null, reserved: null });
}
// The Spirit the guide states for the stage, null without one.
function statedOf(C, phase) {
  const l = (C.build && C.build.phases) || [], S = (C.profile || {}).spirit;
  return phase.spirit || (phase === l[l.length - 1] && S && S.have && (C.build.preset || C.profile.address) ? S.have : null);
}

function planOf(C, o) {
  const phase = o.phase, gems = (phase.gems || []).map((g) => [g[0], g[1] || [], g[2]]), M = modelFor(C, o), E = new Map(gems.map(([s]) => [s, entryOf(s)]));
  const minions = [...E].filter(([, e]) => e && e.each).map(([s]) => s);
  if (!minions.length) return null;
  const calc = ledger.spiritCalc(M), stated = o.live ? null : statedOf(C, phase), total = stated || calc.total;
  if (!(total > 0)) return null;
  const typed = o.counts || {}, said = phase.counts || {}, given = (s) => (typed[s] > 0 ? ['typed', typed[s]] : said[s] > 0 ? ['guide', said[s]] : null), n = Object.fromEntries(minions.map((s) => [s, given(s) ? given(s)[1] : Math.max(1, E.get(s).free)]));
  const first = calc.need(gems, n, total), row = new Map(first.rows.map((r) => [r.name, r])), candidates = first.rows.map((r) => r.name), seen = new Set(candidates);
  const unknown = (s) => { const r = row.get(s); return !!r && r.amount == null && !(r.low > 0); };
  const cost = (on, counts) => calc.need(gems.filter(([s]) => !seen.has(s) || on.has(s)), counts, total).amount;
  // ---- the main minion ----
  const skill = ledger.mainSkill(C.build, phase, C.profile), sups = (s) => Math.max(0, ...gems.filter((g) => g[0] === s).map((g) => g[1].length)), can = minions.filter((s) => seen.has(s));
  const main = can.find((s) => s === skill) || can.find((s) => skill && fold(s) === fold(skill)) || (((C.build || {}).style === 'minion' || (C.profile || {}).kind === 'minion') && !gems.some(([s]) => skill && fold(s) === fold(skill)) ? can.filter((s) => !E.get(s).free).sort((a, b) => sups(b) - sups(a))[0] : null) || null;
  // The monster of a bound gem without a name in it: the one the player set, the one of the stage, the one of the build data.
  const monsterOf = (s) => { const b = gemData.boundOf(s); return !b || !/\{\d*\}/.test(s) ? '' : (s === main && ((C.build || {}).settings || {}).minion) || ((phase.bound || []).find((x) => x.skill === b.gem) || {}).monster || (s === main && (C.profile || {}).minion) || ''; };
  // ---- what is on ----
  const on = new Set(), summoner = (C.build || {}).style === 'minion' || (C.profile || {}).kind === 'minion', helps = (s) => !summoner || E.get(s) && E.get(s).each || ((gemData.skillOf(nameOf(s)) || {}).tags || []).includes('Minion'), order = [main].concat(candidates.filter(helps), candidates.filter((s) => !helps(s))).filter((s, i, l) => s && l.indexOf(s) === i), off = new Map();
  for (const s of order) {
    const now = on.size ? cost(on, n) : 0, then = cost(new Set([...on, s]), n);
    if (then <= total || (unknown(s) && now < total)) on.add(s); else off.set(s, Math.round(then - total));
  }
  let used = on.size ? cost(on, n) : 0;
  const more = (s) => { const t = cost(on, Object.assign({}, n, { [s]: n[s] + 1 })); return t > used ? t : null; };
  if (main && on.has(main) && !given(main) && !unknown(main)) for (let t = more(main); t != null && t <= total && n[main] < MOST; t = more(main)) { n[main]++; used = t; }
  // ---- the list ----
  const free = Math.round(total - used), list = calc.need(gems.filter(([s]) => !seen.has(s) || on.has(s)), n, total), at = new Map(list.rows.map((r) => [r.name, r]));
  const rows = order.map((s) => {
    const r = at.get(s) || row.get(s), e = E.get(s), each = e && e.each ? (r.each != null ? r.each : r.amount != null ? r.amount : null) : null, g = given(s), rest = s === main && !g;
    return Object.assign({
      name: s, monster: unknown(s) ? '' : monsterOf(s), count: e && e.each ? (unknown(s) && !g ? null : n[s]) : 1, each: unknown(s) ? null : each, spirit: off.has(s) ? 0 : unknown(s) ? null : Math.round(r.amount != null ? r.amount : r.low || 0),
      main: s === main, from: g ? g[0] : rest ? 'rest' : e && e.free && n[s] === e.free ? 'free' : 'one', minion: !!(e && e.each)
    }, e && e.free ? { free: e.free } : null, off.has(s) ? { off: true, lack: off.get(s) } : null, unknown(s) ? { why: r.why } : null, r.life ? { life: r.life } : null, e && e.item ? { item: !ledger.isGranted(M, s) } : null);
  });
  const fits = main && on.has(main) && !unknown(main) && !given(main) ? [] : minions.filter((s) => on.has(s) && !unknown(s) && !E.get(s).free).map((s) => { const t = more(s), one = t == null ? 0 : t - used; return { name: s, n: one > 0 ? Math.floor(free / one) : 0 }; }).filter((x) => x.n > 0);
  const t = main && on.has(main) && !unknown(main) ? more(main) : null;
  return {
    total: Math.round(total), from: stated ? 'guide' : calc.from, used: Math.round(used), free, one: Math.round(first.amount), inUse: o.live && C.reserved != null ? Math.round(C.reserved) : null,
    rows, main, open: rows.filter((r) => r.why).map((r) => r.name), fits, next: t != null && t > total ? { name: main, lack: Math.round(t - total) } : null
  };
}

module.exports = { planOf };
