// Makes a build out of the pages of Mobalytics guides. Several pages can make one build.
// The data comes from the state object in the page source (window.__PRELOADED_STATE__). Read from it: the variants as stages, skill gems with supports,
// the passive tree, gear, attributes, the choices of quest rewards and search texts for vendors.
// A character page (/poe-2/profile/<user>/characters/<name>) gives one stage: the character as the site has it.

'use strict';

const fs = require('fs');
const path = require('path');
const gemData = require('./gemData');
const craftData = require('./craftData');

// One text for every page without build data: another page of the site, a page in another form, or data that cannot be read.
const NO_DATA = 'This page has no build data that the app can read. Paste a Mobalytics PoE 2 build link.';
const NO_PAGE = 'The page does not exist (HTTP 404). Check the link.';
const NO_GEMS = 'None of the stages on these pages have skill gems listed';

// ---------- small helpers ----------
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []); // a list of the page without its empty entries
const dataFile = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', name), 'utf8'));
// Calls visit for an object of the page and every object in it, the outer one first. Deeper levels than DEEPEST are left out.
const DEEPEST = 45;
function eachObject(root, visit, depth = 0) {
  if (!root || typeof root !== 'object' || depth > DEEPEST) return;
  visit(root);
  for (const part of Object.values(root)) eachObject(part, visit, depth + 1);
}
// A name from a slug of the site: "rapid-attacks-ii" is "Rapid Attacks II".
const LOW_NUMERAL = /^i{2,3}$|^iv$/;
const prettify = (slug) => String(slug || '').split('-').map((word) => (LOW_NUMERAL.test(word) ? word.toUpperCase() : word.replace(/\b[a-z]/g, (c) => c.toUpperCase()))).join(' ');
// Node numbers of slugs such as "node-1234". Text without a number is left out.
const nodeNo = (slug) => { const digits = /^\s*(?:node-)?(\d+)\s*$/.exec(String(slug)); return digits ? +digits[1] : null; };
const nodeIds = (slugs) => list(slugs).map(nodeNo).filter((n) => n !== null);

