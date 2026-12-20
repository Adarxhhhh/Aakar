import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import styles from './board.module.css';
import { BottomBar } from './BottomBar';
import { ConnectMenu } from './ConnectMenu';
import { ContextMenu } from './ContextMenu';
import { LinkDialog } from './LinkDialog';
import type { Refusal } from './pictures';
import { StylePanel } from './StylePanel';
import { TextEditor } from './TextEditor';
import { Toolbar } from './Toolbar';
import { useCanvases } from './useCanvases';
import { useClipboard } from './useClipboard';
import { useUi } from './useUi';

export function Board({ editor }: Readonly<{ editor: Editor }>) {
  const { t } = useTranslation();
  const ui = useUi(editor);
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const openMenu = useCallback((x: number, y: number) => setMenu({ x, y }), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  useCanvases(
    editor,
    useMemo(() => ({ root, scene, overlay }), []),
    openMenu,
  );
  const { addPictures, pasteFromMenu } = useClipboard(editor, root, setRefusal);

  useEffect(() => {
    editor.onPickImage(() => picker.current?.click());
    return () => editor.onPickImage(null);
  }, [editor]);

  const link = () => setLinking(editor.ui().link?.url ?? '');

  return (
    <>
      <main className={styles.board} aria-label={t('board.label')}>
        <Toolbar editor={editor} ui={ui} />
        <div ref={root} className={styles.canvases}>
          <canvas ref={scene} className={styles.scene} aria-hidden="true" />
          <canvas ref={overlay} className={styles.overlay} role="img" aria-label={t('board.canvas')} />
          <TextEditor editor={editor} />
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          hidden
          aria-label={t('picture.choose')}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = '';
            void addPictures(files);
          }}
        />
        {ui.count === 0 && !ui.drawing && (
          <div className={styles.empty}>
            <p>{t('board.empty')}</p>
            <p>{t('board.hint')}</p>
          </div>
        )}
        {ui.panel && (
          <StylePanel
            editor={editor}
            panel={ui.panel}
            links={{
              canGroup: ui.canGroup,
              canUngroup: ui.canUngroup,
              onLink: ui.linkable ? link : null,
            }}
          />
        )}
        {ui.link && (
          <a
            className={styles.linkChip}
            style={{ left: ui.link.x, top: ui.link.y + 12 }}
            href={ui.link.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {ui.link.url}
          </a>
        )}
        {menu && (
          <ContextMenu
            editor={editor}
            ui={ui}
            x={menu.x}
            y={menu.y}
            onClose={closeMenu}
            onPaste={() => void pasteFromMenu()}
            onLink={link}
          />
        )}
        {ui.connect && <ConnectMenu editor={editor} x={ui.connect.x} y={ui.connect.y} />}
        {linking !== null && <LinkDialog editor={editor} url={linking} onClose={() => setLinking(null)} />}
        {refusal && (
          <div className={styles.notice} role="alert">
            <span>{t(`picture.${refusal}`)}</span>
            <button type="button" className={styles.small} onClick={() => setRefusal(null)}>
              {t('picture.dismiss')}
            </button>
          </div>
        )}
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
