// Resistances of a player: the penalty of the campaign, the sums of the worn gear and the quest rewards, and the worn piece to replace
// for the lowest one.
//   makeResists(d)  d: { player, build, act, quests, needs, charOf, liveStage, ringPlaces } as functions. act: the act of the last quest zone.
'use strict';

const character = require('../character');
const engine = require('../engine');
const gearPlan = require('../gearPlan');
const stageGear = require('../stageGear');

// The penalty in each part of the campaign. The character panel of the game has the exact figure.
const RES_PENALTY = { 'Act 1': 0, 'Act 2': -10, 'Act 3': -20, 'Act 4': -30, Interlude: -30, 'Act 5': -40, 'Act 6': -50 };
const FULL_PENALTY = -60;
const MAPS_FROM = 65; // without a zone of an act a character of this level or higher is past the campaign
const DONE_FROM = 70; // from this level on the campaign is done: the full penalty and every reward count
const CAP = 75;
const ELEMENTS = ['fire', 'cold', 'lightning'];
const ALL = [...ELEMENTS, 'chaos'];
// The places that are looked at, in this order when two of them are equal. A weapon has no resistance roll.
const PLACES = { helmet: 'helmet', body: 'body armour', gloves: 'gloves', boots: 'boots', belt: 'belt', ring: 'ring', amulet: 'amulet', offhand: 'shield or focus' };
// The highest roll of one resistance on a drop: [from this level on, percent].
const ROLLS = [[74, 40], [63, 35], [50, 30], [37, 25], [26, 20], [14, 15], [0, 10]];
const rollAt = (level) => ROLLS.find(([from]) => level >= from)[1];

const none = () => ({ fire: 0, cold: 0, lightning: 0, chaos: 0 });
function addStats(sum, stats) { for (const e of ALL) sum[e] += stats['res_' + e] || 0; return sum; }
const resistsOf = (item) => addStats(none(), gearPlan.itemStats(item).stats);
const low = (list, by) => list.reduce((a, b) => (by(b) < by(a) ? b : a));

function makeResists(d) {
  function resView(i) {
    const p = d.player(i), act = d.act(), done = p.level >= DONE_FROM;
    const gear = none(), quest = none();
    let gearItems = 0;
    for (const worn of Object.values(p.equipped || {})) {
      for (const item of gearPlan.listOf(worn)) { gearItems++; addStats(gear, gearPlan.itemStats(item).stats); }
    }
    for (const q of d.quests(i)) {
      if (!q.done && (!done || q.manual)) continue; // a done campaign has every reward but those the user unticked
      for (const s of engine.statsFromLine(q.reward) || []) addStats(quest, { [s.key]: s.value });
    }
    const penalty = done ? FULL_PENALTY : act ? RES_PENALTY[act] || 0 : p.level >= MAPS_FROM ? FULL_PENALTY : 0;
    return { gear, quest, extra: Object.assign(none(), p.resExtra), penalty, gearItems, act };
  }

  // True when the stage can have a resistance in the off-hand. A stage with items says it, without items the weapon classes of the build do.
  function hasOffhand(i, equipped) {
    if (equipped.offhand != null) return true;
    const b = d.build(i), hands = stageGear.handsAt(b, d.liveStage(i));
    if (hands && hands.length) return hands.some((h) => h.place === 'offhand' && !stageGear.isArmClass(h.cls));
    const roles = engine.rolesOf(b);
    return !Object.keys(roles).some((cls) => roles[cls] === 'weapon' && /two hand|bow|sta(?:ff|ves)/i.test(cls));
  }
  // The worn pieces of a slot as [place in the list, item]. An empty place has no item. Of two empty ring places the first one counts.
  function piecesIn(i, slot, equipped) {
    const worn = gearPlan.listOf(equipped[slot]);
    if (slot !== 'ring') return [[0, worn[0]]];
    const at = d.ringPlaces(i), list = character.placesOf('ring', d.charOf(i)).map((_, k) => [k, worn[at.indexOf(k)]]);
    return list.filter(([k, item]) => item || !k || list[0][1]);
  }
  // How much is lost with the piece: a low figure goes first. An empty place loses nothing.
  function lossOf(item, el) {
    if (!item) return -1;
    const has = resistsOf(item);
    return (has[el] > 0 ? 50 : 0) + has.fire + has.cold + has.lightning + (item.itemLevel || 0);
  }

  // read: only a resistance of the character panel counts. Without a scan and after a change of the gear the figures are an estimate, and no
  // piece is named for them. Returns { el, val, short, from, slot, idx, slotName, itemName, has, add, after, second } or null.
  function resFix(i, read) {
    const p = d.player(i), b = d.build(i);
    if (!p || !b) return null;
    const needs = d.needs(i);
    if (!needs.res || (read && needs.resFrom !== 'panel')) return null;
    const guessed = (read && gearPlan.openOf(needs)) || [], known = ELEMENTS.filter((e) => needs.res[e] != null && !guessed.includes(e));
    if (!known.length) return null;
    const el = low(known, (e) => needs.res[e]), val = needs.res[el];
    if (val >= CAP) return null;

    const equipped = p.equipped || {}, goals = gearPlan.goalsOf(b), found = [];
    for (const slot of Object.keys(PLACES)) {
      if (slot === 'offhand' && !hasOffhand(i, equipped)) continue;
      for (const [idx, item] of piecesIn(i, slot, equipped)) {
        if (item && gearPlan.isKept(goals, slot, item.name)) continue; // the goals of the build keep it
        found.push({ slot, idx, item, loss: lossOf(item, el) });
      }
    }
    if (!found.length) return null;
    const [best, next] = found.sort((x, y) => x.loss - y.loss);
    const named = (x) => ({ slotName: PLACES[x.slot], itemName: x.item ? x.item.name : null });
    const has = best.item ? resistsOf(best.item)[el] : 0, add = rollAt(p.level), after = Math.min(CAP, val - has + add);
    return { el, val, short: CAP - val, from: needs.resFrom, slot: best.slot, idx: best.idx, ...named(best), has, add, after, second: after < CAP && next ? { slot: next.slot, ...named(next) } : null };
  }

  return { resView, resFix };
}

module.exports = { makeResists, RES_PENALTY };
