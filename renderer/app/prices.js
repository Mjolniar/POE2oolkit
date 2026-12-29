'use strict';
// Prices: the stored checks, the user's own listings, the rewards of the last Runeshape scan, the price tables, then closed parts: the items
// builds want, the switches of the price check, the price index. The program does the search in the checks (checkFind), so it also reads the
// item text.
window.Pages.prices = (() => {
  const K = window.Kit;

  const frame = () => '<div class="wide"><section id="pxChecks"><div class="head"><h2>Checks</h2><div id="pxFind" class="row"></div></div><div id="pxOff"></div><div id="pxRows"></div></section>' +
    '<div class="col"><section id="pxListed"></section><section id="pxRune"></section><section id="pxTables"></section></div></div><section id="pxWanted"></section><section id="pxSwitches"></section>' + /* listing index 31 */ '<section id="pxIndex"></section>';

  const ENGINE = { failed: 'Stopped', off: 'Off', starting: 'Starting', ready: 'Runs' };
  const switches = (p, ctx) => K.fold('switches', 'Price check settings', '<div class="row">' + K.toggle('priceToggle', 'Price check', p.on) + K.toggle('copyKeyToggle', 'Check with Ctrl+D', p.copyKey, null, { off: !p.on }) +
    (p.stash.here === false ? '' : K.toggle('stashToggle', 'Second estimate (StashSage)', p.stash.on, null, { off: !p.on, title: (ENGINE[p.stash.state] || 'Off') + '.' + (p.stash.trained ? ' Model of ' + p.stash.trained + '.' : '') })) +
    (p.sell.here === false ? '' : K.toggle('sellToggle', 'Track sales', p.sell.on, null, { off: !p.on, title: p.sell.about + (p.sell.text ? ' ' + p.sell.text : '') })) +
    '<label>Close price window after ' + K.field('ui', 'popSeconds', p.popSeconds, { kind: 'number', cls: 'short', label: 'Seconds the price window stays open' }) + ' s</label></div>' + K.line(p.stash.on && !p.stash.installed ? 'StashSage is not installed.' : '', 'dim'), ctx.open);

  // The choices of a list with their counts. A value in use stays in the list when it has no check any more.
  const withUsed = (rows, used) => (used && !rows.some((r) => r[0] === used) ? rows.concat([[used, used]]) : rows);
  function find(p, ctx) {
    if (!p.total) return '';
    const f = p.filter, today = K.dayOf(ctx.now), days = p.days.map((d) => [d.day, (d.day === today ? 'Today' : d.day) + ' (' + d.count + ')']);
    const tab = (todo, label) => K.act('checkFind', label, { todo }, { cls: 'tab', more: ' aria-pressed="' + ((f.todo || '') === todo) + '"' });
    const own = p.own.listed.length; // the listings stand under the checks in a window of one column
    return tab('', 'All') + tab('list', 'To list ' + p.toList) + (own || p.own.ended.length ? K.use('own', 'Own listings' + (own ? ' ' + own : ''), null, { cls: 'narrow' }) : '') + (f.find || f.cls || f.day ? K.dim(p.found + ' of ' + (f.todo ? p.toList : p.total)) + K.use('clear', 'Clear') : '') +
      '<input type="search" data-ask="find" value="' + K.esc(ctx.ui.find == null ? f.find : ctx.ui.find) + '" placeholder="Name, class, modifier" aria-label="Search the checks" spellcheck="false">' +
      K.choice('ask', 'cls', '', f.cls, withUsed([['', 'All classes']].concat(p.classes.map((c) => [c, c])), f.cls), { label: 'Item class' }) +
      K.choice('ask', 'day', '', f.day, withUsed([['', 'All days (' + p.total + ')']].concat(days), f.day), { label: 'Day' });
  }

  // Listed and Sold report on the item. The pressed button shows the report, a second press takes it back.
  const BACK = ' Press again to take it back.';
  function reports(c, ctx) {
    const e = c.own, since = e && e.at ? ' Since ' + K.when(e.at, ctx.now) + (e.ask ? ' at ' + e.ask : '') + '.' : '', on = (state) => !!e && e.state === state;
    const one = (type, state, label, done, title) => K.act(type, on(state) ? done : label, { id: c.id }, { title: title + (on(state) ? since : '') + BACK, more: ' aria-pressed="' + on(state) + '"' });
    return [on('sold') ? '' : one('checkListed', 'listed', 'I listed it', 'Listed', 'You put this item up for sale.'), one('checkSold', 'sold', 'I sold it', 'Sold', 'You sold this item.')];
  }
  // The open row: what to do and how sure it is, then the closed parts with every other line of the card and the item text.
  function detail(o, c, ctx) {
    const a = o.act, part = (id, title, html) => (html ? K.fold(id, title, html, ctx.open) : '');
    return '<div class="detail"><div>' + (a ? K.line(o.own) + K.advice(a, a.full, K.copyKey(ctx.sec.copy).keys, o.why) : K.line(o.own || (o.price ? 'Price: ' + o.price : '')) + K.line(o.why, 'dim')) +
      K.facts([['Confidence', o.confidence], ['Slow sale', o.slow]]) + K.line(o.look && !c.own ? 'Open the trade search before listing.' : '', 'warn') + o.brief.map((l) => K.line(l)).join('') +
      K.row((c.todo === 'list' && c.note ? K.copyNote(c) : '') + (o.craft ? K.act('checkCraft', 'Craft', { id: c.id }) : '') + (o.hasText ? K.act('checkCopy', 'Copy text', { id: c.id }, { title: 'Copies the item text' }) : '') + (o.hasText && !c.own && c.todo !== 'list' ? reports(c, ctx).join('') : '')) +
      K.line(o.wanted) + (c.before.length ? K.line('Checks before: ' + c.before.map((x) => (x.price || 'no price') + ' at ' + K.when(x.at, ctx.now)).join(', '), 'dim') : '') + '</div><div>' +
      part('made', 'How the price was made', K.list(o.lines) + (o.search.length ? '<h3>Searched lines</h3>' + K.list(o.search) : '')) + part('text', 'Item text', o.text ? '<pre>' + K.esc(o.text) + '</pre>' : '') + '</div></div>';
  }
  // One cell for each button, so a button keeps its place when another one is missing.
  function acts(c, ctx) {
    const list = c.todo === 'list', own = !!c.own;
    return [list && c.note ? K.copyNote(c) : '', c.trade && !(own && c.own.state === 'sold') ? K.act('checkTrade', 'Search', { id: c.id }, { title: 'Opens the search on the trade site' }) : ''].concat(c.hasText && (list || own) ? reports(c, ctx) : ['', '']);
  }
  const COLUMNS = [['Verdict'], ['Price', 'num'], ['Item', 'item'], ['Class', 'dim kind'], ['Time', 'dim'], ['Action', 'one'], [null, 'one'], [null, 'one'], [null, 'one']];
  // A new check moves every row down. While a row is open and the pointer is on the table, new rows wait: ui.top is the newest check on
  // the page. "Show" brings them in, so does the pointer when it leaves.
  const pointed = () => { const t = document.getElementById('pxRows'); return !!t && typeof t.matches === 'function' && t.matches(':hover'); };
  function held(p, ctx) {
    const top = p.checks.reduce((n, c) => Math.max(n, c.id), 0), wait = p.open && ctx.ui.top > 0 && p.open.id <= ctx.ui.top && pointed() ? p.checks.filter((c) => c.id > ctx.ui.top) : [];
    if (!wait.length) ctx.ui.top = top;
    ctx.ui.wait = wait.length;
    return wait;
  }
  function rows(p, ctx) {
    const keys = K.copyKey(p.copy);
    if (!p.total) return K.line('No checks stored.' + (keys.keys ? ' Hover an item and press ' + keys.keys + '.' : ''), 'dim');
    if (!p.found) return K.line(p.filter.todo && !p.toList ? 'No item to list.' : 'No check fits the search.', 'dim');
    const out = [], wait = held(p, ctx);
    for (const c of p.checks) {
      if (wait.includes(c)) continue;
      const open = !!p.open && p.open.id === c.id, show = { id: c.id, on: !open };
      out.push({ on: ['act', 'checkShow', show], cells: [
        '<span class="verdict ' + K.tone(c) + '"' + (c.gap ? ' title="' + K.esc(c.gap) + '"' : '') + '>' + K.esc(c.verdict) + '</span>', (c.mark ? K.dim(c.mark) + ' ' : '') + K.esc(c.price),
        '<div class="fit">' + K.act('checkShow', K.named(c.name).filter(Boolean).join(', '), show, { cls: 'link', title: c.name, more: ' aria-expanded="' + open + '"' }) + (c.count > 1 ? '<span class="dim">' + c.count + ' checks</span>' : '') + '</div>', K.esc(c.cls), K.esc(K.when(c.at, ctx.now))
      ].concat(acts(c, ctx)) });
      if (open) out.push({ wide: detail(p.open, c, ctx) });
    }
    return (wait.length ? '<div class="row"><span>' + K.count(wait.length, 'new check') + '</span>' + K.use('show', 'Show') + '</div>' : '') + K.table(COLUMNS, out, 'checks', 'Stored checks. The arrow keys move in the list.') +
      (p.rows > p.checks.length ? K.row(K.act('checkFind', 'Show all ' + p.rows, { all: true })) : '');
  }
  const RESULT = { sold: ['Sold', 'good'], removed: ['Taken down', 'dim'] };
  // The entries to ask about stand first (asks in src/main/ownListings.js). "Rest still listed" answers for the ones on the page.
  const LISTED = 8; // listings on the page. ui.own: all of them
  function listings(p, ctx) {
    const v = p.own;
    if (!v.listed.length && !v.ended.length) return '';
    const one = (e, cls, state, html) => '<li><div class="grow">' + K.esc(e.name) + '<div class="' + cls + '">' + K.esc(state) + '</div></div><div class="row">' + html + '</div></li>';
    const shown = ctx.ui.own ? v.listed : v.listed.slice(0, LISTED), open = shown.filter((e) => e.open);
    const up = shown.map((e) => one(e, e.open ? 'warn' : 'dim', (e.left ? 'Left the trade site, listed' : 'Listed') + (e.at ? ' ' + K.age(e.at, ctx.now) : '') + (e.open && !e.left ? ', seen ' + K.age(e.seen, ctx.now) + ' ago' : '') + (!e.market ? '' : e.market.table ? '. Lowest ask of this Unique: ' + e.market.text : '. Price check ' + K.age(e.market.at, ctx.now) + ' ago: ' + e.market.text),
      K.field('ownAsk', 'value', e.ask, { values: { id: e.n }, label: 'Price of ' + e.name, hint: '15 ex', cls: 'ask' }) + K.act('ownSold', 'I sold it', { id: e.n }) + K.act('ownRemoved', 'Taken down', { id: e.n })));
    const done = v.ended.map((e) => one(e, RESULT[e.state][1], RESULT[e.state][0] + (e.at && e.end ? ' after ' + K.age(e.at, e.end) : '') + (e.ask ? ', ' + e.ask : ''), K.act('ownUndo', 'Undo', { id: e.n })));
    return K.head('Own listings', v.sold ? K.dim(v.sold + ' sold, ' + v.day + ' within 24 hours of the listing') : '') + 
      (open.length ? K.row(K.dim(K.count(open.length, 'item') + ' not copied again') + K.act('ownStand', 'Rest still listed', { id: open.map((e) => e.n).join() }, { title: 'Press "I sold it" for the sold ones first' })) : '') +
      '<ul class="lines own">' + up.join('') + '</ul>' + (v.listed.length > shown.length ? K.row(K.use('listings', 'Show all ' + v.listed.length)) : '') + (done.length ? '<ul class="lines own">' + done.join('') + '</ul>' : '');
  }
  const stamp = (at) => { const t = Date.parse(at); return !at ? 'Not read' : /T/.test(at) && t ? K.dayOf(t) + ' ' + K.clock(t) : at.slice(0, 10); };
  function rune(p, ctx) {
    const r = p.rune;
    if (!r) return K.head('Rewards and offers') + K.line('Open the Runeshape panel or the Ritual favours in the game and press ' + K.keys(p.scanKey) + '.', 'dim');
    return K.head(r.title || 'Runeshape rewards', K.dim('Scan ' + K.when(r.at, ctx.now) + (r.asOf ? ', prices of ' + stamp(r.asOf) : ''))) + (r.steps && r.steps.length ? '<ol class="lines">' + r.steps.map((s) => '<li>' + K.esc(s) + '</li>').join('') + '</ol>' : '') +
      K.table([[r.title ? 'Offer' : 'Reward'], ['Price', 'num']].concat(r.title ? [['Advice']] : []), r.rows.map((x) => ({ cells: [K.esc(x.label) + (x.note ? '<div class="dim">' + K.esc(x.note) + '</div>' : ''), K.esc(x.price || 'no price')].concat(r.title ? [K.esc(x.tag)] : []) })));
  }
  const tables = (p) => K.head('Price tables') + K.table([['Prices'], ['Updated'], ['Action', 'acts']], p.tables.map((t) => ({ cells: [
    K.esc(t.name) + (t.error ? '<div class="bad">' + K.esc((t.part ? '' : 'Last refresh: ') + t.error) + '</div>' : ''), '<span class="' + (t.old || !t.at ? 'warn' : 'dim') + '">' + K.esc(stamp(t.at) + (t.old ? ', old' : '')) + '</span>', K.act('tableRefresh', t.busy ? 'Reading' : 'Refresh', { table: t.key }, { off: t.busy })
  ] })).concat([{ cells: ['Your checks', K.dim(p.known.at || 'None'), ''] }]));

  // listing index 32: the prices of the searches the app has read (src/listingIndex.js), closed until it is opened. ui.index: the typed text.
  // Rows stand after a word was typed.
  function index(p, ctx) {
    const v = p.index;
    if (!v) return '';
    const typed = !!v.find.trim(), n = (k, one, more) => k + (k === 1 ? ' search' + one : ' searches' + more), rows = typed ? v.rows.map((r) => ({ cells: [r.name, r.low, r.mid, r.asks, r.age].map(K.esc) })) : [], old = v.old ? ', read over 48 hours ago' : '';
    const count = !v.any ? 'No search read yet.' : !typed ? (v.total ? n(v.total, '', '') + ' of the last 48 hours.' : 'No search read in the last 48 hours.') + ' Type a class or a line.' :
      v.found ? n(v.found, ' fits', ' fit') + old + (v.found > rows.length ? '. The ' + rows.length + ' with the highest price:' : '.') : 'No search fits.';
    return K.fold('index', 'Price index', K.row((v.any ? '<input type="search" data-ask="index" value="' + K.esc(ctx.ui.index == null ? v.find : ctx.ui.index) + '" placeholder="Class or line" aria-label="Search the price index" spellcheck="false">' : '') + K.dim(count)) +
      (rows.length ? K.table([['Item with at least'], ['Low price', 'num'], ['Middle price', 'num'], ['Listings', 'num'], ['Age', 'num']], rows, '', 'Price index') : '') +
      K.line(rows.length ? 'Prices of unsold listings. Low: second cheapest. Middle: of the ten cheapest.' : '', 'dim'), ctx.open);
  }

  // The items build guides and ladder characters want most: the lines at their best tier, the builds, the price where one was read.
  function wanted(p, ctx) {
    const list = p.valuable || [];
    if (!list.length) return '';
    const lines = (v) => v.lines.map((t) => '<div>' + K.esc(t) + '</div>').join(''), read = (v) => [v.note, v.at.slice(0, 10)].filter(Boolean).join(', ');
    return K.fold('valuable', 'Items that builds want', K.line('Lines at their best tier. Asked at: prices of unsold listings. Weaker item: the item read has fewer or lower lines.', 'dim') +
      K.table([['Item'], ['Look for'], ['Builds'], ['Asked at', 'num']], list.map((v) => ({ cells: [
        K.esc(v.kind), lines(v), K.esc(v.builds.join(', ') + (v.more ? ' and ' + v.more + ' more' : '')), v.price ? K.esc(v.price) + '<div class="dim">' + K.esc(read(v)) + '</div>' : K.dim('Not read') + (v.search ? '<div class="dim">Craft page: ' + K.esc(v.search) + '</div>' : '')
      ] })), '', 'Items that builds want'), ctx.open);
  }

  const parts = (p, ctx) => ({ pxFind: find(p, ctx), pxOff: K.offLine(p.copy === 'down' ? '' : p.copy), pxRows: rows(p, ctx), pxListed: listings(p, ctx), pxRune: rune(p, ctx), pxTables: tables(p), pxWanted: wanted(p, ctx), pxSwitches: switches(p, ctx), pxIndex: index(p, ctx) });
  // ui.find: the typed text. The answer of the program can be one key behind it.
  const ask = (name) => (el, ctx) => { if (name === 'find') ctx.ui.find = el.value; ctx.act({ type: 'checkFind', [name]: el.value }); };
  const does = {
    clear: (el, ctx) => {
      const box = document.querySelector('#pxFind input');
      ctx.ui.find = '';
      if (box) { box.value = ''; box.focus(); }
      ctx.act({ type: 'checkFind', find: '', cls: '', day: '' });
    },
    own: () => { const box = document.getElementById('pxListed'), b = box && box.querySelector('input, button'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start' }); if (b) b.focus({ preventScroll: true }); },
    show: (el, ctx) => { ctx.ui.top = 0; ctx.redraw(); },
    listings: (el, ctx) => { ctx.ui.own = true; ctx.redraw(); }
  };

  // The check list is one stop for Tab. In it the arrow keys move from button to button and from row to row, Home and End
  // go to the first and the last row. ui.at: the button in use, kept when the list is drawn again.
  const buttons = () => [...document.querySelectorAll('#pxRows tbody tr')].map((r) => [...r.querySelectorAll('button')].filter((b) => !b.disabled)).filter((r) => r.length);
  const mark = (b) => b.dataset.act + ' ' + b.dataset.id;
  function after(root, p, ctx) {
    const all = buttons().flat(), used = all.find((b) => b === document.activeElement), box = document.getElementById('pxRows');
    if (used) ctx.ui.at = mark(used);
    const at = used || all.find((b) => mark(b) === ctx.ui.at) || all[0];
    for (const b of all) b.tabIndex = b === at ? 0 : -1;
    if (box) box.onmouseleave = ctx.ui.wait ? ctx.redraw : null; // rows that wait come in
  }
  const MOVE = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], Home: [-Infinity, 0], End: [Infinity, 0] };
  const within = (n, list) => Math.max(0, Math.min(list.length - 1, n));
  function key(e, ctx) {
    const move = MOVE[e.key], b = move && e.target && e.target.closest ? e.target.closest('#pxRows tbody button') : null;
    if (!b || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
    const list = buttons(), r = list.findIndex((x) => x.includes(b));
    if (r < 0) return false;
    const row = list[within(r + move[0], list)], to = move[0] ? row.find((x) => x.dataset.act === b.dataset.act) || row.find((x) => x.dataset.act === 'checkShow') || row[0] : row[within(row.indexOf(b) + move[1], row)];
    ctx.ui.at = mark(to);
    b.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
    return true;
  }
  return { frame, parts, does, after, key, asks: { find: ask('find'), cls: ask('cls'), day: ask('day'), /* listing index 33 */ index: (el, ctx) => { ctx.ui.index = el.value; ctx.act({ type: 'indexFind', find: el.value }); } } };
})();
