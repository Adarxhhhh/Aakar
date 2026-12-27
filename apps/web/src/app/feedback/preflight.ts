/** What the pre-flight dialog remembers, and which steps of a board have anything in them (section 9.2). */
import { z } from 'zod';
import { DEPTHS, TONES } from '../../ai/prompt';
import { frameworkOf } from '../../interview/frameworks';
import { tidy } from '../../serialize/tidy';
import type { ReviewInput } from '../../serialize/types';

export const ENGINE_CHOICES = ['builtin', 'local', 'manual'] as const;

const settingsSchema = z.object({
  engine: z.enum(ENGINE_CHOICES).catch('builtin'),
  tone: z.enum(TONES).catch('balanced'),
  depth: z.enum(DEPTHS).catch('detailed'),
  /** One prompt for each step, instead of one for the whole board. */
  deep: z.boolean().catch(false),
  /** Pictures are left out of what is copied. The default, as a chat may not read them. */
  textOnly: z.boolean().catch(true),
});

export type PreflightSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: PreflightSettings = settingsSchema.parse({});
const KEY = 'aakar.preflight';

/** The last choices, or the defaults for anything not kept or not understood. */
export function loadSettings(): PreflightSettings {
  try {
    return settingsSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: PreflightSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/**
 * The steps that have something done for them: words in their notes, things tagged with them on the board,
 * or, for a step judged on the drawing, anything drawn at all. The built-in check judges the same way.
 */
export function stepsWithContent(input: ReviewInput): Set<string> {
  const framework = frameworkOf(input.framework.id);
  const sections = input.notes as Record<string, unknown>;
  const { nodes, edges, zones, annotations } = input.graph;
  const tagged = new Set([
    ...[...nodes, ...edges].flatMap((one) => (one.stepId ? [one.stepId] : [])),
    // Words with no step chosen are counted where the built-in check counts them.
    ...annotations.map((one) => one.stepId ?? framework.untaggedStepId),
  ]);
  const estimated = !input.lints.some((lint) => lint.id === 'estimates_missing');
  return new Set(
    framework.steps
      .filter((step) => {
        const written =
          tidy(sections[step.id]) !== undefined || tidy(input.notes.custom?.[step.id]) !== undefined;
        const drawing = step.checks.includes('components') || step.checks.includes('flows');
        const counting = step.checks.includes('estimates') && estimated;
        return (
          written || tagged.has(step.id) || (drawing && (nodes.length > 0 || zones.length > 0)) || counting
        );
      })
      .map((step) => step.id),
  );
}
