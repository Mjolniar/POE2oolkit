'use strict';
// State of the main window's pages in sections, and the sender that passes on what changed (channel "app").
//   sections(ctx) -> { nav(), faults(), home(), prices(), build(), settings() }   each returns plain data
//   makePusher({ send, sections, page, log }) -> { dirty(...names), show(page), open(), close(), live(), flush() }
// Message to the page: { v, page, sec: { name: data } }. A section is in it when its JSON changed since the last message.
//   nav       { page, title, pid, char, level, update, badges, own, open, theme, note }
//             own: the page runs in an own window. open: that window exists now
//   faults    [{ key, text, act, until }]   until: the page counts the seconds to this time
//   home      { last, recent, craft, step, more, copy, reading }   last: checkView without its lines. copy: why Ctrl+D starts no check now, see keysView in main.js
//             reading: readingOf(), what a full reading of the character still needs
//   prices    { on, copyKey, stash, sell, popSeconds, checks, total, open, rune, tables, scanKey }
//             and { found, rows, filter, days, classes, own, known, copy, valuable }. checks: the first rows that pass the filter, or
//             all of them. toList: items to put up for sale, see toListOf(). installed: the StashSage engine has its folder. valuable: the items build guides want most, valuable() of src/buildDemand.js. found: checks that pass. rows: table rows they make, see runs()
//   build     { pid, players, title, stage, steps, totals, checks, note, tips, session, gear, flaskPlan, gems, tree, typed }
//             totals: totalsOf(). gear: { rows, live, capture, saved, settings, copied, summary, profile }, see gearRows() and copiedOf()
//             summary: gearPlan.summaryOf(). profile: viewOf() of src/main/guideSettings.js. Both are null on another stage than the current one
//             flaskPlan: flaskView of src/flaskPlan.js without its options, null when it failed. A row has the worn, capture
//             and change fields of a gear row
//             tree.route: the checked plan (routeOf in src/buildSteps.js), null when the points of the guide are shown
//             play: playOf of src/skillUse.js, the key of each skill and when to press it
//   settings  { build, char, level, guides, players, league, log, filter, look, screens, keys, update }
// A page gets the section of its own name, and nav and faults on every page (NEEDS).
// ctx: functions of main.js, see the call there. ctx.who() is the player on screen.
const steps = require('../buildSteps');
const ledger = require('../ledger');
const { styleOf, askedIn } = require('../gearPlan');
const engine = require('../engine');
const { defencesOf, SLOT_LABEL } = engine;
const { checkView, checkRow } = require('./checkView');
const { dayOf } = require('./checks');
const { ownKey } = require('../sellThrough');
const { inEx } = require('../priceShow');
const { money } = require('../sellPrice');
const buildDemand = require('../buildDemand');
const gemData = require('../gemData');
const gemSource = require('../gemSource');
const guideParts = require('../guideParts');
const ascPlan = require('../ascPlan');
const skillUse = require('../skillUse');
const minionPlan = require('../minionPlan');
const { rowPlace } = require('../character');

const NEEDS = { home: ['home'], prices: ['prices'], craft: [], build: ['build'], atlas: [], settings: ['settings'] };
const ALWAYS = ['nav', 'faults'];
const RECENT = 8;
const SHOWN = 40; // rows of the check list before "Show all"
const OLD_TABLE = 36 * 3600e3; // a price table older than this is a fault: the program reads it every 12 hours
const TOOL_PAGES = { 'craft.html': 'The Craft page', 'trees.html': 'The Atlas page' };
const WAIT = 50;               // changes that come close together are one message
const BEFORE = 3;              // earlier checks of the same item that a row names
const UNDO_FOR = 24 * 3600e3;  // the Undo button of a worn item stays in its row this long

const plain = (t) => String(t || '').replace(/\r\n/g, '\n').trim();
const text = (v) => (v == null ? '' : String(v));
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const signed = (n) => { const v = Math.round(n) || 0; return (v > 0 ? '+' : '') + v + '%'; };

// ---------- the check list ----------
// Checks of one item that follow each other are one row. runs(all) gives the number of its run for each check.
const itemKeys = new WeakMap(); // check -> key of its item, the price note left out
const itemKey = (c) => { if (!itemKeys.has(c)) itemKeys.set(c, c.text ? ownKey(c.text) : c.name + '\n' + c.sub); return itemKeys.get(c); };
function runs(all) {
  const out = new Map();
  let n = 0;
  all.forEach((c, i) => { if (i && itemKey(c) !== itemKey(all[i - 1])) n++; out.set(c, n); });
  return out;
}

// The name of a gem on a page. A gem that is bound to a monster has a place for its name in the data: "Spectre: {0}".
const plainName = (n) => String(n == null ? '' : n).replace(/:?\s*\{\d*\}/g, '').trim();
// A skill that another skill or an event starts, by its tags in data/skills.json.
const isTrigger = (name) => { const s = gemData.skillOf(name); return !!s && [].concat(s.tags || []).includes('Trigger'); };

