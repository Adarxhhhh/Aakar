/**
 * Turns pointer and key input into engine actions, and holds what is only about this view: the tool,
 * the viewport and the gesture in progress. No React and no DOM, so every gesture is testable.
 */
import {
  arrowheadSchema,
  boundsOf,
  BIND_GAP,
  boxesOverlap,
  centre,
  colourSchema,
  commonBounds,
  componentMeta,
  copyOf,
  createElement,
  DEFAULT_STYLE,
  edgeMeta,
  elbowRoute,
  Engine,
  fromLocal,
  insideShape,
  isBindable,
  isCurved,
  isLinear,
  LIMITS,
  linkSchema,
  locate,
  outlineExit,
  pathGeometry,
  snapBox,
  snapToGrid,
  worldPoints,
  type Action,
  type Alignment,
  type ArrowKind,
  type Arrowheads,
  type Box,
  type Clipboard,
  type ComponentMeta,
  type EdgeMeta,
  type Element,
  type ElementStyle,
  type ElementOf,
  type Environment,
  type FileData,
  type Guide,
  type Patched,
  type Point,
  type TextStyle,
} from '../engine/index.ts';
import { buildComponent, looseText, type Looks } from '../palette/build.ts';
import { SIZES } from '../palette/catalogue.ts';
import { buildTemplate, type Template } from '../palette/templates.ts';
import { logError } from '../shared/logger.ts';
import { fitBox, panBy, toScene, toScreen, visibleBox, zoomAt, type Viewport } from '../render/viewport.ts';
import {
  bindEnd,
  bindPath,
  hitPointHandle,
  isLoop,
  pointHandles,
  slideSegment,
  type PointHandle,
} from './arrows.ts';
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
import { freeSpot, CLEARANCE } from './placing.ts';
import { pinAt, pinMarks, type Pin, type PinMark } from './pins.ts';
import { nameBox, textBox, type TextBox } from './textBox.ts';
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
    /** How arrows run: straight between their points, curved through them, or at right angles. */
    curve?: ArrowKind;
  };

/** A value is missing when the selected elements do not agree on it. */
export interface PanelState {
  style: StylePatch;
  /** Which sets of controls apply. */
  colour: boolean;
  outline: boolean;
  fill: boolean;
  edges: boolean;
  text: boolean;
  arrow: boolean;
  selected: number;
  locked: boolean;
  /** The step the selection is tagged with: null for none, missing when they differ. */
  step?: string | null;
}

export interface UiState {
  tool: Tool;
  keepTool: boolean;
  grid: boolean;
  snap: boolean;
  /** Whether each element is marked with the colour of the step it was drawn in. */
  stepColours: boolean;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  count: number;
  selected: number;
  offscreen: boolean;
  drawing: boolean;
  panel: PanelState | null;
  /** Where to offer components after an arrow was dropped on empty canvas, in screen pixels. */
  connect: { x: number; y: number } | null;
  canGroup: boolean;
  canUngroup: boolean;
  canLabel: boolean;
  /** The one selected element, when its link can be set. */
  linkable: boolean;
  /** The board may be looked at but not changed. */
  readOnly: boolean;
  /** The link of the one selected element, and where to show it. */
  link: { url: string; x: number; y: number } | null;
  /** The one selected component or arrow, for the inspector. */
  inspect: Inspect | null;
}

export type Inspect =
  | { kind: 'component'; id: string; meta: ComponentMeta }
  | { kind: 'arrow'; id: string; meta: EdgeMeta; label: string };

type Gesture =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'shape'; type: 'rectangle' | 'diamond' | 'ellipse' | 'frame'; origin: Point; statics: Box[] }
  | { kind: 'connect'; shape: Element; from: Point; started: boolean }
  | { kind: 'erase'; last: Point }
  | { kind: 'laser' }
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
/** Screen pixels from a shape to its connector dots, and how near the pointer must be to show them. */
const DOT_OFFSET = 18;
const DOT_NEAR = 30;
const LASER_LASTS = 1000;
/**
 * Screen pixels the toolbar and the side panels may cover at the top and at each side, and the room
 * kept at the bottom.
 */
const COVERED_TOP = 80;
const COVERED_SIDE = 270;
const COVERED_BOTTOM = 24;
/** Big enough to draw a few boxes in (section 6.6). */
const DEEP_DIVE_SIZE = [480, 320] as const;
/** Scene units from a shape to the component a key adds beside it. */
const BESIDE = 80;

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
  const x = xs.reduce((a, b) => Math.min(a, b), Infinity);
  const y = ys.reduce((a, b) => Math.min(a, b), Infinity);
  return {
    x,
    y,
    width: xs.reduce((a, b) => Math.max(a, b), -Infinity) - x,
    height: ys.reduce((a, b) => Math.max(a, b), -Infinity) - y,
    points: points.map(([px, py]): [number, number] => [px - x, py - y]),
  };
}

const cornersOf = (item: ElementStyle) => (item.roundness ? 'round' : 'sharp');
const curveOf = (arrow: ElementOf<'arrow'>) => (arrow.elbowed ? 'elbow' : cornersOf(arrow));

/** The settings only some kinds of element have, as the style panel names them. */
function shapeStyle(element: Element): StylePatch {
  if (element.type === 'arrow') {
    const { startArrowhead, endArrowhead } = element;
    return { curve: curveOf(element), startArrowhead, endArrowhead };
  }
  const cornered = element.type === 'rectangle' || element.type === 'diamond' || element.type === 'line';
  return cornered ? { edges: cornersOf(element) } : {};
}

/** Whether every value in a patch, from the panel or from a copied style, is one the board takes. */
function acceptable(patch: StylePatch): boolean {
  const colours = [patch.strokeColor, patch.backgroundColor].every(
    (colour) => colour === undefined || colourSchema.safeParse(colour).success,
  );
  const heads = [patch.startArrowhead, patch.endArrowhead].every(
    (head) => !head || arrowheadSchema.safeParse(head).success,
  );
  const { fontSize } = patch;
  return colours && heads && (fontSize === undefined || (fontSize >= 1 && fontSize <= 1000));
}

/** A style patch, sorted by what each part of it applies to. */
interface StyleChange {
  text: TextStyle;
  heads: Arrowheads;
  curve: ArrowKind | undefined;
  /** What elements of one type take of the rest. */
  styleFor: (type: string) => Partial<ElementStyle>;
}

function sortStyle(patch: StylePatch): StyleChange {
  const { edges, curve, fontSize, fontFamily, textAlign, startArrowhead, endArrowhead, ...rest } = patch;
  const styleFor = (type: string): Partial<ElementStyle> => {
    // An arrow's kind is more than its corners, and is set on its own.
    const corners = type === 'arrow' || type === 'ellipse' || type === 'freedraw' ? undefined : edges;
    if (!corners) return rest;
    const kind = type === 'rectangle' ? 'adaptive' : 'proportional';
    return { ...rest, roundness: corners === 'sharp' ? null : { type: kind } };
  };
  return {
    text: defined({ fontSize, fontFamily, textAlign }),
    heads: defined({ startArrowhead, endArrowhead }),
    curve,
    styleFor,
  };
}

/** Records a setting in the panel only when everything that has it agrees. */
function agree<T>(
  style: Record<string, unknown>,
  key: string,
  list: readonly T[],
  read: (item: T) => unknown,
): void {
  if (list.length && list.every((item) => read(item) === read(list[0]!))) style[key] = read(list[0]!);
}

/** The path as a drag of one of its points starts it, and which point is being held. */
function takeHold(arrow: ElementOf<'arrow'>, handle: PointHandle, at: Point) {
  let points = worldPoints(arrow);
  let { index } = handle;
  if (handle.id === 'mid') points.splice(++index, 0, at);
  const end = index === 0 || index === points.length - 1;
  // Taking an end off a loop leaves a plain arrow; moving an elbow's end routes it afresh.
  if (end && (isLoop(arrow) || arrow.elbowed)) {
    points = [points[0]!, points.at(-1)!];
    index = index ? 1 : 0;
  }
  return { points, index, end };
}

/** Which way each arrow key moves the selection. */
const NUDGES: Partial<Record<string, Point>> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};

