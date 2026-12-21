/** Puts a review of a board together: what was submitted, what was said of it, and the scores. */
import { sha256 } from '../files/images.ts';
import type { Review } from '../serialize/reviewInput.ts';
import { makeRecord, type ReviewEngine, type ReviewOptions, type ReviewRecord } from './record.ts';

export async function recordOf(
  { input, ids }: Review,
  events: readonly unknown[],
  {
    id,
    now,
    engine,
    options,
    model,
  }: { id: string; now: number; engine: ReviewEngine; options?: ReviewOptions; model?: string },
): Promise<ReviewRecord> {
  const inputHash = await sha256(new TextEncoder().encode(JSON.stringify(input)));
  return makeRecord({
    id,
    createdAt: now,
    engine,
    inputHash,
    ids,
    input,
    events,
    ...(options ? { options } : {}),
    ...(model ? { model } : {}),
  });
}
