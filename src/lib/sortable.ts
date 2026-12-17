import {
  currentPointOf,
  draggables,
  droppables,
  platformOf,
  subscribe,
} from './dnd.svelte.ts';
import {
  createDraggable,
  createDroppable,
  elementOf,
} from './entities.svelte.ts';
import {
  closestCenter,
  insertionIndex,
  rectContains,
  type Rect,
} from './helpers/collision.ts';
import { insertItem, moveItem, removeItem } from './helpers/list.ts';
import type {
  AnyPlatform,
  CollisionDetector,
  Dnd,
  DragOperation,
  Draggable,
  Droppable,
  LayoutCapabilities,
  PlatformElement,
  PointerId,
} from './model.ts';

export interface SortableSingleOptions<Item> {
  /** Single-list mode: the current items, read on every move. */
  items: () => readonly Item[];
  /** Called with the next items array on every (live) reorder. */
  onItemsChange: (items: Item[]) => void;
}

/** The shape of a multi-list record: list id -> identified items. */
export type SortableListsRecord = Readonly<
  Record<string, readonly { readonly id: string }[]>
>;

/** The item type carried by a lists record (see `SortableMultiOptions`). */
export type ItemOfLists<Lists extends SortableListsRecord> =
  Lists[keyof Lists][number];

export interface SortableMultiOptions<Lists extends SortableListsRecord> {
  /** Multi-list mode: list id -> current items, read on every move. */
  lists: () => Lists;
  /**
   * Called with the next lists record on every (live) reorder. Typed
   * per key from your `lists()` return shape (each list keeps its own
   * item type), so a state variable holding that shape assigns
   * directly with no cast.
   */
  onListsChange: (lists: { [K in keyof Lists]: Lists[K][number][] }) => void;
}

/**
 * The platform capabilities sortable requires: the core `Platform`
 * plus the shared `LayoutCapabilities` group (defined once in
 * `model.ts` alongside the other capability groups), carried by the
 * context's platform type (the end platform is formed by the
 * extensions in use; see `DndPlugin`). The DOM platform functions
 * satisfy it structurally.
 */
export type LayoutPlatform<Plat extends AnyPlatform> = Plat &
  LayoutCapabilities<PlatformElement<Plat>>;

export interface SortableCommonOptions {
  /** Scroll axis of the lists. @default 'y' */
  axis?: 'x' | 'y';
  /**
   * Reorder live while dragging (default), or only at drop when false.
   * Live, the preview also reverts the dragged item to its original slot
   * as soon as the pointer is over no droppable. Either way a cancel
   * (Escape, release with no target) restores only the canceled drag's
   * item to its original list and index, preserving other concurrent
   * drags' reorders.
   */
  live?: boolean;
}

export interface SortableList<Item, Plat extends AnyPlatform> {
  /**
   * The draggable/droppable pair for an item — attach both in your
   * template (`{@attach drag(entities.draggable)}`,
   * `{@attach drop(entities.droppable)}`). Returns fresh descriptors on
   * every call; binding them replaces the current registrations for the
   * item's ids, so repeated calls inside `{#each}` blocks are safe and
   * pick up fresh options.
   */
  item(item: Item): {
    draggable: Draggable<Item, Item, Plat>;
    droppable: Droppable<Item, Item, Plat>;
  };
  /**
   * Unsubscribes the handlers that track per-drag origins and restore
   * canceled drags. Call when tearing down, **before** disposing the
   * context in `onDestroy` (disposing the context first would fire these
   * handlers during teardown); the handlers are otherwise tied to the
   * context's lifetime. Mirrors `Dnd` disposal: `using sortable =
   * createSortableList(...)` also works.
   */
  [Symbol.dispose](): void;
}

/** Multi-list sortable: a single-list sortable plus container droppables. */
export interface SortableLists<
  Item,
  Plat extends AnyPlatform,
> extends SortableList<Item, Plat> {
  /**
   * Container droppable for a list: covers the empty list and the area
   * around its items, so drops there place precisely by pointer position.
   * Attach to the list container element.
   */
  list(listId: string): Droppable<Item, Item, Plat>;
}

const SINGLE_LIST = '';

