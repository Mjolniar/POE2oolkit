'use strict';
// The ascendancy plan (src/ascPlan.js), the supports for empty sockets (src/supportPick.js), and the steps and the page that show them. No window.
// Run: node scripts/test-asc-plan.js
const fs = require('fs'), path = require('path');
const plan = require('../src/ascPlan'), steps = require('../src/buildSteps'), pick = require('../src/supportPick'), parts = require('../src/guideParts'), gemData = require('../src/gemData'), engine = require('../src/engine');
const tree = steps.readTree(fs.readFileSync(path.join(__dirname, '..', 'data', 'tree.js'), 'utf8'));
let failed = 0;
const js = JSON.stringify, check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (ok ? '' : ' | ' + note)); };

const phase = (name, min, max, gems, more) => Object.assign({ name, min, max, gems, gear: {}, ascendancy: [], hosted: {}, tree: { main: [], attr: [] } }, more);
const made = (phases, more) => { const b = Object.assign({ className: 'Witch', ascendancy: 'Infernalist', phases }, more); const info = {}; for (const ph of phases) for (const [s, l] of ph.gems) for (const n of [s].concat(l || [])) { const k = gemData.supportOf(n), a = gemData.skillOf(n); info[n] = k ? { level: 1, tier: k.tier || 1, support: true } : a && !a.from ? { level: 1, tier: 1 } : { level: 1, tier: 0, special: true }; } return Object.assign(b, { gemInfo: info }); };
const END = [7793, 8854, 13174, 18348, 19482, 23880, 46016, 46644], LEVELS = [phase('Act 1', 1, 15, [['Unearth', []]]), phase('Act 2', 16, 32, [['Demon Magus', []], ['Essence Drain', []], ['Contagion', ['Profanity']], ['Contagion', []]], { hosted: { 'Essence Drain': 'Demon Magus', Contagion: 'Demon Magus' } }),
  phase('Act 3', 33, 74, [['Demon Magus', ['Swift Affliction I']], ["Covenant of K'Tash", []]]), phase('End', 75, 100, [['Demon Magus', ['Magnified Area II']]], { ascendancy: ["Vassal of K'Tash", 'Altered Flesh', "Beidat's Will"], tree: { main: [], attr: [], asc: END } })];
const B = made(LEVELS), at = (i, p) => plan.planOf({ build: B, tree, player: Object.assign({ level: 22, ascIds: [], ascTaken: [], ticks: {}, taken: [1] }, p) }, i), names = (r) => r.steps.map((s) => (s.refund ? 'refund ' + s.refund.join('+') : s.small.concat(s.name).join('>') + ' ' + s.points.join('-')));

{
  const r = at(1);
  check('a stage without points: the notable of its skill comes first', names(r)[0] === "Minion Damage>Vassal of K'Tash 1-2" && r.steps[0].skills[0] === 'Demon Magus' && r.steps[0].trial.level === 22, js(names(r)));
  check('the skill of the next stage gives the next points', names(r)[1] === 'Cooldown Recovery Rate>Infernal Covenant 3-4' && r.steps[1].level === 38 && r.steps[1].stage === 'Act 3', js(names(r)));
  check('a notable with a choice names the skill of the guide', r.steps[1].choose === "Covenant of K'Tash" && r.steps[1].lines.length === 1, js(r.steps[1]));
  check('points the last stage does not have are refunded at that stage', names(r).some((t) => t === 'refund Cooldown Recovery Rate+Infernal Covenant') && r.steps.find((s) => s.refund).level === 75, js(names(r)));
  check('8 points at the end', Math.max(...r.steps.filter((s) => !s.refund).map((s) => s.points[1])) === 8);
  check('the first stage ends before the first trial', at(0).steps[0].stage === 'Act 2', js(at(0).steps[0]));
}
{
  const r = at(1, { ascIds: [23880, 13174] });
  check('taken points count', r.used === 2 && r.taken.length === 1 && r.next.name === 'Infernal Covenant' && r.from === 'Act 3', js([r.used, r.next && r.next.name, r.from]));
  const t = at(1, { ticks: { "a:Vassal of K'Tash": true } });
  check('a tick by hand counts with the way to it', t.used === 2 && t.takenIds.length === 2, js(t.takenIds));
  const w = at(3, { level: 80, ascIds: [23880, 13174, 34419, 24135] });
  check('points the guide does not have: refund', js(w.off.map((x) => x.name).sort()) === '["Mana","Pyromantic Pact"]' && w.used === 4, js(w.off));
  const d = at(3, { level: 95, ascIds: END });
  check('every point taken: no step', !d.steps.length && !d.next && d.used === 8, js(names(d)));
  check('an ascendancy without data: no plan', plan.planOf({ build: made(LEVELS, { ascendancy: 'None' }), tree, player: {} }, 1) === null);
}
{
  const own = made([phase('All', 1, 100, [['Unearth', []]], { ascendancy: ["Beidat's Will", "Vassal of K'Tash"], tree: { main: [], attr: [], asc: END } })]), r = plan.planOf({ build: own, tree, player: { ascIds: [] } }, 0);
  check('the order of the guide, with the notable on the way first', r.steps[0].name === 'Altered Flesh' && r.steps[1].name === "Beidat's Will" && r.steps[2].name === "Vassal of K'Tash", js(names(r)));
}
{
  // Every ascendancy: each notable can be reached, and its way costs at most 8 points.
  const bad = [];
  for (const asc of Object.keys(tree.asc)) { const A = plan.treeOf(tree, asc); for (const id of A.ids) { if (A.kind(id) !== 1) continue; const b = { ascendancy: asc, phases: [{ name: 'x', min: 75, max: 100, gems: [], tree: { asc: [id] } }] }, r = plan.planOf({ build: b, tree, player: {} }, 0), last = r.steps[r.steps.length - 1]; if (!last || last.id !== id || last.points[1] > 8) bad.push(asc + ' ' + A.name(id)); } }
  check('every notable of the ' + Object.keys(tree.asc).length + ' ascendancies has a way', !bad.length, bad.slice(0, 5).join(', '));
}

