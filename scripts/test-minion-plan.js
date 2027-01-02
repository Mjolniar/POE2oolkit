'use strict';
// The number of each minion and the Spirit of a stage (src/minionPlan.js) and the table on the Gems page. Run: node scripts/test-minion-plan.js
const fs = require('fs'), path = require('path');
const L = require('../src/ledger'), G = require('../src/gemData'), { planOf } = require('../src/minionPlan');
let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (!ok && note != null ? ' | ' + note : '')); };
const say = (r) => JSON.stringify(r && { total: r.total, used: r.used, free: r.free, one: r.one, main: r.main, rows: r.rows.map((x) => [x.name, x.count, x.spirit, x.off ? 'off ' + x.lack : x.from]) });
function plan(gems, spirit, o) {
  const x = o || {}, phase = Object.assign({ key: 'a', name: 'A', min: 60, max: 70, gems, gear: {} }, x.phase), phases = x.last ? [phase] : [phase, { key: 'b', name: 'B', min: 71, max: 100, gems: [], gear: {} }];
  const build = Object.assign({ className: 'Witch', ascendancy: 'Lich', style: x.style || 'minion', uniques: [], weights: {}, dpsWeights: {}, phases, mainSkill: x.main }, x.build);
  const C = L.model({ build, phase, level: 65, equipped: {}, spirit, counts: x.counts || {} });
  return planOf(C, { phase, live: x.live !== false, counts: x.counts || {}, level: 65 });
}
const at = (r, n) => (r && r.rows.find((x) => x.name === n)) || {};
const ARMY = [['Skeletal Sniper', ['A', 'B', 'C']], ['Skeletal Cleric', []], ['Skeletal Warrior', []]];

// ---------- the order ----------
let r = plan(ARMY, 200, { main: 'Skeletal Sniper' });
const sniper = at(r, 'Skeletal Sniper').each, cleric = at(r, 'Skeletal Cleric').each;
check('one Cleric, two free Warriors, the rest of the Spirit to the main minion', at(r, 'Skeletal Cleric').count === 1 && at(r, 'Skeletal Warrior').count === 2 && at(r, 'Skeletal Warrior').spirit === 0 && at(r, 'Skeletal Sniper').count === Math.floor((200 - cleric) / sniper), say(r));
check('the sum is the Spirit of the rows and not over the total', r.used === r.rows.reduce((n, x) => n + x.spirit, 0) && r.used <= 200 && r.free === 200 - r.used, say(r));
check('the Spirit for one more of the main minion', r.next && r.next.name === 'Skeletal Sniper' && r.next.lack === sniper - r.free, JSON.stringify(r.next));
r = plan(ARMY, 200, { main: 'Skeletal Sniper', counts: { 'Skeletal Sniper': 2 } });
check('a typed number stands', at(r, 'Skeletal Sniper').count === 2 && at(r, 'Skeletal Sniper').from === 'typed' && r.used === 2 * sniper + cleric, say(r));
check('the free Spirit after a typed number names what fits', r.fits.some((x) => x.name === 'Skeletal Cleric' && x.n === Math.floor(r.free / cleric)), JSON.stringify(r.fits));
r = plan(ARMY, 200, { main: 'Skeletal Sniper', phase: { counts: { 'Skeletal Cleric': 3 } } });
check('a number of the build file stands', at(r, 'Skeletal Cleric').count === 3 && at(r, 'Skeletal Cleric').from === 'guide', say(r));
r = plan(ARMY, sniper + cleric - 1, { main: 'Skeletal Sniper' });
check('too little Spirit: the main minion stays, the other one is off with its lack', at(r, 'Skeletal Sniper').count === 1 && at(r, 'Skeletal Cleric').off === true && at(r, 'Skeletal Cleric').lack === 1 && r.one === sniper + cleric, say(r));
r = plan([['Withering Presence', []]].concat(ARMY), sniper + cleric + 5, { main: 'Skeletal Sniper' });
check('a minion build: minions stand before a buff', at(r, 'Skeletal Cleric').count === 1 && !at(r, 'Skeletal Cleric').off && at(r, 'Withering Presence').off === true, say(r));
r = plan([['Skeletal Warrior', ['A']], ['Skeletal Cleric', []]], 200, { main: 'Skeletal Warrior' });
check('the Skeletal Warrior as the main minion: two free, then the rest', r.main === 'Skeletal Warrior' && at(r, 'Skeletal Warrior').count > 5 && at(r, 'Skeletal Warrior').spirit === (at(r, 'Skeletal Warrior').count - 2) * at(r, 'Skeletal Warrior').each, say(r));

