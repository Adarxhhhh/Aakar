/** The interactive canvas: selection, handles, guides and the drag box (section 4.10). */
import { corners, type Box, type Element, type Guide, type Point } from '../engine/index.ts';
import type { Surface } from './scene.ts';
import { toScreen, type Viewport } from './viewport.ts';

const GUIDE = '#d6336c';

export interface Overlay extends Surface {
  accent: string;
  selected: readonly Element[];
  hover: Element | undefined;
  /** The box around the selection, with its handle positions in scene coordinates. */
  outline: readonly Point[] | null;
  handles: readonly { id: string; at: Point }[];
  /** Shapes an arrow end would take hold of. */
  binding: readonly Element[];
  marquee: Box | null;
  guides: readonly Guide[];
  /** A mark on each element's corner for the step it was drawn in. */
  marks?: readonly { at: Point; colour: string; number: number }[];
  /** What feedback points at. */
  spotlight?: { elements: readonly Element[]; strength: number };
  /** Numbered pins at the top right of what feedback is about. */
  pins?: readonly { at: Point; shift: number; number: number; dim: boolean }[];
  /** The laser pointer's path, with how faded each point is. */
  laser?: readonly { at: Point; age: number; starts: boolean }[];
}

const LASER = '#e03131';

/** Radius of each round handle; the rest are square. */
const DOTS: Partial<Record<string, number>> = { rotate: 4.5, point: 5, mid: 3.5, segment: 4.5, connect: 4.5 };

function trace(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  points: readonly Point[],
  closed = true,
): void {
  ctx.beginPath();
  for (const point of points) ctx.lineTo(...(toScreen(viewport, point) as [number, number]));
  if (closed) ctx.closePath();
  ctx.stroke();
}

const MARK = 14;

/** A number in a coloured edge, so that colour is not the only thing that tells steps apart. */
function paintMarks(ctx: CanvasRenderingContext2D, { viewport, marks = [] }: Overlay): void {
  ctx.save();
  ctx.font = 'bold 9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  for (const { at, colour, number } of marks) {
    const [x, y] = toScreen(viewport, at);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - MARK / 2, y - MARK / 2, MARK, MARK);
    ctx.strokeStyle = colour;
    ctx.strokeRect(x - MARK / 2, y - MARK / 2, MARK, MARK);
    ctx.fillStyle = '#000000';
    ctx.fillText(String(number), x, y + 0.5);
  }
  ctx.restore();
}

