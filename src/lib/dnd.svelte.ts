import { flushSync } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

import { rectContains } from './helpers/collision.ts';
import { INTERNALS, OP_DND, OP_STATE, OWNER, STATE } from './internals.ts';
import type {
  Collision,
  DeepReadonly,
  Dnd,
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
  // Deep $state: the point object is mutated in place on every move, so
  // the hot path allocates nothing; field reads stay reactive.
  current = $state({ x: 0, y: 0 });
  initial: { x: number; y: number };
  shape: Shape;

  constructor(point: Point, shape: Shape) {
    this.initial = { ...point };
    this.shape = { ...shape };
    this.current = { ...point };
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

function internals<Data>(dnd: Dnd<Data>) {
  return dnd[INTERNALS];
}

/** The runtime maps are `SvelteMap`s; only this package mutates them. */
function mutableMap<K, V>(map: ReadonlyMap<K, V>): Map<K, V> {
  return map as Map<K, V>;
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

  const state: DndInternals<Data> = {
    draggables: draggablesMap,
    droppables: droppablesMap,
    operations: operationsMap,
    cleanups: [],
    modifiers,
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- identity cache, not reactive state
    draggableCache: new Map(),
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- identity cache, not reactive state
    droppableCache: new Map(),
    disposed: false,
    addDraggable(entity) {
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
    subscribeRegistry(listener) {
      registryListeners.add(listener);
      return () => {
        registryListeners.delete(listener);
      };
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
      state.disposed = true;
      for (const pointerId of state.operations.keys()) {
        stopDrag(instance, pointerId, { canceled: true });
      }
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
 * that already has one cancels the previous operation first. A `beforeStart`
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
  if (state.operations.has(init.pointerId)) {
    stopDrag(dnd, init.pointerId, { canceled: true });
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
  emit(dnd, { type: 'start', op });
  const sourceEntity = state.draggables.get(op.sourceId);
  sourceEntity?.[STATE].options.onStart?.(sourceEntity, op);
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
  if (event) {
    emit(dnd, { type: 'move', op, event });
  }
  const next = state.resolveTargetOption(dnd, op);
  const nextId = next?.id;
  const prev =
    opState.targetId !== undefined
      ? state.droppables.get(opState.targetId)
      : undefined;
  if (opState.targetId !== nextId) {
    if (sourceEntity) {
      prev?.[STATE].options.onLeave?.(sourceEntity, op);
      next?.[STATE].options.onEnter?.(sourceEntity, op);
    }
    opState.targetId = nextId;
    emit(dnd, { type: 'over', op, targetId: nextId });
    if (sourceEntity) {
      next?.[STATE].options.onMove?.(sourceEntity, op, event);
    }
  } else if (sourceEntity) {
    next?.[STATE].options.onMove?.(sourceEntity, op, event);
  }
  sourceEntity?.[STATE].options.onMove?.(sourceEntity, op, event);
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
 * transforms were still displacing its visual rect).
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
  const sourceEntity = state.draggables.get(op.sourceId);
  const prevTarget =
    opState.targetId !== undefined
      ? state.droppables.get(opState.targetId)
      : undefined;
  let targetEntity = prevTarget;
  if (!opts.canceled && sourceEntity) {
    targetEntity = state.resolveTargetOption(dnd, op);
  }

  let reason: 'drop' | 'cancel' =
    !opts.canceled && targetEntity && sourceEntity ? 'drop' : 'cancel';

  if (sourceEntity) {
    prevTarget?.[STATE].options.onLeave?.(sourceEntity, op);
    opState.targetId = targetEntity?.id;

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
      }
    }

    if (reason === 'drop' && targetEntity) {
      const data = sourceEntity[STATE].options.data?.() as
        | DeepReadonly<Data>
        | undefined;
      sourceEntity[STATE].options.onBeforeDrop?.(data, sourceEntity, op);
      emit(dnd, { type: 'drop', op, data });
      flushSync(() => {
        targetEntity[STATE].options.onDrop?.(
          data as never,
          sourceEntity as never,
          op
        );
      });
    } else {
      emit(dnd, { type: 'cancel', op });
    }
  } else {
    emit(dnd, { type: 'cancel', op });
  }

  mutableMap(state.operations).delete(pointerId);
  emit(dnd, { type: 'finish', op, reason });
}

// ── Targeting ──

/**
 * Default targeting strategy: among registered, non-disabled droppables that
 * accept the source, picks the one whose detector gives the best (lowest)
 * score. Exported so custom `resolveTarget` options can compose with it.
 */
function forEachCollision<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>,
  visit: (droppable: Droppable<Data, Data>, score: number) => void
): void {
  const state = internals(dnd);
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return;
  }
  // One input object reused for every detector call in this resolution.
  const opState = op[OP_STATE];
  const input = { point: opState.current, shape: opState.shape };
  for (const droppable of state.droppables.values()) {
    const entityState = droppable[STATE];
    if (entityState.options.disabled || !entityState.element?.isConnected) {
      continue;
    }
    if (!(entityState.options.accepts?.(draggable) ?? true)) {
      continue;
    }
    const rect = entityState.element.getBoundingClientRect();
    const score = (entityState.options.detect ?? rectContains)(input, rect);
    if (score !== null) {
      visit(droppable, score);
    }
  }
}

export function resolveTarget<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Droppable<Data, Data> | undefined {
  let best: Droppable<Data, Data> | undefined;
  let bestScore = Infinity;
  forEachCollision(dnd, op, (droppable, score) => {
    if (score < bestScore) {
      best = droppable;
      bestScore = score;
    }
  });
  return best;
}

/**
 * Every droppable the default detector pipeline scores for this operation,
 * sorted ascending by score (best first, ties in registration order).
 * Uses detector scoring regardless of any custom `resolveTarget`;
 * `target(op)` remains the resolver's actual pick.
 */
export function collisions<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Collision<Data>[] {
  const result: Collision<Data>[] = [];
  forEachCollision(dnd, op, (droppable, score) => {
    result.push({ droppable, score });
  });
  result.sort((a, b) => a.score - b.score);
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

export function source<Data>(
  op: DragOperation<Data>
): Draggable<Data, Data> | undefined {
  return internals(op[OP_DND]).draggables.get(op.sourceId);
}

export function target<Data>(
  op: DragOperation<Data>
): Droppable<Data, Data> | undefined {
  const targetId = op[OP_STATE].targetId;
  return targetId !== undefined
    ? internals(op[OP_DND]).droppables.get(targetId)
    : undefined;
}

export function targetId<T>(op: DragOperation<T>): string | undefined {
  return op[OP_STATE].targetId;
}

/**
 * The live current point of an operation, updated in place on every move.
 * Zero-allocation read for hot paths (plugins, render loops). The returned
 * object is shared — treat it as read-only; use `position()` for a snapshot.
 */
export function currentPoint<T>(op: DragOperation<T>): Point {
  return op[OP_STATE].current;
}

export function position<T>(op: DragOperation<T>): PositionSnapshot {
  const opState = op[OP_STATE];
  return {
    current: { ...opState.current },
    initial: { ...opState.initial },
  };
}

export function delta<T>(op: DragOperation<T>): Point {
  const opState = op[OP_STATE];
  return {
    x: opState.current.x - opState.initial.x,
    y: opState.current.y - opState.initial.y,
  };
}

export function shape<T>(op: DragOperation<T>): Shape {
  return { ...op[OP_STATE].shape };
}

/** The `Dnd` owning an entity or an operation. */
export function owner<Item, Data>(entity: Draggable<Item, Data>): Dnd<Data>;
export function owner<Item, Data>(entity: Droppable<Item, Data>): Dnd<Data>;
export function owner<Data>(op: DragOperation<Data>): Dnd<Data>;
export function owner(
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
