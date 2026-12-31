'use strict';
// Charms and flasks: data file, reading, comparison, charm cover, slots, upgrade steps, search bodies.
// Run: node scripts/test-flasks.js
const fs = require('fs');
const path = require('path');
const src = (f) => require(path.join(__dirname, '..', 'src', f));
const fp = src('flaskPlan'), eng = src('engine'), ch = src('character'), { readItem } = src('itemText');
let passed = 0, failed = 0;
const ok = (c, name) => { if (c) passed++; else { failed++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a) + ' against ' + JSON.stringify(b));

// ---- item texts: copies of 2026-12-24 to 2026-12-27 ----
const END = '\n--------\nUsed automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.';
const THAWING = `Item Class: Charms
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
Gains 0.20 Charges per Second` + END;
const CAT = `Item Class: Charms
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
The most beloved member of every Brinerot crew
is the one that refuses to do any actual work.` + END;
const SILVER = `Item Class: Charms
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
61(55-62)% increased Charges gained` + END;
const LIFE = `Item Class: Life Flasks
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
const MANA = `Item Class: Mana Flasks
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
const VALAKO = `Item Class: Charms
Rarity: Unique
Valako's Roar
Topaz Charm
--------
Lasts 4 Seconds
Consumes 20 of 40 Charges on use
Currently has 0 Charges
+25% to Lightning Resistance
--------
Requires: Level 5
--------
Item Level: 79
--------
{ Implicit Modifier }
Used when you take Lightning damage from a Hit
--------
{ Unique Modifier }
31(30-40)% increased Charges gained
{ Unique Modifier — Charm }
Grants a Frenzy Charge on use — Unscalable Value` + END;
const BELT = `Item Class: Belts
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
{ Prefix Modifier "Restoring" (Tier: 6) — Life }
10(5-10)% increased Flask Life Recovery rate
{ Suffix Modifier "of the Harvest" (Tier: 2) — Charm }
32(29-34)% increased Charm Charges gained
{ Suffix Modifier "of Reveling" (Tier: 2) }
20(22-20)% reduced Flask Charges used`;
const BODY = (more) => 'Item Class: Body Armours\nRarity: Rare\nSol Veil\nWarlord Cuirass\n--------\nSockets: S S \n--------\nItem Level: 81\n' + (more || '');
const SWORD = (more) => 'Item Class: Two Hand Swords\nRarity: Rare\nPhoenix Sever\nHoly Longsword\n--------\nSockets: S S S \n--------\nItem Level: 81\n' + (more || '') + '--------\n{ Suffix Modifier "of the Titan" (Tier: 1) — Attribute }\n+33(31-33) to Strength';
const AGONY = '--------\n{ Unique Modifier }\nImmune to Curses';
const P = (t) => eng.parseItem(t);

