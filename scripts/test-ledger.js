'use strict';
// The ledger: totals of a character, one swap, attribute nodes, gem needs, Spirit. Run: node scripts/test-ledger.js
// The items are copies from the item log of 2026-12-24 to 2026-12-28. test-swap-score.js takes them from here.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const eng = require(path.join(ROOT, 'src', 'engine'));
const L = require(path.join(ROOT, 'src', 'ledger'));

const ITEMS = {
HORROR_BEAK: `Item Class: Two Hand Swords
Rarity: Rare
Horror Beak
Holy Longsword
--------
Quality: +20% (augmented)
Physical Damage: 336-556 (augmented)
Lightning Damage: 4-236 (lightning)
Critical Hit Chance: 5.00%
Attacks per Second: 1.56 (augmented)
--------
Requires: Level 75
--------
Sockets: S S 
--------
Item Level: 82
--------
36% increased Physical Damage (rune)
--------
{ Implicit Modifier }
Purifies on Killing Blow
--------
{ Prefix Modifier "Tyrannical" (Tier: 2) — Damage, Physical, Attack }
158(155-169)% increased Physical Damage
{ Prefix Modifier "Electrocuting" (Tier: 2) — Damage, Elemental, Lightning, Attack }
Adds 4(1-15) to 236(219-275) Lightning Damage
{ Prefix Modifier "Conqueror's" (Tier: 3) — Damage, Physical, Attack }
60(55-64)% increased Physical Damage
+148(124-149) to Accuracy Rating
{ Fractured Suffix Modifier "of the Titan" (Tier: 1) — Attribute }
+33(31-33) to Strength
{ Fractured Suffix Modifier "of the Proficient" (Tier: 1) }
35% reduced Attribute Requirements
{ Crafted Suffix Modifier "of Infamy" (Tier: 2) — Attack, Speed }
25(23-25)% increased Attack Speed
--------
Fractured Item`,
RUNE_GRIP: `Item Class: Gloves
Rarity: Rare
Rune Grip
Utility Wraps
--------
Quality: +20% (augmented)
Evasion Rating: 92 (augmented)
Energy Shield: 29 (augmented)
--------
Requires: Level 61
--------
Sockets: S 
--------
Item Level: 64
--------
+18% to Fire Resistance (rune)
--------
{ Prefix Modifier "Virile" (Tier: 2) — Life }
+129(120-139) to maximum Life
{ Prefix Modifier "Flaming" (Tier: 5) — Damage, Elemental, Fire, Attack }
Adds 12(12-13) to 18(18-20) Fire damage to Attacks
{ Prefix Modifier "Frozen" (Tier: 4) — Damage, Elemental, Cold, Attack }
Adds 13(11-13) to 19(18-21) Cold damage to Attacks
{ Suffix Modifier "of Dueling" (Tier: 1) — Attack }
+2 to Level of all Melee Skills
{ Desecrated Suffix Modifier "of the Panther" (Tier: 5) — Attribute }
+22(21-24) to Dexterity
{ Crafted Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+31(31-35)% to Fire Resistance`,
WRATH_NAIL: `Item Class: Rings
Rarity: Rare
Wrath Nail
Sapphire Ring
--------
Requires: Level 52
--------
Item Level: 81
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+28(20-30)% to Cold Resistance
--------
{ Prefix Modifier "Malignant" (Tier: 2) — Damage, Chaos }
31(29-34)% increased Chaos Damage
{ Prefix Modifier "Virile" (Tier: 1) — Life }
+130(120-139) to maximum Life
{ Prefix Modifier "Tempered" (Tier: 2) — Damage, Physical, Attack }
Adds 13(10-15) to 18(18-26) Physical Damage to Attacks
{ Suffix Modifier "of Sortilege" (Tier: 2) — Caster, Speed }
18(17-18)% increased Cast Speed
{ Suffix Modifier "of the Savant" (Tier: 2) — Attribute }
+30(28-30) to Intelligence
{ Suffix Modifier "of the Maelstrom" (Tier: 3) — Elemental, Lightning, Resistance }
+35(31-35)% to Lightning Resistance`,
SOL_VEIL_OLD: `Item Class: Body Armours
Rarity: Rare
Sol Veil
Warlord Cuirass
--------
Quality: +20% (augmented)
Armour: 1224 (augmented)
--------
Requires: Level 80
--------
Sockets: S S 
--------
Item Level: 81
--------
36% increased Armour, Evasion and Energy Shield (rune)
--------
{ Implicit Modifier — Armour, Elemental }
+23(15-25)% of Armour also applies to Elemental Damage
--------
{ Prefix Modifier "Unmoving" (Tier: 2) — Armour }
+254(249-277) to Armour
{ Prefix Modifier "Countess'" (Tier: 4) }
+49(47-50) to Spirit
{ Desecrated Prefix Modifier "Prime" (Tier: 1) — Life }
+232(225-250) to maximum Life
{ Suffix Modifier "of Padding" (Tier: 3) — Armour, Elemental }
+37(32-37)% of Armour also applies to Elemental Damage
{ Suffix Modifier "of the Lightning" (Tier: 2) — Elemental, Lightning, Resistance }
+39(36-40)% to Lightning Resistance
{ Suffix Modifier "of Adamantite Skin" (Tier: 3) }
+192(164-206) to Stun Threshold`,
STORM_BEADS: `Item Class: Amulets
Rarity: Rare
Storm Beads
Stellar Amulet
--------
Requires: Level 48
--------
Item Level: 58
--------
{ Implicit Modifier — Attribute }
+6(5-7) to all Attributes
--------
{ Fractured Prefix Modifier "Beryl" (Tier: 13) — Mana }
+11(10-14) to maximum Mana
{ Fractured Prefix Modifier "Professor's" (Tier: 3) — Damage, Caster }
27(29-34)% increased Spell Damage
{ Prefix Modifier "Virile" (Tier: 2) — Life }
+124(120-139) to maximum Life
{ Suffix Modifier "of Dueling" (Tier: 2) — Attack }
+2 to Level of all Melee Skills
{ Suffix Modifier "of the Tempest" (Tier: 4) — Elemental, Lightning, Resistance }
+27(26-30)% to Lightning Resistance
{ Crafted Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+34(31-35)% to Fire Resistance
--------
Fractured Item`,
SOUL_KNUCKLE_OLD: `Item Class: Rings
Rarity: Rare
Soul Knuckle
Sapphire Ring
--------
Requires: Level 63
--------
Item Level: 81
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+30(20-30)% to Cold Resistance
--------
{ Prefix Modifier "Virile" (Tier: 1) — Life }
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
+18(16-19)% to Chaos Resistance`,
SPARK_OLD: `Item Class: Boots
Rarity: Rare
Pandemonium Spark
Fortress Sabatons
--------
Armour: 265 (augmented)
Evasion Rating: 241 (augmented)
--------
Requires: Level 75
--------
Sockets: S 
--------
Item Level: 82
--------
18% increased Armour, Evasion and Energy Shield (rune)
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
Fractured Item`,
SOUL_SNARE: `Item Class: Belts
Rarity: Rare
Soul Snare
Wide Belt
--------
Requires: Level 64
--------
Item Level: 81
--------
{ Implicit Modifier }
25(20-30)% increased Flask Charges gained
{ Implicit Modifier — Charm }
Has 2(1-2) Charm Slots
--------
{ Prefix Modifier "Abating" (Tier: 2) — Armour }
+279(268-311) to Armour
{ Prefix Modifier "Athlete's" (Tier: 2) — Life }
+158(140-159) to maximum Life
{ Prefix Modifier "Restoring" (Tier: 6) — Life }
10(5-10)% increased Flask Life Recovery rate
{ Suffix Modifier "of Bameth" (Tier: 1) — Chaos, Resistance }
+24(24-27)% to Chaos Resistance
{ Suffix Modifier "of the Harvest" (Tier: 2) — Charm }
32(29-34)% increased Charm Charges gained
{ Suffix Modifier "of Reveling" (Tier: 2) }
20(22-20)% reduced Flask Charges used`,
CHERNOBOG: `Item Class: Tower Shields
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
Fire dances with those who doubt
Licks the skin and flesh from the fearful
Where there is no fear
There is no flame
--------
Corrupted`,
VERTEX: `Item Class: Helmets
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
"A queen should be seen, admired, but never touched."
- Atziri, Queen of the Vaal
--------
Corrupted`,
HONOUR_LOOP: `Item Class: Rings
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
+13(13-17)% to Cold and Chaos Resistances`,
PHOENIX_BOUGHT: `Item Class: Two Hand Swords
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
+3 to Level of all Attack Skills`,
PHOENIX: `Item Class: Two Hand Swords
Rarity: Rare
Phoenix Sever
Lithe Blade
--------
Quality: +20% (augmented)
Physical Damage: 310-564 (augmented)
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
36% increased Physical Damage (rune)
Leeches 7% of Physical Damage as Mana (rune)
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
+3 to Level of all Attack Skills`,
SOUL_CARESS_BOUGHT: `Item Class: Gloves
Rarity: Rare
Soul Caress
Vaal Wraps
--------
Quality: +20% (augmented)
Evasion Rating: 108 (augmented)
Energy Shield: 32 (augmented)
--------
Requires: Level 75
--------
Sockets: S 
--------
Item Level: 79
--------
8% increased Attack Speed (rune)
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 10(7-11) to 17(14-20) Physical Damage to Attacks
{ Prefix Modifier "Virile" (Tier: 2) — Life }
+120(120-139) to maximum Life
{ Prefix Modifier "Arcing" (Tier: 4) — Damage, Elemental, Lightning, Attack }
Adds 1(1-2) to 33(33-40) Lightning damage to Attacks
{ Suffix Modifier "of Renown" (Tier: 1) — Attack, Speed }
14(14-16)% increased Attack Speed
{ Suffix Modifier "of Dueling" (Tier: 1) — Attack }
+2 to Level of all Melee Skills
{ Suffix Modifier "of the Jaguar" (Tier: 3) — Attribute }
+30(28-30) to Dexterity`,
SOUL_CARESS: `Item Class: Gloves
Rarity: Rare
Soul Caress
Vaal Wraps
--------
Quality: +20% (augmented)
Evasion Rating: 108 (augmented)
Energy Shield: 32 (augmented)
--------
Requires: Level 75
--------
Sockets: S 
--------
Item Level: 79
--------
8% increased Attack Speed (rune)
--------
{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
Adds 11(7-11) to 18(14-20) Physical Damage to Attacks
{ Prefix Modifier "Virile" (Tier: 2) — Life }
+138(120-139) to maximum Life
{ Prefix Modifier "Arcing" (Tier: 4) — Damage, Elemental, Lightning, Attack }
Adds 1(1-2) to 33(33-40) Lightning damage to Attacks
{ Suffix Modifier "of Renown" (Tier: 1) — Attack, Speed }
15(14-16)% increased Attack Speed
{ Suffix Modifier "of Dueling" (Tier: 1) — Attack }
+2 to Level of all Melee Skills
{ Suffix Modifier "of the Jaguar" (Tier: 3) — Attribute }
+30(28-30) to Dexterity`,
CATACLYSM_BRAID: `Item Class: Amulets
Rarity: Rare
Cataclysm Braid
Stellar Amulet
--------
Requires: Level 60
--------
Item Level: 81
--------
{ Implicit Modifier — Attribute }
+7(5-7) to all Attributes
--------
{ Fractured Prefix Modifier "Ranger's" (Tier: 1) — Attack }
+445(347-450) to Accuracy Rating
{ Desecrated Prefix Modifier "Radiating" (Tier: 6) — Energy Shield }
+36(34-41) to maximum Energy Shield
{ Prefix Modifier "Rotund" (Tier: 3) — Life }
+111(100-119) to maximum Life
{ Suffix Modifier "of Battle" (Tier: 1) — Attack }
+3 to Level of all Melee Skills
{ Suffix Modifier "of Prestidigitation" (Tier: 1) — Caster, Speed }
23(21-24)% increased Cast Speed
{ Suffix Modifier "of the Kiln" (Tier: 5) — Elemental, Fire, Resistance }
+22(21-25)% to Fire Resistance
--------
Fractured Item`,
RAGE_BEADS: `Item Class: Amulets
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
Fractured Item`,
VORTEX_TRACK: `Item Class: Boots
Rarity: Rare
Vortex Track
Apostle Leggings
--------
Quality: +20% (augmented)
Armour: 297 (augmented)
Energy Shield: 82 (augmented)
--------
Requires: Level 70
--------
Sockets: S 
--------
Item Level: 82
--------
18% increased Armour, Evasion and Energy Shield (rune)
--------
{ Prefix Modifier "Athlete's" (Tier: 1) — Life }
+142(140-159) to maximum Life
{ Prefix Modifier "Hellion's" (Tier: 1) — Speed }
35% increased Movement Speed
{ Desecrated Prefix Modifier "Infused" (Tier: 4) — Armour, Energy Shield }
67(56-67)% increased Armour and Energy Shield
{ Suffix Modifier "of the Savant" (Tier: 2) — Attribute }
+30(28-30) to Intelligence
{ Suffix Modifier "of Ephij" (Tier: 1) — Elemental, Lightning, Resistance }
+44(41-45)% to Lightning Resistance
{ Suffix Modifier "of the Walrus" (Tier: 4) — Elemental, Cold, Resistance }
+27(26-30)% to Cold Resistance`,
SPARK_2: `Item Class: Boots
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
+18% to Fire Resistance (rune)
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
Fractured Item`,
SPARK: `Item Class: Boots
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
Fractured Item`,
SOL_VEIL: `Item Class: Body Armours
Rarity: Rare
Sol Veil
Warlord Cuirass
--------
Quality: +20% (augmented)
Armour: 900 (augmented)
--------
Requires: Level 80
--------
Sockets: S S 
--------
Item Level: 81
--------
+18% to Fire Resistance (rune)
+18% to Lightning Resistance (rune)
--------
{ Implicit Modifier — Armour, Elemental }
+23(15-25)% of Armour also applies to Elemental Damage
--------
{ Prefix Modifier "Unmoving" (Tier: 2) — Armour }
+254(249-277) to Armour
{ Prefix Modifier "Countess'" (Tier: 4) }
+49(47-50) to Spirit
{ Desecrated Prefix Modifier "Prime" (Tier: 1) — Life }
+232(225-250) to maximum Life
{ Suffix Modifier "of Padding" (Tier: 3) — Armour, Elemental }
+37(32-37)% of Armour also applies to Elemental Damage
{ Suffix Modifier "of the Lightning" (Tier: 2) — Elemental, Lightning, Resistance }
+39(36-40)% to Lightning Resistance
{ Suffix Modifier "of Adamantite Skin" (Tier: 3) }
+192(164-206) to Stun Threshold`,
SOUL_KNUCKLE: `Item Class: Rings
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
+18(16-19)% to Chaos Resistance`,
PLAGUE_DOME: `Item Class: Helmets
Rarity: Rare
Plague Dome
Champion Helm
--------
Quality: +20% (augmented)
Armour: 336 (augmented)
Evasion Rating: 305 (augmented)
--------
Requires: Level 75
--------
Sockets: S 
--------
Item Level: 80
--------
+18% to Cold Resistance (rune)
--------
{ Prefix Modifier "Predator's" (Tier: 1) — Life, Armour, Evasion }
42(39-42)% increased Armour and Evasion
+47(42-49) to maximum Life
{ Prefix Modifier "Hoarder's" (Tier: 1) }
17(16-19)% increased Rarity of Items found
{ Prefix Modifier "Fecund" (Tier: 1) — Life }
+162(160-179) to maximum Life
{ Suffix Modifier "of the Maelstrom" (Tier: 3) — Elemental, Lightning, Resistance }
+31(31-35)% to Lightning Resistance
{ Suffix Modifier "of the Furnace" (Tier: 4) — Elemental, Fire, Resistance }
+30(26-30)% to Fire Resistance
{ Suffix Modifier "of the Proficient" (Tier: 1) }
35% reduced Attribute Requirements`,
PANDEMONIUM_DOME: `Item Class: Helmets
Rarity: Rare
Pandemonium Dome
Imperial Greathelm
--------
Armour: 752 (augmented)
--------
Requires: Level 80, 115 Str
--------
Item Level: 80
--------
{ Fractured Prefix Modifier "Buttressed" (Tier: 4) — Armour }
64(56-67)% increased Armour
{ Desecrated Prefix Modifier "Octopus'" (Tier: 2) — Life, Armour }
37(33-38)% increased Armour
+36(33-41) to maximum Life
{ Prefix Modifier "Virile" (Tier: 3) — Life }
+123(120-139) to maximum Life
{ Fractured Suffix Modifier "of Magma" (Tier: 2) — Elemental, Fire, Resistance }
+38(36-40)% to Fire Resistance
{ Suffix Modifier "of Lining" (Tier: 3) — Armour, Elemental }
+26(26-31)% of Armour also applies to Elemental Damage
{ Suffix Modifier "of the Ice" (Tier: 2) — Elemental, Cold, Resistance }
+40(36-40)% to Cold Resistance
--------
Fractured Item`,
SMILING_KNIGHT: `Item Class: Helmets
Rarity: Unique
The Smiling Knight
Cowled Helm
--------
Armour: 238 (augmented)
Evasion Rating: 209 (augmented)
--------
Requires: Level 30
--------
Sockets: S 
--------
Item Level: 81
--------
+18% to Fire Resistance (rune)
--------
{ Unique Modifier — Armour, Evasion }
198(150-200)% increased Armour and Evasion
{ Unique Modifier — Attack }
+98(50-100) to Accuracy Rating
{ Unique Modifier — Critical }
19(15-25)% increased Critical Hit Chance
{ Unique Modifier }
Aggravate Bleeding on targets you Critically Hit with Attacks
--------
He never spoke a word. His opponents imagined
their own personal mockeries, most cruel.`,
GLYPH_STAR: `Item Class: Helmets
Rarity: Rare
Glyph Star
Druidic Crown
--------
Armour: 303 (augmented)
Energy Shield: 89 (augmented)
--------
Requires: Level 65
--------
Sockets: S 
--------
Item Level: 66
--------
{ Prefix Modifier "Haruspex's" (Tier: 3) — Life, Armour, Energy Shield }
31(27-32)% increased Armour and Energy Shield
+31(26-32) to maximum Life
{ Prefix Modifier "Collector's" (Tier: 2) }
12(12-15)% increased Rarity of Items found
{ Prefix Modifier "Sanctified" (Tier: 3) — Armour, Energy Shield }
+52(47-71) to Armour
+18(16-21) to maximum Energy Shield
{ Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+31(31-35)% to Fire Resistance
{ Suffix Modifier "of Archaeology" (Tier: 1) }
17(15-18)% increased Rarity of Items found
{ Suffix Modifier "of Convalescence" (Tier: 2) — Life }
15.7(13.1-18) Life Regeneration per second`,
BLOOD_PRICE: `Item Class: Helmets
Rarity: Unique
Blood Price
Fierce Greathelm
--------
Armour: 497 (augmented)
--------
Requires: Level 51
--------
Sockets: S 
--------
Item Level: 79
--------
+18% to Fire Resistance (rune)
--------
{ Unique Modifier — Armour }
91(80-100)% increased Armour
{ Unique Modifier — Life }
+189(180-220) to maximum Life
{ Unique Modifier — Life, Damage }
Attacks gain added Physical damage equal to 18(15-20)% of their Life Cost
{ Unique Modifier }
Enemies in your Presence have at least 10% of Life Reserved
{ Unique Modifier — Life, Mana }
Blood Magic — Unscalable Value
{ Unique Modifier }
Extra blood — Unscalable Value
--------
"All of life's maladies can be mastered. What is
mastered can be utilised. Blood fever is no exception."
- Toromai of the Rongokurai Tribe`
};
// Passive tree of 2026-12-27: taken nodes, and the ascendancy nodes of the Knight.
const TAKEN = [59915, 97, 14254, 13081, 44605, 8092, 59028, 41210, 43578, 49657, 63526, 28370, 14997, 47856, 32561, 51825, 47363, 9164, 25513, 48635, 21755, 62051, 17340, 56608, 54282, 52125, 2847, 54099, 8493, 45824, 9762, 10783, 38564, 27290, 2491, 37963, 46565, 59263, 27240, 58827, 3608, 20749, 55131, 37519, 32564, 2864, 39564, 38663, 49618, 3516, 36522, 9737, 24813, 20397, 64471, 28175, 21762, 42410, 28304, 35739, 11066, 26663, 44765, 37258, 58815, 29997, 30636, 57292, 37084, 10048, 51561, 62498, 24912, 3446, 8171, 34305, 40736, 15606, 27082, 53719, 21387, 63114, 18073, 36027, 45090, 18505, 16845, 14540, 61657, 17750, 658, 1861, 65324, 9863, 3191, 24736, 54818, 14511, 32349, 7716, 11786, 29447, 18157, 45599, 54999, 64900, 17112, 4331, 55190, 5410, 22975, 23227, 19223, 25213, 21871, 37872];
const ASC = [3731, 36189, 30474, 52121, 15395, 52006, 55891, 39210];
const tjs = fs.readFileSync(path.join(ROOT, 'data', 'tree.js'), 'utf8');
const TREE = JSON.parse(tjs.slice(tjs.indexOf('{', tjs.indexOf('POE2_TREE')), tjs.lastIndexOf('}') + 1));
const QUESTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'quests.json'), 'utf8')).map(([act, area, name, reward]) => ({ act, area, name, reward, done: false, manual: false }));
const REWARDS = L.questTotals(QUESTS, true);
const item = (k) => eng.parseItem(ITEMS[k]);
// Honour Loop with 20% quality on Lightning modifiers. The log has no copy with it. The panel shows it: 80% in place of 75%.
const HONOUR_Q20 = ITEMS.HONOUR_LOOP.replace('Ruby Ring\n--------', 'Ruby Ring\n--------\nQuality (Lightning Modifiers): +20% (augmented)\n--------').replace(/(\{[^}]*Lightning, Resistance) \}/, '$1 — 20% Increased }');
const treeOf = (nodes) => L.readTree(TREE, TAKEN, { cls: 'Duelist', base: [11, 11, 7], ascendancy: 'Knight', asc: ASC, nodes });
// The set worn when the panel of 2026-12-27 was read.
const wornSet = () => ({
  weapon: item('PHOENIX'), offhand: item('CHERNOBOG'), helmet: item('VERTEX'), body: item('SOL_VEIL'), gloves: item('SOUL_CARESS'), boots: item('SPARK'), belt: item('SOUL_SNARE'),
  amulet: item('RAGE_BEADS'), ring: [eng.parseItem(HONOUR_Q20), item('SOUL_KNUCKLE')]
});
// Gems of the guide's last stage, with their supports.
const GEMS = [['Summon Squire', ['Engage', 'Skewer', 'Intimidate', "Sniper's Mark", 'Cooldown Recovery II']], ['Honourbound Blade', ['Impale', 'Close Combat II', 'Heavy Swing', 'Heft', 'Culling Strike II']],
  ['Ezomyte Standard', ['Elemental Weakness', 'Magnified Area II', 'Heightened Curse', 'Cold Mastery']], ['Raise Shield', []], ['Magma Barrier', []],
  ['Ancestral Cry', ['Prolonged Duration II', 'Elemental Armament II', 'Fire Exposure', 'Potent Exposure']], ['Blade Conduit', ['Shock', 'Elemental Armament II', 'Innervate', 'Efficiency II']],
  ['Overwhelming Presence', ['Clarity II']], ['Shock and Awe', ['Prolonged Duration II', 'Elemental Armament II', 'Blazing Critical', 'Lifetap']],
  ['Charged Slash', ['Elemental Armament II', 'Rapid Attacks II', 'Efficiency II', "Vorana's Siege", 'Close Combat II']],
  ['Sand Scour', ['Rapid Attacks II', 'Relentless Stun', 'Defensive Stance', 'Efficiency II', 'Enduring Impact II']], ['War Banner', ['Magnified Area II', 'Mobility', 'Clarity I']], ['Time of Need', []]];
