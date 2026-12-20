import { PACKAGE_NAME } from './constants.ts';
import { subscribeHandles } from './core/handles.ts';
import {
  collisions,
  createDraggable,
  createDroppable,
  currentPointOf,
  draggables,
  droppables,
  elementOf,
  moveDrag,
  operations,
  platformOf,
  positionOf,
  shapeOf,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type Draggable,
  type Droppable,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type StopReason,
  type Unsubscribe,
} from './core/index.ts';
import {
  closestCenter,
  insertionIndex,
  rectContains,
  type CollisionInput,
  type Point,
  type Rect,
} from './helpers/collision.ts';
import {
  insertItem,
  moveItem,
  removeItem,
  type Identified,
} from './helpers/list.ts';
import type {
  KeyboardNavigation,
  KeyboardNavigationHandle,
  KeyboardNavigationSource,
  KeyboardPosition,
} from './plugins/keyboard-sensor/keyboard-navigation.svelte.ts';

export interface SortableSingleOptions<Item> {
  /** Single-list mode: the current items, read on every move. */
  items: () => readonly Item[];
  /** Called with the next items array on every (live) reorder. */
  onItemsChange: (items: Item[]) => void;
}

/** The shape of a multi-list record: list id -> identified items. */
export type SortableListsRecord = Readonly<
  Record<string, readonly Identified<string>[]>
>;

/** The item type carried by a lists record (see `SortableMultiOptions`). */
export type ItemOfLists<Lists extends SortableListsRecord> =
  Lists[keyof Lists][number];

export interface SortableMultiOptions<Lists extends SortableListsRecord> {
  /** Multi-list mode: list id -> current items, read on every move. */
  lists: () => Lists;
  /**
   * Called with the next lists record on every (live) reorder, typed per
   * key from `lists()` so a state variable holding that shape assigns
   * directly without a cast.
   */
  onListsChange: (lists: { [K in keyof Lists]: Lists[K][number][] }) => void;
}

/**
 * The platform operations sortable requires: the core `Platform` plus
 * transform-free layout measurement. A global scroll subscription is used
 * when the platform provides one to clear cached layout rects during drags.
 */
export type LayoutPlatform<Plat extends AnyPlatform> = Plat &
  Pick<PlatformCapabilities<PlatformElement<Plat>>, 'layoutRectOf'>;

type SortableScrollPlatform<Plat extends AnyPlatform> = LayoutPlatform<Plat> &
  Pick<PlatformCapabilities<PlatformElement<Plat>>, 'onScroll'>;

function hasOnScroll<Plat extends AnyPlatform>(
  platform: LayoutPlatform<Plat>
): platform is SortableScrollPlatform<Plat> {
  return 'onScroll' in platform && typeof platform.onScroll === 'function';
}

/** Descriptor for a sortable item or list target passed to a strategy. */
export interface SortableStrategyTarget<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  /** The sortable item's id for item targets (omitted for list targets). */
  readonly itemId?: string;
  readonly droppableId: string;
  /** Whether the item or list still exists in the current lists. */
  exists(): boolean;
  /** Normal target detector without strategy fallbacks. */
  normalDetect(input: CollisionInput): number | null;
  /** Apply this target's placement at `point` (defaults to pointer position). */
  place(op: DragOperation<Item, Plat>, draggedId: string, point?: Point): void;
}

/** Target context passed to strategy move/drop hooks. */
export interface SortableTargetHookContext<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  readonly op: DragOperation<Item, Plat>;
  readonly draggable: Draggable<Item, Item, Plat>;
  readonly target: SortableStrategyTarget<Item, Plat>;
}

/** Lifecycle context for strategy `onStart`. */
export interface SortableStrategyStartContext<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  readonly op: DragOperation<Item, Plat>;
}

/** Lifecycle context for strategy `onOver`. */
export interface SortableStrategyOverContext<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  readonly op: DragOperation<Item, Plat>;
  readonly targetId: string | undefined;
}

/** Lifecycle context for strategy `onFinish`. */
export interface SortableStrategyFinishContext<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  readonly op: DragOperation<Item, Plat>;
  readonly reason: StopReason;
}

/**
 * Per-sortable services available to a strategy. Strategy instances are
 * factories invoked once per sortable context, so they can keep state and
 * subscribe to sortable lifecycle hooks.
 */
export interface SortableStrategyHost<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  readonly dnd: Dnd<Item, LayoutPlatform<Plat>>;
  readonly live: boolean;
  readLists(): Record<string, readonly Item[]>;
  commitLists(lists: Record<string, readonly Item[]>): void;
  peekDraggable(itemId: string): Draggable<Item, Item, Plat> | undefined;
  layoutRectOf(element: PlatformElement<Plat>): Rect;
  isAttached(element: PlatformElement<Plat>): boolean;
  listDroppable(listId: string): Droppable<Item, Item, Plat> | undefined;
  isKeyboardPointer(pointerId: PointerId): boolean;
  hasOrigin(pointerId: PointerId): boolean;
  /**
   * Runs a collision probe with this sortable's fallback strategies
   * disabled, returning `false` for reentrant probes. Fallback strategies
   * call this around core `collisions()` so the default sortable path does
   * not pull collision resolution into the bundle.
   */
  probeRealTargets(probe: () => boolean): boolean;
}

