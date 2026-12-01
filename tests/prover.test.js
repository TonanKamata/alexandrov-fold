// The background worker of the page: its lifetime with a fake Worker, the text of the worker itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { Prover, HANDLER, outcome } from '../src/ui/prover.js';

const JSON_OK = JSON.stringify({ record: { status: 'certified' } });
const tick = () => new Promise(r => setImmediate(r));
class FakeWorker {
  static all = [];
  constructor(url) { this.url = url; this.sent = []; this.ended = false; FakeWorker.all.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.ended = true; }
  // what was bound when the event was queued: an engine may still deliver it after terminate()
  keep() { const { onmessage: m, onerror: e } = this; return { message: data => m({ data }), error: message => e({ message }) }; }
  say(data) { this.onmessage?.({ data }); }
  get last() { return this.sent.at(-1); }
  answer(json = JSON_OK) { this.say({ up: true }); this.say({ id: this.last.id, json }); }
}
function setup(t, opts = {}) {
  FakeWorker.all = [];
  const before = globalThis.Worker;
  globalThis.Worker = opts.Worker || FakeWorker;
  t.after(() => { globalThis.Worker = before; });
  const log = [], done = name => r => log.push([name, r.status, r.reason]);
  const p = new Prover({ load: async () => ({ url: 'blob:x', bytes: 'BYTES' }), ...opts });
  t.after(() => p.stop());
  return { p, log, done, workers: FakeWorker.all };
}

test('a job is answered once, and the next one uses the same warm worker', async t => {
  const { p, log, done } = setup(t);
  assert.equal(FakeWorker.all.length, 0);
  let got = null;
  await p.start('A', 5, r => { got = r; });
  const [w] = FakeWorker.all;
  assert.deepEqual(w.last, { id: w.last.id, text: 'A', budget: 5, wasm: 'BYTES' });
  w.answer();
  w.answer();
  assert.deepEqual(got, { status: 'done', json: JSON_OK });
  assert.equal(p.busy, false);
  await p.start('B', 5, done('B'));
  assert.equal(FakeWorker.all.length, 1);
  assert.equal(w.last.wasm, null);
  w.answer();
  assert.deepEqual(log, [['B', 'done', undefined]]);
});
test('a cancelled job never reports, and its late message is ignored', async t => {
  const { p, log, done, workers } = setup(t);
  await p.start('A', 5, done('A'));
  const late = workers[0].keep(), idA = workers[0].last.id;
  p.stop();
  assert.ok(workers[0].ended);
  late.message({ id: idA, json: JSON_OK });
  await p.start('B', 5, done('B'));
  late.message({ id: idA, json: JSON_OK });
  late.message({ id: workers[1].last.id, json: JSON_OK });
  late.error('late');
  assert.deepEqual(log, []);
  assert.ok(!workers[1].ended);
  workers[1].say({ id: idA, json: JSON_OK });       // an old id from the new worker
  assert.deepEqual(log, []);
  workers[1].answer();
  assert.deepEqual(log, [['B', 'done', undefined]]);
});
test('a restart replaces the running job, also while the files are still loading', async t => {
  let release;
  const { p, log, done, workers } = setup(t, { load: () => new Promise(r => { release = r; }) });
  const a = p.start('A', 5, done('A')), b = p.start('B', 5, done('B'));
  release({ url: 'u', bytes: 'b' });
  await Promise.all([a, b]);
  assert.equal(workers.length, 1);
  assert.deepEqual(workers[0].sent.map(m => m.text), ['B']);
  await p.start('C', 5, done('C'));
  assert.ok(workers[0].ended);
  workers[1].answer();
  assert.deepEqual(log, [['C', 'done', undefined]]);
  const c = p.start('D', 5, done('D'));
  p.stop();
  await c;
  assert.equal(log.length, 1);
});
test('every end other than an answer has a status, a reason and texts, and ends the worker', async t => {
  const { p, workers } = setup(t);
  const trap = (message, said = '') => w => w.say({ id: w.last.id, phase: 'run', message, said });
  const answer = json => w => w.say({ id: w.last.id, json });
  const record = r => answer(JSON.stringify({ record: r }));
  const cases = [
    [trap('unreachable', 'Aborted(native code called abort())'), 'error', 'abort'],
    [trap('unreachable'), 'error', 'crash'],
    [trap('memory access out of bounds'), 'error', 'crash'],
    [trap('unreachable', 'GNU MP: Cannot allocate memory (size=8)'), 'limit', 'memory'],
    [w => w.say({ id: w.last.id, phase: 'load', message: 'CompileError', said: '' }), 'unavailable', 'load'],
    [answer('no json'), 'error', 'answer'],
    [record({ status: 'error bad input' }), 'error', 'answer'],
    [record({ status: 'error std::bad_alloc' }), 'limit', 'memory'],
    [record({ status: 'gave-up', reason: 'time budget' }), 'limit', 'time'],
    [w => w.onmessageerror({}), 'error', 'answer'],
    [w => w.onerror({ message: '', preventDefault() {} }), 'unavailable', 'worker'],
    [w => { w.say({ up: true }); w.onerror({ message: 'boom' }); }, 'error', 'crash'],
  ];
  for (const [act, status, reason] of cases) {
    const got = [];
    await p.start('A', 5, r => got.push(r));
    const w = workers.at(-1);
    act(w);
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].status, got[0].reason], [status, reason]);
    assert.ok(got[0].error && !/unreachable|Abort/.test(got[0].error));
    assert.ok(typeof got[0].detail === 'string');
    assert.ok(w.ended && !p.busy && p.w === null);
  }
  await p.start('A', 5, () => {});
  assert.equal(workers.at(-1).last.wasm, 'BYTES');
  assert.equal(outcome({ json: '{"record": {"status": "gave-up"}}' }).status, 'done');
});
test('a worker that fails between two jobs is replaced', async t => {
  const { p, log, done, workers } = setup(t);
  await p.start('A', 5, done('A'));
  workers[0].answer();
  workers[0].onerror({ message: 'late' });
  assert.ok(workers[0].ended);
  await p.start('B', 5, done('B'));
  assert.equal(workers[1].last.wasm, 'BYTES');
  workers[1].answer();
  assert.deepEqual(log.map(x => x[1]), ['done', 'done']);
});
test('the time limit ends the worker', async t => {
  const { p, log, done, workers } = setup(t);
  await p.start('A', 0.02, done('A'));
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(log, [['A', 'limit', 'time']]);
  assert.ok(workers[0].ended);
});
test('no worker, no files: unavailable, and the next job tries again', async t => {
  class Forbidden { constructor() { throw new DOMException('not allowed', 'SecurityError'); } }
  const a = setup(t, { Worker: Forbidden });
  await a.p.start('A', 5, a.done('A'));
  assert.deepEqual(a.log, [['A', 'unavailable', 'worker']]);
  let n = 0;
  const second = async () => { if (!n++) throw new Error('dist/certify.cjs: 404'); return { url: 'u', bytes: 'b' }; };
  const b = setup(t, { load: second });
  await b.p.start('A', 5, b.done('A'));
  await b.p.start('B', 5, b.done('B'));
  b.workers[0].answer();
  const c = setup(t, { load: () => { throw new Error('at once'); } });
  await c.p.start('A', 5, c.done('A'));
  const d = setup(t, { load: () => new Promise(() => {}) });
  d.p.start('A', 0.01, d.done('A'));
  const e = setup(t, { startLimit: 0.01 });
  await e.p.start('A', 5, e.done('A'));
  class Mute extends FakeWorker { postMessage() { throw new RangeError('Array buffer allocation failed'); } }
  const f = setup(t, { Worker: Mute });
  await f.p.start('A', 5, f.done('A'));
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(b.log, [['A', 'unavailable', 'load'], ['B', 'done', undefined]]);
  assert.deepEqual(c.log, [['A', 'unavailable', 'load']]);
  assert.deepEqual(d.log, [['A', 'unavailable', 'load']]);
  assert.deepEqual(e.log, [['A', 'unavailable', 'worker']]);
  assert.deepEqual(f.log, [['A', 'limit', 'memory']]);
});
test('an exception of the page in done is not taken for a failure of the worker', async t => {
  const { p, workers } = setup(t);
  let n = 0;
  await p.start('A', 5, () => { n++; throw new Error('page'); });
  assert.throws(() => workers[0].answer(), /page/);
  assert.equal(n, 1);
  assert.equal(p.busy, false);
});

