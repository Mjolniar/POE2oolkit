'use strict';
// The worn items: record, slot states, guided capture and the rules for ordinary copies.
// Run: node scripts/test-character.js
// LOG at the end of the file is a short form of the item log of 2026-12-24 to 2026-12-28 (964 copies, one player).
const path = require('path');
const src = (f) => require(path.join(__dirname, '..', 'src', f));
const ch = src('character'), wc = src('wornCapture'), eng = src('engine'), gp = src('gearPlan');
let passed = 0, failed = 0;
const ok = (c, name) => { if (c) passed++; else { failed++; console.log('FAIL ' + name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + ': ' + JSON.stringify(a) + ' against ' + JSON.stringify(b));
const build = { weaponClasses: { 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' } };

// ---- item texts from short rows ----
const CLASS = ['Two Hand Swords', 'Tower Shields', 'Helmets', 'Body Armours', 'Gloves', 'Boots', 'Belts', 'Amulets', 'Rings', 'Charms', 'Life Flasks', 'Mana Flasks'];
const RARITY = { R: 'Rare', M: 'Magic', U: 'Unique', N: 'Normal' };
// o: { cls, rarity, name, base, ilvl, req, quality ('q20', 'l20', 'a34'), sockets, runes, own, charges, note, unid }
function text(o) {
  const L = ['Item Class: ' + o.cls, 'Rarity: ' + o.rarity, o.name];
  if (o.base) L.push(o.base);
  const type = { l: ' (Life Modifiers)', a: ' (Attack Modifiers)', q: '' }[(o.quality || '')[0]];
  if (o.quality) L.push('--------', 'Quality' + type + ': +' + o.quality.slice(1) + '% (augmented)');
  if (o.charges != null) L.push('--------', 'Lasts 3 Seconds', 'Consumes 20 of 40 Charges on use', 'Currently has ' + o.charges + ' Charges');
  if (o.req) L.push('--------', 'Requires: Level ' + o.req);
  if (o.sockets) L.push('--------', 'Sockets: ' + 'S '.repeat(o.sockets));
  L.push('--------', 'Item Level: ' + (o.ilvl || 80));
  if (o.runes) L.push('--------', '+' + o.runes + ' to Strength (rune)');
  if (o.unid) L.push('--------', 'Unidentified');
  else L.push('--------', '{ Unique Modifier }', '+' + (o.own || 1) + ' to maximum Life');
  if (o.note) L.push('--------', 'Note: ' + o.note);
  return L.join('\n');
}
const item = (o) => eng.parseItem(text(o));
const gear = (cls, name, more) => item(Object.assign({ cls, rarity: 'Rare', name, base: 'Base' }, more));
// The log rows: time since the row before in tenths of a second (base 36) | class digit, rarity, ? unidentified | name | base | item level |
// required level | quality | sockets | rune id | id of the own lines | charges | n when it has a sale note. "-" is a copy of anything else.
function readRows(rows) {
  const out = []; let at = LOG_START;
  for (const row of rows.split('\n')) {
    if (row === '-') { out.push({ at, text: 'Item Class: Stackable Currency\nRarity: Currency\nChaos Orb' }); continue; }
    const f = row.split('|'); at += parseInt(f[0], 36) * 100;
    const charm = parseInt(f[1][0], 36) >= 9;
    out.push({ at, text: text({ cls: CLASS[parseInt(f[1][0], 36)], rarity: RARITY[f[1][1]], unid: f[1][2] === '?', name: f[2], base: f[3], ilvl: +f[4], req: +f[5] || 0, quality: f[6] || '', sockets: +f[7] || 0, runes: f[8] ? +f[8] + 1 : 0, own: f[9] ? +f[9] + 1 : 0, charges: charm ? +f[10] || 0 : null, note: f[11] ? '~b/o 1 divine' : '' }) });
  }
  return out;
}
const names = (c) => { const e = ch.toEquipped(c); return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => x.name) : v.name])); };

function run() {
  // ---- replay of the whole log ----
  const entries = readRows(LOG);
  const r = wc.replay(entries, null, { build, level: 93 });
  eq(names(r.character), { weapon: 'Phoenix Sever', offhand: "Chernobog's Pillar", helmet: 'The Vertex', body: 'Sol Veil', gloves: 'Soul Caress', boots: 'Vortex Track', belt: 'Soul Snare', amulet: 'Rage Beads', ring: ['Honour Loop', 'Soul Knuckle'] }, 'replay: the worn set at the end of the log');
  const fl = ch.flasksOf(r.character);
  eq([fl.charms.map((x) => x.item.base).sort(), fl.life.base, fl.mana.base], [['Grounding Charm', 'Silver Charm', 'Thawing Charm'], 'Ultimate Life Flask', 'Ultimate Mana Flask'], 'replay: charms and flasks');
  const st = Object.fromEntries(ch.slotStates(r.character, build).map((s) => [s.slot, s.state]));
  ok(st.boots === 'likely' && st.amulet === 'likely' && st.body === 'sale' && ['weapon', 'offhand', 'helmet', 'gloves', 'belt', 'ring1', 'ring2', 'charm1', 'charm2', 'charm3', 'life', 'mana'].every((k) => st[k] === 'read'), 'replay: slot states ' + JSON.stringify(st));
  const swaps = r.events.filter((e) => e.rule === 'swap');
  eq(swaps.map((e) => e.changes.map((x) => x.text).join() + ' (' + e.proof + ')'), ['Weapon: Horror Beak to Phoenix Sever (the sale note is gone)', 'Amulet: Cataclysm Braid to Rage Beads (new with catalyst quality)', 'Boots: Pandemonium Spark to Vortex Track (quality 0% to 20%)'], 'replay: the swap rule fires 3 times');
  // passes: runs of pass events with under a minute between them
  const passes = [];
  for (const e of r.events.filter((x) => x.rule === 'pass')) { const p = passes[passes.length - 1]; if (p && e.at - p.end < 60000) { p.end = e.at; p.n = Math.max(p.n, e.saved.length); } else passes.push({ start: e.at, end: e.at, n: e.saved.length }); }
  eq(passes.map((p) => new Date(p.start).toISOString().slice(5, 16)), ['12-24T15:33', '12-24T16:09', '12-26T14:53', '12-26T21:45', '12-27T20:44', '12-27T20:59'], 'replay: the 6 passes of the log and no other');
  const changed = r.events.flatMap((e) => e.changes.map((x) => x.to));
  const worn = new Set(['Rage Claw', 'Rune Grip', 'Soul Caress', 'Behemoth Nail', 'Demon Knot', 'Demon Band', 'Wrath Nail', 'Honour Loop', 'Soul Knuckle', 'Wrath Hide', 'Sol Veil', 'The Vertex', 'Storm Beads', 'Cataclysm Braid', 'Rage Beads', 'Domination Dash', 'Pandemonium Spark', 'Vortex Track', 'Soul Snare', 'Horror Beak', 'Phoenix Sever', "Chernobog's Pillar", 'Tidebound Thawing Charm of the Verdant', 'The Black Cat', 'Natural Silver Charm of the Perpetual', 'Substantial Ultimate Life Flask of the Verdant', 'Turbid Ultimate Mana Flask of the Apprentice']);
  ok(changed.length === 27 && changed.every((n) => worn.has(n)), 'replay: ' + changed.length + ' changes, each to a worn item: ' + changed.filter((n) => !worn.has(n)).join());
  const at = (iso) => wc.replay(entries.filter((e) => e.at <= Date.parse(iso)), null, { build, level: 93 }).character;
  eq(names(at('2026-12-26T21:46:00Z')), { weapon: 'Horror Beak', offhand: "Chernobog's Pillar", helmet: 'The Vertex', body: 'Sol Veil', gloves: 'Rune Grip', boots: 'Pandemonium Spark', belt: 'Soul Snare', amulet: 'Storm Beads', ring: ['Wrath Nail', 'Soul Knuckle'] }, 'replay: the set of the gear capture of 2026-12-26');

  // ---- the first record: the log, then the older saved gear ----
  const older = { weapon: gear('Two Hand Swords', 'Horror Beak'), ring: [gear('Rings', 'Wrath Nail'), eng.parseItem(entries.find((e) => /\nSoul Knuckle\n/.test(e.text)).text)], quiver: gear('Quivers', 'Old Quiver') };
  const logText = entries.map((e) => '===== ' + new Date(e.at).toISOString() + ' | note =====\n' + e.text + '\n').join('\n');
  const fr = wc.firstRecord({ equipped: older, logText, build, level: 93 });
  eq(names(fr.character).ring, ['Honour Loop', 'Soul Knuckle'], 'first record: rings from the log');
  ok(fr.lines.includes('Weapon: Horror Beak to Phoenix Sever') && fr.lines.includes('Ring 1: Wrath Nail to Honour Loop') && !fr.lines.some((l) => /Soul Knuckle/.test(l)) && names(fr.character).quiver === 'Old Quiver' && !fr.character.changes.length, 'first record: lines for the changed slots, older gear in the slots the log does not show');
  const f0 = wc.firstRecord({ equipped: older, build });
  ok(names(f0.character).weapon === 'Horror Beak' && !f0.lines.length && ch.slotStates(f0.character, build).find((s) => s.slot === 'weapon').state === 'old', 'first record with no log: the older gear, marked old');
  const same = wc.readLog('===== 2026-12-27T20:59:45.486Z | a =====\nItem Class: Rings\nRarity: Rare\nA\n\n===== 2026-12-27T20:59:46.486Z | a | same text as the previous copy =====\n\n');
  ok(same.length === 2 && same[1].text === same[0].text && same[1].at - same[0].at === 1000, 'log: a repeated copy gets the text before it');
}

// ---- record ----
const T0 = Date.parse('2027-01-05T10:00:00Z');
const old = ch.fromEquipped({ weapon: gear('Two Hand Swords', 'A'), ring: [gear('Rings', 'R1'), gear('Rings', 'R2'), gear('Rings', 'R3')], body: null });
ok(old.slots.ring1.name === 'R1' && old.slots.ring2.name === 'R2' && old.slots.weapon.at === null && old.slots.weapon.source === 'saved' && !old.slots.body, 'migration: two ring places, no date');
eq(names(old), { weapon: 'A', ring: ['R1', 'R2'] }, 'the older shape comes back');
eq(names(ch.fromEquipped({ weapon: gear('Two Hand Swords', 'Z'), helmet: { name: 'Old Crown', raw: 'Item Class: Helmets' } }, old)), { weapon: 'A', helmet: 'Old Crown', ring: ['R1', 'R2'] }, 'migration over a record: free slots only, an item with an unreadable text is kept');
ok(JSON.parse(JSON.stringify(old)).slots.weapon.raw === old.slots.weapon.raw && names(JSON.parse(JSON.stringify(old))).weapon === 'A', 'the record survives saving as JSON');
eq(ch.slotsFor(build), ['weapon', 'offhand', 'helmet', 'body', 'gloves', 'boots', 'belt', 'amulet', 'ring1', 'ring2', 'charm1', 'charm2', 'charm3', 'life', 'mana'], '15 slots for this build');
ok(!ch.slotsFor({ weaponClasses: { Quarterstaves: 'weapon' } }).includes('offhand') && ch.slotsFor({ weaponClasses: { Bows: 'weapon', Quivers: 'quiver' } }).includes('quiver'), 'off-hand and quiver only when the build has them');
ok(ch.slotKind(gear('Quarterstaves', 'Q'), build) === null && ch.slotKind(gear('Charms', 'C'), build) === 'charm' && ch.slotKind(gear('Jewels', 'J'), build) === 'jewel', 'slot of an item');
const up = ch.setSlot(old, 'weapon', gear('Two Hand Swords', 'A', { quality: 'q20', runes: 5 }), { at: T0, source: 'refresh' });
ok(up.change === null && up.character.slots.weapon.at === T0 && ch.itemOf(up.character.slots.weapon).quality === 20 && ch.itemOf(old.slots.weapon).quality === 0, 'other runes and quality: the same item, no change entry, the older record is untouched');
const sw = ch.setSlot(up.character, 'weapon', gear('Two Hand Swords', 'B'), { at: T0 + 1000, source: 'button' });
ok(sw.change.from === 'A' && sw.change.to === 'B' && names(sw.character).weapon === 'B' && names(ch.undo(sw.character, 'weapon').character).weapon === 'A' && !ch.undo(sw.character, 'weapon').character.changes.length, 'a swap is listed and can be undone');
ok(ch.sameItem(item({ cls: 'Helmets', rarity: 'Unique', name: 'U', base: 'B', own: 4 }), item({ cls: 'Helmets', rarity: 'Unique', name: 'U', base: 'B', own: 4, quality: 'q20' })) && !ch.sameItem(item({ cls: 'Helmets', rarity: 'Unique', name: 'U', base: 'B', own: 4 }), item({ cls: 'Helmets', rarity: 'Unique', name: 'U', base: 'B', own: 5 })), 'two copies of one unique differ by their rolls');
const w = ch.wear(old, gear('Rings', 'R9'), build, T0);
ok(w.slot === 'ring1' && names(w.character).ring.join() === 'R9,R2', 'button: a ring takes the place seen longest ago');
ok(ch.wear(old, gear('Rings', 'R2'), build, T0).slot === 'ring2' && ch.wear(old, gear('Rings', 'R9'), build, T0, 'ring2').slot === 'ring2' && ch.wear(old, gear('Quarterstaves', 'Q'), build, T0).slot === null, 'button: the place that has the item, a named place, no place');
const aged = ch.setSlot(ch.setSlot(old, 'weapon', gear('Two Hand Swords', 'A'), { at: T0, source: 'pass' }).character, 'belt', gear('Belts', 'L'), { at: T0 - 4 * 86400000, source: 'pass' }).character;
const as = Object.fromEntries(ch.slotStates(aged, build).map((s) => [s.slot, s.state]));
ok(as.weapon === 'read' && as.belt === 'old' && as.ring1 === 'old' && as.boots === 'missing', 'states: read, 3 days older, no date, missing');
// attack rate minimum
ok(ch.settingsOf(null).weaponApsMin === 1.65 && ch.settingsOf(old, { settings: { weaponApsMin: 1.4 } }).weaponApsMin === 1.4, 'attack rate minimum: 1.65, or the figure of the build');
{ // the minimum of version 1.5 stays for a saved sword user
  const by = (cls, set) => { const c = ch.setSlot(ch.newCharacter(), 'weapon', gear(cls, 'A'), { at: T0, source: 'pass' }).character; return { character: set ? ch.setSetting(c, 'weaponApsMin', set) : c }; };
  const st = { players: [by('Two Hand Swords'), by('Two Hand Swords', '1.4'), by('Daggers'), {}] }, first = ch.keepApsMin(st), least = st.players.map((p) => p.character && p.character.settings.weaponApsMin);
  st.players[0] = by('Two Hand Swords');
  ok(first && least[0] === 1.65 && least[1] === 1.4 && least[2] === undefined && ch.keepApsMin(st) === false && st.players[0].character.settings.weaponApsMin === undefined, 'attack rate minimum: a saved Two Hand Sword user keeps 1.65, once');
}
const s1 = ch.setSetting(old, 'weaponApsMin', '1,5');
ok(ch.settingsOf(s1).weaponApsMin === 1.5 && ch.settingsOf(ch.setSetting(s1, 'weaponApsMin', '')).weaponApsMin === 1.65 && ch.settingsOf(ch.setSetting(s1, 'weaponApsMin', 99)).weaponApsMin === 1.65, 'attack rate minimum: typed value, blank and bad values go back to the default');

