import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import { invalid, mod } from '../src/shape.js';
import * as M from '../src/model.js';
import { meshOf, meshSteps, nxt, earClip, SurfaceError } from '../src/surface.js';
import { compute, computeAll, Tracer } from '../src/solve.js';
import { surfText } from '../src/certify.js';
import { docOf, gluings, halving, L2 } from './helpers.js';

function checkInvariants(m) {
  const { F } = m;
  for (let h = 0; h < m.nh; h++) {
    const t = m.twin[h];
    assert.ok(m.twin[t] === h && m.tail[t] === m.tail[nxt(h)], 'twin');
    assert.ok(F.eq(m.vec[t], F.neg(F.rot(m.vec[h], m.x[h]))), 'vec');
    assert.equal(mod(m.x[h] + m.x[t], F.N), 0, 'x');
    if (h % 3 === 0) {
      assert.ok(F.isZero(F.add(F.add(m.vec[h], m.vec[h + 1]), m.vec[h + 2])), 'closing');
      assert.ok(F.sgnCross(m.vec[h], m.vec[h + 1]) > 0, 'orientation');
    }
  }
}
function checkTraces(F, m) {
  for (let h = 0; h < m.nh; h++) {
    const r = m.trace(h);
    assert.equal(m.charts.cls[r.end], m.vert[m.tail[m.twin[h]]]);
    // pieces add up to the length
    let L = 0;
    const pt = o => {
      const s = m.charts.segs[o.v ?? o.s], z = F.approx(s.pos), d = F.approx(F.zeta(s.dir));
      const a = o.v !== undefined ? 0 : F.re(o.at);
      return [z.re + a * d.re, z.im + a * d.im];
    };
    for (const q of r.pieces) { const [x, y] = pt(q.from), [u, v] = pt(q.to); L += Math.hypot(x - u, y - v); }
    assert.ok(Math.abs(L - m.len(h)) < 1e-9, `${L} ${m.len(h)}`);
  }
}

test('meshes of many gluings: invariants, Delaunay, traces, cone count', () => {
  let n = 0, flats = 0;
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    let m;
    try { m = meshOf(F, c); } catch (e) { throw new Error(name + ': ' + e.stack); }
    checkInvariants(m);
    const cones = c.classes.filter(x => x.units < F.N);
    flats += c.classes.length - cones.length;
    assert.equal(m.nv, cones.length, name);
    assert.equal(m.nh, 6 * (m.nv - 2), name);
    for (let v = 0; v < m.nv; v++) assert.ok(m.tail.includes(v), name);
    try { checkTraces(F, m); } catch (e) { e.message = name + ': ' + e.message; throw e; }
    // random flips keep everything consistent
    let seed = 7;
    for (let q = 0; q < 12; q++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      const h = seed % m.nh;
      if (m.convexQuad(h)) m.flip(h);
    }
    checkInvariants(m);
    try { checkTraces(F, m); } catch (e) { e.message = name + ' after flips: ' + e.message; throw e; }
    m.delaunay();
    checkInvariants(m);
    n++;
  }
  console.log(`# ${n} gluings, ${flats} flat vertices removed`);
  assert.ok(n > 60);
});

const rect = (w, h) => { const F = new Field(2); return { F, doc: docOf(F, [L2(F, [[w, 1], [h, 1], [w, 1], [h, 1]])]) }; };

test('the mesh in steps: the same one, left alone by the computation', () => {
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const it = meshSteps(F, c);
    let s;
    while (!(s = it.next()).done) assert.equal(s.value, undefined);
    const text = surfText(s.value, name), first = compute(F, c, new Tracer(), s.value).next().value;
    assert.equal(text, surfText(meshOf(F, c), name));
    assert.equal(first.mesh, s.value);
    const run = compute(F, c, new Tracer(), s.value);
    let r;
    while (!(r = run.next()).done);
    assert.equal(surfText(s.value, name), text);
    assert.deepEqual(r.value.flipLog, computeAll(F, c).flipLog, name);
  }
});
test('thin surfaces: more flips than 20000 are no error', () => {
  const { F, doc } = rect(50000, 1), D = halving(doc, 0, F.rat(1, 3)), c = M.check(D);
  assert.ok(c.ok);
  const m = meshOf(F, c);
  checkInvariants(m);
  for (let h = 0; h < m.nh; h++) assert.ok(!m.nonDelaunay(h));
});
test('a doubly covered rectangle 1 x 10000 is recognized', () => {
  const { F, doc } = rect(10000, 1), c = M.check(halving(doc, 0, F.zero)), r = computeAll(F, c);
  assert.ok(r.ok && r.flat);
});
test('failures have a code', () => {
  const F = new Field(2), P = [F.zero, F.one, F.zero, F.one];
  assert.throws(() => earClip(F, P), e => e instanceof SurfaceError && e.code === 'mesh');
});
test('ear clipping: a polygon with dents and a straight angle, every triangle counterclockwise', () => {
  const F = new Field(2), teeth = [[1, 1], [1, -1], [1, -1], [1, 1], [1, 1], [1, -1], [1, -1], [1, 1], [1, 1]];
  const s = L2(F, [[2, 0], [3, 1], [2, 1], ...teeth, [2, 1]]), z = [F.zero];
  assert.equal(invalid(F, s), null);
  s.dirs.slice(1).forEach((_, e) => z.push(F.add(z[e], F.mul(s.lens[e], F.zeta(s.dirs[e])))));
  const t = earClip(F, z), area = t.map(([a, b, c]) => F.im(F.cross(F.sub(z[b], z[a]), F.sub(z[c], z[a]))) / 2);
  assert.equal(t.length, z.length - 2);
  assert.ok(Math.min(...area) > 0);
  assert.ok(Math.abs(area.reduce((x, y) => x + y) - 8) < 1e-12);
});
