'use strict';
// Helpers for the pages of the main window. Every function returns HTML text, and every text goes through esc().
// A gem that is bound to a monster has a place for its name in the data: "Spectre: {0}". esc() leaves the place out. attr() keeps it: values go back to the program.
// Buttons and fields name what they do in data attributes. renderer/app/shell.js reads them.
//   data-act="type" data-x="..."      sends { type, x } to the program (table in src/main/actions.js)
//   data-set="type" data-field="x"    a field: on change it sends { type, x: value }
//   data-do="name"                    runs does[name](el, ctx) of the page or of the shell. Nothing is sent
//   data-ask="name"                   a field: on each key it runs asks[name](el, ctx) of the page
// ctx: { ui, now, nav, open: { id: true }, redraw(), act(a), clear(page), seek(page, act, id), faults }. ui is a store of the page, open the
// opened lists. clear: another page starts with an empty store. seek: that page scrolls to the button data-act, data-id and gives it the focus.
window.Pages = window.Pages || {};
const Kit = (() => {
  const MARK = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const attr = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => MARK[c]);
  const esc = (v) => attr(String(v == null ? '' : v).replace(/:?\s*\{\d+\}/g, ''));
  const data = (o) => Object.entries(o || {}).filter(([, v]) => v != null).map(([k, v]) => ' data-' + k + '="' + attr(v) + '"').join('');
  // o: { title, cls, id, off (disabled), more (further attributes) }
  function control(kind, name, label, values, o) {
    const x = o || {};
    return '<button type="button" data-' + kind + '="' + name + '"' + data(values) + (x.id ? ' id="' + x.id + '"' : '') + (x.cls ? ' class="' + x.cls + '"' : '') +
      (x.title ? ' title="' + esc(x.title) + '"' : '') + (x.more || '') + (x.off ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }
  const act = (type, label, values, o) => control('act', type, label, values, o);
  const use = (name, label, values, o) => control('do', name, label, values, o);
  const toggle = (type, label, on, values, o) => control('act', type, label, values, Object.assign({}, o, { cls: 'switch', more: ' role="switch" aria-checked="' + !!on + '"' }));
  // A field that is sent on change. o: { values, title, hint, kind, step, id, list (id of a datalist) }
  function field(type, name, value, o) {
    const x = o || {};
    return '<input type="' + (x.kind || 'text') + '"' + (x.list ? ' list="' + x.list + '"' : '') + ' data-set="' + type + '" data-field="' + name + '"' + data(x.values) + ' value="' + attr(value) + '"' + (x.step ? ' step="' + x.step + '"' : '') + (x.id ? ' id="' + x.id + '"' : '') +
      ' aria-label="' + esc(x.label) + '"' + (x.hint == null ? '' : ' placeholder="' + esc(x.hint) + '"') + (x.title ? ' title="' + esc(x.title) + '"' : '') + (x.cls ? ' class="' + x.cls + '"' : '') + ' spellcheck="false">';
  }
  // rows: [value, text, group]. how: 'set' for the program, 'ask' for the page. o: { values, label, id, title }
  function choice(how, type, name, value, rows, o) {
    const x = o || {}, one = ([v, t]) => '<option value="' + attr(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(t) + '</option>';
    const groups = [...new Set(rows.map((r) => r[2] || ''))];
    return '<select data-' + how + '="' + type + '"' + (name ? ' data-field="' + name + '"' : '') + data(x.values) + ' aria-label="' + esc(x.label) + '"' + (x.id ? ' id="' + x.id + '"' : '') + (x.title ? ' title="' + esc(x.title) + '"' : '') + '>' +
      groups.map((g) => { const list = rows.filter((r) => (r[2] || '') === g).map(one).join(''); return g ? '<optgroup label="' + esc(g) + '">' + list + '</optgroup>' : list; }).join('') + '</select>';
  }
  const head = (text, side) => '<div class="head"><h2>' + esc(text) + '</h2>' + (side || '') + '</div>';
  const dim = (text) => '<span class="dim">' + esc(text) + '</span>';
  const line = (text, cls) => (text ? '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(text) + '</p>' : '');
  const row = (html) => (html ? '<div class="row">' + html + '</div>' : '');
  // Name and value pairs. rows: [name, value, class of the value]. An empty value leaves the pair out.
  const facts = (rows) => { const list = rows.filter((r) => r[1] !== '' && r[1] != null); return list.length ? '<dl class="facts">' + list.map(([k, v, c]) => '<dt>' + esc(k) + '</dt><dd' + (c ? ' class="' + c + '"' : '') + '>' + esc(v) + '</dd>').join('') + '</dl>' : ''; };
  const list = (rows) => (rows && rows.length ? '<ul>' + rows.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '');
  // A list that opens. It stays as it was when the page is drawn again.
  const fold = (id, title, html, open) => '<details data-fold="' + id + '"' + (open && open[id] ? ' open' : '') + '><summary>' + esc(title) + '</summary>' + html + '</details>';
  // columns: [title, class]. title null: the title of the column before it stands over this one too.
  // rows: { cells: [html], on } or { wide: html } for a row over every column. A cell null: the cell above it stands beside this row too.
  //   on: [kind, name, values], kind 'act' or 'do': a click on the row beside its buttons does the same as a button.
  //   The row needs a button for it too: a row has no place for the keyboard.
  function table(columns, rows, cls, label) {
    const heads = [], tag = (name, c, more) => '<' + name + (c ? ' class="' + c + '"' : '') + (more || '') + '>';
    for (const [t, c] of columns) if (t == null && heads.length) heads[heads.length - 1].n++; else heads.push({ t, c, n: 1 });
    const span = (k, i) => { let n = 1; while (rows[k + n] && rows[k + n].cells && rows[k + n].cells[i] === null) n++; return n > 1 ? ' rowspan="' + n + '"' : ''; };
    const cells = (r, k) => tag('tr', '', r.on ? ' data-' + r.on[0] + '="' + r.on[1] + '"' + data(r.on[2]) : '') + r.cells.map((c, i) => (c === null ? '' : tag('td', columns[i][1], span(k, i)) + c + '</td>')).join('') + '</tr>';
    return tag('table', cls, label ? ' aria-label="' + esc(label) + '"' : '') + '<thead><tr>' + heads.map((h) => tag('th', h.c, h.n > 1 ? ' colspan="' + h.n + '"' : '') + esc(h.t) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r, k) => (r.wide != null ? '<tr class="more"><td colspan="' + columns.length + '">' + r.wide + '</td></tr>' : cells(r, k))).join('') + '</tbody></table>';
  }

  const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const two = (n) => String(n).padStart(2, '0');
  const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); };
  const clock = (ms) => { const d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); };
  // The age of a time, short: "4m", "3h", "2d".
  function age(ms, now) {
    const m = Math.max(0, Math.floor((now - ms) / 60000));
    return m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : Math.floor(m / 1440) + 'd';
  }
  const when = (ms, now) => (dayOf(ms) === dayOf(now) ? clock(ms) : dayOf(ms).slice(5) + ' ' + clock(ms));
  const span = (min) => (min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min');
  const keys = (accel) => String(accel || '').replace(/Control/g, 'Ctrl');
  // "Horror Beak, Holy Longsword" to its name and its base. The base is '' when the name has it: "Exceptional Cinquedea, Cinquedea".
  const named = (t) => { const i = t.lastIndexOf(', '), n = i > 0 ? t.slice(0, i) : t, base = i > 0 ? t.slice(i + 2) : ''; return [n, n.includes(base) ? '' : base]; };
  // What a page of Build opens on, for the button of a step: the next point on the tree, the row of a place on Gear.
  const goOf = (s) => (s.sub === 'tree' ? 'next' : s.sub !== 'gear' ? null : s.slot ? s.slot + ':0' : s.trade ? s.trade + ':' + (s.idx || 0) : null);
  // The button of a step or a fault: the action that ends it. a: { type, label, off, values }. off: it runs now.
  const answer = (a) => { if (!a) return ''; const v = Object.assign({}, a); delete v.type; delete v.label; delete v.off; return act(a.type, a.label, v, { off: a.off }); };
  // Why Ctrl+D starts no check now (keysView in main.js). text: the reason. type: the switch that ends it. keys: what
  // starts a check, '' when nothing does.
  const COPY = {
    price: { text: 'Price check is off.', type: 'priceToggle', keys: '' },
    key: { text: 'Check with Ctrl+D is off.', type: 'copyKeyToggle', keys: 'Ctrl+C' },
    start: { text: 'The clipboard helper is starting.', keys: '' },
    down: { text: 'The clipboard helper stopped.', keys: 'Ctrl+C' }
  };
  const copyKey = (why) => COPY[why] || { text: '', keys: 'Ctrl+D' };
  // The same as one line with the switch.
  const offLine = (why) => { const c = copyKey(why); return c.text ? '<div class="row warn"><span>' + esc(c.text) + '</span>' + (c.type ? act(c.type, 'Turn on', { on: true }) : '') + '</div>' : ''; };
  // Copies the text the game takes for a price note. c: { id, note }.
  const copyNote = (c) => act('copy', 'Copy price', { id: c.id, text: c.note, label: c.note }, { title: 'Copies ' + c.note + '. Paste it as the note of the item in the stash.' });
  // The colour of a verdict in a row, and of the line that says what to do. An item without a price to list at needs a look.
  const tone = (c) => (c.verdict === 'By hand' ? 'measure' : c.todo || 'none');
  const doTone = (a) => (a.text === 'Price it by hand' ? ' class="warn"' : a.key === 'list' || a.key === 'wear' ? ' class="good"' : '');
  // What to do with a checked item. text: a.text or a.full. keys: what starts a check. why: the reason of a check that measured nothing. "Check again" says it.
  const advice = (a, text, keys, why) => '<p>Do: <b' + doTone(a) + '>' + esc(text) + '</b>' + (a.key === 'measure' && keys ? '. Hover it and press ' + esc(keys) + '.' : '') + '</p>' + line(a.more) + line(a.key === 'measure' ? String(why || '').replace(/(.) No price was measured\.$/, '$1') : why, 'dim');
  return { tone, doTone, named, goOf, advice, esc, act, use, toggle, field, choice, head, dim, line, row, facts, list, fold, table, count, dayOf, clock, age, when, span, keys, answer, copyKey, offLine, copyNote };
})();
window.Kit = Kit;
if (typeof module !== 'undefined' && module.exports) module.exports = Kit;
