// What the whole page shares: the state, the canvas, and the calls that go upwards.
import { $, store } from './dom.js';
import { Field } from '../field.js';
import { TEXT } from './i18n.js';

export const TOOLS = { select: 'v', draw: 'd', free: 'f', glue: 'g', cut: 'c' };

export const app = {
  lang: Object.hasOwn(TEXT, store.get('af-lang')) ? store.get('af-lang') : navigator.language.startsWith('ja') ? 'ja' : 'en',
  // the document and what follows from it
  doc: { F: new Field(6), polys: [], glues: [] },
  chk: null,                                       // M.check(doc)
  floats: new Map(), areas: new Map(),             // per polygon: vertices in world coordinates, area
  genusSegs: new Set(),                            // segments that raise the genus
  tint: new Map(),                                 // colour of each polygon
  zipped: !!store.get('af-zip'),                   // the first zip has been done
  // what is selected and which tool is on
  sel: null,                                       // {p} | {g} | {g, all}: all gluings of one cut
  edit: null,                                      // the polygon whose vertices can be moved (tools draw and free)
  tool: Object.hasOwn(TOOLS, store.get('af-input')) ? store.get('af-input') : null,   // null: what is grabbed decides
  kreport: null,                                   // why k cannot be changed: {k, violations, rescalable}
  // the computation: {doc, chk, mesh, it, tracer, state, result, error, next, n, proof, confirmed, replaced}
  // proof: {state, out, q, reason}, where
  // state: 'wait' | 'run' | 'done' | 'none' | 'limit' | 'error' | 'unavailable' | 'flat' | 'differs'
  run: null,
  sig: null,                                       // what the last run was started for
  rest: null, search: null,                        // the completion of the gluing, and the search for it
  restShown: false, joinShown: false,              // the pointer is on the mark of the completion / of the join
  // what the pointer is doing
  chain: null,                                     // vertices tapped so far: {at, dirs, lens, next}
  cut: null,                                       // {p, A, z, dirs, lens, next}: from the place A of polygon p, at z
  cutting: null,                                   // the polygon to cut, without tools
  stroke: null, drag: null, hover: null, pinch: null,
  space: false,                                    // the space bar is down: drag to move the board
  fly: null,                                       // the last join, while the moved polygon is on its way
  pop: null, closed: false,                        // {btn, fill}; closed: the current press has closed it
};
// Calls upwards: a module that is imported by others adds here what they need of it.
export const ui = { wake() {} };                    // wake: ask for a frame (main.js)

export const t = (k, ...a) => { const v = TEXT[app.lang][k]; return typeof v === 'function' ? v(...a) : v; };
export const past = [];
export const future = [];
export const view = { s: 70, x: 0, y: 0 };
export const c2 = $('c2');
export const g2 = c2.getContext('2d');
let toastTimer = 0;
export function toast(s, at) {                            // at: screen position of what it is about
  const e = $('toast');
  e.textContent = s; e.style.display = 'block';
  const W = innerWidth, H = innerHeight, w = e.offsetWidth, h = e.offsetHeight;
  const x = at ? at[0] - w / 2 : (W - w) / 2;
  const y = !at ? H - h - 76 - toolRow() : at[1] - h - 18 > 8 ? at[1] - h - 18 : at[1] + 22;
  e.style.left = Math.max(8, Math.min(W - w - 8, x)) + 'px'; e.style.top = Math.max(8, Math.min(H - h - 8, y)) + 'px';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { e.style.display = 'none'; }, 2200 + 45 * s.length);
}
// what the tool allows
export const drawing = () => app.tool === 'draw' || app.tool === 'free';
export const cutOn = () => app.tool === 'cut' || !!app.cutting;
export const may = x => (app.cutting ? x === 'cut' : !app.tool || app.tool === x);
export const toolRow = () => (app.tool ? 52 : 0);             // height of the row of tools, in pixels
export const baseCursor = () => (drawing() || cutOn() ? 'crosshair' : 'default');
