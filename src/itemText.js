'use strict';
// One parser for the text Path of Exile 2 puts on the clipboard for an item. Pure functions: text in, data out.
//   readItem(text)   the whole item: properties, modifiers with tier, side, kind and tags, charges, granted skills.
//   readStats(line)  the stats of one modifier line. [] when the line is not known.
// A stat is { key, value, local, cond?, name?, parts? }.
//   cond  the line counts only under this condition or for someone else ("when on Full Life", "for Minions").
//         A stat with cond is left out of every total.
//   name  the skill, notable or keystone a line without a number names.
//   local the line changes the item's own damage or defence.
//   parts finer keys of a line whose key holds several kinds: "20% increased Attack Damage" is dmg_pct 20 with parts { dmg_attack: 20 }.
//         The key keeps its sum. A line that counts for all kinds has no parts.
// A gem has the field gem, see gemOf().
// Scale of some keys, kept from the first version of the parser because the stat weights use it: crit_chance and
// leech count tenths of a percent as one, mana_kill is Mana per kill / 3 or percent of Mana per kill x 5, max_res is
// the sum over the resistances the line raises.

// The first whole number of a property value: "+20% (augmented)" is 20, "1,200" is 1200. 0 without one.
const intOf = (s) => { const m = /\d[\d,]*/.exec(s); return m ? Number(m[0].replace(/,/g, '')) : 0; };
const RANGE = /\(\s*[+-]?\d[\d.]*\s*[-\u2013]\s*[+-]?\d[\d.]*\s*\)/g; // the roll range of an advanced copy: 27(20-30), -32(-40-+40)
const DASH = /\s+[\u2014\u2013-]\s+/;
const NUM = /[+-]?\d+(?:\.\d+)?/g;

const WEAPON_CLASS = /^(?:(?:One|Two) Hand (?:Swords|Axes|Maces)|Bows|Crossbows|Spears|Staves|Quarterstaves|Daggers|Claws|Flails|Wands|Sceptres|Talismans|Traps)$/;
const ARMOUR_CLASS = /^(?:Body Armours|Helmets|Gloves|Boots|Shields|Tower Shields|Crest Shields|Targes|Bucklers|Foci)$/;
const FLASK_CLASS = /^(?:Charms|Life Flasks|Mana Flasks)$/;
// The stat keys that change the item's own damage or defence.
const WEAPON_LOCAL = new Set('phys_pct flat_phys flat_fire flat_cold flat_lightning flat_chaos attack_speed crit_chance crit_dmg accuracy strike_range'.split(' '));
const ARMOUR_LOCAL = new Set(['arm', 'eva', 'es'].flatMap((k) => [k + '_flat', k + '_pct']).concat('block'));
// Keystones of the passive tree (data/tree.js, node type 2). An item line that is only this name gives the keystone.
const KEYSTONES = new Set(["Zealot's Oath", 'Crimson Assault', 'Ritual Cadence', 'Unwavering Stance', 'Embrace the Night', 'Indomitable Will', 'Avatar of Fire',
  'Glancing Blows', 'Oasis', 'Resonance', 'Iron Reflexes', "Giant's Blood", 'Emergency Aid', 'Vaal Pact', 'Eternal Youth', 'Trarthan Ingenuity', 'Conduit',
  'Heartstopper', 'Primal Hunger', 'Necromantic Talisman', 'Trusted Kinship', 'Blackflame Covenant', 'Resolute Technique', 'Ancestral Bond', 'Mind Over Matter',
  'Elemental Equilibrium', 'Whispers of Doom', 'Wildsurge Incantation', 'Scarred Faith', 'Blood Magic', 'Pain Attunement', 'Arcane Archery', 'Chaos Inoculation',
  'Bulwark', 'Eldritch Battery', 'Withering Disintegration', 'Lord of the Wilds', 'Hollow Palm Technique'].map((s) => s.toLowerCase()));

// ---------- the line table ----------
// A template is the line in lower case with every number as #. "reduced", "less" and "slower" read as a negative
// "increased", "more" and "faster". The whole line has to match, so a condition at the end never reads as a plain stat.
const TABLE = new Map(); // template -> { list: [[key, factor]], and the options of on() }
const LABEL = {};
// spec: one or more [key, factor]. pick: 'avg' takes the mean of the first two numbers ("Adds # to #"). parts: finer keys, each with the value of the
// line. cond: the condition a template holds inside its text.
function on(spec, templates, opt) {
  const list = String(spec).split('+').map((s) => { const m = s.match(/^([a-z0-9_]+)(?:\*(-?[\d.]+))?$/); return [m[1], m[2] ? +m[2] : 1]; });
  for (const t of [].concat(templates)) TABLE.set(t, Object.assign({ list }, opt || {}));
}
// A new stat key with its label and unit.
function stat(key, label, unit, templates, opt) { LABEL[key] = [label, unit || '']; if (templates) on(key + ((opt && opt.factor) ? '*' + opt.factor : ''), templates, opt); }
const LOCAL = { local: true };

const ELEMENTS = ['fire', 'cold', 'lightning', 'chaos'];
const DAMAGE = ['physical'].concat(ELEMENTS);
const flat = (e) => 'flat_' + (e === 'physical' ? 'phys' : e);

// Life, Mana, Energy Shield, Spirit
on('life', '# to maximum life');
on('mana', '# to maximum mana');
on('life_pct', '#% increased maximum life');
on('spirit', '# to spirit');
on('life_regen', ['# life regeneration per second', 'regenerate # life per second']);
on('life_kill', 'recover #% of maximum life on kill');
on('mana_kill*0.3333333333333333', 'gain # mana per enemy killed');
on('mana_kill*5', 'recover #% of maximum mana on kill');
on('mana_regen', '#% increased mana regeneration rate');
on('mana_eff', '#% increased mana cost efficiency');
on('leech*10', ['leeches #% of physical damage as life', 'leeches #% of physical attack damage as life', 'leech #% of physical attack damage as life', 'leech #% of physical damage as life']);
stat('leech_mana', 'Mana leech', '%', ['leeches #% of physical damage as mana', 'leech #% of physical attack damage as mana', 'leech #% of physical damage as mana', 'leeches #% of physical attack damage as mana']);
stat('mana_pct', 'Maximum mana', '%', '#% increased maximum mana');
stat('spirit_pct', 'Spirit', '%', '#% increased spirit');
stat('life_kill_flat', 'Life for each kill', '', 'gain # life per enemy killed');
stat('life_hit', 'Life for each hit', '', ['grants # life per enemy hit', 'gain # life per enemy hit with attacks', 'gain # life per enemy hit']);
stat('mana_hit', 'Mana for each hit', '', ['gain # mana per enemy hit with attacks', 'grants # mana per enemy hit']);
stat('es_hit', 'Energy Shield for each hit', '', 'gain # energy shield per enemy hit with attacks');
stat('life_regen_pct', 'Life regeneration', '%', '#% increased life regeneration rate');
stat('life_regen_max', 'Life regenerated each second', '%', 'regenerate #% of maximum life per second');
stat('life_recovery', 'Life recovery rate', '%', '#% increased life recovery rate');
stat('recoup_life', 'Damage taken recouped as Life', '%', '#% of damage taken recouped as life');
stat('recoup_mana', 'Damage taken recouped as Mana', '%', '#% of damage taken recouped as mana');
stat('recoup_speed', 'Speed of Recoup', '%', '#% increased speed of recoup effects');
stat('es_recharge', 'Energy Shield recharge rate', '%', '#% increased energy shield recharge rate');
stat('es_start', 'Faster start of Energy Shield recharge', '%', '#% faster start of energy shield recharge');
stat('mana_first', 'Damage taken from Mana before Life', '%', '#% of damage is taken from mana before life');
stat('mana_reserve', 'Mana reservation efficiency', '%', '#% increased mana reservation efficiency of skills');
stat('mana_cost', 'Reduced Mana cost of skills', '%', '#% increased mana cost of skills', { factor: -1 });
stat('leech_amount', 'Amount of Life leeched', '%', '#% increased amount of life leeched');
stat('leech_mana_amount', 'Amount of Mana leeched', '%', '#% increased amount of mana leeched');
stat('cost_life', 'Mana costs paid with Life', '%', '#% of skill mana costs converted to life costs');
on('life_regen_pct+mana_regen', '#% increased life and mana regeneration rate');

