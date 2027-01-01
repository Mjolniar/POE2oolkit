'use strict';
// Build setup window: the number of players, and for each one the links of the guide, the character name and a preview of the stages.
// The program answers setupGet, setupPreview and setupSave in main.js. It closes this window after a save.
(() => {
  const AUTO = 'auto'; // the value of a start level that was emptied. It is no number, so the level comes from the guide again
  const WAIT = 700; // ms from the last key in a level field to the next preview
  const LEVEL_TEXT = 'A start level is a whole number from 1 to 100.';
  const byId = (id) => document.getElementById(id), note = byId('note'), save = byId('save'), none = byId('none');
  const cards = []; // one for each player: { no, box, part(class), levels, asked, timer }. levels: { stage key: level or AUTO }. asked: number of the last preview
  let count = 1;

  const tell = (el, text, bad) => { el.textContent = text; el.classList.toggle('err', !!bad); };
  const linesOf = (card) => card.part('links').value.split('\n').map((s) => s.trim()).filter(Boolean);
  const wrongField = (card) => card.box.querySelector('tbody input:invalid');
  // An answer of the program. A call that fails gives an error text too.
  const answer = async (call) => { try { return (await call()) || {}; } catch (e) { return { error: (e && e.message) || String(e) }; } };

  // ---------- number of players ----------
  // The section of player 2 keeps its text while one player is chosen.
  function showCount(n) {
    count = n;
    byId('one').setAttribute('aria-pressed', String(n === 1));
    byId('two').setAttribute('aria-pressed', String(n === 2));
    cards.forEach((card) => { card.box.hidden = card.no > n; });
    tell(note, '');
    offerNone();
  }
  // The button stands there while a player who is shown has no link.
  function offerNone() { none.hidden = !cards.slice(0, count).some((card) => !linesOf(card).length); }

  // ---------- one player ----------
  function addCard(no, stored, name) {
    const box = byId('player').content.firstElementChild.cloneNode(true), title = box.querySelector('h2'), card = { no, box, part: (c) => box.querySelector('.' + c), levels: Object.assign({}, stored.levels), asked: 0, timer: 0 };
    box.classList.add('p' + no);
    title.textContent = 'Player ' + no;
    title.id = 'player' + no;
    box.setAttribute('aria-labelledby', title.id);
    box.querySelector('table').setAttribute('aria-label', 'Stages of player ' + no);
    card.part('load').setAttribute('aria-label', 'Load build of player ' + no);
    card.part('links').value = (stored.urls || []).join('\n');
    card.part('name').value = name || '';
    card.part('links').addEventListener('input', () => { // the stages on screen are those of other links
      stop(card);
      offerNone();
      card.part('build').hidden = true;
      tell(card.part('state'), linesOf(card).length ? 'Load build shows the stages.' : '');
    });
    card.part('load').addEventListener('click', () => preview(card));
    box.querySelector('tbody').addEventListener('input', (e) => typed(card, e.target));
    if (stored.preset && !linesOf(card).length) tell(card.part('state'), stored.preset === 'none' ? 'No build is in use. It stays so without a link here.' : 'A ready-made guide is loaded. It stays without a link here.');
    byId('players').append(box);
    cards.push(card);
  }
  // Ends a wait for a preview. An answer that comes later is left out.
  function stop(card) { clearTimeout(card.timer); card.asked++; card.part('load').disabled = false; }

  async function preview(card) {
    stop(card);
    const mine = card.asked, state = card.part('state');
    card.part('load').disabled = true;
    tell(state, 'Loading the build...');
    const r = await answer(() => window.overlay.setupPreview({ urls: linesOf(card), levels: card.levels, index: card.no - 1 }));
    if (mine !== card.asked) return;
    card.part('load').disabled = false;
    if (r.error || !r.build) { card.part('build').hidden = true; tell(state, r.error || 'The build could not be loaded.', true); return; }
    showBuild(card, r.build);
    tell(state, wrongField(card) ? LEVEL_TEXT : r.build.phases.length + (r.build.phases.length === 1 ? ' stage' : ' stages') + ' loaded.', !!wrongField(card));
  }

  // ---------- stages ----------
  function showBuild(card, build) {
    const body = card.box.querySelector('tbody'), held = body.contains(document.activeElement) ? document.activeElement : null;
    card.box.querySelector('h3').textContent = build.title;
    card.part('facts').textContent = ['Class: ' + build.className + (build.ascendancy ? ' / ' + build.ascendancy : ''), 'Style: ' + build.style, 'Vendor searches: ' + build.vendor].join('. ') + '.';
    body.replaceChildren(...build.phases.map((p) => stageRow(card, p)));
    card.part('build').hidden = false;
    // The field with the focus stays the same one, with the text that is typed in it, also when its stage has another place now.
    const again = held && [...body.querySelectorAll('input')].find((x) => x.dataset.key === held.dataset.key);
    if (again) { if (!held.validity.badInput) again.value = held.value; again.focus(); }
  }
  function stageRow(card, p) {
    const row = document.createElement('tr'), cell = (content, cls) => { const td = document.createElement('td'); td.append(content); if (cls) td.className = cls; row.append(td); };
    const field = Object.assign(document.createElement('input'), { type: 'number', min: 1, max: 100, step: 1 }), own = card.levels[p.key], levels = p.min === p.max ? String(p.min) : p.min + '-' + p.max;
    field.dataset.key = p.key;
    field.setAttribute('aria-label', 'Start level of ' + p.name);
    if (own >= 1 && own <= 100) field.value = own; else if (!p.guessed) field.value = p.min; // a level of the page itself, or one that was typed for another form of the link
    field.placeholder = p.older ? '' : p.min;
    cell(p.name);
    cell(field);
    if (p.older) cell('older version', 'dim'); else cell(levels);
    cell(String(p.gems), 'num');
    cell(String(p.tree), 'num');
    return row;
  }
  // A key in a level field. The level is stored at once, the preview follows after a pause.
  function typed(card, field) {
    clearTimeout(card.timer);
    if (!field.validity.valid) { tell(card.part('state'), LEVEL_TEXT, true); return; }
    card.levels[field.dataset.key] = field.value === '' ? AUTO : +field.value;
    card.timer = setTimeout(() => preview(card), WAIT);
  }

  // ---------- save ----------
  async function saveAll(noBuild) {
    const wrong = cards.slice(0, count).map(wrongField).find(Boolean);
    if (wrong) { tell(note, LEVEL_TEXT, true); wrong.focus(); return; }
    cards.forEach((card) => clearTimeout(card.timer));
    save.disabled = none.disabled = true;
    tell(note, noBuild ? 'Starting...' : 'Loading the build...');
    const r = await answer(() => window.overlay.setupSave({ setup: { count, players: cards.map((card) => ({ urls: linesOf(card), levels: card.levels })) }, charNames: cards.map((card) => card.part('name').value.trim()), noBuild }));
    save.disabled = none.disabled = false;
    tell(note, r.error || (r.ok ? 'Saved.' : 'The setup could not be saved.'), !r.ok);
  }

  async function start() {
    const r = await answer(() => window.overlay.setupGet()), setup = r.setup || {}, names = r.players || [];
    for (const no of [1, 2]) addCard(no, (setup.players || [])[no - 1] || {}, (names[no - 1] || {}).charName);
    showCount(setup.count === 2 ? 2 : 1);
    byId('one').addEventListener('click', () => showCount(1));
    byId('two').addEventListener('click', () => showCount(2));
    save.addEventListener('click', () => saveAll(false));
    none.addEventListener('click', () => saveAll(true));
    save.disabled = false;
    if (r.error) tell(note, r.error, true);
    const empty = cards.slice(0, count).find((card) => !linesOf(card).length);
    if (empty) empty.part('links').focus();
    for (const card of cards) if (linesOf(card).length) preview(card);
  }
  start();
})();
