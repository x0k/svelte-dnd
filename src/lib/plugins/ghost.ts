import {
  currentPointOf,
  platformOf,
  positionOf,
  shapeOf,
  sourceOf,
  subscribe,
} from '../dnd.svelte.ts';
import { elementOf } from '../entities.svelte.ts';
import type {
  AnyPlatform,
  AttributeTraversalCapabilities,
  AttributeWriteCapabilities,
  ClassCapabilities,
  CloneCapabilities,
  Dnd,
  PlatformElement,
  RootElementCapabilities,
  StyleCapabilities,
  TreeMutationCapabilities,
  Unsubscribe,
} from '../model.ts';

export interface GhostPluginOptions<Portal = unknown> {
  /**
   * Where clones are appended. Defaults to the platform's root
   * element. The portal element's type is inferred from this
   * accessor alone; it is cast to the context platform's element
   * type inside the plugin (a mismatched portal fails at runtime,
   * in `appendChild`).
   */
  portalTo?: () => Portal | null | undefined;
  /** Extra classes added to every clone. */
  class?: string[];
  zIndex?: number;
}

/**
 * The platform capabilities ghost requires: the core `Platform` plus
 * the cloning, root-lookup, attribute, class/style and tree-mutation
 * capability groups it uses. The plugin composes this requirement itself
 * from the primitive groups in `model.ts`; all element manipulation goes
 * through these — cloning, id-stripping, styling, classes, portal append
 * and removal — so the plugin is platform-independent given an adapter
 * (the DOM adapter in `platforms/dom` provides them). Carried by the
 * plugin type (`GhostPlugin` below).
 */
export type GhostPlatform<Plat extends AnyPlatform> = Plat &
  CloneCapabilities<PlatformElement<Plat>> &
  RootElementCapabilities<PlatformElement<Plat>> &
  AttributeTraversalCapabilities<PlatformElement<Plat>> &
  ClassCapabilities<PlatformElement<Plat>> &
  StyleCapabilities<PlatformElement<Plat>> &
  TreeMutationCapabilities<PlatformElement<Plat>> &
  AttributeWriteCapabilities<PlatformElement<Plat>>;

/**
 * The ghost plugin type: generic over the context's payload and
 * platform, constrained to platforms satisfying `GhostPlatform`. A
 * generic plugin instantiates at the `createDnd` plugins position
 * (`DndPlugin<Data, Plat>`), so an instance can be created and stored
 * before any context exists: `const ghostPlugin = ghost(…)` usable
 * with any suitable platform.
 */
export type GhostPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, GhostPlatform<Plat>>
) => Unsubscribe;

/**
 * Ghost feedback: clones the source element on drag start and moves the
 * clone with the pointer (preserving the grab offset), removing it on
 * finish. The original element is left untouched — hide or fade it via
 * `isDragged` in your template if you want.
 */
export function ghost<Portal = unknown>(
  options: GhostPluginOptions<Portal> = {}
): GhostPlugin {
  const extraClasses = options.class ?? [];
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, GhostPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const clones = new Map<number, { clone: El; offMove: Unsubscribe }>();

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const el = elementOf(sourceOf(op));
      if (!el) {
        return;
      }
      const portal = (options.portalTo?.() ??
        platform.rootElement()) as unknown as El | null | undefined;
      if (!portal) {
        return;
      }
      const opShape = shapeOf(op);
      const pos = positionOf(op);

      const clone = platform.cloneElement(el);
      // Strip ids from the whole subtree, not just the root: duplicated
      // descendant ids would break `aria-labelledby`/label references and
      // `#id` selectors for the real (still-mounted) source element.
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
        // The explicit px size must mean the measured border-box rect,
        // regardless of the host app's box-sizing defaults.
        boxSizing: 'border-box',
        width: `${opShape.width}px`,
        height: `${opShape.height}px`,
        pointerEvents: 'none',
        zIndex: String(options.zIndex ?? 9999),
      });
      platform.addClasses(clone, extraClasses);
      platform.appendChild(portal, clone);

      // Keep the point where the element was grabbed under the pointer.
      const grabX = pos.initial.x - opShape.left;
      const grabY = pos.initial.y - opShape.top;
      const applyPosition = () => {
        const current = currentPointOf(op);
        platform.setStyles(clone, {
          transform: `translate3d(${current.x - grabX}px, ${current.y - grabY}px, 0)`,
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
