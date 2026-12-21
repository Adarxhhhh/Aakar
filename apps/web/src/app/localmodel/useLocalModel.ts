import { useEffect, useSyncExternalStore } from 'react';
import { localModel } from '../../localai/browser';
import type { LocalState } from '../../localai/manager';

/** The local model's state, shared by every screen, and the one manager that changes it. */
export function useLocalModel(): { state: LocalState; manager: typeof localModel } {
  const state = useSyncExternalStore(localModel.subscribe, localModel.snapshot);
  useEffect(() => void localModel.init(), []);
  return { state, manager: localModel };
}

/** Whether a model is set up, so that written feedback can be asked for. */
export const isReady = (state: LocalState): boolean => state.phase === 'ready' || state.phase === 'waking';
