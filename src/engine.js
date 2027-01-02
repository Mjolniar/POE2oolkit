'use strict';
// The build side of an item: which place it goes to, what its lines give, the stages and gems of a guide.
//   parseItem, statsFromLine, lineStats, labelOfId     reading a copied text (the parser is src/itemText.js)
//   slotFor, handsOf, rolesOf, placeLabel              places
//   phaseFor, stageKey, ownStageOf, stageBeside        stages of a guide
//   weaponDps                                          the damage of a weapon
//   evaluate                                           the answer for one copied item
//   gemUnlock, newlyUnlocked                           gem levels
//   enrichBuild, withProfile, inferDefence, styleFrom  facts added to a guide after it is loaded
// Pure functions. The item text is the one the game puts on the clipboard with Ctrl+C.
const itemText = require('./itemText');
const gemData = require('./gemData');
const gemSource = require('./gemSource');
const { stripRanges, headerInfo, WEAPON_CLASS } = itemText;

// ---------- places ----------
// place -> name. The order is the order of the lists that go over this table.
const SLOT_LABEL = {
  amulet: 'Amulet', ring: 'Ring', belt: 'Belt', gloves: 'Gloves', boots: 'Boots', body: 'Body', helmet: 'Helmet', jewel: 'Jewel', quiver: 'Quiver',
  weapon: 'Weapon', weapon2: 'Second weapon', weapon3: 'Weapon of the other set', offhand: 'Off-hand',
  weapon4: 'Second weapon of the other set', offhand3: 'Off-hand of the other set', weaponExtra: 'Weapon of the Squire', offhandExtra: 'Off-hand of the Squire',
  weapon3b: 'Weapon of the third set', weapon4b: 'Second weapon of the third set', offhand3b: 'Off-hand of the third set'
};
// The place of a class that every build uses in the same way. Weapons, shields and foci depend on the build (rolesOf).
const FIXED_PLACE = new Map([
  ['Amulets', 'amulet'], ['Rings', 'ring'], ['Belts', 'belt'], ['Jewels', 'jewel'],
  ['Helmets', 'helmet'], ['Body Armours', 'body'], ['Gloves', 'gloves'], ['Boots', 'boots']
]);
// The name of a place. set: the number of its weapon set, for a stage with two sets: "Weapon of set 2". Without it the short name.
const FIRST_SET = { weapon3: 'weapon', weapon4: 'weapon2', offhand3: 'offhand', weapon3b: 'weapon', weapon4b: 'weapon2', offhand3b: 'offhand' };
const placeLabel = (place, set) => (set && /^(?:weapon|offhand|quiver)\d?b?$/.test(place) ? SLOT_LABEL[FIRST_SET[place] || place] + ' of set ' + set : SLOT_LABEL[place] || place);
// The item classes of each hand:
//   main, off, second                   the set of the main skill. second: the classes held in both hands
//   otherMain, otherOff, otherSecond    the other weapon sets together
// The guide comes first (weaponClasses, and hands from src/importer.js). The build profile (build.profile.weapons) fills the hands the guide does not name.
// A class of the first set is not repeated for the other sets: a copied text does not say which set it is for.
const SHIELDS = ['Tower Shields', 'Crest Shields', 'Targes'];
const OFF_ONLY = /Shields$|^(?:Targes|Bucklers|Foci|Quivers)$/;
const sameHand = (a, b) => a === b || (a === 'Shields' && SHIELDS.includes(b)) || (b === 'Shields' && SHIELDS.includes(a));
const inHand = (list, c) => list.some((x) => sameHand(x, c));
function handsOf(build) {
  const guide = (build && build.weaponClasses) || {}, by = (r) => Object.keys(guide).filter((c) => guide[c] === r), G = (build && build.hands) || {}, W = (build && build.profile && build.profile.weapons) || null, more = by('weapon3');
  const o = { main: by('weapon'), off: by('offhand').concat(by('quiver')), second: (G.second || []).slice(), otherMain: [], otherOff: more.filter((c) => OFF_ONLY.test(c) || (G.otherOff || []).includes(c)), otherSecond: (G.otherSecond || []).slice() };
  o.otherMain = more.filter((c) => !o.otherOff.includes(c));
  if (!W) return o;
  const sets = ['set1', 'set2', 'set3'].filter((k) => W[k]), use = sets.includes(W.use) ? W.use : sets[0], A = W[use] || {}, put = (list, c) => { if (!inHand(list, c)) list.push(c); };
  const named = o.main.length > 0;
  if (!named) (A.main || []).forEach((c) => put(o.main, c));
  if (!named || (!o.off.length && !o.second.length && (A.main || []).some((c) => inHand(o.main, c)))) (A.off || []).forEach((c, i) => {
    const at = o.main.indexOf(c);
    if (at < 0) put(o.off, c); else if (!at && !i) put(o.second, c); else if (!named && i < at) { o.main.splice(at, 1); put(o.off, c); } // a class of both hands belongs to the one that names it first
  });
  // The other sets. The guide names their main weapon: the profile adds the other hand of a set with that weapon.
  const first = [o.main, o.off, o.second].flat(), told = o.otherMain.length > 0;
  for (const set of sets.filter((k) => k !== use).map((k) => W[k]).concat(W.extra || [])) {
    const main = set.main || [];
    if (told && !main.some((c) => inHand(o.otherMain, c))) continue;
    if (!told) main.filter((c) => !inHand(first, c)).forEach((c) => put(o.otherMain, c));
    for (const c of set.off || []) if (!inHand(first, c)) put(inHand(main, c) ? o.otherSecond : o.otherOff, c);
  }
  return o;
}
// { item class: 'weapon' | 'offhand' | 'quiver' | 'weapon3' } of the guide, with the classes the profile adds.
function rolesOf(build) {
  const guide = (build && build.weaponClasses) || {};
  if (!build || !build.profile) return guide;
  const H = handsOf(build), out = {}, put = (list, role) => list.forEach((c) => { out[c] = role; });
  put(H.otherOff, 'weapon3'); put(H.otherMain, 'weapon3');
  H.off.forEach((c) => { out[c] = c === 'Quivers' ? 'quiver' : 'offhand'; });
  put(H.main, 'weapon');
  return Object.assign(out, guide);
}
// The place of an item for a build: a key of SLOT_LABEL, or null when the build has no use for the class. A quiver has a place only where the build names quivers.
function slotFor(item, build) {
  const roles = rolesOf(build), c = item.itemClass;
  if (roles[c]) return roles[c];
  // Copied shields can say "Shields" while the build names the base type (Tower Shields, Crest Shields, Targes).
  // A build that names "Shields" takes each shield type.
  const kind = c === 'Shields' ? SHIELDS.find((x) => roles[x]) : null;
  if (kind) return roles[kind];
  if (SHIELDS.includes(c) && roles.Shields) return roles.Shields;
  // The profile does not know the weapon of the build: every weapon fits.
  if (build && build.profile && WEAPON_CLASS.test(c || '') && !Object.values(roles).includes('weapon')) return 'weapon';
  return FIXED_PLACE.get(c) || null;
}

