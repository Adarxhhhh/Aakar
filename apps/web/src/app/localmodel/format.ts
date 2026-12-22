/** Sizes and times as the local model's card says them. */
export function megabytes(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

/** The part of a download that is done, as a whole percent. */
export const percentOf = (fraction: number): number => Math.round(Math.min(1, Math.max(0, fraction)) * 100);

/** The time left, as whole minutes, or `under` for less than one. */
export function minutesLeft(seconds: number | null): number | 'under' | null {
  if (seconds === null) return null;
  return seconds < 60 ? 'under' : Math.round(seconds / 60);
}
