// Changes of the document, undo and redo.
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, c2, drawing, future, may, past, t, toast, toolRow, ui, view } from './app.js';
import { startRest } from './completion.js';
import { $, still, store } from './dom.js';
import { fitView, fold3 } from './folding.js';
import { centroid, lerp, newId, rotated, smooth, toScr, vertsF } from './geometry.js';
import { startRun } from './live.js';
import { tints } from './theme.js';

// What follows from a document.  Throws if it is not one, and changes nothing.
function digest(doc) {
  const { F } = doc, j = M.toJSON(doc);
  const sig = JSON.stringify({ ...j, polygons: j.polygons.map(p => ({ ...p, x: 0, y: 0 })) });
  const n = { doc, sig, text: JSON.stringify(j), chk: null, genusSegs: new Set() };
  n.floats = floatsOf(doc);
  n.areas = new Map(doc.polys.map(P => [P.id, S.area(F, P)]));
  if (sig === app.sig) return n;                   // only moved
  n.chk = M.check(doc);
  if (n.chk.violations.some(v => v.type === 'genus')) {
    const G = new Set(M.genusGlues(doc));
    for (const x of n.chk.segs) if (G.has(x.glue)) n.genusSegs.add(x.id);
  }
  return n;
}
// The document set aside when a link opened another one over it (see openLinked in main.js), or
// null.  One place: a linked document that was not edited is not worth keeping, so several links
// in a row do not push out what was drawn before the first.
const textOf = doc => JSON.stringify(M.toJSON(doc));
export const aside = () => store.get('af-before-link');
export function openLink(text, keep) {
  const now = textOf(app.doc), d = readDoc(text), linked = textOf(d);
  if (keep && now !== linked && now !== store.get('af-linked')) store.set('af-before-link', now);
  setDoc(d);
  store.set('af-linked', linked);
}
export function swapAside() {                      // nothing is lost: what is open now is set aside
  const d = readDoc(aside());
  store.set('af-before-link', textOf(app.doc));
  app.sel = app.edit = app.chain = app.cut = app.cutting = null;
  setDoc(d);
}
const floatsOf = doc => new Map(doc.polys.map(P => [P.id, vertsF(doc.F, P)]));
let unsaved = false;                               // it has been said that nothing can be stored
function adopt(n) {
  app.kreport = null;
  app.fly = app.cut = app.cutting = null;
  if (n.doc.F !== app.doc.F) app.chain = null;      // its lengths belong to the other field
  app.hover = null;
  $('tip').style.display = 'none';
  app.doc = n.doc; app.floats = n.floats; app.areas = n.areas;
  if (app.sel && app.sel.p && !app.floats.has(app.sel.p)) app.sel = null;
  if (app.edit && !app.floats.has(app.edit)) app.edit = null;
  if (app.sel && app.sel.g !== undefined && app.sel.g >= app.doc.glues.length) app.sel = null;
  if (!store.set('af-doc', n.text) && !unsaved) { unsaved = true; toast(t('noStore')); }
  if (n.chk) {
    app.sig = n.sig; app.chk = n.chk; app.genusSegs = n.genusSegs;
    startRun();
    startRest();
  } else fold3.reset();
  app.tint = tints();
  ui.show(); ui.draw(); ui.refill();
}
export function setDoc(d, opt = {}) {
  let n;
  try { n = digest(d); } catch (e) {
    if (opt.before) restore(opt.before);
    throw e;
  }
  if (!opt.noUndo) { past.push(opt.before || app.doc); if (past.length > 200) past.shift(); future.length = 0; }
  adopt(n);
}
export const refresh = (d = app.doc) => adopt(digest(d));
// A document from the text of a file or of the storage; throws if it is not one.
const MAX_TEXT = 5e6;
export function readDoc(text) {
  if (text.length > MAX_TEXT) throw new Error('too long');
  return M.fromJSON(JSON.parse(text));
}
export function replacePoly(P, shape, opt = {}) {  // new shape for polygon P; drop gluings that no longer fit
  const changed = new Set();
  if (shape.dirs.length !== P.dirs.length || opt.all) P.dirs.forEach((_, e) => changed.add(P.id + ':' + e));
  else P.lens.forEach((l, e) => { if (!app.doc.F.eq(l, shape.lens[e])) changed.add(P.id + ':' + e); });
  const glues = M.dropGlues(app.doc, changed), n = app.doc.glues.length - glues.length;
  const Q = { id: P.id, dirs: shape.dirs, lens: shape.lens, x: shape.x, y: shape.y };
  setDoc({ ...app.doc, polys: app.doc.polys.map(p => (p === P ? Q : p)), glues }, opt);
  if (n) toast(t('dropped', n));
}
export function addPoly(shape) {
  const P = { id: newId(), dirs: shape.dirs, lens: shape.lens, x: shape.x, y: shape.y };
  app.sel = may('select') ? { p: P.id } : null;
  app.edit = drawing() ? P.id : null;
  setDoc({ ...app.doc, polys: [...app.doc.polys, P] });
}
export function addGlues(gs) {
  gs = gs.filter(Boolean);
  if (gs.length) { app.sel = null; setDoc({ ...app.doc, glues: [...app.doc.glues, ...gs] }); }
}
export function unglue() {
  const off = app.sel.all || [app.sel.g];
  app.sel = null;
  setDoc({ ...app.doc, glues: app.doc.glues.filter((_, j) => !off.includes(j)) });
}
// The two polygons of the selected gluing as one, if that is a simple polygon.
let joinKey = [], joinVal = null;
export function joined() {
  if (!app.sel || app.sel.g === undefined) return null;
  if (joinKey[0] !== app.doc || joinKey[1] !== app.sel.g) {
    joinKey = [app.doc, app.sel.g];
    joinVal = M.joinPolys(app.doc, app.sel.g);
  }
  return joinVal;
}
// The whole board if some corner of the polygon is off it or under the buttons.
export function showPoly(id) {
  const W = c2.clientWidth - 12, H = c2.clientHeight - 64 - toolRow();
  if (app.floats.get(id).map(toScr).some(([x, y]) => x < 12 || x > W || y < 56 || y > H)) fitView();
}
export function join() {
  const r = joined();
  if (!r) return;
  const { F } = app.doc, a = app.floats.get(r.moved.id), b = vertsF(F, r.moved), c = r.turn > F.k ? r.turn - F.N : r.turn;
  const f = {
    id: r.id, fixed: app.floats.get(r.id), a, ca: centroid(a), cb: centroid(b), angle: (c * Math.PI) / F.k,
    colors: [r.id, r.moved.id].map(p => app.tint.get(p)), t0: performance.now(),
  };
  app.sel = null; app.joinShown = false;
  setDoc(r.doc);
  showPoly(r.id);
  if (!still.matches) { app.fly = f; ui.draw(); }
}
export function flyShape(u) {
  const x = app.fly.angle * smooth(u), [p, q] = lerp(app.fly.ca, app.fly.cb, smooth(u));
  return app.fly.a.map(v => {
    const d = [v[0] - app.fly.ca[0], v[1] - app.fly.ca[1]];
    return [p + d[0] * Math.cos(x) - d[1] * Math.sin(x), q + d[0] * Math.sin(x) + d[1] * Math.cos(x)];
  });
}
export function removePoly() {
  const id = app.sel.p;
  app.sel = null;
  const polys = app.doc.polys.filter(p => p.id !== id), glues = app.doc.glues.filter(g => g.a.p !== id && g.b.p !== id);
  setDoc({ ...app.doc, polys, glues });
}
export function duplicate() {
  const P = M.polyById(app.doc, app.sel.p), d = 34 / view.s;
  addPoly({ ...P, x: P.x + d, y: P.y - d });
}
export function mirror() {
  const P = M.polyById(app.doc, app.sel.p), s = S.mirror(app.doc.F, P);
  const a = centroid(app.floats.get(P.id)), v = centroid(vertsF(app.doc.F, { ...s, x: 0, y: 0 }));
  replacePoly(P, { ...s, x: a[0] - v[0], y: a[1] - v[1] }, { all: true });
}
export function turn(j) {
  const P = M.polyById(app.doc, app.sel.p);
  setDoc({ ...app.doc, polys: app.doc.polys.map(p => (p === P ? rotated(P, j) : p)) });
}
// During a drag these only put everything back.
export function dropDrag() {
  if (!app.drag && !app.stroke) return false;
  cancelDrag();
  ui.draw();
  return true;
}
export function undo() {
  if (dropDrag()) return;
  const c = app.chain || app.cut;
  if (c) {
    if (c.dirs.length) { c.dirs.pop(); c.lens.pop(); c.next = null; } else app.chain = app.cut = null;
    ui.show(); ui.draw();
  } else go(past, future);
}
export function redo() {
  if (dropDrag() || !future.length) return;
  app.chain = null;
  go(future, past);
}
function go(from, to) {
  if (!from.length) return;
  const n = digest(from[from.length - 1]);
  to.push(app.doc);
  from.pop();
  if (app.sel && app.sel.g !== undefined) app.sel = null;      // its number means another gluing
  adopt(n);
}
export function restore(doc) { app.doc = doc; app.floats = floatsOf(doc); }
export function cancelDrag() {                     // put everything back
  const d = app.drag;
  if (d && d.fresh) app.cut = null;
  if (d && d.before) {
    restore(d.before);
    if (d.chk0) app.chk = d.chk0;
  }
  app.drag = null; app.stroke = null;
}
export function live(Q, turned) {                  // temporary position while dragging
  app.doc = { ...app.drag.before, polys: app.drag.before.polys.map(p => (p.id === Q.id ? Q : p)) };
  app.floats.set(Q.id, vertsF(app.doc.F, Q));
  if (turned) app.chk = M.check(app.doc);
}
