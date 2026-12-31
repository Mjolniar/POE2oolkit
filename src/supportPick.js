'use strict';
// Supports for the sockets a stage of the guide leaves empty.
//   ideasOf(o)   Map row index -> [{ name, attr, cut, have, why, fit }]
// Order of the sources: the same skill in the later stages of the guide, then in the earlier ones, then data/support-picks.json (how many builds use a support
// with the skill, scripts/build-support-picks.js), then the supports that skills of the same kind use. A support has to work with the skill (gemData.fits),
// its tier has to be found at the level, and the attributes and the Spirit have to allow it after the supports of the guide.
const fs = require('fs');
const path = require('path');
const gemData = require('./gemData');
const canUse = require('./canUse');

const MOST = 2, SOCKETS = 5; // ideas for one skill, support sockets of a skill
const TIER_FROM = { 1: 1, 2: 16, 3: 33, 4: 45, 5: 55 }; // the level a tier of uncut support gems is found from (engine.js, SUPPORT_LEVEL)
const TIERS = ['', ' I', ' II', ' III', ' IV', ' V'];
let data = null;
const picks = () => { if (!data) { try { data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'support-picks.json'), 'utf8')); } catch { data = { skills: {}, kinds: {} }; } } return data; };
const baseOf = (name) => String(name).replace(/ (?:I{1,3}|IV|V)$/, '');
// The kind of a skill for the last source: "minion", "spell", "attack", "persistent" for a skill that stays on.
function kindOf(skill) {
  const k = gemData.skillOf(skill);
  return !k ? '' : k.kind === 'minion' ? 'minion' : (k.tags || []).includes('Persistent') ? 'persistent' : k.kind || '';
}
// The highest tier of a support that is found at this level, or ''.
const usable = (name, level) => { const s = gemData.supportOf(name); return !!s && !['lineage', 'old', 'disabled'].includes(s.source) && (TIER_FROM[s.tier || 1] || 1) <= level; };
function tierAt(name, level) {
  if (usable(name, level)) return gemData.supportOf(name).name;
  const base = baseOf(name), all = TIERS.map((t) => base + t).filter((n) => n !== name && gemData.nameOf(n, 'support') === n && usable(n, level)).sort((a, b) => (gemData.supportOf(b).tier || 1) - (gemData.supportOf(a).tier || 1));
  return all[0] || '';
}

// o: { build, idx, level, rows: the rows of buildSteps.gemsOf, H: canUse.haveOf() or null, marked: (skill, support) => is it in this socket }
function ideasOf(o) {
  const out = new Map(), { build, idx, rows, H } = o, level = Math.max(1, o.level || 1), D = picks(), key = (r) => gemData.nameOf(r.skill, 'skill') || r.skill;
  const inside = (r) => rows.filter((x) => x.inside === r.skill && x !== r).map((x) => x.skill), size = rows.filter((r) => !r.inside).map((r) => r.supports.length + inside(r).length).filter(Boolean).sort((a, b) => a - b);
  const usual = Math.max(2, size.length ? size[Math.floor((size.length - 1) / 2)] : 2);
  const used = Object.fromEntries(canUse.ATTR.map((k) => [k, H && H.supports ? H.supports[k].used + rows.reduce((n, r) => n + r.supports.filter((s) => s.attr === k && !s.have && s.fit && s.fit.state !== 'no').length, 0) : 0]));
  let spirit = H && H.spirit ? H.spirit.free : null;
  const stages = build.phases.map((ph, i) => ({ ph, i })).filter((x) => x.i !== idx), order = stages.filter((x) => x.i > idx).concat(stages.filter((x) => x.i < idx).reverse());
  const turn = rows.map((r, i) => ({ r, i })).sort((a, b) => (b.r.have ? 1 : 0) - (a.r.have ? 1 : 0) || a.i - b.i);
  for (const { r, i } of turn) {
    if (r.inside || r.locked || (r.fit && r.fit.state === 'no') || rows.findIndex((x) => x.skill === r.skill && !x.inside) !== i) continue;
    const held = inside(r), own = rows.filter((x) => x.skill === r.skill && !x.inside).flatMap((x) => x.supports.map((s) => s.name)), n = held.length + own.length;
    const room = Math.min(MOST, SOCKETS - n, own.length ? usual - n : Math.max(usual - n, 1));
    if (room <= 0) continue;
    const list = [], seen = new Set(own.map(baseOf)), add = (name, why, sure, free) => {
      const at = tierAt(name, level);
      if (!at || seen.has(baseOf(at))) return;
      const f = gemData.fits(at, r.skill, held.concat(own, list.map((x) => x.name)));
      if (sure ? f.ok !== true || f.open : f.ok === false) return;
      seen.add(baseOf(at));
      list.push({ name: at, why, free: !!free });
    };
    const names = (ph) => (ph.gems || []).filter(([s]) => s === r.skill).flatMap(([, sups]) => sups || []), all = [];
    for (const { ph } of order) for (const s of names(ph)) all.push([s, 'From stage ' + ph.name + ' of the guide', false, true]);
    // A skill of an item that most builds leave without supports, such as Raise Shield, gets none from the table.
    const plain = (gemData.skillOf(r.skill) || {}).from === 'item' && (D.bare || []).includes(key(r));
    for (const [s, count] of plain ? [] : (D.skills || {})[key(r)] || []) all.push([s, count + ' builds use it with this skill', false]);
    for (const [s] of plain ? [] : (D.kinds || {})[kindOf(r.skill)] || []) all.push([s, 'Usual for this kind of skill', true]);
    const got = [];
    for (const [s, why, sure, free] of all) {
      const before = list.length;
      add(s, why, sure, free);
      if (list.length === before) continue;
      const x = list[list.length - 1], attr = gemData.attrOf(x.name, 'support'), have = !!(o.marked && o.marked(r.skill, x.name)), cost = gemData.reserveOf([x.name]);
      const c = H && H.supports && H.supports[attr], need = used[attr] + 1, fit = !H || have || !c || !(attr in used) ? null : { state: !H.attrs ? 'maybe' : need <= c.low ? 'yes' : need <= c.high ? 'maybe' : 'no', key: attr, need: need * canUse.PER };
      const reserves = cost.add > 0 || cost.factor > 1; // it raises the Spirit the skill reserves
      if (!have && ((fit && fit.state === 'no') || (reserves && !x.free && !(cost.factor <= 1 && spirit != null && spirit >= cost.add)))) { list.pop(); continue; }
      if (!have && got.filter((g) => !g.have).length + got.filter((g) => g.have).length >= room) { list.pop(); continue; }
      if (!have) { if (attr in used) used[attr]++; if (reserves && spirit != null) spirit -= cost.add; }
      got.push({ name: x.name, attr, cut: (gemData.supportOf(x.name) || {}).tier || 1, have, why: x.why, fit });
    }
    const keep = got.filter((g) => g.have).concat(got.filter((g) => !g.have)).slice(0, room);
    if (keep.length) out.set(i, keep);
  }
  return out;
}

module.exports = { ideasOf, tierAt, baseOf, kindOf };
