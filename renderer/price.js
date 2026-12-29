'use strict';
// Shows the stack of price check cards sent by the main process: one card per copied item, in the order the
// checks were asked for. Cards fill a column from the top. The next column starts when a card does not fit
// (priceLayout.js). The window covers every column and passes clicks to the game except on each card's top row and
// bottom row, where its buttons are. The page reports where the cards and those rows are. The main process
// follows the pointer and switches the window between taking clicks and passing them on.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A line that starts with a short label ("Carries: ...") is drawn as a label and its text.
const LABEL = /^([A-Z][A-Za-z ]{1,13}): (.+)$/;
// Why no price was measured, and what to look at before listing: texts of src/priceShow.js in the warning colour.
const WARN = / No price was measured\.|^Waiting: the trade site takes no search |^Open the trade search before listing\.$/;
// The level of the confidence has a colour. A card that says Skip has none.
const LEVEL = /^(Low|Medium|High)\.(.*)$/, TONE = { Low: ' class="lv warn"', Medium: ' class="lv"', High: ' class="lv good"' };
function line(l, plain) {
  const m = LABEL.exec(l), v = m && m[1] === 'Confidence' && plain !== true && LEVEL.exec(m[2]), warn = WARN.test(l) ? ' warn' : '';
  return m ? '<div class="kv' + warn + (v && v[1] === 'Low' ? ' low' : '') + '"><span class="k">' + esc(m[1]) + '</span><span>' + (v ? '<span' + TONE[v[1]] + '>' + v[1] + '.</span>' + esc(v[2]) : esc(m[2])) + '</span></div>' : '<div' + (warn && ' class="warn"') + '>' + esc(l) + '</div>';
}

const stack = document.getElementById('stack');
const cards = new Map(); // id -> { el, json, due, late, done }
// The searches that are left: one line at the lower edge of the newest card, the last one of its column (priceBudget.js). It lies over the
// EDGE px without text at that edge and LEFT_H px under the card. Those are kept free in every column, so it moves no card and no button. It
// counts down while cards are on screen.
const LEFT_H = 20, EDGE = 12;
const left = document.getElementById('left');
let budget = null, budgetAt = 0, budgetTick = null;
const runs = () => (window.performance ? window.performance.now() : Date.now()); // a change of the system clock does not move it
function drawLeft() {
  const l = budget && window.priceBudget.line(budget, runs() - budgetAt);
  left.hidden = !l;
  if (!l) return;
  left.className = 'left' + (l.warn ? ' warn' : '');
  if (left.textContent !== l.text) left.textContent = l.text;
}
function setBudget(b) {
  budget = b || null;
  budgetAt = runs();
  if (budget && !budgetTick) budgetTick = setInterval(drawLeft, 250);
  if (!budget && budgetTick) { clearInterval(budgetTick); budgetTick = null; }
  drawLeft();
}
let order = [];          // ids in the order the main process sent them
let frame = { maxH: 600, maxCols: 1, dir: 'left', colW: 520 };

