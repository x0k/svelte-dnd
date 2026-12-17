import { untrack } from 'svelte';

import type { CollisionInput, Point, Shape } from '../helpers/collision.ts';
import type { Dnd, DndEventMap, DndEventType, DndInternals } from './dnd.ts';
import type { Draggable, Droppable } from './entities.ts';
import { OWNER, STATE } from './internals.ts';
import type { AnyPlatform, NativeEvent } from './platform.ts';
import { CANCELED_STOP, EMPTY_MODIFIERS, internals } from './state.ts';

// ── Geometry ──

export interface PositionSnapshot {
  current: Point;
  initial: Point;
}

// ── Lifecycle ──

export type StopReason = 'drop' | 'cancel';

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

/**
 * Identity key for an active drag operation. Pointer sensors key operations
 * by the platform pointer id (a number); keyboard or programmatic sensors
 * can use any collision-free value (for example a symbol) instead of
 * reserving a sentinel number.
 */
export type PointerId = number | string | symbol;

export interface DragOperation<Data, Plat extends AnyPlatform> {
  readonly pointerId: PointerId;
  readonly sourceId: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: OperationState;
}

// ── Actions ──

export interface StartOperationInit {
  pointerId: PointerId;
  sourceId: string;
  point: Point;
  shape: Shape;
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

class OperationStateImpl implements OperationState {
  targetId = $state.raw<string | undefined>(undefined);
  /** Reentrancy guard: true while `stopDrag` owns this operation. */
  stopping = false;
  // Deep $state: the point object is mutated in place on every move;
  // field reads stay reactive.
  current: { x: number; y: number };
  initial: { x: number; y: number };
  shape: Shape;
  detectorInput: CollisionInput;

  constructor(point: Point, shape: Shape) {
    this.initial = { x: point.x, y: point.y };
    this.shape = $state({
      left: shape.left,
      top: shape.top,
      width: shape.width,
      height: shape.height,
    });
    this.current = $state({ x: point.x, y: point.y });
    this.detectorInput = { point: this.current, shape: this.shape };
  }
}

class Operation<Data, Plat extends AnyPlatform> implements DragOperation<
  Data,
  Plat
> {
  readonly pointerId: PointerId;
  readonly sourceId: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: OperationStateImpl;

  constructor(dnd: Dnd<Data, Plat>, init: StartOperationInit) {
    this.pointerId = init.pointerId;
    this.sourceId = init.sourceId;
    this[OWNER] = dnd;
    this[STATE] = new OperationStateImpl(init.point, init.shape);
  }
}

/**
 * Moves an operation's target, keeping `targetCounts` balanced.
 * `isOver` reads the counts, so this is the single place `targetId`
 * changes after construction.
 */
function assignTarget<Data, Plat extends AnyPlatform>(
  state: DndInternals<Data, Plat>,
  opState: OperationStateImpl,
  nextId: string | undefined
): void {
  const prevId = opState.targetId;
  if (prevId === nextId) {
    return;
  }
  if (prevId !== undefined) {
    state.adjustTargetCount(prevId, -1);
  }
  if (nextId !== undefined) {
    state.adjustTargetCount(nextId, 1);
  }
  opState.targetId = nextId;
}

function emit<Data, K extends DndEventType, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  event: { type: K } & DndEventMap<Data, Plat>[K]
): void {
  internals(dnd).emit(event);
}

// ── Actions ──

/**
 * Starts a drag operation for a pointer. Used by sensors (e.g.
 * `pointerSensor`), but also available to programmatic/custom sensors.
 * Throws if the context is disposed. Starting an operation for a pointer
 * that already has one — or for a source that is already being dragged by
 * another pointer — cancels the previous operation first (one active drag
 * per pointer and per source). A `beforeStart`
 * subscriber calling `preventDefault()` vetoes the start: the operation is
 * never registered (the returned op is inert). `start` subscribers and
 * the source's `onStart` run synchronously and must not throw (see the
 * `DndPlugin` contract): a throw propagates with the operation already
 * registered — recover via `stopDrag`.
 */
