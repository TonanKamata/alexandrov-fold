// Things to save.  A figure is a page in points with a list of primitives (y up), written as PDF
// or SVG or drawn on a canvas; the folded solid is also written as a mesh, the net as FOLD.
// All of it is floating point (what is proved are the edges), at any scale and far from the origin.
import { apply, fromQuat, LIGHT } from './fold.js';
import { angles } from './shape.js';
import { earClip } from './surface.js';

const INK = '#1a1f26', PAD = 14;
const PAPER = [523, 770];                          // A4 (595 x 842 points) without margins of 36

// The note in the files: the parameter k, and what is known of the edges (proved: true, false,
// or undefined if nothing was computed).
export const noteText = (k, proved) => `k = ${k}` + (proved === undefined ? ''
  : proved ? ', edges proved; coordinates and angles are floating point' : ', provisional (floating point)');

const range = (list, f = x => x) =>
  list.map(f).reduce(([lo, hi], x) => [Math.min(lo, x), Math.max(hi, x)], [Infinity, -Infinity]);
const most = (list, f) => range(list, f)[1];

// A page around the given points, as large as fits on the paper (either way up).
function page(pts, title) {
  const [[x0, x1], [y0, y1]] = [0, 1].map(i => range(pts, p => p[i])), m = Math.max(x1 - x0, y1 - y0) || 1;
  const w = Math.max(x1 - x0, 1e-9 * m), h = Math.max(y1 - y0, 1e-9 * m), [a, b] = PAPER;
  const s = Math.max(Math.min(a / w, b / h), Math.min(b / w, a / h));
  const map = p => [(p[0] - x0) * s + PAD, (p[1] - y0) * s + PAD];
  return { title, w: w * s + 2 * PAD, h: h * s + 2 * PAD, ops: [], map };
}
const add = (f, pts, o) => f.ops.push({ pts: pts.map(f.map), ...o });
const line = (f, a, b, stroke, w, dash) => add(f, [a, b], { stroke, w, dash });
const along = (F, a, dir, l) => [a[0] + l * F.cos[dir], a[1] + l * F.sin[dir]];

// Where the polygons lie: positions relative to the first one, so that no digits are lost.
const place = doc => new Map(doc.polys.map(P => [P.id, [P.x - doc.polys[0].x, P.y - doc.polys[0].y]]));
// error of the positions: some units in the last place of the coordinates
const blur = (doc, size) => 16 * Number.EPSILON * (size + most(doc.polys, P => Math.max(Math.abs(P.x), Math.abs(P.y))));
function points(doc, chk, at) {
  const { F } = doc, pos = s => { const z = F.approx(s.pos), [x, y] = at.get(s.p); return [z.re + x, z.im + y]; };
  const node = o => (o.v !== undefined ? pos(chk.segs[o.v]) : along(F, pos(chk.segs[o.s]), chk.segs[o.s].dir, F.re(o.at)));
  const ends = s => { const a = pos(s); return [a, along(F, a, s.dir, F.re(s.len))]; };
  return { node, ends, outline: p => chk.byPoly.get(p).map(i => pos(chk.segs[i])) };
}

// Segments that lie on their partner: glued polygons placed side by side, which need no cut there.
function touching(doc, chk, ends) {
  const S = chk.segs.map(ends), e = blur(doc, most(S.flat(2), Math.abs));
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return new Set([...S.keys()].filter(i => {
    const m = chk.segs[i].mate, l = gap(...S[i]), tol = Math.min(1e-7 * l + e, 1e-3 * l);
    return m >= 0 && m !== i && gap(S[i][0], S[m][1]) < tol && gap(S[i][1], S[m][0]) < tol;
  }));
}

