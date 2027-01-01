'use strict';
// Home: the last price check, the question about an own listing, the checks before it, the Craft summary, the next step of the build and what a full reading of
// the character still needs.
// Limit: 160 words and 22 controls with the navigation bar, an update and one fault (scripts/test-ui-pages.js).
// A page: { frame(sec, ctx) -> html with an element for every part, parts(sec, ctx) -> { id: html }, does, asks, after }
//   A part with '' is hidden. Only parts with a new text are written to the page.
window.Pages.home = (() => {
  const K = window.Kit;

  const frame = () => '<div class="cols"><div class="col"><section id="homeLast"></section><section id="homeOwn"></section><section id="homeRecent"></section></div>' +
    '<div class="col side"><section id="homeCraft"></section><section id="homeStep"></section><div id="homeRead"></div></div></div>';

  // What to do and its button, then how (readingOf in src/main/appState.js). The scan stands before the capture. Hidden with nothing open. step: the step of the build on the page. A button it has is not repeated.
  const READ = { scan: ['scanGems', 'Scan', { from: 'button' }], capture: ['captureStart', 'Capture gear', { open: 1 }], stop: ['captureStop', 'Stop capture', { home: true }] };
  function reading(r, step) {
    if (!r) return '';
    const [type, label, values] = READ[r.kind];
    return '<div class="row"><span>' + K.esc(r.text) + '</span>' + (((step || {}).act || {}).type === type ? '' : K.act(type, label, values)) + '</div>' + K.line(r.hint, 'dim');
  }
  // The copy key does nothing: the reason and the switch. A helper that stopped is in the fault line.
  const off = (why) => (why && why !== 'down' ? K.offLine(why) : '');
  function last(c, copy, ctx) {
    const keys = K.copyKey(copy).keys;
    if (!c) return K.head('Last check') + off(copy) + K.line('No checks yet.' + (keys ? ' Hover an item and press ' + keys + '.' : ''), 'dim');
    const list = !!c.act && c.act.key === 'list', skip = !!c.act && c.act.key === 'skip';
    const [name, base] = K.named(c.name);
    return K.head('Last check', K.dim(K.age(c.at, ctx.now))) + off(copy) + '<p class="name">' + K.esc(name) + '</p>' + K.line([base, c.cls].filter(Boolean).join(', '), 'dim') + (c.act ? K.line(c.own) + K.advice(c.act, c.act.text, keys, c.why) : K.line(c.own) + K.line(c.why, 'dim')) +
      (skip ? '' : K.facts([['Slow sale', c.slow], ['Confidence', c.confidence]])) + (c.wear ? K.line(c.wear.text, 'good') : '') +
      K.row((list && c.note ? K.copyNote(c) : '') + (c.trade ? K.act('checkTrade', 'Search', { id: c.id }) : '') + (c.craft && !skip ? K.act('checkCraft', 'Craft', { id: c.id }) : ''));
  }
  // One own listing that was not copied in a later round (asks in src/main/ownListings.js). After the answer the next one stands here.
  function listing(o, ctx) {
    if (!o) return '';
    return K.head('Own listing', o.more ? K.use('own', o.more + ' more', { id: o.n }) : '') + '<div class="row"><span class="grow" title="' + K.esc(o.name) + '">' + K.esc(K.named(o.name)[0] + (o.ask ? ', ' + o.ask : '')) + '</span>' +
      K.dim(o.left ? 'Left the trade site' : 'Seen ' + K.age(o.seen, ctx.now) + ' ago') + '</div>' + K.row(K.use('ownSay', 'Sold', { id: o.n, say: 'ownSold' }) + K.use('ownSay', 'Still listed', { id: o.n, say: 'ownStand' }));
  }
  // The age stands in a row when it differs from the row above it.
  function recent(rows, ctx) {
    if (!rows.length) return '';
    const age = rows.map((c) => K.age(c.at, ctx.now));
    return K.head('Earlier checks', K.use('checks', 'All checks')) +
      '<ul class="lines">' + rows.map((c, i) => '<li><span class="verdict ' + K.tone(c) + '">' + K.esc(c.verdict) + '</span><span class="grow">' + K.use('check', K.named(c.name)[0], { id: c.id }, { cls: 'link', title: c.name }) + '</span><span class="amount">' + (c.mark ? K.dim(c.mark) + ' ' : '') + K.esc(c.price) + '</span><span class="age dim">' + (age[i] === age[i - 1] ? '' : age[i]) + '</span></li>').join('') + '</ul>';
  }
  // With a session: the item and its next step. Without one: the craft that pays, a copy that needs a lower price, the first test, or the closest craft.
  function craft(b) {
    const x = b || {}, s = x.session, run = x.run, n = x.counts, near = x.near;
    const price = run && !s ? '<p class="row">' + K.dim('Price run: ' + (run.nextAt ? 'next ' + K.clock(Date.parse(run.nextAt) || +run.nextAt) : run.state === 'held' ? 'paused' : run.done < run.total ? run.done + ' of ' + run.total + ' searches' : 'limit reached') + (run.slow ? ', slow while the game is open' : '')) + K.act('priceRun', 'Turn off', { on: false }, { title: 'The 12-hour run of the Craft page. Its settings are there' }) + '</p>' : '';
    const body = s ? K.facts([['Item', x.item ? x.item.name : ''], ['Spent', s.spentText || (s.steps ? K.count(s.steps, 'step') : '')], ['Next', s.nextText]]) :
      x.best ? (x.buyText ? '<p>Buy: <b>' + K.esc(x.buyText.replace(/\.$/, '')) + '</b></p>' : K.line(x.best.name)) + K.line(x.best.profitText + '.') :
        !n ? K.line('Target figures are not ready.', 'dim') :
          near && near.status === 'late' ? '<p><b>' + K.esc(near.name) + '.</b></p>' :
          x.lucky ? K.line('Best long shot', 'dim') + '<p><b>' + K.esc(x.lucky.name) + '</b></p>' + K.line(x.lucky.text + '.') :
          near && near.status === 'fixed' && x.buyText ? '<p><b>No craft is proven to pay. Test one copy.</b></p><p>Buy: <b>' + K.esc(x.buyText) + '</b></p>' :
          '<p><b>No craft is proven to pay. Buy no base.</b></p>' + (near ? K.line('Closest: ' + near.name + '.') + (near.needText ? K.line('It needs a chance of ' + near.needText + '.' + (near.rangeText ? ' Not proven: ' + near.rangeText + '.' : ''), 'dim') : '') : n.none ? K.line(K.count(n.none, 'target') + (n.none === 1 ? ' has' : ' have') + ' no measured price.', 'dim') : '');
    return K.head('Craft') + body + price + K.row(K.act('page', 'Open Craft', { page: 'craft' }));
  }
  function step(s, more, free) {
    if (free) return K.head('Build') + K.line('No build is in use.', 'dim') + K.row(K.use('open', 'Add a build', { page: 'settings' }));
    const open = K.use('open', s && s.sub === 'tree' ? 'Show on the tree' : 'Open Build', { page: 'build', sub: s && s.sub ? s.sub : 'character', go: s ? K.goOf(s) : null });
    if (!s) return K.head('Build') + K.line('No open step.', 'dim') + K.row(open);
    const buy = s.buy && !s.search ? [s.buy, s.short].filter(Boolean).join(', ') : ''; // the item to buy with its price. The text of a step with a search names the item
    const facts = K.facts([[buy ? 'Buy' : 'Cost', buy || s.cost], ['Gain', s.gain], ['Needs', s.needs]]);
    return K.head('Build', more ? K.dim(K.count(more, 'more step')) : '') + '<p><b>' + K.esc(s.text) + '</b></p>' + (facts || K.line(s.note, s.kind === 'warn' ? 'warn' : 'dim')) +
      K.row((s.trade ? K.act('trade', 'Search', { slot: s.trade, idx: s.idx }) : s.search ? K.act('stepTrade', 'Search', { key: s.key }) : '') + K.answer(s.act) + open);
  }
  // 6 earlier checks, fewer beside long parts: the words and the controls of the page stay under their limits. BAR, BAR_KEYS: the words and
  // the controls of the bar with an update.
  const LIMIT = 160, BAR = 13, KEYS = 22, BAR_KEYS = 7, ROWS = 6, FEW = 2;
  const controls = (html) => html.split('<button').length - 1;
  const words = (html) => html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  function parts(h, ctx) {
    const out = { homeLast: last(h.last, h.copy, ctx), homeOwn: listing(h.own, ctx), homeRecent: '', homeCraft: h.craft === null ? '' : craft(h.craft), homeStep: step(h.step, h.more, h.free), homeRead: reading(h.reading, h.step) };
    const faults = Array.isArray(ctx.faults) ? ctx.faults.map((f) => f.text + ' ' + ((f.act || {}).label || '')) : [];
    const used = Object.values(out).concat(faults).reduce((n, t) => n + words(t), BAR), held = Object.values(out).reduce((n, t) => n + controls(t), BAR_KEYS) + (Array.isArray(ctx.faults) ? ctx.faults.filter((f) => f.act).length : 0);
    const fits = (html) => used + words(html) <= LIMIT && held + controls(html) <= KEYS;
    let n = Math.min(ROWS, (h.recent || []).length);
    while (n > FEW && !fits(recent(h.recent.slice(0, n), ctx))) n--;
    out.homeRecent = recent((h.recent || []).slice(0, n), ctx);
    return out;
  }
  // Prices opens with the whole list: a search, a day or a class of before is cleared.
  const all = (ctx) => { ctx.clear('prices'); ctx.act({ type: 'checkFind', find: '', cls: '', day: '', todo: '' }); };
  let said = 0; // the second press of a double click would answer for the next item
  return { frame, parts, does: {
    ownSay: (el, ctx) => { if (Date.now() - said < 600) return; said = Date.now(); ctx.act({ type: el.dataset.say, id: el.dataset.id }); },
    own: (el, ctx) => { ctx.seek('prices', 'ownSold', el.dataset.id); ctx.act({ type: 'page', page: 'prices' }); },
    checks: (el, ctx) => { all(ctx); ctx.act({ type: 'page', page: 'prices' }); },
    check: (el, ctx) => { all(ctx); ctx.act({ type: 'checkShow', id: el.dataset.id, on: true }); ctx.seek('prices', 'checkShow', el.dataset.id); ctx.act({ type: 'page', page: 'prices' }); }
  } };
})();
