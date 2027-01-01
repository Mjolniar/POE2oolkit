'use strict';
// Ready-made builds: finished build files next to the program, in the folder builds/.
//   builds/index.json     { id: { file, name } }
//   builds/<file>         one build in the form src/importer.js gives (className, phases, gems, gear, tree)
// Without the folder or its index the list has only NONE. A file that cannot be read is left out when it is asked for.
// NONE: the choice "No build". It is no file. The app runs with an empty build (importer.emptyBuild) that has free: true.
const fs = require('fs');
const path = require('path');

const FOLDER = path.join(__dirname, '..', 'builds');
const NONE = 'none', NONE_NAME = 'No build';
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; } };

function open(folder) {
  const at = folder || FOLDER, index = json(path.join(at, 'index.json')) || {};
  const has = (id) => id === NONE || Object.prototype.hasOwnProperty.call(index, id);
  return {
    has,
    list: () => [{ id: NONE, name: NONE_NAME }].concat(Object.keys(index).filter((id) => id !== NONE).map((id) => ({ id, name: index[id].name || id }))),
    nameOf: (id) => (id === NONE ? NONE_NAME : (has(id) && index[id].name) || id),
    // A new object with every call: two players can use one build. null: not there or not readable.
    read: (id) => (id !== NONE && has(id) ? json(path.join(at, path.basename(String(index[id].file)))) : null)
  };
}

module.exports = { open, FOLDER, NONE };
