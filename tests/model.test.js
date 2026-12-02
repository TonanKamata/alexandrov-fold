import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';
import { EXAMPLES } from '../src/examples.js';
import { docOf, invariants, rng } from './helpers.js';

const F2 = new Field(2), F3 = new Field(3), F5 = new Field(5), F6 = new Field(6);
function zipAll(doc) {                     // zip every boundary loop from its first piece
  const { segs } = M.segments(doc);
  const out = [];
  for (const loop of M.boundaryLoops(segs)) out.push(...M.zipLoop(doc.F, loop.map(i => segs[i])));
  return { ...doc, glues: [...doc.glues, ...out] };
}

test('shapes', () => {
  for (const [F, n] of [[F2, 4], [F3, 3], [F3, 6], [F5, 5], [F5, 10], [F6, 12]]) {
    const s = S.regular(F, n, F.one);
    assert.equal(S.invalid(F, s), null);
    assert.equal(S.angles(F, s).reduce((a, b) => a + b, 0), F.k * (n - 2));
    assert.equal(S.invalid(F, S.mirror(F, s)), null);
    for (let i = 0; i < n; i++) {
      const t = S.moveEdge(F, s, i, F.rat(1, 5));
      assert.ok(t);
      assert.equal(F.re(t.lens[(i + n - 1) % n]), 1.2);
    }
  }
  assert.equal(S.regular(F2, 3, F2.one), null);
  const L = { dirs: [0, 1, 2, 1, 2, 3], lens: [2, 1, 1, 1, 1, 2].map(x => F2.int(x)) };
  assert.equal(S.invalid(F2, L), null);
  const U = S.setLength(F2, L, 0, F2.int(3));
  assert.equal(F2.re(U.lens[0]), 3);
  assert.equal(S.invalid(F2, { dirs: [0, 1, 2, 3], lens: [1, 1, 1, 2].map(x => F2.int(x)) }), 'open');
  const bow = { dirs: [0, 1, 2, 3, 2, 3, 0, 1], lens: [1, 1, 1, 1, 1, 1, 1, 1].map(x => F2.int(x)) };
  assert.notEqual(S.invalid(F2, bow), null);
  const c = S.autoClose(F2, [0, 1], [F2.int(2), F2.int(1)]);
  assert.equal(c.dirs.length, 4);
  const tri = S.autoClose(F3, [0, 2], [F3.one, F3.one]);
  assert.equal(tri.dirs.length, 3);
});

test('setLength slides the previous edge when the next one cannot move', () => {
  // trapezoid in k = 3: edge 1 has neighbours; every edge must be settable or refused cleanly
  const t = S.fromTurns(F3, [[F3.int(2), 2], [F3.one, 1], [F3.one, 1], [F3.one, 2]]);
  assert.equal(S.invalid(F3, t), null);
  for (let i = 0; i < 4; i++) {
    const u = S.setLength(F3, t, i, F3.rat(3, 2));
    if (u) { assert.equal(S.invalid(F3, u), null); assert.ok(F3.eq(u.lens[i], F3.rat(3, 2))); }
  }
});

test('freehand fit', () => {
  const pts = [];
  const line = (a, b) => { for (let i = 0; i < 20; i++) pts.push([a[0] + (b[0] - a[0]) * i / 20 + 0.02 * Math.sin(7 * i), a[1] + (b[1] - a[1]) * i / 20 + 0.02 * Math.cos(5 * i)]); };
  line([0, 0], [3.1, 0.05]); line([3.1, 0.05], [3, 1]); line([3, 1], [1, 1.05]); line([1, 1.05], [0.95, 2]); line([0.95, 2], [0, 2.1]); line([0, 2.1], [0, 0]);
  const r = S.fitStroke(F2, pts, F2.rat(1, 2));
  assert.ok(r);
  assert.equal(r.shape.dirs.length, 6);
  assert.deepEqual(r.shape.lens.map(l => F2.re(l)).sort(), [1, 1, 1, 2, 2, 3]);
  const r5 = S.fitStroke(F5, pts, F5.rat(1, 2));
  assert.ok(r5 && !S.invalid(F5, r5.shape));
});

