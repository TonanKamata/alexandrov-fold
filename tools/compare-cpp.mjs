// Compare the numeric face structure with the exact results of certify_surf (C++).
// usage: node tools/compare-cpp.mjs PATH/certify_surf PATH/golden/surf WORKDIR [SECONDS [REGEXP]]
//        (REGEXP: the surfaces with these names only)
// Exit status 1 if a structure differs, if certify_surf breaks down, or if nothing was compared.
// Surfaces without an answer within the time limit, or that C++ does not certify, are undecided.
// The numeric method may refuse the surfaces in BEYOND; a refusal anywhere else counts as different.
import fs from 'node:fs';
import path from 'node:path';
import * as M from '../src/model.js';
import { meshOf, flatRim, applyFlips } from '../src/surface.js';
import * as BI from '../src/bi.js';
import { FLAT_TOL, faceInfo } from '../src/solve.js';
import { surfText } from '../src/certify.js';
import { readSurf } from './read-surf.mjs';
import { runNative } from './run-native.mjs';
import { gluings } from './gluings.js';

// The result of compute() in src/solve.js, for a surface without polygons.
function numeric(m) {
  const R = BI.solveAll(BI.fromMesh(m), (A, al) => flatRim(applyFlips(m.clone(), A.log), BI.theta(A, al)));
  if (!R.ok) return { status: R.error, t: R.t };
  if (R.flat) return { status: 'flat' };
  const edges = [];
  let margin = 9, gap = 0;
  BI.theta(R.M, R.geom.al).forEach((x, h) => {
    if (Math.PI - x > FLAT_TOL) { edges.push({ h }); margin = Math.min(margin, Math.PI - x); }
    else gap = Math.max(gap, Math.abs(Math.PI - x));
  });
  return { status: 'ok', sizes: faceInfo(applyFlips(m.clone(), R.M.log), edges).faceSizes.join(','), margin, gap };
}

const BEYOND = new Set(['box_1x1x65536']);         // its angles are beyond double precision

// same | DIFFERENT | undecided
export function verdict(js, cpp) {
  const flat = cpp?.status === 'flat-certified';
  if (!flat && cpp?.status !== 'certified') return 'undecided';
  if (js.status === 'flat' || flat) return js.status === 'flat' && flat ? 'same' : 'DIFFERENT';
  const sizes = cpp.face_sizes.slice().sort((a, b) => a - b).join(',');
  return js.status === 'ok' && js.sizes === sizes ? 'same' : 'DIFFERENT';
}

function main([bin, golden, work, seconds = '60', only = '']) {
  const limit = 1000 * +seconds, names = new RegExp(only);
  if (!work || !(limit > 0)) {
    console.error('usage: node tools/compare-cpp.mjs PATH/certify_surf PATH/golden/surf WORKDIR [SECONDS [REGEXP]]');
    return 2;
  }
  fs.mkdirSync(work, { recursive: true });
  const jobs = [];
  for (const f of fs.readdirSync(golden).filter(f => f.endsWith('.surf')).sort()) {
    const file = path.join(golden, f);
    if (names.test(f)) jobs.push({ file, group: 'golden', ...readSurf(file) });
  }
  let i = 0;
  for (const { F, doc, name } of gluings()) {
    const c = M.check(doc);
    if (!c.ok) continue;
    const m = meshOf(F, c), own = `own_${i++}_${name.replace(/[^A-Za-z0-9]+/g, '_')}`;
    if (m.nv < 4 || !names.test(own)) continue;
    const file = path.join(work, own + '.surf');
    fs.writeFileSync(file, surfText(m, own));
    jobs.push({ file, group: 'own', name: own, m });
  }
  const log = path.join(work, 'cpp.jsonl');
  fs.writeFileSync(log, '');
  // one process per file with a time limit, so that one slow input does not block the rest
  const slow = new Set(), broken = [];
  for (const j of jobs) {
    const r = runNative(bin, ['--log', log, j.file], { timeoutMs: limit, killSignal: 'SIGKILL', stdio: 'ignore' });
    if (r.timedOut) slow.add(j.name);
    else if (r.error || r.status !== 0) { broken.push(j.name); console.log('certify_surf', r.signal || (r.status ?? r.error?.message), j.name); }
  }
  const cpp = new Map();
  for (const l of fs.readFileSync(log, 'utf8').split('\n')) if (l) { const r = JSON.parse(l); cpp.set(r.name, r); }
  for (const { name } of jobs) {
    const r = cpp.get(name);
    if (slow.has(name) || broken.includes(name) || (r && !/^error\b/.test(r.status))) continue;
    broken.push(name);
    console.log('certify_surf', r ? r.status : 'wrote no record', name);
  }
  const tally = new Map(), count = { same: 0, DIFFERENT: 0, undecided: 0 }, t0 = Date.now();
  let margin = 9, gap = 0;
  for (const j of jobs) {
    const r = numeric(j.m), c = slow.has(j.name) ? null : cpp.get(j.name);
    const refused = r.status === 'accuracy' && BEYOND.has(j.name), v = refused ? 'undecided' : verdict(r, c);
    if (r.status === 'ok') { margin = Math.min(margin, r.margin); gap = Math.max(gap, r.gap); }
    count[v]++;
    const k = `${j.group} js=${r.status} cpp=${slow.has(j.name) ? 'timeout' : `${c?.status}/${c?.method}`} ${v}`;
    if (!tally.has(k)) tally.set(k, []);
    tally.get(k).push(v === 'same' ? j.name : `${j.name} js=${r.sizes} cpp=${c?.face_sizes} margin=${r.margin} t=${r.t}`);
  }
  for (const [k, list] of tally) {
    console.log(list.length, k);
    if (k.endsWith('same')) continue;
    for (const x of k.endsWith('DIFFERENT') ? list : list.slice(0, 6)) console.log('   ' + x.slice(0, 300));
  }
  console.log('smallest pi-theta of an edge', margin, 'largest of a non-edge', gap, 'ms', Date.now() - t0);
  const failed = count.DIFFERENT || broken.length || !count.same;
  console.log(`${failed ? 'FAILED' : 'ok'}: ${jobs.length} surfaces, ${count.same} the same, ${count.DIFFERENT} different, `
    + `${count.undecided} undecided, certify_surf broke down on ${broken.length}`);
  return failed ? 1 : 0;
}
const direct = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
if (direct) process.exitCode = main(process.argv.slice(2));
