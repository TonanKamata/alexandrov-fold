// The document: polygons and gluings, and Alexandrov's conditions checked exactly.
//   doc = {F, polys: [{id, dirs, lens, x, y}], glues: [{a: {p, e, s}, b: {p, e, s}, len}]}
// p is a polygon id. A gluing identifies the interval [s, s+len] of edge e of p with an interval
// of another edge by the orientation-reversing isometry: a.s + t <-> b.s + len - t.
import { Field, gcd } from './field.js';
import { angles, area, invalid, mergeChain, mod, splitEdge as splitShape, vertices } from './shape.js';

export const polyById = (doc, id) => doc.polys.find(p => p.id === id);

// Cut the edges at the ends of the glued intervals. Every segment is glued entirely or free.
export function segments(doc) {
  const { F } = doc, segs = [], byPoly = new Map(), glueSeg = doc.glues.map(() => [-1, -1]);
  for (const P of doc.polys) {
    const v = vertices(F, P), ang = angles(F, P), list = [];
    const n = P.dirs.length;
    for (let e = 0; e < n; e++) {
      const iv = [];
      doc.glues.forEach((g, gi) => ['a', 'b'].forEach((sd, si) => {
        if (g[sd].p === P.id && g[sd].e === e) iv.push({ s: g[sd].s, len: g.len, gi, si });
      }));
      iv.sort((x, y) => F.cmp(x.s, y.s));
      let at = F.zero;
      const push = (s, len, gi, si) => {
        const id = segs.length;
        segs.push({
          id, p: P.id, e, s, len, glue: gi, side: si, mate: -1, dir: P.dirs[e],
          pos: F.isZero(s) ? v[e] : F.add(v[e], F.mul(s, F.zeta(P.dirs[e]))),
          units: F.isZero(s) ? ang[e] : F.k,
        });
        list.push(id);
        if (gi >= 0) glueSeg[gi][si] = id;
      };
      for (const x of iv) {
        const c = F.cmp(x.s, at);
        if (c < 0) throw new Error('overlapping gluings');
        if (c > 0) push(at, F.sub(x.s, at), -1, 0);
        push(x.s, x.len, x.gi, x.si);
        at = F.add(x.s, x.len);
      }
      const c = F.cmp(P.lens[e], at);
      if (c < 0) throw new Error('gluing beyond the end of an edge');
      if (c > 0) push(at, F.sub(P.lens[e], at), -1, 0);
    }
    list.forEach((id, i) => {
      segs[id].next = list[(i + 1) % list.length];
      segs[id].prev = list[(i + list.length - 1) % list.length];
    });
    byPoly.set(P.id, list);
  }
  glueSeg.forEach(([x, y]) => { if (x >= 0 && y >= 0) { segs[x].mate = y; segs[y].mate = x; } });
  return { segs, byPoly };
}
// rotation exponent of the chart change across segment i: a vector v in the chart of i's polygon
// becomes v * zeta^crossExp in the chart of its mate's polygon
export const crossExp = (F, segs, i) => mod(segs[segs[i].mate].dir + F.k - segs[i].dir, F.N);

export function nextFree(segs, i) {
  let j = segs[i].next;
  while (segs[j].mate >= 0) j = segs[segs[j].mate].next;
  return j;
}
export function boundaryLoops(segs) {
  const seen = new Set(), loops = [];
  for (const s of segs) {
    if (s.mate >= 0 || seen.has(s.id)) continue;
    const loop = [];
    for (let i = s.id; !seen.has(i); i = nextFree(segs, i)) { seen.add(i); loop.push(i); }
    loops.push(loop);
  }
  return loops;
}
// Classes of segment starts under the gluing: {corners: [seg ids], units, interior}
export function cornerClasses(F, segs) {
  const cls = new Array(segs.length).fill(-1), out = [];
  const step = i => (segs[i].mate >= 0 ? segs[segs[i].mate].next : -1);   // clockwise around the vertex
  const isStep = new Array(segs.length).fill(false);
  segs.forEach((s, i) => { const j = step(i); if (j >= 0) isStep[j] = true; });
  const walk = (i0, interior) => {
    const c = [];
    for (let i = i0; i >= 0 && cls[i] < 0; i = step(i)) { cls[i] = out.length; c.push(i); }
    out.push({ corners: c, units: c.reduce((a, i) => a + segs[i].units, 0), interior });
  };
  segs.forEach((s, i) => { if (!isStep[i]) walk(i, false); });
  segs.forEach((s, i) => { if (cls[i] < 0) walk(i, true); });
  return { cls, classes: out };
}

