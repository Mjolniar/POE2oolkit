'use strict';
// Reads the text of a loot filter and says what it does with an item. The first block with every condition met decides. A block with
// Continue gives its style and the search goes on.
//   parse(text)        [{ show, cont, key, line, head, conds: [{ kw, op, n, words, exact, names, text }], acts: [text] }]
//     key    '<type>/<tier>' of a NeverSink tag, '' without one. line: number of the Show or Hide line, from 1
//   run(blocks, item)  { show, key, line, sound, font, style: { <keyword>: <rest of the line> } }, or null when no block fits
//   lint(text)         { blocks, faults: [text] }: words the official page does not list (pathofexile.com/item-filter/about, read 2026-12-28), odd quotes, lines outside a block, blocks without a condition.
//                      The last block of NeverSink's filter shows everything left and has no condition. That one is no fault.
//   names(text)        Set of the names in the exact BaseType lists, switched-off blocks too
// item: { Class, BaseType, Rarity, ItemLevel, AreaLevel, StackSize, ... } with the names of the filter language. mods: names of the modifiers.
//   A missing number counts 0, a missing yes or no counts False. Class '*': the class is not known. It fits a block that names base types.
const NUMBERS = new Set(['ItemLevel', 'AreaLevel', 'DropLevel', 'Quality', 'Sockets', 'StackSize', 'WaystoneTier', 'GemLevel', 'UnidentifiedItemTier', 'BaseArmour', 'BaseEvasion', 'BaseEnergyShield', 'BaseWard', 'BaseDefencePercentile', 'CorruptedMods', 'LinkedSockets', 'MapTier', 'MemoryStrands', 'Width', 'Height']);
const FLAGS = new Set(['Corrupted', 'Mirrored', 'Identified', 'AnyEnchantment', 'TwiceCorrupted', 'AlwaysShow', 'IsVaalUnique', 'HasVaalUniqueMod', 'Vestigial', 'Exceptional', 'FracturedItem', 'HasImplicitMod']);
const LISTS = new Set(['Class', 'BaseType', 'Rarity', 'HasExplicitMod', 'HasEnchantment']);
const ACTS = new Set(['SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor', 'PlayAlertSound', 'PlayEffect', 'MinimapIcon', 'DisableDropSound', 'EnableDropSound', 'CustomAlertSound', 'CustomAlertSoundOptional', 'PlayAlertSoundPositional', 'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound']);
const RARITIES = new Set(['Normal', 'Magic', 'Rare', 'Unique']);
const COLOURS = new Set(['Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple']);
const SHAPES = new Set(['Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite', 'Pentagon', 'UpsideDownHouse']);

// A line without its comment. A # in quotes is part of a name.
function bare(raw) {
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') quoted = !quoted;
    else if (raw[i] === '#' && !quoted) return raw.slice(0, i).trim();
  }
  return raw.trim();
}
const quotedIn = (t) => [...t.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

function condition(text) {
  const kw = text.split(/\s+/)[0], rest = text.slice(kw.length).trim();
  const m = rest.match(/^(==|>=|<=|!=|!|=|<|>)?\s*(\d+)?\s*(.*)$/), names = quotedIn(rest);
  const c = { kw, op: m[1] || '', n: m[2] == null ? null : +m[2], names: new Set(names), exact: m[1] === '==', text };
  // Words without quotes: Rarity Normal Magic, Corrupted False.
  c.words = names.length ? names : m[3].split(/\s+/).filter(Boolean);
  return c;
}

function parse(text) {
  const out = [];
  let cur = null;
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const l = bare(raw);
    if (!l) return;
    if (/^(Show|Hide)\b/.test(l)) {
      const k = raw.match(/\$type->(\S+) \$tier->(\S+)/);
      cur = { show: l.startsWith('Show'), cont: false, key: k ? k[1] + '/' + k[2] : '', line: i + 1, head: raw.trim(), conds: [], acts: [] };
      out.push(cur);
    } else if (!cur) return;
    else if (/^Continue\b/.test(l)) cur.cont = true;
    else if (ACTS.has(l.split(/\s+/)[0])) cur.acts.push(l);
    else cur.conds.push(condition(l));
  });
  return out;
}