/**
 * Sortable preset for a single list: precise midpoint placement with
 * live reorder, built entirely on the public primitives (the supplied `layoutRectOf`,
 * `insertionIndex`, `moveItem`). For several lists use
 * `createSortableLists` instead.
 *
 * You still create/attach the draggable per item — via `sortable.item`
 * below, which pairs it with the droppable this preset drives. Dropping
 * over an item's first half places the dragged item before it, over its
 * second half after it; just past either end of the list (still aligned
 * with it, within half the dragged item's length) targets the nearest
 * end; beyond that (or outside the cross-axis range) there is no
 * target, the live preview reverts, and releasing there cancels. A
 * cancel restores only that drag's item to its original slot (original
 * list and index), so concurrent drags' reorders are preserved instead
 * of being overwritten by a whole-lists snapshot. All geometry is
 * measured from layout boxes, so in-flight FLIP animations don't skew
 * placement.
 *
 * Items are identified by their `id` property — a string, like all
 * entity ids in this package — which must match the draggable id you
 * attach: `sortable.item(item)` creates the draggable with `id: item.id`
 * and `data` resolving the live item by id (a removed item is reported
 * instead of serving the stale captured object). (The standalone list
 * utilities accept any `PropertyKey` id; the preset needs string ids
 * because its droppable ids are derived from them.) The preset reserves the
 * droppable ids `sortable-item:<itemId>` and `sortable-list:<listId>`
 * in the context; attaching a consumer droppable under one of those ids
 * makes the preset throw instead of silently replacing its options.
 */
export function createSortableList<
  Item extends { readonly id: string },
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  options: SortableSingleOptions<Item> & SortableCommonOptions
): SortableList<Item, Plat> {
  const core = createSortableCore(
    dnd,
    () => ({ [SINGLE_LIST]: options.items() }),
    (lists) => options.onItemsChange(lists[SINGLE_LIST] as Item[]),
    options
  );
  return {
    item: core.item,
    [Symbol.dispose]: core[Symbol.dispose],
  };
}

/** Multi-list counterpart of `createSortableList` (adds `list()` containers). */
export function createSortableLists<
  Lists extends SortableListsRecord,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<ItemOfLists<Lists>, LayoutPlatform<Plat>>,
  options: SortableMultiOptions<Lists> & SortableCommonOptions
): SortableLists<ItemOfLists<Lists>, Plat> {
  return createSortableCore(
    dnd,
    options.lists,
    (lists) =>
      options.onListsChange(
        lists as { [K in keyof Lists]: Lists[K][number][] }
      ),
    options
  );
}

