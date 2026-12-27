/* Turns a depth estimate (plus a 3D face fit, for people) into a cavity: 0 = block surface, 1 = deepest point. */
const NX = 301, NY = 376, NN = NX * NY, ASPECT = 0.8;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function blur(src, sigma) { // three box passes, close to a Gaussian
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2)), n = 2 * r + 1;
  let a = Float32Array.from(src), b = new Float32Array(NN);
  const pass = (count, len, step, stride) => {
    for (let l = 0; l < count; l++) {
      const o = l * stride, last = o + (len - 1) * step; let s = a[o] * r;
      for (let i = 0; i < r; i++) s += a[o + Math.min(i, len - 1) * step];
      for (let i = 0; i < len; i++) {
        s += i + r < len ? a[o + (i + r) * step] : a[last];
        b[o + i * step] = s / n;
        s -= i - r >= 0 ? a[o + (i - r) * step] : a[o];
      }
    }
    [a, b] = [b, a];
  };
  for (let k = 0; k < 3; k++) { pass(NY, NX, 1, NX); pass(NX, NY, NX, 1); }
  return a;
}
function extreme(src, r, sign) { // sliding min (sign 1) or max (sign -1), square window
  let a = src;
  for (const [step, len, count, stride] of [[1, NX, NY, NX], [NX, NY, NX, 1]]) {
    const b = new Float32Array(NN);
    for (let l = 0; l < count; l++) for (let i = 0; i < len; i++) {
      let m = Infinity; for (let k = Math.max(0, i - r); k <= Math.min(len - 1, i + r); k++) m = Math.min(m, sign * a[l * stride + k * step]);
      b[l * stride + i * step] = sign * m;
    }
    a = b;
  }
  return a;
}
function distance(inside, W = NX, H = NY) { // distance in cells to the nearest outside cell
  const d = new Float32Array(W * H), g = (x, y) => x < 0 || y < 0 || x >= W || y >= H ? 1e4 : d[y * W + x];
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? 1e4 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1.414, g(x + 1, y - 1) + 1.414); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1.414, g(x - 1, y + 1) + 1.414); }
  return d;
}
function otsu(v, keep) {
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < v.length; i++) if (!keep || keep[i]) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
  const B = 128, c = new Float64Array(B), k = (B - 1) / (hi - lo || 1); let n = 0, sum = 0;
  for (let i = 0; i < v.length; i++) if (!keep || keep[i]) { const b = (v[i] - lo) * k | 0; c[b]++; n++; sum += b; }
  let w = 0, s = 0, best = -1, t = 0;
  for (let i = 0; i < B; i++) { w += c[i]; s += i * c[i]; if (!w || w === n) continue; const q = (sum * w / n - s) ** 2 / (w * (n - w)); if (q > best) { best = q; t = i; } }
  return lo + (t + 1) / k;
}
function components(mask, W, H) { // labels each blob; returns [{id, area, cx, cy}], labels
  const lab = new Int32Array(W * H), out = [], st = [];
  for (let s = 0; s < W * H; s++) if (mask[s] && !lab[s]) {
    const id = out.length + 1; let area = 0, sx = 0, sy = 0; lab[s] = id; st.push(s);
    while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; area++; sx += x; sy += y;
      if (x && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = id; st.push(i - 1); } if (x < W - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = id; st.push(i + 1); }
      if (y && mask[i - W] && !lab[i - W]) { lab[i - W] = id; st.push(i - W); } if (y < H - 1 && mask[i + W] && !lab[i + W]) { lab[i + W] = id; st.push(i + W); } }
    out.push({ id, area, cx: sx / area, cy: sy / area });
  }
  return [out, lab];
}
const quantile = (a, q) => { const s = Float32Array.from(a).sort(); return s[clamp(Math.round(q * (s.length - 1)), 0, s.length - 1)]; };

function rasterFace(pts, tris, frame) { // paints the fitted face's depth onto the grid, NaN elsewhere
  const z = new Float32Array(NN).fill(NaN), X = i => (pts[3 * i] - frame.x) / frame.w * (NX - 1), Y = i => (pts[3 * i + 1] - frame.y) / frame.h * (NY - 1);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]], ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c);
    const D = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(D) < 1e-6) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(NY - 1, Math.max(ay, by, cy)); y++)
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(NX - 1, Math.max(ax, bx, cx)); x++) {
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / D, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / D, w = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
        const q = u * pts[3 * a + 2] + v * pts[3 * b + 2] + w * pts[3 * c + 2], i = y * NX + x; if (!(z[i] > q)) z[i] = q;
      }
  }
  // round off the facets of the coarse mesh, ignoring cells outside it
  const on = new Float32Array(NN), q = new Float32Array(NN); for (let i = 0; i < NN; i++) if (z[i] === z[i]) { on[i] = 1; q[i] = z[i]; }
  const a = blur(q, 3.2), b = blur(on, 3.2); for (let i = 0; i < NN; i++) if (on[i]) z[i] = a[i] / b[i];
  return z;
}

