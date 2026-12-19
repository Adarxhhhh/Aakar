import type { z } from 'zod';
import type { elementSchemas, styleShape } from './schema.ts';

export type ElementType = keyof typeof elementSchemas;
export type ElementOf<T extends ElementType> = Readonly<z.infer<(typeof elementSchemas)[T]>>;
export type Element = { [T in ElementType]: ElementOf<T> }[ElementType];
export type ElementStyle = { [K in keyof typeof styleShape]: z.infer<(typeof styleShape)[K]> };
export type LinearElement = ElementOf<'arrow'> | ElementOf<'line'> | ElementOf<'freedraw'>;
export type Point = readonly [number, number];

export const isLinear = (element: Element): element is LinearElement =>
  element.type === 'arrow' || element.type === 'line' || element.type === 'freedraw';
