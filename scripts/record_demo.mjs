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
const TOTAL_FRAMES = 840; // Exact 14.00 seconds at 60.000fps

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

// Evaluate smooth human-like cursor position at any exact virtual timestamp (seconds)
function computePointerAt(sec, targets) {
  const { enter, nightStart, nightEnd, save } = targets;

  // Ordered choreography segments: [t0, t1, x0, y0, x1, y1]
  const segs = [
    // 0:00.0 - 0:00.9: rest subtly near bottom-left
    [0.00, 0.90, 520, 860, 500, 855],
    // 0:00.9 - 0:01.48: glide onto "Step into the picture"
    [0.90, 1.48, 500, 855, enter.x, enter.y],
    // 0:01.48 - 0:01.80: hold over Enter button (clicked at 1.60s)
    [1.48, 1.80, enter.x, enter.y, enter.x, enter.y],
    // 0:01.80 - 0:02.45: wide parallax sweep across left arch -> upper-right arch
    [1.80, 2.45, enter.x, enter.y, 1290, 390],
    // 0:02.45 - 0:03.00: glide down to mirror pool spot 1 (click ripple at 3.02s)
    [2.45, 3.00, 1290, 390, 1070, 780],
    [3.00, 3.12, 1070, 780, 1070, 780],
    // 0:03.12 - 0:03.52: glide to mirror pool spot 2 (click ripple at 3.55s)
    [3.12, 3.52, 1070, 780, 855, 865],
    [3.52, 3.65, 855, 865, 855, 865],
    // 0:03.65 - 0:04.10: glide onto Specimen 3 (Crystalline Coral-Spire, u=0.3952, v=0.6188)
    [3.65, 4.10, 855, 865, 758, 668],
    // 0:04.10 - 0:05.75: hold to wake Specimen 3 (1.35s hold: 4.15 -> 5.55)
    [4.10, 5.75, 758, 668, 758, 668],
    // 0:05.75 - 0:06.25: glide onto Specimen 1 (Glass-Jellyfish, u=0.2454, v=0.8410)
    [5.75, 6.25, 758, 668, 471, 908],
    // 0:06.25 - 0:07.95: hold to wake Specimen 1 (1.35s hold: 6.30 -> 7.70)
    [6.25, 7.95, 471, 908, 471, 908],
    // 0:07.95 - 0:11.20: gentle parallax breath during Live Pass Inspector Auto-Sweep
    [7.95, 9.60, 471, 908, 1060, 480],
    [9.60, 11.20, 1060, 480, 880, 520],
    // 0:11.20 - 0:11.65: Photo Mode opened at 11.25s -> glide onto Dusk-to-Night slider
    [11.20, 11.65, 880, 520, nightStart.x, nightStart.y],
    // 0:11.65 - 0:12.45: drag Dusk-to-Night smoothly to 92%
    [11.65, 12.45, nightStart.x, nightStart.y, nightEnd.x, nightEnd.y],
    // 0:12.45 - 0:12.68: move onto canvas to pan slightly for dramatic final composition
    [12.45, 12.68, nightEnd.x, nightEnd.y, 1010, 540],
    [12.68, 13.05, 1010, 540, 915, 500],
    // 0:13.05 - 0:13.35: glide onto Save 4K Photo button (clicked at 13.38s)
    [13.05, 13.35, 915, 500, save.x, save.y],
    [13.35, 14.20, save.x, save.y, save.x, save.y],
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

  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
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

    // Inject deterministic virtual clock + subtle cinematic recording cursor (active only when started)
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

        // Fire due virtual timeouts
        const due = [];
        for (const [id, item] of timerQueue.entries()) {
          if (item.at <= virtNow) {
            due.push([id, item.fn]);
          }
        }
        for (const [id, fn] of due) {
          timerQueue.delete(id);
          try {
            fn();
          } catch (e) {
            console.error(e);
          }
        }

        // Advance CSS transitions & keyframe animations in exact lockstep with virtual clock
        for (const anim of document.getAnimations()) {
          try {
            if (anim.playState === 'running') anim.pause();
            if (anim.playState === 'paused') {
              const cur = typeof anim.currentTime === 'number' ? anim.currentTime : 0;
              anim.currentTime = cur + dtMs;
            }
          } catch {
            // ignore finished/non-numeric timelines
          }
        }

        // Run one exact animation frame of the WebGL2 render loop
        const current = rafQueue;
        rafQueue = new Map();
        for (const cb of current.values()) {
          cb(virtNow);
        }
      };

      // Subtle luminous recording cursor overlay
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
        `;
        document.body.appendChild(cur);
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

    // Wait for all 4K WebP + lossless PNG plates to finish uploading to WebGL2
    await page.waitForFunction(() => {
      const status = document.getElementById('load-status');
      const btn = document.getElementById('btn-enter');
      return btn && !btn.disabled && status && getComputedStyle(status).opacity === '0';
    }, { timeout: 30000 });

    // Measure UI element target positions before switching to virtual clock
    const enterBox = await page.locator('#btn-enter').boundingBox();
    const nightBox = await page.locator('#slider-night').boundingBox();
    const saveBox = await page.locator('#btn-save-4k').boundingBox();

    const targets = {
      enter: { x: enterBox.x + enterBox.width * 0.5, y: enterBox.y + enterBox.height * 0.5 },
      // .photo-dock translates -14px up into final resting position when Photo Mode opens
      nightStart: { x: nightBox.x + nightBox.width * 0.34, y: nightBox.y + nightBox.height * 0.5 - 14 },
      nightEnd: { x: nightBox.x + nightBox.width * 0.92, y: nightBox.y + nightBox.height * 0.5 - 14 },
      save: { x: saveBox.x + saveBox.width * 0.5, y: saveBox.y + saveBox.height * 0.5 - 14 },
    };

    // Wait 1 real animation frame to ensure initial render is on screen, then lock virtual clock!
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.evaluate(() => window.__startVirtualClock());

    // Spawn FFmpeg stdin image pipe -> crisp 1920x1080 60fps H.264 CRF 17 strict yuv420p BT.709 +faststart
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

    // Discrete choreography actions keyed by exact frame index (60fps)
    const actions = new Map([
      [Math.round(1.60 * FPS), async () => {
        await page.mouse.click(targets.enter.x, targets.enter.y);
        console.log('[record] 01.60s Clicked "Step into the picture"');
      }],
      [Math.round(3.02 * FPS), async () => {
        await page.mouse.click(1070, 780);
        console.log('[record] 03.02s Water ripple 1');
      }],
      [Math.round(3.55 * FPS), async () => {
        await page.mouse.click(855, 865);
        console.log('[record] 03.55s Water ripple 2');
      }],
      [Math.round(4.15 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 04.15s Hold Specimen 3 (Coral-Spire)');
      }],
      [Math.round(5.58 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 05.58s Awakened Specimen 3');
      }],
      [Math.round(6.30 * FPS), async () => {
        await page.mouse.down();
        console.log('[record] 06.30s Hold Specimen 1 (Glass-Jellyfish)');
      }],
      [Math.round(7.73 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 07.73s Awakened Specimen 1');
      }],
      [Math.round(8.00 * FPS), async () => {
        await page.keyboard.press('Tab');
        await page.keyboard.press('Space');
        console.log('[record] 08.00s Pass Inspector Auto-Sweep started');
      }],
      [Math.round(11.20 * FPS), async () => {
        await page.keyboard.press('Tab');
        console.log('[record] 11.20s Pass Inspector closed -> Live WebGL2');
      }],
      [Math.round(11.25 * FPS), async () => {
        await page.keyboard.press('p');
        console.log('[record] 11.25s Entered 4K Photo Mode');
      }],
      [Math.round(11.66 * FPS), async () => {
        await page.mouse.down();
      }],
      [Math.round(12.46 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 12.46s Dusk to Night dragged to 92%');
      }],
      [Math.round(12.69 * FPS), async () => {
        await page.mouse.down();
      }],
      [Math.round(13.06 * FPS), async () => {
        await page.mouse.up();
        console.log('[record] 13.06s Final Photo Mode pan framed');
      }],
      [Math.round(13.38 * FPS), async () => {
        const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
        await page.mouse.click(targets.save.x, targets.save.y);
        await dl;
        console.log('[record] 13.38s Clicked Save 4K Photo (3840x2160 rendered)');
      }],
    ]);

    console.log(`[record] Rendering ${TOTAL_FRAMES} exact 60.000fps frames (14.00s) at ${WIDTH}x${HEIGHT}...`);
    const wallStart = performance.now();

    for (let f = 0; f < TOTAL_FRAMES; f++) {
      const sec = f / FPS;
      const p = computePointerAt(sec, targets);
      await page.mouse.move(p.x, p.y);

      const action = actions.get(f);
      if (action) {
        await action();
      }

      // Step virtual clock + CSS animations + WebGL2 by exact 16.6667ms
      await page.evaluate((dt) => window.__stepFrame(dt), DT_MS);

      // Capture full-res 1920x1080 JPEG frame via CDP (zero disk I/O, piped straight to FFmpeg)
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
