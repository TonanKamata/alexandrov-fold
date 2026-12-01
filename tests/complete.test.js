import test from 'node:test';
import assert from 'node:assert/strict';
import { Field } from '../src/field.js';
import * as S from '../src/shape.js';
import * as M from '../src/model.js';
import { canonical, completions, onlyCompletion } from '../src/complete.js';
import { CROSS, ELL, EXAMPLES, right } from '../src/examples.js';
import { docOf, L2, rng } from './helpers.js';

const F2 = new Field(2), F3 = new Field(3);
const run = g => { let r; while (!(r = g.next()).done); return r.value; };
const all = doc => run(completions(doc, Infinity));
const only = doc => run(onlyCompletion(doc));
const keyOf = (F, glues) => canonical(F, glues).map(g => [g.a.p, g.a.e, F.re(g.a.s), g.b.p, g.b.e, F.re(g.b.s), F.re(g.len)].join(',')).join(';');

// Independent enumeration: edges of integer length are divided into 1/m, and every edge of this grid
// is glued to another one.  A loop is a list of [edge, angle at its start].
class Grid {
  constructor(doc, m) {
    this.doc = doc; this.m = m; this.F = doc.F; this.edges = [];
    this.loops = doc.polys.map((P, comp) => {
      const n = P.dirs.length, l = [];
      for (let e = 0; e < n; e++) {
        const turn = ((P.dirs[e] - P.dirs[(e + n - 1) % n]) % this.F.N + this.F.N) % this.F.N;
        const angle = this.F.k - (turn > this.F.k ? turn - this.F.N : turn), L = Math.round(this.F.re(P.lens[e]) * m);
        for (let i = 0; i < L; i++) { l.push([this.edges.length, i ? this.F.k : angle]); this.edges.push([P.id, e, i]); }
      }
      return { l, comp };
    });
    this.start = { loops: this.loops, n: doc.polys.length };
  }
  // the states after gluing the first edge of the first loop
  *next(st) {
    const [first, ...others] = st.loops, [x, ax] = first.l[0], N = this.F.N;
    const plus = (l, a) => l.map((e, i) => (i ? e : [e[0], e[1] + a]));
    const good = loops => loops.every(o => o.l.every(e => e[1] <= N));
    for (let j = 1; j < first.l.length; j++) {
      const [y, ay] = first.l[j];
      const loops = [plus(first.l.slice(1, j), ay), plus(first.l.slice(j + 1), ax)].filter(l => l.length).map(l => ({ l, comp: first.comp }));
      if (good(loops)) yield { x, y, st: { loops: [...loops, ...others], n: st.n } };
    }
    for (const o of others) {
      if (o.comp === first.comp) continue;
      for (let j = 0; j < o.l.length; j++) {
        const [y, ay] = o.l[j], A = first.l.slice(1), B = [...o.l.slice(j + 1), ...o.l.slice(0, j)];
        let l;
        if (A.length && B.length) l = [...plus(A, ay), ...plus(B, ax)];
        else l = plus(A.length ? A : B, ax + ay);
        if (!l.length && ax + ay > N) continue;
        const loops = [...(l.length ? [{ l, comp: first.comp }] : []), ...others.filter(p => p !== o).map(p => (p.comp === o.comp ? { l: p.l, comp: first.comp } : p))];
        if (good(loops)) yield { x, y, st: { loops, n: st.n - 1 } };
      }
    }
  }
  glue(x, y) {
    const { F, m } = this, side = i => ({ p: this.edges[i][0], e: this.edges[i][1], s: F.mulQ(F.one, this.edges[i][2], m) });
    return { a: side(x), b: side(y), len: F.mulQ(F.one, 1, m) };
  }
  // keys of all completions
  all(st) {
    const out = new Set(), list = [];
    const go = s => {
      if (!s.loops.length) { if (s.n === 1) out.add(keyOf(this.F, list)); return; }
      if (new Set(s.loops.map(o => o.comp)).size < s.n) return;
      for (const o of this.next(s)) { list.push(this.glue(o.x, o.y)); go(o.st); list.pop(); }
    };
    go(st);
    return out;
  }
  // is there a completion on the grid of half the size?
  halved(st) {
    const g = new Grid(this.doc, 2 * this.m);
    const go = s => {
      if (!s.loops.length) return s.n === 1;
      if (new Set(s.loops.map(o => o.comp)).size < s.n) return false;
      for (const o of g.next(s)) if (go(o.st)) return true;
      return false;
    };
    return go({ n: st.n, loops: st.loops.map(o => ({ comp: o.comp, l: o.l.flatMap(([i, a]) => [[2 * i, a], [2 * i + 1, this.F.k]]) })) });
  }
  // a few random gluings
  random(rnd, steps) {
    let st = this.start;
    const glues = [];
    for (let i = 0; i < steps && st.loops.length; i++) {
      const l = st.loops[Math.floor(rnd() * st.loops.length)], k = Math.floor(rnd() * l.l.length);
      const turned = { ...l, l: [...l.l.slice(k), ...l.l.slice(0, k)] };
      const o = [...this.next({ ...st, loops: [turned, ...st.loops.filter(x => x !== l)] })];
      if (!o.length) break;
      const c = o[Math.floor(rnd() * o.length)];
      glues.push(this.glue(c.x, c.y)); st = c.st;
    }
    return { st, glues };
  }
}
const onGrid = (F, glues, m) => glues.every(g => [g.a.s, g.b.s, g.len].every(x => Math.abs(F.re(x) * m - Math.round(F.re(x) * m)) < 1e-9));
const stat = { finite: 0, inf: 0, none: 0, one: 0, many: 0 };
function compare(doc, grid, st) {
  const { F } = doc, r = all(doc), want = grid.all(st);
  if (r.inf) { assert.ok(want.size > 0 || grid.halved(st)); assert.equal(only(doc), null); stat.inf++; return; }
  const keys = r.list.map(g => keyOf(F, g));
  assert.equal(new Set(keys).size, keys.length);
  for (const g of r.list) assert.ok(M.check({ ...doc, glues: [...doc.glues, ...g] }).ok);
  const mine = r.list.filter(g => onGrid(F, g, grid.m)).map(g => keyOf(F, g));
  assert.deepEqual(mine.sort(), [...want].sort());
  stat.finite++; stat[keys.length > 1 ? 'many' : keys.length ? 'one' : 'none']++;
  if (doc.glues.length && M.check(doc).ok) return;
  const u = only(doc);
  if (keys.length === 1) assert.equal(keyOf(F, u), keys[0]); else assert.equal(u, null);
}

