import type { Point } from '../../helpers/collision.js';
import type { ScrollDirection } from './edge.js';

/**
 * Per-operation autoscroll state: the last applied scroll direction per
 * container/axis (for oversized-element reversal guards) and the last
 * explicit move direction (for oversized bounds spanning both edge zones).
 * Kept outside the plugin loop and keyed by operation so a reuse of the same
 * pointer id never inherits history from a finished drag.
 */
export class ScrollSession<Container> {
  readonly #directions = new Map<Container, ScrollDirection>();
  #point: Point;
  #lastMove: ScrollDirection = { dx: 0, dy: 0 };
  #moved = false;

  constructor(initial: Point) {
    this.#point = { x: initial.x, y: initial.y };
  }

  /** Records a point change, keeping the previous direction for no-op moves. */
  recordMove(point: Point): void {
    if (this.#moved && point.x === this.#point.x && point.y === this.#point.y) {
      return;
    }
    this.#lastMove = {
      dx: Math.sign(point.x - this.#point.x),
      dy: Math.sign(point.y - this.#point.y),
    };
    this.#point = { x: point.x, y: point.y };
    this.#moved = true;
  }

  lastMove(): ScrollDirection {
    return this.#lastMove;
  }

  directionOf(container: Container): ScrollDirection {
    let direction = this.#directions.get(container);
    if (!direction) {
      direction = { dx: 0, dy: 0 };
      this.#directions.set(container, direction);
    }
    return direction;
  }

  recordDirection(container: Container, axis: 'x' | 'y', amount: number): void {
    this.directionOf(container)[axis === 'x' ? 'dx' : 'dy'] = Math.sign(amount);
  }

  resetDirections(): void {
    this.#directions.clear();
  }
}
