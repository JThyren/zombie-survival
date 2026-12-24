import type { Caster } from '../gestures/caster';
import type { Runebook } from '../gestures/runebook';
import { DEFAULT_FEEL, type Command, type Feel } from '../motion/runner';
import { drawRuneIcon } from '../render/strokes';
import { $, el } from '../ui/dom';
import { MOVE_INFO, MOVES } from './moves';
import type { SandboxSave } from './store';

const SECTIONS = ['Hurdles', 'Gaps', 'Flip gap', 'Wall run', 'Two walls', 'Climb', 'Ramp', 'Chimney', 'Lanterns', 'Long drop', 'Pillars', 'Last stretch'];

const SLIDERS: { key: keyof Feel; name: string; unit: string; min: number; max: number; step: number }[] = [
  { key: 'speed', name: 'Running speed', unit: 'm/s', min: 5, max: 15, step: 0.5 },
  { key: 'grip', name: 'Grip', unit: '', min: 15, max: 120, step: 1 },
  { key: 'jump', name: 'Jump height', unit: 'm', min: 1, max: 5, step: 0.1 },
  { key: 'gravity', name: 'Gravity', unit: '', min: 12, max: 50, step: 1 },
  { key: 'airControl', name: 'Steering in the air', unit: '', min: 0, max: 60, step: 1 },
  { key: 'dash', name: 'Dash speed', unit: 'm/s', min: 15, max: 40, step: 1 },
  { key: 'wallRun', name: 'Wall run time', unit: 's', min: 0.4, max: 3, step: 0.05 },
  { key: 'flow', name: 'Extra speed from flow', unit: '%', min: 0, max: 1, step: 0.05 },
];

const PRESETS: Record<string, Feel> = {
  Standard: DEFAULT_FEEL,
  Heavy: { speed: 8.5, grip: 38, jump: 2, gravity: 38, airControl: 14, dash: 23, wallRun: 1, flow: 0.55 },
  Floaty: { speed: 9, grip: 50, jump: 3.2, gravity: 20, airControl: 34, dash: 24, wallRun: 1.8, flow: 0.35 },
  Wild: { speed: 12, grip: 85, jump: 3, gravity: 34, airControl: 40, dash: 33, wallRun: 1.7, flow: 0.5 },
};

interface Actions {
  close(): void;
  restart(gate: number): void;
  watch(): void;
  redraw(id: Command): Promise<void>;
  changed(): void;
  slow(on: boolean): void;
  tap(): void;
}

export class Menu {
  private readonly inputs = new Map<string, () => void>();
  private slow = false;

