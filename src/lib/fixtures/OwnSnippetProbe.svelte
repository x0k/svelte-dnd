<script lang="ts">
  import { createDnd, itemType, own, resolveTarget } from '#lib/core/index.js';
  import * as platform from '#lib/platforms/dom/core.js';

  let { onDispose }: { onDispose: () => void } = $props();

  const dnd = createDnd({
    platform,
    resolveTarget,
    itemType: itemType<string>(),
    plugins: [],
  });
  let show = $state(true);
</script>

{#snippet bar()}
  {const owned = own(dnd, {
    [Symbol.dispose]() {
      onDispose();
    },
  })}
  <div data-testid="bar">{owned !== undefined ? 'owned' : ''}</div>
{/snippet}

{#if show}
  {@render bar()}
{/if}
<button type="button" onclick={() => (show = !show)}>Toggle</button>
<button type="button" onclick={() => dnd[Symbol.dispose]()}>Dispose</button>
