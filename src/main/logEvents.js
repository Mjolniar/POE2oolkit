// What the program does with each event of the game log (src/logWatcher.js): a new session, a login, level lines, deaths, zones, passives,
// lines about other players, the state of the log file and the end of the first read.
//   makeLogEvents(d)    d: what the events need of main.js. See the call there.
//   bindAndLevel(ev)    a level line: which player it belongs to, the new level and stage, the message about it
//   listen(kept)        puts the events on the watcher. kept: the saved passives stay while the whole log is read again
// ev.backfill: the line was in the log before the start. ev.fresh: no earlier run has read it.
'use strict';

const engine = require('../engine');
const guideParts = require('../guideParts');
const { RES_PENALTY } = require('./resists');

const low = (name) => String(name || '').toLowerCase();
const FOLLOWED = 6;       // names of followed characters that are kept
const CAMPAIGN_END = 65;  // from this level on the full penalty applies: no warning for the next act

function makeLogEvents(d) {
  const { tracker, watcher, session, plays, refill, lastLevels, levelLines } = d;
  const players = () => d.state().players, builds = () => d.builds();
  const live = () => players().slice(0, builds().length);
  let warnPenalty = false; // the act changed: the next zone line of the present names the penalty

  // The saved name has this line. Returns the player, or -1.
  function savedName(who) {
    const i = builds().findIndex((_, k) => low(players()[k].charName) === who);
    if (i < 0) return i;
    const p = players()[i];
    if (p.before && !p.before.name) d.bringBack(i, plays.took); // the saved name before another one was followed
    p.nameSeen = true; delete p.follow; delete p.before;
    return i;
  }
  // A player with no name of its own takes the name of the line.
  function newName(ev) {
    const i = builds().findIndex((b, k) => d.canBind(ev, b, players()[k]));
    if (i < 0) return i;
    const p = players()[i];
    p.charName = ev.name; p.nameSeen = true; delete p.follow;
    refill.add(i); // the passives so far can be of another character
    return i;
  }
  // The saved name has no level line yet (a typing error, or a character that has not levelled): the level follows a
  // character of the build's class (canFollow). The saved name takes over the first time the log shows it.
  // Returns [player, the state of the character before it]. The state is there when the new one starts at level 1 or 2.
  function followed(ev, who) {
    const i = builds().findIndex((b, k) => d.canFollow(ev, b, players()[k]));
    if (i < 0) return [i, null];
    const p = players()[i], name = d.logName(p), other = low(name) !== who;
    let before = null;
    p.follow = ev.name;
    p.follows = [ev.name].concat((p.follows || []).filter((n) => low(n) !== who)).slice(0, FOLLOWED);
    if (name && other) refill.add(i);
    const kept = p.before && p.before.taken && d.readBefore(ev);
    if (p.before && low(p.before.name) === who && !kept) d.bringBack(i, plays.took);
    // A party member can have such a line too. The state of before is kept for that case (partyLine in main.js).
    else if (other && ev.level <= 2 && p.level > 2) {
      if (!kept && !(p.before && plays.took)) p.before = before = { name, level: p.level };
      plays.took = true;
    }
    return [i, before];
  }

  // Taken passives that neither the stage nor a later one has.
  function toRefund(i, phases, at) {
    const guide = new Set(guideParts.nodesOf(phases[at])), later = new Set(phases.slice(at + 1).filter((x) => !x.older).flatMap(guideParts.nodesOf));
    return [...tracker.taken[i]].filter((n) => !guide.has(n) && !later.has(n)).length;
  }
  // The message about a level: a new stage first, then gems that are free now, then the level alone.
  function levelText(i, was, stageWas) {
    const b = builds()[i], level = players()[i].level, at = engine.phaseFor(b, level);
    if (at !== stageWas) {
      const n = toRefund(i, b.phases, at);
      return { kind: 'phase', text: 'New stage: ' + b.phases[at].name + (n ? '. ' + n + ' point' + (n === 1 ? '' : 's') + ' to refund' : '') };
    }
    const open = engine.newlyUnlocked(b, was, level);
    return open.length ? { kind: 'unlock', text: 'Unlocked: ' + open.join(', ') } : { kind: 'level', text: 'Level ' + level };
  }

  function bindAndLevel(ev) {
    const who = low(ev.name), lineBefore = lastLevels.get(who);
    lastLevels.set(who, ev.level);
    levelLines.set(who, (levelLines.get(who) || 0) + 1);
    session.recapLevel(ev);
    let i = savedName(who), before = null;
    if (i < 0) i = newName(ev);
    if (i < 0) [i, before] = followed(ev, who);
    d.levelOf(ev, i >= 0);
    if (!ev.backfill) d.pushTrees();
    if (i < 0) return;
    d.playsNow(i, ev);
    d.ours(); // the passives of the log count from here on
    d.newCharacter(i, ev, lineBefore, before);

    const p = players()[i], was = p.level, stageWas = engine.phaseFor(builds()[i], was);
    p.level = ev.level;
    // A level-up into a new stage shows that stage. A stage picked by hand stays through restarts and log re-reads.
    if (engine.phaseFor(builds()[i], p.level) !== stageWas) { if (!ev.backfill) delete p.view; d.stageMoved(i); }
    if (!ev.backfill) d.refillNow();
    d.saveState();
    d.pushAll();
    if (ev.backfill) return;
    d.mapsLevel(was, p.level);
    d.send(i, 'toast', levelText(i, was, stageWas));
  }

  function zoneSeen(ev) {
    d.setZone(ev.zone);
    d.questZone(ev.zone, d.readBefore(ev));
    const { was, act } = session.actSeen(ev);
    // A way back to an earlier act changes nothing. From the first maps on the campaign is over and its full penalty applies.
    if (was && act !== was && RES_PENALTY[act] < RES_PENALTY[was] && live().some((p) => p.level < CAMPAIGN_END)) warnPenalty = true;
    if (ev.backfill) return;
    if (warnPenalty) {
      const text = act + ': resist penalty now about ' + RES_PENALTY[act] + '%. Check Resistances.';
      live().forEach((_, i) => d.send(i, 'toast', { text }));
      warnPenalty = false;
    }
    d.pushAll();
    d.pushTrees();
    d.saveState();
  }

  function passiveSeen(ev, kept) {
    d.nodeSeen();
    if (!ev.backfill) d.pushTrees();
    if (!d.tracking() || (kept && ev.backfill && !ev.fresh)) return;
    d.whenOurs(() => {
      const old = players()[0].before;
      if (old && old.taken && !d.readBefore(ev)) {
        old.since = (old.since || []).filter((x) => x[1] !== ev.id).concat([[ev.kind, ev.id, ev.name]]);
        if (!ev.backfill) d.saveState();
      }
      if (d.passiveSeen(ev) >= 0 && !ev.backfill) { d.saveState(); d.pushAll(); }
    }, true);
  }

  function listen(kept) {
    warnPenalty = false;
    watcher.on('session', (ev) => { session.sessionSeen(ev); if (!ev.backfill) d.pushAll(); });
    watcher.on('login', (ev) => {
      // The character list was open: the passives of the character are read once more. The first read does it at its end.
      if (ev && !ev.backfill) {
        d.refillAll();
        d.pushAll();
        d.saveState();
      }
      d.newLogin();
    });
    watcher.on('party', d.partyLine);
    watcher.on('level', bindAndLevel);
    watcher.on('death', (ev) => { session.deathSeen(ev); if (!ev.backfill) d.pushAll(); });
    watcher.on('passive', (ev) => passiveSeen(ev, kept));
    watcher.on('area', d.areaSeen);
    watcher.on('zone', zoneSeen);
    watcher.on('status', (s) => { d.setStatus(s); d.pushAll(); });
    watcher.on('backfilled', () => {
      d.firstReadDone();
      d.saveState();
    });
  }

  return { bindAndLevel, listen };
}

module.exports = { makeLogEvents };
