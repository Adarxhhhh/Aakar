/**
 * The built-in check (section 10.6): the board and notes against the problem's expected parts and
 * the general checks, written up as the same events any engine writes. No model, no network, no
 * clock and no chance: the same input always gives the same events.
 */
import messages from '../data/check-messages.json' with { type: 'json' };
import { frameworkOf, type CheckGroup, type Signal, type Step } from '../interview/frameworks.ts';
import { LIMITS, type Finding, type ReviewEvent, type StepEvent, type Suggestion } from '../review/events.ts';
import { readiness, scoresOf, statusOf, stepScore } from '../review/score.ts';
import type { ReviewInput } from '../serialize/types.ts';
import type { ProblemChecks } from './checks.ts';
import { across } from './across.ts';
import { analysed, problemCap } from './analysis.ts';
import { corpusOf, type Corpus, type Unit } from './corpus.ts';
import { fill } from './fill.ts';
import { keyOf, levelOf, meaningUnits, nearest, type Meaning, type MeaningUnit } from './meaning.ts';
import { DIVES, ENOUGH, explained, mistakeCap, mistakes, pathCap, type Explained } from './judgement.ts';
import {
  inScope,
  matchComponent,
  matchEstimate,
  matchFlow,
  matchWords,
  sayingAny,
  type Seen,
} from './match.ts';
import { FORM, SIGNAL_CHECKS } from './signals.ts';

interface Check extends Seen {
  group: CheckGroup | 'signal';
  id: string;
  label: string;
  hint: string;
  weight: number;
  criterion?: string;
  required?: boolean;
  /** For a deep dive that was named: how far it was explained. */
  explained?: Explained;
  /** The words that were taken to say it, where they matched in meaning and not in words. */
  via?: string;
}

/** What the meaning judge found: how near each item is to each piece of text, and which pieces count here. */
interface Judged0 {
  rows: Meaning;
  units: readonly MeaningUnit[];
}

/** How much of the wording that matched is shown. */
const SHOWN = 80;

/**
 * How much of a criterion the problem's own parts are worth beside the general checks of a design: more
 * where the list names the criterion than where it only speaks of the step.
 */
const OWN_SHARE = { named: 0.75, general: 0.5 };
/** A request's path is what joins the parts into a design, so it counts for two of them. */
const FLOW_WEIGHT = 2;
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What the problem expects of one group, matched. */
function expected(
  group: CheckGroup,
  checks: ProblemChecks,
  input: ReviewInput,
  corpus: Corpus,
  units: readonly Unit[],
  meaning?: Judged0,
): Check[] {
  const scope = new Set(units);
  /**
   * What the meaning judge adds to a match by words: it can raise an item, and never lowers one. Wording in
   * the notes alone counts for at most half of what belongs on the diagram.
   */
  const lift = (seen: Seen, key: string, onDiagram: boolean) => {
    const found = meaning && nearest(meaning.rows[key], meaning.units, scope);
    if (!found) return { seen };
    const { owner, text } = found.unit;
    const written = onDiagram && !owner.diagram;
    const level = levelOf(found.similarity);
    const value = written ? (Math.min(level, 0.5) as 0 | 0.5 | 1) : level;
    if (value <= seen.value) return { seen };
    const raised: Seen = {
      value,
      targets: owner.ref ? [owner.ref] : [],
      ...(written ? { notesOnly: true } : {}),
    };
    return { seen: raised, via: text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text, owner };
  };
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
      const { seen, via } = lift(matchComponent(one.anyOf, input.graph, units), keyOf(group, one.id), true);
      // An optional part counts when it is there, and nothing is said when it is not.
      if (!seen.value && !one.required) return [];
      return [item(seen, one, { required: one.required, ...(via ? { via } : {}) })];
    });
  }
  if (group === 'flows') {
    return checks.flows.map((one) => item(matchFlow(one.path, input.graph), one, { weight: FLOW_WEIGHT }));
  }
  if (group === 'estimates') {
    return checks.estimates.map((one) =>
      item(matchEstimate(one.quantity, input, units), { ...one, hint: messages.estimateHint }),
    );
  }
  return checks[group].map((one) => {
    const extra = { weight: one.weight ?? 1, criterion: one.criterion };
    const word = matchWords(one.aliases, units);
    const { seen, via, owner } = lift(word, keyOf(group, one.id), false);
    const shown = via ? { via } : {};
    if (group !== 'deepDives' || !seen.value) return item(seen, one, { ...extra, ...shown });
    // Naming a deep dive is not working through it: the best explanation of it counts.
    const ownerOnly = owner ? [owner] : [];
    const said = word.value ? sayingAny(one.aliases, units) : ownerOnly;
    const [best] = said
      .map((unit) => explained(unit.passage ?? unit, input.level))
      .sort((a, b) => b.counts - a.counts);
    // What was only near in meaning is no more than partly seen, however well it is explained.
    const value = best!.counts === 1 && seen.value === 1 ? 1 : 0.5;
    return item({ ...seen, value }, one, { ...extra, ...shown, explained: best });
  });
}

