/**
 * The built-in templates (section 5.3): small groups of components and labelled arrows, read from
 * `data/templates.json`.
 */
import { z } from 'zod';
import data from '../data/templates.json' with { type: 'json' };
import { BIND_GAP, createElement, pathGeometry, type Element, type Point } from '../engine/index.ts';
import { logError } from '../shared/logger.ts';
import { buildComponent, looseText, type Placing } from './build.ts';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const offset = z.number().min(-5000).max(5000);
const words = z.string().min(1).max(60);

export const templatesSchema = z
  .array(
    z.strictObject({
      id,
      name: words,
      nodes: z
        .array(
          z.strictObject({
            id,
            kind: id,
            x: offset,
            y: offset,
            label: words.optional(),
            role: z.enum(['primary', 'replica', 'standby']).optional(),
            replicas: z.number().int().min(1).max(100).optional(),
          }),
        )
        .min(2)
        .max(30),
      edges: z
        .array(z.strictObject({ from: id, to: id, label: words.optional(), mode: z.enum(['sync', 'async']) }))
        .max(40),
    }),
  )
  .max(100);

export type Template = z.infer<typeof templatesSchema>[number];

function read(): Template[] {
  const result = templatesSchema.safeParse(data);
  if (result.success) return result.data;
  logError('template list is broken', result.error);
  return [];
}

export const TEMPLATES: readonly Template[] = read();

/** A node's shape and label, with its meaning filled in. */
function node(spec: Template['nodes'][number], placing: Placing): Element[] {
  const [cx, cy] = placing.centre;
  const { kind, x, y, label, role, replicas } = spec;
  const [shape, ...rest] = buildComponent(kind, { ...placing, centre: [cx + x, cy + y], label });
  if (!shape) return [];
  const sd = { kind, ...(role ? { role } : {}), ...(replicas ? { replicas } : {}) };
  return [{ ...shape, customData: { sd } }, ...rest];
}

/**
 * The elements of a template, centred on a point: shapes, bound arrows and their labels, all one
 * group. Added in one action, the engine routes the arrows and places the words.
 */
export function buildTemplate(template: Template, placing: Placing): Element[] {
  const { env, looks, centre } = placing;
  const xs = template.nodes.map((spec) => spec.x);
  const ys = template.nodes.map((spec) => spec.y);
  const middle: Point = [
    centre[0] - (Math.min(...xs) + Math.max(...xs)) / 2,
    centre[1] - (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
  const at = new Map<string, { shape: Element; point: Point }>();
  const elements: Element[] = [];
  for (const spec of template.nodes) {
    const made = node(spec, { ...placing, centre: middle });
    if (!made[0]) continue;
    at.set(spec.id, { shape: made[0], point: [middle[0] + spec.x, middle[1] + spec.y] });
    elements.push(...made);
  }
  for (const edge of template.edges) {
    const from = at.get(edge.from);
    const to = at.get(edge.to);
    if (!from || !to) continue;
    const arrow = createElement(
      {
        ...looks.shape,
        ...pathGeometry([from.point, to.point]),
        type: 'arrow',
        roundness: null,
        backgroundColor: 'transparent',
        strokeStyle: edge.mode === 'async' ? 'dashed' : 'solid',
        startBinding: { elementId: from.shape.id, focus: 0, gap: BIND_GAP },
        endBinding: { elementId: to.shape.id, focus: 0, gap: BIND_GAP },
        customData: { sd: { mode: edge.mode } },
      },
      env,
    );
    elements.push(arrow);
    if (edge.label) {
      const label = { textAlign: 'center', verticalAlign: 'middle', containerId: arrow.id };
      elements.push(looseText(edge.label, from.point, placing, { ...label, fontSize: 16 }));
    }
  }
  // One group, so that it moves as one until it is taken apart.
  const group = [env.id()];
  return elements.map((element) =>
    element.type === 'text' && element.containerId ? element : { ...element, groupIds: group },
  );
}
