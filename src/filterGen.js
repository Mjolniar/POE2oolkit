'use strict';
// The loot filters of the program, plain .filter text files.
//   generate(baseText, players)   filter by player: rules that color rare gear by the player it is for, inside NeverSink's SOFT filter (MIT license, data/neversink-soft.filter).
//                                 NeverSink's rules stay for currency, gems, uniques, waystones and everything else.
//   generateMaps, saveMaps        filter for maps, made in src/filterMaps.js
const fs = require('fs');
const { wearOf, maps, listsOf, withLists } = require('./filterMaps');
const NAME = require('./edition').name; // the filter files have the name of the program

// ---------- item classes and defence types of the rules ----------
// Class names of NeverSink's filter for version 1.0. The game refuses a filter with a class it does not know.
const ARMOUR = ['Body Armours', 'Boots', 'Gloves', 'Helmets'];
const JEWELLERY = ['Amulets', 'Belts', 'Rings'];
const SHIELDS = ['Crest Shields', 'Tower Shields', 'Targes']; // they come in every defence type, so the type of the player decides. The other off-hands go by class
const HANDS = ['Bows', 'Bucklers', 'Crossbows', 'Daggers', 'Foci', 'One Hand Maces', 'One Hand Swords', 'Quarterstaves', 'Quivers', 'Sceptres', 'Spears', 'Staves', 'Talismans',
  'Traps', 'Two Hand Maces', 'Two Hand Swords', 'Wands'];
const GEAR = [...ARMOUR, ...SHIELDS, ...HANDS].sort();
const KNOWN_CLASSES = new Set(GEAR);
// Off-hand item classes as the builds name them, mapped to the class names the game's filter uses. The other classes have one name: a sceptre or a quiver too.
const OFFHAND_CLASSES = { Shields: SHIELDS };
const DEF_KEY = { armour: 'BaseArmour', evasion: 'BaseEvasion', es: 'BaseEnergyShield' };

// ---------- colors ----------
const SHARED = { who: 'shared', rgb: [205, 160, 255], sound: 2 };
const WHITE = [255, 255, 255];
// "#e3a54a" -> [227, 165, 74]. Another text gives white.
function rgbOf(accent) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(accent || '');
  return m ? m.slice(1).map((x) => parseInt(x, 16)) : WHITE;
}
// Nearest of the color names the game accepts for minimap icons and light beams. rgb: [r, g, b]. The number is the hue in degrees where the next name starts.
const HUES = [[15, 'Red'], [45, 'Orange'], [70, 'Yellow'], [160, 'Green'], [200, 'Cyan'], [255, 'Blue'], [300, 'Purple'], [345, 'Pink'], [360, 'Red']];
const GREY = 30; // a smaller distance between the strongest and the weakest channel has no hue
function colorName(rgb) {
  const [r, g, b] = rgb, high = Math.max(r, g, b), span = high - Math.min(r, g, b);
  if (span < GREY) return 'White';
  const sixth = high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  const hue = (sixth * 60 + 360) % 360;
  return HUES.find(([end]) => hue < end)[1];
}

// ---------- rules ----------
const quoted = (classes) => classes.map((c) => '"' + c + '"').join(' ');
// One rule for rare items. owner: { who, rgb, sound }. extra: more conditions.
function rareRule(owner, what, classes, extra = []) {
  const rgb = owner.rgb.join(' ') + ' 255', name = colorName(owner.rgb);
  const body = ['Rarity Rare', 'Class == ' + quoted(classes), ...extra, 'SetFontSize 42', 'SetTextColor ' + rgb, 'SetBorderColor ' + rgb, 'SetBackgroundColor 25 20 15 235',
    'PlayAlertSound ' + owner.sound + ' 300', 'PlayEffect ' + name + ' Temp', 'MinimapIcon 1 ' + name + ' Diamond'];
  return ['Show # duo: ' + (what ? owner.who + ' ' + what + ' rare' : 'rare jewelry (anyone)'), ...body.map((l) => '\t' + l)].join('\n');
}

// What a player wears, in the names of the filter: { who, rgb, sound, defs, weapons, offhands }.
function wants(p, i) {
  const g = wearOf(p), known = (l) => [...new Set(l.flatMap((c) => OFFHAND_CLASSES[c] || [c]))].filter((c) => KNOWN_CLASSES.has(c)); // axes, claws and flails have no class in the filter
  const told = Object.keys(p.weaponClasses || {}), held = g.weapons.concat(g.offs.filter((c) => c === 'Quivers')), weapons = known(told.filter((c) => held.includes(c)).concat(held)); // in the order of the guide
  return {
    who: (p.label || 'P' + (i + 1)) + ' ' + (p.className || ''), rgb: rgbOf(p.accent), sound: i ? 3 : 1,
    defs: g.types.map((d) => DEF_KEY[d]).concat(g.ward ? 'BaseWard' : []),
    weapons, offhands: known(g.offs).filter((c) => !weapons.includes(c))
  };
}