/**
 * Runtime hooks returned by a sortable strategy factory. Hooks run in
 * option order (`dropOut` before `sticky`). `detect` runs after the normal
 * detector misses; return a score or `null` to settle resolution, or
 * `undefined` to pass to the next strategy. A move, drop or over hook may
 * return `false` to stop later strategies and the core behavior.
 */
export interface SortableStrategyRuntime<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
> {
  detect?(
    input: CollisionInput,
    target: SortableStrategyTarget<Item, Plat>
  ): number | null | undefined;
  onMove?(context: SortableTargetHookContext<Item, Plat>): boolean | void;
  onDrop?(context: SortableTargetHookContext<Item, Plat>): boolean | void;
  onStart?(context: SortableStrategyStartContext<Item, Plat>): void;
  onOver?(context: SortableStrategyOverContext<Item, Plat>): boolean | void;
  onFinish?(context: SortableStrategyFinishContext<Item, Plat>): void;
}

/** Sticky-target strategy created by `stickyTargets()`. */
export interface StickyStrategy {
  <Item extends Identified<string>, Plat extends AnyPlatform>(
    host: SortableStrategyHost<Item, Plat>
  ): SortableStrategyRuntime<Item, Plat>;
}

/** Drop-out removal strategy created by `removeOnDropOut()`. */
export interface DropOutStrategy {
  <Item extends Identified<string>, Plat extends AnyPlatform>(
    host: SortableStrategyHost<Item, Plat>
  ): SortableStrategyRuntime<Item, Plat>;
}

/** Location of an item as seen by a sortable keyboard strategy. */
export interface SortableKeyboardLocation<Item extends Identified<string>> {
  readonly listId: string;
  readonly index: number;
  readonly item: Item;
}

/**
 * Sortable state exposed to an optional keyboard strategy. The strategy
 * owns navigation/key handling; the sortable keeps list state and pointer
 * placement guards.
 */
export interface SortableKeyboardHost<Item extends Identified<string>> {
  readonly axis: 'x' | 'y';
  readLists(): Record<string, readonly Item[]>;
  emitLists(lists: Record<string, readonly Item[]>): void;
  locate(itemId: string): SortableKeyboardLocation<Item> | undefined;
  hasListDroppable(listId: string): boolean;
  listRect(listId: string): Rect | undefined;
  draggedRect(itemId: string): Rect | undefined;
  /** Move the active operation's pointer (used to sync target geometry). */
  movePointer(pointerId: PointerId, point: { x: number; y: number }): void;
  /** Mark a pointer as keyboard-driven so pointer placement is skipped. */
  claimPointer(pointerId: PointerId): void;
  releasePointer(pointerId: PointerId): void;
}

/**
 * A sortable keyboard strategy created by `createSortableKeyboard()`. Pass the
 * same instance to `keyboardSensor({ navigation })` and to
 * `createSortableList`/`createSortableLists` as `keyboard`; pass
 * `roving: rovingFocus()` to the sensor to manage roving tabindex for its
 * groups.
 */
export interface SortableKeyboard extends KeyboardNavigationSource {
  createNavigation<Item extends Identified<string>>(
    host: SortableKeyboardHost<Item>
  ): KeyboardNavigation;
  attach(draggable: Identified<string>, navigation: KeyboardNavigation): void;
}

export interface SortableKeyboardOptions {
  /**
   * Disable keyboard pickup for selected lists. Receives the list id
   * (`''` in single-list mode); disabled lists can still receive drops
   * from other lists and their items can still be dragged by pointer.
   */
  disabled?: (listId: string) => boolean;
}

export interface SortableCommonOptions {
  /** Scroll axis of the lists. @default 'y' */
  axis?: 'x' | 'y';
  /**
   * Reorder live while dragging (default) or only at drop. Live, the
   * preview reverts the dragged item to its origin when over no droppable.
   * A cancel restores only the canceled drag's item, preserving other
   * concurrent reorders.
   */
  live?: boolean;
  /**
   * Keep the last sortable target (and the live placement) when the pointer
   * leaves all sortable targets; releasing then drops at that last position.
   * With `live: false` the item is placed at the last hovered point on
   * release. Disabled, detached, replaced, removed or rejecting targets
   * are still cleared. Pass `stickyTargets()`; without it, leaving all
   * targets clears the preview (live) and cancels on release.
   */
  sticky?: StickyStrategy;
  /**
   * Remove the dragged item on a non-canceled release outside every list's
   * measured bounds, instead of cancelling (also taking precedence over
   * `sticky` outside those bounds). Explicit cancellation (Escape,
   * `stopDrag(..., { canceled: true })`) still restores the item. Pass
   * `removeOnDropOut()`. Requires the source item's droppable to be attached.
   */
  dropOut?: DropOutStrategy;
}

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

