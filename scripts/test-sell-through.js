'use strict';
// Offline test of the sell-through log (src/sellThrough.js). The trade site is a fake: no request leaves the machine.
// Run: node scripts/test-sell-through.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const st = require('../src/sellThrough');
const sellPrice = require('../src/sellPrice');
const pc = require('../src/priceCheck');
const safeFile = require('../src/safeFile');
const { makeOwnListings } = require('../src/main/ownListings');

let failed = 0;
const check = (name, ok, note) => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + ' | ' + name + (note ? ' | ' + note : '')); };
const HOUR = 3600e3;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xt-sell-'));
let fileN = 0;
const RATES = { exalted: 1, chaos: 15, divine: 350 };

// A clock, a site and a limiter for one log. site[id]: the entry the site answers, or null.
function world(opt) {
  const W = { t: 1.8e12, site: {}, urls: [], status: 200, retry: '', on: true, busy: false, room: 8, wait: 0, blocked: [], league: 'L', file: path.join(dir, 'log' + (++fileN) + '.json'), logs: [] };
  W.kinds = { fetch: { own: [], rules: [[12, 4], [1000, 21600]], extra: {}, seen: 0, until: 0 } };
  W.limiter = {
    room: () => W.room, next: () => 0,
    snapshot: () => ({ at: W.t, kinds: W.kinds }),
    take: async (kind, max, o) => { if (o.alive && !o.alive()) return -1; return W.wait; },
    note: () => {}, block: (kind, s) => W.blocked.push([kind, s])
  };
  W.fetch = async (url) => {
    W.urls.push(url);
    if (W.status !== 200) return { ok: false, status: W.status, headers: { get: (h) => (h === 'retry-after' ? W.retry : null) }, json: async () => ({ error: {} }) };
    if (W.broken) throw new Error('no answer');
    const ids = /fetch\/([^?]+)/.exec(url)[1].split(',');
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ result: W.empty ? ids.map(() => null) : ids.map((i) => W.site[i] || null) }) };
  };
  W.own = makeOwnListings({ file: W.file.replace(/\.json$/, '-own.json'), safeFile, rates: () => RATES, league: () => W.league, now: () => W.t, log: (x) => W.logs.push(x) });
  W.make = (more) => st.makeSellLog(Object.assign({ file: W.file, own: W.own, fetch: W.fetch, limiter: W.limiter, on: () => W.on, busy: () => W.busy, league: () => W.league, rates: () => RATES, now: () => W.t, log: (x) => W.logs.push(x) }, opt || {}, more || {}));
  W.entry = (id, amount, currency, seller, indexed) => ({ id, item: {}, listing: { indexed: new Date(indexed || W.t - HOUR).toISOString(), account: { name: seller }, price: amount ? { type: '~b/o', amount, currency } : null } });
  // A check of n listings from 100 Ex up, 10 Ex apart, each from its own seller. They stand on the site.
  W.check = (q, n, o) => {
    o = o || {};
    const rows = [];
    for (let i = 0; i < n; i++) {
      const r = { id: q + '-' + i, amount: 100 + 10 * i, currency: 'exalted', ex: 100 + 10 * i, adj: 100 + 10 * i, hours: 2, seller: 'Seller' + q + i };
      rows.push(r);
      W.site[r.id] = W.entry(r.id, r.amount, r.currency, r.seller, W.t - 2 * HOUR);
    }
    return Object.assign({ queryId: q, at: W.t, cls: 'Rings', group: 'jewellery', kind: 'full', total: 137, figure: 120, rows }, o);
  };
  W.read = () => JSON.parse(fs.readFileSync(W.file, 'utf8'));
  return W;
}

