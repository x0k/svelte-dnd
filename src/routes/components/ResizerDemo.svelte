<script lang="ts">
  import { onDestroy } from 'svelte';

  import {
    createDnd,
    createDraggable,
    deltaOf,
    drag,
    resolveTarget,
  } from '#lib/core/index.js';
  import * as platform from '#lib/platforms/dom/core.js';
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

  const MIN_PANE_WIDTH = 120;
  let paneWidth = $state(320);
  let startWidth = 0;
  let containerWidth = $state(Infinity);
  const maxWidth = $derived(
    Math.max(MIN_PANE_WIDTH, containerWidth - 12 - 112)
  );
  const width = $derived(
    Math.min(Math.max(MIN_PANE_WIDTH, paneWidth), maxWidth)
  );

  const resizer = createDraggable(resizerDnd, {
    id: 'resizer',
    onStart() {
      startWidth = width;
    },
    onMove({ op }) {
      paneWidth = Math.min(
        maxWidth,
        Math.max(MIN_PANE_WIDTH, startWidth + deltaOf(op).x)
      );
    },
  });

  onDestroy(() => {
    resizerDnd[Symbol.dispose]();
  });
</script>

<p class="mt-2 mb-4">Drag the divider between the panes.</p>

<div
  bind:clientWidth={containerWidth}
  class="flex h-[180px] overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-700"
>
  <div
    class="pane-left flex-none bg-neutral-100 p-4 dark:bg-neutral-800"
    style="width: {width}px"
  >
    Left pane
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
