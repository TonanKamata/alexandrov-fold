// Exact arithmetic in Q(zeta_N), N = 2k, zeta = exp(2 pi i / N) = exp(i pi / k).
// An element is {n: BigInt[deg], d: BigInt > 0}: (sum n[i] zeta^i) / d, in lowest terms.
// Real elements (lengths) form K_k = Q(2 cos(pi/k)). Signs are decided exactly: a float with an
// error bound first, then an exact zero test, then fixed-point arithmetic of growing precision.

function bgcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}
export function gcd(a, b) { while (b) [a, b] = [b, a % b]; return Math.abs(a); }

// ---- integer polynomials (low degree first) ----
function polyDivExact(a, b) {
  a = a.slice();
  const q = new Array(a.length - b.length + 1).fill(0n);
  for (let i = q.length - 1; i >= 0; i--) {
    const c = a[i + b.length - 1];              // b is monic
    q[i] = c;
    if (c) for (let j = 0; j < b.length; j++) a[i + j] -= c * b[j];
  }
  return q;
}
const cycloCache = new Map();
function cyclotomic(n) {
  if (cycloCache.has(n)) return cycloCache.get(n);
  let p = new Array(n + 1).fill(0n);
  p[0] = -1n; p[n] = 1n;
  for (let d = 1; d < n; d++) if (n % d === 0) p = polyDivExact(p, cyclotomic(d));
  cycloCache.set(n, p);
  return p;
}

// ---- rationals [num, den] ----
const Q = {
  make(n, d = 1n) {
    if (d < 0n) { n = -n; d = -d; }
    const g = bgcd(n, d) || 1n;
    return [n / g, d / g];
  },
  sub: (a, b) => Q.make(a[0] * b[1] - b[0] * a[1], a[1] * b[1]),
  mul: (a, b) => Q.make(a[0] * b[0], a[1] * b[1]),
  div: (a, b) => Q.make(a[0] * b[1], a[1] * b[0]),
};
const lcmOf = v => v.reduce((d, [, q]) => (d / bgcd(d, q)) * q, 1n);

// The rational span of linearly independent field elements: the inverse of a square block of their
// coefficient matrix, so that coordinates cost one product with a matrix of integers.
class Span {
  constructor(els) {
    const n = els.length, A = els.map(e => e.n.map(x => Q.make(x, e.d)));       // rows are the elements
    const I = els.map((_, i) => els.map((_, j) => [i === j ? 1n : 0n, 1n]));
    this.els = els;
    this.at = [];                                // the coefficients that decide the coordinates
    for (let c = 0; this.at.length < n; c++) {
      const r = this.at.length;
      let p = r;
      while (p < n && !A[p][c][0]) p++;
      if (p === n) continue;
      [A[p], A[r]] = [A[r], A[p]];
      [I[p], I[r]] = [I[r], I[p]];
      const piv = A[r][c];
      A[r] = A[r].map(x => (x[0] ? Q.div(x, piv) : x));
      I[r] = I[r].map(x => (x[0] ? Q.div(x, piv) : x));
      for (let i = 0; i < n; i++) {
        const f = A[i][c];
        if (i === r || !f[0]) continue;
        A[i] = A[i].map((x, j) => (A[r][j][0] ? Q.sub(x, Q.mul(f, A[r][j])) : x));
        I[i] = I[i].map((x, j) => (I[r][j][0] ? Q.sub(x, Q.mul(f, I[r][j])) : x));
      }
      this.at.push(c);
    }
    this.den = lcmOf(I.flat());
    this.inv = I.map(row => row.map(([p, q]) => p * (this.den / q)));
  }
  coords(a) {                                    // rationals x with sum x_i els[i] = a; null outside the span
    const v = this.els.map((_, j) => this.inv.reduce((t, row, i) => (row[j] ? t + row[j] * a.n[this.at[i]] : t), 0n));
    const x = v.map(p => Q.make(p, this.den * a.d)), d = lcmOf(x);
    const D = lcmOf(this.els.map(e => [1n, e.d])), rest = a.n.map(c => c * d * D);
    this.els.forEach((e, j) => {
      const f = x[j][0] * (d / x[j][1]) * (D / e.d) * a.d;
      if (f) e.n.forEach((c, i) => { rest[i] -= f * c; });
    });
    return rest.every(c => c === 0n) ? x : null;
  }
}

