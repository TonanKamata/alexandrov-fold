#!/usr/bin/env node
// Check the interval proofs in certificate files of the page, without the certifier.
const USAGE = `Check the interval proofs in certificate files of the page, without the certifier.

  node tools/check-certificate.mjs [--controls] FILE.json ...

A file with an "interval_proof" states that the surface (triangles glued along their edges,
the positions of their corners exact in Q(zeta_N)) is the boundary of a convex polyhedron
with the listed triangles as faces. Everything is done again here from the surface and the
flips, in exact rational arithmetic with rational bounds for pi, the cosines and the sines:

 1. the triangles are positively oriented, glued edges have the same length and opposite
    directions, the surface is connected with V - E + F = 2, and V >= 4;
 2. every flip is made in a strictly convex quadrilateral; the result has the listed
    triangles and the listed squared edge lengths;
 3. Krawczyk: the equations |x_u - x_v|^2 = l_uv^2 (3V - 6 equations; the first vertex of the
    first triangle at 0, the second on the first axis, the third in the plane of the first
    two: 3V - 6 coordinates) have exactly one solution in the box of radius 2^(-bits/2);
 4. in the whole box every vertex lies strictly on one side, the same for all, of the plane
    of every triangle it does not belong to.

By 4 every triangle is a face of the convex hull, and by 1 they are all of its faces: the
boundary of the hull is the surface. The document in the file (the polygons and the gluing)
is not compared with the surface, and the other kinds of certificates are not checked here.
--controls: alter every certificate in several ways as well; all of these have to be refused, each
for the reason it was made for (an altered proof is put into the gauge again where that is needed
to reach the check it is meant for).
Node.js only: this file imports nothing from the page or the certifier. Exit status 0 if
every file can be read and every one with an interval proof is confirmed (and, with
--controls, all altered certificates are refused for their reasons).`;
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

class Refused extends Error {}
function need(ok, why) {
  if (!ok) throw new Refused(why);
}

// ---- integers (BigInt) and rationals -------------------------------------------------------
const abs = a => (a < 0n ? -a : a);
const floorDiv = (a, b) => {                         // the floor of a / b
  const q = a / b;
  return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
};
// Lehmer's gcd (Knuth, TAOCP 4.5.2, Algorithm L) on two levels. The quotients of Euclid's
// algorithm are found from the leading 48 bits of a and b, and their product, a 2x2 matrix of
// determinant +-1, is applied to a and b at once; on large numbers this is first done on their
// leading CHUNK bits, and that matrix applied to the whole numbers. A matrix of determinant +-1
// keeps the gcd whatever the quotients were, so they only decide how fast it goes.
// (Plain Euclid takes about 0.1 s on numbers of 27 000 bits, which the checks reach.)
const CHUNK = 4096;
// the bit length of x > 0, counted down from an upper bound n (a shift that leaves a few bits is cheap)
function bitLength(x, n = x.toString(16).length * 4) {
  while (n > 64 && (x >> BigInt(n - 64)) === 0n) n -= 64;
  while ((x >> BigInt(n - 1)) === 0n) n--;
  return n;
}
function quot(p, d) {                                // floor(p / d) for 0 <= p < 2^50, 0 < d
  let q = Math.floor(p / d);
  while (q * d > p) q--;
  while ((q + 1) * d <= p) q++;
  return q;
}
// One step on a >= b > 0, a of n >= 64 bits: the cosequence (A B; C D) of the leading 48 bits,
// null if none is sure.
function lehmerStep(a, b, n) {
  const shift = BigInt(n - 48);
  let x = Number(a >> shift), y = Number(b >> shift), A = 1, B = 0, C = 0, D = 1;
  for (;;) {
    if (y + C <= 0 || y + D <= 0) break;
    const q = quot(x + A, y + C);
    if (q !== quot(x + B, y + D)) break;
    [A, C] = [C, A - q * C];
    [B, D] = [D, B - q * D];
    [x, y] = [y, x - q * y];
  }
  return B === 0 ? null : [BigInt(A), BigInt(B), BigInt(C), BigInt(D)];
}
// Reduce a >= b (both below 2^(CHUNK + 4)) until b < 2^stop; returns [a', b', M] with
// (a', b') = M (a, b), a' >= b' >= 0, det M = +-1.
function reduce(a, b, stop) {
  let M = [1n, 0n, 0n, 1n];
  const lim = 1n << BigInt(stop);
  let n = bitLength(a);
  while (b >= lim && b >= 1n << 64n) {
    n = bitLength(a, n);
    const L = lehmerStep(a, b, n);
    let A, B, C, D;
    if (L) {
      [A, B, C, D] = L;
      [a, b] = [A * a + B * b, C * a + D * b];
    } else {
      const q = a / b;
      [A, B, C, D] = [0n, 1n, 1n, -q];
      [a, b] = [b, a - q * b];
    }
    M = [A * M[0] + B * M[2], A * M[1] + B * M[3], C * M[0] + D * M[2], C * M[1] + D * M[3]];
  }
  return [a, b, M];
}
function gcd(a, b) {
  a = abs(a); b = abs(b);
  if (a < b) [a, b] = [b, a];
  let n = bitLength(a || 1n);
  while (b >= 1n << 64n) {
    n = bitLength(a, n);
    if (n > 2 * CHUNK) {
      const s = BigInt(n - CHUNK), [, , M] = reduce(a >> s, b >> s, CHUNK / 2 + 64);
      let x = abs(M[0] * a + M[1] * b), y = abs(M[2] * a + M[3] * b);
      if (x < y) [x, y] = [y, x];
      if (x < a) { [a, b] = [x, y]; continue; }
    }
    const L = lehmerStep(a, b, n);
    if (L) [a, b] = [L[0] * a + L[1] * b, L[2] * a + L[3] * b];
    else [a, b] = [b, a % b];
    if (a < b) [a, b] = [b, a];
  }
  while (b) [a, b] = [b, a % b];
  return a;
}
function intOf(s) {                                  // an integer from JSON: a string of digits or an integer number
  if (typeof s === 'number' && Number.isInteger(s)) return BigInt(s);
  if (typeof s === 'string' && /^[+-]?\d+$/.test(s)) return BigInt(s);
  throw new TypeError(`not an integer: ${JSON.stringify(s)}`.slice(0, 200));
}

