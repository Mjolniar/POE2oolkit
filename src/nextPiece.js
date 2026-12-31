// "Find next piece of gear": the slot where a cheap piece brings the most at the current level, and one trade search for it. The program sends no search,
// the button opens the address in the browser.
// The search asks for what the character can equip (level, attributes), under a highest price, and for a number of the stats the build uses and the character
// lacks: "2 of these lines", each with a lowest roll. Every line at its lowest roll brings the same worth, so any 2 of them are better than the worn piece.
// The site refuses a weighted sum, and any search over ROOM filters, from a browser without a login. The order of the slots and the weights are estimates.
const gearPlan = require('./gearPlan'), ledger = require('./ledger'), tradeLink = require('./tradeLink');
const G = gearPlan.parts, ATTR = ['str', 'dex', 'int'], ELE = ['fire', 'cold', 'lightning'];

const SLOTS = ['weapon', 'offhand', 'quiver', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring'];
const MOST = 8;        // lines a search looks at
const ROOM = 12;       // filters of a search without a login: stat filters, site filters and one for each count group. Of 137 craft searches since 2026-12-30 all up to 12 passed, all over 12 were refused
const LINES = 4;       // lines a search has room for, at least
const NEED_REQ = (level) => level * 2 + 10; // no armour piece of a level asks for more of an attribute: the highest of 97 copied pieces was 2 x level - 1
const ON = 0.25, RARE = 0.1; // the part of the listings with a certain line, and with a skill level or Spirit (estimates, for the number of lines alone)
const LEAST = 0.12;    // a line worth less than this part of the best one is left out
const SHORT = 3;       // the worth of a point of a resistance or an attribute the character is short of, as in power() of gearPlan.js
const ROLL = 0.55;     // the part of the best roll of the level a cheap piece has on its lines
const FALLS = 0.04;    // what the own figures of a piece fall behind for each level under the character's
const BEHIND = 25;     // levels counted for that
const GOOD = 0.5;      // the least worth of the lines of a search: this part of two good prefixes and two good suffixes of the level. 6 of the first 10 listings of a helmet search at level 18 reached it (2026-12-31)
const LOW = 0.2;       // the same for the wider search
const STRONG = 0.8;    // a worn piece with this part of them stays: a ring with 106% at level 18 had no better listing up to 1 Exalted (2026-12-31)
const FIXED = 60;      // under this level nearly nobody lists one certain base (Rattling Sceptre up to level 18: none at any price, 2026-12-31)
const CURRENCY = { exalted: 'Exalted Orb', chaos: 'Chaos Orb', divine: 'Divine Orb' };
const LABEL = { exalted: 'Exalted', chaos: 'Chaos', divine: 'Divine' };
const START = { max: 1, cur: 'exalted' };

// A stat the build has no use for while it levels: Item Rarity, critical hits of the character in a minion build, a line for a defence the build does not use.
const idle = (k, build) => k === 'rarity' || (/^crit_/.test(k) && G.levelKeysOf(build).includes('lvl_minion')) || (k === 'arm_ele' && !G.defProps(build).includes('Armour')) || (/^deflect/.test(k) && !G.defProps(build).includes('Evasion Rating'));
const figure = (item, prop) => parseFloat(String(((item || {}).props || {})[prop] || '').replace(/,/g, '')) || 0;
const nameOf = (item) => (item ? item.name || item.base || '' : '');

// The worth of v points of a stat for the character without the worn piece. ctx: without() of gearPlan.js.
function worthOf(k, v, build, ctx) {
  const w = build.weights || {}, el = k.startsWith('res_') ? k.slice(4) : '';
  if (ELE.includes(el) && ctx.res) { const part = Math.min(v, Math.max(0, gearPlan.CAP - (ctx.res[el] || 0))); return part * Math.max(SHORT, w[k] || 0) + (v - part) * 0.3; }
  if (ATTR.includes(k) && ctx.attrs) { const part = Math.min(v, Math.max(0, (ctx.attrs.need[k] || 0) - (ctx.attrs.have[k] || 0))); return part * Math.max(SHORT, w[k] || 0) + (v - part) * (w[k] || 0) * 0.25; }
  if (/^lvl_/.test(k)) return G.levelKeysOf(build).includes(k) ? v * G.weightOf(build, 'lvl_skill') : 0;
  return v * (w[k] || 0);
}

// What a search for a slot looks at. null for a slot with no item class.
function lookAt(o, row) {
  const build = G.forStage(o.build, o.phase, o.needs), slot = row.slot, worn = row.item || null, cls = (worn && worn.itemClass) || G.PIECE_CLASS[slot] || G.classAt(build, slot, o.phase), cat = G.categoryAt(build, slot, worn, o.phase);
  if (!cls || !cat) return null;
  const kind = G.kindAt(slot, cat), hits = kind === 'weapon' && !build.levelKeys && !build.noAttack, own = G.idsAt(build, slot, o.level), stats = worn ? gearPlan.itemStats(worn, build).stats : {}, attrs = o.needs && o.needs.attrs;
  const ctx = worn ? gearPlan.without(o.needs, worn, true) : { res: (o.needs || {}).res, attrs: attrs ? { need: attrs.need || {}, have: Object.fromEntries(ATTR.map((k) => [k, G.leastOf(attrs, k)])) } : null };
  const sides = G.sidesOf(cls), lines = [];
  for (const k of Object.keys(gearPlan.STAT_ID)) {
    if (k === 'res_ele' || k === 'charm_slots' || idle(k, build) || G.LOCAL_DEF.has(k) || (hits && G.WEAPON_LOCAL.has(k))) continue;
    const top = G.reachOf(cls, k, o.level), ids = G.idOf(k, own);
    if (!isFinite(top) || !(top > 0) || !ids.length) continue;
    const worth = worthOf(k, top, build, ctx);
    if (worth > 0) lines.push({ key: k, ids, top, worth, each: worth / top, side: sides.get(k) || '' });
  }
  lines.sort((a, b) => b.worth - a.worth);
  const least = lines.length ? lines[0].worth * LEAST : 0;
  return { build, slot, worn, cls, cat, kind, hits, stats, ctx, lines: lines.filter((x) => x.worth >= least) };
}

// The estimated gain of a cheap piece: two prefixes and two suffixes at a middling roll against the lines of the worn piece, and what the own figures
// of the worn piece (damage, Armour, Energy Shield) are behind the level.
function gainOf(L, level) {
  const best = ['p', 's'].flatMap((side) => L.lines.filter((x) => x.side === side).slice(0, 2)), has = L.lines.reduce((n, x) => n + (L.stats[x.key] || 0) * x.each, 0), late = Math.max(0, Math.min(BEHIND, (level || 0) - (((L.worn || {}).req || {}).level || 0))) * FALLS;
  const base = !L.worn ? 0 : L.hits ? ((gearPlan.dpsOf(L.worn, L.build) || {}).weighted || 0) * 1.5 : Object.values(G.DEF_FIELD).reduce((n, [prop]) => n + figure(L.worn, prop), 0) * 0.5;
  return (L.hits && best.length ? 0 : best.reduce((n, x) => n + x.worth * ROLL, 0) - has) + base * late + (L.worn ? 0 : 30);
}

// The skill the worn piece grants, when the stage uses it: a new piece needs the same base then. '' without one.
function grantOf(item, phase) {
  const m = item && /^Level \d+ (.+?)(?: \(.*)?$/.exec(String((item.props || {})['Grants Skill'] || '')), skill = m && m[1].replace(/ Minion$/, '');
  return skill && item.base && ((phase || {}).gems || []).some(([g]) => g === skill) ? skill : '';
}
// The slots in the order of the gain: [{ key, slot, idx, label, worn, gain, unique }]. o: { build, phase, level, needs, rows: the rows of the gear table with
// the worn item }. A piece that stays has no place in the list. unique: the unique of the guide for the slot. It stands before the other pieces of its slot.
function order(o) { return look(o).list; }
// { list, stay }. stay: the slots left out, each with the reason.
function look(o) {
  const out = [], stay = [];
  for (const row of o.rows || []) {
    if (!SLOTS.includes(row.slot) || row.keep || row.isGuideUnique || row.buildUnique) continue;
    let L = null; try { L = lookAt(o, row); } catch (_) { L = null; }
    if (!L || (!L.lines.length && !L.hits)) continue;
    const at = { key: row.slot + ':' + (row.idx || 0), slot: row.slot, idx: row.idx || 0, label: row.label, worn: nameOf(row.item), gain: Math.round(gainOf(L, o.level)), row }, why = staysFor(o, L);
    if (row.guideUnique) out.push(Object.assign({}, at, { key: at.key + ':u', gain: at.gain + 1, unique: row.guideUnique }));
    if (why) stay.push({ label: row.label, why }); else out.push(at);
  }
  return { list: out.sort((a, b) => b.gain - a.gain), stay };
}
// The next slot of the list: the first one that was not searched since its piece was put on. The list starts again after the last one.
const SEEN_LEVELS = 4; // levels after which a searched slot counts again
function next(list, done, level) {
  const open = list.filter((x) => { const d = (done || {})[x.key]; return !d || d.worn !== x.worn || (level || 0) - (d.level || 0) >= SEEN_LEVELS; });
  return { at: open[0] || list[0] || null, again: !open.length && list.length > 0, left: open.length };
}

// The highest price for the site. In Exalted Orbs it has no currency: the site counts every currency at its own rate then.
function priceFilter(max, cur, table) {
  const n = +max > 0 ? +max : START.max, rate = cur === 'exalted' ? 1 : +(((table || {}).items || {})[CURRENCY[cur]] || {}).value || 0;
  return rate ? { max: Math.ceil(n * rate * 100) / 100 } : { max: n, option: cur };
}

// A search of gearPlan.js with the highest price in it.
function priced(s, o) {
  if (!s || !s.body) return s;
  const body = JSON.parse(JSON.stringify(s.body)), f = body.query.filters = body.query.filters || {};
  f.trade_filters = { filters: { price: priceFilter(o.max, o.cur, o.table) } };
  return Object.assign({}, s, { body, url: tradeLink.urlFor(o.league, body), asks: (s.asks || []).concat(priceText(o)) });
}
const priceText = (o) => 'Price up to ' + (+o.max > 0 ? +o.max : START.max) + ' ' + LABEL[o.cur || 'exalted'];
// What two good prefixes and two good suffixes of the level give. Skill levels and Spirit are rare on a cheap piece and do not count here.
function goodOf(lines, weigh) {
  const plain = lines.filter((x) => !/^(lvl_|spirit)/.test(x.key)), from = plain.length ? plain : lines, best = [], n = { p: 0, s: 0 };
  for (const x of from.slice().sort((a, b) => b.top * weigh(b) - a.top * weigh(a))) { const side = x.side.includes('p') && n.p < 2 ? 'p' : x.side.includes('s') && n.s < 2 ? 's' : ''; if (side) { n[side]++; best.push(x); } }
  return best.reduce((t, x) => t + x.top * weigh(x), 0);
}
const DEF_NAME = (field) => (Object.values(G.DEF_FIELD).find(([, x]) => x === field) || [''])[0];
// The lines of a search and how many of them a piece needs: { n, list: [{ x, min }] }. null: no piece of the level is better than the worn one by them.
// target: the worth of the worn piece and a bit more, or a part of a good piece of the level. Each line has to bring target / n.
// had: keys that every listing has by another filter. room: filters left.
function choiceOf(L, had, wide, room) {
  const lines = L.lines.slice(0, MOST).filter((x) => !had.includes(x.key)), has = lines.reduce((t, x) => t + (L.stats[x.key] || 0) * x.each, 0), target = Math.max(has * 1.05, goodOf(lines, (x) => x.each) * (wide ? LOW : GOOD));
  let best = null;
  if (target > 0 && room > 0) for (const n of [1, 2, 3]) {
    const step = (x) => (x.top < 5 && x.top % 1 ? 0.1 : 1), low = (x) => { const s = step(x); return Math.max(s, Math.round(Math.ceil(target / n / x.each / s - 1e-9) * s * 10) / 10); };
    const part = (x, min) => Math.min(1, (x.top - min + step(x)) / x.top), list = lines.map((x) => ({ x, min: low(x) })).filter(({ x, min }) => min <= x.top).map((y) => Object.assign(y, { p: (/^(lvl_|spirit)/.test(y.x.key) ? RARE : ON) * part(y.x, y.min) })).sort((a, b) => b.p - a.p).slice(0, room);
    if (list.length < n) continue;
    let odds = [1]; for (const { p } of list) odds = odds.concat(0).map((v, i) => v * (1 - p) + (i ? odds[i - 1] : 0) * p);
    const hit = odds.slice(n).reduce((t, v) => t + v, 0);
    if (!best || hit > best.hit) best = { n, list, hit };
  }
  return best;
}
// Why no search is worth it for a slot, or ''.
function staysFor(o, L) {
  const skill = (o.level || 0) < FIXED ? grantOf(L.worn, o.phase) : '';
  if (skill) return 'only a ' + L.worn.base + ' grants ' + skill + ', and few are listed at this level';
  if (L.hits || !L.worn) return '';
  const lines = L.lines.slice(0, MOST), each = (x) => x.each, good = goodOf(lines, each);
  return good > 0 && (lines.reduce((n, x) => n + (L.stats[x.key] || 0) * x.each, 0) >= good * STRONG || !choiceOf(L, [], true, LINES)) ? 'the worn piece is strong for level ' + o.level : '';
}
// The trade search of a slot: { url, text, asks, warn, body }. o as in order(), and league, max, cur, table (the currency prices), row. wide: the search after an
// empty page: every piece better than the worn one, any base, no lowest Energy Shield.
function search(o) {
  const L = lookAt(o, o.row);
  if (!L) return null;
  const { build, slot, worn, stats } = L, C = (o.needs || {}).ledger || null, asks = [], warns = [], must = [], ef = {}, query = { status: { option: 'securable' }, stats: [], filters: {} };
  const need = (key, min, text) => { const id = G.idOf(key, {})[0]; if (id && min > 0) { must.push({ key, id, value: { min } }); asks.push(text || gearPlan.labelOf(key) + ' ' + min + ' or more'); } };
  // What a gem or a skill of now needs from the worn piece.
  const attrs = (o.needs || {}).attrs, held = worn && attrs ? gearPlan.without(o.needs, worn, true) : null;
  if (held && held.attrs && attrs.known !== false) for (const k of ATTR) { const min = attrs.need[k] || 0, own = stats[k] || 0; if (own > 0 && (attrs.have[k] || 0) >= min && held.attrs.have[k] < min) need(k, Math.ceil(min - held.attrs.have[k])); }
  const spirit = C ? ledger.totals(C).spirit : null, base = figure(worn, 'Spirit'), gives = base || stats.spirit || 0;
  if (gives && spirit && spirit.reserved != null) {
    const min = Math.ceil(gives - Math.max(0, spirit.total - spirit.reserved));
    if (min > 0 && base) { ef.spirit = { min }; asks.push('Spirit ' + min + ' or more'); } else if (min > 0) need('spirit', min);
  }
  if (slot === 'boots' && stats.ms > 0) need('ms', stats.ms);
  if (slot === 'belt' && C && stats.charm_slots > 0) { const t = ledger.totals(C); if (t.charmSlots != null) need('charm_slots', Math.min(2, Math.max(0, t.charms - (t.charmSlots - stats.charm_slots))), 'Charm slots for the worn charms'); }
  // The skill the worn piece grants, when the stage uses it.
  const skill = grantOf(worn, o.phase);
  if (skill && !o.wide) { query.type = worn.base; asks.push(worn.base + ' (grants ' + skill + ')'); } else if (skill) warns.push('Only a ' + worn.base + ' grants ' + skill);
  // The own figures of the piece: damage per second, or the defences of the build.
  if (L.hits) {
    const d = worn ? gearPlan.dpsOf(worn, build) : null, aps = (C && C.apsMin) || (build.settings || {}).weaponApsMin || ledger.apsDefault(build, o.phase);
    if (d) { ef.dps = { min: Math.ceil(d.at20 * 1.05) }; asks.push('Damage per second ' + ef.dps.min + ' or more'); }
    if (aps) { ef.aps = { min: aps }; asks.push('Attacks per second ' + aps.toFixed(2) + ' or more'); }
  } else if (!o.wide) for (const [prop, field] of Object.values(G.DEF_FIELD)) {
    const v = figure(worn, prop), min = Math.floor(v * 0.8);
    if (min > 0 && G.defProps(build).includes(prop)) { ef[field] = { min }; asks.push(prop + ' ' + min + ' or more'); }
  }
  // The attributes that can matter: a ring, an amulet and a belt ask for none, a low piece for few.
  const req = G.reqFilters(o.needs, slot, worn, L.kind === 'weapon', o.level, false), rf = req.filters, free = ['ring', 'amulet', 'belt'].includes(slot);
  for (const k of ATTR) if (rf[k] && (free || (L.kind !== 'weapon' && o.level && rf[k].max >= NEED_REQ(o.level)))) delete rf[k];
  const site = () => 3 + Object.keys(rf).length + Object.keys(ef).length + must.length + 1; // 3: category, rarity, price. 1: the count group
  if (!L.hits) {
    for (const k of Object.keys(ef)) if (k !== 'spirit' && ROOM - site() < LINES) { delete ef[k]; asks.splice(asks.findIndex((t) => t.startsWith(DEF_NAME(k))), 1); }
    const pick = choiceOf(L, must.map((f) => f.key), o.wide, ROOM - site());
    if (pick) {
      query.stats.unshift({ type: 'count', value: { min: pick.n }, filters: pick.list.map(({ x, min }) => ({ id: x.ids[0], value: { min } })) });
      asks.push(pick.n + ' or more of: ' + pick.list.map(({ x, min }) => gearPlan.labelOf(x.key) + ' ' + min + '+').join(', '));
    }
  }
  if (must.length) query.stats.push({ type: 'and', filters: must.map(({ id, value }) => ({ id, value })) });
  if (Object.keys(ef).length) query.filters.equipment_filters = { filters: ef };
  const price = priceFilter(o.max, o.cur, o.table);
  if (Object.keys(rf).length) query.filters.req_filters = { filters: rf };
  query.filters.type_filters = { filters: { category: { option: L.cat }, rarity: { option: 'nonunique' } } };
  query.filters.trade_filters = { filters: { price } };
  asks.push(priceText(o));
  if (o.level) asks.push('Level ' + o.level + ' or lower');
  const lim = ATTR.filter((k) => rf[k]).map((k) => gearPlan.labelOf(k) + ' ' + rf[k].max);
  if (lim.length) asks.push('Requirements up to ' + lim.join(', '));
  if (attrs && attrs.known === false) warns.push('The attributes are not known. Scan the character panel for a closer limit');
  if (!query.stats.length) query.stats.push({ type: 'and', filters: [] });
  const body = { query, sort: { price: 'asc' } };
  return { url: tradeLink.urlFor(o.league, body), text: o.row.label, body, asks, warn: warns.join('. ') || null };
}

module.exports = { order, look, next, search, priced, priceFilter, CURRENCY, LABEL, START };