// The pairs [id, id] of polygons of the document that overlap: their interiors meet, by more than
// the rounding of their positions.  Convex parts overlap if they do in the direction of every normal.
export function overlapping(doc) {
  const { F } = doc, at = place(doc), out = [];
  const shadow = (q, n) => range(q, p => n[0] * p[0] + n[1] * p[1]);
  const deep = ([a, b], [c, d]) => Math.min(b, d) - Math.max(a, c);
  const part = pts => {                            // of a polygon, convex
    const normals = pts.map((a, i) => {
      const b = pts[(i + 1) % pts.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(a[1] - b[1]) / l, (b[0] - a[0]) / l];
    });
    return { pts, normals, width: Math.min(...normals.map(n => { const [lo, hi] = shadow(pts, n); return hi - lo; })) };
  };
  const list = doc.polys.map(P => {
    const [x, y] = at.get(P.id), z = [F.zero];
    P.dirs.slice(1).forEach((_, e) => z.push(F.add(z[e], F.mul(P.lens[e], F.zeta(P.dirs[e])))));
    const pts = z.map(F.approx, F).map(v => [v.re + x, v.im + y]);
    const box = [0, 1].map(i => range(pts, p => p[i]));
    const convex = angles(F, P).every(a => a <= F.k);
    const cut = () => (convex ? [pts] : earClip(F, z).map(t => t.map(i => pts[i])));
    let parts = null;                              // when needed
    const get = () => (parts ||= cut().map(part));
    return { id: P.id, box, size: Math.max(...box.map(([a, b]) => b - a)), get };
  });
  const e = list.length ? blur(doc, most(list.flatMap(A => A.box.flat()), Math.abs)) : 0;
  list.forEach((A, i) => list.slice(i + 1).forEach(B => {
    if (A.box.some((r, q) => deep(r, B.box[q]) <= 0)) return;
    const meet = A.get().some(p => B.get().some(q => {
      const tol = Math.min(1e-7 * Math.min(A.size, B.size) + e, 1e-3 * Math.min(p.width, q.width));
      return [...p.normals, ...q.normals].every(n => deep(shadow(p.pts, n), shadow(q.pts, n)) > tol);
    }));
    if (meet) out.push([A.id, B.id]);
  }));
  return out;
}
// The places of the polygons in a net: those on the board, or in rows if some of them overlap.
function netPlaces(doc, chk) {
  const at = place(doc);
  if (!overlapping(doc).length) return at;
  const { outline } = points(doc, chk, at), box = doc.polys.map(P => [0, 1].map(i => range(outline(P.id), p => p[i])));
  const size = box.map(b => b.map(([lo, hi]) => hi - lo)), g = 0.1 * most(size.flat());
  const width = Math.max(most(size, v => v[0]), Math.sqrt(1.4 * size.reduce((s, [w, h]) => s + (w + g) * (h + g), 0)));
  let x = 0, y = 0, high = 0;
  doc.polys.forEach((P, i) => {
    const [w, h] = size[i], q = at.get(P.id);
    if (x > 0 && x + w > width) { x = 0; y -= high + g; high = 0; }
    at.set(P.id, [q[0] + x - box[i][0][0], q[1] + y - box[i][1][1]]);
    x += w + g;
    high = Math.max(high, h);
  });
  return at;
}

