import type { Identified } from '../helpers/list.js';
import { SINGLE_LIST } from './ids.js';
import type { SortableListsMap } from './lists.js';

/** A location in one sortable list. */
export interface SortablePosition<ListId extends string> {
  listId: ListId;
  index: number;
}

/**
 * A single reorder operation reported by a sortable recipe. `from` is
 * omitted when the item is inserted from outside the configured lists (for
 * example a foreign drag payload dropped onto them); `to` is omitted when
 * the item is removed (for example by a drop-out recipe). The target index
 * is the item's index after it has been removed from its source list.
 */
export interface SortableMove<Item, ListId extends string> {
  item: Item;
  /** Source position, omitted when inserting an item from outside the lists. */
  from?: SortablePosition<ListId>;
  /** Target position, omitted when removing the item. */
  to?: SortablePosition<ListId>;
}

export interface SortableSingleOptions<Item> {
  /** Single-list mode: the current items, read on every move. */
  items: () => readonly Item[];
  /**
   * Called with each individual move on every (live) reorder or foreign drop.
   * Apply it to your model or replace the list yourself. The target index is
   * the item's index after it has been removed from its source list. `from`
   * is omitted when inserting an item from outside the configured lists.
   */
  onMove: (move: SortableMove<Item, ''>) => void;
}

/** The item type carried by a lists map (see `SortableMultiOptions`). */
export type ItemOfLists<
  Lists extends SortableListsMap<Identified<string>, string>,
> = Lists extends SortableListsMap<infer Item, string> ? Item : never;

/** The list id type carried by a lists map (see `SortableMultiOptions`). */
export type ListIdOfLists<
  Lists extends SortableListsMap<Identified<string>, string>,
> = Lists extends {
  keys(): Iterable<infer ListId extends string>;
}
  ? ListId
  : string;

export interface SortableMultiOptions<
  Lists extends SortableListsMap<Identified<string>, string>,
> {
  /**
   * Multi-list mode: map-like list state (`get()` and `keys()`), read on every
   * move. Use `asListsMap()` to adapt record-shaped state.
   */
  lists: () => Lists;
  /**
   * Called with each individual move on every (live) reorder or foreign drop.
   * Apply it to your model or replace the lists yourself. The target index
   * is the item's index after it has been removed from its source list.
   * `from` is omitted when inserting an item from outside the configured
   * lists.
   */
  onMove: (
    move: SortableMove<ItemOfLists<Lists>, ListIdOfLists<Lists>>
  ) => void;
}

export interface SortableCommonOptions {
  /** Scroll axis of the lists. @default 'y' */
  axis?: 'x' | 'y';
  /**
   * Reorder live while dragging (default) or only at drop. Live, the
   * preview reverts the dragged item to its origin when a pointer move
   * leaves every droppable; scroll or layout changes under a stationary
   * pointer keep the preview until the pointer moves or another target is
   * hit. A cancel restores only the canceled drag's item, preserving other
   * concurrent reorders. @default true
   */
  live?: boolean;
  /**
   * Restricts which drag sources may target this sortable's items and lists.
   * Receives the source's live payload; return `true` to accept it. Defaults
   * to accepting every draggable. Use a type guard to let several sortable
   * configurations share one context without targeting each other.
   */
  accepts?: (data: unknown) => boolean;
}

export interface SortableKeyboardOptions<ListId extends string> {
  /**
   * Disable keyboard pickup for selected lists. Receives the list id
   * (`''` in single-list mode); disabled lists can still receive drops.
   */
  disabled?: (listId: ListId) => boolean;
}

export type SortableConfigOptions<ListId extends string> =
  SortableCommonOptions & SortableKeyboardOptions<ListId>;

export type SortableRecipeOptions =
  | SortableSingleOptions<Identified<string>>
  | SortableMultiOptions<SortableListsMap<Identified<string>, string>>;

/** Type-only brand erased at runtime. */
declare const SORTABLE_CONFIG_BRAND: unique symbol;
/** Type-only carrier for a multi-list config's list id type. */
declare const SORTABLE_LIST_ID_BRAND: unique symbol;

/**
 * Shared configuration created by `sortableConfig()`. Pass the same config
 * to the sortable preset and every opt-in sortable recipe so list state and
 * shared options (such as `axis`) have a single source of truth.
 */
export interface SortableConfigBase {
  /** @internal Brands configs created by `sortableConfig()`. */
  readonly [SORTABLE_CONFIG_BRAND]: true;
  /** Which factory mode created this config. */
  readonly kind: 'single' | 'multi';
  /** Current list layout axis, read reactively. */
  readonly axis: 'x' | 'y';
  /** Whether pointer reorders are live, read reactively. */
  readonly live: boolean;
  /** Whether the source payload is accepted as a drop target. */
  accepts(data: unknown): boolean;
}