class Q {
  constructor(n, d = 1n) {                           // d > 0, gcd(n, d) = 1
    this.n = n; this.d = d;
  }
  static of(n, d = 1n) {
    if (d === 0n) throw new RangeError('division by zero');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d);
    return g > 1n ? new Q(n / g, d / g) : new Q(n, d);
  }
  static parse(s) {                                  // "n", "n/d" or a decimal number
    if (typeof s === 'number' && Number.isInteger(s)) return new Q(BigInt(s));
    if (typeof s !== 'string') throw new TypeError(`not a rational number: ${JSON.stringify(s)}`.slice(0, 200));
    let m = /^([+-]?\d+)(?:\/(\d+))?$/.exec(s);
    if (m) return Q.of(BigInt(m[1]), m[2] === undefined ? 1n : BigInt(m[2]));
    m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s);
    if (m && (m[2] || m[3])) {
      const frac = m[3] || '', e = Number(m[4] || 0) - frac.length;
      const n = BigInt((m[1] === '-' ? '-' : '') + (m[2] + frac || '0'));
      return e >= 0 ? Q.of(n * 10n ** BigInt(e)) : Q.of(n, 10n ** BigInt(-e));
    }
    throw new TypeError(`not a rational number: ${JSON.stringify(s)}`.slice(0, 200));
  }
  // Sums and products after Henrici: common factors are removed before
  // multiplying, so that the gcds are taken of smaller numbers.
  add(o) {
    const g = gcd(this.d, o.d);
    if (g === 1n) {                                  // then the sum is in lowest terms
      const n = this.n * o.d + o.n * this.d;
      return n === 0n ? ZERO : new Q(n, this.d * o.d);
    }
    const s = this.d / g, t = this.n * (o.d / g) + o.n * s, g2 = gcd(t, g);
    if (t === 0n) return ZERO;
    return g2 === 1n ? new Q(t, s * o.d) : new Q(t / g2, s * (o.d / g2));
  }
  sub(o) { return this.add(o.neg()); }
  mul(o) {
    if (this.n === 0n || o.n === 0n) return ZERO;
    const g1 = gcd(this.n, o.d), g2 = gcd(o.n, this.d);
    return new Q((this.n / g1) * (o.n / g2), (this.d / g2) * (o.d / g1));
  }
  div(o) {
    if (o.n === 0n) throw new RangeError('division by zero');
    const inv = o.n < 0n ? new Q(-o.d, -o.n) : new Q(o.d, o.n);
    return this.mul(inv);
  }
  mulInt(k) { return Q.of(this.n * k, this.d); }
  divInt(k) { return Q.of(this.n, this.d * k); }
  neg() { return new Q(-this.n, this.d); }
  sign() { return this.n > 0n ? 1 : this.n < 0n ? -1 : 0; }
  cmp(o) { const x = this.n * o.d - o.n * this.d; return x > 0n ? 1 : x < 0n ? -1 : 0; }
  eq(o) { return this.n === o.n && this.d === o.d; }
  isZero() { return this.n === 0n; }
  toString() { return this.d === 1n ? `${this.n}` : `${this.n}/${this.d}`; }
}
const ZERO = new Q(0n), ONE = new Q(1n);
const zeros = n => Array(n).fill(ZERO);
const sameList = (p, q) => p.length === q.length && p.every((a, i) => a.eq(q[i]));
// round to the nearest integer, ties to even
function roundHalfEven(x) {
  const f = floorDiv(x.n, x.d), r = x.sub(new Q(f)).cmp(Q.of(1n, 2n));
  return r < 0 ? f : r > 0 ? f + 1n : (f % 2n === 0n ? f : f + 1n);
}