// Defence
on('es_flat', '# to maximum energy shield', LOCAL);
on('es_pct', ['#% increased energy shield', '#% increased maximum energy shield'], LOCAL);
on('eva_flat', '# to evasion rating', LOCAL);
on('eva_pct', '#% increased evasion rating', LOCAL);
on('arm_flat', '# to armour', LOCAL);
on('arm_pct', '#% increased armour', LOCAL);
on('arm_pct+eva_pct', '#% increased armour and evasion', LOCAL);
on('arm_pct+es_pct', '#% increased armour and energy shield', LOCAL);
on('eva_pct+es_pct', '#% increased evasion and energy shield', LOCAL);
on('arm_pct+eva_pct+es_pct', ['#% increased armour, evasion and energy shield', '#% increased global armour, evasion and energy shield'], LOCAL);
on('arm_flat+eva_flat', ['# to armour and evasion rating', '# to armour and evasion'], LOCAL);
on('arm_flat+es_flat', '# to armour and energy shield', LOCAL);
on('eva_flat+es_flat', ['# to evasion rating and energy shield', '# to evasion and energy shield'], LOCAL);
on('block', '#% increased block chance', LOCAL);
on('deflect', 'gain deflection rating equal to #% of evasion rating');
on('deflect_flat', '# to deflection rating');
on('arm_ele', '#% of armour also applies to elemental damage');
on('stun', '# to stun threshold');
stat('block_add', 'Block chance added', '%', ['#% to block chance', '#% chance to block', '#% chance to block attack damage']);
stat('blocked_taken', 'Damage taken from blocked hits', '%', 'you take #% of damage from blocked hits');
stat('recoup_phys', 'Physical damage prevented recouped as Life', '%', '#% of physical damage prevented recouped as life');
stat('es_from_life', 'Energy Shield from Life', '%', '#% of their maximum life as extra maximum energy shield');
stat('bleed_taken', 'Chance to bleed when hit', '%', '#% chance to be inflicted with bleeding when hit');
stat('life_skill', 'Life lost for each skill use', '', 'lose # life when you use a skill');
stat('max_block', 'Maximum block chance', '%', '#% to maximum block chance');
stat('block_life', 'Life for each block', '', '# life gained when you block');
stat('block_mana', 'Mana for each block', '', '# mana gained when you block');
stat('phys_reduction', 'Physical damage reduction', '%', '#% additional physical damage reduction');
stat('stun_pct', 'Stun threshold', '%', '#% increased stun threshold');
stat('stun_ail', 'Stun and ailment threshold', '', '# to stun and ailment threshold');
stat('stun_recovery', 'Stun recovery', '%', '#% increased stun recovery');
stat('freeze_thr', 'Freeze threshold', '%', '#% increased freeze threshold');
stat('ail_thr', 'Elemental ailment threshold', '%', '#% increased elemental ailment threshold');
stat('thorns_pct', 'Thorns damage', '%', '#% increased thorns damage');
stat('arm_fire', 'Armour applies to fire damage', '%', '#% of armour also applies to fire damage');
stat('arm_cold', 'Armour applies to cold damage', '%', '#% of armour also applies to cold damage');
stat('arm_lightning', 'Armour applies to lightning damage', '%', '#% of armour also applies to lightning damage');
stat('deflect_arm', 'Deflection from armour', '%', 'gain deflection rating equal to #% of armour');
stat('deflect_prevent', 'Damage prevented by deflection', '%', '#% to amount of damage prevented by deflection');
stat('arm_from_eva', 'Armour from evasion', '%', 'gain #% of evasion rating as extra armour');
stat('avoid_proj', 'Chance to avoid projectiles', '%', '#% chance to avoid projectiles');
stat('avoid_death', 'Chance to avoid death from hits', '%', '#% chance to avoid death from hits');
stat('crit_taken', 'Reduced critical damage taken', '%', 'hits against you have #% increased critical damage bonus', { factor: -1 });
LABEL.thorns = ['Thorns damage', ''];
for (const e of DAMAGE) on('thorns', '# to # ' + e + ' thorns damage', { pick: 'avg' });
// Shorter ailments on the character. The value is the reduction: "30% reduced Freeze Duration on you" is 30.
for (const [k, name] of [['chill', 'Chill'], ['freeze', 'Freeze'], ['shock', 'Shock'], ['ignite', 'Ignite'], ['poison', 'Poison']])
  stat(k + '_dur', name + ' duration on you, reduction', '%', '#% increased ' + k + ' duration on you', { factor: -1 });
stat('bleed_dur', 'Bleeding duration on you, reduction', '%', '#% increased duration of bleeding on you', { factor: -1 });
stat('slow_pot', 'Slows on you, reduction', '%', '#% increased slowing potency of debuffs on you', { factor: -1 });
stat('curse_eff', 'Curse effect on you, reduction', '%', '#% increased effect of curses on you', { factor: -1 });
stat('chill_eff', 'Chill effect on you, reduction', '%', '#% increased effect of chill on you', { factor: -1 });
stat('shock_eff', 'Shock effect on you, reduction', '%', '#% increased effect of shock on you', { factor: -1 });
stat('debuff_expire', 'Faster expiry of debuffs on you', '%', 'debuffs on you expire #% faster');

// Resistances
for (const a of ELEMENTS) {
  const A = 'res_' + a;
  on(A, '#% to ' + a + ' resistance');
  on('max_res', '#% to maximum ' + a + ' resistance', { parts: ['max_' + a] });
  for (const b of ELEMENTS) if (a !== b) on(A + '+res_' + b, ['#% to ' + a + ' and ' + b + ' resistances', '#% to ' + a + ' and ' + b + ' resistance']);
}
on('res_fire+res_cold+res_lightning', '#% to all elemental resistances');
on('res_fire+res_cold+res_lightning+res_chaos', ['#% to all resistances', '#% to all elemental and chaos resistances']);
on('max_res*3', '#% to all maximum elemental resistances', { parts: ['max_fire', 'max_cold', 'max_lightning'] });
on('max_res*4', '#% to all maximum resistances', { parts: ELEMENTS.map((e) => 'max_' + e) });
for (const e of ELEMENTS) LABEL['max_' + e] = ['Maximum ' + e + ' resistance', '%'];

// Attributes
on('str+dex+int', ['# to all attributes', '# to strength, dexterity and intelligence']);
const ATTR = { strength: 'str', dexterity: 'dex', intelligence: 'int' };
for (const [a, k] of Object.entries(ATTR)) {
  on(k, '# to ' + a);
  stat(k + '_pct', a[0].toUpperCase() + a.slice(1), '%', '#% increased ' + a);
  stat('req_' + k, a[0].toUpperCase() + a.slice(1) + ' requirement added', '', '# ' + a + ' requirement');
  for (const [b, j] of Object.entries(ATTR)) if (a !== b) on(k + '+' + j, '# to ' + a + ' and ' + b);
}
stat('attrs_pct', 'All attributes', '%', '#% increased attributes');
on('attr_req*-1', '#% increased attribute requirements');

// Speed
on('ms', '#% increased movement speed');
on('attack_speed', '#% increased attack speed', LOCAL);
on('cast_speed', '#% increased cast speed');
on('skill_speed', '#% increased skill speed');
on('attack_speed+cast_speed', '#% increased attack and cast speed');
stat('cooldown', 'Cooldown recovery rate', '%', '#% increased cooldown recovery rate');
stat('warcry_speed', 'Warcry speed', '%', '#% increased warcry speed');
stat('warcry_cd', 'Warcry cooldown recovery', '%', '#% increased warcry cooldown recovery rate');
stat('reload', 'Reload speed', '%', ['#% increased reload speed', '#% increased crossbow reload speed']);
stat('move_penalty', 'Movement penalty of skills, reduction', '%', '#% increased movement speed penalty from using skills while moving', { factor: -1 });

// Damage
for (const e of DAMAGE) {
  on(flat(e), 'adds # to # ' + e + ' damage', { pick: 'avg', local: true });
  on(flat(e), ['adds # to # ' + e + ' damage to attacks', '# to # added attack ' + e + ' damage', '# to # added ' + e + ' damage'], { pick: 'avg' });
}
on('phys_pct', '#% increased physical damage', LOCAL);
for (const e of ELEMENTS) on(e + '_pct', '#% increased ' + e + ' damage');
on('ele_pct', '#% increased elemental damage');
on('ele_atk_pct', '#% increased elemental damage with attacks');
on('dmg_pct', '#% increased damage');
for (const [k, label, text] of [['dmg_weapon', 'Weapon damage', 'weapon damage'], ['dmg_attack', 'Attack damage', 'attack damage'], ['dmg_melee', 'Melee damage', 'melee damage'], ['dmg_phys', 'Global physical damage', 'global physical damage']]) {
  on('dmg_pct', '#% increased ' + text, { parts: [k] }); LABEL[k] = [label, '%'];
}
on('spell_dmg', '#% increased spell damage');
on('bow_dmg', '#% increased damage with bow skills');
// Extra and converted damage: the parts name both types, extra_all_cold, extra_phys_fire, convert_phys_cold. all: from all damage.
const short = (e) => (e === 'physical' ? 'phys' : e === 'elemental' ? 'ele' : e), kindOf = (e) => (e === 'all' ? 'all damage' : e + ' damage');
const extraPart = (from, to) => { const k = 'extra_' + short(from) + '_' + short(to); LABEL[k] = ['Extra ' + to + ' damage from ' + kindOf(from), '%']; return k; };
for (const e of ELEMENTS.concat('physical')) {
  on('extra_dmg', ['gain #% of damage as extra ' + e + ' damage', 'gain #% damage as extra ' + e + ' damage'], { parts: [extraPart('all', e)] });
  for (const a of ['physical', 'elemental']) on('extra_dmg', 'gain #% of ' + a + ' damage as extra ' + e + ' damage', { parts: [extraPart(a, e)] });
  for (const a of ELEMENTS) if (a !== e) on(extraPart(a, e), 'gain #% of ' + a + ' damage as extra ' + e + ' damage'); // a key of its own: extra_dmg stands for a share of all damage
  if (e !== 'chaos') stat('pen_' + e, 'Penetration of ' + e + ' resistance', '%', 'damage penetrates #% ' + e + ' resistance');
}
on('extra_dmg*3', 'gain #% of damage as extra damage of all elements', { parts: ELEMENTS.slice(0, 3).map((e) => extraPart('all', e)) });
for (const e of DAMAGE) on('extra_dmg', 'gain #% of damage as ' + e + ' damage', { parts: [extraPart('all', e)] });
stat('pen_ele', 'Penetration of elemental resistances', '%', ['damage penetrates #% elemental resistances', 'damage penetrates #% of enemy elemental resistances']);
for (const e of ELEMENTS) on('pen_' + e, ['hits with this weapon penetrate #% ' + e + ' resistance', 'attacks with this weapon penetrate #% ' + e + ' resistance'], { cond: 'with this Weapon' });
LABEL.pen_chaos = ['Penetration of chaos resistance', '%'];
for (const e of DAMAGE) stat('unlucky_' + e, e[0].toUpperCase() + e.slice(1) + ' damage taken is unlucky', '', e + ' damage of enemies hitting you is unlucky');
stat('unlucky_all', 'Damage taken is unlucky', '', 'damage of enemies hitting you is unlucky');
on('aoe', '#% increased area of effect');
on('aoe', '#% increased area of effect for attacks', { parts: ['aoe_attack'] }); LABEL.aoe_attack = ['Area of effect for attacks', '%'];
on('splash', 'strikes deal splash damage');
on('proj_speed', ['#% increased projectile speed', '#% increased arrow speed']);
stat('proj_dmg', 'Projectile damage', '%', '#% increased projectile damage');
stat('area_dmg', 'Area damage', '%', '#% increased area damage');
stat('dot_dmg', 'Damage over time', '%', '#% increased damage over time');
stat('burn_dmg', 'Burning damage', '%', '#% increased burning damage');
stat('trap_dmg', 'Trap damage', '%', '#% increased trap damage');
stat('totem_dmg', 'Totem damage', '%', '#% increased totem damage');
stat('hazard_dmg', 'Hazard damage', '%', '#% increased hazard damage');
stat('parry_dmg', 'Parry damage', '%', '#% increased parry damage');
stat('spell_more', 'More spell damage', '%', '#% more spell damage');
for (const e of DAMAGE) stat('spell_more_' + (e === 'physical' ? 'phys' : e), 'More ' + e + ' spell damage', '%', '#% more spell ' + e + ' damage');
for (const a of DAMAGE.concat('elemental')) for (const b of ELEMENTS) if (a !== b) {
  const k = 'convert_' + short(a) + '_' + short(b);
  on('convert', '#% of ' + a + ' damage converted to ' + b + ' damage', { parts: [k] }); LABEL[k] = [a[0].toUpperCase() + a.slice(1) + ' damage converted to ' + b, '%'];
}
LABEL.convert = ['Damage converted to another type', '%'];
stat('strike_range', 'Melee strike range', '%', ['#% increased melee strike range with this weapon', '#% increased melee strike range']);
stat('proj_range', 'Projectile range', '%', '#% increased projectile range');
stat('gold', 'Gold found', '%', '#% increased quantity of gold dropped by slain enemies');

