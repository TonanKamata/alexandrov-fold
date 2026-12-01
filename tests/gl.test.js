// The projection of the 3D view, as computed for the shaders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { View3D } from '../src/ui/gl.js';

const view = o => ({
  u: 1, zoom: 1, pad: [0, 0], center: [1, 2, 3], radius: 2, q: [1, 0, 0, 0], flat: { x: 0.5, y: -0.25, s: 40 }, ...o,
});
// the pixel of a point, measured from the middle of the canvas (y upwards), and its depth in [-1, 1]
function project(o, w, h, p) {
  const { m, v } = View3D.prototype.matrices.call(o, w, h);
  const mul = (A, x) => [0, 1, 2, 3].map(i => A[i] * x[0] + A[4 + i] * x[1] + A[8 + i] * x[2] + A[12 + i] * x[3]);
  const [x, y, z, t] = mul(m, mul(v, [...p, 1]));
  return [x / t * w / 2, y / t * h / 2, z / t];
}
const near = (a, b, eps, name) => assert.ok(Math.abs(a - b) < eps, `${name}: ${a} and ${b}`);

test('3D view: at the start the plane of the paper is seen as on the board', () => {
  for (const [w, h] of [[800, 600], [390, 780], [1600, 300]])
    for (const q of [[1, 0, 0, 0], [0.6, 0, 0.8, 0], [-0.5, 0.5, 0.5, 0.5]]) {
      const o = view({ u: 0, q });
      for (const p of [[0.5, -0.25, 0], [2, 1, 0], [-1, 0.5, 0]]) {
        const [x, y] = project(o, w, h, p);
        near(x, (p[0] - o.flat.x) * o.flat.s, 1e-2, 'x');
        near(y, (p[1] - o.flat.y) * o.flat.s, 1e-2, 'y');
      }
    }
});
test('3D view: the folded polyhedron is in the middle and fits into the part that is free', () => {
  const at = (o, d) => o.center.map((x, i) => x + d[i]);
  for (const [w, h] of [[800, 600], [390, 780], [1600, 300]])
    for (const pad of [[0, 0], [120, 80]])
      for (const q of [[1, 0, 0, 0], [0.6, 0, 0.8, 0], [0.5, 0.5, -0.5, 0.5]]) {
        const o = view({ q, pad });
        const [x, y] = project(o, w, h, o.center);
        near(x, 0, 1e-3, 'x of the center');
        near(y, 0, 1e-3, 'y of the center');
        for (let i = 0; i < 200; i++) {
          const z = 1 - (2 * i + 1) / 200, a = 2.4 * i, r = Math.sqrt(1 - z * z);
          const [X, Y, Z] = project(o, w, h, at(o, [r * Math.cos(a), r * Math.sin(a), z].map(c => c * o.radius)));
          assert.ok(Math.abs(X) <= (w - pad[0]) / 2 + 1 && Math.abs(Y) <= (h - pad[1]) / 2 + 1, `${X}, ${Y} in ${w} x ${h}`);
          assert.ok(Math.abs(Z) < 1, `depth ${Z}`);
        }
      }
});
test('3D view: zoom, and the short way round', () => {
  const p = [1.5, 2, 3], o = view(), size = z => project(view({ zoom: z }), 800, 600, p)[0];
  assert.ok(size(2) > 1.8 * size(1) && size(1) > 0);
  // q and -q are the same rotation, also half way
  for (const u of [0, 0.3, 0.7, 1]) {
    const a = project({ ...o, u, q: [0.6, 0, 0.8, 0] }, 800, 600, p);
    const b = project({ ...o, u, q: [-0.6, 0, -0.8, 0] }, 800, 600, p);
    a.forEach((x, i) => near(x, b[i], 1e-3, `u = ${u}`));
  }
});
