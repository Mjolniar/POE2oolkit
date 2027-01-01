'use strict';
// Values an item against the trade listings of its own search group.
//
// The listings of one search group share the searched modifiers and differ in everything else, so their asking
// prices differ too. This module converts each cheap listing's ask to what it would be for the copied item, then
// applies the same rule as before: the 4th cheapest.
//
// Steps:
//   1. Every explicit line gets points: weight x (roll / best roll of that line on that item class) ^ GAMMA.
//      Best rolls come from data/mod-tiers.json (game data). Weights are the table VALUE below.
//   2. A line for another build type than the item's main lines, or with weight 0, is junk: JUNK points.
//   3. ln(price) = BETA x points + DPS_K x ln(DPS) (weapons) + SOCKET x rune sockets + CORRUPT x corrupted. The caller gives the
//      DPS without the bonus of the runes, for the item and for every listing.
//   4. The ten cheapest sellers' asks are adjusted by their value difference to the item. The ask of a weaker listing rises
//      by a factor of 2 at most (NEAR), the ask of a stronger one falls by a factor of 1.35 at most (DOWN). The two lowest
//      adjusted asks are left out. The level is the middle of the next three.
//   5. Caps, from listings that are as good or better: UNDER below the second cheapest, and UNDER below the
//      cheapest that has stood OLD_HOURS.
//      The result is the slow sale level. The price for a sale in about a day is src/sellPrice.js, from the rows of
//      compareRows: it keeps the cap of a listing unsold for a day and has no lower limit.
//   6. The result stays between the group price and BOUND[1] times the group price. The item meets every filter
//      of its group, so a buyer who searches those filters finds it next to the listings that set the group price.
//      Checked 2026-12-24 on 264 logged checks: with a lower limit of 0.4 the figure fell below the cheapest ask
//      of its own group in 36 of 79 compared checks (a one hand mace with +4 to Level of all Melee Skills came out
//      at 3.5 Divine in a group of 851 listings that starts at 6 Divine).
//
// Measured on 2026-12-24, 50 listings each of four groups (amulet, two-hand sword, helmet, ring):
//   - ln(price) per point: 0.092, 0.073, 0.088, 0.073. BETA is 0.08. A refit of BETA and DPS_K inside each group
//     gave no gain in a leave-one-out check, so the defaults are used as they are.
//   - ln(price) per ln(DPS), sword group: 4.2 to 4.4. DPS_K is 4.
//     Bows and crossbows from 290 physical DPS: 8 to 12 (read 2026-12-28). BOW_K is 8, an estimate.
//   - ln(price) per rune socket: 0.34 (sword), 0.37 (helmet). SOCKET is 0.3.
//   - Corrupted: -0.26 (sword), -0.01 (helmet). CORRUPT is -0.15.
//   - ln(price) per ln(total defence), 50 helmets: 0.8. The single defence lines of the same helmets: no effect. DEF_K is 1.
//     On other armour it is assumed. Body Armours are left out: on 34 raw listings read 2026-12-23 to 28 the mean abs ln of figure /
//     ask was 0.69 with the total and 0.59 with the lines. The total replaces the points of the defence lines when every listing has one.
//   - A junk line: -0.18 to -0.6 against a listing without it, on armour and weapons. JUNK x BETA is -0.2. On rings and
//     amulets the fit gives no effect to -0.1: JUNK_JEWELLERY x BETA is -0.08.
//   - Amulets with the same five lines: from 75 Divine on Gold and Solar Amulets, from 37 Divine on other bases. With the
//     other lines compared the difference is 1.2 to 1.35. PREMIUM is ln(1.25). Rings have no such step: on 19 raw listings of
//     rings the mean abs ln was 1.28 with it and 1.19 without it.
// Measured on 2026-12-28, 438 weapon listings of 40 searches, inside each search:
//   - ln(price) per ln(DPS): 1.0 with the site's DPS, 0.8 without the runes. The error on searches left out is the same for both.
//   - An attribute line on a weapon: +4%, with a 95% range of -7% to +15% (149 listings with one). Dexterity 33: +3%, -16% to
//     +22% (55 listings). The error on searches left out does not fall. The weight on weapons is null, it was 1.5 (+13% for 33).
// The weights come from guides and tool defaults collected the same day, and from the amulet group. No published
// weight table exists. Asking prices are not sale prices.
const fs = require('fs');
const path = require('path');

const BETA = 0.08;        // ln(price) per point: a best roll of a weight 10 line multiplies the price by 2.2
const GAMMA = 2;          // a roll's value is (roll / best roll) ^ GAMMA
const JUNK = -2.5;        // points of a line with no use
const JUNK_JEWELLERY = -1; // the same on a ring, an amulet or a belt
const junkOf = (group) => (group === 'jewellery' ? JUNK_JEWELLERY : JUNK);
const DPS_K = 4;          // weapons: price moves with DPS ^ DPS_K
const SOCKET = 0.3;       // ln(price) per rune socket
const PREMIUM = Math.log(1.25); // an amulet whose implicit is rarity or Spirit, against another base
const baseStep = (item) => (item.cls === 'Rings' ? 0 : PREMIUM);
const BOW_K = 8;          // the same for a bow or crossbow of BOW_FROM physical DPS or more
const BOW_FROM = 290;
const DEF_K = 1;          // armour and off-hands: price moves with the total defence ^ DEF_K
const CORRUPT = -0.15;    // ln(price) of a corrupted item against one that is not
const TEN = 10;           // cheapest sellers that set the level
const NEAR = Math.log(2); // largest value difference used to raise one ask (a factor of 2)
const DOWN = Math.log(1.35); // largest value difference used to lower one ask
const UNDER = 0.05;       // step under a cap
const SAME = 0.05;        // value difference in ln(price) inside which a listing counts as equal
const LEAD = 2;           // points from which a line of the item is a lead line in the test for a better listing
const ROLL = 0.02;        // a roll, a DPS or a defence this far under the item's counts as the same in that test
const SLIGHT = 0.15;      // value in ln(price) that the other lines of such a listing may lack
const OLD_HOURS = 24;     // a listing that has stood this long has not sold at its price
const BOUND = [1, 2];     // the result stays within these multiples of the group price
const STRONG_SHARE = 0.7; // share of stronger sellers in a wider group from which the group price is no lower bound
const TIER_FRACTION = [1, 0.85, 0.7, 0.55, 0.4]; // roll fraction by tier when the line is not in the table

