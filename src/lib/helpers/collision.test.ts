import { describe, expect, it } from 'vitest';

import {
  closestCenter,
  insertionIndex,
  midpoint,
  pointerOrIntersection,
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
    expect(rectContains({ point: { x: 50, y: 50 }, shape, rect })).toBe(0);
    expect(rectContains({ point: { x: 0, y: 0 }, shape, rect })).toBe(0);
    expect(rectContains({ point: { x: 150, y: 50 }, shape, rect })).toBeNull();
    expect(rectContains({ point: { x: 50, y: -1 }, shape, rect })).toBeNull();
  });

  it('rectIntersection scores negative overlap area and misses disjoint rects', () => {
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    // Overlap with `rect` (0..100)² is 50×50.
    expect(rectIntersection({ point: { x: 0, y: 0 }, shape, rect })).toBe(
      -2500
    );
    const disjoint = { ...shape, left: 200 };
    expect(
      rectIntersection({ point: { x: 0, y: 0 }, shape: disjoint, rect })
    ).toBeNull();
  });

  it('pointerOrIntersection ranks pointer hits before overlapping targets', () => {
    const shape = { left: 0, top: 0, width: 100, height: 50 };
    const pointerHit = pointerOrIntersection({
      point: { x: 50, y: 50 },
      shape,
      rect,
    });
    expect(pointerHit).toBe(-1);
    const overlapRect = { ...rect, left: 200, right: 300, x: 200 };
    const overlapHit = pointerOrIntersection({
      point: { x: 150, y: 50 },
      shape: { left: 100, top: 0, width: 150, height: 100 },
      rect: overlapRect,
    });
    expect(overlapHit).toBeGreaterThanOrEqual(0);
    expect(overlapHit).toBeLessThan(1);
    expect(pointerHit).toBeLessThan(overlapHit!);
    const edgeHit = pointerOrIntersection({
      point: { x: 100, y: 50 },
      shape,
      rect,
    });
    expect(edgeHit).toBeCloseTo(-1 / 51);
  });

  it('pointerOrIntersection falls back to shape overlap near thin targets', () => {
    const indicator = {
      left: 0,
      top: 100,
      width: 100,
      height: 8,
      right: 100,
      bottom: 108,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect;
    const shape = { left: 0, top: 70, width: 100, height: 40 };
    const score = pointerOrIntersection({
      point: { x: 50, y: 94 },
      shape,
      rect: indicator,
    });
    expect(score).toBeCloseTo(1 - 0.2 / 10);
    expect(
      pointerOrIntersection({
        point: { x: 50, y: 94 },
        shape: { ...shape, left: 200 },
        rect: indicator,
      })
    ).toBeNull();
    expect(
      pointerOrIntersection({
        point: { x: 50, y: 94 },
        shape: { left: 0, top: 0, width: 0, height: 0 },
        rect: indicator,
      })
    ).toBeNull();
  });

  it('pointerOrIntersection prefers closer or higher-ratio overlaps on ties', () => {
    const near = {
      ...rect,
      top: 100,
      bottom: 108,
      height: 8,
      y: 100,
    };
    const far = { ...near, top: 130, bottom: 138, y: 130 };
    const shape = { left: 0, top: 70, width: 100, height: 80 };
    const nearScore = pointerOrIntersection({
      point: { x: 50, y: 94 },
      shape,
      rect: near,
    })!;
    const farScore = pointerOrIntersection({
      point: { x: 50, y: 94 },
      shape,
      rect: far,
    })!;
    expect(nearScore).toBeLessThan(farScore);

    const outer = rect;
    const inner = {
      ...rect,
      left: 50,
      top: 50,
      width: 100,
      height: 100,
      right: 150,
      bottom: 150,
      x: 50,
      y: 50,
    };
    const overlapShape = { left: 60, top: 0, width: 50, height: 200 };
    const outerScore = pointerOrIntersection({
      point: { x: 100, y: 250 },
      shape: overlapShape,
      rect: outer,
    })!;
    const innerScore = pointerOrIntersection({
      point: { x: 100, y: 250 },
      shape: overlapShape,
      rect: inner,
    })!;
    expect(innerScore).toBeLessThan(outerScore);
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
    expect(rectContains({ point: { x: 100, y: 50 }, shape, rect })).toBe(0);
    expect(rectContains({ point: { x: 50, y: 100 }, shape, rect })).toBe(0);
    expect(rectContains({ point: { x: 100, y: 100 }, shape, rect })).toBe(0);
    expect(
      rectContains({ point: { x: 100.5, y: 50 }, shape, rect })
    ).toBeNull();
    expect(
      rectContains({ point: { x: 50, y: 100.5 }, shape, rect })
    ).toBeNull();
    expect(rectContains({ point: { x: -0.5, y: 50 }, shape, rect })).toBeNull();
    expect(rectContains({ point: { x: 50, y: -0.5 }, shape, rect })).toBeNull();
  });

  it('rectIntersection requires positive area, even when touching edges', () => {
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    // Sharing only an edge or a corner is not an intersection.
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { ...shape, left: 100 },
        rect,
      })
    ).toBeNull();
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { ...shape, top: 100 },
        rect,
      })
    ).toBeNull();
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { ...shape, left: 100, top: 100 },
        rect,
      })
    ).toBeNull();
    // One pixel of overlap still counts.
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { ...shape, left: 99 },
        rect,
      })
    ).toBe(-50);
    // A zero-size shape never intersects, even fully inside.
    expect(
      rectIntersection({
        point: { x: 50, y: 50 },
        shape: { left: 50, top: 50, width: 0, height: 0 },
        rect,
      })
    ).toBeNull();
  });

  it('rectIntersection scores containment and negative-coordinate overlap', () => {
    // Shape completely covering the rect: overlap is the rect's area.
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { left: -50, top: -50, width: 200, height: 200 },
        rect,
      })
    ).toBe(-10000);
    // Partial overlap in negative coordinates: 25×25.
    expect(
      rectIntersection({
        point: { x: 0, y: 0 },
        shape: { left: -25, top: -25, width: 50, height: 50 },
        rect,
      })
    ).toBe(-625);
  });

  it('closestCenter is exact, symmetric, and finite at zero distance', () => {
    const shape = { left: 0, top: 0, width: 0, height: 0 };
    // 3-4-5 triangle from the centre (50, 50).
    expect(closestCenter({ point: { x: 53, y: 54 }, shape, rect })).toBe(5);
    expect(closestCenter({ point: { x: 47, y: 46 }, shape, rect })).toBe(5);
    // Equidistant points produce equal scores (registration order decides).
    const right = { ...rect, left: 200, right: 300, x: 200 };
    const at = (x: number, y: number) => ({ x, y });
    expect(closestCenter({ point: at(150, 50), shape, rect })).toBe(
      closestCenter({ point: at(150, 50), shape, rect: right })
    );
    // Subpixel offsets stay exact.
    expect(closestCenter({ point: { x: 50.5, y: 50 }, shape, rect })).toBe(0.5);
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
    expect(closestCenter({ point: { x: 50, y: 50 }, shape, rect })).toBe(0);
    expect(closestCenter({ point: { x: 150, y: 50 }, shape, rect })).toBe(100);
    expect(
      closestCenter({ point: { x: 50, y: 50 }, shape, rect })
    ).not.toBeNull();
  });
});
