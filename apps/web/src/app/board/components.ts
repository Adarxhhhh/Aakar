/**
 * The components quick connect offers, read from a data file and checked at startup (architecture
 * rule 6). This is a short list; phase 8 brings the whole library.
 */
import { z } from 'zod';
import type { Component } from '../../editor/editor';
import data from '../../data/components.json';
import { logError } from '../../shared/logger';

export const componentList = z
  .array(
    z.strictObject({ kind: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), name: z.string().min(1).max(40) }),
  )
  .min(1)
  .max(200);

function read(): Component[] {
  const result = componentList.safeParse(data);
  if (result.success) return result.data;
  logError('component list is broken', result.error);
  return [];
}

export const COMPONENTS: readonly Component[] = read();
