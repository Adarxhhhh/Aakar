/**
 * The `@font-face` rules an SVG needs to look the same elsewhere: only the faces its words use, and
 * only the parts of them that cover those words, each carried inside the file.
 */
import { toBase64, type Element } from '../engine/index.ts';
import { badgeOf, chipsOf } from './decorations.ts';
import { FONTS } from './fonts.ts';

const unquoted = (name: string) => name.trim().replace(/^["']|["']$/g, '');

const familyOf = (stack: string) => unquoted(stack.split(',')[0]!);

/** The code points written in each family. */
export function lettersUsed(elements: readonly Element[]): Map<string, Set<number>> {
  const used = new Map<string, Set<number>>();
  const add = (stack: string, text: string) => {
    if (!text) return;
    const family = familyOf(stack);
    const letters = used.get(family) ?? new Set<number>();
    for (const letter of text) letters.add(letter.codePointAt(0)!);
    used.set(family, letters);
  };
  for (const element of elements) {
    if (element.type === 'text') add(FONTS[element.fontFamily], element.text);
    if (element.type === 'frame') add(FONTS[2], element.name);
    add(
      FONTS[2],
      chipsOf(element)
        .map((chip) => chip.text)
        .join(''),
    );
    add(FONTS[2], badgeOf(element)?.text ?? '');
  }
  return used;
}

/** Whether a `unicode-range` such as `U+0000-00FF, U+4??` takes in any of the letters. */
export function covers(range: string, letters: ReadonlySet<number>): boolean {
  if (!range.trim()) return true;
  return range.split(',').some((part) => {
    const [from = '', to] = part.trim().slice(2).split('-');
    const low = Number.parseInt(from.replaceAll('?', '0'), 16);
    const high = Number.parseInt(to ?? from.replaceAll('?', 'F'), 16);
    return [...letters].some((letter) => letter >= low && letter <= high);
  });
}

async function face(rule: CSSFontFaceRule, family: string, base: string): Promise<string> {
  const property = (name: string) => rule.style.getPropertyValue(name);
  const source = /url\(\s*["']?([^"')]+)/.exec(property('src'))?.[1];
  if (!source) return '';
  const response = await fetch(new URL(source, base));
  if (!response.ok) throw new Error('Font unavailable');
  const data = toBase64(new Uint8Array(await response.arrayBuffer()));
  const range = property('unicode-range');
  const limit = range ? `unicode-range:${range};` : '';
  return (
    `@font-face{font-family:'${family}';` +
    `font-weight:${property('font-weight') || 'normal'};` +
    `src:url(data:font/woff2;base64,${data}) format('woff2');` +
    `${limit}}`
  );
}

/** Reads the rules from the page's own style sheets, where the bundled faces are declared. */
export async function fontFaces(elements: readonly Element[]): Promise<string> {
  const used = lettersUsed(elements);
  const faces: Promise<string>[] = [];
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = unquoted(rule.style.getPropertyValue('font-family'));
      const letters = used.get(family);
      if (!letters || !covers(rule.style.getPropertyValue('unicode-range'), letters)) continue;
      faces.push(face(rule, family, sheet.href ?? document.baseURI));
    }
  }
  return (await Promise.all(faces)).join('');
}
