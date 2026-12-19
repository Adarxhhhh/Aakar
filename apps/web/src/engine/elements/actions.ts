/** Every user mutation is a named, serialisable action (architecture rule 3). */
import { generateNKeysBetween } from 'fractional-indexing';
import { boundsOf, centre, commonBounds, type Box } from '../geometry/bounds.ts';
import type { Binding } from '../geometry/binding.ts';
import { rotate } from '../geometry/math.ts';
import type { Environment } from './random.ts';
import type { Scene } from './scene.ts';
import { pathGeometry, worldPoints } from './settle.ts';
import { isLinear, type Element, type ElementOf, type ElementStyle, type Point } from './types.ts';

export type Action =
  | { type: 'addElements'; elements: readonly Element[] }
  | { type: 'deleteElements'; ids: readonly string[] }
  | { type: 'moveElements'; ids: readonly string[]; dx: number; dy: number }
  | { type: 'resizeElements'; boxes: readonly ElementBox[] }
  | { type: 'alignElements'; ids: readonly string[]; to: Alignment }
  | { type: 'distributeElements'; ids: readonly string[]; axis: 'horizontal' | 'vertical' }
  | { type: 'rotateElements'; ids: readonly string[]; angle: number; pivot?: Point }
  | { type: 'flipElements'; ids: readonly string[]; axis: 'horizontal' | 'vertical' }
  | { type: 'setStyle'; ids: readonly string[]; style: Partial<ElementStyle> }
  | { type: 'setLocked'; ids: readonly string[]; locked: boolean }
  | { type: 'reorderElements'; ids: readonly string[]; to: 'front' | 'back' | 'forward' | 'backward' }
  | { type: 'duplicateElements'; ids: readonly string[]; offset: Point }
  | { type: 'group'; ids: readonly string[]; groupId: string }
  | {
      type: 'editPath';
      id: string;
      /** In scene coordinates. */
      points: readonly Point[];
      startBinding?: Binding | null;
      endBinding?: Binding | null;
      /** For elbow arrows: these points were placed by hand and are to be kept. */
      adjusted?: boolean;
    }
  | { type: 'editText'; id: string; text: string }
  | { type: 'setTextStyle'; ids: readonly string[]; style: TextStyle }
  | { type: 'setArrowheads'; ids: readonly string[]; heads: Arrowheads }
  | { type: 'ungroup'; ids: readonly string[] }
  | { type: 'setArrowKind'; ids: readonly string[]; kind: ArrowKind }
  | { type: 'setLink'; ids: readonly string[]; link: string | null }
  | { type: 'renameFrame'; id: string; name: string }
  /** Elements from a clipboard, already checked. They get new ids and keep their links to each other. */
  | { type: 'pasteElements'; elements: readonly Element[]; offset: Point };

/** `points` and `angle` override what resizing would otherwise work out, for example after a flip. */
export type ElementBox = Box & {
  id: string;
  points?: readonly Point[];
  angle?: number;
  /** For text: take the new width and wrap to it, instead of scaling the letters. */
  rewrap?: boolean;
};
export type TextStyle = Partial<Pick<ElementOf<'text'>, 'fontSize' | 'fontFamily' | 'textAlign'>>;
export type Arrowheads = Partial<Pick<ElementOf<'arrow'>, 'startArrowhead' | 'endArrowhead'>>;
export type ArrowKind = 'sharp' | 'round' | 'elbow';
export type Alignment = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/** What an action wants to change. Nothing is applied until all of it has been checked. */
export interface Change {
  add: Element[];
  update: { id: string; patch: Record<string, unknown> }[];
}

const TURN = Math.PI * 2;
/** Ordering keys longer than this are renumbered. */
const MAX_KEY = 50;
const normaliseAngle = (angle: number) => ((angle % TURN) + TURN) % TURN;

