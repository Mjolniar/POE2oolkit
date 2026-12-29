'use strict';
// How many listings are gone after a day, by their place in the group of a search.
//
// An ask is an unsold offer. The trade site shows no sales. The nearest thing to a sale is a listing that a later answer of the same
// search lacks although it would stand in it: it was sold, at that ask or at a lower one after a change, taken down, or put up at a higher
// ask. The answers do not say which.
// The module reads the answers that src/listingIndex.js keeps (14 days) and the results of src/sellThrough.js. It sends no request.
//
// A case is one listing at one place in its group, from the answer in which it was seen first:
//   { id, q, grp, band, z, age, at, h0, h1, out, day, n }
//     q search   grp, band  item group and price level, see groupOf and bandOf of src/sellThrough.js   at  minute of the first answer
//     z    ln(ask / second lowest ask of that answer), one ask per seller   age  hours since the listing time then, null: not known
//     h0   hours to the last answer that shows the ask   h1  hours to the first one after it that lacks it, null: none
//     out  'stand', 'gone' or 'ask' (listed at another ask by h1)   n  listings of the search
//     day  1 or 0: gone or not in the answer nearest to 24 hours, DAY_FROM to DAY_TO hours later. null: no such answer
//   A later answer decides about an ask when it would show it (decides). The other listings of the answer say so, with the same rule for
//     an ask that is there and for one that is missing: there is a free place for it, or it is under the ninth other ask of ten places.
//     The site sorts with its own rates. Of asks in two currencies: a listing in the currency of the ask stands before that place at
//     the same amount or more, or the ask is CURRENCY under it with the app's rates. The two rates of the Chaos
//     Orb move apart: 22.6 for a Divine Orb in the app at 05:19Z on 2026-12-28 and 19.6 at 17:53Z, 25.0 to 25.5 on the site all day. On 435
//     answers and 119 asks a distance of 0.15 gave 115 wrong yes at 19.6, 0.25 none, and 0.35 none down to 17. 0.35 decides 3% fewer asks.
//     Left out: answers with a price filter, and answers at the site's limit of 10,000 listings. These miss cheaper listings.
//     An ask that new cheaper listings pushed out of the answer has no result. It is no case.
//   A listing that is back at the same ask was not gone. A listing that stands on starts a new case after AGAIN hours.
//   One listing in several searches is one case: the one with a day answer first, then the one of the largest search.
//
// Two results:
//   chance   the count "14 of 20 gone after a day" for a place: up to the second lowest ask, up to 2 times it, over that. It needs
//            SHOW_ROWS cases of SHOW_SEARCHES searches. Not all of the gone ones were sold. The counted listings stood at the first
//            answer, so the ones that sold faster are missing. For a new listing the count is no limit: in a made-up market with
//            buyers it sold in 78% where 66% of the counted ones were gone, and in 57% where 69% were gone and the prices fell.
//   dayStep  ln(day price / second lowest ask) for src/sellPrice.js, opt.shift, or undefined. It is given only when a lower ask was
//            gone sooner in searches that were left out of the fit (leftOut), and when both ends of the sale price are on one side of
//            the step in use. Upper end: every gone listing was sold. Lower end: listings at 2 times the second ask or more were
//            taken down, and the other ones are taken down as often.
//
// Model of the fit: rate of leaving a day = off + exp(a + far + b z). An answer after h hours sees the ask gone with 1 - exp(-rate x days).
// The hours after the first YOUNG hours of a listing count G times: older listings leave more slowly (ageFactor).
// Status 2026-12-28: no step. Before the re-read of the night the fit had 369 cases of 31 searches, 338 of them matched by the amount in
// prices.log. No effect of the ask was found under 2 times the second ask in left-out searches.
//   Re-read of 20 searches after 4 to 6 hours, by listing id, 107 cases: 28 gone, 10 at another ask, 69 stand. The fit had said 14.7 gone.
//   Matching by the amount misses gone listings: 14 of the 38 had an equal ask of another listing in the later answer.
//   Gone by place: 15 of 46 up to the second lowest ask, 11 of 43 up to 2 times it, 2 of 18 over that. By age: 20 of 51 under 6 hours,
//   8 of 56 older ones. Estimate from it: 74% of new asks up to the second lowest ask are gone after a day, 95% range 51 to 89%.
//   Asks younger than the gap at the first answer: 35%. Ended at the second one: 36%. All 14 changed asks of the night were lower ones.
//   In 7 made-up markets with buyers and 200 searches each the lower end was 0.66 to 0.98 times the second ask and the upper end 0.95 to
//   1.75 times. No market moved the step.
const st = require('./sellThrough');
const sellPrice = require('./sellPrice');
const li = require('./listingIndex');
const pc = require('./priceCheck');

