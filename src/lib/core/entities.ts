import { untrack } from 'svelte';

import { PACKAGE_NAME } from '../constants.ts';
import type { CollisionDetector } from '../helpers/collision.ts';
import type { DragModifier } from '../helpers/modifiers.ts';
import { draggables, subscribeRegistry } from './dnd.ts';
import type { Dnd, Unsubscribe } from './dnd.ts';
import { OWNER, PLATFORM, STATE } from './internals.ts';
import type { DragOperation } from './operations.svelte.ts';
import type { AnyPlatform, NativeEvent, PlatformElement } from './platform.ts';
import {
  notifyHandlesChanged,
  registerDraggable,
  registerDroppable,
  registerHandle,
  unregisterDraggable,
  unregisterDroppable,
  unregisterHandle,
} from './state.ts';

// ── Entities ──

/** Context handed to draggable hooks. */
export interface DraggableHookContext<Item, Data, Plat extends AnyPlatform> {
  draggable: Draggable<Item, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/** `DraggableHookContext` plus the native pointer event that caused the move, if any. */
export interface DraggableMoveContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DraggableHookContext<Item, Data, Plat> {
  event?: NativeEvent;
}

/**
 * Drop-time context. `data` is the live value from the source's `data()`
 * provider (by reference, not cloned).
 */
export interface DraggableBeforeDropContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DraggableHookContext<Item, Data, Plat> {
  data: Item;
}

/** Context handed to droppable hooks (`draggable` is the dragged source). */
export interface DroppableHookContext<Item, Data, Plat extends AnyPlatform> {
  droppable: Droppable<Item, Data, Plat>;
  draggable: Draggable<Item, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/** `DroppableHookContext` plus the native pointer event that caused the move, if any. */
export interface DroppableMoveContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DroppableHookContext<Item, Data, Plat> {
  event?: NativeEvent;
}

/**
 * Drop-time droppable context. `data` is the live value from the accepted
 * source (by reference, not cloned).
 */
export interface DroppableDropContext<
  Item,
  Accepted,
  Data,
  Plat extends AnyPlatform,
> {
  data: Accepted;
  droppable: Droppable<Item, Data, Plat>;
  draggable: Draggable<Accepted, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/**
 * The `data` option shape: required unless `Item` may be `undefined`. The
 * provider is read lazily at drop time and passed by reference.
 */
export type DraggableDataOption<Item> = undefined extends Item
  ? {
      /** Optional for drag-only sources; drop hooks then receive `undefined`. */
      data?: () => Item;
    }
  : {
      /** Lazy payload provider, read at drop time. */
      data: () => Item;
    };

/** Options for a draggable. */
export type DraggableOptions<Item, Data, Plat extends AnyPlatform> = {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  /**
   * Disabled state as a lazy reader, evaluated on every check. A bare
   * boolean is not accepted because it would freeze at creation time.
   */
  disabled?: () => boolean;
  /** Per-draggable modifiers, applied after context-level ones. */
  modifiers?: DragModifier[];
  /** Called after the operation starts. Snapshot state here if needed. */
  onStart?(ctx: DraggableHookContext<Item, Data, Plat>): void;
  /** Called on every move of this drag, after target hooks. */
  onMove?(ctx: DraggableMoveContext<Item, Data, Plat>): void;
  /**
   * Called on a successful drop after `beforeDrop` passes and before the
   * target's `onDrop` — e.g. to unmount the source from its old parent.
   * `ctx.data` is the live value from the source's `data()` provider.
   * Pending Svelte updates from here are not flushed before `onDrop`;
   * call `flushSync()` or capture geometry earlier if needed.
   */
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Item, Data, Plat>): void;
} & DraggableDataOption<Item>;

/**
 * `Item` is the payload this droppable works with; `Accepted` narrows it
 * via `accepts` for `onDrop`.
 */
export interface DropHooks<
  Item,
  Accepted extends Item,
  Data,
  Plat extends AnyPlatform,
> {
  onEnter?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  onMove?(ctx: DroppableMoveContext<Item, Data, Plat>): void;
  onLeave?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  /**
   * Called when the drag is dropped on this target, after the source's
   * `onBeforeDrop` (whose state mutations are visible). Pending Svelte
   * updates are not flushed first, so DOM geometry may still be
   * pre-mutation: capture geometry earlier or call `flushSync()` from
   * `svelte` before measuring.
   */
  onDrop?(ctx: DroppableDropContext<Item, Accepted, Data, Plat>): void;
}

export interface DroppableOptions<
  Item,
  Accepted extends Item,
  Data,
  Plat extends AnyPlatform,
> extends DropHooks<Item, Accepted, Data, Plat> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  accepts?(
    draggable: Draggable<Item, Data, Plat>
  ): draggable is Draggable<Accepted, Data, Plat>;
  /** Defaults to `rectContains`. A `null` score is a miss. */
  detect?: CollisionDetector;
  /**
   * Resolution priority (default `0`): higher wins before scores are
   * compared (e.g. give containers higher priority than their items).
   */
  priority?: number;
  /** Disabled state: see `DraggableOptions.disabled`. */
  disabled?: () => boolean;
}

/**
 * Internal entity state. A descriptor is a pure options holder created by
 * a factory; active attachment state (element, handles) lives on the
 * context and is keyed by id.
 */
export interface StoredDraggableOptions<Data, Plat extends AnyPlatform> {
  id: string;
  disabled?: () => boolean;
  modifiers?: DragModifier[];
  onStart?(ctx: DraggableHookContext<Data, Data, Plat>): void;
  onMove?(ctx: DraggableMoveContext<Data, Data, Plat>): void;
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Data, Data, Plat>): void;
  data?: () => Data;
}

