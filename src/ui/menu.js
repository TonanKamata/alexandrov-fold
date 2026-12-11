// The menu, and the language of the page.
import { app, future, t, toast, ui } from './app.js';
import { sci } from './band.js';
import { aside, redo, setDoc, swapAside, undo } from './document.js';
import { $, el, store } from './dom.js';
import { fitView, fold3 } from './folding.js';
import { PROOF_LIMIT } from './live.js';
import { openPop } from './popup.js';
import { fillSave } from './save.js';
import { col } from './theme.js';
import { LICENSE_FILES } from '../licenses.js';

function infoLines() {
  const r = app.run && app.run.result;
  if (!r || !r.ok) return [];
  const n = new Map(), out = [r.flat ? t('flatResult', r) : t('result', r)], P = app.run.proof;
  if (!r.flat) {
    r.faceSizes.forEach(x => n.set(x, (n.get(x) || 0) + 1));
    out.push(t('faces', [...n]), t('margin', sci(r.margin)));
  }
  if (app.run.confirmed) out.push(r.flat ? t('flatExact') : t(app.run.replaced ? 'provedOther' : 'proved'));
  else out.push(t('proof_' + P.state, P.reason, PROOF_LIMIT / 60));
  if (fold3.data) out.push(t('mismatch', sci(fold3.data.maxErr)));
  return out;
}
$('more').onclick = () => openPop($('more'), p => {
  const item = (k, f, off, s = t(k)) => {
    const onclick = () => { ui.closePop(); f(); };
    p.append(el('button', { className: 'item', textContent: s, disabled: !!off, onclick }));
  };
  const bar = () => p.append(el('hr'));
  item('redo', redo, !future.length);
  item('fit', fitView, !app.doc.polys.length);
  item('kglue', () => { app.sel = null; setDoc({ ...app.doc, glues: [] }); }, !app.doc.glues.length);
  item('clear', () => {
    app.sel = app.chain = app.cut = null;
    setDoc({ ...app.doc, polys: [], glues: [] });
  }, !app.doc.polys.length);
  bar();
  item('save', () => openPop($('more'), fillSave), !app.doc.polys.length);
  item('load', () => $('file').click());
  if (aside()) item('beforeLink', () => {
    try { swapAside(); fitView(); } catch (e) { console.error(e); toast(t('badFile')); }
  });
  bar();
  item('', () => {
    app.lang = app.lang === 'ja' ? 'en' : 'ja';
    store.set('af-lang', app.lang);
    language();
  }, false, app.lang === 'ja' ? 'English' : '日本語');
  item('theme', () => {
    const x = col.dark ? 'light' : 'dark';
    store.set('af-theme', x);
    ui.theme(x);
  });
  item('licenses', showLicenses);
  const info = infoLines();
  if (info.length) {
    bar();
    info.forEach((s, i) => p.append(el('div', { className: 'info' }, i ? s : el('b', { textContent: s }))));
  }
});
// The license, the third-party notices and the license texts, as one plain text in a new tab.
// The single-file page carries them (tools/build.mjs); the development server serves the files.
async function licenseText() {
  const inside = document.getElementById('licenses');
  if (inside) return inside.textContent;
  const parts = [];
  for (const f of LICENSE_FILES) {
    const r = await fetch(f).catch(() => null);
    parts.push(`==> ${f} <==\n\n` + (r?.ok ? await r.text() : '(not found)\n'));
  }
  return parts.join('\n\n');
}
function showLicenses() {
  const w = window.open('', '_blank');
  licenseText().then(s => {
    const url = URL.createObjectURL(new Blob([s], { type: 'text/plain;charset=utf-8' }));
    if (w) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}
$('undo').onclick = undo;
export function language() {
  document.documentElement.lang = app.lang;
  document.title = t('title');
  for (const n of document.querySelectorAll('[data-l]')) {
    n.setAttribute('aria-label', t(n.dataset.l));
    if (n.tagName === 'BUTTON') n.title = t(n.dataset.l);
  }
  ui.show(); ui.draw();
}
