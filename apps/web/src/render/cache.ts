/**
 * One offscreen bitmap per element (section 4.10), so panning a large board only copies pictures.
 * Moving, rotating, reordering or fading an element reuses its bitmap. The theme is not part of the
 * key: dark mode is a CSS filter over the whole canvas.
 */
import type { Element } from '../engine/index.ts';
import { overhang, paintShape, shapeOf, type Shape } from './shapes.ts';

/** Largest single bitmap, and the total kept. Each pixel costs four bytes. */
const MAX_SIDE = 2048;
const MAX_TOTAL = 40_000_000;
/**
 * Bitmaps made per frame. At least a few even when time is up, so there is always headway, and
 * never very many, because the graphics card does part of the work after the clock has stopped.
 * While the zoom is changing almost none are made: they would be out of date a frame later.
 */
const STILL = { atLeast: 10, atMost: 40, budget: 8 };
const ZOOMING = { atLeast: 4, atMost: 8, budget: 2 };
const PLAIN: Shape = { kind: 'plain' };

/** Fields that place an element without changing what its bitmap looks like. */
const PLACEMENT = new Set([
  'x',
  'y',
  'angle',
  'opacity',
  'index',
  'version',
  'versionNonce',
  'updated',
  'groupIds',
  'frameId',
  'boundElements',
  'locked',
  'link',
  'customData',
  'isDeleted',
]);

export function sameAppearance(a: Element, b: Element): boolean {
  if (a === b) return true;
  const left = a as unknown as Record<string, unknown>;
  const right = b as unknown as Record<string, unknown>;
  return Object.keys(left).every((key) => PLACEMENT.has(key) || Object.is(left[key], right[key]));
}

/** Bitmaps are made at steps of √2 and scaled down, so small zoom changes reuse them. */
export const zoomBucket = (scale: number): number => 2 ** (Math.ceil(Math.log2(scale) * 2) / 2);

/**
 * A finished picture is handed over as an ImageBitmap where possible. Browsers keep small canvases
 * in main memory, and copying two thousand of those to the screen is three times too slow.
 */
function makePicture(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const offscreen = typeof OffscreenCanvas === 'function';
  const canvas = offscreen ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // The two context types share every method used for drawing shapes.
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return null;
  paint(ctx);
  return canvas instanceof HTMLCanvasElement ? canvas : canvas.transferToImageBitmap();
}

interface Entry {
  element: Element;
  /** Worked out when first needed, since sketching a shape takes time. */
  shape: Shape | null;
  bucket: number;
  /** Too big for a bitmap, so always drawn straight onto the screen. */
  direct: boolean;
  picture: HTMLCanvasElement | ImageBitmap | null;
  frame: number;
}

export class BitmapCache {
  private readonly entries = new Map<string, Entry>();
  private pixels = 0;
  private frame = 0;
  private deadline = 0;
  private made = 0;
  private limits = STILL;
  private scale: number | null = null;
  /** Set when this frame made do with an old or plain picture, so another frame is wanted. */
  stale = false;

  /** Call once per repaint, with the scale about to be drawn at. */
  beginFrame(scale: number): void {
    this.limits = this.scale === null || this.scale === scale ? STILL : ZOOMING;
    this.scale = scale;
    this.frame++;
    this.made = 0;
    this.deadline = performance.now() + this.limits.budget;
    this.stale = false;
  }

  clear(): void {
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
  }

  /** Draws an element with its top-left corner at the origin, `scale` being device px per scene px. */
  draw(ctx: CanvasRenderingContext2D, element: Element, scale: number): void {
    const bucket = zoomBucket(scale);
    let entry = this.entries.get(element.id);
    if (entry && !sameAppearance(entry.element, element)) {
      this.drop(element.id);
      entry = undefined;
    }
    if (!entry) entry = { element, shape: null, bucket, direct: false, picture: null, frame: 0 };
    else this.entries.delete(element.id);
    // Re-inserting keeps the map in order of last use.
    this.entries.set(element.id, entry);
    entry.element = element;
    entry.frame = this.frame;

    const pad = overhang(element);
    if (!entry.picture || entry.bucket !== bucket) {
      const { atLeast, atMost } = this.limits;
      const late = this.made >= atMost || (this.made >= atLeast && performance.now() > this.deadline);
      if (!late || entry.direct) this.rasterise(entry, bucket, pad);
      else {
        this.stale = true;
        if (!entry.picture) {
          paintShape(ctx, element, PLAIN);
          return;
        }
      }
    }
    const { picture } = entry;
    if (!picture) {
      entry.shape ??= shapeOf(element);
      paintShape(ctx, element, entry.shape);
      return;
    }
    ctx.drawImage(picture, -pad, -pad, picture.width / entry.bucket, picture.height / entry.bucket);
  }

  private rasterise(entry: Entry, bucket: number, pad: number): void {
    const width = Math.ceil((entry.element.width + pad * 2) * bucket);
    const height = Math.ceil((entry.element.height + pad * 2) * bucket);
    this.release(entry);
    entry.bucket = bucket;
    entry.direct = width > MAX_SIDE || height > MAX_SIDE || !this.makeRoom(width * height);
    if (entry.direct) return;
    const shape = (entry.shape ??= shapeOf(entry.element));
    entry.picture = makePicture(width, height, (ctx) => {
      ctx.setTransform(bucket, 0, 0, bucket, pad * bucket, pad * bucket);
      paintShape(ctx, entry.element, shape);
    });
    if (entry.picture) this.pixels += width * height;
    this.made++;
  }

  /** Evicts the least recently used, but never anything this frame has already drawn. */
  private makeRoom(needed: number): boolean {
    for (const [id, entry] of this.entries) {
      if (this.pixels + needed <= MAX_TOTAL) return true;
      if (entry.frame !== this.frame) this.drop(id);
    }
    return this.pixels + needed <= MAX_TOTAL;
  }

  private release(entry: Entry): void {
    const { picture } = entry;
    if (!picture) return;
    this.pixels -= picture.width * picture.height;
    if ('close' in picture) picture.close();
    entry.picture = null;
  }

  private drop(id: string): void {
    const entry = this.entries.get(id);
    if (entry) this.release(entry);
    this.entries.delete(id);
  }
}
