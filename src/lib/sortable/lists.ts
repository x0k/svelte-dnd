/**
 * Minimal read-only item collection read by sortable: `length` and
 * `at(index)`. Any array satisfies it; custom collections or reactive
 * wrappers can expose these two members instead of being arrays.
 */
export interface SortableItems<Item> {
  readonly length: number;
  at(index: number): Item | undefined;
}

export type ItemOfItems<Items> =
  Items extends SortableItems<infer Item> ? Item : never;

/**
 * Stable string key resolver for `items[index]`. Receives
 * `(item, index, listId)`; single-list configs use `''` as the list id.
 */
export type SortableKeyResolver<Item, ListId extends string> = (
  item: Item,
  index: number,
  listId: ListId
) => string;

/**
 * Minimal read-only map of list state: list id -> items. A `Map`,
 * `ReadonlyMap`, or any custom store exposing `get()` and `keys()` satisfies
 * it; only those two methods are read. `ListId` is the key type, inferred from
 * the map and carried into move positions. Use `asListsMap()` to adapt
 * record-shaped state.
 */
export interface SortableListsMap<Item, ListId extends string> {
  get(listId: ListId): SortableItems<Item> | undefined;
  keys(): Iterable<ListId>;
}

/**
 * Wraps a record of lists as a live map view. Lookups and key iteration read
 * the record at call time, so in-place updates are reflected automatically.
 * Its list id type is the record's string keys.
 */
export function asListsMap<
  Lists extends {
    readonly [K in keyof Lists]: SortableItems<unknown>;
  },
>(
  lists: Lists
): SortableListsMap<
  ItemOfItems<Lists[keyof Lists]>,
  Extract<keyof Lists, string>
> {
  type Item = ItemOfItems<Lists[keyof Lists]>;
  type ListId = Extract<keyof Lists, string>;
  return {
    get: (listId) =>
      lists[listId] as unknown as SortableItems<Item> | undefined,
    keys: () => Object.keys(lists) as ListId[],
  };
}
