import {
  NocturneRenderer,
  PASS_MODES,
  getViewTransform,
  sceneUVToScreenNorm,
  screenNormToBaseUV,
} from './shader.js';
import { NocturneAudio } from './audio.js';

const SCAN_DURATION = 0.95; // crisp tactile hold duration (Left Mouse or E)
const RETICLE_CIRCUMFERENCE = 2 * Math.PI * 44;

// Choreographed Auto-Sweep plan: 4K Hero -> Depth Map -> Normal Map -> 4K Emission -> returns cleanly to Live WebGL2
const SWEEP_PLAN = [
  { pass: 1, dur: 0.46 }, // 4K Hero Plate intro wipe
  { pass: 2, dur: 1.08 }, // Depth Map (~0.85s readable linger)
  { pass: 3, dur: 1.08 }, // Normal Map (~0.85s readable linger)
  { pass: 5, dur: 1.10 }, // 4K Emission (~0.85s readable linger)
];

const LOCATION_WHISPERS = [
  'Resting in the lower-left shallows',
  'Coiled along the upper-left mossy arch',
  'Rising from the center-left tidal pool',
  'Draping from the upper-right stone arch',
  'Nestled among the lower-right wet rocks',
  'Drifting in the far center cave mist',
];

const SILHOUETTE_SVG = `
  <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.3">
    <circle cx="32" cy="32" r="22" stroke-dasharray="3 4"/>
    <path d="M32 14 C38 24, 38 40, 32 50 C26 40, 26 24, 32 14 Z"/>
    <path d="M18 32 C26 26, 38 26, 46 32 C38 38, 26 38, 18 32 Z"/>
    <circle cx="32" cy="32" r="3" fill="currentColor"/>
  </svg>
`;

const dom = {
  body: document.body,
  canvas: document.getElementById('gl-canvas'),
  titleScreen: document.getElementById('title-screen'),
  btnEnter: document.getElementById('btn-enter'),
  loadStatus: document.getElementById('load-status'),

  hudBrand: document.getElementById('hud-brand'),
  hudPips: document.getElementById('hud-pips'),
  hudCount: document.getElementById('hud-count'),
  hudHint: document.getElementById('hud-hint'),
  btnSense: document.getElementById('btn-sense'),
  btnJournal: document.getElementById('btn-journal'),
  btnPasses: document.getElementById('btn-passes'),
  btnPhoto: document.getElementById('btn-photo'),
  btnMute: document.getElementById('btn-mute'),
  muteLabel: document.getElementById('mute-label'),

  scanReticle: document.getElementById('scan-reticle'),
  reticleProgress: document.getElementById('reticle-progress'),
  reticleLabel: document.getElementById('reticle-label'),
  senseLayer: document.getElementById('sense-layer'),

  toast: document.getElementById('discovery-toast'),
  toastImg: document.getElementById('toast-img'),
  toastMeta: document.getElementById('toast-meta'),
  toastName: document.getElementById('toast-name'),
  toastLatin: document.getElementById('toast-latin'),
  toastNote: document.getElementById('toast-note'),

  journalOverlay: document.getElementById('journal-overlay'),
  journalSub: document.getElementById('journal-sub'),
  journalGrid: document.getElementById('journal-grid'),
  btnCloseJournal: document.getElementById('btn-close-journal'),

  passInspector: document.getElementById('pass-inspector'),
  passCornerText: document.getElementById('pass-corner-text'),
  splitLine: document.getElementById('split-line'),
  splitRightTag: document.getElementById('split-right-tag'),
  passDock: document.getElementById('pass-dock'),

  sliderLens: document.getElementById('slider-lens'),
  sliderNight: document.getElementById('slider-night'),
  sliderExposure: document.getElementById('slider-exposure'),
  valLens: document.getElementById('val-lens'),
  valNight: document.getElementById('val-night'),
  valExposure: document.getElementById('val-exposure'),
  btnSave4k: document.getElementById('btn-save-4k'),
  btnExitPhoto: document.getElementById('btn-exit-photo'),

  shutterFlash: document.getElementById('shutter-flash'),
  statusPill: document.getElementById('status-pill'),
};

dom.reticleProgress.style.strokeDasharray = `${RETICLE_CIRCUMFERENCE}`;
dom.reticleProgress.style.strokeDashoffset = `${RETICLE_CIRCUMFERENCE}`;

const renderer = new NocturneRenderer(dom.canvas);
const audio = new NocturneAudio();

const state = {
  mode: 'title', // 'title' | 'entering' | 'explore' | 'journal' | 'photo'
  assetsReady: false,
  pendingEnter: false,
  specimens: [],
  specimenDepths: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],

  time: 0,
  introProgress: 0,
  enterElapsed: 0,

  // Camera & parallax
  zoom: 1.00,
  panX: 0,
  panY: 0,
  exploreElapsed: 0,
  photoPanX: 0,
  photoPanY: 0,
  draggingPhotoPan: false,
  dragPanLastX: 0,
  dragPanLastY: 0,

  pointerNormX: 0.5,
  pointerNormY: 0.5,
  parallaxX: 0,
  parallaxY: 0,
  pointerSceneU: 0.5,
  pointerSceneV: 0.5,

  // Specimen wake & dusk-to-night progression
  woken: [false, false, false, false, false, false],
  wake: [0, 0, 0, 0, 0, 0],
  night: 0,
  exposure: 0,
  symphony: 0,
  harmonyPulse: 0,

  // Scan interaction
  hoveredIdx: -1,
  scanIndex: -1,
  scanProgress: 0,
  pointerDown: false,
  keyEDown: false,
  isScanningAudio: false,

  // Expanding 3D normal-mapped awakening shockwave
  waveProgress: -1,
  waveOriginU: 0.5,
  waveOriginV: 0.5,
  waveDepth: 0.5,
  waveColor: [0.5, 0.9, 1.0],

  // Multi-ring interactive water ripples (ring buffer of 6)
  ripples: Array.from({ length: 6 }, () => ({ u: 0.5, v: 0.75, age: -1, strength: 0 })),
  rippleCursor: 0,

  // Sense diamonds
  senseRemaining: 0,
  senseNodes: [],

  // Pass Inspector
  inspectActive: false,
  inspectPass: 2, // Default directly to Depth Map when toggled for dramatic VFX reveal
  lastNonLivePass: 2,
  splitX: 0.5,
  autoSweep: false,
  autoSweepElapsed: 0,
  autoSweepSeqIdx: 0,
  draggingSplit: false,

  // Photo Mode overrides
  photoLensMm: 35,
  photoNightOverride: 0,
  photoExposure: 0,
  saving4k: false,
};

