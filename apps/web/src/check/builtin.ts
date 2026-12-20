/**
 * The built-in check (section 10.6): the board and notes against the problem's expected parts and
 * the general checks, written up as the same events any engine writes. No model, no network, no
 * clock and no chance: the same input always gives the same events.
 */
import messages from '../data/check-messages.json' with { type: 'json' };
import { frameworkOf, type CheckGroup, type Step } from '../interview/frameworks.ts';
import { LIMITS, type Finding, type ReviewEvent, type StepEvent, type Suggestion } from '../review/events.ts';
import { readiness, scoresOf, statusOf, stepScore } from '../review/score.ts';
import type { ReviewInput } from '../serialize/types.ts';
import type { ProblemChecks } from './checks.ts';
import { across } from './across.ts';
import { corpusOf, type Corpus, type Unit } from './corpus.ts';
import { fill } from './fill.ts';
import { inScope, matchComponent, matchEstimate, matchFlow, matchWords, type Seen } from './match.ts';
import { SIGNAL_CHECKS } from './signals.ts';

interface Check extends Seen {
  group: CheckGroup | 'signal';
  id: string;
  label: string;
  hint: string;
  weight: number;
  criterion?: string;
  required?: boolean;
}

/** Level raises the bar only for deep dives. */
const DIVES = { junior: 1, mid: 2, senior: 3, staff: 3 } as const;
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What the problem expects of one group, matched. */
function expected(
  group: CheckGroup,
  checks: ProblemChecks,
  input: ReviewInput,
  corpus: Corpus,
  units: readonly Unit[],
): Check[] {
  const item = (
    seen: Seen,
    one: { id: string; label: string; hint: string },
    extra: Partial<Check> = {},
  ) => ({
    ...seen,
    group,
    id: one.id,
    label: one.label,
    hint: one.hint,
    weight: 1,
    ...extra,
  });
  if (group === 'components') {
    return checks.components.flatMap((one) => {
      const seen = matchComponent(one.anyOf, input.graph, units);
      // An optional part counts when it is there, and nothing is said when it is not.
      if (!seen.value && !one.required) return [];
      return [item(seen, one, { required: one.required })];
    });
  }
  if (group === 'flows') return checks.flows.map((one) => item(matchFlow(one.path, input.graph), one));
  if (group === 'estimates') {
    return checks.estimates.map((one) =>
      item(matchEstimate(one.quantity, input, units), { ...one, hint: messages.estimateHint }),
    );
  }
  return checks[group].map((one) =>
    item(matchWords(one.aliases, units), one, { weight: one.weight ?? 1, criterion: one.criterion }),
  );
}

/** A criterion out of 4: the weighted share of its checks that were met. */
function criterionScore(checks: readonly Check[], dives: number): number {
  const deep = checks.filter((check) => check.group === 'deepDives');
  let got = 0;
  let of = 0;
  for (const check of checks) {
    if (check.group === 'deepDives') continue;
    got += check.weight * check.value;
    of += check.weight;
  }
  // Deep dives are a choice: a few of them earn full marks, not all of them.
  if (deep.length) {
    const needed = Math.min(dives, deep.length);
    got += Math.min(
      needed,
      deep.reduce((sum, check) => sum + check.value, 0),
    );
    of += needed;
  }
  return of ? Math.round((4 * got) / of) : 0;
}

const list = (checks: readonly Check[]) => checks.map((check) => check.label).join('; ');

function evidence(checks: readonly Check[]): string {
  const parts = (
    [
      ['seen', 1],
      ['partly', 0.5],
      ['notSeen', 0],
    ] as const
  ).flatMap(([key, value]) => {
    const found = checks.filter((check) => check.value === value);
    return found.length ? [fill(messages.evidence[key], { list: list(found) })] : [];
  });
  return parts.join(' ');
}

const targets = (check: Check) => (check.targets.length ? { targets: check.targets } : {});

/** A value given only in part is a detail; otherwise what counts for more is the greater gap. */
function severityOf(check: Check): Finding['severity'] {
  if (check.value) return 'nit';
  return check.weight >= 2 || check.required ? 'major' : 'minor';
}

function suggestionOf(check: Check, index: number): Suggestion {
  const partial = check.notesOnly ? messages.whyNotesOnly : messages.whyPartial;
  const changes = ['labelled_edges', 'clean_paths', 'connected', 'redundancy'].includes(check.id);
  let kind: Suggestion['kind'] = changes ? 'change' : 'add';
  if (check.value) kind = 'clarify';
  let priority: Suggestion['priority'] = index < 3 ? 2 : 3;
  if (index === 0) priority = 1;
  return {
    id: '',
    priority,
    kind,
    title: capital(check.label),
    why: check.value ? partial : messages.why,
    how: check.hint,
    ...targets(check),
  };
}

interface Judged {
  event: StepEvent;
  /** Met checks, for the strengths of the whole. */
  met: Check[];
}