export function plan(action: Action, scene: Scene, env: Environment): Change {
  const change: Change = { add: [], update: [] };
  const live = (ids: readonly string[]) => {
    const wanted = new Set(ids);
    return scene.all().filter((element) => wanted.has(element.id) && !element.isDeleted);
  };
  const unlocked = (ids: readonly string[]) => live(ids).filter((element) => !element.locked);
  const update = (element: Element, patch: Record<string, unknown>) =>
    change.update.push({ id: element.id, patch });
  const childrenOf = (frames: ReadonlySet<string>) =>
    frames.size
      ? scene.all().filter((element) => !element.isDeleted && frames.has(element.frameId ?? ''))
      : [];
  const framesAmong = (elements: Element[]) =>
    new Set(elements.filter((element) => element.type === 'frame').map((element) => element.id));
  /**
   * The elements plus what their frames carry. An arrow held by something staying behind is left to
   * follow by its binding.
   */
  const withChildren = (targets: Element[]): Element[] => {
    const ids = new Set(targets.map((element) => element.id));
    const inside = childrenOf(framesAmong(targets)).filter((element) => !ids.has(element.id));
    for (const element of inside) ids.add(element.id);
    return [
      ...targets,
      ...inside.filter(
        (element) =>
          element.type !== 'arrow' ||
          [element.startBinding, element.endBinding].every((end) => !end || ids.has(end.elementId)),
      ),
    ];
  };
  /** Children go along with a frame that an alignment moved. */
  const carryChildren = () => {
    for (const { id, patch } of [...change.update]) {
      const frame = scene.get(id);
      if (frame?.type !== 'frame') continue;
      const dx = typeof patch.x === 'number' ? patch.x - frame.x : 0;
      const dy = typeof patch.y === 'number' ? patch.y - frame.y : 0;
      if (!dx && !dy) continue;
      for (const child of childrenOf(new Set([id]))) update(child, { x: child.x + dx, y: child.y + dy });
    }
  };
  /** The elements plus the labels bound to them. */
  const withLabels = (elements: Element[]): Element[] => [
    ...elements,
    ...elements.flatMap((element) =>
      (element.boundElements ?? []).flatMap((bound) => {
        const other = bound.type === 'text' ? scene.get(bound.id) : undefined;
        return other && !other.isDeleted && !elements.includes(other) ? [other] : [];
      }),
    ),
  ];
  /** An arrow taken somewhere without any shape it is bound to lets go of them. */
  const release = (targets: Element[]): void => {
    const moving = new Set(targets.map((element) => element.id));
    for (const element of targets) {
      if (element.type !== 'arrow') continue;
      const ends = [element.startBinding, element.endBinding];
      if (ends.some((end) => end && moving.has(end.elementId))) continue;
      if (ends.some(Boolean)) update(element, { startBinding: null, endBinding: null });
    }
  };
  /** Aligning moves shapes; the arrows bound to them follow on their own. */
  const leading = (targets: Element[]): Element[] => {
    const ids = new Set(targets.map((element) => element.id));
    return targets.filter(
      (element) =>
        element.type !== 'arrow' ||
        ![element.startBinding, element.endBinding].some((end) => end && ids.has(end.elementId)),
    );
  };

  switch (action.type) {
    case 'addElements': {
      const keys = scene.keysOnTop(action.elements.length);
      change.add = action.elements.map((element, i) => ({ ...element, index: keys[i]! }));
      break;
    }
    case 'deleteElements': {
      const targets = unlocked(action.ids);
      // Deleting a frame leaves what was in it.
      const gone = new Set(targets.map((element) => element.id));
      for (const element of childrenOf(framesAmong(targets))) {
        if (!gone.has(element.id)) update(element, { frameId: null });
      }
      for (const element of targets) update(element, { isDeleted: true });
      break;
    }
    case 'moveElements': {
      const targets = withChildren(unlocked(action.ids));
      if (action.dx || action.dy) release(targets);
      for (const element of targets) {
        update(element, { x: element.x + action.dx, y: element.y + action.dy });
      }
      break;
    }
    case 'resizeElements':
      release(unlocked(action.boxes.map((box) => box.id)));
      for (const { id, x, y, width, height, points, angle, rewrap } of action.boxes) {
        const element = scene.get(id);
        if (!element || element.isDeleted || element.locked) continue;
        const sx = element.width ? width / element.width : 1;
        const sy = element.height ? height / element.height : 1;
        const patch: Record<string, unknown> = { x, y, width, height };
        if (isLinear(element)) patch.points = points ?? element.points.map(([px, py]) => [px * sx, py * sy]);
        if (angle !== undefined) patch.angle = normaliseAngle(angle);
        if (element.type === 'text' && rewrap) {
          // The height follows from the wrapping.
          delete patch.height;
          patch.autoResize = false;
        } else if (element.type === 'text') {
          patch.fontSize = Math.min(1000, Math.max(1, element.fontSize * Math.abs(sy)));
        }
        update(element, patch);
      }
      break;
    case 'alignElements': {
      const chosen = unlocked(action.ids);
      const frames = framesAmong(chosen);
      const targets = leading(chosen.filter((element) => !frames.has(element.frameId ?? '')));
      release(targets);
      const all = commonBounds(targets);
      for (const element of targets) {
        const box = boundsOf(element);
        const dx = {
          left: all.x - box.x,
          centre: all.x + all.width / 2 - (box.x + box.width / 2),
          right: all.x + all.width - (box.x + box.width),
        };
        const dy = {
          top: all.y - box.y,
          middle: all.y + all.height / 2 - (box.y + box.height / 2),
          bottom: all.y + all.height - (box.y + box.height),
        };
        const to = action.to;
        if (to === 'left' || to === 'centre' || to === 'right') update(element, { x: element.x + dx[to] });
        else update(element, { y: element.y + dy[to] });
      }
      carryChildren();
      break;
    }
    case 'distributeElements': {
      const chosen = unlocked(action.ids);
      const frames = framesAmong(chosen);
      const targets = leading(chosen.filter((element) => !frames.has(element.frameId ?? '')));
      release(targets);
      planDistribute(action.axis, targets, update);
      carryChildren();
      break;
    }
    case 'rotateElements': {
      // Frames stay upright.
      const targets = unlocked(action.ids).filter((element) => element.type !== 'frame');
      const pivot = action.pivot ?? centre(commonBounds(targets));
      if (action.angle) release(targets);
      for (const element of targets) {
        const [cx, cy] = rotate(centre(element), pivot, action.angle);
        update(element, {
          x: cx - element.width / 2,
          y: cy - element.height / 2,
          angle: normaliseAngle(element.angle + action.angle),
        });
      }
      break;
    }
    case 'flipElements': {
      const targets = withChildren(unlocked(action.ids));
      const [mx, my] = centre(commonBounds(targets));
      const horizontal = action.axis === 'horizontal';
      release(targets);
      for (const element of targets) {
        const [cx, cy] = centre(element);
        const patch: Record<string, unknown> = { angle: normaliseAngle(-element.angle) };
        if (element.type === 'image') {
          const [sx, sy] = element.scale;
          patch.scale = horizontal ? [-sx, sy] : [sx, -sy];
        }
        if (horizontal) patch.x = 2 * mx - cx - element.width / 2;
        else patch.y = 2 * my - cy - element.height / 2;
        if (isLinear(element)) {
          patch.points = element.points.map(([px, py]) =>
            horizontal ? [element.width - px, py] : [px, element.height - py],
          );
        }
        // A mirror image aims at the other side of the shape.
        if (element.type === 'arrow') {
          for (const end of ['startBinding', 'endBinding'] as const) {
            const binding = element[end];
            if (binding && targets.some((other) => other.id === binding.elementId)) {
              patch[end] = { ...binding, focus: -binding.focus };
            }
          }
        }
        update(element, patch);
      }
      break;
    }
    case 'setStyle': {
      const targets = unlocked(action.ids);
      for (const element of targets) update(element, { ...action.style });
      // A label takes its shape's colour and fade, and nothing else.
      const { strokeColor, opacity } = action.style;
      const shared = {
        ...(strokeColor === undefined ? {} : { strokeColor }),
        ...(opacity === undefined ? {} : { opacity }),
      };
      for (const label of withLabels(targets).slice(targets.length)) update(label, shared);
      break;
    }
    case 'setLocked':
      for (const element of withLabels(live(action.ids))) update(element, { locked: action.locked });
      break;
    case 'reorderElements':
      planReorder(action, scene, unlocked(action.ids), update);
      break;
    case 'duplicateElements': {
      const chosen = live(action.ids);
      const ids = new Set(chosen.map((element) => element.id));
      const inside = childrenOf(framesAmong(chosen)).filter((element) => !ids.has(element.id));
      const sources = [...new Set(withLabels([...chosen, ...inside]))].sort((a, b) =>
        a.index < b.index ? -1 : 1,
      );
      change.add = duplicate(sources, action.offset, scene, env);
      break;
    }
    case 'pasteElements': {
      const ids = new Set(action.elements.map((element) => element.id));
      const sources = action.elements.map((element) => ({
        ...element,
        // A frame that did not come along must not claim what is pasted.
        frameId: element.frameId && ids.has(element.frameId) ? element.frameId : null,
        isDeleted: false,
      }));
      change.add = duplicate(sources, action.offset, scene, env);
      break;
    }
    case 'setArrowKind':
      for (const element of unlocked(action.ids)) {
        if (element.type !== 'arrow') continue;
        const elbowed = action.kind === 'elbow';
        const patch: Record<string, unknown> = {
          elbowed,
          adjusted: false,
          roundness: action.kind === 'round' ? { type: 'proportional' } : null,
        };
        // Coming off right angles, the route is no longer wanted.
        if (element.elbowed && !elbowed) {
          const points = worldPoints(element);
          Object.assign(patch, pathGeometry([points[0]!, points.at(-1)!]));
        }
        update(element, patch);
      }
      break;
    case 'setLink':
      for (const element of unlocked(action.ids)) update(element, { link: action.link });
      break;
    case 'renameFrame': {
      const element = scene.get(action.id);
      if (element?.type !== 'frame' || element.isDeleted || element.locked) break;
      update(element, { name: action.name });
      break;
    }
    case 'group': {
      const targets = unlocked(action.ids);
      if (targets.length < 2) break;
      for (const element of targets) update(element, { groupIds: [...element.groupIds, action.groupId] });
      break;
    }
    case 'ungroup': {
      // Removes the outermost group of each target, from every member of that group.
      const outer = new Set(live(action.ids).map((element) => element.groupIds.at(-1)));
      for (const element of scene.all()) {
        const last = element.groupIds.at(-1);
        if (!element.isDeleted && last && outer.has(last)) {
          update(element, { groupIds: element.groupIds.slice(0, -1) });
        }
      }
      break;
    }
    case 'editPath': {
      const element = scene.get(action.id);
      if (!element || element.isDeleted || element.locked) break;
      if (element.type !== 'arrow' && element.type !== 'line') break;
      if (action.points.length < 2) break;
      const patch: Record<string, unknown> = pathGeometry(action.points);
      if (element.type === 'arrow') {
        if (action.startBinding !== undefined) patch.startBinding = action.startBinding;
        if (action.endBinding !== undefined) patch.endBinding = action.endBinding;
        if (action.adjusted !== undefined) patch.adjusted = action.adjusted;
      }
      update(element, patch);
      break;
    }
    case 'editText': {
      const element = scene.get(action.id);
      if (element?.type !== 'text' || element.isDeleted || element.locked) break;
      update(element, { originalText: action.text, text: action.text });
      break;
    }
    case 'setTextStyle':
      for (const element of withLabels(unlocked(action.ids))) {
        if (element.type === 'text') update(element, { ...action.style });
      }
      break;
    case 'setArrowheads':
      for (const element of unlocked(action.ids)) {
        if (element.type === 'arrow') update(element, { ...action.heads });
      }
      break;
  }
  return change;
}