let TABLE = null;
function tiers() {
  if (!TABLE) {
    try { TABLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'mod-tiers.json'), 'utf8')).classes || {}; } catch (_) { TABLE = {}; }
  }
  return TABLE;
}
// Best roll of a line on an item class, over the prefix and suffix families that share the text.
// Jewels: the table holds the roll of a normal jewel and the roll of a Time-Lost jewel under one text, in either
// order ("#% increased attack damage": 1 to 2 and 8 to 12). A normal line has the larger roll. The line of a Time-Lost
// jewel starts with RADIUS and has the smaller one.
const RADIUS = /^(?:small|notable) passive skills in radius also grant /;
function topRoll(cls, tpl) {
  const t = tiers()[cls];
  if (!t) return 0;
  const small = RADIUS.test(tpl);
  const name = small ? tpl.replace(RADIUS, '') : tpl;
  let top = 0;
  for (const side of ['p', 's']) {
    for (const e of t[side][name] || []) {
      const best = e.t.map((x) => x[2]);
      top = Math.max(top, small ? Math.min(...best) : Math.max(...best));
    }
  }
  return top;
}
// The tier of a life total on an item class, 1 = best, measured on the modifier that grants life alone. 0 under its last tier.
function lifeTier(cls, value) {
  const t = tiers()[cls];
  const all = t ? (t.p['# to maximum life'] || []).concat(t.s['# to maximum life'] || []) : [];
  const plain = all.slice().sort((a, b) => b.t[0][2] - a.t[0][2])[0];
  return plain ? plain.t.findIndex((x) => value >= x[1]) + 1 : 0;
}
// Number of tiers of a line on an item class, 0 when the line is not in the table.
function tierCount(cls, tpl) {
  const t = tiers()[cls];
  return t ? Math.max(0, ...(t.p[tpl] || []).concat(t.s[tpl] || []).map((e) => e.t.length)) : 0;
}
// Best roll of any skill level line on an item class. Used for a skill level line that the table does not list
// for that class.
function topSkill(cls) {
  const t = tiers()[cls];
  if (!t) return 0;
  let top = 0;
  for (const side of ['p', 's']) for (const tpl of Object.keys(t[side])) if (/^# to level of all .*(skills?|skill gems)$/.test(tpl)) for (const e of t[side][tpl]) top = Math.max(top, e.t[0][2]);
  return top;
}
// The tier a roll falls in, 1 = best. 0 when the line is not in the table.
function tierOf(cls, tpl, value) {
  const t = tiers()[cls];
  if (!t) return 0;
  let best = 0;
  for (const side of ['p', 's']) {
    for (const e of t[side][tpl] || []) {
      for (let i = 0; i < e.t.length; i++) if (value >= e.t[i][1]) { if (!best || i + 1 < best) best = i + 1; break; }
    }
  }
  return best;
}

// ---------- weights ----------
// [pattern on the line template, weight, key, build type that uses the line]
// weight: 10 carries the price, 5 strong second line, 1.5 minor, 0 no trade value, null counted elsewhere (weapon DPS).
// A weight can differ by item group: { jewellery: 9, any: 6 }.
const A = 'attack';
const C = 'caster';
const M = 'minion';
const VALUE = [
  [/^# to level of all (melee|projectile|attack) skills$/, 10, 'skill', A],
  [/^# to level of all minion skills$/, 10, 'skill', M],
  [/^# to level of all trap skills$/, 10, 'skill', ''],
  [/^# to level of all .*(skills?|skill gems)$/, 10, 'skill', C],
  // Lines of one build that have a price of their own. Asks read 2026-12-28, the cheapest of each search:
  //   belts with Melee Splash for Minions: 10000 listings, from 49, 82 and 131 Exalted Orbs
  //   sceptres with +4 Minion Skills: from 5. With the Rage line 49, 49, 50. With Puppet Master effect of 20% 131, 163, 163
  //   rings with 125 mana and skill reservation efficiency: 114, 147, 212
  //   traps of 380 physical DPS: from 1. With the Freeze line 16, 49, 63. With the Impale line 5, 16, 16
  //   belts with Melee Splash and a bonus of one ring slot: 114, 114, 163. With a Purity skill: 82, 82, 82. With a Charm Slot:
  //   82, 114, 180
  //   body armour with 54 Spirit and 330 to 380 Energy Shield: 5 to 65. With spirit reservation efficiency 3700 to 7400
  //   amulets with +3 to one kind of skill, 30 Spirit and 100 Life: 4429 listings, 1850, 2590, 2960. With Skill Speed 11 listings,
  //   4810, 18500, 25900. A value of 10 for Skill Speed raised the error on ten such amulets, so it stays at 4
  //   two hand swords of 500 physical DPS: from 147. With fire penetration 229, with spirit reservation efficiency 212
  [/^minions' strikes have melee splash$/, 10, 'splash', ''],
  [/^allies in your presence regenerate # rage per second/, 10, 'rage', ''],
  [/^#% increased effect of puppet master$/, 10, 'puppet', ''],
  [/^#% increased reservation efficiency of skills$/, { jewellery: 10, any: 3 }, 'reserve', ''],
  [/^#% increased spirit reservation efficiency of skills$/, { armour: 10, weapon: 4, any: 3 }, 'reserve', ''],
  [/^freeze you inflict can be consumed # times before being removed$/, 8, 'freeze', ''],
  [/^#% surpassing chance to extract an additional impale$/, 5, 'impale', ''],
  [/^#% increased bonuses gained from (left|right) equipped ring$/, 6, 'ringslot', ''],
  [/^grants skill: purity of (fire|ice|lightning)$/, 5, 'purity', ''],
  [/^# charm slots?$/, 4, 'charm', ''],
  [/^hits with this weapon penetrate #% fire resistance$/, 4, 'pen', ''],
  // Lines read with and without the line, all other filters the same (2026-12-28). Third cheapest ask in Exalted Orbs, with and
  // without. Weight 10 from 80, 5 from 16, 3 under it:
  //   body armour of 450 Energy Shield, 900 Evasion, 1200 Armour (without: 1, 1, 1)   Heart of Ice 5920, 114, 147. Withering
  //     Presence 16, 16, 10. Corrupted Blood 5, 13, 10. Life as extra Energy Shield 10, 3, 3. Elemental Damage recouped 10 on Energy
  //     Shield. Evasion as elemental reduction 5 on Evasion. Armour Break 7 on Armour
  //   helmets of 250 Energy Shield (1)   Vampiric Shrine 16, Curse duration 16, Glory on Warcry 16
  //   gloves with flat physical damage and Accuracy (1)   Blind Effect 82, Culling Strike 82
  //   shields with Life and resistances (1)   Totems 3700, Cooldown Recovery 327, maximum Block chance 131
  //   foci of 200 Energy Shield (1)   Totems 82, Cooldown Recovery 370
  //   crossbows of 450 physical DPS (1)   Ice Fragments 4440, Merging Skills 163, Bleeding on the final bolt 98
  //   daggers of 250 physical DPS (16)   Engulf in Darkness 370, Corrupted Blood on Ambush 33
  //   bows of 300 physical DPS (16)   Repeat 114, Poison on Hit 163
  //   amulets with +3 to one kind of skill (82)   Darkness on Hit 3700 or more
  // With these weights the mean abs ln of figure / ask falls from 1.44 to 1.03 on the 844 listings of these 91 searches.
  [/^grants skill: (level # )?heart of ice$/, { armour: 10, any: 1 }, 'grants', ''],
  [/^grants skill: (level # )?withering presence$/, { armour: 5, any: 1 }, 'grants', ''],
  [/^(shrine buffs you gain become vampiric shrine buffs|curse skills have #% increased skill effect duration|skills generate # glory when you warcry)$/, { armour: 5, any: 1 }, 'helm', ''],
  [/^(corrupted blood cannot be inflicted on you|gain #% of maximum life as extra maximum energy shield|#% of elemental damage taken recouped as life|#% of evasion rating also grants elemental damage reduction|#% reduced armour break taken)$/, { armour: 3, any: 1 }, 'chest', ''],
  [/^(#% increased blind effect|critical strikes have culling strike)$/, { armour: 10, any: 1 }, 'glove', ''],
  [/^(# to maximum number of summoned totems|#% to maximum block chance)$/, { offhand: 10, any: 1 }, 'shield', ''],
  [/^#% increased cooldown recovery rate$/, { offhand: 10, any: 3 }, 'cooldown', ''],
  [/^(the final bolt of crossbow attacks inflicts bleeding on hit|trigger ice fragments when you hit a frozen enemy|#% chance to double projectiles of merging skills)$/, 10, 'bolt', ''],
  [/^(repeatable attacks have #% chance to repeat an additional time|always poison on hit with attacks|#% chance to poison on hit with attacks|trigger engulf in darkness on hit with chaos skills)$/, { weapon: 10, any: 3 }, 'hit', ''],
  [/^ambushing hits inflict corrupted blood equal to #% of damage$/, 3, 'hit', ''],
  [/^gain # darkness on hit with chaos skills$/, 10, 'hit', ''],
  // Lines that a build guide names as needed (data/build-demand.json, 2026-12-28). Their price is not read. This weight puts
  // them in the full search, where they leave first.
  [/^(immune to chill|cannot be frozen|strikes deal splash damage|physical spell hits inflict bleeding|your sand disks are vampiric)$/, 3, 'wanted', ''],
  [/^#% increased (effect of socketed augment items|exposure effect|curse magnitudes|ignite magnitude|skill effect duration|effect of archon buffs on you)$/, 3, 'wanted', ''],
  [/^#% increased magnitude of (ailments|poison|bleeding) you inflict$/, 3, 'wanted', ''],
  [/^(damaging ailments deal damage #% faster|#% of damage is taken from mana before life)$/, 3, 'wanted', ''],
  [/^(aura skills have #% increased magnitudes|# to limit for elemental skills|temporary minion skills have # to limit of minions summoned)$/, 3, 'wanted', ''],
  [/^minions have #% increased (critical hit chance|attack and cast speed)$/, 3, 'wanted', ''],
  [/^(companions deal #% increased damage|#% increased damage while your companion is in your presence)$/, 3, 'wanted', ''],
  [/^gain (#% of elemental damage as extra (fire|cold|lightning|chaos) damage)$/, 3, 'wanted', ''],
  [/^trigger (toxic pustule|blood pool|elemental discharge) /, 3, 'wanted', ''],
  // The other lines of the Bloodvials (2026-12-31). Without a weight here the price check left the crafted line out of its search.
  [/^trigger (accelerated growth|flesh chunks|skittering stone|impaling blade|blood nova) /, 3, 'wanted', ''],
  [/^spend an? (power|endurance) charge if able when you .* to trigger /, 3, 'wanted', ''],
  [/^grants skill: (level # )?(unleash|impurity|spellslinger|sigil of power|decompose)$/, 3, 'wanted', ''],
  [/^(warcries inflict blind|lunar blessing remains active in |walking calamity remains active in |inflict haunted for # seconds? on blinding)/, 3, 'wanted', ''],
  [/^(dazes on hit|ambushing hits are corrupting|#% chance to daze on hit|skills which can be boosted by elemental ground surfaces can\s+also be boosted by blood ground)$/, 3, 'wanted', ''],
  [/^enemies in your storms have -?#% to all elemental resistances$/, 3, 'wanted', ''],
  [/^pinned you inflict on rare or unique targets can be consumed /, 3, 'wanted', ''],
  [/^#% chance for skills to retain (#|\d+)% of glory on use$/, 3, 'wanted', ''],
  [/^#% to maximum quality$/, null, 'maxq', ''], // it raises the other lines, and their rolls already show it
  [/^# to spirit$/, { jewellery: 9, any: 6 }, 'spirit', ''],
  [/^#% increased spirit$/, 8, 'spirit%', ''],
  [/^# to maximum life$/, { weapon: 0, caster: 0, jewellery: 5.5, armour: 6, offhand: 5, any: 4 }, 'life', ''],
  [/^#% increased maximum life$/, 5, 'life%', ''],
  [/^#% to all elemental resistances$/, 3.5, 'allres', ''],
  [/^#% to (fire|cold|lightning) and chaos resistances$/, 3, 'res2', ''],
  [/^#% to (fire|cold|lightning) resistance$/, 2, 'res', ''],
  [/^#% to chaos resistance$/, 2, 'chaos', ''],
  [/^#% to (all )?maximum .*resistances?$/, 6, 'maxres', ''],
  [/^#% increased movement speed$/, 10, 'move', ''],
  // Rarity: wanted on every slot that rolls it. Ritualist (19% of the top 1000 characters, 2026-12-22) wears three
  // rings with 25% more effect. Rings with implicit, prefix and suffix rarity were listed at 100 Divine in 0.5.
  [/^#% increased rarity of items found$/, { jewellery: 6, any: 5 }, 'rarity', ''],
  [/^#% increased attack speed$/, { weapon: null, any: 6 }, 'aspd', A],
  [/^#% increased physical damage$/, { weapon: null, any: 1.5 }, 'phys%', A],
  [/^adds # to # (physical|fire|cold|lightning|chaos) damage$/, { weapon: null, any: 1.5 }, 'adds', A],
  [/^adds # to # (physical|fire|cold|lightning|chaos) damage to attacks$/, 7, 'addsatk', A],
  [/^#% increased elemental damage with attacks$/, 3, 'eleatk', A],
  [/^#% increased cast speed$/, 6, 'cast', C],
  [/^#% (increased|more) spell damage$/, { caster: 8, offhand: 8, any: 4 }, 'spell', C],
  [/^gain #% of damage as extra (fire|cold|lightning|chaos|physical) damage$/, 8, 'extra', ''],
  [/^#% increased (fire|cold|lightning|chaos|elemental|spell physical) damage$/, { caster: 6, offhand: 5, any: 4 }, 'ele%', ''],
  [/^#% increased critical hit chance for spells$/, 4, 'crit', C],
  [/^#% increased critical hit chance for attacks$/, 4, 'crit', A],
  [/^#% increased critical damage bonus for attack damage$/, 5, 'critdmg', A],
  [/^#% increased critical hit chance$/, 4, 'crit', ''],
  [/^#% increased critical (spell )?damage bonus$/, 5, 'critdmg', ''],
  [/^#% to critical hit chance$/, 4, 'crit', ''],
  [/^#% to critical damage bonus$/, 5, 'critdmg', ''],
  [/^damage penetrates #% (fire|cold|lightning) resistance$/, 3, 'pen', ''],
  [/^# to maximum energy shield$/, { armour: 6, offhand: 6, any: 3 }, 'es', 'es'],
  [/^#% increased (maximum )?energy shield$/, { armour: 6, offhand: 6, any: 3 }, 'es%', 'es'],
  [/^#% increased (armour|evasion rating|armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)$/, { armour: 5, offhand: 5, any: 0.5 }, 'def%', ''],
  [/^# to (armour|evasion rating)$/, { armour: 5, offhand: 5, any: 0.5 }, 'def', ''],
  [/^#% increased (armour|evasion rating|energy shield) from equipped body armour$/, 3, 'bodydef', ''],
  [/^#% increased global armour, evasion and energy shield$/, 3, 'bodydef', ''],
  [/^#% of armour also applies to elemental damage$/, { armour: 4, any: 1 }, 'armele', ''],
  [/^#% (increased|to) block chance$/, { offhand: 8, any: 2 }, 'block', ''],
  [/^# to (strength|dexterity|intelligence)$/, { weapon: null, any: 1.5 }, 'attr', ''],
  [/^# to all attributes$/, 2.5, 'allattr', ''],
  [/^# to maximum mana$/, { caster: 3, offhand: 3, jewellery: 3, any: 1 }, 'mana', ''],
  [/^#% increased maximum mana$/, { caster: 3, offhand: 3, any: 1 }, 'mana%', ''],
  [/^#% increased mana regeneration rate$/, { caster: 2, offhand: 2, any: 0.5 }, 'manaregen', ''],
  [/^# to accuracy rating$/, { weapon: 1, any: 1.5 }, 'acc', A],
  [/^bow attacks fire # additional arrows?$/, 10, 'arrow', A],
  [/^bow attacks have #% surpassing chance to fire an additional projectile$/, 10, 'arrow', A],
  [/^#% increased damage with bow skills$/, { quiver: 7, any: 1 }, 'bowdmg', A], // priceCheck.js RULES has the measurement
  [/^#% increased projectile speed$/, { quiver: 2, any: 1 }, 'projspeed', A],
  [/^#% increased skill speed$/, 4, 'skillspeed', ''],
  [/^minions (deal|have) #% increased (damage|maximum life)$/, 6, 'minion', M],
  [/^allies in your presence deal #% increased damage$/, 7, 'allies', ''],
  [/^# life regeneration per second$/, 1, 'liferegen', ''],
  [/^# to stun threshold$/, 1, 'stun', ''],
  // Light Radius is the second line of a hybrid modifier (with Accuracy Rating or Mana Regeneration Rate). It takes
  // no slot of its own. On rings and amulets it is wanted: Radiance (Radiant Grief Ritualist) scales its area and
  // ignite with Light Radius, and the build's rings carry fire damage, life, resistances and Light Radius.
  [/light radius/, { jewellery: 4, any: null }, 'light', ''],
  // Thorns Ritualist: tier 1 thorns on the belt and shield, tier 2 or better on the body armour.
  [/thorns/, { jewellery: 3, offhand: 3, armour: 3, any: 0 }, 'thorns', ''],
  [/attribute requirements|per enemy killed|per enemy hit|stun buildup/, 0, 'none', ''],
  // Physical damage leeched as mana or life: one roll on a ring or gloves is asked for by most attack build guides.
  [/leech/, 2.5, 'leech', A]
];
function valueRule(tpl, group) {
  for (const [re, w, key, arch] of VALUE) {
    if (!re.test(tpl)) continue;
    const weight = w == null || typeof w === 'number' ? w : (group in w ? w[group] : w.any);
    return { w: weight, key, arch };
  }
  return { w: group === 'jewel' ? 3 : 1, key: 'other', arch: '' };
}
// Jewel lines. The table above rates lines of full size, and most jewel lines are not in it. The classes come from
// crafting guides and modifier lists read 2026-12-23 (one of the guides is from an older patch):
//   5 first line of a build, 3 strong second line, 2 damage with one weapon type, 1.5 minor, 1 not named by any
//   source, 0.5 named as filler.
// No price sample backs them: the one jewel group on file has nine listings. They are used in the comparison only.
// The search (priceCheck.weigh) reads valueRule and is not affected.
const JEWEL = [
  [/^#% increased attack speed$/, 5, 'aspd', A],
  [/^#% increased critical damage bonus$/, 5, 'critdmg', ''],
  [/^#% increased maximum energy shield$/, 5, 'es%', 'es'],
  [/^minions deal #% increased damage$/, 5, 'minion', M],
  [/^#% increased (effect of (small|notable) passive skills in radius)$/, 5, 'radius', ''],
  [/^#% increased cast speed$/, 3, 'cast', C],
  [/^#% increased movement speed$/, 3, 'move', ''],
  [/^#% increased (attack|melee|projectile|global physical) damage$/, 3, 'dmg', A],
  [/^#% increased (fire|cold|lightning|elemental) damage$/, 3, 'ele%', ''],
  [/^#% (increased|more) spell damage$/, 3, 'spell', C],
  [/^damage penetrates #% (fire|cold|lightning) resistance$/, 3, 'pen', ''],
  [/^#% increased magnitude of shock you inflict$/, 3, 'shock', ''],
  [/^#% increased bonuses gained from equipped quiver$/, 3, 'quiver', A],
  [/^#% increased area of effect$/, 3, 'area', ''],
  [/^minions have #% increased (attack and cast speed|critical damage bonus)$/, 3, 'minion2', M],
  [/^recover #% of maximum (life|mana) on kill$/, 3, 'onkill', ''],
  [/^#% to maximum (fire|cold|lightning) resistance$/, 3, 'maxres', ''],
  [/^gain # rage on melee hit$/, 3, 'rage', A],
  [/^#% increased damage with (bows|crossbows|spears|quarterstaves|maces|swords|daggers)$/, 2, 'wpndmg', A],
  [/^#% increased (armour|evasion rating)$/, 1.5, 'def%', ''],
  [/^#% increased skill effect duration$/, 1.5, 'duration', ''],
  [/^minions have #% to all elemental resistances$/, 1.5, 'minionres', M],
  [/^#% increased (accuracy rating( with bows)?|freeze buildup|area of effect of curses|chaos damage)$/, 0.5, 'filler', '']
];
function lineRule(tpl, group) {
  if (group !== 'jewel') return valueRule(tpl, group);
  const name = tpl.replace(RADIUS, '');
  for (const [re, w, key, arch] of JEWEL) if (re.test(name)) return { w, key, arch };
  return { w: 1, key: 'other', arch: '' };
}
const BUILDS = new Set([A, C, M]);
// A number inside a line keeps its percent sign before "of" and "to": "Gain % of Damage as Extra Fire Damage".
const lineName = (text) => String(text).replace(/([a-z] )[+-]?\d+(?:\.\d+)?% (of|to) /gi, '$1% $2 ').replace(/[+-]?\d+(\.\d+)?%?/g, '').replace(/\s+/g, ' ').replace(/^ ?(to|of|increased|adds to) /i, '').trim();
// Names of the keys that cover several lines, for the comparison with other listings.
const FAMILY = {
  skill: 'skill levels', res: 'single elemental resistances', res2: 'paired resistances', attr: 'attributes', addsatk: 'added damage to Attacks',
  adds: 'added damage', 'ele%': 'increased elemental damage', 'def%': 'increased defences', def: 'added defences', bodydef: 'defences from body armour',
  es: 'Energy Shield', 'es%': 'Energy Shield', crit: 'critical hit chance', critdmg: 'critical damage', minion: 'minion lines', other: 'other lines',
  dmg: 'attack damage', wpndmg: 'damage with one weapon type', minion2: 'minion speed and critical damage', filler: 'filler lines'
};

// lines: [{ tpl, text, value, tier }], explicit lines only, templates in the normal form of priceCheck.readLine.
// Returns { x, w, parts, arch }: x[key] is the summed roll value of a key, w[key] its weight, parts one entry per
// line, arch the item's build type ('' when its lines do not name one).
function mergeLines(lines) {
  const out = [];
  for (const l of lines || []) {
    const same = out.find((x) => x.tpl === l.tpl);
    if (same) { same.value += l.value; same.parts = (same.parts || 1) + 1; if (l.tier && (!same.tier || l.tier < same.tier)) same.tier = l.tier; }
    else out.push(Object.assign({}, l));
  }
  return out;
}
// Prefix and suffix families that carry a line on an item class.
function families(cls, tpl) {
  const t = tiers()[cls];
  if (!t) return 1;
  return Math.max(1, ['p', 's'].filter((side) => (t[side][tpl] || []).length).length);
}
function rate(lines, cls, group) {
  // The trade site shows two modifiers with the same text as one line with the sum. The item's own lines are
  // merged the same way, so both sides are rated alike. Such a line can reach the top roll of each family.
  const rows = mergeLines(lines).map((l) => Object.assign({}, l, lineRule(l.tpl, group)));
  // Build type: skill level lines decide it. Without them, the lines of weight 6 or more do.
  const one = (rs) => { const set = new Set(rs.filter((r) => BUILDS.has(r.arch)).map((r) => r.arch)); return set.size === 1 ? [...set][0] : ''; };
  let arch = one(rows.filter((r) => r.key === 'skill')) || one(rows.filter((r) => r.w >= 6));
  if (!arch && (group === 'weapon' || group === 'quiver')) arch = A;
  const x = {};
  const w = {};
  const parts = [];
  for (const r of rows) {
    const name = lineName(r.text);
    if (r.w == null) { parts.push({ key: r.key, tpl: r.tpl, name, x: 0, neutral: true }); continue; }
    const other = arch && ((BUILDS.has(r.arch) && r.arch !== arch) || (r.arch === 'es' && arch === A && group === 'jewellery'));
    if (other || r.w === 0) {
      x.junk = (x.junk || 0) + 1;
      parts.push({ key: 'junk', tpl: r.tpl, name, x: 1, junk: true, other: !!other });
      continue;
    }
    const top = topRoll(cls, r.tpl) || (r.key === 'skill' ? topSkill(cls) : 0);
    const f = top > 0 ? Math.min(1.3 * families(cls, r.tpl), r.value / top) : r.tier ? TIER_FRACTION[Math.min(r.tier, 5) - 1] : 0.6;
    const g = Math.pow(Math.max(0, f), GAMMA);
    x[r.key] = (x[r.key] || 0) + g;
    w[r.key] = r.w;
    parts.push({ key: r.key, tpl: r.tpl, name, x: g, f });
  }
  return { x, w, parts, arch };
}

// ---------- the item against its listings ----------
const DEFENCES = new Set(['def', 'def%', 'es', 'es%']);
// skip: keys that are counted in another way.
const points = (r, group, skip) => Object.keys(r.x).reduce((s, k) => s + (skip && skip.has(k) ? 0 : (k === 'junk' ? junkOf(group) : r.w[k] || 0) * r.x[k]), 0);
// ln(defence of a listing / defence of the item), the mean over the defence types of the item. One type counts 4 times at most.
function defenceStep(own, their) {
  const keys = Object.keys(own).filter((k) => own[k] > 0);
  if (!keys.length) return 0;
  return keys.reduce((s, k) => s + clamp(Math.log(Math.max(1, their[k] || 0) / own[k]), -Math.log(4), Math.log(4)), 0) / keys.length;
}
const totalCounts = (item) => /^(armour|offhand)$/.test(item.group) && item.cls !== 'Body Armours' && hasDefence(item.def);
const hasDefence = (d) => !!d && Object.keys(d).some((k) => d[k] > 0);
// A listing that is as good as the item or better in everything that sets the price: at least the item's DPS and defence, its rune
// sockets, and every lead line at the item's roll or higher. A skill level line counts for the same skills only. r: a row of
// compareRows. defs: the defence totals of the listing.
function noWorse(item, own, r, defs) {
  const least = 1 - ROLL;
  if (r.d < -SLIGHT || (r.corrupted && !item.corrupted) || r.sockets < (item.sockets || 0)) return false;
  if (item.dps > 0 && r.dps < item.dps * least) return false;
  if (defs && Object.keys(item.def).some((k) => item.def[k] > 0 && !((defs[k] || 0) >= item.def[k] * least))) return false;
  const enough = Math.pow(least, GAMMA);
  for (const k of Object.keys(own.x)) {
    if (k === 'junk' || (defs && DEFENCES.has(k)) || (own.w[k] || 0) * own.x[k] < LEAD) continue;
    if ((r.x[k] || 0) < own.x[k] * enough) return false;
    if (k === 'skill' && own.parts.some((q) => q.key === k && !r.parts.some((z) => z.key === k && z.tpl === q.tpl && z.x >= q.x * enough))) return false;
  }
  return true;
}
const dpsSlope = (item) => (/^(Bows|Crossbows)$/.test(item.cls || '') && item.pdps >= BOW_FROM ? BOW_K : DPS_K);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// The listings of a group compared with the item, for any number of listings. Cheapest first, one per seller, without
// the copied item's own listing.
// item: { cls, group, lines, dps, runes, pdps, def, premium, sockets, corrupted }. runes: true when dps leaves out a bonus of runes. def: { ar, ev, es }, the defence totals of armour and
// off-hands. premium: true for a ring or amulet with an implicit that carries price.
// listings: [{ ex, hours, lines, dps, def, premium, sockets, corrupted, seller, id, amount, currency }], any order. ex: the ask
// in Exalted Orbs. id, amount and currency are passed through. premium missing: the listing counts like the item.
// opt: { beta, dpsK }, see appraise.
// Returns null when the item has no lines and no DPS. Otherwise { rows, ownAt, own, weapon, byDef, beta, dpsK }.
// row: { id, ex, adj, d, better, hours, seller, amount, currency, ... }. d: ln(value of the listing / value of the item).
// better: the listing is as good as the item or better in every lead line, see noWorse.
// adj: the ask adjusted to the item. An ask rises by a factor of 2 at most (NEAR) and falls by 1.35 at most (DOWN).
// src/sellPrice.js reads these rows.
// Back-test 2026-12-28: a limit of 1.35 downward takes the day price of a ring from 0.45 to 0.56 of the price paid and of
// gloves from 0.58 to 0.61. The other seven purchases do not change. A limit of 1.35 in both directions takes a sword from
// 0.86 to 0.58.
function compareRows(item, listings, opt) {
  opt = opt || {};
  if (!item || !item.lines || (!item.lines.length && !item.dps)) return null;
  const own = rate(item.lines, item.cls, item.group);
  const some = (listings || []).filter((l) => l.ex > 0 && l.lines);
  const byDef = totalCounts(item) && some.length > 0 && some.every((l) => hasDefence(l.def));
  const skip = byDef ? DEFENCES : null;
  own.pts = points(own, item.group, skip);
  const sig = (lines) => lines.map((l) => l.tpl + '=' + Math.round(l.value * 10) / 10).sort().join('|');
  const mine = sig(item.lines);
  let ownAt = null;
  const seen = new Set();
  const rows = [];
  for (const l of (listings || []).slice().sort((a, b) => a.ex - b.ex)) {
    if (!(l.ex > 0) || !l.lines) continue;
    // The copied item's own listing: the same lines with the same rolls. Items with few lines can match by chance,
    // so the test needs four lines, and only the first match is left out.
    if (ownAt == null && item.lines.length >= 4 && sig(l.lines) === mine) { ownAt = l.ex; continue; }
    if (l.seller) { if (seen.has(l.seller)) continue; seen.add(l.seller); }   // one listing per seller, the cheapest
    const r = rate(l.lines, item.cls, item.group);
    rows.push({ id: l.id || '', ex: l.ex, y: Math.log(l.ex), hours: l.hours, seller: l.seller || '', amount: l.amount, currency: l.currency, dps: l.dps || 0, sockets: l.sockets || 0, corrupted: !!l.corrupted, def: byDef ? defenceStep(item.def, l.def) : 0, defs: byDef ? l.def : null, x: r.x, w: r.w, parts: r.parts, premium: l.premium, pts: points(r, item.group, skip) });
  }
  const weapon = /^(weapon|caster)$/.test(item.group) && item.dps > 0 && rows.every((r) => r.dps > 0);
  const fixed = (r) => SOCKET * (r.sockets || 0) + CORRUPT * (r.corrupted ? 1 : 0) + baseStep(item) * ((r.premium == null ? item.premium : r.premium) ? 1 : 0);
  const beta = opt.beta > 0 ? opt.beta : BETA;
  const dpsK = weapon ? (opt.dpsK > 0 ? opt.dpsK : dpsSlope(item)) : 0;
  const worth = (pts, dps, r) => beta * pts + (weapon ? dpsK * Math.log(dps) : 0) + fixed(r);
  const v0 = worth(own.pts, item.dps, item);
  for (const r of rows) {
    r.d = worth(r.pts, r.dps, r) + DEF_K * r.def - v0;
    r.better = noWorse(item, own, r, r.defs);
    r.a = r.y - clamp(r.d, -NEAR, DOWN);
    r.adj = Math.exp(r.a);
  }
  return { rows, ownAt, own, weapon, byDef, beta, dpsK };
}

// The slow sale level of an item: the price of the 4th cheapest comparable ask, with its limits.
// item, listings: see compareRows.
// opt: { floor, ceil, exact, money, beta, dpsK }. floor: the group price in Exalted Orbs before this adjustment.
// ceil: the cheapest ask of a listing that matches every searched modifier, when the group is a wider one.
// money(ex): a price in words. beta, dpsK: replace the defaults (tests).
// Returns null when fewer than 5 sellers remain. Otherwise
// { price, more, range, level, sellers, read, stronger, similar, weaker, ownAt, lines, rows }. rows: see compareRows.
function appraise(item, listings, opt) {
  opt = opt || {};
  const money = opt.money || ((v) => Math.round(v) + ' Ex');
  const c = compareRows(item, listings, opt);
  if (!c || c.rows.length < 5) return null;
  const { rows, ownAt, own, weapon, byDef, beta } = c;
  const k = c.dpsK;

  // Level: the ten cheapest sellers, each ask adjusted to the item. Two lowest left out, middle of the next three.
  const ten = rows.slice(0, TEN);
  const adj = ten.map((r) => r.a).sort((p, q) => p - q);
  const level = Math.exp(adj[Math.min(3, adj.length - 2)]);
  let price = level;

  // Caps. A buyer takes a cheaper listing that is as good or better, so the second cheapest of them is a cap. A
  // single cheap listing is passed over: it is bought first. One of them that has stood a day has not sold at its
  // price, so that price is a cap too.
  const good = rows.filter((r) => r.d >= -SAME);
  const staleGood = good.filter((r) => r.hours != null && r.hours >= OLD_HOURS);
  const caps = [];
  if (good.length >= 2) caps.push({ ex: good[1].ex, why: 'Two listings as good or better ask ' + money(good[1].ex) + ' or less' });
  if (staleGood.length) caps.push({ ex: staleGood[0].ex, why: 'A listing as good or better has stood unsold for over a day at ' + money(staleGood[0].ex) });
  caps.sort((p, q) => p.ex - q.ex);
  let capped = '';
  if (caps.length && caps[0].ex * (1 - UNDER) < price) { price = caps[0].ex * (1 - UNDER); capped = caps[0].why; }
  const more = !good.length; // no listing read is as good: the figure is extended from weaker listings
  const floor = opt.floor > 0 ? opt.floor : ten[Math.min(3, ten.length - 1)].ex;
  let bounded = '';
  // A figure under the group price is set to the group price: the item meets every searched filter.
  // opt.exact: the listings carry every searched modifier. A cap under the group price then comes first, and the
  // figure is the cap. Read 2026-12-24 on gloves: nine listings, all stronger, from 313 and 375 Ex; the group price
  // of 1506 Ex was shown for an item listed at 200 Ex. In a wider group the listings lack a searched line, so the
  // group price stays the lower bound there.
  // The Floor line is shown when the gap is 20% or more.
  // A wider group whose sellers are stronger on the other lines: the group price is no lower bound, and the
  // adjusted level is the figure. Read 2026-12-27 on an amulet with +3 melee skills: ten sellers of the wider
  // group, all stronger, asked 40 Divine and up. The figure was held at 54 Divine. The amulet was bought at 28.
  const strongN = rows.filter((r) => r.d > SAME).length;
  const outclassed = !opt.exact && strongN >= rows.length * STRONG_SHARE;
  let floored = false;
  let dropped = ''; // a cap under the group price that the figure does not use
  const capAt = opt.exact && caps.length ? caps[0].ex * (1 - UNDER) : Infinity;
  if (capAt < floor * BOUND[0]) { price = capAt; capped = caps[0].why; }
  else if (price < floor * BOUND[0] && outclassed) bounded = 'stronger';
  else if (price < floor * BOUND[0]) { bounded = price < floor * BOUND[0] * 0.8 ? 'low' : ''; price = floor * BOUND[0]; dropped = capped; capped = ''; floored = true; }
  if (price > floor * BOUND[1]) { price = floor * BOUND[1]; bounded = 'high'; }
  if (opt.ceil > 0 && price > opt.ceil) { price = Math.max(floor, opt.ceil); bounded = 'ceil'; }

  // ----- lines for the window -----
  const stronger = rows.filter((r) => r.d > SAME).length;
  const weaker = rows.filter((r) => r.d < -SAME).length;
  const pct = (v) => (v >= 0 ? '+' : '-') + Math.abs(Math.round((Math.exp(v) - 1) * 100)) + '%';
  const names = {};
  for (const src of [own.parts].concat(rows.map((r) => r.parts))) for (const q of src) if (!q.junk && !(q.key in names)) names[q.key] = q.name;
  // Every line starts with a short label. The price window draws the label and the text in two columns.
  const lines = [];
  lines.push('Compared: ' + rows.length + ' sellers. ' + stronger + ' stronger, ' + (rows.length - stronger - weaker) + ' similar, ' + weaker + ' weaker.');
  // What carries the price: each useful line's share of the item's points.
  const useful = own.parts.filter((q) => !q.junk && !q.neutral && (own.w[q.key] || 0) * q.x > 0).map((q) => ({ name: q.name, pts: own.w[q.key] * q.x })).sort((p, q) => q.pts - p.pts);
  const sum = useful.reduce((s, q) => s + q.pts, 0);
  // A weapon's damage lines are inside its DPS, so only its other strong lines are named, without a share.
  const carry = weapon ? ['DPS ' + Math.round(item.dps) + (item.runes ? ' without runes' : '')].concat(useful.filter((q) => q.pts >= 3).slice(0, 3).map((q) => q.name))
    : useful.slice(0, 4).map((q) => q.name + ' ' + Math.round(q.pts / sum * 100) + '%');
  if (carry.length) lines.push('Carries: ' + carry.join(', ') + '.');
  // What subtracts and adds, against the listings that set the level.
  const avg = (f) => ten.reduce((s, r) => s + f(r), 0) / ten.length;
  const gaps = [];
  for (const key of new Set(Object.keys(own.x).concat(...ten.map((r) => Object.keys(r.x))))) {
    if (key === 'junk' || (byDef && DEFENCES.has(key))) continue;
    const wk = own.w[key] != null ? own.w[key] : (ten.find((r) => r.w[key] != null) || { w: {} }).w[key] || 0;
    gaps.push({ name: FAMILY[key] || names[key] || key, v: beta * wk * ((own.x[key] || 0) - avg((r) => r.x[key] || 0)) });
  }
  if (byDef) gaps.push({ name: 'total defence', v: -DEF_K * avg((r) => r.def) });
  if (weapon) gaps.push({ name: 'DPS', v: k * (Math.log(item.dps) - avg((r) => Math.log(r.dps))) });
  gaps.push({ name: 'rune sockets', v: SOCKET * ((item.sockets || 0) - avg((r) => r.sockets)) });
  gaps.push({ name: 'base implicit', v: baseStep(item) * ((item.premium ? 1 : 0) - avg((r) => ((r.premium == null ? item.premium : r.premium) ? 1 : 0))) });
  gaps.push({ name: 'corrupted state', v: CORRUPT * ((item.corrupted ? 1 : 0) - avg((r) => (r.corrupted ? 1 : 0))) });
  const real = gaps.filter((g) => Math.abs(g.v) >= 0.03).sort((p, q) => p.v - q.v);
  const show = (list) => list.map((g) => g.name + ' ' + pct(g.v)).join(', ');
  const minus = real.filter((g) => g.v < 0).slice(0, 3);
  const plus = real.filter((g) => g.v > 0).slice(-3).reverse();
  const against = ' Against the ' + ten.length + ' cheapest sellers.';
  if (minus.length) lines.push('Subtracts: ' + show(minus) + '.' + against);
  if (plus.length) lines.push('Adds: ' + show(plus) + '.' + (minus.length ? '' : against));
  const junk = own.parts.filter((q) => q.junk);
  if (junk.length && beta > 0) lines.push('No use: ' + junk.map((q) => q.name).join(', ') + '. ' + pct(beta * junkOf(item.group) * junk.length) + ' against a listing without ' + (junk.length === 1 ? 'it' : 'them') + '.');
  // The figure of this file is the slow sale level. The day price of the card comes from src/sellPrice.js.
  if (capped) lines.push('Cap: ' + capped + '. It caps the slow sale level.');
  if (bounded === 'low' || dropped) lines.push('Floor: the slow sale level stays at the group price of ' + money(floor) + '. The item meets every searched filter.' + (dropped ? ' ' + dropped + '.' : ''));
  else if (bounded === 'stronger') lines.push('Sellers: ' + strongN + ' of the ' + rows.length + ' sellers read are stronger than this item. The slow sale level is under the group price of ' + money(floor) + '.');
  else if (bounded === 'ceil') lines.push('Limit: a listing with every searched modifier asks ' + money(opt.ceil) + '. It caps the slow sale level.');
  else if (bounded) lines.push('Limit: the slow sale level stays within ' + BOUND[1] + ' times the group price of ' + money(floor) + '.' + (good.length >= 2 ? ' The second cheapest listing as good or better asks ' + money(good[1].ex) + '.' : ''));
  const lo = Math.exp(adj[Math.min(1, adj.length - 1)]);
  const hi = Math.exp(adj[Math.min(6, adj.length - 1)]);
  // The adjusted asks are shown when they set the figure. A figure held at the group price does not come from them.
  if (!floored) lines.push('Range: ' + money(lo) + ' to ' + money(hi) + ', the adjusted asks of the cheapest sellers.');
  const history = historyLine(rows, price, money, 'the slow sale level');
  if (history) lines.push(history);
  if (ownAt != null) lines.push('Own listing: ' + money(ownAt) + '. It is in this group and is left out.');
  // asks: every adjusted ask of the ten cheapest sellers, rising.
  return { price, more, bounded, range: [lo, hi], asks: adj.map((a) => Math.exp(a)), level, sellers: rows.length, read: listings.length, stronger, weaker, similar: rows.length - stronger - weaker, ownAt, lines, rows };
}

// Listing history: ages of the listings read. rows: rising asks. price, what: the figure that the count is made against
// and its name. '' when no age is known.
function historyLine(rows, price, money, what) {
  const dated = rows.filter((r) => r.hours != null);
  const old = dated.filter((r) => r.hours >= OLD_HOURS);
  if (!dated.length) return '';
  const under = old.filter((r) => r.ex <= price * 1.001).length;
  return 'History: ' + (dated.length - old.length) + ' listed under a day, ' + old.length + ' over a day.' +
    (under ? ' ' + under + ' unsold for over a day at ' + what + ' or less.' : old.length ? ' Unsold for over a day: from ' + money(old[0].ex) + '.' : '');
}

const sameTypes = (a, b) => !Object.keys(Object.assign({}, a, b)).some((k) => (a[k] > 0) !== (b[k] > 0));
// Value difference of one listing to the item, in ln(price): above SAME the listing is stronger, below -SAME weaker.
// The defence totals count between items of the same defence types. Read 2026-12-28 on 1032 pairs of 19 searches with two
// types: the ask did not follow the step (slope 0.003).
function gap(item, l) {
  if (!item || !item.lines || !l || !l.lines) return null;
  const a = rate(item.lines, item.cls, item.group);
  const b = rate(l.lines, item.cls, item.group);
  const weapon = /^(weapon|caster)$/.test(item.group) && item.dps > 0 && l.dps > 0;
  const fixed = (r) => SOCKET * (r.sockets || 0) + CORRUPT * (r.corrupted ? 1 : 0) + baseStep(item) * ((r.premium == null ? item.premium : r.premium) ? 1 : 0);
  const byDef = totalCounts(item) && hasDefence(l.def);
  const skip = byDef ? DEFENCES : null;
  return BETA * (points(b, item.group, skip) - points(a, item.group, skip)) + (byDef && sameTypes(item.def, l.def) ? DEF_K * defenceStep(item.def, l.def) : 0) + (weapon ? dpsSlope(item) * (Math.log(l.dps) - Math.log(item.dps)) : 0) + fixed(l) - fixed(item);
}

module.exports = { RADIUS, lifeTier, tierCount, appraise, compareRows, historyLine, gap, SAME, mergeLines, rate, valueRule, lineRule, topRoll, tierOf, lineName, BETA, GAMMA, JUNK, JUNK_JEWELLERY, NEAR, DOWN, PREMIUM, DPS_K, DEF_K, SOCKET, CORRUPT, TEN, UNDER, OLD_HOURS, BOUND };
