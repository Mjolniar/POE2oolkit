'use strict';
// The facts of the build data for a loaded guide, with what the player typed for it. Used by main.js.
//   use(build, character)          sets build.settings, build.profile, build.match, build.sure and build.note. It runs before engine.enrichBuild
//   inStage(build, phase)          the build for the figures of one stage. A stage that plays another skill than the last one gets the profile of its own skill
//   viewOf(build, phase)           S.gear.profile of the Gear page, null without a guide
//   set(character, build, phase, key, value)   the character with the changed setting, or null when the value is not in the choices of the page
//   defenceOf(build)               'armour' | 'evasion' | 'es' of a build whose guide names none: its profile, its attributes, its class
//   weaponsOf, defencesOf          item classes and defence types for the page
//   warm()                         loads the data files of the figures
// The typed values are in character.settings { mainSkill, minion, counts: { gem: number } } (src/character.js). They are saved and brought back with the
// progress of the guide. A value the guide does not have any more is not used and stays saved.
const buildProfile = require('../buildProfile');
const character = require('../character');
const damageModel = require('../damageModel');
const engine = require('../engine');
const gemData = require('../gemData');

const COUNTED = /^(?:minion|totem)$/;  // kinds of damage with a number in use
const KEYS = ['str', 'dex', 'int'], TYPE_OF = { str: 'armour', dex: 'evasion', int: 'es' }, TYPES = Object.values(TYPE_OF);
const LACKS = { minion: /^Damage: it depends on the (?:bound monster|tamed beast)/, count: /^Number of (?:minions|totems)/ };

// ---------- names ----------
const skillName = (n) => gemData.nameOf(n, 'skill');
const sameSkill = (a, b) => !!a && !!b && (a === b || gemData.fold(a) === gemData.fold(b) || (!!skillName(a) && skillName(a) === skillName(b)));
// The skills of a stage, the ones in another gem too: { skill, sups, host, held } of gemData.rowsOf().
const rowsOf = (phase) => gemData.rowsOf(phase), namesOf = (phase) => rowsOf(phase).map((r) => r.skill);
const stagesOf = (build) => (build && build.phases) || [];
const lastOf = (build) => stagesOf(build)[stagesOf(build).length - 1] || null;
// A gem bound to a monster: Bind Spectre, Tame Beast. The guide writes "Spectre: Name" or the gem alone.
const boundName = (gem) => { const n = skillName(gem), k = n && gemData.skillOf(n); return n && (k.binds || (gemData.boundOf(n + ': {0}') ? n : null)); };
const PICKS = new Map(); // bound gem -> the monsters it can hold
function monstersFor(gem) {
  const n = boundName(gem);
  if (!n) return [];
  if (!PICKS.has(n)) PICKS.set(n, Object.keys(require('../../data/minions.json').monsters).filter((m) => { const c = gemData.spiritOf(n, { level: 20, monster: m, maximum: 100 }); return c.amount != null || c.low != null; }).sort((a, b) => a.localeCompare(b)));
  return PICKS.get(n);
}

// ---------- the typed values ----------
// The ones that fit the guide, with the names as the guide writes them: { mainSkill, minion, counts }.
function fitting(typed, build) {
  const gems = stagesOf(build).flatMap(namesOf), out = { mainSkill: null, minion: null, counts: {} };
  if (typed.mainSkill) out.mainSkill = gems.find((g) => g === typed.mainSkill) || gems.find((g) => sameSkill(g, typed.mainSkill)) || null;
  if (typed.minion) out.minion = gemData.nameOf(typed.minion, 'monster');
  for (const [gem, n] of Object.entries(typed.counts || {})) for (const g of new Set(gems)) if (sameSkill(g, gem)) out.counts[g] = n;
  return out;
}