test('the Latin cross has 85 gluings', () => {
  const doc = docOf(F2, [right(F2, CROSS)]), r = all(doc);
  assert.equal(r.inf, false);
  assert.equal(r.list.length, 85);                 // Demaine and O'Rourke, Geometric Folding Algorithms
});

// the boundary of a random polyomino without holes, as [length, turn]
function polyomino(rnd, n) {
  for (;;) {
    const cells = new Set(['0,0']);
    while (cells.size < n) {
      const a = [...cells], [x, y] = a[Math.floor(rnd() * a.length)].split(',').map(Number);
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rnd() * 4)];
      cells.add(`${x + dx},${y + dy}`);
    }
    const D = [[1, 0], [0, 1], [-1, 0], [0, -1]], edges = new Map();
    let ok = true;
    for (const c of cells) {
      const [x, y] = c.split(',').map(Number);
      for (const [d, nb, s] of [[0, [x, y - 1], [x, y]], [1, [x + 1, y], [x + 1, y]], [2, [x, y + 1], [x + 1, y + 1]], [3, [x - 1, y], [x, y + 1]]]) {
        if (cells.has(nb.join())) continue;
        if (edges.has(s.join())) ok = false;
        edges.set(s.join(), [d, [s[0] + D[d][0], s[1] + D[d][1]].join()]);
      }
    }
    if (!ok) continue;
    const s0 = [...edges.keys()][0], dirs = [];
    let s = s0;
    do { const [d, t] = edges.get(s); dirs.push(d); s = t; } while (s !== s0);
    if (dirs.length !== edges.size) continue;
    let i = dirs.findIndex((d, j) => d !== dirs[(j + dirs.length - 1) % dirs.length]);
    const list = [];
    for (let j = 0; j < dirs.length; j++) {
      const d = dirs[(i + j) % dirs.length], next = dirs[(i + j + 1) % dirs.length];
      if (list.length && list[list.length - 1][1] === 0) list[list.length - 1][0]++; else list.push([1, 0]);
      list[list.length - 1][1] = ((next - d + 5) % 4) - 1;
    }
    return list;
  }
}

test('one polygon: the same gluings as another enumeration', () => {
  const rnd = rng(7);
  for (let i = 0; i < 60; i++) {
    const doc = docOf(F2, [right(F2, polyomino(rnd, 3 + Math.floor(rnd() * 4)))]), grid = new Grid(doc, 2);
    if (grid.edges.length > 24) continue;
    const { st, glues } = grid.random(rnd, Math.floor(rnd() * 6));
    compare({ ...doc, glues }, grid, st);
  }
  for (const list of [ELL, [[1, 1], [1, 1], [2, -1], [1, 1], [1, 1], [3, 1]]]) {
    const doc = docOf(F2, [right(F2, list)]);
    const grid = new Grid(doc, 2);
    compare(doc, grid, grid.start);
  }
});

