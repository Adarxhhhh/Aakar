/**
 * What pictures of a board a check engine is sent (section 8.3), and where each id is written on
 * them. Planning only; `render/snapshot.ts` draws them.
 */
import { boundsOf, isCurved, labelAnchor, worldPoints, type Box, type Element } from '../engine/index.ts';
import type { Framework } from '../interview/frameworks.ts';
import { exportBox } from '../render/area.ts';
import type { BuiltGraph } from './graph.ts';

/** The longest side of a picture, in pixels, unless asked for otherwise. */
export const MAX_EDGE = 1568;
const PADDING = 48;
/** A drawing longer than this, one side to the other, is shown in two halves. */
const MOST_STRETCH = 4;
const OVERLAP = 0.1;
/** A small drawing is enlarged no further than this. */
const MOST_SCALE = 2;
/** Picture pixels from an arrow's label to the middle of its id. */
const ABOVE_LABEL = 9;

/** An id written on a picture: a node's at its top right corner, an edge's at its middle. */
export interface Badge {
  text: string;
  x: number;
  y: number;
  at: 'corner' | 'middle';
}

export interface ImagePlan {
  id: string;
  label: string;
  stepIds: string[];
  /** The part of the board shown. */
  box: Box;
  scale: number;
  width: number;
  height: number;
  badges: Badge[];
}

interface Part {
  label: string;
  stepIds: string[];
  box: Box;
}

/** The whole drawing, in two overlapping halves if it is very long or very tall. */
function halves(box: Box, stepIds: string[]): Part[] {
  const wide = box.width >= box.height;
  const [long, short] = wide ? [box.width, box.height] : [box.height, box.width];
  if (long <= short * MOST_STRETCH) return [{ label: 'Whole board', stepIds, box }];
  // Two lengths that share a tenth of one of them cover the whole.
  const length = long / (2 - OVERLAP);
  const names = wide ? ['left', 'right'] : ['top', 'bottom'];
  return names.map((name, i) => {
    const shift = i * (long - length);
    const part = wide
      ? { ...box, x: box.x + shift, width: length }
      : { ...box, y: box.y + shift, height: length };
    return { label: `Whole board, ${name} half`, stepIds, box: part };
  });
}

/** The longest side of a close-up, in board units, where pictures are cut so as to be read. */
export const CLOSE_UP = 1600;
/** No board is cut into more close-ups than this, however large; they grow instead. */
const MOST_CLOSE_UPS = 12;

/**
 * A part cut into close-ups that overlap by a tenth, in rows and columns, if it is longer than `size`
 * either way. None if it fits in one.
 */
function closeUps(part: Part, size: number): Part[] {
  const { box } = part;
  if (Math.max(box.width, box.height) <= size) return [];
  // Close-ups grow, if need be, until there are few enough of them.
  const layout = (side: number) => {
    const gap = side * OVERLAP;
    const count = (length: number) => Math.max(1, Math.ceil((length - gap) / (side - gap)));
    return { gap, columns: count(box.width), rows: count(box.height) };
  };
  let side = size;
  while (layout(side).columns * layout(side).rows > MOST_CLOSE_UPS) side *= 1.15;
  const { gap, columns, rows } = layout(side);
  // This many pieces, each sharing a gap with the next, make up exactly the length.
  const piece = (length: number, count: number) => (length + (count - 1) * gap) / count;
  const [width, height] = [piece(box.width, columns), piece(box.height, rows)];
  const total = columns * rows;
  const parts: Part[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const number = row * columns + column + 1;
      const where = total > 1 && rows > 1 && columns > 1 ? ` (row ${row + 1}, column ${column + 1})` : '';
      parts.push({
        ...part,
        label: `${part.label}, part ${number} of ${total}${where}`,
        box: {
          x: box.x + column * (width - gap),
          y: box.y + row * (height - gap),
          width,
          height,
        },
      });
    }
  }
  return parts;
}

function badgesFor(
  elements: ReadonlyMap<string, Element>,
  labels: ReadonlyMap<string, Element>,
  { graph, ids }: BuiltGraph,
  box: Box,
  scale: number,
): Badge[] {
  const badge = (text: string, at: Badge['at'], x: number, y: number, lift = 0): Badge[] => {
    const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    return inside ? [{ text, at, x: (x - box.x) * scale, y: (y - box.y) * scale - lift }] : [];
  };
  const nodes = graph.nodes.flatMap(({ id }) => {
    const bounds = boundsOf(elements.get(ids[id]!)!);
    return badge(id, 'corner', bounds.x + bounds.width, bounds.y);
  });
  const edges = graph.edges.flatMap(({ id }) => {
    const arrow = elements.get(ids[id]!)!;
    if (arrow.type !== 'arrow') return [];
    const label = labels.get(arrow.id);
    if (label) return badge(id, 'middle', label.x + label.width / 2, label.y, ABOVE_LABEL);
    const [x, y] = labelAnchor(worldPoints(arrow), isCurved(arrow));
    return badge(id, 'middle', x, y);
  });
  return [...nodes, ...edges];
}

export function planImages(
  elements: readonly Element[],
  built: BuiltGraph,
  framework: Framework,
  maxEdge: number = MAX_EDGE,
  /** Where given, a board longer than this one way is also cut into close-ups, to be read. */
  closeUp?: number,
): ImagePlan[] {
  const live = elements.filter((element) => !element.isDeleted);
  if (!live.length) return [];
  const byId = new Map(live.map((element) => [element.id, element]));
  const labels = new Map(
    live.flatMap((element) =>
      element.type === 'text' && element.containerId ? [[element.containerId, element]] : [],
    ),
  );
  const { graph, ids } = built;
  const shown = new Set([...graph.nodes, ...graph.edges].map((item) => item.stepId));
  const stepIds = framework.steps.flatMap((step) => (shown.has(step.id) ? [step.id] : []));
  const dives = graph.zones.flatMap((zone) => {
    if (zone.kind !== 'deep_dive') return [];
    const frame = byId.get(ids[zone.id]!)!;
    return [
      {
        label: zone.name || 'Deep dive',
        stepIds: [framework.deepDiveStepId],
        box: exportBox([frame], PADDING),
      },
    ];
  });
  const wholes = closeUp ? [{ label: 'Whole board', stepIds, box: exportBox(live, PADDING) }] : [];
  // The overview of a board that is cut up shows its layout, and is too small to carry labels.
  const overviews = new Set<Part>();
  const parts = closeUp
    ? [...wholes, ...dives].flatMap((part) => {
        const pieces = closeUps(part, closeUp);
        if (pieces.length) overviews.add(part);
        return [part, ...pieces];
      })
    : [...halves(exportBox(live, PADDING), stepIds), ...dives];
  return parts.map((part, i) => {
    const { width, height } = part.box;
    const scale = Math.min(MOST_SCALE, maxEdge / Math.max(width, height));
    return {
      ...part,
      id: `img${i + 1}`,
      scale,
      width: Math.max(1, Math.floor(width * scale)),
      height: Math.max(1, Math.floor(height * scale)),
      badges: overviews.has(part) ? [] : badgesFor(byId, labels, built, part.box, scale),
    };
  });
}