// ---------- sockets ----------
const input = (p, more) => Object.assign({ build: B, tree, gear: { rows: [], goals: [], needs: {} }, quests: [], questsAll: [], player: Object.assign({ level: 22, taken: [1, 2], ascTaken: [], ascIds: [], ticks: {}, gemsOwned: {}, gemsIn: {}, worn: {}, endgame: {} }, p) }, more);
{
  const G = steps.gemsOf(input({ ascIds: [23880, 13174], ascTaken: ['Minion Damage', "Vassal of K'Tash"], gemsOwned: { Contagion: true } }), 1), r = G.rows.find((x) => x.skill === 'Demon Magus');
  check('a gem that holds skills lists them', js(r.holds.map((h) => [h.name, h.second, h.have])) === '[["Essence Drain",false,false],["Contagion",true,false]]', js(r.holds));
  check('a stage with no supports takes those of the next stage', r.ideas[0] && r.ideas[0].name === 'Swift Affliction I' && /stage Act 3/.test(r.ideas[0].why), js(r.ideas));
  check('the notable is taken: the skill is there', !r.fit || r.fit.state !== 'no', js(r.fit));
  const no = steps.gemsOf(input({ ascIds: [7793], ascTaken: ['Life'] }), 1).rows.find((x) => x.skill === 'Demon Magus');
  check('another ascendancy point does not give the skill', no.fit && no.fit.state === 'no' && /Vassal of K'Tash/.test(no.fit.via) && !no.ideas.length, js(no.fit));
}
{
  check('the tier fits the level', pick.tierAt('Rapid Attacks II', 5) === 'Rapid Attacks I' && pick.tierAt('Magnified Area II', 100) === 'Magnified Area II', pick.tierAt('Rapid Attacks II', 5));
  const D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'support-picks.json'), 'utf8')), bad = [];
  for (const [k, l] of Object.entries(D.skills)) for (const [s, n] of l) if (n < 2 || !gemData.supportOf(s) || gemData.fits(s, k, []).ok === false) bad.push(k + ' ' + s);
  check('the table has only supports that work with the skill', !bad.length && Object.keys(D.skills).length > 200, bad.slice(0, 5).join(', '));
  const p = { gemsIn: {}, gemsOwned: { Profanity: true } };
  parts.flipIdea(p, B, 'Demon Magus', 'Swift Affliction I'); parts.flipIdea(p, B, 'Unearth', 'Profanity');
  check('a placed suggestion keeps the marks of the guide', p.gemsIn['Demon Magus|Swift Affliction I'] && p.gemsIn['Unearth|Profanity'] && p.gemsIn['Contagion|Profanity'] && parts.inSocket(p, 'Contagion', 'Profanity'), js(p));
  parts.flipIdea(p, B, 'Unearth', 'Profanity');
  check('and comes out again', !p.gemsIn['Unearth|Profanity'] && p.gemsOwned.Profanity === true, js(p));
}

// ---------- steps ----------
{
  const l = steps.stepsOf(input({})), a = l.find((s) => s.tag === 'Ascendancy');
  check('the next points are a step of their own', a && a.text === "Take Vassal of K'Tash" && /Demon Magus/.test(a.note) && /area level 22/.test(a.note) && a.sub === 'asc' && a.act.name === "Vassal of K'Tash", js(a));
  check('no step before the trial is open', !steps.stepsOf(input({ level: 18 })).some((s) => s.tag === 'Ascendancy') && !steps.stepsOf(input({ ascIds: [23880, 13174], ascTaken: ["Vassal of K'Tash"] })).some((s) => s.tag === 'Ascendancy'));
  const g = steps.stepsOf(input({ ascIds: [23880, 13174], ascTaken: ["Vassal of K'Tash"], gemsOwned: { Contagion: true } }));
  check('a skill in another gem and with a gem of its own takes two gems', g.some((s) => /^Cut a second Contagion for Demon Magus/.test(s.text)), js(g.map((s) => s.text)));
  const i = steps.stepsOf(input({ ascIds: [23880, 13174], ascTaken: ["Vassal of K'Tash"], gemsOwned: { Contagion: true, 'Essence Drain': true, Profanity: true } }, { gear: { rows: [], goals: [], needs: { attrs: { have: { str: 30, dex: 30, int: 60 }, known: true } } } }));
  check('an empty socket gives a step after the gems of the guide', i.some((s) => /^Cut Swift Affliction I for Demon Magus/.test(s.text) && /Suggestion/.test(s.note)), js(i.map((s) => s.text)));
}
void engine;
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
