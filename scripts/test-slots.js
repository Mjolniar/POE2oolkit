'use strict';
// Slots, defence types, weights and line keys of the builds of every class: src/engine.js, src/character.js, src/itemText.js, src/importer.js.
// Run: node scripts/test-slots.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), src = (f) => require(path.join(ROOT, 'src', f)), data = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const eng = src('engine'), ch = src('character'), it = src('itemText'), I = src('importer'), B = src('buildProfile'), gp = src('gearPlan');
const GEMS = data('build-data.json').gems, DATA = { gems: GEMS, trees: {} };
let passed = 0, failed = 0;
const show = (x) => (x === undefined ? '' : ': ' + String(JSON.stringify(x)).slice(0, 900));
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + show(got)); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ' (expected ' + JSON.stringify(b) + ')', a);
const none = (list, name) => ok(!list.length, name + ' (' + list.length + ')', list.slice(0, 8));

// An item as the game copies it. props and lines: texts.
let count = 0;
const text = (cls, name, base, lines, props, rarity) => 'Item Class: ' + cls + '\nRarity: ' + (rarity || 'Rare') + '\n' + name + '\n' + base + '\n--------\n' + (props || []).map((p) => p + '\n').join('') + (props && props.length ? '--------\n' : '') + 'Item Level: 80\n' + (lines && lines.length ? '--------\n' + lines.join('\n') + '\n' : '');
const item = (cls, lines, props, name) => eng.parseItem(text(cls, name || 'Test Piece ' + (++count), 'Test Base', lines || [], props));
const HANDS = ['weapon', 'weapon2', 'offhand', 'quiver', 'weapon3', 'weapon4', 'offhand3'], hands = (b, c) => ch.slotsFor(b, c).filter((s) => HANDS.includes(s)).join(' ');
// A build without a guide page: the class and the main skill are typed. That is how the app starts for a player who has no guide.
function typed(cls, asc, skill, o) {
  const b = I.emptyBuild({ id: 'p1', label: 'P1', accent: '#fff', title: '', cls: cls ? cls + (asc ? ' / ' + asc : '') : '', urls: [] });
  b.profile = B.profileOf(b, b.phases[0], skill ? { mainSkill: skill } : {}).profile;
  return eng.enrichBuild(b, DATA, o);
}

