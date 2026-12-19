import {
  currentPointOf,
  elementOf,
  platformOf,
  positionOf,
  shapeOf,
  sourceOf,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../core/index.ts';
import type { Rect, Shape } from '../helpers/collision.ts';

/** Platform operations available to clone preparation. */
export type GhostClonePlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'descendantsWithAttribute'
    | 'setAttribute'
    | 'removeAttribute'
    | 'addClasses'
    | 'setStyles'
  >;

/** Context passed to a `prepareClone` strategy for each spawned clone. */
export interface GhostCloneContext<Plat extends AnyPlatform> {
  readonly platform: GhostClonePlatform<Plat>;
  /** The dragged source's activation shape. */
  readonly shape: Shape;
}

/**
 * Clone preparation strategy: configures a clone after it is appended to the
 * platform root and returns its initial origin for pointer translations.
 * Omit `prepareClone` to keep preparation code and attribute/class
 * capabilities out of the bundle.
 */
export type GhostClonePreparer = <Plat extends AnyPlatform>(
  clone: PlatformElement<Plat>,
  context: GhostCloneContext<Plat>
) => Rect;

/** Options for `prepareGhostClone()`. */
export interface PrepareGhostCloneOptions {
  /** Extra classes added to every clone. */
  class?: string[];
  /** Inline `z-index` applied to every clone. @default 9999 */
  zIndex?: number;
}

/**
 * Creates the built-in ghost clone preparation: strips duplicated ids,
 * marks the clone `aria-hidden`, applies fixed-position sizing/styles, adds
 * optional classes and returns the clone's measured origin. Requires
 * attribute traversal/write, class, style and rect measurement capabilities
 * through the context platform.
 */
export function prepareGhostClone(
  options: PrepareGhostCloneOptions = {}
): GhostClonePreparer {
  const extraClasses = options.class ?? [];
  const zIndex = String(options.zIndex ?? 9999);
  return (clone, { platform, shape }) => {
    // Strip ids from the whole subtree so the clone cannot shadow the
    // still-mounted source in label references or `#id` selectors.
    platform.removeAttribute(clone, 'id');
    for (const descendant of platform.descendantsWithAttribute(clone, 'id')) {
      platform.removeAttribute(descendant, 'id');
    }
    platform.setAttribute(clone, 'aria-hidden', 'true');
    platform.setStyles(clone, {
      position: 'fixed',
      left: '0',
      top: '0',
      margin: '0',
      // Explicit px size means the measured border-box rect regardless of
      // the host app's box-sizing defaults.
      'box-sizing': 'border-box',
      width: `${shape.width}px`,
      height: `${shape.height}px`,
      transform: 'none',
      'pointer-events': 'none',
      'z-index': zIndex,
    });
    platform.addClasses(clone, extraClasses);
    return platform.rectOf(clone);
  };
}

export interface GhostPluginOptions {
  /**
   * Optional clone preparation strategy (e.g. `prepareGhostClone()`), run
   * after appending the clone and returning its initial origin. Omit to
   * append an unmodified clone, default the origin to `platform.rectOf(clone)`
   * and keep preparation code and its attribute/class capabilities out of
   * the bundle.
   */
  prepareClone?: GhostClonePreparer;
}

/**
 * The platform capabilities ghost requires: cloning, root lookup, style
 * mutation (for pointer-following), tree mutation and scroll subscriptions
 * (to keep the clone anchored while containing blocks scroll). Clones are
 * appended to the platform's `rootElement()`; override it to use a custom
 * portal. Passing `prepareClone` additionally requires attribute
 * traversal/write and class capabilities for the strategy.
 */
export type GhostPlatform<
  Plat extends AnyPlatform,
  O extends GhostPluginOptions = Record<never, never>,
> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'cloneElement'
    | 'rootElement'
    | 'appendChild'
    | 'removeElement'
    | 'onScroll'
    | 'setStyles'
    | ('prepareClone' extends keyof O
        ? | 'descendantsWithAttribute'
          | 'setAttribute'
          | 'removeAttribute'
          | 'addClasses'
        : never)
  >;

/** Internal view of the operations present at runtime (strategy-gated ones are only used through the strategy). */
type GhostRuntimePlatform<Plat extends AnyPlatform> = GhostClonePlatform<Plat> &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'cloneElement'
    | 'rootElement'
    | 'appendChild'
    | 'removeElement'
    | 'onScroll'
  >;

/** Generic ghost plugin type (see `DndPlugin`). */
export type GhostPlugin<O extends GhostPluginOptions = Record<never, never>> = <
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, GhostPlatform<Plat, O>>
) => Unsubscribe;

