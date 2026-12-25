# brain-atlas
A web application that maps brain regions to academic papers that are pertinent to the result

## Prototype

An interactive 3D brain linked to a table of brain regions. Click a row to light up that region, or click the brain to find its row. The long-term goal is to index research findings by brain region.

### Run it

The page loads its data and model over HTTP, so it needs a web server. From this folder:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. An internet connection is needed for Three.js (loaded from jsDelivr).

### Files

| Path | What it is |
|---|---|
| `index.html`, `css/style.css`, `js/app.js` | The page |
| `data/regions.json` | Both region tables |
| `models/brain.glb` | The model the page loads |
| `models/julich.blend` | The Blender source, 1 unit = 1 mm in MNI space |

Editing `julich.blend` does not change the page until you export it again to `brain.glb` (glTF binary, +Y up, with custom attributes on: the page needs `_DK`, `_JB` and `_AO` on both cortex meshes).

### Region data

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

### Accuracy

- The cortex is an average surface (fsaverage5), not one person's brain.
- Julich-Brain cortical areas sat a median of 3.5 mm (at most 6.7 mm) from an independent MNI version in a 14-area check.
- Julich-Brain deep structures were aligned by best fit and can be several millimeters off.
- For research and teaching, not for clinical decisions.

### Licenses

The code is under the license in `LICENSE`. **The atlas data and models are not**: see `ATTRIBUTION.md`.
