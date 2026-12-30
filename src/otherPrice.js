'use strict';
// The price check of items that are no gear, jewel, tablet or unique: Waystones, Trial Coins, Logbooks, Relics, Wombgifts, charms, flasks,
// gems, and unidentified gear.
//   plan(item, head, text)      the plan of such an item for src/priceCheck.js. ok: a trade search runs. Not ok: reason says why none runs
//   figure(p, table, rates)     the first figure from the price table, or null: { ex, text, line, most }. most: an upper bound. No request
//   sum(ex, rates)              a price as a text: a whole amount of an orb from the limit for listing up
// text: the copied item text. item: priceCheck.parse(text). head: the item fields of a plan. table: the stack price table, { asOf, items: { '<name>': { value } } }.
// p.other: {
//   kind      'waystone', 'coin', 'wombgift', 'logbook', 'relic', 'charm', 'flask', 'gem', 'support', 'base' (unidentified gear) or 'none'
//   what      the lines that every listing of the first search shares, for the basis line
//   mixed     why the listings are not all like the item. The confidence is Low then. '' for a group of like items
//   shown     [{ label, min }] the filters, for the card
//   wide      further searches: [{ filters, rarity, what, why, flat }]. flat: the group is no lower bound
//   filtered  the search has a filter for the corrupted state
// }
// The other fields are the ones of a tablet's plan. p.filters: { map_filters: { ... }, misc_filters: { ... }, type_filters: { ... } }, filters of
// the trade site. p.byType: the search has the item type and no category.
// Filter names: the filter list of the trade site, read 2026-12-23. Every figure of the table is an ask or an exchange rate, and every figure of
// a search is an ask. An ask is an unsold offer.
const sellPrice = require('./sellPrice');

// The searches of this file. on: every kind has a search. kinds: the kinds that have one with on: false. The others show the table figure or the reason.
const OTHER_SEARCH = { on: false, kinds: ['waystone'] };
const NO_SEARCH = 'No search for this item type.'; // src/main/checkView.js reads this text as "price it by hand"

const pc = () => require('./priceCheck'); // that file loads this one
const DATA = () => require('../data/flask-mods.json');
const SHARE = 0.9;       // of a roll or a bonus, as for gear
const BASE_ILVL = 75, TOP_ILVL = 82; // the same limits as for a Normal base in src/priceCheck.js
const range = (min, max) => (max == null ? { min } : { min, max });
const yes = (v) => ({ option: v ? 'true' : 'false' });