test('cube net', () => {
  // Latin cross: zip all from a suitable corner gives a convex gluing
  const cross = S.fromTurns(F2, [[1, 1], [1, -1], [1, 1], [1, 1], [1, -1], [2, 1], [1, 1], [2, -1], [1, 1], [1, 1], [1, -1], [1, 1]].map(([l, t]) => [F2.int(l), t]));
  assert.equal(S.invalid(F2, cross), null);
  let doc = docOf(F2, [cross]);
  let c = M.check(doc);
  assert.equal(c.ok, false);
  assert.deepEqual(c.violations.map(v => v.type), ['open']);
  // Alexandrov zips around all boundary points of multiples of 1/2
  let good = 0;
  const { segs } = M.segments(doc);
  for (const s of segs) for (const t of [1, 2]) {
    const g = M.foldPoint(F2, s, F2.rat(t, 2));
    let d = g ? { ...doc, glues: [g] } : doc;
    const r = M.segments(d), loop = M.boundaryLoops(r.segs)[0];
    // rotate so that the loop starts where the fold ends
    let st = g ? loop.findIndex(i => r.segs[r.segs[i].prev].mate >= 0 && r.segs[r.segs[i].prev].glue === 0) : loop.indexOf(r.segs.findIndex(x => x.e === (s.e + 1) % 12));
    const rot = [...loop.slice(st), ...loop.slice(0, st)];
    d = { ...d, glues: [...d.glues, ...M.zipLoop(F2, rot.map(i => r.segs[i]))] };
    const k = M.check(d);
    assert.equal(k.violations.some(v => v.type === 'open' || v.type === 'genus'), false);
    if (k.ok) { good++; assert.equal(k.curv, 8); assert.equal(k.comps[0].chi, 2); }
  }
  assert.ok(good >= 1);
});

test('doubly covered square; partial, disconnected and torus gluings', () => {
  const sq = S.regular(F2, 4, F2.one), pc = (p, e) => ({ p, e, s: F2.zero, len: F2.one });
  const two = docOf(F2, [sq, S.mirror(F2, sq)]);
  let c = M.check(two);
  assert.deepEqual(c.violations.map(v => v.type).sort(), ['disconnected', 'open']);
  // edge e of the square with the mirrored edge
  const mir = S.mirror(F2, sq);
  const g = [0, 1, 2, 3].map(e => {
    const e2 = 3 - e;
    return M.glueSegments(F2, pc('P1', e), pc('P2', e2));
  });
  c = M.check({ ...two, glues: g });
  assert.ok(c.ok, JSON.stringify(c.violations.map(v => v.type)));
  assert.equal(c.classes.length, 4);
  // all corners in one class: torus
  const one = docOf(F2, [sq]);
  c = M.check({ ...one, glues: [M.glueSegments(F2, pc('P1', 0), pc('P1', 2)), M.glueSegments(F2, pc('P1', 1), pc('P1', 3))] });
  assert.deepEqual(c.violations.map(v => v.type), ['genus']);
  assert.equal(c.violations[0].genus, 1);
  // only the second gluing raises the genus
  assert.deepEqual(M.genusGlues({ ...one, glues: [M.glueSegments(F2, pc('P1', 0), pc('P1', 2)), M.glueSegments(F2, pc('P1', 1), pc('P1', 3))] }), [1]);
  assert.deepEqual(M.genusGlues({ ...two, glues: g }), []);
  // too much angle: two edges of an L at its reflex corner are fine, five squares at a point are not
  const five = docOf(F2, [sq, sq, sq, sq, sq]);
  c = M.check({ ...five, glues: [0, 1, 2, 3, 4].map(i => M.glueSegments(F2, pc('P' + (i + 1), 0), pc('P' + (((i + 1) % 5) + 1), 3))) });
  assert.ok(c.violations.some(v => v.type === 'angle' && v.units === 5));
});

test('zip all is always closed and spherical', () => {
  for (const F of [F2, F3, F5, F6]) for (const n of [3, 4, 5, 6]) {
    const s = S.regular(F, n, F.one);
    if (!s) continue;
    const d = zipAll(docOf(F, [s])), c = M.check(d);
    assert.ok(!c.violations.some(v => v.type === 'open' || v.type === 'genus'));
    assert.ok(c.ok);
  }
});

