'use strict';
// What a screen scan says about the character, checked against the passive tree and the worn gear, and how many attribute
// passives went to each attribute. Pure functions: data in, data out.
//   readScan(o)            one scan: the values that fit, the split of the attribute passives, the refused values
//   fillScan(sheet, list)  a piece that was not read at the scan is read now: the scan is solved again with it
//   fillNow(sheet, itemAt)  the same for the worn items of now. A piece that is taken out again leaves the scan
//   useRead(sheet)         the player says that the refused resistances of the last scan are right: they count as read
//   cleanSheet(saved)      a saved sheet with the parts that have their shape
//   nodeChosen(sheet, id, at)  an attribute passive got another attribute or was refunded at this time
//   refit(sheet, o)        attributes that did not fit the saved gear at the scan, with the gear of now
//   openPlaces(sheet)      the places that had nothing saved at the scan
//   splitNow(o)            the split now: a range for each attribute and the numbers that are assumed
//   rangeOf(o)             attribute totals from the split: { have, low, high, known }
//   sheetNow(sheet, level) the parts of a scan that still count at this level
//
// Life = (16 + 12 x level + Life of rewards, gear and passives + Strength x 2, x 1 with Giant's Blood) x (1 + increased)
// Mana = (30 + 4 x level + Mana of gear and passives + Intelligence x 2) x (1 + increased)
//   12 and 4 for each level: Path of Building PoE2, src/Data/Misc.lua. Both formulas give the exact figure of four character panels
//   of 2026-12-26 and 2026-12-27 at level 93 with the logged gear. The quest row "5% increased Maximum Mana" is not in the Mana of the panels.
//   Level 94 and over is not measured.
// So the maximum of Life and of Mana over the globes names the Strength and the Intelligence passives. The Dexterity
// passives are the rest of the taken attribute passives.
const L = require('./ledger');
const { kindOf, itemOf } = require('./character');

const ATTR = ['str', 'dex', 'int'];
const NAME = Object.assign({ life: 'Life', mana: 'Mana', spirit: 'Spirit' }, L.ATTR_NAME);
const NODE = 5;
const LETTER = { s: 'str', d: 'dex', i: 'int' };
const RES = ['fire', 'cold', 'lightning', 'chaos'];
const RES_LEAST = -60, RES_MOST = 90; // the campaign penalty with no resistance, the highest maximum
const LIST_MOST = 250;     // attribute points a set of gear can give
const RES_OFF = 25;        // points a read resistance can be away from the estimate: jewels, charms and rewards that are not known
const SPIRIT_OFF = 45;     // the same for Spirit: one quest reward
const DONE = 70;           // from this level on the campaign penalty stays (ledger.CAMPAIGN_LEVEL)
const round = Math.round;
const sumOf = (o) => ATTR.reduce((s, k) => s + o[k], 0);
const isJewel = (place) => /^jewel/.test(place);
// Slots whose piece can change a figure of the scan. A charm or flask changes none.
const counts = (place) => !/^(?:charm|life$|mana$|weapon[34]b?$|offhand3b?$|.*Extra$)/.test(place);

// ---------- the figures of a character ----------
// What the formulas need of the gear and the passives. o: { tree, gear: gearSums(), quest, level }.
const KEYS = ['str', 'dex', 'int', 'str_pct', 'dex_pct', 'int_pct', 'attrs_pct', 'life', 'life_pct', 'mana', 'mana_pct', 'no_int_bonus'];
function baseOf(o) {
  const g = o.gear.stats, t = (o.tree && o.tree.stats) || {}, C = { tree: o.tree || null, quest: o.quest || null }, X = L.poolsOf(C, o.gear), inc = (k) => 1 + ((g[k] || 0) + (t[k] || 0) + ((o.quest && k === 'life_pct' && o.quest[k]) || 0)) / 100, pick = (x) => Object.fromEntries(KEYS.map((k) => [k, x[k] || 0]));
  return {
    level: o.level || 1, count: o.tree ? o.tree.count || 0 : 0, fixed: Object.assign({ str: 0, dex: 0, int: 0 }, o.tree && o.tree.fixed), gear: pick(g), tree: pick(t),
    quest: { life: (o.quest && o.quest.life) || 0, life_pct: (o.quest && o.quest.life_pct) || 0 }, per: L.lifePerStr(C, o.gear),
    // What other builds have beside the increases: "more" and converted Life and Mana, Life for each part of a worn piece, a larger bonus of
    // Intelligence, fewer attributes. A scan saved before these fields came counts without them.
    lifeMore: X.life.k / inc('life_pct'), lifeAdd: X.life.add, manaMore: X.mana.k / inc('mana_pct'), perInt: L.manaPerInt(C, o.gear), less: (g.attrs_more || 0) + (t.attrs_more || 0)
  };
}
const pct = (b, keys) => keys.reduce((n, k) => n + b.gear[k] + b.tree[k] + (b.quest[k] || 0), 0);
function attrAt(b, k, n) { const v = b.fixed[k] + b.gear[k] + n * NODE, p = pct(b, [k + '_pct', 'attrs_pct']); return p || b.less ? round(v * (1 + p / 100) * (1 + (b.less || 0) / 100)) : v; }
const lifeAt = (b, str) => round((16 + 12 * b.level + b.quest.life + b.gear.life + b.tree.life + (b.lifeAdd || 0) + str * b.per) * (1 + pct(b, ['life_pct']) / 100) * (b.lifeMore || 1));
const manaAt = (b, int) => round((30 + 4 * b.level + b.gear.mana + b.tree.mana + (b.gear.no_int_bonus ? 0 : int * (b.perInt === undefined ? 2 : b.perInt))) * (1 + pct(b, ['mana_pct']) / 100) * (b.manaMore || 1));
// n: attribute passives { str, dex, int }.
function figuresAt(b, n) {
  const out = Object.fromEntries(ATTR.map((k) => [k, attrAt(b, k, n[k])]));
  out.life = lifeAt(b, out.str); out.mana = manaAt(b, out.int);
  return out;
}