// ---------- the kinds ----------
const RELICS = ['Amphora Relic', 'Coffer Relic', 'Incense Relic', 'Seal Relic', 'Tapestry Relic', 'Urn Relic', 'Vase Relic'];
const FLASK = { Charms: ['charm', 'flask.charm'], 'Life Flasks': ['life', 'flask.life'], 'Mana Flasks': ['mana', 'flask.mana'] };
// Trial Coins. levels: the area levels at which the number of trials rises (item data of Exiled Exchange 2, read 2026-12-28). A search finds the
// coins with the same number of trials, up to the area level of the item.
const COINS = [[/Ultimatum$/, [1, 60, 75]], [/Barya$/, [1, 45, 60, 75]]];
// The bonuses of a Waystone: the line of the item text, the filter of the site. lead: a filter of the second search too.
const MAP_LINES = [['Waystone Drop Chance', 'map_bonus', true], ['Item Rarity', 'map_iir', true], ['Pack Size', 'map_packsize'], ['Monster Rarity', 'map_rare_monsters'], ['Monster Effectiveness', 'map_magic_monsters']];
// Relic lines: the number of the site's stat (group "sanctum" of its stat list, read 2026-12-23).
const RELIC_STATS = {
  '#% increased maximum life': 1200789871, '#% increased maximum honour': 3970123360, '#% increased honour restored': 1583320325, '#% to honour resistance': 2287831219,
  '#% to maximum honour resistance': 3096543632, 'monsters have #% chance to drop double sacred water': 231205265, 'fountains have #% chance to grant double sacred water': 2363402715,
  '#% increased merchant prices': 3096446459, 'the merchant has an additional choice': 290775436, 'restore # honour on killing a boss': 3865020351, 'restore # honour on venerating a maraketh shrine': 2492340460,
  'restore # honour on room completion': 2114314842, 'restore # honour on picking up a key': 521869848, 'gain # sacred water at the start of the trial': 2393318075, 'gain # sacred water when you complete a room': 4057192895,
  'an additional room is revealed on the trial map': 386901949, '# additional rooms are revealed on the trial map': 386901949, '#% chance to avoid gaining an affliction': 1960517795,
  'monsters take #% increased damage': 3114474137, 'rare monsters take #% increased damage': 408585189, 'bosses take #% increased damage': 3226329527, 'monsters deal #% increased damage': 1890519597,
  'rare monsters deal #% increased damage': 199414195, 'bosses deal #% increased damage': 2207905451, 'traps deal #% increased damage': 3554921410, 'monsters have #% increased attack, cast and movement speed': 3909654181,
  '#% increased quantity of relics dropped by monsters': 1680962389, '#% increased quantity of keys dropped by monsters': 729354668, '#% increased armour, evasion and energy shield': 1016362888,
  '#% increased movement speed': 1416455556, '# metre to dodge roll distance': 1040593638, '# metres to dodge roll distance': 1040593638, '#% increased slowing potency of debuffs on you': 978111083,
  'hits against you have #% reduced critical damage bonus': 2948404493, 'when you gain a key #% chance to gain another': 3170238729, '#% chance for each of your keys to upgrade on completing a floor': 2155917449,
  '#% chance if you were to lose all your honour to have 1 honour instead': 3870327403
};
// One line of a life flask has two numbers on the site: "increased Amount Recovered" and "increased Life Recovered".
const TWIN = { 'Life Flasks': { 700317374: '1261982764', 1261982764: '700317374' } };
// Spirit gems (poe2db.tw, read 2026-12-28). They are cut from an Uncut Spirit Gem, every other skill gem from an Uncut Skill Gem.
const SPIRIT = new Set(('Grim Feast|Raging Spirits|Ravenous Swarm|Withering Presence|Blasphemy|Cast on Minion Death|Barrier Invocation|Cast on Critical|Sacrifice|Plague Bearer|Alchemist\'s Boon|Wind Dancer|' +
  'Herald of Ice|Herald of Thunder|Herald of Plague|Projected Mirage|Combat Frenzy|Rhoa Mount|Trinity|Arcane Parry|Seething Metal|Herald of Blood|War Banner|Defiance Banner|Overwhelming Presence|Berserk|' +
  'Dread Banner|Jagged Edge|Scrap Collector|Ghost Dance|Grim Bargain|Trail of Caltrops|Cloak of Darkness|Iron Ward|Magma Barrier|Scavenged Plating|Herald of Ash|Time of Need|Arctic Armour|Convalescence|' +
  'Mana Remnants|Spirits of Solerai|Blink|Siphon Elements|Elemental Invocation|Archmage|Cast on Elemental Ailment|Elemental Conflux|Attrition|Shard Scavenger|Charge Regulation|Lingering Illusion|Cast on Dodge|' +
  'Reaper\'s Invocation|Briarpatch|Savage Fury|Barkskin|Wolf Pack|Eternal Rage|Feral Invocation').split('|'));
// Kalguuran gems are rewards of Runeshape combinations. No uncut gem makes them, and a Thaumaturgic Flux sets the level of a skill gem of them
// (poe2db.tw, Runeshape Combinations and Hollow Shell, read 2026-12-28; data/craft-items.json).
const KALGUUR = new Set(('animus exchange|animus splinters|bitter dead|concussive runes|conductive runes|detonate living|eternal march|explosive transmutation|fist of kalguur|fragments of the past|frostflame nova|' +
  'grim pillars|healing runes|hollow shell|leylines|powered by verisium|rain of blades|refutation|remnants of kalguur|repulsion|runeforged blades|runic extraction|runic infusion|runic reprieve|scouring flame|skyfall|' +
  'triskelion cascade|verisium manifestations|voltaic barrier|wardbound minions').split('|'));
