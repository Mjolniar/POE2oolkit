'use strict';
// Craft notes for one copied item (the game's advanced item text, read by priceCheck.parse).
//   analyse(item)        open prefix and suffix slots, roll position of each line, what an Exalted Orb can add,
//                        what each catalyst raises. Returns null for an item class with no modifier table.
//   notes(a)             the same result as text lines for the price window.
// Data: data/mod-tiers.json (RePoE export of the game data): every prefix and suffix family of an item class, its
// tiers with required item level and roll range, the modifier groups, and the pool of each base variant.
// Limits of the data: the export lists every spawn weight as 1 or 0, so real roll weights are not known. Every
// chance here counts each modifier tier as equally likely and is an estimate. Nothing here sends a request.
const fs = require('fs');
const path = require('path');
const { weigh, CLASSES } = require('./priceCheck');

let DATA = null;
function data() {
  if (!DATA) {
    try { DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'mod-tiers.json'), 'utf8')); } catch (_) { DATA = { classes: {}, groups: {} }; }
    DATA.groups = DATA.groups || {};
  }
  return DATA;
}

// ---------- game rules (Path of Exile 2, version 1.0) ----------
// Sources, read 2026-12-24: poe2db.tw pages Currency, Catalysts, Quality, Amulets, Minimum_Modifier_Level and
// Desecrated_Modifiers; crafting guides at metabot.gg and gamertagmythras.com (both version 1.0).
// Prefix and suffix slots of a Rare item. Magic items hold one of each. A base or a modifier line can change
// a limit ("-1 Prefix Modifier allowed" on a Twisted Amulet).
const SLOTS = { gear: 3, jewel: 2 };
// Exalted Orb tiers: the lowest modifier level each tier can add. The orb cannot be used on an item below that
// item level. A family with no tier at that level can still roll its best tier (player reports, not confirmed
// by the game's makers).
const EXALTS = [['Exalted Orb', 0], ['Greater Exalted Orb', 35], ['Perfect Exalted Orb', 50]];
// Catalysts: [name, the modifier tags it raises]. Rings and amulets take them; jewels take the Refined versions.
// Quality raises the values of matching modifiers by its percentage. One catalyst type applies at a time.
const CATALYSTS = [
  ['Flesh Catalyst', ['life']], ['Neural Catalyst', ['mana']], ['Carapace Catalyst', ['defences', 'armour', 'evasion', 'energy shield', 'energy_shield']],
  ["Uul-Netol's Catalyst", ['physical']], ["Xoph's Catalyst", ['fire']], ["Tul's Catalyst", ['cold']], ["Esh's Catalyst", ['lightning']],
  ["Chayula's Catalyst", ['chaos']], ['Reaver Catalyst', ['attack']], ['Sibilant Catalyst', ['caster']],
  ['Skittering Catalyst', ['speed']], ['Adaptive Catalyst', ['attribute']], ['Necrotic Catalyst', ['minion']]
];
const CATALYST_MAX = 20; // default maximum quality. A Breach Ring base and Essence of the Breach raise it.
const CATALYST_CLASSES = { Rings: '', Amulets: '', Jewels: 'Refined ' };
// Abyssal bone for each item group (desecration). Armour pieces have no desecrated prefixes.
const BONES = { weapon: 'Jawbone', caster: 'Jawbone', offhand: 'Rib', armour: 'Rib', jewellery: 'Collarbone', jewel: 'Cranium' };
const FRACTURE_MIN = 4;  // a Fracturing Orb needs this many fracturable modifiers
const TOP_TIERS = 3;     // a "high tier" is one of the best three tiers the item level allows
// A line counts as valued from this weight in the price check's modifier table. Jewels: every line outside
// the table has weight 2 there, so only weight 3 counts.
const VALUED = { any: 2, jewel: 3 };

