'use strict';
// Checks of src/scanFit.js and of the readers for the character panel and the globes in src/screenRead.js, with the tree, the
// gear and the panel figures of scripts/test-ledger.js. No file is written, no window, no request.
// Run: node scripts/test-scan-fit.js
const F = require('./test-ledger');
const L = require('../src/ledger');
const SF = require('../src/scanFit');
const SR = require('../src/screenRead');

let failed = 0, passed = 0;
const js = JSON.stringify;
const ok = (c, name, got) => { if (c) passed++; else { failed++; console.log('FAIL ' + name + (got === undefined ? '' : ': ' + js(got))); } };
const pts = (r) => r.sheet && r.sheet.split && ['str', 'dex', 'int'].map((k) => r.sheet.split.pts[k].join('-')).join(' ');

// ---------- the text of a screen ----------
const s1 = SR.readCharSheet('Fire Resistance 79%\nCold Resistance 81%\nLightning Resistance 80%\nChaos Resistance 79%\nStrength 141\nDexterity 113\nIntelligence 63\nLife 2,466\nMana 1,528\nEnergy Shield 99');
ok(js(s1.attrs) === js({ str: 141, dex: 113, int: 63 }) && s1.life === 2466 && s1.mana === 1528 && s1.res.cold === 81, 'panel text: figures with a thousands separator, Mana', s1);
const none = SR.readCharSheet('Life\n2466/2466\nMana\n528/528\nSpirit\n7/169');
ok(!none || (none.life == null && none.spirit == null), 'panel text: the half of a pair is no figure of the panel', none);
const h = (t, level) => { const r = SR.readHud(t, { level: level || 93 }); return ['life', 'mana', 'spirit'].map((k) => (r[k] ? r[k].now + '/' + r[k].max : '-')).join(' '); };
ok(h('Life\n2,245/2,444\nMana\n518/529\nSpirit\n7/169') === '2245/2444 518/529 7/169', 'globes: label and figures on two lines', h('Life\n2,245/2,444\nMana\n518/529\nSpirit\n7/169'));
ok(h('Life 2466/2466\nMana 528/528') === '2466/2466 528/528 -', 'globes: on one line');
ok(h('Life 246/246\nMana 52/52') === '- - -', 'globes: a figure under the least of the level is not taken', h('Life 246/246\nMana 52/52'));
ok(h('Life 2466/2466\nLife 2486/2486') === '- - -', 'globes: two figures for one label are not taken', h('Life 2466/2466\nLife 2486/2486'));
ok(h('Mana -694/7-2\n2460/2460') === '- - -', 'globes: a label with a damaged figure takes no other figure', h('Mana -694/7-2\n2460/2460'));
ok(h('Spirit 7116') === '- - -' && h('EMana 758') === '- - -' && h('') === '- - -', 'globes: one number with no pair is not taken');

// ---------- the formulas against panels that were read ----------
const tree = F.treeOf(null), quest = F.REWARDS, item = F.item;
const old = Object.assign(F.wornSet(), { gloves: item('SOUL_CARESS_BOUGHT'), ring: [item('HONOUR_LOOP'), item('SOUL_KNUCKLE_OLD')] });
const base = (eq, level) => SF.baseOf({ tree, gear: L.gearSums(eq), quest, level: level || 93 });
const f1 = SF.figuresAt(base(old), { str: 23, dex: 1, int: 3 });
ok(js(f1) === js({ str: 141, dex: 113, int: 63, life: 2466, mana: 528 }), 'formulas: the five figures of the panel of level 93', f1);
const scan = (sheet, o) => SF.readScan(Object.assign({ sheet, hud: null, equipped: old, tree, quest, level: 93, at: 1000, missing: [], unsure: [], prev: null }, o));
const PANEL = { attrs: { str: 141, dex: 113, int: 63 }, life: 2466, mana: 528 };
const all = scan(PANEL);
ok(pts(all) === '23-23 1-1 3-3' && js(all.sheet.split.by) === js(['str', 'dex', 'int', 'life', 'mana']) && !all.refused.length && !all.notes.length && js(all.sheet.nodes) === js({ str: 23, dex: 1, int: 3 }), 'panel: every figure fits, one split', all);
for (const s of [23, 12, 0, 27, 7]) for (const i of [0, 3, 6, 15]) if (s + i <= 27) {
  const n = { str: s, dex: 27 - s - i, int: i }, f = SF.figuresAt(base(old), n), r = scan({ attrs: { str: f.str, dex: f.dex, int: f.int }, life: f.life, mana: f.mana }), g = scan(null, { hud: { life: { now: 1, max: f.life }, mana: { now: 1, max: f.mana } } });
  ok(js(r.sheet.nodes) === js(n) && js(g.sheet.nodes) === js(n), 'every split is found from the panel and from Life and Mana: ' + js(n), [r.sheet.nodes, g.sheet.nodes]);
}

