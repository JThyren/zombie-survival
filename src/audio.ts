import type { RuneId } from './game/runes';

/** Every sound is synthesised, so there are no audio files to load. */
export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private readonly last = new Map<string, number>();
  private streak = 0;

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
  private ready(name: string, gap: number): boolean {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < gap) return false;
    this.last.set(name, now);
    return true;
  }

  private tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0): void {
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

  private hiss(from: number, to: number, length: number, volume: number, delay = 0): void {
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

  spark(): void {
    if (this.ready('spark', 0.06)) this.tone('triangle', 1250, 620, 0.07, 0.05);
  }
  hit(): void {
    if (this.ready('hit', 0.045)) this.hiss(2200, 700, 0.06, 0.1);
  }
  kill(): void {
    if (!this.ready('kill', 0.05)) return;
    this.hiss(1400, 180, 0.2, 0.2);
    this.tone('sine', 320, 70, 0.18, 0.16);
  }
  orb(): void {
    if (!this.ready('orb', 0.03)) return;
    const now = this.ctx!.currentTime;
    this.streak = now - (this.last.get('orb-streak') ?? 0) < 0.5 ? Math.min(this.streak + 1, 14) : 0;
    this.last.set('orb-streak', now);
    this.tone('sine', SCALE[this.streak % 5] * 2 ** Math.floor(this.streak / 5), SCALE[this.streak % 5] * 2 ** Math.floor(this.streak / 5), 0.12, 0.06);
  }
  hurt(): void {
    if (!this.ready('hurt', 0.1)) return;
    this.tone('sawtooth', 210, 60, 0.28, 0.24);
    this.hiss(700, 160, 0.22, 0.3);
  }
  fizzle(): void {
    if (this.ready('fizzle', 0.05)) this.tone('triangle', 240, 150, 0.12, 0.09);
  }
  level(): void {
    if (this.ready('level', 0.2)) [0, 2, 4, 7].forEach((n, i) => this.tone('triangle', note(n), note(n), 0.35, 0.13, i * 0.07));
  }
  bound(): void {
    if (this.ready('bound', 0.2)) [0, 4, 5].forEach((n, i) => this.tone('sine', note(n), note(n), 0.6, 0.16, i * 0.09));
  }
  tap(): void {
    if (this.ready('tap', 0.05)) this.tone('triangle', 660, 520, 0.06, 0.08);
  }
  windup(): void {
    if (this.ready('windup', 0.25)) this.tone('sine', 90, 190, 0.5, 0.12);
  }
  slam(): void {
    if (!this.ready('slam', 0.1)) return;
    this.tone('sine', 130, 34, 0.42, 0.42);
    this.hiss(500, 90, 0.35, 0.3);
  }
  hex(): void {
    if (this.ready('hex', 0.12)) this.tone('square', 420, 190, 0.16, 0.04);
  }
  blocked(): void {
    if (this.ready('blocked', 0.1)) [5, 7].forEach((n, i) => this.tone('triangle', note(n), note(n), 0.3, 0.16, i * 0.04));
  }
  boss(): void {
    if (!this.ready('boss', 1)) return;
    this.tone('sawtooth', 58, 41, 1.8, 0.3);
    this.tone('sawtooth', 87, 61, 1.8, 0.2, 0.05);
    this.hiss(200, 1200, 1.4, 0.16);
  }
  end(won: boolean): void {
    if (!this.ready('end', 0.5)) return;
    (won ? [0, 2, 4, 5, 7, 9] : [5, 3, 1, 0]).forEach((n, i) => this.tone('triangle', note(n), note(n), 0.8, 0.16, i * (won ? 0.11 : 0.2)));
  }

  cast(id: RuneId): void {
    if (!this.ready(`cast-${id}`, 0.05)) return;
    switch (id) {
      case 'dash':
        this.hiss(700, 3400, 0.18, 0.32);
        break;
      case 'jump':
        this.tone('sine', 260, 620, 0.2, 0.18);
        break;
      case 'nova':
        this.tone('sine', 190, 55, 0.5, 0.36);
        this.hiss(3000, 300, 0.4, 0.26);
        break;
      case 'chain':
        for (let i = 0; i < 4; i++) this.tone('sawtooth', 1700 - i * 220, 260, 0.09, 0.09, i * 0.045);
        break;
      case 'frost':
        [9, 12, 14].forEach((n, i) => this.tone('sine', note(n), note(n), 0.5, 0.1, i * 0.05));
        this.hiss(6000, 2500, 0.4, 0.12);
        break;
      case 'ward':
        [0, 4, 9].forEach((n) => this.tone('sine', note(n), note(n), 0.6, 0.09));
        break;
      case 'meteor':
        this.tone('sine', 1500, 200, 0.65, 0.12);
        break;
      case 'wisps':
        [7, 9, 11, 12].forEach((n, i) => this.tone('sine', note(n), note(n) * 1.03, 0.3, 0.08, i * 0.08));
        break;
    }
  }
}

const SCALE = [440, 523.25, 587.33, 659.25, 783.99];
const PENTATONIC = [0, 2, 4, 7, 9];
const note = (step: number): number => 330 * 2 ** ((PENTATONIC[step % 5] + 12 * Math.floor(step / 5)) / 12);
