'use strict';
// The item text parser (src/itemText.js) and its wrapper in src/engine.js. Run: node scripts/test-item-text.js
// The item texts are copies from the game. The flavour text of unique items is replaced.
const path = require('path');
const it = require(path.join(__dirname, '..', 'src', 'itemText'));
const eng = require(path.join(__dirname, '..', 'src', 'engine'));
const gp = require(path.join(__dirname, '..', 'src', 'gearPlan'));
let passed = 0, failed = 0;
const ok = (c, name) => { if (c) passed++; else { failed++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a) + ' against ' + JSON.stringify(b));

const T = {};
T.RAGE = `Item Class: Amulets
Rarity: Rare
Rage Beads
Bloodstone Amulet
--------
Quality (Attack Modifiers): +34% (augmented)
--------
Requires: Level 60
--------
Item Level: 79
--------
{ Implicit Modifier — Life }
+30(30-40) to maximum Life
--------
{ Fractured Crafted Prefix Modifier "Breachlord's" (Tier: 1) }
+20% to Maximum Quality — Unscalable Value
{ Prefix Modifier "Dauntless" (Tier: 3) — Energy Shield }
33(33-38)% increased maximum Energy Shield
{ Prefix Modifier "Rotund" (Tier: 3) — Life }
+109(100-119) to maximum Life
{ Fractured Suffix Modifier "of the Jaguar" (Tier: 2) — Attribute }
+29(28-30) to Dexterity
{ Suffix Modifier "of Battle" (Tier: 1) — Attack — 34% Increased }
+3 to Level of all Melee Skills
{ Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+32(31-35)% to Fire Resistance
--------
Fractured Item`;
T.KNUCKLE = `Item Class: Rings
Rarity: Rare
Soul Knuckle
Sapphire Ring
--------
Quality (Life Modifiers): +20% (augmented)
--------
Requires: Level 63
--------
Item Level: 81
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+30(20-30)% to Cold Resistance
--------
{ Prefix Modifier "Virile" (Tier: 1) — Life — 20% Increased }
+139(120-139) to maximum Life
{ Prefix Modifier "Tempered" (Tier: 2) — Damage, Physical, Attack }
Adds 13(10-15) to 25(18-26) Physical Damage to Attacks
{ Prefix Modifier "Malignant" (Tier: 2) — Damage, Chaos }
34(29-34)% increased Chaos Damage
{ Suffix Modifier "of the Ice" (Tier: 2) — Elemental, Cold, Resistance }
+39(36-40)% to Cold Resistance
{ Desecrated Suffix Modifier "of Nirvana" (Tier: 1) — Mana }
60(60-69)% increased Mana Regeneration Rate
{ Crafted Suffix Modifier "of Expulsion" (Tier: 3) — Chaos, Resistance }
+18(16-19)% to Chaos Resistance`;
T.HONOUR = `Item Class: Rings
Rarity: Rare
Honour Loop
Ruby Ring
--------
Requires: Level 52
--------
Item Level: 81
--------
{ Implicit Modifier — Elemental, Fire, Resistance }
+20(20-30)% to Fire Resistance
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 10(7-11) to 20(14-20) Physical Damage to Attacks
{ Prefix Modifier "Sparking" (Tier: 5) — Damage, Elemental, Lightning, Attack }
Adds 1 to 32(28-32) Lightning damage to Attacks
{ Prefix Modifier "Virile" (Tier: 1) — Life }
+129(120-139) to maximum Life
{ Suffix Modifier "of the Tempest" (Tier: 4) — Elemental, Lightning, Resistance }
+27(26-30)% to Lightning Resistance
{ Suffix Modifier "of the Savant" (Tier: 2) — Attribute }
+29(28-30) to Intelligence
{ Desecrated Suffix Modifier "of Kurgal" (Tier: 1) — Elemental, Cold, Chaos, Resistance }
+13(13-17)% to Cold and Chaos Resistances`;
T.SPARK = `Item Class: Boots
Rarity: Rare
Pandemonium Spark
Fortress Sabatons
--------
Quality: +20% (augmented)
Armour: 286 (augmented)
Evasion Rating: 260 (augmented)
--------
Requires: Level 75
--------
Sockets: S 
--------
Item Level: 82
--------
+12 to Intelligence (rune)
--------
Grants Skill: Level 18 Decompose
--------
{ Prefix Modifier "Virile" (Tier: 2) — Life }
+139(120-139) to maximum Life
{ Prefix Modifier "Hellion's" (Tier: 1) — Speed }
35% increased Movement Speed
{ Desecrated Prefix Modifier "Gladiator's" (Tier: 4) — Armour, Evasion }
62(56-67)% increased Armour and Evasion
{ Fractured Suffix Modifier "of Blood" (Tier: 1) }
Grants Skill: Decompose — Unscalable Value
{ Suffix Modifier "of the Walrus" (Tier: 4) — Elemental, Cold, Resistance }
+26(26-30)% to Cold Resistance
{ Suffix Modifier "of the Lightning" (Tier: 2) — Elemental, Lightning, Resistance }
+36(36-40)% to Lightning Resistance
--------
Fractured Item`;
T.SEVER_NOTE = `Item Class: Two Hand Swords
Rarity: Rare
Phoenix Sever
Lithe Blade
--------
Quality: +20% (augmented)
Physical Damage: 331-603 (augmented)
Cold Damage: 110-173 (cold)
Critical Hit Chance: 5.00%
Attacks per Second: 1.65 (augmented)
--------
Requires: Level 72
--------
Sockets: S S S 
--------
Item Level: 82
--------
54% increased Physical Damage (rune)
--------
{ Prefix Modifier "Crystalising" (Tier: 1) — Damage, Elemental, Cold, Attack }
Adds 110(102-114) to 173(154-173) Cold Damage
{ Prefix Modifier "Bloodthirsty" (Tier: 4) — Damage, Physical, Attack }
125(110-134)% increased Physical Damage
{ Prefix Modifier "Tempered" (Tier: 2) — Damage, Physical, Attack }
Adds 35(27-41) to 62(46-69) Physical Damage
{ Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }
27(26-28)% increased Attack Speed
{ Suffix Modifier "of the Phantom" (Tier: 1) — Attribute }
+33(31-33) to Dexterity
{ Crafted Suffix Modifier "of the Essence" (Tier: 1) — Attack }
+3 to Level of all Attack Skills
--------
Note: ~b/o 100 divine`;
T.VENTOR = `Item Class: Rings
Rarity: Unique
Ventor's Gamble
Gold Ring
--------
Requires: Level 64
--------
Item Level: 79
--------
{ Implicit Modifier }
11(6-15)% increased Rarity of Items found
--------
{ Unique Modifier — Life }
+48(0-80) to maximum Life
{ Unique Modifier }
+2(0-20) to Spirit
{ Unique Modifier }
19(25--25)% reduced Rarity of Items found
{ Unique Modifier — Elemental, Fire, Resistance }
-26(-40-+40)% to Fire Resistance
{ Unique Modifier — Elemental, Cold, Resistance }
+7(-40-+40)% to Cold Resistance
{ Unique Modifier — Elemental, Lightning, Resistance }
-6(-40-+40)% to Lightning Resistance
--------
A line of flavour text.
Another line: with a colon.`;
T.FOXSHADE = `Item Class: Body Armours
Rarity: Unique
Foxshade
Quilted Vest
--------
Evasion Rating: 166 (augmented)
--------
Requires: Level 30
--------
Sockets: S S 
--------
Item Level: 81
--------
+18% to Fire Resistance (rune)
+18% to Cold Resistance (rune)
--------
{ Unique Modifier — Evasion }
+117(80-120) to Evasion Rating
{ Unique Modifier — Attribute }
+21(20-30) to Dexterity
{ Unique Modifier — Speed }
20% increased Movement Speed when on Full Life
{ Unique Modifier — Evasion }
100% increased Evasion Rating when on Full Life
--------
A line of flavour text.
Another line: with a colon.`;
T.VERTEX = `Item Class: Helmets
Rarity: Unique
The Vertex
Tribal Mask
--------
Evasion Rating: 195 (augmented)
Energy Shield: 67 (augmented)
--------
Requires: Level 33
--------
Sockets: S 
--------
Item Level: 79
--------
{ Corruption Enhancement }
+20(20-30) to Spirit
--------
+18% to Fire Resistance (rune)
--------
{ Unique Modifier }
Has no Attribute Requirements — Unscalable Value
{ Unique Modifier — Evasion, Energy Shield }
124(100-150)% increased Evasion and Energy Shield
{ Unique Modifier — Critical }
27(20-30)% increased Critical Hit Chance
{ Vaal Unique Modifier — Mana }
14(13-17)% increased Mana Cost Efficiency
{ Unique Modifier }
Equipment has no Attribute Requirements — Unscalable Value
--------
"A quoted line of flavour text."
- A signature line
--------
Corrupted`;
T.PILLAR = `Item Class: Tower Shields
Rarity: Unique
Chernobog's Pillar
Blacksteel Tower Shield
--------
Quality: +20% (augmented)
Block chance: 26%
Armour: 523 (augmented)
--------
Requires: Level 61
--------
Sockets: S 
--------
Item Level: 80
--------
{ Corruption Enhancement — Armour }
25(15-25)% increased Armour
--------
+18% to Cold Resistance (rune)
--------
Grants Skill: Raise Shield
--------
{ Unique Modifier — Armour }
102(100-150)% increased Armour
{ Unique Modifier }
Gain 1% of damage as Fire damage per 1% Chance to Block
{ Unique Modifier — Elemental, Fire, Resistance }
+36(30-40)% to Fire Resistance
{ Unique Modifier — Chaos, Resistance }
+24(23-29)% to Chaos Resistance
{ Unique Modifier }
+183(150-200) to Stun Threshold
--------
A line of flavour text.
Another line: with a colon.
--------
Corrupted`;
T.SPOON = `Item Class: Daggers
Rarity: Unique
Seske's Spoon
Crone Knife
--------
Physical Damage: 11-21 (augmented)
Cold Damage: 1-3 (cold)
Critical Hit Chance: 25.00% (augmented)
Attacks per Second: 1.80
--------
Requires: Level 5
--------
Item Level: 80
--------
{ Unique Modifier — Damage, Physical, Attack }
Adds 7(6-9) to 12(11-16) Physical Damage
{ Unique Modifier — Attack, Critical }
+8% to Critical Hit Chance
{ Unique Modifier — Critical }
100% increased Critical Hit chance with Ambushing Skills
{ Unique Modifier — Physical }
Hits Daze enemies that are on full life — Unscalable Value
{ Unique Modifier — Mana, Critical }
Recover 28(22-33) Mana when you Kill an Enemy with a Critical Hit
--------
A line of flavour text.
Another line: with a colon.`;
T.SPEAR = `Item Class: Spears
Rarity: Magic
Akoyan Spear
--------
Physical Damage: 37-69
Critical Hit Chance: 7.50%
Attacks per Second: 1.55
--------
Item Level: 81
--------
{ Implicit Modifier }
Strikes are Ancestrally Boosted, no more than once every 6 seconds
--------
Grants Skill: Spear Throw
--------
Unidentified (Tier 5)`;
T.TWISTED = `Item Class: Amulets
Rarity: Normal
Twisted Amulet
--------
Item Level: 79
--------
{ Enhancement }
Allocates Tides of Change
{ Enhancement }
Allocates Quick Recovery
--------
{ Implicit Modifier }
-1 Prefix Modifier allowed`;
T.EDGE = `Item Class: One Hand Swords
Rarity: Rare
Chimeric Edge
Machete
--------
Quality: +8% (augmented)
Physical Damage: 227-376 (augmented)
Cold Damage: 31-49 (cold)
Critical Hit Chance: 5.00%
Attacks per Second: 1.35
--------
Requires: Level 75, 55 (augmented) Str, 70 (augmented) Dex
--------
Sockets: S 
--------
Item Level: 81
--------
18% increased Physical Damage (rune)
--------
{ Prefix Modifier "Glaciated" (Tier: 4) — Damage, Elemental, Cold, Attack }
Adds 31(31-38) to 49(47-59) Cold Damage
{ Prefix Modifier "Tyrannical" (Tier: 2) — Damage, Physical, Attack }
158(155-169)% increased Physical Damage
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 18(16-24) to 39(28-42) Physical Damage
{ Suffix Modifier "of the Remora" (Tier: 3) — Life, Physical, Attack }
Leeches 7.09(7-7.9)% of Physical Damage as Life
{ Suffix Modifier "of the Talented" (Tier: 3) }
25% reduced Attribute Requirements
{ Suffix Modifier "of Battle" (Tier: 2) — Attack }
+3 to Level of all Melee Skills`;
T.INGENUITY = `Item Class: Belts
Rarity: Unique
Ingenuity
Utility Belt
--------
Requires: Level 55
--------
Item Level: 81
--------
{ Implicit Modifier }
20% of Flask Recovery applied Instantly
{ Implicit Modifier — Charm }
Has 2(1-2) Charm Slots
--------
{ Unique Modifier — Charm }
17(-20-20)% increased Charm Charges gained
{ Unique Modifier — Charm }
6(-10-10)% increased Charm Charges used
{ Unique Modifier }
22(20-30)% increased bonuses gained from left Equipped Ring
{ Unique Modifier }
24(20-30)% increased bonuses gained from right Equipped Ring
--------
A line of flavour text.
Another line: with a colon.`;
T.HEARTH = `Item Class: Rings
Rarity: Magic
Prismatic Ring of the Hearth
--------
Requires: Level 35
--------
Item Level: 82
--------
{ Implicit Modifier — Elemental, Fire, Cold, Lightning, Resistance }
+9(7-10)% to all Elemental Resistances
--------
{ Suffix Modifier "of the Hearth" (Tier: 1) — Mana }
21(18-22)% increased Mana Regeneration Rate
15% increased Light Radius`;
T.SAW = `Item Class: Two Hand Swords
Rarity: Rare
Glyph Saw
Tyrant Blade
--------
Physical Damage: 66-138
Elemental Damage: 8-15 (fire), 3-81 (lightning)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 78
--------
Item Level: 80
--------
{ Implicit Modifier }
Intimidate enemies in your Presence on kill
--------
{ Prefix Modifier "Smouldering" (Tier: 9) — Damage, Elemental, Fire, Attack }
Adds 8(5-9) to 15(9-15) Fire Damage
{ Prefix Modifier "Sparking" (Tier: 6) — Damage, Elemental, Lightning, Attack }
Adds 3(1-4) to 81(73-81) Lightning Damage
{ Suffix Modifier "of Ire" (Tier: 6) — Damage, Attack, Critical }
+11(10-11)% to Critical Damage Bonus
{ Suffix Modifier "of the Lamprey" (Tier: 2) — Life, Physical, Attack }
Leeches 8.37(8-8.9)% of Physical Damage as Life`;
T.THAWING = `Item Class: Charms
Rarity: Magic
Tidebound Thawing Charm of the Verdant
--------
Lasts 3 Seconds
Consumes 40 of 40 Charges on use
Currently has 40 Charges
Grants Immunity to Freeze
--------
Requires: Level 28
--------
Item Level: 38
--------
{ Implicit Modifier }
Used when you become Frozen
--------
{ Prefix Modifier "Tidebound" (Tier: 5) — Charm, Mana }
Recover 80(80-110) Mana when Used
{ Suffix Modifier "of the Verdant" (Tier: 2) }
Gains 0.20 Charges per Second
--------
Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.`;
T.CAT = `Item Class: Charms
Rarity: Unique
The Black Cat
Grounding Charm
--------
Lasts 3.50 (augmented) Seconds
Consumes 30 of 40 Charges on use
Currently has 40 Charges
Grants Immunity to Shock
--------
Requires: Level 32
--------
Item Level: 79
--------
{ Implicit Modifier }
Used when you become Shocked
--------
{ Unique Modifier — Charm }
17(10-20)% increased Duration
{ Unique Modifier — Charm, Elemental, Lightning }
Lightning Damage of Enemies Hitting you is Unlucky during effect
--------
A line of flavour text.
Another line: with a colon.
--------
Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.`;
T.SILVER = `Item Class: Charms
Rarity: Magic
Natural Silver Charm of the Perpetual
--------
Lasts 3 Seconds
Consumes 20 of 40 Charges on use
Currently has 40 Charges
Your speed is unaffected by Slows
--------
Requires: Level 53
--------
Item Level: 72
--------
{ Implicit Modifier }
Used when you are affected by a Slow
--------
{ Prefix Modifier "Natural" (Tier: 2) — Charm, Life }
Recover 271(235-280) Life when Used
{ Suffix Modifier "of the Perpetual" (Tier: 2) }
61(55-62)% increased Charges gained
--------
Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.`;
T.LIFE = `Item Class: Life Flasks
Rarity: Magic
Substantial Ultimate Life Flask of the Verdant
--------
Quality: +20% (augmented)
Recovers 1822 (augmented) Life over 3 Seconds
Consumes 10 of 75 Charges on use
Currently has 75 Charges
--------
Requires: Level 60
--------
Item Level: 65
--------
{ Prefix Modifier "Substantial" (Tier: 4) }
65(61-65)% increased Amount Recovered
{ Suffix Modifier "of the Verdant" (Tier: 2) }
Gains 0.20 Charges per Second
--------
Right click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.`;
T.MANA = `Item Class: Mana Flasks
Rarity: Magic
Turbid Ultimate Mana Flask of the Apprentice
--------
Quality: +20% (augmented)
Recovers 699 (augmented) Mana over 3 Seconds
Consumes 8 (augmented) of 75 Charges on use
Currently has 75 Charges
--------
Requires: Level 60
--------
Item Level: 77
--------
{ Prefix Modifier "Turbid" (Tier: 2) — Life, Mana }
88(85-92)% increased Mana Recovered
Removes 15% of Mana Recovered from Life when used
{ Suffix Modifier "of the Apprentice" (Tier: 6) }
17(17-15)% reduced Charges per use
--------
Right click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.`;
T.JEWEL = `Item Class: Jewels
Rarity: Magic
Emerald
--------
Item Level: 81
--------
Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.
--------
Corrupted
--------
Note: ~b/o 99 divine`;
T.NIGHT = `Item Class: Boots
Rarity: Unique
Nightwalker
Frayed Shoes
--------
Evasion Rating: 45 (augmented)
Energy Shield: 29 (augmented)
--------
Requires: Level 5
--------
Item Level: 82
--------
Grants Skill: Level 19 Shadowstep
--------
{ Unique Modifier — Speed }
10% increased Movement Speed
{ Unique Modifier — Evasion, Energy Shield }
+30(20-30) to Evasion Rating
+19(15-25) to maximum Energy Shield
{ Unique Modifier — Damage }
25(20-30)% increased Damage with Ambushing Skills
{ Unique Modifier — Speed }
10% increased Movement Speed while in Stealth
--------
A line of flavour text.
Another line: with a colon.`;
T.ERRANT = `Item Class: Boots
Rarity: Unique
The Knight-errant
Mail Sabatons
--------
Armour: 40 (augmented)
Evasion Rating: 31 (augmented)
--------
Requires: Level 6
--------
Item Level: 81
--------
{ Unique Modifier — Speed }
10% increased Movement Speed
{ Unique Modifier — Armour, Evasion }
83(60-100)% increased Armour and Evasion
{ Unique Modifier }
Gain 1 Valour for every metre travelled
{ Unique Modifier }
Alternating every 5 seconds:
100% increased Armour
100% increased Evasion Rating
{ Unique Modifier }
+34(30-50) to Stun and Ailment Threshold
--------
A line of flavour text.`;
T.TEMPEST = `Item Class: Belts
Rarity: Rare
Tempest Leash
Heavy Belt
--------
Requires: Level 50
--------
Item Level: 80
--------
{ Implicit Modifier }
27(20-30)% increased Stun Threshold
{ Implicit Modifier — Charm }
Has 1(1-2) Charm Slot
--------
{ Prefix Modifier "Rotund" (Tier: 4) — Life }
+115(100-119) to maximum Life
{ Prefix Modifier "Plated" (Tier: 6) — Armour }
+130(108-140) to Armour
{ Prefix Modifier "Chalybeous" (Tier: 1) — Mana }
+120(105-124) to maximum Mana
{ Suffix Modifier "of Pouring" (Tier: 3) }
27(23-28)% increased Flask Charges gained
{ Suffix Modifier "of Temperance" (Tier: 4) — Charm }
15(16-14)% reduced Charm Charges used`;
const R = {};
for (const k of Object.keys(T)) R[k] = it.readItem(T[k]);
const line = (item, re) => item.mods.find((m) => re.test(m.text));
const S = (l) => Object.fromEntries(it.readStats(l).filter((s) => !s.cond).map((s) => [s.key, s.value]));
const sums = (item) => it.itemStats(item).stats;

