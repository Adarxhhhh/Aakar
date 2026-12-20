/** The saved templates, read again whenever one is added or taken away. */
import { useCallback, useEffect, useState } from 'react';
import type { SavedTemplate } from '../../files/template';
import { logError } from '../../shared/logger';
import type { Session } from '../../storage/session';

export function useTemplates(session: Session, boardId: string | null) {
  const [templates, setTemplates] = useState<readonly SavedTemplate[]>([]);
  const refresh = useCallback(() => {
    session
      .templates()
      .then(setTemplates)
      .catch((error: unknown) => logError('templates not read', error));
  }, [session]);
  useEffect(refresh, [refresh, boardId]);
  return [templates, refresh] as const;
}
