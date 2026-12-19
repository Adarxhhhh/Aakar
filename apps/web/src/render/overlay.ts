/** The interactive canvas: selection, handles, guides and the drag box (section 4.10). */
import { corners, type Box, type Element, type Guide, type Point } from '../engine/index.ts';
import type { Surface } from './scene.ts';
import { toScreen } from './viewport.ts';

const GUIDE = '#d6336c';

export interface Overlay extends Surface {
  accent: string;
  selected: readonly Element[];
  hover: Element | undefined;
  /** The box around the selection, with its handle positions in scene coordinates. */
  outline: readonly Point[] | null;
  handles: readonly { id: string; at: Point }[];
  marquee: Box | null;
  guides: readonly Guide[];
}

export function paintOverlay(ctx: CanvasRenderingContext2D, overlay: Overlay): void {
  const { viewport, width, height, dpr, accent } = overlay;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const trace = (points: readonly Point[], closed = true) => {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...(toScreen(viewport, point) as [number, number]));
    if (closed) ctx.closePath();
    ctx.stroke();
  };

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1;
  if (overlay.hover) trace(corners(overlay.hover));
  // Several elements are outlined one by one, and so is a locked one, which has no handle box.
  if (overlay.selected.length > 1 || !overlay.outline) {
    for (const element of overlay.selected) trace(corners(element));
  }
  if (overlay.outline) {
    ctx.setLineDash(overlay.selected.length > 1 ? [4, 4] : []);
    trace(overlay.outline);
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  for (const { id, at } of overlay.handles) {
    const [x, y] = toScreen(viewport, at);
    ctx.beginPath();
    if (id === 'rotate') ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    else ctx.rect(x - 4, y - 4, 8, 8);
    ctx.fill();
    ctx.stroke();
  }

  if (overlay.marquee) {
    const { x, y, width: w, height: h } = overlay.marquee;
    const [sx, sy] = toScreen(viewport, [x, y]);
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = accent;
    ctx.fillRect(sx, sy, w * viewport.zoom, h * viewport.zoom);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeRect(sx, sy, w * viewport.zoom, h * viewport.zoom);
  }

  ctx.strokeStyle = GUIDE;
  ctx.lineWidth = 1;
  for (const guide of overlay.guides) {
    trace([guide.from, guide.to], false);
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
