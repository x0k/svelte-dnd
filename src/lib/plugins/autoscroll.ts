import { currentPointOf, operations, subscribe } from '../dnd.svelte.ts';
import type { DndPlugin, Point } from '../model.ts';

export interface AutoscrollOptions {
  /** Distance in px from an edge where scrolling starts. @default 40 */
  edgeZone?: number;
  /** Maximum scroll speed in px/s. @default 600 */
  maxSpeed?: number;
}

function isScrollable(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  return (
    (style.overflowY === 'auto' ||
      style.overflowY === 'scroll' ||
      style.overflowX === 'auto' ||
      style.overflowX === 'scroll') &&
    (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
  );
}

/**
 * Autoscroll: while dragging, scrolls every scrollable ancestor of the
 * element under the pointer when it is near an edge. Falls back to the
 * document scrolling element when no ancestor is scrollable.
 */
export function autoscroll(options: AutoscrollOptions = {}): DndPlugin {
  const edgeZone = options.edgeZone ?? 40;
  const maxSpeed = options.maxSpeed ?? 600;

  return (dnd) => {
    let raf = 0;
    let lastTime = 0;
    let running = false;
    // Scrollable ancestors per operation, keyed by the top element under
    // the pointer: recomputing the chain (parent walk + `getComputedStyle`
    // per ancestor) every frame is the expensive part, and while the
    // pointer holds still at an edge the chain doesn't change. Rects are
    // still read fresh each frame; the chain rebuilds when the element
    // under the pointer changes.
    const ancestorCache = new Map<
      number,
      { top: Element | null; scrollables: HTMLElement[] }
    >();

    function scrollablesAbove(
      pointerId: number,
      top: Element | null
    ): HTMLElement[] {
      const cached = ancestorCache.get(pointerId);
      if (cached && cached.top === top) {
        return cached.scrollables;
      }
      const scrollables: HTMLElement[] = [];
      let node: Element | null = top;
      while (node && node !== document.body) {
        if (node instanceof HTMLElement && isScrollable(node)) {
          scrollables.push(node);
        }
        node = node.parentElement;
      }
      ancestorCache.set(pointerId, { top, scrollables });
      return scrollables;
    }

    const offStart = subscribe(dnd, 'start', () => {
      if (!running) {
        running = true;
        lastTime = performance.now();
        raf = requestAnimationFrame(tick);
      }
    });

    function edgeFactor(distanceToEdge: number): number {
      return Math.max(0.15, 1 - Math.max(0, distanceToEdge) / edgeZone);
    }

    function scroll(
      el: HTMLElement,
      left: number,
      top: number,
      right: number,
      bottom: number,
      dt: number,
      pointer: Point
    ): boolean {
      let dx = 0;
      let dy = 0;

      if (pointer.y < top + edgeZone) {
        dy = -edgeFactor(pointer.y - top) * maxSpeed * dt;
      } else if (pointer.y > bottom - edgeZone) {
        dy = edgeFactor(bottom - pointer.y) * maxSpeed * dt;
      }

      if (pointer.x < left + edgeZone) {
        dx = -edgeFactor(pointer.x - left) * maxSpeed * dt;
      } else if (pointer.x > right - edgeZone) {
        dx = edgeFactor(right - pointer.x) * maxSpeed * dt;
      }

      if (dx !== 0 || dy !== 0) {
        el.scrollLeft += dx;
        el.scrollTop += dy;
        return true;
      }
      return false;
    }

    function tick(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      let seen = false;
      for (const op of operations(dnd).values()) {
        seen = true;
        const pointer = currentPointOf(op);
        let scrolled = false;
        const top = document.elementFromPoint(pointer.x, pointer.y);
        for (const node of scrollablesAbove(op.pointerId, top)) {
          const rect = node.getBoundingClientRect();
          scrolled =
            scroll(
              node,
              rect.left,
              rect.top,
              rect.right,
              rect.bottom,
              dt,
              pointer
            ) || scrolled;
        }
        if (!scrolled) {
          const scrolling = document.scrollingElement;
          if (scrolling instanceof HTMLElement) {
            scroll(
              scrolling,
              0,
              0,
              window.innerWidth,
              window.innerHeight,
              dt,
              pointer
            );
          }
        }
      }

      if (!seen) {
        running = false;
        ancestorCache.clear();
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    return () => {
      offStart();
      // `running` is false on the server (no drag ever starts there);
      // avoid touching browser-only globals during SSR disposal.
      if (running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
  };
}