export interface DraggableEntityState<Item, Data, Plat extends AnyPlatform> {
  readonly kind: 'draggable';
  options: StoredDraggableOptions<Data, Plat>;
  /** Typed lazy payload reader (covariant in `Item`); `payloadOf` reads this. */
  readonly data: (() => Item) | undefined;
}

export interface DroppableEntityState<Data, Plat extends AnyPlatform> {
  readonly kind: 'droppable';
  /**
   * Stored with the context payload type: the droppable's narrower `Item`
   * and `Accepted` exist only in the factory's option types (driving
   * callback inference); at runtime targeting narrows before drop delivery.
   */
  options: DroppableOptions<Data, Data, Data, Plat>;
}

/**
 * A draggable entity. `Item` is its payload type (a narrower subtype of
 * the context's `Data` when they differ); `Plat` is the context's platform.
 *
 * Entities are pure descriptors: registration happens when the `drag`
 * attachment binds an element (replacing any descriptor with the same id).
 * Detaching unregisters it; there is no entity disposal.
 */
declare const DRAGGABLE_ITEM: unique symbol;

export interface Draggable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the draggable's payload type. */
  readonly [DRAGGABLE_ITEM]?: Item;
  readonly id: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: DraggableEntityState<Item, Data, Plat>;
}

/**
 * A droppable entity. `Item` is the payload type it works with (usually
 * the context's `Data`; see `Draggable`).
 */
declare const DROPPABLE_ITEM: unique symbol;

export interface Droppable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the droppable's item type. */
  readonly [DROPPABLE_ITEM]?: Item;
  readonly id: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: DroppableEntityState<Data, Plat>;
}

/** A draggable or droppable entity sharing the same payload and platform types. */
export type Entity<Item, Data, Plat extends AnyPlatform> =
  | Draggable<Item, Data, Plat>
  | Droppable<Item, Data, Plat>;

// ── Attachment types ──

/**
 * Attachment callback shape accepted by `{@attach}`. Unlike Svelte's
 * `Attachment`, `El` is not constrained to `EventTarget`, so element
 * nodes of a custom renderer can be bound directly.
 */
export type EntityAttachment<El> = (element: El) => void | (() => void);

// ── Collision detection ──

/**
 * One scored droppable from `collisions()`. Ranking is by `priority`
 * (higher first), then `score` (lower first), then registration order —
 * the same order the default resolver picks its winner in.
 */
export interface Collision<Data, Plat extends AnyPlatform> {
  droppable: Droppable<Data, Data, Plat>;
  score: number;
  priority: number;
}

// ── Registry ──

/**
 * Registry changes. Only one node is expected to be live per entity id.
 * Binding a descriptor for an existing id on another node replaces the
 * previous registration and emits `added: true` for the new entity
 * without an `added: false` for the replaced one; track entries by id,
 * not entity identity.
 */
export type RegistryEvent<Data, Plat extends AnyPlatform> =
  | { type: 'draggable'; entity: Draggable<Data, Data, Plat>; added: boolean }
  | { type: 'droppable'; entity: Droppable<Data, Data, Plat>; added: boolean }
  /** A draggable's handle set changed (a `dragHandle` attached/detached). */
  | { type: 'handles'; entity: Draggable<Data, Data, Plat> };

export type RegistryListener<Data, Plat extends AnyPlatform> = (
  event: RegistryEvent<Data, Plat>
) => void;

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
 * Creates a draggable descriptor; registration happens when it is bound
 * with the `drag` attachment. Throws on a disposed context.
 */
