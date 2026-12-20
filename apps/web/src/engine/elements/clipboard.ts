/**
 * What copying puts on the clipboard, and the strict reading of it back (section 4.4). The clipboard
 * is outside the app's control, so everything in it is checked like a file from a stranger.
 */
import { z } from 'zod';
import type { Engine } from '../engine.ts';
import { LIMITS } from './schema.ts';
import type { Element } from './types.ts';
import { parseElement } from './validate.ts';

/** Pictures travel as base64, so this allows for a few large ones. */
const MAX_LENGTH = 50 * 1024 * 1024;
const MARK = 'aakar/clipboard';

const envelope = z.strictObject({
  type: z.literal(MARK),
  version: z.literal(1),
  elements: z.array(z.unknown()).max(LIMITS.elements),
  files: z.array(z.strictObject({ id: z.string().max(64), data: z.string() })).max(1000),
});

export interface Clipboard {
  elements: Element[];
  /** Pictures as base64, still to be checked by whoever decodes them. */
  files: { id: string; data: string }[];
  /** The words on the elements, for pasting into other programs. */
  words: string;
  /** The custom format's text. */
  json: string;
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCodePoint(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

/** What an element says, for pasting elsewhere as plain text. */
const wordsOf = (element: Element): string | string[] => {
  if (element.type === 'text') return element.originalText;
  return element.type === 'frame' ? element.name : [];
};

/** The selection with its labels and whatever its frames hold, bottom first. */
export function copyOf(engine: Engine, ids: readonly string[]): Clipboard | null {
  const chosen = new Set(ids);
  const all = engine.elements();
  for (const element of all) {
    if (element.frameId && chosen.has(element.frameId)) chosen.add(element.id);
  }
  for (const element of all) {
    if (element.type === 'text' && element.containerId && chosen.has(element.containerId)) {
      chosen.add(element.id);
    }
  }
  const elements = all.filter((element) => chosen.has(element.id));
  if (!elements.length) return null;
  const files = [...new Set(elements.flatMap((e) => (e.type === 'image' ? e.fileId : [])))].flatMap((id) => {
    const file = engine.file(id);
    return file ? [{ id, data: toBase64(file.data) }] : [];
  });
  const words = elements.flatMap(wordsOf).join('\n');
  return { elements, files, words, json: JSON.stringify({ type: MARK, version: 1, elements, files }) };
}

/** Null for anything that is not wholly a valid clipboard of this app. */
export function readClipboard(json: string): Clipboard | null {
  if (json.length > MAX_LENGTH) return null;
  try {
    const { elements, files } = envelope.parse(JSON.parse(json));
    const parsed = elements.map(parseElement);
    if (!parsed.length || new Set(parsed.map((e) => e.id)).size !== parsed.length) return null;
    return { elements: parsed, files, words: '', json };
  } catch {
    return null;
  }
}
