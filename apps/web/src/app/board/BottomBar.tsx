import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, UiState } from '../../editor/editor';
import styles from './board.module.css';

export function BottomBar({
  editor,
  ui,
  status,
  outline,
}: Readonly<{
  editor: Editor;
  ui: UiState;
  status: ReactNode;
  outline: { open: boolean; toggle: () => void };
}>) {
  const { t } = useTranslation();
  return (
    <footer className={styles.bottomBar} aria-label={t('bar.label')}>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.small}
          aria-label={t('bar.zoomOut')}
          onClick={() => editor.zoomBy(1 / 1.2, undefined, true)}
        >
          −
        </button>
        <button
          type="button"
          className={styles.small}
          aria-label={t('bar.zoomReset', { zoom: ui.zoom })}
          onClick={() => editor.resetZoom()}
        >
          {ui.zoom}%
        </button>
        <button
          type="button"
          className={styles.small}
          aria-label={t('bar.zoomIn')}
          onClick={() => editor.zoomBy(1.2, undefined, true)}
        >
          +
        </button>
        <button type="button" className={styles.small} onClick={() => editor.zoomToFit()}>
          {t('bar.fit')}
        </button>
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.small} disabled={!ui.canUndo} onClick={() => editor.undo()}>
          {t('bar.undo')}
        </button>
        <button type="button" className={styles.small} disabled={!ui.canRedo} onClick={() => editor.redo()}>
          {t('bar.redo')}
        </button>
      </div>
      <span className={styles.note}>{status}</span>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.small}
          aria-pressed={ui.grid}
          onClick={() => editor.toggleGrid()}
        >
          {t('bar.grid')}
        </button>
        <button
          type="button"
          className={styles.small}
          aria-pressed={ui.snap}
          onClick={() => editor.toggleSnap()}
        >
          {t('bar.snap')}
        </button>
        <button type="button" className={styles.small} aria-pressed={outline.open} onClick={outline.toggle}>
          {t('bar.outline')}
        </button>
      </div>
    </footer>
  );
}
