/**
 * The two fixture boards of a problem (section 15.3), made from its brief and its expected parts: a good
 * one that draws and writes what the list asks for, and a thin one a beginner might leave behind.
 */
import components from '../data/components.json' with { type: 'json' };
import type { BoardData, BoardMeta } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import type { Problem } from '../interview/problems.ts';
import { sketch } from '../serialize/testing.ts';
import type { ProblemChecks } from './checks.ts';
import { phrase, says, searchable } from './words.ts';

export type ListedProblem = Problem & { checks: ProblemChecks };

const library = new Map(
  components.groups
    .flatMap((group): { kind: string; name?: string }[] => group.components)
    .map(({ kind, name }) => [kind, name ?? kind]),
);
type Method = NonNullable<Notes['api']>['endpoints'][number]['method'];
export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
const bare = (label: string) => capital(label.replace(/^(?:a|an|the) /, ''));
/** Kinds that take work to be done later, so an arrow into one is asynchronous. */
const LATER = new Set(['queue', 'pubsub_topic', 'stream_log', 'event_bus', 'dead_letter_queue']);
/** Kinds that stand between the callers and whatever answers them. */
const DOORS = new Set(['load_balancer', 'api_gateway', 'reverse_proxy']);
const SERVICES = new Set(['service', 'monolith', 'serverless_fn', 'worker']);
const ANSWERS = new Set([...SERVICES, ...DOORS]);

export interface Part {
  /** Left out where the list knows the part only by words. */
  kind?: string;
  name: string;
}

/** The parts the list asks for, each with a kind where it is one of the library's, or known only by words. */
function partsOf(wanted: ProblemChecks['components']): Part[] {
  return wanted
    .filter((one) => one.required)
    .map((one) => {
      const kind = one.anyOf.find((name) => library.has(name));
      if (kind) return { kind, name: bare(one.label) };
      // A part known only by words says one of them: a service where the words are a service's, and a
      // plain box otherwise.
      const named = says(searchable(one.label), one.anyOf.map(phrase));
      const name = named ? bare(one.label) : `${bare(one.label)} (${one.anyOf[0]})`;
      const serves = one.anyOf.some((word) => /(?:service|server|engine)$/.test(word));
      return serves ? { kind: 'service', name } : { name };
    });
}

/** The part a hop of a flow stands for: one drawn already and not yet used by the flow, or a new one. */
function partFor(parts: Part[], hop: string, used: number[]): number {
  const either = hop.split('|');
  for (const kind of either) {
    const at = parts.findIndex((part, i) => part.kind === kind && !used.includes(i));
    if (at >= 0) return at;
  }
  return parts.push({ kind: either[0]!, name: library.get(either[0]!)! }) - 1;
}

/**
 * A flow names the parts a request must pass, not all of them: what a caller reaches it through the door, and no
 * door leads straight to a store.
 */
function throughDoor(parts: Part[], used: number[], door: number, main: () => number): void {
  if (door >= 0 && !used.includes(door) && parts[used[0]!]!.kind!.startsWith('client_')) {
    used.splice(1, 0, door);
  }
  const after = used.indexOf(door) + 1;
  const behind = after ? used[after] : undefined;
  if (behind !== undefined && !ANSWERS.has(parts[behind]!.kind!)) {
    const service = main() < 0 ? parts.push({ kind: 'service', name: 'Service' }) - 1 : main();
    if (!used.includes(service)) used.splice(after, 0, service);
  }
}

type Join = (from: number, to: number, said: string) => void;

/** What no flow passes through hangs off the busiest part that does work, and a copy off what it copies. */
function hangOff(
  parts: Part[],
  all: readonly { from: number; to: number }[],
  join: Join,
  door: number,
  main: () => number,
): void {
  const degree = (i: number) => all.filter(({ from, to }) => from === i || to === i).length;
  const works = parts.flatMap(({ kind = '' }, i) => (SERVICES.has(kind) || LATER.has(kind) ? [i] : []));
  const hub = works.reduce((best, i) => (degree(i) > degree(best) ? i : best), Math.max(0, main()));
  const stored = parts.findIndex(({ kind = '' }) => kind.startsWith('db_') || kind === 'stream_log');
  const joined = new Set(all.flatMap(({ from, to }) => [from, to]));
  parts.forEach(({ kind = '', name }, i) => {
    if (joined.has(i)) return;
    if (/replica|follower|standby/i.test(name) && stored >= 0) join(stored, i, 'copies to');
    else if (SERVICES.has(kind) && door >= 0) join(door, i, 'uses');
    else if (i !== hub) join(hub, i, 'uses');
  });
}

