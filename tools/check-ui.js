// Checks the operations of the page by sending pointer and key events to it.
// Start a second server, `node tools/serve.mjs 8792`, and open http://127.0.0.1:8792/#test
// (not the address with your own drawing: the stored document is replaced) and run  await import('/tools/check-ui.js').then(m => m.run())
const $ = id => document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 20000) => {
  const t = performance.now();
  while (!f() && performance.now() - t < ms) await wait(50);
  return f();
};
// true, or which of the conditions do not hold
const all = r => r.every(Boolean) || `not: ${r.flatMap((x, i) => (x ? [] : [i])).join()}`;
let af;

// ---- pointers and keys ----
const c2 = () => $('c2');
let id = 1;
function ev(type, [x, y], o = {}) {
  const r = c2().getBoundingClientRect();
  c2().dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: o.id || id, pointerType: o.touch ? 'touch' : 'mouse',
    clientX: r.left + x, clientY: r.top + y, button: o.button || 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
  }));
}
function tap(p, o) {
  id++;
  ev('pointermove', p, o);
  ev('pointerdown', p, o);
  ev('pointerup', p, o);
}
const mid = (a, b, u = 0.5) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
function press(list, o) {                          // a drag that is not over yet
  id++;
  ev('pointerdown', list[0], o);
  list.slice(1).forEach((p, i) => { for (let j = 1; j <= 6; j++) ev('pointermove', mid(list[i], p, j / 6), o); });
}
function drag(list, o) {
  press(list, o);
  ev('pointerup', list[list.length - 1], o);
}
const dense = q => q.slice(1).flatMap((p, i) => Array.from({ length: 20 }, (_, j) => mid(q[i], p, j / 20)));
const keydown = (el, k, o) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
const key = (k, o = {}) => keydown(document.body, k, o);
const undo = () => key('z', { ctrlKey: true });
const enter = (i, v) => {
  i.value = v;
  i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
};

// ---- places on the board ----
const poly = (i = 0) => af.doc.polys[i];
const seg = (i, u = 0.5) => af.toScr(mid(...af.segPts(af.chk.segs[i]), u));
const segOf = (p, e) => seg(af.chk.segs.find(s => s.p === p && (e === undefined || s.e === e)).id);
const gluedSeg = () => seg(af.chk.segs.find(s => s.glue === 0).id);
const center = P => {
  const v = af.floats().get(P.id);
  return af.toScr([0, 1].map(i => v.reduce((s, p) => s + p[i], 0) / v.length));
};
const corner = j => af.toScr(af.cornerAt(af.corners()[j].B).p);
const vert = i => af.toScr(af.editMarks().verts[i].p);
const half = e => af.toScr(af.editMarks().mids.find(m => m.e === e).p);
const middle = () => [c2().clientWidth / 2, c2().clientHeight / 2];

// ---- documents ----
const blank = k => {
  af.setDoc({ F: new af.Field(k), polys: [], glues: [] });
  af.fitView();
};
const shape = (n, polys) => {                      // regular polygons of side 2: [corners, x, y]
  const F = new af.Field(n);
  af.setDoc({ F, polys: polys.map(([m, x, y], i) => ({ id: 'p' + i, ...af.S.regular(F, m, F.int(2)), x, y })), glues: [] });
  af.fitView();
};
const cube = () => {
  af.setDoc(af.EXAMPLES.cross_cube());
  af.fitView();
};
const whole = (p, e, q, f, len = af.doc.F.int(2)) =>
  ({ a: { p, e, s: af.doc.F.zero }, b: { p: q, e: f, s: af.doc.F.zero }, len });
const reals = P => P.lens.map(l => af.doc.F.re(l));

// ---- the rest of the page ----
const shown = n => getComputedStyle($(n)).display !== 'none';
const tapTool = n => $('tools').querySelector(`[data-tool=${n}]`).click();
const popButtons = sel => [...$('pop').querySelectorAll(sel)];
const band = (type, x) => $('band').dispatchEvent(new PointerEvent(type, {
  bubbles: true, pointerId: 99, clientX: x, clientY: $('track').getBoundingClientRect().top + 5,
}));
const bandKey = (k, o = {}) => keydown($('band'), k, o);
const toasted = () => $('toast').style.display === 'block';
function choose(name, text) {                      // a file in the dialog of the browser
  const list = new DataTransfer();
  list.items.add(new File([text], name, { type: 'application/json' }));
  $('file').files = list.files;
  return $('file').onchange();
}
// Another copy of the page, opened with this stored document.
async function again(text, f) {
  const frame = document.createElement('iframe'), kept = localStorage.getItem('af-doc');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:600px';
  localStorage.setItem('af-doc', text);
  frame.src = `${location.pathname}?again=${id++}#test`;
  try {
    document.body.append(frame);
    if (!await until(() => frame.contentWindow.af, 10000)) return 'the page does not open';
    return f(frame.contentWindow);
  } finally {
    frame.remove();
    localStorage.setItem('af-doc', kept);
    localStorage.removeItem('af-doc-bad');
  }
}

