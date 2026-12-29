'use strict';
// Builds data/flask-mods.json: charm and flask bases, modifier tiers, unique charms and flasks, charm slot sources.
// Usage: node scripts/build-flask-mods.js [out.json]
// Inputs on disk
//   data/repoe/mods.min.json, data/repoe/mods_by_base.min.json   modifiers with item levels (RePoE export)
//   data/flasks.json                                             base names, levels, triggers, buffs, Life and Mana
//   data/trade-stats.json                                        stat ids for the search links
// Figures that are not on disk are in the tables below, with the page address and the date they were read.
// The build stops when a base, a modifier line or a stat id is missing.
const fs = require('fs');
const path = require('path');
const { coversOf } = require('../src/itemText');

const DATA = path.join(__dirname, '..', 'data');
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const stop = (msg) => { throw new Error(msg); };

// ---------- base values: [seconds, charges per use, maximum charges] ----------
const PAGES = {
  charm: { url: 'https://poe2db.tw/us/Charms', read: '2026-12-27' },
  life: { url: 'https://poe2db.tw/us/Life_Flasks', read: '2026-12-27' },
  mana: { url: 'https://poe2db.tw/us/Mana_Flasks', read: '2026-12-27' }
};
// The second source for the same figures. All 32 bases agree.
const CHECK = { url: 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data/Bases/flask.lua', read: '2026-12-27' };
const FORMULA = { url: 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Classes/Item.lua', read: '2026-12-27' };
const BASES = {
  charm: {
    'Thawing Charm': [3, 40, 40], 'Staunching Charm': [3, 30, 40], 'Antidote Charm': [3, 20, 40], 'Dousing Charm': [3, 30, 40], 'Grounding Charm': [3, 30, 40],
    'Stone Charm': [3, 20, 40], 'Silver Charm': [3, 20, 40], 'Ruby Charm': [4, 20, 40], 'Sapphire Charm': [4, 20, 40], 'Topaz Charm': [4, 20, 40],
    'Amethyst Charm': [4, 30, 40], 'Golden Charm': [1, 80, 80], 'Cleansing Charm': [3, 20, 40]
  },
  life: {
    'Lesser Life Flask': [3, 10, 60], 'Medium Life Flask': [5, 10, 65], 'Greater Life Flask': [4, 10, 70], 'Grand Life Flask': [5, 10, 75], 'Giant Life Flask': [4, 10, 75],
    'Colossal Life Flask': [4, 10, 75], 'Gargantuan Life Flask': [5, 10, 75], 'Transcendent Life Flask': [4, 10, 75], 'Ultimate Life Flask': [3, 10, 75]
  },
  mana: {
    'Lesser Mana Flask': [2, 10, 60], 'Medium Mana Flask': [3, 10, 65], 'Greater Mana Flask': [2.5, 10, 70], 'Grand Mana Flask': [2.5, 10, 75], 'Giant Mana Flask': [3.5, 10, 75],
    'Colossal Mana Flask': [2.5, 10, 75], 'Gargantuan Mana Flask': [2, 10, 75], 'Transcendent Mana Flask': [3.5, 10, 75], 'Ultimate Mana Flask': [3, 10, 75], 'Anemic Flask': [3, 10, 50]
  }
};

// ---------- uniques: base and modifier lines (the pages above) ----------
const UNIQUES = [
  ['Nascent Hope', 'Thawing Charm', ['(20-25)% Chance to gain a charge when you kill an enemy', 'Energy Shield Recharge starts on use']],
  ['Sanguis Heroum', 'Staunching Charm', ['Gains (0.15-0.20) Charges per Second', 'Creates Consecrated Ground on use']],
  ["Arakaali's Gift", 'Antidote Charm', ["Recover Life equal to (40-60)% of Mana Flask's Recovery Amount when used", "Recover Mana equal to (15-20)% of Life Flask's Recovery Amount when used"]],
  ["Beira's Anguish", 'Dousing Charm', ['(20-25)% Chance to gain a charge when you kill an enemy', 'Creates Ignited Ground for 4 seconds when used, Igniting enemies as though dealing Fire damage equal to 500% of your maximum Life']],
  ['The Black Cat', 'Grounding Charm', ['(10-20)% increased Duration', 'Lightning Damage of Enemies Hitting you is Unlucky during effect']],
  ['For Utopia', 'Stone Charm', ['Defend with 200% of Armour during effect']],
  ['The Fall of the Axe', 'Silver Charm', ['Grants Onslaught during effect']],
  ["Ngamahu's Chosen", 'Ruby Charm', ['(30-40)% increased maximum Charges', 'Grants up to your maximum Rage on use']],
  ['Breath of the Mountains', 'Sapphire Charm', ['(10-15)% reduced Charges per use', 'Grants a Power Charge on use']],
  ["Valako's Roar", 'Topaz Charm', ['(30-40)% increased Charges gained', 'Grants a Frenzy Charge on use']],
  ['Forsaken Bangle', 'Amethyst Charm', ['(15-25)% increased Duration', '50% of Chaos damage you prevent when Hit Recouped as Life and Mana during effect']],
  ['Rite of Passage', 'Golden Charm', ['Possessed by the Spirit of one of 9 animals for (10-20) seconds on use']],
  ['Blood of the Warrior', 'Gargantuan Life Flask', ['90% less Life Recovered', 'Effect is not removed when Unreserved Life is Filled', '(15-30)% of Damage taken during effect Recouped as Life', 'Gain (3-5) Rage when Hit by an Enemy during effect', 'No Inherent loss of Rage during effect', '(25-50)% increased Duration']],
  ["Olroth's Resolve", 'Ultimate Life Flask', ['(100-150)% increased Charges per use', 'Lose 50% of current Runic Ward when Effect ends to gain 200% of that amount as Guard for 10 seconds']],
  ['Opportunity', 'Ultimate Life Flask', ['Effect is not removed when Unreserved Life is Filled', 'Cannot be Used manually', 'Used when you release a skill with Perfect Timing', 'Skills have (80-120)% longer Perfect Timing window during effect', '(100-150)% increased Amount Recovered', '(25-50)% reduced Recovery rate', '(50-75)% reduced Charges per use']],
  ["Lavianga's Spirits", 'Gargantuan Mana Flask', ['This Flask cannot be Used but applies its Effect constantly', '(70-80)% reduced Amount Recovered']],
  ["Uhtred's Chalice", 'Transcendent Mana Flask', ['(200-300)% increased Amount Recovered', '70% reduced Recovery rate', '(50-60)% reduced maximum Charges', 'Lose 5% Life per second while you have no Runic Ward during Effect', 'Mana Recovery from Flasks can Overflow maximum Mana during Effect']],
  ['Melting Maelstrom', 'Ultimate Mana Flask', ['Effect is not removed when Unreserved Mana is Filled', '(200-250)% increased Duration', 'Every 3 seconds during Effect, deal 100% of Mana spent in those seconds as Chaos Damage to Enemies within 3 metres', 'Deals 25% of current Mana as Chaos Damage to you when Effect ends']],
  ['Cradle of Blood', 'Anemic Flask', ['No Mana Recovery', "Gains (2-5) Charges when you use a skill per 1% of maximum Life in that Skill's Upfront Cost", '(200-400)% increased maximum Charges', 'Requires no charge to use', 'Cannot be used more than once per second', 'Consumes all charges when used to grant Bloodwell for (8-12) seconds']]
];

// ---------- charm slots ----------
// The belt implicit, quests and passives are read from the worn belt, data/quests.json and data/tree.js. The modifier
// "Has +1 Charm Slot" for belts has roll weight 0 in the game files, so a belt gives its implicit only.
const SLOTS = {
  max: 6,
  maxFrom: [{ url: 'https://maxroll.gg/poe2/news/exilecon-2026-recap', read: '2026-12-27' }, { url: 'https://www.poe-vault.com/poe2/news/path-of-exile-2-1-0-doubles-charm-slots-to-6-and-reworks-flasks', read: '2026-12-27' }],
  augments: [
    { name: 'Rune of Liberation', into: 'weapon', n: 1, level: 15, limit: 1, url: 'https://poe2db.tw/us/Rune_of_Liberation', read: '2026-12-27' },
    { name: 'Idol of Maxarius', into: 'body', n: 1, level: 50, limit: 1, url: 'https://poe2db.tw/us/Idol_of_Maxarius', read: '2026-12-27' }
  ],
  passive: { id: '33099', name: "Hunter's Talisman" }
};

// ---------- modifier families ----------
// RePoE family -> the key the app uses, and the words of the stat list when they differ from the item text.
const FAMILY = {
  FlaskIncreasedRecoveryAmount: 'amount', FlaskExtraLifeCostsMana: 'extra', FlaskExtraManaCostsLife: 'extra', FlaskIncreasedRecoverySpeed: 'rate',
  FlaskIncreasedRecoveryOnLowLife: 'low', FlaskIncreasedRecoveryOnLowMana: 'low', FlaskPartialInstantRecovery: 'partial', FlaskFullInstantRecovery: 'instant', FlaskHealsMinions: 'minions',
  FlaskIncreasedChargesAdded: 'gained', FlaskIncreasedMaxCharges: 'max', FlaskChargesUsed: 'used', FlaskChanceRechargeOnKill: 'kill', FlaskGainChargePerMinute: 'second',
  CharmIncreasedDuration: 'duration', CharmGainLifeOnUse: 'life', CharmGainManaOnUse: 'mana', CharmGuardWhileActive: 'guard'
};
const STAT_WORDS = { duration: '#% increased duration (charm)' };

const plain = (s) => String(s).replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2');
const NUMBER = /\((-?\d+(?:\.\d+)?)[-\u2013](-?\d+(?:\.\d+)?)\)|\d+(?:\.\d+)?/g;
function readLine(line) {
  let lo = null, hi = null;
  const text = plain(line).replace(NUMBER, (m, a, b) => { if (lo == null) { lo = Math.min(+(a || m), +(b || m)); hi = Math.max(+(a || m), +(b || m)); } return '#'; });
  return { text, lo, hi };
}

function build() {
  const mods = read('repoe/mods.min.json'), byBase = read('repoe/mods_by_base.min.json'), rows = read('flasks.json'), stats = read('trade-stats.json');
  const out = {
    v: 1,
    source: {
      mods: 'RePoE export of the Path of Exile 2 game data, https://repoe-fork.github.io/poe2/, game 1.0.1.2.2',
      bases: PAGES, check: CHECK, formula: FORMULA,
      stats: stats.source + ', ' + stats.asOf
    },
    bases: [], uniques: [], slots: SLOTS, mods: {}
  };
  for (const [kind, table] of Object.entries(BASES)) for (const [name, [seconds, use, max]] of Object.entries(table)) {
    const r = rows.find((x) => x.name === name) || stop('No base in data/flasks.json: ' + name);
    const b = { name, kind, level: r.level, seconds, use, max };
    if (r.life) b.life = r.life;
    if (r.mana) b.mana = r.mana;
    if (kind === 'charm') { b.covers = coversOf(r.when) || stop('No effect for ' + name); b.when = r.when; b.buff = r.buff; }
    if (name === 'Anemic Flask') b.uniqueOnly = true; // a base of one unique
    out.bases.push(b);
  }
  for (const r of rows) if (!out.bases.some((b) => b.name === r.name)) stop('No base values for ' + r.name);
  for (const [name, base, lines] of UNIQUES) {
    const b = out.bases.find((x) => x.name === base) || stop('No base ' + base);
    out.uniques.push({ name, base, kind: b.kind, lines });
  }
  const statId = (key, text) => {
    const words = STAT_WORDS[key] || text.toLowerCase();
    if (stats.explicit[words]) return { id: 'explicit.stat_' + stats.explicit[words] };
    const up = words.replace(/\breduced\b/, 'increased');
    if (up !== words && stats.explicit[up]) return { id: 'explicit.stat_' + stats.explicit[up], neg: true }; // a "reduced" line has a negative value there
    return stop('No stat id: ' + text);
  };
  for (const [kind, cls] of [['charm', 'Charms'], ['life', 'Life Flasks'], ['mana', 'Mana Flasks']]) {
    const sets = Object.values(byBase[cls]);
    if (sets.length !== 1) stop(cls + ': ' + sets.length + ' modifier pools');
    out.mods[kind] = [];
    for (const side of ['prefix', 'suffix']) for (const [fam, ids] of Object.entries(sets[0].mods[side])) {
      const key = FAMILY[fam] || stop('Unknown family ' + fam);
      const tiers = Object.entries(ids).map(([id, level]) => ({ level, name: mods[id].name, lines: mods[id].text.split('\n').map(readLine) })).sort((a, b) => b.level - a.level);
      const first = tiers[0].lines;
      const e = Object.assign({ key, side, text: first[0].text }, statId(key, first[0].text));
      if (first.length > 1) e.also = plain(mods[Object.keys(ids)[0]].text.split('\n')[1]); // a second line, the same on every tier
      e.tiers = tiers.map((t) => (t.lines[0].lo == null ? [t.level, null, null, t.name] : [t.level, t.lines[0].lo, t.lines[0].hi, t.name])); // best first: [item level, low, high, name]
      out.mods[kind].push(e);
    }
  }
  return out;
}

// One base, unique or modifier per line.
function print(o) {
  const row = (v) => JSON.stringify(v), list = (a, pad) => '[\n' + a.map((x) => pad + ' ' + row(x)).join(',\n') + '\n' + pad + ']';
  return '{\n "v": ' + o.v + ',\n "source": ' + row(o.source) + ',\n "bases": ' + list(o.bases, ' ') + ',\n "uniques": ' + list(o.uniques, ' ') + ',\n "slots": ' + row(o.slots) +
    ',\n "mods": {\n' + Object.entries(o.mods).map(([k, a]) => '  "' + k + '": ' + list(a, '  ')).join(',\n') + '\n }\n}\n';
}

module.exports = { build, print };
if (require.main === module) {
  const file = process.argv[2] || path.join(DATA, 'flask-mods.json');
  const o = build();
  fs.writeFileSync(file, print(o));
  console.log(o.bases.length + ' bases, ' + o.uniques.length + ' uniques, ' + Object.values(o.mods).reduce((n, a) => n + a.length, 0) + ' modifier families -> ' + file + ' (' + fs.statSync(file).size + ' bytes)');
}
