import {
  createDraggable,
  createDroppable,
  currentPointOf,
  draggables,
  elementOf,
  operations,
  payloadOf,
  platformOf,
  shapeOf,
  subscribe,
  targetIdOf,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type Draggable,
  type Droppable,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
} from '../core/index.js';
import {
  closestCenter,
  insertionIndex,
  rectContains,
  type CollisionInput,
  type Point,
  type Rect,
} from '../helpers/collision.js';
import { insertItem, moveItem, type Identified } from '../helpers/list.js';
import {
  locateItem,
  itemDroppableId,
  listDroppableId,
  type Located,
} from './ids.js';
import type { SortableListsMap } from './lists.js';
import {
  sortableConfigState,
  type SortableConfig,
  type SortableMultiConfig,
  type SortableSingleConfig,
} from './state.js';

/**
 * The platform operations sortable requires: the core `Platform` plus
 * transform-free layout measurement.
 */
export type LayoutPlatform<Plat extends AnyPlatform> = Plat &
  Pick<PlatformCapabilities<PlatformElement<Plat>>, 'layoutRectOf'>;

/**
 * Optional behavior for a sortable item, read lazily on every check so state
 * changes apply without recreating descriptors: `locked` prevents dragging
 * it while keeping it a valid drop target; `disabled` prevents dragging and
 * receiving drops (style or mark it `aria-disabled` yourself).
 */
export interface SortableItemOptions {
  locked?: () => boolean;
  disabled?: () => boolean;
}

export interface SortableList<Item, Plat extends AnyPlatform> {
  /**
   * The draggable/droppable pair for an item — attach both in your
   * template (`{@attach drag(entities.draggable)}`,
   * `{@attach drop(entities.droppable)}`). Returns fresh descriptors on
   * every call; reattaching replaces the item's registrations. Pass
   * `options` for lazy locked/disabled behavior.
   */
  item(
    item: Item,
    options?: SortableItemOptions
  ): {
    draggable: Draggable<Item, Item, Plat>;
    droppable: Droppable<Item, Item, Plat>;
  };
  /**
   * Unsubscribes origin tracking and cancel-restore handlers. Call **before**
   * disposing the context (disposal first would fire them during teardown).
   * `using sortable = createSortableList(...)` also works.
   */
  [Symbol.dispose](): void;
}

/** Multi-list sortable: a single-list sortable plus container droppables. */
export interface SortableLists<
  Item,
  ListId extends string,
  Plat extends AnyPlatform,
> extends SortableList<Item, Plat> {
  /**
   * Container droppable for a list: covers the empty list and area around
   * its items, placing drops by pointer position. Attach to the container.
   */
  list(listId: ListId): Droppable<Item, Item, Plat>;
}

/**
 * Sortable preset for a single list (use `createSortableLists` for
 * several). Dropping over an item's first or second half places the
 * dragged item before or after it; just past either end (within half the
 * dragged item's length) targets the nearest end, while beyond that or
 * outside the cross-axis range there is no target and release cancels. A
 * cancel restores only that drag's item to its original slot. Geometry is
 * measured on demand from layout boxes so in-flight FLIP animations don't
 * skew it.
 *
 * Items need string `id`s (matching the draggable id); `sortable.item(item)`
 * creates the pair and resolves `data` lazily by id (a removed item throws).
 * The preset owns droppable ids `sortable-item:<itemId>` and
 * `sortable-list:<listId>` in the context.
 */
export function createSortableList<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  config: SortableSingleConfig
): SortableList<Item, Plat> {
  const state = sortableConfigState(config);
  return createSortableCore(
    dnd,
    config,
    () => state.readLists() as SortableListsMap<Item, string>
  );
}

/** Multi-list counterpart of `createSortableList` (adds `list()` containers). */
export function createSortableLists<
  Item extends Identified<string>,
  ListId extends string,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  config: SortableMultiConfig<ListId>
): SortableLists<Item, ListId, Plat> {
  const state = sortableConfigState(config);
  return createSortableCore(
    dnd,
    config,
    () => state.readLists() as SortableListsMap<Item, string>
  );
}