function sampleDepth(dep, frame) {
  const o = new Float32Array(NN), { d, w, h, region: r } = dep;
  for (let j = 0; j < NY; j++) { const v = clamp((frame.y + j / (NY - 1) * frame.h - r.y) / r.h * h - 0.5, 0, h - 1.001), y = v | 0, fy = v - y;
    for (let i = 0; i < NX; i++) { const u = clamp((frame.x + i / (NX - 1) * frame.w - r.x) / r.w * w - 0.5, 0, w - 1.001), x = u | 0, fx = u - x, k = y * w + x;
      o[j * NX + i] = (d[k] * (1 - fx) + d[k + 1] * fx) * (1 - fy) + (d[k + w] * (1 - fx) + d[k + w + 1] * fx) * fy; } }
  return o;
}

/* Everything that depends only on the photo and framing. */
function analyse({ dep, face, tris, frame, luma, photo }) {
  let v, z0, z1, unit, keep = null, front = null; // front: how far each point is on the subject's side (above 0) or the background's
  if (face) {
    const m = rasterFace(face, tris, frame), on = new Uint8Array(NN); for (let i = 0; i < NN; i++) on[i] = m[i] === m[i] ? 1 : 0;
    const P = i => [face[3 * i], face[3 * i + 1], face[3 * i + 2]], L = P(234), R = P(454);
    unit = Math.hypot(L[0] - R[0], L[1] - R[1], L[2] - R[2]);
    const cells = unit / frame.w * NX, dist = blur(distance(on), 2), ear = Math.min(L[2], R[2]);
    z1 = -Infinity; for (let i = 0; i < 468; i++) z1 = Math.max(z1, face[3 * i + 2]);
    v = new Float32Array(NN);
    if (dep) {
      const d = sampleDepth(dep, frame); let n = 0, sd = 0, sz = 0, dd = 0, zz = 0, dz = 0;
      for (let i = 0; i < NN; i++) if (on[i]) { n++; sd += d[i]; sz += m[i]; }
      if (n < 50) return analyse({ dep, face: null, tris, frame, luma, photo });
      const inFace = new Float32Array(n), low = quantile(d, 0.08); for (let i = 0, k = 0; i < NN; i++) if (on[i]) inFace[k++] = d[i];
      const near10 = quantile(inFace, 0.1), gap10 = Math.max(near10 - low, 1e-3); front = new Float32Array(NN); for (let i = 0; i < NN; i++) front[i] = (d[i] - low) / gap10 - 0.5;
      sd /= n; sz /= n; for (let i = 0; i < NN; i++) if (on[i]) { const p = d[i] - sd, q = m[i] - sz; dd += p * p; zz += q * q; dz += p * q; }
      const corr = dz / Math.sqrt(dd * zz + 1e-12), a = Math.sqrt(zz / (dd + 1e-9)) * clamp(corr, 0.4, 1);
      z0 = ear - 0.16 * unit;
      // Carry the fitted face's depth outwards so hair, ears and neck join it without a step, and stop hats, collars and hands sitting deeper than the face.
      const gap = new Float32Array(NN), near = new Float32Array(NN), solid = new Float32Array(NN), soft = 0.1 * unit, mean = ear + 0.35 * (z1 - ear);
      for (let i = 0; i < NN; i++) { d[i] = sz + a * (d[i] - sd); if (on[i]) { solid[i] = 1; near[i] = m[i]; gap[i] = m[i] - d[i]; } }
      const sg = cells * 0.13, bs = blur(solid, sg), bn = blur(near, sg), bg = blur(gap, sg), base = blur(d, Math.max(2, cells * 0.05)), far = 0.03;
      for (let i = 0; i < NN; i++) {
        const l = d[i] + bg[i] / (bs[i] + far), cap = (bn[i] + far * mean) / (bs[i] + far) + 0.1 * unit; v[i] = l > cap - soft ? cap - soft * Math.exp(-(l - cap + soft) / soft) : l;
        if (on[i]) v[i] += smooth(dist[i] / (cells * 0.14)) * (m[i] + 0.4 * (d[i] - base[i]) - v[i]);
      }
      const [cs, lab] = components(v.map(q => q > z0 ? 1 : 0), NX, NY), drop = new Set(cs.filter(c => c.area < NN * 0.01).map(c => c.id)); // specks
      for (let i = 0; i < NN; i++) if (drop.has(lab[i])) v[i] = z0 - unit;
      // keep the head and neck; let everything further out settle back to the block's surface
      const fx = ((L[0] + R[0]) / 2 - frame.x) / frame.w * NX, fy = ((face[31] + face[457]) / 2 - frame.y) / frame.h * NY - cells * 0.12;
      keep = new Float32Array(NN); for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) keep[j * NX + i] = smooth((1.32 - Math.hypot((i - fx) / (cells * 0.92), (j - fy) / (cells * 1.12))) / 0.46);
    } else { z0 = ear; for (let i = 0; i < NN; i++) v[i] = on[i] ? z0 + smooth(dist[i] / (cells * 0.09)) * (m[i] - z0) : z0 - unit; }
  } else {
    const raw = sampleDepth(dep, frame), r = 3; v = extreme(extreme(raw, r, 1), r, -1); // opening removes whiskers and stray hairs
    const ins = new Uint8Array(NN); for (let i = 0; i < NN; i++) { const x = frame.x + (i % NX) / (NX - 1) * frame.w, y = frame.y + (i / NX | 0) / (NY - 1) * frame.h; ins[i] = !photo || x >= 0 && y >= 0 && x <= photo.width && y <= photo.height ? 1 : 0; }
    const t = otsu(v, ins), mask = new Uint8Array(NN); for (let i = 0; i < NN; i++) mask[i] = ins[i] && v[i] > t ? 1 : 0;
    const [cs, lab] = components(mask, NX, NY); let id = 0, best = -1;
    for (const c of cs) { const s = c.area * Math.exp(-(((c.cx / NX - 0.5) ** 2 + (c.cy / NY - 0.5) ** 2) * 6)); if (s > best) { best = s; id = c.id; } }
    const inn = [], keep = new Uint8Array(NN); for (let i = 0; i < NN; i++) if (lab[i] === id) { keep[i] = 1; inn.push(v[i]); }
    if (!inn.length) for (let i = 0; i < NN; i++) { keep[i] = 1; inn.push(v[i]); }
    { const lo = quantile(v, 0.08), top = Math.max(quantile(inn, 0.3) - lo, 1e-3); front = new Float32Array(NN); for (let i = 0; i < NN; i++) front[i] = !ins[i] ? -1 : (raw[i] - t) / top + (keep[i] ? 0 : raw[i] > t ? -1 : 0); }
    z0 = quantile(inn, 0.04); z1 = quantile(inn, 0.995); const span = Math.max(1e-3, z1 - z0), dist = distance(keep); let far = 1; for (const q of dist) if (q < 1e4) far = Math.max(far, q);
    far = Math.min(far, NX * 0.45);
    const dome = new Float32Array(NN); for (let i = 0; i < NN; i++) { const q = clamp(dist[i] / far, 0, 1); dome[i] = Math.sqrt(q * (2 - q)); }
    const db = blur(dome, 5), kb = blur(Float32Array.from(keep), 1.5);
    for (let i = 0; i < NN; i++) { const q = clamp((v[i] - z0) / span, 0, 1.05); v[i] = (0.68 * q + 0.32 * db[i]) * smooth(kb[i] * 2 - 0.5) - (1 - kb[i]) * 0.5; }
    z0 = 0; z1 = 0; for (const q of v) z1 = Math.max(z1, q); unit = z1 * 1.3;
  }
  if (photo) { // empty space beyond the photo's edge stays flat
    const near = (p, len, size, n) => Float32Array.from({ length: n }, (_, i) => { const q = p + i / (n - 1) * len; return smooth(Math.min(p < 0 ? q / size : 1, p + len > size ? (size - q) / size : 1) / 0.05); });
    const kx = near(frame.x, frame.w, photo.width, NX), ky = near(frame.y, frame.h, photo.height, NY); keep = keep || new Float32Array(NN).fill(1);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) keep[j * NX + i] *= kx[i] * ky[j];
  }
  const lb = luma && blur(luma, NX * 0.022), tex = new Float32Array(NN);
  if (luma) for (let i = 0; i < NN; i++) tex[i] = clamp((luma[i] - lb[i]) * 2.4, -0.5, 0.5);
  const fine = blur(v, 5); for (let i = 0; i < NN; i++) fine[i] = v[i] - fine[i];
  return { v, z0, z1, unit, keep, luma, front, frame: { ...frame }, tex: luma ? blur(tex, 0.8) : tex, fine };
}

