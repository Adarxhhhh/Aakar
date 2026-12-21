/** Whether the component wheel is open, and how to get to its search. */
import { useEffect, useState } from 'react';
import type { Editor } from '../editor/editor';

/** Shut when a board opens: the wheel lies over the board, so it is opened when it is wanted. */
export function useSidebar(editor: Editor) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState(0);

  useEffect(() => {
    editor.onFindComponent(() => {
      setOpen(true);
      setFind((n) => n + 1);
    });
    return () => editor.onFindComponent(null);
  }, [editor]);

  return {
    open,
    find,
    toggle: () => setOpen((now) => !now),
    close: () => setOpen(false),
    /** After a component is placed: where the wheel covers the board, it gets out of the way. */
    placed: () => {
      if (window.matchMedia('(max-width: 700px)').matches) setOpen(false);
    },
  };
}
