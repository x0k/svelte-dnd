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
   * Optional scroll speed profile returning px/s for the measured distance
   * to an edge (negative past the edge): the operation point's for
   * point-driven drags, the dragged element's bounds for source-moving
   * drags. Defaults to the built-in linear profile (max speed at the edge,
   * tapering to 15% at the edge-zone boundary). `maxSpeed` is ignored when
   * `speed` is set.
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
 * Autoscroll: while dragging, scrolls edge-nearest scrollable ancestors of
 * the element under the operation point—or of the dragged source when the
 * point leaves every scrollable container—then refreshes active operations
 * so targets under a stationary pointer re-resolve.
 *
 * Point-driven drags (pointer sensors, virtual-pointer keyboard navigation)
 * measure distance from the operation point and hit-test ancestors under it.
 * Source-moving drags (for example `sortableKeyboard()`) measure from the
 * dragged source's current layout bounds (`layoutRectOf`, ignoring in-flight
 * FLIP/transition transforms) and follow its scrollable ancestors, so the
 * element's edges—not its midpoint—enter the edge zone. Source scrolling
 * stops once the element leaves the edge zone; if the element is outside its
 * container (or the viewport), it scrolls toward bringing the element back
 * into view. If its bounds span both edge zones, the point—or the last
 * source-moving keyboard move direction—picks the direction so an oversized
 * element can still scroll both ways; an element too large for the space
 * between both edge zones stops on a direction reversal instead of
 * oscillating.
 *
 * Scroll speed follows `speed` (px/s from the measured distance to an edge),
 * defaulting to a linear profile configured by `edgeZone` and `maxSpeed`.
 * The frame loop starts on near-edge point moves and on every source-moving
 * move (so the first frame measures committed layout), and stops when
 * nothing can scroll, so idle drags cost nothing.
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
