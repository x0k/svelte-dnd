<script lang="ts">
  import { untrack } from 'svelte';

  import {
    createDnd,
    itemType,
    resolveTarget,
    type Dnd,
    type DndPlugin,
  } from '#lib/core/index.js';
  import * as platform from '#lib/platforms/dom/core.js';

  let {
    setup,
    plugins = [],
  }: {
    setup: (dnd: Dnd<string, typeof platform>) => void;
    plugins?: DndPlugin<string, typeof platform>[];
  } = $props();

  const dnd = createDnd({
    platform,
    resolveTarget,
    itemType: itemType<string>(),
    plugins: untrack(() => plugins),
  });

  untrack(() => setup(dnd));
</script>