// ---------- 1. every ascendancy ----------
// [profile, hands, style, defence types whose bases fit, attack damage counts]
const ROWS = [
  ['duelist/charged-slash', 'weapon offhand', 'melee', 'armour evasion', 1], ['duelist/squire-strength', 'weapon offhand weapon3 weapon4', 'melee', 'armour es', 1],
  ['duelist/maa-eviscerate-rare', 'weapon weapon2 weapon3 weapon4 offhand3', 'melee', 'armour', 1], ['shadow/eclipse', 'weapon weapon2 weapon3 weapon4', 'melee', 'evasion es', 1],
  ['shadow/gas-arrow', 'weapon quiver offhand3', 'ranged', 'es evasion', 1], ['ranger/ice-shot-end', 'weapon quiver', 'ranged', 'evasion es', 1],
  ['ranger/poisonburst-bow', 'weapon quiver', 'ranged', 'evasion es', 1], ['witch/infernalist/minion', 'weapon offhand weapon3', 'minion', 'es', 0],
  ['witch/blood-mage/exsanguinate-pin', 'weapon weapon3', 'spell', 'es', 0], ['witch/lich/ed-lich-low-gear', 'weapon offhand', 'spell', 'es', 0],
  ['witch/abyssal-lich/plants', 'weapon offhand', 'spell', 'es', 0], ['warrior/titan-sunder-earthshatter-dual', 'weapon weapon2', 'melee', 'armour', 1],
  ['warrior/warbringer-awt-sunder-spirit', 'weapon offhand', 'melee', 'armour', 1], ['warrior/smith-shield-wall-fire', 'weapon offhand', 'melee', 'armour', 1],
  ['sorceress/storm-arc-archmage', 'weapon offhand', 'spell', 'es', 0], ['sorceress/chrono-ice-nova-low-gear', 'weapon weapon3', 'spell', 'es', 0],
  ['sorceress/varashta-cold-djinn', 'weapon offhand', 'minion', 'es', 0], ['huntress/amazon-lightning-spear', 'weapon offhand weapon3', 'ranged', 'evasion es', 1],
  ['huntress/sw-companion-starter', 'weapon offhand', 'minion', 'evasion es', 0], ['huntress/rit-gloomform', 'weapon offhand weapon3 offhand3', 'melee', 'armour', 1],
  ['mercenary/tactician-glacial-lance', 'weapon offhand weapon3 weapon4', 'ranged', 'armour evasion', 1], ['mercenary/witchhunter-galvanic-stormblast', 'weapon', 'ranged', 'armour evasion', 1],
  ['mercenary/gemling-oil-ignite-endgame', 'weapon', 'ranged', 'armour', 1], ['monk/falling-thunder', 'weapon weapon3 weapon4 offhand3', 'melee', 'es evasion', 1],
  ['monk/ice', 'weapon weapon3', 'melee', 'evasion es', 1], ['monk/decay', 'weapon weapon2 weapon3 offhand3', 'melee', 'es evasion', 1],
  ['druid/oracle-entangle-budget', 'weapon', 'spell', 'es', 0], ['druid/radiance-ignite', 'weapon', 'spell', '', 0],
  ['duelist/maa-perforate-start', 'weapon weapon2', 'melee', 'armour', 1], ['druid/rampage-bear', 'weapon', 'melee', 'armour', 1], ['monk/oil-barrage-wyvern', 'weapon weapon3', 'ranged', 'es evasion', 1]
];
const OFF = /Shields$|^(?:Targes|Bucklers|Foci|Quivers)$/;
const seen = new Set();
for (const [id, want, style, defence, attack] of ROWS) {
  const p = B.byId(id), b = typed(p.class, p.ascendancy, p.skill), say = (t) => id + ': ' + t;
  seen.add(p.ascendancy);
  eq(hands(b), want, say('slots of the hands'));
  eq(b.style, style, say('style'));
  eq(eng.defencesOf(b).join(' '), defence, say('defence types'));
  ok(!!b.noAttack === !attack, say('attack damage counts: ' + !!attack), b.noAttack);
  // every class of the profile has a slot, a class of no set has none
  const W = b.profile.weapons, use = W[W.use] && W.use !== 'extra' ? W.use : 'set1', H = eng.handsOf(b);
  none((W[use].main || []).filter((c) => !['weapon', 'offhand'].includes(eng.slotFor({ itemClass: c }, b))), say('main weapons have a slot'));
  none((W[use].off || []).filter((c) => !/^(?:weapon|offhand|quiver)$/.test(eng.slotFor({ itemClass: c }, b))), say('off-hand items have a slot'));
  none(['set1', 'set2', 'set3', 'extra'].filter((k) => k !== use && W[k]).flatMap((k) => (W[k].main || []).concat(W[k].off || [])).filter((c) => !eng.slotFor({ itemClass: c }, b)), say('items of the other sets have a slot'));
  eq(eng.slotFor({ itemClass: 'Claws' }, b), null, say('a claw has no slot'));
  // the pieces go to their places, one of each class, two of a class held in both hands
  let c = ch.newCharacter(), at = 1000;
  const put = (cls) => { const r = ch.wear(c, item(cls, ['+50 to maximum Life'], ['Attacks per Second: 1.40'].slice(OFF.test(cls) ? 1 : 0)), b, at++); c = r.character; return r.slot; };
  const main = H.main.find((x) => H.second.includes(x)) || H.main[0], places = [put(main)];
  if (H.second.length) places.push(put(main));
  else { const o = H.off[0]; if (o) places.push(put(o)); }
  if (H.otherMain[0]) places.push(put(H.otherSecond[0] || H.otherMain[0]));
  if (H.otherSecond[0]) places.push(put(H.otherSecond[0]));
  if (H.otherOff[0]) places.push(put(H.otherOff[0]));
  eq(places.join(' '), want, say('worn pieces go to their places'));
  const e = ch.toEquipped(c), other = ch.otherSet(c);
  ok(e.weapon && e.weapon.itemClass === main && (!H.second.length || e.offhand.itemClass === main) && !e.weapon2 && !e.weapon4 && !e.offhand3, say('the worn set: the second weapon stands under offhand'), Object.keys(e));
  ok(!!other.second === H.otherSecond.length > 0 && !!other.offhand === H.otherOff.length > 0 && !!other.weapon === H.otherMain.length > 0, say('the other set'), Object.keys(other).filter((k) => other[k]));
  none(ch.slotStates(c, b).filter((x) => HANDS.includes(x.slot) && x.state === 'missing').map((x) => x.slot), say('no hand is open'));
  eq(JSON.stringify(ch.clean(JSON.parse(JSON.stringify(c)))) === JSON.stringify(c), true, say('the saved record reads back'));
  // weights: a line of the profile counts, and a better item has a better score
  const w = b.weights, own = B.byId(b.profile.id).weights; // the closest build with the skill of the row
  ok(b.weightsFrom === 'profile' && w.life > 0 && b.profile.ascendancy === p.ascendancy && Object.entries(own).every(([k, v]) => k === 'splash' || w[k] === v), say('weights of the profile'), b.weightsFrom);
  const score = (it) => it.mods.flatMap((m) => eng.statsFromLine(m.text, b)).reduce((n, s) => n + (w[s.key] || 0) * s.value, 0);
  const good = item('Amulets', ['+90 to maximum Life', '+35% to Fire Resistance', '+3 to Level of all ' + (style === 'minion' ? 'Minion' : style === 'spell' ? 'Spell' : style === 'ranged' ? 'Projectile' : 'Melee') + ' Skills']), low = item('Amulets', ['+10 to maximum Life', '+5% to Fire Resistance']);
  ok(score(good) > score(low) && score(low) > 0, say('a better amulet has a better score'), [score(good), score(low)]);
  const atk = item('Rings', ['25% increased Attack Damage']), all = item('Rings', ['25% increased Damage']);
  ok(attack ? score(atk) === score(all) : score(atk) === 0 && score(all) > 0, say('attack damage'), [score(atk), score(all)]);
  // the verdict of the page runs for every hand
  for (const cls of new Set([main, H.off[0], H.otherMain[0], H.otherOff[0], 'Body Armours'].filter(Boolean))) {
    let v; try { v = eng.evaluate(item(cls, ['+80 to maximum Life', '+40% to Fire Resistance'], OFF.test(cls) || cls === 'Body Armours' ? ['Armour: 500'] : ['Physical Damage: 60-120', 'Attacks per Second: 1.40']), b, { level: 90, equipped: e, needs: null }); } catch (x) { v = { error: x.message }; }
    ok(v && v.kind === 'item' && v.verdict !== 'na' && !!v.slotLabel, say('verdict of ' + cls), v);
  }
}
const roster = B.roster().classes.flatMap((c) => c.ascendancies);
none(roster.filter((a) => !seen.has(a)), 'every ascendancy has a test build');
eq(roster.length, 27, 'ascendancies');

