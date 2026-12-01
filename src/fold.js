// Folding: the true edges cut the polygons into rigid pieces; every pose is made of hinge
// rotations by pi - theta, so no vertex coordinates are needed.  The front (+z) ends up outside.
import { crossExp } from './model.js';
import { earClip } from './surface.js';

const nodePos = (F, segs, o) => (o.v !== undefined ? segs[o.v].pos
  : F.add(segs[o.s].pos, F.mul(o.at, F.zeta(segs[o.s].dir))));

// edges: [{theta, pieces}] with pieces from Charts.trace; layout: polygon id -> {x, y}.  Returns
//   pieces  [{p, nodes, ring, pts, area, tris, nb}]: ring lists the corners, as indices into nodes,
//           the nodes of polygon p; nb are the hinges inside p
//   polys   [{p, nodes, base, count, area}]: its pieces are base, ..., base + count - 1; a node has
//           its segment seg, its offset there (off, as a float; k, as a key) and the next node
//   glue    [{a, b, seg, edge, fold, M}]: piece a meets piece b across a part of segment seg
//   isEdge(j), foldOf(j): does segment j lie on an edge of the polyhedron, and its fold angle
//           (an edge may be so flat that the float is 0)
//   fin, local   the final poses, with the main polygon at its place and at the origin
//   poses(t)     poses from the layout (0) to fin (1)
//   maxErr, size, fits   how far the folded pieces are from meeting; the size of the polygons; is
//           the error negligible?
export function buildFold(F, chk, edges, layout) {
  const { segs, byPoly } = chk;
  const segFold = new Float64Array(segs.length), segEdge = new Uint8Array(segs.length);
  const chords = new Map([...byPoly.keys()].map(p => [p, []]));
  for (const e of edges) for (const q of e.pieces) {
    if (q.along >= 0) for (const j of [q.along, segs[q.along].mate]) {
      segFold[j] = Math.PI - e.theta;
      segEdge[j] = 1;
    } else chords.get(q.p).push({ from: q.from, to: q.to, fold: Math.PI - e.theta });
  }
  // nodes of each polygon in boundary order
  const pieces = [], polys = [];
  for (const [p, list] of byPoly) {
    const onSeg = new Map(list.map(i => [i, new Map()]));
    const key = o => (o.v !== undefined ? 'v' + o.v : 's' + o.s + ':' + F.key(o.at));
    for (const c of chords.get(p)) for (const o of [c.from, c.to]) if (o.s !== undefined) onSeg.get(o.s).set(F.key(o.at), o);
    const nodes = [], at = new Map();
    for (const i of list) {
      const pts = [{ v: i }, ...[...onSeg.get(i).values()].sort((a, b) => F.cmp(a.at, b.at))];
      for (const o of pts) {
        const z = nodePos(F, segs, o), f = F.approx(z);
        at.set(key(o), nodes.length);
        const w = o.v !== undefined ? { off: 0, k: '0' } : { off: F.re(o.at), k: F.key(o.at) };
        nodes.push({ o, seg: i, ...w, z, x: f.re, y: f.im });
      }
    }
    let rings = [nodes.map((_, i) => i)];
    const links = [];
    for (const c of chords.get(p)) {
      const u = at.get(key(c.from)), v = at.get(key(c.to));
      const ri = rings.findIndex(r => {
        const a = r.indexOf(u), b = r.indexOf(v), n = r.length;
        return a >= 0 && b >= 0 && (a - b + n) % n > 1 && (b - a + n) % n > 1;
      });
      if (ri < 0) throw new Error('cutting a polygon failed');
      const r = rings[ri], a = r.indexOf(u), b = r.indexOf(v);
      const arc = (s, t) => {
        const out = [];
        for (let i = s; ; i = (i + 1) % r.length) { out.push(r[i]); if (i === t) return out; }
      };
      rings.splice(ri, 1, arc(a, b), arc(b, a));
      links.push({ u, v, fold: c.fold });
    }
    const base = pieces.length, N = nodes.length;
    for (const r of rings) {
      const pts = r.map(i => [nodes[i].x, nodes[i].y]);
      let area = 0;
      pts.forEach(([x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; area += (x * v - y * u) / 2; });
      pieces.push({ p, nodes, ring: r, pts, area, tris: earClip(F, r.map(i => nodes[i].z)), nb: [] });
    }
    polys.push({ p, nodes, base, count: rings.length, area: pieces.slice(base).reduce((s, q) => s + q.area, 0) });
    // chord hinges
    const dirEdge = new Map();
    rings.forEach((r, i) => r.forEach((u, j) => dirEdge.set(u + '>' + r[(j + 1) % r.length], base + i)));
    for (const { u, v, fold } of links) {
      const A = dirEdge.get(u + '>' + v), B = dirEdge.get(v + '>' + u);
      pieces[A].nb.push({ to: B, u: nodes[u], v: nodes[v], fold });
      pieces[B].nb.push({ to: A, u: nodes[v], v: nodes[u], fold });
    }
    for (let i = 0; i < N; i++) {                   // boundary pieces by (segment, start offset)
      nodes[i].owner = dirEdge.get(i + '>' + ((i + 1) % N));
      nodes[i].next = nodes[(i + 1) % N];
    }
  }
  // gluing hinges
  const starts = new Map();
  for (const P of polys) for (const n of P.nodes) starts.set(n.seg + ':' + n.k, n);
  const glue = [];
  for (const P of polys) for (const n of P.nodes) {
    const j = n.seg, m = segs[j].mate;
    // the end of this interval, read from the mate's start
    const e = n.next.seg === j ? n.next : null;
    const off = e ? F.key(F.sub(segs[m].len, e.o.at)) : '0';
    const o = starts.get(m + ':' + off);
    if (!o) throw new Error('gluing intervals do not match');
    glue.push({ a: n.owner, b: o.owner, seg: j, x: crossExp(F, segs, j), edge: !!segEdge[j], fold: segFold[j] });
  }
  // glue isometries: from the chart of the mate into the chart of the segment
  const glueMap = new Map();
  const mapOf = g => {
    if (glueMap.has(g.seg)) return glueMap.get(g.seg);
    const s = segs[g.seg], m = segs[s.mate], a = -g.x * Math.PI / F.k;
    const c = Math.cos(a), sn = Math.sin(a), P = F.approx(s.pos), E = F.approx(segs[m.next].pos);
    const q = { c, s: sn, x: P.re - (c * E.re - sn * E.im), y: P.im - (sn * E.re + c * E.im) };
    glueMap.set(g.seg, q);
    return q;
  };
  for (const g of glue) {
    const s = segs[g.seg], P = F.approx(s.pos), d = F.approx(F.zeta(s.dir));
    g.M = mul(hinge([P.re, P.im], [d.re, d.im], g.fold), planar(mapOf(g)));
  }
  // final poses
  const roots = polys.map(P => {
    let b = P.base;
    for (let i = P.base; i < P.base + P.count; i++) if (pieces[i].area > pieces[b].area) b = i;
    return b;
  });
  const main = polys.reduce((b, P, i) => (P.area > polys[b].area ? i : b), 0);
  const local = new Array(pieces.length).fill(null);
  const lay = p => { const q = layout.get(p); return planar({ c: 1, s: 0, x: q.x, y: q.y }); };
  local[roots[main]] = planar({ c: 1, s: 0, x: 0, y: 0 });
  const out = pieces.map(q => q.nb.map(n => ({ to: n.to, M: chordHinge(n, 1) })));
  for (const g of glue) out[g.a].push({ to: g.b, M: g.M });
  const queue = [roots[main]];
  let maxErr = 0, size = 0;
  while (queue.length) {
    const i = queue.shift();
    for (const { to, M } of out[i]) if (!local[to]) { local[to] = mul(local[i], M); queue.push(to); }
  }
  for (const q of pieces) for (const [x, y] of q.pts) size = Math.max(size, Math.hypot(x, y));
  pieces.forEach((q, i) => {
    for (const { to, M } of out[i]) {
      const A = mul(local[i], M), B = local[to];
      for (const [x, y] of pieces[to].pts) maxErr = Math.max(maxErr, dist(apply(A, [x, y, 0]), apply(B, [x, y, 0])));
    }
  });
  const fin = local.map(A => mul(lay(polys[main].p), A));
  // hinge trees inside the polygons
  const order = polys.map((P, pi) => {
    const seen = new Set([roots[pi]]), list = [], q = [roots[pi]];
    while (q.length) {
      const i = q.shift();
      for (const n of pieces[i].nb) if (!seen.has(n.to)) { seen.add(n.to); list.push({ from: i, hinge: n }); q.push(n.to); }
    }
    return list;
  });
  const cen = roots.map(i => {
    const p = pieces[i].pts;
    return [p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length, 0];
  });
  const qs = roots.map((i, pi) => [quat(lay(polys[pi].p)), quat(fin[i])]);
  const poses = t => {
    const res = new Array(pieces.length);
    polys.forEach((P, pi) => {
      const i = roots[pi], L = lay(P.p), R = fromQuat(slerp(qs[pi][0], qs[pi][1], t));
      const a = apply(L, cen[pi]), b = apply(fin[i], cen[pi]), c = apply(R, cen[pi]);
      for (let q = 0; q < 3; q++) R[4 * q + 3] = a[q] + t * (b[q] - a[q]) - c[q];
      res[i] = R;
      for (const { from, hinge: n } of order[pi]) res[n.to] = mul(res[from], chordHinge(n, t));
    });
    return res;
  };
  return {
    pieces, polys, glue, fin, local, poses, maxErr, size, fits: maxErr <= 1e-6 * size, roots, main,
    isEdge: j => !!segEdge[j], foldOf: j => segFold[j],
  };
}

// 3x4 row-major affine maps
function mul(A, B) {
  const C = new Float64Array(12);
  for (let i = 0; i < 12; i += 4) for (let j = 0; j < 4; j++)
    C[i + j] = A[i] * B[j] + A[i + 1] * B[4 + j] + A[i + 2] * B[8 + j] + (j === 3 ? A[i + 3] : 0);
  return C;
}
export const apply = (A, [x, y, z]) => [0, 4, 8].map(i => A[i] * x + A[i + 1] * y + A[i + 2] * z + A[i + 3]);
export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const planar = ({ c, s, x, y }) => Float64Array.of(c, -s, 0, x, s, c, 0, y, 0, 0, 1, 0);
// rotation by a about the line through (p, 0) with unit direction (d, 0); the side to the right
// of d goes to -z
function hinge(p, d, a) {
  const c = Math.cos(a), s = Math.sin(a), [x, y] = d, o = 1 - c;
  const R = [c + x * x * o, x * y * o, y * s, x * y * o, c + y * y * o, -x * s, -y * s, x * s, c];
  const M = new Float64Array(12);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) M[4 * i + j] = R[3 * i + j];
    M[4 * i + 3] = (i < 2 ? p[i] : 0) - R[3 * i] * p[0] - R[3 * i + 1] * p[1];
  }
  return M;
}
function chordHinge({ u, v, fold }, t) {
  const dx = v.x - u.x, dy = v.y - u.y, l = Math.hypot(dx, dy);
  return hinge([u.x, u.y], [dx / l, dy / l], fold * t);
}
function quat(M) {
  const [a, b, c, , d, e, f, , g, h, i] = M, tr = a + e + i;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [s / 4, (h - f) / s, (c - g) / s, (d - b) / s]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [(h - f) / s, s / 4, (b + d) / s, (c + g) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(c - g) / s, (b + d) / s, s / 4, (f + h) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(d - b) / s, (c + g) / s, (f + h) / s, s / 4]; }
  return q;
}
function slerp(p, q, t) {
  let d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3];
  if (d < 0) { q = q.map(x => -x); d = -d; }
  let a = 1 - t, b = t;
  if (d < 0.9995) {
    const w = Math.acos(d), s = Math.sin(w);
    a = Math.sin((1 - t) * w) / s;
    b = Math.sin(t * w) / s;
  }
  const r = p.map((x, i) => a * x + b * q[i]), n = Math.hypot(...r);
  return r.map(x => x / n);
}
// the rotation of a unit quaternion
export function fromQuat([w, x, y, z]) {
  return Float64Array.of(1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0,
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0,
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0);
}

// How a solid is shaded, on the page and in figures: the colour of a face with unit normal n is
// multiplied by min(max, (ambient + diffuse * max(0, n . dir)) / full), dir being normalized.
export const LIGHT = { dir: [0.35, 0.5, 0.8], ambient: 0.58, diffuse: 0.42, full: 0.914, max: 1.06 };