// ---------- the character ----------
const RES = [['fire', 'Fire', 'Fire resistance'], ['cold', 'Cold', 'Cold resistance'], ['lightning', 'Lightning', 'Lightning resistance'], ['chaos', 'Chaos', '']];
const ATTR = [['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence']];
const CAP = 75;
// The totals with their source: { rows: [{ label, now, need, more, from, low, scan }], note, last }, or null with no figure.
//   note   a line under the need: the skills with no known Spirit cost
//   key    the attribute or the element. need: what the total has to reach, why: what sets it. full: the resistance is at the cap
//   open   gems that are not counted in the need: { gems, level, need }, or null. rest: a figure with no need. source: the word for the row, '' for an estimate
//   more: what a short total lacks and the worn pieces to change for it
//   from   'panel' (a scan), 'panel, gear changed since', 'panel, passives changed since', 'estimate' (worn items, passives and quest
//          rewards), 'Life and Mana of a scan' (the globes, with the saved items) or 'range': the total is not known, now has the lowest and the highest figure
//   scan   the figure is a range that a scan of the character panel ends
// panel: 'none' the character panel was not scanned, 'old' something changed since, 'read'
// note: how the range was made, the figures with the split of the guide as an assumption, the request for one scan, and the items that were seen
//       with a sale note and still count
// last: what the last scan of the panel read and did not use
// The number of each minion and its Spirit for a stage (src/minionPlan.js). null without a minion that has a number. G: the gems of the stage.
// until: the plan of the stage before, while the gem of the main minion is not in hand. ahead: { name, min, need, guide } the Spirit of the next stage: one of each, and the figure of the guide.
function minionsOf(o, at, live, G) {
  const C = ((o.gear || {}).needs || {}).ledger, L = (o.build || {}).phases || [], lv = (o.player || {}).level || 1;
  const plan = (k, now) => { const ph = L[k]; return C && ph ? minionPlan.planOf(C, { phase: ph, live: now, counts: C.counts || {}, level: now ? lv : Math.max(ph.min || 1, Math.min(ph.max || 100, lv)) }) : null; };
  const M = plan(at, live);
  if (!M || !live) return M;
  const row = M.main && ((G || {}).rows || []).find((r) => r.skill === M.main), before = row && !row.have ? plan(at - 1, true) : null, next = plan(at + 1, false);
  return Object.assign(M, before && before.main !== M.main ? { until: before.rows.filter((r) => !r.off && r.count) } : null, next ? { ahead: { name: L[at + 1].name, min: L[at + 1].min, need: next.one, guide: next.from === 'guide' ? next.total : null } } : null);
}
function totalsOf(o) {
  const S = (o.gear && o.gear.summary) || {}, F = S.from || {}, R = steps.resOf(o), A = steps.attrsOf(o), order = ((o.gear || {}).plan || {}).order || [];
  const where = (start) => { const l = order.filter((x) => String(x.why || '').split('. ').some((t) => t.startsWith(start))).map((x) => x.label).slice(0, 2); return l.length ? ': ' + l.join(' or ') : ''; };
  const rows = [], put = (label, now, x) => { if (now != null && now !== '') rows.push(Object.assign({ label, now: String(now), need: '', why: '', more: '', from: '', low: false, scan: false }, x)); };
  const open = ((o.gear || {}).needs || {}).needOpen || {};
  const panel = (from) => (from === 'panel' && R && R.stale ? 'panel, gear changed since' : from || 'estimate'), read = (k) => (((o.gear || {}).needs || {}).resOpen || []).includes(k) ? 'estimate' : R.from; // a resistance the scan did not give is an estimate
  if (R) for (const [k, label, name] of RES) put(label, R[k] + '%', { key: k, need: name ? CAP + '%' : S.immune ? '' : '0% or more', full: !!name && R[k] >= CAP, more: name && R[k] < CAP ? CAP - R[k] + '% more' + where(name + ' is ') : '', from: panel(read(k)), low: R[k] < (name ? CAP : 0) && (!!name || !S.immune) });
  if (A) for (const [k, label] of ATTR) {
    const a = A[k];
    const far = !A.known && a.low !== a.high, now = far ? a.low + ' to ' + a.high : a.have;
    put(label, now, { key: k, need: a.need ? String(a.need) : '', why: a.need && a.why ? a.need + ' for ' + a.why : '', open: open[k] || null, more: a.short ? (far ? 'at least ' : '') + (a.need - a.high) + ' more' + where(label + ' is ') : '', from: A.from === 'globes' ? 'Life and Mana of a scan' : A.known || !far ? panel(A.from) : A.from === 'panel' ? 'panel, passives changed since' : 'range', low: a.short, scan: far });
  }
  const wide = !!S.lifeRange && S.lifeRange[0] !== S.lifeRange[1];
  put('Life', wide ? S.lifeRange.join(' to ') : S.life, { from: F.life, scan: wide });
  const sp = S.spirit;
  // The skills of the guide with no known cost are named under the need, then the minions.
  const cost = sp && F.reserved !== 'panel' ? sp : {}, said = [sp && sp.reserved != null && F.reserved === 'guide' ? 'Reserved by the skills of the guide' : F.reserved === 'buildData' ? 'Reserved by the skills of the build data' : '', minionText(cost), countedOnce(cost).length ? 'One of each minion is counted: ' + countedOnce(cost).join(', ') : '', cost.open ? 'Spirit cost not known: ' + cost.open.join(', ') : '', cost.passives ? 'Passives of the guide counted' : '', cost.aim ? 'The guide asks for ' + cost.aim + ' Spirit or more' : ''].filter(Boolean).join('. ');
  if (sp) put('Spirit', sp.total, { need: sp.reserved == null ? '' : sp.reserved + (F.reserved === 'guide' ? ' or more' : ''), why: F.reserved === 'panel' ? 'Reserved now' : said, note: cost.open ? 'Spirit cost not known: ' + cost.open.join(', ') : '', more: sp.free < 0 && F.reserved === 'panel' ? -sp.free + ' more' + where('Spirit is ') : '', from: F.spirit, low: sp.free < 0 && F.reserved === 'panel', parts: partLines(sp) });
  // Energy Shield and Evasion: for a build with that defence type, or with two pieces of the stage that have it in the guide. With Chaos Inoculation the Energy Shield stands with the Life.
  const B = o.build || {}, asks = ((B.phases || [])[B.phases && o.player ? steps.stageOf(o) : 0] || {}).gear || {}, own = defencesOf(B), uses = (type, re) => own.includes(type) || ['helmet', 'body', 'gloves', 'boots', 'offhand'].filter((slot) => (asks[slot] || []).some((l) => re.test(l))).length > 1;
  if (S.immune || uses('es', /Energy Shield/i)) put('Energy Shield', S.es || (S.immune ? '0' : ''), { rest: !S.immune && !own.includes('es'), from: 'estimate' });
  if (uses('evasion', /Evasion/i)) put('Evasion', S.evasion || '', { rest: true, from: 'estimate' });
  put('Armour', S.armour || '', { rest: true, from: 'estimate' });
  put('Physical reduction', S.reduction ? S.reduction + '%' : '', { rest: true, from: 'estimate' });
  put('Block', S.block ? S.block + '%' : '', { rest: true, from: 'estimate' });
  const pace = rateLabel(S);
  put(pace, S.rate && pace ? [...new Set(S.rate)].join(' to ') : '', { rest: true, from: 'estimate' });
  if (S.charmSlots != null && S.charms > S.charmSlots) put('Charm slots', S.charmSlots, { more: S.charms - S.charmSlots + ' more' + where('Charm slots: '), from: 'estimate', low: true });
  if (!rows.length) return null;
  for (const r of rows) r.source = r.from === 'panel' ? 'Scanned' : /^panel, /.test(r.from) ? 'Scanned before a change' : /of a scan$/.test(r.from) ? 'Life and Mana scanned' : r.scan ? 'Not scanned' : '';
  const panels = rows.filter((r) => /^panel/.test(r.from)), state = !panels.length ? 'none' : panels.some((r) => r.from !== 'panel') ? 'old' : 'read';
  const sh = (o.player && o.player.sheet) || {}, seen = (sh.notes || []).concat(sh.refused && sh.refused.length ? ['Not used: ' + sh.refused.join('; ')] : []);
  return { rows, panel: state, note: [splitNote(A), saleNote(o.player)].filter(Boolean).join(' '), last: seen.length ? 'Last scan of the character panel: ' + seen.join('. ') + '.' : '' };
}

// The parts of the Spirit need, one text for each. sp: the Spirit of the summary with parts, see spiritParts() of src/ledger.js.
function partLines(sp) {
  const P = sp && sp.parts;
  if (!P) return [];
  return P.rows.map((r) => plainName(r.name) + ': ' + r.amount + (r.n ? ', ' + r.each + ' for each of ' + r.n + (r.held ? ' skills in it' : '') : '') + (r.set ? ', only in weapon set ' + r.set : ''))
    .concat(P.quality ? ['Gem quality is not counted. With 20% quality: ' + P.quality] : [], P.other != null ? ['With the other weapon set: ' + P.other + ' there'] : []);
}
// The summary for the page. use { skill, trigger }: the skill that makes the damage figure. spirit.minions: the text of minionText, spirit.each: names.
function useOf(S) {
  if (!S) return S;
  const sp = S.spirit && Object.assign({}, S.spirit, { minions: minionText(S.spirit), each: countedOnce(S.spirit), lines: partLines(S.spirit) }), own = plainName(S.skill), part = plainName(S.part);
  return Object.assign({}, S, { spirit: sp || null }, own && { use: { skill: isTrigger(part) ? part : own, trigger: isTrigger(own) || isTrigger(part) } });
}
// The label of the uses per second: an attack has attacks, any other skill has uses. The skill is named when the figure is not of a plain attack.
// '' for a skill that a trigger starts: its rate is the one of the trigger, which is not known.
function rateLabel(S) {
  const name = plainName(S.skill), kind = String(S.kind || '');
  return kind === 'attack' || !name ? 'Attacks per second' : isTrigger(name) ? '' : 'Uses per second, ' + name;
}
// Spirit of minions: "1 of each: 52 Spirit. Each further Skeletal Sniper: 30". '' without a minion with a known cost.
// sp.further: [{ gem, each: Spirit for one more, count, typed: the user set the count, free: how many more cost nothing, unworn: no worn item grants the skill }]. sp.each: [{ gem, cost }], or names without a cost.
function minionText(sp) {
  const further = ((sp && sp.further) || []).map((x) => ({ gem: x.gem, cost: x.each, count: x.count, typed: x.typed, free: x.free, unworn: x.unworn })), rows = (further.length ? further : (sp && sp.each) || []).filter((x) => x && x.cost > 0);
  if (!rows.length) return '';
  const some = rows.some((x) => x.typed || x.count > 1), sum = sp.reserved == null ? '' : ': ' + Math.round(sp.reserved) + ' Spirit';
  return (some ? rows.map((x) => (x.count || 1) + ' ' + plainName(x.gem)).join(', ') : '1 of each') + sum + '. Each further ' + rows.map((x) => plainName(x.gem) + ': ' + Math.round(x.cost) + (x.free > 0 ? ' (' + x.free + ' more ' + (x.free === 1 ? 'needs' : 'need') + ' no Spirit' + (x.unworn ? ' with the item that grants the skill' : '') + ')' : '')).join(', ');
}
// Names of minions that are counted once and have no known cost for a further one.
const countedOnce = (sp) => ((sp && sp.each) || []).map((x) => (x && x.gem ? (x.cost > 0 ? '' : x.gem) : x)).filter((x) => x && !((sp.further || []).some((f) => f.gem === x && f.each > 0))).map(plainName);