// ---- Q(zeta_N): lists of phi(N) rationals, powers of zeta_N from the constant term on ----
function polyDiv(a, b) {                             // exact, b monic; integer coefficients
  a = a.slice();
  const q = Array(a.length - b.length + 1).fill(0n);
  for (let i = q.length - 1; i >= 0; i--) {
    q[i] = a[i + b.length - 1];
    b.forEach((c, j) => { a[i + j] -= q[i] * c; });
  }
  if (a.some(x => x !== 0n)) throw new Error('cyclotomic: not exact');
  return q;
}
const cyclotomicMemo = new Map();
function cyclotomic(n) {
  if (!cyclotomicMemo.has(n)) {
    let p = [-1n, ...Array(n - 1).fill(0n), 1n];
    for (let d = 1; d < n; d++) if (n % d === 0) p = polyDiv(p, cyclotomic(d));
    cyclotomicMemo.set(n, p);
  }
  return cyclotomicMemo.get(n);
}

function piBounds(bits) {
  const small = Q.of(1n, 1n << BigInt(bits));
  const arctanInverse = k => {                       // alternating series: lower and upper bound
    let s = ZERO, lo = null;
    for (let n = 0; ; n++) {
      const t = Q.of(1n, BigInt(2 * n + 1) * BigInt(k) ** BigInt(2 * n + 1));
      s = n % 2 ? s.sub(t) : s.add(t);
      if (n % 2) lo = s;
      else if (t.cmp(small) < 0) return [lo, s];
    }
  };
  const a = arctanInverse(5), b = arctanInverse(239);
  return [a[0].mulInt(16n).sub(b[1].mulInt(4n)), a[1].mulInt(16n).sub(b[0].mulInt(4n))];
}

// floor(lo 2^P) and ceil(hi 2^P)
const floorCeil = (lo, hi, P) => [floorDiv(lo.n << BigInt(P), lo.d), -floorDiv(-hi.n << BigInt(P), hi.d)];

const fields = new Map();
class Field {
  static P = 400;                                    // bits of the bounds for cosines and sines

  static of(N) {
    if (!fields.has(N)) fields.set(N, new Field(N));
    return fields.get(N);
  }

  constructor(N) {
    if (!Number.isInteger(N) || N < 1) throw new RangeError(`N = ${N}`);
    const P = Field.P, fine = 1n << BigInt(P + 20), tiny = Q.of(1n, fine);
    this.N = N; this.phi = cyclotomic(N);
    this.deg = this.phi.length - 1;
    const [lo, hi] = piBounds(P + 40);
    this.cos = []; this.sin = [];
    for (let k = 0; k < N; k++) {
      const a = lo.mulInt(BigInt(2 * k)).divInt(BigInt(N));
      const x = Q.of(floorDiv(a.n * fine, a.d), fine);
      const dx = hi.mulInt(BigInt(2 * k)).divInt(BigInt(N)).sub(x);   // 0 <= true angle - x <= dx
      let term = ONE, n = 0, c = ZERO, s = ZERO;
      while (n < 8 || term.cmp(tiny) > 0) {
        if (n % 2 === 0) c = n % 4 === 0 ? c.add(term) : c.sub(term);
        else s = n % 4 === 1 ? s.add(term) : s.sub(term);
        n++;
        term = term.mul(x).divInt(BigInt(n));
      }
      const e = term.mulInt(2n).add(dx);            // x < 7 <= n: the tail is below 2 * term
      this.cos.push(floorCeil(c.sub(e), c.add(e), P));
      this.sin.push(floorCeil(s.sub(e), s.add(e), P));
    }
  }

  reduce(p) {
    p = p.slice();
    for (let i = p.length - 1; i >= this.deg; i--) {
      const c = p.pop();
      if (!c.isZero()) for (let j = 0; j < this.deg; j++) p[i - this.deg + j] = p[i - this.deg + j].sub(c.mulInt(this.phi[j]));
    }
    return p.concat(zeros(Math.max(0, this.deg - p.length)));
  }

  rot(p, k) {
    return this.reduce(zeros(((k % this.N) + this.N) % this.N).concat(p));
  }

  turn(p, q) {                                       // k with zeta^k p = q
    for (let k = 0; k < this.N; k++) if (sameList(this.rot(p, k), q)) return k;
    throw new Refused('glued edges are not turned into each other by a root of unity');
  }

  norm2(p) {
    const r = zeros(this.N);
    p.forEach((a, i) => {
      if (!a.isZero()) p.forEach((b, j) => {
        const at = (((i - j) % this.N) + this.N) % this.N;
        r[at] = r[at].add(a.mul(b));
      });
    });
    return this.reduce(r);
  }

  linear(p, table) {                                 // sum p_j table_j: bounds, scaled by 2^P
    let lo = ZERO, hi = ZERO;
    for (let j = 0; j < Math.min(p.length, table.length); j++) {
      const c = p[j], [a, b] = table[j], pos = c.sign() > 0;
      lo = lo.add(c.mulInt(pos ? a : b));
      hi = hi.add(c.mulInt(pos ? b : a));
    }
    return [lo, hi];
  }

  real(p) {                                          // of an element that is real
    const s = 1n << BigInt(Field.P);
    return this.linear(p, this.cos).map(v => v.divInt(s));
  }

