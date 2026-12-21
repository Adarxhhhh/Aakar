/**
 * What every check engine writes (section 11.4), and the one way any of it is let in. Events come
 * from a model or from a file as far as this is concerned, so each is checked and cut to size, and a
 * target that names nothing on the board is dropped.
 */
import { z } from 'zod';

export const SEVERITIES = ['critical', 'major', 'minor', 'nit'] as const;
export const KINDS = ['add', 'change', 'remove', 'clarify', 'discuss'] as const;
export const COVERAGES = ['none', 'partial', 'full'] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Coverage = (typeof COVERAGES)[number];

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  targets?: string[];
}

export interface Suggestion {
  id: string;
  /** 1 is the most valuable. */
  priority: 1 | 2 | 3;
  kind: (typeof KINDS)[number];
  title: string;
  why: string;
  how: string;
  tradeoffs?: string;
  targets?: string[];
  resolves?: string[];
}

export interface CriterionScore {
  id: string;
  score: number;
  evidence: string;
}

export interface Point {
  text: string;
  targets?: string[];
}

export interface StepEvent {
  t: 'step';
  stepId: string;
  coverage: Coverage;
  summary: string;
  criteria: CriterionScore[];
  didWell: Point[];
  gaps: Finding[];
  suggestions: Suggestion[];
  followUps: string[];
}

export interface MetaEvent {
  t: 'meta';
  schemaVersion: 1;
  confidence: 'low' | 'medium' | 'high';
  assumptions: string[];
}

export interface CrossEvent {
  t: 'cross';
  inconsistencies: Finding[];
  risks: Finding[];
  unclear: string[];
}

export interface OverallEvent {
  t: 'overall';
  summary: string;
  strengths: string[];
  priorities: { stepId: string; title: string; why: string }[];
}

export type ReviewEvent = MetaEvent | StepEvent | CrossEvent | OverallEvent | { t: 'end' };

/** The most of each that one step shows, at the fuller depth (section 11.4). */
export const LIMITS = { didWell: 3, gaps: 4, suggestions: 5, followUps: 4 } as const;

/** What the events may refer to: the steps asked for, their criteria and the ids on the board. */
export interface EventContext {
  steps: ReadonlyMap<string, readonly string[]>;
  ids: ReadonlySet<string>;
}

const NOT_EVALUATED = 'not evaluated';

/** Long text is cut, not refused. */
const words = (most: number) =>
  z
    .string()
    .catch('')
    .transform((text) => (text.length > most ? `${text.slice(0, most - 1)}…` : text));
const title = words(200);
const prose = words(1000);
/** A list that keeps what can be read of it, up to a number. */
const some = <T extends z.ZodType>(item: T, most: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((list) =>
      list
        .slice(0, most * 4)
        .flatMap((one) => {
          const read = item.safeParse(one);
          return read.success ? [read.data as z.output<T>] : [];
        })
        .slice(0, most),
    );
const refs = some(z.string().max(16), 50);
/** The names an earlier review gave its suggestions: a step's id and a number. */
const earlier = some(z.string().max(80), 20);

const finding = z.object({
  id: words(80),
  severity: z.enum(SEVERITIES).catch('minor'),
  title,
  detail: prose,
  targets: refs,
});

const suggestion = z.object({
  id: words(80),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).catch(3),
  kind: z.enum(KINDS).catch('discuss'),
  title,
  why: prose,
  how: prose,
  tradeoffs: prose.optional(),
  targets: refs,
  resolves: earlier,
});

const score = z
  .number()
  .catch(0)
  .transform((value) => Math.round(Math.min(4, Math.max(0, value))));

const step = z.object({
  t: z.literal('step'),
  stepId: z.string().max(64),
  coverage: z.enum(COVERAGES).catch('partial'),
  summary: prose,
  criteria: some(z.object({ id: z.string().max(64), score, evidence: words(400) }), 20),
  didWell: some(z.object({ text: prose, targets: refs }), LIMITS.didWell),
  gaps: some(finding, LIMITS.gaps),
  suggestions: some(suggestion, LIMITS.suggestions),
  followUps: some(words(300), LIMITS.followUps),
});