// two places of one kind
const mv = ch.wear(old, gear('Rings', 'R1'), build, T0, 'ring2');
ok(names(mv.character).ring.join() === 'R2,R1' && mv.character.changes.length === 2 && names(ch.undo(mv.character, 'ring1').character).ring.join() === 'R1,R2' && names(ch.undo(mv.character, 'ring2').character).ring.join() === 'R1,R2' && !ch.undo(mv.character, 'ring2').character.changes.length, 'button with a named place: a ring that is in the other place moves, one Undo restores both');
const one = ch.fromEquipped({ ring: [gear('Rings', 'R1')] }), m1 = ch.wear(one, gear('Rings', 'R1'), build, T0, 'ring2').character;
ok(!m1.slots.ring1 && m1.slots.ring2.name === 'R1' && ch.undo(m1, 'ring2').character.slots.ring1.name === 'R1' && !ch.undo(m1, 'ring2').character.slots.ring2, 'a ring that moved to an empty place, and its Undo');
const m2 = ch.wear(mv.character, gear('Rings', 'R7'), build, T0 + 1000, 'ring1').character;
ok(names(m2).ring.join() === 'R7,R1' && names(ch.undo(m2, 'ring2').character).ring.join() === 'R7,R2', 'Undo leaves the other place when it changed again since');
// one item copied with Alt and without
const both = (head, lines, own, tail) => { const adv = eng.parseItem(head.concat(lines, own.flatMap((l) => ['{ ' + l[0] + ' }', l[1]]), tail).join('\n')), pl = eng.parseItem(head.concat(lines, own.map((l) => l[1].replace(/\([^)]*\)/g, '')), tail).join('\n')); return [adv, pl]; };
const [ca, cp] = both(['Item Class: Charms', 'Rarity: Magic', 'Tidebound Thawing Charm of the Verdant', '--------', 'Lasts 3.50 Seconds', 'Consumes 20 of 40 Charges on use', 'Currently has 40 Charges'], ['--------', 'Requires: Level 28', '--------', 'Item Level: 38', '--------'], [['Prefix Modifier "Tidebound" (Tier: 1)', '35(31-35)% increased Duration'], ['Suffix Modifier "of the Verdant" (Tier: 4)', 'Recover 130(120-149) Life when Used']], []);
ok(ca.advanced && !cp.advanced && ch.sameItem(ca, cp) && ch.sameItem(cp, ca), 'a magic item copied with Alt and without is one item');
const [ua, up1] = both(['Item Class: Tower Shields', 'Rarity: Unique', "Chernobog's Pillar", 'Blacksteel Tower Shield'], ['--------', 'Item Level: 80', '--------'], [['Unique Modifier', '148(120-160)% increased Armour'], ['Unique Modifier', '+25(20-30)% to Fire Resistance']], ['--------', 'Fire dances with those who doubt']);
ok(ch.sameItem(ua, up1) && !ch.sameItem(ua, eng.parseItem(up1.raw.replace('25%', '24%'))), 'a unique item copied with Alt and without is one item, other rolls are another item');

// ---- rules ----
const charm0 = (n, c) => item({ cls: 'Charms', rarity: 'Magic', name: n, charges: c, own: n.charCodeAt(0) });
const base = ['Two Hand Swords', 'Helmets', 'Body Armours', 'Gloves', 'Boots', 'Belts', 'Amulets'];
const full = (() => { let c = ch.newCharacter(); base.forEach((k, i) => { c = ch.setSlot(c, ch.slotKind(gear(k, 'W' + i), build), gear(k, 'W' + i), { at: T0, source: 'capture' }).character; }); c = ch.setSlot(c, 'ring1', gear('Rings', 'RA'), { at: T0, source: 'capture' }).character; return ch.setSlot(c, 'ring2', gear('Rings', 'RB'), { at: T0, source: 'capture' }).character; })();
// copies: [item, seconds after the one before, point]
const play = (c, list, more) => { let track = wc.newTrack(), now = T0 + 3600000, last = null; const all = []; for (const [it, dt, point] of list) { now += (dt == null ? 3 : dt) * 1000; last = wc.onItem(track, c, it, Object.assign({ now, build, level: 93, point }, more)); track = last.track; c = last.character; all.push(last); } return { c, last, all }; };
let p = play(full, [[gear('Boots', 'New')]]);
ok(p.last.rule === null && p.last.ask === true && names(p.c).boots === 'W4', 'a single copy of another item is not worn: the card asks');
p = play(full, [[gear('Boots', 'W4', { quality: 'q20' })]]);
ok(p.last.rule === 'refresh' && !p.last.changes.length && p.c.slots.boots.source === 'capture' && p.c.slots.boots.at > T0 && ch.itemOf(p.c.slots.boots).quality === 20, 'the worn item copied again updates its text and time');
p = play(full, [[gear('Boots', 'W4', { note: '~b/o 1 divine' })]]);
ok(p.last.rule === 'note' && ch.slotStates(p.c, build).find((s) => s.slot === 'boots').state === 'sale' && names(p.c).boots === 'W4', 'the worn item with a sale note stays and is marked');
ok(!play(p.c, [[gear('Boots', 'W4')]]).c.slots.boots.sale, 'seen again without the note: the mark is gone');
p = play(full, [[gear('Boots', 'N4')], [gear('Gloves', 'N3')], [gear('Body Armours', 'N2')], [gear('Helmets', 'N1')], [gear('Belts', 'N5')], [gear('Amulets', 'N6')]]);
ok(!p.all.some((x) => x.rule), '6 kinds of slot with no worn item: no pass');
const fresh = (known) => play(full, base.map((k, i) => [gear(k, i < known ? 'W' + i : 'N' + i)]));
ok(!fresh(0).all.some((x) => x.rule) && fresh(1).last.rule === 'pass', 'a full record: 7 kinds need one worn item among them');
p = play(full, [[gear('Boots', 'N4')], [gear('Gloves', 'N3')], [gear('Body Armours', 'W2')], [gear('Helmets', 'W1')], [gear('Belts', 'N5')]]);
ok(p.last.rule === 'pass' && names(p.c).boots === 'N4' && names(p.c).gloves === 'N3' && names(p.c).belt === 'N5' && p.last.changes.length === 3, '5 kinds with 2 worn items: a pass, the new pieces are saved');
p = play(full, [[gear('Boots', 'N4')], [gear('Gloves', 'N3')], [gear('Body Armours', 'W2'), 13], [gear('Helmets', 'W1')], [gear('Belts', 'N5')]]);
ok(!p.all.some((x) => x.rule === 'pass'), 'a gap of 13 seconds ends the run');
p = play(full, [[gear('Boots', 'N4')], [gear('Gloves', 'N3')], [gear('Gloves', 'N33')], [gear('Body Armours', 'W2')], [gear('Helmets', 'W1')], [gear('Belts', 'N5')]]);
ok(!p.all.some((x) => x.rule === 'pass'), 'two items for one slot end the run');
p = play(full, [[gear('Boots', 'N4')], [gear('Gloves', 'N3', { note: '~b/o 1 divine' })], [gear('Body Armours', 'W2')], [gear('Helmets', 'W1')], [gear('Belts', 'N5')], [gear('Amulets', 'W6')]]);
ok(!p.all.some((x) => x.rule === 'pass'), 'an item with a sale note ends the run');
const sweep = (rings) => base.map((k, i) => [gear(k, 'W' + i)]).concat(rings.map((n) => [gear('Rings', n)]));
ok(names(play(full, sweep(['RC', 'RA'])).c).ring.join() === 'RA,RC', 'pass: a ring that is known keeps its place, the new one takes the other');
ok(names(play(full, sweep(['RC'])).c).ring.join() === 'RA,RB', 'pass: one new ring alone has no known place');
ok(names(play(ch.newCharacter(), base.slice(0, 6).map((k, i) => [gear(k, 'W' + i)])).c).weapon === undefined && names(play(ch.newCharacter(), base.map((k, i) => [gear(k, 'W' + i)])).c).weapon === 'W0', 'with nothing saved a pass needs 7 kinds');
// swap
p = play(full, [[gear('Boots', 'S', { note: '~b/o 1 divine' })], [gear('Boots', 'W4')], [gear('Boots', 'S'), 40]]);
ok(p.last.rule === 'swap' && names(p.c).boots === 'S' && p.c.slots.boots.sure === false && p.last.changes[0].text === 'Boots: W4 to S', 'swap: bought and compared');
ok(play(p.c, [[gear('Boots', 'S')]]).c.slots.boots.sure === false && play(p.c, sweep([]).map((x) => (/Boots/.test(x[0].itemClass) ? [gear('Boots', 'S')] : x))).c.slots.boots.sure === true, 'a likely item stays likely when copied alone, a pass makes it sure');
p = play(full, [[gear('Boots', 'S', { note: '~b/o 1 divine' })], [gear('Boots', 'S'), 40], [gear('Boots', 'W4'), 70]]);
ok(names(p.c).boots === 'W4', 'bought, not compared within a minute: no swap');
p = play(full, [[gear('Boots', 'S')], [gear('Boots', 'W4')], [gear('Boots', 'S'), 40]]);
ok(names(p.c).boots === 'W4' && p.last.ask, 'compared, not bought or improved: no swap');
p = play(full, [[gear('Rings', 'S', { note: '~b/o 1 divine' })], [gear('Rings', 'RA')], [gear('Rings', 'S')]]);
ok(names(p.c).ring.join() === 'RA,RB' && p.last.ask, 'swap rule: rings are left out, the place is not known');
ok(play(full, [[gear('Boots', 'L', { req: 96 })]]).last.ask === false && !play(full, [[gear('Boots', 'S', { note: '~b/o 1 divine', req: 96 })], [gear('Boots', 'W4')], [gear('Boots', 'S', { req: 96 })]]).all.some((x) => x.rule === 'swap'), 'an item over the character level is not worn');
// items for sale
p = play(full, [[gear('Boots', 'S')], [gear('Boots', 'S', { note: '~b/o 1 divine' }), 600], [gear('Boots', 'W4'), 600], [gear('Boots', 'S'), 20], [gear('Boots', 'W4'), 5]]);
ok(names(p.c).boots === 'W4' && p.all[3].ask && !p.all.some((x) => x.rule === 'swap'), 'swap rule: an item seen before it had a sale note is the user\'s own item for sale');
p = play(full, [[gear('Boots', 'S', { note: '~b/o 1 divine' })], [gear('Boots', 'W4'), 3600], [gear('Boots', 'S'), 20]]);
ok(names(p.c).boots === 'W4' && p.last.ask, 'swap rule: over 30 minutes with a sale note is an item for sale');
p = play(full, [[gear('Boots', 'S', { note: '~b/o 1 divine' })], [gear('Boots', 'S'), 20], [gear('Boots', 'W4'), 5]]);
ok(names(p.c).boots === 'W4' && p.last.rule === 'refresh', 'swap rule: the worn item copied after the bought one is still worn');
p = play(full, [[gear('Boots', 'S')], [gear('Boots', 'W4')], [gear('Boots', 'S', { quality: 'q20' }), 20]]);
ok(names(p.c).boots === 'S', 'swap rule: improved and compared');
p = play(p.c, [[gear('Boots', 'S', { quality: 'q20', note: '~b/o 1 divine' }), 600]]);
ok(names(p.c).boots === 'W4' && p.last.rule === 'note' && p.last.changes[0].text === 'Boots: S to W4', 'a likely item seen with a sale note goes out, the item before it comes back');
// Undo and the button hold
const undone = (list, act) => { let track = wc.newTrack(), c = full, now = T0 + 3600000, last = null; for (const it of list) { now += 5000; if (it === 0) { c = act(c, now); continue; } last = wc.onItem(track, c, it, { now, build, level: 93 }); track = last.track; c = last.character; } return { c, last }; };
const swapList = [gear('Boots', 'S'), gear('Boots', 'W4'), gear('Boots', 'S', { quality: 'q20' }), 0, gear('Boots', 'W4'), gear('Boots', 'S', { quality: 'q20' }), gear('Boots', 'W4')];
p = undone(swapList, (c) => ch.undo(c, 'boots').character);
ok(names(p.c).boots === 'W4' && p.last.rule === 'refresh' && !p.c.changes.some((x) => x.to === 'S'), 'Undo of a swap holds when the worn item is copied again within a minute');
p = undone(swapList, (c, now) => ch.wear(c, gear('Boots', 'W4'), build, now).character);
ok(names(p.c).boots === 'W4' && p.last.rule === 'refresh', 'the button holds against the swap rule');
p = undone(swapList.concat(gear('Boots', 'S', { quality: 'q20', runes: 3 })), (c) => ch.undo(c, 'boots').character);
ok(names(p.c).boots === 'S', 'an item improved again after the Undo counts again');
p = undone([gear('Boots', 'N4'), gear('Gloves', 'W3'), gear('Body Armours', 'W2'), gear('Helmets', 'W1'), gear('Belts', 'W5'), 0, gear('Amulets', 'W6'), gear('Two Hand Swords', 'W0')], (c, now) => { ok(names(c).boots === 'N4', 'a pass saved the new boots'); return ch.undo(c, 'boots', now).character; });
ok(names(p.c).boots === 'W4' && p.last.rule === 'pass', 'Undo of a pass holds while the pass goes on');
// after a pass
p = play(full, sweep(['RA', 'RB']).concat([[gear('Gloves', 'N3'), 5]]));
ok(names(p.c).gloves === 'W3' && p.last.ask && !p.last.changes.length, 'another pair of gloves right after a pass is not worn: the card asks');
p = play(full, sweep(['RA', 'RB', 'RC']).concat([[gear('Boots', 'N4')], [gear('Helmets', 'N1')], [gear('Belts', 'N5')], [gear('Amulets', 'N6')], [gear('Body Armours', 'N2')], [gear('Gloves', 'N3')]]));
eq(names(p.c), names(full), 'a second set right after a pass changes nothing');
p = play(full, [[gear('Boots', 'N4')]].concat(sweep([]).slice(0, 4), sweep([]).slice(5), sweep([]).slice(4, 5)));
ok(p.all.some((x) => x.changes.some((y) => y.to === 'N4')) && names(p.c).boots === 'W4', 'other boots copied right before a pass: the worn boots come back when they are copied');
p = play(full, [[charm0('A', 0)], [charm0('B', 0)], [item({ cls: 'Life Flasks', rarity: 'Magic', name: 'F', charges: 0 })], [item({ cls: 'Mana Flasks', rarity: 'Magic', name: 'G', charges: 0 })], [gear('Gloves', 'W3')], [gear('Helmets', 'W1')], [gear('Boots', 'N4')], [gear('Belts', 'N5')]]);
ok(!p.all.some((x) => x.rule === 'pass') && names(p.c).boots === 'W4', 'charms and flasks do not count for a pass');
p = play(ch.setSlot(ch.setSlot(ch.setSlot(ch.setSlot(ch.setSlot(ch.newCharacter(), 'charm1', charm0('A', 9), { at: T0 }).character, 'charm2', charm0('B', 9), { at: T0 }).character, 'life', item({ cls: 'Life Flasks', rarity: 'Magic', name: 'F', charges: 9 }), { at: T0 }).character, 'gloves', gear('Gloves', 'W3'), { at: T0 }).character, 'helmet', gear('Helmets', 'W1'), { at: T0 }).character, base.slice(0, 5).map((k, i) => [gear(k, i === 1 || i === 3 ? 'W' + i : 'N' + i)]));
ok(p.last.rule === 'pass', 'two known gear pieces and three new ones: a pass');
const b3 = { weaponClasses: { 'Two Hand Swords': 'weapon', 'One Hand Swords': 'weapon3' } };
p = play(full, sweep([]).concat([[gear('One Hand Swords', 'O')]]), { build: b3 });
ok(!p.c.slots.weapon3 && p.last.ask, 'a pass does not save a new weapon of set 3');
// charms and flasks
const charm = (n, c) => item({ cls: 'Charms', rarity: 'Magic', name: n, charges: c, own: n.charCodeAt(0) });
p = play(full, [[charm('A', 0)], [charm('B', 20)], [charm('C', 40)], [charm('D', 5)]]);
ok(p.all[0].rule === null && p.all[0].ask && p.all[1].rule === 'charges' && ch.flasksOf(p.c).charms.map((x) => x.item.name).join('') === 'BCD', 'a charm with charges is worn, one with none is asked about');
p = play(p.c, [[charm('B', 40), 600], [charm('C', 40)], [charm('E', 40)]]);
ok(ch.flasksOf(p.c).charms.map((x) => x.item.name).join('') === 'BCE', 'a fourth charm takes the place not seen in the last minute');
ok(play(full, [[item({ cls: 'Life Flasks', rarity: 'Magic', name: 'F', charges: 10 })]]).c.slots.life.name === 'F', 'life flask with charges');
p = play(full, [[charm('A', 20)], [charm('B', 20)], [charm('C', 40)], [charm('D', 5), 30]]);
ok(ch.flasksOf(p.c).charms.map((x) => x.item.name).join('') === 'ABC' && p.last.rule === null && p.last.ask, 'a fourth charm within a minute of the three: the card asks for it');

