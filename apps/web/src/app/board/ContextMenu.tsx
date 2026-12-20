import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor, UiState } from '../../editor/editor';
import styles from './board.module.css';

interface Props {
  editor: Editor;
  ui: UiState;
  x: number;
  y: number;
  onClose: () => void;
  onPaste: () => void;
  onLink: () => void;
  onShare: (action: ShareAction) => void;
}

/** The selection, or the whole board when nothing is selected. */
export type ShareAction = 'copyPng' | 'copySvg' | 'exportFrame';

/** `⌘` on Apple keyboards, `Ctrl` elsewhere. */
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl ';

export function ContextMenu({ editor, ui, x, y, onClose, onPaste, onLink, onShare }: Readonly<Props>) {
  const { t } = useTranslation();
  const menu = useRef<HTMLDivElement>(null);
  const some = ui.selected > 0;
  const locked = Boolean(ui.panel?.locked);

  /** Name, keys and what to do, for each item that applies. */
  const items: [string, string, () => void][] = [];
  const add = (when: boolean, name: string, run: () => void, keys = '') => {
    if (when) items.push([name, keys, run]);
  };
  // The browser fills the clipboard through the same event as the keyboard does. `execCommand`
  // is deprecated, but nothing else raises that event from a menu.
  add(some, 'cut', () => document.execCommand('cut'), `${MOD}X`); // NOSONAR
  add(some, 'copy', () => document.execCommand('copy'), `${MOD}C`); // NOSONAR
  add(ui.count > 0, 'copyPng', () => onShare('copyPng'));
  add(ui.count > 0, 'copySvg', () => onShare('copySvg'));
  add(true, 'paste', onPaste, `${MOD}V`);
  add(some, 'duplicate', () => editor.duplicate(), `${MOD}D`);
  add(some, 'delete', () => editor.deleteSelection());
  add(ui.canGroup, 'group', () => editor.group(), `${MOD}G`);
  add(ui.canUngroup, 'ungroup', () => editor.ungroup(), `${MOD}Shift G`);
  add(some, locked ? 'unlock' : 'lock', () => editor.toggleLock(), `${MOD}Shift L`);
  add(some, 'front', () => editor.reorder('front'), `${MOD}Shift ]`);
  add(some, 'forward', () => editor.reorder('forward'), `${MOD}]`);
  add(some, 'backward', () => editor.reorder('backward'), `${MOD}[`);
  add(some, 'back', () => editor.reorder('back'), `${MOD}Shift [`);
  add(ui.canLabel, 'addLabel', () => editor.addLabel(), 'Enter');
  add(ui.linkable, 'link', onLink);
  add(some, 'copyStyle', () => editor.copyStyle(), `${MOD}Alt C`);
  add(some, 'pasteStyle', () => editor.pasteStyle(), `${MOD}Alt V`);
  add(!some, 'selectAll', () => editor.selectAll(), `${MOD}A`);

  const chosen = editor.selectedElements();
  add(chosen.length === 1 && chosen[0]!.type === 'frame', 'exportFrame', () => onShare('exportFrame'));

  const buttons = () => [...menu.current!.querySelectorAll('button')];

  useLayoutEffect(() => {
    const node = menu.current!;
    // Kept on the board even when opened near an edge.
    const room = node.offsetParent!.getBoundingClientRect();
    node.style.left = `${Math.max(4, Math.min(x, room.width - node.offsetWidth - 4))}px`;
    node.style.top = `${Math.max(4, Math.min(y, room.height - node.offsetHeight - 4))}px`;
    buttons()[0]?.focus();
  }, [x, y]);

  useEffect(() => {
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('wheel', outside, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('wheel', outside, true);
    };
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent) => {
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: all.length - 1,
    };
    const next = to[event.key];
    if (next !== undefined) all[(next + all.length) % all.length]!.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={menu}
      className={styles.menu}
      role="menu"
      tabIndex={-1}
      aria-label={t('menu.label')}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map(([name, keys, run]) => (
        <button
          key={name}
          type="button"
          role="menuitem"
          className={styles.item}
          onClick={() => {
            run();
            onClose();
          }}
        >
          <span>{t(`menu.${name}`)}</span>
          {keys && <kbd aria-hidden="true">{keys}</kbd>}
        </button>
      ))}
    </div>
  );
}