// The rules of the players as text.
// players: [{ label, className, accent, defence, defences, weaponClasses, profile, match }]. profile and match: from profileOf of src/buildProfile.js. What the guide,
// the profile and the class say is joined by wearOf of src/filterMaps.js: weapon classes of every set, and one defence type or more.
function duoLayer(players) {
  const ps = players.map(wants), rules = [], uniq = (l) => [...new Set(l)], add = (...a) => rules.push(rareRule(...a));
  const split = ps.length > 1, isShield = (c) => SHIELDS.includes(c);
  const shared = (has) => ps.filter(has).length > 1;

  // Weapons each player uses (a class both use becomes shared, a weapon of one that is the off-hand of the other too, except shields: their rules need the defence type)
  const sharedWeapons = uniq(ps.flatMap((p) => p.weapons)).filter((c) => shared((p) => p.weapons.includes(c) || (!isShield(c) && p.offhands.includes(c))));
  if (sharedWeapons.length) add(SHARED, 'weapons', sharedWeapons);
  for (const p of ps) {
    const own = p.weapons.filter((c) => !sharedWeapons.includes(c));
    if (own.length) add(p, 'weapons', own);
  }

  // ---- armour: the defence types on the base decide the player
  const defs = uniq(ps.flatMap((p) => p.defs));
  // One rule for each defence type of a player. With two players a base must not have a type of the other one: the shared rules stand before.
  const only = (p, d) => [d + ' > 0'].concat(split ? defs.filter((x) => !p.defs.includes(x)).map((x) => x + ' 0') : []);
  // The types both players have. Two players with the same single type share none: each keeps rules of his own.
  const both = ps.some((p) => p.defs.length > 1) ? defs.filter((d) => shared((p) => p.defs.includes(d))) : [];

  // ---- off-hands: the class of a Focus or Buckler decides. A shield class comes in every defence type, so a shield is sorted by its type,
  // the same way as armour.
  const offhands = uniq(ps.flatMap((p) => p.offhands)).filter((c) => !sharedWeapons.includes(c));
  const sharedOff = offhands.filter((c) => !isShield(c) && shared((p) => p.offhands.includes(c))), sharedShields = offhands.filter((c) => isShield(c) && shared((p) => p.offhands.includes(c)));
  if (sharedOff.length) add(SHARED, 'off-hands', sharedOff);
  // Shields of a class and a defence type both players have.
  if (sharedShields.length) for (const d of both) add(SHARED, 'shields', sharedShields, [d + ' > 0']);
  for (const p of ps) {
    const own = p.offhands.filter((c) => !sharedWeapons.includes(c) && !sharedOff.includes(c)), plain = own.filter((c) => !isShield(c)), shields = own.filter(isShield);
    if (plain.length) add(p, 'off-hands', plain);
    if (shields.length) for (const d of p.defs) add(p, 'shields', shields, only(p, d));
  }

  if (split) {
    // Bases with a type of each player: a type both have, or one of each.
    const pairs = ps[0].defs.flatMap((a) => ps[1].defs.map((b) => defs.filter((d) => d === a || d === b))).filter((l) => l.length > 1 && !l.some((d) => both.includes(d)));
    for (const l of [...new Map(both.map((d) => [d]).concat(pairs).map((x) => [x.join(), x])).values()]) {
      add(SHARED, l.length > 1 ? 'hybrid armour' : 'armour', ARMOUR, l.map((d) => d + ' > 0'));
    }
  }
  // A type both players have is shared. Two players with the same single type: the rule of the first one stays.
  for (const p of ps) for (const d of p.defs) if (!both.includes(d)) add(p, 'armour', ARMOUR, only(p, d));

  add(SHARED, '', JEWELLERY); // rare jewelry is useful to everyone
  // The last rule hides normal and magic weapons and armour. Bases with extra quality or sockets have their rules in the section before this one,
  // and every other class goes on to the rules of NeverSink.
  rules.push(['Hide # duo: normal and magic weapons and armour', '\tRarity Normal Magic', '\tClass == ' + quoted(GEAR)].join('\n'));
  return rules.join('\n\n');
}