// ---------- a figure that was read wrong ----------
const bad = (a, o) => scan(Object.assign({}, PANEL, { attrs: Object.assign({}, PANEL.attrs, a) }, o));
const b1 = bad({ dex: 1130 });
ok(pts(b1) === '23-23 1-1 3-3' && b1.sheet.attrs.dex === undefined && /^Dexterity 1130 is out of the range/.test(b1.refused[0]), 'out of range: refused, the other figures give the split', b1.refused);
const b2 = bad({ str: 147 });
ok(pts(b2) === '23-23 1-1 3-3' && b2.sheet.attrs.str === undefined && b2.refused.some((t) => /^Strength 147 does not fit/.test(t)), 'one wrong attribute among five figures: refused, the split of the other four', [pts(b2), b2.refused]);
const b3 = scan({ attrs: { str: 147, dex: 118, int: 63 } });
ok(!b3.sheet && /no split of the attribute passives gives these/.test(b3.refused[0]), 'one or two of three attributes wrong: which one is not known, nothing is taken', b3);
const b8 = scan({ attrs: { str: 141, dex: 118, int: 63 } }), b9 = scan({ attrs: { str: 147, dex: 113, int: 63 } });
ok(!b8.sheet && !b9.sheet, 'the sum of the attributes has to fit gear and passives', [b8, b9]);
const b4 = scan({ attrs: { str: 141 } }), b5 = scan({ res: { fire: 748, cold: 81, lightning: 80 } }), b6 = scan({ res: { fire: 79, cold: 11, lightning: 80, chaos: 79 } }, { estimate: { res: { fire: 78, cold: 80, lightning: 79, chaos: 79 } } });
ok(pts(b4) === '23-23 0-4 0-4' && b4.sheet.attrs.str === 141 && Object.keys(b4.sheet.attrs).length === 1, 'one attribute: it names its passives, the others stay open', b4.sheet);
ok(b5.sheet.res.fire === undefined && b5.sheet.res.cold === 81 && /748% is no possible figure/.test(b5.refused[0]), 'resistance: an impossible figure is refused, the others are taken', b5);
ok(b6.sheet.res.cold === undefined && b6.sheet.res.fire === 79 && /^Cold resistance 11% is too far from 80%/.test(b6.refused[0]), 'resistance: a figure far from gear, passives and rewards is refused', b6);
// Resistances that are refused only because of the estimate stay in the scan apart: the page shows both figures and the player can use them.
{
  const low = { estimate: { res: { fire: -29, cold: 70, lightning: 10, chaos: 0 } } }, far = scan({ res: { fire: 75, cold: 75, lightning: 75, chaos: 10 } }, low), one = scan({ res: { fire: 75, cold: 75, lightning: 20, chaos: 10 } }, low), S = far.sheet || {}, use = SF.useRead || ((x) => x), used = use(S) || {};
  ok(js((S.resOff || {}).off) === js(['fire', 'lightning']) && js(S.resOff.res) === js({ fire: 75, cold: 75, lightning: 75, chaos: 10 }) && js(S.res) === js({ cold: 75, chaos: 10 }) && far.refused.length === 2, 'resistance: the refused figures stay apart from the read ones', S);
  ok(js(used.res) === js({ fire: 75, cold: 75, lightning: 75, chaos: 10 }) && !used.resOff && used.at === 1000 && !(used.refused || []).length && js(used.gearRes) === js(S.gearRes), 'resistance: the player says that they are right, they count as read', used);
  const later = (o, res) => scan({ res: Object.assign({ fire: 75, cold: 75, lightning: 75, chaos: 10 }, res) }, Object.assign({ prev: used, at: 2000 }, low, o)), same = later(), less = later({ equipped: Object.assign({}, old, { ring: [] }) }), wrong = later({}, { fire: 7 });
  ok(js([same, less].map((r) => (r.sheet.resOff || {}).off || [])) === '[[],[]]' && same.sheet.res.fire === 75 && js((wrong.sheet.resOff || {}).off) === js(['fire']), 'resistance: after it a later scan with the same figures is taken, a wrong figure is not', [same.sheet, less.sheet, wrong.sheet]);
  const none = scan({ res: { fire: 75, lightning: 75 } }, low), again = scan({ res: { fire: -20, cold: 70, lightning: 12 } }, Object.assign({ prev: S }, low)), U = use(none.sheet) || {};
  ok(!!none.sheet && !none.sheet.at && !none.sheet.res && !none.took.length && U.at === 1000 && U.level === 93 && js(U.res) === js({ fire: 75, lightning: 75 }), 'resistance: a scan with refused figures only is no scan, its figures are kept', none);
  ok(again.sheet.res.fire === -20 && !again.sheet.resOff && js((one.sheet.resOff || {}).off) === js(['fire']) && one.sheet.res.lightning === 20, 'resistance: the next scan that fits ends them', again.sheet);
  const clean = SF.cleanSheet(JSON.parse(js(S))), broken = SF.cleanSheet(Object.assign(JSON.parse(js(S)), { resOff: { off: ['fire'], res: { cold: 1 } } }));
  ok(js(clean.resOff) === js(S.resOff) && !broken.resOff && js(broken.res) === js(S.res) && !!(SF.sheetNow(S, 93) || {}).resOff && !(SF.sheetNow(Object.assign({}, S, { resOff: Object.assign({}, S.resOff, { resLevel: 40 }) }), 60) || {}).resOff, 'resistance: the saved part has its shape and its level', clean);
  const bare = scan({ res: { fire: 75, cold: 75, lightning: 75 } }, Object.assign({ tree: null }, low));
  ok(!!bare.sheet && js(bare.sheet.res) === js({ fire: 75, cold: 75, lightning: 75 }) && !bare.refused.length, 'resistance: with no passive known no figure is measured against the estimate', bare);
}
const sp = (v) => scan({ spirit: v });
ok(!sp(7116).sheet && !sp(23).sheet && sp(169).sheet.spirit === 169, 'Spirit: 7116 and 23 are refused, 169 is taken');
ok(!scan(PANEL, { equipped: Object.assign({}, old, { amulet: item('CATACLYSM') }), missing: [] }).sheet || scan(PANEL, { equipped: Object.assign({}, old, { amulet: item('CATACLYSM') }) }).refused.length > 0, 'a changed amulet: the attributes that do not fit are named');
const b7 = scan(PANEL, { equipped: F.wornSet() });
ok(pts(b7) === '23-23 1-1 3-3' && b7.notes.length === 1 && /^Life 2466 was read\. The saved items and the passives give 2514/.test(b7.notes[0]), 'a ring and gloves that changed after the scan: the attributes decide, a note names the Life', b7.notes);

