'use strict';
// Where the pointer is on the price window. The window covers the whole stack of cards. The page reports each
// card's box, its two button rows and the press areas of its buttons in window coordinates. The main process compares them with the pointer.
const ROW_PAD = 6; // the window takes clicks this far outside a button row. The press areas reach as far (renderer/price.js, buttonsOf)
const BOX_PAD = 4;
const CARDS = 64;  // cards read from one report at most
const BUTTONS = ['open', 'craft', 'copy', 'more', 'close', 'one', 'two']; // Trade search, Craft, the copy button, Details, Close, the two answers of a question

const rect = (r) => (r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0 ? { x: r.x, y: r.y, w: r.w, h: r.h } : null);
// The page's report, checked. null when it is not usable.
function cleanZones(z) {
  if (!z || !Array.isArray(z.cards)) return null;
  const cards = [];
  for (const c of z.cards.slice(0, CARDS)) {
    const box = c && rect(c.box);
    if (box) cards.push({ id: Number(c.id) || 0, box, rows: (Array.isArray(c.rows) ? c.rows : []).slice(0, 4).map(rect).filter(Boolean),
      buttons: BUTTONS.map((kind) => { const r = rect(c.buttons && c.buttons[kind]); return r && Object.assign(r, { kind }); }).filter(Boolean) });
  }
  return { cards };
}
// cursor: screen point. bounds: window bounds on the screen. Returns over (pointer on a card, the stack stays open),
// hover (pointer on a button row or a press area, the window takes clicks), row (0 the top row, 1 the bottom row with the trade
// search button, -1 no row) and id (the card, 0 for none). With no report the window takes no clicks.
function pointerState(cursor, bounds, zones) {
  const x = cursor.x - bounds.x, y = cursor.y - bounds.y;
  const inside = (r, pad) => !!r && x >= r.x - pad && x < r.x + r.w + pad && y >= r.y - pad && y < r.y + r.h + pad;
  let over = false, hover = false, row = -1, id = 0;
  for (const c of (zones && zones.cards) || []) {
    const i = c.rows.findIndex((r) => inside(r, ROW_PAD)), b = i < 0 && c.buttons.find((r) => inside(r, 0));
    if (i >= 0 || b) { hover = true; row = b ? (b.kind === 'close' ? 0 : 1) : i; id = c.id; break; }
    if (inside(c.box, BOX_PAD)) { over = true; id = c.id; }
  }
  return { over: over || hover, hover, row, id };
}
// The button at a place of the window: { kind, id, box }, or null. box: its press area. The page takes its own presses with the same areas.
function buttonAt(p, zones) {
  for (const c of (zones && zones.cards) || []) {
    const b = c.buttons.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
    if (b) return { kind: b.kind, id: c.id, box: b };
  }
  return null;
}
// Tells when the pointer counts as on a card. It counts from its first movement on a card, also when a card comes under a
// pointer that lies still. It counts until it leaves the cards or the window closes.
//   start(p)      the window opens and the pointer is at p
//   see(p, over)  the next look: the pointer is at p, over: a card is there. Returns true while it counts.
function makePointer() {
  let last = null, counts = false;
  return {
    start(p) { last = p ? { x: p.x, y: p.y } : null; counts = false; },
    see(p, over) {
      const moved = !!last && (p.x !== last.x || p.y !== last.y);
      last = { x: p.x, y: p.y };
      counts = !!over && (counts || moved);
      return counts;
    }
  };
}

module.exports = { cleanZones, pointerState, buttonAt, makePointer };