/** The weighted share of the checks that were met, or nothing where there are none. */
function shareMet(checks: readonly Check[], dives: number): number | undefined {
  const deep = checks.filter((check) => check.group === 'deepDives');
  let got = 0;
  let of = 0;
  for (const check of checks) {
    if (check.group === 'deepDives') continue;
    got += check.weight * check.value;
    of += check.weight;
  }
  // Deep dives are a choice: the best few of them earn full marks, not all of them.
  if (deep.length) {
    const needed = Math.min(dives, deep.length);
    got += deep
      .map((check) => check.explained?.counts ?? check.value)
      .sort((a, b) => b - a)
      .slice(0, needed)
      .reduce((sum, counts) => sum + counts, 0);
    of += needed;
  }
  return of ? got / of : undefined;
}

interface Weighed {
  /** The problem's expected parts. */
  own: readonly Check[];
  /** The general checks. */
  rest: readonly Check[];
  ownShare: number;
}

const isForm = (check: Check) => check.group === 'signal' && FORM.has(check.id as Signal);

/**
 * What a criterion is judged on. A problem with a list is scored on how near the design comes to it, with
 * the general checks of a sound design beside it and none of those of tidiness. Without a list, the
 * general checks are all there is.
 */
function weigh(
  criterion: string,
  items: readonly Check[],
  known: ReadonlySet<string>,
  general: readonly Check[],
): Weighed {
  if (!items.length) return { own: [], rest: general, ownShare: 0 };
  // An item naming no criterion, or one this framework does not have, counts for all of them.
  const own = items.filter(
    (item) => !item.criterion || !known.has(item.criterion) || item.criterion === criterion,
  );
  const rest = general.filter((check) => !isForm(check));
  // Where only tidiness was asked about, the parts of the whole step stand in.
  if (!own.length && !rest.length) return { own: items, rest, ownShare: 1 };
  const named = own.some((item) => item.criterion === criterion);
  return { own, rest, ownShare: named ? OWN_SHARE.named : OWN_SHARE.general };
}

/** A criterion out of 4. */
function criterionScore({ own, rest, ownShare }: Weighed, level: ReviewInput['level']): number {
  const dives = DIVES[level];
  const listed = shareMet(own, dives);
  // How much of the list earns full marks depends on the level.
  const a = listed === undefined ? undefined : Math.min(1, listed / ENOUGH[level]);
  const b = shareMet(rest, dives);
  const met = a === undefined || b === undefined ? (a ?? b ?? 0) : ownShare * a + (1 - ownShare) * b;
  return Math.round(4 * met);
}

const named = (check: Check) =>
  check.via ? fill(messages.evidence.via, { label: check.label, words: check.via }) : check.label;
const list = (checks: readonly Check[]) => checks.map(named).join('; ');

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

/** What a deep dive that was only partly explained still needs saying. */
function unexplained(check: Check): string | undefined {
  const missing = check.explained?.missing;
  if (!missing?.length) return undefined;
  return fill(messages.explain.how, { what: missing.map((one) => messages.explain[one]).join(', ') });
}

function suggestionOf(check: Check, index: number): Suggestion {
  let partial = check.notesOnly ? messages.whyNotesOnly : messages.whyPartial;
  if (unexplained(check)) partial = messages.whyUnexplained;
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
    how: unexplained(check) ?? check.hint,
    ...targets(check),
  };
}

interface Judged {
  event: StepEvent;
  /** Met checks, for the strengths of the whole. */
  met: Check[];
}

/** Missing before partial, the problem's own before the general, and heavier before lighter. */
function neediest(a: Check, b: Check): number {
  return (
    a.value - b.value ||
    Number(a.group === 'signal') - Number(b.group === 'signal') ||
    b.weight - a.weight ||
    Number(b.required ?? false) - Number(a.required ?? false)
  );
}

/** What was done well, in the words of the point it earned. */
function pointOf(check: Check) {
  const text = check.via
    ? fill(messages.pointVia, { label: check.label, words: check.via })
    : fill(messages.point, { label: check.label });
  return { text, ...targets(check) };
}

