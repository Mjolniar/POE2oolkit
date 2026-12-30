'use strict';
// The item under the pointer in the currency exchange of the game. The game makes no copy there, so the name is read from a picture.
// The window has cells: an icon with the name beside it, in one or two lines. The two items of an order have the same cells.
// Every size is for a screen height of 1080 and grows with the height (unit).
const { norm } = require('./runeshape');

const ICON = 46;            // from the left edge of a cell to its name
const NAME = 172;           // from the start of the name to the right edge of the cell
const HALF = 22;            // half the height of a cell
const SAME_ROW = 7;         // words whose middles are nearer than this stand in one line
const SAME_LINE = 12;       // the same for words the text recognition puts in one line: it can give a word a wrong height
const WORD_GAP = 20;        // a wider gap is the start of another cell
const TWO = [11, 26];       // the distance of the two lines of a name
const AREA = { x: 240, y: 50 }; // the part of the picture around the pointer that holds its whole cell
const TIMES = [2, 3];       // the part is enlarged by the first, and by the second when no name was found

// The corners of the part to read. at: the pointer in the picture.
const areaOf = (at, unit) => ({ left: at.x - AREA.x * unit, top: at.y - AREA.y * unit, right: at.x + AREA.x * unit, bottom: at.y + AREA.y * unit });

function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const numbers = (s) => s.split(' ').filter((t) => /^\d+$/.test(t)).join(',');
// A figure inside a word is a letter that was read wrong.
const letters = (s) => s.split(' ').map((t) => (/^\d+$/.test(t) ? t : t.replace(/1/g, 'l').replace(/0/g, 'o').replace(/5/g, 's'))).join(' ');
// The entry of the price table for a text: { name, off }, off: wrong letters. null when none is near or two are as near. A level has to be right.
function matchName(text, table) {
  const key = letters(norm(text)), hit = table.byKey.get(key);
  if (hit) return { name: hit.name, off: 0 };
  const limit = Math.floor(key.length * 0.15);
  if (key.length < 6 || !limit) return null;
  let best = null, next = Infinity;
  for (const { key: k, entry } of table.list) {
    const off = distance(key, k, limit + 1);
    if (off > limit + 1 || numbers(k) !== numbers(key)) continue;
    if (!best || off < best.off) { if (best && best.name !== entry.name) next = best.off; best = { name: entry.name, off }; } else if (entry.name !== best.name) next = Math.min(next, off);
  }
  return best && best.off <= limit && next > best.off + 1 ? best : null;
}

// The parts of the lines: words with no wide gap between them. A tier mark of the icon ("II") can stand before a name: up to two words at the
// start are left out as a second reading. mark: they are longer than a tier mark, so this reading counts only beside the other line of its name.
function partsOf(words, unit) {
  const rows = [], out = [];
  for (const w of words.map((x) => Object.assign({ mid: x.y + x.h / 2 }, x)).sort((a, b) => a.mid - b.mid)) {
    const row = rows.find((r) => Math.abs(r.mid - w.mid) < SAME_ROW * unit || (Math.abs(r.mid - w.mid) < SAME_LINE * unit && r.words.some((o) => o.line === w.line)));
    if (row) row.words.push(w); else rows.push({ mid: w.mid, words: [w] });
  }
  // The middle of a part is the one of its own words: the row can hold words of the next cell at another height.
  const middle = (list) => { const m = list.map((w) => w.mid).sort((a, b) => a - b); return (m[(m.length - 1) >> 1] + m[m.length >> 1]) / 2; };
  for (const { words: list } of rows) {
    list.sort((a, b) => a.x - b.x);
    let part = [];
    const end = () => {
      for (let n = 0; n < part.length && n <= 2; n++) out.push({ x: part[n].x, mid: middle(part.slice(n)), text: part.slice(n).map((w) => w.text).join(' '), cut: n, mark: part.slice(0, n).some((w) => w.text.length > 3) });
      part = [];
    };
    for (const w of list) { const last = part[part.length - 1]; if (last && w.x - (last.x + last.w) > WORD_GAP * unit) end(); part.push(w); }
    end();
  }
  return out;
}

// words: screenRead.parseBoxes of the part. at: the pointer in it. unit: its pixels for one pixel at a height of 1080. table: runeshape.loadTable.
// { name } of the price table, { text } for a name that is in no list, or null with no text in the cell.
function itemAt(words, at, unit, table) {
  const parts = partsOf(words, unit), inCell = (x, mid) => at.x >= x - ICON * unit && at.x <= x + NAME * unit && Math.abs(at.y - mid) <= HALF * unit, found = [];
  for (const a of parts) {
    for (const b of parts) if (!(a.mark && b.mark) && Math.abs(a.x - b.x) <= (a.mark || b.mark ? 4 : 8) * unit && b.mid - a.mid >= TWO[0] * unit && b.mid - a.mid <= TWO[1] * unit && inCell(Math.min(a.x, b.x), (a.mid + b.mid) / 2)) found.push({ text: a.text + ' ' + b.text, lines: 2, cut: a.cut + b.cut, mark: a.mark || b.mark, far: Math.abs(at.y - (a.mid + b.mid) / 2) });
    if (!a.mark && inCell(a.x, a.mid)) found.push({ text: a.text, lines: 1, cut: a.cut, mark: false, far: Math.abs(at.y - a.mid) });
  }
  if (!found.length) return null;
  // A reading without a longer word comes last: a wrong letter in "Greater" would give the item without it.
  const hits = found.map((f) => Object.assign(f, { hit: matchName(f.text, table) })).filter((f) => f.hit).sort((a, b) => b.lines - a.lines || a.mark - b.mark || a.hit.off - b.hit.off || a.cut - b.cut || a.far - b.far);
  if (hits.length) return { name: hits[0].hit.name };
  return { text: found.sort((a, b) => b.lines - a.lines || a.cut - b.cut || a.far - b.far)[0].text };
}

// The item text of a name, as the price check reads it. The last line tells it where the item was read (EXCHANGE_TEXT in src/priceCheck.js).
const itemText = (name) => 'Item Class: Stackable Currency\nRarity: Currency\n' + name + '\n--------\nRead in the currency exchange\n';

module.exports = { areaOf, itemAt, matchName, itemText, TIMES };
