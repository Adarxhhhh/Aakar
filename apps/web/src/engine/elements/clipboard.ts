/**
 * What copying puts on the clipboard, and the strict reading of it back (section 4.4). The clipboard
 * is outside the app's control, so everything in it is checked like a file from a stranger.
 */
import { z } from 'zod';
import { toBase64 } from '../base64.ts';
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

/** What an element says, for pasting elsewhere as plain text. */
const wordsOf = (element: Element): string | string[] => {
  if (element.type === 'text') return element.originalText;
  return element.type === 'frame' ? element.name : [];
};

/** The chosen elements with their labels and whatever chosen frames hold, in the order given. */
export function withDependants(all: readonly Element[], ids: readonly string[]): Element[] {
  const chosen = new Set(ids);
  for (const element of all) {
    if (element.frameId && chosen.has(element.frameId)) chosen.add(element.id);
  }
  for (const element of all) {
    if (element.type === 'text' && element.containerId && chosen.has(element.containerId)) {
      chosen.add(element.id);
    }
  }
  return all.filter((element) => chosen.has(element.id));
}

/** What goes into a picture: the whole board, or the chosen elements with all that belongs to them. */
export function exportElements(all: readonly Element[], ids: readonly string[] | null): Element[] {
  const chosen = ids ? withDependants(all, ids) : [...all];
  const frames = new Set(chosen.flatMap((element) => (element.type === 'frame' ? element.id : [])));
  // What is taken out of its frame must not go on being clipped by it.
  return chosen.map((element) =>
    element.frameId && !frames.has(element.frameId) ? { ...element, frameId: null } : element,
  );
}

/** The selection with its labels and whatever its frames hold, bottom first. */
export function copyOf(engine: Engine, ids: readonly string[]): Clipboard | null {
  const elements = withDependants(engine.elements(), ids);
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
