const $ = id => document.getElementById(id), text = id => $(id).textContent.trim();
const online = typeof site !== 'undefined', part = id => online ? site.parts[id] : text(id); // the models: downloaded by site.js on the website, inside the page otherwise
const MESH = JSON.parse(text('face-mesh')), view = createView($('stage'));
const DEFAULTS = { height: 150, depth: 40, detail: 0.35, cut: 0, shell: 1.6, dark: 3 }, S = { ...DEFAULTS };
let bed = [256, 256, 256], style = 'solid'; const up = () => style === 'photo'; // photo glow prints standing up
const back = () => style === 'solid' ? null : style === 'open' ? { min: S.shell, max: S.shell } : { min: 0.8, max: S.dark, tone: A && toneOf(A) || new Float32Array(NN).fill(0.8) };
let photo = null, name = 'photo', frame = null, home = null, face = null, A = null, H = null, ready = false, job = 0, waiting = null, busy = false, began = 0, scene = 'photo';

/* Shades for photo glow, worked out only when needed and kept until something changes. */
const toneOf = a => { if (!a.luma) return null; const k = scene + S.cut * (scene !== 'photo'); if (!a.tone || a.toneKey !== k && !a.moving) { a.tone = tones(a, scene, S.cut); a.toneKey = k; } return a.tone; };

const say = (t, bad) => { $('status').textContent = t; $('status').classList.toggle('bad', !!bad); };
const work = on => { busy = on; document.body.classList.toggle('busy', on); refresh(); };
const refresh = () => { $('save').disabled = $('stl').disabled = !A || !photo || busy || !tallest(bed, up()); };

/* ---------- the example shown before a photo is chosen ---------- */
function example() {
  let y0 = 1e9, y1 = -1e9; const p = MESH.points; for (let i = 1; i < p.length; i += 3) { y0 = Math.min(y0, p[i]); y1 = Math.max(y1, p[i]); }
  const h = (y1 - y0) * 1.36; A = analyse({ dep: null, face: p, tris: MESH.tris, frame: { x: -h * ASPECT / 2, y: (y0 + y1) / 2 - h / 2, w: h * ASPECT, h }, luma: null }); render();
}

function render() {
  if (!A) return; H = shape(A, S); if (up()) H = easeCeilings(H, S.height, S.depth); view && view.set(H, S.height, S.depth, back()); notes();
}
let queued = false; const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } };
let noteT = 0; function notes() {
  const w = Math.round(S.height * ASPECT); $('size').textContent = `${S.height} mm tall, ${w} mm wide, ${+thickness(S.depth, back()).toFixed(1)} mm deep`;
  clearTimeout(noteT); noteT = setTimeout(() => { if (!H) return; const q = measure(H, S.height, S.depth, back()), skin = back() ? q.volume : Math.min(q.volume, q.area * 0.9), g = Math.round((skin + (q.volume - skin) * 0.1) * 0.00124 / 5) * 5; $('grams').textContent = back() ? `about ${g} g of ${style === 'photo' && $('filament').value === '3.6' ? 'PETG' : 'PLA'}, plus supports` : `about ${g} g of PLA at 10% infill`; }, 250);
}

