import type { INTERNALS, OP_DND, OP_STATE, OWNER, STATE } from './internals.ts';

// ── Geometry ──

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Shape = {
  left: number;
  top: number;
  width: number;
  height: number;
};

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

export interface CollisionInput {
  point: Point;
  shape: Shape;
}

/** Returns a score (lower is better) or `null` when there is no hit. */
export type CollisionDetector = (
  input: CollisionInput,
  rect: DOMRect
) => number | null;

/** One scored droppable from `collisions()`. */
export interface Collision<Data = unknown> {
  droppable: Droppable<Data, Data>;
  score: number;
}

// ── Entities ──

export interface DraggableOptions<Item> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  /** Lazy payload provider, read at drop time and delivered as a `DeepReadonly` view. */
  data?: () => Item | undefined;
  /**
   * Disabled state, read lazily on every check. For reactive control define
   * a getter on your options object (`get disabled() { … }`) backed by your
   * own state, or mutate this field on the retained options object.
   */
  disabled?: boolean;
  /** Per-draggable modifiers, applied after context-level ones. */
  modifiers?: DragModifier[];
  /** Called after the operation starts. Snapshot state here if needed. */
  onStart?(draggable: Draggable<Item>, op: DragOperation): void;
  /** Called on every move of this drag, after target hooks. */
  onMove?(
    draggable: Draggable<Item>,
    op: DragOperation,
    event?: PointerEvent
  ): void;
  /**
   * Called on a successful drop, after `beforeDrop` prevention has passed
   * and before the target's `onDrop` runs — e.g. to unmount the source
   * node from its old parent. `data` is the live payload as a read-only view.
   */
  onBeforeDrop?(
    data: DeepReadonly<Item> | undefined,
    draggable: Draggable<Item>,
    op: DragOperation
  ): void;
}

/**
 * `Item` is the payload this droppable works with; `Accepted` narrows it
 * via `accepts` for `onDrop` (defaults to `Item`).
 */
export interface DropHooks<Item, Accepted extends Item = Item> {
  onEnter?(draggable: Draggable<Item>, op: DragOperation): void;
  onMove?(
    draggable: Draggable<Item>,
    op: DragOperation,
    event?: PointerEvent
  ): void;
  onLeave?(draggable: Draggable<Item>, op: DragOperation): void;
  onDrop?(
    data: DeepReadonly<Accepted>,
    draggable: Draggable<Accepted>,
    op: DragOperation
  ): void;
}

export interface DroppableOptions<
  Item,
  Accepted extends Item = Item,
> extends DropHooks<Item, Accepted> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  accepts?(draggable: Draggable<Item>): draggable is Draggable<Accepted>;
  /** Defaults to `rectContains`. A `null` score is a miss. */
  detect?: CollisionDetector;
  /** Disabled state: see `DraggableOptions.disabled`. */
  disabled?: boolean;
}

/**
 * Internal entity state. Options are kept by reference and read lazily, so
 * getters on a consumer-supplied options object stay live.
 */
export interface DraggableEntityState<Item> {
  element: HTMLElement | undefined;
  handle: HTMLElement | undefined;
  options: DraggableOptions<Item>;
}

export interface DroppableEntityState<Item> {
  element: HTMLElement | undefined;
  options: DroppableOptions<Item>;
}

/**
 * A draggable entity. `Item` is its payload type; `Data` is the owning
 * context's payload type. They are usually the same — `Item` differs only
 * when a draggable carries a narrower subtype than the context union.
 */
export interface Draggable<Item = unknown, Data = unknown> {
  readonly id: string;
  readonly [OWNER]: Dnd<Data>;
  readonly [STATE]: DraggableEntityState<Item>;
}

/**
 * A droppable entity. `Item` is the payload type it works with (usually
 * the context's `Data` — see `Draggable`).
 */
export interface Droppable<Item = unknown, Data = unknown> {
  readonly id: string;
  readonly [OWNER]: Dnd<Data>;
  readonly [STATE]: DroppableEntityState<Item>;
}

// ── Drag operation ──

/**
 * Internal operation state, reached through getter functions. `current` is
 * a live point mutated in place on every move (no per-move allocation);
 * `position()`/`delta()` hand out copies.
 */
export interface OperationState {
  targetId: string | undefined;
  current: { x: number; y: number };
  initial: { x: number; y: number };
  shape: Shape;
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
  | { type: 'droppable'; entity: Droppable<Data, Data>; added: boolean };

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
  event?: Event;
}

/**
 * Rewrites a move point before it is stored and collision-tested.
 * Modifiers run in order: context-level (`createDnd({ modifiers })`) first,
 * then the source draggable's own. `initial` is the activation point.
 */
export type DragModifier = (point: Point, initial: Point) => Point;

export interface TargetResolver<Data> {
  (dnd: Dnd<Data>, op: DragOperation<Data>): Droppable<Data, Data> | undefined;
}

// ── Events ──

export interface DndEventMap<Data> {
  beforeStart: { op: DragOperation<Data>; preventDefault(): void };
  start: { op: DragOperation<Data> };
  move: { op: DragOperation<Data>; event: PointerEvent };
  over: { op: DragOperation<Data>; targetId: string | undefined };
  beforeDrop: { op: DragOperation<Data>; preventDefault(): void };
  drop: { op: DragOperation<Data>; data: DeepReadonly<Data> | undefined };
  cancel: { op: DragOperation<Data> };
  finish: { op: DragOperation<Data>; reason: StopReason };
}

export type DndEventType = keyof DndEventMap<unknown>;

export type DndEvent<Data> = {
  [K in keyof DndEventMap<Data>]: { type: K } & DndEventMap<Data>[K];
}[DndEventType];

export type DndEventHandler<K extends DndEventType, Data> = (
  event: { type: K } & DndEventMap<Data>[K]
) => void;

// ── Plugins ──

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
  subscribeRegistry(listener: RegistryListener<Data>): Unsubscribe;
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
