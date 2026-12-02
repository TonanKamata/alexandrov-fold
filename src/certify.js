// What the exact certifier (wasm/certify_wasm.cpp) receives, and what its answer proves.
import { applyFlips, prv } from './surface.js';
import { faceInfo } from './solve.js';

// The surface in the input format of certify_surf.
export function surfText(m, name) {
  const { F } = m, pos = new Array(m.nh);
  for (let t = 0; t < m.nh; t += 3) { pos[t] = F.zero; pos[t + 1] = m.vec[t]; pos[t + 2] = F.add(m.vec[t], m.vec[t + 1]); }
  const ratio = (x, y) => { const { n, d } = F.rat(x, y); return d === 1n ? `${n[0]}` : `${n[0]}/${d}`; };
  const row = z => z.n.map(x => ratio(x, z.d)).join(' ');
  return `name ${name}\nN ${F.N}\nnv ${m.nv}\nnh ${m.nh}\ntail ${[...m.tail].join(' ')}\ntwin ${[...m.twin].join(' ')}\n`
    + `pos\n${pos.map(row).join('\n')}\n`;
}

// ---- the numbers of a certificate, in fixed point with B bits (errors count units in the last place) ----
const abs = x => (x < 0n ? -x : x);
const toFloat = (x, B) => {
  const s = abs(x).toString(2).length, k = Math.max(0, s - 64);
  return Number(x >> BigInt(k)) * 2 ** (k - B);
};
function parseDecimal(s, B) {                      // error < 1
  const m = /^(-?)(\d+)\.?(\d*)(?:e([+-]?\d+))?$/.exec(s);
  if (!m) throw new Error('the certificate has a number that cannot be read');
  const [, sign, i, f, e = '0'] = m, ex = BigInt(e) - BigInt(f.length);
  let n = BigInt(i + f) << BigInt(B);
  n = ex >= 0n ? n * 10n ** ex : n / 10n ** -ex;
  return sign ? -n : n;
}
const parseRatio = (s, B) => {                     // error < 1
  const [n, d = '1'] = s.split('/');
  return (BigInt(n) << BigInt(B)) / BigInt(d);
};
// The value of the polynomial with coefficients c, known up to w, at x, and a bound for its error:
// a step r x + c multiplies the error by |x| and adds less than 1 (rounding down) and w.
function horner(c, w, x, B) {
  const b = BigInt(B), y = abs(x);
  let r = 0n, e = 0n;
  for (let i = c.length - 1; i >= 0; i--) {
    r = ((r * x) >> b) + c[i];
    e = ((e * y) >> b) + 2n + w;
  }
  return [r, e];
}
// A bound for the absolute value of the derivative at all points of absolute value at most y.
function slope(c, w, y, B) {
  let r = 0n;
  for (let i = c.length - 1; i >= 1; i--) r = ((r * y) >> BigInt(B)) + 1n + (abs(c[i]) + w) * BigInt(i);
  return r;
}

// The squared distances of the certificate: {B, at(a, c) (fixed point), err (bound, fixed point)},
// values at theta, the root of f nearest to the given decimal t.
//   x, d: f changes its sign between x - d and x + d, so it has a root there;
//   w:    at least |x - t| + d, so the root nearest to t is within w of t, and so is that one;
//   f' does not vanish within w of t, so f has only one root there: |theta - x| <= d.
export function distances(nv, cert) {
  const big = Math.max(...cert.polys.flat().map(s => s.length), ...cert.f.map(s => s.length));
  const B = cert.s + 128 + 4 * big, one = 1n << BigInt(B);
  const f = cert.f.map(s => BigInt(s) << BigInt(B)), df = f.slice(1).map((c, i) => c * BigInt(i + 1));
  const at = (c, x) => horner(c, 0n, x, B), t = parseDecimal(cert.theta, B), refuse = () => {
    throw new Error('the certificate does not determine its root');
  };
  let x = t, last = null;
  for (let i = 0; i < 64; i++) {                   // Newton, until the steps are nothing but rounding
    const slopeAt = at(df, x)[0];
    if (slopeAt === 0n) refuse();
    const step = (at(f, x)[0] * one) / slopeAt;
    if (last !== null && abs(step) >= last) break;
    x -= step;
    last = abs(step);
    if (step === 0n) break;
  }
  const [v, e] = at(f, x), [v1, e1] = at(df, x);
  if (abs(v1) <= e1) refuse();
  const d = 2n * (((abs(v) + e) * one) / (abs(v1) - e1) + 1n);
  const [lo, eLo] = at(f, x - d), [hi, eHi] = at(f, x + d);
  if (abs(lo) <= eLo || abs(hi) <= eHi || lo < 0n === hi < 0n) refuse();
  const w = abs(x - t) + d + 1n, [u, eu] = at(df, t);   // + 1: the rounding of t, twice here and below
  if (abs(u) - eu <= ((slope(df, 0n, abs(t) + w + 1n, B) * (w + 1n)) >> BigInt(B)) + 1n) refuse();
  let err = 0n;
  const val = cert.polys.map(p => {
    const c = p.map(s => parseRatio(s, B)), [y, ey] = horner(c, 1n, x, B);
    const ed = ((slope(c, 1n, abs(x) + d, B) * d) >> BigInt(B)) + 1n + ey;
    if (ed > err) err = ed;
    return y;
  });
  return { B, err, at: (a, c) => {
    const i = a === c ? -1 : cert.key_of[Math.min(a, c) * nv + Math.max(a, c)];
    if (i !== -1 && val[i] === undefined) throw new Error('the certificate lacks a distance');
    return i === -1 ? 0n : val[i];
  } };
}

