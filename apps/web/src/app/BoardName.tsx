/** The open board's name, edited in place. */
import { useTranslation } from 'react-i18next';
import { logError } from '../shared/logger';
import type { Session, SessionState } from '../storage/session';
import styles from './App.module.css';

export function BoardName({ session, state }: Readonly<{ session: Session; state: SessionState }>) {
  const { t } = useTranslation();
  return (
    <input
      // A new key shows a new name, however it came about.
      key={`${state.boardId}:${state.title}`}
      className={styles.title}
      aria-label={t('boards.name')}
      defaultValue={state.title}
      maxLength={200}
      readOnly={state.status !== 'ready'}
      onBlur={(event) => {
        const name = event.target.value.trim();
        if (!name) event.target.value = state.title;
        else void session.rename(name).catch((error: unknown) => logError('rename failed', error));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.currentTarget.value = state.title;
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
      }}
    />
  );
}
