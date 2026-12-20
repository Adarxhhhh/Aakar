import { describe, expect, it } from 'vitest';
import type { BoardData, BoardMeta } from '../files/board.ts';
import type { Notes } from '../files/notes.ts';
import { frameworkOf, FRAMEWORKS } from '../interview/frameworks.ts';
import en from '../locales/en.json' with { type: 'json' };
import { buildReviewInput } from './reviewInput.ts';
import { sketch, type Meaning } from './testing.ts';

type Sketch = ReturnType<typeof sketch>;

const lintsOf = (board: BoardData) => buildReviewInput(board).lints;
const idsOf = (board: BoardData) => [...new Set(lintsOf(board).map((lint) => lint.id))];
const fired = (s: Sketch, id: string, meta: Partial<BoardMeta> = {}, notes: Notes = {}) =>
  lintsOf(s.board(meta, notes)).filter((lint) => lint.id === id);

/** Draws a chain of components, each calling the next. */
function chain(s: Sketch, ...kinds: (string | [string, Meaning])[]) {
  const ids = kinds.map((entry, i) => {
    const [kind, meaning] = typeof entry === 'string' ? [entry, {}] : entry;
    return s.box(i * 300, 0, kind, { kind, ...meaning });
  });
  ids.slice(1).forEach((id, i) => s.arrow(ids[i]!, id, { said: 'call' }));
  return ids;
}

const NOTES: Notes = {
  requirements: {
    functional: ['Shorten'],
    nonFunctional: [],
    outOfScope: [],
    assumptions: [],
    clarifyingQs: [],
    estimates: { dau: 1000 },
  },
  core_entities: { entities: [{ name: 'Link' }] },
  api: { endpoints: [{ method: 'POST', path: '/links' }] },
};