/**
 * Optional `SortableKeyboard` strategy (from `createSortableKeyboard()`).
 * Omit it to keep item-index keyboard navigation out of the bundle; without
 * it, sortable items have no structured keyboard navigation (the sensor's
 * navigation source still decides what, if anything, it handles).
 */
interface SortableKeyboardOption {
  keyboard?: SortableKeyboard;
}

interface SortableCoreOptions extends SortableCommonOptions {
  keyboard?: SortableKeyboard;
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
  Plat extends AnyPlatform,
> extends SortableList<Item, Plat> {
  /**
   * Container droppable for a list: covers the empty list and area around
   * its items, placing drops by pointer position. Attach to the container.
   */
  list(listId: string): Droppable<Item, Item, Plat>;
}

const SINGLE_LIST = '';

/**
 * Sortable preset for a single list (use `createSortableLists` for
 * several). Dropping over an item's first or second half places the
 * dragged item before or after it; just past either end (within half the
 * dragged item's length) targets the nearest end, while beyond that or
 * outside the cross-axis range there is no target and release cancels. A
 * cancel restores only that drag's item to its original slot. Geometry is
 * measured from layout boxes so in-flight FLIP animations don't skew it.
 *
 * Items need string `id`s (matching the draggable id); `sortable.item(item)`
 * creates the pair and resolves `data` lazily by id (a removed item throws).
 * The preset reserves droppable ids `sortable-item:<itemId>` and
 * `sortable-list:<listId>` in the context and throws if one is already in use.
 */
export function createSortableList<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  options: SortableSingleOptions<Item> &
    SortableCommonOptions &
    SortableKeyboardOption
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
  options: SortableMultiOptions<Lists> &
    SortableCommonOptions &
    SortableKeyboardOption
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
  Item extends Identified<string>,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Item, LayoutPlatform<Plat>>,
  readLists: () => Record<string, readonly Item[]>,
  emitLists: (lists: Record<string, readonly Item[]>) => void,
  common: SortableCoreOptions
): SortableLists<Item, Plat> {
  type El = PlatformElement<Plat>;
  const axis = common.axis ?? 'y';
  const live = common.live ?? true;

  // Method call on the platform object (preserves `this` for method-style
  // platforms).
  const platform = platformOf(dnd);
  const elIsAttached = (el: El): boolean => platform.isAttached(el);
  // Rects are cached for the duration of an operation and invalidated when
  // layout can change: scroll events, registration changes (a re-render
  // re-attaching elements) and our own list mutations.
  const rectCache = new Map<El, Rect>();
  function invalidateLayout(): void {
    rectCache.clear();
  }
  function layoutRectOf(el: El): Rect {
    let rect = rectCache.get(el);
    if (rect === undefined) {
      rect = platform.layoutRectOf(el);
      rectCache.set(el, rect);
    }
    return rect;
  }
  function commitLists(lists: Record<string, readonly Item[]>): void {
    invalidateLayout();
    emitLists(lists);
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
    op: DragOperation<Item, Plat>,
    point: Point = currentPointOf(op)
  ): void {
    const lists = readLists();
    const [hovered, draggedLocated] = locatePair(
      hoveredItemId,
      draggedId,
      lists
    );
    const targetListId = hovered?.listId ?? draggedLocated?.listId;
    if (targetListId !== undefined) {
      place(draggedId, targetListId, op, point, lists, draggedLocated);
    }
  }

  function place(
    draggedId: string,
    targetListId: string,
    op: DragOperation<Item, Plat>,
    point: Point = currentPointOf(op),
    lists: Record<string, readonly Item[]> = readLists(),
    prelocated?: { listId: string; item: Item }
  ): void {
    // Keyboard navigation reorders by index; skip pointer placement on its
    // synthetic target point.
    if (keyboardPointers.has(op.pointerId)) {
      return;
    }
    const targetItems = lists[targetListId];
    const located = prelocated ?? locate(draggedId, lists);
    if (!targetItems || !located) {
      return;
    }
    const { listId: sourceListId, item: draggedItem } = located;
    const sourceItems = lists[sourceListId];
    // Target items paired with transform-free layout rects; local arrays so
    // a nested `emitLists` state update cannot clobber them.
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
        rects.push(layoutRectOf(el));
      }
    }
    const index = insertionIndex(point, rects, axis);
    const beforeId = candidates[index]?.id;
    if (sourceListId === targetListId) {
      const next = moveItem(targetItems, draggedId, beforeId);
      if (next === targetItems) {
        return;
      }
      commitLists({ ...lists, [targetListId]: next });
    } else {
      commitLists({
        ...lists,
        [sourceListId]: removeItem(sourceItems, draggedId),
        [targetListId]: insertItem(targetItems, draggedItem, beforeId),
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
      const rect = layoutRectOf(el);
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

  // Reserve preset-owned droppable ids; throw if a consumer droppable
  // already uses one instead of silently replacing it.
  const ownedDroppableIds = new Set<string>();
  const listDroppables = new Map<string, Droppable<Item, Item, Plat>>();
  /** Pointer ids currently claimed by this preset's keyboard navigation. */
  const keyboardPointers = new Set<PointerId>();
  function assertDroppableIdFree(id: string): void {
    if (!ownedDroppableIds.has(id) && droppables(dnd).has(id)) {
      throw new Error(
        `${PACKAGE_NAME}: droppable id "${id}" is already in use in this context (sortable-owned ids are reserved)`
      );
    }
    ownedDroppableIds.add(id);
  }

  // Original slot per pointer at drag start; restoring only the dragged
  // item preserves other concurrent drags' reorders.
  type Origin = { itemId: string; listId: string; index: number };
  interface OperationTrack {
    origin?: Origin;
  }
  const tracks = new Map<PointerId, OperationTrack>();

  function restoreItem(origin: Origin): void {
    const lists = readLists();
    const current = locate(origin.itemId, lists);
    if (!current) {
      return;
    }
    if (current.listId === origin.listId && current.index === origin.index) {
      return;
    }
    const sourceItems = lists[current.listId]!;
    const remaining = removeItem(sourceItems, origin.itemId);
    if (current.listId === origin.listId) {
      const restored = insertAt(remaining, current.item, origin.index);
      commitLists({ ...lists, [origin.listId]: restored });
      return;
    }
    const targetItems = lists[origin.listId] ?? [];
    commitLists({
      ...lists,
      [current.listId]: remaining,
      [origin.listId]: insertAt(targetItems, current.item, origin.index),
    });
  }

  const offDraggable = subscribe(dnd, 'draggable', invalidateLayout);
  const offDroppable = subscribe(dnd, 'droppable', invalidateLayout);
  const offHandles = subscribeHandles(dnd, invalidateLayout);
  const offLayoutChange = subscribe(dnd, 'layoutChange', invalidateLayout);
  let activeOperationCount = 0;
  let offScroll: Unsubscribe | undefined;
  function startScrollWatch(): void {
    if (!offScroll && hasOnScroll(platform)) {
      offScroll = platform.onScroll.call(platform, invalidateLayout);
    }
  }
  function stopScrollWatch(): void {
    offScroll?.();
    offScroll = undefined;
  }

  let probingRealTargets = false;
  function probeRealTargets(probe: () => boolean): boolean {
    if (probingRealTargets) {
      return false;
    }
    probingRealTargets = true;
    try {
      return probe();
    } finally {
      probingRealTargets = false;
    }
  }

  const strategies: SortableStrategyRuntime<Item, Plat>[] = [];
  if (common.dropOut || common.sticky) {
    const strategyHost: SortableStrategyHost<Item, Plat> = {
      dnd,
      live,
      readLists,
      commitLists,
      peekDraggable,
      layoutRectOf,
      isAttached: elIsAttached,
      listDroppable: (listId) => listDroppables.get(listId),
      isKeyboardPointer: (pointerId) => keyboardPointers.has(pointerId),
      hasOrigin: (pointerId) => tracks.get(pointerId)?.origin !== undefined,
      probeRealTargets,
    };
    // dropOut wraps sticky so drop-out removal takes precedence and suppresses
    // sticky fallback outside list bounds.
    if (common.dropOut) {
      strategies.push(common.dropOut(strategyHost));
    }
    if (common.sticky) {
      strategies.push(common.sticky(strategyHost));
    }
  }

  type StrategyHookName =
    | 'onMove'
    | 'onDrop'
    | 'onStart'
    | 'onOver'
    | 'onFinish';
  type StrategyHookContext =
    | SortableTargetHookContext<Item, Plat>
    | SortableStrategyStartContext<Item, Plat>
    | SortableStrategyOverContext<Item, Plat>
    | SortableStrategyFinishContext<Item, Plat>;

  function runDetect(
    target: SortableStrategyTarget<Item, Plat>,
    normalDetect: (input: CollisionInput) => number | null
  ): (input: CollisionInput) => number | null {
    if (strategies.length === 0) {
      return normalDetect;
    }
    return (input) => {
      const normal = normalDetect(input);
      if (normal !== null || probingRealTargets) {
        return normal;
      }
      for (const strategy of strategies) {
        if (!strategy.detect) {
          continue;
        }
        const score = strategy.detect.call(strategy, input, target);
        if (score !== undefined) {
          return score;
        }
      }
      return null;
    };
  }

  function runStrategyHook(
    hook: StrategyHookName,
    context: StrategyHookContext,
    base: () => void
  ): void {
    for (const strategy of strategies) {
      const fn = strategy[hook] as
        | ((context: StrategyHookContext) => boolean | void)
        | undefined;
      if (fn && fn.call(strategy, context) === false) {
        return;
      }
    }
    base();
  }

  const offStart = subscribe(dnd, 'start', ({ op }) => {
    runStrategyHook('onStart', { op }, () => {
      activeOperationCount++;
      invalidateLayout();
      startScrollWatch();
      const lists = readLists();
      const located = locate(op.sourceId, lists);
      const track: OperationTrack = {};
      if (located) {
        track.origin = {
          itemId: op.sourceId,
          listId: located.listId,
          index: located.index,
        };
      }
      tracks.set(op.pointerId, track);
    });
  });
  const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
    runStrategyHook('onFinish', { op, reason }, () => {
      activeOperationCount = Math.max(0, activeOperationCount - 1);
      if (activeOperationCount === 0) {
        stopScrollWatch();
        invalidateLayout();
      }
      const track = tracks.get(op.pointerId);
      tracks.delete(op.pointerId);
      if (track?.origin && reason === 'cancel') {
        restoreItem(track.origin);
      }
    });
  });
  const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
    runStrategyHook('onOver', { op, targetId }, () => {
      if (
        !live ||
        targetId !== undefined ||
        keyboardPointers.has(op.pointerId)
      ) {
        return;
      }
      const track = tracks.get(op.pointerId);
      if (track?.origin) {
        restoreItem(track.origin);
      }
    });
  });

  // Optional keyboard strategy: created draggables attach to it so the
  // sensor can resolve their navigation; keyboardPointers suppresses
  // pointer placement for keyboard-driven drags.
  const keyboardStrategy = common.keyboard;
  const keyboardNavigation = keyboardStrategy?.createNavigation({
    axis,
    readLists,
    emitLists: commitLists,
    locate: (itemId) => locate(itemId, readLists()),
    hasListDroppable: (listId) => listDroppables.has(listId),
    listRect: (listId) => {
      const droppable = listDroppables.get(listId);
      const el = droppable ? elementOf(droppable) : undefined;
      return el && platform.isAttached(el) ? layoutRectOf(el) : undefined;
    },
    draggedRect: (itemId) => {
      const draggable = peekDraggable(itemId);
      const el = draggable ? elementOf(draggable) : undefined;
      return el && platform.isAttached(el) ? layoutRectOf(el) : undefined;
    },
    movePointer: (pointerId, point) => {
      moveDrag(dnd, pointerId, point);
    },
    claimPointer: (pointerId) => {
      keyboardPointers.add(pointerId);
    },
    releasePointer: (pointerId) => {
      keyboardPointers.delete(pointerId);
    },
  });

  return {
    item(item, options) {
      const itemId = item.id;
      const locked = options?.locked;
      const disabled = options?.disabled;
      const draggable = createDraggable(dnd, {
        id: itemId,
        // Resolve the live item by id so replaced objects stay fresh; a
        // removed item throws rather than serving a stale captured object.
        data: () => {
          const current = lookupItem(itemId);
          if (current === undefined) {
            throw new Error(
              `${PACKAGE_NAME}: sortable item "${itemId}" is no longer in the lists`
            );
          }
          return current;
        },
        disabled:
          locked || disabled
            ? () => (disabled?.() ?? false) || (locked?.() ?? false)
            : undefined,
      });
      if (keyboardStrategy && keyboardNavigation) {
        keyboardStrategy.attach(draggable, keyboardNavigation);
      }
      const droppableId = `sortable-item:${itemId}`;
      assertDroppableIdFree(droppableId);
      const normalDetect = makeDetect(() => elementOf(droppable));
      const target: SortableStrategyTarget<Item, Plat> = {
        itemId,
        droppableId,
        exists: () => locate(itemId, readLists()) !== undefined,
        normalDetect,
        place: (op, draggedId, point) =>
          placeFromHover(draggedId, itemId, op, point),
      };
      const detect = runDetect(target, normalDetect);
      const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
        id: droppableId,
        disabled,
        detect,
        // onMove only: moveDrag also fires onMove after onEnter, and placing
        // twice in one synchronous stack would read misaligned DOM/state.
        onMove: ({ draggable: dragged, op }) => {
          runStrategyHook('onMove', { op, draggable: dragged, target }, () => {
            if (live) {
              target.place(op, dragged.id);
            }
          });
        },
        onDrop: ({ draggable: dragged, op }) => {
          runStrategyHook('onDrop', { op, draggable: dragged, target }, () => {
            target.place(op, dragged.id);
          });
        },
      });
      return { draggable, droppable };
    },
    list(listId) {
      const droppableId = `sortable-list:${listId}`;
      assertDroppableIdFree(droppableId);
      const normalDetect = makeDetect(() => elementOf(droppable));
      const target: SortableStrategyTarget<Item, Plat> = {
        droppableId,
        exists: () => readLists()[listId] !== undefined,
        normalDetect,
        place: (op, draggedId, point) => place(draggedId, listId, op, point),
      };
      const detect = runDetect(target, normalDetect);
      const droppable: Droppable<Item, Item, Plat> = createDroppable(dnd, {
        id: droppableId,
        priority: 1,
        detect,
        onMove: ({ draggable: dragged, op }) => {
          runStrategyHook('onMove', { op, draggable: dragged, target }, () => {
            if (live) {
              target.place(op, dragged.id);
            }
          });
        },
        onDrop: ({ draggable: dragged, op }) => {
          runStrategyHook('onDrop', { op, draggable: dragged, target }, () => {
            target.place(op, dragged.id);
          });
        },
      });
      listDroppables.set(listId, droppable);
      return droppable;
    },
    [Symbol.dispose]() {
      offDraggable();
      offDroppable();
      offHandles();
      offLayoutChange();
      offStart();
      offFinish();
      offOver();
      stopScrollWatch();
      invalidateLayout();
    },
  };
}

