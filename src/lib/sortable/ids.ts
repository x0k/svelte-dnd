import type { Identified } from '../helpers/list.js';
import type { SortableListsMap } from './lists.js';

export const SINGLE_LIST = '';
export const ITEM_PREFIX = 'sortable-item:';
export const LIST_PREFIX = 'sortable-list:';

export function itemDroppableId(itemId: string): string {
  return `${ITEM_PREFIX}${itemId}`;
}

export function listDroppableId(listId: string): string {
  return `${LIST_PREFIX}${listId}`;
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
