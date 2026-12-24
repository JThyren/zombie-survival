import { PERKS, type Offer } from '../game/perks';
import { CORE_RUNES, RUNE_IDS, RUNES, type RuneId } from '../game/runes';
import { BOON_IDS, BOONS, nextCost, unlockedRunes } from '../game/sanctum';
import type { World } from '../game/world';
import { recognize, toShape } from '../gestures/recognizer';
import type { Runebook } from '../gestures/runebook';
import { drawRuneIcon } from '../render/strokes';
import { storeSave, type Save } from '../save';
import { $, clockText, el } from './dom';
import { Pad } from './pad';

const SCREENS = ['title', 'paused', 'result', 'runes', 'sanctum', 'settings'] as const;
export type ScreenName = (typeof SCREENS)[number];

const PERK_MARKS: Record<string, string> = {
  might: 'M-10 14 L0 -16 L10 14 M-14 4 L14 4',
  haste: 'M-12 -12 L0 0 L-12 12 M2 -12 L14 0 L2 12',
  split: 'M0 16 L0 2 L-13 -14 M0 2 L13 -14 M0 2 L0 -16',
  pierce: 'M-16 0 L16 0 M8 -8 L16 0 L8 8 M-6 -10 L-6 10',
  swift: 'M-15 10 C-6 10 4 6 14 -12 M-12 0 C-6 0 0 -2 6 -10 M-6 16 C4 15 12 8 16 0',
  vigor: 'M0 14 C-22 -2 -12 -18 0 -7 C12 -18 22 -2 0 14 Z',
  focus: 'M0 -15 L4 -4 L15 0 L4 4 L0 15 L-4 4 L-15 0 L-4 -4 Z',
  reach: 'M-14 -10 C-4 -18 14 -10 12 4 C10 16 -6 14 -6 3 C-6 -4 4 -4 4 2',
  afterburn: 'M-2 16 C-16 8 -8 -4 -2 -16 C2 -6 14 -2 10 8 C8 14 4 16 -2 16 Z',
  landing: 'M0 -16 L0 6 M-8 -2 L0 6 L8 -2 M-16 14 L16 14',
  harvest: 'M-12 -14 C10 -16 18 4 4 14 M-12 -14 C0 -8 6 0 4 14 M4 14 L-10 4',
};