const FALLBACK_SCORE = Number.MAX_SAFE_INTEGER;

function hasRealTarget<
  Item extends Identified<string>,
  Plat extends AnyPlatform,
>(
  host: SortableStrategyHost<Item, Plat>,
  op: DragOperation<Item, Plat>
): boolean {
  return host.probeRealTargets(() => collisions(host.dnd, op).length > 0);
}

function operationAt<Item extends Identified<string>, Plat extends AnyPlatform>(
  host: SortableStrategyHost<Item, Plat>,
  point: Point
): DragOperation<Item, Plat> | undefined {
  for (const op of operations(host.dnd).values()) {
    if (currentPointOf(op) === point) {
      return op;
    }
  }
  return undefined;
}

/**
 * Sticky-target strategy: keeps the last resolved sortable target active
 * after the pointer leaves every target. Only that target's current
 * descriptor may return the fallback, so replaced, removed or disabled
 * targets clear, and real hits or `removeOnDropOut()` still win.
 */
export function stickyTargets(): StickyStrategy {
  return <Item extends Identified<string>, Plat extends AnyPlatform>(
    host: SortableStrategyHost<Item, Plat>
  ): SortableStrategyRuntime<Item, Plat> => {
    type Target = SortableStrategyTarget<Item, Plat>;
    const tracks = new Map<PointerId, { target: Target; hitPoint: Point }>();

    function isNormalHit(
      op: DragOperation<Item, Plat>,
      target: Target
    ): boolean {
      return (
        target.normalDetect({
          point: currentPointOf(op),
          shape: shapeOf(op),
        }) !== null
      );
    }

    return {
      detect(input, target) {
        const op = operationAt(host, input.point);
        if (!op || host.isKeyboardPointer(op.pointerId)) {
          return;
        }
        const track = tracks.get(op.pointerId);
        if (
          !host.hasOrigin(op.pointerId) ||
          track?.target !== target ||
          !target.exists() ||
          hasRealTarget(host, op)
        ) {
          return;
        }
        return FALLBACK_SCORE;
      },
      onMove({ op, target }) {
        // A sticky fallback keeps the last real placement; skip placement
        // while the pointer is outside this target's normal hit area.
        if (!host.isKeyboardPointer(op.pointerId)) {
          if (!isNormalHit(op, target)) {
            return false;
          }
          const point = currentPointOf(op);
          tracks.set(op.pointerId, {
            target,
            hitPoint: { x: point.x, y: point.y },
          });
        }
      },
      onDrop({ op, draggable, target }) {
        if (!host.isKeyboardPointer(op.pointerId) && !isNormalHit(op, target)) {
          if (!host.live) {
            const last = tracks.get(op.pointerId)?.hitPoint;
            if (last) {
              target.place(op, draggable.id, last);
            }
          }
          return false;
        }
      },
      onStart({ op }) {
        tracks.delete(op.pointerId);
      },
      onOver({ op, targetId }) {
        const track = tracks.get(op.pointerId);
        if (track && track.target.droppableId !== targetId) {
          tracks.delete(op.pointerId);
        }
      },
      onFinish({ op }) {
        tracks.delete(op.pointerId);
      },
    };
  };
}