// ---------- 2. all profiles ----------
const all = B.ids().map(B.byId), off = { slot: [], style: [], defence: [], hand: [] };
const t0 = process.hrtime.bigint(); let slow = 0;
for (const p of all) {
  const b = { id: 'x', weaponClasses: {}, profile: p, phases: [{ name: 'Endgame', min: 1, max: 100, gems: [], gear: {} }] }, t = process.hrtime.bigint();
  eng.enrichBuild(b, DATA); slow = Math.max(slow, Number(process.hrtime.bigint() - t) / 1e6);
  const H = eng.handsOf(b), W = p.weapons, use = W[W.use] && W.use !== 'extra' ? W.use : 'set1';
  if (W[use] && (W[use].main || []).length && !H.main.length) off.hand.push(p.id);
  for (const k of ['set1', 'set2', 'set3', 'extra', 'alt']) if (W[k] && k !== 'alt') for (const c of (W[k].main || []).concat(W[k].off || [])) if (!eng.slotFor({ itemClass: c }, b)) off.slot.push(p.id + ' ' + k + ' ' + c);
  if (p.kind && !b.style) off.style.push(p.id);
  if (p.defence.some((d) => ['armour', 'evasion', 'es'].includes(d)) && !b.defence) off.defence.push(p.id);
  if (JSON.stringify(eng.defenceListOf(b).slice().sort()) !== JSON.stringify([...new Set(p.defence.concat(b.defence ? eng.defencesOf(b) : []))].sort())) off.defence.push(p.id + ' list');
}
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
none(off.hand, 'every profile with a weapon has a main hand'); none(off.slot, 'every weapon and off-hand class of every profile has a slot');
none(off.style, 'every profile with a kind has a style'); none(off.defence, 'the defence list holds every type of the profile');
ok(ms / all.length < 5, 'time of enrichBuild for each profile under 5 ms', [ms / all.length, slow]);

