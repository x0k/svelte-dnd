<script lang="ts">
  import { drag, drop, isDragged } from '#lib/index.js';
  import type { SortableList } from '#lib/plugins/sortable.js';

  interface Item {
    id: string;
    label: string;
    locked?: boolean;
  }

  let { sortable, item }: { sortable: SortableList<Item>; item: Item } =
    $props();
  const entities = $derived(sortable.item(item));
</script>

<div
  class:dragged={isDragged(entities.draggable)}
  {@attach drag(entities.draggable)}
  {@attach drop(entities.droppable)}
>
  {item.label}
</div>
