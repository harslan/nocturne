import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');

const MODEL_ID = process.env.NANO_BANANA_MODEL || 'gemini-nano-banana-3';

const HERO_PROMPT =
  'A breathtaking, hyper-detailed 16:9 twilight tidepool grotto at deep dusk. Ancient mossy basalt arches frame a still, dark mirror-like tidal pool in the lower foreground. Six distinct, dormant bioluminescent alien-botanical specimens are clearly separated across the scene with zero overlap: (1) a translucent glass-jellyfish resting in the lower-left shallows, (2) a cluster of curled lantern-ferns on the upper-left mossy arch, (3) a crystalline coral-spire rising from the center-left pool, (4) hanging dew-orchids draping from the upper-right arch, (5) a spiral nautilus-anemone nestled on the lower-right wet rocks, and (6) a floating spore-lotus in the far center mist. Cinematic museum-grade digital painting, rich wet rock textures, moody twilight slate-blue lighting, zero text, zero UI.';

const REGISTRATION_PREAMBLE =
  'CRITICAL ALIGNMENT REQUIREMENT: Preserve 100% exact pixel-for-pixel alignment, identical camera framing, identical silhouette edges, and zero geometry drift relative to the provided reference image. Do NOT crop, zoom, shift, warp, add, or remove any objects or rock formations. Output a clean full-bleed 16:9 image with zero text, zero borders, and zero UI.';

const MAP_SPECS = [
  {
    key: 'depth',
    filename: 'depth.png',
    imageSize: '2K',
    aspectRatio: '16:9',
    prompt: `${REGISTRATION_PREAMBLE} Convert the reference painting into a smooth, continuous grayscale depth map. Pure white (#FFFFFF) represents the closest foreground rocks and nearest water edge; smooth mid-gray gradients represent the midground basalt arches and specimens; pure black (#000000) represents the farthest background cave mist and distant horizon. Purely flat tonal depth gradients only—no lighting, no cast shadows, no surface texture noise, no specular highlights, strictly monochrome grayscale.`,
  },
  {
    key: 'normal',
    filename: 'normal.png',
    imageSize: '2K',
    aspectRatio: '16:9',
    prompt: `${REGISTRATION_PREAMBLE} Convert the reference painting into a technical tangent-space RGB normal map with the standard neutral violet-blue (#8080FF) flat-surface base color. Accurately encode surface orientations in RGB channels: crisp wet basalt rock crevices, mossy relief micro-texture, sculpted botanical surfaces of all six specimens, and a perfectly flat, uniform #8080FF mirror surface across the still tidal pool water. Technical normal map only—no diffuse color, no lighting, no shadows.`,
  },
  {
    key: 'water_mask',
    filename: 'water_mask.png',
    imageSize: '2K',
    aspectRatio: '16:9',
    prompt: `${REGISTRATION_PREAMBLE} Convert the reference painting into a crisp, high-contrast black-and-white water mask. Pure white (#FFFFFF) marks ONLY the still mirror-like tidal pool water surface and wet reflective tidal puddles in the foreground/shallows. Pure black (#000000) marks everything else—all dry/mossy basalt arches, overhanging rock, cave ceiling, background mist, and emergent specimens above the waterline. Strictly black and white mask, clean edges, zero gray haze.`,
  },
  {
    key: 'emission',
    filename: 'emission.png',
    imageSize: '4K',
    aspectRatio: '16:9',
    prompt: `${REGISTRATION_PREAMBLE} Transform the reference painting into a pure bioluminescent emission pass on a 100% pure pitch-black background (#000000). ALL basalt rocks, arches, moss, cave walls, sky, mist, and dark water MUST be completely pure black (#000000) with zero ambient lighting. ONLY the six dormant specimens from the reference image are now fully awakened and glowing intensely with luminous bioluminescence in their exact original pixel positions and silhouettes: (1) the translucent glass-jellyfish in the lower-left shallows glowing electric cyan, (2) the cluster of curled lantern-ferns on the upper-left mossy arch glowing warm amber-gold, (3) the crystalline coral-spire rising from the center-left pool glowing ultraviolet-magenta, (4) the hanging dew-orchids draping from the upper-right arch glowing seafoam-emerald, (5) the spiral nautilus-anemone nestled on the lower-right wet rocks glowing coral-orange, and (6) the floating spore-lotus in the far center mist glowing pale glacial-aqua. Keep the background strictly pure #000000 black.`,
  },
  {
    key: 'specimen_mask',
    filename: 'specimen_mask.png',
    imageSize: '2K',
    aspectRatio: '16:9',
    useEmissionRef: true,
    prompt: `${REGISTRATION_PREAMBLE} Using Image 1 (the dusk scene) for exact geometry and Image 2 (the emission pass) to confirm the exact silhouettes of the six bioluminescent specimens, output a flat, completely unshaded semantic segmentation mask on a pure pitch-black (#000000) background. Isolate ONLY the six specimens in six pure, solid, flat RGB colors with sharp edges and NO gradients, NO glow halos, NO shading, NO lighting: (1) the lower-left glass-jellyfish in pure solid RED (#FF0000), (2) the upper-left curled lantern-ferns in pure solid GREEN (#00FF00), (3) the center-left crystalline coral-spire in pure solid BLUE (#0000FF), (4) the upper-right hanging dew-orchids in pure solid YELLOW (#FFFF00), (5) the lower-right spiral nautilus-anemone in pure solid MAGENTA (#FF00FF), and (6) the far-center floating spore-lotus in pure solid CYAN (#00FFFF). Everything else in the entire image must be pure solid black (#000000).`,
  },
];

