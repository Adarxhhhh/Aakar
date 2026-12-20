/** The imperative API the app talks to. No React here (architecture rule 1). */
import { plan, type Action, withStep } from './elements/actions.ts';
import { Draft } from './elements/draft.ts';
import { browserEnvironment, type Environment } from './elements/random.ts';
import { Scene } from './elements/scene.ts';
import { LIMITS } from './elements/schema.ts';
import { parseFile, type FileData } from './elements/files.ts';
import { settle } from './elements/settle.ts';
import type { Element, ElementOf, Point } from './elements/types.ts';
import { parseElement } from './elements/validate.ts';
import { EngineError } from './errors.ts';
import { BIND_REACH, insideShape, isBindable, outlineDistance } from './geometry/binding.ts';
import { boundsOf, type Box } from './geometry/bounds.ts';
import { FRAME_NAME } from './geometry/frame.ts';
import { hitElement, hitTolerance, inSelectionBox } from './geometry/hit.ts';
import { bulge } from './geometry/path.ts';
import { approximateMeasure, type Measure } from './geometry/text.ts';
import { History, mergeDelta, type Delta, type Entry, type Patch } from './history/history.ts';

export interface ChangeEvent {
  /** Elements whose records changed; empty when only the selection did. */
  changed: ReadonlySet<string>;
}

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((key) => same((a as Patch)[key], (b as Patch)[key]))
  );
};

/** What differs between two versions of an element, or null if nothing does. */
function changes(current: Element, next: Element): Delta | null {
  const before: Patch = {};
  const after: Patch = {};
  for (const [key, value] of Object.entries(next)) {
    const old = (current as unknown as Patch)[key];
    if (same(old, value)) continue;
    before[key] = old;
    after[key] = structuredClone(value);
  }
  return Object.keys(after).length ? { before, after } : null;
}

export class Engine {
  private scene = new Scene();
  private history = new History();
  private selected: readonly string[] = [];
  private open: Entry | null = null;
  private readonly listeners = new Set<(event: ChangeEvent) => void>();
  /** Pictures, by the hash of their contents. Outside history: an unused one does no harm. */
  private readonly files = new Map<string, FileData>();

  constructor(
    private readonly env: Environment = browserEnvironment,
    private readonly measure: Measure = approximateMeasure,
  ) {}

  /**
   * Replaces the board with stored elements and their pictures. All are checked first; history
   * starts again.
   */
  load(elements: readonly unknown[], files: readonly unknown[] = []): void {
    if (!Array.isArray(elements)) throw new EngineError('Elements must be a list');
    const scene = Scene.from(elements);
    const pictures = files.map(parseFile);
    const changed = new Set([...this.scene.all(), ...scene.all()].map((element) => element.id));
    this.scene = scene;
    this.history = new History();
    this.selected = [];
    this.open = null;
    this.files.clear();
    for (const picture of pictures) this.files.set(picture.id, picture);
    this.emit(changed);
  }

  addFile(file: unknown): void {
    const checked = parseFile(file);
    this.files.set(checked.id, checked);
  }

  file(id: string): FileData | undefined {
    return this.files.get(id);
  }

  get(id: string): Element | undefined {
    return this.scene.get(id);
  }

  /** Visible elements, bottom first. */
  elements(): readonly Element[] {
    return this.scene.all().filter((element) => !element.isDeleted);
  }

  get selection(): readonly string[] {
    return this.selected;
  }

  get canUndo(): boolean {
    return !this.open && this.history.canUndo;
  }

  get canRedo(): boolean {
    return !this.open && this.history.canRedo;
  }

  select(ids: readonly string[]): void {
    this.selected = this.visibleIds(ids);
    this.emit(new Set());
  }

