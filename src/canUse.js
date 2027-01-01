'use strict';
// What the character can use now: its level, Strength, Dexterity, Intelligence and Spirit against what a gem or an item needs.
// The steps, the Gems page and the Gear page read this file.
//   haveOf(o)               what the character has
//   skillCheck(H, g)        one skill or Spirit gem at a gem level
//   supportPlan(H, rows)    the support gems of a stage: which sockets the attributes allow, in the order they are worth it
//   spiritCheck(H, skill)   the Spirit of one more skill
//   itemLimits(needs, slot, worn)   the highest attribute requirement of a new piece for a slot
//   lackText(lacks)         the missing figures as one line
//   levelAim(name, at, H)   the gem level of a skill for a character level
// A state is 'yes', 'maybe' (an attribute total is not known, a scan of the character panel gives it) or 'no'.
const ledger = require('./ledger');

const ATTR = ['str', 'dex', 'int'];
const NAME = Object.assign({ spirit: 'Spirit', level: 'Level' }, ledger.ATTR_NAME);
const PER = ledger.GEMS.supportNeed || 5; // points of its attribute for each support gem in a socket
const CAP_AGE = 2;                        // levels the capacity line of the skills panel counts for
const WORST = ['yes', 'maybe', 'no'];
const worst = (list) => WORST[Math.max(0, ...list.map((s) => WORST.indexOf(s)))];

// o: { needs: gearPlan.needsOf(), level, cap: { caps: { str: [used, most] }, level } the capacity line of the last scan, owned: [skills in hand],
//      marked: { str: n } support gems in the sockets of these skills, stale: the saved worn items are not the worn ones, so their attributes are not sure }
// Result: { level, attrs: { str: { low, high, known } } or null, supports: { str: { used, low, high } }, spirit: { total, used, free, from } or null, C, owned }
function haveOf(o) {
  const N = o.needs || {}, A = N.attrs && N.attrs.have ? N.attrs : null, known = !!A && A.known !== false, seen = o.cap && Math.abs((o.cap.level || 0) - (o.level || 0)) <= CAP_AGE ? o.cap.caps || {} : {};
  const attrs = {}, supports = {}, gear = o.stale && !known && N.ledger ? ledger.gearSums(N.ledger.equipped).stats : {};
  for (const k of ATTR) {
    let low = A ? Math.round(known ? A.have[k] || 0 : Math.max(0, A.low[k] - (gear[k] || 0))) : 0, high = A ? Math.round(known ? (A.have[k] || 0) + (A.flex || 0) * 5 : A.high[k]) : Infinity;
    if (seen[k] && !known) { // the panel shows a capacity of one gem for each 5 points
      const a = seen[k][1] * PER, b = a + PER - 1;
      [low, high] = Math.max(low, a) <= Math.min(high, b) ? [Math.max(low, a), Math.min(high, b)] : [a, b];
    }
    const used = Math.min(Math.floor(high / PER), Math.max((o.marked || {})[k] || 0, seen[k] ? seen[k][0] : 0));
    attrs[k] = { low, high, known: low === high };
    supports[k] = { used: Number.isFinite(used) ? used : 0, low: Math.floor(low / PER), high: Math.floor(high / PER) };
  }
  const C = N.ledger || null, t = C ? ledger.totals(C).spirit : null, owned = [...new Set(o.owned || [])];
  let spirit = null;
  if (t && t.total != null) {
    const sum = ledger.spiritFor(C, owned), used = C.reserved == null ? sum : C.reserved;
    spirit = { total: Math.round(t.total), used: Math.round(used), free: Math.round(t.total - used), from: C.reserved == null ? 'gems' : 'panel' };
  }
  return { level: o.level || 1, attrs: A || Object.keys(seen).length ? attrs : null, supports, spirit, C, owned };
}

// g: { name, level: the lowest gem level that can be cut, spirit: true for a gem that reserves Spirit }.
// Result: { state, lacks: [{ key, need, have }], top: the highest gem level the character can use, needs: { int: 22 } at the lowest level }
function skillCheck(H, g) {
  const level = Math.max(1, g.level || 1), lacks = [], states = [], needs = {};
  let top = ledger.maxGemLevel(H.level);
  for (const k of ATTR) {
    const share = ledger.shareOf(g.name, k), need = ledger.gemNeed(share, level), at = H.attrs && H.attrs[k];
    if (!share) continue;
    if (need) needs[k] = need;
    if (!at) { if (need) states.push('maybe'); continue; }
    top = Math.min(top, Math.max(0, ledger.gemLevelAt(share, at.known ? at.low : at.high, top)));
    if (need > at.high) lacks.push({ key: k, need, have: at.high, most: !at.known });
    states.push(need > at.high ? 'no' : need > at.low ? 'maybe' : 'yes');
  }
  const s = spiritCheck(H, g.name);
  if (s) { states.push(s.state); if (s.state === 'no') lacks.push({ key: 'spirit', need: s.need, have: s.have }); }
  return Object.assign({ state: worst(states), lacks, top, needs }, s && s.cost ? { spirit: s } : null);
}
// The Spirit of one more skill: { cost, state, free, need, have, off }. off: Spirit that other skills have to give back first. null: it reserves none or no total is known.
function spiritCheck(H, skill) {
  if (!H.spirit || !H.C) return null;
  const now = ledger.spiritFor(H.C, H.owned), all = ledger.spiritFor(H.C, H.owned.concat(skill)), cost = Math.round(all - now), S = H.spirit;
  if (!(cost > 0)) return null;
  if (cost <= S.free) return { cost, state: 'yes', free: S.free, off: 0 };
  // More is reserved than one of each skill needs: further minions hold the rest.
  return all <= S.total ? { cost, state: 'yes', free: S.free, off: cost - S.free } : { cost, state: 'no', free: S.free, need: cost, have: S.free, off: 0 };
}

