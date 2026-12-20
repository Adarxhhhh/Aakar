/** Every user mutation is a named, serialisable action (architecture rule 3). */
import { generateNKeysBetween } from 'fractional-indexing';
import { boundsOf, centre, commonBounds, type Box } from '../geometry/bounds.ts';
import type { Binding } from '../geometry/binding.ts';
import { rotate } from '../geometry/math.ts';
import { componentMeta, edgeMeta, type ComponentMeta, type EdgeMeta, type Patched } from './meta.ts';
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
  /** What a component is made of. A null or empty value takes a field away. */
  | { type: 'setComponentMeta'; ids: readonly string[]; meta: Patched<Omit<ComponentMeta, 'kind'>> }
  /** What an arrow carries. Its mode decides whether it is drawn dashed. */
  | { type: 'setEdgeMeta'; ids: readonly string[]; meta: Patched<EdgeMeta> }
  /** Says which interview step elements belong to; null takes that away. */
  | { type: 'setStep'; ids: readonly string[]; stepId: string | null }
  /** Numbers every arrow in the order they were drawn. */
  | { type: 'numberFlows' }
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

type Patching = (element: Element, patch: Record<string, unknown>) => void;
type Of<T extends Action['type']> = Extract<Action, { type: T }>;

/** What planning an action works with: the board, and the change being written. */
class Planner {
  readonly change: Change = { add: [], update: [] };
  readonly scene: Scene;
  readonly env: Environment;

  constructor(scene: Scene, env: Environment) {
    this.scene = scene;
    this.env = env;
  }

  readonly update: Patching = (element, patch) => {
    this.change.update.push({ id: element.id, patch });
  };

  live(ids: readonly string[]): Element[] {
    const wanted = new Set(ids);
    return this.scene.all().filter((element) => wanted.has(element.id) && !element.isDeleted);
  }

  unlocked(ids: readonly string[]): Element[] {
    return this.live(ids).filter((element) => !element.locked);
  }

  childrenOf(frames: ReadonlySet<string>): Element[] {
    if (!frames.size) return [];
    return this.scene.all().filter((element) => !element.isDeleted && frames.has(element.frameId ?? ''));
  }

  /**
   * The elements plus what their frames carry. An arrow held by something staying behind is left to
   * follow by its binding.
   */
  withChildren(targets: Element[]): Element[] {
    const ids = new Set(targets.map((element) => element.id));
    const inside = this.childrenOf(framesAmong(targets)).filter((element) => !ids.has(element.id));
    for (const element of inside) ids.add(element.id);
    const comes = (element: Element) =>
      element.type !== 'arrow' ||
      [element.startBinding, element.endBinding].every((end) => !end || ids.has(end.elementId));
    return [...targets, ...inside.filter(comes)];
  }

  /** The elements plus the labels bound to them. */
  withLabels(elements: Element[]): Element[] {
    const labels = elements.flatMap((element) =>
      (element.boundElements ?? []).flatMap((bound) => {
        const other = bound.type === 'text' ? this.scene.get(bound.id) : undefined;
        return other && !other.isDeleted && !elements.includes(other) ? [other] : [];
      }),
    );
    return [...elements, ...labels];
  }

  /** An arrow taken somewhere without any shape it is bound to lets go of them. */
  release(targets: Element[]): void {
    const moving = new Set(targets.map((element) => element.id));
    for (const element of targets) {
      if (element.type !== 'arrow') continue;
      const ends = [element.startBinding, element.endBinding];
      if (ends.some((end) => end && moving.has(end.elementId))) continue;
      if (ends.some(Boolean)) this.update(element, { startBinding: null, endBinding: null });
    }
  }

  /** The element, if it is there to be changed. */
  editable(id: string): Element | undefined {
    const element = this.scene.get(id);
    return element && !element.isDeleted && !element.locked ? element : undefined;
  }
}

const framesAmong = (elements: Element[]) =>
  new Set(elements.filter((element) => element.type === 'frame').map((element) => element.id));

/** Aligning moves shapes; the arrows bound to them follow on their own. */
function leading(targets: Element[]): Element[] {
  const ids = new Set(targets.map((element) => element.id));
  return targets.filter(
    (element) =>
      element.type !== 'arrow' ||
      ![element.startBinding, element.endBinding].some((end) => end && ids.has(end.elementId)),
  );
}

/** Moves shapes to new places among themselves, taking along what is in any frame among them. */
function arrange(planner: Planner, ids: readonly string[], move: (targets: Element[]) => void): void {
  const chosen = planner.unlocked(ids);
  const frames = framesAmong(chosen);
  const targets = leading(chosen.filter((element) => !frames.has(element.frameId ?? '')));
  planner.release(targets);
  move(targets);
  carryChildren(planner);
}