// The same from the coordinates of an interval proof, at the centre of the box of the proof.
export function boxDistances(box) {
  const B = box.bits, X = box.coordinates.map(p => p.map(BigInt));
  return { B, err: 0n, at: (a, c) => X[a].reduce((s, x, i) => s + (x - X[c][i]) ** 2n, 0n) >> BigInt(B) };
}

// The proved polyhedron on the polygons.  out: the answer of alex_certify for surfText(m0).
// Returns null if nothing was proved, {flat: true} for a doubly covered polygon, or
// {mesh, edges: [{h, theta, pieces}], ...} as compute() does.
//
// The certificate proves the squared distances D, the numbers of edges and faces, and that
// the triangulation after the flips, with its vertices at these distances, bounds a convex
// body.  An edge of that triangulation is an edge of the polyhedron unless its two triangles
// lie in one plane (the Gram determinant of their four vertices vanishes).  The determinants
// are known up to a bound; those that exceed it are not zero, and as many of them as there
// are edges settle the others.
// An interval proof shows more: the given triangles are the faces, so every edge of the
// triangulation is one of the polyhedron; the distances at the centre of its box serve for
// the angles that are drawn.
export function confirmed(m0, out, tracer) {
  const rec = out.record;
  if (rec.status === 'flat-certified') return { flat: true };
  const box = rec.proof === 'interval' ? out.interval : null;
  if (rec.status !== 'certified' || !(box || out.certificate)) return null;
  const m = applyFlips(m0.clone(), out.bi_flips), { F } = m, nv = m.nv;
  // the triangles of the proof, compared exactly (an answer of an older certifier has none for
  // the proof in a number field)
  const triangles = box ? box.triangles : out.certificate.triangles;
  if (!Array.isArray(triangles))
    throw new Error('the certificate does not name its triangles (made by an older version): certify again');
  if (triangles.flat().join() !== [...m.tail].join())
    throw new Error('the certificate belongs to another triangulation');
  const D = box ? boxDistances(box) : distances(nv, out.certificate), B = BigInt(D.B);
  let max = 0n;
  for (let a = 0; a < nv; a++) for (let c = a + 1; c < nv; c++) {
    const d = D.at(a, c);
    if (d <= 0n) throw new Error('the certificate has a distance that is not positive');
    if (d > max) max = d;
  }
  for (let h = 0; h < m.nh; h++) {                 // and the distances are the lengths of its edges
    const z = F.approx(m.vec[h]), l = z.re * z.re + z.im * z.im, d = toFloat(D.at(m.tail[h], m.tail[m.twin[h]]), D.B);
    if (!(Math.abs(l - d) <= 1e-9 * d)) throw new Error('the certificate belongs to another triangulation');
  }
  // The error of a determinant, in units 2^-B.  Let d bound the error of an entry of G: 3/2 of that of a
  // distance and the rounding of the half, divided by max, and the rounding of the quotient.  The
  // computed entries are at most 1, as 0 < D <= max; let d <= 1/16.  Then a product has error at most
  // (2 + 1/16) d + 1, a 2 x 2 minor at most 4.2 d + 2, its product with an entry at most
  // 2.3 d + 4.2 d + 3, and the determinant, the sum of three, at most 20 d + 9 < 1000 d.
  const all = [], d = ((3n * D.err + 2n) << B) / (2n * max) + 2n, bound = 1000n * d;
  if (!box && d > 1n << (B - 4n)) throw new Error('the certificate is not precise enough');
  for (let h = 0; h < m.nh; h++) if (h < m.twin[h]) {
    const a = m.tail[h], t = m.twin[h], p = [m.tail[t], m.tail[prv(h)], m.tail[prv(t)]];
    const G = p.map(x => p.map(y => (((D.at(a, x) + D.at(a, y) - D.at(x, y)) / 2n) << B) / max));
    const mul = (x, y) => (x * y) >> B, g = (i, j) => G[i][j];
    const det = mul(g(0, 0), mul(g(1, 1), g(2, 2)) - mul(g(1, 2), g(1, 2)))
      - mul(g(0, 1), mul(g(0, 1), g(2, 2)) - mul(g(1, 2), g(0, 2)))
      + mul(g(0, 2), mul(g(0, 1), g(1, 2)) - mul(g(1, 1), g(0, 2)));
    const sin = Math.sqrt(Math.max(0, toFloat(det, D.B) * toFloat(G[0][0], D.B)));
    const cos = toFloat(mul(G[0][0], G[1][2]) - mul(G[0][1], G[0][2]), D.B);
    all.push({ h, edge: !!box || abs(det) > bound, theta: Math.atan2(sin, cos) });
  }
  const edges = all.filter(e => e.edge).map(({ h, theta }) => ({ h, theta, pieces: tracer.get(m, h) }));
  if (edges.length !== rec.n_edges) throw new Error('the edges could not be told from the flat ones');
  const info = faceInfo(m, edges);
  if (info.faceSizes.join() !== rec.face_sizes.slice().sort((a, b) => a - b).join())
    throw new Error('the faces differ from the certificate');
  return { ok: true, flat: false, mesh: m, edges, V: nv, E: edges.length, ...info,
    margin: Math.min(...edges.map(e => Math.PI - e.theta)), gap: 0, kappaErr: 0, flips: out.bi_flips.length };
}
const edgeKey = (m, h) => [h, m.twin[h]].map(g => `${m.sc[g]},${m.se[g]},${m.F.key(m.vec[g])}`).sort()[0];
// Do two results have the same edges on the polygons?
export function sameEdges(a, b) {
  const A = new Set(a.edges.map(e => edgeKey(a.mesh, e.h)));
  return A.size === b.edges.length && b.edges.every(e => A.has(edgeKey(b.mesh, e.h)));
}
const BOX_NOTE = 'triangles: the faces (vertices in the order of the half-edges of surface after flips); '
  + 'edges: [u, v, squared length in powers of the N-th root of unity]; '
  + 'coordinates: integers, to be divided by 2^bits. The equations |x_u - x_v|^2 = squared length have exactly one solution x '
  + 'with all coordinates within 2^(-bits/2) of the given ones (and x_a = 0, x_b on the first axis, x_c in the plane of the '
  + 'first two, for the first triangle abc), and there every vertex lies strictly on the same side of the plane of every '
  + 'triangle it does not belong to. tools/check-certificate.mjs checks this';
