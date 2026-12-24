import type { RuneId } from './game/runes';
import { note, Synth } from './synth';

export class Sound extends Synth {
  private streak = 0;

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
