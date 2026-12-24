import type { Move } from '../game/world';
import type { Point } from '../gestures/recognizer';

export interface Stroke {
  points: Point[];
  length: number;
  started: number;
}

const STICK_RADIUS = 52;
const DEAD_ZONE = 7;
/** Share of the screen's width that belongs to the joystick thumb. */
const STICK_ZONE = 0.44;

/**
 * One thumb steers, the other draws. The joystick appears wherever its thumb
 * lands and trails along if the thumb wanders, so nobody has to look for it.
 */
export class Controls {
  side: 'left' | 'right' = 'left';
  enabled = false;
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  stroke: Stroke | null = null;
  onStroke: (stroke: Stroke) => void = () => {};
  onKey: (key: string) => void = () => {};

  private strokeId = -1;
  private readonly keys = new Set<string>();
  /** With a keyboard steering, the mouse can draw anywhere. */
  private keyboard = false;

  constructor(private readonly area: HTMLElement) {
    area.addEventListener('pointerdown', this.down);
    area.addEventListener('pointermove', this.moved);
    area.addEventListener('pointerup', this.up);
    area.addEventListener('pointercancel', this.cancel);
    // iOS ignores touch-action for some gestures; this stops its zoom and loupe.
    area.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    area.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      if (!this.enabled || e.repeat) return;
      if (STEER[key]) {
        this.keyboard = true;
        e.preventDefault();
      }
      this.keys.add(key);
      this.onKey(key);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.release());
  }

  held(key: string): boolean {
    return this.keys.has(key);
  }

  release(): void {
    this.stick = null;
    this.stroke = null;
    this.strokeId = -1;
    this.keys.clear();
  }

  get move(): Move {
    let x = 0;
    let y = 0;
    for (const key of this.keys) {
      x += STEER[key]?.[0] ?? 0;
      y += STEER[key]?.[1] ?? 0;
    }
    if (x || y) {
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    }
    if (!this.stick) return { x: 0, y: 0 };
    const dx = this.stick.x - this.stick.ox;
    const dy = this.stick.y - this.stick.oy;
    const d = Math.hypot(dx, dy);
    if (d < DEAD_ZONE) return { x: 0, y: 0 };
    const push = Math.min(1, (d - DEAD_ZONE) / (STICK_RADIUS * 0.6));
    return { x: (dx / d) * push, y: (dy / d) * push };
  }

  private inStickZone(x: number): boolean {
    const share = x / this.area.clientWidth;
    return this.side === 'left' ? share < STICK_ZONE : share > 1 - STICK_ZONE;
  }

  private at(e: PointerEvent): Point {
    const box = this.area.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private readonly down = (e: PointerEvent): void => {
    if (!this.enabled) return;
    const p = this.at(e);
    try {
      this.area.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone; its up event will still arrive.
    }
    const steers = this.inStickZone(p.x) && !(this.keyboard && e.pointerType === 'mouse');
    if (steers) {
      this.stick = { id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
    } else if (!this.stroke) {
      this.strokeId = e.pointerId;
      this.stroke = { points: [p], length: 0, started: performance.now() };
    }
  };

  private readonly moved = (e: PointerEvent): void => {
    if (!this.enabled) return;
    // A steering thumb held down through a menu picks up where it left off.
    if (!this.stick && e.pointerType === 'touch' && e.pointerId !== this.strokeId && this.inStickZone(this.at(e).x)) this.down(e);
    if (this.stick?.id === e.pointerId) {
      const p = this.at(e);
      this.stick.x = p.x;
      this.stick.y = p.y;
      const dx = p.x - this.stick.ox;
      const dy = p.y - this.stick.oy;
      const over = Math.hypot(dx, dy) - STICK_RADIUS;
      if (over > 0) {
        const d = over + STICK_RADIUS;
        this.stick.ox += (dx / d) * over;
        this.stick.oy += (dy / d) * over;
      }
    } else if (this.stroke && e.pointerId === this.strokeId) {
      // A fast flick can fit inside one frame; the coalesced events keep its path.
      const events = e.getCoalescedEvents?.() ?? [];
      for (const raw of events.length ? events : [e]) {
        const p = this.at(raw);
        const last = this.stroke.points[this.stroke.points.length - 1];
        this.stroke.length += Math.hypot(p.x - last.x, p.y - last.y);
        this.stroke.points.push(p);
      }
    }
  };

  private readonly up = (e: PointerEvent): void => {
    if (this.stick?.id === e.pointerId) this.stick = null;
    if (this.stroke && e.pointerId === this.strokeId) {
      const stroke = this.stroke;
      this.stroke = null;
      this.strokeId = -1;
      this.onStroke(stroke);
    }
  };

  private readonly cancel = (e: PointerEvent): void => {
    if (this.stick?.id === e.pointerId) this.stick = null;
    if (e.pointerId === this.strokeId) {
      this.stroke = null;
      this.strokeId = -1;
    }
  };
}

const STEER: Record<string, [number, number]> = {
  w: [0, -1],
  a: [-1, 0],
  s: [0, 1],
  d: [1, 0],
  arrowup: [0, -1],
  arrowleft: [-1, 0],
  arrowdown: [0, 1],
  arrowright: [1, 0],
};
