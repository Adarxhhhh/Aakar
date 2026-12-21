/**
 * The evaluator's prompt (section 11), put together from the text in `prompts/`. Used for the copy-and-paste
 * bridge and the folder for a chat window; the words are in the `.md` files so that they can be improved
 * without touching code.
 */
import { fill } from '../check/fill.ts';
import { LIMITS } from '../review/events.ts';
import type { ReviewInput } from '../serialize/types.ts';
import pictures from './prompts/pictures.md?raw';
import repair from './prompts/repair.md?raw';
import reply from './prompts/reply.md?raw';
import replyStep from './prompts/reply-step.md?raw';
import rereview from './prompts/rereview.md?raw';
import schemas from './prompts/schemas.md?raw';
import system from './prompts/system.md?raw';
import user from './prompts/user.md?raw';

export const TONES = ['supportive', 'balanced', 'bar-raiser'] as const;
export const DEPTHS = ['concise', 'detailed'] as const;
export type Tone = (typeof TONES)[number];
export type Depth = (typeof DEPTHS)[number];

const TONE_WORDS: Record<Tone, string> = {
  supportive: 'Supportive: lead with strengths and frame gaps as next steps.',
  balanced: 'Balanced: honest and warm; name strengths and gaps equally.',
  'bar-raiser': 'Bar-raiser: direct and rigorous, like a hiring review, still courteous.',
};

/** The most of each that one step shows, by depth (section 11.4). */
export const DEPTH_LIMITS: Record<
  Depth,
  { didWell: number; gaps: number; suggestions: number; followUps: number }
> = {
  concise: { didWell: 2, gaps: 3, suggestions: 3, followUps: 2 },
  detailed: LIMITS,
};

/** A picture that goes with the prompt, by the name of its file. */
export interface PromptPicture {
  file: string;
  label: string;
}

export interface PromptOptions {
  tone: Tone;
  depth: Depth;
  pictures?: readonly PromptPicture[];
}

export const DEFAULT_OPTIONS: PromptOptions = { tone: 'balanced', depth: 'detailed' };

/** The trailing newline of a file is not part of its text. */
const text = (file: string) => file.trim();

const limitsOf = (depth: Depth) =>
  Object.entries(DEPTH_LIMITS[depth])
    .map(([name, most]) => `${name} ${most}`)
    .join(', ');

function pictureNote(list: readonly PromptPicture[]): string {
  if (!list.length) return 'There are no pictures. The JSON holds the whole board.';
  const cut = list.some(({ label }) => /, part \d+ of \d+/.test(label));
  return [
    fill(text(pictures), {
      count: list.length === 1 ? 'a picture' : `${list.length} pictures`,
      them: list.length === 1 ? 'it' : 'them',
    }),
    ...(cut
      ? [
          'The board is large, so each overview shows all of it small, with no labels, and is followed by close-ups of its parts, numbered in rows from the top left. Close-ups overlap a little at their edges, so a part near an edge may appear in two of them.',
        ]
      : []),
    ...list.map(({ file, label }) => `- ${file}: ${label}`),
  ].join('\n');
}

function build(input: ReviewInput, options: PromptOptions, only: readonly string[], one: boolean): string {
  const { tone, depth } = options;
  const instructions = fill(text(system), {
    level: input.level,
    tone: TONE_WORDS[tone],
    depth,
    limits: limitsOf(depth),
    output: one ? text(replyStep) : text(reply),
    event_schemas: text(schemas),
  });
  // Only a board that was reviewed before is told so (section 11.7).
  const again = input.previousReview ? `\n\n${text(rereview)}` : '';
  const given = {
    ...input,
    images: [],
    rubric: Object.fromEntries(Object.entries(input.rubric).filter(([id]) => only.includes(id))),
  };
  const message = fill(text(user), {
    review_input_json: JSON.stringify(given),
    step_ids: only.join(', '),
    reply: one ? text(replyStep) : text(reply),
  });
  return [`${instructions}${again}`, `PICTURES\n${pictureNote(options.pictures ?? [])}`, message].join(
    '\n\n',
  );
}

/** Every step in one prompt, to be answered in one reply. */
export function buildPrompt(input: ReviewInput, options: PromptOptions = DEFAULT_OPTIONS): string {
  return build(input, options, Object.keys(input.rubric), false);
}

export interface StepPrompt {
  stepId: string;
  title: string;
  prompt: string;
}

/** One prompt for each step, each with the whole board but only that step's rubric. */
export function buildStepPrompts(input: ReviewInput, options: PromptOptions = DEFAULT_OPTIONS): StepPrompt[] {
  return input.framework.steps
    .filter((step) => input.rubric[step.id])
    .map(({ id, title }) => ({ stepId: id, title, prompt: build(input, options, [id], true) }));
}

/** What to send back to a chat whose reply could not be read. */
export const repairRequest = (problems: readonly string[]): string =>
  fill(text(repair), { errors: problems.join(' ') });

/** Roughly four characters to a token. */
export const promptTokens = (prompt: string): number => Math.ceil(prompt.length / 4);