const SITE_MAX = li.LIMITS.SITE_MAX;
const SELLERS = 4;             // sellers of the first answer, as for a day price
const LEAST = sellPrice.LEAST; // Exalted Orbs: no case under this second lowest ask
const TEN = 10;                // cheapest asks of the first answer
const LONGEST = 48;            // hours: later answers are not used
const SHORTEST = 1;            // hours: a case needs an answer this long after the first one
const DAY_FROM = 18, DAY_TO = 30; // hours: answers that stand for "after a day"
const AGAIN = 20;              // hours after which a listing that stands on starts a new case
const CURRENCY = 0.35;
const PAGE = 10;               // listings that the site gives at a time
const YOUNG = 6;               // hours
const FAR = Math.log(2);       // z from which an ask counts as far over the group
const EVEN = Math.log(1.02);   // z up to which an ask counts as one at the second lowest ask
const SHOW_ROWS = 20, SHOW_SEARCHES = 8;
const FOLDS = 5, DRAWS = 120;
const CASES_MAX = 5000;        // the newest cases are used
const PLACES = ['up to the second lowest ask', 'over the second lowest ask, up to 2 times it', 'at 2 times the second lowest ask or more'];
// Repeated searches of the 12-hour run (next): hours after the last answer.
const REPEAT_FROM = 6, REPEAT_DAY = 20, REPEAT_TO = 28;
const MIN = 60e3;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const before = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] < b[i]; }; // order by the first number that differs
const placeOf = (z) => (z <= EVEN ? 0 : z < FAR - 1e-9 ? 1 : 2);
const GROUP = {}; // trade category -> counted group
for (const c of Object.keys(pc.CLASSES)) GROUP[pc.CLASSES[c][1]] = st.groupOf(pc.CLASSES[c][0]);
GROUP['map.tablet'] = 'tablet';
const groupOfSearch = (d) => (d.r === 'unique' ? 'unique' : GROUP[d.c] || 'other');

