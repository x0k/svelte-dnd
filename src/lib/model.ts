import type {
  CollisionDetector,
  CollisionInput,
  Point,
  Shape,
} from './helpers/collision.ts';
import type { DragModifier } from './helpers/modifiers.ts';
import type { INTERNALS, OP_DND, OP_STATE, OWNER, STATE } from './internals.ts';

export type {
  CollisionDetector,
  CollisionInput,
  Point,
  Shape,
} from './helpers/collision.ts';
export type { DragModifier } from './helpers/modifiers.ts';

// ── Geometry ──

export interface PositionSnapshot {
  current: Point;
  initial: Point;
}

// ── Lifecycle ──

export type DragStatus = 'idle' | 'dragging';

export type StopReason = 'drop' | 'cancel';

export type Unsubscribe = () => void;

/**
 * Class instances such as `File`, `Blob`, or `Date` have methods, while plain
 * records do not, so this tells them apart at the type level.
 */
type HasMethod<T> = true extends {
  [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? true : false;
}[keyof T]
  ? true
  : false;

/**
 * Recursive read-only view of a payload. Drop payloads are delivered as
 * live `DeepReadonly<T>` views instead of deep clones: identity is
 * preserved and mutation is prevented at compile time. Call
 * `$state.snapshot(...)` yourself in a handler if you need a detached copy.
 *
 * Class instances are kept as-is: payloads can be `File`, `Date`, or any
 * other custom instance, and mapping their members into a plain readonly
 * object would lose their identity and break narrowing and assignment.
 * (Definition aligned with sjsf's `DeepReadonly`.)
 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly unknown[]
    ? T extends readonly [unknown, ...unknown[]] | readonly []
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : ReadonlyArray<DeepReadonly<T[number]>>
    : T extends object
      ? HasMethod<T> extends true
        ? T
        : { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

// ── Collision detection ──

/**
 * One scored droppable from `collisions()`. Ranking is by `priority`
 * (higher first), then `score` (lower first), then registration order —
 * the same order the default resolver picks its winner in.
 */
export interface Collision<Data = unknown> {
  droppable: Droppable<Data, Data>;
  score: number;
  priority: number;
}

// ── Entities ──

/** Context handed to draggable hooks. */
export interface DraggableHookContext<Item, Data> {
  draggable: Draggable<Item, Data>;
  op: DragOperation<Data>;
}

/** `DraggableHookContext` plus the pointer event that caused the move, if any. */
export interface DraggableMoveContext<Item, Data> extends DraggableHookContext<
  Item,
  Data
> {
  event?: PointerEvent;
}

/** Drop-time context: the live payload as a read-only view, if the draggable provides one. */
export interface DraggableBeforeDropContext<
  Item,
  Data,
> extends DraggableHookContext<Item, Data> {
  data: DeepReadonly<Item> | undefined;
}

/** Context handed to droppable hooks (`draggable` is the dragged source). */
export interface DroppableHookContext<Item, Data> {
  droppable: Droppable<Item, Data>;
  draggable: Draggable<Item, Data>;
  op: DragOperation<Data>;
}

/** `DroppableHookContext` plus the pointer event that caused the move, if any. */
export interface DroppableMoveContext<Item, Data> extends DroppableHookContext<
  Item,
  Data
> {
  event?: PointerEvent;
}

/** Drop-time droppable context; `data` matches what the source provided (`undefined` when it provides none). */
export interface DroppableDropContext<Item, Accepted, Data> {
  data: DeepReadonly<Accepted> | undefined;
  droppable: Droppable<Item, Data>;
  draggable: Draggable<Accepted, Data>;
  op: DragOperation<Data>;
}

export interface DraggableOptions<Item, Data = Item> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  /** Lazy payload provider, read at drop time and delivered as a `DeepReadonly` view. */
  data?: () => Item | undefined;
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
  onStart?(ctx: DraggableHookContext<Item, Data>): void;
  /** Called on every move of this drag, after target hooks. */
  onMove?(ctx: DraggableMoveContext<Item, Data>): void;
  /**
   * Called on a successful drop, after `beforeDrop` prevention has passed
   * and before the target's `onDrop` runs — e.g. to unmount the source
   * node from its old parent. `ctx.data` is the live payload as a read-only view.
   */
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Item, Data>): void;
}

/**
 * `Item` is the payload this droppable works with; `Accepted` narrows it
 * via `accepts` for `onDrop` (defaults to `Item`).
 */
