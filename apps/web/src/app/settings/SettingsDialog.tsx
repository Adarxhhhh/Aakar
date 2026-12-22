/** Settings (section 13.9): General, Local model, Data, Shortcuts and About, with technical options under Advanced. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEPTHS, TONES } from '../../ai/prompt';
import { LEVELS, type Level } from '../../interview/frameworks';
import { APP_NAME } from '../../shared/appName';
import { APP_VERSION } from '../../shared/version';
import { logError } from '../../shared/logger';
import type { Session, SessionState } from '../../storage/session';
import app from '../App.module.css';
import { download } from '../download';
import { loadSettings, saveSettings } from '../feedback/preflight';
import { FolderPanel } from '../FolderPanel';
import { LocalModelCard } from '../localmodel/LocalModelCard';
import { THEME_CHOICES, type ThemeChoice } from '../theme';
import { DeleteAll } from './DeleteAll';
import { CREDITS } from './credits';
import { loadAdvanced, loadLevel, saveAdvanced, saveLevel } from './prefs';
import styles from './settings.module.css';
import { SHORTCUTS } from './shortcuts';

/** Space used, to two figures or so, in the unit that suits it. */
const sizeOf = (bytes: number) => {
  const [unit, amount] = bytes < 1024 ** 3 ? ['MB', bytes / 1024 ** 2] : ['GB', bytes / 1024 ** 3];
  return `${amount.toFixed(amount < 10 ? 1 : 0)} ${unit}`;
};

const mod = () => (/Mac|iP(hone|ad)/.test(navigator.userAgent) ? '⌘' : 'Ctrl');

interface Props {
  session: Session;
  state: SessionState;
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
  /** Starts the tour again. */
  onTour: () => void;
  /** Goes to the list of boards, where the result of an import is shown. */
  onBoards: () => void;
  onClose: () => void;
}

export function SettingsDialog({
  session,
  state,
  theme,
  onTheme,
  onTour,
  onBoards,
  onClose,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [level, setLevel] = useState(loadLevel);
  const [flight, setFlight] = useState(loadSettings);
  const [advanced, setAdvanced] = useState(loadAdvanced);

  useEffect(() => dialog.current?.showModal(), []);

  const change = (patch: Partial<typeof flight>) => {
    const next = { ...flight, ...patch };
    setFlight(next);
    saveSettings(next);
  };
  const run = (work: () => Promise<unknown>) => {
    void work().catch((error: unknown) => logError('settings action failed', error));
  };

  return (
    <dialog
      ref={dialog}
      className={`${app.dialog} ${styles.settings}`}
      aria-labelledby="settings-title"
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={styles.head}>
        <h2 id="settings-title">{t('settings.title')}</h2>
        <button type="button" className={app.button} onClick={() => dialog.current?.close()}>
          {t('settings.close')}
        </button>
      </div>

      <section aria-labelledby="settings-general" className={styles.section}>
        <h3 id="settings-general">{t('settings.general')}</h3>
        <div className={styles.grid}>
          <label>
            {t('settings.theme')}
            <select value={theme} onChange={(event) => onTheme(event.target.value as ThemeChoice)}>
              {THEME_CHOICES.map((one) => (
                <option key={one} value={one}>
                  {t(`theme.${one}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('settings.language')}
            <select value="en" aria-describedby="settings-language-note" onChange={() => undefined}>
              <option value="en">English</option>
            </select>
          </label>
          <label>
            {t('settings.level')}
            <select
              value={level}
              onChange={(event) => {
                const next = event.target.value as Level;
                setLevel(next);
                saveLevel(next);
              }}
            >
              {LEVELS.map((one) => (
                <option key={one} value={one}>
                  {t(`level.${one}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('preflight.tone')}
            <select
              value={flight.tone}
              onChange={(event) => change({ tone: event.target.value as typeof flight.tone })}
            >
              {TONES.map((one) => (
                <option key={one} value={one}>
                  {t(`preflight.tones.${one}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('preflight.depth')}
            <select
              value={flight.depth}
              onChange={(event) => change({ depth: event.target.value as typeof flight.depth })}
            >
              {DEPTHS.map((one) => (
                <option key={one} value={one}>
                  {t(`preflight.depths.${one}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p id="settings-language-note" className={styles.note}>
          {t('settings.languageNote')}
        </p>
        <p className={styles.note}>{t('settings.defaults')}</p>
      </section>

      <section aria-labelledby="settings-model" className={styles.section}>
        <h3 id="settings-model">{t('localModel.open')}</h3>
        <LocalModelCard onClose={() => dialog.current?.close()} />
      </section>

      <section aria-labelledby="settings-data" className={styles.section}>
        <h3 id="settings-data">{t('settings.data')}</h3>
        {state.usage && (
          <p>{t('boards.usage', { used: sizeOf(state.usage.used), quota: sizeOf(state.usage.quota) })}</p>
        )}
        <p className={styles.note}>{t('settings.dataNote')}</p>
        <div className={styles.row}>
          {state.storable && (
            <button
              type="button"
              className={app.button}
              onClick={() => run(async () => download(await session.exportAll()))}
            >
              {t('boards.exportAll')}
            </button>
          )}
          <button type="button" className={app.button} onClick={() => picker.current?.click()}>
            {t('boards.import')}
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
              if (!file) return;
              run(async () => {
                await session.importFile(file);
                dialog.current?.close();
                onBoards();
              });
            }}
          />
        </div>
        <DeleteAll session={session} />
      </section>

      <section aria-labelledby="settings-keys" className={styles.section}>
        <h3 id="settings-keys">{t('settings.shortcuts')}</h3>
        <dl className={styles.keys}>
          {SHORTCUTS.map(({ id, keys }) => (
            <div key={id}>
              <dt>{t(`settings.keys.${id}`)}</dt>
              <dd>
                <kbd>{keys.replaceAll('mod', mod())}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="settings-advanced" className={styles.section}>
        <h3 id="settings-advanced">{t('settings.advanced')}</h3>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={advanced}
            onChange={(event) => {
              setAdvanced(event.target.checked);
              saveAdvanced(event.target.checked);
            }}
          />
          {t('settings.showAdvanced')}
        </label>
        {advanced && (
          <>
            {state.storable && (
              <FolderPanel
                session={session}
                state={state}
                onOpen={(name) =>
                  run(async () => {
                    await session.openFromFolder(name);
                    dialog.current?.close();
                  })
                }
              />
            )}
            <p>
              <button
                type="button"
                className={app.button}
                onClick={() => {
                  dialog.current?.close();
                  onTour();
                }}
              >
                {t('settings.tourAgain')}
              </button>
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="settings-about" className={styles.section}>
        <h3 id="settings-about">{t('settings.about')}</h3>
        <p>{t('settings.version', { version: APP_VERSION })}</p>
        <p>{t('settings.licence', { name: APP_NAME })}</p>
        <p className={styles.note}>{t('settings.credits')}</p>
        <ul className={styles.credits} aria-label={t('settings.credits')}>
          {CREDITS.map(({ name, licence, use }) => (
            <li key={name}>
              <strong>{name}</strong> ({licence}): {use}
            </li>
          ))}
        </ul>
      </section>
    </dialog>
  );
}