test('change of k and JSON', () => {
  const tri = S.regular(F3, 3, F3.one), doc = zipAll(docOf(F3, [tri]));
  const up = M.changeK(doc, 12);
  assert.ok(up.doc);
  assert.equal(up.doc.F.k, 12);
  assert.ok(M.check(up.doc).ok);
  const down = M.changeK(up.doc, 3);
  assert.deepEqual(M.toJSON(down.doc), M.toJSON(doc));
  const bad = M.changeK(up.doc, 4);
  assert.ok(bad.violations.some(v => v.type === 'angle'));
  // length sqrt 3 is not in K_2 but a change of unit would do
  const F12 = new Field(6), r3 = F12.sqrtInt(3);
  const sq = S.regular(F12, 4, r3), d2 = zipAll(docOf(F12, [sq]));
  const v = M.changeK(d2, 2);
  assert.ok(v.violations.every(x => x.type === 'length' || x.type === 'split'));
  assert.equal(v.rescalable, true);
  const rt = M.fromJSON(JSON.parse(JSON.stringify(M.toJSON(up.doc))));
  assert.deepEqual(M.toJSON(rt), M.toJSON(up.doc));
});

test('change of k: only numbers of both fields stay, also for large unrelated k', () => {
  const F12 = new Field(12), r = F12.sqrtInt(3), tri = S.regular(F12, 3, F12.one);
  const doc = zipAll(docOf(F12, [tri]));
  // pi/12 -> pi/9: neither is a multiple of the other, the angles pi/3 stay
  const to9 = M.changeK(doc, 9);
  assert.ok(to9.doc);
  assert.ok(M.check(to9.doc).ok);
  assert.equal(S.invalid(to9.doc.F, to9.doc.polys[0]), null);
  assert.deepEqual(M.changeK(to9.doc, 12).doc.polys[0].lens.map(l => F12.show(l)), ['1', '1', '1']);
  // a gluing whose offset is not in the new field is named, even if the edges are fine
  const sq = S.regular(F12, 4, F12.int(2)), o = F12.sub(r, F12.one);
  const g = { a: { p: 'P1', e: 0, s: o }, b: { p: 'P1', e: 1, s: F12.zero }, len: F12.rat(1, 4) };
  const v = M.changeK({ ...docOf(F12, [sq]), glues: [g] }, 2);
  assert.deepEqual(v.violations.map(x => x.type), ['split']);
  assert.equal(v.rescalable, false);
  const l = M.changeK({ ...docOf(F12, [sq]), glues: [{ ...g, a: { ...g.a, s: F12.zero }, len: o }] }, 2);
  assert.ok(l.violations.length && l.violations.every(x => x.type === 'split'));
  // all lengths in one unit that is not in the new field
  const unit = docOf(F12, [S.regular(F12, 4, F12.mul(F12.int(2), r))]);
  unit.glues = [{ a: { p: 'P1', e: 0, s: r }, b: { p: 'P1', e: 1, s: F12.zero }, len: F12.div(r, F12.int(2)) }];
  assert.equal(M.changeK(unit, 2).rescalable, true);
  const t0 = performance.now(), F60 = new Field(60), big = docOf(F60, [S.regular(F60, 60, F60.one)]);
  const bad = M.changeK(big, 59);
  assert.ok(bad.violations.every(x => x.type === 'angle') && bad.violations.length === 60);
  assert.equal(bad.rescalable, false);
  assert.ok(performance.now() - t0 < 2000);
  const rot = M.changeK(docOf(F12, [S.rotate(F12, S.regular(F12, 4, F12.one), 1)]), 2);
  assert.ok(rot.doc && S.invalid(rot.doc.F, rot.doc.polys[0]) === null);
});

test('every example survives saving and loading', () => {
  for (const [name, make] of Object.entries(EXAMPLES)) {
    const j = JSON.parse(JSON.stringify(M.toJSON(make())));
    assert.deepEqual(M.toJSON(M.fromJSON(j)), j, name);
  }
  // a length with many digits
  const F = new Field(30), n = F.mulQ(F.add(F.sqrtInt(5), F.one), 10n ** 60n + 7n, 10n ** 60n);
  const d = M.fromJSON(JSON.parse(JSON.stringify(M.toJSON(docOf(F, [S.regular(F, 5, n)])))));
  assert.ok(F.eq(d.polys[0].lens[0], n));
});

