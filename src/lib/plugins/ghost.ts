import {
  currentPointOf,
  positionOf,
  shapeOf,
  sourceOf,
  subscribe,
} from '../dnd.svelte.ts';
import { elementOf } from '../entities.svelte.ts';
import type { DndPlugin, Unsubscribe } from '../model.ts';

export interface GhostPluginOptions {
  /** Where clones are appended. Defaults to `document.body`. */
  portalTo?: () => Element | null | undefined;
  /** Extra classes added to every clone. */
  class?: string[];
  zIndex?: number;
}

/**
 * Ghost feedback: clones the source element on drag start and moves the
 * clone with the pointer (preserving the grab offset), removing it on
 * finish. The original element is left untouched — hide or fade it via
 * `isDragged` in your template if you want.
 */
export function ghost(options: GhostPluginOptions = {}): DndPlugin {
  const extraClasses = options.class ?? [];
  return (dnd) => {
    const clones = new Map<
      number,
      { clone: HTMLElement; offMove: Unsubscribe }
    >();

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const el = elementOf(sourceOf(op));
      if (!el) {
        return;
      }
      const portal = options.portalTo?.() ?? document.body;
      const opShape = shapeOf(op);
      const pos = positionOf(op);

      const clone = el.cloneNode(true) as HTMLElement;
      // Strip ids from the whole subtree, not just the root: duplicated
      // descendant ids would break `aria-labelledby`/label references and
      // `#id` selectors for the real (still-mounted) source element.
      clone.removeAttribute('id');
      for (const descendant of clone.querySelectorAll('[id]')) {
        descendant.removeAttribute('id');
      }
      clone.setAttribute('aria-hidden', 'true');
      const style = clone.style;
      style.position = 'fixed';
      style.left = '0';
      style.top = '0';
      style.margin = '0';
      // The explicit px size must mean the measured border-box rect,
      // regardless of the host app's box-sizing defaults.
      style.boxSizing = 'border-box';
      style.width = `${opShape.width}px`;
      style.height = `${opShape.height}px`;
      style.pointerEvents = 'none';
      style.zIndex = String(options.zIndex ?? 9999);
      if (extraClasses.length > 0) {
        clone.classList.add(...extraClasses);
      }
      portal.append(clone);

      // Keep the point where the element was grabbed under the pointer.
      const grabX = pos.initial.x - opShape.left;
      const grabY = pos.initial.y - opShape.top;
      const applyPosition = () => {
        const current = currentPointOf(op);
        style.transform = `translate3d(${current.x - grabX}px, ${current.y - grabY}px, 0)`;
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
      entry.clone.remove();
    });

    return () => {
      offStart();
      offFinish();
      for (const entry of clones.values()) {
        entry.offMove();
        entry.clone.remove();
      }
      clones.clear();
    };
  };
}
