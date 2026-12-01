// Numeric Bobenko-Izmestiev continuation: radii r of a generalized convex polytope over the
// metric, curvatures kappa = t * kappa0 with t from 1 down to 0.  `solve` is a generator that
// yields its state after every accepted step and every flip, so the edges can be drawn live.
import { nxt, prv, drain } from './surface.js';

const PI = Math.PI;
const clip = x => Math.max(-1, Math.min(1, x));

// The step of the continuation that was tried does not work (a shorter one may).
class NumericFailure extends Error {}
const giveUp = e => { if (!(e instanceof NumericFailure)) throw e; };

export function fromMesh(m) {
  const len = new Float64Array(m.nh);
  for (let h = 0; h < m.nh; h++) len[h] = m.len(h);
  return { nv: m.nv, tail: Int32Array.from(m.tail), twin: Int32Array.from(m.twin), len, log: [] };
}
const copy = M => ({ nv: M.nv, tail: M.tail.slice(), twin: M.twin.slice(), len: M.len.slice(), log: M.log.slice() });

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const norm = p => Math.sqrt(dot(p, p));
const perp = (p, e) => { const c = dot(p, e); return [p[0] - c * e[0], p[1] - c * e[1], p[2] - c * e[2]]; };
const angleBetween = (p, q) => Math.acos(clip(dot(p, q) / (norm(p) * norm(q))));

// The tetrahedron over triangle t: base in the plane z = 0, apex A.
export function tetra(M, r, t) {
  const [a, b, c] = M.len.subarray(3 * t, 3 * t + 3), T = [0, 1, 2].map(s => r[M.tail[3 * t + s]]);
  const x2 = (a * a + c * c - b * b) / (2 * a), y2 = Math.sqrt(Math.max(c * c - x2 * x2, 0));
  const X = (T[0] * T[0] - T[1] * T[1] + a * a) / (2 * a);
  const Y = (T[0] * T[0] - T[2] * T[2] + x2 * x2 + y2 * y2 - 2 * X * x2) / (2 * y2);
  const z2 = T[0] * T[0] - X * X - Y * Y;
  return { P: [[0, 0, 0], [a, 0, 0], [x2, y2, 0]], A: [X, Y, Math.sqrt(Math.max(z2, 1e-300))], z2, a, x2, y2 };
}

// om[h]: dihedral angle at the spoke over the start of h; al[h]: at the base edge h.
function geometry(M, r) {
  const n = M.tail.length / 3, om = new Float64Array(3 * n), al = new Float64Array(3 * n);
  const kappa = new Float64Array(M.nv).fill(2 * PI);
  let minz = Infinity;
  for (let t = 0; t < n; t++) geomTri(M, r, t, om, al, z2 => { if (!(z2 >= minz)) minz = z2; });
  for (let h = 0; h < 3 * n; h++) kappa[M.tail[h]] -= om[h];
  return { om, al, kappa, minz };
}
function geomTri(M, r, t, om, al, seen) {
  const { P, A, z2 } = tetra(M, r, t);
  if (seen) seen(z2);
  for (let s = 0; s < 3; s++) {
    const v = P[s], w = P[(s + 1) % 3], u = P[(s + 2) % 3];
    let e = sub(v, A), l = norm(e);
    e = e.map(x => x / l);
    om[3 * t + s] = angleBetween(perp(sub(w, A), e), perp(sub(u, A), e));
    e = sub(w, v); l = norm(e);
    e = e.map(x => x / l);
    al[3 * t + s] = angleBetween(perp(sub(u, v), e), perp(sub(A, v), e));
  }
}

