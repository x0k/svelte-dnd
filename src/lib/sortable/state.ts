import type { PointerId } from '../core/index.js';
import type { Identified } from '../helpers/list.js';
import { createSortableScope, SINGLE_LIST } from './ids.js';
import type {
  SortableItems,
  SortableKeyResolver,
  SortableListsMap,
} from './lists.js';

/** A location in one sortable list. */
export interface SortablePosition<ListId extends string> {
  listId: ListId;
  index: number;
}

/** Input that produced a sortable event. */
export type SortableOperation = 'pointer' | 'keyboard';

/** Lifecycle phase of a sortable interaction. */
export type SortablePhase = 'start' | 'over' | 'drop' | 'cancel';

/** The dragged payload when it belongs to one of the configured lists. */
export interface SortableListSource<Item, ListId extends string> {
  kind: 'list';
  /** Stable string key of the dragged item within the sortable. */
  key: string;
  /** Live dragged payload. */
  item: Item;
  /** Current location; updated as live behavior mutates the lists. */
  position: SortablePosition<ListId>;
  /** Location at drag start. */
  origin: SortablePosition<ListId>;
}

/** The dragged payload when it comes from outside the configured lists. */
export interface SortableForeignSource<Item> {
  kind: 'foreign';
  item: Item;
}

/** Where the dragged payload came from. */
export type SortableSource<Item, ListId extends string> =
  | SortableListSource<Item, ListId>
  | SortableForeignSource<Item>;

/** Which half of a hovered item a pointer is over. */
export type SortableEdge = 'before' | 'after';

/**
 * A destination resolved by the sortable preset's geometry. `index` is
 * already the insertion index after removing the dragged item from its
 * source list, so a move can apply it without edge or slot correction.
 */
export interface SortableTarget<Item, ListId extends string> {
  listId: ListId;
  /** Insertion index after removing the dragged item (if it is in a list). */
  index: number;
  /**
   * The targeted item. Pointer item hits and keyboard steps to a list slot
   * carry the item at or before that slot (clamped to the last item when a
   * keyboard step appends); omitted for pointer list/gap hits, keyboard
   * targets in an empty list, and keyboard drops.
   */
  item?: Item;
  /**
   * Stable string key of the targeted item. Present alongside `item` for
   * item targets; omitted for list, gap, and keyboard targets without an
   * item.
   */
  key?: string;
  /**
   * Which half of the hovered item a pointer hit. Present for pointer item
   * hits alongside `item`; omitted for list, gap, and keyboard targets.
   */
  edge?: SortableEdge;
}

/**
 * Raw sortable interaction event emitted by the preset before any behavior
 * runs. `target` is omitted on `start` and `cancel`, on `over` when no
 * target is hit, on keyboard `drop`, and on pointer drop-out removals.
 */
export interface SortableEvent<Item, ListId extends string> {
  /** Correlates `start`/`over`/`drop`/`cancel` events of one drag. */
  dragId: PointerId;
  phase: SortablePhase;
  operation: SortableOperation;
  source: SortableSource<Item, ListId>;
  target?: SortableTarget<Item, ListId>;
}

/**
 * A single reorder operation produced by the `moveBehavior()` recipe.
 * `from` is omitted when inserting an item from outside the configured
 * lists; `to` is omitted when removing the item (drop-out). The target index
 * is the item's index after it has been removed from its source list.
 */
export interface SortableMove<Item, ListId extends string> {
  item: Item;
  /** Source position, omitted when inserting an item from outside the lists. */
  from?: SortablePosition<ListId>;
  /** Target position, omitted when removing the item. */
  to?: SortablePosition<ListId>;
}

/**
 * A single swap operation produced by the `swapBehavior()` recipe. `item`
 * currently sits at `from` and `target` sits at `to`; swapping them places
 * `item` at `to` and `target` at `from`. The operation may span two lists.
 */
export interface SortableSwap<Item, ListId extends string> {
  /** The dragged item. */
  item: Item;
  /** The dragged item's current position. */
  from: SortablePosition<ListId>;
  /** The item it swaps places with. */
  target: Item;
  /** The target item's current position. */
  to: SortablePosition<ListId>;
}

/** Runtime information available to every sortable behavior. */
export interface SortableBehaviorContext<Item, ListId extends string> {
  /** Reads the live list state, e.g. to resolve or restore previews. */
  readLists(): SortableListsMap<Item, ListId>;
  /** Resolves the stable string key of `item` at `index` in `listId`. */
  keyOf(item: Item, index: number, listId: ListId): string;
}

