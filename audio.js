// ============================================================================
//  DUEL OKTAGON — efek suara disintesis dengan Web Audio (tanpa file audio)
// ============================================================================
export class Sfx {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem('do_muted') === '1';
    } catch {}
  }

  /** Harus dipanggil dari gestur pengguna (klik) karena aturan autoplay browser. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    // buffer derau
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b = (b + 0.02 * w) / 1.02;
      d[i] = w * 0.6 + b * 3;
    }
    this.startCrowd();
  }

  setMuted(m) {
    this.muted = m;
    try {
      localStorage.setItem('do_muted', m ? '1' : '0');
    } catch {}
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  noiseSrc() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  env(node, t, a, peak, dec) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  hit(power = 0.5, blocked = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // tamparan
    const n = this.noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = blocked ? 'lowpass' : 'bandpass';
    f.frequency.value = blocked ? 700 : 1400 + power * 600;
    f.Q.value = 0.8;
    const g = this.ctx.createGain();
    this.env(g, t, 0.002, blocked ? 0.5 : 0.8 + power * 0.4, blocked ? 0.07 : 0.09);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.2);
    // dentuman
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(blocked ? 140 : 110 + power * 40, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const og = this.ctx.createGain();
    this.env(og, t, 0.003, blocked ? 0.35 : 0.6 + power * 0.5, 0.16 + power * 0.1);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + 0.35);
  }

  whoosh(power = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this.noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(350, t);
    f.frequency.exponentialRampToValueAtTime(1500 + power * 800, t + 0.12);
    const g = this.ctx.createGain();
    this.env(g, t, 0.03, 0.12 + power * 0.12, 0.12);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.25);
  }

  thud() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.3);
    const g = this.ctx.createGain();
    this.env(g, t, 0.005, 1.0, 0.35);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.5);
    const n = this.noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const ng = this.ctx.createGain();
    this.env(ng, t, 0.005, 0.8, 0.25);
    n.connect(f).connect(ng).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.4);
  }

  bell(times = 1) {
    if (!this.ctx) return;
    for (let k = 0; k < times; k++) {
      const t = this.ctx.currentTime + k * 0.32;
      for (const [mul, amp] of [[1, 0.35], [2.76, 0.18], [5.4, 0.1], [8.93, 0.05]]) {
        const o = this.ctx.createOscillator();
        o.frequency.value = 620 * mul;
        const g = this.ctx.createGain();
        this.env(g, t, 0.004, amp, 1.4 / Math.sqrt(mul));
        o.connect(g).connect(this.master);
        o.start(t);
        o.stop(t + 1.6);
      }
    }
  }

  beep(high = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = high ? 1046 : 660;
    const g = this.ctx.createGain();
    this.env(g, t, 0.005, 0.08, high ? 0.35 : 0.15);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.5);
  }

  click() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.frequency.value = 880;
    const g = this.ctx.createGain();
    this.env(g, t, 0.002, 0.08, 0.05);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }

  startCrowd() {
    const n = this.noiseSrc();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 650;
    f.Q.value = 0.5;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0.045;
    n.connect(f).connect(this.crowdGain).connect(this.master);
    n.start();
  }

  cheer(amount = 0.5) {
    if (!this.ctx || !this.crowdGain) return;
    const t = this.ctx.currentTime;
    const g = this.crowdGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.06 + amount * 0.32, t + 0.15);
    g.setTargetAtTime(0.045, t + 0.4, 0.9 + amount);
  }
}
