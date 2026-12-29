'use strict';
// Finds the items of the Favours window (Ritual) in a picture of the screen. The window shows pictures without names, so each one is compared with
// the pictures of the price lists (data/offer-pictures.json). The window is a grid of 12 by 10 cells. Its size and its height on the screen follow
// the height of the screen. Measured on one picture of 2560 x 1440, 2026-12-29.
//   load(file)                        the pictures
//   find(bitmap, width, height, pics) null without a grid, else { offers: [{ x, y, w, h, deferred, names, list, other, stack }], unknown }
//     bitmap    four bytes for each point: blue, green, red, one more (NativeImage.toBitmap)
//     names     the items that have this picture. Empty when no picture fits
//     other     the names of the next picture when both fit about as well, else null
//     deferred  the offer has the gold frame of a deferred one
//     stack     the number in the corner is wider than a 1
//     unknown   offers without a picture that fits
const fs = require('fs'), zlib = require('zlib');

const COLS = 12, ROWS = 10, CELL = 70.1 / 1440, TOP = 355.6 / 1440;
const FITS = 0.45;   // the most a picture can differ, as a part of its contrast to the ground. The 15 known offers have 0.06 to 0.32
const APART = 1.2;   // the next picture differs this many times as much, or both are named
const KEEP = 0.85;   // the part of the points that counts: numbers, frames and corners lie over the worst ones
const LINE = 1.2;    // a line of the grid is brighter than the points beside it by this much, red, green and blue together
const GROUND = [[4, 4, 34], [43, 3, 3]]; // red, green, blue of a cell: usable, not usable

function load(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8')), all = zlib.inflateSync(Buffer.from(j.data, 'base64'));
  let at = 0;
  const pics = j.pics.map(([names, list, w, h]) => {
    const n = w * h === 1 ? j.one : j.more, size = n * w * n * h * 4, rgba = all.subarray(at, at += size);
    // The picture on each ground, and its contrast to it.
    const on = GROUND.map((g) => {
      const v = new Float32Array(size / 4 * 3);
      for (let i = 0, k = 0; i < size; i += 4) { const a = rgba[i + 3] / 255; for (let c = 0; c < 3; c++) v[k++] = rgba[i + c] * a + g[c] * (1 - a); }
      return v;
    });
    return { names, list, w, h, n, on };
  });
  return { asOf: j.asOf, pics };
}

// The mean colour of n points a cell from a part of the screen: red, green, blue.
function sample(b, W, H, x0, y0, w, h, cell, n) {
  const out = new Float32Array(n * w * n * h * 3), step = cell / n, by = Math.max(1, Math.round(step / 6)); // by: not every point of a large screen
  let k = 0;
  for (let j = 0; j < n * h; j++) {
    const t = Math.max(0, Math.round(y0 + j * step)), e = Math.min(H, Math.max(t + 1, Math.round(y0 + (j + 1) * step)));
    for (let i = 0; i < n * w; i++) {
      const l = Math.max(0, Math.round(x0 + i * step)), r = Math.min(W, Math.max(l + 1, Math.round(x0 + (i + 1) * step)));
      let red = 0, green = 0, blue = 0, c = 0;
      for (let y = t; y < e; y += by) for (let x = l, p = (y * W + l) * 4; x < r; x += by, p += 4 * by) { blue += b[p]; green += b[p + 1]; red += b[p + 2]; c++; }
      if (c) { out[k] = red / c; out[k + 1] = green / c; out[k + 2] = blue / c; }
      k += 3;
    }
  }
  return out;
}

const median = (list) => { const s = list.slice().sort((a, b) => a - b); return s[s.length >> 1]; };