// Jacobian d kappa / d r by the closed derivatives of om (forward mode over the 3 radii).
function jacobian(M, r) {
  const nv = M.nv, J = new Float64Array(nv * nv), n = M.tail.length / 3;
  for (let t = 0; t < n; t++) {
    const { P, A, a, x2, y2, z2 } = tetra(M, r, t);
    const v = [0, 1, 2].map(s => M.tail[3 * t + s]), R = v.map(i => r[i]);
    const dX = [R[0] / a, -R[1] / a, 0];
    const dY = [0, 1, 2].map(q => ((q === 0 ? R[0] : q === 2 ? -R[2] : 0) - dX[q] * x2) / y2);
    const dZ = [0, 1, 2].map(q => (z2 > 1e-300 ? ((q === 0 ? R[0] : 0) - A[0] * dX[q] - A[1] * dY[q]) / A[2] : 0));
    for (let s = 0; s < 3; s++) {
      const V = P[s], W = P[(s + 1) % 3], U = P[(s + 2) % 3];
      const e0 = sub(V, A), l = norm(e0), e = e0.map(x => x / l);
      const wA = sub(W, A), uA = sub(U, A);
      const pw = perp(wA, e), pu = perp(uA, e), nw = norm(pw), nu = norm(pu);
      const c = clip(dot(pw, pu) / (nw * nu)), sn = Math.sqrt(1 - c * c);
      if (sn === 0) continue;
      for (let q = 0; q < 3; q++) {
        const dA = [dX[q], dY[q], dZ[q]], de0 = dA.map(x => -x), dl = dot(e, de0);
        const de = de0.map((x, i) => (x - e[i] * dl) / l);
        const dperp = f => {
          const k = dot(f, e), dk = -dot(dA, e) + dot(f, de);
          return [0, 1, 2].map(i => -dA[i] - dk * e[i] - k * de[i]);
        };
        const dw = dperp(wA), du = dperp(uA);
        const dc = (dot(dw, pu) + dot(pw, du)) / (nw * nu) - c * (dot(pw, dw) / (nw * nw) + dot(pu, du) / (nu * nu));
        J[v[s] * nv + v[q]] -= -dc / sn;
      }
    }
  }
  return J;
}
function gauss(A, b, n) {                          // partial pivoting; null if singular
  A = A.slice(); b = b.slice();
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(A[i * n + c]) > Math.abs(A[p * n + c])) p = i;
    if (!(Math.abs(A[p * n + c]) > 0)) return null;
    if (p !== c) {
      for (let j = 0; j < n; j++) { const x = A[c * n + j]; A[c * n + j] = A[p * n + j]; A[p * n + j] = x; }
      const x = b[c]; b[c] = b[p]; b[p] = x;
    }
    for (let i = c + 1; i < n; i++) {
      const f = A[i * n + c] / A[c * n + c];
      if (f === 0) continue;
      for (let j = c; j < n; j++) A[i * n + j] -= f * A[c * n + j];
      b[i] -= f * b[c];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) b[i] -= A[i * n + j] * b[j];
    b[i] /= A[i * n + i];
  }
  return b;
}

function cornerAngle(M, h) {
  const a = M.len[h], b = M.len[nxt(h)], c = M.len[prv(h)];
  return Math.acos(clip((a * a + c * c - b * b) / (2 * a * c)));
}
function flip(M, h) {                       // same slots as Mesh.flip
  const t = M.twin[h], TA = (h / 3) | 0, TB = (t / 3) | 0;
  if (TA === TB) return false;
  const h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
  const ai = cornerAngle(M, h) + cornerAngle(M, t1), aj = cornerAngle(M, h1) + cornerAngle(M, t);
  if (ai >= PI - 1e-12 || aj >= PI - 1e-12) return false;
  const k = M.tail[h2], l = M.tail[t2];
  const nw = Math.sqrt(Math.max(0, M.len[h2] ** 2 + M.len[t1] ** 2 - 2 * M.len[h2] * M.len[t1] * Math.cos(ai)));
  const outer = [t1, h2, t2, h1], slot = [3 * TA, 3 * TA + 2, 3 * TB, 3 * TB + 1], lk = 3 * TA + 1, kl = 3 * TB + 2;
  const old = outer.map(g => [M.tail[g], M.len[g], M.twin[g]]);
  old.forEach(([ta, le, tw], q) => {
    const s = slot[q], w = outer.indexOf(tw);
    M.tail[s] = ta; M.len[s] = le;
    M.twin[s] = w >= 0 ? slot[w] : tw;
    if (w < 0) M.twin[tw] = s;
  });
  M.tail[lk] = l; M.tail[kl] = k; M.len[lk] = M.len[kl] = nw; M.twin[lk] = kl; M.twin[kl] = lk;
  M.log.push(h);
  return true;
}

function* makeConvex(M, r, info) {
  const g = geometry(M, r);
  for (let n = 0; n < 10000; n++) {
    let best = -1, bx = 1e-11;
    for (let h = 0; h < M.tail.length; h++) {
      if (h > M.twin[h]) continue;
      const x = g.al[h] + g.al[M.twin[h]] - PI;
      if (x > bx) { bx = x; best = h; }
    }
    if (best < 0) return;
    const t = M.twin[best];
    if (!flip(M, best)) throw new NumericFailure('non-flippable non-convex edge');
    for (const T of [(best / 3) | 0, (t / 3) | 0]) geomTri(M, r, T, g.om, g.al);
    yield { phase: 'flip', M, r, al: g.al, ...info };
  }
  throw new NumericFailure('too many flips');
}
const maxAbs = v => { let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); return m; };
const restore = (M, s) => { M.tail.set(s.tail); M.twin.set(s.twin); M.len.set(s.len); M.log = s.log.slice(); };

