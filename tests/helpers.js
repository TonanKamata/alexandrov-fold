import * as S from '../src/shape.js';
import * as M from '../src/model.js';

export function rng(seed) {                        // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// the parts that do not depend on how the surface is cut into polygons
export function invariants(d) {
  const c = M.check(d), { F } = d;
  return JSON.stringify({
    ok: c.ok, open: F.show(c.openLen), chi: c.comps.map(x => [x.chi, x.b]).sort(),
    cone: c.classes.filter(x => x.interior && x.units !== F.N).map(x => x.units).sort(),
    area: d.polys.reduce((a, P) => a + S.area(F, P), 0).toFixed(9), bad: c.violations.map(v => v.type).sort(),
  });
}
// the same polygon, starting at any edge
export function same(F, P, Q) {
  const key = X => X.dirs.map((d, i) => d + ':' + F.show(X.lens[i])), a = key(P), b = key(Q);
  return a.length === b.length && b.some((_, i) => a.every((x, j) => x === b[(i + j) % b.length]));
}
export { docOf, halving, L2, gluings } from '../tools/gluings.js';
