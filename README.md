# @x0k/svelte-dnd

A small, headless drag-and-drop engine for Svelte 5. No classes, no
public state: every record is opaque, and its internals are reachable
only through free functions. Behavior is composed from tree-shakeable
plugins and subpath entry points, so you bundle only the sensor,
collision and targeting code you use.

- [Documentation](https://x0k.github.io/svelte-dnd/)
- [Discord](https://discord.gg/hVxFWk7dRn)

## Installation

```sh
npm install @x0k/svelte-dnd
```

Requires Svelte 5:

```svelte
<script lang="ts">
  import { createDnd, drag, drop, isDragged, itemType } from '@x0k/svelte-dnd';
  import { pointerSensor } from '@x0k/svelte-dnd/plugins/pointer-sensor';
  import { ghost } from '@x0k/svelte-dnd/plugins/ghost';
  import { createSortableList } from '@x0k/svelte-dnd/sortable';
  import * as platform from '@x0k/svelte-dnd/platforms/dom';

  interface Item {
    id: string;
    label: string;
  }

  let portalEl: HTMLDivElement | undefined;

  const dnd = createDnd({
    platform,
    itemType: itemType<Item>(),
    plugins: [pointerSensor(), ghost({ portalTo: () => portalEl })],
  });

  let items = $state<Item[]>([
    { id: '1', label: 'Foo' },
    { id: '2', label: 'Bar' },
  ]);

  const sortable = createSortableList(dnd, {
    items: () => items,
    onItemsChange: (next) => {
      items = next;
    },
  });
</script>

<div bind:this={portalEl}>
  {#each items as item (item.id)}
    {const entities = $derived(sortable.item(item))}
    <div
      class:dragged={isDragged(entities.draggable)}
      {@attach drag(entities.draggable)}
      {@attach drop(entities.droppable)}
    >
      {item.label}
    </div>
  {/each}
</div>
```

## License

MIT
