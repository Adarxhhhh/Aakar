/**
 * Stored and imported elements may name others that are missing or cannot hold them. Those references
 * are dropped, and `boundElements` is made the exact reverse of what is left. Nothing else changes, so
 * a scene the engine made itself comes through untouched.
 */
import { LIMITS } from './schema.ts';
import { canHold } from './settle.ts';
import type { Element, ElementOf } from './types.ts';

type Bound = NonNullable<Element['boundElements']>[number];

const changed = (element: Element, patch: object): Element => ({ ...element, ...patch }) as Element;

/** Makes room for one more on a holder, unless it already has all it may. */
type Claim = (holder: string, id: string) => boolean;

function claims(): Claim {
  const held = new Map<string, Set<string>>();
  return (holder, id) => {
    const ids = held.get(holder) ?? held.set(holder, new Set()).get(holder)!;
    if (ids.size >= LIMITS.bound && !ids.has(id)) return false;
    ids.add(id);
    return true;
  };
}

/** The arrow without the ends that are bound to nothing that can hold them. */
function letGoEnds(arrow: ElementOf<'arrow'>, live: ReadonlyMap<string, Element>, claim: Claim): Element {
  let next: Element = arrow;
  for (const end of ['startBinding', 'endBinding'] as const) {
    const binding = arrow[end];
    if (!binding) continue;
    const held = canHold(live.get(binding.elementId), arrow) && claim(binding.elementId, arrow.id);
    if (!held) next = changed(next, { [end]: null });
  }
  return next;
}

/** The element without whatever it names that is not there to be named. */
function letGo(element: Element, live: ReadonlyMap<string, Element>, claim: Claim): Element {
  let next = element;
  if (next.type === 'text' && next.containerId) {
    const holder = live.get(next.containerId);
    // A text inside a text could go round in a circle.
    const held = canHold(holder, next) && holder?.type !== 'text' && claim(next.containerId, next.id);
    if (!held) next = changed(next, { containerId: null });
  }
  if (next.type === 'arrow') next = letGoEnds(next, live, claim);
  if (next.frameId && (next.type === 'frame' || live.get(next.frameId)?.type !== 'frame')) {
    next = changed(next, { frameId: null });
  }
  return next;
}

/** Who is bound to what, as the elements themselves say. */
function holdings(elements: readonly Element[]): Map<string, Map<string, Bound>> {
  const held = new Map<string, Map<string, Bound>>();
  const hold = (holder: string, id: string, type: Bound['type']) => {
    const list = held.get(holder) ?? held.set(holder, new Map()).get(holder)!;
    list.set(id, { id, type });
  };
  for (const element of elements) {
    if (element.isDeleted) continue;
    if (element.type === 'text' && element.containerId) hold(element.containerId, element.id, 'text');
    if (element.type !== 'arrow') continue;
    for (const binding of [element.startBinding, element.endBinding]) {
      if (binding) hold(binding.elementId, element.id, 'arrow');
    }
  }
  return held;
}

/** The list as it should be, keeping the order it had; the same list if it was already right. */
function boundList(element: Element, wanted: Map<string, Bound> | undefined): Element['boundElements'] {
  const rest = new Map(wanted);
  const kept = (element.boundElements ?? []).filter((entry) => {
    const right = rest.get(entry.id)?.type === entry.type;
    if (right) rest.delete(entry.id);
    return right;
  });
  if (!rest.size && kept.length === (element.boundElements?.length ?? 0)) return element.boundElements;
  const list = [...kept, ...rest.values()];
  return list.length ? list : null;
}

export function repairReferences(elements: readonly Element[]): Element[] {
  const live = new Map(elements.filter((e) => !e.isDeleted).map((element) => [element.id, element]));
  const claim = claims();
  const fixed = elements.map((element) => (element.isDeleted ? element : letGo(element, live, claim)));
  const held = holdings(fixed);
  return fixed.map((element) => {
    if (element.isDeleted) return element;
    const boundElements = boundList(element, held.get(element.id));
    return boundElements === element.boundElements ? element : changed(element, { boundElements });
  });
}
