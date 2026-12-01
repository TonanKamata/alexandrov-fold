// Small WebGL renderer for flat pieces: two-sided colours, edges as screen-space ribbons, orbit.
import { LIGHT, fromQuat } from '../fold.js';

const num = x => x.toFixed(4);
const TRI_VS = `
attribute vec3 p, n, c;
uniform mat4 m, v;
varying vec3 vn, vc;
void main() {
  vn = (v * vec4(n, 0.)).xyz;
  vc = c;
  gl_Position = m * v * vec4(p, 1.);
}`;
const TRI_FS = `
precision mediump float;
varying vec3 vn, vc;
uniform vec3 back;
void main() {
  vec3 n = normalize(vn);
  if (!gl_FrontFacing) n = -n;
  float d = max(0., dot(n, normalize(vec3(${LIGHT.dir.map(num).join()}))));
  float l = min(${num(LIGHT.max)}, (${num(LIGHT.ambient)} + ${num(LIGHT.diffuse)} * d) / ${num(LIGHT.full)});
  gl_FragColor = vec4((gl_FrontFacing ? vc : back) * l, 1.);
}`;
// a ribbon of 2 w pixels along the segment from p to q; k: which end and which side
const LINE_VS = `
attribute vec3 p, q, c;
attribute vec2 k;
uniform mat4 m, v;
uniform vec2 px;
uniform float w;
varying vec3 vc;
void main() {
  vec4 a = m * v * vec4(p, 1.), b = m * v * vec4(q, 1.);
  vec2 d = (b.xy / b.w - a.xy / a.w) * px;
  float l = length(d);
  d = l > 1e-6 ? d / l : vec2(1., 0.);
  vec4 o = k.x < .5 ? a : b;
  o.xy += vec2(-d.y, d.x) * k.y * w / px * o.w;
  o.z -= .0008 * o.w;
  vc = c;
  gl_Position = o;
}`;
const LINE_FS = `
precision mediump float;
varying vec3 vc;
void main() { gl_FragColor = vec4(vc, 1.); }`;
const FOV = 0.6;
const RIBBON = [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]];