// ---------- cases ----------
// Would an answer show this ask. r: { n, y }, y in the order of the site. k: { id, amount, currency }.
function decides(r, k, rates) {
  const others = r.y.filter((y) => y[3] !== k.id), size = r.y.length;
  if (r.n <= size && (others.length < size || r.n % PAGE)) return true; // every listing is in the answer, and one more has a place
  const last = others[size - 2];
  if (!last) return false;
  if (last[1] === k.currency) return k.amount < last[0];
  for (let i = 0; i < size - 2; i++) if (others[i][1] === k.currency && others[i][0] >= k.amount) return true;
  const a = li.toEx(k.amount, k.currency, rates), b = li.toEx(last[0], last[1], rates);
  return a != null && b != null && a < b * (1 - CURRENCY);
}
// An answer with listings, without a price filter and under the site's limit. Answers from the price log name no seller: their listing
// ids are made up, so a listing of them is in no other answer.
const usable = (r) => !r.u && r.n < SITE_MAX && r.y.some((y) => y[4]);
// The cases of one search. x: { q, grp, reads }, reads oldest first: [{ a, n, u, y }]. asksOf(read): its asks, one per seller, cheapest first
// [{ ex, amount, currency, hours, id }].
function casesOf(x, asksOf, rates) {
  const reads = x.reads.filter(usable), out = [], from = new Map(); // from: listing -> minute of its last case
  if (reads.length < 2) return out;
  const by = reads.map((r) => new Map(r.y.map((y) => [y[3], y])));
  for (let i = 0; i < reads.length - 1; i++) {
    const A = reads[i], asks = asksOf(A).slice(0, TEN);
    if (asks.length < SELLERS || !(asks[1].ex >= LEAST)) continue;
    const band = st.bandOf(asks[1].ex, rates.divine);
    for (const k of asks) {
      if (!k.id || (from.has(k.id) && A.a - from.get(k.id) < AGAIN * 60)) continue;
      // [hours, 'same' | 'edge' | 'ask' | 'miss']. edge: shown, but at the end of the answer. ask: another ask, the last kind of an entry
      const seen = []; let ended = false;
      for (let j = i + 1; j < reads.length; j++) {
        const B = reads[j], h = (B.a - A.a) / 60; if (h > LONGEST) break;
        if (ended) { if (h >= DAY_FROM && h <= DAY_TO && decides(B, k, rates)) seen.push([h, 'ask']); continue; }
        const y = by[j].get(k.id), sure = decides(B, k, rates);
        if (!y) { if (sure) seen.push([h, 'miss']); continue; }
        if (y[0] === k.amount && y[1] === k.currency) { seen.push([h, sure ? 'same' : 'edge']); continue; }
        if (sure) seen.push([h, 'ask']);
        ended = true;
      }
      const c = caseOf(seen);
      if (!c) continue;
      from.set(k.id, A.a);
      out.push(Object.assign({ id: k.id, q: x.q, grp: x.grp, band, z: Math.log(k.ex / asks[1].ex), age: k.hours == null ? null : k.hours, at: A.a, n: A.n }, c));
    }
  }
  return out;
}
// What the later answers say about one ask: { h0, h1, out, day }, or null when none of them decides.
function caseOf(seen) {
  let last = -1; seen.forEach((s, i) => { if (s[1] === 'same' || s[1] === 'edge') last = i; });
  const other = seen.find((s) => s[1] === 'ask') || null;
  const back = other ? seen.length : last; // a miss before this one was no end
  const miss = seen.find((s, i) => i > back && s[1] === 'miss');
  const same = seen.filter((s, i) => i <= last && s[1] === 'same').pop();
  const c = { h0: same ? same[0] : 0, h1: miss ? miss[0] : other ? other[0] : null, out: miss ? 'gone' : other ? 'ask' : 'stand', day: null };
  if (Math.max(c.h0, c.h1 || 0) < SHORTEST) return null;
  const near = seen.filter((s) => s[1] !== 'edge' && s[0] >= DAY_FROM && s[0] <= DAY_TO).sort((a, b) => Math.abs(a[0] - 24) - Math.abs(b[0] - 24))[0];
  if (near) c.day = miss && near[1] === 'miss' && near[0] >= miss[0] ? 1 : 0;
  return c;
}
// One case per listing and time.
function single(cases) {
  const taken = new Map(), out = [];
  for (const c of cases.slice().sort((a, b) => (b.day != null) - (a.day != null) || (b.n || 0) - (a.n || 0) || a.at - b.at)) {
    const l = taken.get(c.id) || [];
    if (l.some((at) => Math.abs(at - c.at) < AGAIN * 60)) continue;
    taken.set(c.id, l.concat([c.at])); out.push(c);
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---------- counts ----------
// { n, gone, searches, lo, hi } of the cases with a day answer. lo, hi: 95% range of the share.
function count(cases) {
  const l = cases.filter((c) => c.day != null), sizes = st.sizesOf(l), gone = l.reduce((s, c) => s + c.day, 0), [lo, hi] = st.range(l.length ? gone / l.length : 0, sizes);
  return { n: l.length, gone, searches: sizes.length, lo, hi };
}

// ---------- fit ----------
// Days in the sense of the model for a listing of this age over h hours.
const days = (age, h, G) => { const young = age == null ? 0 : clamp(YOUNG - age, 0, h); return (young + (h - young) * G) / 24; };
// The rate of listings of YOUNG hours and older over the rate of younger ones: the value of AGES that fits best with one rate for every
// ask. 1 with under 20 gone listings on one side.
const AGES = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2];
function ageFactor(cases) {
  const gone = (old) => cases.filter((c) => c.out === 'gone' && c.age != null && c.age >= YOUNG === old).length;
  if (gone(false) < 20 || gone(true) < 20) return 1;
  const known = cases.filter((c) => c.age != null), F = FORMS.flat; let best = null;
  for (const G of AGES) { const rows = known.map((c) => rowOf(c, G, F)), b = solve(rows, F, 0, null, best && best.b), v = rows.reduce((s, r) => s + logOf(r, b, 0), 0); if (!best || v > best.v) best = { G, b, v }; }
  return best.G;
}
// Kinds of the model: what the ask changes in the rate.
const FORMS = {
  flat: { of: () => [1], prior: [[0, 3]] },
  far: { of: (z) => [1, z >= FAR - 1e-9 ? 1 : 0], prior: [[0, 3], [0, 1.5]] },
  line: { of: (z) => [1, z >= FAR - 1e-9 ? 1 : 0, clamp(z, -1, FAR)], prior: [[0, 3], [0, 1.5], [-2, 1.5]] }
};
// A case as evidence: unsold for x days, then gone within d more days (d 0: not gone).
function rowOf(c, G, form) {
  const a = days(c.age, c.h0, G), b = c.h1 == null ? a : days(c.age, c.h1, G);
  return c.out === 'gone' ? { x: a, d: Math.max(1e-6, b - a), f: form.of(c.z) } : { x: (a + b) / 2, d: 0, f: form.of(c.z) };
}
const dot = (f, b) => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * b[i]; return clamp(s, -12, 5); };
const logOf = (r, b, off) => { const m = off + Math.exp(dot(r.f, b)); return -m * r.x + (r.d ? Math.log(-Math.expm1(-m * r.d) + 1e-300) : 0); };
// The weights of the form that fit the rows best, by Newton steps. w: a weight per row, 1 without it. from: weights to start with.
function solve(rows, form, off, w, from) {
  const P = form.prior, k = P.length;
  let b = from || P.map((p) => p[0]);
  const cost = (v) => { let s = 0; for (let j = 0; j < k; j++) s -= ((v[j] - P[j][0]) / P[j][1]) ** 2 / 2; for (let i = 0; i < rows.length; i++) { const u = w ? w[i] : 1; if (u) s += u * logOf(rows[i], v, off); } return s; };
  let best = cost(b);
  for (let step = 0; step < 40; step++) {
    const g = [], H = [];
    for (let j = 0; j < k; j++) { g[j] = -(b[j] - P[j][0]) / P[j][1] ** 2; H[j] = new Array(k).fill(0); H[j][j] = 1 / P[j][1] ** 2; }
    for (let i = 0; i < rows.length; i++) {
      const u = w ? w[i] : 1; if (!u) continue;
      const r = rows[i], m = Math.exp(dot(r.f, b)); let s = -m * r.x, t = m * r.x;
      if (r.d) { const e = 1 / Math.expm1((off + m) * r.d), md = m * r.d; s += md * e; t += md * md * e * (1 + e) - md * e; }
      t = Math.max(t, 1e-9);
      for (let j = 0; j < k; j++) { if (!r.f[j]) continue; g[j] += u * s * r.f[j]; for (let l = 0; l < k; l++) H[j][l] += u * t * r.f[j] * r.f[l]; }
    }
    const d = linear(H, g); let size = 1, next = null, value = best;
    for (; size > 1e-4; size /= 2) { next = b.map((v, j) => v + size * d[j]); value = cost(next); if (value > best) break; }
    if (!(value > best + 1e-9)) break;
    b = next; best = value;
  }
  return b;
}
function linear(M, v) {
  const n = v.length, A = M.map((r, i) => r.concat([v[i]]));
  for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; for (let j = i + 1; j < n; j++) { const q = A[j][i] / A[i][i]; for (let l = i; l <= n; l++) A[j][l] -= q * A[i][l]; } }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
  return x;
}
// { form, b, G }: the fit of a form.
function fit(cases, name, G) { const form = FORMS[name], g = G || ageFactor(cases); return { form: name, b: solve(cases.map((c) => rowOf(c, g, form)), form, 0), G: g }; }
// The share of new asks at z that is gone within a day.
const shareIn = (f, z) => -Math.expm1(-Math.exp(dot(FORMS[f.form].of(z), f.b)) * days(0, 24, f.G));
// z at which the share p of new asks is gone within a day. The ask has to matter by B_LEAST at least.
const B_LEAST = -0.2;
const zAt = (f, p) => (Math.log(-Math.log(1 - p) / days(0, 24, f.G)) - f.b[0]) / Math.min(B_LEAST, f.b[2]);

