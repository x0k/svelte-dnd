import type { Point, Shape } from './model.ts';

export interface CollisionInput {
	point: Point;
	shape: Shape;
}

/** Returns a score (lower is better) or null when there is no hit. */
export type CollisionDetector = (input: CollisionInput, rect: DOMRect) => number | null;

export function rectContains({ point }: CollisionInput, rect: DOMRect): number | null {
	if (
		point.x >= rect.left &&
		point.x <= rect.right &&
		point.y >= rect.top &&
		point.y <= rect.bottom
	) {
		return 0;
	}
	return null;
}

export function closestCenter({ point }: CollisionInput, rect: DOMRect): number {
	const cx = rect.left + rect.width / 2;
	const cy = rect.top + rect.height / 2;
	return Math.hypot(point.x - cx, point.y - cy);
}
