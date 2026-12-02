// tests/data/answers.json: answers of the certifier (native build of wasm/certify_wasm.cpp).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../src/model.js';
import { meshOf } from '../src/surface.js';
import { computeAll, Tracer } from '../src/solve.js';
import { surfText, distances, boxDistances, confirmed, sameEdges, certificateFile } from '../src/certify.js';
import { parseSurf } from '../tools/read-surf.mjs';
import { gluings } from './helpers.js';

const DATA = JSON.parse(fs.readFileSync(new URL('data/answers.json', import.meta.url)));
const own = new Map([...gluings()].filter(g => DATA[g.name]).map(g => [g.name, g]));
const copy = x => JSON.parse(JSON.stringify(x));

test('the surface is written as recorded and read back', () => {
  for (const [name, { F, doc }] of own) {
    const text = surfText(meshOf(F, M.check(doc)), name);
    assert.equal(text, DATA[name].surf);
    assert.equal(surfText(parseSurf(text).m, name), text);
  }
});
test('the proved polyhedron agrees with the numeric one', () => {
  for (const [name, { F, doc }] of own) {
    const c = M.check(doc), tr = new Tracer(), n = computeAll(F, c, tr), m0 = meshOf(F, c);
    const q = confirmed(m0, DATA[name].answer, tr);
    assert.equal(q.flat, n.flat, name);
    if (q.flat) continue;
    assert.ok(sameEdges(q, n), name);
    assert.equal(q.V - q.E + q.faceSizes.length, 2);
    const file = certificateFile({}, m0, DATA[name].answer, q, '');
    assert.equal(file.edges.length, q.E);
  }
});
test('distances of a long box are exact', () => {
  const { surf, answer } = DATA['box 1x1x65536'], { m } = parseSurf(surf);
  const D = distances(m.nv, answer.certificate);
  for (let a = 0; a < 8; a++) for (let c = 0; c < 8; c++) {
    const v = Number(D.at(a, c) >> BigInt(D.B));
    assert.ok([0, 1, 2, 2 ** 32, 2 ** 32 + 1, 2 ** 32 + 2].includes(v), `${v}`);
  }
  const q = confirmed(m, answer, { get: () => [] });
  assert.equal(q.E, 12);
  assert.deepEqual(q.faceSizes, [4, 4, 4, 4, 4, 4]);
});
test('an answer for something else is refused', () => {
  const { surf, answer } = DATA['square 0 1/3'], { m } = parseSurf(surf), tr = { get: () => [] };
  assert.equal(confirmed(m, { record: { status: 'uncertified' } }, tr), null);
  const other = copy(answer); other.record.n_edges--;
  assert.throws(() => confirmed(m, other, tr));
  const moved = copy(answer); moved.certificate.polys[0][0] = '7';
  assert.throws(() => confirmed(m, moved, tr));
});
test('a certificate in a number field for other triangles is refused', () => {
  for (const name of ['square 0 1/3', 'tri 0 1/3', 'L 2 1/2', 'box 1x1x65536']) {
    const { surf, answer } = DATA[name], { m } = parseSurf(surf), tr = { get: () => [] };
    assert.equal(answer.record.proof, 'field', name);
    assert.ok(confirmed(m, answer, tr).ok, name);
    const bad = (change, re) => { const x = copy(answer); change(x.certificate.triangles); assert.throws(() => confirmed(m, x, tr), re, name); };
    bad(t => { t[0].reverse(); }, /another triangulation/);
    bad(t => { [t[0], t[1]] = [t[1], t[0]]; }, /another triangulation/);
    bad(t => { t[0].push(t[0].shift()); }, /another triangulation/);
    bad(t => { t.pop(); }, /another triangulation/);
    const old = copy(answer); delete old.certificate.triangles;   // as the certifier wrote before
    assert.throws(() => confirmed(m, old, tr), /does not name its triangles/, name);
  }
});
test('an interval proof for something else is refused', () => {
  for (const [name, { F, doc }] of own) {
    const { answer } = DATA[name];
    if (!answer.interval) continue;
    const c = M.check(doc), tr = new Tracer(), m = meshOf(F, c);
    computeAll(F, c, tr);
    const q = confirmed(m, answer, tr);
    const bad = change => { const x = copy(answer); change(x); assert.throws(() => confirmed(m, x, tr)); };
    const file = certificateFile({}, m, answer, q, '');
    assert.deepEqual(file.interval_proof.coordinates, answer.interval.coordinates);
    assert.equal(file.squared_distances, undefined);
    bad(x => { x.record.n_edges--; });
    bad(x => { x.interval.triangles[0].reverse(); });
    bad(x => { x.bi_flips.pop(); });
    bad(x => { const p = x.interval.coordinates[answer.interval.triangles[0][1]]; p[0] = String(2n * BigInt(p[0])); });
    const none = copy(answer); delete none.interval;
    assert.equal(confirmed(m, none, tr), null);
  }
});

