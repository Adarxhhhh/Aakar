/** The static canvas: grid, elements and whatever is being drawn. A pure function of its input. */
import {
  boundsOf,
  boxContains,
  boxesOverlap,
  GRID,
  type Box,
  type Element,
  type ElementOf,
} from '../engine/index.ts';
import type { BitmapCache } from './cache.ts';
import { inTheDark, toDisplayed } from './darkMode.ts';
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
  /** The text being typed, which the editor on top of the canvas shows instead. */
  editing: string | null;
  /** The page colour as shown, for the patch behind an arrow's label. */
  background: string;
  /** Clear the line under an arrow's label instead, for a picture whose background comes after. */
  punch?: boolean;
  dark?: boolean;
  /** What the eraser has passed over. */
  erasing?: ReadonlySet<string>;
  /** A decoded picture, once it is ready. */
  picture?: (fileId: string) => CanvasImageSource | undefined;
}

/** How strongly something about to be erased still shows. */
const FADED = 0.25;

function paintGrid(ctx: CanvasRenderingContext2D, frame: Frame): void {
  const { viewport, width, height } = frame;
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
  ctx.strokeStyle = frame.dark ? toDisplayed('#e4e6e9') : '#e4e6e9';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/**
 * The part of an arrow's line that its label covers, measured from the label's corner. Only as tall
 * as the letters, so a parallel arrow beside it stays whole.
 */
export function labelGap(label: ElementOf<'text'>): Box {
  const lead = (label.fontSize * (label.lineHeight - 1)) / 2;
  return { x: -4, y: lead, width: label.width + 8, height: label.height - lead * 2 };
}

/** A label is drawn straight after what it is bound to, whatever its own place in the order. */
export function labelsAmong(elements: readonly Element[]) {
  const containers = new Set(elements.map((element) => element.id));
  const labels = new Map<string, Element>();
  const bound = new Set<Element>();
  for (const element of elements) {
    if (element.type !== 'text' || !element.containerId || !containers.has(element.containerId)) continue;
    labels.set(element.containerId, element);
    bound.add(element);
  }
  return { labels, bound };
}

/**
 * Returns true when another repaint is wanted to sharpen bitmaps left over from another zoom.
 * Without a cache everything is drawn in full, as an exported picture needs.
 */
export function paintScene(ctx: CanvasRenderingContext2D, frame: Frame, cache: BitmapCache | null): boolean {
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
  cache?.beginFrame(scale);

  const place = (element: Element, paint: () => void) => {
    const [x, y] = toScreen(viewport, [element.x + element.width / 2, element.y + element.height / 2]);
    ctx.setTransform(scale, 0, 0, scale, x * dpr, y * dpr);
    if (element.angle) ctx.rotate(element.angle);
    ctx.translate(-element.width / 2, -element.height / 2);
    const owner = element.type === 'text' ? element.containerId : null;
    const doomed = frame.erasing?.has(element.id) || (owner && frame.erasing?.has(owner));
    ctx.globalAlpha = (element.opacity / 100) * (doomed ? FADED : 1);
    paint();
  };

  const frames = new Map(
    elements.flatMap((element) => (element.type === 'frame' ? [[element.id, element]] : [])),
  );
  /** Draws what `paint` draws, hiding the parts of a child that stick out of its frame. */
  const within = (element: Element, paint: () => void) => {
    const holder = element.frameId ? frames.get(element.frameId) : undefined;
    if (!holder || boxContains(holder, boundsOf(element))) return paint();
    const [x, y] = toScreen(viewport, [holder.x, holder.y]);
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.beginPath();
    ctx.rect(x, y, holder.width * viewport.zoom, holder.height * viewport.zoom);
    ctx.clip();
    paint();
    ctx.restore();
  };

  const look = frame.dark ? inTheDark : (element: Element) => element;
  const shade = frame.dark ? toDisplayed : undefined;

  const paintPicture = (element: Element & { type: 'image' }) => {
    const source = frame.picture?.(element.fileId);
    if (!source) return paintShape(ctx, element, { kind: 'plain' }, shade);
    const [sx, sy] = element.scale;
    // A negative scale is a mirrored picture.
    ctx.translate(sx < 0 ? element.width : 0, sy < 0 ? element.height : 0);
    ctx.scale(sx < 0 ? -1 : 1, sy < 0 ? -1 : 1);
    ctx.drawImage(source, 0, 0, element.width, element.height);
  };

  const { labels, bound } = labelsAmong(elements);
  const draw = (element: Element) => {
    if (element.id === frame.editing || !boxesOverlap(wide, boundsOf(element))) return;
    const tiny = cache !== null && Math.max(element.width, element.height) * viewport.zoom < TINY;
    within(element, () =>
      place(element, () => {
        // Pictures are bitmaps already, and a frame's name may run past its box.
        if (element.type === 'image') paintPicture(element);
        else if (element.type === 'frame' || (tiny && element.type !== 'text')) {
          paintShape(ctx, look(element), { kind: 'plain' }, shade);
        } else if (cache) cache.draw(ctx, look(element), scale);
        else paintShape(ctx, look(element), shapeOf(look(element)), shade);
      }),
    );
  };

  for (const element of elements) {
    if (bound.has(element)) continue;
    draw(element);
    const label = labels.get(element.id);
    if (!label) continue;
    // On an arrow the label gets a patch of canvas, so the line never strikes through it.
    if (element.type === 'arrow' && label.type === 'text' && boxesOverlap(wide, boundsOf(label))) {
      within(label, () =>
        place(label, () => {
          ctx.globalAlpha = 1;
          ctx.fillStyle = frame.punch ? '#000' : frame.background;
          if (frame.punch) ctx.globalCompositeOperation = 'destination-out';
          const gap = labelGap(label);
          ctx.fillRect(gap.x, gap.y, gap.width, gap.height);
          ctx.globalCompositeOperation = 'source-over';
        }),
      );
    }
    draw(label);
  }
  // The draft changes on every move, so caching it would be wasted work.
  if (draft) place(draft, () => paintShape(ctx, look(draft), shapeOf(look(draft)), shade));

  ctx.globalAlpha = 1;
  return cache?.stale ?? false;
}
