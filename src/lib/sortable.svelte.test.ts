import { describe, expect, it, vi } from 'vitest';

import {
  createDnd,
  createDraggable,
  createDroppable,
  currentPointOf,
  elementOf,
  droppables,
  payloadOf,
  drag,
  drop,
  isDisabled,
  isOver,
  itemType,
  moveDrag,
  operation,
  refreshDrag,
  resolveTarget,
  startDrag,
  status,
  stopDrag,
  subscribe,
  targetIdOf,
  type Draggable,
} from './core/index.js';
import { restrictToBounds } from './helpers/modifiers.js';
import { createAnnouncer } from './platforms/dom/announcer.js';
import * as dom from './platforms/dom/core.js';
import { prepareGhostClone } from './platforms/dom/ghost.js';
import { layoutRectOf } from './platforms/dom/layout.js';
import { autoscroll } from './plugins/autoscroll/index.js';
import { ghost } from './plugins/ghost.svelte.js';

const platform = {
  ...dom,
  layoutRectOf,
  prepareGhostClone: prepareGhostClone,
  createAnnouncer,
};
import {
  keyboardAnnouncements,
  keyboardSensor,
  pointerNavigation,
  rovingFocus,
} from './plugins/keyboard-sensor/index.js';
import {
  createSortableList,
  createSortableLists,
  asListsMap,
  sortableConfig,
  moveBehavior,
  removeOnDropOut,
  sortableKeyboard,
  stickyTargets,
  swapBehavior,
  type SortableEvent,
  type SortableList,
  type SortableMove,
  type SortableSwap,
} from './sortable/index.js';

interface Item {
  id: string;
  tag?: string;
}

const ids = (items: readonly Item[]): string[] => items.map((item) => item.id);

function applyItemMove<Item extends { id: string }>(
  items: readonly Item[],
  move: SortableMove<Item, string>
): Item[] {
  const next = [...items];
  if (move.from) {
    next.splice(move.from.index, 1);
  }
  if (move.to) {
    next.splice(move.to.index, 0, move.item);
  }
  return next;
}

function applyMapListsMove<Item extends { id: string }>(
  lists: ReadonlyMap<string, readonly Item[]>,
  move: SortableMove<Item, string>
): Map<string, Item[]> {
  const next = new Map<string, Item[]>();
  for (const [listId, items] of lists) {
    next.set(listId, [...items]);
  }
  if (move.from) {
    const source = next.get(move.from.listId);
    if (!source) {
      return next;
    }
    source.splice(move.from.index, 1);
  }
  if (move.to) {
    let target = next.get(move.to.listId);
    if (!target) {
      target = [];
      next.set(move.to.listId, target);
    }
    target.splice(move.to.index, 0, move.item);
  }
  return next;
}

function applyListsMove<
  Lists extends Record<string, readonly { id: string }[]>,
>(
  lists: Lists,
  move: SortableMove<Lists[keyof Lists][number], string>
): { [K in keyof Lists]: Lists[K][number][] } {
  const next = {} as { [K in keyof Lists]: Lists[K][number][] };
  for (const key in lists) {
    next[key] = [...lists[key]!] as Lists[typeof key][number][];
  }
  if (move.from) {
    const source = next[move.from.listId as keyof Lists];
    if (!source) {
      return next;
    }
    source.splice(move.from.index, 1);
  }
  if (move.to) {
    const targetId = move.to.listId as keyof Lists;
    const target =
      next[targetId] ?? ([] as unknown as Lists[typeof targetId][number][]);
    target.splice(move.to.index, 0, move.item);
    next[targetId] = target;
  }
  return next;
}

function applyItemSwap<Item extends { id: string }>(
  items: readonly Item[],
  swap: SortableSwap<Item, string>
): Item[] {
  const next = [...items];
  next[swap.from.index] = swap.target;
  next[swap.to.index] = swap.item;
  return next;
}

function applyListsSwap<
  Lists extends Record<string, readonly { id: string }[]>,
>(
  lists: Lists,
  swap: SortableSwap<Lists[keyof Lists][number], string>
): { [K in keyof Lists]: Lists[K][number][] } {
  const next = {} as { [K in keyof Lists]: Lists[K][number][] };
  for (const key in lists) {
    next[key] = [...lists[key]!] as Lists[typeof key][number][];
  }
  const fromList = next[swap.from.listId as keyof Lists];
  const toList = next[swap.to.listId as keyof Lists];
  if (!fromList || !toList) {
    return next;
  }
  fromList[swap.from.index] = swap.target;
  toList[swap.to.index] = swap.item;
  return next;
}

function fireKey(el: Element, key: string, init: KeyboardEventInit = {}) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init })
  );
}

function box(
  parent: HTMLElement,
  cssText: string
): { el: HTMLElement; detach: () => void } {
  const el = document.createElement('div');
  el.style.cssText = cssText;
  parent.append(el);
  return { el, detach: () => el.remove() };
}

function setupNestedBoard(
  initialItems: Record<string, Item[]> = {
    left: [{ id: 'a' }, { id: 'b' }],
    right: [{ id: 'c' }],
  },
  itemOptions?: (item: Item) => { disabled?: () => boolean } | undefined
) {
  const columns: Item[] = [{ id: 'left' }, { id: 'right' }];
  let itemsByColumn = initialItems;
  const itemConfig = sortableConfig({
    lists: () => asListsMap(itemsByColumn),
    onEvent: moveBehavior({
      onMove: (move) => {
        itemsByColumn = applyListsMove(itemsByColumn, move);
      },
    }),
  });
  const columnConfig = sortableConfig({
    items: () => columns,
    axis: 'x',
    onEvent: moveBehavior({
      live: false,
      onMove: ({ item, from, to }) => {
        if (from) {
          columns.splice(from.index, 1);
        }
        if (to) {
          columns.splice(to.index, 0, item);
        }
      },
    }),
  });
  const keyboard = sortableKeyboard(itemConfig, columnConfig);
  const dnd = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [
      keyboard.plugin,
      keyboardSensor({
        navigation: keyboard.navigation,
        roving: rovingFocus(),
      }),
    ],
  });
  const itemSortable = createSortableLists(dnd, itemConfig);
  const columnSortable = createSortableList(dnd, columnConfig);
  const cleanups: (() => void)[] = [];
  const columnElements: Record<string, HTMLElement> = {};
  const itemElements: Record<string, HTMLElement> = {};
  columns.forEach((column, columnIndex) => {
    const { el: columnEl, detach: detachColumn } = box(
      document.body,
      `position:absolute;left:${columnIndex * 150}px;top:0;width:120px;height:200px;`
    );
    columnElements[column.id] = columnEl;
    cleanups.push(detachColumn);
    const columnEntities = columnSortable.item(column);
    cleanups.push(drag(columnEntities.draggable)(columnEl) as () => void);
    cleanups.push(drop(columnEntities.droppable)(columnEl) as () => void);
    itemsByColumn[column.id]!.forEach((item, itemIndex) => {
      const { el: itemEl, detach: detachItem } = box(
        columnEl,
        `position:absolute;left:0;top:${itemIndex * 60}px;width:100px;height:50px;`
      );
      itemElements[item.id] = itemEl;
      cleanups.push(detachItem);
      const entities = itemSortable.item(item, itemOptions?.(item));
      cleanups.push(drag(entities.draggable)(itemEl) as () => void);
      cleanups.push(drop(entities.droppable)(itemEl) as () => void);
    });
  });
  return {
    dnd,
    columns,
    get itemsByColumn() {
      return itemsByColumn;
    },
    columnElements,
    itemElements,
    dispose() {
      for (const cleanup of cleanups) {
        cleanup();
      }
      itemSortable[Symbol.dispose]();
      columnSortable[Symbol.dispose]();
      dnd[Symbol.dispose]();
      document.body.replaceChildren();
    },
  };
}

