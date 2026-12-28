'use strict';

/* Лёгкий синтезатор звуков на Web Audio: гул тяги, тормоз, тифон, двери. */
const GameAudio = (() => {
  let ctx = null;
  let master = null;
  let motorOsc = null, motorFilter = null, motorGain = null;
  let noiseSrc = null, noiseFilter = null, noiseGain = null;
  let enabled = true;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function ensure() {
    if (!enabled) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.85;
        master.connect(ctx.destination);
        setupMotor();
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function setupMotor() {
    motorOsc = ctx.createOscillator();
    motorOsc.type = 'sawtooth';
    motorOsc.frequency.value = 44;
    motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 200;
    motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    motorOsc.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(master);
    motorOsc.start();

    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buf;
    noiseSrc.loop = true;
    noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 900;
    noiseFilter.Q.value = 0.8;
    noiseGain = ctx.createGain();
    noiseGain.gain.value = 0;
    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noiseSrc.start();
  }

  function setEnabled(v) {
    enabled = !!v;
    if (!enabled) {
      if (motorGain) motorGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      if (noiseGain) noiseGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    }
  }
  function isEnabled() { return enabled; }

  function tone(freq, start, dur, type = 'sine', vol = 0.1, endFreq = null) {
    const c = ensure();
    if (!c) return;
    try {
      const t0 = c.currentTime + start;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (e) { /* звук не критичен */ }
  }

  function update(o) {
    if (!ctx || !enabled || ctx.state !== 'running') return;
    try {
      const t = ctx.currentTime;
      const active = o.active !== false;
      const sp = clamp((o.speed || 0) / 40, 0, 1);
      const thr = active ? (o.throttle || 0) : 0;
      const brk = active ? (o.brake || 0) : 0;
      const mg = active ? 0.012 + sp * 0.034 + thr * 0.026 : 0;
      motorGain.gain.setTargetAtTime(mg, t, 0.12);
      motorOsc.frequency.setTargetAtTime(42 + sp * 148 + thr * 22, t, 0.16);
      motorFilter.frequency.setTargetAtTime(170 + sp * 680 + thr * 320, t, 0.2);
      const ng = active ? brk * sp * 0.032 + (sp > 0.25 ? 0.004 : 0) : 0;
      noiseGain.gain.setTargetAtTime(ng, t, 0.12);
      noiseFilter.frequency.setTargetAtTime(brk > 0.05 ? 650 : 1500, t, 0.2);
    } catch (e) { /* игнорируем */ }
  }

  function doorChime(opening) {
    ensure();
    if (opening) { tone(659, 0, 0.16, 'sine', 0.075); tone(880, 0.15, 0.22, 'sine', 0.075); }
    else { tone(880, 0, 0.15, 'sine', 0.07); tone(659, 0.14, 0.22, 'sine', 0.07); }
  }
  function success() {
    ensure();
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.085, 0.24, 'triangle', 0.065));
  }
  function warn() {
    ensure();
    tone(440, 0, 0.14, 'square', 0.035);
    tone(330, 0.16, 0.2, 'square', 0.035);
  }
  function overspeed() {
    ensure();
    tone(920, 0, 0.1, 'square', 0.04);
    tone(920, 0.16, 0.1, 'square', 0.04);
  }
  function horn() {
    ensure();
    tone(370, 0, 0.85, 'sawtooth', 0.055);
    tone(466, 0, 0.85, 'sawtooth', 0.045);
  }
  function click() {
    ensure();
    tone(600, 0, 0.05, 'triangle', 0.03, 420);
  }

  return { ensure, setEnabled, isEnabled, update, doorChime, success, warn, overspeed, horn, click };
})();
