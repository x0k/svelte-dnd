import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

import { PACKAGE_NAME } from '../constants.js';
import type { DragModifier } from '../helpers/modifiers.js';
import type {
  CreateDndOptions,
  Dnd,
  DndBrand,
  DndEventHandler,
  DndEventMap,
  DndEventType,
  DND_BRAND,
} from './dnd.js';
import {
  asDraggable,
  asDroppable,
  asEntity,
  DraggableImpl,
  type Draggable,
  type Droppable,
  type Entity,
} from './entities.js';
import { HandleStore } from './handles.js';
import {
  asOperation,
  stopDragInternal,
  type DragOperation,
  type PointerId,
} from './operations.svelte.js';
import type { AnyPlatform, PlatformElement, Unsubscribe } from './platform.js';

/** Typed handler sets, one per event type. */
type DispatchHandlerSets<Data, Plat extends AnyPlatform> = {
  [K in DndEventType]: Set<DndEventHandler<K, Data, Plat>>;
};

/**
 * Owns draggable/droppable descriptors, their attached elements, and the
 * single source of truth for registration/replacement semantics.
 */
export class EntityStore<Data, Plat extends AnyPlatform> {
  readonly draggables = new SvelteMap<string, Draggable<Data, Data, Plat>>();
  readonly droppables = new SvelteMap<string, Droppable<Data, Data, Plat>>();
  /** Currently attached element per registered draggable id. */
  readonly draggableElements = new SvelteMap<string, PlatformElement<Plat>>();
  /** Currently attached element per registered droppable id. */
  readonly droppableElements = new SvelteMap<string, PlatformElement<Plat>>();

  // Node ownership is bookkeeping only, never read reactively. Each element
  // can carry at most one live attachment per kind; drag and drop may coexist
  // on one element. Cleanup compares the registered element directly.
  private readonly draggableOwners = new Map<PlatformElement<Plat>, string>();
  private readonly droppableOwners = new Map<PlatformElement<Plat>, string>();

  constructor(
    private readonly readPlatform: () => Plat,
    private readonly assertAlive: (action: string) => void
  ) {}

  addDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    this.assertAlive('register a draggable');
    if (this.draggableOwners.has(element)) {
      throw new Error(
        `${PACKAGE_NAME}: element already has a draggable attachment`
      );
    }
    this.draggableOwners.set(element, entity.id);
    this.draggables.set(entity.id, entity);
    this.draggableElements.set(entity.id, element);
  }

  /** Unregisters when still current; returns whether the event should fire. */
  removeDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): boolean {
    if (this.draggableOwners.get(element) !== entity.id) {
      return false;
    }
    this.draggableOwners.delete(element);
    if (
      this.draggableElements.get(entity.id) !== element ||
      this.draggables.get(entity.id) !== entity
    ) {
      return false;
    }
    this.draggableElements.delete(entity.id);
    this.draggables.delete(entity.id);
    return true;
  }

  addDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    this.assertAlive('register a droppable');
    if (this.droppableOwners.has(element)) {
      throw new Error(
        `${PACKAGE_NAME}: element already has a droppable attachment`
      );
    }
    this.droppableOwners.set(element, entity.id);
    this.droppables.set(entity.id, entity);
    this.droppableElements.set(entity.id, element);
  }

  /** Unregisters when still current; returns whether the event should fire. */
  removeDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): boolean {
    if (this.droppableOwners.get(element) !== entity.id) {
      return false;
    }
    this.droppableOwners.delete(element);
    if (
      this.droppableElements.get(entity.id) !== element ||
      this.droppables.get(entity.id) !== entity
    ) {
      return false;
    }
    this.droppableElements.delete(entity.id);
    this.droppables.delete(entity.id);
    return true;
  }

  /** Resolves the current descriptor for an id, falling back to the argument. */
  currentDraggable<Item>(
    draggable: Draggable<Item, Data, Plat>
  ): Draggable<Item, Data, Plat> {
    return (
      (this.draggables.get(draggable.id) as
        | Draggable<Item, Data, Plat>
        | undefined) ?? draggable
    );
  }

  /** Resolves the current droppable descriptor for an id. */
  currentDroppable<Item>(
    droppable: Droppable<Item, Data, Plat>
  ): Droppable<Item, Data, Plat> {
    return (
      (this.droppables.get(droppable.id) as
        | Droppable<Item, Data, Plat>
        | undefined) ?? droppable
    );
  }

  /** Authority for targeting eligibility (shared by `accepts` and scoring). */
  isEligible<Item extends Data>(
    droppable: Droppable<Item, Data, Plat>,
    draggable: Draggable<Item, Data, Plat>
  ): boolean {
    const current = asDroppable(this.currentDroppable(droppable));
    const element = this.droppableElements.get(current.id);
    if (element === undefined) {
      return false;
    }
    return (
      !current.disabled &&
      this.readPlatform().isAttached(element) &&
      current.accepts(this.currentDraggable(draggable))
    );
  }

  elementOf<Item>(
    entity: Entity<Item, Data, Plat>
  ): PlatformElement<Plat> | undefined {
    return asEntity(entity) instanceof DraggableImpl
      ? this.draggableElements.get(entity.id)
      : this.droppableElements.get(entity.id);
  }

  isDisabled<Item>(entity: Entity<Item, Data, Plat>): boolean {
    const current = asEntity(entity);
    if (current instanceof DraggableImpl) {
      const registered = this.draggables.get(entity.id);
      return (registered ? asDraggable(registered) : current).disabled;
    }
    const registered = this.droppables.get(entity.id);
    return (registered ? asDroppable(registered) : current).disabled;
  }

  clear(): void {
    this.draggables.clear();
    this.droppables.clear();
    this.draggableElements.clear();
    this.droppableElements.clear();
    this.draggableOwners.clear();
    this.droppableOwners.clear();
  }
}

