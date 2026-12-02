// The scripts in tools/: the bundler, the exit codes of the checks, the development server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundle, codeOnly, staleness } from '../tools/build.mjs';
import { sameAngles } from '../tools/check-prover.mjs';
import { verdict } from '../tools/compare-cpp.mjs';
import { parseSurf } from '../tools/read-surf.mjs';
import { certificateFile, confirmed } from '../src/certify.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tool = f => path.join(ROOT, 'tools', f);
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/data/answers.json')));
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const script = (dir, name, text) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, `#!${process.execPath}\n${text}`, { mode: 0o755 });
  return f;
};
const run = (file, ...args) => spawnSync(process.execPath, [tool(file), ...args], { encoding: 'utf8' });

// ---- build.mjs ----
const pack = files => bundle('src/a.js', f => {
  if (files[f] === undefined) throw Object.assign(new Error(), { code: 'ENOENT' });
  return files[f];
});
test('modules are bundled; words in comments, strings and templates are left alone', () => {
  const { js, count } = pack({
    'src/a.js': `import { b as c, d } from './ui/b-1.js';
import * as B from './ui/b-1.js';
/*
import { x } from './nowhere.js';
export const y = 1;
*/
const t = \`
import { z } from './nowhere.js';
export \${[c].map(x => { return \`\${x}\`; })} \`, r = /['"\`/]export/.test(t), q = 8 / c / 2; // import
globalThis.result = [c, d(), B.b, t, r, q, '</script>', "export"];
`,
    'src/ui/b-1.js': 'export const b = [1, 2].length;\nexport function d() { return { import: 1 }.import; }\nexport class E {}\n',
  });
  assert.equal(count, 2);
  assert.ok(!/<\/script/.test(js));
  const ctx = vm.createContext({});
  vm.runInContext(js, ctx);
  const r = JSON.parse(JSON.stringify(ctx.result));
  const t = "\nimport { z } from './nowhere.js';\nexport 2 ";
  assert.deepEqual(r, [2, 1, 2, t, false, 2, '</script>', 'export']);
});
test('what the bundler cannot do is refused, with the place', () => {
  const refused = (text, re, more = {}) => assert.throws(() => pack({ 'src/a.js': text, ...more }), re);
  const b = { 'src/b.js': 'export const b = 1;\n' };
  refused('\nexport let x = 1;\n', /src\/a\.js:2: unhandled/);
  refused('\n\nexport default 3;\n', /src\/a\.js:3: unhandled/);
  refused('const x = 1;\nexport { x };\n', /src\/a\.js:2: unhandled/);
  refused('import b from "./b.js";\n', /src\/a\.js:1: unhandled/, b);
  refused("f(import('./b.js'));\n", /src\/a\.js:1: unhandled/, b);
  refused('export const x = 1, y = [2, 3];\n', /src\/a\.js:1: export one name/);
  refused("\nimport { c } from './b.js';\n", /src\/a\.js:2: src\/b\.js does not export c/, b);
  refused("\nimport { c } from './c.js';\n", /src\/a\.js:2: cannot read src\/c\.js \(ENOENT\)/);
  refused("import './b.js';\n", /import cycle through src\/a\.js/, { 'src/b.js': "import './a.js';\n" });
  refused('const x = `;\n', /src\/a\.js:1: template is not closed/);
  refused("\nconst x = 'a;\n", /src\/a\.js:2: string is not closed/);
  refused("const x = '<!--';\n", /<!--/);
  refused('const x = ;\n', /not valid JavaScript/);
  refused('return 1;\n}\n', /not valid JavaScript/);
});
test('blanking keeps length and lines', () => {
  const s = "a/*x\ny*/ = 'q\\'s' + /[/]\\//g + `t${`u${1}`}\nv`; // w\n", c = codeOnly(s, 'f');
  assert.equal(c.length, s.length);
  assert.equal(c.split('\n').length, s.split('\n').length);
  assert.ok(!/[xyqstuvw]/.test(c));
  assert.ok(/a/.test(c) && /1/.test(c));
});
test('the files the certifier was made from are compared', t => {
  const dir = scratch(t), sum = s => createHash('sha256').update(s).digest('hex'), files = {
    'dist/certify.cjs': 'js', 'dist/certify.wasm': 'wasm',
    'wasm/certify_wasm.cpp': 'w', 'cpp/tools/certify_surf.cpp': 'c', 'cpp/src/x.cpp': 'x',
  };
  for (const [f, s] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), s);
  }
  const list = Object.entries(files).map(([f, s]) => `${sum(s)}  ${f}\n`).join('');
  const look = (l = list, alex = path.join(dir, 'cpp')) => staleness(l, dir, alex).length;
  assert.equal(look(), 0);
  assert.equal(look('# toolchain: emcc 0.0.0\n' + list), 0);
  assert.equal(look(list, path.join(dir, 'none')), 2);
  assert.equal(look(list.slice(list.indexOf('\n') + 1)), 1);
  fs.writeFileSync(path.join(dir, 'cpp/src/x.cpp'), 'y');
  assert.equal(look(), 1);
  fs.writeFileSync(path.join(dir, 'wasm/certify_wasm.cpp'), 'y');
  fs.writeFileSync(path.join(dir, 'dist/certify.wasm'), 'y');
  assert.equal(look(), 3);
});
const built = ['certify.cjs', 'certify.wasm', 'certify.sources'].every(f => fs.existsSync(path.join(ROOT, 'dist', f)));
test('the page is built, twice the same', { skip: !built && 'the certifier is not built' }, t => {
  const dir = scratch(t), outs = ['a.html', 'b.html'].map(f => path.join(dir, f));
  for (const o of outs) { const r = run('build.mjs', '--stale', o); assert.equal(r.status, 0, r.stderr); }
  const [a, b] = outs.map(o => fs.readFileSync(o, 'utf8'));
  assert.ok(a === b);
  assert.ok(a.includes('id="certify-wasm"') && !a.includes('__VERSION__') && !/src="src\//.test(a));
  assert.equal(a.match(/<script/g).length, a.match(/<\/script>/g).length);
  const bad = run('build.mjs', '--what');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^build: usage/);
});

