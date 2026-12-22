/** The small chip in the top bar that shows the local model's download and state, and opens its window. */
import { useTranslation } from 'react-i18next';
import app from '../App.module.css';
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
  // On a narrow screen the chip keeps to one short line, and the button's name still says it all.
  const short = t(`localModel.chipShort.${phase}`, { percent: percentOf(fraction) });
  return (
    <button
      type="button"
      className={styles.chip}
      data-phase={phase}
      aria-label={t('localModel.chip.label', { state: words })}
      onClick={onOpen}
    >
      <span className={app.long}>{words}</span>
      <span className={app.short}>{short}</span>
    </button>
  );
}