// ---------- the item's place in the data ----------
// Which pool of its class the item's base rolls from. exact false: the base could not be told apart, so the
// widest pool of the class is used.
function variantOf(item) {
  const cls = data().classes[item.itemClass];
  const v = (cls && cls.v) || {};
  const names = Object.keys(v).filter((k) => k !== 'all' || Object.keys(v).length === 1 || v.all.n > 1);
  if (!names.length) return null;
  if (names.length === 1) return { name: names[0], exact: true };
  const pr = item.props || {};
  const parts = [pr.Armour ? 'str' : '', pr['Evasion Rating'] ? 'dex' : '', pr['Energy Shield'] ? 'int' : ''].filter(Boolean);
  if (parts.length && v[parts.join('_')]) return { name: parts.join('_'), exact: true };
  if (item.itemClass === 'Jewels') {
    const base = String(item.base || '');
    const colour = /ruby/i.test(base) ? 'str' : /emerald/i.test(base) ? 'dex' : /sapphire/i.test(base) ? 'int' : '';
    const key = (/time-lost/i.test(base) ? 'radius_' : '') + colour;
    if (colour && v[key]) return { name: key, exact: true };
  }
  const widest = names.slice().sort((a, b) => v[b].p.length + v[b].s.length - (v[a].p.length + v[a].s.length))[0];
  return { name: v.all ? 'all' : widest, exact: false };
}

// family -> [{ tpl, entry }] for one side of one class.
const FAMILY_INDEX = new Map();
function families(cls, side) {
  const key = cls + '|' + side;
  if (FAMILY_INDEX.has(key)) return FAMILY_INDEX.get(key);
  const out = new Map();
  const table = (data().classes[cls] || {})[side] || {};
  for (const [tpl, entries] of Object.entries(table)) for (const entry of entries) {
    if (!out.has(entry.f)) out.set(entry.f, []);
    out.get(entry.f).push({ tpl, entry });
  }
  FAMILY_INDEX.set(key, out);
  return out;
}
const groupsOf = (family) => data().groups[family] || [family];

// The family of a modifier on the item: the family whose lines are exactly the modifier's lines.
function familyOf(cls, mod) {
  const side = mod.side;
  if (!side || !mod.lines.length) return '';
  const table = (data().classes[cls] || {})[side] || {};
  let found = null;
  for (const ln of mod.lines) {
    const here = new Set();
    for (const tpl of [ln.tpl, ln.tpl + ' (local)', ln.tplRanged, ln.tplRanged + ' (local)']) for (const e of table[tpl] || []) if ((e.n || 1) === mod.lines.length) here.add(e.f);
    found = found ? new Set([...found].filter((f) => here.has(f))) : here;
  }
  return found && found.size ? [...found][0] : '';
}

const avg = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const pct = (n) => Math.round(n * 100);
let GROUP = '';
const valuedAt = (weight) => weight >= (VALUED[GROUP] || VALUED.any);
const num = (n) => String(Math.round(n * 10) / 10);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : word.endsWith('x') ? 'es' : 's');