  subscribe(listener: (event: ChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The interview step that new elements belong to, if any. */
  stepId: string | null = null;

  /**
   * Names the step of everything just added: a label takes its shape's, what is inside a frame that
   * has one takes the frame's, and the rest take the active step.
   */
  private stamp(draft: Draft, added: ReadonlySet<string>, keep: boolean): void {
    if (this.stepId === null) return;
    const all = [...added].flatMap((id) => draft.get(id) ?? []);
    // Frames first and labels last, so that each finds what it takes after already named.
    const rank = (e: Element) => {
      if (e.type === 'frame') return 0;
      return e.type === 'text' && e.containerId ? 2 : 1;
    };
    for (const element of all.sort((a, b) => rank(a) - rank(b))) {
      // A new element may come with its step named, as a deep-dive frame does; a copy starts afresh.
      if (keep && element.customData?.stepId) continue;
      const holder = element.type === 'text' && element.containerId ? element.containerId : element.frameId;
      const stepId = (holder && draft.get(holder)?.customData?.stepId) || this.stepId;
      draft.patch(element.id, { customData: withStep(element, stepId) });
    }
  }

  /** Applies one action, all or nothing. Returns the ids it changed or created. */
  dispatch(action: Action): string[] {
    const change = plan(action, this.scene, this.env);
    if (this.scene.size + change.add.length > LIMITS.elements) throw new EngineError('Too many elements');

    const draft = new Draft(this.scene);
    const added = new Set<string>();
    for (const input of change.add) {
      const element = parseElement(input);
      if (this.scene.get(element.id) || added.has(element.id)) throw new EngineError('Id already in use');
      added.add(element.id);
      draft.add(element);
    }
    for (const { id, patch } of change.update) draft.patch(id, patch);
    settle(draft, this.measure);
    this.stamp(draft, added, action.type === 'addElements');

    const { records, deltas } = this.revisions(draft);

    if (!records.length) return [];
    const selectionBefore = this.selected;
    for (const record of records) this.scene.put(record);
    const copying = action.type === 'duplicateElements' || action.type === 'pasteElements';
    this.selected = this.visibleIds(copying ? [...added] : this.selected);

    const entry = this.open ?? { label: action.type, deltas: new Map(), selectionBefore, selectionAfter: [] };
    for (const [id, delta] of deltas) mergeDelta(entry.deltas, id, delta);
    entry.selectionAfter = this.selected;
    if (!this.open) this.history.push(entry);

    const changed = new Set(records.map((record) => record.id));
    this.emit(changed);
    return [...changed];
  }

  /** The records an action leaves behind, with one delta per element describing all of its change. */
  private revisions(draft: Draft): { records: Element[]; deltas: [string, Delta][] } {
    const records: Element[] = [];
    const deltas: [string, Delta][] = [];
    for (const id of draft.touched()) {
      const current = this.scene.get(id);
      const next = draft.get(id)!;
      if (!current) {
        records.push(parseElement(next));
        deltas.push([id, { before: { isDeleted: true }, after: { isDeleted: next.isDeleted } }]);
        continue;
      }
      const delta = changes(current, next);
      if (!delta) continue;
      records.push(this.revise(current, delta.after));
      deltas.push([id, delta]);
    }
    return { records, deltas };
  }

  /** Groups what follows into one history entry, such as one pointer gesture or text session. */
  begin(label: string): void {
    if (this.open) throw new EngineError('A transaction is already open');
    this.open = { label, deltas: new Map(), selectionBefore: this.selected, selectionAfter: this.selected };
  }

  commit(): void {
    const entry = this.open;
    this.open = null;
    if (!entry) return;
    // Something changed and then changed back leaves no step to undo.
    for (const [id, delta] of entry.deltas) {
      if (same(delta.before, delta.after)) entry.deltas.delete(id);
    }
    if (!entry.deltas.size) return;
    entry.selectionAfter = this.selected;
    this.history.push(entry);
  }

  /** Abandons the open transaction, for example when a drag is cancelled with Esc. */
  rollback(): void {
    const entry = this.open;
    this.open = null;
    if (entry) this.restore(entry, 'before', entry.selectionBefore);
  }

  undo(): boolean {
    const entry = this.open ? undefined : this.history.undo();
    if (entry) this.restore(entry, 'before', entry.selectionBefore);
    return Boolean(entry);
  }

  redo(): boolean {
    const entry = this.open ? undefined : this.history.redo();
    if (entry) this.restore(entry, 'after', entry.selectionAfter);
    return Boolean(entry);
  }

  /** The topmost element under a point, or undefined. A label stands for what it is bound to. */
  hitTest(point: Point, zoom = 1, includeLocked = false): Element | undefined {
    const tolerance = hitTolerance(zoom);
    const [x, y] = point;
    if (!Number.isFinite(x + y + tolerance)) return undefined;
    let best: Element | undefined;
    for (const element of this.near(point, tolerance)) {
      const target = this.containerOf(element) ?? element;
      if (target.locked && !includeLocked) continue;
      if (best && target.index < best.index) continue;
      if (this.touches(element, point, tolerance)) best = target;
    }
    return this.framePast(point, tolerance, best, includeLocked);
  }

  private touches(element: Element, point: Point, tolerance: number): boolean {
    const [x, y] = point;
    // A rotated shape reaches outside its upright box, so test the box it really covers.
    const box = boundsOf(element);
    const reach = tolerance + bulge(element);
    if (x < box.x - reach || x > box.x + box.width + reach) return false;
    if (y < box.y - reach || y > box.y + box.height + reach) return false;
    return hitElement(element, point, tolerance) && !this.clipped(element, point);
  }

  /** A frame whose name is under the point, if it lies above what was found. */
  private framePast(
    point: Point,
    reach: number,
    found: Element | undefined,
    includeLocked: boolean,
  ): Element | undefined {
    let best = found;
    for (const element of this.near(point, reach)) {
      if (element.type !== 'frame' || (element.locked && !includeLocked)) continue;
      if (best && element.index < best.index) continue;
      if (this.onName(element, point)) best = element;
    }
    return best;
  }

  /** A frame is also taken hold of by its name, above its top left corner. */
  onName(frame: ElementOf<'frame'>, [x, y]: Point): boolean {
    const width = Math.max(24, this.measure(frame.name, 2, FRAME_NAME.size));
    return x >= frame.x && x <= frame.x + width && y >= frame.y - FRAME_NAME.room && y <= frame.y;
  }

  /** Whether a point is on a part of a child that its frame hides. */
  private clipped(element: Element, [x, y]: Point): boolean {
    const frame = element.frameId ? this.scene.get(element.frameId) : undefined;
    if (!frame || frame.isDeleted) return false;
    return x < frame.x || x > frame.x + frame.width || y < frame.y || y > frame.y + frame.height;
  }

  /** The ids plus everything grouped with them, by each one's outermost group. */
  withGroups(ids: readonly string[]): string[] {
    const groups = new Set(ids.flatMap((id) => this.scene.get(id)?.groupIds.at(-1) ?? []));
    if (!groups.size) return [...ids];
    const members = this.elements().filter(
      (element) => !element.locked && groups.has(element.groupIds.at(-1) ?? '') && !this.containerOf(element),
    );
    return [...new Set([...ids, ...members.map((element) => element.id)])];
  }

  /** The topmost bindable shape that a point is inside, whether or not it is filled. */
  shapeAt(point: Point): Element | undefined {
    let best: Element | undefined;
    for (const element of this.near(point, 0)) {
      if (element.locked || !isBindable(element) || !insideShape(element, point)) continue;
      if (!best || element.index > best.index) best = element;
    }
    return best;
  }

  /**
   * The shape an arrow end at this point would take hold of: the smallest one that the point is
   * inside or close to the outline of.
   */
  bindingTarget(point: Point, zoom = 1): { shape: Element; onOutline: boolean } | undefined {
    const reach = BIND_REACH / zoom;
    if (!Number.isFinite(point[0] + point[1] + reach)) return undefined;
    let best: { shape: Element; onOutline: boolean } | undefined;
    const area = (element: Element) => element.width * element.height;
    for (const element of this.near(point, reach)) {
      if (!isBindable(element)) continue;
      const onOutline = outlineDistance(element, point) <= reach;
      if (!onOutline && !insideShape(element, point)) continue;
      const smaller = !best || area(element) < area(best.shape);
      if (smaller || (area(element) === area(best!.shape) && element.index > best!.shape.index)) {
        best = { shape: element, onOutline };
      }
    }
    return best;
  }

  /** The text bound inside a shape or onto an arrow. */
  labelOf(id: string): ElementOf<'text'> | undefined {
    for (const bound of this.scene.get(id)?.boundElements ?? []) {
      const other = this.scene.get(bound.id);
      if (other?.type === 'text' && !other.isDeleted && other.containerId === id) return other;
    }
  }

  /** What a bound text belongs to, while that still exists. */
  containerOf(element: Element): Element | undefined {
    if (element.type !== 'text' || !element.containerId) return undefined;
    const container = this.scene.get(element.containerId);
    return container?.isDeleted ? undefined : container;
  }

  /** Elements picked by a drag box, bottom first. */
  inBox(box: Box, mode: 'contain' | 'touch' = 'contain'): Element[] {
    const near = this.scene.grid.query(box);
    return this.scene
      .all()
      .filter(
        (element) =>
          near.has(element.id) &&
          !element.locked &&
          !this.containerOf(element) &&
          inSelectionBox(element, box, mode),
      );
  }

  private near([x, y]: Point, reach: number): Element[] {
    const ids = this.scene.grid.query({ x: x - reach, y: y - reach, width: reach * 2, height: reach * 2 });
    return [...ids].map((id) => this.scene.get(id)!);
  }

  private revise(current: Element, patch: Patch): Element {
    return {
      ...current,
      ...patch,
      version: current.version + 1,
      versionNonce: this.env.randomInt(),
      updated: this.env.now(),
    } as Element;
  }

  /** Undo is itself a change: each restored record gets a new version, so saving notices it. */
  private restore(entry: Entry, side: 'before' | 'after', selection: readonly string[]): void {
    const changed = new Set<string>();
    for (const [id, delta] of entry.deltas) {
      const current = this.scene.get(id);
      if (!current) continue;
      this.scene.put(this.revise(current, delta[side]));
      changed.add(id);
    }
    this.selected = this.visibleIds(selection);
    this.emit(changed);
  }

  /** What can be selected: existing elements, and never a bound label by itself. */
  private visibleIds(ids: readonly string[]): string[] {
    return [...new Set(ids)].filter((id) => {
      const element = this.scene.get(id);
      return element?.isDeleted === false && !this.containerOf(element);
    });
  }

  private emit(changed: ReadonlySet<string>): void {
    for (const listener of this.listeners) listener({ changed });
  }
}