test('a file that the page could not have written is refused', () => {
  const good = () => JSON.parse(JSON.stringify(M.toJSON(EXAMPLES.ell())));
  assert.ok(M.check(M.fromJSON(good())).ok);
  const cases = {
    null: () => null, text: () => 'x', list: () => [], number: () => 3, empty: () => ({}),
    format: d => { d.format = 'x'; }, version: d => { d.version = 2; }, noVersion: d => { delete d.version; },
    k0: d => { d.k = 0; }, k1: d => { d.k = 1; }, kBig: d => { d.k = 1e6; }, kText: d => { d.k = '2'; }, kHalf: d => { d.k = 2.5; },
    noPolygons: d => { delete d.polygons; }, polygonsText: d => { d.polygons = 'ab'; }, noGluings: d => { d.gluings = null; },
    polygonNull: d => { d.polygons[0] = null; }, id: d => { d.polygons[0].id = '<b>'; }, idNumber: d => { d.polygons[0].id = 1; },
    sameId: d => { d.polygons.push({ ...d.polygons[0] }); },
    dirs: d => { d.polygons[0].dirs.pop(); }, dirsText: d => { d.polygons[0].dirs = '012345'; },
    dirBig: d => { d.polygons[0].dirs[0] = 4; }, dirMinus: d => { d.polygons[0].dirs[0] = -1; }, dirHalf: d => { d.polygons[0].dirs[0] = 0.5; },
    x: d => { d.polygons[0].x = null; }, xText: d => { d.polygons[0].x = '0'; }, xBig: d => { d.polygons[0].y = 1e300; },
    zero: d => { d.polygons[0].lengths[0] = '0'; }, minus: d => { d.polygons[0].lengths[0] = '-2'; },
    tiny: d => { d.polygons[0].lengths = d.polygons[0].lengths.map(l => l + '/' + '9'.repeat(30)); },
    huge: d => { d.polygons[0].lengths = d.polygons[0].lengths.map(l => l + '*' + '9'.repeat(30)); },
    lengthNumber: d => { d.polygons[0].lengths[0] = 2; }, lengthBad: d => { d.polygons[0].lengths[0] = 'abc'; },
    open: d => { d.polygons[0].lengths[0] = '3'; }, few: d => { d.polygons[0].dirs = [0, 2]; d.polygons[0].lengths = ['1', '1']; },
    crossing: d => { d.polygons[0].dirs = [0, 1, 2, 3, 2, 3, 0, 1]; d.polygons[0].lengths = Array(8).fill('1'); d.gluings = []; },
    clockwise: d => { d.polygons[0].dirs = [1, 0, 3, 2]; d.polygons[0].lengths = Array(4).fill('1'); d.gluings = []; },
    gluingNull: d => { d.gluings[0] = null; }, gluingShort: d => { delete d.gluings[0].b; },
    gluingPolygon: d => { d.gluings[0].a[0] = 'P9'; }, gluingEdge: d => { d.gluings[0].a[1] = 6; }, gluingEdgeText: d => { d.gluings[0].a[1] = '0'; },
    gluingMinus: d => { d.gluings[0].a[2] = '-1'; }, gluingOut: d => { d.gluings[0].length = '100'; },
    gluingZero: d => { d.gluings[0].length = '0'; }, gluingTwice: d => { d.gluings.push(d.gluings[0]); },
    gluingToItself: d => { d.gluings = [{ a: ['P1', 0, '0'], b: ['P1', 0, '1/2'], length: '1' }]; },
  };
  for (const [name, f] of Object.entries(cases)) {
    let d = good();
    const r = f(d);
    if (r !== undefined) d = r;
    assert.throws(() => M.fromJSON(d), Error, name);
  }
  const t0 = performance.now(), d = good();
  d.polygons[0].lengths[0] = '(1+√2)*'.repeat(20000) + '1';
  assert.throws(() => M.fromJSON(d));
  assert.ok(performance.now() - t0 < 5000);
});
test('a file with too many edges or gluings is refused at once, and says so', () => {
  const good = () => JSON.parse(JSON.stringify(M.toJSON(EXAMPLES.ell())));
  for (const make of Object.values(EXAMPLES)) {     // the examples are far below the limit
    const j = M.toJSON(make());
    assert.ok(j.polygons.reduce((n, p) => n + p.dirs.length, 0) * 10 < M.MAX_EDGES && j.gluings.length * 10 < M.MAX_EDGES);
  }
  const many = M.MAX_EDGES + 1, cases = {
    edges: d => { d.polygons[0].dirs = Array(many).fill(0); d.polygons[0].lengths = Array(many).fill('1'); },
    spread: d => { for (let i = 0; i < 3; i++) d.polygons.push({ ...d.polygons[0], id: 'Q' + i, dirs: Array(3400).fill(0) }); },
    gluings: d => { d.gluings = Array(many).fill(d.gluings[0]); },
  };
  for (const [name, f] of Object.entries(cases)) {
    const d = good(), t0 = performance.now();
    f(d);
    assert.throws(() => M.fromJSON(d), e => e.tooLarge === M.MAX_EDGES, name);
    assert.ok(performance.now() - t0 < 1000, name);
  }
  assert.equal(M.fromJSON(good()).tooLarge, undefined);
});

