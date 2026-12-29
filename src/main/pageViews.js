'use strict';
// The pages of the main window. Home, Prices, Build and Settings are drawn by one page (renderer/app.html). Craft and
// Atlas keep page files of their own. Each runs as a view under the navigation bar, or in an own window.
//   makePageViews(o) -> {
//     page()            the page on screen
//     start(name)       the first page of a run, before the user opens one: no own window, no focus
//     go(name)          opens a page. A page in an own window: that window is shown
//     toggle(name)      a hotkey: opens the page. A second press goes back to the page before
//     own(name)         true when the page runs in an own window. With no choice of the user: where the page runs now,
//                       and for a page that is not open, an own window with one monitor
//     open(name)        true when its own window exists
//     setOwn(name, on)  on: own window. off: under the navigation bar
//     leave(name)       Escape in an own window: it closes and the choice is given back
//     closed(name)      its own window was closed: the page on screen goes under the bar when it has a place there
//     web(name)         web contents of the view under the bar, or null
//     shown(name)       true when the view under the bar is on screen
//     cover(on)         on: the views are hidden, a box of the main page needs the place and the keys
//     setTop(px)        height of the navigation bar as the page measured it
//     focus(keep)       the page on screen gets the keyboard. keep: a page on screen that has it keeps it
//     zoom()            the text size for every view
//     layout(), restore()
//     reset()           the main window is gone: its views are closed
//   }
// o: { WebContentsView, tools: { craft: { file, hash, start(), shown(), win() , open(), close(), hide() } }, prefs, background,
//      win() -> main window or null, main() -> view of app.html, scale(), choice(name) -> true, false or undefined,
//      choose(name, value), alone() -> true with one monitor, onPage(name), front() }
//   start   what the page needs before it loads. shown: called each time the page comes on screen
//   win, open, close, hide   the own window
const PAGES = ['home', 'prices', 'craft', 'build', 'atlas', 'settings'];
const BAR = 44;

function makePageViews(o) {
  let page = 'home', before = 'home', top = BAR, covered = false;
  const views = new Map(); // name -> WebContentsView
  const closing = new Set(); // own windows that were told to close. "closed" comes later
  const alive = (w) => !!w && !(w.isDestroyed && w.isDestroyed());
  const web = (name) => { const v = views.get(name); return v && v.webContents && !v.webContents.isDestroyed() ? v.webContents : null; };
  const open = (name) => !closing.has(name) && alive(o.tools[name] && o.tools[name].win());
  const own = (name) => { const c = o.choice(name); return c != null ? !!c : web(name) ? false : open(name) || o.alone(); };

  function layout() {
    const w = o.win();
    if (!alive(w)) return;
    const [width, height] = w.getContentSize(), m = o.main();
    if (m) m.setBounds({ x: 0, y: 0, width, height });
    const y = Math.min(height, Math.round(top * o.scale()));
    for (const [name, v] of views) {
      const on = name === page && !own(name) && !covered;
      if (on) v.setBounds({ x: 0, y, width, height: height - y });
      v.setVisible(on);
    }
  }
  function size(v) { try { v.webContents.setZoomFactor(o.scale()); } catch (_) { /* the page is closing */ } }
  // The page of a view does not end with its window. It is closed here.
  function end(v) { try { if (!v.webContents.isDestroyed()) v.webContents.close(); } catch (_) { /* it is closed */ } }
  function dock(name) {
    const t = o.tools[name], w = o.win();
    if (web(name) || !alive(w)) return;
    if (t.start) t.start();
    const v = new o.WebContentsView({ webPreferences: o.prefs });
    v.setBackgroundColor(o.background);
    views.set(name, v);
    w.contentView.addChildView(v);
    v.webContents.on('did-finish-load', () => { size(v); if (t.shown) t.shown(); });
    v.webContents.loadFile(t.file, Object.assign({ query: { docked: '1' } }, t.hash ? { hash: t.hash } : {})); // docked: the page hides its title row
  }
  function undock(name) {
    const v = views.get(name);
    if (!v) return;
    views.delete(name);
    const w = o.win();
    try { if (alive(w)) w.contentView.removeChildView(v); } catch (_) { /* the window is closing */ }
    end(v);
  }
  function focus(keep) {
    const m = o.main(), main = m && m.webContents, c = (!covered && web(page)) || main;
    try {
      if (!c || (keep && [c, main].some((x) => x && x.isFocused && x.isFocused()))) return;
      c.focus();
    } catch (_) { /* the window is closing */ }
  }
  function go(name) {
    if (!PAGES.includes(name)) return false;
    if (name !== page) { before = page; page = name; }
    const t = o.tools[name];
    if (t && own(name)) t.open();
    else if (t) { const had = !!web(name); dock(name); if (had && t.shown) t.shown(); }
    layout();
    o.onPage(name);
    if (!(t && own(name))) focus();
    return true;
  }
  function toggle(name) {
    const t = o.tools[name], main = o.win();
    if (own(name) || !alive(main)) { // no main window yet: the page opens in an own window
      const w = t.win();
      if (alive(w) && w.isVisible() && !w.isMinimized()) t.hide(); else t.open();
      return;
    }
    if (page === name && main.isVisible() && !main.isMinimized()) { go(before === name ? 'home' : before); return; }
    o.front();
    go(name);
  }
  function start(name) { if (!PAGES.includes(name)) return; page = name; restore(); o.onPage(name); }
  function shut(name) { if (open(name)) closing.add(name); o.tools[name].close(); }
  function restore() { if (o.tools[page] && !own(page)) dock(page); layout(); }
  function setOwn(name, on) {
    if (!o.tools[name]) return;
    o.choose(name, !!on);
    if (on) undock(name); else shut(name);
    go(name);
  }
  function leave(name) {
    if (!o.tools[name]) return;
    o.choose(name, undefined);
    shut(name);
    if (page === name && !own(name)) { o.front(); go(name); } else { layout(); o.onPage(page); }
  }
  return {
    page: () => page, start, go, toggle, own, open, setOwn, leave, web, layout, focus, restore,
    closed(name) { closing.delete(name); restore(); },
    shown: (name) => name === page && !own(name) && !covered && !!web(name),
    names: () => [...views.keys()],
    cover(on) { covered = !!on; layout(); focus(); },
    zoom() { for (const v of views.values()) size(v); layout(); },
    setTop(px) { const n = Math.max(BAR, Math.min(400, Math.round(+px) || BAR)); if (n !== top) { top = n; layout(); } },
    // restore puts the page on screen into the window when it has no view there: a new main window, an own window that
    // was closed, another number of monitors.
    reset() { for (const v of views.values()) end(v); views.clear(); covered = false; }
  };
}

module.exports = { makePageViews, PAGES, BAR };
