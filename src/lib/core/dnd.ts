import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import type { Point } from '../helpers/collision.ts';
import type { DragModifier } from '../helpers/modifiers.ts';
import type {
  Draggable,
  Droppable,
  Entity,
  RegistryEvent,
  RegistryListener,
} from './entities.ts';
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
/**
 * A plugin. `Plat` is the platform capability this plugin requires —
 * plugins carry their platform dependencies in their type, so the
 * plugins array collectively forms the end platform type the user
 * provides to `createDnd` (e.g. autoscroll requires an
 * `AutoscrollPlatform<Plat>`). The element type needs no separate
 * parameter: it is derived from the platform
 * (`PlatformElement<Plat>`).
 *
 * A plugin factory may instead return a *generic* plugin —
 * `<Data, Plat extends AnyPlatform>(dnd: Dnd<Data, Req<Plat>>) =>
 * Unsubscribe`, where `Req<Plat>` is the factory's platform
 * requirement for a platform of type `Plat` (the built-in
 * sensors/autoscroll/ghost do; see e.g. `PointerSensorPlugin`). A
 * generic plugin instantiates at the `createDnd` plugins position,
 * so the instance can be created and stored before any context (or
 * platform) exists, instead of the factory needing the context's
 * types up front.
 */
export type DndPlugin<Data, Plat extends AnyPlatform> = (
  dnd: Dnd<Data, Plat>
) => Unsubscribe;

// ── Context ──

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
  subscribeRegistry(listener: RegistryListener<Data, Plat>): Unsubscribe;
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
  emit<K extends DndEventType>(
    event: { type: K } & DndEventMap<Data, Plat>[K]
  ): void;
  on<K extends DndEventType>(
    type: K,
    handler: DndEventHandler<K, Data, Plat>
  ): Unsubscribe;
  resolveTargetOption(
    dnd: Dnd<Data, Plat>,
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined;
}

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
   * `resolveTarget` from the core barrel (`@x0k/svelte-dnd`) specialized to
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

// ── Internal helpers ──

type DispatchHandlerSets<Data, Plat extends AnyPlatform> = {
  [K in DndEventType]: Set<DndEventHandler<K, Data, Plat>>;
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
  const draggableOwners = new Map<El, string>();
  const droppableOwners = new Map<El, string>();
  const handleOwners = new Map<El, string>();
  // Listener registries are plain collections on purpose: they are only
  // iterated during dispatch/attach, never read reactively.
  const registryListeners = new Set<RegistryListener<Data, Plat>>();
  // Listener sets are plain collections on purpose: they are only
  // iterated during dispatch, never read reactively.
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