// ---- quality of jewellery ----
eq(R.RAGE.quality, { value: 34, type: 'attack' }, 'attack quality of an amulet');
eq(R.KNUCKLE.quality, { value: 20, type: 'life' }, 'life quality of a ring');
eq(R.PILLAR.quality, { value: 20, type: null }, 'plain quality has no type');
let m = line(R.RAGE, /Melee Skills/);
ok(m.text === '+4 to Level of all Melee Skills' && m.shownText === '+3 to Level of all Melee Skills' && m.value === 4 && m.shown === 3 && m.raise === 34, '3 levels at 34% are 4, rounded down');
m = line(R.KNUCKLE, /maximum Life/);
ok(m.value === 166 && m.shown === 139 && sums(R.KNUCKLE).life === 166, '139 Life at 20% is 166, rounded down');
ok(line(R.RAGE, /maximum Life$/).raise === 0 && R.RAGE.mods.filter((x) => x.raise).length === 1 && sums(R.RAGE).life === 30 + 109, 'quality raises the lines the game marks and no other');
ok(line(R.RAGE, /Maximum Quality/).kind === 'fractured' && line(R.RAGE, /Maximum Quality/).kinds.join() === 'fractured,crafted', 'a fractured crafted modifier has both kinds');

// ---- resistances ----
eq([sums(R.HONOUR).res_fire, sums(R.HONOUR).res_cold, sums(R.HONOUR).res_lightning, sums(R.HONOUR).res_chaos], [20, 13, 27, 13], 'cold and chaos pair');
eq(S('+17% to Fire and Chaos Resistances'), { res_fire: 17, res_chaos: 17 }, 'fire and chaos pair');
eq(S('+9% to all Resistances'), { res_fire: 9, res_cold: 9, res_lightning: 9, res_chaos: 9 }, 'all resistances');
eq([sums(R.VENTOR).res_fire, sums(R.VENTOR).res_cold, sums(R.VENTOR).res_lightning], [-26, 7, -6], 'signed values with a range across zero');
ok(sums(R.VENTOR).rarity === 11 - 19, 'reduced counts as negative, a range that ends under zero is left out');
eq(S('-14(-20--10)% to Fire Resistance'), { res_fire: -14 }, 'a range with two negative ends');
eq(S('20% reduced Movement Speed'), { ms: -20 }, 'reduced movement speed');
eq(S('30% reduced Attribute Requirements'), { attr_req: 30 }, 'reduced attribute requirements stay positive');