// ---------- test on left-out searches ----------
// Does the form `form` say more about searches that it was not fitted on than the form `base`: { n, searches, gain, lo, hi, good }.
// gain: difference of the mean log likelihood of a case. 0: none. lo, hi: 90% range over the searches. Only the cases for which
// use(z) is true are judged, every case is used in the fit.
function* leftOutRun(cases, form, base, use) {
  const names = [...new Set(cases.map((c) => c.q))].sort(), fold = new Map(names.map((q, i) => [q, i % FOLDS])), by = new Map(), G = ageFactor(cases); let n = 0;
  yield;
  for (let k = 0; k < FOLDS && names.length >= FOLDS; k++) {
    const rest = cases.filter((c) => fold.get(c.q) !== k), a = fit(rest, form, G); yield; const b = fit(rest, base, G); yield;
    for (const c of cases) if (fold.get(c.q) === k && (!use || use(c.z))) { by.set(c.q, (by.get(c.q) || 0) + logOf(rowOf(c, G, FORMS[form]), a.b, 0) - logOf(rowOf(c, G, FORMS[base]), b.b, 0)); n++; }
  }
  const v = [...by.values()], sum = v.reduce((s, x) => s + x, 0), m = v.length ? sum / v.length : 0, half = 1.645 * Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) * (v.length / Math.max(1, v.length - 1)));
  return { n, searches: v.length, gain: n ? sum / n : 0, lo: n ? (sum - half) / n : 0, hi: n ? (sum + half) / n : 0, good: n > 0 && sum - half > 0 };
}
const drain = (g) => { let r; do r = g.next(); while (!r.done); return r.value; };
const near = (z) => z < FAR - 1e-9;
const leftOut = (cases, form, base, use) => drain(leftOutRun(cases, form || 'line', base || 'far', use || near));