// A saved item that was seen with a sale note has no known replacement: it still counts, and its name stands under the totals.
const COUNTS = (x) => !['charm', 'life', 'mana', 'weapon3', 'weaponExtra'].includes(x.kind);
function saleNote(p) {
  const l = (((p || {}).worn || {}).slots || []).filter((x) => x.state === 'sale' && COUNTS(x));
  return l.length ? 'Counted, seen with a sale note: ' + l.map((x) => x.name + ' (' + x.label + ')').join(', ') + '. Capture the item you wear now if it is another one.' : '';
}

// What a full reading of the character still needs: one scan of the character panel and one capture of the worn items.
// { text, hint, kind }, or null with nothing open. kind: the button, 'scan', 'capture' or 'stop'. scanKey: the key of the scan as text.
//   The scan is missing until the panel was read once. It is old when an attribute passive changed since, or the level below 70. A scan
//   that read no attributes is named as such.
//   The capture is missing with a place that has nothing saved, or with a saved item in the state Old, Likely or Sale note. The charms count
//   up to the charm slots of the character. A jewel counts for each jewel socket taken in the tree.
const NAMED = 4; // items named in the line
function readingOf(o, scanKey) {
  const p = o.player || {}, A = steps.attrsOf(o), R = steps.resOf(o), sh = p.sheet || {}, c = p.capture && p.capture.mine ? p.capture : null, all = (p.worn || {}).slots || [];
  if (c) return { text: 'Gear capture: ' + c.saved + ' of ' + c.need + ' saved.' + (c.nextLabel ? ' Next: ' + c.nextLabel + '.' : ''), hint: c.question ? c.question.name + '. ' + c.question.text : c.hint || '', kind: 'stop' };
  const scan = !sh.at ? (sh.resOff ? 'Character panel scanned, the figures do not fit the saved items.' : 'Character panel not scanned.') : A && !A.known && A.from !== 'panel' ? 'Character panel scanned, attributes not read.' : (A && !A.known) || (sh.res && R && R.from !== 'panel') ? 'Character panel scanned before a change.' : '';
  const S = (o.gear && o.gear.summary) || {}, charms = all.filter((x) => x.kind === 'charm'), room = Math.max(0, Math.min(charms.length, S.charmSlots == null ? 0 : S.charmSlots) - charms.filter((x) => x.name).length);
  const open = all.filter((x) => x.state === 'missing' && x.kind !== 'weapon3' && x.kind !== 'weaponExtra' && x.kind !== 'charm').concat(charms.filter((x) => !x.name).slice(0, room)), copy = open.concat(all.filter((x) => x.state === 'old' || x.state === 'likely')), jewels = copy.filter((x) => x.kind === 'jewel').length, sale = all.filter((x) => x.state === 'sale');
  const n = copy.length + sale.length, items = count(n, 'item') + ' to copy';
  if (scan) return { text: scan, hint: 'Open it in the game and press ' + (scanKey || 'Ctrl+Shift+G') + '.' + (n ? ' After it: ' + items + '.' : ''), kind: 'scan' };
  if (!n) return null;
  const names = (jewels ? [jewels === 1 ? 'Jewel' : jewels + ' jewels'] : []).concat(copy.filter((x) => x.kind !== 'jewel').map((x) => x.label), sale.map((x) => x.name)), rest = names.slice(NAMED).length;
  return { text: all.some((x) => x.name) ? items + ': ' + names.slice(0, NAMED).join(', ') + (rest ? ' and ' + rest + ' more' : '') + '.' : 'The worn items are not saved.', hint: 'Press Capture gear, then hover ' + (n === 1 ? 'it' : 'each one') + ' in the game and press Ctrl+C or Ctrl+D.', kind: 'capture' };
}

// What is known of the attribute passives. '' when the totals are known. A: steps.attrsOf().
function splitNote(A) {
  const list = (f) => ATTR.map(([k, label]) => f(k) + ' ' + label).join(', ');
  if (A && A.known && A.from === 'globes' && A.use) return 'The attribute passives (' + list((k) => A.use[k]) + ') come from the maximum Life and Mana of a screen scan and the saved items. A scan of the character panel confirms them.';
  if (!A || A.known || !A.open) return '';
  const one = A.open === 1, scan = A.from === 'panel' || A.from === 'globes', parts = [];
  parts.push(scan ? 'The attribute of ' + A.open + ' passive' + (one ? '' : 's') + ' changed after the scan and is not known.' : 'The attribute of ' + A.open + ' taken passive' + (one ? '' : 's') + ' is not known: the game log does not state it.');
  parts.push('The low figure counts gear and fixed passives, the high figure also ' + (one ? 'this passive.' : 'every open passive.'));
  if (A.use && !scan && A.from !== 'likely' && !ATTR.some(([k]) => A.use[k])) parts.push('The guide does not say which attribute they have.');
  else if (A.use) parts.push('Assumption, ' + (scan ? 'the split of the scan with the guide for the open passives' : A.from === 'likely' ? 'the split that Life and Mana of the last screen scan give with the saved items' : 'the split of the guide') + ' (' + list((k) => A.use[k]) + '): ' + ATTR.map(([k, label]) => label + ' ' + A[k].have).join(', ') + '.');
  parts.push('Scan the character panel once to read the totals.');
  return parts.join(' ');
}