export interface DropHooks<Item, Accepted extends Item = Item, Data = Item> {
  onEnter?(ctx: DroppableHookContext<Item, Data>): void;
  onMove?(ctx: DroppableMoveContext<Item, Data>): void;
  onLeave?(ctx: DroppableHookContext<Item, Data>): void;
  onDrop?(ctx: DroppableDropContext<Item, Accepted, Data>): void;
}

export interface DroppableOptions<
  Item,
  Accepted extends Item = Item,
  Data = Item,
> extends DropHooks<Item, Accepted, Data> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  accepts?(
    draggable: Draggable<Item, Data>
  ): draggable is Draggable<Accepted, Data>;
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
 * Internal entity state. `options` is replaced wholesale when the entity
 * is re-created with the same id, and read lazily between re-creations.
 */
export interface DraggableEntityState<Item, Data = Item> {
  element: HTMLElement | undefined;
  handles: ReadonlySet<HTMLElement>;
  options: DraggableOptions<Item, Data>;
}

export interface DroppableEntityState<
  Item,
  Accepted extends Item = Item,
  Data = Item,
> {
  element: HTMLElement | undefined;
  options: DroppableOptions<Item, Accepted, Data>;
}

/**
 * A draggable entity. `Item` is its payload type; `Data` is the owning
 * context's payload type. They are usually the same — `Item` differs only
 * when a draggable carries a narrower subtype than the context union.
 */
export interface Draggable<Item = unknown, Data = Item> {
  readonly id: string;
  readonly [OWNER]: Dnd<Data>;
  readonly [STATE]: DraggableEntityState<Item, Data>;
}

/**
 * A droppable entity. `Item` is the payload type it works with (usually
 * the context's `Data` — see `Draggable`).
 */
export interface Droppable<Item = unknown, Data = Item> {
  readonly id: string;
  readonly [OWNER]: Dnd<Data>;
  readonly [STATE]: DroppableEntityState<Item, Item, Data>;
}

// ── Drag operation ──

/**
 * Internal operation state, reached through getter functions. `current` is
 * a live point mutated in place on every move; `positionOf()`/`deltaOf()`
 * hand out copies.
 */
export interface OperationState {
  targetId: string | undefined;
  /** Reentrancy guard: true while `stopDrag` owns this operation. */
  stopping: boolean;
  current: { x: number; y: number };
  initial: { x: number; y: number };
  shape: Shape;
  /** Reusable detector input; `point`/`shape` are the live objects above. */
  detectorInput: CollisionInput;
}

export interface DragOperation<Data = unknown> {
  readonly pointerId: number;
  readonly sourceId: string;
  readonly [OP_DND]: Dnd<Data>;
  readonly [OP_STATE]: OperationState;
}

// ── Registry ──

export type RegistryEvent<Data> =
  | { type: 'draggable'; entity: Draggable<Data, Data>; added: boolean }
  | { type: 'droppable'; entity: Droppable<Data, Data>; added: boolean }
  /** A draggable's handle set changed (a `dragHandle` attached/detached). */
  | { type: 'handles'; entity: Draggable<Data, Data> };

export type RegistryListener<Data> = (event: RegistryEvent<Data>) => void;

// ── Actions ──

export interface StartOperationInit {
  pointerId: number;
  sourceId: string;
  point: Point;
  shape: Shape;
}

export interface StopOperationOptions {
  canceled?: boolean;
  /**
   * The event that caused the stop (e.g. `pointerup`, Escape), forwarded
   * to `drop`/`cancel`/`finish` monitor payloads when present.
   */
  event?: Event;
}

export interface TargetResolver<Data> {
  (dnd: Dnd<Data>, op: DragOperation<Data>): Droppable<Data, Data> | undefined;
}

// ── Events ──

export interface DndEventMap<Data> {
  beforeStart: { op: DragOperation<Data>; preventDefault(): void };
  start: { op: DragOperation<Data> };
  move: { op: DragOperation<Data>; event?: PointerEvent };
  over: { op: DragOperation<Data>; targetId: string | undefined };
  beforeDrop: { op: DragOperation<Data>; preventDefault(): void };
  drop: {
    op: DragOperation<Data>;
    data: DeepReadonly<Data> | undefined;
    event?: Event;
  };
  cancel: { op: DragOperation<Data>; event?: Event };
  finish: { op: DragOperation<Data>; reason: StopReason; event?: Event };
}

