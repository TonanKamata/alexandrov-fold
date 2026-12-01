// Colours.
import { app } from './app.js';

export const col = {};                             // the colours of the theme
export function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const n of ['bg', 'panel', 'ink', 'sub', 'line', 'accent', 'edge', 'warn', 'amber', 'ok', 'back'])
    col[n] = cs.getPropertyValue('--' + n).trim();
  col.dark = document.documentElement.dataset.theme === 'dark';
}
export const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const css = c => `rgb(${c.map(x => Math.round(255 * x)).join(',')})`;
export const hsl = (h, s, l) => [0, 8, 4].map(n => {
  const k = (n + h / 30) % 12;
  return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
});
// The colours of the gluings: darkened on paper and light faces, lightened on dark ones, so that
// every one of them has a contrast of 3 or more against every face of tints().
const GLUE = ['#2f7fb8', '#3d9a5f', '#8a5cc2', '#1f9c98', '#b0549a', '#5a6fd0',
  '#6f8f2a', '#4c86a0', '#9a5f7d', '#3f7a3a', '#7650a8', '#2b8f7a'].map(rgb);
const hex = c => '#' + c.map(x => Math.round(255 * x).toString(16).padStart(2, '0')).join('');
const mixed = (end, part) => GLUE.map(c => hex(c.map(x => x + (end - x) * part)));
const ON_LIGHT = mixed(0, 0.26), ON_DARK = mixed(1, 0.55);
const HUE = [200, 28, 140, 285, 55, 330, 170, 255];
// one hue per connected part, with a small variation inside it
export function tints(dark = col.dark) {
  const out = new Map();
  app.chk.comps.forEach(c => {
    const h = HUE[app.doc.polys.findIndex(P => c.polys.includes(P.id)) % HUE.length];
    c.polys.forEach((p, j) => {
      const hue = (h + [0, 12, -12, 22, -22][j % 5] + 360) % 360, light = 0.025 * [0, 1, -1, 2][j % 4];
      out.set(p, hsl(hue, dark ? 0.24 : 0.4, (dark ? 0.27 : 0.83) + light));
    });
  });
  return out;
}
export const edgeCol = () => (app.run.confirmed ? col.ok : col.amber);
export const glueColor = (i, dark = col.dark) => (dark ? ON_DARK : ON_LIGHT)[i % GLUE.length];
export const glueName = i => {
  let s = '';
  i++;
  while (i > 0) { i--; s = String.fromCharCode(97 + (i % 26)) + s; i = Math.floor(i / 26); }
  return s;
};