// ---------- analysis ----------
const CRAFTED = new Set(['explicit', 'fractured', 'desecrated', 'crafted']);
function analyse(item) {
  if (!item || !item.itemClass || !data().classes[item.itemClass]) return null;
  const cls = item.itemClass;
  const group = (CLASSES[cls] || [])[0] || '';
  GROUP = group;
  const rare = /^Rare/.test(item.rarity);
  const magic = /^Magic/.test(item.rarity);
  const normal = /^Normal/.test(item.rarity);
  if (!rare && !magic && !normal) return null;
  const ilvl = item.ilvl || 0;
  const variant = variantOf(item);

  // Slots. An implicit line "-1 Prefix Modifier allowed" lowers a limit.
  const base = rare ? (group === 'jewel' ? SLOTS.jewel : SLOTS.gear) : magic ? 1 : 0;
  const caps = { p: base, s: base };
  for (const mod of item.mods) for (const ln of mod.lines) {
    const m = /^([+-]\d+) (Prefix|Suffix) Modifiers? allowed$/i.exec(ln.text);
    if (m && rare) caps[m[2][0].toLowerCase()] += +m[1];
  }
  const own = item.mods.filter((m) => CRAFTED.has(m.kind) && m.side);
  const used = { p: own.filter((m) => m.side === 'p').length, s: own.filter((m) => m.side === 's').length };
  const open = { p: Math.max(0, caps.p - used.p), s: Math.max(0, caps.s - used.s) };

  // Lines: where each roll sits in its tier, and the tier against the best one the item level allows.
  const present = new Set();
  const rolls = [];
  for (const mod of own) {
    const family = familyOf(cls, mod);
    for (const g of family ? groupsOf(family) : []) present.add(g);
    const fam = family ? families(cls, mod.side).get(family) || [] : [];
    for (const ln of mod.lines) {
      const ranges = ln.ranges.filter(Boolean);
      const parts = ln.values.map((v, i) => { const r = ln.ranges[i]; return r && r[1] !== r[0] ? (v - Math.min(r[0], r[1])) / Math.abs(r[1] - r[0]) : null; }).filter((x) => x != null);
      const hit = fam.find((x) => x.tpl === ln.tpl || x.tpl === ln.tpl + ' (local)' || x.tpl === ln.tplRanged || x.tpl === ln.tplRanged + ' (local)');
      const tiers = hit ? hit.entry.t : [];
      const reach = tiers.filter((t) => t[0] <= ilvl).length; // tiers the item level allows
      const bestAtLevel = tiers.length - reach + 1;             // tier number of the best of them
      const rule = weigh(hit ? hit.tpl : ln.tpl, group);
      rolls.push({
        mod, text: ln.text, side: mod.side, kind: mod.kind, tier: mod.tier || 0, family, tags: [...new Set(String(mod.tags || '').toLowerCase().split(/,\s*/).filter(Boolean).concat(hit ? hit.entry.g || [] : []))],
        level: tiers.length && mod.tier && tiers[mod.tier - 1] ? tiers[mod.tier - 1][0] : mod.level || 0, name: mod.name || '',
        weight: rule.weight, value: ln.values.length ? avg(ln.values) : 0,
        lo: ranges.length ? avg(ranges.map((r) => Math.min(r[0], r[1]))) : null, hi: ranges.length ? avg(ranges.map((r) => Math.max(r[0], r[1]))) : null,
        roll: parts.length ? avg(parts) : null, tiersTotal: tiers.length, bestAtLevel: tiers.length ? bestAtLevel : 0
      });
    }
  }

  // Exalted Orb: the families that can still roll on an open side. A family is out when the item holds a
  // modifier of one of its groups. Each tier the item level allows counts as one equally likely modifier.
  const blocked = item.corrupted ? 'Corrupted' : item.mirrored ? 'Mirrored' : item.sanctified ? 'Sanctified' : '';
  const slam = (minLevel) => {
    const sides = ['p', 's'].filter((x) => open[x] > 0);
    const rows = [];
    for (const side of sides) {
      const pool = variant ? ((data().classes[cls].v[variant.name] || {})[side] || []) : [];
      const index = families(cls, side);
      for (const family of pool) {
        if (groupsOf(family).some((g) => present.has(g))) continue;
        const lines = index.get(family) || [];
        if (!lines.length) continue;
        const tiers = lines[0].entry.t;
        const reach = tiers.filter((t) => t[0] <= ilvl);
        if (!reach.length) continue;
        let can = reach.filter((t) => t[0] >= minLevel);
        if (!can.length) can = [reach[0]]; // no tier at the orb's level: the best tier can still roll
        const top = reach.slice(0, TOP_TIERS);
        const weight = Math.max(...lines.map((x) => weigh(x.tpl, group).weight));
        rows.push({ family, side, tpl: lines.map((x) => x.tpl).join(' and '), weight, count: can.length, high: can.filter((t) => top.includes(t)).length, best: [can[0][1], can[0][2]], bestTier: tiers.indexOf(can[0]) + 1 });
      }
    }
    const total = rows.reduce((s, r) => s + r.count, 0);
    const share = (f) => (total ? rows.filter(f).reduce((s, r) => s + r.count, 0) / total : 0);
    const highShare = (f) => (total ? rows.filter(f).reduce((s, r) => s + r.high, 0) / total : 0);
    const valued = (r) => valuedAt(r.weight);
    const bySide = {};
    for (const side of sides) {
      const sub = rows.filter((r) => r.side === side);
      const t = sub.reduce((s, r) => s + r.count, 0);
      bySide[side] = { families: sub.length, valued: t ? sub.filter(valued).reduce((s, r) => s + r.count, 0) / t : 0, high: t ? sub.filter(valued).reduce((s, r) => s + r.high, 0) / t : 0 };
    }
    return {
      minLevel, sides, families: rows.length, valuedFamilies: rows.filter(valued).length,
      valued: share(valued), high: highShare(valued), bySide,
      targets: rows.filter(valued).sort((a, b) => b.weight - a.weight || b.count - a.count).slice(0, 5).map((r) => ({ tpl: r.tpl, side: r.side, chance: total ? r.count / total : 0, best: r.best, bestTier: r.bestTier, weight: r.weight }))
    };
  };
  const slams = !blocked && rare && (open.p || open.s) && variant ? EXALTS.filter(([, min]) => ilvl >= min).map(([name, min]) => Object.assign({ name }, slam(min))) : [];

  // Catalysts. Quality raises the values of the modifiers that carry one of the catalyst's tags.
  const catalysts = [];
  if (cls in CATALYST_CLASSES && !blocked) {
    const now = item.catalyst ? String(item.catalyst).toLowerCase() : '';
    for (const [name, tags] of CATALYSTS) {
      const lines = rolls.filter((r) => r.value > 0 && tags.some((t) => r.tags.includes(t)));
      if (!lines.length) continue;
      // Values on the item already include its quality when the same catalyst type was used.
      const same = now && tags.some((t) => now === t || now.startsWith(t) || t.startsWith(now));
      const have = same ? item.quality || 0 : 0;
      if (have >= CATALYST_MAX) continue;
      const lift = (1 + CATALYST_MAX / 100) / (1 + have / 100);
      catalysts.push({ name: CATALYST_CLASSES[cls] + name, tag: tags[0], have, valued: lines.filter((r) => valuedAt(r.weight)).length, lines: lines.map((r) => ({ text: r.text, weight: r.weight, from: r.value, to: r.value * lift })) });
    }
    catalysts.sort((a, b) => b.valued - a.valued || b.lines.length - a.lines.length);
  }

  // Other steps the rules allow.
  const steps = {};
  if (rare && !blocked) {
    const isMod = (m) => (r) => r.mod === m;
    const removable = own.filter((m) => m.kind !== 'fractured');
    // Chaos Orb with Omen of Whittling removes the modifier with the lowest level.
    const levels = removable.map((m) => ({ m, level: Math.min(...rolls.filter(isMod(m)).filter((r) => r.level).map((r) => r.level).concat(Infinity)) })).filter((x) => isFinite(x.level));
    if (levels.length === removable.length && levels.length > 1) {
      levels.sort((x, y) => x.level - y.level);
      if (levels[0].level < levels[1].level) steps.whittle = { text: levels[0].m.lines.map((l) => l.text).join(', '), level: levels[0].level, valued: rolls.filter(isMod(levels[0].m)).some((r) => valuedAt(r.weight)) };
    }
    if (!own.some((m) => m.kind === 'desecrated')) steps.desecrate = { bone: BONES[group] || '', full: !open.p && !open.s, suffixOnly: group === 'armour' };
    const fracturable = own.filter((m) => m.kind === 'explicit' || m.kind === 'crafted');
    if (!own.some((m) => m.kind === 'fractured') && fracturable.length >= FRACTURE_MIN) steps.fracture = { count: fracturable.length, valued: fracturable.filter((m) => rolls.filter(isMod(m)).some((r) => valuedAt(r.weight))).length };
  }
  return { cls, group, rarity: rare ? 'Rare' : magic ? 'Magic' : 'Normal', ilvl, variant, caps, used, open, blocked, rolls, slams, catalysts, steps, catalystOn: item.catalyst || '', quality: item.quality || 0 };
}

