// The band at the bottom: how far the gluing and the computation are, and the slider of the folding.
import { app, past, t, toast, ui } from './app.js';
import { $ } from './dom.js';
import { fold3, v3 } from './folding.js';
import { lerp, piText, segPts, toScr } from './geometry.js';

export const sci = x => {
  if (x === 0 || x >= 0.01) return x === 0 ? '0' : x.toPrecision(3);
  const [m, e] = x.toExponential(1).split('e-');
  return `${m}×10⁻${[...e].map(d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]).join('')}`;
};
const viol = k => app.chk.violations.find(v => v.type === k);
function show() {                                  // buttons and band
  $('undo').disabled = !past.length && !app.chain && !app.cut;
  $('chip').textContent = 'π/' + app.doc.F.k;
  const b = $('band'), run = app.run, P = run && run.proof.state, ready = fold3.ready();
  const failed = run && (run.error || (run.result && !run.result.ok) || fold3.err);
  const solved = run && run.result && !failed;     // without WebGL it cannot be shown
  const bad = failed || viol('angle') || viol('genus') || (viol('disconnected') && !viol('open'));
  let total = 0, w = 0;
  for (const Q of app.doc.polys) for (const l of Q.lens) total += app.doc.F.re(l);
  if (total > 0)
    w = run ? (run.result ? 1 : run.state ? 1 - run.state.t : 0) : 1 - app.doc.F.re(app.chk.openLen) / total;
  b.className = [solved ? (run.confirmed ? 'done' : 'ready') : bad ? 'bad' : run ? 'calc' : '',
    solved && !run.confirmed && (P === 'wait' || P === 'run') ? 'proving' : ''].join(' ').trim();
  $('fill').style.width = 100 * (solved || failed ? 1 : Math.max(0, Math.min(1, w))) + '%';
  b.setAttribute('aria-disabled', !ready);
  const says = [solved ? t(run.confirmed ? 'confirmed' : 'provisional') : '', why()[0]];
  b.setAttribute('aria-valuetext', says.filter(Boolean).join(' '));
  fold3.ui();
}
// why it cannot be folded yet: [text, point]
function why() {
  if (!app.doc.polys.length) return [t('empty')];
  const a = viol('angle'), g = viol('genus'), c = viol('disconnected'), o = viol('open');
  const mid = i => lerp(...segPts(app.chk.segs[i]), 0.5);
  if (a) return [t('vAngle', { ang: piText(a.units, app.doc.F.k) }), segPts(app.chk.segs[a.corners[0]])[0]];
  if (g) return [t('vGenus', g), app.genusSegs.size > 0 && mid([...app.genusSegs][0])];
  if (o) return [t('vOpen', { len: app.doc.F.show(o.length), loops: o.loops }), mid(o.segs[0])];
  if (c) return [t('vConn', c)];
  if (!app.run) return [''];
  if (app.run.proof.state === 'flat') return [t('proof_flat')];
  if (app.run.error) return [t('failed', t({ flips: 'eFlips', trace: 'eTrace', mesh: 'eMesh' }[app.run.error] || 'eCrash'))];
  if (!app.run.result) return [t('computing')];
  const { ok, error } = app.run.result;
  if (!ok) return [t('failed', t({ stall: 'eStall', accuracy: 'eAccuracy' }[error] || 'eStart'))];
  if (fold3.err) return [t('eFold')];
  return [v3 && !v3.lost ? '' : t('noGL')];
}
function reason() {
  const [s, p] = why();
  if (s) toast(s, p && toScr(p));
}
{
  const b = $('band');
  let g = null;
  const at = e => { const r = $('track').getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  b.addEventListener('pointerdown', e => {
    if (g || e.button) return;
    b.setPointerCapture(e.pointerId);
    const x = at(e), k = Math.abs(x - fold3.t) * $('track').clientWidth < 26;
    g = { id: e.pointerId, x: e.clientX, o: k ? x - fold3.t : 0, on: false };
  });
  b.addEventListener('pointermove', e => {
    if (!g || g.id !== e.pointerId) return;
    if (!g.on && Math.abs(e.clientX - g.x) > 4) g.on = true;
    if (g.on && fold3.ready()) fold3.set(at(e) - g.o);
  });
  b.addEventListener('pointerup', e => {
    if (!g || g.id !== e.pointerId) return;
    const { on } = g;
    g = null;
    if (!fold3.ready()) reason(); else if (!on) fold3.go();
  });
  for (const n of ['pointercancel', 'lostpointercapture']) b.addEventListener(n, () => { g = null; });
  const STEP = {
    ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05, PageUp: 0.2, PageDown: -0.2, Home: -1, End: 1,
  };
  b.addEventListener('keydown', e => {
    const d = STEP[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey || (!d && e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); e.stopPropagation();
    if (!fold3.ready()) reason();
    else if (d) fold3.set(fold3.t + d);
    else if (!e.repeat) fold3.go();
  });
}
Object.assign(ui, { show, reason });