let toastTimer = null;
let statusTimer = null;
let passButtons = [];
let autoSweepBtn = null;

function rgbCss(c, alpha = 1) {
  const r = Math.round(c[0] * 255);
  const g = Math.round(c[1] * 255);
  const b = Math.round(c[2] * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function showStatusPill(message, durationMs = 2800, { isPhotoToast = false } = {}) {
  dom.statusPill.textContent = message;
  dom.statusPill.classList.toggle('photo-toast', isPhotoToast);
  dom.statusPill.classList.add('visible');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    dom.statusPill.classList.remove('visible', 'photo-toast');
  }, durationMs);
}

function hideStatusPill() {
  clearTimeout(statusTimer);
  dom.statusPill.classList.remove('visible', 'photo-toast');
}

function setBodyMode(mode) {
  state.mode = mode;
  dom.body.classList.remove('mode-title', 'mode-entering', 'mode-explore', 'mode-journal', 'mode-photo');
  dom.body.classList.add(`mode-${mode}`);
}

function getWokenCount() {
  return state.woken.filter(Boolean).length;
}

function spawnWaterRipple(u, v, strength = 1.0) {
  const slot = state.ripples[state.rippleCursor];
  slot.u = u;
  slot.v = v;
  slot.age = 0;
  slot.strength = strength;
  state.rippleCursor = (state.rippleCursor + 1) % state.ripples.length;
}

function buildHudPips() {
  dom.hudPips.innerHTML = '';
  state.specimens.forEach((sp, idx) => {
    const pip = document.createElement('span');
    pip.className = 'hud-pip';
    pip.dataset.idx = String(idx);
    pip.title = sp.name;
    dom.hudPips.appendChild(pip);
  });
  updateHudProgress();
}

function updateHudProgress() {
  const count = getWokenCount();
  dom.hudCount.textContent = `${count} / ${state.specimens.length}`;
  const pips = dom.hudPips.querySelectorAll('.hud-pip');
  pips.forEach((pip, idx) => {
    const awake = state.woken[idx];
    pip.classList.toggle('awake', awake);
    if (awake) {
      const c = state.specimens[idx].color;
      pip.style.background = rgbCss(c, 0.95);
      pip.style.boxShadow = `0 0 10px ${rgbCss(c, 0.85)}`;
    } else {
      pip.style.background = '';
      pip.style.boxShadow = '';
    }
  });
}

function buildSenseDiamonds() {
  dom.senseLayer.innerHTML = '';
  state.senseNodes = state.specimens.map(() => {
    const el = document.createElement('div');
    el.className = 'sense-diamond';
    dom.senseLayer.appendChild(el);
    return el;
  });
}

function triggerSense() {
  if (state.mode !== 'explore') return;
  const remaining = state.woken.filter((w) => !w).length;
  if (remaining === 0) {
    showStatusPill('All 6 specimens are awake — press P to photograph the night.');
    return;
  }
  audio.playSensePing();
  state.senseRemaining = 3.8;
  dom.btnSense.classList.add('active');
}

function renderJournal() {
  const count = getWokenCount();
  dom.journalSub.textContent =
    count === 6
      ? 'All 6 bioluminescent specimens awakened · Nocturne complete'
      : `${count} of ${state.specimens.length} tidepool specimens awakened`;

  dom.journalGrid.innerHTML = '';
  state.specimens.forEach((sp, idx) => {
    const unlocked = state.woken[idx];
    const card = document.createElement('article');
    card.className = `journal-card ${unlocked ? 'unlocked' : 'locked'}`;

    const accent = rgbCss(sp.color, 0.92);
    const numStr = String(sp.id).padStart(2, '0');

    if (unlocked) {
      card.innerHTML = `
        <div class="journal-card-media">
          <img src="${sp.card}" alt="${sp.name}" loading="lazy" />
          <span class="journal-num-badge">${numStr}</span>
        </div>
        <div class="journal-card-body">
          <div class="journal-card-name">
            <span class="journal-color-dot" style="background:${accent};box-shadow:0 0 10px ${accent};"></span>
            <span>${sp.name}</span>
          </div>
          <div class="journal-card-latin">${sp.latinName}</div>
          <p class="journal-card-note">${sp.note}</p>
        </div>
      `;
    } else {
      card.innerHTML = `
        <div class="journal-card-media">
          <div class="journal-silhouette">${SILHOUETTE_SVG}</div>
          <span class="journal-num-badge">${numStr}</span>
        </div>
        <div class="journal-card-body">
          <div class="journal-card-name">Dormant Specimen</div>
          <div class="journal-card-latin">Unrecorded</div>
          <p class="journal-card-note">${LOCATION_WHISPERS[idx] || 'Hidden somewhere in the tidepool grotto.'}</p>
        </div>
      `;
    }

    dom.journalGrid.appendChild(card);
  });
}

