// What is under the pointer.
import * as M from '../model.js';
import { app, cutOn, drawing, may, view } from './app.js';
import { cutStart } from './cutting.js';
import { D, hitPoly, inside, lerp, segDist, segPts, stepOf, toScr } from './geometry.js';
import { cornerAt, corners, kreportPts, pills, rotHandle } from './handles.js';
import { pickEdit } from './vertices.js';

export function hitSeg(w, touch, free) {
  let best = null;
  for (const s of app.chk.segs) {
    if (free && s.mate >= 0) continue;
    const { d, u } = segDist(w, ...segPts(s)), px = d * view.s - (inside(w, app.floats.get(s.p)) ? 0.6 : 0);
    const tol = Math.min(11, 0.18 * Math.sqrt(app.areas.get(s.p)) * view.s) * (touch || free ? 1.3 : 1);
    if (px < Math.max(4, tol) && (!best || px < best.d)) best = { seg: s.id, d: px, u };
  }
  return best;
}
function hitCorner(w) {
  let b = null;
  for (const c of corners()) {
    const q = cornerAt(c.B), d = D(w, q.p) * view.s;
    if (d < q.hit && (!b || d < b.d)) b = { c, d };
  }
  return b;
}
export function pick(w, touch) {
  const [x, y] = toScr(w), T = touch ? 6 : 0;
  if (drawing()) return pickEdit(w, T) || { kind: 'pen' };
  if (cutOn()) {
    const start = cutStart(w, T);
    return start ? { kind: 'cut', start } : { kind: hitPoly(w) ? 'inside' : 'empty' };
  }
  if (app.sel && app.sel.p) {
    const { h } = rotHandle(M.polyById(app.doc, app.sel.p));
    if (D(w, h) * view.s < 15 + T) return { kind: 'rot' };
    const on = (z, c, l) => Math.abs(z - c) < l / 2 + 2 + T / 2, q = pills().find(l => on(x, l.x, l.w) && on(y, l.y, l.h));
    if (q) return { kind: 'pill', e: q.e, at: [q.x, q.y] };
  }
  const c = may('glue') ? hitCorner(w) : null, dc = c ? c.d : 1e9;
  for (const v of app.chk.violations) if (v.type === 'angle')
    for (const i of v.corners) {
      const d = D(w, segPts(app.chk.segs[i])[0]) * view.s;
      if (d < 11 + T && d < dc) return { kind: 'viol', v, i };
    }
  if (app.kreport)
    for (const v of app.kreport.violations) {
      const p = kreportPts(v), d = (p.length === 1 ? D(w, p[0]) : segDist(w, ...p).d) * view.s;
      if (d < 11 + T) return { kind: 'krep', v, p: p[0] };
    }
  if (c) return { kind: 'corner', c: c.c };
  if (app.tool === 'select' && app.sel && app.sel.p) {         // an edge of the selected polygon
    const v = app.floats.get(app.sel.p), n = v.length, size = Math.sqrt(app.areas.get(app.sel.p)) * view.s;
    const tol = Math.max(4, Math.min(9, 0.14 * size) + T / 2);
    let b = null;
    v.forEach((p, e) => {
      const { d } = segDist(w, p, v[(e + 1) % n]);
      if (d * view.s < tol && (!b || d < b.d)) b = { e, d };
    });
    if (b) return { kind: 'pill', e: b.e, at: toScr(lerp(v[b.e], v[(b.e + 1) % n], 0.5)) };
  }
  const s = may('glue') ? hitSeg(w, touch) : null;
  if (s) {
    const g = app.chk.segs[s.seg].glue;
    return { kind: g < 0 ? 'free' : 'glued', seg: s.seg, u: s.u, g };
  }
  const P = may('select') ? hitPoly(w) : null;
  return P ? { kind: 'face', P } : { kind: 'empty' };
}
export const snapFold = (s, u) => {                // snapped offset on segment s for the fold point
  const { F } = app.doc, l = F.re(s.len), tol = 9 / view.s, half = F.add(s.s, F.mulQ(s.len, 1, 2));
  if (Math.abs(u - 0.5) * l < tol) return half;
  const st = F.mulQ(stepOf(), 1, 2), m = Math.round((F.re(s.s) + u * l) / F.re(st)), at = F.mulQ(st, m, 1);
  return F.cmp(at, s.s) > 0 && F.cmp(at, F.add(s.s, s.len)) < 0 ? at : half;
};
