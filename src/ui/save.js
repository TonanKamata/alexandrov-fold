// Saving and loading.
import { certificateFile } from '../certify.js';
import * as X from '../export.js';
import * as M from '../model.js';
import { app, t, toast, ui } from './app.js';
import { cancelDrag, readDoc, setDoc } from './document.js';
import { $, el } from './dom.js';
import { fitView, fold3, v3 } from './folding.js';
import { fillPop } from './popup.js';
import { glueColor, glueName, tints } from './theme.js';

function download(data, name, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'alexandrov-' + name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function certificate() {
  const { mesh, result, proof: { out, q } } = app.run;
  const file = certificateFile(M.toJSON(app.doc), mesh, out, result.flat ? result : q, new Date().toISOString());
  return JSON.stringify(file, null, 1);
}
const TYPE = { PDF: 'application/pdf', SVG: 'image/svg+xml', STL: 'model/stl', OBJ: 'model/obj', FOLD: 'application/json' };
function png(f) {
  const s = 2400 / Math.max(f.w, f.h), c = el('canvas', { width: Math.round(f.w * s), height: Math.round(f.h * s) });
  X.toCanvas(f, c.getContext('2d'), s);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('png'))), 'image/png'));
}
const AMBER = '#b56c04';                           // edges that are not proved, on paper
const DATA = '<svg viewBox="0 0 24 24"><path d="M9 4c-5 0 0 8-5 8 5 0 0 8 5 8M15 4c5 0 0 8 5 8-5 0 0 8-5 8"/></svg>';
const ICON = {                                     // where there is no picture yet
  net: () => $('band').firstElementChild.outerHTML,
  solid: () => $('solid').outerHTML.replace('id="solid"', ''),
};
// A row of the popover: a picture, the name and a button for each format [text, off, make].
function row(p, key, name, picture, formats) {
  const pic = el('div', { className: 'thumb', ariaHidden: 'true' }), chips = el('div', { className: 'chips' });
  pic.innerHTML = picture || (ICON[key] || (() => DATA))();
  pic.classList.toggle('none', !picture);
  const save = async (type, make) => {
    try {
      const [data, file] = await make();
      download(data, file || `${name}.${type.toLowerCase()}`, TYPE[type] || 'application/json');
    } catch (e) { console.error(e); toast(t('noSave')); }
  };
  for (const [type, off, make] of formats)
    chips.append(el('button', { className: 'num', textContent: type, disabled: !!off, onclick: () => save(type, make) }));
  const ariaLabel = t('s_' + key), words = el('div', {}, el('div', { textContent: ariaLabel }), chips);
  p.append(el('div', { className: 'save', role: 'group', ariaLabel }, pic, words));
}
// The figure, or null where none can be made; the other rows do not need it.
function figure(make, note) {
  try {
    const f = make();
    return f ? Object.assign(f, { note }) : null;
  } catch (e) { console.error(e); return null; }
}
// What can be saved: one row for each thing, drawn as it will be saved, with the file formats.
export function fillSave(p) {
  const { doc, chk, run } = app, r = run && run.result && run.result.ok ? run.result : null;
  const proved = !!(r && run.confirmed);
  const note = X.noteText(doc.F.k, r ? proved : undefined), color = r && !proved ? AMBER : undefined;
  const d = fold3.make(), paper = tints(false), on = doc.polys.length > 0;
  const tint = new Map([...paper].map(([i, c]) => [i, X.hex(c)]));
  const net = figure(() => r && X.netFigure(doc, chk, r.edges, color), note);
  const style = { tint, color: i => glueColor(i, false), name: glueName };
  const gluing = figure(() => on && X.gluingFigure(doc, chk, style), note);
  const solid = figure(() => d && X.solidFigure(d, v3 ? v3.q : [0.87, -0.45, 0.2, -0.1], { tint: paper, color }), note);
  const svg = f => f && X.toSVG(f), page = f => [['PDF', !f, () => [X.toPDF(f)]], ['SVG', !f, () => [X.toSVG(f)]]];
  const mesh = () => X.solidMesh(doc.F, chk, d), flat = !d || r.flat;
  row(p, 'net', 'net', svg(net), [...page(net), ['FOLD', !d, () => [X.toFOLD(doc, chk, d, note)]]]);
  row(p, 'gluing', 'gluing', svg(gluing), page(gluing));
  row(p, 'solid', 'solid', svg(solid), [
    ...page(solid), ['PNG', !solid, async () => [await png(solid)]],
    ['STL', flat, () => [X.toSTL(mesh(), note)]], ['OBJ', flat, () => [X.toOBJ(mesh(), note)]],
  ]);
  row(p, 'data', 'fold', null, [
    ['JSON', !on, () => [JSON.stringify(M.toJSON(doc), null, 1)]],
    [t('certificate'), !proved, () => [certificate(), 'certificate.json']],
  ]);
}
function saveChanged() { if (app.pop && app.pop.fill === fillSave) fillPop(); }
const MAX_FILE = 2e7;                              // bytes
$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  try {
    if (f.size > MAX_FILE) throw new Error('too long');
    const d = readDoc(await f.text());
    cancelDrag();
    app.sel = app.edit = app.chain = app.cut = app.cutting = null;
    setDoc(d);
    fitView();
  } catch (e) { console.error(e); toast(e?.tooLarge ? t('tooLarge', e.tooLarge) : t('badFile')); }
  $('file').value = '';
};
Object.assign(ui, { saveChanged });
