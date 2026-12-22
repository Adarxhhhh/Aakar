/**
 * The sample board of the first-run tour (section 13.9): a good design for a link shortener, and feedback written
 * for it by hand. The feedback is made into a review like any other and kept with the board, and it is marked by
 * the model name `SAMPLE_REVIEW`, so that the feedback tab can say that no model wrote it.
 */
import { readAakar, writeAakar } from '../../files/aakar.ts';
import type { BoardData } from '../../files/board.ts';
import { recordOf } from '../../review/build.ts';
import { PROBLEMS } from '../../interview/library.ts';
import type { ReviewEvent } from '../../review/events.ts';
import { manualEvents } from '../../review/manual.ts';
import { SAMPLE_REVIEW } from '../../review/sampleMark.ts';
import { buildReview } from '../../serialize/reviewInput.ts';
import board from './bitly.aakar?raw';
import review from './review.json';

/** The sample board, named as asked, with its feedback. `id` is the review's and `now` its time. */
export async function sampleBoard(title: string, id: string, now: number): Promise<BoardData> {
  const read = await readAakar(board, now);
  // The built-in problem with its card, as the New board dialog makes it, so that the Starting point card is the real one.
  const problem = PROBLEMS.find((one) => one.id === 'bitly');
  const meta = {
    ...read.meta,
    title,
    ...(problem
      ? {
          problem: {
            id: problem.id,
            title: problem.title,
            summary: problem.summary,
            brief: { ...problem.brief },
          },
        }
      : {}),
  };
  const data: BoardData = { ...read, meta, createdAt: now, updatedAt: now };
  const made = buildReview(data, { now });
  const events = manualEvents(
    [review.meta, ...review.steps, review.cross, review.overall] as ReviewEvent[],
    made.input,
  );
  const record = await recordOf(made, events, { id, now, engine: 'manual', model: SAMPLE_REVIEW });
  return { ...data, reviews: [record] };
}

/** The sample as a `.aakar` file, which any import can take in. */
export async function sampleFile(title: string, id: string, now: number): Promise<Blob> {
  return new Blob([writeAakar(await sampleBoard(title, id, now), new Date(now))], {
    type: 'application/json',
  });
}
