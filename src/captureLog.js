'use strict';
// Text files that record what the overlay read: copied items, screen scan text and a character summary.
// Other tools read these files. Nothing here reads the game; it only writes text the overlay already has.
const fs = require('fs');
const path = require('path');
const safeFile = require('./safeFile');

const MAX_WAIT = 1024 * 1024; // characters that wait for one log
const MAX_BYTES = 4 * 1024 * 1024; // a log over this size is renamed with its date and a new file starts. Old files are kept.

function makeCaptureLog(dir, opt) {
  const maxBytes = (opt && opt.maxBytes) || MAX_BYTES;
  let lastRaw = '';
  const ensure = () => { try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {} };
  const rotate = (file) => {
    try {
      if (fs.statSync(file).size <= maxBytes) return;
      const base = file.replace(/\.log$/, '') + '-' + new Date().toISOString().slice(0, 10);
      let to = base + '.log';
      for (let i = 2; fs.existsSync(to); i++) to = base + '-' + i + '.log';
      fs.renameSync(file, to);
    } catch (_) {} // no file yet, or the file is open elsewhere: the log goes on in the same file
  };
  // A text that cannot be written now (another program holds the file) goes in front of the next one. flush() tries once more.
  const waiting = new Map();
  const put = (name, text) => {
    const all = (waiting.get(name) || '') + text;
    try { ensure(); const f = path.join(dir, name); rotate(f); fs.appendFileSync(f, all); waiting.delete(name); }
    catch (_) { waiting.set(name, all.length > MAX_WAIT ? all.slice(-MAX_WAIT) : all); }
  };
  const append = put;
  // The same text is in the log beside it, or in the settings: the save does not wait for the disk.
  const write = (name, text) => { try { ensure(); safeFile.writeText(path.join(dir, name), text, { backup: false, sync: false }); } catch (_) {} };
  const stamp = () => new Date().toISOString();
  const clean = (t) => String(t || '').replace(/\r\n/g, '\n').trim();

  return {
    dir,
    // One copied item (the game's Ctrl+C text). note: one line about slot and verdict.
    item(raw, note) {
      const text = clean(raw);
      if (!text) return;
      const head = '===== ' + stamp() + (note ? ' | ' + note : '');
      if (text === lastRaw) { append('items.log', head + ' | same text as the previous copy =====\n\n'); return; }
      lastRaw = text;
      append('items.log', head + ' =====\n' + text + '\n\n');
      write('last-item.txt', head + ' =====\n' + text + '\n');
    },
    // Text read from one screen scan (one key press). who: player label.
    scan(who, raw, note) {
      const text = clean(raw);
      if (!text) return;
      const head = '===== ' + stamp() + (who ? ' | ' + who : '') + (note ? ' | ' + note : '') + ' =====\n';
      append('scans.log', head + text + '\n\n');
      write('last-scan.txt', head + text + '\n');
    },
    // One price check: the item, the filters searched and the verdict.
    price(raw) {
      const text = clean(raw);
      if (!text) return;
      const head = '===== ' + stamp() + ' =====\n';
      append('prices.log', head + text + '\n\n');
      write('last-price.txt', head + text + '\n');
    },
    // Full character summary, replaced on every save.
    character(text) { write('character.txt', clean(text) + '\n'); },
    // One line of another log in this folder, as it is.
    line(name, text) { append(name, text); },
    flush() { for (const name of [...waiting.keys()]) put(name, ''); }
  };
}

module.exports = { makeCaptureLog };