  crossPositive(p, q) {                              // Im(conj(p) q) > 0 ?
    const r = zeros(this.N);
    p.forEach((a, i) => q.forEach((b, j) => {
      const at = (((j - i) % this.N) + this.N) % this.N;
      r[at] = r[at].add(a.mul(b));
    }));
    return this.linear(r, this.sin)[0].sign() > 0;  // undecided counts as no
  }
}

const nxt = h => (h % 3 === 2 ? h - 2 : h + 1);
const prv = h => (h % 3 === 0 ? h + 2 : h - 1);
const add = (p, q) => p.map((a, i) => a.add(q[i]));
const neg = p => p.map(a => a.neg());
const pairKey = (u, v) => (u <= v ? `${u},${v}` : `${v},${u}`);

class Surface {
  constructor(text) {
    if (typeof text !== 'string') throw new TypeError('the surface is not a string');
    const lines = text.split('\n');
    const get = k => {
      const l = lines.find(x => x.startsWith(k + ' '));
      if (l === undefined) throw new Error(`no line "${k}"`);
      return l.trim().split(/\s+/).slice(1);
    };
    const num = s => Number(intOf(s));
    const N = num(get('N')[0]), nh = num(get('nh')[0]);
    this.nv = num(get('nv')[0]);
    this.F = Field.of(N);
    const F = this.F;
    this.tail = get('tail').map(num); this.twin = get('twin').map(num);
    const at = lines.indexOf('pos') + 1;
    if (at === 0) throw new Error('no line "pos"');
    const pos = lines.slice(at, at + nh).map(l => l.trim().split(/\s+/).filter(Boolean).map(Q.parse));
    need(nh % 3 === 0 && pos.length === nh && nh === this.tail.length && nh === this.twin.length, 'sizes');
    need(pos.every(p => p.length === F.deg), 'degree');
    this.vec = pos.map((_, h) => add(pos[nxt(h)], neg(pos[h])));
    this.check();
  }

  check() {
    const nh = this.tail.length, tail = this.tail, twin = this.twin;
    const vs = [...new Set(tail)].sort((a, b) => a - b);
    need(vs.length === this.nv && vs.every((v, i) => v === i) && this.nv >= 4, 'vertices');
    for (let h = 0; h < nh; h++) {
      const g = twin[h];
      need(g >= 0 && g < nh && g !== h && twin[g] === h, 'twin');
      need(tail[g] === tail[nxt(h)], 'the ends of glued edges');
      if (h < g) this.F.turn(this.vec[g], neg(this.vec[h]));
    }
    for (let h = 0; h < nh; h += 3) need(this.F.crossPositive(this.vec[h], this.vec[h + 1]), 'orientation of a triangle');
    need(this.nv - nh / 2 + nh / 3 === 2, 'Euler characteristic');
    const seen = new Set([0]), todo = [0];
    while (todo.length) {
      const t = todo.pop();
      for (let h = 3 * t; h < 3 * t + 3; h++) {
        const u = Math.floor(twin[h] / 3);
        if (!seen.has(u)) { seen.add(u); todo.push(u); }
      }
    }
    need(seen.size === nh / 3, 'connected');
  }

  flip(h) {
    need(Number.isInteger(h) && h >= 0 && h < this.tail.length, 'flip of a half-edge that does not exist');
    const F = this.F, t = this.twin[h];
    need(Math.floor(h / 3) !== Math.floor(t / 3), 'flip inside a triangle');
    const h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const k = F.turn(this.vec[t], neg(this.vec[h]));
    const v = new Map([[t1, F.rot(this.vec[t1], k)], [t2, F.rot(this.vec[t2], k)], [h1, this.vec[h1]], [h2, this.vec[h2]]]);
    need(F.crossPositive(v.get(h2), v.get(t1)) && F.crossPositive(v.get(t2), v.get(h1)), 'flip in a quadrilateral that is not convex');
    const a = 3 * Math.floor(h / 3), b = 3 * Math.floor(t / 3);
    const outer = [t1, h2, t2, h1], slot = [a, a + 2, b, b + 1];
    const move = new Map(outer.map((g, i) => [g, slot[i]]));
    const tails = outer.map(g => this.tail[g]), twins = outer.map(g => this.twin[g]);
    outer.forEach((g, i) => { this.tail[slot[i]] = tails[i]; this.vec[slot[i]] = v.get(g); });
    slot.forEach((s, i) => {
      const o = move.has(twins[i]) ? move.get(twins[i]) : twins[i];
      this.twin[s] = o; this.twin[o] = s;
    });
    this.tail[a + 1] = tails[2]; this.tail[b + 2] = tails[1];        // l -> k and back
    this.vec[b + 2] = add(v.get(t1), v.get(h2));
    this.vec[a + 1] = neg(this.vec[b + 2]);
    this.twin[a + 1] = b + 2; this.twin[b + 2] = a + 1;
  }
}

