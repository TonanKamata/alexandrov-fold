import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLES } from '../src/examples.js';
import { TEXT } from '../src/ui/i18n.js';

test('both languages have the same texts', () => {
  const { ja, en } = TEXT;
  assert.deepEqual(Object.keys(ja).sort(), Object.keys(en).sort());
  for (const k of Object.keys(ja)) {
    assert.equal(typeof ja[k], typeof en[k], k);
    if (typeof ja[k] === 'function') assert.equal(ja[k].length, en[k].length, k);
    else assert.ok(ja[k] && en[k], k);
  }
});
test('every example and every state of a proof has a text', () => {
  for (const l of Object.values(TEXT)) {
    for (const k of Object.keys(EXAMPLES)) assert.equal(typeof l[k], 'string', k);
    for (const s of ['wait', 'run', 'done', 'none', 'limit', 'error', 'unavailable', 'flat', 'differs']) assert.ok(l['proof_' + s], s);
    assert.match(l.proof_limit('time', 10), /10/);
    assert.notEqual(l.proof_limit('time', 10), l.proof_limit('memory', 10));
    assert.equal(new Set([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(l.regular)).size, 11);
    assert.match(l.tooLarge(10000), /10000/);
  }
  assert.equal(TEXT.en.result({ V: 1, E: 2, faces: 3 }), '1 vertex, 2 edges, 3 faces');
  assert.equal(TEXT.en.result({ V: 4, E: 1, faces: 1 }), '4 vertices, 1 edge, 1 face');
});
