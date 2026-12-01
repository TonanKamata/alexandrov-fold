// The ways to glue the rest of the boundary so that Alexandrov's conditions hold: every edge glued,
// angle sums at most 2 pi, one sphere.  Angles and lengths are exact and the search is complete.
//
// A state is a set of boundary loops.  A side runs from corner to corner (a point with angle pi is
// not a corner) and consists of free pieces {p, e, s, len} of edges.
//  - A corner v with more than pi cannot meet a flat point.  The side that leaves v is glued there
//    to the side that arrives at v (a fold) or at another corner w with angle(v) + angle(w) <= 2 pi.
//    These cases exclude each other and nothing else is possible.  Two flat points fill 2 pi, so
//    the two sides stay glued up to the end of the shorter one.
//  - Two loops of one component cannot be glued to each other (genus), so if there is only one
//    component, its loops are independent.  A loop without such a corner can be closed by perimeter
//    halving from any of its points: infinitely many ways.
//  - Several components and no such corner.  If every point is made of at most two boundary points,
//    loops are zipped up or glued as a whole to loops of the same length, in any position:
//    infinitely many ways.  Otherwise some point is made of three or more, at most one of them flat,
//    and two corners follow each other around it: these pairs are tried.
import { check } from './model.js';

// Generator (it yields now and then so that the work can be spread). Result: {inf, list}; list holds
// the gluings of at most `limit` different completions, inf means that there are infinitely many.
export function* completions(doc, limit = 2, chk = check(doc)) {
  const none = { inf: false, list: [] };
  if (!doc.polys.length || chk.violations.some(v => v.type === 'angle' || v.type === 'genus')) return none;
  return yield* new Search(doc.F, limit).solve(initial(doc.F, chk));
}

// The one completion as a list of gluings; null if there is none or more than one.
export function* onlyCompletion(doc, chk = check(doc)) {
  if (chk.ok) return null;
  const r = yield* completions(doc, 2, chk);
  if (r.inf || r.list.length !== 1) return null;
  const glues = canonical(doc.F, r.list[0]);
  return check({ ...doc, glues: [...doc.glues, ...glues] }).ok ? glues : null;
}

function initial(F, chk) {
  const st = { n: chk.comps.length, sides: [], corners: [] };
  const comp = new Map(chk.comps.flatMap((c, i) => c.polys.map(p => [p, i])));
  for (const loop of chk.loops) {
    const o = st.sides.length, n = loop.length;
    loop.forEach((id, i) => {
      const s = chk.segs[id];
      const pieces = [{ p: s.p, e: s.e, s: s.s, len: s.len }];
      st.sides.push({ len: s.len, pieces, s: o + i, e: o + (i + 1) % n, comp: comp.get(s.p) });
      st.corners.push({ u: chk.classes[chk.cls[id]].units, in: o + (i + n - 1) % n, out: o + i });
    });
  }
  flatten(F, st);
  return st;
}
const copy = st => ({ n: st.n, sides: st.sides.map(x => x && { ...x }), corners: st.corners.map(x => x && { ...x }) });

