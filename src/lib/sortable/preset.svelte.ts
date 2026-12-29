import { SvelteMap } from 'svelte/reactivity';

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
import { type Identified } from '../helpers/list.js';
import {
  isTargetInLists,
  locateItem,
  locatePair,
  itemDroppableId,
  listDroppableId,
  gapDroppableId,
  type Located,
} from './ids.js';
import type { SortableListsMap } from './lists.js';
import {
  sortableConfigState,
  type SortableConfig,
  type SortableEdge,
  type SortableListSource,
  type SortableMultiConfig,
  type SortableOperation,
  type SortableSingleConfig,
  type SortableEvent,
  type SortableSource,
  type SortableTarget,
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

export interface SortableItemEntities<Item, Data, Plat extends AnyPlatform> {
  draggable: Draggable<Item, Data, Plat>;
  droppable: Droppable<Item, Data, Plat>;
}

export interface SortableList<
  Item,
  ListId extends string,
  Data,
  Plat extends AnyPlatform,
> {
  /**
   * The draggable/droppable pair for an item — attach both in your
   * template (`{@attach drag(entities.draggable)}`,
   * `{@attach drop(entities.droppable)}`). Returns fresh descriptors on
   * every call; reattaching replaces the item's registrations. Pass
   * `options` for lazy locked/disabled behavior.
   */
  item(
    item: Item & Identified<string>,
    options?: SortableItemOptions
  ): SortableItemEntities<Item, Data, Plat>;
  /**
   * Position-based counterpart of `item()` for item collections without a
   * string `id` (or with a custom `key` resolver). Takes
   * `(listId, index)`; single-list sortables use `''` for `listId`. The item
   * and key are read from the live list state.
   */
  itemAt(
    listId: ListId,
    index: number,
    options?: SortableItemOptions
  ): SortableItemEntities<Item, Data, Plat>;
  /**
   * Explicit insertion-gap droppable before the item currently at `index`
   * (`0..length`). Attach it to a spacer or indicator element between items;
   * hovering it targets `{ listId, index }` (with the same post-removal
   * normalization as item targets) and `isOver(gap)` reflects the hit.
   * Gap droppables take priority over the list container inside their
   * bounds and ignore `swapBehavior()` because they carry no hovered item.
   */
  gap(listId: ListId, index: number): Droppable<Item, Data, Plat>;
  /**
   * Reactive hover edge of an item while a pointer drag targets it, or
   * `undefined` otherwise. Updates when the pointer crosses the item's
   * midpoint and clears when the pointer leaves, drops, or cancels.
   */
  edge(item: Item & Identified<string>): SortableEdge | undefined;
  /** Position-based counterpart of `edge()` (see `itemAt()`). */
  edgeAt(listId: ListId, index: number): SortableEdge | undefined;
  /**
   * Unsubscribes event reporting and origin tracking. Call **before**
   * disposing the context (disposal first would fire cancellation events
   * during teardown). `using sortable = createSortableList(...)` also works.
   */
  [Symbol.dispose](): void;
}

/** Multi-list sortable: a single-list sortable plus container droppables. */
export interface SortableLists<
  Item,
  ListId extends string,
  Data,
  Plat extends AnyPlatform,
> extends SortableList<Item, ListId, Data, Plat> {
  /**
   * Container droppable for a list: covers the empty list and area around
   * its items, placing drops by pointer position. Attach to the container.
   */
  list(listId: ListId): Droppable<Item, Data, Plat>;
}

/**
 * Sortable preset for a single list (use `createSortableLists` for
 * several). The preset only resolves raw hits and emits lifecycle events to
 * the configured behavior; reordering, swapping, and restoring are behavior
 * recipes (`moveBehavior()`, `swapBehavior()`) or custom `onEvent` handlers.
 *
 * Dropping over an item's first or second half reports a `before` or `after`
 * item target; just past either end (within half the dragged item's length)
 * reports the nearest end, while beyond that or outside the cross-axis range
 * there is no target. Geometry is measured on demand from layout boxes so
 * in-flight FLIP animations don't skew it.
 *
 * Items are identified by stable string keys: the config's `key` resolver
 * when provided, otherwise the item's `id`. `sortable.item(item)` creates the
 * pair from `item.id`, while `sortable.itemAt(...)` reads the key and item from
 * the live list at a position. Both resolve `data` lazily by key (a removed
 * item throws). The preset owns droppable ids
 * `sortable-item:<itemKey>` and scoped
 * `sortable-list:<scope>:<listId>` and
 * `sortable-gap:<index>:<scope>:<listId>` ids in the context. Each config
 * gets its own scope, so independent sortables can share one context.
 */
export function createSortableList<
  Item extends Data,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  config: SortableSingleConfig<Item, NoInfer<Data>>
): SortableList<Item, '', Data, Plat> {
  const state = sortableConfigState(config);
  const core = createSortableCore<Item, '', Data, Plat>(
    dnd,
    config,
    () => state.readLists() as SortableListsMap<Item, string>
  );
  return {
    item: core.item,
    itemAt: core.itemAt,
    gap: core.gap,
    edge: core.edge,
    edgeAt: core.edgeAt,
    [Symbol.dispose]: core[Symbol.dispose],
  };
}

