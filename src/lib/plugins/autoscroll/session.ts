import type { Point } from '../../helpers/collision.js';
import type { ScrollDirection } from './edge.js';

/**
 * Autoscroll state for one operation: the last applied direction per
 * container and axis (for oversized-element reversal guards), plus the last
 * explicit move direction (for bounds spanning both edge zones). Keyed by
 * operation so a reused pointer id inherits no history.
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
