import type { Identified } from '../helpers/list.js';
import { SINGLE_LIST } from './ids.js';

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

export interface SortableKeyboardOptions {
  /**
   * Disable keyboard pickup for selected lists. Receives the list id
   * (`''` in single-list mode); disabled lists can still receive drops.
   */
  disabled?: (listId: string) => boolean;
}

export type SortableConfigOptions = SortableCommonOptions &
  SortableKeyboardOptions;

export type SortableRecipeOptions =
  | SortableSingleOptions<Identified<string>>
  | SortableMultiOptions<SortableListsRecord>;

/** Type-only brand erased at runtime, matching `core/internals.ts`. */
declare const SORTABLE_CONFIG_BRAND: unique symbol;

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

export interface SortableMultiConfig extends SortableConfigBase {
  readonly kind: 'multi';
}

export type SortableConfig = SortableSingleConfig | SortableMultiConfig;

export interface SortableConfigState {
  readLists(): Record<string, readonly Identified<string>[]>;
  writeLists(lists: Record<string, readonly Identified<string>[]>): void;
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
  SortableMultiConfig,
  typeof SORTABLE_CONFIG_BRAND
> &
  SortableConfigState;

/** Type-only brand cast, mirroring the opaque-record accessors in core. */
function asSortableConfig<Config extends SortableConfig>(
  config: Omit<Config, typeof SORTABLE_CONFIG_BRAND> & SortableConfigState
): Config {
  return config as unknown as Config;
}

const acceptAll = () => true;

/**
 * Creates the shared list configuration for a sortable preset and its
 * recipes. Single-list configs pass `items`/`onItemsChange`; multi-list
 * configs pass `lists`/`onListsChange`. `axis` applies to both pointer
 * placement and keyboard navigation; `live` affects pointer drags and
 * `disabled` disables keyboard pickup per list.
 */
export function sortableConfig<Item extends Identified<string>>(
  options: SortableSingleOptions<Item> & SortableConfigOptions
): SortableSingleConfig;
export function sortableConfig<Lists extends SortableListsRecord>(
  options: SortableMultiOptions<Lists> & SortableConfigOptions
): SortableMultiConfig;
export function sortableConfig(
  options: SortableRecipeOptions & SortableConfigOptions
): SortableConfig {
  if ('items' in options) {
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
      readLists: () => ({ [SINGLE_LIST]: options.items() }),
      writeLists: (lists) => {
        options.onItemsChange([...(lists[SINGLE_LIST] ?? [])]);
      },
      isDisabledForList: (listId) => options.disabled?.(listId) ?? false,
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
    writeLists: (lists) => {
      options.onListsChange(lists as Record<string, Identified<string>[]>);
    },
    isDisabledForList: (listId) => options.disabled?.(listId) ?? false,
  };
  return asSortableConfig<SortableMultiConfig>(config);
}

/** Internal state accessor for recipes and the sortable preset. */
export function sortableConfigState(
  config: SortableConfig
): SortableConfigState {
  return config as SortableConfig & SortableConfigState;
}
