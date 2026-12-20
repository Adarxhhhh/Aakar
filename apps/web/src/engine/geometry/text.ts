/** Text wrapping and the room a label needs inside its shape (section 4.6). */
import type { Element } from '../elements/types.ts';

export type FontFamily = 1 | 2 | 3;
/** The width of one line. The app measures with the real fonts; tests use a fixed estimate. */
export type Measure = (text: string, fontFamily: FontFamily, fontSize: number) => number;

export const approximateMeasure: Measure = (text, _family, fontSize) => [...text].length * fontSize * 0.5;

export const LABEL_PADDING = 8;
/** A word longer than this is broken and does not widen its shape any further. */
export const LONGEST_WORD = 400;

/** Greedy wrapping at spaces. A word too long for a line is broken between characters. */
export function wrapText(text: string, maxWidth: number, width: (part: string) => number): string[] {
  const space = width(' ');
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line: string | null = null;
    let used = 0;
    for (const word of paragraph.split(' ')) {
      const size = width(word);
      if (line !== null && used + space + size <= maxWidth) {
        line += ` ${word}`;
        used += space + size;
        continue;
      }
      if (line !== null) lines.push(line);
      if (size <= maxWidth) {
        line = word;
        used = size;
        continue;
      }
      line = '';
      used = 0;
      for (const character of word) {
        const step = width(character);
        if (line && used + step > maxWidth) {
          lines.push(line);
          line = '';
          used = 0;
        }
        line += character;
        used += step;
      }
    }
    lines.push(line ?? '');
    return lines;
  });
}

/** How far along its width text of each alignment is anchored. */
export const ACROSS = { left: 0, center: 0.5, right: 1 } as const;

/** How much of a shape's width or height a label may use. */
const share = (type: Element['type']): number => {
  if (type === 'ellipse') return Math.SQRT1_2;
  return type === 'diamond' ? 0.5 : 1;
};

export const roomInside = (type: Element['type'], side: number): number =>
  Math.max(1, side * share(type) - LABEL_PADDING * 2);

/** The side a shape needs so that its label has this much room. */
export const sideFor = (type: Element['type'], room: number): number =>
  Math.ceil((room + LABEL_PADDING * 2) / share(type));