export function check(doc) {
  const { F } = doc, { segs, byPoly } = segments(doc);
  const loops = boundaryLoops(segs), { cls, classes } = cornerClasses(F, segs);
  const violations = [];
  // connectivity
  const comp = new Map();
  for (const P of doc.polys) {
    if (comp.has(P.id)) continue;
    const c = new Set(comp.values()).size, st = [P.id];
    comp.set(P.id, c);
    while (st.length) for (const i of byPoly.get(st.pop())) {
      const m = segs[i].mate;
      if (m >= 0 && !comp.has(segs[m].p)) { comp.set(segs[m].p, c); st.push(segs[m].p); }
    }
  }
  const nComp = new Set(comp.values()).size;
  const open = segs.filter(s => s.mate < 0);
  let openLen = F.zero;
  for (const s of open) openLen = F.add(openLen, s.len);
  if (open.length) violations.push({ type: 'open', segs: open.map(s => s.id), length: openLen, loops: loops.length });
  for (const c of classes) if (c.units > F.N) violations.push({ type: 'angle', corners: c.corners, units: c.units });
  if (nComp > 1) violations.push({ type: 'disconnected', count: nComp });
  // Euler characteristic of each component: V - E + F with boundary edges counted once
  const comps = Array.from({ length: nComp }, () => ({ V: 0, E: 0, F: 0, b: 0, polys: [] }));
  for (const P of doc.polys) { const c = comps[comp.get(P.id)]; c.F++; c.polys.push(P.id); }
  for (const c of classes) comps[comp.get(segs[c.corners[0]].p)].V++;
  for (const s of segs) if (s.mate < 0 || s.mate > s.id) comps[comp.get(s.p)].E++;
  for (const l of loops) comps[comp.get(segs[l[0]].p)].b++;
  for (const c of comps) {
    c.chi = c.V - c.E + c.F;
    c.genus = (2 - c.b - c.chi) / 2;
    if (c.genus > 0) violations.push({ type: 'genus', genus: c.genus, polys: c.polys });
  }
  const curv = classes.filter(c => c.interior).reduce((a, c) => a + F.N - c.units, 0);
  const ok = doc.polys.length > 0 && violations.length === 0;
  return { ok, violations, segs, byPoly, loops, cls, classes, comps, curv, openLen };
}

// Gluings that raise the genus when the gluings are added one by one in their order.
export function genusGlues(doc) {
  const total = glues => check({ ...doc, glues }).comps.reduce((a, c) => a + c.genus, 0), kept = [], bad = [];
  doc.glues.forEach((g, i) => { if (total([...kept, g]) > 0) bad.push(i); else kept.push(g); });
  return bad;
}

