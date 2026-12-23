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
  type DragDriver,
  type DragKind,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../core/index.js';
import type { Rect } from '../helpers/collision.js';

/**
 * The platform capabilities ghost requires: cloning, root lookup, clone
 * preparation, pointer translation and tree mutation. Clones are appended to
 * the platform's `rootElement()`; override it to use a custom portal.
 */
export type GhostPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'cloneElement'
    | 'prepareGhostClone'
    | 'rootElement'
    | 'appendChild'
    | 'removeElement'
    | 'translateElement'
  >;

/** Generic ghost plugin type (see `DndPlugin`). */
export type GhostPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, GhostPlatform<Plat>>
) => Unsubscribe;

/** Operation identity passed to {@linkcode GhostOptions.shouldGhost}. */
export interface GhostOperation {
  readonly pointerId: PointerId;
  readonly kind: DragKind;
  readonly driver: DragDriver;
  readonly sourceId: string;
}

export interface GhostOptions {
  /**
   * Decides whether an operation gets a ghost clone. Defaults to `true` for
   * point-driven drags and `false` for source-moving drags
   * (`op.driver === 'source'`), because navigation that moves the real
   * element (such as `sortableKeyboard`) already shows the drag in place.
   * Virtual-pointer navigation (`pointerNavigation`) uses the `'point'`
   * driver and therefore gets a clone by default.
   */
  shouldGhost?: (op: GhostOperation) => boolean;
}

function defaultShouldGhost(op: GhostOperation): boolean {
  return op.driver !== 'source';
}

/**
 * Ghost feedback: clones the source on drag start, appends it to the platform
 * root, prepares it and measures its origin through the platform's
 * `prepareGhostClone` capability (e.g. `prepareGhostClone` from
 * `@x0k/svelte-dnd/platforms/dom/ghost`), moves it with the pointer via the
 * platform's `translateElement` capability (preserving grab offset), and
 * removes it on finish. The original is untouched — hide or fade it via
 * `isDragged` if desired.
 */
export function ghost(options: GhostOptions = {}): GhostPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, GhostPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = $derived(platformOf(dnd));
    const clones = new Map<PointerId, { clone: El; offMove: Unsubscribe }>();

    function removeEntry(pointerId: PointerId): void {
      const entry = clones.get(pointerId);
      if (!entry) {
        return;
      }
      clones.delete(pointerId);
      entry.offMove();
      platform.removeElement(entry.clone);
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const shouldGhost = options.shouldGhost ?? defaultShouldGhost;
      if (!shouldGhost(op)) {
        return;
      }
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
      let origin: Rect;
      try {
        origin = platform.prepareGhostClone(clone, opShape);
      } catch (error) {
        platform.removeElement(clone);
        throw error;
      }

      // Keep the point where the element was grabbed under the pointer.
      const grabX = pos.initial.x - opShape.left;
      const grabY = pos.initial.y - opShape.top;
      let appliedX = 0;
      let appliedY = 0;
      let hasApplied = false;
      const applyPosition = () => {
        const current = currentPointOf(op);
        const nextX = current.x - grabX - origin.left;
        const nextY = current.y - grabY - origin.top;
        if (hasApplied && nextX === appliedX && nextY === appliedY) {
          return;
        }
        hasApplied = true;
        appliedX = nextX;
        appliedY = nextY;
        platform.translateElement(clone, nextX, nextY);
      };
      applyPosition();

      const offMove = subscribe(dnd, 'move', (e) => {
        if (e.op === op) {
          applyPosition();
        }
      });
      clones.set(op.pointerId, { clone, offMove });
    });

    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      removeEntry(op.pointerId);
    });

    return () => {
      offStart();
      offFinish();
      for (const pointerId of [...clones.keys()]) {
        removeEntry(pointerId);
      }
    };
  };
}