// ---- pointer ----
const win = { x: 0, y: 0, width: 3840, height: 2160 };
const pt = (x, y) => wc.pointOf({ x, y }, win);
ok(pt(3400, 540).x === +(440 / 2160).toFixed(4) && pt(3400, 540).y === 0.25 && wc.pointOf({ x: 10, y: 3000 }, win) === null && wc.pointOf(null, win) === null, 'pointer position from the right edge, in window heights');
const pf = Object.assign({}, full, { points: { ring1: pt(3300, 600), ring2: pt(3700, 600), boots: pt(3700, 900) } });
p = play(pf, [[gear('Rings', 'RC'), 3, pt(3690, 610)]]);
ok(p.last.rule === 'pointer' && names(p.c).ring.join() === 'RA,RC', 'pointer on the second ring');
ok(play(pf, [[gear('Rings', 'RC'), 3, pt(800, 610)]]).last.rule === null && play(pf, [[gear('Belts', 'BB'), 3, pt(3690, 610)]]).last.rule === null, 'pointer in the stash, or an item of another class: no match');
p = play(pf, [[gear('Rings', 'RA'), 3, pt(3700, 600)]]);
ok(names(p.c).ring.join() === 'RB,RA' && names(ch.undo(p.c, 'ring2').character).ring.join() === 'RA,RB', 'a ring that moved to the other place: the two change places, one Undo restores both');
const cf = Object.assign({}, play(full, [[charm('A', 20)], [charm('B', 20)], [charm('C', 40)]]).c, { points: { charm1: pt(3300, 1000), charm2: pt(3400, 1000), charm3: pt(3500, 1000) } });
p = play(cf, [[charm('D', 5), 3, pt(3400, 1000)]]);
ok(p.last.rule === 'pointer' && ch.flasksOf(p.c).charms.map((x) => x.item.name).join('') === 'ADC', 'a charm takes the place the pointer was on');
const places = { boots: pt(3700, 900), gloves: pt(3300, 900) };
p = play(Object.assign({}, full, { points: places }), [[gear('Gloves', 'W3'), 3, pt(3300, 900)], [gear('Boots', 'N4'), 3, pt(800, 600)], [gear('Body Armours', 'W2'), 3, pt(3500, 700)], [gear('Helmets', 'W1'), 3, pt(3500, 300)], [gear('Belts', 'W5'), 3, pt(3500, 900)], [gear('Amulets', 'W6'), 3, pt(3650, 500)]]);
ok(p.last.rule === 'pass' && names(p.c).boots === 'W4', 'a pass leaves out a copy with the pointer off the slot places');

// ---- guided capture ----
let cap = wc.newCapture(build, T0), c = ch.fromEquipped({ weapon: gear('Two Hand Swords', 'Old'), ring: [gear('Rings', 'RA')] }), out;
ok(wc.captureView(cap, c).next === 'weapon' && wc.captureView(cap, c).of === 15 && wc.captureView(cap, c).slots[1].state === 'open', 'capture: starts at the weapon, 15 slots');
const copy = (it, point) => { out = wc.onCopy(cap, c, it, { now: (cap.last += 1000), build, point }); cap = out.cap; c = out.character; return out; };
copy(gear('Two Hand Swords', 'New'), pt(3300, 500));
ok(out.saved === 'weapon' && out.message === 'Weapon: New. 1 of 15. Next: off-hand.' && out.change.from === 'Old' && c.points.weapon.y === pt(3300, 500).y && c.slots.weapon.source === 'capture', 'capture: ' + out.message);
ok(copy(gear('Quarterstaves', 'Q')).saved === null && out.message === 'Q (Quarterstaves): no slot in this build. Not saved. Next: off-hand.', 'capture: an item with no slot: ' + out.message);
ok(copy(gear('Tower Shields', 'T', { note: '~b/o 1 divine' })).saved === null && out.message === 'T is in a sale tab. Not saved.', 'capture: sale note');
ok(copy(gear('Tower Shields', 'T', { unid: true })).saved === null, 'capture: unidentified');
copy(gear('Rings', 'RA')); copy(gear('Rings', 'RN'));
ok(names(c).ring.join() === 'RA,RN' && copy(gear('Rings', 'RX')).saved === null && names(c).ring.join() === 'RA,RN' && /^All rings are read\./.test(out.message), 'capture: a third ring is not saved');
cap = wc.rereadSlot(cap, 'ring2'); copy(gear('Rings', 'RX'));
ok(names(c).ring.join() === 'RA,RX', 'capture: a slot removed from the list is read again');
copy(gear('Two Hand Swords', 'Newer'));
ok(out.saved === null && names(c).weapon === 'New', 'capture: a second weapon does not replace the first');
for (const k of ['Tower Shields', 'Helmets', 'Body Armours', 'Gloves', 'Boots', 'Belts', 'Amulets']) copy(gear(k, 'X' + k));
ok(out.done === false && wc.captureView(cap, c).complete === true && wc.captureView(cap, c).next === 'charm1', 'capture: charms and flasks are optional');
cap = wc.skipSlot(cap, 'charm1');
ok(wc.captureView(cap, c).next === 'charm2' && copy(charm('A', 0)).saved === 'charm1', 'capture: skipped slot, and a charm read after all takes it');
const end = wc.endCapture(cap, c, T0 + 99000);
ok(end.character.capturedAt === T0 + 99000 && end.lines.join('|') === '11 saved, 4 open.', 'capture: its end says how many places were read: ' + end.lines.join(' | '));
const nil = wc.endCapture(wc.newCapture(build, T0), c, T0);
ok(nil.character.capturedAt === null && nil.lines.join('|') === 'Nothing saved.', 'capture stopped with nothing read: no time is saved');
ok(gp.gearTotals(ch.toEquipped(c)).count === 10, 'the older readers get 10 pieces');