interface Blocker {
  id: string;
  severity: 'major';
  title: string;
  detail: string;
  targets?: string[];
}
const blocker = (words: { title: string; detail: string; targets?: string[] }): Blocker => ({
  id: '',
  severity: 'major',
  ...words,
});
const aimedAt = (found: string[]) => (found.length ? { targets: found } : {});

/** What holds a step back. The wiring is named where it is drawn, and elsewhere only said to hold the step back. */
function blockersFor(
  drawing: boolean,
  wrong: ReturnType<typeof mistakes>,
  problems: ReturnType<typeof analysed>['problems'],
  hold: { held: boolean; wired: boolean; analysing: boolean },
): Blocker[] {
  const named = drawing
    ? [
        ...wrong.map(({ id, targets: found }) => blocker({ ...messages.mistakes[id], ...aimedAt(found) })),
        ...problems.map(({ id, targets: found, values }) =>
          blocker({
            title: fill(messages.problems[id].title, values),
            detail: fill(messages.problems[id].detail, values),
            ...aimedAt(found),
          }),
        ),
      ]
    : [];
  const said: Blocker[] = [];
  if (hold.held) said.push(blocker(messages.held));
  if (hold.analysing && !drawing) said.push(blocker(messages.analysed));
  if (hold.wired && !drawing) said.push(blocker(messages.wired));
  return [...named, ...said];
}

/** The general checks that the criteria of a step lean on, each judged once. */
function signalsOf(step: Step, context: Parameters<(typeof SIGNAL_CHECKS)[Signal]>[0]): Map<string, Check> {
  const ids = [...new Set(step.criteria.flatMap((criterion) => criterion.signals))];
  return new Map(
    ids.map((id): [string, Check] => {
      const seen = SIGNAL_CHECKS[id](context);
      const { label, hint } = messages.signals[id];
      return [id, { ...seen, group: 'signal', id, label, hint, weight: 1 }];
    }),
  );
}

/** A design that requests cannot get through, or that is wired wrongly, is held back: how far, and by what. */
function capsOf(step: Step, input: ReviewInput, checks: ProblemChecks | undefined, drawing: boolean) {
  const designed = drawing || step.checks.includes('deepDives');
  const flows = checks ? checks.flows.map((flow) => matchFlow(flow.path, input.graph).value) : [];
  const wrong = designed ? mistakes(input) : [];
  const byPaths = designed ? pathCap(flows) : 4;
  const byWiring = mistakeCap(wrong);
  const problems = designed ? analysed(input).problems : [];
  const byAnalysis = problemCap(problems);
  return { wrong, problems, byPaths, byWiring, byAnalysis, cap: Math.min(byPaths, byWiring, byAnalysis) };
}

/** The checks sorted into those that count, the tips, those met, and those that fell short, in the order to say. */
function sortChecks(
  items: readonly Check[],
  signals: ReadonlyMap<string, Check>,
  content: boolean,
  dives: number,
) {
  // Beside a list, the checks of tidiness are tips: offered last, and counted for nothing.
  const isTip = (check: Check) => items.length > 0 && isForm(check);
  const all = content ? [...items, ...signals.values()].filter((check) => !isTip(check)) : [...items];
  const tips = content ? [...signals.values()].filter((check) => isTip(check) && check.value < 1) : [];
  const met = all.filter((check) => check.value === 1);
  const enoughDives =
    items.filter((item) => item.group === 'deepDives').reduce((sum, item) => sum + item.value, 0) >= dives;
  // Missing before partial, the problem's own before the general, and heavier before lighter.
  const lacking = all
    .filter((check) => check.value < 1 && !(check.group === 'deepDives' && enoughDives))
    .sort(neediest);
  return { isTip, all, tips, met, lacking };
}

/**
 * What was done for this step. A component drawn while another step happened to be chosen is not writing for that
 * step, so only the steps judged on the drawing count it.
 */
function ownOf(step: Step, corpus: Corpus, drawing: boolean) {
  const counted = drawing || step.checks.includes('deepDives');
  return [...corpus.board.filter((unit) => counted || !unit.part), ...corpus.notes].filter(
    (unit) => unit.stepId === step.id,
  );
}

/** A held-back step's blocker as the first thing suggested. */
const blockerSuggestion = ({ title, detail, targets: aimed }: Blocker) => ({
  id: '',
  priority: 1 as const,
  kind: 'change' as const,
  title,
  why: messages.whyHeld,
  how: detail,
  ...(aimed ? { targets: aimed } : {}),
});

