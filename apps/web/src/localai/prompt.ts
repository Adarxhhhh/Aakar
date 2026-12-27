/**
 * What the local model is asked (section 10.11). To judge, it is given one step at a time: the problem, the level, the
 * step's criteria with their anchors, what the candidate wrote for the step, and the whole board as a short list of
 * parts with ids, so that it can say whether the design is right and not only whether it is there. It names a part
 * only by an id from that list, and the reply is read back with every other id dropped.
 */
import { fill } from '../check/fill.ts';
import localBrief from '../ai/prompts/local-brief.md?raw';
import localJudge from '../ai/prompts/local-judge.md?raw';
import localRetry from '../ai/prompts/local-retry.md?raw';
import type { Level } from '../interview/frameworks.ts';
import { tidy } from '../serialize/tidy.ts';
import { JUDGE_SCHEMA, criterionKey } from './reply.ts';
import type { ReviewInput } from '../serialize/types.ts';

/** System message and question together: about 2,400 tokens at four characters to a token, so that a window of 4,096 has room to answer. */
export const MOST_CHARS = 9500;

const text = (file: string) => file.trim();
export const shorten = (words: string, most: number) => {
  const clean = words.replace(/\s+/g, ' ').trim();
  return clean.length > most ? `${clean.slice(0, most - 1)}…` : clean;
};

export interface JudgeAsk {
  system: string;
  user: string;
  /** The ids of the board's parts the reply may name. */
  elements: ReadonlySet<string>;
  /** The criteria the step is scored on. */
  criteria: readonly string[];
  /** The shape of the reply, for a runtime that can hold a model to one. */
  schema: typeof JUDGE_SCHEMA;
  /** How many tokens the reply may take: what is left of the window, up to a most. */
  maxTokens: number;
}

/** The window of the smallest model, in tokens, and what the reply may use of it. */
const WINDOW = 4096;
export const MOST_TOKENS = 1800;
const LEAST_TOKENS = 700;
/** Text in this prompt is ids and short words, so a token is taken to be three characters, not four. */
export const replyTokens = (chars: number): number =>
  Math.min(MOST_TOKENS, Math.max(LEAST_TOKENS, WINDOW - Math.ceil(chars / 3) - 150));

/** What the candidate wrote for a step, as a few lines and no more than `most` characters. */
export function notesOf(input: ReviewInput, stepId: string, most: number): string {
  const sections = input.notes as Record<string, unknown>;
  const written = tidy(sections[stepId]) ?? tidy(input.notes.custom?.[stepId]);
  if (written === undefined) return '';
  return shorten(JSON.stringify(written), most);
}

/**
 * Whether there is anything to judge for a step: notes written for it, or anything on the board. The board counts for
 * every step, as it does in the built-in check, since a design drawn without choosing a step is still the design.
 */
export function hasContent(input: ReviewInput, stepId: string): boolean {
  const { nodes, edges, annotations } = input.graph;
  return notesOf(input, stepId, 50) !== '' || nodes.length + edges.length + annotations.length > 0;
}

interface Size {
  notes: number;
  nodes: number;
  edges: number;
  anchor: number;
}
/** Characters given to the remarks on the board in all, and to any one of them. */
const REMARKS = 2000;
const REMARK = 400;

/**
 * The remarks written on the board, each with what it is about, in no more than `room` characters. Those of the
 * step come first. The room is shared out so that one long remark does not push the others off.
 */
export function remarksOf(input: ReviewInput, stepId: string, room: number): string {
  const { nodes, edges, zones, annotations } = input.graph;
  const label = new Map(nodes.map((node) => [node.id, shorten(node.label, 30)]));
  const names = new Map([
    ...nodes.map((node) => [node.id, `"${label.get(node.id)}"`] as const),
    ...edges.map((edge) => [edge.id, `"${label.get(edge.from)}" to "${label.get(edge.to)}"`] as const),
    ...zones.map((zone) => [zone.id, `"${shorten(zone.name, 30)}"`] as const),
  ]);
  const own = [
    ...annotations.map((one) => ({
      id: one.id,
      about: one.attachedTo ?? one.zoneId,
      words: one.text,
      step: one.stepId,
    })),
    // What was written in a part's own details is an explanation of it too.
    ...nodes.flatMap((node) =>
      node.notes ? [{ id: node.id, about: undefined, words: node.notes, step: node.stepId }] : [],
    ),
  ].sort((a, b) => Number(b.step === stepId) - Number(a.step === stepId));
  if (!own.length) return '';

  const heads = own.map(({ id, about }) => {
    const on = about ? ` on ${about} ${names.get(about)}` : '';
    return names.has(id) ? `- ${id} ${names.get(id)}: ` : `- ${id}${on}: `;
  });
  const LEAST = 60;
  let left = Math.min(room, REMARKS) - 80;
  let count = 0;
  while (count < own.length && left >= heads[count]!.length + LEAST) left -= heads[count++]!.length + LEAST;
  if (!count) return '';
  // What the short ones do not use goes to the long ones.
  let spare = left;
  const most = new Array<number>(count);
  const order = [...most.keys()].sort((a, b) => own[a]!.words.length - own[b]!.words.length);
  order.forEach((at, done) => {
    most[at] = Math.min(REMARK, LEAST + Math.floor(spare / (count - done)));
    spare -= Math.max(0, Math.min(own[at]!.words.length, most[at]) - LEAST);
  });
  const lines = own.slice(0, count).map((one, i) => `${heads[i]}${shorten(one.words, most[i]!)}`);
  const unshown = own.length > count ? `\n(${own.length - count} more not shown)` : '';
  return `Explanations the candidate wrote on the board:\n${lines.join('\n')}${unshown}`;
}

