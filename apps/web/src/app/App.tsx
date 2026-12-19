import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Editor } from '../editor/editor';
import { browserEnvironment, Engine } from '../engine';
import { canvasMeasure } from '../render/fonts';
import { APP_NAME } from '../shared/appName';
import styles from './App.module.css';
import { Board } from './board/Board';
import { registerServiceWorker, type ApplyUpdate } from './serviceWorker';
import { applyTheme, loadTheme, nextTheme } from './theme';

function createEditor(): Editor {
  const editor = new Editor(new Engine(browserEnvironment, canvasMeasure()), browserEnvironment);
  // Only the benchmark build exposes the editor; `pnpm check:bundle` fails if a release does.
  if (import.meta.env.MODE === 'bench') Object.assign(window, { aakarBench: editor });
  return editor;
}

export function App() {
  const { t } = useTranslation();
  const [editor] = useState(createEditor);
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
      <Board editor={editor} />
    </div>
  );
}
