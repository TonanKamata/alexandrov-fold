// A document carried in the address of the page: #doc=<base64url of the deflate-raw of its JSON>.
// Another page (for example an atlas of nets) can open a gluing here without a server: the part
// after # is not sent anywhere.
export const LINK_PREFIX = '#doc=';
export const MAX_LINK_TEXT = 5e6;                  // the same bound as for a file

const toB64url = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = s => {
  if (!/^[\w-]*$/.test(s)) throw new Error('not base64url');
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
};

async function collect(stream, max) {              // all the bytes, or an error past max
  const parts = [], reader = stream.getReader();
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel(); throw new Error('too long'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// The hash (with the prefix) that carries the text of a document.
export async function linkOf(text) {
  const raw = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return LINK_PREFIX + toB64url(await collect(raw, Infinity));
}

// The text carried by a hash, null if the hash carries none; throws if it is damaged or too long.
export async function textOfLink(hash) {
  if (!hash.startsWith(LINK_PREFIX)) return null;
  const packed = fromB64url(hash.slice(LINK_PREFIX.length));
  const raw = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder('utf-8', { fatal: true }).decode(await collect(raw, MAX_LINK_TEXT));
}
