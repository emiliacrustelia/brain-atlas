# brain-atlas
A web application that maps brain regions to academic papers that are pertinent to the result

An interactive 3D brain linked to a table of brain regions. Click a row to light up that region, or click the brain to find its row. The long-term goal is to index research findings by brain region.

**[Open the live prototype](https://emiliacrustelia.github.io/brain-atlas/)**

GitHub Pages publishes it from `main`, so anything merged there goes live within a few minutes.

## Running the application

_Current as of version 0.0.1. Update this section whenever the setup changes._

Version 0.0.1 is a static page: there is nothing to build or install, and no database or API yet.

### You need

- Git
- Python 3, or any other static web server
- A current version of Chrome, Edge, Firefox or Safari, with WebGL on
- An internet connection, because Three.js and the font load from the web

### Steps

1. Get the code:

   ```sh
   git clone https://github.com/emiliacrustelia/brain-atlas.git
   cd brain-atlas
   ```

   For exactly this version, also run `git checkout 0.0.1`.

2. Start a web server in that folder:

   ```sh
   python3 -m http.server 8000
   ```

   On Windows, use `py -m http.server 8000`.

3. Open http://localhost:8000. The precentral region lights up when the page is ready.

To stop the server, press Ctrl+C.

### If something goes wrong

| Problem | What to do |
|---|---|
| "The atlas did not load" | Don't open `index.html` directly: start the server and use the http://localhost address. If you did, check the internet connection, and that nothing blocks `cdn.jsdelivr.net`. |
| "This browser could not start WebGL" | Turn on hardware acceleration in the browser settings, or try another browser. |
| "Address already in use" | Use another port, such as `python3 -m http.server 8080`, and open that port instead. |

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/style.css`, `js/app.js` | The page |
| `data/regions.json` | Both region tables |
| `models/brain.glb` | The model the page loads |
| `models/julich.blend` | The Blender source, 1 unit = 1 mm in MNI space |

Editing `julich.blend` does not change the page until you export it again to `brain.glb` (glTF binary, +Y up, with custom attributes on: the page needs `_DK`, `_JB` and `_AO` on both cortex meshes).

## Region data

`dk` holds 112 Desikan-Killiany regions and `jb` holds 294 Julich-Brain v2.9 areas. Each record has:

| Key | Meaning |
|---|---|
| `id` | Stable id, such as `dk:17`. Link papers to this, not to the name. `#dk-17` in the page address opens it. |
| `n`, `s` | Name, side (`L`, `R` or empty) |
| `p` | MNI reference point `[x, y, z]` in mm |
| `v` / `a` | Volume in mm³ / surface area in mm² |
| `g` | 1 for gray matter |
| `k` | `cortex` (painted on the surface) or `deep` (its own mesh) |
| `o` | Overlaps with the other atlas: `[id, share]` |

## Accuracy

- The cortex is an average surface (fsaverage5), not one person's brain.
- Julich-Brain cortical areas sat a median of 3.5 mm (at most 6.7 mm) from an independent MNI version in a 14-area check.
- Julich-Brain deep structures were aligned by best fit and can be several millimeters off.
- For research and teaching, not for clinical decisions.

## Licenses

The code is under the license in `LICENSE`. **The atlas data and models are not**: see `ATTRIBUTION.md`.