// ---------- Life and Mana over the globes ----------
const hud = (life, mana) => ({ life: { now: 1, max: life }, mana: mana == null ? null : { now: 1, max: mana } });
const g1 = scan(null, { hud: hud(2466, 528) }), split = (sheet, t, x) => SF.splitNow(Object.assign({ tree: t || tree, sheet }, x));
ok(pts(g1) === '23-23 1-1 3-3' && split(g1.sheet).from === 'globes' && split(g1.sheet).known && split(all.sheet).from === 'panel', 'globes: with sure items they give the split, the source says so', split(g1.sheet));
const g2 = scan(null, { hud: hud(2466, 528), equipped: F.wornSet(), unsure: ['ring2'] }), n2 = split(g2.sheet);
ok(n2.from === 'likely' && !n2.known && js(n2.pts) === js({ str: [0, 27], dex: [0, 27], int: [0, 27] }) && n2.unknown === 27 && n2.use.str === g2.sheet.split.use.str, 'globes: an item that is not sure makes the split an assumption', n2);
const fo = SF.figuresAt(base(old), { str: 20, dex: 5, int: 2 }), g3 = scan(null, { hud: hud(fo.life, fo.mana), prev: all.sheet }), g4 = scan(null, { hud: hud(2466, 528), prev: all.sheet, at: 2000 });
ok(js(g3.sheet.split) === js(all.sheet.split) && /another split than the last panel scan/.test(g3.refused[0]), 'globes: they do not replace the split of a panel', g3.refused);
ok(js(g4.sheet.split) === js(all.sheet.split) && split(g4.sheet).from === 'panel' && !g4.took.includes('attribute passives'), 'globes: the same split keeps the source of the panel', split(g4.sheet));
ok(js(scan(null, { hud: hud(2466, 528), prev: g1.sheet, unsure: ['belt'] }).sheet.split) === js(g1.sheet.split), 'globes: an item that is not sure does not weaken a sure split');
const g5 = scan(null, { hud: hud(2463, 528) });
ok(!g5.sheet || (!g5.sheet.split && /no split of the attribute passives/.test(g5.refused.join())), 'globes: a Life no split gives: no split', g5);
const g6 = scan(null, { hud: hud(2466), missing: ['amulet'] });
ok(!g6.sheet.split && g6.sheet.life === 2466, 'globes: with a place with nothing saved Life alone gives no split', g6);
ok(!scan(null, { hud: hud(24660, 100) }).sheet, 'globes: figures out of range are not taken');