// ---- the two parts of the proof ------------------------------------------------------------
// An approximate inverse of a square integer matrix over 2^bits, over 2^bits again.
function inverse(A, bits) {
  const n = A.length, B = BigInt(bits), one = 1n << B;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? one : 0n))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (abs(M[i][c]) > abs(M[p][c])) p = i;
    need(M[p][c] !== 0n, 'singular');
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    M[c] = M[c].map(x => floorDiv(x << B, d));
    for (let i = 0; i < n; i++) {
      const f = M[i][c];
      if (i !== c && f) M[i] = M[i].map((x, j) => (M[c][j] ? x - ((f * M[c][j]) >> B) : x));
    }
  }
  return M.map(row => row.slice(n));
}

// One zero of the edge equations in the box of radius r = 2^(-bits/2) around X / 2^bits.
// edges: [u, v, lower, upper bound of the squared length]. All integers below are exact.
function krawczyk(nv, X, bits, edges, gauge) {
  const B = BigInt(bits), r = 1n << BigInt(bits / 2);            // over 2^bits
  const [a, b, c] = gauge;
  const fixed = new Set([[a, 0], [a, 1], [a, 2], [b, 1], [b, 2], [c, 2]].map(([v, i]) => `${v},${i}`));
  for (const key of fixed) {
    const [v, i] = key.split(',').map(Number);
    need(X[v][i] === 0n, 'gauge');
  }
  const col = new Map();
  for (let v = 0; v < nv; v++) for (let i = 0; i < 3; i++) if (!fixed.has(`${v},${i}`)) col.set(`${v},${i}`, col.size);
  const n = col.size;
  need(edges.length === n, 'number of edges');
  const J = [], rad = [], low = [], high = [];
  for (const [u, v, lo, hi] of edges) {
    const row = Array(n).fill(0n), rr = Array(n).fill(0n);          // over 2^bits
    let sq = 0n;                                                     // over 2^(2 bits)
    for (let i = 0; i < 3; i++) {
      const d = X[u][i] - X[v][i];
      sq += d * d;
      const w = r * BigInt(col.has(`${u},${i}`) + col.has(`${v},${i}`));
      for (const [p, s] of [[u, 1n], [v, -1n]]) {
        const j = col.get(`${p},${i}`);
        if (j !== undefined) { row[j] = 2n * s * d; rr[j] = 2n * w; }
      }
    }
    J.push(row); rad.push(rr);
    const [l, h] = floorCeil(lo, hi, 2 * bits);
    low.push(sq - h); high.push(sq - l);
  }
  const Y = inverse(J, bits);
  const sparse = J.map((row, k) => row.flatMap((x, j) => (x || rad[k][j] ? [[j, x, rad[k][j]]] : [])));
  const unit = 1n << (2n * B);
  for (let i = 0; i < n; i++) {
    const m = Array(n).fill(0n), w = Array(n).fill(0n);           // I - YJ: centre and radius, over 2^(2 bits)
    let f = 0n;                                                      // over 2^(3 bits)
    m[i] = unit;
    Y[i].forEach((y, k) => {
      if (!y) return;
      const fl = abs(y * low[k]), fh = abs(y * high[k]);
      f += fl > fh ? fl : fh;
      for (const [j, x, q] of sparse[k]) { m[j] -= y * x; w[j] += abs(y) * q; }
    });
    const norm = m.reduce((s, x) => s + abs(x), 0n) + w.reduce((s, x) => s + x, 0n);
    need(norm < unit, 'Krawczyk: not a contraction');
    need(f + norm * r < r << (2n * B), 'Krawczyk: not inside the box');
  }
}

function oneSide(nv, X, bits, triangles) {
  const r = 1n << BigInt(bits / 2);
  const iv = (a, b) => [a - b - 2n * r, a - b + 2n * r];
  const mul = (p, q) => {
    const t = [p[0] * q[0], p[0] * q[1], p[1] * q[0], p[1] * q[1]];
    return [t.reduce((x, y) => (y < x ? y : x)), t.reduce((x, y) => (y > x ? y : x))];
  };
  const minus = (p, q) => [p[0] - q[1], p[1] - q[0]];
  let sign = 0;
  for (const [a, b, c] of triangles) {
    const p = [0, 1, 2].map(i => iv(X[b][i], X[a][i]));
    const q = [0, 1, 2].map(i => iv(X[c][i], X[a][i]));
    const nrm = [[1, 2], [2, 0], [0, 1]].map(([i, j]) => minus(mul(p[i], q[j]), mul(p[j], q[i])));
    for (let v = 0; v < nv; v++) {
      if (v === a || v === b || v === c) continue;
      const t = [0, 1, 2].map(i => mul(nrm[i], iv(X[v][i], X[a][i])));
      const lo = t[0][0] + t[1][0] + t[2][0], hi = t[0][1] + t[1][1] + t[2][1];
      const s = lo > 0n ? 1 : hi < 0n ? -1 : 0;
      need(s, 'side undecided');
      need(!sign || s === sign, 'vertices on both sides');
      sign = s;
    }
  }
}