const PRISM = 5;         // quality of one Gemcutter's Prism in percent, as in src/craftTargets.js
const CUT_LEVEL = 20;    // the highest level of an uncut gem
const JEWELLER = { 3: 'Lesser Jeweller\'s Orb', 4: 'Greater Jeweller\'s Orb', 5: 'Perfect Jeweller\'s Orb' }; // support sockets -> the orb that gives them

// ---------- helpers ----------
const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const plainName = (n) => String(n || '').replace(/^(?:Superior|Exceptional) /, '');
const word = (r) => (/^(Normal|Magic|Rare)/.exec(r || '') || ['', 'Normal'])[1].toLowerCase();
const line = (item, name) => { const m = new RegExp('^' + name + ': \\+?(\\d+)', 'm').exec(item.raw || ''); return m ? +m[1] : 0; };
// The least value that a search asks for: SHARE of the roll, or the bottom of its tier. The roll is the limit.
function least(value, floor) {
  const raw = Math.min(value, Math.max(floor == null ? 0 : floor, value * SHARE));
  return Number.isInteger(value) ? Math.min(value, Math.ceil(raw - 1e-9)) : Math.max(0.01, Math.floor(raw * 100 + 1e-6) / 100);
}
// A known base type in the name of a Magic item.
const baseIn = (item, list) => list.filter((n) => (' ' + item.name + ' ').includes(' ' + n + ' ')).sort((a, b) => b.length - a.length)[0] || '';
const OUTER = /^(?:implicit|rune|enchant|corruption|mutated)$/;
const ownMods = (item) => item.mods.filter((m) => !OUTER.test(m.kind));

// The fields that src/priceCheck.js reads of every plan.
function base(item, head, more, other) {
  const p = Object.assign({
    ok: true, item: head, unique: false, picks: [], extra: [], rest: [], dps: null, dpsMin: 0, defs: null, category: '', group: other.kind, value: null, ownLines: pc().ownLines(item), feats: [], props: {},
    baseType: '', rarityOpt: '', ilvlMin: 0, exc: null, open: null, parsed: item, blind: [], filters: null, byType: false
  }, more);
  p.baseOnly = !p.picks.length;
  p.other = Object.assign({ what: '', mixed: '', shown: [], wide: [], filtered: false }, other);
  if (item.unidentified) p.unidentified = true;
  return OTHER_SEARCH.on || OTHER_SEARCH.kinds.includes(other.kind) ? p : none(item, head, NO_SEARCH, p);
}
// A plan without a search.
function none(item, head, reason, from) {
  const p = Object.assign({ ok: false, item: head, reason, parsed: item, other: { kind: 'none' } }, from ? { other: from.other, category: from.category, baseType: from.baseType } : {});
  if (item.unidentified) p.unidentified = true;
  return p;
}

// ---------- Waystone ----------
function waystone(item, head) {
  const tier = +(/\(Tier (\d+)\)/.exec(item.name + ' ' + item.base) || [])[1] || 0;
  if (!tier) return none(item, head, 'The tier of the Waystone was not read.');
  const all = { map_tier: range(tier, tier) }, lead = { map_tier: range(tier, tier) }, shown = [{ label: 'Waystone tier', min: String(tier) }];
  if (item.unidentified) return base(item, head, { category: 'map.waystone', filters: { map_filters: all, misc_filters: { identified: yes(false) } } }, { kind: 'waystone', what: 'the same tier, unidentified', shown: shown.concat({ label: 'Identified', min: 'no' }) });
  for (const [name, id, first] of MAP_LINES) {
    const v = line(item, name), min = Math.floor(v * SHARE);
    if (!(min > 0)) continue;
    all[id] = range(min); shown.push({ label: name, min: min + '% or more' });
    if (first) lead[id] = range(min);
  }
  const n = Object.keys(all).length - 1, m = Object.keys(lead).length - 1;
  const rest = [].concat(...ownMods(item).map((x) => x.lines.map((l) => ({ label: l.text, why: 'not searched' }))));
  if (!n) { // Normal, or no bonus in the text: the same tier in the same state
    const rarity = word(item.rarity);
    return base(item, head, { category: 'map.waystone', rarityOpt: rarity, rest, filters: { map_filters: all, misc_filters: { corrupted: yes(item.corrupted) } } },
      { kind: 'waystone', what: 'the same tier and rarity' + (item.corrupted ? ', corrupted' : ''), mixed: rest.length ? 'The modifiers are not compared.' : '', shown: shown.concat({ label: 'Rarity', min: head.rarity }), filtered: true });
  }
  const wide = m && m < n ? [{ filters: { map_filters: lead }, what: 'the same tier' + (lead.map_bonus ? ', drop chance' : '') + (lead.map_iir ? ', item rarity' : ''), why: 'The modifiers are not compared.' }] : [];
  return base(item, head, { category: 'map.waystone', rest, filters: { map_filters: all } }, { kind: 'waystone', what: 'the same tier and ' + (n === 1 ? 'bonus' : n + ' bonuses'), mixed: 'The modifiers are not compared.', shown, wide });
}