// ---------- after the scan ----------
const less = (ids) => F.TAKEN.filter((x) => !ids.includes(x)), treeWith = (list) => L.readTree(F.TREE, list, { cls: 'Duelist', base: [11, 11, 7], ascendancy: 'Knight', asc: F.ASC, nodes: null });
const id = tree.attrIds[0], gear = L.gearSums(old), rng = (sheet, t, x) => { const s = split(sheet, t, Object.assign({ gear }, x)); return Object.assign(SF.rangeOf({ tree: t || tree, gear, split: s }), { s }); };
const k0 = rng(all.sheet);
ok(k0.known && js(k0.have) === js(PANEL.attrs) && js(k0.low) === js(k0.high), 'kept: no change, the totals of the scan', k0);
const t1 = treeWith(less([id])), k1 = rng(all.sheet, t1);
ok(t1.count === 26 && !k1.known && k1.low.str === 136 && k1.high.str === 141 && k1.low.dex === 108 && k1.high.dex === 113 && k1.high.int === 63 && k1.low.int === 58, 'a refunded passive: one of the three falls by 5', k1);
const again = SF.nodeChosen(all.sheet, id, 2000), k2 = rng(again);
ok(!k2.known && k2.low.str === 136 && k2.high.str === 146 && k2.have.str === 141 && k2.s.unknown === 1, 'an attribute chosen again: this passive is open, the others stay', k2);
ok(SF.nodeChosen(all.sheet, id, 500) === all.sheet && SF.nodeChosen(all.sheet, 1, 2000) === all.sheet, 'a line from before the scan and a passive that is not taken change nothing');
const k3 = rng(scan({ attrs: { str: 136, dex: 118, int: 63 } }, { prev: again, at: 3000 }).sheet);
ok(k3.known && k3.have.str === 136 && k3.have.dex === 118, 'the next scan names it', k3);
const from1 = scan({ attrs: { str: 136, dex: 113, int: 63 } }, { tree: t1, at: 1000 }).sheet, k4 = rng(from1, tree), k5 = rng(from1, tree, { marks: { [id]: 's' } });
ok(!k4.known && k4.low.str === 136 && k4.high.str === 141 && k5.known && k5.have.str === 141, 'a passive taken after the scan: open, or known with the mark of the user', [k4, k5]);
const worn2 = Object.assign({}, old, { amulet: item('CATACLYSM') }), g0 = L.gearSums(worn2), r2 = SF.rangeOf({ tree, gear: g0, split: split(all.sheet) });
ok(r2.known && r2.have.str === 141 - (gear.stats.str || 0) + (g0.stats.str || 0) && r2.have.dex === 113 - (gear.stats.dex || 0) + (g0.stats.dex || 0), 'changed gear moves the totals by its own change', r2.have);

// ---------- nothing was read ----------
const e0 = split(null), e1 = SF.rangeOf({ tree, gear, split: e0 });
ok(!e0.known && e0.unknown === 27 && e0.from === null && js(e1.low) === js({ str: 26, dex: 108, int: 48 }) && e1.high.str === 26 + 135, 'no scan: gear and fixed passives to all open passives', e1);
const guided = F.treeOf(null); guided.attrIds.forEach((x, i) => { guided.guideOf[x] = i < 12 ? 'str' : i < 21 ? 'dex' : 'int'; });
const e2 = split(null, guided);
ok(!e2.known && e2.from === 'guide' && js(e2.use) === js({ str: 12, dex: 9, int: 6 }), 'no scan: the guide gives the assumption and no total', e2);
const e3 = split(null, guided, { gear, floor: { str: 86, dex: 0, int: 0 } }), e4 = split(null, guided, { gear, floor: { str: 130, dex: 0, int: 0 } });
ok(e3.pts.str[0] === 12 && e4.pts.str[0] === 21 && e4.use.str === 21 && e4.pts.dex[1] === 6, 'the need of worn items and of gems with a known level is the lower limit', [e3, e4]);
const e5 = split(null, guided, { marks: Object.fromEntries(guided.attrIds.map((x, i) => [x, i < 20 ? 's' : 'd'])) });
ok(e5.known && e5.use.str === 20 && e5.from === 'marks', 'every passive named by the user: known', e5);

