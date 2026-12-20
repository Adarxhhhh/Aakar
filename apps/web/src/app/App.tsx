import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Editor } from '../editor/editor';
import { browserEnvironment, Engine } from '../engine';
import { canvasMeasure } from '../render/fonts';
import { logError } from '../shared/logger';
import { APP_NAME } from '../shared/appName';
import styles from './App.module.css';
import { Board } from './board/Board';
import type { ShareAction } from './board/ContextMenu';
import { useUi } from './board/useUi';
import { BoardName } from './BoardName';
import { CommandPalette } from './CommandPalette';
import { ExportDialog } from './ExportDialog';
import { Home } from './Home';
import { Calculator } from './palette/Calculator';
import { Sidebar } from './palette/Sidebar';
import { SaveStatus } from './SaveStatus';
import { registerServiceWorker, type ApplyUpdate } from './serviceWorker';
import { SessionNotices } from './SessionNotices';
import { copyPicture, PLAIN, savePicture } from './share';
import { applyTheme, loadTheme, nextTheme } from './theme';
import { useSession } from './useSession';
import { useSidebar } from './useSidebar';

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
  const [home, setHome] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const [commanding, setCommanding] = useState(false);
  const sidebar = useSidebar(editor);
  const ui = useUi(editor);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    void registerServiceWorker((apply) => setUpdate(() => apply));
  }, []);

  const toggleSidebar = sidebar.toggle;
  useEffect(() => {
    // Read before the board's own shortcuts, and from inside a text field too.
    const onCommand = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const key = event.key.toLowerCase();
      // A dialog already open keeps the keys to itself.
      if ((key !== 'k' && key !== 'b') || document.querySelector('dialog:modal')) return;
      event.preventDefault();
      if (key === 'b') return toggleSidebar();
      editor.finish();
      setCommanding(true);
    };
    window.addEventListener('keydown', onCommand, true);
    return () => window.removeEventListener('keydown', onCommand, true);
  });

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

  /** From the right-click menu: the selection, or everything when nothing is selected. */
  const share = (action: ShareAction) => {
    const ids = [...editor.engine.selection];
    const drawing = session.drawing(ids.length ? ids : null);
    const work = async () => {
      if (action === 'exportFrame') {
        const frame = editor.selectedElements()[0];
        const title = frame?.type === 'frame' && frame.name ? frame.name : drawing.title;
        await savePicture({ ...drawing, title }, PLAIN);
      } else {
        const format = action === 'copyPng' ? 'png' : 'svg';
        session.notify({ key: `export.${await copyPicture(drawing, { ...PLAIN, format })}` });
      }
    };
    void work().catch((error: unknown) => {
      logError('export failed', error);
      session.notify({ key: 'export.failed' });
    });
  };

  const notices = <SessionNotices session={session} state={state} />;
  const exportable = state.status === 'ready' || state.status === 'readonly';
  const onBoard = !home && Boolean(state.boardId);

  const actions = {
    toggleSidebar,
    openCalculator: () => setCalculating(true),
    openHome: () => setHome(true),
    openExport: () => setExporting(true),
    openBoard: (id: string) => {
      setHome(false);
      void session.open(id);
    },
    newBoard: () => {
      setHome(false);
      void session.newBoard();
    },
    setTheme,
  };

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <h1 className={styles.name}>{APP_NAME}</h1>
        <button
          type="button"
          className={styles.button}
          aria-pressed={home}
          disabled={!state.boardId}
          onClick={() => setHome(!home)}
        >
          {t('boards.open')}
        </button>
        {onBoard && <BoardName session={session} state={state} />}
        {onBoard && !ui.readOnly && (
          <>
            <button
              type="button"
              className={styles.button}
              aria-pressed={sidebar.open}
              onClick={toggleSidebar}
            >
              {t('palette.open')}
            </button>
            <button
              type="button"
              className={styles.button}
              aria-pressed={calculating}
              onClick={() => setCalculating(!calculating)}
            >
              {t('calculator.open')}
            </button>
          </>
        )}
        <button type="button" className={styles.button} onClick={() => setCommanding(true)}>
          {t('commands.button')}
        </button>
        {!home && (
          <button
            type="button"
            className={styles.button}
            disabled={!exportable}
            onClick={() => setExporting(true)}
          >
            {t('export.open')}
          </button>
        )}
        <button
          type="button"
          className={`${styles.button} ${styles.last}`}
          onClick={() => setTheme(nextTheme)}
        >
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
      {home && (
        <Home session={session} state={state} onClose={() => setHome(false)}>
          {notices}
        </Home>
      )}
      {!home && !state.boardId && <main className={styles.opening} aria-busy="true" />}
      {!home && state.boardId && (
        <Board
          // A different board starts with fresh canvases and no menus left open.
          key={state.boardId}
          editor={editor}
          status={<SaveStatus state={state} />}
          onBoardFile={(file) => void session.importFile(file)}
          onShare={share}
          sidebar={
            sidebar.open && (
              <Sidebar
                editor={editor}
                session={session}
                boardId={state.boardId}
                selected={ui.selected}
                find={sidebar.find}
              />
            )
          }
          tools={
            calculating && (
              <Calculator
                editor={editor}
                session={session}
                readOnly={ui.readOnly}
                onClose={() => setCalculating(false)}
              />
            )
          }
        >
          {notices}
        </Board>
      )}
      {commanding && (
        <CommandPalette
          session={session}
          sources={{ editor, ui, app: actions, editing: onBoard, boardId: state.boardId }}
          onClose={() => setCommanding(false)}
        />
      )}
      {exporting && <ExportDialog editor={editor} session={session} onClose={() => setExporting(false)} />}
    </div>
  );
}
