// Folding in place: the solid over the board.
import { apply, buildFold } from '../fold.js';
import { app, c2, toolRow, ui, view } from './app.js';
import { $, still } from './dom.js';
import { bbox, smooth } from './geometry.js';
import { View3D } from './gl.js';
import { col, edgeCol, rgb } from './theme.js';

export const v3 = (() => {                         // null without WebGL
  try {
    const v = new View3D($('c3'));
    v.width = 1.7;
    v.pad = [40, 170];
    v.onlost = () => { fold3.back(); ui.show(); };
    v.onrestored = () => ui.show();
    return v;
  } catch (e) { console.error(e); return null; }
})();
export const fold3 = {
  data: null, t: 0, anim: null, err: null,
  reset() {
    this.data = this.err = null;
    if (v3) v3.resetView();
    this.back();
  },
  back() { this.t = 0; this.anim = null; this.ui(); },   // to the board
  ready() { return !!(v3 && !v3.lost && app.run && app.run.result && app.run.result.ok && !this.err); },
  make() {
    if (this.data || this.err || !(app.run && app.run.result && app.run.result.ok)) return this.data;
    try {
      const at = new Map(app.doc.polys.map(P => [P.id, { x: P.x, y: P.y }]));
      const d = buildFold(app.doc.F, app.chk, app.run.result.edges, at);
      if (d.fits) this.data = d; else this.err = 'fit';
    } catch (e) { console.error(e); this.err = 'crash'; }
    if (this.err) ui.show();
    return this.data;
  },
  build() {
    if (this.t > 0 || !this.ready()) return;
    if (!this.make()) ui.reason();
    else {
      app.sel = app.edit = app.chain = app.cut = app.cutting = app.hover = null;
      ui.closePop(); ui.draw();
    }
  },
  go(to = (this.anim ? this.anim.to : this.t) > 0.5 ? 0 : 1) {
    this.build();
    if (!this.data) return;
    if (still.matches) this.set(to); else { this.anim = { from: this.t, to, t0: 0 }; ui.wake(); }
  },
  set(x) {
    this.build();
    if (!this.data) return;
    this.anim = null;
    this.t = Math.max(0, Math.min(1, x));
    this.ui();
    this.draw();
  },
  ui() {
    const on = this.t > 0, knob = $('knob');
    $('c3').style.visibility = on ? 'visible' : 'hidden';
    c2.style.opacity = on ? Math.max(0, 1 - 6 * this.t) : 1;
    c2.style.pointerEvents = on ? 'none' : 'auto';
    knob.style.left = 100 * this.t + '%';
    $('band').setAttribute('aria-valuenow', Math.round(100 * this.t));
    $('rest').style.display = ui.restOn() ? 'grid' : 'none';
    ui.toolUi();
    if (on) ui.placeMarks();
  },
  tick(now) {
    if (!this.anim) return;
    if (!this.anim.t0) this.anim.t0 = now;
    const u = Math.min(1, (now - this.anim.t0) / (2800 * Math.max(0.3, Math.abs(this.anim.to - this.anim.from))));
    this.t = this.anim.from + (this.anim.to - this.anim.from) * smooth(u);
    if (u >= 1) this.anim = null;
    this.ui(); this.draw();
    if (this.t === 0) ui.draw();
  },
  draw() {
    if (!v3 || !this.data || this.t === 0) return;
    const d = this.data, x = this.t, A = d.poses(x);
    // the two layers of a doubly covered polygon are drawn slightly apart
    if (app.run.result.flat) for (const Q of A) for (const i of [0, 1, 2]) Q[4 * i + 3] += 0.004 * d.size * x * Q[4 * i + 2];
    const tris = [], lines = [], seen = [], cr = rgb(edgeCol()), ed = rgb(col.edge);
    d.pieces.forEach((q, i) => {
      const pts = q.pts.map(([a, b]) => apply(A[i], [a, b, 0])), c = app.tint.get(q.p);
      tris.push({ pts, idx: q.tris, n: [A[i][2], A[i][6], A[i][10]], color: c });
      q.ring.forEach((u, j) => {
        const w = q.ring[(j + 1) % q.ring.length], nu = q.nodes[u], crease = nu.next !== q.nodes[w] || d.isEdge(nu.seg);
        const color = crease ? cr : ed.map((v, z) => v * 0.45 + c[z] * 0.55);
        lines.push({ a: pts[j], b: pts[(j + 1) % pts.length], color });
      });
      seen.push(...pts);
    });
    v3.center = [0, 1, 2].map(i => (Math.min(...seen.map(p => p[i])) + Math.max(...seen.map(p => p[i]))) / 2);
    v3.radius = Math.max(1e-3, ...seen.map(p => Math.hypot(...p.map((z, i) => z - v3.center[i]))));
    v3.flat = { x: view.x, y: view.y, s: view.s };
    v3.u = smooth(Math.min(1, 2 * x));
    v3.back = rgb(col.back);
    v3.set(tris, lines);
    v3.draw();
  },
};
export function fitView() {
  const all = [...app.floats.values()].flat(), W = c2.clientWidth, H = c2.clientHeight;
  if (all.length) {
    const { lo, hi } = bbox(all), [w, h] = [0, 1].map(i => Math.max(hi[i] - lo[i], 0.1));
    view.s = Math.max(4, Math.min(150, (W - 64) / w, (H - 190 - toolRow()) / h));
    view.x = (lo[0] + hi[0]) / 2;
    view.y = (lo[1] + hi[1]) / 2 - (8 + toolRow() / 2) / view.s;
  } else Object.assign(view, { s: 70, x: 0, y: 0 });
  if (fold3.t > 0 && v3) { v3.resetView(); fold3.draw(); }
  ui.draw();
}
