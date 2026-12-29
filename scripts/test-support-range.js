'use strict';
// Support effects with a condition: the range of a damage figure (src/damageModel.js, supportWhen and parts in data/score-rules.json), the effects of the supports of
// other gems (src/gemData.js, helpersOf) and the same condition on both sides of a verdict (src/swapScore.js). No game, no request. Run: node scripts/test-support-range.js
const path = require('path'), src = (f) => require(path.join(__dirname, '..', 'src', f)), data = (f) => require(path.join(__dirname, '..', 'data', f));
const M = src('damageModel'), G = src('gemData'), S = src('swapScore'), FIX = require('./test-ledger');
const SKILLS = data('skills.json').skills, SUPPORTS = data('supports.json').supports, RULES = data('score-rules.json');
let passed = 0, failed = 0;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 700))); } };
const near = (name, got, want, by = 1e-6) => ok(typeof got === 'number' && Math.abs(got - want) <= by * Math.max(1, Math.abs(want)), name + ' (expected ' + want + ')', got);
const list = (name, got, want) => ok(JSON.stringify(got) === JSON.stringify(want), name, got);

const ON = { supportRange: true, lineTypes: true, skillSpeed: true }, BOSS = () => M.enemy({ level: 82, kind: 'boss' });
const weapon = (o) => Object.assign({ class: 'Two Hand Maces', aps: 1, crit: 5, reload: 0, damage: { phys: [100, 200] } }, o), sums = (stats, cond) => [{ stats, cond: cond || [], names: [] }];
const use = (n, o) => Object.assign({ name: n, entry: SKILLS[n], tags: SKILLS[n].tags, level: 20, charLevel: 82, weapons: [weapon()] }, o), run = (I, opt) => M.damageOf(I, Object.assign({}, ON, opt));
const sup = (name, o) => Object.assign({ name }, o), slam = (...supports) => use('Leap Slam', { supports }), real = (...n) => n.map((k) => sup(k, SUPPORTS[k]));
const rise = (I, base) => { const a = run(I), b = run(base); return [a.lo / b.lo, a.hi / b.hi]; }, near2 = (name, got, want) => { near(name + ', low end', got[0], want[0]); near(name + ', high end', got[1], want[1]); };
const base = slam();

// ---------- the range ----------
near2('an open condition counts at the high end alone', rise(slam(sup('A', { cond: [['dmg_more', 30, 'on bleeding targets']] })), base), [1, 1.3]);
near2('a penalty with a condition counts at the low end alone', rise(slam(sup('A', { cond: [['dmg_more', -30, 'on bleeding targets']] })), base), [0.7, 1]);
near2('two supports with a condition multiply at the high end', rise(slam(sup('A', { cond: [['dmg_more', 30, 'x']] }), sup('B', { cond: [['dmg_more', 20, 'y']] })), base), [1, 1.56]);
near2('a gain with a condition: from without it, to with it', rise(slam(sup('A', { gain: [{ from: 'all', to: 'fire', share: 25, when: 'for 5 seconds on Shocking' }] })), base), [1, 1.25]);

// ---------- conditions the use decides (supportWhen) ----------
for (const when of ['branched fissures', 'after Chaining', 'for each Enemy they Pierce', 'when Repeating', 'aftershocks', 'cascades', 'echoes', 'when fired from Spectral Projectiles', 'when cast by Fractured Mimics']) near2('a later hit has no share: ' + when, rise(slam(sup('A', { cond: [['dmg_more', -40, when]] })), base), [1, 1]);
near2('the first projectile has its effect in full', rise(slam(sup('A', { cond: [['dmg_more', 20, 'when not fired from Spectral Projectiles']] })), base), [1.2, 1.2]);
{ const two = [['dmg_more', -15, 'if used in Weapon Set I'], ['dmg_more', 30, 'if used in Weapon Set II']], at = (set) => use('Leap Slam', { supports: [sup('A', { cond: two })], set });
  near2('weapon set 1: the effects of set 1', rise(at(1), base), [0.85, 0.85]); near2('weapon set 2: the effects of set 2', rise(at(2), base), [1.3, 1.3]); }
{ const one = sup('A', { cond: [['dmg_more', 50, 'if no other Supports are modifying them']] }), other = sup('B', {}), pair = sup('A', { cond: [['dmg_more', 50, 'if exactly one other Support is modifying them']] });
  near2('one support alone', rise(slam(one), base), [1.5, 1.5]); near2('with a second support it is off', rise(slam(one, other), base), [1, 1]); near2('exactly one other support', rise(slam(pair, other), base), [1.5, 1.5]); }
