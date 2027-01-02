'use strict';
// Build: the character against the guide. Sub pages: Character, Gear, Charms and flasks, Gems, How to play, Passive tree, Ascendancy.
// The figures come from src/main/appState.js (build). The tree is drawn by renderer/treeDraw.js from data/tree.js.
window.Pages.build = (() => {
  const K = window.Kit;
  const SUBS = [['character', 'Character'], ['gear', 'Gear'], ['flasks', 'Charms and flasks'], ['gems', 'Gems'], ['play', 'How to play'], ['tree', 'Passive tree'], ['asc', 'Ascendancy']];
  const ELE = [['fire', 'Fire'], ['cold', 'Cold'], ['lightning', 'Lightning'], ['chaos', 'Chaos']], ATTR = [['str', 'Str'], ['dex', 'Dex'], ['int', 'Int']];
  const LABEL = Object.fromEntries(ELE.concat(ATTR));
  const subOf = (ctx) => (SUBS.some(([k]) => k === ctx.ui.sub) ? ctx.ui.sub : 'character');
  const comma = (list) => (list || []).join(', ');

  const BODY = {
    character: '<section id="bdSteps"></section><div class="cols even"><div class="col"><section id="bdTotals"></section></div><div class="col"><section id="bdChecks"></section><section id="bdNote"></section><section id="bdSession"></section></div></div>',
    gear: '<section id="bdCopied"></section><section id="bdSum"></section><section id="bdGear"></section><section id="bdJewels"></section><section id="bdSquire"></section><section id="bdTyped"></section>',
    flasks: '<section id="bdCopied"></section><section id="bdFlasks"></section><section id="bdGuideFlasks"></section><div class="cols"><section id="bdCharms"></section><section id="bdSlots"></section></div>',
    gems: '<section id="bdPick"></section>GEMS<div class="cols even"><section id="bdNext"></section><section id="bdVendor"></section></div>',
    play: '<section id="bdKeys"></section><section id="bdUse"></section><section id="bdPlayNote"></section>',
    tree: '<div class="cols tree"><div class="stage" id="bdMap"></div><div class="col side"><section id="bdNode"></section><section id="bdTree"></section></div></div>',
    asc: '<div class="cols tree"><div class="stage" id="bdMap"></div><div class="col side"><section id="bdNode"></section><section id="bdAsc"></section></div></div>'
  };
  const frame = (b, ctx) => (b.none ? '<section id="bdNone"></section>' : '<div class="subs"><div id="bdSubs" class="row"></div><div id="bdStage" class="row"></div></div><section id="bdFirst"></section>' + BODY[subOf(ctx)].replace('GEMS', gemParts(b)));
  // The gems to cut stand first while one is missing.
  const gemParts = () => '<section id="bdMinions"></section><section id="bdGems"></section><section id="bdMissing"></section>';

  // ---------- top ----------
  const subs = (ctx) => SUBS.map(([k, t]) => K.use('sub', t, { sub: k }, { cls: 'tab', more: ' aria-pressed="' + (k === subOf(ctx)) + '"' })).join('');
  // The choice of the stage opens with the button. It stays open while another stage than the current one is on the page. That one can be made the current stage.
  function stage(b, ctx) {
    const s = b.stage, other = s.at !== s.live, open = other || !!ctx.ui.stage;
    return (b.players ? K.choice('set', 'player', 'i', b.pid, b.players.map((p) => [p.id, p.label]), { label: 'Player' }) : '') +
      (open ? K.choice('set', 'view', 'idx', s.at, s.names.map((n, i) => [i, n]), { label: 'Stage of the guide' }) : K.dim(s.names[s.live])) +
      (other ? K.act('view', 'Current stage', {}) + K.act('ownStage', 'This is my stage', { idx: s.at }, { title: 'Steps, totals and checks use this stage. It counts until your level reaches the next stage of the guide' }) : K.use('stage', 'Other stage', null, { more: ' aria-expanded="' + open + '"' })) +
      (s.own && !other ? K.dim('Chosen by you.') + K.act('ownStage', 'Choose by level', {}, { title: 'The level of the character chooses the stage again' }) : '');
  }
  // The stage of a list that stays the one of the current stage while another stage is open.
  const ofStage = (b) => (b.stage && b.stage.at !== b.stage.live ? K.dim('For the current stage: ' + b.stage.names[b.stage.live] + '.') : '');

  // ---------- character ----------
  // One scan reads everything it finds on the screen. The panel has to be open in the game.
  const scanButton = () => K.act('scanGems', 'Scan', { from: 'button' }, { title: 'Reads the game screen: character panel, gems, unspent passive points, quest rewards, Runeshape rewards' });
  const scan = (b, text, how) => K.row((text ? '<span>' + K.esc(text) + '</span>' : '') + scanButton() + K.dim(how + ' ' + K.keys(b.gems.scanKey) + '.'));
  const PANEL = 'In the game press C, then';

  // ---------- next steps ----------
  // One row for each step: number, kind, text, cost, buttons. The text opens the rest: what to buy, cost, gain, needs, note, and for the passive step the
  // choices for the node that pays. One step is open at a time: at the start a step with a warning, else none. The first line of the page names the best one.
  const stepId = (s) => s.key || (s.tag === 'Passive' || s.tag === 'Atlas' ? s.tag : s.tag + ':' + s.text);
  function openStep(b, ctx) {
    const at = b.steps.findIndex((s) => stepId(s) === ctx.ui.step), first = b.steps.findIndex((s) => s.kind === 'warn');
    return ctx.ui.step === '' ? -1 : at >= 0 ? at : first;
  }
  const PLACE = { gear: 'Open Gear', flasks: 'Open Charms and flasks', gems: 'Open Gems', tree: 'Show on the tree', asc: 'Open Ascendancy' };
  // short: the search, or the button to the place of the step. The list of steps has the others.
  function stepButtons(s, short) {
    const a = short && (s.trade || s.search || s.sub) ? null : s.act, own = a ? Object.fromEntries(Object.entries(a).filter(([k]) => !['type', 'label', 'off'].includes(k))) : null;
    const out = (s.trade ? K.act('trade', 'Search', { slot: s.trade, idx: s.idx }, { title: 'Opens a search for this slot on the trade site' }) : s.search ? K.act('stepTrade', 'Search', { key: s.key }, { title: 'Opens the search for this item on the trade site' }) : '') +
      (a ? K.act(a.type, a.label, own, { off: a.off, title: s.hint }) : '') + (s.page === 'atlas' ? K.act('page', 'Open Atlas', { page: 'atlas', tree: s.tree }) : '');
    if (short && out) return out;
    return out && s.sub !== 'tree' ? out : out + (PLACE[s.sub] ? K.use('sub', PLACE[s.sub], { sub: s.sub, go: K.goOf(s) }) : '');
  }
  // The first line of every sub page: the best step that can be done now, its reason and its button. A step of a later level stands there when nothing else is open.
  function first(b) {
    const s = b.steps.find((x) => !/ at level \d+$/.test(x.text)) || b.steps[0];
    if (!s) return '';
    const why = s.gain ? s.gain + (/\(estimate\)/.test(s.note) ? ' (estimate)' : '') : String(s.note || '').split('. ')[0];
    return '<div class="row first"><span><b>Next: ' + K.esc(s.text) + '.</b>' + (why ? ' ' + K.esc(why.replace(/\.$/, '')) + '.' : '') + '</span>' + stepButtons(s, true) + '</div>';
  }
  // The choices for a taken node of the plan: what it gives, and whether it stays. The game log does not state the attribute.
  const GIVES = [['s', 'Strength'], ['d', 'Dexterity'], ['i', 'Intelligence']];
  function nodeSet(n) {
    return '<h3>' + K.esc(n.name) + '</h3>' +
      (n.attribute ? K.row(K.dim('This node gives') + GIVES.map(([v, t]) => K.act('nodeAttr', t, { id: n.id, value: v }, { cls: 'tab', more: ' aria-pressed="' + (n.attr === v) + '"', title: n.attr === v ? 'Press again to take it back' : '' })).join('')) : '') +
      (n.lines.length ? K.line('Read the node in the game first.', 'warn') + n.lines.map((t) => K.line(t)).join('') : K.line(n.text, 'good')) +
      K.row(K.toggle('nodeKeep', 'Keep this node', n.keep, { id: n.id, on: !n.keep }, { id: 'keep' + n.id, title: 'The plan does not refund this node' }));
  }
  // The other items for the same step, from data/gear-goals.json.
  const upper = (v) => String(v == null ? '' : v).replace(/^./, (c) => c.toUpperCase());
  const others = (s) => (s.options && s.options.length > 1 ? '<h3>Other buys, most damage for each Divine first. Asks on ' + K.esc(s.asked) + '</h3>' + K.table([['Buy'], ['Asks', 'one'], ['Limit', 'num'], ['Gain'], ['Action', 'one']], s.options.slice(1).map((x) => ({ cells: [
    K.esc(x.buy), K.dim(x.asks), K.esc(x.limit + ' Divine'), K.esc(upper(x.gain)), K.act('stepTrade', 'Search', { key: s.key, id: x.id })] }))) : '');
  const stepMore = (s) => K.facts([['Buy', s.buy && !s.search ? s.buy + ' at the currency exchange' : s.buy], ['Cost', s.cost], ['Gain', s.gain], ['Needs', (s.nodes || []).some((n) => n.lines.length) ? '' : s.needs], ['Note', s.info == null ? s.note : s.info]].map(([k, v]) => [k, upper(v)])) + others(s) + (s.nodes || []).map(nodeSet).join('');
  function steps(b, ctx) {
    if (!b.steps.length) return K.head('Next steps', ofStage(b)) + K.line('No open step.', 'dim');
    const at = openStep(b, ctx);
    return K.head('Next steps', ofStage(b) + K.dim(b.stepsNote)) + K.table([['', 'num'], ['Type'], ['Step'], ['Cost', 'num'], ['Action', 'acts']], b.steps.flatMap((s, i) => {
      const more = stepMore(s), id = stepId(s), open = i === at && !!more;
      const row = { on: more ? ['do', 'step', { id }] : null, cells: [K.dim(i + 1), '<span class="' + (s.kind === 'warn' ? 'warn' : 'dim') + '">' + K.esc(s.tag) + '</span>', more ? K.use('step', s.text, { id }, { cls: 'link', more: ' aria-expanded="' + open + '"' }) : K.esc(s.text), K.dim(s.short), stepButtons(s)] };
      return open ? [row, { cells: ['', '', more, '', ''] }] : [row];
    }), '', 'Next steps');
  }

  // ---------- totals ----------
  // What each total is now, what it needs and where a scanned one is from. A short one names the worn pieces to change. A total that is not known is a range.
  // The figures with no need and the reasons for the needs are in closed parts.
  const SCANNED = { none: 'Character panel not scanned.', old: 'Character panel scanned before a change.', read: '' };
  function totals(b, ctx) {
    const t = b.totals;
    if (!t) return K.head('Totals', ofStage(b)) + K.line('No figures yet. Save your worn gear or scan the character panel.', 'dim') + scan(b, '', PANEL);
    const ele = t.rows.filter((r) => r.full), rest = t.rows.filter((r) => r.rest), why = t.rows.filter((r) => r.why), gems = t.rows.filter((r) => r.open), range = t.rows.some((r) => r.scan);
    const one = { label: ele.map((r, i) => (i ? r.label.toLowerCase() : r.label)).join(', '), now: ele.map((r) => r.now).join(', '), need: (ele[0] || {}).need, source: (ele[0] || {}).source };
    const rows = t.rows.filter((r) => !r.rest && !(ele.length === 3 && r.full && r !== ele[0])).map((r) => (ele.length === 3 && r === ele[0] ? one : r));
    const need = (r) => (r.open ? 'up to ' + r.open.need : r.need || ''), source = (r) => (t.panel === 'none' && r.source === 'Not scanned' ? '' : r.source), from = rows.some(source); // the line over the table says it for all
    return K.head('Totals', ofStage(b) + K.dim('Estimates. Gear, passives and guide.')) + scan(b, SCANNED[t.panel], PANEL) + K.table([['Total'], ['Now', 'num'], ['Needs']].concat(from ? [['Source', 'dim']] : []), rows.map((r) => ({ cells: [
      K.esc(r.label), '<span class="' + (r.low ? 'warn' : '') + '">' + K.esc(r.now) + '</span>', '<span' + (r.why ? ' title="' + K.esc(r.why) + '"' : '') + '>' + K.esc(need(r)) + '</span>' + (r.more ? '<div class="warn">' + K.esc(r.more) + '</div>' : '') + (r.note ? '<div class="dim">' + K.esc(r.note) + '</div>' : '')
    ].concat(from ? K.esc(source(r)) : []) }))) + K.line(t.last, 'warn') + (rest.length ? K.fold('rest', 'All totals', K.facts(rest.map((r) => [r.label, r.now])), ctx.open) : '') +
      (why.length || t.note ? K.fold('ranges', range ? 'About the ranges' : 'About the needs', K.facts(why.map((r) => [r.label, r.why.split('. Not counted: ')[0]])) + t.rows.filter((r) => r.parts && r.parts.length).map((r) => K.line('Parts of the ' + r.label + ':') + K.list(r.parts)).join('') +
        gems.map((r) => K.line(comma(r.open.gems) + (r.open.gems.length === 1 ? ' needs ' : ' need ') + r.open.need + ' ' + r.label + ' at gem level ' + r.open.level + '.')).join('') + (gems.length ? K.row(K.dim('Type the gem levels for the exact figure.') + K.use('sub', 'Open Gems', { sub: 'gems' })) : '') + K.line(t.note, 'dim'), ctx.open) : '');
  }
  // One line with the count and the open rows. It opens to every row.
  function checklist(b, ctx) {
    const c = b.checks, open = c.rows.filter((x) => !x.done), done = c.rows.filter((x) => x.done), names = open.map((x) => (/^Open: /.test(x.note) ? x.note.slice(6) : x.text));
    const one = (x) => '<li>' + (x.act ? K.act(x.act, x.done ? 'Undo' : 'Done', { key: x.key }) : '') + '<span class="grow">' + K.esc(x.text) + (x.note ? ' <span class="dim">' + K.esc(x.note) + '</span>' : '') + '</span></li>';
    return K.fold('checks', c.title + ': ' + c.done + ' of ' + c.total + '.' + (names.length ? ' Open: ' + names.slice(0, 3).join('. ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '') + '.' : ''), '<ul class="lines">' + open.concat(done).map(one).join('') + '</ul>' + K.line(c.note, 'dim'), ctx.open);
  }
  // The note of the stage with its line breaks, and the tips of the build.
  const note = (b, ctx) => (b.note || b.tips.length ? K.fold('note', 'Guide note', K.line(b.note, 'note') + (b.tips.length ? '<h3>Tips</h3>' + K.list(b.tips) : ''), ctx.open) : '');
  function session(b, ctx) {
    const s = b.session, live = s.now && s.start ? Object.assign({}, s.now, { minutes: Math.max(0, Math.floor((ctx.now - s.start) / 60000)) }) : null;
    const text = (x) => K.span(x.minutes) + ', ' + K.count(x.deaths, 'death') + (x.worst ? ', most in ' + x.worst : '') + (x.to > x.from ? ', level ' + x.from + ' to ' + x.to : '');
    return live || s.last ? K.fold('session', 'Session', K.facts([['Now', live ? text(live) : ''], ['Last', s.last ? text(s.last) : '']]), ctx.open) : '';
  }

  // ---------- gear ----------
  const part = (title, rows) => (rows && rows.length ? '<div><h3>' + title + '</h3>' + K.list([...new Set(rows)]) + '</div>' : '');
  // The button that saves the copied item as worn. A ring and a charm have one for each place, with the item it replaces.
  const wearing = (c) => K.row(c.places && !c.isWorn ? K.dim('Wearing this in') + c.places.map((x) => K.act('equip', x.label + ', ' + (x.name || 'empty'), { slot: x.slot }, { title: x.name ? 'Saves it in place of ' + x.name : 'Saves it in the empty slot' })).join('')
    : c.place ? K.act('equip', 'Wearing this', { slot: c.place }, { title: 'Saves it as the worn item of the slot' }) : '');
  // The last copied item against the worn one, on the page it belongs to: Gear, or Charms and flasks. The block is short: name, verdict,
  // change, what breaks, what to do, the buttons. The rest opens on a click.
  const WORD = { upgrade: 'Upgrade', unique: 'Build unique', good: 'Good fit', side: 'Sidegrade', base: 'Craft base', skip: 'Skip', na: 'No use' };
  // The changes that end a break. The last line of the program names the breaks with none: they stand above it already.
  const LEFT = 'No change is known for: ', subject = (t) => t.split(/ (?:falls|rises|drops|is) /)[0];
  function repairs(c) {
    const own = c.repairs.filter((t) => !t.startsWith(LEFT)), left = c.repairs.find((t) => t.startsWith(LEFT));
    return own.concat(!left ? [] : own.length ? LEFT + left.slice(LEFT.length).split('; ').map(subject).join(', ') : 'No change is known.');
  }
  function copied(b, ctx) {
    const c = b.gear.copied, word = c && (c.isWorn ? (c.unsure ? 'Saved as worn, not sure' : 'Saved as worn') : c.trade ? 'Trade-off' : WORD[c.verdict] || ''), now = c && !c.isWorn;
    if (!c || c.page !== subOf(ctx)) return '';
    const bit = (name, v) => (v ? '<span>' + K.dim(name) + ' ' + K.esc(v) + '</span>' : ''), pair = (name, list) => (list.length ? '<dt>' + name + '</dt><dd>' + list.map((t) => '<div>' + K.esc(t) + '</div>').join('') + '</dd>' : '');
    const does = pair('Breaks', c.breaks.length ? [c.breaks.join('; ')] : []) + pair('To do', repairs(c)), more = [['fix', 'Fixes', c.gains], ['risk', 'Risks', c.risks], ['note', 'Notes', c.notes]].filter(([, , l]) => l.length);
    return K.head('Copied item', K.dim(c.slot)) + '<div class="brief"><b class="name">' + K.esc(c.name + (c.base && c.base !== c.name ? ', ' + c.base : '')) + '</b><span class="' + (now ? (word === 'Upgrade' ? 'good' : '') : c.unsure ? 'warn' : 'good') + '">' + K.esc(word + (now && c.pct != null ? ', ' + (c.pct > 0 ? '+' : '') + c.pct + '%' : '')) + '</span>' +
      (now ? bit('In place of', c.against) + bit('Damage, estimate', c.damage) + bit('Survival, estimate', c.survival) : '') + bit('Guide item', c.grade == null ? '' : c.grade + '%') + '</div>' + (does ? '<dl class="facts">' + does + '</dl>' : '') + K.line(c.wanted, 'dim') +
      (now && c.ask ? K.line('The program cannot tell if this item is worn.', 'warn') : '') + (now || c.unsure ? wearing(c) : '') +
      (more.length ? K.fold('copied', 'Details: ' + more.map(([w, , l]) => (w === 'fix' ? l.length + (l.length === 1 ? ' fix' : ' fixes') : K.count(l.length, w))).join(', '), '<div class="detail three">' + more.map(([, t, l]) => part(t, l)).join('') + '</div>', ctx.open) : '');
  }
  // The figures of the build: main skill, damage, survival, Spirit, and what a minion build needs. A field that is null has no row.
  // s: summary, p: profile of the state (src/main/appState.js). Both come from the guide and the data, so every text is escaped.
  // A gem that is bound to a monster has a place for its name in the data: "Spectre: {0}". The page leaves the place out.
  const plain = (name) => String(name == null ? '' : name).replace(/:?\s*\{\d*\}/g, '').trim(), num = (v) => Math.round(v).toLocaleString('en-US'), LISTED = 40;
  const DEFENCE = { armour: 'Armour', evasion: 'Evasion', es: 'Energy Shield', ward: 'Runic Ward', deflect: 'Deflection', block: 'Block', life: 'Life', mana: 'Mana' };
  function skillChoice(p) {
    const own = p.skillFrom === 'user', from = p.skillGuess ? 'A guess' : p.skillFrom === 'profile' ? 'From the build data' : 'From the guide', all = [...new Set(own && p.skill ? [p.skill].concat(p.skills || []) : p.skills || [])];
    if (all.length < 2 && !own) return K.esc(plain(p.skill || all[0])); // nothing to choose
    return K.choice('set', 'wornSetting', 'value', own ? p.skill : '', [['', from + (!own && p.skill ? ': ' + plain(p.skill) : '')]].concat(all.map((n) => [n, plain(n)])), { values: { key: 'mainSkill' }, label: 'Main skill', title: 'The damage figure and the item checks use this skill' });
  }
  // The monster a minion gem is bound to. A long list is a text field with suggestions.
  function monster(m) {
    const o = { values: { key: 'minion' }, label: 'Bound monster of ' + plain(m.gem) }, list = m.options || [];
    if (list.length && list.length <= LISTED) return K.choice('set', 'wornSetting', 'value', m.monster || '', [['', 'Not set']].concat([...new Set(m.monster ? [m.monster].concat(list) : list)].map((n) => [n, n])), o);
    return K.field('wornSetting', 'value', m.monster || '', Object.assign(o, { hint: 'Name of the monster', list: list.length ? 'bdMonsters' : null })) + (list.length ? '<datalist id="bdMonsters">' + list.map((n) => '<option value="' + K.esc(n) + '"></option>').join('') + '</datalist>' : '');
  }
  const inUse = (c) => '<label>' + K.esc(plain(c.gem)) + ' ' + K.field('wornSetting', 'value', c.guess || c.count == null ? '' : c.count, { kind: 'number', cls: 'short', values: { key: 'count:' + c.gem }, hint: typeof c.guess === 'number' ? c.guess : c.count, label: 'Number of ' + plain(c.gem) + ' in use', title: 'Empty: the number of the guide or the build data' }) + '</label>';
  // guide: a figure the guide states. buildData: the figure of the closest build of the data. minions: the Spirit of one of each minion and of a further one.
  function spirit(s, open) {
    const need = s.reserved, there = s.total, differs = (v) => v != null && (need == null || Math.round(v) !== Math.round(need)), short = (need != null && there != null && need > there) || s.life >= 100;
    const text = [need == null ? '' : num(need) + ' needed', there == null ? '' : num(there) + ' there', differs(s.guide) ? 'guide: ' + num(s.guide) : '', s.aim ? 'the guide asks for ' + num(s.aim) + ' or more' : '', differs(s.buildData) ? 'build data: ' + num(s.buildData) : '', s.life ? num(s.life) + '% of Life reserved' + (s.life >= 100 ? ', over the limit' : '') : ''].filter(Boolean).join(', ');
    return text && '<span' + (short ? ' class="warn"' : '') + '>' + K.esc(text) + '</span>' + (s.minions ? '<div class="dim">' + K.esc(s.minions) + '</div>' : '') + (s.lines && s.lines.length ? K.fold('spirit', 'Parts of the Spirit', K.list(s.lines), open) : '');
  }
  // The damage figure. It names its skill when that is another one than the main skill of the page, else the part of the skill.
  function damageOf(S, main) {
    const u = S.use || {}, other = u.skill && u.skill !== main ? u.skill : '', slow = S.rate && S.rate[1] > 0 && S.rate[1] < 0.2 && !S.perUse ? Math.round(1 / S.rate[1]) : 0, word = u.trigger ? 'trigger' : 'use', part = S.part && S.part !== S.skill && plain(S.part) !== other ? ' ' + K.dim('(' + plain(S.part) + ')') : '';
    return K.esc([...new Set(S.damage.map(num))].join(' to ') + (!S.perUse ? ' each second' + (other && ', ' + other) : other ? ', one ' + word + ' of ' + other : ' for one ' + word) + (slow ? ', one use in ' + slow + ' seconds' : '') + (S.ofGuide ? ', with the weapon of the guide' : '')) + part;
  }
  // What the high end of the damage needs: the first conditions in one line, all of them with their share as the tooltip.
  const UP_SHOWN = 4;
  function highEnd(l) {
    const all = l || [], rest = all.length - UP_SHOWN, title = all.map((x) => plain(x.text) + '. ' + num(x.less) + '% less without it').join('\n');
    return all.length ? '<span title="' + K.esc(title) + '">' + K.esc(all.slice(0, UP_SHOWN).map((x) => plain(x.text)).join('; ') + (rest > 0 ? '; ' + rest + ' more' : '')) + '</span>' : '';
  }
  function figures(b, ctx) {
    const s = b.gear.summary, p = b.gear.profile, rows = [], put = (k, html, wide) => { const c = wide ? ' class="wide"' : ''; if (html) rows.push('<dt' + c + '>' + K.esc(k) + '</dt><dd' + c + '>' + html + '</dd>'); }; // wide: a row of its own
    if (!b.gear.live || (!s && !p)) return '';
    const S = s || {}, why = S.reasons || {}, sp = S.spirit || {}, off = (t) => (t ? '<span class="dim">' + K.esc(t) + '</span>' : '');
    if (p) put('Main skill', skillChoice(p) + (p.skillIn ? ' ' + K.dim('in ' + plain(p.skillIn)) : '') + (p.skillGuess ? ' ' + K.dim('The guide names no main skill') : ''));
    if (p && p.minion) put('Bound monster', monster(p.minion));
    if (p && (p.counts || []).length) put('Number in use', '<div class="row">' + p.counts.map(inUse).join('') + '</div>', p.counts.length > 2);
    if (S.damage) put('Damage', damageOf(S, plain((p && p.skill) || S.skill)) + (S.upper ? ' <span class="warn"' + (typeof S.upper === 'string' ? ' title="' + K.esc(S.upper) + '"' : '') + '>upper value</span>' : ''));
    else put('Damage', off(why.damage));
    if (S.damage) put('High end with', highEnd(S.upTo), true);
    put('Survival', S.survival == null ? off(why.survival) : K.esc(num(S.survival) + ' damage'));
    if (S.ward) put('Runic Ward', K.esc(num(S.ward)));
    if (S.manaFirst) put('Mana', K.esc((S.mana == null ? '' : num(S.mana) + ', ') + num(S.manaFirst) + '% of damage taken from Mana first'));
    put('Spirit', spirit(sp, ctx.open));
    // Another build of the data stands in for this guide: what the item checks and the searches use.
    if (p && p.match !== 'ascendancy-skill') { const W = p.weapons || {}, off = comma(W.off || []); put('Weapons', K.esc([comma(W.main || []), off && 'Off hand: ' + off].filter(Boolean).join('. '))); put('Defence', K.esc(comma((p.defences || []).map((d) => DEFENCE[d] || d)))); }
    const names = (l) => comma([...new Set((l || []).map(plain))]), open = names(sp.open), each = names(sp.each);
    const rest = [...new Set([typeof S.upper === 'string' ? S.upper : '', open && 'Spirit cost of ' + open, each && 'Spirit counts one of each: ' + each].concat(S.notes || [], (p && p.missing) || []).filter(Boolean).map(plain))];
    const note = p && p.match !== 'ascendancy-skill' ? K.line(p.note, /^(?:high|medium)$/.test(p.sure) ? 'dim' : 'warn') : '';
    return !rows.length && !note && !rest.length ? '' : K.head('Figures', K.dim('estimate')) + note + (rows.length ? '<dl class="facts pairs">' + rows.join('') + '</dl>' : '') + (rest.length ? K.fold('notCounted', 'Not counted (' + rest.length + ')', K.list(rest), ctx.open) : '');
  }
  // How sure the record of a worn item is, '' for a sure one. While a capture runs: how far it is. low: what the piece lacks.
  const STATE = { read: ['', ''], likely: ['Not sure', 'warn'], sale: ['Not sure, has a sale note', 'warn'], old: ['Old copy', 'warn'], missing: ['Not saved', 'dim'] };
  const CAPTURE = { read: ['Read now', 'good'], next: ['Next', 'warn'], skipped: ['Skipped', 'dim'], open: ['To read', 'dim'] };
  function stateCell(r, low) {
    const [word, cls] = CAPTURE[r.capture] || STATE[r.worn.state] || ['', ''], why = [r.worn.why, ['likely', 'sale'].includes(r.worn.state) ? 'A copy of the worn item in the game confirms it while this page is open' : ''].filter(Boolean).join('. ');
    return (word ? '<span class="' + cls + '"' + (why ? ' title="' + K.esc(why) + '"' : '') + '>' + word + '</span>' : '') + (low && !r.capture ? '<div class="warn">' + K.esc(low) + '</div>' : '');
  }
  // Two cells: the search or "Read again", then the Undo of the last change.
  const undo = (r) => K.act('undoWorn', 'Undo', { slot: r.place }, { title: 'Takes back: ' + r.change.text });
  const acts = (r, find) => [r.capture === 'read' ? K.act('captureAgain', 'Read again', { slot: r.place }) : find, r.change && r.change.recent ? undo(r) : ''];
  const WORN = [['Slot', 'slot'], ['Item'], ['Next step'], ['Status'], ['Action', 'one'], [null, 'one']];
  const link = (does, label, value, open) => K.use(does, label, { slot: value }, { cls: 'link', more: ' aria-expanded="' + open + '"' });
  // What an open row says about the record of its place, and the buttons for it.
  // A copy with the pointer on the worn item makes a record sure while this page is open or a capture runs (src/wornCapture.js).
  const SURE = { likely: 'Hover it in the game and press Ctrl+C with this page open, or press Read this slot to confirm it.', sale: 'Read this slot if you wear another one.', old: 'Read this slot if the item changed.' };
  const readOne = (r, g) => (g.live && !g.capture ? K.act('captureStart', 'Read this slot', { slot: r.place }, { title: 'Then hover the worn item in the game and press Ctrl+C or Ctrl+D' }) : '');
  const record = (r, clear, g) => (r.name && SURE[r.worn.state] ? K.line(r.worn.why + '. ' + SURE[r.worn.state], 'warn') : '') + (r.change ? K.line('Last change, ' + r.change.when + ': ' + r.change.text + (r.change.sure ? '' : ' (likely)') + '.', 'dim') : '') +
    K.row(readOne(r, g) + (r.name ? K.act('unequip', 'Clear this slot', clear) : '') + (r.change && !r.change.recent ? undo(r) : ''));
  const dated = (r, ctx) => (r.change ? Object.assign({}, r, { change: Object.assign({ when: K.when(r.change.at, ctx.now) }, r.change) }) : r);
  const isJewel = (r) => r.slot === 'jewel', WEAK = 70; // under this share of the guide item the row says so, except for a piece that stays
  const itemCell = (r) => (r.name ? '<span' + (r.base ? ' title="' + K.esc(r.base) + '"' : '') + '>' + K.esc(r.name) + '</span>' : 'none');
  const asksFor = (list, warn) => (list && list.length ? '<div><h3>Search asks for</h3>' + K.list(list) + K.line(warn, 'warn') + '</div>' : '');
  function gearRow(row, ctx) {
    const g = dated(row, ctx), key = g.slot + ':' + g.idx, open = ctx.ui.slot === key, [short, ...rest] = g.step.split('. '), match = g.grade == null ? '' : g.grade + '% of the guide item';
    const out = [{ on: ['do', 'slot', { slot: key }], cells: [
      link('slot', g.label, key, open), itemCell(g), g.step ? K.esc(short) : g.name ? '<span class="dim" title="' + K.esc(g.keep) + '">Keep</span>' : '', stateCell(g, g.keep === 'Keep' && g.grade != null && g.grade < WEAK ? match : '')
    ].concat(acts(g, g.buy ? K.act('stepTrade', 'Search', { key: g.buy }, { title: 'Opens the search for this item on the trade site' }) : g.trade ? K.act('trade', 'Search', { slot: g.slot, idx: g.idx }, { title: 'Opens a search for this slot on the trade site' }) : '')) }];
    if (open) out.push({ wide: '<div class="detail three">' + part('Next step', rest.length ? g.step.split('. ') : []) + part('Look for', g.look) + part('Guide item', (match ? [match] : []).concat(g.want, g.other)) + part('Weak lines', g.low) + part('Unused lines', g.dead) + part('Further steps', g.fixes) + part('Problems', g.problems) + part('Without it', g.holds) + asksFor(g.asks, g.askWarn) + '</div>' +
      record(g, { slot: g.slot, idx: g.idx }, ctx.sec.gear) });
    return out;
  }
  // The capture goes through every worn place. The page names the next one.
  function capture(b) {
    const c = b.gear.capture, q = c && c.question ? c.question.name + '. ' + c.question.text : '';
    if (!c) return '';
    return '<p class="warn">' + K.esc('Capture is on: ' + c.saved + ' of ' + c.need + ' saved.' + (c.nextLabel ? ' Next: ' + c.nextLabel + '. ' + (c.hint ? c.hint + ' ' : '') + 'Hover it in the game and press Ctrl+C or Ctrl+D.' : '')) + '</p>' + K.line(q && q === c.message ? '' : c.message, 'dim') +
      (q ? K.line(q, 'warn') + K.row(c.question.places.map((x) => K.act('captureSet', 'Weapon set ' + x.set, { slot: x.slot })).join('')) : '') +
      K.row((c.next && c.need > 1 ? K.act('captureSkip', 'Skip ' + c.nextLabel, { slot: c.next }) : '') + K.act('captureStop', c.complete ? 'Done' : 'Stop capture'));
  }
  // The button that opens one search for each slot, the largest gain first.
  function nextGear(b) {
    const n = b.gear.next, a = n && n.at;
    if (!n) return '';
    return K.head('Next piece', a ? K.dim(n.left + ' of ' + n.of + ' searches left') : '') +
      K.row('<label>Highest price ' + K.field('nextMax', 'value', n.max, { kind: 'number', cls: 'short', step: 'any', label: 'Highest price' }) + '</label>' + K.choice('set', 'nextCur', 'value', n.cur, [['exalted', 'Exalted'], ['chaos', 'Chaos'], ['divine', 'Divine']], { label: 'Currency' }) +
        (a ? K.act('nextPiece', 'Find next piece of gear', null, { title: 'Opens one search on the trade site. The next press takes the next slot' }) : '') + (n.last ? K.act('nextStart', 'Start again') : '')) +
      (a ? K.line('Next: ' + a.label + (a.unique ? ', ' + a.unique : '') + '. ' + (a.worn ? 'Worn: ' + a.worn : 'Nothing worn') + '.') + K.line(n.asks.join('. ') + '.', 'dim') + K.line(n.warn, 'warn') : K.line('Every worn piece stays. No slot to search.', 'dim')) + K.line((n.stay || []).map((x) => x.label + ' stays: ' + x.why + '.').join(' '), 'dim') +
      (n.got ? K.line(n.last + ': ' + n.got + ' is saved as worn.', 'good') : n.last ? '<div class="row"><span class="dim">' + K.esc('Opened: ' + n.last + '. The site lists by price.') + '</span>' + (n.wider ? K.act('nextWide', 'Nothing found: search wider', null, { title: 'Opens the last slot again: every piece better than the worn one' }) : K.dim('Nothing found: raise the highest price.')) + '</div>' + (n.place && b.gear.live && !b.gear.capture ? K.row(K.dim('After a purchase: put it on, press the button, then hover the item in the game and press Ctrl+C.') + readOne({ place: n.place }, b.gear)) : '') : '');
  }
  const start = (b) => (b.gear.live && !b.gear.capture ? K.act('captureStart', 'Capture gear', null, { title: 'Then hover each worn item in the game and press Ctrl+C or Ctrl+D' }) : '');
  function gear(b, ctx) {
    const g = b.gear;
    if (!g.live && g.rows.some((r) => r.item)) return K.head('Guide items of this stage') + K.table([['Slot'], ['Item'], ['Lines']], g.rows.map((r) => ({ cells: [K.esc(r.label), K.esc(r.item), linesOf(r.want, r.unique, r)] })));
    if (!g.live) return K.head('Guide items of this stage') + K.table([['Slot'], ['Item']], g.rows.map((r) => ({ cells: [K.esc(r.label), K.esc(comma(r.want))] })));
    return nextGear(b) + K.head('Worn gear', start(b)) + capture(b) + (g.saved ? '' : K.line('No worn item saved.', 'dim')) +
      K.table(WORN, g.rows.filter((r) => !isJewel(r)).flatMap((r) => gearRow(r, ctx)));
  }
  // One place for each jewel socket taken in the passive tree. Hidden with none.
  // Under them the jewels of the guide with the worn one that fits best, then the anointment.
  const socket = (j) => (j.socket === 'taken' ? 'Socket taken' : j.socket === 'open' ? 'Socket not taken' : j.socket === 'none' ? 'Its socket is in no passive list of the guide' : '');
  const jewelState = (j) => (j.state === 'worn' ? ['good', 'Worn'] : j.state === 'part' ? ['warn', j.hit + ' of ' + j.of + ' lines on a worn jewel'] : ['dim', 'Not worn']);
  const UNREAD = 'The app can not read the lines of the guide';
  function guideJewels(b) {
    const g = b.gear.guide, l = (g && g.jewels) || [], live = b.gear.live;
    return !l.length ? '' : K.head('Jewels of the guide', K.dim(live ? l.filter((j) => j.state === 'worn').length + ' of ' + l.length + ' worn' : String(l.length))) + K.table([['Jewel'], ['Lines']].concat(live ? [['Worn']] : [], [['Socket', 'dim']]), l.map((j) => {
      const [cls, word] = jewelState(j);
      return { cells: [K.esc(j.name), j.lines.length ? j.lines.map((t) => '<div>' + K.esc(t) + '</div>').join('') : K.dim(j.unread ? UNREAD : 'The guide names no line')].concat(live ? '<span class="' + cls + '">' + K.esc(word) + '</span>' : [], K.esc(socket(j))) };
    }));
  }
  function anointment(b) {
    const a = b.gear.guide && b.gear.guide.anoint, live = b.gear.live;
    if (!a) return '';
    const now = !live ? '' : a.state === 'worn' ? 'The worn amulet has it.' : a.state === 'unknown' ? 'The worn amulet is not saved.' : a.now.length ? 'The worn amulet has ' + comma(a.now) + '.' : 'The worn amulet has no anointment.';
    return K.head('Anointment of the guide', K.dim('Amulet')) + a.want.map((w) => K.line(w.name + (w.stats.length ? ': ' + w.stats.join('. ').replace(/\n/g, '. ') : ''))).join('') + K.line(now, a.state === 'worn' ? 'good' : 'dim');
  }
  // The gear of the Squire in the guide, and its weapons that the player saved. A guide without a Squire has none.
  // more: { runes, unread } of the item.
  const linesOf = (lines, unique, more) => (lines.length ? lines.map((t) => '<div>' + K.esc(t) + '</div>').join('') : K.dim(more && more.unread ? UNREAD : unique ? 'Unique' : 'The guide names no line')) + (more && more.runes ? '<div class="dim">Runes: ' + K.esc(more.runes) + '</div>' : '');
  const OPEN = 'Press Read this slot. Open the gear of the Squire in the game, hover the weapon and press Ctrl+C or Ctrl+D.';
  function squireWeapons(b) {
    const l = (b.gear.live && b.gear.guide && b.gear.guide.squireSaved) || [];
    return !l.length ? '' : K.head('Weapon of the Squire', K.dim(l.filter((x) => x.name).length + ' of ' + l.length + ' saved')) + K.line('The Squire has a weapon of its own. ' + OPEN, 'dim') +
      K.table([['Slot'], ['Item'], ['Action', 'acts']], l.map((x) => ({ cells: [K.esc(x.label), x.name ? K.esc(x.name) : '<span class="warn">Not saved</span>', readOne({ place: x.slot }, b.gear) + (x.name ? K.act('unequip', 'Clear this slot', { slot: x.held || x.slot }) : '')] })));
  }
  // The runes and soul cores in the guide items of the current stage. Another stage has them in the table of its items.
  function guideRunes(b) {
    const l = b.gear.live ? b.gear.runes || [] : [];
    return !l.length ? '' : K.head('Runes of the guide', K.dim('In the sockets of the guide items')) + K.table([['Slot'], ['Item'], ['Runes']], l.map((r) => ({ cells: [K.esc(r.label), K.esc(r.item), K.esc(r.runes)] })));
  }
  function squire(b) {
    const l = b.gear.guide && b.gear.guide.squire;
    return squireWeapons(b) + (!l ? '' : K.head('Squire gear of the guide') + K.table([['Slot'], ['Item'], ['Lines']], l.map((x) => ({ cells: [K.esc(x.label + (x.set > 1 ? ', weapon set ' + x.set : '')), K.esc(x.name), linesOf(x.lines, x.unique, x)] }))));
  }
  const jewels = (b, ctx) => wornJewels(b, ctx) + guideJewels(b) + guideRunes(b) + anointment(b);
  function wornJewels(b, ctx) {
    const rows = b.gear.live ? b.gear.rows.filter(isJewel) : [];
    return !rows.length ? '' : K.head('Jewels', K.dim(rows.filter((r) => r.name).length + ' of ' + rows.length + ' saved')) +
      K.line('1. Press Capture gear. 2. Open the passive tree. 3. Hover each jewel and press Ctrl+C or Ctrl+D. Undo takes a wrong one back.', 'dim') + K.table(WORN, rows.flatMap((r) => gearRow(r, ctx)));
  }
  function typed(b) {
    const t = b.typed, num = (type, k, v, hint, label, title) => '<label title="' + K.esc(title) + '">' + LABEL[k] + ' ' + K.field(type, 'value', v == null ? '' : v, { kind: 'number', cls: 'short', values: { k }, hint, label: label + ' ' + LABEL[k] }) + '</label>';
    return K.head('Own figures') + '<div class="row"><span class="what">Gems need</span>' + ATTR.map(([k]) => num('attrNeed', k, t.need[k], t.hint[k] || 0, 'Gems need', 'Highest requirement of the socketed gems. Empty: the figure of the gems and the guide')).join('') + '</div>' +
      '<div class="row"><span class="what">Other resistance</span>' + ELE.map(([k]) => num('resExtra', k, t.extra[k], 0, 'Other resistance', 'From charms and reward choices. Added to the estimate. A figure from 60% on counts as the total of the character panel and is not added. Saved jewels are counted already')).join('') + '</div>' + (t.notes || []).map((n) => K.line(n, 'dim')).join('') +
      (b.gear.settings ? '<div class="row"><span class="what">Weapon</span><label title="A slower weapon is no upgrade. An empty field uses the minimum of the build">Minimum attacks per second ' + K.field('wornSetting', 'value', b.gear.settings.weaponApsMin, { kind: 'number', cls: 'short', values: { key: 'weaponApsMin' }, label: 'Minimum attacks per second of a weapon', step: 0.05 }) + '</label></div>' : '');
  }

  // ---------- charms and flasks ----------
  // The figures, steps and searches come from src/flaskPlan.js.
  const withBonus = (w) => (w ? [w.per ? w.per + ' over ' + w.over + ' s' : '', w.uses ? K.count(w.uses, 'use') + ' when full' : '', w.secondsPerUse ? 'one use each ' + w.secondsPerUse + ' s' : ''].filter(Boolean).join(', ') : '');
  // The one step of a row.
  function stepOf(r) {
    const main = (r.steps || []).find((s) => s.main);
    return r.verdict === 'empty' ? (r.name ? K.esc(r.why) : '') : r.verdict === 'replace' ? K.esc('Replace: ' + r.why) : r.verdict === 'improve' && main ? K.esc(main.text) : K.dim('Keep');
  }
  function flaskRow(row, ctx) {
    const r = dated(row, ctx), open = ctx.ui.flask === r.slot, own = withBonus(r.withBonus), look = ['improve', 'replace'].includes(r.verdict) ? r.search : null, list = r.steps || [];
    const out = [{ on: ['do', 'flask', { slot: r.slot }], cells: [
      link('flask', r.label, r.slot, open), itemCell(r), K.esc(r.coversLabel || ''), stepOf(r), stateCell(r)
    ].concat(acts(r, look ? K.act('flaskTrade', 'Search', { slot: r.slot }, { title: 'Opens a search for this slot on the trade site' }) : '')) }];
    if (open) out.push({ wide: '<div class="detail three">' + part('Reads', (r.facts || []).concat(own ? ['With gear and passives: ' + own] : [])) + part('Steps', list.map((s) => [s.text, s.more].filter(Boolean).join('. '))) + (list.some((s) => s.main) && r.verdict === 'improve' ? '' : part('Result', [r.why].filter(Boolean))) +
      asksFor(look ? look.text.replace(/^Search: /, '').split('; ') : []) + '</div>' + record(r, { slot: r.slot }, ctx.sec.gear) });
    return out;
  }
  function flasks(b, ctx) {
    const f = b.flaskPlan;
    if (!f) return K.head('Worn') + K.line('Charms and flasks were not read.', 'bad');
    const next = [['Next life base', f.next.life], ['Next mana base', f.next.mana]].map(([k, x]) => [k, x ? x.name + ', level ' + x.level : '']);
    return K.head('Worn charms and flasks', start(b)) + capture(b) + K.table([WORN[0], WORN[1], ['Covers', 'dim']].concat(WORN.slice(2)), f.rows.flatMap((r) => flaskRow(r, ctx))) + K.facts(next);
  }
  // The charms and flasks of the guide for the stage on the page, with the place they are worn in.
  function guideFlasks(b) {
    const f = b.flaskPlan, l = (f && f.guide) || [], live = b.gear.live;
    if (!l.length) return '';
    const state = (r) => (r.state === 'worn' ? '<span class="good">' + K.esc('Worn: ' + r.on) + '</span>' : r.later ? K.dim('From level ' + r.later) : '<span class="warn">' + K.esc(r.now ? 'Not worn. Now: ' + r.now : 'Not worn') + '</span>');
    return K.head('Charms and flasks of the guide', K.dim(live ? l.filter((r) => r.state === 'worn').length + ' of ' + l.length + ' worn' : '')) + K.table([['Slot'], ['Item'], ['Lines'], ['Status'], ['Action', 'one']], l.map((r) => ({ cells: [
      K.esc(r.label), K.esc(r.name) + (r.unique && r.base && r.base !== r.name ? '<div class="dim">' + K.esc(r.base) + '</div>' : ''), r.lines.length ? r.lines.map((t) => '<div>' + K.esc(t) + '</div>').join('') : r.covers ? K.dim('Covers ' + r.covers) : '', state(r), r.state === 'worn' || r.later ? '' : K.act('flaskTrade', 'Search', { guide: r.slot }, { title: 'Opens a search for ' + r.name + ' on the trade site' })] }))) + K.line(l.some((r) => r.rolls) ? 'A range such as (70-80)% shows every roll the unique can have.' : '', 'dim');
  }
  // Every effect a charm covers, what covers it now, and the charm for it. The order is fixed. With no free charm slot the effects without a charm are a closed
  // part and have no search.
  function charms(b, ctx) {
    const f = b.flaskPlan, cls = { open: 'warn', short: 'warn', part: 'warn', unknown: 'dim', info: 'dim' };
    if (!f) return '';
    const free = f.slots.free > 0, rows = free ? f.effects : f.effects.filter((e) => e.state !== 'charm'), now = (e) => (e.state === 'charm' ? e.text.replace(/^Covered by the charm /, '') : e.state === 'capped' ? e.text.split('. ')[0] : e.text);
    const list = K.table([['Effect'], ['Covered by'], ['Charm for it', 'dim']].concat(free ? [['Action', 'one']] : []), rows.map((e) => ({ cells: [K.esc(e.label), '<span class="' + (cls[e.state] || '') + '">' + K.esc(now(e)) + '</span>', K.esc(e.base)].concat(free ? [e.search ? K.act('flaskTrade', 'Search', { effect: e.key }, { title: e.search.text }) : ''] : []) })));
    return K.head('Protection') + (free ? list : rows.length ? K.fold('effects', 'Effects without a charm (' + rows.length + ')', list, ctx.open) : K.line('A charm covers every effect.', 'dim'));
  }
  // Where the charm slots come from and where more can come from.
  function slots(b, ctx) {
    const f = b.flaskPlan;
    if (!f) return '';
    const s = f.slots, free = s.free > 0 ? K.line(K.count(s.free, 'charm slot') + (s.free === 1 ? ' is' : ' are') + ' free.', 'warn') : '';
    return K.head('Charm slots', K.dim(s.worn + ' of ' + s.total + ' used')) + free + K.facts((s.parts || []).map((x) => [x.from, '+' + x.n])) + ((s.more || []).length ? K.fold('slots', 'More slots', K.line(s.max + ' at most.', 'dim') + K.list(s.more.map((x) => x.text)), ctx.open) : '') +
      ((f.notes || []).length ? K.fold('flaskNotes', 'Notes', K.list(f.notes), ctx.open) : '');
  }

  // ---------- gems ----------
  function pick(b) {
    const g = b.gems.pick;
    if (!g) return '';
    return K.head('Copied gem', K.dim(g.name)) + K.row(K.act('gemPick', 'In hand', { who: b.pid }) + K.act('gemPick', 'Skip', { who: 'skip' }));
  }
  // What a gem waits for: "Strength 10 needed, 7 there".
  const FULL = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence', spirit: 'Spirit' };
  const waits = (x) => (x.lacks || []).map((l) => FULL[l.key] + ' ' + l.need + ' needed' + (l.have == null ? '' : ', ' + l.have + (l.key === 'spirit' ? ' free' : ' there'))).join('. ') || x.via || '';
  function missing(b, ctx) {
    const g = b.gems, rows = g.missing;
    return (rows.length ? K.fold('cut', 'List of gems to cut (' + rows.length + ')', K.table([['Gem'], ['Type'], ['Goes in'], ['Cut from', 'dim'], ['Action', 'acts']], rows.map((x) => ({ cells: [K.esc(x.cutAs || x.name) + (x.cutAs ? ' <span class="dim">for ' + K.esc(x.name) + '</span>' : '') + (x.later ? ' <span class="dim">level ' + x.later + '</span>' : x.state === 'no' ? '<div class="warn">' + K.esc(waits(x)) + '</div>' : '') + (x.copies ? '<div class="dim">' + K.esc(x.copies) + '</div>' : ''), K.esc(x.type || ''), K.esc((x.into || []).join(', ')), K.esc(x.from + (x.level ? ', level ' + x.level + ' or higher' : '')), K.act('gemOwned', 'In hand', { name: x.name })] }))) +
        (g.usable.length > 1 ? K.row(K.use('allGems', 'Mark ' + g.usable.length + ' usable gems in hand')) : ''), ctx.open) : '') +
      (g.got.length ? K.fold('got', g.got.length + ' in hand', '<ul class="chips">' + g.got.map((n) => '<li>' + K.act('gemOwned', n, { name: n, off: 1 }, { title: 'Take it off the list' }) + '</li>').join('') + '</ul>', ctx.open) : '');
  }
  // The level of a skill gem: from its copy, or typed. A skill of an item or of the ascendancy has no gem and no field.
  const LEVEL = 'Level of the skill gem. A copied gem fills it in. Empty: not known';
  function levelCells(g, r, ctx) {
    const o = r.own;
    return [K.field('gemLevel', 'value', o && o.level ? o.level : '', { kind: 'number', cls: 'short', values: { name: r.skill }, hint: r.skill === g.main ? g.top : null, label: 'Level of ' + r.skill, title: LEVEL }),
      !o ? 'gem not in hand' : !o.level ? (r.skill === g.main ? 'not set, counts as ' + g.top : 'not set') : o.from === 'copy' ? K.esc('copied ' + K.when(o.at, ctx.now) + (o.quality ? ', quality ' + o.quality + '%' : '')) : 'typed'];
  }
  // The skills as the skills panel of the game shows them: a box for each skill, its gem in the large socket, then 5 sockets for support gems. The colour of
  // a gem is the one of its attribute. A press on a gem marks it as placed.
  const SOCKETS = 5, COLOUR = { str: 'Str', dex: 'Dex', int: 'Int' };
  const sign = (name) => name.replace(/:?\s*\{\d*\}/g, '').replace(/^[^:]+: */, '').replace(/ (I{1,3}|IV|V)$/, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  // One socket. st: have, cut, later, short (an attribute or Spirit is missing for it) or other (no uncut gem gives it). word: the line under the name.
  function gemSpot(o) {
    const title = o.name + (o.attr ? ', ' + COLOUR[o.attr] : '') + '. ' + (o.given ? (o.st === 'have' ? 'An item or the ascendancy gives it' : 'The ascendancy gives it later') : o.st === 'have' ? 'Placed. Press to take it out' : o.word + '. Press when it is placed');
    return '<li class="gem ' + (o.st === 'short' ? 'later short' : o.st) + (o.attr ? ' g-' + o.attr : '') + (o.big ? ' big' : '') + '">' + K.act(o.type, sign(o.name), o.values, { cls: 'disc', title, off: o.given, more: ' aria-label="' + K.esc(title) + '" aria-pressed="' + (o.st === 'have') + '"' }) +
      (o.big ? '' : '<b>' + K.esc(o.name) + '</b>') + '<span>' + (o.held ? 'skill, ' : '') + K.esc(o.given && o.st === 'have' ? 'given' : o.st === 'have' ? 'placed' : o.word) + '</span></li>';
  }
  // A skill that sits in another gem stands in the sockets of that gem. It has a box of its own when it has supports, or without the other gem on the page.
  const boxed = (g, r) => !r.inside || r.supports.length > 0 || !g.rows.some((x) => x.skill === r.inside && !x.inside);
  const EMPTY = '<li class="gem shut" aria-hidden="true"><i class="disc"></i></li>';
  // The state of a gem in a socket: placed, from a later level, short of an attribute or Spirit, to buy or find, to cut.
  const stateOf = (g, s) => ({ st: s.have ? 'have' : s.later ? 'later' : lacking(s) ? 'short' : g.special.includes(s.name) ? 'other' : 'cut' });
  // A skill that an item or a passive gives. A runic skill is a gem the player has to get.
  const isGiven = (g, r) => g.special.includes(r.skill) && !r.made;
  // An attribute or Spirit is missing for a gem that is not placed.
  const lacking = (x) => !!x.fit && x.fit.state === 'no', needWord = (f) => (f.key ? COLOUR[f.key] + ' ' + f.need + ' needed' : (f.lacks || []).length ? f.lacks.map((l) => (COLOUR[l.key] || FULL[l.key]) + ' ' + l.need + ' needed').join(', ') : 'waits');
  // Where a skill stands on the page: now (something to place), done, short (every open gem of it waits for an attribute or Spirit), or later (its level is not reached).
  function placeOf(g, r) {
    if (r.locked && !r.have && !isGiven(g, r)) return 'later';
    const open = (!r.have && (!isGiven(g, r) || lacking(r)) ? [r] : []).concat((r.holds || []).concat(r.supports).filter((s) => !s.have && !s.later));
    return !open.length ? 'done' : open.every(lacking) ? 'short' : 'now';
  }
  // The gem level of a skill for the level of the character, and the next one.
  const needList = (l) => l.map((x) => COLOUR[x.key] + ' ' + x.need).join(', '), under = (r) => !!r.aim && r.aim.fits != null && r.aim.fits < r.aim.level;
  const aimText = (r) => 'Gem level ' + r.aim.level + ' at character level ' + r.aim.at + (r.aim.needs.length ? ', ' + needList(r.aim.needs) : '') + '.' + (under(r) ? ' Your ' + r.aim.short.map((x) => COLOUR[x.key] + ' ' + x.have).join(' and ') + (r.aim.fits ? ' allows gem level ' + r.aim.fits + '.' : ' is under the need of gem level 1.') : '') + (r.aim.next ? ' Gem level ' + r.aim.next.level + ' from character level ' + r.aim.next.at + (r.aim.next.needs.length ? ', ' + needList(r.aim.next.needs) : '') + '.' : '');
  // How many of this minion to have, or that there is no Spirit for the skill.
  function numberLine(b, r) {
    const x = ((b.gems.minions || {}).rows || []).find((m) => m.name === r.skill);
    if (!x || x.why) return '';
    return x.off ? K.line('Turn it off: ' + num(x.lack) + ' Spirit short.', 'warn') : x.minion ? K.line('Number: ' + x.count + (x.spirit ? ', ' + num(x.each) + ' Spirit each, ' + num(x.spirit) + ' in total.' : ', no Spirit.')) : '';
  }
  // A gem that no uncut gem gives: the short word under its socket, and the sentence on where it comes from.
  const buyOf = (g, name) => (g.buy || []).find((x) => x.name === name);
  const getWord = (g, name) => { const x = buyOf(g, name); return !x ? 'an item gives it' : x.place.kind === 'lineage' ? 'buy' + (x.price ? ', ' + x.price : '') : x.place.kind === 'runes' ? 'Verisium Remnant' : 'no source known'; };
  const goneText = (x) => 'The guide lists ' + x.name + ' here. No player can obtain it in the current game. ' + (x.now ? x.now + ' stands in its place, from an Uncut Support Gem of level ' + (x.cut || 1) + ' or higher.' : 'The socket is free.');
  function skillBox(b, r) {
    const g = b.gems, other = isGiven(g, r), st = r.have || (other && !lacking(r)) ? 'have' : r.locked ? 'later' : lacking(r) ? 'short' : 'cut', level = r.own && r.own.level;
    const word = (x) => (x.st === 'short' ? needWord(x.s.fit) : x.st === 'later' ? 'from level ' + x.s.later : x.st === 'other' ? getWord(g, x.s.name) : 'cut, level ' + (x.s.cut || 1) + '+');
    const held = (r.holds || []).map((s) => ({ s, held: true })), sups = held.concat(r.supports.map((s) => ({ s }))).map((x) => Object.assign(x, stateOf(g, x.s))), ideas = (r.ideas || []).slice(0, Math.max(0, SOCKETS - sups.length)), open = ideas.filter((x) => !x.have);
    const todo = sups.filter((x) => x.st === 'cut' || x.st === 'other').length + (st === 'cut' ? 1 : 0), stop = sups.filter((x) => x.st === 'short').length + (st === 'short' ? 1 : 0), why = [...new Set((st === 'short' ? [waits(r.fit)] : []).concat(sups.filter((x) => x.st === 'short').map((x) => (x.held ? x.s.name + ': ' : '') + waits(x.s.fit.key ? { lacks: [x.s.fit] } : x.s.fit))))].filter(Boolean);
    const tag = [r.inside ? 'in ' + r.inside : '', r.set, other ? 'no gem: item or ascendancy' : r.made ? 'runic gem' : '', r.tag === 'opt' ? 'variant' : r.tag === 'swap' ? 'replaced' : ''].filter(Boolean).join(', ');
    const state = level ? 'Level ' + level + (r.aim && level < r.aim.level ? ' of ' + r.aim.level : '') : st === 'later' ? 'From level ' + r.level : r.made ? '' : !other && (st === 'cut' || st === 'short') ? (r.from || 'Uncut gem') + ', level ' + (r.cut || 1) + (r.fit && r.fit.top > 0 && r.fit.top < g.top ? ' to ' + r.fit.top : ' or higher') : '';
    return '<section class="skill' + (todo || stop ? '' : ' full') + '"><header><h3>' + K.esc(r.skill) + '</h3>' + (tag ? K.dim(tag) : '') + '<span class="grow"></span>' + (state ? '<span class="dim">' + K.esc(state) + '</span>' : '') + '<span class="' + (todo || stop ? 'warn' : 'good') + '">' + (todo ? todo + ' to place' : stop ? stop + (stop === 1 ? ' waits' : ' wait') : st === 'later' ? '' : 'Complete') + '</span></header>' +
      '<ul class="sockets">' + gemSpot({ big: true, name: r.skill, attr: r.attr, st, word: other && st === 'have' ? 'given' : st === 'later' ? 'later' : st === 'short' ? needWord(r.fit) : r.made ? 'Verisium Remnant' : 'cut', given: other, type: 'gemOwned', values: { name: r.skill } }) + sups.map((x) => gemSpot(x.held ? { name: x.s.name, attr: x.s.attr, st: x.st, held: true, word: word(x), type: x.s.second ? 'gemHeld' : 'gemOwned', values: x.s.second ? { skill: r.skill, name: x.s.name } : { name: x.s.name } } : { name: x.s.name, attr: x.s.attr, st: x.st, word: word(x), type: 'gemSocket', values: { skill: r.skill, name: x.s.name } })).join('') +
      ideas.map((x) => gemSpot({ name: x.name, attr: x.attr, st: x.have ? 'have' : 'idea', word: 'suggested', type: 'gemIdea', values: { skill: r.skill, name: x.name } })).join('') +
      EMPTY.repeat(r.inside && !sups.length ? 0 : Math.max(0, SOCKETS - sups.length - ideas.length)) + '</ul>' + numberLine(b, r) + (r.made && !r.have ? K.line(r.made) : '') + (r.bind && r.bind.text ? K.line(r.bind.text) : '') + (r.aim ? K.line(aimText(r), under(r) ? 'warn' : 'dim') : '') + (held.length ? K.line('Put the skill gem' + (held.length === 1 ? '' : 's') + ' ' + held.map((x) => x.s.name).join(' and ') + ' in the sockets of ' + r.skill + '.' + held.filter((x) => x.s.second).map((x) => ' ' + x.s.name + ' has a gem of its own too, so it takes two gems.').join('')) : '') + open.map((x) => K.line('Suggested: ' + x.name + ', cut from level ' + x.cut + ' or higher. ' + x.why + '.', 'dim')).join('') + why.map((t) => K.line(t, 'warn')).join('') + ((r.other || []).length ? K.line('Seen in a socket: ' + r.other.map((n) => (n.length ? n[0].replace(/ [IVX]+$/, '') : 'a support that was not recognized')).join(', ') + '. The guide lists other supports for this skill.', 'warn') : '') + (r.holds || []).concat(r.supports).map((s) => ({ s, x: s.have ? null : buyOf(g, s.name) })).filter((e) => e.x).map(({ s, x }) => K.line(s.name + ': ' + x.text + (x.until[r.skill] ? ' Until then: ' + x.until[r.skill] + '.' : ''))).join('') + (r.gone || []).map((x) => K.line(goneText(x))).join('') + (r.step ? K.line('Next: ' + r.step, 'good') : '') + '</section>';
  }
  // The number of each minion and the Spirit of the stage. M: planOf() of src/minionPlan.js.
  const callName = (r) => (r.monster ? plain(r.name) + ': ' + r.monster : plain(r.name));
  const WHY = { typed: 'your number', guide: 'from the guide', rest: 'gets the Spirit that is left', free: 'needs no Spirit' };
  function minions(b) {
    const M = b.gems.minions;
    if (!M) return '';
    const live = b.gear.live, all = Math.max(M.one, M.from === 'guide' ? M.total : 0), word = M.from === 'guide' ? 'the guide has ' + num(M.total) : num(M.total) + ' there' + (M.from === 'panel' ? '' : ', estimate');
    const field = (r) => (live && r.minion ? K.field('wornSetting', 'value', r.from === 'typed' ? r.count : '', { kind: 'number', cls: 'short', values: { key: 'count:' + r.name }, hint: r.count == null ? '?' : r.count, label: 'Your number of ' + plain(r.name), title: 'Empty: the number of this table' }) : '');
    const note = (r) => (r.why ? 'Spirit not known: set the monster on the Gear page' : r.off ? 'Off: ' + num(r.lack) + ' Spirit short' : [WHY[r.from] || '', r.item ? 'needs the item that grants it' : ''].filter(Boolean).join(', '));
    const cells = (r) => [K.esc(callName(r)), r.off ? '<span class="warn">0</span>' : '<b>' + (r.count == null ? '?' : r.count) + '</b>', r.minion && r.each != null ? num(r.each) : '', r.spirit == null ? '?' : num(r.spirit), '<span class="' + (r.off || r.why ? 'warn' : 'dim') + '">' + K.esc(note(r)) + '</span>'].concat(live ? [field(r)] : []);
    return K.head('Minions and Spirit', K.dim(M.from === 'guide' ? 'with the Spirit of the guide' : 'for the Spirit you have')) +
      '<div class="brief"><b class="name">Use ' + num(M.used) + ' Spirit</b><span>' + K.esc(word) + '</span><span>' + num(M.free) + ' free</span></div>' +
      K.table([['Skill'], ['Number'], ['Spirit each'], ['Spirit'], ['Note', 'dim']].concat(live ? [['Your number']] : []), M.rows.map((r) => ({ cells: cells(r) })), '', 'Minions and Spirit') +
      (all > M.total ? K.line('One of each and every buff needs ' + num(M.one) + ' Spirit, ' + num(M.one - M.total) + ' more than there is.', 'warn') : '') +
      (M.next && !M.rows.some((r) => r.off) ? K.line(num(M.next.lack) + ' more Spirit gives one more ' + callName(M.rows.find((r) => r.name === M.next.name)) + '.') : '') +
      (M.fits.length ? K.line('The free Spirit holds one of these: ' + M.fits.map((x) => x.n + ' more ' + plain(x.name)).join(', or ') + '.') : '') +
      (M.until ? K.line('Until the gem of ' + plain(M.main) + ' is ready: ' + M.until.map((r) => (r.minion ? r.count + ' ' : '') + callName(r)).join(', ') + '.') : '') +
      (M.ahead ? K.line('Next stage, ' + M.ahead.name + ' from level ' + M.ahead.min + ': ' + num(M.ahead.need) + ' Spirit for one of each and every buff' + (M.ahead.guide ? ', the guide has ' + num(M.ahead.guide) : '') + '.', 'dim') : '') +
      K.line('The number of each minion is set in the skills panel of the game, at the skill.', 'dim') +
      (M.inUse != null && M.inUse !== M.used ? K.line('The last scan of the character panel read ' + num(M.inUse) + ' Spirit in use.', 'dim') : '');
  }
  function gems(b, ctx) {
    const g = b.gems, typed = g.rows.filter((r) => !g.special.includes(r.skill)), main = g.main && g.rows.find((r) => r.skill === g.main && !(r.own && r.own.level)); // main: the main skill with no known level
    const cap = Object.entries(g.capacity || {}).filter(([, c]) => c.need), few = cap.filter(([, c]) => (c.have != null ? c.have : c.high != null ? c.high : Infinity) < c.need), open = cap.some(([, c]) => c.have == null && c.high != null);
    const boxes = (rows) => '<div class="skills">' + rows.map((r) => skillBox(b, r)).join('') + '</div>', shown = g.rows.filter((r) => boxed(g, r)), [now, done, wait, short] = ['now', 'done', 'later', 'short'].map((k) => shown.filter((r) => placeOf(g, r) === k)), attrs = Object.keys(COLOUR).filter((k) => (g.levels || []).some((x) => x.needs[k]));
    return K.head('Skills', K.dim(g.have + ' of ' + g.need + ' gems in hand') + g.options.map((o) => K.toggle('variant', o.label, o.on, { key: o.key })).join('')) +
      (g.missing.length ? scan(b, '', 'Open the skills panel in the game, then press') : '') +
      (cap.length ? '<p>' + K.dim('Support gem capacity needed:') + ' ' + cap.map(([k, c]) => '<span class="cap g-' + k + (few.some(([x]) => x === k) ? ' warn' : '') + '">' + COLOUR[k] + ' ' + c.need + (c.have != null ? ', there ' + c.have : c.high != null ? ', there ' + c.low + ' to ' + c.high : '') + '</span>').join(' ') + (few.length || open ? ' ' + K.dim('5 points of an attribute give 1.' + (open ? ' The totals are not known: scan the character panel.' : '')) : '') + '</p>' : '') +
      '<ul class="key"><li class="g-have">Placed</li><li class="g-cut">Still to place</li>' + (g.rows.some((r) => lacking(r) || r.supports.some(lacking)) ? '<li class="g-short">Not usable yet</li>' : '') + (g.rows.some((r) => (r.ideas || []).some((x) => !x.have)) ? '<li class="g-idea">Suggested, not in this stage of the guide</li>' : '') + '<li>' + K.dim('Press a socket to mark it.') + '</li></ul>' +
      (now.length ? '<h3>To do now (' + now.length + ')</h3>' + boxes(now) : '') + (short.length ? '<h3>Not usable yet (' + short.length + ')</h3>' + boxes(short) : '') + (done.length ? '<h3>Done (' + done.length + ')</h3>' + boxes(done) : '') +
      (wait.length ? K.fold('laterSkills', 'From a later level (' + wait.length + '): ' + wait.map((r) => r.skill + (r.level ? ' at ' + r.level : '')).join(', '), boxes(wait), ctx.open) : '') + g.notes.map((n) => K.line(n, 'dim')).join('') +
      (g.buy && g.buy.length ? K.head('Gems to buy or find (' + g.buy.length + ')', K.dim('no uncut gem gives these')) + K.table([['Gem'], ['For'], ['Price'], ['Where', 'dim'], ['Until then']], g.buy.map((x) => ({ cells: [K.esc(x.name) + (x.later ? ' <span class="dim">from level ' + x.later + '</span>' : ''), K.esc(x.into.join(', ') || 'skill of its own'), K.esc(x.price || '-'), K.esc(x.where), K.esc([...new Set(Object.values(x.until))].join(', ') || '-')] })), '', 'Gems to buy or find') + K.line('Lineage supports: Currency Exchange or drop.' + (g.buy.some((x) => x.day) ? ' Prices: poe.ninja, ' + g.buy.find((x) => x.day).day + '.' : ''), 'dim') : '') +
      K.fold('levels', 'Gem levels (' + typed.length + ')', K.table([['Skill'], ['Gem level'], ['Level from', 'dim'], ['For your level'], ['Next']], typed.map((r) => ({ cells: [K.esc(r.skill) + (r.inside ? ' <span class="dim">in ' + K.esc(r.inside) + '</span>' : '')].concat(levelCells(g, r, ctx), r.aim ? [r.aim.level + (r.aim.needs.length ? ' <span class="dim">' + needList(r.aim.needs) + '</span>' : '') + (under(r) ? ' <span class="warn">' + (r.aim.fits || 'none') + ' now</span>' : ''), r.aim.next ? r.aim.next.level + ' <span class="dim">at level ' + r.aim.next.at + (r.aim.next.needs.length ? ', ' + needList(r.aim.next.needs) : '') + '</span>' : ''] : ['<span class="dim">from level ' + r.level + '</span>', '']) }))) + K.line('The gem level sets the attributes a gem needs.' + (main ? ' ' + g.main + ' counts at level ' + g.top + ' until its level is known.' : ''), 'dim'), ctx.open) +
      K.fold('levelTable', 'Gem level by character level', K.table([['Character level'], ['Gem level']].concat(attrs.map((k) => ['Highest ' + COLOUR[k]])), (g.levels || []).map((x) => ({ cells: [x.now ? '<b>' + x.at + '</b>' : String(x.at), x.now ? '<b>' + x.level + '</b> now' : String(x.level)].concat(attrs.map((k) => String(x.needs[k] || 0))) }))) + K.line('The highest gem level that each character level can use. The attributes are the highest need among the skills of this stage.', 'dim'), ctx.open);
  }
  const next = (b, ctx) => (b.gems.next ? K.fold('nextGems', 'Next stage: ' + b.gems.next.name + (b.gems.next.inLevels ? ', in ' + K.count(b.gems.next.inLevels, 'level') : ''), b.gems.next.rows.length ? K.facts(b.gems.next.rows.map((r) => [r.text, r.note || ' '])) : K.line('Same gems.', 'dim'), ctx.open) : '');
  const vendor = (b) => (b.gems.vendor.length ? K.head('Vendor search') + b.gems.vendor.map((v) => '<div class="row"><span>' + K.esc(v.label) + '</span><code>' + K.esc(v.text) + '</code>' + K.act('copy', 'Copy', { text: v.text, label: v.label }) + '</div>').join('') : '');

  // ---------- how to play ----------
  // The skill bar with the keys of the game: the places of the mouse and the single keys, the places with Ctrl only with a skill in them.
  function keysPart(b, ctx) {
    const p = b.play, bar = p.bar.filter((x) => x.skill || !/\+/.test(x.key)), choices = [[0, 'No key']].concat(p.slots.map((s) => [s.slot, s.key]));
    return K.head('Skill keys', K.dim(p.from === 'game' ? 'Keys read from the settings of the game' : 'Usual keys. The settings file of the game was not found')) +
      '<ol class="bar">' + bar.map((x) => '<li class="' + (x.skill ? 'gem have' + (x.attr ? ' g-' + x.attr : '') + (x.later ? ' later' : '') : 'gem shut') + '"><kbd>' + K.esc(x.key) + '</kbd><i class="disc">' + (x.skill ? K.esc(sign(x.skill)) : '') + '</i><b>' + K.esc(x.skill || 'free') + '</b>' + (x.later ? '<span>from level ' + x.later + '</span>' : '') + '</li>').join('') + '</ol>' +
      K.line('This is a plan. Put each skill on its key in the skill bar of the game.', 'dim') +
      K.fold('changeKeys', 'Change keys', K.table([['Skill'], ['Key']], p.skills.map((s) => ({ cells: [K.esc(s.skill), K.choice('set', 'skillKey', 'slot', s.slot, choices, { label: 'Key of ' + s.skill, values: { skill: s.skill } })] }))) + (p.changed ? K.row(K.act('skillKeysReset', 'Plan of the program', {})) : ''), ctx.open);
  }
  function usePart(b, ctx) {
    const p = b.play, line = (r) => '<li>' + (r.keys.length ? r.keys.map((k) => '<kbd>' + K.esc(k) + '</kbd>').join(' ') : '<span class="dim">no key</span>') + '<span class="grow"><b>' + K.esc(r.skill) + '</b>' + (r.set ? ' ' + K.dim(r.set) : '') + (r.later ? ' ' + K.dim('from level ' + r.later) : '') + '<br>' + K.esc(r.text) + '</span></li>';
    return K.head('How to use the skills') + p.groups.map((g) => '<h3>' + K.esc(g.title + (g.id === 'once' && p.panel ? ' (skills panel, key ' + p.panel + ')' : '')) + '</h3><ul class="lines use">' + g.rows.map(line).join('') + '</ul>').join('') +
      (p.commands.length ? K.fold('commands', 'Commands of minions (' + p.commands.length + ')', K.facts(p.commands.map((c) => [c.skill, c.text])) + K.line('A minion does this on a key press when it has a key under Change keys.', 'dim'), ctx.open) : '');
  }

  // ---------- passive tree ----------
  let map = null; // { canvas, view, key }: the drawing. It stays while the other parts are written again
  function node(b, ctx) {
    const n = ctx.ui.node && map && map.view.scene && map.view.scene.byId.get(ctx.ui.node);
    if (!n) return '';
    const word = { next: 'Next', planned: 'Planned', later: 'Planned', taken: 'Taken', off: 'Not in the guide', refund: 'Refund' }[n.st] || 'Not in the guide';
    const set = (b.tree.ids.sets || {})[n.id];
    return K.head(n.n.n, K.dim(word + (set ? ', ' + set : ''))) + K.list(n.n.s || []) + K.row(n.asc ? '' : K.act('pin', 'Pin', { k: 'node', id: n.id, name: n.n.n }, { title: 'Show it in the next steps' })) + ((b.tree.route || {}).nodes || []).filter((x) => x.id === String(n.id) && !beside(b.tree.route, x)).map(nodeSet).join('');
  }
  // The plan of the Atlas page: the next point, what pays for it, and the points after it.
  // beside: the choices of a node stand under the plan. It pays for the next point, or the user has set it. The others open with a click on the node.
  const beside = (r, x) => !!(x.attr || x.keep || x.id === String(r.next.refund));
  function route(r) {
    const n = r.next, show = (x) => K.use('goal', 'Show', { id: x.id }, { title: 'Shows the node on the tree' }), nodes = (r.nodes || []).filter((x) => beside(r, x));
    return K.line(n.pay) + K.line(n.hold, 'warn') + K.line(n.ask, 'warn') + K.line(nodes.some((x) => x.lines.length) ? '' : n.check, 'warn') + K.line(n.effect ? 'Effect: ' + n.effect + ' (estimate)' : '', 'dim') + nodes.map(nodeSet).join('') +
      (r.steps.length < 2 ? '' : K.table([['Later points'], ['Paid by', 'dim'], ['Action', 'acts']], r.steps.slice(1).map((s) => ({ cells: [K.esc(s.name), K.esc(s.pay.replace(/\.$/, '').replace(/^Refund first: /, 'Refund: ')), show(s)] })))) +
      (r.refund.length ? K.table([['Refund'], ['For'], ['Lose', 'dim'], ['Action', 'acts']], r.refund.map((x) => ({ cells: [K.esc(x.name), K.esc(x.at), K.esc(x.lose), show(x)] }))) : '');
  }
  // The points to go: those of the main tree, then those of each weapon set. A passive of a weapon set works with that set only and takes a weapon set point.
  function toGo(t) {
    const main = t.size - t.taken, sets = t.sets ? t.sets.list.filter((s) => s.size > s.taken) : [];
    if (main <= 0 && !sets.length) return 'Every point of this stage is taken.';
    return (main > 0 ? K.count(main, 'point') + ' to go for this stage.' : 'Every point of the main tree is taken.') + sets.map((s) => ' Weapon set ' + s.set + ': ' + K.count(s.size - s.taken, 'point') + ' to go.').join('');
  }
  const weaponSets = (t, ctx) => (!t.sets ? '' : K.fold('sets', 'Weapon set points of the guide', K.table([['Weapon set'], ['Taken', 'num'], ['Notables']], t.sets.list.map((s) => ({ cells: ['Weapon set ' + s.set, s.taken + ' of ' + s.size, K.esc(comma(s.goals))] }))) +
    K.line('These passives work with that weapon set only. ' + (t.sets.points ? 'Weapon set points from quests: ' + t.sets.points + '. Each gives one passive in each set.' : 'No quest with weapon set points is done yet.'), 'dim'), ctx.open));
  function tree(b, ctx) {
    const t = b.tree, big = t ? t.keystones.concat(t.notables) : [];
    if (!t) return K.head('Passive tree') + K.line(b.treeError || 'This stage has no tree in the guide.', b.treeError ? 'bad' : 'dim');
    return K.head('Passive tree', K.dim(t.points ? t.points.used + ' of ' + t.points.total + ' points used' : t.used + ' points used')) + (t.tracking ? '' : K.line('The game log has no passive points for this character yet.', 'dim')) +
      (t.route ? '<p>Next: <b>' + K.esc(t.route.next.name) + '</b></p>' : K.facts([['Next', comma(t.next)], [t.ahead ? 'From stage' : '', t.ahead]])) +
      K.row(K.use('fit', 'Show build') + K.use('fitNext', 'Show next point') + (t.route ? K.act('page', 'Open on Atlas', { page: 'atlas', tree: 'passive' }) : '')) + (t.route ? route(t.route) : '') + K.line(toGo(t), 'dim') + weaponSets(t, ctx) + K.line(t.link, 'warn') +
      (t.goals.length ? K.table([['Goal'], ['Points', 'num'], ['Action', 'acts']], t.goals.map((g) => ({ cells: [K.esc(g.name) + (g.set ? ' ' + K.dim(g.set) : ''), g.points == null ? K.dim('no link') : K.esc(g.points), K.use('goal', 'Show', { id: g.id })] }))) : '') + K.line(t.more ? K.count(t.more, 'more goal') : '', 'dim') +
      (t.refundN ? '<h3 class="bad">Refund ' + t.refundN + '</h3>' + K.line(comma(t.refund)) : '') + (t.offN ? '<h3 class="off">Not in the guide ' + t.offN + '</h3>' + K.line(comma(t.off)) : '') +
      (big.length ? K.fold('taken', [[t.notables, 'notable'], [t.keystones, 'keystone']].filter(([l]) => l.length).map(([l, word]) => K.count(l.length, word)).join(', ') + ' taken', K.list(big), ctx.open) : '') +
      '<ul class="key"><li class="k-next">Next</li><li class="k-plan">Planned</li><li class="k-off">Not in the guide</li><li class="k-refund">Refund</li></ul>';
  }
  // The ascendancy of the guide: the points in their order, the trial that gives them, and what goes in the sockets of a skill they give.
  function asc(b) {
    const a = b.ascendancy;
    if (!a) return K.head('Ascendancy') + K.line(b.asc ? 'The tree data has no ascendancy ' + b.asc + '.' : 'The guide names no ascendancy.', 'dim');
    const points = (s) => (!s.cost ? 'no point' : s.points[0] === s.points[1] ? 'point ' + s.points[0] : 'points ' + s.points[0] + ' and ' + s.points[1]), show = (id) => K.use('goal', 'Show', { id });
    const skill = (x) => (!(x.skills || []).length ? '' : x.gems ? K.line('Skill: ' + x.gems.skill + '. ' + ([[x.gems.holds, 'Skill gems in it'], [x.gems.supports, 'Supports'], [x.gems.ideas, 'Suggested supports']].filter(([l]) => l.length).map(([l, t]) => t + ': ' + l.join(', ') + '.').join(' ') || 'No support gem is known for it.')) + K.row(K.use('sub', 'Open Gems', { sub: 'gems' })) : K.line('Skill: ' + x.skills.join(' or ') + '. This stage of the guide does not list it.', 'dim'));
    const one = (s, first) => '<li class="step"><div class="row"><span class="grow"><b>' + K.esc(s.name) + '</b> ' + K.dim(points(s) + (s.until ? ', temporary until level ' + s.until : '')) + '</span>' + show(s.id) + (first ? K.act('tick', 'Taken', { kind: 'a', name: s.name }, { title: 'For a point the game log does not show' }) : '') + '</div>' + (s.small.length ? K.line('First: ' + s.small.join(', '), 'dim') : '') +
      (first ? K.list(s.lines) : '') + (s.cost ? K.line(s.trial.text + ', from area level ' + s.trial.level + '.', 'dim') : '') + (s.choose ? K.line('Choose the skill ' + s.choose + '.') : '') + (first && s.gems ? skill(s) : s.choose ? '' : s.skills.length ? K.line('Gives the skill ' + s.skills.join(' or ') + '.', 'dim') : '') + '</li>';
    const plan = a.steps, next = a.next, later = plan.filter((s, i) => i !== plan.findIndex((x) => !x.refund)), row = (s) => (s.refund ? '<li class="step">' + K.line('At level ' + s.level + ', stage ' + s.stage + ': refund ' + s.refund.join(', ') + '.', 'warn') + '</li>' : one(s, false));
    return K.head('Ascendancy: ' + a.name, K.dim(a.used + ' of ' + a.most + ' points used')) + (a.tracked ? '' : K.line('The game log has no ascendancy points for this character yet. Press Taken for the ones you have.', 'dim')) +
      (a.temporary || []).map((t) => K.line(K.count(t.points, 'point') + ' of this plan ' + (t.points === 1 ? 'is' : 'are') + ' temporary: ' + t.names.join(', ') + '. Refund ' + (t.points === 1 ? 'it' : 'them') + ' at level ' + t.level + ', stage ' + t.stage + '.', 'warn')).join('') +
      (a.off.length ? '<h3 class="off">Not in the guide</h3>' + K.line('Refund: ' + a.off.map((x) => x.name).join(', ') + '.', 'warn') : '') +
      (next ? '<h3>Next' + (a.from ? ' ' + K.dim('from stage ' + a.from) : '') + '</h3><ul class="plain">' + one(next, true) + '</ul>' : K.line('Every point of the guide is taken.', 'good')) +
      (a.taken.length ? '<h3>Taken</h3><ul class="plain">' + a.taken.map((x) => '<li class="step"><div class="row"><span class="grow"><b>' + K.esc(x.name) + '</b>' + (x.until ? ' ' + K.dim('temporary until level ' + x.until) : '') + '</span>' + show(x.id) + (x.auto ? '' : K.act('tick', 'Not taken', { kind: 'a', name: x.name })) + '</div>' + skill(x) + '</li>').join('') + '</ul>' : '') +
      (later.length ? '<h3>After that</h3><ul class="plain">' + later.map(row).join('') + '</ul>' : '');
  }

  // TreeDraw is a constant of renderer/treeDraw.js.
  // Draws the tree again when the taken or planned points changed.
  function after(root, b, ctx) {
    const box = root.querySelector('#bdMap'), D = typeof TreeDraw === 'undefined' ? null : TreeDraw, T = window.POE2_TREE;
    if (!box) return;
    if (!b.tree || !D || !T) { box.textContent = b.tree ? 'The tree data is missing.' : ''; map = null; return; }
    if (!map) {
      const canvas = document.createElement('canvas');
      canvas.tabIndex = 0;
      canvas.setAttribute('aria-label', 'Passive tree. Arrow keys move the map, + and - zoom, Shift and an arrow select a node.');
      map = { canvas, key: '', view: D.attach(canvas, { onSelect: (id) => { ctx.ui.node = id; ctx.redraw(); }, onHover: (n) => { canvas.title = n ? [n.n.n].concat(n.n.s || []).join('\n') : ''; } }) };
    }
    const fresh = map.canvas.parentNode !== box;
    if (fresh) { box.textContent = ''; box.appendChild(map.canvas); }
    const order = b.tree.route ? b.tree.route.steps.map((s) => s.id) : b.tree.ids.next, onAsc = subOf(ctx) === 'asc', key = JSON.stringify([b.className, b.asc, b.tree.ids, order, onAsc]), first = !map.key || fresh;
    if (key !== map.key) {
      const I = b.tree.ids, ascAt = new Map(I.ascPlan.map((id, i) => [String(id), i + 1])), has = (l) => new Set(l.map(String)), taken = has(I.taken.concat(I.asc)), soon = has(I.next.concat(I.ascNext)), plan = has(I.guide.concat(I.ascPlan)), refund = has(I.refund), off = has(I.off), place = new Map(order.map((id, i) => [String(id), i + 1])); // the number of a node: its place in the plan. A guide node without a place has none
      const trees = D.fromData(T, { cls: b.className, asc: b.asc });
      for (const t of trees) for (const n of t.nodes) {
        if (taken.has(n.id)) n.t = 1;
        const mine = (t.key === 'ascendancy') === onAsc, at = mine ? (onAsc ? ascAt : place).get(String(n.id)) : 0; // each page numbers its own tree
        if (at || plan.has(n.id)) { n.p = at || 900; n.plain = !at; }
        if (mine && soon.has(n.id)) n.st = 'next'; else if (off.has(n.id)) n.st = 'off';
        if (refund.has(n.id)) n.rf = 1;
      }
      map.view.set(D.scene(trees, { cls: b.asc || b.className }));
      map.key = key;
    }
    const next = subOf(ctx) === 'asc' ? b.tree.ids.ascNext[0] : b.tree.ids.next[0], go = ctx.ui.go; // go: the button of a step opened the tree
    ctx.ui.go = '';
    if (first && go && next != null && map.view.scene.byId.get(String(next))) show(next, ctx); else if (first) fit(subOf(ctx));
  }
  const ofBuild = () => map.view.scene.nodes.filter((n) => !n.asc && (n.t || n.n.p)), ofAsc = () => map.view.scene.nodes.filter((n) => n.asc);
  function fit(sub) { const own = sub === 'asc' ? ofAsc() : [], list = own.length ? own : ofBuild(); map.view.fit(list.length ? list : map.view.scene.nodes, own.length ? 90 : 120, own.length ? 1.2 : 0.5); }
  function show(id, ctx) { if (!map || !map.view.scene || !map.view.scene.byId.get(String(id))) return; map.view.sel = String(id); map.view.focus(String(id)); ctx.ui.node = String(id); ctx.redraw(); }

  function parts(b, ctx) {
    if (b.none) return { bdNone: K.head('Build', b.players ? K.choice('set', 'player', 'i', b.pid, b.players.map((p) => [p.id, p.label]), { label: 'Player' }) : '') + K.line(b.free ? 'No build is in use.' : 'No build is loaded.', 'dim') + (b.free ? K.line('This page needs a guide: skills, tree, gear steps. The loot filter needs one too. The other pages and keys work without it.', 'dim') : '') + K.row(K.use('open', b.free ? 'Add a build' : 'Open Settings', { page: 'settings' })) };
    const top = { bdSubs: subs(ctx), bdStage: stage(b, ctx), bdFirst: first(b) }, s = subOf(ctx);
    if (s === 'gear' && ctx.ui.go) Object.assign(ctx.ui, { slot: ctx.ui.go, go: '' }); // the button of a step opens the row of its place
    if (s === 'gear') return Object.assign(top, { bdCopied: copied(b, ctx), bdSum: figures(b, ctx), bdGear: gear(b, ctx), bdJewels: jewels(b, ctx), bdSquire: squire(b), bdTyped: typed(b) });
    if (s === 'flasks') return Object.assign(top, { bdCopied: copied(b, ctx), bdFlasks: flasks(b, ctx), bdGuideFlasks: guideFlasks(b), bdCharms: charms(b, ctx), bdSlots: slots(b, ctx) });
    if (s === 'play') return Object.assign(top, { bdKeys: keysPart(b, ctx), bdUse: usePart(b, ctx), bdPlayNote: b.note || b.tips.length ? K.head('Guide note') + K.line(b.note, 'note') + K.list(b.tips) : '' });
    if (s === 'gems') return Object.assign(top, { bdPick: pick(b), bdMissing: missing(b, ctx), bdMinions: minions(b), bdGems: gems(b, ctx), bdNext: next(b, ctx), bdVendor: vendor(b) });
    if (s === 'tree') return Object.assign(top, { bdNode: node(b, ctx), bdTree: tree(b, ctx) });
    if (s === 'asc') return Object.assign(top, { bdNode: node(b, ctx), bdAsc: asc(b) });
    return Object.assign(top, { bdSteps: steps(b, ctx), bdTotals: totals(b, ctx), bdChecks: checklist(b, ctx), bdNote: note(b, ctx), bdSession: session(b, ctx) });
  }
  const does = {
    sub: (el, ctx) => { Object.assign(ctx.ui, { sub: el.dataset.sub, go: el.dataset.go || '' }); ctx.redraw(); },
    stage: (el, ctx) => { ctx.ui.stage = !ctx.ui.stage; ctx.redraw(); },
    step: (el, ctx) => { const now = ctx.sec.steps[openStep(ctx.sec, ctx)]; ctx.ui.step = now && stepId(now) === el.dataset.id ? '' : el.dataset.id; ctx.redraw(); },
    slot: (el, ctx) => { ctx.ui.slot = ctx.ui.slot === el.dataset.slot ? '' : el.dataset.slot; ctx.redraw(); },
    flask: (el, ctx) => { ctx.ui.flask = ctx.ui.flask === el.dataset.slot ? '' : el.dataset.slot; ctx.redraw(); },
    allGems: (el, ctx) => ctx.act({ type: 'gemsBulk', names: ctx.sec.gems.usable }),
    goal: (el, ctx) => show(el.dataset.id, ctx),
    fit: () => { if (map && map.view.scene) fit(); },
    fitNext: (el, ctx) => { const id = ctx.sec.tree && ctx.sec.tree.ids.next[0]; if (id != null) show(id, ctx); }
  };
  return { frame, parts, does, after, SUBS };
})();
