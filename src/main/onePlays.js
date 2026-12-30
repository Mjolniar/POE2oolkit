'use strict';
// Which player is in the game, with two builds in the program.
// The usual case: two characters of one person. One of them plays at a time, so a scan, a copy, a passive and a quest belong to that one.
// Two people on one screen (setup.beside): each has a half of it, and no single player is in the game.
//   makeOnePlays(d)   d: { state(), builds(), gems(i): gem names of the build of a player, tracker, moved(i) } moved: another player is in the game now
//     now()           index of the player in the game, -1 with two people on one screen
//     level(i)        a level line of this player
//     area(level, id) the level of the area that opens: it decides when it is near the level of one player and far from the other. Towns and hideouts say nothing
//     scanned(text)   the text of a scan: the gems and the level on it decide. Returns now()
//     login()         a character is chosen: the next page the user opens can decide
//     shown(i)        the user opened the page of a player. It decides as long as nothing else did since the login
//     start(), read() before and after the first read of the game log. Lines of an earlier run count only when no player is saved
// The player is saved as setup.plays.
const gemScan = require('../gemScan');
const FAR = 15;             // levels between the two players that make an area clear
const NO_FIELD = /hideout|town/i;

function makeOnePlays(d) {
  let sure = false, reading = false, late = null; // late: what the lines of an earlier run say
  const setup = () => d.state().setup, players = () => d.state().players, two = () => d.builds().length > 1;
  const saved = () => (setup().plays === 1 ? 1 : 0);
  const now = () => (!two() ? 0 : setup().beside ? -1 : saved());
  function set(i) {
    sure = true;
    if (!two() || setup().beside) return;
    const was = saved();
    setup().plays = i;
    d.tracker.only = i;
    if (was !== i) d.moved(i, was);
  }
  // old: an earlier run has read the line.
  function told(i, old) {
    if (old) late = i; else { late = null; set(i); }
  }
  function area(level, id, old) {
    if (!two() || !(level > 0) || NO_FIELD.test(id || '')) return;
    const far = players().slice(0, 2).map((p) => Math.abs((p.level || 1) - level)), i = far[0] <= far[1] ? 0 : 1;
    if (far[1 - i] - far[i] >= FAR) told(i, old);
  }
  function scanned(text) {
    if (!two() || setup().beside) return now();
    const hits = [0, 1].map((i) => gemScan.findGems(text, d.gems(i)).length), i = hits[0] > hits[1] ? 0 : 1;
    if (hits[0] !== hits[1] && hits[1 - i] < 2) { set(i); return i; }
    const m = /\blevel\s*:?\s*(\d{1,3})\s+\p{L}{4,}/iu.exec(String(text || '')); // "Level 12 Witch" of the character panel
    if (m && +m[1] <= 100) area(+m[1], '');
    return now();
  }
  return {
    now, scanned, area,
    level: (i, old) => { if (i >= 0 && two()) told(i, old); },
    login: () => { sure = false; },
    shown: (i) => { if (!sure && two() && !setup().beside && i !== saved()) { set(i); sure = false; } },
    start: () => { reading = setup().plays == null; late = null; d.tracker.only = now(); },
    read: () => { if (reading && late != null) set(late); reading = false; late = null; d.tracker.only = now(); }
  };
}

module.exports = { makeOnePlays };
