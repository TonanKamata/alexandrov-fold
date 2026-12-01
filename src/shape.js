// Polygons with edge directions j*pi/k and edge lengths in K_k. A shape is {dirs, lens}:
// edge i runs from vertex i in direction zeta^dirs[i] with length lens[i]; vertex 0 is 0.
// Polygons are simple and counterclockwise (the interior is to the left of every edge). A vertex
// may have the angle pi: it was put on an edge and has not been moved yet.

export const mod = (a, n) => ((a % n) + n) % n;

export function vertices(F, s) {
  const v = [F.zero];
  for (let i = 0; i + 1 < s.dirs.length; i++) v.push(F.add(v[i], F.mul(s.lens[i], F.zeta(s.dirs[i]))));
  return v;
}
export function closing(F, s) {                   // sum of the edge vectors
  let z = F.zero;
  s.dirs.forEach((d, i) => { z = F.add(z, F.mul(s.lens[i], F.zeta(d))); });
  return z;
}
export function turns(F, s) {                     // exterior angle at vertex i, in (-k, k]
  const n = s.dirs.length;
  return s.dirs.map((d, i) => {
    const t = mod(d - s.dirs[(i + n - 1) % n], F.N);
    return t > F.k ? t - F.N : t;
  });
}
export const angles = (F, s) => turns(F, s).map(t => F.k - t);   // interior angles, units pi/k
export function area(F, s) {                      // a float
  const v = vertices(F, s).map(z => F.approx(z));
  return v.reduce((a, p, i) => { const q = v[(i + 1) % v.length]; return a + (p.re * q.im - p.im * q.re) / 2; }, 0);
}

// Merge consecutive edges in the same direction: of an open chain, and of a polygon.
export function mergeChain(F, s) {
  const dirs = [], lens = [];
  s.dirs.forEach((d, i) => {
    const l = dirs.length - 1;
    if (l >= 0 && dirs[l] === d) lens[l] = F.add(lens[l], s.lens[i]);
    else { dirs.push(d); lens.push(s.lens[i]); }
  });
  return { dirs, lens };
}
export function mergeStraight(F, s) {
  const { dirs, lens } = mergeChain(F, s);
  while (dirs.length > 1 && dirs[0] === dirs[dirs.length - 1]) {
    lens[0] = F.add(lens[0], lens.pop());
    dirs.pop();
  }
  return { dirs, lens };
}

// Do the closed segments ab and cd meet? exact
function segmentsMeet(F, a, b, c, d) {
  const ab = F.sub(b, a), cd = F.sub(d, c);
  const s1 = F.sgnCross(ab, F.sub(c, a)), s2 = F.sgnCross(ab, F.sub(d, a));
  const s3 = F.sgnCross(cd, F.sub(a, c)), s4 = F.sgnCross(cd, F.sub(b, c));
  if (s1 * s2 < 0 && s3 * s4 < 0) return true;
  const on = (p, q, r) => F.sgnDot(F.sub(p, r), F.sub(q, r)) <= 0;   // r collinear with pq
  return (s1 === 0 && on(a, b, c)) || (s2 === 0 && on(a, b, d)) || (s3 === 0 && on(c, d, a)) || (s4 === 0 && on(c, d, b));
}
function boxes(F, v) {                            // floats around the edges of the closed path v
  const lo = [], hi = [];
  v.forEach(z => {
    const f = F.approx(z), e = f.err + 1e-12 * (Math.abs(f.re) + Math.abs(f.im));
    lo.push([f.re - e, f.im - e]);
    hi.push([f.re + e, f.im + e]);
  });
  return v.map((_, i) => {
    const j = (i + 1) % v.length;
    return [0, 1].map(c => [Math.min(lo[i][c], lo[j][c]), Math.max(hi[i][c], hi[j][c])]);
  });
}
// null if the shape is a valid simple counterclockwise polygon, else a reason code
export function invalid(F, s) {
  const n = s.dirs.length;
  if (n < 3) return 'few';
  if (s.lens.some(l => F.sgnRe(l) <= 0)) return 'length';
  if (!F.isZero(closing(F, s))) return 'open';
  const t = turns(F, s);
  if (t.some(x => x === F.k)) return 'spike';
  if (t.reduce((a, b) => a + b, 0) !== F.N) return 'winding';
  const v = vertices(F, s), box = boxes(F, v), apart = (a, b) => a[1] < b[0] || b[1] < a[0];
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (apart(box[i][0], box[j][0]) || apart(box[i][1], box[j][1])) continue;
    if (segmentsMeet(F, v[i], v[i + 1], v[j], v[(j + 1) % n])) return 'cross';
  }
  return null;
}

