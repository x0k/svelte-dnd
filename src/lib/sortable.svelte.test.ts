import { describe, expect, it } from 'vitest';

import {
  createDnd,
  createDroppable,
  payloadOf,
  drag,
  drop,
  isOver,
  moveDrag,
  operation,
  startDrag,
  stopDrag,
  targetIdOf,
  type Draggable,
} from './index.ts';
import { createSortableList, createSortableLists } from './plugins/sortable.ts';
import { resolveTarget } from './targeting.ts';

interface Item {
  id: string;
  tag?: string;
}

const ids = (items: readonly Item[]): string[] => items.map((item) => item.id);

function box(
  parent: HTMLElement,
  cssText: string
): { el: HTMLElement; detach: () => void } {
  const el = document.createElement('div');
  el.style.cssText = cssText;
  parent.append(el);
  return { el, detach: () => el.remove() };
}

describe('sortable (single list)', () => {
  it('reorders live by midpoint and restores the snapshot on cancel', () => {
    let items: Item[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const changes: string[] = [];
    const dnd = createDnd<Item>({ resolveTarget });
    const sortable = createSortableList(dnd, {
      items: () => items,
      onItemsChange: (next) => {
        items = next;
        changes.push(ids(next).join(','));
      },
    });

    const cleanups: (() => void)[] = [];
    const draggablesById = new Map<string, Draggable<Item, Item>>();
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

    // Cancel: snapshot taken at start is restored.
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
    expect(payloadOf(draggablesById.get('a'))).toEqual(
      expect.objectContaining({ id: 'a', tag: 'new' })
    );

    for (const cleanup of cleanups) {
      cleanup();
    }
    dnd[Symbol.dispose]();
  });
});

describe('sortable (multi list)', () => {
  it('moves items across lists live, into empty lists, and restores on cancel', () => {
    let lists: Record<string, Item[]> = {
      left: [{ id: 'a' }, { id: 'b' }],
      right: [{ id: 'c' }, { id: 'd' }],
      empty: [],
    };
    const dnd = createDnd<Item>({ resolveTarget });
    const sortable = createSortableLists(dnd, {
      lists: () => lists,
      onListsChange: (next) => {
        lists = next;
      },
    });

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
    expect(targetIdOf(operation(dnd)!)).toBe('sortable-list:right');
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
    // and the live preview reverts to the snapshot while still
    // dragging instead of lingering in its last slot. Re-entering
    // re-places; releasing outside cancels.
    // (State here: left [b], right [c, d, a].)
    start(3, 'b');
    moveDrag(dnd, 3, { x: 210, y: 100 });
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a', 'b']);
    moveDrag(dnd, 3, { x: 210, y: 500 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(isOver(listDroppables['right']!)).toBe(false);
    expect(ids(lists['left'] ?? [])).toEqual(['b']);
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a']);
    moveDrag(dnd, 3, { x: 210, y: 100 });
    expect(ids(lists['right'] ?? [])).toEqual(['c', 'd', 'a', 'b']);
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

describe('sortable reserved droppable ids', () => {
  it('throws when a consumer droppable already uses a sortable-owned id', () => {
    const dnd = createDnd<Item>({ resolveTarget });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const consumer = createDroppable(dnd, { id: 'sortable-item:a' });
    drop(consumer)(el);

    const sortable = createSortableList(dnd, {
      items: () => [{ id: 'a' }],
      onItemsChange: () => {},
    });
    expect(() => sortable.item({ id: 'a' })).toThrow(/sortable-item:a/);

    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
    el.remove();
  });
});
