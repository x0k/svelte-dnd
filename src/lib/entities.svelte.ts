import {
  registerDraggable,
  registerDroppable,
  unregisterDraggable,
  unregisterDroppable,
} from './dnd.svelte.ts';
import { INTERNALS, OWNER, PLATFORM, STATE } from './internals.ts';
import type {
  AnyPlatform,
  Dnd,
  Draggable,
  DraggableEntityState,
  DraggableOptions,
  Droppable,
  DroppableEntityState,
  DroppableOptions,
  Entity,
  EntityAttachment,
  PlatformElement,
  StoredDraggableOptions,
} from './model.ts';

class DraggableStateImpl<
  Item,
  Data,
  Plat extends AnyPlatform,
> implements DraggableEntityState<Item, Data, Plat> {
  readonly kind = 'draggable' as const;
  readonly data: (() => Item) | undefined;

  constructor(
    public options: StoredDraggableOptions<Data, Plat>,
    data: (() => Item) | undefined
  ) {
    this.data = data;
  }
}

class DroppableStateImpl<
  Data,
  Plat extends AnyPlatform,
> implements DroppableEntityState<Data, Plat> {
  readonly kind = 'droppable' as const;

  constructor(public options: DroppableOptions<Data, Data, Data, Plat>) {}
}

/**
 * Creates a draggable descriptor. Registration happens only when the
 * returned entity is bound with the `drag` attachment: attaching binds the
 * node, registers the descriptor under `options.id`, and replaces any
 * previously registered descriptor with the same id. The factory does not
 * touch the registry or cache, and descriptors have no disposal lifecycle.
 * Throws on a disposed context.
 */
export function createDraggable<
  Item extends Data,
  Data,
  Plat extends AnyPlatform,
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
  const state = new DraggableStateImpl<Item, Data, Plat>(options, options.data);
  return {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
}

/**
 * Creates a droppable descriptor. Registration happens only when bound
 * with the `drop` attachment (same replacement-by-id semantics as
 * `createDraggable`). Throws on a disposed context.
 */
export function createDroppable<
  Item extends Data,
  Accepted extends Item,
  Data,
  Plat extends AnyPlatform,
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
  const state = new DroppableStateImpl<Data, Plat>(options);
  return {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
}

// ── Attachments ──

/**
 * Attachment factory: binds the node and registers the descriptor. An
 * element can carry at most one live attachment of each kind, so a
 * second attachment to the same node throws instead of replacing the
 * first. Cleanup unregisters only if this attachment's entity is still
 * the one registered on that node.
 */
function createAttachment<
  Data,
  Plat extends AnyPlatform,
  E extends Entity<Data, Data, Plat>,
>(
  register: (
    dnd: Dnd<Data, Plat>,
    entity: E,
    element: PlatformElement<Plat>
  ) => void,
  unregister: (
    dnd: Dnd<Data, Plat>,
    entity: E,
    element: PlatformElement<Plat>
  ) => void
): (entity: E) => EntityAttachment<PlatformElement<Plat>> {
  return (entity) => (node) => {
    const dnd = entity[OWNER];
    register(dnd, entity, node);
    return () => {
      unregister(dnd, entity, node);
    };
  };
}

/** Binds the element to a draggable and registers it with its context. */
export const drag = createAttachment(registerDraggable, unregisterDraggable);

/**
 * Binds a handle element (apply to several elements for several handles).
 * An element can carry at most one live handle attachment; attaching a
 * second one to the same node throws. When any handle is present,
 * `pointerSensor` only starts a drag for pointerdowns inside one of them
 * (instead of ignoring interactive elements anywhere inside the
 * draggable). Handles may live inside or outside the draggable's subtree
 * — sensors bind them directly — and attaching/detaching one rebinds
 * sensors via a `handles` registry event, so late-attached handles work
 * without remounting. Handle state is stored by draggable id and survives
 * descriptor replacement.
 */
