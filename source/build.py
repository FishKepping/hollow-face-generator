"""Builds the single-file page, the ZIP and the website. Run `npm install` in this folder first.
Output: dist/hollow-face-maker.html, dist/hollow-face-maker.zip and the website in ../docs"""
import base64, gzip, hashlib, json, re, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SRC, INPUTS, DIST, SITE = HERE / 'src', HERE / 'inputs', HERE / 'dist', ROOT / 'docs'
REPO = 'https://github.com/FishKepping/hollow-face-generator'
ADDRESS = 'https://fishkepping.github.io/hollow-face-generator/'
ORT = HERE / 'node_modules/onnxruntime-web/dist'
FONT = HERE / 'node_modules/@fontsource-variable/familjen-grotesk/files'
GPU, CPU = 'ort-wasm-simd-threaded.asyncify', 'ort-wasm-simd-threaded'

text = lambda p: p.read_bytes().decode()
b64 = lambda p: base64.b64encode(p.read_bytes()).decode()
gz64 = lambda p: base64.b64encode(gzip.compress(p.read_bytes(), 9, mtime=0)).decode()


def js(s):
    """Makes a script safe to place inside a <script> tag."""
    return re.sub(r'\n?//# sourceMappingURL=.*', '', s).replace('</script', '<\\/script')


def face_mesh():
    points, tris = [], []
    for line in open(INPUTS / 'canonical_face_model.obj'):
        p = line.split()
        if p and p[0] == 'v':
            points += [round(float(p[1]), 3), round(-float(p[2]), 3), round(float(p[3]), 3)]
        if p and p[0] == 'f':
            tris += [int(q.split('/')[0]) - 1 for q in p[1:4]]
    return json.dumps({'points': points, 'tris': tris})


own, third = text(ROOT / 'LICENSE'), text(ROOT / 'THIRD-PARTY-LICENSES.txt')
licences = 'This page\n\n' + own + '\n\n' + '=' * 70 + '\n\n' + third
app = lambda *extra: "(()=>{'use strict';" + js('\n'.join(text(SRC / f) for f in ['relief.js', 'mesh.js', 'view.js', *extra, 'app.js'])) + '\n})();'
parts = {
    'FONT': b64(FONT / 'familjen-grotesk-latin-wght-normal.woff2'),
    'MESH': face_mesh(),
    'CPUJS': js(text(ORT / 'ort.wasm.min.js')),
    'CPUMJS': js(text(ORT / f'{CPU}.mjs')),
    'CPUWASM': gz64(ORT / f'{CPU}.wasm'),
    'GPUJS': js(text(ORT / 'ort.webgpu.min.js')),
    'GPUMJS': js(text(ORT / f'{GPU}.mjs')),
    'GPUWASM': gz64(ORT / f'{GPU}.wasm'),
    'WORKER': js(text(SRC / 'worker.js')),
    'UF': gz64(INPUTS / 'uf.onnx'),
    'LM': gz64(INPUTS / 'lm.onnx'),
    'DEPTH': b64(INPUTS / 'model2.pack'),
    'APP': app(),
    'CONNECT': "'none'",
    'LICTEXT': js(licences),
}


def fill(version, parts):
    """Keeps the page.html sections marked for this version ('offline' or 'site'), then fills in the %%PARTS%%."""
    shell = re.sub(r'<!--\[(\w+)\]-->(.*?)<!--\[/\]-->', lambda m: m[2] if m[1] == version else '', text(SRC / 'page.html'), flags=re.S)
    return re.sub(r'%%(\w+)%%', lambda m: parts[m[1]], shell)


page = fill('offline', parts)

DIST.mkdir(exist_ok=True)
files = {
    'hollow-face-maker.html': page.encode(),
    'LICENSE.txt': own.encode(),
    'THIRD-PARTY-LICENSES.txt': third.encode(),
    'README.txt': (SRC / 'README.txt').read_bytes(),
}
(DIST / 'hollow-face-maker.html').write_bytes(files['hollow-face-maker.html'])
with zipfile.ZipFile(DIST / 'hollow-face-maker.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for name, data in files.items():
        z.writestr('hollow-face-maker/' + name, data)
print(f'{len(page) / 1e6:.1f} MB page written to {DIST}')

# The website: the same page, with the models as separate files that it downloads when they are needed.
models = {
    'ort-cpu-js': js(text(ORT / 'ort.wasm.min.js')).encode(),
    'ort-cpu-mjs': js(text(ORT / f'{CPU}.mjs')).encode(),
    'ort-cpu-wasm': (ORT / f'{CPU}.wasm').read_bytes(),
    'ort-gpu-js': js(text(ORT / 'ort.webgpu.min.js')).encode(),
    'ort-gpu-mjs': js(text(ORT / f'{GPU}.mjs')).encode(),
    'ort-gpu-wasm': (ORT / f'{GPU}.wasm').read_bytes(),
    'net-face': (INPUTS / 'uf.onnx').read_bytes(),
    'net-mesh': (INPUTS / 'lm.onnx').read_bytes(),
    'net-depth': (INPUTS / 'model2.pack').read_bytes(),
}
(SITE / 'models').mkdir(parents=True, exist_ok=True)
listing = {}
for name, data in models.items():
    path = SITE / 'models' / f'{name}.bin'  # gzipped, but not named .gz, so that no web server unpacks it on the way
    if not path.exists() or gzip.decompress(path.read_bytes()) != data:  # gzip output differs between computers, so leave unchanged models alone
        path.write_bytes(gzip.compress(data, 9, mtime=0))
    packed = path.read_bytes()
    listing[name] = {'url': f'models/{path.name}?v={hashlib.sha256(packed).hexdigest()[:10]}', 'size': len(packed)}
size = sum(f['size'] for f in listing.values())
site = fill('site', {
    **parts, 'APP': app('site.js'), 'CONNECT': "'self'", 'FILES': json.dumps(listing), 'SIZE': str(round(size / 1e6)),
    'REPO': REPO, 'ADDRESS': ADDRESS, 'PICTURE': REPO.replace('github.com', 'raw.githubusercontent.com') + '/main/images/hollow-face.jpg',
})
(SITE / 'index.html').write_bytes(site.encode())
(SITE / 'LICENSE.txt').write_bytes(own.encode())
(SITE / 'THIRD-PARTY-LICENSES.txt').write_bytes(third.encode())
(SITE / '.nojekyll').write_bytes(b'')  # serve the files as they are
print(f'{len(site) / 1e6:.1f} MB website page and {size / 1e6:.1f} MB of models written to {SITE}')