// Join the two polygons of gluing `gi` into one: the smaller one moves rigidly so that the glued
// sides coincide. Glued sides that then also coincide at the ends of the common part are joined as
// well; the other gluings stay, so the surface does not change. null if the gluing is inside one
// polygon or the result is not a simple polygon (a hole, an overlap, unglued sides that meet).
// Result: {doc, id, moved: {id, dirs, lens, x, y}, turn}; the joined polygon has the id of the one
// that stays, `moved` is the other one at its new place, rotated by `turn` units.
export function joinPolys(doc, gi) {
  const { F } = doc, G = doc.glues[gi];
  if (!G || G.a.p === G.b.p) return null;
  const { segs, byPoly } = segments(doc);
  const [A, B] = [polyById(doc, G.a.p), polyById(doc, G.b.p)];
  const [P, Q] = area(F, B) > area(F, A) * (1 + 1e-9) ? [B, A] : [A, B], stays = P.id, goes = Q.id;
  const i = byPoly.get(stays).find(j => segs[j].glue === gi), m = segs[i].mate, r = crossExp(F, segs, m);
  // the start of m goes to the end of i
  const from = segs[m].pos, to = F.add(segs[i].pos, F.mul(segs[i].len, F.zeta(segs[i].dir)));
  const place = z => F.add(to, F.mul(F.sub(z, from), F.zeta(r)));
  const dir = j => (segs[j].p === goes ? mod(segs[j].dir + r, F.N) : segs[j].dir);
  // the boundary of the union: segments in order, with the interior angle at the start of each
  let w = [];
  for (let j = segs[i].next; j !== i; j = segs[j].next) w.push(j);
  for (let j = segs[m].next; j !== m; j = segs[j].next) w.push(j);
  const ang = new Map(w.map(j => [j, segs[j].units]));
  for (const [x, y] of [[i, m], [m, i]]) ang.set(segs[x].next, ang.get(segs[x].next) + segs[y].units);
  for (let j = 0, n = 0; w.length > 4 && n < w.length; n++) {
    const l = w.length, x = w[j], y = w[(j + 1) % l], z = w[(j + 2) % l];
    if (segs[x].mate === y && ang.get(y) === F.N) {
      ang.set(z, ang.get(z) + ang.get(x));
      w = w.filter(q => q !== x && q !== y);
      j = (w.indexOf(z) + w.length - 1) % w.length; n = -1;
    } else j = (j + 1) % l;
  }
  if (w.some(j => ang.get(j) >= F.N)) return null;
  // a vertex stays if it was one in its polygon, or if there is an angle where the two meet
  const starts = w.map((y, j) => {
    const x = w[(j + w.length - 1) % w.length];
    return segs[x].next === y ? segs[x].e !== segs[y].e || F.isZero(segs[y].s) : ang.get(y) !== F.k;
  });
  const j0 = starts.indexOf(true);
  if (j0 < 0) return null;
  const dirs = [], lens = [], at = new Map();      // segment -> its place on the new boundary
  for (let n = 0; n < w.length; n++) {
    const j = (j0 + n) % w.length, s = segs[w[j]];
    if (starts[j]) { dirs.push(dir(s.id)); lens.push(F.zero); }
    const e = dirs.length - 1;
    at.set(s.id, { p: stays, e, s: lens[e] });
    lens[e] = F.add(lens[e], s.len);
  }
  if (invalid(F, { dirs, lens })) return null;
  const spot = j => {
    const z = F.approx(segs[j].p === goes ? place(segs[j].pos) : segs[j].pos);
    return { x: P.x + z.re, y: P.y + z.im };
  };
  const o = F.approx(place(F.zero));
  const glues = [];
  doc.glues.forEach((g, h) => {
    const [x, y] = ['a', 'b'].map((sd, si) => segs.find(s => s.glue === h && s.side === si).id);
    const gone = x => (segs[x].p === stays || segs[x].p === goes) && !at.has(x);
    if (!gone(x) && !gone(y)) glues.push({ ...g, a: at.get(x) || g.a, b: at.get(y) || g.b });
  });
  const joined = { id: stays, dirs, lens, ...spot(w[j0]) };
  return {
    doc: { ...doc, polys: doc.polys.filter(p => p !== Q).map(p => (p === P ? joined : p)), glues },
    id: stays,
    turn: r,
    moved: { id: goes, dirs: Q.dirs.map(d => mod(d + r, F.N)), lens: Q.lens, x: P.x + o.re, y: P.y + o.im },
  };
}

