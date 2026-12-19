/** The imperative API the app talks to. No React here (architecture rule 1). */
import { plan, type Action } from './elements/actions.ts';
import { browserEnvironment, type Environment } from './elements/random.ts';
import { Scene } from './elements/scene.ts';
import { LIMITS } from './elements/schema.ts';
import type { Element, Point } from './elements/types.ts';
import { parseElement, validatePatch } from './elements/validate.ts';
import { EngineError } from './errors.ts';
import { boundsOf, type Box } from './geometry/bounds.ts';
import { hitElement, hitTolerance, inSelectionBox } from './geometry/hit.ts';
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

export class Engine {
  private scene = new Scene();
  private history = new History();
  private selected: readonly string[] = [];
  private open: Entry | null = null;
  private listeners = new Set<(event: ChangeEvent) => void>();

  constructor(private readonly env: Environment = browserEnvironment) {}

  /** Replaces the board with stored elements. All are checked first; history starts again. */
  load(elements: readonly unknown[]): void {
    if (!Array.isArray(elements)) throw new EngineError('Elements must be a list');
    const scene = Scene.from(elements);
    const changed = new Set([...this.scene.all(), ...scene.all()].map((element) => element.id));
    this.scene = scene;
    this.history = new History();
    this.selected = [];
    this.open = null;
    this.emit(changed);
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

  /** Applies one action, all or nothing. Returns the ids it changed or created. */
  dispatch(action: Action): string[] {
    const change = plan(action, this.scene, this.env);
    const records: Element[] = [];
    const deltas: [string, Delta][] = [];

    if (this.scene.size + change.add.length > LIMITS.elements) throw new EngineError('Too many elements');
    const added = new Set<string>();
    for (const input of change.add) {
      const element = parseElement(input);
      if (this.scene.get(element.id) || added.has(element.id)) throw new EngineError('Id already in use');
      added.add(element.id);
      records.push(element);
      deltas.push([element.id, { before: { isDeleted: true }, after: { isDeleted: element.isDeleted } }]);
    }

    // One patch per element, so that each delta describes the whole change to it.
    const patches = new Map<string, Patch>();
    for (const { id, patch } of change.update) patches.set(id, { ...patches.get(id), ...patch });
    for (const [id, patch] of patches) {
      const current = this.scene.get(id);
      if (!current) continue;
      validatePatch(current.type, patch);
      const before: Patch = {};
      const after: Patch = {};
      for (const [key, value] of Object.entries(patch)) {
        const old = (current as unknown as Patch)[key];
        if (same(old, value)) continue;
        before[key] = old;
        after[key] = structuredClone(value);
      }
      if (!Object.keys(after).length) continue;
      records.push(this.revise(current, after));
      deltas.push([id, { before, after }]);
    }

    if (!records.length) return [];
    const selectionBefore = this.selected;
    for (const record of records) this.scene.put(record);
    this.selected = this.visibleIds(action.type === 'duplicateElements' ? [...added] : this.selected);

    const entry = this.open ?? { label: action.type, deltas: new Map(), selectionBefore, selectionAfter: [] };
    for (const [id, delta] of deltas) mergeDelta(entry.deltas, id, delta);
    entry.selectionAfter = this.selected;
    if (!this.open) this.history.push(entry);

    const changed = new Set(records.map((record) => record.id));
    this.emit(changed);
    return [...changed];
  }

  /** Groups what follows into one history entry, such as one pointer gesture or text session. */
  begin(label: string): void {
    if (this.open) throw new EngineError('A transaction is already open');
    this.open = { label, deltas: new Map(), selectionBefore: this.selected, selectionAfter: this.selected };
  }

  commit(): void {
    const entry = this.open;
    this.open = null;
    if (!entry?.deltas.size) return;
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

  /** The topmost element under a point, or undefined. */
  hitTest(point: Point, zoom = 1, includeLocked = false): Element | undefined {
    const tolerance = hitTolerance(zoom);
    const [x, y] = point;
    if (!Number.isFinite(x + y + tolerance)) return undefined;
    const near = this.scene.grid.query({
      x: x - tolerance,
      y: y - tolerance,
      width: tolerance * 2,
      height: tolerance * 2,
    });
    let best: Element | undefined;
    for (const id of near) {
      const element = this.scene.get(id)!;
      if (element.locked && !includeLocked) continue;
      if (best && element.index < best.index) continue;
      // A rotated shape reaches outside its upright box, so test the box it really covers.
      const box = boundsOf(element);
      if (x < box.x - tolerance || x > box.x + box.width + tolerance) continue;
      if (y < box.y - tolerance || y > box.y + box.height + tolerance) continue;
      if (hitElement(element, point, tolerance)) best = element;
    }
    return best;
  }

  /** Elements picked by a drag box, bottom first. */
  inBox(box: Box, mode: 'contain' | 'touch' = 'contain'): Element[] {
    const near = this.scene.grid.query(box);
    return this.scene
      .all()
      .filter((element) => near.has(element.id) && !element.locked && inSelectionBox(element, box, mode));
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

  private visibleIds(ids: readonly string[]): string[] {
    return [...new Set(ids)].filter((id) => this.scene.get(id)?.isDeleted === false);
  }

  private emit(changed: ReadonlySet<string>): void {
    for (const listener of this.listeners) listener({ changed });
  }
}
