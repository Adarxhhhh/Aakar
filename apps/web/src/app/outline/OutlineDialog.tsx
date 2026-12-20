import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import type { OutlineItem } from '../../serialize/outline';
import app from '../App.module.css';
import styles from './outline.module.css';

export type Asked =
  | { type: 'rename'; key: string; name: string }
  | { type: 'connect'; key: string; name: string; targets: readonly OutlineItem[] };

export function OutlineDialog({
  asked,
  editor,
  onClose,
}: Readonly<{ asked: Asked; editor: Editor; onClose: () => void }>) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [words, setWords] = useState(asked.type === 'rename' ? asked.name : '');
  const [target, setTarget] = useState(asked.type === 'connect' ? asked.targets[0]!.key : '');
  const [mode, setMode] = useState<'sync' | 'async'>('sync');

  useEffect(() => dialog.current?.showModal(), []);

  const save = () => {
    if (asked.type === 'rename') editor.rename(asked.key, words);
    else editor.connect(asked.key, target, { label: words, mode });
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className={app.dialog}
      aria-labelledby="outline-dialog"
      onClose={onClose}
      // Keys pressed here are not meant for the tree or the board behind.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 id="outline-dialog">
        {asked.type === 'rename' ? t('outline.renameTitle') : t('outline.connectTitle', { name: asked.name })}
      </h2>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        {asked.type === 'connect' && (
          <label>
            {t('outline.target')}
            <select autoFocus value={target} onChange={(event) => setTarget(event.target.value)}>
              {asked.targets.map((one) => (
                <option key={one.key} value={one.key}>
                  {one.name || t('outline.unnamed')} ({one.ref})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t(asked.type === 'rename' ? 'outline.name' : 'outline.label')}
          <input
            autoFocus={asked.type === 'rename'}
            maxLength={200}
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
        </label>
        {asked.type === 'connect' && (
          <label>
            {t('outline.mode')}
            <select value={mode} onChange={(event) => setMode(event.target.value as 'sync' | 'async')}>
              <option value="sync">{t('outline.sync')}</option>
              <option value="async">{t('outline.async')}</option>
            </select>
          </label>
        )}
        <div className={app.actions}>
          <button type="submit" className={app.primary}>
            {t(asked.type === 'rename' ? 'outline.save' : 'outline.join')}
          </button>
          <button type="button" className={app.button} onClick={onClose}>
            {t('outline.cancel')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
