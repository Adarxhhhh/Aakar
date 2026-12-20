/** Pictures placed on a board, kept apart from the elements that show them (section 4.12). */
import { z } from 'zod';
import { EngineError } from '../errors.ts';

/** Section 4.12: 4 MB at most, and 2048 px on the long edge. */
export const IMAGE_LIMITS = { bytes: 4 * 1024 * 1024, edge: 2048 } as const;

const fileSchema = z.strictObject({
  /** The SHA-256 of the bytes, in hex (decision D33). */
  id: z.string().regex(/^[0-9a-f]{64}$/),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  data: z
    .instanceof(Uint8Array)
    .refine((bytes) => bytes.length > 0 && bytes.length <= IMAGE_LIMITS.bytes, 'Picture too large'),
  width: z.number().int().min(1).max(IMAGE_LIMITS.edge),
  height: z.number().int().min(1).max(IMAGE_LIMITS.edge),
});

export type FileData = Readonly<z.infer<typeof fileSchema>>;
export type ImageType = FileData['mimeType'];

export function parseFile(input: unknown): FileData {
  const result = fileSchema.safeParse(input);
  if (!result.success) throw new EngineError('Invalid picture');
  return result.data;
}