near2('per 5 Rage: up to 30 Rage, six steps', rise(slam(sup('A', { cond: [['dmg_more', 5, 'per 5 Rage']] })), base), [1, 1.3]);
near2('each elemental ailment: five steps', rise(slam(sup('A', { cond: [['dmg_more', 5, 'for each Elemental Ailment on Enemies they Hit']] })), base), [1, 1.25]);
near2('each elemental type: three steps', rise(slam(sup('A', { cond: [['dmg_more', 12, 'for each Elemental Type of Skills used in the past 8 seconds']] })), base), [1, 1.36]);
near2('a gain with a limit counts up to it', rise(slam(sup('A', { gain: [{ from: 'all', to: 'phys', share: 2, when: 'per 20 Life cost', max: 40 }] })), base), [1, 1.4]);
near2('used by totems: off for the character', rise(slam(sup('A', { cond: [['dmg_more', 20, 'used by totems']] })), base), [1, 1]);
{ const all = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(all) : []), texts = Object.values(SUPPORTS).flatMap(all); ok(RULES.supportWhen.every((r) => texts.some((t) => new RegExp(r.re).test(t))), 'each rule for a condition fits a support of the data', RULES.supportWhen.filter((r) => !texts.some((t) => new RegExp(r.re).test(t))).map((r) => r.re)); }

// ---------- effects of the supports of other gems ----------
{ const help = (n) => G.helpersOf([['Leap Slam', []], ['Spark', [n]]], 'Leap Slam'), shock = help('Innervate'), burn = help('Blazing Critical');
  list('the name has the gem of the support', [shock.map((h) => h.name), burn.map((h) => h.name)], [['Innervate on Spark'], ['Blazing Critical on Spark']]);
  near2('extra lightning damage of another gem: the high end', rise(use('Leap Slam', { helpers: shock }), base), [1, 1.25]);
  near2('extra fire damage for attacks', rise(use('Leap Slam', { helpers: burn }), base), [1, 1.15]);
  near2('both add up', rise(use('Leap Slam', { helpers: shock.concat(burn) }), base), [1, 1.4]);
  const bolt = (h) => use('Fireball', { kind: 'spell', weapons: [], helpers: h }); near2('an effect for attacks does nothing for a spell', rise(bolt(burn), bolt([])), [1, 1]);
  const pack = { kind: 'minion', name: 'X', minion: { hit: [100, 150], attackTime: 1, critChance: 5 }, level: 20, charLevel: 82 }; near2('and an effect on the character nothing for a companion', rise(Object.assign({ helpers: shock }, pack), pack), [1, 1]);
  list('one support in two gems counts once', G.helpersOf([['Leap Slam', []], ['Spark', ['Innervate']], ['Comet', ['Innervate']]], 'Leap Slam').length, 1);
  list('a support of the main skill has no gem in its name', G.helpersOf([['Leap Slam', ['Innervate']]], 'Leap Slam').map((h) => h.name), ['Innervate']);
  // One input whose kind changes gets the effects of its new kind.
  const I = use('Leap Slam', { helpers: shock }), before = run(I).hi / run(base).hi; I.kind = 'totem'; const after = run(I).hi / run(use('Leap Slam', { kind: 'totem' })).hi; near('the effects follow a change of the input', before, 1.25); near('a totem has none of them', after, 1); }

// ---------- the enemy at the high end ----------
{ const cold = (h) => use('Leap Slam', { enemy: BOSS(), weapons: [weapon({ damage: { fire: [100, 200] } })], helpers: h }), exposed = G.helpersOf([['Leap Slam', []], ['Spark', ['Fire Exposure']]], 'Leap Slam'), r = rise(cold(exposed), cold([]));
  near('Exposure: the low end stays', r[0], 1); ok(r[1] > 1.05 && r[1] < 1.6, 'Exposure: the high end has less resistance', r);
  near2('Exposure without an enemy counts for nothing', rise(use('Leap Slam', { helpers: exposed }), base), [1, 1]);
  const pierce = (o) => use('Armour Piercing Rounds', Object.assign({ enemy: BOSS(), weapons: [weapon({ class: 'Crossbows', reload: 0.8 })] }, o)), a = run(pierce()), names = M.upperEnd(pierce(), ON).map((x) => x.text);
  ok(names.includes("the enemy's Armour is fully broken") && a.hi > a.lo, 'a skill that breaks Armour: broken Armour at the high end', names); }

