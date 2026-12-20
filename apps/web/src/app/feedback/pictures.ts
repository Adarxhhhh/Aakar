/** Pictures of a board for a review (section 8.3): drawn when asked for, one at a time. */
import { fromBase64 } from '../../engine';
import type { BoardData } from '../../files/board';
import { frameworkOf } from '../../interview/frameworks';
import { reviewImages } from '../../render/snapshot';
import { buildSceneGraph } from '../../serialize/graph';
import { CLOSE_UP, planImages } from '../../serialize/snapshot';
import type { ReviewImage } from '../../serialize/types';

/** The overview and the close-ups of a board, as pictures. None for a board with nothing on it. */
export async function boardPictures(board: BoardData): Promise<ReviewImage[]> {
  if (!board.elements.some((element) => !element.isDeleted)) return [];
  const framework = frameworkOf(board.meta.frameworkId);
  const built = buildSceneGraph({ elements: board.elements, notes: board.notes, framework });
  return reviewImages(
    board.elements,
    board.files,
    planImages(board.elements, built, framework, undefined, CLOSE_UP),
  );
}

export const pngOf = (image: ReviewImage): Uint8Array => fromBase64(image.base64);
