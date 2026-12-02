import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLES } from '../src/examples.js';
import { LINK_PREFIX, MAX_LINK_TEXT, linkOf, textOfLink } from '../src/link.js';
import * as M from '../src/model.js';

test('a document goes through the address unchanged', async () => {
  for (const make of Object.values(EXAMPLES)) {
    const text = JSON.stringify(M.toJSON(make()));
    const hash = await linkOf(text);
    assert.match(hash, /^#doc=[\w-]+$/);
    assert.equal(await textOfLink(hash), text);
  }
  assert.equal(await textOfLink(await linkOf('')), '');
  assert.equal(await textOfLink(await linkOf('日本語 ✓')), '日本語 ✓');
});
test('an address without a document, or with a damaged one', async () => {
  assert.equal(await textOfLink(''), null);
  assert.equal(await textOfLink('#test'), null);
  await assert.rejects(textOfLink(LINK_PREFIX + 'a+b/'));
  await assert.rejects(textOfLink(LINK_PREFIX + 'AAAA'));
});
test('a text past the bound is refused while it is unpacked', async () => {
  const hash = await linkOf(' '.repeat(MAX_LINK_TEXT + 1));
  assert.ok(hash.length < 20000);                  // small in the address, large unpacked
  await assert.rejects(textOfLink(hash), /too long/);
});
