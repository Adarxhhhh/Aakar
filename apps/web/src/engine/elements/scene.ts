import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { EngineError } from '../errors.ts';
import { boundsOf } from '../geometry/bounds.ts';
import { FRAME_NAME } from '../geometry/frame.ts';
import { SpatialGrid } from '../geometry/grid.ts';
import { bulge } from '../geometry/path.ts';
import { repairReferences } from './repair.ts';
import { LIMITS } from './schema.ts';
import type { Element } from './types.ts';
import { parseElement } from './validate.ts';

/** Freezes an element and everything in it, so no caller can change it behind the store's back. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Fractional indices order by code unit, never by locale. */
const byCodeUnit = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};
const byIndex = (a: Element, b: Element) => byCodeUnit(a.index, b.index) || byCodeUnit(a.id, b.id);

const isOrderKey = (key: string): boolean => {
  try {
    generateKeyBetween(key, null);
    return true;
  } catch {
    return false;
  }
};

/** Holds the records, their z-order and the spatial index. Deleted elements stay, marked as such. */
export class Scene {
  readonly grid = new SpatialGrid();
  /** Kept to hand, so that looking for frames never means looking through everything. */
  readonly frames = new Set<string>();
  private readonly records = new Map<string, Element>();
  private order: string[] | null = null;
  private cache: readonly Element[] | null = null;

  get size(): number {
    return this.records.size;
  }

  get(id: string): Element | undefined {
    return this.records.get(id);
  }

  /** Every record, deleted ones included, bottom first. */
  all(): readonly Element[] {
    this.order ??= [...this.records.values()].sort(byIndex).map((element) => element.id);
    this.cache ??= this.order.map((id) => this.records.get(id)!);
    return this.cache;
  }

  /** New keys above everything that has ever been placed. */
  keysOnTop(count: number): string[] {
    return generateNKeysBetween(this.all().at(-1)?.index ?? null, null, count);
  }

  put(element: Element): void {
    const previous = this.records.get(element.id);
    if (!previous || previous.index !== element.index) this.order = null;
    this.cache = null;
    this.records.set(element.id, deepFreeze(element));
    if (element.type === 'frame' && !element.isDeleted) this.frames.add(element.id);
    else this.frames.delete(element.id);
    if (element.isDeleted) this.grid.remove(element.id);
    else {
      const { x, y, width, height } = boundsOf(element);
      const spill = bulge(element);
      // A frame's name stands above it and can be clicked too.
      const above = element.type === 'frame' ? FRAME_NAME.room : 0;
      this.grid.set(element.id, {
        x: x - spill,
        y: y - spill - above,
        width: width + spill * 2,
        height: height + spill * 2 + above,
      });
    }
  }

  /**
   * Builds a scene from stored or imported data: every element is checked, and bad z-order and
   * dangling references are repaired.
   */
  static from(input: readonly unknown[]): Scene {
    if (input.length > LIMITS.elements) throw new EngineError('Too many elements');
    const parsed = input.map(parseElement);
    const ids = new Set(parsed.map((element) => element.id));
    if (ids.size !== parsed.length) throw new EngineError('Two elements share an id');
    const elements = repairReferences(parsed);
    const indices = new Set(elements.map((element) => element.index));
    const broken = indices.size !== elements.length || ![...indices].every(isOrderKey);
    const keys = broken ? generateNKeysBetween(null, null, elements.length) : null;
    const scene = new Scene();
    elements.forEach((element, i) => scene.put(keys ? { ...element, index: keys[i]! } : element));
    return scene;
  }
}
