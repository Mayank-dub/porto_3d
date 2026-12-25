// ============================================================================
// WAKE — Zero-Dependency Procedural Web Audio Soundscape + Clean Disposal
// Includes:
//   - Rising pentatonic chimes on consecutive orb pickups
//   - Rapid pop cascade when banking orbs at the Safe Shrine
//   - Subtle sub-bass tension hum scaling with unbanked orb count
//   - Crisp filtered water-whoosh + sub thump on dash shockwave
// ============================================================================

class WakeAudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.humOsc = null;
    this.humSubOsc = null;
    this.humGain = null;
    this.humFilter = null;
    this.noiseBuffer = null;
  }

  unlock() {
    if (this.muted || typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
          this._initHumNodes();
          this._initNoiseBuffer();
        } catch {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _initHumNodes() {
    if (!this.ctx || this.humGain) return;
    try {
      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.value = 65.41; // C2
      sub.type = 'sine';
      sub.frequency.value = 49.0; // G1 subtle tension drone

      filter.type = 'lowpass';
      filter.frequency.value = 140;

      gain.gain.value = 0.0001;

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start();
      sub.start();

      this.humOsc = osc;
      this.humSubOsc = sub;
      this.humFilter = filter;
      this.humGain = gain;
    } catch {
      // Fail gracefully
    }
  }

  _initNoiseBuffer() {
    if (!this.ctx || this.noiseBuffer) return;
    const len = Math.floor(this.ctx.sampleRate * 0.35);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  setMuted(m) {
    this.muted = m;
    if (m && this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
    }
  }

  // Continuously scales subtle sub-bass tension hum with unbanked carried orbs
  setTension(carriedCount, active = true) {
    if (!this.ctx || !this.humGain || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (this.muted || !active || carriedCount <= 0) {
      this.humGain.gain.setTargetAtTime(0.0001, t, 0.18);
      return;
    }
    const norm = Math.min(carriedCount / 16, 1.0);
    const targetGain = 0.008 + norm * 0.042;
    const targetFreq = 120 + norm * 165;
    this.humGain.gain.setTargetAtTime(targetGain, t, 0.15);
    if (this.humFilter) {
      this.humFilter.frequency.setTargetAtTime(targetFreq, t, 0.18);
    }
    if (this.humOsc) {
      this.humOsc.frequency.setTargetAtTime(65.41 + norm * 12, t, 0.25);
    }
  }

  playTone(freq, duration = 0.14, type = 'sine', gainPeak = 0.08, endFreq = null) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 30), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Fail silently
    }
  }

  playPickup(carriedCount = 1, isPrism = false) {
    if (isPrism) {
      this.playTone(587.33, 0.34, 'triangle', 0.11, 880);
      setTimeout(() => this.playTone(1046.5, 0.44, 'sine', 0.095), 65);
      return;
    }
    // Rising pentatonic chime scale
    const scale = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const freq = scale[Math.min(carriedCount, scale.length - 1)];
    this.playTone(freq, 0.18, 'sine', 0.08, freq * 1.10);
  }

  playBankTick(step = 0) {
    // Rapid tactile pop cascade when banking orbs at Safe Shrine
    const base = 523.25 * Math.pow(1.045, Math.min(step, 20));
    this.playTone(base, 0.11, 'triangle', 0.068, base * 1.18);
  }

  playShockwave() {
    this.playTone(165, 0.62, 'triangle', 0.15, 72);
    this.playTone(523.25, 0.68, 'sine', 0.095, 783.99);
    setTimeout(() => this.playTone(659.25, 0.62, 'sine', 0.085, 1046.5), 75);
  }

  playDash() {
    // Crisp sub thump
    this.playTone(190, 0.18, 'sine', 0.11, 58);

    // Filtered water-whoosh noise burst
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.24);
      filter.Q.value = 1.6;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.095, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.28);
    } catch {
      // Ignore audio errors cleanly
    }
  }

  playHit() {
    this.playTone(145, 0.34, 'sawtooth', 0.095, 48);
    this.playTone(95, 0.38, 'triangle', 0.12, 38);
  }

  playAlert() {
    this.playTone(210, 0.16, 'triangle', 0.045, 290);
  }

  // Cleanly stop & release all Web Audio nodes when returning to the portfolio
  dispose() {
    try {
      if (this.humOsc) {
        this.humOsc.stop();
        this.humOsc.disconnect();
        this.humOsc = null;
      }
      if (this.humSubOsc) {
        this.humSubOsc.stop();
        this.humSubOsc.disconnect();
        this.humSubOsc = null;
      }
      if (this.humFilter) {
        this.humFilter.disconnect();
        this.humFilter = null;
      }
      if (this.humGain) {
        this.humGain.disconnect();
        this.humGain = null;
      }
      this.noiseBuffer = null;
      if (this.ctx && this.ctx.state !== 'closed') {
        this.ctx.close().catch(() => {});
      }
      this.ctx = null;
    } catch {
      // Safe cleanup
    }
  }
}

export const wakeAudio = new WakeAudioEngine();
