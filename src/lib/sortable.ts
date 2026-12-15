import {
  closestCenter,
  insertionIndex,
  rectContains,
  type Rect,
} from './helpers/collision.ts';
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
} from './model.ts';

export interface SortableSingleOptions<Item> {
  /** Single-list mode: the current items, read on every move. */
  items: () => readonly Item[];
  /** Called with the next items array on every (live) reorder. */
  onItemsChange: (items: Item[]) => void;
}

/** The item type carried by a lists record (see `SortableMultiOptions`). */
export type ItemOfLists<
  Lists extends Readonly<Record<string, readonly { readonly id: string }[]>>,
> = Lists[keyof Lists][number];

export interface SortableMultiOptions<
  Lists extends Readonly<Record<string, readonly { readonly id: string }[]>> =
    Record<string, readonly { readonly id: string }[]>,
> {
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
   * Live, the preview also reverts to the snapshot as soon as the
   * pointer is over no droppable. Either way a cancel (Escape, release
   * with no target) restores the order snapshot taken at drag start.
   */
  live?: boolean;
}

export interface SortableList<Item, Plat extends AnyPlatform = AnyPlatform> {
  /**
   * The draggable/droppable pair for an item — attach both in your
   * template (`{@attach drag(entities.draggable)}`,
   * `{@attach drop(entities.droppable)}`). Stable per item id: repeated
   * calls return the same pair, so it is safe inside `{#each}` blocks.
   */
  item(item: Item): {
    draggable: Draggable<Item, Item, Plat>;
    droppable: Droppable<Item, Item, Plat>;
  };
  /**
   * Unsubscribes the snapshot/restore handlers. Call when tearing down,
   * **before** disposing the context in `onDestroy` (disposing the
   * context first would fire these handlers during teardown); the
   * handlers are otherwise tied to the context's lifetime. Mirrors
   * `Dnd` disposal: `using sortable = createSortableList(...)` also works.
   */
  [Symbol.dispose](): void;
}

/** Multi-list sortable: a single-list sortable plus container droppables. */
export interface SortableLists<
  Item,
  Plat extends AnyPlatform = AnyPlatform,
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
 * target, the live preview reverts to the snapshot, and releasing
 * there cancels. A cancel restores the snapshot taken at drag start
 * (snapshots are keyed by pointer; cancelling one of several concurrent
 * drags restores the whole lists from that pointer's snapshot and can
 * overwrite another drag's live reorders — concurrent sortable drags
 * are not supported). All geometry is measured from layout boxes, so
 * in-flight FLIP animations don't skew placement.
 *
 * Items are identified by their `id` property — a string, like all
 * entity ids in this package — which must match the draggable id you
 * attach: `sortable.item(item)` creates the draggable with
 * `id: item.id` and `data: () => item`. (The standalone list utilities
 * accept any `PropertyKey` id; the preset needs string ids because its
 * droppable ids are derived from them.) The preset reserves the
 * droppable ids `sortable-item:<itemId>` and `sortable-list:<listId>`
 * in the context; attaching a consumer droppable under one of those ids
 * makes the preset throw instead of silently replacing its options.
 */
