import type { Trick } from '../motion/runner';
import { note, Synth } from '../synth';

/** The sound of feet, cloth and air. */
export class ParkourSound extends Synth {
  private chain = 0;
  private downpour: GainNode | null = null;
  private raining = false;

  /** Called every frame; only acts when something changes. */
  rain(on: boolean): void {
    if (!this.ctx || (on && this.ctx.state !== 'running')) return;
    this.downpour ??= this.bed(350, 5200);
    if (on === this.raining) return;
    this.raining = on;
    this.downpour.gain.setTargetAtTime(on ? 0.045 : 0, this.ctx.currentTime, 0.25);
  }

  step(hard: number): void {
    if (!this.ready('step', 0.07)) return;
    this.hiss(900 + Math.random() * 300, 260, 0.05, 0.05 + 0.07 * hard);
    this.tone('sine', 120, 62, 0.06, 0.05 + 0.08 * hard);
  }
  wallStep(): void {
    if (!this.ready('step', 0.06)) return;
    this.hiss(1900 + Math.random() * 400, 600, 0.05, 0.13);
    this.tone('sine', 190, 95, 0.05, 0.08);
  }
  land(impact: number): void {
    if (!this.ready('land', 0.05)) return;
    const k = Math.min(1, impact / 24);
    this.tone('sine', 150 - 40 * k, 42, 0.12 + 0.16 * k, 0.12 + 0.34 * k);
    this.hiss(700, 160, 0.1 + 0.12 * k, 0.08 + 0.2 * k);
  }
  skid(): void {
    if (this.ready('skid', 0.2)) this.hiss(1500, 500, 0.28, 0.17);
  }
  trick(trick: Trick): void {
    if (!this.ready(trick, 0.04)) return;
    switch (trick) {
      case 'jump':
        this.hiss(500, 1300, 0.13, 0.14);
        this.tone('sine', 240, 460, 0.12, 0.1);
        break;
      case 'flip':
        this.hiss(700, 2400, 0.22, 0.16);
        this.tone('sine', 360, 760, 0.18, 0.09);
        break;
      case 'longjump':
      case 'dashjump':
        this.hiss(500, 2600, 0.3, 0.24);
        this.tone('sine', 220, 660, 0.24, 0.13);
        break;
      case 'dash':
        this.hiss(500, 4200, 0.2, 0.36);
        this.tone('sine', 110, 50, 0.2, 0.26);
        break;
      case 'slide':
        this.hiss(1700, 700, 0.42, 0.17);
        break;
      case 'dive':
        this.hiss(2600, 500, 0.35, 0.17);
        break;
      case 'roll':
        this.hiss(500, 220, 0.3, 0.24);
        break;
      case 'vault':
        this.tone('triangle', 320, 190, 0.07, 0.17);
        this.hiss(900, 2200, 0.16, 0.13);
        break;
      case 'walljump':
        this.tone('sine', 260, 560, 0.13, 0.15);
        this.hiss(1800, 800, 0.09, 0.2);
        break;
      case 'climb':
      case 'mantle':
        this.hiss(1100, 480, 0.12, 0.15);
        break;
      case 'lantern': {
        const n = 4 + (this.chain++ % 5);
        [n, n + 2, n + 5].forEach((s, i) => this.tone('sine', note(s), note(s), 0.55, 0.13, i * 0.04));
        this.hiss(5200, 1800, 0.25, 0.15);
        break;
      }
    }
  }
  mote(streak: number): void {
    if (this.ready('mote', 0.03)) this.tone('sine', note(5 + (streak % 12)), note(5 + (streak % 12)), 0.13, 0.05);
  }
  fell(): void {
    this.chain = 0;
    if (this.ready('fell', 0.3)) this.tone('sine', 420, 60, 0.45, 0.2);
  }
  gate(last: boolean): void {
    if (this.ready('gate', 0.2)) (last ? [0, 2, 4, 5, 7, 9] : [4, 7]).forEach((n, i) => this.tone('triangle', note(n), note(n), last ? 0.7 : 0.3, 0.12, i * 0.08));
  }
  bound(): void {
    if (this.ready('bound', 0.2)) [0, 4, 5].forEach((n, i) => this.tone('sine', note(n), note(n), 0.6, 0.16, i * 0.09));
  }
  fizzle(): void {
    if (this.ready('fizzle', 0.05)) this.tone('triangle', 240, 150, 0.12, 0.09);
  }
  tap(): void {
    if (this.ready('tap', 0.05)) this.tone('triangle', 660, 520, 0.06, 0.08);
  }
}
