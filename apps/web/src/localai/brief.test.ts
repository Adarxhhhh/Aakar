/** Describing a product: the Starting point card drafted from a typed name. */
import { describe, expect, it } from 'vitest';
import { describeProduct, readBrief } from './brief.ts';
import type { Ask, Generator } from './route.ts';

function model(say: () => string): Generator & { asked: Ask[] } {
  const asked: Ask[] = [];
  return {
    label: 'Test model',
    asked,
    async generate(ask) {
      asked.push(ask);
      return say();
    },
    close() {},
  };
}

const signal = () => new AbortController().signal;

describe('describing a product', () => {
  const card = {
    whatItIs: 'A service that turns long links into short ones. '.repeat(40),
    keyActions: ['Make a short link', 'Follow a short link', '', 'See click counts'],
    scaleNotes: ['Assume 100 million new links a month'],
    askTheInterviewer: ['Do links expire?'],
  };

  it('reads a card, cuts every field to 120 words, and marks it as drafted by the model', () => {
    const read = readBrief(JSON.stringify(card), 'Test model')!;
    expect(read.source).toBe('drafted_by_model');
    expect(read.modelLabel).toBe('Test model');
    expect(read.whatItIs.split(' ').length).toBeLessThanOrEqual(121);
    expect(read.keyActions).toEqual(['Make a short link', 'Follow a short link', 'See click counts']);
  });

  it('sends the typed name and the level, and nothing else', async () => {
    const model1 = model(() => JSON.stringify(card));
    const got = await describeProduct('Pastebin', 'senior', model1, signal());
    expect(got?.source).toBe('drafted_by_model');
    const [ask] = model1.asked;
    expect(ask!.user).toBe('Product: "Pastebin"');
    expect(ask!.system).toContain('senior');
  });

  it('asks twice, and then leaves the card as it was', async () => {
    const model1 = model(() => 'nope');
    expect(await describeProduct('Pastebin', 'senior', model1, signal())).toBeNull();
    expect(model1.asked).toHaveLength(2);
  });
});
