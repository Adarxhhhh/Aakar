/**
 * Dark mode shows stored light-theme colours as `invert(93%) hue-rotate(180deg)` would (section
 * 4.10), so stored colours never change. The canvas works each colour out itself rather than
 * filtering the whole picture, so that images keep their own colours; the text field, which holds
 * nothing but text, uses the CSS filter. A colour picked from the screen is taken back the same way.
 */
import type { Element } from '../engine/index.ts';

const INVERT = 0.93;
/** The colour matrix of hue-rotate(180deg), which is its own inverse. */
const HUE = [
  [-0.574, 1.43, 0.144],
  [0.426, 0.43, 0.144],
  [0.426, 1.43, -0.856],
] as const;

type Channels = [number, number, number];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const rotate = ([r, g, b]: Channels) => HUE.map((row) => row[0] * r + row[1] * g + row[2] * b) as Channels;
const read = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as Channels;
const write = (values: Channels) =>
  `#${values
    .map((v) =>
      Math.round(clamp(v) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** How a stored colour is shown in the dark. Transparency is kept as it is. */
export function toDisplayed(colour: string): string {
  if (colour === 'transparent') return colour;
  const full = colour.length === 4 ? colour.replace(/[0-9a-f]/gi, '$&$&') : colour;
  const inverted = read(full).map((v) => INVERT - (2 * INVERT - 1) * v) as Channels;
  return write(rotate(inverted)) + full.slice(7);
}

/** The stored colour that is shown as `hex`, or the nearest to it. */
export function fromDisplayed(hex: string): string {
  return write(rotate(read(hex)).map((v) => (INVERT - v) / (2 * INVERT - 1)) as Channels);
}

const dimmed = new WeakMap<Element, Element>();
const dimCopies = new WeakSet<Element>();

/** Whether this is an element as the dark theme draws it, for colours that are not its own. */
export const isDimmed = (element: Element): boolean => dimCopies.has(element);

/** The element as the dark theme draws it. Records never change, so each is worked out once. */
export function inTheDark(element: Element): Element {
  let result = dimmed.get(element);
  if (!result) {
    result = {
      ...element,
      strokeColor: toDisplayed(element.strokeColor),
      backgroundColor: toDisplayed(element.backgroundColor),
    };
    dimmed.set(element, result);
    dimCopies.add(result);
  }
  return result;
}