// ---------- a place that had nothing at the scan ----------
const bare = Object.assign({}, old); delete bare.amulet;
const p1 = scan(PANEL, { equipped: bare, missing: ['amulet'] });
const p2 = SF.fillScan(p1.sheet, [{ place: 'amulet', slot: 'amulet', item: old.amulet }], tree);
ok(js(SF.openPlaces(p1.sheet)) === '["amulet"]' && !SF.openPlaces(p2).length && js(p2.nodes) === js({ str: 23, dex: 1, int: 3 }), 'filled: the piece joins the gear of the scan and the split is solved again', [p1, p2.nodes]);
const p3 = scan(null, { hud: hud(2466, 528), equipped: bare, missing: ['amulet'] }), p4 = SF.fillScan(p3.sheet, [{ place: 'amulet', slot: 'amulet', item: old.amulet }], tree);
ok(js(p4.nodes) === js({ str: 23, dex: 1, int: 3 }) && split(p4).from === 'globes', 'filled: Life and Mana give the split after the last piece is read', [p3, p4.nodes]);
ok(SF.fillScan(all.sheet, [{ place: 'amulet', slot: 'amulet', item: old.amulet }], tree) === all.sheet, 'filled: a place that was saved at the scan changes nothing');

// ---------- a scan does not weaken what is known ----------
const at = (n, eq) => SF.figuresAt(base(eq || old), n), gHud = (n, x) => scan(null, Object.assign({ hud: hud(at(n).life, at(n).mana) }, x));
// One attribute passive is refunded after a panel scan with 23, 1 and 3.
const w1 = gHud({ str: 22, dex: 1, int: 3 }, { tree: t1, prev: all.sheet, at: 2000 }), wk = rng(w1.sheet, t1);
ok(wk.known && wk.have.str === 136 && wk.s.from === 'panel' && w1.took.includes('attribute passives') && w1.sheet.life === at({ str: 22, dex: 1, int: 3 }).life, 'after a refund: Life and Mana name the passive that went, the source stays the panel', [wk, w1.took]);
const w2 = gHud({ str: 22, dex: 1, int: 3 }, { tree: t1, prev: all.sheet, at: 2000, unsure: ['belt'] }), wk2 = rng(w2.sheet, t1);
ok(js(w2.sheet.split) === js(all.sheet.split) && wk2.s.from === 'panel' && wk2.s.unknown === 1 && wk2.low.str === 136 && wk2.high.str === 141, 'after a refund, with an item that is not sure: the split of the panel stays, one passive is open', wk2);
const w3 = gHud({ str: 15, dex: 8, int: 3 }, { tree: t1, prev: all.sheet, at: 2000 });
ok(js(w3.sheet.split) === js(all.sheet.split) && /another split than the last panel scan, not used/.test(w3.refused[0]) && w3.sheet.life === 2466, 'after a refund: Life and Mana of another split are refused, the Life of the panel stays', [w3.refused, w3.sheet.life]);
const w4 = scan(null, { hud: hud(2219, 528), prev: all.sheet, at: 2000 }), w5 = scan(null, { hud: hud(2219), prev: all.sheet, at: 2000 });
ok([w4, w5].every((r) => r.sheet.life === 2466 && js(r.sheet.split) === js(all.sheet.split) && /^Life 2219.*no split of the attribute passives gives/.test(r.refused[0]) && !r.took.includes('Life')), 'a Life over the globes that no split gives does not replace the Life of the panel, a text names it', [w4.refused, w5.refused]);
const w6 = scan(null, { hud: hud(2219, 528) }), w7 = scan(null, { hud: hud(2230, 528), prev: w6.sheet }), w8 = scan(null, { hud: hud(2219, 528), prev: Object.assign({}, all.sheet, { level: 40, lifeLevel: 40 }), level: 50 });
ok(w6.sheet.life === 2219 && w6.sheet.lifeFrom === 'read' && w7.sheet.life === 2230 && w8.sheet.life === 2219, 'with no confirmed Life, or one of a lower level, the figure over the globes is taken', [w6.sheet.life, w7.sheet.life, w8.sheet.life]);
const w9 = scan({ attrs: { str: 146 } }, { prev: all.sheet, at: 2000 }), w10 = scan({ attrs: { str: 141 } }, { prev: all.sheet, at: 2000 }), w11 = scan({ attrs: { str: 143 } }, { prev: all.sheet, at: 2000 });
ok(js(w9.sheet.split) === js(all.sheet.split) && js(w9.sheet.attrs) === js(PANEL.attrs) && /^Strength 146: another split than the last panel scan, not used/.test(w9.refused[0]), 'one attribute alone does not replace a known split', w9.refused);
ok(js(w10.sheet.split) === js(all.sheet.split) && !w10.refused.length && js(w11.sheet.split) === js(all.sheet.split) && /^Strength 143: no split of the attribute passives gives it/.test(w11.refused[0]), 'one attribute alone: the same split changes nothing, an impossible figure is named', w11.refused);
const w12 = scan({ attrs: { str: 136 } }, { prev: again, at: 3000 }), wk12 = rng(w12.sheet);
ok(wk12.have.str === 136 && wk12.low.str === 136 && wk12.high.str === 136 && wk12.high.dex === 118 && wk12.high.int === 68 && wk12.low.dex === 113 && wk12.s.from === 'panel', 'one attribute after a passive that was chosen again: it narrows what is open', wk12);
ok(scan({ attrs: { str: 136, dex: 118, int: 63 } }, { prev: all.sheet, at: 3000 }).sheet.nodes.str === 22, 'three attributes of a panel replace the split of before');