// ---- gluing operations: pieces are {p, e, s, len} ----
const shorter = (F, a, b) => (F.cmp(a, b) <= 0 ? a : b);
// Glue the free pieces A and B over the shorter of the two lengths: the end of A if `endA` (its start
// otherwise) and the end of B if `endB`.
export function glueSegments(F, A, B, endA, endB = !endA) {
  const L = shorter(F, A.len, B.len);
  const at = (S, end) => ({ p: S.p, e: S.e, s: end ? F.add(S.s, F.sub(S.len, L)) : S.s });
  return { a: at(A, endA), b: at(B, endB), len: L };
}
export const zipStep = (F, A, B) => glueSegments(F, A, B, true);   // A ends where B starts
// Zip the boundary loop closed, starting at the start of its first piece (perimeter halving).
// maxSteps limits the number of gluings.
export function zipLoop(F, pieces, maxSteps = Infinity) {
  const q = pieces.map(x => ({ p: x.p, e: x.e, s: x.s, len: x.len })), out = [];
  while (q.length && out.length < maxSteps) {
    const B = q[0], A = q[q.length - 1];
    if (A === B) {                                 // a single piece left: fold it in half
      const h = F.mulQ(A.len, 1, 2);
      out.push({ a: { p: A.p, e: A.e, s: F.add(A.s, h) }, b: { p: A.p, e: A.e, s: A.s }, len: h });
      break;
    }
    const g = zipStep(F, A, B), c = F.cmp(A.len, B.len);
    out.push(g);
    if (c <= 0) q.pop(); else A.len = F.sub(A.len, g.len);
    if (c >= 0) q.shift(); else { B.s = F.add(B.s, g.len); B.len = F.sub(B.len, g.len); }
  }
  return out;
}
export function foldPoint(F, S, t) {              // fold the free piece S around its point at offset t
  const L = shorter(F, F.sub(t, S.s), F.sub(F.add(S.s, S.len), t));
  if (F.sgnRe(L) <= 0) return null;
  return { a: { p: S.p, e: S.e, s: F.sub(t, L) }, b: { p: S.p, e: S.e, s: t }, len: L };
}
// The gluings without an end on one of the edges in `changed`, a set of "polyId:edge".
export function dropGlues(doc, changed) {
  return doc.glues.filter(g => !changed.has(g.a.p + ':' + g.a.e) && !changed.has(g.b.p + ':' + g.b.e));
}

// Split the gluings that have the place c of edge e of polygon id inside.
function cutGlues(F, glues, id, e, c) {
  const list = [];
  for (const g of glues) {
    const o = [g.a, g.b].find(x => x.p === id && x.e === e && F.cmp(x.s, c) < 0 && F.cmp(F.add(x.s, g.len), c) > 0);
    if (!o) { list.push(g); continue; }
    const m = o === g.a ? g.b : g.a, u = F.sub(c, o.s), r = F.sub(g.len, u);
    list.push({ a: { ...o }, b: { ...m, s: F.add(m.s, r) }, len: u }, { a: { ...o, s: c }, b: { ...m }, len: r });
  }
  return list;
}
// Cut polygon id along the path {dirs, lens} from the boundary point A to the boundary point B
// (A, B = {e, s}; s = 0 for a vertex). The two parts are glued along the path, so the surface is
// the same; these gluings are the last of the result. The larger part keeps the id, the other one
// gets newId. null if the path is not inside the polygon.
export function cutPoly(doc, id, A, B, path, newId) {
  const { F } = doc, P = polyById(doc, id), n = P.dirs.length, v = vertices(F, P);
  if (A.e === B.e && F.eq(A.s, B.s)) return null;
  const arc = (A, B) => {                          // the boundary from A to B, as [edge, from, to]
    const c = F.cmp(B.s, A.s);
    if (A.e === B.e && c > 0) return [[A.e, A.s, B.s]];
    const r = [[A.e, A.s, P.lens[A.e]]];
    for (let e = (A.e + 1) % n; e !== B.e; e = (e + 1) % n) r.push([e, F.zero, P.lens[e]]);
    if (!F.isZero(B.s)) r.push([B.e, F.zero, B.s]);
    return r;
  };
  const way = mergeChain(F, path), m = way.dirs.length, pos = O => F.add(v[O.e], F.mul(O.s, F.zeta(P.dirs[O.e])));
  const part = (O, arc, dirs, lens) => {
    const z = F.approx(pos(O));
    return {
      arc,
      dirs: [...arc.map(([e]) => P.dirs[e]), ...dirs],
      lens: [...arc.map(([, a, b]) => F.sub(b, a)), ...lens],
      x: P.x + z.re, y: P.y + z.im,
    };
  };
  const parts = [
    part(A, arc(A, B), way.dirs.map(d => mod(d + F.k, F.N)).reverse(), way.lens.slice().reverse()),
    part(B, arc(B, A), way.dirs, way.lens),
  ];
  // Both parts simple and counterclockwise: then the path is inside and meets the boundary only at its ends.
  if (parts.some(q => invalid(F, q))) return null;
  const keep = area(F, parts[1]) > area(F, parts[0]) * (1 + 1e-9) ? 1 : 0;
  parts[keep].id = id; parts[1 - keep].id = newId;
  const at = o => {
    if (o.p !== id) return o;
    for (const q of parts) {
      const e = q.arc.findIndex(([f, a, b]) => f === o.e && F.cmp(a, o.s) <= 0 && F.cmp(o.s, b) < 0);
      if (e >= 0) return { p: q.id, e, s: F.sub(o.s, q.arc[e][1]) };
    }
  };
  const glues = cutGlues(F, cutGlues(F, doc.glues, id, A.e, A.s), id, B.e, B.s).map(g => ({ ...g, a: at(g.a), b: at(g.b) }));
  const [a, b] = parts, first = glues.length;
  way.lens.forEach((len, i) => glues.push({
    a: { p: a.id, e: a.arc.length + m - 1 - i, s: F.zero },
    b: { p: b.id, e: b.arc.length + i, s: F.zero },
    len,
  }));
  const bare = ({ arc: _, ...q }) => q;
  return {
    doc: { ...doc, polys: doc.polys.flatMap(p => (p === P ? [bare(parts[keep]), bare(parts[1 - keep])] : [p])), glues },
    parts: [a.id, b.id], first,                    // the part to the right of the path, the part to the left
  };
}
// A vertex in the middle of edge e of polygon id; the gluings stay, cut at the new vertex.
export function splitEdge(doc, id, e) {
  const { F } = doc, P = polyById(doc, id), c = F.mulQ(P.lens[e], 1, 2), glues = cutGlues(F, doc.glues, id, e, c);
  const at = o => {
    if (o.p !== id || o.e < e || (o.e === e && F.cmp(o.s, c) < 0)) return o;
    return { ...o, e: o.e + 1, s: o.e > e ? o.s : F.sub(o.s, c) };
  };
  return {
    ...doc,
    polys: doc.polys.map(p => (p === P ? { ...P, ...splitShape(F, P, e) } : p)),
    glues: glues.map(g => ({ ...g, a: at(g.a), b: at(g.b) })),
  };
}
// Polygon P replaced by Q; map[j] = [edge, offset] of the old edge j in Q, or null if it is gone.
export function reshape(doc, P, Q, map) {
  const { F } = doc, at = o => (o.p !== P.id ? o : map[o.e] && { ...o, e: map[o.e][0], s: F.add(o.s, map[o.e][1]) });
  const glues = doc.glues.map(g => ({ ...g, a: at(g.a), b: at(g.b) })).filter(g => g.a && g.b);
  return { ...doc, polys: doc.polys.map(p => (p === P ? Q : p)), glues };
}

