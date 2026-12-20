/** Decoded pictures for drawing. Both themes show a picture in its own colours. */
import type { FileData } from '../engine/index.ts';

export class ImageStore {
  private readonly decoded = new Map<string, ImageBitmap | 'loading'>();

  constructor(
    private readonly file: (id: string) => FileData | undefined,
    private readonly ready: () => void,
  ) {}

  /** The picture, or undefined while it is being decoded. */
  get(id: string): CanvasImageSource | undefined {
    const known = this.decoded.get(id);
    if (known === 'loading') return undefined;
    if (!known) {
      const file = this.file(id);
      if (!file) return undefined;
      this.decoded.set(id, 'loading');
      void createImageBitmap(new Blob([new Uint8Array(file.data)], { type: file.mimeType })).then(
        (bitmap) => {
          this.decoded.set(id, bitmap);
          this.ready();
        },
        // Left as 'loading', so a broken picture is not tried again on every frame.
        () => undefined,
      );
      return undefined;
    }
    return known;
  }
}
