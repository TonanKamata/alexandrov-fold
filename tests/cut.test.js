import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';
import { EXAMPLES, ELL, right } from '../src/examples.js';
import { computeAll } from '../src/solve.js';
import { docOf, gluings, invariants, same } from './helpers.js';

const F2 = new Field(2), F4 = new Field(4);
const q = (F, x) => F.mulQ(F.one, ...(Array.isArray(x) ? x : [x, 1]));
const pt = (F, e, s) => ({ e, s: q(F, s) });
const way = (F, ...l) => ({ dirs: l.map(x => x[0]), lens: l.map(x => q(F, x[1])) });
const glue = (F, p, e, s, p2, e2, s2, len) => ({ a: { p, e, s: q(F, s) }, b: { p: p2, e: e2, s: q(F, s2) }, len: q(F, len) });
const rect = (F, w, h) => right(F, [[w, 1], [h, 1], [w, 1], [h, 1]]);
const lens = (F, P) => P.lens.map(l => F.re(l));
const world = (F, P) => S.vertices(F, P).map(z => F.approx(z)).map(z => [P.x + z.re, P.y + z.im]);

test('a rectangle is cut by a straight line and joined again', () => {
  const F = F2, d = docOf(F, [rect(F, 3, 1)]);
  d.polys[0].x = 5; d.polys[0].y = -2;
  const r = M.cutPoly(d, 'P1', pt(F, 0, 1), pt(F, 2, 2), way(F, [1, 1]), 'Q');
  assert.deepEqual(r.doc.polys.map(P => P.id), ['P1', 'Q']);
  assert.deepEqual(lens(F, r.doc.polys[0]).sort(), [1, 1, 2, 2]);
  assert.deepEqual(lens(F, r.doc.polys[1]), [1, 1, 1, 1]);
  assert.deepEqual(r.parts, ['P1', 'Q']);          // right of the upward path, left of it
  const xs = P => world(F, P).map(v => v[0]);
  assert.ok(Math.min(...xs(r.doc.polys[0])) > 6 - 1e-9 && Math.max(...xs(r.doc.polys[1])) < 6 + 1e-9);
  assert.equal(r.doc.glues.length, 1); assert.equal(r.first, 0);
  assert.equal(invariants(r.doc), invariants(d));
  const j = M.joinPolys(r.doc, 0);
  assert.ok(same(F, j.doc.polys[0], d.polys[0]));
});

test('a bent cut gives one gluing for each straight part, and joins back', () => {
  const F = F2, d = docOf(F, [rect(F, 3, 3)]);
  const r = M.cutPoly(d, 'P1', pt(F, 0, 1), pt(F, 1, 2), way(F, [1, 1], [0, 1], [1, 1], [0, 1]), 'Q');
  assert.equal(r.doc.glues.length - r.first, 4);
  assert.equal(invariants(r.doc), invariants(d));
  for (const P of r.doc.polys) assert.equal(S.invalid(F, P), null);
  for (let g = 0; g < 4; g++) assert.ok(same(F, M.joinPolys(r.doc, g).doc.polys[0], d.polys[0]));
  // straight on is one part
  assert.equal(M.cutPoly(d, 'P1', pt(F, 0, 1), pt(F, 2, 2), way(F, [1, 1], [1, 2]), 'Q').doc.glues.length, 1);
});

test('a notch: both ends on the same edge, in either order', () => {
  const F = F2, d = docOf(F, [rect(F, 3, 2)]);
  const a = M.cutPoly(d, 'P1', pt(F, 0, 1), pt(F, 0, 2), way(F, [1, 1], [0, 1], [3, 1]), 'Q');
  const b = M.cutPoly(d, 'P1', pt(F, 0, 2), pt(F, 0, 1), way(F, [1, 1], [2, 1], [3, 1]), 'Q');
  for (const r of [a, b]) {
    assert.equal(r.doc.polys[0].dirs.length, 8);
    assert.deepEqual(lens(F, r.doc.polys[1]), [1, 1, 1, 1]);
    assert.equal(r.doc.polys[1].id, 'Q');
    assert.equal(invariants(r.doc), invariants(d));
  }
});

test('gluings are split where the cut starts and ends', () => {
  const F = F2, d = { ...docOf(F, [rect(F, 2, 2), rect(F, 2, 2)]), glues: [glue(F, 'P1', 1, 0, 'P2', 3, 0, 2), glue(F, 'P1', 0, 0, 'P1', 2, 0, 2)] };
  const inv = invariants(d);
  const r = M.cutPoly(d, 'P1', pt(F, 0, 1), pt(F, 2, 1), way(F, [1, 2]), 'Q');
  assert.equal(r.doc.glues.length, 4);             // the second gluing became two
  assert.equal(invariants(r.doc), inv);
  const s = M.cutPoly(d, 'P1', pt(F, 1, 1), pt(F, 3, 1), way(F, [2, 2]), 'Q');
  assert.equal(s.doc.glues.length, 4);
  assert.equal(invariants(s.doc), inv);
});

