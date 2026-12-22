/**
 * The offer to export everything before the database is upgraded in a way that rewrites what is stored (section
 * 12.1). The session calls `ask` and waits; the page shows `UpgradeDialog` while a question is open and answers it.
 */
type Backup = () => Promise<{ name: string; blob: Blob }>;

interface Question {
  backup: Backup;
  answer: () => void;
}

let open: Question | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export const subscribeUpgrade = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const currentUpgrade = (): Question | null => open;

/** Resolves when the person has chosen, whether or not they made a copy. */
export function askBeforeUpgrade(backup: Backup): Promise<void> {
  return new Promise((resolve) => {
    open = {
      backup,
      answer: () => {
        open = null;
        tell();
        resolve();
      },
    };
    tell();
  });
}
