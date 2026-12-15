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

// Options are stored by reference and read lazily. Re-creating an entity
// with the same id replaces the stored options object (identity stays
// stable, hooks/`data`/`disabled` stay fresh across re-renders).

class DraggableStateImpl<Item, Data> implements DraggableEntityState<
  Item,
  Data
> {
  element = $state.raw<HTMLElement | undefined>(undefined);
  handles = $state.raw<ReadonlySet<HTMLElement>>(new Set());

  constructor(public options: DraggableOptions<Item, Data>) {}
}

class DroppableStateImpl<Item, Data> implements DroppableEntityState<
  Item,
  Item,
  Data
> {
  element = $state.raw<HTMLElement | undefined>(undefined);

  constructor(public options: DroppableOptions<Item, Item, Data>) {}
}

/**
 * Creates a draggable. `options.id` is required and should be stable for
 * the logical item: it is the identity the registry and operations key
 * on. Repeated calls with the same id return the stable instance (the
 * cache lives on the context internals) and *replace* its stored options,
 * so fresh hooks/`data` closures from a re-render take effect immediately
 * instead of the first call's options winning forever. Throws on a
 * disposed context.
 */
export function createDraggable<Item, Data = Item>(
  dnd: Dnd<Data>,
  options: DraggableOptions<Item, Data>
): Draggable<Item, Data> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      'svelte-dragdealer: cannot create a draggable on a disposed context'
    );
  }
  const existing = internals.draggableCache.get(options.id);
  if (existing) {
    (existing as Draggable<Item, Data>)[STATE].options = options;
    return existing as Draggable<Item, Data>;
  }
  const cache = internals.draggableCache;
  const state = new DraggableStateImpl<Item, Data>(options);
  const entity: Draggable<Item, Data> = {
    id: options.id,
    [OWNER]: dnd,
    [STATE]: state,
  };
  cache.set(options.id, entity);
  return entity;
}

/** Droppable counterpart of `createDraggable` (same id memoization + options replacement). */
export function createDroppable<
  Item extends Data,
  Accepted extends Item = Item,
  Data = Item,
>(
  dnd: Dnd<Data>,
  options: DroppableOptions<Item, Accepted, Data>
): Droppable<Item, Data> {
  const internals = dnd[INTERNALS];
  if (internals.disposed) {
    throw new Error(
      'svelte-dragdealer: cannot create a droppable on a disposed context'
    );
  }
  const existing = internals.droppableCache.get(options.id);
  if (existing) {
    (existing as Droppable<Item, Data>)[STATE].options =
      options as DroppableOptions<Item, Item, Data>;
    return existing as Droppable<Item, Data>;
  }
  const cache = internals.droppableCache;
  const state = new DroppableStateImpl<Item, Data>(
    options as DroppableOptions<Item, Item, Data>
  );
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
 * Binds a handle element (apply to several elements for several handles).
 * When any handle is present, `pointerSensor` only starts a drag for
 * pointerdowns inside one of them (instead of ignoring interactive
 * elements anywhere inside the draggable).
 */
export function dragHandle<Item>(
  draggable: Draggable<Item>
): Attachment<HTMLElement> {
  return (node) => {
    const state = draggable[STATE];
    if (!state.handles.has(node)) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced immutably; the raw field tracks the replacement
      state.handles = new Set(state.handles).add(node);
    }
    return () => {
      if (state.handles.has(node)) {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced immutably; the raw field tracks the replacement
        const next = new Set(state.handles);
        next.delete(node);
        state.handles = next;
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
  const operations = draggable[OWNER][INTERNALS].operations;
  if (operations.size === 0) {
    return false;
  }
  for (const op of operations.values()) {
    if (op.sourceId === draggable.id) {
      return true;
    }
  }
  return false;
}

export function isOver(droppable: Droppable<unknown>): boolean {
  const operations = droppable[OWNER][INTERNALS].operations;
  if (operations.size === 0) {
    return false;
  }
  for (const op of operations.values()) {
    if (op[OP_STATE].targetId === droppable.id) {
      return true;
    }
  }
  return false;
}

export function elementOf(
  entity?: Draggable<unknown> | Droppable<unknown>
): HTMLElement | undefined {
  return entity?.[STATE].element;
}

const EMPTY_HANDLES: ReadonlySet<HTMLElement> = new Set();

/** All handle elements bound to a draggable (empty when it has none). */
export function handlesOf(
  draggable?: Draggable<unknown>
): ReadonlySet<HTMLElement> {
  return draggable?.[STATE].handles ?? EMPTY_HANDLES;
}

/** First bound handle element, if any (see `handlesOf` for all handles). */
export function handleOf(
  draggable?: Draggable<unknown>
): HTMLElement | undefined {
  return draggable?.[STATE].handles.values().next().value;
}

/** Live payload of a draggable, as a read-only view (same view drop delivers). */
export function payloadOf<Item>(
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

/** Disabled state, evaluated lazily from the entity's options on every call. */
export function isDisabled(
  entity?: Draggable<unknown> | Droppable<unknown>
): boolean {
  return entity?.[STATE].options.disabled?.() ?? false;
}