// ---------- day price step ----------
// { z, up, low, test, n, searches, why }. z: null when the step in use stays. up, low: [z, 90% range] of the two ends of the sale price.
// target: the wanted chance. now: ln of the step in use.
function* stepRun(cases, target, now) {
  const p = target || st.TARGET, cur = now == null ? sellPrice.SHIFT : now, l = cases.filter((c) => near(c.z)), out = { z: null, up: null, low: null, test: null, n: l.length, searches: new Set(l.map((c) => c.q)).size, target: p, why: '' };
  if (l.length < st.FIT_ROWS || out.searches < st.FIT_SEARCHES) { out.why = 'too few cases'; return out; }
  out.test = yield* leftOutRun(cases, 'line', 'far', near);
  if (!out.test.good) { out.why = 'no gain on left-out searches'; return out; }
  // Both ends from one set of cases. w: how often each case counts.
  const G = ageFactor(cases), L = FORMS.line, F = FORMS.far, all = cases.map((c) => rowOf(c, G, L)), two = cases.map((c) => rowOf(c, G, F));
  let from = []; // the weights of the full set, where the draws start
  const ends = (w) => {
    const b = solve(all, L, 0, w, from[0]), far = solve(two, F, 0, w, from[1]), off = Math.min(Math.exp(far[0] + far[1]), 0.9 * Math.exp(far[0]));
    const sale = solve(all, L, off, cases.map((c, i) => (near(c.z) ? (w ? w[i] : 1) : 0)), from[2]);
    if (!w) from = [b, far, sale];
    return [zAt({ b, G }, p), zAt({ b: sale, G }, p)];
  };
  const [up, low] = ends(null); yield;
  const names = [...new Set(cases.map((c) => c.q))], at = new Map(names.map((q, i) => [q, i])), U = [], W = []; let seed = 7;
  const draw = () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; // the same draws each time
  for (let i = 0; i < DRAWS; i++) { const m = new Array(names.length).fill(0); for (let k = 0; k < names.length; k++) m[Math.floor(draw() * names.length)]++; const e = ends(cases.map((c) => m[at.get(c.q)])); U.push(e[0]); W.push(e[1]); yield; }
  const part = (a) => { a.sort((x, y) => x - y); return [a[Math.floor(DRAWS * 0.05)], a[Math.ceil(DRAWS * 0.95) - 1]]; };
  out.up = [up, ...part(U)]; out.low = [low, ...part(W)];
  const zs = l.map((c) => c.z).sort((a, b) => a - b), lo = Math.max(sellPrice.SHIFT_MIN, zs[Math.floor(zs.length * 0.05)]), hi = Math.min(sellPrice.SHIFT_MAX, zs[Math.floor(zs.length * 0.95)]);
  if (out.low[1] > cur) out.z = clamp(low, cur, Math.max(cur, hi)); // even the lower end is over the step
  else if (out.up[2] < cur) out.z = clamp(up, Math.min(cur, lo), cur); // even the upper end is under it
  else out.why = 'the step in use is between the two ends';
  if (out.z === cur) out.z = null;
  return out;
}
const stepOf = (cases, target, now) => drain(stepRun(cases, target, now));