const DISTANCE_NOTE = 'D[a][c] (a < c) is the polynomial polys[key_of[a * nv + c]] (coefficients from the constant term on) '
  + 'at theta, the root of f nearest to the given decimal; triangles: those of the surface after flips (vertices in the '
  + 'order of its half-edges)';
// The file offered for download.
export function certificateFile(docJson, m0, out, res, stamp) {
  const rec = { ...out?.record };
  for (const k of ['name', 'minpoly', 'D', 'bi_s', 'bi_ms', 'total_s', 'total_ms', 'rim_s', 'tries']) delete rec[k];
  const ends = e => [res.mesh.tail[e.h], res.mesh.tail[res.mesh.twin[e.h]]];
  const box = !res.flat && rec.proof === 'interval' ? out.interval : null;
  return {
    format: 'alexandrov-fold certificate 1', date: stamp, document: docJson,
    surface: surfText(m0, 'surface'), flips: res.flat ? res.flipLog : out.bi_flips,
    ...(res.flat ? { kind: 'doubly covered polygon', rim: res.edges.map(ends) } : {
      kind: 'convex polyhedron', record: rec, edges: res.edges.map(ends),
      ...(box ? { interval_proof: { note: BOX_NOTE, nv: out.nv, ...box } }
        : { squared_distances: { note: DISTANCE_NOTE, nv: out.nv, ...out.certificate } }),
    }),
  };
}