function openJournal() {
  if (state.mode === 'title' || state.mode === 'entering') return;
  if (state.mode === 'photo') exitPhotoMode();
  cancelScan();
  renderJournal();
  setBodyMode('journal');
  dom.journalOverlay.classList.add('open');
  dom.btnJournal.classList.add('active');
}

function closeJournal() {
  if (state.mode !== 'journal') return;
  dom.journalOverlay.classList.remove('open');
  dom.btnJournal.classList.remove('active');
  setBodyMode('explore');
}

function showDiscoveryToast(specimen, count) {
  const accent = rgbCss(specimen.color, 0.95);
  dom.toastImg.src = specimen.card;
  dom.toastImg.alt = specimen.name;
  dom.toastImg.style.borderColor = rgbCss(specimen.color, 0.55);
  dom.toastMeta.textContent = `SPECIMEN ${String(specimen.id).padStart(2, '0')} / 06 · AWAKENED`;
  dom.toastMeta.style.color = accent;
  dom.toastName.textContent = specimen.name;
  dom.toastLatin.textContent = specimen.latinName;
  dom.toastNote.textContent = specimen.note;
  dom.toast.style.borderColor = rgbCss(specimen.color, 0.35);

  dom.toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dom.toast.classList.remove('visible');
  }, 4200);

  if (count === 6) {
    triggerChainFinale();
  }
}

function triggerChainFinale() {
  state.harmonyPulse = 0.001;
  // Staggered concentric harmonic pool ripples across the dark mirror water
  setTimeout(() => spawnWaterRipple(0.32, 0.78, 1.0), 120);
  setTimeout(() => spawnWaterRipple(0.50, 0.70, 0.95), 420);
  setTimeout(() => spawnWaterRipple(0.68, 0.76, 0.90), 740);
  setTimeout(() => {
    if (state.mode === 'explore' && !state.inspectActive) {
      showStatusPill('Nocturne Complete — 6 / 6 Harmonious Pulse · Press P for 4K Photo Mode', 3600);
    }
  }, 1100);
}

function awakenAllHarmoniously() {
  if (state.mode !== 'explore' || !state.assetsReady) return;
  cancelScan();
  const remaining = [];
  for (let i = 0; i < state.specimens.length; i++) {
    if (!state.woken[i]) remaining.push(i);
  }
  if (remaining.length === 0) {
    // Already 6/6: replay the harmonious pulse across all 6 colors!
    audio.playWakeChord(5, 6);
    triggerChainFinale();
    return;
  }

  dom.hudHint.classList.add('hidden');
  remaining.forEach((idx, step) => {
    setTimeout(() => {
      const sp = state.specimens[idx];
      state.woken[idx] = true;
      state.waveProgress = 0.0;
      state.waveOriginU = sp.u;
      state.waveOriginV = sp.v;
      state.waveDepth = state.specimenDepths[idx];
      state.waveColor = [...sp.color];
      spawnWaterRipple(sp.u, Math.max(0.60, Math.min(0.92, sp.v)), 0.95);
      const count = getWokenCount();
      audio.playWakeChord(idx, count);
      updateHudProgress();
      if (step === remaining.length - 1) {
        triggerChainFinale();
      }
    }, step * 110);
  });
}

/* --------------------------------------------------
   Live Pass Inspector (with Choreographed Auto-Sweep)
-------------------------------------------------- */
function buildPassDock() {
  dom.passDock.innerHTML = '';
  passButtons = [];

  PASS_MODES.forEach((mode) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pass-btn';
    btn.textContent = mode.label;
    btn.dataset.passId = String(mode.id);
    btn.addEventListener('click', () => {
      state.autoSweep = false;
      setInspectPass(mode.id);
    });
    dom.passDock.appendChild(btn);
    passButtons.push(btn);
  });

  const sep = document.createElement('span');
  sep.className = 'pass-dock-sep';
  dom.passDock.appendChild(sep);

  autoSweepBtn = document.createElement('button');
  autoSweepBtn.type = 'button';
  autoSweepBtn.className = 'pass-btn';
  autoSweepBtn.title = 'Choreographed pass sweep (Space)';
  autoSweepBtn.textContent = 'Auto-Sweep';
  autoSweepBtn.addEventListener('click', toggleAutoSweep);
  dom.passDock.appendChild(autoSweepBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pass-btn';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => setInspectActive(false));
  dom.passDock.appendChild(closeBtn);
}

function toggleAutoSweep() {
  state.autoSweep = !state.autoSweep;
  if (state.autoSweep) {
    state.autoSweepElapsed = 0;
    state.autoSweepSeqIdx = 0;
    state.inspectPass = SWEEP_PLAN[0].pass;
    state.lastNonLivePass = state.inspectPass;
    state.splitX = 0.98;
  }
  updatePassInspectorUI();
}

function setInspectActive(active) {
  if (state.mode !== 'explore') return;
  state.inspectActive = active;
  if (active) {
    cancelScan();
    dom.toast.classList.remove('visible');
    hideStatusPill();
    if (state.inspectPass === 0) {
      state.inspectPass = state.lastNonLivePass || 2;
    }
  } else {
    state.autoSweep = false;
    state.draggingSplit = false;
    dom.body.classList.remove('is-dragging-split');
  }
  updatePassInspectorUI();
}

function setInspectPass(passId) {
  state.inspectPass = passId;
  if (passId > 0) {
    state.lastNonLivePass = passId;
  } else {
    state.autoSweep = false;
  }
  updatePassInspectorUI();
}