const LOG_START = 1797970692920;
const LOG = `-
l7cs|4U|Treefingers|Riveted Mitts|82|30|q20|1|0|0
4s|8R|Chimeric Knot|Topaz Ring|81|46||||||n
2g|8R|Chimeric Knot|Topaz Ring|81|46||||||n
4l|8R|Chimeric Knot|Topaz Ring|81|46
5z|8R|Beast Hold|Amethyst Ring|81|52
2j|8R|Honour Circle|Gold Ring|81|60
3m|8R|Brimstone Knot|Amethyst Ring|82|60
26|8R|Tempest Eye|Amethyst Ring|80|44
2i|8R|Damnation Band|Prismatic Ring|81|35
l|8R|Rune Grasp|Sapphire Ring|81|36
1n|8R|Rune Grasp|Sapphire Ring|81|36
35|8R|Rune Grasp|Sapphire Ring|81|36
14|8R|Pandemonium Twirl|Sapphire Ring|82|52
3n|8R|Wrath Knot|Amethyst Ring|80|63
2m|8R|Beast Hold|Amethyst Ring|81|52
2l|8R|Dire Nail|Pearl Ring|81|59
36|8R|Empyrean Whorl|Pearl Ring|82|59
3p|8R|Armageddon Whorl|Pearl Ring|77|59
-
25l|7R|Hypnotic Idol|Lunar Amulet|81|43
57|7R|Blight Beads|Lunar Amulet|81|48
-
bb|0R|Plague Saw|Balanced Longsword|80|79||2
-
fz|7R|Rage Heart|Solar Amulet|81|63
5r|7R|Victory Torc|Azure Amulet|80|56
68|7R|Honour Choker|Stellar Amulet|80|36
9k|8R|Oblivion Finger|Lazuli Ring|81|52
3d|8R|Oblivion Finger|Lazuli Ring|81|52
-
gq|1R|Loath Refuge|Blacksteel Tower Shield|81|61
-
cl|0R|Honour Hunger|Greatsword|79|73
4m|5R|Carrion Sole|Bound Sandals|80|65
70|8R|Rage Whorl|Ruby Ring|53|30
52|7R|Morbid Beads|Azure Amulet|82|65
50|0R|Wrath Thirst|Khanda|77|77|q20|2|1
6l|7R|Morbid Beads|Azure Amulet|82|65
52|2R|Plague Dome|Champion Helm|80|75|q20|1|0
40|5R|Dread March|Warlock Leggings|76|75
43|5R|Golem Road|Bold Sabatons|67|61|q20|1|2
ea|8R|Rage Whorl|Ruby Ring|53|30
-
2dj|3U|Pariah's Embrace|Cloaked Mail|79|26||||1
-
1bf|0R|Apocalypse Razor|Balanced Longsword|80|79
5i|5U|Birth of Fury|Stone Greaves|79|33||||2
kzb|0R?|Greatsword||81|0
74|0R?|Greatsword||81|0
q|0R|Beast Stinger|Greatsword|81|73
2j|0R|Beast Stinger|Greatsword|81|73
-
3x|6R|Behemoth Snare|Plate Belt|81|64
oae|6R|Tempest Leash|Heavy Belt|80|50
-
qml|0R|Empyrean Fang|Tyrant Blade|80|78
k|6N|Utility Belt||80|55||||3
-
33r|0R|Glyph Saw|Tyrant Blade|80|78
11|6U|Birthright Buckle|Wide Belt|81|14||||4
v|8M|Freezing Amethyst Ring|Amethyst Ring|82|36||||5
y|8R|Pain Finger|Amethyst Ring|80|29
5n6|3U|Foxshade|Quilted Vest|81|30||2|3|6
-
10|5R|Loath Slippers|Drakeskin Boots|81|80||1|4
3l|7R|Honour Locket|Azure Amulet|81|63
17|7R|Dusk Braid|Amber Amulet|81|36
x|7R|Honour Locket|Azure Amulet|81|63
4k|5R|Loath Slippers|Drakeskin Boots|81|80||1|4
1y|5R|Golem Road|Bold Sabatons|67|61|q20|1|2|||n
z|5R|Golem Road|Bold Sabatons|67|61|q20|1|2|||n
2l|2R|Plague Dome|Champion Helm|80|75|q20|1|0|||n
14|5R|Carrion Sole|Bound Sandals|80|65||||||n
v|5R|Golem Road|Bold Sabatons|67|61|q20|1|2|||n
-
cp|8R|Armageddon Whorl|Pearl Ring|77|59||||||n
2a|8R|Empyrean Whorl|Pearl Ring|82|59||||||n
1w|8R|Oblivion Finger|Lazuli Ring|81|52||||||n
1a|8R|Pandemonium Twirl|Sapphire Ring|82|52||||||n
-
45s|4U|Dreadfist|Bolstered Mitts|82|30||1|2|7
1w|0R|Demon Impaler|Ancestral Sword|82|76
m|0R|Skull Sever|Balanced Longsword|81|79
9p|7M|Mirage's Solar Amulet|Solar Amulet|82|61||||8
-
4l6|0R|Blood Hunger|Greatsword|81|73
3fa|7R|Fate Heart|Lunar Amulet|82|59
t|8M|Prismatic Ring of the Hearth|Prismatic Ring|82|35||||9
k|8R|Ghoul Band|Amethyst Ring|82|46
e|3U|Enfolding Dawn|Pilgrim Vestments|81|0||||10
3a|3U|Briskwrap|Rhoahide Coat|80|22||1||11
-
2l|0R|Dread Razor|Khanda|81|77||2
2nh|2R|Pandemonium Dome|Imperial Greathelm|80|80
1g8|0R|Damnation Slicer|Balanced Longsword|81|79||2
-
33|3U|Necromantle|Bone Raiment|82|30||2|5|12
2x|5U|The Knight-errant|Mail Sabatons|81|6||||13
3o|8R|Bramble Turn|Amethyst Ring|82|44
-
3n9|0R|Brimstone Saw|Balanced Longsword|81|79
18|4U|Kitoko's Current|Jewelled Gloves|80|26||||14
2p|9U|Sanguis Heroum|Staunching Charm|80|18||||15|0
25|9U|Sanguis Heroum|Staunching Charm|80|18||||15|0
28|9U|Sanguis Heroum|Staunching Charm|80|18||||15|0
4vz|7R|Soul Braid|Azure Amulet|79|40
2s|6R|Behemoth Twine|Wide Belt|79|59
-
2dp|4U|Kitoko's Current|Jewelled Gloves|80|26||||16
2w|8R|Hate Grasp|Topaz Ring|81|60
-
bg1|3R|Spirit Shelter|Zenith Vestments|79|73
2n|6M|Regenerating Long Belt of the Leviathan|Long Belt|81|60||||17
9jt|7R|Apocalypse Idol|Amber Amulet|81|61
3t|1U|Doomgate|Braced Tower Shield|81|12||||18
k|3U|The Biting Gale|Full Plate|81|33||||19
-
10|5U|Shankgonne|Covered Sabatons|81|45|q12|1|6|20
-
3p|8R|Oblivion Knot|Amethyst Ring|81|56
2i|6U|Soul Tether|Long Belt|81|20||||21
2ti|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
4t|0R|Hypnotic Stinger|Holy Longsword|80|75|q20|2|8
-
45h|8R|Hypnotic Knuckle|Unset Ring|81|56
1f|8R|Storm Nail|Ruby Ring|80|48
-
b3|3U|Necromantle|Bone Raiment|81|30||2|9|22
11|3U|The Black Doubt|Hexer's Robe|80|11||||23
f|3U|Enfolding Dawn|Pilgrim Vestments|80|0||1||24
2ak|5U|Thunderstep|Studded Boots|81|30||1|10|25
25|2U|Black Sun Crest|Wrapped Greathelm|81|30||1|11|26
-
1zm|8R|Carrion Hold|Iron Ring|81|59
3r|7R|Cataclysm Collar|Gold Amulet|81|60
7b|7R|Cataclysm Collar|Gold Amulet|81|60
2xf|2U|Erian's Cobble|Guarded Helm|39|11||1||27
-
e8v|8R|Grim Grasp|Pearl Ring|81|56
-
50l|0R|Hate Impaler|Dread Longsword|81|61
z|0R|Corruption Needle|Greatsword|80|73
29|3R|Sorrow Salvation|Arcane Raiment|79|67
-
6z|8R|Dragon Hold|Amethyst Ring|81|60
4a|6N|Utility Belt||80|55||||3
1f|8R|Dragon Hold|Amethyst Ring|81|60
4re|3R|Grim Carapace|Conjurer Mantle|81|70||2
30|2U|The Smiling Knight|Cowled Helm|81|30||1|4|28
-
1z4|8R|Carrion Knuckle|Ruby Ring|81|43
3og|0R|Behemoth Slicer|Greatsword|79|73
-
2iz|8R|Soul Circle|Emerald Ring|81|60
j3|7R|Cataclysm Collar|Gold Amulet|81|60||||||n
30|7R|Cataclysm Collar|Gold Amulet|81|60||||||n
-
2dx|9U|Valako's Roar|Topaz Charm|79|5||||29|0
h|7U|Ungil's Harmony|Azure Amulet|79|25||||30
-
qh|5M|Wanderer Shoes of the Lightning|Wanderer Shoes|79|65||||31
12|6N|Heavy Belt||79|50||||3
11|4U|Doedre's Tenure|Stitched Gloves|81|30||1|12|32
8l|8R|Torment Grip|Unset Ring|81|63
1l|7R|Agony Charm|Bloodstone Amulet|81|60
-
3c1|7U|Bonemeld|Gold Amulet|81|45||||33
-
3du|2U|Decree of Acuity|Ancient Visor|81|65||||34
3x|2U|Wings of Caelyn|Rusted Greathelm|81|0||||35
4r|6R|Gloom Twine|Long Belt|81|64
1i|7R|Horror Gorget|Stellar Amulet|80|60
1b|8R|Storm Knot|Unset Ring|81|44
33y|3R|Wrath Hide|Runeforged Dastard Armour|65|65|q20|2|13
1f|2U|The Vertex|Tribal Mask|79|33||1|2|36
2n|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
6ehs|8R|Demon Knot|Amethyst Ring|81|52
10|8R|Behemoth Nail|Sapphire Ring|73|52
f3|7N|Twisted Amulet||79|0||||3
31|7N|Twisted Amulet||79|0||||3
6z|7N|Twisted Amulet||79|0||||3
-
74|0R|Dragon Hunger|Ancestral Sword|81|76
p|0R|Viper Stinger|Balanced Longsword|81|79||1
5e|7R|Agony Choker|Bloodstone Amulet|81|63
3d|7R|Agony Choker|Bloodstone Amulet|81|63
2m|8R|Brood Loop|Gold Ring|81|60
2g|8R|Armageddon Finger|Sapphire Ring|81|60
1x|8R|Armageddon Finger|Sapphire Ring|81|60
w6|4R|Rage Claw|Runeforged Opulent Gloves|71|70|q20|1|0
1b|8R|Behemoth Nail|Sapphire Ring|73|52
u|3R|Wrath Hide|Runeforged Dastard Armour|65|65|q20|2|13
r|2U|The Vertex|Tribal Mask|79|33||1|2|36
p|7R|Storm Beads|Stellar Amulet|58|48
n|8R|Demon Knot|Amethyst Ring|81|52
n|5R|Domination Dash|Fortress Sabatons|76|75|q20|1|4
u|6R|Soul Snare|Wide Belt|81|64
ezi|8R|Torment Coil|Prismatic Ring|81|63
19|0R|Chimeric Beak|Holy Longsword|80|75
o|3R|Rapture Keep|Soldier Cuirass|79|65
1fu|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
n|4R|Rune Grip|Utility Wraps|64|61||1|4
s|8R|Behemoth Nail|Sapphire Ring|73|52
m|3R|Wrath Hide|Runeforged Dastard Armour|65|65|q20|2|13
q|2U|The Vertex|Tribal Mask|79|33||1|2|36
o|7R|Storm Beads|Stellar Amulet|58|48
m|8R|Demon Band|Sapphire Ring|81|52
j|5R|Domination Dash|Fortress Sabatons|76|75|q20|1|4
i|6R|Soul Snare|Wide Belt|81|64
j|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
i|5R|Domination Dash|Fortress Sabatons|76|75|q20|1|4
5y|4R|Rage Claw|Runeforged Opulent Gloves|71|70|q20|1|0
15r|9U|Sanguis Heroum|Staunching Charm|80|18||||15|0
id|9M|Tidebound Thawing Charm of the Verdant|Thawing Charm|38|28||||38|40
35|9U|The Black Cat|Grounding Charm|79|32||||39|0
70|9M|Natural Silver Charm of the Perpetual|Silver Charm|72|53||||40|20
dz|8R|Demon Knot|Amethyst Ring|81|52
1v|4R|Rage Claw|Runeforged Opulent Gloves|71|70|q20|1|0
2f|5R|Golem Road|Bold Sabatons|67|61|q20|1|2|||n
25|5R|Loath Slippers|Drakeskin Boots|81|80||1|4|||n
39|8R|Corruption Circle|Emerald Ring|81|52
-
9zt|3U|Soul Mantle|Sacrificial Mantle|80|36||1||41
5x|8R|Blight Eye|Topaz Ring|81|60
-
zas|3R|Havoc Mantle|Wolfskin Mantle|82|65
11|0U|Hiltless|Arced Blade|82|27||||42
3y|8R|Armageddon Whorl|Amethyst Ring|80|48
4w|6R|Armageddon Harness|Fine Belt|81|64
27|5R|Vengeance Stride|Tasalian Greaves|81|80
3c|8R|Beast Nail|Unset Ring|82|60
-
8xw|2U|Crown of Thorns|Twig Circlet|80|30||1|4|43
40|8R|Fate Turn|Amethyst Ring|80|59
4tx|7R|Carrion Heart|Amber Amulet|80|52
6pj|8R|Cataclysm Twirl|Topaz Ring|82|60
1i|3U|Bristleboar|Leather Vest|82|30||2|14|44
v|8M|Prismatic Ring of Bliss|Prismatic Ring|82|35||||45
l|7R|Carrion Idol|Amber Amulet|82|40
db|8R|Gloom Eye|Prismatic Ring|82|54
3w|8R|Gloom Eye|Prismatic Ring|82|54
1n|7N|Distorted Amulet||80|0||||3
4v|8R|Oblivion Nail|Unset Ring|82|44
-
2i1|0R|Onslaught Hunger|Dread Longsword|80|61
-
1t|2U|Crown of Thorns|Twig Circlet|81|30||1|15|46
1o|5M|Cheetah's Charmed Shoes of Grounding|Charmed Shoes|81|70||||47
-
8d|8R|Morbid Finger|Pearl Ring|81|60
12|8R|Foe Knot|Gold Ring|81|40
-
zey|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
e6o|0R|Wrath Hunger|Balanced Longsword|81|79
n|0R|Gale Edge|Khanda|81|77
27|2R|Morbid Keep|Jade Tiara|81|50
v|0R|Maelström Saw|Balanced Longsword|80|79
17|8R|Sol Circle|Unset Ring|80|44
d7|0R|Bramble Bane|Greatsword|78|73
s|0R|Grim Skewer|Lithe Blade|79|72
5|0R|Dragon Thirst|Montante|79|56
c|0R|Plague Hunger|Greatsword|78|73
5a|7R|Bramble Choker|Lunar Amulet|78|60
7v|7M|Unassailable Lunar Amulet of the Philosopher|Lunar Amulet|78|60||||48
-
61f|8R|Soul Loop|Gold Ring|79|52
xy|2R|Glyph Star|Druidic Crown|66|65||1||||n
-
4b|8M|Vile Gold Ring of Archaeology|Gold Ring|83|60||||49||n
1o|8N|Pearl Ring||82|32||||3||n
1l|8M|Magpie's Pearl Ring of the Rainbow|Pearl Ring|82|54||||50||n
kl|8R|Honour Band|Topaz Ring|81|54||||||n
fw|8R|Soul Loop|Gold Ring|79|52
1d|8R|Morbid Circle|Gold Ring|81|56
2kz|8R|Soul Loop|Gold Ring|79|52||||||n
-
4wi|2R|Entropy Brow|Guardian Greathelm|79|62
o|3R|Kraken Cloak|Ornate Plate|79|70
-
37h|8M|Prismatic Ring of Enveloping|Prismatic Ring|82|35||||51
od|8M|Phased Prismatic Ring of the Panther|Prismatic Ring|82|36||||52
1h|8M|Prismatic Ring of Enveloping|Prismatic Ring|82|35||||51
38|7R|Vortex Noose|Lapis Amulet|82|40
4f|0R|Grim Scratch|Holy Longsword|81|75
4gy|0R|Wrath Hunger|Greatsword|79|73
2t|7N|Distorted Amulet||79|0||||3
8c|5U|Nightwalker|Frayed Shoes|82|5||||53
8f|8R|Sol Gyre|Sapphire Ring|82|44
qa|8M|Vile Gold Ring of Archaeology|Gold Ring|83|60||||49||n
27|8R|Brood Nail|Gold Ring|80|56||||||n
1v|8R|Soul Loop|Gold Ring|79|52||||||n
ed|8R|Glyph Hold|Gold Ring|79|60
dl|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
co|8R|Brood Nail|Gold Ring|80|56||||||n
cn|8R|Soul Loop|Gold Ring|79|52||||||n
e9|8R|Soul Loop|Gold Ring|79|52||||||n
ea|8R|Hate Knuckle|Gold Ring|81|52||||||n
5ux|4R|Viper Mitts|Massive Mitts|80|80
2go|8R|Glyph Hold|Gold Ring|79|60||||||n
2e|8R|Brood Nail|Gold Ring|80|56||||||n
2d|8R|Soul Loop|Gold Ring|79|52||||||n
vv|4R|Empyrean Paw|Massive Mitts|80|80||||||n
46|4R|Empyrean Paw|Massive Mitts|80|80||||||n
96|4R|Victory Paw|Massive Mitts|81|80||1||||n
-
c2c|8M|Vile Gold Ring of Archaeology|Gold Ring|83|60||||49||n
-
4c|8R|Glyph Hold|Gold Ring|79|60||||||n
aw|8R|Morbid Circle|Gold Ring|81|56||||||n
m5|8R|Glyph Hold|Gold Ring|79|60||||||n
62|8R|Glyph Hold|Gold Ring|79|60||||||n
3ia|3U|Sands of Silk|Shrouded Vest|81|16||1||54
ki|8M|Volcanic Amethyst Ring of Tzteosh|Amethyst Ring|82|65||||55
1g|7M|Fearless Lapis Amulet of Haast|Lapis Amulet|82|65||||56
58|7M|Fearless Lapis Amulet of Haast|Lapis Amulet|82|65||||56
9|8M|Volcanic Amethyst Ring of Tzteosh|Amethyst Ring|82|65||||55
8|4R|Ghoul Hand|Vaal Mitts|82|75
1cc|3R|Victory Suit|Warlord Cuirass|82|80
-
cso|4R|Carrion Fist|Ornate Mitts|82|70
w|1U|Lycosidae|Rampart Tower Shield|81|28||||57
2qn|6U|Meginord's Girdle|Rawhide Belt|81|40||||58
11|8M|Sapphire Ring of Variegation|Sapphire Ring|82|43||||59
4q|8R|Tempest Eye|Prismatic Ring|81|48
4t|4R|Rage Nails|Stalking Bracers|82|65
2v|2R|Torment Star|Plumed Cap|81|62
1t|0R|Miracle Skewer|Tyrant Blade|80|78
1m|7R|Torment Locket|Bloodstone Amulet|82|48
3y8|2M|Druidic Crown of Archaeology|Druidic Crown|81|65||||60
p|6R|Viper Strap|Heavy Belt|81|60
49b|3R|Tempest Coat|Exquisite Vest|81|61
x|3R|Corpse Hide|Tideseer Mantle|81|54
1w|4R|Brood Grip|Commander Gauntlets|81|70
17|2R|Onslaught Guardian|Imperial Greathelm|82|80
-
3lr0|3U?|Anchorite Garb||81|0||||3
w|3U?|Knight Armour||81|0||||3
-
g|3U?|Knight Armour||81|0||||3
-
7qx|3U|Coat of Red|Chain Mail|79|0||2||61
-
4z1|4U|Snakebite|Spined Bracers|81|33||||62
9n|8R|Empyrean Whorl|Pearl Ring|82|59||||||n
-
23j|0R|Miracle Needle|Khanda|80|77
o|0R|Miracle Needle|Khanda|80|77
15i|3U|Edyrn's Tusks|Iron Cuirass|79|11||||63
h|4U|Empire's Grasp|Titan Mitts|79|54||1||64
8b|4U|Painter's Servant|Torn Gloves|79|0||||65
-
2b9|4U|Valako's Vice|Plate Gauntlets|82|45|q6|1|12|66
3c|8M|Razor-sharp Topaz Ring of Variegation|Topaz Ring|82|48||||67
3n|6R|Spirit Lash|Heavy Belt|82|60
2a|5R|Damnation Hoof|Blacksteel Sabatons|82|80
3j1|0R|Blood Saw|Greatsword|79|73
2x|7R|Glyph Charm|Jade Amulet|81|59
-
6lw|9U|Arakaali's Gift|Antidote Charm|80|24||||68|0
sj|8M|Prismatic Ring of the Hearth|Prismatic Ring|82|35||||9
-
7kn8|4R|Miracle Grasp|Adherent Cuffs|82|80
r|0R|Carrion Slicer|Tyrant Blade|82|78||1
4js|8R|Apocalypse Spiral|Amethyst Ring|81|56
k|8R|Apocalypse Spiral|Amethyst Ring|81|56
-
4le|3R|Blood Salvation|Vile Robe|81|65
5p|8R|Rune Hold|Prismatic Ring|82|52
2p|7R|Agony Heart|Azure Amulet|82|65
19|8R|Pandemonium Loop|Emerald Ring|82|65
2u|8M|Snapping Amethyst Ring of Haast|Amethyst Ring|82|65||||69
-
d6|8M|Snapping Amethyst Ring of Haast|Amethyst Ring|82|65||||69
8qx|4R|Rage Nails|Stalking Bracers|82|65||||||n
-
5d|5R|Loath Slippers|Drakeskin Boots|81|80||1|4|||n
1y|5R|Golem Road|Bold Sabatons|67|61|q20|1|2|||n
12|2R|Torment Star|Plumed Cap|81|62||||||n
-
15l|4R|Ghoul Hand|Vaal Mitts|82|75||||||n
wy|8R|Gloom Eye|Prismatic Ring|82|54||||||n
-
872|0U|Edge of Confluence|Arced Blade|81|27||||70
o|3R|Eagle Sanctuary|Feathered Raiment|81|80
451|3R|Blood Mantle|Dastard Armour|80|65
v|1U|Lycosidae|Rampart Tower Shield|81|28||||71
-
5g|7R|Storm Scarab|Lunar Amulet|81|59
-
4ct|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
1o3|0R|Demon Razor|Greatsword|80|73
-
40|2R|Woe Dome|Warded Helm|79|65
3c|8R|Kraken Band|Amethyst Ring|80|54
5p6|8U|Ventor's Gamble|Gold Ring|80|64||||72
-
4c|5U|Bushwhack|Lizardscale Boots|80|33||||73
-
1cj|3U|The Black Doubt|Hexer's Robe|80|11||||74
2c|3R|Grim Sanctuary|Seastorm Mantle|83|80
-
ai|3U|The Black Doubt|Hexer's Robe|80|11||||74
-
ago|8U|Whisper of the Brotherhood|Sapphire Ring|81|32||||75
-
1cb|8R|Apocalypse Knuckle|Unset Ring|82|60
6ylz|8R|Doom Band|Unset Ring|81|56
9j|8R|Doom Band|Unset Ring|81|56
ck|8R|Skull Turn|Sapphire Ring|78|60
59|8R|Skull Turn|Sapphire Ring|78|60
bu|8R|Rage Twirl|Emerald Ring|82|43
1m|8R|Rage Twirl|Emerald Ring|82|43
1o|8R|Rage Twirl|Emerald Ring|82|43
5q|8R|Rage Twirl|Emerald Ring|82|43
g|8R|Rage Twirl|Emerald Ring|82|43
9e|8R|Corruption Eye|Iron Ring|82|54
1g|8R|Corruption Eye|Iron Ring|82|54
2n|8R|Corruption Eye|Iron Ring|82|54
1a8|8R|Honour Hold|Pearl Ring|80|56
gt|8R|Honour Hold|Pearl Ring|80|56
qmv|8R|Doom Band|Unset Ring|81|56
35|5R|Golem Road|Bold Sabatons|67|61|q20|1|2
3e|2R|Torment Star|Plumed Cap|81|62
1o|3R|Blood Salvation|Vile Robe|81|65
1j|4R|Ghoul Hand|Vaal Mitts|82|75
58|3R|Grim Sanctuary|Seastorm Mantle|83|80
-
9o|8R|Skull Turn|Sapphire Ring|78|60
1w|8R|Corruption Eye|Iron Ring|82|54
-
7fd|3R|Eagle Sanctuary|Feathered Raiment|81|80
-
1th|8U|Ventor's Gamble|Gold Ring|80|64||||72||n
-
6xw|4R|Blight Touch|Gleaming Cuffs|79|75
p|3R|Blood Salvation|Glorious Plate|80|61
2gb|8U|Glowswarm|Lazuli Ring|81|0||||76
-
ait|8R|Rune Grasp|Ruby Ring|81|52
11|8M|Vile Prismatic Ring|Prismatic Ring|82|60||||77
-
10u|8R|Rune Grasp|Ruby Ring|81|52
d|8M|Buzzing Amethyst Ring of the Locust|Amethyst Ring|82|20||||78
o|8M|Vile Prismatic Ring|Prismatic Ring|82|60||||77
-
6so|3R|Vortex Jack|Wyrmscale Coat|79|75
-
5j|2R|Grim Keep|Skycrown Tiara|79|65
1g|2R|Foe Peak|Skycrown Tiara|79|65||1
1y|8M|Emerald Ring of Siphoning|Emerald Ring|79|44||||79
2o|8R|Storm Gyre|Emerald Ring|79|48
1g|8R|Storm Gyre|Emerald Ring|79|54
58j|7R|Dire Torc|Azure Amulet|79|60
36|7R|Dire Torc|Azure Amulet|79|60
74|7R|Dire Torc|Azure Amulet|79|60
3e|7R|Dire Torc|Azure Amulet|79|60
7f|7R|Dire Torc|Azure Amulet|79|60
i|7M|Lady's Azure Amulet of Battle|Azure Amulet|82|60||||80
ns|7R|Entropy Rosary|Azure Amulet|82|60
25|7R|Dire Torc|Azure Amulet|79|60
7g|7R|Entropy Rosary|Azure Amulet|82|60
mr|7R|Dire Torc|Azure Amulet|79|60
c2|7R|Dire Torc|Azure Amulet|79|60
2x|7R|Dire Torc|Azure Amulet|79|60
r|7R|Dire Torc|Azure Amulet|79|60
1q|7R|Dire Torc|Azure Amulet|79|60
v|7R|Dire Torc|Azure Amulet|79|60
1e|7R|Dire Torc|Azure Amulet|79|60
3gb|7M|Baronness' Amber Amulet of the Overseer|Amber Amulet|82|60||||81
1p|7R|Dragon Locket|Amber Amulet|82|60
7v|7R|Dragon Locket|Amber Amulet|82|60
ai|7R|Dragon Locket|Amber Amulet|82|60
6r|7R|Dragon Locket|Amber Amulet|82|60
m0|7R|Dragon Locket|Amber Amulet|82|60||||||n
-
3jx|7R|Dire Torc|Azure Amulet|79|60||||||n
4r|7R|Entropy Rosary|Azure Amulet|82|60||||||n
-
47d|8R|Rapture Gyre|Unset Ring|80|63
727n|7R|Dire Torc|Azure Amulet|79|60||||||n
28|7R|Entropy Rosary|Azure Amulet|82|60||||||n
16k|5R|Bramble League|Dragonscale Boots|82|75
zn|5R|Bramble League|Dragonscale Boots|82|75
xl|5R|Bramble League|Dragonscale Boots|82|75
54y|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
j|4R|Rune Grip|Utility Wraps|64|61|q20|1|4
8|8R|Behemoth Nail|Sapphire Ring|73|52
5|3R|Wrath Hide|Runeforged Dastard Armour|65|65|q20|2|13
7|2U|The Vertex|Tribal Mask|79|33||1|2|36
8|7R|Storm Beads|Stellar Amulet|58|48
7|8R|Demon Band|Sapphire Ring|81|52
6|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
a|5R|Domination Dash|Fortress Sabatons|76|75|q20|1|4
2h|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
gl|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
2o|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
j|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
-
ho1|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
-
9fc|0R|Fate Scratch|Greatsword|73|73|q20|2|16
1oy|6R|Soul Snare|Wide Belt|81|64
5z|2U|The Vertex|Tribal Mask|79|33||1|2|36
15lw|8U|Ventor's Gamble|Gold Ring|80|64||||82
232u|0R|Rage Fang|Holy Longsword|79|75
-
3hv|8R|Spirit Circle|Topaz Ring|79|52
w|8R|Bramble Grip|Topaz Ring|81|52
37l|0R|Vortex Scratch|Balanced Longsword|81|79
1n|2R|Bramble Brow|Gladiatorial Helm|82|80||1|2
w|8M|Ruby Ring of the Maelstrom|Ruby Ring|82|48||||83
9o|8M|Ruby Ring of the Maelstrom|Ruby Ring|82|48||||83
dp|8R|Phoenix Turn|Prismatic Ring|82|35
42|8R|Phoenix Turn|Prismatic Ring|82|35
1d|8M|Rotund Amethyst Ring of the Philosopher|Amethyst Ring|82|36||||84
-
4i|7M|Gentian Gold Amulet of the Meteor|Gold Amulet|82|43||||85
jh|6R|Ghoul Shackle|Utility Belt|82|59
1s|6R|Ghoul Shackle|Utility Belt|82|59
-
1084|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
t|4R|Rune Grip|Utility Wraps|64|61|q20|1|4
p|8R|Wrath Nail|Sapphire Ring|81|52
2b|2U|The Vertex|Tribal Mask|79|33||1|2|36
k|3R|Sol Veil|Warlord Cuirass|81|80|q20|2|17
c|7R|Storm Beads|Stellar Amulet|58|48
f|8R|Soul Knuckle|Sapphire Ring|81|63
7|5R|Pandemonium Spark|Fortress Sabatons|82|75||1|6
8|6R|Soul Snare|Wide Belt|81|64
5|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
3nv|2U|The Vertex|Tribal Mask|79|33||1|4|36
4dsc|7R|Dire Torc|Azure Amulet|79|60||||||n
2d|7R|Entropy Rosary|Azure Amulet|82|60||||||n
4b|8U|Ventor's Gamble|Gold Ring|80|64||||82||n
2z|8U|Ventor's Gamble|Gold Ring|80|64||||72||n
20|8R|Skull Turn|Sapphire Ring|78|60||||||n
2l|8R|Honour Hold|Pearl Ring|80|56||||||n
1v|8R|Oblivion Finger|Lazuli Ring|81|52||||||n
2f|8R|Soul Circle|Emerald Ring|81|60||||||n
w|8R|Pandemonium Loop|Emerald Ring|82|65||||||n
-
a3fw|5R|Rune Spark|Dragonscale Boots|82|75||1|4
5l|5R|Wrath Spark|Dragonscale Boots|83|75
lp|5R|Skull Urge|Drakeskin Boots|82|80||1|6
4b|5R|Skull Urge|Drakeskin Boots|82|80||1|6
fm|5R|Skull Urge|Drakeskin Boots|82|80||1|6
3z|5R|Empyrean Goad|Drakeskin Boots|82|80||||||n
5i|5R|Empyrean Goad|Drakeskin Boots|82|80||||||n
22|5R|Skull Urge|Drakeskin Boots|82|80||1|6
6z|5R|Wrath Spark|Dragonscale Boots|83|75
2b|5R|Apocalypse Track|Dragonscale Boots|84|75
2b|5R|Empyrean Goad|Drakeskin Boots|82|80
2m|5R|Bramble League|Dragonscale Boots|82|75||||||n
-
26s|0R|Apocalypse Razor|Balanced Longsword|79|79
-
w6|3R|Glyph Pelt|Mystic Raiment|79|60||2
-
4j|2R|Soul Visage|Masked Greathelm|79|70
-
6l8|5U|Wondertrap|Silk Slippers|79|27||||86
i|5U|Wondertrap|Silk Slippers|79|27||||86
4|4U|The Prisoner's Manacles|Kalguuran Cuffs|79|45||||87
e|3U|The Sunken Vessel|Knight Armour|79|45||||88
i|3U|Dustbloom|Studded Vest|79|26||||89
te|8R|Skull Spiral|Unset Ring|81|60
1z|8R|Skull Spiral|Unset Ring|81|60
9mk|0R|Rapture Impaler|Dread Longsword|79|61
u|0R|Rapture Impaler|Dread Longsword|79|61
2o|7R|Plague Collar|Gold Amulet|81|60
3o|7R|Dragon Rosary|Jade Amulet|81|56
27v|5R|Gloom Hoof|Totemic Greaves|79|61||1
q|5R|Gloom Hoof|Totemic Greaves|79|61||1
2t|4R|Sorrow Touch|Adorned Gloves|79|61
-
cu0|8R|Sorrow Whorl|Breach Ring|81|56
1q|8R|Vengeance Twirl|Gold Ring|75|60
21|8R|Horror Loop|Gold Ring|81|52
gq|8R|Dragon Whorl|Breach Ring|79|56||||||n
1l|8R|Golem Twirl|Breach Ring|79|56||||||n
2j|7R|Grim Rosary|Gold Amulet|79|48||||||n
20|8R|Miracle Finger|Unset Ring|78|56||||||n
2m|8R|Spirit Finger|Prismatic Ring|79|43||||||n
66|8R|Dread Eye|Amethyst Ring|72|52||||||n
-
z0|8R|Spirit Finger|Prismatic Ring|79|43||||||n
9x|8R|Viper Twirl|Sapphire Ring|72|56||||||n
-
m2|8R|Corpse Band|Gold Ring|80|60||||||n
-
9d|8R|Doom Turn|Gold Ring|81|56||||||n
2n|8R|Doom Turn|Gold Ring|81|56||||||n
65|8R|Doom Turn|Gold Ring|81|56||||||n
7f|8R|Doom Turn|Gold Ring|81|56||||||n
c4|8R|Brood Turn|Gold Ring|78|60||||||n
2a|8R|Brood Turn|Gold Ring|78|60||||||n
1e|8R|Glyph Hold|Gold Ring|79|60||||||n
fs|8R|Soul Loop|Gold Ring|79|52||||||n
27|8R|Soul Loop|Gold Ring|79|52||||||n
s9|8U|Ventor's Gamble|Gold Ring|80|64||||90||n
5h|8U|Ventor's Gamble|Gold Ring|80|64||||90||n
1q|8U|Ventor's Gamble|Gold Ring|80|64||||90||n
q|8U|Ventor's Gamble|Gold Ring|80|64||||90||n
84|8U|Ventor's Gamble|Gold Ring|80|64||||90||n
3c|8R|Grim Finger|Prismatic Ring|78|52||||||n
1z|8R|Grim Finger|Prismatic Ring|78|52||||||n
1q|8R|Grim Finger|Prismatic Ring|78|52||||||n
aa|8R|Grim Finger|Prismatic Ring|78|52||||||n
2s|8R|Grim Finger|Prismatic Ring|78|52||||||n
41w|1R|Fate Watch|Royal Tower Shield|81|65
26|8R|Apocalypse Loop|Prismatic Ring|82|59
5j|8R|Dire Coil|Prismatic Ring|82|60
-
6uj|2M|Mazarine Masked Greathelm|Masked Greathelm|80|70||||91
1p|3R|Miracle Guardian|Corvus Mantle|80|67
17|5R|Wrath Goad|Noble Sabatons|80|70||1
-
lm|8R|Victory Gyre|Unset Ring|79|44
-
4qw|2U|Blood Price|Fierce Greathelm|79|51||1|4|92
p|3U|The Barrow Dweller|Rogue Armour|71|30||2|18|93
p|4U|Lochtonial Caress|Tempered Mitts|23|30||1|2|94
o|5U|Wake of Destruction|Secured Leggings|67|30||1|2|95
8e1|8U|Ventor's Gamble|Gold Ring|79|64||||96
u|7U|Vile Communion|Lapis Amulet|79|53||||97
34|2U|Corona of the Red Sun|Warrior Greathelm|79|36||||98
q|4U|Dreadfist|Bolstered Mitts|79|27||||99
-
dru|3M|Unfaltering Flowing Raiment|Flowing Raiment|81|70||||100
3k|8R|Dragon Finger|Topaz Ring|81|56
4o|0R|Oblivion Skewer|Hungering Longsword|79|67
1eu|3R|Rift Jack|Death Mail|79|75
m|3R|Rift Jack|Death Mail|79|75
8p|5R|Rift Hoof|Cinched Boots|79|65
-
v3|3R|Rune Shell|Flowing Raiment|79|70
-
6tp|3U|Bitterbloom|Feathered Robe|81|30||2|3|101
3e|8R|Entropy Hold|Prismatic Ring|81|60
3v6|4R|Foe Grip|Righteous Cuffs|80|54
13|3R|Victory Skin|Feathered Raiment|81|80||2|18
vf|5R|Oblivion March|Bulwark Greaves|79|65
2z|5M|Blazing Sandsworn Sandals|Sandsworn Sandals|79|75||||102
1g|3R|Grim Shell|Clandestine Jacket|79|54
-
m2|7R|Wrath Clasp|Amber Amulet|79|60
z|7R|Wrath Clasp|Amber Amulet|79|60
7cm|8R|Wrath Nail|Sapphire Ring|81|52
491|1R|Doom Mark|Royal Tower Shield|80|65
2wq|7R|Cataclysm Braid|Stellar Amulet|81|60
q|4R|Soul Caress|Vaal Wraps|79|75|q20|1
3r|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
n|8R|Honour Loop|Ruby Ring|81|52
l|8R|Soul Knuckle|Sapphire Ring|81|63
m|2U|The Vertex|Tribal Mask|79|33||1|4|36
m|3R|Sol Veil|Warlord Cuirass|81|80|q20|2|17
m|6R|Soul Snare|Wide Belt|81|64
x|7R|Cataclysm Braid|Stellar Amulet|81|60
o|8R|Soul Knuckle|Sapphire Ring|81|63
k|5R|Pandemonium Spark|Fortress Sabatons|82|75|q20|1|6
l|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
17v|0R|Phoenix Sever|Lithe Blade|82|72|q20|3|19|||n
7s|0R|Phoenix Sever|Lithe Blade|82|72|q20|3|19|||n
1bk|0R|Horror Beak|Holy Longsword|82|75|q20|2|7
8u|4R|Soul Caress|Vaal Wraps|79|75|q20|1
11|0R|Phoenix Sever|Lithe Blade|82|72|q20|3|19
3x8|0R|Phoenix Sever|Lithe Blade|82|72|q20|3|19
v|4R|Soul Caress|Vaal Wraps|79|75|q20|1|20
11|8R|Honour Loop|Ruby Ring|81|52
m|2U|The Vertex|Tribal Mask|79|33||1|4|36
j|3R|Sol Veil|Warlord Cuirass|81|80|q20|2|21
i|6R|Soul Snare|Wide Belt|81|64
j|7R|Cataclysm Braid|Stellar Amulet|81|60
l|8R|Soul Knuckle|Sapphire Ring|81|63
h|5R|Pandemonium Spark|Fortress Sabatons|82|75|q20|1|4
k|1U|Chernobog's Pillar|Blacksteel Tower Shield|80|61|q20|1|0|37
11|9M|Tidebound Thawing Charm of the Verdant|Thawing Charm|38|28||||38|40
k|9U|The Black Cat|Grounding Charm|79|32||||39|40
h|9M|Natural Silver Charm of the Perpetual|Silver Charm|72|53||||40|40
h|aM|Substantial Ultimate Life Flask of the Verdant|Ultimate Life Flask|65|60|q20|||103|75
h|bM|Turbid Ultimate Mana Flask of the Apprentice|Ultimate Mana Flask|77|60|q20|||104|75
-
31b|7R|Maelström Gorget|Azure Amulet|79|60
b0|7R|Rune Gorget|Gold Amulet|80|46
15|7R|Victory Choker|Bloodstone Amulet|79|48
1h|7R|Dread Rosary|Lapis Amulet|79|60
t|7R|Woe Braid|Jade Amulet|79|48
1j|7R|Horror Torc|Azure Amulet|78|56
4b|7R|Hypnotic Heart|Lapis Amulet|78|56
-
4ik|7R|Rage Beads|Bloodstone Amulet|79|60|a34
2y|7R|Cataclysm Braid|Stellar Amulet|81|60
2rl|5R|Pandemonium Spark|Fortress Sabatons|82|75|q20|1|11
119|0R|Phoenix Sever|Lithe Blade|82|72|q20|3|22
f1|8R|Soul Knuckle|Sapphire Ring|81|63|l20
1gp|4R|Soul Caress|Vaal Wraps|79|75|q20|1|20
-
jkm|5R|Vortex Track|Apostle Leggings|82|70||1|6
3j|3R|Sol Veil|Warlord Cuirass|81|80|q20|2|21
36|5R|Pandemonium Spark|Fortress Sabatons|82|75|q20|1|11
3f|7R|Sorrow Heart|Bloodstone Amulet|80|56
1c|8U|Ming's Heart|Amethyst Ring|81|20||||105
15t|5R|Vortex Track|Apostle Leggings|82|70|q20|1|6
4a8|0R|Eagle Thirst|Holy Longsword|81|75
v|0R|Soul Bane|Lithe Blade|81|72
2a|7R|Plague Scarab|Lapis Amulet|82|63
41|7R|Victory Collar|Solar Amulet|81|52
-
1yh|5R|Brimstone March|Embroidered Boots|79|61
u|3R|Foe Cloak|Colosseum Plate|79|60
-
2s|0R|Ghoul Gutter|Twilight Longsword|79|54
-
5h|7R|Kraken Noose|Crimson Amulet|79|52
-
1yj|8R|Grim Gyre|Gold Ring|80|60||||||n
1q|8R|Blood Knot|Gold Ring|82|48||||||n
-
527|0R|Empyrean Razor|Lithe Blade|81|72
47|4R|Plague Fist|Ornate Mitts|82|70||1|15
37|8R|Behemoth Nail|Emerald Ring|82|63
3v|8M|Gold Ring of Archaeology|Gold Ring|82|40||||60
4b|8R|Empyrean Loop|Pearl Ring|82|52
l|8R|Gloom Finger|Iron Ring|82|56
-
3d0|5U|Birth of Fury|Stone Greaves|80|33||||106
-
81i|3R|Tempest Skin|Death Mail|83|75||2|23
3ez|3R|Agony Pelt|Revered Vestments|80|61
-
4i2|0M|Electrocuting Flamberge|Flamberge|82|71||||107
-
8k|0M|Electrocuting Flamberge|Flamberge|82|71||||107
-
4bo|7U|Ungil's Harmony|Azure Amulet|80|25||||108
83|0R|Loath Scratch|Ornate Longsword|82|74
-
2p|3N|Exceptional Rambler Jacket|Rambler Jacket|81|70|q21|||3
1x|5M|Daggerfoot Shoes of Haast|Daggerfoot Shoes|82|80||||109
38|8R|Victory Twirl|Lazuli Ring|82|28
38v|8R|Bramble Gyre|Gold Ring|82|43
-
22|8R|Ghoul Loop|Pearl Ring|81|48
1t|2R|Dread Brow|Brigand Mask|81|65||1
3bs|3R|Honour Shelter|Slipstrike Vest|81|70
w|2M|Falcon's Grinning Mask|Grinning Mask|81|80||||110
2h9|8R|Cataclysm Spiral|Unset Ring|82|48
1b|8R|Armageddon Finger|Prismatic Ring|82|60
2m|3R|Behemoth Mantle|Adorned Coat|81|73
298|6U|Ingenuity|Utility Belt|81|55||||111
k|6U|Ingenuity|Utility Belt|81|55||||111
8to|0R|Viper Beak|Ancestral Sword|81|76
p|8R|Morbid Spiral|Emerald Ring|82|48
i|7R|Victory Pendant|Azure Amulet|81|60
js|3N|Exceptional Rambler Jacket|Rambler Jacket|81|70|q21|||3||n
1v|5R|Wrath Spark|Dragonscale Boots|83|75||||||n
1o|5R|Rune Spark|Dragonscale Boots|82|75||1|4|||n
3g|5R|Bramble League|Dragonscale Boots|82|75||||||n
47|5R|Pandemonium Spark|Fortress Sabatons|82|75|q20|1|11|||n
2b|3R|Sol Veil|Warlord Cuirass|81|80|q20|2|21|||n
3w|1R|Doom Mark|Royal Tower Shield|80|65||||||n
-
i55|8R|Apocalypse Spiral|Amethyst Ring|82|65
2|8N|Gold Ring||80|40||||3
2|7R|Apocalypse Rosary|Stellar Amulet|82|59
12p|8R|Storm Finger|Gold Ring|80|59
3j|8R|Storm Finger|Gold Ring|80|59
2g|7R|Apocalypse Rosary|Stellar Amulet|82|59
o|8R|Apocalypse Spiral|Amethyst Ring|82|65`;
run();