/* The subject's outline, snapped to edges in the photo (a guided filter). 1 on the subject, 0 on the background. */
function subject(A, cut) {
  let m = new Float32Array(NN); for (let i = 0; i < NN; i++) m[i] = A.front[i] > cut * 0.45 ? 1 : 0;
  const drop = q => { const [cs, lab] = components(m.map(v => v > 0.5 === q ? 1 : 0), NX, NY), bad = new Set(cs.filter(c => c.area < NN * 0.012).map(c => c.id)); for (let i = 0; i < NN; i++) if (bad.has(lab[i])) m[i] = q ? 0 : 1; };
  drop(true); drop(false);
  const s = 3, I = A.luma, mul = (a, b) => a.map((v, i) => v * b[i]), mi = blur(I, s), mp = blur(m, s), ip = blur(mul(I, m), s), ii = blur(mul(I, I), s), a = new Float32Array(NN), b = new Float32Array(NN);
  for (let i = 0; i < NN; i++) { a[i] = (ip[i] - mi[i] * mp[i]) / (ii[i] - mi[i] * mi[i] + 1.5e-3); b[i] = mp[i] - a[i] * mi[i]; }
  const ma = blur(a, s), mb = blur(b, s); for (let i = 0; i < NN; i++) m[i] = smooth((ma[i] * I[i] + mb[i] - 0.3) / 0.4);
  return m;
}
/* The photo as shades for photo glow, 0 dark to 1 bright. scene: 'photo' keeps the background, 'bright' or 'dark' replaces it. */
function tones(A, scene, cut) {
  const L = A.luma, m = scene === 'photo' || !A.front ? null : subject(A, cut); let some = L;
  if (m) { some = L.filter((_, i) => m[i] > 0.9); if (some.length < NN * 0.03) some = L; }
  const lo = quantile(some, 0.02), span = Math.max(quantile(some, 0.98) - lo, 0.05), wide = blur(L, NX * 0.05), o = new Float32Array(NN), flat = scene === 'dark' ? 0.06 : 0.94;
  for (let i = 0; i < NN; i++) { const v = clamp((L[i] - lo) / span + 0.35 * (L[i] - wide[i]) / span, 0, 1); o[i] = m ? flat + (v - flat) * m[i] : v; }
  return blur(o, 0.6);
}
/* Slides and scales a finished analysis to a new framing, so the preview can follow a drag without waiting. */
function reframe(A, f) {
  const g = A.frame, o = { ...A, frame: { ...f } }, sx = f.w / g.w, sy = f.h / g.h, ox = (f.x - g.x) / g.w * (NX - 1), oy = (f.y - g.y) / g.h * (NY - 1), out = A.z0 - A.unit, k = new Int32Array(NN), wx = new Float32Array(NN), wy = new Float32Array(NN);
  for (let j = 0, n = 0; j < NY; j++) { const y = oy + j * sy; for (let i = 0; i < NX; i++, n++) { const x = ox + i * sx; if (x < 0 || y < 0 || x > NX - 1 || y > NY - 1) { k[n] = -1; continue; } const a = Math.min(x | 0, NX - 2), b = Math.min(y | 0, NY - 2); k[n] = b * NX + a; wx[n] = x - a; wy[n] = y - b; } }
  const pull = (s, d) => { if (!s) return s; const q = new Float32Array(NN); for (let n = 0; n < NN; n++) { const c = k[n]; if (c < 0) q[n] = d; else { const u = wx[n], t = wy[n], p = s[c] + (s[c + 1] - s[c]) * u, r = s[c + NX] + (s[c + NX + 1] - s[c + NX]) * u; q[n] = p + (r - p) * t; } } return q; };
  o.v = pull(A.v, out); o.tex = pull(A.tex, 0); o.fine = pull(A.fine, 0); o.keep = pull(A.keep, 1); o.tone = pull(A.tone, 0.5); o.frame = { ...f }; return o;
}

