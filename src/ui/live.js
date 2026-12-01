// The computation of the edges, its exact proof in the background, and how the two are put together.
import { confirmed, sameEdges, surfText } from '../certify.js';
import { Tracer, compute } from '../solve.js';
import { meshSteps } from '../surface.js';
import { app, ui } from './app.js';
import { still } from './dom.js';
import { fold3 } from './folding.js';
import { Prover } from './prover.js';

export const PROOF_LIMIT = 600;                    // seconds
const prover = new Prover();
let proofTimer = 0;
const stopProof = () => { clearTimeout(proofTimer); prover.stop(); };
export function startRun() {
  app.run = null;
  stopProof();
  fold3.reset();
  if (!app.chk.ok) return;
  const r = app.run = {
    doc: app.doc, chk: app.chk, mesh: null, it: null, tracer: new Tracer(), state: null, result: null, error: null,
    next: 0, n: 0, proof: { state: 'wait' }, confirmed: false, replaced: false,
  };
  r.it = steps(r);
  proofTimer = setTimeout(startProof, 250, r);     // the document may change again at once
  ui.wake();
}
function* steps(r) {                               // the mesh, then the edges
  r.mesh = yield* meshSteps(r.doc.F, r.chk);
  return yield* compute(r.doc.F, r.chk, r.tracer, r.mesh);
}
// The exact computation in the background; its answer is used when the live one has ended.
function startProof(r) {
  if (r !== app.run || r.confirmed) return;
  if (!r.mesh) { if (!r.error) proofTimer = setTimeout(startProof, 50, r); return; }
  const set = p => {
    if (r !== app.run) return;
    r.proof = p;
    settle();
    ui.show(); ui.draw();
  };
  const broken = e => { console.error(e); set({ state: 'error', reason: 'answer' }); };
  try {
    r.proof = { state: 'run' };
    prover.start(surfText(r.mesh, 'surface'), PROOF_LIMIT, a => {
      if (a.status !== 'done') {
        console.warn(`proof: ${a.error}`, a.detail);
        set({ state: a.status, reason: a.reason });
        return;
      }
      try {
        const out = JSON.parse(a.json), q = confirmed(r.mesh, out, r.tracer);
        if (!q) console.warn('no proof:', out.record.status);
        set(q ? { state: 'done', out, q } : { state: 'none' });
      } catch (e) { broken(e); }
    });
    ui.show();
  } catch (e) { broken(e); }
}
export function settle() {
  const run = app.run, { proof, result: r } = run;
  if (r && r.ok && r.flat) {                       // the rim is checked exactly (flatRim)
    run.confirmed = true;
    if (proof.state !== 'done') { stopProof(); run.proof = { state: 'done' }; }
  } else if (proof.state === 'done' && (r || run.error)) {
    if (proof.q.flat) run.proof = { ...proof, state: r && r.ok ? 'differs' : 'flat' };
    else {
      if (!r || !r.ok || !sameEdges(r, proof.q)) {
        run.replaced = !!(r && r.ok);
        run.error = null;
        fold3.reset();
        run.result = proof.q;
      }
      run.confirmed = true;
    }
  }
  fold3.draw();
  ui.saveChanged();
}
// slow enough to watch at the start, then faster and faster
export const delay = (n, phase) => {
  const d = still.matches ? 0 : 110 * Math.pow(0.97, n) * (phase === 'mesh' ? 4 : phase === 'flip' ? 0.6 : 1);
  return d < 2 ? 0 : d;
};