// ---- the text of the worker ----
function boot(createCertifier) {
  const sent = [], console = { log() {}, warn() {}, error() {} };
  const ctx = vm.createContext({ createCertifier, console, postMessage: m => sent.push({ ...m }) });
  vm.runInContext(HANDLER, ctx);
  return { ctx, sent };
}
test('the worker reports what was printed before a trap, and the phase', async () => {
  const said = 'Flint exception (Impossible inverse)';
  const { ctx, sent } = boot(async () => ({ ccall() { ctx.console.error(said); throw new Error('unreachable'); } }));
  await ctx.onmessage({ data: { id: 3, text: '', budget: 1 } });
  assert.deepEqual(sent, [{ up: true }, { id: 3, phase: 'run', message: 'unreachable', said }]);
  assert.equal(outcome(sent[1]).reason, 'abort');
  const b = boot(async () => { throw new Error('no wasm'); });
  await b.ctx.onmessage({ data: { id: 1 } });
  assert.deepEqual([b.sent[1].phase, outcome(b.sent[1]).status], ['load', 'unavailable']);
});
const skip = !fs.existsSync(new URL('../dist/certify.cjs', import.meta.url)) && 'dist/certify.cjs is not built';
test('the real certifier in the worker: an answer, a broken input', { skip }, async () => {
  const wasmBinary = fs.readFileSync(new URL('../dist/certify.wasm', import.meta.url));
  const { ctx, sent } = boot(createRequire(import.meta.url)('../dist/certify.cjs'));
  const data = JSON.parse(fs.readFileSync(new URL('data/answers.json', import.meta.url)));
  const { surf } = Object.values(data)[0];
  await ctx.onmessage({ data: { id: 1, text: surf, budget: 20, wasm: wasmBinary } });
  await ctx.onmessage({ data: { id: 2, text: 'nonsense', budget: 20, wasm: null } });
  await tick();
  assert.equal(outcome(sent[1]).status, 'done');
  assert.ok(['certified', 'flat-certified'].includes(JSON.parse(sent[1].json).record.status));
  assert.deepEqual([outcome(sent[2]).status, outcome(sent[2]).reason], ['error', 'answer']);
});
