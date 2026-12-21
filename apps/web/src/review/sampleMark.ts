/**
 * How a review is told to be the first-run tour's sample: its `model` holds this word, which no other pasted review
 * has. Kept apart from the sample itself so that the feedback tab need not load the sample board to ask.
 */
export const SAMPLE_REVIEW = 'sample';

export const isSample = (record: { model?: string }): boolean => record.model === SAMPLE_REVIEW;