// ---- constructions ----
export function regular(F, n, side) {
  if (F.N % n) return null;
  return { dirs: Array.from({ length: n }, (_, j) => (j * F.N) / n), lens: Array(n).fill(side) };
}
export function fromTurns(F, list) {              // [[length, turn after it], ...]
  const dirs = [], lens = [];
  let d = 0;
  for (const [l, t] of list) { dirs.push(mod(d, F.N)); lens.push(l); d += t; }
  return { dirs, lens };
}
export function rotate(F, s, j) { return { dirs: s.dirs.map(d => mod(d + j, F.N)), lens: s.lens.slice() }; }
export function mirror(F, s) {                    // reflect in the x-axis, keep counterclockwise
  const dirs = s.dirs.map(d => mod(F.k - d, F.N)).reverse(), lens = s.lens.slice().reverse();
  return { dirs, lens };
}
// The edges next to the straight run of edge i, before and after it.
function around(s, i) {
  const n = s.dirs.length;
  let p = (i + n - 1) % n, q = (i + 1) % n;
  while (s.dirs[p] === s.dirs[i] && p !== i) p = (p + n - 1) % n;
  while (s.dirs[q] === s.dirs[i] && q !== i) q = (q + 1) % n;
  return [p, q];
}
// Move edge i parallel to itself (with the edges in line with it); x = change of the length of
// the edge before. null if impossible.
export function moveEdge(F, s, i, x) {
  const [p, q] = around(s, i);
  const dp = s.dirs[p] - s.dirs[i], dq = s.dirs[q] - s.dirs[i];
  if (mod(dp, F.k) === 0 || mod(dq, F.k) === 0) return null;
  const z = F.mul(x, F.imRatio(F.zeta(dp), F.zeta(dq)));   // edge q starts z further along
  const lens = s.lens.slice();
  lens[p] = F.add(lens[p], x);
  lens[q] = F.sub(lens[q], z);
  lens[i] = F.add(lens[i], F.sub(F.mul(z, F.zeta(dq)), F.mul(x, F.zeta(dp))));
  const t = { dirs: s.dirs.slice(), lens };
  return invalid(F, t) ? null : t;
}
// the edge before the straight run of edge i
export const edgeBefore = (s, i) => around(s, i)[0];
// Change the length of edge i by moving edge i+1 (or i-1) parallel to itself; on a straight line
// the vertex between two edges slides instead.
export function setLength(F, s, i, len) {
  if (F.sgnRe(len) <= 0) return null;
  const n = s.dirs.length, x = F.sub(len, s.lens[i]), p = (i + n - 1) % n;
  for (const j of [(i + 1) % n, p]) {
    if (s.dirs[j] !== s.dirs[i]) continue;
    const lens = s.lens.slice();
    lens[i] = len;
    lens[j] = F.sub(lens[j], x);
    if (F.sgnRe(lens[j]) > 0) return { dirs: s.dirs.slice(), lens };
  }
  if (s.dirs[(i + 1) % n] !== s.dirs[i]) {
    const t = moveEdge(F, s, (i + 1) % n, x);
    if (t) return t;
  }
  // mirror image of the same move: the previous edge slides, edge i grows at its start
  if (s.dirs[p] === s.dirs[i]) return null;
  const pp = around(s, p)[0];
  const di = s.dirs[i] - s.dirs[p], dd = s.dirs[pp] - s.dirs[p];
  if (mod(di, F.k) === 0 || mod(dd, F.k) === 0) return null;
  const xp = F.mul(F.neg(x), F.imRatio(F.zeta(di), F.zeta(dd)));
  return moveEdge(F, s, p, xp);
}
// Solve x zeta^a + y zeta^b = R. null if parallel.
function solvePair(F, a, b, R) {
  if (mod(a - b, F.k) === 0) return null;
  const x = F.imRatio(F.mul(F.zeta(-b), R), F.zeta(a - b));
  const y = F.imRatio(F.mul(F.zeta(-a), R), F.zeta(b - a));
  return [x, y];
}
// First point of the boundary on the ray from z in direction d, as {t, e, s}: at distance t, at the
// place s on edge e (s = 0 for a vertex). z itself does not count. null if there is none. exact
export function rayHit(F, s, z, d) {
  const v = vertices(F, s), n = s.dirs.length;
  let best = null;
  for (let e = 0; e < n; e++) {
    const xy = solvePair(F, d, s.dirs[e] + F.k, F.sub(v[e], z));
    if (!xy) continue;
    const [t, u] = xy;
    if (F.sgnRe(t) <= 0 || F.sgnRe(u) < 0 || F.cmp(u, s.lens[e]) > 0) continue;
    if (best && F.cmp(t, best.t) >= 0) continue;
    best = F.eq(u, s.lens[e]) ? { t, e: (e + 1) % n, s: F.zero } : { t, e, s: u };
  }
  return best;
}
// Directions from the place s on edge e into the polygon.
export function inward(F, s, e, at) {
  const u = F.isZero(at) ? angles(F, s)[e] : F.k;
  return Array.from({ length: u - 1 }, (_, j) => mod(s.dirs[e] + j + 1, F.N));
}
// Close an open chain with one or two more edges: the shortest valid way.
export function autoClose(F, dirs, lens) {
  const P = closing(F, { dirs, lens }), R = F.neg(P), f = F.approx(R);
  const r = Math.hypot(f.re, f.im);
  const good = t => { const m = mergeStraight(F, t); return invalid(F, m) ? null : m; };
  for (let a = 0; a < F.N; a++) {                  // one edge
    const z = F.mul(F.zeta(-a), R);
    if (F.isReal(z) && F.sgnRe(z) > 0) {
      const m = good({ dirs: [...dirs, a], lens: [...lens, z] });
      if (m) return m;
    }
  }
  const th = Math.atan2(f.im, f.re), cand = [];
  for (let a = 0; a < F.N; a++) for (let b = 0; b < F.N; b++) {
    if (mod(a - b, F.k) === 0) continue;
    const A = (Math.PI * a) / F.k, B = (Math.PI * b) / F.k, s = Math.sin(A - B);
    const x = (r * Math.sin(th - B)) / s, y = (r * Math.sin(th - A)) / -s;
    if (x > 1e-9 && y > 1e-9) cand.push([x + y, Math.abs(x - y), a, b]);
  }
  cand.sort((u, v) => (Math.abs(u[0] - v[0]) > 1e-9 ? u[0] - v[0] : u[1] - v[1]));
  for (const [, , a, b] of cand) {
    const [x, y] = solvePair(F, a, b, R);
    const m = good({ dirs: [...dirs, a, b], lens: [...lens, x, y] });
    if (m) return m;
  }
  return null;
}