// ---- change of k ----
// The same polygons and gluings with k2 in place of k, {doc}; or what does not fit, {violations, rescalable}:
// the corners whose angles are not multiples of pi/k2, and the lengths of edges and the ends of gluings that
// are not in the field of k2. `rescalable`: it would fit with another unit of length.
export function changeK(doc, k2) {
  const { F } = doc, { k } = F;
  if (k2 === k) return { doc };
  // a number in both fields Q(zeta_2k) and Q(zeta_2k2) is in Q(zeta_2g)
  const g = gcd(k, k2), H = new Field(k2), D = g === k ? F : g === k2 ? H : new Field(g);
  const common = a => (D === F ? a : F.restrictTo(D, a));
  const convert = a => { const c = common(a); return c && (D === H ? c : D.embedInto(H, c)); };
  const up = k2 / g, r = k / g, L = k * up;        // pi/k is `up` times pi/L, pi/k2 is r times pi/L
  const viol = [], all = [];
  const polys = doc.polys.map(P => {
    angles(F, P).forEach((u, i) => { if ((u * up) % r) viol.push({ type: 'angle', p: P.id, v: i, units: u }); });
    const lens = P.lens.map((l, e) => {
      const h = convert(l);
      all.push(l);
      if (!h) viol.push({ type: 'length', p: P.id, e, value: l });
      return h;
    });
    const shift = mod(P.dirs[0] * up, r);          // turn the polygon so that edge 0 is on the new grid
    return { ...P, dirs: P.dirs.map(d => mod(d * up - shift, 2 * L) / r), lens, rot: (-shift * Math.PI) / L };
  });
  const glues = doc.glues.map((g, gi) => {
    const point = (o, t) => {
      const h = convert(t);
      if (!F.isZero(t)) all.push(t);
      if (!h) viol.push({ type: 'split', p: o.p, e: o.e, s: t, g: gi });
      return h;
    };
    const side = o => ({ ...o, s: point(o, o.s) }), a = side(g.a), b = side(g.b), len = convert(g.len);
    all.push(g.len);
    if (!len && a.s) point(g.a, F.add(g.a.s, g.len));
    return { a, b, len };
  });
  if (!viol.length) return { doc: { ...doc, F: H, polys, glues } };
  let rescalable = !viol.some(v => v.type === 'angle');
  if (rescalable) {
    const inv = F.inv(all[0]);
    rescalable = all.every(a => common(F.mul(a, inv)));
  }
  return { violations: viol, rescalable };
}

