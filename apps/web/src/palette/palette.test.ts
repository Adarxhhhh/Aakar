import { describe, expect, it } from 'vitest';
import { picture, setup } from '../editor/testing.ts';
import {
  boundsOf,
  boxesOverlap,
  componentMeta,
  copyOf,
  readClipboard,
  type Element,
} from '../engine/index.ts';
import { readAakar, writeAakar } from '../files/aakar.ts';
import { DEFAULT_APP_STATE, newMeta } from '../files/board.ts';
import { shapeOf } from '../render/shapes.ts';
import { drawSvg } from '../render/svg.ts';
import data from '../data/components.json' with { type: 'json' };
import templateData from '../data/templates.json' with { type: 'json' };
import { catalogueSchema, COMPONENTS, componentOf, FIELDS } from './catalogue.ts';
import { ICONS } from './icons.ts';
import { score, search } from './search.ts';
import { TEMPLATES, templatesSchema } from './templates.ts';

/** Section 5.2, in its order. */
const SPECIFIED = `client_web client_mobile client_iot client_third_party
  dns cdn load_balancer api_gateway reverse_proxy waf rate_limiter
  service monolith serverless_fn worker scheduler ml_service
  db_sql db_document db_wide_column db_key_value db_graph db_timeseries db_search db_vector object_store
  data_warehouse file_system
  cache
  queue pubsub_topic stream_log event_bus dead_letter_queue notification_service
  auth_service service_discovery config_store coordination monitoring logging secrets
  region availability_zone vpc cluster shard_group
  sticky_note callout capacity_box legend step_badge`
  .trim()
  .split(/\s+/);

const board = async (elements: readonly Element[]) => {
  const data = {
    meta: newMeta('All of them'),
    createdAt: 1,
    updatedAt: 2,
    elements,
    appState: DEFAULT_APP_STATE,
    files: [],
    notes: {},
  };
  return readAakar(writeAakar(data, new Date(0)));
};

describe('the component library', () => {
  it('is a valid data file with every kind of section 5.2, each with an icon of its own', () => {
    expect(catalogueSchema.safeParse(data).success).toBe(true);
    expect(COMPONENTS.map((component) => component.kind)).toEqual(SPECIFIED);
    expect(Object.keys(ICONS)).toEqual(SPECIFIED);
    expect(new Set(Object.values(ICONS)).size).toBe(SPECIFIED.length);
  });

  it('offers only the fields that apply to a kind (section 5.3)', () => {
    const fields = (kind: string) => componentOf(kind)!.fields;
    expect(fields('cache')).toContain('ttl');
    expect(COMPONENTS.filter((c) => c.fields.includes('ttl')).map((c) => c.kind)).toEqual(['cache']);
    for (const kind of ['db_sql', 'db_document', 'stream_log'])
      expect(fields(kind)).toContain('partitionKey');
    for (const kind of ['service', 'object_store', 'queue'])
      expect(fields(kind)).not.toContain('partitionKey');
    expect(fields('region')).toEqual([]);
    expect(FIELDS).toEqual(expect.arrayContaining(fields('db_sql') as string[]));
  });

  it('places, draws and persists every kind, with what it means', async () => {
    const { editor, engine } = setup();
    for (const { kind, tech } of COMPONENTS) editor.placeComponent(kind, { tech: tech[0] });
    const placed = engine.elements().filter((element) => componentMeta(element));
    expect(placed.map((element) => componentMeta(element)!.kind)).toEqual(SPECIFIED);

    for (const element of engine.elements()) expect(() => shapeOf(element)).not.toThrow();
    const svg = drawSvg(engine.elements(), [], { background: '#ffffff', dark: true });
    expect(svg).toContain(ICONS.load_balancer);

    const back = await board(engine.elements());
    expect(back.elements).toEqual(engine.elements());
    const all = copyOf(
      engine,
      engine.elements().map((element) => element.id),
    )!;
    expect(readClipboard(all.json)!.elements).toEqual(all.elements);
  });
});

describe('the templates', () => {
  it('are a valid data file of the eight in section 5.3, naming only kinds there are', () => {
    expect(templatesSchema.safeParse(templateData).success).toBe(true);
    expect(TEMPLATES).toHaveLength(8);
    for (const { nodes, edges } of TEMPLATES) {
      const ids = new Set(nodes.map((node) => node.id));
      expect(ids.size).toBe(nodes.length);
      for (const node of nodes) expect(componentOf(node.kind)).toBeDefined();
      for (const edge of edges) expect(ids.has(edge.from) && ids.has(edge.to)).toBe(true);
    }
  });

  it.each(TEMPLATES.map((template) => [template.id, template] as const))(
    '%s joins the board as one group of bound, labelled arrows that one undo takes back',
    (_id, template) => {
      const { editor, engine } = setup();
      const before = picture(editor);
      editor.insertTemplate(template);
      const elements = engine.elements();
      const arrows = elements.filter((element) => element.type === 'arrow');
      expect(arrows).toHaveLength(template.edges.length);
      for (const arrow of arrows) expect(arrow.startBinding && arrow.endBinding).toBeTruthy();
      const labels = template.edges.filter((edge) => edge.label);
      expect(arrows.filter((arrow) => engine.labelOf(arrow.id))).toHaveLength(labels.length);

      const shapes = elements.filter((element) => componentMeta(element));
      expect(new Set(shapes.flatMap((shape) => shape.groupIds)).size).toBe(1);
      for (const a of shapes) {
        for (const b of shapes) if (a !== b) expect(boxesOverlap(boundsOf(a), boundsOf(b))).toBe(false);
      }
      editor.undo();
      expect(picture(editor)).toEqual(before);
    },
  );
});

describe('searching', () => {
  const items = COMPONENTS.map((c) => ({ kind: c.kind, label: c.name, words: [...c.tech, ...c.also] }));
  const found = (query: string) => search(query, items).map((item) => item.kind);

  it('finds a component by its name, its technology or a few of its letters', () => {
    expect(found('cach')[0]).toBe('cache');
    expect(found('redis')).toEqual(['cache']);
    expect(found('kafka')).toEqual(['stream_log']);
    expect(found('ldbl')).toEqual(['load_balancer']);
    expect(found('zzz')).toEqual([]);
  });

  it('wants every word typed, and prefers a name that begins with them', () => {
    expect(score('add redis', { label: 'Add Redis' })).toBeGreaterThan(
      score('add redis', { label: 'Add Cache', words: ['Redis'] }),
    );
    expect(score('add redis', { label: 'Add Cache' })).toBe(0);
  });
});