/**
 * A sortable behavior consumes the raw event stream. Pass a custom function
 * or the result of `moveBehavior()` / `swapBehavior()` as `onEvent` in
 * `sortableConfig()`.
 */
export type SortableBehavior<Item, ListId extends string> = (
  event: SortableEvent<Item, ListId>,
  context: SortableBehaviorContext<Item, ListId>
) => void;

type SortableKeyOptions<Item, ListId extends string> = [Item] extends [
  Identified<string>,
]
  ? {
      /** Items with string `id`s always use `item.id` as their key. */
      key?: never;
    }
  : {
      /**
       * Stable string key resolver. Required when items do not carry a string
       * `id`.
       */
      key: SortableKeyResolver<Item, ListId>;
    };

export type SortableSingleOptions<Item> = SortableKeyOptions<Item, ''> & {
  /**
   * Single-list mode: the current items, read on every behavior event.
   * Accepts arrays or any collection exposing `length` and `at(index)`.
   */
  items: () => SortableItems<Item>;
  /** Raw event handler or a behavior recipe built on top of raw events. */
  onEvent?: SortableBehavior<Item, ''>;
};

/** The item type carried by a lists map (see `SortableMultiOptions`). */
export type ItemOfLists<Lists extends SortableListsMap<unknown, string>> =
  Lists extends SortableListsMap<infer Item, string> ? Item : never;

/** The list id type carried by a lists map (see `SortableMultiOptions`). */
export type ListIdOfLists<Lists extends SortableListsMap<unknown, string>> =
  Lists extends {
    keys(): Iterable<infer ListId extends string>;
  }
    ? ListId
    : string;

export type SortableMultiOptions<
  Lists extends SortableListsMap<unknown, string>,
> = SortableKeyOptions<ItemOfLists<Lists>, ListIdOfLists<Lists>> & {
  /**
   * Multi-list mode: map-like list state (`get()` and `keys()`), read on every
   * behavior event. Use `asListsMap()` to adapt record-shaped state.
   */
  lists: () => Lists;
  /** Raw event handler or a behavior recipe built on top of raw events. */
  onEvent?: SortableBehavior<ItemOfLists<Lists>, ListIdOfLists<Lists>>;
};

export interface SortableCommonOptions<Data> {
  /** Scroll axis of the lists. @default 'y' */
  axis?: 'x' | 'y';
  /**
   * Restricts which drag sources may target this sortable's items and lists.
   * Receives the source's live payload; return `true` to accept it. Defaults
   * to accepting every draggable. Use a type guard to let several sortable
   * configurations share one context without targeting each other.
   */
  accepts?: (data: Data) => boolean;
}

export interface SortableKeyboardOptions<ListId extends string> {
  /**
   * Disable keyboard pickup for selected lists. Receives the list id
   * (`''` in single-list mode); disabled lists can still receive drops.
   */
  disabled?: (listId: ListId) => boolean;
}

export type SortableConfigOptions<
  ListId extends string,
  Data,
> = SortableCommonOptions<Data> & SortableKeyboardOptions<ListId>;

type IdentifiedItem = Identified<string>;

export type SortableRecipeOptions =
  | SortableSingleOptions<IdentifiedItem>
  | SortableMultiOptions<SortableListsMap<IdentifiedItem, string>>;

/** Type-only brand erased at runtime. */
declare const SORTABLE_CONFIG_BRAND: unique symbol;
/** Type-only carrier for a multi-list config's list id type. */
declare const SORTABLE_LIST_ID_BRAND: unique symbol;

/**
 * Shared configuration created by `sortableConfig()`. Pass the same config
 * to the sortable preset and every opt-in sortable recipe so list state and
 * shared options (such as `axis`) have a single source of truth.
 */
export interface SortableConfigBase<Item, Data> {
  /**
   * @internal Brands configs created by `sortableConfig()` and preserves the
   * inferred item type (invariant).
   */
  readonly [SORTABLE_CONFIG_BRAND]: (item: Item) => Item;
  /** Which factory mode created this config. */
  readonly kind: 'single' | 'multi';
  /** Current list layout axis, read reactively. */
  readonly axis: 'x' | 'y';
  /** Whether the source payload is accepted as a drop target. */
  readonly accepts: (data: Data) => boolean;
}

export interface SortableSingleConfig<
  Item,
  Data = unknown,
