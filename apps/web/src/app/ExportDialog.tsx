/** The board as a picture or a file, with the choices section 12.5 lists. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../editor/editor';
import { logError } from '../shared/logger';
import type { Session } from '../storage/session';
import styles from './App.module.css';
import { download } from './download';
import { copyPicture, PLAIN, savePicture, type PictureChoice } from './share';

export function ExportDialog({
  editor,
  session,
  onClose,
}: Readonly<{ editor: Editor; session: Session; onClose: () => void }>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection] = useState(() => [...editor.engine.selection]);
  const [choice, setChoice] = useState<PictureChoice>(PLAIN);
  const [selected, setSelected] = useState(selection.length > 0);
  const [working, setWorking] = useState(false);
  const change = (patch: Partial<PictureChoice>) => setChoice((now) => ({ ...now, ...patch }));

  useEffect(() => dialog.current?.showModal(), []);

  const run = (work: () => Promise<string | null>) => {
    setWorking(true);
    void work()
      .then((key) => key && session.notify({ key }))
      .catch((error: unknown) => {
        logError('export failed', error);
        session.notify({ key: 'export.failed' });
      })
      .finally(onClose);
  };
  const drawing = () => session.drawing(selected ? selection : null);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="export-title"
      onClose={onClose}
      // Keys pressed here are not meant for the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 id="export-title">{t('export.title')}</h2>
      <fieldset className={styles.fields}>
        <legend>{t('export.picture')}</legend>
        <label className={styles.field}>
          {t('export.format')}
          <select
            value={choice.format}
            onChange={(event) => change({ format: event.target.value as PictureChoice['format'] })}
          >
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
          </select>
        </label>
        {choice.format === 'png' && (
          <label className={styles.field}>
            {t('export.scale')}
            <select value={choice.scale} onChange={(event) => change({ scale: Number(event.target.value) })}>
              {[1, 2, 3].map((scale) => (
                <option key={scale} value={scale}>
                  {scale}×
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={choice.background}
            onChange={(event) => change({ background: event.target.checked })}
          />
          {t('export.background')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={choice.dark}
            onChange={(event) => change({ dark: event.target.checked })}
          />
          {t('export.dark')}
        </label>
        {selection.length > 0 && (
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={selected}
              onChange={(event) => setSelected(event.target.checked)}
            />
            {t('export.selection')}
          </label>
        )}
        {choice.format === 'png' && <p className={styles.hint}>{t('export.reopens')}</p>}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={working}
            onClick={() =>
              run(async () => {
                const { scale } = await savePicture(drawing(), choice);
                return choice.format === 'png' && scale < choice.scale ? 'export.smaller' : null;
              })
            }
          >
            {t('export.save')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={working}
            onClick={() => run(async () => `export.${await copyPicture(drawing(), choice)}`)}
          >
            {t('export.copy')}
          </button>
        </div>
      </fieldset>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          disabled={working}
          onClick={() =>
            run(async () => {
              download(await session.exportBoard());
              return null;
            })
          }
        >
          {t('boards.export')}
        </button>
        <button type="button" className={`${styles.button} ${styles.last}`} onClick={onClose}>
          {t('export.close')}
        </button>
      </div>
    </dialog>
  );
}