/**
 * Drop-out removal strategy: the source item's droppable doubles as a
 * fallback target outside every list's measured bounds, so releasing out
 * there removes the item instead of cancelling. Real targets win; keyboard
 * drags never use the fallback. Takes precedence over `stickyTargets()`.
 */
export function removeOnDropOut(): DropOutStrategy {
  return <Item extends Identified<string>, Plat extends AnyPlatform>(
    host: SortableStrategyHost<Item, Plat>
  ): SortableStrategyRuntime<Item, Plat> => {
    function listBounds(
      listId: string,
      items: readonly Item[]
    ): Rect | undefined {
      const listDroppable = host.listDroppable(listId);
      const listEl = listDroppable ? elementOf(listDroppable) : undefined;
      if (listEl && host.isAttached(listEl)) {
        const rect = host.layoutRectOf(listEl);
        if (rect.right > rect.left && rect.bottom > rect.top) {
          return rect;
        }
      }
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const item of items) {
        const draggable = host.peekDraggable(item.id);
        const el = draggable ? elementOf(draggable) : undefined;
        if (!el || !host.isAttached(el)) {
          continue;
        }
        const rect = host.layoutRectOf(el);
        if (rect.right <= rect.left || rect.bottom <= rect.top) {
          continue;
        }
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      }
      return left === Infinity
        ? undefined
        : {
            left,
            top,
            width: right - left,
            height: bottom - top,
            right,
            bottom,
          };
    }

    function isWithinListBounds(op: DragOperation<Item, Plat>): boolean {
      const position = positionOf(op);
      const shape = shapeOf(op);
      const dx = position.current.x - position.initial.x;
      const dy = position.current.y - position.initial.y;
      const left = shape.left + dx;
      const right = left + shape.width;
      const top = shape.top + dy;
      const bottom = top + shape.height;
      const lists = host.readLists();
      for (const listId in lists) {
        const items = lists[listId];
        if (!items) {
          continue;
        }
        const bounds = listBounds(listId, items);
        if (
          bounds &&
          left < bounds.right &&
          right > bounds.left &&
          top < bounds.bottom &&
          bottom > bounds.top
        ) {
          return true;
        }
      }
      return false;
    }

    function isDropOut(op: DragOperation<Item, Plat>): boolean {
      return !host.isKeyboardPointer(op.pointerId) && !isWithinListBounds(op);
    }

    function removeDraggedItem(itemId: string): void {
      const lists = host.readLists();
      for (const listId in lists) {
        const items = lists[listId];
        if (!items) {
          continue;
        }
        const next = removeItem(items, itemId);
        if (next === items) {
          continue;
        }
        host.commitLists({ ...lists, [listId]: next });
        return;
      }
    }

    return {
      detect(input, target) {
        const op = operationAt(host, input.point);
        if (!op || !isDropOut(op)) {
          return;
        }
        if (target.itemId === op.sourceId && !hasRealTarget(host, op)) {
          return FALLBACK_SCORE;
        }
        // Suppress later fallback strategies while drop-out is active.
        return null;
      },
      onMove({ op }) {
        if (isDropOut(op)) {
          return false;
        }
      },
      onDrop({ op, draggable }) {
        if (isDropOut(op)) {
          removeDraggedItem(draggable.id);
          return false;
        }
      },
      onOver({ op, targetId }) {
        if (targetId === `sortable-item:${op.sourceId}` && isDropOut(op)) {
          return false;
        }
      },
    };
  };
}

