// Keys.
import { TOOLS, app, baseCursor, c2, t, toast, ui } from './app.js';
import { closeChain, finishChain } from './chain.js';
import { dropDrag, redo, removePoly, turn, undo, unglue } from './document.js';
import { $ } from './dom.js';
import { fitView, fold3 } from './folding.js';
import { zoomAt } from './geometry.js';
import { openPop } from './popup.js';
import { fillSave } from './save.js';
import { setTool } from './tools.js';

const HELD = ['Shift', 'Control', 'Meta', 'Alt', ' '];
// The key by its place where the letters are not Latin ones.
const keyOf = e => (e.key.length === 1 && e.key > '~' && /^Key[A-Z]$/.test(e.code) ? e.code[3] : e.key).toLowerCase();
const on = (e, q) => !!e.target.matches && e.target.matches(q);

document.addEventListener('keydown', e => {
  if (e.isComposing || on(e, 'input, select, textarea')) return;
  const k = keyOf(e), ctrl = e.metaKey || e.ctrlKey;
  if ((app.drag || app.stroke) && !HELD.includes(e.key)) {        // a key during a drag only ends it
    if (!ctrl || 'zys'.includes(k)) e.preventDefault();
    dropDrag();
    c2.style.cursor = baseCursor();
    return;
  }
  if (ctrl && (k === 'z' || k === 'y')) {
    e.preventDefault();
    if (e.shiftKey || k === 'y') redo(); else undo();
    return;
  }
  if (ctrl && k === 's') {
    e.preventDefault();
    ui.closePop();
    if (app.doc.polys.length) openPop($('more'), fillSave);
    return;
  }
  if (ctrl || e.altKey) return;
  const tool = app.tool && fold3.t === 0 && Object.keys(TOOLS).find(x => TOOLS[x] === k);
  if (k === ' ' && !on(e, 'button, [role=slider]')) { e.preventDefault(); app.space = true; c2.style.cursor = 'grab'; }
  else if (k === 'escape') {
    if (app.pop) ui.closePop();
    else if (app.chain || app.cut) { app.chain = app.cut = null; ui.show(); ui.draw(); }
    else if (app.cutting) {
      app.sel = { p: app.cutting };
      app.cutting = null;
      c2.style.cursor = baseCursor();
      ui.show();
      ui.draw();
    }
    else if (fold3.t > 0) fold3.go(0);
    else { app.sel = app.edit = null; app.kreport = null; ui.draw(); }
  }
  else if (tool) setTool(tool);
  else if (k === '0') fitView();
  else if (k === '+' || k === '=' || k === '-') {
    zoomAt([c2.clientWidth / 2, c2.clientHeight / 2], k === '-' ? 1 / 1.2 : 1.2);
    ui.draw();
  }
  else if ((k === '[' || k === ']') && app.sel && app.sel.p && !e.repeat) turn(k === '[' ? 1 : -1);
  else if (k === 'enter' && app.chain && app.chain.dirs.length >= 2) {
    const c = closeChain();
    if (c) finishChain(c); else toast(t('noClose'));
  }
  else if (k === 'backspace' || k === 'delete') {
    e.preventDefault();
    if (app.chain || app.cut) undo();
    else if (app.sel && app.sel.g !== undefined) unglue();
    else if (app.sel && app.sel.p) removePoly();
  }
});
document.addEventListener('keyup', e => { if (e.key === ' ') { app.space = false; c2.style.cursor = baseCursor(); } });
// No keyup and no pointerup reach a page that is not in front.
function away() {
  app.space = false;
  dropDrag();
  c2.style.cursor = baseCursor();
}
window.addEventListener('blur', away);
document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