const compare = (v, op, n) => (op === '>=' ? v >= n : op === '<=' ? v <= n : op === '>' ? v > n : op === '<' ? v < n : op === '!' || op === '!=' ? v !== n : v === n);
function meets(c, it, block) {
  if (NUMBERS.has(c.kw)) return c.n != null && compare(+it[c.kw] || 0, c.op, c.n);
  if (FLAGS.has(c.kw)) return String(!!it[c.kw]).toLowerCase() === String(c.words[0] || 'true').toLowerCase();
  if (c.kw === 'Rarity') return c.words.includes(it.Rarity || 'Normal');
  if (c.kw === 'HasExplicitMod') {
    const hits = (it.mods || []).filter((m) => c.words.some((w) => m.includes(w))).length;
    return c.n == null ? hits > 0 : compare(hits, c.op, c.n);
  }
  if (c.kw === 'Class' && it.Class === '*') return block.conds.some((x) => x.kw === 'BaseType');
  if (c.kw === 'Class' || c.kw === 'BaseType') { const v = it[c.kw] || ''; return c.exact ? c.names.has(v) : c.words.some((w) => v.includes(w)); }
  return false;
}
function run(blocks, item) {
  const style = {};
  for (const b of blocks) {
    if (!b.conds.every((c) => meets(c, item, b))) continue;
    for (const a of b.acts) { const k = a.split(/\s+/)[0]; style[k] = a.slice(k.length).trim(); }
    if (b.cont) continue;
    return { show: b.show, key: b.key, line: b.line, sound: b.show && style.PlayAlertSound ? +style.PlayAlertSound.split(' ')[0] || 0 : 0, font: style.SetFontSize ? +style.SetFontSize : 0, style };
  }
  return null;
}

function names(text) {
  const out = new Set();
  for (const l of String(text).split(/\r?\n/)) if (/^\s*#?\s*BaseType\s*==/.test(l)) for (const n of quotedIn(l)) out.add(n);
  return out;
}

// The faults of one line of a block.
function lineFault(l) {
  const kw = l.split(/\s+/)[0], rest = l.slice(kw.length).trim(), nums = rest.split(/\s+/);
  if ((l.match(/"/g) || []).length % 2) return 'odd quotes';
  if (NUMBERS.has(kw)) return /^(==|>=|<=|!=|!|=|<|>)?\s*\d+$/.test(rest) ? '' : 'no number';
  if (FLAGS.has(kw)) return /^(True|False)$/i.test(rest) ? '' : 'no True or False';
  if (kw === 'Rarity') return rest && nums.every((w) => RARITIES.has(w)) ? '' : 'unknown rarity';
  if (LISTS.has(kw)) return quotedIn(rest).length && quotedIn(rest).every(Boolean) && !rest.replace(/^(==|>=|<=|=|<|>)?\s*\d*/, '').replace(/"[^"]*"/g, '').trim() ? '' : 'a name without quotes, or no name';
  if (kw === 'SetFontSize') return /^\d+$/.test(rest) && +rest >= 1 && +rest <= 45 ? '' : 'font size outside 1 to 45';
  if (/^Set(Text|Border|Background)Color$/.test(kw)) return (nums.length === 3 || nums.length === 4) && nums.every((x) => /^\d+$/.test(x) && +x <= 255) ? '' : 'not a colour';
  if (/^PlayAlertSound(Positional)?$/.test(kw)) return rest === 'None' || /^\d+( \d+)?$/.test(rest) && +nums[0] >= 1 && +nums[0] <= 16 && +(nums[1] || 0) <= 300 ? '' : 'unknown sound';
  if (kw === 'PlayEffect') return rest === 'None' || COLOURS.has(nums[0]) && (nums.length === 1 || (nums.length === 2 && nums[1] === 'Temp')) ? '' : 'unknown beam';
  if (kw === 'MinimapIcon') return rest === '-1' || nums.length === 3 && /^[0-2]$/.test(nums[0]) && COLOURS.has(nums[1]) && SHAPES.has(nums[2]) ? '' : 'unknown map icon';
  if (/^CustomAlertSound/.test(kw)) return quotedIn(rest).length === 1 ? '' : 'no file name';
  return ACTS.has(kw) ? '' : 'unknown word';
}
function lint(text) {
  const faults = [];
  let blocks = 0, cur = null;
  const close = (last) => { if (cur && !cur.n && !(last && cur.show)) faults.push(cur.line + ': ' + (cur.show ? 'Show' : 'Hide') + ' block without a condition'); };
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const l = bare(raw);
    if (!l) return;
    const kw = l.split(/\s+/)[0], put = (t) => faults.push(i + 1 + ': ' + t + ': ' + l.slice(0, 80));
    if (kw === 'Show' || kw === 'Hide') { close(); blocks++; cur = { line: i + 1, show: kw === 'Show', n: 0, seen: new Set() }; if (l !== kw) put('text after ' + kw); return; }
    if (!cur) { put('line outside a block'); return; }
    if (kw === 'Continue') return;
    const f = lineFault(l);
    if (f) put(f);
    // A second BaseType or Class line in one block narrows the first one. The filters here have none.
    if (ACTS.has(kw) && cur.seen.has(kw)) put('second ' + kw + ' line in a block');
    cur.seen.add(kw);
    if (!ACTS.has(kw)) cur.n++;
  });
  close(true);
  return { blocks, faults };
}

module.exports = { parse, run, lint, names };