/** The parts of the list and the arrows of its flows. */
function design({ components: wanted, flows }: ProblemChecks) {
  const parts = partsOf(wanted);
  const arrows = new Map<string, { from: number; to: number; said: string }>();
  const join: Join = (from, to, said) => {
    if (!arrows.has(`${from}>${to}`)) arrows.set(`${from}>${to}`, { from, to, said });
  };

  const door = parts.findIndex((part) => DOORS.has(part.kind!));
  const main = () => parts.findIndex((part) => SERVICES.has(part.kind!));

  for (const flow of flows) {
    const used: number[] = [];
    for (const hop of flow.path) used.push(partFor(parts, hop, used));
    throughDoor(parts, used, door, main);
    for (let i = 1; i < used.length; i++) join(used[i - 1]!, used[i]!, flow.label);
  }

  hangOff(parts, [...arrows.values()], join, door, main);
  return { parts, arrows: [...arrows.values()] };
}

/** How far along the arrows each part is, leaving out any that would lead back. */
function columns(count: number, arrows: readonly { from: number; to: number }[]): number[] {
  const column = new Array<number>(count).fill(0);
  const state = new Array<'new' | 'open' | 'done'>(count).fill('new');
  const forward: { from: number; to: number }[] = [];
  const order: number[] = [];
  const visit = (at: number) => {
    state[at] = 'open';
    for (const arrow of arrows.filter(({ from }) => from === at)) {
      if (state[arrow.to] === 'open') continue;
      forward.push(arrow);
      if (state[arrow.to] === 'new') visit(arrow.to);
    }
    state[at] = 'done';
    order.push(at);
  };
  const entered = new Set(arrows.map(({ to }) => to));
  for (let i = 0; i < count; i++) if (!entered.has(i) && state[i] === 'new') visit(i);
  for (let i = 0; i < count; i++) if (state[i] === 'new') visit(i);
  for (const at of order.reverse()) {
    for (const { from, to } of forward) {
      if (from === at) column[to] = Math.max(column[to]!, column[at]! + 1);
    }
  }
  return column;
}

/** Lays the parts out in columns along the arrows, and draws them and the arrows on the sketch. */
export function draw(
  s: ReturnType<typeof sketch>,
  parts: readonly Part[],
  arrows: readonly { from: number; to: number; said?: string; later?: boolean }[],
  /** How many copies each part other than a client is drawn with; null says nothing of copies. */
  copies: number | null = 2,
) {
  const column = columns(parts.length, arrows);
  const filled: number[] = [];
  const rows = column.map((at) => (filled[at] = (filled[at] ?? -1) + 1));
  const boxes = parts.map(({ kind, name }, i) => {
    // Each column sits about the middle, every other one a little lower, so that few arrows run through
    // a box on their way.
    const middle = filled[column[i]!]! / 2;
    const [x, y] = [column[i]! * 380, (rows[i]! - middle) * 220 + (column[i]! % 2) * 60];
    const sd = kind && {
      kind,
      ...(kind.startsWith('client_') || copies === null ? {} : { replicas: copies }),
    };
    const id = s.add({ type: 'rectangle', x, y, width: 220, height: 110, customData: sd ? { sd } : {} });
    s.label(id, name);
    return id;
  });
  for (const { from, to, said, later = LATER.has(parts[to]!.kind ?? '') } of arrows) {
    s.arrow(boxes[from]!, boxes[to]!, {
      ...(said ? { said } : {}),
      ...(later ? { mode: 'async', dashed: true } : {}),
    });
  }
}

const meta = (problem: Problem, board: string): Partial<BoardMeta> => ({
  title: `${problem.title}: ${board} board`,
  problem: { id: problem.id, title: problem.title, summary: problem.summary },
});

