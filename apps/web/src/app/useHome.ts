import { useState } from 'react';
import { crossfade } from './ui/viewTransition';

const KEY = 'aakar.home';

const read = () => {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Whether the list of boards is on show, rather than a board. It is kept for this tab, so that a reload
 * comes back to the same screen; a new tab opens the board it was last on. Changing it fades.
 */
export function useHome(): [boolean, (home: boolean) => void] {
  const [home, setHome] = useState(read);
  const change = (next: boolean) => {
    try {
      if (next) sessionStorage.setItem(KEY, '1');
      else sessionStorage.removeItem(KEY);
    } catch {
      // Private browsing may refuse; the screen then just does not survive a reload.
    }
    crossfade(() => setHome(next));
  };
  return [home, change];
}
