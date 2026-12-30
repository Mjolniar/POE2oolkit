'use strict';
// A stored price check (src/main/checks.js) as the pages show it.
//   checkView(check, rates)   the check with what to do and its lines
//   checkRow(check, rates)    the short form for a table row
//   adviceOf(check, rates)    what to do with the item: { key, text, full, more }, null with nothing to do. text: the head of the card
//                             (headOf in src/priceShow.js): "List at 28 Divine", "Skip", "Check again", "Price it by hand". full: the same with an
//                             amount in Divine Orbs also in Exalted Orbs. more: what the item is worth when text has no amount
//   todoOf(check, rates), adviceLine(check, rates)   the same for the log and for the card: { key, text, why } and "Do: ...", '' for a card with
//                             an amount to list at. A stored line keeps these words
// checkRow: { id, at, name, cls, price, mark, note, gap, todo, verdict, trade, hasText, craft }
//   price   the figure as one short text, '' when there is none. A lower bound ends with "or more", an upper bound with "or less"
//   mark    one word beside the price: 'estimate', 'low confidence', 'few listings', 'not searched', or ''. gap: the same with its reason
//   verdict the action in one or two words: 'List', 'Skip', 'By hand' for an item to list that has no price to list at, ...
//   note    the text the game takes for a price note, '' without one. todo: the key of adviceOf. craft: the Craft page takes the item
// checkView: the row and { sub, kind, head, act, why, confidence, slow, look, brief, lines }
//   act     adviceOf. why: the reason of a check that measured nothing. confidence: 'Low. Asks differ widely.'. slow: the slow sale level
//   look    a low confidence on a dear item asks for a look at the trade search
//   brief   the other lines of the card's short form. lines: every other line
const { money, LEAST } = require('../sellPrice');
const show = require('../priceShow');

const TRADE = /^https:\/\/www\.pathofexile\.com\/trade2\//;
const KEYS = { list: 'List', skip: 'Skip', craft: 'Craft', wear: 'Wear', measure: 'Check again' };
const NO_CRAFT = /^(?:Tablet|Charms|(?:Life|Mana) Flasks|Waystones|Trial Coins|Relics|Wombgifts|Expedition Logbook|(?:Skill|Support|Meta) Gems)/; // item classes the Craft page does not take
// Why a check measured nothing, from its lines (src/priceCheck.js, appraise). The first rule with a line gives the advice.
//   none     the item has no line to search for
//   again    the search did not run or did not end: the same check can give a price later
//   byHand   the trade site answered: the same check gives the same answer
const REASONS = [
  ['none', /^No search: /],
  ['again', /Next search in \d+ (?:seconds|minutes)|trade site limit is near|trade site refuses searches|did not answer|did not load|price check failed|^No connection to the trade site|^The answer of the trade site /],
  ['byHand', /^No search for this item type|^Unidentified: no search|^Exact match: (?:no |.*Too few |.* none of the listings read )|^Fewer than \d+ |^No wider group |^No group has an ask |^The trade site does not take this search/]
];
function reasonOf(lines) {
  for (const [key, re] of REASONS) {
    const line = (lines || []).find((l) => re.test(l));
    if (line) return { key, line: line.replace(/ Next search in \d+ (?:seconds|minutes)\.$/, '') }; // the wait is over when the text is read
  }
  return { key: 'again', line: '' };
}
// Why a check with asks has no price for a sale in a day (src/sellPrice.js, reasons).
const noDay = (lines) => (lines || []).find((l) => /^No day price: |No price is measured between them\.$/.test(l)) || '';
// The amount is the least ask, 1 Exalted Orb: the day price is under it.
const isLeast = (c) => c.day > 0 && (/^List at /.test(c.head || '') || (c.amount && c.amount.ex > 0 && c.amount.ex < LEAST));
// The two ends of a check without one price. An upper bound: the search left out cheaper listings.
const isRange = (c) => !(c.day > 0) && c.low > 0 && c.high > c.low;
const rangeText = (c, rates) => money(c.low, rates) + ' to ' + money(c.high, rates);
const isMost = (c) => / or less$/.test(c.head || '');
const NOT_MEASURED = 'No price was measured.';
const LOOK = 'Open the trade search before listing.'; // a line of the card (src/priceShow.js)
const measured = (c) => c.day > 0 || c.est > 0;
const UNDER = 'Day price: under ' + LEAST + ' Ex.';
const GAP = { none: 'No line to search', again: 'Not measured', byHand: 'Too few listings' };
function gapWhy(lines) {
  const r = reasonOf(lines);
  return / none of the listings read /.test(r.line) ? 'No ask that counts' : /^The trade site does not take /.test(r.line) ? 'Search not taken' : /^(?:No search for |Unidentified: )/.test(r.line) ? 'No search for this item' : GAP[r.key];
}
function gapOf(c, rates) {
  if (isLeast(c)) return 'Under ' + LEAST + ' Ex' + (c.confidence === 'Low' ? ', low confidence' : '');
  if (c.day > 0) return c.confidence === 'Low' ? 'Low confidence' : '';
  if (c.kind === 'none' || c.kind === 'skip') return '';
  if (isRange(c)) return c.amount && c.amount.text ? 'Range ' + rangeText(c, rates) : 'Range, no single price';
  if (!(c.est > 0)) return gapWhy(c.lines);
  const n = (/needs (\d+) sellers/.exec(noDay(c.lines)) || [])[1];
  return n ? 'Under ' + n + ' sellers' : 'Estimate';
}
function markOf(c, key, gap) {
  if (key === 'skip' || c.kind === 'none') return '';
  if (measured(c) || isRange(c)) return c.confidence === 'Low' ? 'low confidence' : c.day > 0 ? '' : /^Under \d+ sellers$/.test(gap) ? 'few listings' : 'estimate';
  return /^(?:Too few |No ask )/.test(gap) ? 'few listings' : 'not searched';
}
// "Estimated: about 152 Ex" gives "152 Ex". "Estimated: 50 Ex to 8 Divine" gives both ends.
const inHead = (head) => (/(\d[\d.,]*(?: (?:Divine|Chaos|Exalted|Ex))?(?: to \d[\d.,]*)? (?:Divine|Chaos|Exalted|Ex))(?: each| or more| or less| \((?:type only|weighted|StashSage)\))?$/.exec(head || '') || [])[1] || '';

