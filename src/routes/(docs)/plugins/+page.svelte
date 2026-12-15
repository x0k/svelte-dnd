<script lang="ts">
  import CodeBlock from '../../components/CodeBlock.svelte';

  import sortableSetupHtml from '../../snippets/sortable-setup.ts?shiki';
</script>

<h1 class="mb-4 text-3xl font-bold">Plugins and the sortable preset</h1>
<section id="plugins" class="scroll-mt-24">
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    A plugin is <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >(dnd) =&gt; Unsubscribe</code
    >, receiving only the public function API. A factory must not throw after
    acquiring resources unless it cleans up first, and the returned cleanup must
    be idempotent and must not throw; disposal stops active operations, marks
    the context disposed, then runs cleanups in plugin order — plugins own their
    errors.
  </p>
  <ul
    class="mb-4 list-disc space-y-3 pl-6 leading-7 text-neutral-800 dark:text-neutral-200"
  >
    <li>
      <strong>pointerSensor</strong> (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >&#123; threshold = 4, delay = 0, interactive? &#125;</code
      >) — pointer events with activation threshold/delay (delay activates on a
      timer once crossed), drag handles (inside or outside the draggable's
      subtree), interactive-element ignoring, Escape / contextmenu cancel, and
      click suppression after a completed drop. Moves are coalesced to one
      collision pass per animation frame.
    </li>
    <li>
      <strong>keyboardSensor</strong> (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >&#123; step = 24, announce = true &#125;</code
      >) — Space/Enter picks up, arrows move (Shift = ×4), Space/Enter drops,
      Escape cancels, with polite live-region announcements.
    </li>
    <li>
      <strong>ghost</strong> (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >&#123; portalTo?, class?, zIndex? &#125;</code
      >) — fixed-position clone following the pointer, preserving the grab
      offset.
    </li>
    <li>
      <strong>autoscroll</strong> (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >&#123; edgeZone = 40, maxSpeed = 600 &#125;</code
      >) — edge-zone scrolling of scrollable ancestors (falling back to the
      document).
    </li>
    <li>
      <strong>Modifiers</strong> rewrite move points before collision:
      context-level via
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >createDnd(&#123; resolveTarget, modifiers &#125;)</code
      >, then per-draggable. Bundled:
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >restrictToAxis('x' | 'y')</code
      >
      and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >snapToGrid(size)</code
      >
      from
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >@x0k/svelte-dnd/modifiers</code
      >.
    </li>
  </ul>
</section>
<section id="sortable" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">Sortable preset</h2>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd/plugins/sortable</code
    >
    is a factory, rather than a plugin, covering the common list case:
  </p>
  <CodeBlock html={sortableSetupHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Use
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >createSortableLists(dnd, &#123; lists, onListsChange &#125;)</code
    >
    for several lists, and
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >sortable.list(listId)</code
    >
    for a container droppable covering empty/overshoot areas.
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
