// A polygon from single points: the chain of edges drawn so far.
import * as S from '../shape.js';
import { app, view } from './app.js';
import { dot, fan, fill, line, path, stroke, text } from './canvas.js';
import { addPoly } from './document.js';
import { D, along, lerp, placeOn, stepOf, vertsF } from './geometry.js';
import { col } from './theme.js';

const chainPts = () => {
  const { F } = app.doc, out = [app.chain.at];
  let z = F.zero;
  app.chain.dirs.forEach((d, i) => {
    z = F.add(z, F.mul(app.chain.lens[i], F.zeta(d)));
    const f = F.approx(z);
    out.push([app.chain.at[0] + f.re, app.chain.at[1] + f.im]);
  });
  return out;
};
export function drawChain() {
  const { F } = app.doc, v = chainPts(), cur = v[v.length - 1];
  if (F.k <= 24) fan(cur, Array.from({ length: F.N }, (_, d) => d));
  path(v, false);
  stroke(col.accent, 2.5);
  if (app.chain.next) {
    const n = app.chain.next;
    line(cur, n.p, col.accent, 2.5, 0.6);
    if (n.close) { path(n.close.v); fill(col.accent, 0.25); } else text(F.show(n.len), lerp(cur, n.p, 0.5), col.ink, 0, -12);
  }
  v.forEach((p, i) => dot(p, i ? 4 : 6, i ? col.accent : col.panel, col.accent));
}
// next vertex of the drawn chain for pointer position w
export function chainNext(w) {
  const { F } = app.doc, v = chainPts(), cur = v[v.length - 1], n = app.chain.dirs.length, tol = 11 / view.s;
  if (n >= 2 && D(w, v[0]) < tol * 1.3) { const c = closeChain(); if (c) return { p: v[0], close: c }; }
  const d = S.mod(Math.round((Math.atan2(w[1] - cur[1], w[0] - cur[0]) / Math.PI) * F.k), F.N);
  if (n && S.mod(d - app.chain.dirs[n - 1], F.N) === F.k) return null;
  const L = (w[0] - cur[0]) * F.cos[d] + (w[1] - cur[1]) * F.sin[d];
  if (L <= 0) return null;
  let best = null;
  const cand = (len, pr) => {
    const f = F.re(len), e = Math.abs(f - L);
    if (f > 1e-9 && e < pr * tol && (!best || e / pr < best.e)) best = { len, e: e / pr };
  };
  // line up with the earlier vertices along the directions of the edges and their normals
  if (n) {
    const z = S.closing(F, app.chain), dirs = new Set(app.chain.dirs.map(x => x % F.k));
    if (F.k % 2 === 0) for (const x of [...dirs]) dirs.add((x + F.k / 2) % F.k);
    let y = F.zero;
    const pts = [y];
    for (let i = 0; i + 1 < n; i++) pts.push((y = F.add(y, F.mul(app.chain.lens[i], F.zeta(app.chain.dirs[i])))));
    // the exact length only where the one in floats is near
    pts.forEach((p, i) => {
      const x = v[i][0] - cur[0], y = v[i][1] - cur[1];
      for (const e of dirs) {
        const o = S.mod(d - e, F.N);
        if (o % F.k && Math.abs((y * F.cos[e] - x * F.sin[e]) / F.sin[o] - L) < 1.01 * tol)
          cand(F.imRatio(F.mul(F.sub(p, z), F.zeta(-e)), F.zeta(o)), 1);
      }
    });
    for (const l of app.chain.lens) cand(l, 0.8);
  }
  for (const P of app.doc.polys.slice(0, 12)) for (const l of P.lens.slice(0, 12)) cand(l, 0.7);
  if (!best) {
    const st = stepOf();
    best = { len: F.mulQ(st, Math.max(1, Math.round(L / F.re(st))), 1) };
  }
  return { p: along(cur, d, F.re(best.len)), d, len: best.len };
}
export function closeChain() {
  const { F } = app.doc, pts = chainPts();
  const rev = { dirs: app.chain.dirs.map(d => S.mod(d + F.k, F.N)).reverse(), lens: app.chain.lens.slice().reverse() };
  let c = null;
  for (const x of [app.chain, rev]) {
    const m = S.mergeStraight(F, x);
    const s = F.isZero(S.closing(F, m)) ? (S.invalid(F, m) ? null : m) : S.autoClose(F, x.dirs, x.lens);
    if (!s) continue;
    const q = placeOn(s, pts), v = vertsF(F, q);
    if (!c || v.length < c.v.length) c = { shape: q, v };
  }
  return c;
}
export function finishChain(c) { app.chain = null; addPoly(c.shape); }
