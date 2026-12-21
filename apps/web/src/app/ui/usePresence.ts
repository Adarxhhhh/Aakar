/**
 * Keeps something on the page while it moves away, so that closing is as smooth as opening. `mounted` says
 * whether to render it; `shown` is what to style it by, and goes true a frame after it is put on the page, so
 * that it has a closed state to move from.
 */
import { useEffect, useState } from 'react';

/** A little longer than the movement itself, so that nothing is taken away while it still moves. */
const LEAVE_MS = 320;

type Phase = 'closed' | 'opening' | 'open' | 'closing';

export function usePresence(show: boolean): { mounted: boolean; shown: boolean } {
  const [phase, setPhase] = useState<Phase>(show ? 'open' : 'closed');
  const [was, setWas] = useState(show);
  if (show !== was) {
    setWas(show);
    setPhase(show ? 'opening' : 'closing');
  }

  useEffect(() => {
    if (phase === 'opening') {
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setPhase('open'));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (phase === 'closing') {
      const wait = setTimeout(() => setPhase('closed'), LEAVE_MS);
      return () => clearTimeout(wait);
    }
  }, [phase]);

  return { mounted: phase !== 'closed', shown: phase === 'open' };
}