const meta = z.object({
  t: z.literal('meta'),
  confidence: z.enum(['low', 'medium', 'high']).catch('low'),
  assumptions: some(words(400), 10),
});
const cross = z.object({
  t: z.literal('cross'),
  inconsistencies: some(finding, 30),
  risks: some(finding, 30),
  unclear: some(words(400), 30),
});
const overall = z.object({
  t: z.literal('overall'),
  summary: prose,
  strengths: some(words(300), 3),
  priorities: some(z.object({ stepId: z.string().max(64), title, why: prose }), 3),
});

const eventSchema = z.discriminatedUnion('t', [
  meta,
  step,
  cross,
  overall,
  z.object({ t: z.literal('end') }),
]);

/** Only what names something on the board is kept, and an empty list is left out. */
function pointing<T extends { targets?: string[] }>(item: T, ids: ReadonlySet<string>): T {
  const { targets, ...rest } = item;
  const known = [...new Set(targets)].filter((id) => ids.has(id));
  if (import.meta.env?.DEV && known.length < (targets?.length ?? 0)) {
    console.debug('feedback named something that is not on the board; dropped');
  }
  return (known.length ? { ...rest, targets: known } : rest) as T;
}

function cleanStep(
  event: z.output<typeof step>,
  context: EventContext,
  wanted: readonly string[],
): StepEvent {
  const { stepId } = event;
  const scored = new Map(event.criteria.map((criterion) => [criterion.id, criterion]));
  const point = <T extends { targets?: string[] }>(item: T) => pointing(item, context.ids);
  return {
    ...event,
    // Every criterion is scored, whether or not the engine said anything about it.
    criteria: wanted.map((id) => scored.get(id) ?? { id, score: 0, evidence: NOT_EVALUATED }),
    didWell: event.didWell.map(point),
    // The app names the findings, so that two of them cannot share a name.
    gaps: event.gaps.map((gap, i) => point({ ...gap, id: `${stepId}.g${i + 1}` })),
    suggestions: event.suggestions.map(({ resolves, tradeoffs, ...one }, i) =>
      point({
        ...one,
        id: `${stepId}.s${i + 1}`,
        ...(tradeoffs ? { tradeoffs } : {}),
        ...(resolves?.length ? { resolves } : {}),
      }),
    ),
  };
}

/** The events that can be read, in order: each requested step once, and nothing about any other. */
export function cleanEvents(raw: readonly unknown[], context: EventContext): ReviewEvent[] {
  const seen = new Set<string>();
  return raw.slice(0, 50).flatMap((value): ReviewEvent[] => {
    const read = eventSchema.safeParse(value);
    if (!read.success) return [];
    const event = read.data;
    const key = event.t === 'step' ? `step ${event.stepId}` : event.t;
    if (seen.has(key)) return [];
    seen.add(key);
    if (event.t === 'step') {
      const wanted = context.steps.get(event.stepId);
      return wanted ? [cleanStep(event, context, wanted)] : [];
    }
    if (event.t === 'meta') return [{ ...event, schemaVersion: 1 }];
    if (event.t !== 'cross') return [event];
    const named = (list: typeof event.risks, letter: string) =>
      list.map((one, i) => pointing({ ...one, id: `cross.${letter}${i + 1}` }, context.ids));
    return [{ ...event, inconsistencies: named(event.inconsistencies, 'i'), risks: named(event.risks, 'r') }];
  });
}

export const stepEvents = (events: readonly ReviewEvent[]): StepEvent[] =>
  events.filter((event): event is StepEvent => event.t === 'step');

export const eventOf = <T extends ReviewEvent['t']>(
  events: readonly ReviewEvent[],
  type: T,
): Extract<ReviewEvent, { t: T }> | undefined =>
  events.find((event): event is Extract<ReviewEvent, { t: T }> => event.t === type);
