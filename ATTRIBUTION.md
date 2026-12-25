# Atlas data and model attribution

The `LICENSE` file covers the code in this repository. It does not cover the files in `data/` and `models/`, which are adapted from the works below and keep their terms.

## Julich-Brain Cytoarchitectonic Atlas, v2.9

- Amunts K, Mohlberg H, Bludau S, Zilles K. Julich-Brain: A 3D probabilistic atlas of the human brain's cytoarchitecture. Science 369, 988-992 (2020). https://doi.org/10.1126/science.abb4588
- Dataset: https://search.kg.ebrains.eu/instances/ab191c17-8cd8-4622-aaac-eee11b2fa670
- License: Creative Commons Attribution-NonCommercial-ShareAlike 4.0 (CC BY-NC-SA 4.0), https://creativecommons.org/licenses/by-nc-sa/4.0/ as listed by the SciCrunch registry (RRID:SCR_023277). Not yet confirmed on the EBRAINS dataset page.
- Obtained through the ggsegJulich R package: https://github.com/ggsegverse/ggsegJulich

Changes made: area labels were moved onto a smoothed, subdivided cortical surface; deep structures were simplified and aligned to MNI space by best fit; reference points, sizes and overlaps were computed.

Because of the ShareAlike and NonCommercial terms, treat `data/regions.json`, `models/brain.glb` and `models/julich.blend` as CC BY-NC-SA 4.0.

## fsaverage5 cortical surface

From FreeSurfer, by way of the Nilearn Python package. Terms: https://surfer.nmr.mgh.harvard.edu/fswiki/FreeSurferSoftwareLicense

## Desikan-Killiany regions

- Desikan RS et al. An automated labeling system for subdividing the human cerebral cortex on MRI scans into gyral based regions of interest. NeuroImage 31, 968-980 (2006). https://doi.org/10.1016/j.neuroimage.2006.01.021
- MNI volume from the AtlasReader Python package: https://github.com/miykael/atlasreader
- Surface labels from the ggseg.formats R package (MIT): https://github.com/ggsegverse/ggseg.formats

## Three.js

MIT, loaded from a CDN: https://threejs.org