const moreOf = (c) => (/ or (?:more|less)$/.exec(c.head || '') || [''])[0];
function priceOf(c, rates) {
  if (c.amount && c.amount.text) return c.amount.text;
  if (c.day > 0) return money(c.day, rates);
  if (isRange(c)) return rangeText(c, rates);
  return inHead(c.head) || (c.est > 0 && !isMost(c) ? money(c.est, rates) : ''); // the head has the rate of its day
}
// "4 Chaos (62 Ex)", "15 to 31 Ex".
const inEx = (t, rates) => show.withEx(t, rates).replace(/(\d) Exalted\b/g, '$1 Ex').replace(/\b([\d.,]+) (Ex|Divine) to ([\d.,]+ \2)\b/, '$1 to $3');
// What to do with the item. The pricing part gives it. A check without it: from the kind, the figure and the reason for
// a missing figure.
function todoOf(c, rates) {
  const r = measured(c) ? null : reasonOf(c.lines), why = r ? r.line : isLeast(c) ? UNDER : c.day > 0 ? '' : noDay(c.lines);
  if (c.todo && KEYS[c.todo.key]) return { key: c.todo.key, text: c.todo.text || KEYS[c.todo.key], why };
  if (c.kind === 'none') return null;
  const price = priceOf(c, rates);
  if (c.kind === 'skip') return { key: 'skip', text: 'Skip, or list at ' + (price || '1 Ex'), why };
  if (measured(c)) return { key: 'list', text: (isMost(c) ? 'List under ' : isRange(c) && !(c.amount && c.amount.text) ? 'List within ' : 'List at ') + price, why };
  const n = /^([\d.]+) (?:Exalted|Ex)$/.exec(price);
  if (r.key === 'none') return { key: 'skip', text: 'Skip, or list at ' + (!price || (n && +n[1] < 1.5) ? '1 Ex' : price), why };
  if (r.key === 'byHand') return { key: 'list', text: 'Price it by hand.' + (price ? ' The estimate is ' + price + moreOf(c) + '.' : ''), why };
  return { key: 'measure', text: 'Check it again. No price was measured.', why };
}
function adviceLine(c, rates) {
  if (c.amount || (c.lines || []).some((l) => /^List: /.test(l)) || /^About .+ each$/.test(c.head || '')) return ''; // the head or the first line has the amount or the price
  const t = todoOf(c, rates);
  return t ? 'Do: ' + t.text.replace(/\.$/, '') + '.' : '';
}

