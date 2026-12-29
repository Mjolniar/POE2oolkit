'use strict';
// Takes figures out of the text that ocr.ps1 found in a picture of the screen. Three screens are known: the character panel, the passive tree
// with its free points, and the list of quests. One press of the scan key makes one picture.
// A figure that is not readable is left out of the result.

const linesOf = (text) => String(text || '').split(/\r?\n/);
const RESISTS = ['fire', 'cold', 'lightning', 'chaos']; // their order in the panel, from left to right

// ---------- words with their places ----------
// Input: the output of ocr.ps1 with -Boxes. Each line of it is one word: place and size, number of the text line, the word, with tabs between them.
const BOX = /^(-?\d+),(-?\d+),(\d+),(\d+)\t(\d+)\t(.*)$/;
function parseBoxes(out) {
  const words = [];
  for (const m of linesOf(out).map((l) => BOX.exec(l))) {
    if (!m) continue;
    const [x, y, w, h, line] = m.slice(1, 6).map(Number);
    words.push({ x, y, w, h, line, text: m[6].trim() });
  }
  return words;
}

// The four resistances stand in one row of the panel, in the order of RESISTS. The caller gives the words of an enlarged picture of that row.
// null with fewer than three figures.
function readResistWords(words) {
  const row = [], figures = [];
  for (const { text } of words.slice().sort((a, b) => a.x - b.x)) {
    const t = text.replace(/\s/g, '').replace(/[oO]/g, '0').replace(/[lI|]/g, '1'); // letters that stand for digits
    if (text === '%' && /^-?\d{1,3}$/.test(row[row.length - 1] || '')) row[row.length - 1] += t; // the sign was read as a word of its own
    else row.push(t);
  }
  for (const t of row) {
    const m = t.match(/^(-?\d{1,3})%$/) || t.match(/^(-?\d{1,2})9[56]$/); // "%" sometimes reads as 96
    if (m) figures.push(Number(m[1]));
  }
  if (figures.length < 3) return null;
  const res = {};
  figures.slice(0, RESISTS.length).forEach((n, k) => { res[RESISTS[k]] = n; });
  return res;
}

// ---------- character panel (C) ----------
// "Fire Resistance 30%" style lines. Item tooltips put the number first ("+12% to Fire Resistance"), so a label counts
// with no digit and no plus sign before it, and its number stands after it on the same line. The label is near the start of its line.
// A figure of the screen: "2,460", "2460" or "141". No part of a longer number and no half of a pair such as 2,460/2,460.
const FIG = '(\\d{1,2},\\d{3}|\\d{1,5})(?![\\d,]|\\s*/)';
const figureOf = (t) => Number(t.replace(',', ''));
const FIGURE_LINE = new RegExp('^(-?)' + FIG + '$');
const figureIn = (l) => { const m = FIGURE_LINE.exec(l || ''); return m ? Number(m[1] + figureOf(m[2])) : null; }; // the number of a line that holds nothing else
const CIRCLE = /^(?:(\d{1,4})\s+)?(str|dex|int)$/i;
// before: the most characters between the line start and the label. gap: what can stand between the label and the number.
const afterLabel = (before, label, gap, value) => new RegExp('(?:^|\\n)[^\\d+\\n]{0,' + before + '}' + label + gap + value, 'i');
const RES_RE = RESISTS.map((k) => [k, afterLabel(12, k + ' Resistance', '[^\\d\\n-]{0,14}', '(-?\\d{1,3})\\s*%')]);
const ATTR_RE = [['str', 'Strength'], ['dex', 'Dexterity'], ['int', 'Intelligence']].map(([k, label]) => [k, afterLabel(6, label, '[^\\d\\n]{0,8}', FIG)]);
const POOLS = [['life', 'Life'], ['spirit', 'Spirit'], ['es', 'Energy Shield'], ['mana', 'Mana']].map(([k, label]) => [k, label.toLowerCase(), afterLabel(10, '(?:Maximum )?' + label, '[^\\d\\n]{0,8}', FIG)]);

// res: the figures of the zoomed strip (readResistWords). They count before those of the text.
// Result: { res, attrs, life, spirit, es, mana } with what was read, or null when the text shows no panel: fewer than two
// resistances, fewer than two attributes and no Life in the controller layout.
function readCharSheet(text, res) {
  const all = String(text || ''), rows = linesOf(all).map((l) => l.trim());
  const pick = (list, of) => { const o = {}; for (const [k, re] of list) { const m = re.exec(all); if (m) o[k] = of(m[1]); } return o; };
  // With a controller the panel has large labels. The figure is then on the line after its label.
  const big = (label) => { const at = rows.findIndex((l) => l.toLowerCase() === label); return at < 0 ? null : figureIn(rows[at + 1]); };

  const resists = Object.assign(pick(RES_RE, Number), res), attrs = pick(ATTR_RE, figureOf), out = {};
  // Attribute circles of that layout: the number, then Str, Dex or Int on the same line or the next one.
  rows.forEach((l, i) => {
    const m = CIRCLE.exec(l), n = m && (m[1] || figureIn(rows[i - 1]));
    if (m && n != null && attrs[m[2].toLowerCase()] == null) attrs[m[2].toLowerCase()] = Number(n);
  });
  if (Object.keys(resists).length >= 2) out.res = resists;
  if (Object.keys(attrs).length >= 2) out.attrs = attrs;
  if (!out.res && !out.attrs && !big('life')) return null;
  for (const [k, label, re] of POOLS) {
    const large = big(label), m = re.exec(all), small = m ? figureOf(m[1]) : null;
    if (large || (large === 0 && k !== 'life')) out[k] = large;
    else if (small || (small === 0 && k === 'spirit')) out[k] = small; // a 0 with the other labels is a number of another part of the screen
  }
  return out;
}