const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function check(cert) {
  const proof = cert.interval_proof;
  const S = new Surface(cert.surface);
  for (const h of cert.flips) S.flip(h);
  S.check();
  const nh = S.tail.length, F = S.F, nv = S.nv;
  const triangles = [];
  for (let h = 0; h < nh; h += 3) triangles.push(S.tail.slice(h, h + 3));
  need(sameJSON(triangles, proof.triangles), 'triangles');
  need(triangles.every(t => new Set(t).size === 3), 'triangle with a repeated vertex');
  const ends = new Map(), edges = [];
  for (let h = 0; h < nh; h++) {
    if (h < S.twin[h]) {
      const [u, v] = [S.tail[h], S.tail[nxt(h)]].sort((x, y) => x - y);
      need(!ends.has(`${u},${v}`), 'multiple edge');
      const l = F.norm2(S.vec[h]);
      ends.set(`${u},${v}`, l);
      edges.push([u, v, ...F.real(l)]);
    }
  }
  const listed = new Map();
  for (const [u, v, l] of proof.edges) listed.set(pairKey(u, v), F.reduce(l.map(Q.parse)));
  need(listed.size === proof.edges.length && listed.size === ends.size
    && [...ends].every(([key, l]) => listed.has(key) && sameList(listed.get(key), l)), 'squared edge lengths');
  const key = e => [...e].sort((x, y) => x - y).join(',');
  need(sameJSON(cert.edges.map(key).sort(), [...ends.keys()].sort()), 'edges of the polyhedron');
  const bits = proof.bits;
  need(Number.isInteger(bits) && bits >= 64 && bits <= 4096 && bits % 2 === 0, 'bits');
  const X = proof.coordinates.map(p => p.map(intOf));
  need(X.length === nv && X.every(p => p.length === 3), 'coordinates');
  krawczyk(nv, X, bits, edges, triangles[0]);
  oneSide(nv, X, bits, triangles);
  return [nv, edges.length, triangles.length, bits, cert.flips.length];
}

// ---- negative controls: [name, altered certificate, the reason it has to be refused for] -------
const copyOf = x => JSON.parse(JSON.stringify(x));
const KRAWCZYK = /^Krawczyk: /, BOTH_SIDES = /^vertices on both sides$/;

