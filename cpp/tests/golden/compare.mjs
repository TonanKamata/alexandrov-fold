// Golden certificates of the certifier.
const USAGE = `Golden certificates of the certifier.

  node compare.mjs CERTIFY_SURF [--write | --auto]

Runs CERTIFY_SURF on surf/*.surf and compares each record with certificates.jsonl: the
status, face sizes, numbers of faces and edges, Euler characteristic, field degree and
minimal polynomial exactly, the squared distances D of all vertex pairs to a relative
error of 1e-9 (D of a convex polyhedron determines it up to congruence), and for a flat
surface the order of the vertices and the squared side lengths exactly. The method, the
flips, the working precision and the times are not compared. After a successful run every
golden field is altered once to check that the comparison notices it. CERTIFY_SURF is run
with PROOF=field, so that all of them have a number field.
--auto runs it with PROOF=auto, its default: on the inputs of interval.txt, and on no other,
the certificate has to be the interval one, which has no field degree and minimal polynomial;
everything else is compared as above.
--write replaces certificates.jsonl by the records of this run; do that only when a change
of the certificates is intended and explained (a new choice of theta changes the minimal
polynomial, for instance, but not D). Node.js only. Env BUDGET as in certify_surf.`;
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(HERE, 'certificates.jsonl');
const INTERVAL = path.join(HERE, 'interval.txt');
const FIELD = ['field_degree', 'minpoly'];
const EXACT = ['status', 'face_sizes', 'n_faces', 'n_edges', 'euler', 'field_degree', 'minpoly', 'order', 'side2'];
const TOL = 1e-9;

function fail(msg) {
  process.stderr.write(msg + '\n');
  process.exit(1);
}

// Integers beyond 2^53 (coefficients of minimal polynomials) are read exactly, as BigInt.
const parse = text => JSON.parse(text, (k, v, ctx) =>
  typeof v === 'number' && !Number.isSafeInteger(v) && /^-?\d+$/.test(ctx.source) ? BigInt(ctx.source) : v);

