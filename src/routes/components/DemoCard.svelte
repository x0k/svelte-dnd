<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    code,
    children,
  }: { title: string; code?: Snippet; children: Snippet } = $props();

  // Source can be long (whole demo components): collapsed by default,
  // expanded on demand.
  let open = $state(false);
</script>

<section
  class="mb-10 overflow-hidden rounded-xl border border-neutral-200 dark:border-neutral-800"
>
  <div
    class="border-b border-neutral-200 px-4 py-3 text-base font-semibold dark:border-neutral-800"
  >
    {title}
  </div>
  <div class="px-4 py-6">
    {@render children()}
  </div>
  {#if code}
    <div class="border-t border-neutral-200 dark:border-neutral-800">
      <button
        type="button"
        onclick={() => (open = !open)}
        aria-expanded={open}
        class="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
      >
        <span>{open ? 'Hide code' : 'Show code'}</span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-4 w-4 transition-transform {open ? 'rotate-180' : ''}"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {#if open}
        <div
          class="border-t border-neutral-200 dark:border-neutral-800 [&>pre]:m-0"
        >
          {@render code()}
        </div>
      {/if}
    </div>
  {/if}
</section>
