'use strict';
// The main window: navigation, fault line, messages, and the page on screen.
// A new page: a file here that sets window.Pages.<name>, a script line in app.html, a row in TITLES, the name in PAGES of
// src/main/pageViews.js, and a section of that name in src/main/appState.js (NEEDS and sections).
(() => {
  const K = window.Kit, $ = (id) => document.getElementById(id);
  const TITLES = [['home', 'Home'], ['prices', 'Prices'], ['craft', 'Craft'], ['build', 'Build'], ['atlas', 'Atlas'], ['settings', 'Settings']];
  const DOCKED = ['craft', 'atlas'];
  const shownTitles = () => TITLES.filter(([k]) => !((sec.nav || {}).without || []).includes(k));
  const SEEK_MS = 3000;
  const toastMs = (text) => Math.min(12000, Math.max(4000, 60 * text.length)); // a long text stays longer

  const sec = {};            // section name -> data, as the program sent it
  const stores = {};         // page -> its own store (search text, open row)
  const opened = {};         // opened lists, for every page
  const written = new Map(); // element id -> html in it
  const places = new Map();  // page and sub page -> how far it is scrolled
  let page = 'home', framed = '', barHeight = 0, navPage = 'home', place = '', told = '', seek = null; // navPage: the page the menu showed last. seek: { page, act, id } a button to go to

  const send = (a) => window.overlay.act(Object.assign({ pid: (sec.nav || {}).pid || 0 }, a));
  const ctxOf = (name) => ({ ui: stores[name] = stores[name] || {}, open: opened, now: Date.now(), nav: sec.nav || {}, sec: sec[name], redraw: draw, act: send, clear: (p) => { delete stores[p]; }, seek: (p, act, id) => { seek = { page: p, act, id: String(id), at: Date.now() }; }, faults: sec.faults, toast: (t) => toast({ text: t }) });

  // ---------- writing ----------
  const markOf = (el) => el.id || el.tagName + JSON.stringify(Object.assign({}, el.dataset));
  // Writes a part when its text changed. The field in use keeps the focus and the typed text.
  function put(el, html) {
    if (!el || written.get(el.id) === html) return;
    const used = document.activeElement, mine = used && used !== el && el.contains(used) ? { mark: markOf(used), value: used.value, typed: used.tagName === 'INPUT' && used.value !== used.defaultValue, from: used.selectionStart, to: used.selectionEnd } : null;
    el.innerHTML = html;
    el.hidden = html === '';
    written.set(el.id, html);
    if (!mine) return;
    const again = [...el.querySelectorAll('button, input, select, summary, textarea')].find((x) => markOf(x) === mine.mark);
    if (!again) return;
    if (mine.typed || again.tagName === 'TEXTAREA') again.value = mine.value;
    again.focus();
    if (mine.from != null && again.setSelectionRange) try { again.setSelectionRange(mine.from, mine.to); } catch (_) { /* a number field has no selection */ }
  }

  // ---------- bar ----------
  function nav(n) {
    const own = n.own || {}, badge = (k) => (n.badges && n.badges[k] ? '<span class="badge" title="' + K.count(n.badges[k], 'warning') + '">' + n.badges[k] + '</span>' : '');
    put($('navPages'), shownTitles().map(([k, t], i) => '<button type="button" data-act="page" data-page="' + k + '" title="Key ' + (i + 1) + '"' + (k === page ? ' aria-current="page"' : '') + '>' + t + badge(k) + '</button>').join(''));
    // A focus on a menu button follows the page when the page changes.
    if (navPage !== page) {
      const at = document.activeElement;
      navPage = page;
      if (at && at.dataset && at.dataset.page && at.dataset.page !== page && $('navPages').contains(at)) { const b = $('navPages').querySelector('[aria-current]'); if (b) b.focus(); }
    }
    put($('navSide'), (DOCKED.includes(page) && !own[page] ? K.act('ownWindow', 'Own window', { page, on: true }, { id: 'navOwn' }) : '') +
      (n.update ? K.act('installUpdate', n.update.busy ? 'Installing' : 'Update ' + n.update.version, null, { id: 'navUpdate', off: n.update.busy, title: 'Installs the update and starts the program again' }) : '') +
      '<span id="navChar">' + K.esc(n.char || 'No character') + (n.level ? ' <b>Lv ' + n.level + '</b>' : '') + '</span>');
    document.documentElement.dataset.theme = n.theme || 'gold';
    document.body.classList.toggle('docked', DOCKED.includes(page) && !own[page]);
  }
  // until: the seconds to that time stand behind the text. They are written each second, the line stays as it is.
  let seconds = null;
  function countDown() {
    for (const e of $('faults').querySelectorAll('[data-until]')) e.textContent = 'Restart in ' + Math.max(1, Math.ceil((Number(e.dataset.until) - Date.now()) / 1000)) + ' s.';
  }
  function faults(list) {
    put($('faults'), (list || []).map((f) => '<div class="fault"><span>' + K.esc(f.text) + '</span>' + (f.until ? '<span data-until="' + f.until + '" aria-hidden="true"></span>' : '') + K.answer(f.act) + '</div>').join(''));
    const run = (list || []).some((f) => f.until);
    if (run) countDown();
    if (run && !seconds) seconds = setInterval(countDown, 1000);
    if (!run && seconds) { clearInterval(seconds); seconds = null; }
  }
  function closeBox(n) {
    const on = n.note === 'close', box = $('box'), was = !$('cover').hidden;
    if (on !== was) {
      $('cover').hidden = !on;
      $('top').inert = on;
      $('page').inert = on;
    }
    if (!on || was) return;
    put(box, '<h2 id="boxTitle">Close the window</h2><p>Price checks keep running. The tray icon opens the window again. This note is shown once.</p>' +
      K.row(K.act('closeWindow', 'Close the window', null, { id: 'boxClose' }) + K.act('closeStay', 'Keep it open') + K.act('quit', 'Quit the program')));
    $('boxClose').focus();
  }
  // The program places the Craft and Atlas views under the bar.
  function measure() {
    const h = $('top').offsetHeight;
    if (h > 0 && h !== barHeight) { barHeight = h; send({ type: 'top', height: h }); }
  }

  // ---------- page ----------
  function failed(text) {
    framed = '';
    written.clear();
    $('page').innerHTML = '<section class="bad">' + K.esc('This page failed: ' + text) + '</section>';
  }
  const inView = (el) => { if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); };
  // A new frame: the page stands where it was left, and the focus goes to the same button, else to the page.
  function settle(root, was) {
    root.scrollTop = places.get(place) || 0;
    if (!was || root.contains(document.activeElement)) return;
    const same = was.id && [...root.querySelectorAll('button')].find((b) => b.dataset.act === was.act && b.dataset.id === was.id);
    (same || root).focus({ preventScroll: true });
  }
  // The button a link of another page asked for: its row comes into view and it gets the focus.
  function goTo(root) {
    const b = [...root.querySelectorAll('button')].find((x) => x.dataset.act === seek.act && x.dataset.id === seek.id);
    if (!b || b.getAttribute('aria-expanded') === 'false') { if (Date.now() - seek.at > SEEK_MS) seek = null; return; } // its data is not there yet
    const row = b.closest('tr');
    seek = null;
    b.focus();
    if (row) inView(row.nextElementSibling);
    inView(row || b);
  }
  function draw() {
    const n = sec.nav || {}, P = window.Pages[page], ctx = ctxOf(page), root = $('page');
    nav(n);
    faults(sec.faults && !sec.faults.fault ? sec.faults : []);
    closeBox(n);
    const data = DOCKED.includes(page) ? {} : sec[page];
    if (data && data.fault) failed(data.fault);
    else if (P && data) {
      try {
        const html = P.frame(data, ctx), now = page + ':' + ((stores[page] || {}).sub || ''), at = document.activeElement, fresh = framed !== page + html;
        const was = fresh && at && at !== root && root.contains(at) ? { act: at.dataset.act, id: at.dataset.id } : null;
        if (fresh || now !== place) {
          if (place) places.set(place, root.scrollTop);
          place = now;
        }
        if (now !== told) { told = now; send({ type: 'place', place: now }); } // the program knows when the worn items are on screen
        if (fresh) {
          for (const e of root.querySelectorAll('[id]')) written.delete(e.id);
          root.innerHTML = html;
          framed = page + html;
        }
        for (const [id, part] of Object.entries(P.parts(data, ctx))) put($(id), part);
        if (P.after) P.after(root, data, ctx);
        if (fresh) settle(root, was);
        if (seek && seek.page === page) goTo(root);
      } catch (e) { console.error(e); failed((e && e.message) || String(e)); }
    }
    measure();
  }

  // ---------- messages ----------
  let toastTimer = null, lastText = '', lastAt = 0, audio = null;
  function chime() {
    if ((sec.nav || {}).sound === false) return;
    try {
      if (!audio) audio = new AudioContext();
      const tone = new OscillatorNode(audio, { type: 'triangle', frequency: 523.25 }), volume = new GainNode(audio, { gain: 0 });
      const start = audio.currentTime + 0.02;
      tone.frequency.setValueAtTime(784, start + 0.14);
      volume.gain.setTargetAtTime(0.1, start, 0.01);
      volume.gain.setTargetAtTime(0, start + 0.3, 0.09);
      tone.connect(volume);
      volume.connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.9);
    } catch (_) { /* no sound device */ }
  }
  // t: { text, kind, ms, act, acts: [act] }. The program sends a message once per player: the same text within a second is one message.
  function toast(t) {
    const now = Date.now();
    if (!t || !t.text || (t.text === lastText && now - lastAt < 1000)) return;
    lastText = t.text; lastAt = now;
    if (t.kind === 'unlock' || t.kind === 'level' || t.kind === 'phase') chime();
    put($('toast'), '<span>' + K.esc(t.text) + '</span>' + K.answer(t.act) + (t.acts || []).map(K.answer).join(''));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => put($('toast'), ''), t.ms || toastMs(t.text));
  }

  // ---------- input ----------
  // Values of a data attribute: 'true' and 'false' are switches, other values stay text.
  const valuesOf = (el) => {
    const out = {};
    for (const [k, v] of Object.entries(Object.assign({}, el.dataset))) if (!['act', 'do', 'set', 'ask', 'field', 'fold'].includes(k)) out[k] = v === 'true' ? true : v === 'false' ? false : v;
    return out;
  };
  const does = {
    // Opens a page on one of its sub pages. go: what the sub page opens on.
    open: (el) => { const p = el.dataset.page; if (el.dataset.sub) Object.assign(stores[p] = stores[p] || {}, { sub: el.dataset.sub, go: el.dataset.go || '' }); send({ type: 'page', page: p }); }
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act], [data-do]');
    if (!el || el.disabled) return;
    if (el.dataset.act) {
      const a = Object.assign({ type: el.dataset.act }, valuesOf(el));
      if ($('toast').contains(el)) { clearTimeout(toastTimer); put($('toast'), ''); } // its question is answered
      send(a);
      return;
    }
    const f = does[el.dataset.do] || ((window.Pages[page] || {}).does || {})[el.dataset.do];
    if (f) f(el, ctxOf(page));
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-set]');
    if (el) send(Object.assign({ type: el.dataset.set }, valuesOf(el), { [el.dataset.field]: el.value }));
    if (!el || el.tagName !== 'SELECT') return;
    // A choice that the program did not take, such as a build whose page does not come: the field shows the one in use again.
    const want = el.value, own = el.querySelector('option[selected]');
    setTimeout(() => { if (own && el.isConnected && el.value === want) el.value = own.value; }, 1500);
  });
  // A field that is left shows the stored value: a refused text goes, an accepted one stands in the form of the program.
  document.addEventListener('focusout', (e) => {
    const el = e.target;
    if (el.tagName !== 'INPUT' || !el.dataset.set) return;
    setTimeout(() => {
      const now = el.isConnected ? el : [...document.querySelectorAll('input[data-set]')].find((x) => markOf(x) === markOf(el));
      if (now && now !== document.activeElement) now.value = now.defaultValue;
    }, 1500); // time for the answer of the program
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-ask]'), f = el && ((window.Pages[page] || {}).asks || {})[el.dataset.ask];
    if (f) f(el, ctxOf(page));
  });
  document.addEventListener('toggle', (e) => { const id = e.target.dataset && e.target.dataset.fold; if (id) opened[id] = e.target.open; }, true);
  document.addEventListener('keydown', (e) => {
    const P = window.Pages[page], t = e.target;
    if (P && P.key && P.key(e, ctxOf(page))) { e.preventDefault(); return; }
    if ((sec.nav || {}).note === 'close') { if (e.key === 'Escape') send({ type: 'closeStay' }); return; }
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || (t && /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const to = shownTitles()[Number(e.key) - 1];
    if (to) { e.preventDefault(); send({ type: 'page', page: to[0] }); }
  });

  window.overlay.onApp((m) => {
    Object.assign(sec, m.sec);
    page = m.page;
    draw();
  });
  window.overlay.onToast(toast);
  setInterval(() => { if (!document.hidden) draw(); }, 60000); // ages of the checks
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe($('top'));
})();
