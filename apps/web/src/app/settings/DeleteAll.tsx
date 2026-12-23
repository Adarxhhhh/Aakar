/** "Delete all my data" (section 12.7): says what will go, asks once, then wipes this browser's copy of everything. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Session } from '../../storage/session';
import app from '../App.module.css';
import { download } from '../download';
import { browserPlaces, eraseEverything, type Part } from '../erase';
import styles from './settings.module.css';

type Step = 'idle' | 'asking' | 'working' | 'partial';

export function DeleteAll({ session }: Readonly<{ session: Session }>) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>('idle');
  const [left, setLeft] = useState<Part[]>([]);
  const safe = useRef<HTMLButtonElement>(null);

  const erase = async () => {
    setStep('working');
    // Nothing more is written to the database once it is let go, so that it is not made again as the page closes.
    await session.dispose();
    const failed = await eraseEverything(browserPlaces());
    if (failed.length === 0) {
      // Back to the first page, with no board named in the address.
      location.replace(location.pathname);
      return;
    }
    setLeft(failed);
    setStep('partial');
  };

  if (step === 'idle') {
    return (
      <p>
        <button
          type="button"
          className={app.danger}
          onClick={() => {
            setStep('asking');
            // The safe answer has the focus once the question is there.
            requestAnimationFrame(() => safe.current?.focus());
          }}
        >
          {t('settings.delete')}
        </button>
      </p>
    );
  }
  return (
    <div // NOSONAR: a set of controls under one title is a group, as ARIA describes it; a <fieldset> would bring a border
      className={styles.confirm}
      role="group"
      aria-labelledby="delete-title"
    >
      <h4 id="delete-title">{t('settings.deleteTitle')}</h4>
      {step === 'asking' && (
        <>
          <p>{t('settings.deleteWhat')}</p>
          <p>{t('settings.deleteKept')}</p>
          <div className={styles.row}>
            <button
              type="button"
              className={app.button}
              onClick={() => void session.exportAll().then(download)}
            >
              {t('boards.exportAll')}
            </button>
            <button ref={safe} type="button" className={app.primary} onClick={() => setStep('idle')}>
              {t('settings.deleteKeep')}
            </button>
            <button type="button" className={app.danger} onClick={() => void erase()}>
              {t('settings.deleteConfirm')}
            </button>
          </div>
        </>
      )}
      {step === 'working' && (
        <p // NOSONAR: a message read out when it appears, in a paragraph's place; an <output> is inline
          role="status"
        >
          {t('settings.deleting')}
        </p>
      )}
      {step === 'partial' && (
        <>
          <p role="alert">
            {t('settings.deleteSome', { parts: left.map((part) => t(`settings.parts.${part}`)).join(', ') })}
          </p>
          <div className={styles.row}>
            <button type="button" className={app.primary} onClick={() => location.replace(location.pathname)}>
              {t('settings.reload')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
