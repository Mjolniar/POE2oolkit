'use strict';
// Looks for gem names in text that was read from a picture: the skills window or the tooltip of a gem.
// Letters can be read wrong, so a longer word may differ in one or two of them. The numeral of a tier has to be the same.

const NUMERALS = new Set(['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']);

// Lower case words with one space between them. The sign | stays: it can be a numeral.
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9|]+/g, ' ').trim();

// OCR often reads "I" as l, 1 or |. A short token made only of those is a roman numeral. A v can stand before them.
function fixToken(t) {
  const m = /^(v?)([il1|]{1,3})$/.exec(t);
  return m ? m[1] + 'i'.repeat(m[2].length) : t;
}

// True when one word becomes the other with at most this many letters changed, added or left out.
function near(a, b, most) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i >= Math.min(a.length, b.length)) return Math.max(a.length, b.length) - i <= most;
  if (most < 1) return false;
  const a1 = a.slice(i + 1), b1 = b.slice(i + 1);
  return near(a1, b1, most - 1) || near(a1, b.slice(i), most - 1) || near(a.slice(i), b1, most - 1);
}
// Letters of a word of a name that can be wrong: none up to 3 letters, one up to 6, two above.
const slack = (word) => (NUMERALS.has(word) || word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

// The words of a name stand in a row of words from a place on.
function standsAt(row, at, name) {
  if (at + name.length > row.length || !name.every((w, k) => near(w, row[at + k], slack(w)))) return false;
  // The text "Rage II" is not a hit for "Rage" or "Rage I": after a name without a numeral no numeral may stand.
  return NUMERALS.has(name[name.length - 1]) || !NUMERALS.has(row[at + name.length]);
}

// Returns the names (from the given list) that appear in the text. A name stands on one line.
function findGems(text, names) {
  const rows = String(text || '').split(/\r?\n/).map((l) => norm(l).split(' ').map(fixToken));
  return [...names].filter((n) => {
    const words = norm(n).split(' ');
    return words[0] !== '' && rows.some((row) => row.some((_, at) => standsAt(row, at, words)));
  });
}

module.exports = { findGems, norm, fixToken };