// The place of the grid: thin lines that are brighter than the points beside them, one for each cell.
function findGrid(b, W, H) {
  const cell = CELL * H, lum = (x, y) => { const p = (y * W + x) * 4; return b[p] + b[p + 1] + b[p + 2]; };
  const lines = (from, to, get) => { // for each place: the middle of how much brighter it is than two points beside it
    const v = new Float32Array(to);
    for (let i = Math.max(2, from); i < to - 2; i++) v[i] = Math.min(20, Math.max(0, median(get(i))));
    return v;
  };
  const best = (v, from, to, count) => {
    let top = { score: -1 };
    for (let o = from; o + count * cell + 2 < v.length && o < to; o += 0.5) {
      let score = 0, seen = 0;
      for (let i = 0; i <= count; i++) { const at = Math.round(o + i * cell), m = Math.max(v[at - 1] || 0, v[at] || 0, v[at + 1] || 0); score += m; if (m > LINE) seen++; }
      if (score > top.score) top = { score, seen, at: o };
    }
    return top;
  };
  // The columns are read in the upper four rows: the grid of the inventory has 12 columns too and starts below them.
  const y0 = Math.round(TOP * H), rows = [];
  for (let y = y0 + 5; y < y0 + 4 * cell; y += Math.max(3, cell / 14)) rows.push(Math.round(y));
  const vx = lines(0, W, (x) => rows.map((y) => lum(x, y) - (lum(x - 2, y) + lum(x + 2, y)) / 2)), gx = best(vx, 2, W, COLS);
  if (gx.score < 0 || gx.seen < COLS - 3) return null;
  const cols = [];
  for (let x = gx.at + 5; x < gx.at + COLS * cell - 5; x += Math.max(3, cell / 9)) cols.push(Math.round(x));
  const vy = lines(Math.round(y0 - cell / 2) - 2, Math.min(H - 2, Math.round(y0 + (ROWS + 1) * cell)), (y) => cols.map((x) => lum(x, y) - (lum(x, y - 2) + lum(x, y + 2)) / 2)), gy = best(vy, y0 - cell * 0.4, y0 + cell * 0.4, ROWS);
  return gy.score < 0 || gy.seen < ROWS - 3 ? null : { x: gx.at, y: gy.at, cell };
}

// How much a picture differs from a part of the screen: { err, rel }. skip: points that do not count.
const worst = new Float32Array(4096);
function differ(part, pic, ground, skip) {
  const m = pic.on[ground], g = GROUND[ground];
  let n = 0, contrast = 0;
  for (let i = 0, k = 0; k < m.length; i++, k += 3) {
    if (skip[i]) continue;
    const r = part[k] - m[k], q = part[k + 1] - m[k + 1], u = part[k + 2] - m[k + 2];
    worst[n++] = Math.sqrt((r * r + q * q + u * u) / 3);
    const cr = m[k] - g[0], cq = m[k + 1] - g[1], cu = m[k + 2] - g[2];
    contrast += Math.sqrt((cr * cr + cq * cq + cu * cu) / 3);
  }
  const keep = Math.floor(n * KEEP), s = worst.subarray(0, n).sort();
  let err = 0;
  for (let i = 0; i < keep; i++) err += s[i];
  return err / keep / Math.max(6, contrast / n);
}
// The points of a cell under its number, its frame and its corners.
function skipOf(w, h, n, deferred) {
  const W = n * w, H = n * h, s = new Uint8Array(W * H), box = (l, t, r, b) => { for (let y = t; y < b; y++) for (let x = l; x < r; x++) s[y * W + x] = 1; };
  const u = (part) => Math.round(n * part);
  box(0, 0, u(0.26), u(0.3));
  if (deferred) { box(0, 0, W, 1); box(0, H - 1, W, H); box(0, 0, 1, H); box(W - 1, 0, W, H); box(W - u(0.42), H - u(0.42), W, H); } else box(W - u(0.2), H - u(0.2), W, H);
  return s;
}