// ---------- Trial Coins, Logbooks and Wombgifts ----------
function coin(item, head, steps) {
  const name = plainName(item.base), level = line(item, 'Area Level') || item.ilvl;
  if (!level) return base(item, head, { byType: true, baseType: name }, { kind: 'coin', what: 'the same item type', mixed: 'The area level is not compared.', shown: [{ label: 'Item type', min: name }] });
  const from = steps.filter((s) => s <= level).pop() || 1;
  return base(item, head, { byType: true, baseType: name, filters: { misc_filters: { area_level: range(from, level) } } },
    { kind: 'coin', what: 'the same item type and number of trials', shown: [{ label: 'Item type', min: name }, { label: 'Area level', min: from === level ? String(level) : from + ' to ' + level }] });
}
function logbook(item, head) {
  const level = line(item, 'Area Level') || item.ilvl, name = 'Expedition Logbook';
  return base(item, head, { byType: true, baseType: name, filters: level ? { misc_filters: { area_level: range(Math.max(1, level - 2)) } } : null },
    { kind: 'logbook', what: 'the same item type' + (level ? ' and area level' : ''), mixed: ownMods(item).length ? 'The modifiers are not compared.' : '', shown: [{ label: 'Item type', min: name }].concat(level ? { label: 'Area level', min: Math.max(1, level - 2) + ' or more' } : []) });
}
function wombgift(item, head) {
  const name = plainName(item.base);
  return base(item, head, { byType: true, baseType: name, ilvlMin: item.ilvl }, { kind: 'wombgift', what: 'the same item type' + (item.ilvl ? ' and item level' : ''), shown: [{ label: 'Item type', min: name }].concat(item.ilvl ? { label: 'Item level', min: item.ilvl + ' or more' } : []) });
}

