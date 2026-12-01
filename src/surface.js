// The glued surface as an exact geodesic triangulation, and geodesics traced on the polygons.
//
// Mesh: half-edges h = 3t + s in counterclockwise triangles; vec[h] is the edge vector in the
// frame of its triangle, and a vector v in the frame of h's triangle is v * zeta^x[h] in the
// frame of its twin's triangle (vec[twin] = -vec[h] zeta^x[h]).  The start of h is located on
// the polygons by a signpost: corner sc[h] (the start of a segment) and the exponent se[h] such
// that vec[h] * zeta^se[h] is the direction in the chart of that segment's polygon.
import { mod } from './shape.js';
import { crossExp } from './model.js';

export const nxt = h => (h % 3 === 2 ? h - 2 : h + 1);
export const prv = h => (h % 3 === 0 ? h + 2 : h - 1);
const ccwAngle = (a, b) => {                      // floats {re, im}; in [0, 2 pi)
  const t = Math.atan2(a.re * b.im - a.im * b.re, a.re * b.re + a.im * b.im);
  return t < 0 ? t + 2 * Math.PI : t;
};

// A failure on the exact surface: code is 'flips' (too many for a surface this thin), 'trace' (a
// geodesic that crosses too many polygons), or 'mesh' (the surface is not what it should be).
export class SurfaceError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const bad = message => new SurfaceError('mesh', message);

// Run a generator to its end: its return value.
export function drain(it) {
  for (;;) {
    const s = it.next();
    if (s.done) return s.value;
  }
}

// Strict ear clipping of a simple counterclockwise polygon of exact points (vertices with angle
// pi allowed); returns triples of indices.  Of all ears, the fattest is cut off.  What is known
// of the triangle at a vertex stays true while its neighbours stay: the other points only go.
function* earClipSteps(F, P) {
  const idx = P.map((_, i) => i), out = [], gone = new Uint8Array(P.length), known = new Array(P.length);
  const look = (a, b, c) => {                      // {a, c, q: quality of an ear, or -1, from: first point not tested}
    const e = [[a, b], [b, c], [c, a]].map(([i, j]) => [P[i], F.conj(F.sub(P[j], P[i]))]);
    const side = (j, q) => F.sgnIm(F.mul(e[j][1], F.sub(P[q], e[j][0])));   // is q to the left of side j?
    return { a, c, q: -1, from: 0, side, convex: side(0, c) > 0 };
  };
  const test = (t, b) => {
    for (; t.from < P.length; t.from++) {
      const q = t.from;
      if (gone[q] || q === t.a || q === b || q === t.c) continue;
      if (t.side(0, q) >= 0 && t.side(1, q) >= 0 && t.side(2, q) >= 0) return;   // in the way, until it is cut off
    }
    const u = F.approx(F.sub(P[t.a], P[b])), v = F.approx(F.sub(P[t.c], P[b])), w = { re: u.re - v.re, im: u.im - v.im };
    t.q = Math.abs(u.re * v.im - u.im * v.re)
      / (u.re * u.re + u.im * u.im + v.re * v.re + v.im * v.im + w.re * w.re + w.im * w.im);
  };
  while (idx.length > 3) {
    const n = idx.length;
    let best = -1, bestQ = -1;
    for (let i = 0; i < n; i++) {
      const a = idx[(i + n - 1) % n], b = idx[i], c = idx[(i + 1) % n];
      let t = known[b];
      if (!t || t.a !== a || t.c !== c) t = known[b] = look(a, b, c);
      if (t.convex && t.q < 0) {
        test(t, b);
        yield;
      }
      if (t.q > bestQ) { bestQ = t.q; best = i; }
    }
    if (best < 0) throw bad('ear clipping failed');
    out.push([idx[(best + n - 1) % n], idx[best], idx[(best + 1) % n]]);
    gone[idx[best]] = 1;
    idx.splice(best, 1);
  }
  out.push(idx.slice());
  return out;
}
export const earClip = (F, P) => drain(earClipSteps(F, P));

// The flips end: Delaunay flips of a piecewise flat surface never go on for ever, and the straight
// cuts have finitely many pieces.  The limits only keep very thin surfaces (a rectangle 1 x n takes
// about n flips) from running for minutes.
const MAX_FLIPS = 2e6, MAX_PIECES = 2e5;

