'use strict';
// A small DOM for page tests in node: HTML parser, selectors, events that bubble, focus, form values. No layout: every
// element has the same size.
//   makeDoc(html) -> document          loadPage(file, { overlay, globals }) -> { doc, win, context, errors, fire, key, type }
//   visText(el) -> the text a reader sees: hidden parts and closed lists are left out
//   parseSelector(text), matches(el, text)
// Selectors: tag, #id, .class, [attr], [attr="x"], :not(), :first-child, :last-child, :root and the joins ' ', '>', '+', '~'.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const VOID = new Set(['meta', 'link', 'input', 'br', 'img', 'hr']);
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const dash = (k) => 'data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const camel = (k) => k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class Text {
  constructor(data) { this.nodeType = 3; this.data = data; this.parentNode = null; }
  get textContent() { return this.data; }
}
class El {
  constructor(tag, doc) {
    this.nodeType = 1; this.tag = tag; this.tagName = tag.toUpperCase(); this.doc = doc; this.attrs = {}; this.childNodes = []; this.parentNode = null; this.on = {}; this.scrollTop = 0; this.style = {};
    const own = this;
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' ? own.attrs[dash(k)] : undefined),
      set: (_, k, v) => { own.attrs[dash(k)] = String(v); return true; },
      has: (_, k) => dash(String(k)) in own.attrs,
      ownKeys: () => Object.keys(own.attrs).filter((k) => k.startsWith('data-')).map(camel),
      getOwnPropertyDescriptor: (_, k) => (dash(String(k)) in own.attrs ? { value: own.attrs[dash(k)], enumerable: true, configurable: true, writable: true } : undefined)
    });
    const list = () => (own.attrs.class || '').split(/\s+/).filter(Boolean), write = (l) => { own.attrs.class = [...new Set(l)].join(' '); };
    this.classList = {
      contains: (c) => list().includes(c), add: (...c) => write(list().concat(c)), remove: (...c) => write(list().filter((x) => !c.includes(x))),
      toggle: (c, on) => { const v = on === undefined ? !list().includes(c) : !!on; if (v) write(list().concat(c)); else write(list().filter((x) => x !== c)); return v; }
    };
  }
  get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; }
  get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = v; }
  get title() { return this.attrs.title || ''; } set title(v) { this.attrs.title = v; }
  get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get inert() { return 'inert' in this.attrs; } set inert(v) { if (v) this.attrs.inert = ''; else delete this.attrs.inert; }
  get disabled() { return 'disabled' in this.attrs; }
  get open() { return 'open' in this.attrs; } set open(v) { if (v) this.attrs.open = ''; else delete this.attrs.open; }
  get defaultValue() { return this.attrs.value || ''; }
  get options() { return this.querySelectorAll('option'); }
  get value() {
    if (this.typed !== undefined) return this.typed;
    if (this.tag === 'select') { const o = this.options.find((x) => 'selected' in x.attrs) || this.options[0]; return o ? o.value : ''; }
    return this.tag === 'option' && this.attrs.value === undefined ? this.textContent : this.attrs.value || '';
  }
  set value(v) { this.typed = String(v); }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get parentElement() { return this.parentNode; }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === this.doc; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(n) { if (n.parentNode) n.remove(); n.parentNode = this; this.childNodes.push(n); return n; }
  remove() { if (this.parentNode) { this.parentNode.childNodes = this.parentNode.childNodes.filter((x) => x !== this); this.parentNode = null; } }
  clear() { for (const n of this.childNodes) n.parentNode = null; this.childNodes = []; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.clear(); if (v !== '') { const t = new Text(String(v)); t.parentNode = this; this.childNodes.push(t); } }
  get innerHTML() { return this.html || ''; }
  set innerHTML(h) { this.html = String(h); this.clear(); this.doc.writes = (this.doc.writes || 0) + 1; parse(this.html, this, this.doc); if (this.doc.activeElement && !this.doc.contains(this.doc.activeElement)) this.doc.activeElement = this.doc.body; }
  addEventListener(type, fn) { (this.on[type] = this.on[type] || []).push(fn); }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  all() { const out = [], walk = (e) => { for (const c of e.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(s) { return this.all().filter((e) => matches(e, s)); }
  querySelector(s) { return this.all().find((e) => matches(e, s)) || null; }
  matches(s) { return matches(this, s); }
  closest(s) { for (let e = this; e && e.nodeType === 1; e = e.parentNode) if (matches(e, s)) return e; return null; }
  focus() { this.doc.activeElement = this; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }; }
  getContext() { return this.ctx = this.ctx || new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : /Gradient|Pattern/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } }); }
  get offsetHeight() { return 44; } get clientWidth() { return 800; } get clientHeight() { return 600; }
}

