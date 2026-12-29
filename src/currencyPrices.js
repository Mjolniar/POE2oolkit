'use strict';
// Stack prices from poe.ninja: currency, runes, essences, fragments, tablets and the like, in Exalted Orbs.
// The lists and the table form are those of scripts/fetch-runeshape-prices.js and scripts/build-runeshape-prices.js.
// One request per list. A request carries the league name and the list name only.
const EXCHANGE = ['Currency', 'Abyss', 'Breach', 'Delirium', 'Essences', 'Expedition', 'Fragments', 'Idols',
  'Forgemarks', 'LineageSupportGems', 'Ritual', 'Runes', 'SoulCores', 'UncutGems', 'Verisium'];
const STASH = ['PrecursorTablets', 'UniqueCharms', 'UniqueTablets'];
const BASE = 'https://poe.ninja/poe2/api/economy/';
// poe.ninja asks for a User-Agent that names the app (https://poe.ninja/docs/api, read 2026-12-24).
const UA = require('./edition').agent;
const MIN_ROWS = 300; // the table of 2026-12-23 holds 713 rows; a short answer is not used
const MOST_GAPS = 3;  // lists that fail one after another. The lists after them are not asked for
const DIVINE = [10, 20000]; // Exalted Orbs. A Divine Orb outside of it is a fault of the list
// The rates of the orbs are the Currency list. poe.ninja makes it about once an hour from the trades of the currency exchange in the game. A
// row is the rate of the pair with the most volume. For a Chaos Orb that is the pair with the Divine Orb: 482,000 Divine Orbs on 2026-12-28,
// the pair with the Exalted Orb 5,300. A seller who changes the currency gets about this rate. The gold fee and the gap between buy and
// sell offers are not in it.
// Read 2026-12-28, Chaos Orbs for a Divine Orb: 22.6 at 05:19Z, 22.2 at 07:35Z, 19.5 at 17:15Z. A Chaos Orb went from 16.3 to 17.9 Exalted
// Orbs, a Divine Orb from 370 to 350. So this list is read again after RATES_AGE, and the other lists after 12 hours.
// The trade site sorts its answers with other rates. From 07:10Z to 16:58Z they stood at 25.0 to 25.5 Chaos Orbs for a Divine Orb and 14.8 to
// 15.0 Exalted Orbs for a Chaos Orb: 672 answers, no pair of asks against it. The exchange was near them on 25 and 26 December. No value
// is made from them.
const RATES_AGE = 50 * 60e3; // milliseconds. The timer in main.js runs once an hour