// ---------- charms, flasks and relics ----------
// A line in the other direction ("reduced" for "increased"): the filter asks for that value or lower.
function pickOf(id, ln, tier, back) {
  const vals = ln.ranged.length ? ln.ranged : ln.values, value = Math.abs(vals.length ? avg(vals) : 0), ranges = ln.ranges.filter(Boolean), lows = ranges.map((r) => Math.min(Math.abs(r[0]), Math.abs(r[1])));
  const k = { id, weight: 2, tier: tier || 9, label: ln.text, text: ln.text };
  if (!(value > 0)) return Object.assign(k, { flag: true, min: 1 });
  if (back) { const min = Math.max(1, Math.floor(value * SHARE)); return Object.assign(k, { min, max: -min, value }); }
  return Object.assign(k, { min: ranges.length ? least(value, lows.length ? avg(lows) : null) : value, value, floor: lows.length ? avg(lows) : null }); // no range: the line has one value
}
// lines(ln, mod) -> { id, alts, back } or null.
function withLines(item, head, find, more, other, top) {
  const picks = [], rest = [], blind = [];
  if (!/^Normal/.test(item.rarity) && !item.unidentified && !ownMods(item).length) return none(item, head, 'The copied text has no modifier lines.');
  for (const mod of ownMods(item)) for (const ln of mod.lines) {
    const hit = find(ln, mod);
    if (!hit) { rest.push({ label: ln.text, why: 'not on the trade site' }); if (!/^Removes /.test(ln.text)) blind.push(ln.text); continue; }
    if (picks.some((k) => k.id === hit.id)) continue;
    const k = pickOf(hit.id, ln, mod.tier, hit.back);
    if (hit.alts) k.alts = hit.alts;
    picks.push(k);
  }
  const rarity = word(item.rarity), type = { label: 'Base type', min: more.baseType };
  const misc = Object.assign({ corrupted: yes(item.corrupted) }, item.unidentified ? { identified: yes(false) } : {});
  const p = Object.assign({ picks, rest, blind, filters: { misc_filters: misc } }, more);
  if (picks.length) return base(item, head, p, Object.assign({ filtered: true }, other));
  // No line to search for: Normal, unidentified, or no line that the site has. The item level says which modifiers it can get.
  p.rarityOpt = rarity;
  p.ilvlMin = Math.min(item.ilvl || 0, top || 100);
  const shown = [type, { label: 'Rarity', min: head.rarity + (item.unidentified ? ', unidentified' : '') }].concat(p.ilvlMin ? { label: 'Item level', min: p.ilvlMin + ' or more' } : []);
  return base(item, head, p, Object.assign({ filtered: true, what: 'the same base type' + (p.ilvlMin ? ' and item level' : '') + (item.unidentified ? ', unidentified' : ''), mixed: rest.length ? 'The modifiers are not compared.' : '', shown }, other));
}
function flask(item, head) {
  const [kind, category] = FLASK[item.itemClass], names = DATA().bases.filter((b) => b.kind === kind).map((b) => b.name);
  const type = names.includes(plainName(item.base)) ? plainName(item.base) : pc().magicBaseType(item) || baseIn(item, names);
  if (!type) return none(item, head, 'The base type was not read from the name.');
  const top = Math.max(...DATA().mods[kind].map((m) => m.tiers[0][0])); // the item level at which every tier can roll
  const twin = TWIN[item.itemClass] || {};
  return withLines(item, head, (ln, mod) => {
    if (/^Removes /.test(ln.text)) return null; // the drawback of the modifier above it
    const hit = pc().statNumber(ln.tpl, ln.tplRanged, item, mod.kind);
    return hit && { id: 'explicit.stat_' + hit.number, back: !!hit.neg, alts: twin[hit.number] ? ['explicit.stat_' + twin[hit.number]] : null };
  }, { category, baseType: type }, { kind: kind === 'charm' ? 'charm' : 'flask' }, top);
}
function relic(item, head) {
  const type = RELICS.includes(item.base) ? item.base : baseIn(item, RELICS);
  if (!type) return none(item, head, 'The base type was not read from the name.');
  return withLines(item, head, (ln) => {
    for (const f of [ln.tpl, ln.tplRanged]) {
      if (RELIC_STATS[f]) return { id: 'sanctum.stat_' + RELIC_STATS[f] };
      const back = f.replace(/\breduced\b/, 'increased');
      if (back !== f && RELIC_STATS[back]) return { id: 'sanctum.stat_' + RELIC_STATS[back], back: true };
    }
    return null;
  }, { category: 'sanctum.relic', baseType: type }, { kind: 'relic' });
}

// ---------- gems ----------
// level: the level of the gem alone. A copied gem can count levels from gear ("14 Levels from Gem").
function gemOf(item) {
  const raw = item.raw || '';
  const own = /^(\d{1,2}) Levels? from Gem$/m.exec(raw), level = /^Level: (\d{1,2})\b/m.exec(raw), sockets = /^Sockets: ([A-Z](?: [A-Z])*)/m.exec(raw);
  return { level: own ? +own[1] : level ? +level[1] : 0, quality: item.quality || 0, sockets: sockets ? sockets[1].split(' ').length : 0 };
}
function gem(item, head) {
  if (/^Support/.test(item.itemClass) || /^Support\b/m.test((item.raw || '').split(/\n-{4,}\n/)[1] || '')) return none(item, head, NO_SEARCH, { other: { kind: 'support' } });
  const g = gemOf(item);
  if (!g.level) return none(item, head, 'The gem level was not read.');
  const misc = { gem_level: range(g.level, g.level), corrupted: yes(item.corrupted) }, shown = [{ label: 'Gem', min: item.name }, { label: 'Gem level', min: String(g.level) }];
  const plain = { misc_filters: Object.assign({}, misc) }, filters = { misc_filters: misc };
  if (g.sockets >= 3) { misc.gem_sockets = range(g.sockets); shown.push({ label: 'Support sockets', min: g.sockets + ' or more' }); }
  const q = g.quality >= 20 ? g.quality : Math.floor(g.quality * SHARE);
  if (q >= 10) { filters.type_filters = { quality: range(q) }; shown.push({ label: 'Quality', min: q + '% or more' }); }
  const more = [q >= 10 ? 'quality' : '', g.sockets >= 3 ? 'sockets' : ''].filter(Boolean);
  const wide = more.length ? [{ filters: plain, what: 'the same gem and level' }] : [];
  return base(item, head, { byType: true, baseType: item.name, filters }, { kind: 'gem', gem: g, what: 'the same gem' + (more.length ? ', level, ' : ' and level') + more.join(' and '), shown, wide, filtered: true });
}

