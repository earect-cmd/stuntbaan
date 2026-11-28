/**
 * All sound is synthesised with the Web Audio API (no audio files):
 * an engine that follows the rpm, tyre squeal, wind, crash and landing thumps
 * and countdown beeps.
 */
export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private engines: Engine[] = [];
  private noiseBuf!: AudioBuffer;
  private skid!: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode };
  private wind!: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode };
  enabled = true;

  /** Must be called from a user gesture (tap / key) the first time. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.8 : 0;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.skid = this.loopNoise('bandpass', 1400, 0);
      this.skid.filter.Q.value = 3;
      this.wind = this.loopNoise('lowpass', 500, 0);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  private loopNoise(type: BiquadFilterType, freq: number, gain: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start();
    return { src, gain: g, filter };
  }

  /** Creates an engine voice; returns its index. */
  addEngine(volume = 1): number {
    if (!this.ctx) return -1;
    this.engines.push(new Engine(this.ctx, this.master, volume));
    return this.engines.length - 1;
  }

  setEngine(i: number, rpm: number, throttle: number, distanceGain = 1) {
    const e = this.engines[i];
    if (!e || !this.ctx) return;
    e.set(this.ctx.currentTime, rpm, throttle, distanceGain);
  }

  setSkid(amount: number, speed: number) {
    if (!this.ctx) return;
    const a = Math.max(0, Math.min(1, (amount - 0.15) * 1.6)) * Math.min(1, speed / 6);
    this.skid.gain.gain.setTargetAtTime(a * 0.22, this.ctx.currentTime, 0.04);
  }

  setWind(speed: number) {
    if (!this.ctx) return;
    const k = Math.min(1, speed / 60);
    this.wind.gain.gain.setTargetAtTime(k * k * 0.18, this.ctx.currentTime, 0.1);
    this.wind.filter.frequency.setTargetAtTime(300 + k * 900, this.ctx.currentTime, 0.1);
  }

  crash() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3000, t);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 1.1);
    this.thump(0.9, 55);
  }

  splash() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(250, t + 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 1.3);
  }

  thump(strength = 0.5, freq = 70) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 1.8, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.8 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.4);
  }

  beep(high = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = high ? 880 : 440;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (high ? 0.5 : 0.25));
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.6);
  }

  chime() {
    if (!this.ctx) return;
    [660, 880, 1320].forEach((f, i) => {
      const ctx = this.ctx!, t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.45);
    });
  }

  /** Silence the continuous sounds (pause / menu). */
  quiet() {
    if (!this.ctx) return;
    for (let i = 0; i < this.engines.length; i++) this.engines[i].set(this.ctx.currentTime, 0, 0, 0);
    this.setSkid(0, 0);
    this.setWind(0);
  }

  stopEngines() {
    for (const e of this.engines) e.stop();
    this.engines = [];
    this.quiet();
  }
}

class Engine {
  private o1: OscillatorNode;
  private o2: OscillatorNode;
  private o3: OscillatorNode;
  private filter: BiquadFilterNode;
  private gain: GainNode;

  constructor(ctx: AudioContext, out: AudioNode, private volume: number) {
    this.o1 = ctx.createOscillator();
    this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator();
    this.o2.type = 'square';
    this.o3 = ctx.createOscillator();
    this.o3.type = 'sawtooth';
    this.o3.detune.value = 12;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 2;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    const g2 = ctx.createGain();
    g2.gain.value = 0.5;
    this.o1.connect(this.filter);
    this.o3.connect(this.filter);
    this.o2.connect(g2).connect(this.filter);
    this.filter.connect(this.gain).connect(out);
    this.o1.start();
    this.o2.start();
    this.o3.start();
  }

  set(t: number, rpm: number, throttle: number, dist: number) {
    const f = Math.max(20, (rpm / 60) * 2); // 4-cylinder firing frequency
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o3.frequency.setTargetAtTime(f * 1.002, t, 0.03);
    this.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.filter.frequency.setTargetAtTime(250 + rpm * 0.22 + throttle * 900, t, 0.05);
    const g = rpm <= 0 ? 0 : (0.05 + throttle * 0.06 + (rpm / 8000) * 0.04) * this.volume * dist;
    this.gain.gain.setTargetAtTime(g, t, 0.05);
  }

  stop() {
    try {
      this.o1.stop();
      this.o2.stop();
      this.o3.stop();
    } catch {
      /* already stopped */
    }
    this.gain.disconnect();
  }
}
