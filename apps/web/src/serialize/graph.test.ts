import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Element } from '../engine/index.ts';
import { frameworkOf } from '../interview/frameworks.ts';
import { COMPONENTS } from '../palette/catalogue.ts';
import inference from '../data/inference.json' with { type: 'json' };
import { buildSceneGraph } from './graph.ts';
import { inferenceSchema, inferKind } from './inference.ts';
import { sketch } from './testing.ts';

const framework = frameworkOf('standard-v1');
const graphOf = (s: ReturnType<typeof sketch>, notes = {}) =>
  buildSceneGraph({ elements: s.engine.elements(), notes, framework });

describe('the words that name a component', () => {
  it('is a list the schema takes, naming only components there are', () => {
    expect(inferenceSchema.safeParse(inference).success).toBe(true);
    const kinds = new Set(COMPONENTS.map((component) => component.kind));
    expect(inference.filter((rule) => !kinds.has(rule.kind))).toEqual([]);
  });

  it.each([
    ['Redis', 'cache'],
    ['Memcached cluster', 'cache'],
    ['Kafka', 'queue'],
    ['SQS queues', 'queue'],
    ['Postgres (users)', 'db_sql'],
    ['Users table', 'db_sql'],
    ['Orders (Redis)', 'cache'],
    ['MySQL', 'db_sql'],
    ['User database', 'db_sql'],
    ['User service', 'service'],
    ['Cache service', 'service'],
    ['Notification service', 'notification_service'],
    ['API Gateway', 'api_gateway'],
    ['Load balancers', 'load_balancer'],
    ['Dead letter queue', 'dead_letter_queue'],
    ['Mobile app', 'client_mobile'],
    ['Clients', 'client_web'],
  ])('reads %s as %s', (label, kind) => {
    expect(inferKind(label)).toBe(kind);
  });

  it.each(['Shortener', '', 'libraries', 'we could put a cache in front of this if it is slow'])(
    'says nothing about "%s"',
    (label) => {
      expect(inferKind(label)).toBeUndefined();
    },
  );
});

describe('nodes', () => {
  it('takes a kind from the library first, then from the words, then from neither', () => {
    const s = sketch();
    s.box(0, 0, 'Sessions', { kind: 'cache', tech: 'Redis', replicas: 3 });
    s.box(300, 0, 'Postgres');
    s.box(600, 0, 'Thing', { kind: 'from_a_newer_version' });
    expect(graphOf(s).graph.nodes).toMatchObject([
      { id: 'n1', kind: 'cache', kindSource: 'palette', label: 'Sessions', tech: 'Redis', replicas: 3 },
      { id: 'n2', kind: 'db_sql', kindSource: 'inferred', label: 'Postgres' },
      { id: 'n3', kind: 'generic_box', kindSource: 'unknown', label: 'Thing' },
    ]);
  });

  it('numbers them in reading order, a band of rows at a time', () => {
    const s = sketch();
    s.box(400, 0, 'b');
    s.box(0, 200, 'c');
    s.box(0, 30, 'a');
    expect(graphOf(s).graph.nodes.map((node) => node.label)).toEqual(['a', 'b', 'c']);
  });

  it('takes loose words inside a shape as its label', () => {
    const s = sketch();
    s.box(0, 0);
    s.text(40, 20, 'Redis');
    const { graph } = graphOf(s);
    expect(graph.nodes).toMatchObject([{ label: 'Redis', kind: 'cache' }]);
    expect(graph.annotations).toEqual([]);
  });

  it('keeps words and sticky notes apart from the design', () => {
    const s = sketch();
    const api = s.box(0, 0, 'API');
    const note = s.box(400, 0, 'Is this needed?', { kind: 'sticky_note' });
    s.arrow(note, api);
    s.text(0, 300, 'Read path first');
    const { graph, loose } = graphOf(s);
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toEqual([]);
    expect(loose).toEqual([]);
    expect(graph.annotations).toEqual([
      { id: 'a1', text: 'Is this needed?', attachedTo: 'n1' },
      { id: 'a2', text: 'Read path first' },
    ]);
  });

  it('names a step for words only where one was chosen, or a deep-dive frame holds them', () => {
    const s = sketch();
    s.text(0, 0, 'Loose');
    s.text(0, 300, 'Tagged', { step: 'api' });
    s.text(0, 600, 'Chosen', { step: 'high_level_design' });
    s.frame(400, 0, 400, 400, 'Hot links', { step: 'deep_dives' });
    s.text(420, 100, 'Framed');
    const steps = graphOf(s).graph.annotations.map((note) => [note.text, note.stepId]);
    expect(Object.fromEntries(steps)).toEqual({
      Loose: undefined,
      Tagged: 'api',
      Chosen: 'high_level_design',
      Framed: 'deep_dives',
    });
  });

  it('counts words that an arrow joins as a node', () => {
    const s = sketch();
    const from = s.text(0, 0, 'Browser');
    s.arrow(from, s.box(300, 0, 'CDN'));
    expect(graphOf(s).graph.nodes.map((node) => node.kind)).toEqual(['client_web', 'cdn']);
  });
});

