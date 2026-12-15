<script lang="ts">
  import { onDestroy } from 'svelte';

  import { createDnd, createDraggable, deltaOf, drag } from '#lib/index.js';
  import { pointerSensor } from '#lib/plugins/pointer-sensor.js';
  import { resolveTarget } from '#lib/targeting.js';

  // Second, independent demo: a continuous-drag resizer with no droppable
  // target and no ghost. Its own context, so it cannot interact with the board.
  const resizerDnd = createDnd({
    resolveTarget,
    plugins: [pointerSensor()],
  });

  let paneWidth = $state(320);
  let startWidth = 320;

  function clampWidth(value: number): number {
    return Math.min(640, Math.max(120, value));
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

  onDestroy(() => {
    resizerDnd[Symbol.dispose]();
  });
</script>

<section class="mt-10" aria-labelledby="resizer-heading">
  <h2 id="resizer-heading" class="text-2xl font-bold">
    Continuous drag: split-pane resizer
  </h2>
  <p class="mt-2 mb-4">
    No droppable and no ghost here — the draggable&rsquo;s <code>onMove</code>
    hook follows
    <code>deltaOf(op)</code>. Left pane width: <strong>{paneWidth}px</strong>
  </p>

  <div class="flex h-[180px] overflow-hidden rounded-lg border border-gray-300">
    <div class="pane-left flex-none bg-blue-50 p-4" style:width="{paneWidth}px">
      Left pane<br />{paneWidth}px
    </div>
    <div
      class="resizer w-3 flex-none cursor-col-resize bg-gray-300 hover:bg-blue-300 active:bg-blue-600"
      aria-hidden="true"
      {@attach drag(resizer)}
    ></div>
    <div class="flex-1 bg-gray-50 p-4">Right pane</div>
  </div>
</section>
