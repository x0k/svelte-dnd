import { flushSync } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

import { rectContains } from './helpers/collision.ts';
import { INTERNALS, OP_DND, OP_STATE, OWNER, STATE } from './internals.ts';
import type {
  Collision,
  CollisionInput,
  DeepReadonly,
  Dnd,
  DndSnapshot,
  DndEventHandler,
  DndEventMap,
  DndEventType,
  DndInternals,
  DndPlugin,
  DragOperation,
  DragStatus,
  Draggable,
  DragModifier,
  Droppable,
  OperationState,
  Point,
  PositionSnapshot,
  RegistryEvent,
  RegistryListener,
  Shape,
  StartOperationInit,
  StopOperationOptions,
  TargetResolver,
  Unsubscribe,
} from './model.ts';

export interface CreateDndOptions<Data> {
  plugins?: DndPlugin<Data>[];
  /**
   * Replaces the default targeting strategy wholesale: returning
   * `undefined` means "no target". Compose with the exported
   * `resolveTarget` function to filter or re-score its result.
   */
  resolveTarget?: TargetResolver<Data>;
  /** Context-level modifiers, applied to every move before collision. */
  modifiers?: DragModifier[];
}

export type DndOptions<Data> = CreateDndOptions<Data>;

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

class Operation<Data> implements DragOperation<Data> {
  readonly pointerId: number;
  readonly sourceId: string;
  readonly [OP_DND]: Dnd<Data>;
  readonly [OP_STATE]: OperationStateImpl;

  constructor(dnd: Dnd<Data>, init: StartOperationInit) {
    this.pointerId = init.pointerId;
    this.sourceId = init.sourceId;
    this[OP_DND] = dnd;
    this[OP_STATE] = new OperationStateImpl(init.point, init.shape);
  }
}

// ── Internal helpers ──

/** Shared immutable empties — the default when no plugins/modifiers are given. */
const EMPTY_PLUGINS: readonly DndPlugin<unknown>[] = [];
const EMPTY_MODIFIERS: readonly DragModifier[] = [];

/** Shared cancel options for stop loops (`stopDrag` only reads `opts`, never mutates it). */
const CANCELED_STOP: StopOperationOptions = { canceled: true };

function internals<Data>(dnd: Dnd<Data>) {
  return dnd[INTERNALS];
}

/** The runtime maps are `SvelteMap`s; only this package mutates them. */
function mutableMap<K, V>(map: ReadonlyMap<K, V>): Map<K, V> {
  return map as Map<K, V>;
}

/** Adjusts a per-key count by `delta`, deleting zeroed keys. */
function bumpCount(
  counts: ReadonlyMap<string, number>,
  id: string,
  delta: number
): void {
  const map = mutableMap(counts);
  const next = (map.get(id) ?? 0) + delta;
  if (next <= 0) {
    map.delete(id);
  } else {
    map.set(id, next);
  }
}

/**
 * Moves an operation's target, keeping `targetCounts` balanced.
 * `isOver` reads the counts, so this is the single place `targetId`
 * changes after construction.
 */
function assignTarget<Data>(
  state: DndInternals<Data>,
  opState: OperationStateImpl,
  nextId: string | undefined
): void {
  const prevId = opState.targetId;
  if (prevId === nextId) {
    return;
  }
  if (prevId !== undefined) {
    bumpCount(state.targetCounts, prevId, -1);
  }
  if (nextId !== undefined) {
    bumpCount(state.targetCounts, nextId, 1);
  }
  opState.targetId = nextId;
}

function emit<Data, K extends DndEventType>(
  dnd: Dnd<Data>,
  event: { type: K } & DndEventMap<Data>[K]
): void {
  internals(dnd).emit(event);
}

/** Internal: registers a draggable and notifies registry subscribers. */
export function registerDraggable<Data>(
  dnd: Dnd<Data>,
  entity: Draggable<Data, Data>
): void {
  internals(dnd).addDraggable(entity);
}

/** Internal: unregisters a draggable (only if it is still the registered one). */
export function unregisterDraggable<Data>(
  dnd: Dnd<Data>,
  entity: Draggable<Data, Data>
): void {
  internals(dnd).removeDraggable(entity);
}

