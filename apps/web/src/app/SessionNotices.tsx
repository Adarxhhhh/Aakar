/** What the user is told about their boards: other tabs, unreadable boards, imports and space. */
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { NEARLY_FULL, type Session, type SessionState } from '../storage/session';
import styles from './App.module.css';

type Props = Readonly<{ session: Session; state: SessionState }>;

function Stopped({ session, state }: Props) {
  const { t } = useTranslation();
  const first = useRef<HTMLButtonElement>(null);
  const blocked = state.status === 'blocked';
  useEffect(() => first.current?.focus(), [state.status]);

  return (
    <dialog open className={styles.stopped} aria-labelledby="stopped-title">
      <h2 id="stopped-title">{t(blocked ? 'tab.title' : 'damaged.title')}</h2>
      <p>{t(blocked ? 'tab.blocked' : 'damaged.text')}</p>
      <div className={styles.actions}>
        {blocked ? (
          <>
            <button
              ref={first}
              type="button"
              className={styles.button}
              onClick={() => void session.openReadOnly()}
            >
              {t('tab.readOnly')}
            </button>
            <button type="button" className={styles.button} onClick={() => void session.takeOver()}>
              {t('tab.takeOver')}
            </button>
          </>
        ) : (
          <button ref={first} type="button" className={styles.button} onClick={() => void session.newBoard()}>
            {t('boards.new')}
          </button>
        )}
      </div>
    </dialog>
  );
}

/** The folder's copy of this board says something else. */
function Conflict({ session, title }: Readonly<{ session: Session; title: string }>) {
  const { t } = useTranslation();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <dialog open className={styles.stopped} aria-labelledby="conflict-title">
      <h2 id="conflict-title">{t('folder.conflictTitle')}</h2>
      <p>{t('folder.conflict', { title })}</p>
      <div className={styles.actions}>
        <button
          ref={first}
          type="button"
          className={styles.button}
          onClick={() => void session.settleConflict('file')}
        >
          {t('folder.useFile')}
        </button>
        <button type="button" className={styles.button} onClick={() => void session.settleConflict('keep')}>
          {t('folder.keepThis')}
        </button>
      </div>
    </dialog>
  );
}

export function SessionNotices({ session, state }: Props) {
  const { t } = useTranslation();
  const { usage, notice, status, conflict, folder } = state;
  const full = usage && usage.used / usage.quota >= NEARLY_FULL ? usage : null;

  return (
    <>
      {(status === 'blocked' || status === 'damaged') && <Stopped session={session} state={state} />}
      {conflict && <Conflict session={session} title={conflict.title} />}
      <div className={styles.notices}>
        {folder.status === 'paused' && (
          <output className={styles.notice}>
            <span>{t('folder.paused', { name: folder.name })}</span>
            <button type="button" className={styles.button} onClick={() => void session.reconnectFolder()}>
              {t('folder.reconnect')}
            </button>
          </output>
        )}
        {folder.failed && <output className={styles.notice}>{t('folder.failed')}</output>}
        {status === 'readonly' && (
          <output className={styles.notice}>
            <span>{t('tab.looking')}</span>
            <button type="button" className={styles.button} onClick={() => void session.takeOver()}>
              {t('tab.takeOver')}
            </button>
          </output>
        )}
        {full && (
          <output className={styles.notice}>
            {t('save.nearlyFull', { percent: Math.round((full.used / full.quota) * 100) })}
          </output>
        )}
        {notice && (
          <output className={styles.notice}>
            <span>{t(notice.key, { ...notice.values })}</span>
            <button type="button" className={styles.button} onClick={() => session.dismissNotice()}>
              {t('picture.dismiss')}
            </button>
          </output>
        )}
      </div>
    </>
  );
}
