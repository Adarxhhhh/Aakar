import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Editor } from '../editor/editor';
import { browserEnvironment, Engine } from '../engine';
import { canvasMeasure } from '../render/fonts';
import { APP_NAME } from '../shared/appName';
import styles from './App.module.css';
import { Board } from './board/Board';
import { BoardMenu, BoardName } from './BoardMenu';
import { SaveStatus } from './SaveStatus';
import { registerServiceWorker, type ApplyUpdate } from './serviceWorker';
import { SessionNotices } from './SessionNotices';
import { applyTheme, loadTheme, nextTheme } from './theme';
import { useSession } from './useSession';

function createEditor(): Editor {
  const editor = new Editor(new Engine(browserEnvironment, canvasMeasure()), browserEnvironment);
  // Only the benchmark build exposes the editor; `pnpm check:bundle` fails if a release does.
  if (import.meta.env.MODE === 'bench') Object.assign(window, { aakarBench: editor });
  return editor;
}

export function App() {
  const { t } = useTranslation();
  const [editor] = useState(createEditor);
  const [theme, setTheme] = useState(loadTheme);
  const [session, state] = useSession(editor, setTheme);
  const [update, setUpdate] = useState<ApplyUpdate | null>(null);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    void registerServiceWorker((apply) => setUpdate(() => apply));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.shiftKey && event.altKey && event.code === 'KeyD') {
        event.preventDefault();
        setTheme(nextTheme);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <h1 className={styles.name}>{APP_NAME}</h1>
        <BoardMenu session={session} state={state} />
        {state.boardId && <BoardName session={session} state={state} />}
        <button type="button" className={styles.button} onClick={() => setTheme(nextTheme)}>
          {t('theme.label', { choice: t(`theme.${theme}`) })}
        </button>
      </header>
      {update && (
        <output className={styles.banner}>
          <span>{t('update.ready')}</span>
          <button type="button" className={styles.button} onClick={update}>
            {t('update.reload')}
          </button>
        </output>
      )}
      {state.boardId ? (
        <Board
          // A different board starts with fresh canvases and no menus left open.
          key={state.boardId}
          editor={editor}
          status={<SaveStatus state={state} />}
          onBoardFile={(file) => void session.importFile(file)}
        >
          <SessionNotices session={session} state={state} />
        </Board>
      ) : (
        <main className={styles.opening} aria-busy="true" />
      )}
    </div>
  );
}