// ---- conditions ----
const cond = (l) => { const s = it.readStats(l); return s.length ? s.map((x) => x.key + ' ' + x.value + ' ' + (x.cond || '-')).join('; ') : ''; };
ok(cond('20% increased Movement Speed when on Full Life') === 'ms 20 when on Full Life', 'condition: when');
ok(cond('1% increased Attack Speed per 20 Dexterity') === 'attack_speed 1 per 20 Dexterity', 'condition: per');
ok(cond('25% increased Rarity of Items found when on Low Life') === 'rarity 25 when on Low Life', 'condition after a line that has "on" in it');
ok(cond('12% increased Spell Damage per 10 Spirit') === 'spell_dmg 12 per 10 Spirit', 'condition: spell damage per Spirit');
ok(cond('Minions have +15% to Chaos Resistance') === 'res_chaos 15 for Minions', 'a line about minions');
ok(cond('Notable Passive Skills in Radius also grant Sand Disks have 8% increased Area of Effect') === 'aoe 8 for Notable Passive Skills in Radius, for Sand Disks', 'a line about a line');
ok(cond('Gain 1% of damage as Fire damage per 1% Chance to Block') === 'extra_dmg 1 per 1% Chance to Block', 'condition of the worn shield');
ok(cond('40% increased Critical Hit Chance for Spells') === 'crit_spell 40 -', 'critical hit chance for spells is its own stat');
ok(cond('35% increased Elemental Damage with Attacks') === 'ele_atk_pct 35 -' && cond('Adds 5 to 9 Fire damage to Attacks') === 'flat_fire 7 -' && cond('13(10-20)% increased Damage with Bow Skills') === 'bow_dmg 13 -', 'known lines with "with" and "to" have no condition');
ok(sums(R.FOXSHADE).ms === undefined && line(R.FOXSHADE, /Movement/).cond === 'when on Full Life' && !line(R.FOXSHADE, /Movement/).unread && it.itemStats(R.FOXSHADE).cond.length === 2, 'conditional lines of an item are read and left out of its sums');
ok(sums(R.SPOON).crit_chance === 80, 'critical hit chance with some skills is not added');
ok(sums(R.NIGHT).ms === 10, 'movement speed: the plain line counts, the one in stealth does not');