// ---- vertices ----
export function splitEdge(F, s, e) {              // a vertex in the middle of edge e
  const h = F.mulQ(s.lens[e], 1, 2), dirs = s.dirs.slice(), lens = s.lens.slice();
  dirs.splice(e, 1, dirs[e], dirs[e]);
  lens.splice(e, 1, h, h);
  return { dirs, lens };
}
// The functions below return {shape, map, i, at} or null: map[j] = [edge, offset] if the old edge j
// is still there as a part of that new edge, else null ([edge, offset, 1] in the argument of `edited`
// says that a part will do); vertex i of the new shape is at the place
// `at` = [x, y] in the old coordinates, with vertex 0 at the origin.
function edited(F, s, dirs, lens, map, i, z) {
  const shape = { dirs, lens };
  if (invalid(F, shape)) return null;
  const f = F.approx(z);
  const kept = ([e, off, part], j) =>
    F.cmp(lens[e], F.add(off, s.lens[j])) >= 0 && (part || F.eq(lens[e], s.lens[j]));
  return { shape, i, at: [f.re, f.im], map: map.map((m, j) => (m && kept(m, j) ? m.slice(0, 2) : null)) };
}
// Places for vertex i that keep the two neighbours A and B: the edges to A and B get any two of
// the directions, or the vertex lies on AB (at the middle or a multiple of `step`).
export function vertexSpots(F, s, i, step) {
  const n = s.dirs.length, v = vertices(F, s), A = v[(i + n - 1) % n], R = F.sub(v[(i + 1) % n], A);
  const a = F.approx(A), r = F.approx(R), out = [];
  for (let d = 0; d < F.N; d++) for (let e = 0; e < F.N; e++) {
    if (mod(d - e, F.k) === 0) continue;
    const det = F.cos[d] * F.sin[e] - F.cos[e] * F.sin[d];
    const x = (r.re * F.sin[e] - r.im * F.cos[e]) / det, y = (F.cos[d] * r.im - F.sin[d] * r.re) / det;
    if (x > 1e-9 && y > 1e-9) out.push({ at: [a.re + x * F.cos[d], a.im + x * F.sin[d]], d, e });
  }
  const d = straightDir(F, R);
  if (d !== null) {
    const L = F.mul(R, F.zeta(-d)), l = F.re(L), st = F.re(step);
    const put = x => {
      const f = F.re(x);
      if (f > 1e-9 && f < l - 1e-9) out.push({ at: [a.re + f * F.cos[d], a.im + f * F.sin[d]], d, e: d, x });
    };
    put(F.mulQ(L, 1, 2));
    for (let m = 1; m * st < l && m < 400; m++) put(F.mulQ(step, m, 1));
  }
  return out;
}
function straightDir(F, z) {                       // d with z = r zeta^d, r > 0, or null
  const f = F.approx(z), d = mod(Math.round((Math.atan2(f.im, f.re) / Math.PI) * F.k), F.N);
  const r = F.mul(z, F.zeta(-d));
  return F.isReal(r) && F.sgnRe(r) > 0 ? d : null;
}
export function moveToSpot(F, s, i, spot) {
  const n = s.dirs.length, p = (i + n - 1) % n, v = vertices(F, s), R = F.sub(v[(i + 1) % n], v[p]);
  const [x, y] = spot.x ? [spot.x, F.sub(F.mul(R, F.zeta(-spot.d)), spot.x)] : solvePair(F, spot.d, spot.e, R);
  const dirs = s.dirs.slice(), lens = s.lens.slice();
  dirs[p] = spot.d; dirs[i] = spot.e;
  lens[p] = x; lens[i] = y;
  return edited(F, s, dirs, lens, dirs.map((_, j) => [j, F.zero]), i, F.add(v[p], F.mul(x, F.zeta(spot.d))));
}
// Move vertex i by x zeta^(direction before) + y zeta^(direction after), keeping all directions:
// the two edges move parallel to themselves.
export function slideVertex(F, s, i, x, y) {
  const n = s.dirs.length, p = (i + n - 1) % n, pp = around(s, p)[0], q = around(s, i)[1];
  const [a, b, c, d] = [pp, p, i, q].map(j => s.dirs[j]);
  if (b === c || mod(a - b, F.k) === 0 || mod(d - c, F.k) === 0) return null;
  const z = F.add(F.mul(x, F.zeta(b)), F.mul(y, F.zeta(c))), lens = s.lens.slice();
  const u = F.imRatio(F.mul(z, F.zeta(-b)), F.zeta(a - b)), w = F.imRatio(F.mul(z, F.zeta(-c)), F.zeta(d - c));
  lens[pp] = F.add(lens[pp], u);
  lens[p] = F.add(lens[p], F.mul(F.sub(z, F.mul(u, F.zeta(a))), F.zeta(-b)));
  lens[i] = F.add(lens[i], F.mul(F.sub(F.mul(w, F.zeta(d)), z), F.zeta(-c)));
  lens[q] = F.sub(lens[q], w);
  return edited(F, s, s.dirs.slice(), lens, lens.map((_, j) => [j, F.zero]), i, F.add(vertices(F, s)[i], z));
}
// Move a straight vertex by t along its line and r > 0 in direction c: one side of the line moves
// with it (the side ahead if t >= 0), and a new edge joins the two sides. r = 0: along the line only.
export function jogVertex(F, s, i, t, r, c) {
  const n = s.dirs.length, p = (i + n - 1) % n, pp = around(s, p)[0], q = around(s, i)[1], d = s.dirs[i];
  if (s.dirs[p] !== d || mod(c - d, F.k) === 0) return null;
  const dirs = s.dirs.slice(), lens = s.lens.slice(), z = F.add(F.mul(t, F.zeta(d)), F.mul(r, F.zeta(c)));
  const to = F.add(vertices(F, s)[i], z);
  if (F.isZero(r)) {
    lens[p] = F.add(lens[p], t);
    lens[i] = F.sub(lens[i], t);
    return edited(F, s, dirs, lens, dirs.map((_, j) => [j, F.zero]), i, to);
  }
  const back = F.sgnRe(t) < 0, o = back ? pp : q, up = F.mul(r, F.zeta(c));
  if (mod(s.dirs[o] - d, F.k) === 0) return null;
  const w = F.imRatio(F.mul(up, F.zeta(-d)), F.zeta(s.dirs[o] - d));
  const g = F.mul(F.sub(F.mul(w, F.zeta(s.dirs[o])), up), F.zeta(-d));   // what the moved side gains ahead
  lens[o] = back ? F.add(lens[o], w) : F.sub(lens[o], w);
  lens[p] = F.add(lens[p], back ? F.sub(t, g) : t);
  lens[i] = F.sub(lens[i], back ? t : F.sub(t, g));
  dirs.splice(i, 0, back ? mod(c + F.k, F.N) : c);
  lens.splice(i, 0, r);
  return edited(F, s, dirs, lens, s.dirs.map((_, j) => [j < i ? j : j + 1, F.zero]), back ? i : i + 1, to);
}
export function removeVertex(F, s, i) {            // join its neighbours by one edge
  const n = s.dirs.length, p = (i + n - 1) % n, v = vertices(F, s), A = v[p], R = F.sub(v[(i + 1) % n], A);
  const d = n > 3 ? straightDir(F, R) : null;
  if (d === null) return null;
  const dirs = s.dirs.slice(), lens = s.lens.slice(), line = s.dirs[p] === s.dirs[i];
  dirs[p] = d;
  lens[p] = F.mul(R, F.zeta(-d));
  dirs.splice(i, 1);
  lens.splice(i, 1);
  const at = j => (j > i ? j - 1 : j);
  const map = s.dirs.map((_, j) => {
    if (j !== p && j !== i) return [at(j), F.zero];
    return line ? [at(p), j === p ? F.zero : s.lens[p], 1] : null;
  });
  return edited(F, s, dirs, lens, map, at(p), A);
}