// ---------- the profile ----------
const FACTS = new WeakMap(); // build -> { typed, weaponApsMin, skill, from, base }
// The gem of the stage that is the main skill.
const gemOf = (names, skill) => names.find((n) => n === skill) || names.find((n) => sameSkill(n, skill)) || null;
function factsFor(build, phase, typed, weaponApsMin) {
  const r = buildProfile.profileOf(build, phase, { mainSkill: typed.mainSkill, weaponApsMin }), P = r.profile, gems = namesOf(phase || lastOf(build)), lack = (re) => { P.missing = P.missing.filter((m) => !re.test(m)); };
  // A number of minions or totems of the build data belongs to the finished build.
  if (P.count != null && phase && phase !== lastOf(build)) P.count = null;
  const host = gemOf(gems.length ? gems : (P.gems || []).map((g) => g[0]), r.skill || P.skill), assumed = COUNTED.test(P.kind || '') ? P.count || null : null;
  if (typed.minion && P.kind === 'minion' && boundName(host || P.skill)) { P.minion = typed.minion; lack(LACKS.minion); }
  if (host && typed.counts[host] && COUNTED.test(P.kind || '')) { P.count = typed.counts[host]; P.countTyped = true; lack(LACKS.count); }
  return { profile: P, match: r.match, sure: r.sure, note: r.note, skill: r.skill || P.skill || null, guess: r.guess, from: r.from.skill || null, base: r.base, host, assumed, typed, weaponApsMin };
}
function put(build, f) {
  FACTS.set(build, f);
  return Object.assign(build, { profile: f.profile, match: f.match, sure: f.sure, note: f.note });
}
function use(build, char) {
  const t = fitting(character.typedOf(char), build), own = Object.assign({}, build.settings);
  for (const k of ['mainSkill', 'minion']) if (t[k]) own[k] = t[k];
  if (Object.keys(t.counts).length) own.counts = t.counts;
  if (Object.keys(own).length) build.settings = own;
  return put(build, factsFor(build, null, t, ((char && char.settings) || {}).weaponApsMin));
}
// Weights, defence and goals stay the ones of the build. The profile has the skill, the gems and the numbers of the stage.
const STAGES = new WeakMap(); // build -> stage -> the build with its profile
// The gem that holds a skill in a stage. null: the skill has sockets of its own.
const holderIn = (phase, skill) => { const l = rowsOf(phase).filter((r) => sameSkill(r.skill, skill)); return (l.find((r) => !r.host) || l[0] || {}).host || null; };
function inStage(build, phase) {
  const f = FACTS.get(build);
  if (!f || !phase || phase === lastOf(build) || f.typed.mainSkill || !rowsOf(phase).length) return build;
  if (!STAGES.has(build)) STAGES.set(build, new WeakMap());
  const of = STAGES.get(build);
  if (!of.has(phase)) {
    const now = buildProfile.stageSkill(build, phase, f.skill), other = now ? !sameSkill(now, f.skill) || holderIn(phase, f.skill) !== holderIn(lastOf(build), f.skill) : !gemOf(namesOf(phase), f.skill), g = other ? factsFor(build, phase, f.typed, f.weaponApsMin) : null;
    of.set(phase, g && g.skill && g.profile.kind ? put(Object.assign({}, build), g) : build);
  }
  return of.get(phase);
}

