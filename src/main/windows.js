'use strict';
// Places of the program's windows. A saved place is used only while a monitor still holds it.
//   onScreen(saved, displays)      true when a monitor holds enough of the title bar to move the window
//   toolPlace({ saved, displays, game, part })   place of a tool window: the saved one, or a part of a monitor the
//                                  game is not on
//   mainPlace({ saved, displays, primary, matching })   place of the main window
//   bringBack(win, displays, place)   moves a window that no monitor holds. place(saved): its new place
//   openTool(o)                    makes a tool window (Craft, Atlas) that stays above the game and remembers its place
//   remember(win, save)            calls save({ x, y, width, height, maximized }) after each move or size change
const EDGE = 80; // pixels of the window that must stay inside a monitor
const MAIN_MIN = { width: 960, height: 600 };

function onScreen(saved, displays) {
  return !!saved && displays.some(({ bounds: b }) => saved.x < b.x + b.width - EDGE && saved.x + saved.width > b.x + EDGE && saved.y >= b.y - 10 && saved.y < b.y + b.height - EDGE);
}
// part: { x, y, w, h } shares of the work area, most: largest width.
function toolPlace({ saved, displays, game, part }) {
  if (onScreen(saved, displays)) return { x: saved.x, y: saved.y, width: saved.width, height: saved.height, maximized: !!saved.maximized };
  const wa = (displays.find((d) => d.id !== game.id) || game).workArea;
  return {
    x: wa.x + Math.round(wa.width * part.x), y: wa.y + Math.round(wa.height * part.y),
    width: Math.min(part.most || Infinity, Math.round(wa.width * part.w)), height: Math.round(wa.height * part.h), maximized: false
  };
}
// matching: (bounds) -> the monitor nearest to them. No saved place: a second monitor when there is one, maximized.
// A saved place no monitor holds: the same size, moved to the nearest monitor.
function mainPlace({ saved, displays, primary, matching }) {
  const d = (saved && matching(saved)) || displays.find((x) => x.id !== primary.id) || primary, wa = d.workArea;
  const min = { minWidth: Math.min(MAIN_MIN.width, wa.width), minHeight: Math.min(MAIN_MIN.height, wa.height) };
  if (!saved || saved.maximized) return Object.assign({ x: wa.x, y: wa.y, width: wa.width, height: wa.height, maximized: true }, min);
  if (onScreen(saved, displays)) return Object.assign({ x: saved.x, y: saved.y, width: saved.width, height: saved.height, maximized: false }, min);
  const width = Math.max(min.minWidth, Math.min(saved.width || 0, wa.width)), height = Math.max(min.minHeight, Math.min(saved.height || 0, wa.height));
  return Object.assign({ x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height, maximized: false }, min);
}
// A window that was hidden while its monitor was turned off can stand outside every monitor. Called before it is shown.
function bringBack(win, displays, place) {
  if (onScreen(win.getBounds(), displays)) return false;
  const p = place(Object.assign(win.getNormalBounds(), { maximized: win.isMaximized() }));
  if (win.isMaximized()) win.unmaximize();
  win.setBounds({ x: p.x, y: p.y, width: p.width, height: p.height });
  if (p.maximized) win.maximize();
  return true;
}
function remember(win, save) {
  const note = () => { if (!win.isDestroyed()) save(Object.assign(win.getNormalBounds(), { maximized: win.isMaximized() })); };
  for (const ev of ['moved', 'resized', 'maximize', 'unmaximize']) win.on(ev, note);
}
// o: { BrowserWindow, place, title, min: [width, height], icon, background, prefs, file, hash, scale(), save(bounds), closed() }
// scale: the text size of its page. quiet: the window is shown without the focus and is maximized when it gets it.
function openTool(o) {
  const win = new o.BrowserWindow({
    x: o.place.x, y: o.place.y, width: o.place.width, height: o.place.height, minWidth: o.min[0], minHeight: o.min[1],
    title: o.title, backgroundColor: o.background, autoHideMenuBar: true, show: false, alwaysOnTop: true, icon: o.icon, webPreferences: o.prefs
  });
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.on('did-finish-load', () => { try { win.webContents.setZoomFactor(o.scale()); } catch (_) { /* the window is closing */ } });
  if (o.hash) win.loadFile(o.file, { hash: o.hash }); else win.loadFile(o.file);
  win.once('ready-to-show', () => {
    if (o.quiet) { if (o.place.maximized) win.once('focus', () => win.maximize()); win.showInactive(); return; }
    if (o.place.maximized) win.maximize();
    win.show();
  });
  remember(win, o.save);
  win.on('closed', o.closed);
  return win;
}

module.exports = { onScreen, toolPlace, mainPlace, bringBack, remember, openTool, MAIN_MIN };