// ---------- rows of the skills (parts.up) ----------
const upOf = (skill, o, text) => { const I = use(skill, o), up = M.upperEnd(I, ON), hit = up.find((x) => x.text === text), off = run(Object.assign({}, I, { without: [text] })), on = run(I); return { hit, share: on.hi / off.hi, low: on.lo / off.lo, up }; };
const bow = { weapons: [weapon({ class: 'Bows' })] }, xbow = { weapons: [weapon({ class: 'Crossbows', reload: 0.8 })] }, mace = {};
for (const [name, skill, o, text, least] of [
  ['gain: each use pays with Heat', 'Explosive Grenade', xbow, 'each use consumes 5 Heat', 1.05],
  ['more: each use pays with charges', 'Spiral Volley', bow, 'each use consumes 3 Frenzy Charges', 2.7],
  ['merge: all fragments hit one enemy', 'Fragmentation Rounds', xbow, 'all fragments of a shot hit the same enemy', 5],
  ['with: another part of the skill hits too', 'Glacial Bolt', xbow, 'the Ice Crystals are shattered next to the enemy', 1.05],
  ['noCooldown: a charge pays the use', 'Seismic Cry', mace, 'an Endurance Charge pays each use', 1.5]
]) { const r = upOf(skill, o, text); ok(r.hit && r.share >= least, name, [r.share, r.up]); near(name + ', the low end stays', r.low, 1); }
{ const r = upOf('Leap Slam', { supports: real('Impale') }, 'another Attack takes each Impale'); ok(r.hit && r.share > 1.01, 'Impale of a support: at the high end', [r.share, r.up]); near('Impale: the low end stays', r.low, 1);
  ok(!run(slam(...real('Impale'))).notCounted.includes('Impale'), 'Impale is no part that is missing then', run(slam(...real('Impale'))).notCounted); }
{ const part = (SKILLS['Incendiary Shot'].parts || []).findIndex((p) => p.label === 'Projectile'), I = use('Incendiary Shot', Object.assign({ kind: 'ignite', enemy: BOSS() }, xbow, part >= 0 ? { part } : {})), up = M.upperEnd(I, ON).map((x) => x.text), r = run(I); ok(r.hi > r.lo && ['each shot consumes 5 Heat', 'all fragments of a shot hit the same enemy'].every((t) => up.includes(t)), 'Ignite of a shot with fragments: Heat and all fragments at the high end', up); }

// ---------- the list of the conditions ----------
{ const I = Object.assign(slam(sup('A', { cond: [['dmg_more', 30, 'on bleeding targets']] }), sup('B', { cond: [['dmg_more', 100, 'against Rare enemies']] }), sup('C', { cond: [['dmg_more', 0.1, 'x']] })), { sums: sums({}, [{ key: 'dmg_pct', value: 100, cond: 'while on Low Life' }]) }), up = M.upperEnd(I, ON);
  list('the largest one first, under 0.5% left out', up.map((x) => x.text), ['B: against Rare enemies', 'lines of gear and passives with a condition', 'A: on bleeding targets'].filter((t) => up.some((x) => x.text === t)));
  near('its share: the figure without it', up[0].less, 50, 0.01); ok(up.length === 3, 'three conditions', up);
  list('none for a figure without a range of the supports', M.upperEnd(I, { supportRange: false }), []); }

// ---------- a verdict ----------
// The same condition is on both sides: the range gets wider and the verdict of an item stays.
{ const worn = FIX.wornSet(), SLOT = { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand', Helmets: 'helmet', 'Body Armours': 'body', Gloves: 'gloves', Boots: 'boots', Belts: 'belt', Amulets: 'amulet', Rings: 'ring' };
  const model = (off) => { const C = FIX.modelFor(worn); C.gems = C.gems.map(([g, l, ...more]) => [g, (l || []).filter((n) => !off.includes(n)), ...more]); return C; }, withThem = model([]), without = model(['Innervate', 'Blazing Critical']), a = S.figuresNow(withThem), b = S.figuresNow(without);
  near('the low end of the worn set stays', a.damage[0], b.damage[0]); near('both effects of other gems at its high end', a.damage[1] / b.damage[1], 1.3014, 1e-3);
  ok(['Innervate on Blade Conduit', 'Blazing Critical on Shock and Awe'].every((n) => a.upTo.some((x) => x.text.startsWith(n))) && !b.upTo.some((x) => / on /.test(x.text)), 'the list names both with their gem', a.upTo.map((x) => x.text));
  ok(a.notes.includes('More damage from War Banner'), 'a buff with more damage is named: it is not in the figure', a.notes);
  const rows = Object.keys(FIX.ITEMS).flatMap((k) => { const item = FIX.item(k), slot = SLOT[item.itemClass]; return slot ? (slot === 'ring' ? [0, 1] : [0]).map((idx) => ({ k, idx, x: S.score(withThem, slot, item, idx), y: S.score(without, slot, item, idx) })) : []; });
  list('the same condition on both sides: no verdict changes', rows.filter((r) => r.x.verdict !== r.y.verdict).map((r) => [r.k, r.idx, r.y.verdict, r.x.verdict]), []); ok(rows.length > 20 && rows.some((r) => r.x.verdict === 'upgrade') && rows.some((r) => r.x.verdict === 'skip'), 'upgrades and items to skip are among them', rows.length); }
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
