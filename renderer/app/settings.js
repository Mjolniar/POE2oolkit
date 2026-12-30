'use strict';
// Settings: build, game, window, hotkeys, app. The switches of the price check stand on the Prices page. "Track sales" stands on both.
window.Pages.settings = (() => {
  const K = window.Kit;
  const THEMES = { gold: 'Grey', vaal: 'Red', azure: 'Blue', verdant: 'Green', midnight: 'Violet' };
  // What is wrong with a key: [text, class], ['', ''] for a key that works. The clipboard helper holds Ctrl+D.
  const stateOf = (k) => (k.state === 'taken' ? [k.by ? 'Also set for ' + k.by + '.' : 'Taken by another program.', 'bad'] : k.state === 'bad' ? ['Not a key name.', 'bad'] : [K.copyKey(k.why).text, k.why === 'down' ? 'bad' : 'dim']);
  const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

  const frame = () => '<div id="stState"></div><div class="cols even"><div class="col"><section id="stBuild"></section><section id="stGame"></section><section id="stApp"></section></div><div class="col"><section id="stKeys"></section><section id="stWindow"></section></div></div>';
  // One setting per line: the name, then its fields.
  const item = (name, html) => (html ? '<div class="set"><span class="what">' + K.esc(name) + '</span><div class="row">' + html + '</div></div>' : '');
  const stamp = (at) => { const t = Date.parse(at); return t ? K.dayOf(t) + ' ' + K.clock(t) : 'never'; };

  // "NAME'S SWORDSPINNER [A, B] (Mercenary / Knight)" to "Name's Swordspinner, Knight": without the text in brackets, no word in capitals.
  function nameOf(label) {
    const m = /^(.*) \(([^()]*)\)$/.exec(label), title = (m ? m[1] : label).replace(/\s*[[({][^\])}]*[\])}]/g, '').replace(/\s+/g, ' ').trim();
    return (title.replace(/[A-Z][A-Z'’]{3,}/g, (w) => w[0] + w.slice(1).toLowerCase()) || label) + (m ? ', ' + m[2].split(' / ').pop() : '');
  }
  const state = (s, ctx) => (Array.isArray(ctx.faults) && !ctx.faults.length && s.keys.every((k) => k.state === 'ok' || (k.set && !k.accel)) ? K.line('All parts work.', 'good') : '');
  function build(s, ctx) {
    const g = s.guides, rows = s.build.choices.map((c) => [c.id, /^saved:/.test(c.id) ? nameOf(c.label) : c.label, c.group]), now = s.build.choices.find((c) => c.id === s.build.current);
    if (!s.build.current) rows.unshift(['', s.build.title || 'No build']);
    return K.head('Build') + item('Build', K.choice('set', 'pickBuild', 'id', s.build.current, rows, { label: 'Build', title: (now ? now.label : s.build.title || 'No build') + '. Progress is kept for each build.' }) + K.use('links', 'Add a Mobalytics build link', null, { more: ' aria-expanded="' + !!ctx.ui.links + '"' })) +
      (ctx.ui.links ? '<div class="box"><label for="stLinks">Build or character links, one per line. Separate leveling and endgame pages: paste both.</label><textarea id="stLinks" rows="3" spellcheck="false" placeholder="https://mobalytics.gg/poe-2/builds/"></textarea>' +
        '<p class="warn">Loading starts empty: gems in hand, saved gear, character name, quest rewards.</p>' + K.row(K.use('load', 'Load the build') + K.use('links', 'Cancel')) + '</div>' : '') +
      item('Character', K.field('charName', 'value', s.char, { label: 'Character name', hint: 'Read at a level up' }) + K.act('level', '-', { delta: -1 }, { title: 'Level down' }) + '<span>Lv ' + K.esc(s.level) + '</span>' + K.act('level', '+', { delta: 1 }, { title: 'Level up' })) +
      (s.needName ? K.line('The guide names no class. Type the character name. The level is read after that.', 'bad') : s.noLine ? K.line('The game log has no level up of this name. Check the spelling.', 'warn') : '') +
      item('Guide', K.dim('Read ' + stamp(g.at)) + K.act('refreshGuides', g.busy ? 'Reading' : 'Refresh', null, { off: g.busy })) + g.errors.map((e) => K.line(typeof e === 'string' ? e : e.message || e.url || '', 'bad')).join('') +
      item('Players', s.players ? K.choice('set', 'playerCount', 'n', s.players, [[1, '1'], [2, '2']], { label: 'Players' }) + K.choice('set', 'beside', 'on', s.beside ? 1 : 0, [[0, 'My characters, one at a time'], [1, 'Two people on this screen']], { label: 'Who plays' }) + (s.beside ? '' : K.dim('In the game') + K.choice('set', 'plays', 'i', s.plays, [[0, 'P1'], [1, 'P2']], { label: 'In the game' })) : K.act('playerCount', 'Add a second player', { n: 2 }, { title: 'A second character with its own build' }));
  }
  // The path of the log can be typed when the log is not found, or after "Change".
  const game = (s, ctx) => K.head('Game') + item('League', K.field('ui', 'league', s.league, { label: 'League', cls: 'long' })) +
    item('Game log', '<span class="' + (s.log.ok ? 'good' : 'bad') + '" title="' + K.esc(s.log.path) + '">' + (s.log.ok ? 'Found' : 'Not found') + '</span>' +
      (s.log.ok && !ctx.ui.path ? '' : K.field('logPath', 'value', s.log.path, { id: 'stPath', label: 'Path of Client.txt', hint: 'Path of Client.txt', cls: 'long', title: s.log.path })) + (s.log.ok ? K.use('path', ctx.ui.path ? 'Close' : 'Change', null, { title: 'The path of the game log', more: ' aria-expanded="' + !!ctx.ui.path + '"' }) : '')) +
    (!s.log.ok && s.log.typed ? K.line('No Client.txt at this path. Empty the field to search the usual places.', 'bad') : '') +
    item('Loot filter', K.dim(s.filter.at ? 'Saved ' + stamp(s.filter.at) : 'Not saved yet') + K.act('filter', 'Save filter') + K.toggle('filterAuto', 'Save again when the build changes', s.filter.auto)) + K.line(s.filter.error, 'bad');
  const look = (s) => K.head('Window') +
    item('Colour', s.look.themes.map((t) => K.act('ui', THEMES[t] || t, { theme: t }, { cls: 'swatch t-' + t, more: ' aria-pressed="' + (t === s.look.theme) + '"' })).join('')) +
    item('Text', K.choice('set', 'ui', 'scale', s.look.scale, SCALES.concat(SCALES.includes(s.look.scale) ? [] : [s.look.scale]).sort((a, b) => a - b).map((n) => [n, Math.round(n * 100) + '%']), { label: 'Text size' })) +
    (s.screens > 1 ? item('Monitor', K.act('moveDash', 'Move to the next monitor')) : '');
  // Change: the program gives its keys back and waits for the new keys, 15 seconds at most.
  function hotkeys(s) {
    return K.head('Hotkeys') + K.table([['Action'], ['Key'], [null, 'acts']], s.keys.map((k) => {
      const st = stateOf(k), off = K.copyKey(k.why);
      return { cells: [
        K.esc(k.label), (k.wait || k.accel ? '<kbd>' + K.esc(k.wait ? 'Press the new keys' : K.keys(k.accel)) + '</kbd>' : K.dim('No key')) + (st[0] ? '<div class="' + st[1] + '">' + K.esc(st[0]) + '</div>' : '') + (k.error ? '<div class="bad" role="alert">' + K.esc('Not changed. ' + k.error) + '</div>' : ''),
        k.set ? K.act('keyWait', k.wait ? 'Cancel' : k.accel ? 'Change' : 'Set', { id: k.wait ? '' : k.id }, { title: k.wait ? 'Escape also ends it' : (k.accel ? 'Change' : 'Set') + ' the key: ' + k.label }) : off.type ? K.act(off.type, 'Turn on', { on: true }) : ''
      ] };
    }));
  }
  // When a found version is installed: u.wait is what it waits for.
  const WAITS = { play: 'when you stop playing', use: 'when you stop working on a page of this program' };
  const updateText = (u) => (u.busy ? 'Version ' + u.version + ' is installed now. The program starts again after it.' : u.wait && u.version ? 'Version ' + u.version + ' installs ' + (WAITS[u.wait] || 'after this: ' + u.wait) + '.' : '');
  function app(s) {
    const u = s.update, busy = u.busy || u.checking;
    const about = K.line('This product isn\'t affiliated with or endorsed by Grinding Gear Games in any way. Game names, texts and data belong to Grinding Gear Games.', 'dim');
    return K.head('App', K.act('quit', 'Quit', null, { title: 'Ends the program and the price checks' })) + item('Version', '<span>' + K.esc(u.current) + '</span>' + (u.version ? K.act('installUpdate', 'Install ' + u.version + ' and restart', null, { off: busy }) : K.act('checkUpdate', u.checking ? 'Checking' : 'Check for updates', null, { off: busy }))) + K.line(u.error ? (u.version ? 'The update was not installed. ' : 'Update check failed: ') + u.error : '', 'bad') + K.line(updateText(u), 'dim') +
      (u.canAuto ? item('Updates', K.toggle('updateAuto', 'Install updates by itself', u.auto, null, { title: 'A new version is installed when you do not play and do not work on a page. The program starts again after it, without the focus.' })) : '') +
      item('Capture folder', K.act('openCapture', 'Open', null, { title: 'Checks, listings and logs' })) + (s.sell.here === false ? '' : item('Prices', K.toggle('sellToggle', 'Track sales', s.sell.on, null, { title: s.sell.about + (s.sell.text ? ' ' + s.sell.text : '') }))) + about;
  }
  const parts = (s, ctx) => ({ stState: state(s, ctx), stBuild: build(s, ctx), stGame: game(s, ctx), stWindow: look(s), stKeys: hotkeys(s), stApp: app(s) });

  // The keys of a key press as the program writes them ("Control+Alt+C"). '' for a key that cannot be used.
  const NAMED = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', Insert: 'Insert', Delete: 'Delete', Pause: 'Pause' };
  function accelOf(e) {
    const code = /^(?:Key([A-Z])|Digit(\d))$/.exec(e.code || ''), key = code ? code[1] || code[2] : e.code === 'Backquote' ? '`' : /^F\d{1,2}$/.test(e.key) ? e.key : NAMED[e.key] || '';
    return key ? [e.ctrlKey ? 'Control' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.metaKey ? 'Super' : '', key].filter(Boolean).join('+') : '';
  }
  // A key press while a hotkey is changed. Returns true when the press belongs to it.
  function key(e, ctx) {
    const wait = ((ctx.sec || {}).keys || []).find((k) => k.wait);
    if (!wait) return false;
    if (e.key === 'Escape') { ctx.act({ type: 'keyWait', id: '' }); return true; }
    if (/^(?:Control|Alt|Shift|Meta|AltGraph)$/.test(e.key)) return true;
    ctx.act({ type: 'keySet', id: wait.id, accel: accelOf(e) }); // '' for a key without a name: the program says so
    return true;
  }
  // The links that src/importer.js takes (cleanLink), and what to paste in place of another one (linkHint).
  const LINK = /mobalytics\.gg\/(?:[a-z]{2}(?:[_-][a-z0-9]{2,4})?\/)?poe-2\/(?:(?:profile\/[^/?#]+\/)?builds|profile\/[^/?#]+\/characters)\/[^/?#]/i;
  const LIST = /mobalytics\.gg\/(?:[a-z]{2}(?:[_-][a-z0-9]{2,4})?\/)?poe-2(?:\/(?:builds|[^/?#]+-builds|profile\/[^/?#]+(?:\/(?:builds|characters))?))?\/?(?:[?#]|$)/i;
  const focus = (id) => { const el = document.getElementById(id); if (el) el.focus(); };
  const does = {
    links: (el, ctx) => { ctx.ui.links = !ctx.ui.links; ctx.redraw(); focus('stLinks'); },
    path: (el, ctx) => { ctx.ui.path = !ctx.ui.path; ctx.redraw(); focus('stPath'); },
    load: (el, ctx) => {
      const urls = document.getElementById('stLinks').value.split(/\s+/).filter(Boolean);
      if (!urls.some((u) => LINK.test(u))) { ctx.toast(urls.some((u) => LIST.test(u)) ? 'This page is a list. Open a build or a character on it and paste that link.' : 'Paste a mobalytics.gg/poe-2/builds/ link'); return; }
      ctx.act({ type: 'changeBuild', urls });
      ctx.ui.links = false;
      ctx.redraw();
    }
  };
  return { frame, parts, does, key, accelOf };
})();
