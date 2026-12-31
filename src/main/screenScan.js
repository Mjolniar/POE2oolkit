// The scan key: one picture of the monitor of the game for each press, read with the text recognition of Windows (scripts/ocr.ps1).
// With two players the left half is player 1 and the right half player 2. What a half says goes to its player: gems, the character panel,
// the passive points, quest steps, Spirit, the Runeshape rewards and the Ritual offers. A message on the page names what was taken over.
//   makeScreenScan(d)  d: what the scan needs of main.js. See the call there.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const gearPlan = require('../gearPlan');
const gemScan = require('../gemScan'), panelWho = require('../panelWho');
const gemData = require('../gemData');
const gemSockets = require('../gemSockets');
const guideParts = require('../guideParts');
const ledger = require('../ledger');
const offerMatch = require('../offerMatch');
const ritual = require('../ritual');
const runeshape = require('../runeshape');
const screenRead = require('../screenRead');
const exchangeRead = require('../exchangeRead');

const SHOT_WAIT = 10000;       // Windows can leave the request for the picture open
const OCR_WAIT = 20000;
const SIDE = 2590;             // the text recognition leaves out a picture with a side over 2600 px
const OVERLAP = 80;            // each piece of a half goes this far over the middle, so no line is cut in both
const STRIP = { times: 4, width: 2400 }; // how far a strip of the character panel is enlarged
const LABEL = /^resistances$/i, TOP = /^strength$/i;
const NO_SHOT = 'no picture of the screen in 10 seconds';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// A picture enlarged by up to a number of times, with no side over the limits. With a limit for the height no side is rounded up.
function enlarge(img, times, width, height) {
  const size = img.getSize(), by = Math.min(times, width / size.width, height ? height / size.height : Infinity), whole = (n) => (height ? Math.floor(n * by + 1e-6) : Math.round(n * by));
  return by > 1.05 ? img.resize({ width: whole(size.width), height: whole(size.height), quality: 'best' }) : img;
}
// The part of a picture between two corners, cut at its edges. null for a part that is too small to hold a figure.
function cut(img, left, top, right, bottom, least) {
  const size = img.getSize(), x = Math.max(0, Math.round(left)), y = Math.max(0, Math.round(top));
  const width = Math.min(size.width, Math.round(right)) - x, height = Math.min(size.height, Math.round(bottom)) - y;
  return width < least.width || height < least.height ? null : img.crop({ x, y, width, height });
}