export class Editor {
  viewport: Viewport = { scrollX: 0, scrollY: 0, zoom: 1 };
  width = 0;
  height = 0;
  tool: Tool = 'select';
  keepTool = false;
  grid = false;
  snap = true;
  stepColours = false;
  /** The open board's steps, in order, which says what colour each has. */
  stepOrder: readonly string[] = [];
  private reducedMotion = false;
  private readOnly = false;
  /** A board opened with no saved view is shown whole, once there is a size to fit it to. */
  private fitWhenSized = false;
  styles = defaultStyles();
  draft: Element | null = null;
  marquee: Box | null = null;
  guides: readonly Guide[] = [];
  hover: string | null = null;
  /** Shapes the arrow end being placed would take hold of. */
  binding: readonly Element[] = [];
  /** The arrowheads and text settings the next arrow and text get. */
  private readonly heads: Required<Arrowheads> = { startArrowhead: null, endArrowhead: 'arrow' };
  private readonly textStyle: Required<TextStyle> = { fontSize: 20, fontFamily: 1, textAlign: 'left' };
  private arrowKind: ArrowKind = 'sharp';
  private editing: { id: string; created: boolean; replace: boolean } | null = null;
  /** What the eraser has passed over, shown faded until the button is let go. */
  erasing: ReadonlySet<string> = new Set();
  /** The laser pointer's recent path; `starts` marks the first point of a stroke. */
  private laser: { at: Point; time: number; starts: boolean }[] = [];
  /**
   * An arrow dropped on empty canvas, waiting for a component to be chosen. Its step is still open.
   * One `asked` for by key goes again if nothing is chosen.
   */
  private connecting: { arrow: string; at: Point; asked?: boolean } | null = null;
  /** The pointer is close enough to the selected shape to offer its connector dots. */
  private nearSelected = false;
  private pointer: Point | null = null;
  private clipboard: Clipboard | null = null;
  private copiedStyle: StylePatch | null = null;
  private pickImage: (() => void) | null = null;
  private findComponent: (() => void) | null = null;
  /** The points an elbow draft was drawn with, before routing. */
  private drawn: readonly Point[] | null = null;

