/** Before the stored boards are rewritten by a new version: a copy of everything is offered, never forced (section 12.1). */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { logError } from '../shared/logger';
import styles from './App.module.css';
import { download } from './download';
import { currentUpgrade, subscribeUpgrade } from './upgrade';

export function UpgradeDialog() {
  const { t } = useTranslation();
  const question = useSyncExternalStore(subscribeUpgrade, currentUpgrade);
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (question) dialog.current?.showModal();
  }, [question]);

  if (!question) return null;
  const save = async () => {
    setWorking(true);
    try {
      download(await question.backup());
      question.answer();
    } catch (error) {
      logError('copy before upgrade failed', error);
      setFailed(true);
    } finally {
      setWorking(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="upgrade-title"
      // Escape must not carry on without a choice: a person who dismisses it gets the safe copy offered again.
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="upgrade-title">{t('upgrade.title')}</h2>
      <p>{t('upgrade.text')}</p>
      {failed && <p role="alert">{t('upgrade.failed')}</p>}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={working}
          autoFocus
          onClick={() => void save()}
        >
          {t('boards.exportAll')}
        </button>
        <button type="button" className={styles.button} disabled={working} onClick={question.answer}>
          {t('upgrade.without')}
        </button>
      </div>
    </dialog>
  );
}
