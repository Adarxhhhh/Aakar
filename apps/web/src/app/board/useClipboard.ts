/** Moves elements, words and pictures between the board and the system clipboard or dropped files. */
import { useCallback, useEffect, type RefObject } from 'react';
import type { Editor } from '../../editor/editor';
import { readClipboard, type Clipboard } from '../../engine';
import { logError } from '../../shared/logger';
import { fromBase64, readPicture, type Refusal } from './pictures';

const MIME = 'application/x-aakar+json';

const typingIn = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable]');

export function useClipboard(
  editor: Editor,
  root: RefObject<HTMLDivElement | null>,
  refuse: (why: Refusal) => void,
) {
  const addPictures = useCallback(
    async (files: Iterable<Blob>, at?: [number, number]) => {
      for (const file of files) {
        const picture = await readPicture(file);
        if (typeof picture === 'string') refuse(picture);
        else editor.insertImage(picture, at);
      }
    },
    [editor, refuse],
  );

  /** Pastes this app's elements, checking their pictures as if they were new files. */
  const pasteElements = useCallback(
    async ({ elements, files }: Clipboard) => {
      const renamed = new Map<string, string>();
      for (const { id, data } of files) {
        try {
          const picture = await readPicture(new Blob([fromBase64(data)]), true);
          if (typeof picture === 'string') refuse(picture);
          else {
            editor.engine.addFile(picture);
            renamed.set(id, picture.id);
          }
        } catch (error) {
          logError('pasted picture refused', error);
        }
      }
      editor.paste(elements, renamed);
    },
    [editor, refuse],
  );

  /** For the menu, where there is no paste event to read from. */
  const pasteFromMenu = useCallback(async () => {
    const own = editor.copied;
    let words = '';
    try {
      for (const item of await navigator.clipboard.read()) {
        const image = item.types.find((type) => type.startsWith('image/'));
        if (image) return await addPictures([await item.getType(image)]);
        if (item.types.includes('text/plain')) words = await (await item.getType('text/plain')).text();
      }
    } catch {
      // Reading may be refused; what was copied here is still to hand.
    }
    if (own && (!words || words === own.words)) await pasteElements(own);
    else editor.pasteText(words);
  }, [editor, addPictures, pasteElements]);

  useEffect(() => {
    // Text selected elsewhere on the page is the browser's to copy.
    const elsewhere = (event: Event) => typingIn(event.target) || Boolean(window.getSelection()?.toString());
    const write = (event: ClipboardEvent, copied: () => Clipboard | null) => {
      if (elsewhere(event) || !event.clipboardData) return;
      const result = copied();
      if (!result) return;
      event.clipboardData.setData(MIME, result.json);
      event.clipboardData.setData('text/plain', result.words);
      event.preventDefault();
    };
    const onCopy = (event: ClipboardEvent) => write(event, () => editor.copy());
    const onCut = (event: ClipboardEvent) => write(event, () => editor.cut());
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      if (!data || typingIn(event.target)) return;
      event.preventDefault();
      const json = data.getData(MIME);
      const elements = json ? readClipboard(json) : null;
      const images = [...data.files].filter((file) => file.type.startsWith('image/'));
      if (elements) void pasteElements(elements);
      else if (images.length) void addPictures(images);
      else editor.pasteText(data.getData('text/plain'));
    };

    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    const onDragOver = (event: DragEvent) => {
      // Otherwise a dropped file would replace the app with itself.
      if (carriesFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const bounds = root.current?.getBoundingClientRect();
      if (!bounds) return;
      void addPictures(event.dataTransfer!.files, [event.clientX - bounds.left, event.clientY - bounds.top]);
    };

    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [editor, root, addPictures, pasteElements]);

  return { addPictures, pasteFromMenu };
}