// Critical hits and accuracy
on('crit_chance', '#% increased critical hit chance', LOCAL);
on('crit_chance', '#% increased critical hit chance for attacks', { local: true, parts: ['crit_attack'] });
on('crit_chance*10', '#% to critical hit chance', LOCAL);
// "N% increased" raises the whole bonus, "+N%" is added to it. Both have the key crit_dmg.
on('crit_dmg', ['#% increased critical damage bonus', '#% increased critical strike multiplier'], { parts: ['crit_dmg_inc'] });
on('crit_dmg', '#% to critical damage bonus', { parts: ['crit_dmg_add'] });
on('crit_dmg', '#% increased critical damage bonus for attack damage', { parts: ['crit_dmg_inc', 'crit_dmg_attack'] });
Object.assign(LABEL, { crit_attack: ['Critical hit chance for attacks', '%'], crit_dmg_inc: ['Critical damage bonus, increased', '%'], crit_dmg_add: ['Critical damage bonus, added', '%'], crit_dmg_attack: ['Critical damage bonus for attacks', '%'] });
on('accuracy', '# to accuracy rating');
stat('crit_spell', 'Critical hit chance for spells', '%', '#% increased critical hit chance for spells');
stat('crit_spell_dmg', 'Critical damage for spells', '%', '#% increased critical spell damage bonus');
stat('accuracy_pct', 'Accuracy', '%', '#% increased accuracy rating');

// Skill levels
for (const [k, words] of Object.entries({ melee: ['melee'], projectile: ['projectile'], attack: ['attack'], bow: ['bow'], spell: ['spell'], minion: ['minion'] }))
  on('lvl_' + k, words.map((w) => '# to level of all ' + w + ' skills'));
on('lvl_all', '# to level of all skills');
for (const e of DAMAGE) stat('lvl_spell_' + (e === 'physical' ? 'phys' : e), e[0].toUpperCase() + e.slice(1) + ' spell skill levels', '', '# to level of all ' + e + ' spell skills');
stat('lvl_trap', 'Trap skill levels', '', '# to level of all trap skills');
LABEL.lvl_named = ['Levels of one kind of skill', '']; // the kind is in name: "+1 to Level of all Feral Invocation Skills" 

// Stun, ailments, debuffs and other effects on enemies
stat('stun_build', 'Stun buildup', '%', ['causes #% increased stun buildup', '#% increased stun buildup']);
stat('stun_dur', 'Stun duration on enemies', '%', '#% increased stun duration on enemies');
stat('freeze_build', 'Freeze buildup', '%', '#% increased freeze buildup');
stat('pin_build', 'Pin buildup', '%', '#% increased pin buildup');
stat('shock_chance', 'Chance to shock', '%', ['#% increased chance to shock', '#% chance to shock']);
stat('freeze_chance', 'Chance to freeze', '%', '#% chance to freeze');
stat('flammability', 'Flammability magnitude', '%', '#% increased flammability magnitude');
stat('ail_chance', 'Chance to inflict ailments', '%', '#% increased chance to inflict ailments');
stat('ail_mag', 'Magnitude of ailments', '%', '#% increased magnitude of ailments you inflict');
stat('ail_dmg_mag', 'Magnitude of damaging ailments', '%', '#% increased magnitude of damaging ailments you inflict');
stat('ail_faster', 'Faster damaging ailments', '%', 'damaging ailments deal damage #% faster');
stat('ail_dur', 'Ailment duration on enemies', '%', ['#% increased duration of damaging ailments on enemies', '#% increased duration of ignite, shock and chill on enemies']);
for (const [k, name] of [['ignite', 'Ignite'], ['shock', 'Shock'], ['poison', 'Poison'], ['bleed', 'Bleeding'], ['impale', 'Impale'], ['wither', 'Withered']]) {
  const w = name.toLowerCase();
  stat(k + '_mag', name + ' magnitude', '%', ['#% increased ' + w + ' magnitude', '#% increased magnitude of ' + w + ' you inflict']);
}
for (const [k, name, w] of [['chill', 'Chill', ['#% increased chill duration on enemies']], ['freeze', 'Freeze', ['#% increased freeze duration on enemies']], ['shock', 'Shock', ['#% increased shock duration', '#% increased shock duration on enemies']],
  ['ignite', 'Ignite', ['#% increased ignite duration on enemies', '#% more ignite duration']], ['poison', 'Poison', ['#% increased poison duration']], ['bleed', 'Bleeding', ['#% increased bleeding duration']]])
  stat(k + '_dur_out', name + ' duration on enemies', '%', w);
stat('poison_chance', 'Chance to poison', '%', '#% chance to poison on hit');
stat('maim_chance', 'Chance to maim', '%', '#% chance to maim on hit');
stat('daze_chance', 'Chance to daze', '%', '#% chance to daze on hit');
stat('knock_chance', 'Chance to knock back', '%', '#% chance to knock enemies back on hit');
stat('knock_dist', 'Knockback distance', '%', '#% increased knockback distance');
stat('bleed_chance', 'Bleeding on hit', '', 'inflicts bleeding on hit');
stat('poison_max', 'Poisons on one target', '', 'targets can be affected by # of your poisons at the same time');
stat('exposure', 'Exposure effect', '%', '#% increased exposure effect');
stat('blind', 'Blind effect', '%', '#% increased blind effect');
stat('curse_mag', 'Curse magnitudes', '%', '#% increased curse magnitudes');
stat('curse_dur', 'Curse duration', '%', '#% increased curse duration');
stat('curse_fast', 'Faster curse activation', '%', '#% faster curse activation');
stat('decay', 'Decay inflicted', '%', '#% increased decay inflicted');
stat('slow_mag', 'Slow magnitude of your debuffs', '%', 'debuffs you inflict have #% increased slow magnitude');
stat('break_flat', 'Armour broken on hit', '', 'breaks # armour on hit');
stat('break_pct', 'Armour break', '%', 'break #% increased armour');
stat('break_dur', 'Armour break duration', '%', '#% increased armour break duration');
stat('mark_eff', 'Mark effect', '%', '#% increased effect of your mark skills');
stat('parried_sec', 'Parried duration', '', ['parried lasts for an additional # second', 'parried debuff lasts for an additional # second', 'parried lasts for an additional # seconds', 'parried debuff lasts for an additional # seconds']);
stat('exposure_chance', 'Chance to inflict exposure', '%', 'attacks with this weapon have #% chance to inflict exposure');
stat('curse_limit', 'Additional curses', '', ['you can apply an additional curse', 'you can apply # additional curses']);
stat('curse_area', 'Curse area', '%', '#% increased area of effect of curses');
stat('impale_max', 'Impales on one target', '', 'you can apply # maximum impales on targets');
stat('use_speed', 'Use speed', '%', '#% increased use speed');
stat('parried_dur', 'Parried debuff duration', '%', '#% increased parried debuff duration');
stat('presence', 'Presence area', '%', '#% increased presence area of effect');
stat('skill_dur', 'Skill effect duration', '%', '#% increased skill effect duration');

