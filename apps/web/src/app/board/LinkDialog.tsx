import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '../../editor/editor';
import styles from './board.module.css';

/** Sets the link of the one selected element. Only web and mail addresses are taken. */
export function LinkDialog({ editor, url, onClose }: { editor: Editor; url: string; onClose: () => void }) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState(false);
  useEffect(() => field.current?.select(), []);

  const save = (value: string) => {
    if (editor.setLink(value)) onClose();
    else setWrong(true);
  };

  return (
    <form
      className={`${styles.popup} ${styles.dialog}`}
      role="dialog"
      aria-label={t('link.label')}
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save(field.current!.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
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
  );
}
