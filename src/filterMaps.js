'use strict';
// Loot filter for maps: rules made from live prices, craft targets and the bases that builds want, on top of NeverSink's filter
// (MIT license, data/neversink-maps.filter).
//   maps(baseText, o)        { text, report }. Throws when the price table or a section of the base is missing
//     o.prices    { asOf, at, items: { name: { value, category, units } } }, Exalted Orbs. units: units traded, where known
//     o.uniques   { asOf, items: { name: [{ base, ex, corrupted }] } }
//     o.demand    rows of data/build-demand.json
//     o.targets   the craft targets (src/craftTargets.js), o.pay: ids of those that pass on the Craft page
//     o.checks    price checks of the user: [{ name: 'Name, Base', ex, unique }]. They say which bases and classes sell for 1 Chaos Orb or more
//     o.sword     the worn two-hand sword { name, base, aps }. It counts when a build has two-hand swords, or no weapon that is known
//     o.worn      the worn weapons of any class [{ cls, name, base, aps }] (weaponOf). They count for the classes of limits.fastWeapon
//     o.builds    the loaded builds, one for each player: [{ label, className, ascendancy, defence, defences, weaponClasses: { class: role }, profile, match }]. Without them the
//                 rules are those of the two-hand sword and tower shield. profile and match: from profileOf of src/buildProfile.js. The profile gives what the guide does
//                 not say: the other weapon set, more defence types, bases and the attack rate. A build without one has the rules of its guide
//     o.level     character level. o.bases: base items of data/craft-weights.json. o.data: another data/filter-maps.json
//   passing(o)               ids of the craft targets that pass
//   swordOf(raw)             the worn two-hand sword of an item text. weaponOf(raw): the worn weapon of any class
//   wearOf(build)            what the guide, the profile and the class say about the gear of a build. src/filterGen.js uses it too
//   withLists(base, newer)   the base with the item lists of a newer NeverSink file: { text, stats }
//   listsOf(text)            version of the item lists in a base
// The tables with their dates and the limits are in data/filter-maps.json. The app has no setting for the limits.
// Order in the file: A stackables, gems, waystones and keys. K Normal craft bases, tablets and cheap jewels, before [[0700]]. M Magic and Rare gear, before [[0800]].
// B Normal and Magic gear, before [[1100]]. J jewellery the base does not list, before [[1200]] and [[1700]]. U uniques, before [[2900]].
// A rule that hides gear names its rarities. No rule here hides a unique item.
const fs = require('fs');
const path = require('path');
const fr = require('./filterRead');

const FILE = path.join(__dirname, '..', 'data', 'filter-maps.json');
let TABLES = null;
const tables = () => (TABLES = TABLES || JSON.parse(fs.readFileSync(FILE, 'utf8')));

const STRICT = 5; // strictness level of the base: Uber Strict
const ARMOUR = ['Body Armours', 'Boots', 'Gloves', 'Helmets'];
const OTHER_GEAR = ['Bows', 'Bucklers', 'Crest Shields', 'Crossbows', 'Daggers', 'Foci', 'One Hand Maces', 'One Hand Swords', 'Quarterstaves', 'Quivers', 'Sceptres', 'Spears', 'Staves',
  'Talismans', 'Targes', 'Tower Shields', 'Traps', 'Two Hand Maces', 'Two Hand Swords', 'Wands'];
const GEAR = ARMOUR.concat(OTHER_GEAR);
const JEWELLERY = ['Amulets', 'Belts', 'Rings'];
const CLASS_OF = [[/^Body Armour/, 'Body Armours'], [/^Boots/, 'Boots'], [/^Gloves/, 'Gloves'], [/^Helmet/, 'Helmets'], [/^Shield \(STR\)$/, 'Tower Shields'], [/^Two Hand Sword$/, 'Two Hand Swords']];
const OTHER_CLASS = [[/^Shield \(DEX\)$/, 'Bucklers'], [/^Shield \(STR\/DEX\)$/, 'Targes'], [/^Shield/, 'Crest Shields'], [/Wand$/, 'Wands'], [/^Warstaff$/, 'Quarterstaves'], [/Staff$/, 'Staves'], [/^Focus$/, 'Foci'],
  [/^(Amulet|Belt|Bow|Crossbow|Dagger|One Hand Mace|One Hand Sword|Quiver|Ring|Sceptre|Spear|Talisman|Trap|Two Hand Mace)$/, '$1s']];
const classOf = (b, bases) => { const c = (bases[b] || [''])[0], m = CLASS_OF.concat(OTHER_CLASS).find(([re]) => re.test(c)); return !m ? '' : m[1] === '$1s' ? c + 's' : m[1]; };
// Names for the header.
const SPOKEN = { Bows: 'bow', Bucklers: 'buckler', 'Crest Shields': 'crest shield', Crossbows: 'crossbow', Daggers: 'dagger', Foci: 'focus', 'One Hand Maces': 'one-hand mace', 'One Hand Swords': 'one-hand sword', Quarterstaves: 'quarterstaff',
  Quivers: 'quiver', Sceptres: 'sceptre', Spears: 'spear', Staves: 'staff', Talismans: 'talisman', Targes: 'targe', 'Tower Shields': 'tower shield', Traps: 'trap', 'Two Hand Maces': 'two-hand mace', 'Two Hand Swords': 'two-hand sword', Wands: 'wand' };
const SHIELDS = ['Tower Shields', 'Crest Shields', 'Targes']; // "Shields" of a guide: those with the defence of the build
const WARDED = ARMOUR.concat(SHIELDS, 'Bucklers');
const many = (c) => (SPOKEN[c][0].toUpperCase() + SPOKEN[c].slice(1) + 's').replace(/staffs$/, 'staves');
const DEFENCE = { armour: ['a', 'Armour'], evasion: ['e', 'Evasion'], es: ['es', 'Energy Shield'] };
const OTHER_DEFENCE = { ward: 'Runic Ward', block: 'Block', deflect: 'Deflection', life: 'Life', mana: 'Mana' }; // no base is chosen by these
const THREE = 'Grasping Mail'; // class of the body armour with all three types in data/craft-weights.json
const MAPS = 'AreaLevel >= 65', NOT_UNIQUE = 'Rarity Normal Magic Rare';
const SKIP = new Set(['PrecursorTablets', 'UniqueCharms', 'UniqueTablets', 'UncutGems']); // no base type of its own name, or rules of its own: K3, A8
const SPECIAL = new Set(['Greater Rune of Nobility', 'Expedition Logbook']);             // rules A1
const STACKS = new Set(['Breach Splinter', 'Simulacrum Splinter', 'Verisium']);           // drop in stacks: every limit counts for the stack
const MOST_STACK = 5;    // stacks up to this size have a rule of their own
const TIERS = ['top', 'high', 'mid', 'quiet'];

// ---------- blocks ----------
const quote = (l) => l.map((n) => '"' + n + '"').join(' ');
const named = (l) => 'BaseType == ' + quote(l), classes = (l) => 'Class == ' + quote(l);
const rule = (show, conds, look) => [show ? 'Show' : 'Hide', ...conds.concat(look).map((l) => '\t' + l), ''];
const HIDDEN = ['SetFontSize 18', 'SetBackgroundColor 20 20 0 0'];
const show = (conds, look) => rule(true, conds, look), hide = (conds) => rule(false, conds, HIDDEN);
const BAR = '#' + '='.repeat(111);
const section = (...text) => [BAR, ...text.map((t) => '# ' + t), BAR, ''];