// The valid polygon closest to the one that has vertex i at q = [x, y] (vertex 0 at the origin), or
// without vertex i if q = null. The edges at that place get directions next to the wanted ones and
// multiples of `step` as lengths (also those that reach the lines of the next edges); two edges, at
// least one of them close by, take the lengths that close the polygon, and all other edges stay.
// Closest: the sum of the distances of the vertices, the moved one counted 4 times.
export function fitVertex(F, s, i, q, step) {
  const n0 = s.dirs.length, p = (i + n0 - 1) % n0, st = F.re(step);
  if (!q && n0 < 4) return null;
  let pts = vertices(F, s).map(z => { const f = F.approx(z); return [f.re, f.im]; });
  const dirs = s.dirs.slice(), lens = s.lens.slice();
  if (q) pts[i] = q;
  else for (const l of [pts, dirs, lens]) l.splice(i, 1);
  const n = dirs.length, at = j => (q || j < i ? j : j - 1), w = pts.map((_, j) => (q && j === i ? 4 : 1));
  const vec = e => [0, 1].map(c => pts[(e + 1) % n][c] - pts[e][c]);
  const free = q ? [p, i] : [at(p)], close = new Set(free.flatMap(e => [(e + n - 1) % n, e, (e + 1) % n]));
  const opts = [];                                 // for each free edge [[direction, [lengths]]]
  for (const e of free) {
    const [x, y] = vec(e), l = Math.hypot(x, y) / st, r = (Math.atan2(y, x) / Math.PI) * F.k;
    const lo = Math.max(1, Math.floor(l));
    const L = [...new Set([lo, Math.max(1, Math.ceil(l))])].map(m => m * st);
    const old = F.re(s.lens[q ? e : p]);
    if (Math.abs(old - l * st) < st && !L.some(x => Math.abs(x - old) < 1e-9)) L.push(old);
    const u = e === free[0] && q ? -1 : 1, g = (e + u + n) % n;
    const c = q || [pts[e][0] + x, pts[e][1] + y], o = u < 0 ? pts[e] : pts[(e + 1) % n];
    const reach = d => {                           // from q along the edge to the line of the next one
      const w = dirs[g], det = F.cos[d] * F.sin[w] - F.sin[d] * F.cos[w];
      if (!q || Math.abs(det) < 1e-9) return [];
      const t = (u * ((o[0] - c[0]) * F.sin[w] - (o[1] - c[1]) * F.cos[w])) / det, m = Math.round(t / st);
      return m > 0 && m * st < 4 * (l + 4) * st + 4 * old ? [m * st] : [];
    };
    const near = [Math.floor(r), Math.ceil(r)].map(d => mod(d, F.N));
    if (q) near.push(dirs[e]);
    opts.push([...new Set(near)].map(d => [d, [...L, ...reach(d).filter(x => !L.some(y => Math.abs(x - y) < 1e-9))]]));
  }
  const len0 = lens.map(l => F.re(l)), cand = [];
  const all = [F.cos, F.sin].map(c => dirs.reduce((t, d, j) => t + len0[j] * c[d], 0));
  // Edges a and b close the polygon, the free edges get `pick` = [[direction, length]]. The vertices
  // between two of these edges all move by the same vector: a run of them.
  const consider = (pick, a, b) => {
    const now = e => { const f = free.indexOf(e); return f < 0 ? [dirs[e], len0[e]] : pick[f]; };
    const ends = [...new Set([a, b, ...free])].sort((x, y) => x - y);
    const A = now(a)[0], B = now(b)[0], det = F.cos[A] * F.sin[B] - F.sin[A] * F.cos[B];
    let [X, Y] = all.map(x => -x);
    for (const e of ends) {
      const [d, l] = e === a || e === b ? [0, 0] : now(e);
      X += len0[e] * F.cos[dirs[e]] - l * F.cos[d];
      Y += len0[e] * F.sin[dirs[e]] - l * F.sin[d];
    }
    const x = (X * F.sin[B] - Y * F.cos[B]) / det, y = (F.cos[A] * Y - F.sin[A] * X) / det;
    if (!(x > Math.min(0.3 * st, 0.9 * len0[a])) || !(y > Math.min(0.3 * st, 0.9 * len0[b]))) return;
    let u = [-pts[0][0], -pts[0][1]];              // what vertex 0 moves by; ends[0] ends its run
    const runs = [{ u, w: 0 }];
    let last = -1;
    for (const e of ends) {
      const [d, l] = now(e), t = e === a ? x : e === b ? y : l, z = vec(e);
      runs[runs.length - 1].w = e - last;
      u = [u[0] + t * F.cos[d] - z[0], u[1] + t * F.sin[d] - z[1]];
      runs.push({ u, w: 0 });
      last = e;
    }
    runs.pop();                                    // the last run goes on to vertex 0
    runs[0].w += n - 1 - last;
    const own = q ? ends.indexOf(i) : -1;          // vertex i is a run by itself
    if (q) runs[own].w = 4;
    let best = Infinity, o = null;                 // one other vertex does not move
    runs.forEach((r, j) => {
      if (j === own) return;
      const sum = runs.reduce((t, s) => t + s.w * Math.hypot(s.u[0] - r.u[0], s.u[1] - r.u[1]), 0);
      if (sum < best) { best = sum; o = [-r.u[0], -r.u[1]]; }
    });
    cand.push({ cost: best, o, pick, a, b });
  };
  const choose = (pick, a, b) => {
    const j = pick.length;
    if (j === free.length) {
      const [A, B] = [a, b].map(e => (free.includes(e) ? pick[free.indexOf(e)][0] : dirs[e]));
      if (mod(A - B, F.k)) consider(pick, a, b);
      return;
    }
    for (const [d, L] of opts[j])
      for (const x of free[j] === a || free[j] === b ? [0] : L) choose([...pick, [d, x]], a, b);
  };
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++)
    if (close.has(a) || close.has(b)) choose([], a, b);
  cand.sort((x, y) => x.cost - y.cost);
  const exact = (e, x) => {                        // the length of edge e that is about x
    const old = s.lens[q ? e : p];
    return Math.abs(F.re(old) - x) < 1e-9 ? old : F.mulQ(step, Math.round(x / st), 1);
  };
  for (const c of cand.slice(0, 60)) {
    const D = dirs.slice(), l = lens.slice();
    free.forEach((e, j) => { D[e] = c.pick[j][0]; l[e] = exact(e, c.pick[j][1]); });
    l[c.a] = l[c.b] = null;
    let R = F.zero;
    l.forEach((x, e) => { if (x) R = F.sub(R, F.mul(x, F.zeta(D[e]))); });
    [l[c.a], l[c.b]] = solvePair(F, D[c.a], D[c.b], R);
    const map = s.dirs.map((_, j) => (!q && (j === p || j === i) ? null : [at(j), F.zero]));
    const o = q ? i : at(p);
    const r = edited(F, s, D, l, map, o, F.zero);
    if (!r) continue;
    const f = F.approx(vertices(F, r.shape)[o]);
    return { ...r, at: [f.re + c.o[0], f.im + c.o[1]] };
  }
  return null;
}

