<script lang="ts">
  import CodeBlock from '../components/CodeBlock.svelte';

  import monitorAttachHtml from '../snippets/monitor-attach.svelte?shiki';
  import resizerExampleHtml from '../snippets/resizer-example.ts?shiki';
  import sortableRowHtml from '../snippets/sortable-row.svelte?shiki';
</script>

<h1 class="mb-3 text-3xl font-bold">Patterns</h1>
<p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
  Component-style usage, consumer patterns, and behavior notes.
</p>
<section id="components" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">Component-style usage</h2>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    The function API composes into components without any library-provided
    components: a per-item component is the idiomatic shape, since the component
    instance <em>is</em> the entity lifetime. For
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >SortableRow.svelte</code
    >:
  </p>
  <CodeBlock html={sortableRowHtml} />
  <CodeBlock html={monitorAttachHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Parents just render
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >&lt;SortableRow &#123;sortable&#125; &#123;item&#125; /&gt;</code
    >
    per item in a keyed
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >&#123;#each&#125;</code
    >. Monitors are plain subscriptions — inline one as an attachment (<code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >&#123;@attach () =&gt; subscribe(dnd, 'move', handler)&#125;</code
    >), or scope it with
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >$effect(() =&gt; subscribe(dnd, 'finish', handler))</code
    >.
  </p>
</section>
<section id="patterns" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">Consumer patterns</h2>
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    These mirror the motivating consumers (a tiling UI and a form-schema builder
    previously built on a class-based DnD core and on dnd-kit):
  </p>
  <ul
    class="mb-4 list-disc space-y-3 pl-6 leading-7 text-neutral-800 dark:text-neutral-200"
  >
    <li>
      <strong>Continuous drags without a drop</strong> (split-pane resizers): a
      draggable with
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onStart</code
      >
      /
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove</code
      >
      hooks and no droppable; read
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >deltaOf(op)</code
      >
      or
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >positionOf(op)</code
      >
      in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove</code
      >. Use a context without the
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >ghost</code
      >
      plugin so nothing is cloned.
    </li>
    <CodeBlock html={resizerExampleHtml} />
    <li>
      <strong>Move semantics</strong> (tabs, tree nodes): unmount/removal
      happens in the draggable's
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onBeforeDrop</code
      >, after
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >beforeDrop</code
      >
      prevention and before the target's
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onDrop</code
      >. Snapshot payloads in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onStart</code
      >
      and return them from
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >data: () =&gt; snapshot</code
      >.
    </li>
    <li>
      <strong>Segmented drop targets</strong> (edge-aware insertion): compute
      the segment in the droppable's
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove</code
      >
      from
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >positionOf(op).current</code
      >
      and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >elementOf(target)</code
      >, store it in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >$state</code
      >, branch on it in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onDrop</code
      >.
    </li>
    <li>
      <strong>Thin drop indicators</strong>: many small droppables (2px bars
      between list items) work with
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >rectContains</code
      >; the consumer decides the drop index in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onDrop</code
      >.
    </li>
    <li>
      <strong>Type-filtered drops</strong>:
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >createDroppable&lt;Item, Accepted&gt;(dnd, &#123; accepts, onDrop
        &#125;)</code
      >
      narrows the payload type by predicate;
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >accepts(droppable, draggable)</code
      >
      exposes the same eligibility check for
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >isReady</code
      >-style UI.
    </li>
  </ul>
</section>
<section id="behavior" class="scroll-mt-24">
  <h2 class="mt-16 mb-5 text-2xl font-bold">Behavior notes</h2>
  <ul
    class="mb-4 list-disc space-y-3 pl-6 leading-7 text-neutral-800 dark:text-neutral-200"
  >
    <li>
      Escape and contextmenu cancel <strong>all</strong> concurrent drags.
    </li>
    <li>
      Drops are delivered synchronously (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >flushSync</code
      >);
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >data</code
      >
      is a live
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >DeepReadonly&lt;T&gt;</code
      >
      view (identity preserved) — snapshot it yourself with
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >$state.snapshot</code
      >
      in a handler if you need a detached copy.
    </li>
    <li>
      Target
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove</code
      >
      also fires on the entering move (after
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onEnter</code
      >), so segment computations in
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >onMove</code
      >
      are never stale at drop time.
    </li>
    <li>
      Operations are keyed by
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >pointerId</code
      >; starting a drag for a pointer (or source) that already has one cancels
      the previous operation — one active drag per pointer and per source.
    </li>
    <li>
      The
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >move</code
      >
      monitor and move hooks carry a pointer
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >event</code
      >
      only for pointer-driven moves; keyboard/programmatic moves carry none (read
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >currentPointOf(op)</code
      >).
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >drop</code
      >
      /
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >cancel</code
      >
      /
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >finish</code
      >
      payloads carry the stopping event when the sensor supplied one.
    </li>
  </ul>
</section>