function equal(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

// A number as the golden file writes it: the shortest digits that give it back, with ".0"
// on whole numbers and an exponent below 1e-4 and from 1e16 on.
function floatText(x) {
  if (!Number.isFinite(x)) throw new RangeError(`not finite: ${x}`);
  const [m, e] = x.toExponential().split('e');
  const exp = Number(e);
  if (exp < -4 || exp >= 16) return `${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  const s = String(x);
  return /[.e]/.test(s) ? s : s + '.0';
}

function dumps(v, floats = false) {
  if (Array.isArray(v)) return '[' + v.map(x => dumps(x, floats)).join(', ') + ']';
  if (v !== null && typeof v === 'object') {
    return '{' + Object.entries(v).map(([k, x]) => `${dumps(k)}: ${dumps(x, floats || k === 'D')}`).join(', ') + '}';
  }
  if (typeof v === 'number') return floats ? floatText(v) : String(v);
  if (typeof v === 'string') return JSON.stringify(v).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  if (typeof v === 'bigint') return String(v);
  return JSON.stringify(v);
}

function reduced(rec) {
  const out = { name: rec.name };
  for (const k of EXACT) if (k in rec) out[k] = rec[k];
  if ('D' in rec) out.D = Object.fromEntries(Object.entries(rec.D).map(([k, v]) => [k, Number(v.toPrecision(13))]));
  return out;
}

function differences(want, got) {
  const skip = got.proof === 'interval' ? FIELD : [];
  const bad = EXACT.filter(k => !skip.includes(k) && !equal(want[k], got[k]));
  const a = want.D, b = got.D;
  const keys = x => Object.keys(x).sort().join('\n');
  if ((a === undefined) !== (b === undefined) || (a !== undefined && keys(a) !== keys(b))) bad.push('D keys');
  else if (a !== undefined && !Object.keys(a).every(k => Math.abs(a[k] - b[k]) <= TOL * Math.abs(a[k]))) bad.push('D');
  return bad;
}

function run(exe, proof) {
  const dir = path.join(HERE, 'surf');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.surf')).sort().map(f => path.join(dir, f));
  const env = { BUDGET: '300', ...process.env, PROOF: proof };
  const out = spawnSync(exe, files, { env, encoding: 'utf8', maxBuffer: 1 << 30 });
  if (out.error) fail(`FAIL: ${out.error.message}`);
  process.stderr.write(out.stderr);
  if (out.status) fail(`FAIL: certify_surf exited with ${out.status}`);
  const recs = out.stdout.split('\n').filter(l => l.length).map(parse);
  if (recs.length !== files.length) fail(`FAIL: ${recs.length} records for ${files.length} inputs`);
  return new Map(recs.map(r => [r.name, r]));
}

// Copies of a golden record, each with one compared field changed.
function* altered(want, got) {
  const skip = got.proof === 'interval' ? FIELD : [];
  for (const k of EXACT) {
    if (k in want && !skip.includes(k)) {
      const w = structuredClone(want), v = w[k];
      w[k] = Array.isArray(v) ? [...v.slice(0, -1), null] : typeof v === 'number' ? v + 1 : typeof v === 'bigint' ? v + 1n : v + 'x';
      yield w;
    }
  }
  for (const k of Object.keys(want.D || {})) {
    const w = structuredClone(want);
    w.D[k] *= 1 + 1e-6;
    yield w;
  }
}

function main(argv) {
  const exe = argv[0];
  if (!exe) {
    console.log(USAGE);
    return 2;
  }
  const auto = argv.slice(1).includes('--auto');
  const got = run(exe, auto ? 'auto' : 'field');
  const names = m => [...m.keys()].sort();
  if (argv.slice(1).includes('--write')) {
    const bad = names(got).filter(n => !['certified', 'flat-certified'].includes(got.get(n).status));
    if (bad.length) fail('not written, no certificate for: ' + bad.join(' '));
    fs.writeFileSync(GOLDEN, names(got).map(n => dumps(reduced(got.get(n))) + '\n').join(''));
    console.log(`wrote ${got.size} records`);
    return 0;
  }
  const want = new Map(fs.readFileSync(GOLDEN, 'utf8').split('\n').filter(l => l.length).map(parse).map(r => [r.name, r]));
  let failed = 0;
  for (const n of [...new Set([...want.keys(), ...got.keys()])].sort()) {
    const bad = !want.has(n) || !got.has(n) ? [got.has(n) ? 'no golden record' : 'no output'] : differences(want.get(n), got.get(n));
    if (bad.length) {
      failed++;
      console.log(`FAIL ${n}: ${bad.join(', ')}`);
    }
  }
  const byInterval = new Set(names(got).filter(n => got.get(n).proof === 'interval'));
  const expected = new Set(auto ? fs.readFileSync(INTERVAL, 'utf8').split(/\s+/).filter(Boolean) : []);
  const mismatch = [...new Set([...byInterval, ...expected])].filter(n => byInterval.has(n) !== expected.has(n)).sort();
  if (mismatch.length) fail('FAIL: proved by intervals, or not, against interval.txt: ' + mismatch.join(' '));
  if (failed) fail(`FAIL: ${failed} of ${want.size} inputs differ`);
  let tried = 0, missed = 0;
  for (const [n, w] of want) {
    for (const x of altered(w, got.get(n))) {
      tried++;
      if (!differences(x, got.get(n)).length) missed++;
    }
  }
  if (missed) fail(`FAIL: ${missed} of ${tried} altered records not noticed`);
  console.log(`${want.size} certificates agree; ${tried} altered records all noticed`);
  return 0;
}

// --round-trip: write the golden file again from itself (a check of dumps, not of the certifier)
if (process.argv[2] === '--round-trip') {
  const text = fs.readFileSync(GOLDEN, 'utf8');
  const again = text.split('\n').filter(l => l.length).map(l => dumps(reduced(parse(l))) + '\n').join('');
  console.log(again === text ? 'same' : 'different');
  process.exitCode = again === text ? 0 : 1;
} else {
  process.exitCode = main(process.argv.slice(2));
}
