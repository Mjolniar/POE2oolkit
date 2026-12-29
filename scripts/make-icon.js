'use strict';
// Draws the program icon: a two-tone blue orb. Original drawing, no game art.
// Writes assets/icon.png (256 px) and assets/icon.ico (16 to 256 px). No dependencies.
// Run: node scripts/make-icon.js [sheet.png]   The optional sheet shows every size on a dark and a light strip.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ASSETS = path.join(__dirname, '..', 'assets');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
const SS = 6; // samples per pixel side

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const RIM = hex('#10131a');
const LIGHT = hex('#6aa9ff');
const DARK = hex('#2452c4');
const SHINE = hex('#d6e6ff');
const R = 0.86;             // orb radius, in units of half the image
const TURN = -0.6;          // rotation of the swirl, radians
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Colour and alpha at one point. x and y run from -1 to 1.
function sample(x, y) {
  const r = Math.hypot(x, y);
  if (r > 0.97) return null;
  if (r > R) return RIM;
  // swirl: two halves split by an S curve
  const c = Math.cos(TURN), s = Math.sin(TURN);
  const u = x * c - y * s, v = x * s + y * c;
  let light = u < 0;
  if (Math.hypot(u, v + R / 2) < R / 2) light = true;
  if (Math.hypot(u, v - R / 2) < R / 2) light = false;
  let col = light ? LIGHT : DARK;
  // shade on the lower right edge
  if (Math.hypot(x + 0.13, y + 0.15) > R * 0.93) col = mix(col, RIM, 0.3);
  // shine on the upper left
  const hx = x + 0.34, hy = y + 0.44;
  const a = hx * 0.82 + hy * 0.57, b = -hx * 0.57 + hy * 0.82;
  if ((a * a) / (0.24 * 0.24) + (b * b) / (0.1 * 0.1) < 1) col = mix(col, SHINE, 0.85);
  return col;
}

// RGBA pixels of the icon at n by n.
function draw(n) {
  const px = Buffer.alloc(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let r = 0, g = 0, b = 0, hit = 0;
    for (let sj = 0; sj < SS; sj++) for (let si = 0; si < SS; si++) {
      const c = sample(((i + (si + 0.5) / SS) / n) * 2 - 1, ((j + (sj + 0.5) / SS) / n) * 2 - 1);
      if (c) { r += c[0]; g += c[1]; b += c[2]; hit++; }
    }
    const o = (j * n + i) * 4;
    if (hit) { px[o] = Math.round(r / hit); px[o + 1] = Math.round(g / hit); px[o + 2] = Math.round(b / hit); px[o + 3] = Math.round(255 * hit / (SS * SS)); }
  }
  return px;
}

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = TABLE[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function png(px, w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let j = 0; j < h; j++) px.copy(raw, j * (w * 4 + 1) + 1, j * w * 4, (j + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// One .ico image: 32-bit bitmap with an empty mask for the small sizes, PNG for 256.
function icoImage(px, n) {
  if (n >= 256) return png(px, n, n);
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(n, 4); head.writeInt32LE(n * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  const xor = Buffer.alloc(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const s = ((n - 1 - j) * n + i) * 4, d = (j * n + i) * 4;
    xor[d] = px[s + 2]; xor[d + 1] = px[s + 1]; xor[d + 2] = px[s]; xor[d + 3] = px[s + 3];
  }
  return Buffer.concat([head, xor, Buffer.alloc((Math.ceil(n / 32) * 4) * n)]);
}
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach((im, k) => {
    const o = 6 + 16 * k;
    head[o] = im.n >= 256 ? 0 : im.n; head[o + 1] = im.n >= 256 ? 0 : im.n;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(im.data.length, o + 8); head.writeUInt32LE(at, o + 12);
    at += im.data.length;
  });
  return Buffer.concat([head, ...images.map((im) => im.data)]);
}

const drawn = SIZES.map((n) => ({ n, px: draw(n) }));
fs.mkdirSync(ASSETS, { recursive: true });
fs.writeFileSync(path.join(ASSETS, 'icon.png'), png(drawn[drawn.length - 1].px, 256, 256));
fs.writeFileSync(path.join(ASSETS, 'icon.ico'), ico(drawn.map((d) => ({ n: d.n, data: icoImage(d.px, d.n) }))));
console.log('icon.png 256 px, icon.ico sizes ' + SIZES.join(', '));

// Check sheet: every size on a dark strip and on a light strip.
if (process.argv[2]) {
  const W = SIZES.reduce((s, n) => s + n + 16, 16), H = 2 * (256 + 32);
  const sheet = Buffer.alloc(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const v = j < H / 2 ? 28 : 236; sheet.set([v, v, v + (j < H / 2 ? 4 : 0), 255], (j * W + i) * 4); }
  for (const row of [0, 1]) {
    let x = 16;
    for (const d of drawn) {
      const y0 = row * (H / 2) + 16 + (256 - d.n);
      for (let j = 0; j < d.n; j++) for (let i = 0; i < d.n; i++) {
        const s = (j * d.n + i) * 4, o = ((y0 + j) * W + x + i) * 4, a = d.px[s + 3] / 255;
        for (let k = 0; k < 3; k++) sheet[o + k] = Math.round(d.px[s + k] * a + sheet[o + k] * (1 - a));
      }
      x += d.n + 16;
    }
  }
  fs.writeFileSync(process.argv[2], png(sheet, W, H));
  console.log('sheet ' + process.argv[2]);
}