function ratio(n, d) {                           // n / d as a float (d > 0)
  const bits = x => (x < 0n ? -x : x).toString(2).length;
  const s = bits(n) - bits(d) - 64;              // keep 64 bits of the quotient
  const q = s < 0 ? (n << BigInt(-s)) / d : n / (d << BigInt(s));
  return Number(q) * 2 ** s;
}

// ---- fixed-point cos and sin ----
function atanInvFix(q, P) {                      // atan(1/q) * 2^P
  let t = (1n << P) / BigInt(q), s = t, n = 1n, q2 = BigInt(q * q), sg = -1n;
  while (t) { t /= q2; n += 2n; s += sg * (t / n); sg = -sg; }
  return s;
}
function piFix(P) { return 4n * (4n * atanInvFix(5, P) - atanInvFix(239, P)); }
function cosSinFix(x, P) {                       // x fixed point; Taylor
  let c = 0n, s = 0n, t = 1n << P, i = 0n;
  while (t) {
    if (i % 2n === 0n) c += (i % 4n === 0n ? t : -t);
    else s += (i % 4n === 1n ? t : -t);
    i += 1n;
    t = ((t * x) >> P) / i;
  }
  return [c, s];
}

export class Field {
  constructor(k) {
    if (!Number.isInteger(k) || k < 1) throw new Error('k must be a positive integer');
    this.k = k;
    this.N = 2 * k;
    const phi = cyclotomic(this.N);
    const m = (this.m = phi.length - 1);
    this.zt = [];                                // zeta^j in the power basis, 0 <= j < N
    let v = new Array(m).fill(0n);
    v[0] = 1n;
    for (let j = 0; j < this.N; j++) {
      this.zt.push(v);
      const top = v[m - 1], w = new Array(m);
      for (let i = m - 1; i >= 0; i--) w[i] = (i ? v[i - 1] : 0n) - top * phi[i];
      v = w;
    }
    this.cos = []; this.sin = [];
    for (let j = 0; j < this.N; j++) {
      this.cos.push(Math.cos((Math.PI * j) / k));
      this.sin.push(Math.sin((Math.PI * j) / k));
    }
    this.zero = this.make(new Array(m).fill(0n), 1n);
    this.one = this.int(1);
    this.fix = new Map();                        // fixed-point tables by precision
    this.spans = new Map();                      // subfields by k
    this.zetaEl = this.zt.map(z => this.make(z.slice(), 1n));
  }
  make(n, d) {
    if (d !== 1n) {
      if (d < 0n) { d = -d; n = n.map(x => -x); }
      let g = d;
      for (const x of n) { if (g === 1n) break; if (x) g = bgcd(g, x); }
      if (g !== 1n) { n = n.map(x => x / g); d /= g; }
    }
    return { n, d };
  }
  int(a) { return this.rat(BigInt(a), 1n); }
  rat(a, b) { const n = new Array(this.m).fill(0n); n[0] = BigInt(a); return this.make(n, BigInt(b)); }
  zeta(j) { return this.zetaEl[((j % this.N) + this.N) % this.N]; }
  c(j) { return this.add(this.zeta(j), this.zeta(-j)); }       // 2 cos(j pi / k)
  add(a, b) {
    if (a.d === b.d) return this.make(a.n.map((x, i) => x + b.n[i]), a.d);
    return this.make(a.n.map((x, i) => x * b.d + b.n[i] * a.d), a.d * b.d);
  }
  sub(a, b) {
    if (a.d === b.d) return this.make(a.n.map((x, i) => x - b.n[i]), a.d);
    return this.make(a.n.map((x, i) => x * b.d - b.n[i] * a.d), a.d * b.d);
  }
  neg(a) { return { n: a.n.map(x => -x), d: a.d }; }
  mul(a, b) {
    const m = this.m, out = new Array(m).fill(0n);
    const tmp = new Array(2 * m - 1).fill(0n);
    for (let i = 0; i < m; i++) {
      const x = a.n[i];
      if (x) for (let j = 0; j < m; j++) if (b.n[j]) tmp[i + j] += x * b.n[j];
    }
    for (let i = 0; i < tmp.length; i++) {
      const x = tmp[i];
      if (!x) continue;
      if (i < m) { out[i] += x; continue; }
      const z = this.zt[i % this.N];
      for (let l = 0; l < m; l++) if (z[l]) out[l] += x * z[l];
    }
    return this.make(out, a.d * b.d);
  }
  apply(a, f) {                                  // sum n[i] zeta^f(i)
    const m = this.m, out = new Array(m).fill(0n);
    for (let i = 0; i < m; i++) {
      const x = a.n[i];
      if (!x) continue;
      const z = this.zt[((f(i) % this.N) + this.N) % this.N];
      for (let l = 0; l < m; l++) if (z[l]) out[l] += x * z[l];
    }
    return this.make(out, a.d);
  }
  rot(a, j) { return j % this.N === 0 ? a : this.apply(a, i => i + j); }   // a * zeta^j
  conj(a) { return this.apply(a, i => -i); }
  galois(a, s) { return this.apply(a, i => i * s); }
  mulQ(a, p, q) { return this.make(a.n.map(x => x * BigInt(p)), a.d * BigInt(q)); }
  // The product of the other conjugates of a, over its norm: for each automorphism in turn, the
  // product over its cycle by repeated squaring, until the result is rational.
  inv(a) {
    if (this.isZero(a)) throw new Error('division by zero');
    let c = a, cof = this.one;
    for (let s = 2; s < this.N && !this.isRational(c); s++) {
      if (gcd(s, this.N) !== 1) continue;
      let order = 1;
      for (let t = s; t !== 1; t = (t * s) % this.N) order++;
      const pow = e => { let t = 1; for (let i = 0; i < e; i++) t = (t * s) % this.N; return t; };
      let n = 1;
      while (n < order && !(order % n === 0 && this.eq(this.galois(c, pow(n)), c))) n++;
      if (n === 1) continue;
      const run = j => {                         // the product of the first j conjugates c, s(c), ...
        if (j === 1) return c;
        const h = run(j >> 1), hh = this.mul(h, this.galois(h, pow(j >> 1)));
        return j % 2 ? this.mul(c, this.galois(hh, s)) : hh;
      };
      const others = this.galois(run(n - 1), s);
      cof = this.mul(cof, others);
      c = this.mul(c, others);
    }
    return this.make(cof.n.map(x => x * c.d), cof.d * c.n[0]);
  }
  fromQ(v) {
    const d = lcmOf(v);
    return this.make(v.map(x => x[0] * (d / x[1])), d);
  }
  div(a, b) { return this.mul(a, this.inv(b)); }
  isZero(a) { return a.n.every(x => x === 0n); }
  eq(a, b) { return a.d === b.d && a.n.every((x, i) => x === b.n[i]); }
  isReal(a) { return this.eq(a, this.conj(a)); }
  isRational(a) { return a.n.every((x, i) => i === 0 || x === 0n); }