// ---- the character of 2026-12-27 ----
const build = { weaponClasses: { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' } };
const NOW = Date.parse('2026-12-27T21:00:00Z');
const wear = (map) => Object.entries(map).reduce((c, [slot, t]) => ch.setSlot(c, slot, P(t), { at: NOW, source: 'capture' }).character, ch.newCharacter());
const SET = { weapon: SWORD(), body: BODY(), belt: BELT, charm1: THAWING, charm2: SILVER, charm3: CAT, life: LIFE, mana: MANA };
const TREE = { nodes: { // rows of data/tree.js
  14540: [0, 0, 2, 'Unwavering Stance', ['Cannot be Light Stunned\nHits taken while Sprinting only cause 35% Heavy Stun buildup\nMovement Speed bonus from Sprinting is halved']],
  11066: [0, 0, 0, 'Reduced Slows on You', ['8% reduced Slowing Potency of Debuffs on You']],
  26663: [0, 0, 0, 'Reduced Slows on You', ['8% reduced Slowing Potency of Debuffs on You']],
  33099: [0, 0, 1, "Hunter's Talisman", ['+1 Charm Slot']],
  2134: [0, 0, 1, 'Toxic Tolerance', ['Immune to Poison']],
  9: [0, 0, 0, 'Attack Damage', ['10% increased Attack Damage'], 0, 0, { Duelist: ['Charm Duration', ['10% increased Charm Effect Duration']] }]
}, asc: { Shaman: { nodes: { 1: [0, 0, 1, 'Sacred Flow', ['+40 to Spirit for each of your empty Charm slots']], 2: [0, 0, 0, 'Other', ['x']] } }, Ritualist: { nodes: { 4891: [0, 0, 1, 'Intricate Sigils', ['+1 Charm Slot', '20% more Charm Charges gained']] } } } };
const QUESTS = [
  { act: 'Act 2', area: 'Valley of the Titans', name: 'Medallion', reward: '30% increased Charm Charges gained, +1 Charm Slot', done: true },
  { act: 'Act 4', area: 'Abandoned Prison', name: 'Goddess of Justice', reward: '30% increased Life Recovery from Flasks', done: true }
];
const RES = { fire: 79, cold: 81, lightning: 80, chaos: 79 };
const ctxOf = (o) => Object.assign({ character: wear(SET), build, level: 93, tree: fp.treeLinesOf(TREE, [14540, 11066, 26663]), quests: QUESTS, res: RES, league: 'Test League' }, o);
const ctx = ctxOf();
const query = (s) => JSON.parse(decodeURIComponent(s.url.split('?q=')[1])).query;

// ---------- data file ----------
const D = fp.DATA;
eq([D.bases.length, D.uniques.length, D.mods.charm.length, D.mods.life.length, D.mods.mana.length], [32, 19, 9, 12, 11], 'data: bases, uniques, modifier families');
ok(D.bases.every((b) => b.seconds > 0 && b.use > 0 && b.max >= b.use && (b.kind === 'charm' ? b.covers && b.buff : b.life || b.mana)), 'data: every base has seconds and charges');
ok(['charm', 'life', 'mana'].every((k) => /^https:\/\/poe2db\.tw\//.test(D.source.bases[k].url) && /^\d{4}-\d\d-\d\d$/.test(D.source.bases[k].read)) && D.slots.augments.every((a) => a.url && a.read), 'data: page address and date of the base values and slot sources');
ok(Object.values(D.mods).flat().every((f) => /^explicit\.stat_\d+$/.test(f.id) && f.tiers.every((t, i) => !i || t[0] < f.tiers[i - 1][0])), 'data: stat ids, tiers from the highest item level down');
const top = (k, key) => D.mods[k].find((f) => f.key === key).tiers[0].slice(0, 3);
eq([top('life', 'amount'), top('mana', 'extra'), top('charm', 'mana'), top('charm', 'gained'), top('life', 'used'), top('life', 'second')], [[83, 76, 80], [81, 93, 100], [76, 230, 300], [82, 63, 70], [83, 30, 32], [45, 0.25, 0.25]], 'data: best tiers');
if (fs.existsSync(path.join(__dirname, '..', 'data', 'repoe', 'mods.min.json'))) {
  const b = require('./build-flask-mods');
  ok(b.print(b.build()) === fs.readFileSync(path.join(__dirname, '..', 'data', 'flask-mods.json'), 'utf8').replace(/\r\n/g, '\n'), 'data: the file is what the builder writes');
}

// ---------- reading ----------
const life = fp.readFlask(P(LIFE)), mana = fp.readFlask(P(MANA)), thaw = fp.readFlask(P(THAWING)), silver = fp.readFlask(P(SILVER)), cat = fp.readFlask(P(CAT));
eq([life.kind, life.base, life.per, life.over, life.uses, life.second, life.secondsPerUse, life.quality], ['life', 'Ultimate Life Flask', 1822, 3, 7, 0.2, 50, 20], 'life flask');
eq([mana.base, mana.per, mana.use, mana.uses, mana.special.length], ['Ultimate Mana Flask', 699, 8, 9, 0], 'mana flask, the second line of its prefix is known');
eq([thaw.base, thaw.covers, thaw.duration, thaw.mana, thaw.uses, thaw.secondsPerUse], ['Thawing Charm', 'freeze', 3, 80, 1, 200], 'Thawing Charm: 200 s for one use');
eq([silver.covers, silver.life, silver.gained, silver.killCost], ['slow', 271, 61, 12.4], 'Silver Charm');
eq([cat.covers, cat.unique, cat.duration, cat.special, cat.mods.length], ['shock', true, 3.5, ['Lightning Damage of Enemies Hitting you is Unlucky during effect'], 0], 'The Black Cat');
eq([life, mana, thaw, silver].map((f) => f.mods.map((m) => m.tier)), [[4, 2], [2, 6], [5, 2], [2, 2]], 'tiers of the worn pieces, as the game prints them');
for (const [name, t, f] of [['life', LIFE, life], ['mana', MANA, mana], ['charm', CAT, cat]]) {
  const c = fp.figures(D.bases.find((b) => b.name === f.base), f.sum, f.quality);
  eq([c.per, c.duration, c.use, c.max, c.over], [f.per, f.duration, f.use, f.max, f.over], 'formula gives the printed figures: ' + name);
}
eq([life, mana, thaw, silver].map((f) => f.open), Array(4).fill({ prefix: 0, suffix: 0 }), 'no open modifier');
const plainCopy = (t) => t.split('\n').filter((l) => !/^\{ (?!Implicit)/.test(l)).join('\n').replace(/\{ Implicit Modifier \}\n(.*)/, '$1 (implicit)').replace(/\([\d.]+-[\d.]+\)/g, '');
const pl = fp.readFlask(P(plainCopy(MANA)));
eq([pl.base, pl.per, pl.mods.map((m) => [m.key, m.tier]), pl.open], ['Ultimate Mana Flask', 699, [['extra', 2], ['used', 6]], { prefix: 0, suffix: 0 }], 'a plain copy: base from the name, tiers from the values');
eq(fp.readFlask(readItem(LIFE)).quality, 20, 'the item of itemText.readItem works too');
ok(fp.readFlask(P(BELT)) === null && fp.readFlask(null) === null, 'other items: null');
const none = P('Item Class: Mana Flasks\nRarity: Unique\nCradle of Blood\nAnemic Flask\n--------\nConsumes 10 of 200 Charges on use\n--------\nItem Level: 80\n--------\n{ Unique Modifier }\nNo Mana Recovery');
ok(fp.readFlask(none).per === 0 && !fp.stepsFor(fp.readFlask(none), 93).length, 'a flask with no recovery has no quality step');
eq(fp.factsOf(life), ['1822 Life over 3 s', '10 of 75 charges, 7 uses when full', '0.20 charges per second: one use each 50 s'], 'facts of the life flask');

// ---------- lines of the character ----------
eq(fp.treeLinesOf(TREE, [9], { className: 'Duelist' }), [{ from: 'Charm Duration', text: '10% increased Charm Effect Duration' }], 'tree: the class has its own name and lines');
eq(fp.treeLinesOf(TREE, [], { ascIds: [4891], allocates: ['Toxic Tolerance'] }).map((l) => l.from + ': ' + l.text), ['Intricate Sigils: +1 Charm Slot', 'Intricate Sigils: 20% more Charm Charges gained', 'Toxic Tolerance (item): Immune to Poison'], 'tree: ascendancy nodes and passives given by an item');
eq([['4891'], []].map((ascIds) => fp.treeLinesOf(TREE, [], { ascIds, ascNames: ['Unknown', 'Unknown too', 'Intricate Sigils'] }).length), [2, 2], 'tree: ascendancy nodes by name, once');
eq(fp.bonusesOf(fp.treeLinesOf(TREE, [], { ascNames: ['Sacred Flow', 'Other'] })).other.map((x) => x.from[0]), ['Sacred Flow'], 'tree: a line about empty charm slots is shown and gives no slot');
const b = fp.bonusesOf(fp.linesOf(ctx));
eq(b.sum, { lifeGained: 25, manaGained: 25, lifeRate: 10, charmGained: 62, lifeUsed: 20, manaUsed: 20, lifeAmount: 30 }, 'bonuses of belt and quests');
eq(fp.bonusesOf([{ from: 'a', text: 'Mana Flasks gain 0.25 charges per Second' }, { from: 'b', text: 'Charms gain 1 charge per Second' }, { from: 'c', text: 'Flasks gain 0.3 charges per Second' }]).sum, { manaSecond: 0.55, charmSecond: 1, lifeSecond: 0.3 }, 'bonuses: charges per second');
const cond = fp.bonusesOf([{ from: 'a', text: '40% increased Life Recovery from Flasks used when on Low Life' }, { from: 'b', text: 'Cannot use Charms' }]);
ok(!Object.keys(cond.sum).length && cond.other.length === 2 && cond.noCharms, 'bonuses: a line with a condition is not counted, "Cannot use Charms" is seen');
const w = fp.withBonus(life, b);
eq([w.use, w.uses, w.per, w.over, w.secondsPerUse], [8, 9, 2369, 2.7, 40], 'life flask with the bonuses');

// ---------- charm slots ----------
const s = fp.charmSlots(ctx);
eq([s.total, s.max, s.worn, s.free, s.parts], [3, 6, 3, 0, [{ from: 'Soul Snare', n: 2 }, { from: 'Quest: Medallion', n: 1 }]], '3 charm slots: belt 2, quest 1');
eq(s.more.map((x) => x.name), ['Rune of Liberation', 'Idol of Maxarius', "Hunter's Talisman"], 'more slots');
const s2 = fp.charmSlots(ctxOf({ character: wear(Object.assign({}, SET, { weapon: SWORD('--------\n+1 Charm Slots (rune)\n') })), tree: fp.treeLinesOf(TREE, [33099]), quests: [Object.assign({}, QUESTS[0], { done: false, manual: true })] }));
eq([s2.total, s2.parts.map((p) => p.from + ' ' + p.n), s2.more.map((x) => x.name)], [4, ['Phoenix Sever (rune) 1', 'Soul Snare 2', "Hunter's Talisman 1"], ['Quest: Medallion', 'Idol of Maxarius']], 'slots from a rune and a passive, a quest that is not done');
// The same rule as the ledger: a row counts from level 70 on unless it was unticked by hand.
const Q = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', 'data', 'quests.json'), 'utf8')).map(([act, area, name, reward]) => ({ act, area, name, reward, done: false, manual: false }));
const ledger = require(path.join(__dirname, '..', 'src', 'ledger'));
for (const [level, rows, want] of [[93, Q, 3], [40, Q, 2], [93, Q.map((q) => Object.assign({}, q, { manual: true })), 2], [40, Q.map((q) => Object.assign({}, q, { done: true })), 3]]) {
  const c = ctxOf({ character: wear({ belt: BELT }), level, quests: rows, tree: [] }), n = fp.charmSlots(c);
  eq([n.total, n.more.some((x) => /Medallion/.test(x.name)), 2 + ledger.questTotals(rows, level >= 70).charm_slots], [want, want === 2, want], 'quests at level ' + level + ': the slots of the ledger');
}
eq(fp.bonusesOf(fp.linesOf(ctxOf({ character: wear({ belt: BELT }), quests: Q, tree: [] }))).sum.lifeAmount, 30, 'level 93, no quest ticked: the flask bonus of the quest counts');
const s3 = fp.charmSlots(ctxOf({ character: wear({ charm1: THAWING, charm2: CAT }), quests: [] }));
ok(s3.total === 2 && s3.note === '2 charms are saved, 0 charm slots are known. Copy the worn belt or tick the quest.', 'more charms than known slots: the count follows the charms, with a note');
ok(/Copy the worn belt/.test(fp.charmSlots(ctxOf({ character: ch.newCharacter(), quests: [] })).note), 'nothing saved: note');

// ---------- what each charm covers ----------
const E = (c) => Object.fromEntries(fp.charmWants(c).map((x) => [x.key, x]));
const e = E(ctx);
eq(Object.fromEntries(['freeze', 'shock', 'stun', 'slow', 'curse', 'bleed'].map((k) => [k, e[k].state])), { freeze: 'charm', shock: 'charm', stun: 'part', slow: 'charm', curse: 'open', bleed: 'open' }, 'the six effects');
eq([e.freeze.base, e.shock.base, e.stun.base, e.slow.base, e.curse.base, e.bleed.base], ['Thawing Charm', 'Grounding Charm', 'Stone Charm', 'Silver Charm', 'Cleansing Charm', 'Staunching Charm'], 'the charm of each effect');
ok(/Cannot be Light Stunned \(Unwavering Stance\)/.test(e.stun.text) && e.stun.offer && e.slow.also[0].text === '16% reduced Slowing Potency of Debuffs on You', 'stun covered in part by the keystone, slow reduction summed');
ok(!('weight' in e.freeze) && !('rank' in e.freeze), 'no ranking');
eq(['fire', 'cold', 'lightning', 'chaos'].map((k) => [e[k].state, e[k].offer]), Array(4).fill(['capped', false]), 'resistance charms are not offered at the cap');
const low = E(ctxOf({ res: { fire: 62, cold: 40, lightning: 75, chaos: 10 } }));
ok(low.fire.offer && /adds 13% for 4 s/.test(low.fire.text) && /adds 25%/.test(low.cold.text) && !low.lightning.offer && /adds 18%/.test(low.chaos.text), 'resistance charms under the cap');
eq([E(ctxOf({ res: null })).fire.state, E(ctxOf({ res: { fire: 75 }, cap: { fire: 78 } })).fire.state], ['unknown', 'short'], 'unknown resistance, a higher cap');
const imm = ctxOf({ character: wear(Object.assign({}, SET, { body: BODY(AGONY) })) });
ok(E(imm).curse.state === 'immune' && E(imm).curse.text === 'Covered by Sol Veil' && !E(imm).curse.search, '"Immune to Curses" on the body armour covers curses');
const line = (text) => E(ctxOf({ character: ch.newCharacter(), tree: [{ from: 'x', text }] }));
eq([line('Immune to Freeze and Chill').freeze.state, line('Immune to Freeze and Chill while affected by an Archon Buff').freeze.state, line('You are Immune to Bleeding').bleed.state, line('Bleeding cannot be inflicted on you').bleed.state, line('Immune to Poison if Equipped Helmet has higher Evasion Rating than Armour').poison.state, line('Cannot be Stunned').stun.state, line('Immune to Hinder').slow.state],
  ['immune', 'part', 'immune', 'immune', 'part', 'immune', 'part'], 'immunity lines, a condition counts as part');
eq(E(ctxOf({ character: ch.newCharacter(), tree: [{ from: 'a', text: 'Cannot be Light Stunned' }, { from: 'b', text: 'Cannot be Heavy Stunned' }] })).stun.state, 'immune', 'light and heavy stun together');
ok(line('15% increased Freeze Buildup').freeze.also.length === 0 && line('25% increased Attack Damage if you have been Heavy Stunned Recently').stun.also.length === 0, 'lines about enemies are left out');

// ---------- the plan ----------
const rows = Object.fromEntries(fp.planFlasks(ctx).map((r) => [r.slot, r]));
eq(Object.keys(rows), ['charm1', 'charm2', 'charm3', 'life', 'mana'], 'five rows');
eq(Object.values(rows).map((r) => r.verdict), ['improve', 'keep', 'keep', 'keep', 'improve'], 'verdicts: Thawing Charm and mana flask have a step');
const main = (r) => r.steps.find((x) => x.main);
ok(rows.charm1.why === 'Better prefix: Mana on use, now 80, best 300' && main(rows.charm1).text === rows.charm1.why && main(rows.charm1).more === 'Recover 80 Mana when Used, tier 5 of 8. Tier 1: Recover 230 to 300 Mana when Used, from item level 76', 'Thawing Charm: ' + rows.charm1.why);
ok(rows.mana.why === 'Better suffix: charges per use, now 8, best 6 (lower is better)' && /^17% reduced Charges per use, tier 6 of 6\. Tier 1: /.test(main(rows.mana).more), 'mana flask: ' + rows.mana.why);
const amount = rows.life.steps.find((x) => x.side === 'prefix');
ok(amount.gain === 9 && !amount.main && /now 1822, best 1987$/.test(amount.text), 'life flask: 1987 Life at best, +9%, a small step');
ok(rows.charm1.coversLabel === 'Freeze' && rows.charm3.coversLabel === 'Shock' && rows.life.state === 'read', 'rows name the effect and the slot state');
const opt = Object.fromEntries(fp.optionsFor('Ultimate Life Flask', { quality: 20 }).map((o) => [o.key, o]));
eq([opt.amount.per, opt.instant.per, opt.instant.over, opt.low.lowPer, opt.rate.over, opt.used.uses, opt.max.uses, opt.second.secondsPerUse, opt.gained.killCost], [[1943, 1987], [552, 552], 0, [2109, 2208], 1.8, 12, 12, 40, 5.9], 'modifier options of the life flask');
eq(fp.optionsFor('Ultimate Life Flask', { level: 65 }).find((o) => o.key === 'amount').level, 56, 'options at item level 65');
const im = Object.fromEntries(fp.planFlasks(ctxOf({ character: wear(Object.assign({}, SET, { body: BODY('--------\n{ Unique Modifier }\nCannot be Frozen') })) })).map((r) => [r.slot, r]));
ok(im.charm1.verdict === 'replace' && /Freeze is covered without the charm: Sol Veil/.test(im.charm1.why), 'a charm for a covered effect: replace');
const roar = fp.planFlasks(ctxOf({ character: wear(Object.assign({}, SET, { charm1: VALAKO })) }))[0];
ok(roar.verdict === 'keep' && /at the cap \(80%\)\. The charm adds no resistance\. It still gives: Grants a Frenzy Charge on use/.test(roar.why), 'a resistance charm at the cap with another effect stays');
const magic = (cls, name, printed, mods, lvl) => P(['Item Class: ' + cls, 'Rarity: ' + (mods.length ? 'Magic' : 'Normal'), name, '--------', printed, '--------', 'Requires: Level ' + (lvl || 60), '--------', 'Item Level: 83'].concat(mods.length ? ['--------'].concat(mods) : []).join('\n'));
const poor = fp.stepsFor(fp.readFlask(magic('Life Flasks', 'Full-bodied Grand Life Flask', 'Recovers 398 Life over 5 Seconds\nConsumes 10 of 75 Charges on use', ['{ Prefix Modifier "Full-bodied" (Tier: 6) }', '53(51-55)% increased Amount Recovered'], 16)), 93);
eq(poor.filter((x) => x.main).map((x) => x.kind + (x.side ? ' ' + x.side : '')), ['open suffix', 'base', 'quality', 'tier prefix'], 'an old flask: open suffix, base, quality, prefix tier');
eq([fp.bestBase('life', 93).name, fp.bestBase('mana', 45).name, fp.nextBase('life', 45).name, fp.nextBase('mana', 93)], ['Ultimate Life Flask', 'Gargantuan Mana Flask', 'Transcendent Life Flask', null], 'best and next base by level');
ok(fp.planFlasks(ctxOf({ character: ch.newCharacter(), quests: [] })).every((r) => r.verdict === 'empty') && /Best base at level 93: Ultimate Mana Flask/.test(fp.planFlasks(ctxOf({ character: ch.newCharacter() })).pop().why), 'nothing saved');

// ---------- a copied piece ----------
const J = (it, c) => fp.judgeFlask(it, c || ctx);
ok(J(P(BELT)) === null, 'copy: null for other items, so the gear verdict stands');
ok(J(P(LIFE)).isWorn && J(P(LIFE)).notes[0] === 'Worn: Life flask' && J(P(SILVER)).place === 'charm2', 'copy: the worn piece');
const better = J(magic('Mana Flasks', 'Caustic Ultimate Mana Flask of the Chemist', 'Quality: +20% (augmented)\nRecovers 744 (augmented) Mana over 3 Seconds\nConsumes 6 (augmented) of 75 Charges on use', ['100% increased Mana Recovered', 'Removes 15% of Mana Recovered from Life when used', '32% reduced Charges per use']));
ok(better.verdict === 'upgrade' && better.change.includes('Mana per use: 699 to 744 (+6%)') && better.change.includes('Uses when full: 9 to 12 (+33%)'), 'copy: a better mana flask');
const trade = J(magic('Life Flasks', 'Seething Ultimate Life Flask', 'Quality: +20% (augmented)\nRecovers 552 Life Instantly\nConsumes 10 of 75 Charges on use', ['Instant Recovery', '50% reduced Amount Recovered']));
ok(trade.verdict === 'side' && trade.change.includes('Life per use: 1822 to 552 (-70%)') && trade.change.includes('Seconds of recovery: 3 to 0'), 'copy: an instant flask is a trade');
ok(J(magic('Mana Flasks', 'Giant Mana Flask', 'Recovers 165 Mana over 3.5 Seconds\nConsumes 10 of 75 Charges on use', [], 23)).verdict === 'skip', 'copy: a worse flask');
const ground = J(magic('Charms', 'Sunburst Grounding Charm of the Chemist', 'Consumes 20 of 40 Charges on use', ['Also grants 400 Guard', '31% reduced Charges per use'], 75));
ok(ground.verdict === 'side' && ground.place === 'charm3' && /^Loses: Lightning Damage/.test(ground.breaks[0]), 'copy: compared with the worn charm of the same effect, the unique effect is named');
const stone = magic('Charms', 'Evergreen Stone Charm of the Eternal', 'Consumes 20 of 40 Charges on use', ['Recover 300 Life when Used', '65% increased Charges gained'], 76);
ok(J(stone).verdict === 'side' && J(stone).hasEquipped && J(stone).notes.some((n) => n === 'No free charm slot. It takes the place of one of: freeze, slow, shock.'), 'copy: a new effect with no free slot');
const two = Object.assign({}, SET); delete two.charm3;
ok(J(stone, ctxOf({ character: wear(two) })).verdict === 'upgrade', 'copy: a new effect with a free slot');
const curse = magic('Charms', 'Cleansing Charm', 'Consumes 20 of 40 Charges on use', [], 40);
ok(J(curse, imm).verdict === 'skip' && /covered by Sol Veil/.test(J(curse, imm).notes[0]), 'copy: an effect the gear covers');
ok(J(P(VALAKO)).verdict === 'side' && J(magic('Charms', 'Ruby Charm', 'Consumes 20 of 40 Charges on use', [], 5)).verdict === 'skip', 'copy: resistance charms at the cap');
ok(J(stone, ctxOf({ character: wear(two), level: 60 })).verdict === 'side', 'copy: over the character level');

// ---------- searches ----------
const q = query(rows.mana.search);
ok(require('../src/craftSize').sizeOf({ query: q }) <= 12, 'search: inside the limit of the trade site');
eq([q.type, (q.filters.type_filters.filters.category || { option: 'flask.mana' }).option, q.filters.type_filters.filters.rarity.option, q.filters.req_filters.filters.lvl.max, q.status.option], ['Ultimate Mana Flask', 'flask.mana', 'nonunique', 93, 'securable'], 'search: base, category, rarity, level');
const groups = q.stats.filter((x) => x.type === 'count').map((x) => x.filters);
eq(groups[1], [{ id: 'explicit.stat_700317374', value: { min: 85 } }, { id: 'explicit.stat_1811130680', value: { min: 85 } }], 'search: either amount line at the worn tier');
ok(groups[0].length === 5 && groups[0].some((x) => x.id === 'explicit.stat_388617051' && x.value.max === -27) && groups[0].some((x) => x.id === 'explicit.stat_1873752457' && x.value.min === 0.2), 'search: one of five charge modifiers, "reduced" is a negative maximum');
eq([query(rows.charm1.search).type, query(rows.charm1.search).stats[0].filters], ['Thawing Charm', [{ id: 'explicit.stat_1120862500', value: { min: 185 } }, { id: 'explicit.stat_1873752457', value: { min: 0.2 } }]], 'search: Thawing Charm');
eq([query(e.curse.search).type, query(e.curse.search).filters.type_filters.filters.category.option], ['Cleansing Charm', 'flask.charm'], 'search: the charm of an open effect');
ok(rows.charm3.search === null && rows.mana.search.url.startsWith('https://www.pathofexile.com/trade2/search/poe2/Test%20League?q='), 'search: none for a unique, league in the address');
eq(JSON.parse(JSON.stringify(rows.mana.search.body.query)), q, 'search: body and address agree');
const uq = fp.flaskSearch({ kind: 'charm', name: 'Nascent Hope', base: 'Thawing Charm', itemLevel: 70 }).body.query;
eq([uq.name, uq.type, uq.filters.type_filters.filters.rarity.option, uq.filters.type_filters.filters.ilvl.min], ['Nascent Hope', 'Thawing Charm', 'unique', 70], 'search: a unique by name');

// ---------- the page ----------
const v = fp.flaskView(ctx);
ok(v.rows.length === 5 && v.effects.length === 13 && v.slots.total === 3 && v.options['Thawing Charm'].length === 9 && v.next.life === null, 'page data');
ok(v.rows.concat(v.effects).every((r) => !r.search || (r.search.url && !r.search.body)), 'page data holds addresses, no bodies');
ok(JSON.stringify(v).length < 40000 && JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v), 'page data is plain and small: ' + JSON.stringify(v).length);
ok(/passive tree is not known/.test(fp.flaskView(ctxOf({ tree: null })).notes[0]), 'note without a tree');
const text = JSON.stringify([v.notes, v.rows.map((r) => [r.why, r.facts, r.steps]), v.effects.map((x) => x.text), v.slots]);
ok(!/\u2014|undefined|NaN|null Life|\[object/.test(text), 'page text: no dash, no missing value');

// ---------- item rarity, and texts of steps ----------
{
  const bare = Object.assign({}, ctx, { character: { slots: {} } }), row = fp.charmWants(bare).find((x) => x.key === 'rarity');
  eq([row.text, /Rarity of Items/.test(row.effect), row.base], ['Not covered', true, 'Golden Charm'], 'item rarity: not covered without the charm, its effect apart');
  const base = fp.DATA.bases.find((b) => b.name === 'Silver Charm'), fam = fp.DATA.mods.charm.find((x) => x.key === 'gained'), last = fam.tiers[fam.tiers.length - 1], gained = fp.stepsFor(Object.assign({}, silver, { base: base.name, mods: silver.mods.map((m) => (m.key === 'gained' ? Object.assign({}, m, { tier: fam.tiers.length, value: last[1] }) : m)), gained: last[1], killCost: 20 }), 93).filter((s) => /charges needed from kills/i.test(s.text));
  ok(gained.length === 1 && gained.every((s) => /\(lower is better\)$/.test(s.text)), 'steps: a figure that is better when it is lower says so: ' + gained.map((s) => s.text).join('; '));
}

// ---------- charms and flasks of the guide ----------
{
  const items = [{ slot: 'charm1', name: 'Thawing Charm', base: 'Thawing Charm', cls: 'Charms', lines: ['Gains 0.15 Charges per Second'] }, { slot: 'charm2', name: 'Nascent Hope', base: '', cls: 'Charms', unique: true, lines: [] }, { slot: 'flask1', name: 'Ultimate Life Flask', base: 'Ultimate Life Flask', cls: 'Life Flasks', lines: [] }, { slot: 'helmet', name: 'Test Helm', base: 'Test Helm', cls: 'Helmets', lines: [] }];
  const c = Object.assign({}, ctx, { build: Object.assign({}, ctx.build, { phases: [{ items }, {}] }), live: 0, view: 1 }), rows = fp.guideRows(c.build.phases[0], c);
  eq(rows.map((r) => [r.slot, r.kind, r.name, r.unique]), [['charm1', 'charm', 'Thawing Charm', false], ['charm2', 'charm', 'Nascent Hope', true], ['flask1', 'life', 'Ultimate Life Flask', false]], 'guide: its charms and flasks, no other item');
  ok(rows.every((r) => ['worn', 'open'].includes(r.state) && (r.state !== 'worn' || r.on)), 'guide: every row has a state, a worn one its item');
  eq(rows[1].base, 'Thawing Charm', 'guide: the base of a unique comes from the data');
  ok(rows[0].covers, 'guide: a charm names what it covers');
  const view = fp.flaskView(c);
  ok(view.guide.live === 0 && view.guide[0].length === 3 && view.guide[1].length === 0 && view.effects.length === 13, 'guide: rows of the live stage and of the stage on the page, the effects stay');
  const q2 = fp.guideSearch(c.build.phases[0], 'charm2', c), q1 = fp.guideSearch(c.build.phases[0], 'charm1', c);
  eq([q2.body.query.name, q2.body.query.type, q1.body.query.type], ['Nascent Hope', 'Thawing Charm', 'Thawing Charm'], 'guide: the search of a unique by its name, of another one by its base');
  // The lines of a unique come from the data with every roll. An item over the level of the character.
  const low = Object.assign({}, c, { level: 25 }), more = fp.guideRows({ items: items.concat({ slot: 'flask2', name: "Lavianga's Spirits", base: '', cls: 'Mana Flasks', unique: true, lines: [] }) }, low);
  ok(more[3].rolls === true && more[3].lines.some((t) => /\(70-80\)%/.test(t)) && !more[0].rolls && !more[2].rolls, 'guide: a unique with lines from the data is marked, its lines are ranges');
  eq(more.map((r) => r.later > 0), [false, false, true, more[3].later > 25], 'guide: a flask over the level of the character has its level');
  ok(!fp.guideSearch(c.build.phases[0], 'charm5', c) && !/undefined|NaN|\[object/.test(JSON.stringify(view.guide)), 'guide: no search for a place without an item, no missing value');
}

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
