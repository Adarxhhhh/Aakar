import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { APP_NAME } from '../shared/appName';
import styles from './App.module.css';
import { registerServiceWorker, type ApplyUpdate } from './serviceWorker';
import { applyTheme, loadTheme, nextTheme } from './theme';

export function App() {
  const { t } = useTranslation();
  const [theme, setTheme] = useState(loadTheme);
  const [update, setUpdate] = useState<ApplyUpdate | null>(null);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    void registerServiceWorker((apply) => setUpdate(() => apply));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.shiftKey && event.altKey && event.code === 'KeyD') {
        event.preventDefault();
        setTheme(nextTheme);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <h1 className={styles.name}>{APP_NAME}</h1>
        <button type="button" className={styles.button} onClick={() => setTheme(nextTheme)}>
          {t('theme.label', { choice: t(`theme.${theme}`) })}
        </button>
      </header>
      {update && (
        <div className={styles.banner} role="status">
          <span>{t('update.ready')}</span>
          <button type="button" className={styles.button} onClick={update}>
            {t('update.reload')}
          </button>
        </div>
      )}
      <main className={styles.board} aria-label={t('board.label')}>
        <p>{t('board.empty')}</p>
        <p className={styles.muted}>{t('board.soon')}</p>
      </main>
    </div>
  );
}