/**
 * Owns active operations. Derived flags (`isDragged` / `isOver`) scan the
 * small operations map instead of maintaining separate count maps.
 */
export class OperationStore<Data, Plat extends AnyPlatform> {
  readonly active = new SvelteMap<PointerId, DragOperation<Data, Plat>>();

  add(op: DragOperation<Data, Plat>): void {
    this.active.set(op.pointerId, op);
  }

  remove(pointerId: PointerId, op: DragOperation<Data, Plat>): void {
    if (this.active.get(pointerId) === op) {
      this.active.delete(pointerId);
    }
  }

  isDragged(sourceId: string): boolean {
    for (const op of this.active.values()) {
      if (op.sourceId === sourceId) {
        return true;
      }
    }
    return false;
  }

  isOver(targetId: string): boolean {
    for (const op of this.active.values()) {
      if (asOperation(op).targetId === targetId) {
        return true;
      }
    }
    return false;
  }

  clear(): void {
    this.active.clear();
  }
}

/**
 * Implementation of the runtime contract. Composes the entity and
 * operation stores, dispatches lifecycle events, and owns teardown. It is
 * also the public `Dnd` record, so no wrapper object is needed.
 */
export class DndRuntime<Data, Plat extends AnyPlatform> implements Dnd<
  Data,
  Plat
