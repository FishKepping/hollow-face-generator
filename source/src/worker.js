/* Runs the three small neural networks off the main thread. */
let depthS, faceS, lmS, backend = '', depthSize;
const post = (m, t) => self.postMessage(m, t || []);

function bytes(b64) { // the offline page sends base64 text, the website sends bytes
  if (typeof b64 !== 'string') return b64;
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
  const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u;
}
const unzip = async b64 => new Uint8Array(await new Response(new Blob([bytes(b64)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

/* The depth weights ship once, as 8-bit numbers. `cpu` rebuilds a model that multiplies in 8 bits, `gpu` one in float32. */
function rebuild(p, kind) {
  const n = new DataView(p.buffer, p.byteOffset).getUint32(0, true), { total, segs } = JSON.parse(new TextDecoder().decode(p.subarray(4, 4 + n)))[kind], base = p.byteOffset + 4 + n, out = new Uint8Array(total);
  let o = 0;
  for (const [t, at, x, rows, cols] of segs) {
    if (t === 'l') { out.set(new Uint8Array(p.buffer, base + at, x), o); o += x; continue; }
    if (t === 'c' && kind === 'cpu') { out.set(new Uint8Array(p.buffer, base + at, rows * cols), o); o += rows * cols; continue; }
    const count = t === 'c' ? rows * cols : rows, k = new Int8Array(p.buffer, base + at, count), f = new Float32Array(count);
    if (t === 'c') { const sc = new Float32Array(p.buffer, base + x, cols); for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) f[i] = k[i] * sc[c]; }
    else { const sc = new Float32Array(p.buffer, base + x, Math.ceil(count / cols)); for (let i = 0, b = 0; i < count; b++) { const v = sc[b], e = Math.min(count, i + cols); for (; i < e; i++) f[i] = k[i] * v; } }
    out.set(new Uint8Array(f.buffer), o); o += 4 * count;
  }
  return out;
}

async function init(m) {
  let gpu = false;
  if (!m.forceCpu && self.navigator.gpu) { try { const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); gpu = !!a && (m.forceGpu || !(a.info && a.info.isFallbackAdapter)); } catch (e) {} }
  const kit = gpu ? m.gpu : m.cpu, url = t => URL.createObjectURL(new Blob([t], { type: 'text/javascript' })), pack = bytes(m.depth);
  importScripts(url(kit.js));
  const [w, f, l] = await Promise.all([unzip(kit.wasm), unzip(m.face), unzip(m.lm)]);
  ort.env.logLevel = 'error'; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = w.buffer; ort.env.wasm.wasmPaths = { mjs: url(kit.mjs) };
  const cpu = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
  faceS = await ort.InferenceSession.create(f, cpu); lmS = await ort.InferenceSession.create(l, cpu);
  depthSize = gpu ? [518, 420] : [392, 322];
  depthS = await ort.InferenceSession.create(rebuild(pack, gpu ? 'gpu' : 'cpu'), gpu ? { ...cpu, executionProviders: ['webgpu'] } : cpu);
  backend = gpu ? 'gpu' : 'cpu';
  if (gpu) { const n = 3 * depthSize[0] * depthSize[1], t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = Math.sin(i / 97); if (!sane(await runDepth(t, depthSize))) throw new Error('unusable GPU output'); }
  post({ type: 'ready', backend });
}

function sane(d) { let lo = Infinity, hi = -Infinity; for (const v of d) { if (!(v > -1e6 && v < 1e6)) return false; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo > 1e-3; }

async function runDepth(chw, size) {
  const r = await depthS.run({ image: new ort.Tensor('float32', chw, [1, 3, ...size]) });
  const o = r[depthS.outputNames[0]], d = new Float32Array(await o.getData()); o.dispose(); return d;
}

/* Draw a region of the photo (centre, size, roll) into a w*h buffer. Areas outside the photo repeat its edge colour. */
let photo, edge;
function setPhoto(b) {
  photo = b;
  const c = new OffscreenCanvas(1, 1), x = c.getContext('2d'); x.drawImage(b, 0, 0, 1, 1);
  const p = x.getImageData(0, 0, 1, 1).data; edge = `rgb(${p[0]},${p[1]},${p[2]})`;
}
function grab(cx, cy, w, h, W, H, roll = 0) {
  const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = edge; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high';
  x.translate(W / 2, H / 2); x.scale(W / w, H / h); x.rotate(-roll); x.translate(-cx, -cy); x.drawImage(photo, 0, 0);
  return x.getImageData(0, 0, W, H).data;
}
function chw(px, n, f) { const o = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) o[c * n + i] = f(px[4 * i + c], c); return o; }
const M = [0.485, 0.456, 0.406], S = [0.229, 0.224, 0.225];

const SMALL = [224, 182];
async function depthOf(r, size) {
  const [H, W] = size, d = await runDepth(chw(grab(r.x + r.w / 2, r.y + r.h / 2, r.w, r.h, W, H), H * W, (v, c) => (v / 255 - M[c]) / S[c]), size);
  if (!sane(d)) throw new Error('unusable depth');
  return { d, w: W, h: H, region: r };
}
/* The whole photo, padded to the block's shape. */
function whole() { const s = Math.max(photo.width / 4, photo.height / 5), w = 4 * s, h = 5 * s; return { x: (photo.width - w) / 2, y: (photo.height - h) / 2, w, h }; }

async function findFace() {
  const s = Math.max(photo.width / 320, photo.height / 240), w = 320 * s, h = 240 * s, cx = photo.width / 2, cy = photo.height / 2;
  const r = await faceS.run({ input: new ort.Tensor('float32', chw(grab(cx, cy, w, h, 320, 240), 76800, v => (v - 127) / 128), [1, 3, 240, 320]) });
  const sc = r.scores.data, bx = r.boxes.data; let best = -1, bs = 0;
  for (let i = 0; i < 4420; i++) {
    if (sc[2 * i + 1] < 0.75) continue;
    const a = (bx[4 * i + 2] - bx[4 * i]) * (bx[4 * i + 3] - bx[4 * i + 1]) * sc[2 * i + 1];
    if (a > bs) { bs = a; best = i; }
  }
  if (best < 0) return null;
  const b = [0, 1, 2, 3].map(k => k % 2 ? bx[4 * best + k] * h + cy - h / 2 : bx[4 * best + k] * w + cx - w / 2);
  let fx = (b[0] + b[2]) / 2, fy = (b[1] + b[3]) / 2, fs = Math.max(b[2] - b[0], b[3] - b[1]) * 1.5, roll = 0, pts;
  for (let pass = 0; pass < 2; pass++) {
    const px = grab(fx, fy, fs, fs, 256, 256, roll), inp = new Float32Array(196608);
    for (let i = 0; i < 65536; i++) for (let c = 0; c < 3; c++) inp[3 * i + c] = px[4 * i + c] / 255;
    const o = await lmS.run({ [lmS.inputNames[0]]: new ort.Tensor('float32', inp, [1, 256, 256, 3]) });
    let L, conf = 0; for (const k of lmS.outputNames) { const t = o[k]; if (t.data.length > 1000) L = t.data; else conf = Math.max(conf, t.data[0]); }
    if (conf < 0.5) return null;
    pts = new Float32Array(468 * 3); const k = fs / 256, c = Math.cos(roll), sn = Math.sin(roll);
    for (let i = 0; i < 468; i++) { const u = (L[3 * i] - 128) * k, v = (L[3 * i + 1] - 128) * k; pts[3 * i] = fx + u * c - v * sn; pts[3 * i + 1] = fy + u * sn + v * c; pts[3 * i + 2] = -L[3 * i + 2] * k; }
    roll = Math.atan2(pts[3 * 263 + 1] - pts[3 * 33 + 1], pts[3 * 263] - pts[3 * 33]);
    fx = (pts[3 * 10] + pts[3 * 152]) / 2; fy = (pts[3 * 10 + 1] + pts[3 * 152 + 1]) / 2;
    fs = 1.5 * Math.max(Math.hypot(pts[30] - pts[456], pts[31] - pts[457]), Math.hypot(pts[702] - pts[1362], pts[703] - pts[1363]));
  }
  return pts;
}

/* First runs are slower, so get them out of the way while the person picks a photo. */
async function warm() {
  try {
    await faceS.run({ input: new ort.Tensor('float32', new Float32Array(230400), [1, 3, 240, 320]) }); await lmS.run({ [lmS.inputNames[0]]: new ort.Tensor('float32', new Float32Array(196608), [1, 256, 256, 3]) });
    if (backend === 'cpu') await runDepth(new Float32Array(3 * 140 * 112), [140, 112]);
  } catch (e) {}
}
let line = Promise.resolve(); // one job at a time, in order
async function handle(m) {
  try {
    if (m.type === 'init') await init(m);
    else if (m.type === 'photo') { setPhoto(m.bitmap); const face = await findFace(); post({ type: 'found', id: m.id, face, coarse: face ? null : await depthOf(whole(), backend === 'cpu' ? SMALL : depthSize) }); }
    else if (m.type === 'depth') { const t = performance.now(), r = await depthOf(m.region || whole(), m.region || backend === 'gpu' ? depthSize : SMALL); post({ type: 'depth', id: m.id, coarse: !m.region, ...r, ms: performance.now() - t }, [r.d.buffer]); }
  } catch (e) { console.warn(e); post({ type: 'error', id: m.id, stage: m.type, backend: backend || (m.forceCpu ? 'cpu' : 'gpu'), message: String(e && e.message || e) }); }
}
self.onmessage = ({ data }) => { line = line.then(() => handle(data)); if (data.type === 'init') line = line.then(() => backend && warm()); };
