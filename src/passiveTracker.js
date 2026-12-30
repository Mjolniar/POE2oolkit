'use strict';
// Keeps the passive tree of each player up to date from the game log: "Successfully allocated passive skill id: ..., name: ..." and the same line with "unallocated".
// The log does not name the player of a line. A node goes to the player whose tree or class start it touches. When it touches the trees of both players or
// none, the player whose guide has the node gets it.
//   taken[i]    Set of passive node ids
//   asc[i]      Set of ascendancy node names
//   ascIds[i]   Set of ascendancy node ids
// Ascendancy nodes are matched by their id in the log, so nodes the guide does not name count too.
const fs = require('fs');
const path = require('path');
const { nodesOf } = require('./guideParts');

const INDEX_FILE = path.join(__dirname, '..', 'data', 'tree-index.json');
const lower = (text) => String(text || '').trim().toLowerCase();

// The name of a passive node for a class. Some nodes have another name and other stats for one class.
// index: data/tree-index.json. cls: class or ascendancy name.
function nodeName(index, id, cls) {
  const base = (index.ascClass || {})[cls] || cls, own = ((index.opts || {})[id] || {})[base];
  return (own && own[0]) || (index.names || {})[id] || 'node ' + id;
}

class PassiveTracker {
  constructor(builds) {
    const idx = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    this.sid = idx.sid; // log id -> node id of the main tree
    this.startIdx = idx.starts;
    this.adj = new Map(); // node id -> Set of the nodes next to it
    const link = (a, b) => { if (!this.adj.has(a)) this.adj.set(a, new Set()); this.adj.get(a).add(b); };
    for (const [a, b] of idx.adj) { link(a, b); link(b, a); }
    // log id -> [node id, name, ascendancy]. An ascendancy on the places of another one (idx.ascAlt) has log ids and names of its own.
    this.ascNodes = Object.assign({}, idx.asc, ...Object.entries(idx.ascAlt || {}).map(([asc, a]) => Object.fromEntries(Object.entries(a.ids).map(([g, v]) => [g, [v[0], v[1], asc]]))));
    this.altName = Object.fromEntries(Object.entries(idx.ascAlt || {}).map(([asc, a]) => [asc, new Map(Object.values(a.ids).map((v) => [v[0], v[1]]))]));
    this.ascClass = idx.ascClass || {};
    this.ascName = new Map(Object.values(idx.asc || {}).map((a) => [a[0], a[1]]));
    this.setBuilds(builds);
  }

  // The name of an ascendancy node: nameOf(node id, ascendancy).
  nameOf(id, ascendancy) { const own = this.altName[ascendancy]; return (own && own.get(id)) || this.ascName.get(id); }

  // Called again after the guides are refreshed. The trees stay while the number of players is the same.
  setBuilds(builds) {
    this.builds = builds;
    this.starts = builds.map((b) => this.startIdx[b.className]);
    this.guide = builds.map((b) => new Set(b.phases.flatMap(nodesOf)));
    this.ascNames = builds.map((b) => new Set(b.phases.flatMap((ph) => ph.ascendancy || []).map(lower)));
    if (!this.taken || this.taken.length !== builds.length) this.reset();
  }

  reset() {
    for (const field of ['taken', 'asc', 'ascIds']) this[field] = this.builds.map(() => new Set());
  }

  // The players a line can belong to. only: the one in the game when two characters belong to one person, else -1 (src/main/onePlays.js).
  inGame() { const all = this.builds.map((_, i) => i); return this.only >= 0 && this.only < all.length ? [this.only] : all; }

  // The player whose ascendancy or class the node belongs to. The guide's node names decide between two players.
  ascPlayer(ascendancy, name) {
    const cls = this.ascClass[ascendancy], nm = lower(name), all = this.inGame();
    for (const fits of [(i) => this.builds[i].ascendancy === ascendancy, (i) => this.builds[i].className === cls]) {
      const hit = all.filter(fits), named = hit.filter((i) => this.ascNames[i].has(nm));
      if (hit.length === 1) return hit[0];
      if (named.length) return named[0];
      if (hit.length) return hit[0];
    }
    return -1;
  }

  // True when a node is next to the class start or to a taken node of the player.
  connects(i, id) {
    for (const n of this.adj.get(id) || []) if (n === this.starts[i] || this.taken[i].has(n)) return true;
    return false;
  }

  // One line of the log. kind: 'allocated' | 'unallocated'. Returns the player index the change applied to, or -1.
  apply(kind, stringId, name) {
    const id = this.sid[stringId];
    if (id === undefined || id === null) return this.applyAscendancy(kind === 'allocated', String(stringId).trim(), String(name || '').trim());
    return this.applyPassive(kind !== 'unallocated', id);
  }

  // A new node goes to the one player it touches. Several players or none: to the one whose guide has it. No single player is left: -1, and no tree changes.
  // A node that a player has already is not added again.
  applyPassive(add, id) {
    const players = this.inGame(), holder = players.find((i) => this.taken[i].has(id));
    if (!add) {
      if (holder === undefined) return -1;
      this.taken[holder].delete(id);
      return holder;
    }
    if (holder !== undefined) return -1;
    const near = players.filter((i) => this.connects(i, id));
    const fits = near.length === 1 ? near : (near.length ? near : players).filter((i) => this.guide[i].has(id));
    if (fits.length !== 1) return -1;
    this.taken[fits[0]].add(id);
    return fits[0];
  }

  applyAscendancy(add, stringId, name) {
    const own = this.ascNodes[stringId];
    if (own) {
      const i = this.ascPlayer(own[2], own[1]);
      if (i < 0) return -1;
      const ids = this.ascIds[i];
      if (add) { ids.add(own[0]); this.asc[i].add(own[1]); return i; }
      ids.delete(own[0]);
      // Two nodes can share a name. The name stays while one of them is taken.
      if (![...ids].some((n) => this.nameOf(n, own[2]) === own[1])) this.asc[i].delete(own[1]);
      return i;
    }
    // An id the tree data does not hold: by the guide's names.
    const i = this.inGame().find((k) => this.ascNames[k].has(lower(name)));
    if (i === undefined) return -1;
    if (add) this.asc[i].add(name); else this.asc[i].delete(name);
    return i;
  }
}

module.exports = { PassiveTracker, nodeName };
