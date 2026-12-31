'use strict';
// Reads the support gems in the sockets of the skills panel from a picture of the screen. The panel shows them as pictures without names, so each
// one is compared with the pictures of the support gems (data/gem-pictures.json). Measured on one picture of 1280 x 720, 2026-12-31. All sizes follow
// the height of the screen.
//   load(file)                               the pictures
//   rowsIn(bitmap, width, height, left)      the rows of sockets: [{ y, sockets: [{ x, y, filled, hue }] }]. left: the x of the first socket
//     bitmap  four bytes for each point: blue, green, red, one more (NativeImage.toBitmap)
//   leftOf(words, height)                    the x of the first socket from the label of the panel, null without the label
//   namesOf(rows, words, height)             the lines of text over each row, the name of the skill first
//   judge(bitmap, width, height, row, names, pics)  { on, off, open, other } for the supports a guide has for this skill:
//     on      they are in a socket. off: they are in none. open: the picture does not decide it
//     other   one entry for each socket with another support: its names, [] when no picture fits well
// Tiers of a support have the same picture: they count as one support here.
const fs = require('fs'), zlib = require('zlib');

const BASE = 720;            // the height of the measured picture. The numbers below are points of it
const FIRST = 142.5, PITCH = 53.5, MOST = 5, LABEL_X = 222; // the first socket, the way to the next one, the places in a row, the middle of the label
const RING = 13.2, OUT = 17, EDGE = 10, BRIGHT = 55, DARK = 45, STEP = 20; // the bright ring of an open socket, the dark ground outside it and the darker edge inside it
const INNER = 9.5, FULL = 32;                               // the part inside the ring. Brighter than this on average: a gem is in it. Measured: 14 without, 72 to 124 with one
const N = 18;                                               // points for the side of the compared part
const HUE = 55;                                             // the most two colours can differ, in degrees
const APART = 0.08;                                         // two supports closer than this are not told apart
const CLEAR = 0.7;                                          // another picture fits this well: it can take the place of the one of the guide
// How much better it has to fit. A weak picture of the screen fits many a little, a clear one fits its own nearly in full.
const beats = (best) => (best < CLEAR ? Infinity : best <= 0.8 ? 0.4 : best >= 0.9 ? 0.12 : 0.4 - (best - 0.8) * 2.8);
const LEAST = 0.3;                                          // a fit below this decides nothing
const SIZES = [8.5, 9, 9.5, 10, 11, 12], MOVES = [-0.5, 0, 0.5], DOWN = [-0.5, 0, 0.5, 1, 1.5]; // where the picture can lie in the socket

const SPOTS = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) / N * 2 - 1, y = (j + 0.5) / N * 2 - 1; if (Math.hypot(x, y) < 0.95) SPOTS.push([x, y]); }

function load(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8')), all = zlib.inflateSync(Buffer.from(j.data, 'base64')), size = j.size * j.size;
  return { asOf: j.asOf, side: j.size, pics: j.pics.map(([names, hue], i) => ({ names, hue, grey: all.subarray(i * size, (i + 1) * size) })) };
}

const lum = (b, p) => 0.1 * b[p] + 0.6 * b[p + 1] + 0.3 * b[p + 2];
// The mean brightness of a ring around a point, and the part of it that is over a limit.
function ring(b, W, H, x, y, r, over) {
  let sum = 0, n = 0;
  for (let k = 0; k < 32; k++) {
    const a = k * Math.PI / 16, i = Math.round(x + Math.cos(a) * r), j = Math.round(y + Math.sin(a) * r);
    if (i < 0 || j < 0 || i >= W || j >= H) return { mean: 0, part: 0 };
    const v = lum(b, (j * W + i) * 4);
    sum += v; if (v > over) n++;
  }
  return { mean: sum / 32, part: n / 32 };
}
// How clear an open socket is around a point, 0 for none.
function isOpen(b, W, H, x, y, u) {
  const on = ring(b, W, H, x, y, RING * u, 40);
  if (on.mean <= BRIGHT || on.part <= 0.85) return 0;
  const off = ring(b, W, H, x, y, OUT * u, 60), edge = ring(b, W, H, x, y, EDGE * u, 60);
  return off.mean < DARK && off.part < 0.3 && on.mean - edge.mean > STEP ? on.mean - off.mean : 0;
}

// The colour of the inside of a socket as a hue in degrees, strong colours first. light: its mean brightness.
function inside(b, W, H, x, y, r) {
  let red = 0, green = 0, blue = 0, weight = 0, light = 0, n = 0;
  for (let j = Math.max(0, Math.ceil(y - r)); j <= y + r && j < H; j++) for (let i = Math.max(0, Math.ceil(x - r)); i <= x + r && i < W; i++) {
    if ((i - x) ** 2 + (j - y) ** 2 > r * r) continue;
    const p = (j * W + i) * 4, w = Math.max(b[p], b[p + 1], b[p + 2]) - Math.min(b[p], b[p + 1], b[p + 2]) + 0.001;
    blue += b[p] * w; green += b[p + 1] * w; red += b[p + 2] * w; weight += w; light += (b[p] + b[p + 1] + b[p + 2]) / 3; n++;
  }
  const v = [red / weight, green / weight, blue / weight], top = Math.max(...v), d = top - Math.min(...v) || 1;
  const hue = 60 * (top === v[0] ? (v[1] - v[2]) / d : top === v[1] ? 2 + (v[2] - v[0]) / d : 4 + (v[0] - v[1]) / d);
  return { hue: (hue + 360) % 360, light: n ? light / n : 0 };
}