export interface SortableSingleConfig extends SortableConfigBase {
  readonly kind: 'single';
}

export interface SortableMultiConfig<
  ListId extends string,
> extends SortableConfigBase {
  readonly kind: 'multi';
  /** @internal Preserves the inferred list id type. */
  readonly [SORTABLE_LIST_ID_BRAND]?: ListId;
}

export type SortableConfig = SortableSingleConfig | SortableMultiConfig<string>;

export interface SortableConfigState {
  readLists(): SortableListsMap<Identified<string>, string>;
  writeMove(move: SortableMove<Identified<string>, string>): void;
  isDisabledForList(listId: string): boolean;
  /** Whether an explicit `accepts` predicate is configured. */
  hasAccepts(): boolean;
}

type SortableSingleConfigRuntime = Omit<
  SortableSingleConfig,
  typeof SORTABLE_CONFIG_BRAND
> &
  SortableConfigState;
type SortableMultiConfigRuntime = Omit<
  SortableMultiConfig<string>,
  typeof SORTABLE_CONFIG_BRAND
> &
  SortableConfigState;

/** Type-only brand cast, mirroring the opaque-record accessors in core. */
function asSortableConfig<Config extends SortableConfig>(
  config: Omit<Config, typeof SORTABLE_CONFIG_BRAND> & SortableConfigState
): Config {
  return config as unknown as Config;
}

type ErasedSortableBaseOptions = SortableCommonOptions &
  SortableKeyboardOptions<never> & {
    onMove: (move: SortableMove<never, never>) => void;
  };
type ErasedSortableRecipeOptions =
  | (ErasedSortableBaseOptions & {
      items: () => readonly Identified<string>[];
    })
  | (ErasedSortableBaseOptions & {
      lists: () => SortableListsMap<Identified<string>, string>;
    });

const acceptAll = () => true;

/**
 * Creates the shared list configuration for a sortable preset and its
 * recipes. Single-list configs pass `items`; multi-list configs pass
 * `lists`. Both receive each reorder through `onMove`. `axis` applies to
 * pointer placement and keyboard navigation; `live` affects pointer drags
 * and `disabled` disables keyboard pickup per list.
 */
export function sortableConfig<Item extends Identified<string>>(
  options: SortableSingleOptions<Item> & SortableConfigOptions<''>
): SortableSingleConfig;
export function sortableConfig<
  Lists extends SortableListsMap<Identified<string>, string>,
>(
  options: SortableMultiOptions<Lists> &
    SortableConfigOptions<ListIdOfLists<Lists>>
): SortableMultiConfig<ListIdOfLists<Lists>>;
export function sortableConfig(
  options: ErasedSortableRecipeOptions
): SortableConfig {
  const onMove = options.onMove as (
    move: SortableMove<Identified<string>, string>
  ) => void;
  const disabled = options.disabled as
    | ((listId: string) => boolean)
    | undefined;
  if ('items' in options) {
    const singleLists: SortableListsMap<Identified<string>, ''> = {
      get: (listId) => (listId === SINGLE_LIST ? options.items() : undefined),
      keys: () => [SINGLE_LIST],
    };
    const config: SortableSingleConfigRuntime = {
      kind: 'single',
      get axis() {
        return options.axis ?? 'y';
      },
      get live() {
        return options.live ?? true;
      },
      accepts: (data) => (options.accepts ?? acceptAll)(data),
      hasAccepts: () => options.accepts !== undefined,
      readLists: () => singleLists,
      writeMove: (move) => onMove(move),
      isDisabledForList: (listId) => disabled?.(listId) ?? false,
    };
    return asSortableConfig<SortableSingleConfig>(config);
  }
  const config: SortableMultiConfigRuntime = {
    kind: 'multi',
    get axis() {
      return options.axis ?? 'y';
    },
    get live() {
      return options.live ?? true;
    },
    accepts: (data) => (options.accepts ?? acceptAll)(data),
    hasAccepts: () => options.accepts !== undefined,
    readLists: () => options.lists(),
    writeMove: (move) => onMove(move),
    isDisabledForList: (listId) => disabled?.(listId) ?? false,
  };
  return asSortableConfig<SortableMultiConfig<string>>(config);
}

/** Internal state accessor for recipes and the sortable preset. */
export function sortableConfigState(
  config: SortableConfig
): SortableConfigState {
  return config as SortableConfig & SortableConfigState;
}
