<script lang="ts">
  import { onDestroy } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';

  import {
    createDnd,
    currentPointOf,
    drag,
    dragHandle,
    drop,
    elementOf,
    isDragged,
    isOver,
    itemType,
    operation,
    resolveTarget,
  } from '#lib/core/index.js';
  import { layoutRectOf } from '#lib/platforms/dom-layout.js';
  import { createTouchInput } from '#lib/platforms/dom-touch.js';
  import * as domPlatform from '#lib/platforms/dom.js';
  import { autoscroll } from '#lib/plugins/autoscroll.svelte.js';
  import { dragScrollWheel } from '#lib/plugins/drag-scroll-wheel.svelte.js';
  import { dragScroll } from '#lib/plugins/drag-scroll.svelte.js';
  import { dragState } from '#lib/plugins/drag-state.svelte.js';
  import { ghost, prepareGhostClone } from '#lib/plugins/ghost.svelte.js';
  import {
    keyboardAnnouncements,
    keyboardSensor,
    rovingFocus,
  } from '#lib/plugins/keyboard-sensor/index.js';
  import {
    clickSuppression,
    pointerSensor,
    selectionLock,
    touchPointer,
  } from '#lib/plugins/pointer-sensor/index.js';
  import {
    createSortableList,
    createSortableLists,
    sortableConfig,
    sortableKeyboard,
  } from '#lib/sortable/index.js';

  import {
    COLUMN_DEFS,
    createInitialColumns,
    isColumn,
    isItem,
    type BoardEntity,
  } from './board-data.js';
  import ColumnHandle from './ColumnHandle.svelte';

  const platform = { ...domPlatform, ...createTouchInput(), layoutRectOf };
  let columnOrder = $state(COLUMN_DEFS);
  let itemsByColumn = $state(createInitialColumns());

  // Both sortables share one context and accept only their own payload type.
  const itemConfig = sortableConfig({
    lists: () => itemsByColumn,
    onListsChange: (next) => {
      itemsByColumn = next;
    },
    accepts: isItem,
  });
  const columnConfig = sortableConfig({
    items: () => columnOrder,
    onItemsChange: (next) => {
      columnOrder = next;
    },
    axis: 'x',
    // Columns commit on drop instead of shifting live under the pointer.
    live: false,
    accepts: isColumn,
  });
  const keyboard = sortableKeyboard(itemConfig, columnConfig);
  const dnd = createDnd({
    resolveTarget,
    itemType: itemType<BoardEntity>(),
    platform,
    plugins: [
      keyboard.plugin,
      pointerSensor({
        clickSuppression: clickSuppression(),
        touch: touchPointer(),
        lockSelection: selectionLock(),
      }),
      dragScroll(),
      dragScrollWheel(),
      keyboardSensor({
        navigation: keyboard.navigation,
        roving: rovingFocus(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
      // Before ghost so the clone inherits the drag-state attribute.
      dragState(),
      ghost({ prepareClone: prepareGhostClone() }),
      autoscroll(),
    ],
  });

  const itemSortable = createSortableLists(dnd, itemConfig);
  const columnSortable = createSortableList(dnd, columnConfig);

  function indicatorSide(
    element: HTMLElement | undefined
  ): 'before' | 'after' | undefined {
    const op = operation(dnd);
    if (!op || op.kind !== 'pointer' || !element) {
      return undefined;
    }
    const rect = platform.layoutRectOf(element);
    return currentPointOf(op).x < rect.left + rect.width / 2
      ? 'before'
      : 'after';
  }

  onDestroy(() => {
    itemSortable[Symbol.dispose]();
    columnSortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
</script>

<div
  class="board h-[360px] [scrollbar-width:thin] overflow-x-auto overflow-y-hidden pb-3"
>
  <div class="flex h-full w-max items-stretch gap-4 px-4">
    {#each columnOrder as column (column.id)}
      {const columnDroppable = $derived(itemSortable.list(column.id))}
      {const columnEntities = $derived(columnSortable.item(column))}
      {const columnDragged = $derived(isDragged(columnEntities.draggable))}
      {const columnTarget = $derived(
        !columnDragged && isOver(columnEntities.droppable)
      )}
      {const columnIndicator = $derived(
        columnTarget
          ? indicatorSide(elementOf(columnEntities.droppable))
          : undefined
      )}
      <section
        animate:flip={{ duration: 350, easing: cubicOut }}
        class={[
          'column relative flex h-full w-54 shrink-0 flex-col rounded-lg border p-3 text-base leading-7 text-neutral-700 transition duration-150 dark:text-neutral-300',
          isOver(columnDroppable)
            ? 'border-neutral-800 bg-neutral-100 shadow-[inset_0_0_0_1px_#262626] dark:border-neutral-400 dark:bg-neutral-800 dark:shadow-[inset_0_0_0_1px_#a3a3a3]'
            : columnDragged
              ? 'border-dashed border-neutral-400 bg-neutral-50 dark:border-neutral-500 dark:bg-neutral-900'
              : 'border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900',
        ]}
        aria-label={column.title}
        {@attach drag(columnEntities.draggable)}
        {@attach drop(columnEntities.droppable)}
      >
        {#if columnIndicator}
          <span
            class={[
              'column-indicator pointer-events-none absolute inset-y-0 z-10 w-1 rounded-full bg-neutral-800 dark:bg-neutral-200',
              // gap-4 is 16px: center the 4px line 8px from the border box,
              // plus the 1px border that insets the absolute containing block.
              columnIndicator === 'before' ? '-left-[11px]' : '-right-[11px]',
            ]}
            data-side={columnIndicator}
            aria-hidden="true"
          ></span>
        {/if}

        <div
          class={[
            'column-header mb-3 flex shrink-0 items-center justify-between gap-2',
            columnDragged && 'opacity-35',
          ]}
        >
          <span class="column-title text-base font-semibold"
            >{column.title}</span
          >
          <ColumnHandle {@attach dragHandle(columnEntities.draggable)} />
        </div>

        <div
          class={[
            'column-list relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto pr-1',
            columnDragged && 'opacity-35',
          ]}
          {@attach drop(columnDroppable)}
        >
          {#each itemsByColumn[column.id] as item (item.id)}
            {const itemEntities = $derived(itemSortable.item(item))}
            <div
              animate:flip={{ duration: 350, easing: cubicOut }}
              class={[
                'item mb-2 cursor-grab rounded-md border border-neutral-200 bg-white px-[0.85rem] py-[0.65rem] text-base leading-7 text-neutral-700 select-none active:cursor-grabbing dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
                isDragged(itemEntities.draggable) && 'opacity-35',
              ]}
              {@attach drag(itemEntities.draggable)}
              {@attach drop(itemEntities.droppable)}
            >
              {item.label}
            </div>
          {/each}

          {#if itemsByColumn[column.id].length === 0 && !isOver(columnDroppable)}
            <div
              class="rounded-md border border-dashed border-neutral-400 p-4 text-center text-neutral-500 dark:border-neutral-600 dark:text-neutral-400"
            >
              Drop here
            </div>
          {/if}
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  /* The ghost clone appended to body inherits the drag-state attribute. */
  :global(body > [data-drag-state='dragging']) {
    rotate: 4deg;
    animation: board-ghost-tilt 200ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  @keyframes -global-board-ghost-tilt {
    from {
      rotate: 0deg;
    }
    to {
      rotate: 4deg;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(body > [data-drag-state='dragging']) {
      animation: none;
    }
  }

  /* Pivot columns on their handle (1px border + 12px padding + 12px half
     handle) so the handle stays under the pointer while tilting. */
  :global(body > .column[data-drag-state='dragging']) {
    transform-origin: calc(100% - 25px) 25px;
  }
</style>
