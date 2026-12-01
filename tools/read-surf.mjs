// Read the input format of certify_surf as a triangulated surface (without charts).
import fs from 'node:fs';
import { Field } from '../src/field.js';
import { Mesh } from '../src/surface.js';

export function readSurf(file) {
  try {
    return parseSurf(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: ${e.message}`, { cause: e });
  }
}
export function parseSurf(text) {
  const L = text.split('\n');
  const get = k => {
    const l = L.find(l => l.startsWith(k + ' '));
    if (l === undefined) throw new Error(`no line "${k} ..."`);
    return l.slice(k.length + 1).trim();
  };
  const list = k => get(k).split(/\s+/).map(Number), N = +get('N');
  if (!Number.isInteger(N / 2) || N < 2) throw new Error('N has to be even and positive');
  const F = new Field(N / 2), m = new Mesh(F, { advance: () => ({ corner: 0, shift: 0 }), units: [], segs: [] });
  m.tail = list('tail'); m.twin = list('twin');
  const i0 = L.indexOf('pos') + 1, nh = m.tail.length;
  if (!i0 || nh % 3 || m.twin.length !== nh || L.length < i0 + nh) throw new Error('half-edges or positions are missing');
  const element = l => {
    const a = l.trim().split(/\s+/).map(s => { const [n, d] = s.split('/'); return [BigInt(n), BigInt(d || 1)]; });
    const d = a.reduce((x, [, y]) => x * y, 1n);
    return F.make(a.map(([n, e]) => (n * d) / e), d);
  };
  const pos = L.slice(i0, i0 + nh).map(element);
  for (let h = 0; h < nh; h++) m.vec[h] = F.sub(pos[h % 3 === 2 ? h - 2 : h + 1], pos[h]);
  const ang = new Array(+get('nv')).fill(0);
  for (let h = 0; h < nh; h++) {
    const q = F.div(F.neg(m.vec[m.twin[h]]), m.vec[h]);
    for (let j = 0; j < F.N; j++) if (F.eq(q, F.zeta(j))) { m.x[h] = j; break; }
    if (m.x[h] === undefined) throw new Error('twin is not a rotation by a root of unity');
    const z = F.approx(F.mul(F.conj(m.vec[h]), F.neg(m.vec[h % 3 === 0 ? h + 2 : h - 1])));
    ang[m.tail[h]] += Math.atan2(z.im, z.re);
    m.sc[h] = 0; m.se[h] = 0;
  }
  m.vert = ang.map((_, v) => v);
  m.charts.units = ang.map(a => Math.round((a * F.N) / (2 * Math.PI)));
  return { name: get('name'), m };
}
