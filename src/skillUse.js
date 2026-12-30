'use strict';
// How the skills of a stage are used: the key of each skill and one line on when to press it.
//   playOf({ build, idx, rowsAt, main, keys, saved })
//     rowsAt(k)  the rows of stage k (buildSteps.gemsOf: skill, set, inside, attr, level, locked, tag)
//     main(k)    the main skill of stage k. keys: gameKeys. saved: { skill: slot, 0 for no key }, the choices of the user
//   gives { bar: [{ slot, key, skill, attr, later, own }], groups: [{ id, title, rows: [{ keys, skill, text, later }] }], skills: [{ skill, slot, own }], slots, from, mode, changed }
// The texts of USE are ours. They follow the skill texts of the game (Path of Building PoE2, export of patch 1.0.1). A skill without a text gets the line of its kind.
const gemData = require('./gemData');

// Kinds. on: stays on by itself. minion: stays with you. auto: another skill or event starts it. The others are pressed.
const GROUPS = [['once', 'Once, before you go'], ['start', 'Start of a fight'], ['damage', 'Damage'], ['danger', 'In danger']];
const GROUP_OF = { on: 'once', minion: 'once', auto: 'once', cry: 'start', curse: 'start', mark: 'start', buff: 'start', hit: 'damage', main: 'damage', move: 'danger', block: 'danger' };
// The order in which skills get a key. The main skill has the first place.
const ORDER = ['main', 'block', 'hit', 'buff', 'curse', 'mark', 'cry', 'move'];
// The places of the skill bar in the order they are filled: left mouse, right mouse, then the keys. The second place is often the middle mouse button.
const FILL = [1, 3, 4, 5, 6, 7, 8, 2, 9, 10, 11, 12, 13];

// text: when to press it. as: the kind when the tags do not give it. with: { other skill of the stage: a further line }.
const USE = {
  Contagion: { text: 'On one monster of a pack. When it dies, Contagion spreads to the monsters near it.' },
  'Essence Drain': { text: 'On one monster. It deals damage over time.', with: { Contagion: 'Use it on the monster with Contagion: when that one dies, both spread.' } },
  Unearth: { text: 'Aim at corpses. Their bones become Bone Constructs that fight for you for a short time.', with: { Contagion: 'A corpse with Contagion gives constructs that pass Contagion on.' } },
  'Flame Wall': { text: 'Place it on the pack. Everything inside burns.', with: { 'Skeletal Arsonist': 'With the wall between your minions and the pack, their projectiles deal added Fire damage.', 'Raging Spirits': 'Each cast summons Raging Spirits.' } },
  'Pain Offering': { as: 'buff', text: 'Aim at one of your Skeletons. The spike makes the minions near it faster and stronger. It ends early when the spike dies.' },
  'Elemental Weakness': { text: 'On Rare monsters and bosses. It lowers their elemental resistances.' },
  'Temporal Chains': { text: 'On Rare monsters and bosses. It slows them.' },
  "Covenant of K'Tash": { as: 'buff', text: 'On a large pack or a boss. Your minions deal more damage while you stand in the area. It drains your Energy Shield.' },
  'Holyflame Link': { as: 'buff', text: 'On one of your minions. It deals added Fire damage from your maximum Life and takes less damage.' },
  'Raise Shield': { text: 'Hold it to block. Let go right after a block to hit back with the shield.' },
  'Raging Spirits': { text: 'Turn it on. Your Fire spells then summon Raging Spirits.' },
  Cyclone: { text: 'Hold it and move through the pack.', with: { 'Blade Conduit': 'Spin over the Shocked Ground of Blade Conduit: Cyclone takes on Lightning.', "Gladiator's Prowess": "After Gladiator's Prowess, its stance adds waves to the first seconds." } },
  'Blade Conduit': { text: 'In the middle of the pack. It leaves Shocked Ground.' },
  'Bloodied Blade': { text: 'Hold it to the end. It puts you in Ready Stance.' },
  'Charged Slash': { text: 'From Ready Stance it is a spinning slash with chaining lightning.', with: { 'Bloodied Blade': 'Bloodied Blade gives Ready Stance.' } },
  'Echoing Strikes': { as: 'buff', text: 'Right before a Strike. It needs a Frenzy Charge.', with: { Engage: 'Engage on a Parried monster gives one.' } },
  Engage: { text: 'Stab that builds up Stun.', with: { Parry: 'On a Parried monster it explodes and gives a Frenzy Charge.' } },
  "Gladiator's Prowess": { text: 'Hold it to the end for Ready Stance. It needs a sword in each hand.' },
  Intimidate: { text: 'Before your next melee attacks. They then send out a shockwave.' },
  Parry: { text: 'Raise it before a hit lands. The monster then takes far more attack damage for a short time.' },
  Shroud: { text: 'Dash away. Monsters near your old place are Blinded.' },
  'Sword Slash': { text: 'The basic attack. From a stance it also sends out a wave.' },
  Berserk: { text: 'Turn it on. It makes Rage stronger and costs Life while you keep Rage.' }
};
// Minions with a command. Their place on the skill bar gives the command.
const COMMANDS = {
  'Skeletal Arsonist': 'blows up one of your minions with low Life', 'Skeletal Brute': 'a Warcry that Intimidates enemies', 'Skeletal Frost Mage': 'Ice Armour for the minions in an area', 'Skeletal Storm Mage': 'lightning on dead Skeletons, leaves Shocked Ground',
  'Skeletal Reaver': 'all Reavers gain Rage and lose Life', 'Skeletal Sniper': 'a gas cloud that a Detonator skill explodes'
};