// ---------- the module of the app ----------
// o: {
//   index    src/listingIndex.js: readings, asks, bodyOf
//   rates    () -> Exalted Orbs for one of each currency
//   more     () -> further cases, src/sellThrough.js cases()
//   target   the wanted chance that a listing at the day price is gone within a day (st.TARGET)
//   now, log () -> milliseconds; (text) -> a line for the program log
// }
// The table is made by refresh() in short parts, or by build() at once. Until then every call has no result.
function makeGoneRate(o) {
  const now = o.now || Date.now, rates = () => { try { return Object.assign({ exalted: 1 }, o.rates ? o.rates() : null); } catch (_) { return { exalted: 1 }; } };
  const log = (t) => { try { if (o.log) o.log('gone rate: ' + t); } catch (_) { /* log only */ } };
  let T = null, running = null;
  function* tableRun() {
    const R = rates(), all = []; let n = 0;
    for (const x of o.index.readings()) {
      if (++n % 40 === 0) yield;
      if (x.reads.length > 1) all.push(...casesOf({ q: x.d.def, grp: groupOfSearch(x.d), reads: x.reads }, o.index.asks, R));
    }
    if (o.more) try { all.push(...o.more()); } catch (e) { log('the results of the sell-through log were not read: ' + ((e && e.message) || e)); }
    yield;
    const cases = single(all).slice(-CASES_MAX), parts = new Map([['all', cases]]), t = { at: now(), cases: cases.length, days: cases.filter((c) => c.day != null).length, searches: new Set(cases.map((c) => c.q)).size, counts: {}, steps: {} };
    const into = (k, c) => { if (!parts.has(k)) parts.set(k, []); parts.get(k).push(c); };
    for (const c of cases) { into(c.grp, c); into(c.grp + '|' + c.band, c); }
    for (const [k, l] of parts) { t.counts[k] = PLACES.map((_, p) => count(l.filter((c) => placeOf(c.z) === p))); yield; }
    t.place = cases.length ? yield* leftOutRun(cases, 'far', 'flat', null) : null; // does the place matter at all, for the log
    for (const [k, l] of parts) t.steps[k] = yield* stepRun(l, o.target);
    return t;
  }
  function done(t) { T = t; log(statusText(t)); return t; }
  const build = () => done(drain(tableRun()));
  // In parts of 15 milliseconds. busy(): true while it has to wait. Resolves to the table, or to null after a fault.
  function refresh(busy) {
    if (!running) running = new Promise((ok, no) => {
      const g = tableRun(), part = () => {
        try {
          if (busy && busy()) { setTimeout(part, 2000); return; }
          const end = Date.now() + 15; let r; do r = g.next(); while (!r.done && Date.now() < end);
          if (r.done) ok(done(r.value)); else setTimeout(part, 15);
        } catch (e) { no(e); }
      };
      part();
    }).catch((e) => { log('not made: ' + ((e && e.message) || e)); return null; }).then((r) => { running = null; return r; });
    return running;
  }
  const levels = (grp, band) => [['cell', grp + '|' + band], ['group', grp], ['all', 'all']];
  // The listings at the place of an ask that were gone after a day, or null with too few cases at every level.
  // cls: item class or group, 'unique' for a unique. second: the second lowest ask, ex: the ask, in Exalted Orbs.
  // { gone, n, p, lo, hi, searches, from: 'cell' | 'group' | 'all', group, band, place }
  function chance(cls, second, ex) {
    if (!T || !(second >= LEAST) || !(ex > 0)) return null;
    const group = st.groupOf(cls), band = st.bandOf(second, rates().divine), place = placeOf(Math.log(ex / second));
    for (const [from, k] of levels(group, band)) { const c = T.counts[k] && T.counts[k][place]; if (c && c.n >= SHOW_ROWS && c.searches >= SHOW_SEARCHES) return Object.assign({ p: c.gone / c.n, from, group, band, place }, c); }
    return null;
  }
  const line = (cls, second, ex) => goneText(chance(cls, second, ex));
  // opt.shift of src/sellPrice.js for an item class: (second lowest ask) -> ln(day price / second lowest ask), or undefined. The first
  // level with a gain on left-out searches decides, also when its result is the step in use.
  function dayStep(cls) {
    return (second) => {
      if (!T || !(second >= LEAST)) return undefined;
      for (const [, k] of levels(st.groupOf(cls), st.bandOf(second, rates().divine))) { const s = T.steps[k]; if (s && s.up) return s.z == null ? undefined : s.z; }
      return undefined;
    };
  }
  // The search that the 12-hour run reads again, { name, def, body, at, hours } or null. It has 4 sellers or more, a second lowest ask
  // of LEAST or more and fewer than 10,000 listings. First: an answer REPEAT_DAY to REPEAT_TO hours old without a second reading
  // after a day. Then: a search read once, REPEAT_FROM hours ago or longer. Of these the kind of item with the fewest cases first, then
  // the search with the fewest answers.
  // skip(def): true for a search that is read again anyway.
  function next(skip) {
    const t = now() / MIN, R = rates(); let best = null;
    for (const { d, reads } of o.index.readings()) {
      if (d.un || !st.GROUP_NAMES[groupOfSearch(d)]) continue;
      const l = reads.filter(usable), last = l[l.length - 1]; if (!last || t - last.a < REPEAT_FROM * 60) continue;
      let first = null, day = false;
      for (const r of l) {
        const h = (t - r.a) / 60; if (h > REPEAT_TO) continue;
        if (h >= REPEAT_DAY && !l.some((b) => b.a - r.a >= DAY_FROM * 60 && b.a - r.a <= DAY_TO * 60)) { first = r; day = true; break; }
        if (l.length === 1 && h >= REPEAT_FROM) first = r;
      }
      if (!first) continue;
      const asks = o.index.asks(first); if (asks.length < SELLERS || !(asks[1].ex >= LEAST)) continue;
      const c = T && T.counts[groupOfSearch(d) + '|' + st.bandOf(asks[1].ex, R.divine)], rank = [day ? 0 : 1, c ? c[0].n : 0, l.length, -Math.min(asks.length, 8), first.a];
      if ((best && !before(rank, best.rank)) || (skip && skip(d.def))) continue;
      const body = o.index.bodyOf(d); if (body) best = { rank, name: li.defText(d), def: d.def, body, at: first.a * MIN, hours: (t - first.a) / 60 };
    }
    return best;
  }
  return { refresh, build, chance, line, dayStep, next, table: () => T };
}