// ---- freehand strokes ----
function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let best = 0, idx = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = L > 0 ? Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > best) { best = d; idx = i; }
  }
  if (best <= eps) return [a, b];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}
// Fit a closed stroke (list of [x, y]) by a valid polygon with lengths that are multiples of
// `step`, except for two that close the polygon. Returns {shape, at: [x, y] of vertex 0} or null.
export function fitStroke(F, pts, step) {
  const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - p[1] * q[0]; }, 0);
  if (area < 0) pts = pts.slice().reverse();
  const size = Math.sqrt(Math.abs(area) / 2);
  const stepF = F.re(step);
  // start at the point farthest from the centroid, which is near a corner
  const c = [0, 1].map(d => pts.reduce((s, p) => s + p[d], 0) / pts.length);
  let st = 0, far = -1;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - c[0], p[1] - c[1]); if (d > far) { far = d; st = i; } });
  const ring = [...pts.slice(st), ...pts.slice(0, st), pts[st]];
  for (const rel of [0.12, 0.17, 0.08, 0.24, 0.05, 0.33]) {
    const poly = rdp(ring, rel * size).slice(0, -1);
    if (poly.length < 3 || poly.length > 24) continue;
    // snapped directions; merge equal neighbours
    let E = poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length], x = q[0] - p[0], y = q[1] - p[1];
      return { p, x, y };
    });
    const dirOf = e => mod(Math.round((Math.atan2(e.y, e.x) / Math.PI) * F.k), F.N);
    for (let changed = true; changed && E.length > 2;) {
      changed = false;
      for (let i = 0; i < E.length; i++) {
        const j = (i + 1) % E.length;
        if (dirOf(E[i]) === dirOf(E[j])) {
          const m = { p: E[i].p, x: E[i].x + E[j].x, y: E[i].y + E[j].y };
          E[i] = m;
          E.splice(j, 1);
          changed = true;
          break;
        }
      }
    }
    if (E.length < 3) continue;
    const dirs = E.map(dirOf), real = E.map(e => Math.hypot(e.x, e.y));
    const tn = turns(F, { dirs });
    if (tn.some(t => t === F.k || t === 0) || tn.reduce((a, b) => a + b, 0) !== F.N) continue;
    const mult = real.map(l => Math.max(1, Math.round(l / stepF)));
    const fl = mult.map(m => m * stepF), n = dirs.length;
    const cs = dirs.map(d => [F.cos[d], F.sin[d]]);
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += fl[i] * cs[i][0]; sy += fl[i] * cs[i][1]; }
    const cand = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const det = cs[i][0] * cs[j][1] - cs[i][1] * cs[j][0];
      if (mod(dirs[i] - dirs[j], F.k) === 0) continue;
      const rx = fl[i] * cs[i][0] + fl[j] * cs[j][0] - sx, ry = fl[i] * cs[i][1] + fl[j] * cs[j][1] - sy;
      const x = (rx * cs[j][1] - ry * cs[j][0]) / det, y = (cs[i][0] * ry - cs[i][1] * rx) / det;
      if (x > 1e-6 && y > 1e-6) cand.push([Math.abs(x - real[i]) + Math.abs(y - real[j]), i, j]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [dev, i, j] of cand.slice(0, 12)) {
      if (dev > 1.2 * size) break;
      const lens = mult.map(m => F.mulQ(step, m, 1));
      let R = F.zero;
      for (let u = 0; u < n; u++) if (u !== i && u !== j) R = F.sub(R, F.mul(lens[u], F.zeta(dirs[u])));
      [lens[i], lens[j]] = solvePair(F, dirs[i], dirs[j], R);
      const s = { dirs, lens };
      if (!invalid(F, s)) return { shape: s, at: E[0].p };
    }
  }
  return null;
}
