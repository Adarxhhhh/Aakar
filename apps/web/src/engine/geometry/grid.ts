import type { Box } from './bounds.ts';

const CELL = 256;
/** A box covering more cells than this is kept in one list, so huge shapes cannot exhaust memory. */
const MAX_CELLS = 256;

/** Uniform grid index (section 4.10), so pointer moves stay fast on large boards. */
export class SpatialGrid {
  private readonly cells = new Map<string, Set<string>>();
  private readonly keys = new Map<string, string[]>();
  private readonly large = new Set<string>();

  set(id: string, box: Box): void {
    this.remove(id);
    const keys = cellKeys(box);
    if (!keys) {
      this.large.add(id);
      return;
    }
    this.keys.set(id, keys);
    for (const key of keys) {
      const cell = this.cells.get(key);
      if (cell) cell.add(id);
      else this.cells.set(key, new Set([id]));
    }
  }

  remove(id: string): void {
    this.large.delete(id);
    for (const key of this.keys.get(id) ?? []) {
      const cell = this.cells.get(key);
      cell?.delete(id);
      if (cell && !cell.size) this.cells.delete(key);
    }
    this.keys.delete(id);
  }

  /** Ids whose boxes may touch this one. A superset; the caller checks each exactly. */
  query(box: Box): Set<string> {
    const found = new Set(this.large);
    const keys = cellKeys(box);
    if (!keys) {
      for (const id of this.keys.keys()) found.add(id);
      return found;
    }
    for (const key of keys) for (const id of this.cells.get(key) ?? []) found.add(id);
    return found;
  }
}

/** Null when the box spans too many cells to list. */
function cellKeys({ x, y, width, height }: Box): string[] | null {
  const x1 = Math.floor(x / CELL);
  const y1 = Math.floor(y / CELL);
  const x2 = Math.floor((x + width) / CELL);
  const y2 = Math.floor((y + height) / CELL);
  const count = (x2 - x1 + 1) * (y2 - y1 + 1);
  if (Number.isNaN(count) || count > MAX_CELLS) return null;
  const keys: string[] = [];
  for (let cx = x1; cx <= x2; cx++) for (let cy = y1; cy <= y2; cy++) keys.push(`${cx},${cy}`);
  return keys;
}
