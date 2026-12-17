/**
 * Procedural Web Audio synthesizer for tactile boing / pat / squish sounds.
 * No external sound assets required.
 */
class BounceAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const len = Math.floor(this.ctx.sampleRate * 0.08);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  /**
   * Play a juicy bounce + gentle pat sound tailored to material preset & combo.
   */
  playBounce(preset = "pudding", combo = 1, strength = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clampedStrength = Math.max(0.45, Math.min(1.5, strength));
    // Gentle musical pitch climb with combo (capped so it never gets shrill)
    const comboMul = 1 + Math.min(combo - 1, 20) * 0.018;
    const jitter = 0.96 + Math.random() * 0.08;

    const profiles = {
      pudding: { f0: 155, fPeak: 330, fEnd: 215, dur: 0.26, type: "sine", wobbleHz: 18, patFreq: 520 },
      mochi:   { f0: 120, fPeak: 235, fEnd: 150, dur: 0.24, type: "triangle", wobbleHz: 12, patFreq: 380 },
      jelly:   { f0: 205, fPeak: 455, fEnd: 290, dur: 0.22, type: "sine", wobbleHz: 24, patFreq: 760 },
      boing:   { f0: 175, fPeak: 540, fEnd: 260, dur: 0.34, type: "sine", wobbleHz: 28, patFreq: 680 }
    };
    const p = profiles[preset] || profiles.pudding;

    // 1) Main elastic boing oscillator with subtle FM wobble
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = p.type;

    const f0 = p.f0 * comboMul * jitter;
    const fPeak = p.fPeak * comboMul * jitter;
    const fEnd = p.fEnd * comboMul * jitter;

    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(fPeak, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(fEnd, now + p.dur);

    // Subtle elastic vibrato on the frequency
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(p.wobbleHz, now);
    lfoGain.gain.setValueAtTime(fPeak * 0.075, now);
    lfoGain.gain.exponentialRampToValueAtTime(1, now + p.dur);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const vol = 0.24 * clampedStrength;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + p.dur);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + p.dur + 0.02);
    lfo.stop(now + p.dur + 0.02);

    // 2) Soft tactile pat / slap transient (low-passed short noise + soft sub pop)
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(p.patFreq, now);
      filter.Q.setValueAtTime(1.2, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.22 * clampedStrength, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);

      noise.start(now);
      noise.stop(now + 0.06);
    }

    // 3) Extra sparkle chime on milestone combos (10, 20, 30...)
    if (combo > 0 && combo % 10 === 0) {
      this.playSparkle();
    }
  }

  /**
   * Snappy whip-crack ("咻—啪!!") + resonant juicy boing for the little leather whip.
   */
  playWhipCrack(preset = "pudding", combo = 1, strength = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const s = Math.max(0.6, Math.min(1.5, strength));

    // 1) Fast whip air-swoosh + sharp crack transient
    if (this.noiseBuffer) {
      const swoosh = ctx.createBufferSource();
      swoosh.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(3400, now + 0.042);
      bp.Q.setValueAtTime(2.0, now);

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.01, now);
      sg.gain.linearRampToValueAtTime(0.28 * s, now + 0.025);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      swoosh.connect(bp);
      bp.connect(sg);
      sg.connect(ctx.destination);
      swoosh.start(now);
      swoosh.stop(now + 0.075);

      // Sharp crack snap right after swoosh
      const crack = ctx.createBufferSource();
      crack.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(1600, now + 0.028);

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.001, now + 0.028);
      cg.gain.linearRampToValueAtTime(0.42 * s, now + 0.033);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.078);

      crack.connect(hp);
      hp.connect(cg);
      cg.connect(ctx.destination);
      crack.start(now + 0.028);
      crack.stop(now + 0.082);
    }

    // 2) Deep punchy elastic boing right on impact
    this.playBounce(preset, combo, s * 1.12);
  }

  /**
   * Soft airy bristle rustle ("沙沙~") + cute high ticklish giggle-boing for foxtail grass.
   */
  playTickle(combo = 1, isClick = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.14;

    // 1) Airy soft grass rustle
    if (this.noiseBuffer) {
      const rustle = ctx.createBufferSource();
      rustle.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(2600 * jitter, now);
      bp.Q.setValueAtTime(1.6, now);

      const rg = ctx.createGain();
      const vol = isClick ? 0.16 : 0.09;
      rg.gain.setValueAtTime(0.001, now);
      rg.gain.linearRampToValueAtTime(vol, now + 0.015);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      rustle.connect(bp);
      bp.connect(rg);
      rg.connect(ctx.destination);
      rustle.start(now);
      rustle.stop(now + 0.08);
    }

    // 2) Cute light high-pitched tickle chirp / giggle-boing
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const base = (isClick ? 320 : 410) * (1 + Math.min(combo, 16) * 0.015) * jitter;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(base * 1.15, now + (isClick ? 0.17 : 0.11));

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isClick ? 0.16 : 0.075, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isClick ? 0.18 : 0.12));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);

    if (isClick && combo > 0 && combo % 10 === 0) {
      this.playSparkle();
    }
  }

  /**
   * Elastic release twang when user lets go after dragging/stretching the butt.
   */
  playRelease(pullMagnitude = 1.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const strength = Math.max(0.5, Math.min(1.6, pullMagnitude));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(420 * (0.9 + 0.15 * strength), now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.28);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22 * strength, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.32);
  }

  playSparkle() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [587.33, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const t = now + i * 0.045;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  playFinishFanfare() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      const t = now + i * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }
}

window.BounceAudio = BounceAudio;
