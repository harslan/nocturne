# NOCTURNE

An interactive 4K bioluminescent painting rendered in vanilla WebGL2 with procedural Web Audio and zero frontend dependencies. Step into a twilight tidepool grotto, awaken six dormant specimens to relight the wet basalt and mirror water in real time, inspect the underlying perception maps, and export 4K photographs.

**Live demo:** https://harslan.github.io/nocturne/

## Controls

| Input | Action |
| --- | --- |
| `Click` / `Enter` | Enter the grotto from the title screen; click the mirror pool to drop ripples |
| `Hold Click` / `E` | Scan and awaken a hovered dormant specimen (`0.95s`) |
| `F` | Sense — pulse faint aqua diamonds over unwoken specimens |
| `J` | Toggle the Field Journal (locked silhouettes vs. unlocked macro portraits) |
| `Tab` | Toggle the Live Pass Inspector split-screen wipe (`1`–`7` to switch passes, `Space` for clean Auto-Sweep) |
| `P` | Toggle 4K Photo Mode (Lens FOV, Dusk to Night, Exposure, drag to pan, `H` to hide UI, export `3840×2160` PNG) |
| `M` | Mute / unmute procedural Web Audio |

## Run Locally

The runtime is a pure static site with no build step:

```bash
python3 -m http.server 8000
# Open http://localhost:8000
```

## Build-Time Asset Pipeline (Nano Banana 3)

All scene plates, pixel-registered perception maps, and macro portraits are generated offline using `gemini-nano-banana-3` via `@google/genai` and post-processed with `sharp`:

1. **`scripts/generate_assets.mjs`**
   - Generates the 4K base painting (`assets/hero_dusk.png`, 16:9).
   - Passes `hero_dusk.png` as a reference to generate five pixel-registered passes: `depth.png` (2K grayscale), `normal.png` (2K tangent-space RGB), `water_mask.png` (2K), `emission.png` (4K), and `specimen_mask.png` (2K flat 6-color RGB segmentation).
   - Generates six 1K studio macro portraits (`assets/card_1.png`–`card_6.png`).
   - Computes normalized `(u, v)` centroids and bounding radii from `specimen_mask.png` into `assets/specimens.json` and composites a 2×3 registration QA contact sheet (`assets/qa_alignment.png`).
2. **`scripts/optimize_assets.mjs`**
   - Converts `hero_dusk.png`, `emission.png`, and `card_1–6.png` to high-quality WebP (`quality: 92` / `90`), creates a lightweight `assets/hero_preview.webp` for instant first paint, and updates `assets/specimens.json`.
   - Leaves `depth.png`, `normal.png`, `water_mask.png`, and `specimen_mask.png` as lossless PNGs so normal vectors and exact RGB specimen IDs remain untouched.

To regenerate and re-optimize the asset pack locally:

```bash
npm install
GEMINI_API_KEY=your_key_here node scripts/generate_assets.mjs --force
node scripts/optimize_assets.mjs
```

`scripts/generate_assets.mjs` also supports selective regeneration via `--only=depth,normal` or `--post-only`.

## Runtime Architecture

- **`index.html`** — Full-bleed canvas layout, CSS styling, title screen, SVG scan reticle, discovery toast, Field Journal overlay, Live Pass Inspector wipe controls, and Photo Mode dock.
- **`src/shader.js`** — WebGL2 renderer: 20-step Parallax Occlusion Mapping (`depth.png`), subtle organic specimen sway (`specimen_mask.png`), per-specimen bioluminescent emission with 8-tap bloom (`emission.png`/`webp`), dynamic normal-mapped point lights and awakening shockwaves (`normal.png`), interactive pool ripples, Voronoi caustics, and mirrored reflections (`water_mask.png`), depth-occluded spore particles, Dusk-to-Midnight sky/star grading, Pass Inspector wipe rendering, and offscreen `3840×2160` FBO export.
- **`src/main.js`** — Application state machine, damped pointer parallax, 2.5D-projected specimen hit-testing and hold-to-scan loop, 6/6 harmonic finale, Pass Inspector Auto-Sweep, and Photo Mode controls.
- **`src/audio.js`** — Zero-asset Web Audio synthesizer: low-pass cavern drone with synthetic impulse reverb, sparse cave water droplets, rising crystalline scan harmonic, and per-specimen pentatonic wake chords.

## License

[MIT](LICENSE)