// ---------- the split of the attribute passives ----------
const full = (count) => Object.fromEntries(ATTR.map((k) => [k, [0, count]]));
const exactOf = (pts) => (ATTR.every((k) => pts[k][0] === pts[k][1]) ? Object.fromEntries(ATTR.map((k) => [k, pts[k][0]])) : null);
// The ranges with the number of taken passives: what two attributes cannot hold goes to the third. null: no split fits.
function tighten(pts, count) {
  const p = Object.fromEntries(ATTR.map((k) => [k, [Math.max(0, pts[k][0]), Math.min(count, pts[k][1])]]));
  for (let i = 0; i < 3; i++) for (const k of ATTR) {
    const rest = ATTR.filter((x) => x !== k), lo = rest.reduce((s, x) => s + p[x][0], 0), hi = rest.reduce((s, x) => s + p[x][1], 0);
    p[k] = [Math.max(p[k][0], count - hi), Math.min(p[k][1], count - lo)];
    if (p[k][0] > p[k][1]) return null;
  }
  return p;
}
// What two known ranges have in common. null: nothing.
const cross = (a, b, count) => tighten(Object.fromEntries(ATTR.map((k) => [k, [Math.max(a[k][0], b[k][0]), Math.min(a[k][1], b[k][1])]])), count);
// Every split of the range is compared with the read figures. read: { str, dex, int, life, mana }, the ones that were read.
// range: the split known before, or null. single: one figure is enough for the attribute it names.
// Result: { pts, used: [key], misfit: [key] } or null. A split counts when it is the only one with the most figures, and
//   - every read figure fits and the split known before allows it, or
//   - every read figure fits and there are two or more, or
//   - one does not fit and three or more do. With two of three it is not known which figure is the wrong one.
function solve(b, read, range, single) {
  const keys = ['str', 'dex', 'int', 'life', 'mana'].filter((k) => read[k] != null);
  if (!keys.length || !b.count) return null;
  const search = (r) => {
    let top = 0, best = [];
    for (let s = r.str[0]; s <= r.str[1]; s++) for (let i = r.int[0]; i <= r.int[1]; i++) {
      const n = { str: s, dex: b.count - s - i, int: i };
      if (n.dex < r.dex[0] || n.dex > r.dex[1]) continue;
      const f = figuresAt(b, n), hit = keys.filter((k) => f[k] === read[k]);
      if (hit.length > top) { top = hit.length; best = []; }
      if (hit.length && hit.length === top) best.push({ n, hit });
    }
    return { top, best };
  };
  const done = (list) => ({ pts: Object.fromEntries(ATTR.map((k) => { const v = list.map((x) => x.n[k]); return [k, [Math.min(...v), Math.max(...v)]]; })), used: list[0].hit, misfit: keys.filter((k) => !list[0].hit.includes(k)) });
  if (range) { const a = search(range); if (a.best.length === 1 && a.top === keys.length) return done(a.best); }
  const a = search(full(b.count));
  if (a.best.length === 1 && a.top >= (a.top === keys.length ? 2 : 3)) return done(a.best);
  return single && a.top === 1 && keys.length === 1 ? done(a.best) : null;
}

