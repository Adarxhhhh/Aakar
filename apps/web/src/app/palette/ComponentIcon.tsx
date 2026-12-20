import { ICONS } from '../../palette/icons';
import styles from './palette.module.css';

export function ComponentIcon({ kind }: Readonly<{ kind: string }>) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[kind]} />
    </svg>
  );
}
