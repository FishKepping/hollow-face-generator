# Building the page

You need Node.js (for npm) and Python 3.8 or newer.

```
cd source
npm install
python3 build.py
```

This writes `dist/hollow-face-maker.html`, `dist/hollow-face-maker.zip` and the website in `../docs`.

- **To release the download:** copy the new ZIP over the one at the top of the repository.
- **To release the website:** commit the changes in `../docs`. GitHub Pages serves that folder from the `main` branch (repository Settings, Pages, "Deploy from a branch", `main` and `/docs`). Don't edit the files there by hand, because the next build replaces them.
- **To try the website first:** run `python3 -m http.server -d ../docs` and open `http://localhost:8000`. It can't be opened by double-clicking.

Both versions come from the same source. The download carries the models inside one page. The website starts as a small page and gets the models when someone picks a photo, because GitHub Pages has a monthly traffic limit of about 100 GB.

- `src/page.html`: layout, styles and text. Parts marked `<!--[offline]-->` or `<!--[site]-->` go into that version only.
- `src/app.js`: controls and downloads
- `src/site.js`: website only, downloads the models and then blocks the page's own connection
- `src/worker.js`: runs the models
- `src/relief.js`: turns depth into the hollow shape
- `src/mesh.js`: builds the 3D model, 3MF and STL
- `src/view.js`: 3D preview
- `inputs/`: the prepared models and face mesh. They are third-party work under their own licences, listed in `../THIRD-PARTY-LICENSES.txt`.
- `model-prep/`: the scripts that prepared the models, kept for reference. You don't need them to build. They expect the original model files in `downloads/` and have not been rerun since their paths were tidied.
