/** Viewport maths (section 4.3). A scene point appears on screen at (scene + scroll) × zoom. */
import type { Box, Point } from '../engine/index.ts';

export interface Viewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
/** Panning stops here, well inside the range the engine accepts for coordinates. */
const MAX_SCROLL = 5e6;

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
const clampScroll = (value: number): number => Math.min(MAX_SCROLL, Math.max(-MAX_SCROLL, value));

export const toScreen = ({ scrollX, scrollY, zoom }: Viewport, [x, y]: Point): Point => [
  (x + scrollX) * zoom,
  (y + scrollY) * zoom,
];

export const toScene = ({ scrollX, scrollY, zoom }: Viewport, [x, y]: Point): Point => [
  x / zoom - scrollX,
  y / zoom - scrollY,
];

/** Moves the content by a distance in screen pixels. */
export const panBy = (viewport: Viewport, dx: number, dy: number): Viewport => ({
  ...viewport,
  scrollX: clampScroll(viewport.scrollX + dx / viewport.zoom),
  scrollY: clampScroll(viewport.scrollY + dy / viewport.zoom),
});

/** Changes the zoom while the scene point under `screen` stays where it is. */
export function zoomAt(viewport: Viewport, screen: Point, zoom: number): Viewport {
  const next = clampZoom(zoom);
  const [x, y] = toScene(viewport, screen);
  return {
    zoom: next,
    scrollX: clampScroll(screen[0] / next - x),
    scrollY: clampScroll(screen[1] / next - y),
  };
}

/** The part of the scene on screen. */
export function visibleBox(viewport: Viewport, width: number, height: number): Box {
  const [x, y] = toScene(viewport, [0, 0]);
  return { x, y, width: width / viewport.zoom, height: height / viewport.zoom };
}

/** Centres a box on screen, zoomed to fit with a margin, but no closer than `maxZoom`. */
export function fitBox(box: Box, width: number, height: number, maxZoom: number): Viewport {
  const margin = 48;
  const fit = Math.min(
    (width - margin * 2) / Math.max(box.width, 1),
    (height - margin * 2) / Math.max(box.height, 1),
  );
  const zoom = clampZoom(Math.min(maxZoom, fit));
  return {
    zoom,
    scrollX: clampScroll(width / zoom / 2 - (box.x + box.width / 2)),
    scrollY: clampScroll(height / zoom / 2 - (box.y + box.height / 2)),
  };
}
