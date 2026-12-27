/* Built lying on its back: x right, y up the face, z out of the cavity. The mesh is a closed solid.
   `back` describes the hidden side: null for solid, or { min, max, tone } in mm. With `tone` (0 dark to 1 bright, one value
   per grid point) the thickness follows the photo from max to min; without it the shell is even and min equals max. */
const BACK = 4, WALL = 3, LIP = 7; // mm: solid material behind the deepest point; side walls; depth of the top edge of photo glow
const thickness = (depth, back) => depth + (back ? back.max : BACK), stepOf = height => height / (NY - 1);
const shellAt = (back, n) => back.tone ? back.max - (back.max - back.min) * back.tone[n] : back.min;

function underside(h, height, depth, back) {
  const T = thickness(depth, back), st = stepOf(height), t = back.min, r = Math.ceil(t / st), out = new Float32Array(NN), top = new Float32Array(NN), ring = Math.ceil(WALL / st);
  for (let n = 0; n < NN; n++) { top[n] = T - h[n] * depth; out[n] = top[n] - t; }
  // nothing may come closer to the face than the minimum thickness, measured in any direction
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const q = t * t - (dx * dx + dy * dy) * st * st; if (q < 0 || !(dx || dy)) continue; const s = Math.sqrt(q);
    for (let j = Math.max(0, -dy); j < Math.min(NY, NY - dy); j++) for (let n = j * NX + Math.max(0, -dx), e = j * NX + Math.min(NX, NX - dx), o = dy * NX + dx; n < e; n++) { const v = top[n + o] - s; if (v < out[n]) out[n] = v; }
  }
  if (back.tone) { // thickness follows the photo, measured square to the surface
    const g = blur(top, 1), steep = [];
    for (let j = 0, n = 0; j < NY; j++) for (let i = 0; i < NX; i++, n++) {
      const gx = (g[n + (i < NX - 1)] - g[n - (i > 0)]) / (2 * st), gy = (g[n + (j < NY - 1 ? NX : 0)] - g[n - (j > 0 ? NX : 0)]) / (2 * st);
      const slope = Math.hypot(1, gx, gy); if (slope > 1.5) steep.push(n);
      out[n] = Math.min(out[n], top[n] - shellAt(back, n) * Math.min(4, slope), T - LIP + j * st);
    }
    for (const n of steep) { // around cliffs, such as the outline of the head, keep the full thickness in every direction so no bright seam leaks through
      const w = shellAt(back, n), k = Math.ceil(w / st), i = n % NX, j = (n - i) / NX;
      for (let dy = Math.max(-k, -j); dy <= Math.min(k, NY - 1 - j); dy++) for (let dx = Math.max(-k, -i); dx <= Math.min(k, NX - 1 - i); dx++) {
        const q = w * w - (dx * dx + dy * dy) * st * st; if (q > 0) { const v = top[n] - Math.sqrt(q), c = n + dy * NX + dx; if (v < out[c]) out[c] = v; }
      }
    }
  }
  // photo glow prints standing up, so its top is left open: a roof would need tall supports
  for (let j = 0, n = 0; j < NY; j++) for (let i = 0; i < NX; i++, n++) out[n] = Math.min(i, NX - 1 - i, back.tone ? NY : j, NY - 1 - j) < ring ? 0 : Math.max(0, out[n]);
  return out;
}

/* Eases any part of the visible side that would face down too steeply when the block prints standing up. */
function easeCeilings(h, height, depth) {
  const m = 1.35 * stepOf(height) / depth, limit = a => { for (let n = NX; n < NN; n++) a[n] = Math.min(a[n], a[n - NX] + m); return a; };
  const o = limit(Float32Array.from(h)), eased = blur(o.map((v, n) => h[n] - v > 1e-3 ? 1 : 0), 3), soft = blur(o, 5); // smooth out the streaks this leaves
  return limit(o.map((v, n) => v + (soft[n] - v) * smooth(eased[n] * 1.5)));
}