function find(b, W, H, set) {
  const grid = findGrid(b, W, H);
  if (!grid) return null;
  const { x: X, y: Y, cell } = grid, at = (i, j) => [X + i * cell, Y + j * cell], used = Array.from({ length: ROWS }, () => new Array(COLS).fill(false));
  const free = (i, j, w, h, ok) => { if (i + w > COLS || j + h > ROWS) return false; for (let y = j; y < j + h; y++) for (let x = i; x < i + w; x++) if (used[y][x] || !ok(x, y)) return false; return true; };
  const take = (i, j, w, h) => { for (let y = j; y < j + h; y++) for (let x = i; x < i + w; x++) used[y][x] = true; };

  // A cell with something in it: its ground is blue or red, or it has bright points.
  const full = used.map((_, j) => used[0].map((__, i) => {
    const s = sample(b, W, H, ...at(i, j), 1, 1, cell, 12), red = [], blue = [];
    let top = 0;
    for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) { const k = (y * 12 + x) * 3; red.push(s[k]); blue.push(s[k + 2]); top = Math.max(top, (s[k] + s[k + 1] + s[k + 2]) / 3); }
    const d = median(blue) - median(red);
    return d > 6 || d < -12 || top > 26;
  }));

  // The gold frame of a deferred offer: one side of a cell, 1 to 6 points inside it (at 1440 points of height).
  const by = H / 1440, near = Math.round(8 * by);
  const side = (i, j, which) => {
    const [x0, y0] = at(i, j);
    let gold = 0, n = 0;
    for (let q = near; q < cell - near; q += 2) {
      n++;
      for (let k = -1; k <= Math.ceil(6 * by); k++) {
        const x = Math.round(which === 'L' ? x0 + k : which === 'R' ? x0 + cell - k : x0 + q), y = Math.round(which === 'T' ? y0 + k : which === 'B' ? y0 + cell - k : y0 + q), p = (y * W + x) * 4;
        if (x >= 0 && y >= 0 && x < W && y < H && b[p + 2] > 100 && b[p + 2] > b[p] * 1.6 && b[p + 1] > 60) { gold++; break; }
      }
    }
    return gold >= n * 0.6;
  };

  // The pictures of one size against one place, the best first. The first ones are tried at places beside it too: a step of 1.5 points.
  const judge = (i, j, w, h, deferred) => {
    const pics = set.pics.filter((p) => p.w === w && p.h === h);
    if (!pics.length) return [];
    const n = pics[0].n, skip = skipOf(w, h, n, deferred), [x0, y0] = at(i, j), part = sample(b, W, H, x0, y0, w, h, cell, n);
    let red = 0; // points of a cell that is not usable
    for (let k = 0; k < part.length; k += 3) if (part[k] > 25 && part[k] < 60 && part[k + 1] < 14 && part[k + 2] < 14) red++;
    const ground = red * 3 > part.length * 0.08 ? 1 : 0;
    const list = pics.map((pic) => ({ pic, rel: differ(part, pic, ground, skip) })).sort((a, c) => a.rel - c.rel).slice(0, 10);
    for (const dx of [-3, -1.5, 0, 1.5]) for (const dy of [-1.5, 0, 1.5]) {
      if (!dx && !dy) continue;
      const moved = sample(b, W, H, x0 + dx * by, y0 + dy * by, w, h, cell, n);
      for (const r of list) r.rel = Math.min(r.rel, differ(moved, r.pic, ground, skip));
    }
    return list.sort((a, c) => a.rel - c.rel);
  };
  const offers = [], sizes = [...new Set(set.pics.map((p) => p.w + 'x' + p.h))].map((s) => s.split('x').map(Number)).sort((a, c) => a[0] * a[1] - c[0] * c[1]);
  const put = (i, j, w, h, deferred, list) => {
    const [first, next] = list, ok = first && first.rel <= FITS;
    take(i, j, w, h);
    offers.push({ x: i, y: j, w, h, deferred, names: ok ? first.pic.names : [], list: ok ? first.pic.list : '', other: ok && next && next.rel < first.rel * APART ? next.pic.names : null, stack: w * h === 1 && wide(b, W, ...at(i, j), by), rel: first ? +first.rel.toFixed(3) : null });
  };
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
    if (used[j][i] || !full[j][i] || !side(i, j, 'L') || !side(i, j, 'T')) continue;
    const size = sizes.find(([w, h]) => free(i, j, w, h, (x, y) => full[y][x] && (x > i || side(x, y, 'L')) && (y > j || side(x, y, 'T')) && (x < i + w - 1 || side(x, y, 'R')) && (y < j + h - 1 || side(x, y, 'B'))));
    if (size) put(i, j, ...size, true, judge(i, j, ...size, true));
  }
  // The other offers: every size at every cell, the best fit is placed first.
  const tries = [];
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) for (const [w, h] of sizes) {
    if (!free(i, j, w, h, (x, y) => full[y][x])) continue;
    const list = judge(i, j, w, h, false);
    if (list.length && list[0].rel <= FITS) tries.push({ i, j, w, h, list });
  }
  const weight = (t) => t.list[0].rel / Math.sqrt(t.w * t.h); // a small picture can fit a part of a large one by chance
  tries.sort((a, c) => weight(a) - weight(c));
  for (const t of tries) if (free(t.i, t.j, t.w, t.h, () => true)) put(t.i, t.j, t.w, t.h, false, t.list);
  // What is left: cells that touch each other count as one offer.
  let unknown = offers.filter((o) => !o.names.length).length;
  const walk = (x, y) => { if (x < 0 || y < 0 || x >= COLS || y >= ROWS || used[y][x] || !full[y][x]) return; used[y][x] = true; walk(x + 1, y); walk(x - 1, y); walk(x, y + 1); walk(x, y - 1); };
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (full[j][i] && !used[j][i]) { unknown++; walk(i, j); }
  offers.sort((a, c) => a.x - c.x || a.y - c.y);
  return { grid, offers, unknown };
}
// The number in the upper left corner: white points over a wider place than a 1 has.
function wide(b, W, x0, y0, by) {
  let l = Infinity, r = -1;
  for (let x = Math.round(3 * by); x < 26 * by; x++) {
    let n = 0;
    for (let y = Math.round(4 * by); y < 20 * by; y++) { const p = (Math.round(y0 + y) * W + Math.round(x0 + x)) * 4; if (Math.min(b[p], b[p + 1], b[p + 2]) > 205) n++; }
    if (n >= 2 * by) { l = Math.min(l, x); r = x; }
  }
  return r - l > 8 * by;
}

module.exports = { load, find };
