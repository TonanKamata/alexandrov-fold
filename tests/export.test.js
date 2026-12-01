import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/model.js';
import * as E from '../src/export.js';
import { computeAll } from '../src/solve.js';
import { buildFold } from '../src/fold.js';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import { gluings, L2 } from './helpers.js';
import { EXAMPLES } from '../src/examples.js';

const make = doc => {
  const { F } = doc, c = M.check(doc), R = computeAll(F, c);
  return { F, c, R, fold: buildFold(F, c, R.edges, new Map(doc.polys.map(p => [p.id, p]))) };
};
const colours = doc => new Map(doc.polys.map(p => [p.id, [0.8, 0.9, 1]]));
const sub = (p, q) => p.map((x, i) => x - q[i]), dot = (p, q) => p.reduce((s, x, i) => s + x * q[i], 0);
const cross = (u, v) => [0, 1, 2].map(i => u[(i + 1) % 3] * v[(i + 2) % 3] - u[(i + 2) % 3] * v[(i + 1) % 3]);
// the document scaled by p / q and moved
const scaled = (doc, p, q, x, y) => {
  const { F } = doc, z = v => F.mulQ(v, p, q), end = e => ({ ...e, s: z(e.s) }), f = Number(p) / Number(q);
  return { ...doc, polys: doc.polys.map(P => ({ ...P, lens: P.lens.map(z), x: P.x * f + x, y: P.y * f + y })),
    glues: doc.glues.map(g => ({ a: end(g.a), b: end(g.b), len: z(g.len) })) };
};
const look = doc => ({ tint: new Map(doc.polys.map(p => [p.id, '#ddeeff'])), color: () => '#2f7fb8', name: i => 'abc'[i % 3] });

test('mesh: the faces and vertices of the polyhedron, closed and convex, with the right edge lengths', () => {
  let n = 0, dent = 0;
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const { R, fold } = make(doc), m = E.solidMesh(F, c, fold);
    assert.deepEqual(m.faces.map(f => f.length).sort((a, b) => a - b), R.faceSizes, name);
    assert.equal(m.V.length, R.V, name);
    const dir = new Set();
    for (const f of m.faces) f.forEach((a, i) => {
      const k = a + '>' + f[(i + 1) % f.length];
      assert.ok(!dir.has(k), name);
      dir.add(k);
    });
    for (const k of dir) assert.ok(dir.has(k.split('>').reverse().join('>')), name);
    for (const f of m.faces) {
      const [a, b, d] = f.slice(0, 3).map(i => m.V[i]), w = cross(sub(b, a), sub(d, a)), l = Math.hypot(...w);
      for (const p of m.V) dent = Math.max(dent, dot(w, sub(p, a)) / l);
    }
    n++;
  }
  console.log(`# ${n} meshes, outside ${dent.toExponential(1)}`);
  assert.ok(dent < 1e-6);
});
// the folded form has the edge lengths of the net
function sameLengths(j, tol = 1e-9) {
  const x = j.vertices_coords, X = j.file_frames[0].vertices_coords, len = (a, b) => Math.hypot(...sub(a, b));
  for (const [a, b] of j.edges_vertices) assert.ok(Math.abs(len(x[a], x[b]) - len(X[a], X[b])) < tol * len(x[a], x[b]));
}
test('OBJ, STL and FOLD of the cube', () => {
  const doc = EXAMPLES.cross_cube(), { F, c, fold } = make(doc), m = E.solidMesh(F, c, fold);
  assert.equal(m.V.length, 8); assert.equal(m.faces.length, 6);
  const obj = E.toOBJ(m), stl = E.toSTL(m);
  assert.equal(obj.match(/^v /gm).length, 8); assert.equal(obj.match(/^f /gm).length, 6);
  assert.equal(stl.match(/facet normal/g).length, 12); assert.equal(stl.match(/vertex/g).length, 36);
  const j = JSON.parse(E.toFOLD(doc, c, fold));
  assert.equal(j.faces_vertices.length, 6);
  assert.deepEqual(j.edges_foldAngle.filter((_, i) => j.edges_assignment[i] === 'M').map(Math.round), [-90, -90, -90, -90, -90]);
  assert.equal(j.vertices_coords.length - j.edges_vertices.length + j.faces_vertices.length, 1);
  sameLengths(j);
});
test('glued polygons placed side by side stay joined', () => {
  const doc = EXAMPLES.prism(), { c, R, fold } = make(doc);
  const f = E.netFigure(doc, c, R.edges), j = JSON.parse(E.toFOLD(doc, c, fold));
  assert.equal(f.ops.filter(o => o.dash).length, 5); assert.equal(f.ops.filter(o => !o.dash).length, 12 + 14);
  assert.equal(j.vertices_coords.length, 12 + 14); assert.equal(j.edges_assignment.filter(a => a === 'M').length, 5);
  assert.deepEqual(j.edges_foldAngle.filter(a => a).map(a => Math.round(a)), [-60, -60, -60, -60, -60]);
  assert.equal(j.edges_vertices.length, 12 + 14 + 5);
});
test('figures: PDF with right offsets, SVG, everything on the page', () => {
  for (const name of Object.keys(EXAMPLES)) {
    const doc = EXAMPLES[name](), { c, R, fold } = make(doc);
    const solid = E.solidFigure(fold, [0.8, -0.5, 0.3, 0.1], { tint: colours(doc) });
    for (const f of [E.netFigure(doc, c, R.edges), E.gluingFigure(doc, c, look(doc)), solid]) {
      for (const o of f.ops) for (const [x, y] of o.pts || [o.at || o.dot])
        assert.ok(x >= 0 && y >= 0 && x <= f.w && y <= f.h, name);
      assert.ok(Math.min(f.w, f.h) < 552 && Math.max(f.w, f.h) < 799);
      const s = E.toPDF(f), x = +s.match(/startxref\n(\d+)/)[1];
      assert.ok(s.slice(x).startsWith('xref'));
      [...s.slice(x).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(s.slice(+m[1]).startsWith(`${i + 1} 0 obj`)));
      assert.match(s, /^[\x00-\x7f]*$/);
      assert.ok(!/NaN|undefined/.test(s) && !/NaN|undefined/.test(E.toSVG(f)), name);
    }
  }
});

