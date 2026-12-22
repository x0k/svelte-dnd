<script lang="ts">
  import {
    createDnd,
    createDraggable,
    drag,
    dragHandle,
    isDragged,
    resolveTarget,
  } from '#lib/core/index.js';
  import * as platform from '#lib/platforms/dom/core.js';
  import { pointerSensor } from '#lib/plugins/pointer-sensor/index.js';

  const dnd = createDnd({
    platform,
    resolveTarget,
    plugins: [pointerSensor()],
  });
  const draggable = createDraggable(dnd, {
    id: 'src',
    data: () => 'payload',
  });
</script>

<div
  data-testid="item"
  data-dragged={isDragged(draggable)}
  style="position:absolute;left:0;top:0;width:50px;height:50px;"
  {@attach drag(draggable)}
>
  <span
    data-testid="handle"
    style="display:block;width:20px;height:20px;"
    {@attach dragHandle(draggable)}
  >
    handle
  </span>
</div>
