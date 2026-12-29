'use strict';
// Shows the priced list of a screen scan: Runeshape rewards or Ritual offers. The main process sends it.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

window.overlay.onRune((r) => {
  const rows = r.rows || [];
  const best = rows[0];
  $('ttl').textContent = r.title || 'Runeshape rewards';
  $('box').className = 'box' + (r.tags ? ' tags' : '');
  $('steps').innerHTML = (r.steps || []).map((s) => '<li>' + esc(s) + '</li>').join('');
  $('sub').textContent = r.sub ? r.sub : r.asOf ? 'Prices of ' + r.asOf : 'Prices of an unknown day';
  const pick = r.pick || (best && !r.tags ? { say: r.take ? 'Take: ' : 'Best: ', label: best.label, price: best.price } : null);
  $('pick').innerHTML = pick ? esc(pick.say) + '<b>' + esc(pick.label) + '</b> <span class="v">' + esc(pick.price) + '</span>' : r.tags ? 'No offer seen' : '';
  $('pick').className = 'pick' + (r.take ? ' take' : '');
  $('rows').innerHTML = rows.map((x, i) =>
    '<div class="row t-' + esc(String(x.tier).replace(/\W/g, '')) + (i === 0 ? ' first' : '') + '">' +
    '<span class="n">' + (i + 1) + '</span><span class="l">' + esc(x.label) + (x.note ? ' <span class="nt">' + esc(x.note) + '</span>' : '') + '</span><span class="p">' + esc(x.price) + '</span><span class="t">' + esc(x.tag || (x.tier === '?' ? '' : x.tier)) + '</span></div>').join('');
  $('foot').textContent = 'Closes in ' + Math.round((r.ms || 25000) / 1000) + ' s. Scan again: ' + (r.key || 'Ctrl+Shift+G');
});
