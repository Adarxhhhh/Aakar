/** Whether the component library is open, remembered, and how to get to its search. */
import { useEffect, useState } from 'react';
import type { Editor } from '../editor/editor';

const KEY = 'aakar.sidebar';

/** Open by default where there is room beside the board for it (section 13.7). */
function load(): boolean {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored !== null) return stored === 'open';
  } catch {
    // Falls through to the width.
  }
  return window.innerWidth >= 1024;
}

export function useSidebar(editor: Editor) {
  const [open, setOpen] = useState(load);
  const [find, setFind] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, open ? 'open' : 'closed');
    } catch {
      // Not remembered; nothing else is affected.
    }
  }, [open]);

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
    /** After a component is placed: where the library covers the board, it gets out of the way. */
    placed: () => {
      if (window.matchMedia('(max-width: 700px)').matches) setOpen(false);
    },
  };
}
