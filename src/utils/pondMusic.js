// Lightweight procedural Web Audio ambient pond music + real-time 8D HRTF spatializer
// Supports either:
//  1. User's own local audio file (via file picker in Settings, zero 404s or copyright issues)
//  2. Default built-in serene Japanese Yo-pentatonic pond ambience

const PENTATONIC_FREQS = [
  293.66, // D4
  329.63, // E4
  392.00, // G4
  440.00, // A4
  493.88, // B4
  587.33, // D5
  659.25, // E5
  783.99, // G5
];

const PAD_CHORDS = [
  [146.83, 220.00, 329.63], // Dsus2
  [196.00, 246.94, 293.66], // G
  [164.81, 246.94, 329.63], // Em
  [146.83, 220.00, 293.66], // D5
];

class PondMusicEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.delayNode = null;
    this.delayFilter = null;
    this.wetGain = null;
    this.panner = null;
    this.audioEl = null;
    this.mediaSource = null;
    this.customUrl = null;
    this.customName = null;
    this.eightDEnabled = true;
    this.orbitRaf = null;
    this.orbitStart = 0;

    // Procedural pond ambience nodes
    this.padOscs = [];
    this.padGain = null;
    this.padFilter = null;
    this.breezeSource = null;
    this.breezeGain = null;
    this.noteTimer = null;
    this.chordTimer = null;
    this.stepIdx = 0;
    this.chordIdx = 0;
    this.playing = false;
  }

  _ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    // Subtle open-air concert-hall echo for dreamy ambience & 8D space
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.30;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.24;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2200;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.22;

    delay.connect(delayFilter);
    delayFilter.connect(feedback);
    feedback.connect(delay);
    delayFilter.connect(wetGain);
    wetGain.connect(master);

    // Real-time 8D HRTF spatial panner orbiting listener origin (0, 0, 0)
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1.6;
    panner.maxDistance = 20;
    panner.rolloffFactor = 0.85;
    panner.positionX.value = 0;
    panner.positionY.value = 0;
    panner.positionZ.value = -1.6;

    if (ctx.listener.positionX) {
      ctx.listener.positionX.value = 0;
      ctx.listener.positionY.value = 0;
      ctx.listener.positionZ.value = 0;
    }

    panner.connect(master);
    panner.connect(delay);

    this.ctx = ctx;
    this.masterGain = master;
    this.delayNode = delay;
    this.delayFilter = delayFilter;
    this.wetGain = wetGain;
    this.panner = panner;
    return ctx;
  }

  _startOrbitLoop() {
    if (this.orbitRaf) return;
    this.orbitStart = performance.now();
    const tick = (now) => {
      if (!this.playing || !this.panner || !this.ctx) {
        this.orbitRaf = null;
        return;
      }
      if (this.eightDEnabled) {
        // Full 360° 8D circle around the head every 12 seconds
        const elapsed = (now - this.orbitStart) * 0.001;
        const angle = elapsed * ((Math.PI * 2) / 12.0);
        const radius = 2.6;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const y = Math.sin(angle * 0.5) * 0.55;
        const t = this.ctx.currentTime;
        this.panner.positionX.setTargetAtTime(x, t, 0.06);
        this.panner.positionY.setTargetAtTime(y, t, 0.06);
        this.panner.positionZ.setTargetAtTime(z, t, 0.06);
      } else {
        const t = this.ctx.currentTime;
        this.panner.positionX.setTargetAtTime(0, t, 0.12);
        this.panner.positionY.setTargetAtTime(0, t, 0.12);
        this.panner.positionZ.setTargetAtTime(-1.6, t, 0.12);
      }
      this.orbitRaf = requestAnimationFrame(tick);
    };
    this.orbitRaf = requestAnimationFrame(tick);
  }

  _stopOrbitLoop() {
    if (this.orbitRaf) {
      cancelAnimationFrame(this.orbitRaf);
      this.orbitRaf = null;
    }
  }

  _stopAmbientNodes() {
    if (this.noteTimer) {
      clearTimeout(this.noteTimer);
      this.noteTimer = null;
    }
    if (this.chordTimer) {
      clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.padOscs.length) {
      this.padOscs.forEach((osc) => {
        try { osc.stop(); osc.disconnect(); } catch {}
      });
      this.padOscs = [];
    }
    if (this.breezeSource) {
      try { this.breezeSource.stop(); this.breezeSource.disconnect(); } catch {}
      this.breezeSource = null;
    }
  }

  _startPad() {
    if (!this.ctx || this.padOscs.length > 0) return;
    const ctx = this.ctx;

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 540;

    const padGain = ctx.createGain();
    padGain.gain.value = 0.032;

    padFilter.connect(padGain);
    padGain.connect(this.masterGain);

    const chord = PAD_CHORDS[this.chordIdx % PAD_CHORDS.length];
    this.padOscs = chord.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (idx - 1) * 4;
      osc.connect(padFilter);
      osc.start();
      return osc;
    });

    this.padFilter = padFilter;
    this.padGain = padGain;
  }

  _startBreeze() {
    if (!this.ctx || this.breezeSource) return;
    const ctx = this.ctx;
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;

    const gain = ctx.createGain();
    gain.gain.value = 0.028;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.breezeSource = src;
    this.breezeGain = gain;
  }

  _scheduleNextNote() {
    if (!this.playing || !this.ctx || this.customUrl) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const pattern = [0, 2, 3, 5, 4, 2, 6, 5, 3, 1, 2, 4, 7, 5, 3, 2];
    const pIdx = pattern[this.stepIdx % pattern.length];
    this.stepIdx++;
    const freq = PENTATONIC_FREQS[pIdx];

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.085, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);

    osc.connect(env);
    env.connect(this.panner);
    osc.start(now);
    osc.stop(now + 2.5);

    if (this.stepIdx % 4 === 0) {
      const hOsc = ctx.createOscillator();
      const hEnv = ctx.createGain();
      hOsc.type = 'sine';
      hOsc.frequency.setValueAtTime(freq * 2, now + 0.12);
      hEnv.gain.setValueAtTime(0.0001, now + 0.12);
      hEnv.gain.exponentialRampToValueAtTime(0.024, now + 0.18);
      hEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
      hOsc.connect(hEnv);
      hEnv.connect(this.delayNode);
      hOsc.start(now + 0.12);
      hOsc.stop(now + 1.9);
    }

    const nextMs = 1250 + Math.random() * 1400;
    this.noteTimer = window.setTimeout(() => this._scheduleNextNote(), nextMs);
  }

  _scheduleNextChord() {
    if (!this.playing || !this.ctx || this.customUrl) return;
    this.chordTimer = window.setTimeout(() => {
      if (!this.playing || !this.ctx || !this.padOscs.length || this.customUrl) return;
      this.chordIdx = (this.chordIdx + 1) % PAD_CHORDS.length;
      const chord = PAD_CHORDS[this.chordIdx];
      const now = this.ctx.currentTime;
      this.padOscs.forEach((osc, i) => {
        osc.frequency.exponentialRampToValueAtTime(chord[i], now + 2.2);
      });
      this._scheduleNextChord();
    }, 8000);
  }

  _ensureAudioElement() {
    const ctx = this._ensureContext();
    if (!ctx) return null;
    if (!this.audioEl) {
      const el = new Audio();
      el.loop = true;
      el.preload = 'auto';
      const src = ctx.createMediaElementSource(el);
      src.connect(this.panner);
      this.audioEl = el;
      this.mediaSource = src;
    }
    return this.audioEl;
  }

  setEightD(enabled) {
    this.eightDEnabled = Boolean(enabled);
  }

  loadCustomFile(file) {
    if (!file) return null;
    const el = this._ensureAudioElement();
    if (!el) return null;
    if (this.customUrl) {
      URL.revokeObjectURL(this.customUrl);
    }
    const url = URL.createObjectURL(file);
    this.customUrl = url;
    this.customName = file.name.replace(/\.[^/.]+$/, '');
    el.src = url;
    el.load();

    // Stop built-in pond synth if active and start the user's track with 8D spatialization
    this._stopAmbientNodes();
    this.start();
    return this.customName;
  }

  clearCustomFile() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
    }
    if (this.customUrl) {
      URL.revokeObjectURL(this.customUrl);
      this.customUrl = null;
    }
    this.customName = null;
    if (this.playing) {
      this._startPad();
      this._startBreeze();
      this._scheduleNextNote();
      this._scheduleNextChord();
    }
  }

  start() {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    this.playing = true;

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.exponentialRampToValueAtTime(this.customUrl ? 0.85 : 0.65, now + 0.6);

    if (this.customUrl && this.audioEl) {
      this._stopAmbientNodes();
      this.audioEl.play().catch(() => {});
    } else {
      this._startPad();
      this._startBreeze();
      if (!this.noteTimer) this._scheduleNextNote();
      if (!this.chordTimer) this._scheduleNextChord();
    }

    this._startOrbitLoop();
    return true;
  }

  stop() {
    this.playing = false;
    this._stopOrbitLoop();
    if (this.noteTimer) {
      clearTimeout(this.noteTimer);
      this.noteTimer = null;
    }
    if (this.chordTimer) {
      clearTimeout(this.chordTimer);
      this.chordTimer = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    }
  }

  dispose() {
    this.stop();
    this._stopAmbientNodes();
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
      } catch {}
    }
    if (this.customUrl) {
      URL.revokeObjectURL(this.customUrl);
      this.customUrl = null;
    }
    this.customName = null;
    if (this.ctx) {
      try { this.ctx.close(); } catch {}
      this.ctx = null;
    }
    this.audioEl = null;
    this.mediaSource = null;
    this.panner = null;
  }
}

export const pondMusic = new PondMusicEngine();
