import { untrack } from 'svelte';

import {
  rectContains,
  type CollisionDetector,
  type CollisionInput,
  type Rect,
} from '../helpers/collision.js';
import type { DragModifier } from '../helpers/modifiers.js';
import { draggables, subscribe } from './dnd.js';
import type { Dnd, Unsubscribe } from './dnd.js';
import { subscribeHandles } from './handles.js';
import type { DragOperation } from './operations.svelte.js';
import type { AnyPlatform, NativeEvent, PlatformElement } from './platform.js';
import { asRuntime, type DndRuntime } from './runtime.js';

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
      /** Lazy payload provider `() => Item`. Required unless the payload type includes `undefined`; optional for drag-only sources, whose drop hooks receive `undefined`. Read when needed and passed by reference to drop hooks. */
      data?: () => Item;
    }
  : {
      /** Lazy payload provider `() => Item`. Required unless the payload type includes `undefined`; optional for drag-only sources, whose drop hooks receive `undefined`. Read when needed and passed by reference to drop hooks. */
      data: () => Item;
    };

/** Draggable behavior options, independent of the payload provider. */
export interface DraggableOptionsBase<Item, Data, Plat extends AnyPlatform> {
  /** Stable id within the context (registry/operations key on it). Required. */
  id: string;
  /**
   * Disabled state as a lazy reader `() => boolean`, evaluated whenever
   * eligibility is checked. A bare boolean is not accepted because it would
   * freeze at creation time.
   */
  disabled?: () => boolean;
  /** Per-draggable move modifiers, applied after context modifiers. */
  modifiers?: DragModifier[];
  /** Per-entity hook. Called after the operation starts. Snapshot state here if needed. */
  onStart?(ctx: DraggableHookContext<Item, Data, Plat>): void;
  /** Per-entity hook. Called on every move of this drag, after target hooks. */
  onMove?(ctx: DraggableMoveContext<Item, Data, Plat>): void;
  /**
   * Per-entity hook. Called on a successful drop after `beforeDrop` passes
   * and before the target's `onDrop` — e.g. to unmount the source from its
   * old parent. `ctx.data` is the live value from the source's `data()`
   * provider. Pending Svelte updates from here are not flushed before
   * `onDrop`; call `flushSync()` or capture geometry earlier if needed.
   */
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Item, Data, Plat>): void;
}

/** Options for a draggable. */
export type DraggableOptions<
  Item,
  Data,
  Plat extends AnyPlatform,
> = DraggableOptionsBase<Item, Data, Plat> & DraggableDataOption<Item>;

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
  /** Per-entity hook. Called when the dragged source enters this target. */
  onEnter?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  /** Per-entity hook. Called when the dragged source moves over this target. */
  onMove?(ctx: DroppableMoveContext<Item, Data, Plat>): void;
  /** Per-entity hook. Called when the dragged source leaves this target. */
  onLeave?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  /**
   * Per-entity hook. Called when the drag is dropped on this target, after the
   * source's `onBeforeDrop` (whose state mutations are visible). Pending
   * Svelte updates are not flushed first, so DOM geometry may still be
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
  /** Stable id within the context (registry/operations key on it). Required. */
  id: string;
  /** Optional predicate deciding which draggables may target this droppable. Can be a type guard to narrow `data` in `onDrop`. */
  accepts?(
    draggable: Draggable<Item, Data, Plat>
  ): draggable is Draggable<Accepted, Data, Plat>;
  /** Collision detector. A `null` score is a miss. @default rectContains */
  detect?: CollisionDetector;
  /**
   * Resolution priority. Higher wins before detector scores are compared
   * (e.g. give containers higher priority than their items). @default 0
   */
  priority?: number;
  /** Lazy reader `() => boolean`. Evaluated whenever eligibility is checked. */
  disabled?: () => boolean;
}

/**
 * A draggable entity. `Item` is its payload type (a narrower subtype of
 * the context's `Data` when they differ); `Plat` is the context's platform.
 *
 * Entities are pure descriptors: registration happens when the `drag`
 * attachment binds an element (replacing any descriptor with the same id).
 * Detaching unregisters it; there is no entity disposal.
 */
/**
 * Type-only carrier for an entity/operation record: invariant in `Data`.
 * `Plat` is carried by a method to stay bivariant, matching `Dnd`'s
 * platform-capability checks over the self-referential platform type.
 */