describe('sortable (single list)', () => {
  it('reads custom list-like items only through length and at()', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listLike = {
      get length() {
        return items.length;
      },
      at(index: number) {
        return items.at(index);
      },
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => listLike,
        onEvent: moveBehavior({
          onMove: (move) => {
            items = applyItemMove(items, move);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    ['a', 'b', 'c'].forEach((id, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.item({ id });
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('supports externally managed keys with itemAt and edgeAt', () => {
    const values = ['carp', 'trout', 'bream'];
    const keys = ['k1', 'k2', 'k3'];
    const items = {
      get length() {
        return values.length;
      },
      at(index: number) {
        return values.at(index);
      },
    };
    const events: SortableEvent<string, ''>[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<string>(),
      plugins: [],
      platform,
    });
    const move = moveBehavior<string, ''>({
      live: false,
      onMove(move) {
        let movedKey: string | undefined;
        if (move.from) {
          movedKey = keys[move.from.index];
          values.splice(move.from.index, 1);
          keys.splice(move.from.index, 1);
        }
        if (move.to) {
          values.splice(move.to.index, 0, move.item);
          if (movedKey !== undefined) {
            keys.splice(move.to.index, 0, movedKey);
          }
        }
      },
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        key: (_item, index) => keys[index]!,
        onEvent(event, context) {
          events.push(event);
          move(event, context);
        },
      })
    );
    const cleanups: (() => void)[] = [];
    [0, 1, 2].forEach((index) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.itemAt('', index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'k1',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(sortable.edgeAt('', 2)).toBe('after');
    expect(values).toEqual(['carp', 'trout', 'bream']);
    expect(keys).toEqual(['k1', 'k2', 'k3']);
    stopDrag(dnd, 1);
    expect(values).toEqual(['trout', 'bream', 'carp']);
    expect(keys).toEqual(['k2', 'k3', 'k1']);
    expect(sortable.edgeAt('', 0)).toBeUndefined();
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      source: { kind: 'list', item: 'carp', key: 'k1' },
      target: { index: 2, item: 'bream', key: 'k3' },
    });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('reorders external-keyed items live as keys move with their items', () => {
    const values = ['a', 'b', 'c'];
    const keys = ['k1', 'k2', 'k3'];
    const items = {
      get length() {
        return values.length;
      },
      at(index: number) {
        return values.at(index);
      },
    };
    const elements: Record<string, HTMLElement> = {};
    const move = moveBehavior<string, ''>({
      onMove(move) {
        let movedKey: string | undefined;
        if (move.from) {
          movedKey = keys[move.from.index];
          values.splice(move.from.index, 1);
          keys.splice(move.from.index, 1);
        }
        if (move.to) {
          values.splice(move.to.index, 0, move.item);
          if (movedKey !== undefined) {
            keys.splice(move.to.index, 0, movedKey);
          }
        }
        keys.forEach((key, index) => {
          const el = elements[key];
          if (el) {
            el.style.top = `${index * 60}px`;
          }
        });
      },
    });
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<string>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        key: (_item, index) => keys[index]!,
        onEvent: move,
      })
    );
    const cleanups: (() => void)[] = [];
    keys.forEach((key, index) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      elements[key] = el;
      const entities = sortable.itemAt('', index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'k1',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(values).toEqual(['b', 'c', 'a']);
    expect(keys).toEqual(['k2', 'k3', 'k1']);
    // Continuing the drag from the moved position uses the updated key order.
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(values).toEqual(['b', 'a', 'c']);
    expect(keys).toEqual(['k2', 'k1', 'k3']);
    stopDrag(dnd, 1);
    expect(values).toEqual(['b', 'a', 'c']);
    expect(keys).toEqual(['k2', 'k1', 'k3']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('reorders external-keyed items with keyboard navigation', () => {
    const values = ['a', 'b', 'c'];
    const keys = ['k1', 'k2', 'k3'];
    const items = {
      get length() {
        return values.length;
      },
      at(index: number) {
        return values.at(index);
      },
    };
    const move = moveBehavior<string, ''>({
      onMove(move) {
        let movedKey: string | undefined;
        if (move.from) {
          movedKey = keys[move.from.index];
          values.splice(move.from.index, 1);
          keys.splice(move.from.index, 1);
        }
        if (move.to) {
          values.splice(move.to.index, 0, move.item);
          if (movedKey !== undefined) {
            keys.splice(move.to.index, 0, movedKey);
          }
        }
      },
    });
    const config = sortableConfig({
      items: () => items,
      key: (_item, index) => keys[index]!,
      onEvent: move,
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<string>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, config);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    keys.forEach((key, index) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      elements[key] = el;
      const entities = sortable.itemAt('', index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    fireKey(elements['k1']!, ' ');
    fireKey(elements['k1']!, 'ArrowDown');
    expect(values).toEqual(['b', 'a', 'c']);
    expect(keys).toEqual(['k2', 'k1', 'k3']);
    fireKey(elements['k1']!, 'Escape');
    expect(values).toEqual(['a', 'b', 'c']);
    expect(keys).toEqual(['k1', 'k2', 'k3']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('swaps external-keyed items using their keys', () => {
    const values = ['a', 'b', 'c'];
    const keys = ['k1', 'k2', 'k3'];
    const items = {
      get length() {
        return values.length;
      },
      at(index: number) {
        return values.at(index);
      },
    };
    const swaps: SortableSwap<string, ''>[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<string>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        key: (_item, index) => keys[index]!,
        onEvent: swapBehavior<string, ''>({
          onSwap(swap) {
            swaps.push(swap);
            const key = keys[swap.from.index]!;
            keys[swap.from.index] = keys[swap.to.index]!;
            keys[swap.to.index] = key;
            values[swap.from.index] = swap.target;
            values[swap.to.index] = swap.item;
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    [0, 1, 2].forEach((index) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.itemAt('', index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'k1',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    stopDrag(dnd, 1);
    expect(values).toEqual(['c', 'b', 'a']);
    expect(keys).toEqual(['k3', 'k2', 'k1']);
    expect(swaps).toHaveLength(1);
    expect(swaps[0]).toMatchObject({
      item: 'a',
      from: { listId: '', index: 0 },
      target: 'c',
      to: { listId: '', index: 2 },
    });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('moves and edges external-keyed items across lists', () => {
    type ListId = 'left' | 'right';
    const state: Record<ListId, { values: string[]; keys: string[] }> = {
      left: { values: ['a', 'b'], keys: ['la', 'lb'] },
      right: { values: ['c'], keys: ['rc'] },
    };
    const collection = (listId: ListId) => ({
      get length() {
        return state[listId].values.length;
      },
      at(index: number) {
        return state[listId].values.at(index);
      },
    });
    const collections = {
      left: collection('left'),
      right: collection('right'),
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<string>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(collections),
        key: (_item, index, listId) => state[listId].keys[index]!,
        onEvent: moveBehavior<string, ListId>({
          live: false,
          onMove(move) {
            let movedKey: string | undefined;
            if (move.from) {
              const source = state[move.from.listId];
              movedKey = source.keys[move.from.index];
              source.values.splice(move.from.index, 1);
              source.keys.splice(move.from.index, 1);
            }
            if (move.to) {
              const target = state[move.to.listId];
              target.values.splice(move.to.index, 0, move.item);
              if (movedKey !== undefined) {
                target.keys.splice(move.to.index, 0, movedKey);
              }
            }
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const addContainer = (listId: ListId, left: number) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detach);
      cleanups.push(drop(sortable.list(listId))(el) as () => void);
      return el;
    };
    const leftEl = addContainer('left', 0);
    const rightEl = addContainer('right', 200);
    const attach = (parent: HTMLElement, listId: ListId, index: number) => {
      const { el, detach } = box(
        parent,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.itemAt(listId, index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    };
    attach(leftEl, 'left', 0);
    attach(leftEl, 'left', 1);
    attach(rightEl, 'right', 0);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'la',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 210, y: 10 });
    expect(sortable.edgeAt('right', 0)).toBe('before');
    stopDrag(dnd, 1);
    expect(state.left).toEqual({ values: ['b'], keys: ['lb'] });
    expect(state.right).toEqual({ values: ['a', 'c'], keys: ['la', 'rc'] });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('tracks edges for falsy non-object items', () => {
    const values = [1, 0];
    const items = {
      get length() {
        return values.length;
      },
      at(index: number) {
        return values.at(index);
      },
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<number>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        key: (_item, index) => `k${index}`,
      })
    );
    const cleanups: (() => void)[] = [];
    values.forEach((_, index) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${index * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.itemAt('', index);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'k0',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 90 });
    expect(sortable.edgeAt('', 1)).toBe('after');
    stopDrag(dnd, 1);
    expect(sortable.edgeAt('', 1)).toBeUndefined();

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('reorders live by midpoint and restores the dragged item on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const changes: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
            changes.push(ids(next).join(','));
          },
        }),
      })
    );

    const cleanups: (() => void)[] = [];
    const draggablesById = new Map<
      string,
      Draggable<Item, Item, typeof platform>
    >();
    ['a', 'b', 'c'].forEach((id, i) => {
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      const entities = sortable.item({ id });
      draggablesById.set(id, entities.draggable);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Live: past c's midpoint (145) appends a at the end, before drop.
    start(1, 'a');
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    // Live again: above c's midpoint but below b's places a before c.
    moveDrag(dnd, 1, { x: 10, y: 130 });
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    // Cancel: the dragged item returns to its drag-start slot.
    start(2, 'a');
    moveDrag(dnd, 2, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    expect(changes.at(-1)).toBe('b,a,c');

    // Just past the last item's end (15px, within half the dragged
    // shape's 50px height) still targets the nearest end and appends.
    start(3, 'a');
    moveDrag(dnd, 3, { x: 10, y: 185 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    stopDrag(dnd, 3);
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    // Immutable replacement of an item object: payloadOf() must look up the
    // current object by id, not serve the first-seen captured one.
    items = items.map((item) =>
      item.id === 'a' ? { ...item, tag: 'new' } : item
    );
    const draggable = draggablesById.get('a');
    expect(draggable).toBeDefined();
    expect(payloadOf(draggable!)).toEqual(
      expect.objectContaining({ id: 'a', tag: 'new' })
    );

    for (const cleanup of cleanups) {
      cleanup();
    }
    dnd[Symbol.dispose]();
  });

  it('reports single moves through onMove and restores on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const moves: Array<{
      id: string;
      from?: { listId: string; index: number };
      to?: { listId: string; index: number };
    }> = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            moves.push({
              id: move.item.id,
              from: move.from,
              to: move.to,
            });
            items = applyItemMove(items, move);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    ['a', 'b', 'c'].forEach((id, i) => {
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      const entities = sortable.item({ id });
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    expect(moves).toEqual([
      {
        id: 'a',
        from: { listId: '', index: 0 },
        to: { listId: '', index: 2 },
      },
    ]);
    stopDrag(dnd, 1, { canceled: true });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(moves).toEqual([
      {
        id: 'a',
        from: { listId: '', index: 0 },
        to: { listId: '', index: 2 },
      },
      {
        id: 'a',
        from: { listId: '', index: 2 },
        to: { listId: '', index: 0 },
      },
    ]);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (explicit drag kind)', () => {
  function setup() {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listConfig = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const sticky = stickyTargets(listConfig);
    const dropOut = removeOnDropOut(listConfig);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(dropOut.resolveTarget(resolveTarget)),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listConfig);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    return {
      dnd,
      sortable,
      cleanups,
      current: () => items,
    };
  }

  it('applies pointer geometry to a custom string pointer id', () => {
    const { dnd, sortable, cleanups, current } = setup();
    const pointerId = 'custom-pointer';

    startDrag(dnd, {
      pointerId,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, pointerId, { x: 10, y: 160 });
    expect(ids(current())).toEqual(['b', 'c', 'a']);

    // Sticky retains the target just outside the items; drop-out then
    // replaces it with the source item outside the measured list.
    moveDrag(dnd, pointerId, { x: 10, y: 195 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    moveDrag(dnd, pointerId, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:a');
    stopDrag(dnd, pointerId);
    expect(ids(current())).toEqual(['b', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('ignores pointer geometry for non-pointer kinds', () => {
    const { dnd, sortable, cleanups, current } = setup();
    const pointerId = 'programmatic-drag';

    startDrag(dnd, {
      pointerId,
      kind: 'programmatic',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, pointerId, { x: 10, y: 160 });
    expect(ids(current())).toEqual(['a', 'b', 'c']);

    moveDrag(dnd, pointerId, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    stopDrag(dnd, pointerId, { canceled: true });
    expect(ids(current())).toEqual(['a', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (multi list)', () => {
  it('keeps the live preview across a targetless gap during a layout refresh', async () => {
    let lists = new Map<string, Item[]>([
      ['left', [{ id: 'a' }, { id: 'b' }]],
      ['right', [{ id: 'c' }, { id: 'd' }]],
    ]);
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => lists,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyMapListsMove(lists, move);
            lists = next;
          },
        }),
      })
    );

    const cleanups: (() => void)[] = [];
    const listElements: Record<string, HTMLElement> = {};
    for (const [listId, x] of [
      ['left', 0],
      ['right', 200],
    ] as const) {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${x}px;top:0;width:120px;height:200px;`
      );
      listElements[listId] = el;
      cleanups.push(detach);
      cleanups.push(drop(sortable.list(listId))(el) as () => void);
      for (const [i, item] of (lists.get(listId) ?? []).entries()) {
        const { el: itemEl, detach: detachItem } = box(
          el,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        cleanups.push(detachItem);
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(itemEl) as () => void);
        cleanups.push(drop(entities.droppable)(itemEl) as () => void);
      }
    }

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 210, y: 100 });
    expect(ids(lists.get('right') ?? [])).toEqual(['c', 'd', 'a']);

    // Scroll/layout moves the right list away under the stationary
    // pointer; the pointer is now over a targetless gap.
    listElements['right']!.style.left = '400px';
    refreshDrag(dnd, 1);
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(lists.get('left') ?? [])).toEqual(['b']);
    expect(ids(lists.get('right') ?? [])).toEqual(['c', 'd', 'a']);

    // An actual pointer move outside every list still reverts the preview.
    moveDrag(dnd, 1, { x: 500, y: 500 });
    await Promise.resolve();
    expect(ids(lists.get('left') ?? [])).toEqual(['a', 'b']);
    expect(ids(lists.get('right') ?? [])).toEqual(['c', 'd']);
    stopDrag(dnd, 1);

    for (const cleanup of cleanups) {
      cleanup();
    }
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('moves items across lists live, into empty lists, and restores the dragged item on cancel', () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }, { id: 'd' }],
      empty: [],
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyListsMove(lists, move);
            lists = next;
          },
        }),
      })
    );

    const cleanups: (() => void)[] = [];
    const containers: Record<string, HTMLElement> = {};
    const listDroppables: Record<string, ReturnType<typeof sortable.list>> = {};
    for (const [listId, items] of Object.entries(lists)) {
      const x = listId === 'left' ? 0 : listId === 'right' ? 200 : 400;
      const { el } = box(
        document.body,
        `position:absolute;left:${x}px;top:0;width:120px;height:200px;`
      );
      containers[listId] = el;
      listDroppables[listId] = sortable.list(listId);
      cleanups.push(drop(listDroppables[listId])(el) as () => void);
      items.forEach((item, i) => {
        const { el: itemEl } = box(
          el,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(itemEl) as () => void);
        cleanups.push(drop(entities.droppable)(itemEl) as () => void);
      });
    }
    expect(containers['left']).toBeDefined();

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Cross-list live move: a over d's bottom half (y=100) appends in right.
    start(1, 'a');
    moveDrag(dnd, 1, { x: 210, y: 100 });
    // The list droppable deterministically wins inside the section
    // (priority 1), so isOver(list) covers items too — placement is
    // unaffected because both funnels share the same place() math.
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:right$/);
    expect(isOver(listDroppables['right']!)).toBe(true);
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);
    stopDrag(dnd, 1);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);

    // Into an empty list via its container droppable, then cancel-restore.
    start(2, 'b');
    moveDrag(dnd, 2, { x: 450, y: 50 });
    expect(ids(lists['empty'] ?? [])).toEqual(['b']);
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['empty'] ?? [])).toEqual([]);

    // Dragging well out of every list: no targetOf(even straight below
    // a list, still x-aligned — the past-the-end overshoot is bounded
    // to half the dragged shape's 50px height), no list highlighted,
    // and the live preview reverts the dragged item while still
    // dragging instead of lingering in its last slot. Re-entering
    // re-places; releasing outside cancels.
    // (State here: left [b], right [c, d, a].)
    start(3, 'b');
    moveDrag(dnd, 3, { x: 210, y: 100 });
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'b', 'a']);
    moveDrag(dnd, 3, { x: 210, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(isOver(listDroppables['right']!)).toBe(false);
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);
    moveDrag(dnd, 3, { x: 210, y: 100 });
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'b', 'a']);
    moveDrag(dnd, 3, { x: 900, y: 100 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);
    stopDrag(dnd, 3);
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);

    for (const cleanup of cleanups) {
      cleanup();
    }
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable keyboard navigation', () => {
  it('reorders by index with arrows and Home/End, drops, cancels and announces positions', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
          announce: keyboardAnnouncements({
            createAnnouncer: platform.createAnnouncer,
          }),
        }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const label = item.id.toUpperCase();
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      el.setAttribute('aria-label', label);
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(detach);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });
    const region = () => document.querySelector('[aria-live]')?.textContent;
    let drops = 0;
    subscribe(dnd, 'drop', () => drops++);

    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('dragging');
    expect(region()).toContain('Picked up A');
    // Focus moved onto the dragged item and stayed there.
    expect(document.activeElement).toBe(elements['a']);

    // Moving past the list edge is consumed without a bogus move message.
    const pickupAnnouncement = region();
    fireKey(elements['a']!, 'ArrowUp');
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(region()).toBe(pickupAnnouncement);

    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    expect(region()).toBe('Moved A to position 2 of 3');
    expect(document.activeElement).toBe(elements['a']);

    fireKey(elements['a']!, 'End');
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    expect(region()).toBe('Moved A to position 3 of 3');

    fireKey(elements['a']!, 'Home');
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(region()).toBe('Moved A to position 1 of 3');

    fireKey(elements['a']!, 'ArrowDown');
    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('idle');
    expect(drops).toBe(1);
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    expect(region()).toBe('Dropped A at position 2 of 3');
    expect(document.activeElement).toBe(elements['a']);

    // Escape restores the original slot (list and index).
    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'End');
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    fireKey(elements['a']!, 'Escape');
    expect(status(dnd)).toBe('idle');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    expect(region()).toBe('Cancelled A');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('leaves items individually tabbable and ignores idle arrows without rovingFocus', () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({ onMove: () => {} }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(detach);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    // Without the strategy, each draggable owns its own tabindex and no
    // roving group is managed.
    expect(elements['a']!.getAttribute('tabindex')).toBe('0');
    expect(elements['b']!.getAttribute('tabindex')).toBe('0');
    elements['a']!.focus();
    fireKey(elements['a']!, 'ArrowDown');
    expect(document.activeElement).toBe(elements['a']);
    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(elements['a']!, 'Escape');
    expect(status(dnd)).toBe('idle');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('uses one roving tab stop per list and moves focus with arrows, Home/End and interactive checks', () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({ onMove: () => {} }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      el.setAttribute('aria-label', item.id.toUpperCase());
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(detach);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    expect(elements['a']!.getAttribute('tabindex')).toBe('0');
    expect(elements['b']!.getAttribute('tabindex')).toBe('-1');
    expect(elements['c']!.getAttribute('tabindex')).toBe('-1');

    elements['a']!.focus();
    fireKey(elements['a']!, 'ArrowDown');
    expect(document.activeElement).toBe(elements['b']);
    expect(elements['a']!.getAttribute('tabindex')).toBe('-1');
    expect(elements['b']!.getAttribute('tabindex')).toBe('0');

    fireKey(elements['b']!, 'End');
    expect(document.activeElement).toBe(elements['c']);
    fireKey(elements['c']!, 'Home');
    expect(document.activeElement).toBe(elements['a']);
    fireKey(elements['a']!, 'ArrowDown');
    expect(document.activeElement).toBe(elements['b']);

    // Nested interactive controls keep their own arrow/Space/Enter keys.
    const input = document.createElement('input');
    elements['c']!.append(input);
    input.focus();
    fireKey(input, 'ArrowDown');
    expect(document.activeElement).toBe(input);
    fireKey(input, ' ');
    expect(status(dnd)).toBe('idle');
    fireKey(input, 'Enter');
    expect(status(dnd)).toBe('idle');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('keeps idle roving focus and tab stops within the focused nested group', async () => {
    const board = setupNestedBoard();
    const items = board.itemElements;
    const columns = board.columnElements;

    // One tab stop per group starts on the first item/column.
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('-1');
    expect(items['c']!.getAttribute('tabindex')).toBe('0');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');

    items['a']!.focus();
    fireKey(items['a']!, 'ArrowDown');
    expect(document.activeElement).toBe(items['b']);
    expect(items['a']!.getAttribute('tabindex')).toBe('-1');
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(items['c']!.getAttribute('tabindex')).toBe('0');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');

    // The last item consumes ArrowDown at its boundary instead of handing
    // focus to the next column section.
    fireKey(items['b']!, 'ArrowDown');
    expect(document.activeElement).toBe(items['b']);
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');

    fireKey(items['b']!, 'Home');
    expect(document.activeElement).toBe(items['a']);
    fireKey(items['a']!, 'End');
    expect(document.activeElement).toBe(items['b']);
    fireKey(items['b']!, 'ArrowUp');
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('-1');

    // Idle roving on a column section moves between columns only and leaves
    // the item groups' tab stops untouched.
    columns['left']!.focus();
    fireKey(columns['left']!, 'ArrowRight');
    expect(document.activeElement).toBe(columns['right']);
    expect(columns['left']!.getAttribute('tabindex')).toBe('-1');
    expect(columns['right']!.getAttribute('tabindex')).toBe('0');
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('-1');
    expect(items['c']!.getAttribute('tabindex')).toBe('0');

    // Pickup and cancel belong to the focused item and keep its roving stop.
    items['a']!.focus();
    fireKey(items['a']!, ' ');
    expect(status(board.dnd)).toBe('dragging');
    expect(operation(board.dnd)?.sourceId).toBe('a');
    fireKey(items['a']!, 'Escape');
    expect(status(board.dnd)).toBe('idle');
    expect(operation(board.dnd)).toBeUndefined();
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');

    board.dispose();
  });

  it('moves roving tab stops with keyboard-dragged items between columns and restores them on cancel', async () => {
    const board = setupNestedBoard();
    const items = board.itemElements;
    const columns = board.columnElements;

    items['a']!.focus();
    fireKey(items['a']!, ' ');
    fireKey(items['a']!, 'ArrowRight');
    expect(ids(board.itemsByColumn['left'] ?? [])).toEqual(['b']);
    expect(ids(board.itemsByColumn['right'] ?? [])).toEqual(['a', 'c']);
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(items['c']!.getAttribute('tabindex')).toBe('-1');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');

    // Reordering inside the destination list keeps the moved item's stop.
    fireKey(items['a']!, 'ArrowDown');
    expect(ids(board.itemsByColumn['right'] ?? [])).toEqual(['c', 'a']);
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['c']!.getAttribute('tabindex')).toBe('-1');

    fireKey(items['a']!, ' ');
    expect(status(board.dnd)).toBe('idle');
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(items['c']!.getAttribute('tabindex')).toBe('-1');

    // Moving to another column transfers the active stop there; cancelling
    // restores both the original slot and its roving stop.
    fireKey(items['a']!, ' ');
    fireKey(items['a']!, 'ArrowLeft');
    expect(ids(board.itemsByColumn['left'] ?? [])).toEqual(['b', 'a']);
    expect(ids(board.itemsByColumn['right'] ?? [])).toEqual(['c']);
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('-1');
    expect(items['c']!.getAttribute('tabindex')).toBe('0');

    fireKey(items['a']!, 'Escape');
    expect(status(board.dnd)).toBe('idle');
    expect(ids(board.itemsByColumn['left'] ?? [])).toEqual(['b']);
    expect(ids(board.itemsByColumn['right'] ?? [])).toEqual(['c', 'a']);
    await Promise.resolve();
    expect(document.activeElement).toBe(items['a']);
    expect(items['a']!.getAttribute('tabindex')).toBe('0');
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(items['c']!.getAttribute('tabindex')).toBe('-1');

    board.dispose();
  });

  it('keeps focus and pickup on disabled nested items and interactive descendants', () => {
    const board = setupNestedBoard(
      {
        left: [{ id: 'a' }, { id: 'b' }],
        right: [{ id: 'c' }],
      },
      (item) => (item.id === 'b' ? { disabled: () => true } : undefined)
    );
    const items = board.itemElements;
    const columns = board.columnElements;

    // Roving still reaches the disabled item, but the pickup trigger stays
    // there instead of bubbling up to pick up its column.
    items['a']!.focus();
    fireKey(items['a']!, 'ArrowDown');
    expect(document.activeElement).toBe(items['b']);
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    fireKey(items['b']!, ' ');
    expect(status(board.dnd)).toBe('idle');
    expect(operation(board.dnd)).toBeUndefined();
    expect(document.activeElement).toBe(items['b']);
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');

    // Keys inside a nested control belong to that control for the item and
    // every enclosing draggable.
    const input = document.createElement('input');
    items['a']!.append(input);
    input.focus();
    fireKey(input, 'ArrowDown');
    expect(document.activeElement).toBe(input);
    expect(items['b']!.getAttribute('tabindex')).toBe('0');
    expect(columns['left']!.getAttribute('tabindex')).toBe('0');
    expect(columns['right']!.getAttribute('tabindex')).toBe('-1');
    fireKey(input, ' ');
    expect(status(board.dnd)).toBe('idle');
    expect(operation(board.dnd)).toBeUndefined();
    expect(document.activeElement).toBe(input);
    input.remove();

    board.dispose();
  });

  it('forgets a roving group tab stop when the group disappears and reappears', () => {
    const lists: Record<string, Item[]> = {
      left: [{ id: 'a' }],
      right: [{ id: 'c' }, { id: 'd' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({ onMove: () => {} }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
      ],
    });
    const sortable = createSortableLists(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    const rightDraggables: Record<
      string,
      Draggable<Item, Item, typeof platform>
    > = {};
    const rightDetaches: Record<string, () => void> = {};
    const rightUnbinds: Record<string, () => void> = {};
    for (const [listId, listItems] of Object.entries(lists)) {
      const left = listId === 'left' ? 0 : 200;
      const { el: container, detach: detachContainer } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detachContainer);
      cleanups.push(drop(sortable.list(listId))(container) as () => void);
      listItems.forEach((item, i) => {
        const { el, detach } = box(
          container,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        elements[item.id] = el;
        const entities = sortable.item(item);
        cleanups.push(detach);
        const unbind = drag(entities.draggable)(el) as () => void;
        cleanups.push(unbind);
        cleanups.push(drop(entities.droppable)(el) as () => void);
        if (listId === 'right') {
          rightDraggables[item.id] = entities.draggable;
          rightDetaches[item.id] = detach;
          rightUnbinds[item.id] = unbind;
        }
      });
    }

    // Remember d as the right group's active tab stop.
    elements['c']!.focus();
    fireKey(elements['c']!, 'ArrowDown');
    expect(elements['c']!.getAttribute('tabindex')).toBe('-1');
    expect(elements['d']!.getAttribute('tabindex')).toBe('0');

    // Remove the whole right group while the left group stays bound.
    for (const id of ['c', 'd']) {
      rightUnbinds[id]!();
      rightDetaches[id]!();
    }

    // Rebinding the group starts fresh from its first bound item instead of
    // restoring the forgotten tab stop.
    const rebound: Record<string, HTMLElement> = {};
    for (const id of ['c', 'd']) {
      const { el } = box(
        document.body,
        `position:absolute;left:200px;top:${id === 'c' ? 0 : 60}px;width:100px;height:50px;`
      );
      rebound[id] = el;
      cleanups.push(drag(rightDraggables[id]!)(el) as () => void);
    }
    expect(rebound['c']!.getAttribute('tabindex')).toBe('0');
    expect(rebound['d']!.getAttribute('tabindex')).toBe('-1');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('moves items between ordered lists with cross-axis arrows and disables pickup per list', async () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
        },
      }),
      disabled: (listId) => listId === 'right',
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
          announce: keyboardAnnouncements({
            createAnnouncer: platform.createAnnouncer,
          }),
        }),
      ],
    });
    const sortable = createSortableLists(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    for (const [listId, listItems] of Object.entries(lists)) {
      const left = listId === 'left' ? 0 : 200;
      const { el: container, detach: detachContainer } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      container.setAttribute(
        'aria-label',
        listId === 'left' ? 'Left' : 'Right'
      );
      const listDroppable = sortable.list(listId);
      cleanups.push(detachContainer);
      cleanups.push(drop(listDroppable)(container) as () => void);
      listItems.forEach((item, i) => {
        const { el, detach } = box(
          container,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        el.setAttribute('aria-label', item.id.toUpperCase());
        elements[item.id] = el;
        const entities = sortable.item(item);
        cleanups.push(detach);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }
    const region = () => document.querySelector('[aria-live]')?.textContent;

    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(elements['a']!, 'ArrowRight');
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'c']);
    expect(region()).toBe('Moved A to position 1 of 2 in Right');

    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'a']);
    expect(region()).toBe('Moved A to position 2 of 2 in Right');

    fireKey(elements['a']!, 'ArrowLeft');
    expect(ids(lists['left'] ?? [])).toEqual(['b', 'a']);
    expect(ids(lists['right'] ?? [])).toEqual(['c']);
    expect(region()).toBe('Moved A to position 2 of 2 in Left');

    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('idle');
    expect(ids(lists['left'] ?? [])).toEqual(['b', 'a']);
    expect(region()).toBe('Dropped A at position 2 of 2 in Left');

    // Cancelling a cross-list keyboard move restores the slot and roving
    // tab stops/focus once the restore has settled.
    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowRight');
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'a']);
    fireKey(elements['a']!, 'Escape');
    expect(ids(lists['left'] ?? [])).toEqual(['b', 'a']);
    expect(ids(lists['right'] ?? [])).toEqual(['c']);
    await Promise.resolve();
    expect(document.activeElement).toBe(elements['a']);
    expect(elements['a']!.getAttribute('tabindex')).toBe('0');
    expect(elements['b']!.getAttribute('tabindex')).toBe('-1');
    expect(elements['c']!.getAttribute('tabindex')).toBe('0');

    // The right list has keyboard pickup disabled.
    fireKey(elements['c']!, ' ');
    expect(status(dnd)).toBe('idle');
    expect(region()).toBe('C is disabled');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('orders measured lists spatially and appends unmeasured lists after them', () => {
    let lists: Record<string, Item[]> = {
      middle: [{ id: 'm' }],
      hidden: [{ id: 'h' }],
      first: [{ id: 'f' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableLists(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    for (const [listId, left] of [
      ['middle', 200],
      ['first', 0],
    ] as const) {
      const { el: container, detach: detachContainer } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detachContainer);
      cleanups.push(drop(sortable.list(listId))(container) as () => void);
      lists[listId]!.forEach((item, i) => {
        const { el, detach } = box(
          container,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        elements[item.id] = el;
        cleanups.push(detach);
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }
    // `hidden` has no bound list element, so it is unmeasured. Declaration
    // order puts it between the two measured lists; spatial order must skip
    // it and move from `first` (x=0) to `middle` (x=200).
    fireKey(elements['f']!, ' ');
    fireKey(elements['f']!, 'ArrowRight');
    expect(ids(lists['first'] ?? [])).toEqual([]);
    expect(ids(lists['middle'] ?? [])).toEqual(['f', 'm']);
    expect(ids(lists['hidden'] ?? [])).toEqual(['h']);
    fireKey(elements['f']!, 'Escape');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('restores focus to a remounted source after cross-list moves and cancel', async () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
          scheduleRender();
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
      ],
    });
    const sortable = createSortableLists(dnd, listOptions);
    const containers: Record<string, HTMLElement> = {};
    const containerCleanups: (() => void)[] = [];
    for (const [listId, left] of [
      ['left', 0],
      ['right', 200],
    ] as const) {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      containers[listId] = el;
      containerCleanups.push(detach);
      containerCleanups.push(drop(sortable.list(listId))(el) as () => void);
    }
    let elements: Record<string, HTMLElement> = {};
    let itemCleanups: (() => void)[] = [];
    let renderScheduled = false;
    function renderItems() {
      for (const cleanup of itemCleanups) {
        cleanup();
      }
      itemCleanups = [];
      for (const el of Object.values(elements)) {
        el.remove();
      }
      elements = {};
      for (const [listId, listItems] of Object.entries(lists)) {
        const container = containers[listId]!;
        listItems.forEach((item, i) => {
          const { el, detach } = box(
            container,
            `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
          );
          el.setAttribute('aria-label', item.id.toUpperCase());
          elements[item.id] = el;
          itemCleanups.push(detach);
          const entities = sortable.item(item);
          itemCleanups.push(drag(entities.draggable)(el) as () => void);
          itemCleanups.push(drop(entities.droppable)(el) as () => void);
        });
      }
    }
    function scheduleRender() {
      if (renderScheduled) {
        return;
      }
      renderScheduled = true;
      queueMicrotask(() => {
        renderScheduled = false;
        renderItems();
      });
    }
    renderItems();

    const firstA = elements['a']!;
    firstA.focus();
    fireKey(firstA, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(firstA, 'ArrowRight');
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'c']);

    // The keyed render remounts `a` in the new list asynchronously; focus
    // follows the freshly bound source.
    await Promise.resolve();
    expect(elements['a']).not.toBe(firstA);
    expect(containers['right']!.contains(elements['a']!)).toBe(true);
    expect(document.activeElement).toBe(elements['a']);

    fireKey(elements['a']!, 'Escape');
    expect(status(dnd)).toBe('idle');
    expect(ids(lists['left'] ?? [])).toEqual(['a', 'b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c']);
    await Promise.resolve();
    await Promise.resolve();
    expect(containers['left']!.contains(elements['a']!)).toBe(true);
    expect(document.activeElement).toBe(elements['a']);

    for (const cleanup of itemCleanups) cleanup();
    for (const cleanup of containerCleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('keeps the ghost aligned with the dragged item after keyboard moves', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
          // Mirror a Svelte render: layout updates asynchronously after state.
          queueMicrotask(() => {
            items.forEach((item, i) => {
              elements[item.id]!.style.top = `${i * 60}px`;
            });
          });
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform: { ...platform, rootElement: () => portal },
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
        ghost({ shouldGhost: () => true }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(detach);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    fireKey(elements['a']!, ' ');
    const clone = portal.children[0] as HTMLElement;
    expect(clone).toBeDefined();
    expect(clone.style.translate).toBe('0px');

    fireKey(elements['a']!, 'ArrowDown');
    await Promise.resolve();
    expect(clone.style.translate).toBe('0px 60px');

    fireKey(elements['a']!, 'ArrowDown');
    await Promise.resolve();
    expect(clone.style.translate).toBe('0px 120px');

    fireKey(elements['a']!, 'Escape');
    expect(portal.children).toHaveLength(0);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    portal.remove();
    document.body.replaceChildren();
  });

  it('aligns the ghost with the item across lists rather than the list centre', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    let render = () => {};
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
          // Mirror a Svelte render: layout updates asynchronously after state.
          queueMicrotask(render);
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform: { ...platform, rootElement: () => portal },
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
        ghost({ shouldGhost: () => true }),
      ],
    });
    const sortable = createSortableLists(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    const containers: Record<string, HTMLElement> = {};
    for (const [listId, listItems] of Object.entries(lists)) {
      const left = listId === 'left' ? 0 : 200;
      const { el: container, detach } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      containers[listId] = container;
      cleanups.push(detach);
      cleanups.push(drop(sortable.list(listId))(container) as () => void);
      listItems.forEach((item) => {
        const { el, detach: detachItem } = box(
          document.body,
          `position:absolute;left:${left}px;top:0;width:100px;height:50px;`
        );
        elements[item.id] = el;
        cleanups.push(detachItem);
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }
    render = () => {
      for (const [listId, listItems] of Object.entries(lists)) {
        listItems.forEach((item, i) => {
          const el = elements[item.id]!;
          el.style.left = `${containers[listId]!.style.left}`;
          el.style.top = `${i * 60}px`;
        });
      }
    };
    render();

    fireKey(elements['a']!, ' ');
    const clone = portal.children[0] as HTMLElement;
    fireKey(elements['a']!, 'ArrowRight');
    await Promise.resolve();
    // a moved to the top of the right list at (200, 0), so the ghost
    // shifts right by 200px from its pickup position at (0, 0).
    expect(clone.style.translate).toBe('200px');

    fireKey(elements['a']!, 'ArrowDown');
    await Promise.resolve();
    expect(clone.style.translate).toBe('200px 60px');

    fireKey(elements['a']!, 'Escape');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    portal.remove();
    document.body.replaceChildren();
  });

  it('autoscrolls an oversized keyboard-dragged item using the move direction', async () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const heights: Record<string, number> = { a: 20, b: 150, c: 5 };
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    const { el: container, detach: detachContainer } = box(
      document.body,
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;'
    );
    cleanups.push(detachContainer);
    const content = document.createElement('div');
    content.style.cssText = 'position:relative;height:1000px;';
    container.appendChild(content);

    const render = () => {
      let top = 0;
      for (const item of items) {
        const el = elements[item.id]!;
        el.style.top = `${top}px`;
        top += heights[item.id]!;
      }
    };
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          items = applyItemMove(items, move);
          // Mirror a Svelte render: layout updates asynchronously after state.
          queueMicrotask(render);
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
        autoscroll(),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    let top = 0;
    for (const item of items) {
      const el = document.createElement('div');
      const height = heights[item.id]!;
      el.style.cssText = `position:absolute;left:0;top:${top}px;width:100px;height:${height}px;`;
      content.appendChild(el);
      elements[item.id] = el;
      top += height;
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    }

    fireKey(elements['b']!, ' ');
    // Swapping the 150px item past the 5px item leaves its bounds spanning
    // both edge zones (top 25px, bottom 175px) while its midpoint stays in
    // the middle of the container. The downward keyboard move supplies the
    // direction so autoscroll starts instead of stalling.
    fireKey(elements['b']!, 'ArrowDown');
    await vi.waitFor(() => expect(container.scrollTop).toBeGreaterThan(0), {
      timeout: 1500,
    });
    fireKey(elements['b']!, 'Escape');

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('shares the configured axis between the preset and keyboard navigation', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
      axis: 'x',
    });
    const keyboard = sortableKeyboard(listOptions);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements: Record<string, HTMLElement> = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${i * 60}px;top:0;width:50px;height:50px;`
      );
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(detach);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowRight');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, 'ArrowLeft');
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    fireKey(elements['a']!, 'Escape');

    // The pointer preset reads the same config: past b's midpoint (x=85)
    // places a after b along the horizontal axis.
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 105, y: 10 });
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    stopDrag(dnd, 1);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (shared context)', () => {
  it('uses accepts to keep overlapping sortables from targeting each other', () => {
    interface Card {
      id: string;
      title: string;
    }
    const isItem = (value: unknown): value is Item =>
      typeof value === 'object' && value !== null && 'tag' in value;
    const isCard = (value: unknown): value is Card =>
      typeof value === 'object' && value !== null && 'title' in value;

    let lists: Record<'left' | 'right', Item[]> = {
      left: [{ id: 'a', tag: 'item' }],
      right: [{ id: 'b', tag: 'item' }],
    };
    let columns: Card[] = [
      { id: 'c1', title: 'One' },
      { id: 'c2', title: 'Two' },
    ];
    const listConfig = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
        },
      }),
      accepts: isItem,
    });
    const columnConfig = sortableConfig({
      items: () => columns,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(columns, move);
          columns = next;
        },
      }),
      axis: 'x',
      accepts: isCard,
    });
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item | Card>(),
      plugins: [],
    });
    const items = createSortableLists(dnd, listConfig);
    const columnSortable = createSortableList(dnd, columnConfig);
    const cleanups: (() => void)[] = [];

    // Two columns side by side; each has a list container and its items.
    const listEls: Partial<Record<'left' | 'right', HTMLElement>> = {};
    columns.forEach((column, i) => {
      const { el: columnEl, detach: detachColumn } = box(
        document.body,
        `position:absolute;left:${i * 160}px;top:0;width:150px;height:200px;`
      );
      cleanups.push(detachColumn);
      const columnEntities = columnSortable.item(column);
      cleanups.push(drag(columnEntities.draggable)(columnEl) as () => void);
      cleanups.push(drop(columnEntities.droppable)(columnEl) as () => void);
      const listId = i === 0 ? 'left' : 'right';
      const { el: listEl, detach: detachList } = box(
        columnEl,
        'position:absolute;inset:0;'
      );
      listEls[listId] = listEl;
      cleanups.push(detachList);
    });
    for (const [listId, listItems] of Object.entries(lists) as [
      'left' | 'right',
      Item[],
    ][]) {
      const listDroppable = items.list(listId);
      const container = listEls[listId === 'left' ? 'left' : 'right']!;
      cleanups.push(drop(listDroppable)(container) as () => void);
      listItems.forEach((item, i) => {
        const { el, detach } = box(
          container,
          `position:absolute;left:10px;top:${i * 60 + 10}px;width:100px;height:50px;`
        );
        cleanups.push(detach);
        const entities = items.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Item drag over the column container targets the item list, never the
    // column's own droppable, and moves across lists (below the item's
    // midpoint, so after it).
    start(1, 'a');
    moveDrag(dnd, 1, { x: 180, y: 50 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:right$/);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'a']);
    stopDrag(dnd, 1);
    expect(ids(lists['left'] ?? [])).toEqual([]);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'a']);

    // Column drag over the other column targets only the column sortable
    // (past its midpoint, so after it).
    start(2, 'c1');
    moveDrag(dnd, 2, { x: 250, y: 10 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c2');
    expect(ids(columns)).toEqual(['c2', 'c1']);
    stopDrag(dnd, 2);
    expect(ids(columns)).toEqual(['c2', 'c1']);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'a']);

    for (const cleanup of cleanups) cleanup();
    items[Symbol.dispose]();
    columnSortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('keeps targets eligible when a shared-context source is removed mid-drag', () => {
    interface Card {
      id: string;
      title: string;
    }
    const isItem = (value: unknown): value is Item =>
      typeof value === 'object' && value !== null && 'tag' in value;
    const isCard = (value: unknown): value is Card =>
      typeof value === 'object' && value !== null && 'title' in value;
    let lists: Record<'left', Item[]> = {
      left: [{ id: 'a', tag: 'item' }],
    };
    let cards: Card[] = [{ id: 'c1', title: 'One' }];
    const listConfig = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
        },
      }),
      accepts: isItem,
    });
    const cardConfig = sortableConfig({
      items: () => cards,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(cards, move);
          cards = next;
        },
      }),
      accepts: isCard,
    });
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item | Card>(),
      plugins: [],
    });
    const itemSortable = createSortableLists(dnd, listConfig);
    const cardSortable = createSortableList(dnd, cardConfig);
    const cleanups: (() => void)[] = [];

    const { el: listEl, detach: detachList } = box(
      document.body,
      'position:absolute;left:0;top:0;width:150px;height:200px;'
    );
    cleanups.push(detachList);
    cleanups.push(drop(itemSortable.list('left'))(listEl) as () => void);
    const { el: itemEl, detach: detachItem } = box(
      listEl,
      'position:absolute;left:10px;top:10px;width:100px;height:50px;'
    );
    cleanups.push(detachItem);
    const itemEntities = itemSortable.item(lists['left']![0]!);
    cleanups.push(drag(itemEntities.draggable)(itemEl) as () => void);
    cleanups.push(drop(itemEntities.droppable)(itemEl) as () => void);

    const { el: cardEl, detach: detachCard } = box(
      document.body,
      'position:absolute;left:200px;top:0;width:100px;height:50px;'
    );
    cleanups.push(detachCard);
    const cardEntities = cardSortable.item(cards[0]!);
    cleanups.push(drag(cardEntities.draggable)(cardEl) as () => void);
    cleanups.push(drop(cardEntities.droppable)(cardEl) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'c1',
      point: { x: 210, y: 10 },
      shape: { left: 200, top: 0, width: 100, height: 50 },
    });
    cards = [];
    // The foreign card no longer has a live payload; targeting must not
    // invoke its throwing provider, so the removed-source error still
    // surfaces from drop delivery instead.
    expect(() => moveDrag(dnd, 1, { x: 20, y: 120 })).not.toThrow();
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:left$/);
    expect(() => stopDrag(dnd, 1)).toThrow(/no longer in the lists/);
    expect(operation(dnd)).toBeUndefined();

    for (const cleanup of cleanups) cleanup();
    itemSortable[Symbol.dispose]();
    cardSortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('accepts every source without resolving payloads when no predicate is configured', () => {
    let items: Item[] = [{ id: 'a' }];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const { el: itemEl, detach: detachItem } = box(
      document.body,
      'position:absolute;left:0;top:0;width:100px;height:50px;'
    );
    cleanups.push(detachItem);
    const entities = sortable.item(items[0]!);
    cleanups.push(drag(entities.draggable)(itemEl) as () => void);
    cleanups.push(drop(entities.droppable)(itemEl) as () => void);

    const { el: sourceEl, detach: detachSource } = box(
      document.body,
      'position:absolute;left:200px;top:0;width:100px;height:50px;'
    );
    cleanups.push(detachSource);
    const source = createDraggable<Item, Item, typeof platform>(dnd, {
      id: 'src',
      data: () => {
        throw new Error('payload must not be read during targeting');
      },
    });
    cleanups.push(drag(source)(sourceEl) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 210, y: 10 },
      shape: { left: 200, top: 0, width: 100, height: 50 },
    });
    expect(() => moveDrag(dnd, 1, { x: 20, y: 20 })).not.toThrow();
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:a');
    stopDrag(dnd, 1, { canceled: true });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('rethrows unrelated source payload errors during targeting', () => {
    let items: Item[] = [{ id: 'a' }];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
        accepts: () => true,
      })
    );
    const cleanups: (() => void)[] = [];
    const { el: itemEl, detach: detachItem } = box(
      document.body,
      'position:absolute;left:0;top:0;width:100px;height:50px;'
    );
    cleanups.push(detachItem);
    const entities = sortable.item(items[0]!);
    cleanups.push(drag(entities.draggable)(itemEl) as () => void);
    cleanups.push(drop(entities.droppable)(itemEl) as () => void);

    const { el: sourceEl, detach: detachSource } = box(
      document.body,
      'position:absolute;left:200px;top:0;width:100px;height:50px;'
    );
    cleanups.push(detachSource);
    const source = createDraggable<Item, Item, typeof platform>(dnd, {
      id: 'src',
      data: () => {
        throw new Error('payload provider failed');
      },
    });
    cleanups.push(drag(source)(sourceEl) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 210, y: 10 },
      shape: { left: 200, top: 0, width: 100, height: 50 },
    });
    expect(() => moveDrag(dnd, 1, { x: 20, y: 20 })).toThrow(
      'payload provider failed'
    );
    stopDrag(dnd, 1, { canceled: true });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('dispatches keyboard navigation across several configs in one recipe', () => {
    interface Card {
      id: string;
      title: string;
    }
    const isItem = (value: unknown): value is Item =>
      typeof value === 'object' && value !== null && 'tag' in value;
    const isCard = (value: unknown): value is Card =>
      typeof value === 'object' && value !== null && 'title' in value;
    let items: Item[] = [
      { id: 'a', tag: 'item' },
      { id: 'b', tag: 'item' },
    ];
    let columns: Card[] = [
      { id: 'c1', title: 'One' },
      { id: 'c2', title: 'Two' },
    ];
    const listConfig = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
      accepts: isItem,
    });
    const columnConfig = sortableConfig({
      items: () => columns,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(columns, move);
          columns = next;
        },
      }),
      axis: 'x',
      accepts: isCard,
    });
    const keyboard = sortableKeyboard(listConfig, columnConfig);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item | Card>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const itemSortable = createSortableList(dnd, listConfig);
    const columnSortable = createSortableList(dnd, columnConfig);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[item.id] = el;
      cleanups.push(detach);
      const entities = itemSortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });
    columns.forEach((column, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${200 + i * 60}px;top:0;width:50px;height:50px;`
      );
      elements[column.id] = el;
      cleanups.push(detach);
      const entities = columnSortable.item(column);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    // Items use the vertical config.
    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a']);
    fireKey(elements['a']!, 'Escape');
    expect(ids(items)).toEqual(['a', 'b']);

    // Columns use the horizontal config.
    fireKey(elements['c1']!, ' ');
    fireKey(elements['c1']!, 'ArrowRight');
    expect(ids(columns)).toEqual(['c2', 'c1']);
    fireKey(elements['c1']!, ' ');
    expect(ids(columns)).toEqual(['c2', 'c1']);

    for (const cleanup of cleanups) cleanup();
    itemSortable[Symbol.dispose]();
    columnSortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable descriptors', () => {
  it('returns fresh descriptors whose attachments replace the current registration', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const el = document.createElement('div');
    el.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:50px;';
    document.body.appendChild(el);

    const first = sortable.item(items[0]!);
    expect(first.draggable).toBeDefined();
    expect(sortable.item(items[0]!).draggable).not.toBe(first.draggable);
    expect(sortable.item(items[0]!).droppable).not.toBe(first.droppable);

    // Repeated calls return fresh descriptors until attached; attaching the
    // fresh pair replaces both registrations by id.
    const second = sortable.item(items[0]!);
    const detachDrag = drag(first.draggable)(el) as () => void;
    const detachDrop = drop(first.droppable)(el) as () => void;
    expect(payloadOf(first.draggable)).toEqual(items[0]);

    detachDrag();
    detachDrop();
    const detachFreshDrag = drag(second.draggable)(el) as () => void;
    const detachFreshDrop = drop(second.droppable)(el) as () => void;
    items = items.map((item) =>
      item.id === 'a' ? { ...item, tag: 'updated' } : item
    );
    expect(payloadOf(first.draggable)).toEqual(
      expect.objectContaining({ id: 'a', tag: 'updated' })
    );
    expect(elementOf(first.draggable)).toBe(el);
    expect(elementOf(second.draggable)).toBe(el);

    detachFreshDrag();
    detachFreshDrop();
    expect(elementOf(first.draggable)).toBeUndefined();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    el.remove();
  });
});

describe('sortable (removed item)', () => {
  it('surfaces the removed-item error on drop and still cancels/cleans up', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const sequence: string[] = [];
    subscribe(dnd, 'cancel', () => sequence.push('cancel'));
    subscribe(dnd, 'drop', () => sequence.push('drop'));
    subscribe(dnd, 'finish', ({ reason }) => sequence.push(`finish:${reason}`));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    // Remove the item from the lists while its drag is still active and
    // its descriptor is still attached.
    items = items.filter((item) => item.id !== 'a');
    expect(() => stopDrag(dnd, 1)).toThrow(/no longer in the lists/);

    expect(sequence).toEqual(['cancel', 'finish:cancel']);
    expect(ids(items)).toEqual(['b', 'c']);
    expect(operation(dnd)).toBeUndefined();
    expect(isOver(sortable.item({ id: 'b' }).droppable)).toBe(false);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

// ── Ported from other libraries' sortable suites ──
//
// dnd-kit (sortable-horizontal), pragmatic-drag-and-drop hitbox/reorder,
// SortableJS multi-list transfers, and @hello-pangea/dnd nested/reorder
// flows exercise the paths below: horizontal axis, non-live placement,
// reorder-inside-the-destination-list after a transfer, and the
// interactions of the cancel-restore with beforeDrop/disposal.

function attachItems<ListId extends string>(
  parent: HTMLElement,
  sortable: SortableList<Item, ListId, Item, typeof platform>,
  list: readonly Item[],
  cssForIndex: (index: number) => string
): (() => void)[] {
  const cleanups: (() => void)[] = [];
  list.forEach((item, i) => {
    const { el, detach } = box(parent, cssForIndex(i));
    cleanups.push(detach);
    const entities = sortable.item(item);
    cleanups.push(drag(entities.draggable)(el) as () => void);
    cleanups.push(drop(entities.droppable)(el) as () => void);
  });
  return cleanups;
}

describe('sortable clipping', () => {
  it('ignores fully clipped items when targeting', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const { el: scroller, detach: detachScroller } = box(
      document.body,
      'position:absolute;left:0;top:0;width:120px;height:100px;overflow:hidden;'
    );
    const cleanups = attachItems(
      scroller,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    // c sits entirely below the scroller's clip box: it must not become
    // the target even though the raw layout rect contains the point.
    moveDrag(dnd, 1, { x: 10, y: 140 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    // A partially clipped visible item still targets normally.
    moveDrag(dnd, 1, { x: 10, y: 80 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');

    stopDrag(dnd, 1);
    for (const cleanup of cleanups) cleanup();
    detachScroller();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
});

describe('sortable (horizontal axis)', () => {
  it('reorders right and left by midpoint and restores the dragged item on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
        axis: 'x',
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:${i * 60}px;top:0;width:50px;height:50px;`
    );

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 50, height: 50 },
      });

    // c's midpoint is x=145: past it appends a.
    start(1, 'a');
    moveDrag(dnd, 1, { x: 170, y: 10 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    // Between b's (85) and c's (145) midpoints places a before c.
    moveDrag(dnd, 1, { x: 100, y: 10 });
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    // Just past the first item's start (within half the dragged width)
    // still targets the start and places a before b.
    start(2, 'a');
    moveDrag(dnd, 2, { x: -10, y: 10 });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
  });
});

describe('sortable (live: false)', () => {
  it('places only at drop and leaves items untouched on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          live: false,
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Moves do not reorder while live is off…
    start(1, 'a');
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    moveDrag(dnd, 1, { x: 10, y: 130 });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    // …the drop places by the resting pointer: y=130 is in c's first
    // half (below b's midpoint, above c's), so a goes before c.
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    // A cancel with live off never touched the items at all.
    start(2, 'a');
    moveDrag(dnd, 2, { x: 10, y: 160 });
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
  });
});

describe('sortable (foreign drops)', () => {
  it('reports a dropped foreign payload as an insertion through onMove', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const externalItem: Item = { id: 'x', tag: 'external' };
    const moves: SortableMove<Item, string>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            moves.push(move);
            items = applyItemMove(items, move);
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const externalDraggable = createDraggable(dnd, {
      id: externalItem.id,
      data: () => externalItem,
    });
    const externalEl = box(
      document.body,
      'position:absolute;left:0;top:200px;width:100px;height:50px;'
    );
    cleanups.push(externalEl.detach);
    cleanups.push(
      drag(externalDraggable)(externalEl.el) as unknown as () => void
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: externalItem.id,
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    // Foreign payloads are reported on release, not as live previews.
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    expect(moves).toEqual([]);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    stopDrag(dnd, 1);
    expect(moves).toEqual([
      {
        item: externalItem,
        to: { listId: '', index: 1 },
      },
    ]);
    expect(Object.hasOwn(moves[0]!, 'from')).toBe(false);
    expect(ids(items)).toEqual(['a', 'x', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('inserts a foreign payload into a list container with its resolved position', () => {
    interface Columns {
      left: Item[];
      right: Item[];
    }
    let lists: Columns = {
      left: [{ id: 'a' }],
      right: [{ id: 'b' }],
    };
    const externalItem: Item = { id: 'x', tag: 'external' };
    const moves: SortableMove<Item, 'left' | 'right'>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent: moveBehavior({
          onMove: (move) => {
            moves.push(move);
            const next: Columns = {
              left: [...lists.left],
              right: [...lists.right],
            };
            if (move.from) {
              next[move.from.listId].splice(move.from.index, 1);
            }
            if (move.to) {
              next[move.to.listId].splice(move.to.index, 0, move.item);
            }
            lists = next;
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    for (const [listId, items] of Object.entries(lists) as [
      keyof Columns,
      Item[],
    ][]) {
      const x = listId === 'left' ? 0 : 200;
      const container = box(
        document.body,
        `position:absolute;left:${x}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(container.detach);
      cleanups.push(
        drop(sortable.list(listId))(container.el) as unknown as () => void
      );
      cleanups.push(
        ...attachItems(
          container.el,
          sortable,
          items,
          (i) =>
            `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        )
      );
    }
    const externalDraggable = createDraggable(dnd, {
      id: externalItem.id,
      data: () => externalItem,
    });
    const externalEl = box(
      document.body,
      'position:absolute;left:0;top:250px;width:100px;height:50px;'
    );
    cleanups.push(externalEl.detach);
    cleanups.push(
      drag(externalDraggable)(externalEl.el) as unknown as () => void
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: externalItem.id,
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 210, y: 100 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:right$/);
    expect(moves).toEqual([]);
    stopDrag(dnd, 1);

    expect(moves).toEqual([
      {
        item: externalItem,
        to: { listId: 'right', index: 1 },
      },
    ]);
    expect(Object.hasOwn(moves[0]!, 'from')).toBe(false);
    expect(ids(lists.left)).toEqual(['a']);
    expect(ids(lists.right)).toEqual(['b', 'x']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (multi list, transfer then reorder)', () => {
  it('reorders inside the destination list after a cross-list transfer', () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }],
      right: [{ id: 'b' }, { id: 'c' }],
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyListsMove(lists, move);
            lists = next;
          },
        }),
      })
    );

    const cleanups: (() => void)[] = [];
    for (const [listId, listItems] of Object.entries(lists)) {
      const x = listId === 'left' ? 0 : 200;
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${x}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detach);
      cleanups.push(drop(sortable.list(listId))(el) as () => void);
      cleanups.push(
        ...attachItems(
          el,
          sortable,
          listItems,
          (i) =>
            `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        )
      );
    }

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Transfer a into right, appended after c…
    start(1, 'a');
    moveDrag(dnd, 1, { x: 210, y: 100 });
    expect(ids(lists['left'] ?? [])).toEqual([]);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'c', 'a']);
    // …then keep dragging inside right to above b's midpoint: a moves
    // to the front of its new list immediately, before the drop.
    moveDrag(dnd, 1, { x: 210, y: 10 });
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 1);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'b', 'c']);

    // And back: c from right to the (now empty) left list, then cancel
    // restores c to the right list at its drag-start index.
    start(2, 'c');
    moveDrag(dnd, 2, { x: 10, y: 10 });
    expect(ids(lists['left'] ?? [])).toEqual(['c']);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'b']);
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(lists['left'] ?? [])).toEqual([]);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (cancel interactions)', () => {
  it('restores the dragged item when beforeDrop vetoes the drop', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const changes: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
            changes.push(ids(next).join(','));
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const offBeforeDrop = subscribe(dnd, 'beforeDrop', (e) =>
      e.preventDefault()
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    // The veto downgrades the stop to a cancel, so the live preview is
    // rolled back to the dragged item's origin instead of being committed.
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(changes.at(-1)).toBe('a,b,c');

    offBeforeDrop();
    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
  });

  it('preserves another concurrent drag reorder when one drag cancels', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Drag 1 moves a before c: [b, a, c, d].
    start(1, 'a');
    moveDrag(dnd, 1, { x: 10, y: 130 });
    expect(ids(items)).toEqual(['b', 'a', 'c', 'd']);

    // Drag 2 moves d to the front: [d, b, a, c].
    start(2, 'd');
    moveDrag(dnd, 2, { x: 10, y: 58 });
    expect(ids(items)).toEqual(['d', 'b', 'a', 'c']);

    // Canceling drag 1 restores only a to its original index, keeping
    // drag 2's reorder of d.
    stopDrag(dnd, 1, { canceled: true });
    expect(ids(items)).toEqual(['a', 'd', 'b', 'c']);

    // Canceling drag 2 then restores d to its drag-start index.
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['a', 'b', 'c', 'd']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
  });

  it('no longer restores the dragged item on cancel after the sortable is disposed', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    sortable[Symbol.dispose]();

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    // The droppable hooks themselves still place live…
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    // …but with the origin/restore handlers unsubscribed, a cancel
    // no longer rolls the preview back.
    stopDrag(dnd, 1, { canceled: true });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    dnd[Symbol.dispose]();
  });
});

describe('sortable (sticky targets)', () => {
  function verticalItems(
    parent: HTMLElement,
    ids: readonly string[]
  ): Record<string, HTMLElement> {
    const elements: Record<string, HTMLElement> = {};
    ids.forEach((id, i) => {
      const { el } = box(
        parent,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[id] = el;
    });
    return elements;
  }

  it('retains the last target and live placement when sticky', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    let overCount = 0;
    subscribe(dnd, 'over', () => overCount++);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    const overs = overCount;

    // Far outside every droppable: sticky retains c and the preview.
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    expect(overCount).toBe(overs);

    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });

  it('does not retain the dragged item itself or remove it on outside drop', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          items = applyItemMove(items, move);
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    // The first pointer move can still be inside the dragged item's own
    // element, which must not become a sticky drop-out fallback.
    moveDrag(dnd, 1, { x: 10, y: 20 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:a');
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('places a live: false sticky drop at the last hovered point', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        live: false,
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');

    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    stopDrag(dnd, 1);
    // Placed using the remembered hit (y=160 appends), not the exit point.
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    // Explicit cancel always restores the original slot.
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 2, { x: 10, y: 70 });
    moveDrag(dnd, 2, { x: 500, y: 500 });
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });

  it('clears retention when the last target is disabled or removed from the lists', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    let disabledB = false;
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    for (let i = 0; i < 3; i++) {
      const item = items[i]!;
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      const entities = sortable.item(
        item,
        item.id === 'b' ? { disabled: () => disabledB } : undefined
      );
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    }

    const start = (pointerId: number) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'c',
        point: { x: 10, y: 130 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    start(1);
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    expect(ids(items)).toEqual(['a', 'c', 'b']);
    disabledB = true;
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    // Removing the retained target from the lists invalidates its token.
    disabledB = false;
    start(2);
    moveDrag(dnd, 2, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    expect(ids(items)).toEqual(['a', 'c', 'b']);
    items = items.filter((item) => item.id !== 'b');
    moveDrag(dnd, 2, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    stopDrag(dnd, 2);
    expect(ids(items)).toEqual(['a', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('clears retention when the last target descriptor is detached or replaced', () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({ onMove: () => {} }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    let detachBDrop: (() => void) | undefined;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[item.id] = el;
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      const detachDrop = drop(entities.droppable)(el) as () => void;
      if (item.id === 'b') {
        detachBDrop = detachDrop;
      } else {
        cleanups.push(detachDrop);
      }
    }

    const start = (pointerId: number) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'c',
        point: { x: 10, y: 130 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    start(1);
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    detachBDrop!();
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 1);

    // Reattach a fresh descriptor and replace it mid-drag: the old token
    // does not carry over to the replacement.
    const freshB = sortable.item(items.find((item) => item.id === 'b')!);
    const detachFreshB = drop(freshB.droppable)(elements['b']!) as () => void;
    start(2);
    moveDrag(dnd, 2, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    detachFreshB();
    const replacementB = sortable.item(items.find((item) => item.id === 'b')!);
    const detachReplacementB = drop(replacementB.droppable)(
      elements['b']!
    ) as () => void;
    cleanups.push(detachReplacementB);
    moveDrag(dnd, 2, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 2);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('does not outrank a real lower-priority target with a retained list fallback', () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          lists = next;
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    for (const [listId, listItems] of Object.entries(lists)) {
      const left = listId === 'left' ? 0 : 200;
      const { el: listEl } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(drop(sortable.list(listId))(listEl) as () => void);
      listItems.forEach((item, i) => {
        const { el } = box(
          listEl,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }
    const zoneEl = document.createElement('div');
    zoneEl.style.cssText =
      'position:absolute;left:500px;top:0;width:100px;height:100px;';
    document.body.append(zoneEl);
    let zoneDrops = 0;
    const zone = createDroppable(dnd, {
      id: 'zone',
      onDrop: () => zoneDrops++,
    });
    cleanups.push(drop(zone)(zoneEl) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 100 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:left$/);

    // Outside every list and zone, sticky retains the list target.
    moveDrag(dnd, 1, { x: 500, y: 300 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:left$/);

    // A real priority-0 target outside the list beats the priority-1
    // list fallback.
    moveDrag(dnd, 1, { x: 550, y: 50 });
    expect(targetIdOf(operation(dnd)!)).toBe('zone');
    stopDrag(dnd, 1);
    expect(zoneDrops).toBe(1);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('clears retention when a retained gap target list disappears', () => {
    const lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    const listOptions = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent: moveBehavior({
        live: false,
        onMove: (move) => {
          const next = applyListsMove(lists, move);
          Object.assign(lists, next);
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableLists(dnd, listOptions);
    const cleanups: (() => void)[] = [];
    lists['left']!.forEach((item, i) => {
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });
    const gap = sortable.gap('right', 0);
    const gapEl = box(
      document.body,
      'position:absolute;left:200px;top:0;width:100px;height:50px;'
    );
    cleanups.push(drop(gap)(gapEl.el) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 210, y: 10 });
    expect(isOver(gap)).toBe(true);
    expect(targetIdOf(operation(dnd)!)).toBeDefined();

    // The gap droppable is still attached, but its list is gone.
    delete lists['right'];
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    stopDrag(dnd, 1);
    expect(ids(lists['left']!)).toEqual(['a', 'b']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('does not apply sticky retention to keyboard-driven drags', async () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const keyboard = sortableKeyboard(listOptions);
    const sticky = stickyTargets(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(resolveTarget),
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({
          navigation: keyboard.navigation,
          roving: rovingFocus(),
        }),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const elements = verticalItems(document.body, ['a', 'b', 'c']);
    const cleanups: (() => void)[] = [];
    items.forEach((item) => {
      const el = elements[item.id]!;
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    fireKey(elements['a']!, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    await Promise.resolve();
    const op = operation(dnd)!;
    expect(targetIdOf(op)).toBeDefined();
    // Moving a keyboard-claimed pointer outside every target must not
    // retain the last target through sticky.
    moveDrag(dnd, op.pointerId, { x: 500, y: 500 });
    expect(targetIdOf(op)).toBeUndefined();
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, 'Escape');
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (remove on drop out)', () => {
  it('removes the dragged item on release outside every list and restores on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const dropOut = removeOnDropOut(listOptions);
    const dnd = createDnd({
      resolveTarget: dropOut.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const finishes: string[] = [];
    subscribe(dnd, 'finish', ({ reason }) => finishes.push(reason));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:a');
    // Drop-out is not a real target: revert the live preview to the origin.
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c']);
    expect(finishes).toEqual(['drop']);

    // Explicit cancellation outside every list restores the item.
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'b',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 2, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'c']);
    expect(finishes).toEqual(['drop', 'cancel']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });

  it('reports drop-out removals to onMove without a target position', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const moves: Array<{
      id: string;
      from?: { listId: string; index: number };
      to?: { listId: string; index: number };
    }> = [];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          moves.push({ id: move.item.id, from: move.from, to: move.to });
          items = applyItemMove(items, move);
        },
      }),
    });
    const dropOut = removeOnDropOut(listOptions);
    const dnd = createDnd({
      resolveTarget: dropOut.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 500, y: 500 });
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c']);
    expect(moves).toEqual([
      { id: 'a', from: { listId: '', index: 0 }, to: undefined },
    ]);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('takes precedence over sticky outside list bounds but still restores on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const sticky = stickyTargets(listOptions);
    const dropOut = removeOnDropOut(listOptions);
    const dnd = createDnd({
      resolveTarget: sticky.resolveTarget(dropOut.resolveTarget(resolveTarget)),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const finishes: string[] = [];
    subscribe(dnd, 'finish', ({ reason }) => finishes.push(reason));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    moveDrag(dnd, 1, { x: 500, y: 500 });
    // Drop-out replaces sticky retention outside the list bounds.
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:a');
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c']);
    expect(finishes).toEqual(['drop']);

    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'b',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 2, { x: 10, y: 100 });
    moveDrag(dnd, 2, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['b', 'c']);
    expect(finishes).toEqual(['drop', 'cancel']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });

  it('is prevented when restrictToBounds keeps the pointer over the list', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const dropOut = removeOnDropOut(listOptions);
    const dnd = createDnd({
      resolveTarget: dropOut.resolveTarget(resolveTarget),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
      modifiers: [
        restrictToBounds(
          () => ({ left: 0, top: 0, width: 150, height: 300 }),
          10
        ),
      ],
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    // Clamped to x in [15, 55] and y in [15, 255], keeping the shape inside
    // bounds and the pointer over the list instead of dropping out.
    moveDrag(dnd, 1, { x: 500, y: 160 });
    expect(currentPointOf(op)).toEqual({ x: 55, y: 160 });
    expect(targetIdOf(op)).toBe('sortable-item:c');
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });

  it('respects a custom base resolver target that default collisions do not produce', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const listOptions = sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove: (move) => {
          const next = applyItemMove(items, move);
          items = next;
        },
      }),
    });
    const dropOut = removeOnDropOut(listOptions);
    const dnd = createDnd({
      resolveTarget: dropOut.resolveTarget((dnd, op) =>
        currentPointOf(op).x > 400
          ? droppables(dnd).get('zone')
          : resolveTarget(dnd, op)
      ),
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sortable = createSortableList(dnd, listOptions);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    // Off the default collision area so only the custom resolver selects it.
    const { el: zoneEl } = box(
      document.body,
      'position:absolute;left:1000px;top:1000px;width:50px;height:50px;'
    );
    let zoneDrops = 0;
    const zone = createDroppable(dnd, {
      id: 'zone',
      onDrop: () => zoneDrops++,
    });
    cleanups.push(drop(zone)(zoneEl) as () => void);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBe('zone');
    stopDrag(dnd, 1);
    expect(zoneDrops).toBe(1);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (locked and disabled items)', () => {
  it('keeps locked items droppable, blocks disabled targets and reads both lazily', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    let bLocked = true;
    let cDisabled = true;
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [keyboardSensor({ navigation: pointerNavigation() })],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({
          onMove: (move) => {
            const next = applyItemMove(items, move);
            items = next;
          },
        }),
      })
    );
    const elements: Record<string, HTMLElement> = {};
    const draggables: Record<
      string,
      Draggable<Item, Item, typeof platform>
    > = {};
    const droppables: Record<
      string,
      ReturnType<typeof sortable.item>['droppable']
    > = {};
    const cleanups: (() => void)[] = [];
    items.forEach((item, i) => {
      const { el } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      elements[item.id] = el;
      const entities = sortable.item(
        item,
        item.id === 'b'
          ? { locked: () => bLocked }
          : item.id === 'c'
            ? { disabled: () => cDisabled }
            : undefined
      );
      draggables[item.id] = entities.draggable;
      droppables[item.id] = entities.droppable;
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    // A locked item is disabled for dragging but remains a drop target.
    expect(isDisabled(draggables['b']!)).toBe(true);
    expect(isDisabled(droppables['b']!)).toBe(false);
    // A disabled item is disabled for both dragging and receiving.
    expect(isDisabled(draggables['c']!)).toBe(true);
    expect(isDisabled(droppables['c']!)).toBe(true);
    fireKey(elements['b']!, ' ');
    expect(status(dnd)).toBe('idle');
    fireKey(elements['c']!, ' ');
    expect(status(dnd)).toBe('idle');

    // Lazy readers take effect without recreating descriptors.
    bLocked = false;
    cDisabled = false;
    expect(isDisabled(draggables['b']!)).toBe(false);
    expect(isDisabled(droppables['c']!)).toBe(false);
    bLocked = true;
    cDisabled = true;

    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    // Dropping c onto locked b reorders: locked still receives.
    start(1, 'c');
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:b');
    stopDrag(dnd, 1);
    expect(ids(items)).toEqual(['a', 'c', 'b']);

    // Disabled c rejects drops (far enough from b for no overshoot).
    start(2, 'a');
    moveDrag(dnd, 2, { x: 10, y: 150 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    stopDrag(dnd, 2);
    expect(ids(items)).toEqual(['a', 'c', 'b']);

    // Re-enabling through the same descriptor restores targeting.
    cDisabled = false;
    start(3, 'a');
    moveDrag(dnd, 3, { x: 10, y: 150 });
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-item:c');
    stopDrag(dnd, 3);
    expect(ids(items)).toEqual(['c', 'a', 'b']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('reads item option getters on every check', () => {
    let locked = true;
    let disabled = false;
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => [{ id: 'a' }],
        onEvent: moveBehavior({ onMove: () => {} }),
      })
    );
    const entities = sortable.item(
      { id: 'a' },
      {
        get locked() {
          return locked ? () => true : undefined;
        },
        get disabled() {
          return disabled ? () => true : undefined;
        },
      }
    );

    expect(isDisabled(entities.draggable)).toBe(true);
    expect(isDisabled(entities.droppable)).toBe(false);

    locked = false;
    expect(isDisabled(entities.draggable)).toBe(false);

    disabled = true;
    expect(isDisabled(entities.draggable)).toBe(true);
    expect(isDisabled(entities.droppable)).toBe(true);

    disabled = false;
    expect(isDisabled(entities.draggable)).toBe(false);
    expect(isDisabled(entities.droppable)).toBe(false);

    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
});

describe('sortable raw events', () => {
  it('emits pointer lifecycle events and composes with moveBehavior', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const events: SortableEvent<Item, string>[] = [];
    const move = moveBehavior<Item, string>({
      onMove(next) {
        items = applyItemMove(items, next);
      },
    });
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent(event, context) {
          events.push(event);
          move(event, context);
        },
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      dragId: 1,
      phase: 'start',
      operation: 'pointer',
      source: {
        kind: 'list',
        item: { id: 'a' },
        position: { listId: '', index: 0 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(Object.hasOwn(events[0]!, 'target')).toBe(false);

    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      source: {
        position: { listId: '', index: 0 },
        origin: { listId: '', index: 0 },
      },
      target: {
        listId: '',
        item: { id: 'c' },
        index: 2,
        edge: 'after',
      },
    });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    // Leaving every target emits a targetless over whose source reflects
    // the live preview position; the behavior restores the origin slot.
    moveDrag(dnd, 1, { x: 10, y: 500 });
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      source: {
        position: { listId: '', index: 2 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(Object.hasOwn(events.at(-1)!, 'target')).toBe(false);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    stopDrag(dnd, 1);
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      operation: 'pointer',
      source: {
        kind: 'list',
        item: { id: 'a' },
        position: { listId: '', index: 2 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(events.at(-1)!.target?.item).toMatchObject({ id: 'c' });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('tracks reactive hover edges per item', () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: moveBehavior({ live: false, onMove: () => {} }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    expect(sortable.edge(items[0]!)).toBeUndefined();
    expect(sortable.edge(items[1]!)).toBeUndefined();

    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(sortable.edge(items[1]!)).toBe('before');
    expect(sortable.edge(items[2]!)).toBeUndefined();

    moveDrag(dnd, 1, { x: 10, y: 100 });
    expect(sortable.edge(items[1]!)).toBe('after');

    moveDrag(dnd, 1, { x: 10, y: 200 });
    expect(sortable.edge(items[1]!)).toBeUndefined();

    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(sortable.edge(items[1]!)).toBe('before');
    stopDrag(dnd, 1);
    expect(sortable.edge(items[1]!)).toBeUndefined();

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('emits only a foreign drop event with a foreign source', () => {
    const items: Item[] = [{ id: 'a' }, { id: 'b' }];
    const externalItem: Item = { id: 'x', tag: 'external' };
    const events: SortableEvent<Item, string>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: (event) => events.push(event),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const externalDraggable = createDraggable(dnd, {
      id: externalItem.id,
      data: () => externalItem,
    });
    const externalEl = box(
      document.body,
      'position:absolute;left:0;top:200px;width:100px;height:50px;'
    );
    cleanups.push(externalEl.detach);
    cleanups.push(
      drag(externalDraggable)(externalEl.el) as unknown as () => void
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: externalItem.id,
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(events).toEqual([]);
    expect(sortable.edge(items[1]!)).toBe('before');

    moveDrag(dnd, 1, { x: 10, y: 100 });
    expect(events).toEqual([]);
    expect(sortable.edge(items[1]!)).toBe('after');

    moveDrag(dnd, 1, { x: 10, y: 200 });
    expect(events).toEqual([]);
    expect(sortable.edge(items[1]!)).toBeUndefined();

    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(sortable.edge(items[1]!)).toBe('before');
    stopDrag(dnd, 1);
    expect(sortable.edge(items[1]!)).toBeUndefined();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      phase: 'drop',
      operation: 'pointer',
      source: { kind: 'foreign', item: externalItem },
      target: {
        listId: '',
        item: { id: 'b' },
        index: 1,
        edge: 'before',
      },
    });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('emits keyboard over/drop/cancel events with the drag-start origin', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const events: SortableEvent<Item, string>[] = [];
    const move = moveBehavior<Item, string>({
      onMove(next) {
        items = applyItemMove(items, next);
      },
    });
    const config = sortableConfig({
      items: () => items,
      onEvent(event, context) {
        events.push(event);
        move(event, context);
      },
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, config);
    const elements: Record<string, HTMLElement> = {};
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    items.forEach((item) => {
      const el = document.body.children[items.indexOf(item)] as HTMLElement;
      elements[item.id] = el;
    });

    fireKey(elements['a']!, ' ');
    expect(events[0]).toMatchObject({
      phase: 'start',
      operation: 'keyboard',
      source: {
        kind: 'list',
        item: { id: 'a' },
        position: { listId: '', index: 0 },
        origin: { listId: '', index: 0 },
      },
    });
    fireKey(elements['a']!, 'ArrowDown');
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      operation: 'keyboard',
      source: {
        position: { listId: '', index: 0 },
        origin: { listId: '', index: 0 },
      },
      target: {
        listId: '',
        item: { id: 'b' },
        index: 1,
      },
    });
    expect(events.at(-1)!.target).not.toHaveProperty('edge');
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    fireKey(elements['a']!, 'ArrowDown');
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      operation: 'keyboard',
      source: {
        position: { listId: '', index: 1 },
        origin: { listId: '', index: 0 },
      },
      target: {
        listId: '',
        item: { id: 'c' },
        index: 2,
      },
    });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    fireKey(elements['a']!, ' ');
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      operation: 'keyboard',
      source: {
        position: { listId: '', index: 2 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(Object.hasOwn(events.at(-1)!, 'target')).toBe(false);
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    // Escape cancels the current drag and restores its drag-start slot.
    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowUp');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, 'Escape');
    expect(events.at(-1)).toMatchObject({
      phase: 'cancel',
      operation: 'keyboard',
      source: {
        position: { listId: '', index: 1 },
        origin: { listId: '', index: 2 },
      },
    });
    expect(ids(items)).toEqual(['b', 'c', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (swap behavior)', () => {
  it('swaps once on drop without previewing while hovering', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const swaps: SortableSwap<Item, string>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: swapBehavior({
          onSwap(swap) {
            swaps.push(swap);
            items = applyItemSwap(items, swap);
          },
        }),
      })
    );
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const start = (pointerId: number, sourceId: string) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId,
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    start(1, 'a');
    moveDrag(dnd, 1, { x: 10, y: 70 });
    moveDrag(dnd, 1, { x: 10, y: 160 });
    expect(swaps).toEqual([]);
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    stopDrag(dnd, 1);
    expect(swaps).toHaveLength(1);
    expect(swaps.at(-1)).toMatchObject({
      item: { id: 'a' },
      from: { listId: '', index: 0 },
      target: { id: 'c' },
      to: { listId: '', index: 2 },
    });
    expect(ids(items)).toEqual(['c', 'b', 'a']);

    // Cancel leaves items untouched because hovering never mutated them.
    items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    start(2, 'a');
    moveDrag(dnd, 2, { x: 10, y: 70 });
    stopDrag(dnd, 2, { canceled: true });
    expect(ids(items)).toEqual(['a', 'b', 'c']);
    expect(swaps).toHaveLength(1);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('swaps across lists on drop and leaves both lists untouched on cancel', () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }],
      right: [{ id: 'b' }, { id: 'c' }],
    };
    const swaps: SortableSwap<Item, string>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent: swapBehavior({
          onSwap(swap) {
            swaps.push(swap);
            lists = applyListsSwap(lists, swap);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    for (const [listId, listItems] of Object.entries(lists)) {
      const left = listId === 'left' ? 0 : 200;
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${left}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detach);
      listItems.forEach((item, i) => {
        const { el: itemEl, detach: detachItem } = box(
          el,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        cleanups.push(detachItem);
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(itemEl) as () => void);
        cleanups.push(drop(entities.droppable)(itemEl) as () => void);
      });
    }

    const start = (pointerId: number) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'a',
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    start(1);
    moveDrag(dnd, 1, { x: 210, y: 10 });
    expect(ids(lists['left'] ?? [])).toEqual(['a']);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'c']);
    expect(swaps).toEqual([]);
    stopDrag(dnd, 1, { canceled: true });
    expect(ids(lists['left'] ?? [])).toEqual(['a']);
    expect(ids(lists['right'] ?? [])).toEqual(['b', 'c']);

    start(2);
    moveDrag(dnd, 2, { x: 210, y: 10 });
    stopDrag(dnd, 2);
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['a', 'c']);
    expect(swaps).toHaveLength(1);
    expect(swaps.at(-1)).toMatchObject({
      from: { listId: 'left', index: 0 },
      to: { listId: 'right', index: 0 },
    });

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('swaps immediately on keyboard steps and restores with reverse swaps on Escape', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const config = sortableConfig({
      items: () => items,
      onEvent: swapBehavior({
        onSwap(swap) {
          items = applyItemSwap(items, swap);
        },
      }),
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, config);
    const elements: Record<string, HTMLElement> = {};
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    items.forEach((item) => {
      const el = document.body.children[items.indexOf(item)] as HTMLElement;
      elements[item.id] = el;
    });

    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    fireKey(elements['a']!, 'Escape');
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowDown');
    fireKey(elements['a']!, ' ');
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('swaps with the last item when a keyboard step lands past a shorter list', () => {
    let lists: Record<'left' | 'right', Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }],
    };
    const events: SortableEvent<Item, 'left' | 'right'>[] = [];
    const swap = swapBehavior<Item, 'left' | 'right'>({
      onSwap(swap) {
        lists = applyListsSwap(lists, swap);
      },
    });
    const config = sortableConfig({
      lists: () => asListsMap(lists),
      onEvent(event, context) {
        events.push(event);
        swap(event, context);
      },
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableLists(dnd, config);
    const cleanups: (() => void)[] = [];
    const elements: Record<string, HTMLElement> = {};
    for (const [listId, listItems] of Object.entries(lists)) {
      const x = listId === 'left' ? 0 : 200;
      const { el, detach } = box(
        document.body,
        `position:absolute;left:${x}px;top:0;width:120px;height:200px;`
      );
      cleanups.push(detach);
      cleanups.push(
        drop(sortable.list(listId as 'left' | 'right'))(el) as () => void
      );
      listItems.forEach((item, i) => {
        const { el: itemEl, detach: detachItem } = box(
          el,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        cleanups.push(detachItem);
        elements[item.id] = itemEl;
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(itemEl) as () => void);
        cleanups.push(drop(entities.droppable)(itemEl) as () => void);
      });
    }

    fireKey(elements['b']!, ' ');
    fireKey(elements['b']!, 'ArrowRight');
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      operation: 'keyboard',
      target: { listId: 'right', index: 1, item: { id: 'c' } },
    });
    expect(ids(lists.left)).toEqual(['a', 'c']);
    expect(ids(lists.right)).toEqual(['b']);
    // Escape reverses the fallback swap as well.
    fireKey(elements['b']!, 'Escape');
    expect(ids(lists.left)).toEqual(['a', 'b']);
    expect(ids(lists.right)).toEqual(['c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (raw keyboard terminal events)', () => {
  it('reports keyboard trigger release without a core target as a drop', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const events: SortableEvent<Item, string>[] = [];
    const move = moveBehavior<Item, string>({
      onMove(next) {
        items = applyItemMove(items, next);
      },
    });
    const config = sortableConfig({
      items: () => items,
      onEvent(event, context) {
        events.push(event);
        move(event, context);
      },
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget: (ctx, op) =>
        op.kind === 'keyboard' ? undefined : resolveTarget(ctx, op),
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, config);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const elements: Record<string, HTMLElement> = {};
    items.forEach((item) => {
      const el = document.body.children[items.indexOf(item)] as HTMLElement;
      elements[item.id] = el;
    });

    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, ' ');
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      operation: 'keyboard',
      source: {
        kind: 'list',
        item: { id: 'a' },
        position: { listId: '', index: 1 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(Object.hasOwn(events.at(-1)!, 'target')).toBe(false);
    expect(ids(items)).toEqual(['b', 'a', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('reports a beforeDrop veto on keyboard release as a cancel and restores', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const events: SortableEvent<Item, string>[] = [];
    const move = moveBehavior<Item, string>({
      onMove(next) {
        items = applyItemMove(items, next);
      },
    });
    const config = sortableConfig({
      items: () => items,
      onEvent(event, context) {
        events.push(event);
        move(event, context);
      },
    });
    const keyboard = sortableKeyboard(config);
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [
        keyboard.plugin,
        keyboardSensor({ navigation: keyboard.navigation }),
      ],
    });
    const sortable = createSortableList(dnd, config);
    const cleanups = attachItems(
      document.body,
      sortable,
      items,
      (i) => `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
    );
    const elements: Record<string, HTMLElement> = {};
    items.forEach((item) => {
      const el = document.body.children[items.indexOf(item)] as HTMLElement;
      elements[item.id] = el;
    });
    const offBeforeDrop = subscribe(dnd, 'beforeDrop', (event) =>
      event.preventDefault()
    );

    fireKey(elements['a']!, ' ');
    fireKey(elements['a']!, 'ArrowDown');
    expect(ids(items)).toEqual(['b', 'a', 'c']);
    fireKey(elements['a']!, ' ');
    expect(events.at(-1)).toMatchObject({
      phase: 'cancel',
      operation: 'keyboard',
      source: {
        kind: 'list',
        item: { id: 'a' },
        position: { listId: '', index: 1 },
        origin: { listId: '', index: 0 },
      },
    });
    expect(Object.hasOwn(events.at(-1)!, 'target')).toBe(false);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    offBeforeDrop();
    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (swap drop targets)', () => {
  it('swaps only when dropped on an item, not on a list target', () => {
    let lists: { main: Item[] } = { main: [{ id: 'a' }, { id: 'b' }] };
    const events: SortableEvent<Item, 'main'>[] = [];
    const swap = swapBehavior<Item, 'main'>({
      onSwap(next) {
        lists = { main: applyItemSwap(lists.main, next) };
      },
    });
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent(event, context) {
          events.push(event);
          swap(event, context);
        },
      })
    );
    const cleanups: (() => void)[] = [];
    const { el: listEl, detach: detachList } = box(
      document.body,
      'position:absolute;left:0;top:0;width:120px;height:250px;'
    );
    cleanups.push(detachList);
    cleanups.push(drop(sortable.list('main'))(listEl) as unknown as () => void);
    cleanups.push(
      ...attachItems(
        listEl,
        sortable,
        lists.main,
        (i) =>
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      )
    );

    const start = (pointerId: number) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'a',
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 100, height: 50 },
      });

    start(1);
    moveDrag(dnd, 1, { x: 10, y: 70 });
    expect(ids(lists.main)).toEqual(['a', 'b']);
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      target: { listId: 'main', index: 0, item: { id: 'b' }, edge: 'before' },
    });

    // Moving into the empty area below the items yields a list target;
    // dropping there does not swap.
    moveDrag(dnd, 1, { x: 10, y: 180 });
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      target: { listId: 'main', index: 1 },
    });
    expect(events.at(-1)!.target).not.toHaveProperty('item');
    expect(ids(lists.main)).toEqual(['a', 'b']);

    stopDrag(dnd, 1);
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      target: { listId: 'main', index: 1 },
    });
    expect(ids(lists.main)).toEqual(['a', 'b']);

    // Dropping on an item commits one swap.
    start(2);
    moveDrag(dnd, 2, { x: 10, y: 70 });
    stopDrag(dnd, 2);
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      target: { listId: 'main', index: 0, item: { id: 'b' } },
    });
    expect(ids(lists.main)).toEqual(['b', 'a']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});

describe('sortable (gap droppables)', () => {
  it('targets explicit insertion gaps and reports isOver on the gap', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const events: SortableEvent<Item, ''>[] = [];
    const move = moveBehavior<Item, ''>({
      live: false,
      onMove(next) {
        items = applyItemMove(items, next);
      },
    });
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent(event, context) {
          events.push(event);
          move(event, context);
        },
      })
    );
    const cleanups: (() => void)[] = [];
    const addBox = (css: string) => {
      const added = box(document.body, css);
      cleanups.push(added.detach);
      return added.el;
    };

    // Gaps sit before a, between a/b, between b/c, and after c.
    const gaps = [0, 1, 2, 3].map((index) => {
      const droppable = sortable.gap('', index);
      cleanups.push(
        drop(droppable)(
          addBox(
            `position:absolute;left:0;top:${index * 50}px;width:100px;height:10px;`
          )
        ) as () => void
      );
      return droppable;
    });
    items.forEach((item, i) => {
      const el = addBox(
        `position:absolute;left:0;top:${i * 50 + 10}px;width:100px;height:40px;`
      );
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 20 },
      shape: { left: 0, top: 10, width: 100, height: 40 },
    });

    // Gap 2 is the rendered slot before c; removing a first shifts it to 1.
    moveDrag(dnd, 1, { x: 10, y: 105 });
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      target: { listId: '', index: 1 },
    });
    expect(events.at(-1)!.target).not.toHaveProperty('item');
    expect(events.at(-1)!.target).not.toHaveProperty('edge');
    expect(isOver(gaps[2]!)).toBe(true);
    expect(isOver(gaps[1]!)).toBe(false);
    expect(ids(items)).toEqual(['a', 'b', 'c']);

    moveDrag(dnd, 1, { x: 10, y: 155 });
    expect(events.at(-1)).toMatchObject({
      phase: 'over',
      target: { listId: '', index: 2 },
    });
    expect(isOver(gaps[2]!)).toBe(false);
    expect(isOver(gaps[3]!)).toBe(true);

    stopDrag(dnd, 1);
    expect(events.at(-1)).toMatchObject({
      phase: 'drop',
      target: { listId: '', index: 2 },
    });
    expect(ids(items)).toEqual(['b', 'c', 'a']);
    expect(gaps.every((gap) => !isOver(gap))).toBe(true);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('moves into another list through a gap target', () => {
    let lists: { left: Item[]; right: Item[] } = {
      left: [{ id: 'a' }],
      right: [{ id: 'b' }, { id: 'c' }],
    };
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap(lists),
        onEvent: moveBehavior({
          live: false,
          onMove(next) {
            lists = applyListsMove(lists, next);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const addBox = (parent: HTMLElement, css: string) => {
      const added = box(parent, css);
      cleanups.push(added.detach);
      return added.el;
    };
    const leftEl = addBox(
      document.body,
      'position:absolute;left:0;top:0;width:100px;height:200px;'
    );
    const rightEl = addBox(
      document.body,
      'position:absolute;left:120px;top:0;width:100px;height:200px;'
    );
    cleanups.push(drop(sortable.list('left'))(leftEl) as () => void);
    cleanups.push(drop(sortable.list('right'))(rightEl) as () => void);
    for (const [listEl, items] of [
      [leftEl, lists.left],
      [rightEl, lists.right],
    ] as const) {
      items.forEach((item, i) => {
        const el = addBox(
          listEl,
          `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
        );
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    }
    // Gap between b and c in right.
    const gap = sortable.gap('right', 1);
    cleanups.push(
      drop(gap)(
        addBox(
          rightEl,
          'position:absolute;left:0;top:50px;width:100px;height:10px;'
        )
      ) as () => void
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 130, y: 55 });
    expect(isOver(gap)).toBe(true);
    stopDrag(dnd, 1);
    expect(ids(lists.left)).toEqual([]);
    expect(ids(lists.right)).toEqual(['b', 'a', 'c']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('scopes gaps per sortable config in a shared context', () => {
    let firstItems: Item[] = [{ id: 'a' }, { id: 'b' }];
    let secondItems: Item[] = [{ id: 'x' }, { id: 'y' }];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const first = createSortableList(
      dnd,
      sortableConfig({
        items: () => firstItems,
        onEvent: moveBehavior({
          live: false,
          onMove: (move) => {
            firstItems = applyItemMove(firstItems, move);
          },
        }),
      })
    );
    const second = createSortableList(
      dnd,
      sortableConfig({
        items: () => secondItems,
        onEvent: moveBehavior({
          live: false,
          onMove: (move) => {
            secondItems = applyItemMove(secondItems, move);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const addBox = (css: string) => {
      const added = box(document.body, css);
      cleanups.push(added.detach);
      return added.el;
    };
    const appendItems = (
      sortable: SortableList<Item, '', Item, typeof platform>,
      items: Item[],
      left: number
    ) => {
      items.forEach((item, index) => {
        const el = addBox(
          `position:absolute;left:${left}px;top:${index * 60}px;width:100px;height:50px;`
        );
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    };
    appendItems(first, firstItems, 0);
    appendItems(second, secondItems, 150);
    const firstGap = first.gap('', 2);
    const secondGap = second.gap('', 2);
    cleanups.push(
      drop(firstGap)(
        addBox('position:absolute;left:0;top:120px;width:100px;height:20px;')
      ) as () => void
    );
    cleanups.push(
      drop(secondGap)(
        addBox(
          'position:absolute;left:150px;top:120px;width:100px;height:20px;'
        )
      ) as () => void
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 130 });
    expect(isOver(firstGap)).toBe(true);
    expect(isOver(secondGap)).toBe(false);
    stopDrag(dnd, 1);
    expect(ids(firstItems)).toEqual(['b', 'a']);
    expect(ids(secondItems)).toEqual(['x', 'y']);

    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 160, y: 10 },
      shape: { left: 150, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 2, { x: 160, y: 130 });
    expect(isOver(secondGap)).toBe(true);
    expect(isOver(firstGap)).toBe(false);
    stopDrag(dnd, 2);
    expect(ids(firstItems)).toEqual(['b', 'a']);
    expect(ids(secondItems)).toEqual(['y', 'x']);

    for (const cleanup of cleanups) cleanup();
    first[Symbol.dispose]();
    second[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('scopes list targets per sortable config in a shared context', () => {
    let firstItems: Item[] = [{ id: 'a' }, { id: 'b' }];
    let secondItems: Item[] = [{ id: 'x' }, { id: 'y' }];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const first = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap({ main: firstItems }),
        onEvent: moveBehavior({
          live: false,
          onMove: (move) => {
            firstItems = applyItemMove(firstItems, move);
          },
        }),
      })
    );
    const second = createSortableLists(
      dnd,
      sortableConfig({
        lists: () => asListsMap({ main: secondItems }),
        onEvent: moveBehavior({
          live: false,
          onMove: (move) => {
            secondItems = applyItemMove(secondItems, move);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const addBox = (css: string) => {
      const added = box(document.body, css);
      cleanups.push(added.detach);
      return added.el;
    };
    const appendList = (
      sortable: ReturnType<
        typeof createSortableLists<Item, 'main', Item, typeof platform>
      >,
      items: Item[],
      left: number
    ) => {
      const container = addBox(
        `position:absolute;left:${left}px;top:0;width:100px;height:200px;`
      );
      cleanups.push(drop(sortable.list('main'))(container) as () => void);
      items.forEach((item, index) => {
        const el = addBox(
          `position:absolute;left:${left}px;top:${index * 60}px;width:100px;height:50px;`
        );
        const entities = sortable.item(item);
        cleanups.push(drag(entities.draggable)(el) as () => void);
        cleanups.push(drop(entities.droppable)(el) as () => void);
      });
    };
    appendList(first, firstItems, 0);
    appendList(second, secondItems, 150);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 180 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:main$/);
    stopDrag(dnd, 1);
    expect(ids(firstItems)).toEqual(['b', 'a']);
    expect(ids(secondItems)).toEqual(['x', 'y']);

    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 160, y: 10 },
      shape: { left: 150, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 2, { x: 160, y: 180 });
    expect(targetIdOf(operation(dnd)!)).toMatch(/^sortable-list:[^:]+:main$/);
    stopDrag(dnd, 2);
    expect(ids(firstItems)).toEqual(['b', 'a']);
    expect(ids(secondItems)).toEqual(['y', 'x']);

    for (const cleanup of cleanups) cleanup();
    first[Symbol.dispose]();
    second[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });

  it('does not trigger a swap when dropped on a gap', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }];
    const swaps: SortableSwap<Item, ''>[] = [];
    const dnd = createDnd({
      resolveTarget,
      platform,
      itemType: itemType<Item>(),
      plugins: [],
    });
    const sortable = createSortableList(
      dnd,
      sortableConfig({
        items: () => items,
        onEvent: swapBehavior({
          onSwap(swap) {
            swaps.push(swap);
            items = applyItemSwap(items, swap);
          },
        }),
      })
    );
    const cleanups: (() => void)[] = [];
    const gap = sortable.gap('', 2);
    const { el: gapEl, detach: detachGap } = box(
      document.body,
      'position:absolute;left:0;top:120px;width:100px;height:10px;'
    );
    cleanups.push(detachGap);
    cleanups.push(drop(gap)(gapEl) as () => void);
    items.forEach((item, i) => {
      const { el, detach } = box(
        document.body,
        `position:absolute;left:0;top:${i * 60}px;width:100px;height:50px;`
      );
      cleanups.push(detach);
      const entities = sortable.item(item);
      cleanups.push(drag(entities.draggable)(el) as () => void);
      cleanups.push(drop(entities.droppable)(el) as () => void);
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 100, height: 50 },
    });
    moveDrag(dnd, 1, { x: 10, y: 125 });
    expect(isOver(gap)).toBe(true);
    stopDrag(dnd, 1);
    expect(swaps).toEqual([]);
    expect(ids(items)).toEqual(['a', 'b']);

    for (const cleanup of cleanups) cleanup();
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    document.body.replaceChildren();
  });
});
