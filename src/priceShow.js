'use strict';
// The price check card as the price window shows it. The stored check and the log (capture/prices.log) keep the head and the lines
// of src/priceCheck.js. The texts here are made for the screen.
//   headOf(v, rates)         the first line of the card: what to do, with the amount: "List at 30 Chaos (462 Ex)", "Skip. Worth about
//                            1 Ex", "Worth 5 to 290 Ex (estimate)", "Check again. Worth about 152 Ex (estimate)"
//   lines(all, rates, v)     the lines of the short form, each kind at its place
//   details(all, rates, v)   every line, for the Details button
//   baseLines(all)           the craft base block's lines of the short form
//   withEx(text, rates)      an amount in Chaos Orbs with its value in Exalted Orbs, from 1 Divine up in Divine Orbs: "6 Chaos (92 Ex)",
//                            "40 Chaos (1.8 Divine)". The asks on the card are in Divine Orbs from there
//   inEx(text, rates)        the same with "Ex" for "Exalted"
// v: a verdict of src/priceCheck.js, the payload of a card or a stored check. The fields that are read: kind, head, day, low, high, amount,
// lines, at (time of the result, for "until 04:32"), url, done (false while the search runs), act ({ key, text } of todoOf in
// src/main/checkView.js, what to do with an item that has no measured price), up (the line of src/upgradeLine.js: the item is an upgrade).
// "(estimate)" stands behind every figure that is no measured price.
const { LEAST } = require('./sellPrice');

const ASKS = 5;       // cheapest asks named on the card
const LOOK_AT = 100;  // Exalted Orbs. From this amount a price of low confidence asks for a look at the trade search

const comma = (n) => { const [a, b] = String(n).split('.'); return a.replace(/\B(?=(?:\d{3})+$)/g, ',') + (b ? '.' + b : ''); };
function withEx(text, rates) {
  if (!rates || !(rates.chaos > 0)) return text || '';
  return String(text || '').replace(/(\d[\d.]*) Chaos(?! \()/g, (m, n) => m + ' (' + inOrbs(+n * rates.chaos, rates) + ')');
}
const inOrbs = (ex, rates) => (rates.divine > 0 && ex >= rates.divine ? Math.round((ex / rates.divine) * 10) / 10 + ' Divine' : comma(Math.round(ex)) + ' Ex');
const inEx = (text, rates) => withEx(text, rates).replace(/(\d) Exalted\b/g, '$1 Ex');
const estimate = (t) => (/ (?:Ex|Divine)\)$/.test(t) ? t.slice(0, -1) + ', estimate)' : t + ' (estimate)');
// "8 Divine" in Exalted Orbs. 0 without a rate.
function toEx(text, rates) {
  const m = /^([\d.,]+) (Ex|Exalted|Chaos|Divine)$/.exec(text || ''), rate = !m ? 0 : m[2][0] === 'E' ? 1 : (rates && rates[m[2].toLowerCase()]) || 0;
  return m ? +m[1].replace(/,/g, '') * rate : 0;
}
// The two ends of a range in one currency: "92 to 2,960 Ex", "4 to 45 Divine".
function span(low, high, rates) {
  const unit = / Divine$/;
  if (unit.test(low) && unit.test(high)) return low.replace(unit, '') + ' to ' + high;
  const a = toEx(low, rates), b = toEx(high, rates), whole = (n) => comma(n >= 10 ? Math.round(n) : n);
  return a > 0 && b > 0 ? whole(a) + ' to ' + whole(b) + ' Ex' : low + ' to ' + high;
}

