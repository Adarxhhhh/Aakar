/** What the interview screens remember of themselves, and the clock they read. */
import { useEffect, useState } from 'react';

export type Tab = 'problem' | 'notes' | 'feedback';

export const PANEL_WIDTH = { least: 320, most: 560, usual: 380 } as const;

const KEY = 'aakar.panel';

interface Kept {
  open: boolean;
  tab: Tab;
  width: number;
}

const within = (width: number) => Math.min(PANEL_WIDTH.most, Math.max(PANEL_WIDTH.least, Math.round(width)));

/** A first visit on a screen with room to spare (the board keeps about a thousand pixels) starts with the panel open. */
const ROOMY = 1400;

/** Closed until asked for, so that the board has the room, unless the screen has plenty. After that, as it was left. */
function load(): Kept {
  const usual: Kept = { open: false, tab: 'notes', width: PANEL_WIDTH.usual };
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === null) return { ...usual, open: window.innerWidth >= ROOMY };
    const { open, tab, width } = JSON.parse(stored) as Partial<Kept>;
    return {
      open: open === true,
      tab: tab === 'problem' || tab === 'feedback' ? tab : 'notes',
      width: typeof width === 'number' && Number.isFinite(width) ? within(width) : usual.width,
    };
  } catch {
    return usual;
  }
}

export function usePanel() {
  const [kept, setKept] = useState(load);
  /** How many times a tab has been asked for by name, so that a view that follows the selection can give way to it. */
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // Not remembered; nothing else is affected.
    }
  }, [kept]);

  return {
    ...kept,
    asked,
    show: (tab: Tab) => {
      setAsked((now) => now + 1);
      setKept((now) => ({ ...now, open: true, tab }));
    },
    toggle: () => setKept((now) => ({ ...now, open: !now.open })),
    close: () => setKept((now) => ({ ...now, open: false })),
    resize: (width: number) => setKept((now) => ({ ...now, width: within(width) })),
  };
}

export type Panel = ReturnType<typeof usePanel>;

/** The time, looked at again each second while a clock is running. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    // Until the first tick the time shown is that of the last look, which counts nothing extra.
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  return now;
}
