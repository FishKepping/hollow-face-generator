/* Dragging, wheel, touchpad and two-finger pinch, reported the same way for the photo and the 3D preview. */
function gestures(el, { drag, zoom, hold }) {
  const at = new Map(), spot = (x, y) => { const b = el.getBoundingClientRect(); return [(x - b.left) / b.width, (y - b.top) / b.height]; };
  el.addEventListener('pointerdown', e => { at.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture(e.pointerId); if (hold) hold(true); });
  el.addEventListener('pointermove', e => {
    const p = at.get(e.pointerId); if (!p) return; const q = [e.clientX, e.clientY];
    if (at.size === 1) drag(q[0] - p[0], q[1] - p[1]);
    else { const o = [...at].find(([id]) => id !== e.pointerId)[1], was = Math.hypot(p[0] - o[0], p[1] - o[1]), now = Math.hypot(q[0] - o[0], q[1] - o[1]); if (was > 4 && now > 4) zoom(now / was, ...spot((q[0] + o[0]) / 2, (q[1] + o[1]) / 2)); }
    at.set(e.pointerId, q);
  });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { at.delete(e.pointerId); if (!at.size && hold) hold(false); });
  el.addEventListener('wheel', e => { e.preventDefault(); const d = e.deltaY * [1, 33, 400][e.deltaMode] * (e.ctrlKey ? 6 : 1); if (d) zoom(Math.exp(clamp(-d, -240, 240) * 0.0012), ...spot(e.clientX, e.clientY)); }, { passive: false });
}

