// Bundle index.html and src/ into one file that works offline (file://).
//   node tools/build.mjs [--stale] [out.html]        default: dist/alexandrov-fold.html
// The version in package.json replaces __VERSION__ in the page and in the modules.
// --stale: go on although the certifier was not made from the present files in wasm/; the page
// then carries STALE_MARK, and tools/release-assets.mjs refuses it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { LICENSE_FILES } from '../src/licenses.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const STALE_MARK = '<!-- built with --stale: not for a release -->';
const ENTRY = 'src/ui/main.js';
const name = f => '$' + f.replace(/^src\//, '').replace(/\.js$/, '').replace(/\W/g, '_');
const at = (file, src, i) => `${file}:${src.slice(0, i).split('\n').length}`;

// The source with the insides of comments, strings, templates and regular expressions blanked out
// (same length, same lines), so that what is found in the rest is code.
export function codeOnly(src, file) {
  const out = src.split(''), braces = [];          // braces: for each open {, does it belong to a template?
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  const stop = (i, what) => { throw new Error(`${at(file, src, i)}: ${what} is not closed`); };
  // the text of a template from i on: to its end, or to the next ${
  const template = i => {
    let j = i;
    while (j < src.length && src[j] !== '`' && !(src[j] === '$' && src[j + 1] === '{')) j += src[j] === '\\' ? 2 : 1;
    if (j >= src.length) stop(i, 'template');
    blank(i, j);
    if (src[j] === '`') return j + 1;
    braces.push(true);
    return j + 2;
  };
  let word = '';                                   // the last token: decides what a slash means
  for (let i = 0; i < src.length;) {
    const c = src[i], d = src[i + 1];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && (d === '/' || d === '*')) {
      let j = src.indexOf(d === '/' ? '\n' : '*/', i + 2);
      if (j < 0) { if (d === '*') stop(i, 'comment'); j = src.length; } else if (d === '*') j += 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (src[j] !== c) { if (j >= src.length || src[j] === '\n') stop(i, 'string'); j += src[j] === '\\' ? 2 : 1; }
      blank(i + 1, j);
      i = j + 1;
      word = 'value';
      continue;
    }
    if (c === '`') { i = template(i + 1); word = 'value'; continue; }
    if (c === '}' && braces.pop()) { i = template(i + 1); word = 'value'; continue; }
    const keyword = /^(?:return|typeof|case|in|of|do|else|void|delete|throw|new|instanceof|await|yield)$/.test(word);
    if (c === '/' && (keyword || !/^[\w$\])}]/.test(word))) {
      let j = i + 1;
      for (let set = false; set || src[j] !== '/'; j++) {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') set = true;
        else if (src[j] === ']') set = false;
        if (j >= src.length || src[j] === '\n') stop(i, 'regular expression');
      }
      blank(i + 1, j);
      i = j + 1;
      word = 'value';
      continue;
    }
    if (c === '{') braces.push(false);
    word = /^[\w$]+/.exec(src.slice(i, i + 64))?.[0] || c;
    i += word.length;
  }
  return out.join('');
}

