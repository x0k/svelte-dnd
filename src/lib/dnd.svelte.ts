import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import {
  INTERNALS,
  OP_DND,
  OP_STATE,
  OWNER,
  PLATFORM,
  STATE,
} from './internals.ts';
import type {
  AnyPlatform,
  CollisionInput,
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
  Entity,
  NativeEvent,
  OperationState,
  PlatformElement,
  Point,
  PointerId,
  PositionSnapshot,
  RegistryEvent,
  RegistryListener,
  Shape,
  StartOperationInit,
  StopOperationOptions,
  Unsubscribe,
} from './model.ts';

export interface CreateDndOptions<Data, Plat extends AnyPlatform> {
  /**
   * The platform port: how to measure elements (`rectOf`) and resolve
   * targets (`resolveTarget`) in the target environment. Required —
   * there is no built-in default. The DOM platform functions live in
   * `@x0k/svelte-dnd/platforms/dom` (star-import the module as the
   * platform object, or cherry-pick only the functions your
   * plugins require); a custom renderer supplies its own. The
   * element type is derived from the platform
   * (`PlatformElement<Plat>`), so `El` never needs to be spelled out.
   * Type arguments: write none — `Plat` is inferred from the platform
   * (plugin platform requirements are inferred from the plugins and
   * checked against it) and `Data` from typed plugins or the
   * `itemType` carrier prop — or both
   * (`createDnd<Item, typeof platform>({ … })`); TypeScript cannot
   * infer the remaining type parameter when only one is written. To customize
   * targeting, override `resolveTarget` on the platform object you
   * pass ({@linkcode Platform.resolveTarget} — e.g. the generic
   * `resolveTarget` from `@x0k/svelte-dnd/targeting` specialized to
   * your element type, or wrapping the platform's default).
   * (Extensions declare their own
   * additional platform capabilities in their plugin types — e.g.
   * autoscroll requires an `AutoscrollPlatform`, sortable a
   * `LayoutPlatform` — and are checked against the supplied
   * platform.)
   */
  platform: Plat;
  /**
   * Type-only carrier for `Data` (see {@linkcode itemType}): pass
   * `itemType: itemType<Item>()` to pin the payload type while the
   * platform type is inferred. Never invoked.
   */
  itemType?: (item: Data) => void;
  plugins?: DndPlugin<Data, Plat>[];
  /** Context-level modifiers, applied to every move before collision. */
  modifiers?: DragModifier[];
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
  readonly [OP_DND]: Dnd<Data, Plat>;
  readonly [OP_STATE]: OperationStateImpl;

  constructor(dnd: Dnd<Data, Plat>, init: StartOperationInit) {
    this.pointerId = init.pointerId;
    this.sourceId = init.sourceId;
    this[OP_DND] = dnd;
    this[OP_STATE] = new OperationStateImpl(init.point, init.shape);
  }
}

// ── Internal helpers ──

/** Shared immutable default when no modifiers are given. */
const EMPTY_MODIFIERS: readonly DragModifier[] = [];

/** Shared cancel options for stop loops (`stopDrag` only reads `opts`, never mutates it). */
const CANCELED_STOP: StopOperationOptions = { canceled: true };

type DispatchHandlerSets<Data, Plat extends AnyPlatform> = {
  [K in DndEventType]: Set<DndEventHandler<K, Data, Plat>>;
};

function internals<Data, Plat extends AnyPlatform>(dnd: Dnd<Data, Plat>) {
  return dnd[INTERNALS];
}

/** Adjusts a per-key count by `delta`, deleting zeroed keys. */
function bumpCount(
  counts: SvelteMap<string, number>,
  id: string,
  delta: number
): void {
  const next = (counts.get(id) ?? 0) + delta;
  if (next <= 0) {
    counts.delete(id);
  } else {
    counts.set(id, next);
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

/** Internal: registers an attached draggable and notifies registry subscribers. */
export function registerDraggable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Draggable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addDraggable(entity, element);
  });
}

/** Internal: unregisters an attached draggable when its attachment is still current. */
export function unregisterDraggable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Draggable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).removeDraggable(entity, element);
  });
}

/** Internal: registers an attached droppable and notifies registry subscribers. */
export function registerDroppable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Droppable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addDroppable(entity, element);
  });
}

