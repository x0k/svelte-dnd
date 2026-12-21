<script lang="ts">
  import { onDestroy } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';

  import {
    createDnd,
    drag,
    drop,
    isDragged,
    isOver,
    itemType,
    resolveTarget,
  } from '#lib/core/index.js';
  import { layoutRectOf } from '#lib/platforms/dom-layout.js';
  import { createTouchInput } from '#lib/platforms/dom-touch.js';
  import * as domPlatform from '#lib/platforms/dom.js';
  import { autoscroll } from '#lib/plugins/autoscroll.svelte.js';
  import { dragScrollWheel } from '#lib/plugins/drag-scroll-wheel.svelte.js';
  import { dragScroll } from '#lib/plugins/drag-scroll.svelte.js';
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
    createSortableLists,
    sortableConfig,
    sortableKeyboard,
  } from '#lib/sortable/index.js';

  interface Item {
    id: string;
    label: string;
  }

  type ColumnId = 'first' | 'second';

  const COLUMN_DEFS: { id: ColumnId; title: string }[] = [
    { id: 'first', title: 'First' },
    { id: 'second', title: 'Second' },
  ];

  // Touch input is normalized so a live cross-column move keeps its
  // gesture when the source node is destroyed and recreated.
  const platform = { ...domPlatform, ...createTouchInput(), layoutRectOf };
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
  const listConfig = sortableConfig({
    lists: () => columns,
    onListsChange: (next) => {
      columns = next;
    },
  });
  const keyboard = sortableKeyboard(listConfig);
  const dnd = createDnd({
    resolveTarget,
    itemType: itemType<Item>(),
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
      ghost({ prepareClone: prepareGhostClone() }),
      autoscroll(),
    ],
  });

  // Multi-list sortable preset: live precise reorder across and within
  // columns, with per-drag cancel restore handled by the preset.
  const sortable = createSortableLists(dnd, listConfig);

  onDestroy(() => {
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
</script>

<div>
  <div class="flex items-start gap-4">
    {#each COLUMN_DEFS as column (column.id)}
      {const droppable = $derived(sortable.list(column.id))}
      <section
        class={[
          'column min-h-[220px] flex-1 rounded-lg border p-3 transition-colors duration-150',
          isOver(droppable)
            ? 'border-neutral-800 bg-neutral-100 shadow-[inset_0_0_0_1px_#262626] dark:border-neutral-400 dark:bg-neutral-800 dark:shadow-[inset_0_0_0_1px_#a3a3a3]'
            : 'border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900',
        ]}
        aria-label={column.title}
        {@attach drop(droppable)}
      >
        <h3 class="mb-3 text-base font-semibold">{column.title}</h3>

        {#each columns[column.id] as item (item.id)}
          {const entities = $derived(sortable.item(item))}
          <div
            animate:flip={{ duration: 350, easing: cubicOut }}
            class={[
              'item mb-2 cursor-grab rounded-md border border-neutral-200 bg-white px-[0.85rem] py-[0.65rem] select-none active:cursor-grabbing dark:border-neutral-700 dark:bg-neutral-800',
              isDragged(entities.draggable) && 'opacity-35',
            ]}
            {@attach drag(entities.draggable)}
            {@attach drop(entities.droppable)}
          >
            {item.label}
          </div>
        {/each}

        {#if columns[column.id].length === 0 && !isOver(droppable)}
          <div
            class="rounded-md border border-dashed border-neutral-400 p-4 text-center text-neutral-500 dark:border-neutral-600 dark:text-neutral-400"
          >
            Drop here
          </div>
        {/if}
      </section>
    {/each}
  </div>
</div>
