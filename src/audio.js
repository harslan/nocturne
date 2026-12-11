// NOCTURNE — Procedural Web Audio Engine (Zero External Files)
// Warm low-pass cavern/water drone, rising crystalline scan harmonic,
// resonant pentatonic wake chords, and synthetic grotto reverb.

const PENTATONIC_VOICES = [
  // D major / B minor pentatonic registers, tailored per specimen
  { root: 293.66, chord: [293.66, 369.99, 440.0, 587.33, 739.99] }, // 1: Glass-Jellyfish (D4)
  { root: 329.63, chord: [329.63, 440.0, 493.88, 659.25, 880.0] },  // 2: Curled Lantern-Fern (E4)
  { root: 369.99, chord: [369.99, 440.0, 587.33, 739.99, 987.77] }, // 3: Crystalline Coral-Spire (F#4)
  { root: 440.0,  chord: [440.0, 587.33, 659.25, 880.0, 1174.66] }, // 4: Hanging Dew-Orchid (A4)
  { root: 246.94, chord: [246.94, 329.63, 369.99, 493.88, 659.25] },// 5: Spiral Nautilus-Anemone (B3)
  { root: 587.33, chord: [587.33, 739.99, 880.0, 1174.66, 1479.98] }// 6: Floating Spore-Lotus (D5)
];

function createCavernImpulse(ctx, seconds = 3.4, decay = 2.6) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay);
      // Warm low-passed cave tail
      const white = Math.random() * 2 - 1;
      lp = lp * 0.72 + white * 0.28;
      data[i] = lp * env * 0.55;
    }
  }
  return buffer;
}

function createWaterNoiseBuffer(ctx, seconds = 6) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
      data[i] = pink;
    }
  }
  return buffer;
}

