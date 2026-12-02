// Collect the files to attach to a release: the built page, the WebAssembly certifier, the
// corresponding source of the libraries in it (LGPL v3, section 4; see THIRD-PARTY-NOTICES.md),
// and the license, the notices and the license texts (LICENSE, THIRD-PARTY-NOTICES.md and
// licenses/*, the list in src/licenses.js), so that certify.wasm and certify.cjs, which do not
// carry the texts themselves, are never offered without them.
//   node tools/release-assets.mjs [out-dir]        default: release/v<version>
// The library archives come from third_party/src/ and are checked against wasm/SHA256SUMS. Nothing
// is written unless the working copy is clean and HEAD carries the tag v<version>, the page was
// built for that version without --stale, dist/certify.sources matches the files in wasm/ and cpp/
// of this tree (the variable ALEX is not used here), and CITATION.cff and README.md (if it states
// "version X.Y.Z") name the version of package.json. Upload every file of out-dir, including
// those in out-dir/licenses/ (the assets of a release have no directories; the texts keep their
// names, which differ from the others), e.g.
//   gh release create v<version> $(find release/v<version> -type f)
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LICENSE_FILES } from '../src/licenses.js';
import { STALE_MARK, staleness } from './build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const out = process.argv[2] ?? join(ROOT, 'release', `v${version}`);
const fail = msg => { console.error(msg); process.exit(1); };
const sha256 = p => createHash('sha256').update(readFileSync(p)).digest('hex');

const git = (...args) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (r.error || r.status === null) fail(`git ${args[0]} could not be run: ${r.error?.message ?? r.signal}`);
  return r;
};
const status = git('status', '--porcelain');
if (status.status !== 0) fail(`git status failed (${status.stderr.trim()}): the release is made from a git working copy`);
if (status.stdout !== '') fail(`the working copy has changes; commit or remove them first:\n${status.stdout.trimEnd()}`);
const tag = git('describe', '--exact-match', '--tags', 'HEAD');
if (tag.status !== 0 || tag.stdout.trim() !== `v${version}`)
  fail(`HEAD has the tag ${tag.status === 0 ? tag.stdout.trim() : '(none)'}, not v${version}: tag the commit of the release`);

const cff = readFileSync(join(ROOT, 'CITATION.cff'), 'utf8').match(/^version: *"?([^"\s]+)"?\s*$/m);
if (cff?.[1] !== version) fail(`CITATION.cff has version ${cff?.[1]}, package.json ${version}: update CITATION.cff`);
const readme = join(ROOT, 'README.md');
const stated = existsSync(readme) ? [...readFileSync(readme, 'utf8').matchAll(/\bversion (\d+\.\d+\.\d+)\b/g)].map(m => m[1]) : [];
const other = stated.filter(v => v !== version);
if (other.length) fail(`README.md states version ${other.join(', ')}, package.json ${version}: update README.md`);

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
for (const f of ['dist/alexandrov-fold.html', 'dist/certify.cjs', 'dist/certify.wasm', 'dist/certify.sources'])
  if (!existsSync(join(ROOT, f))) fail(`${f} is missing: run wasm/build.sh and npm run build first`);
const html = readFileSync(page, 'utf8');
if (!html.includes(`alexandrov-fold ${version}\n`))
  fail(`dist/alexandrov-fold.html was not built for version ${version}: run npm run build`);
if (html.includes(STALE_MARK)) fail('dist/alexandrov-fold.html was built with --stale: run wasm/build.sh and npm run build');
// the sources of this tree, whatever ALEX says: the release is of this tree
const wrong = staleness(readFileSync(join(ROOT, 'dist/certify.sources'), 'utf8'), ROOT, join(ROOT, 'cpp'));
if (wrong.length) fail(`dist/certify.sources: ${wrong.join('; ')}: run wasm/build.sh and npm run build`);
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
