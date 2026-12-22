/** The keys Settings lists, read only. `mod` is Ctrl or Cmd; the page puts the right one on screen. */
export interface Shortcut {
  /** The sentence in the locale file under `settings.keys`. */
  id: string;
  keys: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { id: 'palette', keys: 'mod+K' },
  { id: 'submit', keys: 'mod+Shift+Enter' },
  { id: 'step', keys: 'Alt+1 … Alt+6' },
  { id: 'wheel', keys: 'mod+B or /' },
  { id: 'dock', keys: 'mod+\\' },
  { id: 'undo', keys: 'mod+Z, mod+Shift+Z' },
  { id: 'fit', keys: 'Shift+1' },
  { id: 'tools', keys: 'R, D, O, A, L, P, T, F, E, K, 9' },
  { id: 'group', keys: 'mod+G' },
  { id: 'theme', keys: 'Shift+Alt+D' },
  { id: 'help', keys: '?' },
];