const infoOf = (name) => gemData.skillOf(name) || {};
function kindOf(row, main) {
  const own = USE[row.skill] || {}, s = infoOf(row.skill), has = (t) => (s.tags || []).includes(t);
  if (own.as) return own.as;
  if (/^(Spectre|Companion): /.test(row.skill) || ((s.kind === 'minion' || s.kind === 'companion') && has('Persistent'))) return 'minion';
  if (has('Persistent') || s.kind === 'banner') return 'on';
  if (s.kind === 'trigger') return 'auto';
  if (row.skill === main) return 'main';
  if (s.kind === 'warcry' || has('Warcry')) return 'cry';
  if (s.kind === 'mark' || has('Mark')) return 'mark';
  if (has('Curse')) return 'curse';
  if (has('Travel')) return 'move';
  if (s.kind === 'blocking') return 'block';
  return s.kind === 'buff' || s.kind === 'link' ? 'buff' : 'hit';
}
const flat = (v) => (Array.isArray(v) ? v[0] : v);
function lineOf(row, kind, names) {
  const own = USE[row.skill], s = infoOf(row.skill), lasts = kind === 'buff' && flat((s.parts || []).map((p) => p.duration).find((x) => x != null)), wait = flat(s.cooldown);
  const plain = { on: 'Turn it on. It stays on.', minion: 'Stays with you and comes back after it dies.', auto: 'Works by itself.', main: 'Your main damage.', hit: 'Damage beside the main skill.', buff: 'A buff. Use it again when it ends.', curse: 'A curse. On Rare monsters and bosses.', mark: 'A mark. On one Rare monster or boss.', cry: 'A Warcry. Use it when it is ready.', move: 'Moves you. To a pack or out of danger.', block: 'Hold it to block.' };
  const more = own && own.with ? Object.entries(own.with).filter(([n]) => names.has(n)).map(([, t]) => t) : [];
  return [own ? own.text : plain[kind]].concat(more, kind === 'main' && own ? 'This is your main damage.' : [], lasts ? 'It lasts ' + lasts + ' seconds.' : [], wait >= 2 && !['on', 'minion', 'auto'].includes(kind) ? 'Ready again after ' + Math.round(wait * 10) / 10 + ' seconds.' : []).join(' ');
}
// The skills of a stage, each one once. A gem that stands in another gem works from there and has no key.
function skillsOf(rows, main) {
  const seen = new Map();
  for (const r of rows) { if (r.tag === 'swap') continue; const old = seen.get(r.skill); if (!old || (old.inside && !r.inside)) seen.set(r.skill, r); }
  const free = [...seen.values()].filter((r) => !r.inside), press = free.filter((r) => ['main', 'hit'].includes(kindOf(r, main)));
  const first = (press.find((r) => r.skill === main) || press[0] || {}).skill; // a build whose main skill is a minion: the first damage skill
  return { inside: [...seen.values()].filter((r) => r.inside), list: free.map((r) => ({ row: r, kind: kindOf(r, main), first: r.skill === first })) };
}
// The keys of a stage. A skill keeps the key it had in the stage before. A choice of the user comes first.
function placesOf(o) {
  const open = FILL.filter((n) => o.keys.slots.some((s) => s.slot === n)), saved = o.saved || {};
  let at = new Map();
  for (let k = 0; k <= o.idx; k++) {
    const { list } = skillsOf(o.rowsAt(k), o.main(k)), now = new Map(), used = new Set(), put = (skill, slot) => { now.set(skill, slot); used.add(slot); };
    const chosen = list.filter((x) => Object.hasOwn(saved, x.row.skill));
    for (const x of chosen) { const n = +saved[x.row.skill]; if (n && open.includes(n) && !used.has(n)) put(x.row.skill, n); else if (!n) now.set(x.row.skill, 0); }
    const rest = list.filter((x) => !now.has(x.row.skill) && !['on', 'minion', 'auto'].includes(x.kind)), lead = rest.find((x) => x.first);
    if (lead && open.length && !used.has(open[0])) put(lead.row.skill, open[0]);
    for (const x of rest) { const old = at.get(x.row.skill); if (!now.has(x.row.skill) && old && !used.has(old)) put(x.row.skill, old); }
    const rank = (x) => (x.first ? -1 : ORDER.indexOf(x.kind));
    for (const x of rest.filter((y) => !now.has(y.row.skill)).sort((a, b) => rank(a) - rank(b))) { const n = open.find((m) => !used.has(m)); if (n) put(x.row.skill, n); }
    at = now;
  }
  return at;
}
function playOf(o) {
  const rows = o.rowsAt(o.idx), main = o.main(o.idx), { list, inside } = skillsOf(rows, main), at = placesOf(o), keyOf = new Map(o.keys.slots.map((s) => [s.slot, s.key])), saved = o.saved || {};
  const names = new Set(list.concat(inside.map((row) => ({ row }))).map((x) => x.row.skill)), later = (r) => (r.locked ? r.level || 0 : 0), key = (skill) => keyOf.get(at.get(skill)) || '';
  const groups = GROUPS.map(([id, title]) => ({ id, title, rows: [] })), group = (id) => groups.find((g) => g.id === id).rows, minions = list.filter((x) => x.kind === 'minion');
  const holds = (skill) => inside.filter((r) => r.inside === skill).map((r) => r.skill);
  for (const x of list) {
    const r = x.row, held = holds(r.skill), row = { keys: [key(r.skill)].filter(Boolean), skill: r.skill, set: r.set || '', later: later(r) };
    if (x.kind === 'minion' && !held.length && !row.keys.length) continue; // one line for all of them
    group(GROUP_OF[x.kind]).push(Object.assign(row, { text: x.kind === 'minion' && row.keys.length && COMMANDS[r.skill] ? 'Command: ' + COMMANDS[r.skill] + '.' : lineOf(r, x.kind, names) + (held.length ? ' The skills in its sockets work from there: ' + held.join(', ') + '.' : '') }));
  }
  const plain = minions.filter((x) => !holds(x.row.skill).length && !key(x.row.skill));
  if (plain.length) group('once').unshift({ keys: [], skill: plain.map((x) => x.row.skill + (plain.length > 1 && later(x.row) ? ' (from level ' + later(x.row) + ')' : '')).join(', '), set: '', later: plain.length > 1 ? 0 : later(plain[0].row), text: (plain.length > 1 ? 'They stay with you and come back after they die.' : 'Stays with you and comes back after it dies.') });
  const orders = plain.filter((x) => COMMANDS[x.row.skill]).map((x) => x.row.skill);
  if (o.keys.minions && minions.length) group('start').push({ keys: [o.keys.minions], skill: 'Direct minions', set: '', later: 0, text: 'The key of the game that directs your minions.' });
  if (o.keys.dodge) group('danger').push({ keys: [o.keys.dodge], skill: 'Dodge roll', set: '', later: 0, text: 'Out of ground effects and slow attacks.' });
  const rank = { main: 0 };
  group('damage').sort((a, b) => (rank[kindOf({ skill: a.skill }, main)] ?? 1) - (rank[kindOf({ skill: b.skill }, main)] ?? 1));
  return {
    bar: o.keys.slots.map((s) => { const x = list.find((y) => at.get(y.row.skill) === s.slot); return Object.assign({ slot: s.slot, key: s.key, skill: '', attr: '', later: 0, own: false }, x ? { skill: x.row.skill, attr: x.row.attr || '', later: later(x.row), own: Object.hasOwn(saved, x.row.skill) } : {}); }),
    groups: groups.filter((g) => g.rows.length), skills: list.map((x) => ({ skill: x.row.skill, slot: at.get(x.row.skill) || 0, needs: !['on', 'minion', 'auto'].includes(x.kind) })), commands: orders.map((n) => ({ skill: n, text: COMMANDS[n] })),
    slots: o.keys.slots, panel: o.keys.panel, from: o.keys.from, mode: o.keys.mode, changed: list.some((x) => Object.hasOwn(saved, x.row.skill))
  };
}
module.exports = { playOf, kindOf, lineOf, USE, COMMANDS };