export function goodBoardOf(problem: ListedProblem): BoardData {
  const { checks, brief } = problem;
  const { parts, arrows } = design(checks);
  const s = sketch();

  draw(s, parts, arrows);

  const asked = (criterion: string) => checks.requirements.filter((one) => one.criterion === criterion);
  const said = (one: { label: string; aliases: string[] }) => `${capital(one.label)}: ${one.aliases[0]}`;
  const endpoints = checks.api.map(({ aliases, method = 'POST', label }) => {
    const call = /^(get|post|put|patch|delete) (\S.*)$/.exec(aliases[0]!);
    return {
      method: (call ? call[1]!.toUpperCase() : method) as Method,
      path: call ? call[2]! : `/${aliases[0]!.replace(/[^a-z0-9]+/g, '-')}`,
      request: `{ ${aliases[0]} }`,
      response: `returns the result of ${label}`,
    };
  });

  return s.board(meta(problem, 'good'), {
    requirements: {
      functional: checks.requirements
        .filter((one) => !['nonfunctional_quantified', 'clarification_and_scope'].includes(one.criterion!))
        .map(said),
      nonFunctional: asked('nonfunctional_quantified').map((one) => ({ text: said(one), target: '99.9%' })),
      outOfScope: asked('clarification_and_scope').map(said),
      assumptions: brief.scaleNotes,
      clarifyingQs: brief.askTheInterviewer.map((q) => ({ q })),
      estimates: {
        dau: 1_000_000,
        results: {
          avgReadQps: 1200,
          avgWriteQps: 120,
          peakReadQps: 3600,
          peakWriteQps: 360,
          storagePerDayBytes: 5e8,
          totalStorageBytes: 9e11,
          bandwidthBytesPerSec: 6e5,
        },
      },
    },
    core_entities: {
      entities: checks.entities.map((one) => ({
        name: capital(one.aliases[0]!),
        description: `${capital(one.label)}; has an id and belongs to one owner, with many records`,
        keyFields: ['id'],
      })),
    },
    api: { endpoints, auth: 'Token, with an idempotency key on writes', pagination: 'cursor' },
    data_flow: {
      steps: [
        ...checks.flows.map((flow) => {
          const stops = flow.path.map((hop) => library.get(hop.split('|')[0]!)!);
          return `${capital(flow.label)}: ${stops.join(', then ')}`;
        }),
        'If a step fails, retry it after a timeout',
      ],
    },
    high_level_design: {
      decisions: checks.components
        .filter((one) => one.required)
        .map((one) => ({
          decision: `Add ${one.label}`,
          reason: `${one.hint} Chosen because the simpler design does not hold up.`,
        })),
    },
    deep_dives: {
      topics: checks.deepDives.map((one) => ({
        title: capital(one.label),
        notes: `${capital(one.aliases[0]!)} and ${one.aliases[1]}, sized for 10000 requests a second`,
        tradeoffs:
          'This rather than the simpler way, because it holds at this scale, at the cost of more moving parts.',
      })),
      wrapUp: {
        failureModes: 'Retry with a timeout, then fail over to a replica',
        monitoring: 'Alert on the error rate',
      },
    },
  });
}

/** Three boxes and a line of each of the first two notes. */
export function thinBoardOf(problem: ListedProblem): BoardData {
  const s = sketch();
  const app = s.box(0, 0, 'App', { kind: 'client_web' });
  const server = s.box(340, 0, 'Server', { kind: 'service' });
  const database = s.box(680, 0, 'Database', { kind: 'db_sql' });
  s.arrow(app, server);
  s.arrow(server, database);
  return s.board(meta(problem, 'thin'), {
    requirements: {
      functional: [problem.brief.keyActions[0]!],
      nonFunctional: [],
      outOfScope: [],
      assumptions: [],
      clarifyingQs: [],
    },
    core_entities: { entities: [{ name: capital(problem.checks.entities[0]!.aliases[0]!) }] },
  });
}

/**
 * The good board with each thing said by what it is, and not by the words the list looks for: "making a short
 * link" where the good board says "shorten". The drawing is the same. Only a judge of meaning can see that the
 * notes say what the list asks for.
 */
export function rewordedBoardOf(problem: ListedProblem): BoardData {
  const { checks } = problem;
  const good = goodBoardOf(problem);
  const said = (label: string) => capital(label);
  const notes = good.notes as Record<string, unknown> & {
    requirements: {
      functional: string[];
      nonFunctional: { text: string; target: string }[];
      outOfScope: string[];
    };
  };
  const asked = (criterion: string) => checks.requirements.filter((one) => one.criterion === criterion);
  const rest = checks.requirements.filter(
    (one) => !['nonfunctional_quantified', 'clarification_and_scope'].includes(one.criterion!),
  );
  return {
    ...good,
    meta: { ...good.meta, title: `${problem.title}: reworded board` },
    notes: {
      ...notes,
      requirements: {
        ...notes.requirements,
        functional: rest.map((one) => said(one.label)),
        nonFunctional: asked('nonfunctional_quantified').map((one) => ({
          text: said(one.label),
          target: '99.9%',
        })),
        outOfScope: asked('clarification_and_scope').map((one) => said(one.label)),
      },
      core_entities: {
        entities: checks.entities.map((one) => ({
          name: said(one.label),
          description: 'Has an id and belongs to one owner, with many records',
          keyFields: ['id'],
        })),
      },
      api: {
        endpoints: checks.api.map(({ label, method = 'POST' }) => ({
          method: method as Method,
          path: `/${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
          request: `{ ${label} }`,
          response: `returns the result of ${label}`,
        })),
        auth: 'Token, with an idempotency key on writes',
        pagination: 'cursor',
      },
      deep_dives: {
        topics: checks.deepDives.map((one) => ({
          title: said(one.label),
          notes: `${said(one.label)}, sized for 10000 requests a second`,
          tradeoffs:
            'This rather than the simpler way, because it holds at this scale, at the cost of more moving parts.',
        })),
        wrapUp: {
          failureModes: 'Retry with a timeout, then fail over to a replica',
          monitoring: 'Alert on the error rate',
        },
      },
    },
  } as BoardData;
}
