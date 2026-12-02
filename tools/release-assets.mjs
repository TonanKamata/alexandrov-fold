// Collect the files to attach to a release: the built page, the WebAssembly certifier, the
// corresponding source of the libraries in it (LGPL v3, section 4; see THIRD-PARTY-NOTICES.md),
// and the license, the notices and the license texts (LICENSE, THIRD-PARTY-NOTICES.md and
// licenses/*, the list in src/licenses.js), so that certify.wasm and certify.cjs, which do not
// carry the texts themselves, are never offered without them.
//   node tools/release-assets.mjs [out-dir]        default: release/v<version>
// The library archives come from third_party/src/ and are checked against wasm/SHA256SUMS; the
// page is checked against the version in package.json. Upload every file of out-dir, including
// those in out-dir/licenses/ (the assets of a release have no directories; the texts keep their
// names, which differ from the others), e.g.
//   gh release create v<version> $(find release/v<version> -type f)
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LICENSE_FILES } from '../src/licenses.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const out = process.argv[2] ?? join(ROOT, 'release', `v${version}`);
const fail = msg => { console.error(msg); process.exit(1); };
const sha256 = p => createHash('sha256').update(readFileSync(p)).digest('hex');

const cff = readFileSync(join(ROOT, 'CITATION.cff'), 'utf8').match(/^version: *"?([^"\s]+)"?\s*$/m);
if (cff?.[1] !== version) fail(`CITATION.cff has version ${cff?.[1]}, package.json ${version}: update CITATION.cff`);

const files = [];
for (const line of readFileSync(join(ROOT, 'wasm/SHA256SUMS'), 'utf8').split('\n')) {
  const m = line.match(/^([0-9a-f]{64}) {2}(\S+\.tar\.xz)$/);
  if (!m) continue;
  const p = join(ROOT, 'third_party/src', m[2]);
  if (!existsSync(p)) fail(`${p} is missing: put the official archive there (see THIRD-PARTY-NOTICES.md)`);
  if (sha256(p) !== m[1]) fail(`${p} does not match wasm/SHA256SUMS`);
  files.push(p);
}
if (files.length !== 3) fail(`wasm/SHA256SUMS lists ${files.length} archives, expected GMP, MPFR and FLINT`);
for (const f of readdirSync(join(ROOT, 'wasm')).filter(f => f.endsWith('.patch'))) files.push(join(ROOT, 'wasm', f));

const page = join(ROOT, 'dist/alexandrov-fold.html');
for (const f of ['dist/alexandrov-fold.html', 'dist/certify.cjs', 'dist/certify.wasm'])
  if (!existsSync(join(ROOT, f))) fail(`${f} is missing: run wasm/build.sh and npm run build first`);
if (!readFileSync(page, 'utf8').includes(`alexandrov-fold ${version}\n`))
  fail(`dist/alexandrov-fold.html was not built for version ${version}: run npm run build`);
files.push(page, join(ROOT, 'dist/certify.cjs'), join(ROOT, 'dist/certify.wasm'));

// the license texts, with their paths relative to the root (licenses/ stays a subdirectory)
const texts = LICENSE_FILES.map(f => {
  if (!existsSync(join(ROOT, f))) fail(`${f} is missing: a release has to carry the license texts`);
  return f;
});
const inLicenses = readdirSync(join(ROOT, 'licenses')).map(f => 'licenses/' + f);
const unlisted = inLicenses.filter(f => !texts.includes(f));
if (unlisted.length) fail(`not in src/licenses.js: ${unlisted.join(', ')}`);

const names = [...files.map(p => p.split('/').pop()), ...texts];
if (new Set(names).size !== names.length) fail('two release files have the same name');
mkdirSync(join(out, 'licenses'), { recursive: true });
for (const p of files) copyFileSync(p, join(out, p.split('/').pop()));
for (const f of texts) copyFileSync(join(ROOT, f), join(out, f));
console.log(`${names.length} files in ${out}:`);
for (const n of names) console.log('  ' + n);
