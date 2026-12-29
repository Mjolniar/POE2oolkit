'use strict';
// Draws a skill tree on a canvas, and handles pan, zoom, pointer and keys on it. Used by the tree window (trees.js).
// The Build page can use it with the same calls: scene, setStates, attach. fromData reads window.POE2_TREE (data/tree.js).
//
// Units: tree units of the official export, y grows downward. view: { x, y, s }, screen = tree unit * s + x or y.
// Tree: { key, nodes, edges, masteries?, rows? } as src/treeMaps.js returns it.
//   edge: { a, b } a straight link. { a, b, r, w, x?, y? } an arc of radius r. w 1: clockwise from a to b on screen.
//   x, y: the centre of the arc. Without them the centre is computed from both ends, the radius and the direction.
// Art: data/tree-art.json. One pixel of a sheet is art.unit (2) tree units. Without images the nodes are drawn as shapes.
// art.atlas: the images of the atlas trees, the Genesis Tree and the Atlas Masters. n.ic of their nodes is a number in art.atlas.icons.
const TreeDraw = (() => {
  const FAR = 2.4; // frames narrower than this many device pixels are drawn as dots
  // Outer radius of a node in tree units. Passive and ascendancy values are measured on the frame images.
  const RAD = { small: 50, attribute: 50, notable: 74, keystone: 108, jewel: 66, choice: 74, start: 45, option: 100 };
  const ASC_RAD = { small: 56, notable: 82, start: 45 };
  const OPTION_W = 270; // half width of an Atlas Master option without images
  const ROW_X = 60 - OPTION_W, ROW_W = 44; // the row labels of a board: tree units from the x of the row to the end of the label, and pixels for its text
  // With images, in tree units: [outer radius of the frame, side of the icon]. The sizes of the atlas sheets: 51, 76 and 109 pixel frames, 34, 49 and 69 pixel icons.
  const PIC = { small: [51, 68], notable: [76, 98], keystone: [109, 138], slot: [109, 138] };
  const SLOT = 41; // half the side of the hole in a Womb slot. No link is seen through it
  // The look of an icon that is not taken. The atlas sheet has the taken icons only. The numbers are fitted to skills.webp and skills-disabled.webp.
  const DIM = 'saturate(0.55) brightness(0.75)';
  const RING = 1500; // the centre circle of the passive tree
  // The place of the class picture on the background sheet, or nothing when there is none to draw.
  const faceOf = (sc, img) => (sc.centre && img && img['background-duelist'] && sc.art && sc.art.background && sc.art.background[CLASS_PIC[sc.cls]]) || null;
  const ASC_R = 1332; // the ascendancy start node is this far from the centre, on the side of the class start
  // The pictures on the background sheet, by class or ascendancy. The sheet holds the Duelist only. Other names get the ring without a picture.
  const CLASS_PIC = { Duelist: 'Class0', 'Master at Arms': 'Class1', Knight: 'Class2' };
  // The icons of an attribute node with a chosen attribute (n.at: s, d or i), as rects of skills.webp. Without n.at: the icon of the open choice.
  const ATTR_PIC = { s: [510, 204, 34, 34], d: [408, 204, 34, 34], i: [442, 204, 34, 34] };
  // Notables of an ascendancy with a choice of options have a frame of their own (AscendancyFrameMultichoice), as rects of frame.webp.
  const MULTI = new Set(['34566', '16433']), MULTI_PIC = { no: [0, 213, 103, 102], can: [103, 213, 103, 102], taken: [206, 213, 103, 102] }, MULTI_R = 86;
  // Nodes the export marks with hideConnection: options of an ascendancy node. The game draws no link to them.
  const HIDE = new Set(['110', '8525', '9997', '13772', '16276', '20195', '22908', '25438', '49340', '60913', '61039', '64962', '8478', '13437', '18262', '18378', '32805', '46444', '49122']);
  const MOST = 1; // the largest zoom, screen pixels for one tree unit. The images hold one pixel for two units
  const HIT = 12; // pixels around a node that count as the node: a target of 24 pixels

  // Link colours are sampled from line.webp. Marks: green next, teal planned, violet search, orange not in the guide, red refund.
  const C = {
    bg: '#0c0a14', text: '#d9dde3', dim: '#a0a9b5', halo: 'rgba(12,10,20,.92)',
    link: '#5a5245', linkCore: '#211c11', can: '#756330', canCore: '#291c05', glow: 'rgba(155,118,55,.38)', gold: '#cca464', goldCore: '#fffcdc',
    node: '#1c1a24', nodeLine: '#857b66', canLine: '#b88f4c', taken: '#c8963e', takenLine: '#ffe9b0',
    next: '#7ddc8a', plan: '#41c8b8', planFill: '#14322f', nextFill: '#17351d', off: '#ff9d42', refund: '#f27461', hit: '#b79cff', white: '#ffffff', ink: '#0c0a14'
  };
  const MARK = { next: C.next, planned: C.plan, later: C.plan, blocked: C.refund, alt: C.plan, off: C.off, refund: C.refund };
  const FRAME = { small: 'small', attribute: 'small', notable: 'notable', keystone: 'keystone', jewel: 'jewel' };
  const FONT = '"Segoe UI", system-ui, Arial, sans-serif';

  // ---------- geometry ----------
  // Centre of the shorter arc from a to b with radius r.
  function arcCentre(a, b, r, w) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, h = Math.sqrt(Math.max(0, r * r - d * d / 4)) * (w ? 1 : -1);
    return { x: (a.x + b.x) / 2 - h * dy / d, y: (a.y + b.y) / 2 + h * dx / d };
  }
  // Adds one link to the current path. l: { a, b, arc? } with positions; arc: { x, y, r, from, to, ccw }.
  function linkPath(ctx, l) {
    ctx.moveTo(l.a.x, l.a.y);
    if (l.arc) ctx.arc(l.arc.x, l.arc.y, l.arc.r, l.arc.from, l.arc.to, l.arc.ccw); else ctx.lineTo(l.b.x, l.b.y);
  }
  // Moves the ascendancy tree to its place in the game window: inside the centre circle, next to the class start.
  function ascPlace(classStart, ascStart) {
    const step = Math.PI / 6, a = Math.round(Math.atan2(classStart.y, classStart.x) / step) * step;
    return { dx: ASC_R * Math.cos(a) - ascStart.x, dy: ASC_R * Math.sin(a) - ascStart.y, angle: a };
  }

  // ---------- scene ----------
  // trees: the trees of one picture. The ascendancy tree is drawn inside the passive tree.
  // o: { art (art data or null), cls (ascendancy or class name for the centre picture) }
  function scene(trees, o) {
    const usable = o && o.art && (o.art.ok || (o.art.atlas && o.art.atlas.ok));
    const sc = { nodes: [], links: [], pics: [], rows: [], backs: [], byId: new Map(), adj: new Map(), art: usable ? o.art : null, cls: (o && o.cls) || '', centre: null, trees };
    const passive = trees.find((t) => t.key === 'passive'), start = passive && passive.nodes.find((n) => n.k === 'start' && n.t);
    if (start) sc.centre = { angle: ascPlace(start, start).angle };
    for (const t of trees) {
      const asc = t.key === 'ascendancy', own = asc && t.nodes.find((n) => n.k === 'start');
      const at = own && start ? ascPlace(start, own) : { dx: 0, dy: 0 };
      const mine = new Map();
      for (const n of t.nodes) {
        const v = { id: n.id, n, key: t.key, asc, x: n.x + at.dx, y: n.y + at.dy, r: asc && MULTI.has(n.id) ? MULTI_R : (asc && ASC_RAD[n.k]) || RAD[n.k] || 50, t: false, st: '', near: false };
        if (n.k === 'option') v.hw = OPTION_W;
        v.shape = [v.r, v.hw];
        sc.nodes.push(v); mine.set(n.id, v); sc.byId.set(n.id, v); sc.adj.set(n.id, []);
      }
      for (const e of t.edges || []) {
        const a = mine.get(String(e.a)), b = mine.get(String(e.b));
        if (!a || !b) continue;
        const l = { a, b, st: '', arc: null, start: t.key === 'passive' && (a.n.k === 'start' || b.n.k === 'start'), hide: asc && (HIDE.has(a.id) || HIDE.has(b.id)) };
        let out = 0;
        if (e.r) {
          const c = e.x === undefined ? arcCentre(a, b, e.r, e.w) : { x: e.x + at.dx, y: e.y + at.dy };
          l.arc = { x: c.x, y: c.y, r: e.r, from: Math.atan2(a.y - c.y, a.x - c.x), to: Math.atan2(b.y - c.y, b.x - c.x), ccw: !e.w };
          out = e.r - Math.sqrt(Math.max(0, e.r * e.r - ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) / 4)) + 20;
        }
        l.box = [Math.min(a.x, b.x) - out, Math.min(a.y, b.y) - out, Math.max(a.x, b.x) + out, Math.max(a.y, b.y) + out];
        sc.links.push(l); sc.adj.get(a.id).push(b); sc.adj.get(b.id).push(a);
      }
      // A notable or socket without a link: no point can take it. The export marks these nodes for anointments and items.
      if (t.key === 'passive') for (const v of mine.values()) v.lone = !sc.adj.get(v.id).length && (v.n.k === 'notable' || v.n.k === 'jewel');
      const more = sc.art && sc.art.atlas && sc.art.atlas.ok && sc.art.atlas.trees[t.key], root = more && [...mine.values()].find((v) => v.n.k === 'start');
      if (root) { root.start = more.start; sc.backs.push({ sheet: more.bg[0], x: root.x + more.bg[1], y: root.y + more.bg[2] }); }
      for (const m of t.masteries || []) sc.pics.push({ x: m.x, y: m.y, ic: m.ic, on: !!m.on, n: m.n });
      for (const r of t.rows || []) sc.rows.push(r);
    }
    setStates(sc);
    return sc;
  }
  const stateOf = (n, t) => (t ? (n.rf ? 'refund' : n.st === 'off' ? 'off' : 'taken')
    : n.p ? (n.st === 'next' || n.st === 'later' || n.st === 'blocked' ? n.st : 'planned') : n.a ? 'alt' : '');
  // Sets the state of every node and link. isTaken: (tree node, tree key) -> true or false.
  function setStates(sc, isTaken) {
    for (const v of sc.nodes) { v.t = isTaken ? !!isTaken(v.n, v.key) : !!v.n.t; v.st = stateOf(v.n, v.t); }
    for (const v of sc.nodes) v.near = !v.t && sc.adj.get(v.id).some((b) => b.t);
    for (const l of sc.links) {
      const { a, b } = l;
      l.st = a.t && b.t ? 'taken' : (a.t || a.n.p) && (b.t || b.n.p) ? 'plan' : a.t || b.t ? 'can' : '';
    }
    sc.labels = null;
  }
  // A node that needs other nodes first (n.nd), while one of them is not taken.
  const locked = (sc, v) => !v.t && (v.n.nd || []).some((id) => !(sc.byId.get(id) || {}).t);
  // The shortest way from the taken nodes to a node: { ids, cost } or null. ids are the nodes to take, in order. A locked node has no way.
  function pathTo(sc, id) {
    const goal = sc.byId.get(id);
    if (!goal || goal.t || goal.n.k === 'start' || goal.n.k === 'option' || locked(sc, goal)) return null;
    const from = new Map(), q = [];
    for (const v of sc.nodes) if (v.t && v.key === goal.key) { from.set(v.id, null); q.push(v); }
    for (let i = 0; i < q.length; i++) {
      if (q[i] === goal) break;
      for (const b of sc.adj.get(q[i].id)) if (!from.has(b.id) && b.n.k !== 'start' && !locked(sc, b)) { from.set(b.id, q[i]); q.push(b); }
    }
    if (!from.has(id)) return null;
    const ids = [];
    for (let v = goal; v && !v.t; v = from.get(v.id)) ids.unshift(v.id);
    return { ids, cost: ids.filter((x) => !sc.byId.get(x).n.z).length };
  }

  // The sizes of the nodes with the images of art.atlas (on) or as shapes. An Atlas Master option is a box as a shape and a keystone with images.
  function dress(sc, on) {
    if (!!sc.dressed === on) return;
    sc.dressed = on; sc.labels = null;
    for (const v of sc.nodes) {
      const row = on && v.key !== 'passive' && !v.asc && sc.art.atlas.icons[v.n.ic];
      [v.r, v.hw] = row ? [PIC[row[0]][0], undefined] : v.shape;
    }
  }

  // ---------- view ----------
  // The view that shows a list of nodes in w x h pixels. rows: the row labels of the scene. The labels beside the nodes of the list are in the view too.
  function fitView(list, w, h, pad, most, rows) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of list) { const e = v.hw || v.r; x0 = Math.min(x0, v.x - e); x1 = Math.max(x1, v.x + e); y0 = Math.min(y0, v.y - v.r); y1 = Math.max(y1, v.y + v.r); }
    if (x0 > x1) return { x: w / 2, y: h / 2, s: 0.1 };
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const ends = (rows || []).filter((r) => r.y >= y0 && r.y <= y1).map((r) => r.x + ROW_X), end = Math.min(...ends), least = ends.length ? (s) => ROW_W - end * s : () => -Infinity;
    const s = Math.min(w / (x1 - x0), h / (y1 - y0), most || 0.6, ends.length ? (w - ROW_W) / (x1 - end) : Infinity);
    return { s, x: Math.max(w / 2 - s * (x0 + x1) / 2, least(s)), y: h / 2 - s * (y0 + y1) / 2 };
  }
  // The node at a pixel. The nearest one wins where the 24 pixel targets of two nodes overlap.
  function hit(sc, view, px, py) {
    let best = null, least = Infinity;
    for (const v of sc.nodes) {
      const dx = Math.abs(v.x * view.s + view.x - px), dy = Math.abs(v.y * view.s + view.y - py), r = v.r * view.s;
      if (v.hw) { if (dx <= v.hw * view.s && dy <= r) return v; continue; }
      const d = Math.hypot(dx, dy);
      if (d <= Math.max(r, HIT) && d - r < least) { least = d - r; best = v; }
    }
    return best;
  }
  // The next node from v in a direction (dx, dy). Linked nodes come first.
  function step(sc, v, dx, dy) {
    let best = null, least = Infinity;
    const linked = new Set(sc.adj.get(v.id));
    for (const b of sc.nodes) {
      if (b === v) continue;
      const x = b.x - v.x, y = b.y - v.y, d = Math.hypot(x, y) || 1, cos = (x * dx + y * dy) / d;
      if (cos < 0.45) continue;
      const cost = d * (2 - cos) * (linked.has(b) ? 0.35 : 1);
      if (cost < least) { least = cost; best = b; }
    }
    return best;
  }

  // ---------- painting ----------
  const inView = (b, w) => b[0] < w[2] && b[2] > w[0] && b[1] < w[3] && b[3] > w[1];
  function pic(ctx, img, rect, x, y, unit) {
    ctx.drawImage(img, rect[0], rect[1], rect[2], rect[3], x - rect[2] * unit / 2, y - rect[3] * unit / 2, rect[2] * unit, rect[3] * unit);
  }
  const whole = (img) => [0, 0, img.naturalWidth || img.width, img.naturalHeight || img.height];
  // The pictures of a node of the atlas trees, the Genesis Tree and the Atlas Masters: [[image, rect, tree units per pixel], ...], icon first. null: a shape.
  function look(sc, v, img) {
    const A = sc.art.atlas, part = (p) => [img[p[0]], p.length > 1 ? p.slice(1) : whole(img[p[0]]), p.length > 1 ? A.unit : A.px], row = A.icons[v.n.ic], out = [];
    if (v.start) return [null, part([v.start])];
    if (!row) return null;
    const [kind, sheet] = row, set = A.frames[v.key === 'genesis' ? 'genesis' : 'atlas'][kind];
    if (sheet) { const [, rect] = part(row.slice(1)); out.push([img.cut[sheet][v.t ? 1 : 0], rect, PIC[kind][1] / rect[2]]); } else out.push(null);
    out.push(part(set[kind === 'slot' ? 'no' : v.t ? 'taken' : v.near || v.n.p ? 'can' : 'no'])); // what lies in a Womb slot is not known
    return out;
  }
  // Adds the outline of a node to the current path. grow: units added to the radius.
  // The frames of the images are round, so the outline of a node with a frame is a circle. A shape has its own outline.
  function outline(ctx, v, grow, least) {
    const r = Math.max(v.r + grow, least), { x, y } = v, k = v.n.k;
    if (v.hw) { const w = v.hw + grow; ctx.rect(x - w, y - r, w * 2, r * 2); return; }
    if (v.flat === false) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); return; }
    if (k === 'keystone' || k === 'choice') { const q = k === 'choice' ? r * 1.12 : r; ctx.moveTo(x, y - q); ctx.lineTo(x + q, y); ctx.lineTo(x, y + q); ctx.lineTo(x - q, y); ctx.closePath(); return; }
    if (k === 'jewel') { const q = r * .84; ctx.rect(x - q, y - q, q * 2, q * 2); return; }
    ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  // o: { w, h, dpr, img (loaded images or null), sel, hover (node ids), hits (Set of ids or null), path (Set of ids or null),
  //      names (node names on or off), alt (false: no numbers of the second plan), clear (false: no background) }
  // Returns the number of links, pictures, shapes and labels drawn.
  function paint(ctx, sc, view, o) {
    const { w, h } = o, s = view.s, dpr = o.dpr || 1, unit = (sc.art && sc.art.unit) || 2;
    const img = sc.art && sc.art.ok && o.img && o.img.ok ? o.img : null, own = sc.art && sc.art.atlas && sc.art.atlas.ok && o.img && o.img.atlas ? o.img : null, seen = { links: 0, pictures: 0, shapes: 0, labels: 0 };
    const box = [-view.x / s - 60, -view.y / s - 60, (w - view.x) / s + 60, (h - view.y) / s + 60];
    const px = (n) => n / s; // screen pixels in tree units
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (o.clear !== false) { ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h); }
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * view.x, dpr * view.y);
    ctx.lineCap = 'round';

    dress(sc, !!own);
    ctx.imageSmoothingQuality = unit * s * dpr < 1 ? 'medium' : 'low'; // a picture drawn smaller than it is
    if (own) for (const b of sc.backs) { pic(ctx, own[b.sheet], whole(own[b.sheet]), b.x, b.y, sc.art.atlas.px); seen.pictures++; }

    // centre circle, class picture and mastery pictures
    if (sc.centre && inView([-2000, -2000, 2000, 2000], box)) {
      const A = sc.art, bg = img && img['background-duelist'], face = faceOf(sc, img);
      if (face) { ctx.globalAlpha = .62; pic(ctx, bg, face, 0, 0, unit); ctx.globalAlpha = 1; seen.pictures++; }
      if (img && img['group-background'] && A.groupBackground) {
        pic(ctx, img['group-background'], A.groupBackground.MainCircle, 0, 0, unit);
        ctx.save(); ctx.rotate(sc.centre.angle + Math.PI / 2); // the sheet shows the lit start at the top
        pic(ctx, img['group-background'], A.groupBackground.MainCircleActive, 0, 0, unit);
        ctx.restore(); seen.pictures += 2;
      } else { ctx.beginPath(); ctx.arc(0, 0, RING, 0, Math.PI * 2); ctx.strokeStyle = C.link; ctx.lineWidth = Math.max(8, px(1)); ctx.stroke(); }
    }
    if (img && 480 * s * dpr >= 18) for (const m of sc.pics) {
      const rect = sc.art.mastery[m.ic];
      if (!rect || m.x < box[0] - 260 || m.x > box[2] + 260 || m.y < box[1] - 260 || m.y > box[3] + 260) continue;
      pic(ctx, img[m.on ? 'mastery-effect-active' : 'mastery-effect-disabled'], rect, m.x, m.y, unit); seen.pictures++;
    }

    // links: one path per state
    const groups = { '': [], can: [], plan: [], taken: [], path: [] };
    for (const l of sc.links) {
      if (!inView(l.box, box) || (l.start && img)) continue; // the ring picture joins the class start to its first nodes
      seen.links++;
      if (!l.hide) groups[l.st].push(l);
      if (o.path && l.st !== 'taken' && (o.path.has(l.a.id) || l.a.t) && (o.path.has(l.b.id) || l.b.t)) groups.path.push(l);
    }
    const stroke = (list, color, units, least, dash) => {
      if (!list.length) return;
      ctx.beginPath();
      for (const l of list) linkPath(ctx, l);
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(units, px(least)); ctx.setLineDash(dash ? dash.map(px) : []); ctx.stroke();
    };
    const near = 10 * s >= 2.4; // links are wide enough for an edge and a core
    if (o.hits) ctx.globalAlpha = .45;
    stroke(groups[''], C.link, 11, .9); if (near) stroke(groups[''], C.linkCore, 6, 1);
    stroke(groups.can, C.can, 11, 1.1); if (near) stroke(groups.can, C.canCore, 6, 1);
    stroke(groups.taken, C.glow, 32, 5); stroke(groups.taken, C.gold, 14, 2.2); stroke(groups.taken, C.goldCore, 5, .8);
    stroke(groups.plan, C.plan, 12, 2, [6, 5]);
    stroke(groups.path, C.white, 10, 1.6, [3, 4]);
    ctx.setLineDash([]); ctx.globalAlpha = 1;

    // nodes
    const shown = sc.nodes.filter((v) => { const e = v.hw || v.r; return v.x + e > box[0] && v.x - e < box[2] && v.y + v.r > box[1] && v.y - v.r < box[3]; });
    const big = 102 * s * dpr >= FAR, frames = !!img && big; // smaller frames are drawn as dots
    const shapes = new Map(); // fill|line -> nodes
    const icons = [[], []], rims = []; // drawn sheet by sheet: not taken, taken, frames
    const dim = (v) => !!o.hits && !o.hits.has(v.id);
    const second = !!(sc.art && sc.art.atlas && sc.art.atlas.ok);
    for (const v of shown) {
      const k = v.n.k, A = sc.art, other = second && v.key !== 'passive' && !v.asc; // other: ic is a number in art.atlas.icons
      v.flat = false;
      if (own && big && other) {
        const l = look(sc, v, own);
        if (l) { if (l[0]) icons[v.t ? 1 : 0].push([v, ...l[0]]); else if (!v.start) { ctx.fillStyle = C.bg; ctx.fillRect(v.x - SLOT, v.y - SLOT, SLOT * 2, SLOT * 2); } rims.push([v, ...l[1]]); continue; }
      }
      if (frames && k === 'start' && v.key === 'passive') continue; // the ring picture holds the class start
      const set = frames && !other && (v.asc ? (k === 'start' ? 'ascStart' : k === 'small' ? 'ascSmall' : 'ascNotable') : v.lone && k === 'notable' && A.frames.anoint ? 'anoint' : FRAME[k]);
      if (set && (v.n.ic !== undefined || k === 'jewel' || k === 'start')) {
        const f = v.asc && MULTI.has(v.id) ? MULTI_PIC : A.frames[set], icon = (v.t && k === 'attribute' && ATTR_PIC[v.n.at]) || A.icons[v.n.ic];
        if (icon) icons[v.t ? 1 : 0].push([v, img[v.t ? 'skills' : 'skills-disabled'], icon, unit]);
        rims.push([v, img.frame, Array.isArray(f) ? f : f[v.t ? 'taken' : v.near || v.n.p ? 'can' : 'no'], unit]);
        continue;
      }
      v.flat = true; // a shape: its mark is its outline
      const fill = v.t ? C.taken : v.st === 'next' ? C.nextFill : v.n.p ? C.planFill : C.node;
      const key = [fill, MARK[v.st] && !dim(v) ? '' : v.t ? C.takenLine : v.near ? C.canLine : C.nodeLine, dim(v) ? 1 : 0].join('|');
      if (!shapes.has(key)) shapes.set(key, []);
      shapes.get(key).push(v);
    }
    for (const list of [icons[0], icons[1], rims]) for (const [v, image, rect, u] of list) {
      ctx.globalAlpha = dim(v) ? .3 : 1;
      pic(ctx, image, rect, v.x, v.y, u); seen.pictures++;
    }
    for (const [key, list] of shapes) {
      const [fill, line, d] = key.split('|'), mine = fill !== C.node;
      ctx.globalAlpha = d === '1' ? .3 : 1;
      ctx.beginPath();
      for (const v of list) outline(ctx, v, -6, px(mine ? 2.4 : 1));
      ctx.fillStyle = 100 * s < 6 && !mine && line ? line : fill; ctx.fill();
      if (100 * s >= 6 && line) { ctx.strokeStyle = line; ctx.lineWidth = Math.max(8, px(1.2)); ctx.stroke(); }
      seen.shapes += list.length;
    }
    ctx.globalAlpha = 1;

    // marks: one ring per node with a state, then search, path, pointer and selection
    const ring = (v, color, units, least, grow, dash) => {
      ctx.beginPath(); outline(ctx, v, grow, px(5));
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(units, px(least)); ctx.setLineDash(dash ? dash.map(px) : []); ctx.stroke();
    };
    for (const v of shown) {
      if (MARK[v.st] && v.n.k !== 'start' && !dim(v) && (v.st !== 'off' || v.r * s >= 4)) ring(v, MARK[v.st], v.st === 'off' ? 6 : 10, v.st === 'next' ? 2.6 : v.st === 'off' ? 1 : 1.8, v.flat ? -4 : v.st === 'off' ? 5 : 8, (v.n.ask || v.n.ck) && !v.t ? [5, 3] : v.st === 'later' || v.st === 'alt' ? [2, 3] : null);
      if (o.path && o.path.has(v.id)) ring(v, C.white, 6, 1.4, 14, [3, 3]);
      if (o.hits && o.hits.has(v.id)) ring(v, C.hit, 12, 2.4, 16);
    }
    const sel = o.sel && sc.byId.get(o.sel), hov = o.hover && sc.byId.get(o.hover);
    if (hov && hov !== sel) ring(hov, C.white, 4, 1.2, 14);
    if (sel) {
      ring(sel, C.white, 8, 2.4, 18);
      const pay = sc.byId.get(sel.t ? sel.n.rp : sel.n.by || sel.n.aby); // the refund that pays for the step
      if (pay) {
        ring(pay, C.refund, 8, 2.4, 18);
        ctx.beginPath(); ctx.moveTo(sel.x, sel.y); ctx.lineTo(pay.x, pay.y);
        ctx.strokeStyle = C.refund; ctx.lineWidth = px(1.4); ctx.setLineDash([px(7), px(6)]); ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    // names and numbers keep their size on screen
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    for (const l of labels(ctx, sc, s, o)) {
      let x = l.v.x * s + view.x + (l.dx || 0); const y = l.v.y * s + view.y + l.dy, node = l.v.x * s + view.x;
      if (l.half && (x < l.half || x > w - l.half)) { // cut at the edge of the map. The name of the selected node moves in
        if (l.v.id !== o.sel || node < 0 || node > w) continue;
        x = Math.max(l.half + 2, Math.min(w - l.half - 2, x));
      }
      if (x < -120 || x > w + 120 || y < -20 || y > h + 10) continue;
      ctx.font = l.font; ctx.textBaseline = l.v.hw ? 'middle' : 'top';
      if (!l.v.hw) { ctx.strokeStyle = C.halo; ctx.lineWidth = 3.5; ctx.strokeText(l.text, x, y); }
      ctx.fillStyle = l.color; ctx.fillText(l.text, x, y); seen.labels++;
    }
    if (sc.rows.length) {
      ctx.font = '600 12px ' + FONT; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = C.dim;
      for (const r of sc.rows) ctx.fillText(r.t, (r.x + ROW_X) * s + view.x, r.y * s + view.y);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    seen.badges = sc.labels.badges.filter((b) => b.x + view.x > -30 && b.x + view.x < w + 30 && b.y + view.y > -30 && b.y + view.y < h + 30).map((q) => {
      const b = Object.assign({}, q, { x: q.x + view.x, y: q.y + view.y }), half = b.half;
      if (b.line) { ctx.beginPath(); ctx.moveTo(b.line[0] + view.x, b.line[1] + view.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = b.color; ctx.lineWidth = 1.4; ctx.stroke(); }
      ctx.font = '700 11px ' + FONT;
      ctx.beginPath(); ctx.moveTo(b.x - half + 9, b.y - 9); ctx.lineTo(b.x + half - 9, b.y - 9); ctx.arc(b.x + half - 9, b.y, 9, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(b.x - half + 9, b.y + 9); ctx.arc(b.x - half + 9, b.y, 9, Math.PI / 2, Math.PI * 1.5); ctx.closePath();
      ctx.fillStyle = b.open ? C.bg : b.color; ctx.fill();
      ctx.strokeStyle = b.open ? b.color : C.ink; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = b.open ? b.color : C.ink; ctx.fillText(b.text, b.x, b.y + .5);
      return b;
    });
    return seen;
  }

  // Boxes on a grid of 80 pixels, to find what lies at a place.
  function boxes() {
    const grid = new Map(), cells = (b) => { const out = []; for (let i = Math.floor(b[0] / 80); i <= Math.floor(b[2] / 80); i++) for (let j = Math.floor(b[1] / 80); j <= Math.floor(b[3] / 80); j++) out.push(i + ',' + j); return out; };
    return {
      put: (b) => { for (const c of cells(b)) { if (!grid.has(c)) grid.set(c, []); grid.get(c).push(b); } },
      at: (b) => [...new Set(cells(b).flatMap((c) => (grid.get(c) || []).filter((q) => inView(b, q))))]
    };
  }
  // Step numbers and marks: 3 step 3, 3? step 3 behind a gate that is not proven or with a check to make first, - refund, ! not in the guide.
  // A number stands at the corner of a large node and beside a small one, where it covers the fewest nodes and no other number.
  // Farther out it has a line to its node (line: the end at the node). It is left out when each place is covered.
  // n.plain: a planned node without a place in the order, no number. o.alt false: the second plan has no numbers.
  // Returns places in tree units times s, for every node of the scene. The lowest number comes last.
  function badges(sc, s, o) {
    const all = [], nodes = boxes(), out = [];
    for (const v of sc.nodes) {
      const e = v.r * s * .8;
      if (!v.hw && (e >= 2 || (v.st && v.n.k !== 'start'))) nodes.put(Object.assign([v.x * s - e, v.y * s - e, v.x * s + e, v.y * s + e], { v }));
      if (v.n.k === 'start' || (o.hits && !o.hits.has(v.id)) || (v.st === 'alt' && o.alt === false && v.id !== o.sel)) continue;
      const step = !v.t && !v.n.plain && (v.n.p || v.n.a), text = step ? String(step) + (v.n.ask || (v.n.p ? v.n.ck : v.n.ack) ? '?' : '') : v.st === 'refund' ? '\u2212' : v.st === 'off' && v.r * s >= 11 ? '!' : '';
      if (!text) continue;
      all.push({ v, id: v.id, text, color: MARK[v.st], open: v.st === 'alt', half: Math.max(9, text.length * 3.6 + 4),
        pr: v.id === o.sel ? -1 : v.st === 'next' ? 0 : v.n.p && !v.t ? v.n.p : v.st === 'refund' ? 400 : v.st === 'alt' ? 500 + v.n.a : 900 });
    }
    all.sort((a, b) => a.pr - b.pr);
    for (const b of all) {
      const { v, half } = b, x = v.x * s, y = v.y * s, r = v.r * s, corner = r * .74, big = corner >= 7, edge = Math.max(r + 8 * s, 5) + 1; // edge: the mark around the node
      const free = (px, py) => !out.some((q) => Math.abs(q.x - px) < q.half + half - 1 && Math.abs(q.y - py) < 17);
      const around = (d) => { const k = (d + 9) * .71, a = k + half - 9; return [[a, -k], [-a, -k], [d + half, 0], [-d - half, 0], [a, k], [-a, k], [0, -d - 9], [0, d + 9]]; };
      const cx = Math.max(corner, half + 1), cy = Math.max(corner, 10); // the middle of the node stays free
      const places = v.hw ? [[v.hw * s - 14, -r, 0]] : [...(big ? [[cx, -cy], [-cx, -cy], [cx, cy], [-cx, cy]].map((p) => [...p, 0]) : []), ...around(edge).map((p) => [...p, big ? 2 : 0]), ...around(edge + 13).map((p) => [...p, 4])];
      let best = null;
      places.forEach(([dx, dy, more], i) => {
        const px = x + dx, py = y + dy;
        if (!free(px, py)) return;
        // What the number covers: a taken or planned node counts more than another one.
        const cost = more + i * .15 + nodes.at([px - half, py - 9, px + half, py + 9]).reduce((n, q) => n + (q.v === v ? 0 : q.v.t || q.v.st ? 3 : 1), 0);
        if (!best || cost < best.cost) best = { cost, x: px, y: py, line: more === 4 ? [x, y] : null };
      });
      if (!best) continue;
      if (best.line) { const d = Math.hypot(best.x - x, best.y - y), k = Math.min(1, (edge - 1) / d); best.line = [x + (best.x - x) * k, y + (best.y - y) * k]; }
      out.push(Object.assign(b, { x: best.x, y: best.y, line: best.line }));
    }
    return out.reverse();
  }

  // Names for a zoom level. A name that would cover a node, a number or a more important name is left out. The names and numbers are kept until the zoom changes.
  // Returns [{ v, text, font, color, dx, dy }]: dx, dy from the node in pixels. The numbers are in sc.labels.badges.
  const widths = new Map();
  function labels(ctx, sc, s, o) {
    const key = [s.toFixed(4), o.sel || '', o.names === false ? 0 : 1, o.alt === false ? 0 : 1, o.hits ? [...o.hits].slice(0, 80).join() : ''].join('|');
    if (sc.labels && sc.labels.key === key) return sc.labels.list;
    const all = [];
    for (const v of sc.nodes) {
      const { n } = v, k = n.k, big = k !== 'small' && k !== 'attribute' && k !== 'jewel' && k !== 'start';
      let pr = 9;
      if (v.id === o.sel) pr = 0;
      else if (k === 'option') pr = 1;
      else if (o.hits) { if (o.hits.has(v.id) && s >= .05) pr = 2; }
      else if (o.names === false) continue;
      else if (v.st && !v.t && v.st !== 'alt') { if (s >= (big ? .06 : .24) && (big || !/^Path to /.test(n.w || ''))) pr = v.st === 'next' ? 1 : 2; }
      else if (v.t && big) { if (s >= .09) pr = 3; }
      else if (k === 'keystone' || k === 'choice') { if (s >= .11) pr = 4; }
      else if (big && s >= .17) pr = 5;
      if (pr < 9) all.push({ v, pr, text: n.n, font: (pr < 4 ? '600 ' : '400 ') + (v.hw ? '12.5px ' : '11.5px ') + FONT, color: v.hw || v.t || pr === 0 ? C.text : MARK[v.st] || C.dim, dx: 0, dy: v.hw ? 0 : v.r * s + 4 + (MARK[v.st] && !v.flat ? 8 * s : 0) }); // under the ring of a mark
    }
    all.sort((a, b) => a.pr - b.pr);
    const grid = boxes(), list = [], numbers = badges(sc, s, o);
    if (all.length) for (const v of sc.nodes) if (!v.hw && v.r * s >= 3) { const e = v.r * s * .85; grid.put([v.x * s - e, v.y * s - e, v.x * s + e, v.y * s + e]); }
    for (const b of numbers) if (!b.v.hw) grid.put(Object.assign([b.x - b.half, b.y - 9, b.x + b.half, b.y + 9], { number: true }));
    for (const l of all) {
      const id = l.font + l.text;
      if (!widths.has(id)) { ctx.font = l.font; widths.set(id, ctx.measureText(l.text).width); }
      const half = widths.get(id) / 2 + 3, x = l.v.x * s, y = l.v.y * s, r = l.v.r * s, at = (dx, dy) => [x + dx - half, y + dy, x + dx + half, y + dy + 14];
      if (!l.v.hw) {
        // Under the node, else above it or beside it: the selected, the taken and the planned nodes only.
        const spots = l.pr > 3 ? [[0, l.dy]] : [[0, l.dy], [0, -r - 18], [r + half + 3, -7], [-r - half - 3, -7]];
        if (!l.pr) for (const d of [16, 32, 48, 64]) spots.push([0, l.dy + d], [0, -r - 18 - d], [r + half + 3 + d, -7], [-r - half - 3 - d, -7]); // the selected node has its name in any case
        const cost = (p) => grid.at(at(...p)).reduce((n, q) => n + (q.number ? 20 : 1), 0);
        const spot = spots.find((p) => !grid.at(at(...p)).length) || (l.pr ? null : spots.reduce((a, b) => (cost(b) < cost(a) ? b : a)));
        if (!spot) continue;
        [l.dx, l.dy] = spot; l.half = half;
      }
      grid.put(at(l.dx, l.dy)); list.push(l);
    }
    sc.labels = { key, list, badges: numbers };
    return list;
  }

  // ---------- images ----------
  // Loads the sheets the picture uses. done(images): images.ok is false when a sheet of the passive tree did not load, images.atlas when one of art.atlas did not.
  const SHEETS = ['skills', 'skills-disabled', 'frame', 'mastery-effect-active', 'mastery-effect-disabled', 'group-background', 'background-duelist'];
  function loadArt(art, done) {
    const out = { ok: false, atlas: false }, A = art && art.atlas && art.atlas.ok ? art.atlas : null, list = [];
    if (art && art.ok) for (const n of SHEETS) if (art.sheets[n]) list.push(['ok', n, art.sheets[n].file]);
    if (A) for (const [n, s] of Object.entries(A.sheets)) list.push(['atlas', n, s.file]);
    let left = list.length;
    const bad = { ok: 0, atlas: 0 };
    const end = () => {
      if (left-- > 1) return;
      out.ok = list.some((x) => x[0] === 'ok') && !bad.ok;
      if (A && !bad.atlas) { out.cut = cutIcons(A, out, () => document.createElement('canvas')); out.atlas = true; }
      done(out);
    };
    if (!left) { end(); return out; }
    for (const [set, n, file] of list) {
      const i = new Image();
      i.onload = end; i.onerror = () => { bad[set]++; end(); };
      out[n] = i;
      i.src = art.url + file;
    }
    return out;
  }
  // Two copies of each icon sheet of art.atlas with the icons cut to circles: { sheet: [not taken, taken] }. make: () -> canvas.
  function cutIcons(A, img, make) {
    const by = new Map(), out = {};
    for (const [, sheet, ...rect] of A.icons) if (sheet) { if (!by.has(sheet)) by.set(sheet, []); by.get(sheet).push(rect.length ? rect : whole(img[sheet])); }
    for (const [sheet, rects] of by) {
      const [, , w, h] = whole(img[sheet]);
      out[sheet] = [DIM, 'none'].map((look) => {
        const c = make(), x = c.getContext('2d');
        c.width = w; c.height = h;
        x.filter = look; x.drawImage(img[sheet], 0, 0, w, h);
        x.filter = 'none'; x.globalCompositeOperation = 'destination-in'; x.fillStyle = '#000';
        x.beginPath();
        for (const [a, b, q, r] of rects) { x.moveTo(a + q, b + r / 2); x.arc(a + q / 2, b + r / 2, Math.min(q, r) / 2, 0, Math.PI * 2); }
        x.fill();
        c.name = sheet + (look === DIM ? ' not taken' : ' taken');
        return c;
      });
    }
    return out;
  }

  // ---------- control ----------
  // Pan, zoom, pointer and keys on a canvas. o: { onSelect(id or ''), onHover(node or null, x, y) }.
  // Keys: arrows move the map, + and - zoom, Shift and an arrow select the next node in that direction, Escape clears the selection.
  function attach(canvas, o) {
    const v = { scene: null, img: null, view: { x: 0, y: 0, s: 0.1 }, sel: '', hover: '', hits: null, path: null, names: true, alt: true, least: 0.01, top: 0, seen: null }; // top: pixels at the top edge that fit() leaves free, a number or a function
    const ctx = canvas.getContext('2d'), pts = new Map();
    let due = 0, moved = 0, pinch = 0;
    let fitted = null, was = null; // fitted: the last fit() and the view it made. was: the size of the canvas at that time
    const size = () => ({ w: canvas.clientWidth || 800, h: canvas.clientHeight || 600 });
    const draw = () => {
      due = 0;
      if (!v.scene) return;
      const { w, h } = size(), dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.imageSmoothingQuality = 'medium'; }
      v.seen = paint(ctx, v.scene, v.view, { w, h, dpr, img: v.img, sel: v.sel, hover: v.hover, hits: v.hits, path: v.path, names: v.names, alt: v.alt });
    };
    const redraw = () => { if (!due) due = requestAnimationFrame(draw); };
    const zoomAt = (x, y, f) => {
      const s = Math.max(v.least, Math.min(MOST, v.view.s * f)), k = s / v.view.s;
      if (k === 1) return;
      v.view = hold({ s, x: x - (x - v.view.x) * k, y: y - (y - v.view.y) * k });
      redraw();
    };
    // Keeps the tree on the map: the node next to the middle stays in the map. The picture in the centre of the passive tree counts as a node.
    const hold = (view) => {
      const { w, h } = size(), s = view.s, x = (w / 2 - view.x) / s, y = (h / 2 - view.y) / s, reach = Math.max(40, Math.min(w, h) / 2 - 40) / s;
      let near = null, d = faceOf(v.scene, v.img) ? Math.max(0, Math.hypot(x, y) - RING) : Infinity;
      if (d === 0) return view;
      if (d < Infinity) near = { x: x * (1 - d / Math.hypot(x, y)), y: y * (1 - d / Math.hypot(x, y)) };
      for (const n of v.scene.nodes) { const q = Math.hypot(n.x - x, n.y - y); if (q < d) { d = q; near = n; } }
      if (!near || d <= reach) return view;
      const k = (d - reach) / d;
      return { s, x: view.x - (near.x - x) * k * s, y: view.y - (near.y - y) * k * s };
    };
    // How far the view goes to the side, so that no name of these nodes is cut at the edge. The nodes and the names stay in the map.
    const aside = (list, w) => {
      if (!v.scene || !(w > 0) || (v.scene.rows && v.scene.rows.length)) return 0; // the rows of a board have their own room
      const s = v.view.s, own = new Set(list); let lo = Infinity, hi = -Infinity;
      for (const n of list) { lo = Math.min(lo, (n.x - (n.hw || n.r)) * s); hi = Math.max(hi, (n.x + (n.hw || n.r)) * s); }
      for (const l of labels(ctx, v.scene, s, { sel: v.sel, hits: v.hits, names: v.names, alt: v.alt })) if (l.half && own.has(l.v)) { lo = Math.min(lo, l.v.x * s + l.dx - l.half); hi = Math.max(hi, l.v.x * s + l.dx + l.half); }
      const left = lo + v.view.x - 4, right = w - 4 - hi - v.view.x; // the room at each side
      return left < 0 && right > 0 ? Math.min(-left, right) : right < 0 && left > 0 ? Math.max(right, -left) : 0;
    };
    const fit = (list, pad, most) => { const { w, h } = was = size(), top = typeof v.top === 'function' ? v.top() : v.top; v.view = fitView(list, w, h - top, pad, most, v.scene && v.scene.rows); v.view.y += top; v.view.x += aside(list, w); fitted = { args: [list, pad, most], view: v.view }; leave(); redraw(); };
    const smallest = () => { const { w, h } = size(); v.least = fitView(v.scene.nodes, w, h, 300).s * .7; };
    // A new size of the canvas. The last fit() runs again while the map was not moved after it. A moved map keeps its middle.
    const resized = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return; // the page is hidden
      if (v.scene && was && (was.w !== w || was.h !== h)) {
        smallest();
        if (fitted && fitted.view === v.view) fit(...fitted.args);
        else v.view = { s: v.view.s, x: v.view.x + (w - was.w) / 2, y: v.view.y + (h - was.h) / 2 };
      }
      was = { w, h }; redraw();
    };
    // Brings a node to the middle. The zoom only grows, so the node is large enough to read.
    const focus = (id, least) => {
      const n = v.scene && v.scene.byId.get(id), { w, h } = size();
      if (!n) return;
      const s = Math.max(v.view.s, least === undefined ? .22 : least);
      v.view = { s, x: w / 2 - s * n.x, y: h / 2 - s * n.y }; leave(); redraw();
    };
    const set = (scene) => {
      v.scene = scene;
      if (!was) was = size();
      smallest(); redraw();
    };
    const pick = (id) => { v.sel = id; redraw(); o.onSelect(id); };
    const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const over = (n, x, y) => { const id = n ? n.id : ''; if (id !== v.hover) { v.hover = id; redraw(); } canvas.style.cursor = pts.size ? 'grabbing' : n ? 'pointer' : 'grab'; o.onHover(n, x, y); };
    const leave = () => { if (v.hover) over(null); }; // the map moved without the pointer: its text goes
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button > 1) return;
      pts.set(e.pointerId, local(e)); if (pts.size === 1) moved = 0;
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = local(e), was = pts.get(e.pointerId);
      if (!was) { if (v.scene) over(hit(v.scene, v.view, p[0], p[1]), p[0], p[1]); return; }
      moved += Math.abs(p[0] - was[0]) + Math.abs(p[1] - was[1]);
      if (pts.size === 1 && moved > 3) { v.view = hold({ s: v.view.s, x: v.view.x + p[0] - was[0], y: v.view.y + p[1] - was[1] }); redraw(); over(null); }
      pts.set(e.pointerId, p);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch);
        pinch = d; moved = 99;
      }
    });
    const up = (e) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId); if (pts.size < 2) pinch = 0;
      if (p && moved <= 3 && e.type === 'pointerup' && v.scene) { const n = hit(v.scene, v.view, p[0], p[1]); pick(n ? n.id : ''); }
    };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!pts.size) over(null); });
    // One notch of the wheel zooms by 29% at most, at the pointer.
    const onWheel = (e) => {
      e.preventDefault();
      if (!v.scene) return;
      const [x, y] = local(e), notch = Math.sign(e.deltaY) * Math.min(1, Math.abs(e.deltaY) / 150);
      zoomAt(x, y, Math.pow(1.29, -notch));
      if (!pts.size) over(hit(v.scene, v.view, x, y), x, y);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    const DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    canvas.addEventListener('keydown', (e) => {
      const d = DIR[e.key], { w, h } = size();
      if (!v.scene || e.ctrlKey || e.altKey || e.metaKey) return;
      if (d && e.shiftKey) {
        const from = v.scene.byId.get(v.sel) || v.scene.nodes.find((n) => n.st === 'next') || v.scene.nodes.find((n) => n.n.k === 'start') || v.scene.nodes[0];
        const n = v.sel ? step(v.scene, from, d[0], d[1]) : from;
        if (n) { const x = n.x * v.view.s + v.view.x, y = n.y * v.view.s + v.view.y; if (x < 40 || y < 40 || x > w - 40 || y > h - 40) focus(n.id, v.view.s); pick(n.id); }
      } else if (d) { v.view = hold({ s: v.view.s, x: v.view.x - d[0] * 80, y: v.view.y - d[1] * 80 }); leave(); redraw(); }
      else if (e.key === '+' || e.key === '=') { leave(); zoomAt(w / 2, h / 2, 1.3); }
      else if (e.key === '-' || e.key === '_') { leave(); zoomAt(w / 2, h / 2, 1 / 1.3); }
      else if (e.key === 'Escape') pick('');
      else return;
      e.preventDefault();
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(resized).observe(canvas); else addEventListener('resize', resized);
    return Object.assign(v, { redraw, draw, zoomAt, fit, focus, set, size, resized });
  }

  // ---------- data/tree.js ----------
  // The passive tree and an ascendancy tree of window.POE2_TREE in the shape of this module, without a state.
  // o: { cls: 'Duelist', asc: 'Knight', art: data/tree-art.json }. art gives each node its image, with the images of the class.
  // icons: { node id: icon number } does the same without the images of the class.
  // Nodes with a lock are there with nd, the nodes they need. Add t, st, p and the other fields to the nodes, then call scene.
  const KIND = ['small', 'notable', 'keystone', 'jewel', 'mastery', 'start', 'attribute'];
  function fromData(T, o) {
    const own = (o.art && o.art.cls && o.art.cls[o.cls]) || {}, common = (o.art && o.art.nodes) || o.icons || {};
    const icon = (id) => { const i = own[id] !== undefined ? own[id] : common[id]; return i === undefined ? {} : { ic: i }; };
    const locked = Object.fromEntries(Object.entries(T.locked || {}).filter(([, n]) => !n[8].asc || n[8].asc === o.asc)), all = Object.assign({}, T.nodes, locked);
    const edge = (e) => (e.length > 2 ? { a: String(e[0]), b: String(e[1]), x: e[2], y: e[3], r: e[4], w: e[5] } : { a: String(e[0]), b: String(e[1]) });
    const text = (s) => (s ? s.flatMap((x) => String(x).replace(/[{}]/g, '').split('\n')) : []); // {Name}: the link of a skill
    const start = String(T.starts[o.cls]), out = { key: 'passive', nodes: [], edges: [], masteries: [] }, keep = new Set();
    for (const [id, p] of Object.entries(all)) {
      if (p[2] === 4) { out.masteries.push(Object.assign({ id, x: p[0], y: p[1], n: p[3] }, icon(id))); continue; }
      if (p[2] === 5 && id !== start) continue;
      const mine = p[7] && p[7][o.cls];
      keep.add(id);
      out.nodes.push(Object.assign({ id, x: p[0], y: p[1], k: KIND[p[2]], n: id === start ? o.cls + ' start' : mine ? mine[0] : p[3], s: p[2] === 6 ? ['+5 to one attribute'] : text(mine ? mine[1] : p[4]) }, id === start ? { t: 1 } : {}, p[8] && !p[8].asc ? { nd: p[8].need.map(String) } : {}, icon(id)));
    }
    out.edges = [...T.edges, ...T.startEdges, ...(T.lockedEdges || [])].map(edge).filter((e) => keep.has(e.a) && keep.has(e.b));
    const a = T.asc && T.asc[o.asc];
    if (!a) return [out];
    return [out, { key: 'ascendancy', nodes: Object.entries(a.nodes).map(([id, p]) => Object.assign({ id, x: p[0], y: p[1], k: KIND[p[2]], n: p[3], s: text(p[4]) }, p[2] === 5 ? { t: 1 } : {}, icon(id))), edges: a.edges.map(edge) }];
  }

  return { scene, setStates, stateOf, pathTo, fitView, hit, step, paint, labels, badges, loadArt, cutIcons, dress, attach, fromData, linkPath, arcCentre, ascPlace, RAD, ASC_R, HIT, C, MARK };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = TreeDraw;