/** Internal: unregisters an attached droppable when its attachment is still current. */
export function unregisterDroppable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Droppable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).removeDroppable(entity, element);
  });
}

/** Internal: registers an attached drag handle. */
export function registerHandle<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  id: string,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addHandle(id, element);
  });
}

/** Internal: unregisters an attached drag handle; returns whether it was attached. */
export function unregisterHandle<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  id: string,
  element: PlatformElement<Plat>
): boolean {
  return untrack(() => internals(dnd).removeHandle(id, element));
}

/** Internal: notifies registry listeners that a draggable's handles changed. */
export function notifyHandlesChanged<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  draggable: Draggable<Data, Data, Plat>
): void {
  untrack(() => {
    const state = internals(dnd);
    state.notifyHandlesChanged(state.draggables.get(draggable.id) ?? draggable);
  });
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
 * cancel active drags, clear registrations and attachment state, and run
 * plugin cleanups.
 */
export function createDnd<Data, Plat extends AnyPlatform>(
  options: CreateDndOptions<Data, Plat>
): Dnd<Data, Plat> {
  const { plugins = [], modifiers = EMPTY_MODIFIERS } = options;
  type El = PlatformElement<Plat>;
  const draggablesMap = new SvelteMap<string, Draggable<Data, Data, Plat>>();
  const droppablesMap = new SvelteMap<string, Droppable<Data, Data, Plat>>();
  const draggableElementsMap = new SvelteMap<string, El>();
  const droppableElementsMap = new SvelteMap<string, El>();
  const draggableHandlesMap = new SvelteMap<string, SvelteSet<El>>();
  const operationsMap = new SvelteMap<PointerId, DragOperation<Data, Plat>>();
  const draggedCountsMap = new SvelteMap<string, number>();
  const targetCountsMap = new SvelteMap<string, number>();
  // Node attachment ownership is bookkeeping only, never read reactively.
  // Each element can carry at most one live attachment per kind (drag,
  // drop, handle); drag and drop may coexist on the same element. This
  // makes overlapping attachments on one node an invalid invariant and
  // lets cleanup compare the registered entity and element directly.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- attachment ownership, not reactive state
  const draggableOwners = new Map<El, string>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- attachment ownership, not reactive state
  const droppableOwners = new Map<El, string>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- attachment ownership, not reactive state
  const handleOwners = new Map<El, string>();
  // Listener registries are plain collections on purpose: they are only
  // iterated during dispatch/attach, never read reactively.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- non-reactive callback registry
  const registryListeners = new Set<RegistryListener<Data, Plat>>();
  // Listener sets are plain collections on purpose: they are only
  // iterated during dispatch, never read reactively.
  /* eslint-disable svelte/prefer-svelte-reactivity -- non-reactive callback registry */
  const dispatchHandlers: DispatchHandlerSets<Data, Plat> = {
    beforeStart: new Set(),
    start: new Set(),
    move: new Set(),
    over: new Set(),
    beforeDrop: new Set(),
    drop: new Set(),
    cancel: new Set(),
    finish: new Set(),
  };
  /* eslint-enable svelte/prefer-svelte-reactivity */
  function handlersFor<Key extends DndEventType>(
    type: Key
  ): Set<DndEventHandler<Key, Data, Plat>>;
  function handlersFor(type: DndEventType) {
    return dispatchHandlers[type];
  }

  function notify(event: RegistryEvent<Data, Plat>): void {
    // Snapshot dispatch (pragmatic-drag-and-drop monitor semantics):
    // listeners added during this notification do not hear it, and
    // listeners removed during it are skipped even if not yet called.
    for (const listener of [...registryListeners]) {
      if (registryListeners.has(listener)) {
        listener(event);
      }
    }
  }

  let disposedFlag = false;
  const assertAlive = (action: string): void => {
    if (disposedFlag) {
      throw new Error(
        `@x0k/svelte-dnd: cannot ${action} on a disposed context`
      );
    }
  };

  const state: DndInternals<Data, Plat> = {
    draggables: draggablesMap,
    droppables: droppablesMap,
    draggableElements: draggableElementsMap,
    droppableElements: droppableElementsMap,
    draggableHandles: draggableHandlesMap,
    operations: operationsMap,
    draggedCounts: draggedCountsMap,
    targetCounts: targetCountsMap,
    cleanups: [],
    modifiers,
    get disposed() {
      return disposedFlag;
    },
    set disposed(value) {
      disposedFlag = value;
    },
    addDraggable(entity, element) {
      assertAlive('register a draggable');
      if (draggableOwners.has(element)) {
        throw new Error(
          '@x0k/svelte-dnd: element already has a draggable attachment'
        );
      }
      draggableOwners.set(element, entity.id);
      draggablesMap.set(entity.id, entity);
      draggableElementsMap.set(entity.id, element);
      notify({ type: 'draggable', entity, added: true });
    },
    removeDraggable(entity, element) {
      if (draggableOwners.get(element) !== entity.id) {
        return;
      }
      draggableOwners.delete(element);
      if (draggableElementsMap.get(entity.id) !== element) {
        return;
      }
      if (draggablesMap.get(entity.id) !== entity) {
        return;
      }
      draggableElementsMap.delete(entity.id);
      draggablesMap.delete(entity.id);
      notify({ type: 'draggable', entity, added: false });
    },
    addDroppable(entity, element) {
      assertAlive('register a droppable');
      if (droppableOwners.has(element)) {
        throw new Error(
          '@x0k/svelte-dnd: element already has a droppable attachment'
        );
      }
      droppableOwners.set(element, entity.id);
      droppablesMap.set(entity.id, entity);
      droppableElementsMap.set(entity.id, element);
      notify({ type: 'droppable', entity, added: true });
    },
    removeDroppable(entity, element) {
      if (droppableOwners.get(element) !== entity.id) {
        return;
      }
      droppableOwners.delete(element);
      if (droppableElementsMap.get(entity.id) !== element) {
        return;
      }
      if (droppablesMap.get(entity.id) !== entity) {
        return;
      }
      droppableElementsMap.delete(entity.id);
      droppablesMap.delete(entity.id);
      notify({ type: 'droppable', entity, added: false });
    },
    addHandle(id, element) {
      assertAlive('attach a handle');
      if (handleOwners.has(element)) {
        throw new Error(
          '@x0k/svelte-dnd: element already has a handle attachment'
        );
      }
      handleOwners.set(element, id);
      let handles = draggableHandlesMap.get(id);
      if (!handles) {
        handles = new SvelteSet();
        draggableHandlesMap.set(id, handles);
      }
      handles.add(element);
    },
    removeHandle(id, element) {
      if (handleOwners.get(element) !== id) {
        return false;
      }
      handleOwners.delete(element);
      const handles = draggableHandlesMap.get(id);
      if (handles) {
        handles.delete(element);
        if (handles.size === 0) {
          draggableHandlesMap.delete(id);
        }
      }
      return true;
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
    addOperation(op) {
      operationsMap.set(op.pointerId, op);
    },
    removeOperation(pointerId, op) {
      if (operationsMap.get(pointerId) === op) {
        operationsMap.delete(pointerId);
      }
    },
    adjustDraggedCount(id, delta) {
      bumpCount(draggedCountsMap, id, delta);
    },
    adjustTargetCount(id, delta) {
      bumpCount(targetCountsMap, id, delta);
    },
    has(type) {
      return dispatchHandlers[type].size > 0;
    },
    emit(event) {
      const handlers = handlersFor(event.type);
      // Snapshot dispatch (pragmatic-drag-and-drop monitor semantics):
      // handlers added during this dispatch do not hear it, and
      // handlers removed during it are skipped even if not yet called.
      // The membership check keeps removal effective despite the copy.
      for (const handler of [...handlers]) {
        if (handlers.has(handler)) {
          handler(event);
        }
      }
    },
    on(type, handler) {
      assertAlive('subscribe to drag events');
      const handlers = handlersFor(type);
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    resolveTargetOption(dndInstance, op) {
      // Called as a method on the platform object (`this` preserved
      // for method-style platforms).
      return options.platform.resolveTarget(dndInstance, op);
    },
  };

  const instance: Dnd<Data, Plat> = {
    [PLATFORM]: options.platform,
    [INTERNALS]: state,
    [Symbol.dispose]: () => {
      untrack(() => {
        if (state.disposed) {
          return;
        }
        // Stop operations before marking disposed (see `DndPlugin`).
        for (const pointerId of state.operations.keys()) {
          stopDragInternal(instance, pointerId, CANCELED_STOP);
        }
        state.disposed = true;
        for (const cleanup of state.cleanups.splice(0)) {
          cleanup();
        }
        draggablesMap.clear();
        droppablesMap.clear();
        draggableElementsMap.clear();
        droppableElementsMap.clear();
        draggableHandlesMap.clear();
        draggableOwners.clear();
        droppableOwners.clear();
        handleOwners.clear();
      });
    },
  };

  for (const plugin of plugins) {
    // `DndPlugin` requires a cleanup return; no runtime guard.
    state.cleanups.push(plugin(instance));
  }

  return instance;
}

/**
 * Inference carrier for a context's payload type, for use as the
 * `itemType` option of `createDnd`:
 * `createDnd({ platform, itemType: itemType<Item>(), … })` pins
 * `Data` to `Item` while the platform type is still inferred from
 * the platform argument (TypeScript cannot infer remaining type
 * parameters once any type argument is written, so
 * `createDnd<Item>({ … })` alone cannot). The returned function is
 * never called; it exists only to carry the type.
 */
export function itemType<Item>(): (item: Item) => void {
  return () => {};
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

function stopDragInternal<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  pointerId: PointerId,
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

// ── Accessors ──

/** The platform supplied at `createDnd` for this context (typed by the plugins' requirements). */
export function platformOf<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): Plat {
  return dnd[PLATFORM];
}

export function operations<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<PointerId, DragOperation<Data, Plat>> {
  return internals(dnd).operations;
}

/** The first active operation, if any (the common single-drag case). */
export function operation<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DragOperation<Data, Plat> | undefined {
  return internals(dnd).operations.values().next().value;
}

export function status<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DragStatus {
  return internals(dnd).operations.size > 0 ? 'dragging' : 'idle';
}

export function draggables<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<string, Draggable<Data, Data, Plat>> {
  return internals(dnd).draggables;
}

export function droppables<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): ReadonlyMap<string, Droppable<Data, Data, Plat>> {
  return internals(dnd).droppables;
}

export function sourceOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Draggable<Data, Data, Plat> | undefined {
  return internals(op[OP_DND]).draggables.get(op.sourceId);
}

export function targetOf<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Droppable<Data, Data, Plat> | undefined {
  const targetId = op[OP_STATE].targetId;
  return targetId !== undefined
    ? internals(op[OP_DND]).droppables.get(targetId)
    : undefined;
}

export function targetIdOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): string | undefined {
  return op[OP_STATE].targetId;
}

/**
 * The live current point of an operation, updated in place on every move.
 * Zero-allocation read for hot paths (plugins, render loops). The returned
 * object is shared — treat it as read-only; use `positionOf()` for a snapshot.
 */
export function currentPointOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  return op[OP_STATE].current;
}