// The split now. o: { tree: readTree(), sheet, marks: { node id: 's' | 'd' | 'i' } set by the user, gear: gearSums(), floor: { str: total the
// character has at least } }.
// Result: { pts: { str: [least, most], ... }, use: the assumed numbers, open: passives left out of use, unknown:
//   passives with no known attribute, a refunded one of a scan too, known, from }.
//   from  'panel' a scan of the character panel, 'globes' a scan with Life and Mana only, 'likely' the same with a worn item that is not
//         sure: only assumed, 'marks' the user named passives, 'guide' the split of the guide, null no attribute is known
//   A passive taken after the scan can be any attribute. A passive refunded after it was one of the three.
function splitNow(o) {
  const t = o.tree || {}, ids = t.attrIds || [], count = t.count || 0, marks = o.marks || {}, s = o.sheet && o.sheet.split, old = !s && o.sheet && o.sheet.nodes;
  const guess = { str: 0, dex: 0, int: 0 };
  let pts = null, from = null, unknown = 0;
  if (s) {
    const was = new Set(s.ids), now = new Set(ids), again = new Set((s.changed || []).filter((id) => now.has(id) && was.has(id)));
    pts = Object.fromEntries(ATTR.map((k) => [k, s.pts[k].slice()]));
    unknown = s.ids.length - ATTR.reduce((n, k) => n + s.pts[k][0], 0) + s.ids.filter((id) => !now.has(id)).length;
    for (const k of ATTR) guess[k] = (s.use || {})[k] != null ? s.use[k] : s.pts[k][0];
    for (const id of s.ids) if (!now.has(id) || again.has(id)) for (const k of ATTR) pts[k][0]--;
    for (const id of ids) {
      if (was.has(id) && !again.has(id)) continue;
      const m = LETTER[marks[id]], g = m || (t.guideOf || {})[id];
      if (m) { pts[m][0]++; pts[m][1]++; } else { unknown++; for (const k of ATTR) pts[k][1]++; }
      if (g && !again.has(id)) guess[g]++;
    }
  } else if (old) {
    const more = count - sumOf(old);
    if (more >= 0) { pts = Object.fromEntries(ATTR.map((k) => [k, [old[k], old[k] + more]])); Object.assign(guess, old); unknown = more; }
  }
  pts = pts && tighten(pts, count);
  const soft = !!(pts && s && s.likely);
  if (pts && !soft) from = s && !ATTR.some((k) => (s.by || []).includes(k)) ? 'globes' : 'panel';
  else {
    let named = 0;
    unknown = 0;
    pts = { str: [0, 0], dex: [0, 0], int: [0, 0] };
    if (!soft) for (const k of ATTR) guess[k] = 0;
    for (const id of ids) {
      const m = LETTER[marks[id]], g = m || (t.guideOf || {})[id];
      if (m) { named++; pts[m][0]++; pts[m][1]++; } else { unknown++; for (const k of ATTR) pts[k][1]++; }
      if (g && !soft) guess[g]++;
    }
    pts = tighten(pts, count) || full(count);
    from = soft ? 'likely' : named ? 'marks' : sumOf(guess) ? 'guide' : null;
  }
  // The character runs the gems with a known level and wears its gear: a split under their needs is wrong.
  if (o.floor && o.gear) {
    const b = baseOf({ tree: t, gear: o.gear, level: 1 }), up = Object.fromEntries(ATTR.map((k) => { let n = pts[k][0]; while (n < pts[k][1] && attrAt(b, k, n) < (o.floor[k] || 0)) n++; return [k, [n, pts[k][1]]]; }));
    pts = tighten(up, count) || pts;
  }
  const use = Object.fromEntries(ATTR.map((k) => [k, Math.min(pts[k][1], Math.max(pts[k][0], guess[k]))]));
  while (sumOf(use) > count) { const k = ATTR.filter((x) => use[x] > pts[x][0]).sort((x, y) => (use[y] - pts[y][0]) - (use[x] - pts[x][0]))[0]; if (!k) break; use[k]--; }
  const known = !!exactOf(pts);
  return { pts, use, open: count - sumOf(use), unknown: known ? 0 : unknown, known, from: count ? from : null };
}
// Attribute totals of a split with this gear. split: splitNow().
function rangeOf(o) {
  const b = baseOf({ tree: o.tree, gear: o.gear, level: 1 }), at = (n) => Object.fromEntries(ATTR.map((k) => [k, attrAt(b, k, n(k))]));
  return { have: at((k) => o.split.use[k]), low: at((k) => o.split.pts[k][0]), high: at((k) => o.split.pts[k][1]), known: o.split.known };
}

