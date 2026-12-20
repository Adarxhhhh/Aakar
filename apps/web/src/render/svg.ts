/**
 * An SVG of some elements (section 12.5), looking as the canvas draws them. All text goes through one
 * escaping function, since the words on a board may have come from anyone's file.
 */
import {
  ACROSS,
  boundsOf,
  boxContains,
  FRAME_NAME,
  toBase64,
  type Element,
  type ElementOf,
  type FileData,
} from '../engine/index.ts';
import { exportBox } from './area.ts';
import { CANVAS } from './arrowheads.ts';
import { inTheDark, toDisplayed } from './darkMode.ts';
import {
  BADGE_RADIUS,
  badgeOf,
  CHIP_FONT,
  CHIP_HEIGHT,
  chipsOf,
  componentShape,
  ICON_SIZE,
  iconOf,
} from './decorations.ts';
import { FONTS } from './fonts.ts';
import { labelGap, labelsAmong } from './scene.ts';
import { outlinesOf, shapeOf, ZONE, type Outline } from './shapes.ts';

export interface SvgOptions {
  background: string | null;
  dark: boolean;
  /** `@font-face` rules that carry the faces the text uses. */
  fonts?: string;
}

/** Characters XML cannot hold at all, even escaped. */
const UNWRITABLE = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export const escapeXml = (text: string): string =>
  text.replace(UNWRITABLE, '').replace(/[&<>"]/g, (character) => ENTITIES[character]!);

type Attributes = Record<string, string | number | undefined>;

const number = (value: number) => Math.round(value * 100) / 100;

function tag(name: string, attributes: Attributes, children = ''): string {
  const written = Object.entries(attributes)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(
      ([key, value]) => ` ${key}="${escapeXml(String(typeof value === 'number' ? number(value) : value))}"`,
    )
    .join('');
  return children ? `<${name}${written}>${children}</${name}>` : `<${name}${written}/>`;
}

const path = ({ d, stroke, fill, evenOdd }: Outline) =>
  tag('path', {
    d,
    fill: fill ?? 'none',
    'fill-rule': evenOdd ? 'evenodd' : undefined,
    stroke: stroke?.colour,
    'stroke-width': stroke?.width,
    'stroke-dasharray': stroke?.dash?.join(' '),
  });

function inkPath(element: Element, outline: number[][]): string {
  if (!outline.length) return '';
  const parts = outline.map((point, i) => {
    const [x, y] = point as [number, number];
    const [nx, ny] = outline[(i + 1) % outline.length] as [number, number];
    return `Q ${number(x)} ${number(y)} ${number((x + nx) / 2)} ${number((y + ny) / 2)}`;
  });
  const d = `M ${number(outline[0]![0]!)} ${number(outline[0]![1]!)} ${parts.join(' ')} Z`;
  return tag('path', { d, fill: element.strokeColor });
}

/** A shape too large to sketch, drawn plainly as the canvas draws it. */
function plain(element: Element): string {
  const { width: w, height: h } = element;
  const paint: Attributes = {
    fill: element.backgroundColor === 'transparent' ? 'none' : element.backgroundColor,
    'fill-opacity': element.fillStyle === 'solid' ? undefined : 0.6,
    stroke: element.strokeColor,
    'stroke-width': element.strokeWidth,
  };
  if (element.type === 'ellipse') {
    return tag('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, ...paint });
  }
  if (element.type === 'line' || element.type === 'arrow') {
    return tag('polyline', { points: element.points.map((point) => point.join(',')).join(' '), ...paint });
  }
  if (element.type === 'diamond') {
    return tag('polygon', { points: `${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`, ...paint });
  }
  return tag('rect', { width: w, height: h, ...paint });
}

const ANCHOR = { left: 'start', center: 'middle', right: 'end' } as const;

const words = (attributes: Attributes, text: string) =>
  tag('text', { 'xml:space': 'preserve', ...attributes }, escapeXml(text));

function text(element: ElementOf<'text'>): string {
  const lineHeight = element.fontSize * element.lineHeight;
  return element.text
    .split('\n')
    .map((line, i) =>
      words(
        {
          x: element.width * ACROSS[element.textAlign],
          y: (i + 0.5) * lineHeight,
          fill: element.strokeColor,
          'font-family': FONTS[element.fontFamily],
          'font-size': element.fontSize,
          'text-anchor': ANCHOR[element.textAlign],
          'dominant-baseline': 'central',
        },
        line,
      ),
    )
    .join('');
}

function picture(element: ElementOf<'image'>, file: FileData | undefined, shade: (c: string) => string) {
  const { width, height, scale } = element;
  if (!file) return tag('rect', { width, height, fill: 'none', stroke: shade('#868e96') });
  const [sx, sy] = scale;
  const flip =
    `translate(${sx < 0 ? width : 0} ${sy < 0 ? height : 0}) ` +
    `scale(${sx < 0 ? -1 : 1} ${sy < 0 ? -1 : 1})`;
  return tag('image', {
    width,
    height,
    preserveAspectRatio: 'none',
    transform: sx < 0 || sy < 0 ? flip : undefined,
    href: `data:${file.mimeType};base64,${toBase64(file.data)}`,
  });
}

function decorations(element: Element, shade: (c: string) => string): string {
  const ink = element.strokeColor;
  const page = shade(CANVAS);
  const small = {
    fill: ink,
    'font-family': FONTS[2],
    'font-size': CHIP_FONT,
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
  };
  const icon = iconOf(element);
  const drawn = icon
    ? tag('path', {
        d: icon.d,
        transform: `translate(${number(icon.x)} ${number(icon.y)}) scale(${number(ICON_SIZE / 24)})`,
        fill: 'none',
        stroke: ink,
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    : '';
  const chips = chipsOf(element).map(
    ({ text, x, y, width }) =>
      tag('rect', { x, y, width, height: CHIP_HEIGHT, fill: page, stroke: ink, 'stroke-width': 1 }) +
      words({ x: x + width / 2, y: y + CHIP_HEIGHT / 2, ...small }, text),
  );
  const badge = badgeOf(element);
  if (!badge) return drawn + chips.join('');
  const [x, y] = badge.at;
  const upright = element.angle ? ` rotate(${number((-element.angle * 180) / Math.PI)})` : '';
  const numbered = tag(
    'g',
    { transform: `translate(${number(x)} ${number(y)})${upright}` },
    tag('circle', { r: BADGE_RADIUS, fill: page, stroke: ink, 'stroke-width': 1 }) +
      words({ x: 0, y: 0, ...small }, badge.text),
  );
  return drawn + chips.join('') + numbered;
}

function frameBox(element: ElementOf<'frame'>, shade: (c: string) => string): string {
  const { width, height, name } = element;
  const zone = componentShape(element) === 'zone';
  return (
    tag('rect', {
      width,
      height,
      fill: zone ? shade(ZONE.tint) : 'none',
      'fill-opacity': zone ? ZONE.strength : undefined,
      stroke: shade('#868e96'),
      'stroke-width': 1,
      'stroke-dasharray': zone ? ZONE.dash.join(' ') : undefined,
    }) +
    words(
      { x: 0, y: -4, fill: shade('#495057'), 'font-family': FONTS[2], 'font-size': FRAME_NAME.size },
      name,
    )
  );
}

export function drawSvg(
  elements: readonly Element[],
  files: readonly FileData[],
  { background, dark, fonts }: SvgOptions,
): string {
  const box = exportBox(elements);
  const shade = dark ? toDisplayed : (colour: string) => colour;
  const look = dark ? inTheDark : (element: Element) => element;
  const pictures = new Map(files.map((file) => [file.id, file]));
  const frames = new Map(
    elements.flatMap((element) => (element.type === 'frame' ? [[element.id, element]] : [])),
  );
  const definitions: string[] = [];
  const clipped = new Set<string>();

  const body = (element: Element): string => {
    if (element.type === 'text') return text(element);
    if (element.type === 'frame') return frameBox(element, shade);
    if (element.type === 'image') return picture(element, pictures.get(element.fileId), shade);
    const shape = shapeOf(element);
    if (shape.kind === 'ink') return inkPath(element, shape.outline);
    if (shape.kind === 'plain') return plain(element);
    const behind = (shape.behind ?? []).map(({ offset, drawables }) =>
      tag('g', { transform: `translate(${offset} ${-offset})` }, outlinesOf(drawables).map(path).join('')),
    );
    return behind.join('') + outlinesOf(shape.drawables).map(path).join('') + decorations(element, shade);
  };

  /** Turned and moved into place, and clipped by its frame where it sticks out. */
  const place = (element: Element): string => {
    const shown = look(element);
    const { x, y, width, height, angle } = element;
    const turn = angle ? ` rotate(${number((angle * 180) / Math.PI)})` : '';
    const placed = tag(
      'g',
      {
        transform: `translate(${number(x + width / 2)} ${number(y + height / 2)})${turn} translate(${number(-width / 2)} ${number(-height / 2)})`,
        opacity: element.opacity < 100 ? element.opacity / 100 : undefined,
        'stroke-linecap': 'butt',
      },
      body(shown),
    );
    const holder = element.frameId ? frames.get(element.frameId) : undefined;
    if (!holder || boxContains(holder, boundsOf(element))) return placed;
    if (!clipped.has(holder.id)) {
      clipped.add(holder.id);
      const area = { x: holder.x, y: holder.y, width: holder.width, height: holder.height };
      definitions.push(tag('clipPath', { id: `frame-${holder.id}` }, tag('rect', area)));
    }
    return tag('g', { 'clip-path': `url(#frame-${holder.id})` }, placed);
  };

  /** Leaves a gap in an arrow where its label sits, whatever lies behind. */
  const gapped = (arrow: Element, label: ElementOf<'text'>, drawn: string): string => {
    const gap = labelGap(label);
    definitions.push(
      tag(
        'mask',
        { id: `gap-${arrow.id}`, maskUnits: 'userSpaceOnUse', ...box },
        tag('rect', { ...box, fill: '#fff' }) +
          tag('rect', { ...gap, x: label.x + gap.x, y: label.y + gap.y, fill: '#000' }),
      ),
    );
    return tag('g', { mask: `url(#gap-${arrow.id})` }, drawn);
  };

  const { labels, bound } = labelsAmong(elements);
  const content = elements
    .filter((element) => !bound.has(element))
    .map((element) => {
      const label = labels.get(element.id);
      if (!label) return place(element);
      const drawn = place(element);
      const cut = element.type === 'arrow' && label.type === 'text';
      return (cut ? gapped(element, label, drawn) : drawn) + place(label);
    })
    .join('');

  const inside =
    (fonts ? tag('style', {}, escapeXml(fonts).replaceAll('&quot;', '"')) : '') +
    (definitions.length ? tag('defs', {}, definitions.join('')) : '') +
    (background ? tag('rect', { ...box, fill: shade(background) }) : '') +
    content;

  return tag(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: [box.x, box.y, box.width, box.height].map(number).join(' '),
      width: box.width,
      height: box.height,
    },
    inside,
  );
}
