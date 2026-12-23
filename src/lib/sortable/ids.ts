import type { Identified } from '../helpers/list.js';
import type { SortableListsMap } from './lists.js';

export const SINGLE_LIST = '';
export const ITEM_PREFIX = 'sortable-item:';
export const LIST_PREFIX = 'sortable-list:';
export const GAP_PREFIX = 'sortable-gap:';

export function itemDroppableId(itemId: string): string {
  return `${ITEM_PREFIX}${itemId}`;
}

export function listDroppableId(listId: string): string {
  return `${LIST_PREFIX}${listId}`;
}

export function gapDroppableId(listId: string, index: number): string {
  return `${GAP_PREFIX}${index}:${listId}`;
}

/** Parsed kind of a preset-owned sortable droppable id. */
export type SortableDroppableRef =
  | { kind: 'item'; itemId: string }
  | { kind: 'list'; listId: string }
  | { kind: 'gap'; listId: string; index: number };

/** Parses a preset-owned droppable id; returns undefined for foreign ids. */
export function parseDroppableId(
  targetId: string
): SortableDroppableRef | undefined {
  if (targetId.startsWith(ITEM_PREFIX)) {
    return { kind: 'item', itemId: targetId.slice(ITEM_PREFIX.length) };
  }
  if (targetId.startsWith(LIST_PREFIX)) {
    return { kind: 'list', listId: targetId.slice(LIST_PREFIX.length) };
  }
  if (!targetId.startsWith(GAP_PREFIX)) {
    return undefined;
  }
  const rest = targetId.slice(GAP_PREFIX.length);
  const separator = rest.indexOf(':');
  if (separator <= 0) {
    return undefined;
  }
  const index = Number(rest.slice(0, separator));
  if (!Number.isInteger(index) || index < 0) {
    return undefined;
  }
  return {
    kind: 'gap',
    listId: rest.slice(separator + 1),
    index,
  };
}

/**
 * Checks whether a preset-owned target id is still present in the configured
 * lists. Item targets must resolve to a current item; list and gap targets
 * must reference an existing list. Returns undefined for foreign droppable ids.
 */
export function isTargetInLists(
  targetId: string,
  lists: SortableListsMap<Identified<string>, string>
): boolean | undefined {
  const target = parseDroppableId(targetId);
  if (!target) {
    return undefined;
  }
  if (target.kind === 'item') {
    return locateItem(target.itemId, lists) !== undefined;
  }
  return lists.get(target.listId) !== undefined;
}

export interface Located<Item> {
  listId: string;
  item: Item;
  index: number;
}

export function locateItem<Item extends Identified<string>>(
  itemId: string,
  lists: SortableListsMap<Item, string>
): Located<Item> | undefined {
  for (const listId of lists.keys()) {
    const items = lists.get(listId);
    if (!items) {
      continue;
    }
    for (let index = 0; index < items.length; index++) {
      if (items[index].id === itemId) {
        return { listId, item: items[index], index };
      }
    }
  }
  return undefined;
}

/** Locates two items in one pass over the lists. */
export function locatePair<Item extends Identified<string>>(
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
    for (let index = 0; index < items.length; index++) {
      const item = items[index]!;
      if (item.id === firstId) {
        first = { listId, item, index };
      } else if (item.id === secondId) {
        second = { listId, item, index };
      }
      if (first && second) {
        return [first, second];
      }
    }
  }
  return [first, second];
}
