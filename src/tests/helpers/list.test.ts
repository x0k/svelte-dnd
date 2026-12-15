import { describe, expect, it } from 'vitest';

import { insertItem, moveItem, removeItem } from '#lib/helpers/list.js';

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

  it('removeItem removes by id and is a no-op for missing ids', () => {
    expect(removeItem(items, 'b')).toEqual([a, c, d]);
    expect(removeItem(items, 'missing')).toBe(items);
    expect(items).toEqual([a, b, c, d]);
  });
});
