/** Whether the first-run tour has been offered. One word in `localStorage`; nothing about any board. */
const KEY = 'aakar.tour';

export const loadTourDone = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    // Where nothing can be kept, an offer on every visit would nag, so there is none.
    return true;
  }
};

export function saveTourDone(how: 'done' | 'skipped'): void {
  try {
    localStorage.setItem(KEY, how);
  } catch {
    // Not remembered.
  }
}

/** The five stops of the tour, in order (section 13.9). `show` is what the button of that stop opens, if anything. */
export const TOUR_STOPS = [
  { id: 'card', show: 'problem' },
  { id: 'palette', show: 'palette' },
  { id: 'drawing', show: null },
  { id: 'steps', show: null },
  { id: 'submit', show: 'feedback' },
] as const;

export type TourShow = Exclude<(typeof TOUR_STOPS)[number]['show'], null>;