function buildMesh(h, height, depth, back = null) {
  const w = height * ASPECT, T = thickness(depth, back), per = [], under = back ? underside(h, height, depth, back) : null;
  for (let i = 0; i < NX; i++) per.push(i);
  for (let j = 1; j < NY; j++) per.push(j * NX + NX - 1);
  for (let i = NX - 2; i >= 0; i--) per.push((NY - 1) * NX + i);
  for (let j = NY - 2; j > 0; j--) per.push(j * NX);
  const P = per.length, grid = (NX - 1) * (NY - 1) * 2, pos = new Float32Array((NN + (under ? NN : P + 1)) * 3), idx = new Uint32Array((grid * (under ? 2 : 1) + P * (under ? 2 : 3)) * 3);
  for (let j = 0, n = 0; j < NY; j++) for (let i = 0; i < NX; i++, n++) {
    pos[3 * n] = i / (NX - 1) * w; pos[3 * n + 1] = (1 - j / (NY - 1)) * height; pos[3 * n + 2] = T - h[n] * depth;
    if (under) { const m = 3 * (NN + n); pos[m] = pos[3 * n]; pos[m + 1] = pos[3 * n + 1]; pos[m + 2] = under[n]; }
  }
  let t = 0; const tri = (a, b, c) => { idx[t++] = a; idx[t++] = b; idx[t++] = c; };
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
    if (Math.abs(h[a] - h[d]) < Math.abs(h[b] - h[c])) { tri(a, c, d); tri(a, d, b); } else { tri(a, c, b); tri(b, c, d); }
    if (under) { const A = NN + a, B = NN + b, C = NN + c, D = NN + d; if (Math.abs(under[a] - under[d]) < Math.abs(under[b] - under[c])) { tri(A, D, C); tri(A, B, D); } else { tri(A, B, C); tri(B, D, C); } } }
  if (!under) { per.forEach((n, k) => { pos[3 * (NN + k)] = pos[3 * n]; pos[3 * (NN + k) + 1] = pos[3 * n + 1]; }); pos[3 * (NN + P)] = w / 2; pos[3 * (NN + P) + 1] = height / 2; }
  for (let k = 0; k < P; k++) { const q = (k + 1) % P, a = per[k], b = per[q], c = NN + (under ? a : k), d = NN + (under ? b : q); tri(a, b, d); tri(a, d, c); if (!under) tri(c, d, NN + P); }
  return { pos, idx, w, height, T };
}

/* Can a block of this size stand (up) or lie on the plate, turned a quarter if that helps? */
const EDGE = 8, LEAST = 10 + BACK, spans = (a, b, x, y) => a <= x - 2 * EDGE && b <= y - 2 * EDGE;
function fits(h, [x, y, z], up, T = LEAST) { const a = h * ASPECT, b = up ? T : h; return (spans(a, b, x, y) || spans(b, a, x, y)) && (up ? h : T) <= z - 5; }
function tallest(bed, up) { let h = 300; while (h >= 60 && !fits(h, bed, up)) h -= 5; return h >= 60 ? h : 0; }
function deepest(h, bed, up) { let d = 80; while (d >= 10 && !fits(h, bed, up, d + BACK)) d--; return d; }
/* Stands the block up if asked, then centres it on the plate. */
function place(m, [x, y], up) {
  const p = m.pos, a = m.w, b = up ? m.T : m.height, turn = !spans(a, b, x, y) && spans(b, a, x, y), ox = (x - (turn ? b : a)) / 2, oy = (y - (turn ? a : b)) / 2;
  for (let i = 0; i < p.length; i += 3) {
    const u = p[i], v = up ? m.T - p[i + 2] : p[i + 1], w = up ? p[i + 1] : p[i + 2];
    p[i] = ox + (turn ? b - v : u); p[i + 1] = oy + (turn ? u : v); p[i + 2] = w;
  }
  return m;
}

function toSTL({ pos, idx }) {
  const n = idx.length / 3, buf = new ArrayBuffer(84 + 50 * n), v = new DataView(buf); v.setUint32(80, n, true);
  for (let i = 0, o = 84; i < idx.length; i += 3, o += 50) {
    const c = [idx[i], idx[i + 1], idx[i + 2]].map(k => [pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]]), u = [0, 1, 2].map(k => c[1][k] - c[0][k]), w = [0, 1, 2].map(k => c[2][k] - c[0][k]);
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...nn) || 1;
    for (let k = 0; k < 3; k++) { v.setFloat32(o + 4 * k, nn[k] / l, true); for (let q = 0; q < 3; q++) v.setFloat32(o + 12 + 12 * q + 4 * k, c[q][k], true); }
  }
  return new Blob([buf], { type: 'model/stl' });
}
/* A closed solid between two height grids; `top` and `under` give z at cell (i, j), j counted from the upper edge. */
function gridSolid(nx, ny, st, top, under) {
  const N = nx * ny, pos = new Float32Array(N * 6), idx = [], per = [], quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
  for (let j = 0, n = 0; j < ny; j++) for (let i = 0; i < nx; i++, n++) for (const [m, z] of [[n, top(i, j)], [N + n, under(i, j)]]) { pos[3 * m] = i * st; pos[3 * m + 1] = (ny - 1 - j) * st; pos[3 * m + 2] = z; }
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; quad(a, a + nx, a + nx + 1, a + 1); quad(N + a, N + a + 1, N + a + nx + 1, N + a + nx); }
  for (let i = 0; i < nx; i++) per.push(i); for (let j = 1; j < ny; j++) per.push(j * nx + nx - 1); for (let i = nx - 2; i >= 0; i--) per.push((ny - 1) * nx + i); for (let j = ny - 2; j > 0; j--) per.push(j * nx);
  per.forEach((a, k) => { const b = per[(k + 1) % per.length]; quad(a, b, N + b, N + a); });
  return { pos, idx: Uint32Array.from(idx), w: (nx - 1) * st, height: (ny - 1) * st };
}