// Rage, charges, glory, projectiles
stat('rage_max', 'Maximum Rage', '', '# to maximum rage');
stat('rage_hit', 'Rage for each melee hit', '', ['gain # rage on melee hit', 'grants # rage on hit']);
stat('rage_taken', 'Rage when hit', '', 'gain # rage when hit by an enemy');
for (const c of ['endurance', 'frenzy', 'power']) {
  const C = c[0].toUpperCase() + c.slice(1);
  stat('max_' + c, 'Maximum ' + C + ' Charges', '', '# to maximum ' + c + ' charges');
  stat('extra_' + c, 'Chance for an additional ' + C + ' Charge', '%', ['#% chance when you gain a ' + c + ' charge to gain an additional ' + c + ' charge', '#% chance when you gain an ' + c + ' charge to gain an additional ' + c + ' charge']);
}
stat('glory_kill', 'Glory for each kill', '', 'generate # glory when you kill an enemy');
stat('glory_banner', 'Glory for banner skills', '%', '#% increased glory generation for banner skills');
stat('pierce', 'Chance to pierce', '%', '#% surpassing chance to pierce a target');
stat('arrows', 'Additional arrows', '', 'bow attacks fire # additional arrows');
stat('arrow_chance', 'Chance for an additional projectile', '%', 'bow attacks have #% surpassing chance to fire an additional projectile');
stat('bolts', 'Additional bolts', '', 'loads # additional bolts');
stat('grenade_uses', 'Grenade cooldown uses', '', ['grenade skills have # cooldown use', 'grenade skills have # cooldown uses']);
stat('grenade_proj', 'Additional grenades', '', 'grenade skills fire # additional projectiles');
stat('spell_proj', 'Chance for additional spell projectiles', '%', '#% chance for spell skills to fire # additional projectiles');
stat('chain_terrain', 'Chance to chain from terrain', '%', 'projectiles have #% chance to chain an additional time from terrain');
stat('fork_extra', 'Chance for an additional projectile when forking', '%', 'projectiles have #% chance for an additional projectile when forking');
stat('fissure', 'Chance for an additional fissure', '%', ['skills which create fissures have a #% chance to create an additional fissure', '#% surpassing chance to create an additional fissure']);
stat('aftershock', 'Chance for an aftershock', '%', '#% surpassing chance for slam skills you use yourself to cause an aftershock');
stat('impale_extra', 'Chance to extract an additional impale', '%', '#% surpassing chance to extract an additional impale');
stat('infusions', 'Elemental infusions', '', ['# to maximum number of elemental infusions', '# to maximum fire infusions', '# to maximum cold infusions', '# to maximum lightning infusions']);
stat('proj_two', 'Chance for two additional projectiles', '%', 'projectile attacks have a #% chance to fire two additional projectiles');
stat('puppet', 'Chance for a Puppet Master stack', '%', '#% surpassing chance to gain a puppet master stack whenever you use a command skill');
stat('glory_warcry', 'Glory for each warcry', '', 'skills generate # glory when you warcry');
stat('rage_crit_taken', 'Rage when critically hit', '', 'gain # rage when critically hit by an enemy');
stat('dodge_dist', 'Dodge roll distance', '', ['# metre to dodge roll distance', '# metres to dodge roll distance']);
stat('cast_add', 'Seconds added to spell cast time', '', 'spells have # seconds to total cast time');
stat('mark_limit', 'Mark limit', '', 'mark skills have # to limit');
stat('meta_energy', 'Meta skill energy', '%', 'meta skills gain #% increased energy');

// Totems, traps, minions, companions
on('minion_dmg', 'minions deal #% increased damage');
on('minion_life', 'minions have #% increased maximum life');
on('minion_res', 'minions have #% to all elemental resistances');
on('minion_speed', ['minions have #% increased speed', 'minions have #% increased attack and cast speed']);
stat('minion_revive', 'Faster minion revival', '%', 'minions revive #% faster');
stat('minion_acc', 'Minion accuracy', '%', '#% increased minion accuracy rating');
stat('totem_life', 'Totem life', '%', '#% increased totem life');
stat('totem_place', 'Totem placement speed', '%', '#% increased totem placement speed');
stat('totem_max', 'Totems', '', '# to maximum number of summoned totems');
stat('trap_uses', 'Trap cooldown uses', '', ['skills which throw traps have # cooldown use', 'skills which throw traps have # cooldown uses']);
stat('rearm', 'Chance to rearm', '%', ['traps have #% surpassing chance to rearm', 'hazards have #% surpassing chance to rearm']);
stat('rearm_time', 'Trap rearm time in seconds', '', 'trap rearm time is # seconds');
stat('minion_temp', 'Limit of temporary minions', '', 'temporary minion skills have # to limit of minions summoned');
stat('trap_limit', 'Trap limit', '', '# to trap limit');
stat('shade_dur', 'Shade duration', '%', '#% increased shade duration');
stat('shade_limit', 'Shade limit', '', '# to shade limit');
stat('darkness', 'Maximum Darkness', '', '# to maximum darkness');
stat('disk_travel', 'Sand Disk travel distance', '%', '#% increased sand disk travel distance');

// Flasks, charms, rarity, sockets, light
on('rarity', '#% increased rarity of items found');
on('flask_life', '#% increased flask life recovery rate');
on('flask_charges', '#% increased flask charges gained');
on('flask_charges*-1', '#% increased flask charges used');
on('charm_charges', '#% increased charm charges gained');
on('charm_charges*-1', '#% increased charm charges used');
on('charm_duration', '#% increased charm effect duration');
on('charm_slots', ['has # charm slot', 'has # charm slots', '# charm slot', '# charm slots', '# to charm slots']);
stat('flask_mana', 'Flask mana recovery', '%', ['#% increased flask mana recovery rate', '#% increased mana recovery from flasks']);
stat('flask_life_amount', 'Life recovered from flasks', '%', '#% increased life recovery from flasks');
on('flask_life_amount+flask_mana', '#% increased life and mana recovery from flasks');
stat('flask_dur', 'Flask effect duration', '%', '#% increased flask effect duration');
stat('flask_instant', 'Flask recovery applied instantly', '%', '#% of flask recovery applied instantly');
stat('flask_life_charges', 'Life flask charges gained', '%', '#% increased life flask charges gained');
stat('flask_mana_charges', 'Mana flask charges gained', '%', '#% increased mana flask charges gained');
stat('flask_sec', 'Flask charges each second', '', 'flasks gain # charges per second');
stat('flask_life_sec', 'Life flask charges each second', '', 'life flasks gain # charges per second');
stat('flask_mana_sec', 'Mana flask charges each second', '', 'mana flasks gain # charges per second');
stat('charm_sec', 'Charm charges each second', '', 'charms gain # charges per second');
stat('skill_slots', 'Additional skill slots', '', ['grants # additional skill slot', 'grants # additional skill slots']);
stat('light', 'Light radius', '%', '#% increased light radius');
stat('quality_max', 'Maximum quality', '%', '#% to maximum quality');
stat('sockets_max', 'Maximum sockets', '', '# to maximum sockets');
stat('prefix_allowed', 'Prefixes allowed', '', ['# prefix modifier allowed', '# prefix modifiers allowed']);
stat('suffix_allowed', 'Suffixes allowed', '', ['# suffix modifier allowed', '# suffix modifiers allowed']);
stat('sprint_penalty', 'Movement penalties from armour ignored', '', 'ignore all movement penalties from armour');
stat('focus_es', 'Energy Shield from the focus', '%', '#% increased energy shield from equipped focus');
stat('quiver_bonus', 'Bonuses from the quiver', '%', '#% increased bonuses gained from equipped quiver');
stat('shield_def', 'Defences from the shield', '%', '#% increased armour, evasion and energy shield from equipped shield');
stat('ring_left', 'Bonuses from the left ring', '%', '#% increased bonuses gained from left equipped ring');
stat('ring_right', 'Bonuses from the right ring', '%', '#% increased bonuses gained from right equipped ring');
stat('shapeshift_bonus', 'Bonuses from shapeshifting', '%', '#% increased bonuses gained from shapeshifting forms');
stat('stun_from_es', 'Stun threshold from Energy Shield', '%', 'add #% of maximum energy shield to your stun threshold');
stat('ail_from_es', 'Ailment threshold from Energy Shield', '%', 'add #% of maximum energy shield to your ailment threshold');
stat('radius_small', 'Effect of small passive skills in radius', '%', '#% increased effect of small passive skills in radius');
stat('radius_notable', 'Effect of notable passive skills in radius', '%', '#% increased effect of notable passive skills in radius');

// Lines of the flask or charm itself
stat('own_amount', 'Amount recovered', '%', ['#% increased amount recovered', '#% increased life recovered', '#% increased mana recovered']);
stat('own_rate', 'Recovery rate', '%', '#% increased recovery rate');
stat('own_low', 'More recovery on low Life or Mana', '%', ['#% more recovery if used while on low life', '#% more recovery if used while on low mana']);
stat('own_instant', 'Recovery applied instantly', '%', ['#% of recovery applied instantly', 'instant recovery'], { bare: 100 });
stat('own_charges', 'Charges gained', '%', '#% increased charges gained');
stat('own_max', 'Maximum charges', '%', '#% increased maximum charges');
stat('own_use', 'Reduced charges per use', '%', '#% increased charges per use', { factor: -1 });
stat('own_kill', 'Chance for a charge on kill', '%', '#% chance to gain a charge when you kill an enemy');
stat('own_sec', 'Charges each second', '', 'gains # charges per second');
stat('own_duration', 'Duration', '%', '#% increased duration');
stat('own_life', 'Life on use', '', 'recover # life when used');
stat('own_mana', 'Mana on use', '', 'recover # mana when used');
stat('own_guard', 'Guard on use', '', 'also grants # guard');
stat('own_cost', 'Recovery taken from the other pool', '%', ['removes #% of life recovered from mana when used', 'removes #% of mana recovered from life when used']);
stat('own_life_mana', 'Life on use, share of the mana flask', '%', 'recover life equal to #% of mana flask\'s recovery amount when used');
stat('own_mana_life', 'Mana on use, share of the life flask', '%', 'recover mana equal to #% of life flask\'s recovery amount when used');
stat('own_ground', 'Consecrated Ground on use', '', 'creates consecrated ground on use');
stat('own_frenzy', 'Frenzy Charge on use', '', 'grants a frenzy charge on use');
stat('own_minions', 'Life recovery given to minions', '%', 'grants #% of life recovery to minions');