function isqrt(n) {                                  // floor(sqrt(n)), n >= 0
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(bitLength(n) / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}
// The points X (integers over 2^bits) moved by a rotation and a translation, and rounded, so that
// they are in the gauge of the triangle [a, b, c]: x_a = 0, x_b on the first axis, x_c in the plane
// of the first two. The rounding errors are a few units, far below the radius 2^(bits/2) of the box.
function regauge(X, bits, [a, b, c]) {
  const B = BigInt(bits);
  const sub = (p, q) => p.map((x, i) => x - q[i]);
  const dot = (p, q) => p.reduce((t, x, i) => t + x * q[i], 0n);
  const unit = p => { const n = isqrt(dot(p, p)); return p.map(x => (x << B) / n); };
  const e1 = unit(sub(X[b], X[a])), w = sub(X[c], X[a]), k = dot(w, e1);
  const e2 = unit(sub(w, e1.map(x => (x * k) >> (2n * B))));
  const e3 = [[1, 2], [2, 0], [0, 1]].map(([i, j]) => (e1[i] * e2[j] - e1[j] * e2[i]) >> B);
  const Y = X.map(p => [e1, e2, e3].map(e => dot(sub(p, X[a]), e) >> B));
  Y[a] = [0n, 0n, 0n];
  Y[b][1] = Y[b][2] = 0n;
  Y[c][2] = 0n;
  return Y;
}
// Points in the gauge of the triangle gauge with the squared edge lengths of edges ([u, v, lower,
// upper bound]), by Newton's method from X, the lengths moved to theirs in steps; null if that fails.
function realize(nv, X, bits, edges, gauge) {
  const B = BigInt(bits), [a, b, c] = gauge;
  const fixed = new Set([[a, 0], [a, 1], [a, 2], [b, 1], [b, 2], [c, 2]].map(([v, i]) => `${v},${i}`)), cols = [];
  for (let v = 0; v < nv; v++) for (let i = 0; i < 3; i++) if (!fixed.has(`${v},${i}`)) cols.push([v, i]);
  if (cols.length !== edges.length) return null;
  X = regauge(X, bits, gauge);
  const sq = (u, v) => X[u].reduce((t, x, i) => t + (x - X[v][i]) ** 2n, 0n);            // over 2^(2 bits)
  const goal = edges.map(([, , lo, hi]) => floorCeil(lo, hi, 2 * bits).reduce((x, y) => x + y) / 2n);
  const start = edges.map(([u, v]) => sq(u, v)), STEPS = 8n;
  for (let s = 1n; s <= STEPS; s++) {
    const target = goal.map((g, k) => start[k] + ((g - start[k]) * s) / STEPS);
    for (let it = 0, small = false; !small; it++) {
      if (it === 30) return null;
      const J = edges.map(([u, v]) => cols.map(([w, i]) => (w === u ? 2n : w === v ? -2n : 0n) * (X[u][i] - X[v][i])));
      let Y;
      try {
        Y = inverse(J, bits);
      } catch (e) {
        if (e instanceof Refused) return null;
        throw e;
      }
      const f = edges.map(([u, v], k) => sq(u, v) - target[k]);
      small = true;
      cols.forEach(([w, i], j) => {
        const d = Y[j].reduce((t, y, k) => t + y * f[k], 0n) >> (2n * B);
        X[w][i] -= d;
        if (abs(d) > 4n) small = false;
      });
    }
  }
  return X;
}
const coordinatesOf = X => X.map(p => p.map(String));

function* controls(cert) {
  const { bits, nv } = cert.interval_proof;
  const used = [];
  for (let v = 0; v < nv; v++) for (let i = 0; i < 3; i++) if (cert.interval_proof.coordinates[v][i] !== '0') used.push([v, i]);
  for (const [v, i] of [used[0], used[Math.floor(used.length / 2)], used[used.length - 1]]) {
    for (const shift of [3n << BigInt(Math.floor(bits / 2)), 1n << BigInt(bits - 1)]) {
      const c = copyOf(cert), x = c.interval_proof.coordinates[v];
      x[i] = String(intOf(x[i]) + shift);
      yield [`coordinate ${v} ${i}`, c, KRAWCZYK];
    }
  }
  // the points of two vertices exchanged, then put into the gauge again: the lengths of the edges
  // no longer fit. An exchange that keeps every length (to within 2^(-bits/4), far more than the
  // box allows) is a symmetry of the polyhedron, and the points are again a proof; the first pair
  // (in the order 0 and nv - 1, 0 and nv - 2, ..., 1 and nv - 1, ...) that is not one is taken.
  const X0 = cert.interval_proof.coordinates.map(p => p.map(intOf)), near = 1n << BigInt(2 * bits - Math.floor(bits / 4));
  const d2 = (P, u, v) => P[u].reduce((t, y, i) => t + (y - P[v][i]) ** 2n, 0n);
  let c;
  exchange: for (let u = 0; u < nv; u++) for (let w = nv - 1; w > u; w--) {
    const X = X0.map(p => [...p]);
    [X[u], X[w]] = [X[w], X[u]];
    if (!cert.interval_proof.edges.some(([a, b]) => abs(d2(X, a, b) - d2(X0, a, b)) > near)) continue;
    c = copyOf(cert);
    c.interval_proof.coordinates = coordinatesOf(regauge(X, bits, c.interval_proof.triangles[0]));
    yield [`two vertices exchanged (${u} ${w})`, c, KRAWCZYK];
    break exchange;
  }
  c = copyOf(cert);
  c.interval_proof.triangles[1].reverse();
  yield ['a triangle turned over', c, /^triangles$/];
  c = copyOf(cert);
  const l = c.interval_proof.edges[0][2];
  l[0] = Q.parse(l[0]).add(Q.of(1n, 10n ** 30n)).toString();
  yield ['an edge length', c, /^squared edge lengths$/];
  c = copyOf(cert);
  c.edges.pop();
  yield ['an edge left out', c, /^edges of the polyhedron$/];
  if (cert.flips.length) {
    c = copyOf(cert);
    c.flips.pop();
    yield ['the last flip left out', c, /^triangles$/];
  }
  // another position of one corner: the glued edges no longer fit
  c = copyOf(cert);
  const lines = c.surface.split('\n'), at = lines.indexOf('pos') + 1;
  const w = lines[at].trim().split(/\s+/);
  w[0] = Q.parse(w[0]).add(Q.of(1n, 10n ** 30n)).toString();
  lines[at] = w.join(' ');
  c.surface = lines.join('\n');
  yield ['a corner of the surface', c, /^glued edges are not turned into each other by a root of unity$/];
}

// A vertex of degree 3 reflected in the plane of its neighbours: all lengths stay the same.
// Not for a tetrahedron: there the result is its mirror image, and the proof holds for that too.
function* dented(cert) {
  const p = cert.interval_proof;
  if (p.nv === 4) return;
  const X = p.coordinates.map(q => q.map(s => new Q(intOf(s))));
  for (let v = 0; v < p.nv; v++) {
    const link = [...new Set(p.triangles.filter(t => t.includes(v)).flat())].filter(w => w !== v).sort((x, y) => x - y);
    if (link.length !== 3 || p.triangles[0].includes(v)) continue;
    const [a, b, c] = link.map(w => X[w]);
    const [d, e] = [b, c].map(q => q.map((y, i) => y.sub(a[i])));
    const n = [d[1].mul(e[2]).sub(d[2].mul(e[1])), d[2].mul(e[0]).sub(d[0].mul(e[2])), d[0].mul(e[1]).sub(d[1].mul(e[0]))];
    const dot = n.reduce((s, x, i) => s.add(x.mul(X[v][i].sub(a[i]))), ZERO);
    const k = dot.mulInt(2n).div(n.reduce((s, x) => s.add(x.mul(x)), ZERO));
    const altered = copyOf(cert);
    altered.interval_proof.coordinates[v] = X[v].map((x, i) => String(roundHalfEven(x.sub(k.mul(n[i])))));
    // the reflected vertex may land on the plane of a face (in a dipyramid, on the other apex),
    // and then the test of sides refuses it as undecided rather than as on both sides
    yield ['vertex of degree 3 reflected', altered, /^(vertices on both sides|side undecided)$/];
    return;
  }
}

// The proof for the triangulation after one more flip: its points, found by Newton's method from
// those of the proof, are those of a polyhedron that is not convex (the convex one is unique, and
// it has the edge that was flipped). The lengths of a flipped triangulation need not be those of
// any points, or Newton's method may not find them (as for every flip of L 3 1/2); if no flip
// gives points, the first flipped proof is given the points of the proof, put into its gauge, and
// Krawczyk's test refuses them, as their lengths are not those of the edges.
function* flippedEdge(cert) {
  const nh = new Surface(cert.surface).tail.length, { bits, nv } = cert.interval_proof;
  const X0 = cert.interval_proof.coordinates.map(p => p.map(intOf));
  let first = null;
  for (let h = 0; h < nh; h++) {
    const c = copyOf(cert), S = new Surface(c.surface);
    for (const g of c.flips) S.flip(g);
    try {
      S.flip(h);
    } catch (e) {
      if (e instanceof Refused) continue;
      throw e;
    }
    c.flips.push(h);
    const p = c.interval_proof, ends = new Map();
    p.triangles = [];
    for (let g = 0; g < S.tail.length; g += 3) p.triangles.push(S.tail.slice(g, g + 3));
    for (let g = 0; g < S.tail.length; g++) {
      if (g < S.twin[g]) {
        const [u, v] = [S.tail[g], S.tail[nxt(g)]].sort((x, y) => x - y);
        ends.set(`${u},${v}`, [u, v, S.F.norm2(S.vec[g]).map(String)]);
      }
    }
    // a flip that makes two edges with the same ends gives no triangulation of a polyhedron
    // (every flip of a tetrahedron does): such a certificate is refused before any points are seen
    if (2 * ends.size !== S.tail.length || p.triangles.some(t => new Set(t).size < 3)) continue;
    p.edges = [...ends.values()];
    c.edges = p.edges.map(([u, v]) => [u, v]);
    const lengths = p.edges.map(([u, v, l]) => [u, v, ...S.F.real(l.map(Q.parse))]);
    const X = realize(nv, X0, bits, lengths, p.triangles[0]);
    if (!X) {                                      // then try another edge
      if (!first) {
        p.coordinates = coordinatesOf(regauge(X0, bits, p.triangles[0]));
        first = [`one more flip (${h}, no points)`, c, KRAWCZYK];
      }
      continue;
    }
    p.coordinates = coordinatesOf(X);
    yield [`one more flip (${h})`, c, BOTH_SIDES];
    return;
  }
  if (first) yield first;
}

function describe(e) {
  return `${e && e.name ? e.name : typeof e}: ${String(e && e.message !== undefined ? e.message : e).slice(0, 200)}`;
}

export function main(argv) {
  const withControls = argv.includes('--controls');
  const files = argv.filter(a => a !== '--controls');
  if (!files.length) {
    console.log(USAGE);
    return 2;
  }
  let count = 0, altered = 0, bad = 0;
  const why = new Map();
  const out = s => process.stdout.write(s + '\n');
  for (const f of files) {
    let cert;
    try {
      cert = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(f)));
      if (cert === null || typeof cert !== 'object' || Array.isArray(cert)) throw new TypeError('not a JSON object');
      if (!('interval_proof' in cert)) {
        out(`${f} skipped: no interval proof (${cert.kind ?? 'none'})`);
        continue;
      }
      out(`${f} confirmed: V %d E %d F %d, %d bits, %d flips`.replace(/%d/g, (i => () => String(i.shift()))(check(cert))));
      count++;
    } catch (e) {
      out(e instanceof Refused ? `${f} REFUSED: ${e.message}` : `${f} MALFORMED: ${describe(e)}`);
      bad++;
      continue;
    }
    if (withControls) {
      try {
        for (const [name, c, reason] of [...controls(cert), ...dented(cert), ...flippedEdge(cert)]) {
          try {
            check(c);
            out(`${f} CONTROL ACCEPTED: ${name}`);
            bad++;
          } catch (e) {
            if (!(e instanceof Refused)) throw e;
            if (!reason.test(e.message)) {
              out(`${f} CONTROL REFUSED FOR ANOTHER REASON: ${name}: ${e.message}`);
              bad++;
              continue;
            }
            altered++;
            const key = name.split(' (')[0].replace(/[0-9 ]+$/, '') + ': ' + e.message;
            why.set(key, (why.get(key) || 0) + 1);
          }
        }
      } catch (e) {
        out(`${f} CONTROLS NOT DONE: ${describe(e)}`);
        bad++;
      }
    }
  }
  for (const key of [...why.keys()].sort()) out(`${String(why.get(key)).padStart(6)}  ${key}`);
  out(`${count} confirmed, ${altered} altered certificates refused, ${bad} bad`);
  return bad ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) process.exitCode = main(process.argv.slice(2));
