/** For `pnpm bench` only: what a check engine would be sent for the board on screen, and how long it took. */
import type { Editor } from '../editor/editor';
import { frameworkOf } from '../interview/frameworks';
import { reviewImages } from '../render/snapshot';
import { buildSceneGraph } from '../serialize/graph';
import { planImages } from '../serialize/snapshot';

export async function benchReview({ engine }: Editor) {
  const framework = frameworkOf('standard-v1');
  const elements = engine.elements();
  const start = performance.now();
  const built = buildSceneGraph({ elements, notes: {}, framework });
  const images = await reviewImages(elements, [], planImages(elements, built, framework));
  return { ms: performance.now() - start, images };
}