// The net: cuts solid, creases (all mountains, seen from the outside) as dash-dot lines.
export function netFigure(doc, chk, edges, color = INK) {
  const { node, ends, outline } = points(doc, chk, netPlaces(doc, chk)), out = doc.polys.map(P => outline(P.id));
  const f = page(out.flat(), 'net'), on = touching(doc, chk, ends), done = new Set();
  for (const e of edges) for (const q of e.pieces) {
    const m = q.along >= 0 ? Math.min(q.along, chk.segs[q.along].mate) : -1;
    if (m >= 0 && (!on.has(m) || done.has(m))) continue;
    if (m >= 0) done.add(m);
    line(f, ...(m >= 0 ? ends(chk.segs[m]) : [node(q.from), node(q.to)]), color, 0.9, [7, 2.5, 1.2, 2.5]);
  }
  if (!on.size) for (const v of out) add(f, v, { close: true, stroke: INK, w: 1.5 });
  else chk.segs.forEach((s, i) => { if (!on.has(i)) line(f, ...ends(s), INK, 1.5); });
  return f;
}
// The gluing: partners have the same letter and colour, and their arrows meet.
export function gluingFigure(doc, chk, { tint, color, name }) {
  const { ends, outline } = points(doc, chk, place(doc));
  const out = doc.polys.map(P => outline(P.id)), f = page(out.flat(), 'gluing');
  doc.polys.forEach((P, i) => add(f, out[i], { close: true, fill: tint.get(P.id) }));
  const S = chk.segs.map(s => ({ s, e: ends(s) }));
  for (const { s, e } of S) line(f, ...e, s.glue < 0 ? INK : color(s.glue), s.glue < 0 ? 1.5 : 2.6);
  for (const { e } of S) f.ops.push({ dot: f.map(e[0]), r: 1.9, fill: '#ffffff', stroke: INK, w: 0.7 });
  for (const { s, e } of S) if (s.glue >= 0) {
    const [a, b] = e.map(f.map), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1], u[0]];
    const g = Math.min(1, l / 34), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z = s.side === 0 ? 1 : -1, c = color(s.glue);
    const p = (x, y) => [m[0] + x * z * u[0] + y * n[0], m[1] + x * z * u[1] + y * n[1]];
    f.ops.push({ pts: [p(-3.2 * g, 4.4 * g), p(3.6 * g, 0), p(-3.2 * g, -4.4 * g)], stroke: c, w: 1.7 * g });
    f.ops.push({ text: name(s.glue), at: p(0, 12.5 * g), size: 13 * g, fill: c });
  }
  return f;
}
// Is side j of piece p on an edge of the solid: a cut inside the polygon, or on an edge segment?
const isEdge = (fold, p, j) => {
  const n = p.nodes[p.ring[j]];
  return n.next !== p.nodes[p.ring[(j + 1) % p.ring.length]] || fold.isEdge(n.seg);
};
// The solid as seen after the rotation q (a quaternion), with hidden edges dashed.
export function solidFigure(fold, q, { tint, color = INK }) {
  const l = Math.hypot(...q), R = fromQuat(q.map(v => v / l)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const X = fold.pieces.map((p, i) => p.pts.map(([a, b]) => apply(R, apply(fold.local[i], [a, b, 0])))), all = X.flat();
  const c = [0, 1, 2].map(i => { const [lo, hi] = range(all, p => p[i]); return (lo + hi) / 2; });
  const D = most(all, p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])) / Math.sin(0.3);   // of the eye from c
  const see = v => { const k = D / (D - v[2] + c[2]); return [(v[0] - c[0]) * k, (v[1] - c[1]) * k]; };
  const f = page(all.map(see), 'solid'), L = LIGHT.dir.map(v => v / Math.hypot(...LIGHT.dir));
  const shade = (rgb, n) => {
    const k = Math.min(LIGHT.max, (LIGHT.ambient + LIGHT.diffuse * Math.max(0, dot(n, L))) / LIGHT.full);
    return rgb.map(v => Math.min(1, v * k));
  };
  const front = fold.pieces.map((_, i) => {
    const A = fold.local[i], n = apply(R, [A[2], A[6], A[10]]), p = X[i][0];
    return dot(n, [c[0] - p[0], c[1] - p[1], c[2] + D - p[2]]) > 0 ? n : null;
  });
  const hid = [], seam = [], edge = [];
  fold.pieces.forEach((p, i) => {
    const v = X[i].map(see), col = front[i] && hex(shade(tint.get(p.p), front[i]));
    if (col) add(f, v, { close: true, fill: col, stroke: col, w: 0.4 });
    p.ring.forEach((_, j) => {
      const e = [v[j], v[(j + 1) % v.length]];
      if (isEdge(fold, p, j)) (col ? edge : hid).push(e); else if (col) seam.push(e);
    });
  });
  for (const e of hid) line(f, ...e, color, 0.5, [3, 3]);
  for (const e of seam) line(f, ...e, '#8b939c', 0.4);
  for (const e of edge) line(f, ...e, color, 1.3);
  return f;
}
export const hex = c => '#' + c.map(x => Math.round(255 * x).toString(16).padStart(2, '0')).join('');

