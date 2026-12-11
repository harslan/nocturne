# NOCTURNE

**A playable 4K bioluminescent painting** powered by Nano Banana 3 (`gemini-nano-banana-3`), vanilla WebGL2, and procedural Web Audio — zero frameworks, 60fps.

> *"Dusk lingers in the tidepool grotto. Step into the picture, wake what sleeps here, and photograph the night."*

## Features
- **2.5D Parallax Occlusion Mapping** driven by a pixel-registered 2K depth map (`assets/depth.png`)
- **Per-Specimen Bioluminescence & Dynamic Normal-Mapped Relighting** using `assets/emission.webp`, `assets/specimen_mask.png`, and tangent-space `assets/normal.png`
- **Interactive Tidepool & Caustics** — click the dark mirror water (`assets/water_mask.png`) to drop concentric ripples; awakened flora cast shimmering caustics and mirrored reflections
- **Tactile Scan Loop & Field Journal** — hold **Left Click** or **`E`** for 1.3s to awaken each specimen with a 3D normal-mapped light shockwave, press **`F`** to Sense dormant specimens, press **`J`** to open the Field Journal
- **Live Pass Inspector (`Tab`)** — draggable split-screen wipe + choreographed **Auto-Sweep (`Space`)** peeling across `Live WebGL2 | 4K Hero Plate | Depth Map | Normal Map | Water Mask | 4K Emission | Specimen Mask`
- **Built-In 4K Photo Mode (`P`)** — adjust Lens (FOV), Dusk to Night, and Exposure, drag to reframe, and export a `3840×2160` PNG (`nocturne-4k.png`)
- **Procedural Web Audio (`M`)** — zero external audio files; synthesized cavern drone, cave water droplets, crystalline scan harmonics, and pentatonic wake chords

## Run Locally
```bash
python3 -m http.server 8000
# Open http://localhost:8000
```