class Charts {                             // the polygons with their gluing
  constructor(F, chk) {
    this.F = F;
    this.segs = chk.segs;
    this.byPoly = chk.byPoly;
    this.cls = chk.cls;
    this.units = chk.classes.map(c => c.units);
    this.N = F.N;
  }
  end(i) { return this.segs[this.segs[i].next].pos; }
  // Turn counterclockwise at corner i from direction w to w2 (both in the chart of i), by an
  // angle in (0, 2 pi): the corner whose half-open sector contains w2, and the exponent by which
  // vectors are to be multiplied to get into its chart.
  advance(i, w, w2) {
    const { F, segs } = this;
    let shift = 0, d = ccwAngle(F.approx(w), F.approx(w2)), cur = w, guard = 0;
    for (;;) {
      const p = segs[i].prev, back = F.zeta(segs[p].dir + F.k);
      const o = ccwAngle(F.approx(cur), F.approx(back)) || 2 * Math.PI;
      const t = F.rot(w2, shift);
      let past = d > o;
      if (Math.abs(d - o) < 1e-7) past = F.sgnCross(back, t) >= 0;
      if (!past) return { corner: i, shift: mod(shift, F.N) };
      shift += crossExp(F, segs, p);
      i = segs[p].mate;
      cur = F.zeta(segs[i].dir);
      d = Math.max(0, d - o);
      if (++guard > 2 * segs.length) throw bad('turning around a vertex failed');
      // exactly along the new sector's start
      if (F.sgnCross(cur, F.rot(w2, shift)) === 0 && F.sgnDot(cur, F.rot(w2, shift)) > 0 && d < 1e-6)
        return { corner: i, shift: mod(shift, F.N) };
    }
  }
  // Trace the geodesic from corner i with vector D (in the chart of i) to its end.
  // Returns {pieces, end}: end is the corner where it ends, and a piece is {p, from, to, along}, a
  // chord of polygon p (along = -1) or the whole of its segment number `along`.  from and to are
  // {v: corner}, or {s: segment, at: exact offset from the start of the segment}.
  trace(i, D) {
    const { F, segs } = this, out = [];
    let O = segs[i].pos, t0 = F.zero, state = { v: i };
    for (;;) {
      if (out.length > MAX_PIECES) throw new SurfaceError('trace', 'a geodesic crosses too many polygons');
      const here = state.v !== undefined ? state.v : state.s, poly = this.byPoly.get(segs[here].p);
      let hit;                                     // {t, v} or {t, s}
      if (state.v !== undefined && F.sgnCross(F.zeta(segs[here].dir), D) === 0 && F.sgnDot(F.zeta(segs[here].dir), D) > 0) {
        const j = segs[here].next;                 // along the segment
        hit = { t: this.param(O, D, segs[j].pos), v: j, along: here };
      } else {
        const Df = F.approx(D), Dc = F.conj(D), t0f = F.re(t0), n = poly.length, cand = [];
        const rel = poly.map(j => F.sub(segs[j].pos, O)), side = rel.map(r => F.sgnIm(F.mul(Dc, r)));
        const exact = c => (c.t ??= c.v !== undefined ? this.param(O, D, segs[c.v].pos) : this.hitParam(O, D, c.s));
        for (let a = 0; a < n; a++) {
          const j = poly[a], b = (a + 1) % n;
          if (side[a] === 0 && !(state.v !== undefined && j === state.v)) {
            const r = F.approx(rel[a]);
            cand.push({ tf: (r.re * Df.re + r.im * Df.im) / (Df.re * Df.re + Df.im * Df.im), v: j });
          }
          if (side[a] * side[b] < 0 && !(state.s !== undefined && j === state.s)) {
            const r = F.approx(rel[a]), e = F.approx(F.zeta(segs[j].dir)), den = Df.re * e.im - Df.im * e.re;
            const c = { tf: (r.re * e.im - r.im * e.re) / den, s: j };
            if (Math.abs(den) < 1e-6 * Math.hypot(Df.re, Df.im)) c.tf = F.re(exact(c));   // almost parallel
            cand.push(c);
          }
        }
        cand.sort((x, y) => x.tf - y.tf);
        const ahead = cand.filter(c => (c.tf > t0f + 1e-7 ? true : c.tf < t0f - 1e-7 ? false : F.cmp(exact(c), t0) > 0));
        if (!ahead.length) throw bad('a geodesic left its polygon');
        hit = ahead[0];
        for (const c of ahead.slice(1)) {
          if (c.tf > hit.tf + 1e-7) break;
          if (F.cmp(exact(c), exact(hit)) < 0) hit = c;
        }
        exact(hit);
      }
      const from = state.v !== undefined ? { v: state.v } : { s: state.s, at: state.at };
      const to = hit.v !== undefined ? { v: hit.v } : { s: hit.s, at: this.offset(O, D, hit.t, hit.s) };
      out.push({ p: segs[here].p, from, to, along: hit.along === undefined ? -1 : hit.along });
      const c = F.cmp(hit.t, F.one);
      if (c > 0) throw bad('a geodesic ends inside a polygon');
      if (c === 0) {
        if (hit.v === undefined) throw bad('a geodesic ends on a segment');
        return { pieces: out, end: hit.v };
      }
      t0 = hit.t;
      if (hit.v !== undefined) {
        if (this.units[this.cls[hit.v]] !== F.N) throw bad('a geodesic through a cone point');
        // carry the line to the chart of the new corner: the vertex is at parameter t0
        const s = this.sectorOf(hit.v, F.neg(D)), a = this.advance(s.corner, s.w, F.neg(s.w));
        D = F.rot(D, mod(s.shift + a.shift, F.N));
        O = F.sub(segs[a.corner].pos, F.mul(t0, D));
        state = { v: a.corner };
      } else {
        const j = hit.s, m = segs[j].mate, x = crossExp(F, segs, j);
        const at = F.sub(segs[m].len, to.at);
        O = F.add(F.rot(F.sub(O, segs[j].pos), x), this.end(m));
        D = F.rot(D, x);
        state = { s: m, at };
      }
    }
  }
  // Direction w at corner i lies in its closed sector; the corner whose half-open sector has it, the
  // direction in its chart, and the exponent that gets there.
  sectorOf(i, w) {
    const { F, segs } = this, p = segs[i].prev, back = F.zeta(segs[p].dir + F.k);
    if (F.sgnCross(back, w) === 0 && F.sgnDot(back, w) > 0) {
      const x = crossExp(F, segs, p);
      return { corner: segs[p].mate, shift: x, w: F.rot(w, x) };
    }
    return { corner: i, shift: 0, w };
  }
  param(O, D, X) {                                 // X = O + t D, exact
    const { F } = this;
    return F.div(F.sub(X, O), D);
  }
  hitParam(O, D, j) {                              // parameter where O + t D meets the line of seg j
    const { F, segs } = this, e = F.zeta(-segs[j].dir);
    return F.imRatio(F.mul(F.sub(segs[j].pos, O), e), F.mul(D, e));
  }
  offset(O, D, t, j) {
    const { F, segs } = this;
    return F.mul(F.sub(F.add(O, F.mul(t, D)), segs[j].pos), F.zeta(-segs[j].dir));
  }
}

