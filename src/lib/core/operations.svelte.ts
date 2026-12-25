import { untrack } from 'svelte';

import type { CollisionInput, Point, Shape } from '../helpers/collision.js';
import type { Dnd } from './dnd.js';
import {
  asDraggable,
  asDroppable,
  type Draggable,
  type Droppable,
  type RecordBrand,
} from './entities.js';
import { asRuntime } from './model.js';
import type { AnyPlatform, NativeEvent } from './platform.js';
import type { DndRuntime } from './runtime.js';

// ── Geometry ──

export interface PositionSnapshot {
  current: Point;
  initial: Point;
}

// ── Lifecycle ──

export type StopReason = 'drop' | 'cancel';

/** Why a stopped drag ended as a cancel instead of a drop. */
export type CancelReason =
  | 'canceled'
  | 'prevented'
  | 'no-target'
  | 'no-source'
  | 'payload-error';

// ── Drag operation ──

/**
 * What drives a drag operation: the sensor that started it. Pointer-driven
 * drags use pointer geometry (midpoint placement, sticky/drop-out retention);
 * keyboard and programmatic drags use their own navigation or hooks.
 */
export type DragKind = 'pointer' | 'keyboard' | 'programmatic';

/**
 * What moves during a drag operation.
 *
 * - `'point'`: the operation point moves while the source stays in place
 *   (pointer sensors, virtual-pointer keyboard navigation, programmatic
 *   moves). Geometry-sensitive plugins follow the point.
 * - `'source'`: navigation moves the real source element (for example
 *   `sortableKeyboard()`), and the operation point follows it. Plugins that
 *   measure the dragged item use the source's layout bounds.
 */
export type DragDriver = 'point' | 'source';

/**
 * Identity key for an active drag operation: the platform pointer id
 * (number), or any collision-free value (e.g. a symbol) for other sensors.
 */
export type PointerId = number | string | symbol;

/**
 * The public immutable identity fields of an active operation, passed to
 * `DragMatchPredicate`.
 */
export interface DragMatchOperation {
  readonly pointerId: PointerId;
  readonly kind: DragKind;
  readonly driver: DragDriver;
  readonly sourceId: string;
}

/** Predicate matching an active operation for `isDragged` / `isOver`. */
export type DragMatchPredicate = (op: DragMatchOperation) => boolean;

/** Type-only sentinel for an operation record. Erased at runtime. */
declare const OPERATION_BRAND: unique symbol;

export interface DragOperation<
  Data,
  Plat extends AnyPlatform,
> extends DragMatchOperation {
  /** Type-only sentinel carrying the context types; never present at runtime. */
  readonly [OPERATION_BRAND]: RecordBrand<Data, Plat>;
}

// ── Action types ──

export interface StartOperationInit {
  pointerId: PointerId;
  kind: DragKind;
  sourceId: string;
  point: Point;
  shape: Shape;
  /**
   * What moves during the drag: `'point'` for virtual-pointer/programmatic
   * movement or `'source'` when the real element is relocated.
   */
  driver: DragDriver;
}

export interface StopOperationOptions {
  canceled?: boolean;
  /**
   * The native event that caused the stop (e.g. `pointerup`, Escape), forwarded
   * to `drop`/`cancel`/`finish` monitor payloads when present.
   */
  event?: NativeEvent;
}

export interface TargetResolver<Data, Plat extends AnyPlatform> {
  (
    dnd: Dnd<Data, Plat>,
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined;
}

// ── Internal operation ──

/**
 * An active operation. Owns its state directly (like `DndRuntime`):
 * `current` is a live point mutated in place on every move, so field reads
 * stay reactive; `positionOf()`/`deltaOf()` hand out copies.
 */
export class Operation<Data, Plat extends AnyPlatform> implements DragOperation<
  Data,
  Plat
> {
  readonly pointerId: PointerId;
  readonly kind: DragKind;
  readonly #driver: DragDriver;
  readonly sourceId: string;
  declare readonly [OPERATION_BRAND]: RecordBrand<Data, Plat>;
  readonly #owner: DndRuntime<Data, Plat>;
  #targetId = $state.raw<string | undefined>(undefined);
  /** Reentrancy guard: true while `stopDrag` owns this operation. */
  #stopping = false;
  // Deep $state: mutated in place on every move so field reads stay reactive.
  #current: { x: number; y: number };
  #initial: { x: number; y: number };
  #shape: Shape;

  constructor(owner: DndRuntime<Data, Plat>, init: StartOperationInit) {
    this.pointerId = init.pointerId;
    this.kind = init.kind;
    this.#driver = init.driver;
    this.sourceId = init.sourceId;
    this.#owner = owner;
    this.#initial = { x: init.point.x, y: init.point.y };
    this.#shape = $state({
      left: init.shape.left,
      top: init.shape.top,
      width: init.shape.width,
      height: init.shape.height,
    });
    this.#current = $state({ x: init.point.x, y: init.point.y });
  }

  get driver(): DragDriver {
    return this.#driver;
  }

  get owner(): DndRuntime<Data, Plat> {
    return this.#owner;
  }

  get targetId(): string | undefined {
    return this.#targetId;
  }

  set targetId(value: string | undefined) {
    this.#targetId = value;
  }

  get stopping(): boolean {
    return this.#stopping;
  }

  set stopping(value: boolean) {
    this.#stopping = value;
  }

  get current(): { x: number; y: number } {
    return this.#current;
  }

  get initial(): { x: number; y: number } {
    return this.#initial;
  }

  get shape(): Shape {
    return this.#shape;
  }

  /**
   * Live detector geometry: the current point plus the activation shape
   * translated by the operation delta. Derived so repeated reads within a
   * pass reuse one input and recompute only when the drag geometry changes.
   */
  readonly #detectorInput = $derived.by((): CollisionInput => {
    const shape = this.#shape;
    const deltaX = this.#current.x - this.#initial.x;
    const deltaY = this.#current.y - this.#initial.y;
    return {
      point: this.#current,
      shape: {
        left: shape.left + deltaX,
        top: shape.top + deltaY,
        width: shape.width,
        height: shape.height,
      },
    };
  });

  get detectorInput(): CollisionInput {
    return this.#detectorInput;
  }
}

