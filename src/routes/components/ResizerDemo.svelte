<script lang="ts">
  import { onDestroy, onMount } from 'svelte';

  import {
    createDnd,
    createDraggable,
    deltaOf,
    drag,
    resolveTarget,
  } from '#lib/core/index.js';
  import * as platform from '#lib/platforms/dom/dom.js';
  import {
    clickSuppression,
    pointerSensor,
    selectionLock,
    touchPointer,
  } from '#lib/plugins/pointer-sensor/index.js';

  // Second, independent demo: a continuous-drag resizer with no droppable
  // target and no ghost. Its own context, so it cannot interact with the board.
  const resizerDnd = createDnd({
    platform,
    resolveTarget,
    plugins: [
      pointerSensor({
        clickSuppression: clickSuppression(),
        touch: touchPointer(),
        lockSelection: selectionLock(),
      }),
    ],
  });

  let paneWidth = $state(320);
  let startWidth = 320;
  let container: HTMLDivElement | undefined = $state();

  // Keep the left pane inside the card: the resizer takes 12px and the
  // right pane needs roughly 100px to stay legible.
  function clampWidth(value: number): number {
    const maxWidth = Math.min(
      640,
      Math.max(120, (container?.clientWidth ?? 640) - 12 - 100)
    );
    return Math.min(maxWidth, Math.max(120, value));
  }

  const resizer = createDraggable(resizerDnd, {
    id: 'resizer',
    onStart() {
      startWidth = paneWidth;
    },
    onMove({ op }) {
      paneWidth = clampWidth(startWidth + deltaOf(op).x);
    },
  });

  onMount(() => {
    if (!container) return;
    // Desktop keeps 320px; narrow cards start at half of the available
    // width instead of overflowing.
    paneWidth = clampWidth(
      Math.min(320, Math.round((container.clientWidth - 12) / 2))
    );
    startWidth = paneWidth;

    const observer = new ResizeObserver(() => {
      paneWidth = clampWidth(paneWidth);
    });
    observer.observe(container);
    return () => observer.disconnect();
  });

  onDestroy(() => {
    resizerDnd[Symbol.dispose]();
  });
</script>

<p class="mt-2 mb-4">
  Left pane width: <strong>{paneWidth}px</strong>
</p>

<div
  bind:this={container}
  class="flex h-[180px] overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-700"
>
  <div
    class="pane-left flex-none bg-neutral-100 p-4 dark:bg-neutral-800"
    style:width="{paneWidth}px"
  >
    Left pane<br />{paneWidth}px
  </div>
  <div
    class="resizer w-3 flex-none cursor-col-resize bg-neutral-300 hover:bg-neutral-400 active:bg-neutral-600 dark:bg-neutral-700 dark:hover:bg-neutral-600 dark:active:bg-neutral-500"
    aria-hidden="true"
    {@attach drag(resizer)}
  ></div>
  <div
    class="min-w-0 flex-1 overflow-hidden bg-neutral-50 p-4 dark:bg-neutral-900"
  >
    Right pane
  </div>
</div>