// ---------- no main minion ----------
r = plan([['Explosive Transmutation', ['A']], ['Skeletal Cleric', []]], 300, { main: 'Explosive Transmutation', style: 'spell' });
check('a build with a helper: one of it, no rest', !r.main && at(r, 'Skeletal Cleric').count === 1 && at(r, 'Skeletal Cleric').from === 'one' && r.fits.length === 1, say(r));
check('a build without a minion has no table', plan([['Malice', []]], 200, { style: 'attack' }) === null);
check('no Spirit known: no table', plan(ARMY, 0, { main: 'Skeletal Sniper' }) === null);
r = plan([['Spectre: {0}', ['A']], ['Skeletal Cleric', []]], 200, { main: 'Spectre: {0}' });
check('a Spectre without a monster has no number', at(r, 'Spectre: {0}').count === null && !!at(r, 'Spectre: {0}').why && r.open.length === 1 && at(r, 'Skeletal Cleric').count === 1, say(r));
r = plan([['Spectre: {0}', ['A']], ['Skeletal Cleric', []]], 200, { main: 'Spectre: {0}', phase: { bound: [{ skill: 'Spectre', monster: 'Plague Harvester' }] } });
check('the monster of the stage gives the cost and the name', at(r, 'Spectre: {0}').count > 0 && at(r, 'Spectre: {0}').monster === 'Plague Harvester' && at(r, 'Spectre: {0}').from === 'rest', say(r));

// ---------- every stored build ----------
let plans = 0; const bad = [], list = require('../data/class-builds.json').builds.map((b) => [b.id, { className: b.class, ascendancy: b.ascendancy, style: b.kind === 'minion' ? 'minion' : 'melee', uniques: [], weights: {}, dpsWeights: {}, profile: b, phases: [{ key: 'a', name: 'A', min: 90, max: 100, gems: b.gems || [], hosted: b.hosted, gear: {} }] }]), dir = path.join(__dirname, '..', 'builds');
if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json')) list.push([f, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]);
for (const [id, b] of list) for (const phase of b.phases || []) for (const spirit of [60, 150, 300, 500]) {
  const own = (phase.gems || []).some(([s]) => { const g = G.boundOf(s), n = g ? g.gem : G.nameOf(s, 'skill'), e = n && G.spiritEntry(n); return !!e && e.per === 'minion'; }), C = L.model({ build: b, phase, level: 80, equipped: {}, profile: b.profile, spirit }), p = planOf(C, { phase, live: true, counts: {}, level: 80 });
  if (own && !p) bad.push(id + ': no table'); if (!p) continue;
  plans++;
  if (p.used > p.total || p.free < 0) bad.push(id + ': over the total');
  for (const x of p.rows) if (!(x.count > 0) && !x.why) bad.push(id + ': ' + x.name + ' without a number');
  if (p.main && !at(p, p.main).off && !at(p, p.main).why && p.next == null) bad.push(id + ': the main minion stops early');
}
check('every stored build with a minion has a table, none over its Spirit (' + plans + ' tables)', plans > 40 && !bad.length, bad.slice(0, 5).join('; '));

console.log(failed ? failed + ' failed' : 'all passed');
process.exitCode = failed ? 1 : 0;
