/** What a component or a connection means (section 5), kept in `customData.sd`. */
import type { z } from 'zod';
import type { sdEdgeMeta, sdMeta } from './schema.ts';
import type { Element } from './types.ts';

export type ComponentMeta = z.infer<typeof sdMeta>;
export type EdgeMeta = z.infer<typeof sdEdgeMeta>;

/** A change to some fields, where null takes a field away. */
export type Patched<T> = { [K in keyof T]?: T[K] | null };

/** Undefined for anything that is not a component. */
export function componentMeta(element: Element): ComponentMeta | undefined {
  const sd = element.customData?.sd;
  return sd && 'kind' in sd ? sd : undefined;
}

/** Undefined for an arrow nothing has been said about. */
export function edgeMeta(element: Element): EdgeMeta | undefined {
  const sd = element.customData?.sd;
  return sd && 'mode' in sd ? sd : undefined;
}