// ---- JSON ----
export function toJSON(doc) {
  const { F } = doc;
  return {
    format: 'alexandrov-fold', version: 1, k: F.k,
    polygons: doc.polys.map(P => ({ id: P.id, dirs: P.dirs, lengths: P.lens.map(l => F.show(l)), x: P.x, y: P.y })),
    gluings: doc.glues.map(g => ({
      a: [g.a.p, g.a.e, F.show(g.a.s)], b: [g.b.p, g.b.e, F.show(g.b.s)], length: F.show(g.len),
    })),
  };
}
// The document of a file. Throws if it is not one that the page could have written: the rest of the program
// relies on simple counterclockwise polygons, on gluings inside the edges that do not overlap, and on sane numbers.
export const MAX_K = 60;
const HUGE = 1e9;
// At most this many edges of polygons and this many gluings (the examples have some hundred): more
// would only make the page hang. The error carries the limit in tooLarge, for the message.
export const MAX_EDGES = 10000;
export function fromJSON(o) {
  const need = (c, what) => { if (!c) throw new Error('not a valid file: ' + what); };
  const index = (x, n) => Number.isInteger(x) && x >= 0 && x < n;
  need(o && o.format === 'alexandrov-fold' && o.version === 1, 'format');
  need(Number.isInteger(o.k) && o.k >= 2 && o.k <= MAX_K, 'k');
  need(Array.isArray(o.polygons) && Array.isArray(o.gluings), 'lists');
  const count = o.polygons.reduce((n, p) => n + (Array.isArray(p?.dirs) ? p.dirs.length : 0), 0);
  if (count > MAX_EDGES || o.gluings.length > MAX_EDGES)
    throw Object.assign(new Error(`not a valid file: more than ${MAX_EDGES} edges or gluings`), { tooLarge: MAX_EDGES });
  const F = new Field(o.k);
  const num = (t, what) => {
    need(typeof t === 'string', what);
    const x = F.parse(t);
    need(F.isReal(x), what);
    return x;
  };
  const polys = o.polygons.map(p => {
    need(p && typeof p.id === 'string' && /^\w{1,20}$/.test(p.id), 'polygon');
    need(Array.isArray(p.dirs) && Array.isArray(p.lengths) && p.dirs.length === p.lengths.length, 'edges');
    need(p.dirs.every(d => index(d, F.N)), 'directions');
    need([p.x, p.y].every(x => Number.isFinite(x) && Math.abs(x) <= HUGE), 'position');
    const lens = p.lengths.map(t => num(t, 'length'));
    need(lens.every(l => F.re(l) > 1 / HUGE && F.re(l) < HUGE), 'length');
    const P = { id: p.id, dirs: p.dirs.slice(), lens, x: p.x, y: p.y }, bad = invalid(F, P);
    need(!bad, 'polygon: ' + bad);
    return P;
  });
  const edges = new Map(polys.map(P => [P.id, P.dirs.length]));
  need(edges.size === polys.length, 'polygon names');
  const side = g => {
    need(Array.isArray(g) && edges.has(g[0]) && index(g[1], edges.get(g[0])), 'gluing');
    return { p: g[0], e: g[1], s: num(g[2], 'gluing') };
  };
  const glues = o.gluings.map(g => {
    need(g, 'gluing');
    const x = { a: side(g.a), b: side(g.b), len: num(g.length, 'gluing') };
    need(F.sgnRe(x.len) > 0, 'gluing');
    return x;
  });
  const doc = { F, polys, glues };
  segments(doc);                                   // throws if gluings overlap or leave their edges
  return doc;
}
