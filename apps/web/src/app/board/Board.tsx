import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import styles from './board.module.css';
import { BottomBar } from './BottomBar';
import { StylePanel } from './StylePanel';
import { TextEditor } from './TextEditor';
import { Toolbar } from './Toolbar';
import { useCanvases } from './useCanvases';
import { useUi } from './useUi';

export function Board({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const ui = useUi(editor);
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  useCanvases(
    editor,
    useMemo(() => ({ root, scene, overlay }), []),
  );

  return (
    <>
      <main className={styles.board} aria-label={t('board.label')}>
        <Toolbar editor={editor} ui={ui} />
        <div ref={root} className={styles.canvases}>
          <canvas ref={scene} className={styles.scene} aria-hidden="true" />
          <canvas ref={overlay} className={styles.overlay} role="img" aria-label={t('board.canvas')} />
          <TextEditor editor={editor} />
        </div>
        {ui.count === 0 && !ui.drawing && (
          <div className={styles.empty}>
            <p>{t('board.empty')}</p>
            <p>{t('board.hint')}</p>
          </div>
        )}
        {ui.panel && <StylePanel editor={editor} panel={ui.panel} />}
        {ui.offscreen && (
          <button type="button" className={styles.back} onClick={() => editor.zoomToFit()}>
            {t('board.back')}
          </button>
        )}
        <p className={styles.hidden} aria-live="polite" data-testid="board-summary">
          {t('board.summary', { count: ui.count, selected: ui.selected })}
        </p>
      </main>
      <BottomBar editor={editor} ui={ui} />
    </>
  );
}
