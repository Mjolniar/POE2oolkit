'use strict';
// Precursor Tablet modifiers for the craft simulation (src/craftSim.js). Game 1.0.1.
// Modifier texts and value ranges: poe2db.tw/us/Tablet, read 2026-12-26 (90 modifiers, all modifier level 1).
// Which tablet type holds which suffix: sorted here by the mechanic the line names. The counts match the 0.5.5
// tablet guide of exiledbench.com: 13 prefixes and 11 suffixes on every type, 7 own suffixes on Breach and Temple,
// 8 on Overseer, 9 on Abyss, Delirium and Ritual, 13 on Expedition, none on Irradiated.
// Roll weights: none are published (poe2db: the game files hold no weights for tablets). Every modifier counts the
// same here. This is an assumption, and counts refute it for four lines: data/craft-weights.json (tablets) holds their weight, and
// src/craftRules.js puts it on the line.
// A row: [side, text, value ranges, tablet types ('*' is every type), group, trade stat number].
// Two modifiers of one group do not roll on the same tablet (the additional and the chance line of one content).
// Stat numbers are from data/trade-stats.json. '' where the trade site files the line under the opposite wording. That filter
// needs a negative value, which was not tried on the trade site: costs reduced Tribute (Deferring 1345835998, Rerolling
// 2282052746 "costs #% increased tribute"), dissipates slower (3350944114 "dissipates #% faster").
const TYPES = ['Abyss', 'Breach', 'Delirium', 'Expedition', 'Irradiated', 'Overseer', 'Ritual', 'Temple'];
const ROWS = [
  ['p', '#% increased Rarity of Items found in Map', [[8, 12]], '*', '', '2306002879'],
  ['p', 'Map contains # additional Summoning Circles', [[1, 1]], '*', 'circle', '2839545956'],
  ['p', 'Map is inhabited by # additional Rogue Exiles', [[1, 1]], '*', 'exile', '3550168289'],
  ['p', 'Map contains # additional Azmeri Spirits', [[1, 1]], '*', 'spirit', '358129101'],
  ['p', 'Map contains # additional Essences', [[1, 1]], '*', 'essence', '395808938'],
  ['p', 'Monsters have #% increased Effectiveness', [[10, 15]], '*', '', '2065500219'],
  ['p', 'Map contains # additional Rare Chests', [[2, 3]], '*', '', '231864447'],
  ['p', '#% increased Gold found in Map', [[25, 35]], '*', '', '1276056105'],
  ['p', 'Map has #% increased Monster Rarity', [[15, 20]], '*', '', '4142653832'],
  ['p', '#% increased Experience gain in Map', [[12, 18]], '*', '', '57434274'],
  ['p', 'Map has #% increased number of Rare Monsters', [[25, 35]], '*', '', '3793155082'],
  ['p', 'Map has #% increased Magic Monsters', [[30, 40]], '*', '', '3873704640'],
  ['p', '#% increased Pack Size in Map', [[5, 7]], '*', '', '2017682521'],

  ['s', 'Map has #% increased chance to contain a Summoning Circle', [[70, 100]], '*', 'circle', '267210597'],
  ['s', 'Unique Monsters have # additional Rare Modifiers', [[1, 1]], '*', '', '3371085671'],
  ['s', 'Map has # additional random Modifiers', [[1, 1]], '*', '', '588512487'],
  ['s', 'Map has #% increased chance to contain Rogue Exiles', [[70, 100]], '*', 'exile', '1352729973'],
  ['s', 'Map has #% increased chance to contain Azmeri Spirits', [[70, 100]], '*', 'spirit', '3815617979'],
  ['s', 'Map has #% increased chance to contain Essences', [[70, 100]], '*', 'essence', '1825943485'],
  ['s', 'Map contains # additional Strongboxes', [[1, 1]], '*', 'strongbox', '3240183538'],
  ['s', 'Map has #% increased chance to contain Strongboxes', [[70, 100]], '*', 'strongbox', '4279535856'],
  ['s', 'Map contains # additional Shrines', [[1, 1]], '*', 'shrine', '1468737867'],
  ['s', 'Map has #% increased chance to contain Shrines', [[70, 100]], '*', 'shrine', '689816330'],
  ['s', '#% increased Quantity of Waystones found in Map', [[30, 40]], '*', '', '2777224821'],

  ['s', 'Breaches in Map have #% increased Pack Size', [[5, 15]], 'Breach', '', '1210760818'],
  ['s', '#% increased Effectiveness of Rare Breach Monsters in Map', [[5, 20]], 'Breach', '', '2895378479'],
  ['s', 'Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised', [[1, 2]], 'Breach', '', '3762913035'],
  ['s', 'Unstable Breaches in Map have #% increased chance to contain Vruun, Marshal of Xesht', [[20, 50]], 'Breach', '', '2433436306'],
  ['s', 'Wombgifts have #% chance to drop one Level higher in Map', [[10, 30]], 'Breach', '', '2889272422'],
  ['s', '#% increased Quantity of Wombgifts found in Map', [[30, 60]], 'Breach', '', '472809816'],
  ['s', '#% increased Quantity of Hiveblood found in Map', [[30, 60]], 'Breach', '', '2778285247'],

  ['s', 'Ritual Favours in Map have #% increased chance to be Omens', [[35, 70]], 'Ritual', '', '4219853180'],
  ['s', 'Revived Monsters from Ritual Altars in Map have #% increased chance to be Rare', [[25, 40]], 'Ritual', '', '3979184174'],
  ['s', 'Revived Monsters from Ritual Altars in Map have #% increased chance to be Magic', [[35, 70]], 'Ritual', '', '1031644647'],
  ['s', 'Favours Rerolled at Ritual Altars in Map have #% chance to cost no Tribute', [[3, 6]], 'Ritual', '', '937291386'],
  ['s', 'Ritual Altars in Map allow rerolling Favours # additional times', [[1, 3]], 'Ritual', '', '120737942'],
  ['s', 'Favours Deferred at Ritual Altars in Map reappear #% sooner', [[25, 40]], 'Ritual', '', '28208665'],
  ['s', 'Deferring Favours at Ritual Altars in Map costs #% reduced Tribute', [[20, 30]], 'Ritual', '', ''],
  ['s', 'Rerolling Favours at Ritual Altars in Map costs #% reduced Tribute', [[20, 30]], 'Ritual', '', ''],
  ['s', 'Monsters Sacrificed at Ritual Altars in Map grant #% increased Tribute', [[18, 30]], 'Ritual', '', '159726667'],

  ['s', 'Delirium Fog in Map spawns #% increased Fracturing Mirrors', [[15, 30]], 'Delirium', '', '551040294'],
  ['s', 'Delirium Fog in Map spawns #% increased Mirror Shards', [[12, 26]], 'Delirium', '', '900933517'],
  ['s', 'Delirium Encounters in Map are #% more likely to spawn Unique Bosses', [[15, 30]], 'Delirium', '', '3962960008'],
  ['s', 'Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for # seconds', [[3, 5]], 'Delirium', '', '2323782229'],
  ['s', 'Delirium Fog in Map applies #% increased Deliriousness to Players', [[15, 30]], 'Delirium', '', '1769611692'],
  ['s', 'Delirium Fog in Map dissipates #% slower', [[20, 30]], 'Delirium', '', ''],
  ['s', 'Delirium Fog in Map lasts # additional seconds before dissipating', [[6, 12]], 'Delirium', '', '3226351972'],
  ['s', '#% increased Stack size of Simulacrum Splinters found in Map', [[15, 30]], 'Delirium', '', '3836551197'],
  ['s', 'Delirium Monsters in Map have #% increased Pack Size', [[15, 30]], 'Delirium', '', '3465791711'],

  ['s', 'Abyss Pits in Map are twice as likely to have Rewards', [[1, 1]], 'Abyss', '', '4256531808'],
  ['s', '#% increased chance for Desecrated Currency from Abysses in Map', [[20, 30]], 'Abyss', '', '1710200734'],
  ['s', '#% increased chance for Abyssal monsters in Map to have Abyssal Modifiers', [[20, 30]], 'Abyss', '', '2789248444'],
  ['s', 'Map has #% chance to contain four additional Abysses', [[20, 40]], 'Abyss', 'abyss', '2890355696'],
  ['s', 'Map contains # additional Abysses', [[1, 1]], 'Abyss', 'abyss', '3490187949'],
  ['s', 'Abysses in Map have #% increased chance to lead to an Abyssal Depths', [[10, 20]], 'Abyss', '', '2722831300'],
  ['s', 'Abyssal Monsters have #% increased Effectiveness for each closed Pit, up to 100%', [[8, 12]], 'Abyss', '', '664606484'],
  ['s', '# additional Rare Monsters are spawned from Abysses in Map', [[2, 3]], 'Abyss', '', '243380454'],
  ['s', 'Abysses in Map spawn #% increased Monsters', [[20, 30]], 'Abyss', '', '944630113'],

  ['s', '#% increased chance Vaal Beacon Chests are Rare in Map', [[30, 60]], 'Temple', '', '2514439422'],
  ['s', '#% chance to add a Vaal Beacon Unique Monster to the Map', [[10, 25]], 'Temple', '', '3937291366'],
  ['s', '#% chance to gain an additional Crystal from Vaal Beacons in Map', [[5, 10]], 'Temple', '', '1940774881'],
  ['s', '#% increased chance Vaal Beacons summon additional Monsters in Map', [[25, 50]], 'Temple', '', '632698321'],
  ['s', '#% chance for an extra packs of Monsters around Vaal Beacons in Map', [[30, 60]], 'Temple', 'packs', '1359775981'],
  ['s', '# extra packs of Monsters around Vaal Beacons in Map', [[1, 1]], 'Temple', 'packs', '3294218801'],
  ['s', '#% increased Pack Size for Monsters around Vaal Beacons in Map', [[10, 30]], 'Temple', '', '890040946'],

  ['s', '#% increased Expedition Explosive Area of Effect in Map', [[5, 10]], 'Expedition', '', '3039133122'],
  ['s', 'Expeditions contain # Additional Bosses encased in ice in Map', [[1, 1]], 'Expedition', '', '1183698646'],
  ['s', 'Verisium Remnants have +#% chance to add an additional Runic Modifier in Map', [[25, 35]], 'Expedition', '', '3871299443'],
  ['s', 'Expeditions have +#% Surpassing chance to Duplicate Runic Monsters in Map', [[30, 40]], 'Expedition', '', '779964546'],
  ['s', 'Expeditions have +#% Surpassing chance to contain an additional Verisium Remnant', [[30, 40]], 'Expedition', '', '3653794255'],
  ['s', 'Expeditions contain # Vaal Relics in Map', [[1, 2]], 'Expedition', '', '2852112245'],
  ['s', 'Expeditions contain # buried Strongboxes in Map', [[1, 2]], 'Expedition', '', '181823691'],
  ['s', '#% increased Expedition Monster Rarity in Map', [[15, 25]], 'Expedition', '', '2905096233'],
  ['s', 'Expeditions contain # Additional Verisium Sentries in Map', [[1, 2]], 'Expedition', '', '1109460697'],
  ['s', 'The first # unearthed Runic Monsters will be Rare Monsters in Map', [[1, 2]], 'Expedition', '', '3963944561'],
  ['s', 'Monsters from Verisium Remnants drop #% increased Verisium', [[15, 25]], 'Expedition', '', '3520418269'],
  ['s', 'Map contains #% increased number of Runic Monster Markers', [[15, 25]], 'Expedition', '', '1640965354'],
  ['s', '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map', [[15, 25]], 'Expedition', '', '1083387327'],

  ['s', '#% increased Quantity of Waystones dropped by Map Bosses', [[18, 30]], 'Overseer', '', '1457896329'],
  ['s', 'Map contains # additional Azmeri Spirits', [[1, 2]], 'Overseer', 'spirit', '358129101'],
  ['s', 'Map contains # additional Essences', [[1, 2]], 'Overseer', 'essence', '395808938'],
  ['s', 'Map contains # additional Shrines', [[1, 2]], 'Overseer', 'shrine', '1468737867'],
  ['s', 'Map contains # additional Strongboxes', [[1, 2]], 'Overseer', 'strongbox', '3240183538'],
  ['s', 'Map Bosses grant #% increased Experience', [[40, 80]], 'Overseer', '', '3860150265'],
  ['s', '#% increased Quantity of Items dropped by Map Bosses', [[13, 20]], 'Overseer', '', '3119172063'],
  ['s', '#% increased Rarity of Items dropped by Map Bosses', [[35, 60]], 'Overseer', '', '4255069232']
];

// The modifier list of one tablet type: [{ side, name, ranges, group, id }]. An Overseer line that repeats a line of
// every type (1 to 2 additional Shrines against 1 additional Shrine) takes the place of that line.
function poolOf(type) {
  const own = ROWS.filter((r) => r[3] === type);
  const taken = new Set(own.map((r) => r[0] + '|' + r[1]));
  return ROWS.filter((r) => r[3] === type || (r[3] === '*' && !taken.has(r[0] + '|' + r[1])))
    .map((r) => ({ side: r[0], name: r[1], ranges: r[2], group: r[4], id: r[5] ? 'explicit.stat_' + r[5] : '' }));
}
const baseName = (type) => type + ' Tablet';
const typeOf = (base) => TYPES.find((t) => baseName(t) === base) || '';

module.exports = { TYPES, ROWS, poolOf, baseName, typeOf };