const tests = {
  async 'freehand stroke becomes a polygon'() {
    blank(2);
    const [x, y] = middle(), a = Math.min(120, x * 0.6);
    drag(dense([[x - a, y - a], [x + a, y - a], [x + a, y + a], [x - a, y + a], [x - a + 3, y - a + 4]]));
    return af.doc.polys.length === 1 && poly().dirs.length === 4;
  },
  async 'taps place vertices, Enter closes, undo takes one back'() {
    blank(2);
    const [x, y] = middle(), st = 100, r = [];
    tap([x, y]); r.push(af.chain);
    tap([x + st, y]); tap([x + st, y - st]); r.push(af.chain.dirs.length === 2);
    $('undo').click(); r.push(af.chain.dirs.length === 1);
    tap([x + st, y - st]); key('Enter');
    return all([...r, !af.chain, af.doc.polys.length === 1]);
  },
  async 'another field ends an outline in progress'() {
    blank(2);
    const [x, y] = middle();
    tap([x, y]); tap([x + 100, y]);
    const had = !!af.chain;
    af.setDoc({ F: new af.Field(5), polys: [], glues: [] });
    tap([x, y]); tap([x + 100, y]);
    return all([had, af.chain && af.chain.lens.every(l => l.n.length === 4)]);
  },
  async 'an edge of a polygon with 118 edges follows the pointer, the others stay'() {
    const { F, polys } = af.EXAMPLES.soccer(), v = () => af.floats().get(poly().id);
    af.setDoc({ F, polys, glues: [] });
    af.fitView();
    tap(center(poly()));
    const old = v(), q = af.pills().find(q => q.e === 30), t = performance.now();   // edge 0 has no room that way
    drag([[q.x, q.y], [q.x + q.n[0] * 25, q.y + q.n[1] * 25]]);
    const gone = v().filter((p, i) => Math.hypot(p[0] - old[i][0], p[1] - old[i][1]) > 1e-9).length;
    return all([gone > 0, gone <= 2, performance.now() - t < 1000]);
  },
  async 'a drag moves a face; undo and redo'() {
    shape(2, [[4, 0, 0]]);
    const P = poly(), c = center(P);
    drag([c, [c[0] + 60, c[1] + 20]]);
    const { x } = poly();
    undo(); const back = poly().x === P.x;
    key('z', { ctrlKey: true, shiftKey: true });
    return all([x > P.x, back, poly().x === x]);
  },
  async 'a cancelled pointer, another key and a window that loses the focus put everything back'() {
    const r = [];
    const ends = {
      cancel: p => ev('pointercancel', p),
      key: () => key('x'),
      escape: () => key('Escape'),
      blur: () => window.dispatchEvent(new Event('blur')),
    };
    for (const end of Object.values(ends)) {
      shape(2, [[4, 0, 0]]);
      const d = af.doc, c = center(poly()), to = [c[0] + 60, c[1] + 20];
      press([c, to]); r.push(af.drag && af.doc !== d);
      end(to); r.push(!af.drag && af.doc === d);
      ev('pointerup', to); r.push(af.doc === d && af.floats().get('p0')[0][0] === 0);
      key('Escape');
      const free = [middle()[0], 70];              // an outline that is being drawn
      press(dense([free, [free[0] + 150, 70], [free[0] + 150, 100], free])); r.push(af.app.stroke);
      end(free); r.push(!af.app.stroke);
      ev('pointerup', free); r.push(af.doc === d && !af.chain);
      key('Escape');
    }
    return all(r);
  },
  async 'the space bar moves the board until it is released or the window loses the focus'() {
    shape(2, [[4, 0, 0]]);
    const d = af.doc, c = center(poly()), x = af.view.x, r = [];
    key(' '); drag([c, [c[0] + 50, c[1]]]); r.push(af.view.x < x && af.doc === d);
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true })); r.push(!af.app.space);
    key(' '); r.push(af.app.space); window.dispatchEvent(new Event('blur')); r.push(!af.app.space);
    return all(r);
  },
  async 'a drag from edge to edge glues'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    const side = (i, f) => af.chk.segs.find(s => {
      const x = f(...af.floats().get('p' + i).map(v => v[0]));
      return s.p === 'p' + i && af.segPts(s).every(p => Math.abs(p[0] - x) < 1e-9);
    });
    drag([seg(side(0, Math.max).id), seg(side(1, Math.min).id)]);
    const r = [af.doc.glues.length === 1];
    tap(gluedSeg()); r.push(af.sel && af.sel.g === 0, shown('munglue'));
    $('munglue').click();
    return all([...r, af.doc.glues.length === 0]);
  },
  async 'a double tap on a gluing takes it off'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    af.setDoc({ ...af.doc, glues: [whole('p0', 1, 'p1', 0)] });
    const p = gluedSeg();
    tap(p); tap(p);
    return af.doc.glues.length === 0;
  },
  async 'two glued polygons become one'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    const one = { ...af.doc, glues: [whole('p0', 1, 'p1', 0)] };
    af.setDoc(one);
    tap(gluedSeg());
    const r = [shown('mjoin'), shown('munglue')];
    $('mjoin').click();
    r.push(af.doc.polys.length === 1, af.doc.glues.length === 0, reals(poly()).sort().join() === '2,2,4,4');
    await wait(500);
    undo();
    return all([...r, af.doc === one]);
  },
  async 'no mark to join if it is no simple polygon'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    const d = af.doc, { F } = d, s = F.mulQ(F.one, 1, 2);
    const off = glues => {
      key('Escape');
      af.setDoc({ ...d, glues });
      tap(gluedSeg());
      return shown('munglue') && !shown('mjoin');
    };
    const part = { a: { p: 'p0', e: 1, s }, b: { p: 'p1', e: 0, s }, len: F.one };
    return all([off([part]), off([whole('p0', 1, 'p0', 3)])]);
  },
  async 'one way left: one button glues the rest, one undo step'() {
    const d = af.EXAMPLES.cross_cube(), part = { ...d, glues: d.glues.slice(0, 4) }, on = () => shown('rest');
    af.setDoc(part);
    af.fitView();
    const r = [!on(), await until(on, 5000), af.doc === part];
    $('rest').click();
    r.push(af.doc.glues.length > 4, af.chk.ok, !on());
    undo(); r.push(af.doc === part, await until(on, 5000));
    $('mode').click(); tapTool('select'); r.push(!on());
    tapTool('glue'); r.push(on());
    $('mode').click();
    return all(r);
  },
  async 'no such button if several ways are left or none'() {
    const off = async d => {
      af.setDoc(d);
      await until(() => !af.searching, 8000);
      return !af.searching && !shown('rest');
    };
    const d = af.EXAMPLES.cross_cube();
    shape(2, [[4, 0, 0]]);
    const q = af.doc, r = [await off(q), await off({ ...d, glues: [] }), await off(d)];
    // opposite edges of a square: an open cylinder, whose two ends close in infinitely many ways
    af.setDoc(q);
    r.push(await off({ ...q, glues: [whole('p0', 0, 'p0', 2)] }));
    return all(r);
  },
  async 'a tap on a corner zips one step, a double tap zips on'() {
    shape(2, [[4, 0, 0]]);
    tap(corner(0));
    const one = af.doc.glues.length;
    await wait(500);
    shape(2, [[4, 0, 0]]);
    const p = corner(0);
    tap(p); tap(p);
    return all([one === 1, af.doc.glues.length >= 2, af.chk.loops.length === 0]);
  },
  async 'a tap on a free edge folds it at a point'() {
    shape(2, [[4, 0, 0]]);
    tap(seg(0));
    const [g] = af.doc.glues;
    return af.doc.glues.length === 1 && g.a.e === g.b.e;
  },
  async 'selection: turn, duplicate, mirror, delete'() {
    shape(2, [[4, 0, 0]]);
    tap(center(poly()));
    const r = [af.sel && af.sel.p, shown('mdup')], d0 = poly().dirs[0];
    tap(af.toScr(af.rotHandle(poly()).h)); r.push(poly().dirs[0] !== d0);
    $('mdup').click(); r.push(af.doc.polys.length === 2);
    $('mmir').click(); r.push(af.doc.polys.length === 2);
    $('mdel').click(); r.push(af.doc.polys.length === 1);
    return all(r);
  },
  async 'the turn handle follows a drag'() {
    shape(4, [[4, 0, 0]]);
    tap(center(poly()));
    const P = poly(), { c, h } = af.rotHandle(P), a = af.toScr(c), b = af.toScr(h);
    drag([b, [a[0] + (a[1] - b[1]), a[1]]]);
    return (poly().dirs[0] - P.dirs[0] + 8) % 8 === 6;
  },
  async 'the length of an edge by typing'() {
    shape(2, [[4, 0, 0]]);
    tap(center(poly()));
    const q = af.pills()[0];
    tap([q.x, q.y]);
    enter($('elen'), '3');
    return reals(poly())[0] === 3 && !$('elen');
  },
  async 'the parallel move of an edge'() {
    shape(2, [[4, 0, 0]]);
    tap(center(poly()));
    const q = af.pills()[0], k = 2 * af.view.s;
    drag([[q.x, q.y], [q.x + q.n[0] * k, q.y + q.n[1] * k]]);
    return reals(poly()).some(l => l > 2.5);
  },
  async 'violation: angle'() {
    shape(3, [[6, 0, 0], [6, 5, 0]]);              // four corners of hexagons in one point
    const more = [0, 1].map(i => ({ ...poly(), id: 'q' + i, x: 5 * i, y: 5 }));
    const glues = [whole('p0', 0, 'p1', 5), whole('p1', 0, 'q0', 5), whole('q0', 0, 'q1', 5), whole('q1', 0, 'p0', 5)];
    af.setDoc({ ...af.doc, polys: [...af.doc.polys, ...more], glues });
    af.fitView();
    const v = af.chk.violations.find(x => x.type === 'angle');
    if (!v) return 'no violation';
    tap(af.toScr(af.segPts(af.chk.segs[v.corners[0]])[0]));
    return all([$('band').className.includes('bad'), toasted(), /2π/.test($('toast').textContent)]);
  },
  async 'violation: genus'() {
    shape(2, [[4, 0, 0]]);
    af.setDoc({ ...af.doc, glues: [whole('p0', 0, 'p0', 2), whole('p0', 1, 'p0', 3)] });
    const genus = af.chk.violations.some(x => x.type === 'genus');
    return all([genus, af.genusSegs.size === 2, $('band').className.includes('bad')]);
  },
  async 'violation: two separate parts'() {
    const d = af.EXAMPLES.cross_cube(), to = h => ({ ...h, p: 'z' });
    const glues = [...d.glues, ...d.glues.map(g => ({ ...g, a: to(g.a), b: to(g.b) }))];
    af.setDoc({ ...d, polys: [...d.polys, { ...d.polys[0], id: 'z', x: 9 }], glues });
    const v = af.chk.violations;
    return all([af.doc.F.k === 2, v.length === 1 && v[0].type === 'disconnected', !af.run]);
  },
  async 'the edges are computed, proved and folded'() {
    cube();
    const r = [await until(() => af.run && af.run.result), await until(() => af.run.confirmed)];
    const { left, width } = $('track').getBoundingClientRect();
    band('pointerdown', left); band('pointermove', left + 10);
    band('pointermove', left + width / 2); band('pointerup', left + width / 2);
    r.push(Math.abs(af.fold3.t - 0.5) < 0.06, $('c3').style.visibility === 'visible');
    band('pointerdown', left + width * 0.8); band('pointerup', left + width * 0.8);
    r.push(await until(() => !af.fold3.anim, 6000), af.fold3.t === 0 || af.fold3.t === 1);
    key('Escape'); await until(() => !af.fold3.anim, 6000);
    return all([...r, af.fold3.t === 0, $('band').className === 'done']);
  },
  async 'the proof corrects the numbers'() {
    const { settle } = await import('/src/ui/live.js');
    cube();
    await until(() => af.run && af.run.confirmed);
    const run = af.run, numeric = run.result, { proof } = run, r = [!run.replaced];
    const again = (o, q = proof.q) => {
      Object.assign(run, { result: numeric, error: null, confirmed: false, replaced: false }, o);
      run.proof = { ...proof, q };
      settle();
    };
    const proved = replaced => run.result === proof.q && run.confirmed && run.replaced === replaced && !run.error;
    again({}); r.push(run.result === numeric && run.confirmed && !run.replaced);
    again({ result: { ...numeric, edges: numeric.edges.slice(1) } }); r.push(proved(true));
    again({ result: { ok: false, reason: 'stall' } }); r.push(proved(false));
    again({ result: null, error: 'stall' }); r.push(proved(false));
    again({ result: null }); r.push(!run.confirmed, run.result === null);            // the live one has not ended
    const flat = { flat: true };                   // a proof that says that the surface is flat
    again({}, flat); r.push(!run.confirmed, run.proof.state === 'differs', run.result === numeric);
    again({ result: { ok: false, reason: 'stall' } }, flat); r.push(!run.confirmed, run.proof.state === 'flat');
    again({}); r.push(run.confirmed);
    return all(r);
  },
  async 'the slider by keys'() {
    cube();
    await until(() => af.run && af.run.result);
    const now = () => $('band').getAttribute('aria-valuenow');
    const at = x => Math.abs(af.fold3.t - x) < 1e-9 && now() === String(Math.round(100 * x));
    const r = [], steps = [['ArrowRight', 0.05], ['ArrowUp', 0.1], ['ArrowLeft', 0.05], ['PageUp', 0.25], ['PageDown', 0.05],
      ['ArrowDown', 0], ['End', 1], ['Home', 0]];
    for (const [k, x] of steps) { bandKey(k); r.push(at(x)); }
    r.push($('band').getAttribute('aria-disabled') === 'false');
    bandKey('Enter'); await until(() => !af.fold3.anim, 6000); r.push(at(1));
    bandKey(' '); await until(() => !af.fold3.anim, 6000); r.push(at(0));
    bandKey('End', { ctrlKey: true }); r.push(at(0));
    shape(2, [[4, 0, 0]]);                         // nothing to fold yet
    bandKey('End');
    r.push(at(0), toasted(), $('band').getAttribute('aria-disabled') === 'true', $('band').getAttribute('aria-valuetext'));
    return all(r);
  },
  async 'a lost WebGL context: back to the board, and it can be folded again'() {
    cube();
    await until(() => af.run && af.run.result);
    af.fold3.set(0.5);
    const gl = $('c3').getContext('webgl'), x = gl && gl.getExtension('WEBGL_lose_context');
    const r = [$('c3').style.visibility === 'visible'];
    if (!x) return 'no WEBGL_lose_context';
    x.loseContext();
    r.push(await until(() => !af.fold3.ready(), 3000), af.fold3.t === 0, $('c3').style.visibility === 'hidden');
    bandKey('End'); r.push(af.fold3.t === 0, toasted());
    await wait(100);
    x.restoreContext();
    r.push(await until(() => af.fold3.ready(), 5000));
    af.fold3.set(0.5);
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl, px = new Uint8Array(4 * w * h);
    af.fold3.draw();
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    r.push(px.some(v => v > 0), gl.getError() === 0);
    key('Escape');
    return all([...r, await until(() => af.fold3.t === 0, 6000)]);
  },
  async 'another angle unit: a multiple, an impossible divisor, a possible one'() {
    shape(6, [[3, 0, 0]]);
    const to = x => {
      if (!$('chip').classList.contains('on')) $('chip').click();
      popButtons('.num').find(b => b.textContent === 'π/' + x).click();
    };
    const r = [];
    to(12); r.push(af.doc.F.k === 12);
    to(2); r.push(af.kreport && af.doc.F.k === 12);
    to(3); r.push(af.doc.F.k === 3);
    key('Escape');
    return all([...r, $('pop').style.display === 'none']);
  },
  async 'the shapes and the examples behind +'() {
    blank(2);
    $('plus').click();
    const grid = i => popButtons('.grid')[i].children;
    const r = [grid(0).length >= 4, grid(1).length === Object.keys(af.EXAMPLES).length];
    grid(0)[0].click(); r.push(af.doc.polys.length === 1);
    if (!shown('pop')) $('plus').click();
    grid(1)[0].click();
    return all([...r, af.chk.ok, !shown('pop')]);
  },
  async 'a press outside closes a popover and nothing else'() {
    blank(2);
    $('plus').click();
    tap([middle()[0], c2().clientHeight - 160]);
    return all([!shown('pop'), !af.chain, !af.doc.polys.length]);
  },
  async 'two fingers pan and zoom, the wheel pans'() {
    shape(2, [[4, 0, 0]]);
    const { x, y, s } = af.view, d = af.doc, o = i => ({ touch: true, id: 500 + i });
    ev('pointerdown', [100, 300], o(0)); ev('pointerdown', [200, 300], o(1));
    ev('pointermove', [80, 320], o(0)); ev('pointermove', [260, 320], o(1));
    ev('pointerup', [80, 320], o(0)); ev('pointerup', [260, 320], o(1));
    const r = [af.view.s > s * 1.3, af.view.y !== y, af.view.x !== x], x1 = af.view.x;
    c2().dispatchEvent(new WheelEvent('wheel', { deltaX: 30, deltaY: 0, bubbles: true, cancelable: true }));
    return all([...r, af.view.x > x1, af.doc === d, !af.chain]);
  },
  async 'the language and the theme'() {
    const root = document.documentElement, now = () => [root.lang, root.dataset.theme], before = now();
    const item = re => {
      $('more').click();
      const b = popButtons('.item').find(e => re.test(e.textContent));
      if (b) b.click();
      if (shown('pop')) $('more').click();
      return !!b;
    };
    const r = [item(/English|日本語/), now()[0] !== before[0], item(/明暗|Theme/), now()[1] !== before[1]];
    item(/English|日本語/); item(/明暗|Theme/);
    return all([...r, now().join() === before.join()]);
  },
  async 'the other button pans and starts no outline'() {
    blank(2);
    const { x } = af.view;
    drag([[150, 300], [220, 300]], { button: 2 });
    return all([af.view.x < x, !af.chain, !af.doc.polys.length]);
  },
  async 'tools: switched by one button, remembered, hidden while off'() {
    shape(2, [[4, 0, 0]]);
    const r = [!shown('tools')], stored = () => localStorage.getItem('af-input');
    $('mode').click(); r.push(shown('tools'), af.tool && af.tool === stored());
    key('g'); r.push(af.tool === 'glue');
    tapTool('draw'); r.push(af.tool === 'draw');
    $('mode').click(); r.push(!shown('tools'), af.tool === null, stored() === '');
    key('d'); r.push(af.tool === null);
    $('mode').click(); r.push(af.tool === 'draw');
    return all(r);
  },
  async 'tool select: moves faces and edges, types a length, never glues'() {
    const one = () => { shape(2, [[4, 0, 0]]); af.setTool('select'); };
    one();
    const r = [];
    tap(corner(0)); r.push(!af.doc.glues.length);
    const p = seg(0);
    tap(p); r.push(!af.doc.glues.length);
    tap(center(poly())); r.push(af.sel && af.sel.p);
    tap(p); r.push($('elen'));
    enter($('elen'), '3'); r.push(reals(poly())[0] === 3 && !$('elen'));
    one(); tap(center(poly()));
    const q = af.pills()[1], a = seg(1, 0.2), k = 2 * af.view.s;
    drag([a, [a[0] + q.n[0] * k, a[1] + q.n[1] * k]]); r.push(reals(poly()).some(l => l > 2.5));
    one();
    const { x } = poly(), c = center(poly());
    drag([c, [c[0] + 60, c[1]]]); r.push(poly().x > x);
    const vx = af.view.x;
    drag([[30, 90], [130, 90]]);
    return all([...r, af.view.x < vx, af.doc.polys.length === 1]);
  },
  async 'tool draw: points are placed even over a face'() {
    shape(2, [[4, 0, 0]]);
    af.setTool('draw');
    const P = poly(), [x, y] = vert(0), o = [x - 40, y + 40], st = 80;
    tap(o); tap([o[0] + st, o[1]]); tap([o[0] + st, o[1] - st]);
    const n = af.chain && af.chain.dirs.length;
    key('Enter');
    return all([n === 2, af.doc.polys.length === 2, poly() === P, !af.sel, af.edit === poly(1).id, af.tool === 'draw']);
  },
  async 'tool draw: a polygon is chosen, its vertices move, its edges are split'() {
    shape(4, [[4, 0, 0]]);
    af.setTool('draw');
    const r = [], n = () => poly().dirs.length, len = () => reals(poly())[0];
    const root2 = () => Math.abs(len() - Math.SQRT2) < 1e-9;
    tap(center(poly())); r.push(af.edit === 'p0' && !af.chain && af.doc.polys.length === 1);
    tap(half(0)); r.push(n() === 5 && len() === 1);
    drag([vert(1), mid(vert(1), center(poly()), -0.9)]); r.push(n() === 5 && root2());      // out to a right angle
    undo(); undo(); r.push(n() === 4 && af.edit === 'p0');
    drag([half(0), mid(half(0), center(poly()), -0.9)]); r.push(n() === 5 && root2());
    undo(); r.push(n() === 4);
    tap(half(0)); drag([vert(1), vert(0)]); r.push(n() === 4 && len() === 2);               // onto a neighbour: removed
    tap([vert(0)[0] - 60, vert(0)[1] + 60]); r.push(!af.edit && af.chain);
    key('Escape');
    return all(r);
  },
  async 'tool draw: for k = 2 the edges at a vertex move with it'() {
    shape(2, [[4, 0, 0]]);
    af.setTool('draw');
    tap(center(poly()));
    const r = [], [x, y] = vert(0), u = af.view.s, b = vert(2);
    drag([[x, y], [x - u, y]]); r.push(reals(poly()).join() === '3,2,3,2', Math.abs(vert(2)[0] - b[0]) < 1e-6);
    undo();
    const e = half(0);
    drag([e, [e[0], e[1] + u]]);
    r.push(poly().dirs.length === 6, Math.abs(reals(poly()).reduce((a, c) => a + c) - 10) < 1e-9);
    return all(r);
  },
  async 'tool draw: gluings of unchanged edges stay, Escape during a drag puts everything back'() {
    shape(4, [[4, 0, 0]]);
    af.setTool('glue');
    tap(corner(0)); tap(corner(1));
    const r = [af.doc.glues.length === 2], d0 = af.doc;
    af.setTool('draw');
    tap(center(poly())); r.push(af.doc === d0);
    const q = vert(0), c = center(poly()), to = mid(q, c);
    press([q, to]); r.push(af.drag.Q);
    key('Escape'); ev('pointerup', to); r.push(af.doc === d0);
    tap(half(1)); r.push(af.doc.glues.length >= 2 && poly().dirs.length === 5);
    undo(); drag([q, to]); r.push(af.doc.glues.length < 2 && poly().dirs.length === 4);
    return all(r);
  },
  async 'tool freehand: pressing a polygon chooses it, a stroke on it draws nothing'() {
    shape(2, [[4, 0, 0]]);
    af.setTool('free');
    const P = poly(), [x, y] = center(P), a = 70, r = [];
    drag(dense([[x, y], [x + a, y], [x + a, y + a], [x, y + a], [x + 3, y + 4]]));
    r.push(af.doc.polys.length === 1, poly() === P, af.edit === 'p0');
    const v = vert(0);
    tap([v[0] - 60, v[1] + 60]); r.push(!af.edit);
    tap([x, y]); r.push(af.edit === 'p0');
    ev('pointermove', [v[0] - 90, v[1] + 90]); r.push(af.hover.kind === 'pen');
    return all(r);
  },
  async 'tool freehand: a vertex goes anywhere and the polygon is fitted'() {
    const r = [];
    for (const k of [2, 3, 4, 12, 60]) {
      shape(k, [[k % 3 ? 4 : 6, 0, 0]]);
      af.setTool('free');
      tap(center(poly()));
      const d0 = af.doc, n = poly().dirs.length, u = af.view.s;
      const nearest = p => Math.min(...poly().dirs.map((_, i) => Math.hypot(vert(i)[0] - p[0], vert(i)[1] - p[1]))) / u;
      const q = vert(0), to = [q[0] - 0.7 * u, q[1] + 0.4 * u];
      drag([q, to]);
      if (af.doc === d0 || af.doc.polys.length !== 1 || nearest(to) > (k < 4 ? 0.7 : 0.35)) r.push(`vertex, k = ${k}`);
      undo();
      if (poly().dirs.join() !== d0.polys[0].dirs.join()) r.push(`undo, k = ${k}`);
      const m = half(0), out = [m[0], m[1] + 0.8 * u];
      drag([m, out]);
      if (poly().dirs.length <= n || nearest(out) > 0.5) r.push(`edge, k = ${k}`);
      undo();
      if (poly().dirs.length !== n) r.push(`one step, k = ${k}`);
    }
    return !r.length || r.join('; ');
  },
  async 'tool glue: edges and corners glue, faces stay'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    af.setTool('glue');
    const { x } = poly(), vx = af.view.x, c = center(poly());
    drag([c, [c[0] + 50, c[1]]]);
    const r = [poly().x === x, af.view.x < vx];
    drag([segOf('p0', 1), segOf('p1', 1)]); r.push(af.doc.glues.length === 1);
    tap(corner(0)); r.push(af.doc.glues.length === 2);
    return all(r);
  },
  async 'tool: a shape from + can be moved at once'() {
    blank(2);
    af.setTool('draw');
    $('plus').click();
    popButtons('.grid')[0].children[0].click();
    const r = [af.tool === 'select', af.sel && af.sel.p, shown('pop')];
    key('Escape');
    return all([...r, !af.chain]);
  },
  async 'tool cut: a stroke from edge to edge, the two sides stay glued'() {
    shape(2, [[4, 0, 0]]);
    af.setTool('cut');
    const d0 = af.doc, { F } = d0, r = [], cross = ([a, b], [c, d]) => (a * d - b * c) / 2;
    const areaOf = v => v.reduce((s, q, i) => s + cross(q, v[(i + 1) % v.length]), 0);
    const area = () => [...af.floats().values()].reduce((s, v) => s + areaOf(v), 0);
    drag([seg(0), seg(2)]);
    r.push(af.doc.polys.length === 2, af.doc.glues.length === 1);
    r.push(F.re(af.doc.glues[0].len) === 2, Math.abs(area() - 4) < 1e-9);
    r.push(af.sel && af.sel.g === 0, af.tool === 'cut', shown('munglue'), shown('mjoin'), !af.cut);
    const d1 = af.doc;
    $('mjoin').click(); r.push(af.doc.polys.length === 1, af.doc.glues.length === 0, poly().dirs.length === 4);
    undo(); r.push(af.doc === d1);
    undo(); r.push(af.doc === d0);
    drag([seg(0), seg(2)]);
    $('munglue').click(); r.push(af.doc.polys.length === 2, af.doc.glues.length === 0);
    return all(r);
  },
  async 'tool cut: from a vertex, by taps, and one cut after another'() {
    shape(4, [[4, 0, 0], [4, 5, 0]]);
    af.setTool('cut');
    const r = [], v = i => af.toScr(af.floats().get('p0')[i]);
    tap(v(0)); r.push(af.cut && af.doc.polys.length === 2);
    tap(v(2));
    r.push(af.doc.polys.length === 3 && af.doc.polys.filter(P => P.dirs.length === 3).length === 2);
    r.push(Math.abs(af.doc.F.re(af.doc.glues[0].len) - 2 * Math.SQRT2) < 1e-9);
    key('Escape');
    drag([segOf('p1', 1), segOf('p1', 3)]); r.push(af.doc.polys.length === 4, af.doc.glues.length === 2, af.sel.g === 1);
    return all(r);
  },
  async 'tool cut: bends, undo, Escape, and one press detaches or joins all of it'() {
    shape(2, [[4, 0, 0]]);
    af.setTool('cut');
    const d0 = af.doc, r = [], c = center(poly()), e0 = seg(0), e1 = seg(1), bends = n => af.cut && af.cut.dirs.length === n;
    tap(e0); tap(c); r.push(bends(1));
    $('undo').click(); r.push(bends(0));
    $('undo').click(); r.push(!af.cut && af.doc === d0);
    tap(e0); tap(c); key('Escape'); r.push(!af.cut && af.doc === d0 && af.tool === 'cut');
    drag([e0, c]); r.push(bends(1));
    key('Backspace'); r.push(bends(0));
    tap(c); tap(e1); r.push(af.doc.polys.length === 2, af.doc.glues.length === 2, af.sel.all && af.sel.all.length === 2);
    r.push(af.doc.polys.map(P => P.dirs.length).sort().join() === '4,6');
    const d1 = af.doc;
    $('munglue').click(); r.push(af.doc.glues.length === 0, af.doc.polys.length === 2);
    undo(); r.push(af.doc === d1);
    undo(); r.push(af.doc === d0);
    return all(r);
  },
  async 'cut without tools: the mark, one cut, leaving it'() {
    shape(2, [[4, 0, 0], [4, 5, 0]]);
    const r = [], d0 = af.doc;
    tap(center(poly())); r.push(shown('mcut'), shown('mdel'));
    $('mcut').click(); r.push(af.cutting === 'p0' && !af.sel && !shown('mcut'));
    key('Escape'); r.push(!af.cutting && af.sel && af.sel.p === 'p0');
    $('mcut').click();
    tap([30, 120]); r.push(!af.cutting && !af.chain && af.doc === d0);
    tap(center(poly())); $('mcut').click();
    tap(segOf('p1')); r.push(af.cutting === 'p0' && !af.cut && af.doc === d0); // another polygon is out of reach
    drag([seg(0), seg(2)]);
    r.push(af.doc.polys.length === 3, af.doc.glues.length === 1, !af.cutting, af.tool === null);
    r.push(shown('munglue'), shown('mjoin'));
    tap(center(poly())); af.setTool('select'); r.push(af.sel, !shown('mcut'), shown('mdel'));
    return all(r);
  },
  async 'cut: gluings of the outline stay, the surface stays the same'() {
    cube();
    af.setTool('cut');
    const { F } = af.doc, P = poly(), v = af.floats().get(P.id), V = af.S.vertices(F, P), r = [af.chk.ok];
    cuts: for (let e = 0; e < v.length; e++) for (const a of af.S.inward(F, P, e, F.zero)) {
      const h = af.S.rayHit(F, P, V[e], a);
      if (!h) continue;
      const l = F.re(h.t);
      drag([af.toScr(v[e]), af.toScr([v[e][0] + l * F.cos[a], v[e][1] + l * F.sin[a]])]);
      if (af.doc.polys.length === 2) break cuts;
    }
    r.push(af.doc.polys.length === 2, af.chk.ok);
    $('munglue').click(); r.push(!af.chk.ok);
    return all(r);
  },
  async 'save: each thing in each format, only what there is'() {
    const chips = () => popButtons('.chips button'), off = () => chips().filter(b => b.disabled).length;
    const got = [], make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
    let last;
    URL.createObjectURL = b => { last = b; return make.call(URL, b); };
    HTMLAnchorElement.prototype.click = function () { last.file = this.download; got.push(last); };
    try {
      shape(2, [[4, 0, 0]]);
      key('s', { ctrlKey: true });
      const r = [chips().length === 12, off() === 9];
      key('Escape');
      cube();
      key('s', { metaKey: true });
      r.push(await until(() => shown('pop') && chips().length === 12 && off() === 0));
      for (let i = 0; i < 12; i++) { chips()[i].click(); await wait(0); }
      r.push(await until(() => got.length === 12, 5000), shown('pop'), new Set(got.map(b => b.file)).size === 12);
      const start = { pdf: '%PDF-', svg: '<svg ', png: '�PNG', json: '{', fold: '{', stl: '', obj: '' };
      for (const b of got) {
        const head = await b.slice(0, 5).text();
        r.push(b.size > 100 && head.startsWith(start[b.file.split('.').pop()]));
      }
      key('Escape');
      return all(r);
    } finally {
      URL.createObjectURL = make;
      HTMLAnchorElement.prototype.click = click;
    }
  },
  async 'open: a saved file, a file that is none, and the undo of it'() {
    shape(2, [[4, 0, 0]]);
    const d = af.doc, text = JSON.stringify(af.M.toJSON(af.EXAMPLES.cross_cube())), r = [];
    await choose('a.json', text); r.push(af.chk.ok, JSON.stringify(af.M.toJSON(af.doc)) === text, !$('file').value);
    undo(); r.push(af.doc === d);
    for (const bad of ['', '{', '[]', 'null', '{"k":2}', text.replace('"k":2', '"k":0'), text.replace('"len', '"nel')]) {
      $('toast').style.display = 'none';
      await choose('b.json', bad); r.push(af.doc === d, toasted());
    }
    return all(r);
  },
  async 'the stored document is opened; a broken one is kept aside'() {
    const text = JSON.stringify(af.M.toJSON(af.EXAMPLES.cross_cube()));
    shape(3, [[6, 0, 0]]);
    const mine = JSON.stringify(af.M.toJSON(af.doc)), r = [localStorage.getItem('af-doc') === mine];
    const json = w => JSON.stringify(w.af.M.toJSON(w.af.doc));
    const says = w => w.getComputedStyle(w.document.getElementById('toast')).display;
    r.push(await again(mine, w => json(w) === mine && says(w) === 'none') === true);
    const aside = bad => localStorage.getItem('af-doc-bad') === bad;
    for (const bad of ['{', mine.slice(0, -9), mine.replace('"k":3', '"k":999')])
      r.push(await again(bad, w => json(w) === text && says(w) === 'block' && aside(bad)) === true);
    return all(r);
  },
  async 'a link: what was drawn is set aside, and the menu swaps the two'() {
    const { linkOf } = await import('/src/link.js');
    const json = () => JSON.stringify(af.M.toJSON(af.doc)), swap = () => {
      $('more').click();
      popButtons('.item').find(b => /リンクを開く前|before the link/.test(b.textContent)).click();
    };
    const texts = ['cross_oct', 'tetra'].map(n => JSON.stringify(af.M.toJSON(af.EXAMPLES[n]())));
    const follow = async text => {
      location.hash = await linkOf(text);
      return until(() => !location.hash && json() === text, 5000);
    };
    const keys = ['af-before-link', 'af-linked'];
    for (const k of keys) localStorage.removeItem(k);
    try {
      shape(2, [[4, 0, 0]]);
      const mine = json(), r = [];
      r.push(await follow(texts[0]), localStorage.getItem(keys[0]) === mine);
      r.push(await follow(texts[1]), localStorage.getItem(keys[0]) === mine);   // a link over an unedited link
      swap(); r.push(json() === mine, localStorage.getItem(keys[0]) === texts[1]);
      swap(); r.push(json() === texts[1], localStorage.getItem(keys[0]) === mine);
      undo(); r.push(json() === mine);
      return all(r);
    } finally {
      for (const k of keys) localStorage.removeItem(k);
    }
  },
  async 'nothing lies outside the window'() {
    af.setTool('select');
    const out = ['plus', 'undo', 'more', 'mode', 'chip', 'band', 'tools'].filter(n => {
      const r = $(n).getBoundingClientRect();
      return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || r.height < 44;
    });
    return !out.length || out.join();
  },
};

export async function run(filter = '') {
  af = window.af;
  if (!af) throw new Error('open the page with #test');
  const out = { passed: 0, failed: [] }, thrown = [];
  const note = e => thrown.push(e.message || String(e.reason && e.reason.stack || e.reason));
  for (const n of ['error', 'unhandledrejection']) window.addEventListener(n, note);
  // synthetic pointers cannot be captured
  for (const n of ['c2', 'band']) $(n).setPointerCapture = () => {};
  try {
    for (const [name, f] of Object.entries(tests)) {
      if (!name.includes(filter)) continue;
      let r;
      af.setTool(null);
      try { r = await f(); } catch (e) { r = String(e.stack || e).split('\n').slice(0, 3).join(' '); }
      if (r === true && thrown.length) r = thrown.join('; ');
      thrown.length = 0;
      if (r === true) out.passed++; else out.failed.push([name, r]);
    }
  } finally {
    for (const n of ['error', 'unhandledrejection']) window.removeEventListener(n, note);
    for (const n of ['c2', 'band']) delete $(n).setPointerCapture;
    af.setTool(null);
  }
  return out;
}
