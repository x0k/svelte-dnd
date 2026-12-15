<script lang="ts">
  import { drag, drop, isDragged } from '../../lib/index.ts';
  import type { SortableList } from '../../lib/plugins/sortable.ts';

  interface Item {
    id: string;
    label: string;
  }

  // Component-per-item shape: the component instance is the entity's
  // lifetime, and re-renders replace the entities' stored options.
  let { sortable, item }: { sortable: SortableList<Item>; item: Item } =
    $props();

  const entities = $derived(sortable.item(item));
</script>

<div
  class={[
    'mb-2 cursor-grab rounded-md border border-gray-200 bg-white px-[0.85rem] py-[0.65rem] select-none active:cursor-grabbing',
    isDragged(entities.draggable) && 'opacity-35',
  ]}
  {@attach drag(entities.draggable)}
  {@attach drop(entities.droppable)}
>
  {item.label}
</div>