test('the distances are within their bound, and the bound is small', () => {
  // theta = sqrt 2, a root of x^2 - 2; D01 = 1 + theta / 3, D02 = theta^3 = 2 theta, D12 = 0
  const cert = {
    s: 64, f: ['-2', '0', '1'], theta: '1.4142135623730950488', polys: [['1', '1/3'], ['0', '0', '0', '1'], []],
    key_of: [0, 0, 1, 0, 0, 2, 0, 0, 0],
  };
  const D = distances(3, cert), B = BigInt(D.B), abs = x => (x < 0n ? -x : x);
  let r = 2n << B;                                 // floor of sqrt 2 in fixed point
  for (let y = r; (y = (r + (2n << (2n * B)) / r) / 2n) < r;) r = y;
  assert.ok(D.err < 100n);
  assert.ok(abs(D.at(0, 1) - (1n << B) - r / 3n) <= D.err + 1n);
  assert.ok(abs(D.at(2, 0) - 2n * r) <= D.err + 2n);
  assert.equal(D.at(2, 1), 0n);
  assert.equal(D.at(1, 1), 0n);
  assert.throws(() => distances(4, cert).at(2, 3), /lacks/);
});
test('a root that is not determined is refused', () => {
  const D = (f, theta) => distances(2, { s: 64, f, theta, polys: [['0', '1']], key_of: [0, 0, 0, 0] });
  assert.ok(D(['-2', '0', '1'], '1.4142').at(0, 1) > 0n);
  for (const [f, theta] of [
    [['-2', '0', '1'], '0'],                       // both roots are nearest
    [['1', '0', '1'], '1'],                        // no real root
    [['2', '-4', '2'], '1.1'],                     // a double root
    [['-6', '5', '-5', '1'], '0.5'],               // far from its root
    [['-2', '0', '1'], 'NaN'], [['-2', '0', '1'], ''],
  ]) assert.throws(() => D(f, theta), undefined, f + ' ' + theta);
});
test('a proof whose numbers are not numbers, or not distances, is refused', () => {
  const { surf, answer } = DATA['square 0 1/3'], { m } = parseSurf(surf), tr = { get: () => [] };
  for (const change of [
    x => { x.certificate.s = undefined; }, x => { x.certificate.theta = 'nan'; },
    x => { x.certificate.polys[0][0] = 'x'; }, x => { x.certificate.key_of = x.certificate.key_of.map(() => 0); },
    x => { x.certificate.key_of = []; }, x => { x.certificate.polys = x.certificate.polys.map(p => p.map(() => '0')); },
  ]) {
    const x = copy(answer);
    change(x);
    assert.throws(() => confirmed(m, x, tr));
  }
  const nan = m.clone();
  nan.F = Object.assign(Object.create(m.F), { approx: () => ({ re: NaN, im: NaN }) });
  assert.throws(() => confirmed(nan, answer, tr), /another triangulation/);
});
test('distances of a box proof', () => {
  const D = boxDistances({ bits: 10, coordinates: [['0', '0', '0'], ['3072', '4096', '0']] });
  assert.equal(D.at(0, 1), 25n << 10n);
  assert.equal(D.err, 0n);
});