/* Applies the sliders. Fast enough to run on every drag of a slider. */
function shape(A, { detail = 0.4, cut = 0 }) {
  const o = new Float32Array(NN), z0 = A.z0 + cut * 0.45 * A.unit, span = Math.max(1e-6, Math.max(A.z1, z0 + 0.3 * A.unit) - z0), k = 0.025;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const n = j * NX + i; let h = (A.v[n] - z0) / span;
    const on = smooth(h / 0.15); h += on * detail * (clamp(A.fine[n] / span, -0.08, 0.08) * 1.2 + A.tex[n] * 0.085);
    h = h > 0.6 ? h : h < -0.4 ? 0 : k * Math.log1p(Math.exp(h / k)) - k * 0.02;
    const e = Math.min(i, NX - 1 - i, j, NY - 1 - j) / NX; // flat rim, then a soft fall into the cavity
    o[n] = h * smooth((e - 0.035) / 0.11) * (A.keep ? A.keep[n] : 1);
  }
  const s = blur(o, 0.8); let hi = 1e-6; for (const q of s) hi = Math.max(hi, q);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const n = j * NX + i, e = Math.min(i, NX - 1 - i, j, NY - 1 - j); s[n] = e < 8 ? 0 : clamp(s[n] / hi, 0, 1); }
  return s;
}