export interface RecordBrand<Data, Plat extends AnyPlatform> {
  /** Phantom self-map: makes `Data` invariant so contexts cannot mix payload types. */
  readonly data: (data: Data) => Data;
  /**
   * Phantom method: method parameters are checked bivariantly even under
   * `strictFunctionTypes`. A property (`readonly platform: Plat`) would be
   * covariant and recurse through `Dnd`'s platform brand.
   */
  platform(platform: Plat): void;
}

/** Type-only sentinel for a draggable record. Erased at runtime. */
declare const DRAGGABLE_BRAND: unique symbol;
declare const DRAGGABLE_ITEM: unique symbol;

export interface Draggable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the draggable's payload type. */
  readonly [DRAGGABLE_ITEM]?: Item;
  /** Type-only sentinel carrying the context types; never present at runtime. */
  readonly [DRAGGABLE_BRAND]: RecordBrand<Data, Plat>;
  readonly id: string;
}

/**
 * A droppable entity. `Item` is the payload type it works with (usually
 * the context's `Data`; see `Draggable`).
 */
/** Type-only sentinel for a droppable record. Erased at runtime. */
declare const DROPPABLE_BRAND: unique symbol;
declare const DROPPABLE_ITEM: unique symbol;

export interface Droppable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the droppable's item type. */
  readonly [DROPPABLE_ITEM]?: Item;
  /** Type-only sentinel carrying the context types; never present at runtime. */
  readonly [DROPPABLE_BRAND]: RecordBrand<Data, Plat>;
  readonly id: string;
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

export class DraggableImpl<
  Item,
  Data,
  Plat extends AnyPlatform,
> implements Draggable<Item, Data, Plat> {
  readonly id: string;
  declare readonly [DRAGGABLE_BRAND]: RecordBrand<Data, Plat>;
  readonly #owner: DndRuntime<Data, Plat>;
  /**
   * The original options object, kept live: properties are read on demand so
   * getter-based reactive options work without snapshotting at creation.
   */
  readonly #options: DraggableOptions<Item, Data, Plat>;

  constructor(
    id: string,
    owner: DndRuntime<Data, Plat>,
    options: DraggableOptions<Item, Data, Plat>
  ) {
    this.id = id;
    this.#owner = owner;
    this.#options = options;
  }

  get owner(): DndRuntime<Data, Plat> {
    return this.#owner;
  }

  get disabled(): boolean {
    return this.#options.disabled?.() ?? false;
  }

  get modifiers(): readonly DragModifier[] {
    return this.#options.modifiers ?? [];
  }

  /**
   * Reads the payload lazily through the live options object (covariant in
   * `Item`); `payloadOf` reads this. The factory requires a provider unless
   * `Item` includes `undefined`, so an absent provider is representable by
   * `Item` itself.
   */
  data(): Item {
    return this.#options.data?.() as Item;
  }

  start(op: DragOperation<Data, Plat>): void {
    this.#options.onStart?.({ draggable: this, op });
  }

  move(op: DragOperation<Data, Plat>, event: NativeEvent): void {
    this.#options.onMove?.({ draggable: this, op, event });
  }

  beforeDrop(data: Item, op: DragOperation<Data, Plat>): void {
    this.#options.onBeforeDrop?.({ data, draggable: this, op });
  }
}

export class DroppableImpl<
  Item,
  Data,
  Plat extends AnyPlatform,
> implements Droppable<Item, Data, Plat> {
  readonly id: string;
  declare readonly [DROPPABLE_BRAND]: RecordBrand<Data, Plat>;
  readonly #owner: DndRuntime<Data, Plat>;
  /**
   * Stored with the context payload type: the droppable's narrower `Item`
   * and `Accepted` exist only in the factory's option types (driving
   * callback inference); at runtime targeting narrows before drop delivery.
   */
  readonly #options: DroppableOptions<Data, Data, Data, Plat>;

  constructor(
    id: string,
    owner: DndRuntime<Data, Plat>,
    options: DroppableOptions<Data, Data, Data, Plat>
  ) {
    this.id = id;
    this.#owner = owner;
    this.#options = options;
  }

  get owner(): DndRuntime<Data, Plat> {
    return this.#owner;
  }

  get disabled(): boolean {
    return this.#options.disabled?.() ?? false;
  }

  get priority(): number {
    return this.#options.priority ?? 0;
  }

  accepts(draggable: Draggable<Data, Data, Plat>): boolean {
    return this.#options.accepts?.(draggable) ?? true;
  }

  detect(input: CollisionInput, rect: Rect): number | null {
    return (this.#options.detect ?? rectContains)(input, rect);
  }

  enter(
    draggable: Draggable<Data, Data, Plat>,
    op: DragOperation<Data, Plat>
  ): void {
    this.#options.onEnter?.({
      droppable: this,
      draggable,
      op,
    });
  }

  move(
    draggable: Draggable<Data, Data, Plat>,
    op: DragOperation<Data, Plat>,
    event: NativeEvent
  ): void {
    this.#options.onMove?.({
      droppable: this,
      draggable,
      op,
      event,
    });
  }

  leave(
    draggable: Draggable<Data, Data, Plat>,
    op: DragOperation<Data, Plat>
  ): void {
    this.#options.onLeave?.({
      droppable: this,
      draggable,
      op,
    });
  }

  drop(
    data: Data,
    draggable: Draggable<Data, Data, Plat>,
    op: DragOperation<Data, Plat>
  ): void {
    this.#options.onDrop?.({
      data,
      droppable: this,
      draggable,
      op,
    });
  }
}