// ---- lines the first parser did not read ----
eq(S('+11(10-11)% to Critical Damage Bonus'), { crit_dmg: 11 }, 'critical damage bonus');
eq(S('Leech 8.82% of Physical Attack Damage as Life'), { leech: 88.2 }, 'leech, jewellery wording');
eq(S('Leeches 7% of Physical Damage as Mana'), { leech_mana: 7 }, 'mana leech');
eq(S('Gain 23 Life per enemy killed'), { life_kill_flat: 23 }, 'Life for each kill');
eq(S('7% increased Spirit'), { spirit_pct: 7 }, 'increased Spirit');
eq(S('5% increased Attributes'), { attrs_pct: 5 }, 'increased attributes');
eq(S('+1 Charm Slot'), { charm_slots: 1 }, 'charm slot');
eq(S('30% reduced Freeze Duration on you'), { freeze_dur: 30 }, 'shorter freeze');
eq(S('12% of Damage taken Recouped as Life'), { recoup_life: 12 }, 'recoup');
eq(S('23% increased Melee Strike Range with this weapon'), { strike_range: 23 }, 'strike range');
eq(S('43(40-60) to 71(61-92) Physical Thorns damage'), { thorns: 57 }, 'thorns');
eq(S('Grants 1 additional Skill Slot'), { skill_slots: 1 }, 'skill slot');
eq(S('+20% to Maximum Quality — Unscalable Value'), { quality_max: 20 }, 'the Unscalable note is left out');
eq(S('Gain 6 Mana per enemy killed'), { mana_kill: 2 }, 'mana on kill keeps its scale');
ok(it.readStats('Allocates Tides of Change')[0].name === 'Tides of Change' && it.readStats("Giant's Blood")[0].key === 'keystone', 'allocated notable and keystone by name');
ok(!it.readStats('Possessed by Spirit Of The Boar').length && !it.readStats('Some new line of 12 things').length, 'an unknown line gives no stat');
ok(S('Equipment has no Attribute Requirements').no_req_all === 1 && S('Has no Attribute Requirements').no_req_own === 1 && S('Immune to Curses').immune_curse === 1, 'lines with no number');
ok(line(R.VERTEX, /^Equipment has no/).stats[0].key === 'no_req_all' && !R.VERTEX.unread.length && R.VERTEX.mods.length === 7, 'The Vertex: every line is read, flavour text is left out');
ok(R.SPOON.unread.length === 2 && R.SPOON.unread[0] === 'Hits Daze enemies that are on full life', 'unread lines are listed');

