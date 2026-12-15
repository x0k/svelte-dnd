import type { Attachment } from 'svelte/attachments';
import { SvelteSet } from 'svelte/reactivity';

import {
  registerDraggable,
  registerDroppable,
  unregisterDraggable,
  unregisterDroppable,
} from './dnd.svelte.ts';
import { INTERNALS, OP_STATE, OWNER, STATE } from './internals.ts';
import type {
  DeepReadonly,
  Dnd,
  Draggable,
  DraggableEntityState,
  DraggableOptions,
  Droppable,
  DroppableEntityState,
  DroppableOptions,
} from './model.ts';

// Options are stored by reference and read lazily. Re-creating an entity
// with the same id replaces the stored options object (identity stays
// stable, hooks/`data`/`disabled` stay fresh across re-renders).

class DraggableStateImpl<Item, Data> implements DraggableEntityState<
  Item,
  Data
> {
  element = $state.raw<HTMLElement | undefined>(undefined);
  handles = new SvelteSet<HTMLElement>();

  constructor(public options: DraggableOptions<Item, Data>) {}
}

class DroppableStateImpl<Item, Data> implements DroppableEntityState<
  Item,
  Item,
  Data
> {
  element = $state.raw<HTMLElement | undefined>(undefined);

  constructor(public options: DroppableOptions<Item, Item, Data>) {}
}

/**
 * Creates a draggable. `options.id` is required and should be stable for
 * the logical item: it is the identity the registry and operations key
 * on. Repeated calls with the same id return the stable instance (the
 * cache lives on the context internals) and *replace* its stored options,
 * so fresh hooks/`data` closures from a re-render take effect immediately
 * instead of the first call's options winning forever. Throws on a
 * disposed context.
 */
export function createDraggable<Item, Data = Item>(
  dnd: Dnd<Data>,
  options: DraggableOptions<Item, Data>
): Draggable<Item, Data> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      'svelte-dragdealer: cannot create a draggable on a disposed context'
    );
  }
  const existing = internals.draggableCache.get(options.id);
  if (existing) {
    (existing as Draggable<Item, Data>)[STATE].options = options;
    return existing as Draggable<Item, Data>;
  }
  const cache = internals.draggableCache;
  const state = new DraggableStateImpl<Item, Data>(options);
  const entity: Draggable<Item, Data> = {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
  cache.set(options.id, entity);
  return entity;
}

/** Droppable counterpart of `createDraggable` (same id memoization + options replacement). */
export function createDroppable<
  Item extends Data,
  Accepted extends Item = Item,
  Data = Item,
>(
  dnd: Dnd<Data>,
  options: DroppableOptions<Item, Accepted, Data>
): Droppable<Item, Data> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      'svelte-dragdealer: cannot create a droppable on a disposed context'
    );
  }
  const existing = internals.droppableCache.get(options.id);
  if (existing) {
    (existing as Droppable<Item, Data>)[STATE].options =
      options as DroppableOptions<Item, Item, Data>;
    return existing as Droppable<Item, Data>;
  }
  const cache = internals.droppableCache;
  const state = new DroppableStateImpl<Item, Data>(
    options as DroppableOptions<Item, Item, Data>
  );
  const entity: Droppable<Item, Data> = {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
  cache.set(options.id, entity);
  return entity;
}

// ── Attachments ──

/**
 * Attachment factory: binds the node, registers the entity, and unregisters
 * on cleanup only if this node is still the current one (a replacement node
 * may have attached before this cleanup runs).
 */
function createAttachment<D, E extends Draggable<D, D> | Droppable<D, D>>(
  register: (dnd: Dnd<D>, entity: E) => void,
  unregister: (dnd: Dnd<D>, entity: E) => void
): (entity: E) => Attachment<HTMLElement> {
  return (entity) => (node) => {
    const state = entity[STATE];
    const dnd = entity[OWNER];
    state.element = node;
    register(dnd, entity);
    return () => {
      if (state.element === node) {
        state.element = undefined;
        unregister(dnd, entity);
      }
    };
  };
}

/** Binds the element to a draggable and registers it with its context. */
export const drag = createAttachment(registerDraggable, unregisterDraggable);

/**
 * Binds a handle element (apply to several elements for several handles).
 * When any handle is present, `pointerSensor` only starts a drag for
 * pointerdowns inside one of them (instead of ignoring interactive
 * elements anywhere inside the draggable). Handles may live inside or
 * outside the draggable's subtree — sensors bind them directly — and
 * attaching/detaching one rebinds sensors via a `handles` registry
 * event, so late-attached handles work without remounting.
 */
export function dragHandle<Item>(
  draggable: Draggable<Item>
): Attachment<HTMLElement> {
  return (node) => {
    const internals = draggable[OWNER][INTERNALS];
    const state = draggable[STATE] as DraggableStateImpl<Item, Item>;
    state.handles.add(node);
    internals.notifyHandlesChanged(draggable);
    return () => {
      state.handles.delete(node);
      internals.notifyHandlesChanged(draggable);
    };
  };
}

/** Binds the element to a droppable and registers it with its context. */
export const drop = createAttachment(registerDroppable, unregisterDroppable);

// ── Accessors ──

export function isDragged(draggable: Draggable<unknown>): boolean {
  const operations = draggable[OWNER][INTERNALS].operations;
  if (operations.size === 0) {
    return false;
  }
  for (const op of operations.values()) {
    if (op.sourceId === draggable.id) {
      return true;
    }
  }
  return false;
}

export function isOver(droppable: Droppable<unknown>): boolean {
  const operations = droppable[OWNER][INTERNALS].operations;
  if (operations.size === 0) {
    return false;
  }
  for (const op of operations.values()) {
    if (op[OP_STATE].targetId === droppable.id) {
      return true;
    }
  }
  return false;
}

export function elementOf(
  entity?: Draggable<unknown> | Droppable<unknown>
): HTMLElement | undefined {
  return entity?.[STATE].element;
}

const EMPTY_HANDLES: ReadonlySet<HTMLElement> = new Set();

/** All handle elements bound to a draggable (empty when it has none). */
export function handlesOf(
  draggable?: Draggable<unknown>
): ReadonlySet<HTMLElement> {
  return draggable?.[STATE].handles ?? EMPTY_HANDLES;
}

/** First bound handle element, if any (see `handlesOf` for all handles). */
export function handleOf(
  draggable?: Draggable<unknown>
): HTMLElement | undefined {
  return draggable?.[STATE].handles.values().next().value;
}

/** Live payload of a draggable, as a read-only view (same view drop delivers). */
export function payloadOf<Item>(
  draggable?: Draggable<Item>
): DeepReadonly<Item> | undefined {
  return draggable?.[STATE].options.data?.() as DeepReadonly<Item> | undefined;
}

/**
 * Whether targeting would consider this droppable for that draggable
 * right now: the droppable is connected and enabled, and its `accepts`
 * predicate (default: always) passes. This is the eligibility check
 * targeting applies before measuring — the hit test itself depends on
 * the pointer position and is not included.
 */
export function accepts<Item>(
  droppable: Droppable<Item>,
  draggable: Draggable<Item>
): boolean {
  const droppableState = droppable[STATE];
  return (
    Boolean(droppableState.element?.isConnected) &&
    !(droppableState.options.disabled?.() ?? false) &&
    (droppableState.options.accepts?.(draggable) ?? true)
  );
}

// ── Disabled state ──

/** Disabled state, evaluated lazily from the entity's options on every call. */
export function isDisabled(
  entity?: Draggable<unknown> | Droppable<unknown>
): boolean {
  return entity?.[STATE].options.disabled?.() ?? false;
}