// ---------- 3. missing data ----------
{
  // no class, no guide
  let b = typed('', '', '');
  eq(hands(b), 'weapon', 'no class: the slots without an off-hand'); eq([b.defence, eng.defencesOf(b).length, b.style], ['', 0, 'melee'], 'no class: no defence type');
  ok(!b.weightsFrom && b.weights.life > 0, 'no class: the general weights');
  let v = eng.evaluate(item('Helmets', ['+80 to maximum Life'], ['Armour: 300']), b, { level: 60, equipped: {}, needs: null });
  ok(v.kind === 'item' && v.slot === 'helmet' && v.verdict !== 'na', 'no class: a helmet gets a verdict', v);
  // a class with a skill that no build has
  b = typed('Sorceress', '', 'No Such Skill');
  ok(b.profile.missing.length > 0 && hands(b).startsWith('weapon'), 'unknown skill: slots and the missing facts', [hands(b), b.profile.missing]);
  v = eng.evaluate(item('Rings', ['+40% to Cold Resistance']), b, { level: 60, equipped: {}, needs: null }); ok(v.kind === 'item' && v.slot === 'ring', 'unknown skill: a ring gets a verdict', v.verdict);
  // a profile without a weapon
  const p = Object.assign({}, all.find((x) => !x.complete), { id: 'test/no-weapon', weapons: { use: 'set1', set1: null, set2: null } });
  b = typed(p.class, p.ascendancy, p.skill);
  if (b.profile.id !== p.id) { b = I.emptyBuild({ id: 'p1', label: '', cls: p.class + ' / ' + p.ascendancy, urls: [] }); b.profile = p; eng.enrichBuild(b, DATA); }
  eq([eng.slotFor({ itemClass: 'Spears' }, b), eng.slotFor({ itemClass: 'Bows' }, b)], ['weapon', 'weapon'], p.id + ', no weapon known: every weapon fits');
  // no profile field at all: the result of before
  const plain = { id: 'x', weaponClasses: { Spears: 'weapon', Bucklers: 'offhand' }, weights: { life: 1, base_evasion: 0.1 }, phases: [{ name: 'A', min: 1, max: 100, gems: [], gear: {} }] };
  eng.enrichBuild(plain, DATA); eq([hands(plain), plain.defence, plain.noAttack, plain.ownKeys, eng.slotFor({ itemClass: 'Bows' }, plain)], ['weapon offhand', 'evasion', undefined, undefined, null], 'a build without a profile');
}