// ---- counts, granted skills ----
eq(R.SPARK.affixes, { prefix: 3, suffix: 3 }, 'a suffix that grants a skill counts');
eq(R.SPARK.grantsSkill, ['Decompose'], 'granted skill, once');
ok(line(R.SPARK, /^Grants Skill/).side === 'suffix' && line(R.SPARK, /^Grants Skill/).kind === 'fractured' && !line(R.SPARK, /^Grants Skill/).unread, 'the granted skill is a modifier with its side and kind');
ok(!gp.fixesFor(eng.parseItem(T.SPARK), 'boots').some((f) => /open suffix/.test(f)), 'no open suffix is offered for six modifiers');
eq(R.NIGHT.grantsSkill, ['Shadowstep'], 'skill of a property line, without its level');
const errantPlain = it.readItem(T.ERRANT.split('\n').filter((l) => !/^\{/.test(l)).join('\n'));
for (const [r, how] of [[R.ERRANT, 'with Alt'], [errantPlain, 'plain']]) {
  const c = it.itemStats(r).cond.map((x) => x.text + ' | ' + x.cond);
  ok(sums(r).arm_pct === 83 && sums(r).eva_pct === 83 && c.join() === '100% increased Armour | Alternating every 5 seconds,100% increased Evasion Rating | Alternating every 5 seconds' && r.mods.length === (r.advanced ? 6 : 7), 'a line that ends in a colon is the condition of the lines under it, copied ' + how + ': ' + JSON.stringify([sums(r), c, r.mods.length]));
  ok(line(r, /Threshold/).cond === null && line(r, /Threshold/).stats.length > 0, 'the condition ends with its modifier, copied ' + how);
}
ok(!('Another line' in R.FOXSHADE.props) && R.NIGHT.mods.length === 5, 'a flavour line with a colon is no property and no modifier');
eq(R.HEARTH.affixes, { prefix: 0, suffix: 1 }, 'one suffix with two lines');
ok(R.VERTEX.affixes.prefix === 0 && line(R.VERTEX, /Spirit/).socketed && line(R.TWISTED, /Quick Recovery/).socketed && line(R.TWISTED, /Prefix Modifier/).implicit, 'corruption and enhancement lines fill no modifier place');

// ---- header parts ----
eq(line(R.HONOUR, /Chaos/).tags, ['Elemental', 'Cold', 'Chaos', 'Resistance'], 'tags of a header');
eq(line(R.RAGE, /Melee/).tags, ['Attack'], 'the raise is no tag');
ok(line(R.HONOUR, /Chaos/).kind === 'desecrated' && line(R.HONOUR, /Chaos/).tier === 1 && line(R.HONOUR, /maximum Life/).side === 'prefix', 'kind, tier and side');

// ---- base, notes, state ----
ok(R.HEARTH.base === 'Prismatic Ring' && R.HEARTH.baseKnown && R.SILVER.base === 'Silver Charm' && R.THAWING.base === 'Thawing Charm' && R.LIFE.base === 'Ultimate Life Flask' && R.MANA.base === 'Ultimate Mana Flask', 'base type of a Magic item from the header names');
const plain = T.SILVER.split('\n').filter((l) => !/^\{/.test(l)).join('\n');
ok(!it.readItem(plain).baseKnown && it.readItem(plain, { bases: ['Charm', 'Silver Charm', 'Ruby Charm'] }).base === 'Silver Charm', 'plain copy: the longest base name of the list');
const exc = it.readItem(T.TWISTED.replace('Twisted Amulet', 'Exceptional Twisted Amulet'));
ok(exc.base === 'Twisted Amulet' && exc.exceptional && exc.baseKnown, 'Exceptional is no part of the base name');
ok(R.SEVER_NOTE.note === '~b/o 100 divine' && R.KNUCKLE.note === null && R.JEWEL.note === '~b/o 99 divine', 'sale note');
ok(R.JEWEL.corrupted && !R.JEWEL.mods.length, 'help text of a jewel is no modifier');
ok(R.SPEAR.unidentified && R.SPEAR.mods.length === 1 && it.readItem('Item Class: Rings\nRarity: Rare\nGold Ring\n--------\nItem Level: 80\n--------\nUnidentified').unidentified, 'unidentified, with and without a tier');
eq(R.EDGE.req, { level: 75, str: 55, dex: 70, int: 0 }, 'requirements with a marker between number and name');
ok(R.VERTEX.corrupted && R.RAGE.fractured && it.readItem(T.HONOUR + '\n--------\nTwice Corrupted').corrupted, 'corrupted, twice corrupted, fractured');
ok(it.readItem('hello') === null && it.readItem(null) === null && it.readItem('') === null, 'no item text gives null');
eq(it.readItem(T.SAW.replace(/\n/g, '\r\n')).mods.length, R.SAW.mods.length, 'Windows line ends');

// ---- local lines ----
ok(line(R.SAW, /Critical Damage/).stats[0].local && line(R.SAW, /Fire Damage/).stats[0].local && !line(R.KNUCKLE, /Physical Damage to Attacks/).stats[0].local, 'damage lines of a weapon are local, those of a ring are not');
ok(!line(R.RAGE, /Energy Shield/).stats[0].local && line(R.SPARK, /Armour and Evasion/).stats.every((s) => s.local), 'defence lines of armour are local, those of an amulet are not');

// ---- charms and flasks ----
eq([R.THAWING.charges, R.THAWING.duration, R.THAWING.covers, R.THAWING.grants], [{ use: 40, max: 40, now: 40 }, 3, 'freeze', ['Grants Immunity to Freeze']], 'Thawing Charm');
eq([R.CAT.charges, R.CAT.duration, R.CAT.covers, sums(R.CAT).own_duration], [{ use: 30, max: 40, now: 40 }, 3.5, 'shock', 17], 'The Black Cat');
eq([R.SILVER.covers, R.SILVER.grants, sums(R.SILVER).own_life, sums(R.SILVER).own_charges], ['slow', ['Your speed is unaffected by Slows'], 271, 61], 'Silver Charm');
eq([R.LIFE.recovers, R.LIFE.charges, R.LIFE.quality.value, sums(R.LIFE).own_amount, sums(R.LIFE).own_sec], [{ life: 1822, mana: 0, over: 3 }, { use: 10, max: 75, now: 75 }, 20, 65, 0.2], 'life flask');
eq([R.MANA.recovers, R.MANA.charges, sums(R.MANA).own_amount, sums(R.MANA).own_use, sums(R.MANA).own_cost], [{ life: 0, mana: 699, over: 3 }, { use: 8, max: 75, now: 75 }, 88, 17, 15], 'mana flask');
ok(R.THAWING.mods.length === 3 && !R.THAWING.unread.length && !R.LIFE.unread.length && !R.MANA.unread.length, 'charm and flask lines are all read');
eq(['Used when you become Stunned', 'Used when you become Cursed', 'Used when you start Bleeding', 'Used when you take Chaos damage from a Hit', 'Used when you kill a Rare or Unique enemy'].map(it.coversOf), ['stun', 'curse', 'bleed', 'chaos', 'rarity'], 'what a trigger covers');

// ---- the wrapper in engine.js ----
const slotOf = (cls, wc) => eng.slotFor({ itemClass: cls }, { weaponClasses: wc });
ok(slotOf('Tower Shields', { Shields: 'offhand' }) === 'offhand' && slotOf('Shields', { Targes: 'offhand' }) === 'offhand' && slotOf('Tower Shields', { Targes: 'offhand' }) === null && slotOf('Tower Shields', {}) === null, 'shield types of a build that names Shields');
const e = eng.parseItem(T.RAGE);
ok(e.quality === 34 && e.qualityType === 'attack' && e.raw === T.RAGE && e.advanced === true, 'parseItem: quality is a number, the type beside it');
ok(eng.statsFromLine('20% increased Movement Speed when on Full Life').length === 0 && eng.statsFromLine('Leeches 7% of Physical Damage as Mana').length === 0 && eng.statsFromLine('+12% to all Resistances').length === 4, 'statsFromLine: plain stats gearPlan has a label for');
const g = gp.gearTotals({ ring: [eng.parseItem(T.HONOUR), eng.parseItem(T.KNUCKLE)] }).gear;
eq([g.fire, g.cold, g.lightning, g.chaos], [20, 13 + 69, 27, 13 + 18], 'gear totals of the two worn rings');
ok(gp.itemStats(eng.parseItem(T.FOXSHADE)).unknown.length === 2, 'a line with a condition is in the not counted list of the gear row');
ok(eng.headerInfo('{ Prefix Modifier "Virile" (Tier: 2) — Life }').tier === 2 && eng.stripRanges('+27(20-30)% to Fire Resistance') === '+27% to Fire Resistance', 'headerInfo and stripRanges keep working');

// ---- gems ----
// The first text has the form of the support gems in the item log. The others follow the test texts of Exiled Exchange 2.
const GEM = {
  support: ['Item Class: Support Gems', 'Rarity: Gem', 'Test Support II', '--------', 'Support, Attack', 'Category: Test', '--------', 'Requires: Level 65', 'Support Requirements: +5 Int', '--------', 'Supports attacks.'],
  skill: ['Item Class: Skill Gems', 'Rarity: Gem', 'Test Slash', '--------', 'Attack, AoE, Melee', 'Level: 14', 'Quality: +12% (augmented)', '--------', 'Requires: Level 58, 103 Dex', '--------', 'Sockets: G G G G', '--------', 'A slash.'],
  gear: ['Item Class: Skill Gems', 'Rarity: Gem', 'Test Slash', '--------', 'Attack, AoE, Melee', 'Level: 17 (augmented)', '14 Levels from Gem', '3 Levels from Gear', '--------', 'Requires: Level 58, 103 Dex', '--------', 'A slash.'],
  meta: ['Rarity: Gem', 'Test Meta', '--------', 'Meta, Buff', 'Level: 9', '--------', 'Requires: Level 36', '--------', 'A meta gem.']
};
const gem = (k, more) => eng.parseItem(GEM[k].concat(more || []).join('\n'));
eq([gem('support').gem.kind, gem('support').gem.level, gem('support').name, gem('support').req.level], ['support', null, 'Test Support II', 65], 'support gem: no level in the text');
eq([gem('skill').gem.kind, gem('skill').gem.level, gem('skill').gem.quality, gem('skill').gem.tags.length, gem('skill').req.level], ['skill', 14, 12, 3, 58], 'skill gem: level, quality, tags');
eq([gem('gear').gem.level, gem('gear').gem.own, gem('meta').gem.level, gem('meta').itemClass], [17, 14, 9, 'Skill Gems'], 'skill gem: levels of the gem alone, a meta gem with no class line');
ok(gem('skill', ['--------', 'Note: ~b/o 1 divine']).note === '~b/o 1 divine' && !eng.parseItem('Item Class: Rings\nRarity: Rare\nA B\nIron Ring\n--------\nItem Level: 80').gem, 'a gem keeps its price note, another item is no gem');

// ---- lines of spell and minion builds. The lines are made up ----
const st = (t) => eng.statsFromLine(t).map((s) => [s.key, s.value]);
eq([st('+2 to Level of all Fire Spell Skills'), st('+2 to Level of all Fire Skills'), st('+3 to Level of all Minion Skills'), st('+1 to Level of all Spell Skills')], [[['lvl_spell_fire', 2]], [['lvl_named:Fire', 2]], [['lvl_minion', 3]], [['lvl_spell', 1]]], 'skill levels of one element or type have a key of their own');
eq([st('40% more Spell Damage'), st('30% more Spell Chaos Damage'), st('Allies in your Presence deal 40% increased Damage')], [[['spell_more', 40]], [['spell_more_chaos', 30]], [['ally_dmg', 40]]], 'more spell damage and damage of allies');
eq([st('50% increased Critical Hit Chance for Spells'), st('30% increased Critical Spell Damage Bonus')], [[['crit_spell', 50]], [['crit_spell_dmg', 30]]], 'critical lines of spells');
eq([st('30% increased Projectile Damage'), st('25% increased Damage with Bow Skills'), st('Bow Attacks fire an additional Arrow')], [[['proj_dmg', 30]], [['bow_dmg', 25]], [['arrows', 1]]], 'lines of a quiver');

// ---- the table ----
ok(it.TEMPLATES.size > 500 && [...it.TEMPLATES.keys()].every((k) => k === k.toLowerCase() && !/\d|reduced|slower|\bless\b/.test(k)), 'templates are lower case, with # for every number (' + it.TEMPLATES.size + ')');
const keys = new Set([...it.TEMPLATES.values()].flatMap((x) => x.list.map(([k]) => k)));
ok([...keys].every((k) => it.LABEL[k] || gp.labelOf(k) !== k), 'every stat key has a label: ' + [...keys].filter((k) => !it.LABEL[k] && gp.labelOf(k) === k).join());

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