function look(o) {
  return ['SetFontSize ' + o.font, o.text && 'SetTextColor ' + o.text + ' 255', (o.border || o.text) && 'SetBorderColor ' + (o.border || o.text) + ' 255', o.back && 'SetBackgroundColor ' + o.back + ' 255',
    o.sound && 'PlayAlertSound ' + o.sound + ' 300', o.beam && 'PlayEffect ' + o.beam, o.icon && 'MinimapIcon ' + o.icon].filter(Boolean);
}
// Colours of NeverSink's filter by kind: [text, background, beam, icon].
const KINDS = {
  currency: { high: ['255 255 255', '245 105 90', 'Red', 'Red Circle'], mid: ['0 0 0', '245 105 90', 'Yellow', 'Yellow Circle'], quiet: ['0 0 0', '240 180 100', '', 'White Circle'] },
  metal: { high: ['255 255 255', '28 55 135', 'Red', 'Red UpsideDownHouse'], mid: ['0 0 0', '70 130 225', 'Yellow', 'Yellow UpsideDownHouse'], quiet: ['0 0 0', '125 180 240', '', 'White UpsideDownHouse'] },
  map: { high: ['255 255 255', '220 0 255', 'Red', 'Red Hexagon'], mid: ['0 0 0', '220 0 255', 'Purple', 'Yellow Hexagon'], quiet: ['0 0 0', '180 75 225', '', 'White Hexagon'] },
  support: { high: ['255 255 255', '188 96 37', 'Red', 'Yellow Star'], mid: ['0 0 0', '188 96 37', 'Blue', 'Blue Star'], quiet: ['188 96 37', '53 13 13', '', 'Brown Star'] },
  gem: { high: ['20 240 240', '6 0 60', 'Red', 'Red Triangle'], mid: ['20 240 240', '6 0 60', 'Cyan', 'Cyan Triangle'], quiet: ['20 240 240', '20 20 0', '', 'Cyan Triangle'] }
};
const SIZE = { high: [45, 1, 0], mid: [42, 2, 1], quiet: [36, 0, 2] }; // font, sound, icon size
function priceLook(kind, tier) {
  if (tier === 'top') return look({ font: 45, text: '255 0 0', back: '255 255 255', sound: 6, beam: 'Red', icon: '0 Red Star' });
  const [text, back, beam, icon] = KINDS[kind][tier], [font, sound, size] = SIZE[tier];
  return look({ font, text, back, sound, beam, icon: size + ' ' + icon });
}
const FIND = look({ font: 42, text: '0 240 190', back: '0 75 30', sound: 3, beam: 'Blue', icon: '0 Blue Diamond' });
const CHECK = look({ font: 42, text: '255 255 0', border: '220 220 0', back: '75 75 0', sound: 2, beam: 'Yellow', icon: '1 Yellow Diamond' });
const GOLD_RING = look({ font: 45, text: '255 215 0', border: '255 255 255', back: '90 60 0', sound: 3, beam: 'Yellow', icon: '0 Yellow Diamond' });
const RARE_QUIET = look({ font: 36, back: '20 20 0' }), MAGIC_QUIET = RARE_QUIET;
const TIER5_QUIET = look({ font: 40, text: '255 255 0', back: '20 20 0', icon: '2 Yellow Diamond' });
const MAGIC_FIND = look({ font: 40, text: '0 240 190', icon: '2 Blue Diamond' });
const GREEN = '74 230 58';
const CRAFT_QUIET = look({ font: 38, text: '255 255 255', border: GREEN, back: '20 20 0' });
const CRAFT_PAYS = look({ font: 42, text: '255 255 255', border: GREEN, back: '0 50 0', sound: 3, beam: 'Green', icon: '1 Green Diamond' });
const UPGRADE = look({ font: 40, border: GREEN, back: '20 20 0' }).concat('PlayEffect Green Temp');
const NOBILITY = look({ font: 45, text: GREEN, back: '0 50 0', sound: 3, beam: 'Green', icon: '0 Green Pentagon' });
const UNKNOWN = look({ font: 45, text: '0 255 255', back: '255 0 255', sound: 3, beam: 'Pink', icon: '0 Pink Pentagon' });