// ---- writing a figure ----
const num = x => String(+x.toFixed(2));
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const oneLine = s => String(s).replace(/\s+/g, ' ').trim();
// PDF strings: all of the file is ASCII, so that its length in bytes is its length
const pdfAscii = s => '(' + s.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, c => '\\' + c) + ')';
const pdfText = s => (/^[\x20-\x7e]*$/.test(s) ? pdfAscii(s)
  : '<FEFF' + s.split('').map(c => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('') + '>');
// widths of a..z in Helvetica-Bold, per 1000
const WIDTH = [556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889,
  611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500];
const LOW = 0.26;                                  // from the middle of a letter down to the base line
const TURN = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
const circle = ([x, y], r) => TURN.map(a => [x + r * Math.cos(a), y + r * Math.sin(a)]);

export function toPDF(f) {
  const rgb = h => [1, 3, 5].map(i => num(parseInt(h.slice(i, i + 2), 16) / 255)).join(' '), out = ['1 j'];
  for (const o of f.ops) {
    if (o.text) {
      const w = [...o.text].reduce((s, c) => s + (WIDTH[c.charCodeAt(0) - 97] || 600), 0) / 1000;
      const x = o.at[0] - (w * o.size) / 2, y = o.at[1] - LOW * o.size;
      out.push(`BT ${rgb(o.fill)} rg /F1 ${num(o.size)} Tf ${num(x)} ${num(y)} Td ${pdfAscii(o.text)} Tj ET`);
      continue;
    }
    const pts = o.dot ? circle(o.dot, o.r) : o.pts, close = o.dot || o.close;
    if (o.fill) out.push(rgb(o.fill) + ' rg');
    const dash = (o.dash || []).map(num).join(' ');
    if (o.stroke) out.push(`${rgb(o.stroke)} RG ${num(o.w)} w ${o.dash ? 0 : 1} J [${dash}] 0 d`);
    const paint = o.fill ? (o.stroke ? 'b' : 'f') : close ? 's' : 'S';
    out.push(pts.map((p, i) => `${num(p[0])} ${num(p[1])} ${i ? 'l' : 'm'}`).join(' ') + ' ' + paint);
  }
  const body = out.join('\n'), obj = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(f.w)} ${num(f.h)}] /Contents 4 0 R`
      + ' /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Title ${pdfText(f.title)} /Subject ${pdfText(f.note || '')} /Creator (alexandrov-fold) >>`];
  let s = '%PDF-1.4\n';
  const at = obj.map((o, i) => { const p = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), x = s.length;
  const table = at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join(''), n = obj.length + 1;
  return s + `xref\n0 ${n}\n0000000000 65535 f \n${table}trailer\n<< /Size ${n} /Root 1 0 R /Info 6 0 R >>\n`
    + `startxref\n${x}\n%%EOF\n`;
}
export function toSVG(f) {
  const y = v => num(f.h - v), out = [];
  for (const o of f.ops) {
    if (o.text) {
      out.push(`<text x="${num(o.at[0])}" y="${y(o.at[1] - LOW * o.size)}" font-size="${num(o.size)}" `
        + 'font-family="Helvetica, Arial, sans-serif" font-weight="bold" text-anchor="middle" '
        + `fill="${o.fill}" stroke="none">${xml(o.text)}</text>`);
      continue;
    }
    const st = `fill="${o.fill || 'none'}" stroke="${o.stroke || 'none'}"`
      + (o.stroke ? ` stroke-width="${num(o.w)}" stroke-linejoin="round" stroke-linecap="${o.dash ? 'butt' : 'round'}"` : '')
      + (o.dash ? ` stroke-dasharray="${o.dash.map(num).join(' ')}"` : '');
    if (o.dot) out.push(`<circle cx="${num(o.dot[0])}" cy="${y(o.dot[1])}" r="${num(o.r)}" ${st}/>`);
    else out.push(`<path d="M${o.pts.map(p => num(p[0]) + ' ' + y(p[1])).join('L')}${o.close ? 'Z' : ''}" ${st}/>`);
  }
  const w = num(f.w), h = num(f.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}pt" height="${h}pt" viewBox="0 0 ${w} ${h}">`
    + `<title>${xml(f.title)}</title><desc>${xml(f.note || '')}</desc>\n${out.join('\n')}\n</svg>\n`;
}
export function toCanvas(f, g, s) {
  for (const o of f.ops) {
    g.beginPath();
    (o.dot ? circle(o.dot, o.r) : o.pts || []).forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * s, (f.h - p[1]) * s));
    if (o.dot || o.close) g.closePath();
    g.fillStyle = o.fill;
    g.strokeStyle = o.stroke; g.lineWidth = o.w * s; g.lineJoin = 'round'; g.lineCap = o.dash ? 'butt' : 'round';
    g.setLineDash((o.dash || []).map(x => x * s));
    if (o.text) {
      g.font = `bold ${o.size * s}px Helvetica, Arial, sans-serif`;
      g.textAlign = 'center';
      g.fillText(o.text, o.at[0] * s, (f.h - o.at[1] + LOW * o.size) * s);
    } else {
      if (o.fill) g.fill();
      if (o.stroke) g.stroke();
    }
  }
}

