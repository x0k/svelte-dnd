import {
  closestCenter,
  insertionIndex,
  layoutRect,
  rectContains,
} from '../helpers/collision.ts';
import { currentPoint, draggables, subscribe } from '../dnd.svelte.ts';
import {
  createDraggable,
  createDroppable,
  element,
} from '../entities.svelte.ts';
import { insertItem, moveItem, removeItem } from '../helpers/list.ts';
import type {
  CollisionDetector,
  Dnd,
  DragOperation,
  Draggable,
  Droppable,
} from '../model.ts';

export interface SortableSingleOptions<Item> {
  /** Single-list mode: the current items, read on every move. */
  items: () => readonly Item[];
  /** Called with the next items array on every (live) reorder. */
  onItemsChange: (items: Item[]) => void;
}

export interface SortableMultiOptions<Item> {
  /** Multi-list mode: list id -> current items, read on every move. */
  lists: () => Readonly<Record<string, readonly Item[]>>;
  /** Called with the next lists record on every (live) reorder. */
  onListsChange: (lists: Record<string, Item[]>) => void;
}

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

export interface SortableList<Item> {
  /**
   * The draggable/droppable pair for an item — attach both in your
   * template (`{@attach drag(entities.draggable)}`,
   * `{@attach drop(entities.droppable)}`). Stable per item id: repeated
   * calls return the same pair, so it is safe inside `{#each}` blocks.
   */
  item(item: Item): {
    draggable: Draggable<Item, Item>;
    droppable: Droppable<Item, Item>;
  };
  /**
   * Unsubscribes the snapshot/restore handlers. Call when tearing down
   * (e.g. after disposing the context in `onDestroy`); the handlers are
   * otherwise tied to the context's lifetime. Mirrors `Dnd` disposal:
   * `using sortable = createSortableList(...)` also works.
   */
  [Symbol.dispose](): void;
}

/** Multi-list sortable: a single-list sortable plus container droppables. */
export interface SortableLists<Item> extends SortableList<Item> {
  /**
   * Container droppable for a list: covers the empty list and the area
   * around its items, so drops there place precisely by pointer position.
   * Attach to the list container element.
   */
  list(listId: string): Droppable<Item, Item>;
}

const SINGLE_LIST = '';

/**
 * Sortable preset for a single list: precise midpoint placement with
 * live reorder, built entirely on the public primitives (`layoutRect`,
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
 * (snapshots are keyed by pointer, so concurrent drags don't clobber
 * each other). All
 * geometry is measured from layout boxes, so in-flight FLIP animations
 * don't skew placement.
 *
 * Items are identified by their `id` property — a string, like all
 * entity ids in this package — which must match the draggable id you
 * attach: `sortable.item(item)` creates the draggable with
 * `id: item.id` and `data: () => item`. (The standalone list utilities
 * accept any `PropertyKey` id; the preset needs string ids because its
 * droppable ids are derived from them.)
 */