// Join the sides at corners with angle pi.
function flatten(F, st) {
  st.corners.forEach((c, i) => {
    if (!c || c.u !== F.k || c.in === c.out) return;
    const a = st.sides[c.in], b = st.sides[c.out];
    a.len = F.add(a.len, b.len); a.pieces = [...a.pieces, ...b.pieces]; a.e = b.e;
    st.corners[b.e].in = c.in;
    st.sides[c.out] = st.corners[i] = null;
  });
}
function cutPieces(F, pieces, at) {
  const a = [], b = [];
  for (const x of pieces) {
    const c = F.cmp(x.len, at);
    if (F.isZero(at)) b.push(x);
    else if (c <= 0) { a.push(x); at = F.sub(at, x.len); }
    else {
      a.push({ ...x, len: at }); b.push({ ...x, s: F.add(x.s, at), len: F.sub(x.len, at) });
      at = F.zero;
    }
  }
  return [a, b];
}
// Cut side i at distance `at` from its start; the new side is the second part.
function cut(F, st, i, at) {
  const x = st.sides[i], j = st.sides.length, c = st.corners.length, [a, b] = cutPieces(F, x.pieces, at);
  st.corners.push({ u: F.k, in: i, out: j });
  st.corners[x.e].in = j;
  st.sides.push({ ...x, len: F.sub(x.len, at), pieces: b, s: c });
  Object.assign(x, { len: at, pieces: a, e: c });
  return j;
}
// The corners c and d become one point: after d's side arrives nothing is left between them.
function meet(F, st, c, d) {
  const C = st.corners[c], D = st.corners[d];
  if (c === d) { st.corners[c] = null; return C.u <= F.N; }     // an interior point
  C.u += D.u; C.out = D.out;
  st.sides[C.out].s = c;
  st.corners[d] = null;
  return C.u <= F.N;
}
// Glue the side that leaves corner v to the side that arrives at corner w, from there on.
function glueAt(F, st0, v, w) {
  const st = copy(st0);
  let a = st.corners[v].out, b = st.corners[w].in;
  if (a === b) b = cut(F, st, a, F.mulQ(st.sides[a].len, 1, 2));
  else {
    const la = st.sides[a].len, lb = st.sides[b].len, c = F.cmp(la, lb);
    if (c > 0) cut(F, st, a, lb);
    if (c < 0) b = cut(F, st, b, F.sub(lb, la));
  }
  const A = st.sides[a], B = st.sides[b];
  if (A.comp !== B.comp) {
    const from = B.comp;
    st.sides.forEach(x => { if (x && x.comp === from) x.comp = A.comp; });
    st.n--;
  }
  if (!meet(F, st, A.s, B.e) || !meet(F, st, B.s, A.e)) return null;
  st.sides[a] = st.sides[b] = null;
  flatten(F, st);
  return { st, glues: pairUp(F, A.pieces, B.pieces) };
}
// The gluings of two sides of the same length, A from its start and B from its end.
function pairUp(F, A, B) {
  const a = A.map(x => ({ ...x })), b = B.map(x => ({ ...x })), out = [];
  while (a.length && b.length) {
    const x = a[0], y = b[b.length - 1], c = F.cmp(x.len, y.len), L = c <= 0 ? x.len : y.len;
    out.push({ a: { p: x.p, e: x.e, s: x.s }, b: { p: y.p, e: y.e, s: F.add(y.s, F.sub(y.len, L)) }, len: L });
    if (c <= 0) a.shift(); else { x.s = F.add(x.s, L); x.len = F.sub(x.len, L); }
    if (c >= 0) b.pop(); else y.len = F.sub(y.len, L);
  }
  return out;
}
function loopsOf(st) {
  const seen = new Set(), out = [];
  st.sides.forEach((x, i) => {
    if (!x || seen.has(i)) return;
    const l = [];
    for (let j = i; !seen.has(j); j = st.corners[st.sides[j].e].out) { seen.add(j); l.push(j); }
    out.push(l);
  });
  return out;
}
function part(st, loop) {                          // the state of one loop of the only component
  const n = loop.length;
  return {
    n: 1,
    sides: loop.map((i, j) => ({ ...st.sides[i], s: j, e: (j + 1) % n })),
    corners: loop.map((i, j) => ({ u: st.corners[st.sides[i].s].u, in: (j + n - 1) % n, out: j })),
  };
}

