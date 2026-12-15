<script lang="ts">
  import CodeBlock from '../components/CodeBlock.svelte';

  import detectExampleHtml from '../snippets/detect-example.ts?shiki';
  import geometryExampleHtml from '../snippets/geometry-example.ts?shiki';
  import targetingWrapHtml from '../snippets/targeting-wrap.ts?shiki';
</script>

<h1 class="mb-4 text-3xl font-bold">Collision detection and targeting</h1>
<section id="collision-targeting" class="scroll-mt-24">
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Hit testing is per-droppable via <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >detect</code
    >
    (from
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd/collision</code
    >):
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >rectContains</code
    >
    (default, first hit wins ties),
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >rectIntersection</code
    >
    (negative overlap area, for large draggables) and
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >closestCenter</code
    >
    (nearest centre, never misses). A detector returns a score (lower wins) or
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >null</code
    >
    (miss). Resolution ranks by the droppable's
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >priority</code
    >
    first (higher wins, default
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >0</code
    >) — the nesting knob: give a container a higher priority than the items
    inside it instead of encoding that in detector scores.
  </p>
  <CodeBlock html={detectExampleHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Targeting is a required
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >createDnd</code
    >
    option: the installed
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >resolveTarget</code
    >
    fully owns it, and returning
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >undefined</code
    >
    means "no target". The default strategy (priority first, then detector score)
    lives at
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >@x0k/svelte-dnd/targeting</code
    >, next to
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >collisions(dnd, op)</code
    >
    (the full ranked detector scores):
  </p>
  <CodeBlock html={targetingWrapHtml} />
  <p class="mb-5 leading-7 text-neutral-800 dark:text-neutral-200">
    Geometry helpers on the collision subpath:
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >layoutRect(el)</code
    >
    (layout box ignoring CSS transforms — use instead of
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >getBoundingClientRect</code
    >
    for hit tests while FLIP animations are in flight),
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >midpoint(rect)</code
    >
    and
    <code
      class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >insertionIndex(point, rects, axis?)</code
    >
    (first rect whose midpoint is past the point, for precise placement).
  </p>
  <CodeBlock html={geometryExampleHtml} />
</section>
