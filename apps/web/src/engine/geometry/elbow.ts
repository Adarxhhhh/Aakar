/**
 * Right-angled routes for elbow arrows (section 4.5): A* over a coarse grid made only of the lines
 * that matter, keeping 12 px clear of the shapes at either end.
 */
import type { Element, Point } from '../elements/types.ts';
import { outlineExit } from './binding.ts';
import { boundsOf, type Box } from './bounds.ts';

export const ELBOW_PADDING = 12;
/** What a bend costs, as a length: routes prefer fewer corners to a slightly shorter way. */
const BEND = 50;

export type ElbowEnd = { at: Point } | { shape: Element; gap: number; shift?: number };

/** East, west, south, north. */
const WAYS: readonly Point[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const opposite = (way: number) => way ^ 1;

interface Port {
  /** Where the arrow itself ends. */
  end: Point;
  /** The first point clear of the shape. */
  stub: Point;
  /** The direction leaving the shape, or null for a loose end. */
  way: number | null;
}

const inflate = ({ x, y, width, height }: Box, by: number): Box => ({
  x: x - by,
  y: y - by,
  width: width + by * 2,
  height: height + by * 2,
});

const inside = (box: Box, [x, y]: Point): boolean =>
  x > box.x + 0.5 && x < box.x + box.width - 0.5 && y > box.y + 0.5 && y < box.y + box.height - 0.5;

function portsOf(end: ElbowEnd): Port[] {
  if ('at' in end) return [{ end: end.at, stub: end.at, way: null }];
  const { shape, gap, shift = 0 } = end;
  const box = boundsOf(shape);
  const clear = inflate(box, ELBOW_PADDING);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return WAYS.map(([dx, dy], way) => {
    // Arrows between one pair of shapes leave from points a little apart.
    const from: Point = dx ? [cx, cy + shift] : [cx + shift, cy];
    const exit = outlineExit(shape, from, [from[0] + dx * 1e6, from[1] + dy * 1e6], gap);
    const stub: Point = dx
      ? [dx > 0 ? clear.x + clear.width : clear.x, exit[1]]
      : [exit[0], dy > 0 ? clear.y + clear.height : clear.y];
    return { end: exit, stub, way };
  });
}

const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/** The lines worth travelling along on one axis, and which of them are halfway lines. */
function lines(stubs: number[], boxes: readonly (readonly [number, number])[]) {
  const middles: number[] = [];
  const [a, b] = boxes;
  if (a && b) {
    if (a[1] < b[0]) middles.push((a[1] + b[0]) / 2);
    else if (b[1] < a[0]) middles.push((b[1] + a[0]) / 2);
  }
  if (!middles.length) middles.push((Math.min(...stubs) + Math.max(...stubs)) / 2);
  return { all: unique([...stubs, ...boxes.flat(), ...middles]), middles: new Set(middles) };
}

interface Grid {
  xs: ReturnType<typeof lines>;
  ys: ReturnType<typeof lines>;
  obstacles: readonly Box[];
}

/** What is known of each state: a crossing of the grid, together with the way it was entered. */
interface Visits {
  cost: number[];
  from: number[];
  origin: (Port | undefined)[];
  done: boolean[];
  open: Set<number>;
}

interface Arrival {
  total: number;
  state: number;
  goal: Port;
}

const stateOf = ({ xs }: Grid, x: number, y: number, way: number) => (y * xs.all.length + x) * 4 + way;

function crossing({ xs }: Grid, state: number): [number, number] {
  const cell = Math.floor(state / 4);
  return [cell % xs.all.length, Math.floor(cell / xs.all.length)];
}

function pointOf(grid: Grid, state: number): Point {
  const [x, y] = crossing(grid, state);
  return [grid.xs.all[x]!, grid.ys.all[y]!];
}

const blocked = (grid: Grid, ...points: Point[]) =>
  grid.obstacles.some((box) => points.some((point) => inside(box, point)));

/** How far it is from the arrow's end to the point clear of its shape. */
const lead = ({ stub, end }: Port) => Math.hypot(stub[0] - end[0], stub[1] - end[1]);

function gridFor(ports: Port[], obstacles: readonly Box[]): Grid {
  const stubs = ports.map((port) => port.stub);
  const xs = lines(
    stubs.map((p) => p[0]),
    obstacles.map((o) => [o.x, o.x + o.width] as const),
  );
  const ys = lines(
    stubs.map((p) => p[1]),
    obstacles.map((o) => [o.y, o.y + o.height] as const),
  );
  return { xs, ys, obstacles };
}

function startingAt(grid: Grid, starts: Port[]): Visits {
  const size = grid.xs.all.length * grid.ys.all.length * 4;
  const visits: Visits = {
    cost: new Array<number>(size).fill(Infinity),
    from: new Array<number>(size).fill(-1),
    origin: new Array<Port | undefined>(size),
    done: new Array<boolean>(size).fill(false),
    open: new Set<number>(),
  };
  for (const port of starts) {
    if (blocked(grid, port.stub)) continue;
    const x = grid.xs.all.indexOf(port.stub[0]);
    const y = grid.ys.all.indexOf(port.stub[1]);
    for (const way of port.way === null ? [0, 1, 2, 3] : [port.way]) {
      const state = stateOf(grid, x, y, way);
      visits.cost[state] = lead(port);
      visits.origin[state] = port;
      visits.open.add(state);
    }
  }
  return visits;
}

function takeCheapest({ open, cost, done }: Visits): number {
  let state = -1;
  for (const candidate of open) if (state < 0 || cost[candidate]! < cost[state]!) state = candidate;
  open.delete(state);
  done[state] = true;
  return state;
}

/** The better of the best finish so far and any made from this state. */
function finish(
  grid: Grid,
  visits: Visits,
  state: number,
  goals: Port[],
  best: Arrival | null,
): Arrival | null {
  const way = state % 4;
  const [px, py] = pointOf(grid, state);
  for (const goal of goals) {
    // Arriving must head back into the shape, without doubling back on itself.
    if (goal.stub[0] !== px || goal.stub[1] !== py || goal.way === way) continue;
    const turn = goal.way !== null && way !== opposite(goal.way) ? BEND : 0;
    const total = visits.cost[state]! + lead(goal) + turn;
    if (!best || total < best.total) best = { total, state, goal };
  }
  return best;
}

/** Offers each neighbouring crossing the way there through this state. */
function spread(grid: Grid, visits: Visits, state: number): void {
  const way = state % 4;
  const [x, y] = crossing(grid, state);
  const [px, py] = pointOf(grid, state);
  for (let next = 0; next < 4; next++) {
    if (next === opposite(way)) continue;
    const nx = x + WAYS[next]![0];
    const ny = y + WAYS[next]![1];
    if (nx < 0 || ny < 0 || nx >= grid.xs.all.length || ny >= grid.ys.all.length) continue;
    const to: Point = [grid.xs.all[nx]!, grid.ys.all[ny]!];
    const middle: Point = [(px + to[0]) / 2, (py + to[1]) / 2];
    if (blocked(grid, to, middle)) continue;
    const length = Math.abs(to[0] - px) + Math.abs(to[1] - py);
    // Between two equal ways, the one halfway across looks balanced.
    const halfway = next < 2 ? grid.ys.middles.has(py) : grid.xs.middles.has(px);
    const total = visits.cost[state]! + length * (halfway ? 1 : 1.001) + (next === way ? 0 : BEND);
    const target = stateOf(grid, nx, ny, next);
    if (visits.done[target] || total >= visits.cost[target]!) continue;
    visits.cost[target] = total;
    visits.from[target] = state;
    visits.origin[target] = visits.origin[state];
    visits.open.add(target);
  }
}

function search(starts: Port[], goals: Port[], obstacles: readonly Box[]): Point[] | null {
  const grid = gridFor([...starts, ...goals], obstacles);
  const visits = startingAt(grid, starts);
  let best: Arrival | null = null;
  while (visits.open.size) {
    const state = takeCheapest(visits);
    if (best && visits.cost[state]! >= best.total) break;
    best = finish(grid, visits, state, goals, best);
    spread(grid, visits, state);
  }
  if (!best) return null;
  const path: Point[] = [best.goal.end];
  for (let state = best.state; state >= 0; state = visits.from[state]!) path.push(pointOf(grid, state));
  path.push(visits.origin[best.state]!.end);
  return path.reverse();
}

/** Drops repeated points and the middle of any straight run. */
export function simplify(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result.at(-1);
    if (last && Math.abs(last[0] - point[0]) < 0.01 && Math.abs(last[1] - point[1]) < 0.01) continue;
    const before = result.at(-2);
    const straight =
      before &&
      last &&
      ((Math.abs(before[0] - last[0]) < 0.01 && Math.abs(last[0] - point[0]) < 0.01) ||
        (Math.abs(before[1] - last[1]) < 0.01 && Math.abs(last[1] - point[1]) < 0.01));
    if (straight) result[result.length - 1] = point;
    else result.push(point);
  }
  return result.length > 1 ? result : [points[0]!, points.at(-1)!];
}

