// The figures of a session, from the events of the game log: its start, the deaths by character and zone, the time per act, the level
// gains, the recap and the box about the zone.
//   makeSession(d)  d: { builds, players, quests, questRows, zone, logName, lastLine } as functions. lastLine: the time of the newest line of the log.
'use strict';

const LONG_STAY = 30 * 60000;  // a zone that was open this long or longer was left alone: its time is not counted
const LOG_STILL = 10 * 60000;  // a log with no new line for this long: the session ended at the last line
const SHORT_SESSION = 5;       // minutes
const NO_ZONE = '?';           // the zone of a death before the first zone line

const low = (name) => String(name || '').toLowerCase();
const own = (o, key) => (Object.hasOwn(o, key) ? o[key] : undefined);
// The zone with the most deaths of a list: [zone, number]. Of two with the same number the one that came first.
function worstOf(deaths) {
  const count = new Map();
  for (const d of deaths) count.set(d.zone, (count.get(d.zone) || 0) + 1);
  let best = [null, 0];
  for (const entry of count) if (entry[1] > best[1]) best = entry;
  return best;
}

function makeSession(d) {
  // One object each for the whole run. The pages and the action table hold them.
  const stats = {};
  const recap = { base: {}, now: {}, upgrades: 0 }; // base: the levels at the start of the session, now: the levels reached in it. upgrades: worn items replaced

  function resetStats() { Object.assign(stats, { sessionStart: null, deaths: {}, actTime: {}, curAct: null, lastTs: null }); }
  resetStats();

  // The game was started: the levels of now are the start of its session.
  function sessionSeen(ev) {
    Object.assign(stats, { sessionStart: ev.ts, lastTs: null });
    Object.assign(recap.base, recap.now);
    recap.now = {};
    recap.upgrades = 0;
  }
  function deathSeen(ev) {
    const name = low(ev.name);
    if (!Object.hasOwn(stats.deaths, name)) Object.defineProperty(stats.deaths, name, { value: [], enumerable: true, writable: true, configurable: true });
    stats.deaths[name].push({ ts: ev.ts, zone: d.zone() || NO_ZONE });
  }
  // Before the first start line of the log a level is the start value. In a session the first level line of a name gives both.
  function recapLevel(ev) {
    const name = low(ev.name);
    if (!stats.sessionStart) { recap.base[name] = ev.level; return; }
    if (own(recap.base, name) == null) recap.base[name] = ev.level - 1;
    recap.now[name] = ev.level;
  }
  // In a session the time since the last zone line goes to the act of that time. Returns the act before and the act now.
  function actSeen(ev) {
    const was = stats.curAct, spent = stats.lastTs ? ev.ts - stats.lastTs : 0;
    if (stats.sessionStart && was && spent > 0 && spent < LONG_STAY) stats.actTime[was] = (stats.actTime[was] || 0) + spent;
    stats.lastTs = ev.ts;
    const quest = d.quests().find((q) => low(q.area) === low(ev.zone));
    if (quest) stats.curAct = quest.act;
    return { was, act: stats.curAct };
  }

  const deathsOf = (name) => (name ? own(stats.deaths, low(name)) || [] : []);
  const inSession = (list) => (stats.sessionStart ? list.filter((x) => x.ts >= stats.sessionStart) : []);

  function statsView(i) {
    const p = d.players()[i], all = deathsOf(p ? d.logName(p) : ''), now = inSession(all), [zone, count] = worstOf(all);
    return {
      sessionStart: stats.sessionStart, deathsSession: now.length, deathsTotal: all.length,
      worstZone: zone, worstCount: count, worstSession: worstOf(now)[0], curAct: stats.curAct, actTime: stats.actTime
    };
  }

  // The recap of the session: { at, start, minutes, players: [{ label, cls, name, from, to, deaths, worst }], acts, upgrades }.
  function recapView() {
    const last = d.lastLine() || 0, end = last && Date.now() - last > LOG_STILL ? last : Date.now();
    const players = d.builds().map((b, i) => {
      const p = d.players()[i], name = d.logName(p), key = low(name), deaths = inSession(deathsOf(name));
      return { label: b.label, cls: b.className, name, from: own(recap.base, key) ?? p.level, to: own(recap.now, key) ?? p.level, deaths: deaths.length, worst: worstOf(deaths)[0] };
    });
    const minutes = stats.sessionStart ? Math.max(0, Math.round((end - stats.sessionStart) / 60000)) : 0;
    return { at: new Date().toISOString(), start: stats.sessionStart, minutes, players, acts: Object.assign({}, stats.actTime), upgrades: recap.upgrades };
  }
  // A session over SHORT_SESSION minutes and one with a level gain have a recap that is stored.
  function recapWorth() {
    const { minutes, players } = recapView();
    return minutes > SHORT_SESSION || players.some((p) => p.to > p.from);
  }

  // The zone of now: its quests, and how often the characters died there. mine: the deaths of player i.
  function zoneView(i) {
    const zone = d.zone();
    if (!zone) return null;
    const here = (list) => list.filter((x) => x.zone === zone).length, p = i == null ? null : d.players()[i];
    return {
      zone,
      quests: d.questRows().filter((q) => low(q.area) === low(zone)).map(({ name, reward, done, key }) => ({ name, reward, done, key })),
      deathsHere: Object.values(stats.deaths).reduce((sum, list) => sum + here(list), 0),
      mineHere: p ? here(deathsOf(d.logName(p))) : 0
    };
  }

  return { stats, recap, resetStats, sessionSeen, deathSeen, recapLevel, actSeen, statsView, recapView, recapWorth, zoneView };
}

module.exports = { makeSession };