// ---------- a jewel that is saved after the scan ----------
const jewelOf = (name, line, level) => require('../src/engine').parseItem('Item Class: Jewels\nRarity: Rare\n' + name + '\nRuby\n--------\nItem Level: ' + (level || 80) + '\n--------\n{ Prefix Modifier "Made" (Tier: 1) }\n' + line);
const LIFE_JEWEL = jewelOf('Pain Shard', '6% increased maximum Life'), FIRE_JEWEL = jewelOf('Doom Star', '+10% to Fire Resistance');
const RES4 = { fire: 79, cold: 81, lightning: 80, chaos: 79 }, j0 = scan(Object.assign({ res: RES4 }, PANEL), { missing: ['jewel1', 'jewel2'] }), items = {}, now = (sheet) => SF.fillNow(sheet, (p) => items[p] || null, tree);
ok(js(j0.sheet.nodes) === js({ str: 23, dex: 1, int: 3 }) && now(j0.sheet) === j0.sheet, 'a scan with two jewels that are not saved: the split is known, no jewel changes nothing', j0.sheet.nodes);
items.jewel1 = LIFE_JEWEL; const j1 = now(j0.sheet);
ok(js(j1.nodes) === js({ str: 23, dex: 1, int: 3 }) && js(j1.solve.base) === js(j0.sheet.solve.base) && j1.lifePct === j0.sheet.lifePct && js(SF.openPlaces(j1)) === '["jewel2"]', 'a jewel whose Life does not fit the scan counts as put in later: the split and the figures of the scan stay', [j1.nodes, j1.lifePct]);
const gl0 = scan(null, { hud: hud(2466, 528), missing: ['jewel1', 'jewel2'] }), gl1 = now(gl0.sheet);
ok(js(gl0.sheet.nodes) === js({ str: 23, dex: 1, int: 3 }) && js(gl1.nodes) === js(gl0.sheet.nodes), 'the same with a split from Life and Mana', gl1.nodes);
items.jewel2 = FIRE_JEWEL; const j2 = now(j1);
ok(j2.gearRes.fire === j0.sheet.gearRes.fire + 10 && !SF.openPlaces(j2).length && js(j2.nodes) === js(j1.nodes), 'a jewel that fits was worn at the scan: its resistance is part of the scan', j2.gearRes);
delete items.jewel2; const j3 = now(j2), j3b = now(JSON.parse(js(j2)));
ok(j3.gearRes.fire === j0.sheet.gearRes.fire && js(SF.openPlaces(j3)) === '["jewel2"]' && js(j3b.gearRes) === js(j3.gearRes) && now(j3) === j3, 'the jewel is taken out again: its place is open again, after a restart too', j3.gearRes);
items.jewel2 = jewelOf('Rage Eye', '+7% to Fire Resistance'); const j4 = now(j3), was4 = items.jewel2; items.jewel2 = FIRE_JEWEL;
ok(j4.gearRes.fire === j0.sheet.gearRes.fire + 7 && now(j4) === j4, 'a jewel in the place of the first one: the first one stays in the scan', [j4.gearRes, was4.name]);
const j5 = scan({ res: Object.assign({}, RES4, { fire: 75 }) }, { prev: j4, at: 5000 }).sheet; delete items.jewel2; const j6 = now(j5);
ok(j5.res.fire === 75 && j6.res.fire === 75 && j6.gearRes.fire === j5.gearRes.fire && !j6.resMissing.length && j6.solve.missing.includes('jewel2'), 'a later scan of the resistances is kept when the jewel is taken out', [j6.res, j6.gearRes, j6.solve.missing]);
items.jewel2 = FIRE_JEWEL; const j7 = SF.nodeChosen(now(j1), id, 2000); delete items.jewel2;
ok(!split(now(j7)).known && split(now(j7)).unknown === 1, 'a passive that was chosen again stays open when a jewel is taken out', split(now(j7)));
// A jewel that explains the figures: Life fits with it only.
const jl = L.gearSums(Object.assign({}, old, { jewel: [LIFE_JEWEL] })), jf = SF.figuresAt(SF.baseOf({ tree, gear: jl, quest, level: 93 }), { str: 23, dex: 1, int: 3 });
for (const k of Object.keys(items)) delete items[k];
const j8 = scan({ attrs: PANEL.attrs, life: jf.life, mana: jf.mana }, { missing: ['jewel1'] }); items.jewel1 = LIFE_JEWEL; const j9 = now(j8.sheet);
ok(jf.life > 2500 && j9.solve.base.gear.life_pct === j8.sheet.solve.base.gear.life_pct + 6 && j9.split.by.includes('life') && js(j9.nodes) === js({ str: 23, dex: 1, int: 3 }), 'a jewel that gives the Life of the scan was worn at the scan', [jf.life, j9.split]);