// ---- the saved record, the places ----
const damaged = ch.clean({ v: 1, slots: { weapon: null, ring1: { name: 'x' }, belt: 'text', gloves: old.slots.weapon, shelf: old.slots.weapon }, changes: [null, 5, { slot: 'gloves', at: 1, text: 'a', before: { name: 'x' } }], refused: 'x', points: [], settings: null });
eq([Object.keys(damaged.slots), damaged.changes.length, damaged.changes[0].before, damaged.refused, damaged.points, damaged.settings], [['gloves'], 1, null, [], {}, {}], 'clean: parts that can not be read are left out');
eq(ch.clean(JSON.parse(JSON.stringify(old))), JSON.parse(JSON.stringify(old)), 'clean: a whole record stays as it is');
ok([null, 'text', 5, []].every((x) => JSON.stringify(ch.clean(x)) === JSON.stringify(ch.newCharacter())), 'clean: no record gives an empty one');
const ring2 = ch.setSlot(ch.newCharacter(), 'ring2', gear('Rings', 'R2'), { at: T0 }).character;
eq([ch.filledOf(ring2, 'ring'), ch.filledOf(old, 'ring'), ch.filledOf(ring2, 'gloves')], [['ring2'], ['ring1', 'ring2'], []], 'filledOf: the places that hold an item');
eq([ch.wornAt(ring2, 'ring', gear('Rings', 'R2')), ch.wornAt(ring2, 'ring', gear('Rings', 'R1'))], ['ring2', null], 'wornAt: the place of the same item');
let told = wc.newCapture(build, T0);
told = wc.skipSlot(told, 'gloves');
ok(/^Gloves: skipped\. Next: /.test(told.message), 'capture: the message of Skip');
told = wc.rereadSlot(told, 'gloves');
ok(/^Gloves: read again\. Next: /.test(told.message), 'capture: the message of Read again');

