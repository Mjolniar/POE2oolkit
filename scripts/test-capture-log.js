'use strict';
// Checks of the capture log (src/captureLog.js) and the text colours (renderer/tokens.css). Run: node scripts/test-capture-log.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeCaptureLog } = require('../src/captureLog');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-log-'));
try {
  const log = makeCaptureLog(dir, { maxBytes: 2000 });
  for (let i = 0; i < 60; i++) log.price('Item ' + i + ' | Rings, Rare\nVerdict: Skip or list at 1 Ex\n' + 'x'.repeat(60));
  const files = fs.readdirSync(dir).filter((f) => /^prices.*\.log$/.test(f));
  const all = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  const found = new Set((all.match(/^Item \d+/gm) || []));
  check('a log over its limit is renamed and no entry is lost', files.length > 2 && found.size === 60 && files.includes('prices.log'), files.length + ' files, ' + found.size + ' entries');
  check('old files carry the date', files.filter((f) => f !== 'prices.log').every((f) => /^prices-\d{4}-\d\d-\d\d(-\d+)?\.log$/.test(f)), files.join(' '));
  check('the last check is in its own file', /^Item 59 /m.test(fs.readFileSync(path.join(dir, 'last-price.txt'), 'utf8')));
  check('no temporary file is left', !fs.readdirSync(dir).some((f) => /\.tmp$/.test(f)));
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

// Text colours on every flat background: 4.5 to 1 or more (WCAG AA).
const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'tokens.css'), 'utf8');
const hex = (n) => { const m = new RegExp('--xt-' + n + ': (#[0-9a-f]{6})').exec(css); return m ? m[1] : ''; };
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const low = [];
for (const t of ['text', 'strong', 'dim', 'off', 'good', 'warn', 'bad', 'info', 'gamble', 'rare', 'magic', 'unique']) for (const b of ['bg', 'bg-raised', 'bg-control', 'bg-hover', 'good-bg', 'warn-bg']) { const r = ratio(hex(t), hex(b)); if (!(r >= 4.5)) low.push(t + ' on ' + b + ' ' + r.toFixed(2)); }
check('text colours reach 4.5 to 1 on every background', !low.length, low.join(', '));
console.log(failed ? failed + ' FAILED' : 'all passed');
process.exit(failed ? 1 : 0);