const SPECIMENS_META = [
  {
    id: 1,
    key: 'card_1',
    filename: 'card_1.png',
    name: 'Glass-Jellyfish',
    latinName: 'Aurelia vitrea',
    note: 'A translucent tidal drifter whose bell hums with electric cyan currents whenever the moon pulls the shallows still.',
    color: [0.1, 0.92, 1.0],
    maskRgb: [255, 0, 0],
    maskHex: '#FF0000',
    glowDesc: 'electric cyan bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 1 from the reference images: the translucent glass-jellyfish (from the lower-left shallows), softly glowing with delicate electric cyan bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, razor-sharp translucent filaments, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
  {
    id: 2,
    key: 'card_2',
    filename: 'card_2.png',
    name: 'Curled Lantern-Fern',
    latinName: 'Pteris lucerna',
    note: 'Tightly coiled fiddleheads that store twilight warmth in amber spore-beads along the damp archways.',
    color: [1.0, 0.72, 0.16],
    maskRgb: [0, 255, 0],
    maskHex: '#00FF00',
    glowDesc: 'warm amber-gold bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 2 from the reference images: the cluster of curled lantern-ferns (from the upper-left mossy arch), softly glowing with warm amber-gold bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, intricate spiral fronds and luminous dew droplets, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
  {
    id: 3,
    key: 'card_3',
    filename: 'card_3.png',
    name: 'Crystalline Coral-Spire',
    latinName: 'Corallium prismatica',
    note: 'Faceted mineral branches that refract deep-dusk silence into pulsing veins of ultraviolet-magenta light.',
    color: [0.82, 0.2, 1.0],
    maskRgb: [0, 0, 255],
    maskHex: '#0000FF',
    glowDesc: 'ultraviolet-magenta bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 3 from the reference images: the crystalline coral-spire (from the center-left pool), softly glowing with rich ultraviolet-magenta bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, translucent crystal facets and wet mineral texture, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
  {
    id: 4,
    key: 'card_4',
    filename: 'card_4.png',
    name: 'Hanging Dew-Orchid',
    latinName: 'Orchis rorida',
    note: 'Pendulous petals that condense sea mist into seafoam-emerald droplets poised to fall like slow stars.',
    color: [0.16, 0.96, 0.62],
    maskRgb: [255, 255, 0],
    maskHex: '#FFFF00',
    glowDesc: 'seafoam-emerald bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 4 from the reference images: the hanging dew-orchids (from the upper-right arch), softly glowing with luminous seafoam-emerald bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, delicate pendulous blossoms and glowing dew beads, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
  {
    id: 5,
    key: 'card_5',
    filename: 'card_5.png',
    name: 'Spiral Nautilus-Anemone',
    latinName: 'Actinia nautiloides',
    note: 'A whorled tide-clinger radiating coral-orange embers from its chambered stone-hugging crown.',
    color: [1.0, 0.4, 0.2],
    maskRgb: [255, 0, 255],
    maskHex: '#FF00FF',
    glowDesc: 'coral-orange bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 5 from the reference images: the spiral nautilus-anemone (from the lower-right wet rocks), softly glowing with vivid coral-orange bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, golden-ratio spiral tendrils glistening with seawater, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
  {
    id: 6,
    key: 'card_6',
    filename: 'card_6.png',
    name: 'Floating Spore-Lotus',
    latinName: 'Nelumbo nebula',
    note: 'A weightless drift-bloom hovering in the cave mist, exhaling pale glacial-aqua luminescence across the hush.',
    color: [0.65, 0.95, 1.0],
    maskRgb: [0, 255, 255],
    maskHex: '#00FFFF',
    glowDesc: 'pale glacial-aqua bioluminescence',
    cardPrompt:
      'Studio macro botanical portrait of Specimen 6 from the reference images: the floating spore-lotus (from the far center mist), softly glowing with ethereal pale glacial-aqua bioluminescence against dark glistening wet basalt slate. Museum-grade natural history macro photography, gossamer translucent petals and suspended luminous spores, moody dark wet slate backdrop, shallow depth of field, centered 1:1 composition, zero text, zero borders, zero UI.',
  },
];

function parseArgs(argv) {
  const args = { force: false, postOnly: false, only: null };
  for (const arg of argv) {
    if (arg === '--force') args.force = true;
    else if (arg === '--post-only') args.postOnly = true;
    else if (arg.startsWith('--only=')) {
      args.only = new Set(
        arg
          .slice('--only='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    }
  }
  return args;
}

async function fileExists(filePath) {
  try {
    const stat = await fs.stat(filePath);
    return stat.size > 0;
  } catch {
    return false;
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadRefPart(filePath, maxDim = 2048) {
  const meta = await sharp(filePath).metadata();
  let buf;
  let mimeType = 'image/png';
  const stat = await fs.stat(filePath);
  if (stat.size > 14 * 1024 * 1024 || (meta.width && meta.width > maxDim)) {
    buf = await sharp(filePath)
      .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 6 })
      .toBuffer();
  } else {
    buf = await fs.readFile(filePath);
  }
  return {
    inlineData: {
      mimeType,
      data: buf.toString('base64'),
    },
  };
}

function extractImageBuffer(response) {
  const candidates = response?.candidates || [];
  let fallback = null;
  for (const candidate of candidates) {
    const parts = candidate?.content?.parts || [];
    for (const part of parts) {
      if (part?.inlineData?.data) {
        const buf = Buffer.from(part.inlineData.data, 'base64');
        if (!part.thought) {
          return { buffer: buf, mimeType: part.inlineData.mimeType || 'image/png' };
        }
        fallback = { buffer: buf, mimeType: part.inlineData.mimeType || 'image/png' };
      }
    }
  }
  return fallback;
}

async function generateAndSaveImage(ai, { label, outPath, prompt, refs = [], aspectRatio = '16:9', imageSize = '2K' }) {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      console.log(`[${label}] Requesting ${imageSize} (${aspectRatio}) from ${MODEL_ID} (attempt ${attempt}/${maxAttempts})...`);
      const parts = [...refs, { text: prompt }];
      const response = await ai.models.generateContent({
        model: MODEL_ID,
        contents: [{ role: 'user', parts }],
        config: {
          responseModalities: ['TEXT', 'IMAGE'],
          imageConfig: {
            aspectRatio,
            imageSize,
          },
        },
      });

      const extracted = extractImageBuffer(response);
      if (!extracted) {
        const textNotes = (response?.candidates?.[0]?.content?.parts || [])
          .filter((p) => p.text)
          .map((p) => p.text)
          .join(' ')
          .slice(0, 300);
        throw new Error(`No image returned in response. Model text: ${textNotes || '(none)'}`);
      }

      const pngBuffer = await sharp(extracted.buffer).png({ compressionLevel: 6 }).toBuffer();
      const meta = await sharp(pngBuffer).metadata();
      await fs.writeFile(outPath, pngBuffer);
      console.log(`[${label}] Saved ${path.relative(ROOT_DIR, outPath)} (${meta.width}x${meta.height}, ${(pngBuffer.length / 1024 / 1024).toFixed(2)} MB)`);
      return outPath;
    } catch (err) {
      const message = err?.message || String(err);
      console.error(`[${label}] Attempt ${attempt} failed: ${message}`);
      if (attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = Math.min(30000, 2500 * Math.pow(2, attempt - 1));
      console.log(`[${label}] Retrying in ${(backoffMs / 1000).toFixed(1)}s...`);
      await sleep(backoffMs);
    }
  }
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runner() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

function classifyMaskPixel(r, g, b) {
  const m = Math.max(r, g, b);
  if (m < 85) return 0; // pitch black / dark background
  const rn = r / m;
  const gn = g / m;
  const bn = b / m;
  // Reject near-white / gray neutral pixels
  if (Math.min(rn, gn, bn) > 0.52) return 0;

  // Normalized targets for 6 pure RGB colors:
  // 1: Red (1,0,0), 2: Green (0,1,0), 3: Blue (0,0,1),
  // 4: Yellow (1,1,0), 5: Magenta (1,0,1), 6: Cyan (0,1,1)
  const targets = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
    [1, 0, 1],
    [0, 1, 1],
  ];

  let bestId = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < targets.length; i++) {
    const [tr, tg, tb] = targets[i];
    const dSq = (rn - tr) ** 2 + (gn - tg) ** 2 + (bn - tb) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = i + 1;
    }
  }

  return bestDistSq <= 0.28 ? bestId : 0;
}

async function computeSpecimensJson() {
  const maskPath = path.join(ASSETS_DIR, 'specimen_mask.png');
  const { data, info } = await sharp(maskPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const labels = new Uint8Array(width * height);
  const rawCounts = new Array(7).fill(0);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * channels;
      const id = classifyMaskPixel(data[idx], data[idx + 1], data[idx + 2]);
      labels[y * width + x] = id;
      rawCounts[id]++;
    }
  }

  // Filter out tiny isolated noise speckles per specimen using 4-connected components
  const visited = new Uint8Array(width * height);
  const specimenPixels = Array.from({ length: 7 }, () => []);

  for (let id = 1; id <= 6; id++) {
    const components = [];
    for (let i = 0; i < width * height; i++) {
      if (labels[i] !== id || visited[i]) continue;
      const comp = [];
      const stack = [i];
      visited[i] = 1;
      while (stack.length > 0) {
        const cur = stack.pop();
        comp.push(cur);
        const cx = cur % width;
        const cy = (cur - cx) / width;
        if (cx > 0 && !visited[cur - 1] && labels[cur - 1] === id) {
          visited[cur - 1] = 1;
          stack.push(cur - 1);
        }
        if (cx + 1 < width && !visited[cur + 1] && labels[cur + 1] === id) {
          visited[cur + 1] = 1;
          stack.push(cur + 1);
        }
        if (cy > 0 && !visited[cur - width] && labels[cur - width] === id) {
          visited[cur - width] = 1;
          stack.push(cur - width);
        }
        if (cy + 1 < height && !visited[cur + width] && labels[cur + width] === id) {
          visited[cur + width] = 1;
          stack.push(cur + width);
        }
      }
      components.push(comp);
    }

    if (components.length === 0) continue;
    components.sort((a, b) => b.length - a.length);
    const largest = components[0].length;
    const minKeep = Math.max(25, Math.floor(largest * 0.04));

    // Keep significant components near the dominant cluster so stray far-off speckles don't corrupt centroid/radius
    const kept = [];
    for (const comp of components) {
      if (comp.length >= minKeep) kept.push(comp);
    }
    const anchor = kept[0];
    let ax = 0;
    let ay = 0;
    for (const p of anchor) {
      const px = p % width;
      const py = (p - px) / width;
      ax += px;
      ay += py;
    }
    ax /= anchor.length;
    ay /= anchor.length;

    const maxClusterDist = Math.max(width, height) * 0.25;
    for (const comp of kept) {
      let cx = 0;
      let cy = 0;
      for (const p of comp) {
        const px = p % width;
        const py = (p - px) / width;
        cx += px;
        cy += py;
      }
      cx /= comp.length;
      cy /= comp.length;
      if (Math.hypot(cx - ax, cy - ay) <= maxClusterDist) {
        for (const p of comp) specimenPixels[id].push(p);
      }
    }
  }

  const specimens = SPECIMENS_META.map((meta) => {
    const pixels = specimenPixels[meta.id];
    let u = 0.5;
    let v = 0.5;
    let radius = 0.06;

    if (pixels.length > 0) {
      let sumX = 0;
      let sumY = 0;
      for (const p of pixels) {
        const px = p % width;
        const py = (p - px) / width;
        sumX += px;
        sumY += py;
      }
      const meanX = sumX / pixels.length;
      const meanY = sumY / pixels.length;
      u = meanX / width;
      v = meanY / height;

      // Compute 96th-percentile normalized UV bounding radius (robust against single-pixel fringes)
      const dists = new Float32Array(pixels.length);
      for (let i = 0; i < pixels.length; i++) {
        const p = pixels[i];
        const px = p % width;
        const py = (p - px) / width;
        const du = (px - meanX) / width;
        const dv = (py - meanY) / height;
        dists[i] = Math.hypot(du, dv);
      }
      dists.sort();
      const p96Idx = Math.min(dists.length - 1, Math.floor(dists.length * 0.96));
      radius = dists[p96Idx];
    } else {
      console.warn(`[specimens.json] WARNING: No pixels matched specimen ${meta.id} (${meta.name}, ${meta.maskHex})!`);
    }

    return {
      id: meta.id,
      u: Number(u.toFixed(4)),
      v: Number(v.toFixed(4)),
      radius: Number(radius.toFixed(4)),
      color: meta.color,
      name: meta.name,
      latinName: meta.latinName,
      note: meta.note,
      card: `assets/${meta.filename}`,
      maskColor: meta.maskHex,
      pixelCount: pixels.length,
    };
  });

  const outPath = path.join(ASSETS_DIR, 'specimens.json');
  await fs.writeFile(outPath, `${JSON.stringify({ specimens }, null, 2)}\n`, 'utf8');
  console.log(`[specimens.json] Wrote ${path.relative(ROOT_DIR, outPath)}:`);
  for (const s of specimens) {
    console.log(
      `  #${s.id} ${s.name.padEnd(24)} u=${s.u.toFixed(4)} v=${s.v.toFixed(4)} r=${s.radius.toFixed(4)} pixels=${s.pixelCount}`
    );
  }
  return specimens;
}

function makeLabelSvg(text, tileWidth, tileHeight) {
  const escaped = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  const boxWidth = Math.min(tileWidth - 32, Math.max(170, escaped.length * 14 + 34));
  return Buffer.from(
    `<svg width="${tileWidth}" height="${tileHeight}" xmlns="http://www.w3.org/2000/svg">
      <rect x="16" y="16" width="${boxWidth}" height="40" rx="8" fill="rgba(8, 12, 20, 0.78)" stroke="rgba(160, 210, 255, 0.45)" stroke-width="1.5"/>
      <text x="32" y="42" font-family="Helvetica, Arial, sans-serif" font-size="22" font-weight="700" fill="#F2F7FF" letter-spacing="0.5">${escaped}</text>
      <rect x="0" y="0" width="${tileWidth}" height="${tileHeight}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>
    </svg>`
  );
}

async function buildQaAlignmentSheet() {
  const tileW = 960;
  const tileH = 540;
  const cols = 3;
  const rows = 2;

  const resizeTile = async (filename) =>
    sharp(path.join(ASSETS_DIR, filename))
      .resize(tileW, tileH, { fit: 'fill' })
      .removeAlpha()
      .toBuffer();

  const [heroBuf, depthBuf, normalBuf, waterBuf, emissionBuf] = await Promise.all([
    resizeTile('hero_dusk.png'),
    resizeTile('depth.png'),
    resizeTile('normal.png'),
    resizeTile('water_mask.png'),
    resizeTile('emission.png'),
  ]);

  // Compute exact 50% Hero + 50% Emission overlay (plus gentle boost on bright emission so drift is unmistakable)
  const heroRaw = await sharp(heroBuf).raw().toBuffer();
  const emisRaw = await sharp(emissionBuf).raw().toBuffer();
  const overlayRaw = Buffer.allocUnsafe(heroRaw.length);
  for (let i = 0; i < heroRaw.length; i++) {
    // 50% hero + 50% emission alpha-overlay blended with screen highlight so both geometry and emission align visibly
    const blended = Math.round(heroRaw[i] * 0.5 + emisRaw[i] * 0.5 + Math.min(heroRaw[i], emisRaw[i]) * 0.25);
    overlayRaw[i] = blended > 255 ? 255 : blended;
  }
  const overlayBuf = await sharp(overlayRaw, {
    raw: { width: tileW, height: tileH, channels: 3 },
  })
    .png()
    .toBuffer();

  const tiles = [
    { label: 'Hero (4K Dusk)', buf: heroBuf },
    { label: 'Depth (2K)', buf: depthBuf },
    { label: 'Normal (2K)', buf: normalBuf },
    { label: 'Water Mask (2K)', buf: waterBuf },
    { label: 'Emission (4K)', buf: emissionBuf },
    { label: 'Hero + 50% Emission Overlay', buf: overlayBuf },
  ];

  const labeledTiles = await Promise.all(
    tiles.map((tile) =>
      sharp(tile.buf)
        .composite([{ input: makeLabelSvg(tile.label, tileW, tileH), top: 0, left: 0 }])
        .png()
        .toBuffer()
    )
  );

  const composites = labeledTiles.map((input, idx) => ({
    input,
    left: (idx % cols) * tileW,
    top: Math.floor(idx / cols) * tileH,
  }));

  const outPath = path.join(ASSETS_DIR, 'qa_alignment.png');
  await sharp({
    create: {
      width: tileW * cols,
      height: tileH * rows,
      channels: 4,
      background: { r: 8, g: 10, b: 14, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 6 })
    .toFile(outPath);

  console.log(`[qa_alignment.png] Saved ${path.relative(ROOT_DIR, outPath)} (${tileW * cols}x${tileH * rows})`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const shouldGenerate = async (key, filePath) => {
    if (args.postOnly) return false;
    if (args.only && !args.only.has(key)) return false;
    if (!args.force && !args.only && (await fileExists(filePath))) {
      console.log(`[${key}] Skipping existing ${path.relative(ROOT_DIR, filePath)} (use --force to regenerate)`);
      return false;
    }
    return true;
  };

  let ai = null;
  if (!args.postOnly) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'Missing GEMINI_API_KEY environment variable. Run with node --env-file=~/.config/nano-banana.env scripts/generate_assets.mjs or export GEMINI_API_KEY.'
      );
    }
    ai = new GoogleGenAI({ apiKey });
  }

  // Step 1: Hero painting (4K, 16:9)
  const heroPath = path.join(ASSETS_DIR, 'hero_dusk.png');
  if (await shouldGenerate('hero', heroPath)) {
    await generateAndSaveImage(ai, {
      label: 'hero_dusk',
      outPath: heroPath,
      prompt: HERO_PROMPT,
      aspectRatio: '16:9',
      imageSize: '4K',
    });
  }

  // Load hero reference once for downstream passes
  let heroRef2K = null;
  let heroRef4K = null;
  if (!args.postOnly) {
    heroRef2K = await loadRefPart(heroPath, 2048);
    heroRef4K = await loadRefPart(heroPath, 3840);
  }

  // Step 2a: Generate depth, normal, water_mask, emission in parallel (concurrency 2)
  const primaryMaps = MAP_SPECS.filter((m) => !m.useEmissionRef);
  await runWithConcurrency(primaryMaps, 2, async (spec) => {
    const outPath = path.join(ASSETS_DIR, spec.filename);
    if (!(await shouldGenerate(spec.key, outPath))) return;
    await generateAndSaveImage(ai, {
      label: spec.key,
      outPath,
      prompt: spec.prompt,
      refs: [spec.imageSize === '4K' ? heroRef4K : heroRef2K],
      aspectRatio: spec.aspectRatio,
      imageSize: spec.imageSize,
    });
  });

  // Step 2b: Generate specimen_mask using hero_dusk.png + emission.png for razor-accurate specimen lock
  const maskSpec = MAP_SPECS.find((m) => m.useEmissionRef);
  const maskOutPath = path.join(ASSETS_DIR, maskSpec.filename);
  const emissionPath = path.join(ASSETS_DIR, 'emission.png');
  let emissionRef2K = null;
  if (!args.postOnly) {
    emissionRef2K = await loadRefPart(emissionPath, 2048);
  }
  if (await shouldGenerate(maskSpec.key, maskOutPath)) {
    await generateAndSaveImage(ai, {
      label: maskSpec.key,
      outPath: maskOutPath,
      prompt: maskSpec.prompt,
      refs: [heroRef2K, emissionRef2K],
      aspectRatio: maskSpec.aspectRatio,
      imageSize: maskSpec.imageSize,
    });
  }

  // Step 3: Generate 6 Macro Field Journal Portraits (1K, 1:1) using hero_dusk.png and emission.png
  await runWithConcurrency(SPECIMENS_META, 3, async (spec) => {
    const outPath = path.join(ASSETS_DIR, spec.filename);
    if (!(await shouldGenerate(spec.key, outPath))) return;
    await generateAndSaveImage(ai, {
      label: spec.key,
      outPath,
      prompt: spec.cardPrompt,
      refs: [heroRef2K, emissionRef2K],
      aspectRatio: '1:1',
      imageSize: '1K',
    });
  });

  // Step 4: Auto-compute centroids & metadata in assets/specimens.json
  await computeSpecimensJson();

  // Step 5: Composite Alignment QA Sheet in assets/qa_alignment.png
  await buildQaAlignmentSheet();

  console.log('\nAll NOCTURNE assets, specimens.json, and qa_alignment.png are ready!');
}

main().catch((err) => {
  console.error('\nFatal error:', err);
  process.exit(1);
});
