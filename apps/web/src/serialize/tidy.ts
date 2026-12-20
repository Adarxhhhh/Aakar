/** Free-form values with their empty parts left out and their keys in a fixed order. */
import type { Notes } from '../files/notes.ts';

/** Undefined for anything that says nothing: a blank string, an empty list or an empty object. */
export function tidy(value: unknown): unknown {
  if (typeof value === 'string') return value.trim() ? value : undefined;
  if (Array.isArray(value)) {
    const items = value.map(tidy).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value)
    .sort(([a], [b]) => Number(a > b) - Number(a < b))
    .flatMap(([key, item]) => {
      const kept = tidy(item);
      return kept === undefined ? [] : [[key, kept] as const];
    });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value };
  delete copy[key];
  return copy;
}

/** Rows as the form leaves them when only the method has been chosen say nothing. */
const said = (notes: Notes): Notes =>
  notes.api
    ? {
        ...notes,
        api: {
          ...notes.api,
          endpoints: notes.api.endpoints.filter((row) => tidy(without(row, 'method')) !== undefined),
        },
      }
    : notes;

/** The notes to send. A deep dive's frame is named by its zone, the element ids meaning nothing. */
export function tidyNotes(notes: Notes, zoneOf: (frameId: string) => string | undefined): Notes {
  const kept = said(notes);
  const topics = kept.deep_dives?.topics.map(({ frameId, ...topic }) => {
    const zone = frameId && zoneOf(frameId);
    return zone ? { ...topic, frameId: zone } : topic;
  });
  const named = topics ? { ...kept, deep_dives: { ...kept.deep_dives, topics } } : kept;
  return (tidy(named) ?? {}) as Notes;
}