export function positionOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): PositionSnapshot {
  const opState = op[OP_STATE];
  return {
    current: { ...opState.current },
    initial: { ...opState.initial },
  };
}

export function deltaOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Point {
  const opState = op[OP_STATE];
  return {
    x: opState.current.x - opState.initial.x,
    y: opState.current.y - opState.initial.y,
  };
}

export function shapeOf<T, Plat extends AnyPlatform>(
  op: DragOperation<T, Plat>
): Shape {
  return { ...op[OP_STATE].shape };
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
    const target = op[OP_STATE].shape;
    target.left = shape.left;
    target.top = shape.top;
    target.width = shape.width;
    target.height = shape.height;
  });
}

/**
 * Plain-data snapshot of a context (disposed flag, active operations with
 * target/points, registered entity ids), for logging and tests — the
 * opaque records themselves are deliberately uninspectable.
 */
export function inspectDnd<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DndSnapshot {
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
export function ownerOf<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat> | DragOperation<Data, Plat>
): Dnd<Data, Plat> {
  if (OP_DND in entity) {
    return entity[OP_DND];
  }
  return entity[OWNER];
}

// ── Monitor ──

export function subscribe<
  K extends DndEventType,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, Plat>,
  type: K,
  handler: DndEventHandler<K, Data, Plat>
): Unsubscribe {
  return internals(dnd).on(type, handler);
}

/**
 * Subscribes to registry changes (entities attaching/detaching via the
 * `drag`/`drop` attachments). This is the hook sensors use to bind/save
 * per-element listeners.
 */
export function subscribeRegistry<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  listener: RegistryListener<Data, Plat>
): Unsubscribe {
  return internals(dnd).subscribeRegistry(listener);
}
