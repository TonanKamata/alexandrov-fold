// The whole computation for a checked gluing, as a generator whose states can be drawn live.
import { meshOf, flatRim, applyFlips, drain } from './surface.js';
import * as BI from './bi.js';

export const FLAT_TOL = 1e-7;                      // pi - theta below this: not an edge

// Traced edges of an exact mesh, remembered across flips.
export class Tracer {
  constructor() { this.memo = new Map(); }
  get(m, h) {
    const key = m.sc[h] + ',' + m.se[h] + ',' + m.F.key(m.vec[h]);
    let r = this.memo.get(key);
    if (!r) this.memo.set(key, (r = m.trace(h).pieces));
    return r;
  }
}
// The exact mesh follows the flips of the numeric one; only a step back starts from the base again.
class Follower {
  constructor(mesh) { this.base = mesh; this.m = mesh.clone(); this.log = []; }
  at(log) {
    let i = 0;
    while (i < log.length && i < this.log.length && log[i] === this.log[i]) i++;
    if (i < this.log.length) { this.m = this.base.clone(); i = 0; }
    applyFlips(this.m, log, i);
    this.log = log.slice();
    return this.m;
  }
}
const listEdges = (m, theta) => {
  const out = [];
  for (let h = 0; h < m.nh; h++) if (h < m.twin[h]) out.push({ h, theta: theta[h] });
  return out;
};

// Faces of the triangulation with the given true edges: the face of each triangle, the sizes.
export function faceInfo(m, edges) {
  const on = new Uint8Array(m.nh);
  for (const e of edges) on[e.h] = on[m.twin[e.h]] = 1;
  const face = new Int32Array(m.nh / 3).fill(-1), sizes = [];
  for (let t = 0; t < face.length; t++) if (face[t] < 0) {
    const id = sizes.push(0) - 1, q = [t];
    face[t] = id;
    while (q.length) {
      const u = q.pop();
      for (let s = 0; s < 3; s++) {
        const h = 3 * u + s, w = (m.twin[h] / 3) | 0;
        if (on[h]) sizes[id]++;
        else if (face[w] < 0) { face[w] = id; q.push(w); }
      }
    }
  }
  return { face, faceSizes: sizes.sort((a, b) => a - b), faces: sizes.length };
}

// The mesh may be given (from meshSteps, say); it is not changed.
// Yields {phase: 'mesh' | 'start' | 'flip' | 'step', mesh, edges: [{h, theta}], t, kappa};
// returns {ok, flat, edges: true edges with traces, mesh, V, E, faces, faceSizes, ...}.
export function* compute(F, chk, tracer = new Tracer(), mesh = meshOf(F, chk)) {
  const fol = new Follower(mesh);
  const flat = (M, al) => flatRim(fol.at(M.log), BI.theta(M, al));
  yield { phase: 'mesh', mesh, edges: listEdges(mesh, new Float64Array(mesh.nh)), t: 1 };
  const it = BI.solve(BI.fromMesh(mesh), flat);
  let last = null;
  for (;;) {
    const s = it.next();
    if (s.done) { last = s.value; break; }
    const v = s.value, m = fol.at(v.M.log);
    yield { phase: v.phase, mesh: m, edges: listEdges(m, BI.theta(v.M, v.al)), t: v.t, kappa: v.kappa, steps: v.steps };
  }
  const m = fol.at(last.M.log);
  if (!last.ok) return { ok: false, error: last.error, mesh: m, t: last.t, steps: last.steps };
  const th = BI.theta(last.M, last.geom.al), all = listEdges(m, th);
  let edges, margin = 0, gap = 0;
  if (last.flat) {
    const rim = new Set(last.flat);
    edges = all.filter(e => rim.has(e.h)).map(e => ({ h: e.h, theta: 0 }));
  } else {
    edges = all.filter(e => Math.PI - e.theta > FLAT_TOL);
    margin = Math.min(...edges.map(e => Math.PI - e.theta));
    gap = Math.max(0, ...all.filter(e => Math.PI - e.theta <= FLAT_TOL).map(e => Math.abs(Math.PI - e.theta)));
  }
  for (const e of edges) e.pieces = tracer.get(m, e.h);
  return {
    ok: true, flat: !!last.flat, mesh: m, edges, V: m.nv, E: edges.length, ...faceInfo(m, edges), margin, gap,
    steps: last.steps, flips: last.M.log.length, flipLog: last.M.log.slice(),
    kappaErr: last.flat ? 0 : Math.max(...last.geom.kappa.map(Math.abs)),
  };
}
export const computeAll = (F, chk) => drain(compute(F, chk));
