'use strict';
// Writes data/skills.json, data/supports.json, data/spirit.json and data/minions.json from the research files.
// Run: node scripts/build-gem-data.js [research folder] [output folder]
// Research folder: the default is backups/research-classes-2026-12-28. It holds data/skills.json, supports.json,
// spirit.json, minions.json and skill-types.json. skill-types.json is made from dl/repoe-skills/skills.json when that
// export is in the folder (37 MB, repoe-fork/poe2, commit cc38b76, export 1.0.1.2.2).
// Numbers: Path of Building PoE2 (MIT, PathOfBuildingCommunity/PathOfBuilding-PoE2, dev, commit cce19dd), the RePoE
// export above and poe2db.tw. The rules src/gemData.js uses with them come from Path of Building too: CalcTools.lua,
// CalcActiveSkill.lua and CalcDefence.lua.
// The files are not edited by hand. A wrong value is corrected in this script, with its source.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FROM = path.resolve(process.argv[2] || path.join(ROOT, 'backups', 'research-classes-2026-12-28'));
const TO = path.resolve(process.argv[3] || path.join(ROOT, 'data'));
const READ = '2026-12-28';
const read = (...p) => JSON.parse(fs.readFileSync(path.join(FROM, ...p), 'utf8'));
const stop = (t) => { throw new Error(t); };
const fill = (o) => { for (const k in o) if (o[k] === undefined || o[k] === null || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
const same = (l) => (Array.isArray(l) && l.length > 1 && l.every((x) => JSON.stringify(x) === JSON.stringify(l[0])) ? l[0] : l);
const TYPE = { physical: 'phys', phys: 'phys', fire: 'fire', cold: 'cold', lightning: 'lightning', chaos: 'chaos' };
const type = (t) => TYPE[t] || stop('damage type ' + t);
const byType = (o) => o && Object.fromEntries(Object.entries(o).map(([t, v]) => [type(t), v]));

// ---- corrections and names, each with its source ----
// Item classes: the weapon limits of the export under the names the app uses. Path of Building has "Targe" for every
// armoured shield. The export lists Tower Shields, Targes and Crest Shields.
const CLASS = { 'One Hand Sword': 'One Hand Swords', 'Two Hand Sword': 'Two Hand Swords', 'One Hand Mace': 'One Hand Maces', 'Two Hand Mace': 'Two Hand Maces', 'One Hand Axe': 'One Hand Axes', 'Two Hand Axe': 'Two Hand Axes', Warstaff: 'Quarterstaves', Staff: 'Staves', Bow: 'Bows', Crossbow: 'Crossbows', Spear: 'Spears', Claw: 'Claws', Dagger: 'Daggers', Flail: 'Flails', Talisman: 'Talismans', Wand: 'Wands', TrapTool: 'Traps', TowerShield: 'Tower Shields', Targe: 'Targes', CrestShield: 'Crest Shields', Buckler: 'Bucklers', Unarmed: 'Unarmed', 'Thrown Shield': null };
// The export has {0} for the monster of a bound minion.
const BOUND = { 'Spectre: {0}': ['Spectre', 7], 'Companion: {0}': ['Companion', 7], 'Soul Crystal: {0}': ['Soul Crystal', 0] };
// Spirit of spectres. Path of Building has the values from before 1.0.0. The 1.0.0 notes (poe2db.tw/us/Version_1.0.0,
// Bind Spectre) lower them by up to 35% for monsters with lower life and damage, and by nothing at the high end.
// Values of 1.0 from two Minion guides of December 2026: 32, 48 and 84.
const SPECTRE_CUT = 0.35;
const SPECTRE_NOW = { 'Vaal Guard': [50, 32], 'Bladelash Transcendent': [60, 48], 'Plague Harvester': [84, 84], 'Gargantuan Wasp': [84, 84] };
// Names from before 1.0.0 and the names they have now: poe2db.tw/us/Version_1.0.0, "has been renamed" and "converted into".
// The notes say Elemental Conflux for Elemental Armament III. The export has the same id under Elemental Confluence, and
// Elemental Conflux is a buff skill. Ballistics has the id of Projectile Acceleration III in the export.
const SUPPORT_NOW = {
  'Accelerated Growth II': 'Malignant Growth', Ambush: 'Find Weakness', 'Ammo Conservation III': 'Measured Ammo Conservation', 'Bidding III': "Master's Will",
  'Blind I': 'Surprise Attack', 'Blind II': 'Blinding Potency', 'Brutality III': 'Pure Brutality', 'Crescendo III': 'Ancestral Crescendo', 'Elemental Armament III': 'Elemental Confluence',
  'Empowered Sparks I': 'Charged Sparks', 'Empowered Sparks II': 'Polar Sparks', 'Eternal Flame III': 'Inferno', 'Fresh Clip I': 'Fresh Clip', 'Fresh Clip II': 'Rapid Clip',
  Inhibitor: 'Charge Inhibitor', 'Jagged Ground II': 'Tectonic Ground', 'Nova Projectiles II': 'Burst Nova', Overcharge: 'Overamplification', 'Pin I': 'Pin', 'Profanity II': 'Pervasive Profanity',
  'Projectile Acceleration II': 'Phasing', 'Projectile Deceleration I': 'Heavy Projectiles I', 'Projectile Deceleration II': 'Heavy Projectiles II', 'Projectile Acceleration III': 'Ballistics', 'Rapid Attacks III': 'Frantic Rapid Attacks',
  'Refraction III': 'Subjugation', 'Remnant Potency II': 'Remnant Resonance', 'Stun III': 'Relentless Stun', 'Swift Affliction III': 'Acute Affliction', 'Thrill of the Kill': 'Thrill of the Kill I',
  'Upheaval II': 'Seismic Upheaval', 'Cold Penetration': 'Elemental Penetration', 'Fire Penetration': 'Elemental Penetration', 'Fire Penetration I': 'Elemental Penetration', 'Lightning Penetration': 'Elemental Penetration', Rupture: 'Compound Fracture',
};
// Two crossbow pairs of the notes swapped their names (Shockburst and Galvanic). Both names are present names, so no entry.
const SKILL_NOW = { 'Lingering Mirage': 'Projected Mirage', "Ruzhan's Trap": "Ruzhan's Gambit" };
// The gem that binds a spectre has no entry of its own. Tame Beast has one.
const SKILL_ALSO = { 'Bind Spectre': 'Spectre' };
// Parts that poison without a hit and have no multiplier of their own. The research has no damage for them. Path of Building
// (CalcOffence.lua, baseMultiplier) uses the multiplier of the gem effect then: PoisonBurstArrowPlayer (the list of the arrow),
// PoisonTrapPlayer (Data/Skills/act_int.lua) and ReleaseToxinsPlayer (Data/Skills/other.lua). poe2db.tw/us/Poison_Trap has
// (273 to 779)% for the Gas Cloud at levels 7 to 20. A name in place of a list: the part with the same list.
const CLOUDS = {
  'Poisonburst Arrow': ['Poison Burst', 'Arrow'],
  'Poison Trap': ['Gas Cloud', [160, 176, 194, 213, 232, 252, 273, 294, 314, 337, 362, 390, 422, 457, 496, 540, 590, 645, 708, 779, 857, 942, 1037, 1140, 1254, 1380, 1518, 1670, 1837, 2020, 2222, 2445, 2689, 2958, 3254, 3579, 3937, 4331, 4764, 5241]],
  'Release Toxins': ['Gas Cloud', [100, 110, 121, 133, 145, 157, 170, 184, 196, 210, 226, 244, 263, 285, 310, 338, 369, 403, 443, 487, 536, 589, 648, 713, 784, 862, 949, 1044, 1148, 1263, 1389, 1528, 1681, 1849, 2034, 2237, 2461, 2707, 2978, 3275]]
};
// The gem becomes a bound gem. Supports and Spirit count for that one.
const BINDS = { 'Tame Beast': 'Companion' };

// ---- skill types ----
// Types a support asks for, one list per effect of a gem. Only types that a support names are kept.
function skillTypes(K, spirit, used) {
  const big = path.join(FROM, 'dl', 'repoe-skills', 'skills.json'), small = path.join(FROM, 'data', 'skill-types.json');
  if (!fs.existsSync(big)) return JSON.parse(fs.readFileSync(small, 'utf8')).effects;
  const S = JSON.parse(fs.readFileSync(big, 'utf8')), effects = {}, ids = new Set();
  for (const s of Object.values(K)) { ids.add(s.effect); for (const p of s.parts) ids.add(p.effect); }
  for (const s of Object.values(spirit)) ids.add(s.id);
  for (const id of [...ids].sort()) {
    const a = S[id] && S[id].active_skill; if (!a) stop('no skill types: ' + id);
    effects[id] = fill({ types: (a.types || []).filter((t) => used.has(t)), minion: (a.minion_types || []).filter((t) => used.has(t)), weapons: a.weapon_restrictions });
  }
  const out = path.join(TO, '..', 'backups', 'research-classes-2026-12-28', 'data', 'skill-types.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, '{\n"source": "repoe-fork/poe2, commit cc38b76, export 1.0.1.2.2: skills.json, active_skill.types, minion_types and weapon_restrictions. Types that no support names are left out.",\n"effects": {\n' + rows(effects) + '\n}\n}\n');
  return effects;
}

// ---- writing: one entry per line ----
const rows = (o) => Object.entries(o).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n');
function write(name, head, blocks) {
  const text = '{\n' + rows(head) + ',\n' + Object.entries(blocks).map(([k, v]) => JSON.stringify(k) + ':{\n' + rows(v) + '\n}').join(',\n') + '\n}\n';
  JSON.parse(text);
  fs.writeFileSync(path.join(TO, name), text);
  console.log(name.padEnd(15), String(Math.round(Buffer.byteLength(text) / 1024)).padStart(4) + ' KB ', Object.entries(blocks).map(([k, v]) => Object.keys(v).length + ' ' + k).join(', '));
}
const sorted = (o) => Object.fromEntries(Object.keys(o).sort((a, b) => (a < b ? -1 : 1)).map((k) => [k, o[k]]));

// ---- skills.json ----
const PART_KEEP = ['attackSpeed', 'attackTime', 'addedAttackTime', 'useTime', 'castTime', 'addedCastTime', 'crit', 'projectiles', 'projectilesFixed', 'pierce', 'chains', 'split', 'bolts', 'totems', 'hitEvery', 'duration', 'cooldown', 'uses', 'channel', 'dualWield', 'bothWeapons', 'ailmentOnly', 'noDamage'];
function partOf(p, kind, name) {
  const attack = p.kind === 'attack';
  // Added damage: the percent of the skill for attacks, 100% for spells. src/gemData.js fills it in.
  if (p.addedEffect !== undefined && JSON.stringify(p.addedEffect) !== JSON.stringify(attack ? p.damage : 100)) stop('added damage differs: ' + name);
  const shield = p.perShieldArmour && Object.assign({ armour: p.perShieldArmour.armour }, byType(Object.fromEntries(Object.entries(p.perShieldArmour).filter(([k]) => k !== 'armour'))));
  const o = { label: p.label, kind: p.kind !== kind ? p.kind : undefined, damage: same(p.damage), base: byType(p.base), ownWeapon: byType(p.ownWeapon), ownOffHand: byType(p.ownOffHand), perShieldArmour: shield, dot: byType(p.dotPerSecond) };
  if (p.convert) o.convert = p.convert.map((c) => ({ from: type(c.from), to: type(c.to), share: same(c.share) }));
  if (p.gain) o.gain = p.gain.map((g) => ({ to: type(g.to), share: same(g.share) }));
  for (const k of PART_KEEP) if (p[k] !== undefined) o[k] = same(p[k]);
  if (p.weaponDamage === false) o.weaponDamage = false;
  return fill(o);
}
const spiritSource = read('data', 'spirit.json');
const skillSource = read('data', 'skills.json'), supportSource = read('data', 'supports.json'), minionSource = read('data', 'minions.json');
const OPS = new Set(['AND', 'OR', 'NOT']);
const used = new Set(Object.values(supportSource.supports).flatMap((s) => [...(s.needsRpn || []), ...(s.excludes || []), ...(s.adds || []), ...(s.addsMinion || [])]).filter((t) => !OPS.has(t)));
const EFFECTS = skillTypes(skillSource.skills, spiritSource.skills, used);
const typeNames = [...new Set(Object.values(EFFECTS).flatMap((e) => [...(e.types || []), ...(e.minion || [])]))].sort();
const at = new Map(typeNames.map((t, i) => [t, i]));
const typesOf = (ids) => {
  const lists = [...new Set(ids.map((id) => (EFFECTS[id] || stop('no types: ' + id)).types || []).map((l) => JSON.stringify([...new Set(l)].map((t) => at.get(t)).sort((a, b) => a - b))))].map((t) => JSON.parse(t)).filter((l) => l.length);
  const minion = [...new Set(ids.flatMap((id) => EFFECTS[id].minion || []))].map((t) => at.get(t)).sort((a, b) => a - b);
  return { types: lists, minionTypes: minion };
};
const nowName = (n) => (BOUND[n] ? BOUND[n][0] : n);
const skills = {}, attacks = {};
for (const [n, s] of Object.entries(skillSource.skills)) {
  const name = nowName(n), limit = (EFFECTS[s.effect].weapons || []).map((w) => (w in CLASS ? CLASS[w] : stop('item class ' + w))).filter(Boolean);
  const t = typesOf([s.effect, ...s.parts.map((p) => p.effect)]);
  // A gem with a support part holds other skills: its supports work with them.
  const holds = (s.alsoGrants || []).some((x) => /support part/.test(x)) || t.types.some((l) => l.includes(at.get('Meta')));
  skills[name] = fill({
    kind: s.kind, tags: s.tags, weapons: limit, needs: /Dual|&|Lich/.test(s.needs || '') ? s.needs : undefined,
    attr: s.attr, tier: BOUND[n] ? BOUND[n][1] : s.tier, from: BOUND[n] && BOUND[n][1] ? undefined : s.from === 'gem' ? undefined : s.from, ascendancy: s.ascendancy,
    castTime: same(s.castTime), cooldown: same(s.cooldown), uses: same(s.uses), main: s.main, parts: s.parts.map((p) => partOf(p, s.kind, n)),
    quality: (s.quality || []).filter((q) => q.stat && q.per1).map((q) => [q.stat, q.per1]),
    holds: holds || undefined, binds: BINDS[n], types: t.types, minionTypes: t.minionTypes,
  });
}
for (const [n, [label, list]] of Object.entries(CLOUDS)) {
  const p = skills[n] && skills[n].parts.find((x) => x.label === label), damage = typeof list === 'string' ? (skills[n].parts.find((x) => x.label === list) || {}).damage : list;
  if (!p || !p.noDamage || !damage || damage.length !== 40) stop('part without a hit: ' + n);
  delete p.noDamage; Object.assign(p, { damage, ailmentOnly: true });
}
// Skills that a support triggers. No gem gives them, the notes file of the supports has no values for them.
const GRANTED = path.join(FROM, 'extra', 'added-skills.json');
for (const [n, s] of Object.entries(fs.existsSync(GRANTED) ? JSON.parse(fs.readFileSync(GRANTED, 'utf8')).skills : {})) {
  if (skills[n]) stop('a present skill: ' + n);
  if (!supportSource.supports[s.by] || s.base.length !== 40) stop('skill of a support: ' + n);
  // No cast time: the trigger sets the rate, which is not known. The figure is the damage of one trigger.
  skills[n] = fill({ kind: 'spell', tags: ['Trigger', 'AoE', 'Chaos', 'Spell'], attr: [0, 0, 0], tier: 0, from: 'other', by: s.by, main: 0, parts: [{ label: n, base: { chaos: s.base }, crit: s.crit }], types: [s.types.map((x) => at.get(x)).filter((i) => i !== undefined).sort((a, b) => a - b)] });
}
for (const [n, a] of Object.entries(skillSource.attacks)) attacks[n] = fill({ part: a.part, convert: a.convert && { from: type(a.convert.from), to: type(a.convert.to), share: same(a.convert.share) }, converts: a.converts && a.converts.map((c) => ({ from: type(c.from), to: type(c.to), share: same(c.share) })), attackSpeed: same(a.attackSpeed), attackTime: same(a.attackTime), addedAttackTime: same(a.addedAttackTime), damage: a.damage });
// Persistent skills that are in the Spirit list only.
for (const [n, s] of Object.entries(spiritSource.skills)) {
  if (skills[nowName(n)]) continue;
  const t = typesOf([s.id]);
  skills[n] = fill({ kind: s.kind, tags: [], attr: s.share, tier: (s.from && s.from.gem && s.from.gem.tier) || 0, from: s.from && s.from.gem ? undefined : 'other', main: -1, parts: [{ label: n, noDamage: true }], holds: t.types.some((l) => l.includes(at.get('Meta'))) || undefined, types: t.types, minionTypes: t.minionTypes });
}
const check = (table, has, what) => { for (const [old, now] of Object.entries(table)) { if (!has[now]) stop(what + ': ' + old + ' points to ' + now + ', which is not in the data'); if (has[old]) stop(what + ': ' + old + ' is a present name'); } return table; };
write('skills.json', {
  read: READ, game: skillSource.gameVersion,
  sources: ['Path of Building PoE2 (MIT), commit cce19dd: Data/Skills, Data/Skills/sup_int.lua (Dark Consequences, Doom Blast), CalcActiveSkill.lua, CalcOffence.lua, SkillStatMap.lua', 'RePoE export 1.0.1.2.2, commit cc38b76: types, weapon limits, quality', 'poe2db.tw/us: sample check'],
  form: {
    lists: '40 values, one per gem level. A single value holds for all levels.', damage: 'percent of the weapon damage. Added damage counts with the same percent.', base: 'damage of a spell by type, [low, high]. Added damage counts with 100%.',
    ownWeapon: 'weapon damage of the skill itself. ownOffHand: the same for the off hand', perShieldArmour: 'added damage for each 15 Armour or Evasion on the shield', dot: 'damage per second', attackSpeed: 'percent of the attack speed of the weapon', main: 'index of the part with the main damage, -1: none',
    types: 'indexes of typeNames, one list per effect of the gem. minionTypes: of its minions', from: 'no uncut gem gives it: item, passive tree or other', by: 'the support that triggers it. The damage is the one of one trigger', quality: '[stat, value for 1% quality]', holds: 'other skills are socketed in it', binds: 'the gem it becomes',
  },
  checked: ['Herald of Chayula, Explosion: critical hit chance 14. The export has 7 for the gem and 7 more for the explosion, and Path of Building sets 14 while that part is active. poe2db.tw prints 7.00% for the gem and no value for the explosion.'],
  unknown: ['Damage from enemy Life, corpse Life, Overkill or stored damage (Iron Ward, Herald of Chayula).', 'Damage added per stage, per charge or per Combo.', 'Weapon attack time and critical hit chance of attacks: the weapon sets them. Attacks with a fixed time have attackTime.', 'Command skills of Skeletal Sniper, Reaver, Brute, Frost Mage, Storm Mage, Arsonist and Supporting Fire: no gem data. See minions.json.'],
  levelReq: skillSource.levelReq, typeNames, aliases: Object.assign(check(SKILL_NOW, skills, 'skill'), check(SKILL_ALSO, skills, 'skill'), Object.fromEntries(Object.entries(BOUND).map(([a, b]) => [a, b[0]]))),
}, { attacks: sorted(attacks), skills: sorted(skills) });

// ---- supports.json ----
const supports = {};
for (const [n, s] of Object.entries(supportSource.supports)) {
  supports[n] = fill({
    attr: s.attr, tier: s.tier, family: s.family, source: s.source === 'cut' ? undefined : s.source, needsRpn: s.needsRpn, excludes: s.excludes, adds: s.adds, addsMinion: s.addsMinion,
    gemsOnly: s.gemsOnly || undefined, ignoreMinion: s.ignoreMinion || undefined, ownUse: s.ownUse || undefined, weapon: s.weapon, oneCopy: s.oneCopy || undefined, cost: s.cost === 1 ? undefined : s.cost, spirit: s.spirit, reserve: s.reserve, cooldown: s.cooldown,
    effect: s.effect, cond: s.cond, self: s.self, gain: s.gain && s.gain.map((g) => fill(Object.assign({}, g, { from: g.from === 'all' ? 'all' : g.from && TYPE[g.from] || g.from, to: TYPE[g.to] || g.to }))), convert: s.convert, flags: s.flags, open: s.open && s.open.length,
  });
}
write('supports.json', {
  read: READ, sources: ['RePoE export 1.0.1.2.2, commit cc38b76', 'Path of Building PoE2 (MIT), commit cce19dd: families, reservation factors, rule for skill types (CalcTools.lua)', 'poe2db.tw/us: Support_Gems, Lineage_Supports and 255 gem pages', 'Old names: poe2db.tw/us/Version_1.0.0'],
  form: {
    attr: 'attribute of the support. Each socketed support asks for 5 more of it. No value: the sources name none', tier: 'tier of the uncut gem, 0: none', source: 'no value: uncut support gem. Else lineage, runeshape, old, disabled or none (no source found)', family: 'one support of a family per skill',
    needsRpn: 'skill types it needs, operators after their operands. What is left over counts as OR', excludes: 'skill types it does not work with, same form', adds: 'skill types it gives the skill', ownUse: 'for skills the character uses', cost: 'cost factor, no value: 1', spirit: 'Spirit added to the reservation', reserve: 'factor of the reservation',
    effect: 'numbers that always apply', cond: '[key, value, condition, highest total, [low, high]]', self: 'numbers for the character, same form', gain: 'damage gained as extra, share in percent', flags: '[flag, condition, self]', open: 'count of lines with no key. The app does not count their effect',
  },
  unknown: ['256 of 1134 stat lines have no key. The app does not count their effect. Field open has their count.', 'Weapon classes that count as bladed: the sources give no list.', 'Attribute of 30 Lineage and runic supports: the sources name none.', 'Source of 56 supports: none found.', 'Values of the skills a support adds.'], keys: supportSource.keys, flagNames: supportSource.flags,
  aliases: check(Object.assign({}, SUPPORT_NOW, supportSource.aliases), supports, 'support'),
}, { supports: sorted(supports) });

// ---- spirit.json ----
// Buff texts of the export under the stat keys of the app. Two keys: the text names two stats.
const GIVES = {
  'Armour more': 'arm_more', 'Armour, Evasion and Energy Shield more': 'def_more', 'Armour, Evasion and Energy Shield increased': 'def_pct', 'Armour and Evasion Rating more': ['arm_more', 'eva_more'], 'Evasion Rating more': 'eva_more', 'Critical Hit Chance increased': 'crit_chance', 'Critical Damage Bonus increased': 'crit_dmg_pct',
  'Skill Speed increased': 'skill_speed', 'Attack Speed increased': 'attack_speed', 'Attack damage more': 'atk_more', 'Accuracy Rating increased': 'accuracy_pct', 'damage more': 'dmg_more', 'Elemental Damage more': 'ele_more', 'movement speed increased': 'ms', 'Block chance increased': 'block',
  'Total Maximum Energy Shield flat': 'es_total', 'all Maximum Elemental Resistances flat': 'max_res_ele', 'Elemental Ailment Threshold more': 'ail_thr_more', 'Chaos Resistance flat': 'res_chaos', 'Fire Resistance flat': 'res_fire', 'Cold Resistance flat': 'res_cold', 'Lightning Resistance flat': 'res_lightning',
  'Magnitude of Bleeding you inflict increased': 'bleed_mag', 'Cooldown Recovery Rate increased': 'cooldown', 'Life Regeneration rate increased': 'life_regen_pct', 'Mana Regeneration rate increased': 'mana_regen', 'maximum Life increased': 'life_pct', 'Life Regeneration flat': 'life_regen', 'Rage effect increased': 'rage_effect',
};
// Lines without a use in a figure of the app.
const NO_KEY = /area of effect|Area of Effect|Knockback|Flask charges|Penalty|Recoup|Impale|Minion Movement/;
const spirit = {}, open = [];
for (const [n, s] of Object.entries(spiritSource.skills)) {
  const o = {}, k = s.spirit;
  for (const f of ['per', 'amount', 'byGemLevel', 'percentOfMaximum', 'byMonster', 'freeMinions', 'bothWeaponSets', 'note']) if (k[f] !== undefined) o[f] = k[f];
  const gives = [];
  for (const g of s.gives) {
    const key = GIVES[g.stat + ' ' + g.type]; if (!key) { if (!NO_KEY.test(g.stat)) stop('buff text: ' + n + ', ' + g.stat + ' ' + g.type); open.push(n); continue; }
    let v = same(g.value), when = (g.when || '').replace(/ Lose all stages.*/, '');
    // Two values in the text: the share and the step it counts for.
    if (Array.isArray(v) && Array.isArray(v[0])) { const step = v[0][1]; if (!v.every((x) => x[1] === step)) stop('two lists: ' + n); when = when.replace('#', step); v = v.map((x) => x[0]); }
    if (!when && s.kind === 'banner') when = 'while the banner stands';
    // Wind Dancer and Arctic Tomb: the lines "per stage lost" belong to the explosion.
    if (/stage lost/.test(when)) continue;
    for (const one of [].concat(key)) gives.push([one, v, when]);
  }
  spirit[nowName(n)] = fill({ kind: s.kind, spirit: o, gives });
}
const monsterRows = {}, spiritRows = {};
for (const [n, list] of Object.entries(minionSource.monsters)) {
  const seen = new Map();
  for (const m of list) {
    const now = SPECTRE_NOW[n] && SPECTRE_NOW[n][0] === m.spectreSpirit ? SPECTRE_NOW[n][1] : null;
    const stat = [m.lifePercent, m.hitPercent, m.damageSpread, m.attackTime, m.critChance, m.energyShieldPercentOfLife || 0, m.hitTimesAttackTime ? 1 : 0], cost = now === null ? [m.spectreSpirit, m.companionPercent === undefined ? null : m.companionPercent] : [m.spectreSpirit, m.companionPercent === undefined ? null : m.companionPercent, now];
    const id = JSON.stringify([stat, cost]);
    if (seen.has(id)) { for (const k of m.skills || []) seen.get(id).add(k); continue; }
    seen.set(id, new Set(m.skills || []));
    (monsterRows[n] = monsterRows[n] || []).push(stat); (spiritRows[n] = spiritRows[n] || []).push(cost);
  }
  // Several monsters with one name: their skills tell them apart.
  if (monsterRows[n].length > 1) [...seen.values()].forEach((set, i) => monsterRows[n][i].push([...set].join(', ')));
  if (SPECTRE_NOW[n] && !spiritRows[n].some((r) => r.length === 3)) stop('spectre ' + n);
}
const noTime = Object.values(monsterRows).flat().filter((r) => !r[3]).length;
const reserve = Object.fromEntries(Object.entries(spiritSource.reservationMultipliers).map(([n, r]) => [n, +(1 + r.percent / 100).toFixed(4)]));
write('spirit.json', {
  read: READ, sources: ['RePoE export 1.0.1.2.2, commit cc38b76: Spirit costs, buff texts', 'Path of Building PoE2 (MIT), commit cce19dd: Data/Spectres.lua, reservation factors, formula (CalcDefence.lua, lines 211 to 295)', 'poe2db.tw/us/Version_1.0.0: Bind Spectre'],
  form: {
    spirit: 'per: what the cost counts for. amount, or byGemLevel with 40 values. percentOfMaximum: a percent of the maximum Spirit', gives: '[key, value or 40 values, condition]', supports: 'Spirit a support adds', reserve: 'factor of a support', lifeForSpirit: 'percent of maximum Life reserved for each Spirit',
    monsters: 'one row for each monster of the name: [Spirit as spectre, percent of the maximum Spirit as companion or null, Spirit since 1.0.0 when a source names it]',
  },
  formula: spiritSource.formula, spectreCut: SPECTRE_CUT,
  unknown: ['Spirit of spectres since 1.0.0: known for ' + Object.keys(SPECTRE_NOW).length + ' monsters. The table is older. The present cost of the others is up to 35% lower.', 'Buff lines without a key: ' + [...new Set(open)].join(', ') + '.'],
  reserve, lifeForSpirit: Object.fromEntries(Object.entries(spiritSource.lifeInsteadOfSpirit).map(([n, r]) => [n, r.lifePercentPerSpirit])),
  supports: Object.fromEntries(Object.entries(spiritSource.supports).map(([n, s]) => [n, s.spirit])),
}, { skills: sorted(spirit), monsters: sorted(spiritRows) });

// ---- minions.json ----
// Groups of the scaling lines that count for a minion.
const GROUP = { Minions: 'all minions', Companions: 'companions', 'Command Skills': 'command skills', 'Temporary Minion Skills': 'temporary minions', 'Persistent Minions': 'persistent minions', Undead: 'undead minions', 'Allies in your Presence': 'allies in your Presence' };
const minions = {};
for (const [n, m] of Object.entries(minionSource.minions)) {
  const parts = [];
  for (const s of m.skills) {
    const list = s.parts.map((p) => {
      const o = { part: p.part === 'Hidden' ? undefined : p.part, hit: same(p.hitPercent), crit: p.critChance, damage: p.damage && Object.fromEntries(Object.entries(p.damage).map(([t, v]) => [type(t), v.min.map((x, i) => [x, v.max[i]])])), dot: byType(p.perSecond) };
      return fill(o);
    }).filter((o) => Object.keys(o).length);
    const damage = list.some((p) => p.hit !== undefined || p.damage || p.dot);
    if (!s.name && !damage) continue;
    parts.push(fill({ name: s.name || undefined, kind: s.kind, cooldown: s.cooldown, castTime: s.castTime, speedMore: s.attackSpeedMore, command: s.command, open: damage || (s.kind === 'other' && !s.damageAtMinionLevel1) || /^Heal|^Revive/.test(s.name || '') ? undefined : true, parts: list }));
  }
  minions[n] = fill({
    by: [...new Set(m.summonedBy.map((b) => b.name).concat(Object.keys(skillSource.skills).filter((k) => (skillSource.skills[k].minions || []).includes(m.id)).map(nowName)))], kind: m.kind, groups: m.scaledBy.map((g) => GROUP[g]).filter(Boolean), attackTime: m.attackTime, critChance: m.critChance, energyShield: m.energyShieldPercentOfLife, safe: m.cannotBeDamaged,
    life: m.life, hitMin: m.hitMin, hitMax: m.hitMax, parts,
  });
}
const scaling = {};
for (const k of ['items', 'tree', 'runes']) for (const s of minionSource.scaling[k]) {
  // Lines on Undead enemies are in the research list too. They do not concern minions.
  if (!s.who || !s.who.length) { if (s.effectOn !== 'you') continue; }
  const line = s.line.replace(/ \/ /g, ' '), o = scaling[line] = scaling[line] || { who: [] };
  for (const w of s.who || []) if (!o.who.includes(w)) o.who.push(w);
  if (s.effectOn === 'you') o.you = true;
}
const T = minionSource.levelTables;
write('minions.json', {
  read: READ, sources: ['Path of Building PoE2 (MIT), commit cce19dd: Minions.lua, Spectres.lua, Misc.lua, minion skills', 'RePoE export 1.0.1.2.2, commit cc38b76', 'poe2db.tw/us: 53 figures compared, all equal'],
  form: {
    minions: 'life, hitMin and hitMax: 40 values, one per gem level. hit of a part: percent of that hit. damage and dot: own values by type. safe: takes no damage. open: the damage of the skill is not known. energyShield: percent of the life that becomes Energy Shield. critChance and crit in percent',
    monsters: 'one row for each monster of the name, in the order of spirit.json: [life percent, hit percent, damage spread, attack time, critical hit chance, Energy Shield percent, 1: the hit counts x attack time, skills when several monsters have the name]',
    levels: 'minion: level of the minion by gem level. life and hit: by minion level', scaling: 'who: groups of minions the line counts for. you: the effect is on the character',
  },
  formula: { life: 'floor(life[minion level] x life percent / 100)', hit: 'floor(hit[minion level]) x hit percent / 100, low end x (1 - spread / 100), high end x (1 + spread / 100), rounded down', bound: 'spectres and companions: hit x 1.25', crit: 'Critical Damage Bonus of minions: 100%', accuracy: 'Attacks of minions always hit' },
  boundHit: 1.25, critBonus: 100, reviveSeconds: 8,
  levels: { minion: T.minionLevel, life: T.life, hit: T.damage }, companionMore: minionSource.companionGemMoreDamage,
  unknown: ['Minions with no life and damage in the sources: see noStats.', "Kelari's Deception: the damage of the clone explosion differs between the sources.", 'Living Lightning: the table is read at the minion level. Not confirmed.', 'Minion skills with open: no damage figure.', 'Attack time: none for ' + noTime + ' monsters. Minions without attackTime use command skills only.'],
  noStats: Object.keys(minionSource.noStatBlock).sort(),
}, { minions: sorted(minions), monsters: sorted(monsterRows), scaling: sorted(scaling) });