// The places with a defence type, and the weight of each type in a guide: [type, weight].
const ARMOUR_PLACES = new Set(['helmet', 'body', 'gloves', 'boots', 'offhand']);
const BASE_WEIGHTS = [['armour', 'base_armour'], ['evasion', 'base_evasion'], ['es', 'base_es']];

// ---------- reading ----------
// The guide's page puts a note in brackets after some names: "The Vertex (equipment)", "Darkness Enthroned (helmet)". No item and no gem has brackets in its name.
function uniqueName(s) { return String(s || '').replace(/(?:\s*\([^()]*\))+\s*$/, '').trim(); }

// The item of a copied text, or null. It is itemText.readItem with one difference: quality is the number and
// qualityType the modifier type a catalyst raised ('life', 'attack'), or null.
// mods[].text holds the value after quality. mods[].shownText is the line as the game prints it.
function parseItem(text) {
  const item = itemText.readItem(text);
  if (!item) return null;
  item.qualityType = item.quality.type;
  item.quality = item.quality.value;
  return item;
}

// The stat keys gearPlan.js has a label and a weight for. itemText.readStats reads more keys (itemText.LABEL).
const SCORED = new Set(['life', 'mana', 'arm_flat', 'arm_pct', 'eva_flat', 'eva_pct', 'es_flat', 'es_pct', 'res_fire', 'res_cold', 'res_lightning', 'res_chaos',
  'str', 'dex', 'int', 'ms', 'attack_speed', 'flat_phys', 'flat_fire', 'flat_cold', 'flat_lightning', 'flat_chaos', 'lvl_melee', 'lvl_projectile', 'lvl_attack', 'lvl_bow', 'lvl_spell',
  'lvl_minion', 'lvl_all', 'spell_dmg', 'cast_speed', 'minion_dmg', 'minion_life', 'minion_res', 'minion_speed', 'fire_pct', 'cold_pct', 'lightning_pct', 'chaos_pct', 'spirit',
  'crit_chance', 'crit_dmg', 'rarity', 'leech', 'mana_kill', 'proj_speed', 'bow_dmg', 'ele_atk_pct', 'phys_pct', 'deflect', 'arm_ele', 'life_regen', 'life_kill', 'life_pct', 'stun',
  'flask_life', 'flask_charges', 'charm_charges', 'charm_duration', 'charm_slots', 'mana_regen', 'mana_eff', 'skill_speed', 'attr_req', 'block', 'max_res', 'dmg_pct', 'ele_pct',
  'extra_dmg', 'aoe', 'splash', 'deflect_flat', 'accuracy', 'spell_more', 'spell_more_fire', 'spell_more_cold', 'spell_more_lightning', 'spell_more_chaos', 'spell_more_phys', 'crit_spell', 'crit_spell_dmg',
  'lvl_spell_fire', 'lvl_spell_cold', 'lvl_spell_lightning', 'lvl_spell_chaos', 'lvl_spell_phys', 'proj_dmg', 'arrows', 'arrow_chance']);