/** Internal: downcasts an opaque operation to its implementation. */
export function asOperation<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Operation<Data, Plat> {
  return op as Operation<Data, Plat>;
}

function assignTarget<Data, Plat extends AnyPlatform>(
  op: Operation<Data, Plat>,
  nextId: string | undefined
): void {
  if (op.targetId !== nextId) {
    op.targetId = nextId;
  }
}

/**
 * Re-resolves the target and runs the target/source move hooks. Shared by
 * `moveDrag` and `refreshDrag`.
 */
function syncTarget<Data, Plat extends AnyPlatform>(
  state: DndRuntime<Data, Plat>,
  op: DragOperation<Data, Plat>,
  event?: NativeEvent
): void {
  const operation = asOperation(op);
  const sourceEntity = state.draggables.get(op.sourceId);
  const prev =
    operation.targetId !== undefined
      ? state.droppables.get(operation.targetId)
      : undefined;
  const next = state.resolveTarget(op);
  const nextId = next?.id;
  if (operation.targetId !== nextId) {
    if (sourceEntity && prev) {
      asDroppable(prev).leave(sourceEntity, op);
    }
    // Assign before `onEnter`/`over` so handlers observing the operation
    // (`targetOf(op)`, `isOver(droppable)`) see the new target. During
    // `onLeave` above the previous target is still current.
    assignTarget(operation, nextId);
    if (sourceEntity && next) {
      asDroppable(next).enter(sourceEntity, op);
    }
    state.emit({ type: 'over', op, targetId: nextId });
    if (sourceEntity && next) {
      asDroppable(next).move(sourceEntity, op, event);
    }
  } else if (sourceEntity && next) {
    asDroppable(next).move(sourceEntity, op, event);
  }
  if (sourceEntity) {
    asDraggable(sourceEntity).move(op, event);
  }
}

// ── Actions ──

/**
 * Starts a drag operation for a pointer (used by sensors and available to
 * programmatic/custom sensors). Throws on a disposed context. One active
 * drag is allowed per pointer and per source: starting a conflicting
 * operation cancels the incumbent first. A `beforeStart` subscriber calling
 * `preventDefault()` vetoes the start (the operation is never registered;
 * the returned op is inert). `start` subscribers and the source's
 * `onStart` run synchronously and must not throw (see `DndPlugin`); a throw
 * here propagates with the operation registered — recover via `stopDrag`.
 */
export function startDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  init: StartOperationInit
): DragOperation<Data, Plat> {
  return untrack(() => {
    const state = asRuntime(dnd);
    state.assertAlive('start a drag');
    // One active drag per pointer and per source: cancel any incumbent
    // (same pointer reusing its id, or the same source grabbed again).
    // Collect first, then stop: `stopDrag` mutates the map, and hooks may
    // re-enter.
    const stalePointerIds: PointerId[] = [];
    for (const existing of state.operations.values()) {
      if (
        existing.pointerId === init.pointerId ||
        existing.sourceId === init.sourceId
      ) {
        stalePointerIds.push(existing.pointerId);
      }
    }
    if (stalePointerIds.length > 0) {
      for (const pointerId of stalePointerIds) {
        stopDragInternal(state, pointerId, { canceled: true });
      }
    }
    const op = new Operation(state, init);
    // Preventable start (mirrors dnd-kit's `beforedragstart`): vetoing here
    // means the operation is never registered — no `start`, no hooks.
    let prevented = false;
    state.emit({
      type: 'beforeStart',
      op,
      preventDefault: () => {
        prevented = true;
      },
    });
    if (prevented) {
      return op;
    }
    state.addOperation(op);
    state.emit({ type: 'start', op });
    const sourceEntity = state.draggables.get(op.sourceId);
    if (sourceEntity) {
      asDraggable(sourceEntity).start(op);
    }
    return op;
  });
}

