import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';
import { EXAMPLES } from '../src/examples.js';
import { compute } from '../src/solve.js';
import { buildFold } from '../src/fold.js';

const F2 = new Field(2), F3 = new Field(3), F4 = new Field(4), F6 = new Field(6);
const one = F => S.regular(F, 4, F.int(2));
const pts = (F, s) => S.vertices(F, s).map(z => { const f = F.approx(z); return [f.re, f.im]; });
// the returned place is where the vertex is, after the translation that the page uses
const placed = (F, r) => { const v = pts(F, r.shape), o = [r.at[0] - v[r.i][0], r.at[1] - v[r.i][1]]; return v.map(p => [p[0] + o[0], p[1] + o[1]]); };
const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) < 1e-9;
const solved = doc => { const c = M.check(doc); assert.ok(c.ok); let s; const it = compute(doc.F, c); do s = it.next(); while (!s.done); assert.ok(s.value.ok); return { c, r: s.value }; };

test('a vertex in the middle of an edge is allowed and keeps the surface', () => {
  const d0 = EXAMPLES.cross_cube(), a = solved(d0);
  let d = d0;
  for (const P of d0.polys) for (let e = P.dirs.length - 1; e >= 0; e--) d = M.splitEdge(d, P.id, e);
  for (const P of d.polys) assert.equal(S.invalid(d.F, P), null);
  const b = solved(d);
  assert.equal(b.r.V, a.r.V);
  assert.equal(b.r.E, a.r.E);
  const f = buildFold(d.F, b.c, b.r.edges, new Map(d.polys.map(P => [P.id, { x: P.x, y: P.y }])));
  assert.ok(f.maxErr < 1e-9);
});
test('splitting an edge cuts the gluings on it', () => {
  const doc = { F: F2, polys: [{ id: 'P1', ...one(F2), x: 0, y: 0 }], glues: [
    { a: { p: 'P1', e: 0, s: F2.zero }, b: { p: 'P1', e: 2, s: F2.zero }, len: F2.int(2) },
    { a: { p: 'P1', e: 1, s: F2.rat(3, 2) }, b: { p: 'P1', e: 1, s: F2.one }, len: F2.rat(1, 2) }] };
  const d = M.splitEdge(doc, 'P1', 0);
  assert.equal(d.glues.length, 3);
  assert.equal(M.check(d).comps[0].V, M.check(doc).comps[0].V + 1);
  const e = M.splitEdge(doc, 'P1', 1);
  assert.equal(e.glues.length, 2);
  assert.equal(e.glues[1].a.e, 2);
  assert.equal(e.glues[1].b.e, 2);
  assert.ok(F2.isZero(e.glues[1].b.s));
  assert.equal(e.glues[0].b.e, 3);
});
test('places of a vertex between fixed neighbours', () => {
  for (const F of [F4, F6]) {
    const s = one(F), v0 = pts(F, s);
    let ok = 0, line = 0;
    for (const spot of S.vertexSpots(F, s, 2, F.rat(1, 2))) {
      const r = S.moveToSpot(F, s, 2, spot);
      if (!r) continue;
      ok++;
      const v = placed(F, r);
      assert.ok(near(v[2], spot.at));
      for (const j of [0, 1, 3]) assert.ok(near(v[j], v0[j]));
      assert.deepEqual(r.map[0], [0, F.zero]);
      if (spot.x) line++;
    }
    assert.ok(ok > 8, 'k = ' + F.k + ': ' + ok);
    assert.equal(line > 0, F.k % 4 === 0);         // the diagonal has an allowed direction
  }
  // the middle of an edge leaves it to both sides
  const s = S.splitEdge(F6, one(F6), 0), r = S.vertexSpots(F6, s, 1, F6.rat(1, 2)).map(x => S.moveToSpot(F6, s, 1, x)).filter(Boolean);
  assert.ok(r.some(x => x.at[1] > 0.1) && r.some(x => x.at[1] < -0.1));
});
test('a vertex slides and a straight one jogs where directions are few', () => {
  for (const [F, s] of [[F2, one(F2)], [F3, S.regular(F3, 3, F3.int(2))], [F3, S.regular(F3, 6, F3.int(2))]]) for (let i = 0; i < s.dirs.length; i++) {
    const r = S.slideVertex(F, s, i, F.rat(1, 2), F.rat(-1, 4)), v = pts(F, s);
    assert.ok(r, 'k = ' + F.k);
    assert.deepEqual(r.shape.dirs, s.dirs);
    const p = s.dirs[(i + s.dirs.length - 1) % s.dirs.length], c = s.dirs[i];
    assert.ok(near(placed(F, r)[r.i], [v[i][0] + F.cos[p] / 2 - F.cos[c] / 4, v[i][1] + F.sin[p] / 2 - F.sin[c] / 4]));
  }
  const s = S.splitEdge(F2, one(F2), 0);
  for (const [t, r, c, y] of [[0, 1, 3, -0.5], [0, 1, 1, 0.5], [1, 1, 3, -0.5], [-1, 1, 3, -0.5], [-1, 1, 1, 0.5]]) {
    const q = S.jogVertex(F2, s, 1, F2.rat(t, 4), F2.rat(r, 2), c);
    assert.ok(q);
    assert.equal(q.shape.dirs.length, 6);
    const v = placed(F2, q);
    assert.ok(near(v[q.i], [1 + t / 4, y]));
    assert.ok(v.some(p => near(p, t < 0 ? [2, 0] : [0, 0])) && v.some(p => near(p, [2, 2])) && v.some(p => near(p, [0, 2])));
  }
  const q = S.jogVertex(F2, s, 1, F2.rat(1, 4), F2.zero, 1);
  assert.equal(F2.re(q.shape.lens[0]), 1.25);
  const h = S.splitEdge(F3, S.regular(F3, 3, F3.int(2)), 1);
  for (const t of [-1, 0, 1]) for (const c of [0, 1, 3, 4]) if (S.mod(c - h.dirs[2], 3)) assert.ok(S.jogVertex(F3, h, 2, F3.rat(t, 4), F3.rat(1, 4), c), t + ' ' + c);
});
test('a vertex is removed, gluings on a straight line stay', () => {
  const doc = { F: F2, polys: [{ id: 'P1', ...one(F2), x: 0, y: 0 }], glues: [
    { a: { p: 'P1', e: 0, s: F2.zero }, b: { p: 'P1', e: 2, s: F2.zero }, len: F2.int(2) },
    { a: { p: 'P1', e: 3, s: F2.zero }, b: { p: 'P1', e: 1, s: F2.zero }, len: F2.int(2) }] };
  for (let e = 0; e < 4; e++) {
    const d = M.splitEdge(doc, 'P1', e), P = d.polys[0], r = S.removeVertex(F2, P, e + 1);
    const b = M.reshape(d, P, { ...P, ...r.shape }, r.map);
    assert.equal(b.glues.length, 3);
    assert.equal(M.check(b).openLen.n.length, M.check(doc).openLen.n.length);
    assert.ok(F2.isZero(M.check(b).openLen));
    assert.deepEqual(b.polys[0].dirs, P.dirs.filter((_, j) => j !== e + 1));
    for (let i = 0; i < 5; i++) if (i !== e + 1) assert.equal(S.removeVertex(F2, P, i) === null, true);
  }
  assert.equal(S.removeVertex(F3, S.regular(F3, 3, F3.one), 0), null);
  const r = S.removeVertex(F4, one(F4), 0);        // a square loses a corner
  assert.equal(r.shape.dirs.length, 3);
  assert.equal(r.map.filter(Boolean).length, 2);
  // the mover returns to the old place with every gluing kept
  const P = doc.polys[0], back = S.slideVertex(F2, P, 1, F2.zero, F2.zero);
  assert.equal(M.reshape(doc, P, { ...P, ...back.shape }, back.map).glues.length, 2);
});
test('edges move and lengths change next to a straight vertex', () => {
  const s = S.splitEdge(F2, one(F2), 1);           // vertices 0 .. 4, vertex 2 is straight
  for (let i = 0; i < 5; i++) {
    const t = S.moveEdge(F2, s, i, F2.rat(1, 4));
    assert.ok(t && F2.isZero(S.closing(F2, t)));
    for (const len of [F2.rat(i === 4 ? 5 : 1, i === 4 ? 4 : 2), F2.rat(3, 2)]) { const u = S.setLength(F2, s, i, len); assert.ok(u && F2.eq(u.lens[i], len) && !S.invalid(F2, u)); }
  }
  assert.equal(S.setLength(F2, s, 1, F2.rat(1, 2)).lens.reduce((a, l) => a + F2.re(l), 0), 8);
});
test('a vertex that goes anywhere: the fitted polygon is valid, near, and keeps what it can', () => {
  for (const k of [2, 3, 4, 5, 6, 12, 60]) {
    const F = new Field(k), step = F.rat(1, 8);
    for (const m of [3, 4, 6, 12]) {
      const s = S.regular(F, m, F.int(2));
      if (!s) continue;
      const v = pts(F, s);
      for (let t = 0; t < 12; t++) {
        const i = t % m, a = 2.4 * t + 0.3, q = [v[i][0] + 0.6 * Math.cos(a), v[i][1] + 0.6 * Math.sin(a)], r = S.fitVertex(F, s, i, q, step);
        assert.ok(r, `${k} ${m} ${t}`);
        assert.equal(S.invalid(F, r.shape), null);
        const p = placed(F, r);
        assert.ok(Math.hypot(p[r.i][0] - q[0], p[r.i][1] - q[1]) < 0.95);
        r.map.forEach((x, e) => { if (x) assert.ok(F.eq(r.shape.lens[x[0]], s.lens[e])); });
        if (k >= 12) assert.ok(Math.hypot(p[r.i][0] - q[0], p[r.i][1] - q[1]) < 0.4);
      }
    }
  }
  // a square pulled at a corner along an edge is a rectangle, at its exact place
  const r = S.fitVertex(F2, S.regular(F2, 4, F2.int(2)), 2, [3.02, 1.98], F2.rat(1, 8));
  assert.ok(near(placed(F2, r)[r.i], [3, 2]));
  assert.deepEqual(r.shape.lens.map(l => F2.re(l)), [3, 2, 3, 2]);
  const x = S.fitVertex(F2, S.regular(F2, 4, F2.int(2)), 1, null, F2.rat(1, 8));
  assert.equal(x, null);                           // no triangle for k = 2
  assert.equal(S.fitVertex(F3, S.regular(F3, 3, F3.one), 0, null, F3.one), null);
});
