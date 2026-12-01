// The exact certifier in a background worker, one job at a time.
//
// prover.start(text, seconds, done) calls done once with an outcome, or never if stop() or another
// start() comes first.  An outcome is one of
//   { status: 'done', json }                        the answer of alex_certify
//   { status: 'limit', reason: 'time' | 'memory' }  the proof needs more than is allowed
//   { status: 'error', reason: 'abort' }            the certifier gave up inside (an abort of FLINT or GMP)
//   { status: 'error', reason: 'crash' }            it ended in any other way
//   { status: 'error', reason: 'answer' }           its answer, or a message, could not be read
//   { status: 'unavailable', reason: 'load' }       no certifier: not built, not fetched, not compiled
//   { status: 'unavailable', reason: 'worker' }     no worker: file:// or a content security policy, say
// All but 'done' have an error too (a short English text to show) and a detail (the internal
// text, for the console).

// Text of the worker.  Messages: { up } once the script runs, { id, json }, or { id, phase, message, said }.
// said: what the certifier printed, since an abort ends in a trap that says only "unreachable".
export const HANDLER = `
let ready = null, said = [];
for (const k of ['log', 'warn', 'error']) console[k] = (...a) => { said.push(a.join(' ')); said = said.slice(-20); };
onmessage = async ev => {
  const { id, wasm, text, budget } = ev.data;
  let phase = 'load';
  said = [];
  try {
    ready ||= createCertifier({ wasmBinary: wasm });
    const M = await ready;
    phase = 'run';
    postMessage({ id, json: M.ccall('alex_certify', 'string', ['string', 'number'], [text, budget]) });
  } catch (e) {
    postMessage({ id, phase, message: String((e && e.message) || e), said: said.join('\\n').slice(-2000) });
  }
};
postMessage({ up: true });`;

async function loadAssets() {
  const embedded = id => document.getElementById(id);
  let js, bytes;
  if (embedded('certify-wasm')) {
    js = embedded('certify-js').textContent;
    const z = Uint8Array.from(atob(embedded('certify-wasm').textContent.trim()), c => c.charCodeAt(0));
    bytes = await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  } else {
    const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ': ' + r.status); return r; };
    js = await (await get('dist/certify.cjs')).text();
    bytes = await (await get('dist/certify.wasm')).arrayBuffer();
  }
  return { url: URL.createObjectURL(new Blob([js, '\n', HANDLER], { type: 'text/javascript' })), bytes };
}

const ERRORS = {
  time: 'time limit', memory: 'out of memory', abort: 'the certifier stopped', crash: 'the certifier crashed',
  answer: 'unreadable answer', load: 'the certifier could not be loaded', worker: 'no background computation here',
};
const failure = (status, reason, detail) => ({ status, reason, error: ERRORS[reason], detail: String(detail ?? '') });
const textOf = e => String((e && e.message) || e);
// (a wild pointer gives "memory access out of bounds", which is no lack of memory)
const NO_MEMORY =
  /(unable to|cannot|could not|failed to) (allocate|enlarge)|out of memory|\boom\b|bad_alloc|allocation failed/i;
const ABORTED = /\babort|exception \(flint|flint exception|gnu mp:|gmp:|mpfr:/i;

// The outcome of a message of the worker.
export function outcome({ json, phase, message, said = '' }) {
  if (json === undefined) {
    const detail = [message, said].filter(Boolean).join('\n');
    if (NO_MEMORY.test(detail)) return failure('limit', 'memory', detail);
    if (phase === 'load') return failure('unavailable', 'load', detail);
    return failure('error', ABORTED.test(detail) ? 'abort' : 'crash', detail);
  }
  let status, reason;
  try { ({ status, reason } = JSON.parse(json).record); } catch (e) { return failure('error', 'answer', textOf(e)); }
  if (status === 'gave-up' && reason === 'time budget') return failure('limit', 'time', reason);
  // an exception that reached the outside of the certifier (guarded in certify_wasm.cpp)
  if (/^error\b/.test(status))
    return NO_MEMORY.test(status) ? failure('limit', 'memory', status) : failure('error', 'answer', status);
  return { status: 'done', json };
}

const START_LIMIT = 30;                            // seconds until a worker has to say that it runs
const after = (seconds, f) => (seconds * 1000 < 2 ** 31 ? setTimeout(f, seconds * 1000) : 0);

export class Prover {
  constructor({ load = loadAssets, startLimit = START_LIMIT } = {}) {
    Object.assign(this, { load, startLimit, assets: null, w: null, id: 0, busy: false, warm: false, up: false });
    this.timer = this.startTimer = 0;
  }
  #drop() {                                        // end the worker
    const w = this.w;
    clearTimeout(this.startTimer);
    this.w = null;
    this.warm = this.up = false;
    if (w) { w.onmessage = w.onerror = w.onmessageerror = null; w.terminate(); }
  }
  stop() {                                         // forget the current job
    this.id++;
    clearTimeout(this.timer);
    if (this.busy) this.#drop();
    this.busy = false;
  }
  #worker(url, broken) {
    const w = this.w = new Worker(url);
    this.startTimer = after(this.startLimit, () => broken(failure('unavailable', 'worker', 'no sign of life')));
    return w;
  }
  // The budget is kept by the certifier only roughly, so the worker is ended when it is over.
  async start(text, budget, done) {
    this.stop();
    const id = this.id;
    const end = r => {                             // anything but an answer leaves the worker in an unknown state
      if (id !== this.id) return;
      this.id++;
      clearTimeout(this.timer);
      if (r.status !== 'done') this.#drop();
      this.busy = false;
      done(r);
    };
    this.busy = true;
    let files = null;
    this.timer = after(budget, () => {
      if (!files) this.assets = null;              // they never came: ask for them anew next time
      end(files ? failure('limit', 'time', `${budget} s`) : failure('unavailable', 'load', 'no files in time'));
    });
    try {
      const a = this.assets ||= this.load();
      a.catch(() => { if (this.assets === a) this.assets = null; });           // the next job tries again
      files = await a;
    } catch (e) { end(failure('unavailable', 'load', textOf(e))); return; }
    if (id !== this.id) return;
    let w;
    try {
      w = this.w || this.#worker(files.url, end);
    } catch (e) {
      end(failure('unavailable', 'worker', textOf(e)));
      return;
    }
    w.onmessage = ({ data }) => {
      if (w !== this.w) return;
      clearTimeout(this.startTimer);
      this.up = true;
      if (data.id !== id) return;
      this.warm = data.json !== undefined;
      end(outcome(data));
    };
    w.onmessageerror = () => { if (w === this.w) end(failure('error', 'answer', 'message could not be read')); };
    w.onerror = ev => {                            // before the first message: the script could not be run
      ev.preventDefault?.();
      if (w !== this.w) return;
      const m = ev.message || 'worker error';
      end(this.up ? outcome({ phase: 'run', message: m }) : failure('unavailable', 'worker', m));
      if (w === this.w) this.#drop();              // an error between two jobs
    };
    try { w.postMessage({ id, text, budget, wasm: this.warm ? null : files.bytes }); } catch (e) {
      end(outcome({ phase: 'run', message: textOf(e) }));
    }
  }
}
