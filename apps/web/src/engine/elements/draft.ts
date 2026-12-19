/** The changes an action is about to make, readable as if they had been made. */
import type { Scene } from './scene.ts';
import type { Element } from './types.ts';
import { validatePatch } from './validate.ts';

export class Draft {
  private pending = new Map<string, Element>();

  constructor(private readonly scene: Scene) {}

  get(id: string): Element | undefined {
    return this.pending.get(id) ?? this.scene.get(id);
  }

  /** The element, unless it is missing or deleted. */
  live(id: string): Element | undefined {
    const element = this.get(id);
    return element?.isDeleted ? undefined : element;
  }

  /** The element as it was before this action; undefined for one being added. */
  before(id: string): Element | undefined {
    return this.scene.get(id);
  }

  add(element: Element): void {
    this.pending.set(element.id, element);
  }

  patch(id: string, patch: object): void {
    const current = this.get(id);
    if (!current) return;
    validatePatch(current.type, patch);
    this.pending.set(id, { ...current, ...patch } as Element);
  }

  /** Ids added or patched, as of now. */
  touched(): string[] {
    return [...this.pending.keys()];
  }

  /** Whether any of these fields differ from before. Added elements count as changed. */
  changed(id: string, fields: readonly string[]): boolean {
    const now = this.pending.get(id) as Record<string, unknown> | undefined;
    if (!now) return false;
    const was = this.scene.get(id) as Record<string, unknown> | undefined;
    return !was || fields.some((field) => now[field] !== was[field]);
  }
}
