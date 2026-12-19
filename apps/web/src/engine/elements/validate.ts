import { EngineError } from '../errors.ts';
import { elementSchemas } from './schema.ts';
import type { Element, ElementType } from './types.ts';

interface FieldSchema {
  safeParse(value: unknown): { success: boolean };
}

const shapeOf = (type: ElementType): Record<string, FieldSchema> => elementSchemas[type].shape;

const isKnownType = (type: unknown): type is ElementType =>
  typeof type === 'string' && Object.hasOwn(elementSchemas, type);

/** Checks a whole element from outside and returns a clean copy. */
export function parseElement(input: unknown): Element {
  const type = (input as { type?: unknown } | null)?.type;
  if (!isKnownType(type)) throw new EngineError('Unknown element type');
  const result = elementSchemas[type].safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new EngineError(`Invalid ${type}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  }
  const element = result.data;
  if (element.type === 'freedraw' && element.pressures.length > element.points.length) {
    throw new EngineError('Invalid freedraw: more pressures than points');
  }
  return element;
}

/** Checks only the changed fields, which keeps dragging cheap. Unknown fields are refused. */
export function validatePatch(type: ElementType, patch: object): void {
  const shape = shapeOf(type);
  for (const [key, value] of Object.entries(patch)) {
    const schema = Object.hasOwn(shape, key) ? shape[key] : undefined;
    if (!schema || key === 'id' || key === 'type') throw new EngineError(`Field cannot be changed: ${key}`);
    if (!schema.safeParse(value).success) throw new EngineError(`Invalid value for ${key}`);
  }
}