describe('edges', () => {
  it('folds the label, protocol and mode of an arrow into an edge', () => {
    const s = sketch();
    const a = s.box(0, 0, 'API');
    const b = s.box(400, 0, 'Jobs', { kind: 'queue' });
    s.arrow(a, b, { said: 'enqueue', dashed: true });
    s.arrow(b, a, { protocol: 'gRPC', mode: 'sync', seq: 2, qps: '1k', payload: '1 KB' });
    expect(graphOf(s).graph.edges).toEqual([
      expect.objectContaining({
        from: 'n1',
        to: 'n2',
        label: 'enqueue',
        mode: 'async',
        bindingSource: 'bound',
      }),
      expect.objectContaining({ from: 'n2', to: 'n1', protocol: 'gRPC', seq: 2, qps: '1k', mode: 'sync' }),
    ]);
  });

  it('turns an arrow round when its only head is at the start, and keeps both heads as two ways', () => {
    const s = sketch();
    const a = s.box(0, 0, 'a');
    const b = s.box(400, 0, 'b');
    s.arrow(a, b, { heads: 'start' });
    s.arrow(a, b, { heads: 'both' });
    const { edges } = graphOf(s).graph;
    expect(edges.map((edge) => [edge.from, edge.to, edge.bidirectional])).toEqual(
      expect.arrayContaining([
        ['n2', 'n1', false],
        ['n1', 'n2', true],
      ]),
    );
  });

  it('snaps an end within 24 of an outline, and no further', () => {
    const near = sketch();
    near.box(0, 0, 'a');
    near.box(400, 0, 'b');
    near.arrow([183, 40], [377, 40]);
    expect(graphOf(near).graph.edges).toMatchObject([{ from: 'n1', to: 'n2', bindingSource: 'snapped' }]);

    const far = sketch();
    const a = far.box(0, 0, 'a');
    far.box(400, 0, 'b');
    far.arrow(a, [360, 40]);
    const { graph, loose, ids } = graphOf(far);
    expect(graph.edges).toEqual([]);
    expect(loose).toEqual([{ id: 'd1', near: 'n1', stepId: 'high_level_design' }]);
    expect(ids.d1).toBeDefined();
  });

  it('is no loop when a short loose stroke has both ends beside one shape', () => {
    const s = sketch();
    s.box(0, 0, 'a');
    s.arrow([170, 20], [175, 60]);
    const { graph, loose } = graphOf(s);
    expect(graph.edges).toEqual([]);
    expect(loose).toHaveLength(1);
  });
});

describe('zones and steps', () => {
  it('holds what a frame holds, and names each node with its smallest zone', () => {
    const s = sketch();
    s.frame(-50, -50, 900, 400, 'Europe', { kind: 'region' });
    s.frame(-20, -20, 220, 140, 'Zone a', { kind: 'availability_zone' });
    s.box(0, 0, 'API');
    s.box(400, 0, 'Cache');
    const { nodes, zones } = graphOf(s).graph;
    expect(zones).toEqual([
      { id: 'z1', kind: 'region', name: 'Europe', members: ['n1', 'n2'] },
      { id: 'z2', kind: 'availability_zone', name: 'Zone a', members: ['n1'] },
    ]);
    expect(nodes.map((node) => node.zoneId)).toEqual(['z2', 'z1']);
  });

  it('counts an untagged element towards the usual step, or the deep dive it sits in', () => {
    const s = sketch();
    const dive = s.frame(0, 200, 600, 300, 'Deep dive: ids');
    s.box(0, 0, 'API');
    s.box(20, 250, 'Counter');
    s.box(300, 0, 'Table', { step: 'core_entities' });
    s.box(600, 0, 'Elsewhere', { step: 'a_step_of_another_framework' });
    const notes = { deep_dives: { topics: [{ title: 'Ids', frameId: dive }] } };
    const { nodes, zones } = graphOf(s, notes).graph;
    expect(Object.fromEntries(nodes.map((node) => [node.label, node.stepId]))).toEqual({
      API: 'high_level_design',
      Table: 'core_entities',
      Elsewhere: 'high_level_design',
      Counter: 'deep_dives',
    });
    expect(zones).toMatchObject([{ kind: 'deep_dive' }]);
  });
});

