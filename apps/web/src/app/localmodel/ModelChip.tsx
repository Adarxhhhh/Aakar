/** The small chip in the top bar that shows the local model's download and state, and opens its window. */
import { useTranslation } from 'react-i18next';
import { percentOf } from './format';
import styles from './localmodel.module.css';
import { useLocalModel } from './useLocalModel';

export function ModelChip({ onOpen }: Readonly<{ onOpen: () => void }>) {
  const { t } = useTranslation();
  const { state } = useLocalModel();
  const { phase, fraction } = state;
  if (phase === 'none') return null;
  const words = t(`localModel.chip.${phase === 'downloading' ? 'downloading' : phase}`, {
    percent: percentOf(fraction),
  });
  return (
    <button
      type="button"
      className={styles.chip}
      data-phase={phase}
      aria-label={t('localModel.chip.label', { state: words })}
      onClick={onOpen}
    >
      {words}
    </button>
  );
}
