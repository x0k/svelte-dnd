<script lang="ts">
  import { onDestroy } from 'svelte';

  import { createDnd, subscribe } from '../../lib/index.ts';
  import { pointerSensor } from '../../lib/plugins/pointer-sensor.ts';
  import { createSortableList } from '../../lib/plugins/sortable.ts';

  import SortableRow from './SortableRow.svelte';

  interface Item {
    id: string;
    label: string;
  }

  const dnd = createDnd<Item>({ plugins: [pointerSensor()] });

  let items = $state<Item[]>([
    { id: 'w-1', label: 'Wrapper Alpha' },
    { id: 'w-2', label: 'Wrapper Beta' },
    { id: 'w-3', label: 'Wrapper Gamma' },
  ]);
  let moveCount = $state(0);

  const sortable = createSortableList(dnd, {
    items: () => items,
    onItemsChange: (next) => {
      items = next;
    },
  });

  onDestroy(() => {
    dnd[Symbol.dispose]();
    sortable[Symbol.dispose]();
  });
</script>

<section class="mt-10" aria-labelledby="wrapper-heading">
  <h2 id="wrapper-heading" class="text-2xl font-bold">
    Component wrappers &amp; monitor attachment
  </h2>
  <p class="mt-2 mb-4">
    Each row is a <code>SortableRow</code> component; this section counts drag
    <code>move</code> events through an attachment-scoped monitor:
    <strong>{moveCount}</strong> moves.
  </p>

  <div
    class="max-w-[400px]"
    {@attach () =>
      subscribe(dnd, 'move', () => {
        moveCount++;
      })}
  >
    {#each items as item (item.id)}
      <SortableRow {sortable} {item} />
    {/each}
  </div>
</section>