// A price under 1 keeps 4 decimals: a craft can take 5,000 Verisium at 0.0193, and 0.02 would add 4% to its cost.
const row = (value, category, listings) => Object.assign({ value: Math.round(value * (value < 1 ? 1e4 : 100)) / (value < 1 ? 1e4 : 100), category }, listings > 0 ? { listings } : {});
// One list: { j, rate }. rate: Exalted Orbs per Divine Orb. The values of a list are in Divine Orbs.
async function get(fetchFn, league, kind, type) {
  const res = await fetchFn(BASE + kind + '?league=' + encodeURIComponent(league) + '&type=' + type, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(type + ': HTTP ' + res.status);
  const j = await res.json();
  const rate = j && j.core && j.core.rates && j.core.rates.exalted;
  if (!(rate > 0)) throw new Error(type + ': no exchange rate');
  return { j, rate };
}
// The rows of an EXCHANGE list: [name, value in Exalted Orbs].
function exchangeRows({ j, rate }) {
  const names = {};
  for (const it of j.items || []) names[it.id] = it.name;
  return (j.lines || []).map((line) => [names[line.id], line.primaryValue * rate]);
}

// Returns { asOf: 'YYYY-MM-DD', at: ISO time, league, unit, count, items: { '<name>': { value, category, listings } }, missing }.
// listings: the listings on the trade site behind a price of the STASH lists. The price of a tablet with fewer than 20 is not used.
// The EXCHANGE lists have the traded volume and no listing count.
// missing: the lists that failed. keepLists() gives them the rows of the old table.
// Throws when the Currency list fails, which holds the Divine Orb, or when the result is too short: the caller keeps its old table.
async function fetchAll(fetchFn, league, pauseMs) {
  const items = {}, missing = [];
  let gaps = 0;
  const put = (name, value, category, listings) => {
    if (!name || !Number.isFinite(value) || value <= 0) return;
    // The same name can sit in two lists: the higher price is kept.
    if (items[name] == null || value > items[name].value) items[name] = row(value, category, listings);
  };
  const pause = () => new Promise((r) => setTimeout(r, pauseMs == null ? 400 : pauseMs));
  // One list, or null when it failed.
  const list = async (kind, type) => {
    try { if (gaps < MOST_GAPS) { const got = await get(fetchFn, league, kind, type); gaps = 0; return got; } }
    catch (e) { if (type === 'Currency') throw e; gaps++; await pause(); }
    missing.push(type);
    return null;
  };
  for (const type of EXCHANGE) {
    const got = await list('exchange/current/overview', type);
    if (!got) continue;
    for (const [name, value] of exchangeRows(got)) put(name, value, type);
    await pause();
  }
  for (const type of STASH) {
    const got = await list('stash/current/item/overview', type);
    if (!got) continue;
    const { j, rate } = got;
    // Tablets come in Normal, Magic and Rare variants with separate prices.
    for (const line of j.lines || []) put(line.name && line.variant ? line.name + ' ' + line.variant : line.name, line.primaryValue * rate, type, line.listingCount);
    await pause();
  }
  if (items['Divine Orb'] && !items['Exalted Orb']) items['Exalted Orb'] = { value: 1, category: 'Currency' };
  const count = Object.keys(items).length;
  const divine = items['Divine Orb'] && items['Divine Orb'].value;
  if (count < MIN_ROWS) throw new Error('only ' + count + ' rows');
  if (!(divine >= DIVINE[0] && divine <= DIVINE[1])) throw new Error('Divine Orb rate out of range: ' + divine);
  const at = new Date().toISOString();
  return { asOf: at.slice(0, 10), at, league, unit: 'Exalted Orb', count, items, missing };
}

// true when the rates of a table are due for a new read. t: the table in use. now: milliseconds.
const ratesDue = (t, now) => !(now - Date.parse((t && (t.ratesAt || t.at)) || '') < RATES_AGE);
// The Currency list alone, one request. t: the table in use, with its league. Returns a new table: its Currency rows are new, the rows of the
// other lists stay, ratesAt is the time of this read, and at stays the time of the whole table. The table t is not changed.
// Throws when the list fails, has under half of its former rows, or lacks the Divine Orb or the Chaos Orb: the caller keeps its table.
async function fetchRates(fetchFn, t) {
  const rows = new Map(exchangeRows(await get(fetchFn, t.league, 'exchange/current/overview', 'Currency')).filter(([name, value]) => name && Number.isFinite(value) && value > 0));
  const divine = rows.get('Divine Orb'), was = Object.values(t.items).filter((r) => r && r.category === 'Currency').length;
  if (!(divine >= DIVINE[0] && divine <= DIVINE[1])) throw new Error('Divine Orb rate out of range: ' + divine);
  if (!rows.has('Chaos Orb')) throw new Error('Currency: no Chaos Orb');
  if (rows.size < was / 2) throw new Error('Currency: only ' + rows.size + ' of ' + was + ' rows');
  const items = Object.assign({}, t.items);
  // A name that another list has too keeps the row of that list.
  for (const [name, value] of rows) if (!items[name] || (items[name].category || 'Currency') === 'Currency') items[name] = row(value, 'Currency');
  return Object.assign({}, t, { ratesAt: new Date().toISOString(), count: Object.keys(items).length, items });
}

const nameOf = (list) => list.replace(/([a-z])([A-Z])/g, '$1 $2');
// A list of the new table with under half of its former rows keeps its old rows: poe.ninja answers with an empty list at times, and a list can
// fail. The new table is changed. Returns the names of the kept lists.
function keepLists(old, fresh) {
  if (!old || !old.items || old.league !== fresh.league) return [];
  const kept = [];
  for (const list of EXCHANGE.concat(STASH)) {
    const was = Object.entries(old.items).filter(([, r]) => r && r.category === list), now = Object.values(fresh.items).filter((r) => r.category === list).length;
    // A row that is in another list now is no lost row.
    const gone = was.filter(([name]) => !fresh.items[name]);
    if (!was.length || now >= was.length / 2 || gone.length < was.length / 2) continue;
    for (const [name, r] of gone) fresh.items[name] = r;
    kept.push(nameOf(list));
  }
  if (kept.length) fresh.count = Object.keys(fresh.items).length;
  return kept;
}

// What a new table lacks, as text for the Prices page and the fault line. kept: the answer of keepLists(). '' for a whole table.
function gapText(fresh, kept) {
  const missing = (fresh.missing || []).map(nameOf), old = missing.filter((n) => kept.includes(n)), none = missing.filter((n) => !kept.includes(n)), short = kept.filter((n) => !missing.includes(n));
  const these = (l) => (l.length > 1 ? 'these lists' : 'this list');
  return [old.length ? 'Not read this time: ' + old.join(', ') + '. The older prices of ' + these(old) + ' are kept.' : '',
    none.length ? 'Not read: ' + none.join(', ') + '. No older prices of ' + these(none) + ' are stored.' : '',
    short.length ? 'poe.ninja sent under half of ' + short.join(', ') + '. The older prices of ' + these(short) + ' are kept.' : ''].filter(Boolean).join(' ');
}

module.exports = { fetchAll, fetchRates, ratesDue, RATES_AGE, keepLists, gapText, EXCHANGE, STASH, MIN_ROWS };
