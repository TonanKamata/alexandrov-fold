// World and screen coordinates of the document, and small geometry.
import { gcd } from '../field.js';
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, c2, view } from './app.js';

export const stepOf = () => {                      // the power of two that is at least 30 pixels long
  const j = Math.ceil(Math.log2(30 / view.s));
  return j >= 0 ? app.doc.F.mulQ(app.doc.F.one, 2 ** j, 1) : app.doc.F.mulQ(app.doc.F.one, 1, 2 ** -j);
};
export const toScr = ([x, y]) => [c2.clientWidth / 2 + (x - view.x) * view.s, c2.clientHeight / 2 - (y - view.y) * view.s];
export const toWorld = ([x, y]) => [view.x + (x - c2.clientWidth / 2) / view.s, view.y - (y - c2.clientHeight / 2) / view.s];
export const vertsF = (F, P) => S.vertices(F, P).map(z => { const f = F.approx(z); return [f.re + P.x, f.im + P.y]; });
export const ptOf = (P, z) => { const f = app.doc.F.approx(z); return [f.re + P.x, f.im + P.y]; };
export const centroid = v => [0, 1].map(i => v.reduce((a, p) => a + p[i], 0) / v.length);
export const bbox = v => {
  const at = f => [0, 1].map(i => f(...v.map(p => p[i])));
  return { lo: at(Math.min), hi: at(Math.max) };
};
export const D = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
export const lerp = (p, q, u) => [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])];
export function segDist(p, a, b) {
  const l = D(a, b) || 1, x = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (l * l);
  const u = Math.max(0, Math.min(1, x));
  return { d: D(p, lerp(a, b, u)), u };
}
export function inside(p, v) {
  let r = false;
  v.forEach((a, i) => {
    const b = v[(i + 1) % v.length];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  });
  return r;
}
// Translation that puts the shape on as many of the given points as possible.
export function placeOn(shape, pts) {
  const { F } = app.doc, v = vertsF(F, { ...shape, x: 0, y: 0 });
  const cells = new Map(), key = (i, j) => i + ',' + j;   // offsets by their place on a fine grid
  let most = 0;
  for (const p of pts) for (const q of v) {
    const o = [p[0] - q[0], p[1] - q[1]], at = o.map(x => Math.round(x * 1e6)), c = cells.get(key(...at));
    if (c) c.n++;
    else cells.set(key(...at), { o, at, n: 1 });
    most = Math.max(most, c ? c.n : 1);
  }
  let best = null;
  for (const c of cells.values()) {
    if (4 * c.n < most) continue;                  // rounding may split an offset over four cells
    let n = 0;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) n += cells.get(key(c.at[0] + i, c.at[1] + j))?.n ?? 0;
    if (!best || n > best.n) best = { n, o: c.o };
  }
  return { ...shape, x: best.o[0], y: best.o[1] };
}
export const newId = () => { let i = 1; while (app.doc.polys.some(p => p.id === 'P' + i)) i++; return 'P' + i; };
export const piText = (u, k) => {
  const d = gcd(u, k) || 1, n = u / d, m = k / d;
  return (n === 1 ? '' : n) + 'π' + (m === 1 ? '' : '/' + m);
};
export const along = (a, dir, l) => [a[0] + l * app.doc.F.cos[dir], a[1] + l * app.doc.F.sin[dir]];
const segStart = s => ptOf(M.polyById(app.doc, s.p), s.pos);
export const segPts = s => {
  const a = segStart(s);
  return [a, along(a, s.dir, app.doc.F.re(s.len))];
};
export const nodePt = o => {                       // {v: segment}: its start, or {s: segment, at}
  if (o.v !== undefined) return segStart(app.chk.segs[o.v]);
  const s = app.chk.segs[o.s];
  return along(segStart(s), s.dir, app.doc.F.re(o.at));
};
export const smooth = u => u * u * (3 - 2 * u);
export function hitPoly(w) {
  for (const P of app.doc.polys.slice().reverse()) if (inside(w, app.floats.get(P.id))) return P;   // the uppermost
  return null;
}
export function rotated(P, j) {
  const { F } = app.doc, c = centroid(vertsF(F, P)), s = S.rotate(F, P, j), v = centroid(vertsF(F, { ...s, x: 0, y: 0 }));
  return { ...P, ...s, x: c[0] - v[0], y: c[1] - v[1] };
}
export const zoomTo = s => { view.s = Math.max(4, Math.min(1500, s)); };
export function zoomAt([x, y], f) {
  const a = toWorld([x, y]);
  zoomTo(view.s * f);
  const b = toWorld([x, y]);
  view.x += a[0] - b[0];
  view.y += a[1] - b[1];
}
