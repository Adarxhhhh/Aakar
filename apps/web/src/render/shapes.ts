/** How each element looks. Drawing is rough but deterministic: the same seed gives the same wobble. */
import getStroke from 'perfect-freehand';
import { RoughCanvas } from 'roughjs/bin/canvas';
import { RoughGenerator } from 'roughjs/bin/generator';
import type { Drawable, Options } from 'roughjs/bin/core';
import {
  ACROSS,
  bulge,
  curveSegments,
  endDirection,
  FRAME_NAME,
  isCurved,
  type Element,
  type ElementOf,
  type Point,
} from '../engine/index.ts';
import { arrowhead, CANVAS } from './arrowheads.ts';
import { isDimmed, toDisplayed } from './darkMode.ts';
import { fontOf } from './fonts.ts';

const HEAD = 16;

/** Beyond this size a sketchy outline and fill cost far too much to compute, so it is drawn plainly. */
const HUGE = 20_000;

export type Shape =
  { kind: 'rough'; drawables: Drawable[] } | { kind: 'ink'; outline: number[][] } | { kind: 'plain' };

const generator = new RoughGenerator();

const dashes = (element: Element): number[] | undefined => {
  if (element.strokeStyle === 'dashed') return [8, 8 + element.strokeWidth];
  return element.strokeStyle === 'dotted' ? [1.5, 6 + element.strokeWidth] : undefined;
};

function options(element: Element, filled: boolean): Options {
  const dashed = element.strokeStyle !== 'solid';
  const size = Math.max(element.width, element.height);
  const opts: Options = {
    // Zero would make rough.js pick a random seed on every draw.
    seed: element.seed || 1,
    stroke: element.strokeColor,
    strokeWidth: dashed ? element.strokeWidth + 0.5 : element.strokeWidth,
    roughness: size < 20 ? element.roughness / 2 : element.roughness,
    fillStyle: element.fillStyle,
    fillWeight: element.strokeWidth / 2,
    // Never more than a few hundred hatch lines, however large the shape.
    hachureGap: Math.max(element.strokeWidth * 4, size / 400),
    preserveVertices: element.roughness < 2,
    disableMultiStroke: dashed,
  };
  const dash = dashes(element);
  if (dash) opts.strokeLineDash = dash;
  if (filled && element.backgroundColor !== 'transparent') opts.fill = element.backgroundColor;
  return opts;
}

/** An outline through the corners, each one rounded by up to `radius`. */
function roundedPath(corners: readonly Point[], radius: number): string {
  const towards = (from: Point, to: Point): string => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const t = Math.min(radius, length / 2) / length;
    return `${from[0] + (to[0] - from[0]) * t} ${from[1] + (to[1] - from[1]) * t}`;
  };
  const parts = corners.map((corner, i) => {
    const before = corners[(i + corners.length - 1) % corners.length]!;
    const after = corners[(i + 1) % corners.length]!;
    return `${i ? 'L' : 'M'} ${towards(corner, before)} Q ${corner[0]} ${corner[1]} ${towards(corner, after)}`;
  });
  return `${parts.join(' ')} Z`;
}

const curvePath = (points: readonly Point[], closed: boolean): string => {
  const parts = curveSegments(points).map(([, b, c, d]) => `C ${b.join(' ')} ${c.join(' ')} ${d.join(' ')}`);
  return `M ${points[0]!.join(' ')} ${parts.join(' ')}${closed ? ' Z' : ''}`;
};

function heads(element: ElementOf<'arrow'>): Drawable[] {
  const { points } = element;
  const curved = isCurved(element);
  const base = { ...options(element, false), roughness: element.roughness / 2 };
  return (['start', 'end'] as const).flatMap((end) => {
    const kind = end === 'start' ? element.startArrowhead : element.endArrowhead;
    if (!kind) return [];
    const [tip, next] = end === 'start' ? [points[0]!, points[1]!] : [points.at(-1)!, points.at(-2)!];
    // A short arrow gets a smaller head, so the head never swallows it.
    const reach = Math.hypot(tip[0] - next[0], tip[1] - next[1]);
    const size = Math.max(6, Math.min(HEAD, reach / 2)) + element.strokeWidth;
    // An open head is filled with the page's colour, to hide the line running into it.
    const canvas = isDimmed(element) ? toDisplayed(CANVAS) : CANVAS;
    return arrowhead(generator, kind, tip, endDirection(points, curved, end), size, base, canvas);
  });
}

