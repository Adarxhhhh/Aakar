/**
 * The pictures a check engine is sent (section 8.3): the board in its light colours on white, with
 * each node's and edge's id written on it. Only these carry ids; no picture the user saves does.
 */
import { toBase64, type Element, type FileData } from '../engine/index.ts';
import type { Badge, ImagePlan } from '../serialize/snapshot.ts';
import type { ReviewImage } from '../serialize/types.ts';
import { FONTS } from './fonts.ts';
import { drawPicture, toPng } from './picture.ts';

const HEIGHT = 18;
const PADDING = 5;

function paintBadge(ctx: CanvasRenderingContext2D, { text, x, y, at }: Badge): void {
  const width = Math.ceil(ctx.measureText(text).width) + PADDING * 2;
  // Kept wholly on the picture.
  const clamp = (value: number, most: number) => Math.max(1, Math.min(value, most - 1));
  const left = clamp(at === 'corner' ? x - width * 0.75 : x - width / 2, ctx.canvas.width - width);
  const top = clamp(y - HEIGHT / 2, ctx.canvas.height - HEIGHT);
  ctx.beginPath();
  ctx.roundRect(left, top, width, HEIGHT, HEIGHT / 2);
  ctx.fillStyle = '#111111';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, left + width / 2, top + HEIGHT / 2 + 0.5);
}

export async function renderSnapshot(
  elements: readonly Element[],
  files: readonly FileData[],
  { box, scale, badges }: Pick<ImagePlan, 'box' | 'scale' | 'badges'>,
): Promise<{ base64: string; width: number; height: number }> {
  const { canvas } = await drawPicture(elements, files, {
    box,
    scale,
    background: '#ffffff',
    dark: false,
  });
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.font = `bold 12px ${FONTS[2]}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const badge of badges) paintBadge(ctx, badge);
  const png = new Uint8Array(await (await toPng(canvas)).arrayBuffer());
  return { base64: toBase64(png), width: canvas.width, height: canvas.height };
}

/** The pictures of a plan, one at a time, so that a large board is never held twice over. */
export async function reviewImages(
  elements: readonly Element[],
  files: readonly FileData[],
  plans: readonly ImagePlan[],
): Promise<ReviewImage[]> {
  const images: ReviewImage[] = [];
  for (const plan of plans) {
    const drawn = await renderSnapshot(elements, files, plan);
    images.push({ id: plan.id, label: plan.label, stepIds: plan.stepIds, mime: 'image/png', ...drawn });
  }
  return images;
}
