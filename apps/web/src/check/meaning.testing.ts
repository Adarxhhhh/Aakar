/** Running the meaning judge in Node, for the tests: the same steps as the page's worker takes. */
import { readFileSync } from 'node:fs';
import { frameworkOf } from '../interview/frameworks.ts';
import type { ReviewInput } from '../serialize/types.ts';
import { corpusOf } from './corpus.ts';
import { nodeEmbedder } from './embed.testing.ts';
import { meaningUnits, similarities, type Meaning, type VectorFile } from './meaning.ts';

export const vectorsOf = (id: string): VectorFile =>
  JSON.parse(readFileSync(new URL(`../data/vectors/${id}.json`, import.meta.url), 'utf8')) as VectorFile;

/** How near each item of a problem is to each piece of a board's wording. */
export async function meaningOf(input: ReviewInput, vectors: VectorFile): Promise<Meaning> {
  const units = meaningUnits(corpusOf(input, frameworkOf(input.framework.id)));
  const embed = await nodeEmbedder();
  return similarities(vectors.items, await embed(units.map((unit) => unit.text)));
}