/** Lights up a shape that an arrow end would take hold of. */
function paintBinding(ctx: CanvasRenderingContext2D, { viewport, accent }: Overlay, element: Element): void {
  const { x, y, width: w, height: h, angle, type } = element;
  const [cx, cy] = toScreen(viewport, [x + w / 2, y + h / 2]);
  // Just outside the shape, where the arrow will stop.
  const [a, b] = [(w / 2) * viewport.zoom + 4, (h / 2) * viewport.zoom + 4];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  if (type === 'ellipse') ctx.ellipse(0, 0, a, b, 0, 0, Math.PI * 2);
  else if (type === 'diamond') {
    ctx.moveTo(0, -b - 2);
    ctx.lineTo(a + 2, 0);
    ctx.lineTo(0, b + 2);
    ctx.lineTo(-a - 2, 0);
    ctx.closePath();
  } else ctx.rect(-a, -b, a * 2, b * 2);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

function paintOutlines(ctx: CanvasRenderingContext2D, overlay: Overlay): void {
  const { viewport, selected, outline } = overlay;
  ctx.strokeStyle = overlay.accent;
  ctx.lineWidth = 1;
  if (overlay.hover) trace(ctx, viewport, corners(overlay.hover));
  // Several elements are outlined one by one, and so is a locked one, which has no handle box.
  const pointed = overlay.handles.some((handle) => handle.id === 'point');
  if (!pointed && (selected.length > 1 || !outline)) {
    for (const element of selected) trace(ctx, viewport, corners(element));
  }
  if (!outline) return;
  ctx.setLineDash(selected.length > 1 ? [4, 4] : []);
  trace(ctx, viewport, outline);
  ctx.setLineDash([]);
}

function paintHandles(ctx: CanvasRenderingContext2D, { viewport, handles, accent }: Overlay): void {
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  for (const { id, at } of handles) {
    const [x, y] = toScreen(viewport, at);
    const radius = DOTS[id];
    ctx.beginPath();
    if (radius) ctx.arc(x, y, radius, 0, Math.PI * 2);
    else ctx.rect(x - 4, y - 4, 8, 8);
    // Connector dots are filled, so they read as something to pull from.
    ctx.fillStyle = id === 'connect' ? accent : '#ffffff';
    ctx.fill();
    ctx.stroke();
  }
}

function paintMarquee(ctx: CanvasRenderingContext2D, { viewport, marquee, accent }: Overlay): void {
  if (!marquee) return;
  const { x, y, width: w, height: h } = marquee;
  const [sx, sy] = toScreen(viewport, [x, y]);
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = accent;
  ctx.fillRect(sx, sy, w * viewport.zoom, h * viewport.zoom);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  ctx.strokeRect(sx, sy, w * viewport.zoom, h * viewport.zoom);
}

function paintGuides(ctx: CanvasRenderingContext2D, { viewport, guides }: Overlay): void {
  ctx.strokeStyle = GUIDE;
  ctx.lineWidth = 1;
  for (const guide of guides) {
    trace(ctx, viewport, [guide.from, guide.to], false);
    if (guide.kind !== 'gap') continue;
    // Ticks across each end mark the gaps that are equal.
    const across: Point = guide.from[1] === guide.to[1] ? [0, 4] : [4, 0];
    for (const end of [guide.from, guide.to]) {
      const [x, y] = toScreen(viewport, end);
      ctx.beginPath();
      ctx.moveTo(x - across[0], y - across[1]);
      ctx.lineTo(x + across[0], y + across[1]);
      ctx.stroke();
    }
  }
}

function paintLaser(ctx: CanvasRenderingContext2D, { viewport, laser = [] }: Overlay): void {
  if (!laser.length) return;
  ctx.strokeStyle = LASER;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (let i = 0; i < laser.length; i++) {
    const point = laser[i]!;
    const from = point.starts ? point : (laser[i - 1] ?? point);
    ctx.globalAlpha = 1 - point.age;
    ctx.beginPath();
    ctx.moveTo(...(toScreen(viewport, from.at) as [number, number]));
    ctx.lineTo(...(toScreen(viewport, point.at) as [number, number]));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
}

/** A thick ring just outside each element, so that it shows round a shape of any colour. */
function paintSpotlight(ctx: CanvasRenderingContext2D, { viewport, spotlight, accent }: Overlay): void {
  if (!spotlight?.elements.length) return;
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.globalAlpha = spotlight.strength;
  for (const element of spotlight.elements) {
    const [first, ...rest] = corners(element).map((point) => toScreen(viewport, point));
    const points = [first!, ...rest];
    const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
    const cy = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x + Math.sign(x - cx) * 7, y + Math.sign(y - cy) * 7);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

const PIN = 10;

/** A round pin with its number; a dashed ring and no fill say that its element is gone. */
function paintPins(ctx: CanvasRenderingContext2D, { viewport, pins = [], accent }: Overlay): void {
  if (!pins.length) return;
  ctx.save();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { at, shift, number, dim } of pins) {
    const [x, y] = toScreen(viewport, at);
    ctx.beginPath();
    ctx.arc(x + shift, y, PIN, 0, Math.PI * 2);
    ctx.globalAlpha = dim ? 0.6 : 1;
    ctx.fillStyle = dim ? '#ffffff' : accent;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.setLineDash(dim ? [3, 2] : []);
    ctx.strokeStyle = dim ? '#6b6b73' : '#ffffff';
    ctx.stroke();
    ctx.fillStyle = dim ? '#6b6b73' : '#ffffff';
    ctx.fillText(String(number), x + shift, y + 0.5);
  }
  ctx.restore();
}

export function paintOverlay(ctx: CanvasRenderingContext2D, overlay: Overlay): void {
  const { width, height, dpr } = overlay;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  for (const element of overlay.binding) paintBinding(ctx, overlay, element);
  paintSpotlight(ctx, overlay);
  paintOutlines(ctx, overlay);
  paintHandles(ctx, overlay);
  paintMarquee(ctx, overlay);
  paintGuides(ctx, overlay);
  paintLaser(ctx, overlay);
  paintMarks(ctx, overlay);
  paintPins(ctx, overlay);
}
