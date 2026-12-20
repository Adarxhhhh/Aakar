/** Where the text field sits over the canvas while text is being typed (section 4.6). */
import {
  ACROSS,
  arrowLabelRoom,
  FRAME_NAME,
  roomInside,
  rotate,
  type Element,
  type ElementOf,
  type FontFamily,
} from '../engine/index.ts';
import { toScreen, type Viewport } from '../render/viewport.ts';

export interface TextBox {
  id: string;
  value: string;
  /** The centre, in CSS pixels from the canvas's top-left corner. */
  x: number;
  y: number;
  /** In scene units; the field is scaled by `zoom`. */
  width: number;
  height: number;
  angle: number;
  zoom: number;
  fontSize: number;
  fontFamily: FontFamily;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
  colour: string;
  opacity: number;
  wrap: boolean;
  /** Select everything on opening, so that typing replaces it. */
  replace: boolean;
  /** Enter finishes, since there is only one line. */
  singleLine?: boolean;
}

/** The text's own width, or the room its shape or arrow gives it. */
function fieldWidth(text: ElementOf<'text'>, container: Element | undefined, wrap: boolean): number {
  if (!container) return text.width + (wrap ? 0 : text.fontSize);
  if (container.type === 'arrow') return arrowLabelRoom(container, text);
  return roomInside(container.type, container.width);
}

export function textBox(
  text: ElementOf<'text'>,
  container: Element | undefined,
  viewport: Viewport,
  replace: boolean,
): TextBox {
  const line = text.fontSize * text.lineHeight;
  const wrap = Boolean(container) || !text.autoResize;
  const width = fieldWidth(text, container, wrap);
  // A field wider than its text grows away from the side the text is aligned to.
  const side = 1 - ACROSS[text.textAlign] * 2;
  const dx = container ? 0 : (side * (width - text.width)) / 2;
  // One spare line below, so that nothing is cut off while the shape catches up.
  const [ox, oy] = rotate([dx, line / 2], [0, 0], text.angle);
  const [x, y] = toScreen(viewport, [text.x + text.width / 2 + ox, text.y + text.height / 2 + oy]);
  return {
    id: text.id,
    value: text.originalText,
    x,
    y,
    width,
    height: text.height + line,
    angle: text.angle,
    zoom: viewport.zoom,
    fontSize: text.fontSize,
    fontFamily: text.fontFamily,
    lineHeight: text.lineHeight,
    align: text.textAlign,
    colour: text.strokeColor,
    opacity: text.opacity / 100,
    wrap,
    replace,
  };
}

/** The field over a frame's name. */
export function nameBox(frame: ElementOf<'frame'>, viewport: Viewport): TextBox {
  const height = FRAME_NAME.room;
  const width = Math.max(180, frame.width);
  const [x, y] = toScreen(viewport, [frame.x + width / 2, frame.y - height / 2]);
  return {
    id: frame.id,
    value: frame.name,
    x,
    y,
    width,
    height,
    angle: 0,
    zoom: viewport.zoom,
    fontSize: FRAME_NAME.size,
    fontFamily: 2,
    lineHeight: 1.25,
    align: 'left',
    colour: '#495057',
    opacity: 1,
    wrap: false,
    replace: true,
    singleLine: true,
  };
}