/** Children go along with a frame that was moved. */
function carryChildren(planner: Planner): void {
  // A copy, since moving the children adds to the list.
  for (const { id, patch } of planner.change.update.slice()) {
    const frame = planner.scene.get(id);
    if (frame?.type !== 'frame') continue;
    const dx = typeof patch.x === 'number' ? patch.x - frame.x : 0;
    const dy = typeof patch.y === 'number' ? patch.y - frame.y : 0;
    if (!dx && !dy) continue;
    for (const child of planner.childrenOf(new Set([id]))) {
      planner.update(child, { x: child.x + dx, y: child.y + dy });
    }
  }
}

/** How far a box has to move to line up with all of them. */
function alignment(to: Alignment, box: Box, all: Box): { x: number } | { y: number } {
  switch (to) {
    case 'left':
      return { x: all.x - box.x };
    case 'centre':
      return { x: all.x + all.width / 2 - (box.x + box.width / 2) };
    case 'right':
      return { x: all.x + all.width - (box.x + box.width) };
    case 'top':
      return { y: all.y - box.y };
    case 'middle':
      return { y: all.y + all.height / 2 - (box.y + box.height / 2) };
    case 'bottom':
      return { y: all.y + all.height - (box.y + box.height) };
  }
}

function planAdd(planner: Planner, { elements }: Of<'addElements'>): void {
  const keys = planner.scene.keysOnTop(elements.length);
  planner.change.add = elements.map((element, i) => ({ ...element, index: keys[i]! }));
}

function planDelete(planner: Planner, { ids }: Of<'deleteElements'>): void {
  const targets = planner.unlocked(ids);
  // Deleting a frame leaves what was in it.
  const gone = new Set(targets.map((element) => element.id));
  for (const element of planner.childrenOf(framesAmong(targets))) {
    if (!gone.has(element.id)) planner.update(element, { frameId: null });
  }
  for (const element of targets) planner.update(element, { isDeleted: true });
}

function planMove(planner: Planner, { ids, dx, dy }: Of<'moveElements'>): void {
  const targets = planner.withChildren(planner.unlocked(ids));
  if (dx || dy) planner.release(targets);
  for (const element of targets) planner.update(element, { x: element.x + dx, y: element.y + dy });
}

function resized(element: Element, box: ElementBox): Record<string, unknown> {
  const { x, y, width, height, points, angle, rewrap } = box;
  const sx = element.width ? width / element.width : 1;
  const sy = element.height ? height / element.height : 1;
  const patch: Record<string, unknown> = { x, y, width, height };
  if (isLinear(element)) patch.points = points ?? element.points.map(([px, py]) => [px * sx, py * sy]);
  if (angle !== undefined) patch.angle = normaliseAngle(angle);
  if (element.type !== 'text') return patch;
  if (rewrap) {
    // The height follows from the wrapping.
    delete patch.height;
    patch.autoResize = false;
  } else {
    patch.fontSize = Math.min(1000, Math.max(1, element.fontSize * Math.abs(sy)));
  }
  return patch;
}

function planResize(planner: Planner, { boxes }: Of<'resizeElements'>): void {
  planner.release(planner.unlocked(boxes.map((box) => box.id)));
  for (const box of boxes) {
    const element = planner.editable(box.id);
    if (element) planner.update(element, resized(element, box));
  }
}

function planAlign(planner: Planner, { ids, to }: Of<'alignElements'>): void {
  arrange(planner, ids, (targets) => {
    const all = commonBounds(targets);
    for (const element of targets) {
      const by = alignment(to, boundsOf(element), all);
      planner.update(element, 'x' in by ? { x: element.x + by.x } : { y: element.y + by.y });
    }
  });
}

function planRotate(planner: Planner, action: Of<'rotateElements'>): void {
  // Frames stay upright.
  const targets = planner.unlocked(action.ids).filter((element) => element.type !== 'frame');
  const pivot = action.pivot ?? centre(commonBounds(targets));
  if (action.angle) planner.release(targets);
  for (const element of targets) {
    const [cx, cy] = rotate(centre(element), pivot, action.angle);
    planner.update(element, {
      x: cx - element.width / 2,
      y: cy - element.height / 2,
      angle: normaliseAngle(element.angle + action.angle),
    });
  }
}

/** One element's mirror image about the middle of what is being flipped. */
function flipped(element: Element, [mx, my]: Point, horizontal: boolean): Record<string, unknown> {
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
  return patch;
}

/** A mirror image aims at the other side of each shape that was flipped with it. */
function mirroredAim(element: Element, targets: Element[]): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (element.type !== 'arrow') return patch;
  for (const end of ['startBinding', 'endBinding'] as const) {
    const binding = element[end];
    if (binding && targets.some((other) => other.id === binding.elementId)) {
      patch[end] = { ...binding, focus: -binding.focus };
    }
  }
  return patch;
}