// ---------- unidentified gear ----------
function unidentified(item, head) {
  const type = plainName(item.base), rarity = word(item.rarity), jewel = item.group === 'jewel', shownRarity = head.rarity + ', unidentified';
  if (!jewel && item.ilvl < BASE_ILVL) return none(item, head, 'Unidentified: no search. A base has a price from item level ' + BASE_ILVL + '.');
  const ilvlMin = jewel ? 0 : Math.min(item.ilvl, TOP_ILVL), misc = { identified: yes(false) };
  if (item.unidTier) misc.unidentified_tier = range(item.unidTier);
  const exc = item.overSockets ? { sockets: item.overSockets, quality: 0 } : null;
  const what = 'the same base type' + (jewel ? '' : ' and item level');
  return base(item, head, { category: item.category, group: item.group, baseType: type, rarityOpt: rarity, ilvlMin, exc, filters: { misc_filters: misc } }, {
    kind: 'base', what: what + ', unidentified',
    shown: [{ label: 'Base type', min: type }, { label: 'Rarity', min: shownRarity }].concat(jewel ? [] : { label: 'Item level', min: ilvlMin + ' or more' }, item.unidTier ? { label: 'Unidentified tier', min: item.unidTier + ' or more' } : []),
    wide: [{ filters: {}, rarity: 'normal', what: what + ', Normal', why: 'The listings are Normal items of this base.', flat: true }]
  });
}

// ---------- the plan ----------
function plan(parsed, head, text) {
  const item = Object.assign({}, parsed, { raw: String(text || '').replace(/\r/g, '').trim() }), cls = item.itemClass, name = plainName(item.base);
  if (item.group) return unidentified(item, head);
  if (/^Unique/.test(item.rarity)) return none(item, head, 'The base type of this unique was not read.');
  if (cls === 'Waystones' || /^Waystone \(Tier \d+\)/.test(name)) return waystone(item, head);
  for (const [re, steps] of COINS) if (re.test(name)) return coin(item, head, steps);
  if (/ Wombgift$/.test(name)) return wombgift(item, head);
  if (/\bExpedition Logbook\b/.test(item.name + '\n' + item.base)) return logbook(item, head);
  if (FLASK[cls]) return flask(item, head);
  if (cls === 'Relics' || RELICS.includes(name)) return relic(item, head);
  if ((/^Gem/.test(item.rarity) || /^(?:Skill|Support|Meta) Gems$/.test(cls)) && !/^Uncut /.test(name)) return gem(item, head);
  return none(item, head, 'The price table has no row for this item.');
}

