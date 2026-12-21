import { flushSync } from 'react-dom';

/**
 * Makes a change that swaps one screen for another, fading between the two where the browser can. Where it
 * cannot, or where the person asks for less movement, the change is simply made.
 */
export function crossfade(change: () => void): void {
  const start = document.startViewTransition?.bind(document);
  if (!start || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change();
    return;
  }
  start(() => flushSync(change));
}
