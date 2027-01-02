# Hollow Face Generator

![A cat photo beside two hollow faces made from it: a solid white block, and a photo glow block lit from behind](images/hollow-face.jpg)

*Computer render of the generator's output.*

The generator was vibe coded in an afternoon and worked too well not to share. Have fun and experiment with your own photos and see what you can create.

It turns a photo into a face that follows you with or without a lithophane like effect, you choose (or print two). Drop in a photo of a person or a pet and get a 3D printable hollow face. The face is carved into the block, but your eye insists it is bulging out, and it seems to turn and follow you as you walk past.

This is a small tool, not a single model. It runs in your own browser, so you can make a hollow face from any photo you like.

**[Open the Hollow Face Generator](https://fishkepping.github.io/hollow-face-generator/)** in your browser, with nothing to install. Your first photo also downloads the depth model (38 MB).

Or **[download hollow-face-maker.zip](../../raw/main/hollow-face-maker.zip)** (41 MB) to keep a copy that works offline.

## How to use it

1. Open the [website](https://fishkepping.github.io/hollow-face-generator/), or unzip the download and double-click `hollow-face-maker.html`. An up-to-date Chrome or Edge browser works best.
2. Choose a photo. One person or pet, facing the camera, works best.
3. Pick your printer, then adjust the size, depth and detail while you watch the preview.
4. Pick your filament. The presets are a best guess and should work, but please play around and find what works best for you and your filament.
5. Download the 3MF (or STL) and open it in your slicer.

## Three styles

- **Solid back:** prints without supports. Stand it on a shelf, light it from below for the best effect.
- **Open back:** a thin shell that glows with an LED light behind it. Turn supports on in your slicer; they come out through the open back.
- **Photo glow (lithophane like effect):** the shell is thicker where the photo is darker. Light it from behind and the photo appears on the hollow face in shades of grey, using only white filament. Unlit, it looks plain white. You can keep the photo's background, or remove it and leave a plain bright or dark one.

## Print settings (suggestion only)

- White PLA
- 0.16 mm layers or finer
- Solid and open back: 10% infill, lying on its back, the way it opens
- Photo glow: 100% infill, standing up, the way it opens, with a brim and supports on. Set the support threshold angle to 30 degrees, so supports only touch the hidden side.
- White filaments let through different amounts of light. For photo glow, pick yours from the list, or print the small test strip from the page and set "Thickness of dark areas" to the step that looks dark enough.
- Default size: 150 mm tall, 120 mm wide, about 44 mm deep

## To see the illusion

Step back, close one eye and move slowly from side to side. Soft, even light helps. Filming it with your phone works well too. For the two styles lit from behind, use an LED. A light panel or a diffused light works best, because a bare bulb leaves a bright spot. Avoid hot bulbs, which soften PLA.

## How it works

A small AI model built into the page estimates how near or far each part of the photo is. For people, a second model fits a 3D face shape so the nose, eyes and mouth sit in the right place. The page then turns that shape inside out and sinks it into a block. Your brain is so used to faces that stick out that it flips the hollow one back again.

Depth from one photo is an estimate, so expect a good likeness and not an exact scan. Long snouts and dark or fluffy fur are the hardest.

## Privacy

Everything happens on your own device, and your photos are not uploaded.

- **The download** works offline and is blocked from connecting to the internet.
- **The website** may only download its own files. Once the depth model has arrived, and before any photo is processed, it blocks its own connection too. GitHub hosts the website, so it can see that someone visited, as with any web page.

## Source

The code is in [`source/`](source/), with steps to build the page yourself.

## Licence

The tool is released under the [MIT License](LICENSE), Copyright (c) 2026 Campbell Phayer. It includes Depth Anything V2 Small, MediaPipe, ONNX Runtime, Ultra-Light Face Detector and the Familjen Grotesk typeface, which keep their own licences. The full texts are in [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt) and in the ZIP.

Please ask before you print or share someone else's face.
