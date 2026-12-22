/**
 * Two fingers on a touch screen: they pan and zoom the board together (section 13.7), and while they are down, and
 * until the last one lifts, nothing is drawn. Kept apart from the page so that it can be tested without one.
 */
import type { Point } from '../engine/index.ts';

export interface PinchChange {
  /** How much further apart the fingers are than they were: above 1 zooms in. */
  factor: number;
  /** Where the fingers' middle is now, which the zoom is about. */
  at: Point;
  /** How far the middle has moved. */
  dx: number;
  dy: number;
}

const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export class Pinch {
  private readonly touches = new Map<number, Point>();
  /** The two fingers that count; a third is only held. */
  private pair: [number, number] | null = null;
  private last: { gap: number; at: Point } | null = null;
  /** After a pinch, the fingers still down are not a new gesture. */
  private spent = false;

  /** True while two fingers are down, and after, until every finger is up. */
  get blocked(): boolean {
    return this.pair !== null || this.spent;
  }

  /** A finger went down. Returns true if it starts or joins a pinch, so the board should not treat it as a press. */
  down(id: number, at: Point): boolean {
    this.touches.set(id, at);
    if (!this.pair && this.touches.size === 2 && !this.spent) {
      const [first, second] = [...this.touches.keys()] as [number, number];
      this.pair = [first, second];
      this.last = this.measure();
    }
    return this.blocked;
  }

  /** A finger moved. Returns what the two fingers did, or null if this one is not part of the pinch. */
  move(id: number, at: Point): PinchChange | null {
    if (!this.touches.has(id)) return null;
    this.touches.set(id, at);
    if (!this.pair?.includes(id) || !this.last) return null;
    const now = this.measure();
    if (!now) return null;
    const { last } = this;
    this.last = now;
    // Fingers that touch have no gap to scale by.
    const factor = last.gap > 1 && now.gap > 1 ? now.gap / last.gap : 1;
    return { factor, at: now.at, dx: now.at[0] - last.at[0], dy: now.at[1] - last.at[1] };
  }

  /** A finger lifted, or the browser took it away. */
  up(id: number): void {
    this.touches.delete(id);
    if (this.pair?.includes(id)) {
      this.pair = null;
      this.last = null;
      this.spent = true;
    }
    if (this.touches.size === 0) this.spent = false;
  }

  /** The window lost its fingers, as when the tab is left with some down. */
  reset(): void {
    this.touches.clear();
    this.pair = null;
    this.last = null;
    this.spent = false;
  }

  private measure(): { gap: number; at: Point } | null {
    const [a, b] = (this.pair ?? []).map((id) => this.touches.get(id));
    return a && b ? { gap: gap(a, b), at: middle(a, b) } : null;
  }
}
