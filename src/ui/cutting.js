// Cutting a polygon apart: the polyline drawn so far, and the cut.
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, g2, view } from './app.js';
import { dot, fan, outline, path, stroke, text } from './canvas.js';
import { setDoc } from './document.js';
import { D, along, inside, lerp, newId, ptOf, segDist, stepOf } from './geometry.js';
import { col } from './theme.js';

const SNAP = 14;                                   // pixels

const cutZ = () => {                               // the vertices of the polyline
  const { F } = app.doc, out = [app.cut.z];
  app.cut.dirs.forEach((d, i) => out.push(F.add(out[i], F.mul(app.cut.lens[i], F.zeta(d)))));
  return out;
};
const cutPts = () => cutZ().map(z => ptOf(M.polyById(app.doc, app.cut.p), z));
const cutDirs = () => {                            // directions that the next edge can take
  const { F } = app.doc, { p, A, dirs } = app.cut;
  if (!dirs.length) return S.inward(F, M.polyById(app.doc, p), A.e, A.s);
  const back = S.mod(dirs[dirs.length - 1] + F.k, F.N);
  return Array.from({ length: F.N }, (_, d) => d).filter(d => d !== back);
};
// the place on an outline where a cut can start, next to the pointer
export function cutStart(w, T) {
  const { F } = app.doc;
  let b = null;
  for (const P of app.doc.polys) {
    if (app.cutting && P.id !== app.cutting) continue;
    const v = app.floats.get(P.id), n = v.length, bias = inside(w, v) ? 0.6 : 0;
    v.forEach((p, e) => {
      const { d, u } = segDist(w, p, v[(e + 1) % n]), px = d * view.s - bias;
      if (px < SNAP + T && (!b || px < b.px)) b = { P, e, px, u: u * F.re(P.lens[e]) };
    });
  }
  if (!b) return null;
  const { P, e } = b, n = P.dirs.length, l = P.lens[e], step = F.mulQ(stepOf(), 1, 2), list = [];
  const put = (s, pr) => {
    if (F.sgnRe(s) >= 0 && F.cmp(s, l) <= 0) list.push({ s, d: Math.abs(F.re(s) - b.u) * view.s - pr });
  };
  put(F.zero, 8);
  put(l, 8);
  put(F.mulQ(l, 1, 2), 3);
  put(F.mulQ(step, Math.round(b.u / F.re(step)), 1), 0);
  for (const s of app.chk.segs) if (s.p === P.id && s.e === e) put(s.s, 5);
  list.sort((x, y) => x.d - y.d);
  for (const { s } of list) {
    const A = F.eq(s, l) ? { e: (e + 1) % n, s: F.zero } : { e, s };
    if (!S.inward(F, P, A.e, A.s).length) continue;
    const z = F.add(S.vertices(F, P)[A.e], F.mul(A.s, F.zeta(P.dirs[A.e])));
    return { p: P.id, A, z, pt: ptOf(P, z) };
  }
  return null;
}
// next point of the cut for pointer position w; end: it lies on the outline, r: the result
export function cutNext(w) {
  const { F } = app.doc, { p, A, dirs, lens } = app.cut, P = M.polyById(app.doc, p);
  const z = cutZ().pop(), cur = ptOf(P, z), a = Math.atan2(w[1] - cur[1], w[0] - cur[0]);
  const off = d => { const x = a - (d * Math.PI) / F.k; return Math.abs(Math.atan2(Math.sin(x), Math.cos(x))); };
  const d = cutDirs().sort((x, y) => off(x) - off(y))[0], L = D(w, cur) * Math.cos(off(d));
  if (off(d) > Math.PI / 2 || L * view.s < 8) return null;
  const h = S.rayHit(F, P, z, d);
  if (!h) return null;
  const to = len => along(cur, d, F.re(len));
  if (L > F.re(h.t) - SNAP / view.s) {
    const line = { dirs: [...dirs, d], lens: [...lens, h.t] };
    const r = M.cutPoly(app.doc, p, A, { e: h.e, s: h.s }, line, newId());
    return r && { p: to(h.t), d, len: h.t, end: true, r };
  }
  // in the inside: lined up with a vertex, or a multiple of the step
  const v = S.vertices(F, P), lines = new Set(P.dirs.map(x => x % F.k));
  if (F.k % 2 === 0) for (const x of [...lines]) lines.add((x + F.k / 2) % F.k);
  let best = null;
  const put = (len, pr) => {
    const e = Math.abs(F.re(len) - L) * view.s - pr;
    if (F.sgnRe(len) > 0 && F.cmp(len, h.t) < 0 && (!best || e < best.e)) best = { len, e };
  };
  const st = F.mulQ(stepOf(), 1, 2);
  put(F.mulQ(st, Math.max(1, Math.round(L / F.re(st))), 1), 0);
  for (const q of v.slice(0, 24)) for (const e of lines) if (S.mod(d - e, F.k) !== 0)
    put(F.imRatio(F.mul(F.sub(q, z), F.zeta(-e)), F.zeta(d - e)), 5);
  return best && { p: to(best.len), d, len: best.len };
}
export function cutCommit(n) {
  if (!n.end) { app.cut.dirs.push(n.d); app.cut.lens.push(n.len); app.cut.next = null; return; }
  // move the new part a little away
  const { doc: d, parts, first } = n.r, { id } = d.polys.find(q => !app.floats.has(q.id));
  const a = cutPts()[0], b = n.p, l = D(a, b) || 1;
  const g = ((parts[0] === id ? 18 : -18) / view.s) / l, all = d.glues.map((_, i) => i).slice(first);
  app.sel = all.length > 1 ? { g: first, all } : { g: first };
  const away = q => ({ ...q, x: q.x + g * (b[1] - a[1]), y: q.y - g * (b[0] - a[0]) });
  setDoc({ ...d, polys: d.polys.map(q => (q.id === id ? away(q) : q)) });
}
export function drawCut() {
  const { F } = app.doc;
  if (app.cutting) { path(app.floats.get(app.cutting)); outline(); }
  if (!app.cut) {
    if (app.hover && app.hover.kind === 'cut' && !app.drag) dot(app.hover.start.pt, 6, col.panel, col.accent);
    return;
  }
  const v = cutPts(), cur = v[v.length - 1], n = app.cut.next;
  if (F.k <= 24 && !(n && n.end)) fan(cur, cutDirs());
  g2.setLineDash([7, 6]);
  path(n ? [...v, n.p] : v, false);
  stroke(col.accent, 2.8);
  g2.setLineDash([]);
  if (n) {
    text(F.show(n.len), lerp(cur, n.p, 0.5), col.ink, 0, -12);
    dot(n.p, n.end ? 6 : 4, n.end ? col.accent : col.panel, col.accent);
  }
  v.forEach((p, i) => dot(p, i ? 4 : 6, i ? col.accent : col.panel, col.accent));
}