const PARTS = ['tail', 'twin', 'vec', 'x', 'sc', 'se', 'vert'];

export class Mesh {
  constructor(F, charts) {
    this.F = F;
    this.charts = charts;
    for (const k of PARTS) this[k] = [];
  }
  get nh() { return this.tail.length; }
  get nv() { return this.vert.length; }
  clone() {
    const M = new Mesh(this.F, this.charts);
    for (const k of PARTS) M[k] = this[k].slice();
    return M;
  }
  assign(M) { for (const k of PARTS) this[k] = M[k]; }
  static *fromChartsSteps(charts) {                // the polygons, triangulated
    const { F, segs } = charts, M = new Mesh(F, charts), segHalf = new Array(segs.length).fill(-1);
    for (const list of charts.byPoly.values()) {
      const n = list.length, P = list.map(i => segs[i].pos), diag = new Map();
      for (const tri of yield* earClipSteps(F, P)) {
        for (let s = 0; s < 3; s++) {
          const a = tri[s], b = tri[(s + 1) % 3], h = M.nh;
          M.tail.push(charts.cls[list[a]]);
          M.vec.push(F.sub(P[b], P[a]));
          M.x.push(0); M.twin.push(-1);
          M.sc.push(list[a]); M.se.push(0);
          if (b === (a + 1) % n) { segHalf[list[a]] = h; M.x[h] = crossExp(F, segs, list[a]); }
          else {
            const o = diag.get(b + ',' + a);
            if (o !== undefined) { M.twin[h] = o; M.twin[o] = h; } else diag.set(a + ',' + b, h);
          }
        }
      }
    }
    segs.forEach((s, i) => { M.twin[segHalf[i]] = segHalf[s.mate]; });
    M.vert = charts.units.map((_, c) => c);        // mesh vertex -> class
    return M;
  }
  len(h) { const z = this.F.approx(this.vec[h]); return Math.hypot(z.re, z.im); }
  // the direction at the start of h, in the chart of its signpost corner
  chartVec(h) { return this.F.rot(this.vec[h], this.se[h]); }
  // signpost for vector v (frame of h's triangle), counterclockwise of h at the same vertex
  signFrom(h, v) {
    const { F } = this, a = this.charts.advance(this.sc[h], this.chartVec(h), F.rot(v, this.se[h]));
    return [a.corner, mod(this.se[h] + a.shift, F.N)];
  }
  convexQuad(h) {
    const { F } = this, t = this.twin[h];
    if (((h / 3) | 0) === ((t / 3) | 0)) return false;
    const r = this.x[t], p = v => F.rot(v, r);
    const t1 = p(this.vec[nxt(t)]), t2 = p(this.vec[prv(t)]);
    // quad i -t1-> l -t2-> j -h1-> k -h2-> i; convex at i and j
    return F.sgnCross(this.vec[prv(h)], t1) > 0 && F.sgnCross(t2, this.vec[nxt(h)]) > 0;
  }
  flip(h) {                                        // same slots as alex::flip
    const { F } = this, t = this.twin[h], TA = (h / 3) | 0, TB = (t / 3) | 0;
    const h1 = nxt(h), h2 = prv(h), t1 = nxt(t), t2 = prv(t);
    const rho = this.x[t], N = F.N;
    const A = [3 * TA, 3 * TA + 1, 3 * TA + 2], B = [3 * TB, 3 * TB + 1, 3 * TB + 2];
    const outer = [t1, h2, t2, h1], slot = [A[0], A[2], B[0], B[1]];
    const rot = g => (((g / 3) | 0) === TB ? rho : 0);
    const k = this.tail[h2], l = this.tail[t2];
    const old = outer.map(g => ({
      tail: this.tail[g], twin: this.twin[g], vec: F.rot(this.vec[g], rot(g)),
      x: mod(this.x[g] - rot(g) + (outer.includes(this.twin[g]) ? rot(this.twin[g]) : 0), N),
      sc: this.sc[g], se: mod(this.se[g] - rot(g), N),
    }));
    outer.forEach((g, q) => {
      const s = slot[q], o = old[q], w = outer.indexOf(o.twin);
      this.tail[s] = o.tail; this.vec[s] = o.vec; this.x[s] = o.x; this.sc[s] = o.sc; this.se[s] = o.se;
      this.twin[s] = w >= 0 ? slot[w] : o.twin;
      if (w < 0) { this.twin[o.twin] = s; this.x[o.twin] = mod(-o.x, N); }
    });
    const lk = A[1], kl = B[2];
    const v = F.neg(F.add(this.vec[A[0]], this.vec[A[2]]));   // l -> k in A = (i->l, l->k, k->i)
    this.tail[lk] = l; this.vec[lk] = v; this.tail[kl] = k; this.vec[kl] = F.neg(v);
    this.twin[lk] = kl; this.twin[kl] = lk; this.x[lk] = this.x[kl] = 0;
    [this.sc[lk], this.se[lk]] = this.signFrom(B[0], v);      // counterclockwise of l->j
    [this.sc[kl], this.se[kl]] = this.signFrom(A[2], F.neg(v));   // counterclockwise of k->i
  }
  nonDelaunay(h) {
    const { F } = this, t = this.twin[h];
    const a = F.mul(F.conj(this.vec[prv(h)]), F.neg(this.vec[nxt(h)]));   // (pi-pk), (pj-pk)
    const b = F.mul(F.conj(this.vec[prv(t)]), F.neg(this.vec[nxt(t)]));
    return F.sgnIm(F.mul(a, b)) < 0;
  }
  *delaunaySteps() {
    const q = [];
    for (let h = 0; h < this.nh; h++) if (h < this.twin[h]) q.push(h);
    for (let flips = 0, n = 1; q.length; n++) {
      if (n % 16 === 0) yield;
      const h = q.pop();
      if (!this.nonDelaunay(h)) continue;
      const t = this.twin[h];
      if (++flips > MAX_FLIPS) throw new SurfaceError('flips', 'too many flips to a Delaunay triangulation');
      this.flip(h);
      for (const T of [(h / 3) | 0, (t / 3) | 0]) for (let s = 0; s < 3; s++) q.push(3 * T + s);
    }
  }
  delaunay() { drain(this.delaunaySteps()); }
  fan(v) {                                         // outgoing half-edges around v, counterclockwise
    const out = [], h0 = this.tail.indexOf(v);
    for (let h = h0; !out.length || h !== h0; h = this.twin[prv(h)]) {
      if (h < 0 || out.length > this.nh) throw bad('the half-edges around a vertex do not close up');
      out.push(h);
    }
    return out;
  }
  // Remove the flat vertex v (total angle exactly 2 pi).
  *removeFlatSteps(v) {
    const { F } = this, N = F.N;
    const incident = g => this.tail[g] === v || this.tail[nxt(g)] === v;
    const isLoop = g => this.tail[g] === v && this.tail[nxt(g)] === v;
    for (let guard = 0; ; guard++) {               // flip loops at v away
      const fan = this.fan(v);
      if (!fan.some(isLoop)) break;
      if (guard > 1000) throw bad('flat vertex: loops');
      const good = g => this.convexQuad(g) && this.tail[prv(g)] !== v && this.tail[prv(this.twin[g])] !== v;
      const g = fan.find(x => isLoop(x) && good(x)) ?? fan.find(good) ?? fan.find(x => !isLoop(x) && this.convexQuad(x));
      if (g === undefined) throw bad('flat vertex: loop that cannot be flipped');
      this.flip(g);
    }
    const fan = this.fan(v), n = fan.length, rho = [0], P = [], link = fan.map(nxt);
    for (let i = 0; i < n; i++) {
      P.push(F.rot(this.vec[fan[i]], rho[i]));
      rho.push(mod(rho[i] - this.x[prv(fan[i])], N));
    }
    if (rho[n] !== 0) throw bad('flat vertex: holonomy');
    const tris = yield* earClipSteps(F, P), dead = new Set(fan.map(h => (h / 3) | 0));
    const M = new Mesh(F, this.charts), map = new Map();
    for (let t = 0; t < this.nh / 3; t++) if (!dead.has(t)) for (let s = 0; s < 3; s++) {
      const h = 3 * t + s, g = M.nh;
      map.set(h, g);
      M.tail.push(this.tail[h]);
      M.vec.push(this.vec[h]); M.x.push(this.x[h]); M.sc.push(this.sc[h]); M.se.push(this.se[h]); M.twin.push(-1);
    }
    const diag = new Map(), newLink = new Array(n);
    const linkTri = h => link.indexOf(h);
    for (const tri of tris) for (let s = 0; s < 3; s++) {
      const a = tri[s], b = tri[(s + 1) % 3], g = M.nh, w = F.sub(P[b], P[a]);
      M.tail.push(this.tail[link[a]]); M.vec.push(w); M.x.push(0); M.twin.push(-1);
      const base = link[a], sh = mod(this.se[base] - rho[a], N);
      if (b === (a + 1) % n) {
        newLink[a] = g;
        M.sc.push(this.sc[base]); M.se.push(sh);
      } else {
        const r = this.charts.advance(this.sc[base], this.chartVec(base), F.rot(w, sh));
        M.sc.push(r.corner); M.se.push(mod(sh + r.shift, N));
        const o = diag.get(b + ',' + a);
        if (o !== undefined) { M.twin[g] = o; M.twin[o] = g; } else diag.set(a + ',' + b, g);
      }
    }
    link.forEach((h, i) => map.set(h, newLink[i]));
    for (const [h, g] of map) {
      const o = this.twin[h], li = linkTri(h), lo = linkTri(o);
      M.twin[g] = map.get(o);
      M.x[g] = mod(this.x[h] - (li >= 0 ? rho[li] : 0) + (lo >= 0 ? rho[lo] : 0), N);
    }
    M.vert = this.vert.slice();
    this.assign(M);
  }
  // Delaunay triangulation with the cone points as vertices.
  *reduceSteps() {
    const { F, charts } = this, flat = new Set();
    yield* this.delaunaySteps();
    this.vert.forEach((c, v) => { if (charts.units[c] === F.N) flat.add(v); });
    for (const left = new Set(flat); left.size;) {
      const n = left.size;
      let err = null;
      for (const v of left) {                      // some may have to wait for others
        const save = this.clone();
        try { yield* this.removeFlatSteps(v); left.delete(v); break; } catch (e) {
          if (!(e instanceof SurfaceError)) throw e;
          err = e;
          this.assign(save);
        }
      }
      if (left.size === n) throw err;
      yield* this.delaunaySteps();
    }
    const keep = [], id = this.vert.map((c, v) => (flat.has(v) ? -1 : keep.push(c) - 1));
    this.tail = this.tail.map(v => id[v]);
    this.vert = keep;
    yield* this.delaunaySteps();
  }
  trace(h) { return this.charts.trace(this.sc[h], this.chartVec(h)); }
}