function planFlip(planner: Planner, { ids, axis }: Of<'flipElements'>): void {
  const targets = planner.withChildren(planner.unlocked(ids));
  const middle = centre(commonBounds(targets));
  planner.release(targets);
  for (const element of targets) {
    const patch = flipped(element, middle, axis === 'horizontal');
    planner.update(element, { ...patch, ...mirroredAim(element, targets) });
  }
}

/** An arrow says whether it waits for a reply by how its line is drawn, so the two stay agreed. */
function modeFor(element: Element, { strokeStyle }: Partial<ElementStyle>): Record<string, unknown> {
  const meta = edgeMeta(element);
  if (!meta || !strokeStyle || strokeStyle === 'dotted') return {};
  const mode = strokeStyle === 'dashed' ? 'async' : 'sync';
  return { customData: { ...element.customData, sd: { ...meta, mode } } };
}

/** The metadata with a patch laid over it, leaving out whatever the patch empties. */
function patched(meta: object, patch: object): Record<string, unknown> {
  const merged = Object.entries({ ...meta, ...patch });
  return Object.fromEntries(
    merged.filter(([, value]) => value !== null && value !== undefined && value !== ''),
  );
}

function planComponentMeta(planner: Planner, { ids, meta }: Of<'setComponentMeta'>): void {
  for (const element of planner.unlocked(ids)) {
    const current = componentMeta(element);
    if (!current) continue;
    // The kind is what the element is, and is not for patching.
    const sd = { ...patched(current, meta), kind: current.kind };
    planner.update(element, { customData: { ...element.customData, sd } });
  }
}

/** An arrow's metadata, or what its line already says about it. */
const edgeOf = (element: ElementOf<'arrow'>): EdgeMeta =>
  edgeMeta(element) ?? { mode: element.strokeStyle === 'dashed' ? 'async' : 'sync' };

function setEdge(planner: Planner, element: ElementOf<'arrow'>, patch: Patched<EdgeMeta>): void {
  const current = edgeOf(element);
  const sd = { ...patched(current, patch), mode: patch.mode ?? current.mode };
  const line = patch.mode ? { strokeStyle: patch.mode === 'async' ? 'dashed' : 'solid' } : {};
  planner.update(element, { customData: { ...element.customData, sd }, ...line });
}

function planEdgeMeta(planner: Planner, { ids, meta }: Of<'setEdgeMeta'>): void {
  for (const element of planner.unlocked(ids)) {
    if (element.type === 'arrow') setEdge(planner, element, meta);
  }
}

/** New arrows go on top, so from the bottom up is the order they were drawn in. */
function planNumberFlows(planner: Planner): void {
  const arrows = planner.scene
    .all()
    .flatMap((element) => (element.type === 'arrow' && !element.isDeleted && !element.locked ? element : []));
  arrows.forEach((arrow, i) => setEdge(planner, arrow, { seq: i + 1 }));
}

/** The element's data with a step named, or with none. */
export function withStep(element: Element, stepId: string | null): Element['customData'] {
  const rest = { ...element.customData };
  delete rest.stepId;
  const next = stepId === null ? rest : { ...rest, stepId };
  return Object.keys(next).length ? next : undefined;
}

function planStep(planner: Planner, { ids, stepId }: Of<'setStep'>): void {
  for (const element of planner.withLabels(planner.unlocked(ids))) {
    planner.update(element, { customData: withStep(element, stepId) });
  }
}

function planStyle(planner: Planner, { ids, style }: Of<'setStyle'>): void {
  const targets = planner.unlocked(ids);
  for (const element of targets) planner.update(element, { ...style, ...modeFor(element, style) });
  // A label takes its shape's colour and fade, and nothing else.
  const { strokeColor, opacity } = style;
  const shared = {
    ...(strokeColor === undefined ? {} : { strokeColor }),
    ...(opacity === undefined ? {} : { opacity }),
  };
  for (const label of planner.withLabels(targets).slice(targets.length)) planner.update(label, shared);
}

function planDuplicate(planner: Planner, { ids, offset }: Of<'duplicateElements'>): void {
  const chosen = planner.live(ids);
  const taken = new Set(chosen.map((element) => element.id));
  const inside = planner.childrenOf(framesAmong(chosen)).filter((element) => !taken.has(element.id));
  const sources = [...new Set(planner.withLabels([...chosen, ...inside]))].sort((a, b) =>
    a.index < b.index ? -1 : 1,
  );
  planner.change.add = duplicate(sources, offset, planner.scene, planner.env);
}

