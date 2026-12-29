'use strict';
// The line of the price window on the searches that are left. Loaded by the page (window.priceBudget) and by the tests (require).
//   line(b, ms) -> { text, warn }, or null when no line stands
// ms: the time since b was made. b: the figures of budgetView in main.js
//   left     searches that fit now. back: milliseconds until each further one fits
//   soon     milliseconds until the short windows of the site take the next one
//   shut     milliseconds until a refusal of the site ends, 0 with none
//   hour     searches of the program in the last hour, those of the 12-hour run too
//   per      searches one item takes. queued: checks that wait for their turn. Their searches are not free for another item
//   search   the newest card needs a search. Any other one has the line at SHOW items or fewer only
(function (root) {
  const SLOW = 2, SHOW = 5; // items
  const HOUR = 50, SITE = 60; // searches in an hour. The site refused at about 60 with their listing reads on two days
  const PACE = 10e3; // a shorter wait for the short windows is not named
  const two = (n) => String(n).padStart(2, '0');
  const clock = (ms) => { const s = Math.max(1, Math.ceil(ms / 1000)); return s >= 3600 ? Math.ceil(s / 60) + ' min' : Math.floor(s / 60) + ':' + two(s % 60); };
  const long = (ms) => { const m = Math.max(1, Math.ceil(ms / 60e3)); return m > 90 ? Math.ceil(m / 60) + ' h' : m + ' min'; };
  const count = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
  function line(b, ms) {
    if (!b) return null;
    const past = Math.max(0, ms || 0), ahead = b.back.filter((x) => x > past).map((x) => x - past), left = b.left + b.back.length - ahead.length, soon = b.soon - past;
    const items = Math.max(0, Math.floor(left / b.per - b.queued + 1e-9)), next = Math.max(soon, ahead[0] || 0);
    if (!b.search && items > SHOW) return null;
    const hour = b.hour > HOUR ? count(b.hour, 'search', 'searches') + ' in the last hour.' : '', warn = (text) => ({ text, warn: true }), also = hour && ' ' + hour;
    if (b.shut > past) return warn('The trade site pauses searches. Next one in ' + clock(Math.max(b.shut - past, next)) + '.' + also);
    if (left <= 0) return warn('No search left. Next one in ' + clock(next) + '.' + also);
    if (items <= SLOW) return warn('Slow down: ' + count(left, 'search', 'searches') + ' left' + (b.queued ? ' for ' + count(b.queued, 'waiting check') : '') + '.' + (ahead.length ? ' Next one back in ' + clock(ahead[0]) + '.' : '') + (b.queued ? '' : also));
    if (hour) return warn(hour + ' The site may pause above ' + SITE + '.');
    return { text: 'Searches left: ' + left + ', about ' + items + (b.queued ? ' more' : '') + ' items.' + (soon > PACE ? ' Next one in ' + clock(soon) + '.' : ahead.length ? ' All back in ' + long(ahead[ahead.length - 1]) + '.' : ''), warn: false };
  }
  const api = { line };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.priceBudget = api;
})(typeof window !== 'undefined' ? window : globalThis);
