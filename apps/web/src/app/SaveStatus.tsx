import { useTranslation } from 'react-i18next';
import type { SessionState } from '../storage/session';

/** A quiet word on whether the board is safe (section 12.2). */
export function SaveStatus({ state }: Readonly<{ state: SessionState }>) {
  const { t } = useTranslation();
  const word = () => {
    if (!state.storable) return t('save.off');
    if (state.status === 'readonly') return t('save.readOnly');
    if (state.status !== 'ready') return '';
    if (state.failed) return t('save.retrying');
    if (state.savedAt === null) return t('save.local');
    const time = new Date(state.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return t('save.saved', { time });
  };
  return <span data-testid="save-status">{word()}</span>;
}
