<svelte:options customRenderer="./canvas-renderer.js" />

<script lang="ts">
  import { onDestroy } from 'svelte';

  import {
    createDnd,
    drag,
    drop,
    isDragged,
    isOver,
    itemType,
    resolveTarget,
  } from '#lib/core/index.js';
  import {
    rendererAttributes,
    rendererClasses,
    rendererCore,
    rendererText,
    rendererTraversal,
    rendererTree,
  } from '#lib/platforms/renderer.js';
  import { ghost, prepareGhostClone } from '#lib/plugins/ghost.js';
  import {
    clickSuppression,
    interactiveElements as pointerInteractiveElements,
    pointerSensor,
    selectionLock,
    touchPointer,
  } from '#lib/plugins/pointer-sensor.js';
  import { createSortableLists } from '#lib/sortable.js';

  import canvasRenderer, {
    capturePointer,
    closest,
    cloneElement,
    isAttached,
    onClick,
    onContextMenu,
    onKeyDown,
    onPointerCancel,
    onPointerMove,
    onPointerUp,
    pointerGestureOf,
    rectOf,
    releasePointerCapture,
    rootElement,
    setStyles,
    setTouchAction,
    setUserSelect,
    touchActionOf,
    userSelectOf,
  } from './canvas-renderer.js';

  interface Item {
    id: string;
    label: string;
  }

  type ColumnId = 'first' | 'second';

  const COLUMN_DEFS: { id: ColumnId; title: string }[] = [
    { id: 'first', title: 'First' },
    { id: 'second', title: 'Second' },
  ];

  // The renderer module implements Svelte's custom-renderer contract;
  // compose the platform from only the tree builders this demo needs and
  // the renderer's target-specific capability helpers.
  const canvasPlatform = {
    ...rendererCore(canvasRenderer, {
      rectOf,
      isAttached,
      resolveTarget,
      pointerGestureOf,
    }),
    ...rendererAttributes(canvasRenderer),
    ...rendererText(canvasRenderer),
    ...rendererTraversal(canvasRenderer),
    ...rendererClasses(canvasRenderer),
    ...rendererTree(canvasRenderer),
    layoutRectOf: rectOf,
    closest,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu,
    onClick,
    onKeyDown,
    capturePointer,
    releasePointerCapture,
    touchActionOf,
    setTouchAction,
    userSelectOf,
    setUserSelect,
    setStyles,
    cloneElement,
    rootElement,
    onTouchMove: () => () => {},
  };

  const dnd = createDnd({
    platform: canvasPlatform,
    itemType: itemType<Item>(),
    plugins: [
      pointerSensor({
        clickSuppression: clickSuppression(),
        touch: touchPointer(),
        lockSelection: selectionLock(),
        isInteractive: pointerInteractiveElements(),
      }),
      ghost({ prepareClone: prepareGhostClone() }),
    ],
  });

  let columns = $state<Record<ColumnId, Item[]>>({
    first: [
      { id: 'item-1', label: 'Alpha' },
      { id: 'item-2', label: 'Beta' },
      { id: 'item-3', label: 'Gamma' },
    ],
    second: [
      { id: 'item-4', label: 'Delta' },
      { id: 'item-5', label: 'Epsilon' },
    ],
  });

  const sortable = createSortableLists(dnd, {
    lists: () => columns,
    onListsChange: (next) => {
      columns = next;
    },
  });

  onDestroy(() => {
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
</script>

<board>
  {#each COLUMN_DEFS as column (column.id)}
    {const droppable = $derived(sortable.list(column.id))}
    <column
      id={column.id}
      class={isOver(droppable) ? 'over' : ''}
      {@attach drop(droppable)}
    >
      <title>{column.title}</title>
      {#each columns[column.id] as item (item.id)}
        {const entities = $derived(sortable.item(item))}
        <card
          id={item.id}
          class={isDragged(entities.draggable) ? 'dragging' : ''}
          {@attach drag(entities.draggable)}
          {@attach drop(entities.droppable)}
        >
          {item.label}
        </card>
      {/each}
      {#if columns[column.id].length === 0 && !isOver(droppable)}
        <empty>Drop here</empty>
      {/if}
    </column>
  {/each}
</board>
