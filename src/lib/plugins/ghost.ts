import {
  currentPointOf,
  elementOf,
  platformOf,
  positionOf,
  shapeOf,
  sourceOf,
  subscribe,
  type AnyPlatform,
  type AttributeTraversalCapabilities,
  type AttributeWriteCapabilities,
  type ClassCapabilities,
  type CloneCapabilities,
  type Dnd,
  type PlatformElement,
  type PointerId,
  type RootElementCapabilities,
  type StyleCapabilities,
  type TreeMutationCapabilities,
  type Unsubscribe,
} from '../core/index.ts';

export interface GhostPluginOptions {
  /** Extra classes added to every clone. */
  class?: string[];
  zIndex?: number;
}

/**
 * The platform capabilities ghost requires: cloning, root lookup, attribute
 * read/write, class/style mutation and tree mutation. Clones are appended to
 * the platform's `rootElement()`; override it to use a custom portal.
 */
export type GhostPlatform<Plat extends AnyPlatform> = Plat &
  CloneCapabilities<PlatformElement<Plat>> &
  RootElementCapabilities<PlatformElement<Plat>> &
  AttributeTraversalCapabilities<PlatformElement<Plat>> &
  ClassCapabilities<PlatformElement<Plat>> &
  StyleCapabilities<PlatformElement<Plat>> &
  TreeMutationCapabilities<PlatformElement<Plat>> &
  AttributeWriteCapabilities<PlatformElement<Plat>>;

/** Generic ghost plugin type (see `DndPlugin`). */
export type GhostPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, GhostPlatform<Plat>>
) => Unsubscribe;

/**
 * Ghost feedback: clones the source on drag start, moves the clone with the
 * pointer (preserving grab offset), and removes it on finish. The original
 * is untouched — hide or fade it via `isDragged` if desired.
 */
export function ghost(options: GhostPluginOptions = {}): GhostPlugin {
  const extraClasses = options.class ?? [];
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, GhostPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const clones = new Map<PointerId, { clone: El; offMove: Unsubscribe }>();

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
        width: `${opShape.width}px`,
        height: `${opShape.height}px`,
        transform: 'none',
        'pointer-events': 'none',
        'z-index': String(options.zIndex ?? 9999),
      });
      platform.addClasses(clone, extraClasses);
      platform.appendChild(portal, clone);

      // Fixed positioning is relative to the viewport, unless an ancestor
      // of the portal (or the portal itself) establishes a containing
      // block (transform, filter, contain, …). Measure the clone's origin
      // before translating it so it still tracks viewport pointer coords.
      const origin = platform.rectOf(clone);

      // Keep the point where the element was grabbed under the pointer.
      const grabX = pos.initial.x - opShape.left;
      const grabY = pos.initial.y - opShape.top;
      const applyPosition = () => {
        const current = currentPointOf(op);
        platform.setStyles(clone, {
          transform: `translate3d(${current.x - grabX - origin.left}px, ${current.y - grabY - origin.top}px, 0)`,
        });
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
      const entry = clones.get(op.pointerId);
      if (!entry) {
        return;
      }
      clones.delete(op.pointerId);
      entry.offMove();
      platform.removeElement(entry.clone);
    });

    return () => {
      offStart();
      offFinish();
      for (const entry of clones.values()) {
        entry.offMove();
        platform.removeElement(entry.clone);
      }
      clones.clear();
    };
  };
}
