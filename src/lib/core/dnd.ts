import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import { PACKAGE_NAME } from '../constants.ts';
import type { Point } from '../helpers/collision.ts';
import type { DragModifier } from '../helpers/modifiers.ts';
import type { Draggable, Droppable, Entity } from './entities.ts';
import { OWNER, PLATFORM, STATE } from './internals.ts';
import type {
  DragOperation,
  PointerId,
  StopReason,
} from './operations.svelte.ts';
import { stopDragInternal } from './operations.svelte.ts';
import type { AnyPlatform, NativeEvent, PlatformElement } from './platform.ts';
import { CANCELED_STOP, EMPTY_MODIFIERS, internals } from './state.ts';

// ── Events ──

export interface DndEventMap<Data, Plat extends AnyPlatform> {
  beforeStart: { op: DragOperation<Data, Plat>; preventDefault(): void };
  start: { op: DragOperation<Data, Plat> };
  move: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  over: { op: DragOperation<Data, Plat>; targetId: string | undefined };
  beforeDrop: { op: DragOperation<Data, Plat>; preventDefault(): void };
  drop: {
    op: DragOperation<Data, Plat>;
    data: Data;
    event?: NativeEvent;
  };
  cancel: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  finish: {
    op: DragOperation<Data, Plat>;
    reason: StopReason;
    event?: NativeEvent;
  };
  /**
   * Geometry may have changed under an active operation, before
   * `refreshDrag` or drop-time target re-resolution.
   */
  layoutChange: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  /**
   * A draggable attached or detached. Only one node is expected to be
   * live per entity id: binding a descriptor for an existing id on
   * another node replaces the previous registration and emits
   * `added: true` for the new entity without an `added: false` for the
   * replaced one; track entries by id, not entity identity.
   */
  draggable: { entity: Draggable<Data, Data, Plat>; added: boolean };
  /** A droppable attached or detached. */
  droppable: { entity: Droppable<Data, Data, Plat>; added: boolean };
  /** A draggable's handle set changed. */
  handles: { entity: Draggable<Data, Data, Plat> };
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

export type Unsubscribe = () => void;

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
 * Contract: the factory must clean up resources it acquires before
 * throwing (setup failure is fatal — earlier plugins are not rolled back),
 * and the returned cleanup must be idempotent and must not throw. Disposal
 * stops active operations while the context is still alive, marks it
 * disposed, then runs cleanups in plugin order without isolating failures.
 *
 * Consumer callbacks (`subscribe` handlers and entity hooks) must not
 * throw either; errors propagate to the caller of
 * `startDrag`/`moveDrag`/`stopDrag` (for `startDrag`, recover with
 * `stopDrag` or disposal).
 */
export type DndPlugin<Data, Plat extends AnyPlatform> = (
  dnd: Dnd<Data, Plat>
) => Unsubscribe;

// ── Internals ──

/**
 * Internal context state, reached through getter/action functions only.
 * Maps are typed read-only from the outside (the runtime `SvelteMap`s are
 * mutated only by this package), while mutations go through methods.
 */
export interface DndInternals<Data, Plat extends AnyPlatform> {
  readonly draggables: ReadonlyMap<string, Draggable<Data, Data, Plat>>;
  readonly droppables: ReadonlyMap<string, Droppable<Data, Data, Plat>>;
  /** Currently attached element per registered draggable id. */
  readonly draggableElements: ReadonlyMap<string, PlatformElement<Plat>>;
  /** Currently attached element per registered droppable id. */
  readonly droppableElements: ReadonlyMap<string, PlatformElement<Plat>>;
  /** Attached handle elements per draggable id (shared across replacements). */
  readonly draggableHandles: ReadonlyMap<
    string,
    ReadonlySet<PlatformElement<Plat>>
  >;
  readonly operations: ReadonlyMap<PointerId, DragOperation<Data, Plat>>;
  /** Per-source active-operation counts backing `isDragged` (keyed reads). */
  readonly draggedCounts: ReadonlyMap<string, number>;
  /** Per-droppable targeting counts backing `isOver` (refcounted). */
  readonly targetCounts: ReadonlyMap<string, number>;
  readonly cleanups: Unsubscribe[];
  readonly modifiers: readonly DragModifier[];
  disposed: boolean;
  addDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  removeDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  addDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  removeDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  addHandle(id: string, element: PlatformElement<Plat>): void;
  /** Removes one handle attachment; returns whether it was still attached. */
  removeHandle(id: string, element: PlatformElement<Plat>): boolean;
  /** Notifies registry listeners that a draggable's handles changed. */
  notifyHandlesChanged(entity: Draggable<Data, Data, Plat>): void;
  /** Registers a started operation under its pointer id. */
  addOperation(op: DragOperation<Data, Plat>): void;
  /** Removes `pointerId` from the operations map only while it still maps to `op`. */
  removeOperation(pointerId: PointerId, op: DragOperation<Data, Plat>): void;
  /** Adjusts the active-source count backing `isDragged`. */
  adjustDraggedCount(id: string, delta: number): void;
  /** Adjusts the active-target count backing `isOver`. */
  adjustTargetCount(id: string, delta: number): void;
  /** Whether any handler is registered for `type`. */
  has(type: DndEventType): boolean;
  emit<Key extends DndEventType>(
    event: { type: Key } & DndEventMap<Data, Plat>[Key]
  ): void;
  on<Key extends DndEventType>(
    type: Key,
    handler: (event: { type: Key } & DndEventMap<Data, Plat>[Key]) => void
  ): Unsubscribe;
  resolveTargetOption(
    dnd: Dnd<Data, Plat>,
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined;
}

/** A drag-and-drop context. */
export interface Dnd<Data, Plat extends AnyPlatform> {
  /** The platform supplied at `createDnd` (injected config, not state). */
  readonly [PLATFORM]: Plat;
  readonly [STATE]: DndInternals<Data, Plat>;
  [Symbol.dispose]: () => void;
}

/** Plain-data snapshot of a context, for logging/tests (`inspectDnd`). */
export interface DndSnapshot {
  disposed: boolean;
  status: DragStatus;
  operations: {
    pointerId: PointerId;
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
   * The platform port: how to measure elements (`rectOf`) and resolve
   * targets (`resolveTarget`). Required — the DOM functions live at
   * `@x0k/svelte-dnd/platforms/dom` (star-import or cherry-pick); custom
   * renderers supply their own. `Plat` is inferred from this object and
   * `Data` from typed plugins or `itemType: itemType<Item>()`, so prefer
   * no explicit type arguments. The element type is derived from the
   * platform (`PlatformElement<Plat>`), and plugin requirements (e.g.
   * `AutoscrollPlatform`) are checked against it. To customize targeting,
   * wrap or replace `resolveTarget` on the platform object.
   */
  platform: Plat;
  /**
   * Type-only carrier for `Data` (see {@linkcode itemType}): pass
   * `itemType: itemType<Item>()` to pin the payload type while the
   * platform type is inferred. Never invoked.
   */
  itemType?: (item: Data) => void;
  /** Plugins installed on this context (in order). */
  plugins?: DndPlugin<Data, Plat>[];
  /** Context-level modifiers, applied to every move before collision. */
  modifiers?: DragModifier[];
}

// ── Internal helpers ──

type DispatchHandlerSets<Data, Plat extends AnyPlatform> = {
  [K in DndEventType]: Set<
    (event: { type: K } & DndEventMap<Data, Plat>[K]) => void
  >;
};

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
  const draggableOwners = new Map<El, string>();
  const droppableOwners = new Map<El, string>();
  const handleOwners = new Map<El, string>();
  // Listener collections are plain Sets on purpose: they are only iterated
  // during dispatch/attach, never read reactively.
  const dispatchHandlers: DispatchHandlerSets<Data, Plat> = {
    beforeStart: new Set(),
    start: new Set(),
    move: new Set(),
    over: new Set(),
    beforeDrop: new Set(),
    drop: new Set(),
    cancel: new Set(),
    finish: new Set(),
    draggable: new Set(),
    droppable: new Set(),
    handles: new Set(),
    layoutChange: new Set(),
  };
  function handlersFor<Key extends DndEventType>(
    type: Key
  ): DispatchHandlerSets<Data, Plat>[Key] {
    return dispatchHandlers[type];
  }
  /** Snapshot dispatch (pragmatic-drag-and-drop monitor semantics). */
  function dispatch<Key extends DndEventType>(
    event: { type: Key } & DndEventMap<Data, Plat>[Key]
  ): void {
    // Handlers added during this dispatch do not hear it, and handlers
    // removed during it are skipped even if not yet called. The membership
    // check keeps removal effective despite the copy.
    const handlers = handlersFor(event.type);
    for (const handler of [...handlers]) {
      if (handlers.has(handler)) {
        handler(event);
      }
    }
  }

