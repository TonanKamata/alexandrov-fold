// The picture of the board.
import * as M from '../model.js';
import { app, c2, cutOn, g2, may, toolRow, ui, view } from './app.js';
import { FONT, dot, fill, glow, line, outline, path, preview, stroke, strokeScr, text } from './canvas.js';
import { drawChain } from './chain.js';
import { drawCut } from './cutting.js';
import { flyShape, joined } from './document.js';
import { $ } from './dom.js';
import { fold3 } from './folding.js';
import { D, bbox, lerp, nodePt, piText, segPts, toScr, vertsF } from './geometry.js';
import {
  FLY, arcOf, cornerAt, corners, dragGlue, kreportPts, moved, pills, rotHandle, teach, vertexOut, zipGlue,
} from './handles.js';
import { snapFold } from './pick.js';
import { col, css, edgeCol, glueColor, glueName } from './theme.js';
import { drawEdit } from './vertices.js';

const hovers = kind => app.hover && app.hover.kind === kind;

function draw() {
  const dpr = Math.min(2.5, window.devicePixelRatio || 1), W = c2.clientWidth, H = c2.clientHeight;
  if (c2.width !== Math.round(W * dpr) || c2.height !== Math.round(H * dpr)) {
    c2.width = Math.round(W * dpr);
    c2.height = Math.round(H * dpr);
  }
  g2.setTransform(dpr, 0, 0, dpr, 0, 0);
  g2.clearRect(0, 0, W, H);
  g2.lineCap = g2.lineJoin = 'round';
  for (const P of app.doc.polys) {
    if (app.fly && app.fly.id === P.id) continue;
    const v = app.drag && app.drag.Q && app.drag.Q.id === P.id ? vertsF(app.doc.F, app.drag.Q) : app.floats.get(P.id);
    path(v);
    fill(css(app.tint.get(P.id)));
    if ((app.sel && app.sel.p === P.id) || app.edit === P.id) outline();
  }
  drawFly();
  if (app.chk) { drawEdges(); drawSegs(); drawViolations(); if (may('glue')) drawCorners(); }
  drawHover();
  drawSelection();
  drawEdit();
  if (app.chain) drawChain();
  if (cutOn()) drawCut();
  if (app.stroke) { path(app.stroke, false); stroke(col.accent, 3); }
  placeMarks();
  const blank = !app.doc.polys.length && !app.chain && !app.stroke;
  $('hint').style.display = blank && may('free') ? 'block' : 'none';
}
function drawFly() {
  if (!app.fly) return;
  [app.fly.fixed, flyShape(Math.min(1, (performance.now() - app.fly.t0) / FLY))].forEach((v, i) => {
    path(v);
    fill(css(app.fly.colors[i]));
    stroke(col.edge, 3.2);
  });
}
function drawSegs() {
  for (const s of app.chk.segs) {
    if (moved(s.p)) continue;
    const [a, b] = segPts(s);
    if (s.glue < 0) { line(a, b, col.edge, 3.2); continue; }
    const on = app.sel && (app.sel.all ? app.sel.all.includes(s.glue) : app.sel.g === s.glue);
    const c = glueColor(s.glue), bad = app.genusSegs.has(s.id);
    line(a, b, bad ? col.warn : c, on ? 8 : bad ? 6.5 : 4.4);
    const m = lerp(a, b, 0.5), l = D(a, b), dir = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-dir[1], dir[0]];
    if (l * view.s > 24) text(glueName(s.glue), m, c, n[0] * 13, -n[1] * 13);
    if (l * view.s > 34) {                         // arrow: both sides point the same way on the surface
      const u = s.side === 0 ? 1 : -1, h = 5.5 / view.s;
      const at = (x, y) => [0, 1].map(i => m[i] + h * (x * u * dir[i] + y * n[i]));
      for (const z of [1, -1]) line(at(0.6, 0), at(-0.6, z), c, 2.2);
    }
  }
}
function drawEdges() {
  if (!app.run) return;
  const c = edgeCol(), { result, proof, state } = app.run;
  const put = (pieces, alpha, w, dash) => {
    for (const q of pieces) {
      if (moved(q.p)) continue;
      if (q.along < 0) { line(nodePt(q.from), nodePt(q.to), c, w, alpha, dash); continue; }
      // both copies, around the colour of the gluing
      for (const i of [q.along, app.chk.segs[q.along].mate]) line(...segPts(app.chk.segs[i]), c, w + 6, alpha, dash);
    }
  };
  if (result && result.ok) {                       // dashed: they stay unproved
    const open = !app.run.confirmed && !['wait', 'run'].includes(proof.state);
    for (const e of result.edges) put(e.pieces, 1, 2.2, open ? [7, 5] : []);
    return;
  }
  if (!state) return;
  for (const e of state.edges) {
    const f = Math.max(0, Math.PI - e.theta);
    const a = state.phase === 'mesh' ? 0.35 : Math.min(1, 0.06 + 0.94 * Math.sqrt(f / 1.4));
    put(app.run.tracer.get(state.mesh, e.h), a, 1 + 2 * a);
  }
}
function drawViolations() {
  for (const v of app.chk.violations) if (v.type === 'angle') for (const i of v.corners) {
    const [a] = segPts(app.chk.segs[i]), n = vertexOut(i);
    dot(a, 6.5, col.warn, col.bg);
    text(piText(v.units, app.doc.F.k), a, col.warn, n[0] * 24, n[1] * 18);
  }
  if (app.kreport)
    for (const v of app.kreport.violations) {
      const p = kreportPts(v);
      if (p.length === 1) glow(() => dot(p[0], 6, col.warn)); else glow(() => line(...p, col.warn, 5));
    }
}
function drawCorners() {
  const wave = teach() ? 1 + 0.35 * Math.sin(performance.now() / 260) : 1;
  for (const c of corners()) {
    if (moved(app.chk.segs[c.B].p)) continue;
    const on = hovers('corner') && app.hover.c.B === c.B, q = cornerAt(c.B), r = q.r * (on ? 1.35 : wave);
    dot(q.p, r, on ? col.accent : col.panel, col.accent, Math.min(2.2, 0.45 * q.r));
  }
}
function drawArc(g) {
  const a = arcOf(g);
  if (!a) return;
  const [p, c, q] = [a.p, a.c, a.q].map(toScr);
  g2.setLineDash([2, 6]);
  g2.beginPath();
  g2.moveTo(...p);
  g2.quadraticCurveTo(...c, ...q);
  stroke(glueColor(g), 2.4);
  g2.setLineDash([]);
  for (const z of [a.p, a.q]) dot(z, 4.5, glueColor(g), col.bg);
}
function drawHover() {
  const J = app.joinShown && joined();
  if (J) {                                         // where the other polygon would go
    path(vertsF(app.doc.F, J.moved));
    fill(css(app.tint.get(J.moved.id)), 0.75);
    path(vertsF(app.doc.F, M.polyById(J.doc, J.id)));
    stroke(col.accent, 3);
  }
  if (app.restShown && ui.restOn()) app.rest.forEach((g, i) => preview(g, glueColor(app.doc.glues.length + i)));
  if (app.sel && app.sel.g !== undefined) drawArc(app.sel.g);
  if (app.drag && app.drag.kind === 'free' && app.drag.on) {
    if (app.drag.over !== undefined) preview(dragGlue(app.drag));
    else line(...segPts(app.chk.segs[app.drag.seg]), col.accent, 6, 0.5);
    line(app.drag.p0, app.drag.p, col.accent, 2, 0.9, [5, 5]);
    dot(app.drag.p0, 4, col.accent); dot(app.drag.p, 4, col.accent);
  }
  if (!app.hover || (app.drag && app.drag.on)) return;
  if (hovers('glued') && !(app.sel && app.sel.g === app.hover.g)) drawArc(app.hover.g);
  if (hovers('corner')) preview(zipGlue(app.hover.c));
  if (hovers('free')) {
    const s = app.chk.segs[app.hover.seg];
    preview(M.foldPoint(app.doc.F, s, snapFold(s, app.hover.u)));
    dot(lerp(...segPts(s), app.hover.su), 5, col.accent, col.bg);
  }
  if (app.hover.cls !== undefined)
    for (const i of app.chk.classes[app.hover.cls].corners) dot(segPts(app.chk.segs[i])[0], 5.5, null, col.accent);
}
function drawSelection() {
  if (!app.sel || !app.sel.p) return;
  const P = M.polyById(app.doc, app.sel.p), { c, h } = rotHandle(P);
  if (app.drag && app.drag.Q) { path(vertsF(app.doc.F, app.drag.Q)); stroke(col.accent, 3); }
  if (!(app.drag && app.drag.on && app.drag.kind !== 'rot')) {
    line(c, h, col.accent, 1.5, 0.5, [2, 4]);
    dot(h, 11, col.panel, col.accent);
    const [x, y] = toScr(h);
    g2.beginPath();
    g2.arc(x, y, 4.6, -0.6, 4.2);
    stroke(col.accent, 2);
    strokeScr([[x + 5.6, y - 6], [x + 4, y - 2.4], [x + 0.4, y - 3.6]], col.accent, 2);
  }
  if (app.drag && app.drag.on && app.drag.kind !== 'pill') return;
  for (const q of pills()) {
    const on = [app.hover, app.drag].some(h => h && h.kind === 'pill' && h.e === q.e);
    const box = [q.x - q.w / 2, q.y - q.h / 2, q.w, q.h];
    g2.beginPath();
    if (g2.roundRect) g2.roundRect(...box, 11); else g2.rect(...box);
    fill(col.panel);
    stroke(on ? col.accent : col.sub, on ? 2 : 1);
    g2.font = FONT; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillStyle = on ? col.accent : col.ink;
    g2.fillText(q.s, q.x, q.y + 0.5);
    if (on) for (const z of [1, -1]) {             // it can be pulled along the normal
      const k = z * (q.r + 6), x = q.x + k * q.n[0], y = q.y + k * q.n[1], a = q.n[0] * 4 * z, b = q.n[1] * 4 * z;
      strokeScr([[x - a - b, y - b + a], [x, y], [x - a + b, y - b - a]], col.accent, 2);
    }
  }
}
function placeMarks() {
  const free = fold3.t === 0 && !app.drag && !app.pinch && !app.chain && !app.cut && !app.stroke;
  const P = free && app.sel && app.sel.p, g = free && app.sel && app.sel.g !== undefined;
  for (const n of ['mdup', 'mmir', 'mdel']) $(n).style.display = P ? 'grid' : 'none';
  const C = P && !app.tool;
  $('mcut').style.display = C ? 'grid' : 'none';
  const J = g && joined();
  $('munglue').style.display = g ? 'grid' : 'none';
  $('mjoin').style.display = J ? 'grid' : 'none';
  if (!J) app.joinShown = false;
  const W = c2.clientWidth, H = c2.clientHeight, clamp = (x, m) => Math.max(m, Math.min(W - m, x));
  const put = (e, x, y) => {
    e.style.left = clamp(x, 24) + 'px';
    e.style.top = Math.max(84, Math.min(H - 88 - toolRow(), y)) + 'px';
  };
  if (P) {
    const { lo, hi } = bbox(app.floats.get(app.sel.p).map(toScr)), shown = ['mdup', 'mmir', ...(C ? ['mcut'] : []), 'mdel'];
    const m = 21 * (shown.length - 1), x = clamp((lo[0] + hi[0]) / 2, 28 + m);
    shown.forEach((n, i) => put($(n), x - m + 42 * i, hi[1] + 62));
  }
  if (g) {
    const a = arcOf(app.sel.g);
    if (a) {
      const [x, y] = toScr(a.top), m = J ? 21 : 0, X = clamp(x, 24 + m);
      put($('mjoin'), X - m, y);
      put($('munglue'), X + m, y);
    }
  }
}
Object.assign(ui, { draw() { draw(); ui.wake(); }, placeMarks });
