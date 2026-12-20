/**
 * The board as a tree that the arrow keys move through (section 13.8), with renaming and connecting,
 * so that a diagram can be built without a pointer. Each row shows the id a check engine knows it by.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import type { Notes } from '../../files/notes';
import type { Framework } from '../../interview/frameworks';
import { buildSceneGraph } from '../../serialize/graph';
import { outlineOf, visibleRows, type OutlineItem, type Row } from '../../serialize/outline';
import { OutlineDialog, type Asked } from './OutlineDialog';
import styles from './outline.module.css';

/** A drag changes the board on every frame, and the tree need not keep up with that. */
const WAIT = 150;

/** The graph of the open board, worked out again shortly after it changes. */
function useGraph(editor: Editor, framework: Framework, notes: Notes) {
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState(() => editor.engine.selection.join());

  useEffect(() => {
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = editor.subscribe((sceneChanged) => {
      setSelection(editor.engine.selection.join());
      if (!sceneChanged) return;
      waiting ??= setTimeout(() => {
        waiting = undefined;
        setVersion((now) => now + 1);
      }, WAIT);
    });
    return () => {
      unsubscribe();
      clearTimeout(waiting);
    };
  }, [editor]);

  const built = useMemo(
    () => ({ version, ...buildSceneGraph({ elements: editor.engine.elements(), notes, framework }) }),
    [editor, framework, notes, version],
  );
  const refresh = useCallback(() => setVersion((now) => now + 1), []);
  return { built, selected: new Set(selection.split(',')), refresh };
}

