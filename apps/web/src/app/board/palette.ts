/** Ten Open Color hues in five shades (section 4.8). */
import openColor from 'open-color/open-color.json';

export const HUES = [
  'gray',
  'red',
  'pink',
  'grape',
  'violet',
  'blue',
  'cyan',
  'green',
  'yellow',
  'orange',
] as const;
const SHADES = [0, 2, 4, 6, 8] as const;

export interface Swatch {
  colour: string;
  name: 'default' | 'transparent' | 'white' | (typeof HUES)[number];
}

const swatch = (name: (typeof HUES)[number], shade: number): Swatch => ({
  name,
  colour: openColor[name][shade]!,
});

/** One row per hue, lightest first. */
export const PALETTE: readonly Swatch[] = HUES.flatMap((hue) => SHADES.map((shade) => swatch(hue, shade)));

export const STROKES: readonly Swatch[] = [
  { name: 'default', colour: '#1e1e1e' },
  swatch('red', 8),
  swatch('green', 8),
  swatch('blue', 8),
  swatch('orange', 8),
];

export const BACKGROUNDS: readonly Swatch[] = [
  { name: 'transparent', colour: 'transparent' },
  swatch('red', 2),
  swatch('green', 2),
  swatch('blue', 2),
  swatch('yellow', 2),
];
