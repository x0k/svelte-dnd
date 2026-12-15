<script lang="ts">
  import CodeBlock from '../components/CodeBlock.svelte';

  import sortableSetupHtml from '../snippets/sortable-setup.ts?shiki';
  import sortableListsHtml from '../snippets/sortable-lists.ts?shiki';
  import sortableUsageHtml from '../snippets/sortable-usage.svelte?shiki';
</script>

<h1 class="mb-4 text-3xl font-bold">Sortable preset</h1>
<section id="sortable" class="scroll-mt-24">
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd/sortable</code
    >
    is a factory, rather than a plugin, covering the common list case:
  </p>
  <CodeBlock html={sortableSetupHtml} />
  <CodeBlock html={sortableUsageHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Several lists: use
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >createSortableLists</code
    >
    instead —
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >sortable.list(listId)</code
    >
    returns a container droppable for a list's empty area and the overshoot just past
    its ends; attach it to the list container element:
  </p>
  <CodeBlock html={sortableListsHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >sortable.item(item)</code
    >
    returns the
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >&#123; draggable, droppable &#125;</code
    >
    pair to attach in your
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >&#123;#each&#125;</code
    >. Placement is midpoint-precise and live by default (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >live: false</code
    >
    for drop-only), measured from layout boxes, and a cancel restores the order snapshot
    taken at drag start (concurrent sortable drags are not supported).
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Dispose the sortable (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >sortable[Symbol.dispose]()</code
    >) before the context.
  </p>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    For hand-rolled lists, the immutable utilities
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >moveItem(items, id, beforeId?)</code
    >,
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >insertItem(items, item, beforeId?)</code
    >
    and
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >removeItem(items, id)</code
    >
    from
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd/list</code
    >
    return a new array — or the original reference for a no-op.
  </p>
</section>