const PHASE = { name: 'Endgame', min: 85, max: 100, gems: GEMS, attrs: { str: 80, dex: 50, int: 40 }, gear: { helmet: ['U:The Vertex (equipment)'], weapon: ['+3 to Level of all Attack Skills'] } };
const BUILD = eng.enrichBuild({
  settings: { weaponApsMin: 1.65 }, id: 't', className: 'Duelist', style: 'melee', weaponClasses: { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' }, uniques: ['The Vertex (equipment)'],
  weights: { life: 1, mana: 0.3, spirit: 2, res_fire: 1.2, res_cold: 1.2, res_lightning: 1.2, res_chaos: 0.8, str: 0.87, dex: 0.69, int: 0.64, ms: 4, attack_speed: 3, flat_phys: 2, flat_fire: 2.2, flat_cold: 1.1, flat_lightning: 2.4,
    lvl_melee: 30, lvl_attack: 20, crit_chance: 2, arm_flat: 0.2, arm_pct: 0.85, base_armour: 0.14, base_evasion: 0.09, base_es: 0.08 },
  dpsWeights: { phys: 0.85, lightning: 1, fire: 0.9, cold: 0.45, chaos: 0.25, ele: 0.6 }, phases: [PHASE]
}, { gems: {}, trees: {} });
const PANEL = { res: { fire: 79, cold: 81, lightning: 80, chaos: 79 }, attrs: { str: 141, dex: 113, int: 63 }, life: 2466, spirit: 169 };
// A model with the figures worked out from the set. o overrides any field.
function modelFor(eq, o) {
  const g = L.gearSums(eq).stats, w = L.gearSums(wornSet()).stats, tree = treeOf({ str: 23, dex: 1, int: 3 });
  return L.model(Object.assign({
    equipped: eq, level: 93, build: BUILD, phase: BUILD.phases[0], res: Object.fromEntries(['fire', 'cold', 'lightning', 'chaos'].map((e) => [e, (g['res_' + e] || 0) - (e === 'chaos' ? 0 : 45)])), resFrom: 'panel',
    attrs: Object.fromEntries(['str', 'dex', 'int'].map((k) => [k, tree.attrs[k] + (g[k] || 0)])), attrFrom: 'panel', tree, quest: REWARDS, reserved: 162, charms: 3, panel: { life: 2466, gearLife: w.life, gearStr: w.str || 0 }
  }, o));
}
module.exports = { ITEMS, TAKEN, ASC, TREE, REWARDS, BUILD, PANEL, item, treeOf, wornSet, modelFor };

if (require.main === module) {
  let passed = 0, failed = 0;
  const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got))); } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- the panel of 2026-12-27 ----
  const eq = wornSet(), g = L.gearSums(eq).stats, tree = treeOf(null);
  ok(same(tree.fixed, { str: 26, dex: 16, int: 7 }) && tree.count === 27, 'tree: class base and fixed attributes, 27 attribute nodes', [tree.fixed, tree.count]);
  ok(same(tree.keystones, ['Unwavering Stance', "Giant's Blood"]), 'tree: keystones', tree.keystones);
  ok(tree.stats.arm_pct === 70 && tree.stats.arm_ele === 89 && tree.stats.block === 15 && tree.stats.attack_speed === 1, 'tree: armour 55% and 15% of the ascendancy, 89% to elemental damage, block 15%, attack speed 3 + 3 - 5');
  ok(tree.cond.some((c) => c.key === 'attack_speed' && c.value === 8) && tree.cond.some((c) => c.key === 'attack_speed' && /up to a maximum of 20%/.test(c.cond)), 'tree: attack speed with a condition stays out of the plain sum');
  ok(same(L.solveAttrNodes(PANEL.attrs, g, tree.fixed, 27), { str: 23, dex: 1, int: 3 }), 'attribute nodes of the panel: 23 Strength, 1 Dexterity, 3 Intelligence', L.solveAttrNodes(PANEL.attrs, g, tree.fixed, 27));
  ok(L.solveAttrNodes({ str: 142, dex: 113, int: 63 }, g, tree.fixed, 27) === null && L.solveAttrNodes(PANEL.attrs, g, tree.fixed, 28) === null && L.solveAttrNodes({ str: 141, dex: 113 }, g, tree.fixed, 27) === null && L.solveAttrNodes({ str: 6, dex: 113, int: 63 }, g, tree.fixed, 27) === null, 'attribute nodes: no answer for a rest that is no multiple of 5, a wrong count, a missing or a too low figure');
  const C = modelFor(eq), T = L.totals(C);
  ok(same(T.res, PANEL.res), 'resistances of the set equal the panel: 79, 81, 80, 79', T.res);
  ok(same(T.attrs, PANEL.attrs), 'attributes of the set equal the panel: 141, 113, 63', T.attrs);
  ok(same(T.spirit, { total: 169, reserved: 162, free: 7 }), 'Spirit: 100 from rewards and 69 from gear, 162 reserved, 7 free', T.spirit);
  ok(T.life === 2466 && T.charmSlots === 3 && T.aps === 1.65 && T.apsMin === 1.65, 'Life, 3 charm slots, attack rate at the minimum', T);
  ok(T.deps.length === 1 && T.deps[0].slot === 'helmet' && /removes the attribute requirements/.test(T.deps[0].text), 'The Vertex is a dependency', T.deps);

  // ---- the earlier panel of the same day: Cataclysm Braid, no Intelligence rune, two nodes elsewhere ----
  const eq2 = Object.assign({}, eq, { weapon: item('PHOENIX_BOUGHT'), gloves: item('SOUL_CARESS_BOUGHT'), amulet: item('CATACLYSM_BRAID'), boots: item('SPARK_2'), ring: [item('HONOUR_LOOP'), item('SOUL_KNUCKLE_OLD')] });
  const g2 = L.gearSums(eq2).stats;
  ok(same([g2.res_fire - 45, g2.res_cold - 45, g2.res_lightning - 45, g2.res_chaos], [87, 81, 75, 79]), 'second panel: resistances 87, 81, 75, 79', g2);
  ok(same(L.solveAttrNodes({ str: 138, dex: 101, int: 58 }, g2, tree.fixed, 27), { str: 21, dex: 3, int: 3 }), 'second panel: 21, 3 and 3 attribute nodes', L.solveAttrNodes({ str: 138, dex: 101, int: 58 }, g2, tree.fixed, 27));

  // ---- a scan ----
  const P = L.readPanel(Object.assign({ at: 1, level: 93 }, PANEL), eq, tree);
  ok(same(P.nodes, { str: 23, dex: 1, int: 3 }) && P.gearLife === 1101 && P.gearSpirit === 69 && P.gearRes.fire === 124 && P.gearAttr.dex === 92 && P.at === 1, 'a scan is saved with the gear figures and the node split', P);
  ok(L.readPanel({ attrs: { str: 142, dex: 113, int: 63 } }, eq, tree).nodes === null && !('gearRes' in L.readPanel({ attrs: PANEL.attrs }, eq, tree)), 'a scan with no node split saves none, and no gear figure for a part it did not read');
  const t2 = treeOf({ str: 23, dex: 1, int: 3 });
  ok(t2.nodesFrom === 'panel' && t2.flex === 0 && t2.attrs.str === 141, 'the split fills the attribute nodes', [t2.nodesFrom, t2.flex, t2.attrs]);
  const more = L.readTree(TREE, TAKEN.concat(Object.keys(TREE.nodes).filter((id) => TREE.nodes[id][2] === 6 && !TAKEN.includes(+id)).slice(0, 1).map(Number)), { cls: 'Duelist', base: [11, 11, 7], nodes: { str: 23, dex: 1, int: 3 } });
  ok(more.count === 28 && more.flex === 1 && more.nodesFrom === 'panel', 'a node taken after the scan has no attribute yet', [more.count, more.flex]);
  const moved = L.model(Object.assign({}, C, { equipped: Object.assign({}, eq, { helmet: null }), panel: P }));
  ok(moved.spirit === 149 && moved.life === 2466, 'a panel figure moves with the gear', [moved.spirit, moved.life]);

  // ---- swaps ----
  const v = L.swap(C, 'helmet', item('PLAGUE_DOME'));
  ok(v.hard && /^Without The Vertex all worn equipment needs its attributes again\. Giant's Blood triples/.test(v.breaks[0]), 'The Vertex off: the lost dependency is the first reason', v.breaks);
  ok(same(v.spirit, [169, 149, 162]) && v.breaks.some((t) => /^Spirit falls to 149\. 162 is reserved/.test(t)), 'The Vertex off: a reserved skill turns off', v.spirit);
  const same0 = L.swap(C, 'helmet', eq.helmet);
  ok(!same0.breaks.length && !same0.risks.length && !same0.hard, 'the worn piece against itself breaks nothing', same0);
  const w = L.swap(C, 'boots', item('VORTEX_TRACK'));
  ok(same([w.attrs.int[1], w.res.cold[1], w.res.lightning[1]], [81, 82, 88]) && !w.breaks.length, 'Vortex Track: Intelligence 81, cold 82, lightning 88', w);
  const gl = L.swap(C, 'gloves', null);
  ok(gl.breaks.some((t) => /^Dexterity falls to 83, 3 under the need of Charged Slash level 20, assumed \(86\)/.test(t)), 'gloves off: Dexterity is under the need of the main skill', gl.breaks);
  // Strength 141 has no 5 points to give: Ancestral Cry needs 137 at gem level 18.
  ok(gl.fixes.some((t) => t === '1 attribute passive changed from Intelligence to Dexterity'), 'one attribute passive repairs it, and Strength keeps what a gem with no known level can need', gl.fixes);
  const typed141 = L.swap(modelFor(eq, { gemLevels: { 'Ancestral Cry': 14, 'Magma Barrier': 14, 'Overwhelming Presence': 14 } }), 'gloves', null);
  ok(typed141.fixes.some((t) => t === '1 attribute passive changed from Strength to Dexterity'), 'with the gem levels known the free Strength is used', typed141.fixes);
  const mod = (o) => Object.assign({ need: { str: { need: 86, from: 'main' } }, gems: [['Charged Slash', []], ['Ancestral Cry', []]], more: [], gemLevels: {}, level: 94 }, o);
  ok(L.openText(L.openNeed(mod(), 'str', 141)) === 'Not counted: Ancestral Cry at gem level 18 needs 137' && L.openText(L.openNeed(mod(), 'str', null)) === 'Not counted: Ancestral Cry at gem level 20 needs 157', 'open need: the level the total allows, or the highest one', [L.openText(L.openNeed(mod(), 'str', 141)), L.openText(L.openNeed(mod(), 'str', null))]);
  ok(L.openNeed(mod({ need: { str: { need: 90, from: 'set' } } }), 'str', 141) === null && L.openNeed(mod({ gemLevels: { 'Ancestral Cry': 14 } }), 'str', 141) === null && L.openText(null) === '', 'open need: none for a typed need or a known level');
  const goal = mod({ need: { int: { need: 40, from: 'guide' } }, more: ['Charge Regulation'] });
  ok(L.openText(L.openNeed(goal, 'int', 81)) === 'Not counted: Charge Regulation at gem level 19 needs 80' && L.openNeed(Object.assign({}, goal, { more: [] }), 'int', 81) === null, 'open need: a gem the goals name counts', L.openText(L.openNeed(goal, 'int', 81)));
  const std = mod({ need: { int: { need: 40, from: 'guide' } }, gems: [['Ezomyte Standard', ['Elemental Weakness']]] });
  ok(!L.inUse(std).includes('Elemental Weakness') && L.openNeed(std, 'int', 200) === null && L.inUse(mod({ gems: [['Elemental Weakness', []]] })).includes('Elemental Weakness'), 'open need: a curse in Ezomyte Standard needs nothing', L.inUse(std));
  const b = L.swap(C, 'belt', null);
  ok(same(b.charmSlots, [3, 1, 3]) && b.breaks.some((t) => /^Charm slots fall to 1 for 3 charms/.test(t)), 'belt off: too few charm slots', b);
  const slow = eng.parseItem(ITEMS.PHOENIX.replace(/Attacks per Second: [\d.]+/, 'Attacks per Second: 1.50'));
  ok(L.swap(C, 'weapon', slow).breaks.join() === 'Attack rate 1.50 is under the minimum of 1.65' && same(L.swap(C, 'weapon', slow).aps, [1.65, 1.5, 1.65]), 'a weapon under the attack rate minimum', L.swap(C, 'weapon', slow).breaks);
  ok(!L.swap(modelFor(eq, { apsMin: 1.4 }), 'weapon', slow).breaks.length && !L.swap(modelFor(eq, { style: 'spell' }), 'weapon', slow).breaks.length, 'the minimum is a setting, and does not count for a spell build');
  ok(L.swap(C, 'offhand', null).breaks[0] === 'Magma Barrier needs a shield', 'shield off: Magma Barrier needs one', L.swap(C, 'offhand', null).breaks);
  const am = L.swap(C, 'amulet', item('STORM_BEADS'));
  ok(am.breaks.some((t) => /^Dexterity/.test(t)) === (113 - 29 + 6 < 86) && am.res.lightning[1] === 107, 'amulet swap: figures before and after', am);
  const open = Object.assign({}, eq, { body: item('SOL_VEIL_OLD') });
  const low = L.swap(modelFor(open, { res: { fire: 80, cold: 81, lightning: 80, chaos: 79 } }), 'boots', eng.parseItem(ITEMS.SPARK.replace('+26(', '+9(').replace('+26%', '+9%')));
  ok(low.breaks.some((t) => /^Cold resistance falls to 64%/.test(t)) && low.fixes.join() === 'A +18% Cold Resistance rune in place of one of the 2 runes "36% increased Armour, Evasion and Energy Shield" on Sol Veil. That piece goes from armour 1224 to 1062', 'a resistance gap of one rune: two armour runes are one line, the repair names the rune that goes and the armour it costs', [low.breaks, low.fixes]);
  const free = L.swap(modelFor(Object.assign({}, eq, { body: eng.parseItem(ITEMS.SOL_VEIL_OLD.replace(/36% increased Armour, Evasion and Energy Shield \(rune\)\n-+\n/, '').replace('Armour: 1224', 'Armour: 900')) }), { res: PANEL.res }), 'boots', eng.parseItem(ITEMS.SPARK.replace('+26(', '+9(').replace('+26%', '+9%')));
  ok(free.fixes.join() === 'A +18% Cold Resistance rune in the empty socket of Sol Veil', 'an item with sockets and no rune line has an empty socket', free.fixes);
  const sock = (lines, n) => L.sockets({ body: eng.parseItem('Item Class: Body Armours\nRarity: Rare\nA B\nWarlord Cuirass\n--------\nArmour: 900\n--------\nSockets: ' + 'S '.repeat(n) + '\n--------\nItem Level: 80\n--------\n' + lines.map((l) => l + ' (rune)').join('\n') + '\n--------\n+50 to maximum Life') }).map((s) => (s.rune ? s.count + ' x ' + s.value : 'empty'));
  ok(same([sock(['+36% to Cold Resistance'], 2), sock(['+18% to Cold Resistance'], 2), sock(['+18% to Cold Resistance', '+14% to Fire Resistance'], 2), sock(['+54% to Cold Resistance'], 3), sock(['+36% to Cold Resistance', '+22% to Fire Resistance'], 3), sock([], 2)], [['2 x 18'], ['empty', '1 x 18'], ['1 x 18', '1 x 14'], ['3 x 18'], ['2 x 18', '1 x 22'], ['empty', 'empty']]), 'sockets: equal runes in one line', sock(['+36% to Cold Resistance'], 2));
  ok(!sock(['Regenerate 0.9% of maximum Life per second'], 2).includes('empty'), 'sockets: a line of an unknown number of runes leaves no socket that counts as empty', sock(['Regenerate 0.9% of maximum Life per second'], 2));

  // ---- attribute requirements of the items ----
  const bareHead = Object.assign({}, eq, { helmet: item('SMILING_KNIGHT') }), at = (str, o) => modelFor(bareHead, Object.assign({ attrs: { str, dex: 113, int: 63 }, need: { str: { need: 0 }, dex: { need: 0 }, int: { need: 0 } } }, o));
  const dome = item('PANDEMONIUM_DOME'), rq = L.swap(at(60), 'helmet', dome);
  ok(dome.req.str === 115 && rq.hard && rq.breaks.includes('Pandemonium Dome needs 115 Strength, 60 with this swap'), 'an item that needs more Strength than the character has', rq.breaks);
  ok(!L.swap(at(115), 'helmet', dome).breaks.length && !L.swap(at(113, { flex: 1 }), 'helmet', dome).breaks.length, 'enough Strength, or an attribute passive with no known attribute: no break');
  ok(!L.swap(modelFor(eq, { attrs: { str: 60, dex: 113, int: 63 } }), 'body', eng.parseItem(ITEMS.SOL_VEIL.replace('Requires: Level 80', 'Requires: Level 80, 130 Str'))).breaks.some((t) => /needs/.test(t)), 'The Vertex worn: requirements do not count');
  ok(!L.swap(at(60), 'helmet', eng.parseItem(ITEMS.PANDEMONIUM_DOME + '\n{ Unique Modifier }\nHas no Attribute Requirements')).breaks.some((t) => /needs/.test(t)), 'an item with no attribute requirements of its own');
  const heavy = eng.parseItem(ITEMS.HORROR_BEAK.replace('Requires: Level 75', 'Requires: Level 75, 47 Str, 20 Dex')), tr = L.swap(at(140), 'weapon', heavy);
  ok(tr.attrs.str[1] === 173 && tr.attrs.dex[1] === 80 && !tr.breaks.some((t) => /needs/.test(t)), 'weapon: 173 Strength and 80 Dexterity cover three times 47 and 20', [tr.breaks, tr.attrs]);
  const tr2 = L.swap(at(100), 'weapon', heavy);
  ok(tr2.breaks.includes("Horror Beak needs 141 Strength (tripled by Giant's Blood), 133 with this swap"), "Giant's Blood triples the requirement of a weapon", tr2.breaks);
  const needy = Object.assign({}, bareHead, { boots: eng.parseItem(ITEMS.SPARK.replace('Requires: Level 75', 'Requires: Level 75, 100 Dex')) }), lose = L.swap(modelFor(needy, { attrs: { str: 141, dex: 113, int: 63 } }), 'gloves', null);
  ok(lose.hard && lose.breaks.includes('Pandemonium Spark needs 100 Dexterity, 83 with this swap'), 'attributes lost with one piece: a kept piece that needs them is named', lose.breaks);
  ok(!L.swap(modelFor(needy, { attrs: { str: 141, dex: 90, int: 63 } }), 'gloves', null).breaks.some((t) => /needs 100/.test(t)), 'a need that was not met before the swap is no break of the swap');

  // ---- percent lines on attributes ----
  const ringDex = eng.parseItem(ITEMS.WRATH_NAIL.replace('+30(28-30) to Intelligence', '15(5-15)% increased Dexterity')), withPct = Object.assign({}, eq, { ring: [eq.ring[0], ringDex] });
  const po = L.swap(modelFor(withPct, { attrs: { str: 141, dex: 97, int: 63 } }), 'ring', item('SOUL_KNUCKLE'), 1), off = L.gearSums({ ring: [item('SOUL_KNUCKLE')] }).stats.dex || 0;
  ok(po.attrs.dex[1] === Math.round(97 / 1.15 + off) && po.breaks.some((t) => /^Dexterity falls to/.test(t)), 'a ring with 15% increased Dexterity off: Dexterity falls', [po.attrs, po.breaks]);
  const onto = L.swap(modelFor(eq), 'ring', ringDex, 1);
  ok(onto.attrs.dex[1] === Math.round((113 - off) * 1.15), 'and on: 15% of the whole sum', onto.attrs);
  ok(L.readPanel({ attrs: { str: 141, dex: 97, int: 63 } }, withPct, tree).attrPct.dex === 15 && L.readPanel({ attrs: PANEL.attrs }, eq, tree).attrPct.dex === 0, 'a scan keeps the percent lines it was read with');
  const str = L.swap(modelFor(Object.assign({}, eq, { weapon: item('HORROR_BEAK') }), { attrs: { str: 137, dex: 113, int: 63 } }), 'weapon', eng.parseItem(ITEMS.HORROR_BEAK.replace(/\+33(\([^)]*\))? to Strength/, '+21 to Strength')));
  ok(str.risks.length === 1 && /^Strength 137 to 125: .*Magma Barrier.* gem level 16 at most, 18 before/.test(str.risks[0]) && !str.breaks.some((t) => /^Strength/.test(t)), 'Strength 137 to 125: a Strength gem of level 17 or 18 turns off', str.risks);
  const known = L.swap(modelFor(eq, { gemLevels: { 'Magma Barrier': 18 } }), 'ring', item('WRATH_NAIL'), 1);
  ok(!known.breaks.some((t) => /^Strength/.test(t)), 'a gem with a known level that still runs gives no break');

  // ---- gems ----
  ok(same([L.gemNeed(50, 14), L.gemNeed(50, 15), L.gemNeed(50, 19), L.gemNeed(50, 20)], [57, 62, 80, 86]), 'gem need, half of one attribute: 57, 62, 80, 86 as on poe2db');
  ok(same([L.gemNeed(100, 4), L.gemNeed(100, 8), L.gemNeed(100, 20), L.gemNeed(75, 8), L.gemNeed(25, 8), L.gemNeed(75, 20), L.gemNeed(25, 20)], [21, 48, 157, 38, 17, 122, 48]), 'gem need, other shares: Magma Barrier, Overwhelming Presence, Time of Need as on poe2db');
  ok(L.gemNeed(0, 20) === 0 && L.gemNeed(50, 1) === 0 && L.maxGemLevel(93) === 20 && L.maxGemLevel(84) === 19 && L.maxGemLevel(1) === 1, 'no share, low levels, the highest gem level of a character level');
  ok(L.gemLevelAt(100, 137) === 18 && L.gemLevelAt(100, 125) === 16 && L.gemLevelAt(50, 79) === 18 && L.gemLevelAt(50, 80) === 19, 'highest gem level for an amount of an attribute');
  const n = L.attrNeeds({ guide: { str: 80, dex: 50, int: 40 }, gems: GEMS, main: 'Charged Slash', level: 93 });
  ok(n.str.need === 86 && n.dex.need === 86 && n.int.need === 40 && n.dex.why === 'Charged Slash level 20, assumed' && n.int.from === 'guide', 'needs: the main skill at level 20, the guide figure for Intelligence', n);
  ok(L.attrNeeds({ guide: { str: 80 }, typed: { dex: 90 }, gems: GEMS, main: 'Charged Slash', level: 93 }).dex.need === 90 && L.attrNeeds({ typed: { str: 60 }, gems: GEMS, main: 'Charged Slash', level: 93 }).str.need === 60, 'a typed need takes the place of the others');
  const sup = { str: 0, dex: 0, int: 0 };
  for (const [, list] of GEMS) for (const s of list) if (L.GEMS.supports[s]) sup[L.GEMS.supports[s]] += L.GEMS.supportNeed;
  ok(same(sup, { str: 80, dex: 50, int: 40 }), 'the guide figure is the sum of its support gems: 80, 50, 40', sup);
  ok(L.mainSkill(BUILD, BUILD.phases[0]) === 'Charged Slash' && L.mainSkill({ settings: { mainSkill: 'Sunder' } }, PHASE) === 'Sunder', 'main skill: the attack with a damage table, or the setting');

  // ---- Spirit and rewards ----
  ok(L.spiritCost(GEMS) === 150, 'Spirit of the guide\'s gems with their supports: 150', L.spiritCost(GEMS));
  ok(same(L.spiritPair('Life\n2466/2466\nSpirit\n634/634\n4/166\n212', 166), { free: 4, total: 166, reserved: 162 }) && same(L.spiritPair('529/529\nSpirit-Qe\n7/169\n00 04', 169), { free: 7, total: 169, reserved: 162 }), 'Spirit pair of a scan: free and total');
  const guess = L.totals(modelFor(eq, { reserved: null }));
  ok(guess.spirit.reserved === 150 && guess.spirit.free === null, 'Spirit with no scan: 150 of the guide is a minimum, no free figure', guess.spirit);
  ok(L.spiritPair('Spirit\n634/634', 169) === null && L.spiritPair('7/169', 169) === null && L.spiritPair('Spirit\n9/7', 7) === null, 'no Spirit pair: another figure, no label, free over total');
  ok(REWARDS.spirit === 100 && REWARDS.arm_pct === 60 && REWARDS.charm_slots === 1 && REWARDS.life === 20, 'rewards: 100 Spirit, 60% armour, 1 charm slot', REWARDS);
  ok(L.questTotals([{ act: 'Act 1', reward: '+30 to Spirit', done: true }, { act: 'Act 3', reward: '+30 to Spirit', done: false }], false).spirit === 30 && L.questTotals([{ act: 'Act 1', reward: '+30 to Spirit', done: false, manual: true }], true).spirit === 0, 'rewards count when done, or after the campaign unless unticked');

  // ---- the quest list of a guide ----
  const game = [['Act 4', 'Halls of the Dead', "Tasalio's Test", '+5% to Cold Resistance'], ['Act 3', 'The Venom Crypts', 'Venom Draught', '25% increased Stun Threshold'], ['Interlude', 'The Khari Crossing', 'Molten Shrine', '5% increased Maximum Life']];
  const qs = L.questList(game, [['Act 4', 'Halls of the Dead', "Tasalio's Test", '+5 to Intelligence'], ['Act 3', 'The Venom Crypts', 'Venom Draught', '30% increased Elemental Ailment Threshold'], ['Act 7', 'New Area', 'New Quest', '+10 to Spirit']]);
  ok(same(qs.map((q) => [q.key, q.reward, q.listed]), [["Halls of the Dead|Tasalio's Test", '+5% to Cold Resistance', true], ['The Venom Crypts|Venom Draught', '30% increased Elemental Ailment Threshold', true], ['New Area|New Quest', '+10 to Spirit', true], ['The Khari Crossing|Molten Shrine', '5% increased Maximum Life', false]]),
    'quest list: the reward of the game counts, the choice of the guide stays, a quest the guide leaves out is on no list', qs);
  ok(L.questTotals(qs, true).life_pct === 5 && L.questTotals(qs, false).life_pct === 0 && L.questList(game, null).every((q) => q.listed) && L.questList(game, []).length === 3, 'quest list: the Life of a quest the guide leaves out counts after the campaign', L.questTotals(qs, true));

  // ---- critical damage lines ----
  const crit = (t) => L.linesOf(t).map((s) => [s.key, s.value]).join();
  ok(crit('+26% to Critical Damage Bonus') === 'crit_dmg,26' && ['26% increased Critical Damage Bonus', '26% increased Critical Damage Bonus for Attack Damage', '26% increased Critical Damage Bonus with Swords', 'Notable Passive Skills in Radius also grant 26% increased Critical Damage Bonus'].every((t) => crit(t) === 'crit_dmg_pct,26'), 'critical damage: "increased" raises the whole bonus, with a condition and from a jewel radius too', ['26% increased Critical Damage Bonus with Swords', 'Notable Passive Skills in Radius also grant 26% increased Critical Damage Bonus'].map((t) => L.linesOf(t)));

  // ---- a copied gem ----
  const gem = (name, level, need, more) => eng.parseItem(['Item Class: Skill Gems', 'Rarity: Gem', name, '--------', 'Attack, Melee', 'Level: ' + level, 'Quality: +20% (augmented)', '--------', 'Requires: Level ' + need, '--------', 'A line.'].concat(more || []).join('\n'));
  const copy = (it, o) => { const c = L.gemCopy(it, BUILD, Object.assign({ level: 93 }, o)); return c && [c.name, c.sets, c.level, c.quality, c.why]; };
  ok(same(copy(gem('Charged Slash', 20, 90)), ['Charged Slash', true, 20, 20, '']), 'gem: level and quality', copy(gem('Charged Slash', 20, 90)));
  ok(same(copy(gem('Charged Slash', 20, 90, ['--------', 'Note: ~b/o 1 divine'])).slice(1), [false, null, 20, 'It has a price note']) && copy(gem('Whirlwind', 20, 90))[4] === 'Not in this build' && copy(item('PLAGUE_DOME')) === null, 'gem: a price note, another gem and an item set nothing');
  ok(copy(gem('Charged Slash', 23, 90))[2] === 20, 'gem: levels from gear in the text do not count', copy(gem('Charged Slash', 23, 90)));
  ok(copy(gem('Charged Slash', 20, 90), { level: 80 })[2] === null && copy(gem('Charged Slash', 9, 36), { gemLevels: { 'Charged Slash': 20 }, gemCopies: { 'Charged Slash': { level: 20 } } })[2] === null && same(copy(gem('Charged Slash', 9, 31), { gemLevels: { 'Charged Slash': 20 } }).slice(1), [true, null, 20, 'Level 9 copied. Level 20 is typed and stays']) && copy(gem('Charged Slash', 20, 90), { gemLevels: { 'Charged Slash': 9 } })[2] === 20, 'gem: over the character level and under the known level it leaves the level, read or typed. A higher copy replaces it', copy(gem('Charged Slash', 9, 31), { gemLevels: { 'Charged Slash': 20 } }));
  const why = (levels) => L.attrNeeds({ guide: {}, gems: [['Charged Slash', []]], main: 'Charged Slash', level: 93, gemLevels: levels }).str.why;
  ok(why({}) === 'Charged Slash level 20, assumed' && why({ 'Charged Slash': 20 }) === 'Charged Slash level 20', 'needs: a level nobody read or typed is named as assumed', [why({}), why({ 'Charged Slash': 20 })]);
  ok(same(L.stageLevels({ 'Charged Slash': 20, Cleave: 9, Leap: 5 }, { 'Charged Slash': { level: 20 }, Cleave: { level: 9 } }, [['Charged Slash', []]]), { 'Charged Slash': 20, Leap: 5 }), 'gem levels: a copied gem of another stage does not count, a typed level does');
  ok(same(L.stageLevels({ 'Elemental Weakness': 17, 'Charged Slash': 20 }, {}, [['Charged Slash', []], ['Ezomyte Standard', ['Elemental Weakness']]]), { 'Charged Slash': 20 }) && same(L.stageLevels({ 'Elemental Weakness': 17 }, {}, [['Elemental Weakness', []]]), { 'Elemental Weakness': 17 }), 'gem levels: the level of a gem that needs nothing in its socket sets no need');

  // ---- jewels ----
  const jewel = (name, lines, base) => eng.parseItem(['Item Class: Jewels', 'Rarity: Rare', name, base || 'Ruby', '--------', 'Item Level: 80', '--------', ...lines].join('\n'));
  const J = [jewel('Plain Prism', ['10% increased Attack Damage', '+5% to Cold Resistance']), jewel('Weak Prism', ['2% increased Attack Damage'])], eqJ = Object.assign({}, eq, { jewel: J });
  const CJ = modelFor(eqJ), sw = L.swap(CJ, 'jewel', jewel('New Prism', ['+9% to Cold Resistance']), 0), dJ = L.gearSums(eqJ).stats, d0 = L.gearSums(eq).stats;
  ok(dJ.res_cold - d0.res_cold === 5 && L.withPiece(eqJ, 'jewel', J[1], 0).jewel.length === 2 && sw.res.cold[1] - sw.res.cold[0] === 4, 'jewels: their stats count, a swap changes one of them', sw.res);
  ok(tree.sockets.length === 3 && tree.radius && tree.count === 27, 'tree: 3 jewel sockets taken', tree.sockets);
  const rad = eng.parseItem(['Item Class: Jewels', 'Rarity: Rare', 'Ring Prism', 'Time-Lost Ruby', '--------', 'Radius: Small', '--------', 'Item Level: 80', '--------', 'Small Passive Skills in Radius also grant 2% increased Attack Damage'].join('\n')), inR = L.inTreeOf(CJ, 'jewel', rad), sum = (it) => L.itemSums(it, 'jewel').stats.dmg_pct || 0;
  ok(!rad.inRadius && inR.inRadius && inR.inRadius.small >= 0 && inR.inRadius.notable >= 0 && inR !== rad && sum(rad) === 0 && sum(inR) === 2 * inR.inRadius.small && inR.inRadius.small > 0, 'radius jewel: with no tree its lines count nothing, in the tree they count for each small passive in the radius', [rad.inRadius, inR.inRadius, L.itemSums(inR, 'jewel').stats]);

  // ---- attributes that are not known ----
  const Cu = Object.assign(modelFor(eq, { panel: null }), { attrKnown: false, attrLow: { str: 26, dex: 100, int: 48 }, attrHigh: { str: 161, dex: 243, int: 183 } });
  const tu = L.totals(Cu), gl2 = L.swap(Cu, 'gloves', Object.assign({}, eq.gloves, { mods: [] }), 0);
  ok(tu.attrKnown === false && same(tu.attrRange, { str: [26, 161], dex: [100, 243], int: [48, 183] }) && tu.lifeRange && tu.lifeRange[0] <= tu.lifeRange[1], 'totals: ranges in place of figures', [tu.attrRange, tu.lifeRange]);
  const ri = L.swap(Cu, 'ring', null, 0).risks, rs = L.swap(Object.assign({}, Cu, { equipped: Object.assign({}, eq, { belt: eng.parseItem(eq.belt.raw + '\n{ Suffix Modifier "of the Goliath" (Tier: 3) — Attribute }\n+25 to Strength') }) }), 'belt', null, 0).risks;
  ok(ri.some((t) => /^Intelligence falls by 29\. .*The need is 40, the guide figure\. Not counted: Time of Need at gem level 20 needs 48$/.test(t)) && rs.some((t) => /^Strength falls by \d+\. .*The need is 86 for Charged Slash level 20, assumed\. Not counted: Magma Barrier, Ancestral Cry and Overwhelming Presence at gem level 20 need 157$/.test(t)), 'swap: with no known total the risk names the gems that are not counted', [ri, rs]);
  ok(gl2.attrs === null && !gl2.breaks.some((t) => /^(?:Strength|Dexterity|Intelligence) falls to \d+, /.test(t)), 'swap: with no known total no figure is under a need', [gl2.breaks, gl2.risks]);
  const Cl = Object.assign(modelFor(eq), { attrKnown: false, attrLow: { str: 26, dex: 40, int: 48 }, attrHigh: { str: 161, dex: 87, int: 183 } }), gl3 = L.swap(Cl, 'gloves', Object.assign({}, eq.gloves, { mods: [] }), 0), dexOf = (L.itemSums(eq.gloves, 'gloves').stats.dex || 0);
  ok(!dexOf || gl3.breaks.some((t) => t === 'Dexterity falls to ' + (87 - dexOf) + ' at most. The need is 86 for Charged Slash level 20, assumed'), 'swap: the highest total under the need is a break', [dexOf, gl3.breaks]);
  const least = L.leastAttrs(eq, tree, { 'Charged Slash': 20 });
  ok(least.dex.need >= 86 && /Charged Slash/.test(least.dex.why) && L.leastAttrs(eq, tree, {}).dex.need < 86, 'lower limit: a gem with a known level', least);

  // ---- repairs share one state ----
  const part = L.swap(C, 'ring', eng.parseItem('Item Class: Rings\nRarity: Rare\nA B\nIron Ring\n--------\nItem Level: 80\n--------\n+20 to maximum Life'), 1);
  ok(part.repairs.length === new Set(part.repairs.map((x) => x.item.name + '|' + x.from + '|' + part.repairs.filter((y) => y.item === x.item && y.from === x.from).indexOf(x))).size && (!part.fixes.length || part.left.length + part.repairs.length >= 1), 'repairs: data for each rune, the breaks with no change are listed', [part.fixes, part.left]);

  // ---- little data ----
  const bare = L.model({ equipped: {}, level: 20 }), bt = L.totals(bare);
  ok(bt.res === null && bt.attrs === null && bt.spirit === null && bt.charmSlots === null && bt.life === null, 'nothing known: no figure', bt);
  ok(!L.swap(bare, 'helmet', item('PLAGUE_DOME')).breaks.length, 'nothing known: no break');
  ok(L.linesOf('+3% to Maximum Fire Resistance') && L.gearSums({ ring: [eng.parseItem('Item Class: Rings\nRarity: Rare\nA B\nRuby Ring\n--------\nItem Level: 80\n--------\n+3% to Maximum Fire Resistance\n+1% to all Maximum Elemental Resistances')] }).maxRes.fire === 4, 'maximum resistance by element');

  { // ---- builds of other classes ----
    // ---- Spirit of the skills of other builds. The costs are in data/gem-needs.json, its sources are named there ----
    const N = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'gem-needs.json'), 'utf8')), cost = (gems, lv, level) => L.spiritCost(gems, lv || {}, level || 94);
    ok(cost([['Herald of Ice', []]]) === N.spirit['Herald of Ice'] && cost([['Archmage', []]]) === N.spirit.Archmage && cost([['Herald of Ice', []], ['Herald of Thunder', []], ['Raging Spirits', []]]) === 90, 'Spirit: Heralds, Archmage and Raging Spirits', [cost([['Herald of Ice', []]]), cost([['Archmage', []]])]);
    const snipe = N.spiritByLevel['Skeletal Sniper'];
    ok(snipe.length === 40 && cost([['Skeletal Sniper', []]], { 'Skeletal Sniper': 5 }) === snipe[4] && cost([['Skeletal Sniper', []]]) === snipe[L.maxGemLevel(94) - 1], 'Spirit: a minion by its gem level, the highest usable level when it is not known', [snipe[4], cost([['Skeletal Sniper', []]])]);
    ok(cost([['Blasphemy', ['Despair']]]) === N.spiritPer.Blasphemy && cost([['Blasphemy', ['Despair', 'Enfeeble']]]) === 2 * N.spiritPer.Blasphemy && cost([['Skeletal Warrior', []]]) === 0, 'Spirit: Blasphemy for each curse, the first Skeletal Warriors are free');
    ok(JSON.stringify(L.spiritOpen([['Made-up Skill', ['Made-up Support']], ['Herald of Ice', []], ['Skeletal Sniper', []], ['Spark', ['Controlled Destruction']]])) === '["Made-up Skill"]', 'Spirit: a skill with no gem data has no known cost', L.spiritOpen([['Made-up Skill', ['Made-up Support']]]));
    const names = Object.keys(N.spirit).concat(Object.keys(N.spiritByLevel), Object.keys(N.spiritPer)), persistent = Object.entries(L.TAGS).filter(([, g]) => !g.support && (g.tags || []).includes('persistent')).map(([n]) => n);
    ok(names.every((n) => L.TAGS[n] || N.skills[n]) && persistent.every((n) => names.includes(n) || N.spiritNone.includes(n) || L.spiritOpen([[n, []]]).includes(n) || require(path.join(ROOT, 'src', 'gemData')).spiritOf(n, { level: 20, supports: [], sockets: 1 }).amount != null), 'Spirit: each persistent skill has a cost, or is in the list of the ones with no figure, or is named as not known', names.filter((n) => !L.TAGS[n] && !N.skills[n]));
    const unknown = L.totals(L.model({ equipped: { belt: null }, level: 90, spirit: 100, phase: { gems: [['Made-up Skill', []], ['Herald of Ice', []], ['Skeletal Sniper', []]] } })).spirit, scanned = L.totals(L.model({ equipped: {}, level: 90, spirit: 100, reserved: 60, phase: { gems: [['Made-up Skill', []]] } })).spirit;
    ok(unknown && unknown.open.join() === 'Made-up Skill' && unknown.each.join() === 'Skeletal Sniper' && unknown.free === null && scanned && scanned.free === 40 && !scanned.open, 'Spirit: the totals name what is not known, a scan of the reserve replaces it', [unknown, scanned]);
    // A made-up sceptre: the Spirit figure of the item has its own line in it.
    const sceptre = eng.parseItem('Item Class: Sceptres\nRarity: Rare\nTest Sceptre\nOmen Sceptre\n--------\nSpirit: 144 (augmented)\n--------\nItem Level: 80\n--------\n44% increased Spirit\n+30 to maximum Mana');
    ok(L.itemSums(sceptre, 'weapon').stats.spirit === 144, 'Spirit: the figure of a sceptre counts once', L.itemSums(sceptre, 'weapon').stats.spirit);

    // ---- the attack rate minimum by the main weapon ----
    const least = (style, weaponClasses, apsMin) => L.model({ equipped: {}, level: 90, style, apsMin, build: { style, weaponClasses } }).apsMin;
    ok(least('melee', { 'Two Hand Swords': 'weapon' }) === 0 && least('melee', { Quarterstaves: 'weapon' }) === 0 && least('ranged', { Bows: 'weapon' }) === 0 && least('melee', { Daggers: 'weapon' }, 1.4) === 1.4 && least('spell', { Wands: 'weapon' }, 1.4) === 0, 'attack rate: none without a figure in the build data, a typed figure for each attack build');

    // ---- Chaos Inoculation ----
    const inoc = L.totals(L.model({ equipped: wornSet(), level: 90, attrs: { str: 50, dex: 50, int: 50 }, tree: Object.assign({}, treeOf(null), { keystones: ['Chaos Inoculation'] }) }));
    ok(inoc.life === 1 && inoc.immune === true && L.totals(L.model({ equipped: wornSet(), level: 90, attrs: { str: 50, dex: 50, int: 50 }, tree: treeOf(null) })).life > 1000, 'Chaos Inoculation: Life is 1', [inoc.life, inoc.immune]);
  }

  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}