describe('lints', () => {
  it('finds nothing to say about a sound board', () => {
    const s = sketch();
    chain(s, 'client_web', ['load_balancer', { replicas: 2 }], 'service', ['db_sql', { replicas: 3 }]);
    expect(lintsOf(s.board({}, NOTES))).toEqual([]);
  });

  it('has wording for every finding, and no gap left unfilled', () => {
    const s = sketch();
    chain(s, 'db_sql', 'service', 'queue');
    s.box(0, 500);
    s.arrow([900, 900], [1200, 900]);
    for (const { message } of lintsOf(s.board())) {
      expect(message).not.toMatch(/\{\{|undefined/);
      expect(message.charAt(0)).not.toMatch(/[a-z]/);
    }
    expect(Object.keys(en.lints)).toHaveLength(16);
  });

  it('calls an empty board an error, and says nothing else about the drawing', () => {
    const found = lintsOf(sketch().board());
    expect(found.filter((lint) => lint.severity === 'error').map((lint) => lint.id)).toEqual(['empty_board']);
    expect(found.map((lint) => lint.id)).not.toContain('no_client');
  });

  it('names what has no label, and what stands alone', () => {
    const s = sketch();
    s.box(0, 0);
    s.box(300, 0);
    s.box(600, 0, 'Metrics');
    expect(fired(s, 'unlabelled_node')).toMatchObject([
      { severity: 'warn', message: '2 components have no label.', targets: ['n1', 'n2'] },
    ]);
    expect(fired(s, 'orphan_node')).toHaveLength(3);
  });

  it('points at an arrow that joins nothing at one end', () => {
    const s = sketch();
    const cache = s.box(0, 0, 'Cache');
    s.arrow(cache, [500, 40]);
    expect(fired(s, 'dangling_arrow')).toEqual([
      {
        id: 'dangling_arrow',
        severity: 'warn',
        message: 'The arrow near “Cache” is not connected at one end.',
        targets: ['d1', 'n1'],
        stepId: 'high_level_design',
      },
    ]);
  });

  it('asks for a client, and for something in front of the services', () => {
    const none = sketch();
    chain(none, 'service', 'db_sql');
    expect(fired(none, 'no_client')).toHaveLength(1);

    const bare = sketch();
    chain(bare, 'client_web', 'service');
    expect(fired(bare, 'no_entry_point')).toMatchObject([{ targets: ['n2'] }]);

    const around = sketch();
    const [client, , service] = chain(around, 'client_web', 'api_gateway', 'service');
    expect(fired(around, 'no_entry_point')).toEqual([]);
    around.arrow(client!, service!);
    expect(fired(around, 'no_entry_point')).toHaveLength(1);

    const behind = sketch();
    chain(behind, 'client_web', 'waf', 'load_balancer', 'service');
    expect(fired(behind, 'no_entry_point')).toEqual([]);
  });

  it('watches how data is kept', () => {
    const s = sketch();
    chain(s, 'db_sql', 'service', 'cache');
    expect(fired(s, 'datastore_without_writer')).toMatchObject([{ targets: ['n1'] }]);
    expect(fired(s, 'single_instance_datastore')).toHaveLength(2);

    const copied = sketch();
    chain(copied, 'service', ['db_sql', {}], ['db_sql', { role: 'replica' }]);
    expect(fired(copied, 'single_instance_datastore')).toEqual([]);

    const files = sketch();
    chain(files, 'service', 'object_store');
    expect(fired(files, 'single_instance_datastore')).toEqual([]);
  });

  it('notes a gateway or balancer with one copy', () => {
    const s = sketch();
    chain(s, 'client_web', 'cdn', 'load_balancer', ['api_gateway', { replicas: 2 }]);
    expect(fired(s, 'single_instance_entry')).toMatchObject([{ targets: ['n3'] }]);
  });

  it('notices arrows that say nothing once they are the greater part', () => {
    const s = sketch();
    const [a, b] = chain(s, 'client_web', 'service');
    s.arrow(b!, a!);
    expect(fired(s, 'unlabelled_edges_ratio')).toEqual([]);
    s.arrow(a!, b!);
    expect(fired(s, 'unlabelled_edges_ratio')).toMatchObject([{ targets: expect.any(Array) }]);
  });

  it('counts the calls a request waits through', () => {
    const short = sketch();
    chain(short, 'client_web', 'service', 'service', 'service', 'db_sql');
    expect(fired(short, 'sync_chain_depth')).toEqual([]);

    const long = sketch();
    chain(long, 'client_web', 'service', 'service', 'service', 'service', 'db_sql');
    expect(fired(long, 'sync_chain_depth')).toMatchObject([
      { targets: ['n1', 'n2', 'n3', 'n4', 'n5', 'n6'] },
    ]);
  });

  it('asks who writes to a queue and who reads from it', () => {
    const s = sketch();
    chain(s, 'service', 'queue');
    expect(fired(s, 'async_without_consumer')).toMatchObject([
      { message: 'Nothing is shown reading from “queue”.' },
    ]);

    const whole = sketch();
    chain(whole, 'service', 'queue', 'worker');
    expect(fired(whole, 'async_without_consumer')).toEqual([]);
  });

  it('asks for notes on the early steps, unless the board has words for them', () => {
    const s = sketch();
    expect(fired(s, 'step_notes_empty').map((lint) => lint.stepId)).toEqual([
      'requirements',
      'core_entities',
      'api',
    ]);
    s.text(0, 0, 'GET /links', { step: 'api' });
    const notes: Notes = {
      core_entities: { entities: [{ name: ' ' }] },
      api: { endpoints: [{ method: 'GET', path: '' }] },
      requirements: { ...NOTES.requirements!, functional: [] },
    };
    // A method alone, a blank name and a calculator's numbers are not notes.
    expect(fired(s, 'step_notes_empty', {}, notes).map((lint) => lint.stepId)).toEqual([
      'requirements',
      'core_entities',
    ]);
  });

  it('reads the notes of the other frameworks', () => {
    for (const framework of FRAMEWORKS) {
      const s = sketch();
      const custom = Object.fromEntries(framework.notedSteps.map((id) => [id, ['said']]));
      const notes = framework.id === 'standard-v1' ? NOTES : { custom };
      expect(fired(s, 'step_notes_empty', { frameworkId: framework.id }, notes)).toEqual([]);
    }
  });

  it('counts a calculator, or a capacity box, as estimates', () => {
    const s = sketch();
    expect(fired(s, 'estimates_missing')).toHaveLength(1);
    expect(fired(s, 'estimates_missing', {}, NOTES)).toEqual([]);
    s.text(0, 0, '10k reads a second', { kind: 'capacity_box' });
    expect(fired(s, 'estimates_missing')).toEqual([]);
  });

  it('says when a step ran well past its time', () => {
    const { steps } = frameworkOf('standard-v1');
    const timer = (seconds: number, durationMin: number | null) => ({
      elapsedByStepSec: { requirements: seconds },
      startedAt: null,
      pausedAt: null,
      durationMin,
    });
    const meant = 45 * 60 * steps[0]!.timeShare;
    const s = sketch();
    expect(fired(s, 'time_overrun', { timer: timer(meant * 1.5, 45) })).toEqual([]);
    expect(fired(s, 'time_overrun', { timer: timer(meant * 2, 45) })).toMatchObject([
      { stepId: 'requirements', message: 'Requirements took 200% of its time.' },
    ]);
    expect(fired(s, 'time_overrun', { timer: timer(meant * 2, null) })).toEqual([]);
  });

  it('says when too many shapes are unnamed boxes', () => {
    const s = sketch();
    s.box(0, 0, 'API');
    s.box(300, 0, 'Frobnicator');
    expect(idsOf(s.board())).toContain('unknown_kind_ratio');
    s.box(600, 0, 'Cache');
    expect(idsOf(s.board())).not.toContain('unknown_kind_ratio');
  });
});