  constructor(
    private readonly save: SandboxSave,
    private readonly book: Runebook<Command>,
    private readonly caster: Caster<Command>,
    private readonly act: Actions,
  ) {
    $('menu').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) act.tap();
    });
    $('resume').onclick = () => act.close();
    $('restart').onclick = () => act.restart(0);
    $('watch').onclick = () => act.watch();

    $('sections').append(
      ...SECTIONS.map((name, i) => {
        const b = el('button', { type: 'button', textContent: name });
        b.onclick = () => act.restart(i);
        return b;
      }),
    );
    const yard = el('button', { type: 'button', textContent: 'Free yard' });
    yard.onclick = () => act.restart(-1);
    $('sections').append(yard);

    this.choice('opt-view', () => save.view, (v) => (save.view = v as SandboxSave['view']));
    this.choice('opt-stick', () => save.stick, (v) => (save.stick = v as SandboxSave['stick']));
    this.choice('opt-sound', () => (save.sound ? 'on' : 'off'), (v) => (save.sound = v === 'on'));
    this.choice('opt-slow', () => (this.slow ? 'on' : 'off'), (v) => act.slow((this.slow = v === 'on')));

    $('presets').append(
      ...Object.entries(PRESETS).map(([name, feel]) => {
        const b = el('button', { type: 'button', textContent: name });
        b.dataset.preset = name;
        b.onclick = () => {
          Object.assign(save.feel, feel);
          this.refresh();
          act.changed();
        };
        return b;
      }),
    );
    for (const s of SLIDERS) {
      this.slider(s, () => save.feel[s.key], (v) => (save.feel[s.key] = v));
    }
    this.slider({ key: 'distance', name: 'Camera distance', unit: '×', min: 0.6, max: 1.8, step: 0.05 }, () => save.distance, (v) => (save.distance = v));
    $('copy').onclick = () => void this.copy();
  }

  open(): void {
    this.refresh();
    $('copy-text').hidden = true;
    $('menu').hidden = false;
    $('menu').scrollTop = 0;
  }

  close(): void {
    $('menu').hidden = true;
  }

  private refresh(): void {
    for (const update of this.inputs.values()) update();
    for (const b of $('presets').querySelectorAll('button')) {
      const feel = PRESETS[b.dataset.preset!];
      b.setAttribute('aria-pressed', String(SLIDERS.every((s) => Math.abs(feel[s.key] - this.save.feel[s.key]) < 1e-6)));
    }
    $('move-list').replaceChildren(
      ...MOVES.map((id) => {
        const info = MOVE_INFO[id];
        const icon = el('canvas');
        drawRuneIcon(icon, this.book.shape(id), info.color, 52);
        const redraw = el('button', { type: 'button', textContent: 'Redraw' });
        redraw.setAttribute('aria-label', `Redraw ${info.name}`);
        redraw.onclick = () => void this.act.redraw(id).then(() => this.refresh());
        const when = this.caster.instant(id) ? '' : ' Happens when you lift your finger.';
        return el('li', {}, icon, el('div', {}, el('b', { textContent: info.name }), el('p', { textContent: info.blurb + when })), redraw);
      }),
    );
  }

  private choice(id: string, get: () => string, set: (value: string) => void): void {
    const buttons = [...$(id).querySelectorAll('button')];
    const update = (): void => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === get())));
    for (const b of buttons) {
      b.onclick = () => {
        set(b.dataset.value!);
        update();
        this.act.changed();
      };
    }
    this.inputs.set(id, update);
  }

  private slider(s: { key: string; name: string; unit: string; min: number; max: number; step: number }, get: () => number, set: (value: number) => void): void {
    const input = el('input', { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step), id: `feel-${s.key}` });
    const value = el('output');
    const show = (): void => {
      const v = get();
      value.textContent = s.unit === '%' ? `${Math.round(v * 100)}%` : `${+v.toFixed(2)}${s.unit ? ` ${s.unit}` : ''}`;
    };
    const update = (): void => {
      input.value = String(get());
      show();
    };
    input.oninput = () => {
      set(Number(input.value));
      show();
      for (const b of $('presets').querySelectorAll('button')) b.setAttribute('aria-pressed', 'false');
    };
    input.onchange = () => {
      this.refresh();
      this.act.changed();
    };
    const label = el('label', { htmlFor: input.id }, s.name, value);
    $('sliders').append(el('div', {}, label, input));
    this.inputs.set(input.id, update);
  }

  /** The numbers as text, to paste back into the conversation. */
  private async copy(): Promise<void> {
    const { feel, view, distance } = this.save;
    const text = `Feel: ${SLIDERS.map((s) => `${s.key} ${+feel[s.key].toFixed(2)}`).join(', ')}, camera ${view} ${+distance.toFixed(2)}`;
    const box = $<HTMLTextAreaElement>('copy-text');
    box.value = text;
    box.hidden = false;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Embedded pages often may not use the clipboard directly, but may copy a selection.
      box.select();
      copied = document.execCommand('copy');
    }
    $('copy').textContent = copied ? 'Copied' : 'Copy the text below';
    setTimeout(() => ($('copy').textContent = 'Copy these settings'), 2500);
  }
}
