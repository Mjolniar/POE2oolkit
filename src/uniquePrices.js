'use strict';
// Unique item prices from poe.ninja: six lists, one request each. Prices are stored in Exalted Orbs.
// The request carries the league name and the list name only. A list that fails leaves the others in use.
const { gapText: gaps } = require('./currencyPrices');
const TYPES = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueJewels', 'UniqueFlasks', 'UniqueSanctumRelics'];
const LABEL = ['Unique weapons', 'Unique armour', 'Unique accessories', 'Unique jewels', 'Unique flasks', 'Unique relics'];
const label = (type) => LABEL[TYPES.indexOf(type)] || type;
const UA = require('./edition').agent;
const BASE = 'https://poe.ninja/poe2/api/economy/stash/current/item/overview';
const MOST_GAPS = 3; // lists that fail one after another. The lists after them are not asked for

// Returns { asOf, league, unit, count, lists: { '<list>': rows }, items: { '<unique name>': [{ list, base, ex, corrupted, listings }] }, missing }.
// list: the number of the list in TYPES. missing: the lists that failed. keepLists() gives them the rows of the old table.
// Throws when every list failed: the caller keeps its old table.
async function fetchAll(fetchFn, league, pauseMs) {
  const items = {}, lists = {}, missing = [];
  let count = 0, failed = 0, why = null;
  const pause = () => new Promise((r) => setTimeout(r, pauseMs == null ? 500 : pauseMs));
  const get = async (type) => {
    const res = await fetchFn(BASE + '?league=' + encodeURIComponent(league) + '&type=' + type, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(type + ': HTTP ' + res.status);
    const j = await res.json();
    const rate = j && j.core && j.core.rates && j.core.rates.exalted; // Exalted Orbs per Divine Orb; values are in Divine Orbs
    if (!(rate > 0)) throw new Error(type + ': no exchange rate');
    return { j, rate };
  };
  for (const type of TYPES) {
    let got = null;
    if (failed < MOST_GAPS) {
      try { got = await get(type); failed = 0; }
      catch (e) { why = e; failed++; await pause(); }
    }
    if (!got) { missing.push(type); continue; }
    const { j, rate } = got, before = count;
    for (const l of j.lines || []) {
      if (!l.name || !(l.primaryValue > 0)) continue;
      (items[l.name] = items[l.name] || []).push({ list: TYPES.indexOf(type), base: l.baseType || '', ex: +(l.primaryValue * rate).toFixed(2), corrupted: !!l.corrupted, listings: l.listingCount || 0 });
      count++;
    }
    lists[type] = count - before;
    await pause();
  }
  if (missing.length === TYPES.length) throw why;
  return { asOf: new Date().toISOString(), league, unit: 'Exalted Orb', count, lists, items, missing };
}

// A list of the new table with under half of its former rows keeps its old rows: poe.ninja answers with an empty list at times, and a list can
// fail. The new table is changed. Returns the names of the kept lists. An old table without list numbers counts as one list. When a list failed,
// such a table gives the rows whose name the new table does not have.
function keepLists(old, fresh) {
  if (!old || !old.items || old.league !== fresh.league) return [];
  const rows = Object.entries(old.items).flatMap(([name, l]) => (Array.isArray(l) ? l : []).map((r) => [name, r])), kept = [], failed = fresh.missing || [];
  const loose = failed.length ? rows.filter(([name, r]) => !(r.list >= 0) && !fresh.items[name]) : [];
  for (const [name, r] of loose) (fresh.items[name] = fresh.items[name] || []).push(r);
  fresh.count += loose.length;
  if (!rows.some(([, r]) => r.list >= 0)) {
    if (loose.length) return failed.map(label);
    if (fresh.count >= rows.length / 2) return [];
    Object.assign(fresh, { count: rows.length, items: old.items, lists: {} });
    return ['the unique lists'];
  }
  TYPES.forEach((type, n) => {
    const was = rows.filter(([, r]) => r.list === n);
    if (!was.length || fresh.lists[type] >= was.length / 2) { if (loose.length && failed.includes(type)) kept.push(LABEL[n]); return; }
    for (const [name, l] of Object.entries(fresh.items)) { const left = l.filter((r) => r.list !== n); if (left.length) fresh.items[name] = left; else delete fresh.items[name]; }
    for (const [name, r] of was) (fresh.items[name] = fresh.items[name] || []).push(r);
    fresh.count += was.length - (fresh.lists[type] || 0);
    fresh.lists[type] = was.length;
    kept.push(LABEL[n]);
  });
  return kept;
}

// What a new table lacks, as text for the Prices page and the fault line. kept: the answer of keepLists(). '' for a whole table.
const gapText = (fresh, kept) => gaps({ missing: (fresh.missing || []).map(label) }, kept);

module.exports = { fetchAll, keepLists, gapText, TYPES };