// ---------- texts ----------
// "Listings up to the second lowest ask: 14 of 20 gone after a day, 95% range 45 to 86% (armour, 9 searches). Gone: sold, taken down or
// raised out of the ten cheapest."
function goneText(c) {
  if (!c) return '';
  const of = c.from === 'all' ? 'every item type' : (st.GROUP_NAMES[c.group] || c.group) + (c.from === 'cell' ? ', ' + st.BAND_NAMES[c.band] : '');
  return 'Listings ' + PLACES[c.place] + ': ' + c.gone + ' of ' + c.n + ' gone after a day, 95% range ' + Math.round(c.lo * 100) + ' to ' + Math.round(c.hi * 100) + '% (' + of + ', ' + c.searches + ' searches). Gone: sold, taken down or raised out of the ten cheapest.';
}
function statusText(t) {
  const s = t.steps.all || {}, a = t.counts.all || [];
  return t.cases + ' cases from ' + t.searches + ' searches, ' + t.days + ' with an answer after a day. Gone after a day: ' + a.map((c, i) => PLACES[i] + ' ' + c.gone + ' of ' + c.n).join(', ') + '. Day price step: ' + (s.z != null ? Math.exp(s.z).toFixed(2) + ' times the second lowest ask.' : 'not changed, ' + s.why + '.');
}

module.exports = {
  makeGoneRate, casesOf, caseOf, single, decides, count, ageFactor, fit, shareIn, zAt, leftOut, stepOf, placeOf, goneText, statusText,
  PLACES, SHOW_ROWS, SHOW_SEARCHES, DAY_FROM, DAY_TO, REPEAT_FROM, REPEAT_DAY, REPEAT_TO
};