/** Internal: registers a droppable and notifies registry subscribers. */
export function registerDroppable<Data>(
  dnd: Dnd<Data>,
  entity: Droppable<Data, Data>
): void {
  internals(dnd).addDroppable(entity);
}

/** Internal: unregisters a droppable (only if it is still the registered one). */
export function unregisterDroppable<Data>(
  dnd: Dnd<Data>,
  entity: Droppable<Data, Data>
): void {
  internals(dnd).removeDroppable(entity);
}

// ── Context ──

/**
 * Creates a drag-and-drop context. Each context carries a single payload
 * type `Data`; use a union or base interface when different kinds of items
 * are dragged within one context.
 *
 * The returned object is opaque: it has no public properties or methods.
 * All state lives behind a private symbol and is reachable only through
 * the free getter/action functions of this package (`operations`, `status`,
 * `subscribe`, `startDrag`, ...).
 *
 * Dispose via `dnd[Symbol.dispose]()` (or `using dnd = createDnd(...)`) to
 * cancel active drags and run plugin cleanups.
 */
export function createDnd<Data>(
  options: CreateDndOptions<Data> = {}
): Dnd<Data> {
  const { plugins = EMPTY_PLUGINS, modifiers = EMPTY_MODIFIERS } = options;
  const draggablesMap = new SvelteMap<string, Draggable<Data, Data>>();
  const droppablesMap = new SvelteMap<string, Droppable<Data, Data>>();
  const operationsMap = new SvelteMap<number, DragOperation<Data>>();
  const draggedCountsMap = new SvelteMap<string, number>();
  const targetCountsMap = new SvelteMap<string, number>();
  // Listener registries are plain collections on purpose: they are only
  // iterated during dispatch/attach, never read reactively.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive callback registry
  const registryListeners = new Set<RegistryListener<Data>>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive callback registry
  const dispatchHandlers = new Map<DndEventType, Set<(event: never) => void>>();

  function notify(event: RegistryEvent<Data>): void {
    for (const listener of registryListeners) {
      listener(event);
    }
  }

  let disposedFlag = false;
  const assertAlive = (action: string): void => {
    if (disposedFlag) {
      throw new Error(
        `svelte-dragdealer: cannot ${action} on a disposed context`
      );
    }
  };

  const state: DndInternals<Data> = {
    draggables: draggablesMap,
    droppables: droppablesMap,
    operations: operationsMap,
    draggedCounts: draggedCountsMap,
    targetCounts: targetCountsMap,
    cleanups: [],
    modifiers,
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- identity cache, not reactive state
    draggableCache: new Map(),
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- identity cache, not reactive state
    droppableCache: new Map(),
    get disposed() {
      return disposedFlag;
    },
    set disposed(value) {
      disposedFlag = value;
    },
    addDraggable(entity) {
      assertAlive('register a draggable');
      draggablesMap.set(entity.id, entity);
      notify({ type: 'draggable', entity, added: true });
    },
    removeDraggable(entity) {
      if (
        draggablesMap.get(entity.id) === entity &&
        draggablesMap.delete(entity.id)
      ) {
        notify({ type: 'draggable', entity, added: false });
      }
    },
    addDroppable(entity) {
      assertAlive('register a droppable');
      droppablesMap.set(entity.id, entity);
      notify({ type: 'droppable', entity, added: true });
    },
    removeDroppable(entity) {
      if (
        droppablesMap.get(entity.id) === entity &&
        droppablesMap.delete(entity.id)
      ) {
        notify({ type: 'droppable', entity, added: false });
      }
    },
    notifyHandlesChanged(entity) {
      // No `assertAlive`: handle detachments also fire during teardown,
      // after the context is disposed. Sensors unsubscribe on dispose,
      // so late notifications simply reach nobody.
      notify({ type: 'handles', entity });
    },
    subscribeRegistry(listener) {
      assertAlive('subscribe to the registry');
      registryListeners.add(listener);
      return () => {
        registryListeners.delete(listener);
      };
    },
    has(type) {
      const handlers = dispatchHandlers.get(type);
      return handlers !== undefined && handlers.size > 0;
    },
    emit(event) {
      const handlers = dispatchHandlers.get(event.type);
      if (!handlers) {
        return;
      }
      // Live iteration (no snapshot copy): Set iteration tolerates
      // handlers subscribing/unsubscribing during dispatch.
      for (const handler of handlers) {
        handler(event as never);
      }
    },
    on(type, handler) {
      assertAlive('subscribe to drag events');
      let handlers = dispatchHandlers.get(type);
      if (!handlers) {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive callback registry
        handlers = new Set<(event: never) => void>();
        dispatchHandlers.set(type, handlers);
      }
      handlers.add(handler as (event: never) => void);
      return () => {
        handlers.delete(handler as (event: never) => void);
      };
    },
    resolveTargetOption(dndInstance, op) {
      return options.resolveTarget
        ? options.resolveTarget(dndInstance, op)
        : resolveTarget(dndInstance, op);
    },
  };

  const instance: Dnd<Data> = {
    [INTERNALS]: state,
    [Symbol.dispose]: () => {
      if (state.disposed) {
        return;
      }
      // Stop operations before marking disposed (see `DndPlugin`).
      for (const pointerId of state.operations.keys()) {
        stopDrag(instance, pointerId, CANCELED_STOP);
      }
      state.disposed = true;
      for (const cleanup of state.cleanups.splice(0)) {
        cleanup();
      }
    },
  };

  for (const plugin of plugins) {
    const cleanup = plugin(instance);
    if (typeof cleanup === 'function') {
      state.cleanups.push(cleanup);
    }
  }

  return instance;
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
 * never registered (the returned op is inert).
 */
export function startDrag<Data>(
  dnd: Dnd<Data>,
  init: StartOperationInit
): DragOperation<Data> {
  const state = internals(dnd);
  if (state.disposed) {
    throw new Error(
      'svelte-dragdealer: cannot start a drag on a disposed context'
    );
  }
  // One active drag per pointer and per source: cancel any incumbent
  // (same pointer reusing its id, or the same source grabbed again).
  // Collect first, then stop: `stopDrag` mutates the map, and hooks may
  // re-enter.
  const stalePointerIds: number[] = [];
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
      stopDrag(dnd, pointerId, CANCELED_STOP);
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
  mutableMap(state.operations).set(op.pointerId, op);
  bumpCount(state.draggedCounts, op.sourceId, 1);
  emit(dnd, { type: 'start', op });
  const sourceEntity = state.draggables.get(op.sourceId);
  sourceEntity?.[STATE].options.onStart?.({ draggable: sourceEntity, op });
  return op;
}

/** Moves a drag operation: resolves the target and fires enter/move/leave hooks. */
export function moveDrag<Data>(
  dnd: Dnd<Data>,
  pointerId: number,
  point: Point,
  event?: PointerEvent
): void {
  const state = internals(dnd);
  const op = state.operations.get(pointerId);
  if (!op) {
    return;
  }
  const opState = op[OP_STATE];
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
}

/**
 * Stops a drag operation. On a successful drop the payload is read as a
 * live read-only view (`DeepReadonly`), the source's `onBeforeDrop` hook
 * runs, and only then the target's `onDrop` is delivered synchronously
 * (`flushSync`). A `beforeDrop` subscriber calling `preventDefault()`
 * downgrades the stop to a cancel.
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
 */
export function stopDrag<Data>(
  dnd: Dnd<Data>,
  pointerId: number,
  opts: StopOperationOptions = {}
): void {
  const state = internals(dnd);
  const op = state.operations.get(pointerId);
  if (!op) {
    return;
  }
  const opState = op[OP_STATE];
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
        const data = sourceEntity[STATE].options.data?.() as
          | DeepReadonly<Data>
          | undefined;
        sourceEntity[STATE].options.onBeforeDrop?.({
          data,
          draggable: sourceEntity,
          op,
        });
        // Drop delivery begins here: from this point the outcome is
        // 'drop', even if a drop handler throws.
        outcome = 'drop';
        emit(dnd, { type: 'drop', op, data, event: opts.event });
        flushSync(() => {
          dropTarget[STATE].options.onDrop?.({
            data: data as never,
            droppable: dropTarget,
            draggable: sourceEntity as never,
            op,
          });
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
    bumpCount(state.draggedCounts, op.sourceId, -1);
    if (opState.targetId !== undefined) {
      bumpCount(state.targetCounts, opState.targetId, -1);
    }
    if (mutableMap(state.operations).get(pointerId) === op) {
      mutableMap(state.operations).delete(pointerId);
    }
    emit(dnd, { type: 'finish', op, reason: outcome, event: opts.event });
  }
}

// ── Targeting ──

/**
 * Default targeting strategy: among registered, non-disabled droppables that
 * accept the source, picks by priority first (higher wins — the nesting
 * knob), then by detector score (lower wins). Exported so custom
 * `resolveTarget` options can compose with it.
 */
/**
 * Eligibility + detector score for one droppable (`null` = ineligible or
 * miss). The input's `point`/`shape` are the operation's live objects.
 */
function scoreDroppable<Data>(
  draggable: Draggable<Data, Data>,
  droppable: Droppable<Data, Data>,
  input: CollisionInput
): number | null {
  const entityState = droppable[STATE];
  if (entityState.options.disabled?.() || !entityState.element?.isConnected) {
    return null;
  }
  if (!(entityState.options.accepts?.(draggable) ?? true)) {
    return null;
  }
  const rect = entityState.element.getBoundingClientRect();
  return (entityState.options.detect ?? rectContains)(input, rect);
}

export function resolveTarget<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Droppable<Data, Data> | undefined {
  const state = internals(dnd);
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return undefined;
  }
  const input = op[OP_STATE].detectorInput;
  let best: Droppable<Data, Data> | undefined;
  let bestScore = Infinity;
  let bestPriority = -Infinity;
  for (const droppable of state.droppables.values()) {
    const priority = droppable[STATE].options.priority ?? 0;
    // Prune: a strictly lower priority than the current best can never
    // win, whatever its score — skip eligibility, measurement and
    // detection for it entirely.
    if (priority < bestPriority) {
      continue;
    }
    const score = scoreDroppable(draggable, droppable, input);
    if (score === null) {
      continue;
    }
    if (priority > bestPriority || score < bestScore) {
      best = droppable;
      bestScore = score;
      bestPriority = priority;
    }
  }
  return best;
}

/**
 * Every droppable the default detector pipeline scores for this operation,
 * ranked by priority (higher first), then score (lower first), ties in
 * registration order. Uses detector scoring regardless of any custom
 * `resolveTarget`; `targetOf(op)` remains the resolver's actual pick.
 */
export function collisions<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Collision<Data>[] {
  const state = internals(dnd);
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data>[] = [];
  if (draggable) {
    const input = op[OP_STATE].detectorInput;
    for (const droppable of state.droppables.values()) {
      const score = scoreDroppable(draggable, droppable, input);
      if (score !== null) {
        result.push({
          droppable,
          score,
          priority: droppable[STATE].options.priority ?? 0,
        });
      }
    }
  }
  result.sort((a, b) => b.priority - a.priority || a.score - b.score);
  return result;
}

// ── Accessors ──

export function operations<Data>(
  dnd: Dnd<Data>
): ReadonlyMap<number, DragOperation<Data>> {
  return internals(dnd).operations;
}

/** The first active operation, if any (the common single-drag case). */
export function operation<Data>(
  dnd: Dnd<Data>
): DragOperation<Data> | undefined {
  return internals(dnd).operations.values().next().value;
}

export function status(dnd: Dnd<unknown>): DragStatus {
  return internals(dnd).operations.size > 0 ? 'dragging' : 'idle';
}

export function draggables<Data>(
  dnd: Dnd<Data>
): ReadonlyMap<string, Draggable<Data, Data>> {
  return internals(dnd).draggables;
}

export function droppables<Data>(
  dnd: Dnd<Data>
): ReadonlyMap<string, Droppable<Data, Data>> {
  return internals(dnd).droppables;
}

export function sourceOf<Data>(
  op: DragOperation<Data>
): Draggable<Data, Data> | undefined {
  return internals(op[OP_DND]).draggables.get(op.sourceId);
}

export function targetOf<Data>(
  op: DragOperation<Data>
): Droppable<Data, Data> | undefined {
  const targetId = op[OP_STATE].targetId;
  return targetId !== undefined
    ? internals(op[OP_DND]).droppables.get(targetId)
    : undefined;
}

export function targetIdOf<T>(op: DragOperation<T>): string | undefined {
  return op[OP_STATE].targetId;
}

/**
 * The live current point of an operation, updated in place on every move.
 * Zero-allocation read for hot paths (plugins, render loops). The returned
 * object is shared — treat it as read-only; use `positionOf()` for a snapshot.
 */
export function currentPointOf<T>(op: DragOperation<T>): Point {
  return op[OP_STATE].current;
}

export function positionOf<T>(op: DragOperation<T>): PositionSnapshot {
  const opState = op[OP_STATE];
  return {
    current: { ...opState.current },
    initial: { ...opState.initial },
  };
}

export function deltaOf<T>(op: DragOperation<T>): Point {
  const opState = op[OP_STATE];
  return {
    x: opState.current.x - opState.initial.x,
    y: opState.current.y - opState.initial.y,
  };
}

export function shapeOf<T>(op: DragOperation<T>): Shape {
  return { ...op[OP_STATE].shape };
}

/**
 * Replaces an operation's shape snapshot in place. Sensors capture the
 * shape at activation; call this when the dragged element's box changes
 * mid-drag (resize, layout shift) so `rectIntersection`-style detectors
 * and overshoot math stay honest.
 */
export function updateShape<T>(op: DragOperation<T>, shape: Shape): void {
  const target = op[OP_STATE].shape;
  target.left = shape.left;
  target.top = shape.top;
  target.width = shape.width;
  target.height = shape.height;
}

/**
 * Plain-data snapshot of a context (disposed flag, active operations with
 * target/points, registered entity ids), for logging and tests — the
 * opaque records themselves are deliberately uninspectable.
 */
export function inspectDnd<Data>(dnd: Dnd<Data>): DndSnapshot {
  const state = internals(dnd);
  return {
    disposed: state.disposed,
    status: state.operations.size > 0 ? 'dragging' : 'idle',
    operations: [...state.operations.values()].map((op) => {
      const opState = op[OP_STATE];
      return {
        pointerId: op.pointerId,
        sourceId: op.sourceId,
        targetId: opState.targetId,
        current: { ...opState.current },
        initial: { ...opState.initial },
      };
    }),
    draggables: [...state.draggables.keys()],
    droppables: [...state.droppables.keys()],
  };
}

/** The `Dnd` owning an entity or an operation. */
export function ownerOf<Item, Data>(entity: Draggable<Item, Data>): Dnd<Data>;
export function ownerOf<Item, Data>(entity: Droppable<Item, Data>): Dnd<Data>;
export function ownerOf<Data>(op: DragOperation<Data>): Dnd<Data>;
export function ownerOf(
  entity: Draggable<unknown> | Droppable<unknown> | DragOperation<unknown>
): Dnd<unknown> {
  const opDnd = (entity as DragOperation<unknown>)[OP_DND];
  if (opDnd) {
    return opDnd;
  }
  return (entity as Draggable<unknown>)[OWNER];
}

// ── Monitor ──

export function subscribe<K extends DndEventType, Data>(
  dnd: Dnd<Data>,
  type: K,
  handler: DndEventHandler<K, Data>
): Unsubscribe {
  return internals(dnd).on(type, handler);
}

/**
 * Subscribes to registry changes (entities attaching/detaching via the
 * `drag`/`drop` attachments). This is the hook sensors use to bind/save
 * per-element listeners.
 */
export function subscribeRegistry<Data>(
  dnd: Dnd<Data>,
  listener: RegistryListener<Data>
): Unsubscribe {
  return internals(dnd).subscribeRegistry(listener);
}