/** Moves a drag operation: resolves the target and fires enter/move/leave hooks. */
export function moveDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
  point: Point,
  event?: NativeEvent
): void {
  untrack(() => {
    const state = asRuntime(dnd);
    const op = state.operations.get(pointerId);
    if (!op) {
      return;
    }
    const operation = asOperation(op);
    if (operation.stopping) {
      // A stop is already in flight for this operation (a hook re-entered
      // `moveDrag` while stopping); the outer stop owns it.
      return;
    }
    const sourceEntity = state.draggables.get(op.sourceId);
    const source = sourceEntity ? asDraggable(sourceEntity) : undefined;
    // Modifier pipeline (context-level, then per-draggable): transforms the
    // point before it is stored, so collision and feedback see it.
    let transformed = point;
    for (const modifier of state.modifiers) {
      transformed = modifier(transformed, operation.initial, operation.shape);
    }
    for (const modifier of source?.modifiers ?? []) {
      transformed = modifier(transformed, operation.initial, operation.shape);
    }
    operation.current.x = transformed.x;
    operation.current.y = transformed.y;
    if (state.has('move')) {
      state.emit({ type: 'move', op, event });
    }
    syncTarget(state, op, event);
  });
}

/**
 * Re-resolves the target for an active operation without moving its point
 * or re-running modifiers, then runs the target/source move hooks. Use
 * after layout or scroll changes under a stationary pointer. Does not emit
 * `move` and ignores unknown or stopping operations.
 */
export function refreshDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
  event?: NativeEvent
): void {
  untrack(() => {
    const state = asRuntime(dnd);
    const op = state.operations.get(pointerId);
    if (!op) {
      return;
    }
    if (asOperation(op).stopping) {
      return;
    }
    state.emit({ type: 'layoutChange', op, event });
    syncTarget(state, op, event);
  });
}

/**
 * Stops a drag operation. On drop, the source's `data()` provider is read
 * (by reference, not cloned), then `onBeforeDrop` and the target's
 * `onDrop` run synchronously. Pending Svelte updates are not flushed
 * between them: state changes are visible to `onDrop`, but DOM geometry
 * reflects the pre-mutation layout. Capture geometry earlier
 * (`onEnter`/`onMove`) or call `flushSync()` from `svelte` to read
 * post-mutation DOM (it flushes all pending updates). A `beforeDrop`
 * subscriber calling `preventDefault()` downgrades the stop to a cancel.
 *
 * Unless canceled, the target is re-resolved at the current point before
 * deciding drop vs cancel, since hooks during `moveDrag` can move
 * droppables (live reorders) after that call resolved the target and the
 * pointer may not move again before release. A target first resolved here
 * still receives `onEnter`/`over` (balanced by `onLeave` if `beforeDrop`
 * vetoes). Reentrant stops while already stopping are ignored. `finish`
 * reports `'drop'` once drop delivery has begun and `'cancel'` otherwise,
 * including when a hook throws before delivery.
 *
 * If `data()` throws (e.g. the sortable preset's item was removed),
 * `cancel` is emitted, the error propagates, and `finish` still reports
 * `'cancel'`.
 */
export function stopDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
  opts: StopOperationOptions = {}
): void {
  untrack(() => {
    stopDragInternal(asRuntime(dnd), pointerId, opts);
  });
}