/** Equal gaps between neighbours; the outermost two stay where they are. */
function planDistribute(
  axis: 'horizontal' | 'vertical',
  targets: Element[],
  update: (element: Element, patch: Record<string, unknown>) => void,
): void {
  if (targets.length < 3) return;
  const [start, size] = axis === 'horizontal' ? (['x', 'width'] as const) : (['y', 'height'] as const);
  const boxes = targets
    .map((element) => ({ element, box: boundsOf(element) }))
    .sort((a, b) => a.box[start] + a.box[size] / 2 - (b.box[start] + b.box[size] / 2));
  const first = boxes[0]!.box[start];
  const end = Math.max(...boxes.map(({ box }) => box[start] + box[size]));
  const gap = (end - first - boxes.reduce((sum, { box }) => sum + box[size], 0)) / (boxes.length - 1);
  let at = first;
  for (const { element, box } of boxes) {
    update(element, { [start]: element[start] + at - box[start] });
    at += box[size] + gap;
  }
}

function planReorder(
  action: Extract<Action, { type: 'reorderElements' }>,
  scene: Scene,
  targets: Element[],
  update: (element: Element, patch: Record<string, unknown>) => void,
): void {
  if (!targets.length) return;
  const moving = new Set(targets.map((element) => element.id));
  const rest = scene.all().filter((element) => !moving.has(element.id));
  const visible = rest.filter((element) => !element.isDeleted);
  // `slot` is the position in `rest` where the moved elements will sit.
  let slot: number;
  if (action.to === 'front') slot = rest.length;
  else if (action.to === 'back') slot = 0;
  else if (action.to === 'forward') {
    const top = targets.at(-1)!.index;
    const above = visible.find((element) => element.index > top);
    if (!above) return;
    slot = rest.indexOf(above) + 1;
  } else {
    const bottom = targets[0]!.index;
    const below = visible.findLast((element) => element.index < bottom);
    if (!below) return;
    slot = rest.indexOf(below);
  }
  const keys = generateNKeysBetween(rest[slot - 1]?.index ?? null, rest[slot]?.index ?? null, targets.length);
  if (keys.every((key) => key.length <= MAX_KEY)) {
    targets.forEach((element, i) => update(element, { index: keys[i] }));
    return;
  }
  // Repeated moves into one gap lengthen the keys, so hand out fresh ones in the new order.
  const order = [...rest.slice(0, slot), ...targets, ...rest.slice(slot)];
  const fresh = generateNKeysBetween(null, null, order.length);
  order.forEach((element, i) => update(element, { index: fresh[i] }));
}