// ---- the checks ----
test('check-prover: a wrong or missing answer is a failure', t => {
  const dir = scratch(t), golden = path.join(dir, 'golden');
  fs.mkdirSync(golden);
  const check = (text, only = '^own_[0-4]_') => run('check-prover.mjs', script(dir, 'bin', text), golden, dir, '20', only);
  const wrong = check('console.log(JSON.stringify({ record: { status: "flat-certified", order: [] } }));');
  assert.match(wrong.stdout, /FLATNESS DIFFERS[^]*FAILED: 5 surfaces, 3 as expected, 2 failures, 0 undecided/);
  assert.equal(wrong.status, 1);
  const crash = check('process.exit(3);');
  assert.match(crash.stdout, /broke down[^]*FAILED: 5 surfaces, 0 as expected, 5 failures/);
  assert.equal(crash.status, 1);
  assert.equal(check('console.log("{}");').status, 1);
  assert.equal(check('', 'no such name').status, 1);
  assert.equal(run('check-prover.mjs').status, 2);
  const good = check('console.log(JSON.stringify({ record: { status: "flat-certified", order: [] } }));', '^own_[01]_');
  assert.match(good.stdout, /\nok: 2 surfaces/);
  assert.equal(good.status, 0);
});
test('check-prover: equal angles', () => {
  const r = (...list) => ({ edges: list.map(([n, theta]) => ({ pieces: Array(n), theta })) });
  assert.ok(sameAngles(r([1, 2], [2, 1]), r([2, 1], [1, 2 + 1e-8])));
  assert.ok(!sameAngles(r([1, 2], [1, 2], [1, 1]), r([1, 2], [1, 1], [1, 1])));
  assert.ok(!sameAngles(r([1, 2]), r([1, 2.001])));
  assert.ok(!sameAngles(r([1, 2]), r([1, 2], [1, 2])));
});
test('compare-cpp: a different or missing answer is a failure', t => {
  const dir = scratch(t), golden = path.join(dir, 'golden');
  fs.mkdirSync(golden);
  const compare = (record, only = '^own_[0-4]_') => run('compare-cpp.mjs', script(dir, 'bin', `
const fs = require('node:fs'), [, log, file] = process.argv.slice(2);
const name = /^name (.*)/.exec(fs.readFileSync(file, 'utf8'))[1], rec = ${record};
if (rec) fs.appendFileSync(log, JSON.stringify({ name, ...rec }) + '\\n');`), golden, dir, '20', only);
  const wrong = compare('{ status: "certified", face_sizes: [4, 3, 3, 3, 3, 3, 3, 3] }');
  assert.match(wrong.stdout, /DIFFERENT[^]*FAILED: 3 surfaces, 0 the same, 3 different/);
  assert.equal(wrong.status, 1);
  assert.equal(compare('null').status, 1);
  assert.equal(compare('{ status: "error bad" }').status, 1);
  const good = compare('{ status: "flat-certified" }', '^own_1_');
  assert.match(good.stdout, /\nok: 1 surfaces, 1 the same/, good.stderr);
  assert.equal(good.status, 0);
  assert.equal(run('compare-cpp.mjs', 'x').status, 2);
  assert.equal(verdict({ status: 'flat' }, { status: 'flat-uncertified no' }), 'undecided');
  assert.equal(verdict({ status: 'stall' }, { status: 'certified', face_sizes: [3] }), 'DIFFERENT');
});
test('read-surf: what is missing is named', () => {
  const { surf } = Object.values(DATA)[0];
  assert.throws(() => parseSurf(surf.replace(/^twin .*\n/m, '')), /no line "twin/);
  assert.throws(() => parseSurf(surf.replace(/^N .*\n/m, 'N 7\n')), /N has to be even/);
  assert.throws(() => parseSurf(surf.split('\n').slice(0, -5).join('\n')), /positions are missing/);
});

test('check-certificate: a malformed file does not end the run', t => {
  const dir = scratch(t), put = (f, s) => { f = path.join(dir, f); fs.writeFileSync(f, s); return f; };
  const { surf, answer } = Object.values(DATA).find(d => d.answer.record.proof === 'interval');
  const { m } = parseSurf(surf), cert = certificateFile({}, m, answer, confirmed(m, answer, { get: () => [] }), '');
  const good = put('good.json', JSON.stringify(cert));
  const check = (...a) => {
    const r = spawnSync(process.execPath, [tool('check-certificate.mjs'), ...a], { encoding: 'utf8' });
    assert.equal(r.stderr, '');
    return r;
  };
  assert.equal(check('--controls', good).status, 0);
  const bad = [
    put('1.json', 'no json'), put('2.json', '[1]'), put('3.json', '{"interval_proof": {}}'), put('4.json', '"interval_proof"'),
    put('5.json', JSON.stringify({ ...cert, surface: 'N 8' })), put('6.json', JSON.stringify({ ...cert, flips: [-1] })),
    put('7.json', Buffer.from([0xff, 0xfe, 0])), path.join(dir, 'missing.json'),
    put('8.json', JSON.stringify({ ...cert, interval_proof: { ...cert.interval_proof, coordinates: 3 } })),
  ];
  const r = check(...bad, good);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.match(/MALFORMED|REFUSED/g).length, bad.length);
  assert.match(r.stdout, /good\.json confirmed[^]*\n1 confirmed, 0 altered certificates refused, 9 bad\n$/);
});
test('serve: types, no caching, nothing outside, a quiet end', { timeout: 20000 }, async t => {
  const p = spawn(process.execPath, [tool('serve.mjs'), '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => p.kill('SIGKILL'));
  let err = '';
  p.stderr.on('data', d => { err += d; });
  const port = await new Promise(r => { p.stdout.once('data', d => r(/:(\d+)\//.exec(d)[1])); });
  const get = at => new Promise((done, fail) => {     // (fetch would tidy the path first)
    const headers = { 'If-Modified-Since': new Date().toUTCString() };
    http.get({ host: '127.0.0.1', port, path: at, headers }, r => { r.resume(); r.on('end', () => done(r)); }).on('error', fail);
  });
  const types = { '/src/bi.js': 'text/javascript', '/package.json': 'application/json', '/': 'text/html; charset=utf-8' };
  for (const [f, type] of Object.entries(types)) {
    const r = await get(f);
    assert.deepEqual([r.statusCode, r.headers['content-type'], r.headers['cache-control']], [200, type, 'no-store']);
  }
  if (built) assert.equal((await get('/dist/certify.wasm')).headers['content-type'], 'application/wasm');
  const outside = ['/../../../../../../etc/hosts', '/%2e%2e/%2e%2e/etc/hosts', '/..%2f..%2fREADME.md'];
  for (const f of [...outside, '/.git/HEAD', '/src/%2e%2e/.git/HEAD'])
    assert.equal((await get(f)).statusCode, 404, f);
  const end = new Promise(r => { p.on('exit', r); });
  err = '';
  p.kill('SIGINT');
  assert.equal(await end, 0);
  assert.equal(err, '');
});
