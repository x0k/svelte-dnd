import type { SortableKeyResolver, SortableListsMap } from './lists.js';

export const SINGLE_LIST = '';
export const ITEM_PREFIX = 'sortable-item:';
export const LIST_PREFIX = 'sortable-list:';
export const GAP_PREFIX = 'sortable-gap:';

let nextScope = 0;

/**
 * Creates a unique namespace for one sortable config's list and gap
 * droppables. Item droppables are keyed by the globally unique draggable id;
 * list ids are only unique within a config, so their droppable ids need this
 * scope when several sortables share one DnD context.
 */
export function createSortableScope(): string {
  return `s${++nextScope}`;
}

export function itemDroppableId(itemId: string): string {
  return `${ITEM_PREFIX}${itemId}`;
}

export function listDroppableId(scope: string, listId: string): string {
  return `${LIST_PREFIX}${scope}:${listId}`;
}

export function gapDroppableId(
  scope: string,
  listId: string,
  index: number
): string {
  return `${GAP_PREFIX}${index}:${scope}:${listId}`;
}

/** Parsed kind of a preset-owned sortable droppable id. */
export type SortableDroppableRef =
  | { kind: 'item'; itemId: string }
  | { kind: 'list'; scope: string; listId: string }
  | { kind: 'gap'; scope: string; listId: string; index: number };

/** Parses a preset-owned droppable id; returns undefined for foreign ids. */
export function parseDroppableId(
  targetId: string
): SortableDroppableRef | undefined {
  if (targetId.startsWith(ITEM_PREFIX)) {
    return { kind: 'item', itemId: targetId.slice(ITEM_PREFIX.length) };
  }
  if (targetId.startsWith(LIST_PREFIX)) {
    const rest = targetId.slice(LIST_PREFIX.length);
    const separator = rest.indexOf(':');
    if (separator <= 0) {
      return undefined;
    }
    return {
      kind: 'list',
      scope: rest.slice(0, separator),
      listId: rest.slice(separator + 1),
    };
  }
  if (!targetId.startsWith(GAP_PREFIX)) {
    return undefined;
  }
  const rest = targetId.slice(GAP_PREFIX.length);
  const indexSeparator = rest.indexOf(':');
  if (indexSeparator <= 0) {
    return undefined;
  }
  const index = Number(rest.slice(0, indexSeparator));
  if (!Number.isInteger(index) || index < 0) {
    return undefined;
  }
  const scoped = rest.slice(indexSeparator + 1);
  const scopeSeparator = scoped.indexOf(':');
  if (scopeSeparator <= 0) {
    return undefined;
  }
  return {
    kind: 'gap',
    scope: scoped.slice(0, scopeSeparator),
    listId: scoped.slice(scopeSeparator + 1),
    index,
  };
}

/**
 * Checks whether a preset-owned target id is still present in the configured
 * lists. Item targets must resolve to a current item; list and gap targets
 * must reference a list in the same sortable scope. Returns undefined for
 * foreign droppable ids.
 */
export function isTargetInLists(
  targetId: string,
  lists: SortableListsMap<unknown, string>,
  keyOf: SortableKeyResolver<unknown, string>,
  scope: string
): boolean | undefined {
  const target = parseDroppableId(targetId);
  if (!target) {
    return undefined;
  }
  if (target.kind === 'item') {
    return locateItem(target.itemId, lists, keyOf) !== undefined;
  }
  if (target.scope !== scope) {
    return false;
  }
  return lists.get(target.listId) !== undefined;
}

export interface Located<Item> {
  listId: string;
  item: Item;
  index: number;
  key: string;
}

export function locateItem<Item, ListId extends string>(
  itemId: string,
  lists: SortableListsMap<Item, ListId>,
  keyOf: SortableKeyResolver<Item, ListId>
): Located<Item> | undefined {
  for (const listId of lists.keys()) {
    const items = lists.get(listId);
    if (!items) {
      continue;
    }
    for (let index = 0; index < items.length; index++) {
      const item = items.at(index);
      if (item === undefined) {
        continue;
      }
      const key = keyOf(item, index, listId);
      if (key === itemId) {
        return { listId, item, index, key };
      }
    }
  }
  return undefined;
}

/** Locates two items in one pass over the lists. */
export function locatePair<Item, ListId extends string>(
  firstId: string,
  secondId: string,
  lists: SortableListsMap<Item, ListId>,
  keyOf: SortableKeyResolver<Item, ListId>
): [Located<Item> | undefined, Located<Item> | undefined] {
  let first: Located<Item> | undefined;
  let second: Located<Item> | undefined;
  for (const listId of lists.keys()) {
    const items = lists.get(listId);
    if (!items) {
      continue;
    }
    for (let index = 0; index < items.length; index++) {
      const item = items.at(index);
      if (item === undefined) {
        continue;
      }
      const key = keyOf(item, index, listId);
      if (key === firstId) {
        first = { listId, item, index, key };
      } else if (key === secondId) {
        second = { listId, item, index, key };
      }
      if (first && second) {
        return [first, second];
      }
    }
  }
  return [first, second];
}
