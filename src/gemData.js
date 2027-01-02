'use strict';
// Gem data of every class: skills, supports, Spirit costs and minions. GEMS has the form of data/gem-needs.json, filled
// up from data/skills.json, supports.json and spirit.json. The values of gem-needs.json win.
// The rule for skill types, the Spirit formula and the minion formulas are from Path of Building PoE2 (MIT,
// PathOfBuildingCommunity): CalcTools.lua, CalcDefence.lua and CalcActiveSkill.lua.
// Every file loads on its first use. Objects from here are shared: callers do not change them.
// A value that is not known comes back as null with the reason in `why`.
const OWN = require('../data/gem-needs.json');

const FILES = {
  skills: () => require('../data/skills.json'), supports: () => require('../data/supports.json'),
  spirit: () => require('../data/spirit.json'), minions: () => require('../data/minions.json'),
};
const file = (n) => FILES[n]();
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const once = (fn) => { let v, done = false; return () => { if (!done) { v = fn(); done = true; } return v; }; };
const LEVELS = 40;
const levelIn = (n) => Math.min(LEVELS, Math.max(1, Math.round(n) || 1));
// A list has one value per gem level. A single value holds for all levels. No level given: a list has no value.
const at = (v, level) => (!Array.isArray(v) ? (v === undefined ? null : v) : level ? v[Math.min(v.length, levelIn(level)) - 1] : null);
// A range [low, high] is a list of two numbers. A list per level has 40 entries.
const damageAt = (o, level) => o && Object.fromEntries(Object.entries(o).map(([t, v]) => [t, v.length === LEVELS ? at(v, level) : v]));

// Spirit gems (poe2db.tw, Uncut Spirit Gem, read 2026-12-28 and 2027-01-01). They are cut from an Uncut Spirit Gem, every other skill gem from an Uncut Skill Gem.
const SPIRIT_GEMS = new Set(('Grim Feast|Raging Spirits|Ravenous Swarm|Withering Presence|Blasphemy|Cast on Minion Death|Barrier Invocation|Cast on Critical|Sacrifice|Plague Bearer|Alchemist\'s Boon|Wind Dancer|' +
  'Herald of Ice|Herald of Thunder|Herald of Plague|Projected Mirage|Combat Frenzy|Rhoa Mount|Trinity|Arcane Parry|Seething Metal|Herald of Blood|War Banner|Defiance Banner|Overwhelming Presence|Berserk|' +
  'Dread Banner|Jagged Edge|Scrap Collector|Ghost Dance|Grim Bargain|Trail of Caltrops|Cloak of Darkness|Iron Ward|Magma Barrier|Scavenged Plating|Herald of Ash|Time of Need|Arctic Armour|Convalescence|' +
  'Mana Remnants|Spirits of Solerai|Blink|Siphon Elements|Elemental Invocation|Archmage|Cast on Elemental Ailment|Elemental Conflux|Attrition|Shard Scavenger|Charge Regulation|Lingering Illusion|Cast on Dodge|' +
  'Reaper\'s Invocation|Briarpatch|Savage Fury|Barkskin|Wolf Pack|Eternal Rage|Feral Invocation').split('|'));
// A skill with another name on its uncut gem. The cut gem is used on a monster and becomes the skill with that monster (poe2db.tw, Bind Spectre and Tame Beast, read 2027-01-01).
// The name is in data/skills.json: a skill with binds, or an old name that starts with Bind.
const CUT_AS = once(() => Object.fromEntries(Object.entries(file('skills').aliases || {}).filter(([old]) => /^Bind /.test(old)).map(([old, now]) => [now, old]).concat(Object.entries(file('skills').skills).filter(([, s]) => s.binds).map(([n, s]) => [s.binds, n]))));

