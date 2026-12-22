import type { Identified } from '../helpers/list.js';

/**
 * Minimal read-only map of list state: list id -> identified items. A `Map`,
 * `ReadonlyMap`, or any custom store exposing `get()` and `keys()` satisfies
 * it; only those two methods are read. `ListId` is the key type, inferred from
 * the map and carried into move positions. Use `asListsMap()` to adapt
 * record-shaped state.
 */
export interface SortableListsMap<
  Item extends Identified<string>,
  ListId extends string,
> {
  get(listId: ListId): readonly Item[] | undefined;
  keys(): Iterable<ListId>;
}

/**
 * Wraps a record of lists as a live map view. Lookups and key iteration read
 * the record at call time, so in-place updates are reflected automatically.
 * Its list id type is the record's string keys.
 */
export function asListsMap<
  Lists extends {
    readonly [K in keyof Lists]: readonly Identified<string>[];
  },
>(
  lists: Lists
): SortableListsMap<Lists[keyof Lists][number], Extract<keyof Lists, string>> {
  type Item = Lists[keyof Lists][number];
  type ListId = Extract<keyof Lists, string>;
  return {
    get: (listId) => lists[listId] as readonly Item[] | undefined,
    keys: () => Object.keys(lists) as ListId[],
  };
}
