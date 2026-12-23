import { describe, expect, it, vi } from 'vitest';

import {
  edgeScrollDelta,
  fitsBetweenEdgeZones,
  guardEdgeReversal,
  isNearEdge,
} from './edge.js';

const container = {
  left: 0,
  top: 0,
  right: 200,
  bottom: 200,
  width: 200,
  height: 200,
};

describe('autoscroll edge planner', () => {
  it('measures point drags from the operation point', () => {
    const delta = edgeScrollDelta({
      bounds: {
        left: 100,
        top: 195,
        right: 100,
        bottom: 195,
        width: 0,
        height: 0,
      },
      point: { x: 100, y: 195 },
      container,
      edgeZone: 40,
      speed: () => 100,
      dt: 0.1,
    });

    expect(delta).toEqual({ dx: 0, dy: 10 });
  });

  it('uses the pointer to pick a direction when oversized bounds span both zones', () => {
    const bounds = {
      left: 50,
      top: 20,
      right: 150,
      bottom: 170,
      width: 100,
      height: 150,
    };
    const base = {
      bounds,
      container,
      edgeZone: 40,
      speed: () => 100,
      dt: 0.1,
    };

    expect(
      edgeScrollDelta({ ...base, point: { x: 100, y: 10 } })?.dy
    ).toBeLessThan(0);
    expect(
      edgeScrollDelta({ ...base, point: { x: 100, y: 190 } })?.dy
    ).toBeGreaterThan(0);
  });

  it('falls back to the last move direction for oversized bounds when the pointer is between zones', () => {
    const speed = vi.fn((distance: number) => distance);
    const delta = edgeScrollDelta({
      bounds: {
        left: 50,
        top: 20,
        right: 150,
        bottom: 170,
        width: 100,
        height: 150,
      },
      point: { x: 100, y: 100 },
      container,
      direction: { dx: 0, dy: 1 },
      edgeZone: 40,
      speed,
      dt: 0.1,
    });

    // Scroll toward the bottom so the element's bottom edge can leave the zone.
    expect(speed).toHaveBeenCalledWith(30);
    expect(delta).toEqual({ dx: 0, dy: 3 });
  });

  it('does nothing for oversized bounds with no pointer or move direction', () => {
    const delta = edgeScrollDelta({
      bounds: {
        left: 50,
        top: 20,
        right: 150,
        bottom: 170,
        width: 100,
        height: 150,
      },
      point: { x: 100, y: 100 },
      container,
      edgeZone: 40,
      speed: () => 100,
      dt: 0.1,
    });

    expect(delta).toBeUndefined();
  });

  it('reports near edges by bounds rather than midpoint', () => {
    expect(
      isNearEdge(
        { left: 0, top: 20, right: 50, bottom: 160, width: 50, height: 140 },
        container,
        40
      )
    ).toBe(true);
    expect(
      isNearEdge(
        { left: 60, top: 60, right: 140, bottom: 140, width: 80, height: 80 },
        container,
        40
      )
    ).toBe(false);
  });

  it('checks whether bounds fit between both edge zones', () => {
    expect(
      fitsBetweenEdgeZones(
        { left: 0, top: 0, right: 100, bottom: 120, width: 100, height: 120 },
        container,
        40
      )
    ).toEqual({ x: true, y: true });
    expect(
      fitsBetweenEdgeZones(
        { left: 0, top: 0, right: 100, bottom: 121, width: 100, height: 121 },
        container,
        40
      )
    ).toEqual({ x: true, y: false });
  });

  it('drops only the reversing axis for elements too large to fit', () => {
    const result = guardEdgeReversal(
      { dx: -10, dy: 10 },
      { x: false, y: true },
      { dx: 1, dy: -1 }
    );

    expect(result).toEqual({
      delta: { dx: 0, dy: 10 },
      reversedX: true,
      reversedY: false,
    });
    expect(
      guardEdgeReversal(
        { dx: -10, dy: 0 },
        { x: false, y: true },
        { dx: 0, dy: 0 }
      ).delta
    ).toEqual({ dx: -10, dy: 0 });
  });
});
