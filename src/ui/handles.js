// The marks that can be grabbed: corners to zip, the rotation handle, the marks of the selection.
import * as M from '../model.js';
import { app, g2, may, view } from './app.js';
import { FONT } from './canvas.js';
import { still } from './dom.js';
import { fold3 } from './folding.js';
import { D, along, centroid, lerp, segPts, toScr, toWorld, vertsF } from './geometry.js';

// until the first zip the corner handles move a little
export const teach = () => may('glue') && !still.matches && !app.zipped && app.chk && app.chk.loops.length > 0
  && fold3.t === 0 && !app.chain && !app.stroke;
// the edges of a polygon that is being changed do not fit its new outline
export const moved = id => (app.drag && app.drag.Q && app.drag.Q.id === id) || (app.fly && app.fly.id === id);
export const FLY = 380;                            // milliseconds
export const vertexOut = i => {                    // unit vector from a corner to the outside, in pixels
  const s = app.chk.segs[i], [a] = segPts(s), p = cornerAt(i), l = D(a, p.p) || 1;
  return [-(p.p[0] - a[0]) / l, (p.p[1] - a[1]) / l];
};
export function kreportPts(v) {
  const f = app.floats.get(v.p), P = M.polyById(app.doc, v.p);
  if (v.type === 'angle') return [f[v.v]];
  if (v.type === 'length') return [f[v.e], f[(v.e + 1) % f.length]];
  return [along(f[v.e], P.dirs[v.e], app.doc.F.re(v.s))];
}
export function corners() {                        // zip handles: starts of free pieces
  const out = [];
  if (app.chk) for (const l of app.chk.loops) l.forEach((i, j) => out.push({ B: i, A: l[(j + l.length - 1) % l.length] }));
  return out;
}
// a point a little inside, on the bisector; m: room around it in pixels
export function cornerAt(i) {
  const s = app.chk.segs[i], [a, b] = segPts(s), [p] = segPts(app.chk.segs[s.prev]);
  const to = q => [(q[0] - a[0]) / D(a, q), (q[1] - a[1]) / D(a, q)], u = to(b), w = to(p);
  let m = [u[0] + w[0], u[1] + w[1]], n = Math.hypot(...m);
  if (n < 1e-6) { m = [-u[1], u[0]]; n = 1; }
  if (u[0] * w[1] - u[1] * w[0] < -1e-9) m = [-m[0], -m[1]];
  const room = Math.min(D(a, b), D(a, p)) * view.s, r = Math.min(13, 0.3 * room);
  return {
    p: [0, 1].map(j => a[j] + ((m[j] / n) * r) / view.s),
    r: Math.max(2.2, Math.min(5.5, 0.16 * room)),
    hit: Math.max(6, r),
  };
}
export const cornerPt = c => cornerAt(c.B).p;
export const zipGlue = c => {
  const A = app.chk.segs[c.A], B = app.chk.segs[c.B];
  const { F } = app.doc;
  return A.id === B.id ? M.foldPoint(F, A, F.add(A.s, F.mulQ(A.len, 1, 2))) : M.zipStep(F, A, B);
};
// the gluing that a drag from edge to edge would make
export function dragGlue(d) {
  const { segs } = app.chk, A = segs[d.seg], B = segs[d.over];
  const AB = M.nextFree(segs, A.id) === B.id, BA = M.nextFree(segs, B.id) === A.id;
  let endA = d.u > 0.5, endB = d.ou > 0.5;
  if (AB !== BA) { endA = AB; endB = !AB; }
  return M.glueSegments(app.doc.F, A, B, endA, endB);
}
// an arc from one side of a gluing to the other, away from the middle of the board
export function arcOf(g) {
  const x = app.chk.segs.filter(s => s.glue === g).map(s => lerp(...segPts(s), 0.5));
  if (x.length !== 2) return null;
  const [p, q] = x, l = D(p, q) || 1e-9, m = lerp(p, q, 0.5), c = centroid([...app.floats.values()].flat());
  let n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
  if ((m[0] - c[0]) * n[0] + (m[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
  const h = Math.max(0.35 * l, 44 / view.s);
  return { p, q, c: [m[0] + n[0] * h, m[1] + n[1] * h], top: [m[0] + (n[0] * h) / 2, m[1] + (n[1] * h) / 2] };
}
export function rotHandle(P) {
  const v = app.floats.get(P.id), c = centroid(v), [x, y] = toScr([c[0], Math.max(...v.map(p => p[1])) + 48 / view.s]);
  return { c, h: toWorld([x, Math.max(76, y)]) };
}
export function pills() {                          // lengths, in screen coordinates
  if (!app.sel || !app.sel.p) return [];
  const { F } = app.doc, Q = app.drag && app.drag.Q, out = [];
  const v = Q ? vertsF(F, Q) : app.floats.get(app.sel.p), { lens } = Q || M.polyById(app.doc, app.sel.p);
  g2.font = FONT;
  v.forEach((p, e) => {
    const a = toScr(p), b = toScr(v[(e + 1) % v.length]), l = D(a, b);
    if (l < 26) return;
    const n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];   // outside
    const s = F.show(lens[e]), w = g2.measureText(s).width + 14, h = 22;
    const r = (Math.abs(n[0]) * w + Math.abs(n[1]) * h) / 2, m = lerp(a, b, 0.5), k = r + 9;
    out.push({ e, s, n, r, w, h, x: m[0] + n[0] * k, y: m[1] + n[1] * k });
  });
  return out;
}