// ---------- Life, Mana and Spirit over the globes ----------
// The game screen shows them as pairs: "2,460/2,460", now and maximum, with the labels Life, Shield, Ward, Mana and Spirit. The
// labels can stand together before their figures. o.level: the character level, for the lowest figure that can be one.
// Result: { life, mana, spirit }, each { now, max } or null. A figure the text does not show in full is null.
//   Repaired: a space or a quote in a number, and a slash read as 1 when both halves are the same ("7271727" is 727/727).
//   Left out: a pair with more now than at most, a single number ("Mana 758"), and a maximum a character of the level cannot have.
const LABELS = [[/^(?:[a-z]?[lt1]?ife)$/, 'life'], [/^e?man[am]$/, 'mana'], [/^spirit[a-z]{0,2}$/, 'spirit'], [/^shield$/, 'shield'], [/^ward$/, 'ward']];
function pairOf(s) {
  const t = s.replace(/^[^\d]+|[^\d]+$/g, '');
  if (!/^[\d ,.'/]+$/.test(t)) return null;
  const parts = t.split('/').map((x) => x.replace(/[ ,.']/g, ''));
  if (parts.length === 1) { const m = parts[0].match(/^(\d{2,5})1\1$/); return m ? { now: +m[1], max: +m[1] } : null; }
  if (parts.length !== 2 || !parts.every((x) => /^\d{1,5}$/.test(x))) return null;
  return +parts[0] <= +parts[1] ? { now: +parts[0], max: +parts[1] } : null;
}
function readHud(text, o) {
  const level = (o && o.level) || 1, least = { life: 16 + 12 * level, mana: 30 + 4 * level, spirit: 1 }, most = { life: 99999, mana: 99999, spirit: 400 };
  const out = { life: null, mana: null, spirit: null }, twice = new Set();
  const fits = (k, p) => p.max >= least[k] && p.max <= most[k];
  const put = (k, p) => { if (!out[k]) out[k] = p; else if (out[k].max !== p.max) twice.add(k); };
  const lines = linesOf(text), open = []; // open: labels whose figures did not come yet
  const label = (l) => { const w = l.replace(/[^A-Za-z]/g, '').toLowerCase(), hit = w && LABELS.find(([re]) => re.test(w)); return hit ? hit[1] : ''; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], k = label(l), p = /\d/.test(l) ? pairOf(l) : null;
    if (k) { const at = open.indexOf(k); if (at >= 0) open.splice(at, 1); if (p && k in out) { if (fits(k, p)) put(k, p); } else if (!/\d/.test(l)) open.push(k); continue; } // a figure on the line of the label that does not read: no other figure takes its place
    if (!p) continue;
    const at = open.findIndex((x) => x in out && fits(x, p));
    if (at >= 0) { put(open[at], p); open.splice(at, 1); continue; }
    // The label is missing: the figure before "Shield" is Life, the one before "Spirit" is Mana.
    const next = label(lines[i + 1] || ''), by = next === 'shield' ? 'life' : next === 'spirit' ? 'mana' : '';
    if (by && fits(by, p)) put(by, p);
  }
  for (const k of twice) out[k] = null; // two figures for one label: which one is right is not known
  return out;
}

// ---------- passive tree and quest list ----------
// The free points of the passive tree. The number can stand before the words or after them.
// Result: { unspent, weapon }. weapon: the points of the weapon sets, null when they are not shown.
const POINTS_LEFT = /(\d{1,3})\s+(?:Passive\s+)?(?:Skill\s+)?Points?\s+(?:Left|Remaining|Available|to\s+spend)/i;
const POINTS_ARE = /Passive (?:Skill )?Points?(?: Left| Remaining| Available)?[^\d\n]{0,6}(\d{1,3})\b/i;
const WEAPON_LEFT = /(\d{1,3})\s+Weapon Set (?:Passive )?(?:Skill )?Points?/i;
const WEAPON_ARE = /Weapon Set (?:Passive )?(?:Skill )?Points?[^\d\n]{0,6}(\d{1,3})\b/i;
function readPassivePoints(text) {
  const first = (...forms) => { for (const re of forms) { const m = re.exec(String(text || '')); if (m) return Number(m[1]); } return null; };
  const unspent = first(POINTS_LEFT, POINTS_ARE);
  return unspent == null ? null : { unspent, weapon: first(WEAPON_LEFT, WEAPON_ARE) };
}

// The quests that are done: the line with the name or the area of the quest has a word of DONE.
// The game breaks long lines: the word can stand on the next line. quests: [{ key, name, area }]. Result: the keys.
const DONE = /\b(?:completed?|finished|done)\b/i;
function readQuests(text, quests) {
  const lines = linesOf(text).map((l) => l.toLowerCase());
  const said = lines.filter((l, i) => DONE.test(l + '\n' + (lines[i + 1] || '')));
  const named = (q) => [q.name, q.area].some((n) => n && said.some((l) => l.includes(String(n).toLowerCase())));
  return (quests || []).filter(named).map((q) => q.key);
}

module.exports = { parseBoxes, readResistWords, readCharSheet, readHud, readPassivePoints, readQuests };
