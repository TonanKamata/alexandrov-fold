// The buttons next to what is selected, and the field for the length of an edge.
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, baseCursor, c2, t, toast, ui } from './app.js';
import { addGlues, duplicate, join, mirror, removePoly, replacePoly, unglue } from './document.js';
import { $, el } from './dom.js';
import { placeOn } from './geometry.js';

// What the button would do is drawn while the pointer or the focus is on it.
function shown(id, key) {
  for (const [types, on] of [[['pointerenter', 'focus'], true], [['pointerleave', 'blur'], false]])
    for (const type of types) $(id).addEventListener(type, () => { app[key] = on; ui.draw(); });
}
$('mdup').onclick = duplicate;
$('mmir').onclick = mirror;
$('mdel').onclick = removePoly;
$('mcut').onclick = () => { app.cutting = app.sel.p; app.sel = null; c2.style.cursor = baseCursor(); ui.show(); ui.draw(); };
$('munglue').onclick = unglue;
$('mjoin').onclick = join;
shown('mjoin', 'joinShown');
$('rest').onclick = () => { if (ui.restOn()) addGlues(app.rest); };
shown('rest', 'restShown');

// A field at the edge; Enter or leaving it sets the length, Esc does not.
export function editLength(d) {
  if ($('elen')) $('elen').blur();
  const P = M.polyById(app.doc, app.sel.p), was = app.doc.F.show(P.lens[d.e]);
  const i = el('input', { id: 'elen', value: was, ariaLabel: t('len'), autocomplete: 'off', spellcheck: false });
  const end = () => { if (i.isConnected) { i.onblur = null; i.remove(); } };
  const ok = () => {
    end();
    if (i.value.trim() === was || M.polyById(app.doc, P.id) !== P) return;
    let v;
    try { v = app.doc.F.parse(i.value); } catch { toast(t('parse', i.value), d.at); return; }
    if (app.doc.F.eq(v, P.lens[d.e])) return;
    const { F } = app.doc, real = F.isReal(v) ? F.re(v) : 0;
    const s = real >= 1e-6 && real <= 1e6 ? S.setLength(F, P, d.e, v) : null;
    if (!s) toast(t('badLen'), d.at); else replacePoly(P, placeOn(s, app.floats.get(P.id)));
  };
  i.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.isComposing) return;
    if (ev.key === 'Enter') ok(); else if (ev.key === 'Escape') end();
  };
  i.onblur = ok;
  i.style.left = Math.max(56, Math.min(innerWidth - 56, d.at[0])) + 'px'; i.style.top = d.at[1] + 'px';
  $('marks').append(i);
  i.focus(); i.select();
}
window.addEventListener('resize', () => { if ($('elen')) $('elen').blur(); });
