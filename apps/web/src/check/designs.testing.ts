/**
 * Hand-written designs for some problems (`fixtures/designs/`), each in four strengths, to show that the
 * check tells a sound design from a weak one and a miswired one, whatever the words in the lists.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BoardData } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import { sketch } from '../serialize/testing.ts';
import { draw, type Part } from './problemBoard.testing.ts';

export interface Design {
  nodes: [key: string, kind: string, name: string][];
  edges: [from: string, to: string, said: string, mode?: 'async'][];
  requirements: {
    functional: string[];
    nonFunctional: [string, string][];
    outOfScope: string[];
    assumptions: string[];
    questions: string[];
  };
  entities: [name: string, description: string, key: string][];
  api: [method: string, path: string, request: string, response: string][];
  flow: string[];
  decisions: [decision: string, reason: string][];
  dives: [title: string, notes: string, tradeoffs: string][];
  failures: string;
  monitoring: string;
}

/** From the best to the worst, and then the strong design's words with the wrong wiring. */
export const STRENGTHS = ['strong', 'average', 'weak', 'broken', 'miswired'] as const;
export type Strength = (typeof STRENGTHS)[number];

const folder = fileURLToPath(new URL('../../../../fixtures/designs/', import.meta.url));
export const readDesign = (id: string): Design =>
  JSON.parse(readFileSync(`${folder}${id}.json`, 'utf8')) as Design;

const ESTIMATES = {
  dau: 1_000_000,
  results: {
    avgReadQps: 4000,
    avgWriteQps: 40,
    peakReadQps: 12_000,
    peakWriteQps: 120,
    storagePerDayBytes: 5e9,
    totalStorageBytes: 3e12,
    bandwidthBytesPerSec: 4e6,
  },
};

type Method = NonNullable<Notes['api']>['endpoints'][number]['method'];
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'RPC', 'WS']);

/** How much of each list an engineer leaves: all of it, or the first few. */
interface Share {
  full: boolean;
  some: boolean;
  keep: <T>(list: T[], most: number) => T[];
}

function requirementsOf(design: Design, { full, some, keep }: Share): Notes['requirements'] {
  const r = design.requirements;
  return {
    functional: keep(r.functional, some ? 3 : 2),
    nonFunctional: keep(r.nonFunctional, some ? 2 : 0).map(([text, target]) => ({
      text,
      ...(full ? { target } : {}),
    })),
    outOfScope: full ? r.outOfScope : [],
    assumptions: full ? r.assumptions : [],
    clarifyingQs: (full ? r.questions : []).map((q) => ({ q })),
    ...(full ? { estimates: ESTIMATES } : {}),
  };
}

function apiOf(design: Design, { full, some, keep }: Share): Notes['api'] {
  return {
    endpoints: keep(design.api, some ? 3 : 0).map(([method, path, request, response]) => ({
      method: (METHODS.has(method) ? method : 'POST') as Method,
      path,
      ...(full ? { request, response } : {}),
    })),
    ...(full ? { auth: 'Token', pagination: 'cursor' } : {}),
  };
}

function divesOf(design: Design, { full, some, keep }: Share): Notes['deep_dives'] {
  return {
    topics: keep(design.dives, some ? 2 : 0).map(([title, notes, tradeoffs]) => ({
      title,
      notes,
      ...(full ? { tradeoffs } : {}),
    })),
    ...(full ? { wrapUp: { failureModes: design.failures, monitoring: design.monitoring } } : {}),
  };
}

/** What an engineer leaves when time runs short: the first of each, and the reasons not given. */
function notesOf(design: Design, strength: Strength): Notes {
  const full = strength === 'strong' || strength === 'miswired';
  const some = strength === 'average';
  const share: Share = { full, some, keep: (list, most) => (full ? list : list.slice(0, most)) };
  const thin = strength === 'weak' || strength === 'broken';
  return {
    requirements: requirementsOf(design, share),
    core_entities: {
      entities: share.keep(design.entities, some ? 3 : 2).map(([name, description, key]) => ({
        name,
        ...(full ? { description, keyFields: [key] } : {}),
      })),
    },
    ...(thin ? {} : { api: apiOf(design, share) }),
    ...(full ? { data_flow: { steps: design.flow } } : {}),
    high_level_design: {
      decisions: share.keep(design.decisions, some ? 1 : 0).map(([decision, reason]) => ({
        decision,
        ...(full ? { reason } : {}),
      })),
    },
    ...(thin ? {} : { deep_dives: divesOf(design, share) }),
  };
}

/** The parts and arrows each strength draws. */
function drawing(design: Design, strength: Strength) {
  const all = design.nodes;
  const keptKeys = (() => {
    if (strength === 'strong' || strength === 'miswired') return all.map(([key]) => key);
    if (strength === 'average') return all.slice(0, Math.ceil((all.length * 2) / 3)).map(([key]) => key);
    // Weak: the first caller, something that does work, and a store, in a line.
    const first = (test: (kind: string) => boolean, not: string[] = []) =>
      all.find(([key, kind]) => test(kind) && !not.includes(key))?.[0];
    const caller = first((kind) => kind.startsWith('client_')) ?? all[0]![0];
    const store = first((kind) => /^db_|^stream_log$|^cache$/.test(kind), [caller])!;
    const middle =
      first((kind) => ['service', 'monolith', 'worker'].includes(kind), [caller, store]) ??
      first(() => true, [caller, store])!;
    return [caller, middle, store];
  })();
  const parts: Part[] = keptKeys.map((key) => {
    const [, kind, name] = all.find(([one]) => one === key)!;
    return { kind, name };
  });
  const at = (key: string) => keptKeys.indexOf(key);
  let arrows: { from: number; to: number; said?: string; later?: boolean }[];
  if (strength === 'weak' || strength === 'broken') {
    arrows = parts.slice(1).map((_, i) => ({ from: i, to: i + 1, later: false }));
  } else {
    arrows = design.edges
      .filter(([from, to]) => at(from) >= 0 && at(to) >= 0)
      .map(([from, to, said, mode]) => ({
        from: at(from),
        to: at(to),
        said,
        ...(mode ? { later: true } : {}),
      }));
  }
  if (strength === 'broken') {
    // The caller goes straight to the store, and the service's arrow runs back.
    arrows = [
      { from: 0, to: 2, later: false },
      { from: 2, to: 1, later: false },
    ];
  }
  if (strength === 'miswired') {
    const store = parts.findIndex((part) => part.kind?.startsWith('db_'));
    arrows = arrows.map(({ from, to, ...rest }) => ({ ...rest, from: to, to: from }));
    const client = parts.findIndex((part) => part.kind?.startsWith('client_'));
    if (store >= 0 && client >= 0) arrows.push({ from: client, to: store, said: 'reads', later: false });
  }
  return { parts, arrows };
}

export function designBoard(
  design: Design,
  strength: Strength,
  meta: { id: string; title: string; summary: string },
  level: 'junior' | 'mid' | 'senior' | 'staff' = 'senior',
  copies: number | null = 2,
): BoardData {
  const s = sketch();
  const { parts, arrows } = drawing(design, strength);
  draw(s, parts, arrows, copies);
  return s.board(
    { title: `${meta.title}: ${strength} design`, problem: meta, level },
    notesOf(design, strength),
  );
}
