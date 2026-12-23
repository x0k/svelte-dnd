import type { Point } from '../helpers/collision.js';
import type { DragModifier } from '../helpers/modifiers.js';
import type { Draggable, Droppable } from './entities.js';
import { asRuntime } from './model.js';
import {
  asOperation,
  type CancelReason,
  type DragDriver,
  type DragKind,
  type DragOperation,
  type PointerId,
  type StopReason,
  type TargetResolver,
} from './operations.svelte.js';
import type { AnyPlatform, NativeEvent, Unsubscribe } from './platform.js';
import { DndRuntime } from './runtime.js';

// ── Events ──

export interface DndEventMap<Data, Plat extends AnyPlatform> {
  /** `{ op, preventDefault }` before registration. Call `preventDefault()` to veto the drag start. */
  beforeStart: { op: DragOperation<Data, Plat>; preventDefault(): void };
  /** `{ op }` after the operation is registered. */
  start: { op: DragOperation<Data, Plat> };
  /** `{ op, event? }` after modifiers, before target hooks. */
  move: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  /** `{ op, targetId }` when the resolved target changes. */
  over: { op: DragOperation<Data, Plat>; targetId: string | undefined };
  /** `{ op, preventDefault }` before drop delivery. Call `preventDefault()` to downgrade to a cancel. */
  beforeDrop: { op: DragOperation<Data, Plat>; preventDefault(): void };
  /**
   * `{ op, data, event? }` after a drop is accepted. `data` is the live
   * payload from the source's `data()`.
   */
  drop: {
    op: DragOperation<Data, Plat>;
    data: Data;
    event?: NativeEvent;
  };
  /**
   * `{ op, event?, reason }` when a drag is canceled. `reason` distinguishes
   * an explicit cancel from a release without a target, a `beforeDrop` veto,
   * a missing source, or a throwing source payload.
   */
  cancel: {
    op: DragOperation<Data, Plat>;
    event?: NativeEvent;
    reason: CancelReason;
  };
  /** `{ op, reason: 'drop' | 'cancel', event? }` once the operation has ended. */
  finish: {
    op: DragOperation<Data, Plat>;
    reason: StopReason;
    event?: NativeEvent;
  };
  /**
   * `{ op, event? }` before `refreshDrag` and before drop-time target
   * re-resolution.
   */
  layoutChange: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  /**
   * `{ entity, added }` when a draggable attaches or detaches. Only one node
   * is expected to be live per entity id: binding a descriptor for an
   * existing id on another node replaces the previous registration and emits
   * `added: true` for the new entity without an `added: false` for the
   * replaced one; track entries by id, not entity identity.
   */
  draggable: { entity: Draggable<Data, Data, Plat>; added: boolean };
  /** `{ entity, added }` when a droppable attaches or detaches. */
  droppable: { entity: Droppable<Data, Data, Plat>; added: boolean };
}

export type DndEventType = keyof DndEventMap<unknown, AnyPlatform>;

export type DndEvent<Data, Plat extends AnyPlatform> = {
  [K in keyof DndEventMap<Data, Plat>]: { type: K } & DndEventMap<
    Data,
    Plat
  >[K];
}[DndEventType];

export type DndEventHandler<
  K extends DndEventType,
  Data,
  Plat extends AnyPlatform,
> = (event: { type: K } & DndEventMap<Data, Plat>[K]) => void;

// ── Lifecycle ──

export type DragStatus = 'idle' | 'dragging';

// ── Plugins ──

/**
 * A plugin: called once by `createDnd`, returns its cleanup.
 *
 * `Plat` is the platform capabilities this plugin requires; the plugins
 * array collectively forms the platform type accepted by `createDnd`
 * (e.g. autoscroll requires `AutoscrollPlatform<Plat>`). A plugin factory
 * may return a generic plugin (`<Data, Plat extends AnyPlatform>(dnd:
 * Dnd<Data, Req<Plat>>) => Unsubscribe`), which instantiates at the
 * `createDnd` plugins position so it can be created before any context
 * exists.
 *
 * Contract: the factory must clean up resources it acquires before throwing
 * (setup failure is fatal — earlier plugins are not rolled back), and the
 * returned cleanup must be idempotent. Disposal always marks the context
 * disposed and clears registrations even if stopping a drag or a cleanup
 * throws; errors propagate to the caller.
 *
 * Consumer callbacks (`subscribe` handlers and entity hooks) must not
 * throw either. Event dispatch is fail-fast: the first throwing handler
 * aborts dispatch and propagates to the caller of
 * `startDrag`/`moveDrag`/`stopDrag` (for `startDrag`, recover with
 * `stopDrag` or disposal).
 */
export type DndPlugin<Data, Plat extends AnyPlatform> = (
  dnd: Dnd<Data, Plat>
) => Unsubscribe;

// ── Context ──

/**
 * Type-only sentinel for a context record. Erased at runtime; brands the
 * opaque `Dnd` interface so plain objects cannot masquerade as contexts.
 */
export declare const DND_BRAND: unique symbol;

/**
 * Type-only carrier for a context record: invariant in `Data`,
 * covariant in `Plat`.
 */
export interface DndBrand<Data, Plat extends AnyPlatform> {
  /** Phantom self-map: makes `Data` invariant so contexts cannot mix payload types. */
  readonly data: (data: Data) => Data;
  /** Phantom value: makes `Dnd` covariant in `Plat`. */
  readonly platform: Plat;
}