function perkIcon(canvas: HTMLCanvasElement, id: string, size: number): void {
  const dpr = Math.min(3, devicePixelRatio || 1);
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const c = canvas.getContext('2d')!;
  c.scale((dpr * size) / 48, (dpr * size) / 48);
  c.translate(24, 24);
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = '#ffd98a';
  c.shadowColor = '#ffb84d';
  c.shadowBlur = 8 * dpr;
  c.lineWidth = 2.4;
  c.stroke(new Path2D(PERK_MARKS[id]));
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Everything that isn't the arena: menus, cards and lists. */
export class Screens {
  private readonly pad = new Pad($<HTMLCanvasElement>('practice-pad'));

  constructor(
    private readonly save: Save,
    private readonly book: Runebook<RuneId>,
    private readonly tick: () => void,
    private readonly redraw: (id: RuneId) => Promise<boolean>,
    private readonly settingsChanged: () => void,
  ) {
    this.pad.onStroke = (points) => {
      const known = this.book.known(RUNE_IDS);
      const match = recognize(toShape(points), known);
      this.pad.color = match ? RUNES[match.id].color : '#ff6f97';
      $('practice-text').textContent = match
        ? `${RUNES[match.id].name}. ${Math.round(Math.min(1, match.score) * 100)}% match.`
        : known.length
          ? 'That is not one of your runes.'
          : 'You have no runes yet. Draw one from the list.';
    };
    this.setUpSettings();
  }

  show(name: ScreenName | null): void {
    for (const id of SCREENS) $(id).hidden = id !== name;
    if (name === 'runes') {
      this.listRunes();
      this.pad.start();
    } else {
      this.pad.stop();
    }
    if (name === 'sanctum') this.listBoons();
    if (name === 'settings') this.showSettings();
    if (name === 'title') {
      const { best, wins } = this.save;
      $('record').textContent = wins
        ? `The king has fallen ${wins === 1 ? 'once' : `${wins} times`}.`
        : best
          ? `Longest run ${clockText(best)}`
          : '';
    }
  }

  // --- Choosing a power ----------------------------------------------------

  choose(offers: Offer[], level: number): Promise<Offer> {
    $('choice-title').textContent = level > 1 ? `Level ${level}. Choose a power` : 'Choose a rune to begin with';
    const cards = $('cards');
    cards.replaceChildren();
    $('choice').hidden = false;
    // Thumbs are already on the glass when this opens, so ignore them briefly.
    const opened = performance.now();
    return new Promise((resolve) => {
      for (const offer of offers) {
        const icon = el('canvas');
        const card = el('button', { type: 'button' }, icon);
        if (offer.kind === 'rune') {
          const info = RUNES[offer.id];
          card.style.setProperty('--tint', info.color);
          drawRuneIcon(icon, this.book.shape(offer.id), info.color, 70);
          card.append(
            el('strong', { textContent: offer.level > 1 ? `${info.name} ${ROMAN[offer.level]}` : info.name }),
            el('em', { textContent: offer.level > 1 ? 'Stronger rune' : 'New rune' }),
            el('span', { textContent: offer.level > 1 ? info.upgrades[offer.level - 2] : info.blurb }),
          );
        } else {
          const info = PERKS[offer.id];
          perkIcon(icon, offer.id, 70);
          card.style.setProperty('--tint', '#ffd98a');
          card.append(
            el('strong', { textContent: info.name }),
            el('em', { textContent: `${offer.level} of ${info.max}` }),
            el('span', { textContent: info.blurb }),
          );
        }
        card.onclick = () => {
          if (performance.now() - opened < 350) return;
          this.tick();
          $('choice').hidden = true;
          resolve(offer);
        };
        cards.append(card);
      }
    });
  }

  // --- During and after a run ----------------------------------------------

  pause(runes: readonly RuneId[]): void {
    $('paused-runes').replaceChildren(
      ...runes.map((id) => {
        const icon = el('canvas');
        drawRuneIcon(icon, this.book.shape(id), RUNES[id].color, 62);
        return el('div', {}, icon, RUNES[id].name);
      }),
    );
    this.show('paused');
  }

  result(world: World, embers: number, record: boolean): void {
    const won = world.over === 'won';
    $('result-title').textContent = won ? 'The Hollow King is dead' : 'The dark took you';
    $('result-text').textContent = won
      ? 'His captured star is free, and the circle is quiet. For tonight.'
      : world.boss
        ? 'You stood before the king. Next time you will know his tricks.'
        : record
          ? 'Your longest run yet.'
          : 'The embers you gathered are still warm.';
    const stat = (name: string, value: string, kind = ''): HTMLElement =>
      el('div', { className: kind }, el('dt', { textContent: name }), el('dd', { textContent: value }));
    $('result-stats').replaceChildren(
      stat('Survived', clockText(world.time)),
      stat('Monsters', String(world.kills)),
      stat('Level', String(world.level)),
      stat('Embers', `+${embers}`, 'embers'),
    );
    this.show('result');
  }

  // --- Runes ---------------------------------------------------------------

  private listRunes(): void {
    $('practice-text').textContent = 'Practise here. Draw any of your runes.';
    const unlocked = unlockedRunes(this.save.boons);
    $('rune-list').replaceChildren(
      ...RUNE_IDS.map((id) => {
        const info = RUNES[id];
        const locked = !!info.locked && !unlocked.has(id);
        const icon = el('canvas');
        drawRuneIcon(icon, this.book.shape(id), locked || !this.book.has(id) ? '#3d6a68' : info.color, 60);
        const button = el('button', { type: 'button', textContent: this.book.has(id) ? 'Redraw' : 'Draw', disabled: locked });
        button.setAttribute('aria-label', `${button.textContent} ${info.name}`);
        button.onclick = async () => {
          this.tick();
          this.pad.stop();
          await this.redraw(id);
          this.show('runes');
        };
        return el(
          'li',
          {},
          icon,
          el(
            'div',
            {},
            el('strong', { textContent: info.name }),
            el('span', { textContent: locked ? 'Locked. Open it in the Sanctum.' : CORE_RUNES.includes(id) ? `${info.blurb} Always with you.` : info.blurb }),
          ),
          button,
        );
      }),
    );
  }

  // --- Sanctum -------------------------------------------------------------

  private listBoons(): void {
    const { save } = this;
    $('purse').textContent = `${save.embers} embers`;
    $('boon-list').replaceChildren(
      ...BOON_IDS.map((id) => {
        const info = BOONS[id];
        const level = save.boons[id] ?? 0;
        const cost = nextCost(id, save.boons);
        const pips = el('div', { className: 'pips' }, ...info.costs.map((_, i) => el('i', { className: i < level ? 'on' : '' })));
        const buy = el('button', {
          type: 'button',
          textContent: cost === null ? 'Done' : String(cost),
          disabled: cost === null || cost > save.embers,
        });
        buy.setAttribute('aria-label', cost === null ? `${info.name} is complete` : `Buy ${info.name} for ${cost} embers`);
        buy.onclick = () => {
          if (cost === null || cost > save.embers) return;
          save.embers -= cost;
          save.boons[id] = level + 1;
          storeSave(save);
          this.tick();
          this.listBoons();
        };
        return el(
          'li',
          {},
          el('div', {}, el('strong', { textContent: info.name }), el('span', { textContent: info.blurb }), pips),
          buy,
        );
      }),
    );
  }

  // --- Settings ------------------------------------------------------------

  private setUpSettings(): void {
    const { settings } = this.save;
    const wire = (id: string, apply: (value: string) => void): void => {
      for (const button of $(id).querySelectorAll('button')) {
        button.onclick = () => {
          apply(button.dataset.value!);
          storeSave(this.save);
          this.settingsChanged();
          this.tick();
          this.showSettings();
        };
      }
    };
    wire('opt-stick', (v) => (settings.stick = v as 'left' | 'right'));
    wire('opt-sound', (v) => (settings.sound = v === 'on'));
    wire('opt-buzz', (v) => (settings.buzz = v === 'on'));

    const reset = $('opt-reset').querySelector('button')!;
    let armed = false;
    reset.onclick = () => {
      if (!armed) {
        armed = true;
        reset.textContent = 'Tap again to erase for good';
        setTimeout(() => {
          armed = false;
          reset.textContent = 'Erase everything';
        }, 4000);
        return;
      }
      armed = false;
      reset.textContent = 'Erased';
      const { save } = this;
      for (const id of RUNE_IDS) delete save.runes[id];
      for (const id of BOON_IDS) delete save.boons[id];
      Object.assign(save, { embers: 0, taught: [], best: 0, wins: 0, runs: 0 });
      storeSave(save);
    };
  }

  private showSettings(): void {
    const { stick, sound, buzz } = this.save.settings;
    const values: [string, string][] = [
      ['opt-stick', stick],
      ['opt-sound', sound ? 'on' : 'off'],
      ['opt-buzz', buzz ? 'on' : 'off'],
    ];
    for (const [id, value] of values) {
      for (const button of $(id).querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.value === value));
      }
    }
  }
}
