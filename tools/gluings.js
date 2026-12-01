// Sample gluings of the polygons of src/shape.js, for the tests and the comparison tools:
// perimeter halvings of single polygons, doubly covered polygons and prisms.
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';

export function docOf(F, shapes) {
  return { F, polys: shapes.map((s, i) => ({ id: 'P' + (i + 1), ...s, x: 0, y: 0 })), glues: [] };
}
// perimeter halvings of polygon P1 from the point at offset t of edge e
export function halving(doc, e, t) {
  const { F } = doc, { segs } = M.segments(doc);
  const i = segs.findIndex(s => s.p === 'P1' && s.e === e);
  const s = segs[i], n = segs.length;
  const rest = [];
  for (let j = 1; j < n; j++) rest.push(segs[(i + j) % n]);
  const first = { ...s, s: t, len: F.sub(s.len, t) }, last = { ...s, s: F.zero, len: t };
  const loop = F.sgnRe(t) > 0 ? [first, ...rest, last] : [first, ...rest];
  return { ...doc, glues: M.zipLoop(F, loop) };
}
export const L2 = (F, list) => S.fromTurns(F, list.map(([l, t]) => [typeof l === 'number' ? F.int(l) : l, t]));
export function* gluings() {
  const F2 = new Field(2), F3 = new Field(3), F4 = new Field(4), F5 = new Field(5), F6 = new Field(6);
  const shapes = [
    ['square', F2, S.regular(F2, 4, F2.one)],
    ['rect1x3', F2, L2(F2, [[3, 1], [1, 1], [3, 1], [1, 1]])],
    ['L', F2, L2(F2, [[2, 1], [1, 1], [1, -1], [1, 1], [1, 1], [2, 1]])],
    ['cross', F2, L2(F2, [[1, 1], [1, -1], [1, 1], [1, 1], [1, -1], [2, 1], [1, 1], [2, -1], [1, 1], [1, 1], [1, -1], [1, 1]])],
    ['tri', F3, S.regular(F3, 3, F3.one)],
    ['hex', F3, S.regular(F3, 6, F3.one)],
    ['para', F3, L2(F3, [[2, 1], [1, 2], [2, 1], [1, 2]])],
    ['oct', F4, S.regular(F4, 8, F4.one)],
    ['pent', F5, S.regular(F5, 5, F5.one)],
    ['dodecagon', F6, S.regular(F6, 12, F6.one)],
  ];
  for (const [nm, F, s] of shapes) {
    const doc = docOf(F, [s]);
    for (let e = 0; e < s.dirs.length; e++) for (const [p, q] of [[0, 1], [1, 2], [1, 3], [2, 7]]) {
      yield { F, name: `${nm} ${e} ${p}/${q}`, doc: halving(doc, e, F.mulQ(s.lens[e], p, q)) };
    }
  }
  // doubly covered polygons, prisms over regular polygons
  for (const [nm, F, s] of shapes) {
    const n = s.dirs.length, doc = docOf(F, [s, S.mirror(F, s)]);
    const g = s.dirs.map((_, e) => ({ a: { p: 'P1', e, s: F.zero }, b: { p: 'P2', e: n - 1 - e, s: F.zero }, len: s.lens[e] }));
    yield { F, name: 'double ' + nm, doc: { ...doc, glues: g } };
  }
  for (const [nm, F, n] of [['cube', F2, 4], ['prism6', F6, 6], ['prism12', F6, 12], ['prism5', new Field(10), 5]]) {
    const s = S.regular(F, n, F.one), m = S.mirror(F, s), q = S.regular(F, 4, F.one);
    const doc = docOf(F, [s, m, ...Array(n).fill(q)]), Z = F.zero, g = [];
    for (let e = 0; e < n; e++) {
      const P = 'P' + (3 + e), Pn = 'P' + (3 + ((e + 1) % n));
      g.push({ a: { p: 'P1', e, s: Z }, b: { p: P, e: 0, s: Z }, len: F.one });
      g.push({ a: { p: P, e: 2, s: Z }, b: { p: 'P2', e: n - 1 - e, s: Z }, len: F.one });
      g.push({ a: { p: P, e: 3, s: Z }, b: { p: Pn, e: 1, s: Z }, len: F.one });
    }
    yield { F, name: 'prism ' + nm, doc: { ...doc, glues: g } };
  }
}
