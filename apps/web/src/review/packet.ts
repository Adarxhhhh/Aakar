/**
 * A folder to take to a chat window of the person's own (section 10.5): one prompt, the board's
 * pictures and a short note on how to use them. Nothing here is sent anywhere. A reply comes back only if
 * the person pastes it in by hand (see `ai/parse.ts`).
 */
import { buildPrompt as buildEvaluatorPrompt, DEFAULT_OPTIONS } from '../ai/prompt.ts';
import { slug } from '../files/archive.ts';
import { APP_NAME } from '../shared/appName.ts';
import type { ReviewImage, ReviewInput } from '../serialize/types.ts';

export interface PacketFile {
  /** Relative to the packet's own folder, with `/` between parts. */
  path: string;
  bytes: Uint8Array;
}

export interface PacketPicture {
  file: string;
  label: string;
  stepIds: string[];
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** `1-whole-board.png`, in the order the pictures were drawn. */
export function pictureNames(images: readonly Pick<ReviewImage, 'label' | 'stepIds'>[]): PacketPicture[] {
  return images.map(({ label, stepIds }, i) => ({
    file: `${i + 1}-${slug(label)}.png`,
    label,
    stepIds,
  }));
}

/** Everything the chat needs in one piece of text, to be answered in a form this app can read back. */
export function buildPrompt(input: ReviewInput, pictures: readonly PacketPicture[]): string {
  return buildEvaluatorPrompt(input, { ...DEFAULT_OPTIONS, pictures });
}

const README = `${APP_NAME}: a board to take to a chat window

1. Open a chat with a model you already use. A free plan is enough.
2. Attach the pictures (the .png files), if the chat can take them. Start with 1, which shows the whole board.
3. Paste all of prompt.md into the message and send it.
4. Copy the whole reply. In ${APP_NAME}, choose Submit for feedback, then Copy and paste, and paste it there to keep it with your board.

Nothing here was sent anywhere. You choose where it goes. The prompt holds your problem, your notes and
what is on your board, so use a chat you are happy to share them with.

A reply from a chat is one opinion, and ${APP_NAME} does not check its reasoning. The built-in check is the one that works the same way every time.
`;

/** The folder's files. The pictures are drawn by the caller, in the order `pictureNames` gives. */
export function packetFiles(
  input: ReviewInput,
  images: readonly ReviewImage[],
  pngs: readonly Uint8Array[],
): PacketFile[] {
  const pictures = pictureNames(images);
  return [
    { path: 'prompt.md', bytes: encode(buildPrompt(input, pictures)) },
    { path: 'README.txt', bytes: encode(README) },
    ...pictures.map(({ file }, i) => ({ path: file, bytes: pngs[i]! })),
  ];
}

/** `aakar-bitly-2026-12-20`. The caller adds a number where a folder of that name is already there. */
export function packetFolder(title: string, now: Date): string {
  return `aakar-${slug(title)}-${now.toISOString().slice(0, 10)}`;
}
