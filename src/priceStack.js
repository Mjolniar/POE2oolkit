'use strict';
// The price window's cards, the order checks run in, and the store of finished results. No Electron in this file.
//
// Each copied item has one card. Cards stand in the order they were asked for. One trade-site check runs at a time,
// oldest queued card first. A finished result is stored under the item's copied text.
// A request for an item (decide):
//   ignore  the item is queued or running. The request is dropped.
//   shown   its card is on screen with a kept result. The card stays.
//   retry   its card is on screen with a result that was not kept (failed or partial). The card is replaced.
//   stored  its result is in the store and under STORE_MS old. It is shown again with no search.
//   new     a check is queued.
const STORE_MS = 30 * 60 * 1000; // a stored result is shown again for this long
const STORE_MAX = 300;           // stored results at most
const CARD_MAX = 24;             // cards on screen at most

function makeStack(opt) {
  const storeMs = (opt && opt.storeMs) || STORE_MS;
  const storeMax = (opt && opt.storeMax) || STORE_MAX;
  const cardMax = (opt && opt.cardMax) || CARD_MAX;
  const cards = [];
  const kept = new Map(); // item text -> { at, ...entry }
  let seq = 0;

  const get = (id) => cards.find((c) => c.id === id) || null;
  const byKey = (key) => cards.find((c) => c.key === key) || null;
  const pending = (c) => c.state === 'queued' || c.state === 'running';
  function remove(id) {
    const i = cards.findIndex((c) => c.id === id);
    return i < 0 ? null : cards.splice(i, 1)[0];
  }
  // Adds a card at the end. With the stack full the oldest finished card leaves, the card under the pointer (opt.held) stays.
  // Returns null when no card can leave: the request is not taken.
  function add(card) {
    if (cards.length >= cardMax) {
      const held = opt && opt.held ? opt.held() : 0, old = cards.find((c) => c.state === 'done' && c.id !== held);
      if (!old) return null;
      remove(old.id);
    }
    card.id = ++seq;
    if (!card.state) card.state = 'queued';
    cards.push(card);
    return card;
  }
  const store = {
    get(key, now) {
      const e = kept.get(key);
      if (!e) return null;
      if (now - e.at >= storeMs) { kept.delete(key); return null; }
      return e;
    },
    put(key, entry, now) {
      kept.delete(key); // a new result moves to the end
      kept.set(key, Object.assign({}, entry, { at: now }));
      while (kept.size > storeMax) kept.delete(kept.keys().next().value);
    },
    drop(key) { kept.delete(key); },
    get size() { return kept.size; }
  };
  function decide(key, now) {
    const c = byKey(key);
    if (c) return { kind: pending(c) ? 'ignore' : c.kept ? 'shown' : 'retry', card: c };
    const e = store.get(key, now);
    return e ? { kind: 'stored', entry: e } : { kind: 'new' };
  }
  return {
    cards, get, byKey, add, remove, decide, store,
    clear() { cards.length = 0; },
    // The card whose check runs next: the oldest queued one.
    next() { return cards.find((c) => c.state === 'queued' && !c.cancelled) || null; },
    // Checks that run before this card's check.
    ahead(id) { const i = cards.findIndex((c) => c.id === id); return i < 0 ? 0 : cards.slice(0, i).filter((c) => pending(c) && !c.craft).length; }, // a craft card runs no search
    busy() { return cards.some(pending); }
  };
}

// "12 minutes ago", "1 minute ago", "under a minute ago".
function agoText(ms) {
  const m = Math.floor(ms / 60000);
  return m < 1 ? 'under a minute ago' : m + (m === 1 ? ' minute ago' : ' minutes ago');
}

module.exports = { makeStack, agoText, STORE_MS, STORE_MAX, CARD_MAX };