// Lines with no number. The value is 1.
stat('immune_curse', 'Immune to curses', '', ['immune to curses', 'you are immune to curses']);
stat('immune_bleed', 'Immune to bleeding', '', ['you are immune to bleeding', 'immune to bleeding', 'bleeding cannot be inflicted on you']);
stat('immune_poison', 'Immune to poison', '', ['immune to poison', 'you are immune to poison', 'you cannot be poisoned']);
stat('immune_freeze', 'Immune to freeze', '', ['immune to freeze', 'you cannot be frozen', 'cannot be frozen']);
stat('immune_shock', 'Immune to shock', '', ['immune to shock', 'you cannot be shocked', 'cannot be shocked']);
stat('immune_ignite', 'Immune to ignite', '', ['immune to ignite', 'you cannot be ignited', 'cannot be ignited']);
stat('immune_chill', 'Immune to chill', '', ['immune to chill', 'you cannot be chilled', 'cannot be chilled']);
stat('immune_maim', 'Immune to maim', '', 'immune to maim');
stat('immune_hinder', 'Cannot be hindered', '', 'you cannot be hindered');
stat('immune_blind', 'Cannot be blinded', '', 'cannot be blinded');
stat('immune_corrupted_blood', 'Corrupted Blood cannot be inflicted on you', '', 'corrupted blood cannot be inflicted on you');
stat('no_flammability', 'Flammability cannot be inflicted on you', '', 'flammability cannot be inflicted on you');
stat('no_light_stun', 'Cannot be light stunned', '', 'cannot be light stunned');
stat('no_heavy_stun', 'Cannot be heavy stunned', '', 'cannot be heavy stunned');
stat('no_stun', 'Cannot be stunned', '', 'cannot be stunned');
stat('no_req_all', 'Equipment has no attribute requirements', '', 'equipment has no attribute requirements');
stat('no_req_own', 'The item has no attribute requirements', '', 'has no attribute requirements');
stat('no_req_str_weapon', 'The weapon needs no Strength', '', 'ignore strength requirements of main hand weapon');
stat('req_to_str', 'Requirements converted to Strength', '%', 'convert #% of requirements to strength');
stat('no_crit_bonus', 'No critical damage bonus', '', 'you have no critical damage bonus');
stat('no_sprint', 'Cannot sprint', '', 'you cannot sprint');
stat('no_block_penalty', 'No movement penalty from blocking', '', 'no movement speed penalty from blocking skills');
stat('accuracy_double', 'Accuracy doubled', '', 'accuracy rating is doubled');
stat('no_int_bonus', 'No bonus from Intelligence', '', 'gain no inherent bonus from intelligence');
stat('flask_life_low', 'Life flasks are instant on low Life', '', 'life flasks used while on low life apply recovery instantly');
stat('flask_mana_low', 'Mana flasks are instant on low Mana', '', 'mana flasks used while on low mana apply recovery instantly');
stat('radius_medium', 'Radius upgraded to medium', '', 'upgrades radius to medium');
stat('radius_large', 'Radius upgraded to large', '', 'upgrades radius to large');
stat('warcry_attacks', 'Attacks empowered by a warcry', '', 'warcries empower an additional attack');

// ---------- lines of other builds ----------
// Runic Ward, resistances, damage taken
stat('ward_flat', 'Maximum Runic Ward', '', ['# to maximum runic ward', '# to runic ward']);
stat('ward_pct', 'Runic Ward', '%', ['#% increased maximum runic ward', '#% increased runic ward']);
stat('ward_regen', 'Runic Ward regeneration rate', '%', '#% increased runic ward regeneration rate');
stat('arm_chaos', 'Armour applies to chaos damage', '%', '#% of armour also applies to chaos damage');
stat('eva_ele', 'Evasion applies to elemental damage', '%', '#% of evasion rating also grants elemental damage reduction');
stat('eva_chaos', 'Evasion applies to chaos damage', '%', '#% of evasion rating also grants chaos damage reduction');
on('es_from_life', 'gain #% of maximum life as extra maximum energy shield');
stat('es_from_mana', 'Energy Shield from Mana', '%', 'gain #% of maximum mana as extra maximum energy shield');
stat('es_bypass', 'Damage taken past the Energy Shield', '%', '#% of damage taken bypasses energy shield');
stat('deflect_pct', 'Deflection rating', '%', '#% increased deflection rating');
stat('break_taken', 'Armour break taken, reduction', '%', '#% increased armour break taken', { factor: -1 });
stat('crit_hits_taken', 'Critical hit chance against you, reduction', '%', 'hits have #% increased critical hit chance against you', { factor: -1 });
stat('recoup_phys_life', 'Physical damage taken recouped as Life', '%', '#% of physical damage taken recouped as life');
stat('recoup_ele_es', 'Elemental damage taken recouped as Energy Shield', '%', '#% of elemental damage taken recouped as energy shield');
stat('ignite_mag_taken', 'Magnitude of Ignite on you, reduction', '%', '#% increased magnitude of ignite on you', { factor: -1 });
stat('ail_dur_taken', 'Ailment duration on you, reduction', '%', '#% increased duration of ailments on you', { factor: -1 });
// Ailments and debuffs on enemies
for (const [k, name, w] of [['ignite', 'Ignites', 'ignites you inflict deal'], ['poison', 'Poisons', 'poisons you inflict deal'], ['bleed', 'Bleeding', 'bleeding you inflict deals']])
  stat(k + '_faster', name + ' deal damage faster', '%', w + ' damage #% faster');