export function dragHandle<Item extends Data, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): EntityAttachment<PlatformElement<Plat>> {
  return (node) => {
    const dnd = draggable[OWNER];
    const internals = dnd[INTERNALS];
    internals.addHandle(draggable.id, node);
    internals.notifyHandlesChanged(currentDraggable(draggable));
    return () => {
      // Context disposal clears all runtime state; late attachment cleanup
      // is a no-op and must not notify after teardown.
      const current = dnd[INTERNALS];
      if (current.disposed) {
        return;
      }
      if (current.removeHandle(draggable.id, node)) {
        current.notifyHandlesChanged(currentDraggable(draggable));
      }
    };
  };
}

/** Binds the element to a droppable and registers it with its context. */
export const drop = createAttachment(registerDroppable, unregisterDroppable);

// ── Accessors ──

function currentDraggable<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): Draggable<Item, Data, Plat> {
  const internals = draggable[OWNER][INTERNALS];
  // The registry is keyed by id and stores the base payload type; a
  // replacement descriptor for the same id is assumed to carry the same
  // item type at the call site that asked for this `Item`.
  return (
    (internals.draggables.get(draggable.id) as
      | Draggable<Item, Data, Plat>
      | undefined) ?? draggable
  );
}

function currentDroppableState<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): DroppableEntityState<Data, Plat> {
  const internals = droppable[OWNER][INTERNALS];
  return internals.droppables.get(droppable.id)?.[STATE] ?? droppable[STATE];
}

export function isDragged<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): boolean {
  return (draggable[OWNER][INTERNALS].draggedCounts.get(draggable.id) ?? 0) > 0;
}

export function isOver<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): boolean {
  return (droppable[OWNER][INTERNALS].targetCounts.get(droppable.id) ?? 0) > 0;
}

export function elementOf<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  const internals = entity[OWNER][INTERNALS];
  const state = entity[STATE];
  return state.kind === 'draggable'
    ? internals.draggableElements.get(entity.id)
    : internals.droppableElements.get(entity.id);
}

const EMPTY_HANDLES: ReadonlySet<never> = new Set();

/** All handle elements bound to a draggable (empty when it has none). */
export function handlesOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): ReadonlySet<PlatformElement<Plat>> {
  return (
    draggable[OWNER][INTERNALS].draggableHandles.get(draggable.id) ??
    EMPTY_HANDLES
  );
}

/** First bound handle element, if any (see `handlesOf` for all handles). */
export function handleOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  return handlesOf(draggable).values().next().value;
}

/** Live payload of a draggable (the same value drop delivers). */
export function payloadOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): Item | undefined {
  return currentDraggable(draggable)[STATE].data?.();
}

/**
 * Whether targeting would consider this droppable for that draggable
 * right now: the droppable has an element attached in its platform's
 * tree (`Platform.isAttached`), it is enabled, and its `accepts`
 * predicate (default: always) passes. This is the eligibility check
 * targeting applies before measuring — the hit test itself depends
 * on the pointer position and is not included.
 */
export function accepts<Item extends Data, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>,
  draggable: Draggable<Item, Data, Plat>
): boolean {
  const dnd = droppable[OWNER];
  const internals = dnd[INTERNALS];
  const element = internals.droppableElements.get(droppable.id);
  if (element === undefined) {
    return false;
  }
  const options = currentDroppableState(droppable).options;
  return (
    !(options.disabled?.() ?? false) &&
    // Called as a method on the platform object (`this` preserved).
    dnd[PLATFORM].isAttached(element) &&
    (options.accepts?.(currentDraggable(draggable)) ?? true)
  );
}

// ── Disabled state ──

/** Disabled state, evaluated lazily from the entity's options on every call. */
export function isDisabled<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): boolean {
  const internals = entity[OWNER][INTERNALS];
  const state = entity[STATE];
  if (state.kind === 'draggable') {
    const current = internals.draggables.get(entity.id);
    return (current?.[STATE].options ?? state.options).disabled?.() ?? false;
  }
  const current = internals.droppables.get(entity.id);
  return (current?.[STATE].options ?? state.options).disabled?.() ?? false;
}