function judge(
  step: Step,
  input: ReviewInput,
  corpus: Corpus,
  checks: ProblemChecks | undefined,
  meaning: Judged0 | undefined,
): Judged {
  const units = inScope(corpus, step.id);
  const drawing = step.checks.includes('components') || step.checks.includes('flows');
  const own = ownOf(step, corpus, drawing);
  const dives = DIVES[input.level];
  // Estimates count where the framework asks whether they were made.
  const estimated = step.criteria.find((criterion) => criterion.signals.includes('estimates'))?.id;
  const items = (
    checks ? step.checks.flatMap((group) => expected(group, checks, input, corpus, units, meaning)) : []
  ).map((item) => (item.group === 'estimates' ? { ...item, criterion: estimated } : item));
  const criteria = input.rubric[step.id]!.criteria;
  const known = new Set(criteria.map((criterion) => criterion.id));
  const signals = signalsOf(step, { input, corpus, own, dives });

  // Whether anything was done for this step at all.
  const estimating =
    step.checks.includes('estimates') && !input.lints.some((lint) => lint.id === 'estimates_missing');
  // A deep dive explained on the board was worked through, whichever step was chosen as it was written.
  const dived = items.some(
    (item) => item.group === 'deepDives' && item.value > 0 && item.explained?.counts === 1,
  );
  const content = own.length > 0 || (drawing && input.graph.nodes.length > 0) || estimating || dived;

  const { wrong, problems, byPaths, byWiring, byAnalysis, cap } = capsOf(step, input, checks, drawing);

  const marked = criteria.map(({ id }) => {
    const wanted = step.criteria.find((criterion) => criterion.id === id)?.signals ?? [];
    const general = wanted.map((signal) => signals.get(signal)!);
    const weighed = weigh(id, items, known, general);
    if (!content) return { id, earned: 0, score: 0, evidence: messages.evidence.nothing };
    const earned = criterionScore(weighed, input.level);
    const judgedOn = [...weighed.own, ...weighed.rest];
    return { id, earned, score: Math.min(earned, cap), evidence: evidence(judgedOn) };
  });
  const scored = marked.map(({ id, score, evidence: why }) => ({ id, score, evidence: why }));
  // Whether any criterion would have been marked higher but for a cap.
  const hold = {
    held: marked.some(({ earned }) => earned > byPaths),
    wired: marked.some(({ earned }) => earned > byWiring),
    analysing: marked.some(({ earned }) => earned > byAnalysis),
  };

  const blockers = content ? blockersFor(drawing, wrong, problems, hold) : [];

  const { isTip, all, tips, met, lacking } = sortChecks(items, signals, content, dives);

  const score = stepScore(scored, criteria);
  let coverage: StepEvent['coverage'] = 'none';
  if (content) coverage = score >= 3 ? 'full' : 'partial';
  const status = statusOf(coverage, score);
  const values = { step: step.title, met: met.length, total: all.length };

  const gap = (check: Check) => ({
    id: '',
    severity: severityOf(check),
    title: fill(check.value ? messages.partialGap : messages.gap, { label: check.label }),
    detail: unexplained(check) ?? check.hint,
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
      didWell: content ? met.slice(0, LIMITS.didWell).map(pointOf) : [],
      gaps: content
        ? [...blockers, ...lacking.map(gap)].slice(0, LIMITS.gaps)
        : [{ id: '', severity: 'major', title: messages.empty.title, detail: messages.empty.detail }],
      suggestions: [
        ...blockers.map(blockerSuggestion),
        ...(content
          ? [...lacking, ...tips]
          : [...items, ...signals.values()].filter((one) => one.value < 1)
        ).map((check, index) => {
          const suggestion = suggestionOf(check, index + blockers.length);
          return isTip(check) ? { ...suggestion, priority: 3 as const } : suggestion;
        }),
      ].slice(0, LIMITS.suggestions),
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

/**
 * `meaning` is how near the board's wording is to each item, from the meaning judge. Left out, the check goes
 * by words alone; `null` says the judge was asked and could not run, and the result says so.
 */
export function runCheck(
  input: ReviewInput,
  checks?: ProblemChecks,
  meaning?: Meaning | null,
): ReviewEvent[] {
  const framework = frameworkOf(input.framework.id);
  const corpus = corpusOf(input, framework);
  const steps = framework.steps.filter((step) => input.rubric[step.id]);
  const judging = meaning ? { rows: meaning, units: meaningUnits(corpus) } : undefined;
  const judged = steps.map((step) => ({ step, ...judge(step, input, corpus, checks, judging) }));
  const { method, noList, noMeaning } = messages.assumptions;
  const said = [method, ...(checks ? [] : [noList]), ...(meaning === null && checks ? [noMeaning] : [])];
  return [
    { t: 'meta', schemaVersion: 1, confidence: 'low', assumptions: said },
    ...judged.map((one) => one.event),
    across(input, steps),
    summing(judged, input),
    { t: 'end' },
  ];
}
