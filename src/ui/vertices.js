// The vertices of the polygon being edited.
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, g2, t, toast, view } from './app.js';
import { dot, line, path, stroke, strokeScr, text } from './canvas.js';
import { setDoc } from './document.js';
import { D, hitPoly, lerp, segDist, stepOf, toScr, vertsF } from './geometry.js';
import { col } from './theme.js';

const MID = 44;                                    // an edge of this length in pixels has a mark in the middle
export function editMarks() {                      // {verts: [{i, p, r}], mids: [{e, p}]}
  const v = app.floats.get(app.edit), n = v.length, len = v.map((p, e) => D(p, v[(e + 1) % n]) * view.s);
  const room = i => 0.35 * Math.min(len[i], len[(i + n - 1) % n]);
  return {
    verts: v.map((p, i) => ({ i, p, r: Math.max(6, Math.min(12, room(i))) })),
    mids: v.map((p, e) => ({ e, p: lerp(p, v[(e + 1) % n], 0.5) })).filter(m => len[m.e] >= MID),
  };
}
export function pickEdit(w, T) {
  if (app.edit) {
    const { verts, mids } = editMarks();
    let b = null;
    for (const m of [...verts, ...mids]) {
      const d = D(w, m.p) * view.s;
      if (d < (m.r || 10) + T && (!b || d < b.d)) b = { m, d };
    }
    if (b) return b.m.r ? { kind: 'vert', i: b.m.i } : { kind: 'mid', e: b.m.e };
  }
  let P = hitPoly(w), d = 6 + T;
  if (!P)
    for (const R of app.doc.polys) {
      const v = app.floats.get(R.id);
      v.forEach((p, e) => { const x = segDist(w, p, v[(e + 1) % v.length]).d * view.s; if (x < d) { d = x; P = R; } });
    }
  return P ? { kind: 'poly', P } : null;
}
// The vertex follows the pointer on the places that it can have. Its neighbours stay if k >= 4;
// else its two edges move parallel to themselves. With the freehand tool it goes anywhere and the
// polygon is fitted to it.
export function vertexStart(d) {
  if (d.kind === 'mid') { d.base = M.splitEdge(app.doc, app.edit, d.e); d.i = d.e + 1; } else d.base = app.doc;
  const { F } = app.doc, P = M.polyById(d.base, app.edit), v = vertsF(F, P), n = v.length, half = F.mulQ(stepOf(), 1, 2);
  d.P = P;
  d.v = v[d.i];
  d.ends = [v[(d.i + n - 1) % n], v[(d.i + 1) % n]];
  d.straight = P.dirs[(d.i + n - 1) % n] === P.dirs[d.i];
  d.spots = F.k >= 3 && app.tool === 'draw' ? S.vertexSpots(F, P, d.i, half) : [];
  d.spots = d.spots.map(s => ({ ...s, at: [s.at[0] + P.x, s.at[1] + P.y] }));
  d.fixed = F.k >= 4 && !!bestSpot(d, d.v, s => D(s.at, d.v) > 1e-6);
  d.best = null;
  d.free = app.tool === 'free';
}
const spotOk = (d, s) => (s.res === undefined ? (s.res = S.moveToSpot(app.doc.F, d.P, d.i, s)) : s.res);
const nearest = (spots, w) => spots.map(s => [s, D(s.at, w)]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
function bestSpot(d, w, f = () => true) {
  return nearest(d.spots.filter(f), w).slice(0, d.fixed === undefined ? 400 : 40).find(s => spotOk(d, s)) || null;
}
export function vertexDrag(d, w) {
  const { F } = app.doc, P = d.P, n = P.dirs.length, px = p => D(p, q) * view.s;
  const q = [w[0] - d.p0[0] + d.v[0], w[1] - d.p0[1] + d.v[1]], h = [q[0] - d.v[0], q[1] - d.v[1]];
  let r = null;                                    // null: back to where it was
  const over = d.ends.some(p => px(p) < 10), half = F.mulQ(stepOf(), 1, 2);
  const gone = over && (S.removeVertex(F, P, d.i) || (d.free && S.fitVertex(F, P, d.i, null, half)));
  const f = F.re(half), m = x => Math.round(x / f), L = x => F.mulQ(half, x, 1);
  const jog = () => {                              // a straight vertex leaves its line
    const c = P.dirs[d.i], t = h[0] * F.cos[c] + h[1] * F.sin[c], y = h[1] * F.cos[c] - h[0] * F.sin[c];
    const j = t > 0 ? Math.floor(F.k / 2) : Math.ceil(F.k / 2), e = S.mod(c + (y > 0 ? j : -j), F.N);
    const R = m(Math.abs(y) / Math.abs(F.sin[j])), T = t - R * f * F.cos[j], x = Math.abs(T) * view.s < 10 ? 0 : m(T);
    return R || x ? S.jogVertex(F, P, d.i, L(x), L(R), e) || undefined : null;
  };
  d.q = q;
  if (gone) r = gone;
  else if (d.free) {
    if (px(d.v) >= 4) {
      const far = x => (x ? px([x.at[0] + P.x, x.at[1] + P.y]) : Infinity), J = d.straight && jog();
      r = S.fitVertex(F, P, d.i, [q[0] - P.x, q[1] - P.y], half) || undefined;
      if (far(J) + 12 < far(r)) r = J;
    }
  } else if (d.fixed) {
    const s = bestSpot(d, q);
    if (s && px(s.at) < px(d.v) && D(s.at, d.v) > 1e-6) r = s.res;
  } else {
    const near = bestSpot(d, q, s => px(s.at) < 14), c = P.dirs[d.i], b = P.dirs[(d.i + n - 1) % n];
    if (near) r = near.res;
    else if (d.straight) r = jog();
    else {
      const det = F.cos[b] * F.sin[c] - F.sin[b] * F.cos[c];
      const x = m((h[0] * F.sin[c] - h[1] * F.cos[c]) / det), y = m((F.cos[b] * h[1] - F.sin[b] * h[0]) / det);
      if (x || y) r = S.slideVertex(F, P, d.i, L(x), L(y)) || undefined;
    }
  }
  if (r === undefined) return;                     // impossible: the last shape stays
  d.best = r;
  if (r && r.shape.dirs.join() === P.dirs.join() && r.shape.lens.every((l, j) => F.eq(l, P.lens[j]))) r = d.best = null;
  if (!r) { d.Q = P; return; }
  const z = F.approx(S.vertices(F, r.shape)[r.i]);
  d.Q = { ...P, ...r.shape, x: P.x + r.at[0] - z.re, y: P.y + r.at[1] - z.im };
}
export function vertexDrop(d) {
  const out = d.best ? M.reshape(d.base, d.P, d.Q, d.best.map) : d.base, n = d.base.glues.length - out.glues.length;
  if (out === app.doc) return;
  setDoc(out);
  if (n) toast(t('dropped', n));
}
export function drawEdit() {
  if (app.chain || app.stroke) return;
  const near = !app.drag && app.hover && app.hover.kind === 'poly' ? app.hover.P.id : null;
  if (near && near !== app.edit && app.floats.has(near)) {
    const v = app.floats.get(near);
    path(v);
    g2.globalAlpha = 0.5;
    stroke(col.accent, 3);
    g2.globalAlpha = 1;
    for (const p of v) dot(p, 4.5, col.panel, col.accent);
  }
  if (!app.edit) return;
  const on = (k, i) => [app.drag, app.hover].some(h => h && h.kind === k && (k === 'vert' ? h.i : h.e) === i);
  if (!app.drag || !app.drag.on) {
    const { verts, mids } = editMarks();
    for (const m of mids) {
      const [x, y] = toScr(m.p), c = on('mid', m.e) ? col.accent : col.sub;
      dot(m.p, on('mid', m.e) ? 9 : 7, col.panel, c, 1.5);
      strokeScr([[x - 3.2, y], [x + 3.2, y]], c, 1.6);
      strokeScr([[x, y - 3.2], [x, y + 3.2]], c, 1.6);
    }
    for (const m of verts) {
      const a = on('vert', m.i);
      dot(m.p, a ? 8 : 6.5, a ? col.accent : col.panel, col.accent, 2.4);
    }
    return;
  }
  if (!app.drag.Q) return;
  const { F } = app.doc, { Q, best } = app.drag, v = vertsF(F, Q), n = v.length, i = best ? best.i : app.drag.i;
  path(v);
  stroke(col.accent, 3);
  if (app.drag.free) {                             // the vertex under the pointer, not fitted
    for (const p of app.drag.ends) line(p, app.drag.q, col.accent, 1.6, 0.55, [5, 5]);
    dot(app.drag.q, 4.5, col.accent);
  }
  if (app.drag.fixed) {
    const c = [app.drag.p[0] - app.drag.p0[0] + app.drag.v[0], app.drag.p[1] - app.drag.p0[1] + app.drag.v[1]];
    for (const s of nearest(app.drag.spots, c).slice(0, 40)) if (spotOk(app.drag, s)) dot(s.at, 2.6, col.accent);
  }
  v.forEach((p, j) => { if (j !== i || n < app.drag.P.dirs.length) dot(p, 3.5, col.panel, col.accent); });
  if (n < app.drag.P.dirs.length) return;
  for (const e of [(i + n - 1) % n, i]) {
    const a = v[e], b = v[(e + 1) % n], l = D(a, b) || 1, [x, y] = [0, 1].map(j => ((b[j] - a[j]) / l) * 18);
    if (l * view.s > 26) text(F.show(Q.lens[e]), lerp(a, b, 0.5), col.ink, y, x);
  }
  dot(v[i], 8, col.accent, col.panel);
}