stat('bleed_hit', 'Chance to inflict bleeding', '%', ['#% chance to inflict bleeding on hit', '#% chance to inflict bleeding', 'attacks have #% chance to inflict bleeding']);
stat('bleed_phys_spell', 'Physical spells inflict bleeding', '', 'physical spell hits inflict bleeding');
stat('bleed_inc', 'Chance to inflict bleeding, increased', '%', '#% increased chance to inflict bleeding');
stat('chill_mag', 'Chill magnitude', '%', '#% increased magnitude of chill you inflict');
stat('daze_mag', 'Daze magnitude', '%', '#% increased magnitude of daze');
stat('ail_non_dmg_mag', 'Magnitude of non-damaging ailments', '%', '#% increased magnitude of non-damaging ailments you inflict');
stat('immobilise_build', 'Immobilisation buildup', '%', '#% increased immobilisation buildup');
stat('electrocute_build', 'Electrocute buildup', '%', '#% increased electrocute buildup');
stat('pin_dur', 'Pin duration', '%', '#% increased pin duration');
stat('daze_dur', 'Daze duration', '%', '#% increased daze duration');
stat('cull_threshold', 'Culling Strike threshold', '%', '#% increased culling strike threshold');
stat('parried_mag', 'Parried debuff magnitude', '%', '#% increased parried debuff magnitude');
stat('blind_hit', 'Blind on hit', '', 'blind enemies on hit');
stat('ele_exposure_hit', 'Elemental Exposure on hit', '', 'inflict elemental exposure on hit');
stat('debilitate_hit', 'Debilitate on hit', '', 'debilitate enemies on hit');
stat('haunt_blind', 'Seconds of Haunted for a blinded enemy', '', 'inflict haunted for # seconds on blinding an enemy');
stat('dmg_per_ailment', 'Damage taken by enemies for each elemental ailment', '%', 'enemies take #% increased damage for each elemental ailment type among your ailments on them');
stat('hinder_ele_taken', 'Elemental damage taken by hindered enemies', '%', 'enemies hindered by you take #% increased elemental damage');
stat('storm_res', 'Elemental resistances of enemies in your storms, reduction', '%', 'enemies in your storms have #% to all elemental resistances', { factor: -1 });
stat('corrupted_blood_hit', 'Corrupted Blood of ambushing hits', '%', 'ambushing hits inflict corrupted blood equal to #% of damage');
stat('break_phys', 'Armour broken, share of physical damage', '%', ['break armour equal to #% of physical damage dealt', 'break armour equal to #% of hit damage dealt']);
stat('break_crit_spell', 'Armour broken by critical spell hits', '%', 'break armour on critical hit with spells equal to #% of physical damage dealt');
// Damage and speed
stat('spell_area_dmg', 'Spell area damage', '%', '#% increased spell area damage');
stat('grenade_dmg', 'Grenade damage', '%', '#% increased grenade damage');
stat('ballista_dmg', 'Ballista damage', '%', '#% increased ballista damage');
for (const e of DAMAGE) stat('atk_' + short(e) + '_pct', 'Attack ' + e + ' damage', '%', '#% increased attack ' + e + ' damage');
stat('melee_speed', 'Melee attack speed', '%', '#% increased melee attack speed');
stat('hazard_aoe', 'Hazard area of effect', '%', '#% increased hazard area of effect');
stat('grenade_aoe', 'Grenade area of effect', '%', '#% increased grenade area of effect');
on('totem_max', '# to maximum number of summoned totems which use melee attacks', { cond: 'for Totems which use Melee Attacks' });
on('totem_max', '# to maximum number of summoned totems which cast spells', { cond: 'for Totems which cast Spells' });
on('aftershock', '#% surpassing chance for mace slam skills you use yourself to cause an aftershock', { cond: 'with Maces' });
on('aftershock', '#% surpassing chance for slam skills to cause an aftershock');
stat('proj_extra', 'Chance for an additional projectile', '%', '#% surpassing chance to fire an additional projectile');
stat('proj_double', 'Chance to double projectiles', '%', '#% chance to double projectiles of merging skills');
on('proj_double', 'dagger skills have #% chance to double number of projectiles fired', { cond: 'for Dagger Skills' });
stat('proj_speed_dmg', 'Projectile speed applies to bow damage', '', 'increases and reductions to projectile speed also apply to damage with bows');
stat('attack_chain', 'Additional chains of attacks', '', ['attacks chain an additional time', 'attacks chain # additional times']);
stat('grenade_again', 'Chance for a second grenade activation', '%', 'grenades have #% chance to activate a second time');
stat('minion_splash', 'Melee splash for minion strikes', '', "minions' strikes have melee splash");
// Costs and reservation
stat('reserve_eff', 'Reservation efficiency', '%', ['#% increased spirit reservation efficiency of skills', '#% increased reservation efficiency of skills']);
for (const w of ['minion', 'companion', 'herald', 'totem', 'remnant']) stat('reserve_eff_' + w, 'Reservation efficiency of ' + w + ' skills', '%', '#% increased reservation efficiency of ' + w + ' skills');
stat('reserve_eff_meta', 'Reservation efficiency of meta skills', '%', 'meta skills have #% increased reservation efficiency');
stat('mana_eff_spell', 'Mana cost efficiency of spells', '%', '#% increased mana cost efficiency of spells');
stat('mana_eff_totem', 'Mana cost efficiency of totem skills', '%', '#% increased mana cost efficiency of skills used by totems');
stat('cost_eff', 'Cost efficiency', '%', '#% increased cost efficiency');
stat('cost_eff_attack', 'Cost efficiency of attacks', '%', '#% increased cost efficiency of attacks');
stat('life_eff', 'Life cost efficiency', '%', '#% increased life cost efficiency');
stat('attr_req_all', 'Reduced attribute requirements of equipment and gems', '%', 'equipment and skill gems have #% increased attribute requirements', { factor: -1 });
// Levels, limits and quality of skills
stat('quality_add', 'Quality of all skills', '%', '#% to quality of all skills');
stat('limit_add', 'Limit of elemental skills', '', ['# to limit for elemental skills', '# to limit for cold skills', '# to limit for fire skills', '# to limit for lightning skills']);
// Buffs
stat('aura_mag', 'Magnitude of aura skills', '%', 'aura skills have #% increased magnitudes');
stat('banner_mag', 'Aura magnitude of banner skills', '%', 'banner skills have #% increased aura magnitudes');
stat('arcane_surge', 'Effect of Arcane Surge', '%', '#% increased effect of arcane surge on you');
stat('arcane_surge_crit', 'Chance for Arcane Surge with a critical hit', '%', '#% chance to gain arcane surge when you deal a critical hit');
stat('archon_effect', 'Effect of Archon Buffs', '%', '#% increased effect of archon buffs on you');
stat('archon_dur', 'Archon Buff duration', '%', '#% increased archon buff duration');
stat('archon_plant', "Chance for Nature's Archon", '%', "#% chance to gain nature's archon when your plants overgrow");
stat('remnant_effect', 'Effect of Remnants', '%', 'remnants you create have #% increased effect');
stat('remnant_range', 'Collection range of Remnants', '%', 'remnants can be collected from #% further away');
stat('remnant_add', 'Chance for an additional Remnant', '%', '#% chance to create an additional remnant');
stat('onslaught_kill', 'Chance for Onslaught on kill', '%', '#% chance to gain onslaught on killing hits with this weapon');
stat('power_hit', 'Chance for a Power Charge on hit', '%', '#% chance to gain a power charge on hit');
for (const c of ['endurance', 'frenzy', 'power']) stat(c + '_dur', c[0].toUpperCase() + c.slice(1) + ' Charge duration', '%', '#% increased ' + c + ' charge duration');
stat('charge_dur', 'Charge duration', '%', '#% increased endurance, frenzy and power charge duration');
stat('rage_regen', 'Rage each second', '', 'regenerate # rage per second');
stat('rage_loss', 'Slower loss of Rage', '%', 'inherent loss of rage is #% faster', { factor: -1 });
stat('glory_gen', 'Glory generation', '%', '#% increased glory generation');
stat('glory_keep', 'Chance to retain Glory', '%', '#% chance for skills to retain #% of glory on use');
stat('infusion_dur', 'Elemental Infusion duration', '%', '#% increased elemental infusion duration');
stat('leech_slow', 'Slower Life leech', '%', 'leech life #% faster', { factor: -1 });
stat('minion_dur', 'Minion duration', '%', '#% increased minion duration');
stat('totem_dur', 'Totem duration', '%', '#% increased totem duration');
stat('darkness_hit', 'Darkness for each hit', '', 'gain # darkness on hit');
stat('disk_vampiric', 'Vampiric Sand Disks', '', 'your sand disks are vampiric');
stat('own_rage', 'Rage up to the maximum on use', '', 'grants up to your maximum rage on use');
// The size of the item's own modifiers
stat('augment_eff', 'Effect of socketed augments', '%', '#% increased effect of socketed augment items');
stat('prefix_eff', 'Effect of prefixes', '%', '#% increased effect of prefixes');
stat('suffix_eff', 'Effect of suffixes', '%', '#% increased effect of suffixes');
for (const [k, w] of [['res', 'resistance'], ['phys', 'physical']].concat(ELEMENTS.map((e) => [e, e]), [['ele', 'elemental damage'], ['crit', 'critical'], ['speed', 'speed'], ['mana', 'mana']]))
  stat('explicit_' + k, 'Magnitude of ' + w + ' modifiers', '%', '#% increased explicit ' + w + ' modifier magnitudes');
LABEL.keystone = ['Keystone', '']; LABEL.allocates = ['Allocates', '']; LABEL.grants_skill = ['Grants skill', '']; LABEL.charm_when = ['Used when', '']; LABEL.triggers = ['Triggers', ''];
// "an additional" is a one.
on('arrows', 'bow attacks fire an additional arrow');
on('bolts', 'loads an additional bolt');
on('grenade_proj', 'grenade skills fire an additional projectile');

// A trailing condition starts at one of these words.
const COND = /\s(?=(?:when|while|whilst|if|during|against|per|with|for|on|from|until|after|to|in|unless|as)\s)/gi;
// A line about someone or something else: the rest of the line is read, and the owner becomes the condition.
const WHO = /^(Allies in your Presence|Your Minions|Minions|Companions|Shades|Totems|Sand Disks|Grenade Skills|Mark Skills|Banner Skills|Herald Skills|Fragment Skills|Plant Skills|Offering Skills|Offerings|Triggered Spells|Empowered Attacks|Hazards|Projectiles|Bow Attacks|(?:Small|Notable) Passive Skills in Radius)(?:\s+(?:deal|have|gain|also grant))?\s+(\S.*)$/i;

// More owners. "Attack Skills deal 10% increased Damage", "Spells have 20% increased Cooldown Recovery Rate".
const WHO_SKILL = /^((?:Attack|Spell|Melee|Projectile|Slam|Warcry|Channelling|Dagger|Sword|Area|Storm|Boosted|Sealed|Detonator) Skills|Spells|Attacks|Spell Hits|Invocated Spells|Invocation Spells|Echoed Spells|Opening Blows|Undead Minions|Attacks used by (?:Totems|Ballistas)|Spells Cast by Totems|Skills which create Fissures)\s+(?:deal|have|gain)\s+(\S.*)$/i;

const WHO_ATTACK = /^attack/i;

// ---------- one line ----------
const NOTE = /\s[\u2014\u2013-] Unscalable Value$/i, MARKS = /\((?:augmented|unmet|rune|enchant|implicit|crafted|fractured|desecrated)\)/gi;
// A line without roll ranges. White space of two characters or more becomes one space.
const stripRanges = (s) => String(s).replace(RANGE, '').replace(/\s{2,}/g, ' ').trim();
// The line without roll ranges, markers and the Unscalable note.
function cleanLine(line) {
  return stripRanges(String(line).replace(NOTE, '').replace(MARKS, ''));
}
function template(text) {
  let sign = 1;
  const t = text.toLowerCase()
    .replace(/\breduced\b/g, () => { sign = -1; return 'increased'; })
    .replace(/\bless\b/g, () => { sign = -1; return 'more'; })
    .replace(/\bslower\b/g, () => { sign = -1; return 'faster'; });
  const nums = [];
  return { key: t.replace(NUM, (n) => { nums.push(+n); return '#'; }).replace(/\s+/g, ' ').trim(), nums, sign };
}
function exact(text) {
  const { key, nums, sign } = template(text);
  const e = TABLE.get(key);
  if (!e) return null;
  const n = !nums.length ? (e.bare || 1) : e.pick === 'avg' && nums.length > 1 ? (nums[0] + nums[1]) / 2 : nums[0];
  return e.list.map(([k, f], i) => {
    const s = { key: k, value: tidy(n * sign * f), local: !!e.local && !e.cond };
    if (e.cond) s.cond = e.cond;
    if (e.parts && !i) s.parts = Object.fromEntries(e.parts.map((p) => [p, tidy(n * sign)]));
    return s;
  });
}
// Rounds away the noise of a factor. The thirds of mana_kill stay exact to 12 digits.
const tidy = (v) => (Number.isInteger(v) ? v : +v.toPrecision(12));

