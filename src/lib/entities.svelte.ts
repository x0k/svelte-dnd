import type { Attachment } from 'svelte/attachments';
import { SvelteSet } from 'svelte/reactivity';

import {
  registerDraggable,
  registerDroppable,
  unregisterDraggable,
  unregisterDroppable,
} from './dnd.svelte.ts';
import { INTERNALS, OWNER, PLATFORM, STATE } from './internals.ts';
import type {
  AnyPlatform,
  DeepReadonly,
  Dnd,
  Draggable,
  DraggableEntityState,
  DraggableOptions,
  Droppable,
  DroppableEntityState,
  DroppableOptions,
  PlatformElement,
} from './model.ts';

// Options are stored by reference and read lazily. Re-creating an entity
// with the same id replaces the stored options object (identity stays
// stable, hooks/`data`/`disabled` stay fresh across re-renders).

class DraggableStateImpl<
  Item,
  Data,
  Plat extends AnyPlatform = AnyPlatform,
> implements DraggableEntityState<Item, Data, Plat> {
  element = $state.raw<PlatformElement<Plat> | undefined>(undefined);
  handles = new SvelteSet<PlatformElement<Plat>>();

  constructor(public options: DraggableOptions<Item, Data, Plat>) {}
}

class DroppableStateImpl<
  Item,
  Data,
  Plat extends AnyPlatform = AnyPlatform,
> implements DroppableEntityState<Item, Item, Data, Plat> {
  element = $state.raw<PlatformElement<Plat> | undefined>(undefined);

  constructor(public options: DroppableOptions<Item, Item, Data, Plat>) {}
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
export function createDraggable<
  Item,
  Data = Item,
  Plat extends AnyPlatform = AnyPlatform,
>(
  dnd: Dnd<Data, Plat>,
  options: DraggableOptions<Item, Data, Plat>
): Draggable<Item, Data, Plat> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      '@x0k/svelte-dnd: cannot create a draggable on a disposed context'
    );
  }
  const existing = internals.draggableCache.get(options.id);
  if (existing) {
    (existing as Draggable<Item, Data, Plat>)[STATE].options = options;
    return existing as Draggable<Item, Data, Plat>;
  }
  const cache = internals.draggableCache;
  const state = new DraggableStateImpl<Item, Data, Plat>(options);
  const entity: Draggable<Item, Data, Plat> = {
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
  Plat extends AnyPlatform = AnyPlatform,
>(
  dnd: Dnd<Data, Plat>,
  options: DroppableOptions<Item, Accepted, Data, Plat>
): Droppable<Item, Data, Plat> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      '@x0k/svelte-dnd: cannot create a droppable on a disposed context'
    );
  }
  const existing = internals.droppableCache.get(options.id);
  if (existing) {
    (existing as Droppable<Item, Data, Plat>)[STATE].options =
      options as DroppableOptions<Item, Item, Data, Plat>;
    return existing as Droppable<Item, Data, Plat>;
  }
  const cache = internals.droppableCache;
  const state = new DroppableStateImpl<Item, Data, Plat>(
    options as DroppableOptions<Item, Item, Data, Plat>
  );
  const entity: Droppable<Item, Data, Plat> = {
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
function attachEntity<
  D,
  Plat extends AnyPlatform,
  E extends Draggable<D, D, Plat> | Droppable<D, D, Plat>,
>(
  register: (dnd: Dnd<D, Plat>, entity: E) => void,
  unregister: (dnd: Dnd<D, Plat>, entity: E) => void,
  entity: E,
  node: PlatformElement<Plat>
): () => void {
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
}

/** Binds the element to a draggable and registers it with its context. */
export function drag<Item, Data, Plat extends AnyPlatform>(
  entity: Draggable<Item, Data, Plat>
): Attachment<PlatformElement<Plat> & EventTarget> {
  return (node) =>
    attachEntity(registerDraggable, unregisterDraggable, entity, node);
}

/**
 * Binds a handle element (apply to several elements for several handles).
 * When any handle is present, `pointerSensor` only starts a drag for
 * pointerdowns inside one of them (instead of ignoring interactive
 * elements anywhere inside the draggable). Handles may live inside or
 * outside the draggable's subtree — sensors bind them directly — and
 * attaching/detaching one rebinds sensors via a `handles` registry
 * event, so late-attached handles work without remounting.
 */
export function dragHandle<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): Attachment<PlatformElement<Plat> & EventTarget> {
  return (node) => {
    const internals = draggable[OWNER][INTERNALS];
    const state = draggable[STATE] as DraggableStateImpl<Item, Data, Plat>;
    state.handles.add(node);
    internals.notifyHandlesChanged(draggable as Draggable<Data, Data, Plat>);
    return () => {
      state.handles.delete(node);
      internals.notifyHandlesChanged(draggable as Draggable<Data, Data, Plat>);
    };
  };
}

/** Binds the element to a droppable and registers it with its context. */
export function drop<Item, Data, Plat extends AnyPlatform>(
  entity: Droppable<Item, Data, Plat>
): Attachment<PlatformElement<Plat> & EventTarget> {
  return (node) =>
    attachEntity(registerDroppable, unregisterDroppable, entity, node);
}

// ── Accessors ──

export function isDragged<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): boolean {
  return (draggable[OWNER][INTERNALS].draggedCounts.get(draggable.id) ?? 0) > 0;
}

export function isOver<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): boolean {
  return (droppable[OWNER][INTERNALS].targetCounts.get(droppable.id) ?? 0) > 0;
}

export function elementOf<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  entity?: Draggable<Item, Data, Plat> | Droppable<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  return entity?.[STATE].element;
}

const EMPTY_HANDLES: ReadonlySet<never> = new Set();

/** All handle elements bound to a draggable (empty when it has none). */
export function handlesOf<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  draggable?: Draggable<Item, Data, Plat>
): ReadonlySet<PlatformElement<Plat>> {
  return draggable?.[STATE].handles ?? EMPTY_HANDLES;
}

/** First bound handle element, if any (see `handlesOf` for all handles). */
export function handleOf<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  draggable?: Draggable<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  return draggable?.[STATE].handles.values().next().value;
}

/** Live payload of a draggable, as a read-only view (same view drop delivers). */
export function payloadOf<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  draggable?: Draggable<Item, Data, Plat>
): DeepReadonly<Item> | undefined {
  return draggable?.[STATE].options.data?.() as DeepReadonly<Item> | undefined;
}

/**
 * Whether targeting would consider this droppable for that draggable
 * right now: the droppable has an element attached in its platform's
 * tree (`Platform.isAttached`), it is enabled, and its `accepts`
 * predicate (default: always) passes. This is the eligibility check
 * targeting applies before measuring — the hit test itself depends
 * on the pointer position and is not included.
 */
export function accepts<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>,
  draggable: Draggable<Item, Data, Plat>
): boolean {
  const droppableState = droppable[STATE];
  const element = droppableState.element;
  return (
    element !== undefined &&
    !(droppableState.options.disabled?.() ?? false) &&
    // Called as a method on the platform object (`this` preserved).
    droppable[OWNER][PLATFORM].isAttached(element) &&
    (droppableState.options.accepts?.(draggable) ?? true)
  );
}

// ── Disabled state ──

/** Disabled state, evaluated lazily from the entity's options on every call. */
export function isDisabled<Item, Data, Plat extends AnyPlatform = AnyPlatform>(
  entity?: Draggable<Item, Data, Plat> | Droppable<Item, Data, Plat>
): boolean {
  return entity?.[STATE].options.disabled?.() ?? false;
}