export function startDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  init: StartOperationInit
): DragOperation<Data, Plat> {
  return untrack(() => {
    const state = internals(dnd);
    if (state.disposed) {
      throw new Error(
        '@x0k/svelte-dnd: cannot start a drag on a disposed context'
      );
    }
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
        stopDragInternal(dnd, pointerId, CANCELED_STOP);
      }
    }
    const op = new Operation(dnd, init);
    // Preventable start (mirrors dnd-kit's `beforedragstart`): vetoing here
    // means the operation is never registered — no `start`, no hooks.
    let prevented = false;
    emit(dnd, {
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
    state.adjustDraggedCount(op.sourceId, 1);
    emit(dnd, { type: 'start', op });
    const sourceEntity = state.draggables.get(op.sourceId);
    sourceEntity?.[STATE].options.onStart?.({ draggable: sourceEntity, op });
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
    const state = internals(dnd);
    const op = state.operations.get(pointerId);
    if (!op) {
      return;
    }
    const opState = op[STATE];
    if (opState.stopping) {
      // A stop is already in flight for this operation (a hook re-entered
      // `moveDrag` while stopping); the outer stop owns it.
      return;
    }
    const sourceEntity = state.draggables.get(op.sourceId);
    // Modifier pipeline (context-level, then per-draggable): rewrites the
    // point before it is stored, so collision and feedback see the
    // transformed position — the same point moveDrag was handed, transformed.
    let transformed = point;
    for (const modifier of state.modifiers) {
      transformed = modifier(transformed, opState.initial);
    }
    for (const modifier of sourceEntity?.[STATE].options.modifiers ??
      EMPTY_MODIFIERS) {
      transformed = modifier(transformed, opState.initial);
    }
    opState.current.x = transformed.x;
    opState.current.y = transformed.y;
    if (state.has('move')) {
      emit(dnd, { type: 'move', op, event });
    }
    const next = state.resolveTargetOption(dnd, op);
    const nextId = next?.id;
    const prev =
      opState.targetId !== undefined
        ? state.droppables.get(opState.targetId)
        : undefined;
    if (opState.targetId !== nextId) {
      if (sourceEntity && prev) {
        prev[STATE].options.onLeave?.({
          droppable: prev,
          draggable: sourceEntity,
          op,
        });
      }
      // Assign before `onEnter`/`over` so handlers observing the operation
      // (`targetOf(op)`, `isOver(droppable)`) see the new target. During
      // `onLeave` above the previous target is still current.
      assignTarget(state, opState, nextId);
      if (sourceEntity && next) {
        next[STATE].options.onEnter?.({
          droppable: next,
          draggable: sourceEntity,
          op,
        });
      }
      emit(dnd, { type: 'over', op, targetId: nextId });
      if (sourceEntity && next) {
        next[STATE].options.onMove?.({
          droppable: next,
          draggable: sourceEntity,
          op,
          event,
        });
      }
    } else if (sourceEntity && next) {
      next[STATE].options.onMove?.({
        droppable: next,
        draggable: sourceEntity,
        op,
        event,
      });
    }
    sourceEntity?.[STATE].options.onMove?.({
      draggable: sourceEntity,
      op,
      event,
    });
  });
}

/**
 * Stops a drag operation. On a successful drop the payload is read from
 * the source's `data()` provider (passed by reference, not cloned), the
 * source's `onBeforeDrop` hook runs, and then the target's `onDrop` is
 * delivered synchronously (same call stack). The library does not flush
 * pending Svelte updates between them: state mutations from `onBeforeDrop`
 * (such as removing the source from its
 * old parent) are visible to `onDrop` as state, but the DOM is not updated
 * until Svelte's normal flush. If `onDrop` reads post-mutation DOM geometry
 * (for example reflowed rects), either capture the geometry earlier
 * (`onEnter`/`onMove`, keyed by `op`) or call `flushSync()` yourself from
 * `svelte` (in `onBeforeDrop` after mutating, or at the start of `onDrop`).
 * Note that `flushSync()` flushes all pending updates in the app. A
 * `beforeDrop` subscriber calling `preventDefault()` downgrades the stop to
 * a cancel.
 *
 * Unless canceled, the target is re-resolved at the current point before
 * deciding drop vs cancel: hooks run during `moveDrag` can move droppables
 * (live reorders) after the target was resolved in that same call, and the
 * pointer may not move again before release — trusting the last move's
 * cached target would then drop on a stale droppable, or cancel outright
 * when the last resolution found none (e.g. the pointer sits over a
 * droppable whose layout settled under it while FLIP-style animation
 * transforms were still displacing its visual rect). A target first
 * resolved here still receives `onEnter`/`over` (balanced by `onLeave`
 * if `beforeDrop` then vetoes the drop).
 *
 * Reentrant calls for an operation that is already stopping are ignored
 * (the outer stop owns it). The `finish` reason reflects the actual
 * outcome: `'drop'` only once drop delivery has begun, `'cancel'` if a
 * hook throws before that point.
 *
 * The source's `data()` provider is read after `beforeDrop` passes and
 * before `onBeforeDrop`. If it throws (as the sortable preset does when
 * its item was removed from the lists), `cancel` is emitted, the error
 * propagates to the caller, and the operation still cleans up and emits
 * `finish` with reason `'cancel'`.
 */
export function stopDrag<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
  opts: StopOperationOptions = {}
): void {
  untrack(() => {
    stopDragInternal(dnd, pointerId, opts);
  });
}