function updatePassInspectorUI() {
  const mode = PASS_MODES[state.inspectPass] || PASS_MODES[0];
  const cleanSweep = state.inspectActive && state.autoSweep;
  dom.passInspector.classList.toggle('active', state.inspectActive);
  dom.passInspector.classList.toggle('is-auto-sweep', cleanSweep);
  dom.body.classList.toggle('is-auto-sweep-global', cleanSweep);
  dom.btnPasses.classList.toggle('active', state.inspectActive);

  if (state.inspectPass === 0) {
    dom.passCornerText.textContent = `PASS · ${mode.badge}`;
    dom.splitLine.classList.add('hidden');
  } else {
    dom.passCornerText.textContent = `LIVE WEBGL2  |  ${mode.badge}`;
    dom.splitRightTag.textContent = mode.label;
    dom.splitLine.classList.remove('hidden');
  }

  dom.splitLine.style.left = `${(state.splitX * 100).toFixed(2)}%`;
  dom.splitLine.setAttribute('aria-valuenow', String(Math.round(state.splitX * 100)));

  passButtons.forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.passId) === state.inspectPass);
  });
  if (autoSweepBtn) {
    autoSweepBtn.classList.toggle('active', state.autoSweep);
  }
}

/* --------------------------------------------------
   4K Photo Mode (with Drag-to-Pan Reframing)
-------------------------------------------------- */
function lensMmToZoom(mm) {
  const t = (mm - 24) / (70 - 24);
  return 1.02 + t * 0.68;
}

function clampPhotoPan() {
  const zoom = lensMmToZoom(state.photoLensMm);
  const maxPan = Math.max(0, (1 - 1 / zoom) * 0.44);
  state.photoPanX = Math.max(-maxPan, Math.min(maxPan, state.photoPanX));
  state.photoPanY = Math.max(-maxPan, Math.min(maxPan, state.photoPanY));
}

function enterPhotoMode() {
  if (state.mode === 'title' || state.mode === 'entering') return;
  if (state.mode === 'journal') closeJournal();
  if (state.inspectActive) setInspectActive(false);
  cancelScan();
  dom.toast.classList.remove('visible');
  hideStatusPill();
  dom.body.classList.remove('photo-ui-hidden');

  state.photoLensMm = 35;
  state.photoNightOverride = state.night;
  state.photoExposure = 0;
  state.photoPanX = 0;
  state.photoPanY = 0;

  dom.sliderLens.value = String(state.photoLensMm);
  dom.sliderNight.value = String(Math.round(state.photoNightOverride * 100));
  dom.sliderExposure.value = String(state.photoExposure);
  updatePhotoReadouts();

  setBodyMode('photo');
}

function exitPhotoMode() {
  if (state.mode !== 'photo') return;
  state.draggingPhotoPan = false;
  dom.body.classList.remove('photo-ui-hidden');
  setBodyMode('explore');
}

function updatePhotoReadouts() {
  dom.valLens.textContent = `${state.photoLensMm}mm`;
  dom.valNight.textContent = `${Math.round(state.photoNightOverride * 100)}%`;
  const ev = state.photoExposure;
  dom.valExposure.textContent = `${ev >= 0 ? '+' : ''}${ev.toFixed(2)} EV`;
}

async function save4KPhoto() {
  if (state.saving4k) return;
  state.saving4k = true;
  dom.btnSave4k.disabled = true;
  dom.btnSave4k.textContent = 'Rendering 4K…';

  audio.playShutter();
  dom.shutterFlash.classList.add('flash');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      dom.shutterFlash.classList.remove('flash');
    });
  });

  try {
    const blob = await renderer.capture4KBlob(state, 3840, 2160);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nocturne-4k.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showStatusPill('Saved nocturne-4k.png · 3840×2160', 3400, { isPhotoToast: true });
  } catch (err) {
    console.error('4K export error:', err);
    showStatusPill('Unable to export 4K image in this browser.', 3500, { isPhotoToast: true });
  } finally {
    state.saving4k = false;
    dom.btnSave4k.disabled = false;
    dom.btnSave4k.textContent = 'Save 4K Photo';
  }
}

/* --------------------------------------------------
   Scan & Specimen Interaction
-------------------------------------------------- */
function cancelScan() {
  state.scanIndex = -1;
  state.scanProgress = 0;
  if (state.isScanningAudio) {
    audio.stopScan();
    state.isScanningAudio = false;
  }
  dom.scanReticle.classList.remove('scanning');
}

function completeWake(idx) {
  const sp = state.specimens[idx];
  state.woken[idx] = true;
  state.scanIndex = -1;
  state.scanProgress = 0;
  state.isScanningAudio = false;
  dom.scanReticle.classList.remove('scanning', 'visible');

  // Launch 3D normal-mapped light shockwave across wet basalt & tidepool!
  state.waveProgress = 0.0;
  state.waveOriginU = sp.u;
  state.waveOriginV = sp.v;
  state.waveDepth = state.specimenDepths[idx];
  state.waveColor = [...sp.color];

  // Drop a sympathetic water ripple in the pool below or at the specimen
  spawnWaterRipple(sp.u, Math.max(0.60, Math.min(0.92, sp.v)), 1.15);

  const count = getWokenCount();
  audio.playWakeChord(idx, count);
  updateHudProgress();
  showDiscoveryToast(sp, count);

  dom.hudHint.classList.add('hidden');
}

