import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
import { computeAll } from '../src/solve.js';
import { buildFold, apply, dist, fromQuat } from '../src/fold.js';
import { gluings } from './helpers.js';
import { EXAMPLES } from '../src/examples.js';

test('folding: glued pieces meet, convex, Euler', () => {
  let worst = 0, dent = 0, n = 0, t0 = Date.now(), minMargin = 9, maxGap = 0;
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const R = computeAll(F, c);
    assert.ok(R.ok, name);
    assert.equal(R.V - R.E + R.faces, 2, name);
    if (!R.flat) { minMargin = Math.min(minMargin, R.margin); maxGap = Math.max(maxGap, R.gap); }
    let fold;
    try {
      fold = buildFold(F, c, R.edges, new Map(doc.polys.map(p => [p.id, p])));
    } catch (e) { e.message = name + ': ' + e.message; throw e; }
    assert.ok(fold.fits, name);
    worst = Math.max(worst, fold.maxErr / fold.size);
    assert.ok(fold.maxErr < 1e-6 * fold.size, `${name} ${fold.maxErr}`);
    const X = fold.pieces.map((q, i) => q.pts.map(([x, y]) => apply(fold.fin[i], [x, y, 0])));
    fold.pieces.forEach((q, i) => {
      const A = fold.fin[i], nrm = [A[2], A[6], A[10]], o = X[i][0];
      for (const P of X) for (const p of P) dent = Math.max(dent, p.reduce((s, v, j) => s + (v - o[j]) * nrm[j], 0));
    });
    const a = fold.poses(1), b = fold.poses(0);
    fold.pieces.forEach((q, i) => {
      for (const [x, y] of q.pts) {
        assert.ok(dist(apply(a[i], [x, y, 0]), apply(fold.fin[i], [x, y, 0])) < 1e-6);
        assert.ok(Math.abs(apply(b[i], [x, y, 0])[2]) < 1e-12);
      }
    });
    if (/^prism|^cross 0 /.test(name)) console.log('#', name, R.V, R.E, R.faceSizes.join(','));
    n++;
  }
  const sci = x => x.toExponential(1);
  console.log(`# ${n} folded, mismatch ${sci(worst)}, outside ${sci(dent)}, `
    + `min margin ${sci(minMargin)}, max gap ${sci(maxGap)}, `
    + `${Date.now() - t0} ms`);
  assert.ok(dent < 1e-6);
});

test('the edges are those of the list, even if the float angle is 0', () => {
  const doc = EXAMPLES.prism(), { F } = doc, c = M.check(doc), R = computeAll(F, c), lay = new Map(doc.polys.map(p => [p.id, p]));
  const f = buildFold(F, c, R.edges, lay), g = buildFold(F, c, R.edges.map(e => ({ ...e, theta: Math.PI })), lay);
  c.segs.forEach((_, j) => {
    assert.equal(f.isEdge(j), f.foldOf(j) > 0);
    assert.equal(g.isEdge(j), f.isEdge(j));
    assert.equal(g.foldOf(j), 0);
  });
  f.glue.forEach((x, i) => assert.equal(x.edge, g.glue[i].edge));
  for (const q of f.pieces) assert.equal(q.nodes, f.polys.find(P => P.p === q.p).nodes);
});
test('far from the origin the pieces meet as well', () => {
  const doc = EXAMPLES.cross_cube(), { F } = doc, c = M.check(doc), R = computeAll(F, c);
  const f = buildFold(F, c, R.edges, new Map(doc.polys.map(p => [p.id, { x: 1e12, y: -1e12 }])));
  assert.ok(f.maxErr < 1e-12 && f.fits);
});
test('rotation of a quaternion', () => {
  const h = Math.SQRT1_2, A = fromQuat([h, 0, 0, h]);  // a quarter turn about the third axis
  for (const [v, w] of [[[1, 0, 0], [0, 1, 0]], [[0, 1, 0], [-1, 0, 0]], [[0, 0, 1], [0, 0, 1]]])
    assert.ok(dist(apply(A, v), w) < 1e-15);
});