/** Copies elements, keeping references among the copies and dropping references to anything else. */
function duplicate(sources: Element[], [dx, dy]: Point, scene: Scene, env: Environment): Element[] {
  const ids = new Map(sources.map((element) => [element.id, env.id()]));
  const groups = new Map<string, string>();
  const group = (old: string) => groups.get(old) ?? groups.set(old, env.id()).get(old)!;
  const keys = scene.keysOnTop(sources.length);

  return sources.map((source, i) => {
    const copy = {
      ...source,
      id: ids.get(source.id)!,
      x: source.x + dx,
      y: source.y + dy,
      index: keys[i]!,
      version: 1,
      versionNonce: env.randomInt(),
      updated: env.now(),
      locked: false,
      groupIds: source.groupIds.map(group),
      frameId: source.frameId && (ids.get(source.frameId) ?? source.frameId),
      boundElements:
        source.boundElements?.flatMap((bound) => {
          const id = ids.get(bound.id);
          return id ? [{ ...bound, id }] : [];
        }) ?? null,
    };
    if (copy.type === 'text' && copy.containerId) copy.containerId = ids.get(copy.containerId) ?? null;
    if (copy.type === 'arrow') {
      const rebind = (binding: typeof copy.startBinding) => {
        const elementId = binding && ids.get(binding.elementId);
        return binding && elementId ? { ...binding, elementId } : null;
      };
      copy.startBinding = rebind(copy.startBinding);
      copy.endBinding = rebind(copy.endBinding);
    }
    return copy;
  });
}