function judge(step: Step, input: ReviewInput, corpus: Corpus, checks: ProblemChecks | undefined): Judged {
  const units = inScope(corpus, step.id);
  // What was done for this step. A component drawn while another step happened to be chosen is not
  // writing for that step, so only the steps judged on the drawing count it.
  const drawing = step.checks.includes('components') || step.checks.includes('flows');
  const counted = drawing || step.checks.includes('deepDives');
  const own = [...corpus.board.filter((unit) => counted || !unit.part), ...corpus.notes].filter(
    (unit) => unit.stepId === step.id,
  );
  const dives = DIVES[input.level];
  const items = checks ? step.checks.flatMap((group) => expected(group, checks, input, corpus, units)) : [];
  const criteria = input.rubric[step.id]!.criteria;
  const known = new Set(criteria.map((criterion) => criterion.id));
  const signalIds = [...new Set(step.criteria.flatMap((criterion) => criterion.signals))];
  const signals = new Map(
    signalIds.map((id): [string, Check] => {
      const seen = SIGNAL_CHECKS[id]({ input, corpus, own, dives });
      const { label, hint } = messages.signals[id];
      return [id, { ...seen, group: 'signal', id, label, hint, weight: 1 }];
    }),
  );

  // Whether anything was done for this step at all.
  const estimating =
    step.checks.includes('estimates') && !input.lints.some((lint) => lint.id === 'estimates_missing');
  const content = own.length > 0 || (drawing && input.graph.nodes.length > 0) || estimating;

  const scored = criteria.map(({ id }) => {
    const wanted = step.criteria.find((criterion) => criterion.id === id)?.signals ?? [];
    // An item naming no criterion, or one this framework does not have, counts for all of them.
    const mine = [
      ...items.filter((item) => !item.criterion || !known.has(item.criterion) || item.criterion === id),
      ...wanted.map((signal) => signals.get(signal)!),
    ];
    if (!content) return { id, score: 0, evidence: messages.evidence.nothing };
    return { id, score: criterionScore(mine, dives), evidence: evidence(mine) };
  });

  const all = content ? [...items, ...signals.values()] : items;
  const met = all.filter((check) => check.value === 1);
  const enoughDives =
    items.filter((item) => item.group === 'deepDives').reduce((sum, item) => sum + item.value, 0) >= dives;
  // Missing before partial, the problem's own before the general, and heavier before lighter.
  const lacking = all
    .filter((check) => check.value < 1 && !(check.group === 'deepDives' && enoughDives))
    .sort(
      (a, b) =>
        a.value - b.value ||
        Number(a.group === 'signal') - Number(b.group === 'signal') ||
        b.weight - a.weight ||
        Number(b.required ?? false) - Number(a.required ?? false),
    );

  const score = stepScore(scored, criteria);
  let coverage: StepEvent['coverage'] = 'none';
  if (content) coverage = score >= 3 ? 'full' : 'partial';
  const status = statusOf(coverage, score);
  const values = { step: step.title, met: met.length, total: all.length };

  const gap = (check: Check) => ({
    id: '',
    severity: severityOf(check),
    title: fill(check.value ? messages.partialGap : messages.gap, { label: check.label }),
    detail: check.hint,
    ...targets(check),
  });

  return {
    met: content ? met : [],
    event: {
      t: 'step',
      stepId: step.id,
      coverage,
      summary: fill(messages.summary[status], values),
      criteria: scored,
      didWell: content
        ? met
            .slice(0, LIMITS.didWell)
            .map((check) => ({ text: fill(messages.point, { label: check.label }), ...targets(check) }))
        : [],
      gaps: content
        ? lacking.slice(0, LIMITS.gaps).map(gap)
        : [{ id: '', severity: 'major', title: messages.empty.title, detail: messages.empty.detail }],
      suggestions: (content ? lacking : [...items, ...signals.values()])
        .slice(0, LIMITS.suggestions)
        .map(suggestionOf),
      followUps: step.followUps.slice(0, LIMITS.followUps),
    },
  };
}

function summing(
  judged: readonly (Judged & { step: Step })[],
  input: ReviewInput,
): Extract<ReviewEvent, { t: 'overall' }> {
  const { overall, steps } = scoresOf(
    judged.map((one) => one.event),
    judged.map(({ step }) => ({ ...step, criteria: input.rubric[step.id]!.criteria })),
  );
  const score = (one: { step: Step }) => steps[one.step.id] ?? 0;
  const strengths = [...judged]
    .filter((one) => one.met.length)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3)
    .map((one) => `${one.step.title}: ${one.met[0]!.label}.`);
  // Where the most is to be gained: far from full marks, in a step with much of the time.
  const priorities = [...judged]
    .filter((one) => one.event.suggestions.length && score(one) < 4)
    .sort((a, b) => (4 - score(b)) * b.step.timeShare - (4 - score(a)) * a.step.timeShare)
    .slice(0, 3)
    .map(({ step, event }) => {
      const { title, how } = event.suggestions[0]!;
      return { stepId: step.id, title, why: how };
    });
  const words = strengths.length ? messages.overall[readiness(overall)] : messages.overall.nothing;
  return { t: 'overall', summary: words, strengths, priorities };
}

export function runCheck(input: ReviewInput, checks?: ProblemChecks): ReviewEvent[] {
  const framework = frameworkOf(input.framework.id);
  const corpus = corpusOf(input, framework);
  const steps = framework.steps.filter((step) => input.rubric[step.id]);
  const judged = steps.map((step) => ({ step, ...judge(step, input, corpus, checks) }));
  const { method, noList } = messages.assumptions;
  return [
    { t: 'meta', schemaVersion: 1, confidence: 'low', assumptions: checks ? [method] : [method, noList] },
    ...judged.map((one) => one.event),
    across(input, steps),
    summing(judged, input),
    { t: 'end' },
  ];
}
