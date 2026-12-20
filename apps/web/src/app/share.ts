/** Turns a drawing into a picture, and saves it or puts it on the clipboard. */
import { writeDrawing, type Drawing } from '../files/drawing.ts';
import { slug } from '../files/archive.ts';
import { addText, SCENE_KEY } from '../files/png.ts';
import { fontFaces } from '../render/fontFaces.ts';
import { drawPicture, toPng } from '../render/picture.ts';
import { drawSvg } from '../render/svg.ts';
import { logError } from '../shared/logger.ts';
import { download } from './download.ts';

export interface PictureChoice {
  format: 'png' | 'svg';
  /** Only a PNG has a scale. */
  scale: number;
  background: boolean;
  dark: boolean;
}

export const PLAIN: PictureChoice = { format: 'png', scale: 2, background: true, dark: false };

export interface Picture {
  blob: Blob;
  /** The scale really used, which is less than the one asked for on a very large board. */
  scale: number;
}

export async function makePicture(drawing: Drawing, choice: PictureChoice): Promise<Picture> {
  const background = choice.background ? drawing.appState.viewBackgroundColor : null;
  const { dark } = choice;
  if (choice.format === 'svg') {
    const fonts = await fontFaces(drawing.elements);
    const svg = drawSvg(drawing.elements, drawing.files, { background, dark, fonts });
    return { blob: new Blob([svg], { type: 'image/svg+xml' }), scale: choice.scale };
  }
  const { canvas, scale } = await drawPicture(drawing.elements, drawing.files, {
    scale: choice.scale,
    background,
    dark,
  });
  const png = new Uint8Array(await (await toPng(canvas)).arrayBuffer());
  const whole = addText(png, SCENE_KEY, writeDrawing(drawing, new Date()));
  return { blob: new Blob([whole], { type: 'image/png' }), scale };
}

const nameOf = (drawing: Drawing, format: string) => `${slug(drawing.title) || 'board'}.${format}`;

export async function savePicture(drawing: Drawing, choice: PictureChoice): Promise<Picture> {
  const picture = await makePicture(drawing, choice);
  download({ name: nameOf(drawing, choice.format), blob: picture.blob });
  return picture;
}

/**
 * A PNG goes to the clipboard as a picture, an SVG as its markup. Where the browser refuses, the
 * picture is saved as a file instead. Says which happened.
 */
export async function copyPicture(drawing: Drawing, choice: PictureChoice): Promise<'copied' | 'saved'> {
  const made = makePicture(drawing, choice);
  const type = choice.format === 'png' ? 'image/png' : 'text/plain';
  // Given a promise, so that the browser still counts this as part of the click.
  const content = made.then(({ blob }) => (blob.type === type ? blob : new Blob([blob], { type })));
  try {
    await navigator.clipboard.write([new ClipboardItem({ [type]: content })]);
    return 'copied';
  } catch (error) {
    logError('copy refused', error);
    download({ name: nameOf(drawing, choice.format), blob: (await made).blob });
    return 'saved';
  }
}