// ---------- text for the price window ----------
const SIDE = { p: 'prefix', s: 'suffix' };
const OMEN = { p: 'Sinistral Exaltation', s: 'Dextral Exaltation' };
// A line template in words: "# to maximum life" -> "maximum life".
function nice(tpl) {
  return tpl.split(' and ').map((t) => t.replace(/ \(local\)$/, '').replace(/^adds # to # /, '').replace(/^#% to /, '').replace(/^# to (?!#)/, '').replace(/^#% (increased |reduced )?/, '').replace(/^# /, '')).join(' and ');
}
function notes(a) {
  if (!a) return [];
  GROUP = a.group;
  const out = [];
  if (a.blocked) return ['Craft: ' + a.blocked + '. Modifiers cannot be added or rerolled.'];
  if (a.rarity !== 'Normal') out.push('Slots: ' + plural(a.open.p, 'open prefix') + ', ' + plural(a.open.s, 'open suffix') + '.');
  // Exalted Orb.
  const s0 = a.slams[0];
  if (s0 && s0.families) {
    const tiers = a.slams.slice(1).filter((x) => x.families && x.high > s0.high + 0.005).map((x) => x.name.replace(' Exalted Orb', '') + ' ' + pct(x.high) + '%');
    out.push('Slam: ' + plural(s0.families, 'modifier') + ' can roll, ' + s0.valuedFamilies + ' valued.' + (s0.valuedFamilies ? ' Valued line ' + pct(s0.valued) + '%, in its top ' + TOP_TIERS + ' tiers ' + pct(s0.high) + '%' + (tiers.length ? ' (' + tiers.join(', ') + ')' : '') + '.' : ''));
    if (s0.valuedFamilies && s0.sides.length === 2) {
      const better = s0.bySide.p.valued >= s0.bySide.s.valued ? 'p' : 's';
      out.push('Sides: prefix ' + pct(s0.bySide.p.valued) + '% valued, suffix ' + pct(s0.bySide.s.valued) + '%. Omen of ' + OMEN[better] + ' limits the orb to a ' + SIDE[better] + '.');
    }
    if (s0.targets.length) out.push('Targets: ' + s0.targets.slice(0, 4).map((t) => nice(t.tpl) + ' ' + pct(t.chance) + '% (up to ' + num(t.best[1]) + ')').join('; ') + '.');
  }
  // Rolls of the valued lines. A Divine Orb rerolls every value inside its tier range.
  const rated = a.rolls.filter((r) => r.roll != null && valuedAt(r.weight) && r.kind !== 'fractured');
  if (rated.length) {
    const low = rated.slice().sort((x, y) => x.roll - y.roll)[0];
    out.push('Rolls: ' + plural(rated.length, 'valued line') + ' at ' + pct(avg(rated.map((r) => r.roll))) + '% of the tier range. Lowest: ' + low.text + ' at ' + pct(low.roll) + '% (' + num(low.lo) + ' to ' + num(low.hi) + ').');
  }
  const behind = a.rolls.filter((r) => valuedAt(r.weight) && r.tier && r.bestAtLevel && r.tier > r.bestAtLevel + 1);
  if (behind.length) out.push('Tiers: ' + behind.slice(0, 3).map((r) => r.text + ' is T' + r.tier + ', T' + r.bestAtLevel + ' can roll').join('; ') + '.');
  // Catalysts.
  const cats = a.catalysts.filter((c) => c.valued).slice(0, 2);
  if (cats.length) out.push('Catalyst: ' + cats.map((c) => c.name + ' ' + CATALYST_MAX + '%: ' + c.lines.map((l) => l.text + ' becomes ' + num(l.to)).join(', ')).join('. ') + '.');
  // Other steps.
  const st = a.steps || {};
  const more = [];
  if (st.whittle) more.push('Omen of Whittling with a Chaos Orb removes ' + st.whittle.text);
  if (st.desecrate && st.desecrate.bone) more.push('Desecration open (' + st.desecrate.bone + (st.desecrate.suffixOnly ? ', suffix only' : '') + (st.desecrate.full ? ', removes one random modifier first' : '') + ')');
  if (st.fracture) more.push('Fracturing Orb locks 1 of ' + st.fracture.count + ' at random, ' + st.fracture.valued + ' valued');
  if (more.length) out.push('Steps: ' + more.join('. ') + '.');
  if (s0 && s0.valuedFamilies) out.push('Odds are estimates: each modifier tier is counted as equally likely. Top tiers are rarer in play.' + (a.variant && !a.variant.exact ? ' The modifier list is the widest of this item class.' : ''));
  return out;
}

module.exports = { analyse, notes, nice, variantOf, familyOf, families, groupsOf, data, EXALTS, CATALYSTS, CATALYST_MAX, SLOTS, TOP_TIERS, VALUED };
