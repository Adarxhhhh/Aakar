import { describe, expect, it } from 'vitest';
import { readAakar } from '../../files/aakar.ts';
import { briefSchema } from '../../interview/problems.ts';
import { eventOf, stepEvents } from '../../review/events.ts';
import review from './review.json';
import { isSample, SAMPLE_REVIEW } from '../../review/sampleMark.ts';
import { sampleBoard, sampleFile } from './sample.ts';

describe('the sample board and its feedback', () => {
  it('is the built-in Bitly problem, with a design drawn on it', async () => {
    const board = await sampleBoard('Sample', 'rev1', 1000);
    expect(board.meta.problem.id).toBe('bitly');
    // The card is the problem's own, with every part of it, so the Problem tab has something to show.
    const card = briefSchema.parse(board.meta.problem.brief);
    expect(card.source).toBe('built_in');
    expect(card.whatItIs.length).toBeGreaterThan(20);
    expect(card.keyActions.length).toBeGreaterThan(3);
    expect(card.scaleNotes.length).toBeGreaterThan(1);
    expect(card.askTheInterviewer.length).toBeGreaterThan(1);
    expect(board.meta.title).toBe('Sample');
    expect(board.elements.filter((element) => !element.isDeleted).length).toBeGreaterThan(10);
  });

  it('carries one review, written by hand, that is marked as a sample and lost nothing in being read', async () => {
    const { reviews } = await sampleBoard('Sample', 'rev1', 1000);
    expect(reviews).toHaveLength(1);
    const [record] = reviews!;
    expect(record!.engine).toBe('manual');
    expect(record!.model).toBe(SAMPLE_REVIEW);
    expect(isSample(record!)).toBe(true);
    // Every step written is kept, with every target it names: none of them was dropped for naming nothing.
    const kept = stepEvents(record!.events);
    expect(kept.map((event) => event.stepId)).toEqual(review.steps.map((step) => step.stepId));
    const written = JSON.stringify(review).match(/"n\d+"/g)?.length ?? 0;
    expect(JSON.stringify(kept).match(/"n\d+"/g)?.length).toBe(written);
    expect(record!.scores.overall).toBeGreaterThan(60);
    // The summary is the one written by hand, not one put together by the app.
    expect(eventOf(record!.events, 'overall')?.summary).toBe(review.overall.summary);
  });

  it('says in its own words that no model wrote it', () => {
    expect(JSON.stringify(review.meta)).toContain('written by hand');
  });

  it('goes through a file and comes back as the same board and review', async () => {
    const file = await sampleFile('Sample', 'rev1', 1000);
    const back = await readAakar(await file.text(), 2000);
    expect(back.reviews).toHaveLength(1);
    expect(back.reviews![0]!.model).toBe(SAMPLE_REVIEW);
    expect(back.meta.problem.id).toBe('bitly');
  });
});
