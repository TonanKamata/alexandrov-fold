import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';
import { EXAMPLES, ELL, right } from '../src/examples.js';
import { computeAll } from '../src/solve.js';
import { docOf, invariants } from './helpers.js';

const F2 = new Field(2), F4 = new Field(4), F6 = new Field(6);
const q = (F, x) => F.mulQ(F.one, ...(Array.isArray(x) ? x : [x, 1]));
const glue = (F, p, e, s, p2, e2, s2, len) => ({ a: { p, e, s: q(F, s) }, b: { p: p2, e: e2, s: q(F, s2) }, len: q(F, len) });
const rect = (F, w, h) => right(F, [[w, 1], [h, 1], [w, 1], [h, 1]]);
const total = d => d.polys.reduce((a, P) => a + S.area(d.F, P), 0);
const lens = (F, P) => P.lens.map(l => F.re(l));

test('two squares become a rectangle', () => {
  const F = F2, d = { ...docOf(F, [S.regular(F, 4, F.one), S.regular(F, 4, F.one)]), glues: [glue(F, 'P1', 1, 0, 'P2', 0, 0, 1)] };
  const r = M.joinPolys(d, 0);
  assert.equal(r.doc.polys.length, 1);
  assert.equal(r.doc.glues.length, 0);
  const P = r.doc.polys[0];
  assert.equal(P.id, 'P1');
  assert.deepEqual(lens(F, P).sort(), [1, 1, 2, 2]);
  assert.equal(S.invalid(F, P), null);
  // the moved square is next to the one that stays
  const box = Q => S.vertices(F, Q).map(z => F.approx(z)).map(z => [z.re + Q.x, z.im + Q.y]);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
  const old = [...box(d.polys[0]), ...box(r.moved)];
  for (const p of box(P)) assert.ok(old.some(q => near(p, q)));
  assert.ok(Math.abs(Math.min(...box(r.moved).map(q => q[0])) - Math.max(...box(d.polys[0]).map(q => q[0]))) < 1e-9);
});

test('the larger polygon stays, and part of an edge can be glued', () => {
  const F = F2, d = { ...docOf(F, [S.regular(F, 4, F.one), rect(F, 3, 2)]), glues: [glue(F, 'P1', 2, 0, 'P2', 0, 1, 1)] };
  d.polys[1].x = 7; d.polys[1].y = -2;
  const r = M.joinPolys(d, 0), P = r.doc.polys[0];
  assert.equal(r.id, 'P2'); assert.equal(r.moved.id, 'P1');
  assert.deepEqual(lens(F, P).sort(), [1, 1, 1, 1, 1, 2, 2, 3]);
  const v = S.vertices(F, P).map(z => F.approx(z)).map(z => [z.re + P.x, z.im + P.y]);
  assert.ok(v.some(p => Math.hypot(p[0] - 7, p[1] + 2) < 1e-9) && v.some(p => Math.hypot(p[0] - 8, p[1] + 3) < 1e-9));
});

test('not joined: inside one polygon, spikes, overlaps, holes, more than a full turn', () => {
  const F = F2, sq = S.regular(F, 4, F.one), L = right(F, ELL);
  assert.equal(M.joinPolys({ ...docOf(F, [rect(F, 2, 1)]), glues: [glue(F, 'P1', 1, 0, 'P1', 3, 0, 1)] }, 0), null);
  // inner parts of both edges: the rest of the edges coincides and is not glued
  assert.equal(M.joinPolys({ ...docOf(F, [rect(F, 3, 1), rect(F, 3, 1)]), glues: [glue(F, 'P1', 0, 1, 'P2', 0, 1, 1)] }, 0), null);
  // a square in the notch, glued along one side only
  const c = L.dirs.findIndex((_, e) => S.turns(F, L)[e] < 0);
  const one = { ...docOf(F, [L, sq]), glues: [glue(F, 'P1', c, 0, 'P2', 0, 0, 1)] };
  assert.equal(M.joinPolys(one, 0), null);
  // along both sides: the notch is filled, the straight corners disappear, both gluings are used
  const both = { ...one, glues: [...one.glues, glue(F, 'P1', c - 1, 0, 'P2', 1, 0, 1)] };
  for (const g of [0, 1]) {
    const r = M.joinPolys(both, g);
    assert.equal(r.doc.glues.length, 0);
    assert.deepEqual(lens(F, r.doc.polys[0]), [2, 2, 2, 2]);
    assert.equal(invariants(r.doc), invariants(both));
  }
  // a rectangle too long for the notch overlaps
  assert.equal(M.joinPolys({ ...docOf(F, [L, rect(F, 1, 2)]), glues: [glue(F, 'P1', c, 0, 'P2', 1, 0, 1)] }, 0), null);
  // two L shapes, reflex corner at reflex corner
  assert.equal(M.joinPolys({ ...docOf(F, [L, L]), glues: [glue(F, 'P1', c, 0, 'P2', c - 1, 0, 1)] }, 0), null);
});

test('a vertex that the user added stays', () => {
  const F = F4, sq = S.regular(F, 4, F.one), d0 = docOf(F, [sq, sq]);
  const d1 = M.splitEdge({ ...d0, glues: [glue(F, 'P1', 1, 0, 'P2', 0, 0, 1)] }, 'P1', 3);
  const P = M.joinPolys(d1, 0).doc.polys[0];
  assert.deepEqual(lens(F, P).sort(), [0.5, 0.5, 1, 2, 2]);
});

test('the surface does not change when polygons are joined one by one', () => {
  let joined = 0;
  const list = Object.entries(EXAMPLES).map(([n, f]) => [n, f()]);
  for (const [name, d0] of list) {
    let d = d0;
    const inv = invariants(d);
    for (let n = 0; n < 30; n++) {
      const g = d.glues.findIndex((_, i) => M.joinPolys(d, i));
      if (g < 0) break;
      const r = M.joinPolys(d, g);
      for (const P of r.doc.polys) assert.equal(S.invalid(d.F, P), null);
      assert.equal(r.doc.polys.length, d.polys.length - 1);
      assert.equal(invariants(r.doc), inv, name);
      d = r.doc; joined++;
    }
    if (d === d0 || !M.check(d0).ok) continue;
    const a = computeAll(d0.F, M.check(d0)), b = computeAll(d.F, M.check(d));
    assert.ok(a.ok && b.ok);
    assert.equal(a.edges.length, b.edges.length, name);
  }
  assert.ok(joined >= 10, String(joined));
});

test('the prism joined to one polygon has the same edges', () => {
  const F = F6, d0 = EXAMPLES.prism();
  let d = d0;
  for (;;) { const g = d.glues.findIndex((_, i) => M.joinPolys(d, i)); if (g < 0) break; d = M.joinPolys(d, g).doc; }
  assert.equal(d.polys.length, 1);
  assert.equal(M.check(d).ok, true);
  assert.equal(computeAll(F, M.check(d)).edges.length, 18);
});
