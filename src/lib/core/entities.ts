import { untrack } from 'svelte';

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
 * Drop-time context. `data` is the live value returned by the source's
 * `data()` provider (passed by reference, not cloned); it includes
 * `undefined` only when the item type itself does.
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
 * Drop-time droppable context; `data` is the live value from the accepted
 * source (passed by reference, not cloned). It includes `undefined` only
 * when `Accepted` itself does.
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
 * The `data` option shape for a draggable: required when `Item` cannot
 * be `undefined`, optional when it can.
 */
export type DraggableDataOption<Item> = undefined extends Item
  ? {
      /**
       * Lazy payload provider, read at drop time and passed by reference to
       * drop hooks and the `drop` monitor event. Optional for drag-only
       * sources whose `Item` includes `undefined`; drop hooks then receive
       * `undefined`.
       */
      data?: () => Item;
    }
  : {
      /**
       * Lazy payload provider, read at drop time and passed by reference to
       * drop hooks and the `drop` monitor event.
       */
      data: () => Item;
    };

/**
 * Options for a draggable. `data` is required when `Item` cannot be
 * `undefined`, and optional when it can; drop hooks receive
 * `undefined` for payloads that allow it.
 */
export type DraggableOptions<Item, Data, Plat extends AnyPlatform> = {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  /**
   * Disabled state as a lazy reader, evaluated on every check (symmetric
   * with `data`): `disabled: () => item.locked` stays live without
   * recreating the entity. A bare boolean is deliberately not accepted —
   * it would silently freeze at creation time.
   */
  disabled?: () => boolean;
  /** Per-draggable modifiers, applied after context-level ones. */
  modifiers?: DragModifier[];
  /** Called after the operation starts. Snapshot state here if needed. */
  onStart?(ctx: DraggableHookContext<Item, Data, Plat>): void;
  /** Called on every move of this drag, after target hooks. */
  onMove?(ctx: DraggableMoveContext<Item, Data, Plat>): void;
  /**
   * Called on a successful drop, after `beforeDrop` prevention has passed
   * and before the target's `onDrop` runs — e.g. to unmount the source
   * node from its old parent. `ctx.data` is the live value returned by the
   * source's `data()` provider.
   *
   * Pending Svelte updates produced here (such as removing the source from
   * its parent) are not flushed before the target's `onDrop` runs: state
   * mutations are visible to `onDrop`, but the DOM is not updated until
   * Svelte's normal flush. Call `flushSync()` from `svelte` yourself if
   * `onDrop` needs post-removal/reflowed DOM geometry, or capture geometry
   * earlier (`onEnter`/`onMove`, keyed by `op`).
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
   * Called when the drag is dropped on this target. Runs after the source's
   * `onBeforeDrop` (so state mutations from it are visible), but the library
   * does not flush pending Svelte updates first, so the DOM may still show
   * the pre-mutation layout here. If drop geometry is computed from DOM
   * rects, capture it earlier (for example in `onEnter`/`onMove`, keyed by
   * `op`) instead of remeasuring in `onDrop`, or call `flushSync()` from
   * `svelte` yourself before measuring (it flushes all pending updates).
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
   * compared. This is the nesting knob — give a container droppable a
   * higher priority than the items inside it so it deterministically
   * wins wherever both hit, instead of encoding that in detector scores.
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
 * A draggable entity. `Item` is its payload type; `Data` is the owning
 * context's payload type. They are usually the same — `Item` differs only
 * when a draggable carries a narrower subtype than the context union.
 * `Plat` is the owning context's platform type.
 *
 * Entities are pure descriptors: registration happens only when the
 * `drag` attachment binds an element (which also replaces any previously
 * registered descriptor with the same id). There is no entity disposal —
 * detaching the attachment unregisters it, and the descriptor itself
 * holds no context lifecycle state.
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
 * the context's `Data` — see `Draggable`).
 *
 * Entities are pure descriptors: registration happens only when the
 * `drop` attachment binds an element (which also replaces any previously
 * registered descriptor with the same id). There is no entity disposal —
 * detaching the attachment unregisters it.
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

// ── Attachments ──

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
  const internals = dnd[STATE];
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
  const internals = dnd[STATE];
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
 * Shared per-draggable binding lifecycle for sensors: binds every currently
 * registered draggable, follows registry add/remove, rebinds when a
 * replacement node attaches or the entity's handles change, and cleans
 * everything up on disposal.
 * `bindOne` runs per element and may return a per-element cleanup.
 *
 * Shared helper so sensor plugins don't each re-implement bind/unbind
 * bookkeeping.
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
    // Untracked: cleanups may read entity state (element/handles) and must
    // not subscribe whatever reactive context triggered the unbind (e.g. an
    // attachment effect) to that state.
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
    // Untracked: registry notifications fire synchronously from the
    // `drag`/`dragHandle` attachments (i.e. inside their effects), so
    // reading `elementOf`/`handlesOf` (via `bindOne`) here would subscribe
    // those effects to the very state the attachments write — an
    // effect_update_depth_exceeded loop.
    untrack(() => {
      const el = elementOf(draggable);
      if (!el) {
        return;
      }
      if (cleanups.has(draggable.id)) {
        // Already bound: keep it only if both the current element and the
        // current entity descriptor are unchanged. Reattaching a replacement
        // descriptor on the same node still needs to refresh the listener
        // closures that captured the old descriptor/options.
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
