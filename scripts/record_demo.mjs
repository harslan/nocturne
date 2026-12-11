import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_VIDEO = path.join(ROOT_DIR, 'nocturne-launch-demo.mp4');

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 60;
const DT_MS = 1000 / FPS;
const TOTAL_FRAMES = 960; // Exact 16.000 seconds at 60.000fps

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const cleanUrl = (req.url || '/').split('?')[0];
        const relPath = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
        const fullPath = path.resolve(rootDir, relPath);
        if (!fullPath.startsWith(rootDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const data = await fs.readFile(fullPath);
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function easeInOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Kinetic 16-second cursor choreography (exact 1920x1080 coordinates at 1.12 explore zoom)
function computePointerAt(sec, targets) {
  const { enter, nightStart, nightEnd, save } = targets;

  // 0:01.40 - 0:02.58: smooth wide figure-eight parallax sweep across the grotto!
  if (sec >= 1.40 && sec <= 2.58) {
    const u = (sec - 1.40) / (2.58 - 1.40);
    const blendIn = easeInOutCubic(Math.min(1, u / 0.22));
    const blendOut = easeInOutCubic(Math.min(1, (1 - u) / 0.22));
    const theta = u * Math.PI * 2;
    const fx = 960 + Math.sin(theta) * 560;
    const fy = 490 + Math.sin(theta * 2) * 185;
    if (u < 0.22) {
      return { x: lerp(enter.x, fx, blendIn), y: lerp(enter.y, fy, blendIn) };
    }
    if (u > 0.78) {
      return { x: lerp(1070, fx, blendOut), y: lerp(785, fy, blendOut) };
    }
    return { x: fx, y: fy };
  }

  const segs = [
    // 0:00.0 - 0:00.65: hold cleanly on 4K Title Screen
    [0.00, 0.65, 520, 865, 505, 860],
    // 0:00.65 - 0:01.14: glide onto "Step into the picture" (clicked at 1.18s)
    [0.65, 1.14, 505, 860, enter.x, enter.y],
    [1.14, 1.40, enter.x, enter.y, enter.x, enter.y],
    // (1.40 - 2.58 handled by smooth figure-eight sweep above!)
    // 0:02.58 - 0:02.70: click ripple 1 at (1070, 785) at 2.64s
    [2.58, 2.70, 1070, 785, 1070, 785],
    // 0:02.70 - 0:02.98: glide to ripple 2 at (855, 865) (clicked at 3.02s)
    [2.70, 2.98, 1070, 785, 855, 865],
    [2.98, 3.06, 855, 865, 855, 865],
    // 0:03.06 - 0:03.26: glide onto Specimen 3 (Coral-Spire, violet) -> hold 3.28..4.26
    [3.06, 3.26, 855, 865, 735, 684],
    [3.26, 4.28, 735, 684, 735, 684],
    // 0:04.28 - 0:04.50: glide onto Specimen 1 (Glass-Jellyfish, cyan) -> hold 4.52..5.50
    [4.28, 4.50, 735, 684, 413, 952],
    [4.50, 5.52, 413, 952, 413, 952],
    // 0:05.52 - 0:05.78: glide onto Specimen 5 (Nautilus-Anemone, coral-orange) -> hold 5.80..6.78
    [5.52, 5.78, 413, 952, 1616, 844],
    [5.78, 6.80, 1616, 844, 1616, 844],
    // 0:06.80 - 0:07.04: glide onto Specimen 4 (Hanging Dew-Orchids, emerald) -> hold 7.06..8.04
    [6.80, 7.04, 1616, 844, 1289, 163],
    [7.04, 8.06, 1289, 163, 1289, 163],
    // 0:08.06 - 0:09.20: 6/6 Chain-Awakening Finale (Lantern-Ferns amber + Spore-Lotus aqua) + clean toast fadeout
    [8.06, 9.20, 1289, 163, 960, 500],
    // 0:09.20 - 0:13.00: subtle parallax drift during Clean Auto-Sweep (Hero -> Depth -> Normal -> 4K Emission -> Live)
    [9.20, 11.10, 960, 500, 1080, 460],
    [11.10, 13.00, 1080, 460, 900, 520],
    // 0:13.00 - 0:13.38: Photo Mode opens at 13.02s (0% Dusk, all banners hidden) -> glide to 0% thumb
    [13.00, 13.38, 900, 520, nightStart.x, nightStart.y],
    // 0:13.38 - 0:14.88: live drag Dusk to Night smoothly 0% -> 95% (velvety starlit midnight!)
    [13.38, 14.88, nightStart.x, nightStart.y, nightEnd.x, nightEnd.y],
    // 0:14.88 - 0:15.20: glide onto Save 4K Photo button (clicked at 15.24s)
    [14.88, 15.20, nightEnd.x, nightEnd.y, save.x, save.y],
    [15.20, 16.20, save.x, save.y, save.x, save.y],
  ];

  for (const [t0, t1, x0, y0, x1, y1] of segs) {
    if (sec <= t1) {
      const u = t1 > t0 ? easeInOutCubic((sec - t0) / (t1 - t0)) : 1;
      return { x: lerp(x0, x1, u), y: lerp(y0, y1, u) };
    }
  }
  return { x: save.x, y: save.y };
}

function writePipe(stream, buf) {
  return new Promise((resolve, reject) => {
    const ok = stream.write(buf, (err) => {
      if (err) reject(err);
    });
    if (ok) resolve();
    else stream.once('drain', resolve);
  });
}

async function main() {
  const { server, url } = await startStaticServer(ROOT_DIR);
  console.log(`[record] Serving NOCTURNE at ${url}`);

  const chromePath =
    process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      '--headless=new',
      `--window-size=${WIDTH},${HEIGHT}`,
      '--use-gl=angle',
      '--use-angle=metal',
      '--enable-webgl',
      '--enable-gpu-rasterization',
      '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });

  const consoleErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => {
      consoleErrors.push(`Request failed: ${req.url()} (${req.failure()?.errorText})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) consoleErrors.push(`HTTP ${res.status()}: ${res.url()}`);
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(String(err));
    });

    // Inject deterministic 60.000fps virtual clock + subtle cinematic recording cursor
    await page.addInitScript(() => {
      const realPerfNow = performance.now.bind(performance);
      const realRaf = window.requestAnimationFrame.bind(window);
      const realCaf = window.cancelAnimationFrame.bind(window);
      const realSetTimeout = window.setTimeout.bind(window);
      const realClearTimeout = window.clearTimeout.bind(window);

      let virtualActive = false;
      let virtNow = 0;
      let nextRafId = 1;
      let rafQueue = new Map();
      let nextTimerId = 1;
      let timerQueue = new Map();

      performance.now = () => (virtualActive ? virtNow : realPerfNow());

      window.requestAnimationFrame = (cb) => {
        if (!virtualActive) return realRaf(cb);
        const id = nextRafId++;
        rafQueue.set(id, cb);
        return id;
      };

      window.cancelAnimationFrame = (id) => {
        if (!virtualActive) return realCaf(id);
        rafQueue.delete(id);
      };

      window.setTimeout = (fn, delay = 0, ...args) => {
        if (!virtualActive) return realSetTimeout(fn, delay, ...args);
        const id = nextTimerId++;
        timerQueue.set(id, {
          fn: typeof fn === 'function' ? () => fn(...args) : () => eval(String(fn)),
          at: virtNow + Math.max(0, Number(delay) || 0),
        });
        return id;
      };

      window.clearTimeout = (id) => {
        if (!virtualActive) return realClearTimeout(id);
        timerQueue.delete(id);
      };

      window.__startVirtualClock = () => {
        virtNow = realPerfNow();
        virtualActive = true;
      };

      window.__stepFrame = (dtMs) => {
        virtNow += dtMs;

        const due = [];
        for (const [id, item] of timerQueue.entries()) {
          if (item.at <= virtNow) due.push([id, item.fn]);
        }
        for (const [id, fn] of due) {
          timerQueue.delete(id);
          try {
            fn();
          } catch (e) {
            console.error(e);
          }
        }

        for (const anim of document.getAnimations()) {
          try {
            if (anim.playState === 'running') anim.pause();
            if (anim.playState === 'paused') {
              const cur = typeof anim.currentTime === 'number' ? anim.currentTime : 0;
              anim.currentTime = cur + dtMs;
            }
          } catch {
            // ignore non-numeric timelines
          }
        }

        const current = rafQueue;
        rafQueue = new Map();
        for (const cb of current.values()) {
          cb(virtNow);
        }
      };

      // Subtle luminous recording cursor (hidden automatically during Clean Auto-Sweep)
      window.addEventListener('DOMContentLoaded', () => {
        const cur = document.createElement('div');
        cur.id = '__rec-cursor';
        cur.style.cssText = `
          position: fixed;
          left: -100px;
          top: -100px;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          border: 1.5px solid rgba(235, 248, 255, 0.88);
          background: rgba(145, 232, 255, 0.24);
          box-shadow: 0 0 14px rgba(127, 232, 255, 0.58);
          transform: translate(-50%, -50%) scale(1);
          pointer-events: none;
          z-index: 99999;
          opacity: 1;
        `;
        document.body.appendChild(cur);
        window.__setCursorVisible = (v) => {
          cur.style.opacity = v ? '1' : '0';
        };
        window.addEventListener('pointermove', (e) => {
          cur.style.left = `${e.clientX}px`;
          cur.style.top = `${e.clientY}px`;
        }, { passive: true });
        window.addEventListener('pointerdown', () => {
          cur.style.transform = 'translate(-50%, -50%) scale(0.74)';
          cur.style.background = 'rgba(145, 232, 255, 0.58)';
        }, { passive: true });
        window.addEventListener('pointerup', () => {
          cur.style.transform = 'translate(-50%, -50%) scale(1)';
          cur.style.background = 'rgba(145, 232, 255, 0.24)';
        }, { passive: true });
      });
    });

    await page.goto(url, { waitUntil: 'networkidle' });

    await page.waitForFunction(() => {
      const status = document.getElementById('load-status');
      const btn = document.getElementById('btn-enter');
      return btn && !btn.disabled && status && getComputedStyle(status).opacity === '0';
    }, { timeout: 30000 });

    const enterBox = await page.locator('#btn-enter').boundingBox();
    const nightBox = await page.locator('#slider-night').boundingBox();
    const saveBox = await page.locator('#btn-save-4k').boundingBox();

    const targets = {
      enter: { x: enterBox.x + enterBox.width * 0.5, y: enterBox.y + enterBox.height * 0.5 },
      // .photo-dock translates -14px up into final resting position when Photo Mode opens
      nightStart: { x: nightBox.x + nightBox.width * 0.02, y: nightBox.y + nightBox.height * 0.5 - 14 },
      nightEnd: { x: nightBox.x + nightBox.width * 0.95, y: nightBox.y + nightBox.height * 0.5 - 14 },
      save: { x: saveBox.x + saveBox.width * 0.5, y: saveBox.y + saveBox.height * 0.5 - 14 },
    };

    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => window.__startVirtualClock());

    // Pipe exact 60.000fps MJPEG frames directly to FFmpeg -> crisp 1920x1080 H.264 CRF 17 strict yuv420p +faststart
    const ffmpeg = spawn('ffmpeg', [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(FPS),
      '-i', '-',
      '-vf', 'scale=in_range=full:out_range=limited,format=yuv420p',
      '-color_range', 'tv',
      '-colorspace', 'bt709',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '17',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      OUT_VIDEO,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });

    let ffmpegStderr = '';
    ffmpeg.stderr.on('data', (chunk) => {
      ffmpegStderr += chunk.toString();
    });
    const ffmpegDone = new Promise((resolve, reject) => {
      ffmpeg.on('error', reject);
      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}:\n${ffmpegStderr.slice(-800)}`));
      });
    });

    const cdp = await context.newCDPSession(page);

    const actions = new Map([
      // 0:01.18 Click "Step into the picture" -> smooth continuous 1.8s 1.00->1.12 push-in + 1.2s delayed HUD
      [Math.round(1.18 * FPS), async () => {
        await page.mouse.click(targets.enter.x, targets.enter.y);
        console.log('[record] 01.18s Clicked "Step into the picture"');
      }],
      // 0:02.64 & 0:03.02 Overlapping mirror pool ripples
      [Math.round(2.64 * FPS), async () => {
        await page.mouse.click(1070, 785);
        console.log('[record] 02.64s Mirror pool ripple 1');
      }],
      [Math.round(3.02 * FPS), async () => {
        await page.mouse.click(855, 865);
        console.log('[record] 03.02s Mirror pool ripple 2');
      }],
      // 0:03.28 - 0:04.26 Wake Specimen 3 (Coral-Spire, violet)
      [Math.round(3.28 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 03.28s Hold Specimen 3 (Coral-Spire)');
      }],
      [Math.round(4.26 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 04.26s Awakened Specimen 3 (Violet)');
      }],
      // 0:04.52 - 0:05.50 Wake Specimen 1 (Glass-Jellyfish, cyan)
      [Math.round(4.52 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 04.52s Hold Specimen 1 (Glass-Jellyfish)');
      }],
      [Math.round(5.50 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 05.50s Awakened Specimen 1 (Cyan)');
      }],
      // 0:05.80 - 0:06.78 Wake Specimen 5 (Nautilus-Anemone, coral-orange)
      [Math.round(5.80 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 05.80s Hold Specimen 5 (Nautilus-Anemone)');
      }],
      [Math.round(6.78 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 06.78s Awakened Specimen 5 (Coral-Orange)');
      }],
      // 0:07.06 - 0:08.04 Wake Specimen 4 (Hanging Dew-Orchids, emerald)
      [Math.round(7.06 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 07.06s Hold Specimen 4 (Dew-Orchids)');
      }],
      [Math.round(8.04 * FPS), async () => {
        await page.mouse.up();
        // Immediately chain-awaken remaining amber Lantern-Ferns + aqua Spore-Lotus -> 6/6 Harmonious Pulse at 0:08.0!
        await page.keyboard.press('6');
        console.log('[record] 08.04s Awakened Dew-Orchids + triggered 6/6 Chain-Awakening Finale (Amber + Aqua)');
      }],
      // 0:08.75 Fade discovery toast out cleanly before Pass Inspector starts at 0:09.2
      [Math.round(8.75 * FPS), async () => {
        await page.evaluate(() => {
          document.getElementById('discovery-toast')?.classList.remove('visible');
        });
      }],
      // 0:09.20 Clean Pass Inspector Wipe (Tab + Space -> zero dock, zero toast, lingers ~0.85s per pass)
      [Math.round(9.20 * FPS), async () => {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Space');
        await page.evaluate(() => window.__setCursorVisible(false));
        console.log('[record] 09.20s Started Clean Auto-Sweep (Hero -> Depth -> Normal -> 4K Emission)');
      }],
      // 0:12.95 Exit Pass Inspector cleanly back to Live WebGL2
      [Math.round(12.95 * FPS), async () => {
        await page.keyboard.press('Tab');
        await page.evaluate(() => window.__setCursorVisible(true));
        console.log('[record] 12.95s Returned cleanly to Live WebGL2');
      }],
      // 0:13.02 Enter Photo Mode (all top banners hidden!) starting cleanly at 0% Dusk
      [Math.round(13.02 * FPS), async () => {
        await page.keyboard.press('p');
        await page.evaluate(() => {
          const slider = document.getElementById('slider-night');
          slider.value = '0';
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        });
        console.log('[record] 13.02s Entered Photo Mode (0% Dusk, zero top banners)');
      }],
      // 0:13.39 -> 0:14.88 Live drag Dusk to Night smoothly 0% -> 95% (velvety starlit midnight!)
      [Math.round(13.39 * FPS), async () => {
        await page.mouse.down();
      }],
      [Math.round(14.88 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 14.88s Live Dusk 0% -> 95% Starlit Midnight transformation complete');
      }],
      // 0:15.24 Click Save 4K Photo
      [Math.round(15.24 * FPS), async () => {
        const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
        await page.mouse.click(targets.save.x, targets.save.y);
        await dl;
        console.log('[record] 15.24s Clicked Save 4K Photo (3840x2160 rendered)');
      }],
    ]);

    console.log(`[record] Rendering ${TOTAL_FRAMES} exact 60.000fps frames (16.00s) at ${WIDTH}x${HEIGHT}...`);
    const wallStart = performance.now();

    for (let f = 0; f < TOTAL_FRAMES; f++) {
      const sec = f / FPS;
      const p = computePointerAt(sec, targets);
      await page.mouse.move(p.x, p.y);

      const action = actions.get(f);
      if (action) {
        await action();
      }

      await page.evaluate((dt) => window.__stepFrame(dt), DT_MS);

      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 96,
      });
      await writePipe(ffmpeg.stdin, Buffer.from(shot.data, 'base64'));

      if ((f + 1) % 120 === 0 || f === TOTAL_FRAMES - 1) {
        const elapsed = ((performance.now() - wallStart) / 1000).toFixed(1);
        console.log(`[record] Progress: ${f + 1}/${TOTAL_FRAMES} frames (${((f + 1) / FPS).toFixed(1)}s video, ${elapsed}s wall)`);
      }
    }

    ffmpeg.stdin.end();
    await ffmpegDone;

    const { stdout: probeOut } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,r_frame_rate,nb_frames,codec_name,pix_fmt',
      '-show_entries', 'format=duration,size',
      '-of', 'json',
      OUT_VIDEO,
    ]);
    console.log('[record] FFprobe metadata:', probeOut.trim());

    if (consoleErrors.length > 0) {
      console.error('[record] Console errors observed:', consoleErrors);
      process.exitCode = 1;
    } else {
      console.log('[record] Zero console errors!');
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('[record] Fatal error:', err);
  process.exit(1);
});