/** Internal: downcasts an opaque draggable to its implementation. */
export function asDraggable<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): DraggableImpl<Item, Data, Plat> {
  return draggable as DraggableImpl<Item, Data, Plat>;
}

/** Internal: downcasts an opaque droppable to its implementation. */
export function asDroppable<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): DroppableImpl<Item, Data, Plat> {
  return droppable as DroppableImpl<Item, Data, Plat>;
}

/** Internal: downcasts an opaque entity to its implementation. */
export function asEntity<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): DraggableImpl<Item, Data, Plat> | DroppableImpl<Item, Data, Plat> {
  return entity as
    | DraggableImpl<Item, Data, Plat>
    | DroppableImpl<Item, Data, Plat>;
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
  const runtime = asRuntime(dnd);
  runtime.assertAlive('create a draggable');
  return new DraggableImpl<Item, Data, Plat>(options.id, runtime, options);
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
  const runtime = asRuntime(dnd);
  runtime.assertAlive('create a droppable');
  return new DroppableImpl<Item, Data, Plat>(options.id, runtime, options);
}

// ── Attachments ──

/** Registers a draggable on an element. One live `drag` attachment per element. */
export function drag<Item extends Data, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): EntityAttachment<PlatformElement<Plat>> {
  return (node) => {
    const runtime = asDraggable(draggable).owner;
    untrack(() => {
      runtime.addDraggable(draggable, node);
    });
    return () => {
      untrack(() => {
        runtime.removeDraggable(draggable, node);
      });
    };
  };
}

/** Registers a droppable on an element. One live `drop` attachment per element. */
export function drop<Item extends Data, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): EntityAttachment<PlatformElement<Plat>> {
  return (node) => {
    const runtime = asDroppable(droppable).owner;
    untrack(() => {
      runtime.addDroppable(droppable, node);
    });
    return () => {
      untrack(() => {
        runtime.removeDroppable(droppable, node);
      });
    };
  };
}

// ── Accessors ──

/** Reactive `true` while any active operation uses this source. */
export function isDragged<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): boolean {
  return asDraggable(draggable).owner.isDragged(draggable.id);
}

/** Reactive `true` while any active operation targets this droppable. */
export function isOver<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): boolean {
  return asDroppable(droppable).owner.isOver(droppable.id);
}

/** The element currently attached to an entity. */
export function elementOf<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  return asEntity(entity).owner.elementOf(entity);
}

/** Reads the source's live `data()` payload (the same value drop delivers). */
export function payloadOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): Item {
  const current = asDraggable(draggable).owner.currentDraggable(draggable);
  return asDraggable(current).data();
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
  return asDroppable(droppable).owner.isEligible(droppable, draggable);
}

// ── Disabled state ──

/** Reads the entity's current lazy `disabled` option on every call. */
export function isDisabled<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): boolean {
  return asEntity(entity).owner.isDisabled(entity);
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
    draggable: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ) => (() => void) | void
): Unsubscribe {
  // Binding bookkeeping, never read reactively.
  const cleanups = new Map<string, () => void>();
  const boundEls = new Map<string, PlatformElement<Plat>>();
  const boundEntities = new Map<string, Draggable<Data, Data, Plat>>();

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

  function bind(draggable: Draggable<Data, Data, Plat>): void {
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

  const offHandles = subscribeHandles(dnd, (entity) => {
    // The entity's handle set changed: rebind so per-element listeners
    // and styles follow the current handles. No-ops when unbound.
    unbind(entity.id);
    bind(entity);
  });
  const offDraggable = subscribe(dnd, 'draggable', (event) => {
    if (event.added) {
      bind(event.entity);
    } else {
      unbind(event.entity.id);
    }
  });

  return () => {
    offHandles();
    offDraggable();
    for (const id of [...cleanups.keys()]) {
      unbind(id);
    }
  };
}
