/** What runs across the whole design, from the local findings. Any review shows it. */
import messages from '../data/check-messages.json' with { type: 'json' };
import type { Step } from '../interview/frameworks.ts';
import type { ReviewEvent } from '../review/events.ts';
import type { LintFinding, ReviewInput } from '../serialize/types.ts';
import { fill } from './fill.ts';

/** Share of the whole session below which a step worked on is said to have had little of it. */
const LITTLE = 0.25;
const LONG_ENOUGH = 600;

const RISKS = new Set([
  'single_instance_datastore',
  'single_instance_entry',
  'sync_chain_depth',
  'no_entry_point',
  'datastore_without_writer',
  'async_without_consumer',
]);
const UNCLEAR: Readonly<Record<string, string>> = messages.unclear;
const HINTS: Readonly<Record<string, string>> = messages.lintHints;
const SEVERITY = { error: 'critical', warn: 'minor', info: 'nit' } as const;

/** What runs across the whole design comes from the local findings. */
export function across(input: ReviewInput, steps: readonly Step[]): Extract<ReviewEvent, { t: 'cross' }> {
  const finding = (lint: LintFinding) => ({
    id: '',
    severity: SEVERITY[lint.severity],
    title: lint.message,
    detail: HINTS[lint.id] ?? '',
    ...(lint.targets.length ? { targets: lint.targets } : {}),
  });
  const rest = input.lints.filter((lint) => !(lint.id in UNCLEAR));
  const { totalSec, perStepSec } = input.timing;
  const rushed =
    totalSec >= LONG_ENOUGH
      ? steps.filter(
          (step) => !step.optional && (perStepSec[step.id] ?? 0) < LITTLE * step.timeShare * totalSec,
        )
      : [];
  return {
    t: 'cross',
    inconsistencies: [
      ...rest.filter((lint) => !RISKS.has(lint.id)).map(finding),
      ...rushed.map((step) => ({
        id: '',
        severity: 'nit' as const,
        title: fill(messages.littleTime, { step: step.title }),
        detail: HINTS.time_overrun!,
      })),
    ],
    risks: rest.filter((lint) => RISKS.has(lint.id)).map(finding),
    unclear: input.lints.flatMap((lint) => UNCLEAR[lint.id] ?? []),
  };
}
