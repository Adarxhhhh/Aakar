/** Every board, as a grid to search, sort, open and delete from (section 13.9). */
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PROBLEMS } from '../interview/library';
import type { Problem } from '../interview/problems';
import { logError } from '../shared/logger';
import type { BoardSummary } from '../storage/boards';
import type { Session, SessionState } from '../storage/session';
import styles from './App.module.css';
import { download } from './download';
import { useSubmitted } from './feedback/useSubmitted';
import { ProblemList } from './interview/ProblemList';
import { useThumbnails } from './thumbnails';

type Order = 'updated' | 'created' | 'name';

const BY: Record<Order, (a: BoardSummary, b: BoardSummary) => number> = {
  updated: (a, b) => b.updatedAt - a.updatedAt,
  created: (a, b) => b.createdAt - a.createdAt,
  name: (a, b) => a.title.localeCompare(b.title),
};

/** A size to two figures or so, in the unit that suits it. */
const sizeOf = (bytes: number) => {
  const [unit, amount] = bytes < 1024 ** 3 ? ['MB', bytes / 1024 ** 2] : ['GB', bytes / 1024 ** 3];
  return `${amount.toFixed(amount < 10 ? 1 : 0)} ${unit}`;
};

export function Home({
  session,
  state,
  onClose,
  onNewBoard,
  children,
}: Readonly<{
  session: Session;
  state: SessionState;
  onClose: () => void;
  onNewBoard: (problem?: Problem) => void;
  children: ReactNode;
}>) {
  const { t } = useTranslation();
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState<Order>('updated');
  const [deleting, setDeleting] = useState<string | null>(null);
  /** The board just deleted, with the way to bring it back. */
  const [undo, setUndo] = useState<{ title: string; restore: () => Promise<void> } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const pictures = useThumbnails(session, boards);
  const done = useSubmitted(session, state);

  useEffect(() => first.current?.focus(), []);

  useEffect(() => {
    // What is on screen is saved first, so that its card is up to date.
    void session
      .flush()
      .then(() => session.boards())
      .then(setBoards, (error: unknown) => logError('list failed', error));
  }, [session, state.listed, state.boardId]);

  const shown = useMemo(() => {
    const wanted = search.trim().toLocaleLowerCase();
    return boards.filter(({ title }) => title.toLocaleLowerCase().includes(wanted)).sort(BY[order]);
  }, [boards, search, order]);

  const run = (work: () => Promise<unknown>) => {
    void work().catch((error: unknown) => logError('home screen action failed', error));
  };
  /**
   * Goes to the board once it is there. Leaving sooner would show the old one for a moment, and what
   * was typed then would go to it.
   */
  const leave = (work: () => Promise<unknown>) =>
    run(async () => {
      await work();
      onClose();
    });
  /** Goes to the board if the file turned into one; an archive of many stays on this screen. */
  const take = (work: () => Promise<void>) =>
    run(async () => {
      const before = session.current().boardId;
      await work();
      if (session.current().boardId !== before) onClose();
    });

  const onDragOver = (event: DragEvent) => {
    // Otherwise a dropped file would replace the app with itself.
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    for (const file of event.dataTransfer.files) take(() => session.importFile(file));
  };

  return (
    <main className={styles.home} aria-labelledby="home-title" onDragOver={onDragOver} onDrop={onDrop}>
      <div className={styles.homeInner}>
        <div className={styles.homeBar}>
          <h2 id="home-title">{t('boards.home')}</h2>
          <button ref={first} type="button" className={styles.primary} onClick={() => onNewBoard()}>
            {t('boards.new')}
          </button>
          <button type="button" className={styles.button} onClick={() => picker.current?.click()}>
            {t('boards.import')}
          </button>
          {state.storable && (
            <button
              type="button"
              className={styles.button}
              onClick={() => run(async () => download(await session.exportAll()))}
            >
              {t('boards.exportAll')}
            </button>
          )}
          <button type="button" className={`${styles.button} ${styles.last}`} onClick={onClose}>
            {t('boards.back')}
          </button>
          <input
            ref={picker}
            type="file"
            accept=".aakar,.zip,.png"
            hidden
            aria-label={t('boards.choose')}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) take(() => session.importFile(file));
            }}
          />
        </div>
        <div className={styles.homeBar}>
          <input
            type="search"
            className={styles.search}
            aria-label={t('boards.search')}
            placeholder={t('boards.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <label className={styles.field}>
            {t('boards.sort')}
            <select value={order} onChange={(event) => setOrder(event.target.value as Order)}>
              {(Object.keys(BY) as Order[]).map((key) => (
                <option key={key} value={key}>
                  {t(`boards.order.${key}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {undo && (
          <output className={styles.undo}>
            <span>{t('boards.deleted', { title: undo.title })}</span>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                const { restore } = undo;
                setUndo(null);
                run(restore);
              }}
            >
              {t('boards.undo')}
            </button>
            <button type="button" className={styles.quiet} onClick={() => setUndo(null)}>
              {t('boards.dismiss')}
            </button>
          </output>
        )}
        {boards.length > 0 && shown.length === 0 && <p>{t('boards.none')}</p>}
        <ul className={styles.grid} aria-label={t('boards.list')}>
          {shown.map((board) => {
            const url = pictures.get(board.id);
            return (
              <li key={board.id} className={styles.card}>
                <button
                  type="button"
                  className={styles.open}
                  aria-current={board.id === state.boardId ? 'true' : undefined}
                  onClick={() => leave(() => session.open(board.id))}
                >
                  <span className={styles.thumbnail}>
                    {url ? <img src={url} alt="" /> : url === '' && <span>{t('boards.blank')}</span>}
                  </span>
                  <span className={styles.boardTitle}>{board.title}</span>
                  <span className={styles.when}>{new Date(board.updatedAt).toLocaleDateString()}</span>
                </button>
                {deleting === board.id ? (
                  <div className={styles.confirm}>
                    <p>{t('boards.confirm', { title: board.title })}</p>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={styles.danger}
                        onClick={() => {
                          setDeleting(null);
                          first.current?.focus();
                          run(async () => {
                            const restore = await session.removeWithUndo(board.id);
                            setUndo(restore && { title: board.title, restore });
                          });
                        }}
                      >
                        {t('boards.delete')}
                      </button>
                      <button
                        type="button"
                        className={styles.button}
                        // The safe answer has the focus.
                        ref={(node) => node?.focus()}
                        onClick={() => setDeleting(null)}
                      >
                        {t('boards.keep')}
                      </button>
                    </div>
                  </div>
                ) : (
                  state.storable && (
                    <button
                      type="button"
                      className={styles.quiet}
                      aria-label={t('boards.deleteNamed', { title: board.title })}
                      onClick={() => setDeleting(board.id)}
                    >
                      {t('boards.delete')}
                    </button>
                  )
                )}
              </li>
            );
          })}
        </ul>
        {state.usage && (
          <p className={styles.usage}>
            {t('boards.usage', { used: sizeOf(state.usage.used), quota: sizeOf(state.usage.quota) })}
          </p>
        )}
        <section aria-labelledby="home-problems">
          <h3 id="home-problems">{t('boards.problems')}</h3>
          <ProblemList problems={PROBLEMS} done={done} onPick={onNewBoard} />
        </section>
      </div>
      {children}
    </main>
  );
}