test('one polygon on a finer grid, and triangles', () => {
  const rnd = rng(11);
  for (let i = 0; i < 25; i++) {
    const doc = docOf(F2, [right(F2, polyomino(rnd, 3))]), grid = new Grid(doc, 4);
    const { st, glues } = grid.random(rnd, 5 + Math.floor(rnd() * 8));
    compare({ ...doc, glues }, grid, st);
  }
  for (const list of [[[2, 1], [1, 1], [1, -1], [1, 2], [1, 1], [2, 1]], [[2, 1], [2, 2], [1, -1], [1, 2], [1, 2]], [[3, 2], [1, 1], [1, 1], [1, -1], [1, 1], [2, 2]]]) {
    let doc;
    try { doc = docOf(F3, [L2(F3, list)]); } catch { continue; }
    if (S.invalid(F3, doc.polys[0])) continue;
    const grid = new Grid(doc, 2);
    for (let i = 0; i < 12; i++) { const { st, glues } = grid.random(rnd, i % 5); compare({ ...doc, glues }, grid, st); }
  }
});

test('several polygons: the same gluings as another enumeration', () => {
  const rnd = rng(3);
  const sq = right(F2, [[1, 1], [1, 1], [1, 1], [1, 1]]), tri = S.regular(F3, 3, F3.one);
  const sets = [[F2, [right(F2, ELL), sq]], [F2, [sq, sq]], [F2, [right(F2, [[2, 1], [1, 1], [2, 1], [1, 1]]), sq]], [F2, [sq, sq, sq]],
    [F3, [tri, tri]], [F3, [tri, tri, tri]], [F3, [tri, tri, tri, tri]], [F3, [tri, S.regular(F3, 4 - 1, F3.int(2))]], [F3, [L2(F3, [[1, 1], [1, 2], [1, 1], [1, 2]]), tri]]];
  for (const [F, shapes] of sets) {
    const doc = docOf(F, shapes);
    for (let i = 0; i < 24; i++) {
      const m = i % 2 ? 1 : 2, grid = new Grid(doc, m);
      if (grid.edges.length > 20) continue;
      const { st, glues } = grid.random(rnd, Math.floor(rnd() * 6));
      if (st.loops.reduce((a, o) => a + o.l.length, 0) > 14) continue;
      compare({ ...doc, glues }, grid, st);
    }
  }
  for (const k of ['inf', 'none', 'one', 'many']) assert.ok(stat[k] > 5, `${k}: ${stat[k]}`);
});

test('the last gluing of every example is found', () => {
  for (const [name, make] of Object.entries(EXAMPLES)) {
    const d = make(), { F } = d;
    assert.equal(only(d), null, name);
    if (name === 'tetra') continue;                // the last loop has no corner
    const r = only({ ...d, glues: d.glues.slice(0, -1) });
    assert.ok(r, name);
    assert.equal(keyOf(F, [...d.glues.slice(0, -1), ...r]), keyOf(F, d.glues), name);
  }
});

test('a cross with a few gluings has one completion', () => {
  const d = EXAMPLES.cross_cube(), r = only({ ...d, glues: d.glues.slice(0, 4) });
  assert.equal(keyOf(d.F, [...d.glues.slice(0, 4), ...r]), keyOf(d.F, d.glues));
  assert.equal(only({ ...d, glues: [] }), null);
});

test('no completion when the conditions fail', () => {
  const F = F2, d = docOf(F, [right(F, CROSS)]);
  assert.equal(only({ ...d, polys: [] }), null);
  // an edge glued to the opposite one leaves two loops of an annulus: they cannot be glued to each other
  const c = docOf(F, [right(F, [[1, 1], [1, 1], [1, 1], [1, 1]])]);
  const g = { a: { p: 'P1', e: 0, s: F.zero }, b: { p: 'P1', e: 2, s: F.zero }, len: F.one };
  const r = all({ ...c, glues: [g] });
  assert.ok(r.inf);
  const second = { a: { p: 'P1', e: 1, s: F.zero }, b: { p: 'P1', e: 3, s: F.zero }, len: F.one };
  assert.deepEqual(all({ ...c, glues: [g, second] }), { inf: false, list: [] });
});

test('many equal polygons: the search stays in small slices', () => {
  const sq = S.regular(F2, 4, F2.one);
  for (const n of [4, 12, 16, 24]) {
    const it = completions(docOf(F2, Array(n).fill(sq)), 2), t0 = performance.now();
    let last = t0, longest = 0, r;
    do { r = it.next(); const t = performance.now(); longest = Math.max(longest, t - last); last = t; } while (!r.done && last - t0 < 700);
    assert.ok(longest < 300, `${n} squares: ${longest} ms`);
    if (n === 4) assert.ok(r.done);
  }
});
