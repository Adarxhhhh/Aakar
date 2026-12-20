/**
 * The component library (PROMPT.md section 5.2), read from `data/components.json` and checked at
 * startup (architecture rule 6). Contributors can add a component there with no code.
 */
import { z } from 'zod';
import data from '../data/components.json' with { type: 'json' };
import { logError } from '../shared/logger.ts';

export const FIELDS = [
  'tech',
  'replicas',
  'shards',
  'role',
  'consistency',
  'ttl',
  'partitionKey',
  'capacity',
  'notes',
] as const;
export type Field = (typeof FIELDS)[number];

export const SHAPES = ['box', 'cylinder', 'zone', 'note', 'callout', 'badge', 'text'] as const;
export type Shape = (typeof SHAPES)[number];

const name = z.string().min(1).max(60);
const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const shape = z.enum(SHAPES);
const fields = z.array(z.enum(FIELDS));

const component = z.strictObject({
  kind: id,
  name,
  /** Technology suggestions. Free text is allowed too. */
  tech: z.array(name).max(20).optional(),
  /** Other words a search should find it by. */
  also: z.array(name).max(20).optional(),
  shape: shape.optional(),
  fields: fields.optional(),
  /** What it says when placed, where that is not its name. */
  text: z.string().max(200).optional(),
});

export const catalogueSchema = z.strictObject({
  groups: z
    .array(z.strictObject({ id, name, shape, fields, components: z.array(component).min(1).max(50) }))
    .min(1)
    .max(30),
});

export interface ComponentDef {
  kind: string;
  name: string;
  group: string;
  shape: Shape;
  fields: readonly Field[];
  tech: readonly string[];
  also: readonly string[];
  text: string;
}

export interface ComponentGroup {
  id: string;
  name: string;
  components: readonly ComponentDef[];
}

function read(): ComponentGroup[] {
  const result = catalogueSchema.safeParse(data);
  if (!result.success) {
    logError('component list is broken', result.error);
    return [];
  }
  return result.data.groups.map((group) => ({
    id: group.id,
    name: group.name,
    components: group.components.map((item) => ({
      kind: item.kind,
      name: item.name,
      group: group.id,
      shape: item.shape ?? group.shape,
      fields: item.fields ?? group.fields,
      tech: item.tech ?? [],
      also: item.also ?? [],
      text: item.text ?? item.name,
    })),
  }));
}

export const GROUPS: readonly ComponentGroup[] = read();
export const COMPONENTS: readonly ComponentDef[] = GROUPS.flatMap((group) => group.components);

const byKind = new Map(COMPONENTS.map((item) => [item.kind, item]));
/** Undefined for a kind from a newer version, or from a file that made one up. */
export const componentOf = (kind: string | undefined): ComponentDef | undefined =>
  kind === undefined ? undefined : byKind.get(kind);

/** The size a component is placed at (section 5.3). Text takes the size of its words. */
export const SIZES: Record<Exclude<Shape, 'text'>, readonly [number, number]> = {
  box: [160, 80],
  cylinder: [120, 100],
  zone: [360, 240],
  note: [160, 100],
  callout: [160, 90],
  badge: [44, 44],
};