/** Internal: stops an operation without opening a new untracked boundary. */
export function stopDragInternal<Data, Plat extends AnyPlatform>(
  state: DndRuntime<Data, Plat>,
  pointerId: PointerId,
  opts: StopOperationOptions = {}
): void {
  const op = state.operations.get(pointerId);
  if (!op) {
    return;
  }
  const operation = asOperation(op);
  if (operation.stopping) {
    return;
  }
  operation.stopping = true;
  const sourceEntity = state.draggables.get(op.sourceId);
  const prevTarget =
    operation.targetId !== undefined
      ? state.droppables.get(operation.targetId)
      : undefined;
  let targetEntity = prevTarget;
  // Actual outcome for `finish`: stays 'cancel' until drop delivery begins
  // below, so a hook throwing earlier cannot finish as a phantom 'drop'.
  let outcome: 'drop' | 'cancel' = 'cancel';
  let cancelReason: CancelReason = opts.canceled ? 'canceled' : 'no-target';

  try {
    if (!opts.canceled && sourceEntity) {
      state.emit({ type: 'layoutChange', op, event: opts.event });
      targetEntity = state.resolveTarget(op);
    }

    let reason: 'drop' | 'cancel' =
      !opts.canceled && targetEntity && sourceEntity ? 'drop' : 'cancel';

    if (sourceEntity) {
      if (prevTarget) {
        asDroppable(prevTarget).leave(sourceEntity, op);
      }
      // Assign before `onEnter`/`over` so handlers observing the operation
      // (`targetOf(op)`, `isOver(droppable)`) see the stop-resolved target;
      // during `onLeave` above the previous target is still current.
      assignTarget(operation, targetEntity?.id);
      // A target first resolved here (never entered by a move) still gets
      // its `onEnter`/`over`, so enter/leave stay balanced.
      const enteredAtStop =
        targetEntity && targetEntity !== prevTarget ? targetEntity : undefined;
      if (enteredAtStop) {
        asDroppable(enteredAtStop).enter(sourceEntity, op);
        state.emit({ type: 'over', op, targetId: enteredAtStop.id });
      }

      if (reason === 'drop') {
        let prevented = false;
        state.emit({
          type: 'beforeDrop',
          op,
          preventDefault: () => {
            prevented = true;
          },
        });
        if (prevented) {
          reason = 'cancel';
          cancelReason = 'prevented';
          // Balance the enter-at-stop above: the drop is off, so leave.
          if (enteredAtStop) {
            asDroppable(enteredAtStop).leave(sourceEntity, op);
          }
        }
      }

      if (reason === 'drop' && targetEntity) {
        const dropTarget = targetEntity;
        let data: Data;
        try {
          data = asDraggable(sourceEntity).data();
        } catch (error) {
          // No payload means no drop: report the cancellation before
          // surfacing the source provider's error, while finally still
          // removes the operation and emits `finish:cancel`.
          state.emit({
            type: 'cancel',
            op,
            event: opts.event,
            reason: 'payload-error',
          });
          throw error;
        }
        asDraggable(sourceEntity).beforeDrop(data, op);
        // Drop delivery begins here: from this point the outcome is
        // 'drop', even if a drop handler throws.
        outcome = 'drop';
        state.emit({ type: 'drop', op, data, event: opts.event });
        asDroppable(dropTarget).drop(data, sourceEntity, op);
      } else {
        state.emit({
          type: 'cancel',
          op,
          event: opts.event,
          reason: cancelReason,
        });
      }
    } else {
      state.emit({
        type: 'cancel',
        op,
        event: opts.event,
        reason: opts.canceled ? 'canceled' : 'no-source',
      });
    }
  } finally {
    // Remove before `finish` so `isDragged`/`isOver` are false in finish
    // handlers. Deletion is conditional so a reentrant `startDrag` that
    // replaced the operation under the same pointer id is preserved.
    state.removeOperation(pointerId, op);
    state.emit({ type: 'finish', op, reason: outcome, event: opts.event });
  }
}

/**
 * Replaces an operation's activation shape snapshot in place (e.g. when the
 * dragged element resizes mid-drag) so modifiers and shape-based detectors
 * stay accurate.
 */
export function updateShape<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>,
  shape: Shape
): void {
  untrack(() => {
    const target = asOperation(op).shape;
    target.left = shape.left;
    target.top = shape.top;
    target.width = shape.width;
    target.height = shape.height;
  });
}

// ── Accessors ──

/** The source entity of an operation. */
export function sourceOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Draggable<Data, Data, Plat> | undefined {
  return asOperation(op).owner.draggables.get(op.sourceId);
}

/** The current target entity of an operation. */
export function targetOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Droppable<Data, Data, Plat> | undefined {
  const operation = asOperation(op);
  return operation.targetId !== undefined
    ? operation.owner.droppables.get(operation.targetId)
    : undefined;
}

/** The current target id, or `undefined`. */
export function targetIdOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): string | undefined {
  return asOperation(op).targetId;
}

/**
 * The live current point of an operation, mutated in place on every move.
 * Treat the returned object as read-only; use `positionOf()` for a copy.
 */
export function currentPointOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  return asOperation(op).current;
}

/** Snapshot of `{ initial, current }` points. */
export function positionOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): PositionSnapshot {
  const operation = asOperation(op);
  return {
    current: { ...operation.current },
    initial: { ...operation.initial },
  };
}

/** Snapshot of `{ x, y }` movement from the initial point. */
export function deltaOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  const operation = asOperation(op);
  return {
    x: operation.current.x - operation.initial.x,
    y: operation.current.y - operation.initial.y,
  };
}

/** Snapshot of the dragged shape's activation rect. */
export function shapeOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Shape {
  return { ...asOperation(op).shape };
}