  // {re, im, err}, cached: each part is within err of the truth, and err is small beside the larger part
  approx(a) {
    if (a.f) return a.f;
    const shift = x => BigInt(Math.max(0, x.toString(2).length - 900));   // into the range of a double
    const top = a.n.reduce((t, x) => (x < 0n ? (-x > t ? -x : t) : x > t ? x : t), 0n);
    const sn = shift(top), sd = shift(a.d), d = Number(a.d >> sd), scale = 2 ** Number(sn - sd);
    let re = 0, im = 0, s = 0;
    for (let i = 0; i < this.m; i++) {
      const x = Number(a.n[i] >> sn);
      if (x) { re += x * this.cos[i]; im += x * this.sin[i]; s += Math.abs(x); }
    }
    let err = ((this.m + 8) * 2.3e-16 * s + (sn ? this.m + 1 : 0)) / d + 2.3e-16 * (Math.abs(re) + Math.abs(im)) / d;
    re /= d; im /= d;
    if (s && err > 1e-9 * Math.max(Math.abs(re), Math.abs(im))) return (a.f = this.approxFix(a));
    if (scale !== 1) { re *= scale; im *= scale; err *= scale; }
    return (a.f = { re, im, err });
  }
  approxFix(a) {                                 // the same after cancellation, in fixed point
    const s = a.n.reduce((t, x) => t + (x < 0n ? -x : x), 0n);
    for (let P = 256n; ; P *= 2n) {
      const [re, im] = this.cosSin(P).map(t => a.n.reduce((u, x, i) => u + x * t[i], 0n));
      const big = [re, im].map(x => (x < 0n ? -x : x)).reduce((x, y) => (x > y ? x : y));
      if (big >> 60n < s) continue;
      const f = [re, im].map(x => ratio(x, a.d << P)), m = Math.max(...f.map(Math.abs));
      return { re: f[0], im: f[1], err: m * 1e-15 };
    }
  }
  re(a) { return this.approx(a).re; }
  im(a) { return this.approx(a).im; }
  cosSin(P) {                                    // fixed-point tables with P bits
    if (!this.fix.has(P)) {
      const PP = P + 40n, pi = piFix(PP), C = [], S = [];
      for (let i = 0; i < this.m; i++) {
        const [c, s] = cosSinFix((pi * BigInt(i)) / BigInt(this.k), PP);
        C.push(c >> 40n); S.push(s >> 40n);
      }
      this.fix.set(P, [C, S]);
    }
    return this.fix.get(P);
  }
  signPart(a, which) {                           // sign of Re (0) or Im (1)
    const f = this.approx(a), v = which ? f.im : f.re;
    if (v > f.err) return 1;
    if (v < -f.err) return -1;
    const b = this.conj(a);
    if (which ? this.eq(a, b) : this.isZero(this.add(a, b))) return 0;
    let s = 0n;
    for (const x of a.n) s += x < 0n ? -x : x;
    for (let P = 256n; ; P *= 2n) {
      const t = this.cosSin(P)[which];
      let v2 = 0n;
      for (let i = 0; i < this.m; i++) v2 += a.n[i] * t[i];
      if (v2 > 8n * s) return 1;
      if (v2 < -8n * s) return -1;
    }
  }
  sgnRe(a) { return this.signPart(a, 0); }
  sgnIm(a) { return this.signPart(a, 1); }
  cmp(a, b) { return this.sgnRe(this.sub(a, b)); }
  cross(a, b) { return this.mul(this.conj(a), b); }   // Re = dot, Im = cross
  sgnCross(a, b) { return this.sgnIm(this.mul(this.conj(a), b)); }
  sgnDot(a, b) { return this.sgnRe(this.mul(this.conj(a), b)); }
  imRatio(z, w) {                                // Im z / Im w as a (real) field element
    return this.div(this.sub(z, this.conj(z)), this.sub(w, this.conj(w)));
  }
  key(a) { return a.n.join(',') + '/' + a.d; }

