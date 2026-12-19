/**
 * Turns pointer and key input into engine actions, and holds what is only about this view: the tool,
 * the viewport and the gesture in progress. No React and no DOM, so every gesture is testable.
 */
import {
  arrowheadSchema,
  boundsOf,
  boxesOverlap,
  colourSchema,
  commonBounds,
  createElement,
  DEFAULT_STYLE,
  Engine,
  insideShape,
  isBindable,
  isCurved,
  isLinear,
  LIMITS,
  locate,
  snapBox,
  snapToGrid,
  worldPoints,
  type Action,
  type Alignment,
  type Arrowheads,
  type Box,
  type Element,
  type ElementStyle,
  type ElementOf,
  type Environment,
  type Guide,
  type Point,
  type TextStyle,
} from '../engine/index.ts';
import { logError } from '../shared/logger.ts';
import { fitBox, panBy, toScene, visibleBox, zoomAt, type Viewport } from '../render/viewport.ts';
import { bindEnd, bindPath, hitPointHandle, isLoop, pointHandles, type PointHandle } from './arrows.ts';
import {
  direction,
  frameOf,
  hitHandle,
  mustKeepAspect,
  resizeBox,
  resizeElementsTo,
  type Frame,
  handlesOf,
  unpadded,
  type Handle,
} from './handles.ts';
import { textBox, type TextBox } from './textBox.ts';
import { defaultStyles, isDrawTool, TOOLS, type DrawTool, type Tool } from './tools.ts';

export interface PointerInput {
  /** Position in CSS pixels from the canvas's top-left corner. */
  x: number;
  y: number;
  shift: boolean;
  alt: boolean;
  /** Ctrl or Cmd. */
  mod: boolean;
  button: number;
  pressure?: number;
  pen?: boolean;
}

export interface KeyInput {
  key: string;
  code: string;
  shift: boolean;
  alt: boolean;
  mod: boolean;
}

export type StylePatch = Partial<Omit<ElementStyle, 'roundness'>> &
  TextStyle &
  Arrowheads & {
    edges?: 'sharp' | 'round';
    /** Whether arrows run straight between their points or curve through them. */
    curve?: 'sharp' | 'round';
  };

/** A value is missing when the selected elements do not agree on it. */
export interface PanelState {
  style: StylePatch;
  /** Which sets of controls apply. */
  outline: boolean;
  fill: boolean;
  edges: boolean;
  text: boolean;
  arrow: boolean;
  selected: number;
  locked: boolean;
}

export interface UiState {
  tool: Tool;
  keepTool: boolean;
  grid: boolean;
  snap: boolean;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  count: number;
  selected: number;
  offscreen: boolean;
  drawing: boolean;
  panel: PanelState | null;
}

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'shape'; type: 'rectangle' | 'diamond' | 'ellipse'; origin: Point; statics: Box[] }
  | { kind: 'line'; type: 'line' | 'arrow'; origin: Point; from: Point; dragged: boolean }
  | { kind: 'text'; origin: Point; from: Point; dragged: boolean }
  | {
      kind: 'point';
      arrow: ElementOf<'arrow'>;
      handle: PointHandle;
      from: Point;
      started: boolean;
    }
  | { kind: 'ink'; points: Point[]; pressures: number[]; pen: boolean }
  | {
      kind: 'move';
      origin: Point;
      from: Point;
      started: boolean;
      duplicate: boolean;
      /** What a click without a drag selects instead. */
      click: readonly string[] | null;
      ids: readonly string[];
      box: Box;
      applied: Point;
      statics: Box[];
    }
  | { kind: 'resize'; handle: Handle; originals: Element[]; frame: Frame; statics: Box[] }
  | { kind: 'rotate'; ids: string[]; pivot: Point; start: number; base: number; applied: number }
  | { kind: 'marquee'; origin: Point; base: readonly string[] };

const DRAG = 3;
const CLOSE_PATH = 8;
const ANGLE_STEP = Math.PI / 12;
const LIMIT = 5e6;
const MAX_POINTS = 10_000;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value: number) => Math.min(LIMIT, Math.max(-LIMIT, value));

/** Rounds the direction from `origin` to the nearest 15 degrees, keeping the length. */
function snapAngle(origin: Point, point: Point): Point {
  const length = distance(origin, point);
  const angle = Math.round(Math.atan2(point[1] - origin[1], point[0] - origin[0]) / ANGLE_STEP) * ANGLE_STEP;
  return [origin[0] + Math.cos(angle) * length, origin[1] + Math.sin(angle) * length];
}

/** Line and pencil points are stored from the element's top-left corner (decision D13). */
function fromPoints(points: readonly Point[]) {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const x = xs.reduce((a, b) => Math.min(a, b));
  const y = ys.reduce((a, b) => Math.min(a, b));
  return {
    x,
    y,
    width: xs.reduce((a, b) => Math.max(a, b)) - x,
    height: ys.reduce((a, b) => Math.max(a, b)) - y,
    points: points.map(([px, py]): [number, number] => [px - x, py - y]),
  };
}

export class Editor {
  viewport: Viewport = { scrollX: 0, scrollY: 0, zoom: 1 };
  width = 0;
  height = 0;
  tool: Tool = 'select';
  keepTool = false;
  grid = false;
  snap = true;
  private reducedMotion = false;
  styles = defaultStyles();
  draft: Element | null = null;
  marquee: Box | null = null;
  guides: readonly Guide[] = [];
  hover: string | null = null;
  /** Shapes the arrow end being placed would take hold of. */
  binding: readonly Element[] = [];
  /** The arrowheads and text settings the next arrow and text get. */
  private heads: Required<Arrowheads> = { startArrowhead: null, endArrowhead: 'arrow' };
  private textStyle: Required<TextStyle> = { fontSize: 20, fontFamily: 1, textAlign: 'left' };
  private editing: { id: string; created: boolean; replace: boolean } | null = null;

  private gesture: Gesture | null = null;
  /** The corners of a line or arrow being placed click by click. */
  private path: Point[] | null = null;
  /** Ctrl or Cmd was held as the path began, so its start stays unbound. */
  private freeStart = false;
  private styling = false;
  private space = false;
  private pointerCursor = 'default';
  private animation: { from: Viewport; to: Viewport; start: number | null } | null = null;
  private listeners = new Set<(sceneChanged: boolean) => void>();
  private state: UiState;