export class View3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!this.gl) throw new Error('WebGL is not available');
    this.zoom = 1; this.center = [0, 0, 0]; this.radius = 1;
    // u = 0: the plane z = 0 seen as on the board (flat: x, y, pixels per unit); u = 1: free orbit
    this.u = 1; this.flat = null;
    this.pad = [0, 0];                             // room left free at the sides and above and below, in pixels
    this.width = 1.3;                              // half the width of a line
    this.back = [0.8, 0.8, 0.8];                   // colour of the inside
    this.lost = false;                             // the browser has taken the context away
    this.onlost = this.onrestored = () => {};
    this.resetView();
    this.setup();
    this.bind();
  }
  setup() {
    const { gl } = this;
    const program = (vs, fs, attributes) => {
      const P = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(P, s);
      }
      attributes.forEach(([name], i) => gl.bindAttribLocation(P, i, name));
      gl.linkProgram(P);
      if (!gl.getProgramParameter(P, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(P));
      const at = name => gl.getUniformLocation(P, name);
      const uniforms = { m: at('m'), v: at('v'), back: at('back'), px: at('px'), w: at('w') };
      const size = attributes.reduce((s, [, n]) => s + n, 0);
      return { P, attributes, uniforms, size, buffer: gl.createBuffer(), count: 0 };
    };
    this.tri = program(TRI_VS, TRI_FS, [['p', 3], ['n', 3], ['c', 3]]);
    this.line = program(LINE_VS, LINE_FS, [['p', 3], ['q', 3], ['k', 2], ['c', 3]]);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
  }
  bind() {
    const c = this.canvas, pts = new Map();
    let pinch = 0;
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.onlost(); });
    c.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); this.onrestored(); });
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      pinch = 0;
    });
    c.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) this.rotate(dx * 0.008, dy * 0.008);
      else {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.setZoom((this.zoom * d) / pinch);
        pinch = d;
      }
      this.draw();
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'])
      c.addEventListener(n, e => { pts.delete(e.pointerId); pinch = 0; });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.setZoom(this.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey ? 0.01 : 0.0015)));
      this.draw();
    }, { passive: false });
    // Safari: pinching on a trackpad
    let z0 = 1;
    c.addEventListener('gesturestart', e => { e.preventDefault(); z0 = this.zoom; });
    c.addEventListener('gesturechange', e => {
      e.preventDefault();
      if (pts.size < 2) { this.setZoom(z0 * e.scale); this.draw(); }
    });
  }
  setZoom(z) { this.zoom = Math.max(0.2, Math.min(8, z)); }
  rotate(ax, ay) {
    const h = Math.hypot(ax, ay);
    if (h < 1e-9) return;
    const s = Math.sin(h / 2) / h, q = qmul([Math.cos(h / 2), ay * s, ax * s, 0], this.q), n = Math.hypot(...q);
    this.q = q.map(x => x / n);
  }
  resetView() {
    this.q = [1, 0, 0, 0];
    this.zoom = 1;
    this.rotate(0, -0.95);
    this.rotate(0.45, 0);
  }
  // tris: [{pts: [3D], idx: [[a, b, c]], n: normal, color}], lines: [{a, b, color}]
  set(tris, lines) {
    if (this.lost) return;
    const { gl } = this, T = [], L = [];
    for (const { pts, idx, n, color } of tris) for (const f of idx) for (const i of f) T.push(...pts[i], ...n, ...color);
    for (const { a, b, color } of lines) for (const k of RIBBON) L.push(...a, ...b, ...k, ...color);
    for (const [g, data] of [[this.tri, T], [this.line, L]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      g.count = data.length / g.size;
    }
  }
  // the matrices of the projection and of the view, both column by column
  matrices(w, h) {
    const asp = w / h, u = this.flat ? this.u : 1, F0 = this.flat || { x: 0, y: 0, s: 1 };
    const fit = Math.max(0.2, Math.min(1 - this.pad[1] / h, asp * (1 - this.pad[0] / w)));
    const C = [F0.x, F0.y, 0].map((x, i) => (1 - u) * x + u * this.center[i]);
    const R = this.radius + Math.hypot(...C.map((x, i) => x - this.center[i]));
    const D1 = this.radius / Math.sin(FOV / 2) / fit / this.zoom, D0 = h / (2 * F0.s * Math.tan(FOV / 2));
    const D = Math.pow(D0, 1 - u) * Math.pow(D1, u);
    const near = Math.max(D - 1.5 * R, D * 0.02), far = D + 1.5 * R, d = near - far, f = 1 / Math.tan(FOV / 2);
    const A = fromQuat(partial(this.q, u)), t = [0, 4, 8].map(i => -(A[i] * C[0] + A[i + 1] * C[1] + A[i + 2] * C[2]));
    return {
      m: Float32Array.of(f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0),
      v: new Float32Array([A[0], A[4], A[8], 0, A[1], A[5], A[9], 0, A[2], A[6], A[10], 0, t[0], t[1], t[2] - D, 1]),
    };
  }
  draw() {
    const { gl, canvas: c } = this, dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (!W || !H || this.lost) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const { m, v } = this.matrices(w, h);
    for (const g of [this.tri, this.line]) {
      if (!g.count) continue;
      gl.useProgram(g.P);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
      let o = 0;
      for (let i = 0; i < 4; i++) {
        if (i >= g.attributes.length) { gl.disableVertexAttribArray(i); continue; }
        const n = g.attributes[i][1];
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 4 * g.size, 4 * o);
        o += n;
      }
      gl.uniformMatrix4fv(g.uniforms.m, false, m);
      gl.uniformMatrix4fv(g.uniforms.v, false, v);
      gl.uniform3fv(g.uniforms.back, this.back);   // a uniform that a program does not have is ignored
      gl.uniform2f(g.uniforms.px, W / 2, H / 2);
      gl.uniform1f(g.uniforms.w, this.width * dpr);
      gl.drawArrays(gl.TRIANGLES, 0, g.count);
    }
  }
}
function qmul([a, b, c, d], [w, x, y, z]) {
  return [
    a * w - b * x - c * y - d * z, a * x + b * w + c * z - d * y,
    a * y - b * z + c * w + d * x, a * z + b * y - c * x + d * w,
  ];
}
// the part u of the rotation q
function partial(q, u) {
  const s = q[0] < 0 ? -1 : 1, a = Math.acos(Math.min(1, s * q[0])), k = a < 1e-6 ? u : Math.sin(u * a) / Math.sin(a);
  return [Math.cos(u * a), s * k * q[1], s * k * q[2], s * k * q[3]];
}
