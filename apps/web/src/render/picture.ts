/** A PNG of some elements, drawn in full rather than from the screen's bitmaps. */
import type { Box, Element, FileData } from '../engine/index.ts';
import { exportBox } from './area.ts';
import { toDisplayed } from './darkMode.ts';
import { paintScene } from './scene.ts';

/** Browsers refuse canvases much larger than this. */
const MOST_PIXELS = 32_000_000;
const MOST_SIDE = 16_000;

export interface PictureOptions {
  /** Picture pixels for each board unit. */
  scale: number;
  /** The colour behind the drawing, as stored; null leaves it clear. */
  background: string | null;
  dark: boolean;
  /** The part of the board to show; the whole drawing if not said. */
  box?: Box;
}

/** The scale asked for, or as near to it as a canvas allows. */
export function usableScale(width: number, height: number, scale: number): number {
  return Math.min(scale, Math.sqrt(MOST_PIXELS / (width * height)), MOST_SIDE / Math.max(width, height));
}

async function decode(files: readonly FileData[]): Promise<Map<string, ImageBitmap>> {
  const decoded = new Map<string, ImageBitmap>();
  for (const file of files) {
    try {
      const blob = new Blob([new Uint8Array(file.data)], { type: file.mimeType });
      decoded.set(file.id, await createImageBitmap(blob));
    } catch {
      // A broken picture is drawn as an outline, as on the board.
    }
  }
  return decoded;
}

export async function drawPicture(
  elements: readonly Element[],
  files: readonly FileData[],
  { scale: wanted, background, dark, box = exportBox(elements) }: PictureOptions,
): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
  const scale = usableScale(box.width, box.height, wanted);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(box.width * scale));
  canvas.height = Math.max(1, Math.floor(box.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');

  const pictures = await decode(files);
  await document.fonts.ready;
  paintScene(
    ctx,
    {
      viewport: { scrollX: -box.x, scrollY: -box.y, zoom: 1 },
      width: box.width,
      height: box.height,
      dpr: scale,
      elements,
      draft: null,
      grid: false,
      editing: null,
      background: 'transparent',
      punch: true,
      dark,
      picture: (id) => pictures.get(id),
    },
    null,
  );
  if (background) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = dark ? toDisplayed(background) : background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  for (const picture of pictures.values()) picture.close();
  return { canvas, scale };
}

export function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((done, fail) => {
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('No picture'))), 'image/png');
  });
}
