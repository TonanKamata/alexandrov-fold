// The page: one board.  What is grabbed decides what happens, or one of five tools if they are
// switched on; folding happens in place.
import { EXAMPLES } from '../examples.js';
import { Field } from '../field.js';
import * as M from '../model.js';
import * as S from '../shape.js';
import { app, c2, t, toast, ui, view } from './app.js';
import { searchRest } from './completion.js';
import { openLink, readDoc, refresh, setDoc } from './document.js';
import { textOfLink } from '../link.js';
import { $, store } from './dom.js';
import { fitView, fold3 } from './folding.js';
import { segPts, toScr, toWorld } from './geometry.js';
import { FLY, arcOf, cornerAt, corners, pills, rotHandle, teach } from './handles.js';
import { delay, settle } from './live.js';
import { language } from './menu.js';
import { readColors, tints } from './theme.js';
import { setTool } from './tools.js';
import { editMarks } from './vertices.js';
import './band.js';
import './draw.js';
import './keyboard.js';
import './marks.js';
import './pointer.js';
import './shapes.js';
import './save.js';

// One frame: the next steps of whatever is running.  Nothing runs, no frames.
let frame = 0, pulsed = 0;
ui.wake = () => { frame ||= requestAnimationFrame(tick); };
const computing = () => app.run && !app.run.result && !app.run.error;
function compute(now) {
  const r = app.run, stop = performance.now() + 14;
  try {
    do {
      const s = r.it.next();
      if (s.done) { r.result = s.value; settle(); break; }
      if (!s.value) continue;                      // the mesh is not ready yet
      r.state = s.value;
      const d = delay(r.n++, s.value.phase);
      if (d > 0) { r.next = now + d; if (d > 16) break; }
    } while (performance.now() < stop);
  } catch (e) {
    console.error(e);
    r.error = e.code || 'crash';
    settle();
  }
  ui.show(); ui.draw();
}
function tick(now) {
  frame = 0;
  if (computing() && now >= app.run.next) compute(now);
  else if (teach() && now - pulsed > 60) { pulsed = now; ui.draw(); }
  if (app.search) searchRest();
  if (app.fly) { if (performance.now() - app.fly.t0 >= FLY) app.fly = null; ui.draw(); }
  fold3.tick(now);
  if (computing() || app.search || app.fly || fold3.anim || teach()) ui.wake();
}
function resized() {
  app.hover = null;
  $('tip').style.display = 'none';
  ui.draw();
  if (fold3.t > 0) fold3.draw();
}
new ResizeObserver(resized).observe(c2);
(function watchPixels() {                          // the window moves to a screen with other pixels
  const changed = () => { resized(); watchPixels(); };
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', changed, { once: true });
})();
ui.theme = name => {
  document.documentElement.dataset.theme = name;
  readColors();
  app.tint = tints();
  ui.draw();
  fold3.draw();
  ui.refill();
};
const dark = matchMedia('(prefers-color-scheme: dark)');
dark.addEventListener('change', () => { if (!store.get('af-theme')) ui.theme(dark.matches ? 'dark' : 'light'); });

// ---- start ----
readColors();
const kept = store.get('af-doc');
let opened = false;
if (kept) try { refresh(readDoc(kept)); opened = true; } catch (e) { console.error(e); store.set('af-doc-bad', kept); }
if (!opened) refresh(EXAMPLES.cross_cube());
language();
fitView();
if (kept && !opened) toast(t('badStored'));
// A document in the address (#doc=..., see link.js) opens over the present one, which stays one
// undo away and, beyond this visit, set aside for the menu (not the example of a first visit).
let mine = opened;
async function openLinked() {
  try {
    const text = await textOfLink(location.hash);
    if (text === null) return;
    openLink(text, mine);
    fitView();
  } catch (e) { console.error(e); toast(t('badLink')); }
  history.replaceState(null, '', location.pathname + location.search);   // a reload keeps the edits
}
openLinked().then(() => { mine = true; });
addEventListener('hashchange', openLinked);
if (location.hash === '#test') {                   // for tools/check-ui.js
  const parts = { app, editMarks, setTool, fold3, view, toScr, toWorld, segPts, cornerAt, corners, pills, rotHandle, arcOf, setDoc,
    EXAMPLES, M, S, Field, fitView, floats: () => app.floats };
  const state = ['doc', 'chk', 'run', 'sel', 'edit', 'drag', 'tool', 'rest', 'chain', 'cut', 'cutting', 'kreport', 'hover', 'genusSegs'];
  for (const k of state) Object.defineProperty(parts, k, { get: () => app[k] });
  Object.defineProperty(parts, 'searching', { get: () => !!app.search });
  window.af = parts;
}
