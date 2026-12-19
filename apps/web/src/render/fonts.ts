/** The three bundled text faces (element `fontFamily` 1, 2 and 3), and measuring with them. */
import { approximateMeasure, type FontFamily, type Measure } from '../engine/index.ts';

export const FONTS: Record<FontFamily, string> = {
  1: "'Caveat Variable', cursive",
  2: "'Inter Variable', sans-serif",
  3: "'JetBrains Mono Variable', monospace",
};

export const fontOf = (family: FontFamily, size: number): string => `${size}px ${FONTS[family]}`;

/** Fetches the faces up front, since a canvas does not ask for them until after it has drawn. */
export const loadFonts = (): Promise<unknown> =>
  Promise.all(Object.values(FONTS).map((family) => document.fonts.load(`20px ${family}`))).then(
    () => document.fonts.ready,
  );

export function canvasMeasure(): Measure {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return approximateMeasure;
  return (text, family, size) => {
    ctx.font = fontOf(family, size);
    return ctx.measureText(text).width;
  };
}
