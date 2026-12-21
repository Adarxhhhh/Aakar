/**
 * Keeps what it holds on the page while it slides out, so that a panel closing is as smooth as it opening.
 * Beside the board it grows from nothing to its width; on a narrow screen, where the panel is a sheet, it
 * slides up from the foot of the page (see `slide` in ui.module.css).
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import styles from './ui.module.css';

/** A little longer than the slide itself, so that nothing is taken away while it still moves. */
const SLIDE_MS = 320;

/** Not on the page; on it but still closed; opening; open; closing. */
type Phase = 'closed' | 'opening' | 'opened' | 'settled' | 'closing';

export function Slide({
  show,
  width,
  children,
}: Readonly<{ show: boolean; width: number; children: ReactNode }>) {
  // Already open when the page is, it is simply there.
  const [phase, setPhase] = useState<Phase>(show ? 'settled' : 'closed');
  const [was, setWas] = useState(show);
  if (show !== was) {
    setWas(show);
    setPhase(show ? 'opening' : 'closing');
  }

  useEffect(() => {
    if (phase === 'opening') {
      // Two frames on, so that the browser has drawn the closed state to move from.
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setPhase('opened'));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (phase === 'opened' || phase === 'closing') {
      const next = phase === 'opened' ? 'settled' : 'closed';
      const wait = setTimeout(() => setPhase(next), SLIDE_MS);
      return () => clearTimeout(wait);
    }
  }, [phase]);

  if (phase === 'closed') return null;
  return (
    <div
      className={styles.slide}
      data-shown={phase === 'opened' || phase === 'settled'}
      data-settled={phase === 'settled'}
      style={{ '--slide-width': `${width}px` } as CSSProperties}
    >
      {children}
    </div>
  );
}
