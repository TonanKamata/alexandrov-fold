// The popover with shapes and examples to add.
import { CROSS, ELL, EXAMPLES, right } from '../examples.js';
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, t, ui, view } from './app.js';
import { addPoly, setDoc, showPoly } from './document.js';
import { $, el } from './dom.js';
import { fitView, fold3 } from './folding.js';
import { D, bbox, centroid, vertsF } from './geometry.js';
import { openPop } from './popup.js';
import { col, css, glueColor, hsl } from './theme.js';
import { setTool } from './tools.js';

const RECT = [[2, 1], [1, 1], [2, 1], [1, 1]];

let sizeText = '1';
function shapeItems() {
  const { F } = app.doc, out = [];
  let L;
  try { L = F.parse(sizeText); if (!F.isReal(L) || F.sgnRe(L) <= 0) L = F.one; } catch { L = F.one; }
  for (let n = 3; n <= 12; n++) if (F.N % n === 0) out.push([t('regular', n), S.regular(F, n, L)]);
  const sc = s => ({ dirs: s.dirs, lens: s.lens.map(l => F.mul(l, L)) });
  if (F.k % 2 === 0)
    for (const [name, steps] of [['rect', RECT], ['lshape', ELL], ['cross', CROSS]]) out.push([t(name), sc(right(F, steps))]);
  if (F.k > 2) {
    const half = [[F.one, 1], [F.one, F.k - 1]];
    out.push([t('para'), sc(S.fromTurns(F, [...half, ...half]))]);
  }
  return out;
}
// centre and radius
const round = w => { const z = centroid(w); return [z, Math.max(...w.map(p => D(p, z)))]; };
function placeShape(s) {
  const [c, R] = round(vertsF(app.doc.F, { ...s, x: 0, y: 0 }));
  // first free place on a spiral around the centre of the view
  let o = [view.x, view.y];
  const others = [...app.floats.values()].map(round);
  for (let i = 0; i < 400; i++) {
    const a = i * 0.7, r = 0.12 * R * i, q = [view.x + r * Math.cos(a), view.y + r * Math.sin(a) * 0.7];
    if (others.every(([z, b]) => D(z, q) > 0.92 * (R + b))) { o = q; break; }
  }
  if (app.tool) setTool('select');
  addPoly({ ...s, x: o[0] - c[0], y: o[1] - c[1] });
  showPoly(app.doc.polys[app.doc.polys.length - 1].id);
}
// a small picture of some polygons, the glued sides in colour
function picture(d, title, onclick) {
  const V = d.polys.map(P => vertsF(d.F, P)), { lo: [x0, y0], hi: [x1, y1] } = bbox(V.flat());
  const w = Math.max(x1 - x0, y1 - y0), o = [(x0 + x1 - w) / 2, (y0 + y1 + w) / 2];
  const q = p => [p[0] - o[0], o[1] - p[1]].map(x => ((x / w) * 40).toFixed(2)).join();
  const sides = d.polys.flatMap(P => P.lens.map(l => d.F.re(l)));
  const f = Math.min(1, (4 * sides.reduce((x, y) => x + y, 0)) / (w * sides.length));   // finer lines for short sides
  const fill = css(col.dark ? hsl(200, 0.24, 0.32) : hsl(200, 0.4, 0.8));
  const line = `stroke="${col.edge}" stroke-width="${(1.6 * f).toFixed(2)}"`;
  let s = V.map(v => `<polygon points="${v.map(q).join(' ')}" fill="${fill}" ${line}/>`).join('');
  if (d.glues.length) for (const x of M.segments(d).segs) if (x.glue >= 0) {
    const P = M.polyById(d, x.p), z = d.F.approx(x.pos), a = [z.re + P.x, z.im + P.y], l = d.F.re(x.len);
    const b = [a[0] + l * d.F.cos[x.dir], a[1] + l * d.F.sin[x.dir]];
    s += `<path d="M${q(a)}L${q(b)}" stroke="${glueColor(x.glue)}" stroke-width="${(2.6 * f).toFixed(2)}"/>`;
  }
  const b = el('button', { className: 'pic', title, ariaLabel: title, onclick });
  b.innerHTML = `<svg viewBox="-3 -3 46 46" aria-hidden="true">${s}</svg>`;
  return b;
}
function shapeGrid() {
  const g = el('div', { className: 'grid' });
  for (const [n, s] of shapeItems()) {
    const d = { F: app.doc.F, polys: [{ ...s, x: 0, y: 0 }], glues: [] };
    g.append(picture(d, n, () => {
      if (fold3.t > 0) fold3.reset();
      app.chain = app.cut = app.cutting = null;
      placeShape(s);
    }));
  }
  return g;
}
$('plus').onclick = () => openPop($('plus'), p => {
  const i = el('input', { value: sizeText, autocomplete: 'off', spellcheck: false });
  i.oninput = () => { sizeText = i.value; p.querySelector('.grid').replaceWith(shapeGrid()); };
  i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') ui.closePop(); };
  const ex = el('div', { className: 'grid' });
  for (const k of Object.keys(EXAMPLES)) ex.append(picture(EXAMPLES[k](), t(k), () => {
    ui.closePop();
    app.sel = app.edit = app.chain = app.cut = app.cutting = null;
    setDoc(EXAMPLES[k]());
    fitView();
  }));
  p.append(el('label', {}, t('size'), i), shapeGrid(), ex);
});