function rowsIn(b, W, H, left) {
  const u = H / BASE, x0 = left == null ? FIRST * u : left, found = [];
  let best = null;
  for (let y = Math.round(90 * u); y < 620 * u; y++) {
    let top = null;
    for (let dx = -4 * u; dx <= 4 * u; dx += Math.max(1, u / 2)) { const s = isOpen(b, W, H, x0 + dx, y, u); if (s && (!top || s > top.s)) top = { s, x: x0 + dx, y }; }
    if (top && (!best || top.s > best.s)) best = top;
    if (best && (!top || y - best.y > 8 * u)) { if (!found.length || best.y - found[found.length - 1].y > 40 * u) found.push(best); best = null; }
  }
  if (best && (!found.length || best.y - found[found.length - 1].y > 40 * u)) found.push(best);
  // The middle of the ring: the mean of the places that pass.
  for (const f of found) {
    let n = 0, sx = 0, sy = 0;
    for (let dy = -3 * u; dy <= 3 * u; dy += u / 2) for (let dx = -3 * u; dx <= 3 * u; dx += u / 2) { const s = isOpen(b, W, H, f.x + dx, f.y + dy, u); if (s) { n += s; sx += s * (f.x + dx); sy += s * (f.y + dy); } }
    if (n) { f.x = sx / n; f.y = sy / n; }
  }
  return found.map((f) => {
    const sockets = [];
    for (let k = 0; k < MOST; k++) {
      const x = f.x + k * PITCH * u;
      if (k && ![-1.5, 0, 1.5].some((dx) => isOpen(b, W, H, x + dx * u, f.y, u))) break; // the places after it are closed
      const c = inside(b, W, H, x, f.y, INNER * u);
      sockets.push({ x, y: f.y, filled: c.light > FULL, hue: c.hue });
    }
    return { y: f.y, sockets };
  });
}

function leftOf(words, H) {
  const at = words.findIndex((w, i) => /^support$/i.test(w.text) && /^gem$/i.test((words[i + 1] || {}).text) && /^cap/i.test((words[i + 2] || {}).text));
  if (at < 0) return null;
  const a = words[at], z = words[at + 2];
  return (a.x + z.x + z.w) / 2 + (FIRST - LABEL_X) * H / BASE;
}
function namesOf(rows, words, H, left) {
  const u = H / BASE, x0 = left - 42 * u, x1 = left + 95 * u;
  return rows.map((r, k) => {
    const from = k ? rows[k - 1].y + 25 * u : r.y - 85 * u, lines = [];
    for (const w of words) {
      const y = w.y + w.h / 2;
      if (w.x < x0 || w.x + w.w / 2 > x1 || y < from || y > r.y - 22 * u) continue;
      const l = lines.find((e) => Math.abs(e.y - y) < 8 * u);
      if (l) l.words.push(w); else lines.push({ y, words: [w] });
    }
    return lines.sort((p, q) => p.y - q.y).map((l) => l.words.sort((p, q) => p.x - q.x).map((w) => w.text).join(' '));
  });
}

// N by N brightness values without their mean, at length 1.
function level(v) { let m = 0, s = 0; for (const x of v) m += x; m /= v.length; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; }
function patch(b, W, H, x, y, u) {
  const v = new Float32Array(SPOTS.length), r = INNER * u, half = Math.max(0, Math.round(r / N - 0.5));
  SPOTS.forEach(([dx, dy], k) => {
    const cx = Math.round(x + dx * r), cy = Math.round(y + dy * r);
    let s = 0, n = 0;
    for (let j = cy - half; j <= cy + half; j++) for (let i = cx - half; i <= cx + half; i++) if (i >= 0 && j >= 0 && i < W && j < H) { s += lum(b, (j * W + i) * 4); n++; }
    v[k] = n ? s / n : 0;
  });
  return level(v);
}
// A picture as it would lie in the socket: size is its radius, mx and my its way from the middle.
function laid(pic, side, size, mx, my, out) {
  const g = pic.grey, by = side / 2 / size, mid = side / 2 - 0.5;
  for (let k = 0; k < SPOTS.length; k++) {
    const x = Math.max(0, Math.min(side - 1.001, mid + (SPOTS[k][0] * INNER - mx) * by)), y = Math.max(0, Math.min(side - 1.001, mid + (SPOTS[k][1] * INNER - my) * by)), i = x | 0, j = y | 0, p = j * side + i, fx = x - i, fy = y - j;
    out[k] = (g[p] * (1 - fx) + g[p + 1] * fx) * (1 - fy) + (g[p + side] * (1 - fx) + g[p + side + 1] * fx) * fy;
  }
  return level(out);
}
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
// How well each picture fits each patch: [patch][picture], -1 for another colour.
function scores(patches, hues, pics, side) {
  const out = patches.map(() => new Float32Array(pics.length).fill(-1)), t = new Float32Array(SPOTS.length);
  pics.forEach((pic, i) => {
    const near = hues.map((h) => hueGap(h, pic.hue) <= HUE);
    if (!near.includes(true)) return;
    for (const size of SIZES) for (const mx of MOVES) for (const my of DOWN) {
      laid(pic, side, size, mx, my, t);
      patches.forEach((p, k) => { if (!near[k]) return; let c = 0; for (let q = 0; q < t.length; q++) c += p[q] * t[q]; if (c > out[k][i]) out[k][i] = c; });
    }
  });
  return out;
}