> extends SortableConfigBase<Item, Data> {
  readonly kind: 'single';
}

export interface SortableMultiConfig<
  Item,
  ListId extends string,
  Data = unknown,
> extends SortableConfigBase<Item, Data> {
  readonly kind: 'multi';
  /** @internal Preserves the inferred list id type. */
  readonly [SORTABLE_LIST_ID_BRAND]?: ListId;
}

// Recipes accept configs for any item and payload type.
export type SortableConfig =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | SortableSingleConfig<any, any>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | SortableMultiConfig<any, string, any>;

export interface SortableConfigState {
  /** Unique namespace for this config's list and gap droppables. */
  readonly scope: string;
  readLists(): SortableListsMap<unknown, string>;
  keyOf: SortableKeyResolver<unknown, string>;
  /** Emits a raw event to the configured behavior. */
  emit(event: SortableEvent<unknown, string>): void;
  isDisabledForList(listId: string): boolean;
  /** Whether an explicit `accepts` predicate is configured. */
  hasAccepts(): boolean;
}

type SortableConfigRuntime = Omit<
  SortableConfigBase<unknown, unknown>,
  typeof SORTABLE_CONFIG_BRAND
> &
  SortableConfigState;

type ErasedBehavior = SortableBehavior<unknown, string>;
type ErasedSortableBaseOptions = SortableCommonOptions<unknown> &
  SortableKeyboardOptions<never> & { onEvent?: ErasedBehavior; key?: unknown };
type ErasedSortableRecipeOptions =
  | (ErasedSortableBaseOptions & {
      items: () => SortableItems<unknown>;
    })
  | (ErasedSortableBaseOptions & {
      lists: () => SortableListsMap<unknown, string>;
    });

const acceptAll = () => true;

/**
 * Creates the shared list configuration for a sortable preset and its
 * recipes. Single-list configs pass `items`; multi-list configs pass `lists`.
 * Pass a raw `onEvent` behavior, or a recipe built on raw events such as
 * `moveBehavior()` or `swapBehavior()`. `axis` applies to pointer placement
 * and keyboard navigation; `disabled` disables keyboard pickup per list.
 */
export function sortableConfig<Item, Data>(
  options: SortableSingleOptions<Item> & SortableConfigOptions<'', Data>
): SortableSingleConfig<Item, Data>;
export function sortableConfig<Item, ListId extends string, Data>(
  options: SortableMultiOptions<SortableListsMap<Item, ListId>> &
    SortableConfigOptions<ListId, Data>
): SortableMultiConfig<Item, ListId, Data>;
export function sortableConfig(options: unknown): SortableConfig {
  const opts = options as ErasedSortableRecipeOptions;
  const onEvent = opts.onEvent;
  const disabled = opts.disabled as ((listId: string) => boolean) | undefined;
  const explicitKey = opts.key as
    | SortableKeyResolver<unknown, string>
    | undefined;
  const singleLists: SortableListsMap<unknown, ''> | undefined =
    'items' in opts
      ? {
          get: (listId) => (listId === SINGLE_LIST ? opts.items() : undefined),
          keys: () => [SINGLE_LIST],
        }
      : undefined;
  const readLists: () => SortableListsMap<unknown, string> = singleLists
    ? () => singleLists
    : () =>
        (
          opts as Extract<ErasedSortableRecipeOptions, { lists: unknown }>
        ).lists();
  const keyOf: SortableKeyResolver<unknown, string> =
    explicitKey ?? ((item) => (item as Identified<string>).id);
  const context: SortableBehaviorContext<unknown, string> = {
    readLists: () => readLists(),
    keyOf,
  };
  const emit = (event: SortableEvent<unknown, string>): void => {
    onEvent?.(event, context);
  };
  const config: SortableConfigRuntime = {
    kind: singleLists ? 'single' : 'multi',
    scope: createSortableScope(),
    get axis() {
      return opts.axis ?? 'y';
    },
    accepts: (data) => (opts.accepts ?? acceptAll)(data),
    hasAccepts: () => opts.accepts !== undefined,
    readLists,
    keyOf,
    emit,
    isDisabledForList: (listId) => disabled?.(listId) ?? false,
  };
  // The brand is type-only; the runtime config carries the full state.
  return config as unknown as SortableConfig;
}

/** Internal state accessor for recipes and the sortable preset. */
export function sortableConfigState(
  config: SortableConfig
): SortableConfigState {
  return config as SortableConfig & SortableConfigState;
}