// ---- the solid as a mesh ----
// The faces (counterclockwise from the outside) through the true vertices: pieces are joined
// across unfolded seams, and points of total angle 2 pi are left out.
export function solidMesh(F, chk, fold) {
  const { segs, cls, classes } = chk;
  const key = o => {
    if (o.v !== undefined) return 'c' + cls[o.v];
    const s = segs[o.s], a = `${o.s}:${F.key(o.at)}`, b = `${s.mate}:${F.key(F.sub(s.len, o.at))}`;
    return a < b ? a : b;
  };
  const up = fold.pieces.map((_, i) => i), root = i => { while (up[i] !== i) i = up[i]; return i; };
  for (const g of fold.glue) if (!g.edge) up[root(g.a)] = root(g.b);
  const pos = new Map(), next = new Map();
  fold.pieces.forEach((p, i) => {
    p.ring.forEach((u, j) => {
      const k = key(p.nodes[u].o), x = apply(fold.local[i], [...p.pts[j], 0]);
      const s = pos.get(k) || [0, 0, 0, 0];
      pos.set(k, [s[0] + x[0], s[1] + x[1], s[2] + x[2], s[3] + 1]);
      if (!isEdge(fold, p, j)) return;
      const r = root(i);
      if (!next.has(r)) next.set(r, new Map());
      if (next.get(r).has(k)) throw new Error('a face meets a point twice');
      next.get(r).set(k, key(p.nodes[p.ring[(j + 1) % p.ring.length]].o));
    });
  });
  const id = new Map(), V = [], faces = [];
  for (const m of next.values()) {
    const f = [], k0 = m.keys().next().value;
    let k = k0, n = 0;
    do {
      if (k[0] === 'c' && classes[+k.slice(1)].units < F.N) {
        if (!id.has(k)) {
          const p = pos.get(k);
          id.set(k, V.length);
          V.push([p[0] / p[3], p[1] / p[3], p[2] / p[3]]);
        }
        f.push(id.get(k));
      }
      k = m.get(k);
      if (k === undefined || ++n > m.size) throw new Error('the rim of a face is not closed');
    } while (k !== k0);
    if (n !== m.size) throw new Error('a face has several rims');
    faces.push(f);
  }
  if (V.length - faces.reduce((s, f) => s + f.length, 0) / 2 + faces.length !== 2)
    throw new Error('the mesh is not a sphere');
  return { V, faces };
}
// Plain decimals (no exponents), with 12 significant digits for numbers up to size.
function decimals(size) {
  const d = Math.max(0, Math.min(100, 12 - Math.ceil(Math.log10(size || 1))));
  return x => x.toFixed(d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace(/^-0$/, '0');
}
const meshDecimals = V => decimals(most(V.flat(), Math.abs));
export function toOBJ({ V, faces }, note = '') {
  const dec = meshDecimals(V), row = (c, list) => `${c} ${list.join(' ')}\n`;
  return `${oneLine('# alexandrov-fold ' + note)}\n` + V.map(v => row('v', v.map(dec))).join('')
    + faces.map(f => row('f', f.map(i => i + 1))).join('');
}
export function toSTL({ V, faces }, note = '') {
  const name = oneLine('alexandrov-fold ' + note), dec = meshDecimals(V), dir = decimals(1), out = [];
  const sub = (p, q) => p.map((x, j) => x - q[j]);
  for (const f of faces) {
    const n = [0, 0, 0];                           // twice the area vector
    for (let i = 2; i < f.length; i++) {
      const u = sub(V[f[i - 1]], V[f[0]]), v = sub(V[f[i]], V[f[0]]);
      for (let j = 0; j < 3; j++) n[j] += u[(j + 1) % 3] * v[(j + 2) % 3] - u[(j + 2) % 3] * v[(j + 1) % 3];
    }
    const l = Math.hypot(...n) || 1, normal = n.map(x => dir(x / l)).join(' ');
    for (let i = 2; i < f.length; i++) {
      const row = [f[0], f[i - 1], f[i]].map(j => `vertex ${V[j].map(dec).join(' ')}\n`).join('');
      out.push(`facet normal ${normal}\nouter loop\n${row}endloop\nendfacet\n`);
    }
  }
  return `solid ${name}\n${out.join('')}endsolid ${name}\n`;
}
// The net with its creases in the FOLD format (fold angles in degrees, mountains negative), and
// the folded form as a second frame.
export function toFOLD(doc, chk, fold, note = '') {
  const { F } = doc, { segs } = chk, at = netPlaces(doc, chk), on = touching(doc, chk, points(doc, chk, at).ends);
  const out = {
    file_spec: 1.1, file_creator: 'alexandrov-fold', file_description: note, file_classes: ['singleModel'],
    frame_classes: ['creasePattern'], frame_attributes: ['2D'],
    vertices_coords: [], edges_vertices: [], edges_assignment: [], edges_foldAngle: [], faces_vertices: [],
  };
  const X = [], seen = new Set(), id = new Map(), placed = fold.polys.flatMap(P => P.nodes.map(n => [n, at.get(P.p)]));
  // nodes on touching segments are shared: offset t of a segment is offset len - t of its mate
  const up = new Map(placed.map(([n]) => [n, n])), root = n => { while (up.get(n) !== n) n = up.get(n); return n; };
  const side = new Map(segs.map((_, i) => [i, new Map()]));   // offset (a key) -> node
  for (const [n] of placed) {
    side.get(n.seg).set(n.k, n);
    if (n.next.seg !== n.seg) side.get(n.seg).set(F.key(segs[n.seg].len), n.next);
  }
  for (const i of on) for (const [k, n] of side.get(i)) {
    const t = k === '0' ? F.zero : n.seg === i ? n.o.at : segs[i].len, rest = F.sub(segs[i].len, t);
    const o = side.get(segs[i].mate).get(F.isZero(rest) ? '0' : F.key(rest));
    up.set(root(n), root(o));
  }
  const origin = new Map(placed), vertex = n => {
    n = root(n);
    if (!id.has(n)) {
      const [x, y] = origin.get(n);
      id.set(n, X.length);
      X.push(null);
      out.vertices_coords.push([n.x + x, n.y + y]);
    }
    return id.get(n);
  };
  fold.pieces.forEach(({ nodes, ring, pts, nb }, i) => {
    const v = ring.map(u => vertex(nodes[u]));
    out.faces_vertices.push(v);
    ring.forEach((u, j) => {
      const a = nodes[u], b = nodes[ring[(j + 1) % ring.length]], k = [v[j], v[(j + 1) % v.length]].sort((x, y) => x - y);
      X[v[j]] = apply(fold.local[i], [...pts[j], 0]);
      if (seen.has(k + '')) return;
      seen.add(k + '');
      const h = nb.find(q => q.u === a && q.v === b), type = h ? 'M' : !on.has(a.seg) ? 'B' : fold.isEdge(a.seg) ? 'M' : 'F';
      out.edges_vertices.push(k);
      out.edges_assignment.push(type);
      out.edges_foldAngle.push(type === 'M' ? (-(h ? h.fold : fold.foldOf(a.seg)) * 180) / Math.PI : 0);
    });
  });
  out.file_frames = [{
    frame_parent: 0, frame_inherit: true, frame_classes: ['foldedForm'], frame_attributes: ['3D'], vertices_coords: X,
  }];
  return JSON.stringify(out, null, 1);
}
