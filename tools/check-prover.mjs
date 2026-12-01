// Run the certifier of the page on the golden surfaces and on the gluings of the tests, build
// the proved polyhedron from its answer, and compare with the numeric computation.
// usage: node tools/check-prover.mjs dist/certify.cjs PATH/golden/surf WORKDIR [SECONDS [REGEXP]]
//        (instead of certify.cjs: a native build of wasm/certify_wasm.cpp; REGEXP: these names only)
// Writes the certificate file of every polyhedron to WORKDIR/certificates.
// Exit status 1 if a proved polyhedron differs from the numeric one or cannot be used, if the
// certifier breaks down, or if there was nothing to compare; a time limit is not a failure.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import * as M from '../src/model.js';
import { meshOf } from '../src/surface.js';
import { computeAll, Tracer } from '../src/solve.js';
import { surfText, confirmed, sameEdges, certificateFile } from '../src/certify.js';
import { outcome } from '../src/ui/prover.js';
import { readSurf } from './read-surf.mjs';
import { runNative } from './run-native.mjs';
import { gluings } from './gluings.js';

// Do the same edges have the same angles (to 1e-6), as multisets for every number of pieces?
export function sameAngles(a, b) {
  const sorted = r => r.edges.map(e => [e.pieces.length, e.theta]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const A = sorted(a), B = sorted(b);
  return A.length === B.length && A.every(([n, x], i) => n === B[i][0] && Math.abs(x - B[i][1]) < 1e-6);
}
const FAILURES = ['FLATNESS DIFFERS', 'EDGES DIFFER', 'ANGLES DIFFER', 'cannot use', 'broke down'];
const QUIET = ['agree', 'flat agree', 'golden', 'golden flat'];

async function serve() {                           // in the worker thread
  let said = [];
  for (const k of ['log', 'error']) console[k] = (...a) => said.push(a.join(' '));
  const C = await createRequire(import.meta.url)(workerData)();
  parentPort.on('message', ({ text, budget }) => {
    said = [];
    try { parentPort.postMessage({ json: C.ccall('alex_certify', 'string', ['string', 'number'], [text, budget]) }); }
    catch (e) { parentPort.postMessage({ phase: 'run', message: String((e && e.message) || e), said: said.join('\n') }); }
  });
}

async function main([bin, golden, work, seconds = '30', only = '']) {
  const limit = 1000 * +seconds, names = new RegExp(only);
  if (!work || !(limit > 0)) {
    console.error('usage: node tools/check-prover.mjs dist/certify.cjs PATH/golden/surf WORKDIR [SECONDS [REGEXP]]');
    return 2;
  }
  const certs = path.join(work, 'certificates');
  fs.mkdirSync(certs, { recursive: true });
  let w = null;
  const overtime = { status: 'limit', reason: 'time' };
  const native = text => {
    const f = path.join(work, 'job.surf');
    fs.writeFileSync(f, text);
    const env = { ...process.env, ALEX_TMP: path.join(work, 'in.surf') };
    const r = runNative(bin, [f], { timeoutMs: limit, env });
    if (r.timedOut) return overtime;
    return r.status === 0 ? outcome({ json: String(r.stdout) })
      : outcome({ phase: 'run', message: r.error?.message || r.signal || 'exit ' + r.status, said: String(r.stderr) });
  };
  const prove = text => (bin.endsWith('.cjs') ? new Promise(done => {
    const me = w ||= new Worker(fileURLToPath(import.meta.url), { workerData: path.resolve(bin) });
    let over = false;                              // (removeAllListeners would also cut node's own hooks)
    const end = r => {
      if (over) return;
      over = true;
      clearTimeout(t);
      me.off('message', answer); me.off('error', fail); me.off('exit', gone);
      if (r.status !== 'done') { me.terminate(); w = null; }
      done(r);
    };
    const answer = r => end(outcome(r)), fail = e => end(outcome({ phase: 'run', message: String(e) }));
    const gone = code => fail('exit ' + code);
    const t = setTimeout(() => end(overtime), limit);
    me.on('message', answer);
    me.on('error', fail);
    me.on('exit', gone);
    me.postMessage({ text, budget: 1e9 });
  }) : native(text));

  const jobs = [];
  for (const f of fs.readdirSync(golden).filter(f => f.endsWith('.surf')).sort())
    if (names.test(f)) jobs.push({ name: f, m: readSurf(path.join(golden, f)).m });
  let i = 0;
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const own = `own_${i++}_${name}`;
    if (names.test(own)) jobs.push({ name: own, m: meshOf(F, c), F, c });
  }
  const count = {}, put = (kind, j, note = '') => {
    count[kind] = (count[kind] || 0) + 1;
    if (!QUIET.includes(kind)) console.log(kind, j.name, note);
  };
  let slow = 0;
  for (const j of jobs) {
    const t0 = performance.now(), r = await prove(surfText(j.m, 'surface'));
    slow = Math.max(slow, performance.now() - t0);
    if (r.status === 'limit') { put('no answer', j, r.reason); continue; }
    if (r.status !== 'done') { put('broke down', j, `${r.reason} ${r.detail}`); continue; }
    const tr = new Tracer();
    let out, q;
    try { out = JSON.parse(r.json); q = confirmed(j.m, out, j.c ? tr : { get: () => [] }); }
    catch (e) { put('cannot use', j, e.message); continue; }
    if (!q) { put('not proved', j, out.record.status); continue; }
    if (!q.flat) {
      const file = j.name.replace(/\.surf$/, '').replace(/\W/g, '_') + '.json';
      fs.writeFileSync(path.join(certs, file), JSON.stringify(certificateFile({}, j.m, out, q, '')));
    }
    if (!j.c) { put(q.flat ? 'golden flat' : 'golden', j); continue; }
    const n = computeAll(j.F, j.c);
    if (!n.ok) put('numeric failed', j, n.error);
    else if (n.flat !== q.flat) put('FLATNESS DIFFERS', j);
    else if (q.flat) put('flat agree', j);
    else if (!sameEdges(n, q)) put('EDGES DIFFER', j, `${n.E} ${q.E}`);
    else put(sameAngles(n, q) ? 'agree' : 'ANGLES DIFFER', j);
  }
  w?.terminate();
  const sum = kinds => kinds.reduce((s, k) => s + (count[k] || 0), 0);
  const bad = sum(FAILURES), good = sum(QUIET);
  console.log(JSON.stringify(count), `slowest ${(slow / 1000).toFixed(1)} s`);
  console.log(`${bad || !good ? 'FAILED' : 'ok'}: ${jobs.length} surfaces, ${good} as expected, ${bad} failures, `
    + `${jobs.length - good - bad} undecided`);
  return bad || !good ? 1 : 0;
}
if (!isMainThread) await serve();
else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2));