/* Test strip: ten labelled steps, printed standing like photo glow, to find how thick "dark" is for a filament. */
const STEPS = [0.8, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.4, 5];
const GLYPH = { 0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1], 5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 8: [7, 5, 7, 5, 7], '.': [0, 0, 0, 0, 1] };
function testStrip() {
  const st = 0.25, wide = 11, tall = 30, band = 7, dot = 0.8, T = Math.max(...STEPS), nx = STEPS.length * wide / st + 1, ny = tall / st + 1;
  const which = i => Math.min(STEPS.length - 1, Math.floor(i * st / wide)), low = j => tall - j * st < band;
  const ink = (i, j) => { // raised numbers on the thick band along the bottom
    const s = STEPS[which(i)].toFixed(1), x = i * st - which(i) * wide - (wide - (3 + 1 + 1 + 1 + 3) * dot) / 2, y = j * st - (tall - band) - (band - 5 * dot) / 2, r = Math.floor(y / dot), c = Math.floor(x / dot); if (r < 0 || r > 4 || c < 0) return false;
    const [ch, k, w] = c < 3 ? [s[0], c, 3] : c === 4 ? ['.', 0, 1] : c >= 6 && c < 9 ? [s[2], c - 6, 3] : [null]; return ch !== null && !!(GLYPH[ch][r] >> (w - 1 - k) & 1);
  };
  return { ...gridSolid(nx, ny, st, (i, j) => T + (low(j) && ink(i, j) ? 0.6 : 0), (i, j) => low(j) ? 0 : T - STEPS[which(i)]), T: T + 0.6 };
}

/* Volume in mm3 and the solid block's outer area in mm2, straight from the surfaces. */
function measure(h, height, depth, back) {
  const st = stepOf(height), T = thickness(depth, back), u = back && underside(h, height, depth, back); let v = 0, top = 0;
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const n = j * NX + i; v += T - h[n] * depth - (u ? u[n] : 0); top += Math.hypot(1, (h[n + 1] - h[n]) * depth / st, (h[n + NX] - h[n]) * depth / st); }
  return { volume: v * st * st, area: top * st * st + height * height * ASPECT + 2 * height * (1 + ASPECT) * T };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ c >>> 1 : c >>> 1; t[n] = c; } return t; })();
async function zip(files) {
  const out = [], dir = []; let off = 0;
  for (const [name, text] of files) {
    const raw = typeof text === 'string' ? new TextEncoder().encode(text) : text, nm = new TextEncoder().encode(name); let c = -1; for (let i = 0; i < raw.length; i++) c = CRC[(c ^ raw[i]) & 255] ^ c >>> 8; c = (c ^ -1) >>> 0;
    const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const head = new DataView(new ArrayBuffer(26)); [20, 0, 8, 0, 0x21].forEach((v, i) => head.setUint16(2 * i, v, true)); head.setUint32(10, c, true); head.setUint32(14, z.length, true); head.setUint32(18, raw.length, true); head.setUint16(22, nm.length, true);
    out.push(new Uint8Array([80, 75, 3, 4]), new Uint8Array(head.buffer), nm, z);
    const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, off, true); // comment, disk, attributes, offset
    dir.push(new Uint8Array([80, 75, 1, 2, 20, 0]), new Uint8Array(head.buffer), new Uint8Array(tail.buffer), nm); off += 30 + nm.length + z.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...out, ...dir, new Uint8Array(end.buffer)], { type: 'model/3mf' });
}
function to3MF(m) {
  // written straight to bytes: a mesh is up to 450,000 triangles, and building it from strings takes seconds
  const p = m.pos, q = m.idx; let out = new Uint8Array(p.length / 3 * 52 + q.length / 3 * 58 + 2000), o = 0; const enc = new TextEncoder(), D = new Uint8Array(12);
  const lit = t => { const e = enc.encode(t); return () => { out.set(e, o); o += e.length; }; }, put = t => lit(t)();
  const int = v => { let k = 0; do { const r = v / 10 | 0; D[k++] = 48 + v - r * 10; v = r; } while (v); while (k) out[o++] = D[--k]; };
  const num = v => { let c = Math.round(v * 1000); if (c < 0) { out[o++] = 45; c = -c; } const w = c / 1000 | 0; let r = c - w * 1000; int(w); if (r) { out[o++] = 46; out[o++] = 48 + (r / 100 | 0); r %= 100; if (r) { out[o++] = 48 + (r / 10 | 0); r %= 10; if (r) out[o++] = 48 + r; } } };
  put('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">Hollow face</metadata><resources><object id="1" name="Hollow face" type="model"><mesh><vertices>');
  const X = lit('<vertex x="'), Y = lit('" y="'), Z = lit('" z="'), E = lit('"/>'), A = lit('<triangle v1="'), B = lit('" v2="'), C = lit('" v3="');
  for (let i = 0; i < p.length; i += 3) { X(); num(p[i]); Y(); num(p[i + 1]); Z(); num(p[i + 2]); E(); }
  put('</vertices><triangles>'); for (let i = 0; i < q.length; i += 3) { A(); int(q[i]); B(); int(q[i + 1]); C(); int(q[i + 2]); E(); }
  put('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>'); out = out.subarray(0, o);
  return zip([['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
    ['3D/3dmodel.model', out]]);
}