/* Small WebGL2 viewer: the block standing on a shelf, swaying until someone drags it. */
function createView(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl) return null;
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, '#version 300 es\nprecision highp float;' + s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); } gl.linkProgram(p); return p; };
  const solid = prog(`layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in float t; uniform mat4 M, V; out vec3 N, W, O, NL; out float F; void main(){ O=p; NL=n; F=t; vec4 w=M*vec4(p,1.); W=w.xyz; N=mat3(M)*n; gl_Position=V*w; }`,
    `in vec3 N, W, O, NL; in float F; uniform vec3 L, E; uniform vec4 G; out vec4 o; void main(){ vec3 n=normalize(N), e=normalize(E-W); float d=max(0.,dot(n,L)*.88+.12), b=max(0.,dot(n,normalize(vec3(-L.x,.15,.8)))); float s=pow(max(0.,dot(n,normalize(L+e))),28.)*.10; vec3 c=vec3(1.,.985,.96)*d*.86+vec3(.86,.80,.88)*b*.20+vec3(.13,.10,.12)+s; if(G.x>.5){ // lamp behind an open back: light soaks through the thin shell
      vec3 b=O-vec3(0.,.5,-1.05); float m=dot(b,b), f=max(0.,dot(normalize(NL),normalize(b))), even=G.y;
      float g=mix(f*1.15/m*exp(-.45*(F-1.6)),(.72+.28*f)*exp(-.8*(F-.8)),even)*step(.5,G.w); c=c*.17*vec3(.8,.78,1.)*(1.-.6*even)+g*vec3(1.05,.83,.60);
      if(G.w<.2) c+=vec3(1.,.85,.65)*max(0.,dot(normalize(NL),normalize(-b)))*.7/m; }
    o=vec4(pow(min(c,1.),vec3(.9)),1.); }`);
  const shelf = prog(`layout(location=0) in vec3 p; uniform mat4 V; out vec3 W; void main(){ W=p; gl_Position=V*vec4(p,1.); }`,
    `in vec3 W; uniform vec4 B; uniform float R, K; out vec4 o; void main(){ vec2 q=W.xz; float c=cos(R),s=sin(R); q=vec2(c*q.x-s*q.y,s*q.x+c*q.y); vec2 d=max(abs(q)-B.xy,0.); float k=exp(-length(d)*7.); if(W.y<-.0005){ o=vec4(.20,.085,.12,1.); } else o=vec4(mix(vec3(.36,.17,.22),vec3(.07,.02,.04),k*.85),1.); o.rgb*=K; }`);
  const mk = () => { const a = gl.createVertexArray(), b = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()]; gl.bindVertexArray(a); [0, 1].forEach(i => { gl.bindBuffer(gl.ARRAY_BUFFER, b[i]); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b[2]); return { a, b, n: 0 }; };
  const thick = gl.createBuffer();
  const face = mk(), rear = mk(), box = mk(), ground = mk(), fill = (g, p, n, i) => { gl.bindVertexArray(g.a); gl.bindBuffer(gl.ARRAY_BUFFER, g.b[0]); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, g.b[1]); gl.bufferData(gl.ARRAY_BUFFER, n, gl.DYNAMIC_DRAW); if (i) { gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW); g.n = i.length; } };
  const gi = new Uint32Array((NX - 1) * (NY - 1) * 6); for (let j = 0, t = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i, c = a + NX; gi[t++] = a; gi[t++] = c; gi[t++] = c + 1; gi[t++] = a; gi[t++] = c + 1; gi[t++] = a + 1; }
  for (const m of [face, rear]) fill(m, new Float32Array(NN * 3), new Float32Array(NN * 3), gi);
  gl.bindVertexArray(face.a); gl.bindBuffer(gl.ARRAY_BUFFER, thick); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(NN), gl.DYNAMIC_DRAW); /* Safari's engine draws nothing from an empty buffer */ gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
  const g = [-4, 0, -.9, 4, 0, -.9, 4, 0, .62, -4, 0, .62, -4, -.07, .62, 4, -.07, .62, -4, -.001, .62, 4, -.001, .62];
  fill(ground, new Float32Array(g), new Float32Array(24), new Uint32Array([0, 3, 2, 0, 2, 1, 6, 4, 5, 6, 5, 7]));
  let T = 0.3, yaw = 0.35, pitch = 0.06, light = 'below', open = false, photoGlow = false, auto = !matchMedia('(prefers-reduced-motion: reduce)').matches, held = false, dirty = true, t0 = performance.now(), scale = 1;
  const P = new Float32Array(NN * 3), Q = new Float32Array(NN * 3), F = new Float32Array(NN);

  function set(h, height, depth, back) { // unit = block height
    const D = depth / height; T = thickness(depth, back) / height; open = !!back; photoGlow = !!(back && back.tone); const s = 1 / (NY - 1), w = ASPECT / 2;
    for (let j = 0, n = 0; j < NY; j++) for (let i = 0; i < NX; i++, n++) {
      P[3 * n] = i / (NX - 1) * ASPECT - w; P[3 * n + 1] = 1 - j / (NY - 1); P[3 * n + 2] = T / 2 - h[n] * D;
      const dx = (h[n + (i < NX - 1)] - h[n - (i > 0)]) * D, dy = (h[n + (j < NY - 1 ? NX : 0)] - h[n - (j > 0 ? NX : 0)]) * D, l = Math.hypot(dx, dy, 2 * s);
      Q[3 * n] = dx / l; Q[3 * n + 1] = -dy / l; Q[3 * n + 2] = 2 * s / l;
    }
    fill(face, P, Q);
    if (open) {
      const z = underside(h, height, depth, back), st = stepOf(height), ring = Math.ceil(WALL / st);
      for (let j = 0, n = 0; j < NY; j++) for (let i = 0; i < NX; i++, n++) {
        F[n] = Math.min(i, NX - 1 - i, photoGlow ? NY : j, NY - 1 - j) < ring ? 99 : photoGlow ? Math.max(shellAt(back, n), LIP - j * st) : back.min;
        P[3 * n + 2] = z[n] / height - T / 2; const dx = (z[n + (i < NX - 1)] - z[n - (i > 0)]) / height, dy = (z[n + (j < NY - 1 ? NX : 0)] - z[n - (j > 0 ? NX : 0)]) / height, l = Math.hypot(dx, dy, 2 * s);
        Q[3 * n] = dx / l; Q[3 * n + 1] = -dy / l; Q[3 * n + 2] = -2 * s / l;
      }
      fill(rear, P, Q); gl.bindBuffer(gl.ARRAY_BUFFER, thick); gl.bufferData(gl.ARRAY_BUFFER, F, gl.DYNAMIC_DRAW);
    }
    const p = [], q = [], x = [], z = T / 2, quad = (a, b, c, d, n) => { const k = p.length / 3; p.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) q.push(...n); x.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    quad([w, 0, z], [w, 0, -z], [w, 1, -z], [w, 1, z], [1, 0, 0]); quad([-w, 0, -z], [-w, 0, z], [-w, 1, z], [-w, 1, -z], [-1, 0, 0]);
    { const e = photoGlow ? z - LIP / height : -z; quad([-w, 1, z], [w, 1, z], [w, 1, e], [-w, 1, e], [0, 1, 0]); } if (!open) quad([w, 0, -z], [-w, 0, -z], [-w, 1, -z], [w, 1, -z], [0, 0, -1]);
    fill(box, new Float32Array(p), new Float32Array(q), new Uint32Array(x)); dirty = true;
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[4 * c + r] += a[4 * k + r] * b[4 * c + k]; return o; };
  function draw(now) {
    const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr); if (!W || !H) return;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; dirty = true; }
    if (auto && !held) { yaw = Math.sin((now - t0) / 2600) * 0.42; dirty = true; }
    if (!dirty) return; dirty = false;
    const asp = W / H, f = 4.5, dist = 4.9 * Math.max(1, 0.86 / asp) / scale, cp = Math.cos(pitch), sp = Math.sin(pitch), E = [0, 0.44 + sp * dist, cp * dist];
    const view = new Float32Array([1, 0, 0, 0, 0, cp, sp, 0, 0, -sp, cp, 0, 0, -0.44 * cp, -0.44 * sp - dist, 1]), near = 1, far = 20, pr = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]), V = mul(pr, view);
    const c = Math.cos(yaw), s = Math.sin(yaw), M = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    const glow = open && light === 'behind', L = light !== 'above' ? [-0.34, -0.62, 0.71] : [-0.34, 0.62, 0.71];
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const u = (p, n) => gl.getUniformLocation(p, n), run = g => { gl.bindVertexArray(g.a); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); };
    gl.useProgram(shelf); gl.uniformMatrix4fv(u(shelf, 'V'), false, V); gl.uniform4f(u(shelf, 'B'), ASPECT / 2, T / 2, 0, 0); gl.uniform1f(u(shelf, 'R'), yaw); gl.uniform1f(u(shelf, 'K'), glow ? 0.35 : 1); run(ground);
    gl.useProgram(solid); gl.uniformMatrix4fv(u(solid, 'V'), false, V); gl.uniformMatrix4fv(u(solid, 'M'), false, M); gl.uniform3fv(u(solid, 'L'), L); gl.uniform3fv(u(solid, 'E'), E); const G = k => gl.uniform4f(u(solid, 'G'), glow ? 1 : 0, photoGlow ? 1 : 0, 0, k); G(1); run(face); G(0.3); run(box); if (open) { G(0); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2); run(rear); gl.disable(gl.POLYGON_OFFSET_FILL); }
  }
  const loop = now => { if (!document.hidden && !view.paused) draw(now); requestAnimationFrame(loop); };
  const zoomBy = f => { scale = clamp(scale * f, 0.6, 2.4); dirty = true; };
  gestures(canvas, { hold: on => { held = on; if (on) auto = false; }, zoom: zoomBy, drag: (dx, dy) => { yaw += dx * 0.008; pitch = clamp(pitch + dy * 0.006, -0.05, 1.2); dirty = true; } });
  canvas.addEventListener('keydown', e => { if ('+=-'.includes(e.key)) { zoomBy(e.key === '-' ? 0.8 : 1.25); return; } const k = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, .08], ArrowDown: [0, -.08] }[e.key]; if (!k) return; e.preventDefault(); auto = false; yaw += k[0]; pitch = clamp(pitch + k[1], -0.05, 1.2); dirty = true; });
  const view = { set, zoom: zoomBy, paused: false, light: v => { light = v; dirty = true; }, sway: () => { auto = true; scale = 1; pitch = 0.06; t0 = performance.now(); dirty = true; }, pose: (y, p) => { auto = false; yaw = y; pitch = p; dirty = true; draw(performance.now()); } };
  requestAnimationFrame(loop); return view;
}
