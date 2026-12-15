import { currentPoint, operations, subscribe } from '../dnd.svelte.ts';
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
      rect: { left: number; top: number; right: number; bottom: number },
      dt: number,
      pointer: Point
    ): boolean {
      let dx = 0;
      let dy = 0;

      if (pointer.y < rect.top + edgeZone) {
        dy = -edgeFactor(pointer.y - rect.top) * maxSpeed * dt;
      } else if (pointer.y > rect.bottom - edgeZone) {
        dy = edgeFactor(rect.bottom - pointer.y) * maxSpeed * dt;
      }

      if (pointer.x < rect.left + edgeZone) {
        dx = -edgeFactor(pointer.x - rect.left) * maxSpeed * dt;
      } else if (pointer.x > rect.right - edgeZone) {
        dx = edgeFactor(rect.right - pointer.x) * maxSpeed * dt;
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
        // Live point, no snapshot copy per frame.
        const pointer = currentPoint(op);
        let scrolled = false;
        let node = document.elementFromPoint(pointer.x, pointer.y);
        while (node && node !== document.body) {
          if (node instanceof HTMLElement && isScrollable(node)) {
            scrolled =
              scroll(node, node.getBoundingClientRect(), dt, pointer) ||
              scrolled;
          }
          node = node.parentElement;
        }
        if (!scrolled) {
          const scrolling = document.scrollingElement;
          if (scrolling instanceof HTMLElement) {
            scroll(
              scrolling,
              {
                left: 0,
                top: 0,
                right: window.innerWidth,
                bottom: window.innerHeight,
              },
              dt,
              pointer
            );
          }
        }
      }

      if (!seen) {
        running = false;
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