function readStats(line) {
  const t = cleanLine(line);
  if (!t) return [];
  const whole = exact(t);
  if (whole) return whole;
  let m;
  if (KEYSTONES.has(t.toLowerCase())) return [{ key: 'keystone', value: 1, local: false, name: t }];
  if ((m = t.match(/^Allocates (.+)$/))) return [{ key: 'allocates', value: 1, local: false, name: m[1] }];
  if ((m = t.match(/^Grants Skill: (?:Level \d+ )?(.+)$/i))) return [{ key: 'grants_skill', value: 1, local: false, name: m[1] }];
  if ((m = t.match(/^Trigger (.+?)(?: Skill)? (?:on|if|when) .+$/))) return [{ key: 'triggers', value: 1, local: false, name: m[1] }];
  if ((m = t.match(/^([+-]?\d+) to Level of all (.+) Skill(?:s| Gems)$/i))) return [{ key: 'lvl_named', value: +m[1], local: false, name: m[2] }];
  if ((m = t.match(/^Used when (.+)$/i))) return [{ key: 'charm_when', value: 1, local: false, name: m[1] }];
  // The longest start of the line that is a known line, with the rest as its condition.
  const cuts = [...t.matchAll(COND)].map((x) => x.index).reverse();
  for (const i of cuts) {
    const base = exact(t.slice(0, i));
    if (base) return base.map((s) => Object.assign(s, { cond: (s.cond ? s.cond + ', ' : '') + t.slice(i + 1) }));
  }
  if ((m = t.match(/^Every Rage also grants (.+)$/i))) return readStats(m[1]).map((s) => Object.assign(s, { cond: 'for each Rage' + (s.cond ? ', ' + s.cond : '') }));
  if ((m = t.match(WHO) || t.match(WHO_SKILL))) {
    let rest = readStats(m[2]);
    if (!rest.length && /^\d/.test(m[2])) rest = readStats('Gain ' + m[2]); // "Attacks gain 10% of Damage as Extra Fire Damage"
    if (rest.length && WHO_ATTACK.test(m[1])) for (const s of rest) if (s.key === 'dmg_pct' && !s.parts) s.parts = { dmg_attack: s.value };
    if (rest.length) return rest.map((s) => Object.assign(s, { cond: 'for ' + m[1] + (s.cond ? ', ' + s.cond : '') }));
  }
  return [];
}

// ---------- modifier headers ----------
// { Prefix Modifier "Virile" (Tier: 2) — Life } or { Suffix Modifier "of Battle" (Tier: 1) — Attack — 34% Increased }.
// Tier 1 is the best roll of the slot. The last part is there when quality raises the modifier.
function headerInfo(l) {
  const m = String(l).match(/^\{\s*(.+?)\s*\}$/);
  if (!m) return null;
  const parts = m[1].split(DASH);
  const h = parts[0];
  const tier = h.match(/\(Tier: (\d+)\)/), name = h.match(/Modifier "([^"]+)"/);
  const kinds = ['fractured', 'desecrated', 'crafted'].filter((k) => new RegExp('\\b' + k + '\\b', 'i').test(h));
  const out = {
    implicit: /\bImplicit Modifier/i.test(h), unique: /\bUnique Modifier/i.test(h), enchant: /\bEnhancement\b|\bEnchant/i.test(h),
    side: /\bPrefix Modifier/i.test(h) ? 'prefix' : /\bSuffix Modifier/i.test(h) ? 'suffix' : null,
    kind: kinds[0] || null, kinds, tier: tier ? +tier[1] : 0, name: name ? name[1] : '', tags: [], raise: 0
  };
  for (const p of parts.slice(1)) {
    const r = p.match(/^([\d.]+)% (Increased|Reduced)$/i);
    if (r) out.raise = +r[1] * (/^r/i.test(r[2]) ? -1 : 1);
    else out.tags.push(...p.split(',').map((x) => x.trim()).filter(Boolean));
  }
  return out;
}

// ---------- charms ----------
// What a charm covers, from its trigger line.
const COVERS = [[/frozen/i, 'freeze'], [/shocked/i, 'shock'], [/stunned/i, 'stun'], [/slow/i, 'slow'], [/cursed/i, 'curse'], [/bleeding/i, 'bleed'], [/poisoned/i, 'poison'], [/ignited/i, 'ignite'],
  [/fire damage/i, 'fire'], [/cold damage/i, 'cold'], [/lightning damage/i, 'lightning'], [/chaos damage/i, 'chaos'], [/kill/i, 'rarity']];
const coversOf = (when) => (COVERS.find(([re]) => re.test(String(when || ''))) || [null, null])[1];