export function Outline({
  editor,
  framework,
  notes,
  readOnly,
  onClose,
}: Readonly<{
  editor: Editor;
  framework: Framework;
  notes: Notes;
  readOnly: boolean;
  onClose: () => void;
}>) {
  const { t } = useTranslation();
  const { built, selected, refresh } = useGraph(editor, framework, notes);
  const items = useMemo(() => outlineOf(built), [built]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const tree = useRef<HTMLUListElement>(null);
  /** The focus belongs in the tree once it has been drawn again. */
  const wanted = useRef(true);
  const rows = useMemo(() => visibleRows(items, closed), [items, closed]);
  // The row the keys act on; the first, when the one before has gone.
  const row: Row | undefined = rows.find((one) => one.item.key === current) ?? rows[0];
  const item = row?.item;

  useEffect(() => {
    if (!wanted.current || asked) return;
    // With nothing to focus now, the focus is not to be taken later, from wherever it then is.
    if (!rows.length) {
      wanted.current = false;
      return;
    }
    // After whatever opened this has finished putting the focus back where it was.
    const frame = requestAnimationFrame(() => {
      const node = tree.current?.querySelector<HTMLElement>('[tabindex="0"]');
      if (!node) return;
      wanted.current = false;
      node.focus();
    });
    return () => cancelAnimationFrame(frame);
  });

  const go = (key: string | null | undefined) => {
    if (!key) return;
    wanted.current = true;
    setCurrent(key);
  };
  const fold = (key: string, shut: boolean) =>
    setClosed((now) => {
      const next = new Set(now);
      if (shut) next.add(key);
      else next.delete(key);
      return next;
    });

  const named = (one: OutlineItem): string => {
    const name = one.name || t('outline.unnamed');
    if (one.type === 'group') return t(`outline.${one.key as 'connections' | 'loose' | 'annotations'}`);
    if (one.type === 'zone') return t('outline.frame', { name });
    if (one.type === 'loose') {
      return one.name ? t('outline.looseNear', { name: one.name }) : t('outline.looseAlone');
    }
    if (one.type !== 'edge') return name;
    const joined = t(one.bidirectional ? 'outline.both' : 'outline.edge', { from: one.from, to: one.to });
    return one.name ? t('outline.labelled', { joined, label: one.name }) : joined;
  };

  const renamable = !readOnly && item && item.type !== 'group';
  const targets = items
    .flatMap((one) => (one.type === 'zone' ? (one.children ?? []) : [one]))
    .filter((one) => one.type === 'node' && one.key !== item?.key);
  const connectable = !readOnly && item?.type === 'node' && targets.length > 0;

  const rename = () => {
    if (renamable) setAsked({ type: 'rename', key: item.key, name: item.name });
  };
  const connect = () => {
    if (connectable) setAsked({ type: 'connect', key: item.key, name: named(item), targets });
  };
  const remove = (at: number) => {
    if (readOnly || !item || item.type === 'group') return;
    editor.show(item.key);
    editor.deleteSelection();
    go((rows[at + 1] ?? rows[at - 1])?.item.key);
    refresh();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (!row || !item || event.ctrlKey || event.metaKey || event.altKey) return;
    const at = rows.indexOf(row);
    const branch = item.children !== undefined;
    const open = branch && !closed.has(item.key);
    const keys: Record<string, () => void> = {
      ArrowDown: () => go(rows[at + 1]?.item.key),
      ArrowUp: () => go(rows[at - 1]?.item.key),
      Home: () => go(rows[0]?.item.key),
      End: () => go(rows.at(-1)?.item.key),
      ArrowRight: () => {
        if (branch && !open) fold(item.key, false);
        else if (open) go(item.children![0]?.key);
      },
      ArrowLeft: () => {
        if (open) fold(item.key, true);
        else go(row.parent);
      },
      Enter: () => (item.type === 'group' ? fold(item.key, open) : editor.show(item.key)),
      ' ': () => (item.type === 'group' ? fold(item.key, open) : editor.show(item.key)),
      F2: rename,
      Delete: () => remove(at),
      Backspace: () => remove(at),
    };
    const act = keys[event.key];
    if (!act) return;
    // The board would move or delete what is selected with these.
    event.preventDefault();
    event.stopPropagation();
    act();
  };

  // The pointer's way to what Enter does. A click counts on a row's own words only.
  const onClick = (event: ReactMouseEvent) => {
    const at = (event.target as Element).closest<HTMLElement>('[data-row]');
    const hit = at && rows.find((one) => one.item.key === at.dataset.row)?.item;
    if (!hit) return;
    at.parentElement!.focus();
    if (hit.type === 'group') fold(hit.key, !closed.has(hit.key));
    else editor.show(hit.key);
  };

  const branch = (list: readonly OutlineItem[], level: number) =>
    list.map((one) => {
      const open = one.children !== undefined && !closed.has(one.key);
      return (
        <li
          key={one.key}
          role="treeitem"
          aria-level={level}
          aria-label={one.ref ? `${named(one)}, ${one.ref}` : named(one)}
          aria-expanded={one.children?.length ? open : undefined}
          aria-selected={selected.has(one.key)}
          tabIndex={one.key === item?.key ? 0 : -1}
          onFocus={(event) => {
            if (event.target === event.currentTarget) setCurrent(one.key);
          }}
        >
          <span
            className={styles.row}
            style={{ paddingInlineStart: `${level * 12 - 4}px` }}
            data-row={one.key}
          >
            <span className={styles.name}>{named(one)}</span>
            {one.ref && <code className={styles.ref}>{one.ref}</code>}
          </span>
          {open && one.children!.length > 0 && (
            <ul // NOSONAR: a tree's branches are groups, as ARIA describes it
              role="group"
            >
              {branch(one.children!, level + 1)}
            </ul>
          )}
        </li>
      );
    });

  return (
    <aside className={styles.outline} aria-label={t('outline.title')}>
      <div className={styles.head}>
        <h2>{t('outline.title')}</h2>
        <button type="button" className={styles.action} onClick={onClose}>
          {t('outline.close')}
        </button>
      </div>
      {rows.length ? (
        <ul
          ref={tree}
          role="tree"
          className={styles.tree}
          aria-label={t('outline.tree')}
          aria-describedby="outline-help"
          onKeyDown={onKeyDown}
          onClick={onClick}
        >
          {branch(items, 1)}
        </ul>
      ) : (
        <p className={styles.hint}>{t('outline.empty')}</p>
      )}
      {!readOnly && (
        <div className={styles.actions}>
          <button type="button" className={styles.action} disabled={!renamable} onClick={rename}>
            {t('outline.rename')}
          </button>
          <button type="button" className={styles.action} disabled={!connectable} onClick={connect}>
            {t('outline.connect')}
          </button>
        </div>
      )}
      <p id="outline-help" className={styles.hint}>
        {t('outline.help')}
      </p>
      {asked && (
        <OutlineDialog
          asked={asked}
          editor={editor}
          onClose={() => {
            wanted.current = true;
            setAsked(null);
            refresh();
          }}
        />
      )}
    </aside>
  );
}
