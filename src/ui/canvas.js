// Drawing on the board: lines, dots, texts in world coordinates.
import * as M from '../model.js';
import { app, g2, view } from './app.js';
import { along, toScr } from './geometry.js';
import { col } from './theme.js';

export function path(v, close = true) {
  g2.beginPath();
  v.forEach((p, i) => { const [x, y] = toScr(p); if (i) g2.lineTo(x, y); else g2.moveTo(x, y); });
  if (close) g2.closePath();
}
export function fill(color, alpha = 1) { g2.globalAlpha = alpha; g2.fillStyle = color; g2.fill(); g2.globalAlpha = 1; }
export function stroke(color, w) { g2.strokeStyle = color; g2.lineWidth = w; g2.stroke(); }
export function line(a, b, color, w, alpha = 1, dash = []) {
  g2.globalAlpha = alpha; g2.setLineDash(dash);
  path([a, b], false);
  stroke(color, w);
  g2.globalAlpha = 1; g2.setLineDash([]);
}
export function dot(p, r, inner, outer, w = 2) {
  const [x, y] = toScr(p);
  g2.beginPath();
  g2.arc(x, y, r, 0, 7);
  if (inner) fill(inner);
  if (outer) stroke(outer, w);
}
// the directions that the next edge can take from the point p
export function fan(p, dirs) {
  for (const d of dirs) line(p, along(p, d, 60 / view.s), col.sub, 1, 0.5);
}
export const FONT = '600 13px system-ui, -apple-system, sans-serif';
export function text(s, p, color, dx = 0, dy = 0) {
  const [x, y] = toScr(p);
  g2.font = FONT; g2.textAlign = 'center'; g2.textBaseline = 'middle';
  g2.strokeStyle = col.bg; g2.lineWidth = 4;
  g2.globalAlpha = 0.85;
  g2.strokeText(s, x + dx, y + dy);
  g2.globalAlpha = 1;
  g2.fillStyle = color;
  g2.fillText(s, x + dx, y + dy);
}
// a broken line in pixels
export function strokeScr(pts, color, w) {
  g2.beginPath();
  pts.forEach((p, i) => (i ? g2.lineTo(...p) : g2.moveTo(...p)));
  stroke(color, w);
}
export function outline() {                        // around the current path: this polygon is selected
  g2.globalAlpha = 0.35;
  stroke(col.accent, 11);
  g2.globalAlpha = 1;
}
export function glow(f) { g2.save(); g2.shadowColor = col.warn; g2.shadowBlur = 16; f(); f(); g2.restore(); }
// ends of the interval o of an edge (a side of a gluing)
const ivPts = (o, len) => {
  const a = app.floats.get(o.p)[o.e], d = M.polyById(app.doc, o.p).dirs[o.e], s = app.doc.F.re(o.s);
  return [s, s + app.doc.F.re(len)].map(x => along(a, d, x));
};
export const preview = (g, c = col.accent) => { if (g) for (const o of [g.a, g.b]) line(...ivPts(o, g.len), c, 7, 0.75); };