// ---------- links ----------
// A build link or a character link as it is stored, or '' for other text: https://mobalytics.gg/poe-2/..., with the query of the link. "www.", the part of
// a language (the English page is read), a slash at the end and "#part" are taken off. The address of a build can have the part profile/<name>/.
const SITE = /^(?:https?:)?(?:\/\/)?(?:www\.)?mobalytics\.gg(?=[/?#]|$)(?:\/[a-z]{2}(?:[_-][a-z0-9]{2,4})?(?=\/))?([^?#\s]*)(\?[^#\s]*)?(?:#\S*)?$/i; // [1]: the path, [2]: the query
const LINK = /^\/poe-2\/(?:(?:profile\/[^/]+\/)?builds|profile\/[^/]+\/characters)\/[^/]/i;
function cleanLink(text) {
  const m = SITE.exec(String(text || '').trim()), at = m ? m[1].replace(/\/+$/, '') : '';
  return LINK.test(at) ? 'https://mobalytics.gg' + at + (m[2] && m[2] !== '?' ? m[2] : '') : '';
}
// What to paste in place of a text that is no such link.
function linkHint(text) {
  const m = SITE.exec(String(text || '').trim()), at = m ? m[1].replace(/\/+$/, '') : '';
  if (/^\/poe-2(?:\/(?:builds|[^/]+-builds|profile\/[^/]+(?:\/(?:builds|characters))?))?$/i.test(at)) return 'This page is a list. Open a build or a character on it and paste the link of that page.';
  if (/^\/poe-2\/(?:profile\/[^/]+\/)?guides\//i.test(at)) return 'This page is an article. Paste the link of a build: mobalytics.gg/poe-2/builds/.';
  return (at && !/^\/poe-2\//i.test(at) ? 'This page has no Path of Exile 2 build. ' : '') + 'Paste a mobalytics.gg/poe-2/builds/ link.';
}
const CHARACTER = /^[^?#]*\/profile\/[^/?#]+\/characters\/([^/?#]+)/i; // [1]: the name
// ---------- the data of a page ----------
// The data that the page embeds, from its HTML. It ends at the script tag, a semicolon can stand after it.
function extractState(html) {
  const text = String(html || ''), mark = /__PRELOADED_STATE__\s*=/.exec(text), start = mark ? mark.index + mark[0].length : -1, stop = mark ? text.indexOf('</script>', start) : -1;
  if (stop < 0) throw new Error(NO_DATA);
  try { return JSON.parse(text.slice(start, stop).trim().replace(/;$/, '')); } catch (_) { throw new Error(NO_DATA); }
}
// The first answer of every query that the page data holds.
const answersOf = (st) => Object.values(st?.poe2State?.apollo?.graphqlV2?.queries || {}).map((query) => query?.state?.data?.[0]).filter(Boolean);
// The document of the build: { data, tags, content }. src/guideRefresh.js reads the pages of the finished builds with it too.
// A build page has it as userGeneratedDocumentBySlug, which counts first. Another page of the site can have another name for it.
function findDoc(st) {
  for (const answer of answersOf(st)) {
    const documents = answer.game?.documents || {}, holder = [documents.userGeneratedDocumentBySlug, ...Object.values(documents)].find((d) => Array.isArray(d?.data?.data?.buildVariants?.values));
    if (holder) return holder.data;
  }
  throw new Error(NO_DATA);
}
// The character of a character page: { level, class: { name, ascendancy }, build }, or null. build has the form of a stage.
const characterOf = (st) => answersOf(st).map((answer) => answer.poe2?.profiles?.userProfile?.profile?.data?.character).find((c) => c && c.build) || null;
// True when the page data has what the link names: a character or a build.
const hasData = (url, st) => { try { return !!(CHARACTER.test(url) ? characterOf(st) : findDoc(st)); } catch (_) { return false; } };
// ---------- texts of the guide ----------
// The text of the guide's editor. Every paragraph, heading and list entry ends its line. A block that holds other blocks leaves the line ends to them.
// marks: list entries start with "- ".
const BLOCKS = new Set(['paragraph', 'heading', 'quote', 'listitem', 'code', 'tablerow']);
const holdsBlock = (node) => list(node.children).some((c) => BLOCKS.has(c.type) || holdsBlock(c));
function richText(root, marks) {
  let text = '';
  const add = (node) => {
    const ends = BLOCKS.has(node.type) && !holdsBlock(node);
    if (ends && marks && node.type === 'listitem') text += '- ';
    if (typeof node.text === 'string') text += node.text;
    else if (node.type === 'static-data-widget' && typeof node.label === 'string') text += node.label; // the name of an item or a gem
    else if (node.type === 'linebreak') text += '\n';
    list(node.children).forEach(add);
    if (ends) text += '\n';
  };
  if (root && typeof root === 'object') add(root);
  return text;
}
// The note of a stage: the whole text, at most one empty line between two lines.
const noteText = (root) => richText(root, true).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
// Vendor search strings of the guide: [{ label, text }]. The text is a quoted string, with those that follow it after a space. It counts in the block that has one of the words of
// SEARCH_WORD and in the three blocks after it. "Act 1:" before it, in its line or in a line above it, is the label.
const SEARCH_WORD = /regex|vendor search|search string/i, SEARCH_TEXT = /"[^"]{6,}"(?:\s+"[^"]{3,}")*/, SEARCH_LABEL = /^\s*((?:act|campaign|endgame|maps)[^:"]*):/i;
function vendorStrings(doc) {
  const blocks = [], found = new Map(); // found: text -> label
  eachObject(doc.content, (o) => { if (o.type === 'root') for (const block of list(o.children)) blocks.push(richText(block)); });
  for (const [at, block] of blocks.entries()) {
    if (!SEARCH_WORD.test(block)) continue;
    let label = '';
    for (const line of blocks.slice(at, at + 4).join('\n').split('\n')) {
      const named = SEARCH_LABEL.exec(line), quoted = SEARCH_TEXT.exec(line);
      if (named) label = named[1].trim();
      if (quoted && !found.has(quoted[0])) found.set(quoted[0], label || 'Vendor search');
    }
  }
  return [...found].slice(0, 4).map(([text, label]) => ({ label, text }));
}

// ---------- names ----------
// The site and the data can write one name in two ways: case, accents, a curly apostrophe or none, a comma, an older name of a gem.
const plain = (s) => String(s || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
// Names of the tree data (data/tree-index.json): { cls, asc, of, sid, names, kind, free }. of: ascendancy -> its class. sid: id of the game files -> node. names, kind: of a node.
// free: the start of each class and the nodes that quests give. Those have an id and no kind. ascNodes: node of an ascendancy -> { start }.
let NAMES = null;
function treeNames() {
  if (!NAMES) {
    let I = {};
    try { I = dataFile('tree-index.json'); } catch (_) { /* the names stay as the page has them */ }
    const of = I.ascClass || {}, sid = I.sid || {}, kind = I.kind || {};
    NAMES = { of, sid: new Map(Object.keys(sid).map((k) => [plain(k), sid[k]])), names: I.names || {}, kind, free: new Set(Object.values(I.starts || {}).concat(Object.values(sid).filter((n) => kind[n] === undefined))), asc: new Map(Object.keys(of).map((a) => [plain(a), a])), ascNodes: new Map(Object.entries(I.asc || {}).map(([k, r]) => [r[0], { start: /Start_*$/.test(k) }])), cls: new Map(Object.values(of).map((c) => [plain(c), c])) };
  }
  return NAMES;
}
const ascName = (name) => treeNames().asc.get(plain(name)) || name || null;
const classByName = (name) => treeNames().cls.get(plain(name)) || name || null;
// The class of an ascendancy. null: the data does not have the name.
const classOf = (ascendancy) => treeNames().of[treeNames().asc.get(plain(ascendancy))] || null;
// The names that the log can have for a character of the build, as the text of a regular expression: letters and spaces only.
const matchText = (...names) => names.map((n) => String(n || '').replace(/[^a-z ]/gi, '')).filter(Boolean).join('|');
// A gem as the data writes it. list: the gem list of the app. A name of the list stays. A name that no file has stays too.
let GEMS = null; // plain name -> name, of every skill and support
function gemName(name, list, support) {
  if (!name || Object.hasOwn(list, name)) return name;
  const bound = /^([^:]+): (.+)$/.exec(name); // "Spectre: Name" has the monster in it
  if (bound) return ((Object.keys(list).find((n) => n.includes(': ') && plain(n.split(': ')[0]) === plain(bound[1])) || name).split(': ')[0]) + ': ' + (gemData.nameOf(bound[2], 'monster') || bound[2]);
  const own = gemData.nameOf(name, support ? 'support' : 'skill') || gemData.nameOf(name, support ? 'skill' : 'support');
  if (own) return own;
  if (!GEMS || GEMS.list !== list) {
    GEMS = { list, at: new Map() };
    for (const n of Object.keys(list).concat(Object.keys(require('../data/skills.json').skills), Object.keys(require('../data/supports.json').supports))) if (!GEMS.at.has(plain(n))) GEMS.at.set(plain(n), n);
  }
  // A gem of one level has no number in the data now, or the other way round: "Profanity I" and Profanity.
  return GEMS.at.get(plain(name)) || (/ I$/.test(name) ? GEMS.at.get(plain(name.slice(0, -2))) : GEMS.at.get(plain(name + ' I'))) || name;
}

// ---------- the levels of each stage ----------
// Stages that show a character of the author and no part of the guide.
const SKIP_STAGE = /showcase|my character|live char|^pob$/i;
const skipped = (v) => v.level == null && SKIP_STAGE.test(v.title); // a stage with a level is the one of a character page: its title is a name

// The level an act starts at: the area level of its first area. Source: poe2db.tw/us/Act_1 to Act_6, read 2026-12-28. The area lines of a
// game log of 2026-12 have the same levels. The Interludes came after act 4 before acts 5 and 6 were in the game: level 60 to 65 (poe2db.tw/us/Interlude).
const ACT_START = [1, 16, 33, 46, 54, 61], INTERLUDE = 60;
const MAPS = 65;       // area level of a map: 64 + the tier of the waystone (poe2db.tw/us/Waystones)
const MID = 75, LATE = 85; // no source: estimates for "mid" and for "endgame", "late", "bossing"
const ACT_NO = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
// Passive points: one for each level after the first, and those of quests. An act gives the points of its quests (data/quests.json) until the next act starts.
// 24 of quests in total: the game log of 2026-12 (QUEST_POINTS in src/buildSteps.js) and a character page of level 88. The quests after act 6 give the rest.
const QUEST_POINTS = 24;
let BY_ACT = null; // points of the quests of act 1, 2, ...
function pointsAt(level) {
  if (!BY_ACT) {
    let rows = [];
    try { rows = dataFile('quests.json'); } catch (_) { /* the points of the levels only */ }
    BY_ACT = ACT_START.map((_, k) => 2 * rows.filter((q) => q && q[0] === 'Act ' + (k + 1) && /passive skill points/i.test(q[3])).length);
  }
  return level - 1 + (level >= MAPS ? QUEST_POINTS : BY_ACT.reduce((n, p, k) => n + (level >= (ACT_START[k + 1] || MAPS) ? p : 0), 0));
}
// The first level that gives n points. 100 for more points than a character can have.
function levelFor(n) { let level = 1; while (level < 100 && pointsAt(level) < n) level++; return level; }
const RE = (() => {
  const no = '(\\d|iii|ii|iv|i|vi|v|one|two|three|four|five|six)\\b', act = '(?:\\b(?:acts?|atos?|actos?|actes?|atto|atti|akte?|akty)\\s*[-#:]?\\s*|\\ba(?=\\d\\b))'; // the word in the languages of the site that use Latin letters
  const num = '\\d+(?:[.,]\\d+)?\\s*[km]?', some = '(?:' + num + '\\s*(?:-|to\\b|/)\\s*)?' + num + '\\s*\\+?', coin = '(?:divs?|divines?|exa?|exalts?|exalted|chaos|gold|mirrors?)\\b';
  return {
    act: new RegExp(act + no + '(?:\\s*(?:-|to\\b|/|&|\\+|,|and\\b)\\s*' + act.replace('?:\\b(', '?:(') + '?' + no + ')*\\s*\\+?'),
    price: new RegExp('(?<![\\d.,])' + some + '(?:\\s*' + coin + '|d\\b)|\\b' + coin + '\\s*:?\\s*' + some, 'g'),
    tier: /\bt(?:iers?)?\s*-?\s*(\d{1,2})\b(?:\s*(?:-|to\b|\/)\s*(?:t(?:iers?)?\s*)?\d{1,2}\b)?\s*\+?/,
    interlude: /\b(interl[uú]d(?:es?|ios?))\s*[-#:]?\s*\d\b(?:\s*(?:-|to\b|\/|&|\+|,|and\b)\s*\d\b)*/g,
    // numbers of other things: a game version, a percentage, a part of the guide, a time, a stat
    other: /\bv?\d+\.\d+(?:\.\d+)?[a-z]?\b|\d+\s*%|\b(?:parts?|steps?|stages?|phases?|sets?|weeks?|days?|variants?|options?)\s*#?\d{1,2}\b(?:\s*-\s*\d\b)?|\b\d+(?:\s*-\s*\d+)?\+?\s*(?:days?|weeks?|hours?|hrs?|links?|sockets?|buttons?|rarity|iir|spirit|dps|e?hp|res(?:ists?|istances?)?)\b/g
  };
})();
// "22 - End of Campaign": the part after the first level.
const STORY = '(?:campaign|levell?ing|story|acts)', TO_END = '\\s*(?:-|to\\b|until\\b)\\s*(?:the\\s+)?(?:end\\s+(?:of\\s+)?(?:the\\s+)?' + STORY + '|' + STORY + '\\s+end)\\b';
const LEVEL = '\\b(?:levels?|lvls?|lv)[.:\\s]*', valid = (n) => n >= 0 && n <= 100;
// The level of a gem: "gem level 20", "Level 20 gems", "Level 4 supports", "lvl 20/20%". A lower level before "gems" is a level of the character.
const GEM_LEVEL = new RegExp(LEVEL + '\\d+\\s*/\\s*\\d+\\s*%|\\bgems?\\s*' + LEVEL + '\\d+\\s*\\+?|' + LEVEL + '(?:(?:1[89]|[23]\\d|40)\\s*\\+?\\s*(?:gems?|skills?(?!\\s*(?:tree|points?)))|[1-5]\\s*\\+?\\s*supports?)\\b', 'g');

// The start of a stage by its name: { min, end, fix, floor }. min: null when the name gives none. end: the last level the name gives, for a
// stage without a level that comes after it.
// fix: the name has the level itself. floor: a stage of a price, it starts at this level or later. held: the name has the act, its level stays. camp: the name has a word of the campaign.
function stageStart(title, siblings) {
  let t = String(title).toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-'), m;
  const fixed = (a, b) => ({ min: Math.max(1, +a), end: b == null ? null : +b, fix: true });
  t = t.replace(GEM_LEVEL, ' ');
  // The word "level" with a number comes first: "Act 5 (lvl 55-61)", "lvl 65 Chaos".
  if ((m = t.match(new RegExp(LEVEL + '(\\d+)\\s*(?:-|to\\b)\\s*(?:' + LEVEL + ')?(\\d+)'))) && valid(+m[1]) && valid(+m[2])) return fixed(m[1], m[2]);
  if ((m = t.match(new RegExp(LEVEL + '(\\d+)' + TO_END))) && +m[1] < MAPS) return fixed(m[1], MAPS - 1);
  let end = null;
  t = t.replace(new RegExp('\\b(?:until|till|up to|to|before|pre)\\s*-?\\s*' + LEVEL + '(\\d+)'), (all, n) => { end = valid(+n) ? +n : null; return ' '; });
  if ((m = t.match(new RegExp(LEVEL + '(\\d+)\\s*(\\+)?'))) && valid(+m[1])) return fixed(m[1], m[2] ? 100 : null);
  let priced = false, act = null, tier = null;
  t = t.replace(RE.price, () => { priced = true; return ' '; }).replace(RE.other, ' ');
  t = t.replace(RE.act, (all, a, b, at, whole) => {
    const before = whole.slice(0, at), no = (x) => +x || ACT_NO[x], next = (k) => (k === ACT_START.length ? MAPS : ACT_START[k]);
    if (/\b(?:after|post)[\s-]*(?:the\s+)?(?:end of\s+)?$/.test(before)) act = next(no(a));
    else if (/\b(?:until|till|up to|to|before|pre)[\s-]*(?:the\s+)?(?:end of\s+)?$/.test(before)) act = 1;
    else { act = ACT_START[no(a) - 1]; if (end == null && !/\+\s*$/.test(all) && next(no(b || a))) end = next(no(b || a)) - 1; }
    return ' ';
  });
  t = t.replace(RE.tier, (all, n) => { tier = { n: +n, map: /^t\s*\d/.test(all) || /\b(?:maps?|mapping|waystones?)\b/.test(t) }; return ' '; });
  t = t.replace(RE.interlude, '$1');
  // A range or "65+" without the word level. A range that ends under 10 counts other things: "2-3 Button Build".
  if ((m = t.match(/(?<![\d.,])(\d+)\s*(?:-|to\b)\s*(\d+)(?![\d%])/)) && valid(+m[1]) && valid(+m[2]) && +m[2] >= 10) return fixed(m[1], m[2]);
  if ((m = t.match(new RegExp('(?<![\\d.,])(\\d+)' + TO_END))) && +m[1] < MAPS) return fixed(m[1], MAPS - 1);
  if ((m = t.match(/(?<![\d.,])(\d+)\s*(?:-|to\b)\s*(?:early\s+|late\s+)?(?:maps|mapping|end[\s-]?game)\b/)) && valid(+m[1])) return fixed(m[1]);
  if ((m = t.match(/(?<![\d.,])(\d+)\s*\+/)) && +m[1] < 100) return fixed(m[1], 100);
  const guess = (min) => ({ min: min == null ? null : min, end, fix: false });
  if (act != null) return Object.assign(guess(act), act < MAPS ? { held: true } : null);
  if (/\b(?:after|post)[\s-]*(?:the\s+)?interl[uú]d(?:es?|ios?)\b/.test(t)) return guess(MAPS);
  if (/\binterl[uú]d(?:es?|ios?)\b/.test(t)) return Object.assign(guess(INTERLUDE), { end: MAPS - 1, held: true });
  if (tier && tier.map && tier.n) return guess(Math.min(LATE, MAPS - 1 + tier.n));
  // Words. Of the campaign and the endgame the one that is named first counts: "Leveling to maps", "Endgame leveling".
  const PAST = /\b(?:after|post)[\s-]*(?:the\s+)?(?:campaign|levell?ing|story|acts)\b/, past = PAST.test(t);
  t = t.replace(PAST, ' ');
  const at = (re) => { const i = t.search(re); return i < 0 ? Infinity : i; }, early = /\b(?:early|start|entry|budget)/.test(t), late = /\b(?:late|uber|pinnacle|final|hybrid|boss|bis\b)/.test(t);
  const campaign = at(/\b(?:campaign|levell?ing|story|acts?\b)/), maps = at(/\b(?:end[\s-]?game|maps?\b|mapas?\b|cartes\b|karten\b|mapping|mapper|atlas\b|waystones?\b|boss|uber|pinnacle|farm)/);
  if (campaign < maps) return Object.assign(/\bearly/.test(t) ? guess(ACT_START[0]) : Object.assign(guess(/\bmid/.test(t) ? ACT_START[2] : /\blate/.test(t) ? ACT_START[4] : ACT_START[0]), { end: end == null ? MAPS - 1 : end }), { camp: true });
  if (maps < Infinity || past) return guess(early ? MAPS : /\bmid/.test(t) ? MID : late || /\bend[\s-]?game/.test(t) ? LATE : MAPS);
  if (/\bearly/.test(t) && siblings.some((s) => /end[\s-]?game|maps|\bmid/i.test(s))) return guess(MAPS);
  if (/\bmid/.test(t)) return guess(MID);
  if (late) return guess(LATE);
  if (/\bstart/.test(t)) return guess(1);
  return Object.assign(guess(null), priced || tier || /\b(?:budget|cheap|expensive|mirror)/.test(t) ? { floor: MAPS } : null);
}
function guessRange(title, siblings) { const s = stageStart(title, siblings || []); return [s.min, s.end]; }

// ---------- the order of play (page version 3) ----------
const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];
const DAY_NO = '(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?', MONTH = '(' + MONTHS.join('|') + ')\\b\\.?', YEAR = '(?:,?\\s*(20\\d\\d)\\b)?';
const DATE = [
  { re: /\b(20\d\d)[-./](\d{1,2})[-./](\d{1,2})\b/, of: (m) => [+m[1], +m[2], +m[3]] },
  { re: new RegExp('(?<![\\d.,])(?:' + DAY_NO + '\\s*-\\s*)?(' + DAY_NO + ')\\s*(?:of\\s+)?' + MONTH + YEAR), of: (m) => [+m[3] || 0, monthNo(m[2]), parseInt(m[1], 10)] },
  { re: new RegExp('\\b' + MONTH + '\\s*(' + DAY_NO + ')\\b' + YEAR), of: (m) => [+m[3] || 0, monthNo(m[1]), parseInt(m[2], 10)] }
];
const monthNo = (s) => MONTHS.findIndex((m) => new RegExp('^' + m + '$').test(s)) + 1;
const lower = (title) => String(title).toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-');
// "56 Swap to Squire", "Swap at 56": a level without the word.
const TURN = '(?:swap|switch|respec|transition|change)', SWAP = [new RegExp('^\\W*([1-9]\\d)\\s*[-:]?\\s*(?:' + TURN + '|$)'), new RegExp('\\b' + TURN + '\\w*\\s+(?:\\w+\\s+){0,3}?(?:at|@)\\s*([1-9]\\d)\\b(?!\\s*(?:%|div|ex|points?))')];
// The start of a stage by its name, for a page of version 3. A date is no level.
function startOf(title, siblings) {
  const t = DATE.reduce((s, d) => s.replace(d.re, ' '), lower(title)), swap = SWAP.map((re) => re.exec(t)).find(Boolean);
  return swap ? { min: +swap[1], end: null, fix: true } : stageStart(t, siblings);
}
const MONEY = '[\\s-]*(?:budget|cost|investment|price)\\b';
const BUDGET = [
  [1, new RegExp('\\b(?:high(?:er|est)?|big|large|max(?:imum)?|unlimited)' + MONEY + '|\\bno\\s+(?:budget|cost|price)\\s+(?:limit|cap)\\b|\\bhigh[\\s-]?end\\b|\\b(?:expensive|luxury|mirror(?:ed)?(?:[\\s-]*tier)?|min[\\s-]?max(?:ed)?)\\b')],
  [0, new RegExp('\\b(?:mid(?:dle)?|medium|average|moderate)' + MONEY)],
  [-1, new RegExp('\\b(?:(?:low(?:er|est)?|small|tiny)' + MONEY + '|budget\\b|cheap(?:er|est)?\\b)')]
];
// What the name of an endgame version says about its place: { rank, word, marks }. rank: -1 for a low budget, 1 for a high one. word: the level that its other words
// stand for, or null. marks: numbers that sort versions of one kind: a date, a day after the start of the league, a game version, a price.
function placeOf(title, siblings) {
  const t = lower(title), hit = BUDGET.find(([, re]) => re.test(t)), marks = {}, date = DATE.map((d) => { const m = d.re.exec(t); return m && d.of(m); }).find(Boolean);
  if (date) marks.date = date;
  const day = /\b(day|week)\s*#?(\d{1,3})\b/.exec(t), money = (t.match(RE.price) || [])[0], rest = t.replace(RE.price, ' '), version = /\bv?(\d+)\.(\d+)(?:\.(\d+))?[a-z]?\b/.exec(rest);
  if (day) marks.day = +day[2] * (day[1] === 'week' ? 7 : 1);
  if (version) marks.version = +version[1] * 1e6 + +version[2] * 1e3 + (+version[3] || 0);
  const sum = money && /(\d+(?:[.,]\d+)?)\s*([km]\b)?/.exec(money.replace(/,(?=\d{3}\b)/g, '')), coin = money && /mirror|chaos|gold|div|ex|d\b/.exec(money);
  if (sum && coin) marks[coin[0] === 'd' ? 'div' : coin[0]] = parseFloat(sum[1].replace(',', '.')) * ({ k: 1e3, m: 1e6 }[sum[2]] || 1);
  return { rank: hit ? hit[0] : 0, word: startOf(hit ? t.replace(hit[1], ' ') : t, siblings).min, marks };
}
const byDate = (list) => { // a list without years from December to January: January is the later one
  const all = list.map((s) => s.place.marks.date), turn = all.every((d) => !d[0]) && all.some((d) => d[1] > 9) && all.some((d) => d[1] < 4), no = (d) => (d[0] || 0) * 1e4 + (d[1] + (turn && d[1] < 4 ? 12 : 0)) * 100 + d[2];
  return (s) => no(s.place.marks.date);
};
// Puts the endgame versions of the pages in the order of play: by the words of the name, low to high budget, older to newer, then as on the page. One with less than 90% of the
// points of another one that the name puts beside it stands before it. The places of the other stages stay. A stage is an endgame version when its passive points, a price, a date or
// a word of its name say so. Returns the stages without the older versions: a date in the name makes stages versions of one build, the newest is in use, it has the others in .past.
const ENDGAME = /\b(?:end[\s-]?game|maps?|mapas?|cartes|karten|mapping|mapper|atlas|waystones?)\b/;
const mostOf = (points) => levelFor(Math.ceil(points * 0.9)); // a stage of the endgame starts at the level that gives 90% of its points
function playOrder(stages) {
  const at = [];
  const isVersion = (s) => !s.fix && !s.held && !s.camp && (s.min >= MAPS || s.floor || s.place.marks.date || levelFor(s.sum) >= MAPS);
  stages.forEach((s, i) => { if (isVersion(s)) at.push(i); });
  let last = null;
  const list = at.map((i) => stages[i]);
  for (const s of list) { if (!last || last.page !== s.page) last = { page: s.page, word: MAPS }; if (s.place.word == null) s.place.word = last.word; last = { page: s.page, word: s.place.word }; }
  const rank = new Map(list.map((s, i) => [s, i])), same = (a, b) => a.place.word === b.place.word && a.place.rank === b.place.rank;
  list.sort((a, b) => a.place.word - b.place.word || a.place.rank - b.place.rank || rank.get(a) - rank.get(b));
  for (let i = 1; i < list.length; i++) { // fewer points
    let j = i;
    while (j && same(list[j - 1], list[i]) && list[i].sum && list[i].sum < list[j - 1].sum * 0.9) j--;
    if (j < i) list.splice(j, 0, list.splice(i, 1)[0]);
  }
  const gone = new Set(); // older versions
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j < list.length && same(list[i], list[j])) j++;
    for (const kind of new Set(list.slice(i, j).flatMap((s) => Object.keys(s.place.marks)))) {
      const slots = []; for (let k = i; k < j; k++) if (list[k].place.marks[kind] != null) slots.push(k);
      const of = kind === 'date' ? byDate(slots.map((k) => list[k])) : (s) => s.place.marks[kind], sorted = slots.map((k) => list[k]).map((s, k) => [of(s), k, s]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      slots.forEach((k, n) => { list[k] = sorted[n][2]; });
      if (kind !== 'date' || sorted.length < 2) continue;
      const top = sorted[sorted.length - 1], past = sorted.filter((x) => x[0] < top[0]).map((x) => x[2]);
      if (past.length) { top[2].past = past; past.forEach((s) => gone.add(s)); }
    }
    i = j;
  }
  const left = list.filter((s) => !gone.has(s)), put = at.map((i, k) => [i, left[k] || null]);
  for (const [i, s] of put) stages[i] = s;
  left.forEach((s, k) => { if (k) s.after = left[k - 1]; });
  // The first stage for maps starts with them. A stage without a level between the campaign and it has these levels.
  const all = stages.filter(Boolean), at1 = all.findIndex((s) => ENDGAME.test(lower(s.title)) && !s.camp && !s.held), first = all[at1], open = at1 > 0 && all[at1 - 1].min == null && all.slice(0, at1).some((s) => s.end != null);
  if (first && !first.fix && !first.after && !open && (first.min == null || first.min >= MAPS)) { first.min = MAPS; first.need = first.need >= MAPS ? MAPS : 0; }
  return all;
}
// The stages that the build has: those of a page in the order of play with { min, max } and the older versions before the one in use, with its levels and older: true.
const withPast = (stages) => stages.flatMap((s) => (s.past || []).map((x) => Object.assign(x, { min: s.min, max: s.max, older: true })).concat(s));

// Sorts stages and fills in any missing level boundaries so every level 1-100 maps to one stage. A stage with fix keeps its level. Stages
// without a level share the levels between the stages beside them on the page. Stages with the same guessed level share those up to the next.
// need: the level that gives 90% of the passive points of the stage (page version 3). A stage without a level in its name does not start below it. When the levels up to
// 100 are too few for that, stages have the same level. The first stage starts at 1. With an endgame tree it keeps its level: engine.phaseFor gives it below that too.
function assignLevels(stages) {
  const least = (s) => (s.fix || s.held ? 0 : s.need || 0);
  for (const s of stages) if (s.min == null && least(s) >= MAPS) s.min = s.need;
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].min != null) continue;
    let j = i;
    while (j < stages.length && stages[j].min == null) j++;
    const run = stages.slice(i, j), prev = stages[i - 1], next = stages[j];
    let from = prev ? prev.min : 1, own = !prev; // own: the first of them starts at from
    const to = next && next.min > from ? next.min : 101;
    // After the last level that the name of the stage before gives. With no room there: the last levels before the next stage.
    for (const n of [prev && prev.end ? Math.min(prev.end + 1, to - run.length) : 0, Math.max(...run.map((s) => s.floor || 0))]) if (n > from && n < to) { from = n; own = true; }
    run.forEach((s, k) => { s.min = from + Math.floor((to - from) * (own ? k / run.length : (k + 1) / (run.length + 1))); });
  }
  for (const s of stages) s.min = Math.max(s.min, least(s), s.after ? s.after.min : 0); // after: the endgame version before it
  const order = new Map(stages.map((s, i) => [s, i]));
  stages.sort((a, b) => a.min - b.min || !!b.fix - !!a.fix || order.get(a) - order.get(b)); // one start: the stage that names it comes first
  for (let i = 0; i < stages.length;) {
    const from = stages[i].min, same = stages.filter((s) => s.min === from), next = stages[i + same.length], to = next ? next.min : 101;
    same.forEach((s, k) => { if (!s.fix) s.min = from + Math.floor((to - from) * k / same.length); });
    i += same.length;
  }
  let top = 0;
  const low = stages.map((s, i) => (top = Math.max(top, i || (least(s) >= MAPS && !s.camp) ? least(s) : 0))); // the level that a stage and those before it need
  if (!low[0]) stages[0].min = 1;
  for (let i = 1; i < stages.length; i++) stages[i].min = Math.max(stages[i].min, stages[i - 1].min + 1);
  for (let i = stages.length - 1, next = 101; i >= 0; next = stages[i].min, i--) stages[i].min = Math.max(1, Math.min(Math.max(Math.min(stages[i].min, next - 1), low[i]), Math.min(next, 100)));
  stages.forEach((s, i) => { s.max = i + 1 < stages.length ? Math.max(s.min, stages[i + 1].min - 1) : 100; });
  return stages;
}

// ---------- item classes ----------
// The class of a weapon, a shield or a quiver by its slug on the page -> the item class of the game.
const ITEM_CLASS = {
  'two-hand-sword': 'Two Hand Swords', 'one-hand-sword': 'One Hand Swords', 'two-hand-mace': 'Two Hand Maces', 'one-hand-mace': 'One Hand Maces', 'two-hand-axe': 'Two Hand Axes', 'one-hand-axe': 'One Hand Axes',
  bow: 'Bows', crossbow: 'Crossbows', quiver: 'Quivers', staff: 'Staves', quarterstaff: 'Quarterstaves', wand: 'Wands', sceptre: 'Sceptres', spear: 'Spears', focus: 'Foci', shield: 'Shields', buckler: 'Bucklers',
  towershield: 'Tower Shields', 'tower-shield': 'Tower Shields', crestshield: 'Crest Shields', 'crest-shield': 'Crest Shields', targe: 'Targes',
  dagger: 'Daggers', claw: 'Claws', flail: 'Flails', talisman: 'Talismans', trap: 'Traps', traptool: 'Traps'
};
// The same for the other worn items, by shortClass.
const WORN_CLASS = {
  helmet: 'Helmets', bodyarmour: 'Body Armours', gloves: 'Gloves', boots: 'Boots', belt: 'Belts', amulet: 'Amulets', ring: 'Rings', charm: 'Charms', utilityflask: 'Charms', lifeflask: 'Life Flasks', manaflask: 'Mana Flasks'
};
// Weapons that take both hands.
const BOTH_HANDS = new Set(['Two Hand Swords', 'Two Hand Maces', 'Two Hand Axes', 'Quarterstaves', 'Staves', 'Bows', 'Crossbows', 'Talismans', 'Traps']);
// The item class of a name of the site in any spelling: "two-handed-sword", "TwoHandSword" and "Two Hand Swords" are one class.
const shortClass = (s) => plain(s).replace('handed', 'hand').replace(/^warstaff$/, 'quarterstaff');
const CLASS_BY = new Map(Object.entries(ITEM_CLASS).flatMap(([slug, c]) => [[shortClass(slug), c], [shortClass(slug) + 's', c], [shortClass(c), c]]));
const itemClass = (slug) => (slug ? ITEM_CLASS[slug] || CLASS_BY.get(shortClass(slug)) : undefined);

// ---------- the lines of an item ----------
// The items of a character page name their modifiers by the id of the game files, without the roll. Every page names the lines of a jewel so.
// Text and range: data/mod-text.json, for jewels, flasks and charms data/jewel-text.json. The second file counts first: it has the words for the radius of a jewel.
let MODS = null;
function modText(id) {
  if (!MODS) MODS = Object.assign({}, ...['mod-text.json', 'jewel-text.json'].map((f) => { try { return dataFile(f).mods; } catch (_) { return {}; } }));
  return Object.hasOwn(MODS, id) ? MODS[id] : '';
}
// "+(120-139) to maximum Life" to "+120 to maximum Life": the lowest roll of the tier. "-(25-15)%" gives -15%.
const lowest = (text) => text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (all, a, b) => ((+a < 0 && +b > 0) || Math.abs(a) <= Math.abs(b) ? a : b));
// ids: { read, lost }, counts the modifiers of the item and those without a text.
const linesOf = (mods, ids) => mods.filter((m) => m.slug).flatMap((m) => {
  const text = modText(m.slug);
  ids[text ? 'read' : 'lost']++;
  return text ? lowest(text).split('\n').map((l) => (m.mustHave ? '!' : '') + l) : [];
});
const modLines = (ci, ids) => linesOf(list(ci.prefixes).concat(list(ci.suffixes)), ids);

// The weapon sets of a page, and the worn slots in the order of the item list. A hand has an item in each set.
const SETS = [1, 2, 3], WORN = ['helmet', 'body', 'gloves', 'boots', 'belt', 'amulet'], SMALL = ['charm1', 'charm2', 'charm3', 'charm4', 'charm5', 'charm6', 'flask1', 'flask2'];
const inSet = (hand, n) => hand && hand['set' + n];
const itemIn = (place) => place && place.commonItem;
// The ring that the gear lines are for stands first: a ring without unique, the right one before the left one.
const ringsOf = (eq) => { const both = [eq.rightRing, eq.leftRing].filter(itemIn), first = both.find((r) => !itemIn(r).isUnique) || both[0]; return first ? [first].concat(both.filter((r) => r !== first)) : []; };
// The lines that the page wants in each slot, the classes of the hands and the names of the unique items: { gear: { slot: [line] }, mainClass, offClass, moreMain, hands, uniques }.
// A unique item stands in gear as "U:" and its name. A unique main weapon stands in uniques only.
function gearFrom(eq, ids) {
  const gear = {};
  const put = (slot, item) => {
    const said = item.isUnique ? ['U:' + item.name] : list(item.explicitDescriptions).filter((e) => e.description).map((e) => (e.mustHave ? '!' : '') + e.description), lines = said.length ? said : modLines(item, ids);
    if (lines.length) gear[slot] = lines;
  };
  for (const slot of WORN.slice().sort()) if (itemIn(eq[slot])) put(slot, itemIn(eq[slot]));
  for (const ring of ringsOf(eq).slice(0, 1)) put('ring', itemIn(ring));
  // The main weapon is the one of the first set that has one. The off-hand is the one of that set. Without one there: the off-hand of a set with the
  // same weapon or no weapon. hands: [main, off] of each weapon set with an item, there when the guide has more than one set.
  const slug = (x) => x && x.itemClassSlug, sets = SETS.map((n) => [itemIn(inSet(eq.mainHand, n)), itemIn(inSet(eq.offHand, n))]).filter(([m, o]) => m || o);
  const mains = sets.map(([m]) => m).filter(Boolean), own = sets.find(([m]) => m) || sets[0] || [], mh = own[0], oh = own[1] || (sets.find(([m, o]) => o && (!m || !mh || slug(m) === slug(mh))) || [])[1];
  const hands = sets.length > 1 ? { hands: [own].concat(sets.filter((x) => x !== own)).map(([m, o]) => [slug(m) || null, slug(o) || null]) } : {};
  if (mh && !mh.isUnique) put('weapon', mh);
  if (oh) put('offhand', oh);
  const worn = Object.values(eq).flatMap((place) => [place, ...SETS.map((n) => inSet(place, n))]).map(itemIn);
  return { gear, mainClass: slug(mh), offClass: slug(oh), moreMain: mains.slice(1).map(slug).filter(Boolean), ...hands, uniques: worn.filter((x) => x && x.isUnique && x.name).map((x) => x.name) };
}

// ---------- every item of a stage (page version 3) ----------
let BASES = null, UNIQUES = null; // plain name -> name of the data. UNIQUES: { name, base, bases, cls }
// A base item by a name of the site: the slug of the page, its number at the end left out, or the name.
function baseOf(...names) {
  if (!BASES) BASES = new Map(Object.keys(craftData.data().items).map((n) => [plain(n), n]));
  return names.map((n) => BASES.get(plain(n)) || BASES.get(plain(String(n || '').replace(/-\d+$/, '')))).find(Boolean) || '';
}
const typeOf = (base) => (craftData.data().items[base] || [''])[0];
// The item class of a base: "Shield (STR/INT)" is a Crest Shield, "Body Armour (INT)" a Body Armour.
function classOfBase(base) {
  const type = typeOf(base), word = type.replace(/ \(.*\)$/, ''), of = (T, x) => Object.keys(T).find((c) => T[c] === x);
  return of(craftData.ONE, type) || of(craftData.ARMOUR, word) || Object.keys(craftData.ONE).find((c) => type.endsWith(' ' + craftData.ONE[c])) || '';
}
// A unique item of the data by a name of the site. Without one: null. The base is there when the data has one for it. bases: all of them. Data: data/unique-bases.json has the base of every
// unique with a price, data/build-demand.json the class too.
function uniqueOf(...names) {
  if (!UNIQUES) {
    UNIQUES = new Map();
    const put = (name, bases, cls) => { const b = list(bases).filter((x) => !/^Rune(?:forged|mastered) /.test(x)); const old = UNIQUES.get(plain(name)); if (!old || (!old.bases.length && b.length)) UNIQUES.set(plain(name), { name, base: b.length === 1 ? b[0] : '', bases: b, cls: cls || (old && old.cls) || '' }); };
    try { for (const r of dataFile('build-demand.json').rows) if (r.rarity === 'unique' && list(r.bases).length) put(r.name, r.bases, r.class); } catch (_) { /* the names stay as the page has them */ }
    try { for (const r of dataFile('flask-mods.json').uniques) put(r.name, [r.base]); } catch (_) { /* the same */ }
    try { for (const [name, bases] of Object.entries(dataFile('unique-bases.json').bases)) put(name, bases); } catch (_) { /* the same */ }
  }
  return names.map((n) => UNIQUES.get(plain(n)) || UNIQUES.get(plain(String(n || '').replace(/-\d+$/, '')))).find(Boolean) || null;
}
// The base of a unique. One with several bases: the base that the picture of the page has at the end of its file name ("GrandSpectrum_Emerald.avif").
function uniqueBase(known, icon) {
  const file = plain(String(icon || '').split(/[?#]/)[0].split('/').pop().replace(/\.\w+$/, '')), hit = known.base ? [] : list(known.bases).filter((b) => file.endsWith(plain(b)));
  return known.base || (hit.length === 1 ? hit[0] : '');
}
// The class of an item: the one of the page. The site has the word "shield" for each kind of shield: the base says which.
const classOfItem = (slug, base, known) => { const c = WORN_CLASS[shortClass(slug)] || itemClass(slug) || ''; return c && c !== 'Shields' ? c : known || (base && classOfBase(base)) || c; };
// The runes and soul cores in the sockets of an item of the page, by their name in data/craft-items.json. An unknown one has the name the page gives.
let RUNES = null; // plain name -> name of the data
function runesOf(v) {
  if (!RUNES) { RUNES = new Map(); try { for (const x of dataFile('craft-items.json').items) if (x.aug) RUNES.set(plain(x.name), x.name); } catch (_) { /* the names of the page */ } }
  return list(v && v.runes).filter((r) => r && (r.slug || r.name)).map((r) => RUNES.get(plain(r.slug)) || RUNES.get(plain(r.name)) || r.name || prettify(r.slug));
}
// One item: { name, base, cls, unique, lines, runes, unread }, or null. unread: number of modifiers the page names and the data has no text for. A unique can have a note of the author in its name: "Name (helmet)". Lines as in gear: "!" stands before a line
// the guide needs.
function itemOf(v, ids) {
  const ci = v && v.commonItem;
  if (!ci || !(ci.name || ci.slug)) return null;
  const said = list(ci.explicitDescriptions).filter((e) => e.description).map((e) => (e.mustHave ? '!' : '') + e.description), before = ids.lost, lines = said.length ? said : modLines(ci, ids), runes = runesOf(v), more = { ...(ids.lost > before ? { unread: ids.lost - before } : {}), ...(runes.length ? { runes } : {}) };
  if (ci.isUnique) {
    const name = String(ci.name || prettify(ci.slug)).replace(/\s*\([^()]*\)\s*$/, '').trim(), known = uniqueOf(name, ci.slug) || { name, base: '', cls: '' }, base = uniqueBase(known, ci.iconURL);
    return { name: known.name, ...(base ? { base } : {}), cls: classOfItem(ci.itemClassSlug, base, known.cls), unique: true, lines, ...more };
  }
  const base = baseOf(ci.slug, ci.name) || String(ci.name || prettify(ci.slug)).trim();
  return { name: base, base, cls: classOfItem(ci.itemClassSlug, base), lines, ...more };
}

// Every item of the page: [{ slot, name, base, cls, unique, lines, set }]. set: 2 or 3 for a weapon of that weapon set. ring is the ring that gear has its lines from.
function itemsFrom(eq, ids) {
  const out = [], put = (slot, v, set) => { const it = itemOf(v, ids); if (it) out.push({ slot, ...it, ...(set > 1 ? { set } : {}) }); };
  for (const n of SETS) { put('weapon', eq.mainHand && eq.mainHand['set' + n], n); put('offhand', eq.offHand && eq.offHand['set' + n], n); }
  for (const slot of WORN) put(slot, eq[slot]);
  ringsOf(eq).forEach((r, k) => put(k ? 'ring2' : 'ring', r));
  put('ring3', eq.extraRing);
  for (const slot of SMALL) put(slot, eq[slot]);
  return out;
}
// A passive by an id of the game files, with or without the first word: { name, keystone }, or null. ids: the ways to write it.
function passiveBy(...ids) {
  const T = treeNames(), n = ids.map((id) => T.sid.get(plain(id))).find((x) => x != null && T.names[x]);
  return n == null ? null : { name: T.names[n], keystone: T.kind[n] === 2 };
}
// The jewels in the tree: [{ name, base, unique, lines, node, unread }]. A unique jewel names a passive it gives by the id of the passive.
function jewelsFrom(jewels, ids) {
  return list(jewels).filter((j) => j.jewelSlug).map((j) => {
    const before = ids.lost, slugs = list(j.prefixSlugs).concat(list(j.suffixSlugs)), gives = slugs.filter((s) => /^(?:prefix-|suffix-)?passive-/.test(s)), found = gives.map((s) => s.replace(/^(?:prefix-|suffix-)?passive-/, '')).map((s) => passiveBy(s, s.replace(/^passive-/, '')));
    const lines = linesOf(slugs.filter((s) => !gives.includes(s)).map((slug) => ({ slug })), ids).concat(found.filter(Boolean).map((p) => (p.keystone ? 'Passives in Radius of ' + p.name + ' can be Allocated without being connected to your tree' : 'Allocates ' + p.name))), node = nodeIds([j.nodeSlug])[0];
    ids.lost += found.filter((p) => !p).length; ids.read += found.filter(Boolean).length;
    const known = j.isUnique ? uniqueOf(j.jewelSlug) || { name: prettify(String(j.jewelSlug).replace(/-\d+$/, '')), base: '' } : null, base = known ? uniqueBase(known, j.iconURL) : baseOf(j.jewelSlug) || prettify(j.jewelSlug);
    return { name: known ? known.name : base, ...(base ? { base } : {}), ...(known ? { unique: true } : {}), lines, ...(node ? { node } : {}), ...(ids.lost > before ? { unread: ids.lost - before } : {}) };
  });
}

// ---------- skills and passives ----------
// The skills of the page: { gems: [[skill, [supports], set]], hosted: { skill: host } }. An active gem among the sub skills of another gem is a skill of its own: it has a
// row after its host, without supports. An unused entry of the game data is left out with the gems in it. A skill can be both on the page: then it has two rows, its own one first, the row without supports is the one in the other gem.
const UNUSED = /^\[DNT/i; // the name of an entry of the game data that the game does not use
function gemsFrom(sg) {
  const rows = list(sg.gems).filter((g) => g.activeSkill && g.activeSkill.name && !UNUSED.test(g.activeSkill.name)), own = new Set(rows.map((g) => g.activeSkill.name)), gems = [], hosted = {}, wait = {}; // wait: rows that stand after the own row of their skill
  const names = Object.create(null); // slug -> name, of the gems that the page gives a name
  for (const g of list(sg.priorityGems).concat(rows.map((r) => r.activeSkill))) if (g.gemSlug && g.name) names[g.gemSlug] = g.name;
  const nameOf = (s) => { const n = names[s.gemSlug] || prettify(s.gemSlug); return UNUSED.test(n) ? '' : n; }, set = (g) => (g.weaponSet ? [g.weaponSet] : []);
  for (const g of rows) {
    const subs = list(g.subSkills), host = g.activeSkill.name;
    gems.push([host, subs.filter((s) => s.gemType !== 'ACTIVE').map(nameOf).filter(Boolean), ...set(g)]);
    if (Object.hasOwn(wait, host)) { gems.push(wait[host]); delete wait[host]; }
    for (const n of subs.filter((s) => s.gemType === 'ACTIVE').map(nameOf)) {
      if (!n || n === host || Object.hasOwn(hosted, n)) continue;
      const row = [n, [], ...set(g)];
      hosted[n] = host;
      if (own.has(n) && !gems.some(([x]) => x === n)) wait[n] = row; else gems.push(row);
    }
  }
  return { gems, hosted };
}
// Passive points of a tree with one weapon set: the nodes of the main tree and of the larger set. The start of a class and the nodes that quests give cost no point.
function pointsOf(tree) {
  const T = treeNames(), cost = (l) => list(l).filter((id) => !T.free.has(id)).length;
  return cost(tree.main) + Math.max(cost(tree.set1), cost(tree.set2));
}
// The fields of a stage that version 3 of a stored page adds, without the empty ones. src/guideRefresh.js gives them to the finished builds too.
function formOf(v, tree, hosted, ids) {
  const items = itemsFrom(v.equipment || {}, ids), jewels = jewelsFrom((v.passiveTree || {}).jewels, ids), an = ((v.equipment || {}).amulet || {}).anointment, anoint = (Array.isArray(an) ? an : [an]).filter((a) => a && a.slug).map((a) => passiveBy(String(a.slug).replace(/^anointment-/, ''))).filter(Boolean).map((p) => p.name);
  const sq = v.squireEquipment || {}, squire = { items: itemsFrom(sq, ids), jewels: jewelsFrom(sq.jewels, ids) }, points = pointsOf(tree);
  return { ...(Object.keys(hosted).length ? { hosted } : {}), ...(items.length ? { items } : {}), ...(jewels.length ? { jewels } : {}), ...(anoint.length ? { anoint } : {}), ...(squire.items.length || squire.jewels.length ? { squire } : {}), ...(points ? { points } : {}) };
}
// The nodes of the page: { main, asc, attr }, and set1 and set2 when they have nodes that main has not. attr: [node, first letter of the attribute, "a" for any].
// The main tree of a page can have nodes of the ascendancy: they cost no passive point and stand in asc only. The start of the ascendancy is not added there.
function treeFrom(pt) {
  const T = treeNames(), nodesOf = (part) => nodeIds(pt[part] && pt[part].selectedSlugs), all = nodesOf('mainTree'), taken = new Set(all), asc = nodesOf('ascendancyTree'), tree = { main: all.filter((n) => !T.ascNodes.has(n)), asc, attr: [] };
  for (const n of all) if (T.ascNodes.has(n) && !T.ascNodes.get(n).start && !asc.includes(n)) asc.push(n);
  for (const a of list(pt.attributeNodes)) if (nodeNo(a.nodeSlug) !== null) tree.attr.push([nodeNo(a.nodeSlug), String(a.attribute || 'any')[0]]);
  for (const k of ['set1', 'set2']) { const more = nodesOf(k + 'Tree').filter((n) => !taken.has(n) && !T.ascNodes.has(n)); if (more.length) tree[k] = more; }
  return tree;
}
// The notables of the page in its order: { passives, ascendancy }. One of the ascendancy that the page lists with the passives stands in ascendancy only.
function namesFrom(pt) {
  const T = treeNames(), rows = (k) => list(pt[k] && pt[k].priorityList).filter((n) => n.name), inAsc = (n) => T.ascNodes.has(nodeIds([n.slug])[0]), names = (l) => l.map((n) => n.name), main = rows('mainTree'), ascendancy = names(rows('ascendancyTree'));
  return { passives: names(main.filter((n) => !inAsc(n))), ascendancy: ascendancy.concat(names(main.filter(inAsc)).filter((n) => !ascendancy.includes(n))) };
}
// The supports of a skill of a stage. A skill that sits in another gem has those of that gem. skill: a name, or a row of stage.gems. A skill that has sockets of its own and sits
// in another gem too has two rows: a name gives the supports of its own row, a row those of that row.
function supportsOf(stage, skill) {
  const rows = (n) => ((stage && stage.gems) || []).filter((g) => g && g[0] === n).map((g) => g[1] || []).sort((a, b) => b.length - a.length)[0] || [], row = Array.isArray(skill) ? skill : null, name = row ? row[0] : skill, own = row ? row[1] || [] : rows(name), hosts = (stage && stage.hosted) || {};
  return (own.length || !Object.hasOwn(hosts, name) ? own : rows(hosts[name])).slice();
}
// The items of a slot. set: 1, 2 or 3, the weapon set of the page. Without it: every item of the slot, a weapon of the main set first.
function itemsAt(stage, slot, set) {
  const all = ((stage && stage.items) || []).filter((it) => it.slot === slot), main = (stage && stage.mainSet) || 1, at = (it) => it.set || 1;
  return set ? all.filter((it) => at(it) === +set) : all.filter((it) => at(it) === main).concat(all.filter((it) => at(it) !== main));
}

// ---------- the page as it is stored ----------
// Version of a stored page. main.js reads a page with another version again: version 1 (no number) cut the notes, version 2 has no items (formOf) and lists a skill in
// another gem as a support of it.
const PAGE_V = 3;
// The fields of a stage of version 3. mainSet: the number of the main weapon set, there when it is not the first one.
const FORM = ['hosted', 'items', 'jewels', 'anoint', 'squire', 'points', 'mainSet'];
// A stage of the page. ids: { read, lost }, counts the modifiers that the page names by their id (modLines). Each item counts once.
function parseVariant(v, ids = { read: 0, lost: 0 }) {
  const skills = v.skillGems || {}, needs = skills.gemRequirements || {}, passives = v.passiveTree || {}, { gems, hosted } = gemsFrom(skills), tree = treeFrom(passives);
  return {
    gems, ...namesFrom(passives), attrs: { str: needs.str || 0, dex: needs.dex || 0, int: needs.int || 0 },
    ...gearFrom(v.equipment || {}, { read: 0, lost: 0 }), tree, ...formOf(v, tree, hosted, ids)
  };
}
// The page of a character as one stage. level: the stage starts there when the build has other pages too. Alone it holds for every level.
function characterPage(url, st) {
  const c = characterOf(st);
  if (!c) throw new Error(NO_DATA);
  let name = CHARACTER.exec(url)[1];
  try { name = decodeURIComponent(name); } catch (_) { /* the name stays as the link has it */ }
  const who = c.class || {}, level = Math.max(1, Math.min(100, Math.round(+c.level) || 1)), ids = { read: 0, lost: 0 }, stage = parseVariant(c.build, ids);
  const note = 'Character page, level ' + level + '.' + (ids.read ? ' The page has no rolls: each gear line shows the lowest roll of its modifier.' : '') +
    (ids.lost ? ' Left out, without a text in the data: ' + ids.lost + (ids.lost === 1 ? ' modifier.' : ' modifiers.') : '');
  return { v: PAGE_V, url, name, className: who.name || classOf(who.ascendancy), ascendancy: who.ascendancy || null, variants: [{ id: 'character', title: name, level, note, ...stage }], vendor: [], quests: [] };
}
// The first name of a group among the tags of the document. Groups: "class", "ascendancy".
function tagOf(tags, group) {
  let name = null;
  eachObject(tags, (o) => { if (!name && o.groupSlug === group && o.name) name = o.name; });
  return name;
}
// The rewards that the guide takes: [[act, area, quest, reward]].
const questsOf = (data) => list(data.questRewards && data.questRewards.quests).filter((q) => q.quest && q.reward).map(({ quest, reward }) => [quest.act, quest.area, quest.name, reward.bakedDescription]);
// Reads one page. fetchFn answers as fetch does. It can have the page data as state. The names and notes of the stages stand in a part of their own.
const HEADERS = { 'User-Agent': require('./edition').agent, Accept: 'text/html' };
async function importPage(url, fetchFn) {
  if (!cleanLink(url)) throw new Error('Paste a Mobalytics PoE 2 build link (mobalytics.gg/poe-2/builds/...)');
  const res = await fetchFn(url, { headers: HEADERS });
  if (!res.ok) throw new Error(res.status === 404 ? NO_PAGE : 'Could not load the page (HTTP ' + res.status + ')');
  const st = res.state || extractState(await res.text());
  if (CHARACTER.test(url)) return characterPage(url, st);
  const doc = findDoc(st), { data } = doc, told = new Map(); // id of a stage -> { title, note }
  eachObject(st, (o) => {
    if (o.__typename !== 'NgfDocumentCmWidgetContentVariantsV1') return;
    for (const c of list(o.data && o.data.childrenVariants)) told.set(String(c.id), { title: c.title, note: noteText(c.description && c.description.value && c.description.value.root) });
  });
  const variants = list(data.buildVariants.values).map((v) => { const { title, note } = told.get(String(v.id)) || {}; return { id: v.id, title: String(title || 'Stage').trim(), note: note || '', ...parseVariant(v) }; });
  const ascendancy = tagOf(doc.tags, 'ascendancy');
  return { v: PAGE_V, url, name: data.name || 'Build', className: tagOf(doc.tags, 'class') || classOf(ascendancy), ascendancy, variants, vendor: vendorStrings(doc), quests: questsOf(data) };
}
// What a page that is read again has lost against the stored one: '' or a text such as "gems, passives". The site can change the form of its
// pages, and a field is then empty in every stage.
function lossOf(old, now) {
  const stages = (p) => (p && Array.isArray(p.variants) ? p.variants : []), has = (p, f) => stages(p).some((v) => { try { return f(v); } catch (_) { return false; } });
  return [
    ['gems', (p) => has(p, (v) => v.gems.length >= 2 && !skipped(v))], ['passives', (p) => has(p, (v) => v.tree.main.length > 0)],
    ['gear', (p) => has(p, (v) => Object.keys(v.gear).length > 0)], ['stage names', (p) => has(p, (v) => v.title !== 'Stage')], ['its class', (p) => !!(p && p.className)]
  ].filter(([, f]) => f(old) && !f(now)).map(([n]) => n).join(', ');
}

// A build can be made of the page: a stage has skill gems. main.js stores no other page.
const usable = (page) => !!page && Array.isArray(page.variants) && page.variants.some((v) => v && Array.isArray(v.gems) && v.gems.length >= 2);

// ---------- weights of the stats ----------
// The main skills of a stage: the skills with the most support gems. Auras, buffs, marks and meta gems are no main skills, minions are. [{ name, n, g, set }]
function mainSkills(gems, gemData) {
  const rows = (gems || []).map(([name, sup, set]) => ({ name, n: (sup || []).length, g: gemData[name], set })).filter(({ g }) => { const t = (g && g.tags) || []; return !(g && g.support) && !t.includes('meta') && (t.includes('minion') || !t.some((x) => /^(persistent|buff|mark|herald)$/.test(x))); });
  const most = Math.max(0, ...rows.map((r) => r.n));
  return most ? rows.filter((r) => r.n === most) : [];
}
// The style of the main skills of a stage. It counts when more than half of these skills have it. null: no main skill, or one without gem data. gems: [[skill, [supports]]].
function mainStyle(gems, gemData) {
  const top = mainSkills(gems, gemData), count = {};
  if (!top.length || top.some((r) => !r.g || !r.g.tags)) return null;
  for (const { g: { tags } } of top) {
    const attack = tags.includes('attack'), melee = tags.includes('melee'), k = tags.includes('minion') ? 'minion' : tags.includes('spell') && !attack ? 'spell' : attack && melee !== tags.includes('projectile') ? (melee ? 'melee' : 'ranged') : '';
    count[k] = (count[k] || 0) + 1;
  }
  return Object.keys(count).find((k) => k && count[k] * 2 > top.length) || null;
}
// The style by the tags of all gems. points: how much of a tag the gems have.
function styleOf(points) {
  const attack = points('attack'), spell = points('spell'), minion = points('minion');
  if (minion > Math.max(attack, spell)) return 'minion';
  if (spell > attack) return 'spell';
  return points('projectile') > points('melee') ? 'ranged' : 'melee';
}
// The value of a point of each stat for this build: { weights, dpsWeights, style }. names: the gems of the build. attrs: the attributes it needs.
// main: the style of the main skills (mainStyle). Without it the tags of all gems decide.
function makeWeights(names, gemData, attrs, main) {
  const known = names.map((n) => gemData[n]).filter((g) => g && g.tags), points = (tag, from = 0) => known.reduce((n, g) => n + (g.tags.includes(tag) ? (g.support ? 0.4 : 1) : 0), from);
  const style = main || styleOf(points), only = (styles, value) => (styles.includes(style) ? value : 0), HITS = ['melee', 'ranged'];
  // Damage types: a flat line of one that no gem has counts 0.6, one of the type that most gems have 2.4. Physical damage has one gem more, every weapon has it.
  const have = { phys: points('physical', 1), lightning: points('lightning'), cold: points('cold'), fire: points('fire'), chaos: points('chaos') }, most = Math.max(...Object.values(have));
  const worth = (k) => 0.6 + 1.8 * (have[k] / most), flat = (k) => only(HITS, worth(k)), more = (k) => worth(k) / 2, dps = (k) => worth(k) / 2.4;
  // Attributes: the part of each in the sum. Armour goes with Strength, Evasion with Dexterity, Energy Shield with Intelligence.
  const total = attrs.str + attrs.dex + attrs.int || 1, of = (k) => attrs[k] / total, guard = (k, value) => (value * attrs[k]) / total * 1.5;
  const weights = {
    life: 1, mana: style === 'spell' ? 0.6 : 0.3, spirit: style === 'minion' ? 3 : 2,
    res_fire: 1.2, res_cold: 1.2, res_lightning: 1.2, res_chaos: 0.8,
    str: 0.4 + of('str'), dex: 0.4 + of('dex'), int: 0.4 + of('int'),
    ms: 4, attack_speed: only(HITS, 3), cast_speed: only(['spell'], 3),
    flat_phys: flat('phys'), flat_lightning: flat('lightning'), flat_cold: flat('cold'), flat_fire: flat('fire'), flat_chaos: flat('chaos'),
    lvl_melee: only(['melee'], 30), lvl_projectile: only(['ranged'], 25), lvl_bow: only(['ranged'], 25), lvl_attack: only(HITS, 20), lvl_spell: only(['spell'], 30), lvl_minion: only(['minion'], 30),
    spell_dmg: only(['spell'], 1.5), minion_dmg: only(['minion'], 1.5),
    crit_chance: 2, crit_dmg: 1, leech: 1.5, rarity: 0.4, accuracy: only(HITS, 0.05),
    eva_ele: 0, deflect: 1, mana_kill: 3,
    phys_pct_global: 0.8, ele_atk_pct: only(HITS, 1), lightning_pct: more('lightning'), cold_pct: more('cold'), fire_pct: more('fire'), chaos_pct: more('chaos'),
    proj_speed: only(['ranged'], 1), bow_dmg: only(['ranged'], 1.5),
    arm_ele: 1, arm_flat: guard('str', 0.3), arm_pct: guard('str', 1.2), eva_flat: guard('dex', 0.3), eva_pct: guard('dex', 1.2), es_flat: guard('int', 0.5), es_pct: guard('int', 1),
    base_armour: guard('str', 0.2), base_evasion: guard('dex', 0.2), base_es: guard('int', 0.24)
  };
  return { weights, dpsWeights: { phys: dps('phys'), lightning: dps('lightning'), cold: dps('cold'), fire: dps('fire'), chaos: dps('chaos'), ele: 0.6 }, style };
}

// ---------- the main weapon set (page version 3) ----------
// The rows of a stage with a hosted skill that has the supports of its host.
const withSupports = (s) => s.gems.map((row) => (s.hosted && Object.hasOwn(s.hosted, row[0]) && !row[1].length ? [row[0], supportsOf(s, row), ...row.slice(2)] : row));
// The main set of a stage is the set with the weapon of its main skill. In this order: the only set with a weapon. The set that the page marks the main skills with. The
// only set whose weapon the main skills can use. The set with the weapon class that most stages have, then the first one: of the sets with a fitting weapon, or of all sets when none fits.
// title: the name of the guide. A main skill it names goes before the other ones.
function chooseSets(stages, gemData, title) {
  const text = plain(title || ''), leading = (l) => { const named = l.filter((r) => r.name.length > 4 && text.includes(plain(r.name))); return named.length ? named : l; };
  const skills = require('../data/skills.json').skills, held = (s, n) => s.items.find((it) => it.slot === 'weapon' && (it.set || 1) === n), votes = {}, open = [];
  for (const s of stages) {
    const sets = SETS.filter((n) => held(s, n)), top = sets.length > 1 ? leading(mainSkills(withSupports(s), gemData)) : [], only = (l) => (new Set(l).size === 1 ? l[0] : 0);
    const marked = only(top.map((r) => SETS.find((n) => r.set === 'set' + n)).filter((n) => sets.includes(n))), fits = sets.filter((n) => top.some((r) => ((skills[r.name] || {}).weapons || []).includes(held(s, n).cls)));
    s.mainSet = sets.length < 2 ? sets[0] || 0 : marked || (fits.length === 1 ? fits[0] : 0);
    const among = fits.length ? fits : sets;
    if (!s.mainSet && sets.length) open.push([s, among]);
    const first = held(s, s.mainSet || among[0]);
    if (first) votes[first.cls] = (votes[first.cls] || 0) + 1;
  }
  for (const [s, sets] of open) s.mainSet = sets.slice().sort((a, b) => (votes[held(s, b).cls] || 0) - (votes[held(s, a).cls] || 0) || a - b)[0];
  for (const s of stages) handsFrom(s);
}
// The classes of the hands of a stage and the lines of gear for them, from the items of its main set. The rules are those of gearFrom.
function handsFrom(s) {
  const at = (slot, n) => s.items.find((it) => it.slot === slot && (it.set || 1) === n), cls = (it) => (it && it.cls) || undefined, sets = SETS.map((n) => ({ n, m: at('weapon', n), o: at('offhand', n) })).filter((x) => x.m || x.o);
  if (!sets.length) return;
  const own = sets.find((x) => x.n === s.mainSet) || sets[0], rest = sets.filter((x) => x !== own), other = own.o ? own : rest.find((x) => x.o && (!x.m || !own.m || cls(x.m) === cls(own.m))), oh = other && other.o, said = Object.assign({}, s.gear);
  const first = sets.find((x) => x.m) || sets[0];
  if (own !== first) { // gearFrom has the lines of the first set
    delete said.weapon; delete said.offhand;
    if (own.m && !own.m.unique && own.m.lines.length) said.weapon = own.m.lines;
    if (oh && (oh.unique || oh.lines.length)) said.offhand = oh.unique ? ['U:' + oh.name] : oh.lines;
  }
  s.gear = said; s.mainClass = cls(own.m); s.offClass = cls(oh); s.moreMain = rest.map((x) => cls(x.m)).filter(Boolean);
  if (sets.length > 1) s.hands = [own].concat(rest).map((x) => [cls(x.m) || null, cls(x.o) || null]);
}

// The stages of the pages with their levels, in the order of play. typed: { stage key: level }. kept: a result of rangesOf(), the levels the guide had before its pages were
// read again. They stay when the names of the stages and their order are the same. A level in a name counts before them.
function stagesOf(pages, typedLevels, kept) {
  const all = [];
  // Stages such as "My character" are left out. They count when the pages have no other stage with gems.
  const usual = pages.some((p) => p.variants.some((v) => !skipped(v) && v.gems.length >= 2)), full = isFull(pages), start3 = full ? startOf : stageStart;
  for (const p of pages) {
    const titles = p.variants.map((v) => v.title);
    for (const [at, v] of p.variants.entries()) {
      if ((usual && skipped(v)) || v.gems.length < 2) continue;
      const before = titles.slice(0, at).filter((t) => t === v.title).length, key = p.url + '#' + v.title + (before ? '#' + (before + 1) : ''); // stages with one title: the second one has "#2"
      const typed = typedLevels[key] != null && Number.isFinite(+typedLevels[key]), start = typed ? { min: +typedLevels[key], fix: true } : v.level != null ? { min: v.level, fix: true } : start3(v.title, titles), sum = full ? v.points || pointsOf(v.tree) : 0;
      all.push({ ...v, end: null, ...start, key, page: p.url, typed, sum, ...(full ? { need: mostOf(sum), place: placeOf(v.title, titles) } : {}) });
    }
  }
  if (!all.length) throw new Error(NO_GEMS);
  if (!full) return assignLevels(all);
  const list = withPast(assignLevels(playOrder(all))), old = kept && list.length === kept.length && list.every((s, i) => s.title === kept[i][0] && !!s.older === !!kept[i][3]) ? kept : null;
  if (!old || !list.some((s, i) => s.min !== old[i][1] || s.max !== old[i][2])) return list;
  if (list.every((s, i) => !s.fix || s.min === old[i][1])) { list.forEach((s, i) => { s.min = old[i][1]; s.max = old[i][2]; }); return list; }
  const now = list.filter((s) => !s.older); // a level that was typed or stands in the name: the others make room for it
  for (const [i, s] of list.entries()) if (!s.fix) Object.assign(s, { min: old[i][1], fix: true });
  return withPast(assignLevels(now));
}
const isFull = (pages) => pages.every((p) => p.v >= 3);
// The levels of the stages without the typed ones, to store with the pages: [[name, first level, last level, 1 for an older version]].
const rangesOf = (pages, kept) => stagesOf(pages, {}, kept).map((s) => [s.title, s.min, s.max].concat(s.older ? 1 : []));

// Combines one or more imported pages into a build object. levelOverrides: { stageKey: minLevel }. kept: see stagesOf().
// Pages of version 3 have the order of play, the levels by passive points and the items of a stage. With a stored page of an older version among them the build is as before.
function buildFromPages(pages, { id, label, accent, gemData, levelOverrides, kept }) {
  const all = stagesOf(pages, levelOverrides || {}, kept), full = isFull(pages);
  const first = pages[0], who = pages.find((p) => p.className || p.ascendancy) || first, ascendancy = ascName(who.ascendancy), cls = classByName(who.className) || classOf(who.ascendancy);
  // Gem names as the data writes them. renamed: { name of the page: name of the data }, for the saved marks of the player.
  const gemNames = new Set(), renamed = {}, named = (n, support) => { const to = gemName(n, gemData || {}, support); if (to !== n) renamed[n] = to; return to; };
  for (const s of all) s.gems = s.gems.map(([g, sups, ...set]) => [named(g), sups.map((x) => named(x, true)), ...set]);
  if (full) for (const s of all) if (s.hosted) s.hosted = Object.fromEntries(Object.entries(s.hosted).map(([g, host]) => [named(g), named(host)]));
  for (const s of all) for (const [g, sups] of s.gems) for (const n of [g, ...sups]) gemNames.add(n);
  const attrs = { str: 0, dex: 0, int: 0 };
  for (const s of all) for (const k in attrs) attrs[k] = Math.max(attrs[k], +s.attrs[k] || 0);
  const { weights, dpsWeights, style } = makeWeights([...gemNames], gemData || {}, attrs, mainStyle(withSupports(all[all.length - 1]), gemData || {})); // the last stage has the main skills of the build
  const own = all.filter((s) => full && s.items);
  if (own.length) chooseSets(own, gemData || {}, first.name);
  const weaponClasses = {}; // item class -> its slot
  for (const s of all) {
    const main = itemClass(s.mainClass), off = itemClass(s.offClass);
    if (main) weaponClasses[main] = 'weapon';
    if (off && weaponClasses[off] !== 'weapon') weaponClasses[off] = off === 'Quivers' ? 'quiver' : 'offhand'; // the same class in both hands is a weapon
  }
  // The weapon of another weapon set has its own slot. A class that a stage has in the first set keeps its role.
  for (const s of all) for (const c of (s.moreMain || []).map(itemClass)) if (c && !weaponClasses[c]) weaponClasses[c] = 'weapon3';
  // hands: what the roles do not say. second: classes the guide has in both hands of the main set. otherSecond: the same for another set. otherOff: classes of
  // the off-hand of another set. Their role is 'weapon3'. A stored page of an older version has no hands: only second is known then.
  const second = new Set(), otherSecond = new Set(), otherOff = new Set();
  for (const s of all) {
    if (s.mainClass && s.mainClass === s.offClass && itemClass(s.offClass)) second.add(itemClass(s.offClass));
    for (const [m, o] of (s.hands || []).slice(1)) {
      const main = itemClass(m), off = itemClass(o);
      if (off && off === main) { if (weaponClasses[off] === 'weapon3') otherSecond.add(off); } else if (off && !weaponClasses[off]) { weaponClasses[off] = 'weapon3'; otherOff.add(off); }
    }
  }
  const hands = Object.fromEntries(Object.entries({ second, otherSecond, otherOff }).filter(([, v]) => v.size).map(([k, v]) => [k, [...v]]));
  // The classes of each stage: { weapon, offhand, weapon3 }, and weapon2 for a stage with two weapons of one class. A stage without one has the one of the stage before it, or of the first stage that has one.
  // An off-hand among the items of a stage counts for it also when its class is the main weapon of another stage.
  const offRole = (s) => { const off = itemClass(s.offClass); return !own.includes(s) ? weaponClasses[off] : !off || off === itemClass(s.mainClass) ? '' : off === 'Quivers' ? 'quiver' : 'offhand'; };
  const classes = all.map((s) => {
    const main = itemClass(s.mainClass), off = itemClass(s.offClass), more = (s.moreMain || []).map(itemClass).find((c) => (own.includes(s) ? c !== main : weaponClasses[c] === 'weapon3')), out = {};
    if (main) out.weapon = main;
    if (offRole(s) === 'offhand') out.offhand = off;
    if (more) out.weapon3 = more;
    if (main && off === main) out.weapon2 = main;
    return out;
  });
  // The items of the stage fill the place: a second weapon or a quiver in the off-hand, a weapon of the main class in another set.
  const filled = (s, k, c) => (k === 'offhand' ? !!itemClass(s.offClass) : k === 'weapon3' && ((s.moreMain || []).length > 0 || c === itemClass(s.mainClass)));
  // A weapon for both hands without an off-hand among the items: the stage has the off-hand of a stage with the same weapon, the nearest one before it, else the first one. Without such a stage it has none.
  const said = classes.map((c) => ({ ...c })), both = (i) => own.includes(all[i]) && BOTH_HANDS.has(said[i].weapon);
  const beside = (i) => { const l = said.map((c, j) => ({ j, ...c })).filter((c) => c.offhand && c.weapon === said[i].weapon); return (l.filter((c) => c.j < i).pop() || l[0] || {}).offhand; };
  for (const k of ['weapon', 'offhand', 'weapon3']) {
    let last = (classes.find((c) => c[k]) || {})[k];
    classes.forEach((c, i) => {
      if (c[k]) { last = c[k]; return; }
      const from = k === 'offhand' && both(i) ? beside(i) : last;
      if (from && !(own.includes(all[i]) && filled(all[i], k, from))) c[k] = from;
    });
  }
  // The lines of the off-hand go to its slot. The off-hand of a melee build has none: it is judged by its block, its Armour and its own lines (gearPlan.js).
  const gearOf = (s) => { const { offhand, ...gear } = s.gear, role = offRole(s); return offhand && (role === 'quiver' || (role === 'offhand' && style !== 'melee')) ? Object.assign(gear, { [role]: offhand }) : gear; };
  const seen = new Set(), quests = pages.flatMap((p) => p.quests).filter(([, area, name]) => { const q = area + '|' + name; return !seen.has(q) && !!seen.add(q); }); // a quest of two pages counts once
  return {
    id, label, accent,
    className: cls || 'Unknown', ascendancy: ascendancy || '', ...(Object.keys(renamed).length ? { renamed } : {}),
    title: first.name.replace(/^\[[^\]]*\]\s*/, ''), author: '', url: first.url, urls: pages.map((p) => p.url), classMatch: matchText(cls, ascendancy),
    style, weaponClasses, ...(Object.keys(hands).length ? { hands } : {}), weights, dpsWeights,
    uniques: [...new Set(all.flatMap((s) => s.uniques))], vendor: pages.flatMap((p) => p.vendor).slice(0, 4),
    quests,
    tips: [],
    phases: all.map((s, i) => ({
      key: s.key, name: s.title.replace(/^lvl\b/i, 'Lvl'), min: s.min, max: s.max, guessed: !s.typed && s.level == null, attrs: s.attrs, note: s.note,
      gems: s.gems, passives: s.passives, ascendancy: s.ascendancy, gear: gearOf(s), classes: classes[i], tree: s.tree.main.length ? s.tree : null,
      ...(s.older ? { older: true } : {}),
      ...(full ? Object.assign({ order: i + 1 }, ...FORM.filter((k) => s[k] && (k !== 'mainSet' || s[k] > 1)).map((k) => ({ [k]: s[k] }))) : {})
    }))
  };
}

// A build with one stage and no content, for a player whose guide is not stored. cls: 'Duelist / Knight', or '' when it is not known.
function emptyBuild({ id, label, accent, title, cls, urls }) {
  const [className, ascendancy] = String(cls || '').split(' / '), attrs = { str: 0, dex: 0, int: 0 }, known = className && className !== 'Unknown';
  return Object.assign({
    id, label, accent, title, missing: true, className: known ? className : 'Unknown', ascendancy: (known && ascendancy) || '', author: '', url: (urls || [])[0] || '', urls: urls || [],
    classMatch: known ? matchText(className, ascendancy) : '',
    weaponClasses: {}, uniques: [], vendor: [], quests: [], tips: [],
    phases: [{ key: '', name: 'No guide', min: 1, max: 100, guessed: false, attrs, note: '', gems: [], passives: [], ascendancy: [], gear: {}, tree: null }]
  }, makeWeights([], {}, attrs));
}

module.exports = {
  list, PAGE_V, FORM, supportsOf, itemsAt, gemsFrom, treeFrom, namesFrom, formOf, levelFor, NO_DATA, NO_PAGE, NO_GEMS, cleanLink, linkHint, hasData, lossOf, usable, importPage, buildFromPages, emptyBuild,
  guessRange, assignLevels, rangesOf, mainStyle, extractState, findDoc, parseVariant, vendorStrings, ITEM_CLASS, ACT_START
};
