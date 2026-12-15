<script lang="ts">
  import { resolve } from '$app/paths';
  import BoardDemo from './components/BoardDemo.svelte';
  import CodeBlock from './components/CodeBlock.svelte';
  import DemoCard from './components/DemoCard.svelte';
  import ResizerDemo from './components/ResizerDemo.svelte';

  import boardDemoHtml from './components/BoardDemo.svelte?shiki';
  import resizerDemoHtml from './components/ResizerDemo.svelte?shiki';
  import lazyFlagsHtml from './snippets/lazy-flags.ts?shiki';
</script>

<div
  class="min-w-0 font-sans leading-normal text-neutral-900 dark:text-neutral-100"
>
  <h1 class="mb-3 text-4xl font-bold">Documentation</h1>
  <p class="mb-8 text-neutral-600 dark:text-neutral-400">
    A small, headless drag-and-drop engine for Svelte 5. No classes, no public
    state: every record is opaque, and its internals are reachable only through
    free functions. Behavior is composed from tree-shakeable plugins and subpath
    entry points, so you bundle only the sensor, collision and targeting code
    you use. Live demos are embedded near the top of this page.
  </p>
  <section id="install" class="scroll-mt-24">
    <h2 class="mt-16 mb-5 text-2xl font-bold">Installation</h2>
    <pre
      class="mb-4 overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-100 p-4 font-mono text-sm leading-7 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"><code
        >npm install @x0k/svelte-dnd</code
      ></pre>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      Requires Svelte 5 (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >^5.0.0</code
      > peer dependency).
    </p>
  </section>
  <section id="demos" class="scroll-mt-24">
    <h2 class="mt-16 mb-5 text-2xl font-bold">Demos</h2>
    <DemoCard title="Two-column board" codeHtml={boardDemoHtml}>
      <BoardDemo />
    </DemoCard>
    <DemoCard
      title="Continuous drag: split-pane resizer"
      codeHtml={resizerDemoHtml}
    >
      <ResizerDemo />
    </DemoCard>
  </section>
  <section id="concepts" class="scroll-mt-24">
    <h2 class="mt-16 mb-5 text-2xl font-bold">Core concepts</h2>
    <h3 class="mt-10 mb-3 text-lg font-semibold">Opaque records</h3>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >Dnd</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >Draggable</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >Droppable</code
      >
      and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >DragOperation</code
      >
      expose no public properties or methods (identity fields
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >id</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >pointerId</code
      >
      and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >sourceId</code
      >
      aside). All state lives under private symbols that are not re-exported from
      the entry point; the free-function API (see the
      <a
        class="font-medium text-neutral-800 underline underline-offset-2 hover:text-black dark:text-neutral-200 dark:hover:text-white"
        href={resolve('/api')}>API reference</a
      >) is the only way in.
    </p>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      Advanced plugin authors can deliberately import the symbol keys from
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >@x0k/svelte-dnd/internals</code
      >.
    </p>

    <h3 class="mt-10 mb-3 text-lg font-semibold">
      One payload type per context
    </h3>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >createDnd&lt;Data&gt;()</code
      >
      — use a union or a base interface when different kinds of items travel through
      one context.
    </p>

    <h3 class="mt-10 mb-3 text-lg font-semibold">Free functions</h3>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      Sensors, feedback and autoscroll are plugins; per-entity behavior is
      supplied as option hooks.
    </p>

    <h3 class="mt-10 mb-3 text-lg font-semibold">Multi-pointer core</h3>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      Every active drag is an operation keyed by
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >pointerId</code
      >.
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >operations(dnd)</code
      >
      exposes all of them and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >operation(dnd)</code
      >
      is the common single-drag case. The bundled
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >pointerSensor</code
      >
      tracks only the primary pointer; concurrent operations are for custom or programmatic
      sensors, driven with
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >moveDrag</code
      >
      /
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >stopDrag</code
      >
      by
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >pointerId</code
      >.
    </p>

    <h3 class="mt-10 mb-3 text-lg font-semibold">
      Stable identity, lazy reads
    </h3>
    <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
      Factories are get-or-create by id per context: calling
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >createDraggable</code
      >
      again for the same item (e.g.
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >$derived(...)</code
      >
      in an
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >&#123;#each&#125;</code
      >) returns the stable instance and <em>replaces</em> its stored options,
      so fresh hooks and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >data</code
      >
      closures take effect immediately.
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >data</code
      >
      and
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >disabled</code
      >
      are lazy readers (<code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >data: () =&gt; item</code
      >,
      <code
        class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
        >disabled: () =&gt; item.locked</code
      >), evaluated on every read — a bare boolean would freeze at creation
      time. Entity identity caches live as long as the context (detaching is
      temporary during remounts/FLIP); scope contexts per surface instead of
      keeping one forever-global context over an unbounded id space.
    </p>
    <CodeBlock html={lazyFlagsHtml} />
  </section>
</div>