/** Fewer words and fewer parts, until the whole of it fits. */
const SIZES: readonly Size[] = [
  { notes: 700, nodes: 40, edges: 50, anchor: 300 },
  { notes: 400, nodes: 28, edges: 34, anchor: 200 },
  { notes: 200, nodes: 18, edges: 22, anchor: 120 },
  { notes: 0, nodes: 12, edges: 14, anchor: 80 },
];

export function judgeAsk(input: ReviewInput, stepId: string): JudgeAsk {
  const rubric = input.rubric[stepId];
  const title = input.framework.steps.find((one) => one.id === stepId)?.title ?? stepId;
  const criteria = rubric?.criteria ?? [];
  const system = fill(text(localJudge), { level: input.level });
  const { nodes, edges, zones, annotations } = input.graph;
  const label = new Map(nodes.map((node) => [node.id, node.label]));

  const draft = ({ notes, nodes: most, edges: edgesMost, anchor }: Size) => {
    const part = (node: (typeof nodes)[number]) => {
      const facts = [
        node.kind !== 'generic_box' ? `kind ${node.kind}` : '',
        node.tech,
        node.replicas && node.replicas > 1 ? `x${node.replicas}` : '',
        node.shards && node.shards > 1 ? `${node.shards} shards` : '',
        node.role,
        node.consistency,
        node.ttl ? `ttl ${node.ttl}` : '',
        node.partitionKey ? `key ${node.partitionKey}` : '',
        node.capacity ? `capacity ${node.capacity}` : '',
      ].filter(Boolean);
      const detail = facts.length ? ` (${facts.join(', ')})` : '';
      return `${node.id} "${shorten(node.label, 40)}"${detail}`;
    };
    const link = (edge: (typeof edges)[number]) => {
      const how = [edge.mode, edge.protocol, edge.qps, edge.payload].filter(Boolean).join(' ');
      const words = edge.label ? ` "${shorten(edge.label, 40)}"` : '';
      const name = (id: string) => `${id} ${shorten(label.get(id) ?? '', 20)}`.trim();
      const arrow = edge.bidirectional ? '<->' : '->';
      const kind = how ? ` [${how}]` : '';
      return `${edge.id} ${name(edge.from)} ${arrow} ${name(edge.to)}${words}${kind}`;
    };
    const unshown = nodes.length > most ? `\n(${nodes.length - most} more not shown)` : '';
    const shown = new Set(nodes.slice(0, most).map((one) => one.id));
    const lines = [
      `Problem: ${shorten(input.problem.title, 80)}. ${shorten(input.problem.summary, 200)}`,
      `Level: ${input.level}. Step: ${title}.`,
      rubric ? `What this step is for: ${shorten(rubric.goal, 200)}` : '',
      rubric?.pitfalls.length ? `Common pitfalls: ${shorten(rubric.pitfalls.join('; '), 240)}` : '',
      `Criteria to score from 0 to 4:\n${criteria
        .map(
          (one, at) =>
            `- ${criterionKey(at)} "${shorten(one.label, 80)}": 0 = ${shorten(one.anchors['0'], anchor)} | 2 = ${shorten(one.anchors['2'], anchor)} | 4 = ${shorten(one.anchors['4'], anchor)}`,
        )
        .join('\n')}`,
      notes && notesOf(input, stepId, notes)
        ? `What the candidate wrote for this step: ${notesOf(input, stepId, notes)}`
        : '',
      nodes.length
        ? `Parts on the board:\n${nodes.slice(0, most).map(part).join('\n')}${unshown}`
        : 'Nothing is drawn on the board.',
      edges.length
        ? `Connections:\n${edges
            .filter((edge) => shown.has(edge.from) || shown.has(edge.to))
            .slice(0, edgesMost)
            .map(link)
            .join('\n')}`
        : '',
      zones.length
        ? `Zones: ${zones
            .slice(0, 6)
            .map((zone) => `${zone.id} "${shorten(zone.name, 30)}": ${zone.members.slice(0, 8).join(' ')}`)
            .join('; ')}`
        : '',
      'Judge this step. Write the JSON.',
    ];
    return lines.filter(Boolean).join('\n');
  };

  // The parts are cut down until there is room for them and for what was written about them.
  const room = (body: string) => MOST_CHARS - system.length - body.length - 1;
  const wanted = remarksOf(input, stepId, REMARKS).length;
  let body = draft(SIZES[0]!);
  for (const size of SIZES.slice(1)) {
    if (room(body) >= wanted) break;
    body = draft(size);
  }
  const remarks = remarksOf(input, stepId, room(body));
  const ending = '\nJudge this step. Write the JSON.';
  const user = remarks ? body.replace(ending, () => `\n${remarks}${ending}`) : body;
  const named = new Set<string>([
    ...nodes.map((one) => one.id),
    ...edges.map((one) => one.id),
    ...zones.map((one) => one.id),
    ...annotations.map((one) => one.id),
  ]);
  return {
    system,
    user,
    elements: named,
    criteria: criteria.map((one) => one.id),
    schema: JUDGE_SCHEMA,
    maxTokens: replyTokens(system.length + user.length),
  };
}

/** The line added to the same question when the first reply could not be read. */
export const retryReminder = (): string => text(localRetry);

/** What is sent to draft a Starting point card: the name and the level, and nothing of any board. */
export function briefAsk(name: string, level: Level): { system: string; user: string } {
  return {
    system: fill(text(localBrief), { level }),
    user: `Product: ${JSON.stringify(shorten(name, 200))}`,
  };
}