// ---------- a damaged saved sheet ----------
const works = (s) => { const c = SF.cleanSheet(s); split(c); SF.openPlaces(c); scan(null, { hud: hud(2466, 528), prev: c }); now(c); return c; };
const full1 = JSON.parse(js(j2));
ok(js(works(full1)) === js(full1), 'saved sheet: a whole one stays as it is');
for (const [name, x] of Object.entries({ 'split {}': { split: {} }, 'split.ids null': { split: Object.assign({}, full1.split, { ids: null }) }, 'split.pts missing': { split: { ids: [1] } }, 'split as text': { split: 'x' }, 'solve {}': { solve: {} }, 'solve.base null': { solve: Object.assign({}, full1.solve, { base: null }) }, 'resMissing as text': { resMissing: 'jewel1' }, 'fills null': { fills: null }, 'open as text': { open: 'x' }, 'nodes {}': { nodes: {} }, 'res with text': { res: { fire: 'x' } }, 'Life as text': { life: '2466' } })) {
  let c = null, why = ''; try { c = works(Object.assign({}, full1, x)); } catch (e) { why = e.message; }
  ok(c && !why && c.spirit === full1.spirit && ((c.split && split(c).known) || !c.split), 'saved sheet with ' + name + ': the other parts are read', why || c);
}
ok(SF.cleanSheet('x') === null && SF.cleanSheet(null) === null && SF.cleanSheet([]) === null, 'saved sheet: no sheet');

// ---------- levels ----------
const res = { res: { fire: 40 }, resLevel: 40, life: 900, lifeLevel: 40, spirit: 60, level: 40, attrs: { str: 1 } };
ok(!SF.sheetNow(res, 42).res && SF.sheetNow(res, 41).res && !SF.sheetNow(res, 42).life && !SF.sheetNow(res, 42).attrs && SF.sheetNow(null, 5) === null, 'a scan of a lower level ends while the campaign penalty grows');
ok(SF.sheetNow(Object.assign({}, res, { resLevel: 80, lifeLevel: 80, level: 80 }), 94).res.fire === 40, 'from level 70 on it stays');

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
