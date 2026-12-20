/** Where a new thing goes when no place was given for it: somewhere near, and on nothing else. */
import type { Box, Point } from '../engine/index.ts';

/** Room left between a new thing and its neighbours. */
export const CLEARANCE = 40;
/** How many steps to look, each way, before giving up on being near. */
const REACH = 24;
/** With a direction, how many steps to the side are as good as one step further on. */
const ASIDE = 3;

const touches = (a: Box, b: Box) => {
  const room = CLEARANCE / 2;
  return (
    a.x < b.x + b.width + room &&
    b.x < a.x + a.width + room &&
    a.y < b.y + b.height + room &&
    b.y < a.y + a.height + room
  );
};

const inside = (outer: Box, box: Box) =>
  box.x >= outer.x &&
  box.y >= outer.y &&
  box.x + box.width <= outer.x + outer.width &&
  box.y + box.height <= outer.y + outer.height;

/**
 * The wanted box, moved in whole steps until it touches nothing: the nearest spot that is in view, or
 * the nearest at all. Below comes before above, and right before left. With `onward`, a direction,
 * spots behind are left out and spots to either side come before spots further on.
 */
export function freeSpot(wanted: Box, taken: readonly Box[], view: Box, onward?: Point): Box {
  const stepX = wanted.width + CLEARANCE;
  const stepY = wanted.height + CLEARANCE;
  const found: { box: Box; rank: number[] }[] = [];
  for (let i = -REACH; i <= REACH; i++) {
    for (let j = -REACH; j <= REACH; j++) {
      const along = onward ? i * onward[0] + j * onward[1] : 0;
      if (along < 0) continue;
      const box = { ...wanted, x: wanted.x + i * stepX, y: wanted.y + j * stepY };
      const detour = onward ? Math.abs(i * onward[1]) + Math.abs(j * onward[0]) + ASIDE * along : 0;
      const far = Math.hypot(i * stepX, j * stepY);
      const rank = [inside(view, box) ? 0 : 1, detour, far, j < 0 ? 1 : 0, i < 0 ? 1 : 0];
      found.push({ box, rank });
    }
  }
  found.sort((a, b) => {
    const at = a.rank.findIndex((value, i) => value !== b.rank[i]);
    return at < 0 ? 0 : a.rank[at]! - b.rank[at]!;
  });
  const free = found.find(({ box }) => !taken.some((other) => touches(box, other)));
  if (free) return free.box;
  // Full for a long way round: under everything.
  const bottom = taken.reduce((low, box) => Math.max(low, box.y + box.height), wanted.y);
  return { ...wanted, y: bottom + CLEARANCE };
}
