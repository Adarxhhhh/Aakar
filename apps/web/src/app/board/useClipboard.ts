/** Moves elements, words and pictures between the board and the system clipboard or dropped files. */
import { useCallback, useEffect, type RefObject } from 'react';
import type { Editor } from '../../editor/editor';
import { readClipboard, type Clipboard } from '../../engine';
import { drawingIn } from '../../files/drawing';
import { adoptPictures, readPicture, type Refusal } from './pictures';

const MIME = 'application/x-aakar+json';
/** A component dragged from the sidebar, carried as its kind. */
export const COMPONENT_MIME = 'application/x-aakar-component';

const typingIn = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable]');

export function useClipboard(
  editor: Editor,
  root: RefObject<HTMLDivElement | null>,
  refuse: (why: Refusal) => void,
  /** A dropped file that is a board, or an archive of boards, rather than a picture. */
  takeBoard: (file: File) => void,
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
      editor.paste(elements, await adoptPictures(editor, files, refuse));
    },
    [editor, refuse],
  );

  /**
   * Pastes plain text, unless it is what this app's last copy put there. Then the copy itself is
   * pasted, since some browsers drop the app's own type from the system clipboard.
   */
  const pasteWords = useCallback(
    async (words: string) => {
      const own = editor.copied;
      if (own && (!words || words === own.words)) await pasteElements(own);
      else editor.pasteText(words);
    },
    [editor, pasteElements],
  );

  /** For the menu, where there is no paste event to read from. */
  const pasteFromMenu = useCallback(async () => {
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
    await pasteWords(words);
  }, [addPictures, pasteWords]);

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
      else void pasteWords(data.getData('text/plain'));
    };

    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    const carriesComponent = (event: DragEvent) => event.dataTransfer?.types.includes(COMPONENT_MIME);
    /** Where a drop lands on the canvas. */
    const spot = (event: DragEvent): [number, number] | null => {
      const bounds = root.current?.getBoundingClientRect();
      return bounds ? [event.clientX - bounds.left, event.clientY - bounds.top] : null;
    };
    const onDragOver = (event: DragEvent) => {
      // Otherwise a dropped file would replace the app with itself.
      const component = carriesComponent(event) && root.current?.contains(event.target as Node);
      if (component || carriesFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (carriesComponent(event)) {
        const at = spot(event);
        if (!at || !root.current?.contains(event.target as Node)) return;
        event.preventDefault();
        editor.placeComponent(event.dataTransfer!.getData(COMPONENT_MIME), { at });
        return;
      }
      if (!carriesFiles(event)) return;
      event.preventDefault();
      const at = spot(event);
      if (!at) return;
      const files = [...event.dataTransfer!.files];
      void (async () => {
        for (const file of files) {
          // A PNG exported from here carries its drawing, and is opened rather than placed.
          if (/\.(aakar|zip)$/i.test(file.name) || (await drawingIn(file)) !== null) takeBoard(file);
          else await addPictures([file], at);
        }
      })();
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
  }, [editor, root, addPictures, pasteElements, pasteWords, takeBoard]);

  return { addPictures, pasteFromMenu };
}