export function createSortableList<Item extends { readonly id: string }>(
  dnd: Dnd<Item>,
  options: SortableSingleOptions<Item> & SortableCommonOptions
): SortableList<Item> {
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
export function createSortableLists<Item extends { readonly id: string }>(
  dnd: Dnd<Item>,
  options: SortableMultiOptions<Item> & SortableCommonOptions
): SortableLists<Item> {
  return createSortableCore(
    dnd,
    options.lists,
    (lists) => options.onListsChange(lists as Record<string, Item[]>),
    options
  );
}

function createSortableCore<Item extends { readonly id: string }>(
  dnd: Dnd<Item>,
  readLists: () => Record<string, readonly Item[]>,
  emitLists: (lists: Record<string, readonly Item[]>) => void,
  common: SortableCommonOptions
): SortableLists<Item> {
  const axis = common.axis ?? 'y';
  const live = common.live ?? true;

  function findListOf(
    itemId: string,
    lists: Record<string, readonly Item[]>
  ): string | undefined {
    for (const [listId, items] of Object.entries(lists)) {
      if (items.some((entry) => entry.id === itemId)) {
        return listId;
      }
    }
    return undefined;
  }

  // Peek the entity cache instead of creating: candidates that were
  // never rendered have no element to measure anyway, and creating an
  // entity here would poison the first-options-wins cache with a
  // not-yet-rendered item object.
  function peekDraggable(item: Item): Draggable<Item, Item> | undefined {
    return draggables(dnd).get(item.id) as Draggable<Item, Item> | undefined;
  }

  // Current object for an id (items may be immutably replaced between
  // renders; the cached entity's first `data` closure would go stale).
  function lookupItem(id: string): Item | undefined {
    for (const items of Object.values(readLists())) {
      const found = items.find((entry) => entry.id === id);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  function placeFromHover(
    draggedId: string,
    hoveredItemId: string,
    op: DragOperation<Item>
  ): void {
    const lists = readLists();
    const targetListId =
      findListOf(hoveredItemId, lists) ?? findListOf(draggedId, lists);
    if (targetListId !== undefined) {
      place(draggedId, targetListId, op, lists);
    }
  }

  function place(
    draggedId: string,
    targetListId: string,
    op: DragOperation<Item>,
    lists: Record<string, readonly Item[]> = readLists()
  ): void {
    const targetItems = lists[targetListId];
    const sourceListId = findListOf(draggedId, lists);
    if (!targetItems || sourceListId === undefined) {
      return;
    }
    const sourceItems = lists[sourceListId];
    const draggedItem = sourceItems?.find((entry) => entry.id === draggedId);
    if (!sourceItems || !draggedItem) {
      return;
    }
    // Candidate slots: target items other than the dragged one, paired
    // with their layout rects (transform-free, so FLIP can't skew them).
    const candidates: Item[] = [];
    const rects: DOMRect[] = [];
    for (const candidate of targetItems) {
      if (candidate.id === draggedId) {
        continue;
      }
      const candidateDraggable = peekDraggable(candidate);
      const el = candidateDraggable ? element(candidateDraggable) : undefined;
      if (el) {
        candidates.push(candidate);
        rects.push(layoutRect(el));
      }
    }
    const index = insertionIndex(currentPoint(op), rects, axis);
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

  // Inside the element's layout rect wins at `insideScore`; past its
  // ends but still aligned with it on the cross axis, the nearest centre
  // wins — but only just past the end (within half the dragged shape's
  // length along the axis): releasing just past the list completes the
  // placement instead of cancelling it, while dragging well out of the
  // list loses the target entirely. The bound matters because
  // `closestCenter` never misses: unbounded, a pointer arbitrarily far
  // past the end (e.g. far below the board) would keep clamping to the
  // nearest end and still drop there on release. Outside the
  // cross-axis range: no target either. List droppables use score -1
  // so they deterministically beat item droppables (score 0) inside the
  // section regardless of registration order — placement stays precise
  // (same `place()` math), and `isOver(list)` then covers the whole
  // column for highlighting.
  function makeDetect(
    getEl: () => HTMLElement | undefined,
    insideScore: number
  ): CollisionDetector {
    return (input) => {
      const el = getEl();
      if (!el) {
        return null;
      }
      const rect = layoutRect(el);
      const inside = rectContains(input, rect);
      if (inside !== null) {
        return insideScore;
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
        // Look up by id at drop time: the cached entity's options are
        // first-call-wins, so a captured item object would go stale if
        // the consumer immutably replaces items.
        data: () => lookupItem(item.id) ?? item,
      });
      const droppable: Droppable<Item, Item> = createDroppable(dnd, {
        id: `sortable-item:${item.id}`,
        detect: makeDetect(() => element(droppable), 0),
        // onMove only (no onEnter): moveDrag fires onMove immediately
        // after onEnter on the entering move, and placing twice in one
        // synchronous stack would read misaligned DOM/state.
        onMove: (dragged, op) => {
          if (live) {
            placeFromHover(dragged.id, item.id, op);
          }
        },
        onDrop: (_data, dragged, op) => {
          placeFromHover(dragged.id, item.id, op);
        },
      });
      return { draggable, droppable };
    },
    list(listId) {
      const droppable: Droppable<Item, Item> = createDroppable(dnd, {
        id: `sortable-list:${listId}`,
        detect: makeDetect(() => element(droppable), -1),
        onMove: (dragged, op) => {
          if (live) {
            place(dragged.id, listId, op);
          }
        },
        onDrop: (_data, dragged, op) => {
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