function findTargetSpecimen(allowWideForE = false) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const transform = getViewTransform(vw, vh, state.zoom, state.panX, state.panY);
  const px = state.pointerNormX * vw;
  const py = state.pointerNormY * vh;

  let bestIdx = -1;
  let bestDist = Infinity;
  let bestProj = null;

  for (let i = 0; i < state.specimens.length; i++) {
    if (state.woken[i]) continue;
    const sp = state.specimens[i];
    const proj = sceneUVToScreenNorm(
      sp.u,
      sp.v,
      state.specimenDepths[i],
      state.parallaxX,
      state.parallaxY,
      transform
    );
    const sx = proj.nx * vw;
    const sy = proj.ny * vh;
    const dist = Math.hypot(px - sx, py - sy);
    const lockRadius = Math.max(66, sp.radius * vw * 1.12);
    const maxRadius = allowWideForE ? Math.max(lockRadius, 240) : lockRadius;

    if (dist <= maxRadius && dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      bestProj = { sx, sy };
    }
  }

  return { idx: bestIdx, proj: bestProj };
}

/* --------------------------------------------------
   Enter Experience Transition
-------------------------------------------------- */
function beginEnterTransition() {
  audio.unlock();
  if (!state.assetsReady) {
    state.pendingEnter = true;
    dom.btnEnter.disabled = true;
    dom.btnEnter.querySelector('span').textContent = 'Preparing grotto…';
    return;
  }
  if (state.mode !== 'title') return;

  dom.titleScreen.classList.add('hidden');
  state.enterElapsed = 0;
  setBodyMode('entering');
  // Subtle welcoming tidepool ripple as you step into the grotto
  setTimeout(() => spawnWaterRipple(0.45, 0.78, 0.65), 650);
}

/* --------------------------------------------------
   Event Listeners
-------------------------------------------------- */
dom.btnEnter.addEventListener('click', beginEnterTransition);
dom.btnSense.addEventListener('click', triggerSense);
dom.btnJournal.addEventListener('click', () => {
  if (state.mode === 'journal') closeJournal();
  else openJournal();
});
dom.hudBrand.addEventListener('click', openJournal);
dom.hudBrand.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    openJournal();
  }
});
dom.btnCloseJournal.addEventListener('click', closeJournal);
dom.journalOverlay.addEventListener('click', (e) => {
  if (e.target === dom.journalOverlay) closeJournal();
});
dom.toast.addEventListener('click', openJournal);

dom.btnPasses.addEventListener('click', () => setInspectActive(!state.inspectActive));
dom.btnPhoto.addEventListener('click', () => {
  if (state.mode === 'photo') exitPhotoMode();
  else enterPhotoMode();
});
dom.btnExitPhoto.addEventListener('click', exitPhotoMode);
dom.btnSave4k.addEventListener('click', save4KPhoto);

dom.btnMute.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  dom.muteLabel.textContent = muted ? 'Muted' : 'Sound';
  dom.btnMute.classList.toggle('active', muted);
});

dom.sliderLens.addEventListener('input', () => {
  state.photoLensMm = Number(dom.sliderLens.value);
  clampPhotoPan();
  updatePhotoReadouts();
});
dom.sliderNight.addEventListener('input', () => {
  state.photoNightOverride = Number(dom.sliderNight.value) / 100;
  updatePhotoReadouts();
});
dom.sliderExposure.addEventListener('input', () => {
  state.photoExposure = Number(dom.sliderExposure.value);
  updatePhotoReadouts();
});

// Pointer tracking, parallax, split-drag, and Photo Mode reframing
window.addEventListener('pointermove', (e) => {
  state.pointerNormX = Math.max(0, Math.min(1, e.clientX / Math.max(1, window.innerWidth)));
  state.pointerNormY = Math.max(0, Math.min(1, e.clientY / Math.max(1, window.innerHeight)));

  if (state.draggingSplit) {
    state.autoSweep = false;
    state.splitX = Math.max(0.01, Math.min(0.99, state.pointerNormX));
    updatePassInspectorUI();
  } else if (state.draggingPhotoPan && state.mode === 'photo') {
    const dx = (e.clientX - state.dragPanLastX) / Math.max(1, window.innerWidth);
    const dy = (e.clientY - state.dragPanLastY) / Math.max(1, window.innerHeight);
    state.dragPanLastX = e.clientX;
    state.dragPanLastY = e.clientY;
    state.photoPanX -= dx * 0.65;
    state.photoPanY -= dy * 0.65;
    clampPhotoPan();
  }
});

dom.splitLine.addEventListener('pointerdown', (e) => {
  if (!state.inspectActive || state.inspectPass === 0) return;
  e.preventDefault();
  e.stopPropagation();
  state.draggingSplit = true;
  state.autoSweep = false;
  dom.body.classList.add('is-dragging-split');
  dom.splitLine.setPointerCapture(e.pointerId);
});

window.addEventListener('pointerup', () => {
  state.pointerDown = false;
  state.draggingPhotoPan = false;
  if (state.draggingSplit) {
    state.draggingSplit = false;
    dom.body.classList.remove('is-dragging-split');
  }
});

dom.canvas.addEventListener('dblclick', () => {
  if (state.mode === 'photo') {
    state.photoPanX = 0;
    state.photoPanY = 0;
  }
});

dom.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;

  if (state.mode === 'photo') {
    state.draggingPhotoPan = true;
    state.dragPanLastX = e.clientX;
    state.dragPanLastY = e.clientY;
    return;
  }

  if (state.mode !== 'explore') return;

  if (state.inspectActive && state.inspectPass > 0) {
    state.draggingSplit = true;
    state.autoSweep = false;
    state.splitX = Math.max(0.01, Math.min(0.99, e.clientX / Math.max(1, window.innerWidth)));
    dom.body.classList.add('is-dragging-split');
    updatePassInspectorUI();
    return;
  }

  // If clicking directly on the mirror tidal pool (not hovering a dormant specimen), drop an interactive ripple!
  const hit = findTargetSpecimen(false);
  if (hit.idx < 0 && renderer.isWaterAt(state.pointerSceneU, state.pointerSceneV)) {
    spawnWaterRipple(state.pointerSceneU, state.pointerSceneV, 0.95);
    audio.playWaterDrop(state.pointerNormX, 0.85);
  }

  state.pointerDown = true;
});

