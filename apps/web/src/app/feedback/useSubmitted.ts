/** The problems submitted at least once, looked at again when a review or a board changes. */
import { useEffect, useState } from 'react';
import { logError } from '../../shared/logger';
import type { Session, SessionState } from '../../storage/session';

export function useSubmitted(session: Session, state: SessionState): ReadonlySet<string> {
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const { reviewed, listed } = state;
  useEffect(() => {
    session.submitted().then(setDone, (error: unknown) => logError('submissions not read', error));
  }, [session, reviewed, listed]);
  return done;
}