  // ---- change of field ----
  embedInto(G, a) {                              // this.k divides G.k
    const r = G.k / this.k;
    let out = G.zero;
    for (let i = 0; i < this.m; i++)
      if (a.n[i]) out = G.add(out, G.mulQ(G.zeta(r * i), a.n[i], a.d));
    return out;
  }
  restrictTo(G, a) {                             // G.k divides this.k; null if a is not in Q(zeta_{2 G.k})
    if (!this.spans.has(G.k)) this.spans.set(G.k, new Span(G.zt.slice(0, G.m).map((_, i) => this.zeta((this.k / G.k) * i))));
    const v = this.spans.get(G.k).coords(a);
    return v ? G.fromQ(v) : null;
  }

  // ---- square roots of integers, display and parsing of lengths ----
  sqrtInt(n) {                                   // null if sqrt(n) is not in the field
    if (n === 0) return this.zero;
    let sq = 1, f = n;
    for (let p = 2; p * p <= f; p++) while (f % (p * p) === 0) { f /= p * p; sq *= p; }
    if (f === 1) return this.int(sq);
    const D = f % 4 === 1 ? f : 4 * f;           // fundamental discriminant of Q(sqrt f)
    if (this.N % D !== 0) return null;
    let g = this.zero;                           // Gauss sum of the even character (D/.)
    for (let a = 1; a < D; a++) {
      const chi = kronecker(D, a);
      if (chi) g = this.add(g, this.mulQ(this.zeta((this.N / D) * a), chi, 1));
    }
    return this.mulQ(g, sq, D === f ? 1 : 2);
  }
  // 1 and square roots when these span the real elements, else 1 and c1, c2, ...
  displayBasis() {
    if (this._basis) return this._basis;
    const dim = Math.max(1, this.m / 2), b = [['', this.one]];
    if (dim <= 8) for (const n of [2, 3, 5, 6, 7, 10, 15, 30]) {
      const e = this.sqrtInt(n);
      if (e) b.push(['√' + n, e]);
    }
    if (b.length < dim) b.length = 1;
    for (let j = 1; b.length < dim; j++) b.push(['c' + j, this.c(j)]);
    return (this._basis = { names: b.map(x => x[0]), span: new Span(b.map(x => x[1])) });
  }
  show(a) {                                      // exact text of a real element
    const { names, span } = this.displayBasis(), v = span.coords(a);
    if (!v) throw new Error('show: not real');
    let s = '';
    v.forEach(([p, q], i) => {
      if (p === 0n) return;
      const name = names[i], ab = p < 0n ? -p : p;
      let t;
      if (!name) t = q === 1n ? `${ab}` : `${ab}/${q}`;
      else t = (ab === 1n ? '' : `${ab}`) + name + (q === 1n ? '' : `/${q}`);
      s += p < 0n ? (s ? ' − ' : '−') + t : (s ? ' + ' : '') + t;
    });
    return s || '0';
  }
  // A length: sums, products and quotients of numbers (3, 1.5), √n or sqrt(n), and c1, c2, ...
  // (cj = 2 cos(jπ/k)), with parentheses; throws on anything else.
  parse(text) { return new Parser(this, text).run(); }
}

