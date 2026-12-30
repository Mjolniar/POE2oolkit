'use strict';
// The skill keys of the game, read from its settings file (Documents/My Games/Path of Exile 2/poe2_production_Config.ini). The file is only read.
// It holds the key of each place of the skill bar. It does not hold which skill is in a place.
//   read(file)     { slots: [{ slot: 1..13, key }], dodge, minions, panel, mode: 'wasd' | 'mouse', from: 'game' | 'usual' }. slots: the places with a key
//   makeReader(d)  d: { file(), now() }. The file is read again when it has changed, at most every 5 seconds
const fs = require('fs');

const NAMES = { 1: 'Left mouse', 2: 'Right mouse', 4: 'Middle mouse', 5: 'Mouse 4', 6: 'Mouse 5', 8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Ctrl', 18: 'Alt', 20: 'Caps Lock', 32: 'Space', 33: 'Page Up', 34: 'Page Down', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 45: 'Insert', 46: 'Delete',
  106: 'Num *', 107: 'Num +', 109: 'Num -', 110: 'Num .', 111: 'Num /', 186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'" };
// The name of a key: a Windows key code, with 2 behind it for Ctrl. '' for no key. Another number behind it is not known: the name says so.
function keyName(value) {
  const [code, more] = String(value == null ? '' : value).trim().split(/\s+/).map(Number);
  if (!(code > 0)) return '';
  const k = NAMES[code] || (code >= 48 && code <= 90 ? String.fromCharCode(code) : code >= 96 && code <= 105 ? 'Num ' + (code - 96) : code >= 112 && code <= 135 ? 'F' + (code - 111) : 'Key ' + code);
  return !more ? k : more === 2 ? 'Ctrl+' + k : k + ' with a second key';
}
// The keys of a new install with movement on W, A, S and D.
const USUAL = { use_bound_skill1: '1', use_bound_skill2: '4', use_bound_skill3: '2', use_bound_skill4: '81', use_bound_skill5: '69', use_bound_skill6: '82', use_bound_skill7: '70', use_bound_skill8: '84', use_dodge_roll: '32', open_skill_panel: '71' };
function keysOf(map, mode, from) {
  const slots = [];
  for (let n = 1; n <= 13; n++) { const key = keyName(map['use_bound_skill' + n]); if (key) slots.push({ slot: n, key }); }
  return { slots, dodge: keyName(map.use_dodge_roll), minions: keyName(map.direct_minions), panel: keyName(map.open_skill_panel), mode, from };
}
const usual = () => keysOf(USUAL, 'wasd', 'usual');
function parse(text) {
  const parts = {};
  let at = null;
  for (const line of String(text).split(/\r?\n/)) {
    const head = /^\s*\[([^\]]+)\]/.exec(line), row = /^\s*([a-z0-9_]+)\s*=\s*(.*?)\s*$/i.exec(line);
    if (head) at = parts[head[1]] = parts[head[1]] || {}; else if (row && at) at[row[1]] = row[2];
  }
  const g = parts.GENERAL || {}, mode = (g.user_input_mode === 'gamepad' || !g.user_input_mode ? g.last_selected_KBM_input_mode || g.user_input_mode : g.user_input_mode) === 'wasd' ? 'wasd' : 'mouse';
  const out = keysOf(parts[mode === 'wasd' ? 'WASD_ACTION_KEYS' : 'ACTION_KEYS'] || {}, mode, 'game');
  return out.slots.length ? out : usual();
}
function read(file) { try { return parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')); } catch (_) { return usual(); } }
function makeReader(d) {
  let at = 0, stamp = null, last = null;
  return () => {
    if (last && d.now() - at < 5000) return last;
    at = d.now();
    let now = '';
    try { const s = fs.statSync(d.file()); now = s.mtimeMs + ' ' + s.size; } catch (_) { /* no file: the usual keys */ }
    if (!last || now !== stamp) { stamp = now; last = read(d.file()); }
    return last;
  };
}
module.exports = { keyName, parse, read, usual, makeReader };