function judge(b, W, H, row, names, set) {
  const u = H / BASE, full = row.sockets.filter((s) => s.filled), at = (n) => set.pics.findIndex((p) => p.names.includes(n));
  const known = names.filter((n) => at(n) >= 0), arts = [...new Set(known.map(at))], out = { on: [], off: [], open: names.filter((n) => at(n) < 0), other: [] };
  const say = (list, art) => list.push(...known.filter((n) => at(n) === art));
  if (!full.length) { arts.forEach((a) => say(out.off, a)); return out; }
  const S = scores(full.map((s) => patch(b, W, H, s.x, s.y, u)), full.map((s) => s.hue), set.pics, set.side), best = S.map((r) => Math.max(...r));
  // The supports of the guide go to the sockets of their colour, the best fit first.
  const fits = arts.flatMap((a) => full.map((_, k) => ({ a, k, s: S[k][a] }))).filter((x) => x.s > 0 && best[x.k] - x.s <= beats(best[x.k])).sort((x, y) => y.s - x.s), taken = new Map(), placed = new Map();
  for (const x of fits) if (!taken.has(x.k) && !placed.has(x.a)) { taken.set(x.k, x); placed.set(x.a, x); }
  for (const a of arts) {
    const mine = placed.get(a), rival = (k, s, not) => fits.some((x) => x.k === k && x.a !== not && !placed.has(x.a) && s - x.s < APART);
    if (mine) say(mine.s < LEAST || rival(mine.k, mine.s, a) ? out.open : out.on, a);
    else say(fits.some((x) => x.a === a && taken.get(x.k).s - x.s < APART) ? out.open : out.off, a);
  }
  full.forEach((_, k) => {
    if (taken.has(k)) return;
    const order = [...S[k].keys()].sort((x, y) => S[k][y] - S[k][x]);
    out.other.push(S[k][order[0]] >= CLEAR && S[k][order[0]] - S[k][order[1]] >= APART ? set.pics[order[0]].names : []);
  });
  return out;
}

// The skill of a row from its lines of text: the first line, or two lines together, with a name of the list. find: gemScan.findGems.
function skillOf(lines, skills, find) {
  for (let k = 0; k < lines.length; k++) {
    const hit = find(lines[k] + (lines[k + 1] ? ' ' + lines[k + 1] : ''), skills).concat(find(lines[k], skills)).sort((a, b) => b.length - a.length)[0];
    if (hit) return hit;
  }
  return '';
}
// Every row with a skill of the guide: [{ skill, used, on, off, open, other }]. supports: { skill: [names] }. A skill with two rows counts once: a
// support in one of them is in a socket. unread: the number of rows without a skill of the list all.
function read(b, W, H, words, set, supports, all, find) {
  const left = leftOf(words, H), rows = rowsIn(b, W, H, left), lines = namesOf(rows, words, H, left == null ? FIRST * H / BASE : left), out = new Map();
  let unread = 0;
  rows.forEach((r, k) => {
    const skill = skillOf(lines[k], all, find);
    if (!skill) { unread++; return; }
    if (!supports[skill]) return;
    const j = Object.assign({ skill, used: r.sockets.filter((s) => s.filled).length }, judge(b, W, H, r, supports[skill], set)), was = out.get(skill);
    if (!was) { out.set(skill, j); return; }
    const on = [...new Set(was.on.concat(j.on))], open = [...new Set(was.open.concat(j.open))].filter((n) => !on.includes(n));
    out.set(skill, { skill, used: was.used + j.used, on, open, off: was.off.filter((n) => !on.includes(n) && !open.includes(n)), other: was.other.concat(j.other) });
  });
  return { rows: [...out.values()], unread, found: rows.length };
}

module.exports = { load, rowsIn, leftOf, namesOf, skillOf, read, judge, patch, scores, BASE, FIRST, PITCH, RING, INNER, SPOTS };
