// Example documents.
import { Field } from './field.js';
import * as S from './shape.js';
import * as M from './model.js';

export const CROSS = [[1, 1], [1, -1], [1, 1], [1, 1], [1, -1], [2, 1], [1, 1], [2, -1], [1, 1], [1, 1], [1, -1], [1, 1]];
export const ELL = [[2, 1], [1, 1], [1, -1], [1, 1], [1, 1], [2, 1]];
export const right = (F, list) => S.fromTurns(F, list.map(([l, t]) => [F.int(l), (t * F.k) / 2]));   // k even

const doc = (F, shapes) => ({ F, polys: shapes.map(([s, x, y], i) => ({ id: 'P' + (i + 1), ...s, x, y })), glues: [] });
// zip at the corners whose total angle is `units`, as long as there are any
function zipAt(d, units) {
  const { F } = d;
  for (let n = 0; n < 1000; n++) {
    const { segs } = M.segments(d), { cls, classes } = M.cornerClasses(F, segs);
    const A = segs.find(s => s.mate < 0 && classes[cls[M.nextFree(segs, s.id)]].units === units);
    if (!A) break;
    const B = segs[M.nextFree(segs, A.id)];
    if (A === B) break;
    d = { ...d, glues: [...d.glues, M.zipStep(F, A, B)] };
  }
  return d;
}
function halve(d, e, p, q) {                       // perimeter halving from a point of edge e
  const { F } = d, P = d.polys[0], { segs } = M.segments(d), n = segs.length, s = segs[e];
  const t = F.mulQ(P.lens[e], p, q), rest = [];
  for (let j = 1; j < n; j++) rest.push(segs[(e + j) % n]);
  const first = { ...s, s: t, len: F.sub(s.len, t) }, last = p ? [{ ...s, s: F.zero, len: t }] : [];
  return { ...d, glues: M.zipLoop(F, [first, ...rest, ...last]) };
}
// One polygon with sides of length 1: the turns (in pi/k) after each of them, and as parentheses which two
// are glued. Sides in a straight line become one edge, and gluings side by side one gluing.
function net(k, rot, turns, pairs) {
  const F = new Field(k), T = turns.split(' ').map(Number), n = T.length;
  const dirs = [], lens = [], at = [], open = [], glues = [];
  let d = rot, l = 0;
  for (let i = 0; i < n; i++) {
    at.push([dirs.length, l++]);
    if (T[i] || i === n - 1) { dirs.push(S.mod(d, F.N)); lens.push(F.int(l)); l = 0; }
    d += T[i];
  }
  for (let j = 0; j < n; j++) {
    if (pairs[j] === '(') { open.push(j); continue; }
    const i = open.pop(), q = glues[glues.length - 1], one = { i, j, len: 1 };
    const follows = q && q.i === i + 1 && q.j + q.len === j && at[i][0] === at[q.i][0] && at[j][0] === at[q.j][0];
    if (follows) Object.assign(q, { i, len: q.len + 1 });
    else glues.push(one);
  }
  const side = i => ({ p: 'P1', e: at[i][0], s: F.int(at[i][1]) });
  return { ...doc(F, [[{ dirs, lens }, 0, 0]]), glues: glues.map(g => ({ a: side(g.i), b: side(g.j), len: F.int(g.len) })) };
}
const CROSS_T = '1 -1 1 1 -1 0 1 1 0 -1 1 1 -1 1';
// a polyomino found by a random search that grows it on both boxes at once
const TWO_BOXES = '0 1 1 -1 -1 1 1 -1 0 -1 1 1 -1 0 1 0 -1 1 1 -1 1 0 1 -1 1 -1 0 1 -1 0 0 1';
export const EXAMPLES = {
  cross_cube() { const F = new Field(2); return zipAt(doc(F, [[right(F, CROSS), 0, 0]]), 3); },
  cross_oct: () => net(2, 0, CROSS_T, '(())()(((())))'),
  cross_pent: () => net(2, 0, CROSS_T, '()(((())(())))'),
  ell() { const F = new Field(2); return halve(doc(F, [[right(F, ELL), 0, 0]]), 0, 1, 4); },
  tetra() {
    const F = new Field(3), d = doc(F, [[S.regular(F, 3, F.int(2)), 0, 0]]);
    const { segs } = M.segments(d);
    return { ...d, glues: segs.map(s => M.foldPoint(F, s, F.one)) };
  },
  octa: () => net(3, 1, '-1 2 -1 2 1 -1 2 -1 2 1', '()()(()())'),
  icosa: () => net(3, 0, '2 -2 2 -2 2 -2 2 1 0 2 -2 2 -2 2 -2 2 -2 2 1 0 2 -2', '(()()()(((()()()()))))'),
  dodeca: () => net(5, 1, '-4 2 2 2 -4 2 2 2 -4 -1 2 -4 2 2 2 -4 2 2 2 -4 2 2 2 -4 2 2 2 -4 -1 2 -4 2 2 2 -4 2 2 2', '()((()((())()))())(()((()((())()))()))'),
  cubocta: () => net(6, 1, '-4 1 4 -4 3 3 1 -4 1 4 1 -4 4 -4 3 3 -4 4 1 3 -4 4', '()(()((())(()())()))()'),
  rhombi: () => net(6, 1, '0 0 3 3 -2 4 -5 3 3 -5 4 -5 0 0 3 1 4 -5 3 3 -5 4 -5 0 0 3 3 0 0 -5 4 -5 3 1 4 -5 3 3 0 0 -5 1 1 4 1 -5', '((((((()(()())))(()(()())))((()()))())((()))))'),
  snub: () => net(6, 0, '-5 -1 2 4 -5 1 3 3 -3 4 -1 -5 2 4 0 -5 1 -1 4 0 4 -1 -5 2 4 0 -5 1 -1 4 2 1 -5 4 2 -5 -1 2 4 -5 4 2 1 -5 4 2', '()((()(((((())(())))((())(())))(()(()))()))())'),
  soccer: () => net(15, 12, '-14 5 -5 5 -4 6 6 6 -4 5 -14 -4 5 -5 5 5 5 5 -5 5 -4 6 -4 -14 5 -5 5 -4 6 6 6 -4 5 -5 5 -14 -4 6 6 6 -14 -5 5 5 -5 5 5 5 5 -5 -14 6 6 6 -4 5 -5 5 -14 -4 6 6 6 -14 -5 5 5 5 5 -14 -4 5 5 5 5 -14 -4 6 6 6 -4 5 5 -4 -14 5 5 5 5 -5 -14 6 6 6 -4 -14 5 -5 5 -4 6 6 6 -4 5 -14 -4 5 -5 5 5 5 5 -5 5 -4 6 -4', '()((((((((())))((((((((())))))(((((()))(())))))(((())(((((()))(())))(())))(())))((((())(((())((())))))(((())))))))))))'),
  box5: () => net(2, 0, TWO_BOXES, '((((())()))(((((())())))))((()))'),
  box3: () => net(2, 0, TWO_BOXES, '(((())(((())))))()(()((((())))))'),
  sq() { const F = new Field(4); return halve(doc(F, [[S.regular(F, 4, F.int(2)), 0, 0]]), 0, 1, 3); },
  tri() { const F = new Field(3); return halve(doc(F, [[S.regular(F, 3, F.int(2)), 0, 0]]), 0, 1, 5); },
  prism() {
    const F = new Field(6), n = 6, hex = S.regular(F, n, F.one), sq = S.regular(F, 4, F.one), Z = F.zero, g = [];
    const d = doc(F, [[hex, 2.5, 1.8], [hex, 2.5, -3.53], ...Array.from({ length: n }, (_, i) => [sq, i, 0])]);
    for (let e = 0; e < n; e++) {
      const P = 'P' + (3 + e), Q = 'P' + (3 + ((e + 1) % n));
      g.push({ a: { p: 'P1', e, s: Z }, b: { p: P, e: 2, s: Z }, len: F.one });
      g.push({ a: { p: P, e: 0, s: Z }, b: { p: 'P2', e: (n + 3 - e) % n, s: Z }, len: F.one });
      g.push({ a: { p: P, e: 1, s: Z }, b: { p: Q, e: 3, s: Z }, len: F.one });
    }
    return { ...d, glues: g };
  },
  anti() {
    const F = new Field(3), T = S.regular(F, 3, F.one), U = S.rotate(F, T, 3), Z = F.zero, g = [];
    // strip of eight triangles: four around the top vertex, four around the bottom vertex
    const d = doc(F, [...[0, 1, 2, 3].map(i => [T, i * 1.15, 0]), ...[0, 1, 2, 3].map(i => [U, 1 + i * 1.15, -0.15])]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      g.push({ a: { p: 'P' + (1 + i), e: 1, s: Z }, b: { p: 'P' + (1 + j), e: 2, s: Z }, len: F.one });
      g.push({ a: { p: 'P' + (1 + i), e: 0, s: Z }, b: { p: 'P' + (5 + i), e: 0, s: Z }, len: F.one });
      g.push({ a: { p: 'P' + (5 + i), e: 2, s: Z }, b: { p: 'P' + (5 + j), e: 1, s: Z }, len: F.one });
    }
    return { ...d, glues: g };
  },
  dbl() {
    const F = new Field(5), s = S.regular(F, 5, F.one), m = S.mirror(F, s);
    const side = (p, e) => ({ p, e, s: F.zero });
    const glues = s.dirs.map((_, e) => ({ a: side('P1', e), b: side('P2', 4 - e), len: F.one }));
    return { ...doc(F, [[s, 0, 0], [m, 2.4, 0]]), glues };
  },
  twist() {                                        // two octagons, the corners of one at the middles of the other's sides
    const F = new Field(4), s = S.regular(F, 8, F.one), Z = F.zero, h = F.mulQ(F.one, 1, 2), glues = [];
    const add = (e, s1, e2, s2) => glues.push({ a: { p: 'P1', e, s: s1 }, b: { p: 'P2', e: e2, s: s2 }, len: h });
    for (let e = 0; e < 8; e++) { add(e, Z, (8 - e) % 8, Z); add(e, h, 7 - e, h); }
    return { ...doc(F, [[s, 0, 0], [s, 3, 0]]), glues };
  },
};