const FIRST = /^(Skip|Check again|Price it by hand)\. (.+)$/, KEY = { Skip: 'skip', 'Check again': 'measure', 'Price it by hand': 'list' };
const HAND = 'Price it by hand';
const stop = (t) => (/[.)]$/.test(t) ? t.replace(/\)$/, ').') : t + '.');
// "List at 28 Divine or more" to "List at 28 Divine (10,360 Ex) or more".
function inDivine(text, rates) {
  if (!rates || !(rates.divine > 0)) return text;
  return text.replace(/^List at ([\d.]+) Divine( or more)?( \(estimate\))?$/, (m, n, more, est) => 'List at ' + n + ' Divine (' + Math.round(+n * rates.divine).toLocaleString('en-US') + ' Ex' + (est && !more ? ', estimate' : '') + ')' + (more || '') + (more && est ? est : ''));
}
function adviceOf(c, rates) {
  const t = todoOf(c, rates);
  if (!t) return null;
  const say = (key, text, more) => ({ key, text, full: inDivine(text, rates), more: more ? stop(inEx(more.replace(/^No .*$/, NOT_MEASURED), rates)) : '' });
  if (t.key === 'wear' || t.key === 'craft') return say(t.key, t.text.replace(/\.$/, ''), '');
  const head = show.headOf(Object.assign({}, c, { act: t, done: true }), rates), m = FIRST.exec(head), price = inEx(priceOf(c, rates), rates);
  if (m) return say(KEY[m[1]], m[1], m[2]);
  if (/^List (?:at |under |within |\d)/.test(head)) return say(t.key, head, '');
  if (t.key === 'skip') return say('skip', 'Skip', price ? 'Worth about ' + price : 'Worth under ' + LEAST + ' Ex'); // a head of an older version
  if (t.key === 'measure') return say('measure', 'Check again', /^(?:Worth |No )/.test(head) ? head : '');
  return price ? say('list', 'List at ' + price + moreOf(c) + ' (estimate)', '') : say('list', HAND, '');
}
function rowOf(c, rates, a) {
  const price = priceOf(c, rates), key = a ? a.key : '', gap = gapOf(c, rates);
  return { id: c.id, at: c.at, name: c.name, cls: c.cls || String(c.sub || '').split(',')[0], price: price ? inEx(price + moreOf(c), rates) : key === 'skip' ? 'under ' + LEAST + ' Ex' : '', mark: markOf(c, key, gap), note: (c.amount && c.amount.note) || '', gap, todo: key, verdict: !a ? 'No price' : a.text === HAND ? 'By hand' : KEYS[key], trade: TRADE.test(c.url || ''), hasText: !!c.text, craft: !!c.text && !NO_CRAFT.test(c.cls || c.sub || '') };
}
const checkRow = (c, rates) => rowOf(c, rates, adviceOf(c, rates));
function checkView(c, rates) {
  const act = adviceOf(c, rates), all = c.lines || [], v = Object.assign({}, c, { act: todoOf(c, rates) || undefined, done: true });
  const brief = show.lines(all, rates, v), after = (name) => (brief.find((l) => l.startsWith(name)) || '').slice(name.length), told = new Set(brief);
  // The reason: the line that says when to check again, else the words of the card for it.
  const r = measured(c) || isRange(c) || c.kind === 'none' ? null : reasonOf(all);
  const why = !r ? '' : brief.find((l) => / No price was measured\./.test(l)) || (r.line && show.lines([r.line], rates, { at: c.at })[0]) || brief.find((l) => /^(?:Under|Fewer than) \d+ /.test(l)) || '';
  if (act && act.more === NOT_MEASURED && why.includes(NOT_MEASURED)) act.more = '';
  return Object.assign(rowOf(c, rates, act), {
    sub: c.sub, kind: c.kind, head: c.head, act, why,
    confidence: after('Confidence: ') || (c.confidence ? c.confidence + '.' : ''), slow: after('Slow sale: ') || (c.slowText && c.day > 0 ? inEx(c.slowText + moreOf(c), rates) : ''), look: brief.includes(LOOK),
    brief: brief.filter((l) => !/^(?:Confidence|Slow sale): /.test(l) && l !== LOOK && l !== why), lines: show.details(all, rates, v).filter((l) => !told.has(l))
  });
}

module.exports = { checkView, checkRow, adviceOf, priceOf, todoOf, adviceLine, KEYS };