/* Finds a pet's head from a rough depth pass over the whole photo. */
function findHead(c, pw, ph) {
  const { d, w: W, h: H, region: r } = c, ins = new Uint8Array(W * H), px = r.w / W;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = r.x + (x + 0.5) * px, Y = r.y + (y + 0.5) * px; ins[y * W + x] = X > 0 && Y > 0 && X < pw && Y < ph ? 1 : 0; }
  const t = otsu(d, ins), mask = ins.map((q, i) => q && d[i] > t ? 1 : 0), [cs, lab] = components(mask, W, H); if (!cs.length) return null;
  const mid = [(pw / 2 - r.x) / px, (ph / 2 - r.y) / px]; let best = -1, id = 0, area = 0;
  for (const q of cs) { const s = q.area * Math.exp(-(((q.cx - mid[0]) / W) ** 2 + ((q.cy - mid[1]) / H) ** 2) * 4); if (s > best) { best = s; id = q.id; area = q.area; } }
  const wide = new Float32Array(H), first = new Int32Array(H).fill(W), last = new Int32Array(H).fill(-1), sum = new Float64Array(H); let top = H, B = 0;
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) if (lab[y * W + x] === id) { wide[y]++; sum[y] += x; first[y] = Math.min(first[y], x); last[y] = x; } if (wide[y] > 2) { if (top === H) top = y; B = y; } }
  // a close-up runs off the sides of the photo well above its lowest part; otherwise the head is at the top of the shape
  const x0 = Math.max(0, -r.x / px), x1 = Math.min(W, (pw - r.x) / px); let L = W, R = 0, cutoff = 0;
  for (let y = top; y <= B; y++) { L = Math.min(L, first[y]); R = Math.max(R, last[y]); if (y < top + (B - top) * 0.6 && (first[y] <= x0 + 2 || last[y] >= x1 - 3)) cutoff++; }
  const big = cutoff > (B - top) * 0.25 || top <= Math.max(0, -r.y / px) + 2; let s = Math.max(R - L, B - top), cx = (L + R) / 2, cy = (top + B) / 2, hh = s;
  if (big) { // lean towards the nose, the nearest part, and stay on the photo
    const top5 = []; for (let i = 0; i < d.length; i++) if (lab[i] === id) top5.push(d[i]); const q = quantile(top5, 0.95); let sx = 0, n = 0; for (let i = 0; i < d.length; i++) if (lab[i] === id && d[i] >= q) { sx += i % W; n++; }
    const half = Math.min(hh, ph * 1.05 / px) * ASPECT / 2; cx = 0.4 * cx + 0.6 * sx / n; if (x1 - x0 > 2 * half) cx = clamp(cx, x0 + half, x1 - half);
  } else {
    const lim = Math.min((B - top) * 0.5, Math.sqrt(area) * 0.62); let acc = 0; s = lim * 0.4;
    for (let k = 1; k <= lim; k++) { acc += wide[top + k - 1]; if (acc / k >= 0.7 * k) s = Math.max(s, k); }
    let sx = 0, n = 0; for (let y = top; y < top + s * 0.7; y++) { sx += sum[y]; n += wide[y]; }
    cx = sx / n; cy = top + s * 0.52; hh = s * 1.4;
  }
  return { cx: r.x + cx * px, cy: r.y + cy * px, h: Math.min(hh * px, ph * 1.05) };
}