/** A drag-and-drop context. */
export interface Dnd<Data, Plat extends AnyPlatform> extends Disposable {
  /**
   * Type-only sentinel carrying the payload/platform types; never present
   * at runtime.
   */
  readonly [DND_BRAND]: DndBrand<Data, Plat>;
}

/** Plain-data snapshot of a context, for logging/tests (`inspectDnd`). */
export interface DndSnapshot {
  disposed: boolean;
  status: DragStatus;
  operations: {
    pointerId: PointerId;
    kind: DragKind;
    driver: DragDriver;
    sourceId: string;
    targetId: string | undefined;
    current: Point;
    initial: Point;
  }[];
  draggables: string[];
  droppables: string[];
}

export interface CreateDndOptions<Data, Plat extends AnyPlatform> {
  /**
   * The platform port: how to measure elements (`rectOf`) and whether they
   * are attached (`isAttached`). The DOM functions live at
   * `@x0k/svelte-dnd/platforms/dom/core` (star-import or cherry-pick); custom
   * renderers supply their own. `Plat` is inferred from this object and
   * `Data` from typed plugins or `itemType: itemType<Item>()`, so prefer
   * no explicit type arguments. The element type is derived from the
   * platform (`PlatformElement<Plat>`), and plugin requirements (e.g.
   * `AutoscrollPlatform`) are checked against it.
   */
  platform: Plat;
  /**
   * Chooses the current drop target (highest priority, then lowest
   * detector score when using `resolveTarget` from `@x0k/svelte-dnd`).
   * Pass a custom resolver to replace it.
   */
  resolveTarget: TargetResolver<Data, Plat>;
  /**
   * Type-only carrier for `Data` (see `itemType`): pass
   * `itemType: itemType<Item>()` to pin the payload type while the
   * platform type is inferred. Never invoked.
   */
  itemType?: (item: Data) => void;
  /** Plugins installed on this context, in order. @default [] */
  plugins?: DndPlugin<Data, Plat>[];
  /** Context-level move modifiers, applied before each draggable's own modifiers. @default [] */
  modifiers?: DragModifier[];
}

// ── Context ──

/**
 * Creates a drag-and-drop context carrying a single payload type `Data`
 * (use a union or base interface for mixed item kinds). The returned
 * object is opaque: its state is reachable only through this package's
 * free functions (`operations`, `status`, `subscribe`, `startDrag`, ...).
 *
 * Dispose via `dnd[Symbol.dispose]()` (or `using dnd = createDnd(...)`)
 * to cancel active drags, clear registrations and attachments, and run
 * plugin cleanups.
 */
export function createDnd<Data, Plat extends AnyPlatform>(
  options: CreateDndOptions<Data, Plat>
): Dnd<Data, Plat> {
  const { plugins = [] } = options;
  const runtime = new DndRuntime<Data, Plat>(options);

  for (const plugin of plugins) {
    runtime.addCleanup(plugin(runtime));
  }

  return runtime;
}

/**
 * Type-only carrier for a context's payload type: pass
 * `itemType: itemType<Item>()` to `createDnd` to pin `Data` to `Item`
 * while the platform type is still inferred. Never called.
 */
export function itemType<Item>(): (item: Item) => void {
  return () => {};
}

// ── Accessors ──

/** The platform supplied at `createDnd` for this context (typed by the plugins' requirements). */
export function platformOf<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): Plat {
  return asRuntime(dnd).platform;
}

/** Reactive map of active operations by `PointerId`. */
export function operations<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<PointerId, DragOperation<Data, Plat>> {
  return asRuntime(dnd).operations;
}

/** The first active operation, if any (the common single-drag case). */
export function operation<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DragOperation<Data, Plat> | undefined {
  return asRuntime(dnd).operations.values().next().value;
}

/** Reactive `'idle'` or `'dragging'`. */
export function status<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DragStatus {
  return asRuntime(dnd).operations.size > 0 ? 'dragging' : 'idle';
}

/** Reactive map of registered draggables by id. */
export function draggables<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<string, Draggable<Data, Data, Plat>> {
  return asRuntime(dnd).draggables;
}

/** Reactive map of registered droppables by id. */
export function droppables<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<string, Droppable<Data, Data, Plat>> {
  return asRuntime(dnd).droppables;
}

/**
 * Plain-data snapshot of a context (disposed flag, active operations with
 * target/points, registered entity ids), for logging and tests — the
 * opaque records themselves are deliberately not exposed.
 */
export function inspectDnd<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DndSnapshot {
  const runtime = asRuntime(dnd);
  return {
    disposed: runtime.disposed,
    status: runtime.operations.size > 0 ? 'dragging' : 'idle',
    operations: [...runtime.operations.values()].map((op) => {
      const operation = asOperation(op);
      return {
        pointerId: op.pointerId,
        kind: op.kind,
        driver: op.driver,
        sourceId: op.sourceId,
        targetId: operation.targetId,
        current: { ...operation.current },
        initial: { ...operation.initial },
      };
    }),
    draggables: [...runtime.draggables.keys()],
    droppables: [...runtime.droppables.keys()],
  };
}

// ── Monitor ──

/** Subscribes to monitor and registry events; returns an unsubscribe function. */
export function subscribe<
  K extends DndEventType,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, Plat>,
  type: K,
  handler: DndEventHandler<K, Data, Plat>
): Unsubscribe {
  return asRuntime(dnd).on(type, handler);
}