// ---- records that can not be used ----
{
const rough = ch.clean({ v: 1, slots: { weapon: { name: 'A', item: {} }, belt: { name: 'B', raw: 'no item text' }, body: { name: 'C', item: { name: 'C', mods: 5 } }, helmet: { name: 'D', item: { name: 'D', mods: [null] } }, gloves: { name: 'E', item: { name: 'E', itemClass: 'Gloves', mods: [] } }, boots: { name: 'F', item: { name: 'F' } } } });
eq(Object.keys(rough.slots).sort(), ['boots', 'gloves'], 'clean: a record with an item that can not be read is left out, an older one with no item class stays');

// ---- the place of the pointer goes back with the item ----
const ON = { x: 0.4, y: 0.5 }, OFF = { x: 0.2, y: 0.3 }, put = (c, name, point, at) => ch.setSlot(c, 'belt', gear('Belts', name), { at, source: 'capture', point }).character;
let pt = put(ch.newCharacter(), 'Belt One', ON, T0);
pt = put(pt, 'Belt Two', OFF, T0 + 1000);
eq(pt.points.belt, OFF, 'points: a saved copy sets the place of its slot');
eq([ch.undo(pt, 'belt', T0 + 2000).character.points.belt, ch.itemOf(ch.undo(pt, 'belt', T0 + 2000).character.slots.belt).name], [ON, 'Belt One'], 'points: Undo brings the place back with the item');
eq(ch.undo(put(ch.newCharacter(), 'Belt One', ON, T0), 'belt', T0 + 1000).character.points.belt, undefined, 'points: Undo of the first item takes the place out');
eq(ch.clearSlot(put(ch.newCharacter(), 'Belt One', ON, T0), 'belt').points.belt, undefined, 'points: Clear takes the place of a new item out');

// ---- jewels with the same name ----
const jewel = (name, line, more) => eng.parseItem(['Item Class: Jewels', 'Rarity: Rare', name, 'Ruby', '--------', 'Item Level: 80', '--------', '{ Prefix Modifier "Test" (Tier: 1) }', line].concat(more || []).join('\n'));
const J1 = jewel('Doom Prism', '10% increased Attack Damage'), J2 = jewel('Doom Prism', '12% increased Attack Damage');
ok(!ch.sameItem(J1, J2) && ch.sameItem(J1, jewel('Doom Prism', '10% increased Attack Damage')), 'same item: two rare jewels with one name and other lines are two jewels');
ok(ch.sameItem(gear('Rings', 'R1', { runes: 1 }), gear('Rings', 'R1', { runes: 2 })), 'same item: a rare ring with another rune is the same ring');
let two = Object.assign(ch.newCharacter(), { jewels: { ids: [1, 2], gone: null } });
two = ch.setSlot(two, 'jewel1', J1, { at: T0 }).character;

// ---- the side of the screen ----
const FULL = { x: 0, y: 0, width: 2560, height: 1440 };
eq([wc.sideOf({ x: 1280, y: 5 }, FULL), wc.sideOf({ x: 500, y: 5 }, FULL) < 0, wc.sideOf({ x: 2300, y: 5 }, FULL) > 0, wc.sideOf(null, FULL), wc.sideOf({ x: -1280, y: 0 }, { x: -2560, y: 0, width: 2560, height: 1440 })], [0, true, true, null, 0], 'side: the distance from the middle of the window, on a second screen too');

// ---- which copy a capture takes ----
const LEFT = -0.5, RIGHT = 0.7, cap = wc.newCapture(build, T0, two), ctx = (o) => Object.assign({ point: null, side: RIGHT, key: false, build }, o);
const takes = (it, o, c, who) => { const r = wc.placeIn(c || cap, who || two, it, ctx(o)); return r.place || r.why.replace(/^[^:]*: /, ''); };
eq(takes(gear('Belts', 'B1')), 'belt', 'capture: a belt on the right side is taken');
ok(/left side/.test(takes(gear('Belts', 'B1'), { side: LEFT })) && /sale tab/.test(takes(gear('Belts', 'B1', { note: '~b/o 1 exalted' }))) && /nidentified/.test(takes(gear('Belts', 'B1', { unid: true }))), 'capture: the stash side, a sale note and an unidentified item are not taken');
eq(takes(gear('Belts', 'B1'), { side: null }), 'belt', 'capture: with no known side the copy is taken');
eq(takes(gear('Charms', 'C1', { charges: 40 }), { side: LEFT }), 'charm1', 'capture: a charm that holds charges is worn on every side');
eq([takes(J1, { side: 0.05 }), takes(J2, { side: 0.05 }, Object.assign({}, cap, { read: { jewel1: T0 } }))], ['jewel1', 'jewel2'], 'capture: a jewel in the middle of the screen goes in its own place, another one in the next place');
ok(/Copy it again to save it as Jewel 2\.$/.test(takes(J2, { side: RIGHT })) && /Copy it again to save it as Jewel 2\.$/.test(takes(J2, { side: LEFT })), 'capture: a jewel where a stash or the inventory can be asks for a second copy');
{
  // The panel of the test: the worn items over the row of flasks, the inventory grid under it. x counts from the right edge.
  const P = { weapon: { x: 0.52, y: 0.2 }, offhand: { x: 0.1, y: 0.2 }, helmet: { x: 0.31, y: 0.14 }, body: { x: 0.31, y: 0.27 }, gloves: { x: 0.45, y: 0.38 }, boots: { x: 0.17, y: 0.38 }, belt: { x: 0.31, y: 0.37 }, amulet: { x: 0.22, y: 0.22 }, ring1: { x: 0.42, y: 0.28 }, ring2: { x: 0.2, y: 0.28 }, life: { x: 0.42, y: 0.43 }, charm1: { x: 0.36, y: 0.43 } }, GRID = { x: 0.3, y: 0.62 };
  const at = (points) => Object.assign({}, two, { points }), full = at(P), near = (k, dx, dy) => ({ x: P[k].x + dx, y: P[k].y + dy }), G = (n) => gear('Boots', n);
  eq([wc.gridTop(P), wc.gridTop({ boots: P.boots }), wc.gridTop({}), wc.gridTop({ helmet: P.helmet })].map((v) => v && +v.toFixed(2)), [0.45, 0.48, null, null], 'grid line: from the flasks and charms, else from gloves, boots and belt, else not known');
  eq([wc.gridTop(Object.assign({}, P, { ring1: GRID })) != null, wc.gridTop(Object.assign({}, P, { ring1: GRID, helmet: GRID }))], [true, null], 'grid line: one place under it is a wrong one, with two it is not used');
  eq([wc.slotAt(P, near('weapon', 0.04, 0.1), 'weapon'), wc.slotAt(P, near('ring2', 0.01, 0.01), 'ring'), wc.slotAt(P, GRID, 'boots'), wc.slotAt(Object.assign({}, P, { boots: GRID }), GRID, 'boots'), wc.slotAt(P, near('boots', 0.15, 0), 'boots')], ['weapon', 'ring2', null, null, null], 'slot of the pointer: its whole area, no place in the grid');
  const worn = ch.setSlot(full, 'boots', G('Old'), { at: T0, source: 'capture' }).character, read = Object.assign({}, cap, { read: { boots: T0 } });
  eq([takes(G('New'), { point: P.boots }, read, worn), takes(G('Old'), { point: GRID }, cap, worn), takes(G('New'), { point: GRID }, cap, worn)], ['boots', 'the pointer was on the inventory. Not saved. Hover the worn boots.', 'the pointer was on the inventory. Not saved. Hover the worn boots.'], 'capture: a changed item on the saved place is taken, a copy in the inventory grid is not');
  // off the saved place: the second copy counts, and it sets the place
  const ask = { now: T0 + 1000, point: { x: 0.3, y: 0.2 }, side: RIGHT, build }, r1 = wc.onCopy(cap, worn, G('Far'), ask), r2 = wc.onCopy(r1.cap, r1.character, G('Far'), Object.assign({}, ask, { now: T0 + 3000 })), late = wc.onCopy(r1.cap, r1.character, G('Far'), Object.assign({}, ask, { now: T0 + 17000 })), other = wc.onCopy(r1.cap, r1.character, G('Else'), Object.assign({}, ask, { now: T0 + 3000 }));
  eq([r1.saved, r1.ask, r2.saved, r2.character.points.boots, late.saved, other.saved], [null, 'boots', 'boots', ask.point, null, null], 'capture: off the saved place the second copy within 15 seconds is taken and sets the place');
  ok(/^The pointer was not on the place of the worn boots\. Not saved\. Copy it again to save it as Boots\.$/.test(r1.say) && r1.message === 'Far: ' + r1.say[0].toLowerCase() + r1.say.slice(1), 'capture: the reason with what to do, with and without the name: ' + r1.say);
  // jewels
  const jl = (point, side, o, c) => { const r = wc.placeIn(c || cap, full, J2, Object.assign({ point, side, now: T0 + 1000, build }, o)); return r.place || r.ask + '?'; };
  eq([jl({ x: 0.9, y: 0.5 }, -0.01), jl({ x: 1.6, y: 0.5 }, -0.7), jl({ x: 1.6, y: 0.5 }, -0.7, { town: false }), jl({ x: 1.6, y: 0.5 }, -0.7, { town: true }), jl({ x: 0.3, y: 0.3 }, 0.6), jl(GRID, 0.6), jl(GRID, 0.6, { town: false })], ['jewel2', 'jewel2?', 'jewel2', 'jewel2?', 'jewel2', 'jewel2?', 'jewel2?'], 'jewel: the empty place is taken off the panels, on the left side of a zone with no stash and over the worn items, else a second copy');
  const tree = Object.assign({}, cap, { tree: T0 });
  eq([jl(GRID, 0.6, {}, tree), jl(GRID, 0.6, { now: T0 + 21000 }, tree), jl(GRID, 0.6, { noted: true }, tree)], ['jewel2', 'jewel2?', 'jewel2?'], 'jewel: within 20 seconds of one read in the tree every place counts, except for a jewel that was for sale');
  // the gear page
  const pg = (it, point, side, who) => wc.wornPlace(who || worn, it, { point, side: side == null ? RIGHT : side, now: T0, build }).place;
  eq([pg(G('New'), P.boots), pg(G('Old'), GRID), pg(G('New'), GRID), pg(G('Old'), { x: 1.6, y: 0.5 }, LEFT), pg(G('New'), near('boots', 0.2, 0)), pg(G('Old'), near('boots', 0.2, 0)), pg(gear('Boots', 'New', { note: '~b/o 1 divine' }), P.boots)], ['boots', null, null, null, null, 'boots', null], 'gear page: the saved place, or the saved item over the worn items');
  const half = Object.assign({}, P); delete half.boots; delete half.ring2;
  eq([pg(G('New'), P.boots, RIGHT, Object.assign({}, worn, { points: half })), pg(G('New'), P.boots, RIGHT, Object.assign({}, worn, { points: {} })), pg(G('Old'), P.boots, RIGHT, Object.assign({}, worn, { points: {} }))], ['boots', null, 'boots'], 'gear page: a slot with no saved place counts over the worn items when the grid line is known');
  eq([pg(gear('Charms', 'C1', { charges: 40 }), GRID), pg(gear('Charms', 'C1'), GRID), pg(J1, GRID), pg(J2, GRID)], ['charm1', null, 'jewel1', null], 'gear page: a charm with charges is worn at every place, a saved jewel too. A new jewel needs a capture');
  const seen = wc.onItem(wc.newTrack(), Object.assign({}, worn, { points: {} }), G('Old'), { now: T0 + 9000, point: P.boots, side: RIGHT, build, level: 93, live: true, place: 'boots' });
  eq([seen.rule, seen.character.points.boots, seen.character.slots.boots.sure], ['pointer', P.boots, true], 'gear page: the first copy sets the place of the slot');
  const guess = Object.assign({}, worn, { slots: Object.assign({}, worn.slots, { boots: Object.assign({}, worn.slots.boots, { sure: false }) }) });
  eq([near('boots', 0.06, 0.05), GRID].map((point) => wc.onItem(wc.newTrack(), guess, G('Old'), { now: T0 + 9000, point, side: RIGHT, build, level: 93, live: true }).character.slots.boots.sure), [true, false], 'an unsure item: a copy with the pointer in its slot makes it sure, one in the inventory does not');
  // a zone with loot: the inventory can be closed and a drop can lie under the pointer
  const lo = (it, point, o, who) => { const r = wc.wornPlace(who || worn, it, Object.assign({ point, side: RIGHT, now: T0 + 5000, build, loot: true, level: 93 }, o)); return r.place || (r.ask ? r.ask + '?' : null); }, asked = (n, dt) => ({ asked: { text: G(n).raw, place: 'boots', at: T0 + 5000 - dt } });
  eq([lo(G('New'), P.boots), lo(G('New'), P.boots, asked('New', 3000)), lo(G('New'), P.boots, asked('New', 16000)), lo(G('New'), P.boots, asked('Else', 3000)), lo(G('Old'), P.boots), lo(G('New'), P.boots, { loot: false }), lo(gear('Boots', 'New', { req: 95 }), P.boots), lo(gear('Boots', 'New', { req: 95 }), P.boots, { loot: false }), lo(gear('Charms', 'C1', { charges: 40 }), P.charm1)], ['boots?', 'boots', 'boots?', 'boots?', 'boots', 'boots', null, 'boots', 'charm1'], 'gear page, zone with loot: a new item needs the second copy within 15 seconds, an item above the level counts never');
  eq([true, false].map((loot) => wc.onItem(wc.newTrack(), worn, G('New'), { now: T0 + 9000, point: P.boots, side: RIGHT, build, level: 93, live: true, loot }).saved.join()), ['', 'boots'], 'ordinary copy on the place of a slot: a new item is saved outside zones with loot only');
  // a screen with no saved place: the lower part is likely the inventory
  const bare = Object.assign({}, two, { points: {} }), low = (n, now) => ({ now: T0 + now, point: GRID, side: RIGHT, build }), g1 = wc.onCopy(cap, bare, G('Bag'), low('Bag', 1000)), g2 = wc.onCopy(g1.cap, g1.character, G('Bag'), low('Bag', 3000)), g3 = wc.onCopy(g2.cap, g2.character, G('Bag'), low('Bag', 5000)), g4 = wc.onCopy(cap, bare, G('Top'), Object.assign(low('Top', 1000), { point: P.boots }));
  eq([g1.saved, g1.ask, g2.saved, g3.saved, g3.character.points.boots, g4.saved, g4.character.points.boots], [null, 'boots', 'boots', 'boots', undefined, 'boots', P.boots], 'capture with no saved place: a copy low on the screen needs a second one and teaches no place');
  const bareIdle = Object.assign({}, cap, { savedAt: T0 - 130000 }), i1 = wc.onCopy(bareIdle, bare, G('Top'), Object.assign(low('Top', 1000), { point: P.boots })), i2 = wc.onCopy(i1.cap, i1.character, G('Top'), Object.assign(low('Top', 3000), { point: P.boots })), i3 = wc.onCopy(bareIdle, bare, G('Bag'), low('Bag', 1000)), i4 = wc.onCopy(i3.cap, i3.character, G('Bag'), low('Bag', 3000)), i5 = wc.onCopy(bareIdle, worn, G('New'), { now: T0 + 1000, point: P.boots, side: RIGHT, build });
  eq([i1.saved, i1.ask, i2.saved, i2.character.points.boots, i3.saved, i4.saved, i5.saved], [null, 'boots', 'boots', P.boots, null, null, 'boots'], 'capture with nothing saved for 2 minutes: the second copy counts, one low on the screen never, one on its saved place in a town at once');
  ok(wc.oneSlot(cap, 'belt').slots.join() === 'belt' && wc.oneSlot(cap, 'belt').left.length === cap.slots.length - 1 + cap.left.length && wc.oneSlot(cap, 'jewel9') === null, 'capture of one place: that place alone, none for a place the build has not');
}
let c1 = wc.onCopy(cap, two, gear('Belts', 'B1'), Object.assign({ now: T0 + 5000 }, ctx({}))), c2 = wc.onCopy(c1.cap, c1.character, gear('Belts', 'B2'), Object.assign({ now: T0 + 9000 }, ctx({})));
eq([c1.saved, c1.cap.last, c2.saved, c2.cap.last, ch.itemOf(c2.character.slots.belt).name], ['belt', T0 + 5000, null, T0 + 9000, 'B1'], 'capture: a place that is read takes no other item at its first copy, and every copy counts as activity');

// ---- a capture of the open places ----
let part = two;
for (const [slot, cls] of [['weapon', 'Two Hand Swords'], ['offhand', 'Tower Shields'], ['helmet', 'Helmets'], ['gloves', 'Gloves'], ['boots', 'Boots'], ['belt', 'Belts'], ['amulet', 'Amulets'], ['ring1', 'Rings'], ['ring2', 'Rings']]) part = ch.setSlot(part, slot, gear(cls, 'W ' + slot), { at: T0, source: 'capture' }).character;
part = ch.setSlot(part, 'body', gear('Body Armours', 'W body'), { at: T0, source: 'pass', sure: false }).character;
const some = wc.newCapture(build, T0, part, { open: true, charms: 1 });
eq(some.slots, ['body', 'charm1', 'life', 'mana', 'jewel2'].sort((a, b) => cap.slots.indexOf(a) - cap.slots.indexOf(b)), 'open capture: the likely body armour, the open charm slot, the flasks and the empty jewel socket');
eq([wc.newCapture(build, T0, part, { open: true, charms: 0 }).slots.includes('charm1'), wc.newCapture(build, T0, part).slots.length], [false, cap.slots.length], 'open capture: no charm slot, no charm. The full one asks for every place');
ok(/asks for no gloves\. Not saved\. Copy it again to save it as Gloves\.$/i.test(takes(gear('Gloves', 'Other'), {}, some, part)) && takes(gear('Gloves', 'W gloves'), {}, some, part) === 'gloves', 'open capture: other gloves are not taken, the worn ones are');
ok(!wc.captureView(some, part).complete && wc.captureView(['body', 'charm1', 'life', 'mana', 'jewel2'].reduce((c, s) => wc.skipSlot(c, s), some), part).complete, 'open capture: complete with every place read or skipped');
const js1 = wc.newCapture(build, T0, two), three = Object.assign({}, two, { jewels: { ids: [1, 2, 3], gone: null } }), oneJ = Object.assign({}, two, { jewels: { ids: [1], gone: null } });
eq([wc.sameSlots(js1, build, three).slots.filter((s) => /^jewel/.test(s)), wc.sameSlots(js1, build, oneJ).slots.filter((s) => /^jewel/.test(s)), wc.sameSlots(js1, build, two) === js1], [['jewel1', 'jewel2', 'jewel3'], ['jewel1'], true], 'capture: its jewel places follow the sockets of the tree');

// ---- the swap rule ----
const cat = (n) => gear('Amulets', n, { quality: 'l20' });
const swap = (first, second, o) => { let c = ch.setSlot(ch.newCharacter(), 'amulet', gear('Amulets', 'Worn'), { at: T0, source: 'capture' }).character; let t = wc.newTrack(), r; for (const [k, it] of [first, second].entries()) { r = wc.onItem(t, c, it, Object.assign({ now: T0 + 60000 + k * 2000, point: null, build, level: 93 }, o)); c = r.character; t = r.track; } return [ch.itemOf(c.slots.amulet).name, !!r.ask]; };
eq([swap(gear('Amulets', 'Worn'), cat('New')), swap(cat('New'), gear('Amulets', 'Worn'))].map((x) => x[0]), ['New', 'New'], 'swap: the log replay keeps the rule');
eq([swap(gear('Amulets', 'Worn'), cat('New'), { live: true }), swap(cat('New'), gear('Amulets', 'Worn'), { live: true })[0]], [['Worn', true], 'Worn'], 'swap: a copy in the game changes nothing, the card asks');
eq(swap(gear('Amulets', 'Worn'), cat('New'), { live: true, side: LEFT }), ['Worn', false], 'stash side: an ordinary copy saves nothing');
}