// The stats of one modifier line that count: [{ key, value, local }]. A line with a condition gives none. Two kinds of lines have a key of their own:
// "+2 to Level of all Fire Skills" gives lvl_named:Fire, "Allies in your Presence deal 40% increased Damage" gives ally_dmg.
const ownKey = (s) => (s.key === 'lvl_named' && !s.cond ? 'lvl_named:' + s.name : s.key === 'dmg_pct' && s.cond === 'for Allies in your Presence' ? 'ally_dmg' : '');
const counted = (list) => list.map((s) => (ownKey(s) ? { key: ownKey(s), value: s.value, local: false } : s)).filter((s) => !s.cond && !s.name && (SCORED.has(s.key) || /^(lvl_named:|ally_dmg$)/.test(s.key)));
// Every stat of a line with id, the name a weight has: the key, key|condition ("dmg_pct|with Maces") or key:name ("grants_skill:Purity of Ice").
// A text with several lines in one ("20% increased Fire Damage, +10% to Cold Resistance") gives the stats of each part when every part is known.
const idOf = (s) => ownKey(s) || s.key + (s.name ? ':' + s.name : '') + (s.cond ? '|' + s.cond : '');
function readAll(text) {
  const whole = itemText.readStats(text), bits = whole.length ? [] : String(text || '').split(/, (?=[+#\dA-Z-])/);
  if (bits.length < 2) return whole;
  const each = bits.map(itemText.readStats);
  return each.every((l) => l.length) ? each.flat() : whole;
}
const lineStats = (text) => readAll(text).map((s) => Object.assign({}, s, { id: idOf(s) }));
// The label of an id: { label, unit }. labels: { key: [label, unit] }, the names of the keys itemText.LABEL does not have.
function labelOfId(id, labels) {
  const [head, cond] = String(id).split('|'), i = head.indexOf(':'), key = i < 0 ? head : head.slice(0, i), name = i < 0 ? '' : head.slice(i + 1), L = (labels || {})[key] || itemText.LABEL[key] || [key, ''];
  return { label: (Array.isArray(L) ? L[0] : L) + (name ? ' ' + name : '') + (cond ? ' ' + cond : ''), unit: (Array.isArray(L) && L[1]) || '' };
}
// Finer keys of a line that count for attacks only: a build that deals no attack damage gets nothing from them.
const ATTACK_PART = /^(?:dmg_(?:weapon|attack|melee)|crit_attack|crit_dmg_attack|aoe_attack)$/;
const attackOnly = (s) => !!s.parts && Object.keys(s.parts).some((k) => ATTACK_PART.test(k));
// build: with one, the keys its profile has a weight for count too (build.ownKeys, set by enrichBuild), and a build with noAttack gets no attack damage.
function statsFromLine(text, build) {
  const own = build && build.ownKeys, plain = counted(itemText.readStats(text));
  const list = build && build.noAttack ? plain.filter((s) => !attackOnly(s)) : plain;
  if (!own || !own.length) return list;
  return list.concat(lineStats(text).filter((s) => own.includes(s.id) && !plain.some((x) => x.key === s.id)).map((s) => ({ key: s.id, value: s.value, local: false })));
}
// ---------- numbers ----------
// Damage per second of a weapon from its properties. weights: { phys, fire, cold, lightning, chaos, ele }, the share of a damage type that counts for the
// build. A type without one counts with DPS_SHARE. { total, weighted, parts, aps }. parts: the average hit of each type.
const DPS_SHARE = 0.7;
const DAMAGE_PROPS = [['phys', 'Physical Damage'], ['fire', 'Fire Damage'], ['cold', 'Cold Damage'], ['lightning', 'Lightning Damage'], ['chaos', 'Chaos Damage'], ['ele', 'Elemental Damage']];
// "12-30, 4-9" -> 27.5. A text without a range gives 0.
const averageHit = (text) => [...String(text || '').replace(/(\d),(?=\d{3})/g, '$1').matchAll(/(\d+)-(\d+)/g)].reduce((sum, [, low, high]) => sum + (Number(low) + Number(high)) / 2, 0);
function weaponDps(item, weights) {
  const props = item.props || {}, aps = parseFloat(props['Attacks per Second']), share = weights || {};
  if (!aps) return { total: 0, weighted: 0, parts: {} };
  const parts = {};
  let hit = 0, weighted = 0;
  for (const [type, prop] of DAMAGE_PROPS) {
    const mean = averageHit(props[prop]);
    parts[type] = mean;
    hit += mean;
    weighted += mean * aps * (share[type] == null ? DPS_SHARE : share[type]);
  }
  return { total: Math.round(hit * aps), weighted, parts, aps };
}

// ---------- stages ----------
// The place in build.phases of the stage for a level. An older version of a stage is none. A level between two stages takes the first stage, one above all of them the last.
// ownStage: { key, level }, the stage the player chose at a level (main.js). It counts from that level on, until the level reaches a later stage of the guide.
function phaseFor(build, level) {
  const all = build.phases, lv = level || 1, own = ownStageOf(build), first = Math.max(0, all.findIndex((p) => !p.older));
  let idx = all.findIndex((p) => !p.older && p.min <= lv && lv <= p.max);
  if (idx < 0) idx = lv > all[all.length - 1].max ? all.length - 1 : first;
  return own >= 0 && lv >= build.ownStage.level && !(idx > own && all[idx].min > build.ownStage.level) ? own : idx;
}
const stageKey = (phase) => phase.key || phase.name;
// The place of the chosen stage in the list, -1 without one.
const ownStageOf = (build) => (build.ownStage ? build.phases.findIndex((p) => stageKey(p) === build.ownStage.key) : -1);
// The stage after another one, or before it (step -1), without the older versions. null: there is none.
function stageBeside(build, idx, step = 1) {
  for (let i = idx + step; i >= 0 && i < build.phases.length; i += step) if (!build.phases[i].older) return build.phases[i];
  return null;
}

// ---------- answers for one copied item ----------
// Where a gem of the guide is used: { now, later, skill, stage, support }, or null. The stage of the player comes first, then the later stages, then the earlier ones.
function gemUse(build, name, at) {
  const want = String(name || '').toLowerCase(), stages = build.phases, order = [at];
  for (let i = at + 1; i < stages.length; i++) order.push(i);
  for (let i = 0; i < at; i++) order.push(i);
  for (const i of order) for (const [skill, supports] of stages[i].gems) {
    const main = skill.toLowerCase() === want;
    if (main || (supports || []).some((s) => s.toLowerCase() === want)) return { now: i === at, later: i > at, skill, stage: stages[i], support: !main };
  }
  return null;
}
function gemAnswer(item, build, at) {
  const use = gemUse(build, item.name, at), g = item.gem, lines = [];
  if (!use) lines.push('Not in this build');
  else lines.push((use.support ? 'Support for ' + use.skill : 'Main skill') + ', ' + (use.now ? 'used now' : use.later ? 'used later (' + use.stage.name + ')' : 'used earlier phase'));
  if (g && g.level) lines.push('Level ' + g.level + (g.quality ? ', quality ' + g.quality + '%' : ''));
  return { kind: 'gem', verdict: !use ? 'na' : use.now || use.later ? 'good' : 'side', title: item.name, lines };
}
// True when the gear list of a stage names the Unique item: "U:The Vertex (equipment)".
const stageNames = (stage, name) => Object.values((stage && stage.gear) || {}).some((lines) => lines.some((l) => l.startsWith('U:') && uniqueName(l.slice(2)).toLowerCase() === name));

// One copied item for one player. player: { level, equipped: { slot: item | [ring, ring] }, needs }.
// Gems and the build's uniques are answered here. Gear is rated in gearPlan.js: against the worn item of the slot
// when one is saved, against the guide's item when none is.
function evaluate(item, build, player) {
  const at = phaseFor(build, player.level);
  if (item.rarity === 'Gem' || /gem/i.test(item.itemClass || '')) return gemAnswer(item, build, at);
  const name = item.rarity === 'Unique' ? uniqueName(item.name).toLowerCase() : '';
  if (!name || !(build.uniques || []).some((u) => uniqueName(u).toLowerCase() === name)) return require('./gearPlan').judge(item, build, player);
  const slot = slotFor(item, build);
  const out = { kind: 'unique', verdict: 'unique', title: item.name, lines: [stageNames(build.phases[at], name) ? 'Guide item for this phase' : 'Build unique'], slot, slotLabel: SLOT_LABEL[slot] || slot || '' };
  return out;
}

// ---------- gem levels ----------
// The character level at which a player can have a gem. gem: a row of data/build-data.json, { level, tier, support, tags }.
// A support gem has no level of its own. The tier of the uncut gem decides, and SUPPORT_LEVEL has the area level from which each tier is found (approx: true above tier 1).
// spirit: a persistent skill that is no companion. special: no uncut gem gives it.
const SUPPORT_LEVEL = { 1: 1, 2: 16, 3: 33, 4: 45, 5: 55 };
function gemUnlock(gem) {
  if (!gem) return null;
  const { tier } = gem, special = tier === 0, tags = gem.tags || [];
  if (gem.support) return { level: SUPPORT_LEVEL[tier] || 1, approx: tier > 1, tier, support: true, special };
  return { level: gem.level || 1, approx: false, tier, support: false, spirit: tags.includes('persistent') && !tags.includes('companion'), special };
}
// The unlock facts of a gem by its name in the guide. gems: the rows of data/build-data.json. A name without a row there is looked up in data/skills.json and
// data/supports.json, which know other writings of a name ("Bind Spectre", "I" behind the first support of a family). A skill that an item or a passive grants, and a lineage support, is special: no
// uncut gem gives it. The gem level comes from the other gems of the tier. null: no file knows the name, or no rows are given.
const tierLevels = new WeakMap(); // rows -> { tier: gem level }
function levelOfTier(gems, tier) {
  if (!tierLevels.has(gems)) tierLevels.set(gems, Object.values(gems).reduce((o, g) => { if (!g.support && g.tier && g.level && !(g.tier in o)) o[g.tier] = g.level; return o; }, {}));
  return tierLevels.get(gems)[tier] || 1;
}
// A skill gem comes from an Uncut Spirit Gem when the list of them has it (gemData.SPIRIT_GEMS). The skill alone does not tell: a skeleton reserves Spirit and comes from an Uncut Skill Gem.
function gemFacts(gems, name) {
  const u = factsOf(gems, name), skill = u && !u.support && (gemData.nameOf(uniqueName(name), 'skill') || uniqueName(name)), cut = skill && !u.special ? gemData.cutName(skill) : '';
  if (u && u.support && u.special) u.level = gemSource.levelOf(uniqueName(name)); // a Lineage support needs a character level
  return !skill ? u : Object.assign(u, { spirit: gemData.SPIRIT_GEMS.has(skill) }, cut ? { cutAs: cut } : null);
}
function factsOf(gems, name) {
  if (!Object.keys(gems).length) return null;
  const plain = uniqueName(name), own = gems[name] || gems[plain], skill = own && own.support ? null : gemData.nameOf(plain, 'skill'), s = skill && gemData.skillOf(skill);
  // A row with tier 0 for a skill that no item and no passive grants: the tier of data/skills.json counts.
  if (own && !(own.tier === 0 && s && !s.from && s.tier)) return gemUnlock(own);
  if (s) return gems[skill] && gems[skill].tier ? gemUnlock(gems[skill]) : gemUnlock({ tier: s.from ? 0 : s.tier, level: levelOfTier(gems, s.from ? 0 : s.tier), support: false, tags: (s.tags || []).map((t) => t.toLowerCase()) });
  const support = gemData.nameOf(plain, 'support') || gemData.nameOf(plain.replace(/ I$/, ''), 'support'), u = support && gemData.supportOf(support);
  return !u ? null : gems[support] ? gemUnlock(gems[support]) : gemUnlock({ tier: u.source === 'lineage' ? 0 : u.tier || 1, support: true });
}
// The gems of the stage in use and the later ones whose level was reached between two levels: [name]. A gem with an approximate level is left out.
function newlyUnlocked(build, prevLv, nowLv) {
  const info = build.gemInfo || {}, names = build.phases.slice(phaseFor(build, nowLv)).flatMap((ph) => ph.gems.flatMap(([skill, supports]) => [skill, ...(supports || [])]));
  return [...new Set(names)].filter((name) => { const u = info[name]; return u && !u.approx && u.level > prevLv && u.level <= nowLv; });
}

// ---------- defence of a guide ----------
// Weights of stat keys a build file or an imported build does not set. A stat with no weight counts for nothing.
const EXTRA_WEIGHTS = {
  life_regen: 1.5, life_kill: 6, life_pct: 6, stun: 0.1, flask_life: 0.5, flask_charges: 0.5, charm_charges: 0.5, charm_duration: 0.5, charm_slots: 15,
  mana_regen: 0.2, mana_eff: 0.5, attr_req: 0.3, max_res: 15, extra_dmg: 3, aoe: 1, splash: 40, ele_pct: 0.5, deflect_flat: 0.05, block: 0.5
};
// The defence types on the guide's armour pieces, [type, count, slots] with the largest first. Later stages count more.
const DEFENCE_KEY = /^(arm|eva|es)_(?:flat|pct)$/, DEFENCE_TYPE = { arm: 'armour', eva: 'evasion', es: 'es' };
function defenceLines(build) {
  const seen = Object.fromEntries(Object.values(DEFENCE_TYPE).map((type) => [type, { count: 0, on: new Set() }]));
  (build.phases || []).forEach((ph, i) => {
    for (const [slot, lines] of Object.entries(ph.gear || {})) {
      if (!ARMOUR_PLACES.has(slot) || slot === 'offhand') continue;
      for (const s of lines.flatMap((l) => (/^U:/.test(l) ? [] : statsFromLine(l.replace(/^!/, ''))))) {
        const m = DEFENCE_KEY.exec(s.key), row = m && seen[DEFENCE_TYPE[m[1]]];
        if (row) { row.count += i + 1; row.on.add(slot); }
      }
    }
  });
  return Object.entries(seen).map(([type, row]) => [type, row.count, row.on.size]).sort((x, y) => y[1] - x[1]);
}
// The defence type the build uses most: 'armour', 'evasion' or 'es'. Without lines the weights decide. '' when none is known.
function inferDefence(build) {
  const [type, count] = defenceLines(build)[0];
  if (count > 0) return type;
  const w = build.weights || {};
  let best = '';
  for (const [key, weight] of BASE_WEIGHTS) if ((w[weight] || 0) > (best ? w['base_' + best] : 0)) best = key;
  return best;
}
// The defence types whose bases fit the build. A type on two slots or more, with at least half the count of the first one, counts too: "increased Evasion and
// Energy Shield" on each piece gives both. A build that names its type, or a guide without such lines, has one type.
const defencesOf = (build) => (build && (build.defences || (build.defence ? [build.defence] : []))) || [];
// Every type of defence of the build, the most important first: defencesOf, then the ones of the profile: 'ward', 'deflect', 'block', 'life', 'mana' too.
const defenceListOf = (build) => [...new Set(defencesOf(build).map((t) => (t === 'energy_shield' ? 'es' : t)).concat((build && build.profile && build.profile.defence) || []))];
const BASE_TYPES = ['armour', 'evasion', 'es'];

// ---------- facts of the build profile (src/buildProfile.js) ----------
// True when the profile decides the weights and the defence type: no guide is loaded, the guide has no weights, or the build deals its damage with no attack
// hit (profile.kind). An attack build keeps the weights of its guide. all: the profile decides for every kind.
function profileLeads(build, all) {
  const P = build.profile;
  if (!P) return false;
  return all || !!build.missing || !Object.keys(build.weights || {}).length || (!!P.kind && P.kind !== 'attack');
}
// The weights of the profile without those of the guide. {} without a build in the data file.
const profileWeights = (P) => (P.id && (require('./buildProfile').byId(P.id) || {}).weights) || {};
// True when the skill that deals the damage is no attack. gems: { name: { tags } }. A skill with no data gives false.
function dealsNoAttack(P, gems) {
  if (P.kind === 'minion' || P.kind === 'spell') return true;
  const tags = ((gems || {})[P.damageSkill || P.skill] || {}).tags;
  return !!P.kind && P.kind !== 'attack' && !!tags && !tags.includes('attack');
}
// A key with "with Maces" counts for a build that holds one. Other conditions say nothing on the weapon.
const WITH = /\|.*\bwith (?:(?:One|Two)[- ]Handed )?(?:Melee )?(Swords|Maces|Axes|Bows|Crossbows|Spears|Quarterstaves|Staves|Daggers|Claws|Flails|Talismans|Wands|Sceptres|Traps)\b/;
const fitsHands = (id, build) => { const m = WITH.exec(id); if (!m) return true; const H = handsOf(build); return [].concat(H.main, H.off, H.second).some((c) => c.endsWith(m[1])); };
const RANGED = ['Bows', 'Crossbows'];
// 'minion' | 'spell' | 'ranged' | 'melee', the style of a build without a guide. '' when the kind is not known.
function styleFrom(P, gems) {
  if (!P || !P.kind) return '';
  if (P.kind === 'minion') return 'minion';
  if (dealsNoAttack(P, gems)) return 'spell';
  const tags = ((gems || {})[P.damageSkill || P.skill] || {}).tags || [], main = handsOf({ profile: P }).main;
  return main.some((c) => RANGED.includes(c)) || (tags.includes('projectile') && !tags.includes('melee')) ? 'ranged' : 'melee';
}

// Adds the facts the program needs to a guide: weights, the defence type and gemInfo, the unlock level of every gem of the build. A stage without a tree gets tree: null.
// build.profile, when it is set before: the weights, the defence type and the keys of src/buildProfile.js count where profileLeads says so. The build gets
//   ownKeys      ids of lineStats() that have a weight and are not in SCORED
//   noAttack     true: attack damage does not count
//   weightsFrom  'profile' when the profile decided
// o.profileWeights: true: the profile decides the weights of attack builds too. It is off: the verdicts of a guide do not change.
const OWN = new WeakMap(); // build -> the facts its guide had before enrichBuild
function enrichBuild(build, data, o) {
  if (!OWN.has(build)) OWN.set(build, { weights: Object.assign({}, build.weights), style: build.style, defence: build.defence, defences: build.defences });
  build.uniques = [...new Set((build.uniques || []).map(uniqueName))];
  build.weights = build.weights || {};
  const P = build.profile || null, leads = profileLeads(build, !!(o && o.profileWeights)), gems = (data && data.gems) || {}, noAttack = !!P && dealsNoAttack(P, gems);
  if (leads) {
    const w = profileWeights(P), own = Object.keys(w);
    if (own.length) { Object.assign(build.weights, w); build.weightsFrom = 'profile'; if (w.phys_pct && !w.phys_pct_global) build.weights.phys_pct_global = w.phys_pct; }
    if (build.missing || !build.style) build.style = styleFrom(P, gems) || build.style;
  }
  if (noAttack) { build.noAttack = true; if (build.weights.dmg_pct == null) build.weights.dmg_pct = 1; build.weights.splash = 0; }
  const more = Object.keys(build.weights).filter((k) => build.weights[k] > 0 && !SCORED.has(k) && !/^(?:base_|lvl_named:|ally_dmg$|phys_pct_global$)/.test(k) && (leads || k.includes('|')) && fitsHands(k, build));
  if (P && more.length) build.ownKeys = more;
  for (const [key, value] of Object.entries(EXTRA_WEIGHTS)) if (build.weights[key] == null) build.weights[key] = value;
  if (build.weights.skill_speed == null) build.weights.skill_speed = Math.max(build.weights.attack_speed || 0, build.weights.cast_speed || 0);
  if (build.weights.lvl_all == null) build.weights.lvl_all = Math.max(0, ...Object.entries(build.weights).filter(([k]) => /^lvl_/.test(k)).map(([, v]) => v));
  if (build.weights.dmg_pct == null) build.weights.dmg_pct = build.weights.attack_speed > 0 ? 1 : 0;
  if (!build.defence) {
    const lines = defenceLines(build), most = lines[0][1];
    build.defence = inferDefence(build);
    if (most > 0) build.defences = lines.filter(([, n, slots], i) => !i || (slots > 1 && n * 2 >= most)).map(([type]) => type);
    else if (leads) { const list = (P.defence || []).filter((t) => BASE_TYPES.includes(t)).slice(0, 2); if (list.length) { build.defence = list[0]; build.defences = list; } }
  }
  const add = (name) => { if (!(name in build.gemInfo)) build.gemInfo[name] = gemFacts(gems, name); };
  build.gemInfo = {};
  for (const ph of build.phases) {
    if (!ph.tree) ph.tree = null;
    for (const [slot, lines] of Object.entries(ph.gear || {})) if (lines) ph.gear[slot] = lines.map((l) => (/^U:/.test(l) ? 'U:' + uniqueName(l.slice(2)) : l)); // the name of a unique with no note behind it
    for (const [skill, supports] of ph.gems) [skill].concat(supports || []).forEach(add);
  }
  for (const choice of Object.values(build.optional || {})) for (const step of choice.steps || []) if (step.gem) [step.gem[0]].concat(step.gem[1] || []).forEach(add);
  return build;
}

// The same build with another profile, for a main skill the user typed or another stage: a new object, the facts of the guide as they were before the
// profile. Pass null to take the profile off.
function withProfile(build, profile, data, o) {
  const out = Object.assign({}, build, OWN.get(build), { profile });
  for (const k of ['ownKeys', 'noAttack', 'weightsFrom']) delete out[k];
  out.weights = Object.assign({}, out.weights);
  for (const k of ['profile', 'style', 'defence', 'defences']) if (out[k] == null) delete out[k];
  return enrichBuild(out, data, o);
}

module.exports = {
  stripRanges, parseItem, statsFromLine, lineStats, labelOfId, evaluate, phaseFor, stageKey, ownStageOf, stageBeside, slotFor, handsOf, sameHand, rolesOf,
  SLOT_LABEL, placeLabel, defenceListOf, styleFrom, enrichBuild, withProfile, newlyUnlocked, gemUnlock, weaponDps, uniqueName, inferDefence, defencesOf, headerInfo
};