/** Internal: stops an operation without opening a new untracked boundary. */
export function stopDragInternal<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
  opts: StopOperationOptions = {}
): void {
  const state = internals(dnd);
  const op = state.operations.get(pointerId);
  if (!op) {
    return;
  }
  const opState = op[STATE];
  if (opState.stopping) {
    return;
  }
  opState.stopping = true;
  const sourceEntity = state.draggables.get(op.sourceId);
  const prevTarget =
    opState.targetId !== undefined
      ? state.droppables.get(opState.targetId)
      : undefined;
  let targetEntity = prevTarget;
  // Actual outcome for `finish`: stays 'cancel' until drop delivery begins
  // below, so a hook throwing earlier cannot finish as a phantom 'drop'.
  let outcome: 'drop' | 'cancel' = 'cancel';

  try {
    if (!opts.canceled && sourceEntity) {
      targetEntity = state.resolveTargetOption(dnd, op);
    }

    let reason: 'drop' | 'cancel' =
      !opts.canceled && targetEntity && sourceEntity ? 'drop' : 'cancel';

    if (sourceEntity) {
      if (prevTarget) {
        prevTarget[STATE].options.onLeave?.({
          droppable: prevTarget,
          draggable: sourceEntity,
          op,
        });
      }
      // Assign before `onEnter`/`over` so handlers observing the operation
      // (`targetOf(op)`, `isOver(droppable)`) see the stop-resolved target;
      // during `onLeave` above the previous target is still current.
      assignTarget(state, opState, targetEntity?.id);
      // A target first resolved here (never entered by a move) still gets
      // its `onEnter`/`over`, so enter/leave stay balanced.
      const enteredAtStop =
        targetEntity && targetEntity !== prevTarget ? targetEntity : undefined;
      if (enteredAtStop) {
        enteredAtStop[STATE].options.onEnter?.({
          droppable: enteredAtStop,
          draggable: sourceEntity,
          op,
        });
        emit(dnd, { type: 'over', op, targetId: enteredAtStop.id });
      }

      if (reason === 'drop') {
        let prevented = false;
        emit(dnd, {
          type: 'beforeDrop',
          op,
          preventDefault: () => {
            prevented = true;
          },
        });
        if (prevented) {
          reason = 'cancel';
          // Balance the enter-at-stop above: the drop is off, so leave.
          if (enteredAtStop) {
            enteredAtStop[STATE].options.onLeave?.({
              droppable: enteredAtStop,
              draggable: sourceEntity,
              op,
            });
          }
        }
      }

      if (reason === 'drop' && targetEntity) {
        const dropTarget = targetEntity;
        let data: Data;
        try {
          data = sourceEntity[STATE].data?.() as Data;
        } catch (error) {
          // No payload means no drop: report the cancellation before
          // surfacing the source provider's error, while finally still
          // removes the operation and emits `finish:cancel`.
          emit(dnd, { type: 'cancel', op, event: opts.event });
          throw error;
        }
        sourceEntity[STATE].options.onBeforeDrop?.({
          data,
          draggable: sourceEntity,
          op,
        });
        // Drop delivery begins here: from this point the outcome is
        // 'drop', even if a drop handler throws.
        outcome = 'drop';
        emit(dnd, { type: 'drop', op, data, event: opts.event });
        dropTarget[STATE].options.onDrop?.({
          data,
          droppable: dropTarget,
          draggable: sourceEntity,
          op,
        });
      } else {
        emit(dnd, { type: 'cancel', op, event: opts.event });
      }
    } else {
      emit(dnd, { type: 'cancel', op, event: opts.event });
    }
  } finally {
    // Release this operation's identity counts before `finish`, mirroring
    // deregistration (`isDragged`/`isOver` for it are false inside finish
    // handlers). Counts decrement unconditionally — each registered start
    // incremented exactly once — while the map delete happens only if the
    // registry still holds this operation (a reentrant `startDrag` may
    // have replaced it under the same pointer id).
    state.adjustDraggedCount(op.sourceId, -1);
    if (opState.targetId !== undefined) {
      state.adjustTargetCount(opState.targetId, -1);
    }
    state.removeOperation(pointerId, op);
    emit(dnd, { type: 'finish', op, reason: outcome, event: opts.event });
  }
}

/**
 * Replaces an operation's shape snapshot in place. Sensors capture the
 * shape at activation; call this when the dragged element's box changes
 * mid-drag (resize, layout shift) so `rectIntersection`-style detectors
 * and overshoot math stay honest.
 */
export function updateShape<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>,
  shape: Shape
): void {
  untrack(() => {
    const target = op[STATE].shape;
    target.left = shape.left;
    target.top = shape.top;
    target.width = shape.width;
    target.height = shape.height;
  });
}

// ── Accessors ──

export function sourceOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Draggable<Data, Data, Plat> | undefined {
  return internals(op[OWNER]).draggables.get(op.sourceId);
}

export function targetOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Droppable<Data, Data, Plat> | undefined {
  const targetId = op[STATE].targetId;
  return targetId !== undefined
    ? internals(op[OWNER]).droppables.get(targetId)
    : undefined;
}

export function targetIdOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): string | undefined {
  return op[STATE].targetId;
}

/**
 * The live current point of an operation, updated in place on every move.
 * Zero-allocation read for hot paths (plugins, render loops). The returned
 * object is shared — treat it as read-only; use `positionOf()` for a snapshot.
 */
export function currentPointOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  return op[STATE].current;
}

export function positionOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): PositionSnapshot {
  const opState = op[STATE];
  return {
    current: { ...opState.current },
    initial: { ...opState.initial },
  };
}

export function deltaOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  const opState = op[STATE];
  return {
    x: opState.current.x - opState.initial.x,
    y: opState.current.y - opState.initial.y,
  };
}

export function shapeOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Shape {
  return { ...op[STATE].shape };
}