// The gem level for each character level, with the highest attribute need of the skill gems of the stage: [{ level, at, needs: { int: 57 }, now }].
function gemLevels(G, level) {
  const names = G.rows.filter((r) => !G.special.includes(r.skill)).map((r) => r.skill), top = ledger.maxGemLevel(level);
  return ledger.GEMS.levelReq.map((at, i) => ({ level: i + 1, at: Math.max(1, at), now: i + 1 === top, needs: Object.fromEntries(ATTR.map(([k]) => [k, Math.max(0, ...names.map((n) => ledger.gemNeed(ledger.shareOf(n, k), i + 1)))]).filter(([, n]) => n)) }));
}
// What a swap ends or eases. ch: { res: { fire: [before, after] }, attrs: { str: [before, after, need] } } of src/ledger.js.
function gainsOf(ch) {
  const out = [], up = (name, x, y, need, unit) => { if (x < need && y > x) out.push(name + (y >= need ? ' reaches ' + need : ' rises to ' + Math.round(y)) + unit); };
  if (!ch) return out;
  if (ch.res) for (const [k, , name] of RES) if (name && ch.res[k]) up(name, ch.res[k][0], ch.res[k][1], CAP, '%');
  if (ch.attrs) for (const [k, name] of ATTR) if (ch.attrs[k]) up(name, ch.attrs[k][0], ch.attrs[k][1], ch.attrs[k][2] || 0, '');
  if (ch.spirit && ch.spirit[2] != null) up('Spirit', ch.spirit[0], ch.spirit[1], ch.spirit[2], '');
  if (ch.charmSlots) up('Charm slots', ch.charmSlots[0], ch.charmSlots[1], ch.charmSlots[2], '');
  return out;
}
// The builds that want an item and the line it lacks: "Wanted by: ...", '' with none. The build of the player stands first. Kept for the last texts.
const wantedLines = new Map(), WANTED_KEPT = 8;
function wantedBy(raw, build) {
  if (!raw) return '';
  const key = ((build && build.title) || '') + '|' + raw;
  if (!wantedLines.has(key)) {
    let line = '';
    try { line = buildDemand.brief(raw, { own: buildDemand.ownOf(build) }) || ''; } catch (_) { /* the item has no line of a guide */ }
    wantedLines.set(key, line);
    if (wantedLines.size > WANTED_KEPT) wantedLines.delete(wantedLines.keys().next().value);
  }
  return wantedLines.get(key);
}
// The last copied item for one player, or null. last: { at, name, base, itemClass, results, worn, raw }. raw: the item text.
// build: the build of that player.
//   page      the page it belongs to: 'flasks' for a charm or a flask, else 'gear'
//   against   the worn item it was compared with. pct: damage and survival as one percent. grade: percent of the guide item
//   damage, survival   text of the change, '' with none. breaks, gains, repairs, risks, notes: lists of texts
//   wanted    the line of wantedBy()
//   isWorn    it is one of the worn items. unsure: its place says likely or has a sale note, a button confirms it. ask: no rule of src/wornCapture.js could tell
//   place     the place of the piece it was compared with. places: [{ slot, label, name }] to choose from, null for a slot with one place
function copiedOf(last, i, build) {
  const r = last && last.results[i];
  if (!r || (r.kind !== 'item' && r.kind !== 'unique')) return null;
  const lo = r.damageRange && Math.round(r.damageRange[0]), hi = r.damageRange && Math.round(r.damageRange[1]);
  const gains = gainsOf(r.change && !Array.isArray(r.change) ? r.change : null), told = new Set([].concat(r.breaks || [], r.risks || [], (r.fixes || []).map((t) => 'Repair: ' + t)));
  // A note such as "Fire resistance 74% to 75%" repeats what stands under the gains or the breaks.
  const about = gains.concat(r.breaks || []).map((t) => (/^(.+?) (?:reaches|rises|falls) /.exec(t) || [])[1]).filter(Boolean), again = (t) => about.some((a) => t.startsWith(a + ' ') && /^-?\d+%? to -?\d+%?$/.test(t.slice(a.length + 1)));
  const notes = [].concat(r.kind === 'unique' || r.verdict === 'na' ? r.lines || [] : [], r.notes || []).filter((t) => !told.has(t) && !again(t) && !/^(?:(?:Damage|Survival) \S+ \(estimate|In place of |Compared with )/.test(t));
  const beside = ((r.notes || []).map((t) => /^(?:In place of|Compared with) (.+)$/.exec(t)).find(Boolean) || [])[1];
  return {
    name: last.name, base: last.base, page: r.flask || /^(?:Charms|(?:Life|Mana) Flasks)$/.test(last.itemClass || '') ? 'flasks' : 'gear', slot: r.slotLabel || r.slot || '', verdict: r.verdict, trade: !!r.trade, pct: r.pctEq == null ? null : r.pctEq, grade: r.pctTarget == null ? null : r.pctTarget,
    against: r.against || beside || '', damage: r.damage == null ? '' : signed(r.damage) + (lo === hi ? '' : ', from ' + signed(lo) + ' to ' + signed(hi)), survival: r.survival == null ? '' : signed(r.survival),
    breaks: r.breaks || [], gains, repairs: (r.fixes || []).concat(r.left && r.left.length ? ['No change is known for: ' + r.left.join('; ')] : []), risks: r.risks || [], notes: notes.slice(0, 6), ask: !!(last.worn && last.worn.ask), isWorn: !!r.isWorn, unsure: !!r.unsure, place: r.place || '', places: r.places || null, at: last.at, wanted: wantedBy(last.raw, build)
  };
}

// The summary of the Craft page. brief: craftApp.brief(). Fields that are not there yet stay out.
function craftView(b) {
  if (!b) return null;
  const item = b.item && typeof b.item === 'object' ? { name: text(b.item.name), head: text(b.item.head) } : b.item ? { name: text(b.item), head: '' } : null;
  const s = b.session, run = b.run, out = { item };
  out.session = s ? { steps: +s.steps || 0, spentText: text(s.spentText), nextText: text(s.nextText) } : null;
  if (run) out.run = { state: text(run.state), nextAt: run.nextAt || null, done: +run.done || 0, total: +run.total || 0 };
  if (b.best !== undefined) out.best = b.best ? { id: text(b.best.id), name: text(b.best.name), profitText: text(b.best.profitText) } : null;
  // The targets by status, the closest one and what to pay for its item. They come after the list was made once.
  if (b.counts) Object.assign(out, { counts: Object.assign({}, b.counts), near: b.near ? { id: text(b.near.id), name: text(b.near.name), status: text(b.near.status), needText: text(b.near.needText), rangeText: text(b.near.rangeText) } : null, buyText: text(b.buyText), lucky: b.lucky ? { id: text(b.lucky.id), name: text(b.lucky.name), text: text(b.lucky.text) } : null });
  return out;
}

// { node id: 'weapon set 1' } of the passives a stage has in its weapon sets.
const setIds = (ph) => { const out = {}; for (const s of guideParts.setsOf(ph)) for (const n of s.ids) out[n] = out[n] ? 'both weapon sets' : 'weapon set ' + s.set; return out; };
const slotName = (slot) => { const [, kind, n] = /^([a-z]+?)(\d*)$/.exec(slot) || [, slot, '']; return (SLOT_LABEL[slot] || SLOT_LABEL[kind] || kind.replace(/^./, (c) => c.toUpperCase())) + (n && !SLOT_LABEL[slot] ? ' ' + n : ''); };

function sections(ctx) {
  // Everything the step rules read about one player. Several sections read it: it is kept until fresh() is called.
  const kept = new Map();
  const once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
  const inputOf = (i) => once('in' + i, () => {
    const gear = ctx.gear(i), last = ctx.lastItem(), plan = ctx.flaskPlan(i);
    return {
      build: ctx.builds()[i], player: ctx.player(i), gear, res: ctx.res(i), quests: ctx.quests(i), questsAll: ctx.questsAll ? ctx.questsAll(i) : ctx.quests(i), tree: ctx.treeData, route: steps.withoutSkipped(ctx.route(i, gear), (gear || {}).goals, (ctx.player(i) || {}).endgame), zone: ctx.zone(i),
      flaskPlan: plan ? { slots: plan.slots, rows: plan.rows, effects: plan.effects, next: plan.next, notes: plan.notes, guide: plan.guide || null } : null,
      item: last && last.results[i] ? { at: last.at, name: last.name, base: last.base, result: last.results[i] } : null, now: Date.now()
    };
  });
  const stepsFor = (i) => once('steps' + i, () => { const o = inputOf(i); return o.build ? steps.stepsOf(o) : []; });

  function nav() {
    const i = ctx.who(), p = inputOf(i).player, u = ctx.update(), ui = ctx.ui();
    const warn = stepsFor(i).filter((s) => s.kind === 'warn').length;
    return {
      title: ctx.title, pid: i, char: p.charName || '', level: p.level || 0, page: ctx.page(),
      update: u.available ? { version: u.available.version, busy: !!u.busy, error: u.error || '' } : null,
      badges: { build: warn, craft: 0 }, without: has('craft') ? [] : ['craft'], own: { craft: ctx.own('craft'), atlas: ctx.own('atlas') }, open: { craft: ctx.ownOpen('craft'), atlas: ctx.ownOpen('atlas') },
      theme: ui.theme, note: ctx.closing() ? 'close' : ''
    };
  }

  const has = (name) => (ctx.features || {})[name] !== false; // src/edition.js
  const sellOf = () => Object.assign({ here: has('salesLog') }, ctx.sell());
  // Why Ctrl+D starts no check now: 'price', 'key', 'start', 'down', or '' while it works.
  const copyWhy = () => (ctx.keys().find((k) => k.id === 'copyKey') || {}).why || '';
  const isOld = (t) => !!t.at && Date.now() - Date.parse(t.at) >= OLD_TABLE;
  function faults() {
    const out = ctx.faults().map((f) => {
      if (f.act) return f;
      const page = /^page-(.+)$/.exec(f.key), key = /^key-(.+)$/.exec(f.key);
      const act = page ? { type: 'pageReload', file: page[1], label: 'Load again' } : key && ctx.canSet(key[1]) ? { type: 'page', page: 'settings', label: 'Hotkeys' } : null;
      return Object.assign({}, f, { act }, page ? { text: f.text.replace(/( stopped twice\.).*$/, '$1').replace(/^.*(?= stopped twice)/, (t) => TOOL_PAGES[page[1]] || t) } : null);
    });
    const log = ctx.log(), stash = ctx.stash(), u = ctx.update();
    if (u.failed) out.push({ key: 'update', text: 'The update was not installed. ' + u.error, act: { type: 'page', page: 'settings', label: 'Settings' } });
    if (!log.ok) out.push({ key: 'log', text: (log.error ? 'Game log not read: another program holds it, or it was moved.' : 'Game log not found.') + ' Level, passives and zones are not read.', act: { type: 'page', page: 'settings', label: 'Set the path' } });
    if (ctx.priceOn() && stash.on && stash.state === 'failed') out.push({ key: 'stash', text: 'StashSage engine stopped. Checks run without its model price.', act: { type: 'stashStart', label: 'Start again' } });
    return out.concat(tableFault(ctx.tables().filter((t) => isOld(t) || t.part)));
  }

  // One line for the price tables that are old or were read in part.
  const TABLE = { stacks: 'Currency', uniques: 'Unique' };
  function tableFault(list) {
    if (!list.length) return [];
    const day = (t) => (/T/.test(t.at) ? dayOf(Date.parse(t.at)) : t.at.slice(0, 10)), old = list.filter(isOld), busy = list.some((t) => t.busy), name = (t) => TABLE[t.key] || t.name;
    const ends = [...new Set(old.map((t) => t.error).filter(Boolean))], say = (names, at) => names.map((n, k) => (k ? n.toLowerCase() : n)).join(' and ') + ' prices are from ' + at + '.';
    const text = (old.length > 1 && new Set(old.map(day)).size === 1 ? [say(old.map(name), day(old[0]))] : old.map((t) => say([name(t)], day(t)))).concat(ends.length ? 'Last refresh: ' + ends.join(' ') : [], list.filter((t) => !isOld(t)).map((t) => name(t) + ' prices: ' + t.error));
    return [{ key: 'tables', text: text.join(' '), act: { type: 'tableRefresh', table: list.length > 1 ? 'all' : list[0].key, label: busy ? 'Reading' : 'Refresh', off: busy } }];
  }

  // The gear verdict of a check, when the same item is an upgrade for the player.
  function wearOf(c, i) {
    const last = ctx.lastItem(), r = last && last.results[i];
    if (!c || !r || !r.slot || r.isWorn || (r.verdict !== 'upgrade' && r.verdict !== 'unique')) return null;
    if (plain(last.raw) !== plain(c.text)) return null;
    return { text: 'Upgrade: ' + (r.slotLabel || r.slot) + (r.pctEq != null ? ', ' + (r.pctEq > 0 ? '+' : '') + r.pctEq + '%' : '') };
  }
  // What the user reported about the item of a check stands in place of the advice. e: its entry in the own listings.
  const OWN = { listed: 'Listed', sold: 'Sold' };
  // An item with a price note is listed by itself. A new check of it says what to do with that ask: lower it, raise it or keep it.
  const viewOf = (c, rates, e) => { const v = checkView(c, rates); return Object.assign(v, e ? { act: e.state === 'listed' && e.noted ? askAct(v.act, c, e, rates) : null, own: OWN[e.state] + (e.ask ? ' at ' + inEx(e.ask.text, rates) : '') + '.' } : { own: '' }); };
  // Two amounts in one currency are compared as they are: their values in Exalted Orbs can have the rates of two days.
  function askStep(c, e) {
    const a = c.amount, b = e.ask, same = !!a && !!b && a.currency === b.currency, x = !a ? 0 : same ? a.value : a.ex, y = !b ? 0 : same ? b.value : b.ex;
    return !(x > 0) || !(y > 0) ? null : x < y * 0.95 ? -1 : x > y * 1.05 ? 1 : 0;
  }
  function askAct(a, c, e, rates) {
    const step = askStep(c, e), say = (t) => t.replace(/^List at /, step < 0 ? 'Lower it to ' : 'Raise it to ');
    if (!a || a.key !== 'list' || step == null || !/^List at \d/.test(a.text) || (step < 0 && / or more$/.test(a.text))) return a;
    return step ? Object.assign({}, a, { text: say(a.text), full: say(a.full) }) : { key: 'keep', text: 'Keep ' + inEx(e.ask.text, rates), full: 'Keep ' + inEx(e.ask.text, rates), more: '' };
  }
  // The short form of each check is made once for the rates of now.
  let shortRows = new WeakMap(), shortAt = '';
  function shortOf(c, rates) {
    const at = rates.divine + '|' + rates.chaos;
    if (at !== shortAt) { shortAt = at; shortRows = new WeakMap(); }
    if (!shortRows.has(c)) shortRows.set(c, checkRow(c, rates));
    return shortRows.get(c);
  }
  const rowOf = (c, rates, e) => { const r = shortOf(c, rates), low = !!e && e.state === 'listed' && e.noted && r.todo === 'list' && !/ or more$/.test(r.price) && askStep(c, e) < 0; return Object.assign({}, r, e ? { todo: low ? 'list' : '', verdict: low ? 'Lower' : OWN[e.state] } : null); };
  // The checks "To list" shows: the newest check of each item, with the verdict List and without a report of the user.
  function toListOf(all, rates) {
    const seen = new Set(), out = new Set();
    for (const c of all) {
      const k = itemKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      if (shortOf(c, rates).todo === 'list' && !ctx.ownListings.of(c)) out.add(c);
    }
    return out;
  }
  function home() {
    const i = ctx.who(), rates = ctx.rates(), all = ctx.checks.list(), last = all[0] || null, recent = [];
    const same = (a, b) => a.name === b.name && a.sub === b.sub;
    for (const c of all) {
      if (recent.length === RECENT) break;
      if (c !== last && !same(c, last) && !recent.some((x) => same(x, c))) recent.push(c);
    }
    const free = !!(ctx.builds()[i] || {}).free, own = ctx.ownListings, reading = !free && inputOf(i).build ? readingOf(inputOf(i), String(ctx.key('scan')).replace('Control', 'Ctrl')) : null;
    const list = free ? [] : stepsFor(i).filter((s) => !(reading && s.act && s.act.type === 'captureStart')); // the reading line has this button
    const ask = own.view().listed.filter((e) => e.open && (e.worth || e.left)); // from 1 Chaos Orb. Prices has every one
    return {
      last: last ? Object.assign(viewOf(last, rates, own.of(last)), { lines: [], brief: [], wear: wearOf(last, i) }) : null,
      recent: recent.map((c) => rowOf(c, rates, own.of(c))), own: ask.length ? Object.assign({}, ask[0], { more: ask.length - 1 }) : null,
      craft: has('craft') ? craftView(ctx.craft()) : null, step: list[0] || null, more: Math.max(0, list.length - 1), copy: copyWhy(), reading, free
    };
  }

  // The row of a check with what the user reported about the item. row: the checks of a run, newest first. count: their
  // number. before: the figures of the checks before the newest one.
  function listRow(row, rates) {
    const c = row[0], e = ctx.ownListings.of(c);
    return Object.assign(rowOf(c, rates, e), {
      count: row.length, before: row.slice(1, 1 + BEFORE).map((x) => ({ at: x.at, price: shortOf(x, rates).price })),
      own: e ? { state: e.state, ask: e.ask ? inEx(e.ask.text, rates) : '', at: e.state === 'sold' ? e.end : e.at, listed: e.at != null } : null
    });
  }
  function prices() {
    const f = ctx.checkFilter(), all = ctx.checks.list(), rates = ctx.rates(), toList = toListOf(all, rates), found = ctx.checks.list(f).filter((c) => f.todo !== 'list' || toList.has(c)), days = ctx.checks.days(), run = runs(all), rows = [];
    found.forEach((c, i) => { if (i && run.get(c) === run.get(found[i - 1])) rows[rows.length - 1].push(c); else rows.push([c]); });
    const id = ctx.openCheck(), s = ctx.stash(), at = id ? rows.findIndex((r) => r.some((c) => c.id === id)) : -1, open = at < 0 ? null : rows[at][0], b = ctx.builds()[ctx.who()]; // the open row shows its newest check
    // The figure of an own listing: its last price check, else the ask of the Unique in the price table. table: it is that ask.
    const asked = (e) => {
      const [name, base] = /, Unique$/.test(e.sub) && ctx.uniques ? e.name.split(', ') : [], l = ((name && (ctx.uniques().items || {})[name]) || []).filter((x) => x.base === base && x.ex > 0), x = l.find((y) => !y.corrupted) || l[0];
      return x ? { text: inEx(money(x.ex, rates), rates), at: 0, table: true } : null;
    };
    const market = (key, e) => { const c = all.find((x) => x.text && itemKey(x) === key && shortOf(x, rates).price), r = c && shortOf(c, rates); return r ? { text: r.price + (r.mark ? ', ' + r.mark : ''), at: c.at } : asked(e); };
    return {
      on: ctx.priceOn(), copyKey: ctx.copyKeyOn(), stash: { on: s.on, state: s.state, trained: s.trained || '', installed: s.state !== 'missing', here: has('engine') }, sell: sellOf(), popSeconds: ctx.popSeconds(),
      checks: (f.all ? rows : rows.slice(0, Math.max(SHOWN, at + 1))).map((r) => listRow(r, rates)), total: days.reduce((n, d) => n + d.count, 0),
      found: found.length, rows: rows.length, toList: toList.size, filter: Object.assign({}, f), days, classes: ctx.checks.classes(),
      open: open ? Object.assign(viewOf(open, rates, ctx.ownListings.of(open)), { text: open.text, search: (open.search || []).map((t) => t.replace(/^([^:]+): (\d+): /, '$1 $2: ')), wanted: wantedBy(open.text, b) }) : null,
      own: ctx.ownListings.view(market), copy: copyWhy(), rune: ctx.rune(), known: ctx.known(), scanKey: ctx.key('scan'), valuable: buildDemand.valuable({ divine: rates.divine, read: ctx.craftRead ? ctx.craftRead() : null }),
      index: ctx.index ? ctx.index() : null, // listing index 29
      tables: ctx.tables().map((t) => Object.assign({}, t, { old: isOld(t) }))
    };
  }

  // What the character record knows of a worn place (src/character.js): { place, worn: { state, why }, capture, change }
  //   state    'read', 'likely', 'sale' (seen with a sale note), 'old', 'missing'. capture: the same place while a capture
  //            runs: 'read', 'next', 'skipped', 'open', else ''
  //   change   the last change of the place: { at, text, sure, recent }, or null
  function placeInfo(p, place) {
    const w = p.worn || {}, c = p.capture, s = (w.slots || []).find((x) => x.slot === place), n = c && c.mine ? (c.slots || []).find((x) => x.slot === place) : null, x = (w.changes || []).find((y) => y.slot === place);
    return {
      place, worn: s ? { state: s.state, why: s.why || '' } : { state: 'missing', why: '' }, capture: n ? n.state : '',
      change: x ? { at: x.at, text: (x.to || 'none') + (x.from ? ' in place of ' + x.from : ''), sure: x.sure !== false, recent: Date.now() - x.at < UNDO_FOR } : null
    };
  }
  // One row per slot of the guide. problems: what is wrong with the piece. step: what to do about the slot next, '' for a piece that stays and for an
  // empty place. asks: what the trade search asks for, for a row with a search. Rows with a step stand first, in the order of the next steps (list).
  // An open jewel step (list) stands on a jewel place: an empty one, or the one gearPlan.check names. buy: the key of its search.
  function gearRows(o, idx, live, i, list) {
    const G = o.gear, b = o.build;
    if (!live) { // another stage than the current one: the items of the guide
      return steps.guideGear(b, idx).map((g) => ({ slot: g.slot, idx: 0, label: g.label, name: '', want: g.want, ...(g.item ? { item: g.item, unique: g.unique, runes: g.runes || '', unread: g.unread || 0 } : {}) }));
    }
    const order = new Map(((G.plan || {}).order || []).map((x) => [x.slot + ':' + x.idx, x])), MANY = ['ring', 'jewel']; // idx of these is their place
    const first = new Map(), at = (r) => (r.step ? (first.has(r.slot + ':' + r.idx) ? first.get(r.slot + ':' + r.idx) : 900) : 999);
    let needs = null;
    list.forEach((s, k) => { const key = (s.trade || s.slot || '') + ':' + (s.idx || 0); if (!first.has(key)) first.set(key, k); });
    const asked = (slot, n) => { const s = ctx.slotSearch ? ctx.slotSearch(i, slot, n, needs || (needs = ctx.needs(i)), askedIn(G.plan, slot, n, (o.player || {}).resFix)) : null; return s ? { asks: s.asks || [], askWarn: s.warn || '' } : {}; };
    const buys = list.filter((s) => s.search && (!s.slot || s.slot === 'jewel')), spots = (G.rows || []).filter((r) => r.slot === 'jewel' && (r.empty || r.goals)), ofPlace = (r) => 'piece:' + r.place, buyAt = (r) => {
      // The goals of the guide are for one place each. The last row also has the ones no row stands for.
      if (r.place && spots.includes(r) && buys.some((s) => /^piece:/.test(s.key))) return buys.filter((s) => s.key === ofPlace(r) || (r === spots[spots.length - 1] && !spots.some((y) => s.key === ofPlace(y))));
      const k = spots.indexOf(r); return k < 0 ? [] : k < spots.length - 1 ? buys.slice(k, k + 1) : buys.slice(k); };
    return (G.rows || []).map((r) => {
      const x = order.get(r.slot + ':' + r.idx), keep = !!(r.isGuideUnique || r.buildUnique || r.keep), dep = r.dep || '', look = (x && x.look) || [], fixes = r.fixes || [];
      const why = String((x && x.why) || '').split('. ').filter((t) => t && !/^\d+% of the guide item$/.test(t) && !/^(?:Unused|Weak) lines?: /.test(t) && t.replace(/\.$/, '') !== 'The goals of this build keep it' && !dep.includes(t)), all = r.empty ? [] : [...new Set((r.problems || []).concat(why))];
      const mine = buyAt(r), told = mine.map((s) => s.text + ', ' + s.short), step = mine.length ? told[0] : r.empty ? '' : fixes[0] || (keep || dep || !look.length ? '' : 'Look for: ' + look.slice(0, 2).join(', ')), trade = r.slot !== 'jewel' && /^Look for: /.test(step);
      return Object.assign(placeInfo(o.player, MANY.includes(r.slot) ? r.slot + (r.idx + 1) : rowPlace(r.slot, (o.player.worn || {}).slots || [])), {
        slot: r.slot, idx: r.idx, label: r.label, name: r.name || '', base: r.base || '', grade: r.grade == null ? null : r.grade,
        problems: all, step,
        keep: keep ? (r.isGuideUnique ? 'Keep, unique of the guide' : r.buildUnique ? 'Keep, unique of the build' : 'Keep, goal of the build') : dep ? 'Keep, other items need it' : 'Keep',
        look: r.empty ? [] : look, want: r.want || [], other: r.other || [], holds: (dep ? [dep] : []).concat(r.holds || []), low: (r.weak || []).map((w) => w.label + ' (tier ' + w.tier + ')'), dead: r.dead || [], fixes: mine.length ? told.slice(1).concat(fixes) : fixes.slice(1),
        trade, buy: mine.length ? mine[0].key : ''
      }, trade ? asked(r.slot, r.idx) : {});
    }).sort((a, b) => at(a) - at(b));
  }
  function sessionOf(i) {
    const now = ctx.recap(), last = ctx.lastRecap(), one = (r) => {
      const p = r && (r.players || [])[i];
      return p ? { minutes: r.minutes || 0, deaths: p.deaths || 0, worst: p.worst || '', from: p.from, to: p.to } : null;
    };
    return { start: now.start || null, now: now.start ? one(now) : null, last: one(last) };
  }
  // The tree section of a stage without a tree in the guide: the points of the route from the build data. null without a route.
  function treeOfRoute(p, route) {
    if (!route) return null;
    const used = (p.taken || []).length;
    return { size: used + route.steps.length, taken: used, used, ahead: '', next: [], nextIds: [], goals: [], refund: [], refundIds: [], off: [], offIds: [], links: [], unlinked: 0, unknown: 0, sets: [], notables: [], keystones: [], guideIds: [] };
  }
  // The skill of an ascendancy notable with what goes in its sockets: { skill, holds: [name], supports: [name], ideas: [name] }, null for a skill the stage does not list.
  const skillGems = (G, skills) => { const r = G.rows.find((x) => !x.inside && (skills || []).includes(x.skill)); return r ? { skill: r.skill, holds: r.holds.map((x) => x.name), supports: r.supports.map((x) => x.name), ideas: r.ideas.map((x) => x.name) } : null; };
  // The gear of the Squire with the names of its slots.
  const named = (g) => (!g ? null : !g.squire ? g : Object.assign({}, g, { squire: g.squire.map((x) => Object.assign({}, x, { label: x.slot === 'jewel' ? 'Jewel' : slotName(x.slot) })) }));
  // The passives of the weapon sets: { list: [{ set, size, taken, goals }], points }, null for a stage without them. points: the weapon set points from quests.
  const setsOf = (T, o) => (T.sets && T.sets.length ? { list: T.sets, points: steps.weaponPoints(o.questsAll, o.player.level) } : null);
  function build() {
    const i = ctx.who(), all = ctx.builds(), b = all[i];
    if (!b || b.free) return { pid: i, none: true, free: !!b, players: b && ctx.players() > 1 ? all.map((x, k) => ({ id: k, label: x.label + ', ' + (x.free ? 'No build' : x.className) })) : null };
    const o = inputOf(i), p = o.player, live = ctx.phase(b, p.level), at = p.view == null ? live : Math.max(0, Math.min(b.phases.length - 1, p.view)), ph = b.phases[at];
    const route = at === live ? o.route : null, T = steps.treeOf(o, at) || treeOfRoute(p, route), attrs = steps.attrsOf(o), G = steps.gemsOf(o, at), W = p.worn || {};
    const list = stepsFor(i), low = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, ''), asc = new Set((p.ascTaken || []).map(low)), had = (n) => asc.has(low(n)), A = ascPlan.planOf(o, at);
    return {
      pid: i, players: ctx.players() > 1 ? all.map((x, k) => ({ id: k, label: x.label + ', ' + (x.free ? 'No build' : x.className) })) : null,
      title: b.title || '', cls: b.className + (b.ascendancy ? ', ' + b.ascendancy : ''), asc: b.ascendancy || '', className: b.className,
      stage: { at, live, names: b.phases.map((x) => x.name + ' (' + (x.older ? 'older version' : x.min === x.max ? x.min : x.min + ' to ' + x.max) + ')'), own: engine.ownStageOf(b) === live }, // own: the player chose the current stage
      steps: list, stepsNote: steps.stepsNote(o), totals: totalsOf(o),
      checks: steps.checksOf(o), note: ph.note || '', tips: b.tips || [], session: sessionOf(i),
      gear: {
        rows: gearRows(o, at, at === live, i, list), runes: steps.guideGear(b, at).filter((g) => g.runes).map((g) => ({ label: g.label, item: g.item, runes: g.runes })), live: at === live, saved: (W.slots || []).some((x) => x.name), settings: /^(spell|minion)$/.test(styleOf(b)) ? null : W.settings || null, copied: copiedOf(ctx.lastItem(), i, b),
        guide: named(((o.gear || {}).guide || {})[at]), summary: (at === live && useOf((o.gear || {}).summary)) || null, profile: (at === live && (o.gear || {}).profile) || null, next: at === live && ctx.nextPiece ? ctx.nextPiece(i) : null,
        capture: p.capture && p.capture.mine ? { saved: p.capture.saved, need: p.capture.need, next: p.capture.next, nextLabel: p.capture.nextLabel, hint: p.capture.hint || '', message: p.capture.message, question: p.capture.question || null, complete: p.capture.complete } : null
      },
      // hint: the need without a typed figure
      typed: { need: p.attrNeed || {}, hint: Object.fromEntries(['str', 'dex', 'int'].map((k) => [k, attrs ? attrs[k].gems : (ph.attrs || {})[k] || 0])), extra: p.resExtra || {}, notes: ((o.gear || {}).summary || {}).typedNotes || [] },
      flaskPlan: o.flaskPlan ? Object.assign({}, o.flaskPlan, { guide: (o.flaskPlan.guide || {})[at] || [], rows: o.flaskPlan.rows.map((r) => Object.assign({}, r, placeInfo(p, r.slot))) }) : null,
      gems: Object.assign(G, { buy: G.buy.map((x) => { const price = x.place.kind === 'lineage' ? ctx.gemPrice(x.name) : null; return Object.assign({}, x, { price: price ? price.text : '', text: gemSource.textOf(x.place, price), where: gemSource.whereOf(x.place), day: price ? price.day : '' }); }), next: steps.nextStage(o, at), pick: ctx.gemPick(i), scanKey: ctx.key('scan'), main: ledger.mainSkill(b, ph) || '', top: ledger.maxGemLevel(p.level), levels: gemLevels(G, p.level), minions: minionsOf(o, at, at === live, G), vendor: (b.vendor || []).map((x) => ({ label: x.label, text: x.text })) }),
      play: skillUse.playOf({ idx: at, rowsAt: (k) => (k === at ? G : steps.gemsOf(o, k)).rows, main: (k) => ledger.mainSkill(b, b.phases[k]) || '', keys: ctx.gameKeys(), saved: p.skillKeys }),
      tree: T ? {
        points: (route && route.points) || null, used: T.used, size: T.size, taken: T.taken, route: route ? { next: route.next, steps: route.steps, refund: route.refund, nodes: route.nodes || [] } : null,
        sets: setsOf(T, o), link: route ? '' : steps.linkText(T), ahead: route ? '' : T.ahead, next: T.next, goals: route ? [] : T.goals.slice(0, 10), more: route ? 0 : Math.max(0, T.goals.length - 10),
        refund: route ? [] : T.refund, refundN: route ? 0 : T.refundIds.length, off: route ? route.off : T.off, offN: (route || T).offIds.length, notables: T.notables, keystones: T.keystones,
        ids: route ? { taken: p.taken || [], next: [route.next.id], guide: T.guideIds.concat(route.steps.map((s) => s.id)), refund: route.refundIds, off: route.offIds, asc: A ? A.takenIds : [], ascPlan: A ? A.order : [], ascNext: A && A.next ? A.next.ids : [], sets: setIds(ph) }
          : { taken: p.taken || [], next: T.nextIds, guide: T.guideIds, refund: T.refundIds, off: T.offIds, asc: A ? A.takenIds : [], ascPlan: A ? A.order : [], ascNext: A && A.next ? A.next.ids : [], sets: setIds(ph) },
        tracking: !!p.tracking
      } : null, ascendancy: A ? Object.assign({}, A, { taken: A.taken.map((x) => Object.assign({}, x, { auto: had(x.name), gems: skillGems(G, x.skills) })), steps: A.steps.map((s) => Object.assign({}, s, { gems: skillGems(G, s.skills) })) }) : null, treeError: ctx.treeData ? '' : 'The data of the passive tree was not read. Install the program again.'
    };
  }

  function settings() {
    const i = ctx.who(), b = ctx.builds()[i], p = inputOf(i).player, ui = ctx.ui(), log = ctx.log(), f = ctx.filter(), u = ctx.update(), g = ctx.guides(), edit = ctx.keyEdit(), links = b ? ctx.links(i) : { choices: [], current: '' };
    return {
      pid: i,
      build: { title: b ? b.title || '' : '', cls: b ? b.className + (b.ascendancy ? ', ' + b.ascendancy : '') : '', choices: links.choices || [], current: links.current || '' },
      char: p.charName || '', needName: !!b && !b.free && !p.charName && (!b.classMatch || b.classMatch === '.'), noLine: !!p.charName && p.nameSeen === false && !!log.ok, level: p.level || 0, guides: { at: g.fetchedAt || null, stages: g.stages || 0, busy: !!g.busy, errors: g.errors || [] },
      players: ctx.players() > 1 ? ctx.players() : null, beside: !!ctx.beside && ctx.beside(), plays: ctx.plays ? ctx.plays() : 0, league: ui.league, log: { ok: !!log.ok, path: ctx.logPath(), typed: !!ctx.logTyped() },
      filter: { at: f.at || null, saved: !!f.path, error: f.error || '', auto: !!f.auto },
      look: { theme: ui.theme, themes: ctx.themes, scale: ui.scale }, screens: ctx.screens(), sell: sellOf(),
      // A key with no use now is left out when it cannot be changed: Ctrl+Shift+C while the clipboard helper runs.
      keys: ctx.keys().filter((k) => k.state !== 'off' || k.id === 'copyKey' || ctx.canSet(k.id)).map((k) => Object.assign({}, k, { set: ctx.canSet(k.id), wait: edit.wait === k.id, error: edit.id === k.id ? edit.error : '' })),
      update: { current: u.current, version: u.available ? u.available.version : '', busy: !!u.busy, checking: !!u.checking, error: u.error || '', at: u.checkedAt || null, auto: !!u.auto, canAuto: !!u.canAuto, wait: u.wait || '' }
    };
  }
  // A row the user ticks: { text, skip }, or null. key: egTick in actions.js. skip: the step was taken off the list, it was not done.
  function tickOf(i, key) {
    const o = inputOf(i), g = ((o.gear && o.gear.goals) || []).find((x) => 'step:' + x.key === key), row = g || (o.build ? steps.checksOf(o).rows.find((x) => x.key === key) : null);
    return row ? { text: row.text, skip: !!(g && g.tick && g.tick !== 'Done') } : null;
  }
  return Object.defineProperties({ nav, faults, home, prices, build, settings }, { fresh: { value: () => kept.clear() }, tickOf: { value: tickOf } });
}