function parse(html, root, doc) {
  const re = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|([^<]+)|</g;
  let cur = root, m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { const t = new Text(decode(m[4])); t.parentNode = cur; cur.childNodes.push(t); continue; }
    if (m[1]) { let e = cur; while (e !== root && e.tag !== m[1].toLowerCase()) e = e.parentNode; if (e !== root) cur = e.parentNode; else doc.stray = (doc.stray || []).concat(m[0]); continue; }
    if (!m[2]) continue;
    const e = new El(m[2].toLowerCase(), doc);
    for (const a of (m[3] || '').matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) e.attrs[a[1]] = decode(a[2] ?? a[3] ?? a[4] ?? '');
    e.parentNode = cur;
    cur.childNodes.push(e);
    if (VOID.has(e.tag)) continue;
    cur = e;
    if (e.tag === 'script' || e.tag === 'style') { const i = html.indexOf('</' + e.tag, re.lastIndex); re.lastIndex = i < 0 ? html.length : i; }
  }
  if (cur !== root) doc.stray = (doc.stray || []).concat('<' + cur.tag + '> open');
}

// ---------- selectors ----------
function splitTop(s, ch) {
  const out = [];
  let deep = 0, part = '';
  for (const c of s) { if (c === '(' || c === '[') deep++; if (c === ')' || c === ']') deep--; if (c === ch && !deep) { out.push(part); part = ''; } else part += c; }
  out.push(part);
  return out;
}
function simple(s) {
  const o = { tag: null, id: [], cls: [], attr: [], not: [], pseudo: [], element: '' };
  let r = s, m;
  while (r) {
    if ((m = /^::([\w-]+)/.exec(r))) o.element = m[1];
    else if ((m = /^:not\(((?:[^()]|\([^()]*\))*)\)/.exec(r))) o.not.push(m[1]);
    else if ((m = /^:nth-child\((\d+)\)/.exec(r))) o.pseudo.push(Number(m[1]));
    else if ((m = /^:([\w-]+)/.exec(r))) o.pseudo.push(m[1]);
    else if ((m = /^#([\w-]+)/.exec(r))) o.id.push(m[1]);
    else if ((m = /^\.([\w-]+)/.exec(r))) o.cls.push(m[1]);
    else if ((m = /^\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]/.exec(r))) o.attr.push([m[1], m[2]]);
    else if ((m = /^(\*|[\w-]+)/.exec(r))) o.tag = m[1] === '*' ? null : m[1].toLowerCase();
    else throw new Error('selector ' + s);
    r = r.slice(m[0].length);
  }
  return o;
}
const cache = new Map();
function parseSelector(s) {
  if (!cache.has(s)) cache.set(s, splitTop(s, ',').map((p) => p.trim().replace(/\s*([>+~])\s*/g, ' $1 ').split(/\s+/).filter(Boolean).map((x) => (/^[>+~]$/.test(x) ? x : simple(x)))));
  return cache.get(s);
}
function fits(e, c) {
  if (c.element || (c.tag && c.tag !== e.tag)) return false;
  if (c.id.some((i) => e.attrs.id !== i) || c.cls.some((k) => !e.classList.contains(k))) return false;
  if (c.attr.some(([k, v]) => !(k in e.attrs) || (v !== undefined && e.attrs[k] !== v)) || c.not.some((n) => matches(e, n))) return false;
  return c.pseudo.every((p) => {
    const near = e.parentNode ? e.parentNode.children : [];
    return typeof p === 'number' ? near[p - 1] === e : p === 'root' ? e.tag === 'html' : p === 'first-child' ? near[0] === e : p === 'last-child' ? near[near.length - 1] === e : p === 'disabled' ? e.disabled : false;
  });
}
function chain(e, t, i) {
  if (!fits(e, t[i])) return false;
  if (i === 0) return true;
  const join = t[i - 1], up = e.parentNode && e.parentNode.nodeType === 1 ? e.parentNode : null;
  if (join === '>') return !!up && chain(up, t, i - 2);
  if (join === '+' || join === '~') { const near = up ? up.children : [], n = near.indexOf(e); return join === '+' ? n > 0 && chain(near[n - 1], t, i - 2) : near.slice(0, n).some((x) => chain(x, t, i - 2)); }
  for (let a = up; a; a = a.parentNode && a.parentNode.nodeType === 1 ? a.parentNode : null) if (chain(a, t, i - 1)) return true;
  return false;
}
function matches(e, s) { return parseSelector(s).some((t) => chain(e, t, t.length - 1)); }

// ---------- page ----------
function makeDoc(html) {
  const doc = new El('#document', null);
  doc.doc = doc;
  parse(html, doc, doc);
  doc.nodeType = 9;
  doc.documentElement = doc.children.find((c) => c.tag === 'html');
  doc.body = doc.documentElement.children.find((c) => c.tag === 'body');
  doc.getElementById = (id) => doc.all().find((e) => e.attrs.id === id) || null;
  doc.createElement = (t) => new El(t, doc);
  doc.activeElement = doc.body;
  return doc;
}
// Loads a page file with its scripts. overlay: the stand-in for window.overlay.
function loadPage(file, o) {
  const doc = makeDoc(fs.readFileSync(file, 'utf8')), dir = path.dirname(file), errors = [];
  const win = Object.assign({ document: doc, overlay: o.overlay, URLSearchParams, location: { search: '', hash: '' }, devicePixelRatio: 1, setInterval: () => 0, clearInterval() {}, setTimeout, clearTimeout, requestAnimationFrame: (f) => { f(0); return 1; }, addEventListener() {}, ResizeObserver: class { observe() {} },
    console: { log() {}, warn() {}, error: (e) => errors.push((e && e.stack) || String(e)) } }, o.globals);
  win.window = win;
  const context = vm.createContext(win);
  for (const s of doc.querySelectorAll('script')) if (s.attrs.src) vm.runInContext(fs.readFileSync(path.join(dir, s.attrs.src), 'utf8'), context, { filename: s.attrs.src });
  // An event at an element that goes up to the document. Returns true when a handler prevented the default.
  function fire(el, type, more) {
    const e = Object.assign({ type, target: el, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } }, more);
    for (let x = el; x && !e.stopped; x = x.parentNode) for (const f of x.on[type] || []) f(e);
    return e.defaultPrevented;
  }
  return { doc, win, context, errors, fire, key: (key, more) => fire(doc.activeElement || doc.body, 'keydown', Object.assign({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, more)), type: (el, v, as) => { el.value = v; return fire(el, as || 'input'); } };
}

const BLOCK = /^(?:div|section|main|header|nav|li|h1|h2|h3|p|button|ul|ol|tr|td|th|summary|details|dt|dd|pre|label|table)$/;
function visText(e) {
  if (e.nodeType === 3) return e.data;
  if (e.hidden || ['script', 'style', 'canvas'].includes(e.tag)) return '';
  if (e.tag === 'select') { const o = e.options.find((x) => 'selected' in x.attrs) || e.options[0]; return ' ' + (o ? o.textContent : '') + ' '; }
  if (e.tag === 'input') return ' ' + (e.value || e.attrs.placeholder || '') + ' ';
  const kids = e.tag === 'details' && !e.open ? e.childNodes.filter((c) => c.tag === 'summary') : e.childNodes;
  const t = kids.map(visText).join('');
  return BLOCK.test(e.tag) ? '\n' + t + '\n' : t + (e.tag === 'span' || e.tag === 'b' ? ' ' : '');
}
const clean = (t) => t.replace(/[ \t]+/g, ' ').replace(/ (?=[,.])/g, '').replace(/\s*\n\s*/g, '\n').trim();

module.exports = { makeDoc, loadPage, visText: (e) => clean(visText(e)), parseSelector, matches, splitTop, El };
