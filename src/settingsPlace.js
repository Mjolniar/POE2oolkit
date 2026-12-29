'use strict';
// Where the settings really are. Windows gives a program that a packaged app starts (the Claude desktop app is one) a private
// copy of %APPDATA% under Packages\<name>\LocalCache. The program then reads old settings there, and nothing it saves reaches
// the settings of a normal start.
//   look(dir, name) -> { hidden, own, file, at }
//     hidden: files saved in dir go to a private copy. own: the file itself is there already. file: its real path. at: its time
const fs = require('fs');
const path = require('path');

const HIDDEN = /[\\/]Packages[\\/][^\\/]+[\\/]LocalCache[\\/]/i;
const real = (f) => { try { return fs.realpathSync.native(f); } catch (_) { return ''; } };

function look(dir, name) {
  const file = path.join(dir, name), place = real(file) || file, own = HIDDEN.test(place) && !HIDDEN.test(file);
  let at = 0, hidden = own;
  try { at = fs.statSync(file).mtimeMs; } catch (_) { /* no file yet */ }
  // A file that is not there yet, or that is still read from the normal folder: a new file shows where a save goes.
  if (!hidden && !HIDDEN.test(dir)) {
    const probe = path.join(dir, name + '.place');
    try { fs.writeFileSync(probe, ''); hidden = HIDDEN.test(real(probe)); } catch (_) { /* the folder cannot be written */ }
    try { fs.unlinkSync(probe); } catch (_) { /* not written */ }
  }
  return { hidden, own, file: place, at };
}
const day = (t) => { const d = new Date(t), two = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); };
// The text of the fault line, or ''.
function textOf(p) {
  if (!p || !p.hidden) return '';
  return (p.own && p.at ? 'These are old settings from ' + day(p.at) + '. ' : 'The settings of this start are saved in another folder. ') +
    'Another program started this one, and Windows gave it its own settings folder. Close it and start it from its own shortcut. The loot filter is not written.';
}

module.exports = { look, textOf, HIDDEN };