// The open sockets for support gems in the order they are filled: the main skill first, then the skills in hand, then the others.
// rows: [{ skill, have, main, gate: the check of the skill when it is not 'yes', supports: [{ name, attr, have, later }] }]. Result: Map 'row index|support index' -> { state, key, need, have }.
function supportPlan(H, rows) {
  const out = new Map(), used = Object.fromEntries(ATTR.map((k) => [k, H.supports[k].used])), rank = (r) => (r.main ? 0 : r.have ? 1 : 2);
  const order = rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i);
  for (const { r, i } of order) (r.supports || []).forEach((s, j) => {
    if (s.have || s.later || !ATTR.includes(s.attr)) return;
    const gate = r.gate; // its skill cannot be used yet, or it is not sure
    if (gate && gate.state === 'no') { out.set(i + '|' + j, { state: 'no', via: gate.via || 'It waits for ' + r.skill }); return; }
    const c = H.supports[s.attr], n = used[s.attr] + 1, at = H.attrs && H.attrs[s.attr];
    const state = !at ? 'maybe' : n <= c.low ? 'yes' : n <= c.high ? 'maybe' : 'no';
    if (state !== 'no') used[s.attr] = n;
    if (gate && gate.via && state === 'yes') { out.set(i + '|' + j, { state: 'maybe', via: gate.via }); return; }
    out.set(i + '|' + j, { state, key: s.attr, need: n * PER, have: at ? at.high : null, most: !!at && !at.known });
  });
  return out;
}

// The highest Strength, Dexterity and Intelligence a new piece can ask for: { str: 7, dex: 26, int: 60 }. The attributes of the piece that comes off do not count.
// null: the totals are not known at all, or a worn piece takes the requirements away. times: a keystone multiplies the need of a Martial Weapon.
function itemLimits(needs, slot, worn, weapon) {
  const C = needs && needs.ledger, A = needs && needs.attrs;
  if (!C || !A || !A.have) return null;
  const rest = ledger.withPiece(C.equipped, slot, null, (ledger.listOf(C.equipped[slot]).indexOf(worn) + 1 || 1) - 1), G = ledger.gearSums(worn ? rest : C.equipped);
  if (G.stats.no_req_all) return null;
  const own = worn ? ledger.itemSums(worn, slot).stats : {}, known = A.known !== false, times = weapon ? ledger.stonesOf(C, G).weaponReq || 1 : 1, out = {};
  for (const k of ATTR) {
    if (weapon && k === 'str' && G.stats.no_req_str_weapon) continue;
    out[k] = Math.max(0, Math.floor(((known ? (A.have[k] || 0) + (A.flex || 0) * 5 : A.high[k]) - (needs.loose ? 0 : own[k] || 0)) / times));
  }
  return out;
}

// The gem level of a skill at a character level, the highest one that level can use: { level, at: the character level, needs: [{ key, need }], fits: the highest level
// the known attributes allow, null when a total is not known, short: [{ key, need, have }], next: { level, at, needs } or null at level 20 }.
function levelAim(name, at, H) {
  const level = ledger.maxGemLevel(at), from = ledger.GEMS.levelReq[level], keys = ATTR.filter((k) => ledger.shareOf(name, k));
  const needsAt = (n) => keys.map((key) => ({ key, need: ledger.gemNeed(ledger.shareOf(name, key), n) })).filter((x) => x.need), needs = needsAt(level);
  const known = !!(H && H.attrs) && keys.every((k) => H.attrs[k] && H.attrs[k].known);
  return { level, at, needs, fits: known ? Math.min(level, ...keys.map((k) => ledger.gemLevelAt(ledger.shareOf(name, k), H.attrs[k].low, level))) : null, short: known ? needs.filter((x) => x.need > H.attrs[x.key].low).map((x) => Object.assign({ have: H.attrs[x.key].low }, x)) : [], next: from ? { level: level + 1, at: from, needs: needsAt(level + 1) } : null };
}

// How a missing figure can be reached: { key, need, have }.
function wayText(l) {
  const gap = l.need - (l.have || 0), n = Math.ceil(gap / 5);
  return ATTR.includes(l.key) && l.have != null ? 'Set ' + n + ' attribute node' + (n === 1 ? '' : 's') + ' to ' + NAME[l.key] + ' or wear +' + gap + ' ' + NAME[l.key] : l.key === 'spirit' ? 'It needs more Spirit from gear or a quest' : '';
}
const lackOne = (l) => NAME[l.key] + ' ' + l.need + ' needed, ' + (l.have == null ? 'the total is not known' : l.have + (l.most ? ' at most' : '') + (l.key === 'spirit' ? ' free' : ' there'));
const lackText = (lacks) => (lacks || []).map(lackOne).join('. ');

module.exports = { haveOf, skillCheck, supportPlan, spiritCheck, itemLimits, levelAim, lackText, wayText, worst, ATTR, NAME, PER };
