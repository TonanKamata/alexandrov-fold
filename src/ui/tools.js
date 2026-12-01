// The row of tools.
import { TOOLS, app, baseCursor, c2, drawing, may, ui } from './app.js';
import { cancelDrag } from './document.js';
import { $, store } from './dom.js';
import { fold3 } from './folding.js';

function toolUi() {
  $('mode').classList.toggle('on', !!app.tool);
  $('mode').setAttribute('aria-pressed', !!app.tool);
  $('mode').disabled = fold3.t > 0;
  $('tools').style.display = app.tool && fold3.t === 0 ? 'flex' : 'none';
  for (const b of $('tools').children) {
    b.classList.toggle('on', b.dataset.tool === app.tool);
    b.setAttribute('aria-pressed', b.dataset.tool === app.tool);
  }
}
export function setTool(x) {
  cancelDrag();
  const id = app.sel && app.sel.p ? app.sel.p : app.edit;          // the polygon stays chosen
  app.tool = x;
  app.edit = drawing() ? id : null;
  if (!app.edit && id && may('select')) app.sel = { p: id };
  store.set('af-input', x || '');
  if (x) store.set('af-tool', x);
  app.cutting = null;
  if (x !== 'cut') app.cut = null;
  if (!may('draw')) app.chain = null;
  if (app.sel && !may(app.sel.p ? 'select' : 'glue')) app.sel = null;
  app.hover = null; $('tip').style.display = 'none';
  c2.style.cursor = baseCursor();
  toolUi(); ui.show(); ui.draw();
}
$('mode').onclick = () => {
  ui.closePop();
  let x = Object.hasOwn(TOOLS, store.get('af-tool')) ? store.get('af-tool') : 'select';
  if (app.cutting) x = 'cut';
  else if (app.chain || (!app.doc.polys.length && x !== 'free')) x = 'draw';
  else if (app.sel) x = app.sel.p ? 'select' : 'glue';
  setTool(app.tool ? null : x);
};
for (const b of $('tools').children) b.onclick = () => { ui.closePop(); setTool(b.dataset.tool); };
Object.assign(ui, { toolUi });
