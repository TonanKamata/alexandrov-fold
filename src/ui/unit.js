// The unit of the angles, pi/k.
import { Field } from '../field.js';
import * as M from '../model.js';
import { app, t, toast, ui, view } from './app.js';
import { setDoc } from './document.js';
import { $, el } from './dom.js';
import { fold3 } from './folding.js';
import { centroid, piText, vertsF, zoomTo } from './geometry.js';
import { openPop } from './popup.js';

const COMMON = [2, 3, 4, 5, 6, 8, 10, 12];

export function kText(v) {
  const { k } = app.kreport, { F } = app.doc;
  if (v.type === 'angle') return t('kAngle', k, piText(v.units, F.k));
  return v.type === 'length' ? t('kLen', k, F.show(v.value)) : t('kSplit', k, F.show(v.s));
}
function setK(k2) {
  if (!(k2 >= 2 && k2 <= M.MAX_K) || k2 !== Math.floor(k2)) { toast(t('kMax')); return; }
  if (k2 === app.doc.F.k) { app.kreport = null; ui.refill(); ui.draw(); return; }
  if (!app.doc.polys.length) applyK({ F: new Field(k2), polys: [], glues: [] }, app.doc);
  else {
    const r = M.changeK(app.doc, k2);
    if (r.violations) {
      if (fold3.t > 0) fold3.reset();              // the places are marked on the board
      app.kreport = { ...r, k: k2 };
      ui.refill();
    } else applyK(r.doc, app.doc);
  }
  ui.draw();
}
function applyK(d, from) {                         // keep every polygon where it was, up to the turn to the new grid
  const polys = d.polys.map((P, i) => {
    const a = centroid(vertsF(from.F, from.polys[i])), v = centroid(vertsF(d.F, { ...P, x: 0, y: 0 }));
    return { id: P.id, dirs: P.dirs, lens: P.lens, x: a[0] - v[0], y: a[1] - v[1] };
  });
  if (fold3.t > 0) fold3.reset();
  setDoc({ ...d, polys });
}
function rescaleK() {
  if (!app.kreport) return;
  const { F } = app.doc, u = F.inv(app.doc.polys[0].lens[0]), f = F.re(u), m = a => F.mul(a, u);
  const polys = app.doc.polys.map(P => ({ ...P, lens: P.lens.map(m), x: P.x * f, y: P.y * f }));
  const glues = app.doc.glues.map(g => ({ a: { ...g.a, s: m(g.a.s) }, b: { ...g.b, s: m(g.b.s) }, len: m(g.len) }));
  const d = { ...app.doc, polys, glues }, r = M.changeK(d, app.kreport.k);
  if (r.violations) return;
  zoomTo(view.s / f);
  view.x *= f;
  view.y *= f;
  applyK(r.doc, d);
  ui.closePop();
  ui.draw();
}
$('chip').onclick = () => openPop($('chip'), p => {
  const k = app.doc.F.k, list = app.doc.polys.length ? [] : COMMON.slice();
  if (app.doc.polys.length) {
    for (let d = 2; d < k; d++) if (k % d === 0) list.push(d);
    list.push(k, ...COMMON.map(m => m * k).filter(x => x <= M.MAX_K));
  } else if (!list.includes(k)) list.push(k);
  const box = el('div', { className: 'nums' });
  for (const x of list) {
    const mark = x === k ? ' on' : app.kreport && app.kreport.k === x ? ' bad' : '';
    const attrs = { className: 'num' + mark, textContent: 'π/' + x, ariaPressed: String(x === k) };
    box.append(el('button', { ...attrs, onclick: () => setK(x) }));
  }
  const i = el('input', {
    type: 'text', inputMode: 'numeric', placeholder: 'k', ariaLabel: t('unit'), autocomplete: 'off', style: 'width:3.4em',
  });
  i.onkeydown = e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter') setK(+i.value.normalize('NFKC'));
    else if (e.key === 'Escape') ui.closePop();
  };
  box.append(i);
  p.append(box);
  if (app.kreport) {
    const style = 'margin-top:6px', says = t('kViol', app.kreport.k, app.kreport.violations.length);
    p.append(el('div', { className: 'info', style, textContent: says }));
    if (app.kreport.rescalable)
      p.append(el('button', { className: 'num wide', style, textContent: t('kScaleBtn'), onclick: rescaleK }));
  }
});