// send(message) returns false while no page is there. The page is told after open(), when it has loaded.
function makePusher({ send, sections: of, page, log, wait }) {
  const names = Object.keys(of), stale = new Set(names), sent = new Map(), noted = new Set();
  let timer = null, v = 0, ready = false, shown = page || 'home', told = '';
  const wanted = () => ALWAYS.concat(NEEDS[shown] || []);

  function read(name) {
    try { return of[name](); } catch (e) {
      const why = (e && e.message) || String(e);
      if (!noted.has(name + why)) { noted.add(name + why); if (log) log('page section ' + name + ' failed ' + ((e && e.stack) || e)); }
      return { fault: why };
    }
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!ready) return false;
    const sec = {}, fresh = [];
    if (of.fresh) of.fresh();
    for (const name of wanted()) {
      if (!stale.has(name)) continue;
      const data = read(name), json = JSON.stringify(data);
      stale.delete(name);
      if (sent.get(name) !== json) { sec[name] = data; fresh.push([name, json]); }
    }
    if (!fresh.length && told === shown) return false;
    if (send({ v: v + 1, page: shown, sec }) === false) { for (const [name] of fresh) stale.add(name); return false; }
    v++;
    told = shown;
    for (const [name, json] of fresh) sent.set(name, json);
    return true;
  }
  const later = () => { if (!timer) { timer = setTimeout(flush, wait == null ? WAIT : wait); if (timer.unref) timer.unref(); } };
  return {
    dirty(...list) { for (const n of list.length ? list : names) if (names.includes(n)) stale.add(n); later(); },
    // Another page came on screen: its section is sent at once.
    show(name) { shown = name; stale.add('nav'); flush(); },
    open() { ready = true; sent.clear(); told = ''; for (const n of names) stale.add(n); flush(); },
    close() { ready = false; clearTimeout(timer); timer = null; },
    live: () => ready,
    flush
  };
}

module.exports = { sections, makePusher, craftView, totalsOf, useOf, splitNote, readingOf, copiedOf, gainsOf, runs, NEEDS, ALWAYS };
