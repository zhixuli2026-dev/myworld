// 音效：WebAudio 程序化合成（无外部音频资源）
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  setMasterVolume(v) {
    const gain = Math.max(0, Math.min(1, v));
    this.ensure();
    this.master.gain.value = 0.35 * gain;
  }

  // 噪声爆破（挖掘/破坏）
  noise(duration, freq, type = 'bandpass', gain = 1, delay = 0) {
    if (!this.enabled) return;
    try {
      const ctx = this.ensure();
      const len = Math.floor(ctx.sampleRate * duration);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(this.master);
      src.start(ctx.currentTime + delay);
    } catch (e) { /* 音频不可用时静默 */ }
  }

  tone(freq, duration, type = 'square', gain = 0.5, slide = 0, delay = 0) {
    if (!this.enabled) return;
    try {
      const ctx = this.ensure();
      const o = ctx.createOscillator();
      const start = ctx.currentTime + delay;
      o.type = type;
      o.frequency.setValueAtTime(freq, start);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), start + duration);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + duration);
      o.connect(g).connect(this.master);
      o.start(start); o.stop(start + duration);
    } catch (e) {}
  }

  wildlife(type, distance) {
    const gain = Math.max(0.11, 0.42 - distance / 100);
    switch (type) {
      case 'ridge_ram':
        for (const delay of [0, 0.14, 0.48]) this.noise(0.075, 410, 'bandpass', gain, delay);
        break;
      case 'bramble_pouncer':
        this.noise(0.24, 3200, 'highpass', gain);
        this.noise(0.11, 2300, 'highpass', gain * 0.8, 0.28);
        break;
      case 'cave_resonator':
        this.tone(520, 0.22, 'sine', gain, -115);
        this.tone(520, 0.31, 'sine', gain * 0.45, -115, 0.36);
        break;
      case 'reed_shell':
        this.noise(0.28, 230, 'lowpass', gain);
        this.tone(108, 0.12, 'triangle', gain, -46, 0.33);
        break;
    }
  }

  dig(blockType = 'stone') {
    const freqs = { stone: 400, dirt: 250, wood: 300, grass: 280, sand: 200, glass: 1200 };
    this.noise(0.08, freqs[blockType] || 400, 'bandpass', 0.6);
  }
  break(blockType = 'stone') {
    const freqs = { stone: 300, dirt: 180, wood: 220, grass: 220, sand: 150, glass: 1500 };
    this.noise(0.18, freqs[blockType] || 300, 'bandpass', 0.9);
    if (blockType === 'glass') this.noise(0.3, 2500, 'highpass', 0.5);
  }
  place() { this.noise(0.07, 350, 'bandpass', 0.5); }
  hurt() { this.tone(200, 0.15, 'sawtooth', 0.4, -100); }
  eat() { this.noise(0.1, 500, 'lowpass', 0.5); }
  pickup() { this.tone(600, 0.08, 'sine', 0.3, 400); }
  explode() {
    this.noise(0.8, 80, 'lowpass', 1.5);
    this.noise(0.4, 200, 'bandpass', 1);
  }
  click() { this.tone(800, 0.03, 'square', 0.15); }
  levelup() { this.tone(523, 0.1, 'sine', 0.3); setTimeout(() => this.tone(784, 0.15, 'sine', 0.3), 100); }
  arrow() { this.noise(0.1, 2000, 'highpass', 0.3); }
  zombie() { this.tone(120, 0.4, 'sawtooth', 0.15, -40); }
  milk() { this.noise(0.12, 300, 'lowpass', 0.4); }
  shear() { this.noise(0.08, 1200, 'highpass', 0.3); }
}
