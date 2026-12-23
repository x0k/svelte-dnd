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
    rendererCore,
    rendererText,
    rendererTraversal,
    rendererTree,
  } from '#lib/platforms/renderer.js';
  import { ghost } from '#lib/plugins/ghost.svelte.js';
  import {
    clickSuppression,
    pointerSensor,
    selectionLock,
    touchPointer,
  } from '#lib/plugins/pointer-sensor/index.js';
  import {
    createSortableLists,
    asListsMap,
    moveBehavior,
    sortableConfig,
  } from '#lib/sortable/index.js';

  import canvasRenderer, {
    capturePointer,
    cloneElement,
    isAttached,
    isInteractive,
    lockSelection,
    now,
    onClick,
    onContextMenu,
    onKeyDown,
    onPointerCancel,
    onPointerMove,
    onPointerUp,
    onScroll,
    pointerGestureOf,
    prepareGhostClone,
    rectOf,
    releasePointerCapture,
    requestFrame,
    rootElement,
    scheduleTimeout,
    translateElement,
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
      pointerGestureOf,
    }),
    ...rendererAttributes(canvasRenderer),
    ...rendererText(canvasRenderer),
    ...rendererTraversal(canvasRenderer),
    ...rendererTree(canvasRenderer),
    layoutRectOf: rectOf,
    isInteractive,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu,
    onClick,
    onKeyDown,
    capturePointer,
    releasePointerCapture,
    lockSelection,
    now,
    requestFrame,
    scheduleTimeout,
    translateElement,
    cloneElement,
    prepareGhostClone,
    rootElement,
    onScroll,
    onTouchMove: () => () => {},
  };

  const dnd = createDnd({
    platform: canvasPlatform,
    resolveTarget,
    itemType: itemType<Item>(),
    plugins: [
      pointerSensor({
        clickSuppression: clickSuppression(),
        touch: touchPointer(),
        lockSelection: selectionLock(),
      }),
      ghost(),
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

  const sortable = createSortableLists(
    dnd,
    sortableConfig({
      lists: () => asListsMap(columns),
      onEvent: moveBehavior({
        onMove({ item, from, to }) {
          if (from) {
            const source = columns[from.listId];
            source.splice(from.index, 1);
          }
          if (to) {
            const target = columns[to.listId];
            target.splice(to.index, 0, item);
          }
        },
      }),
    })
  );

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