// Keyboard controls
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
    if (e.key === 'Escape' && state.mode === 'photo') {
      exitPhotoMode();
    }
    return;
  }

  const key = e.key.toLowerCase();

  if (key === 'tab') {
    e.preventDefault();
    if (state.mode === 'explore') {
      setInspectActive(!state.inspectActive);
    }
    return;
  }

  if (key === 'escape') {
    if (state.mode === 'journal') closeJournal();
    else if (state.mode === 'photo') exitPhotoMode();
    else if (state.inspectActive) setInspectActive(false);
    return;
  }

  if (key === 'm') {
    if (state.mode !== 'title') {
      audio.unlock();
      const muted = audio.toggleMute();
      dom.muteLabel.textContent = muted ? 'Muted' : 'Sound';
      dom.btnMute.classList.toggle('active', muted);
    }
    return;
  }

  if (state.mode === 'title') {
    if (key === 'enter' || key === ' ') {
      e.preventDefault();
      beginEnterTransition();
    }
    return;
  }

  // Space inside Pass Inspector triggers the choreographed Showcase Sweep!
  if (key === ' ' && state.inspectActive && state.mode === 'explore') {
    e.preventDefault();
    toggleAutoSweep();
    return;
  }

  if (key === 'f' && state.mode === 'explore') {
    triggerSense();
    return;
  }

  if (key === 'j') {
    if (state.mode === 'journal') closeJournal();
    else if (state.mode === 'explore' || state.mode === 'photo') openJournal();
    return;
  }

  if (key === 'p') {
    if (state.mode === 'photo') exitPhotoMode();
    else if (state.mode === 'explore' || state.mode === 'journal') enterPhotoMode();
    return;
  }

  // Toggle clean borderless Photo Mode UI on 'H'
  if (key === 'h' && state.mode === 'photo') {
    dom.body.classList.toggle('photo-ui-hidden');
    return;
  }

  if (key === 'e' && state.mode === 'explore' && !state.inspectActive) {
    state.keyEDown = true;
    return;
  }

  // Pressing '6' in explore mode triggers the 6/6 Chain-Awakening Harmonious Pulse!
  if (key === '6' && state.mode === 'explore' && !state.inspectActive) {
    awakenAllHarmoniously();
    return;
  }

  if (state.inspectActive && state.mode === 'explore') {
    if (key >= '1' && key <= '7') {
      state.autoSweep = false;
      setInspectPass(Number(key) - 1);
    } else if (e.key === 'ArrowRight') {
      state.autoSweep = false;
      setInspectPass((state.inspectPass + 1) % PASS_MODES.length);
    } else if (e.key === 'ArrowLeft') {
      state.autoSweep = false;
      setInspectPass((state.inspectPass - 1 + PASS_MODES.length) % PASS_MODES.length);
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key.toLowerCase() === 'e') {
    state.keyEDown = false;
  }
});

window.addEventListener('resize', () => {
  renderer.resize(window.innerWidth, window.innerHeight);
});

/* --------------------------------------------------
   Main 60fps Animation Loop
-------------------------------------------------- */
let lastTs = performance.now();

