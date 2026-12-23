import type {
  AnyPlatform,
  DragOperation,
  PlatformCapabilities,
  PlatformElement,
  PointerId,
} from '../../core/index.js';
import type { Rect } from '../../helpers/collision.js';

/**
 * The platform operations autoscroll requires: hit-testing, finding
 * scrollable ancestors, scrolling, viewport bounds, root-scroller lookup,
 * layout bounds and frame scheduling.
 */
export type AutoscrollPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'elementFromPoint'
    | 'scrollableAncestorsOf'
    | 'scrollBy'
    | 'viewportRect'
    | 'scrollingElement'
    | 'requestFrame'
    | 'layoutRectOf'
  >;

/** One frame's scroll delta in px. */
export interface ScrollDelta {
  dx: number;
  dy: number;
}

/** Result of applying one frame's scroll delta to a container. */
export type ScrollOutcome = 'moved' | 'pending' | 'blocked';

/** Current bounds and edge-zone geometry for a scroll container. */
export interface ScrollEdgeContext {
  /** Dragged element bounds for keyboard drags, or the pointer for pointer drags. */
  bounds: Rect;
  /** Bounds of the scroll container (or viewport) being scrolled. */
  container: Rect;
  /** Distance from each scroll edge that triggers scrolling. */
  edgeZone: number;
}

/**
 * Kind-specific autoscroll behavior shared by the plugin's frame loop.
 * Pointer drags follow the pointer and hit-test ancestors; keyboard drags
 * follow the dragged source's layout bounds and remember scroll directions.
 */
export interface AutoscrollStrategy<Data, Plat extends AnyPlatform> {
  /** Bounds compared against scroll edges for this operation kind. */
  boundsOf(op: DragOperation<Data, AutoscrollPlatform<Plat>>): Rect;
  /** Scrollable ancestors to inspect, nearest first. */
  ancestorsOf(
    op: DragOperation<Data, AutoscrollPlatform<Plat>>
  ): PlatformElement<Plat>[];
  /** Applies a delta to one container. */
  scrollElement(
    element: PlatformElement<Plat>,
    delta: ScrollDelta,
    pointerId: PointerId,
    context: ScrollEdgeContext
  ): ScrollOutcome;
  /** Clears state after an explicit move (which may pick a new direction). */
  reset(pointerId: PointerId): void;
  /** Clears all tracked state when the loop stops or the plugin disposes. */
  clear(): void;
}
