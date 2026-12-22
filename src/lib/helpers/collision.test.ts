import { describe, expect, it } from 'vitest';

import {
  closestCenter,
  insertionIndex,
  midpoint,
  rectContains,
  rectIntersection,
} from './collision.js';

const rect = {
  left: 0,
  top: 0,
  width: 100,
  height: 100,
  right: 100,
  bottom: 100,
  x: 0,
  y: 0,
  toJSON: () => ({}),
} as DOMRect;

describe('collision detectors', () => {
  it('rectContains hits inside and misses outside', () => {
    const shape = { left: 0, top: 0, width: 0, height: 0 };
    expect(rectContains({ point: { x: 50, y: 50 }, shape }, rect)).toBe(0);
    expect(rectContains({ point: { x: 0, y: 0 }, shape }, rect)).toBe(0);
    expect(rectContains({ point: { x: 150, y: 50 }, shape }, rect)).toBeNull();
    expect(rectContains({ point: { x: 50, y: -1 }, shape }, rect)).toBeNull();
  });

  it('rectIntersection scores negative overlap area and misses disjoint rects', () => {
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    // Overlap with `rect` (0..100)² is 50×50.
    expect(rectIntersection({ point: { x: 0, y: 0 }, shape }, rect)).toBe(
      -2500
    );
    const disjoint = { ...shape, left: 200 };
    expect(
      rectIntersection({ point: { x: 0, y: 0 }, shape: disjoint }, rect)
    ).toBeNull();
  });

  it('midpoint returns the rect centre', () => {
    expect(midpoint({ top: 10, left: 20, width: 100, height: 50 })).toEqual({
      x: 70,
      y: 35,
    });
  });

  it('insertionIndex finds the first midpoint past the point', () => {
    const rects = [
      { top: 0, left: 0, width: 100, height: 50 },
      { top: 60, left: 0, width: 100, height: 50 },
      { top: 120, left: 0, width: 100, height: 50 },
    ];
    // Midpoints at y 25 / 85 / 145.
    expect(insertionIndex({ x: 0, y: 0 }, rects)).toBe(0);
    expect(insertionIndex({ x: 0, y: 24 }, rects)).toBe(0);
    expect(insertionIndex({ x: 0, y: 26 }, rects)).toBe(1);
    expect(insertionIndex({ x: 0, y: 100 }, rects)).toBe(2);
    expect(insertionIndex({ x: 0, y: 999 }, rects)).toBe(3);
    expect(insertionIndex({ x: 0, y: 0 }, [])).toBe(0);
  });

  it('insertionIndex works along the x axis', () => {
    const rects = [
      { top: 0, left: 0, width: 50, height: 100 },
      { top: 0, left: 60, width: 50, height: 100 },
    ];
    expect(insertionIndex({ x: 30, y: 0 }, rects, 'x')).toBe(1);
    expect(insertionIndex({ x: 10, y: 0 }, rects, 'x')).toBe(0);
  });

  // Ported from dnd-kit's stable-geometry / rectangle suites: containment
  // includes every boundary, intersection requires positive area.
  it('rectContains includes all edges and misses just outside each side', () => {
    const shape = { left: 0, top: 0, width: 0, height: 0 };
    expect(rectContains({ point: { x: 100, y: 50 }, shape }, rect)).toBe(0);
    expect(rectContains({ point: { x: 50, y: 100 }, shape }, rect)).toBe(0);
    expect(rectContains({ point: { x: 100, y: 100 }, shape }, rect)).toBe(0);
    expect(
      rectContains({ point: { x: 100.5, y: 50 }, shape }, rect)
    ).toBeNull();
    expect(
      rectContains({ point: { x: 50, y: 100.5 }, shape }, rect)
    ).toBeNull();
    expect(rectContains({ point: { x: -0.5, y: 50 }, shape }, rect)).toBeNull();
    expect(rectContains({ point: { x: 50, y: -0.5 }, shape }, rect)).toBeNull();
  });

  it('rectIntersection requires positive area, even when touching edges', () => {
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    // Sharing only an edge or a corner is not an intersection.
    expect(
      rectIntersection(
        { point: { x: 0, y: 0 }, shape: { ...shape, left: 100 } },
        rect
      )
    ).toBeNull();
    expect(
      rectIntersection(
        { point: { x: 0, y: 0 }, shape: { ...shape, top: 100 } },
        rect
      )
    ).toBeNull();
    expect(
      rectIntersection(
        { point: { x: 0, y: 0 }, shape: { ...shape, left: 100, top: 100 } },
        rect
      )
    ).toBeNull();
    // One pixel of overlap still counts.
    expect(
      rectIntersection(
        { point: { x: 0, y: 0 }, shape: { ...shape, left: 99 } },
        rect
      )
    ).toBe(-50);
    // A zero-size shape never intersects, even fully inside.
    expect(
      rectIntersection(
        {
          point: { x: 50, y: 50 },
          shape: { left: 50, top: 50, width: 0, height: 0 },
        },
        rect
      )
    ).toBeNull();
  });

  it('rectIntersection scores containment and negative-coordinate overlap', () => {
    // Shape completely covering the rect: overlap is the rect's area.
    expect(
      rectIntersection(
        {
          point: { x: 0, y: 0 },
          shape: { left: -50, top: -50, width: 200, height: 200 },
        },
        rect
      )
    ).toBe(-10000);
    // Partial overlap in negative coordinates: 25×25.
    expect(
      rectIntersection(
        {
          point: { x: 0, y: 0 },
          shape: { left: -25, top: -25, width: 50, height: 50 },
        },
        rect
      )
    ).toBe(-625);
  });

  it('closestCenter is exact, symmetric, and finite at zero distance', () => {
    const shape = { left: 0, top: 0, width: 0, height: 0 };
    // 3-4-5 triangle from the centre (50, 50).
    expect(closestCenter({ point: { x: 53, y: 54 }, shape }, rect)).toBe(5);
    expect(closestCenter({ point: { x: 47, y: 46 }, shape }, rect)).toBe(5);
    // Equidistant points produce equal scores (registration order decides).
    const right = { ...rect, left: 200, right: 300, x: 200 };
    const at = (x: number, y: number) => ({ x, y });
    expect(closestCenter({ point: at(150, 50), shape }, rect)).toBe(
      closestCenter({ point: at(150, 50), shape }, right)
    );
    // Subpixel offsets stay exact.
    expect(closestCenter({ point: { x: 50.5, y: 50 }, shape }, rect)).toBe(0.5);
  });

  it('insertionIndex places a point exactly on a midpoint after that rect', () => {
    const rects = [
      { top: 0, left: 0, width: 100, height: 50 },
      { top: 60, left: 0, width: 100, height: 50 },
      { top: 120, left: 0, width: 100, height: 50 },
    ];
    // Midpoints at y 25 / 85 / 145: `< centre` means on-centre goes past.
    expect(insertionIndex({ x: 0, y: 25 }, rects)).toBe(1);
    expect(insertionIndex({ x: 0, y: 85 }, rects)).toBe(2);
    expect(insertionIndex({ x: 0, y: 145 }, rects)).toBe(3);
    const columns = [
      { top: 0, left: 0, width: 50, height: 100 },
      { top: 0, left: 60, width: 50, height: 100 },
    ];
    expect(insertionIndex({ x: 25, y: 0 }, columns, 'x')).toBe(1);
    expect(insertionIndex({ x: 85, y: 0 }, columns, 'x')).toBe(2);
  });

  it('closestCenter returns the distance to the centre and never misses', () => {
    const shape = { left: 0, top: 0, width: 0, height: 0 };
    expect(closestCenter({ point: { x: 50, y: 50 }, shape }, rect)).toBe(0);
    expect(closestCenter({ point: { x: 150, y: 50 }, shape }, rect)).toBe(100);
    expect(
      closestCenter({ point: { x: 50, y: 50 }, shape }, rect)
    ).not.toBeNull();
  });
});