function kronecker(D, a) {
  // D a fundamental discriminant > 0, a > 0
  if (gcd(D, a) !== 1) return 0;
  let r = 1;
  while (a % 2 === 0) { a /= 2; const d8 = D % 8; r *= d8 === 1 || d8 === 7 ? 1 : -1; }
  // Jacobi symbol (D / a), a odd
  let x = D % a, n = a;
  while (x) {
    while (x % 2 === 0) { x /= 2; if (n % 8 === 3 || n % 8 === 5) r = -r; }
    [x, n] = [n, x];
    if (x % 4 === 3 && n % 4 === 3) r = -r;
    x %= n;
  }
  return n === 1 ? r : 0;
}

class Parser {
  constructor(F, text) {
    const t = text.normalize('NFKC').replace(/[−–‐]/g, '-').replace(/[×·]/g, '*').replace(/[⁄÷]/g, '/');
    if (t.length > 100000) throw new Error('too long');
    if (/[\d.]\s+[\d.]/.test(t)) throw new Error('syntax: two numbers');   // "1 1/2" is not 11/2
    this.F = F;
    this.t = t.replace(/\s+/g, '');
    this.i = 0;
  }
  run() {
    const v = this.sum();
    if (this.i < this.t.length) throw new Error('syntax: ' + this.t.slice(this.i));
    return v;
  }
  peek() { return this.t[this.i]; }
  eat(c) { if (this.t.startsWith(c, this.i)) { this.i += c.length; return true; } return false; }
  sum() {
    const F = this.F;
    let v = this.eat('-') ? F.neg(this.prod()) : (this.eat('+'), this.prod());
    for (;;) {
      if (this.eat('+')) v = F.add(v, this.prod());
      else if (this.eat('-')) v = F.sub(v, this.prod());
      else return v;
    }
  }
  prod() {
    const F = this.F;
    let v = this.atom();
    for (;;) {
      if (this.eat('*')) v = F.mul(v, this.atom());
      else if (this.eat('/')) v = F.div(v, this.atom());
      else if (this.peek() !== undefined && /[√(a-z]/.test(this.peek())) v = F.mul(v, this.atom());
      else return v;
    }
  }
  number() {
    const m = /^\d+(\.\d+)?/.exec(this.t.slice(this.i));
    if (!m) return null;
    this.i += m[0].length;
    return m[0];
  }
  root() {
    if (this.eat('(')) {
      const s = this.number();
      if (!s || !this.eat(')')) throw new Error('syntax: sqrt');
      return s;
    }
    return this.number();
  }
  atom() {
    const F = this.F;
    if (this.eat('(')) {
      const v = this.sum();
      if (!this.eat(')')) throw new Error('syntax: )');
      return v;
    }
    const s = this.number();
    if (s) {
      const [a, b = ''] = s.split('.');
      return F.rat(BigInt(a + b), 10n ** BigInt(b.length));
    }
    if (this.eat('√') || this.eat('sqrt')) {
      const r = this.root();
      if (!r || !/^\d{1,12}$/.test(r)) throw new Error('syntax: sqrt');   // small enough to factor
      const e = F.sqrtInt(Number(r));
      if (!e) throw new Error(`√${r} is not in the field`);
      return e;
    }
    if (this.eat('c')) {
      const r = this.number();
      if (!r || r.includes('.')) throw new Error('syntax: c');
      return F.c(Number(BigInt(r) % BigInt(F.N)));
    }
    throw new Error('syntax: ' + (this.t.slice(this.i) || 'end'));
  }
}