// ---------- the base at STRICT ----------
const HEAD = /^(#?)\s*(Show|Hide)\b/;
const keyOf = (l) => { const m = l.match(/\$type->(\S+) \$tier->(\S+)/); return m ? m[1] + '/' + m[2] : ''; };
const isBody = (l) => l.trim() !== '' && !HEAD.test(l) && !/^#[=-]/.test(l) && !/^# /.test(l);
// Blocks that stay as the preset has them.
const KEEP = new Set(['ut->rare/j2b', 'ut->rare/anyremaining4gear', 'ut->magic/anyremaining4gear', 'miscmapitemsextra/trialkeyultimatumtop', 'miscmapitemsextra/trialkeyultimatumhigh', 'miscmapitemsextra/trialkeyultimatumlow',
  'uniques/hideable']);
const RESTORE = new Set(['waystones/waystone_t14']); // switched off in the preset. Section A hides them from area level 79
// Normal bases of item level 79 to 81. They list at 1 Exalted Orb or less (trade site, 2026-12-23).
const OFF = new Set(['endgame->normalcraft->economy/group2t1', 'endgame->normalcraft->economy/group2t2', 'endgame->normalcraft->economy/group3t2']);
const without = (...words) => (body) => body.filter((l) => !words.some((w) => l.trim().startsWith(w)));
// Changed styles.
const RESTYLE = {
  'endgame->normalcraft->economy/group1t1': (b) => without('SetFontSize', 'PlayAlertSound', 'PlayEffect', 'MinimapIcon')(b).concat(['\tSetFontSize 40', '\tPlayAlertSound 3 300', '\tPlayEffect Yellow', '\tMinimapIcon 1 Yellow Diamond']),
  'waystones/waystone_t15': without('PlayAlertSound'),
  'jewels->generic/anyrare': (b) => without('SetFontSize', 'PlayAlertSound', 'PlayEffect', 'MinimapIcon')(b).concat(['\tSetFontSize 36', '\tMinimapIcon 2 Yellow Diamond'])
};

// NeverSink's tags: %D5 switches the block off at strictness 6 and over, %H5 hides it, %HS5 hides it with its sound, %RH5 switches a Hide block on.
function strictBase(lines) {
  const out = [], done = new Set(), seen = new Set();
  for (let i = 0; i < lines.length;) {
    const line = lines[i], h = line.match(HEAD);
    if (!h) { out.push(line); i++; continue; }
    let j = i + 1;
    while (j < lines.length && isBody(lines[j])) j++;
    const body = lines.slice(i + 1, j), key = keyOf(line), off = h[1] === '#', tag = line.match(/%([A-Z]+)(\d)/);
    const comment = () => out.push('#' + line, ...body.map((b) => '#\t' + b.trim())), open = () => out.push(line.replace(/^#/, ''), ...body.map((b) => '\t' + b.replace(/^#\s*/, '').trim()));
    const own = !key && /FilterBlade: Conditional Entry/.test(lines[i - 1] || '') && body.some((b) => /Class == "Two Hand Swords"/.test(b)); // an own rule of the preset: every Normal and Magic two-hand sword
    const kind = tag && +tag[2] < STRICT && !KEEP.has(key) ? tag[1] : '';
    if (key) seen.add(key);
    if (off) {
      if (RESTORE.has(key) || (kind === 'RH' && body.length)) { open(); done.add(key); } else out.push(line, ...body);
    } else if (own || OFF.has(key) || kind === 'D') { comment(); done.add(key || 'own rule'); }
    else if (kind === 'H' || kind === 'HS') out.push(line.replace(/^Show/, 'Hide'), ...without('PlayEffect', 'MinimapIcon', ...(kind === 'H' ? ['PlayAlertSound', 'CustomAlertSound'] : []))(body));
    else if (key === 'uniques/t3' && h[2] === 'Hide') { out.push(line.replace(/^Hide/, 'Show'), ...body, '\tPlayEffect Brown Temp', '\tMinimapIcon 2 Brown Star'); done.add(key); }
    else { out.push(line, ...(RESTYLE[key] ? RESTYLE[key](body) : body)); if (RESTYLE[key]) done.add(key); }
    i = j;
  }
  const lost = [...RESTORE, ...OFF, ...Object.keys(RESTYLE)].filter((k) => !seen.has(k));
  return { lines: out, lost };
}
// The line a section starts at. The first of its two titles is in the table of contents.
function sectionAt(lines, id) {
  const hits = lines.map((l, i) => (l.startsWith('# [[' + id + ']] ') ? i : -1)).filter((i) => i >= 0);
  if (hits.length !== 2) throw new Error('Section ' + id + ' of the base filter was not found');
  return /^#=+/.test(lines[hits[1] - 1]) ? hits[1] - 1 : hits[1];
}

// ---------- item lists of a newer NeverSink file ----------
// Blocks are matched by their tag. Only the BaseType line changes. A tier that is empty in one file and filled in the other is taken whole.
// The economy crafting groups stay: NeverSink's releases leave them empty.
function withLists(baseText, newer) {
  const BASE = /^(#?\s*)(BaseType\b.*)$/;
  const parts = (text) => {
    const out = [];
    let cur = null;
    for (const raw of text.split(/\r?\n/)) {
      if (HEAD.test(raw)) { cur = { key: keyOf(raw), block: [raw] }; out.push(cur); } else if (cur && raw.trim()) cur.block.push(raw); else { cur = null; out.push({ line: raw }); }
    }
    return out;
  };
  const listOf = (block) => { const l = block.find((x) => BASE.test(x)); return l ? l.match(BASE)[2].trim() : ''; };
  const fresh = new Map(), count = new Map(), out = [], stats = { blocks: 0, changed: 0, same: 0, noMatch: [], whole: [], kept: [] };
  for (const p of parts(newer)) if (p.key) fresh.set(p.key, (fresh.get(p.key) || []).concat([p.block]));
  for (const p of parts(baseText)) {
    if (!p.block) { out.push(p.line); continue; }
    if (!p.key) { out.push(...p.block); continue; }
    stats.blocks++;
    const n = count.get(p.key) || 0, nb = (fresh.get(p.key) || [])[n];
    count.set(p.key, n + 1);
    if (!nb) { stats.noMatch.push(p.key); out.push(...p.block); continue; }
    const was = listOf(p.block), now = listOf(nb);
    if (!was !== !now) {
      const stay = /normalcraft->economy/.test(p.key);
      stats[stay ? 'kept' : 'whole'].push(p.key);
      out.push(...(stay ? p.block : nb));
    } else if (was === now) { if (was) stats.same++; out.push(...p.block); }
    else { stats.changed++; out.push(...p.block.map((l) => { const b = l.match(BASE); return b ? b[1] + now : l; })); }
  }
  const text = out.join('\n').replace(/^(# VERSION:\s*\S+).*$/m, (m, a) => a + ' with base type lists from ' + listsOf(newer));
  return { text, stats };
}
const listsOf = (text) => { const l = (String(text).match(/^# VERSION:.*$/m) || [''])[0], m = l.match(/lists from (\S+)/) || l.match(/^# VERSION:\s*(\S+)/); return m ? m[1] : ''; };

// ---------- prices of stackable items ----------
function stackables(o, ctx) {
  const { L, items, valid } = ctx, tierOf = (v) => (v >= ctx.divine ? 'top' : v >= L.loud ? 'high' : v >= L.sound ? 'mid' : v >= L.show ? 'quiet' : 'hide');
  const groups = new Map(), low = [], hidden = [], thin = [], unknown = [], stacks = [], single = [];
  const put = (kind, tier, name) => { const k = kind + ' ' + tier; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(name); };
  const unitsOf = (name, p) => (p.units != null ? p.units : ctx.T.thin.units[name]);
  const isThin = (name, p, v) => { const u = unitsOf(name, p); return u != null && u < L.thin && p.category !== 'LineageSupportGems' && v < L.thinTo; };
  // The price list names two kinds of one key, "Zarokh's Reliquary Key: Against the Darkness". The game has one base type for them, the part
  // before the colon. The kind with the highest price counts.
  const rows = new Map();
  for (const [full, p] of Object.entries(items)) {
    if (!p || SKIP.has(p.category) || SPECIAL.has(full) || !(p.value > 0)) continue;
    const base = full.split(': ')[0], name = !valid.has(full) && valid.has(base) && !items[base] ? base : full;
    if (!rows.has(name) || p.value > rows.get(name).value) rows.set(name, p);
  }
  for (const [name, p] of rows) {
    if (!valid.has(name)) { unknown.push(name); continue; }
    const v = p.value, tier = tierOf(v), kind = ctx.kindOf(name);
    if (STACKS.has(name)) { stacks.push({ name, kind, v }); continue; }
    if (name === 'Exalted Orb') { put(kind, 'quiet', name); single.push({ name, v }); continue; } // the price unit
    if (tier === 'quiet' && isThin(name, p, v)) { thin.push(name); continue; }
    if (tier !== 'hide') { put(kind, tier, name); if (tier === 'quiet') single.push({ name, v }); continue; }
    if (/^(Currency|Verisium)$/.test(p.category) && !(unitsOf(name, p) < L.thin) && v * L.lowStack >= L.show && !/Shard$/.test(name)) low.push(name); else hidden.push(name);
  }
  const out = [];
  // Stacks first: a stack is worth its size.
  for (const s of stacks) {
    let last = Infinity;
    out.push('# A3. ' + s.name + ': the price of the stack counts.');
    for (const [tier, least] of [['top', ctx.divine], ['high', L.loud], ['mid', L.sound], ['quiet', L.show]]) {
      const n = Math.max(1, Math.ceil(least / s.v - 1e-9));
      if (n >= last) continue;
      out.push(...show((n > 1 ? ['StackSize >= ' + n] : []).concat(named([s.name])), priceLook(s.kind, tier)));
      last = n;
    }
    if (last > 1) out.push(...hide(['StackSize < ' + last, named([s.name])]));
  }
  const sizes = new Map();
  for (const x of single) { const n = Math.ceil(L.sound / x.v - 1e-9); if (n > 1 && (n <= MOST_STACK || x.name === 'Exalted Orb')) sizes.set(n, (sizes.get(n) || []).concat(x.name)); }
  if (sizes.size) out.push('# A4. Stacks of ' + L.sound + ' Exalted Orbs or more. One item is under that.');
  for (const [n, list] of [...sizes].sort((a, b) => a[0] - b[0])) out.push(...show(['StackSize >= ' + n, named(list.sort())], priceLook('currency', 'mid')));
  const TITLE = { top: '1 Divine Orb or more', high: L.loud + ' Exalted Orbs to 1 Divine Orb', mid: L.sound + ' to ' + L.loud + ' Exalted Orbs', quiet: L.show + ' to ' + L.sound + ' Exalted Orbs, no sound' };
  for (const tier of TIERS) {
    out.push('# A5. Price of one item: ' + TITLE[tier] + '.');
    // The dearest tier has one style for every kind.
    const kinds = Object.keys(KINDS).filter((k) => groups.has(k + ' ' + tier)), sets = tier === 'top' ? [kinds.flatMap((k) => groups.get(k + ' ' + tier))].filter((l) => l.length) : kinds.map((k) => groups.get(k + ' ' + tier));
    sets.forEach((l, i) => out.push(...show([named(l.sort())], priceLook(kinds[i], tier))));
  }
  if (low.length) out.push('# A6. Currency under ' + L.show + ' Exalted Orbs: stacks of ' + L.lowStack + ' or more, no sound.', ...show(['StackSize >= ' + L.lowStack, named(low.sort())], priceLook('currency', 'quiet')));
  const all = hidden.concat(low, thin).sort();
  if (all.length) out.push('# A7. Under ' + L.show + ' Exalted Orbs, or under ' + L.thinTo + ' with less than ' + L.thin + ' units traded.', ...hide([named(all)]));
  const count = (tier) => [...groups].filter(([k]) => k.endsWith(' ' + tier)).reduce((n, [, l]) => n + l.length, 0);
  return { lines: out, report: { top: count('top'), high: count('high'), mid: count('mid'), quiet: count('quiet'), low, hidden, thin, unknown, stacks: stacks.map((s) => s.name) }, tierOf, isThin };
}

// Tablets have one name and a price for each rarity. The dearest style is that of 30 Exalted Orbs: a Normal tablet can have a handful of listings.
// No tablet is hidden.
function tablets(ctx, st) {
  const sets = new Map(), out = [];
  for (const [id, p] of Object.entries(ctx.items)) {
    const m = id.match(/^(.+ Tablet) (Normal|Magic|Rare)$/);
    if (!m || !p || !(p.value > 0) || !ctx.valid.has(m[1])) continue;
    const t = st.tierOf(p.value), k = (t === 'top' ? 'high' : t === 'hide' ? 'quiet' : t) + ' ' + m[2];
    sets.set(k, (sets.get(k) || []).concat(m[1]));
  }
  for (const tier of TIERS) for (const r of ['Normal', 'Magic', 'Rare']) { const l = sets.get(tier + ' ' + r); if (l) out.push(...show(['Rarity ' + r, named(l.sort())], priceLook('map', tier))); }
  return out.length ? ['# K3. Tablets by rarity and price.', ...out] : [];
}

// Uncut gems have one name and a level. Levels without a price keep the rules of the base.
function gems(ctx, st) {
  const out = ['# A8. Uncut gems by level and price.'], rows = [];
  for (const kind of ['Skill', 'Spirit', 'Support']) {
    const name = 'Uncut ' + kind + ' Gem', levels = [];
    for (let g = 1; g <= 20; g++) {
      const id = name + ' (Level ' + g + ')', p = ctx.items[id];
      if (p && p.value > 0) levels.push({ g, tier: st.tierOf(p.value) === 'quiet' && st.isThin(id, p, p.value) ? 'hide' : st.tierOf(p.value) });
    }
    // Neighbouring levels with the same rule are one block.
    for (let i = 0; i < levels.length;) {
      let j = i;
      while (j + 1 < levels.length && levels[j + 1].g === levels[j].g + 1 && levels[j + 1].tier === levels[i].tier) j++;
      const a = levels[i].g, b = levels[j].g, conds = (a === b ? [(a === 20 ? 'GemLevel >= ' : 'GemLevel ') + a] : ['GemLevel >= ' + a].concat(b === 20 ? [] : ['GemLevel <= ' + b])).concat('BaseType "' + name + '"', MAPS);
      out.push(...(levels[i].tier === 'hide' ? hide(conds) : show(conds, priceLook('gem', levels[i].tier))));
      rows.push([kind, a, b, levels[i].tier]);
      i = j + 1;
    }
  }
  return { lines: out, rows };
}

// ---------- the loaded builds ----------
const inWords = (l) => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' : '') + (l[l.length - 1] || '');
const spoken = (l) => inWords(l.map((c) => SPOKEN[c]));
const plain = (t) => String(t == null ? '' : t).replace(/[^\w' -]/g, '').trim().slice(0, 40); // text of a guide in a comment of the filter
const title = (t) => String(t == null ? '' : t).replace(/[^\w' ,:&+/()-]/g, '').trim().slice(0, 110); // the name of a profile
const arr = (v) => (Array.isArray(v) ? v : []), uniq = (l) => [...new Set(l)], alike = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const typesOf = (l) => uniq(arr(l).map((t) => (t === 'energy_shield' ? 'es' : t)).filter((t) => t === 'armour' || t === 'evasion' || t === 'es'));
const SETS = ['set1', 'set2', 'set3', 'extra'];
const HELD = /^(?:weapon|offhand|quiver)/, WORN = /^(?:helmet|body|gloves|boots)(?:Extra)?$/;
// What is known about the gear of a build. The guide stands first, then its profile, then the class of the character.
//   { weapons, offs, types, other, ward, bases: { held, worn }, minAps, from, source, made }
//     weapons, offs  item classes of every weapon set, those of the guide first. offs: for the other hand, quivers too. A class in both hands is a weapon
//     types          'armour', 'evasion', 'es'. other: Mana, Life and the like, for a build whose profile has none of the three. ward: it wears Runic Ward
//     bases          base items of the profile: held for weapons and off-hands, worn for helmet, body, gloves and boots
//     from           'guide', 'build' (the profile) or 'class' (the classes most builds of the class use), '' without a weapon
//     source         ascendancy and name of the profile that gave something
//     squire         { classes, bases } of the Squire in the guide (squireGear of src/guideParts.js) are added to these lists
//     made           a build the tables of the data file were made for. It gets no types, bases or attack rate from its profile
// match 'ascendancy': the profile is the closest build with another skill. Its other weapon sets and, where the guide names a defence, its armour do not count.
function wearOf(b, data) {
  const g = wearOwn(b, data), S = b.squire || {}, off = SHIELDS.concat('Bucklers', 'Foci', 'Quivers'), bases = arr(S.bases), classes = arr(S.classes).filter((c) => Object.hasOwn(SPOKEN, c) && !g.weapons.includes(c) && !g.offs.includes(c));
  return !classes.length && !bases.length ? g : Object.assign(g, { weapons: g.weapons.concat(classes.filter((c) => !off.includes(c))), offs: g.offs.concat(classes.filter((c) => off.includes(c))), bases: { held: uniq(g.bases.held.concat(bases)), worn: uniq(g.bases.worn.concat(bases)) } });
}
function wearOwn(b, data) {
  const T = data || tables(), P = b.profile && typeof b.profile === 'object' ? b.profile : {}, W = P.weapons && typeof P.weapons === 'object' ? P.weapons : {}, use = W.use || 'set1', now = W[use] || {}, weapons = [], offs = [];
  const put = (list, off) => { for (const c of arr(list)) if (typeof c === 'string' && c && !weapons.includes(c) && !offs.includes(c)) (off ? offs : weapons).push(c); };
  for (const [c, role] of Object.entries(b.weaponClasses || {})) put([c], role === 'offhand' || role === 'quiver');
  const said = weapons.slice(), saidOff = offs.length, close = b.match === 'ascendancy', guess = !said.length && !P.id;
  let from = said.length ? 'guide' : '';
  if (!said.length && arr(now.main).length) { put(guess ? now.main.slice(0, T.fallback.classes) : now.main); from = guess ? 'class' : 'build'; }
  if (!saidOff && (!said.length || arr(now.main).some((c) => said.includes(c)))) put(now.off, true);
  // The other sets. A guide with two weapon classes names its sets itself. The sets of the closest build of another skill do not count.
  if (!guess && !close && (!said.length || (said.length === 1 && Object.hasOwn(SPOKEN, said[0])))) for (const k of SETS.concat(said.length ? [] : 'alt')) if (k !== use && W[k]) { put(W[k].main); put(W[k].off, true); }
  const own = typesOf(b.defences), one = own.length ? own : typesOf([b.defence]), more = arr(P.defence);
  if (alike(weapons.concat(offs), T.made.classes) && alike(one, T.made.defence)) return { weapons, offs, types: one, other: [], ward: false, bases: { held: [], worn: [] }, minAps: 0, from, source: '', made: true };
  const types = own.length ? uniq(own.concat(close ? [] : typesOf(more))) : more.length ? typesOf(more) : one, bases = (re) => uniq(Object.entries(P.gear || {}).filter(([s]) => re.test(s)).flatMap(([, g]) => (g ? [g].concat(arr(g.alt)) : [])).flatMap((p) => arr(p && p.bases)));
  return { weapons, offs, types, other: types.length ? [] : more.filter((t) => Object.hasOwn(OTHER_DEFENCE, t)), ward: more.includes('ward'), bases: { held: bases(HELD), worn: close && own.length ? [] : bases(WORN) }, minAps: +P.minAps > 0 ? +P.minAps : 0, from, source: P.id ? [P.ascendancy, P.name].filter(Boolean).join(', ') : '', made: false };
}
// { weapons, offs, own, defences, unknown, absent, rows }. offs: classes for the other hand, quivers too. own: classes without a list of trade asks in
// the tables, their rules go by drop level (M8). unknown: a build has no weapon of a class the filter knows. absent: classes of the guides that
// NeverSink's filter does not have. The game accepts class names it knows only.
// Every mix of defence types: ['e', 'es'] gives 'e', 'es' and 'e,es'.
const mixes = (keys) => ['a', 'e', 'es'].filter((k) => keys.includes(k)).reduce((l, k) => l.concat([[k]], l.map((x) => x.concat(k))), []).map((x) => x.join());
function buildsOf(o, T, bases) {
  const rows = (o.builds || []).filter(Boolean).map((b) => {
    const g = wearOf(b, T), def = g.types.map((t) => DEFENCE[t]), weapons = [], offs = [], absent = [];
    for (const c of g.weapons.concat(g.offs)) {
      const kinds = c !== 'Shields' ? [c] : SHIELDS.filter((s) => !def.length || Object.entries(bases).some(([n, v]) => v[2] && def.some(([k]) => v[2][k] > 0) && classOf(n, bases) === s));
      for (const k of kinds) if (!Object.hasOwn(SPOKEN, k)) absent.push(k); else if (!weapons.includes(k) && !offs.includes(k)) (g.offs.includes(c) ? offs : weapons).push(k);
    }
    return { name: [plain(b.className), plain(b.ascendancy)].filter(Boolean).join(', '), label: plain(b.label), def, weapons, offs, absent, other: g.other, ward: g.ward, bases: g.bases, minAps: g.minAps, from: g.from, source: title(g.source) };
  });
  const all = (k) => uniq(rows.flatMap((r) => r[k])), unknown = !rows.length || rows.some((r) => !r.weapons.length);
  // Without a known weapon the rules of the fallback classes stay. They show every class at tier 5.
  const weapons = uniq(all('weapons').concat(unknown ? T.fallback.weapon : [])), offs = uniq(all('offs').concat(unknown ? T.fallback.offhand : []));
  return { weapons, offs, own: GEAR.filter((c) => (weapons.includes(c) || offs.includes(c)) && !T.rare.listed.includes(c)), defences: uniq(rows.flatMap((r) => mixes(r.def.map(([k]) => k)))), ward: rows.some((r) => r.ward), unknown, absent: all('absent'), rows };
}
// Good bases of the build that have no rule of their own: { weapons, armour, leftOut }. A weapon or off-hand base is good from a drop level, or when a build guide
// wants it. In classes whose value does not come from the base every base is good. The held bases of a profile are good at every drop level: a low one is named for its
// own line. Armour: the highest base with the defence of the build alone, in each class, and with each mix of its types for a build with two. The worn bases of a
// profile are added from the drop level of a wanted base. A base without data in data/craft-weights.json counts by its name. leftOut: bases of a profile the base
// filter does not name. They have the rules of their class.
function buildBases(ctx, demand, wanted, fast) {
  const { L, T, valid, seen, build } = ctx, all = Object.entries(ctx.bases).filter(([b]) => valid.has(b)).map(([b, v]) => ({ b, level: v[1], cls: classOf(b, ctx.bases) || (v[0] === THREE ? 'Body Armours' : ''), def: ['a', 'e', 'es'].filter((k) => (v[2] || {})[k] > 0).join() }));
  const good = (x) => T.rare.anyBase.includes(x.cls) || x.level >= L.goodBase || (x.level >= L.baseLevel && demand[x.b] > 0), names = (l) => uniq(l.map((x) => x.b)).filter((b) => !wanted[b]).sort();
  const armour = build.defences.flatMap((def) => ARMOUR.flatMap((cls) => { const l = all.filter((x) => x.cls === cls && x.def === def), top = Math.max(...l.map((x) => x.level)); return l.filter((x) => x.level === top && !seen.coldBase(x.b)); }));
  const by = new Map(all.map((x) => [x.b, x])), used = (b, r) => { const c = ctx.bases[b] ? classOf(b, ctx.bases) : ''; return !c || r.weapons.includes(c) || r.offs.includes(c); };
  const held = build.rows.flatMap((r) => r.bases.held.filter((b) => used(b, r))), worn = build.rows.flatMap((r) => r.bases.worn), of = (l, f) => uniq(l).filter((b) => valid.has(b)).map((b) => by.get(b) || { b }).filter(f);
  const mine = of(held, (x) => !fast.includes(x.b)), dress = of(worn, (x) => !x.cls || (ARMOUR.includes(x.cls) && (x.level >= L.baseLevel || T.rare.anyBase.includes(x.cls))));
  return { weapons: names(all.filter((x) => build.own.includes(x.cls) && good(x) && !fast.includes(x.b)).concat(mine)), armour: names(armour.concat(dress)), leftOut: uniq(held.concat(worn)).filter((b) => !valid.has(b)).sort() };
}

// ---------- gear ----------
// The price checks of rare items by base and by class: { base: [checks, those at 1 Chaos Orb or more] }. The larger count of the table and the live list is used.
// A name with 'Exceptional' or 'Superior' in front is a Normal item. A runeforged base counts for its plain one.
function seenRares(o, ctx) {
  const live = {}, bases = {};
  for (const c of o.checks || []) {
    const [name, b0] = String((c && c.name) || '').split(', '), b = String(b0 || '').replace(/^Rune(forged|mastered) /, '');
    if (!c || c.unique || !(c.ex > 0) || !ctx.bases[b] || /^(Exceptional|Superior) /.test(name)) continue;
    const x = (live[b] = live[b] || [0, 0]);
    x[0]++;
    if (c.ex >= ctx.worth) x[1]++;
  }
  const kept = (ctx.T.seen || {}).bases || {};
  for (const b of new Set(Object.keys(live).concat(Object.keys(kept)))) {
    bases[b] = !kept[b] || (live[b] && live[b][0] >= kept[b][0]) ? live[b] : kept[b];
  }
  const { L } = ctx;
  return {
    bases, hit: (b) => !!bases[b] && bases[b][1] > 0, coldBase: (b) => !!bases[b] && bases[b][0] >= L.coldBase && !bases[b][1],
    // Classes of which no check, or under a share of many checks, is at 1 Chaos Orb or more. skip(base): bases with a rule of their own.
    coldClasses(skip) {
      const cls = {};
      for (const [b, x] of Object.entries(bases)) { const c = classOf(b, ctx.bases); if (c && !skip(b)) { const y = (cls[c] = cls[c] || [0, 0]); y[0] += x[0]; y[1] += x[1]; } }
      return new Set(Object.keys(cls).filter((c) => (!cls[c][1] && cls[c][0] >= L.coldClass) || (cls[c][0] >= L.manyChecks && cls[c][1] / cls[c][0] < L.coldShare)));
    }
  };
}
// The armour bases that sell: wanted by builds, asked at 1 Divine Orb or more, or a dear own copy.
const demandOf = (o) => { const d = {}; for (const r of o.demand || []) if (r.rarity !== 'unique') for (const b of r.bases || []) d[b] = (d[b] || 0) + (+r.demand || 0); return d; };
function wantedBases(o, ctx, demand) {
  const { L, T, valid } = ctx, own = Object.assign({}, T.own.bases), rows = {};
  for (const c of o.checks || []) { const b = c && !c.unique && c.ex >= L.own && String(c.name || '').split(', ').slice(1).join().replace(/^Rune(forged|mastered) /, ''); if (b) own[b] = Math.max(own[b] || 0, 1); }
  for (const [b, v] of Object.entries(ctx.bases)) {
    const cls = (CLASS_OF.find(([re]) => re.test(v[0])) || [])[1];
    if (!cls || cls === 'Two Hand Swords' || !valid.has(b) || ctx.seen.coldBase(b)) continue;
    const d = demand[b] || 0, a = T.asks.bases[b] || 0, n = own[b] || 0;
    if (d >= L.demand || a >= L.asks || n >= 1) rows[b] = { cls, demand: Math.round(d), asks: a, own: n };
  }
  return rows;
}
// Bases on which the top attack speed roll reaches the rate the build needs: [{ cls, aps, name, list }]. In the classes of limits.fastWeapon that is the rate
// of the worn weapon. Without one, and in the other classes, it is the attack rate of the profile. list: empty when no base reaches it.
function fastBases(o, ctx) {
  const { T, L, build } = ctx, worn = arr(o.worn).concat(o.sword ? [Object.assign({ cls: 'Two Hand Swords' }, o.sword)] : []).filter((w) => w && w.aps > 0);
  return build.weapons.filter((c) => T.speed.roll[c] > 0).map((cls) => {
    const w = L.fastWeapon.includes(cls) && worn.find((x) => x.cls === cls), need = build.rows.filter((r) => r.minAps > 0 && r.weapons[0] === cls).map((r) => r.minAps), aps = w ? w.aps : need.length ? Math.min(...need) : 0;
    if (!aps) return null;
    return { cls, aps, name: w ? String(w.name || 'the worn ' + SPOKEN[cls].replace('two-hand ', '')).replace(/[^\w' -]/g, '') : '', list: Object.entries(ctx.bases).filter(([b, v]) => v[1] >= T.speed.level && v[2] && v[2].at && ctx.valid.has(b) && classOf(b, ctx.bases) === cls && 1000 / v[2].at * (1 + T.speed.roll[cls] / 100) >= aps - 0.005).map(([b]) => b).sort() };
  }).filter(Boolean);
}
const startOf = (t) => t.from || 'magic';

function gear(o, ctx, st) {
  const { L, T, valid } = ctx, has = (l) => l.filter((b) => valid.has(b)), miss = (l) => l.filter((b) => !valid.has(b));
  const known = (re) => [...ctx.jewellery].filter((b) => re.test(b)).sort(), rings = known(/Ring$/), amulets = known(/Amulet$/), belts = known(/Belt$/);
  const demand = demandOf(o), wanted = wantedBases(o, ctx, demand), W = Object.keys(wanted).sort(), { seen, build } = ctx, speed = fastBases(o, ctx), fast = speed.flatMap((x) => x.list);
  const R = T.rare, targets = o.targets || [], G = buildBases(ctx, demand, wanted, fast), mine = G.weapons.concat(G.armour).sort(), OFFS = build.offs.filter((c) => !R.anyBase.includes(c)), hide4 = R.hide4.filter((c) => !build.own.includes(c)), warm = (l) => l.filter((b) => !seen.coldBase(b)), cold = (l) => l.filter((b) => seen.coldBase(b));
  // Bases with an own check at 1 Chaos Orb or more that are no wanted base. Two-hand swords of the worn kind have rule M7.
  const hits = Object.keys(seen.bases).filter((b) => seen.hit(b) && valid.has(b) && !wanted[b] && !fast.includes(b) && GEAR.includes(classOf(b, ctx.bases))).sort();
  const coldGear = cold(Object.keys(seen.bases)).filter((b) => valid.has(b) && GEAR.includes(classOf(b, ctx.bases)) && !build.own.includes(classOf(b, ctx.bases))).sort(), coldSet = seen.coldClasses((b) => !!wanted[b] || fast.includes(b)), coldClasses = GEAR.filter((c) => coldSet.has(c) && !build.own.includes(c));
  // A target without a price from the market (unread) adds no base.
  const starts = targets.filter((t) => !t.unread && startOf(t) === 'magic' && t.base && !JEWELLERY.includes(t.cls)).map((t) => t.base);
  const M = [...new Set(starts.concat(T.magic.bases))].sort(), magic = [...new Set(has(M).concat(W.filter((b) => wanted[b].demand >= L.demand)))].sort();
  const loud = [...new Set(has(R.rings.loud).concat(rings.filter((b) => seen.bases[b] && seen.bases[b][0] >= L.coldClass && seen.bases[b][1] / seen.bases[b][0] >= L.loudShare)))].sort(), quietRings = has(R.rings.quiet), hideRings = has(R.rings.hide), otherRings = rings.filter((b) => ![...loud, ...quietRings, ...hideRings].includes(b));
  const slow = warm(has(R.swords.all)).filter((b) => !fast.includes(b)), swords3 = warm(has(R.swords.tier3)).filter((b) => !fast.includes(b) && !slow.includes(b));
  const magicRings = has(T.magic.rings), T4 = GEAR.filter((c) => !hide4.includes(c));
  // NeverSink's filter compares this condition with >= and <= only. One tier is written with both.
  const tiers = (t) => (t ? [].concat(t) : []).flatMap((x) => (/^\d/.test(x) ? ['>= ' + x, '<= ' + x] : [x])).map((x) => 'UnidentifiedItemTier ' + x);
  const rare = (conds, tier) => tiers(tier).concat('Rarity Rare', conds, MAPS), blue = (conds, tier) => tiers(tier).concat('Rarity Magic', conds, MAPS);
  const some = (list, f) => (list.length ? f(list) : []);

  // Normal bases of crafts, and the starts of the targets that pass.
  const K = section('K. Bases of crafts, tablets, Normal and Magic jewels.'), pay = [];
  for (const id of o.pay || []) {
    const t = targets.find((x) => x.id === id);
    if (!t || !t.base || !valid.has(t.base) || !['normal', 'magic', 'rare'].includes(startOf(t))) continue;
    const r = startOf(t);
    pay.push(id);
    K.push('# K1. Start of a craft target that passes on the Craft page: ' + id + '.', ...show(['ItemLevel >= ' + (t.ilvlMin || t.ilvl || 75), 'Corrupted False', 'Rarity ' + r[0].toUpperCase() + r.slice(1), named([t.base]), MAPS], CRAFT_PAYS));
  }
  for (const c of T.normal) if (valid.has(c.base)) K.push('# K2. Normal ' + c.base + ', item level ' + c.ilvl + ' or higher. No sound.', ...show(['ItemLevel >= ' + c.ilvl, 'Corrupted False', 'Rarity Normal', named([c.base]), MAPS], CRAFT_QUIET));
  // After K1: a tablet or a Normal jewel can be the start of a target.
  K.push(...tablets(ctx, st));
  K.push('# K4. Normal and Magic jewels. Time-Lost and corrupted jewels are shown.', ...hide(['Corrupted False', 'Rarity Normal Magic', classes(['Jewels']), named(['Emerald', 'Ruby', 'Sapphire']), MAPS]));

  const S = section('M. Magic and Rare gear by unidentified tier.', 'Exotic bases, exceptional items and economy crafting bases come first. An identified item counts as tier 0.',
    'Sound 3: check it first. Sound 2: check it. No sound: small text only.');
  S.push('# M1. Items the game marks as always shown.', ...show(['AlwaysShow True', 'Rarity Normal Magic Rare', classes(GEAR.concat(JEWELLERY))], look({ font: 40, text: '0 240 190', sound: 3, beam: 'Blue Temp' })));
  S.push(...some(loud, (l) => ['# M2. Rare rings that sell.', ...show(rare([named(l)]), GOLD_RING)]));
  S.push('# M3. Rare amulets. Bases without a price check at 1 Chaos Orb: no sound to tier 3.', ...show(rare([named(amulets)], '>= 4'), FIND), ...some(cold(amulets), (l) => show(rare([named(l)], '<= 3'), RARE_QUIET)), ...show(rare([named(warm(amulets))], '<= 3'), CHECK));
  S.push('# M4. Other rare rings: sound 3 at tier 5, sound 2 at tier 4, no sound under that.', ...some(hideRings, (l) => hide(rare([named(l)], '<= 3'))), ...some(cold(rings), (l) => show(rare([named(l)], '>= 5'), CHECK)),
    ...show(rare([named(rings.filter((b) => !loud.includes(b)))], '4'), CHECK), ...show(rare([named(quietRings.concat(otherRings).sort())], '<= 3'), RARE_QUIET));
  S.push('# M5. Rare belts: tier 3 and higher.', ...(coldSet.has('Belts') ? show(rare([named(belts)], '>= 5'), TIER5_QUIET).concat(show(rare([named(belts)], ['>= 3', '<= 4']), RARE_QUIET)) : show(rare([named(belts)], '3'), CHECK)), ...hide(rare([named(belts)], '<= 2')));
  S.push(...some(W, (l) => ['# M6. Rare armour on the bases that sell: tier 3 and higher.', ...show(rare([named(l)], '>= 4'), FIND), ...show(rare([named(l)], '3'), CHECK)]));
  for (const x of speed) S.push(...some(x.list, (l) => ['# M7. ' + (x.name ? many(x.cls) + ' that can reach the ' + x.aps + ' attacks per second of ' + x.name : 'Bases of the class ' + x.cls + ' that can reach ' + x.aps + ' attacks per second, the rate the build needs') + '.', ...show(rare([named(l)], '<= 3'), UPGRADE), ...show(rare([named(l)], '>= 4'), FIND)]));
  S.push(...some(slow.concat(swords3), (l) => ['# M8. Other two-hand swords with asks at 1 Divine Orb or more: tier 3.', ...show(rare([named(l.sort())], '3'), RARE_QUIET)]));
  S.push(...some(hits, (l) => ['# M8. Bases with a price check at 1 Chaos Orb or more: tier 4 and higher.', ...show(rare([named(l)], '>= 4'), CHECK)]));
  const good = mine.filter((b) => !hits.includes(b));
  if (build.ward) S.push('# M8. Armour and shields with Runic Ward: tier 3 without sound, tier 4 and higher with sound 2.', ...show(rare(['BaseWard >= 1', classes(WARDED)], '>= 4'), CHECK), ...show(rare(['BaseWard >= 1', classes(WARDED)], '3'), RARE_QUIET));
  S.push(...some(mine, (l) => ['# M8. Weapons and off-hands of the build and its highest armour bases: tier 3 without sound, tier 4 and higher with sound 2.', ...some(good, (g) => show(rare([named(g)], '>= 4'), CHECK)), ...show(rare([named(l)], '3'), RARE_QUIET)]));
  S.push('# M9. Tier 5 on bases and classes with no or few price checks at 1 Chaos Orb: shown without sound. Other gear of tier 5 has sound 2.', ...some(coldGear, (l) => show(rare([named(l)], '>= 5'), TIER5_QUIET)), ...some(coldClasses, (l) => show(rare([classes(l)], '>= 5'), TIER5_QUIET)),
    ...show(rare([classes(GEAR)], '>= 5'), CHECK));
  S.push('# M9. Rare gear of tier 4. Bases under drop level ' + L.baseLevel + ' count in the classes whose value does not come from the base.',
    ...hide(rare(['DropLevel < ' + L.baseLevel, classes(GEAR.filter((c) => !R.anyBase.includes(c)))], '4')), ...some(OFFS, (l) => show(rare([classes(l)], '4'), CHECK)), ...some(hide4, (l) => hide(rare([classes(l)], '4'))),
    ...show(rare([classes(T4.filter((c) => !OFFS.includes(c)))], '4'), RARE_QUIET));
  S.push('# M10. All other rare gear of tier 3 or lower.', ...hide(rare([classes(GEAR)], '<= 3')));
  S.push('# M11. Magic gear: tier 5 on the start bases of craft targets and on wanted bases, no sound. The start of a target that passes has rule K1.', ...show(blue([named(magic)], '>= 5'), MAGIC_FIND), ...hide(['Rarity Magic', classes(GEAR), MAPS]));
  S.push('# M12. Magic jewellery: tier 5, and tier 3 and 4 on amulets and the rings of craft targets.', ...show(['ItemLevel >= ' + T.magic.amuletLevel].concat(blue([named(amulets.concat(magicRings))], ['>= 3', '<= 4'])), MAGIC_QUIET),
    ...hide(blue([named(rings.concat(amulets, belts))], '<= 4')), ...show(blue([named(rings.filter((b) => !magicRings.includes(b)).concat(belts))], '>= 5'), MAGIC_QUIET));
  S.push('# M13. Life and Mana Flasks. An Ultimate Life Flask is asked at 0.9 Exalted Orbs (2026-12-28).', ...hide(['Rarity Normal Magic', named(has(['Ultimate Life Flask', 'Ultimate Mana Flask'])), MAPS]));

  const B = section('B. Normal and Magic gear without a rule above.').concat(hide(['Rarity Normal Magic', classes(GEAR), MAPS]));
  const all = rings.concat(amulets, belts);
  const fresh = (r) => show([r, classes(JEWELLERY), MAPS], UNKNOWN);
  const J1 = section('J. Normal and Magic rings, amulets and belts.', 'Bases the filter knows are hidden here. A base it does not know is shown.').concat(hide(['Rarity Normal Magic', classes(JEWELLERY), named(all), MAPS]), fresh('Rarity Normal Magic'));
  const J2 = section('J. Rare rings, amulets and belts the filter does not know.').concat(fresh('Rarity Rare')); // section M has the rules of the known ones
  const lost = miss([...T.magic.bases, ...R.swords.all, ...R.swords.tier3, ...R.rings.loud, ...R.rings.quiet, ...R.rings.hide, ...T.magic.rings, ...T.normal.map((c) => c.base)]);
  return { K, M: S, B, J1, J2, report: { build: { weapons: build.weapons, offs: build.offs, own: build.own, unknown: build.unknown, absent: build.absent, bases: G.weapons, armour: G.armour, leftOut: G.leftOut, ward: build.ward, speed, from: build.rows.map((r) => r.from) }, wanted, hits, cold: coldGear, coldClasses, loudRings: loud, fast, magic, pay, lost, leftOut: miss(starts) } };
}

// ---------- uniques ----------
const COPIES = ['uniques/twicecorrupteduniques', 'uniques/vaalmodunique', 'uniques/overqualityuniques', 'uniques/oversocketuniques1', 'uniques/oversocketuniques2', 'uniques/corrupteduniques', 'uniques/vaaltypeuniques'];
function uniques(o, ctx, lines) {
  const best = {}, { L, valid } = ctx;
  for (const [name, list] of Object.entries((o.uniques || {}).items || {})) for (const r of [].concat(list || [])) if (r && valid.has(r.base) && r.ex > 0 && !(best[r.base] && best[r.base].ex >= r.ex)) best[r.base] = { name, ex: r.ex };
  const starts = new Set((o.targets || []).filter((t) => /^(anvil|exchange)-/.test(t.id) && t.buy && t.buy.type).map((t) => t.buy.type).concat(((ctx.T.uniques || {}).starts) || []));
  const groups = { top: [], high: [], mid: [], quiet: [] };
  for (const [b, x] of Object.entries(best)) groups[x.ex >= ctx.divine ? 'top' : x.ex >= L.loud ? 'high' : x.ex >= L.uniqueSound || starts.has(b) ? 'mid' : 'quiet'].push(b);
  const block = (key) => { // a block of the base, as it stands there
    const i = lines.findIndex((l) => keyOf(l) === key && /^(Show|Hide)/.test(l));
    if (i < 0) return [];
    let j = i + 1;
    while (j < lines.length && isBody(lines[j])) j++;
    return ['Show', ...lines.slice(i + 1, j).map((l) => '\t' + l.trim()), ''];
  };
  const out = section('U. Unique items. Every one is shown.', 'The sound follows the dearest unique item of the base. An unidentified item shows its base only.', 'A base without a price keeps the rules of NeverSink below.');
  const put = (tier, text) => { if (groups[tier].length) out.push('# U. Dearest unique item: ' + text + '.', ...show(['Rarity Unique', named(groups[tier].sort())], priceLook('support', tier))); };
  out.push(...block('uniques/sekhemaring'));
  put('top', '1 Divine Orb or more');
  put('high', L.loud + ' Exalted Orbs to 1 Divine Orb');
  out.push('# U. Special copies: twice corrupted, Vaal modifier, high quality, extra sockets.', ...COPIES.flatMap(block));
  put('mid', L.uniqueSound + ' to ' + L.loud + ' Exalted Orbs, or the start of an anvil or exchange target');
  put('quiet', 'under ' + L.uniqueSound + ' Exalted Orbs, no sound');
  return { lines: out, report: { top: groups.top, high: groups.high, mid: groups.mid, quiet: groups.quiet, dearest: best } };
}

// ---------- the file ----------
// A long text in more lines of a comment, cut after a comma.
function wrap(text) {
  const out = [];
  let l = '';
  for (const p of text.split(/(?<=, )/)) { if (l && l.length + p.length > 220) { out.push(l.trimEnd()); l = '  '; } l += p; }
  return out.concat(l);
}
// The builds in the header: { who, lines }. who: the weapon classes, for the first line. lines: only for builds with rules of their own.
function buildHead(build, G, T) {
  const L = T.limits, usual = spoken(T.fallback.weapon.concat(T.fallback.offhand)), rows = build.rows, wide = rows.length > 1, lines = [];
  if (!rows.length) return { who: ' ' + usual, lines };
  const who = uniq(rows.map((r) => (r.weapons.length && r.from !== 'class' ? spoken(r.weapons.concat(r.offs)) : 'weapon not known' + (r.offs.length ? ', ' + spoken(r.offs) : '')))); // two builds with the same weapons are named once
  const none = G.speed.filter((x) => !x.list.length && !x.name);
  if (build.own.length || G.armour.length || G.bases.length || build.ward || build.unknown || build.absent.length) {
    for (const r of rows) {
      const defence = r.def.map(([, name]) => name).concat(r.ward ? OTHER_DEFENCE.ward : []), player = wide && r.label ? ' ' + r.label : '';
      lines.push('Build' + player + ': ' + (r.name || 'class not known') + '. Item classes: ' + (r.weapons.concat(r.offs).join(', ') || 'none known') + '. Defence: ' + (inWords(defence) || (r.other.length ? inWords(r.other.map((t) => OTHER_DEFENCE[t])) + ', no type of armour' : 'not known')) + '.');
      if (r.source) lines.push('Build data' + player + ': ' + r.source + '. Used for what the guide does not name: weapon sets, defence types and bases.');
      if (r.from === 'class') lines.push('The weapon of the build' + player + ' is not known. Its item classes are those most builds of the class use.');
    }
    if (build.own.length) lines.push('Shown of the rare ' + inWords(build.own) + ': tier 3 and higher on good bases, tier 4 from drop level ' + L.baseLevel + ', tier 5 on every base. Rule M8.');
    if (G.armour.length) lines.push('Shown of the rare armour from tier 3, next to the bases that sell: ' + G.armour.join(', ') + '. Rule M8.');
    if (build.unknown) lines.push('A build has no known weapon. The rules of the ' + usual + ' stay. Rare gear of every class is shown at tier 5.');
    if (build.absent.length) lines.push('Classes of the guide without a base in this filter: ' + build.absent.map((t) => plain(t)).join(', ') + '.');
    if (G.leftOut.length) lines.push('Bases of the build data that this filter does not name: ' + G.leftOut.map((t) => plain(t)).join(', ') + '. They have the rules of their class.');
    for (const x of none) lines.push('No base of the class ' + x.cls + ' reaches ' + x.aps + ' attacks per second with its own roll. The class has the rules of its drop levels.');
  }
  return { who: (/^weapon/.test(who[0]) ? ', ' : ' ') + who.join('; '), lines: lines.flatMap(wrap) };
}
function keysAndMaps(ctx) {
  const { L } = ctx, book = ctx.items['Expedition Logbook'], v = book ? book.value : L.sound, out = [];
  const tier = v >= ctx.divine ? 'top' : v >= L.loud ? 'high' : v >= L.sound ? 'mid' : 'quiet';
  out.push('# A1. Greater Rune of Nobility (weapons of the Squire) and Expedition Logbooks.', ...show([named(['Greater Rune of Nobility'])], NOBILITY), ...show([classes(['Expedition Logbook'])], priceLook('map', tier)));
  out.push('# A2. Trial keys and relics: 1 Exalted Orb or less (trade site, 2026-12-23). Unique relics and Magic or Rare Inscribed Ultimatums are shown.', ...hide([named(['Djinn Barya'])]), ...hide(['Rarity Normal', named(['Inscribed Ultimatum'])]),
    ...hide(['Rarity Normal Magic', named(['Amphora Relic', 'Coffer Relic', 'Incense Relic', 'Seal Relic', 'Tapestry Relic', 'Urn Relic', 'Vase Relic'])]));
  out.push('# A2. Waystones: tier 14 and lower in area level ' + L.area + '. In lower areas those 2 or more tiers under the map. Area level 65 is tier 1.', ...hide(['WaystoneTier 14', NOT_UNIQUE, classes(['Waystones']), 'AreaLevel >= ' + L.area]));
  for (let w = 1; w <= 13; w++) out.push(...hide(['WaystoneTier ' + w, NOT_UNIQUE, classes(['Waystones']), 'AreaLevel >= ' + (w + 66)]));
  out.push('# A2. Gold under ' + L.gold + '.', ...hide(['StackSize < ' + L.gold, named(['Gold']), MAPS]));
  return out;
}

const TIER_KEY = /^(rr->jewellery(eg)?|endgame->jewellery)\/j?t[1-4]/;
function maps(baseText, o) {
  const items = (o.prices || {}).items || {}, divine = items['Divine Orb'] && +items['Divine Orb'].value, T = o.data || tables();
  if (!(divine > 0) || Object.keys(items).length < 100) throw new Error('No price table for the loot filter for maps');
  const source = String(baseText).split(/\r?\n/), base = strictBase(source), lines = base.lines, blocks = fr.parse(lines.join('\n'));
  // Names the game accepts: those in the lists of the base. An unknown name can stop the game loading the file.
  const valid = fr.names(baseText), jewellery = new Set();
  let key = '';
  for (const l of source) { if (HEAD.test(l)) key = keyOf(l); else if (TIER_KEY.test(key) && /BaseType\s*==/.test(l)) for (const n of fr.names(l)) jewellery.add(n); }
  if (jewellery.size < 30) throw new Error('The jewellery lists of the base filter were not found');
  const homes = new Map(); // name -> the first tag that lists it
  for (const b of blocks) for (const c of b.conds) if (c.kw === 'BaseType') for (const n of c.names) if (!homes.has(n)) homes.set(n, b.key);
  const kindOf = (n) => { const h = homes.get(n) || ''; return /^(xenotiering|verisium)/.test(h) ? 'metal' : /^(fragments|maplike|currency->splinter)/.test(h) ? 'map' : /^gems/.test(h) ? 'support' : 'currency'; };
  const ctx = { T, L: T.limits, items, divine, valid, jewellery, kindOf, bases: o.bases || require('./craftData').data().items, worth: (items['Chaos Orb'] && +items['Chaos Orb'].value) || T.limits.sound };
  ctx.seen = seenRares(o, ctx);
  ctx.build = buildsOf(o, T, ctx.bases);

  const st = stackables(o, ctx), gm = gems(ctx, st), g = gear(o, ctx, st), u = uniques(o, ctx, lines);
  const at = { K: sectionAt(lines, '0700'), M: sectionAt(lines, '0800'), B: sectionAt(lines, '1100'), J1: sectionAt(lines, '1200'), J2: sectionAt(lines, '1700'), U: sectionAt(lines, '2900') };
  const order = ['K', 'M', 'B', 'J1', 'J2', 'U'];
  if (order.some((k, i) => i && at[k] <= at[order[i - 1]])) throw new Error('The sections of the base filter have another order');
  const head1 = buildHead(ctx.build, g.report.build, T), day = (x) => String((x && (x.at || x.asOf)) || '').slice(0, 10) || 'none';
  const head = section(
    'Loot filter for maps. Character:' + (o.level ? ' level ' + (+o.level) : '') + (o.level ? head1.who : head1.who.replace(/^,/, '')) + '. Area level ' + T.limits.area + ' and higher.', ...head1.lines,
    'Prices: poe.ninja, ' + day(o.prices) + ', uniques ' + day(o.uniques) + '. Tables of trade asks and wanted bases: ' + T.asOf + '. An ask is an unsold offer.',
    'Shown from ' + T.limits.show + ' Exalted Orbs. Sound 2 from ' + T.limits.sound + ', sound 1 from ' + T.limits.loud + ', sound 6 from 1 Divine Orb.',
    'Every unique item is shown.',
    'Base: NeverSink ' + ((source.find((l) => /^# VERSION:/.test(l)) || '').replace(/^# VERSION:\s*/, '') || 'unknown') + ', FilterBlade preset, Uber Strict.',
    "NeverSink's filter: MIT License, Copyright (c) 2026 NeverSink. https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2",
    'Sections: A here. K before [[0700]], M before [[0800]], B before [[1100]], J before [[1200]] and [[1700]], U before [[2900]].');
  const parts = [...head, ...section('A. Stackables, gems, waystones, keys.'), ...keysAndMaps(ctx), ...st.lines, ...gm.lines];
  let from = 0;
  for (const k of order) { parts.push(...lines.slice(from, at[k]), ...(k === 'U' ? u.lines : g[k])); from = at[k]; }
  const text = parts.concat(lines.slice(from)).join('\r\n');
  return { text, report: { divine, prices: day(o.prices), lists: listsOf(baseText), stack: st.report, gems: gm.rows, gear: g.report, uniques: u.report, lost: base.lost.concat(g.report.lost) } };
}

// The worn weapon from its item text: { cls, name, base, aps }, or null.
function weaponOf(raw) {
  const L = String(raw || '').replace(/\r/g, '').split('\n'), at = L.findIndex((l) => /^Rarity:/.test(l)), aps = +(String(raw).match(/^Attacks per Second: ([\d.]+)/m) || [])[1], cls = ((String(raw).match(/^Item Class: (.+)$/m) || [])[1] || '').trim();
  return at >= 0 && cls && aps > 0 ? { cls, name: (L[at + 1] || '').trim(), base: (L[at + 2] || '').trim(), aps } : null;
}
// The worn two-hand sword: { name, base, aps }, or null.
function swordOf(raw) {
  const w = weaponOf(raw);
  return w && /^Two Hand Swords/.test(w.cls) ? { name: w.name, base: w.base, aps: w.aps } : null;
}
// Ids of the craft targets that pass on the Craft page. o: { table, prices, league, craft (settings), ledger, now }
function passing(o) {
  if (!require('./edition').craft) return [];
  const tg = require('./craftTargets'), cp = require('./craftProfit'), cv = require('./craftView'), cl = require('./craftLedger');
  const items = (o.prices || {}).items || {}, price = (n) => (items[n] ? +items[n].value || 0 : 0), divine = price('Divine Orb'), S = Object.assign({}, require('./craftApp').DEFAULTS, o.craft), now = o.now || Date.now(), league = o.league;
  if (!o.table || !(divine > 0)) return [];
  const opts = { table: require('./craftValues').clean(o.table), now, price, exchange: S.exchange, sell: cp.sellShare({ setting: S.sellShare, own: cl.dayShare(o.ledger || [], '', now) }), budget: S.budget, minProfit: S.minProfit, sales: (t, key) => cl.salesOf(o.ledger || [], t.id, key, divine, { now, league }) };
  return tg.ALL.filter((t) => {
    if (t.closed || !tg.ready(t)) return false;
    try { return cv.targetRow(t, tg.profitOf(t, { league, divine }, opts), { money: String, minProfit: S.minProfit }).status === 'pass'; } catch (_) { return false; }
  }).map((t) => t.id);
}

module.exports = { maps, passing, swordOf, weaponOf, wearOf, withLists, listsOf, tables };