/** Error raised when a sortable item was removed from its lists mid-drag. */
class SortableItemMissingError extends Error {}

function createSortableCore<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  config: SortableConfig,
  readLists: () => SortableListsMap<Item, string>
): SortableLists<Item, string, Plat> {
  type El = PlatformElement<Plat>;
  const state = sortableConfigState(config);
  const axis = $derived(config.axis);
  const live = $derived(config.live);

  // Only sources whose payload the config accepts may target this
  // sortable's items and lists. This lets several sortable setups share one
  // context (e.g. sortable cards inside sortable columns) without their
  // droppables competing. Without a predicate every source is accepted, so
  // skip payload resolution entirely.
  const acceptsSource = (
    draggable: Draggable<Item, Item, Plat>
  ): draggable is Draggable<Item, Item, Plat> => {
    if (!state.hasAccepts()) {
      return true;
    }
    let data: unknown;
    try {
      data = payloadOf(draggable);
    } catch (error) {
      if (error instanceof SortableItemMissingError) {
        // Removed sortable sources (including foreign ones in a shared
        // context) have no live payload. Keep targets eligible so drop
        // delivery surfaces the source error as before.
        return true;
      }
      throw error;
    }
    return config.accepts(data);
  };

  // Method call on the platform object (preserves `this` for method-style
  // platforms). Geometry is measured on demand: no layout cache or private
  // scroll watcher is maintained here.
  const platform = $derived(platformOf(dnd));

  function locate(
    itemId: string,
    lists: SortableListsMap<Item, string>
  ): Located<Item> | undefined {
    return locateItem(itemId, lists);
  }

  /** Single-pass version of locating two ids (the per-move hot path). */
  function locatePair(
    firstId: string,
    secondId: string,
    lists: SortableListsMap<Item, string>
  ): [Located<Item> | undefined, Located<Item> | undefined] {
    let first: Located<Item> | undefined;
    let second: Located<Item> | undefined;
    for (const listId of lists.keys()) {
      const items = lists.get(listId);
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
    op: DragOperation<Item, Plat>,
    point: Point = currentPointOf(op),
    droppedItem?: Item
  ): void {
    const lists = readLists();
    const [hovered, draggedLocated] = locatePair(
      hoveredItemId,
      draggedId,
      lists
    );
    const targetListId = hovered?.listId ?? draggedLocated?.listId;
    if (targetListId !== undefined) {
      place(
        draggedId,
        targetListId,
        op,
        point,
        lists,
        draggedLocated,
        droppedItem
      );
    }
  }

  function place(
    draggedId: string,
    targetListId: string,
    op: DragOperation<Item, Plat>,
    point: Point = currentPointOf(op),
    lists: SortableListsMap<Item, string> = readLists(),
    prelocated?: Located<Item>,
    droppedItem?: Item
  ): void {
    const targetItems = lists.get(targetListId);
    const located = prelocated ?? locate(draggedId, lists);
    const draggedItem = located?.item ?? droppedItem;
    if (!targetItems || !draggedItem) {
      return;
    }
    // Target items paired with transform-free layout rects; local arrays so
    // a nested state update cannot clobber them.
    const candidates: Item[] = [];
    const rects: Rect[] = [];
    for (const candidate of targetItems) {
      if (candidate.id === draggedId) {
        continue;
      }
      const candidateDraggable = peekDraggable(candidate.id);
      const el = candidateDraggable ? elementOf(candidateDraggable) : undefined;
      // Detached elements have no meaningful layout rect; exclude them.
      if (el && platform.isAttached(el)) {
        candidates.push(candidate);
        rects.push(platform.layoutRectOf(el));
      }
    }
    const index = insertionIndex(point, rects, axis);
    const beforeId = candidates[index]?.id;
    if (!located) {
      const nextTarget = insertItem(targetItems, draggedItem, beforeId);
      if (nextTarget === targetItems) {
        return;
      }
      state.writeMove({
        item: draggedItem,
        to: {
          listId: targetListId,
          index: nextTarget.indexOf(draggedItem),
        },
      });
      return;
    }
    const { listId: sourceListId, item: locatedItem } = located;
    if (sourceListId === targetListId) {
      const next = moveItem(targetItems, draggedId, beforeId);
      if (next === targetItems) {
        return;
      }
      state.writeMove({
        item: locatedItem,
        from: { listId: sourceListId, index: located.index },
        to: { listId: targetListId, index: next.indexOf(locatedItem) },
      });
    } else {
      const nextTarget = insertItem(targetItems, locatedItem, beforeId);
      state.writeMove({
        item: locatedItem,
        from: { listId: sourceListId, index: located.index },
        to: {
          listId: targetListId,
          index: nextTarget.indexOf(locatedItem),
        },
      });
    }
  }

  // Inside the layout rect scores 0. Past either end but aligned on the
  // cross axis, clamp to the nearest centre only within half the dragged
  // shape's length along the axis: releasing just past the list drops at
  // the nearest end, while dragging far away loses the target. List
  // droppables use `priority: 1` so they beat item droppables inside the
  // section regardless of registration order; placement still uses the same
  // `place()` math, and `isOver(list)` covers the whole column.
  function makeDetect(
    getEl: () => El | undefined
  ): (input: CollisionInput) => number | null {
    return (input) => {
      const el = getEl();
      if (!el) {
        return null;
      }
      const rect = platform.layoutRectOf(el);
      if (rect.right <= rect.left || rect.bottom <= rect.top) {
        return null;
      }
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

  // A resolver fallback may keep this target active while the pointer is
  // outside its normal hit area. Live placement only edits on real hits so a
  // fallback retains the last preview; a non-live drop uses the last real hit.
  const lastHits = new WeakMap<
    DragOperation<Item, Plat>,
    { targetId: string; point: Point }
  >();

  function recordHit(
    op: DragOperation<Item, Plat>,
    targetId: string,
    normalHit: boolean
  ): void {
    if (!normalHit) {
      return;
    }
    const point = currentPointOf(op);
    lastHits.set(op, { targetId, point: { x: point.x, y: point.y } });
  }

  function dropPoint(
    op: DragOperation<Item, Plat>,
    targetId: string,
    normalHit: boolean
  ): Point | undefined {
    if (normalHit) {
      return currentPointOf(op);
    }
    const last = lastHits.get(op);
    return last?.targetId === targetId ? last.point : undefined;
  }

  function isNormalHit(
    op: DragOperation<Item, Plat>,
    detect: (input: CollisionInput) => number | null
  ): boolean {
    return detect({ point: currentPointOf(op), shape: shapeOf(op) }) !== null;
  }

  // Original slot per pointer at drag start; restoring only the dragged
  // item preserves other concurrent drags' reorders.
  type Origin = { itemId: string; listId: string; index: number };
  const origins = new Map<PointerId, Origin>();

  // A layout refresh (scroll, autoscroll, resize) can briefly leave the
  // stationary pointer over a gap between lists. Keep the live preview
  // across that gap until the pointer actually moves; a pointer move
  // outside restores the original slot.
  const layoutRefreshed = new WeakSet<DragOperation<Item, Plat>>();

  function restoreItem(origin: Origin): void {
    const lists = readLists();
    const current = locate(origin.itemId, lists);
    if (!current) {
      return;
    }
    if (current.listId === origin.listId && current.index === origin.index) {
      return;
    }
    state.writeMove({
      item: current.item,
      from: { listId: current.listId, index: current.index },
      to: { listId: origin.listId, index: origin.index },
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
  const offMove = subscribe(dnd, 'move', ({ op }) => {
    if (!live || op.kind !== 'pointer' || !layoutRefreshed.has(op)) {
      return;
    }
    layoutRefreshed.delete(op);
    // Defer until after this move's target resolution: if the pointer
    // reaches a real target, its move hook re-places the item instead.
    queueMicrotask(() => {
      if (operations(dnd).get(op.pointerId) !== op) {
        return;
      }
      const targetId = targetIdOf(op);
      if (targetId !== undefined && targetId !== itemDroppableId(op.sourceId)) {
        return;
      }
      const origin = origins.get(op.pointerId);
      if (origin) {
        restoreItem(origin);
      }
    });
  });
  const offLayout = subscribe(dnd, 'layoutChange', ({ op }) => {
    layoutRefreshed.add(op);
  });
  const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
    const origin = origins.get(op.pointerId);
    origins.delete(op.pointerId);
    lastHits.delete(op);
    if (origin && reason === 'cancel') {
      restoreItem(origin);
    }
  });
  const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
    if (!live || op.kind !== 'pointer') {
      return;
    }
    // No real target, or the source item's own droppable used as a
    // drop-out fallback: revert the live preview to the original slot
    // unless a layout refresh moved the target away under the pointer.
    if (targetId !== undefined && targetId !== itemDroppableId(op.sourceId)) {
      return;
    }
    if (layoutRefreshed.has(op)) {
      return;
    }
    const origin = origins.get(op.pointerId);
    if (origin) {
      restoreItem(origin);
    }
  });

  function item(
    item: Item,
    options: SortableItemOptions = {}
  ): {
    draggable: Draggable<Item, Item, Plat>;
    droppable: Droppable<Item, Item, Plat>;
  } {
    const itemId = item.id;
    const draggable = createDraggable(dnd, {
      id: itemId,
      // Resolve the live item by id so replaced objects stay fresh; a
      // removed item throws rather than serving a stale captured object.
      data: () => {
        const current = lookupItem(itemId);
        if (current === undefined) {
          throw new SortableItemMissingError(
            `sortable item "${itemId}" is no longer in the lists`
          );
        }
        return current;
      },
      disabled: () =>
        (options.disabled?.() ?? false) || (options.locked?.() ?? false),
    });
    const droppableId = itemDroppableId(itemId);
    const normalDetect = makeDetect(() => elementOf(droppable));
    const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
      id: droppableId,
      accepts: acceptsSource,
      disabled: () => options.disabled?.() ?? false,
      detect: normalDetect,
      // onMove only: moveDrag also fires onMove after onEnter, and placing
      // twice in one synchronous stack would read misaligned DOM/state.
      onMove: ({ draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        recordHit(op, droppableId, normal);
        if (live && normal) {
          placeFromHover(dragged.id, itemId, op);
        }
      },
      onDrop: ({ data, draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        const point = dropPoint(op, droppableId, normal);
        if (point && (normal || !live)) {
          placeFromHover(dragged.id, itemId, op, point, data);
        }
      },
    });
    return { draggable, droppable };
  }

  function list(listId: string): Droppable<Item, Item, Plat> {
    const droppableId = listDroppableId(listId);
    const normalDetect = makeDetect(() => elementOf(droppable));
    const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
      id: droppableId,
      priority: 1,
      accepts: acceptsSource,
      detect: normalDetect,
      onMove: ({ draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        recordHit(op, droppableId, normal);
        if (live && normal) {
          place(dragged.id, listId, op);
        }
      },
      onDrop: ({ data, draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        const point = dropPoint(op, droppableId, normal);
        if (point && (normal || !live)) {
          place(dragged.id, listId, op, point, readLists(), undefined, data);
        }
      },
    });
    return droppable;
  }

  return {
    item,
    list,
    [Symbol.dispose]() {
      offStart();
      offMove();
      offLayout();
      offFinish();
      offOver();
    },
  };
}