// The modules from the entry on.  Each becomes a function returning its exports; exported
// bindings must not be reassigned.  read(file): its text.
export function bundle(entry, read) {
  const done = new Map(), open = new Set(), names = new Map(), parts = [];
  function add(f, from) {
    if (done.has(f)) return done.get(f);
    if (open.has(f)) throw new Error(`${from}: import cycle through ${f}`);
    if (names.has(name(f))) throw new Error(`${f} and ${names.get(name(f))} get the same name in the bundle`);
    names.set(name(f), f);
    open.add(f);
    let src;
    try { src = read(f); } catch (e) { throw new Error(`${from}: cannot read ${f} (${e.code || e.message})`); }
    const code = codeOnly(src, f), exps = [], handled = new Set(), edits = [];
    const bad = (i, why) => { throw new Error(`${at(f, src, i)}: ${why}`); };
    for (const x of src.matchAll(/^import\s+(?:(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))\s+from\s+)?'(\.\.?\/[\w./-]+)';?/gm)) {
      const [all, list, star, path] = x, i = x.index;
      if (!code.startsWith('import', i)) continue;   // in a comment or a template
      handled.add(i);
      const d = posix.join(posix.dirname(f), path), there = add(d, at(f, src, i));
      let to = '';
      if (star) to = `const ${star} = ${name(d)};`;
      else if (list !== undefined) {
        if (/\/[/*]/.test(list)) bad(i, 'a comment inside an import');
        for (const n of list.split(',').map(n => n.trim().split(/\s/)[0]))
          if (n && !there.includes(n)) bad(i, `${d} does not export ${n}`);
        to = `const {${list.replace(/([\w$]+)\s+as\s+([\w$]+)/g, '$1: $2')}} = ${name(d)};`;
      }
      edits.push([i, i + all.length, to + '\n'.repeat(all.split('\n').length - to.split('\n').length)]);
    }
    const decl = /^export\s+(?=(?:(?:async\s+)?function(?:\s*\*\s*|\s+)([\w$]+)|class\s+([\w$]+)|(const)\s+([\w$]+)))/gm;
    for (const x of code.matchAll(decl)) {
      const i = x.index, start = i + x[0].length;
      if (x[3]) {                                  // up to the semicolon: one name only
        let depth = 0;
        for (let k = start; k < code.length && depth >= 0; k++) {
          const c = code[k];
          if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
          else if (c === ';' && !depth) break;
          else if (c === ',' && !depth) bad(i, 'export one name per const');
        }
      }
      handled.add(i);
      exps.push(x[1] || x[2] || x[4]);
      edits.push([i, start, '']);
    }
    // the plain forms above are the only ones this bundler knows: anything else is refused
    for (const x of code.matchAll(/(?<![.\w$])(?:import|export)(?![\w$])(?!\s*:)/g))
      if (!handled.has(x.index)) bad(x.index, 'unhandled import or export');
    for (const [a, b, to] of edits.sort((x, y) => y[0] - x[0])) src = src.slice(0, a) + to + src.slice(b);
    parts.push(`// ${f}\nconst ${name(f)} = (() => {\n${src}\nreturn { ${exps.join(', ')} };\n})();`);
    open.delete(f);
    done.set(f, exps);
    return exps;
  }
  add(entry, 'entry');
  const js = parts.join('\n').replace(/<\/script/gi, '<\\/script');
  if (js.includes('<!--')) throw new Error('"<!--" in a module: it would change how the page is parsed');
  try { new vm.Script(`'use strict';(() => {\n${js}\n})`, { filename: 'bundle' }); }
  catch (e) { throw new Error('the bundle is not valid JavaScript: ' + String(e.stack).split('\n').slice(0, 3).join(' ')); }
  return { js, count: done.size };
}

// Compare the files with dist/certify.sources (wasm/build.sh): the list of what is wrong. Every
// file the certifier was built from has to be present and unchanged, so that the page corresponds
// to the source code it names. Lines starting with '#' (the toolchain, i.e. the first line of
// emcc --version) are a record only and are skipped on purpose: building the page does not need
// Emscripten, and the checksums of dist/certify.* already tie the page to the files that were built.
export function staleness(list, root, alex) {
  const wrong = [];
  for (const line of list.trim().split('\n')) {
    if (line.startsWith('#')) continue;
    const [, sum, f] = /^([0-9a-f]{64}) [ *](.+)$/.exec(line) || [];
    if (!f) { wrong.push('unreadable line: ' + line); continue; }
    const file = f.startsWith('cpp/') ? join(alex, f.slice(4)) : join(root, f);
    if (!existsSync(file)) { wrong.push(f + ' is missing'); continue; }
    if (createHash('sha256').update(readFileSync(file)).digest('hex') === sum) continue;
    wrong.push(f + (f.startsWith('dist/') ? ' is not the file that was built' : ' has changed since the build'));
  }
  for (const f of ['dist/certify.cjs', 'dist/certify.wasm', 'wasm/certify_wasm.cpp', 'cpp/tools/certify_surf.cpp'])
    if (!list.includes(`  ${f}\n`)) wrong.push(f + ' is not listed');
  return wrong;
}

// The license texts travel inside the page as well (the menu item "Licenses" shows them): the
// page contains GMP, MPFR and FLINT (LGPL v3), which requires the notices and the license texts
// with every copy (the list is in src/licenses.js).
const REPO_URL = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).repository.url.replace(/\.git$/, '');
function licenses(version) {
  const head = `alexandrov-fold ${version}\nSource code: ${REPO_URL}/tree/v${version}\n`
    + 'The source of this page and of the certifier, with the build scripts, is in that tree\n'
    + '(see THIRD-PARTY-NOTICES.md below).\n'
    + `The archives of GMP, MPFR and FLINT and the patch are attached to the release: ${REPO_URL}/releases/tag/v${version}\n`;
  const parts = [head];
  for (const f of LICENSE_FILES) {
    const p = join(ROOT, f);
    if (!existsSync(p)) throw new Error(`${p} is missing: the page has to carry the license texts`);
    parts.push(`==> ${f} <==\n\n` + readFileSync(p, 'utf8'));
  }
  const s = parts.join('\n\n');
  if (/<\/?script|<!--/i.test(s)) throw new Error('a license text contains a script tag or the start of a comment');
  return `<script type="text/plain" id="licenses">\n${s}\n</script>\n`;
}

function main(argv) {
  const stale = argv.includes('--stale'), rest = argv.filter(a => a !== '--stale');
  if (rest.length > 1 || rest[0]?.startsWith('-')) throw new Error('usage: node tools/build.mjs [--stale] [out.html]');
  const out = resolve(rest[0] || join(ROOT, 'dist/alexandrov-fold.html'));
  const text = f => readFileSync(join(ROOT, f), 'utf8');
  const version = String(JSON.parse(text('package.json')).version ?? 'dev');
  if (!/^[\w.+-]+$/.test(version)) throw new Error('package.json: strange version ' + version);
  const { js, count } = bundle(ENTRY, text);
  const tag = `<script type="module" src="${ENTRY}"></script>`, html = text('index.html');
  if (html.split(tag).length !== 2) throw new Error('index.html: the entry script has to occur once');

  // The certifier (wasm/build.sh) travels inside the page.
  for (const f of ['certify.cjs', 'certify.wasm', 'certify.sources'])
    if (!existsSync(join(ROOT, 'dist', f))) throw new Error(`dist/${f} is missing: run wasm/build.sh`);
  const alex = process.env.ALEX || join(ROOT, 'cpp');
  const wrong = staleness(text('dist/certify.sources'), ROOT, alex);
  if (stale) for (const w of wrong) console.error('warning: dist/certify.sources: ' + w);
  if (wrong.length && !stale)
    throw new Error(`dist/certify.sources: ${wrong.join('; ')}: run wasm/build.sh, or use --stale`);
  const glue = text('dist/certify.cjs');
  if (/<\/?script|<!--/i.test(glue)) throw new Error('certify.cjs contains a script tag or the start of a comment');
  const zip = gzipSync(readFileSync(join(ROOT, 'dist/certify.wasm')), { level: 9 });
  zip[9] = 255;                                    // the operating system: not to appear in the file
  let embedded = (stale ? STALE_MARK + '\n' : '') + `<script type="text/plain" id="certify-js">\n${glue}\n</script>\n`
    + `<script type="text/plain" id="certify-wasm">${zip.toString('base64')}</script>\n`;

  embedded += licenses(version);

  const numbered = s => s.replaceAll('__VERSION__', () => version);
  const module = `<script type="module">\n${numbered(js)}\n</script>`;
  const page = numbered(html).replace(tag, () => embedded + module);
  const outside = html.replace(tag, '');
  for (const re of [/\b(?:src|href)\s*=\s*(?!["']?(?:data:|#))/i, /\burl\(\s*(?!["']?(?:data:|#))/i, /@import\b/i]) {
    const x = re.exec(outside);
    if (x) throw new Error(`index.html refers to an outside file: ${outside.slice(x.index, x.index + 60).split('\n')[0]}`);
  }
  if (/(?:src|href)="(?!data:|#)/.test(module)) throw new Error('a module refers to an outside file');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out + '.part', page);
  renameSync(out + '.part', out);                  // never a half-written page
  console.log(`${out}: ${(Buffer.byteLength(page) / 1024).toFixed(0)} KiB, ${count} modules, version ${version}`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('build: ' + e.message); process.exitCode = 1; }
}
