/**
 * Dark mode shows the canvas through `invert(93%) hue-rotate(180deg)` (section 4.10), so stored
 * colours never change. A colour picked from the screen has to be taken back through that filter.
 */
const INVERT = 0.93;
/** The colour matrix of hue-rotate(180deg), which is its own inverse. */
const HUE = [
  [-0.574, 1.43, 0.144],
  [0.426, 0.43, 0.144],
  [0.426, 1.43, -0.856],
] as const;

export function fromDisplayed(hex: string): string {
  const shown = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const stored = HUE.map((row) => {
    const rotated = row[0] * shown[0]! + row[1] * shown[1]! + row[2] * shown[2]!;
    const value = (INVERT - rotated) / (2 * INVERT - 1);
    return Math.round(Math.min(1, Math.max(0, value)) * 255);
  });
  return `#${stored.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}
