import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import styles from './board.module.css';

/** Sets the link of the one selected element. Only web and mail addresses are taken. */
export function LinkDialog({
  editor,
  url,
  onClose,
}: Readonly<{ editor: Editor; url: string; onClose: () => void }>) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => field.current?.select(), []);
  useEffect(() => {
    const node = dialog.current!;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The board has its own use for Escape, which is not meant here.
      event.stopPropagation();
      onClose();
    };
    node.addEventListener('keydown', escape);
    return () => node.removeEventListener('keydown', escape);
  }, [onClose]);

  const save = (value: string) => {
    if (editor.setLink(value)) onClose();
    else setWrong(true);
  };

  return (
    <dialog ref={dialog} open className={`${styles.popup} ${styles.dialog}`} aria-label={t('link.label')}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(field.current!.value);
        }}
      >
        <input
          ref={field}
          className={styles.input}
          type="url"
          aria-label={t('link.field')}
          aria-invalid={wrong}
          placeholder="https://"
          defaultValue={url}
          autoFocus
        />
        {wrong && <p role="alert">{t('link.invalid')}</p>}
        <div className={styles.row}>
          <button type="submit" className={styles.small}>
            {t('link.save')}
          </button>
          {url && (
            <button type="button" className={styles.small} onClick={() => save('')}>
              {t('link.remove')}
            </button>
          )}
          <button type="button" className={styles.small} onClick={onClose}>
            {t('link.cancel')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