test('any scale, any place: the same net, the same creases, the same solid', () => {
  const doc = EXAMPLES.prism(), count = d => {
    const { F, c, R, fold } = make(d), f = E.netFigure(d, c, R.edges);
    const j = JSON.parse(E.toFOLD(d, c, fold)), m = E.solidMesh(F, c, fold);
    sameLengths(j, 1e-7);
    const solid = E.solidFigure(fold, [0.8, -0.5, 0.3, 0.1], { tint: colours(d) });
    return { dash: f.ops.filter(o => o.dash).length, V: j.vertices_coords.length, E: j.edges_vertices.length,
      M: j.edges_assignment.filter(a => a === 'M').length, B: j.edges_assignment.filter(a => a === 'B').length,
      svg: E.toSVG(solid).match(/stroke="#1a1f26"/g).length, v: m.V.length, f: m.faces.length };
  };
  const want = count(doc);
  assert.equal(want.dash, 5);
  const big = 10n ** 8n;
  for (const [p, q, x, y] of [[1n, big, 0, 0], [1n, 1n, 1e8, -1e8], [big, 1n, 0, 0], [1n, 1000n, 1e5, 1e5], [7n, big, 1, 1]])
    assert.deepEqual(count(scaled(doc, p, q, x, y)), want, `${p}/${q} ${x}`);
});
test('segments apart are not taken for touching', () => {
  const doc = EXAMPLES.prism(), last = doc.polys.length - 1;
  for (const [d, want] of [[0, 5], [1e-9, 5], [1e-3, 4], [0.5, 4]]) {
    const moved = { ...doc, polys: doc.polys.map((P, i) => (i === last ? { ...P, x: P.x + d } : P)) }, { c, R } = make(moved);
    assert.equal(E.netFigure(moved, c, R.edges).ops.filter(o => o.dash).length, want, `${d}`);
  }
});
test('overlapping polygons are found; in a net they are laid in rows', () => {
  const { F, doc } = [...gluings()].find(g => g.name === 'prism cube'), { c, R, fold } = make(doc);
  assert.ok(E.overlapping(doc).length > 0);
  assert.deepEqual(E.overlapping({ F, polys: [], glues: [] }), []);
  const f = E.netFigure(doc, c, R.edges), boxes = f.ops.filter(o => o.close).map(o => [0, 1].map(i => {
    const v = o.pts.map(p => p[i]);
    return [Math.min(...v), Math.max(...v)];
  }));
  assert.equal(boxes.length, 6);
  boxes.forEach((a, i) => boxes.slice(0, i).forEach(b => assert.ok([0, 1].some(q => a[q][1] < b[q][0] || b[q][1] < a[q][0]))));
  const j = JSON.parse(E.toFOLD(doc, c, fold));
  assert.equal(j.vertices_coords.length, 24);
  assert.ok(j.edges_assignment.every(a => a === 'B'));
  sameLengths(j);
  for (const name of Object.keys(EXAMPLES)) assert.deepEqual(E.overlapping(EXAMPLES[name]()), [], name);
});
test('overlapping: touching is not, a little inside is, at any scale and place', () => {
  const F = new Field(2), sq = S.regular(F, 4, F.one), L = L2(F, [[2, 1], [1, 1], [1, -1], [1, 1], [1, 1], [2, 1]]);
  const two = (a, b, x, y) => ({ F, glues: [], polys: [{ id: 'A', ...a, x: 0, y: 0 }, { id: 'B', ...b, x, y }] });
  for (const [a, b, x, y, yes] of [
    [sq, sq, 1, 0, 0], [sq, sq, 1, 1, 0], [sq, sq, 1 - 1e-12, 0.5, 0], [sq, sq, 0.999, 0.999, 1], [sq, sq, 0, 0, 1],
    [L, sq, 1, 1, 0], [L, sq, 0.9, 1, 1], [L, sq, 0.5, 0.5, 1], [L, L, 1, 1, 0], [sq, sq, 5, 0, 0],
  ]) for (const [p, q, u, v] of [[1n, 1n, 0, 0], [1n, 10n ** 8n, 0, 0], [1n, 1n, 1e8, -1e8], [10n ** 8n, 1n, 0, 0]]) {
    const d = scaled(two(a, b, x, y), p, q, u, v);
    assert.deepEqual(E.overlapping(d), yes ? [['A', 'B']] : [], `${x} ${y} ${p}/${q} ${u}`);
  }
});
const parseSTL = s => {
  const lines = s.trim().split('\n');
  const facet = /facet normal (.*)\nouter loop\nvertex (.*)\nvertex (.*)\nvertex (.*)\nendloop\nendfacet/g;
  const facets = [...s.matchAll(facet)];
  return { name: lines[0], last: lines.at(-1), facets: facets.map(m => m.slice(1).map(t => t.split(' ').map(Number))) };
};
test('STL: closed, outward normals, the volume and the edge lengths of the solid, at any scale', () => {
  for (const name of Object.keys(EXAMPLES)) for (const [p, q] of [[1n, 1n], [1n, 10n ** 8n], [10n ** 6n, 1n]]) {
    const doc = scaled(EXAMPLES[name](), p, q, 0, 0), { F, c, R, fold } = make(doc);
    if (R.flat) continue;
    const text = E.toSTL(E.solidMesh(F, c, fold), 'a\nb'), z = Number(p) / Number(q);
    const { name: head, last, facets } = parseSTL(text);
    assert.equal(head, 'solid alexandrov-fold a b');
    assert.equal(last, 'end' + head);
    assert.ok(!/\de[-+]?\d|NaN/.test(text));
    const dir = new Set(), key = v => v.join();
    let vol = 0;
    const lens = [];
    for (const [n, a, b, d] of facets) {
      for (const [u, v] of [[a, b], [b, d], [d, a]]) {
        const k = key(u) + '>' + key(v);
        assert.ok(!dir.has(k), name);
        dir.add(k);
        lens.push(Math.hypot(...sub(u, v)));
      }
      vol += dot(a, cross(b, d)) / 6;
      const w = cross(sub(b, a), sub(d, a));
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-9);
      assert.ok(dot(w, n) > 0.999 * Math.hypot(...w), name);
      for (const f of facets) assert.ok(dot(n, sub(f[1], a)) < 1e-8 * fold.size, name);
    }
    for (const k of dir) assert.ok(dir.has(k.split('>').reverse().join('>')), name);
    // the volume from the pieces of the fold: cones over the pieces
    let want = 0;
    fold.pieces.forEach((P, i) => { const A = fold.local[i]; want += P.area * (A[2] * A[3] + A[6] * A[7] + A[10] * A[11]) / 3; });
    assert.ok(want > 0 && Math.abs(vol - want) < 1e-8 * want, `${name} ${vol} ${want}`);
    for (const h of R.edges) assert.ok(lens.some(l => Math.abs(l - R.mesh.len(h.h)) < 1e-9 * fold.size), name);
    assert.ok(fold.size / z > 0.1);
  }
});
test('OBJ: plain numbers, twelve digits', () => {
  const doc = scaled(EXAMPLES.cross_cube(), 1n, 10n ** 8n, 0, 0), { F, c, fold } = make(doc);
  const s = E.toOBJ(E.solidMesh(F, c, fold), 'x\ny');
  assert.ok(s.startsWith('# alexandrov-fold x y\nv '));
  assert.ok(!/\de/.test(s));
  const V = s.match(/^v .*/gm).map(l => l.slice(2).split(' ').map(Number));
  const near = V.map(v => Math.min(...V.filter(w => w !== v).map(w => Math.hypot(...sub(v, w)))));
  const edge = Math.min(...near);
  assert.ok(near.every(l => Math.abs(l / edge - 1) < 1e-9));
});
test('FOLD: angles, coordinates, several polygons, the flat case', () => {
  let flats = 0;
  for (const { doc, name } of gluings()) {
    if (!M.check(doc).ok) continue;
    const { R, fold, c } = make(doc), j = JSON.parse(E.toFOLD(doc, c, fold)), X = j.file_frames[0].vertices_coords;
    sameLengths(j, 1e-8);
    assert.equal(j.faces_vertices.length, fold.pieces.length, name);
    const normal = f => {                           // of the folded face
      const n = [0, 0, 0];
      f.forEach((a, i) => cross(X[a], X[f[(i + 1) % f.length]]).forEach((v, q) => { n[q] += v; }));
      return n.map(x => x / Math.hypot(...n));
    };
    const at = new Map();
    j.faces_vertices.forEach((f, i) => f.forEach((a, q) => {
      const k = [a, f[(q + 1) % f.length]].sort((x, y) => x - y) + '';
      at.set(k, [...(at.get(k) || []), i]);
    }));
    j.edges_vertices.forEach((e, i) => {
      const f = at.get(e + ''), a = j.edges_assignment[i], t = j.edges_foldAngle[i];
      assert.equal(f.length, a === 'B' ? 1 : 2, name);
      if (a !== 'M') { assert.equal(t, 0); return; }
      const cos = dot(...f.map(x => normal(j.faces_vertices[x])));
      assert.ok(Math.abs(cos - Math.cos((t * Math.PI) / 180)) < 1e-6, name);
      if (R.flat) assert.equal(t, -180); else assert.ok(t < 0 && t > -180);
    });
    flats += R.flat;
  }
  assert.ok(flats > 10);
});
test('notes, titles and names are escaped; the length of the PDF stream is in bytes', () => {
  const doc = EXAMPLES.cross_cube(), { c } = make(doc), strange = ['a(b', 'c\\d)', 'é<&>"', '頂点'];
  const f = E.gluingFigure(doc, c, { ...look(doc), name: i => strange[i % 4] });
  f.title = 'net (1) \\ <b> & c';
  f.note = '辺 (proved) </desc>';
  const svg = E.toSVG(f), pdf = E.toPDF(f), bytes = Buffer.from(pdf, 'utf8');
  assert.ok(svg.includes('<title>net (1) \\ &lt;b&gt; &amp; c</title><desc>辺 (proved) &lt;/desc&gt;</desc>'));
  assert.ok(svg.includes('>é&lt;&amp;&gt;&quot;</text>'));
  assert.ok(!/<(?!\/?(svg|title|desc|text|path|circle)\b)/.test(svg) && !/&(?!amp;|lt;|gt;|quot;)/.test(svg));
  assert.equal(bytes.length, pdf.length);
  assert.ok(pdf.includes('/Title (net \\(1\\) \\\\ <b> & c)'));
  assert.ok(pdf.includes('/Subject <FEFF8FBA00200028'));
  assert.ok(pdf.includes('(a\\(b) Tj') && pdf.includes('(c\\\\d\\)) Tj') && pdf.includes('(??) Tj'));
  const [, n, body] = /\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(pdf);
  assert.equal(Buffer.byteLength(body), +n);
});
test('the note says what is proved', () => {
  assert.equal(E.noteText(6), 'k = 6');
  assert.equal(E.noteText(6, true), 'k = 6, edges proved; coordinates and angles are floating point');
  assert.equal(E.noteText(6, false), 'k = 6, provisional (floating point)');
});
