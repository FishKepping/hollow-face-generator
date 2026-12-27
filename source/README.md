# Building the page

You need Node.js (for npm) and Python 3.8 or newer.

```
cd source
npm install
python3 build.py
```

This writes `dist/hollow-face-maker.html` and `dist/hollow-face-maker.zip`. To release a change, copy the new ZIP over the one at the top of the repository.

- `src/page.html`: layout, styles and text
- `src/app.js`: controls and downloads
- `src/worker.js`: runs the models
- `src/relief.js`: turns depth into the hollow shape
- `src/mesh.js`: builds the 3D model, 3MF and STL
- `src/view.js`: 3D preview
- `inputs/`: the prepared models and face mesh. They are third-party work under their own licences, listed in `../THIRD-PARTY-LICENSES.txt`.
- `model-prep/`: the scripts that prepared the models, kept for reference. You don't need them to build. They expect the original model files in `downloads/` and have not been rerun since their paths were tidied.
