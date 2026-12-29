'use strict';
// What the two editions of the program differ in. "edition": "public" in package.json is the public one.
//   name       the program file, its folders in AppData and Documents, and the loot filters
//   repo       owner/name on GitHub, for updates
//   agent      the name in web requests
//   craft      the Craft page and its hints: roll weights of data/craft-weights.json and measured prices
//   salesLog   Track sales: listings of a check are read again later
//   clipPoll   while the clipboard helper starts again, the clipboard is read twice a second
//   engine     the second estimate (StashSage), a local engine in its own folder
const pkg = require('../package.json');
const isPublic = pkg.edition === 'public', full = !isPublic;
const repo = pkg.repo || '';
module.exports = {
  isPublic, name: pkg.productName, version: pkg.version, repo,
  agent: 'ExileToolkit/' + pkg.version + (isPublic && repo ? ' (+https://github.com/' + repo + ')' : ''),
  craft: full, salesLog: full, clipPoll: full, engine: full
};