  private gesture: Gesture | null = null;
  /** The corners of a line or arrow being placed click by click. */
  private path: Point[] | null = null;
  /** Ctrl or Cmd was held as the path began, so its start stays unbound. */
  private freeStart = false;
  private styling = false;
  private space = false;
  private pointerCursor = 'default';
  private animation: { from: Viewport; to: Viewport; start: number | null; ms: number } | null = null;
  /** Elements that feedback points at: while hovered, and for a moment after going to them. */
  private pointedOut: readonly string[] = [];
  private pulse: { ids: readonly string[]; start: number | null } | null = null;
  /** Pins on the board, where an element's pin was last drawn, and what a click on one does. */
  private pins: readonly Pin[] | null = null;
  private readonly pinned = new Map<string, Point>();
  private pinOpened: ((id: string) => void) | null = null;
  private readonly listeners = new Set<(sceneChanged: boolean) => void>();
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
    return this.gesture !== null || this.path !== null || this.editing !== null || this.connecting !== null;
  }

  get cursor(): string {
    if (this.gesture?.kind === 'pan') return 'grabbing';
    if (this.space || this.tool === 'hand') return 'grab';
    if (isDrawTool(this.tool) || this.tool === 'eraser' || this.tool === 'laser') return 'crosshair';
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
    if (this.editing || this.path || this.connecting || (gesture && gesture.kind !== 'point')) return [];
    const arrow = this.pointed();
    if (arrow) return pointHandles(arrow, this.viewport.zoom);
    const box = this.frame();
    if (!box || gesture) return [];
    const dots = this.nearSelected ? this.connectors().map((at) => ({ id: 'connect', at })) : [];
    return [...handlesOf(box, this.viewport.zoom), ...dots];
  }

  /** The one selected shape that arrows can be drawn out of. */
  private source(): Element | undefined {
    const [first, second] = this.selectedElements();
    return this.tool === 'select' && first && !second && !first.locked && isBindable(first)
      ? first
      : undefined;
  }

  private connectors(): Point[] {
    const shape = this.source();
    if (!shape) return [];
    const out = DOT_OFFSET / this.viewport.zoom;
    const a = shape.width / 2 + out;
    const b = shape.height / 2 + out;
    return (
      [
        [0, -b],
        [a, 0],
        [0, b],
        [-a, 0],
      ] as const
    ).map((offset) => fromLocal(shape, offset));
  }

  private isNearSource(point: Point): boolean {
    const shape = this.source();
    if (!shape) return false;
    const box = boundsOf(shape);
    const reach = DOT_NEAR / this.viewport.zoom;
    return (
      point[0] >= box.x - reach &&
      point[0] <= box.x + box.width + reach &&
      point[1] >= box.y - reach &&
      point[1] <= box.y + box.height + reach
    );
  }

  /** The text field to show over the canvas, while text is being typed. */
  textEdit(): TextBox | null {
    const editing = this.editing;
    const text = editing && this.engine.get(editing.id);
    if (editing && text?.type === 'frame') return nameBox(text, this.viewport);
    if (!editing || text?.type !== 'text') return null;
    return textBox(text, this.engine.containerOf(text), this.viewport, editing.replace);
  }

  get editingId(): string | null {
    return this.editing?.id ?? null;
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    if (this.fitWhenSized && width > 0 && height > 0) {
      this.fitWhenSized = false;
      this.viewport = fitBox(commonBounds(this.engine.elements()), width, height, 1);
    }
    this.emit(true);
  }

  /** Puts another board in place of this one. History and whatever was half done are dropped. */
  open(
    elements: readonly Element[],
    files: readonly FileData[],
    view: { viewport: Viewport | null; grid: boolean },
  ): void {
    this.cancel();
    this.editing = null;
    this.connecting = null;
    this.styling = false;
    this.hover = null;
    this.laser = [];
    this.pointer = null;
    this.animation = null;
    this.grid = view.grid;
    this.viewport = view.viewport ? { ...view.viewport } : { scrollX: 0, scrollY: 0, zoom: 1 };
    this.fitWhenSized = !view.viewport && elements.length > 0;
    this.engine.load(elements, files);
    if (this.fitWhenSized) this.setSize(this.width, this.height);
    this.emit(true);
  }

  /** Read-only leaves panning and zooming, and nothing that changes the board. */
  setReadOnly(readOnly: boolean): void {
    if (readOnly === this.readOnly) return;
    this.finish();
    this.readOnly = readOnly;
    this.tool = readOnly ? 'hand' : 'select';
    this.hover = null;
    this.binding = [];
    this.pointerCursor = 'default';
    this.engine.select([]);
    this.emit(true);
  }

  setTool(tool: Tool): void {
    if (this.readOnly) return;
    this.finish();
    if (tool === 'image') {
      this.pickImage?.();
      return;
    }
    this.tool = tool;
    this.hover = null;
    this.binding = [];
    this.pointerCursor = 'default';
    if (tool !== 'select') this.engine.select([]);
    this.emit(false);
  }

  /** The app alone can open a file picker, so it says how. */
  onPickImage(pick: (() => void) | null): void {
    this.pickImage = pick;
  }

  /** The sidebar is the app's, so it says how to get to its search. */
  onFindComponent(find: (() => void) | null): void {
    this.findComponent = find;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  toggleKeepTool(): void {
    this.keepTool = !this.keepTool;
    this.emit(false);
  }

  keep(tool: Tool): void {
    if (tool === 'image' || this.readOnly) return;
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

  setViewport(viewport: Viewport, animate = false, ms = 120): void {
    if (animate && !this.reducedMotion) {
      this.animation = { from: this.viewport, to: viewport, start: null, ms };
    } else {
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
    const t = Math.min(1, (now - animation.start) / animation.ms);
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

  /** Outlines elements without selecting them; an empty list takes the outline away. */
  highlight(ids: readonly string[]): void {
    this.pointedOut = ids;
    this.emit(false);
  }

  /** Brings elements into view and pulses round them. False if none of them is still here. */
  locate(ids: readonly string[]): boolean {
    const elements = this.present(ids);
    if (!elements.length) return false;
    this.pulse = { ids, start: null };
    this.setViewport(fitBox(commonBounds(elements), this.width, this.height, 1), true, 300);
    return true;
  }

  /** Shows numbered pins over the elements that suggestions are about; null takes them away. */
  showPins(pins: readonly Pin[] | null, opened?: (id: string) => void): void {
    this.pins = pins?.length ? pins : null;
    this.pinOpened = opened ?? null;
    this.pinned.clear();
    this.emit(false);
  }

  /** Where the pins are, for painting. */
  pinMarks(): PinMark[] {
    return this.pins ? pinMarks(this.pins, (id) => this.engine.get(id), this.pinned) : [];
  }

  /** Takes a press on a pin as a click on it. False if the press was not on one. */
  pressPin(input: { x: number; y: number }): boolean {
    if (!this.pins) return false;
    const mark = pinAt(this.pinMarks(), this.viewport, [input.x, input.y]);
    if (!mark) return false;
    this.pinOpened?.(mark.id);
    return true;
  }

  /**
   * Puts a sticky note beside the elements, with the words on it and a note on where they came from. It is
   * one undoable step. False if the board cannot be changed.
   */
  addNote(words: string, near: readonly string[], from: string): boolean {
    if (this.readOnly) return false;
    this.finish();
    const around = this.present(near);
    const [width, height] = SIZES.note;
    const where = around.length ? commonBounds(around) : this.clearView();
    const wanted = {
      x: where.x + where.width + CLEARANCE / 2,
      y: where.y,
      width,
      height,
    };
    const view = {
      x: where.x - 400,
      y: where.y - 400,
      width: where.width + 800,
      height: where.height + 800,
    };
    const spot = freeSpot(wanted, this.taken(false), view, around.length ? [1, 0] : undefined);
    const made = buildComponent('sticky_note', {
      env: this.env,
      looks: this.looks(),
      centre: [spot.x + width / 2, spot.y + height / 2],
      label: words,
    }).map((element) => {
      const sd = element.customData?.sd;
      return sd && 'kind' in sd
        ? { ...element, customData: { ...element.customData, sd: { ...sd, notes: from } } }
        : element;
    });
    this.placeElements(made, false);
    this.reveal(spot);
    return true;
  }

  private present(ids: readonly string[]): Element[] {
    return ids.flatMap((id) => {
      const element = this.engine.get(id);
      return element && !element.isDeleted ? [element] : [];
    });
  }

  /** What to outline at this moment, how strongly, and whether to look again. */
  spotlight(now: number): { elements: Element[]; strength: number; pulsing: boolean } {
    const pulse = this.pulse;
    if (pulse) {
      pulse.start ??= now;
      const age = now - pulse.start;
      if (age < 2000) {
        const strength = this.reducedMotion ? 1 : 0.65 + 0.35 * Math.cos((age / 500) * Math.PI);
        return { elements: this.present(pulse.ids), strength, pulsing: true };
      }
      this.pulse = null;
    }
    return { elements: this.present(this.pointedOut), strength: 1, pulsing: false };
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
    if (this.readOnly) return;
    this.finish();
    this.engine.undo();
    this.emit(false);
  }

  redo(): void {
    if (this.readOnly) return;
    this.finish();
    this.engine.redo();
    this.emit(false);
  }

  private run(action: Action): void {
    if (this.readOnly) return;
    this.finishConnect();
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

  /** New elements are tagged with this step from now on. */
  setStep(stepId: string | null, order: readonly string[] = this.stepOrder): void {
    this.engine.stepId = stepId;
    this.stepOrder = order;
  }

  /** Selects everything drawn in a step. */
  selectStep(stepId: string): void {
    this.setTool('select');
    this.engine.select(
      this.engine
        .elements()
        .filter((element) => !element.locked && element.customData?.stepId === stepId)
        .map((element) => element.id),
    );
    this.emit(false);
  }

  /** Moves the selection to another step, or to none. */
  retag(stepId: string | null): void {
    this.run({ type: 'setStep', ids: this.engine.selection, stepId });
  }

  toggleStepColours(): void {
    this.stepColours = !this.stepColours;
    this.emit(false);
  }

  /** A frame for one deep dive, in free space near the middle of the view. Returns its id. */
  newDeepDive(name: string, stepId: string): string | null {
    if (this.readOnly) return null;
    this.finish();
    const [x, y] = this.landing();
    const [width, height] = DEEP_DIVE_SIZE;
    const frame = createElement(
      {
        type: 'frame',
        x: clamp(x - width / 2),
        y: clamp(y - height / 2),
        width,
        height,
        name: name.slice(0, 200),
        customData: { stepId },
      },
      this.env,
    );
    this.placeElements([frame]);
    return this.engine.get(frame.id) ? frame.id : null;
  }

  group(): void {
    if (this.readState().canGroup) {
      this.run({ type: 'group', ids: this.engine.selection, groupId: this.env.id() });
    }
  }

  ungroup(): void {
    this.run({ type: 'ungroup', ids: this.engine.selection });
  }

  addLabel(): void {
    this.writeOnSelection();
  }

  /** Returns false for anything but a web or mail address. An empty one removes the link. */
  setLink(url: string): boolean {
    const link = url.trim() || null;
    if (link && !linkSchema.safeParse(link).success) return false;
    this.run({ type: 'setLink', ids: this.engine.selection, link });
    return true;
  }

  // Clipboard.

  /** The selection for the clipboard, also remembered in case the browser will not give it back. */
  copy(): Clipboard | null {
    this.finish();
    const copied = copyOf(this.engine, this.engine.selection);
    if (copied) this.clipboard = copied;
    this.emit(false);
    return copied;
  }

  cut(): Clipboard | null {
    const copied = this.copy();
    if (copied) this.deleteSelection();
    return copied;
  }

  get copied(): Clipboard | null {
    return this.clipboard;
  }

  /**
   * Adds elements from a clipboard around the pointer. `files` maps the picture ids they carry to
   * ids already given to this board.
   */
  paste(elements: readonly Element[], files: ReadonlyMap<string, string> = new Map()): void {
    this.finish();
    if (!elements.length || this.readOnly) return;
    const box = commonBounds(elements);
    const [x, y] = this.pasteAt();
    const offset: Point = [x - (box.x + box.width / 2), y - (box.y + box.height / 2)];
    const renamed = elements.map((element) =>
      element.type === 'image'
        ? { ...element, fileId: files.get(element.fileId) ?? element.fileId }
        : element,
    );
    this.setTool('select');
    this.run({ type: 'pasteElements', elements: renamed, offset });
  }

  /** Words from another program become a text element at the pointer. */
  pasteText(words: string): void {
    const text = words.replace(/\r\n?/g, '\n').slice(0, LIMITS.text).trimEnd();
    if (!text.trim() || this.readOnly) return;
    this.finish();
    const [x, y] = this.pasteAt();
    const element = this.newText(x, y, { text, originalText: text });
    this.setTool('select');
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements: [element] });
      this.engine.select([element.id]);
    });
    this.emit(true);
  }

  /** Where the pointer last was, or the middle of the view. */
  private pasteAt(): Point {
    const [x, y] = this.pointer ?? [this.width / 2, this.height / 2];
    return this.scenePoint({ x, y });
  }

  // Pictures.

  /** Places a checked picture, no larger than most of the view, centred on a screen point. */
  insertImage(file: FileData, at?: Point): void {
    if (this.readOnly) return;
    this.finish();
    const { zoom } = this.viewport;
    const room = [(this.width * 0.6) / zoom, (this.height * 0.6) / zoom] as const;
    const scale = Math.min(1, room[0] / file.width || 1, room[1] / file.height || 1);
    const width = file.width * scale;
    const height = file.height * scale;
    const [x, y] = this.scenePoint({ x: at?.[0] ?? this.width / 2, y: at?.[1] ?? this.height / 2 });
    this.tool = 'select';
    this.attempt(() => {
      this.engine.addFile(file);
      const element = createElement(
        {
          type: 'image',
          x: clamp(x - width / 2),
          y: clamp(y - height / 2),
          width,
          height,
          fileId: file.id,
        },
        this.env,
      );
      this.engine.dispatch({ type: 'addElements', elements: [element] });
      this.engine.select([element.id]);
    });
    this.emit(true);
  }

  // Context menu.

  /** Right-clicking something selects it, so that the menu acts on it. */
  openContext(input: PointerInput): void {
    if (this.readOnly) return;
    this.cancel();
    this.finish();
    this.pointer = [input.x, input.y];
    if (this.tool !== 'select') this.setTool('select');
    const point = this.scenePoint(input);
    const hit = this.engine.hitTest(point, this.viewport.zoom, true) ?? this.engine.shapeAt(point);
    if (!hit) this.engine.select([]);
    else if (!this.engine.selection.includes(hit.id)) this.engine.select(this.engine.withGroups([hit.id]));
    this.emit(false);
  }

  copyStyle(): void {
    const [first] = this.selectedElements();
    if (!first) return;
    const { strokeColor, backgroundColor, fillStyle, strokeWidth, strokeStyle, roughness, opacity } = first;
    const text = first.type === 'text' ? first : this.engine.labelOf(first.id);
    this.copiedStyle = {
      strokeColor,
      backgroundColor,
      fillStyle,
      strokeWidth,
      strokeStyle,
      roughness,
      opacity,
      ...shapeStyle(first),
      ...(text ? { fontSize: text.fontSize, fontFamily: text.fontFamily, textAlign: text.textAlign } : {}),
    };
  }

  pasteStyle(): void {
    if (this.copiedStyle && this.engine.selection.length) this.setStyle(this.copiedStyle);
  }

  // Components (section 5).

  private looks(): Looks {
    return { shape: this.styles.rectangle, text: this.styles.text, font: this.textStyle };
  }

  /** A step badge takes the next number. */
  private labelFor(kind: string): string | undefined {
    if (kind !== 'step_badge') return undefined;
    const badges = this.engine.elements().filter((e) => componentMeta(e)?.kind === kind);
    return String(badges.length + 1);
  }

  private build(kind: string, centre: Point, tech?: string): Element[] {
    const placing = { env: this.env, looks: this.looks(), centre, tech, label: this.labelFor(kind) };
    return buildComponent(kind, placing);
  }

  /** Where something new goes: the given screen point, or else the middle of the view. */
  private landing(at?: Point): Point {
    return this.scenePoint(at ? { x: at[0], y: at[1] } : { x: this.width / 2, y: this.height / 2 });
  }

  /** The part of the view that the toolbar and panels do not usually cover, in scene units. */
  private clearView(): Box {
    const side = Math.min(COVERED_SIDE, this.width * 0.22);
    const top = Math.min(COVERED_TOP, this.height * 0.12);
    const [x, y] = this.scenePoint({ x: side, y: top });
    const { zoom } = this.viewport;
    return {
      x,
      y,
      width: (this.width - 2 * side) / zoom,
      height: (this.height - top - COVERED_BOTTOM) / zoom,
    };
  }

  /** What a new thing must not land on. A zone takes in what it covers, so it avoids zones too. */
  private taken(zone: boolean): Box[] {
    return this.engine
      .elements()
      .filter((element) => {
        if (element.type === 'arrow' || element.type === 'line') return false;
        if (element.type === 'frame') return zone;
        return !(element.type === 'text' && element.containerId);
      })
      .map(boundsOf);
  }

  /** Scrolls no further than it takes to have a box in the clear part of the view. */
  private reveal(box: Box): void {
    const view = this.clearView();
    const shift = (start: number, size: number, from: number, room: number) => {
      if (size > room) return from + (room - size) / 2 - start;
      return Math.max(from - start, 0) + Math.min(from + room - start - size, 0);
    };
    const dx = shift(box.x, box.width, view.x, view.width);
    const dy = shift(box.y, box.height, view.y, view.height);
    if (!dx && !dy) return;
    const { scrollX, scrollY } = this.viewport;
    this.setViewport({ ...this.viewport, scrollX: scrollX + dx, scrollY: scrollY + dy });
  }

  /** How far to move a box so that it touches nothing, showing where it went. */
  private clearOf(box: Box, zone: boolean): Point {
    const spot = freeSpot(box, this.taken(zone), this.clearView());
    this.reveal(spot);
    return [spot.x - box.x, spot.y - box.y];
  }

  /**
   * Puts new elements on the board as one step, snapped as a whole, and selects them. Without a place
   * of their own, they are moved to free space first.
   */
  private placeElements(elements: readonly Element[], anywhere = true): void {
    if (this.readOnly || !elements.length) return;
    this.finish();
    // Labels and arrows follow their shapes, so the shapes alone are measured.
    const solid = elements.filter((e) => e.type !== 'arrow' && !(e.type === 'text' && e.containerId));
    const wanted = commonBounds(solid);
    const zone = solid.some((element) => element.type === 'frame');
    const [aside, down] = anywhere ? this.clearOf(wanted, zone) : [0, 0];
    const box = { ...wanted, x: wanted.x + aside, y: wanted.y + down };
    let [dx, dy] = [0, 0];
    if (this.grid) [dx, dy] = [snapToGrid(box.x) - box.x, snapToGrid(box.y) - box.y];
    else if (this.snap) ({ dx, dy } = snapBox(box, this.statics(new Set()), 8 / this.viewport.zoom));
    const placed = elements.map((e) => ({ ...e, x: clamp(e.x + aside + dx), y: clamp(e.y + down + dy) }));
    this.setTool('select');
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements: placed });
      this.engine.select(placed.map((element) => element.id));
    });
    this.emit(true);
  }

  /** Adds a component from the library, at a screen point or near the middle of the view. */
  placeComponent(kind: string, { at, tech }: { at?: Point; tech?: string } = {}): void {
    if (this.readOnly) return;
    this.finish();
    this.placeElements(this.build(kind, this.landing(at), tech), !at);
  }

  insertTemplate(template: Template): void {
    if (this.readOnly) return;
    this.finish();
    const placing = { env: this.env, looks: this.looks(), centre: this.landing() };
    this.placeElements(buildTemplate(template, placing));
  }

  /** Words from the calculator, as a capacity box. */
  insertCapacityBox(words: string): void {
    if (this.readOnly) return;
    this.finish();
    const placing = { env: this.env, looks: this.looks() };
    const sd = { kind: 'capacity_box' };
    this.placeElements([looseText(words, this.landing(), placing, { customData: { sd } })]);
  }

  /** A saved template: its elements near the middle of the view, as one group and one step. */
  insertCluster(elements: readonly Element[], files: ReadonlyMap<string, string> = new Map()): void {
    if (this.readOnly || !elements.length) return;
    this.finish();
    const box = commonBounds(elements);
    const [x, y] = this.landing();
    const middle = { ...box, x: x - box.width / 2, y: y - box.height / 2 };
    const zone = elements.some((element) => element.type === 'frame');
    const [aside, down] = this.clearOf(middle, zone);
    const offset: Point = [middle.x + aside - box.x, middle.y + down - box.y];
    const renamed = elements.map((element) =>
      element.type === 'image'
        ? { ...element, fileId: files.get(element.fileId) ?? element.fileId }
        : element,
    );
    this.setTool('select');
    this.engine.begin('template');
    this.attempt(() => {
      this.engine.dispatch({ type: 'pasteElements', elements: renamed, offset });
      if (this.readState().canGroup) {
        this.engine.dispatch({ type: 'group', ids: this.engine.selection, groupId: this.env.id() });
      }
    });
    this.engine.commit();
    this.emit(true);
  }

  setComponentMeta(id: string, meta: Patched<Omit<ComponentMeta, 'kind'>>): void {
    this.run({ type: 'setComponentMeta', ids: [id], meta });
  }

  setEdgeMeta(id: string, meta: Patched<EdgeMeta>): void {
    this.run({ type: 'setEdgeMeta', ids: [id], meta });
  }

  /** Gives an arrow the next flow number, or takes its number away. */
  numberFlow(id: string, numbered: boolean): void {
    const used = this.engine.elements().map((element) => edgeMeta(element)?.seq ?? 0);
    this.setEdgeMeta(id, { seq: numbered ? Math.max(0, ...used) + 1 : null });
  }

  numberFlows(): void {
    this.run({ type: 'numberFlows' });
  }

  /** The words on an arrow, as typed in the inspector. None takes the label off. */
  setArrowLabel(id: string, words: string): void {
    const arrow = this.engine.get(id);
    if (arrow?.type === 'arrow' && !arrow.locked) this.setBoundWords(arrow, words);
  }

  private setBoundWords(holder: Element, words: string): void {
    const { id } = holder;
    const label = this.engine.labelOf(id);
    const text = words.trim().slice(0, LIMITS.text);
    if (label) {
      if (!text) this.run({ type: 'deleteElements', ids: [label.id] });
      else if (text !== label.originalText) this.run({ type: 'editText', id: label.id, text });
      return;
    }
    if (!text) return;
    const { strokeColor, opacity, x, y } = holder;
    const element = this.newText(x, y, {
      strokeColor,
      opacity,
      textAlign: 'center',
      verticalAlign: 'middle',
      containerId: id,
      originalText: text,
      text,
    });
    this.run({ type: 'addElements', elements: [element] });
  }

  // What the Outline view does, which needs no pointer.

  /** Selects one element and brings it into view. */
  show(id: string): void {
    const element = this.engine.get(id);
    if (!element || element.isDeleted) return;
    this.finish();
    this.setTool('select');
    this.engine.select([id]);
    this.reveal(boundsOf(element));
    this.emit(false);
  }

  /** Gives an element new words: a frame's name, a free text's words, or anything else's label. */
  rename(id: string, words: string): void {
    if (this.readOnly) return;
    this.finish();
    const element = this.engine.get(id);
    if (!element || element.isDeleted || element.locked) return;
    const text = words.trim().slice(0, LIMITS.text);
    // A frame keeps its name, and a free text is not emptied away.
    if (element.type === 'frame') {
      const name = text.replace(/\s+/g, ' ').slice(0, 200);
      if (name && name !== element.name) this.run({ type: 'renameFrame', id, name });
    } else if (element.type === 'text') {
      if (text && text !== element.originalText) this.run({ type: 'editText', id, text });
    } else this.setBoundWords(element, text);
  }

  /** Draws a bound arrow from one shape to another. Returns its id, or null if they cannot be joined. */
  connect(
    from: string,
    to: string,
    { label = '', mode = 'sync' }: { label?: string; mode?: EdgeMeta['mode'] } = {},
  ): string | null {
    if (this.readOnly || from === to) return null;
    this.finish();
    const [source, target] = [this.engine.get(from), this.engine.get(to)];
    if (!source || !target || source.isDeleted || target.isDeleted) return null;
    if (!isBindable(source) || !isBindable(target)) return null;
    const bound = (elementId: string) => ({ elementId, focus: 0, gap: BIND_GAP });
    const looks = this.looks();
    const arrow = createElement(
      {
        ...looks.shape,
        ...pathGeometry([centre(source), centre(target)]),
        type: 'arrow',
        roundness: null,
        backgroundColor: 'transparent',
        strokeStyle: mode === 'async' ? 'dashed' : 'solid',
        startBinding: bound(from),
        endBinding: bound(to),
        customData: { sd: { mode } },
      },
      this.env,
    );
    const words = label.trim().slice(0, LIMITS.text);
    const held = { textAlign: 'center', verticalAlign: 'middle', containerId: arrow.id };
    const text = words ? [looseText(words, centre(source), { env: this.env, looks }, held)] : [];
    this.run({ type: 'addElements', elements: [arrow, ...text] });
    if (!this.engine.get(arrow.id)) return null;
    this.show(arrow.id);
    return arrow.id;
  }

  // Quick connect.

  /**
   * Asks for a component joined to the selected shape, on the side an arrow key points to. False if
   * there is not one shape to join from, so that the key keeps its usual meaning.
   */
  private connectTowards(way: Point): boolean {
    const [source, second] = this.selectedElements();
    if (!source || second || source.locked || !isBindable(source)) return false;
    this.finish();
    const from = boundsOf(source);
    const [width, height] = SIZES.box;
    const centre: Point = [from.x + from.width / 2, from.y + from.height / 2];
    const x = centre[0] + way[0] * (from.width / 2 + BESIDE + width / 2);
    const y = centre[1] + way[1] * (from.height / 2 + BESIDE + height / 2);
    const wanted = { x: x - width / 2, y: y - height / 2, width, height };
    const spot = freeSpot(wanted, this.taken(false), this.clearView(), way);
    this.reveal(spot);
    const at = this.gridPoint([spot.x + width / 2, spot.y + height / 2]);
    const join = { elementId: source.id, focus: 0, gap: BIND_GAP };
    const arrow = this.newElement('arrow', { ...fromPoints([centre, at]), startBinding: join });
    this.askWhatFollows(arrow, at, true);
    this.emit(true);
    return true;
  }

  /** Adds an arrow that ends on empty canvas, and keeps its step open while its end is chosen. */
  private askWhatFollows(arrow: Element, at: Point, asked: boolean): void {
    this.engine.begin('connect');
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements: [arrow] });
      this.engine.select([arrow.id]);
    });
    if (this.engine.get(arrow.id)) this.connecting = { arrow: arrow.id, at, asked };
    else this.engine.commit();
  }

  /** Adds the chosen component where the arrow was dropped, joined to it, as part of the same step. */
  chooseComponent(kind: string): void {
    const connecting = this.connecting;
    const arrow = connecting && this.engine.get(connecting.arrow);
    if (!connecting || arrow?.type !== 'arrow') return this.finishConnect();
    const [x, y] = connecting.at;
    const elements = this.build(kind, [clamp(x), clamp(y)]);
    const [shape] = elements;
    if (!shape) return this.finishConnect();
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements });
      this.engine.dispatch({
        type: 'editPath',
        id: arrow.id,
        points: [worldPoints(arrow)[0]!, [x, y]],
        endBinding: { elementId: shape.id, focus: 0, gap: BIND_GAP },
      });
      // Selected, so that the next arrow can be drawn straight out of it.
      this.engine.select([shape.id]);
    });
    this.closeConnect(true);
  }

  /** Keeps an arrow as it was dropped, and takes back one asked for by key. */
  finishConnect(): void {
    this.closeConnect(!this.connecting?.asked);
  }

  private closeConnect(keep: boolean): void {
    if (!this.connecting) return;
    this.connecting = null;
    if (keep) this.engine.commit();
    else this.engine.rollback();
    this.emit(true);
  }

  private connectTo(gesture: Extract<Gesture, { kind: 'connect' }>, point: Point) {
    const { shape } = gesture;
    const found = this.engine.bindingTarget(point, this.viewport.zoom)?.shape;
    const target = found && found.id !== shape.id ? found : undefined;
    const start = outlineExit(shape, centre(shape), target ? centre(target) : point, BIND_GAP);
    return { start, target };
  }

  // The laser.

  /** The laser strokes still visible, each point with how faded it is, from 0 (new) to 1. */
  laserTrail(): { at: Point; age: number; starts: boolean }[] {
    const now = this.env.now();
    this.laser = this.laser.filter((point) => now - point.time < LASER_LASTS);
    return this.laser.map(({ at, time, starts }) => ({ at, age: (now - time) / LASER_LASTS, starts }));
  }

  private shine(point: Point, starts: boolean): void {
    if (this.laser.length >= 2000) this.laser.shift();
    this.laser.push({ at: point, time: this.env.now(), starts });
  }

  // The eraser.

  /** Marks everything the eraser passed over between two points. */
  private erase(from: Point, to: Point): void {
    const step = 4 / this.viewport.zoom;
    const steps = Math.min(500, Math.max(1, Math.ceil(distance(from, to) / step)));
    const marked = new Set(this.erasing);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const at: Point = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const hit = this.engine.hitTest(at, this.viewport.zoom);
      if (hit && !marked.has(hit.id)) {
        for (const id of this.engine.withGroups([hit.id])) marked.add(id);
      }
    }
    this.erasing = marked;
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
    if (!acceptable(patch)) return;
    const change = sortStyle(patch);
    const selected = this.selectedElements();
    const types = new Set<string>(selected.length ? selected.map((element) => element.type) : [this.tool]);
    this.rememberStyle(change, types, selected.length > 0);
    if (selected.length) {
      this.restyle(change, types, selected);
      if (!preview) this.finishStyle();
    }
    this.emit(false);
  }

  /** Makes what was chosen the default for what is drawn next. */
  private rememberStyle(
    { text, heads, curve, styleFor }: StyleChange,
    types: Set<string>,
    onSelection: boolean,
  ) {
    if (curve) this.arrowKind = curve;
    for (const type of types) {
      if (Object.hasOwn(this.styles, type)) Object.assign(this.styles[type as DrawTool], styleFor(type));
    }
    const { textAlign, ...face } = text;
    Object.assign(this.textStyle, face);
    // A label's alignment is its own; only free text and the text tool change the default.
    const aligns = onSelection ? types.has('text') : this.tool === 'text';
    if (textAlign && aligns) Object.assign(this.textStyle, { textAlign });
    Object.assign(this.heads, heads);
  }

  /** Applies a choice to the selection, as part of one step that stays open while previewing. */
  private restyle(change: StyleChange, types: Set<string>, selected: readonly Element[]): void {
    const { text, heads, curve, styleFor } = change;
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
    if (curve) this.attempt(() => this.engine.dispatch({ type: 'setArrowKind', ids, kind: curve }));
  }

  finishStyle(): void {
    if (!this.styling) return;
    this.styling = false;
    this.engine.commit();
    this.emit(false);
  }

  // Pointer.

  pointerDown(input: PointerInput): void {
    this.pointer = [input.x, input.y];
    this.finishConnect();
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
    } else if (this.tool === 'eraser') {
      this.gesture = { kind: 'erase', last: point };
      this.erase(point, point);
      this.emit(true);
      return;
    } else if (this.tool === 'laser') {
      this.gesture = { kind: 'laser' };
      this.shine(point, true);
    } else if (isDrawTool(this.tool)) {
      const statics = this.statics(new Set());
      const origin = this.snapPoint(point, statics);
      this.gesture = { kind: 'shape', type: this.tool, origin, statics };
    }
    this.emit(this.draft !== null);
  }

  private pressSelect(input: PointerInput, point: Point): void {
    if (this.pressConnector(input, point) || this.pressPointHandle(input, point)) return;
    const frame = this.frame();
    const handle = frame && hitHandle(frame, point, this.viewport.zoom);
    if (frame && handle) this.startTransform(handle, frame, point);
    else this.pressBoard(input, point, frame);
  }

  private pressConnector(input: PointerInput, point: Point): boolean {
    const source = this.source();
    const dot = source && this.connectors().some((at) => distance(at, point) <= 8 / this.viewport.zoom);
    if (!source || !dot || !this.isNearSource(point)) return false;
    this.gesture = { kind: 'connect', shape: source, from: [input.x, input.y], started: false };
    return true;
  }

  private pressPointHandle(input: PointerInput, point: Point): boolean {
    const { zoom } = this.viewport;
    const arrow = this.pointed();
    const grabbed = arrow && hitPointHandle(pointHandles(arrow, zoom), point, zoom);
    if (!arrow || !grabbed) return false;
    this.gesture = { kind: 'point', arrow, handle: grabbed, from: [input.x, input.y], started: false };
    return true;
  }

  /** A press on an element, inside the selection's box, or on nothing. */
  private pressBoard(input: PointerInput, point: Point, frame: Frame | null): void {
    const hit = this.engine.hitTest(point, this.viewport.zoom);
    if (hit) this.pressElement(input, point, hit.id);
    else if (frame && !input.shift && this.insideFrame(frame, point)) this.startMove(input, point, []);
    else this.pressBackground(input, point);
  }

  private pressElement(input: PointerInput, point: Point, id: string): void {
    const selection = this.engine.selection;
    const chosen = selection.includes(id);
    const together = this.engine.withGroups([id]);
    if (input.shift && chosen) {
      this.engine.select(selection.filter((other) => !together.includes(other)));
      return;
    }
    if (!chosen) this.engine.select(input.shift ? [...selection, ...together] : together);
    this.startMove(input, point, null);
  }

  private pressBackground(input: PointerInput, point: Point): void {
    const selection = this.engine.selection;
    const locked = this.engine.hitTest(point, this.viewport.zoom, true);
    if (locked) {
      this.engine.select(input.shift ? [...selection, locked.id] : [locked.id]);
      return;
    }
    if (!input.shift) this.engine.select([]);
    this.gesture = { kind: 'marquee', origin: point, base: this.engine.selection };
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
    this.pointer = [input.x, input.y];
    if (!gesture) {
      if (this.path) this.previewPath(input, point);
      else this.pointAt(point, input.mod);
      return;
    }
    if (this.dragTo(gesture, input, point)) this.emit(this.draft !== null);
  }

  /** Carries the gesture to where the pointer is now; true if that is still to be announced. */
  private dragTo(gesture: Gesture, input: PointerInput, point: Point): boolean {
    switch (gesture.kind) {
      case 'pan':
        this.pan(input.x - gesture.x, input.y - gesture.y);
        gesture.x = input.x;
        gesture.y = input.y;
        return false;
      case 'erase':
        this.erase(gesture.last, point);
        gesture.last = point;
        this.emit(true);
        return false;
      case 'marquee':
        this.dragMarquee(gesture, input, point);
        break;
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
      case 'laser':
        this.shine(point, false);
        break;
      case 'point':
        this.pointTo(gesture, input, point);
        break;
      case 'line':
        return this.dragLine(gesture, input, point);
      case 'connect':
        return this.dragConnector(gesture, input, point);
      case 'text':
        return this.dragText(gesture, input, point);
      case 'ink':
        return this.dragInk(gesture, input, point);
    }
    return true;
  }

  private dragMarquee(
    gesture: Extract<Gesture, { kind: 'marquee' }>,
    input: PointerInput,
    point: Point,
  ): void {
    const box = boxBetween(gesture.origin, point);
    this.marquee = box;
    const inside = this.engine.inBox(box, input.alt ? 'touch' : 'contain').map((element) => element.id);
    this.engine.select([...gesture.base, ...this.engine.withGroups(inside)]);
  }

  private dragLine(gesture: Extract<Gesture, { kind: 'line' }>, input: PointerInput, point: Point): boolean {
    gesture.dragged ||= distance(gesture.from, [input.x, input.y]) > DRAG;
    if (!gesture.dragged) return false;
    const end = input.shift ? snapAngle(gesture.origin, point) : this.gridPoint(point);
    this.draftPath(gesture.type, [gesture.origin, end], input.mod);
    return true;
  }

  private dragConnector(
    gesture: Extract<Gesture, { kind: 'connect' }>,
    input: PointerInput,
    point: Point,
  ): boolean {
    gesture.started ||= distance(gesture.from, [input.x, input.y]) > DRAG;
    if (!gesture.started) return false;
    const { start, target } = this.connectTo(gesture, point);
    this.draftPath('arrow', [start, this.gridPoint(point)], input.mod);
    this.binding = target && !input.mod ? [gesture.shape, target] : [gesture.shape];
    return true;
  }

  private dragText(gesture: Extract<Gesture, { kind: 'text' }>, input: PointerInput, point: Point): boolean {
    gesture.dragged ||= distance(gesture.from, [input.x, input.y]) > DRAG;
    if (!gesture.dragged) return false;
    this.marquee = boxBetween(gesture.origin, point);
    return true;
  }

  private dragInk(gesture: Extract<Gesture, { kind: 'ink' }>, input: PointerInput, point: Point): boolean {
    if (gesture.points.length >= MAX_POINTS) return false;
    gesture.points.push(point);
    gesture.pressures.push(input.pressure ?? 0.5);
    this.draft = this.redraft('freedraw', {
      ...fromPoints(gesture.points),
      pressures: gesture.pen ? [...gesture.pressures] : [],
      simulatePressure: !gesture.pen,
    });
    return true;
  }

  pointerUp(input: PointerInput): void {
    if (!this.gesture) return;
    // A busy browser can drop or merge move events, so where the pointer was let go counts too.
    if (input.x !== this.pointer?.[0] || input.y !== this.pointer?.[1]) this.pointerMove(input);
    const gesture = this.gesture;
    this.gesture = null;
    this.guides = [];
    this.marquee = null;
    this.pointer = [input.x, input.y];
    this.letGo(gesture, input);
    this.binding = [];
    this.nearSelected = this.isNearSource(this.scenePoint(input));
    this.emit(true);
  }

  /** What each gesture leaves behind when the pointer is let go. */
  private letGo(gesture: Gesture, input: PointerInput): void {
    switch (gesture.kind) {
      case 'connect':
        if (gesture.started) this.dropConnector(gesture, input);
        break;
      case 'erase':
        this.dropEraser();
        break;
      case 'move':
        this.dropMoved(gesture);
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
        this.dropLine(gesture, input);
        break;
      case 'text':
        this.dropText(gesture, input);
        break;
      case 'point':
        if (gesture.started) this.dropPoint(gesture);
        break;
    }
  }

  private dropEraser(): void {
    const ids = [...this.erasing];
    this.erasing = new Set();
    if (ids.length) this.run({ type: 'deleteElements', ids });
  }

  private dropMoved(gesture: Extract<Gesture, { kind: 'move' }>): void {
    if (gesture.started) this.engine.commit();
    else if (gesture.click) this.engine.select(gesture.click);
  }

  /** A click without a drag starts a line of several points instead. */
  private dropLine(gesture: Extract<Gesture, { kind: 'line' }>, input: PointerInput): void {
    if (gesture.dragged) {
      this.place(input.mod, input.mod);
      return;
    }
    this.path = [gesture.origin];
    this.freeStart = input.mod;
    this.previewPath(input, this.scenePoint(input));
  }

  private dropText(gesture: Extract<Gesture, { kind: 'text' }>, input: PointerInput): void {
    const point = this.scenePoint(input);
    if (!gesture.dragged) {
      this.clickText(point);
      return;
    }
    const { x, y, width } = boxBetween(gesture.origin, point);
    this.createText([x, y], Math.max(width, this.textStyle.fontSize * 2));
  }

  private dropConnector(gesture: Extract<Gesture, { kind: 'connect' }>, input: PointerInput): void {
    this.draft = null;
    this.drawn = null;
    const point = this.gridPoint(this.scenePoint(input));
    const { shape } = gesture;
    const { start, target: found } = this.connectTo(gesture, point);
    const target = input.mod ? undefined : found;
    const join = (to: Element) => ({ elementId: to.id, focus: 0, gap: BIND_GAP });
    const arrow = this.newElement('arrow', {
      ...fromPoints([start, point]),
      startBinding: join(shape),
      endBinding: target ? join(target) : null,
    });
    // Over empty canvas, what the arrow leads to is asked for.
    if (!target && !input.mod) return this.askWhatFollows(arrow, point, false);
    this.engine.begin('connect');
    this.attempt(() => {
      this.engine.dispatch({ type: 'addElements', elements: [arrow] });
      this.engine.select([arrow.id]);
    });
    this.engine.commit();
  }

  /** Abandons the gesture in progress, leaving the board as it was before it. */
  cancel(): void {
    const gesture = this.gesture;
    this.binding = [];
    this.gesture = null;
    this.path = null;
    this.draft = null;
    this.drawn = null;
    this.erasing = new Set();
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

    if (this.editing) return this.editingKey(key);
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
    if (this.readOnly) return this.viewKey(input, key);
    if (mod && alt) return this.styleKey(code);
    if (key === 'enter' && this.enterKey(!mod && !shift && !alt)) return true;
    if (mod) return this.modKey(input, key);
    if (alt) return this.snapKey(code, shift);
    return this.plainKey(input, key);
  }

  /** While text is being written, only Escape is the board's; the rest is typing. */
  private editingKey(key: string): boolean {
    if (key !== 'escape') return false;
    this.finishText();
    return true;
  }

  /** Ctrl or Cmd with a key: an arrow joins on a new shape that way, and the rest are commands. */
  private modKey(input: KeyInput, key: string): boolean {
    if (input.shift || !key.startsWith('arrow')) return this.commandKey(input, key);
    const way = NUDGES[key];
    return way ? this.connectTowards(way) : false;
  }

  /** The keys that only move the view, which are all a read-only board takes. */
  private viewKey(input: KeyInput, key: string): boolean {
    if (input.mod) {
      const zooms = ['Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract', 'Digit0'];
      return zooms.includes(input.code) && this.commandKey(input, key);
    }
    if (!input.shift || input.code !== 'Digit1') return false;
    this.zoomToFit();
    return true;
  }

  private styleKey(code: string): boolean {
    if (code === 'KeyC') this.copyStyle();
    else if (code === 'KeyV') this.pasteStyle();
    else return false;
    return true;
  }

  /** Enter finishes a line being placed, or else writes on the selection. */
  private enterKey(unmodified: boolean): boolean {
    if (!this.path) return unmodified && this.writeOnSelection();
    this.finishPath();
    return true;
  }

  private commandKey({ code, shift }: KeyInput, key: string): boolean {
    const commands: Record<string, (() => void) | undefined> = {
      KeyZ: () => (shift ? this.redo() : this.undo()),
      KeyY: () => this.redo(),
      KeyA: () => this.selectAll(),
      KeyD: () => this.duplicate(),
      KeyG: () => (shift ? this.ungroup() : this.group()),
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

  private snapKey(code: string, shift: boolean): boolean {
    if (code !== 'KeyS' || shift) return false;
    this.toggleSnap();
    return true;
  }

  private plainKey(input: KeyInput, key: string): boolean {
    const shifted: Record<string, (() => void) | undefined> = {
      Digit1: () => this.zoomToFit(),
      Digit2: () => this.zoomToFit(true),
      h: () => this.flip('horizontal'),
      v: () => this.flip('vertical'),
    };
    const command = input.shift ? (shifted[input.code] ?? shifted[key]) : undefined;
    if (command) command();
    else if (key === '/' && this.findComponent) this.findComponent();
    else if (key === 'delete' || key === 'backspace') this.deleteSelection();
    else if (key.startsWith('arrow')) return this.nudgeKey(key, input.shift ? 10 : 1);
    else return this.characterKey(input, key);
    return true;
  }

  private nudgeKey(key: string, step: number): boolean {
    const way = NUDGES[key];
    if (!way || !this.engine.selection.length) return false;
    this.nudge(way[0] * step, way[1] * step);
    return true;
  }

  /** Tool keys. Any other character typed at a shape starts its label. Capitals are never shortcuts. */
  private characterKey(input: KeyInput, key: string): boolean {
    const tool = TOOLS.find((candidate) => (candidate.keys as readonly string[]).includes(key));
    if (key === 'q' && !input.shift) this.toggleKeepTool();
    else if (tool && !input.shift) this.setTool(tool.id);
    else return input.key.length === 1 && this.writeOnSelection(input.key);
    return true;
  }

  /** Opens the text of the one selected element; `typed` starts or extends a shape's label. */
  private writeOnSelection(typed = ''): boolean {
    const [element, second] = this.selectedElements();
    if (this.tool !== 'select' || !element || second || element.locked) return false;
    const shape = element.type === 'rectangle' || element.type === 'diamond' || element.type === 'ellipse';
    if (shape || (!typed && element.type === 'arrow')) this.editLabel(element, typed);
    else if (!typed && element.type === 'text') this.editExisting(element.id);
    else if (!typed && element.type === 'frame') this.editName(element.id);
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
    else if (hit?.type === 'frame' && this.engine.onName(hit, point)) this.editName(hit.id);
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
    const middle = fraction >= 1 / 3 && fraction <= 2 / 3;
    // A route at right angles takes no new points; its segments are dragged instead.
    if (isLoop(arrow) || arrow.elbowed || (label && insideShape(label, point)) || middle) {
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

  private editName(id: string): void {
    this.finish();
    if (this.engine.get(id)?.locked) return;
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
    const named = this.engine.get(editing.id)?.type === 'frame';
    this.attempt(() =>
      this.engine.dispatch(
        named
          ? { type: 'renameFrame', id: editing.id, name: text.replaceAll('\n', ' ').slice(0, 200) }
          : { type: 'editText', id: editing.id, text },
      ),
    );
    this.emit(true);
  }

  /** Keeps what was typed. Text left empty is removed. */
  finishText(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    const element = this.engine.get(editing.id);
    // A frame keeps its name rather than losing it.
    if (element?.type === 'frame') {
      if (element.name.trim()) this.engine.commit();
      else this.engine.rollback();
      this.emit(true);
      return;
    }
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
    if (handle.id === 'segment') {
      const path = slideSegment(worldPoints(arrow), handle.index, this.gridPoint(point));
      this.attempt(() =>
        this.engine.dispatch({ type: 'editPath', id: arrow.id, points: path, adjusted: true }),
      );
      return;
    }
    const { points, index, end } = takeHold(arrow, handle, point);
    const neighbour = points[index ? index - 1 : 1]!;
    points[index] = input.shift ? snapAngle(neighbour, point) : this.gridPoint(point);

    this.binding = [];
    const bindings = end
      ? this.rebindEnd(arrow, points, index, input.mod)
      : { startBinding: arrow.startBinding, endBinding: arrow.endBinding };
    const afresh = arrow.elbowed ? { adjusted: false } : {};
    this.attempt(() =>
      this.engine.dispatch({ type: 'editPath', id: arrow.id, points, ...bindings, ...afresh }),
    );
  }

  /** The bindings after one end of an arrow was taken somewhere else. */
  private rebindEnd(arrow: ElementOf<'arrow'>, points: Point[], index: number, unbound: boolean) {
    let { startBinding, endBinding } = arrow;
    const other = index ? startBinding : endBinding;
    const found = unbound
      ? { binding: null, shape: undefined }
      : bindEnd(this.engine, points, index, other, this.viewport.zoom);
    if (index) endBinding = found.binding;
    else startBinding = found.binding;
    if (found.shape) this.binding = [found.shape];
    return { startBinding, endBinding };
  }

  /** A point let go on top of its neighbour is removed. */
  private dropPoint({ arrow, handle }: Extract<Gesture, { kind: 'point' }>): void {
    const current = this.engine.get(arrow.id);
    const index = handle.index + (handle.id === 'mid' ? 1 : 0);
    const plain = current?.type === 'arrow' && !isLoop(current) && !current.elbowed;
    if (plain && index && index < current.points.length - 1) {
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

  /** Shows a line or arrow as it is being drawn; an elbow arrow already takes its route. */
  private draftPath(type: 'line' | 'arrow', points: readonly Point[], unbound: boolean, extra = {}): void {
    if (type === 'arrow') this.showBinding(points, unbound);
    let shown = points;
    this.drawn = null;
    if (type === 'arrow' && this.arrowKind === 'elbow') {
      const { startBinding, endBinding } = bindPath(this.engine, points, this.viewport.zoom);
      const side = (binding: typeof startBinding, at: Point) => {
        const shape = !unbound && binding ? this.engine.get(binding.elementId) : undefined;
        return shape ? { shape, gap: BIND_GAP } : { at };
      };
      this.drawn = points;
      shown = elbowRoute(side(startBinding, points[0]!), side(endBinding, points.at(-1)!));
    }
    this.draft = this.redraft(type, { ...fromPoints(shown), ...extra });
  }

  private escape(): void {
    if (this.connecting) this.finishConnect();
    else if (this.path) this.finishPath();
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
    const name = gesture.type === 'frame' ? { name: `Frame ${this.frameCount() + 1}` } : {};
    this.draft = this.redraft(gesture.type, { ...box, ...name });
  }

  private frameCount(): number {
    return this.engine.elements().filter((element) => element.type === 'frame').length;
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
    this.draftPath(type, [...path, cursor], input.mod || this.freeStart);
    this.emit(true);
  }

  private finishPath(polygon = false, free = false): void {
    const path = this.path;
    if (!path) return;
    this.path = null;
    this.gesture = null;
    this.binding = [];
    const type = this.tool === 'arrow' ? 'arrow' : 'line';
    if (path.length > 1) this.draftPath(type, path, this.freeStart, type === 'line' ? { polygon } : {});
    else this.draft = null;
    this.binding = [];
    this.place(this.freeStart, free);
    this.emit(true);
  }

  /** Ends whatever is half done before something else happens. */
  finish(): void {
    this.finishConnect();
    this.finishText();
    this.finishStyle();
    if (this.path) this.finishPath();
    else if (this.gesture) this.cancel();
  }

  private newElement(type: DrawTool, geometry: object): Element {
    const arrow =
      type === 'arrow'
        ? {
            ...this.heads,
            elbowed: this.arrowKind === 'elbow',
            roundness: this.arrowKind === 'round' ? { type: 'proportional' as const } : null,
          }
        : {};
    return createElement(
      { ...this.styles[type], ...arrow, type, x: 0, y: 0, ...geometry },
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
    const drawn = this.drawn;
    this.draft = null;
    this.drawn = null;
    if (!draft) return;
    const smallest = isLinear(draft) && draft.type !== 'arrow' ? 0 : DRAG / this.viewport.zoom;
    // A tap with the pencil is a dot; with any other tool it drew nothing.
    if (draft.type !== 'freedraw' && draft.width <= smallest && draft.height <= smallest) return;
    if (draft.type === 'arrow') {
      const { zoom } = this.viewport;
      const { startBinding, endBinding } = bindPath(this.engine, drawn ?? worldPoints(draft), zoom);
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
    if (this.tool === 'arrow') this.hoverBinding(point, unbound);
    else if (this.tool === 'select') this.hoverSelection(point);
    else this.showPointer(null, 'default');
  }

  private showPointer(hover: string | null, cursor: string): void {
    if (hover === this.hover && cursor === this.pointerCursor) return;
    this.hover = hover;
    this.pointerCursor = cursor;
    this.emit(false);
  }

  /** Lights up the shape an arrow started here would take hold of. */
  private hoverBinding(point: Point, unbound: boolean): void {
    const shape = unbound ? undefined : this.engine.bindingTarget(point, this.viewport.zoom)?.shape;
    if (shape === this.binding[0]) return;
    this.binding = shape ? [shape] : [];
    this.emit(false);
  }

  /** Shows what a press here would take hold of. */
  private hoverSelection(point: Point): void {
    const { zoom } = this.viewport;
    const near = this.isNearSource(point);
    if (near !== this.nearSelected) {
      this.nearSelected = near;
      this.emit(false);
    }
    if (near && this.connectors().some((at) => distance(at, point) <= 8 / zoom)) {
      this.showPointer(null, 'crosshair');
      return;
    }
    const arrow = this.pointed();
    if (arrow && hitPointHandle(pointHandles(arrow, zoom), point, zoom)) {
      this.showPointer(null, 'pointer');
      return;
    }
    const frame = this.frame();
    const handle = frame && hitHandle(frame, point, zoom);
    if (frame && handle) {
      this.showPointer(null, handle === 'rotate' ? 'grab' : `${resizeCursor(handle, frame.angle)}-resize`);
      return;
    }
    const hit = this.engine.hitTest(point, zoom);
    const other = hit && !this.engine.selection.includes(hit.id);
    this.showPointer(other ? hit.id : null, hit ? 'move' : 'default');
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

  /** What the panel describes: the selection, or with none, what the tool draws next. */
  private panelStyles(selected: readonly Element[]): readonly (ElementStyle & { type: string })[] {
    if (selected.length) return selected;
    return isDrawTool(this.tool) ? [{ ...this.styles[this.tool], type: this.tool }] : [];
  }

  private panelTexts(selected: readonly Element[]): Required<TextStyle>[] {
    if (!selected.length) return this.tool === 'text' ? [this.textStyle] : [];
    return selected.flatMap((element) =>
      element.type === 'text' ? element : (this.engine.labelOf(element.id) ?? []),
    );
  }

  private panelArrows(selected: readonly Element[]): Required<Arrowheads>[] {
    if (!selected.length) return this.tool === 'arrow' ? [this.heads] : [];
    return selected.filter((element) => element.type === 'arrow');
  }

  private readPanel(): PanelState | null {
    const selected = this.selectedElements();
    const styles = this.panelStyles(selected);
    if (!styles.length) return null;
    // Frames and pictures have no line or fill of their own to change.
    const drawn = styles.filter((s) => s.type !== 'frame' && s.type !== 'image');
    const texts = this.panelTexts(selected);
    const arrows = this.panelArrows(selected);

    const style: Record<string, unknown> = {};
    if (selected.length) {
      const kinds = selected.filter((element) => element.type === 'arrow');
      agree(style, 'curve', kinds, curveOf);
    } else if (this.tool === 'arrow') style.curve = this.arrowKind;
    for (const key of [
      'strokeColor',
      'backgroundColor',
      'fillStyle',
      'strokeWidth',
      'strokeStyle',
      'roughness',
      'opacity',
    ] as const) {
      agree(style, key, key === 'opacity' || !drawn.length ? styles : drawn, (item) => item[key]);
    }
    const cornered = styles.filter((s) => ['rectangle', 'diamond', 'line'].includes(s.type));
    agree(style, 'edges', cornered, cornersOf);
    for (const key of ['fontSize', 'fontFamily', 'textAlign'] as const)
      agree(style, key, texts, (t) => t[key]);
    for (const key of ['startArrowhead', 'endArrowhead'] as const) agree(style, key, arrows, (a) => a[key]);

    return {
      style: style as StylePatch,
      colour: drawn.length > 0,
      outline: drawn.some((s) => s.type !== 'text'),
      fill: styles.some((s) => ['rectangle', 'diamond', 'ellipse', 'line'].includes(s.type)),
      edges: cornered.length > 0,
      text: texts.length > 0,
      arrow: arrows.length > 0,
      selected: selected.length,
      locked: selected.length > 0 && selected.every((element) => element.locked),
      step: sharedStep(selected),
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
      stepColours: this.stepColours,
      zoom: Math.round(this.viewport.zoom * 100),
      canUndo: this.engine.canUndo,
      canRedo: this.engine.canRedo,
      // A label is part of its shape, not another thing on the board.
      count: elements.filter((element) => !this.engine.containerOf(element)).length,
      selected: this.engine.selection.length,
      offscreen: elements.length > 0 && !elements.some((element) => boxesOverlap(view, boundsOf(element))),
      drawing: this.draft !== null,
      readOnly: this.readOnly,
      panel: this.readPanel(),
      ...this.readSelection(),
    };
  }

  private readSelection() {
    const selected = this.selectedElements();
    const [first, second] = selected;
    const one = first && !second ? first : undefined;
    const groups = new Set(selected.map((element) => element.groupIds.at(-1)));
    const oneGroup = groups.size === 1 && !groups.has(undefined);
    const dropped = this.connecting && toScreen(this.viewport, this.connecting.at);
    let link: UiState['link'] = null;
    if (one?.link && !this.gesture) {
      const box = boundsOf(one);
      const [x, y] = toScreen(this.viewport, [box.x, box.y + box.height]);
      link = { url: one.link, x, y };
    }
    return {
      connect: dropped ? { x: dropped[0], y: dropped[1] } : null,
      canGroup: selected.length > 1 && !oneGroup,
      canUngroup: selected.some((element) => element.groupIds.length > 0),
      canLabel: Boolean(
        one && !one.locked && ['rectangle', 'diamond', 'ellipse', 'arrow'].includes(one.type),
      ),
      linkable: Boolean(one && !one.locked),
      link,
      inspect: this.readInspect(one),
    };
  }

  private readInspect(element: Element | undefined): Inspect | null {
    if (!element || element.locked || this.readOnly || this.connecting) return null;
    const { id } = element;
    if (element.type === 'arrow') {
      const meta = edgeMeta(element) ?? { mode: element.strokeStyle === 'dashed' ? 'async' : 'sync' };
      return { kind: 'arrow', id, meta, label: this.engine.labelOf(id)?.originalText ?? '' };
    }
    const meta = componentMeta(element);
    return meta ? { kind: 'component', id, meta } : null;
  }

  private emit(sceneChanged: boolean): void {
    const next = this.readState();
    if (JSON.stringify(next) !== JSON.stringify(this.state)) this.state = next;
    for (const listener of this.listeners) listener(sceneChanged);
  }
}

const sharedStep = (selected: readonly Element[]): string | null | undefined => {
  const steps = new Set(selected.map((element) => element.customData?.stepId ?? null));
  return steps.size === 1 ? [...steps][0] : undefined;
};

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