// ---------- the view ----------
// Skills of the guide with a damage figure or a reason for none: every one that can deal damage (buildProfile.plays), the ones in another gem too, and a totem.
const deals = (row) => buildProfile.plays(row) || (!!gemData.skillOf(row.skill) && gemData.skillOf(row.skill).kind === 'totem');
const uniqueSkills = (list) => list.filter((n, i) => list.findIndex((x) => sameSkill(x, n)) === i);
function countsOf(f, phase) {
  const main = COUNTED.test(f.profile.kind || '') ? f.host : null, out = [];
  for (const gem of new Set((main ? [main] : []).concat(namesOf(phase)))) {
    const name = skillName(gem), typed = f.typed.counts[gem] || null, bound = boundName(gem);
    // A companion is there once. Skeletons and Spectres reserve Spirit for each one.
    if (gem !== main && !(name && (gemData.GEMS.spiritByLevel[name] || (bound && !(gemData.skillOf(name).tags || []).includes('Companion'))))) continue;
    const data = !typed && gem === main && f.assumed; // buildData: the number is of the build data
    out.push(Object.assign({ gem, count: typed || data || 1, guess: !typed }, data ? { buildData: true } : null));
  }
  return out;
}
function minionOf(f, build) {
  const gem = f.host || f.profile.skill;
  if (f.profile.kind !== 'minion' || !gem || !boundName(gem)) return null;
  const said = gemData.boundOf(gem);
  return { gem, monster: f.profile.minion || (said && said.monster) || null, options: monstersFor(gem) };
}
// The weapons of the main skill. Both hands of the profile, with the classes of the guide in it.
function weaponsOf(build) {
  const H = engine.handsOf(build);
  return { main: H.main.slice(), off: H.off.slice() };
}
const defencesOf = (build) => (build.defenceGuess ? ((build.profile || {}).defence || []).slice() : engine.defenceListOf(build));
function viewOf(build, phase) {
  const f = build && !build.missing ? FACTS.get(inStage(build, phase)) : null;
  if (!f) return null;
  const all = rowsOf(phase).concat(rowsOf(lastOf(build))).filter(deals).map((r) => r.skill), now = f.skill && (gemOf(stagesOf(build).flatMap(namesOf), f.skill) || f.skill);
  return {
    match: f.match, sure: f.sure, note: f.note, missing: f.profile.missing.slice(), skill: now || null, skillFrom: now ? f.from : null, skillIn: f.profile.host || null, skillGuess: !!now && f.guess, skills: uniqueSkills((now ? [now] : []).concat(all)), name: f.base ? [f.base.ascendancy, f.base.name].filter(Boolean).join(', ') : null,
    minion: minionOf(f, build), counts: countsOf(f, phase), weapons: weaponsOf(build), defences: defencesOf(build)
  };
}

// ---------- a changed setting ----------
// A main skill or a monster has to be one of the choices of the page, a number has to be 1 or more. A blank value takes the setting off.
function set(char, build, phase, key, value) {
  const text = String(value == null ? '' : value).trim(), V = text && /^(?:mainSkill|minion|count:)/.test(key) ? viewOf(build, phase) : null;
  if (text && !V && key !== 'weaponApsMin') return null;
  if (!text || key === 'weaponApsMin') return character.setSetting(char, key, value);
  if (key === 'mainSkill') { const n = V.skills.find((s) => s === text) || V.skills.find((s) => sameSkill(s, text)); return n ? character.setSetting(char, key, n) : null; }
  if (key === 'minion') { const n = gemData.nameOf(text, 'monster'); return n && V.minion && V.minion.options.includes(n) ? character.setSetting(char, key, n) : null; }
  const row = V.counts.find((c) => c.gem === key.slice(6));
  return row && +text >= 1 ? character.setSetting(char, key, value) : null;
}

// ---------- defence ----------
// The type of the highest attribute. A tie goes to the first of Strength, Dexterity, Intelligence.
const typeOf = (a) => { const top = a && KEYS.slice().sort((x, y) => (a[y] || 0) - (a[x] || 0))[0]; return top && a[top] > 0 ? TYPE_OF[top] : ''; };
function defenceOf(build) {
  const cls = buildProfile.roster().classes.find((c) => c.name === build.className) || {};
  return engine.defencesOf(build)[0] || ((build.profile || {}).defence || []).find((t) => TYPES.includes(t)) || typeOf((lastOf(build) || {}).attrs) || typeOf(cls.attributes || cls.attrs) || 'armour';
}

function warm() { gemData.skillOf(''); gemData.supportOf(''); damageModel.rules(); return !!gemData.GEMS.spirit; }

module.exports = { use, inStage, viewOf, set, defenceOf, weaponsOf, defencesOf, warm };