class Search {
  constructor(F, limit) { this.F = F; this.limit = limit; this.memo = new Map(); }
  *solve(st) {
    const loops = loopsOf(st);
    if (!loops.length) return { inf: false, list: st.n === 1 ? [[]] : [] };
    if (st.n > 1) return yield* this.several(st, loops);
    let res = { inf: false, list: [[]] };
    for (const l of loops.sort((x, y) => x.length - y.length)) {
      const r = yield* this.loop(part(st, l));
      if (!r.inf && !r.list.length) return r;
      res = { inf: res.inf || r.inf, list: res.list.flatMap(x => r.list.map(y => [...x, ...y])).slice(0, this.limit) };
    }
    return res;
  }
  *loop(st) {
    const { F } = this, name = q => `${q.p},${q.e},${F.key(q.s)},${F.key(q.len)}`;
    const text = st.sides.map(x => st.corners[x.s].u + ':' + x.pieces.map(name).join(';'));
    const i = text.indexOf(text.reduce((a, b) => (a < b ? a : b)));
    const key = [...text.slice(i), ...text.slice(0, i)].join('/');
    if (!this.memo.has(key)) {
      const o = yield* this.tight(st, [st.sides.map((_, j) => j)]);
      this.memo.set(key, o ? yield* this.branch(o) : { inf: true, list: [] });
    }
    return this.memo.get(key);
  }
  *several(st, loops) {
    if (new Set(loops.map(l => st.sides[l[0]].comp)).size < st.n) return { inf: false, list: [] };   // a closed part
    const o = yield* this.tight(st, loops);
    if (o) return yield* this.branch(o);
    if (yield* this.whole(st, loops)) return { inf: true, list: [] };
    const all = [];
    for (const v of this.corners(st, loops)) all.push(...this.options(st, v, loops).slice(1));
    return yield* this.branch(all);
  }
  *branch(options) {
    const res = { inf: false, list: [] }, keys = new Set();
    for (const o of options) {
      yield;
      const g = o();
      if (!g) continue;
      const r = yield* this.solve(g.st);
      if (r.inf) return { inf: true, list: [] };
      for (const x of r.list) {
        const y = [...g.glues, ...x], key = keyOf(this.F, y);
        if (!keys.has(key)) { keys.add(key); res.list.push(y); }
      }
      if (res.list.length >= this.limit) break;
    }
    return res;
  }
  // corners as {c: corner, loop, comp}
  corners(st, loops) {
    return loops.flatMap((l, loop) => l.map(i => ({ c: st.sides[i].s, loop, comp: st.sides[i].comp })));
  }
  // the fold at v (first) and the corners that can follow it
  options(st, v, loops) {
    const { F } = this, u = st.corners[v.c].u, ws = [v];
    if (u === F.k) return [];
    for (const w of this.corners(st, loops)) {
      const x = st.corners[w.c].u;
      if (w.c !== v.c && x !== F.k && u + x <= F.N && (w.loop === v.loop || w.comp !== v.comp)) ws.push(w);
    }
    return ws.map(w => () => glueAt(F, st, v.c, w.c));
  }
  // the cases at the corner with more than pi that has the fewest; null if there is no such corner
  *tight(st, loops) {
    let best = null;
    for (const v of this.corners(st, loops)) {
      if (st.corners[v.c].u <= this.F.k) continue;
      yield;
      const o = this.options(st, v, loops).map(f => f()).filter(Boolean);
      if (!best || o.length < best.length) best = o;
      if (best.length < 2) break;
    }
    return best && best.map(g => () => g);
  }
  // Can all components be connected by gluing whole loops of equal length?  The component of the first loop
  // grows; components with loops of the same lengths are interchangeable.
  *whole(st, loops) {
    if (loops.length < 2 * (st.n - 1)) return false;
    const { F } = this, parts = new Map(), seen = new Set();
    for (const l of loops) {
      const { comp } = st.sides[l[0]], len = F.key(l.reduce((a, i) => F.add(a, st.sides[i].len), F.zero));
      parts.set(comp, [...(parts.get(comp) || []), len]);
    }
    const without = (list, x) => { const i = list.indexOf(x); return [...list.slice(0, i), ...list.slice(i + 1)]; };
    function* grow(mine, rest) {                   // rest: the loops of each other component, as texts
      yield;
      if (!rest.length) return true;
      const key = [mine.join(' '), ...rest].join('|');
      if (seen.has(key) || mine.length + rest.join(' ').split(' ').length < 2 * rest.length) return false;
      seen.add(key);
      for (const other of new Set(rest)) {
        const theirs = other.split(' ');
        for (const len of new Set(theirs)) if (mine.includes(len)) {
          if (yield* grow([...without(mine, len), ...without(theirs, len)].sort(), without(rest, other))) return true;
        }
      }
      return false;
    }
    const [first, ...rest] = [...parts.values()].map(l => l.sort());
    return yield* grow(first, rest.map(l => l.join(' ')).sort());
  }
}

// The same identification always gives the same list: maximal intervals in a fixed order.
export function canonical(F, glues) {
  const order = (x, y) => (x.p !== y.p ? (x.p < y.p ? -1 : 1) : x.e - y.e || F.cmp(x.s, y.s)), out = [];
  const list = glues.map(g => (order(g.a, g.b) <= 0 ? g : { a: g.b, b: g.a, len: g.len })).sort((g, h) => order(g.a, h.a));
  for (const g of list) {
    const h = out[out.length - 1];
    if (h && h.a.p === g.a.p && h.a.e === g.a.e && h.b.p === g.b.p && h.b.e === g.b.e
      && F.eq(F.add(h.a.s, h.len), g.a.s) && F.eq(F.add(g.b.s, g.len), h.b.s)) {
      h.len = F.add(h.len, g.len); h.b = g.b;
    } else out.push({ ...g });
  }
  return out;
}
const keyOf = (F, glues) => canonical(F, glues)
  .map(({ a, b, len }) => [a.p, a.e, F.key(a.s), b.p, b.e, F.key(b.s), F.key(len)].join(',')).join(';');