function centerOf(rect: Rect): { x: number; y: number } {
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function insertAt<T>(items: readonly T[], item: T, index: number): T[] {
  const next = [...items];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

function sortableKeyboard<Item extends Identified<string>>(
  host: SortableKeyboardHost<Item>,
  options: SortableKeyboardOptions
): KeyboardNavigation {
  const disabled = options.disabled;
  let nextDragToken = 0;
  let activeDragToken = 0;

  function orderedListIds(): string[] {
    const ids = Object.keys(host.readLists());
    const axis = host.axis;
    const measured: { id: string; index: number; position: number }[] = [];
    const unmeasured: string[] = [];
    for (let index = 0; index < ids.length; index++) {
      const listId = ids[index];
      const rect = host.listRect(listId);
      if (rect === undefined) {
        // Unmounted/unmeasured lists have no spatial position: keep them
        // deterministic in declaration order after the measured lists.
        unmeasured.push(listId);
      } else {
        measured.push({
          id: listId,
          index,
          position: axis === 'y' ? rect.left : rect.top,
        });
      }
    }
    measured.sort((a, b) => a.position - b.position || a.index - b.index);
    let write = 0;
    for (const entry of measured) {
      ids[write++] = entry.id;
    }
    for (const id of unmeasured) {
      ids[write++] = id;
    }
    return ids;
  }

  function syncKeyboardTarget(
    pointerId: PointerId,
    listId: string,
    draggedId: string,
    token: number
  ): void {
    // Consumer updates render asynchronously: measure after the current task
    // so the dragged element sits at its new slot, keeping target resolution
    // and pointer-following plugins (e.g. ghost) aligned. Fall back to the
    // list center when the item is not laid out inside that list.
    queueMicrotask(() => {
      if (activeDragToken !== token) {
        return;
      }
      const dragged = host.draggedRect(draggedId);
      const list = host.listRect(listId);
      const center = dragged && centerOf(dragged);
      const draggedInList =
        center !== undefined &&
        list !== undefined &&
        center.x >= list.left &&
        center.x <= list.right &&
        center.y >= list.top &&
        center.y <= list.bottom;
      const rect = draggedInList ? dragged : (list ?? dragged);
      if (rect) {
        host.movePointer(pointerId, centerOf(rect));
      }
    });
  }

  function moveKeyboardItem(
    pointerId: PointerId,
    draggedId: string,
    targetListId: string,
    targetIndex: number,
    token: number
  ): boolean {
    const lists = host.readLists();
    const located = host.locate(draggedId);
    if (!located) {
      return false;
    }
    const { listId: sourceListId, item: draggedItem } = located;
    const targetItems = lists[targetListId];
    const sourceItems = lists[sourceListId];
    if (!targetItems || !sourceItems) {
      return false;
    }
    if (sourceListId === targetListId) {
      const index = Math.max(
        0,
        Math.min(targetIndex, Math.max(0, targetItems.length - 1))
      );
      if (index === located.index) {
        return false;
      }
      const remaining = removeItem(sourceItems, draggedId);
      host.emitLists({
        ...lists,
        [targetListId]: insertAt(remaining, draggedItem, index),
      });
    } else {
      const index = Math.max(0, Math.min(targetIndex, targetItems.length));
      host.emitLists({
        ...lists,
        [sourceListId]: removeItem(sourceItems, draggedId),
        [targetListId]: insertAt(targetItems, draggedItem, index),
      });
    }
    syncKeyboardTarget(pointerId, targetListId, draggedId, token);
    return true;
  }

  return {
    isDisabled: (draggable) => {
      if (!disabled) {
        return false;
      }
      const located = host.locate(draggable.id);
      return located ? disabled(located.listId) : true;
    },
    rovingGroup: (draggable) => {
      const located = host.locate(draggable.id);
      if (!located) {
        return undefined;
      }
      const items = host.readLists()[located.listId];
      if (!items) {
        return undefined;
      }
      return {
        key: located.listId,
        ids: items.map((item) => item.id),
      };
    },
    start: (op) => {
      const located = host.locate(op.sourceId);
      if (!located) {
        return undefined;
      }
      host.claimPointer(op.pointerId);
      const token = ++nextDragToken;
      activeDragToken = token;
      let finished = false;
      const finish = () => {
        if (finished) {
          return;
        }
        finished = true;
        if (activeDragToken === token) {
          activeDragToken = 0;
        }
        host.releasePointer(op.pointerId);
      };
      const handle: KeyboardNavigationHandle = {
        onKeyDown: (gesture) => {
          const lists = host.readLists();
          const current = host.locate(op.sourceId);
          if (!current) {
            return false;
          }
          const key = gesture.key;
          const items = lists[current.listId]!;
          const axis = host.axis;
          const withinPrev = axis === 'y' ? 'ArrowUp' : 'ArrowLeft';
          const withinNext = axis === 'y' ? 'ArrowDown' : 'ArrowRight';
          const crossPrev = axis === 'y' ? 'ArrowLeft' : 'ArrowUp';
          const crossNext = axis === 'y' ? 'ArrowRight' : 'ArrowDown';
          if (key === withinPrev) {
            moveKeyboardItem(
              op.pointerId,
              op.sourceId,
              current.listId,
              current.index - 1,
              token
            );
            return true;
          }
          if (key === withinNext) {
            moveKeyboardItem(
              op.pointerId,
              op.sourceId,
              current.listId,
              current.index + 1,
              token
            );
            return true;
          }
          if (key === 'Home') {
            moveKeyboardItem(
              op.pointerId,
              op.sourceId,
              current.listId,
              0,
              token
            );
            return true;
          }
          if (key === 'End') {
            moveKeyboardItem(
              op.pointerId,
              op.sourceId,
              current.listId,
              items.length - 1,
              token
            );
            return true;
          }
          if (key === crossPrev || key === crossNext) {
            const listIds = orderedListIds();
            const targetListId =
              listIds[
                listIds.indexOf(current.listId) + (key === crossNext ? 1 : -1)
              ];
            if (targetListId !== undefined) {
              const targetLength = lists[targetListId].length;
              moveKeyboardItem(
                op.pointerId,
                op.sourceId,
                targetListId,
                Math.min(current.index, targetLength),
                token
              );
            }
            return true;
          }
          return false;
        },
        describe: (): KeyboardPosition | undefined => {
          const current = host.locate(op.sourceId);
          if (!current) {
            return undefined;
          }
          const items = host.readLists()[current.listId]!;
          const position: KeyboardPosition = {
            position: current.index + 1,
            count: items.length,
          };
          if (host.hasListDroppable(current.listId)) {
            position.targetId = `sortable-list:${current.listId}`;
          }
          if (current.listId !== '') {
            position.targetLabel = current.listId;
          }
          return position;
        },
        onFinish: finish,
      };
      return handle;
    },
  };
}

/**
 * Item-index keyboard navigation strategy for sortable lists (tree-shakeable:
 * no top-level side effects). Create one instance and pass it to both
 * `keyboardSensor({ navigation })` and the sortable's `keyboard` option;
 * add `roving: rovingFocus()` to the sensor for roving tabindex groups:
 *
 * ```ts
 * const keyboard = createSortableKeyboard();
 * const dnd = createDnd({
 *   platform,
 *   plugins: [
 *     keyboardSensor({ navigation: keyboard, roving: rovingFocus() }),
 *   ],
 * });
 * const sortable = createSortableList(dnd, {
 *   items,
 *   onItemsChange,
 *   keyboard,
 * });
 * ```
 */
export function createSortableKeyboard(
  options: SortableKeyboardOptions = {}
): SortableKeyboard {
  const navigations = new WeakMap<object, KeyboardNavigation>();
  return {
    createNavigation<Item extends Identified<string>>(
      host: SortableKeyboardHost<Item>
    ): KeyboardNavigation {
      return sortableKeyboard(host, options);
    },
    attach(draggable, navigation) {
      navigations.set(draggable, navigation);
    },
    navigationOf(draggable) {
      return navigations.get(draggable);
    },
  };
}