  constructor(
    readonly engine: Engine,
    private readonly env: Environment,
  ) {
    this.state = this.readState();
    engine.subscribe(({ changed }) => this.emit(changed.size > 0));
  }

  subscribe = (listener: (sceneChanged: boolean) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The same object until something in it changes, as React's external stores require. */
  ui = (): UiState => this.state;

  get busy(): boolean {
    return this.gesture !== null || this.path !== null || this.editing !== null;
  }

  get cursor(): string {
    if (this.gesture?.kind === 'pan') return 'grabbing';
    if (this.space || this.tool === 'hand') return 'grab';
    if (isDrawTool(this.tool)) return 'crosshair';
    return this.pointerCursor;
  }

  selectedElements(): Element[] {
    return this.engine.selection.flatMap((id) => this.engine.get(id) ?? []);
  }

  /** The handles' box, or null when there is nothing to move, or one arrow with handles of its own. */
  frame(): Frame | null {
    const selected = this.selectedElements();
    if (this.tool !== 'select' || selected.some((element) => element.locked)) return null;
    if (selected.length === 1 && selected[0]!.type === 'arrow') return null;
    return frameOf(selected);
  }

  private pointed(): ElementOf<'arrow'> | undefined {
    const [first, second] = this.selectedElements();
    return this.tool === 'select' && !second && first?.type === 'arrow' && !first.locked ? first : undefined;
  }

  /** Everything to draw a handle at. */
  handles(): { id: string; at: Point }[] {
    const gesture = this.gesture;
    if (this.editing || this.path || (gesture && gesture.kind !== 'point')) return [];
    const arrow = this.pointed();
    if (arrow) return pointHandles(arrow, this.viewport.zoom);
    const box = this.frame();
    return box && !gesture ? handlesOf(box, this.viewport.zoom) : [];
  }

  /** The text field to show over the canvas, while text is being typed. */
  textEdit(): TextBox | null {
    const editing = this.editing;
    const text = editing && this.engine.get(editing.id);
    if (!editing || text?.type !== 'text') return null;
    return textBox(text, this.engine.containerOf(text), this.viewport, editing.replace);
  }

  get editingId(): string | null {
    return this.editing?.id ?? null;
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.emit(true);
  }

  setTool(tool: Tool): void {
    this.finish();
    this.tool = tool;
    this.hover = null;
    this.binding = [];
    this.pointerCursor = 'default';
    if (tool !== 'select') this.engine.select([]);
    this.emit(false);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  toggleKeepTool(): void {
    this.keepTool = !this.keepTool;
    this.emit(false);
  }

  keep(tool: Tool): void {
    this.setTool(tool);
    this.keepTool = true;
    this.emit(false);
  }

  toggleGrid(): void {
    this.grid = !this.grid;
    this.emit(true);
  }

  toggleSnap(): void {
    this.snap = !this.snap;
    this.guides = [];
    this.emit(false);
  }

  // Viewport.

  setViewport(viewport: Viewport, animate = false): void {
    if (animate && !this.reducedMotion) this.animation = { from: this.viewport, to: viewport, start: null };
    else {
      this.animation = null;
      this.viewport = viewport;
    }
    this.emit(true);
  }

  /** Advances a zoom that is easing in. Returns true while there is more to do. */
  tick(now: number): boolean {
    const animation = this.animation;
    if (!animation) return false;
    animation.start ??= now;
    const t = Math.min(1, (now - animation.start) / 120);
    const eased = 1 - (1 - t) ** 3;
    const { from, to } = animation;
    const zoom = from.zoom * (to.zoom / from.zoom) ** eased;
    // Glide the point at the middle of the screen, so the content does not swerve.
    const centre = (v: Viewport, side: number, scroll: number) => side / 2 / v.zoom - scroll;
    const mix = (a: number, b: number) => a + (b - a) * eased;
    this.viewport =
      t === 1
        ? to
        : {
            zoom,
            scrollX:
              this.width / 2 / zoom -
              mix(centre(from, this.width, from.scrollX), centre(to, this.width, to.scrollX)),
            scrollY:
              this.height / 2 / zoom -
              mix(centre(from, this.height, from.scrollY), centre(to, this.height, to.scrollY)),
          };
    if (t === 1) this.animation = null;
    this.emit(true);
    return this.animation !== null;
  }

  pan(dx: number, dy: number): void {
    this.setViewport(panBy(this.viewport, dx, dy));
  }

  zoomBy(factor: number, at?: Point, animate = false): void {
    const from = this.animation?.to ?? this.viewport;
    this.setViewport(zoomAt(from, at ?? [this.width / 2, this.height / 2], from.zoom * factor), animate);
  }

  resetZoom(): void {
    this.zoomBy(1 / (this.animation?.to ?? this.viewport).zoom, undefined, true);
  }

  zoomToFit(selectionOnly = false): void {
    const elements = selectionOnly ? this.selectedElements() : this.engine.elements();
    if (!elements.length) return;
    this.setViewport(fitBox(commonBounds(elements), this.width, this.height, selectionOnly ? 2 : 1), true);
  }

  // Commands.

  undo(): void {
    this.finish();
    this.engine.undo();
    this.emit(false);
  }

  redo(): void {
    this.finish();
    this.engine.redo();
    this.emit(false);
  }

  private run(action: Action): void {
    this.finishText();
    this.finishStyle();
    this.attempt(() => this.engine.dispatch(action));
    this.emit(false);
  }

  /** The engine refuses anything out of range as a whole, so a refusal leaves the board as it was. */
  private attempt(change: () => void): void {
    try {
      change();
    } catch (error) {
      logError('change refused', error);
    }
  }

  deleteSelection(): void {
    this.run({ type: 'deleteElements', ids: this.engine.selection });
  }

  duplicate(): void {
    this.run({ type: 'duplicateElements', ids: this.engine.selection, offset: [10, 10] });
  }

  selectAll(): void {
    this.setTool('select');
    this.engine.select(
      this.engine
        .elements()
        .filter((element) => !element.locked)
        .map((element) => element.id),
    );
  }

  toggleLock(): void {
    const locked = !this.selectedElements().every((element) => element.locked);
    this.run({ type: 'setLocked', ids: this.engine.selection, locked });
  }

  reorder(to: 'front' | 'back' | 'forward' | 'backward'): void {
    this.run({ type: 'reorderElements', ids: this.engine.selection, to });
  }

  flip(axis: 'horizontal' | 'vertical'): void {
    this.run({ type: 'flipElements', ids: this.engine.selection, axis });
  }

  align(to: Alignment): void {
    this.run({ type: 'alignElements', ids: this.engine.selection, to });
  }

  distribute(axis: 'horizontal' | 'vertical'): void {
    this.run({ type: 'distributeElements', ids: this.engine.selection, axis });
  }

  private nudge(dx: number, dy: number): void {
    this.run({ type: 'moveElements', ids: this.engine.selection, dx, dy });
  }

  // Style.

  /** Restyles the selection, or the current tool. A preview joins one history entry until finished. */
  setStyle(patch: StylePatch, preview = false): void {
    this.finishText();
    for (const key of ['strokeColor', 'backgroundColor'] as const) {
      if (patch[key] !== undefined && !colourSchema.safeParse(patch[key]).success) return;
    }
    for (const key of ['startArrowhead', 'endArrowhead'] as const) {
      if (patch[key] && !arrowheadSchema.safeParse(patch[key]).success) return;
    }
    if (patch.fontSize !== undefined && !(patch.fontSize >= 1 && patch.fontSize <= 1000)) return;

    const { edges, curve, fontSize, fontFamily, textAlign, startArrowhead, endArrowhead, ...rest } = patch;
    const text = defined({ fontSize, fontFamily, textAlign });
    const heads = defined({ startArrowhead, endArrowhead });
    const selected = this.selectedElements();
    const styleFor = (type: string): Partial<ElementStyle> => {
      const corners =
        type === 'arrow' ? curve : type === 'ellipse' || type === 'freedraw' ? undefined : edges;
      if (!corners) return rest;
      const kind = type === 'rectangle' ? 'adaptive' : 'proportional';
      return { ...rest, roundness: corners === 'sharp' ? null : { type: kind } };
    };
    const types = new Set<string>(selected.length ? selected.map((element) => element.type) : [this.tool]);
    for (const type of types) {
      if (Object.hasOwn(this.styles, type)) Object.assign(this.styles[type as DrawTool], styleFor(type));
    }
    const { textAlign: aligned, ...face } = text;
    Object.assign(this.textStyle, face);
    // A label's alignment is its own; only free text and the text tool change the default.
    if (aligned && (selected.length ? types.has('text') : this.tool === 'text')) {
      Object.assign(this.textStyle, { textAlign: aligned });
    }
    Object.assign(this.heads, heads);

    if (selected.length) {
      if (!this.styling) {
        this.engine.begin('setStyle');
        this.styling = true;
      }
      for (const type of types) {
        const ids = selected.filter((element) => element.type === type).map((element) => element.id);
        const style = styleFor(type);
        if (Object.keys(style).length) {
          this.attempt(() => this.engine.dispatch({ type: 'setStyle', ids, style }));
        }
      }
      const ids = this.engine.selection;
      if (Object.keys(text).length) {
        this.attempt(() => this.engine.dispatch({ type: 'setTextStyle', ids, style: text }));
      }
      if (Object.keys(heads).length) {
        this.attempt(() => this.engine.dispatch({ type: 'setArrowheads', ids, heads }));
      }
      if (!preview) this.finishStyle();
    }
    this.emit(false);
  }

  finishStyle(): void {
    if (!this.styling) return;
    this.styling = false;
    this.engine.commit();
    this.emit(false);
  }

  // Pointer.

  pointerDown(input: PointerInput): void {
    this.finishText();
    this.finishStyle();
    if (this.gesture) this.cancel();
    const screen: Point = [input.x, input.y];
    const point = this.scenePoint(input);

    if (input.button === 1 || (input.button === 0 && (this.space || this.tool === 'hand'))) {
      this.gesture = { kind: 'pan', x: input.x, y: input.y };
    } else if (input.button !== 0) {
      return;
    } else if (this.tool === 'select') {
      this.pressSelect(input, point);
    } else if (this.tool === 'freedraw') {
      this.gesture = { kind: 'ink', points: [point], pressures: [input.pressure ?? 0.5], pen: !!input.pen };
      this.draft = this.newElement('freedraw', fromPoints([point]));
    } else if (this.tool === 'line' || this.tool === 'arrow') {
      if (this.path) this.addCorner(input, point);
      else {
        const origin = this.gridPoint(point);
        this.gesture = { kind: 'line', type: this.tool, origin, from: screen, dragged: false };
      }
    } else if (this.tool === 'text') {
      this.gesture = { kind: 'text', origin: this.gridPoint(point), from: screen, dragged: false };
    } else if (isDrawTool(this.tool)) {
      const statics = this.statics(new Set());
      const origin = this.snapPoint(point, statics);
      this.gesture = { kind: 'shape', type: this.tool, origin, statics };
    }
    this.emit(this.draft !== null);
  }

  private pressSelect(input: PointerInput, point: Point): void {
    const { zoom } = this.viewport;
    const arrow = this.pointed();
    const grabbed = arrow && hitPointHandle(pointHandles(arrow, zoom), point, zoom);
    if (arrow && grabbed) {
      this.gesture = { kind: 'point', arrow, handle: grabbed, from: [input.x, input.y], started: false };
      return;
    }
    const frame = this.frame();
    const handle = frame && hitHandle(frame, point, zoom);
    if (frame && handle) {
      this.startTransform(handle, frame, point);
      return;
    }
    const selection = this.engine.selection;
    const hit = this.engine.hitTest(point, zoom);
    if (hit) {
      const chosen = selection.includes(hit.id);
      if (input.shift && chosen) {
        this.engine.select(selection.filter((id) => id !== hit.id));
        return;
      }
      if (!chosen) this.engine.select(input.shift ? [...selection, hit.id] : [hit.id]);
      this.startMove(input, point, null);
    } else if (frame && !input.shift && this.insideFrame(frame, point)) {
      this.startMove(input, point, []);
    } else {
      const locked = this.engine.hitTest(point, zoom, true);
      if (locked) {
        this.engine.select(input.shift ? [...selection, locked.id] : [locked.id]);
        return;
      }
      if (!input.shift) this.engine.select([]);
      this.gesture = { kind: 'marquee', origin: point, base: this.engine.selection };
    }
  }

  private insideFrame({ box, angle }: Frame, point: Point): boolean {
    const shape = { ...box, angle } as Element;
    const bounds = boundsOf(shape);
    return (
      point[0] >= bounds.x &&
      point[0] <= bounds.x + bounds.width &&
      point[1] >= bounds.y &&
      point[1] <= bounds.y + bounds.height
    );
  }

  private startMove(input: PointerInput, point: Point, click: readonly string[] | null): void {
    const movable = this.selectedElements().filter((element) => !element.locked);
    if (!movable.length) return;
    this.gesture = {
      kind: 'move',
      origin: point,
      from: [input.x, input.y],
      started: false,
      duplicate: input.alt,
      click,
      ids: movable.map((element) => element.id),
      box: commonBounds(movable),
      applied: [0, 0],
      statics: [],
    };
  }

  private startTransform(handle: Handle, frame: Frame, point: Point): void {
    const originals = this.selectedElements();
    const ids = originals.map((element) => element.id);
    if (handle === 'rotate') {
      const pivot: Point = [frame.box.x + frame.box.width / 2, frame.box.y + frame.box.height / 2];
      const start = Math.atan2(point[1] - pivot[1], point[0] - pivot[0]);
      this.engine.begin('rotate');
      this.gesture = { kind: 'rotate', ids, pivot, start, base: frame.angle, applied: 0 };
    } else {
      this.engine.begin('resize');
      this.gesture = { kind: 'resize', handle, originals, frame, statics: this.statics(new Set(ids)) };
    }
  }

  pointerMove(input: PointerInput): void {
    const gesture = this.gesture;
    const point = this.scenePoint(input);
    if (!gesture) {
      if (this.path) this.previewPath(input, point);
      else this.pointAt(point, input.mod);
      return;
    }
    switch (gesture.kind) {
      case 'pan':
        this.pan(input.x - gesture.x, input.y - gesture.y);
        gesture.x = input.x;
        gesture.y = input.y;
        return;
      case 'marquee': {
        const box = boxBetween(gesture.origin, point);
        this.marquee = box;
        const inside = this.engine.inBox(box, input.alt ? 'touch' : 'contain').map((element) => element.id);
        this.engine.select([...gesture.base, ...inside]);
        break;
      }
      case 'move':
        this.moveTo(gesture, input, point);
        break;
      case 'resize':
        this.resizeTo(gesture, input, point);
        break;
      case 'rotate':
        this.rotateTo(gesture, input, point);
        break;
      case 'shape':
        this.drawShape(gesture, input, point);
        break;
      case 'line': {
        gesture.dragged ||= distance(gesture.from, [input.x, input.y]) > DRAG;
        if (!gesture.dragged) return;
        const end = input.shift ? snapAngle(gesture.origin, point) : this.gridPoint(point);
        this.draft = this.redraft(gesture.type, fromPoints([gesture.origin, end]));
        if (gesture.type === 'arrow') this.showBinding([gesture.origin, end], input.mod);
        break;
      }
      case 'text': {
        gesture.dragged ||= distance(gesture.from, [input.x, input.y]) > DRAG;
        if (!gesture.dragged) return;
        this.marquee = boxBetween(gesture.origin, point);
        break;
      }
      case 'point':
        this.pointTo(gesture, input, point);
        break;
      case 'ink': {
        if (gesture.points.length >= MAX_POINTS) return;
        gesture.points.push(point);
        gesture.pressures.push(input.pressure ?? 0.5);
        this.draft = this.redraft('freedraw', {
          ...fromPoints(gesture.points),
          pressures: gesture.pen ? [...gesture.pressures] : [],
          simulatePressure: !gesture.pen,
        });
        break;
      }
    }
    this.emit(this.draft !== null);
  }

  pointerUp(input: PointerInput): void {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    this.guides = [];
    this.marquee = null;
    switch (gesture.kind) {
      case 'move':
        if (gesture.started) this.engine.commit();
        else if (gesture.click) this.engine.select(gesture.click);
        break;
      case 'resize':
      case 'rotate':
        this.engine.commit();
        break;
      case 'shape':
      case 'ink':
        this.place();
        break;
      case 'line':
        if (gesture.dragged) this.place(input.mod, input.mod);
        else {
          this.path = [gesture.origin];
          this.freeStart = input.mod;
          this.previewPath(input, this.scenePoint(input));
        }
        break;
      case 'text': {
        const point = this.scenePoint(input);
        if (!gesture.dragged) this.clickText(point);
        else {
          const { x, y, width } = boxBetween(gesture.origin, point);
          this.createText([x, y], Math.max(width, this.textStyle.fontSize * 2));
        }
        break;
      }
      case 'point':
        if (gesture.started) this.dropPoint(gesture);
        break;
    }
    this.binding = [];
    this.emit(true);
  }

  /** Abandons the gesture in progress, leaving the board as it was before it. */
  cancel(): void {
    const gesture = this.gesture;
    this.binding = [];
    this.gesture = null;
    this.path = null;
    this.draft = null;
    this.marquee = null;
    this.guides = [];
    if (gesture?.kind === 'resize' || gesture?.kind === 'rotate') this.engine.rollback();
    if ((gesture?.kind === 'move' || gesture?.kind === 'point') && gesture.started) this.engine.rollback();
    this.emit(true);
  }

  wheel(input: { x: number; y: number; dx: number; dy: number; shift: boolean; mod: boolean }): void {
    if (input.mod) {
      // Mouse wheels report large steps and trackpad pinches small ones; this suits both.
      const step = Math.max(-25, Math.min(25, input.dy));
      this.zoomBy(Math.exp(-step / 100), [input.x, input.y]);
    } else {
      const sideways = input.shift && !input.dx;
      this.pan(sideways ? -input.dy : -input.dx, sideways ? 0 : -input.dy);
    }
  }

  // Keys.

  /** Returns true when the key was used, so the browser's own action should be stopped. */
  keyDown(input: KeyInput): boolean {
    const { code, shift, alt, mod } = input;
    const key = input.key.toLowerCase();

    if (this.editing) {
      if (key !== 'escape') return false;
      this.finishText();
      return true;
    }
    if (code === 'Space' && !mod && !alt) {
      this.space = true;
      this.emit(false);
      return true;
    }
    if (key === 'escape') {
      this.escape();
      return true;
    }
    if (this.gesture) return false;
    if (key === 'enter' && this.path) {
      this.finishPath();
      return true;
    }
    if (key === 'enter' && !mod && !alt && !shift && this.writeOnSelection()) return true;

    if (mod && !alt) {
      const commands: Record<string, (() => void) | undefined> = {
        KeyZ: () => (shift ? this.redo() : this.undo()),
        KeyY: () => this.redo(),
        KeyA: () => this.selectAll(),
        KeyD: () => this.duplicate(),
        BracketRight: () => this.reorder(shift ? 'front' : 'forward'),
        BracketLeft: () => this.reorder(shift ? 'back' : 'backward'),
        KeyL: shift ? () => this.toggleLock() : undefined,
        Quote: () => this.toggleGrid(),
        Equal: () => this.zoomBy(1.2, undefined, true),
        NumpadAdd: () => this.zoomBy(1.2, undefined, true),
        Minus: () => this.zoomBy(1 / 1.2, undefined, true),
        NumpadSubtract: () => this.zoomBy(1 / 1.2, undefined, true),
        Digit0: () => this.resetZoom(),
      };
      // Letters follow the keyboard layout; the rest are read by position.
      const command = commands[/^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : code];
      command?.();
      return Boolean(command);
    }

    if (alt) {
      if (code !== 'KeyS' || shift || mod) return false;
      this.toggleSnap();
      return true;
    }

    if (shift && code === 'Digit1') this.zoomToFit();
    else if (shift && code === 'Digit2') this.zoomToFit(true);
    else if (shift && key === 'h') this.flip('horizontal');
    else if (shift && key === 'v') this.flip('vertical');
    else if (key === 'delete' || key === 'backspace') this.deleteSelection();
    else if (key.startsWith('arrow')) {
      if (!this.engine.selection.length) return false;
      const step = shift ? 10 : 1;
      this.nudge(
        key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0,
        key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0,
      );
    } else {
      const tool = TOOLS.find((candidate) => (candidate.keys as readonly string[]).includes(key));
      if (key === 'q' && !shift) this.toggleKeepTool();
      else if (tool && !shift) this.setTool(tool.id);
      // Any other character typed at a shape starts its label. Capitals are never shortcuts.
      else return input.key.length === 1 && this.writeOnSelection(input.key);
    }
    return true;
  }

  /** Opens the text of the one selected element; `typed` starts or extends a shape's label. */
  private writeOnSelection(typed = ''): boolean {
    const [element, second] = this.selectedElements();
    if (this.tool !== 'select' || !element || second || element.locked) return false;
    const shape = element.type === 'rectangle' || element.type === 'diamond' || element.type === 'ellipse';
    if (shape || (!typed && element.type === 'arrow')) this.editLabel(element, typed);
    else if (!typed && element.type === 'text') this.editExisting(element.id);
    else return false;
    return true;
  }

  // Text.

  /** A double-click writes: on a shape, an arrow, a text, or empty canvas. */
  doubleClick(input: PointerInput): void {
    if (this.tool !== 'select' || this.busy) return;
    const point = this.scenePoint(input);
    const hit = this.engine.hitTest(point, this.viewport.zoom);
    if (hit?.type === 'arrow') this.doubleClickArrow(hit, point);
    else if (hit?.type === 'text') this.editExisting(hit.id);
    else if (hit) {
      if (isBindable(hit)) this.editLabel(hit);
    } else if (!this.engine.hitTest(point, this.viewport.zoom, true)) {
      const shape = this.engine.shapeAt(point);
      if (shape) this.editLabel(shape);
      else this.createText(point);
    }
  }

  /** The middle third of an arrow is for its label, the rest for adding points. */
  private doubleClickArrow(arrow: ElementOf<'arrow'>, point: Point): void {
    const points = worldPoints(arrow);
    const { segment, fraction } = locate(points, isCurved(arrow), point);
    const label = this.engine.labelOf(arrow.id);
    if (isLoop(arrow) || (label && insideShape(label, point)) || (fraction >= 1 / 3 && fraction <= 2 / 3)) {
      this.editLabel(arrow);
      return;
    }
    this.engine.select([arrow.id]);
    this.run({
      type: 'editPath',
      id: arrow.id,
      points: [...points.slice(0, segment + 1), point, ...points.slice(segment + 1)],
    });
  }

  private clickText(point: Point): void {
    const hit = this.engine.hitTest(point, this.viewport.zoom);
    if (hit?.type === 'text') this.editExisting(hit.id);
    else {
      const shape = this.engine.shapeAt(point);
      if (shape) this.editLabel(shape);
      else this.createText(point);
    }
  }

  private newText(x: number, y: number, extra: Partial<ElementOf<'text'>>): ElementOf<'text'> {
    const { fontSize, fontFamily } = this.textStyle;
    return createElement(
      {
        ...this.styles.text,
        type: 'text',
        x: clamp(x),
        y: clamp(y),
        fontSize,
        fontFamily,
        height: fontSize * 1.25,
        ...extra,
      },
      this.env,
    );
  }

  private createText([x, y]: Point, width?: number): void {
    this.finish();
    const { fontSize, textAlign } = this.textStyle;
    const text = this.newText(x, width === undefined ? y - (fontSize * 1.25) / 2 : y, {
      textAlign,
      ...(width === undefined ? {} : { width, autoResize: false }),
    });
    if (!this.keepTool) this.tool = 'select';
    this.openEditor(text.id, true, false, () => {
      this.engine.select([]);
      this.engine.dispatch({ type: 'addElements', elements: [text] });
    });
  }

  private editExisting(id: string): void {
    this.finish();
    if (!this.keepTool) this.tool = 'select';
    this.openEditor(id, false, true, () => this.engine.select([id]));
  }

  private editLabel(container: Element, typed = ''): void {
    if (container.locked) return;
    this.finish();
    if (!this.keepTool) this.tool = 'select';
    const label = this.engine.labelOf(container.id);
    if (label) {
      this.openEditor(label.id, false, !typed, () => {
        this.engine.select([container.id]);
        if (typed) {
          this.engine.dispatch({ type: 'editText', id: label.id, text: label.originalText + typed });
        }
      });
      return;
    }
    const { strokeColor, opacity, x, y, width, height } = container;
    const text = this.newText(x + width / 2, y + height / 2, {
      strokeColor: strokeColor === 'transparent' ? DEFAULT_STYLE.strokeColor : strokeColor,
      opacity,
      textAlign: 'center',
      verticalAlign: 'middle',
      containerId: container.id,
      originalText: typed,
      text: typed,
    });
    this.openEditor(text.id, true, false, () => {
      this.engine.select([container.id]);
      this.engine.dispatch({ type: 'addElements', elements: [text] });
    });
  }

  /** One session of typing is one step to undo (section 4.9). */
  private openEditor(id: string, created: boolean, replace: boolean, start: () => void): void {
    this.engine.begin('text');
    this.attempt(start);
    if (this.engine.get(id)?.isDeleted === false) this.editing = { id, created, replace };
    else this.engine.rollback();
    this.hover = null;
    this.emit(true);
  }

  typeText(value: string): void {
    const editing = this.editing;
    if (!editing) return;
    const text = value.slice(0, LIMITS.text);
    this.attempt(() => this.engine.dispatch({ type: 'editText', id: editing.id, text }));
    this.emit(true);
  }

  /** Keeps what was typed. Text left empty is removed. */
  finishText(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    const element = this.engine.get(editing.id);
    const blank = element?.type !== 'text' || !element.originalText.trim();
    if (blank && editing.created) this.engine.rollback();
    else {
      if (blank) this.attempt(() => this.engine.dispatch({ type: 'deleteElements', ids: [editing.id] }));
      // A free text stays selected, ready to be moved or restyled.
      else if (editing.created && this.tool === 'select' && !this.engine.containerOf(element)) {
        this.engine.select([editing.id]);
      }
      this.engine.commit();
    }
    this.emit(true);
  }

  keyUp(input: { code: string }): void {
    if (input.code !== 'Space') return;
    this.space = false;
    this.emit(false);
  }

  // Arrow points.

  private pointTo(gesture: Extract<Gesture, { kind: 'point' }>, input: PointerInput, point: Point): void {
    if (!gesture.started) {
      if (distance(gesture.from, [input.x, input.y]) <= DRAG) return;
      gesture.started = true;
      this.engine.begin('editPath');
    }
    const { arrow, handle } = gesture;
    let points = worldPoints(arrow);
    let index = handle.index;
    if (handle.id === 'mid') points.splice(++index, 0, point);
    const end = index === 0 || index === points.length - 1;
    // Taking an end off a loop leaves a plain arrow.
    if (end && isLoop(arrow)) {
      points = [points[0]!, points.at(-1)!];
      index = index ? 1 : 0;
    }
    const neighbour = points[index ? index - 1 : 1]!;
    points[index] = input.shift ? snapAngle(neighbour, point) : this.gridPoint(point);

    let { startBinding, endBinding } = arrow;
    this.binding = [];
    if (end) {
      const other = index ? startBinding : endBinding;
      const found = input.mod
        ? { binding: null, shape: undefined }
        : bindEnd(this.engine, points, index, other, this.viewport.zoom);
      if (index) endBinding = found.binding;
      else startBinding = found.binding;
      if (found.shape) this.binding = [found.shape];
    }
    this.attempt(() =>
      this.engine.dispatch({ type: 'editPath', id: arrow.id, points, startBinding, endBinding }),
    );
  }

  /** A point let go on top of its neighbour is removed. */
  private dropPoint({ arrow, handle }: Extract<Gesture, { kind: 'point' }>): void {
    const current = this.engine.get(arrow.id);
    const index = handle.index + (handle.id === 'mid' ? 1 : 0);
    if (current?.type === 'arrow' && !isLoop(current) && index && index < current.points.length - 1) {
      const points = worldPoints(current);
      const near = CLOSE_PATH / this.viewport.zoom;
      if ([points[index - 1]!, points[index + 1]!].some((other) => distance(points[index]!, other) <= near)) {
        points.splice(index, 1);
        this.attempt(() => this.engine.dispatch({ type: 'editPath', id: arrow.id, points }));
      }
    }
    this.engine.commit();
  }

  private showBinding(points: readonly Point[], unbound: boolean): void {
    this.binding = unbound ? [] : bindPath(this.engine, points, this.viewport.zoom).shapes;
  }

  private escape(): void {
    if (this.path) this.finishPath();
    else if (this.gesture) this.cancel();
    else {
      this.engine.select([]);
      this.setTool('select');
    }
  }

  // Gesture steps.

  private moveTo(gesture: Extract<Gesture, { kind: 'move' }>, input: PointerInput, point: Point): void {
    if (!gesture.started) {
      if (distance(gesture.from, [input.x, input.y]) <= DRAG) return;
      gesture.started = true;
      this.engine.begin('move');
      if (gesture.duplicate) {
        const originals = gesture.ids;
        // Should the copy be refused, nothing moves rather than the originals.
        gesture.ids = [];
        this.attempt(() => {
          this.engine.dispatch({ type: 'duplicateElements', ids: originals, offset: [0, 0] });
          gesture.ids = this.engine.selection;
        });
      }
      gesture.statics = this.statics(new Set(gesture.ids));
    }
    let dx = point[0] - gesture.origin[0];
    let dy = point[1] - gesture.origin[1];
    // Shift keeps the move to one direction.
    if (input.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    const moved = { ...gesture.box, x: gesture.box.x + dx, y: gesture.box.y + dy };
    if (this.grid) {
      dx += snapToGrid(moved.x) - moved.x;
      dy += snapToGrid(moved.y) - moved.y;
    } else if (this.snap) {
      const snapped = snapBox(moved, gesture.statics, 8 / this.viewport.zoom);
      dx += snapped.dx;
      dy += snapped.dy;
      this.guides = snapped.guides;
    }
    const [ax, ay] = gesture.applied;
    this.attempt(() => {
      this.engine.dispatch({ type: 'moveElements', ids: gesture.ids, dx: dx - ax, dy: dy - ay });
      gesture.applied = [dx, dy];
    });
  }

  private resizeTo(gesture: Extract<Gesture, { kind: 'resize' }>, input: PointerInput, point: Point): void {
    const { handle, frame, originals, statics } = gesture;
    const grabbed = unpadded(frame, handle, point, this.viewport.zoom);
    let target = grabbed;
    if (!frame.angle) {
      const [hx, hy] = direction(handle);
      const snapped = this.snapPoint(grabbed, statics);
      target = [hx ? snapped[0] : grabbed[0], hy ? snapped[1] : grabbed[1]];
    }
    const resized = resizeBox(frame, handle, target, {
      // A text's corners scale it, which cannot stretch it.
      aspect: input.shift || mustKeepAspect(originals) || Boolean(frame.text && handle.length === 2),
      centred: input.alt,
    });
    // A text pulled by its side is rewrapped to the new width.
    const rewrap = frame.text && handle.length === 1;
    const boxes = resizeElementsTo(originals, frame, resized).map((box) => ({ ...box, rewrap }));
    this.attempt(() => this.engine.dispatch({ type: 'resizeElements', boxes }));
  }

  private rotateTo(gesture: Extract<Gesture, { kind: 'rotate' }>, input: PointerInput, point: Point): void {
    const { pivot, start, base, ids } = gesture;
    let turned = Math.atan2(point[1] - pivot[1], point[0] - pivot[0]) - start;
    if (input.shift) turned = Math.round((base + turned) / ANGLE_STEP) * ANGLE_STEP - base;
    const angle = turned - gesture.applied;
    this.attempt(() => {
      this.engine.dispatch({ type: 'rotateElements', ids, angle, pivot });
      gesture.applied = turned;
    });
  }

  private drawShape(gesture: Extract<Gesture, { kind: 'shape' }>, input: PointerInput, point: Point): void {
    const [ox, oy] = gesture.origin;
    const [px, py] = this.snapPoint(point, gesture.statics);
    let w = px - ox;
    let h = py - oy;
    if (input.shift) {
      const side = Math.max(Math.abs(w), Math.abs(h));
      w = side * (w < 0 ? -1 : 1);
      h = side * (h < 0 ? -1 : 1);
    }
    // Alt draws outwards from the centre.
    const box = input.alt
      ? { x: ox - Math.abs(w), y: oy - Math.abs(h), width: Math.abs(w) * 2, height: Math.abs(h) * 2 }
      : { x: Math.min(ox, ox + w), y: Math.min(oy, oy + h), width: Math.abs(w), height: Math.abs(h) };
    this.draft = this.redraft(gesture.type, box);
  }

  private addCorner(input: PointerInput, point: Point): void {
    const path = this.path!;
    const last = path.at(-1)!;
    const corner = input.shift ? snapAngle(last, point) : this.gridPoint(point);
    const near = CLOSE_PATH / this.viewport.zoom;
    const arrow = this.tool === 'arrow';
    if (!arrow && path.length >= 3 && distance(corner, path[0]!) <= near) {
      path.push(path[0]!);
      this.finishPath(true);
      return;
    }
    if (distance(corner, last) <= near) {
      this.finishPath(false, input.mod);
      return;
    }
    if (path.length >= MAX_POINTS) return;
    path.push(corner);
    // An arrow that arrives at a shape has got where it was going.
    const target = arrow && !input.mod && this.engine.bindingTarget(corner, this.viewport.zoom);
    if (target && !insideShape(target.shape, last)) this.finishPath();
  }

  private previewPath(input: PointerInput, point: Point): void {
    const path = this.path!;
    const cursor = input.shift ? snapAngle(path.at(-1)!, point) : this.gridPoint(point);
    const type = this.tool === 'arrow' ? 'arrow' : 'line';
    this.draft = this.redraft(type, fromPoints([...path, cursor]));
    if (type === 'arrow') this.showBinding([...path, cursor], input.mod || this.freeStart);
    this.emit(true);
  }

  private finishPath(polygon = false, free = false): void {
    const path = this.path;
    if (!path) return;
    this.path = null;
    this.gesture = null;
    this.binding = [];
    const type = this.tool === 'arrow' ? 'arrow' : 'line';
    this.draft =
      path.length > 1
        ? this.redraft(type, { ...fromPoints(path), ...(type === 'line' ? { polygon } : {}) })
        : null;
    this.place(this.freeStart, free);
    this.emit(true);
  }

  /** Ends whatever is half done before something else happens. */
  private finish(): void {
    this.finishText();
    this.finishStyle();
    if (this.path) this.finishPath();
    else if (this.gesture) this.cancel();
  }

  private newElement(type: DrawTool, geometry: object): Element {
    const heads = type === 'arrow' ? this.heads : {};
    return createElement(
      { ...this.styles[type], ...heads, type, x: 0, y: 0, ...geometry },
      this.env,
    ) as Element;
  }

  /** The same draft, with the same id and seed, so its wobble does not flicker as it grows. */
  private redraft(type: DrawTool, geometry: object): Element {
    return this.draft ? ({ ...this.draft, ...geometry } as Element) : this.newElement(type, geometry);
  }

  /** Puts the finished draft on the board. A click that drew nothing is ignored. */
  private place(freeStart = false, freeEnd = false): void {
    let draft = this.draft;
    this.draft = null;
    if (!draft) return;
    const smallest = isLinear(draft) && draft.type !== 'arrow' ? 0 : DRAG / this.viewport.zoom;
    // A tap with the pencil is a dot; with any other tool it drew nothing.
    if (draft.type !== 'freedraw' && draft.width <= smallest && draft.height <= smallest) return;
    if (draft.type === 'arrow') {
      const { zoom } = this.viewport;
      const { startBinding, endBinding } = bindPath(this.engine, worldPoints(draft), zoom);
      draft = {
        ...draft,
        startBinding: freeStart ? null : startBinding,
        endBinding: freeEnd ? null : endBinding,
      };
    }
    const placed = draft;
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements: [placed] });
      if (this.keepTool) return;
      this.tool = 'select';
      this.engine.select([placed.id]);
    });
  }

  private pointAt(point: Point, unbound: boolean): void {
    let hover: string | null = null;
    let cursor = 'default';
    if (this.tool === 'arrow') {
      const shape = unbound ? undefined : this.engine.bindingTarget(point, this.viewport.zoom)?.shape;
      if (shape !== this.binding[0]) {
        this.binding = shape ? [shape] : [];
        this.emit(false);
      }
      return;
    }
    if (this.tool === 'select') {
      const arrow = this.pointed();
      if (arrow && hitPointHandle(pointHandles(arrow, this.viewport.zoom), point, this.viewport.zoom)) {
        if (this.hover === null && this.pointerCursor === 'pointer') return;
        this.hover = null;
        this.pointerCursor = 'pointer';
        this.emit(false);
        return;
      }
      const frame = this.frame();
      const handle = frame && hitHandle(frame, point, this.viewport.zoom);
      if (handle) cursor = handle === 'rotate' ? 'grab' : `${resizeCursor(handle, frame.angle)}-resize`;
      else {
        const hit = this.engine.hitTest(point, this.viewport.zoom);
        if (hit) cursor = 'move';
        if (hit && !this.engine.selection.includes(hit.id)) hover = hit.id;
      }
    }
    if (hover === this.hover && cursor === this.pointerCursor) return;
    this.hover = hover;
    this.pointerCursor = cursor;
    this.emit(false);
  }

  private scenePoint(input: { x: number; y: number }): Point {
    const [x, y] = toScene(this.viewport, [input.x, input.y]);
    return [clamp(x), clamp(y)];
  }

  private gridPoint(point: Point): Point {
    return this.grid ? [snapToGrid(point[0]), snapToGrid(point[1])] : point;
  }

  private snapPoint(point: Point, statics: readonly Box[]): Point {
    if (this.grid || !this.snap) return this.gridPoint(point);
    const box = { x: point[0], y: point[1], width: 0, height: 0 };
    const { dx, dy, guides } = snapBox(box, statics, 8 / this.viewport.zoom, false);
    this.guides = guides;
    return [point[0] + dx, point[1] + dy];
  }

  /** What snapping measures against: the boxes on screen, other than those being changed. */
  private statics(moving: ReadonlySet<string>): Box[] {
    const view = visibleBox(this.viewport, this.width, this.height);
    // Labels and bound arrows travel with what is moving, so they are nothing to measure against.
    const follows = (element: Element) =>
      (element.type === 'text' && moving.has(element.containerId ?? '')) ||
      (element.type === 'arrow' &&
        [element.startBinding, element.endBinding].some((end) => end && moving.has(end.elementId)));
    return this.engine
      .elements()
      .filter((element) => !moving.has(element.id) && !follows(element))
      .map(boundsOf)
      .filter((box) => boxesOverlap(view, box));
  }

  // State for the controls.

  private readPanel(): PanelState | null {
    const selected = this.selectedElements();
    const styles: (ElementStyle & { type: string })[] = selected.length
      ? selected
      : isDrawTool(this.tool)
        ? [{ ...this.styles[this.tool], type: this.tool }]
        : [];
    if (!styles.length) return null;
    const texts: Required<TextStyle>[] = selected.length
      ? selected.flatMap((element) =>
          element.type === 'text' ? element : (this.engine.labelOf(element.id) ?? []),
        )
      : this.tool === 'text'
        ? [this.textStyle]
        : [];
    const arrows: Required<Arrowheads>[] = selected.length
      ? selected.filter((element) => element.type === 'arrow')
      : this.tool === 'arrow'
        ? [this.heads]
        : [];

    const style: Record<string, unknown> = {};
    /** Records a setting only when everything that has it agrees. */
    const agree = <T>(key: string, list: readonly T[], read: (item: T) => unknown) => {
      if (list.length && list.every((item) => read(item) === read(list[0]!))) style[key] = read(list[0]!);
    };
    for (const key of [
      'strokeColor',
      'backgroundColor',
      'fillStyle',
      'strokeWidth',
      'strokeStyle',
      'roughness',
      'opacity',
    ] as const) {
      agree(key, styles, (item) => item[key]);
    }
    const corners = (item: ElementStyle) => (item.roundness ? 'round' : 'sharp');
    const cornered = styles.filter((s) => ['rectangle', 'diamond', 'line'].includes(s.type));
    agree('edges', cornered, corners);
    agree(
      'curve',
      styles.filter((s) => s.type === 'arrow'),
      corners,
    );
    for (const key of ['fontSize', 'fontFamily', 'textAlign'] as const) agree(key, texts, (t) => t[key]);
    for (const key of ['startArrowhead', 'endArrowhead'] as const) agree(key, arrows, (a) => a[key]);

    return {
      style: style as StylePatch,
      outline: styles.some((s) => s.type !== 'text'),
      fill: styles.some((s) => ['rectangle', 'diamond', 'ellipse', 'line'].includes(s.type)),
      edges: cornered.length > 0,
      text: texts.length > 0,
      arrow: arrows.length > 0,
      selected: selected.length,
      locked: selected.length > 0 && selected.every((element) => element.locked),
    };
  }

  private readState(): UiState {
    const elements = this.engine.elements();
    const view = visibleBox(this.viewport, this.width, this.height);
    return {
      tool: this.tool,
      keepTool: this.keepTool,
      grid: this.grid,
      snap: this.snap,
      zoom: Math.round(this.viewport.zoom * 100),
      canUndo: this.engine.canUndo,
      canRedo: this.engine.canRedo,
      // A label is part of its shape, not another thing on the board.
      count: elements.filter((element) => !this.engine.containerOf(element)).length,
      selected: this.engine.selection.length,
      offscreen: elements.length > 0 && !elements.some((element) => boxesOverlap(view, boundsOf(element))),
      drawing: this.draft !== null,
      panel: this.readPanel(),
    };
  }

  private emit(sceneChanged: boolean): void {
    const next = this.readState();
    if (JSON.stringify(next) !== JSON.stringify(this.state)) this.state = next;
    for (const listener of this.listeners) listener(sceneChanged);
  }
}

/** Drops the settings a patch does not mention. */
const defined = <T extends object>(patch: T): Partial<{ [K in keyof T]: Exclude<T[K], undefined> }> =>
  Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as never;

const boxBetween = (a: Point, b: Point): Box => ({
  x: Math.min(a[0], b[0]),
  y: Math.min(a[1], b[1]),
  width: Math.abs(b[0] - a[0]),
  height: Math.abs(b[1] - a[1]),
});

const COMPASS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'] as const;

/** The resize cursor that matches the handle after the element's rotation. */
function resizeCursor(handle: Handle, angle: number): string {
  const turns = Math.round(angle / (Math.PI / 4));
  const index = COMPASS.indexOf(handle as (typeof COMPASS)[number]);
  return COMPASS[(index + turns + 8) % 8]!;
}
