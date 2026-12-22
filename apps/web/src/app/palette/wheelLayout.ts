/**
 * The component wheel's measurements, worked out from the room the board gives it, so that the capsules never
 * overlap, about as many are shown on a small board as on a large one, and the half-disc behind them hugs what is
 * on it instead of being a circle with nothing in it.
 */

/** The capsule's height, and the space kept between two of them where they are nearest the middle. */
export const PILL_HEIGHT = 40;
export const PILL_GAP = 8;
/** The half of a capsule's width: it is 168px wide, drawn on the arc by its middle. */
export const PILL_HALF = 84;
/** The width of the search and the groups beside the arc, and of the gap between them and the capsules. */
const CONTROLS_WIDTH = 162;
const GAP = 14;
/** The height that the search and the groups take when they lie along the foot of a small board. */
export const STRIP_HEIGHT = 96;
/** The drawing tools float along the top of the board, and the wheel is kept below them. */
export const TOOLBAR = 64;
/** Where the tools sit in a rail down the side instead, the wheel keeps only this far from the top. */
export const RAIL_TOP = 16;
/** The disc reaches this far beyond the capsules' middle line, and above the highest capsule. */
const RIM = 104;
const BREATHING = 76;

export interface WheelLayout {
  /** Whether the search and groups lie along the foot rather than in the hollow of the curve. */
  compact: boolean;
  /** The arc's radius, in pixels. */
  r: number;
  /** Where the arc's middle is, down from the top of the board, below the drawing tools. */
  cy: number;
  /** Degrees between neighbours on the arc. */
  spacing: number;
  /** How far from the middle, in degrees, a capsule has faded away. */
  fade: number;
  /** The half-disc's reach to the right, and half its height. */
  discX: number;
  discY: number;
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const degrees = (radians: number) => (radians * 180) / Math.PI;

export function wheelLayout(width: number, height: number, top: number = TOOLBAR): WheelLayout {
  const compact = width < 700 || height < 600;
  const room = height - top - (compact ? STRIP_HEIGHT : 0);
  const widest = compact ? 300 : 340;
  // In the hollow of the curve the controls need the capsules to start to the right of them.
  const narrowest = compact ? 130 : CONTROLS_WIDTH + GAP + PILL_HALF;
  const r = Math.round(clamp(Math.min(room / 2 - 40, width - 200), narrowest, widest));
  const spacing = degrees((PILL_HEIGHT + PILL_GAP) / r);
  // About seven capsules are in view where there is room, and fewer where the arc would bend too far.
  const fade = Math.min(46, spacing * 3.6);
  const discY = Math.min(room / 2, r * Math.sin((fade * Math.PI) / 180) + PILL_HEIGHT / 2 + BREATHING);
  return {
    compact,
    r,
    cy: Math.round(top + room / 2),
    spacing,
    fade,
    discX: r + RIM,
    discY: Math.round(discY),
  };
}
