import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
import { meshOf, flatRim, applyFlips } from '../src/surface.js';
import * as BI from '../src/bi.js';
import { gluings } from './helpers.js';

const sub = (p, q) => p.map((x, i) => x - q[i]), dot = (p, q) => p.reduce((s, x, i) => s + x * q[i], 0);
const basis = (a, b) => {                          // orthonormal: along a, then b, then normal
  const unit = v => v.map(x => x / Math.hypot(...v)), e1 = unit(a), c = dot(b, e1), e2 = unit(b.map((x, i) => x - c * e1[i]));
  return [e1, e2, [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]];
};
// Vertex positions: develop the tetrahedra around the apex (at the origin).
function positions(M, r) {
  const n = M.tail.length / 3, X = new Array(M.nv).fill(null), frame = new Array(n).fill(null);
  const place = (t, f) => {                        // f: local point - apex -> space
    frame[t] = f;
    const { P, A } = BI.tetra(M, r, t);
    for (let s = 0; s < 3; s++) { const v = M.tail[3 * t + s]; if (!X[v]) X[v] = f(sub(P[s], A)); }
  };
  place(0, p => p);
  const queue = [0];
  while (queue.length) {
    const t = queue.shift(), { P, A } = BI.tetra(M, r, t);
    for (let s = 0; s < 3; s++) {
      const h = 3 * t + s, o = M.twin[h], u = (o / 3) | 0;
      if (frame[u]) continue;
      const f = frame[t], p = f(sub(P[s], A)), q = f(sub(P[(s + 1) % 3], A)), w = f(sub(P[(s + 2) % 3], A));
      const T = BI.tetra(M, r, u), os = o % 3;
      const lp = sub(T.P[(os + 1) % 3], T.A), lq = sub(T.P[os], T.A), lw = sub(T.P[(os + 2) % 3], T.A);
      const B = basis(p, q), C = basis(lp, lq);
      const sgn = Math.sign(dot(w, B[2])) === Math.sign(dot(lw, C[2])) ? -1 : 1;
      const g = v => {
        const c = C.map(e => dot(v, e));
        return [0, 1, 2].map(i => c[0] * B[0][i] + c[1] * B[1][i] + sgn * c[2] * B[2][i]);
      };
      place(u, g);
      queue.push(u);
    }
  }
  return X;
}

test('solve all gluings; replay the flips exactly', () => {
  let ok = 0, flat = 0;
  const t0 = Date.now();
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const m = meshOf(F, c);
    const R = BI.solveAll(BI.fromMesh(m), (M, al) => flatRim(applyFlips(m.clone(), M.log), BI.theta(M, al)));
    assert.ok(R.ok, `${name} ${R.error} t=${R.t}`);
    applyFlips(m, R.M.log);
    for (let h = 0; h < m.nh; h++) {
      assert.equal(m.tail[h], R.M.tail[h]); assert.equal(m.twin[h], R.M.twin[h]);
      assert.ok(Math.abs(m.len(h) - R.M.len[h]) < 1e-9);
    }
    if (/^double/.test(name)) assert.ok(R.flat, name);
    if (R.flat) { flat++; continue; }
    const worst = Math.max(...R.geom.kappa.map(Math.abs));
    assert.ok(worst < 1e-8, `${name} ${worst}`);
    const X = positions(R.M, R.r);
    for (let h = 0; h < m.nh; h++) {
      const p = X[m.tail[h]], q = X[m.tail[m.twin[h]]];
      assert.ok(Math.abs(Math.hypot(...sub(p, q)) - m.len(h)) < 1e-6, name);
    }
    ok++;
  }
  console.log(`# solved ${ok}, flat ${flat}, ${Date.now() - t0} ms`);
  assert.ok(ok > 60 && flat > 10);
});
test('only numerical failures become a result', () => {
  const { F, doc } = [...gluings()].find(g => g.name === 'prism cube'), m = meshOf(F, M.check(doc)), B = BI.fromMesh(m);
  assert.throws(() => BI.solveAll(B, () => { throw new TypeError('a bug'); }), TypeError);
  const broken = BI.fromMesh(m);
  broken.tail = null;
  assert.throws(() => BI.solveAll(broken), TypeError);
  const thin = BI.fromMesh(m);
  thin.len.fill(1);                                // not the mesh of a convex surface
  thin.len[0] = 5;
  assert.equal(BI.solveAll(thin).ok, false);
});