export function elbowRoute(start: ElbowEnd, end: ElbowEnd): Point[] {
  const starts = portsOf(start);
  const goals = portsOf(end);
  const obstacles = [start, end].flatMap((side) =>
    'shape' in side ? [inflate(boundsOf(side.shape), ELBOW_PADDING)] : [],
  );
  // Shapes that overlap leave no clear way, so the route simply goes between them.
  const path = search(starts, goals, obstacles) ?? search(starts, goals, []);
  return simplify(path ?? [starts[0]!.end, goals[0]!.end]);
}

/** A loop out of the top of a shape and back into its right side. */
export function elbowLoop(shape: Element, gap: number, out: number): Point[] {
  const box = boundsOf(shape);
  const x = box.x + box.width * 0.75;
  const y = box.y + box.height * 0.25;
  const top = outlineExit(shape, [x, box.y + box.height / 2], [x, box.y - 1e6], gap);
  const right = outlineExit(shape, [box.x + box.width / 2, y], [box.x + 1e6, y], gap);
  return [top, [x, box.y - out], [box.x + box.width + out, box.y - out], [box.x + box.width + out, y], right];
}

/** Whether a right-angled path runs through the body of any of these shapes. */
export function crossesShapes(points: readonly Point[], shapes: readonly Element[]): boolean {
  return shapes.some((shape) => {
    const box = boundsOf(shape);
    return points.slice(1).some((to, i) => {
      const [ax, ay] = points[i]!;
      const [bx, by] = to;
      return (
        Math.max(ax, bx) > box.x + 0.5 &&
        Math.min(ax, bx) < box.x + box.width - 0.5 &&
        Math.max(ay, by) > box.y + 0.5 &&
        Math.min(ay, by) < box.y + box.height - 0.5
      );
    });
  });
}
