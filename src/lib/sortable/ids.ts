import type { PointerId } from '../core/index.ts';
import type { Identified } from '../helpers/list.ts';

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
  lists: Record<string, readonly Item[]>
): Located<Item> | undefined {
  for (const listId in lists) {
    const items = lists[listId];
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

/**
 * Pointer geometry placement applies to numeric pointer ids; keyboard sensor
 * drags use a symbol pointer id and other sensors may use strings.
 */
export function isPointerId(pointerId: PointerId): boolean {
  return typeof pointerId === 'number';
}