// A button acts when the mouse button goes down on it. A click event needs the press and the release on the same
// element, and the release can be lost when the window stops taking clicks in between. The click of a press that acted is
// dropped, also after a long press. A second press within half a second is dropped.
// Returns the press as a function: the main process presses Details and the copy button with it (onPricePress). go.event(e, when): the same for
// an event of the page, also for one beside the button (buttonsOf).
function press(el, kind, id, run) {
  let at = 0, down = false;
  const go = (when) => { const now = Date.now(); if (now - at < 500) return; at = now; run(when); }; // when: the time of the press
  go.event = (e, when) => {
    if (toldBefore(e, when, kind, id)) { at = Date.now(); return; }
    mine = { at: when, kind, id };
    go(when);
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const when = pressTime(e);
    down = true;
    (pressAt(e, when, true) || go).event(e, when);
  });
  el.addEventListener('click', (e) => { if (e.button > 0) return; if (down) { down = false; return; } run(Date.now()); });
  return go;
}
// The time of an event. A busy page gets its events late.
const pressTime = (e) => Date.now() - (e.timeStamp > 0 && window.performance ? Math.round(Math.max(0, Math.min(5000, performance.now() - e.timeStamp))) : 0);
// The clipboard helper reads the mouse button too, and the main process acts for its line when the page had no event of the press
// (src/main/pricePress.js). It tells the page of a press it acted for, with its place and time. The page's own event of that press is
// dropped when it comes later, also when a new layout put another button there. The times are those of pricePress.js.
const SAME_MS = 400, ANY_MS = 70, PLACE = 12, LAG_MS = 60;
let told = null; // the last press the main process acted for: { from, to, kind, id, x, y }. null: the page had its event
let mine = null; // the last press of this page: { at, kind, id }. null: the main process told of it too
const apart = (t, at) => Math.max(0, t.from - at, at - t.to);
function toldBefore(e, when, kind, id) {
  const t = told, ms = t ? apart(t, when) : 0;
  const same = !!t && (ms <= ANY_MS || (ms <= SAME_MS && ((t.kind === kind && t.id === id) || Math.hypot(e.clientX - t.x, e.clientY - t.y) <= PLACE)));
  if (same) told = null;
  return same;
}
// A button says for some seconds what its press did. It keeps its width meanwhile. Else the closing line fits beside a shorter
// word, the card is lower for that time, and the next card lies over it when the word is gone.
function sayOn(b, text) { b.style.minWidth = b.getBoundingClientRect().width + 'px'; b.textContent = text; }
function sayEnd(b, text) { b.style.minWidth = ''; b.textContent = text; }
function build(id) {
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = '<div class="box"><div class="hd"><span class="ttl"></span><button class="x" title="Close">x</button></div><div class="mid"><div class="sub"></div>' +
    '<div class="verdict"></div><div class="up"></div><div class="lines"></div><div class="base"></div><div class="eta"></div><div class="rows"></div><div class="rest"></div></div>' +
    '<div class="ft"><button class="btn">Trade search</button><button class="btn2 craft">Craft</button><button class="btn2 copy"></button><button class="btn2 more">Details</button><button class="btn one"></button><button class="btn two"></button><span class="foot"></span></div></div>';
  const did = (kind, at) => { if (window.overlay.priceDid) window.overlay.priceDid({ id, kind, at }); }; // for the log. The button acts here
  const on = (sel, kind, run) => { el.press[kind] = press(el.querySelector(sel), kind, id, run); };
  el.press = {};
  on('.x', 'close', (at) => window.overlay.priceClose(id, at));
  on('.btn', 'open', (at) => { sayOn(el.querySelector('.btn'), 'Opening'); window.overlay.priceOpen(id, at); });
  on('.copy', 'copy', (at) => {
    const c = cards.get(id), note = c && c.last && c.last.note;
    if (!note) return;
    did('copy', at);
    window.overlay.act({ type: 'copy', text: note, label: note });
    clearTimeout(c.copyTimer);
    copyLabel(c, 'Copied');
    c.copyTimer = setTimeout(() => { c.copyTimer = 0; copyLabel(c); if (cards.has(id)) place(); }, 3000); // a new note has another width: the places are reported again
  });
  on('.craft', 'craft', (at) => window.overlay.priceCraft(id, at));
  for (const kind of ['one', 'two']) on('.' + kind, kind, (at) => did(kind, at)); // the answers of a question: the main process acts
  on('.more', 'more', (at) => { const c = cards.get(id); if (!c || !c.last) return; did('more', at); c.open = !c.open; c.h = 0; fill(c, c.last); place(); });
  stack.appendChild(el);
  return el;
}
const part = (c, sel) => c.el.querySelector(sel);
// The copy button has the text the game takes for a price note. After a press it says so for 3 seconds.
function copyLabel(c, said) {
  const b = part(c, '.copy'), note = (c.last && c.last.note) || '';
  b.style.display = note ? '' : 'none';
  if (said) sayOn(b, said); else if (!c.copyTimer) sayEnd(b, 'Copy ' + note);
  b.title = 'Copies the price note. Paste it as the note of the item in the stash.';
}
function etaText(c) {
  const left = c.due - Date.now();
  const secs = Math.max(1, Math.ceil(left / 1000));
  const late = left < -1500;
  part(c, '.eta').textContent = late ? 'Measured price is taking longer than estimated.' : 'Measured price in about ' + secs + (secs === 1 ? ' second.' : ' seconds.');
  return late;
}
// The card opens in its short form: r.brief and the searched lines. Details shows every line.
function fill(c, r) {
  c.last = r;
  const all = c.open || !r.done || !r.brief;
  const lines = (all ? r.lines : r.brief) || [];
  const picks = (r.picks || []).filter((p) => all || !p.off);
  const baseLines = r.base ? (all || !r.base.brief ? r.base.lines : r.base.brief) || [] : [];
  const hidden = r.done && r.brief && (r.brief.join('\n') !== (r.lines || []).join('\n') || !!r.rest || (r.picks || []).some((p) => p.off) ||
    !!(r.base && r.base.brief && r.base.brief.length < (r.base.lines || []).length));
  part(c, '.ttl').textContent = r.name || '';
  part(c, '.sub').textContent = r.sub || '';
  const head = part(c, '.verdict');
  head.textContent = r.head || '';
  head.className = 'verdict k-' + String(r.kind || 'none').replace(/\W/g, '');
  part(c, '.up').textContent = r.up || ''; // an upgrade for the build. It stays in the short form
  part(c, '.lines').innerHTML = lines.map((l) => line(l, r.kind === 'skip')).join('');
  // Craft base check: a heading and its lines. No block when the item is no craft base.
  const base = part(c, '.base');
  base.className = 'base' + (r.base ? ' b-' + String(r.base.level || '').replace(/\W/g, '') : '');
  base.style.display = r.base ? '' : 'none';
  base.innerHTML = r.base ? '<div class="bh">' + esc(r.base.head) + '</div><div class="bl">' + baseLines.map((l) => line(l)).join('') + '</div>' : '';
  part(c, '.rows').innerHTML = picks.map((p) => '<div class="row' + (p.off ? ' off' : '') + '"><span class="l">' + esc(p.label) + '</span><span class="p">' + esc(p.min) + '</span></div>').join('');
  part(c, '.rest').textContent = all ? r.rest || '' : '';
  copyLabel(c);
  part(c, '.craft').style.display = r.craft ? '' : 'none';
  part(c, '.more').style.display = hidden ? '' : 'none';
  part(c, '.more').textContent = c.open ? 'Less' : 'Details';
  part(c, '.btn').style.display = r.url ? '' : 'none';
  part(c, '.foot').textContent = r.foot || '';
  // "No item read": a title with the close button and one line. No verdict and no bottom row. still: a card of the gear capture, with no close button.
  part(c, '.x').style.display = r.still ? 'none' : '';
  c.still = !!r.still;
  head.style.display = r.notice ? 'none' : '';
  const asks = r.asks || [];
  for (const kind of ['one', 'two']) { const a = asks.find((x) => x.kind === kind); part(c, '.' + kind).style.display = a ? '' : 'none'; part(c, '.' + kind).textContent = a ? a.label : ''; }
  part(c, '.ft').style.display = r.notice && !asks.length ? 'none' : '';
  c.done = !!r.done;
  const eta = part(c, '.eta');
  if (r.eta != null) {
    c.due = Date.now() + r.eta;
    eta.style.display = '';
    c.late = etaText(c);
  } else {
    c.due = 0;
    c.late = false;
    eta.style.display = 'none';
    eta.textContent = '';
  }
}
// A press beside a button, in the press area of it (buttonsOf), acts as one on the button. A press far from every button is reported. On a
// button row it shows in the log that the row took the click. Elsewhere, also on the lines of a card that moved up, it comes in the half
// second after a press on a close button: the window takes clicks a little longer then.
document.addEventListener('pointerdown', (e) => {
  if (e.target && e.target.closest && e.target.closest('button')) return;
  const when = pressTime(e), go = e.button > 0 ? null : pressAt(e, when);
  if (go) go.event(e, when); else if (!toldBefore(e, when)) window.overlay.priceMiss(when, Math.round(e.clientX), Math.round(e.clientY));
});
const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
// The press areas of a card's buttons. The page and the clipboard helper's line (src/pricePointer.js, buttonAt) use the same ones: they go
// with the layout. An area is the button, SIDE px to its left and right and the full height of its row, with the ROW_PAD px round the row
// where the window takes clicks. The border between two buttons is the middle of the gap. No area leaves the box of the card. A button that is
// cut off by the row or the card has none. Each entry: the button, its row, and what cuts it off.
const BUTTONS = { close: ['.x', '.hd', '.box'], open: ['.btn', '.ft', '.ft'], craft: ['.craft', '.ft', '.ft'], copy: ['.copy', '.ft', '.ft'], more: ['.more', '.ft', '.ft'], one: ['.one', '.ft', '.ft'], two: ['.two', '.ft', '.ft'] };
const SIDE = 14, ROW_PAD = 6; // ROW_PAD: as in src/pricePointer.js
function buttonsOf(c) {
  const all = [], out = {}, box = rect(part(c, '.box'));
  for (const [kind, [sel, line, cut]] of Object.entries(BUTTONS)) {
    if (part(c, sel).style.display === 'none' || part(c, line).style.display === 'none') continue;
    const b = rect(part(c, sel)), r = rect(part(c, line)), k = rect(part(c, cut)), l = Math.max(b.x, k.x), t = Math.max(b.y, k.y), x = Math.min(b.x + b.w, k.x + k.w), y = Math.min(b.y + b.h, k.y + k.h);
    if (x > l && y > t) all.push({ kind, l, t, x, y, al: Math.max(box.x, l - SIDE), at: Math.max(box.y, Math.min(t, r.y - ROW_PAD)), ax: Math.min(box.x + box.w, x + SIDE), ay: Math.min(box.y + box.h, Math.max(y, r.y + r.h + ROW_PAD)) });
  }
  all.forEach((p, i) => all.slice(i + 1).forEach((q) => {
    if (p.al >= q.ax || q.al >= p.ax || p.at >= q.ay || q.at >= p.ay) return;
    if (p.t < q.y && q.t < p.y) { const [a, b] = p.l < q.l ? [p, q] : [q, p], m = Math.round((a.x + b.l) / 2); a.ax = Math.min(a.ax, m); b.al = Math.max(b.al, m); } // side by side
    else { const [a, b] = p.t < q.t ? [p, q] : [q, p], m = Math.round((a.y + b.t) / 2); a.ay = Math.min(a.ay, m); b.at = Math.max(b.at, m); } // on two lines of the row
  }));
  for (const a of all) out[a.kind] = { x: a.al, y: a.at, w: a.ax - a.al, h: a.ay - a.at };
  return out;
}
// The press of the button an event belongs to, or null. As in pricePress.js the layout that was on screen LAG_MS before the press goes first: the
// user saw that one. A card that is gone does not count. old: only the layouts before the present one.
let layouts = []; // { cards, until }: the reported places, oldest first. until: the time a newer one came, 0 for the present one
function pressAt(e, when, old) {
  const x = e.clientX, y = e.clientY;
  for (const l of layouts) {
    if (l.until ? l.until <= when - LAG_MS : old) continue;
    for (const z of l.cards) for (const kind of Object.keys(z.buttons)) {
      const b = z.buttons[kind], c = cards.get(z.id);
      if (c && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return c.el.press[kind];
    }
  }
  return null;
}
// The card the pointer is on, from the main process. 0: none. While it is on a card, that card and the ones before it stay and keep
// their height, their form and the place of their button row. A result with fewer or more lines moves no button from under the
// pointer then. With no room for another card the oldest finished one leaves, and only the card under the pointer keeps its place.
// The cards are laid out again when the pointer leaves.
let over = 0;
let pinned = false; // the last layout was made for the pointer
const FRESH_MS = 3000; // a result is on screen for this long before its card can be left out for lack of room
function keep(c, on) {
  c.kept = !!on;
  c.el.classList.toggle('keep', c.kept);
  c.el.style.height = on ? c.h + 'px' : '';
  part(c, '.ft').style.height = on ? c.fh + 'px' : '';
}
// Puts every card in its column and reports the result. Each card is measured in its full form and its short form.
function place() {
  const list = order.map((id) => cards.get(id)).filter(Boolean);
  const items = list.map((c) => {
    keep(c, false);
    c.el.style.display = '';
    c.el.style.width = frame.colW + 'px';
    c.el.classList.remove('short');
    const lines = part(c, '.lines');
    lines.style.maxHeight = '';
    lines.style.overflow = '';
    let full = c.el.offsetHeight;
    // A card taller than the screen: its lines are cut, so the bottom row with the buttons stays on screen.
    if (full > frame.maxH) {
      lines.style.maxHeight = Math.max(40, lines.offsetHeight - (full - frame.maxH)) + 'px';
      lines.style.overflow = 'hidden';
      full = c.el.offsetHeight;
    }
    c.el.classList.add('short');
    const short = c.el.offsetHeight;
    c.el.classList.remove('short');
    const notice = !!(c.last && c.last.notice);
    if (!c.done) c.shownAt = 0;
    return { full, short: notice ? full : short, done: c.done, open: !!c.open, notice, fresh: c.done && !notice && !(c.shownAt && Date.now() - c.shownAt >= FRESH_MS) };
  });
  // With no room for the held cards at the kept heights the cards are laid out as they are.
  const last = over ? order.indexOf(over) : -1;
  let out = null, held = () => false; // held: the cards that keep their height
  if (last >= 0) {
    const on = list.map((c, i) => i > last || !c.out); // a card before it that was left out stays out
    out = window.priceLayout.columns(items.map((it, i) => (i <= last && list[i].h ? Object.assign({}, it, { full: list[i].h, short: list[i].h, held: true }) : it)).filter((_, i) => on[i]), frame.maxH, frame.maxCols);
    const at = out.pos.slice();
    out.pos = on.map((x) => (x ? at.shift() : null));
    held = (i) => i <= last;
    const mine = list[last].h ? list[last].pos : null, now = out.pos[last];
    // A card has no room while an older finished one stands before the pointer, or the card under the pointer would move: only that
    // card keeps its place. The oldest finished card leaves, the others go around it.
    const older = out.pos.some((x, i) => !x && !items[i].notice) && items.some((it, i) => i < last && it.done && !it.fresh && out.pos[i]);
    if (mine && (older || !now || now.col !== mine.col || now.y !== mine.y)) {
      out = window.priceLayout.columns(items.map((it, i) => (i === last ? Object.assign({}, it, { full: list[i].h, short: list[i].h, held: true, at: mine }) : Object.assign({ was: list[i].h ? list[i].pos : null }, it))), frame.maxH, frame.maxCols);
      held = (i) => i === last;
    }
    if (out.cols > frame.maxCols || !out.pos.every((x, i) => x || !held(i) || !on[i])) out = null;
  }
  pinned = !!out;
  if (!out) { out = window.priceLayout.columns(items, frame.maxH, frame.maxCols); held = () => false; }
  const zones = [], hidden = [];
  list.forEach((c, i) => {
    const p = out.pos[i];
    c.out = !p;
    c.pos = p;
    if (!p) { c.el.style.display = 'none'; c.h = 0; if (!items[i].fresh) hidden.push(order[i]); return; } // a new result comes back when room is free
    if (c.done && !c.shownAt) { c.shownAt = Date.now(); setTimeout(place, FRESH_MS + 50); }
    const same = held(i) && c.h > 0;
    if (!same) c.short = p.short;
    c.el.classList.toggle('short', c.short);
    const h = c.short ? items[i].short : items[i].full, fh = part(c, '.ft').offsetHeight;
    if (!same) { c.h = h; c.fh = fh; }
    keep(c, same && (h !== c.h || fh !== c.fh));
    // Column 0 is beside the game's panel: at the right edge when the columns go left, at the left edge otherwise.
    c.el.style.left = (frame.dir === 'left' ? (frame.maxCols - 1 - p.col) * frame.colW : p.col * frame.colW) + 'px';
    c.el.style.top = p.y + 'px';
  });
  const newest = list.filter((c) => c.pos).pop();
  if (newest) {
    left.style.left = newest.el.style.left;
    left.style.top = Math.max(...list.filter((c) => c.pos && c.pos.col === newest.pos.col).map((c) => c.pos.y + c.h)) - EDGE + 'px';
    left.style.width = frame.colW - 12 + 'px';
  }
  list.forEach((c, i) => { if (out.pos[i]) zones.push({ id: order[i], box: rect(part(c, '.box')), rows: c.still ? [] : [rect(part(c, '.hd')), rect(part(c, '.ft'))], buttons: buttonsOf(c) }); });
  const at = Date.now();
  if (layouts.length) layouts[layouts.length - 1].until = at;
  layouts = layouts.filter((l) => l.until > at - 5000).concat({ cards: zones, until: 0 }); // a busy page gets its events up to 5 seconds late (pressTime)
  window.overlay.priceZones({ cards: zones, hidden, at });
}

// The pointer went on a card, from one card to another, or off the cards. Off the cards it can be on its way to another one: they keep their
// places for LEAVE_MS more.
const LEAVE_MS = 300;
let leaving = 0;
function setOver(id) { over = id; if (pinned) place(); }
window.overlay.onPriceOver((id) => { clearTimeout(leaving); if (Number(id)) setOver(Number(id)); else leaving = setTimeout(() => setOver(0), LEAVE_MS); });

// The main process answers a press on the trade search button. The button shows the answer for 3 seconds.
// back: the press belonged to another button, the label comes back at once.
const OPENED = { ok: 'Opened', fail: 'Did not open', none: 'No link' }; // no longer than the label: the button keeps its width (sayOn)
window.overlay.onPriceOpened((r) => {
  const c = r && cards.get(r.id);
  if (!c) return;
  const b = part(c, '.btn');
  if (r.state === 'back') { sayEnd(b, 'Trade search'); return; }
  sayOn(b, OPENED[r.state] || OPENED.fail);
  clearTimeout(c.btnTimer);
  c.btnTimer = setTimeout(() => sayEnd(b, 'Trade search'), 3000);
});

// The main process acts for a press the clipboard helper reported: { id, kind, x, y, from, to }. from, to: the press was made in this time.
// Details and the copy button act here. An event of this page that came before was the same press.
if (window.overlay.onPricePress) window.overlay.onPricePress((p) => {
  const c = p && cards.get(p.id), now = Date.now(), t = { from: p.from || now, to: p.to || now, kind: p.kind, id: p.id, x: p.x, y: p.y };
  const ms = mine ? apart(t, mine.at) : 0, had = !!mine && (ms <= ANY_MS || (ms <= SAME_MS && mine.kind === p.kind && mine.id === p.id));
  mine = null;
  if (had) return;
  told = t;
  if (!c) return;
  if (p.kind === 'open') sayOn(part(c, '.btn'), 'Opening');
  else if ((p.kind === 'more' || p.kind === 'copy') && c.el.press[p.kind]) c.el.press[p.kind](t.to);
});

window.overlay.onPrice((m) => {
  const list = (m && m.cards) || [];
  if (m && m.maxH) frame = { maxH: m.maxH - (m.budget ? LEFT_H : 0), maxCols: Math.max(1, m.maxCols | 0), dir: m.dir === 'right' ? 'right' : 'left', colW: m.colW || 520 };
  order = list.map((r) => r.id);
  if (!list.length) over = 0;
  for (const [id, c] of cards) if (!order.includes(id)) { c.el.remove(); cards.delete(id); }
  for (const r of list) {
    let c = cards.get(r.id);
    if (!c) { c = { el: build(r.id), json: '', due: 0, late: false, done: false }; cards.set(r.id, c); }
    const json = JSON.stringify(r);
    if (json !== c.json) { c.json = json; fill(c, r); }
  }
  place();
  setBudget(m && m.budget);
});
if (window.overlay.onPriceBudget) window.overlay.onPriceBudget((b) => { if (order.length) setBudget(b); });
// Countdowns to the measured prices. A card whose text changes length is laid out again.
setInterval(() => {
  let moved = false;
  for (const c of cards.values()) { if (!c.due) continue; const late = etaText(c); if (late !== c.late) { c.late = late; moved = true; } }
  if (moved) place();
}, 250);