// ---------- the first figure ----------
const day = (table) => String((table && table.asOf) || '').slice(0, 10) || 'unknown date';
// The cost of the same gem, new: an uncut gem of its level, prisms for its quality, an orb for its sockets. { ex, text } or null. A corrupted gem
// and a gem over level 20 are no result of these. A cheaper uncut gem of a higher level counts in place of the level: low levels have few
// offers (Uncut Spirit Gem on 2026-12-28: 540 Ex at level 8, 5.9 Ex at level 10).
function gemCost(name, g, at, rates) {
  if (!(g.level >= 1 && g.level <= CUT_LEVEL)) return null;
  const parts = [], add = (n, what) => { const v = at(what); if (!(v > 0)) return false; parts.push({ n, what, ex: n * v }); return true; };
  const kal = KALGUUR.has(name.toLowerCase()), kind = kal ? 'Thaumaturgic Flux' : SPIRIT.has(name) ? 'Uncut Spirit Gem' : 'Uncut Skill Gem', from = [];
  for (let l = g.level; l <= CUT_LEVEL; l++) if (at(kind + ' (Level ' + l + ')') > 0) from.push(kind + ' (Level ' + l + ')');
  if (!from.length) return null;
  if (kal) parts.push({ n: 1, what: 'the gem (assumed)', ex: require('./runeshape').GEM_VALUE });
  add(1, from.sort((a, b) => at(a) - at(b))[0]);
  if (g.quality > 20) return null;
  if (g.quality > 0 && !add(Math.ceil(g.quality / PRISM), 'Gemcutter\'s Prism')) return null;
  if (g.sockets >= 3 && !(JEWELLER[g.sockets] && add(1, JEWELLER[g.sockets]))) return null;
  return { ex: parts.reduce((s, x) => s + x.ex, 0), text: parts.map((x) => (x.n > 1 ? x.n + ' ' : '') + x.what + ' ' + sellPrice.money(x.ex, rates)).join(', ') };
}
// An amount to list at is a whole number of an orb. Under the limit for listing it is a worth: "about 0.8 Ex". An upper bound reads "5 Chaos or less".
const sum = (ex, rates) => (ex >= sellPrice.LEAST && sellPrice.wholeText(ex, rates)) || sellPrice.money(ex, rates);
const most = (ex, line, rates) => ({ ex, text: ex < sellPrice.LEAST ? 'about ' + sum(ex, rates) : sum(ex, rates) + ' or less', line, most: true });
function figure(p, table, rates) {
  const o = p && p.other, items = table && table.items;
  if (!o || !items) return null;
  const at = (n) => (Object.prototype.hasOwnProperty.call(items, n) && items[n] && items[n].value > 0 ? +items[n].value : 0), name = p.baseType || (p.item && p.item.base) || '';
  const from = 'poe.ninja prices of ' + day(table) + '. ';
  if (o.kind === 'gem' && !p.item.corrupted) {
    const c = gemCost(p.item.name, o.gem, at, rates);
    return c && most(c.ex, from + 'Cost of a new gem of this level or higher: ' + c.text + '.', rates);
  }
  if (o.kind === 'support') { // the text names no level: the dearest uncut support gem
    if (KALGUUR.has(p.item.name.toLowerCase())) return null;
    const list = [1, 2, 3, 4, 5].map((n) => at('Uncut Support Gem (Level ' + n + ')')), top = Math.max(...list);
    return list.every((x) => x > 0) ? most(top, from + 'Cost of an Uncut Support Gem: ' + sellPrice.money(Math.min(...list), rates) + ' to ' + sellPrice.money(top, rates) + '.', rates) : null;
  }
  if (o.kind === 'wombgift' && name === 'Revelatory Wombgift') {
    const v = at('Breachstone');
    return v ? most(v, from + 'It grows into a Breachstone: ' + sellPrice.money(v, rates) + '.', rates) : null;
  }
  if (o.kind === 'wombgift') {
    const g = require('./craftConvert').GIFTS.find((x) => x.name === name), kinds = g ? Object.keys(g.count) : [], ex = kinds.map((k) => at(k + ' Catalyst'));
    if (!g || ex.some((x) => !(x > 0))) return null;
    const n = kinds.reduce((s, k) => s + g.count[k], 0);
    return most(kinds.reduce((s, k, i) => s + g.count[k] * ex[i], 0) / g.gifts, from + 'Average content: ' + (n / g.gifts).toFixed(1) + ' catalysts, from ' + g.gifts + ' gifts.', rates);
  }
  if (o.kind === 'logbook') {
    const v = at('Expedition Logbook');
    return v ? { ex: v, text: 'about ' + sum(v, rates) + ' (type only)', line: 'poe.ninja price of an Expedition Logbook, ' + day(table) + '. Its lines are not compared.' } : null;
  }
  return null;
}

module.exports = { OTHER_SEARCH, NO_SEARCH, RELIC_STATS, SPIRIT, plan, figure, sum };
