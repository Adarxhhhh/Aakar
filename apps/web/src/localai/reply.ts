/**
 * Reading what a local model wrote (sections 10.11 and 11.5). The reply may come with thinking, a fence or words
 * around it, so the first whole JSON object in it is taken, and each part is cut to size or dropped. A model cannot
 * name an id it was not given: such ids are dropped, as for any other engine. Its scores are for the criteria only;
 * the app adds up the rest.
 */
import { z } from 'zod';
import { scanObjects } from '../ai/parse.ts';
import { COVERAGES, KINDS, SEVERITIES } from '../review/events.ts';

/** Thinking is switched off where the runtime allows, and whatever still comes is taken out. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

/** The first object in a reply that reads as JSON, or `undefined`. */
export function firstObject(text: string): unknown {
  return scanObjects(stripThinking(text)).objects.find(
    (one) => one !== null && typeof one === 'object' && !Array.isArray(one),
  );
}

/** Long text is cut, not refused. */
export const words = (most: number) =>
  z
    .string()
    .catch('')
    .transform((text) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      return clean.length > most ? `${clean.slice(0, most - 1)}…` : clean;
    });

/** A list that keeps what can be read of it, up to a number. */
export const some = <T extends z.ZodType>(item: T, most: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list
        .slice(0, most * 3)
        .flatMap((one) => {
          const read = item.safeParse(one);
          return read.success ? [read.data as z.output<T>] : [];
        })
        .slice(0, most),
    );

const targets = some(z.string().max(16), 6);

/** What one step's judgement holds. */
export const judgement = z.object({
  coverage: z.enum(COVERAGES).catch('partial'),
  summary: words(700),
  criteria: some(z.object({ id: z.string().max(64), score: z.number().catch(0), evidence: words(300) }), 20),
  didWell: some(z.object({ text: words(300), targets }), 3),
  gaps: some(
    z.object({
      severity: z.enum(SEVERITIES).catch('minor'),
      title: words(120),
      detail: words(400),
      targets,
    }),
    4,
  ),
  suggestions: some(
    z.object({
      priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).catch(3),
      kind: z.enum(KINDS).catch('discuss'),
      title: words(120),
      why: words(400),
      how: words(500),
      targets,
    }),
    5,
  ),
  followUp: words(300),
});

export type Judgement = z.output<typeof judgement>;

const part = {
  type: 'array',
  maxItems: 6,
  items: { type: 'string' },
} as const;

/** The key a criterion goes by in a question and its reply: short, so that a small model copies it right. */
export const criterionKey = (index: number): string => `c${index + 1}`;

/** The most criteria a step has (`frameworks.ts`). */
const MOST_CRITERIA = 10;

/**
 * The JSON schema given to a runtime that can hold a model to one. It is the same for every step, so that the runtime
 * builds its grammar once (a second, different one made the in-browser runtime fail), and the criterion keys are held
 * to c1 to c10, so that a model cannot name a criterion after a part of the board. It matches `judgement`.
 */
export const JUDGE_SCHEMA = (() => {
  const keys = Array.from({ length: MOST_CRITERIA }, (_, i) => criterionKey(i));
  return {
    type: 'object',
    properties: {
      coverage: { type: 'string', enum: [...COVERAGES] },
      summary: { type: 'string' },
      criteria: {
        type: 'array',
        minItems: 1,
        maxItems: MOST_CRITERIA,
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', enum: keys },
            score: { type: 'integer', minimum: 0, maximum: 4 },
            evidence: { type: 'string' },
          },
          required: ['id', 'score', 'evidence'],
        },
      },
      didWell: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          properties: { text: { type: 'string' }, targets: part },
          required: ['text'],
        },
      },
      gaps: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          properties: {
            severity: { type: 'string', enum: [...SEVERITIES] },
            title: { type: 'string' },
            detail: { type: 'string' },
            targets: part,
          },
          required: ['severity', 'title', 'detail'],
        },
      },
      suggestions: {
        type: 'array',
        maxItems: 5,
        items: {
          type: 'object',
          properties: {
            priority: { type: 'integer', minimum: 1, maximum: 3 },
            kind: { type: 'string', enum: [...KINDS] },
            title: { type: 'string' },
            why: { type: 'string' },
            how: { type: 'string' },
            targets: part,
          },
          required: ['title', 'why', 'how'],
        },
      },
      followUp: { type: 'string' },
    },
    required: ['coverage', 'summary', 'criteria', 'didWell', 'gaps', 'suggestions', 'followUp'],
  } as const;
})();

/** What a model gave as its items: a list (each named by its own `id`), an object keyed by name, or nothing usable. */
function namedItems(value: unknown): [unknown, unknown][] {
  if (Array.isArray(value)) return value.map((one) => [(one as { id?: unknown } | null)?.id, one]);
  if (value !== null && typeof value === 'object') return Object.entries(value);
  return [];
}

/**
 * The criteria as a list of `{id, score, evidence}` with the criteria's own ids, from either shape a model may give:
 * an object keyed `c1`, `c2`… (the shape asked for) or a list of items with an `id` that is a key or the criterion's id.
 */
function criteriaOf(value: unknown, wanted: readonly string[]): unknown[] {
  const idOf = (name: unknown): string | undefined => {
    if (typeof name !== 'string') return undefined;
    const at = wanted.findIndex((_, i) => criterionKey(i) === name.trim().toLowerCase());
    return at >= 0 ? wanted[at] : wanted.find((id) => id === name.trim());
  };
  const items = namedItems(value);
  const seen = new Set<string>();
  return items.flatMap(([name, one]) => {
    const id = idOf(name);
    if (id === undefined || seen.has(id) || one === null || typeof one !== 'object') return [];
    seen.add(id);
    return [{ ...one, id }];
  });
}

/**
 * Null when the reply is not a judgement of the step: no object, or too few of the step's criteria scored for it to
 * count. A step with a score missing here would otherwise be given a nought for the criterion.
 */
export function readJudgement(text: string, wanted: readonly string[]): Judgement | null {
  const found = firstObject(text);
  if (found === undefined) return null;
  // A reply in the shape of the copy-and-paste bridge, `{"events": [step]}`, is read too.
  const events = (found as { events?: unknown }).events;
  const object = Array.isArray(events) ? events.find((one) => (one as { t?: unknown })?.t === 'step') : found;
  const read = judgement.safeParse(
    object !== null && typeof object === 'object'
      ? { ...object, criteria: criteriaOf((object as { criteria?: unknown }).criteria, wanted) }
      : object,
  );
  if (!read.success) return null;
  const scored = read.data.criteria.filter((one) => wanted.includes(one.id)).length;
  return scored >= Math.ceil(wanted.length / 2) ? read.data : null;
}
