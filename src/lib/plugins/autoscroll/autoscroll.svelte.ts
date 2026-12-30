import {
  platformOf,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type Unsubscribe,
} from '../../core/index.js';
import {
  createAutoscrollController,
  type AutoscrollSpeedProfile,
} from './controller.js';

/**
 * The platform operations autoscroll requires: hit-testing, finding
 * scrollable ancestors, scrolling, viewport bounds, root-scroller lookup,
 * transform-free layout bounds and frame scheduling.
 */
export type AutoscrollPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'elementFromPoint'
    | 'scrollableAncestorsOf'
    | 'scrollBy'
    | 'viewportRect'
    | 'scrollingElement'
    | 'layoutRectOf'
    | 'requestFrame'
  >;

/** Scroll speed profile in px/s for the distance from an edge. */
export type AutoscrollSpeed = AutoscrollSpeedProfile;

/** Options for the built-in `autoscrollSpeed()` profile. */
export interface AutoscrollSpeedOptions {
  /** Distance in px from an edge where scrolling starts. @default 40 */
  edgeZone?: number;
  /** Maximum scroll speed in px/s at the edge. @default 600 */
  maxSpeed?: number;
}

export interface AutoscrollOptions extends AutoscrollSpeedOptions {
  /**
   * Optional speed profile in px/s for the distance to an edge (negative
   * past the edge). Point-driven drags measure from the operation point;
   * source-moving drags measure from the dragged element's bounds. Defaults
   * to the linear profile from `edgeZone` and `maxSpeed`. When set,
   * `maxSpeed` is ignored.
   */
  speed?: AutoscrollSpeed;
}

const DEFAULT_EDGE_ZONE = 40;
const DEFAULT_MAX_SPEED = 600;
const MIN_EDGE_FACTOR = 0.15;

function linearSpeed(
  distanceToEdge: number,
  edgeZone: number,
  maxSpeed: number
): number {
  return (
    Math.max(MIN_EDGE_FACTOR, 1 - Math.max(0, distanceToEdge) / edgeZone) *
    maxSpeed
  );
}

/**
 * Creates the built-in linear autoscroll speed profile: maximum speed at
 * the edge, tapering to 15% of `maxSpeed` at the edge-zone boundary.
 */
export function autoscrollSpeed({
  edgeZone = DEFAULT_EDGE_ZONE,
  maxSpeed = DEFAULT_MAX_SPEED,
}: AutoscrollSpeedOptions = {}): AutoscrollSpeed {
  return (distanceToEdge) => linearSpeed(distanceToEdge, edgeZone, maxSpeed);
}

/** Generic autoscroll plugin type (see `DndPlugin`). */
export type AutoscrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Autoscroll plugin. While dragging, it scrolls the scrollable ancestors
 * nearest an active edge, then refreshes active operations so targets
 * re-resolve under a stationary pointer.
 *
 * Point-driven drags (pointer sensors, virtual-pointer keyboard navigation)
 * measure from the operation point and hit-test ancestors under it.
 * Source-moving drags (such as `sortableKeyboard()`) measure the dragged
 * source's current layout bounds (`layoutRectOf`, ignoring in-flight
 * transforms) and scroll its ancestors, so the element's edges, not its
 * midpoint, enter the edge zone. If the element is outside its container or
 * the viewport, scrolling brings it back into view.
 *
 * If bounds span both edge zones, the pointer (or the last source-moving
 * keyboard direction) chooses the direction so oversized elements can scroll
 * both ways. An element too large to fit between both zones stops on a
 * direction reversal instead of oscillating.
 *
 * Speed comes from `speed` (px/s by distance to the edge), defaulting to a
 * linear profile from `edgeZone` and `maxSpeed`. The frame loop starts on
 * near-edge point moves and every source-moving move (so the first frame
 * measures committed layout), and stops when nothing can scroll.
 */
export function autoscroll(options: AutoscrollOptions = {}): AutoscrollPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, AutoscrollPlatform<Plat>>
  ): Unsubscribe => {
    const platform = $derived(platformOf(dnd));
    const edgeZone = $derived(options.edgeZone ?? DEFAULT_EDGE_ZONE);
    const speed = $derived(options.speed ?? autoscrollSpeed(options));
    return createAutoscrollController({
      dnd,
      platform: () => platform,
      edgeZone: () => edgeZone,
      speed: () => speed,
    });
  };
}