const radiusOf = ({ roundness, width, height }: Element) => (roundness ? Math.min(width, height) * 0.25 : 0);

function rectangleDrawable(element: Element): Drawable {
  const { width: w, height: h } = element;
  const radius = radiusOf(element);
  const rounded = element.roundness?.type === 'adaptive' ? Math.min(radius, 32) : radius;
  if (!rounded) return generator.rectangle(0, 0, w, h, options(element, true));
  const corners: Point[] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  return generator.path(roundedPath(corners, rounded), options(element, true));
}

function diamondDrawable(element: Element): Drawable {
  const { width: w, height: h } = element;
  const radius = radiusOf(element);
  const corners: [number, number][] = [
    [w / 2, 0],
    [w, h / 2],
    [w / 2, h],
    [0, h / 2],
  ];
  return radius
    ? generator.path(roundedPath(corners, radius / 2), options(element, true))
    : generator.polygon(corners, options(element, true));
}

function pathDrawables(element: ElementOf<'line'> | ElementOf<'arrow'>): Drawable[] {
  const points = element.points.map(([x, y]): [number, number] => [x, y]);
  if (points.length < 2) return [];
  const closed = element.type === 'line' && element.polygon;
  const opts = options(element, closed);
  let body: Drawable;
  if (isCurved(element)) body = generator.path(curvePath(points, closed), opts);
  else body = closed ? generator.polygon(points, opts) : generator.linearPath(points, opts);
  return element.type === 'arrow' ? [body, ...heads(element)] : [body];
}

function roughDrawables(element: Element): Drawable[] {
  const { width: w, height: h } = element;
  switch (element.type) {
    case 'rectangle':
      return [rectangleDrawable(element)];
    case 'diamond':
      return [diamondDrawable(element)];
    case 'ellipse':
      return [generator.ellipse(w / 2, h / 2, w, h, { ...options(element, true), curveFitting: 1 })];
    case 'line':
    case 'arrow':
      return pathDrawables(element);
    default:
      return [];
  }
}

function inkOutline(element: ElementOf<'freedraw'>): number[][] {
  const input = element.points.map(([x, y], i) =>
    element.simulatePressure ? [x, y] : [x, y, element.pressures[i] ?? 0.5],
  );
  return getStroke(input, {
    size: element.strokeWidth * 4,
    thinning: 0.6,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: element.simulatePressure,
    last: true,
  });
}

export function shapeOf(element: Element): Shape {
  if (element.type === 'freedraw') return { kind: 'ink', outline: inkOutline(element) };
  if (Math.max(element.width, element.height) > HUGE) return { kind: 'plain' };
  return { kind: 'rough', drawables: roughDrawables(element) };
}

/** Room needed around the element's box for stroke width, wobble and arrowheads. */
export function overhang(element: Element): number {
  return 14 + element.strokeWidth * 4 + bulge(element);
}

/** One stroke or fill of a sketched shape, as SVG describes it. */
export interface Outline {
  d: string;
  stroke?: { colour: string; width: number; dash?: number[] };
  fill?: string;
  /** How overlapping parts of a fill count, chosen as the canvas painter chooses it. */
  evenOdd?: boolean;
}

/** A sketched shape as path data, matching what the canvas paints. */
export function outlinesOf(drawables: readonly Drawable[]): Outline[] {
  return drawables.flatMap(({ shape, sets, options: o }) =>
    sets.map((set): Outline => {
      const d = generator.opsToPath(set);
      if (set.type === 'fillPath') {
        return { d, fill: o.fill, evenOdd: shape === 'curve' || shape === 'polygon' || shape === 'path' };
      }
      if (set.type === 'fillSketch') {
        const width = o.fillWeight < 0 ? o.strokeWidth / 2 : o.fillWeight;
        return { d, stroke: { colour: o.fill!, width } };
      }
      return { d, stroke: { colour: o.stroke, width: o.strokeWidth, dash: o.strokeLineDash } };
    }),
  );
}

const painters = new WeakMap<object, RoughCanvas>();

