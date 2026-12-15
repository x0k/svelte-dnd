import type { Attachment } from 'svelte/attachments';

import {
  registerDraggable,
  registerDroppable,
  unregisterDraggable,
  unregisterDroppable,
} from './dnd.svelte.ts';
import { INTERNALS, OP_STATE, OWNER, STATE } from './internals.ts';
import type {
  DeepReadonly,
  Dnd,
  Draggable,
  DraggableEntityState,
  DraggableOptions,
  Droppable,
  DroppableEntityState,
  DroppableOptions,
} from './model.ts';

// Options are stored by reference and read lazily, so getters on the
// consumer's options object stay live — including `disabled`.

class DraggableStateImpl<Item> implements DraggableEntityState<Item> {
  element = $state.raw<HTMLElement | undefined>(undefined);
  handle = $state.raw<HTMLElement | undefined>(undefined);

  constructor(readonly options: DraggableOptions<Item>) {}
}

class DroppableStateImpl<Item> implements DroppableEntityState<Item> {
  element = $state.raw<HTMLElement | undefined>(undefined);

  constructor(readonly options: DroppableOptions<Item>) {}
}

/**
 * Creates a draggable. `options.id` is required and should be stable for
 * the logical item: it is the identity the registry and operations key
 * on. Repeated calls with the same id return the stable instance (the
 * cache lives on the context internals); the first call's options win.
 */
export function createDraggable<Item, Data>(
  dnd: Dnd<Data>,
  options: DraggableOptions<Item>
): Draggable<Item, Data> {
  const cache = dnd[INTERNALS].draggableCache;
  const existing = cache.get(options.id);
  if (existing) {
    return existing as Draggable<Item, Data>;
  }
  const state = new DraggableStateImpl<Item>(options);
  const entity: Draggable<Item, Data> = {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
  cache.set(options.id, entity);
  return entity;
}

/** Droppable counterpart of `createDraggable` (same id memoization). */
export function createDroppable<
  Item extends Data,
  Accepted extends Item = Item,
  Data = Item,
>(
  dnd: Dnd<Data>,
  options: DroppableOptions<Item, Accepted>
): Droppable<Item, Data> {
  const cache = dnd[INTERNALS].droppableCache;
  const existing = cache.get(options.id);
  if (existing) {
    return existing as Droppable<Item, Data>;
  }
  const state = new DroppableStateImpl<Item>(options as DroppableOptions<Item>);
  const entity: Droppable<Item, Data> = {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
  cache.set(options.id, entity);
  return entity;
}

// ── Attachments ──

/** Binds the element to a draggable and registers it with its context. */
export function drag<Item>(
  draggable: Draggable<Item>
): Attachment<HTMLElement> {
  return (node) => attachDraggable(draggable, node);
}

function attachDraggable(
  draggable: Draggable<unknown>,
  node: HTMLElement
): () => void {
  const state = draggable[STATE];
  const dnd = draggable[OWNER];
  state.element = node;
  registerDraggable(dnd, draggable);
  return () => {
    // Only unregister if this node is still the current one: a replacement
    // node may have attached (and registered) before this cleanup runs.
    if (state.element === node) {
      state.element = undefined;
      unregisterDraggable(dnd, draggable);
    }
  };
}

/**
 * Binds a handle element. When a handle is present, `pointerSensor` only
 * starts a drag for pointerdowns inside it (instead of ignoring interactive
 * elements anywhere inside the draggable).
 */
export function dragHandle<Item>(
  draggable: Draggable<Item>
): Attachment<HTMLElement> {
  return (node) => {
    const state = draggable[STATE];
    state.handle = node;
    return () => {
      if (state.handle === node) {
        state.handle = undefined;
      }
    };
  };
}

/** Binds the element to a droppable and registers it with its context. */
export function drop<Item>(
  droppable: Droppable<Item>
): Attachment<HTMLElement> {
  return (node) => {
    const state = droppable[STATE];
    const dnd = droppable[OWNER];
    state.element = node;
    registerDroppable(dnd, droppable);
    return () => {
      // Only unregister if this node is still the current one: a replacement
      // node may have attached (and registered) before this cleanup runs.
      if (state.element === node) {
        state.element = undefined;
        unregisterDroppable(dnd, droppable);
      }
    };
  };
}

// ── Accessors ──

export function isDragged(draggable: Draggable<unknown>): boolean {
  const dnd = draggable[OWNER];
  for (const op of dnd[INTERNALS].operations.values()) {
    if (op.sourceId === draggable.id) {
      return true;
    }
  }
  return false;
}

export function isOver(droppable: Droppable<unknown>): boolean {
  const dnd = droppable[OWNER];
  for (const op of dnd[INTERNALS].operations.values()) {
    if (op[OP_STATE].targetId === droppable.id) {
      return true;
    }
  }
  return false;
}

export function element(
  entity?: Draggable<unknown> | Droppable<unknown>
): HTMLElement | undefined {
  return entity?.[STATE].element;
}

export function handle(
  draggable?: Draggable<unknown>
): HTMLElement | undefined {
  return draggable?.[STATE].handle;
}

/** Live payload of a draggable, as a read-only view (same view drop delivers). */
export function data<Item>(
  draggable?: Draggable<Item>
): DeepReadonly<Item> | undefined {
  return draggable?.[STATE].options.data?.() as DeepReadonly<Item> | undefined;
}

/** Whether a droppable would accept a draggable right now. */
export function accepts<Item>(
  droppable: Droppable<Item>,
  draggable: Draggable<Item>
): boolean {
  return droppable[STATE].options.accepts?.(draggable) ?? true;
}

// ── Disabled state ──

/** Disabled state, read lazily from the entity's options on every call. */
export function isDisabled(
  entity?: Draggable<unknown> | Droppable<unknown>
): boolean {
  return entity?.[STATE].options.disabled ?? false;
}
