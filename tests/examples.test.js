import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../src/examples.js';
import { check, toJSON, fromJSON } from '../src/model.js';
import { computeAll } from '../src/solve.js';
import { buildFold } from '../src/fold.js';
import { invalid } from '../src/shape.js';
import { TEXT } from '../src/ui/i18n.js';

const want = { cross_cube: [8, 12, 6], tetra: [4, 6, 4], prism: [12, 18, 8], anti: [6, 12, 8], dbl: [5, 5, 2],
  cross_oct: [6, 12, 8], cross_pent: [5, 8, 5], octa: [6, 12, 8], icosa: [12, 30, 20], dodeca: [20, 30, 12], cubocta: [12, 24, 14], rhombi: [24, 48, 26], snub: [24, 60, 38],
  soccer: [60, 90, 32], box5: [8, 12, 6], box3: [8, 12, 6], twist: [16, 32, 18] };
const sides = { cross_pent: '3333' + '4', cubocta: '3'.repeat(8) + '4'.repeat(6), rhombi: '3'.repeat(8) + '4'.repeat(18), snub: '3'.repeat(32) + '4'.repeat(6), soccer: '5'.repeat(12) + '6'.repeat(20), dodeca: '5'.repeat(12), box5: '444444', box3: '444444', twist: '3'.repeat(16) + '88' };
test('examples satisfy Alexandrov and fold', () => {
  for (const [name, f] of Object.entries(EXAMPLES)) {
    const d = fromJSON(JSON.parse(JSON.stringify(toJSON(f()))));
    const c = check(d);
    assert.ok(c.ok, name + ' ' + JSON.stringify(c.violations.map(v => v.type)));
    const r = computeAll(d.F, c);
    assert.ok(r.ok, name);
    if (want[name]) assert.deepEqual([r.V, r.E, r.faces], want[name], name);
    if (sides[name]) assert.equal([...r.faceSizes].sort().join(''), sides[name], name);
    const fo = buildFold(d.F, c, r.edges, new Map(d.polys.map(P => [P.id, { x: P.x, y: P.y }])));
    assert.ok(fo.maxErr < 1e-8, name + ' ' + fo.maxErr);
  }
});
test('both languages have the same texts', () => {
  assert.deepEqual(Object.keys(TEXT.ja).sort(), Object.keys(TEXT.en).sort());
  for (const k of Object.keys(EXAMPLES)) assert.ok(TEXT.ja[k]);
});
test('every example is made of simple polygons, and the two boxes share theirs', () => {
  for (const [name, f] of Object.entries(EXAMPLES)) { const d = f(); for (const P of d.polys) assert.equal(invalid(d.F, P), null, name); }
  const [a, b] = [EXAMPLES.box5(), EXAMPLES.box3()].map(d => toJSON(d));
  assert.deepEqual(a.polygons, b.polygons);
  assert.notDeepEqual(a.gluings, b.gluings);
});
