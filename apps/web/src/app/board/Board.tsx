import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import { STEP_TOKENS } from '../../render/stepColours';
import interview from '../interview/interview.module.css';
import { Inspector } from '../palette/Inspector';
import styles from './board.module.css';
import { BottomBar } from './BottomBar';
import { ConnectMenu } from './ConnectMenu';
import { ContextMenu, type ShareAction } from './ContextMenu';
import { LinkDialog } from './LinkDialog';
import type { Refusal } from './pictures';
import { StylePanel } from './StylePanel';
import { TextEditor } from './TextEditor';
import { Toolbar } from './Toolbar';
import { useCanvases } from './useCanvases';
import { useClipboard } from './useClipboard';
import { useUi } from './useUi';

export function Board({
  editor,
  status,
  onBoardFile,
  onShare,
  sidebar,
  tools,
  panel,
  outline,
  steps,
  children,
}: Readonly<{
  editor: Editor;
  /** Whether the board is saved, shown in the bottom bar. */
  status: ReactNode;
  /** A `.aakar` or `.zip` file was dropped on the board. */
  onBoardFile: (file: File) => void;
  onShare: (action: ShareAction) => void;
  /** The component library, beside the board. */
  sidebar: ReactNode;
  /** Panels the app floats over the board, above the inspector. */
  tools: ReactNode;
  /** The problem and notes, beside the board. */
  panel: ReactNode;
  /** The board as a tree, beside it when open. */
  outline: { open: boolean; toggle: () => void; view: ReactNode };
  steps: readonly { id: string; title: string }[];
  children: ReactNode;
}>) {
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
  const { addPictures, pasteFromMenu } = useClipboard(editor, root, setRefusal, onBoardFile);

  useEffect(() => {
    editor.onPickImage(() => picker.current?.click());
    return () => editor.onPickImage(null);
  }, [editor]);

  const link = () => setLinking(editor.ui().link?.url ?? '');
  // With the library open, the style panel sits above it in a column of its own, off the drawing. With the
  // library shut, the board is all there is, so the panel floats over it.
  const docked = !ui.readOnly && Boolean(sidebar);
  const stylePanel = (inRail: boolean) =>
    ui.panel && (
      <StylePanel
        editor={editor}
        steps={steps}
        panel={ui.panel}
        docked={inRail}
        links={{
          canGroup: ui.canGroup,
          canUngroup: ui.canUngroup,
          onLink: ui.linkable ? link : null,
        }}
      />
    );

  return (
    <>
      <div className={styles.workspace}>
        {docked && (
          <div className={styles.rail}>
            {stylePanel(true)}
            {sidebar}
          </div>
        )}
        <main className={styles.board} aria-label={t('board.label')}>
          {!ui.readOnly && <Toolbar editor={editor} ui={ui} />}
          <div ref={root} className={styles.canvases}>
            <canvas // NOSONAR: a canvas takes no focus, and this one has nothing to read out
              ref={scene}
              className={styles.scene}
              aria-hidden="true"
            />
            <canvas // NOSONAR: it is drawn on, which an <img> cannot be
              ref={overlay}
              className={styles.overlay}
              role="img"
              aria-label={t('board.canvas')}
            />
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
          {ui.count === 0 && !ui.drawing && !ui.readOnly && (
            <div className={styles.empty}>
              <p>{t('board.empty')}</p>
              <p>{t('board.hint')}</p>
            </div>
          )}
          {ui.panel && !docked && stylePanel(false)}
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
          {menu && !ui.readOnly && (
            <ContextMenu
              editor={editor}
              ui={ui}
              x={menu.x}
              y={menu.y}
              onClose={closeMenu}
              onPaste={() => void pasteFromMenu()}
              onLink={link}
              onShare={onShare}
            />
          )}
          <div className={styles.dock}>
            {tools}
            {ui.inspect && <Inspector editor={editor} inspect={ui.inspect} />}
            {ui.stepColours && (
              <ol className={interview.legend} aria-label={t('interview.colours')}>
                {steps.map((step, index) => (
                  <li key={step.id}>
                    <span
                      className={interview.swatch}
                      style={{
                        background: '#fff',
                        border: `3px solid var(${STEP_TOKENS[index] ?? '--accent'})`,
                      }}
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    {step.title}
                  </li>
                ))}
              </ol>
            )}
          </div>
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
          {children}
          <p className={styles.hidden} aria-live="polite" data-testid="board-summary">
            {t('board.summary', { count: ui.count, selected: ui.selected })}
          </p>
        </main>
        {outline.open && outline.view}
        {panel}
      </div>
      <BottomBar editor={editor} ui={ui} status={status} outline={outline} />
    </>
  );
}
