#!/usr/bin/env node
// Development server: plain static files that browsers must not keep.
//
// Without Cache-Control, Safari may go on using old modules after a change.
// Only requests for this machine by name (Host localhost, 127.0.0.1 or [::1] with the port) are
// answered, so that a page elsewhere cannot reach the server under its own name (DNS rebinding),
// and only files whose real path is inside the root (a symlink such as cpp leading out is not followed).
// Usage: node tools/serve.mjs [port]   (default 8791, this machine only; 0: any free port)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL_ROOT = fs.realpathSync(ROOT);
let PORT = 0;                                      // the port the server listens on

// Is the Host header this machine with the served port?
function local(host) {
  const m = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i.exec(host || '');
  return !!m && (m[2] === undefined ? PORT === 80 : Number(m[2]) === PORT);
}
// Is the real path of file inside the root?
function inside(file) {
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    return false;
  }
  const rel = path.relative(REAL_ROOT, real);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

// not left to the settings of the machine: modules and streamed WebAssembly need the right type
const TYPES = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.cjs': 'text/javascript',
  '.json': 'application/json', '.wasm': 'application/wasm',
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.stl': 'model/stl', '.obj': 'model/obj', '.surf': 'text/plain; charset=utf-8',
};
const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function send(res, status, type, body, head = {}) {
  // Never answer 304, and never let a copy be kept: it would have to be replaced after a change.
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...head });
  res.end(body);
}

function handle(req, res) {
  if (!local(req.headers.host)) return send(res, 403, 'text/plain', 'Forbidden\n');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 501, 'text/plain', 'not supported\n');
  let parts;
  try {
    parts = req.url.split(/[?#]/)[0].split('/').map(decodeURIComponent);   // not normalized: ".." is refused below
  } catch {
    return send(res, 400, 'text/plain', 'bad request\n');
  }
  // no "..", no hidden files (.git), also when written as %2e or with %2f inside a part
  if (parts.some(p => p.split('/').some(q => q.startsWith('.')) || p.includes('\\') || p.includes('\0'))) {
    return send(res, 404, 'text/plain', 'File not found\n');
  }
  const rel = parts.join('/');
  const file = path.join(ROOT, rel);
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return send(res, 404, 'text/plain', 'File not found\n');
  }
  if (!inside(file)) return send(res, 404, 'text/plain', 'File not found\n');
  if (st.isDirectory()) {
    if (!rel.endsWith('/')) return send(res, 301, 'text/plain', '', { Location: encodeURI(rel + '/') + (new URL(req.url, 'http://localhost').search) });
    const index = path.join(file, 'index.html');
    if (fs.existsSync(index)) return serveFile(req, res, index);
    const names = fs.readdirSync(file, { withFileTypes: true }).filter(d => !d.name.startsWith('.') && inside(path.join(file, d.name)))
      .map(d => d.name + (d.isDirectory() ? '/' : '')).sort();
    const body = `<!DOCTYPE html>\n<meta charset="utf-8">\n<title>${escape(rel)}</title>\n<ul>\n`
      + names.map(n => `<li><a href="${escape(encodeURIComponent(n.replace(/\/$/, '')) + (n.endsWith('/') ? '/' : ''))}">${escape(n)}</a></li>\n`).join('') + '</ul>\n';
    return send(res, 200, 'text/html; charset=utf-8', req.method === 'HEAD' ? '' : body);
  }
  if (rel.endsWith('/')) return send(res, 404, 'text/plain', 'File not found\n');
  return serveFile(req, res, file);
}

function serveFile(req, res, file) {
  if (!inside(file)) return send(res, 404, 'text/plain', 'File not found\n');
  let body;
  try {
    body = fs.readFileSync(file);
  } catch {
    return send(res, 404, 'text/plain', 'File not found\n');
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function main(argv) {
  const port = argv.length ? Number(argv[0]) : 8791;
  if (!/^\d+$/.test(argv[0] ?? '8791') || !Number.isInteger(port) || port > 65535) {
    process.stderr.write(`serve: not a port: ${argv[0]}\n`);
    process.exitCode = 1;
    return;
  }
  const server = http.createServer(handle);
  server.on('error', e => {
    process.stderr.write(`serve: ${e.message}\n`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    PORT = server.address().port;
    process.stdout.write(`http://127.0.0.1:${PORT}/\n`);
  });
  const stop = () => {
    server.closeAllConnections();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main(process.argv.slice(2));
