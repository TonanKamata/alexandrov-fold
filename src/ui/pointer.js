// Pointers on the board: what is grabbed decides what happens.
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, baseCursor, c2, cutOn, drawing, past, t, toast, ui, view } from './app.js';
import { chainNext, finishChain } from './chain.js';
import { cutCommit, cutNext } from './cutting.js';
import { addGlues, addPoly, cancelDrag, dropDrag, live, replacePoly, restore, setDoc, turn, unglue } from './document.js';
import { $, store } from './dom.js';
import { D, lerp, piText, placeOn, rotated, segPts, stepOf, toScr, toWorld, vertsF, zoomAt } from './geometry.js';
import { cornerPt, dragGlue, rotHandle, zipGlue } from './handles.js';
import { editLength } from './marks.js';
import { hitSeg, pick, snapFold } from './pick.js';
import { kText } from './unit.js';
import { vertexDrag, vertexDrop, vertexStart } from './vertices.js';

const pts2 = new Map();                            // the pointers that are down, by their numbers
let lastTap = null;
let lastZip = null;                                // a second click soon after a zip closes the boundary
const pinchOf = () => {
  const [a, b] = [...pts2.values()];
  return { d: Math.max(1, D(a, b)), m: lerp(a, b, 0.5) };
};
const unhover = () => { app.hover = null; $('tip').style.display = 'none'; };
const evPt = e => { const r = c2.getBoundingClientRect(); return toWorld([e.clientX - r.left, e.clientY - r.top]); };
c2.addEventListener('pointerdown', e => {
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  c2.setPointerCapture(e.pointerId);
  pts2.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts2.size === 2) {
    cancelDrag();
    app.pinch = pinchOf();
    unhover();
    ui.draw();
    return;
  }
  if (app.pinch || pts2.size > 2) return;
  const w = evPt(e), touch = e.pointerType === 'touch';
  if (e.button === 1 || e.button === 2 || app.space) {
    app.drag = { kind: 'pan', p0: w };
    c2.style.cursor = 'grabbing';
    return;
  }
  if (drawing()) app.kreport = null;
  const h0 = drawing() && !app.chain && !app.closed ? pick(w, touch) : null;
  if (h0 && (h0.kind === 'vert' || h0.kind === 'mid' || h0.kind === 'poly')) {
    app.drag = { ...h0, p0: w, p: w, on: false, touch };
    ui.draw();
    return;
  }
  if (app.tool === 'free') { if (!app.closed) app.stroke = [w]; ui.draw(); return; }
  if (app.chain || app.tool === 'draw') {
    app.drag = { kind: 'chain', p0: w, touch, off: app.closed };
    if (app.chain) app.chain.next = app.chain.dirs.length ? chainNext(w) : null;
    ui.draw();
    return;
  }
  if (app.cut) { app.drag = { kind: 'cut', p0: w, touch }; app.cut.next = cutNext(w); ui.draw(); return; }
  const at = cutOn() && (app.closed ? { kind: 'inside' } : pick(w, touch));
  if (at && at.kind === 'cut') {
    app.cut = { ...at.start, dirs: [], lens: [], next: null };
    app.sel = app.hover = null;
    app.drag = { kind: 'cut', fresh: true, p0: w, touch };
    ui.draw();
    return;
  }
  // the handle moves away after a zip, so a second click is recognized by its place
  const again = !at && lastZip && app.doc === lastZip.doc
    && performance.now() - lastZip.at < 420 && D(w, lastZip.p) * view.s < 16;
  const h = again ? { kind: 'corner', c: lastZip.c } : at || pick(w, touch);
  if (app.kreport && h.kind !== 'krep') app.kreport = null;
  app.drag = { ...h, p0: w, p: w, on: false, before: app.doc, chk0: app.chk, touch };
  if (h.kind === 'rot') {
    const P = M.polyById(app.doc, app.sel.p);
    Object.assign(app.drag, { P, ctr: rotHandle(P).c, j: 0 });
  }
  if (h.kind === 'pill') { app.drag.P = M.polyById(app.doc, app.sel.p); app.drag.m = 0; }
  if (h.kind === 'glued') app.drag.P = M.polyById(app.doc, app.chk.segs[h.seg].p);
  if (touch) { app.hover = h; snapHover(); }
  ui.draw();
});
c2.addEventListener('pointermove', e => {
  if (pts2.size && !pts2.has(e.pointerId)) return;
  const w = evPt(e);
  if (pts2.has(e.pointerId)) pts2.set(e.pointerId, [e.clientX, e.clientY]);
  if (app.pinch) {
    if (pts2.size < 2) return;
    const { d, m } = pinchOf(), r = c2.getBoundingClientRect();
    view.x -= (m[0] - app.pinch.m[0]) / view.s; view.y += (m[1] - app.pinch.m[1]) / view.s;
    zoomAt([m[0] - r.left, m[1] - r.top], d / app.pinch.d);
    app.pinch = { d, m };
    ui.draw();
    return;
  }
  if (app.stroke) { if (D(app.stroke[app.stroke.length - 1], w) * view.s > 2.5) { app.stroke.push(w); ui.draw(); } return; }
  if (app.drag && app.drag.kind === 'pan') {
    view.x += app.drag.p0[0] - w[0];
    view.y += app.drag.p0[1] - w[1];
    ui.draw();
    return;
  }
  if (app.chain) {
    if (!app.tool && app.drag && !app.chain.dirs.length && D(w, app.drag.p0) * view.s > 6) {
      app.chain = null;
      app.drag = null;
      app.stroke = [w];
      ui.show();
      ui.draw();
      return;
    }
    app.chain.next = chainNext(w); ui.draw();
    return;
  }
  if (app.cut) {
    if (!app.drag || !app.drag.fresh || D(w, app.drag.p0) * view.s > 8) { app.cut.next = cutNext(w); ui.draw(); }
    return;
  }
  if (!app.drag) { hoverAt(w, e); return; }
  if (app.drag.kind === 'chain') return;
  app.drag.p = w;
  if (!app.drag.on) {
    if (D(w, app.drag.p0) * view.s < (app.drag.touch ? 8 : 5)) return;
    app.drag.on = true;
    if (app.drag.kind === 'vert' || app.drag.kind === 'mid') vertexStart(app.drag);
    $('tip').style.display = 'none';
    if ((app.tool || app.cutting) && PANS.includes(app.drag.kind)) {
      app.drag = { kind: 'pan', p0: app.drag.p0 };
      c2.style.cursor = 'grabbing';
      return;
    }
    if (app.drag.kind === 'empty') { app.sel = null; app.stroke = [app.drag.p0, w]; app.drag = null; ui.draw(); return; }
    if (app.drag.kind === 'face' || app.drag.kind === 'glued') app.sel = { p: app.drag.P.id };
  }
  if (app.drag.kind === 'face' || app.drag.kind === 'glued') {
    const { P, p0 } = app.drag;
    live({ ...P, x: P.x + w[0] - p0[0], y: P.y + w[1] - p0[1] });
  } else if (app.drag.kind === 'rot') {
    const c = app.drag.ctr, a = q => Math.atan2(q[1] - c[1], q[0] - c[0]);
    const j = S.mod(Math.round(((a(w) - a(app.drag.p0)) / Math.PI) * app.doc.F.k), app.doc.F.N);
    if (j !== app.drag.j) { app.drag.j = j; live(rotated(app.drag.P, j), true); }
  } else if (app.drag.kind === 'pill') edgeDrag(w);
  else if (app.drag.kind === 'vert' || app.drag.kind === 'mid') vertexDrag(app.drag, w);
  else if (app.drag.kind === 'free') {
    const f = hitSeg(w, app.drag.touch, true);
    app.drag.over = f && f.seg !== app.drag.seg ? f.seg : undefined;
    app.drag.ou = f ? f.u : 0;
  }
  ui.draw();
});
function edgeDrag(w) {
  const { F } = app.doc, P = app.drag.P, i = app.drag.e, d = P.dirs[i], p = P.dirs[S.edgeBefore(P, i)];
  const nrm = [F.sin[d], -F.cos[d]], k = F.cos[p] * nrm[0] + F.sin[p] * nrm[1];
  if (Math.abs(k) < 1e-9) return;
  const h = (w[0] - app.drag.p0[0]) * nrm[0] + (w[1] - app.drag.p0[1]) * nrm[1];
  const st = F.mulQ(stepOf(), 1, 2), m = Math.round(h / k / F.re(st));
  if (m === app.drag.m) return;
  const s = m ? S.moveEdge(F, P, i, F.mulQ(st, m, 1)) : P;
  if (!s) return;
  app.drag.m = m;
  app.drag.shape = m ? placeOn(s, vertsF(F, P)) : null;
  app.drag.Q = app.drag.shape ? { ...P, ...app.drag.shape } : null;
}
function endPointer(e) {
  if (!pts2.delete(e.pointerId)) return;
  if (app.pinch) {
    if (pts2.size !== 1) app.pinch = pts2.size ? pinchOf() : null;
    ui.draw();
    return;
  }
  const w = evPt(e), d = app.drag, off = e.type === 'pointercancel';
  if (app.stroke) {
    const s = app.stroke;
    app.stroke = null; app.drag = null;
    const l = s.reduce((a, p, i) => a + (i ? D(p, s[i - 1]) : 0), 0) * view.s;
    if (!off && s.length > 8 && l > 60) {
      const f = S.fitStroke(app.doc.F, s, stepOf());
      if (f) addPoly({ ...f.shape, x: f.at[0], y: f.at[1] });
      else toast(t('noFit'));
    } else if (!off) app.edit = null;
    ui.draw();
    return;
  }
  if (off) { cancelDrag(); unhover(); c2.style.cursor = baseCursor(); ui.draw(); return; }
  app.drag = null;
  if (d) release(d, w);
  if (d && d.touch) { app.hover = null; }
  if (!app.chain) c2.style.cursor = baseCursor();
  ui.draw();
}
function release(d, w) {
  const now = performance.now();
  if (d.kind === 'pan') return;
  if (d.kind === 'chain') {
    if (!app.chain && app.tool === 'draw' && !d.off && D(d.p0, w) * view.s < 30) {
      app.edit = null;
      app.chain = { at: w, dirs: [], lens: [], next: null };
      ui.show();
      return;
    }
    const n = app.chain && (app.chain.dirs.length ? app.chain.next : null) || (app.chain && chainNext(w));
    if (!n) return;
    if (n.close) finishChain(n.close);
    else { app.chain.dirs.push(n.d); app.chain.lens.push(n.len); app.chain.next = null; }
    ui.show();
    return;
  }
  if (d.kind === 'cut') {
    const n = !d.fresh || D(d.p0, w) * view.s > 8 ? cutNext(w) : null;
    if (n) cutCommit(n);
    ui.show();
    return;
  }
  if (d.on) {
    if (d.kind === 'face' || d.kind === 'glued') {
      const Q = M.polyById(app.doc, d.P.id);
      if (Q.x === d.P.x && Q.y === d.P.y) restore(d.before); else setDoc(app.doc, { before: d.before });
    } else if (d.kind === 'rot') {
      restore(d.before);
      app.chk = d.chk0;
      if (d.j) setDoc({ ...app.doc, polys: app.doc.polys.map(p => (p.id === d.P.id ? rotated(d.P, d.j) : p)) });
    }
    else if (d.kind === 'vert' || d.kind === 'mid') vertexDrop(d);
    else if (d.kind === 'poly') { if (D(d.p0, w) * view.s < 30) app.edit = d.P.id; }
    else if (d.kind === 'pill') { if (d.shape) replacePoly(d.P, d.shape); }
    else if (d.kind === 'free' && d.over !== undefined) addGlues([dragGlue(d)]);
    return;
  }
  // a tap
  const at = toScr(w), tap = lastTap;
  lastTap = { at: now, kind: d.kind, g: d.g };
  if (d.kind === 'rot') turn(1);
  else if (d.kind === 'poly') app.edit = d.P.id;
  else if (d.kind === 'mid') setDoc(M.splitEdge(app.doc, app.edit, d.e));
  else if (d.kind === 'vert') return;
  else if (d.kind === 'pill') editLength(d);
  else if (d.kind === 'viol') {
    toast(t('vAngle', { ang: piText(d.v.units, app.doc.F.k) }), toScr(segPts(app.chk.segs[d.i])[0]));
  } else if (d.kind === 'krep') toast(kText(d.v), at);
  else if (d.kind === 'corner') zip(d.c);
  else if (d.kind === 'free') {
    app.sel = null;
    addGlues([M.foldPoint(app.doc.F, app.chk.segs[d.seg], snapFold(app.chk.segs[d.seg], d.u))]);
  }
  else if (d.kind === 'glued') {
    if (tap && tap.g === d.g && now - tap.at < 400 && app.sel && app.sel.g === d.g) { unglue(); lastTap = null; return; }
    app.sel = { g: d.g };
    if (app.genusSegs.has(d.seg)) toast(t('vGenus', app.chk.violations.find(v => v.type === 'genus')), at);
  } else if (d.kind === 'face') app.sel = { p: d.P.id };
  else if (app.sel) app.sel = null;
  else if (app.cutting) {
    if (d.kind === 'empty' && !app.closed) { app.cutting = null; c2.style.cursor = baseCursor(); ui.show(); }
  }
  else if (!app.tool && !app.closed) { app.chain = { at: d.p0, dirs: [], lens: [], next: null }; ui.show(); }
}
c2.addEventListener('pointerup', endPointer);
c2.addEventListener('pointercancel', endPointer);
c2.addEventListener('contextmenu', e => e.preventDefault());
c2.addEventListener('pointerleave', () => { if (app.hover) { unhover(); ui.draw(); } });
// Another pointer outside the board ends what the first one is doing.
document.addEventListener('pointerdown', e => { if (e.target !== c2) dropDrag(); }, true);
function zip(c) {
  if (!app.zipped) { app.zipped = true; store.set('af-zip', '1'); }
  if (lastZip && c === lastZip.c && app.doc === lastZip.doc) {
    const d0 = lastZip.before, { segs } = M.segments(d0), l = M.boundaryLoops(segs).find(x => x.includes(lastZip.B));
    const i = l.indexOf(lastZip.B), pieces = [...l.slice(i), ...l.slice(0, i)].map(j => segs[j]);
    const g = M.zipLoop(d0.F, pieces);
    lastZip = null;
    if (g.length) { app.doc = d0; past.pop(); addGlues(g); }
    return;
  }
  const before = app.doc, p = cornerPt(c);
  addGlues([zipGlue(c)]);
  lastZip = { at: performance.now(), before, B: c.B, doc: app.doc, c, p };
}
function snapHover() {
  if (app.hover && app.hover.kind === 'free') {
    const s = app.chk.segs[app.hover.seg], { F } = app.doc;
    app.hover.su = (F.re(snapFold(s, app.hover.u)) - F.re(s.s)) / F.re(s.len);
  }
}
const CURSOR = {
  rot: 'grab', face: 'grab', vert: 'grab', mid: 'copy', poly: 'pointer', pill: 'pointer', corner: 'pointer', free: 'pointer',
  glued: 'pointer', viol: 'help', krep: 'help', empty: 'crosshair', pen: 'crosshair', cut: 'crosshair', inside: 'default',
};
const PANS = ['empty', 'inside', 'glued', 'corner'];  // with a tool, a drag from here moves the board
function hoverAt(w, e) {
  const { F } = app.doc, h = pick(w, false);
  let tip = '';
  if (h.kind === 'corner') h.cls = app.chk.cls[h.c.B];
  else if (h.kind === 'glued' || h.kind === 'face' || h.kind === 'free') {
    let near = null;
    for (const s of app.chk.segs) {
      const d = D(w, segPts(s)[0]) * view.s;
      if (d < 7 && (!near || d < near.d)) near = { s, d };
    }
    if (near) h.cls = app.chk.cls[near.s.id];
  }
  if (h.cls !== undefined) tip = '∠ ' + piText(app.chk.classes[h.cls].units, F.k);
  else if (h.kind === 'glued') tip = F.show(app.doc.glues[h.g].len);
  else if (h.kind === 'free') tip = F.show(app.chk.segs[h.seg].len);
  app.hover = h;
  snapHover();
  c2.style.cursor = app.space ? 'grab' : (app.tool || app.cutting) && h.kind === 'empty' ? 'default' : CURSOR[h.kind];
  const el = $('tip');
  el.style.display = tip ? 'block' : 'none';
  if (tip) {
    const r = c2.getBoundingClientRect();
    el.textContent = tip;
    el.style.left = e.clientX - r.left + 16 + 'px';
    el.style.top = e.clientY - r.top + 14 + 'px';
  }
  ui.draw();
}
c2.addEventListener('wheel', e => {
  e.preventDefault();
  if ($('elen')) $('elen').blur();
  const r = c2.getBoundingClientRect(), m = [1, 16, c2.clientHeight][e.deltaMode];
  if (e.ctrlKey || e.metaKey) zoomAt([e.clientX - r.left, e.clientY - r.top], Math.exp(-e.deltaY * m * 0.008));
  else { view.x += (e.deltaX * m) / view.s; view.y -= (e.deltaY * m) / view.s; }
  if (!app.drag) unhover();
  ui.draw();
}, { passive: false });
// Safari reports a pinch on a trackpad this way.
let scale = 1;
c2.addEventListener('gesturestart', e => { e.preventDefault(); scale = e.scale; });
c2.addEventListener('gesturechange', e => {
  e.preventDefault();
  if (pts2.size) return;
  const r = c2.getBoundingClientRect();
  zoomAt([e.clientX - r.left, e.clientY - r.top], e.scale / scale);
  scale = e.scale;
  unhover();
  ui.draw();
});
c2.addEventListener('gestureend', e => e.preventDefault());