export function createSortableList<
  Item extends { readonly id: string },
  Plat extends AnyPlatform = AnyPlatform,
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
  Lists extends Readonly<Record<string, readonly { readonly id: string }[]>> =
    Record<string, readonly { readonly id: string }[]>,
  Plat extends AnyPlatform = AnyPlatform,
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
  Plat extends AnyPlatform = AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  readLists: () => Record<string, readonly Item[]>,
  emitLists: (lists: Record<string, readonly Item[]>) => void,
  common: SortableCommonOptions
): SortableLists<Item, Plat> {
  type El = PlatformElement<Plat>;
  const axis = common.axis ?? 'y';
  const live = common.live ?? true;

  // Layout rects are measured twice per synchronous move stack (once by
  // the collision detector, once by `place()`): cache within the stack
  // and drop the cache at the next microtask checkpoint, before the next
  // pointer event task (and after Svelte's own flush microtask ordering
  // for the state writes `place()` performs).
  // Transform-free layout measurement is this preset's platform
  // capability (LayoutPlatform), read from the context's platform.
  // Called as a method on the platform object below (`this` preserved
  // for method-style platforms).
  const platform = platformOf(dnd);
  const rectCache = new Map<El, Rect>();
  let rectCacheScheduled = false;
  function cachedLayoutRect(el: El): Rect {
    const hit = rectCache.get(el);
    if (hit) {
      return hit;
    }
    const rect = platform.layoutRectOf(el);
    rectCache.set(el, rect);
    if (!rectCacheScheduled) {
      rectCacheScheduled = true;
      queueMicrotask(() => {
        rectCache.clear();
        rectCacheScheduled = false;
      });
    }
    return rect;
  }

  type Located = { listId: string; item: Item };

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
          return { listId, item: items[i] };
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
          first = { listId, item };
        } else if (item.id === secondId) {
          second = { listId, item };
        }
        if (first && second) {
          return [first, second];
        }
      }
    }
    return [first, second];
  }

  // Shared by `place()` calls and cleared per call; `place()` is fully
  // synchronous and never re-enters itself.
  const candidateBuf: Item[] = [];
  const rectBuf: Rect[] = [];

  // Peek the registry instead of creating: candidates that were never
  // rendered have no element to measure anyway, and creating an entity
  // here would register state for a not-yet-rendered item object.
  function peekDraggable(item: Item): Draggable<Item, Item, Plat> | undefined {
    return draggables(dnd).get(item.id) as
      | Draggable<Item, Item, Plat>
      | undefined;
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
    const candidates = candidateBuf;
    const rects = rectBuf;
    candidates.length = 0;
    rects.length = 0;
    for (const candidate of targetItems) {
      if (candidate.id === draggedId) {
        continue;
      }
      const candidateDraggable = peekDraggable(candidate);
      const el = candidateDraggable ? elementOf(candidateDraggable) : undefined;
      // A detached element has no meaningful layout rect to slot
      // against (and its droppable is ineligible) — exclude it.
      if (el && platform.isAttached(el)) {
        candidates.push(candidate);
        rects.push(cachedLayoutRect(el));
      }
    }
    const index = insertionIndex(currentPointOf(op), rects, axis);
    const beforeId = candidates[index]?.id;
    if (sourceListId === targetListId) {
      const next = moveItem(targetItems, draggedId, beforeId);
      if ((next as unknown) === targetItems) {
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
      const rect = cachedLayoutRect(el);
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

  // Snapshot per pointer at drag start; immutable moves never mutate the
  // snapshot arrays, so a cancel just re-emits them.
  const snapshots = new Map<number, Record<string, readonly Item[]>>();
  const offStart = subscribe(dnd, 'start', ({ op }) => {
    snapshots.set(op.pointerId, readLists());
  });
  const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
    const snapshot = snapshots.get(op.pointerId);
    snapshots.delete(op.pointerId);
    if (snapshot && reason === 'cancel') {
      emitLists(snapshot);
    }
  });
  // The live preview follows the target: when the pointer leaves every
  // droppable (dragged out of the lists), revert to the snapshot right
  // away instead of leaving the dragged item sitting in its last slot
  // as if it were still placeable there. Re-entering a droppable
  // re-places from the snapshot state via the usual onMove path, and a
  // release outside still cancels through the finish handler above.
  const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
    if (!live || targetId !== undefined) {
      return;
    }
    const snapshot = snapshots.get(op.pointerId);
    if (snapshot) {
      emitLists(snapshot);
    }
  });

  return {
    item(item) {
      const draggable = createDraggable(dnd, {
        id: item.id,
        // Look up by id at drop time so immutably replaced item objects
        // stay fresh (options replacement on re-create also covers this).
        data: () => lookupItem(item.id) ?? item,
      });
      const droppableId = `sortable-item:${item.id}`;
      assertDroppableIdFree(droppableId);
      const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
        id: droppableId,
        detect: makeDetect(() => elementOf(droppable)),
        // onMove only (no onEnter): moveDrag fires onMove immediately
        // after onEnter on the entering move, and placing twice in one
        // synchronous stack would read misaligned DOM/state.
        onMove: ({ draggable: dragged, op }) => {
          if (live) {
            placeFromHover(dragged.id, item.id, op);
          }
        },
        onDrop: ({ draggable: dragged, op }) => {
          placeFromHover(dragged.id, item.id, op);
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
