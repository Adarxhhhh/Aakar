/** The static canvas: grid, elements and whatever is being drawn. A pure function of its input. */
import { boundsOf, boxesOverlap, GRID, type Element } from '../engine/index.ts';
import type { BitmapCache } from './cache.ts';
import { paintShape, shapeOf } from './shapes.ts';
import { toScreen, visibleBox, type Viewport } from './viewport.ts';

/** Below this size on screen the sketchiness cannot be seen, and drawing plainly is far quicker. */
const TINY = 32;

export interface Surface {
  viewport: Viewport;
  /** Size in CSS pixels, and device pixels per CSS pixel. */
  width: number;
  height: number;
  dpr: number;
}

export interface Frame extends Surface {
  elements: readonly Element[];
  draft: Element | null;
  grid: boolean;
}

function paintGrid(ctx: CanvasRenderingContext2D, { viewport, width, height }: Surface): void {
  // Coarser when zoomed out, so the lines never crowd into a solid wash.
  let step = GRID;
  while (step * viewport.zoom < 8) step *= 5;
  const box = visibleBox(viewport, width, height);
  ctx.beginPath();
  for (let x = Math.ceil(box.x / step) * step; x <= box.x + box.width; x += step) {
    const [sx] = toScreen(viewport, [x, 0]);
    ctx.moveTo(Math.round(sx) + 0.5, 0);
    ctx.lineTo(Math.round(sx) + 0.5, height);
  }
  for (let y = Math.ceil(box.y / step) * step; y <= box.y + box.height; y += step) {
    const [, sy] = toScreen(viewport, [0, y]);
    ctx.moveTo(0, Math.round(sy) + 0.5);
    ctx.lineTo(width, Math.round(sy) + 0.5);
  }
  ctx.strokeStyle = '#e4e6e9';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Returns true when another repaint is wanted to sharpen bitmaps left over from another zoom. */
export function paintScene(ctx: CanvasRenderingContext2D, frame: Frame, cache: BitmapCache): boolean {
  const { viewport, width, height, dpr, elements, draft } = frame;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (frame.grid) paintGrid(ctx, frame);

  const view = visibleBox(viewport, width, height);
  const margin = 40;
  const wide = {
    x: view.x - margin,
    y: view.y - margin,
    width: view.width + margin * 2,
    height: view.height + margin * 2,
  };
  const scale = viewport.zoom * dpr;
  cache.beginFrame(scale);

  const place = (element: Element, paint: () => void) => {
    const [x, y] = toScreen(viewport, [element.x + element.width / 2, element.y + element.height / 2]);
    ctx.setTransform(scale, 0, 0, scale, x * dpr, y * dpr);
    if (element.angle) ctx.rotate(element.angle);
    ctx.translate(-element.width / 2, -element.height / 2);
    ctx.globalAlpha = element.opacity / 100;
    paint();
  };

  for (const element of elements) {
    if (!boxesOverlap(wide, boundsOf(element))) continue;
    const tiny = Math.max(element.width, element.height) * viewport.zoom < TINY;
    place(element, () => {
      if (tiny && element.type !== 'text') paintShape(ctx, element, { kind: 'plain' });
      else cache.draw(ctx, element, scale);
    });
  }
  // The draft changes on every move, so caching it would be wasted work.
  if (draft) place(draft, () => paintShape(ctx, draft, shapeOf(draft)));

  ctx.globalAlpha = 1;
  return cache.stale;
}
