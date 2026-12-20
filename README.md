# @x0k/svelte-dnd

Headless drag and drop for Svelte 5.

The core is a small set of functions: create a context, describe draggable and
droppable items, and attach them to elements. Input sensors, ghost previews,
autoscroll, scrolling helpers, and list sorting live in separate
tree-shakeable modules, so you only ship the features you use.

- [Documentation](https://x0k.github.io/svelte-dnd/)
- [Discord](https://discord.gg/hVxFWk7dRn)

## Installation

```sh
npm install @x0k/svelte-dnd
```

Requires Svelte 5.

## Quick start

A sortable list with pointer dragging and a ghost preview:

```svelte
<script lang="ts">
  import {
    createDnd,
    drag,
    drop,
    isDragged,
    itemType,
    resolveTarget,
  } from '@x0k/svelte-dnd';
  import { pointerSensor } from '@x0k/svelte-dnd/plugins/pointer-sensor';
  import { ghost, prepareGhostClone } from '@x0k/svelte-dnd/plugins/ghost';
  import { createSortableList } from '@x0k/svelte-dnd/sortable';
  import * as domPlatform from '@x0k/svelte-dnd/platforms/dom';
  import { layoutRectOf } from '@x0k/svelte-dnd/platforms/dom-layout';

  interface Item {
    id: string;
    label: string;
  }

  const platform = { ...domPlatform, layoutRectOf };
  const dnd = createDnd({
    platform,
    resolveTarget,
    itemType: itemType<Item>(),
    plugins: [pointerSensor(), ghost({ prepareClone: prepareGhostClone() })],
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

<div>
  {#each items as item (item.id)}
    {@const entities = sortable.item(item)}
    <div
      class={{ dragged: isDragged(entities.draggable) }}
      {@attach drag(entities.draggable)}
      {@attach drop(entities.droppable)}
    >
      {item.label}
    </div>
  {/each}
</div>
```

- `createDnd` creates the drag context and installs its plugins.
- `createSortableList` updates your items array as the list is reordered.
- `drag` and `drop` are attachments: they register an element while it is
  mounted and clean it up when it is removed.
- `isDragged` is reactive, so it can drive classes and other UI directly.
- Dispose the sortable before its context. `using` works too.

## Documentation

- [Core concepts](https://x0k.github.io/svelte-dnd/concepts)
- [Plugins and modifiers](https://x0k.github.io/svelte-dnd/plugins)
- [Sortable preset](https://x0k.github.io/svelte-dnd/sortable)
- [API reference](https://x0k.github.io/svelte-dnd/api)

## License

MIT