// The mesh of a checked gluing. meshSteps yields (undefined) about every millisecond and returns it.
export function* meshSteps(F, chk) {
  const m = yield* Mesh.fromChartsSteps(new Charts(F, chk));
  yield* m.reduceSteps();
  return m;
}
export const meshOf = (F, chk) => drain(meshSteps(F, chk));

// Is the surface a doubly covered convex polygon with rim along mesh edges?  theta (by half-edge)
// only proposes the rim, the nv sharpest edges; the answer itself is exact: a simple closed
// path through all cone points that halves every cone angle.  Returns the rim half-edges or null.
export function flatRim(m, theta) {
  const { F } = m, nv = m.nv, E = [];
  for (let h = 0; h < m.nh; h++) if (h < m.twin[h]) E.push(h);
  E.sort((a, b) => theta[a] - theta[b]);
  const rim = E.slice(0, nv), deg = new Array(nv).fill(0), on = new Uint8Array(m.nh), out = new Map();
  for (const h of rim) {
    const u = m.tail[h], v = m.tail[m.twin[h]];
    if (u === v || ++deg[u] > 2 || ++deg[v] > 2) return null;
    on[h] = on[m.twin[h]] = 1;
    (out.get(u) || out.set(u, []).get(u)).push(h);
    (out.get(v) || out.set(v, []).get(v)).push(m.twin[h]);
  }
  // one cycle
  let h = rim[0], cnt = 0;
  do {
    const v = m.tail[m.twin[h]], [a, b] = out.get(v);
    const back = m.twin[h];
    h = a === back ? b : a;
    cnt++;
  } while (h !== rim[0] && cnt <= nv);
  if (cnt !== nv) return null;
  for (let v = 0; v < nv; v++) {
    const U = m.charts.units[m.vert[v]], [a, b] = out.get(v);
    for (const [s, e] of [[a, b], [b, a]]) {
      let g = s, z = F.one, f = 0, guard = 0;
      do {
        const p = F.mul(F.conj(m.vec[g]), F.neg(m.vec[prv(g)])), q = F.approx(p);
        f += Math.atan2(q.im, q.re);
        z = F.mul(z, p);
        g = m.twin[prv(g)];
        if (++guard > m.nh) return null;
      } while (g !== e);
      if (Math.abs(f - (U * Math.PI) / F.N) > 1e-6) return null;
      const w = F.rot(F.mul(z, z), -U);
      if (!F.isReal(w) || F.sgnRe(w) <= 0) return null;
    }
  }
  return rim;
}

export function applyFlips(m, log, from = 0) { for (let i = from; i < log.length; i++) m.flip(log[i]); return m; }