// ---------- the whole item ----------
const FOOTER = { Corrupted: 'corrupted', 'Twice Corrupted': 'corrupted', Mirrored: 'mirrored', 'Fractured Item': 'fractured', 'Desecrated Item': '', Unmodifiable: 'unmodifiable', Split: 'split', Sanctified: 'sanctified' };
const HELP = /^(?:Right[- ]click |Used automatically when |Place into an allocated |Can only hold charges |Shift click |Can be socketed |Socket this )/i;
const PROPERTY = /^([A-Z][A-Za-z' ]*(?: \([A-Za-z ]+\))?): (.+)$/; // "Evasion Rating: 260 (augmented)", "Quality (Life Modifiers): +20%"
const OWN_MARK = /\((?:rune|enchant|implicit)\)/i; // a marked line stands on its own, outside the modifier of the header over it
const NEEDS = { level: /\bLevel (\d+)/, str: /(\d+)(?: \([a-z]+\))? Str/, dex: /(\d+)(?: \([a-z]+\))? Dex/, int: /(\d+)(?: \([a-z]+\))? Int/ }; // the parts of a "Requires:" line
const BASE_WORD = /^(?:Superior|Exceptional) /;
// Raises every number of a line by a percentage, rounded down at the number of decimals the game printed.
function raised(text, pct) {
  return text.replace(NUM, (n) => {
    const d = (n.split('.')[1] || '').length, k = Math.pow(10, d), v = +n * (1 + pct / 100) * k;
    const r = (v < 0 ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9)) / k;
    return (n[0] === '+' ? '+' : '') + r.toFixed(d);
  });
}
// The figure of a line: the mean for "Adds # to #", else the first number. null when the line has none.
function figure(text) {
  const n = (text.match(NUM) || []).map(Number);
  if (!n.length) return null;
  return /\d+ to \d+/.test(text) && n.length > 1 ? (n[0] + n[1]) / 2 : n[0];
}

function sectionsOf(raw) {
  const out = []; let cur = [];
  const close = () => { if (cur.length) out.push(cur); cur = []; };
  for (const line of raw.split('\n')) {
    const l = line.trim();
    if (/^-{6,}$/.test(l)) close(); else if (l) cur.push(l);
  }
  close();
  return out;
}

// The base type of a Magic item is inside its name: "Natural Silver Charm of the Perpetual". The headers of an
// advanced copy name both parts around it. A plain copy needs a list of base names (opt.bases), longest match first.
function baseOf(item, bases) {
  if (item.nameLines > 1) return { base: item.base.replace(BASE_WORD, ''), known: true };
  const name = item.name.replace(BASE_WORD, '');
  if (item.rarity !== 'Magic' || item.unidentified) return { base: name, known: item.rarity !== 'Unique' || item.unidentified };
  if (!item.mods.length) return { base: name, known: true };
  const list = (bases || []).filter((b) => (' ' + name + ' ').includes(' ' + b + ' ')).sort((a, b) => b.length - a.length);
  if (list.length) return { base: list[0], known: true };
  if (item.advanced) {
    let b = name, ok = true;
    for (const m of item.mods) {
      if (!m.modName || m.implicit) continue;
      if (m.side === 'prefix') { if (b.startsWith(m.modName + ' ')) b = b.slice(m.modName.length + 1); else if (!name.startsWith(m.modName + ' ')) ok = false; }
      if (m.side === 'suffix') { if (b.endsWith(' ' + m.modName)) b = b.slice(0, -m.modName.length - 1); else if (!name.endsWith(' ' + m.modName)) ok = false; }
    }
    return { base: b, known: ok };
  }
  return { base: name, known: false };
}

function readItem(text, opt) {
  if (typeof text !== 'string') return null;
  const raw = text.replace(/\r/g, '').trim();
  // A meta gem has no "Item Class:" line in the test texts of Exiled Exchange 2.
  if (!/^Rarity: Gem$/m.test(raw) && !(/^Item Class: /m.test(raw) && /^Rarity: /m.test(raw))) return null;
  const sections = sectionsOf(raw);
  if (!sections.length) return null;
  const item = {
    itemClass: '', rarity: '', name: '', base: '', baseKnown: false, itemLevel: 0,
    corrupted: false, fractured: false, unidentified: false, mirrored: false, sanctified: false, unmodifiable: false, split: false, exceptional: false,
    quality: { value: 0, type: null }, props: {}, req: { level: 0, str: 0, dex: 0, int: 0 }, sockets: 0, note: null,
    advanced: /^\{ .*\}$/m.test(raw), affixes: null, mods: [], grantsSkill: [], unread: [],
    charges: null, duration: null, recovers: null, grants: [], when: null, covers: null, raw
  };
  const names = [];
  for (const l of sections[0]) {
    let m;
    if ((m = l.match(/^Item Class: (.+)$/))) item.itemClass = m[1];
    else if ((m = l.match(/^Rarity: (.+)$/))) item.rarity = m[1];
    else names.push(l);
  }
  item.name = names[0] || '';
  item.base = names[1] || item.name;
  item.nameLines = names.length;
  item.exceptional = names.some((n) => /^Exceptional /.test(n));
  const weapon = WEAPON_CLASS.test(item.itemClass), armour = ARMOUR_CLASS.test(item.itemClass), flask = FLASK_CLASS.test(item.itemClass);
  const sides = { prefix: 0, suffix: 0 };
  let group = 0, seenLevel = false;
  for (const sec of sections.slice(1)) {
    const top = sec[0], lv = top.match(/^Item Level: (\d+)/);
    if (lv) {
      item.itemLevel = +lv[1]; seenLevel = true;
      continue;
    }
    // One line: "Requires: Level 75, 55 (augmented) Str, 70 Dex".
    if (/^Requires:/.test(top)) {
      for (const [key, re] of Object.entries(NEEDS)) { const m = top.match(re); if (m) item.req[key] = +m[1]; }
      continue;
    }
    // One line for each: "Requirements:", "Level: 60", "Str: 70".
    if (/^Requirements:$/.test(top)) {
      for (const l of sec) { const m = l.match(/^(Level|Str|Dex|Int): (\d+)/); if (m) item.req[m[1].toLowerCase()] = +m[2]; }
      continue;
    }
    let head = null; // the modifier header the next lines belong to (advanced copy)
    let lead = null, leadLeft = 0; // a line such as "Alternating every 5 seconds:" and the number of lines it holds for
    for (const l of sec) {
      let m;
      if (l in FOOTER) { if (FOOTER[l]) item[FOOTER[l]] = true; continue; }
      if (/^Unidentified\b/.test(l)) { item.unidentified = true; continue; }
      const h = headerInfo(l);
      if (h) { head = h; lead = null; group++; if (h.side && !h.implicit) sides[h.side]++; continue; }
      if ((m = l.match(/^Note: (.+)$/))) { item.note = m[1]; continue; }
      if (HELP.test(l)) continue;
      if (flask && !seenLevel && flaskLine(item, l)) continue;
      const pm = head ? null : l.match(PROPERTY);
      // Under the item level the game prints one property, the granted skill. Flavour text can hold a colon.
      if (pm && (!seenLevel || pm[1] === 'Grants Skill') && !/^Adds /.test(l)) {
        const q = pm[1].match(/^Quality(?: \((.+?)(?: Modifiers?)?\))?$/);
        if (q) { item.quality = { value: intOf(pm[2]), type: q[1] ? q[1].toLowerCase() : null }; item.props.Quality = pm[2]; continue; }
        if (pm[1] === 'Grants Skill') item.grantsSkill.push(pm[2]);
        item.props[pm[1]] = pm[2];
        continue;
      }
      const marked = OWN_MARK.test(l);
      // An advanced copy puts a header over every modifier. A line with no header and no marker is flavour text
      // or help text. A plain copy has no headers: there a quoted line or a signature line is flavour text.
      if (item.advanced ? (!head && !marked) : /^["\u201c]|^- /.test(l)) continue;
      // The lines under a line with a colon at its end count under that condition. In an advanced copy they end at the
      // next header. In a plain copy it is the next two lines: the alternating modifiers of the game have two.
      if (/[a-z]:$/.test(l) && !marked) { lead = cleanLine(l).slice(0, -1); leadLeft = head ? Infinity : 2; continue; }
      const under = lead && leadLeft-- > 0 ? lead : null;
      const own = head && !marked ? head : null;
      const shownText = cleanLine(l);
      const fixed = /Unscalable Value$/i.test(l);
      const eff = own && own.raise && !fixed ? raised(shownText, own.raise) : shownText;
      const mark = l.match(/\((crafted|fractured|desecrated)\)/i);
      const locals = weapon ? WEAPON_LOCAL : armour ? ARMOUR_LOCAL : null;
      const stats = readStats(eff).map((s) => { if (under) s.cond = under + (s.cond ? ', ' + s.cond : ''); return Object.assign(s, { local: !!locals && !s.cond && locals.has(s.key) }); });
      const conds = [...new Set(stats.map((s) => s.cond).filter(Boolean))];
      const mod = {
        text: eff, shownText, value: figure(eff), shown: figure(shownText),
        side: own ? own.side : null, tier: own ? own.tier : 0, kind: (own && own.kind) || (mark ? mark[1].toLowerCase() : null), kinds: own ? own.kinds : [],
        tags: own ? own.tags : [], modName: own ? own.name : '', group: own ? group : 0, headed: !!own,
        implicit: /\(implicit\)/i.test(l) || !!(head && head.implicit && !head.enchant), socketed: /\((?:rune|enchant)\)/i.test(l) || !!(head && head.enchant),
        rune: /\(rune\)/i.test(l), unique: !!(own && own.unique), raise: own ? own.raise : 0,
        stats, cond: conds.length ? conds.join(', ') : null, unread: !stats.length
      };
      if (stats[0] && stats[0].key === 'grants_skill') item.grantsSkill.push(stats[0].name);
      if (stats[0] && stats[0].key === 'charm_when') { item.when = shownText; item.covers = coversOf(stats[0].name); }
      if (mod.unread) item.unread.push(shownText);
      item.mods.push(mod);
    }
  }
  item.sockets = (String(item.props.Sockets || '').match(/S/g) || []).length;
  if (item.mods.some((m) => m.kinds.includes('fractured') || m.kind === 'fractured')) item.fractured = true;
  if (item.advanced) item.affixes = sides;
  const b = baseOf(item, opt && opt.bases);
  item.base = b.base; item.baseKnown = b.known;
  item.grantsSkill = [...new Set(item.grantsSkill.map((s) => s.replace(/^Level \d+ /, '')))];
  delete item.nameLines;
  item.gem = gemOf(item, sections[1] || []);
  return item;
}
// A copied gem: { kind: 'skill' or 'support', tags, level, own, quality }, or null. An uncut gem is currency: null.
//   level   the number of the "Level:" line. The game can count levels from gear in it. null: the text has no such line
//   own     the level of the gem alone, when a line "14 Levels from Gem" names it, else null
// Read from copies in the item log of 2026-12-24 to 2026-12-28: the text of a support gem. It names no level.
// From the parser and the test texts of Exiled Exchange 2 (Parser.ts): the text of a skill gem, with "Level: 14" under the
// tags. From Path of Building PoE2 (ImportTab.lua): the line "Levels from Gem".
function gemOf(item, sec) {
  if (item.rarity !== 'Gem' && !/^(?:Skill|Support|Meta) Gems$/.test(item.itemClass)) return null;
  if (/^Uncut /.test(item.name)) return null;
  const tags = sec[0] && !/:/.test(sec[0]) ? sec[0].split(',').map((x) => x.trim()).filter(Boolean) : [];
  const kind = /^Support/.test(item.itemClass) || tags[0] === 'Support' ? 'support' : 'skill', at = String(item.props.Level || '').match(/^(\d{1,2})\b/), own = item.raw.match(/^(\d{1,2}) Levels? from Gem$/m);
  if (!item.itemClass) item.itemClass = kind === 'support' ? 'Support Gems' : 'Skill Gems';
  return { kind, tags, level: at ? +at[1] : null, own: own ? +own[1] : null, quality: item.quality.value };
}
// The property lines of a flask or charm. The first section of the item only.
function flaskLine(item, l) {
  const t = l.replace(/\s*\(augmented\)/g, '');
  let m;
  if ((m = t.match(/^Lasts ([\d.]+) Seconds?$/i))) { item.duration = +m[1]; return true; }
  if ((m = t.match(/^Consumes (\d+) of (\d+) Charges on use$/i))) { item.charges = Object.assign({ use: 0, max: 0, now: 0 }, item.charges, { use: +m[1], max: +m[2] }); return true; }
  if ((m = t.match(/^Currently has (\d+) Charges?$/i))) { item.charges = Object.assign({ use: 0, max: 0, now: 0 }, item.charges, { now: +m[1] }); return true; }
  if ((m = t.match(/^Recovers ([\d,.]+) (Life|Mana)(?: over ([\d.]+) Seconds?| Instantly)?$/i))) {
    const r = item.recovers || { life: 0, mana: 0, over: 0 };
    r[m[2].toLowerCase()] = Number(m[1].replace(/,/g, '')); r.over = Number(m[3] || 0);
    item.recovers = r; return true;
  }
  if (/^[A-Z][A-Za-z' ]*(?: \([A-Za-z ]+\))?: /.test(t)) return false;
  item.grants.push(t);
  return true;
}

// Stats of the whole item that count without a condition: { stats: { key: sum }, parts: { finer key: sum }, cond: [{ text, cond }], unread: [text] }.
function itemStats(item) {
  const out = { stats: {}, parts: {}, cond: [], unread: [] };
  for (const m of (item && item.mods) || []) {
    if (m.unread) { out.unread.push(m.text); continue; }
    if (m.cond) out.cond.push({ text: m.text, cond: m.cond });
    const plain = (m.stats || []).filter((s) => !s.cond && !s.name), add = (sum, k, v) => { sum[k] = tidy((sum[k] || 0) + v); };
    for (const s of plain) { add(out.stats, s.key, s.value); for (const [k, v] of Object.entries(s.parts || {})) add(out.parts, k, v); }
  }
  return out;
}

module.exports = { readItem, readStats, itemStats, headerInfo, stripRanges, cleanLine, coversOf, LABEL, WEAPON_CLASS, ARMOUR_CLASS, FLASK_CLASS, KEYSTONES, TEMPLATES: TABLE };