// ---- names ----
// Case, accents, curly apostrophes and the word Support at the end do not count.
const fold = (s) => String(s === undefined || s === null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase().replace(/ support$/, '');
const indexOf = (names, aliases) => {
  const m = new Map();
  for (const n of names) m.set(fold(n), n);
  for (const [old, now] of Object.entries(aliases || {})) if (!m.has(fold(old))) m.set(fold(old), now);
  return m;
};
const INDEX = {
  skill: once(() => indexOf(Object.keys(file('skills').skills), file('skills').aliases)),
  support: once(() => indexOf(Object.keys(file('supports').supports), file('supports').aliases)),
  minion: once(() => indexOf(Object.keys(file('minions').minions))),
  monster: once(() => indexOf(Object.keys(file('minions').monsters))),
};
const TABLE = { skill: () => file('skills').skills, support: () => file('supports').supports, minion: () => file('minions').minions, monster: () => file('minions').monsters };
// "Name: Monster" is a gem bound to a monster. The part before the colon is the gem.
function boundOf(name) {
  const m = /^([^:]+): *(.+)$/.exec(String(name || '')), gem = m && INDEX.skill().get(fold(m[1]));
  return gem && file('spirit').skills[gem] && file('spirit').skills[gem].spirit.byMonster ? { gem, monster: INDEX.monster().get(fold(m[2])) || (/^\{/.test(m[2]) ? null : m[2]) } : null;
}
// The name of the gem to cut for a skill that is bound to a monster, '' for every other one.
const cutName = (name) => { const b = boundOf(name), skill = b ? b.gem : INDEX.skill().get(fold(name)); return CUT_AS()[skill] || ''; };
// The present name of a skill or support, null when the data has none. kind: 'skill', 'support', 'minion' or 'monster'.
function nameOf(name, kind) {
  if (kind) {
    if (has(TABLE[kind](), name)) return name;
    const hit = INDEX[kind]().get(fold(name)) || (kind === 'support' && INDEX.support().get(fold(name + ' I'))); if (hit) return hit; // "Durability" is the first tier, "Durability I"
    const b = kind === 'skill' && boundOf(name); return b ? b.gem : null;
  }
  // Without a kind: a present name counts before an old one.
  for (const k of ['skill', 'support']) if (has(TABLE[k](), name)) return name;
  return nameOf(name, 'skill') || nameOf(name, 'support');
}

// ---- GEMS ----
// Old names and aliases are in the prototype: a lookup and `in` find them, a list of the keys does not have them.
function withAliases(own, aliases) {
  const old = {};
  for (const [a, b] of Object.entries(aliases)) if (own[b] !== undefined && !has(own, a)) old[a] = own[b];
  return Object.assign(Object.create(old), own);
}
const skillAliases = () => file('skills').aliases, supportAliases = () => file('supports').aliases;
const eachSkill = (fn) => { const o = {}; for (const [n, s] of Object.entries(file('skills').skills)) { const v = fn(s, n); if (v !== undefined) o[n] = v; } return o; };
const eachSupport = (fn) => { const o = {}; for (const [n, s] of Object.entries(file('supports').supports)) { const v = fn(s, n); if (v !== undefined) o[n] = v; } return o; };
const eachSpirit = (fn) => { const o = {}; for (const [n, s] of Object.entries(file('spirit').skills)) { const v = fn(s.spirit, n); if (v !== undefined) o[n] = v; } return o; };
const SHIELD = /Shields$|^Targes$|^Bucklers$/;
const JOIN = {
  // [Strength, Dexterity, Intelligence, tier]. A skill no gem gives has no attribute need.
  skills: () => withAliases(Object.assign(eachSkill((s) => (s.from ? [0, 0, 0, 0] : s.attr.concat(s.tier))), OWN.skills), skillAliases()),
  // One attribute per support. A support with two attributes or none has no entry: supportOf(name).attr.
  supports: () => withAliases(Object.assign(eachSupport((s) => (/^(str|dex|int)$/.test(s.attr || '') ? s.attr : undefined)), OWN.supports), supportAliases()),
  effects: () => withAliases(Object.assign(eachSupport((s) => s.effect), OWN.effects), supportAliases()),
  spirit: () => withAliases(Object.assign(eachSpirit((s) => (s.per === 'skill' && s.amount ? s.amount : undefined)), file('spirit').supports, OWN.spirit), Object.assign({}, supportAliases(), skillAliases())),
  spiritByLevel: () => Object.assign(eachSpirit((s) => s.byGemLevel), OWN.spiritByLevel),
  spiritFirst: () => Object.assign(eachSpirit((s) => s.freeMinions), OWN.spiritFirst),
  spiritPer: () => Object.assign(eachSpirit((s) => (/^socketed/.test(s.per || '') ? s.amount : undefined)), OWN.spiritPer),
  spiritNone: () => { const l = new Set(OWN.spiritNone); for (const [n, s] of Object.entries(file('spirit').skills)) if (s.spirit.amount === 0) l.add(n); return [...l]; },
  attacks: () => withAliases(Object.assign({}, file('skills').attacks, OWN.attacks), skillAliases()),
  needsShield: () => { const l = new Set(OWN.needsShield); for (const [n, s] of Object.entries(file('skills').skills)) if (s.weapons && s.weapons.every((w) => SHIELD.test(w))) l.add(n); return [...l]; },
  // The attacks with values from gem-needs.json.
  ownAttacks: () => Object.keys(OWN.attacks),
};
const GEMS = {};
for (const k of new Set([...Object.keys(OWN), ...Object.keys(JOIN)])) {
  if (JOIN[k]) Object.defineProperty(GEMS, k, { enumerable: true, get: once(JOIN[k]) }); else GEMS[k] = OWN[k];
}

// ---- skills ----
const memo = (fn) => { const m = new Map(); return (n) => { if (!m.has(n)) m.set(n, fn(n)); return m.get(n); }; };
const readSkill = memo((name) => {
  const s = file('skills').skills[name], names = file('skills').typeNames;
  const parts = (s.parts || []).map((p) => { const kind = p.kind || s.kind; return Object.assign({}, p, { kind, added: p.noDamage ? 0 : kind === 'attack' ? p.damage || 100 : 100, convert: p.convert || [], gain: p.gain || [] }); });
  return Object.assign({ weapons: [], quality: [] }, s, { name, parts, main: parts[s.main] || null, types: (s.types || []).map((l) => l.map((i) => names[i])), minionTypes: (s.minionTypes || []).map((i) => names[i]) });
});
// One skill: kind, tags, weapons, attr, tier, parts and main (the part with the main damage, null: none). null: not in the data.
function skillOf(name) { const n = nameOf(name, 'skill'); return n && readSkill(n); }
// Damage of a skill as an attack: { part, damage[40], convert, attackSpeed, ... }. null: no attack damage in the data.
const attackOf = (name) => { const n = nameOf(name, 'skill'); return (n && GEMS.attacks[n]) || null; };
// The numbers of one part at a gem level. part: a label or an index. Without it: the main part.
function partAt(name, level, part) {
  const s = skillOf(name); if (!s) return null;
  const p = part === undefined ? s.main : typeof part === 'number' ? s.parts[part] : s.parts.find((x) => x.label === part); if (!p) return null;
  const o = {}, list = ['base', 'ownWeapon', 'ownOffHand', 'dot'];
  for (const [k, v] of Object.entries(p)) o[k] = list.includes(k) ? damageAt(v, level || 1) : k === 'convert' || k === 'gain' ? v.map((c) => Object.assign({}, c, { share: at(c.share, level || 1) })) : at(v, level || 1);
  return o;
}

// ---- the skills of a stage ----
// A gem can hold other skills: Cast on ..., Blasphemy, a gem that summons a companion. A guide names a held skill in one of two forms: a row of its own without supports and
// the table hosted of the stage, { held skill: gem }, or its name in the list of supports of the gem.
// stage: { gems: [[skill, [supports], weapon set]], hosted }. The result has one row for each skill, a held one after its gem: { skill, sups, set, i, host, held }.
//   sups: the supports that work on the skill, for a held one those of its gem. set: as the guide writes it. i: the place in the list of the stage.
//   host: the gem that holds the skill, null for a skill with sockets of its own. held: the skills in the gem.
// A skill can have sockets of its own and sit in a gem too: it has two rows then. In the list of the guide the row of the gem is the last one of the skill without supports.
function rowsOf(stage) {
  const gems = ((stage && stage.gems) || []).filter((g) => Array.isArray(g) && g[0]), hosted = (stage && stage.hosted) || null, first = (n) => gems.findIndex((g) => g[0] === n), inGem = (n) => gems.findLastIndex((g) => g[0] === n && !(g[1] || []).length), out = [];
  gems.forEach(([skill, list, set], i) => {
    const all = (list || []).map(String), inside = hosted ? [] : all.filter((n) => !nameOf(n, 'support') && nameOf(n, 'skill'));
    if (hosted && !all.length && has(hosted, skill) && first(hosted[skill]) >= 0 && inGem(skill) === i) return;
    const sups = inside.length ? all.filter((n) => !inside.includes(n)) : all, held = !hosted ? inside : first(skill) === i ? Object.keys(hosted).filter((n) => hosted[n] === skill) : [];
    out.push({ skill, sups, set, i, host: null, held });
    for (const n of held) out.push({ skill: n, sups, set, i, host: skill, held: [] });
  });
  return out;
}
// The number of a weapon set as a guide writes it: 1, 2, 'set1' or 'set2'. 0: both sets.
const setNo = (v) => { const m = /^(?:set)?([12])$/.exec(v == null ? '' : String(v)); return m ? +m[1] : 0; };
// What a gem does with the skills it holds: 'trigger' (uses them by itself), 'minion' (a companion uses them), 'totem', 'other', or null for a gem that holds none.
function holderOf(name) {
  const k = skillOf(name), tags = (k && k.tags) || [];
  return !k || !k.holds ? null : /^(?:minion|companion)$/.test(k.kind) ? 'minion' : k.kind === 'totem' ? 'totem' : k.kind === 'trigger' || (k.kind === 'buff' && tags.some((t) => /^(?:Trigger|Invocation)$/.test(t))) ? 'trigger' : 'other';
}

// ---- supports ----
const readSupport = memo((name) => { const s = file('supports').supports[name]; return Object.assign({ cost: 1, source: 'cut', effect: {}, cond: [], self: [], gain: [], convert: [], flags: [], family: [], needsRpn: [], excludes: [], adds: [], addsMinion: [], open: 0 }, s, { attr: s.attr || null, name, effect: GEMS.effects[name] || {} }); });
function supportOf(name) { const n = nameOf(name, 'support'); return n && readSupport(n); }
// The names of the supports that share a family with the given ones.
const supportsOfFamily = (family) => Object.entries(file('supports').supports).filter(([, s]) => (s.family || []).some((f) => family.includes(f))).map(([n]) => n);
// Effects on the character from the supports of all gems: [{ name, self, gain, exposure }] of damageModel.damageOf(). gems: [[skill, [supports]]]. main: the gem of the main skill, the
// name of an effect from another gem says which one. The same effect from two gems counts once, with the higher tier.
function helpersOf(gems, main) {
  const out = new Map();
  for (const g of gems || []) if (Array.isArray(g)) for (const n of new Set(g[1] || [])) {
    const s = supportOf(n), gain = s ? s.gain.filter((x) => x.self) : [], open = s && s.flags.find((f) => f[0] === 'exposure'), id = s && (s.family[0] || s.name), old = out.get(id), more = open ? (g[1] || []).reduce((n, x) => n + (((supportOf(x) || {}).effect || {}).exposure || 0), 0) : 0;
    if (s && (s.self.length || gain.length || open) && !(old && old.tier >= (s.tier || 0))) out.set(id, { name: s.name + (g[0] === main ? '' : ' on ' + g[0]), tier: s.tier || 0, self: s.self, gain, ...(open ? { exposure: { when: open[1] || '', inc: more } } : null) });
  }
  return [...out.values()];
}
const keyName = (k) => (file('supports').keys[k] || [k])[0];
// Operators stand after their operands. Whatever is left over counts as "or".
function matches(rpn, types) {
  const st = [];
  for (const t of rpn) {
    if (t === 'NOT') st.push(!st.pop());
    else if (t === 'AND' || t === 'OR') { const b = st.pop(), a = st.pop(); st.push(t === 'AND' ? a && b : a || b); }
    else st.push(types.has(t));
  }
  return st.some(Boolean);
}
const words = (t) => t.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
function rpnText(rpn) {
  const st = [];
  for (const t of rpn) {
    if (t === 'NOT') st.push('no ' + st.pop());
    else if (t === 'AND' || t === 'OR') { const b = st.pop(), a = st.pop(); st.push(t === 'AND' ? [a, b].map((x) => (/ or /.test(x) ? '(' + x + ')' : x)).join(' and ') : a + ' or ' + b); }
    else st.push(words(t));
  }
  return st.join(' or ');
}
const fitsList = (s, types, minion) => (s.excludes.length && matches(s.excludes, types) ? 'no' : !s.needsRpn.length || matches(s.needsRpn, s.ignoreMinion ? types : new Set([...types, ...minion])) ? 'yes' : 'needs');
// Does a support work with a skill (canGrantedEffectSupportActiveSkill of CalcTools.lua). others: what else is in the
// skill. Supports can add types and take the family. Skills count for a gem that holds other skills: the support can work
// with one of them.
// { ok: true | false | null, why, open }. null: not known, why has the reason. open: a limit the data does not name.
function fits(support, skill, others) {
  const own = fitsOne(support, skill, others), k = skillOf(skill);
  if (own.ok !== false || !k || !(k.holds || k.binds) || own.family) return own;
  const inside = k.binds ? [k.binds] : (others || []).filter((n) => !nameOf(n, 'support') && nameOf(n, 'skill'));
  if (!inside.length) return { ok: null, why: k.name + ' holds other skills. The support has to work with one of them' };
  return inside.map((n) => fitsOne(support, n, others)).find((r) => r.ok) || own;
}
function fitsOne(support, skill, others) {
  const s = supportOf(support), k = skillOf(skill);
  if (!s) return { ok: null, why: support + ' is not in the support data' };
  if (!k) return { ok: null, why: skill + ' is not in the skill data' };
  const rest = (others || []).map(supportOf).filter((o) => o && o.name !== s.name), family = rest.find((o) => o.family.some((f) => s.family.includes(f)));
  if (family) return { ok: false, why: s.name + ' and ' + family.name + ' are of the same family', family: true };
  if (s.gemsOnly && k.from) return { ok: false, why: s.name + ' works with skills from gems only' };
  const lists = (k.types.length ? k.types : [[]]).map((l) => new Set(l)), minion = new Set(k.minionTypes);
  // Types the other supports add. One can make the next one fit.
  for (let left = rest.slice(), more = true; more;) {
    more = false;
    for (const o of left.slice()) for (const l of lists) if (fitsList(o, l, minion) === 'yes') { o.adds.forEach((t) => l.add(t)); o.addsMinion.forEach((t) => minion.add(t)); left = left.filter((x) => x !== o); more = true; }
  }
  const got = lists.map((l) => fitsList(s, l, minion));
  if (got.includes('yes')) return s.weapon ? { ok: true, open: s.name + ' is for ' + s.weapon + ' weapons. The data has no list of them' } : { ok: true };
  if (got.includes('needs')) return { ok: false, why: s.name + ' needs a skill of the type: ' + rpnText(s.needsRpn) };
  return { ok: false, why: s.name + ' does not work with skills of the type: ' + [...new Set(lists.flatMap((l) => s.excludes.filter((t) => l.has(t))))].map(words).join(', ') };
}

// ---- Spirit ----
const round2 = (v) => Math.round(v * 100) / 100;
// What the supports of a skill do to its reservation.
function reserveOf(supports) {
  const P = file('spirit'), out = { add: 0, factor: 1, life: 0 };
  for (const n of (supports || []).map((x) => nameOf(x, 'support')).filter(Boolean)) { out.add += P.supports[n] || 0; out.factor *= P.reserve[n] || 1; out.life += P.lifeForSpirit[n] || 0; }
  out.factor = Math.floor(out.factor * 10000 + 1e-6) / 10000;
  return out;
}
// Reservation Efficiency a gem has from its quality, in percent.
function qualityReserve(name, quality) {
  const k = quality > 0 && skillOf(name), q = k && k.quality.find((x) => x[0] === 'base_reservation_efficiency_+%');
  return q ? q[1] * quality : 0;
}
// Spirit a skill reserves. o: { level, supports, efficiency, count, sockets, monster, row, maximum }.
// { amount, each, low, high, percent, life, free, why }. free: the first minions of the gem that reserve nothing. amount null: not known, why has the reason. low and high: the range it is in.
// percent: of the maximum Spirit. life: percent of maximum Life reserved in place of Spirit. bothSets: the skill has to be
// on in both weapon sets.
function spiritOf(name, o) {
  const r = costOf(name, o || {}), e = file('spirit').skills[nameOf(name, 'skill')];
  return e && e.spirit.bothWeaponSets ? Object.assign(r, { bothSets: true }) : r;
}
// How the Spirit of a skill counts: the entry of data/spirit.json, null for a skill that reserves none.
const spiritEntry = (name) => { const e = file('spirit').skills[name]; return (e && e.spirit) || null; };
function costOf(name, o) {
  const P = file('spirit'), first = nameOf(name, 'skill'), n = first && (file('skills').skills[first].binds || first), e = n && P.skills[n];
  if (!n) return { amount: null, why: name + ' is not in the skill data' };
  if (!e) return { amount: 0 };
  const s = e.spirit, R = reserveOf(o.supports), scale = R.factor / (1 + Math.max(-99, o.efficiency || 0) / 100), cost = (v) => Math.max(0, Math.round((v + R.add) * scale - 1e-9));
  const pay = (v, times) => (R.life ? { amount: 0, life: round2((v + R.add) * R.life * scale * times) } : { amount: cost(v) * times, each: cost(v) });
  if (s.byMonster) {
    const b = boundOf(name) || {}, who = o.monster || b.monster, m = who && nameOf(who, 'monster'), rows = m && P.monsters[m], row = rows && (o.row !== undefined ? rows[o.row] : rows.length === 1 ? rows[0] : null), times = Math.max(1, o.count || 1);
    if (!who) return { amount: null, why: 'The Spirit cost of ' + n + ' depends on the monster' };
    if (!rows) return { amount: null, why: who + ' is not in the monster table' };
    if (s.percentOfMaximum) {
      const l = (row ? [row] : rows).map((r) => r[1]).filter((v) => v !== null && v !== undefined);
      if (!l.length) return { amount: null, why: m + ' is no companion' };
      const pct = l.map((v) => round2(v * scale)), of = (v) => (o.maximum ? Math.ceil(v * o.maximum / 100 - 1e-9) + cost(0) : null), lo = Math.min(...pct), hi = Math.max(...pct);
      return lo === hi ? Object.assign({ amount: of(lo), percent: lo }, o.maximum ? {} : { why: 'The cost is ' + lo + '% of the maximum Spirit' }) : { amount: null, percent: null, low: of(lo), high: of(hi), why: 'Several monsters have the name ' + m };
    }
    // The table is older than 1.0.0. The change since then is known for a few monsters only.
    const all = row ? [row] : rows, now = (r) => r[2] !== undefined;
    if (row && now(row)) return pay(row[2], times);
    const low = Math.min(...all.map((r) => (now(r) ? r[2] : Math.floor(r[0] * (1 - P.spectreCut) + 1e-9)))), high = Math.max(...all.map((r) => (now(r) ? r[2] : r[0])));
    return { amount: null, low: cost(low) * times, high: cost(high) * times, why: row ? 'The Spirit cost of ' + m + ' since patch 1.0.0 is not known. The table is older' : 'Several monsters have the name ' + m };
  }
  if (/^socketed/.test(s.per || '')) return o.sockets === undefined ? { amount: null, each: cost(s.amount), why: 'The cost counts for each ' + s.per } : pay(s.amount, o.sockets);
  if (s.amount === 0) return { amount: R.add ? cost(0) : 0 };
  const own = s.byGemLevel ? at(s.byGemLevel, o.level) : s.amount;
  if (own === null) return { amount: null, low: cost(Math.min(...s.byGemLevel)), high: cost(Math.max(...s.byGemLevel)), why: 'The cost depends on the gem level of ' + n };
  if (s.per !== 'minion') return pay(own, 1);
  if (o.count === undefined) return { amount: null, each: cost(own), why: 'The cost counts for each minion' };
  return Object.assign(pay(own, Math.max(0, o.count - (s.freeMinions || 0))), s.freeMinions ? { free: s.freeMinions } : null);
}
// Numbers a persistent skill gives: [[key, value, condition]]. Without a level: the values of gem-needs.json, else only
// the values that are the same at every level.
function buffsOf(name, level) {
  const n = nameOf(name, 'skill'), e = n && file('spirit').skills[n]; if (!n) return [];
  if (!level && has(OWN.buffs, n)) return OWN.buffs[n];
  return ((e && e.gives) || []).map(([k, v, when]) => [k, at(v, level), when]).filter((b) => b[1] !== null);
}

// ---- minions ----
// The minions a skill or support summons.
function minionsOf(name) { const M = file('minions').minions, n = nameOf(name); return Object.keys(M).filter((k) => M[k].by.includes(n)); }
// One minion at a gem level: life, hit [low, high] of 100%, attack time in seconds and its skills with their damage.
function minionOf(name, level) {
  const M = file('minions'), n = nameOf(name, 'minion'), m = n && M.minions[n], i = levelIn(level);
  if (!m) { const k = nameOf(name, 'skill'); return k && M.noStats.includes(k) ? { name: k, why: 'Life and damage of this minion are not in the data' } : null; }
  const parts = m.parts.map((p) => Object.assign({}, p, { parts: (p.parts || []).map((x) => Object.assign({}, x, { hit: at(x.hit, i), damage: damageAt(x.damage, i) || null, dot: x.dot ? Object.fromEntries(Object.entries(x.dot).map(([t, v]) => [t, at(v, i)])) : null })) }));
  return Object.assign({}, m, { name: n, level: i, minionLevel: M.levels.minion[i - 1], life: m.life[i - 1], hit: [m.hitMin[i - 1], m.hitMax[i - 1]], hitMin: undefined, hitMax: undefined, parts });
}
// The monsters of one name as spectre, or as companion with { companion: true }: one entry for each.
function monstersOf(name, level, o) {
  const M = file('minions'), n = nameOf(name, 'monster'), i = levelIn(level), L = M.levels.minion[i - 1]; if (!n) return [];
  const more = M.boundHit * (o && o.companion ? 1 + M.companionMore[i - 1] / 100 : 1);
  return M.monsters[n].map(([life, hit, spread, attackTime, critChance, energyShield, byTime, skills], row) => {
    const h = Math.floor(M.levels.hit[L - 1]) * hit / 100 * (byTime ? attackTime : 1), end = (f) => round2(Math.floor(h * f + 1e-9) * more);
    return Object.assign(attackTime ? {} : { why: 'The attack time of ' + n + ' is not in the data' }, { name: n, row, level: i, minionLevel: L, life: Math.floor(M.levels.life[L - 1] * life / 100 + 1e-9), hit: [end(1 - spread / 100), end(1 + spread / 100)], attackTime, critChance, energyShield, skills: skills || null });
  });
}
// The groups of minions a stat line counts for: { who: [], you }. you: the effect is on the character. null: no minion line.
const lineOf = (t) => fold(String(t || '').replace(/\([\d.]+[-\u2013][\d.]+\)/g, '#').replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/[+-]#/g, '#'));
const LINES = once(() => { const m = new Map(); for (const [t, s] of Object.entries(file('minions').scaling)) m.set(lineOf(t), s); return m; });
const minionLine = (text) => LINES().get(lineOf(text)) || null;

// The attribute of a gem, its colour in the game: 'str', 'dex', 'int', or '' when the data has none. as: 'skill' or 'support'.
const ATTRS = ['str', 'dex', 'int'];
function attrOf(name, as) {
  if (as === 'support') { const s = nameOf(name, 'support') || nameOf(String(name).replace(/ I$/, ''), 'support') || nameOf(name + ' I', 'support'); return (s && (GEMS.supports || {})[s]) || ''; }
  const s = nameOf(name, 'skill'), r = (s && (GEMS.skills || {})[s]) || [], most = Math.max(...[0, 1, 2].map((k) => r[k] || 0));
  return most > 0 ? ATTRS[r.indexOf(most)] : '';
}

module.exports = { attrOf, GEMS, SPIRIT_GEMS, cutName, fold, at, nameOf, boundOf, skillOf, rowsOf, setNo, holderOf, attackOf, partAt, supportOf, supportsOfFamily, helpersOf, keyName, fits, rpnText, reserveOf, spiritOf, spiritEntry, qualityReserve, buffsOf, minionsOf, minionOf, monstersOf, minionLine };
