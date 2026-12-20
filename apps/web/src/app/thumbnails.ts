/** Small pictures of the boards. They are drawn when the home screen first needs them, and kept. */
import { useEffect, useState } from 'react';
import type { Drawing } from '../files/drawing';
import { exportBox } from '../render/area';
import { drawPicture } from '../render/picture';
import { logError } from '../shared/logger';
import type { BoardSummary } from '../storage/boards';
import type { Session } from '../storage/session';

const WIDTH = 320;
const HEIGHT = 200;

async function thumbnail({ elements, files, appState }: Drawing): Promise<string> {
  if (!elements.length) return '';
  const box = exportBox(elements);
  const { canvas } = await drawPicture(elements, files, {
    scale: Math.min(1, WIDTH / box.width, HEIGHT / box.height),
    background: appState.viewBackgroundColor,
    dark: false,
  });
  return canvas.toDataURL('image/png');
}

/** By board id: a `data:` address, or an empty string where there is nothing to show. */
export function useThumbnails(
  session: Session,
  boards: readonly BoardSummary[],
): ReadonlyMap<string, string> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    let stopped = false;
    const show = (id: string, url: string) => setPictures((now) => new Map(now).set(id, url));
    void (async () => {
      const kept = new Map((await session.thumbnails()).map((row) => [row.boardId, row]));
      // One at a time, so that the page stays quick to answer.
      for (const { id, updatedAt } of boards) {
        if (stopped) return;
        const row = kept.get(id);
        if (row?.at === updatedAt) {
          show(id, row.url);
          continue;
        }
        try {
          const drawing = await session.drawingOf(id);
          if (!drawing) continue;
          const url = await thumbnail(drawing);
          await session.keepThumbnail({ boardId: id, at: updatedAt, url });
          show(id, url);
        } catch (error) {
          // A board that cannot be read still has its card, without a picture.
          logError('thumbnail failed', error);
          show(id, '');
        }
      }
    })().catch((error: unknown) => logError('thumbnails failed', error));
    return () => {
      stopped = true;
    };
  }, [session, boards]);

  return pictures;
}