function planPaste(planner: Planner, { elements, offset }: Of<'pasteElements'>): void {
  const ids = new Set(elements.map((element) => element.id));
  const sources = elements.map((element) => ({
    ...element,
    // A frame that did not come along must not claim what is pasted.
    frameId: element.frameId && ids.has(element.frameId) ? element.frameId : null,
    isDeleted: false,
  }));
  planner.change.add = duplicate(sources, offset, planner.scene, planner.env);
}

function planArrowKind(planner: Planner, { ids, kind }: Of<'setArrowKind'>): void {
  const elbowed = kind === 'elbow';
  for (const element of planner.unlocked(ids)) {
    if (element.type !== 'arrow') continue;
    const patch: Record<string, unknown> = {
      elbowed,
      adjusted: false,
      roundness: kind === 'round' ? { type: 'proportional' } : null,
    };
    // Coming off right angles, the route is no longer wanted.
    if (element.elbowed && !elbowed) {
      const points = worldPoints(element);
      Object.assign(patch, pathGeometry([points[0]!, points.at(-1)!]));
    }
    planner.update(element, patch);
  }
}

function planGroup(planner: Planner, { ids, groupId }: Of<'group'>): void {
  const targets = planner.unlocked(ids);
  if (targets.length < 2) return;
  for (const element of targets) planner.update(element, { groupIds: [...element.groupIds, groupId] });
}

/** Removes the outermost group of each target, from every member of that group. */
function planUngroup(planner: Planner, { ids }: Of<'ungroup'>): void {
  const outer = new Set(planner.live(ids).map((element) => element.groupIds.at(-1)));
  for (const element of planner.scene.all()) {
    const last = element.groupIds.at(-1);
    if (!element.isDeleted && last && outer.has(last)) {
      planner.update(element, { groupIds: element.groupIds.slice(0, -1) });
    }
  }
}

function planPath(planner: Planner, action: Of<'editPath'>): void {
  const element = planner.editable(action.id);
  if (element?.type !== 'arrow' && element?.type !== 'line') return;
  if (action.points.length < 2) return;
  const patch: Record<string, unknown> = pathGeometry(action.points);
  if (element.type === 'arrow') {
    if (action.startBinding !== undefined) patch.startBinding = action.startBinding;
    if (action.endBinding !== undefined) patch.endBinding = action.endBinding;
    if (action.adjusted !== undefined) patch.adjusted = action.adjusted;
  }
  planner.update(element, patch);
}

const PLANS: { [T in Action['type']]: (planner: Planner, action: Of<T>) => void } = {
  addElements: planAdd,
  deleteElements: planDelete,
  moveElements: planMove,
  resizeElements: planResize,
  alignElements: planAlign,
  distributeElements: (planner, { ids, axis }) => {
    arrange(planner, ids, (targets) => planDistribute(axis, targets, planner.update));
  },
  rotateElements: planRotate,
  flipElements: planFlip,
  setStyle: planStyle,
  setLocked: (planner, { ids, locked }) => {
    for (const element of planner.withLabels(planner.live(ids))) planner.update(element, { locked });
  },
  reorderElements: (planner, action) => {
    planReorder(action, planner.scene, planner.unlocked(action.ids), planner.update);
  },
  duplicateElements: planDuplicate,
  pasteElements: planPaste,
  setArrowKind: planArrowKind,
  setLink: (planner, { ids, link }) => {
    for (const element of planner.unlocked(ids)) planner.update(element, { link });
  },
  renameFrame: (planner, { id, name }) => {
    const element = planner.editable(id);
    if (element?.type === 'frame') planner.update(element, { name });
  },
  setComponentMeta: planComponentMeta,
  setEdgeMeta: planEdgeMeta,
  numberFlows: planNumberFlows,
  setStep: planStep,
  group: planGroup,
  ungroup: planUngroup,
  editPath: planPath,
  editText: (planner, { id, text }) => {
    const element = planner.editable(id);
    if (element?.type === 'text') planner.update(element, { originalText: text, text });
  },
  setTextStyle: (planner, { ids, style }) => {
    for (const element of planner.withLabels(planner.unlocked(ids))) {
      if (element.type === 'text') planner.update(element, { ...style });
    }
  },
  setArrowheads: (planner, { ids, heads }) => {
    for (const element of planner.unlocked(ids)) {
      if (element.type === 'arrow') planner.update(element, { ...heads });
    }
  },
};

export function plan(action: Action, scene: Scene, env: Environment): Change {
  const planner = new Planner(scene, env);
  const handle = PLANS[action.type] as (planner: Planner, action: Action) => void;
  handle(planner, action);
  return planner.change;
}

/** Equal gaps between neighbours; the outermost two stay where they are. */
function planDistribute(axis: 'horizontal' | 'vertical', targets: Element[], update: Patching): void {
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
  update: Patching,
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
