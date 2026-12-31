'use strict';
// Whose character panel a scan shows. The panel has a line "LEVEL 23 INFERNALIST": the level and the class or ascendancy.
//   panelOf(text)       { level, name, base } or null. name: the class or ascendancy, base: its class
//   fits(panel, build)  true, false, or null when the build or the panel has no known class
//   ownerOf(text, builds)  index of the one build the panel fits, -1 when it fits none, null when it does not decide
//   wrongTimes(d)       d: { exit, scans: the texts of capture/exit.log and capture/scans.log, builds }
//                       [{ i, own, from, to }]: own: the player of the panel. to: Infinity while no other player came into the game since. The times a player was in the game by mistake. The panel of a scan in that time has the class of another build
//   lastGood(scans, build, before)  the text and the time of the newest panel of that build, or null
// The names come from data/class-roster.json.
const gemScan = require('./gemScan');
const LINE = /\blevel\s*:?\s*(\d{1,3})\s+(\p{L}[\p{L} ]{3,40})/giu;
const NEAR = 5000; // ms between a change of the player and the log line of its scan

let known = null;
function names() {
  if (known) return known;
  known = new Map();
  let r = { classes: [] };
  try { r = require('../data/class-roster.json'); } catch (_) { /* no file: no panel decides */ }
  for (const c of r.classes || []) { known.set(c.name, c.name); for (const a of c.ascendancies || []) known.set(a, c.name); }
  return known;
}

function panelOf(text) {
  for (const m of String(text || '').matchAll(LINE)) {
    const level = +m[1], first = gemScan.norm(m[2]).split(' ');
    if (!(level >= 1 && level <= 100)) continue;
    // The name stands right after the level. The longest one counts: "Abyssal Lich" holds "Lich".
    const hit = [...names().keys()].sort((a, b) => b.length - a.length).find((n) => { const w = gemScan.norm(n).split(' '); return gemScan.findGems(first.slice(0, w.length).join(' '), [n]).length > 0; });
    if (hit) return { level, name: hit, base: names().get(hit) };
  }
  return null;
}

const baseOf = (b) => (b && (names().get(b.className) || names().get(b.ascendancy))) || '';
function fits(panel, build) {
  const base = baseOf(build);
  if (!panel || !base) return null;
  return panel.base === base;
}

function ownerOf(text, builds) {
  const p = panelOf(text), all = builds.map((b) => fits(p, b));
  if (!p || all.includes(null)) return null;
  const mine = all.map((ok, i) => (ok ? i : -1)).filter((i) => i >= 0);
  if (mine.length < 2) return mine.length ? mine[0] : -1;
  const exact = mine.filter((i) => builds[i].ascendancy === p.name); // two builds of one class: the ascendancy decides
  return exact.length === 1 ? exact[0] : null;
}

const HEAD = /^===== (\S+) \| player (\d)[^\n]*$/gm;
function scansOf(text) {
  const heads = [...String(text || '').matchAll(HEAD)];
  return heads.map((m, k) => ({ at: Date.parse(m[1]), i: +m[2] - 1, text: text.slice(m.index + m[0].length, k + 1 < heads.length ? heads[k + 1].index : text.length) })).filter((x) => x.at > 0);
}

function wrongTimes({ exit, scans, builds }) {
  const moves = [...String(exit || '').matchAll(/^(\S+) player (\d) is in the game/gm)].map((m) => ({ at: Date.parse(m[1]), i: +m[2] - 1 })).filter((x) => x.at > 0), out = [];
  for (const s of scansOf(scans)) {
    const own = ownerOf(s.text, builds);
    if (own == null || own < 0 || own === s.i || !builds[s.i]) continue;
    const from = moves.filter((x) => x.i === s.i && x.at <= s.at + NEAR).pop(), next = moves.find((x) => x.i !== s.i && x.at > s.at);
    // Without a change of the player near the scan only the scan itself is wrong.
    const near = from && s.at - from.at < 3600000 && !moves.some((x) => x.at > from.at && x.at < s.at && x.i !== s.i), t = { i: s.i, own, from: near ? Math.min(from.at, s.at) : s.at, to: near ? (next ? next.at : Infinity) : s.at + NEAR };
    const last = out[out.length - 1];
    if (last && last.i === t.i && t.from <= last.to) last.to = Math.max(last.to, t.to); else out.push(t);
  }
  return out;
}

const lastGood = (scans, build, before) => scansOf(scans).filter((s) => s.at < before && fits(panelOf(s.text), build)).pop() || null;

module.exports = { panelOf, fits, ownerOf, wrongTimes, lastGood };
