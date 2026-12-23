# @x0k/svelte-dnd

Headless drag and drop for Svelte 5.

The core is a small set of functions: create a context, describe draggable and
droppable items, and attach them to elements. Input sensors, ghost previews,
autoscroll, scrolling helpers, and list sorting live in separate
tree-shakeable modules.

- [Documentation](https://x0k.github.io/svelte-dnd/)
- [Discord](https://discord.gg/hVxFWk7dRn)

## Installation

```sh
npm install @x0k/svelte-dnd
```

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
  import { ghost } from '@x0k/svelte-dnd/plugins/ghost';
  import {
    moveBehavior,
    createSortableList,
    sortableConfig,
  } from '@x0k/svelte-dnd/sortable';
  import * as platform from '@x0k/svelte-dnd/platforms/dom/core';
  import { prepareGhostClone } from '@x0k/svelte-dnd/platforms/dom/ghost';
  import { layoutRectOf } from '@x0k/svelte-dnd/platforms/dom/layout';

  interface Item {
    id: string;
    label: string;
  }

  const dnd = createDnd({
    platform: {
      ...platform,
      layoutRectOf,
      prepareGhostClone,
    },
    resolveTarget,
    itemType: itemType<Item>(),
    plugins: [pointerSensor(), ghost()],
  });

  let items = $state<Item[]>([
    { id: '1', label: 'Foo' },
    { id: '2', label: 'Bar' },
  ]);

  const sortable = createSortableList(
    dnd,
    sortableConfig({
      items: () => items,
      onEvent: moveBehavior({
        onMove({ item, from, to }) {
          if (from) {
            items.splice(from.index, 1);
          }
          if (to) {
            items.splice(to.index, 0, item);
          }
        },
      }),
    })
  );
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

`drag` and `drop` are Svelte attachments that register elements while mounted.
`moveBehavior()` is a recipe over the raw `onEvent` lifecycle; use
`swapBehavior()` for swapping items on pointer drop or pass a custom
`onEvent(event, context)` handler. Dispose the sortable before its context;
`using` works for both.

## Documentation

- [Demos](https://x0k.github.io/svelte-dnd/demos)
- [Core concepts](https://x0k.github.io/svelte-dnd/concepts)
- [Plugins and modifiers](https://x0k.github.io/svelte-dnd/plugins)
- [Sortable preset](https://x0k.github.io/svelte-dnd/sortable)
- [Collision and targeting](https://x0k.github.io/svelte-dnd/collision-targeting)
- [Platform](https://x0k.github.io/svelte-dnd/platform)
- [Patterns](https://x0k.github.io/svelte-dnd/patterns)
- [API reference](https://x0k.github.io/svelte-dnd/api)

## License

MIT