describe('layout hints', () => {
  it('puts centres within 160 of each other in one column', () => {
    const s = sketch();
    s.box(0, 0, 'a');
    s.box(100, 300, 'b');
    s.box(500, 0, 'c');
    expect(graphOf(s).graph.nodes.map((node) => node.pos)).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 0, row: 1 },
    ]);
  });

  it('reads the flow from the clients, past edges that lead back', () => {
    const s = sketch();
    const client = s.box(0, 0, 'Client', { kind: 'client_web' });
    const cdn = s.box(250, 0, 'CDN', { kind: 'cdn' });
    const api = s.box(500, 0, 'Service', { kind: 'service' });
    const cache = s.box(750, 0, 'Cache', { kind: 'cache' });
    const db = s.box(750, 200, 'DB', { kind: 'db_sql' });
    s.arrow(client, cdn);
    s.arrow(cdn, api);
    s.arrow(api, client);
    s.arrow(api, cache);
    s.arrow(api, db);
    s.box(0, 600, 'Alone', { kind: 'worker' });
    expect(graphOf(s).graph.flowSummary).toBe('client_web -> cdn -> service -> cache, db_sql');
  });

  it('keeps groups that are not joined apart, the one with a client first', () => {
    const s = sketch();
    s.arrow(s.box(0, 0, 'Cron', { kind: 'scheduler' }), s.box(300, 0, 'Sweeper'));
    s.arrow(s.box(0, 300, 'Client', { kind: 'client_web' }), s.box(300, 300, 'API'));
    expect(graphOf(s).graph.flowSummary).toBe('client_web -> service; scheduler -> "Sweeper"');
  });

  it('copes with a circle of thousands', () => {
    const s = sketch();
    const nodes = Array.from({ length: 500 }, (_, i) => s.box((i % 25) * 300, Math.floor(i / 25) * 200));
    nodes.forEach((id, i) => s.arrow(id, nodes[(i + 1) % nodes.length]!));
    expect(graphOf(s).graph.edges).toHaveLength(500);
  });
});

describe('properties', () => {
  /** A few boxes with arrows between them. */
  const boards = fc.record({
    boxes: fc.array(fc.tuple(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 })), {
      minLength: 2,
      maxLength: 6,
    }),
    links: fc.array(fc.tuple(fc.nat(5), fc.nat(5)), { maxLength: 6 }),
  });

  const draw = ({ boxes, links }: { boxes: [number, number][]; links: [number, number][] }) => {
    const s = sketch();
    // Far enough apart that no two can be mistaken for one.
    const ids = boxes.map(([x, y], i) => s.box(i * 1000 + x, y * 100, `n${i}`));
    for (const [a, b] of links) {
      const [from, to] = [ids[a % ids.length]!, ids[b % ids.length]!];
      if (from !== to) s.arrow(from, to);
    }
    return { s, ids };
  };

  /** Who joins whom, by element, however the graph numbers them. */
  const joins = (s: ReturnType<typeof sketch>) => {
    const { graph, ids } = graphOf(s);
    return graph.edges.map((edge) => `${ids[edge.from]}>${ids[edge.to]}`).sort();
  };

  it('keeps the edges when a shape is moved', () => {
    fc.assert(
      fc.property(
        boards,
        fc.nat(),
        fc.integer({ min: -900, max: 900 }),
        fc.integer({ min: -900, max: 900 }),
        (spec, which, dx, dy) => {
          const { s, ids } = draw(spec);
          const before = joins(s);
          s.engine.dispatch({ type: 'moveElements', ids: [ids[which % ids.length]!], dx, dy });
          expect(joins(s)).toEqual(before);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('does not depend on the order the elements come in', () => {
    fc.assert(
      fc.property(boards, fc.array(fc.nat(), { minLength: 40, maxLength: 40 }), (spec, keys) => {
        const { s } = draw(spec);
        const elements: readonly Element[] = s.engine.elements();
        const shuffled = elements
          .map((element, i) => ({ element, key: keys[i % keys.length]! }))
          .sort((a, b) => a.key - b.key)
          .map(({ element }) => element);
        const build = (list: readonly Element[]) =>
          JSON.stringify(buildSceneGraph({ elements: list, notes: {}, framework }));
        expect(build(shuffled)).toBe(build(elements));
      }),
      { numRuns: 50 },
    );
  });
});