// ---------- the whole file ----------
const RULE = '#' + '='.repeat(111);
// Text of a guide in a comment of the filter: one line. A line break would start a line that the game reads.
const plainText = (t) => String(t == null ? '' : t).replace(/[\s\u0000-\u001f\u0085\u2028\u2029]+/g, ' ').trim().slice(0, 120);
function header(players, version) {
  const who = players.map((p, i) => '#   ' + (p.label || 'P' + (i + 1)) + ': ' + p.className + (p.ascendancy ? ' (' + p.ascendancy + ')' : '') + ' - ' + p.title), d = new Date(), two = (n) => String(n).padStart(2, '0');
  return [
    RULE,
    '# ' + NAME + ' - duo loot filter',
    '# Colour of rare gear: the player who can use it. Purple: both players. Normal and magic weapons and armour are hidden.',
    "# Everything else follows NeverSink's SOFT filter.",
    who.join('\n'),
    '# Generated: ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' from the guides in the overlay. Base: NeverSink ' + version + '.',
    "# NeverSink's filter: MIT License, Copyright (c) 2026 NeverSink. https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2",
    '# To use it: pick this file in the game under Options, Game, Item Filter. After a new save press the reload button beside the list.',
    RULE
  ].join('\n');
}
// The line where a section of NeverSink's filter starts. The list of sections at the top of the file names it first, then its own head does, under a line of "=".
// A text without the section gives its end.
function sectionAt(lines, number) {
  const name = '# [[' + number + ']]', listed = lines.findIndex((l) => l.startsWith(name)), head = listed < 0 ? -1 : lines.findIndex((l, i) => i > listed && l.startsWith(name));
  for (let i = head; i > 0; i--) if (lines[i].startsWith('#====')) return i;
  return lines.length;
}
const AFTER_EXCEPTIONAL = '0400'; // the section after "Exceptional Items"

// Order of the file: NeverSink's sections up to "Exceptional Items", then the rules of the players, then the rest of NeverSink.
// The game takes the first rule that fits, so exotic and exceptional bases look the way NeverSink has them.
function generate(baseText, list) {
  const players = list.map((p) => Object.assign({}, p, { label: plainText(p.label), className: plainText(p.className), ascendancy: plainText(p.ascendancy), title: plainText(p.title) }));
  const lines = baseText.replace(/\r\n?/g, '\n').split('\n'), at = sectionAt(lines, AFTER_EXCEPTIONAL), version = (/^# VERSION:[ \t]*(.*\S)/m.exec(baseText) || [])[1] || 'unknown';
  const layer = [RULE, '# [[DUO]] ' + NAME + ' - gear by player', RULE, duoLayer(players), ''];
  return [header(players, version), '', ...lines.slice(0, at), ...layer, ...lines.slice(at), ''].join('\n');
}

// ---------- the filter for maps ----------
// The filter for maps is a second file: rules from live prices, craft targets and wanted bases (src/filterMaps.js).
const generateMaps = (baseText, o) => maps(baseText, o);

const MAPS_FILE = NAME + ' Maps.filter';
const MAPS_LEVEL = 65; // the first maps. The rules hide the cheap currency a lower character needs
const MAPS_MARK = '# Loot filter for maps.';
const readOr = (file, other) => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return other; } };
// Writes the filter for maps when its rules changed. A file of the same name without the mark of this app stays.
// o: { file, base, newest, league, level, write(file, text), inputs() } with inputs() as for generateMaps and level the highest level of the players.
//   base: text of data/neversink-maps.filter. newest: text of the newest NeverSink filter, its item lists are used.
// Returns { path, written, first, error }.
function saveMaps(o) {
  const out = { path: o.file, written: false, first: false, error: null };
  if (!(o.level >= MAPS_LEVEL)) { out.error = 'Written from character level ' + MAPS_LEVEL; return out; }
  const old = readOr(o.file, '');
  if (old && !old.slice(0, 400).includes(MAPS_MARK)) { out.error = 'A file of this name is not from this app'; return out; }
  const input = o.inputs(), table = input.prices || {};
  if (o.league && table.league && table.league !== o.league) { out.error = 'No prices of ' + o.league + ' yet'; return out; }
  let base = o.base;
  if (o.newest && listsOf(o.newest) !== listsOf(base)) base = withLists(base, o.newest).text;
  const { text } = generateMaps(base, Object.assign({ level: o.level }, input));
  const same = (t) => t.replace(/^# (Prices|Loot filter for maps)[^\r\n]*/gm, '');
  if (same(old) === same(text)) return out;
  // The reader finds what the game would refuse. A file with a fault is not written.
  const bad = require('./filterRead').lint(text).faults;
  if (bad.length) { out.error = 'Not written. Line ' + bad[0]; return out; }
  o.write(o.file, text);
  return Object.assign(out, { written: true, first: !old });
}

module.exports = { generate, generateMaps, saveMaps, MAPS_FILE, MAPS_LEVEL, duoLayer, colorName };
