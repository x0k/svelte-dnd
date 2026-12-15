<script lang="ts">
  import CodeBlock from '../components/CodeBlock.svelte';

  import customPluginHtml from '../snippets/custom-plugin.ts?shiki';
  import modifiersExampleHtml from '../snippets/modifiers-example.ts?shiki';
  import pluginsExampleHtml from '../snippets/plugins-example.ts?shiki';
</script>

<h1 class="mb-4 text-3xl font-bold">Plugins &amp; modifiers</h1>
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
  <CodeBlock html={pluginsExampleHtml} />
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
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Modifiers rewrite move points before collision — context-level first, then
    per-draggable:
  </p>
  <CodeBlock html={modifiersExampleHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    A custom plugin is the same shape — a function receiving the context:
  </p>
  <CodeBlock html={customPluginHtml} />
</section>