function makeScreenScan(d) {
  const { state, tracker, execFile, desktopCapturer, exitLog } = d;
  let scanning = false;
  let lastError = ''; // of the last text recognition that failed

  // Files beside the program that show what the last scan had.
  function keep(name, data) {
    try {
      fs.mkdirSync(d.logDir, { recursive: true });
      fs.writeFileSync(path.join(d.logDir, name), data);
    } catch (_) { /* the program folder can be read-only */ }
  }

  // The text of a picture, or null after an error. boxes: each word with its place.
  async function readText(img, file, boxes) {
    try {
      fs.writeFileSync(file, img.toPNG());
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', d.ocrScript, file].concat(boxes ? ['-Boxes'] : []);
      return await new Promise((done, failed) => execFile('powershell.exe', args, { timeout: OCR_WAIT, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
        (err, out, errors) => (err ? failed(new Error(String(errors || err.message || err).trim())) : done(String(out || '')))));
    } catch (e) {
      lastError = e.message;
      keep('scan-error.txt', new Date().toISOString() + '\n' + lastError + '\n');
      return null;
    } finally {
      try { fs.unlinkSync(file); } catch (_) { /* it was not written */ }
    }
  }

  // The panel with the attributes as a list at its top (screenRead.partOf). Returns { res, attrs }, or null when the three attributes are not there.
  async function readList(img, file, label, top) {
    const part = async (word, name, times) => {
      const at = word && screenRead.partOf(word, name), box = at && cut(img, ...at, { width: 20, height: 12 });
      if (!box) return { words: [], height: 1 };
      const big = enlarge(box, times, STRIP.width);
      return { words: screenRead.parseBoxes((await readText(big, file.replace(/\.png$/, '-' + name + times + '.png'), true)) || ''), height: big.getSize().height };
    };
    let attrs = null;
    for (const [word, times] of [[top, STRIP.times], [label, STRIP.times], [top || label, 3]]) {
      if (!word) continue;
      const p = await part(word, 'attrs', times);
      attrs = screenRead.readAttrRows(p.words, p.height);
      if (attrs) break;
    }
    if (!attrs) return null;
    const res = {}, raw = [];
    for (const side of ['left', 'right']) for (const times of [STRIP.times, 2]) {
      const p = await part(label, side, times), got = screenRead.readResColumn(p.words, p.height, side);
      raw.push(side + ' ' + times + ': ' + (p.words.map((w) => w.text).join(' ') || '(nothing)'));
      for (const [k, v] of Object.entries(got)) if (!(k in res)) res[k] = v;
      if (Object.keys(got).length === 2) break;
    }
    keep('last-scan-resists.txt', [new Date().toISOString(), ...raw, '--- attributes ---', JSON.stringify(attrs), '--- resistances ---', JSON.stringify(res)].join('\n'));
    return { res: Object.keys(res).length ? res : null, attrs };
  }

  // The figures over the Mana globe, in the lower right corner of the screen.
  const GLOBE = [0.81, 0.69, 1, 0.86];
  async function readGlobe(img, i) {
    const { width, height } = img.getSize(), box = cut(img, ...GLOBE.map((n, k) => n * (k % 2 ? height : width)), { width: 40, height: 40 });
    return box ? (await readText(enlarge(box, 3, STRIP.width), path.join(os.tmpdir(), 'poe2-overlay-scan-' + i + '-globe-' + Date.now() + '.png'))) || '' : '';
  }

  // The figures of the character panel are small. The label over them gives the place of the row: the row and the circles of the attributes
  // on its right side are cut out, enlarged and read again. Returns { res, attrText }, or null when the label is not found.
  async function readPanel(img, file) {
    const words = screenRead.parseBoxes((await readText(img, file, true)) || ''), label = words.find((w) => LABEL.test(w.text));
    if (!label) return null;
    const list = await readList(img, file, label, words.find((w) => TOP.test(w.text)));
    if (list) return list;
    const { x, y, w, h } = label, named = (part) => file.replace(/\.png$/, '-' + part + '.png');
    const row = cut(img, x - w * 0.65, y + h * 0.9, x + w * 1.65, y + h * 3.4, { width: 20, height: 8 });
    if (!row) return null;
    const rowText = (await readText(enlarge(row, STRIP.times, STRIP.width), named('res'), true)) || '';
    const circles = cut(img, x + w * 1.6, y - h * 0.6, x + w * 4.7, y + h * 4.2, { width: 21, height: 1 });
    const attrText = circles ? (await readText(enlarge(circles, STRIP.times, STRIP.width), named('attr'))) || '' : '';
    keep('last-scan-resists.txt', [new Date().toISOString(), rowText || '(nothing)', '--- attributes ---', attrText || '(nothing)'].join('\n'));
    return { res: screenRead.readResistWords(screenRead.parseBoxes(rowText)), attrText };
  }

  const PANEL = /\bSUPPORT GEM CAPACITY\b/i;
  // The skills panel: a strip on the left side as high as the screen. Its words are read again at up to two times the size.
  const PANEL_WIDTH = 440 / 720;
  let gemPictures = null;
  async function readSockets(img, i) {
    const size = img.getSize(), strip = cut(img, 0, 0, size.height * PANEL_WIDTH, size.height, { width: 100, height: 100 });
    if (!strip) return null;
    const own = strip.getSize(), big = enlarge(strip, 2, SIDE, SIDE), by = big.getSize().width / own.width;
    keep('last-skills.png', strip.toPNG());
    const words = screenRead.parseBoxes((await readText(big, path.join(os.tmpdir(), 'poe2-overlay-scan-' + i + '-skills-' + Date.now() + '.png'), true)) || '').map((w) => Object.assign({}, w, { x: w.x / by, y: w.y / by, w: w.w / by, h: w.h / by }));
    if (!gemPictures) gemPictures = gemSockets.load(d.gemPictures);
    return { bitmap: strip.toBitmap(), width: own.width, height: own.height, words };
  }
  // Reads one half in an upper and a lower piece, each enlarged up to two times. Returns { text, panel }. A piece that is not read ends the scan.
  async function readHalf(img, i) {
    const size = img.getSize(), height = Math.min(size.height, Math.round(size.height / 2) + OVERLAP), texts = [];
    let panel = null;
    for (const y of [0, size.height - height]) {
      const piece = enlarge(img.crop({ x: 0, y, width: size.width, height }), 2, SIDE, SIDE);
      const file = path.join(os.tmpdir(), 'poe2-overlay-scan-' + i + '-' + y + '-' + Date.now() + '.png'), text = await readText(piece, file);
      if (text == null) break;
      texts.push(text);
      if (!panel && /\bresistances\b/i.test(text)) panel = await readPanel(piece, file);
    }
    keep('last-scan-p' + (i + 1) + '.jpg', img.resize({ width: Math.round(size.width / 2) }).toJPEG(70));
    if (texts.length < 2) throw new Error('Windows OCR: ' + lastError.split(/\r?\n/)[0].slice(0, 120));
    const all = texts.map((t) => t + '\n').join('');
    let sockets = null;
    if (PANEL.test(all)) try { sockets = await readSockets(img, i); } catch (e) { exitLog('Sockets of the skills panel not read ' + ((e && e.message) || e)); }
    return { text: all, panel, sockets, globe: panel || PANEL.test(all) ? await readGlobe(img, i) : '' };
  }

  // The gems of the guide the player does not have yet, in the order of the stages. The optional ones come last.
  const listed = (b) => b.phases.flatMap((ph) => ph.gems || []).concat(Object.values(b.optional || {}).flatMap((o) => o.steps || []).map((s) => s.gem).filter(Boolean));
  const gemsOf = (i) => [...new Set(listed(d.builds()[i]).flatMap(([skill, supports]) => [skill, ...(supports || [])]))];
  function scanCandidates(i) { const have = state().players[i].gemsOwned || {}; return gemsOf(i).filter((name) => !have[name]); }

  // The point counter of a scan with the taken nodes and the level of that time (buildSteps.openPoints reads them).
  const pointsSeen = (i, points) => Object.assign({ at: Date.now(), taken: tracker.taken[i].size, level: state().players[i].level }, points);
  const nothingRead = () => 'Nothing readable on ' + (d.playing() < 0 ? 'your half' : 'the screen') + '. Open the character panel (C), skills window or passive tree, then press it again';
  // What a scan says. hits: gems that are new. seenOld: gems that were ticked. extra: the other parts. notUsed: figures over the globes that
  // do not fit, or the character that plays now. It is a sentence of its own.
  function scanText({ hits, seenOld, extra, notUsed }) {
    const parts = extra.join(', ');
    let text = nothingRead();
    if (hits.length) {
      const names = hits.length > 4 ? hits.slice(0, 4).join(', ') + '...' : hits.join(', ');
      text = (extra.length ? 'Updated ' + parts + '. ' : '') + 'Ticked ' + hits.length + ' new: ' + names + (seenOld.length ? ' (' + seenOld.length + ' already ticked)' : '');
    } else if (extra.length) text = 'Updated from screen: ' + parts;
    else if (seenOld.length) text = 'Saw ' + seenOld.join(', ') + ': all already ticked';
    if (text === nothingRead() && /^Skills panel read/.test(notUsed || '')) return notUsed;
    return notUsed ? text.replace(/\.?$/, '. ') + notUsed : text;
  }

  // Spirit on the screen: free and total. The difference is reserved.
  function takeSpirit(i, text, hud, globe, panelTotal) {
    const known = (gearPlan.summaryOf(d.needsFor(i)) || {}).spirit, over = screenRead.spiritOver(globe, panelTotal || (known && known.total) || 0);
    if (!known && !over) return false;
    const near = over ? { total: over.total, reserved: over.reserved } : hud.spirit && Math.abs(hud.spirit.max - known.total) <= 15 ? { total: hud.spirit.max, reserved: hud.spirit.max - hud.spirit.now } : null, read = over ? near : ledger.spiritPair(text, known.total) || near;
    if (!read) return false;
    state().players[i].spirit = { reserved: read.reserved, total: read.total, at: Date.now() };
    return true;
  }
  // The quests on the screen that were not done. Returns their number.
  function takeQuests(text) {
    const open = d.questView().filter((q) => !q.done), keys = screenRead.readQuests(text, open);
    if (keys.length) state().questManual = Object.assign({}, state().questManual, Object.fromEntries(keys.map((k) => [k, true])));
    return keys.length;
  }

  // The offers of the Favours window with their prices, or null. The window has pictures without names: they are compared with those of a file.
  let pictures = null;
  function offersOf(text, img) {
    if (!ritual.isOpen(text)) return null;
    if (!pictures) pictures = offerMatch.load(d.offerPictures);
    const size = img.getSize(), found = offerMatch.find(img.toBitmap(), size.width, size.height, pictures);
    if (!found) { exitLog('Ritual offers: the text of the window was read, its grid was not found. Picture ' + size.width + ' x ' + size.height); return null; }
    // A picture of the offers for a later look at a wrong or missing item.
    const { x, y, cell } = found.grid, box = cut(img, x - cell, y - 2.5 * cell, x + 13 * cell, y + 10.5 * cell, { width: 20, height: 20 });
    if (box) keep('last-ritual.png', box.toPNG());
    const table = d.runePrices(), divine = table && table.byKey.get('divine orb');
    return ritual.rate({ found, table, uniques: d.uniques(), tribute: ritual.tribute(text), altars: ritual.altars(text), divine: divine ? divine.value : 0 });
  }

  // The support gems in the sockets of the skills on the panel. Returns { skills, rest, unread }: the skills that were read, those of the stage that are
  // in hand and not on the screen, and the number of rows without a readable name. null when no row was found.
  function takeSockets(i, s) {
    const b = d.builds()[i], p = state().players[i], at = d.stageAt(i), ph = b.phases[at], supports = {};
    for (const [skill, sups] of listed(b)) supports[skill] = [...new Set((supports[skill] || []).concat(sups || []))];
    const r = gemSockets.read(s.bitmap, s.width, s.height, s.words, gemPictures, supports, [...new Set(Object.keys(supports).concat(Object.keys(gemData.GEMS.skills || {}).filter((n) => !/\[/.test(n))))], gemScan.findGems);
    if (!r.found) return null;
    const tierOf = (name) => { const x = (b.gemInfo || {})[name] || {}; return x.tier || x.level || 0; };
    for (const x of r.rows) guideParts.setSockets(p, b, at, x, tierOf);
    exitLog('Sockets read: ' + r.rows.map((x) => x.skill + ' ' + x.used + (x.on.length ? ' (' + x.on.join(', ') + ')' : '') + (x.open.length ? ' open: ' + x.open.join(', ') : '') + (x.other.length ? ' other: ' + x.other.map((n) => n[0] || '?').join(', ') : '')).join('; ') + (r.unread ? '; rows without a name: ' + r.unread : ''));
    const seen = r.rows.map((x) => x.skill), rest = [...new Set((ph.gems || []).filter(([skill, sups]) => (sups || []).length && (p.gemsOwned || {})[skill] && !seen.includes(skill)).map(([skill]) => skill))];
    return { skills: seen, rest, unread: r.unread };
  }

  // The skills panel is open and has no gem of the guide: the skills on it.
  function skillsOnly(text, hits, seenOld) {
    if (hits.length || seenOld.length || !PANEL.test(text)) return '';
    const seen = gemScan.findGems(text, Object.keys(gemData.GEMS.skills || {}));
    return 'Skills panel read. No gem of the guide on it' + (seen.length ? ': ' + seen.slice(0, 6).join(', ') : '') + '.';
  }
  // The text of one half goes to its player. While another character plays, nothing of it is saved. Returns the rewards to show or null.
  function take(i, { text, panel, sockets, globe }, img) {
    const p = state().players[i], who = panelWho.panelOf(text), extra = [];
    // The panel of another class: nothing of it is saved for this build.
    const other = d.otherPlays() || (panelWho.fits(who, d.builds()[i]) === false ? 'A level ' + who.level + ' ' + who.name : '');
    const sheet = screenRead.readCharSheet(panel && panel.attrText ? text + '\n' + panel.attrText : text, panel ? panel.res : null, panel ? panel.attrs : null), hud = screenRead.readHud(text, { level: p.level });
    const read = !other && (sheet || hud.life || hud.mana) ? d.scanSheet(i, sheet, hud) : null;
    if (read) extra.push(...read.said);
    const hits = other ? [] : gemScan.onScreen(text, scanCandidates(i));
    if (!other) {
      try { if (takeSpirit(i, text, hud, globe, sheet && sheet.spirit) && !extra.includes('Spirit')) extra.push('Spirit'); } catch (e) { exitLog('Spirit of the scan not read ' + ((e && e.message) || e)); }
      const caps = screenRead.readCapacity(text);
      if (caps) { p.supportCap = { caps, at: Date.now(), level: p.level }; extra.push('support gem capacity'); }
      const points = screenRead.readPassivePoints(text);
      if (points) { p.treePoints = pointsSeen(i, points); extra.push(points.unspent + ' unspent point' + (points.unspent === 1 ? '' : 's')); }
      const quests = takeQuests(text);
      if (quests) extra.push(quests + ' quest' + (quests === 1 ? '' : 's'));
    }
    const seenOld = gemScan.onScreen(text, gemsOf(i)).filter((name) => !hits.includes(name)); // before the new ones are ticked
    for (const name of hits) d.markGem(i, name);
    let more = '';
    if (sockets && !other) try {
      const s = takeSockets(i, sockets);
      if (s && s.skills.length) extra.push('sockets of ' + s.skills.join(', '));
      if (s && s.rest.length) more = 'Not on the screen: ' + s.rest.join(', ') + '. Scroll the panel and scan again.';
    } catch (e) { exitLog('Sockets of the skills panel not read ' + ((e && e.message) || e)); }

    let rune = null; // the Runeshape Combinations panel is open: each reward on it gets a price
    try { const table = d.runePrices(); if (table) rune = runeshape.read(text, table, d.uniques()); } catch (_) { /* no price for the rewards */ }
    if (rune) extra.push('Runeshape rewards');
    else {
      try { rune = offersOf(text, img); } catch (e) { exitLog('Ritual offers not read ' + ((e && e.message) || e)); }
      if (rune) extra.push('Ritual offers'); else if (ritual.isOpen(text)) extra.push('no Ritual offer: the pictures were not found');
    }

    const notUsed = other ? other + ' plays now. Nothing of the scan is saved.' : more || skillsOnly(text, hits, seenOld) || (read && !sheet && read.refused.length ? 'Not used: ' + read.refused.join('; ') + '.' : '');
    d.send(i, 'toast', { text: scanText({ hits, seenOld, extra, notUsed }) });
    try {
      const attrs = panel && panel.attrText ? '\n--- attributes strip ---\n' + panel.attrText : '';
      const rewards = rune ? (rune.steps ? '\n--- Ritual, what to do ---\n' + rune.steps.map((s, n) => (n + 1) + '. ' + s.text).join('\n') : '') + '\n--- ' + (rune.title || 'Runeshape rewards') + ', prices in Exalted Orbs from ' + rune.asOf + ' ---\n' + rune.rows.map((r) => (r.tag || r.tier) + '\t' + r.price + '\t' + r.label).join('\n') : '';
      const refused = read && read.refused.length ? ['not used: ' + read.refused.join('; ')] : [];
      d.cap().scan('player ' + (i + 1), text + attrs + rewards, extra.filter(Boolean).concat(refused).join(', '));
    } catch (_) { /* the log of the scans is a copy */ }
    return rune;
  }

  // The picture of one display. A request that stays open ends after SHOT_WAIT.
  async function picture(display) {
    const by = display.scaleFactor || 1, size = { width: Math.round(display.size.width * by), height: Math.round(display.size.height * by) };
    let late;
    const limit = new Promise((_, failed) => { late = setTimeout(() => failed(new Error(NO_SHOT)), SHOT_WAIT); });
    const sources = await Promise.race([desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size }), limit]).finally(() => clearTimeout(late));
    const source = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (!source) throw new Error('no screen');
    return source.thumbnail;
  }

  // The item of the currency exchange under a point of the screen (src/exchangeRead.js): { name }, { text } or null. One picture for each call.
  // No second call runs beside a call or a scan. An error is thrown.
  let reading = false;
  async function readItemAt(display, point, table) {
    if (scanning || reading || !table) return null;
    reading = true;
    try {
      const shot = await picture(display), size = shot.getSize(), by = size.width / display.bounds.width, unit = size.height / 1080;
      const at = { x: (point.x - display.bounds.x) * by, y: (point.y - display.bounds.y) * by }, area = exchangeRead.areaOf(at, unit);
      const left = Math.max(0, Math.round(area.left)), top = Math.max(0, Math.round(area.top)), part = cut(shot, left, top, area.right, area.bottom, { width: 20, height: 20 });
      if (!part) return null;
      keep('last-exchange.png', part.toPNG());
      let found = null;
      for (const times of exchangeRead.TIMES) {
        const big = enlarge(part, times, SIDE), up = big.getSize().width / part.getSize().width;
        const text = await readText(big, path.join(os.tmpdir(), 'poe2-overlay-exchange-' + times + '-' + Date.now() + '.png'), true);
        if (text == null) throw new Error('Windows OCR: ' + lastError.split(/\r?\n/)[0].slice(0, 120));
        const item = exchangeRead.itemAt(screenRead.parseBoxes(text), { x: (at.x - left) * up, y: (at.y - top) * up }, unit * up, table);
        if (item && item.name) return item;
        found = found || item;
      }
      return found;
    } finally { reading = false; }
  }

  // from 'button': the user pressed Scan on a page. The main window can stand over the game, so it is minimized for the picture.
  async function scanGems(from) {
    const all = Math.min(d.visibleCount(), d.builds().length), alone = d.playing() >= 0, count = alone ? Math.min(all, 1) : all; // alone: one character has the whole screen
    if (scanning || !count) return;
    scanning = true;
    d.notePlay();
    let back = null; // brings the main window back
    try {
      for (let i = 0; i < count; i++) d.send(i, 'toast', { text: 'Scanning your screen...' });
      if (d.closeRune()) await pause(150); // the result window sits over the game: the scan would read its text
      const display = d.gameDisplay();
      if (from === 'button') back = await d.clearView(display);
      const shot = await picture(display);
      if (back) { back(); back = null; }
      const size = shot.getSize(), edge = (i) => Math.floor(size.width * i / count), rewards = [];
      for (let i = 0; i < count; i++) {
        const half = shot.crop({ x: edge(i), y: 0, width: edge(i + 1) - edge(i), height: size.height });
        const read = await readHalf(half, i);
        rewards.push(take(alone ? d.playsIn(read.text) : i, read, half));
      }
      const rune = rewards.find(Boolean);
      if (rune) { try { d.showRuneResult(rune); } catch (e) { exitLog('Runeshape window failed ' + ((e && e.message) || e)); } }
      d.pushTrees(); // the scan can hold the point counter and a quest step
      d.saveState();
      d.pushAll();
      if (!rune) d.startCapture();
      lastError = '';
    } catch (e) {
      for (let i = 0; i < count; i++) d.send(i, 'toast', { text: 'Screen scan failed: ' + ((e && e.message) || e) });
    } finally {
      if (back) back();
      scanning = false;
    }
  }

  return { gemsOf, scanGems, readItemAt, scanCandidates, pointsSeen, nothingRead, scanText, scanning: () => scanning, lastError: () => lastError };
}

module.exports = { makeScreenScan };