// `flat(M, al, t)`, if given, is asked after every step whether the surface is recognized as a
// doubly covered polygon; a non-null answer ends the computation.
// Yields {phase: 'start' | 'flip' | 'step', M, r, al, t, kappa}; returns {ok, M, r, t, geom, error}.
export function* solve(M0, flat = null) {
  const M = copy(M0), nv = M.nv, big = Math.max(...M.len);
  let R0 = big, r, g = { kappa: null };
  for (;;) {
    restore(M, M0);
    r = new Float64Array(nv).fill(R0);
    let ok = false;
    try {
      if (geometry(M, r).minz > 0) {
        yield* makeConvex(M, r, { t: 1, steps: 0, kappa: g.kappa });
        g = geometry(M, r);
        ok = g.minz > 0 && Math.min(...g.kappa) > 0;
      }
    } catch (e) { giveUp(e); ok = false; }
    if (ok) break;
    R0 *= 2;
    if (R0 > 1e6 * big) return { ok: false, error: 'no start', M, r, t: 1 };
  }
  const k0 = g.kappa.slice();
  let t = 1, dt = 1, steps = 0;
  yield { phase: 'start', M, r, al: g.al, t, kappa: g.kappa, steps };
  while (t > 0) {
    const tn = Math.max(0, t - dt), snap = copy(M), rs = r.slice();
    let good = false, lamPrev = 1;
    try {
      for (let it = 0; it < 30; it++) {
        const c = geometry(M, r), F = c.kappa.map((x, i) => x - tn * k0[i]), f = maxAbs(F);
        if (!(c.minz > 0) || !Number.isFinite(f)) break;
        const J = jacobian(M, r);
        let row = 0;
        for (let i = 0; i < nv; i++) {
          let s = 0;
          for (let j = 0; j < nv; j++) s += Math.abs(J[i * nv + j]);
          row = Math.max(row, s);
        }
        if (f < 1e-11 || f < 64 * Number.EPSILON * row * Math.max(...r)) { good = true; g = c; break; }
        let dr;
        if (tn === 0) {
          const mu = 1e-7 * row, B = new Float64Array(nv * nv), b = new Float64Array(nv);
          for (let i = 0; i < nv; i++) for (let j = 0; j < nv; j++) {
            for (let q = 0; q < nv; q++) B[i * nv + j] += J[q * nv + i] * J[q * nv + j];
            b[i] -= J[j * nv + i] * F[j];
          }
          for (let i = 0; i < nv; i++) B[i * nv + i] += mu * mu;
          dr = gauss(B, b, nv);
        } else dr = gauss(J, F.map(x => -x), nv);
        if (!dr) break;
        let lam = 1, done = false;
        while (lam > 1e-3) {
          const rn = r.map((x, i) => x + lam * dr[i]);
          if (Math.min(...rn) > 0) {
            const c2 = geometry(M, rn);
            if (c2.minz > 0 && maxAbs(c2.kappa.map((x, i) => x - tn * k0[i])) < f * (1 - 0.25 * lam) + 1e-13) {
              r = rn;
              done = true;
              break;
            }
          }
          lam /= 2;
        }
        if (!done) break;
        if (tn === 0 && it > 0 && lam <= 0.25 && lam < lamPrev) break;
        lamPrev = lam;
        yield* makeConvex(M, r, { t, steps, kappa: g.kappa });   // the accepted t, not the one being tried
      }
    } catch (e) { giveUp(e); good = false; }
    if (good) {
      t = tn; dt = Math.min(1.5 * dt, 0.5); steps++;
      yield { phase: 'step', M, r, al: g.al, t, kappa: g.kappa, steps };
      const rim = flat && t < 0.6 ? flat(M, g.al, t) : null;
      if (rim) return { ok: true, flat: rim, M, r, t, geom: geometry(M, r), steps };
    } else {
      restore(M, snap); r = rs; dt /= 2;
      if (dt < 1e-6) {
        const geom = geometry(M, r), rim = flat ? flat(M, geom.al, t) : null;
        return rim ? { ok: true, flat: rim, M, r, t, geom, steps } : { ok: false, error: 'stall', M, r, t, geom, steps };
      }
    }
  }
  const geom = geometry(M, r);
  if (!(maxAbs(geom.kappa) < 1e-8) || !(geom.minz > 0)) return { ok: false, error: 'accuracy', M, r, t: 0, geom, steps };
  return { ok: true, M, r, t: 0, geom, steps };
}
export const theta = (M, al) => al.map((x, h) => x + al[M.twin[h]]);
export const solveAll = (M0, flat) => drain(solve(M0, flat));