export type DndEventType = keyof DndEventMap<unknown>;

export type DndEvent<Data> = {
  [K in keyof DndEventMap<Data>]: { type: K } & DndEventMap<Data>[K];
}[DndEventType];

export type DndEventHandler<K extends DndEventType, Data> = (
  event: { type: K } & DndEventMap<Data>[K]
) => void;

// ── Plugins ──

/**
 * A plugin: called once by `createDnd`, returns its cleanup.
 *
 * Contract: the factory must not throw after acquiring resources unless it
 * cleans them up itself first (setup failure is fatal — earlier plugins are
 * not rolled back), and the returned cleanup must be idempotent and must
 * not throw. Disposal first stops active operations (while the context is
 * still alive, so `finish` handlers can use it during teardown), then marks
 * the context disposed and runs cleanups in plugin order without isolating
 * failures: a throwing hook or cleanup propagates out of `Symbol.dispose`
 * and remaining stop/cleanup work may not run. Plugins own their errors.
 *
 * The same applies to every callback the library invokes synchronously —
 * `subscribe` handlers and entity hooks (`onStart`, `onMove`, `onEnter`,
 * `onDrop`, …) must not throw. The library never catches consumer errors:
 * a throw propagates to the caller of `startDrag`/`moveDrag`/`stopDrag`
 * (for `startDrag`, the operation is already registered at that point, so
 * recover with `stopDrag` or disposal). Error handling for consumer code
 * is the consumer's contract, not embedded compensation in the library.
 */
export type DndPlugin<Data = unknown> = (dnd: Dnd<Data>) => Unsubscribe;

// ── Context ──

/**
 * Internal context state, reached through getter/action functions only.
 * Maps are typed read-only from the outside (the runtime `SvelteMap`s are
 * mutated only by this package) and the mutating operations are methods
 * (bivariant) — together this keeps `Dnd<Data>` assignable to
 * `Dnd<unknown>`, which the getter functions' signatures rely on.
 */
export interface DndInternals<Data> {
  readonly draggables: ReadonlyMap<string, Draggable<Data, Data>>;
  readonly droppables: ReadonlyMap<string, Droppable<Data, Data>>;
  readonly operations: ReadonlyMap<number, DragOperation<Data>>;
  /**
   * Per-source active-operation counts backing `isDragged` (keyed reads,
   * so templates subscribe to one key, not the whole operations map).
   */
  readonly draggedCounts: ReadonlyMap<string, number>;
  /** Per-droppable targeting counts backing `isOver` (refcounted: several
   * operations may target the same droppable). */
  readonly targetCounts: ReadonlyMap<string, number>;
  readonly cleanups: Unsubscribe[];
  readonly modifiers: readonly DragModifier[];
  /** Factory memoization by id (entities of every `Item` shape, hence erased). */
  readonly draggableCache: Map<string, Draggable<unknown, unknown>>;
  readonly droppableCache: Map<string, Droppable<unknown, unknown>>;
  disposed: boolean;
  addDraggable(entity: Draggable<Data, Data>): void;
  removeDraggable(entity: Draggable<Data, Data>): void;
  addDroppable(entity: Droppable<Data, Data>): void;
  removeDroppable(entity: Droppable<Data, Data>): void;
  /** Notifies registry listeners that a draggable's handles changed. */
  notifyHandlesChanged(entity: Draggable<Data, Data>): void;
  subscribeRegistry(listener: RegistryListener<Data>): Unsubscribe;
  /** Whether any handler is registered for `type`. */
  has(type: DndEventType): boolean;
  emit<K extends DndEventType>(event: { type: K } & DndEventMap<Data>[K]): void;
  on<K extends DndEventType>(
    type: K,
    handler: DndEventHandler<K, Data>
  ): Unsubscribe;
  resolveTargetOption(
    dnd: Dnd<Data>,
    op: DragOperation<Data>
  ): Droppable<Data, Data> | undefined;
}

export interface Dnd<Data = unknown> {
  readonly [INTERNALS]: DndInternals<Data>;
  [Symbol.dispose]: () => void;
}

/** Plain-data snapshot of a context, for logging/tests (`inspectDnd`). */
export interface DndSnapshot {
  disposed: boolean;
  status: DragStatus;
  operations: {
    pointerId: number;
    sourceId: string;
    targetId: string | undefined;
    current: Point;
    initial: Point;
  }[];
  draggables: string[];
  droppables: string[];
}
