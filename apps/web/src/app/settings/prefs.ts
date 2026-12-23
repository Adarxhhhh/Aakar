/** Small preferences that Settings holds. Words only: nothing here is a secret or comes from a board. */
import { LEVELS, type Level } from '../../interview/frameworks';

const LEVEL = 'aakar.level';
const ADVANCED = 'aakar.advanced';

export function loadLevel(): Level {
  try {
    const kept = localStorage.getItem(LEVEL);
    return LEVELS.find((level) => level === kept) ?? 'senior';
  } catch {
    return 'senior';
  }
}

export function saveLevel(level: Level): void {
  // Only a name that is on the list is kept, whatever the caller passes.
  const known = LEVELS.find((item) => item === level);
  if (!known) return;
  try {
    localStorage.setItem(LEVEL, known);
  } catch {
    // Not remembered; the next board starts at the usual level.
  }
}

/** Whether the technical options are shown. It starts closed and remembers the last choice. */
export function loadAdvanced(): boolean {
  try {
    return localStorage.getItem(ADVANCED) === 'on';
  } catch {
    return false;
  }
}

export function saveAdvanced(on: boolean): void {
  try {
    localStorage.setItem(ADVANCED, on ? 'on' : 'off');
  } catch {
    // Not remembered; the options start closed again.
  }
}