test('polygons are told apart exactly, also with huge and with nearly equal lengths', () => {
  const F = F2, big = F.parse('1' + '0'.repeat(8)), e = F.parse('1/' + '1' + '0'.repeat(8));
  // the notch from above stops just above the bottom edge, on it, below it
  for (const [x, bad] of [[e, false], [F.zero, true], [F.neg(e), true]]) {
    const two = F.int(2), L = F.add(big, big), top = F.add(F.one, F.add(x, x));
    const lens = [L, two, big, F.sub(two, x), F.one, F.add(F.one, x), F.sub(F.sub(L, big), F.one), top];
    const r = S.invalid(F, { dirs: [0, 1, 2, 3, 2, 1, 2, 3], lens });
    assert.notEqual(r, 'open');
    assert.equal(r !== null, bad, F.show(x));
  }
  assert.equal(S.setLength(F, S.regular(F, 4, F.one), 0, F.zero), null);
  assert.equal(S.setLength(F, S.regular(F, 4, F.one), 0, F.int(-1)), null);
});

test('many random gluings: the checks never throw and agree with the counts', () => {
  const rnd = rng(5), pick = l => l[Math.floor(rnd() * l.length)];
  for (let t = 0; t < 60; t++) {
    const F = pick([F2, F3, F6]), n = F === F3 ? 3 : 4, count = 1 + Math.floor(rnd() * 4);
    let d = docOf(F, Array.from({ length: count }, () => S.regular(F, n, F.int(2))));
    for (let i = 0; i < 12; i++) {
      const free = M.segments(d).segs.filter(s => s.mate < 0);
      if (!free.length) break;
      const a = pick(free), b = pick(free), half = s => ({ ...s, len: F.mulQ(s.len, 1, 2) });
      const g = a.id === b.id ? M.foldPoint(F, a, F.mulQ(a.len, 1, 2)) : M.glueSegments(F, pick([a, half(a)]), b, rnd() < 0.5, rnd() < 0.5);
      if (!g) continue;
      d = { ...d, glues: [...d.glues, g] };
      const c = M.check(d);
      for (const k of c.comps) assert.ok(k.genus === undefined || k.genus >= 0 && Number.isInteger(k.genus * 2));
      const glued = d.glues.reduce((s, x) => F.add(s, F.mulQ(x.len, 2, 1)), F.zero);
      assert.ok(F.eq(F.add(glued, c.openLen), F.int(2 * n * count)));
      assert.deepEqual(M.toJSON(M.fromJSON(JSON.parse(JSON.stringify(M.toJSON(d))))), M.toJSON(d));
      const j = M.joinPolys(d, d.glues.length - 1);
      if (j) assert.equal(invariants(j.doc), invariants(d));
    }
  }
});
