import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');

function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function convertWebp(srcName, dstName, options) {
  const srcPath = path.join(ASSETS_DIR, srcName);
  const dstPath = path.join(ASSETS_DIR, dstName);
  const srcStat = await fs.stat(srcPath);

  let pipeline = sharp(srcPath);
  if (options.resizeWidth) {
    pipeline = pipeline.resize({ width: options.resizeWidth, withoutEnlargement: true });
  }
  await pipeline
    .webp({ quality: options.quality, effort: 5, smartSubsample: true })
    .toFile(dstPath);

  const dstStat = await fs.stat(dstPath);
  const pct = ((1 - dstStat.size / srcStat.size) * 100).toFixed(1);
  console.log(
    `  ${srcName.padEnd(18)} (${fmtMB(srcStat.size)}) -> ${dstName.padEnd(20)} (${fmtMB(dstStat.size)}, -${pct}%)`
  );
  return { srcSize: srcStat.size, dstSize: dstStat.size };
}

async function main() {
  console.log('Optimizing NOCTURNE visual assets for fast web loading...\n');

  let totalBefore = 0;
  let totalAfter = 0;

  // 4K Hero & Emission -> WebP quality 92 (keeps full 5440x3060 4K+ detail)
  for (const name of ['hero_dusk', 'emission']) {
    const res = await convertWebp(`${name}.png`, `${name}.webp`, { quality: 92 });
    totalBefore += res.srcSize;
    totalAfter += res.dstSize;
  }

  // Instant-load lightweight Title Screen preview (1600px WebP, ~140 KB)
  await convertWebp('hero_dusk.png', 'hero_preview.webp', {
    resizeWidth: 1600,
    quality: 82,
  });

  // 6 Macro Field Journal Portraits (1K) -> WebP quality 90
  for (let i = 1; i <= 6; i++) {
    const res = await convertWebp(`card_${i}.png`, `card_${i}.webp`, { quality: 90 });
    totalBefore += res.srcSize;
    totalAfter += res.dstSize;
  }

  // Update assets/specimens.json card paths to .webp
  const jsonPath = path.join(ASSETS_DIR, 'specimens.json');
  const data = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
  for (const sp of data.specimens) {
    sp.card = sp.card.replace(/\.png$/i, '.webp');
  }
  await fs.writeFile(jsonPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  console.log(`\nTotal converted PNGs: ${fmtMB(totalBefore)} -> WebP: ${fmtMB(totalAfter)} (-${((1 - totalAfter / totalBefore) * 100).toFixed(1)}%)`);
  console.log('Lossless PNGs preserved untouched: depth.png, normal.png, water_mask.png, specimen_mask.png');
  console.log('Updated assets/specimens.json card references to .webp');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