// ---------- one scan ----------
// o: { sheet: screenRead.readCharSheet() or null, hud: screenRead.readHud() or null, equipped, tree, quest, level, at,
//      estimate: { res } the figures without a scan, missing: [place] with nothing saved, unsure: [place] with an item that
//      may not be the worn one, prev: the sheet before, marks }
// Result: { sheet, took: [text], refused: [text], notes: [text] }. sheet: the one before with the parts that were read now. notes: figures
//   that are used and do not fit the saved items.
//   A part of the sheet has the gear figures of its scan: a later change of the gear moves the figure (gearPlan.needsOf).
//   sheet.split  { pts, use, ids, changed, by, at, likely }: the attribute passives. sheet.solve: what it was solved with.
//   sheet.lifeFrom and sheet.manaFrom: 'panel', 'fit' a figure over the globes that the split gives, or 'read' one that nothing confirms.
//   A figure of the kind 'read' does not replace one of the other two.
//   One Strength passive is 5 or 11 Life, one Intelligence passive 10 Mana. A wrong item can give another split that fits Life and Mana by
//   chance, so these two alone give a sure split only with sure items. The attributes of the panel show such an item.
//   No value is taken that is out of its range or does not fit the passives and the gear.
//   sheet.resOff  { off: [element], at, res, gearRes, treeRes, resLevel, resMissing }: the last scan had resistances too far from the estimate. off: these. res: all of the scan.
//   sheet.resUsed  the player said once that such figures are right (useRead). A later scan can fit them, with the change of the gear and the passives since then, in place of the estimate.
function readScan(o) {
  const S = o.sheet || {}, H = o.hud || {}, took = [], refused = [], notes = [], gear = L.gearSums(L.inSockets(o.equipped, o.tree)), g = gear.stats, tree = o.tree && o.tree.count != null ? o.tree : null;
  const b = baseOf({ tree, gear, quest: o.quest, level: o.level }), missing = (o.missing || []).filter(counts), bare = missing.filter((p) => !isJewel(p)), noGear = !gear.pieces.length;
  const sheet = Object.assign({}, o.prev || {}), no = (text) => { refused.push(text); return false; };
  // at and level: the last scan of the panel. globesAt: the last scan with Life or Mana over the globes.
  const head = () => { if (o.sheet) { sheet.at = o.at; sheet.level = o.level; } else sheet.globesAt = o.at; };
  // Resistances
  let every = null; // all resistances of this scan with the parts they belong to
  if (S.res) {
    // With no passive known the estimate is too low by all of them: no figure is measured against it.
    const est = o.estimate && o.estimate.res && !noGear && tree ? o.estimate.res : null, res = {}, all = {}, off = [];
    const was = o.prev && o.prev.resUsed && o.prev.res ? o.prev : {}, step = (e) => (was.gearRes ? (g['res_' + e] || 0) - (was.gearRes[e] || 0) : 0) + (was.treeRes && tree ? (tree.res[e] || 0) - (was.treeRes[e] || 0) : 0);
    const again = (e, v) => was.res && was.res[e] != null && v >= was.res[e] + Math.min(0, step(e)) - RES_OFF && v <= was.res[e] + Math.max(0, step(e)) + RES_OFF;
    for (const e of RES) {
      const v = S.res[e];
      if (v == null) continue;
      const name = L.RES_NAME[e] + ' ' + v + '%';
      if (v < RES_LEAST || v > RES_MOST) no(name + ' is no possible figure');
      else if (est && !bare.length && Math.abs(v - est[e]) > RES_OFF && !(v === L.RES_CAP && est[e] > v) && !again(e, v)) { no(name + ' is too far from ' + round(est[e]) + '% of the gear, the passives and the rewards'); off.push(e); all[e] = v; }
      else res[e] = all[e] = v;
    }
    const part = { gearRes: Object.fromEntries(RES.map((e) => [e, g['res_' + e] || 0])), treeRes: tree ? Object.assign({}, tree.res) : null, resLevel: o.level, resMissing: missing };
    every = { all, part };
    if (off.length || sheet.resOff) sheet.resOff = off.length ? Object.assign({ off, at: o.at, res: all }, part) : null;
    if (Object.keys(res).length >= 2) {
      Object.assign(sheet, { res }, part);
      took.push('resistances'); head();
    }
  }
  // Figures in their range. With a piece not saved the range is not known.
  const low = figuresAt(b, { str: 0, dex: 0, int: 0 }), high = figuresAt(b, { str: b.count, dex: b.count, int: b.count }), read = {}, wide = noGear || !tree || bare.length > 0;
  // The list of the panel (screenRead.readAttrRows) gives the totals themselves. They count too when the saved gear or passives give other ones:
  // no lower than the class and the passives, and no more than these with a full set of gear.
  const listed = !!S.listed && !!S.attrs && ATTR.every((k) => S.attrs[k] != null && (!tree || (S.attrs[k] >= b.fixed[k] * 0.7 && S.attrs[k] <= b.fixed[k] + NODE * b.count + LIST_MOST)));
  for (const k of ATTR) {
    const v = (S.attrs || {})[k];
    if (v == null) continue;
    if (wide ? v > 0 && v < 1000 : v >= low[k] && v <= high[k]) read[k] = v;
    else if (!listed) no(NAME[k] + ' ' + v + ' is out of the range' + (wide ? '' : ' of the gear and the passives, ' + low[k] + ' to ' + high[k]));
  }
  for (const k of ['life', 'mana']) {
    const list = [S[k], H[k] && H[k].max].filter((v) => v != null), ok = (v) => (wide ? v > low[k] * 0.6 && v < Math.max(high[k], low[k]) * 1.8 : v >= low[k] * 0.9 && v <= high[k] * 1.15);
    const v = list.find(ok);
    if (v != null) read[k] = v; else if (list.length) no(NAME[k] + ' ' + list[0] + ' is out of the range' + (wide ? '' : ' of the level, the gear and the passives'));
  }
  // The split. Without the panel every piece has to be saved: the figures over the globes hold no attribute itself.
  const before = tree ? splitNow({ tree, sheet: o.prev, marks: o.marks }) : null, attrs = ATTR.filter((k) => read[k] != null);
  const ready = tree && !noGear && (attrs.length || !bare.length), pair = read.life != null && read.mana != null;
  let r = ready && !(listed && attrs.length < 3) ? solve(b, read, before.from === 'panel' || before.from === 'globes' ? before.pts : null, !missing.length) : null;
  if (r && !attrs.length && missing.length && !(pair && !r.misfit.length)) r = null;
  // Life and Mana over the globes can hold an effect that ends, and one figure alone can be misread. They do not replace a split that is
  // known: they end what a passive left open that changed since the scan. With an item that is not sure they change nothing.
  const likely = !attrs.length && (o.unsure || []).some(counts), keys = Object.keys(read), firm = !!before && (before.from === 'panel' || before.from === 'globes');
  const weak = firm && (keys.length === 1 || (!attrs.length && (likely || before.from === 'panel')));
  const cut = r && weak ? cross(r.pts, before.pts, tree.count) : null, other = !!r && weak && !cut, figures = keys.map((k) => NAME[k] + ' ' + read[k]).join(', ');
  // The three attributes of the list are right. A split that leaves one of them out comes from an old copy of a worn item.
  const loose = listed && !noGear && !!tree && (attrs.length < 3 || !r || other || r.misfit.some((k) => ATTR.includes(k)));
  if (loose) r = null;
  // The saved items are behind, so the panel counts for the resistances too.
  if (loose && every && Object.keys(every.all).length >= 2) {
    Object.assign(sheet, { res: every.all, resOff: null }, every.part);
    for (let i = refused.length - 1; i >= 0; i--) if (/ is too far from /.test(refused[i])) refused.splice(i, 1);
    if (!took.includes('resistances')) took.push('resistances');
  }
  if (other && !loose) { r = null; no(figures + ': another split than the last ' + (before.from === 'panel' ? 'panel ' : '') + 'scan, not used'); }
  if (tree && !noGear && !weak && keys.length && (r || attrs.length || !firm)) sheet.solve = { read, base: b, ids: tree.attrIds.slice(), missing, at: o.at, likely };
  if (cut && !likely && ATTR.some((k) => cut[k][0] !== before.pts[k][0] || cut[k][1] !== before.pts[k][1])) {
    sheet.split = Object.assign(splitFrom({ pts: cut, used: [...new Set(((o.prev.split || {}).by || ATTR).concat(r.used))] }, tree, o.at, false));
    sheet.nodes = exactOf(cut);
    took.push('attribute passives'); head();
  }
  if (r && !weak) {
    sheet.loose = false;
    sheet.split = splitFrom(r, tree, o.at, likely);
    sheet.nodes = exactOf(r.pts);
    took.push('attribute passives'); head();
    for (const k of r.misfit.filter((x) => ATTR.includes(x))) no(NAME[k] + ' ' + read[k] + ' does not fit the passives and the saved gear');
    const n = exactOf(r.pts), f = n && !missing.length ? figuresAt(b, n) : null;
    if (f) for (const k of r.misfit.filter((x) => !ATTR.includes(x))) notes.push(NAME[k] + ' ' + read[k] + ' was read. The saved items and the passives give ' + f[k] + '. A worn item can have changed since its copy');
  } else if (loose) {
    delete sheet.split;
    const at = Object.fromEntries(ATTR.map((k) => [k, S.attrs[k]]));
    Object.assign(sheet, { nodes: null, loose: true, solve: { read: Object.assign({}, read, at), base: b, ids: tree.attrIds.slice(), missing, at: o.at, likely }, attrs: at, gearAttr: Object.fromEntries(ATTR.map((k) => [k, g[k] || 0])), attrPct: Object.fromEntries(ATTR.map((k) => [k, L.attrPct(tree, g, k)])), attrsMissing: missing });
    took.push('attributes'); head();
    notes.push('The saved worn items do not give these attributes. The panel counts. Copy the worn items again');
  } else if (ready && !r && !other && keys.length && (attrs.length > 1 || !missing.length)) no((attrs.length > 1 ? attrs.map((k) => NAME[k] + ' ' + read[k]).join(', ') : figures) + ': no split of the attribute passives gives ' + (attrs.length > 1 || keys.length > 1 ? 'these' : 'it') + '. A worn item can be missing or changed since its copy');
  // Panel attributes with no tree to check them, or the ones that fit.
  const good = loose ? [] : !tree || noGear ? attrs : r ? attrs.filter((k) => !r.misfit.includes(k)) : [];
  if (!weak && (good.length >= 2 || (r && good.length))) {
    Object.assign(sheet, { attrs: Object.fromEntries(good.map((k) => [k, read[k]])), gearAttr: Object.fromEntries(ATTR.map((k) => [k, g[k] || 0])), attrPct: Object.fromEntries(ATTR.map((k) => [k, L.attrPct(tree, g, k)])), attrsMissing: missing });
    if (!r) sheet.nodes = null;
    sheet.loose = false;
    took.push('attributes'); head();
  }
  // Where a figure comes from. One that nothing confirms leaves the confirmed one of before in its place, unless that is of a lower level.
  const from = (k) => (o.sheet ? 'panel' : r && r.used.includes(k) ? 'fit' : 'read'), past = sheet.lifeLevel || sheet.level;
  const stays = (k) => from(k) === 'read' && sheet[k] != null && sheet[k + 'From'] !== 'read' && !(past < o.level - 1 && past < DONE);
  if (read.life != null && !stays('life')) {
    const n = r && exactOf(cut || r.pts);
    Object.assign(sheet, { life: read.life, lifeFrom: from('life'), gearLife: g.life || 0, gearStr: g.str || 0, lifeStr: n ? attrAt(b, 'str', n.str) : null, lifePct: pct(b, ['life_pct']), lifeLevel: o.level, lifeMissing: missing });
    took.push('Life'); head();
  }
  if (read.mana != null && !stays('mana')) { sheet.mana = read.mana; sheet.manaFrom = from('mana'); took.push('Mana'); head(); }
  if (S.spirit != null) {
    // Lines can cut the Spirit of the gear or raise the total: the figure of the ledger counts.
    const X = L.poolsOf({ tree, quest: o.quest || null }, gear), want = o.quest ? L.figures({ level: o.level, tree, quest: o.quest, charms: o.charms || 0 }, L.inSockets(o.equipped, o.tree)).spirit : null;
    if (!loose && S.spirit < (X.gearSpirit && X.spirit.k >= 1 ? g.spirit || 0 : 0) || S.spirit > 400 || (!loose && want != null && !bare.length && Math.abs(S.spirit - want) > SPIRIT_OFF)) no('Spirit ' + S.spirit + ' does not fit the gear and the rewards');
    else { Object.assign(sheet, { spirit: S.spirit, gearSpirit: g.spirit || 0, spiritMissing: missing }); took.push('Spirit'); head(); }
  }
  if (S.es != null && S.es >= 0 && S.es < 30000) { sheet.es = S.es; }
  if (o.sheet) { sheet.refused = refused; sheet.notes = notes; }
  // The scan with its open places gets the parts of this scan too (fillNow).
  if (sheet.open) sheet.open = Object.assign({}, sheet.open, Object.fromEntries(Object.entries(sheet).filter(([k, v]) => k !== 'open' && k !== 'fills' && v !== o.prev[k])));
  return { sheet: took.length || o.prev || sheet.resOff ? sheet : null, took, refused, notes };
}
const splitFrom = (r, tree, at, likely) => {
  const guide = { str: 0, dex: 0, int: 0 };
  for (const a of Object.values(tree.guideOf || {})) guide[a]++;
  const one = exactOf(r.pts);
  return { pts: r.pts, use: one || Object.fromEntries(ATTR.map((k) => [k, Math.min(r.pts[k][1], Math.max(r.pts[k][0], guide[k]))])), ids: tree.attrIds.slice(), changed: [], by: r.used, at, likely: !!likely };
};

