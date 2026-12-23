/**
 * Reading a reply that a chat wrote (sections 10.5 and 11.5). The reply may be wrapped in a fence, have
 * words around it, be pretty-printed, be cut short or come in two parts, so it is read by looking for whole
 * JSON objects and taking each one for what it is. Nothing here trusts what it reads: events go through
 * `cleanEvents` like any other.
 */
import { cleanEvents, type ReviewEvent } from '../review/events.ts';
import { contextOf } from '../review/record.ts';
import type { ReviewInput } from '../serialize/types.ts';

/** A reply is never this long; past it the rest is not read. */
const MOST_TEXT = 2_000_000;

export interface Scanned {
  /** Each top-level object that was valid JSON, in order. */
  objects: unknown[];
  /** Objects that closed but were not valid JSON. */
  unreadable: number;
  /** An object was still open at the end of the text. */
  cut: boolean;
}

/**
 * Finds the top-level `{ ... }` objects in a text. Braces inside strings do not count, and escapes are
 * followed, so that it does not matter where the newlines are. Everything between objects is ignored,
 * which takes care of fences and any words around them.
 */
export function scanObjects(text: string): Scanned {
  const source = text.slice(0, MOST_TEXT);
  const objects: unknown[] = [];
  let unreadable = 0;
  let depth = 0;
  let start = -1;
  const quoted = { inside: false, escaped: false };
  const close = (end: number) => {
    try {
      objects.push(JSON.parse(source.slice(start, end + 1)));
    } catch {
      unreadable++;
    }
  };
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted.inside) stepInString(quoted, char);
    else if (char === '"' && depth > 0) quoted.inside = true;
    else if (char === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (char === '}' && depth > 0) {
      depth--;
      if (depth === 0) close(i);
    }
  }
  return { objects, unreadable, cut: depth > 0 };
}

/** Takes one more character of a quoted string, following an escape, and notes where the string ends. */
function stepInString(state: { inside: boolean; escaped: boolean }, char: string): void {
  if (state.escaped) state.escaped = false;
  else if (char === '\\') state.escaped = true;
  else if (char === '"') state.inside = false;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Events given one to an object, or all of them in a list called `events`. */
function eventsIn(objects: readonly unknown[]): unknown[] {
  return objects.flatMap((one) => {
    if (!isRecord(one)) return [];
    if (Array.isArray(one.events)) return one.events;
    return typeof one.t === 'string' ? [one] : [];
  });
}

export interface Reading {
  /** The events that were read and kept. */
  events: ReviewEvent[];
  /** The steps that were read, in the order they came. */
  found: string[];
  /** The steps asked for that were not read. */
  missing: string[];
  /** What is wrong with the reply, in plain words. Nothing when it can be used as it is. */
  problems: string[];
  /** Whether anything at all that looked like an event was found. */
  empty: boolean;
}

/** A step with no scores says nothing that can be used. */
const hasScores = (event: unknown): boolean =>
  isRecord(event) && Array.isArray(event.criteria) && event.criteria.length > 0;

export function readReply(text: string, input: ReviewInput, ids: Readonly<Record<string, string>>): Reading {
  const { objects, unreadable, cut } = scanObjects(text);
  const raw = eventsIn(objects);
  const titles = new Map(input.framework.steps.map((step) => [step.id, step.title]));
  const wanted = Object.keys(input.rubric);
  const problems: string[] = [];
  const unscored: string[] = [];
  const usable = raw.filter((event) => {
    if (!isRecord(event) || event.t !== 'step' || hasScores(event)) return true;
    if (typeof event.stepId === 'string') unscored.push(titles.get(event.stepId) ?? event.stepId);
    return false;
  });
  const events = cleanEvents(usable, contextOf(input, ids));
  const found = events.flatMap((event) => (event.t === 'step' ? [event.stepId] : []));
  const missing = wanted.filter((id) => !found.includes(id));

  if (!text.trim()) return { events: [], found: [], missing: wanted, problems: [], empty: true };
  if (!objects.length && !cut) problems.push('No JSON was found in the reply.');
  if (cut) problems.push('The reply stops partway through, so its last part could not be read.');
  if (unreadable) problems.push('Part of the reply is not valid JSON.');
  if (unscored.length) problems.push(`These steps came without any scores: ${unscored.join(', ')}.`);
  if (missing.length && found.length) {
    problems.push(`There is no feedback for: ${missing.map((id) => titles.get(id) ?? id).join(', ')}.`);
  }
  if (!found.length && !problems.length) problems.push('The reply holds no feedback on any step.');
  return { events, found, missing, problems, empty: raw.length === 0 && !problems.length };
}