  let disposedFlag = false;
  const assertAlive = (action: string): void => {
    if (disposedFlag) {
      throw new Error(
        `${PACKAGE_NAME}: cannot ${action} on a disposed context`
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
          `${PACKAGE_NAME}: element already has a draggable attachment`
        );
      }
      draggableOwners.set(element, entity.id);
      draggablesMap.set(entity.id, entity);
      draggableElementsMap.set(entity.id, element);
      dispatch({
        type: 'draggable',
        entity,
        added: true,
      });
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
      dispatch({
        type: 'draggable',
        entity,
        added: false,
      });
    },
    addDroppable(entity, element) {
      assertAlive('register a droppable');
      if (droppableOwners.has(element)) {
        throw new Error(
          `${PACKAGE_NAME}: element already has a droppable attachment`
        );
      }
      droppableOwners.set(element, entity.id);
      droppablesMap.set(entity.id, entity);
      droppableElementsMap.set(entity.id, element);
      dispatch({
        type: 'droppable',
        entity,
        added: true,
      });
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
      dispatch({
        type: 'droppable',
        entity,
        added: false,
      });
    },
    addHandle(id, element) {
      assertAlive('attach a handle');
      if (handleOwners.has(element)) {
        throw new Error(
          `${PACKAGE_NAME}: element already has a handle attachment`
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
      dispatch({
        type: 'handles',
        entity,
      });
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
    emit<Key extends DndEventType>(
      event: { type: Key } & DndEventMap<Data, Plat>[Key]
    ) {
      dispatch(event);
    },
    on<Key extends DndEventType>(
      type: Key,
      handler: (event: { type: Key } & DndEventMap<Data, Plat>[Key]) => void
    ) {
      assertAlive(`subscribe to "${type}" events`);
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
    [STATE]: state,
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
      const opState = op[STATE];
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
  subject: Entity<Item, Data, Plat> | DragOperation<Data, Plat>
): Dnd<Data, Plat> {
  return subject[OWNER];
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