/** Multi-list counterpart of `createSortableList` (adds `list()` containers). */
export function createSortableLists<
  Item extends Data,
  ListId extends string,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  config: SortableMultiConfig<Item, ListId, NoInfer<Data>>
): SortableLists<Item, ListId, Data, Plat> {
  const state = sortableConfigState(config);
  const core = createSortableCore<Item, ListId, Data, Plat>(
    dnd,
    config,
    () => state.readLists() as SortableListsMap<Item, string>
  );
  return {
    item: core.item,
    itemAt: ((listId: ListId, index: number, options?: SortableItemOptions) =>
      core.itemAt(listId, index, options)) as SortableLists<
      Item,
      ListId,
      Data,
      Plat
    >['itemAt'],
    gap: core.gap,
    edge: core.edge,
    edgeAt: ((listId: ListId, index: number) =>
      core.edgeAt(listId, index)) as SortableLists<
      Item,
      ListId,
      Data,
      Plat
    >['edgeAt'],
    list: core.list,
    [Symbol.dispose]: core[Symbol.dispose],
  };
}

/** Error raised when a sortable item was removed from its lists mid-drag. */
class SortableItemMissingError extends Error {}

function createSortableCore<
  Item extends Data,
  ListId extends string,
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  config: SortableConfig,
  readLists: () => SortableListsMap<Item, string>
) {
  type El = PlatformElement<Plat>;
  const {
    scope,
    keyOf,
    hasAccepts,
    emit: emitEvent,
  } = sortableConfigState(config);
  const axis = $derived(config.axis);

  // Only sources whose payload the config accepts may target this
  // sortable's items and lists. This lets several sortable setups share one
  // context (e.g. sortable cards inside sortable columns) without their
  // droppables competing. Without a predicate every source is accepted, so
  // skip payload resolution entirely.
  const acceptsSource = (
    draggable: Draggable<Item, Data, Plat>
  ): draggable is Draggable<Item, Data, Plat> => {
    if (!hasAccepts()) {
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
    return locateItem(itemId, lists, keyOf);
  }

  // Peek the registry instead of creating: candidates that were never
  // rendered have no element to measure anyway, and creating an entity
  // here would register state for a not-yet-rendered item object.
  function peekDraggable(
    itemId: string
  ): Draggable<Data, Data, LayoutPlatform<Plat>> | undefined {
    return draggables(dnd).get(itemId);
  }

  // Current object for an id (items may be immutably replaced between
  // renders; a captured item object would go stale).
  function lookupItem(id: string): Item | undefined {
    return locate(id, readLists())?.item;
  }

  type Origin = { listId: string; index: number };

  interface DragRecord {
    origin: Origin;
    item: Item;
    key: string;
    lastOverKey: string | undefined;
    terminal: boolean;
  }

  // Original slot per drag, captured at start and exposed in raw events for
  // behaviors that restore on cancel.
  const records = new Map<PointerId, DragRecord>();
  // Reactive edge per active drag pointer so templates can style item
  // insertion indicators without mirroring over-event state. It follows the
  // resolved pointer hit rather than emitted behavior events, so accepted
  // foreign payloads (which only emit on release) still show insertions.
  const edges = new SvelteMap<
    PointerId,
    { itemId: string; edge: SortableEdge }
  >();

  function trackEdge(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    phase: 'over' | 'drop',
    target: SortableTarget<Item, string> | undefined
  ): void {
    if (phase === 'over' && target?.key !== undefined && target.edge) {
      const itemId = target.key;
      const current = edges.get(op.pointerId);
      if (current?.itemId !== itemId || current.edge !== target.edge) {
        edges.set(op.pointerId, { itemId, edge: target.edge });
      }
    } else {
      edges.delete(op.pointerId);
    }
  }

  function operationOf(
    op: DragOperation<Data, LayoutPlatform<Plat>>
  ): SortableOperation {
    return op.kind === 'keyboard' ? 'keyboard' : 'pointer';
  }

  function listSource(
    located: Located<Item>,
    origin: Origin = located
  ): SortableListSource<Item, string> {
    return {
      kind: 'list',
      key: located.key,
      item: located.item,
      position: { listId: located.listId, index: located.index },
      origin: { ...origin },
    };
  }

  function foreignSource(item: Data): SortableSource<Item, string> {
    // `accepts` is responsible for keeping incompatible payloads out; the
    // sortable behavior sees accepted foreign payloads as its item type.
    return { kind: 'foreign', item: item as unknown as Item };
  }

  function sourceFor(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    lists: SortableListsMap<Item, string>,
    fallbackItem?: Data
  ): SortableSource<Item, string> | undefined {
    const located = locate(op.sourceId, lists);
    const rec = records.get(op.pointerId);
    if (located) {
      return listSource(located, rec?.origin);
    }
    if (rec) {
      return listSource({
        listId: rec.origin.listId,
        item: rec.item,
        index: rec.origin.index,
        key: rec.key,
      });
    }
    if (fallbackItem !== undefined) {
      return foreignSource(fallbackItem);
    }
    return undefined;
  }

  function targetKey(target: SortableTarget<Item, string> | undefined): string {
    if (!target) {
      return 'none';
    }
    return `${target.listId}:${target.index}${target.key !== undefined ? `:${target.key}` : ''}`;
  }

  function emit(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    phase: 'over' | 'drop' | 'cancel',
    source: SortableSource<Item, string>,
    target?: SortableTarget<Item, string>
  ): void {
    const rec = records.get(op.pointerId);
    if (rec) {
      if (rec.terminal) {
        return;
      }
      if (phase === 'over') {
        if (operationOf(op) === 'pointer') {
          const key = targetKey(target);
          if (rec.lastOverKey === key) {
            return;
          }
          rec.lastOverKey = key;
        }
      } else {
        rec.terminal = true;
      }
    }
    const event: SortableEvent<Item, string> = {
      dragId: op.pointerId,
      phase,
      operation: operationOf(op),
      source,
    };
    if (target !== undefined) {
      event.target = target;
    }
    if (phase !== 'over') {
      edges.delete(op.pointerId);
    }
    emitEvent(event);
  }

  function emitOverNone(op: DragOperation<Data, LayoutPlatform<Plat>>): void {
    edges.delete(op.pointerId);
    const lists = readLists();
    if (!locate(op.sourceId, lists) && !records.has(op.pointerId)) {
      return;
    }
    const source = sourceFor(op, lists);
    if (source) {
      emit(op, 'over', source);
    }
  }

  function isOwnTargetId(
    targetId: string,
    lists: SortableListsMap<Item, string>
  ): boolean {
    return isTargetInLists(targetId, lists, keyOf, scope) === true;
  }

  function edgeFromRect(point: Point, rect: Rect): SortableEdge {
    const centre =
      axis === 'x' ? rect.left + rect.width / 2 : rect.top + rect.height / 2;
    return (axis === 'x' ? point.x : point.y) < centre ? 'before' : 'after';
  }

  function edgeFor(point: Point, itemKey: string): SortableEdge {
    const draggable = peekDraggable(itemKey);
    const el = draggable ? elementOf(draggable) : undefined;
    if (!el || !platform.isAttached(el)) {
      return 'before';
    }
    return edgeFromRect(point, platform.layoutRectOf(el));
  }

  function itemTarget(
    source: Located<Item> | undefined,
    listId: string,
    located: Located<Item>,
    edge: SortableEdge
  ): SortableTarget<Item, string> {
    const preInsertion = located.index + (edge === 'after' ? 1 : 0);
    const index =
      source && source.listId === listId && preInsertion > source.index
        ? preInsertion - 1
        : preInsertion;
    return {
      listId,
      index,
      item: located.item,
      key: located.key,
      edge,
    };
  }

  function resolveHit(
    draggedId: string,
    source: Located<Item> | undefined,
    targetListId: string,
    point: Point,
    lists: SortableListsMap<Item, string>,
    hovered?: Located<Item>
  ): SortableTarget<Item, string> | undefined {
    const items = lists.get(targetListId);
    if (!items) {
      return undefined;
    }
    if (hovered && hovered.key !== draggedId) {
      return itemTarget(
        source,
        targetListId,
        hovered,
        edgeFor(point, hovered.key)
      );
    }
    // Target items paired with transform-free layout rects; local arrays so
    // a nested state update cannot clobber them. The dragged item is not a
    // target of its own list: its slot is a pure insertion position.
    const candidates: Located<Item>[] = [];
    const rects: Rect[] = [];
    for (let index = 0; index < items.length; index++) {
      const candidate = items.at(index);
      if (candidate === undefined) {
        continue;
      }
      const key = keyOf(candidate, index, targetListId);
      if (key === draggedId) {
        continue;
      }
      const candidateDraggable = peekDraggable(key);
      const el = candidateDraggable ? elementOf(candidateDraggable) : undefined;
      // Detached elements have no meaningful layout rect; exclude them.
      if (el && platform.isAttached(el)) {
        candidates.push({ listId: targetListId, item: candidate, index, key });
        rects.push(platform.layoutRectOf(el));
      }
    }
    for (let i = 0; i < rects.length; i++) {
      const rect = rects[i]!;
      if (
        point.x >= rect.left &&
        point.x <= rect.right &&
        point.y >= rect.top &&
        point.y <= rect.bottom
      ) {
        return itemTarget(
          source,
          targetListId,
          candidates[i]!,
          edgeFromRect(point, rect)
        );
      }
    }
    return {
      listId: targetListId,
      index: insertionIndex(point, rects, axis),
    };
  }

  function placeAt(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    draggedId: string,
    targetListId: string,
    phase: 'over' | 'drop',
    point: Point = currentPointOf(op),
    lists: SortableListsMap<Item, string> = readLists(),
    prelocated?: Located<Item>,
    droppedItem?: Data,
    hovered?: Located<Item>
  ): void {
    const located = prelocated ?? locate(draggedId, lists);
    const target = resolveHit(
      draggedId,
      located,
      targetListId,
      point,
      lists,
      hovered
    );
    trackEdge(op, phase, target);
    if (!target) {
      return;
    }
    const source = located
      ? listSource(located, records.get(op.pointerId)?.origin)
      : droppedItem !== undefined
        ? foreignSource(droppedItem)
        : undefined;
    if (source) {
      emit(op, phase === 'over' ? 'over' : 'drop', source, target);
    }
  }

  function gapTarget(
    source: Located<Item> | undefined,
    listId: string,
    preInsertion: number,
    listLength: number
  ): SortableTarget<Item, string> {
    const sameList = source !== undefined && source.listId === listId;
    const normalized =
      source && sameList && preInsertion > source.index
        ? preInsertion - 1
        : preInsertion;
    const max = listLength - (sameList ? 1 : 0);
    return {
      listId,
      index: Math.max(0, Math.min(normalized, max)),
    };
  }

  function placeGap(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    draggedId: string,
    listId: string,
    preInsertion: number,
    phase: 'over' | 'drop',
    lists: SortableListsMap<Item, string> = readLists(),
    droppedItem?: Data
  ): void {
    const items = lists.get(listId);
    if (!items) {
      return;
    }
    const located = locate(draggedId, lists);
    const target = gapTarget(located, listId, preInsertion, items.length);
    // Gap targets carry no item edge, clearing any hovered item indicator.
    trackEdge(op, phase, target);
    const source = located
      ? listSource(located, records.get(op.pointerId)?.origin)
      : droppedItem !== undefined
        ? foreignSource(droppedItem)
        : undefined;
    if (source) {
      emit(op, phase, source, target);
    }
  }

  function placeFromHover(
    draggedId: string,
    hoveredItemId: string,
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    phase: 'over' | 'drop',
    point: Point = currentPointOf(op),
    droppedItem?: Data
  ): void {
    const lists = readLists();
    const [hovered, draggedLocated] = locatePair(
      hoveredItemId,
      draggedId,
      lists,
      keyOf
    );
    const targetListId = hovered?.listId ?? draggedLocated?.listId;
    if (targetListId !== undefined) {
      placeAt(
        op,
        draggedId,
        targetListId,
        phase,
        point,
        lists,
        draggedLocated,
        droppedItem,
        hovered
      );
    }
  }

  // Inside the layout rect scores 0. Past either end but aligned on the
  // cross axis, clamp to the nearest centre only within half the dragged
  // shape's length along the axis: releasing just past the list drops at
  // the nearest end, while dragging far away loses the target. List
  // droppables use `priority: 1` so they beat item droppables inside the
  // section regardless of registration order; placement still uses the same
  // raw hit math, and `isOver(list)` covers the whole column.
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
      const ctx = { ...input, rect };
      const inside = rectContains(ctx);
      if (inside !== null) {
        return inside;
      }
      const withinCrossAxis =
        axis === 'y'
          ? ctx.point.x >= rect.left && ctx.point.x <= rect.right
          : ctx.point.y >= rect.top && ctx.point.y <= rect.bottom;
      if (!withinCrossAxis) {
        return null;
      }
      const pastEnd =
        axis === 'y'
          ? Math.max(rect.top - ctx.point.y, ctx.point.y - rect.bottom)
          : Math.max(rect.left - ctx.point.x, ctx.point.x - rect.right);
      const overshootLimit =
        (axis === 'y' ? ctx.shape.height : ctx.shape.width) / 2;
      return pastEnd <= overshootLimit ? closestCenter(ctx) : null;
    };
  }

  function makeGapDetect(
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
      return rectContains({ ...input, rect });
    };
  }

  // A resolver fallback may keep this target active while the pointer is
  // outside its normal hit area. Live placement only reports real hits so a
  // fallback retains the last preview; a drop uses the last real hit point.
  const lastHits = new WeakMap<
    DragOperation<Data, LayoutPlatform<Plat>>,
    { targetId: string; point: Point }
  >();

  function recordHit(
    op: DragOperation<Data, LayoutPlatform<Plat>>,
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
    op: DragOperation<Data, LayoutPlatform<Plat>>,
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
    op: DragOperation<Data, LayoutPlatform<Plat>>,
    detect: (input: CollisionInput) => number | null
  ): boolean {
    return detect({ point: currentPointOf(op), shape: shapeOf(op) }) !== null;
  }

  // A layout refresh (scroll, autoscroll, resize) can briefly leave the
  // stationary pointer over a gap between lists. Keep the live preview
  // across that gap until the pointer actually moves; a pointer move
  // outside reports a targetless over.
  const layoutRefreshed = new WeakSet<
    DragOperation<Data, LayoutPlatform<Plat>>
  >();

  const offStart = subscribe(dnd, 'start', ({ op }) => {
    if (op.kind !== 'pointer' && op.kind !== 'keyboard') {
      return;
    }
    const lists = readLists();
    const located = locate(op.sourceId, lists);
    if (!located) {
      return;
    }
    const origin = { listId: located.listId, index: located.index };
    records.set(op.pointerId, {
      origin,
      item: located.item,
      key: located.key,
      lastOverKey: undefined,
      terminal: false,
    });
    emitEvent({
      dragId: op.pointerId,
      phase: 'start',
      operation: operationOf(op),
      source: listSource(located, origin),
    });
  });
  const offMove = subscribe(dnd, 'move', ({ op }) => {
    if (op.kind !== 'pointer' || !layoutRefreshed.has(op)) {
      return;
    }
    layoutRefreshed.delete(op);
    // Defer until after this move's target resolution: if the pointer
    // reaches a real target, its move hook reports it instead.
    queueMicrotask(() => {
      if (operations(dnd).get(op.pointerId) !== op) {
        return;
      }
      const rec = records.get(op.pointerId);
      if (!rec || rec.terminal) {
        return;
      }
      const targetId = targetIdOf(op);
      if (targetId !== undefined && isOwnTargetId(targetId, readLists())) {
        return;
      }
      emitOverNone(op);
    });
  });
  const offLayout = subscribe(dnd, 'layoutChange', ({ op }) => {
    layoutRefreshed.add(op);
  });
  const offCancel = subscribe(dnd, 'cancel', ({ op, reason }) => {
    if (op.kind !== 'pointer' && op.kind !== 'keyboard') {
      return;
    }
    const rec = records.get(op.pointerId);
    if (!rec || rec.terminal) {
      return;
    }
    const source = sourceFor(op, readLists());
    if (!source) {
      return;
    }
    // Releasing the keyboard trigger with no core target is a drop, not a
    // cancel. Explicit Escape, `beforeDrop` vetoes, missing sources, and
    // payload errors still cancel.
    if (op.kind === 'keyboard' && reason === 'no-target') {
      emit(op, 'drop', source);
      return;
    }
    emit(op, 'cancel', source);
  });
  const offDrop = subscribe(dnd, 'drop', ({ op, data }) => {
    if (op.kind !== 'keyboard') {
      return;
    }
    const rec = records.get(op.pointerId);
    if (!rec || rec.terminal) {
      return;
    }
    const source = sourceFor(op, readLists(), data);
    if (source) {
      emit(op, 'drop', source);
    }
  });
  const offFinish = subscribe(dnd, 'finish', ({ op }) => {
    const rec = records.get(op.pointerId);
    layoutRefreshed.delete(op);
    lastHits.delete(op);
    edges.delete(op.pointerId);
    if (rec && !rec.terminal && op.kind !== 'programmatic') {
      // A drop delivered outside this sortable (or another unexpected
      // finish): restore any preview rather than treating it as removal.
      const source = sourceFor(op, readLists());
      if (source) {
        emit(op, 'cancel', source);
      }
    }
    records.delete(op.pointerId);
  });
  const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
    if (op.kind !== 'pointer') {
      return;
    }
    const rec = records.get(op.pointerId);
    if (rec?.terminal) {
      return;
    }
    if (targetId !== undefined && isOwnTargetId(targetId, readLists())) {
      return;
    }
    if (layoutRefreshed.has(op)) {
      return;
    }
    emitOverNone(op);
  });

  function makeItem(
    itemId: string,
    options: SortableItemOptions = {}
  ): SortableItemEntities<Item, Data, Plat> {
    const draggable = createDraggable(dnd, {
      id: itemId,
      // Resolve the live item by key so replaced objects stay fresh; a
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
    const droppable: Droppable<Item, Data, Plat> = createDroppable(dnd, {
      id: droppableId,
      accepts: acceptsSource,
      disabled: () => options.disabled?.() ?? false,
      detect: normalDetect,
      // onMove only: moveDrag also fires onMove after onEnter, and reporting
      // twice in one synchronous stack would read misaligned geometry.
      onMove: ({ draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        recordHit(op, droppableId, normal);
        if (!normal) {
          // Drop-out fallback on the source item: not a real hit; revert any
          // live preview through a targetless over.
          if (dragged.id === itemId && !layoutRefreshed.has(op)) {
            emitOverNone(op);
          }
          return;
        }
        placeFromHover(dragged.id, itemId, op, 'over', currentPointOf(op));
      },
      onDrop: ({ data, draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        if (dragged.id === itemId) {
          if (normal) {
            placeFromHover(
              dragged.id,
              itemId,
              op,
              'drop',
              currentPointOf(op),
              data
            );
          } else {
            // Drop-out fallback: report a targetless drop for removal.
            const source = sourceFor(op, readLists(), data);
            if (source) {
              emit(op, 'drop', source);
            }
          }
          return;
        }
        const point = dropPoint(op, droppableId, normal);
        if (point) {
          placeFromHover(dragged.id, itemId, op, 'drop', point, data);
        }
      },
    });
    return { draggable, droppable };
  }

  function item(
    item: Item & Identified<string>,
    options?: SortableItemOptions
  ): SortableItemEntities<Item, Data, Plat> {
    return makeItem(item.id, options);
  }

  function itemKeyAt(listId: string, index: number): string {
    const items = readLists().get(listId);
    const item = items?.at(index);
    if (!items || item === undefined) {
      throw new SortableItemMissingError(
        `sortable item at list "${listId}" index ${index} is no longer in the lists`
      );
    }
    return keyOf(item, index, listId);
  }

  function itemAt(
    listId: string,
    index: number,
    options?: SortableItemOptions
  ): SortableItemEntities<Item, Data, Plat> {
    return makeItem(itemKeyAt(listId, index), options);
  }

  function list(listId: ListId): Droppable<Item, Data, Plat> {
    const droppableId = listDroppableId(scope, listId);
    const normalDetect = makeDetect(() => elementOf(droppable));
    const droppable: Droppable<Item, Data, Plat> = createDroppable(dnd, {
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
        if (normal) {
          placeAt(op, dragged.id, listId, 'over');
        }
      },
      onDrop: ({ data, draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        const point = dropPoint(op, droppableId, normal);
        if (point) {
          placeAt(
            op,
            dragged.id,
            listId,
            'drop',
            point,
            readLists(),
            undefined,
            data
          );
        }
      },
    });
    return droppable;
  }

  function gap(listId: ListId, index: number): Droppable<Item, Data, Plat> {
    const droppableId = gapDroppableId(scope, listId, index);
    const normalDetect = makeGapDetect(() => elementOf(droppable));
    const droppable: Droppable<Item, Data, Plat> = createDroppable(dnd, {
      id: droppableId,
      priority: 2,
      accepts: acceptsSource,
      detect: normalDetect,
      onMove: ({ draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        recordHit(op, droppableId, normal);
        if (normal) {
          placeGap(op, dragged.id, listId, index, 'over');
        }
      },
      onDrop: ({ data, draggable: dragged, op }) => {
        if (op.kind !== 'pointer') {
          return;
        }
        const normal = isNormalHit(op, normalDetect);
        const point = dropPoint(op, droppableId, normal);
        if (point) {
          placeGap(op, dragged.id, listId, index, 'drop', readLists(), data);
        }
      },
    });
    return droppable;
  }

  function edgeKey(itemId: string): SortableEdge | undefined {
    for (const entry of edges.values()) {
      if (entry.itemId === itemId) {
        return entry.edge;
      }
    }
    return undefined;
  }

  function edge(item: Item & Identified<string>): SortableEdge | undefined {
    return edgeKey(item.id);
  }

  function edgeAt(listId: string, index: number): SortableEdge | undefined {
    return edgeKey(itemKeyAt(listId, index));
  }

  return {
    item,
    itemAt,
    gap,
    list,
    edge,
    edgeAt,
    [Symbol.dispose]() {
      offStart();
      offMove();
      offLayout();
      offCancel();
      offDrop();
      offFinish();
      offOver();
      records.clear();
      edges.clear();
    },
  };
}
