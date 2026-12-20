/** Choosing a folder to keep the boards in as files, and opening boards from it. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logError } from '../shared/logger';
import type { FolderFile } from '../storage/folder';
import type { Session, SessionState } from '../storage/session';
import styles from './App.module.css';

export function FolderPanel({
  session,
  state,
  onOpen,
}: Readonly<{ session: Session; state: SessionState; onOpen: (name: string) => void }>) {
  const { t } = useTranslation();
  const { status, name, failed } = state.folder;
  const [files, setFiles] = useState<FolderFile[]>([]);

  useEffect(() => {
    void session.folderFiles().then(setFiles, (error: unknown) => logError('folder not listed', error));
  }, [session, status, name, state.listed]);

  const run = (work: () => Promise<void>) => () => {
    void work().catch((error: unknown) => logError('folder failed', error));
  };

  return (
    <details className={styles.advanced}>
      <summary>{t('folder.title')}</summary>
      {status === 'unsupported' && <p>{t('folder.unsupported')}</p>}
      {status === 'off' && <p>{t('folder.explain')}</p>}
      {status === 'on' && <p>{t('folder.on', { name })}</p>}
      {status === 'paused' && <p>{t('folder.paused', { name })}</p>}
      {failed && <p role="alert">{t('folder.failed')}</p>}
      <div className={styles.actions}>
        {status === 'off' && (
          <button type="button" className={styles.button} onClick={run(() => session.chooseFolder())}>
            {t('folder.choose')}
          </button>
        )}
        {status === 'paused' && (
          <button type="button" className={styles.button} onClick={run(() => session.reconnectFolder())}>
            {t('folder.reconnect')}
          </button>
        )}
        {(status === 'on' || status === 'paused') && (
          <button type="button" className={styles.button} onClick={run(() => session.forgetFolder())}>
            {t('folder.forget')}
          </button>
        )}
      </div>
      {status === 'on' && files.length > 0 && (
        <>
          <h3>{t('folder.others')}</h3>
          <ul className={styles.files} aria-label={t('folder.others')}>
            {files.map((file) => (
              <li key={file.name}>
                <span>{file.name}</span>
                <button type="button" className={styles.button} onClick={() => onOpen(file.name)}>
                  {t('folder.open')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