function createSortableCore<
  Item extends { readonly id: string },
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  readLists: () => Record<string, readonly Item[]>,
  emitLists: (lists: Record<string, readonly Item[]>) => void,
  common: SortableCommonOptions
): SortableLists<Item, Plat> {
  type El = PlatformElement<Plat>;
  const axis = common.axis ?? 'y';
  const live = common.live ?? true;

  // Layout measurement is this preset's platform capability
  // (LayoutPlatform), read from the context's platform. Called as a
  // method on the platform object below (`this` preserved for
  // method-style platforms).
  const platform = platformOf(dnd);
  function layoutRectOf(el: El): Rect {
    return platform.layoutRectOf(el);
  }

  type Located = { listId: string; item: Item; index: number };

  function locate(
    itemId: string,
    lists: Record<string, readonly Item[]>
  ): Located | undefined {
    for (const listId in lists) {
      const items = lists[listId];
      if (!items) {
        continue;
      }
      for (let i = 0; i < items.length; i++) {
        if (items[i].id === itemId) {
          return { listId, item: items[i], index: i };
        }
      }
    }
    return undefined;
  }

  /** Single-pass version of locating two ids (the per-move hot path). */
  function locatePair(
    firstId: string,
    secondId: string,
    lists: Record<string, readonly Item[]>
  ): [Located | undefined, Located | undefined] {
    let first: Located | undefined;
    let second: Located | undefined;
    for (const listId in lists) {
      const items = lists[listId];
      if (!items) {
        continue;
      }
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.id === firstId) {
          first = { listId, item, index: i };
        } else if (item.id === secondId) {
          second = { listId, item, index: i };
        }
        if (first && second) {
          return [first, second];
        }
      }
    }
    return [first, second];
  }

  // Peek the registry instead of creating: candidates that were never
  // rendered have no element to measure anyway, and creating an entity
  // here would register state for a not-yet-rendered item object.
  function peekDraggable(
    itemId: string
  ): Draggable<Item, Item, Plat> | undefined {
    return draggables(dnd).get(itemId);
  }

  // Current object for an id (items may be immutably replaced between
  // renders; a captured item object would go stale).
  function lookupItem(id: string): Item | undefined {
    return locate(id, readLists())?.item;
  }

  function placeFromHover(
    draggedId: string,
    hoveredItemId: string,
    op: DragOperation<Item, Plat>
  ): void {
    const lists = readLists();
    const [hovered, draggedLocated] = locatePair(
      hoveredItemId,
      draggedId,
      lists
    );
    const targetListId = hovered?.listId ?? draggedLocated?.listId;
    if (targetListId !== undefined) {
      place(draggedId, targetListId, op, lists, draggedLocated);
    }
  }

  function place(
    draggedId: string,
    targetListId: string,
    op: DragOperation<Item, Plat>,
    lists: Record<string, readonly Item[]> = readLists(),
    prelocated?: { listId: string; item: Item }
  ): void {
    const targetItems = lists[targetListId];
    const located = prelocated ?? locate(draggedId, lists);
    if (!targetItems || !located) {
      return;
    }
    const { listId: sourceListId, item: draggedItem } = located;
    const sourceItems = lists[sourceListId];
    // Candidate slots: target items other than the dragged one, paired
    // with their layout rects (transform-free, so FLIP can't skew them).
    // Local arrays per call (no shared scratch buffers that a nested
    // state update during `emitLists` could clobber).
    const candidates: Item[] = [];
    const rects: Rect[] = [];
    for (const candidate of targetItems) {
      if (candidate.id === draggedId) {
        continue;
      }
      const candidateDraggable = peekDraggable(candidate.id);
      const el = candidateDraggable ? elementOf(candidateDraggable) : undefined;
      // A detached element has no meaningful layout rect to slot
      // against (and its droppable is ineligible) — exclude it.
      if (el && platform.isAttached(el)) {
        candidates.push(candidate);
        rects.push(layoutRectOf(el));
      }
    }
    const index = insertionIndex(currentPointOf(op), rects, axis);
    const beforeId = candidates[index]?.id;
    if (sourceListId === targetListId) {
      const next = moveItem(targetItems, draggedId, beforeId);
      if (next === targetItems) {
        return;
      }
      emitLists({ ...lists, [targetListId]: next });
    } else {
      emitLists({
        ...lists,
        [sourceListId]: removeItem(sourceItems, draggedId),
        [targetListId]: insertItem(targetItems, draggedItem, beforeId),
      });
    }
  }

  // Inside the element's layout rect scores 0; past its ends but still
  // aligned with it on the cross axis, the nearest centre wins — but only
  // just past the end (within half the dragged shape's length along the
  // axis): releasing just past the list completes the placement instead
  // of cancelling it, while dragging well out of the list loses the
  // target entirely. The bound matters because `closestCenter` never
  // misses: unbounded, a pointer arbitrarily far past the end (e.g. far
  // below the board) would keep clamping to the nearest end and still
  // drop there on release. Outside the cross-axis range: no target
  // either. List droppables carry `priority: 1` so they deterministically
  // beat item droppables inside the section regardless of registration
  // order — placement stays precise (same `place()` math), and
  // `isOver(list)` then covers the whole column for highlighting.
  function makeDetect(getEl: () => El | undefined): CollisionDetector {
    return (input) => {
      const el = getEl();
      if (!el) {
        return null;
      }
      const rect = layoutRectOf(el);
      const inside = rectContains(input, rect);
      if (inside !== null) {
        return inside;
      }
      const withinCrossAxis =
        axis === 'y'
          ? input.point.x >= rect.left && input.point.x <= rect.right
          : input.point.y >= rect.top && input.point.y <= rect.bottom;
      if (!withinCrossAxis) {
        return null;
      }
      const pastEnd =
        axis === 'y'
          ? Math.max(rect.top - input.point.y, input.point.y - rect.bottom)
          : Math.max(rect.left - input.point.x, input.point.x - rect.right);
      const overshootLimit =
        (axis === 'y' ? input.shape.height : input.shape.width) / 2;
      return pastEnd <= overshootLimit ? closestCenter(input, rect) : null;
    };
  }

  // Droppable ids created by this preset instance (see the reserved-id
  // note on `createSortableList`): peek the registry before first
  // creation per id so a consumer droppable under the same id is
  // reported instead of having its options silently replaced.
  const ownedDroppableIds = new Set<string>();
  function assertDroppableIdFree(id: string): void {
    if (!ownedDroppableIds.has(id) && droppables(dnd).has(id)) {
      throw new Error(
        `@x0k/svelte-dnd: droppable id "${id}" is already in use in this context (sortable-owned ids are reserved)`
      );
    }
    ownedDroppableIds.add(id);
  }

  // Original slot per pointer at drag start. Restoring only the dragged
  // item (instead of re-emitting a whole-lists snapshot) keeps concurrent
  // drags' live/committed reorders intact; immutable list moves never
  // mutate the stored arrays.
  type Origin = { itemId: string; listId: string; index: number };
  const origins = new Map<PointerId, Origin>();

  function insertAt(items: readonly Item[], item: Item, index: number): Item[] {
    const next = [...items];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
    return next;
  }

  function restoreItem(origin: Origin): void {
    const lists = readLists();
    const current = locate(origin.itemId, lists);
    if (!current) {
      return;
    }
    if (current.listId === origin.listId && current.index === origin.index) {
      return;
    }
    const sourceItems = lists[current.listId] ?? [];
    const remaining = removeItem(sourceItems, origin.itemId);
    if (current.listId === origin.listId) {
      const restored = insertAt(remaining, current.item, origin.index);
      emitLists({ ...lists, [origin.listId]: restored });
      return;
    }
    const targetItems = lists[origin.listId] ?? [];
    emitLists({
      ...lists,
      [current.listId]: remaining,
      [origin.listId]: insertAt(targetItems, current.item, origin.index),
    });
  }

  const offStart = subscribe(dnd, 'start', ({ op }) => {
    const lists = readLists();
    const located = locate(op.sourceId, lists);
    if (located) {
      origins.set(op.pointerId, {
        itemId: op.sourceId,
        listId: located.listId,
        index: located.index,
      });
    }
  });
  const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
    const origin = origins.get(op.pointerId);
    origins.delete(op.pointerId);
    if (origin && reason === 'cancel') {
      restoreItem(origin);
    }
  });
  // The live preview follows the target: when the pointer leaves every
  // droppable (dragged out of the lists), revert this drag's item to its
  // original slot right away instead of leaving it sitting in its last
  // slot as if it were still placeable there. Re-entering a droppable
  // re-places from the current state via the usual onMove path, and a
  // release outside still cancels through the finish handler above.
  const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
    if (!live || targetId !== undefined) {
      return;
    }
    const origin = origins.get(op.pointerId);
    if (origin) {
      restoreItem(origin);
    }
  });

  return {
    item(item) {
      const itemId = item.id;
      const draggable = createDraggable(dnd, {
        id: itemId,
        // Resolve the live object by id at read time so immutably
        // replaced item objects stay fresh; a removed item is an error
        // rather than silently serving a stale captured object.
        data: () => {
          const current = lookupItem(itemId);
          if (current === undefined) {
            throw new Error(
              `@x0k/svelte-dnd: sortable item "${itemId}" is no longer in the lists`
            );
          }
          return current;
        },
      });
      const droppableId = `sortable-item:${itemId}`;
      assertDroppableIdFree(droppableId);
      const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
        id: droppableId,
        detect: makeDetect(() => elementOf(droppable)),
        // onMove only (no onEnter): moveDrag fires onMove immediately
        // after onEnter on the entering move, and placing twice in one
        // synchronous stack would read misaligned DOM/state.
        onMove: ({ draggable: dragged, op }) => {
          if (live) {
            placeFromHover(dragged.id, itemId, op);
          }
        },
        onDrop: ({ draggable: dragged, op }) => {
          placeFromHover(dragged.id, itemId, op);
        },
      });
      return { draggable, droppable };
    },
    list(listId) {
      const droppableId = `sortable-list:${listId}`;
      assertDroppableIdFree(droppableId);
      const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
        id: droppableId,
        priority: 1,
        detect: makeDetect(() => elementOf(droppable)),
        onMove: ({ draggable: dragged, op }) => {
          if (live) {
            place(dragged.id, listId, op);
          }
        },
        onDrop: ({ draggable: dragged, op }) => {
          place(dragged.id, listId, op);
        },
      });
      return droppable;
    },
    [Symbol.dispose]() {
      offStart();
      offFinish();
      offOver();
    },
  };
}
