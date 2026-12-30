'use strict';
// Weapon set passives, jewels, anointment, charms, flasks and Squire gear of a guide: src/guideParts.js, then the pages of the main window with a guide that has them.
// Stand-in for Electron, no window, no request. Run: node scripts/test-guide-parts.js
const fs = require('fs'), path = require('path');
const { REPO, check, until, wait, WAY, folder, start, stop, guide, LINK, run } = require('./lib/state-kit');
const { openApp } = require('./lib/app-page');
const G = require('../src/guideParts'), importer = require('../src/importer'), engine = require('../src/engine'), FM = require('../src/filterMaps'), FG = require('../src/filterGen'), S = require('../src/main/appState');
const js = JSON.stringify, BAD = /undefined|NaN|\[object|\bnull\b|\{\d*\}/;

// ---------- the parts ----------
const stage = (over) => Object.assign({ tree: { main: [1, 2], set1: [2, 3, 4], set2: [5] }, gems: [], items: [], jewels: [] }, over);
async function functions() {
  check('sets: a passive of the main tree counts there only', js(G.setsOf(stage())) === '[{"set":1,"ids":[3,4]},{"set":2,"ids":[5]}]' && js(G.nodesOf(stage())) === '[1,2,3,4,5]', js(G.setsOf(stage())));
  check('sets: none for an old stage or a stage without a tree', js(G.setsOf({ tree: { main: [1] } })) === '[]' && js(G.nodesOf({ tree: null })) === '[]' && js(G.setsOf(null)) === '[]');
  const ph = stage({ jewels: [{ name: 'Emerald', base: 'Emerald', lines: ['12% increased Attack Speed', '+10 to Dexterity'], node: 7 }, { name: 'Test Heart', base: 'Ruby', unique: true, lines: ['Special line'], node: null }], anoint: ['Momentum'],
    squire: { items: [{ slot: 'weapon', name: 'Expert Test Staff', base: 'Expert Test Staff', cls: 'Quarterstaves', lines: ['+5 to Strength'] }, { slot: 'helmet', name: 'Test Crown', base: 'Test Helm', cls: 'Helmets', unique: true, lines: [] }], jewels: [] } });
  const none = G.gearOf(ph, { equipped: {}, taken: new Set(), stats: () => ['Stat'] });
  check('gear: no worn jewel, the socket is not taken', none.jewels.map((j) => j.state).join() === 'open,open' && none.jewels[0].socket === 'open' && none.jewels[1].socket === '', js(none.jewels));
  check('gear: the anointment has its stats, no saved amulet is not known', js(none.anoint.want) === '[{"name":"Momentum","stats":["Stat"]}]' && none.anoint.state === 'unknown', js(none.anoint));
  check('gear: the items of the Squire with slot, class and unique', js(none.squire.map((x) => [x.slot, x.name, x.cls, !!x.unique])) === '[["weapon","Expert Test Staff","Quarterstaves",false],["helmet","Test Crown, Test Helm","Helmets",true]]', js(none.squire));
  check('gear: a stage of an old page has none', G.gearOf({ tree: null, gems: [] }, { equipped: {}, taken: new Set() }) === null);
  const item = (cls, rarity, name, base, ...l) => engine.parseItem(['Item Class: ' + cls, 'Rarity: ' + rarity, name, base, '--------', 'Item Level: 80', '--------', ...l].join('\n'));
  const worn = { jewel: [item('Jewels', 'Rare', 'Test Prism', 'Ruby', '8% increased Attack Speed'), item('Jewels', 'Unique', 'Test Heart', 'Ruby', 'Special line')], amulet: item('Amulets', 'Rare', 'Test Beads', 'Gold Amulet', '+30 to maximum Life', '--------', 'Allocates Momentum (enchant)') };
  const on = G.gearOf(ph, { equipped: worn, taken: new Set([7]), stats: () => [] });
  check('gear: a jewel with some of the lines is a part, a unique counts by its name', js(on.jewels.map((j) => [j.state, j.on, j.hit, j.of, j.socket])) === '[["part","Test Prism",1,2,"taken"],["worn","Test Heart",0,0,""]]', js(on.jewels));
  check('gear: the worn amulet has the anointment', on.anoint.state === 'worn' && js(on.anoint.now) === '["Momentum"]' && G.gearOf(Object.assign({}, ph, { anoint: ['Cleaver'] }), { equipped: worn, taken: new Set() }).anoint.state === 'open', js(on.anoint));
  const uni = (name, base, ...l) => ({ item: item('Jewels', 'Unique', name, base, ...l) }), st = (want, ...w) => G.compare([Object.assign({ unique: true, lines: [] }, want)], w).map((r) => [r.state, r.hit, r.of].join())[0], radius = (n) => 'Passives in Radius of ' + n + ' can be Allocated without being connected to your tree';
  check('gear: a unique jewel with another base is not the one of the guide', st({ name: 'Grand Spectrum', base: 'Emerald' }, uni('Grand Spectrum', 'Ruby', 'Line')) === 'open,0,0' && st({ name: 'Grand Spectrum', base: 'Emerald' }, uni('Grand Spectrum', 'Emerald', 'Line')) === 'worn,0,0' && st({ name: 'Grand Spectrum' }, uni('Grand Spectrum', 'Ruby', 'Line')) === 'worn,0,0');
  check('gear: a unique jewel with other passives is not the one of the guide', st({ name: 'From Nothing', base: 'Diamond', lines: [radius("Zealot's Oath")] }, uni('From Nothing', 'Diamond', radius('Chaos Inoculation'))) === 'part,0,1' && st({ name: 'From Nothing', base: 'Diamond', lines: [radius("Zealot's Oath")] }, uni('From Nothing', 'Diamond', radius('Chaos Inoculation')), uni('From Nothing', 'Diamond', radius("Zealot's Oath"))) === 'worn,1,1' && st({ name: 'Megalomaniac', base: 'Diamond', lines: ['Allocates One', 'Allocates Two'] }, uni('Megalomaniac', 'Diamond', 'Allocates Two', 'Allocates Six')) === 'part,1,2');
  const q = G.squireGear({ phases: [ph, stage()] });
  check('Squire: classes and bases of every stage, a unique gives its class only', js(q) === '{"classes":["Quarterstaves","Helmets"],"bases":["Expert Test Staff"]}', js(q));
}

// ---------- a third ring ----------
async function thirdRing() {
  const C = require('../src/character'), ring = (name) => engine.parseItem(['Item Class: Rings', 'Rarity: Rare', name, 'Gold Ring', '--------', 'Item Level: 80', '--------', '+30 to maximum Life'].join('\n'));
  const make = (slots) => ({ className: 'Duelist', ascendancy: 'Knight', weaponClasses: { 'Two Hand Swords': 'weapon' }, phases: [{ items: slots.map((slot) => ({ slot, name: 'Gold Ring', base: 'Gold Ring', cls: 'Rings', lines: [] })) }] }), three = make(['ring', 'ring2', 'ring3']), two = make(['ring', 'ring2']);
  const wearAll = (b) => ['One Band', 'Two Band', 'Three Band'].reduce((c, n, i) => C.wear(c, ring(n), b, 1000 + i).character, C.setHands(C.newCharacter(), b)), a = wearAll(three), b = wearAll(two);
  check('ring 3: a guide with a third ring has the place', C.slotsFor(three, a).includes('ring3') && !C.slotsFor(two, b).includes('ring3') && js(C.placesOf('ring', a)) === '["ring1","ring2","ring3"]' && js(C.placesOf('ring', b)) === '["ring1","ring2"]');
  check('ring 3: three worn rings are kept, two without the place', js((C.toEquipped(a).ring || []).map((x) => x.name)) === '["One Band","Two Band","Three Band"]' && (C.toEquipped(b).ring || []).length === 2, js((C.toEquipped(a).ring || []).map((x) => x.name)));
  check('ring 3: another guide does not count it', js((C.toEquipped(C.setHands(a, two)).ring || []).map((x) => x.name)) === '["One Band","Two Band"]');
}

// ---------- the texts of the figures ----------
function itemsOfStage() {
  const it = (slot, name, more) => Object.assign({ slot, name, base: '', cls: '', lines: [] }, more), items = [it('weapon', 'Test Dagger', { set: 1, cls: 'Daggers' }), it('offhand', 'Test Targe', { set: 1, cls: 'Bucklers' }), it('weapon', 'Test Maul', { set: 2, cls: 'Two Hand Maces', lines: ['+3 to Level of all Attack Skills'] }), it('ring', 'Ruby Ring'), it('ring2', 'Test Loop', { base: 'Gold Ring', unique: true }), it('charm1', 'Stone Charm'), it('flask1', 'Test Flask')];
  const rows = (mainSet) => G.stageItems({ items, mainSet }).map((r) => r.label + ': ' + r.item);
  check('items of a stage: the main weapon set first, each ring, no charm and no flask', js(rows(2)) === js(['Weapon of set 2: Test Maul', 'Weapon of set 1: Test Dagger', 'Off-hand of set 1: Test Targe', 'Ring 1: Ruby Ring', 'Ring 2: Test Loop, Gold Ring']) && rows()[0] === 'Weapon of set 1: Test Dagger' && rows()[1] === 'Off-hand of set 1: Test Targe', js(rows(2)));
  check('items of a stage: two weapons', js(G.stageItems({ items: [it('weapon', 'A', { cls: 'Daggers' }), it('offhand', 'B', { cls: 'Daggers' }), it('ring', 'C')] }).map((r) => r.label)) === js(['Weapon', 'Second weapon', 'Ring']) && G.stageItems({ items: [] }) === null && G.stageItems({}) === null);
}
async function figures() {
  const of = (sp, more) => S.useOf(Object.assign({ kind: 'minion', skill: 'Skeletal Sniper', spirit: sp }, more)), text = (sp) => of(sp).spirit.minions;
  check('Spirit: one of each minion and the cost of a further one', text({ reserved: 52, each: [{ gem: 'Skeletal Sniper', cost: 30 }] }) === '1 of each: 52 Spirit. Each further Skeletal Sniper: 30' && text({ reserved: 52, each: ['Skeletal Sniper'], further: [{ gem: 'Skeletal Sniper', each: 30, count: 1, typed: false }] }) === '1 of each: 52 Spirit. Each further Skeletal Sniper: 30', text({ reserved: 52, each: [{ gem: 'Skeletal Sniper', cost: 30 }] }));
  check('Spirit: a minion with free ones left', text({ reserved: 57, further: [{ gem: 'Skeletal Warrior', each: 23, count: 1, free: 1 }, { gem: 'Skeletal Sniper', each: 34, count: 1 }] }) === '1 of each: 57 Spirit. Each further Skeletal Warrior: 23 (1 more needs no Spirit), Skeletal Sniper: 34');
  check('Spirit: a number the user has set', text({ reserved: 112, further: [{ gem: 'Skeletal Sniper', each: 30, count: 3, typed: true }] }) === '3 Skeletal Sniper: 112 Spirit. Each further Skeletal Sniper: 30');
  check('Spirit: a minion without a known cost keeps its name in the list', js(of({ reserved: 10, each: ['Test Beast'] }).spirit.each) === '["Test Beast"]' && text({ reserved: 10, each: ['Test Beast'] }) === '' && js(of({ reserved: 52, each: [{ gem: 'Skeletal Sniper', cost: 30 }] }).spirit.each) === '[]');
  check('Spirit: no figure, no text', of(null).spirit === null && S.useOf(null) === null);
  const t = of(null, { kind: 'spell', skill: 'Doom Blast' }).use, row = (o) => S.totalsOf({ gear: { summary: Object.assign({ rate: [2, 2], spirit: null }, o) }, player: { level: 90 }, res: null });
  check('damage: a triggered skill is told by its tags', t.trigger === true && t.skill === 'Doom Blast' && of(null).use.trigger === false, js(t));
  const label = (o) => ((row(o) || { rows: [] }).rows.find((r) => /second/i.test(r.name || r.label || '')) || {});
  check('uses per second: an attack, a spell, a triggered spell', /Attacks per second/.test(js(label({ kind: 'attack', skill: 'Cyclone' }))) && /Uses per second, Comet/.test(js(label({ kind: 'spell', skill: 'Comet' }))) && js(label({ kind: 'spell', skill: 'Doom Blast' })) === '{}', js([label({ kind: 'attack', skill: 'Cyclone' }), label({ kind: 'spell', skill: 'Comet' })]));
}

// ---------- the loot filter ----------
async function filter() {
  const own = { className: 'Duelist', ascendancy: 'Knight', title: 'Test', weaponClasses: { 'Two Hand Swords': 'weapon' }, defences: ['armour'] }, S = { classes: ['Quarterstaves', 'Foci', 'Helmets', 'Two Hand Swords'], bases: ['Expert Test Staff'] };
  const w = FM.wearOf(Object.assign({ squire: S }, own)), before = FM.wearOf(own);
  check('filter: the weapon classes of the Squire stand behind those of the guide', js(w.weapons) === '["Two Hand Swords","Quarterstaves"]' && w.offs.includes('Foci') && !w.weapons.includes('Helmets'), js(w));
  check('filter: its bases count as held and worn', w.bases.held.includes('Expert Test Staff') && w.bases.worn.includes('Expert Test Staff'));
  check('filter: a build without a Squire is as before', js(FM.wearOf(Object.assign({ squire: { classes: [], bases: [] } }, own))) === js(before) && !before.weapons.includes('Quarterstaves'));
  const text = FG.generate(fs.readFileSync(path.join(REPO, 'data', 'neversink-soft.filter'), 'utf8'), [Object.assign({ label: 'P1', accent: '#ffcc00', squire: S }, own)]), out = typeof text === 'string' ? text : text.text;
  check('filter: the header has the local date', out.includes('# Generated: ' + new Date().toLocaleDateString('sv') + ' '), (/# Generated:.*/.exec(out) || [])[0]);
  check('filter: a rule of the own layer names the class of the Squire', /Class [^\n]*"Quarterstaves"/.test(out));
}

// ---------- the pages ----------
const items = [
  { slot: 'charm1', name: 'Thawing Charm', base: 'Thawing Charm', cls: 'Charms', lines: ['Gains 0.15 Charges per Second'] }, { slot: 'charm2', name: 'Nascent Hope', base: 'Thawing Charm', cls: 'Charms', unique: true, lines: [] },
  { slot: 'flask1', name: 'Ultimate Life Flask', base: 'Ultimate Life Flask', cls: 'Life Flasks', lines: ['50% increased Amount Recovered'] }
];
const parts = { items, hosted: {}, jewels: [{ name: 'Emerald', base: 'Emerald', lines: ['12% increased Attack Speed'], node: null }], anoint: ['Raw Power'],
  squire: { items: [{ slot: 'weapon', name: 'Test Staff', base: 'Test Staff', cls: 'Quarterstaves', lines: ['+5 to Strength'] }, { slot: 'ring2', name: 'Test Band', base: 'Gold Ring', cls: 'Rings', unique: true, lines: [] }], jewels: [] } };
async function pages() {
  const make = importer.buildFromPages;
  importer.buildFromPages = (...a) => { const b = make(...a), ph = b.phases[b.phases.length - 1]; Object.assign(ph, JSON.parse(js(parts))); ph.tree.set1 = [WAY[2].id, WAY[3].id]; ph.tree.set2 = [WAY[4].id]; return b; };
  try {
    const dir = folder('pages', { setup: { count: 1, players: [{ urls: [LINK], levels: {} }, { urls: [], levels: {} }] } });
    fs.writeFileSync(path.join(dir, 'userData', 'pages.json'), js({ [LINK]: { fetchedAt: new Date().toISOString(), page: guide() } }));
    const x = await start(dir);
    await until(() => x.m.BUILDS.length && x.page(), 5000);
    const p = openApp(x.stub), text = {};
    await p.wait(200); await p.go('build');
    for (const s of ['character', 'gear', 'flasks', 'gems', 'tree']) { p.click('#bdSubs [data-sub="' + s + '"]'); await p.wait(20); text[s] = p.text('#page').replace(/\n/g, ' | '); }
    const all = Object.values(text).join('\n');
    check('pages: no empty value, no error', !BAD.test(all) && !p.errors.length, (BAD.exec(all) || p.errors)[0]);
    check('steps: charm, jewel or its goal, and anointment of the guide', /\| Charm \| Thawing Charm/.test(text.character) && /\| Anointment \| Raw Power/.test(text.character) && /\| Jewel/.test(text.character), text.character.slice(0, 1500));
    check('gear: jewels, anointment and Squire gear of the guide', /Jewels of the guide \| 0 of 1 worn/.test(text.gear) && /Anointment of the guide/.test(text.gear) && /Squire gear of the guide \| Slot \| Item \| Lines \| Weapon \| Test Staff \| \+5 to Strength \| Ring 2 \| Test Band, Gold Ring \| Unique/.test(text.gear), text.gear.slice(-1500));
    check('flasks: a table of those of the guide, the effects stay', /Charms and flasks of the guide \| 0 of 3 worn/.test(text.flasks) && /Nascent Hope/.test(text.flasks) && /Protection \| Effect/.test(text.flasks), text.flasks.slice(0, 1500));
    check('tree: the points of each weapon set', /2 points to go for this stage\. Weapon set 1: 2 points to go\. Weapon set 2: 1 point to go\./.test(text.tree), text.tree.slice(0, 900));
    p.click('#bdSubs [data-sub="flasks"]'); await p.wait(20);
    const n = p.sent.length, b = p.button('Search', '#bdGuideFlasks');
    p.click(b);
    check('flasks: the search sends the place of the guide', js(p.sent.slice(n)).includes('"guide":"charm1"') && js(p.sent.slice(n)).includes('flaskTrade'), js(p.sent.slice(n)));
    p.click('#bdSubs [data-sub="character"]'); await p.wait(20);
    const dead = [], buttons = p.doc.querySelectorAll('#bdSteps [data-act="stepTrade"]');
    for (const e of buttons) { x.stub.calls.length = 0; p.click(e); await p.wait(5); if (!x.stub.calls.some((c) => c[0] === 'openExternal' && /^https:\/\/www\.pathofexile\.com\/trade2\//.test(c[1]))) dead.push(e.attrs['data-key']); }
    check('steps: each Search of a gear goal opens an address of the trade site', buttons.length > 2 && !dead.length, js([buttons.length, dead]));
    stop(x);
  } finally { importer.buildFromPages = make; }
}
// ---------- a guide with three stages: the pages at the middle one ----------
async function stages() {
  const it = (slot, name, cls, more) => Object.assign({ slot, name, base: name, cls, lines: [] }, more), S1 = ['Early Endgame', 'Mid Endgame', 'Late Endgame'];
  const own = [
    { items: [it('weapon', 'Test Mace', 'One Hand Maces'), it('offhand', 'Test Buckler', 'Bucklers')], set1: [], set2: [] },
    { items: [it('weapon', 'Test Mace', 'One Hand Maces', { lines: ['+5 to Strength'], runes: ['Greater Iron Rune', 'Greater Iron Rune', 'Fox Idol'] }), it('offhand', 'Test Shield', 'Tower Shields'), it('flask1', 'Ultimate Life Flask', 'Life Flasks'), it('charm1', 'Thawing Charm', 'Charms')], set1: [WAY[2].id, 999999991], set2: [WAY[3].id],
      gems: [['Cyclone', ['Rage I']], ['Charged Slash', []], ['War Banner', ['Vitality I']], ['War Banner', []]], hosted: { 'War Banner': 'Cyclone' }, jewels: [{ name: 'Undying Hate', base: 'Timeless Jewel', unique: true, lines: [], unread: 1 }, { name: 'Prism of Belief', base: 'Diamond', unique: true, lines: [] }] },
    { items: [it('weapon', 'Test Staff', 'Quarterstaves')], set1: [WAY[2].id, WAY[3].id, WAY[4].id], set2: [] }
  ];
  const make = importer.buildFromPages;
  importer.buildFromPages = (...a) => { const b = make(...a); b.phases.forEach((ph, k) => { const { set1, set2, ...rest } = JSON.parse(js(own[k])); Object.assign(ph, rest, { classes: { weapon: rest.items[0].cls, ...(rest.items[1] && rest.items[1].slot === 'offhand' ? { offhand: rest.items[1].cls } : {}) } }); Object.assign(ph.tree, { set1, set2, attr: [] }); });
    b.weaponClasses = { 'One Hand Maces': 'weapon', Bucklers: 'offhand', 'Tower Shields': 'offhand', Quarterstaves: 'weapon' }; return b; };
  try {
    const v = guide().variants[0], dir = folder('stages', { setup: { count: 1, players: [{ urls: [LINK], levels: { [LINK + '#Early Endgame']: 1, [LINK + '#Mid Endgame']: 40, [LINK + '#Late Endgame']: 90 } }, { urls: [], levels: {} }] }, players: [{ charName: 'Mainone', nameSeen: true, level: 50 }, { charName: '', level: 1 }] });
    fs.writeFileSync(path.join(dir, 'userData', 'pages.json'), js({ [LINK]: { fetchedAt: new Date().toISOString(), page: guide({ variants: S1.map((title, k) => Object.assign({}, v, { id: String(k + 1), title })) }) } }));
    const x = await start(dir, null, 'filterClasses, filterBuild'), { m } = x;
    await until(() => m.BUILDS.length && x.page(), 5000);
    const p = openApp(x.stub), b = m.BUILDS[0], live = () => engine.phaseFor(b, m.state.players[0].level), read = async (sub) => { p.click('#bdSubs [data-sub="' + sub + '"]'); await p.wait(20); return p.text('#page').replace(/\n/g, ' | '); };
    await p.wait(200); await p.go('build');
    check('stages: the character is in the second one', live() === 1 && b.phases.map((ph) => ph.min).join() === '1,40,90', js([live(), b.phases.map((ph) => ph.min)]));
    // The classes for the loot filters.
    const cls = (lv) => Object.keys(m.filterClasses(b, lv)).join();
    check('filter: the classes of the stage in use and of the later ones', cls(1) === 'One Hand Maces,Bucklers,Tower Shields,Quarterstaves' && cls(50) === 'One Hand Maces,Tower Shields,Quarterstaves' && cls(95) === 'Quarterstaves' && Object.keys(m.filterBuild(b, 0).weaponClasses).join() === cls(50), [cls(1), cls(50), cls(95)].join(' / '));
    const list = b.phases[2].items; delete b.phases[2].items; check('filter: a stage without a list of items: every class of the guide stays', cls(50) === cls(1), cls(50)); b.phases[2].items = list;
    // The Trees window.
    const T = m.treesData().trees[0], notes = (T.notes || []).join(' ');
    check('trees: the weapon sets are those of the stage in use, with its name', /Weapon set 1: 0 of 2 passives of the stage Mid Endgame taken, 1 is not in the tree data\. Weapon set 2: 0 of 1 passives of the stage Mid Endgame taken\./.test(js(T)), (/Weapon set 1[^"]*/.exec(js(T)) || [notes])[0]);
    const took = m.tracker.taken[0]; m.tracker.taken[0] = new Set([WAY[2].id, WAY[3].id, WAY[4].id]);
    const late = js(m.treesData().trees[0]); m.tracker.taken[0] = took;
    check('trees: the weapon sets are those of the stage whose passives are taken', /Weapon set 1: \d of 3 passives of the guide taken/.test(late), (/Weapon set 1[^"]*/.exec(late) || [''])[0]);
    // The pages.
    let gear = await read('gear');
    check('gear: the runes of the guide items', /Runes of the guide \| In the sockets of the guide items \| Slot \| Item \| Runes \| Weapon \| Test Mace \| 2 Greater Iron Rune, Fox Idol/.test(gear), gear.slice(-900));
    check('gear: a jewel with lines the data does not know, and one without lines on the page', /Undying Hate, Timeless Jewel \| The app can not read the lines of the guide/.test(gear) && /Prism of Belief, Diamond \| The guide names no line/.test(gear), gear.slice(-900));
    const goal = gearGoals(m, b).find((g) => /^piece:weapon/.test(g.key));
    check('goal of an item: its runes', !!goal && /Runes of the guide: 2 Greater Iron Rune, Fox Idol/.test(goal.info), js(goal && [goal.text, goal.info]));
    const flasks = await read('flasks'), F = /Charms and flasks of the guide(.*?)Protection/.exec(flasks);
    check('flasks: no search before the character has the level of the item', !!F && /Ultimate Life Flask[^\[]*\| From level 60/.test(F[1]) && p.doc.querySelectorAll('#bdGuideFlasks [data-act="flaskTrade"]').map((e) => e.attrs['data-guide']).join() === 'charm1', [F && F[1], p.doc.querySelectorAll('#bdGuideFlasks [data-act="flaskTrade"]').map((e) => e.attrs['data-guide'])].join());
    const gems = await read('gems');
    const cuts = p.doc.querySelector('#bdMissing').innerHTML;
    check('gems: a skill in two gems says so in the list of gems to cut', /War Banner[^|]*?2 gems: one in Cyclone, one with its own supports/.test(cuts), cuts.slice(0, 900));
    const sheet = await read('character');
    check('stage in use: no line names another stage', !/For the current stage/.test(sheet) && !/This is my stage/.test(sheet), sheet.slice(0, 300));
    x.stub.send('action', x.page(), { type: 'view', pid: 0, idx: 2 }); await p.wait(60);
    const far = await read('character');
    check('another stage open: the next steps and the totals name the stage in use', (far.match(/For the current stage: Mid Endgame \(40 to 89\)\./g) || []).length === 2 && /This is my stage/.test(far), far.slice(0, 900));
    p.click(p.button('This is my stage', '#page')); await p.wait(60);
    const mine = await read('character');
    check('This is my stage: the page follows', live() === 2 && /Chosen by you/.test(mine) && !/For the current stage/.test(mine), mine.slice(0, 500));
    p.click(p.button('Choose by level', '#page')); await p.wait(60);
    check('Choose by level: the level counts again', live() === 1 && !m.state.players[0].ownStage, String(live()));
    const all = [gear, flasks, gems, sheet, far, mine].join(' ');
    check('stages: no empty value, no error', !BAD.test(all) && !p.errors.length, (BAD.exec(all) || p.errors)[0]);
    stop(x);
  } finally { importer.buildFromPages = make; }
}
const gearGoals = (m, b) => require('../src/gearPlan').goalList(b, {}, null, null, undefined, b.phases[1], null);
// ---------- the texts of the Spirit and of the attributes ----------
function spiritTexts() {
  const parts = { rows: [{ name: 'Test Meta', amount: 180, each: 60, n: 3, held: true }, { name: 'Test Aura', amount: 40, set: 1 }], quality: 200, other: 339 }, S2 = Object.assign({ kind: 'attack', skill: 'Cyclone' }, { spirit: { total: 100, reserved: 220, aim: 500, parts } });
  const t = S.useOf(S2).spirit.lines, row = S.totalsOf({ gear: { summary: Object.assign({ rate: null, from: { reserved: 'guide' } }, S2) }, player: { level: 90 }, res: null }).rows.find((r) => r.label === 'Spirit');
  check('Spirit: the parts of the need, the gem quality and the other weapon set', js(t) === js(['Test Meta: 180, 60 for each of 3 skills in it', 'Test Aura: 40, only in weapon set 1', 'Gem quality is not counted. With 20% quality: 200', 'With the other weapon set: 339 there']) && js(row.parts) === js(t), js([t, row]));
  check('Spirit: what the guide asks for', /The guide asks for 500 Spirit or more/.test(row.why), row.why);
  const note = (use) => { const L = { have: 10, low: 10, high: 60 }; return S.splitNote({ known: false, open: 10, from: 'guide', use, str: L, dex: L, int: L }); };
  check('attributes: a guide that names none for the open passives', /The guide does not say which attribute they have\./.test(note({ str: 0, dex: 0, int: 0 })) && !/Assumption/.test(note({ str: 0, dex: 0, int: 0 })) && /Assumption, the split of the guide \(5 Strength/.test(note({ str: 5, dex: 0, int: 5 })), note({ str: 0, dex: 0, int: 0 }));
}
function spiritParts() {
  const led = require('../src/ledger'), piece = (n) => ({ name: 'Test Sceptre', itemClass: 'Sceptres', props: { Spirit: n }, mods: [] }), base = { level: 90, gems: [['War Banner', []]], phase: { gems: [['War Banner', []]], max: 90 }, build: { phases: [{}, {}] }, equipped: { weapon: { name: 'Test Mace', itemClass: 'One Hand Maces', props: {}, mods: [] } }, quest: { spirit: 100, charm_slots: 0, life: 0 }, res: null, tree: null };
  const C = led.model(base), x = led.spiritParts(C, { weapon: piece('100'), second: null, offhand: null });
  check('Spirit: the parts and the total with the other weapon set', x && x.rows.length === 1 && x.rows[0].name === 'War Banner' && x.rows[0].amount > 0 && x.quality < x.rows[0].amount && x.other === 200, js(x));
  check('Spirit: the same total in both sets is no line', led.spiritParts(C, { weapon: piece(''), second: null, offhand: null }).other === undefined && led.spiritParts(C, null).other === undefined);
  const aim = (phase, address) => (led.totals(led.model(Object.assign({}, base, { phase: Object.assign({ gems: base.gems }, phase), profile: { kind: 'attack', skill: 'War Banner', address, spirit: { need: 500, want: true } } }))).spirit || {}).aim;
  check('Spirit: the figure the page asks for counts for each stage after the campaign', aim({ max: 90 }, 'x') === 500 && aim({ max: 64 }, 'x') === undefined && aim({ max: 90 }) === undefined, js([aim({ max: 90 }, 'x'), aim({ max: 64 }, 'x'), aim({ max: 90 })]));
}
run([functions, itemsOfStage, thirdRing, figures, spiritTexts, spiritParts, filter, pages, stages]);