// ---------- after a scan ----------
// The refused resistances of the last scan count as read. The player compared them with the panel.
function useRead(sheet) {
  if (!sheet || !sheet.resOff) return sheet;
  const { off, at, ...part } = sheet.resOff, out = Object.assign({}, sheet, part, { resOff: null, resUsed: true, at: Math.max(at, sheet.at || 0), level: part.resLevel, refused: (sheet.refused || []).filter((t) => !off.some((e) => t.startsWith(L.RES_NAME[e] + ' '))) });
  if (out.open) out.open = useRead(out.open);
  return out;
}
// A place with nothing saved at the scan has an item now. The piece was worn at the scan too: its figures join the gear
// figures of the scan, so no figure moves, and the split is solved again. filled: [{ place, slot, item }]. tree: readTree().
// Fewer read figures fit with the piece than without it: the place was empty at the scan. The piece then counts as put on later.
const fitsOf = (v) => { const r = solve(v.base, v.read, null, !v.missing.length); return r ? r.used.length : 0; };
function fillScan(sheet, filled, tree) {
  if (!sheet) return sheet;
  const out = Object.assign({}, sheet);
  let hit = false;
  const without = (key, place) => { const l = out[key]; if (!l || !l.includes(place)) return false; out[key] = l.filter((p) => p !== place); hit = true; return true; };
  for (const { place, slot, item } of filled || []) {
    const v = out.solve && out.solve.missing.includes(place) ? out.solve : null, sums = L.itemSums(L.withRadius(item, tree && tree.radius), slot).stats;
    const withIt = v && Object.assign({}, v, { missing: v.missing.filter((p) => p !== place), base: Object.assign({}, v.base, { gear: Object.fromEntries(KEYS.map((k) => [k, (v.base.gear[k] || 0) + (sums[k] || 0)])) }) });
    const later = !!v && fitsOf(withIt) < fitsOf(v), s = later ? {} : sums, plus = (key, k) => { if (out[key]) out[key] = Object.assign({}, out[key], { [k]: (out[key][k] || 0) + (s[(key === 'gearRes' ? 'res_' : '') + k] || 0) }); };
    if (without('resMissing', place)) for (const e of RES) plus('gearRes', e);
    if (without('attrsMissing', place)) for (const k of ATTR) { plus('gearAttr', k); if (out.attrPct) out.attrPct = Object.assign({}, out.attrPct, { [k]: (out.attrPct[k] || 0) + (s[k + '_pct'] || 0) + (s.attrs_pct || 0) }); }
    if (without('lifeMissing', place)) { out.gearLife = (out.gearLife || 0) + (s.life || 0); out.gearStr = (out.gearStr || 0) + (s.str || 0); out.lifePct = (out.lifePct || 0) + (s.life_pct || 0); }
    if (without('spiritMissing', place)) out.gearSpirit = (out.gearSpirit || 0) + (s.spirit || 0);
    if (v) { hit = true; out.solve = later ? Object.assign({}, v, { missing: withIt.missing }) : withIt; }
  }
  if (!hit) return sheet;
  const v = out.solve, attrs = v ? ATTR.some((k) => v.read[k] != null) : false;
  // Solved with the passives of the scan: the changes since then are applied by splitNow.
  if (v && (attrs || !v.missing.some((p) => !isJewel(p)))) {
    const r = solve(v.base, v.read, null, !v.missing.length), was = sheet.solve && solve(sheet.solve.base, sheet.solve.read, null, false);
    // A later scan can have made the split narrower. It stays while the piece changes nothing.
    if (r && was && out.split && out.split.at > v.at && JSON.stringify(r.pts) === JSON.stringify(was.pts)) return out;
    if (r && !(out.loose && r.misfit.some((k) => ATTR.includes(k))) && (attrs || !v.missing.length || (v.read.life != null && v.read.mana != null && !r.misfit.length))) {
      out.split = Object.assign(splitFrom(r, { attrIds: v.ids, guideOf: (tree && tree.guideOf) || {} }, v.at, v.likely), { changed: v.changed || [] });
      out.nodes = exactOf(r.pts);
      if (out.loose) out.loose = false;
      if (out.nodes && out.lifeStr == null && out.life === v.read.life) out.lifeStr = attrAt(v.base, 'str', out.nodes.str);
    } else if (out.split && out.split.at === v.at) { delete out.split; out.nodes = null; } // the piece shows that the split was wrong
  }
  return out;
}
// The scan with the worn items of now. itemAt(place): the item in a place, or null. The first piece of a place with nothing saved at the
// scan counts as worn at the scan. sheet.open is the scan without these pieces and sheet.fills lists them: a piece that was a wrong copy
// is taken out again, and the scan is solved with the others. A piece that another one replaced stays in the scan.
function fillNow(sheet, itemAt, tree) {
  if (!sheet) return sheet;
  const bare = Object.assign({}, sheet.open || sheet), was = sheet.fills || [], fills = was.filter((f) => itemAt(f.place)), want = openPlaces(bare);
  delete bare.open; delete bare.fills;
  for (const place of want) { const item = !fills.some((f) => f.place === place) && itemAt(place); if (item) fills.push({ place, raw: item.raw, name: item.name }); }
  const list = fills.filter((f) => want.includes(f.place));
  if (list.length === was.length && list.every((f, i) => f === was[i])) return sheet;
  if (!list.length) return bare;
  return Object.assign({}, fillScan(bare, list.map((f) => ({ place: f.place, slot: kindOf(f.place), item: itemOf(f) || itemAt(f.place) })), tree), { open: bare, fills: list });
}
// The scan with attributes that did not fit the saved gear (loose). With the gear of now they can fit: then the split is known. o: { tree, gear: gearSums() }.
function refit(sheet, o) {
  const v = sheet && sheet.loose && sheet.solve, ids = (o.tree && o.tree.attrIds) || [];
  if (!v || !o.gear.pieces.length || ids.length !== v.ids.length || !ids.every((id) => v.ids.includes(id)) || (v.changed || []).length) return sheet;
  const b = Object.assign({}, baseOf({ tree: o.tree, gear: o.gear, level: v.base.level }), { quest: v.base.quest }), r = solve(b, Object.fromEntries(ATTR.map((k) => [k, v.read[k]])), null, false);
  if (!r || r.misfit.length || !exactOf(r.pts)) return sheet;
  return Object.assign({}, sheet, { loose: false, split: splitFrom(r, o.tree, v.at, false), nodes: exactOf(r.pts), gearAttr: Object.fromEntries(ATTR.map((k) => [k, o.gear.stats[k] || 0])) });
}
// The game writes a line when a taken attribute passive gets another attribute. The line does not name the attribute. at: its
// time. A line from before the scan is in the scan.
function nodeChosen(sheet, id, at) {
  const n = +id, out = Object.assign({}, sheet);
  let hit = false;
  for (const k of ['split', 'solve']) { const s = out[k]; if (s && s.ids.includes(n) && !(s.changed || []).includes(n) && !(at < s.at)) { out[k] = Object.assign({}, s, { changed: (s.changed || []).concat(n) }); hit = true; } }
  if (hit && out.open) out.open = nodeChosen(out.open, id, at);
  return hit ? out : sheet;
}
// A saved sheet: a part that lost its shape is left out. The figures of a part go with it.
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), nums = (o, keys) => isObj(o) && keys.every((k) => Number.isFinite(o[k])), ints = (l) => Array.isArray(l) && l.every(Number.isFinite), texts = (l) => (Array.isArray(l) ? l : []).filter((x) => typeof x === 'string');
const PLAIN = ['at', 'level', 'globesAt', 'resLevel', 'life', 'gearLife', 'gearStr', 'lifeStr', 'lifePct', 'lifeLevel', 'mana', 'spirit', 'gearSpirit', 'es'];
function cleanSheet(saved) {
  if (!isObj(saved)) return null;
  const s = Object.assign({}, saved), drop = (...keys) => keys.forEach((k) => delete s[k]), some = (o) => isObj(o) && Object.values(o).every(Number.isFinite);
  for (const k of PLAIN) if (s[k] != null && !Number.isFinite(s[k])) drop(k);
  for (const k of ['resMissing', 'attrsMissing', 'lifeMissing', 'spiritMissing', 'refused', 'notes']) if (k in s) s[k] = texts(s[k]);
  if (!some(s.res) || (s.gearRes && !some(s.gearRes)) || (s.treeRes && !some(s.treeRes))) drop('res', 'gearRes', 'treeRes', 'resLevel', 'resMissing');
  const x = s.resOff;
  if (x && !(isObj(x) && Array.isArray(x.off) && some(x.res) && x.off.length && x.off.every((e) => RES.includes(e) && Number.isFinite(x.res[e])) && some(x.gearRes) && (!x.treeRes || some(x.treeRes)) && nums(x, ['at', 'resLevel']))) drop('resOff'); else if (x) s.resOff = Object.assign({}, x, { resMissing: texts(x.resMissing) });
  if (!some(s.attrs) || (s.gearAttr && !some(s.gearAttr)) || (s.attrPct && !some(s.attrPct))) drop('attrs', 'gearAttr', 'attrPct', 'attrsMissing');
  if (s.life == null) drop('life', 'lifeFrom', 'gearLife', 'gearStr', 'lifeStr', 'lifePct', 'lifeLevel', 'lifeMissing');
  if (s.spirit == null) drop('spirit', 'gearSpirit', 'spiritMissing');
  const p = s.split, v = s.solve;
  if (!isObj(p) || !isObj(p.pts) || !ATTR.every((k) => ints(p.pts[k]) && p.pts[k].length === 2) || !ints(p.ids)) drop('split');
  else s.split = Object.assign({}, p, { use: nums(p.use, ATTR) ? p.use : Object.fromEntries(ATTR.map((k) => [k, p.pts[k][0]])), changed: ints(p.changed) ? p.changed : [], by: texts(p.by), at: Number.isFinite(p.at) ? p.at : s.at || 0 });
  const b = isObj(v) && v.base;
  if (!isObj(b) || !some(v.read) || !ints(v.ids) || !Array.isArray(v.missing) || !nums(b, ['level', 'count', 'per']) || !nums(b.fixed, ATTR) || !nums(b.gear, KEYS) || !nums(b.tree, KEYS) || !nums(b.quest, ['life', 'life_pct'])) drop('solve');
  else s.solve = Object.assign({}, v, { missing: texts(v.missing), at: Number.isFinite(v.at) ? v.at : s.at || 0 }, v.changed && !ints(v.changed) ? { changed: [] } : null);
  if (!nums(s.nodes, ATTR)) s.nodes = null;
  if (s.loose && !(s.attrs && s.solve)) delete s.loose;
  if (s.open || s.fills) {
    const open = cleanSheet(s.open), fills = (Array.isArray(s.fills) ? s.fills : []).filter((f) => isObj(f) && typeof f.place === 'string' && typeof f.raw === 'string');
    if (open && fills.length) Object.assign(s, { open, fills }); else drop('open', 'fills');
  }
  return s;
}
// Resistances of a scan from an earlier level are out of date while the campaign penalty still grows.
function sheetNow(sheet, level) {
  if (!sheet || !level) return sheet || null;
  const out = Object.assign({}, sheet), old = (at) => at != null && at < level - 1 && at < DONE;
  if (old(sheet.resLevel == null ? sheet.level : sheet.resLevel)) delete out.res;
  if (sheet.resOff && old(sheet.resOff.resLevel)) delete out.resOff;
  if (old(sheet.lifeLevel || sheet.level)) delete out.life;
  if (old(sheet.level)) for (const k of ['spirit'].concat(sheet.split || sheet.nodes || sheet.loose ? [] : ['attrs'])) delete out[k];
  return out;
}

const openPlaces = (sheet) => [...new Set(['resMissing', 'attrsMissing', 'lifeMissing', 'spiritMissing'].flatMap((k) => (sheet && sheet[k]) || []).concat((sheet && sheet.solve && sheet.solve.missing) || []))];

module.exports = { readScan, refit, fillScan, fillNow, useRead, cleanSheet, nodeChosen, openPlaces, splitNow, rangeOf, sheetNow, baseOf, figuresAt, solve, tighten };