{ // the attack rate minimum by the main weapon of the build. The builds are made up
  const of = (weaponClasses, settings) => ({ weaponClasses, settings }), none = [{ Quarterstaves: 'weapon' }, { Daggers: 'weapon' }, { Bows: 'weapon', Quivers: 'quiver' }, { 'One Hand Swords': 'weapon', Bucklers: 'offhand' }];
  eq(none.map((w) => ch.settingsOf(null, of(w)).weaponApsMin), [null, null, null, null], 'attack rate minimum: none for another weapon');
  eq([{ 'Two Hand Swords': 'weapon', 'Tower Shields': 'offhand' }, { 'One Hand Swords': 'weapon', 'Two Hand Swords': 'weapon' }].map((w) => ch.settingsOf(null, Object.assign(of(w), { profile: { minAps: 1.65, weapons: { use: 'set1', set1: { main: ['Two Hand Swords'] } } } })).weaponApsMin), [1.65, 1.65], 'attack rate minimum: the figure of the profile when the main weapon is one of its own');
  const typed = ch.setSetting(ch.newCharacter(), 'weaponApsMin', '1.3');
  eq(none.map((w) => ch.settingsOf(typed, of(w)).weaponApsMin), [1.3, 1.3, 1.3, 1.3], 'attack rate minimum: a typed figure counts for each build');
  eq([ch.settingsOf(null, of(none[0], { weaponApsMin: 1.4 })).weaponApsMin, ch.settingsOf(ch.setSetting(typed, 'weaponApsMin', ''), of(none[0])).weaponApsMin], [1.4, null], 'attack rate minimum: the figure of the build, and none again after the field is emptied');
}

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
