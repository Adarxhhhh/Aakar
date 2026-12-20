/**
 * A saved template: a named cluster of shapes, kept as the clipboard text that copying them made. So
 * it is read back with the same strictness as anything pasted (`readClipboard`).
 */
import { z } from 'zod';
import { idSchema, readClipboard, type Clipboard } from '../engine/index.ts';

export const templateRowSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(60),
  createdAt: z.number().int().min(0),
  json: z.string(),
});

export type TemplateRow = z.infer<typeof templateRowSchema>;
export type SavedTemplate = Omit<TemplateRow, 'json'> & { clipboard: Clipboard };

/** Null if the row or what it holds is not wholly valid. */
export function readTemplate(row: unknown): SavedTemplate | null {
  const parsed = templateRowSchema.safeParse(row);
  if (!parsed.success) return null;
  const { json, ...rest } = parsed.data;
  const clipboard = readClipboard(json);
  return clipboard ? { ...rest, clipboard } : null;
}