test('cuts from vertices', () => {
  const F = F4, d = docOf(F, [S.regular(F, 4, F.one)]);
  const r2 = F.add(F.zeta(1), F.zeta(-1));         // sqrt 2
  const r = M.cutPoly(d, 'P1', pt(F, 0, 0), pt(F, 2, 0), { dirs: [1], lens: [r2] }, 'Q');
  assert.deepEqual(r.doc.polys.map(P => P.dirs.length), [3, 3]);
  assert.equal(invariants(r.doc), invariants(d));
  assert.ok(same(F, M.joinPolys(r.doc, 0).doc.polys[0], d.polys[0]));
});

test('not cut: outside, along the boundary, through a vertex, crossing itself, ends that do not fit', () => {
  const F = F2, L = docOf(F, [right(F, ELL)]), R = docOf(F, [rect(F, 3, 3)]);
  const c = S.turns(F, L.polys[0]).findIndex(t => t < 0), P = L.polys[0], e = c - 1;
  // across the notch, outside
  assert.equal(M.cutPoly(L, 'P1', { e, s: F.mulQ(F.one, 1, 2) }, { e: c, s: F.mulQ(F.one, 1, 2) }, { dirs: [S.mod(P.dirs[e] - 1, 4), P.dirs[e]], lens: [F.mulQ(F.one, 1, 2), F.mulQ(F.one, 1, 2)] }, 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 0), pt(F, 0, 2), way(F, [0, 2]), 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 1), pt(F, 1, 1), way(F, [1, 1], [0, 1]), 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 1), pt(F, 0, 1), way(F, [1, 1], [0, 1], [3, 1], [2, 1]), 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 1), pt(F, 2, 2), way(F, [1, 2], [0, 1], [3, 1], [2, 2], [1, 2], [0, 1]), 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 1), pt(F, 2, 2), way(F, [1, 1], [3, 1], [1, 3]), 'Q'), null);
  assert.equal(M.cutPoly(R, 'P1', pt(F, 0, 1), pt(F, 2, 2), way(F, [1, 4], [3, 1]), 'Q'), null);
});

test('the first point of the boundary on a ray', () => {
  const F = F2, L = right(F, ELL), v = S.vertices(F, L);
  for (const [z, d, t, e, s] of [[v[0], 1, 2, 5, 0], [F.mulQ(F.one, 3, 2), 1, 1, 2, 0.5], [v[1], 2, 2, 0, 0], [F.mulQ(F.one, 3, 2), 3, null]]) {
    const h = S.rayHit(F, L, z, d);
    if (t === null) { assert.equal(h, null); continue; }
    assert.equal(F.re(h.t), t); assert.equal(h.e, e); assert.equal(F.re(h.s), s);
  }
  assert.deepEqual(S.inward(F, L, 0, F.zero), []);
  assert.deepEqual(S.inward(F, L, 0, F.one), [1]);
  const c = S.turns(F, L).findIndex(t => t < 0);
  assert.equal(S.inward(F, L, c, F.zero).length, 2);
});

test('the surface does not change under random cuts', () => {
  let seed = 7, cuts = 0;
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const list = [...Object.entries(EXAMPLES).map(([n, f]) => [n, f()]), ...[...gluings()].map(g => [g.name, g.doc])];
  for (const [name, d0] of list) {
    const { F } = d0, inv = invariants(d0);
    let d = d0;
    for (let i = 0; i < 12; i++) {
      const P = d.polys[rnd(d.polys.length)], e = rnd(P.dirs.length), s = F.mulQ(P.lens[e], rnd(4), 4);
      const ds = S.inward(F, P, e, s);
      if (!ds.length) continue;
      const a = ds[rnd(ds.length)], z = F.add(S.vertices(F, P)[e], F.mul(s, F.zeta(P.dirs[e])));
      const h = S.rayHit(F, P, z, a);
      let path = { dirs: [a], lens: [h.t] }, B = h;
      if (rnd(2)) {                                // bend at the middle
        const t = F.mulQ(h.t, 1, 2), y = F.add(z, F.mul(t, F.zeta(a))), b = rnd(F.N), g = S.rayHit(F, P, y, b);
        path = { dirs: [a, b], lens: [t, g.t] }; B = g;
      }
      const r = M.cutPoly(d, P.id, { e, s }, { e: B.e, s: B.s }, path, 'new' + i);
      if (!r) continue;
      for (const Q of r.doc.polys) assert.equal(S.invalid(F, Q), null);
      assert.equal(invariants(r.doc), inv, name);
      const j = M.joinPolys(r.doc, r.first);
      assert.ok(j, name); assert.equal(invariants(j.doc), inv, name);
      d = r.doc; cuts++;
    }
    if (!M.check(d0).ok) continue;
    const x = computeAll(F, M.check(d0)), y = computeAll(F, M.check(d));
    assert.equal(x.ok, y.ok); assert.equal(x.edges.length, y.edges.length, name);
  }
  assert.ok(cuts > 50, String(cuts));
});