// ---------- the trade site gave no price ----------
// "The trade site refuses searches from this address for now (403). Next search in 10 minutes.", alone or behind another text.
const WAIT = /the trade site (refuses searches from this address for now|limit is near|did not answer)(?: \(\d+\))?\. Next search in (\d+) (seconds|minutes)\.$/i;
const FAULT = /^(?:The trade site (?:did not answer|refused the search|refuses|limit is near)|No connection to the trade site|The answer of the trade site |The (?:next )?listings? .*did not load|The price check failed)/;
const clock = (ms) => { const d = new Date(Math.ceil(ms / 60000) * 60000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
// The time a new search can run at: { why, at: "04:32", span: "10 minutes" } or null.
function waitOf(line, v) {
  const m = WAIT.exec(line || '');
  if (!m) return null;
  return { why: m[1], at: v && v.at > 0 ? clock(v.at + +m[2] * (m[3] === 'minutes' ? 60000 : 1000)) : '', span: m[2] + ' ' + m[3] };
}
function waitText(w) {
  if (/^refuses/.test(w.why)) return 'The trade site takes no search ' + (w.at ? 'until ' + w.at : 'for ' + w.span) + '. No price was measured. Check it again after that.';
  return 'The trade site ' + w.why + '. No price was measured. Check it again ' + (w.at ? 'after ' + w.at : 'in ' + w.span) + '.';
}

// ---------- the head ----------
const TABLE = /^(?:poe\.ninja price of |This item was measured on |Measured on |Asks of )/; // an estimate from a price of the same item
// An upgrade for the build is no item to skip: the head has its price alone, the line of the upgrade stands under it.
const headOf = (v, rates) => (v && v.up ? priceHead(v, rates).replace(/^Skip\. /, '') : priceHead(v, rates));
function priceHead(v, rates) {
  const c = v || {}, head = String(c.head || ''), all = c.lines || [], done = c.done !== false, act = (done && c.act) || {};
  const own = (c.amount && c.amount.text) || '', text = (t) => inEx(t, rates);
  let m;
  if (/^About .+ each$/.test(head) && (m = all.map((l) => /^List: (.+)\.$/.exec(l)).find(Boolean))) return 'List ' + (/^\d+ for /.test(m[1]) ? '' : 'at ') + text(m[1]);
  m = /^(?:Sell in a day: |List at )(.+)$/.exec(head);
  if (c.kind === 'skip' && (own || m)) { const t = text(own || m[1]); return 'Skip. Worth about ' + (c.day > 0 ? t : estimate(t)); }
  if (m) return 'List at ' + text(m[1]);
  if ((m = /^Estimated from \d+ listings?: (?:about )?(.+)$/.exec(head))) return 'List at ' + estimate(text(m[1]));
  const timed = all.some((l) => WAIT.test(l)); // a line of the card names the time of the next try
  const todo = act.key === 'measure' ? (timed ? '' : 'Check again. ') : act.key === 'list' ? 'Price it by hand. ' : act.key === 'skip' ? 'Skip. ' : act.text ? act.text.replace(/\.$/, '') + '. ' : '';
  if (head === 'No market price') return todo + (act.key === 'list' ? 'No price was found' : 'No price was measured');
  if (!(m = /^Estimated: (?:about )?(.+?)( \(type only\)| \(StashSage\))?$/.exec(head))) return text(head);
  const t = m[1], ends = /^(.+?) to (.+)$/.exec(t);
  if (own) return 'List at ' + text(own) + (all.some((l) => /^First ask: .* or more\./.test(l)) ? ' or more' : ''); // a range with its first ask
  if (/ or less$/.test(t)) return 'List under ' + estimate(text(t.replace(/ or less$/, '')));
  if (c.low > 0 && c.high > c.low) return 'List within ' + (ends ? span(ends[1], ends[2], rates) : text(t));
  if (m[2] === ' (StashSage)') return todo + 'Worth about ' + text(t) + ' (StashSage estimate)';
  const one = !ends && !/ or more$/.test(t), ex = one ? toEx(t, rates) : 0;
  const cheap = done && !timed && !/^(?:measure|wear|craft)$/.test(act.key || '') && ex > 0 && ex < LEAST; // under the limit for listing, as for a measured price
  if (one && !cheap && act.key === 'list' && all.some((l) => TABLE.test(l))) return 'List at ' + estimate(text(t));
  return (cheap ? 'Skip. ' : todo) + 'Worth ' + (one ? 'about ' : '') + estimate(text(t));
}

// ---------- the parts of a line ----------
// "10 sellers read, 3 comparable, 41 listings.": the counts of a measured check.
function countsOf(all) {
  for (const l of all) {
    const m = /(\d+) sellers? read, (?:(\d+) comparable, )?(\d+)( or more)? listings?\./.exec(l);
    if (m) return { sellers: +m[1], comparable: m[2] == null ? null : +m[2], total: comma(m[3]) + (m[4] || '') };
  }
  return null;
}
const compared = (n) => (n ? n.sellers + (n.sellers === 1 ? ' seller' : ' sellers') + ' compared.' : '');
// "5 Ex, 9 Ex, 12 Ex" to "5, 9, 12 Ex", "5 Ex to 9 Ex" to "5 to 9 Ex".
function asksText(t, rates) {
  const units = [...new Set((t.match(/[A-Z][a-z]+/g) || []))];
  return units.length === 1 ? t.replace(new RegExp(' ' + units[0] + '(?=,| to )', 'g'), '') : inEx(t, rates);
}
// The listings with every searched line: { n, asks, first } or null.
function equalOf(all) {
  for (const l of all) {
    const m = /^Exact match: (\d+)(?: or more)? listings?, asking (.+?)(?:, all weaker than this item)?\.(?: |$)/.exec(l) || /^Basis: (\d+)(?: other)? listings? .*, asking (.+?)\.(?: |$)/.exec(l);
    if (m) return { n: +m[1], asks: m[2], first: m[2].split(/, | to /)[0].replace(/^([\d.,]+)$/, (x) => x + ' ' + m[2].split(' ').pop()) };
  }
  return null;
}
const equalText = (n, ask) => (n === 1 ? 'One equal item asks ' + ask + '.' : n + ' equal items ask ' + ask + ' or more.');

// Why the confidence is not higher, in a few words. [text of src/sellPrice.js or src/priceCheck.js, short text or a function of the match].
// A text without a rule stays as it is.
const LOW = [
  [/^The middle ask is .*$/, 'Asks differ widely.'],
  [/^A day price needs (\d+) sellers.*$/, 'Under $1 sellers.'],
  [/^The site counts at most .*$/, 'Too many listings to read.'],
  [/^The lead lines alone are at (.+)\.$/, 'The main lines alone: $1.'],
  [/^Two nearer listings ask (.+?) or more, .*$/, 'Two nearer items ask $1 or more.'],
  [/^Not (?:on the trade site and not compared|in the search and not rated): /, 'Not compared: '],
  [/^The lowest ask is (\d+)% under the second\.$/, 'The cheapest ask is $1% under the next.'],
  [/^The listings of this group can lack (.+)\.$/, 'Some listings lack $1.'],
  [/^The group shares one line with this item\.$/, 'Only one line is compared.'],
  [/^The searched (?:modifiers|lines) are not in the search of this group\.$/, 'The lines are not compared.'],
  [/^The searched rolls are not in the search of this group\.$/, 'The rolls are not compared.'],
  [/^The listings can lack (\d+) of the (\d+) searched .+$/, 'Up to $1 of $2 lines are missing.']
];
const MEDIUM = [
  [/The group holds every roll of this unique\./, () => 'Rolls are not compared.'],
  [/Not in the search and not rated: (.+?\.)(?= [A-Z]|$)/, (m) => 'Not compared: ' + m[1]],
  [/The listings of this group lack a searched line\./, (m, n, equal) => (!n ? '' : equal ? n.sellers + ' sellers of similar items.' : 'No equal item among ' + n.sellers + ' sellers.')],
  [/More than \d+ listings in the group\./, (m, n) => n && n.sellers + ' of ' + n.total + ' listings compared.'],
  [/Fewer than \d+ sellers\./, (m, n) => compared(n)],
  [/Listings with worse rolls set this price\./, (m) => m[0]],
  [/(?:Two fresh asks are|A fresh ask is) far under the group\./, (m) => m[0]],
  [/The middle ask is /, () => 'Asks differ.'],
  [/Two asks stand (\d+)% or more under /, (m) => 'Two asks are ' + m[1] + '% or more under the price.'],
  [/The lowest ask is (\d+)% under the second\./, (m) => 'The cheapest ask is ' + m[1] + '% under the next.']
];
// "Confidence: Low. Asks differ widely.": the level and one reason.
function confidence(line, all, rates) {
  const m = /^Confidence: (High|Medium|Low)\. ?(.*)$/.exec(line);
  if (!m) return line;
  const n = countsOf(all), equal = equalOf(all), say = (t) => 'Confidence: ' + m[1] + '. ' + inEx(t, rates);
  if (/^\d+ sellers? read, /.test(m[2])) {
    const why = m[1] === 'Medium' ? (all.find((l) => /^Reasons: /.test(l)) || '').slice(9) : '';
    for (const [re, to] of MEDIUM) { const x = re.exec(why); if (x && to(x, n, equal)) return say(to(x, n, equal)); }
    return say(compared(n));
  }
  if (/^The (?:one|cheapest) exact match(?: as good as this item)? asks /.test(m[2])) {
    const ask = (/ asks ([\d.,]+ (?:Ex|Divine)), /.exec(m[2]) || [])[1] || (equal && equal.first);
    if (ask) return say(equalText(equal ? equal.n : /^The one /.test(m[2]) ? 1 : 2, ask));
  }
  for (const [re, to] of LOW) if (re.test(m[2])) return say(m[2].replace(re, to));
  return line;
}

// The group behind the figure: "Found: 41 listings, 3 of 4 lines equal." From a line "Basis: 41 listings have ... Cheapest 10: ...". Of the
// listings found the cheapest ones are read and compared.
const ANY = [[/ with any defence total/, 'any defence total'], [/ with any number of rune sockets/, 'any socket count'], [/ at any roll/, 'any roll'], [/ at any item level/, 'any item level'], [/ on any base type/, 'any base type']];
function groupWords(t, count, all) {
  const groups = all.find((l) => /^Groups read: /.test(l)) || '', most = +(/(?:all|of) (\d+) (?:modifier|roll|line)s/.exec(groups) || [])[1] || 0;
  const of = (k) => k + (most > k ? ' of ' + most : '') + (k === 1 && !(most > 1) ? ' line' : ' lines') + ' equal', every = (k) => (k === '1' ? '1 line' : k === '2' ? 'both lines' : 'all ' + k + ' lines') + ' equal';
  let m;
  if ((m = /(?:have|has|match|matches) (the same .+)$/.exec(t))) return m[1]; // an item of src/otherPrice.js
  if ((m = /(?:have|has|match|matches) all (\d+) searched /.exec(t))) return every(m[1]);
  if (/(?:have|has|match|matches) the searched (?:modifier|roll|line)/.test(t)) return every('1');
  if (/ every searched modifier and /.test(t)) return 'all lines and one more equal';
  if ((m = /at least (\d+) of the (\d+) searched /.exec(t))) return m[1] + ' of ' + m[2] + ' lines equal';
  if ((m = /with (\d+)% of (?:the|this) (defence total|DPS) or more(, without)?/.exec(t))) return m[1] + '% of its ' + m[2] + ' or more' + (m[3] ? ', lines not compared' : '');
  if (/, \d+% of the roll/.test(t)) return 'the searched line at ' + /(\d+)% of the roll/.exec(t)[1] + '% of its roll';
  if (/ of this unique with any roll/.test(t)) return 'any roll';
  if (/, any modifiers/.test(t)) return 'lines not compared';
  if (/match(?:es)? the base type/.test(t)) return 'the same base type' + (/ at any item level/.test(t) ? '' : ' and item level');
  if (/match(?:es)? the tablet type/.test(t)) return 'the same tablet type and rarity';
  if ((m = /match(?:es)? the (defence total|DPS)/.exec(t))) return m[1] + ' equal or higher';
  if (/ with one modifier alone/.test(t)) return of(1);
  // "Life, Spirit; at least 1 of 2 (Open prefixes:, Open suffixes:)": the list of groups has the counts of the same group.
  const same = [...groups.matchAll(/(\d+) of (\d+) (?:modifier|roll|line)s[^:;]*: (\d+)/g)].find((x) => x[3] === count);
  if (same) return same[1] + ' of ' + same[2] + ' lines equal';
  if (!(m = /(?:have|has|with) (.+)$/.exec(t))) return '';
  const parts = m[1].replace(/ on the base type .*$|, with any other lines$/, '').split('; '), n = (s) => s.split(/, | and /).length;
  return of(parts.reduce((s, x) => { const k = /at least (\d+) of \d+ \(/.exec(x); return s + (k ? +k[1] : n(x)); }, 0));
}
function basis(l, all, rates, label) {
  const m = /^\w+: (\d+)( or more)?( other)? listings? ?(.*?)\.?(?: A second search .*?)?(?: Cheapest \d+: ([\d., ]+?) (Ex|Divine)\.)?$/.exec(l);
  if (!m) return [l];
  const asked = /^(.*), asking (.+)$/.exec(m[4]); // one to four listings with every searched line
  if (asked) return ['Equal items: ' + m[1] + (m[3] || '') + ', asking ' + asksText(asked[2], rates) + '.'];
  const what = groupWords(' ' + m[4], m[1], all), any = ANY.filter(([re]) => re.test(' ' + m[4]) && !what.includes('any ')).map((x) => ', ' + x[1]).join('');
  const name = /^of this unique/.test(m[4]) ? ' of this unique' : '', kind = (/^of (.+?), any modifiers/.exec(m[4]) || [])[1];
  const out = [label + ': ' + comma(m[1]) + (m[2] || '') + (m[3] || '') + ' listing' + (m[1] === '1' ? '' : 's') + (kind ? ' of ' + kind : name) + (what ? ', ' + what : '') + any + '.'];
  if (m[5]) out.push('Cheapest: ' + m[5].split(', ').slice(0, ASKS).join(', ') + ' ' + m[6] + '.');
  return out;
}
// A range: its two ends. The figure is the head.
function rangeLine(all, rates) {
  const m = all.map((l) => /^Weaker items: (.+?)\. Cheapest ask with every searched line: (.+?)\. No price /.exec(l)).find(Boolean), first = all.find((l) => /^First ask: /.test(l)) || '';
  const low = (/ Lowest: (.+?)\.$/.exec(first) || [])[1];
  return (m ? 'Range: ' + span(m[1], m[2], rates) + '.' : low ? 'Range: from ' + low + '.' : '') + (/ Lower it after a day\./.test(first) ? ' Lower the ask after a day.' : '');
}
// The same line in the short form and in Details.
function plain(l, rates, v) {
  const w = waitOf(l, v), late = w && l.replace(WAIT, ''); // late: "One wider search did not run: "
  if (w) return late ? late + 'the trade site ' + (/^refuses/.test(w.why) ? 'takes no search ' + (w.at ? 'until ' + w.at : 'for ' + w.span) : w.why) + '.' : waitText(w);
  if (/^Or skip: /.test(l)) return 'Limit for listing: ' + ((/under (.+?)\.$/.exec(l) || [])[1] || '3 Ex') + '.';
  if (/^No search: /.test(l)) return 'Not searched: ' + (/no modifiers\.$/.test(l) ? 'the item has no lines.' : 'no line at a high tier.');
  if (/^Exact match: no /.test(l)) return 'Equal items: none.';
  if (/^Exact match: /.test(l)) return l.replace(/^Exact match: (\d+)( or more)? listings?, (?:asking (.+?)|none of the listings read has an ask that counts)(, all weaker than this item)?\..*$/, (m, n, more, asks, weak) => 'Equal items: ' + comma(n) + (more || '') + ', ' + (asks ? 'asking ' + asksText(asks, rates) + (weak ? ', all weaker' : '') : 'no ask that counts') + '.');
  if (/^This item's own listing: /.test(l)) return l.replace(/^This item's own listing/, 'Own listing').replace(/ It is left out\.$/, '');
  if (/^Price note on the item: /.test(l)) return l.replace(/^Price note on the item/, 'Price note');
  if (/^List: /.test(l)) return '';
  if (/^Rates: /.test(l)) return l; // "1 Chaos = 20 Ex"
  return inEx(l.replace(/\b\d{4,}(?= (?:or more )?(?:listings?|matches)\b)/g, comma).replace(/^(Day price: \d+% (?:under|over) .* ask), (?=[\d.]+ (?:Ex|Divine)\.)/, '$1 of ')
    .replace(/^(Fewer than \d+ (?:listings|sellers)(?: in this group)?): the figure is an estimate from asking prices\./, '$1.').replace(/ Price it by hand\.$/, '').replace(/^No wider group of .+ has (\d+) listings\.$/, 'Under $1 similar listings on the trade site.'), rates);
}

// ---------- the short form ----------
// A card with a measured figure: [line, place on the card]. Every other line is in Details.
const PLACE = [
  [/^First ask: /, 1], [/^Slow sale: /, 2], [/^Confidence: /, 3], [/^\d fresh asks? at /, 4], [/^Basis: /, 5], [/^Nearest: /, 5], [/^Exact match: \d/, 6], [/^As good as this item: /, 6], [/^Weaker: /, 7], [/^Missing: /, 7], [/^Lead lines: /, 7], [/^Open slots: /, 7],
  [/^This item's own listing: /, 8], [/^Price note on the item: /, 8],
  [/^(?:One wider search|The next listing read) did not run: /, 9], [/not checked: the trade site (?:limit is near|refuses searches|did not answer)/, 9],
  [/^The trade site (?:refuses|refused|limit is near|did not answer|does not take)/, 9], [/^The (?:listings did not load|price check failed|answer of the trade site)/, 9], [/^No connection to the trade site/, 9],
  [/^Not measured on the trade site/, 9],
  [/^Other search: /, 9], // listing index 6: listingIndex.itemText, when its test cases are good
  [/^Stored: /, 10]
];
// A card with no measured figure: queued, running, a table price, an estimate, or a search that found too little.
// Its lines say why there is no figure, so only the lines about how a group was read stay in Details.
const DETAIL = [
  /^Index: /, // listing index 7: the same line before that
  /^(?:Group price|Compared|Carries|Subtracts|Adds|No use|Cap|Range|History|Floor|Limit|Sellers|Groups read|Counts|Rates|Rolls|StashSage|Check|Level|Wider|Comparable|Own listing|Day price|No day price|Reasons|Lead lines|Cheaper listings): /,
  /^Estimate was /,
  /^Rolls are not compared/,
  /^Exact match: no /
];
const isMeasured = (all) => all.some((l) => /^Confidence: /.test(l));
function measuredLines(all, rates, v) {
  const out = [], put = (at, ...l) => { for (const t of l) if (t) out.push([at, t]); };
  const sure = all.find((l) => /^Confidence: /.test(l)), short = confidence(sure, all, rates), equal = equalOf(all);
  for (const l of all) {
    const at = (PLACE.find(([re]) => re.test(l)) || [])[1];
    if (!at) continue;
    if (/^First ask: /.test(l)) put(at, rangeLine(all, rates));
    else if (l === sure) {
      put(at, short);
      const ex = v && v.amount && v.kind !== 'skip' ? v.amount.ex : 0;
      if (/^Confidence: Low/.test(l) && ex >= LOOK_AT && v.url) put(4, 'Open the trade search before listing.');
    } else if (/^(?:Basis|Nearest): /.test(l)) {
      const same = equal && all.some((x) => /^Exact match: \d/.test(x)) && +/^\w+: (\d+)/.exec(l)[1] === equal.n; // the group holds the equal items alone
      if (!same || / equal items? asks? /.test(short)) put(at, ...basis(l, all, rates, 'Found'));
    }
    else if (/^\d fresh asks? at /.test(l)) put(at, l); // the asks as listed, with no Ex beside them
    else if (/^Weaker: /.test(l)) put(at, 'Weaker items: ' + (/ Cheapest \d+: ([\d.]+)[\d., ]* (Ex|Divine)\./.exec(l) || ['', '', '']).slice(1).join(' ') + ' or more.');
    // The reason of the confidence names the same item, the same missing lines or the same level.
    else if (/^Exact match: /.test(l)) put(at, / equal items? asks? /.test(short) ? '' : plain(l, rates, v));
    else if (/^Missing: /.test(l)) put(at, /Some listings lack /.test(short) ? '' : l.replace(/^Missing: the listings can lack /, 'Missing: some listings lack '));
    else if (/^Lead lines: /.test(l)) put(at, /The main lines alone: /.test(short) ? '' : l.replace(/^Lead lines: (\d+) listings with .*? (?:Day price there: (.+?)|From (.+?))\.$/, (m, n, day, from) => 'Main lines: ' + (day ? 'price ' + inEx(day, rates) : 'from ' + from) + ' with these lines alone.'));
    else put(at, plain(l, rates, v));
  }
  return out.map((x, i) => [x[0], i, x[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}
function openLines(all, rates, v) {
  const told = !!(v && v.act); // the head says what to do
  const list = all.filter((l) => !DETAIL.some((re) => re.test(l)) && !(told && /^Do: /.test(l)) && !(/^List: /.test(l) && /^About .+ each$/.test((v && v.head) || '')));
  const first = [], rest = [], last = [];
  for (const l of list) {
    const w = waitOf(l, v), t = w ? waitText(w) : FAULT.test(l) ? l + ' No price was measured.' : /^(?:Basis|Nearest): /.test(l) ? basis(l, all, rates, 'Found') : plain(l, rates, v);
    (w || FAULT.test(l) || /not checked: the trade site /.test(l) ? first : /^Stored: /.test(l) ? last : rest).push(...[].concat(t).filter(Boolean));
  }
  const why = first.concat(rest).some((l) => /^(?:The |No |Not searched: |Under |Fewer than |Unidentified|Equal items: |One wider |.* not checked: )/.test(l));
  const none = all.some((l) => /^Exact match: no /.test(l)); // the search ran
  return [...new Set(first.concat(rest, last))].filter((l) => !(why && l === 'Not measured on the trade site.')).map((l) => (none && l === 'Not measured on the trade site.' ? 'No equal item is on the trade site.' : l));
}
const lines = (all, rates, v) => (isMeasured(all || []) ? measuredLines : openLines)(all || [], rates, v);

// ---------- Details ----------
// "Groups read: all 4 modifiers: 1 from 1 Divine; 3 of 4 modifiers: 231 at 8 Ex. Each entry: ..." to
// "Searches: all 4 lines: 1 listing, from 1 Divine. 3 of 4 lines: 231 listings, price 8 Ex."
function searches(l) {
  return 'Searches: ' + l.replace(/^Groups read: /, '').replace(/\.? Each entry: .*$/, '').split('; ').map((x) => x.replace(/\bmodifier(s?)\b|\broll(s)\b/g, (m, a, b) => 'line' + (a || b || '')).replace(/^the lead lines\b/, 'the main lines')
    .replace(/: (\d+)( or more)?(?: (at|from) (.+))?$/, (m, n, more, how, ask) => ': ' + comma(n) + (more || '') + ' listing' + (n === '1' ? '' : 's') + (ask ? ', ' + (how === 'at' ? 'price ' : 'from ') + ask : ''))).map((t, i) => (i ? t.charAt(0).toUpperCase() + t.slice(1) : t)).join('. ') + '.';
}
function details(all, rates, v) {
  const list = all || [];
  if (!isMeasured(list)) { const top = openLines(list, rates, v); return top.concat(list.filter((l) => DETAIL.some((re) => re.test(l))).map((l) => (/^Groups read: /.test(l) ? searches(l) : plain(l, rates, v)))); }
  const n = countsOf(list), out = [];
  for (const l of list) {
    if (/^First ask: /.test(l)) out.push(rangeLine(list, rates));
    else if (/^Do: /.test(l) && v && v.act) continue;
    else if (/^Groups read: /.test(l)) out.push(searches(l));
    else if (/^Counts: /.test(l) && n) out.push('Sellers read: ' + n.sellers + (n.comparable == null ? '' : ', ' + n.comparable + ' of them comparable') + '.', 'Listings found: ' + n.total + '.');
    else out.push(plain(l.replace(/The middle ask is ([\d.]+) times the day price\./, 'Asks are far apart: the middle one is $1 times the price.'), rates, v));
  }
  return out.filter(Boolean);
}
// "Strong" repeats the searched lines. "As is" and "Steps and figures" are in the Craft window.
const baseLines = (all) => (all || []).filter((l) => !/^(Strong|As is|Steps and figures): /.test(l));
module.exports = { headOf, lines, details, baseLines, withEx, inEx, waitOf, ASKS, LOOK_AT };
