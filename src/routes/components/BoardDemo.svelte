<script lang="ts">
  import { onDestroy } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';

  import { createDnd, drag, drop, isDragged, isOver } from '#lib/index.js';
  import { ghost } from '#lib/plugins/ghost.js';
  import { autoscroll } from '#lib/plugins/autoscroll.js';
  import { pointerSensor } from '#lib/plugins/pointer-sensor.js';
  import { createSortableLists } from '#lib/plugins/sortable.js';
  import { resolveTarget } from '#lib/targeting.js';

  interface Item {
    id: string;
    label: string;
  }

  type ColumnId = 'first' | 'second';

  const COLUMN_DEFS: { id: ColumnId; title: string }[] = [
    { id: 'first', title: 'First' },
    { id: 'second', title: 'Second' },
  ];

  let portalEl: HTMLDivElement | undefined;

  const dnd = createDnd<Item>({
    resolveTarget,
    plugins: [
      pointerSensor(),
      ghost({ portalTo: () => portalEl }),
      autoscroll(),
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

  // Multi-list sortable preset: live precise reorder across and within
  // columns, with snapshot/restore on cancel handled by the preset.
  const sortable = createSortableLists(dnd, {
    lists: () => columns,
    onListsChange: (next) => {
      columns = next as Record<ColumnId, Item[]>;
    },
  });

  onDestroy(() => {
    sortable[Symbol.dispose]();
    dnd[Symbol.dispose]();
  });
</script>

<section class="mt-10" aria-labelledby="board-heading">
  <h2 id="board-heading" class="text-2xl font-bold">Two-column board</h2>
  <p class="mt-2 mb-4">
    Items use a ghost clone while dragging, and columns autoscroll when you drag
    near an edge. Dragging over the top or bottom half of an item reorders live,
    placing the dragged item before or after it precisely; neighbours animate to
    their new slots. Release outside the columns, or press Escape, to cancel
    back to the original position.
  </p>

  <div bind:this={portalEl}>
    <div class="flex items-start gap-4">
      {#each COLUMN_DEFS as column (column.id)}
        {const droppable = $derived(sortable.list(column.id))}
        <section
          class={[
            'column min-h-[220px] flex-1 rounded-lg border p-3 transition-colors duration-150',
            isOver(droppable)
              ? 'border-blue-600 bg-blue-50 shadow-[inset_0_0_0_1px_#2563eb]'
              : 'border-gray-300 bg-gray-50',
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
                'item mb-2 cursor-grab rounded-md border border-gray-200 bg-white px-[0.85rem] py-[0.65rem] select-none active:cursor-grabbing',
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
              class="rounded-md border border-dashed border-gray-400 p-4 text-center text-gray-500"
            >
              Drop here
            </div>
          {/if}
        </section>
      {/each}
    </div>
  </div>
</section>