/* ---------- worker ---------- */
let worker, watch = 0, engine = 'gpu', sent = false, maps = []; // sent: a depth job is running; maps: depth results for this photo
function start(cpuOnly) {
  if (view) view.paused = false;
  engine = cpuOnly ? 'cpu' : 'gpu'; ready = false; sent = false; if (worker) worker.terminate();
  const url = URL.createObjectURL(new Blob([text('worker-js')], { type: 'text/javascript' })); worker = new Worker(url); worker.onmessage = hear;
  worker.onerror = e => { e.preventDefault(); failed('init'); };
  worker.postMessage({ type: 'init', cpu: { js: part('ort-cpu-js'), mjs: part('ort-cpu-mjs'), wasm: part('ort-cpu-wasm') }, gpu: cpuOnly ? null : { js: part('ort-gpu-js'), mjs: part('ort-gpu-mjs'), wasm: part('ort-gpu-wasm') }, depth: part('net-depth'), face: part('net-face'), lm: part('net-mesh'), forceCpu: cpuOnly, forceGpu: /#gpu/.test(location.hash) });
  clearTimeout(watch); if (!cpuOnly && !/#gpu/.test(location.hash)) watch = setTimeout(() => failed('init'), 30000); // a stuck graphics driver must not block the page
}
function failed(stage) {
  clearTimeout(watch);
  if (engine === 'gpu') { console.warn('Graphics card path failed, using the processor'); const again = !!photo && !waiting; start(true); if (again) { began = performance.now(); waiting = begin; } return; }
  work(false); say(stage === 'init' ? 'The depth model could not start. Close other tabs to free memory, then reload this page in an up-to-date Chrome or Edge.' : 'That photo could not be processed. Try a smaller or different one.', true);
}
function hear({ data: m }) {
  if (m.type === 'ready') { clearTimeout(watch); ready = true; engine = m.backend; document.body.dataset.engine = engine; if (waiting) { const f = waiting; waiting = null; f(); } else if (!photo) say('Ready. Your photo stays on this device.'); return; }
  if (m.type === 'depth') sent = false;
  if (m.type === 'error') { if (m.stage !== 'init' && m.id !== job) { sent = false; return; } sent = false; failed(m.stage); return; }
  if (m.id !== job) { if (frame) settle(); return; }
  if (m.type === 'found') {
    face = m.face; $('kind').textContent = face ? 'Face found' : 'No human face found, so this is treated as a pet';
    let c;
    if (face) { const X = i => face[3 * i], Y = i => face[3 * i + 1], fh = Math.hypot(X(10) - X(152), Y(10) - Y(152)), fw = Math.hypot(X(234) - X(454), Y(234) - Y(454)), h = Math.max(fh * 1.85, fw * 2.2); c = { cx: (X(234) + X(454)) / 2, cy: (Y(10) + Y(152)) / 2 - fh * 0.1, h }; }
    else { c = findHead(m.coarse, photo.width, photo.height) || { cx: photo.width / 2, cy: photo.height / 2, h: photo.height }; maps.push({ ...m.coarse, coarse: true }); }
    frame = { x: c.cx - c.h * ASPECT / 2, y: c.cy - c.h / 2, w: c.h * ASPECT, h: c.h }; home = { ...frame }; A = null; sync(); crop(); settle();
  } else if (m.type === 'depth') { maps.push(m); if (maps.length > 6) maps.splice(maps.findIndex(q => !q.coarse), 1); if (!m.coarse) document.body.dataset.ms = Math.round(m.ms); settle(); }
}

/* ---------- photo in ---------- */
async function load(file) {
  if (!file) return; const was = [busy, $('status').textContent], back = (t, bad) => { work(was[0] && !!photo); say(t, bad); };
  work(true); say('Opening the photo…'); let b; try { b = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { back(/hei[cf]$/i.test(file.name || '') ? 'This browser cannot open HEIC photos. Save it as JPG, then choose it again.' : 'That file is not a photo this browser can open. Use a JPG, PNG or WebP.', true); return; }
  const k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close && b.close();
  photo = c; name = (file.name || 'photo').replace(/\.[^.]*$/, ''); frame = home = face = null; maps = []; clearTimeout(rest); document.body.classList.add('has-photo'); $('kind').textContent = ''; crop(); work(true);
  $('zoom').value = 0; $('zoom-v').textContent = '100%'; began = performance.now();
  fetchModels(); if (ready) begin(); else { waiting = begin; job++; say('Warming up the depth model. This happens once each time you open the page.'); }
}
/* Website only: gets the models once someone wants to use them, so a look at the page stays small. */
let fetching = false;
async function fetchModels() {
  if (!online || fetching) return; fetching = true;
  try { await site.load((mb, of) => { if (!$('status').classList.contains('bad')) say(`Downloading the depth model: ${mb} of ${of} MB`); }); }
  catch (e) { console.warn(e); fetching = false; work(false); say('The depth model did not finish downloading. Check your connection, then choose the photo again.', true); return; }
  if (!$('status').classList.contains('bad')) say('Warming up the depth model…'); start(plain);
}
async function begin() {
  const id = ++job; maps = []; frame = null; work(true); say('Finding the face…'); const bm = await createImageBitmap(photo); if (id === job) worker.postMessage({ type: 'photo', id, bitmap: bm }, [bm]);
}

/* ---------- depth for the current framing ---------- */
/* The part of the photo inside the frame must lie inside the map. */
function covers(r) { const e = frame.h * 0.004, x0 = Math.max(0, frame.x), y0 = Math.max(0, frame.y), x1 = Math.min(photo.width, frame.x + frame.w), y1 = Math.min(photo.height, frame.y + frame.h); return x0 >= r.x - e && y0 >= r.y - e && x1 <= r.x + r.w + e && y1 <= r.y + r.h + e; }
/* Shows the best result available now, then asks for a sharper one if it is needed. Only one request runs at a time. */
function settle() {
  if (!frame || !photo) return;
  const fit = maps.filter(m => covers(m.region)).sort((a, b) => a.region.h / a.h - b.region.h / b.h)[0], sharp = fit && fit.region.h / fit.h <= frame.h / 300; // at least 300 rows of depth across the block
  if (fit && !(A && A.map === fit && same(A.frame, frame) && !A.moving)) rebuild(fit);
  const over = !sharp && !(fit && !fit.coarse && fit.region.h <= frame.h * 1.45);
  if (over) { work(true); if (!sent) { const m = engine === 'cpu' ? 0.08 : 0.14; ask({ x: frame.x - frame.w * m, y: frame.y - frame.h * m, w: frame.w * (1 + 2 * m), h: frame.h * (1 + 2 * m) }); } say(A && fit ? 'Rough shape ready. Sharpening it…' : 'Measuring depth…'); return; }
  if (busy) { work(false); say(began ? `Done in ${((performance.now() - began) / 1000).toFixed(1)} s. Adjust it, or download.` : 'Done. Adjust it, or download.'); began = 0; }
  if (!sent && !maps.some(m => m.coarse)) ask(null); // a rough map of the whole photo, so zooming out later is instant
}
const same = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.h - b.h) < 1e-6 * b.h;
function ask(region) { sent = true; worker.postMessage({ type: 'depth', id: job, region }); }
function rebuild(dep) {
  const c = document.createElement('canvas'); c.width = NX; c.height = NY; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.fillStyle = '#808080'; x.fillRect(0, 0, NX, NY);
  x.drawImage(photo, -frame.x * NX / frame.w, -frame.y * NY / frame.h, photo.width * NX / frame.w, photo.height * NY / frame.h);
  const p = x.getImageData(0, 0, NX, NY).data, luma = new Float32Array(NN); for (let i = 0; i < NN; i++) luma[i] = (0.299 * p[4 * i] + 0.587 * p[4 * i + 1] + 0.114 * p[4 * i + 2]) / 255;
  // beyond the photo's edge, carry on with the nearest tone
  const cell = (v, at, len, size, n) => clamp(v, Math.min(n - 1, Math.ceil(-at / len * (n - 1)) + 1), Math.max(0, Math.floor((size - at) / len * (n - 1)) - 1)), inside = Float32Array.from(luma);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) luma[j * NX + i] = inside[clamp(cell(j, frame.y, frame.h, photo.height, NY), 0, NY - 1) * NX + clamp(cell(i, frame.x, frame.w, photo.width, NX), 0, NX - 1)];
  A = analyse({ dep, face, tris: MESH.tris, frame, luma, photo }); A.map = dep; render(); refresh();
}

/* ---------- framing ---------- */
function crop() {
  const c = $('crop'), x = c.getContext('2d'); x.fillStyle = '#d9cfd2'; x.fillRect(0, 0, c.width, c.height); if (!photo) return;
  const f = frame || (() => { const h = Math.max(photo.height, photo.width / ASPECT); return { x: (photo.width - h * ASPECT) / 2, y: (photo.height - h) / 2, w: h * ASPECT, h }; })();
  x.imageSmoothingQuality = 'high'; x.drawImage(photo, -f.x * c.width / f.w, -f.y * c.height / f.h, photo.width * c.width / f.w, photo.height * c.height / f.h);
}
/* While the photo is being moved or zoomed, the 3D preview follows on every frame; the exact shape is worked out when it pauses. */
let rest = 0, moving = false, base = null;
function moved() {
  if (!frame) return; crop(); work(true); clearTimeout(rest); rest = setTimeout(() => { base = null; settle(); }, 110);
  if (!moving) { moving = true; requestAnimationFrame(() => { moving = false; if (!A || !frame) return; base = base || A; if (!same(base.frame, frame)) { if (up()) toneOf(base); A = reframe(base, frame); A.moving = true; render(); } }); }
}
const ZOOM = [-1, 2], sync = () => { $('zoom').value = home ? Math.log2(home.h / frame.h) : 0; $('zoom-v').textContent = `${Math.round(100 * (home ? home.h / frame.h : 1))}%`; };
function put(x, y, h) { const w = h * ASPECT; frame = { x: clamp(x, -w * 0.6, photo.width - w * 0.4), y: clamp(y, -h * 0.6, photo.height - h * 0.4), w, h }; sync(); moved(); }
const pan = (dx, dy) => { if (frame) put(frame.x - dx, frame.y - dy, frame.h); };
/* Zooms to a level (0 = the automatic framing, +1 = twice as close), keeping the point at (u, v) of the frame still. */
function zoomTo(level, u = 0.5, v = 0.5) { if (!frame) return; const h = home.h * Math.pow(2, -clamp(level, ...ZOOM)); put(frame.x + (frame.w - h * ASPECT) * u, frame.y + (frame.h - h) * v, h); }
const level = () => Math.log2(home.h / frame.h);
gestures($('crop'), {
  drag: (dx, dy) => { if (frame) { const k = frame.w / $('crop').clientWidth; pan(dx * k, dy * k); } },
  zoom: (f, u, v) => { if (frame) zoomTo(level() + Math.log2(f), u, v); }
});
$('crop').addEventListener('keydown', e => { if (!frame) return; const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], z = { '+': 0.1, '=': 0.1, '-': -0.1 }[e.key]; if (k) { e.preventDefault(); pan(k[0] * frame.w * 0.03, k[1] * frame.w * 0.03); } else if (z) zoomTo(level() + z); });
$('zoom').addEventListener('input', e => zoomTo(+e.target.value));

/* ---------- controls ---------- */
const show = () => { $('height-v').textContent = `${S.height} mm`; $('depth-v').textContent = `${S.depth} mm`; $('dark-v').textContent = `${S.dark.toFixed(1)} mm`; $('shell-v').textContent = `${S.shell.toFixed(1)} mm`; };
$('height').addEventListener('input', e => { const r = S.depth / S.height; S.height = +e.target.value; S.depth = clamp(Math.round(S.height * r), 10, +$('depth').max); $('depth').value = S.depth; show(); later(); });
$('depth').addEventListener('input', e => { S.depth = +e.target.value; show(); later(); });
$('detail').addEventListener('input', e => { S.detail = +e.target.value; later(); });
$('cut').addEventListener('input', e => { S.cut = +e.target.value; later(); });
for (const r of document.querySelectorAll('[name=light]')) r.addEventListener('change', () => { view && view.light(r.value); document.body.classList.toggle('glow', r.value === 'behind'); });
for (const k of ['shell', 'dark']) $(k).addEventListener('input', e => { S[k] = +e.target.value; if (k === 'dark') $('filament').value = 'own'; show(); later(); });
$('filament').addEventListener('change', e => { if (e.target.value === 'own') return; S.dark = +e.target.value; $('dark').value = S.dark; show(); later(); });

/* Keeps the block within what the chosen printer can hold. */
function limits() {
  const h = tallest(bed, up()), d = h ? deepest(Math.min(S.height, h), bed, up()) : 0, ok = h && d >= 10;
  $('bed-note').textContent = ok ? `Up to ${h} mm tall fits this printer.` : 'That plate is too small for the smallest block, which is 60 mm tall.'; $('bed-note').classList.toggle('bad', !ok);
  if (ok) { $('height').max = h; $('depth').max = d; S.height = Math.min(S.height, h); S.depth = Math.min(S.depth, d); $('height').value = S.height; $('depth').value = S.depth; }
  show(); refresh(); later();
}
function printer() {
  const v = $('printer').value, own = v === 'custom'; $('custom').hidden = !own;
  bed = own ? ['bx', 'by', 'bz'].map(k => clamp(+$(k).value || 0, 0, 1000)) : v.split('x').map(Number); limits();
}
$('printer').addEventListener('change', printer); for (const k of ['bx', 'by', 'bz']) $(k).addEventListener('input', printer);

for (const r of document.querySelectorAll('[name=back]')) r.addEventListener('change', () => {
  const was = style === 'solid'; style = r.value; document.body.dataset.back = style;
  const lamp = $('lamp'), lit = style !== 'solid'; lamp.disabled = !lit;
  if (lit && was || !lit && lamp.checked) { const go = lit ? lamp : document.querySelector('[name=light][value=below]'); go.checked = true; go.dispatchEvent(new Event('change')); }
  limits(); render();
});
$('licences').addEventListener('click', () => { const d = $('licence-box'); if (!$('licence-text').textContent) $('licence-text').textContent = $('licence-src').textContent.trim(); d.showModal(); });
$('licence-close').addEventListener('click', () => $('licence-box').close());

$('sway').addEventListener('click', () => view && view.sway()); $('closer').addEventListener('click', () => view && view.zoom(1.25)); $('further').addEventListener('click', () => view && view.zoom(0.8));
for (const r of document.querySelectorAll('[name=scene]')) r.addEventListener('change', () => { scene = r.value; render(); });
$('reset').addEventListener('click', () => { Object.assign(S, DEFAULTS); $('filament').selectedIndex = 0; limits(); for (const k in S) $(k).value = S[k]; show(); scene = 'photo'; document.querySelector('[name=scene][value=photo]').checked = true; if (home) put(home.x, home.y, home.h); render(); });
if (online) { $('file').addEventListener('click', fetchModels); addEventListener('dragenter', fetchModels, { once: true }); } // a head start while they pick
for (const id of ['file', 'file2']) $(id).addEventListener('change', e => { load(e.target.files[0]); e.target.value = ''; });
let depthN = 0; addEventListener('dragenter', e => { e.preventDefault(); depthN++; document.body.classList.add('drop'); }); addEventListener('dragleave', () => { if (--depthN <= 0) { depthN = 0; document.body.classList.remove('drop'); } });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); depthN = 0; document.body.classList.remove('drop'); load(e.dataTransfer.files[0]); });
addEventListener('paste', e => { const f = [...e.clipboardData.files][0]; if (f) load(f); });
const give = (blob, file) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
async function download(kind) {
  $('save').disabled = $('stl').disabled = true; say(`Writing the ${kind.toUpperCase()} file…`); await new Promise(r => setTimeout(r, 30));
  try {
    const m = place(buildMesh(H, S.height, S.depth, back()), bed, up()), file = `${name.replace(/[^\w\- ]+/g, '').trim() || 'photo'}-hollow-${S.height}mm${{ solid: '', open: '-open-back', photo: '-photo-glow' }[style]}.${kind}`;
    give(kind === 'stl' ? toSTL(m) : await to3MF(m), file); say(`Downloaded ${file}. Open it in your slicer${style === 'solid' ? '' : ' and turn supports on'}.`);
  } catch (e) { console.error(e); say('The file could not be written. Free some memory and try again.', true); }
  refresh();
}
$('strip').addEventListener('click', async () => {
  const m = testStrip(); if (!spans(m.w, m.T, bed[0], bed[1]) && !spans(m.T, m.w, bed[0], bed[1])) { say('The test strip needs a plate at least 126 mm wide.', true); return; }
  give(await to3MF(place(m, bed, true)), 'photo-glow-test-strip.3mf'); if (!busy) say('Downloaded photo-glow-test-strip.3mf. Print it standing, with a brim and 100% infill.');
});
$('save').addEventListener('click', () => download('3mf')); $('stl').addEventListener('click', () => download('stl'));
if (!view) say('This browser has 3D graphics turned off, so there is no preview. Downloads still work.', true);
limits(); example(); refresh();
if (view) { view.pose(0.35, 0.06); view.sway(); view.paused = !online; } // one still picture first; moving it would slow down loading the rest of the file
const plain = /#cpu/.test(location.hash);
if (online) { /* fetchModels starts it */ } else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => start(plain)); else start(plain); // the models sit at the end of the file