export function createDraggable<
  Item extends Data,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, Plat>,
  options: DraggableOptions<Item, Data, Plat>
): Draggable<Item, Data, Plat> {
  const internals = dnd[STATE];
  if (internals.disposed) {
    throw new Error(
      `${PACKAGE_NAME}: cannot create a draggable on a disposed context`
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
 * Creates a droppable descriptor; registration happens when it is bound
 * with the `drop` attachment. Throws on a disposed context.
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
  const internals = dnd[STATE];
  if (internals.disposed) {
    throw new Error(
      `${PACKAGE_NAME}: cannot create a droppable on a disposed context`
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
 * Binds a node and registers the descriptor. A node allows one live
 * attachment per kind (a second throws). Cleanup unregisters only if this
 * attachment's entity is still current.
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
 * A node allows one handle attachment. While any handle is present,
 * `pointerSensor` only starts drags from pointerdowns inside one. Handles
 * may live inside or outside the draggable's subtree; attaching/detaching
 * emits a `handles` registry event so sensors rebind. Handle state is
 * keyed by draggable id and survives descriptor replacement.
 */
export function dragHandle<Item extends Data, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): EntityAttachment<PlatformElement<Plat>> {
  return (node) => {
    const dnd = draggable[OWNER];
    registerHandle(dnd, draggable.id, node);
    notifyHandlesChanged(dnd, draggable);
    return () => {
      // Context disposal clears all runtime state; late attachment cleanup
      // is a no-op and must not notify after teardown.
      const current = dnd[STATE];
      if (current.disposed) {
        return;
      }
      if (unregisterHandle(dnd, draggable.id, node)) {
        notifyHandlesChanged(dnd, draggable);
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
  const internals = draggable[OWNER][STATE];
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
  const internals = droppable[OWNER][STATE];
  return internals.droppables.get(droppable.id)?.[STATE] ?? droppable[STATE];
}

export function isDragged<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): boolean {
  return (draggable[OWNER][STATE].draggedCounts.get(draggable.id) ?? 0) > 0;
}

export function isOver<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): boolean {
  return (droppable[OWNER][STATE].targetCounts.get(droppable.id) ?? 0) > 0;
}

export function elementOf<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  const internals = entity[OWNER][STATE];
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
    draggable[OWNER][STATE].draggableHandles.get(draggable.id) ?? EMPTY_HANDLES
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
 * Whether targeting would consider this droppable for that draggable: it
 * has an attached element, is enabled, and its `accepts` predicate passes.
 * The position-dependent hit test is not included.
 */
export function accepts<Item extends Data, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>,
  draggable: Draggable<Item, Data, Plat>
): boolean {
  const dnd = droppable[OWNER];
  const internals = dnd[STATE];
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
  const internals = entity[OWNER][STATE];
  const state = entity[STATE];
  if (state.kind === 'draggable') {
    const current = internals.draggables.get(entity.id);
    return (current?.[STATE].options ?? state.options).disabled?.() ?? false;
  }
  const current = internals.droppables.get(entity.id);
  return (current?.[STATE].options ?? state.options).disabled?.() ?? false;
}

/**
 * Shared per-draggable binding lifecycle for sensors: binds every
 * registered draggable, follows registry add/remove and handle changes,
 * rebinds on replacement nodes, and cleans up on disposal. `bindOne` runs
 * per element and may return a per-element cleanup.
 */
export function withDraggableBindings<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  bindOne: (
    draggable: Draggable<unknown, Data, Plat>,
    element: PlatformElement<Plat>
  ) => (() => void) | void
): Unsubscribe {
  // Binding bookkeeping, never read reactively.
  const cleanups = new Map<string, () => void>();
  const boundEls = new Map<string, PlatformElement<Plat>>();
  const boundEntities = new Map<string, Draggable<unknown, Data, Plat>>();

  function unbind(id: string): void {
    // Untracked: cleanups may read reactive state and must not subscribe
    // the effect that triggered the unbind.
    untrack(() => {
      const cleanup = cleanups.get(id);
      if (!cleanup) {
        return;
      }
      cleanups.delete(id);
      boundEls.delete(id);
      boundEntities.delete(id);
      cleanup();
    });
  }

  function bind(draggable: Draggable<unknown, Data, Plat>): void {
    // Untracked: registry notifications fire inside attachment effects, so
    // reading reactive state via bindOne would subscribe those effects to
    // state they write (effect_update_depth_exceeded).
    untrack(() => {
      const el = elementOf(draggable);
      if (!el) {
        return;
      }
      if (cleanups.has(draggable.id)) {
        // Keep the binding only when element and descriptor are unchanged;
        // a replacement descriptor needs fresh listener closures.
        if (
          boundEls.get(draggable.id) === el &&
          boundEntities.get(draggable.id) === draggable
        ) {
          return;
        }
        unbind(draggable.id);
      }
      const cleanup = bindOne(draggable, el);
      boundEls.set(draggable.id, el);
      boundEntities.set(draggable.id, draggable);
      cleanups.set(draggable.id, cleanup ?? (() => {}));
    });
  }

  for (const draggable of draggables(dnd).values()) {
    bind(draggable);
  }

  const unsubscribeRegistry = subscribeRegistry(dnd, (event) => {
    if (event.type === 'handles') {
      // The entity's handle set changed: rebind so per-element listeners
      // and styles follow the current handles. No-ops when unbound.
      unbind(event.entity.id);
      bind(event.entity);
      return;
    }
    if (event.type !== 'draggable') {
      return;
    }
    if (event.added) {
      bind(event.entity);
    } else {
      unbind(event.entity.id);
    }
  });

  return () => {
    unsubscribeRegistry();
    for (const id of [...cleanups.keys()]) {
      unbind(id);
    }
  };
}