export class NocturneAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbSend = null;
    this.shimmerGain = null;
    this.muted = false;
    this.unlocked = false;
    this.scanVoice = null;
    this.dropletTimer = null;
  }

  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    this.unlocked = true;

    // Master bus -> gentle dynamics compressor -> destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.012;
    compressor.release.value = 0.22;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(this.muted ? 0.0001 : 0.82, ctx.currentTime + 1.8);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = masterGain;

    // Synthetic cavern reverb bus
    const convolver = ctx.createConvolver();
    convolver.buffer = createCavernImpulse(ctx, 3.6, 2.5);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.52;
    convolver.connect(reverbGain);
    reverbGain.connect(masterGain);
    this.reverbSend = convolver;

    this._startCavernDrone(ctx);
    this._scheduleAmbientDroplet();
  }

  _scheduleAmbientDroplet() {
    clearTimeout(this.dropletTimer);
    const delayMs = 4800 + Math.random() * 6400;
    this.dropletTimer = setTimeout(() => {
      if (this.ctx && this.ctx.state === 'running' && !this.muted) {
        this.playWaterDrop(0.15 + Math.random() * 0.7, 0.48);
      }
      this._scheduleAmbientDroplet();
    }, delayMs);
  }

  playWaterDrop(panNorm = 0.5, level = 0.85) {
    if (!this.ctx || !this.unlocked) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Resonant liquid water droplet (quick upward pitch chirp into cavern reverb)
    const scale = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
    const base = scale[Math.floor(Math.random() * scale.length)] * (0.95 + Math.random() * 0.1);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base * 0.62, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.42, now + 0.055);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.065 * level, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.8, Math.min(0.8, (panNorm - 0.5) * 1.4));
      osc.connect(env).connect(panner);
      panner.connect(this.reverbSend);
      panner.connect(this.masterGain);
    } else {
      osc.connect(env);
      env.connect(this.reverbSend);
      env.connect(this.masterGain);
    }

    osc.start(now);
    osc.stop(now + 0.22);
  }

  _startCavernDrone(ctx) {
    const now = ctx.currentTime;

    // Warm low-pass cavern resonance filter
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(210, now);
    droneFilter.Q.value = 1.6;

    // Slow breathing LFO modulating cavern warmth
    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = 0.065;
    const filterLfoDepth = ctx.createGain();
    filterLfoDepth.gain.value = 65;
    filterLfo.connect(filterLfoDepth);
    filterLfoDepth.connect(droneFilter.frequency);
    filterLfo.start(now);

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.24;
    droneFilter.connect(droneGain);
    droneGain.connect(this.masterGain);
    droneGain.connect(this.reverbSend);

    // Sub-harmonic D2 / A2 / D3 open-fifth pad
    const droneFreqs = [
      { f: 73.42, type: 'sine', gain: 0.45, detune: -3 },
      { f: 73.42, type: 'triangle', gain: 0.16, detune: 4 },
      { f: 110.0, type: 'sine', gain: 0.26, detune: -2 },
      { f: 146.83, type: 'sine', gain: 0.14, detune: 5 },
    ];

    for (const d of droneFreqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = d.type;
      osc.frequency.value = d.f;
      osc.detune.value = d.detune;
      g.gain.value = d.gain;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start(now);
    }

    // Nocturnal shimmer harmonic layer (swells softly as 0 -> 6 specimens awaken)
    const shimmerFilter = ctx.createBiquadFilter();
    shimmerFilter.type = 'lowpass';
    shimmerFilter.frequency.value = 900;
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.002;
    shimmerFilter.connect(shimmerGain);
    shimmerGain.connect(this.reverbSend);
    this.shimmerGain = shimmerGain;

    for (const freq of [293.66, 369.99, 440.0]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 8;
      g.gain.value = 0.09;
      osc.connect(g);
      g.connect(shimmerFilter);
      osc.start(now);
    }

    // Gentle tidal water-lap filtered noise bed
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = createWaterNoiseBuffer(ctx, 7);
    waterSrc.loop = true;

    const waterBand = ctx.createBiquadFilter();
    waterBand.type = 'bandpass';
    waterBand.frequency.value = 340;
    waterBand.Q.value = 1.1;

    const waterLfo = ctx.createOscillator();
    waterLfo.type = 'sine';
    waterLfo.frequency.value = 0.11;
    const waterLfoGain = ctx.createGain();
    waterLfoGain.gain.value = 140;
    waterLfo.connect(waterLfoGain);
    waterLfoGain.connect(waterBand.frequency);
    waterLfo.start(now);

    const waterAmp = ctx.createGain();
    waterAmp.gain.value = 0.14;

    // Gentle tide swell amplitude modulation
    const swellLfo = ctx.createOscillator();
    swellLfo.type = 'sine';
    swellLfo.frequency.value = 0.085;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.045;
    swellLfo.connect(swellDepth);
    swellDepth.connect(waterAmp.gain);
    swellLfo.start(now);

    waterSrc.connect(waterBand);
    waterBand.connect(waterAmp);
    waterAmp.connect(this.masterGain);
    waterAmp.connect(this.reverbSend);
    waterSrc.start(now);
  }

  setNightLevel(nightProgress) {
    if (!this.ctx || !this.shimmerGain) return;
    const target = 0.002 + Math.max(0, Math.min(1, nightProgress)) * 0.085;
    this.shimmerGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.8);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0.0001 : 0.82, now, 0.05);
    }
    return this.muted;
  }

  startScan(specimenIndex) {
    if (!this.ctx || !this.unlocked) return;
    this.stopScan();

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const voice = PENTATONIC_VOICES[specimenIndex % PENTATONIC_VOICES.length];

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);
    filter.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.14);

    // Fundamental + fifth + shimmering crystalline overtone
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(voice.root, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(voice.root * 1.5, now);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(voice.root * 2.0, now);

    const g1 = ctx.createGain();
    g1.gain.value = 0.65;
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    const g3 = ctx.createGain();
    g3.gain.value = 0.18;

    // Gentle crystalline vibrato
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 5.4;
    const vibGain = ctx.createGain();
    vibGain.gain.value = 2.8;
    vib.connect(vibGain);
    vibGain.connect(osc3.frequency);

    osc1.connect(g1).connect(filter);
    osc2.connect(g2).connect(filter);
    osc3.connect(g3).connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    gain.connect(this.reverbSend);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    vib.start(now);

    this.scanVoice = {
      root: voice.root,
      osc1,
      osc2,
      osc3,
      vib,
      filter,
      gain,
    };
  }

  updateScan(progress) {
    if (!this.ctx || !this.scanVoice) return;
    const p = Math.max(0, Math.min(1, progress));
    const now = this.ctx.currentTime;
    const v = this.scanVoice;

    // Smooth rising harmonic pitch glide + crystalline filter opening
    const ratio = 1.0 + p * 0.5; // rises cleanly by a fifth toward wake resonance
    v.osc1.frequency.setTargetAtTime(v.root * ratio, now, 0.04);
    v.osc2.frequency.setTargetAtTime(v.root * 1.5 * (1.0 + p * 0.333), now, 0.04);
    v.osc3.frequency.setTargetAtTime(v.root * 2.0 * (1.0 + p * 0.5), now, 0.04);
    v.filter.frequency.setTargetAtTime(520 + p * p * 3200, now, 0.05);
    v.gain.gain.setTargetAtTime(0.09 + p * 0.12, now, 0.04);
  }

  stopScan() {
    if (!this.ctx || !this.scanVoice) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const v = this.scanVoice;
    this.scanVoice = null;

    try {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0.0001, now, 0.05);
      const stopAt = now + 0.25;
      v.osc1.stop(stopAt);
      v.osc2.stop(stopAt);
      v.osc3.stop(stopAt);
      v.vib.stop(stopAt);
    } catch {
      // ignore already stopped
    }
  }

  playWakeChord(specimenIndex, totalWoken = 1) {
    if (!this.ctx || !this.unlocked) return;
    this.stopScan();

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const voice = PENTATONIC_VOICES[specimenIndex % PENTATONIC_VOICES.length];

    // Resonant arpeggiated glass-bell pentatonic chord
    voice.chord.forEach((freq, idx) => {
      const onset = now + idx * 0.072;
      const dur = 2.6 + idx * 0.35;

      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const env = ctx.createGain();
      const overEnv = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, onset);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2.0, onset);

      const amp = 0.14 / (1 + idx * 0.18);
      env.gain.setValueAtTime(0.0001, onset);
      env.gain.linearRampToValueAtTime(amp, onset + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

      overEnv.gain.setValueAtTime(0.0001, onset);
      overEnv.gain.linearRampToValueAtTime(amp * 0.28, onset + 0.015);
      overEnv.gain.exponentialRampToValueAtTime(0.0001, onset + dur * 0.55);

      osc.connect(env);
      overtone.connect(overEnv);
      env.connect(this.masterGain);
      env.connect(this.reverbSend);
      overEnv.connect(this.reverbSend);

      osc.start(onset);
      overtone.start(onset);
      osc.stop(onset + dur + 0.1);
      overtone.stop(onset + dur * 0.65);
    });

    // Extra harmonic bloom when all 6 specimens are awakened
    if (totalWoken >= 6) {
      const finale = [146.83, 220.0, 293.66, 369.99, 587.33, 880.0];
      finale.forEach((f, idx) => {
        const onset = now + 0.42 + idx * 0.09;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        env.gain.setValueAtTime(0.0001, onset);
        env.gain.linearRampToValueAtTime(0.075, onset + 0.15);
        env.gain.exponentialRampToValueAtTime(0.0001, onset + 4.4);
        osc.connect(env);
        env.connect(this.reverbSend);
        env.connect(this.masterGain);
        osc.start(onset);
        osc.stop(onset + 4.5);
      });
    }
  }

  playSensePing() {
    if (!this.ctx || !this.unlocked) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    [587.33, 880.0].forEach((freq, i) => {
      const t = now + i * 0.09;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.55);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.075 / (i + 1), t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      osc.connect(env);
      env.connect(this.reverbSend);
      env.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.35);
    });
  }

  playShutter() {
    if (!this.ctx || !this.unlocked) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Crisp mechanical shutter impulse
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (ctx.sampleRate * 0.012));
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = 0.28;

    src.connect(bp).connect(g).connect(this.masterGain);
    src.start(now);
  }
}