> {
  declare readonly [DND_BRAND]: DndBrand<Data, Plat>;
  #entityStore: EntityStore<Data, Plat>;
  #operationStore: OperationStore<Data, Plat>;
  #handles = new HandleStore<Data, Plat>();
  #cleanups: Unsubscribe[] = [];
  #owned = new Set<Unsubscribe>();
  #disposed = false;
  #options: CreateDndOptions<Data, Plat>;

  // Listener collections are plain Sets on purpose: they are only iterated
  // during dispatch, never read reactively.
  #handlers: DispatchHandlerSets<Data, Plat> = {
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
    layoutChange: new Set(),
  };

  constructor(options: CreateDndOptions<Data, Plat>) {
    this.#options = options;
    this.#entityStore = new EntityStore(
      () => this.#options.platform,
      (action) => this.assertAlive(action)
    );
    this.#operationStore = new OperationStore();
  }

  get platform(): Plat {
    return this.#options.platform;
  }

  get handles(): HandleStore<Data, Plat> {
    return this.#handles;
  }

  get modifiers(): readonly DragModifier[] {
    return this.#options.modifiers ?? [];
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  get draggables(): ReadonlyMap<string, Draggable<Data, Data, Plat>> {
    return this.#entityStore.draggables;
  }

  get droppables(): ReadonlyMap<string, Droppable<Data, Data, Plat>> {
    return this.#entityStore.droppables;
  }

  get draggableElements(): ReadonlyMap<string, PlatformElement<Plat>> {
    return this.#entityStore.draggableElements;
  }

  get droppableElements(): ReadonlyMap<string, PlatformElement<Plat>> {
    return this.#entityStore.droppableElements;
  }

  get operations(): ReadonlyMap<PointerId, DragOperation<Data, Plat>> {
    return this.#operationStore.active;
  }

  addDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    this.#entityStore.addDraggable(entity, element);
    this.emit({ type: 'draggable', entity, added: true });
  }

  removeDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    if (this.#entityStore.removeDraggable(entity, element)) {
      this.emit({ type: 'draggable', entity, added: false });
    }
  }

  addDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    this.#entityStore.addDroppable(entity, element);
    this.emit({ type: 'droppable', entity, added: true });
  }

  removeDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void {
    if (this.#entityStore.removeDroppable(entity, element)) {
      this.emit({ type: 'droppable', entity, added: false });
    }
  }

  addOperation(op: DragOperation<Data, Plat>): void {
    this.#operationStore.add(op);
  }

  removeOperation(pointerId: PointerId, op: DragOperation<Data, Plat>): void {
    this.#operationStore.remove(pointerId, op);
  }

  isDragged(sourceId: string): boolean {
    return this.#operationStore.isDragged(sourceId);
  }

  isOver(targetId: string): boolean {
    return this.#operationStore.isOver(targetId);
  }

  currentDraggable<Item>(
    draggable: Draggable<Item, Data, Plat>
  ): Draggable<Item, Data, Plat> {
    return this.#entityStore.currentDraggable(draggable);
  }

  currentDroppable<Item>(
    droppable: Droppable<Item, Data, Plat>
  ): Droppable<Item, Data, Plat> {
    return this.#entityStore.currentDroppable(droppable);
  }

  isEligible<Item extends Data>(
    droppable: Droppable<Item, Data, Plat>,
    draggable: Draggable<Item, Data, Plat>
  ): boolean {
    return this.#entityStore.isEligible(droppable, draggable);
  }

  elementOf<Item>(
    entity: Entity<Item, Data, Plat>
  ): PlatformElement<Plat> | undefined {
    return this.#entityStore.elementOf(entity);
  }

  isDisabled<Item>(entity: Entity<Item, Data, Plat>): boolean {
    return this.#entityStore.isDisabled(entity);
  }

  assertAlive(action: string): void {
    if (this.#disposed) {
      throw new Error(
        `${PACKAGE_NAME}: cannot ${action} on a disposed context`
      );
    }
  }

  addCleanup(cleanup: Unsubscribe): void {
    this.assertAlive('register a cleanup');
    this.#cleanups.push(cleanup);
  }

  addOwnedCleanup(cleanup: Unsubscribe): () => boolean {
    this.assertAlive('register a disposable');
    this.#owned.add(cleanup);
    return () => this.#owned.delete(cleanup);
  }

  [Symbol.dispose](): void {
    untrack(() => {
      if (this.#disposed) {
        return;
      }
      try {
        // Owned resources are torn down before active drags are canceled,
        // newest first, so their listeners do not run during teardown.
        for (const cleanup of [...this.#owned].reverse()) {
          if (this.#owned.delete(cleanup)) {
            cleanup();
          }
        }
      } finally {
        try {
          // Stop operations before marking disposed (see `DndPlugin`).
          for (const pointerId of [...this.operations.keys()]) {
            stopDragInternal(this, pointerId, { canceled: true });
          }
        } finally {
          this.#disposed = true;
          try {
            for (const cleanup of this.#cleanups.splice(0)) {
              cleanup();
            }
          } finally {
            this.clear();
          }
        }
      }
    });
  }

  has(type: DndEventType): boolean {
    return this.#handlers[type].size > 0;
  }

  on<Key extends DndEventType>(
    type: Key,
    handler: DndEventHandler<Key, Data, Plat>
  ): Unsubscribe {
    this.assertAlive(`subscribe to "${type}" events`);
    const handlers = this.#handlers[type];
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  }

  emit<Key extends DndEventType>(
    event: { type: Key } & DndEventMap<Data, Plat>[Key]
  ): void {
    // Snapshot dispatch: handlers added during this dispatch do not hear it,
    // and handlers removed during it are skipped even if not yet called.
    const handlers = this.#handlers[event.type];
    for (const handler of [...handlers]) {
      if (handlers.has(handler)) {
        handler(event);
      }
    }
  }

  resolveTarget(
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined {
    return this.#options.resolveTarget(this, op);
  }

  clear(): void {
    this.#entityStore.clear();
    this.#operationStore.clear();
    this.handles.clear();
    for (const handlers of Object.values(this.#handlers)) {
      handlers.clear();
    }
  }
}