// ---------- 4. a guide with its own facts keeps them ----------
{
  const wc = { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' }, weights = { life: 1, res_fire: 1.2, attack_speed: 3, base_armour: 0.14, base_evasion: 0.09 };
  const make = (withProfile, o) => { const b = { id: 'x', className: 'Duelist', ascendancy: 'Knight', style: 'melee', weaponClasses: Object.assign({}, wc), weights: Object.assign({}, weights), phases: [{ name: 'Endgame', min: 1, max: 100, gems: [['Charged Slash', ['a', 'b', 'c', 'd', 'e']]], gear: {} }] }; if (withProfile) b.profile = B.profileOf(b, b.phases[0], {}).profile; return eng.enrichBuild(b, DATA, o); };
  const a = make(false), b = make(true), full = make(true, { profileWeights: true });
  eq([b.weights, b.defence, b.defences, b.style, hands(b), b.weightsFrom, b.noAttack, b.ownKeys], [a.weights, a.defence, a.defences, a.style, hands(a), undefined, undefined, undefined], 'Knight guide: the profile changes no weight, no defence type and no slot');
  ok(full.weightsFrom === 'profile' && full.weights.res_fire !== a.weights.res_fire, 'the option profileWeights takes the weights of the profile');
  // the guide of a spell build gets the weights of the profile, its defence lines stay
  const sp = B.byId('sorceress/storm-arc-archmage'), g = { id: 'x', urls: ['a'], className: 'Sorceress', ascendancy: 'Stormweaver', style: 'spell', weaponClasses: { Wands: 'weapon', Foci: 'offhand' }, weights: { life: 1, lvl_spell: 30, base_es: 0.1 }, phases: [{ name: 'Endgame', min: 1, max: 100, gems: [['Arc', ['a', 'b', 'c', 'd', 'e']]], gear: { body: ['#% increased Evasion Rating'.replace('#', '50')], boots: ['+50 to Evasion Rating'] } }] };
  g.profile = B.profileOf(g, g.phases[0], {}).profile; eng.enrichBuild(g, DATA);
  ok(g.profile.id === sp.id && g.weights.lvl_spell === sp.weights.lvl_spell && g.defence === 'evasion' && g.noAttack && g.weights.splash === 0, 'spell guide: weights of the profile, defence type of its own lines', [g.profile.id, g.weights.lvl_spell, g.defence]);
}

// ---------- another profile for the same build ----------
{
  const a = typed('Witch', 'Infernalist', B.byId('witch/infernalist/minion').skill), p = B.byId('duelist/charged-slash'), b = eng.withProfile(a, p, DATA), fresh = I.emptyBuild({ id: 'p1', label: 'P1', accent: '#fff', title: '', cls: 'Witch / Infernalist', urls: [] });
  fresh.profile = p; eng.enrichBuild(fresh, DATA);
  ok(a.style === 'minion' && a.noAttack && b !== a && b.style === 'melee' && !b.noAttack, 'withProfile: a new build, the old one stays', [a.style, b.style]);
  eq([b.weights, b.defences, b.style, hands(b)], [fresh.weights, fresh.defences, fresh.style, hands(fresh)], 'withProfile: the same result as a new build');
  const none0 = eng.withProfile(b, null, DATA), plain = eng.enrichBuild(I.emptyBuild({ id: 'p1', label: 'P1', accent: '#fff', title: '', cls: 'Witch / Infernalist', urls: [] }), DATA);
  eq([none0.weights, none0.defence, none0.weightsFrom, 'profile' in none0], [plain.weights, plain.defence, undefined, false], 'withProfile: the profile is off');
}

// ---------- 5. weapon sets of an imported guide ----------
{
  const hand = (l) => Object.fromEntries((l || []).map((s, i) => ['set' + (i + 1), s ? { commonItem: { itemClassSlug: s, name: 'x', explicitDescriptions: [{ description: '+' + (i + 1) + '0 to maximum Life' }] } } : null]));
  const variant = (main, offs) => Object.assign({ title: 'Endgame' }, I.parseVariant({ skillGems: { gems: [{ activeSkill: { name: 'Sunder' }, subSkills: [] }, { activeSkill: { name: 'Leap Slam' }, subSkills: [] }] }, passiveTree: {}, equipment: { mainHand: hand(main), offHand: hand(offs) } }));
  const build = (main, offs, edit) => { const v = variant(main, offs); if (edit) edit(v); return eng.enrichBuild(I.buildFromPages([{ v: I.PAGE_V, url: 'u', name: 'T', className: 'Warrior', ascendancy: 'Titan', variants: [v], vendor: [], quests: [] }], { id: 'p1', label: 'P1' }), DATA); };
  let b = build(['one-hand-mace'], ['one-hand-mace']);
  eq([b.weaponClasses, b.hands, hands(b), b.phases[0].classes.weapon2], [{ 'One Hand Maces': 'weapon' }, { second: ['One Hand Maces'] }, 'weapon weapon2', 'One Hand Maces'], 'two maces: a second weapon');
  b = build(['two-hand-sword', 'one-hand-sword'], ['towershield', 'one-hand-sword']);
  eq([b.weaponClasses, b.hands, hands(b)], [{ 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand', 'One Hand Swords': 'weapon3' }, { otherSecond: ['One Hand Swords'] }, 'weapon offhand weapon3 weapon4'], 'sword with shield, two swords in set 2');
  b = build(['two-hand-sword', 'dagger'], [null, 'buckler']);
  eq([b.weaponClasses, hands(b)], [{ 'Two Hand Swords': 'weapon', Daggers: 'weapon3', Bucklers: 'weapon3' }, 'weapon weapon3 offhand3'], 'a buckler of set 2 is no off-hand of set 1');
  b = build(['two-hand-sword', 'two-hand-sword'], [null, 'towershield']);
  eq([b.weaponClasses, b.hands, hands(b)], [{ 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' }, undefined, 'weapon offhand'], 'the same sword in both sets, the shield in set 2');
  b = build([null, 'bow'], [null, 'quiver']); eq([b.weaponClasses, hands(b)], [{ Bows: 'weapon', Quivers: 'quiver' }, 'weapon quiver'], 'set 1 is empty');
  b = build(['two-hand-sword', 'two-hand-sword'], ['towershield', 'towershield']); eq([b.weaponClasses, b.hands, hands(b)], [{ 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' }, undefined, 'weapon offhand'], 'the same set twice: no new slot');
  b = build(['two-hand-sword', 'dagger'], ['towershield', 'buckler'], (v) => { delete v.hands; delete v.items; }); eq([b.weaponClasses, hands(b)], [{ 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand', Daggers: 'weapon3' }, 'weapon offhand weapon3'], 'a page stored by an older version');
}

// ---------- 6. the places of one character ----------
{
  const b = { weaponClasses: { 'One Hand Maces': 'weapon', 'Tower Shields': 'offhand' }, hands: { second: ['One Hand Maces'] } }, m = (n) => item('One Hand Maces', ['+' + n + ' to maximum Life'], ['Attacks per Second: 1.40'], 'Mace ' + n), sh = item('Tower Shields', ['+30 to maximum Life'], ['Armour: 300'], 'Wall');
  let c = ch.setHands(ch.newCharacter(), b);
  eq([c.hands, ch.placesOf('weapon', c), ch.placesOf('weapon'), ch.kindOf('weapon2'), ch.kindOf('offhand3')], [['weapon2'], ['weapon', 'weapon2'], ['weapon'], 'weapon', 'weapon3'], 'the second place is there for this build only');
  eq(ch.setHands(c, b) === c, true, 'setHands without a change gives the record itself');
  const knight = { weaponClasses: { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' } }, k0 = ch.newCharacter(); eq(ch.setHands(k0, knight) === k0 && !('hands' in k0), true, 'a build with one weapon gets no new field');
  eq(hands(b), 'weapon weapon2 offhand', 'mace or shield in the off-hand: both places'); eq(ch.slotStates(c, b).filter((x) => HANDS.includes(x.slot)).map((x) => x.slot), ['weapon', 'offhand'], 'only one of them is asked for');
  c = ch.wear(c, m(1), b, 1).character; c = ch.wear(c, m(2), b, 2).character;
  eq([ch.toEquipped(c).weapon.name, ch.toEquipped(c).offhand.name], ['Mace 1', 'Mace 2'], 'two maces');
  c = ch.wear(c, m(3), b, 3).character; eq([c.slots.weapon.name, c.slots.weapon2.name], ['Mace 3', 'Mace 2'], 'a third mace goes in the place seen longest ago');
  c = ch.wear(c, m(4), b, 4, 'weapon2').character; eq(c.slots.weapon2.name, 'Mace 4', 'the place the user names');
  c = ch.moveTo(c, 'weapon', ch.itemOf(c.slots.weapon2), { at: 5, source: 'pointer' }).character; eq([c.slots.weapon.name, c.slots.weapon2.name], ['Mace 4', 'Mace 3'], 'a weapon that moved to the other hand');
  c = ch.wear(c, sh, b, 9).character; eq([ch.toEquipped(c).offhand.name, ch.slotStates(c, b).filter((x) => HANDS.includes(x.slot)).map((x) => x.slot)], ['Wall', ['weapon', 'offhand']], 'a shield takes the place of the second mace');
  c = ch.wear(c, m(5), b, 12, 'weapon2').character; eq(ch.toEquipped(c).offhand.name, 'Mace 5', 'the second mace is back');
  c = ch.setHands(c, knight); eq([c.hands, ch.toEquipped(c).offhand.name, ch.placesOf('weapon', c)], [[], 'Wall', ['weapon']], 'another build without a second weapon');
  const old = ch.fromEquipped({ weapon: m(1), offhand: m(2) }); eq([old.slots.weapon.name, old.slots.weapon2.name, ch.toEquipped(old).offhand.name], ['Mace 1', 'Mace 2', 'Mace 2'], 'two weapons of the older shape');
  eq(Object.keys(ch.fromEquipped({ weapon: m(1), offhand: sh }).slots), ['weapon', 'offhand'], 'a weapon and a shield of the older shape');
}

// The guided capture asks for both weapons and for the other set.
{
  const w = src('wornCapture'), b = { weaponClasses: { 'One Hand Maces': 'weapon', 'Two Hand Swords': 'weapon3', Bucklers: 'weapon3' }, hands: { second: ['One Hand Maces'], otherOff: ['Bucklers'] } };
  let c = ch.setHands(ch.newCharacter(), b), cap = w.newCapture(b, 0, c), at = 1;
  for (const [cls, name] of [['One Hand Maces', 'M1'], ['One Hand Maces', 'M2'], ['Helmets', 'H'], ['Two Hand Swords', 'T'], ['Bucklers', 'B']]) { const r = w.onCopy(cap, c, item(cls, ['+50 to maximum Life'], [], name), { now: at++, point: null, side: 0.3, build: b, level: 90 }); cap = r.cap; c = r.character; }
  eq(['weapon', 'weapon2', 'helmet', 'weapon3', 'offhand3'].map((k) => c.slots[k] && c.slots[k].name), ['M1', 'M2', 'H', 'T', 'B'], 'guided capture with two weapons and another set');
}

// ---------- 7. line keys ----------
// [line, key, value, finer keys, condition]
const LINES = [
  ['20% increased Attack Damage', 'dmg_pct', 20, { dmg_attack: 20 }], ['20% increased Damage', 'dmg_pct', 20], ['20% increased Melee Damage', 'dmg_pct', 20, { dmg_melee: 20 }], ['20% increased Physical Damage', 'phys_pct', 20],
  ['Attack Skills deal 12% increased Damage', 'dmg_pct', 12, { dmg_attack: 12 }, 'for Attack Skills'], ['Gain 12% of Damage as Extra Cold Damage', 'extra_dmg', 12, { extra_all_cold: 12 }], ['Gain 12% of Physical Damage as Extra Fire Damage', 'extra_dmg', 12, { extra_phys_fire: 12 }],
  ['Gain 9% of Lightning Damage as Extra Cold Damage', 'extra_lightning_cold', 9], ['40% of Physical Damage Converted to Lightning Damage', 'convert', 40, { convert_phys_lightning: 40 }],
  ['25% increased Critical Damage Bonus', 'crit_dmg', 25, { crit_dmg_inc: 25 }], ['+25% to Critical Damage Bonus', 'crit_dmg', 25, { crit_dmg_add: 25 }], ['+2% to Maximum Cold Resistance', 'max_res', 2, { max_cold: 2 }],
  ['+50 to maximum Runic Ward', 'ward_flat', 50], ['20% increased maximum Runic Ward', 'ward_pct', 20], ['Damage Penetrates 10% Elemental Resistances', 'pen_ele', 10], ['Damage Penetrates 10% Fire Resistance', 'pen_fire', 10]
];
for (const [t, key, value, parts, cond] of LINES) { const l = it.readStats(t), s = l[0] || {}; ok(l.length === 1 && s.key === key && s.value === value && JSON.stringify(s.parts) === JSON.stringify(parts) && (s.cond || undefined) === cond, t, l); }
const keyOf = (t) => it.readStats(t).map((s) => s.key + (s.cond ? ' | ' + s.cond : '')).join(', ');
const KEYS = { ignite_faster: /ignite/i, bleed_faster: /bleed/i, poison_faster: /poison/i, totem_max: /totem/i, deflect_pct: /deflection/i, es_bypass: /energy shield/i, eva_ele: /evasion/i, reserve_eff: /reservation/i, mana_eff_spell: /mana/i, cull_threshold: /culling/i };
const TEXTS = Object.keys(it.TEMPLATES instanceof Map ? Object.fromEntries(it.TEMPLATES) : it.TEMPLATES);
none(Object.entries(KEYS).filter(([k]) => !it.LABEL[k]).map((x) => x[0]), 'the new keys have a label');
none(Object.entries(KEYS).filter(([k, re]) => !TEXTS.some((t) => re.test(t) && it.readStats(t.replace(/#/g, '7')).some((s) => s.key === k))).map((x) => x[0]), 'each of them has a line');
none(TEXTS.filter((t) => !it.readStats(t.replace(/#/g, '7')).length), 'every template reads its own text');
// src/gearPlan.js has the labels of the keys engine.statsFromLine gives.
none(TEXTS.filter((t) => it.readStats(t.replace(/#/g, '7')).some((s) => (!it.LABEL[s.key] && !eng.statsFromLine(t.replace(/#/g, '7')).length) || Object.keys(s.parts || {}).some((k) => !it.LABEL[k]))), 'every other key has a label');
// The finer keys never hold more than their key.
none(TEXTS.filter((t) => it.readStats(t.replace(/#/g, '7')).some((s) => s.parts && Object.values(s.parts).some((v) => Math.abs(v) > Math.abs(s.value)))), 'no finer key is above its key');

// The same line in every form a copied item can have it.
const forms = (l, half) => [l, l + ' (crafted)', l + ' (fractured)', l + ' (desecrated)', l + ' (rune)', l + ' (enchant)', l + ' (implicit)', half];
for (const [plain, ranged] of [['20% increased Attack Damage', '20(15-25)% increased Attack Damage'], ['Gain 12% of Damage as Extra Cold Damage', 'Gain 12(10-15)% of Damage as Extra Cold Damage'], ['+25% to Critical Damage Bonus', '+25(20-30)% to Critical Damage Bonus'], ['+50 to maximum Runic Ward', '+50(41-55) to maximum Runic Ward']]) {
  const want = keyOf(plain), v = it.readStats(plain)[0].value;
  none(forms(plain, ranged).filter((f) => { const m = item('Rings', [f]).mods[0]; return !m || !m.stats || m.stats.length !== 1 || keyOf(m.text) !== want || m.stats[0].value !== v; }), plain + ': every form');
}
{
  // an advanced copy: headers of each kind, a hybrid line, a line of a unique item and a corrupted item
  const adv = eng.parseItem(['Item Class: Body Armours', 'Rarity: Rare', 'Doom Coat', 'Test Base', '--------', 'Armour: 700', 'Energy Shield: 90', '--------', 'Item Level: 80', '--------',
    '{ Prefix Modifier "Hybrid" (Tier: 1) — Life, Armour }', '30(28-32)% increased Armour', '+40(33-41) to maximum Life', '{ Crafted Suffix Modifier "of A" (Tier: 1) — Fire, Resistance }', '+31(30-35)% to Fire Resistance (crafted)',
    '{ Fractured Suffix Modifier "of B" (Tier: 1) — Cold, Resistance }', '+32(30-35)% to Cold Resistance (fractured)', '{ Desecrated Prefix Modifier "C" (Tier: 1) — Damage }', '12(10-15)% increased Attack Damage (desecrated)', '--------', 'Corrupted'].join('\n'));
  const s = it.itemStats(adv);
  eq([s.stats.arm_pct, s.stats.life, s.stats.res_fire, s.stats.res_cold, s.stats.dmg_pct, s.parts.dmg_attack, adv.corrupted, s.unread.length], [30, 40, 31, 32, 12, 12, true, 0], 'hybrid, crafted, fractured and desecrated lines of an advanced copy');
  const u = eng.parseItem(text('Amulets', 'Test Unique', 'Test Base', ['Gain 15% of Damage as Extra Damage of all Elements', '10% of Damage is taken from Mana before Life', '+1 to maximum number of Summoned Totems'], [], 'Unique')), us = it.itemStats(u);
  ok(us.stats.extra_dmg === 45 && ['fire', 'cold', 'lightning'].every((e) => us.parts['extra_all_' + e] === 15) && !us.unread.length, 'lines of a unique item', us);
  const h = item('Gloves', ['12% increased Armour and Evasion', '+10 to Strength and Dexterity', '+15% to Fire and Cold Resistances']), hs = it.itemStats(h).stats;
  eq([hs.arm_pct, hs.eva_pct, hs.str, hs.dex, hs.res_fire, hs.res_cold], [12, 12, 10, 10, 15, 15], 'lines with two stats');
}

// ---------- 8. ids and the keys a build adds ----------
{
  const id = (t) => eng.lineStats(t).map((s) => s.id);
  eq(id('10% increased Damage with Maces'), ['dmg_pct|with Maces'], 'id of a line with a condition'); eq(id('+2 to Level of all Fire Skills'), ['lvl_named:Fire'], 'id of a named line'); eq(id('Grants Skill: Level 12 Purity of Ice'), ['grants_skill:Purity of Ice'], 'id of a granted skill');
  eq(id('Allies in your Presence deal 40% increased Damage'), ['ally_dmg'], 'id of a line for allies'); eq(id('20% increased Fire Damage, +10% to Cold Resistance'), ['fire_pct', 'res_cold'], 'a text with two lines'); eq(id('no such line'), [], 'an unknown line');
  eq(eng.labelOfId('dmg_pct|with Maces', { dmg_pct: ['Damage', '%'] }), { label: 'Damage with Maces', unit: '%' }, 'label of an id'); eq(eng.labelOfId('ward_flat').label, 'Maximum Runic Ward', 'label of a new key');
  const t = '10% increased Damage with Maces', b = { ownKeys: ['dmg_pct|with Maces', 'ward_flat'] };
  eq([eng.statsFromLine(t), eng.statsFromLine(t, b), eng.statsFromLine('+50 to maximum Runic Ward'), eng.statsFromLine('+50 to maximum Runic Ward', b)], [[], [{ key: 'dmg_pct|with Maces', value: 10, local: false }], [], [{ key: 'ward_flat', value: 50, local: false }]], 'keys the weights of a build add');
  eq([eng.statsFromLine('20% increased Attack Damage', { noAttack: true }), eng.statsFromLine('20% increased Attack Damage', {}).length], [[], 1], 'attack damage of a spell build');
  // a weight for "with Maces" counts for a build with a mace only
  const guide = (cls) => eng.enrichBuild({ id: 'x', missing: true, weaponClasses: { [cls]: 'weapon' }, weights: { 'dmg_pct|with Maces': 2, 'dmg_pct|with Hits against Rare and Unique Enemies': 1, ward_flat: 1 }, profile: { kind: 'attack', weapons: {}, defence: [] }, phases: [{ name: 'A', min: 1, max: 100, gems: [], gear: {} }] }, DATA).ownKeys;
  eq([guide('Two Hand Maces'), guide('Spears')], [['dmg_pct|with Maces', 'dmg_pct|with Hits against Rare and Unique Enemies', 'ward_flat'], ['dmg_pct|with Hits against Rare and Unique Enemies', 'ward_flat']], 'keys for a weapon the build does not hold do not count');
}

// ---------- 9. the lines of all profiles ----------
{
  const texts = new Map();
  for (const p of all) for (const g of Object.values(p.gear)) for (const x of [g].concat(g.alt || [])) for (const l of x.lines) for (const e of l.each || [l]) texts.set(e.text, (texts.get(e.text) || 0) + 1);
  const open = [...texts.keys()].filter((t) => !eng.lineStats(t.replace(/#/g, '10').replace(/^\+?10 to (?!10)/, '+10 to ')).length);
  ok(texts.size > 300 && open.length <= 5, 'line texts of the profiles without a key: 5 or fewer of ' + texts.size, open);
}
ok(gp.judge && I.PAGE_V === 3, 'stored guide pages are not read again');
console.log(passed + ' passed, ' + failed + ' failed. enrichBuild: ' + (ms / all.length).toFixed(2) + ' ms for each of ' + all.length + ' profiles');
process.exit(failed ? 1 : 0);
