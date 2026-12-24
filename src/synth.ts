/** Every sound is synthesised, so there are no audio files to load. */
export class Synth {
  enabled = true;
  protected ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  protected readonly last = new Map<string, number>();

  /** Browsers only allow audio after a touch, so call this from one. */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        const squash = this.ctx.createDynamicsCompressor();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.5;
        this.out.connect(squash).connect(this.ctx.destination);
        this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  /** True if this sound may play now; stops a crowd from becoming a roar. */
  protected ready(name: string, gap: number): boolean {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < gap) return false;
    this.last.set(name, now);
    return true;
  }

  /** An endless rush of noise; returns its volume knob. */
  protected bed(low: number, high: number): GainNode {
    const c = this.ctx!;
    const g = c.createGain();
    g.gain.value = 0;
    // Two copies at different speeds, so the loop is not heard.
    for (const rate of [0.83, 1.13]) {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.playbackRate.value = rate;
      const below = c.createBiquadFilter();
      below.type = 'lowpass';
      below.frequency.value = high;
      const above = c.createBiquadFilter();
      above.type = 'highpass';
      above.frequency.value = low;
      s.connect(below).connect(above).connect(g);
      s.start();
    }
    g.connect(this.out);
    return g;
  }

  protected tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  protected hiss(from: number, to: number, length: number, volume: number, delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.4);
    s.stop(t + length + 0.02);
  }
}

const PENTATONIC = [0, 2, 4, 7, 9];
/** Steps up a pentatonic scale, so anything played together sounds right. */
export const note = (step: number): number => 330 * 2 ** ((PENTATONIC[step % 5] + 12 * Math.floor(step / 5)) / 12);
