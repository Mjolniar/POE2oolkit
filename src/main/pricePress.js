'use strict';
// A press on a button of the price window reaches the program in two ways: the event of the page, and the line of the clipboard
// helper, which reads the mouse button itself (scripts/clipwatch.ps1). A press acts once. The page knows the exact place, so main.js
// lets HEAD_MS pass before it asks for the helper's line: the line acts when the page had no event by then.
//   makePresses({ has, now }) -> { report(zones, at), clear(), page(kind, id, at), helper(p, press) }
//     has(id)            the card is still there
//     report(zones, at)  the page laid out its cards (pricePointer.cleanZones) at that time. Returns the button of a press that waited for
//                        it, or null
//     clear()            no card is left
//     page(kind, id, at) a press the page had at that time. true: it acts. false: the press acted before. Without a kind: a press beside
//                        the buttons
//     helper(p, press)   a press at place p of the window. { kind, id, p, from, to }: this button acts. { same: true }: the press acted
//                        before. { wait: true }: its card was closed a moment ago, the next report decides. { gone: true }: its card is
//                        gone. null: no button is there
// kind: open, craft, copy, more, close, one or two (pricePointer.BUTTONS). A button is its press area in the report: a press beside it counts by both ways.
// press: { from, at, to }. The button went down between from and at, the program heard of it at to. The two ways can report a press late,
// when the page, the helper or the program was busy. So the times of the press are compared. A time that is left out is now.
const { buttonAt } = require('../pricePointer');

const HEAD_MS = 60;   // the page's event of a press comes in this time
const ANY_MS = 70;    // two reports whose times are this close are one press, wherever the pointer went. The fastest two presses in the log are 91 ms apart
const SAME_MS = 400;  // the same for one button of one card, and for one place: a time can be wrong
const PLACE = 12;     // px between the places of two reports of one press
const AGAIN_MS = 500; // a second press on the same button of the same card is dropped for this long, as on the page
const LAG_MS = 60;    // a layout is on screen this long after its report at the latest. The page counts the same (renderer/price.js, pressAt)
const WAIT_MS = 300;  // a press on the close button of a card that is gone waits this long for the next layout
const KEEP_MS = 5000; // presses and layouts are kept this long: a report can come late

const inside = (r, p, pad) => !!r && !!p && p.x >= r.x - pad && p.x < r.x + r.w + pad && p.y >= r.y - pad && p.y < r.y + r.h + pad;

function makePresses({ has, now }) {
  const clock = now || (() => Date.now());
  let reports = []; // { zones, at }: the layouts, oldest first
  let acts = [];    // { from, to, by, kind, id, box, p, twin }: the presses. box: the press area of the button. twin: the other way reported it too
  let wait = null;  // { p, from, to, at }

  const apart = (a, b) => Math.max(0, a.from - b.to, b.from - a.to);
  // The report of the same press by the other way: the nearest in time, the oldest of equal ones.
  function twinOf(by, press, same) {
    const open = acts.filter((a) => a.by !== by && !a.twin).map((a) => ({ a, ms: apart(a, press) })).sort((x, y) => x.ms - y.ms);
    const hit = open.find((x) => x.ms <= ANY_MS) || open.find((x) => x.ms <= SAME_MS && same(x.a));
    return hit ? hit.a : null;
  }
  const again = (kind, id, press) => acts.some((a) => a.kind === kind && a.id === id && apart(a, press) <= AGAIN_MS);
  function boxOf(kind, id) {
    for (const r of reports.slice().reverse()) for (const c of r.zones.cards) { const b = c.id === id && c.buttons.find((x) => x.kind === kind); if (b) return b; }
    return null;
  }
  const start = () => { const t = clock(); acts = acts.filter((a) => t - a.to <= KEEP_MS); if (wait && t - wait.at > WAIT_MS) wait = null; return t; };
  const time = (at, t) => (at > t - KEEP_MS && at < t ? at : t);
  function act(hit, p, press) { wait = null; acts.push({ from: press.from, to: press.to, by: 'helper', kind: hit.kind, id: hit.id, box: hit.box, p, twin: false }); return { kind: hit.kind, id: hit.id, p, from: press.from, to: press.to }; }

  return {
    report(zones, at) {
      const t = start();
      reports.push({ zones, at: time(at, t) });
      reports = reports.filter((r, i) => i === reports.length - 1 || reports[i + 1].at > t - KEEP_MS);
      const hit = wait && buttonAt(wait.p, zones);
      if (hit && hit.kind === 'close' && has(hit.id)) return act(hit, wait.p, wait);
      if (!hit || hit.kind !== 'close') wait = null;
      return null;
    },
    clear() { reports = []; wait = null; },
    page(kind, id, at) {
      const t = start(), when = time(at, t), press = { from: when, to: when }, box = kind ? boxOf(kind, id) : null;
      const twin = twinOf('page', press, (a) => (!!kind && a.kind === kind && a.id === id) || inside(box, a.p, PLACE));
      if (twin) { twin.twin = true; return false; }
      if (kind && again(kind, id, press)) return false;
      const mine = !!wait && (apart(press, wait) <= ANY_MS || !box || inside(box, wait.p, PLACE)); // the helper reported this press, and it waits
      if (mine) wait = null;
      acts.push({ from: when, to: when, by: 'page', kind: kind || '', id: kind ? id : 0, box, p: null, twin: mine });
      return true;
    },
    // The layouts that count: the one on screen before the press and those reported up to the press. An older one goes first: the user saw it.
    helper(p, press) {
      const t = start(), q = press || { from: t, at: t, to: t }, before = reports.filter((r) => r.at <= q.from - LAG_MS).pop();
      const hits = reports.filter((r) => r === before || (r.at > q.from - LAG_MS && r.at <= q.at)).map((r) => buttonAt(p, r.zones)).filter(Boolean);
      const twin = twinOf('helper', q, (a) => hits.some((h) => h.kind === a.kind && h.id === a.id) || inside(a.box, p, PLACE));
      if (twin) { twin.twin = true; return { same: true }; }
      const hit = hits.find((h) => has(h.id));
      if (hit) return again(hit.kind, hit.id, q) ? { same: true } : act(hit, p, q);
      if (!hits.length) return null;
      if (!hits.some((h) => h.kind === 'close')) return { gone: true };
      // Presses on the close button follow each other fast. The next card moves to the place of the one that was closed.
      const later = reports.filter((r) => r.at > q.at).pop(), next = later && buttonAt(p, later.zones);
      if (next && next.kind === 'close' && has(next.id)) return act(next, p, q);
      if (later && (!next || next.kind !== 'close')) return { gone: true };
      wait = { p, from: q.from, to: q.to, at: t };
      return { wait: true };
    }
  };
}

module.exports = { makePresses, HEAD_MS, SAME_MS, ANY_MS, AGAIN_MS, LAG_MS, WAIT_MS, KEEP_MS };
