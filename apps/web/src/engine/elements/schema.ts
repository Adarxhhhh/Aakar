/**
 * The element model (PROMPT.md section 4.1) as zod schemas, the single source of its types.
 * Everything that enters the scene is checked here, so later sources (files, clipboard) cannot
 * smuggle in script links, markup-like colours, non-finite numbers or unbounded data.
 */
import { z } from 'zod';

// zod's compiler probes `new Function`, which the Content Security Policy forbids.
z.config({ jitless: true });

export const LIMITS = {
  coordinate: 1e7,
  points: 10_000,
  text: 10_000,
  elements: 20_000, // section 14.1
  bound: 500, // arrows and labels on one element
} as const;

const coordinate = z.number().min(-LIMITS.coordinate).max(LIMITS.coordinate);
const size = z.number().min(0).max(LIMITS.coordinate);
const integer = z.number().int().min(0);
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const colourSchema = z
  .string()
  .regex(/^(transparent|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8})$/);
export const linkSchema = z
  .string()
  .max(2000)
  .regex(/^(https?:\/\/|mailto:)[^\s]*$/i);

const short = z.string().max(200);
export const sdMeta = z.strictObject({
  kind: z.string().max(40),
  tech: short.optional(),
  replicas: z.number().int().min(1).max(10_000).optional(),
  shards: z.number().int().min(1).max(100_000).optional(),
  role: z.enum(['primary', 'replica', 'standby']).optional(),
  consistency: z.enum(['strong', 'eventual', 'causal']).optional(),
  ttl: short.optional(),
  partitionKey: short.optional(),
  capacity: short.optional(),
  notes: z.string().max(500).optional(),
});
export const sdEdgeMeta = z.strictObject({
  protocol: z
    .enum([
      'HTTP',
      'REST',
      'gRPC',
      'GraphQL',
      'WebSocket',
      'SSE',
      'TCP',
      'UDP',
      'SQL',
      'AMQP',
      'Kafka',
      'Custom',
    ])
    .optional(),
  mode: z.enum(['sync', 'async']),
  label: short.optional(),
  qps: short.optional(),
  payload: short.optional(),
  seq: integer.optional(),
});

export const styleShape = {
  strokeColor: colourSchema,
  backgroundColor: colourSchema,
  fillStyle: z.enum(['hachure', 'cross-hatch', 'solid', 'zigzag']),
  strokeWidth: z.union([z.literal(1), z.literal(2), z.literal(4)]),
  strokeStyle: z.enum(['solid', 'dashed', 'dotted']),
  roughness: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  opacity: z.number().min(0).max(100),
  roundness: z
    .strictObject({
      type: z.enum(['proportional', 'adaptive']),
      value: z.number().min(0).max(1000).optional(),
    })
    .nullable(),
};

const base = {
  id: idSchema,
  x: coordinate,
  y: coordinate,
  width: size,
  height: size,
  angle: z.number().min(-1000).max(1000),
  ...styleShape,
  seed: integer,
  version: integer,
  versionNonce: integer,
  updated: integer,
  index: z.string().min(1).max(200),
  isDeleted: z.boolean(),
  locked: z.boolean(),
  groupIds: z.array(idSchema).max(50),
  frameId: idSchema.nullable(),
  boundElements: z
    .array(z.strictObject({ id: idSchema, type: z.enum(['arrow', 'text']) }))
    .max(LIMITS.bound)
    .nullable(),
  link: linkSchema.nullable(),
  customData: z
    .strictObject({ sd: z.union([sdMeta, sdEdgeMeta]).optional(), stepId: z.string().max(64).optional() })
    .optional(),
};

/** Points are relative to the element's x and y, inside its width and height. */
const points = z
  .array(z.tuple([coordinate, coordinate]))
  .min(1)
  .max(LIMITS.points);
const binding = z
  .strictObject({ elementId: idSchema, focus: z.number().min(-1).max(1), gap: size })
  .nullable();
export const arrowheadSchema = z.enum([
  'arrow',
  'bar',
  'dot',
  'circle',
  'circle_outline',
  'triangle',
  'triangle_outline',
  'diamond',
  'diamond_outline',
  'crowfoot_one',
  'crowfoot_many',
  'crowfoot_one_or_many',
]);

export const elementSchemas = {
  rectangle: z.strictObject({ ...base, type: z.literal('rectangle') }),
  diamond: z.strictObject({ ...base, type: z.literal('diamond') }),
  ellipse: z.strictObject({ ...base, type: z.literal('ellipse') }),
  arrow: z.strictObject({
    ...base,
    type: z.literal('arrow'),
    points,
    startBinding: binding,
    endBinding: binding,
    startArrowhead: arrowheadSchema.nullable(),
    endArrowhead: arrowheadSchema.nullable(),
    elbowed: z.boolean(),
    /** The user has moved a segment of an elbow route, so it is kept rather than worked out again. */
    adjusted: z.boolean().optional(),
  }),
  line: z.strictObject({ ...base, type: z.literal('line'), points, polygon: z.boolean() }),
  freedraw: z.strictObject({
    ...base,
    type: z.literal('freedraw'),
    points,
    pressures: z.array(z.number().min(0).max(1)).max(LIMITS.points),
    simulatePressure: z.boolean(),
  }),
  text: z.strictObject({
    ...base,
    type: z.literal('text'),
    // Wrapping adds line breaks to what was typed.
    text: z.string().max(LIMITS.text * 2),
    originalText: z.string().max(LIMITS.text),
    fontSize: z.number().min(1).max(1000),
    fontFamily: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    textAlign: z.enum(['left', 'center', 'right']),
    verticalAlign: z.enum(['top', 'middle', 'bottom']),
    containerId: idSchema.nullable(),
    lineHeight: z.number().min(0.5).max(5),
    autoResize: z.boolean(),
  }),
  image: z.strictObject({
    ...base,
    type: z.literal('image'),
    fileId: idSchema,
    scale: z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]),
  }),
  frame: z.strictObject({ ...base, type: z.literal('frame'), name: short }),
};
