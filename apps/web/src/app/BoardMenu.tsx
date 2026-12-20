/** The board's name, the other boards, and taking them in and out as files. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logError } from '../shared/logger';
import type { BoardSummary } from '../storage/boards';
import type { Session, SessionState } from '../storage/session';
import styles from './App.module.css';
import { download } from './download';

/** A size to two figures or so, in the unit that suits it. */
const sizeOf = (bytes: number) => {
  const [unit, amount] = bytes < 1024 ** 3 ? ['MB', bytes / 1024 ** 2] : ['GB', bytes / 1024 ** 3];
  return `${amount.toFixed(amount < 10 ? 1 : 0)} ${unit}`;
};

type Props = Readonly<{ session: Session; state: SessionState }>;

export function BoardName({ session, state }: Props) {
  const { t } = useTranslation();
  return (
    <input
      // A new key shows a new name, however it came about.
      key={`${state.boardId}:${state.title}`}
      className={styles.title}
      aria-label={t('boards.name')}
      defaultValue={state.title}
      maxLength={200}
      readOnly={state.status !== 'ready'}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (!name) event.target.value = state.title;
        else void session.rename(name).catch((error: unknown) => logError('rename failed', error));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.currentTarget.value = state.title;
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
      }}
    />
  );
}

export function BoardMenu({ session, state }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    void session.boards().then(setBoards, (error: unknown) => logError('list failed', error));
  }, [open, session, state.listed, state.boardId]);

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const node = holder.current!;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The board has its own use for Escape, which is not meant here.
      event.stopPropagation();
      close();
    };
    const outside = (event: PointerEvent) => {
      if (!node.contains(event.target as Node)) setOpen(false);
    };
    node.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      node.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open, close]);

  const then = (work: () => Promise<unknown>) => {
    close();
    void work().catch((error: unknown) => logError('board menu failed', error));
  };

  return (
    <div ref={holder} className={styles.menuHolder}>
      <button
        ref={button}
        type="button"
        className={styles.button}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={!state.boardId}
        onClick={() => setOpen(!open)}
      >
        {t('boards.open')}
      </button>
      <input
        ref={picker}
        type="file"
        accept=".aakar,.zip"
        hidden
        aria-label={t('boards.choose')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void session.importFile(file);
        }}
      />
      {open && (
        <dialog open className={styles.menu} aria-label={t('boards.open')}>
          <button
            ref={first}
            type="button"
            className={styles.item}
            onClick={() => then(() => session.newBoard())}
          >
            {t('boards.new')}
          </button>
          {boards.length > 0 && (
            <ul className={styles.list} aria-label={t('boards.list')}>
              {boards.map((board) => (
                <li key={board.id}>
                  <button
                    type="button"
                    className={styles.item}
                    aria-current={board.id === state.boardId ? 'true' : undefined}
                    onClick={() => then(() => session.open(board.id))}
                  >
                    <span className={styles.boardTitle}>{board.title}</span>
                    <span className={styles.when}>{new Date(board.updatedAt).toLocaleDateString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <hr className={styles.rule} />
          <button
            type="button"
            className={styles.item}
            disabled={state.status !== 'ready' && state.status !== 'readonly'}
            onClick={() => then(async () => download(await session.exportBoard()))}
          >
            {t('boards.export')}
          </button>
          {state.storable && (
            <button
              type="button"
              className={styles.item}
              onClick={() => then(async () => download(await session.exportAll()))}
            >
              {t('boards.exportAll')}
            </button>
          )}
          <button
            type="button"
            className={styles.item}
            onClick={() => then(async () => picker.current?.click())}
          >
            {t('boards.import')}
          </button>
          {state.usage && (
            <p className={styles.usage}>
              {t('boards.usage', { used: sizeOf(state.usage.used), quota: sizeOf(state.usage.quota) })}
            </p>
          )}
        </dialog>
      )}
    </div>
  );
}
