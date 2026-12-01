// The rest of the gluings, once Alexandrov's conditions leave only one way to complete them.
// The search runs in small slices; one that takes too long is given up.
import { onlyCompletion } from '../complete.js';
import { app, may, ui } from './app.js';
import { fold3 } from './folding.js';

const REST_SLICE = 6, REST_LIMIT = 3000;           // ms per frame, ms in total
export function startRest() {
  app.rest = null;
  app.restShown = false;
  app.search = app.chk.ok ? null : { it: onlyCompletion(app.doc, app.chk), ms: 0 };
}
export function searchRest() {
  const a = performance.now();
  let s, end = false;
  try {
    do { s = app.search.it.next(); end = s.done; } while (!end && performance.now() - a < REST_SLICE);
  } catch (e) { console.error(e); app.search = null; return; }
  app.search.ms += performance.now() - a;
  if (!end) { if (app.search.ms > REST_LIMIT) app.search = null; return; }
  app.search = null;
  if (s.value && s.value.length) { app.rest = s.value; ui.show(); }
}
const restOn = () => !!app.rest && may('glue') && fold3.t === 0 && !app.chain;
Object.assign(ui, { restOn });