/**
 * Ghost feedback: clones the source on drag start, appends it to the platform
 * root, optionally prepares it and measures its origin through
 * `prepareClone` (e.g. `prepareGhostClone()`), moves it with the pointer
 * (preserving grab offset), and removes it on finish. Without `prepareClone`,
 * the clone's origin defaults to `platform.rectOf(clone)`. The original is
 * untouched — hide or fade it via `isDragged` if desired.
 */
export function ghost(): GhostPlugin<Record<never, never>>;
export function ghost<const O extends GhostPluginOptions>(
  options: O &
    GhostPluginOptions &
    Record<Exclude<keyof O, keyof GhostPluginOptions>, never>
): GhostPlugin<O>;
export function ghost(
  options: GhostPluginOptions = {}
): GhostPlugin<GhostPluginOptions> {
  const prepareClone =
    options?.prepareClone ??
    (<Plat extends AnyPlatform>(
      clone: PlatformElement<Plat>,
      { platform }: GhostCloneContext<Plat>
    ) => platform.rectOf(clone));
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, GhostPlatform<Plat, GhostPluginOptions>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd) as unknown as GhostRuntimePlatform<Plat>;
    const clones = new Map<
      PointerId,
      { clone: El; offMove: Unsubscribe; applyPosition: () => void }
    >();
    let offLayout: Unsubscribe | undefined;
    let offScroll: Unsubscribe | undefined;

    function reapplyAll(): void {
      for (const entry of clones.values()) {
        entry.applyPosition();
      }
    }

    function startWatching(): void {
      if (!offLayout) {
        offLayout = subscribe(dnd, 'layoutChange', (event) => {
          clones.get(event.op.pointerId)?.applyPosition();
        });
      }
      if (!offScroll) {
        offScroll = platform.onScroll(reapplyAll);
      }
    }

    function stopWatching(): void {
      if (clones.size > 0) {
        return;
      }
      offLayout?.();
      offLayout = undefined;
      offScroll?.();
      offScroll = undefined;
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const source = sourceOf(op);
      const el = source && elementOf(source);
      if (!el) {
        return;
      }
      const portal = platform.rootElement();
      const opShape = shapeOf(op);
      const pos = positionOf(op);

      const clone = platform.cloneElement(el);
      platform.appendChild(portal, clone);
      // Fixed positioning is relative to the viewport, unless an ancestor
      // of the portal (or the portal itself) establishes a containing
      // block (transform, filter, contain, …). Measure the clone's origin
      // after appending and preparing it; on every update re-measure the
      // clone's untransformed origin so scrolling the containing block does
      // not make the ghost drift away from the pointer.
      let initialOrigin: Rect;
      let baseRect: Rect;
      try {
        initialOrigin = prepareClone(clone, { platform, shape: opShape });
        baseRect = platform.rectOf(clone);
      } catch (error) {
        platform.removeElement(clone);
        throw error;
      }
      // Preserve any custom offset returned by the prepare strategy while
      // tracking later layout/scroll movement of the clone's base position.
      const originOffsetX = initialOrigin.left - baseRect.left;
      const originOffsetY = initialOrigin.top - baseRect.top;

      // Keep the point where the element was grabbed under the pointer.
      const grabX = pos.initial.x - opShape.left;
      const grabY = pos.initial.y - opShape.top;
      let appliedX = 0;
      let appliedY = 0;
      let hasApplied = false;
      const applyPosition = () => {
        const current = currentPointOf(op);
        const rect = platform.rectOf(clone);
        const originLeft = rect.left - appliedX + originOffsetX;
        const originTop = rect.top - appliedY + originOffsetY;
        const nextX = current.x - grabX - originLeft;
        const nextY = current.y - grabY - originTop;
        if (hasApplied && nextX === appliedX && nextY === appliedY) {
          return;
        }
        hasApplied = true;
        appliedX = nextX;
        appliedY = nextY;
        platform.setStyles(clone, {
          transform: `translate3d(${nextX}px, ${nextY}px, 0)`,
        });
      };
      applyPosition();

      const offMove = subscribe(dnd, 'move', (e) => {
        if (e.op === op) {
          applyPosition();
        }
      });
      clones.set(op.pointerId, { clone, offMove, applyPosition });
      startWatching();
    });

    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      const entry = clones.get(op.pointerId);
      if (!entry) {
        return;
      }
      clones.delete(op.pointerId);
      entry.offMove();
      platform.removeElement(entry.clone);
      stopWatching();
    });

    return () => {
      offStart();
      offFinish();
      for (const entry of clones.values()) {
        entry.offMove();
        platform.removeElement(entry.clone);
      }
      clones.clear();
      stopWatching();
    };
  };
}
