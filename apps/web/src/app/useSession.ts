import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Editor } from '../editor/editor';
import { browserEnvironment } from '../engine';
import { Session, type SessionState } from '../storage/session';
import { folderSystem } from './folders';
import { askBeforeUpgrade } from './upgrade';
import i18n from './i18n';
import { loadTheme, type ThemeChoice } from './theme';

const ADDRESS = /^#board=([A-Za-z0-9_-]{1,64})$/;

function createSession(editor: Editor, setTheme: (theme: ThemeChoice) => void): Session {
  return new Session({
    editor,
    env: browserEnvironment,
    untitled: i18n.t('boards.untitled'),
    preferences: {
      read: () => ({ theme: loadTheme() }),
      apply: ({ theme }) => theme && setTheme(theme),
    },
    storage: navigator.storage,
    beforeRewrite: askBeforeUpgrade,
    folders: folderSystem(),
    // The address names the board, so that reloading a tab opens the same one.
    opened: (id) => history.replaceState(history.state, '', `#board=${id}`),
  });
}

/** Opens the board for this tab, and saves it when the tab is hidden or closed. */
export function useSession(editor: Editor, setTheme: (theme: ThemeChoice) => void): [Session, SessionState] {
  const [session] = useState(() => createSession(editor, setTheme));
  const state = useSyncExternalStore(session.subscribe, session.current);

  useEffect(() => {
    void session.start(ADDRESS.exec(location.hash)?.[1]);
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void session.hidden();
    };
    const onClose = () => session.closing();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onClose);
    window.addEventListener('beforeunload', onClose);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onClose);
      window.removeEventListener('beforeunload', onClose);
    };
  }, [session]);

  return [session, state];
}