(async () => {
  // ---------- what a check stores ----------
  let W = world(), L = W.make();
  let c = W.check('q1', 10);
  c.rows[1].seller = c.rows[0].seller; // two listings of one seller
  let r = L.add(c);
  let j = W.read();
  check('one listing per seller is stored', r.added === 9 && j.watch[0].rows.length === 9 && !j.watch[0].rows.some((x) => x.id === 'q1-1'), JSON.stringify(r));
  check('the second lowest ask, band and first read time', j.watch[0].a2 === 120 && j.watch[0].band === 1 && j.watch[0].next === W.t + 4 * HOUR && j.watch[0].grp === 'jewellery');
  check('no seller name in the file, a hash of 8 characters', !/Seller/.test(fs.readFileSync(W.file, 'utf8')) && j.watch[0].rows.every((x) => /^[0-9a-f]{8}$/.test(x.sh)) && new Set(j.watch[0].rows.map((x) => x.sh)).size === 9);
  const W2 = world(), L2 = W2.make();
  L2.add(W2.check('q1', 10));
  check('the hash has a salt per file', W2.read().salt !== j.salt && W2.read().watch[0].rows[0].sh !== j.watch[0].rows[0].sh);

  // ---------- what is not followed ----------
  W = world(); L = W.make();
  W.on = false;
  check('setting off: nothing is stored and nothing is read', L.add(W.check('a', 10)).reason === 'off' && (await L.tick()).did === 'off' && !fs.existsSync(W.file));
  W.on = true;
  check('three sellers: not followed', L.add(W.check('b', 3)).reason === 'few');
  check('figure under 3 Ex: not followed', L.add(W.check('c', 10, { figure: 2 })).reason === 'cheap');
  check('listings read an hour ago: not followed', L.add(W.check('d', 10, { at: W.t - HOUR })).reason === 'old');
  check('no query id: not followed, the link gives one', L.add(W.check('', 10)).reason === 'no query id' && L.add(W.check('', 10, { url: 'https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/AbC12' })).added === 10 && W.read().watch[0].q === 'AbC12');

  // ---------- schedule and outcomes ----------
  W = world(); L = W.make();
  L.add(W.check('q', 10));
  W.t += 3.9 * HOUR;
  check('no read before 4 hours', (await L.tick()).did === 'idle' && !W.urls.length);
  W.t += 0.2 * HOUR;                                                        // 4.1 h
  W.site['q-0'] = null;                                                     // empty entry
  W.site['q-1'] = W.entry('q-1', 110, 'exalted', 'Sellerq1', W.t - 60e3);   // relisted at the same price
  W.site['q-2'] = W.entry('q-2', 90, 'exalted', 'Sellerq2', W.t - 60e3);    // cut from 120
  W.site['q-3'] = W.entry('q-3', 400, 'exalted', 'Other', W.t - 60e3);      // another seller
  W.site['q-4'] = W.entry('q-4', 0, '', 'Sellerq4', W.t - 60e3);            // no price
  W.site['q-5'] = W.entry('q-5', 10, 'chaos', 'Sellerq5', W.t - 60e3);      // 150 Ex -> 10 Chaos, the same value in another currency
  r = await L.tick();
  check('first read: one request with the ten ids and the query id', W.urls.length === 1 && /\/api\/trade2\/fetch\/q-0,q-1,.*,q-9\?query=q&realm=poe2$/.test(W.urls[0]), W.urls[0]);
  check('outcomes of one read', r.did === 'read' && r.gone === 1 && r.relisted === 1 && r.cut === 1 && r.sold === 1 && r.removed === 1 && r.raise === 1 && r.stand === 5, JSON.stringify(r));
  j = W.read();
  const out = (id, o) => j.done.find((x) => x.id === id && (!o || x.out === o));
  check('gone: hours of the last and first read', out('q-0').out === 'gone' && out('q-0').h0 === 0 && out('q-0').h1 === 4.1 && out('q-0').z === -0.095);
  check('sold and removed leave the search, the cut listing stays at its new ask', !j.watch[0].rows.some((x) => /q-[034]$/.test(x.id)) && j.watch[0].rows.find((x) => x.id === 'q-2').ex === 90 && j.watch[0].rows.find((x) => x.id === 'q-2').t0 === W.t);
  check('the next read is due at 24 hours', j.watch[0].next === j.watch[0].at + 24 * HOUR && (await L.tick()).did === 'idle');
  W.t += 20 * HOUR;                                                         // 24.1 h
  W.site['q-6'] = null;
  r = await L.tick();
  check('second read asks for the seven ids that are left', r.did === 'read' && r.gone === 1 && r.stand === 6 && W.urls[1].split(',').length === 7, JSON.stringify(r));
  W.t += 24 * HOUR;                                                         // 48.1 h
  W.site['q-2'] = null;
  r = await L.tick();
  j = W.read();
  check('third read ends the search', r.gone === 1 && !j.watch.length && j.done.length === 12, j.done.length + ' results');
  check('unsold for 48 hours', out('q-9').out === 'stand' && out('q-9').h0 === 48.1 && out('q-9').h1 === null && out('q-1').re === 1);
  check('the new ask has its own hours', out('q-2', 'gone').h0 === 20 && out('q-2', 'gone').h1 === 44 && out('q-2', 'gone').z < 0 && out('q-2', 'cut').h0 === 0);
  check('finished results hold no seller hash', j.done.every((x) => !('sh' in x)));

  // ---------- refusals and failures ----------
  W = world(); L = W.make();
  L.add(W.check('q', 10));
  W.t += 5 * HOUR; W.status = 429; W.retry = '600';
  r = await L.tick();
  check('refusal: the limiter is told, reads pause, the search stays', r.did === 'refused' && W.blocked[0].join() === 'fetch,600' && W.read().watch.length === 1 && !W.read().done.length);
  W.status = 200; W.t += HOUR;
  check('the pause lasts across a restart', (await W.make().tick()).did === 'pause' && W.urls.length === 1);
  W.t += 1.1 * HOUR;
  check('reads go on after the pause', (await W.make().tick()).did === 'read');
  W = world(); L = W.make();
  L.add(W.check('q', 10)); W.t += 5 * HOUR; W.status = 404;
  r = await L.tick();
  check('query id refused: closed, counted as not read', r.did === 'closed' && !W.read().watch.length && !W.read().done.length && W.read().unread === 10);
  W = world(); L = W.make();
  L.add(W.check('q', 10)); W.t += 5 * HOUR; W.empty = true;
  r = await L.tick();
  check('an answer with no listing at all gives no result', r.did === 'closed' && !W.read().done.length && W.read().unread === 10);
  // The same with four ids and with one: an empty answer says nothing about a sale.
  for (const n of [4, 1]) {
    W = world(); L = W.make();
    L.add(W.check('q', 4));
    if (n === 1) { const f = W.read(); f.watch[0].rows = f.watch[0].rows.slice(0, 1); fs.writeFileSync(W.file, JSON.stringify(f)); L = W.make(); }
    W.t += 5 * HOUR; W.empty = true;
    r = await L.tick();
    check('an answer with no listing for ' + n + (n === 1 ? ' id' : ' ids') + ' gives no result', r.did === 'closed' && !W.read().done.length && !W.read().watch.length, JSON.stringify(r));
  }
  // The query id of a search stops working after its first read. The asks that are left are no departures.
  W = world(); L = W.make();
  L.add(W.check('q', 8)); W.t += 4.1 * HOUR;
  for (let i = 0; i < 4; i++) W.site['q-' + i] = null;
  await L.tick(); W.t += 20 * HOUR; W.empty = true; r = await L.tick();
  check('a dead query id after the first read: four departures, four asks unsold at 4 hours', r.did === 'closed' && W.read().done.filter((x) => x.out === 'gone').length === 4 && W.read().done.filter((x) => x.out === 'stand' && x.h0 === 4.1).length === 4);

  // An outage stops every read. No search is lost.
  W = world(); L = W.make();
  for (let i = 0; i < 8; i++) L.add(W.check('q' + i, 8));
  W.t += 4.1 * HOUR; W.broken = true;
  const tries = [];
  const minutes = async (n) => { for (let i = 0; i < n; i++) { const d = (await L.tick()).did; if (d !== 'wait' && d !== 'idle') tries.push(d); W.t += 60e3; } };
  await minutes(180);
  check('no network for 3 hours: four reads tried, every search stays', tries.join() === 'failed,failed,failed,failed' && W.urls.length === 4 && W.read().watch.length === 8 && W.read().unread === 0, tries.join());
  check('the status line names the wait', / Reads are paused for \d+ minutes: the last read had no answer\.$/.test(st.statusText(L.status(), W.t)), st.statusText(L.status(), W.t));
  W.broken = false; L = W.make(); tries.length = 0;
  await minutes(6 * 60);
  check('the network is back: every search is read, also after a restart', tries.filter((x) => x === 'read').length === 8 && W.read().fails === 0 && W.read().done.every((x) => x.out !== 'gone'), tries.join());
  W = world(); L = W.make();
  L.add(W.check('q', 8)); L.add(W.check('r', 8)); W.t += 4.1 * HOUR; W.status = 503;
  const firstQ = (await L.tick()).did + ' ' + /query=(\w)/.exec(W.urls[0])[1];
  W.status = 200; W.t += 16 * 60e3; await L.tick();
  check('after a failed read another search goes first', firstQ === 'failed q' && /query=r/.test(W.urls[1]), W.urls.join(' '));

  // The system clock is set back 6 hours.
  W = world(); L = W.make();
  L.add(W.check('q', 8)); W.t += 4.1 * HOUR; await L.tick();
  W.t += 14 * HOUR; L.add(W.check('r', 8)); W.t += 6 * HOUR; await L.tick();
  W.t -= 6 * HOUR; L.add(W.check('s', 8)); W.t += 4.2 * HOUR;
  check('clock set back: a read made at a later time does not count', (r = await L.tick()).did === 'read', r.did);
  W = world(); L = W.make();
  L.add(W.check('q', 8)); W.t += 10 * HOUR; W.status = 429; W.retry = '60'; await L.tick();
  W.status = 200; W.t -= 5 * HOUR; r = [(await L.tick()).did];
  W.t += 2.1 * HOUR; r.push((await L.tick()).did);
  check('clock set back: a pause lasts 2 hours at most', r.join() === 'pause,read', r.join());

  // ---------- program closed ----------
  W = world(); L = W.make();
  L.add(W.check('q', 10));
  W.t += 30 * HOUR; W.site['q-0'] = null;
  L = W.make();
  r = await L.tick();
  check('closed for 30 hours: one read for the 4 and the 24 hour step', r.did === 'read' && r.gone === 1 && W.read().watch[0].step === 2 && W.urls.length === 1);
  W.t += 70 * HOUR;
  r = await W.make().tick();
  j = W.read();
  check('closed past 96 hours: ended with what is known, no read', r.did === 'idle' && W.urls.length === 1 && j.done.filter((x) => x.out === 'stand' && x.h0 === 30).length === 9);
  W = world(); L = W.make();
  L.add(W.check('q', 10)); W.t += 21 * HOUR;
  await L.tick();
  check('a first read at 21 hours covers the 24 hour step', W.read().watch[0].step === 2);

  // ---------- budget and room ----------
  W = world(); L = W.make();
  for (let i = 0; i < 110; i++) L.add(W.check('s' + i, 5));
  W.t += 4.5 * HOUR;
  W.busy = true;
  check('a check of the user waits: no read', (await L.tick()).did === 'busy' && !W.urls.length);
  W.busy = false; W.room = 3;
  check('limiter with little room: no read', (await L.tick()).did === 'limit' && !W.urls.length);
  W.room = 8; W.kinds.fetch.own = new Array(300).fill(W.t - HOUR);
  check('a site window over 40% used: no read', (await L.tick()).did === 'limit' && !W.urls.length);
  W.kinds.fetch.own = new Array(270).fill(W.t - HOUR);
  W.wait = 900;
  check('the limiter gives no slot: no read, nothing counted', (await L.tick()).did === 'limit' && !W.urls.length && L.status().hour === 0);
  W.wait = 0;
  const two = await Promise.all([L.tick(), L.tick()]);
  check('two calls at once: one request', W.urls.length === 1 && two.map((x) => x.did).sort().join() === 'read,running');
  check('two reads are 50 seconds apart at least', (await L.tick()).did === 'budget');
  for (let i = 0; i < 40; i++) { W.t += 60e3; await L.tick(); }
  check('20 reads in an hour at most', W.urls.length === 20 && L.status().hour === 20, W.urls.length + ' reads');
  L = W.make();
  W.t += 60e3;
  check('the count is kept across a restart', (await L.tick()).did === 'budget' && W.urls.length === 20);
  const t0 = W.t;
  while (W.t < t0 + 5 * HOUR) { W.t += 60e3; await L.tick(); }
  check('100 reads in six hours at most', W.urls.length === 100, W.urls.length + ' reads');

  // ---------- order ----------
  W = world(); L = W.make();
  L.add(W.check('old', 6));
  W.t += 5 * HOUR; await L.tick();
  W.t += 15 * HOUR; L.add(W.check('new', 6));
  W.t += 5 * HOUR;
  check('the 24 hour read comes before a 4 hour read', L.due().map((w) => w.q).join() === 'old,new', L.due().map((w) => w.q + ' ' + w.step).join());

  // ---------- the same listings in a later check ----------
  W = world(); L = W.make();
  c = W.check('q', 10);
  L.add(c);
  W.t += 6 * HOUR;
  const again = JSON.parse(JSON.stringify(c.rows));
  again[0].amount = again[0].ex = again[0].adj = 80;
  r = L.add({ queryId: 'q2', at: W.t, cls: 'Rings', group: 'jewellery', kind: 'full', figure: 120, rows: again });
  j = W.read();
  check('a repeated check is a free read of the followed ids', r.added === 0 && r.seen === 10 && r.reason === 'known' && j.watch.length === 1 && !W.urls.length && j.watch[0].rows[5].h0 === 6 && j.done.length === 1 && j.done[0].out === 'cut');

  // ---------- own listings ----------
  W = world(); L = W.make();
  const text = 'Item Class: Rings\r\nRarity: Rare\r\nHavoc Loop\r\nGold Ring\r\n--------\r\nItem Level: 80\r\n--------\r\nNote: ~b/o 2 divine\r\n';
  const key = st.ownKey(text);
  check('key: the same item with another note or none', key === st.ownKey(text.replace('2 divine', '150 chaos')) && key === st.ownKey(text.replace(/--------\r\nNote.*\r\n$/, '')) && key !== st.ownKey(text.replace('80', '81')));
  check('price note', st.noteAsk('~b/o 2 divine').amount === 2 && st.noteAsk('~price 150 chaos').currency === 'chaos' && st.noteAsk('') === null);
  {
  // An item as the check list stores it. second: the second lowest ask of its check.
  const item = (name, note, second) => ({ at: W.t, name, cls: 'Rings', text: text.replace('Havoc Loop', name).replace('~b/o 2 divine', note), market: { second, query: 'x', group: 'jewellery' } });
  const own = W.own, one = () => own.results()[own.results().length - 1];
  const loop = item('Havoc Loop', '~b/o 2 divine', 750), n = own.listed(loop).n;
  W.t += 10 * HOUR;
  own.seen(loop.text, item('Havoc Loop', '~b/o 2 divine', 700));
  check('a second copy at the same ask: one listing, unsold so far', own.results().length === 1 && one().out === 'stand' && one().h0 === 10 && one().z === -0.069, JSON.stringify(one()));
  W.t += 5 * HOUR;
  own.end(n, 'sold');
  check('Sold report: hours, ask as sale price', one().out === 'sold' && one().h0 === 10 && one().h1 === 15 && one().amt === 2 && one().cur === 'divine' && one().ex === 700 && L.summary().own.soldInDay === 1 && L.summary().own.listed === 0);
  check('a report can be taken back', own.undo(n).seen > 0 && L.summary().own.listed === 1 && L.summary().own.sold === 0);
  own.setAsk(n, '150 chaos');
  check('a new ask ends the old one', own.results().length === 1 && one().out === 'raise' && one().h0 === 10 && one().h1 === 15 && own.view().listed[0].ask === '150 Chaos');
  W.t += HOUR;
  own.end(n, 'removed');
  check('taken down unsold', one().out === 'removed' && one().amt === 150 && L.summary().own.removed === 1);
  // The own listing in a followed search: the read that misses it sets the time.
  const k = item('Dire Loop', '~b/o 200 exalted', 210), kn = own.listed(k).n;
  c = W.check('q', 9);
  c.rows.push({ id: 'mine', ex: 200, own: true }); c.ownKey = st.ownKey(k.text);
  W.site.mine = W.entry('mine', 200, 'exalted', 'Me', W.t);
  check('the own listing is followed and is no result of the group', L.add(c).added === 10 && W.read().watch[0].a2 === 110);
  W.t += 4.1 * HOUR; await L.tick();
  W.site.mine = null;
  W.t += 20 * HOUR; await L.tick();
  check('a read that misses the own listing is noted in the list', own.view().listed.find((e) => e.n === kn).left && !W.read().done.some((x) => x.own));
  W.t += 40 * HOUR;
  own.end(kn, 'sold');
  check('Sold report two days late: the hours of the read that missed the listing', one().h0 === 4.1 && one().h1 === 24.1, one().h0 + ' to ' + one().h1);
  c = W.check('r', 4);
  c.rows.push({ id: 'mine2', ex: 200, own: true });
  const m = item('Grim Loop', '~b/o 200 exalted', 210), mn = own.listed(m).n;
  c.ownKey = st.ownKey(m.text);
  L.add(c); own.end(mn, 'removed'); await L.tick();
  check('an own listing that has ended is not read again', W.read().watch.find((w) => w.q === 'r').rows.length === 4);
  // A report seconds after the item was seen says nothing about the time of the sale.
  const before = L.chance('Rings', 1, 0).n + L.summary().own.soldInDay, now = own.listed(item('Pale Loop', '~b/o 100 exalted', 100)).n;
  W.t += 30e3; own.end(now, 'sold');
  check('a Sold report at once: a sale, no result for the chance', L.summary().own.sales.some((x) => /Pale/.test(x.name) && x.ex === 100) && L.chance('Rings', 1, 0).n + L.summary().own.soldInDay === before);
  // The chances use the reports, also those made after the first call.
  const rows = () => L.summary().all.reduce((s, x) => s + x.n + x.partial, 0), n0 = rows(), late = own.listed(item('Rust Loop', '~b/o 100 exalted', 100)).n;
  W.t += 8 * HOUR; own.end(late, 'sold');
  check('a new report is part of the results at once', rows() === n0 + 1, n0 + ' to ' + rows());
  check('own listings work with the setting off', (W.on = false, own.listed(item('Slate Loop', '~b/o 5 divine', 0)).ask.ex === 1750));
  const dead = W.make(); // results of own listings in an older log file are left out: the list has them
  check('the log file holds no own listings', !('own' in W.read()) && dead.status().searches === L.status().searches);
  }

  // ---------- archive ----------
  W = world(); L = W.make({ doneMax: 100 });
  const arch = path.join(dir, 'sell-log-archive.jsonl');
  let total = 0;
  for (let i = 0; i < 20; i++) {
    L.add(W.check('a' + i, 10)); W.t += 5 * HOUR; await L.tick();
    for (let k = 1; k < 10; k++) W.site['a' + i + '-' + k] = null;
    W.t += 20 * HOUR; await L.tick();
    W.site['a' + i + '-0'] = null; W.t += 24 * HOUR; await L.tick(); total += 10;
  }
  const lines = fs.readFileSync(arch, 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  check('old results go to the archive, none is lost', W.read().done.length <= 100 && lines.length + W.read().done.length === total && lines[0].q === 'a0', lines.length + ' in the archive, ' + W.read().done.length + ' in the file');
  W.t += 60 * 24 * HOUR; L = W.make(); L.save();
  check('results over 45 days old go to the archive', W.read().done.length === 0 && fs.readFileSync(arch, 'utf8').trim().split('\n').length === total);

  // ---------- broken file ----------
  W = world(); L = W.make(); L.add(W.check('q', 10));
  fs.copyFileSync(W.file, W.file + '.bak');
  fs.writeFileSync(W.file, '{"v":1,"watch":[');
  check('a broken file: the backup is read', W.make().status().searches === 1 && /backup/.test(W.logs.join()));
  fs.rmSync(W.file + '.bak', { force: true });
  L = W.make();
  check('no backup: a new log, the broken file is kept', L.status().searches === 0 && fs.readdirSync(dir).some((f) => f.startsWith(path.basename(W.file, '.json') + '-unreadable-')) && L.add(W.check('q', 10)).added === 10);

  // ---------- the file is held by another program at the first read ----------
  {
  W = world();
  const fifty = JSON.stringify({ v: 1, salt: 's', reads: [], watch: [], done: Array.from({ length: 50 }, (_, i) => ({ id: 'old' + i, q: 'old', lg: 'L', cls: 'Rings', grp: 'jewellery', kind: 'full', band: 1, z: 0.1, out: 'gone', h0: 0, h1: 4, at: W.t - HOUR })) });
  fs.writeFileSync(W.file, fifty);
  const readFile = fs.readFileSync, busy = () => Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
  fs.readFileSync = function (f) { if (String(f) === W.file) throw busy(); return readFile.apply(fs, arguments); };
  L = W.make();
  fs.readFileSync = readFile;
  L.add(W.check('q', 10));
  W.make().add(W.check('r', 10)); // the next start
  const copies = () => fs.readdirSync(dir).filter((f) => f.startsWith(path.basename(W.file, '.json') + '-unreadable-')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  check('the file is held at the start: its 50 results are in a copy, a text says so', copies().includes(fifty) && safeFile.faults().some((f) => f.file === W.file && /^The sell-through log was held by another program at the start\. .*The file is kept as /.test(f.text)), JSON.stringify(safeFile.faults()));
  const open = fs.openSync, rename = fs.renameSync, set = global.setTimeout, tries = []; let told = 0;
  L = W.make({ changed: () => told++ });
  fs.openSync = function (f) { if (String(f).startsWith(W.file)) throw busy(); return open.apply(fs, arguments); };
  global.setTimeout = (f, ms, ...a) => { if (ms === 5000) { tries.push(f); return set(() => {}, 0); } return set(f, ms, ...a); };
  L.add(W.check('s', 10));
  fs.openSync = open; fs.renameSync = rename; global.setTimeout = set;
  const lost = !W.read().watch.some((x) => x.q === 's'), text = (safeFile.faults().find((f) => f.file === W.file && /not saved/.test(f.text)) || {}).text;
  tries.forEach((f) => f());
  check('a save that fails is tried again after 5 seconds, a text says so until then', lost && tries.length === 1 && /^Sell-through log not saved: another program holds/.test(text || '') && W.read().watch.some((x) => x.q === 's') && told === 2 && !safeFile.faults().some((f) => f.file === W.file && /not saved/.test(f.text)), JSON.stringify([lost, tries.length, text, told]));
  }

  // ---------- searches without a read near 24 hours ----------
  // Three asks are gone at 4 hours, seven stand. Before the 24 hour read the three are open, after it all ten are settled.
  W = world(); L = W.make();
  c = W.check('early', 10); L.add(c);
  W.t += 4.1 * HOUR; for (const x of c.rows.slice(0, 3)) W.site[x.id] = null;
  await L.tick();
  const tally = () => L.cases().map((x) => x.out + ' ' + x.day).sort().join();
  check('asks gone at 4 hours: open until the search is read near 24 hours', tally() === 'gone null,gone null,gone null' + ',stand null'.repeat(7), tally());
  W.t = c.at + 24.2 * HOUR; await L.tick();
  check('after the read near 24 hours they count as gone within the day, and the ones that stand count at the same time', tally() === 'gone 1,gone 1,gone 1' + ',stand 0'.repeat(7) && L.summary().all.reduce((n, x) => n + x.n, 0) === 10 && L.summary().results === 3, tally());
  W.t = c.at + 48.2 * HOUR; await L.tick();
  check('asks that stand at the end count as unsold for the day', tally() === 'gone 1,gone 1,gone 1' + ',stand 0'.repeat(7) && L.cases().every((x) => x.id.length <= 12 && x.at === Math.round(c.at / 60e3)), tally());
  W = world(); L = W.make();
  c = W.check('late', 10); L.add(c);
  W.t += 4.1 * HOUR; for (const x of c.rows.slice(0, 3)) W.site[x.id] = null;
  await L.tick(); W.t = c.at + 97 * HOUR; await L.tick();
  // An ask that changed was not gone. Its new ask has other hours: asks that left by the read near 24 hours would count, the ones that stand would not.
  { const V = world(), K = V.make(), c2 = V.check('cut', 10); K.add(c2);
    V.t += 4.3 * HOUR; for (const i of [2, 3, 4]) V.site['cut-' + i].listing.price.amount = 90; await K.tick();
    V.t = c2.at + 24 * HOUR; for (const i of [0, 2]) delete V.site['cut-' + i]; await K.tick();
    const l = K.cases(), by = (i) => l.filter((x) => x.id === 'cut-' + i).map((x) => x.out + ' ' + x.day).join();
    check('a changed ask counts as not gone, its new ask has no result for the day', by(0) === 'gone 1' && by(2) === 'ask 0,gone null' && by(3) === 'ask 0,stand null', [by(0), by(2), by(3)].join(' | ')); }
  check('closed without a read near 24 hours: no result for the day', L.cases().length === 10 && L.cases().every((x) => x.day === null) && L.summary().all.every((x) => x.n === 0), tally());

  // ---------- the statistics ----------
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  // Results of n searches at the given positions. sale(z): chance of a sale in 24 hours. off: chance of taking down.
  function fill(file, n, sale, off, grp, band, o) {
    o = o || {};
    const done = [];
    for (let i = 0; i < n; i++) {
      for (const z of o.zs || [-0.3, 0, 0, 0.1, 0.2, 0.3, 0.5, 0.6, 0.8, 1]) {
        const rate = -Math.log(1 - (z >= Math.log(2) ? 0 : sale(z))) - Math.log(1 - off);
        const life = -Math.log(1 - rnd()) / rate * 24;
        const stop = rnd() < (o.cut || 0) ? rnd() * 24 : Infinity; // a price change at this hour
        const reads = [4 + rnd(), 24 + rnd() * 4, 48 + rnd() * 4];
        let h0 = 0, res = null;
        for (const h of reads) {
          if (Math.min(life, stop) > h) { h0 = h; continue; }
          res = life < stop ? { out: 'gone', h1: h } : { out: 'cut', h1: h };
          break;
        }
        done.push(Object.assign({ id: 'x' + done.length, q: (o.q || 'q') + i, lg: 'L', cls: 'Rings', grp: grp || 'jewellery', band: band == null ? 1 : band, z, h0, at: 1.8e12 }, res || { out: 'stand', h1: null }));
      }
    }
    const j = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { v: 1, salt: 's', reads: [], watch: [], done: [] };
    j.done.push(...done);
    fs.writeFileSync(file, JSON.stringify(j));
  }
  W = world();
  check('no result: no chance, the start step', W.make().chance('Rings', 1, 0).ready === false && W.make().shift('Rings', 1).z === sellPrice.SHIFT && W.make().dayShift('Rings')(120) === undefined);
  fill(W.file, 14, () => 0.5, 0.2);
  let k = W.make().chance('Rings', 1, 0);
  check('14 searches: under the limit, no chance shown', !k.ready && k.p === null && /^Chance: not measured yet\. \d+ of 67 results, 14 of 22 searches\.$/.test(st.chanceText(k)), st.chanceText(k));
  fill(W.file, 26, () => 0.5, 0.2, null, null, { q: 'r' });
  k = W.make().chance('Rings', 1, 0);
  check('40 searches: a chance of leaving with its count', k.ready && k.from === 'cell' && k.n >= 67 && k.searches === 40, st.chanceText(k));

  // The estimate against the truth it was made from: 50% at the level, 20% taken down.
  W = world();
  const truth = (z) => 1 / (1 + Math.exp(3 * z));
  fill(W.file, 400, truth, 0.2, null, null, { cut: 0.25 });
  L = W.make();
  k = L.chance('Rings', 1, 0);
  const rem = L.summary().removal;
  check('rate of taking down from asks at twice the level', rem.ready && Math.abs(rem.p - 0.2) < 0.03, r3(rem.p));
  check('sale chance without the taken down ones', k.kind === 'sale' && Math.abs(k.p - 0.5) < 0.05 && k.lo < k.p && k.hi > k.p, st.chanceText(k));
  k = L.chance('Rings', 1, 0.5);
  check('sale chance at 1.65 times the level', Math.abs(k.p - truth(0.55)) < 0.06, r3(k.p) + ' against ' + r3(truth(0.55)));
  const s = L.shift('Rings', 1);
  // 60% sold: z -0.14 with the asks taken down removed. 60% gone is 50% sold: z 0. The start value -0.05 is between them.
  check('step to the day price: two ends, the start value between them stays', s.measured && Math.abs(s.low + 0.135) < 0.08 && Math.abs(s.up) < 0.08 && s.z === sellPrice.SHIFT && s.from === 'cell' && L.dayShift('Rings')(120) === s.z, [s.low, s.z, s.up].map(r3).join());
  check('the day price takes the step', Math.abs(sellPrice.dayPrice(W.check('x', 10).rows, { shift: L.dayShift('Rings') }).ex - 110 * s.ratio) < 0.01);
  check('another price band borrows from the item group', L.chance('Rings', 3, 0).from === 'group' && L.chance('Helmets', 1, 0).from === 'all' && L.shift('Helmets', 1).from === 'all');
  W.league = 'Other';
  check('results of another league are not used', !W.make().chance('Rings', 1, 0).ready);
  W.league = 'L';
  // A poor market: 20% at the level. The step stays inside its limits.
  W = world();
  fill(W.file, 200, (z) => 0.2 * Math.exp(-z), 0.1);
  check('the step has a lower limit', W.make().shift('Rings', 1).z >= sellPrice.SHIFT_MIN && W.make().shift('Rings', 1).z < -0.2, r3(W.make().shift('Rings', 1).z));
  // A fast market: 80% sold at the level, 60% at 1.5 times it. Both ends are over the start value: the lower one is used.
  W = world();
  fill(W.file, 300, (z) => 1 / (1 + Math.exp(-1.4 + 2.4 * z)), 0.1);
  const fast = W.make().shift('Rings', 1);
  check('both ends over the start value: the end next to it', fast.measured && fast.z === fast.low && fast.low > 0.1 && fast.up >= fast.low, [fast.low, fast.z, fast.up].map(r3).join());
  // Few results of a cell pull the wider group's share.
  W = world();
  fill(W.file, 100, () => 0.5, 0.2);
  fill(W.file, 10, () => 0.05, 0.2, 'jewellery', 3, { q: 'dear' });
  k = W.make().chance('Rings', 3, 0);
  check('a thin cell takes part in the borrowed chance', k.from === 'group' && k.p < W.make().chance('Rings', 1, 0).p - 0.1, r3(k.p));
  check('a file of 5000 results: the summary takes under 1.5 seconds', (() => { const f = world(); fill(f.file, 500, truth, 0.2); const l = f.make(); const t = Date.now(); l.summary(); return Date.now() - t < 1500; })());

  // ---------- evidence ----------
  const ev = (o) => st.evidence(o);
  check('left at 28 hours, last seen at 4: left within the day', ev({ out: 'gone', h0: 4, h1: 28 }).settled && ev({ out: 'gone', h0: 4, h1: 28 }).left);
  check('left at 40 hours, last seen at 4: open', !ev({ out: 'gone', h0: 4, h1: 40 }).settled);
  check('left at 48 hours, last seen at 24: unsold for the day', ev({ out: 'gone', h0: 24.2, h1: 48 }).settled && !ev({ out: 'gone', h0: 24.2, h1: 48 }).left);
  check('no read near 24 hours in the search: nothing is settled, each result keeps its hours', JSON.stringify([st.evidence({ out: 'gone', h0: 0, h1: 4 }, false), st.evidence({ out: 'stand', h0: 4 }, false), st.evidence({ out: 'stand', h0: 40 }, false)]) === '[{"a":0,"b":4,"left":true,"settled":false},{"h":4,"settled":false},{"h":40,"settled":false}]');
  check('results of one search count for less', st.range(0.5, [30])[0] < st.range(0.5, new Array(30).fill(1))[0] - 0.1 && st.range(0.5, new Array(30).fill(1)).join() === st.wilson(0.5, 30).join() && st.range(0, []).join() === '0,1');
  check('price change between two reads: unsold up to the middle', ev({ out: 'cut', h0: 4, h1: 24 }).h === 14 && !ev({ out: 'cut', h0: 4, h1: 24 }).settled);

  // ---------- positions, bands, classes ----------
  check('positions', [0.5, 0.7, 0.95, 1.2, 1.6, 2].map((q) => st.posOf(Math.log(q))).join() === '0,1,2,3,4,5');
  check('bands', [5, 20, 349, 350, 3499, 3500].map((x) => st.bandOf(x, 350)).join() === '0,1,1,2,2,3');
  check('groups', [st.groupOf('Rings'), st.groupOf('Wands'), st.groupOf('Bucklers'), st.groupOf('unique'), st.groupOf('Life Flasks')].join() === 'jewellery,weapon,armour,unique,other');

  // ---------- a verdict of the price check as input ----------
  const items = [1, 2, 3, 4, 5, 6].map((n) => ({ id: 'i' + n, ex: 100 * n, amount: 100 * n, currency: 'exalted', hours: 3, seller: 's' + n, mods: [['+' + (100 + n) + ' to maximum Life', 1]], dps: 0, sockets: 0, corrupted: false }));
  const url = 'https://www.pathofexile.com/trade2/search/poe2/L/Q9z';
  const plan = { item: { itemClass: 'Rings' }, group: 'jewellery', category: 'accessory.ring', value: { lines: pc.listingLines([['+103 to maximum Life', 1]]), sockets: 0 } };
  const inp = st.fromVerdict(plan, { est: 300, url, rows: [{ kind: 'full', url: 'other', items: [] }, { kind: 'relaxed', url, total: 60, at: 5, items, ownId: 'mine', ownEx: 250 }] }, { ownKey: 'k' });
  check('verdict: group behind the figure, query id, adjusted asks, own listing', inp.queryId === 'Q9z' && inp.kind === 'relaxed' && inp.rows.length === 7 && inp.rows[0].adj !== inp.rows[0].ex && Math.abs(inp.rows[0].adj / 100 - 1) < 0.05 && inp.rows[6].own && inp.at === 5 && inp.a2 > 190 && inp.a2 < 210, r3(inp.rows[0].adj));
  check('verdict without listing ids: nothing to follow', st.fromVerdict(plan, { url, rows: [{ url, items: items.map((x) => Object.assign({}, x, { id: undefined })) }] }) === null);
  check('a stored group with no read time: nothing to follow', st.fromVerdict(plan, { url, rows: [{ url, items, cached: true }] }) === null && st.fromVerdict(plan, { url, rows: [{ url, items, cached: true, at: 9 }] }).at === 9);
  check('unique: asks as they are', st.fromVerdict({ item: { itemClass: 'Rings' }, unique: true }, { url, rows: [{ url, items }] }).rows[2].ex === 300 && st.fromVerdict({ item: { itemClass: 'Rings' }, unique: true }, { url, rows: [{ url, items }] }).group === 'unique');

  // A figure of the full group with a wider group beside it. The log follows the group behind the figure.
  const ring = pc.plan(['Item Class: Rings', 'Rarity: Rare', 'Test Coil', 'Ruby Ring', '--------', 'Item Level: 80', '--------', '{ Prefix Modifier "Virile" (Tier: 1) }', '+130(120-139) to maximum Life',
    '{ Prefix Modifier "Blasting" (Tier: 1) }', '40(35-40)% increased Fire Damage', '{ Suffix Modifier "of the Jaguar" (Tier: 2) }', '+30(28-30) to Dexterity'].join('\n'));
  const lst = (ex, i, tag) => ({ id: tag + i, amount: ex, currency: 'exalted', at: Date.now() - 3 * HOUR, seller: tag + i, sockets: 0, dps: 0, mods: [['+130 to maximum Life', 1], ['40% increased Fire Damage', 1], ['+30 to Dexterity', 2]] });
  const two4 = async (exact) => { let n = 0; return pc.appraise(ring, { rates: RATES, room: () => 9, market: async () => (n++ ? { id: 'qWIDE', url: 'x/WIDE', at: Date.now(), total: 60, listings: [1400, 2800, 3000, 3100, 3200, 3300].map((x, i) => lst(x, i, 'w')) } : { id: 'qFULL', url: 'x/FULL', at: Date.now(), total: exact.length, listings: exact.map((x, i) => lst(x, i, 'f')) }) }); };
  let vf = await two4([15750, 17500, 21000, 24500]);
  let in4 = st.fromVerdict(ring, vf, {});
  check('figure of the exact group beside a wider group: the exact group is followed', /^Estimated from 4 listings: about /.test(vf.head) && Math.abs(vf.est / (15750 * 0.95) - 1) < 1e-9 && in4.queryId === 'qFULL' && in4.kind === 'full' && in4.rows.length === 4 && Math.abs(in4.a2 / 17500 - 1) < 1e-9, [vf.head, in4.queryId, in4.a2].join(' | '));
  check('the price position is read against that group', st.posOf(Math.log(vf.amount.ex / in4.a2)) === st.posOf(Math.log(15750 * 0.95 / 17500)), String(vf.amount.ex / in4.a2));
  vf = await two4([]);
  in4 = st.fromVerdict(ring, vf, {});
  check('figure of the wider group: the wider group is followed', in4.queryId === 'qWIDE' && in4.rows.length === 6 && Math.abs(in4.a2 / vf.sell.second - 1) < 1e-9, [in4.a2, vf.sell.second].join());
  const base = pc.plan(['Item Class: Rings', 'Rarity: Normal', 'Ruby Ring', '--------', 'Item Level: 82'].join('\n'));
  const vb = await pc.appraise(base, { rates: RATES, market: async () => ({ id: 'qB', url: 'x/B', at: Date.now(), total: 30, listings: [10, 11, 12, 13, 14].map((x, i) => Object.assign(lst(x, i, 'b'), { mods: [] })) }) });
  in4 = st.fromVerdict(base, vb, {});
  check('a base: asks with no modifiers are followed', in4 && in4.rows.length === 5 && in4.a2 === 11, vb.head);

  // ---------- with the limiter of the price check ----------
  W = world({ now: Date.now });
  const real = pc.makeLimiter(0.7, 0);
  L = W.make({ limiter: real });
  c = W.check('q', 10); c.at = Date.now(); L.add(c);
  const f = W.read(); f.watch[0].at -= 5 * HOUR; f.watch[0].next -= 5 * HOUR; fs.writeFileSync(W.file, JSON.stringify(f));
  L = W.make({ limiter: real });
  r = await L.tick();
  check('one read through the real limiter', r.did === 'read' && r.stand === 10 && real.snapshot().kinds.fetch.own.length === 1, JSON.stringify(r));
  for (let i = 0; i < 4; i++) await real.take('fetch', 1000);
  check('five requests in four seconds: no room for a background read', (() => { const g = W.read(); g.watch[0].next = 1; g.reads = []; fs.writeFileSync(W.file, JSON.stringify(g)); return true; })() && (await W.make({ limiter: real }).tick()).did === 'limit');

  // ---------- text ----------
  const S = L.status();
  check('status line', /^On\. 1 search followed, 0 results\. Reads in the last hour: 1 of 20\.$/.test(st.statusText(S)) && st.statusText({ on: false, results: 1 }) === 'Off. 1 result.', st.statusText(S));
  check('chance at a price of a followed check', W.make().chanceAt({ group: 'jewellery', a2: 110 }, 100).pos === 2 && W.make().chanceAt({ group: 'jewellery', a2: 0 }, 100) === null);
  check('every line fits the label form of the price window', [st.chanceText(k), st.chanceText({ ready: false, n: 1, searches: 1, need: { rows: 67, searches: 22 } })].every((l) => /^([A-Z][A-Za-z ]{1,11}): (.+)$/.test(l)));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? failed + ' failed' : 'all passed');
  process.exit(failed ? 1 : 0);
  function r3(n) { return String(Math.round(n * 1000) / 1000); }
})();
