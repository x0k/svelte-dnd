import { describe, expect, it } from 'vitest';

import { insertItem, moveItem, removeItem } from './list.ts';

const a = { id: 'a' };
const b = { id: 'b' };
const c = { id: 'c' };
const d = { id: 'd' };
const items = [a, b, c, d];

describe('list moves', () => {
  it('moveItem moves before the target and appends without one', () => {
    expect(moveItem(items, 'a', 'c')).toEqual([b, a, c, d]);
    expect(moveItem(items, 'd', 'b')).toEqual([a, d, b, c]);
    expect(moveItem(items, 'a')).toEqual([b, c, d, a]);
    // Immutability: the input array is untouched.
    expect(items).toEqual([a, b, c, d]);
  });

  it('moveItem returns the same reference when already placed or missing', () => {
    expect(moveItem(items, 'b', 'c')).toBe(items);
    expect(moveItem(items, 'd')).toBe(items);
    expect(moveItem(items, 'missing', 'a')).toBe(items);
    expect(moveItem(items, 'a', 'missing')).toEqual([b, c, d, a]);
  });

  it('insertItem inserts new items and moves existing ones', () => {
    const x = { id: 'x' };
    expect(insertItem(items, x, 'b')).toEqual([a, x, b, c, d]);
    expect(insertItem(items, x)).toEqual([a, b, c, d, x]);
    expect(insertItem(items, b, 'd')).toEqual([a, c, b, d]);
    expect(insertItem(items, b, 'c')).toBe(items);
    expect(items).toEqual([a, b, c, d]);
  });

  it('works with numeric, symbol, and zero ids', () => {
    const sym = Symbol('s');
    const numeric = [{ id: 0 }, { id: 1 }, { id: sym }];
    expect(moveItem(numeric, 0)).toEqual([{ id: 1 }, { id: sym }, { id: 0 }]);
    expect(moveItem(numeric, sym, 0)).toEqual([
      { id: sym },
      { id: 0 },
      { id: 1 },
    ]);
    expect(moveItem(numeric, 1, 0)).toEqual([
      { id: 1 },
      { id: 0 },
      { id: sym },
    ]);
    expect(insertItem(numeric, { id: 2 }, 0)).toEqual([
      { id: 2 },
      { id: 0 },
      { id: 1 },
      { id: sym },
    ]);
    expect(removeItem(numeric, sym)).toEqual([{ id: 0 }, { id: 1 }]);
    // No-op identity holds for falsy ids too.
    expect(moveItem(numeric, 0, 1)).toBe(numeric);
  });

  // Ported from pragmatic-drag-and-drop's reorder suite ("moving relative
  // to self should do nothing") and dnd-kit's move edge cases.
  it('moving or inserting an item before itself is a no-op', () => {
    expect(moveItem(items, 'b', 'b')).toBe(items);
    expect(moveItem(items, 'd', 'd')).toBe(items);
    expect(insertItem(items, b, 'b')).toBe(items);
    const single = [a];
    expect(insertItem(single, a)).toBe(single);
    expect(moveItem(single, 'a', 'a')).toBe(single);
  });

  it('moveItem moves backward by one and insertItem appends for unknown targets', () => {
    expect(moveItem(items, 'c', 'b')).toEqual([a, c, b, d]);
    expect(moveItem(items, 'b', 'a')).toEqual([b, a, c, d]);
    const x = { id: 'x' };
    expect(insertItem(items, x, 'missing')).toEqual([a, b, c, d, x]);
    expect(insertItem(items, x, 'a')).toEqual([x, a, b, c, d]);
    expect(items).toEqual([a, b, c, d]);
  });

  it('handles empty and single-element arrays', () => {
    const empty: { id: string }[] = [];
    expect(moveItem(empty, 'a')).toBe(empty);
    expect(removeItem(empty, 'a')).toBe(empty);
    expect(insertItem(empty, a)).toEqual([a]);
    expect(removeItem([a], 'a')).toEqual([]);
    expect(moveItem([a], 'a')).toEqual([a]);
  });

  it('removeItem removes by id and is a no-op for missing ids', () => {
    expect(removeItem(items, 'b')).toEqual([a, c, d]);
    expect(removeItem(items, 'missing')).toBe(items);
    expect(items).toEqual([a, b, c, d]);
  });
});
