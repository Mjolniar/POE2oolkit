'use strict';
// Gem data: data/skills.json, supports.json, spirit.json, minions.json and src/gemData.js. Run: node scripts/test-gem-data.js
// Every entry is read. The values of data/gem-needs.json stay as they are. 40 values were read by hand on poe2db.tw/us.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const G = require(path.join(ROOT, 'src', 'gemData'));
const NEEDS = require(path.join(ROOT, 'data', 'gem-needs.json'));
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + (JSON.stringify(got) || '').slice(0, 400))); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, a);
// One check for a rule over many entries: the names that break it are printed.
const every = (o, rule, name) => { const bad = Object.entries(o).filter(([k, v]) => !rule(v, k)).map((x) => x[0]); ok(!bad.length, name + ' (' + Object.keys(o).length + ')', bad.slice(0, 12)); };

// ---- files: size, load time, form ----
const D = {};
{
  let bytes = 0;
  for (const n of ['skills', 'supports', 'spirit', 'minions']) {
    const f = path.join(ROOT, 'data', n + '.json'), t = process.hrtime.bigint(), text = fs.readFileSync(f, 'utf8'); D[n] = JSON.parse(text);
    const ms = Number(process.hrtime.bigint() - t) / 1e6; bytes += Buffer.byteLength(text);
    ok(ms < 60, n + '.json loads in less than 60 ms', ms);
    ok(/^\d{4}-\d\d-\d\d$/.test(D[n].read) && D[n].sources.length && D[n].sources.some((s) => /MIT/.test(s)), n + '.json: date and sources with the licence');
    ok(Math.max(...text.split('\n').map((l) => (l.match(/^"[^"]+":\{/g) || []).length)) <= 1 && text.split('\n').length > 100, n + '.json: one entry per line');
  }
  ok(bytes < 1.2e6, 'the four files stay under 1.2 MB', bytes);
}
const TYPES = ['phys', 'fire', 'cold', 'lightning', 'chaos'], isType = (t) => TYPES.includes(t);
const num = (v) => typeof v === 'number' && Number.isFinite(v), int = Number.isInteger;
const list40 = (v, one) => Array.isArray(v) && v.length === 40 && v.every(one || num);
const byLevel = (v, one) => (one || num)(v) || list40(v, one);
const range = (v) => Array.isArray(v) && v.length === 2 && v.every(num) && v[0] >= 0 && v[0] <= v[1];
const rises = (l) => l.every((v, i) => !i || v >= l[i - 1]);
const typed = (o, rule) => Object.entries(o).every(([t, v]) => isType(t) && rule(v));
const convertOk = (c) => isType(c.from) && isType(c.to) && c.from !== c.to && byLevel(c.share, (v) => num(v) && v > 0 && v <= 100);

// ---- skills.json ----
const CLASSES = ['One Hand Swords', 'Two Hand Swords', 'One Hand Maces', 'Two Hand Maces', 'One Hand Axes', 'Two Hand Axes', 'Quarterstaves', 'Staves', 'Bows', 'Crossbows', 'Spears', 'Claws', 'Daggers', 'Flails', 'Talismans', 'Wands', 'Traps', 'Tower Shields', 'Targes', 'Crest Shields', 'Bucklers', 'Unarmed'];
const S = D.skills.skills, typeNames = D.skills.typeNames;
{
  ok(Object.keys(S).length === 607, '607 skills', Object.keys(S).length);
  every(S, (s) => typeof s.kind === 'string' && Array.isArray(s.tags || []) && int(s.tier) && s.tier >= 0 && s.tier <= 19, 'skill: kind, tags, tier');
  every(S, (s) => s.attr.length === 3 && s.attr.every((v) => int(v) && v >= 0 && v <= 100), 'skill: attribute shares');
  every(S, (s) => (s.from ? ['item', 'passive tree', 'other'].includes(s.from) : s.tier > 0), 'skill: a tier or the place it comes from');
  every(S, (s) => (s.weapons || []).every((w) => CLASSES.includes(w)), 'skill: weapon classes are item classes of the app');
  every(S, (s) => int(s.main) && s.main >= -1 && s.main < (s.parts || []).length, 'skill: index of the main part');
  every(S, (s) => s.main < 0 || !s.parts[s.main].noDamage, 'skill: the main part has damage');
  every(S, (s) => ['castTime', 'cooldown', 'uses'].every((k) => s[k] === undefined || byLevel(s[k], (v) => num(v) && v >= 0)), 'skill: times');
  every(S, (s) => (s.quality || []).every((q) => q.length === 2 && typeof q[0] === 'string' && num(q[1]) && q[1] !== 0), 'skill: quality');
  every(S, (s) => (s.types || []).concat([s.minionTypes || []]).every((l) => l.every((i) => int(i) && typeNames[i]) && new Set(l).size === l.length), 'skill: type indexes');
  every(S, (s) => (s.types || []).length || s.from, 'skill: types of every gem');
  every(S, (s) => !s.binds || !!S[s.binds], 'skill: the bound gem is in the list');
  const parts = {}; for (const [n, s] of Object.entries(S)) (s.parts || []).forEach((p, i) => { parts[n + ' / ' + i] = p; });
  every(parts, (p) => p.damage === undefined || byLevel(p.damage, (v) => num(v) && v > 0) && (!Array.isArray(p.damage) || rises(p.damage)), 'part: weapon percent, rising');
  every(parts, (p) => ['base', 'ownWeapon', 'ownOffHand'].every((k) => !p[k] || typed(p[k], (v) => list40(v, range) || range(v))), 'part: damage by type');
  every(parts, (p) => !p.dot || typed(p.dot, (v) => byLevel(v, (x) => num(x) && x >= 0)), 'part: damage over time');
  every(parts, (p) => (p.convert || []).every(convertOk), 'part: conversion');
  every(parts, (p) => (p.gain || []).every((g) => isType(g.to) && byLevel(g.share, (v) => num(v) && v > 0)), 'part: damage gained');
  every(parts, (p) => p.crit === undefined || byLevel(p.crit, (v) => v > 0 && v <= 100), 'part: critical hit chance');
  every(parts, (p) => p.attackSpeed === undefined || byLevel(p.attackSpeed, (v) => v >= 10 && v <= 1000), 'part: attack speed');
  every(parts, (p) => p.pierce === undefined || p.pierce === 'all' || byLevel(p.pierce), 'part: pierce');
  every(parts, (p) => ['attackTime', 'addedAttackTime', 'useTime', 'castTime', 'addedCastTime', 'projectiles', 'chains', 'split', 'bolts', 'totems', 'hitEvery', 'duration', 'cooldown', 'uses', 'dualWield'].every((k) => p[k] === undefined || byLevel(p[k])), 'part: numbers');
  // poe2db.tw/us/Poison_Trap: Gas Cloud, Attack Damage (273 to 779)% of base at levels 7 to 20
  const cloud = S['Poison Trap'].parts.find((p) => p.label === 'Gas Cloud'), burst = S['Poisonburst Arrow'].parts; ok(cloud.damage[6] === 273 && cloud.damage[19] === 779 && cloud.ailmentOnly, 'Gas Cloud of Poison Trap: multiplier of the gem', cloud.damage[19]);
  ok(burst[1].ailmentOnly && String(burst[1].damage) === String(burst[0].damage) && S['Release Toxins'].parts[0].damage[19] === 487, 'Poison Burst and Release Toxins: multiplier of the gem');
  every(parts, (p) => p.noDamage || p.damage !== undefined || p.base || p.dot || p.ownWeapon || p.gain || p.ailmentOnly || p.label, 'part: damage, a mark or a label');
  every(parts, (p) => !Object.values(p).some((v) => Array.isArray(v) && v.length === 40 && v.every((x) => JSON.stringify(x) === JSON.stringify(v[0]))) || p.damage, 'part: a value that never changes is a single value');
  every(D.skills.attacks, (a, n) => S[n] && S[n].parts.some((p) => p.label === a.part && JSON.stringify(p.damage) === JSON.stringify(a.damage[0] === a.damage[39] ? a.damage[0] : a.damage) && p.attackSpeed === a.attackSpeed && p.addedAttackTime === a.addedAttackTime), 'attack: equal to its part');
  every(D.skills.attacks, (a) => list40(a.damage) && (!a.convert || convertOk(a.convert)) && (a.converts || []).every(convertOk), 'attack: 40 values and its conversion');
  ok(D.skills.levelReq.length === 40 && D.skills.levelReq.slice(0, 20).join() === NEEDS.levelReq.join(), 'level needs of gems as in gem-needs.json');
}

// ---- supports.json ----
const U = D.supports.supports;
{
  const OPS = ['AND', 'OR', 'NOT'], keys = D.supports.keys, flags = D.supports.flagNames;
  const depth = (rpn) => { let n = 0; for (const t of rpn) { if (t === 'NOT') { if (n < 1) return -1; } else if (t === 'AND' || t === 'OR') { if (n < 2) return -1; n--; } else if (/^[A-Z][A-Za-z]+$/.test(t)) n++; else return -1; } return n; };
  ok(Object.keys(U).length === 707, '707 supports', Object.keys(U).length);
  every(U, (s) => s.attr === undefined || ['str', 'dex', 'int', 'dex/int'].includes(s.attr), 'support: attribute');
  ok(Object.values(U).filter((s) => !s.attr).length === 30, 'support: 30 have no attribute in the sources');
  every(U, (s) => int(s.tier) && s.tier >= 0 && s.tier <= 5 && (s.source === undefined ? s.tier > 0 : ['lineage', 'runeshape', 'old', 'disabled', 'none'].includes(s.source)), 'support: tier or source');
  every(U, (s) => ['needsRpn', 'excludes'].every((k) => !s[k] || depth(s[k]) >= 1), 'support: the type lists can be worked out');
  every(U, (s) => [...(s.adds || []), ...(s.addsMinion || [])].every((t) => !OPS.includes(t) && /^[A-Z][A-Za-z]+$/.test(t)), 'support: added types');
  every(U, (s) => Object.entries(s.effect || {}).every(([k, v]) => keys[k] && num(v)), 'support: effect keys and numbers');
  every(U, (s) => [...(s.cond || []), ...(s.self || [])].every((c) => keys[c[0]] && (num(c[1]) || range(c[1]) || c[1] === null) && (c[2] === undefined || typeof c[2] === 'string')) && (s.cond || []).every((c) => c[2]), 'support: conditional numbers');
  every(U, (s) => (s.gain || []).every((g) => isType(g.to) && num(g.share)), 'support: damage gained');
  every(U, (s) => (s.convert || []).every(convertOk), 'support: conversion');
  every(U, (s) => (s.flags || []).every((f) => flags[f[0]] || Object.keys(flags).some((k) => /_$/.test(k) && f[0].startsWith(k))), 'support: flags have a name');
  every(U, (s, n) => (s.spirit || 0) === (D.spirit.supports[n] || 0) && (s.reserve || 1) === (D.spirit.reserve[n] || 1), 'support: Spirit and reservation factor equal to spirit.json');
  every(U, (s) => s.cost === undefined || (s.cost > 0 && s.cost < 5), 'support: cost factor');
}

// ---- spirit.json ----
const P = D.spirit, M = D.minions;
{
  ok(Object.keys(P.skills).length === 174 && Object.keys(P.monsters).length === 542, '174 persistent skills, 542 monsters', [Object.keys(P.skills).length, Object.keys(P.monsters).length]);
  every(P.skills, (s, n) => !!S[n], 'Spirit: the skill is in skills.json');
  every(P.skills, ({ spirit: s }) => [int(s.amount) && s.amount >= 0 && s.amount <= 200, list40(s.byGemLevel, (v) => int(v) && v > 0), !!s.byMonster].filter(Boolean).length === 1, 'Spirit: one kind of cost');
  every(P.skills, ({ spirit: s }) => !s.byGemLevel || s.byGemLevel.every((v, i, l) => !i || v <= l[i - 1]), 'Spirit: minions get cheaper with the gem level');
  every(P.skills, ({ spirit: s }) => (s.amount === 0 ? true : ['skill', 'minion', 'spectre', 'companion', 'socketed curse', 'socketed banner'].includes(s.per)), 'Spirit: what the cost counts for');
  every(P.skills, (s) => (s.gives || []).every((g) => g.length === 3 && /^[a-z_]+$/.test(g[0]) && byLevel(g[1], (v) => num(v) && v > 0) && typeof g[2] === 'string'), 'Spirit: buff numbers');
  every(P.supports, (v, n) => U[n] && int(v) && v > 0, 'Spirit of supports');
  every(P.reserve, (v, n) => U[n] && v > 0.5 && v < 2, 'reservation factors');
  every(P.monsters, (l, n) => M.monsters[n] && l.length === M.monsters[n].length && l.every((r) => int(r[0]) && r[0] > 0 && r[0] < 400 && (r[1] === null || (r[1] > 0 && r[1] <= 100)) && (r[2] === undefined || (r[2] <= r[0] && r[2] >= Math.floor(r[0] * (1 - P.spectreCut))))), 'monster: Spirit in range, rows as in minions.json');
}

// ---- minions.json ----
{
  const GROUPS = ['all minions', 'companions', 'spectres', 'command skills', 'temporary minions', 'persistent minions', 'undead minions', 'allies in your Presence'];
  ok(Object.keys(M.minions).length === 33 && Object.keys(M.monsters).length === 542, '33 minions, 542 monsters');
  every(M.minions, (m) => m.by.length && m.by.every((n) => S[n] || U[n]), 'minion: the skill or support that summons it');
  every(M.minions, (m) => ['temporary', 'persistent', 'companion'].includes(m.kind) && m.groups.every((g) => GROUPS.includes(g)), 'minion: kind and groups');
  every(M.minions, (m) => list40(m.life, (v) => int(v) && v > 0) && rises(m.life) && list40(m.hitMin) && list40(m.hitMax) && rises(m.hitMax) && m.hitMin.every((v, i) => v <= m.hitMax[i]), 'minion: life and hit rise with the level');
  every(M.minions, (m) => (m.attackTime === undefined ? m.parts.every((s) => s.castTime || s.cooldown || s.kind === 'spell') : m.attackTime > 0.1 && m.attackTime < 5) && m.critChance >= 0 && m.critChance <= 100, 'minion: attack time and critical hit chance');
  every(M.minions, (m) => (m.parts || []).every((s) => ['attack', 'spell', 'other'].includes(s.kind) && (s.parts || []).every((p) => (p.hit === undefined || byLevel(p.hit, (v) => v > 0)) && (!p.damage || typed(p.damage, (v) => list40(v, range))) && (!p.dot || typed(p.dot, (v) => byLevel(v))))), 'minion: its skills');
  every(M.monsters, (l) => l.every((r) => r.length >= 7 && r[0] > 0 && r[1] >= 0 && r[2] >= 0 && r[2] <= 100 && (r[3] === null || r[3] > 0) && r[4] >= 0 && r[5] >= 0 && r[5] <= 100), 'monster: life, hit, spread, attack time');
  ok(Object.values(M.monsters).flat().filter((r) => r[3] === null).length === 5, 'monster: 5 have no attack time in the sources');
  every(M.monsters, (l) => l.length === 1 || l.every((r) => typeof r[7] === 'string'), 'monster: rows of one name have their skills');
  every(M.scaling, (s) => Array.isArray(s.who) && (s.who.length || s.you) && s.who.every((g) => GROUPS.includes(g)), 'minion line: its groups');
  ok(M.levels.minion.length === 40 && M.levels.life.length === 100 && M.levels.hit.length === 100 && rises(M.levels.life) && rises(M.levels.hit) && M.levels.minion[39] === 80, 'level tables');
  every(Object.fromEntries(M.noStats.map((n) => [n, n])), (n) => !!S[n], 'minion without stats: the skill is in skills.json');
  // A minion with 100% life has the life of the level table.
  eq(M.minions['Living Lightning'].life.map((v, i) => v - Math.floor(M.levels.life[M.levels.minion[i] - 1])).filter(Boolean), [], 'life of the table at the minion level');
}

// ---- names ----
for (const [k, now] of Object.entries(D.skills.aliases)) ok(S[now] && !S[k] && G.nameOf(k, 'skill') === now, 'old skill name: ' + k, G.nameOf(k, 'skill'));
for (const [k, now] of Object.entries(D.supports.aliases)) ok(U[now] && !U[k] && G.nameOf(k, 'support') === now && G.supportOf(k).name === now, 'old support name: ' + k, G.nameOf(k, 'support'));
every(S, (s, n) => G.nameOf(n) === n && G.nameOf(n.toUpperCase(), 'skill') !== null, 'every skill name resolves to itself');
every(U, (s, n) => G.nameOf(n, 'support') === n && G.nameOf(n + ' Support', 'support') === n, 'every support name resolves to itself, with the word Support too');
eq([G.nameOf('Oisin\u2019s Oath'), G.nameOf('rapid attacks ii'), G.nameOf('Spectre: Quill Crab'), G.nameOf('Bind Spectre'), G.nameOf('Not A Gem'), G.nameOf(undefined)], ['Ois\u00edn\'s Oath', 'Rapid Attacks II', 'Spectre', 'Spectre', null, null], 'accents, apostrophes, case, bound gems and unknown names');

// ---- the values of gem-needs.json ----
{
  const g = G.GEMS;
  for (const k of ['skills', 'supports', 'spirit', 'spiritByLevel', 'spiritFirst', 'spiritPer', 'buffs', 'effects', 'attacks']) every(NEEDS[k], (v, n) => JSON.stringify(g[k][n]) === JSON.stringify(v), 'gem-needs.json ' + k + ': the same value');
  for (const k of ['spiritNone', 'needsShield']) ok(NEEDS[k].every((n) => g[k].includes(n)), 'gem-needs.json ' + k + ': the same names');
  eq([g.levelReq, g.supportNeed, g.ownAttacks], [NEEDS.levelReq, NEEDS.supportNeed, Object.keys(NEEDS.attacks)], 'gem-needs.json: level needs, need of a support and the attacks');
  // The research values are the same as the values read in the game for the Knight.
  every(NEEDS.skills, (v, n) => S[n] && (S[n].from ? v[3] === 0 : JSON.stringify(S[n].attr.concat(S[n].tier)) === JSON.stringify(v)), 'skills.json: attributes and tier as in gem-needs.json');
  every(NEEDS.supports, (v, n) => U[n] && U[n].attr === v, 'supports.json: attribute as in gem-needs.json');
  every(NEEDS.spirit, (v, n) => ((P.skills[n] || {}).spirit || {}).amount === v || P.supports[n] === v, 'spirit.json: cost as in gem-needs.json');
  every(NEEDS.spiritByLevel, (v, n) => JSON.stringify(P.skills[n].spirit.byGemLevel.slice(0, v.length)) === JSON.stringify(v), 'spirit.json: cost by level as in gem-needs.json');
  every(NEEDS.spiritNone.reduce((o, n) => Object.assign(o, { [n]: n }), {}), (n) => !P.skills[n] || P.skills[n].spirit.amount === 0, 'spirit.json: skills with no cost');
  every(NEEDS.attacks, (v, n) => JSON.stringify([D.skills.attacks[n].damage, D.skills.attacks[n].convert]) === JSON.stringify([v.damage, v.convert]), 'skills.json: the attack of the Knight');
  every(NEEDS.effects, (v, n) => Object.entries(v).every(([k, x]) => U[n].effect[k] === x), 'supports.json: effects as in gem-needs.json');
  ok(Object.keys(g.skills).length === Object.keys(S).length && Object.keys(g.attacks).length === 272, 'GEMS has every skill and attack');
  ok(g.supports['Blind II'] === g.supports['Blinding Potency'] && 'Blind II' in g.supports && !Object.keys(g.supports).includes('Blind II'), 'GEMS: old names are found and are not in the list of keys');
  every(S, (s, n) => !s.from || NEEDS.skills[n] || g.skills[n].join() === '0,0,0,0', 'GEMS: a skill no gem gives has no attribute need');
}

// ---- 40 values, read on the pages of poe2db.tw/us on 2026-12-28 ----
{
  const at = (n, l, part) => G.partAt(n, l, part) || {}, row = (n) => G.skillOf(n);
  const SAMPLE = [
    ['Boneshatter, level 20', at('Boneshatter', 20).damage, 312], ['Boneshatter shockwave, level 40', at('Boneshatter', 40, 'Shockwave').damage, 2631], ['Boneshatter, added attack time', at('Boneshatter', 1).addedAttackTime, 0.45],
    ['Comet cold damage, level 20', at('Comet', 20).base.cold, [787, 1181]], ['Comet, cast time and critical hit chance', [row('Comet').castTime, at('Comet', 20).crit], [2.4, 13]],
    ['Fireball, level 20', at('Fireball', 20).base.fire, [266, 399]], ['Fireball, cast time and critical hit chance', [row('Fireball').castTime, at('Fireball', 1).crit], [1.2, 7]],
    ['Essence Drain hit, level 20', at('Essence Drain', 20).base.chaos, [138, 257]], ['Essence Drain per second, level 20', at('Essence Drain', 20, 'Damage over Time').dot.chaos, 454.8],
    ['Sunder, level 20', at('Sunder', 20).damage, 653], ['Sunder shockwave, level 40', at('Sunder', 40, 'Shockwave').damage, 1176], ['Sunder, added attack time', at('Sunder', 20).addedAttackTime, 0.7],
    ['Explosive Grenade, level 1', at('Explosive Grenade', 1).damage, 215], ['Explosive Grenade, conversion', at('Explosive Grenade', 1).convert, [{ from: 'phys', to: 'fire', share: 80 }]], ['Explosive Grenade, cooldown and uses', [row('Explosive Grenade').cooldown, row('Explosive Grenade').uses], [5, 3]],
    ['Gas Arrow explosion, level 20', at('Gas Arrow', 20, 'Explosion').damage, 876], ['Gas Arrow, tier and attributes', [row('Gas Arrow').tier, row('Gas Arrow').attr], [7, [0, 100, 0]]],
    ['Lightning Arrow, level 40', at('Lightning Arrow', 40).damage, 662], ['Falling Thunder, level 20', at('Falling Thunder', 20).damage, 437], ['Falling Thunder, attack speed and weapon', [at('Falling Thunder', 1).attackSpeed, row('Falling Thunder').weapons], [60, ['Quarterstaves']]],
    ['Viper Strike, level 20', at('Viper Strike', 20).damage, 217], ['Fire Trap, level 40', at('Fire Trap', 40).damage, 1991], ['Fire Trap, weapon', row('Fire Trap').weapons, ['Traps']],
    ['Cyclone, level 20', at('Cyclone', 20).damage, 72], ['Cyclone, attack speed', at('Cyclone', 20).attackSpeed, 330], ['Tempest Bell shockwave, level 20', at('Tempest Bell', 20, 'Shockwave').damage, 119],
    ['Whirling Slash, level 20', at('Whirling Slash', 20).damage, 218], ['Ethereal Knives, projectiles at level 40', at('Ethereal Knives', 40).projectiles, 14], ['Explosive Spear explosion, level 20', at('Explosive Spear', 20, 'Explosion').damage, 489],
    ['Detonate Dead, level 20', at('Detonate Dead', 20).base.fire, [145, 218]], ['Hammer of the Gods, level 40', at('Hammer of the Gods', 40).damage, 2938], ['Leap Slam, level 20', at('Leap Slam', 20).damage, 449],
    ['Tornado per second, level 20', at('Tornado', 20).dot.phys, 219.1], ['Fragmentation Rounds against frozen, level 20', at('Fragmentation Rounds', 20, 'Vs Frozen').damage, 1429],
    ['Charged Slash, level 20: base and projectiles', [at('Charged Slash', 20).damage, at('Charged Slash', 20, 'Projectiles').damage], [203, 187]], ['Spark, projectiles at level 20', at('Spark', 20).projectiles, 9],
    ['Cold-Infused Spark, level 40', at('Spark', 40, 'Cold-Infused').base.cold, [2379, 3568]], ['Pounce, cooldown at level 20 and 40', [G.at(row('Pounce').cooldown, 20), G.at(row('Pounce').cooldown, 40)], [5.1, 4.4]],
    ['Blasphemy, Spirit per curse', G.spiritOf('Blasphemy', { sockets: 1 }).amount, 60], ['Hulking Minions, reservation', G.reserveOf(['Hulking Minions']).factor, 1.3],
  ];
  ok(SAMPLE.length === 40, '40 sample values', SAMPLE.length);
  for (const [name, got, want] of SAMPLE) eq(got, want, 'sample: ' + name);
}

// ---- does a support fit ----
{
  const fit = (a, b, c) => G.fits(a, b, c).ok, why = (a, b, c) => G.fits(a, b, c).why || '';
  for (const n of ['Rapid Attacks II', 'Elemental Armament II', 'Efficiency II', "Vorana's Siege", 'Close Combat II']) ok(fit(n, 'Charged Slash') === true, n + ' works with Charged Slash', G.fits(n, 'Charged Slash'));
  ok(fit('Rapid Attacks II', 'Spark') === false && /attack/.test(why('Rapid Attacks II', 'Spark')), 'an attack support does not work with a spell');
  ok(fit('Rapid Attacks II', 'Herald of Ash') === false && /herald/.test(why('Rapid Attacks II', 'Herald of Ash')), 'an excluded type is named', why('Rapid Attacks II', 'Herald of Ash'));
  ok(fit('Hulking Minions', 'Skeletal Sniper') === true && fit('Hulking Minions', 'Raise Zombie') === false, 'persistent minions only');
  ok(fit('Rapid Attacks II', 'Skeletal Sniper') === true, 'the types of the minion count');
  ok(fit('Unleash', 'Spark') === true && fit('Unleash', 'Charged Slash') === false, 'a support for spells');
  ok(fit('Rapid Attacks I', 'Charged Slash', ['Rapid Attacks II']) === false && /same family/.test(why('Rapid Attacks I', 'Charged Slash', ['Rapid Attacks II'])), 'one support of a family');
  ok(fit('Ritualistic Curse', 'Blasphemy') === null && fit('Ritualistic Curse', 'Blasphemy', ['Despair']) === true && fit('Rapid Attacks II', 'Blasphemy', ['Despair']) === false, 'a gem that holds other skills', G.fits('Ritualistic Curse', 'Blasphemy', ['Despair']));
  ok(fit('No Such Support', 'Spark') === null && fit('Unleash', 'No Such Skill') === null && /not in the/.test(why('No Such Support', 'Spark')), 'unknown names: no answer, with the reason');
  ok(G.fits('Sharpened Blades', 'Charged Slash').open, 'a weapon limit without a list is named');
  // Every support gets an answer on every skill, and every support from an uncut gem fits a skill.
  const names = Object.keys(S), none = [], bad = [];
  for (const [n, s] of Object.entries(U)) { let hit = 0; for (const k of names) { const r = G.fits(n, k); if (r.ok === true) hit++; else if (!r.why) bad.push(n + ' / ' + k); } if (!hit && !s.source) none.push(n); }
  ok(!bad.length, 'an answer without a yes has a reason', bad.slice(0, 5));
  ok(!none.length, 'every support from an uncut gem works with a skill', none);
}

// ---- skills that a support triggers ----
for (const [n, low, high] of [['Dark Consequences', 186, 345], ['Doom Blast', 325, 604]]) {
  const x = S[n], b = x && x.parts[0].base.chaos;
  ok(x && x.from === 'other' && U[x.by] && x.castTime === undefined && x.cooldown === undefined && b.length === 40 && b[19].join() === [low, high].join() && x.parts[0].crit === 7, 'triggered skill: its support, 40 levels, no rate: ' + n, x && [x.by, b[19]]);
}

// ---- Spirit, buffs, minions ----
{
  const s = (n, o) => G.spiritOf(n, o);
  eq([s('War Banner').amount, s('War Banner', { supports: ['Cannibalism I'] }).amount, s('Fireball').amount, s('Enduring Legacy', { sockets: 3 }).amount], [30, 45, 0, 180], 'Spirit: a skill, its support, a skill with no cost, a cost per socket');
  eq([s('Skeletal Sniper', { level: 20, count: 4 }).amount, s('Skeletal Sniper', { level: 20, count: 4, supports: ['Hulking Minions'], efficiency: 20 }).amount, s('Skeletal Warrior', { level: 19, count: 5 }).amount], [120, 128, 60], 'Spirit: minions with a count, a factor and two free minions');
  ok(s('Skeletal Sniper').amount === null && s('Skeletal Sniper').low === 26 && s('Skeletal Sniper').high === 90 && s('Skeletal Sniper').why, 'Spirit: no gem level gives a range', s('Skeletal Sniper'));
  eq([s('Spectre: Bladelash Transcendent').amount, s('Spectre', { monster: 'Vaal Guard', row: 0 }).amount, s('Spectre: Plague Harvester').amount], [48, 32, 84], 'Spirit of the spectres with a value of 1.0');
  { const q = s('Spectre: Quill Crab', { row: 0 }); ok(q.amount === null && q.low === 24 && q.high === 38 && /not known/.test(q.why), 'Spirit of the other spectres: a range with the reason', q); }
  eq([s('Companion: Quadrilla', { maximum: 300 }).amount, s('Companion: Quadrilla').percent, s('Tame Beast').amount], [127, 42.3, null], 'Spirit of a companion: a percent of the maximum');
  ok(s('War Banner', { supports: ["Atziri's Communion"] }).life === 19.8 && s('No Such Skill').amount === null, 'Life in place of Spirit, and an unknown name');
  ok(s('Blink').bothSets === true && s('War Banner').bothSets === undefined, 'a skill that is on in both weapon sets');
  eq(G.buffsOf('War Banner'), NEEDS.buffs['War Banner'], 'buffs without a level: the values of gem-needs.json');
  ok(G.buffsOf('War Banner', 20).some((b) => b[0] === 'atk_more' && b[1] === 25) && !G.buffsOf('Purity of Fire').length && G.buffsOf('Purity of Fire', 20)[0].join() === 'res_fire,41,', 'buffs at a level', G.buffsOf('Purity of Fire', 20));
  const a = G.minionOf('Skeletal Sniper', 20);
  ok(a.life === 1369 && a.hit.join() === '164,304' && a.minionLevel === 40 && a.parts[1].parts[2].hit === 630, 'a minion at gem level 20', [a.life, a.hit]);
  ok(G.minionOf('Bone Offering').why && G.minionOf('Spark') === null && G.minionsOf('Pounce').join() === 'Wolf Companion' && G.minionsOf('Living Lightning II').join() === 'Living Lightning', 'minions of a skill or support, and one with no data');
  const v = G.monstersOf('Vaal Guard', 20);
  ok(v.length === 3 && v[0].life === 2490 && v[0].hit.join() === '203.75,305' && /Grenade/.test(v[0].skills), 'three monsters with one name', v[0]);
  eq([G.minionLine('Minions deal 25% increased Damage').who, G.minionLine('Companions have (10-20)% increased maximum Life').who, G.minionLine('30% increased Damage while your Companion is in your Presence').you, G.minionLine('20% increased Spell Damage')], [['all minions'], ['companions'], true, null], 'the minions a stat line counts for');
}

// ---- skills in other gems ----
{
  const row = (r) => [r.skill, r.sups.join('+'), r.host, r.held.join('+')], rows = (gems, hosted) => G.rowsOf({ gems, hosted }).map(row), META = 'Cast on Elemental Ailment', TWO = 'Enduring Legacy';
  eq([rows([[META, ['Unleash']], ['Comet', []]], { Comet: META }), rows([[META, ['Unleash', 'Comet']]])], [[[META, 'Unleash', null, 'Comet'], ['Comet', 'Unleash', META, '']], [[META, 'Unleash', null, 'Comet'], ['Comet', 'Unleash', META, '']]], 'a skill in another gem: both forms of a guide give the same rows');
  eq(rows([[TWO, []], ['War Banner', ['Heft']], ['Dread Banner', []]], { 'War Banner': TWO, 'Dread Banner': TWO }), [[TWO, '', null, 'War Banner+Dread Banner'], ['War Banner', '', TWO, ''], ['Dread Banner', '', TWO, ''], ['War Banner', 'Heft', null, '']], 'a skill in a gem and with sockets of its own: two rows');
  eq([rows([[TWO, []], ['War Banner', ['Heft']], ['War Banner', []]], { 'War Banner': TWO }), rows([['War Banner', []], [TWO, ['Unleash']], ['War Banner', []]], { 'War Banner': TWO })],
    [[[TWO, '', null, 'War Banner'], ['War Banner', '', TWO, ''], ['War Banner', 'Heft', null, '']], [['War Banner', '', null, ''], [TWO, 'Unleash', null, 'War Banner'], ['War Banner', 'Unleash', TWO, '']]], 'both rows in the list of the guide: no third one');
  eq([rows([['Comet', []]], { Comet: META }), rows([['Arc', ['Made-up Support']], null, []]), G.rowsOf(null)], [[['Comet', '', null, '']], [['Arc', 'Made-up Support', null, '']], []], 'the gem is not in the stage, an unknown name, no stage');
  eq([G.rowsOf({ gems: [['Arc', [], 'set1']] })[0].set, G.rowsOf({ gems: [['Arc', [], 2]] })[0].set], ['set1', 2], 'the weapon set as the guide writes it');
  eq([META, 'Spellslinger', 'Summon Squire', 'Ancestral Warrior Totem', 'Blasphemy', 'Arc', 'Viper Strike', 'No Such Skill'].map(G.holderOf), ['trigger', 'trigger', 'minion', 'totem', 'other', null, null, null], 'what a gem does with the skills in it');
  eq([G.qualityReserve('Blasphemy', 20), G.qualityReserve('Ghost Dance', 20), G.qualityReserve('Arc', 20), G.qualityReserve('Blasphemy', 0)], [10, 20, 0, 0], 'Reservation Efficiency of the gem quality');
  eq(G.spiritOf('Skeletal Warrior', { level: 20, count: 1 }).free, 2, 'minions that reserve nothing');
  ok(G.nameOf('Remnant Potency I', 'support') === 'Remnant Potency', 'a support with another name on the page', G.nameOf('Remnant Potency I', 'support'));
}

// ---- no name decides anything in the code ----
{
  const text = fs.readFileSync(path.join(ROOT, 'src', 'gemData.js'), 'utf8').replace(/^\s*\/\/.*$/gm, ''), quoted = new Set((text.match(/'[^'\n]+'/g) || []).map((t) => t.slice(1, -1)));
  ok(![...quoted].some((t) => S[t] || U[t]), 'src/gemData.js holds no skill or support name', [...quoted].filter((t) => S[t] || U[t]));
}

console.log((failed ? 'FAILED ' + failed + ', ' : 'ok, ') + passed + ' checks passed');
process.exit(failed ? 1 : 0);