type Shade = (colour: string) => string;

function paintText(ctx: CanvasRenderingContext2D, element: ElementOf<'text'>): void {
  ctx.fillStyle = element.strokeColor;
  ctx.font = fontOf(element.fontFamily, element.fontSize);
  // The middle of each line box, which is where the text editor puts it too.
  ctx.textBaseline = 'middle';
  ctx.textAlign = element.textAlign;
  const x = element.width * ACROSS[element.textAlign];
  const lineHeight = element.fontSize * element.lineHeight;
  element.text.split('\n').forEach((line, i) => ctx.fillText(line, x, (i + 0.5) * lineHeight));
  ctx.textAlign = 'start';
}

function paintFrame(ctx: CanvasRenderingContext2D, element: ElementOf<'frame'>, shade: Shade): void {
  ctx.strokeStyle = shade('#868e96');
  ctx.lineWidth = 1;
  ctx.strokeRect(0, 0, element.width, element.height);
  ctx.fillStyle = shade('#495057');
  ctx.font = fontOf(2, FRAME_NAME.size);
  ctx.textBaseline = 'bottom';
  ctx.fillText(element.name, 0, -4);
}

/** Marks the place of a picture that is still being decoded, or has been lost. */
function paintMissing(ctx: CanvasRenderingContext2D, element: Element, shade: Shade): void {
  ctx.strokeStyle = shade('#868e96');
  ctx.strokeRect(0, 0, element.width, element.height);
}

function paintInk(ctx: CanvasRenderingContext2D, element: Element, outline: number[][]): void {
  if (!outline.length) return;
  ctx.beginPath();
  ctx.moveTo(outline[0]![0]!, outline[0]![1]!);
  for (let i = 0; i < outline.length; i++) {
    const [x, y] = outline[i] as [number, number];
    const [nx, ny] = outline[(i + 1) % outline.length] as [number, number];
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.closePath();
  ctx.fillStyle = element.strokeColor;
  ctx.fill();
}

function plainPath(ctx: CanvasRenderingContext2D, element: Element): void {
  const { width: w, height: h } = element;
  if (element.type === 'line' || element.type === 'arrow' || element.type === 'freedraw') {
    for (const [x, y] of element.points) ctx.lineTo(x, y);
  } else if (element.type === 'ellipse') {
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (element.type === 'diamond') {
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w, h / 2);
    ctx.lineTo(w / 2, h);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
  } else ctx.rect(0, 0, w, h);
}

function paintPlain(ctx: CanvasRenderingContext2D, element: Element): void {
  ctx.strokeStyle = element.strokeColor;
  ctx.lineWidth = element.strokeWidth;
  ctx.beginPath();
  plainPath(ctx, element);
  if (element.backgroundColor !== 'transparent' && element.type !== 'freedraw') {
    ctx.fillStyle = element.backgroundColor;
    // Hatching leaves gaps, so a paler wash stands in for it.
    const alpha = ctx.globalAlpha;
    if (element.fillStyle !== 'solid') ctx.globalAlpha = alpha * 0.6;
    ctx.fill();
    ctx.globalAlpha = alpha;
  }
  ctx.stroke();
}

function paintRough(ctx: CanvasRenderingContext2D, drawables: Drawable[]): void {
  const painter = painters.get(ctx.canvas) ?? new RoughCanvas(ctx.canvas as HTMLCanvasElement);
  painters.set(ctx.canvas, painter);
  for (const drawable of drawables) painter.draw(drawable);
}

/**
 * Draws an element with its top-left corner at the origin and no rotation. `shade` recolours what
 * has a fixed colour of its own, for the dark theme.
 */
export function paintShape(
  ctx: CanvasRenderingContext2D,
  element: Element,
  shape: Shape,
  shade: Shade = (colour) => colour,
): void {
  if (element.type === 'text') paintText(ctx, element);
  else if (element.type === 'frame') paintFrame(ctx, element, shade);
  else if (element.type === 'image') paintMissing(ctx, element, shade);
  else if (shape.kind === 'ink') paintInk(ctx, element, shape.outline);
  else if (shape.kind === 'plain') paintPlain(ctx, element);
  else paintRough(ctx, shape.drawables);
}