function tick(now) {
  requestAnimationFrame(tick);

  const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;
  state.time += dt;

  // 1. Smooth Continuous 1.8s "Step into the picture" Push-In (1.00 -> 1.12, zero bounce-back!) + 1.2s Delayed HUD
  let targetZoom = 1.12;
  let targetPanX = 0;
  let targetPanY = 0;
  let introParallaxX = 0;
  let introParallaxY = 0;

  if (state.mode === 'entering') {
    state.enterElapsed += dt;
    const t = Math.min(1, state.enterElapsed / 1.8);
    // Monotonic cubic ease-out: strictly smooth continuous forward glide with zero bounce-back
    const eased = 1 - Math.pow(1 - t, 3);
    state.introProgress = eased;

    state.zoom = 1.00 + eased * 0.12; // smooth 1.00 -> 1.12
    state.panX = 0;
    state.panY = (1 - eased) * -0.012;

    // Gentle continuous 2.5D depth separation sweep that blends seamlessly into live mouse parallax
    const sepBell = Math.sin(t * Math.PI);
    introParallaxX = sepBell * 0.036;
    introParallaxY = -sepBell * 0.018;

    // Delay fading in top HUD pills until 1.2s after clicking "Step into the picture"
    if (state.enterElapsed >= 1.2) {
      dom.body.classList.add('hud-visible');
    }

    if (t >= 1) {
      state.introProgress = 1;
      state.zoom = 1.12;
      state.panX = 0;
      state.panY = 0;
      state.exploreElapsed = 0;
      dom.body.classList.add('hud-visible');
      setBodyMode('explore');
    }
  } else if (state.mode === 'title') {
    state.introProgress = 0;
    dom.body.classList.remove('hud-visible');
    dom.hudHint.classList.add('hidden');
    state.zoom = 1.00;
    state.panX = 0;
    state.panY = -0.012;
  } else if (state.mode === 'photo') {
    targetZoom = lensMmToZoom(state.photoLensMm);
    targetPanX = state.photoPanX;
    targetPanY = state.photoPanY;
    const camLerp = 1 - Math.exp(-dt * 8);
    state.zoom += (targetZoom - state.zoom) * camLerp;
    state.panX += (targetPanX - state.panX) * camLerp;
    state.panY += (targetPanY - state.panY) * camLerp;
  } else {
    // Keep bottom hint bar hidden during opening sweep; gently show only after 4.0s of idle explore with 0 wakes
    if (state.mode === 'explore') {
      state.exploreElapsed += dt;
      if (state.exploreElapsed >= 4.0 && getWokenCount() === 0 && !state.inspectActive) {
        dom.hudHint.classList.remove('hidden');
      }
    }
    if (state.scanIndex >= 0 && state.scanProgress > 0.01 && state.specimens[state.scanIndex]) {
      const sp = state.specimens[state.scanIndex];
      const lean = state.scanProgress * state.scanProgress;
      targetZoom = 1.12 + lean * 0.04;
      targetPanX = (sp.u - 0.5) * lean * 0.028;
      targetPanY = (sp.v - 0.5) * lean * 0.022;
    }
    const camLerp = 1 - Math.exp(-dt * 5.8);
    state.zoom += (targetZoom - state.zoom) * camLerp;
    state.panX += (targetPanX - state.panX) * camLerp;
    state.panY += (targetPanY - state.panY) * camLerp;
  }

  // 2. Smooth Damped Mouse/Pointer 2.5D Parallax
  let targetPx = 0;
  let targetPy = 0;
  if (state.mode === 'title') {
    targetPx = Math.sin(state.time * 0.28) * 0.012;
    targetPy = Math.cos(state.time * 0.22) * 0.008;
  } else if (state.mode === 'entering') {
    targetPx = introParallaxX + (state.pointerNormX - 0.5) * 0.028 * state.introProgress;
    targetPy = introParallaxY + (state.pointerNormY - 0.5) * 0.020 * state.introProgress;
  } else {
    const strength = state.mode === 'photo' ? 0.046 : 0.062;
    targetPx = (state.pointerNormX - 0.5) * strength;
    targetPy = (state.pointerNormY - 0.5) * (strength * 0.74);
  }

  const damp = 1 - Math.exp(-dt * 5.2);
  state.parallaxX += (targetPx - state.parallaxX) * damp;
  state.parallaxY += (targetPy - state.parallaxY) * damp;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const viewTransform = getViewTransform(vw, vh, state.zoom, state.panX, state.panY);
  const ptrBase = screenNormToBaseUV(state.pointerNormX, state.pointerNormY, viewTransform);
  state.pointerSceneU = ptrBase.u;
  state.pointerSceneV = ptrBase.v;

  // 3. Smooth Per-Specimen Wake, Dusk-to-Night, Shockwave & Water Ripples
  let wakeSum = 0;
  for (let i = 0; i < 6; i++) {
    const target = state.woken[i] ? 1.0 : 0.0;
    state.wake[i] += (target - state.wake[i]) * (1 - Math.exp(-dt * 3.2));
    wakeSum += state.wake[i];

    const rp = state.ripples[i];
    if (rp.age >= 0) {
      rp.age += dt;
      if (rp.age > 4.2) rp.age = -1;
    }
  }

  if (state.waveProgress >= 0) {
    state.waveProgress += dt / 1.55;
    if (state.waveProgress >= 1.0) state.waveProgress = -1;
  }

  // 6/6 Chain-Awakening Harmonious Pulse & Symphony unison breathing
  const targetSymphony = getWokenCount() >= 6 ? 1.0 : 0.0;
  state.symphony += (targetSymphony - state.symphony) * (1 - Math.exp(-dt * 2.2));
  if (state.harmonyPulse > 0) {
    state.harmonyPulse += dt / 2.2;
    if (state.harmonyPulse >= 1.0) state.harmonyPulse = 0;
  }

  const naturalNight = wakeSum / 6;
  const targetNight = state.mode === 'photo' ? state.photoNightOverride : naturalNight;
  state.night += (targetNight - state.night) * (1 - Math.exp(-dt * 4.5));
  audio.setNightLevel(state.night);

  const targetExposure = state.mode === 'photo' ? state.photoExposure : 0.0;
  state.exposure += (targetExposure - state.exposure) * (1 - Math.exp(-dt * 7.0));

  // 4. Tactile Hold-to-Scan Loop (1.3s hold Left Mouse or E)
  if (state.mode === 'explore' && !state.inspectActive && state.assetsReady) {
    const holding = state.pointerDown || state.keyEDown;
    const hit = findTargetSpecimen(state.keyEDown);

    let activeIdx = hit.idx;
    if (holding && state.scanIndex >= 0 && !state.woken[state.scanIndex]) {
      activeIdx = state.scanIndex;
    }

    state.hoveredIdx = activeIdx;

    if (activeIdx >= 0) {
      const sp = state.specimens[activeIdx];
      const proj = sceneUVToScreenNorm(
        sp.u,
        sp.v,
        state.specimenDepths[activeIdx],
        state.parallaxX,
        state.parallaxY,
        viewTransform
      );
      const rx = proj.nx * vw;
      const ry = proj.ny * vh;
      dom.scanReticle.style.left = `${rx}px`;
      dom.scanReticle.style.top = `${ry}px`;
      dom.scanReticle.classList.toggle('label-above', ry > vh * 0.76);
      dom.reticleProgress.style.stroke = rgbCss(sp.color, 0.96);
      dom.scanReticle.classList.add('visible');

      if (holding) {
        if (state.scanIndex !== activeIdx) {
          state.scanIndex = activeIdx;
          state.scanProgress = 0;
          audio.startScan(activeIdx);
          state.isScanningAudio = true;
        }
        state.scanProgress = Math.min(1, state.scanProgress + dt / SCAN_DURATION);
        audio.updateScan(state.scanProgress);
        dom.scanReticle.classList.add('scanning');
        dom.reticleLabel.textContent = `Awakening · ${Math.round(state.scanProgress * 100)}%`;

        if (state.scanProgress >= 1) {
          completeWake(activeIdx);
        }
      } else {
        if (state.isScanningAudio) {
          audio.stopScan();
          state.isScanningAudio = false;
        }
        state.scanProgress = Math.max(0, state.scanProgress - dt * 2.4);
        if (state.scanProgress <= 0.001) state.scanIndex = -1;
        dom.scanReticle.classList.remove('scanning');
        dom.reticleLabel.textContent = 'Hold Click or E';
      }

      const offset = RETICLE_CIRCUMFERENCE * (1 - state.scanProgress);
      dom.reticleProgress.style.strokeDashoffset = `${offset}`;
    } else {
      dom.scanReticle.classList.remove('visible', 'scanning');
      if (state.scanProgress > 0) {
        state.scanProgress = Math.max(0, state.scanProgress - dt * 3.0);
        dom.reticleProgress.style.strokeDashoffset = `${RETICLE_CIRCUMFERENCE * (1 - state.scanProgress)}`;
      }
      if (state.isScanningAudio) {
        audio.stopScan();
        state.isScanningAudio = false;
      }
      if (state.scanProgress <= 0.001) state.scanIndex = -1;
    }
  } else {
    dom.scanReticle.classList.remove('visible', 'scanning');
  }

  // 5. Sense Aqua Diamonds Tracking in 2.5D Space
  if (state.senseRemaining > 0) {
    state.senseRemaining = Math.max(0, state.senseRemaining - dt);
    const active = state.senseRemaining > 0 && state.mode === 'explore';
    if (!active) dom.btnSense.classList.remove('active');

    state.senseNodes.forEach((node, idx) => {
      const show = active && !state.woken[idx];
      node.classList.toggle('pulsing', show);
      if (show) {
        const sp = state.specimens[idx];
        const proj = sceneUVToScreenNorm(
          sp.u,
          sp.v,
          state.specimenDepths[idx],
          state.parallaxX,
          state.parallaxY,
          viewTransform
        );
        node.style.left = `${proj.nx * vw}px`;
        node.style.top = `${proj.ny * vh}px`;
      }
    });
  }

  // 6. Clean Auto-Sweep Mode: smooth glide + readable linger on 4K Hero -> Depth -> Normal -> 4K Emission -> Live WebGL2
  if (state.inspectActive && state.autoSweep) {
    const seg = SWEEP_PLAN[state.autoSweepSeqIdx] || SWEEP_PLAN[0];
    state.autoSweepElapsed += dt;
    if (state.autoSweepElapsed >= seg.dur) {
      state.autoSweepElapsed -= seg.dur;
      state.autoSweepSeqIdx = (state.autoSweepSeqIdx + 1) % SWEEP_PLAN.length;
      state.inspectPass = SWEEP_PLAN[state.autoSweepSeqIdx].pass;
      state.lastNonLivePass = state.inspectPass;
      updatePassInspectorUI();
    }
    const activeSeg = SWEEP_PLAN[state.autoSweepSeqIdx];
    const u = Math.min(1, state.autoSweepElapsed / activeSeg.dur);
    // Smooth dwell curve: peel right->left (0..0.22), linger clearly across wide frame (0.22..0.78), peel left->right (0.78..1.0)
    let x;
    if (u < 0.22) {
      const k = u / 0.22;
      const easeOut = 1 - Math.pow(1 - k, 3);
      x = 0.98 - easeOut * 0.84; // 0.98 -> 0.14
    } else if (u < 0.78) {
      const k = (u - 0.22) / 0.56;
      x = 0.14 + k * 0.12; // slow cinematic drift 0.14 -> 0.26 while viewer reads the pass
    } else {
      const k = (u - 0.78) / 0.22;
      const easeInOut = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      x = 0.26 + easeInOut * 0.72; // 0.26 -> 0.98
    }
    state.splitX = x;
    dom.splitLine.style.left = `${(state.splitX * 100).toFixed(2)}%`;
    dom.splitLine.setAttribute('aria-valuenow', String(Math.round(state.splitX * 100)));
  }

  // 7. Render WebGL2 Scene + Depth-Aware Spores
  if (state.assetsReady) {
    renderer.render(state);
  }
}

/* --------------------------------------------------
   Bootstrap
-------------------------------------------------- */
async function init() {
  renderer.resize(window.innerWidth, window.innerHeight);
  buildPassDock();
  updatePassInspectorUI();

  const res = await fetch('assets/specimens.json');
  if (!res.ok) throw new Error('Failed to load assets/specimens.json');
  const data = await res.json();
  state.specimens = data.specimens;

  buildHudPips();
  buildSenseDiamonds();

  state.specimenDepths = await renderer.loadAssets(state.specimens, (progress) => {
    const pct = Math.round(progress * 100);
    dom.loadStatus.textContent = pct < 100 ? `Loading 4K plates… ${pct}%` : '4K plates ready';
  });

  state.assetsReady = true;
  dom.loadStatus.style.opacity = '0';
  dom.btnEnter.disabled = false;
  dom.btnEnter.querySelector('span').textContent = 'Step into the picture';

  if (state.pendingEnter) {
    state.pendingEnter = false;
    beginEnterTransition();
  }
}

requestAnimationFrame(tick);
init().catch((err) => {
  console.error(err);
  dom.loadStatus.textContent = `Error: ${err.message}`;
  dom.loadStatus.style.color = '#ff9898';
});
