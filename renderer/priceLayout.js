'use strict';
// Where each card of the price window goes. Loaded by the page (window.priceLayout) and by the tests (require).
//
// Cards fill a column from the top in the order they were asked for. A card that does not fit under the last one
// starts the next column. With more columns than the screen has room for:
//   1. a message ("No item read") is left out;
//   2. unfinished cards are drawn in the short form (name, estimate, buttons), newest first;
//   3. then finished cards are drawn in the short form (name, verdict, buttons), oldest first;
//   4. then the oldest finished cards are left out, one at a time, those with open details last;
//   5. then the newest cards are left out. They are queued and come back when room is free.
// A result that came a moment ago (fresh) stays: a queued card is left out before it. The card under the pointer and the ones
// before it (held) stay too: they are left out last.
// items: [{ full, short, done, open, notice, fresh, held, at, was }] with the two heights in pixels. open: the user opened the details,
// the card is never drawn short. notice: a message. Returns { pos, cols, height }.
// pos[i]: { col, y, short } or null for a card that is left out. Column 0 is the first column.
// at: { col, y } of a card that is fixed, the one under the pointer. The others go around it then: each one keeps its last place (was)
// when that is free, else it takes the first free one. With too little room for the last places every card takes the first free one.
(function (root) {
  function around(items, maxH, mode, stay) {
    const pos = items.map(() => null), used = [];
    const high = (i) => Math.max(1, mode[i] === 'short' ? items[i].short : items[i].full);
    const free = (col, y, h) => (y === 0 || y + h <= maxH) && !used.some((u) => u.col === col && y < u.y + u.h && u.y < y + h);
    const put = (i, p) => { pos[i] = { col: p.col, y: p.y, short: mode[i] === 'short' }; used.push({ col: p.col, y: p.y, h: high(i) }); };
    const open = (i) => !pos[i] && mode[i] !== 'out';
    items.forEach((it, i) => { if (it.at) put(i, it.at); });
    if (stay) items.forEach((it, i) => { if (open(i) && it.was && free(it.was.col, it.was.y, high(i))) put(i, it.was); });
    items.forEach((it, i) => {
      for (let col = 0; open(i); col++) {
        const y = [0].concat(used.filter((u) => u.col === col).map((u) => u.y + u.h)).sort((a, b) => a - b).find((t) => free(col, t, high(i)));
        if (y !== undefined) put(i, { col, y });
      }
    });
    return { pos, cols: Math.max(0, ...used.map((u) => u.col + 1)), height: Math.max(0, ...used.map((u) => u.y + u.h)) };
  }
  function fill(items, maxH, mode) {
    const pos = [];
    let col = 0, y = 0, height = 0, any = false;
    for (let i = 0; i < items.length; i++) {
      if (mode[i] === 'out') { pos.push(null); continue; }
      const short = mode[i] === 'short';
      const h = Math.max(1, short ? items[i].short : items[i].full);
      if (any && y > 0 && y + h > maxH) { col++; y = 0; }
      pos.push({ col, y, short });
      y += h;
      any = true;
      if (y > height) height = y;
    }
    return { pos, cols: any ? col + 1 : 0, height };
  }
  function columns(items, maxH, maxCols) {
    const n = items.length;
    const mode = new Array(n).fill('full');
    maxCols = Math.max(1, maxCols | 0);
    const can = (k) => mode[k] === 'full' && !items[k].open && !items[k].at && items[k].short < items[k].full;
    const fixed = items.some((it) => it.at);
    const lay = () => {
      if (!fixed) return fill(items, maxH, mode);
      const out = around(items, maxH, mode, true);
      return out.cols <= maxCols ? out : around(items, maxH, mode, false);
    };
    for (let guard = 0; guard < n * 3 + 3; guard++) {
      const out = lay();
      if (out.cols <= maxCols) return out;
      let i = items.findIndex((it, k) => it.notice && mode[k] !== 'out');
      if (i >= 0 && n > 1) { mode[i] = 'out'; continue; }
      i = -1;
      for (let k = n - 1; k >= 0; k--) if (!items[k].done && can(k)) { i = k; break; }
      if (i < 0) i = items.findIndex((it, k) => it.done && can(k));
      if (i >= 0) { mode[i] = 'short'; continue; }
      const free = (f) => (it, k) => mode[k] !== 'out' && !it.held && f(it), old = (f) => items.findIndex(free(f)), newest = (f) => items.map(free(f)).lastIndexOf(true);
      i = old((it) => it.done && !it.open && !it.fresh);
      if (i < 0 && old((it) => it.fresh) >= 0) i = newest((it) => !it.done);
      if (i < 0) i = old((it) => it.done && !it.open);
      if (i < 0) i = old((it) => it.done);
      if (i < 0) i = newest(() => true);
      if (i < 0) i = mode.reduce((last, m, k) => (m === 'out' || items[k].at ? last : k), -1);
      if (i < 0 || mode.filter((m) => m !== 'out').length <= 1) return out;
      mode[i] = 'out';
    }
    return lay();
  }
  const api = { columns };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.priceLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
