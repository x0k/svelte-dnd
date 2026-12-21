<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';

  let { class: className, ...props }: HTMLAttributes<HTMLSpanElement> =
    $props();
</script>

<span
  {...props}
  class={[
    'column-handle inline-flex h-6 w-6 shrink-0 cursor-grab items-center justify-center rounded text-neutral-400 select-none hover:bg-neutral-200 hover:text-neutral-600 active:cursor-grabbing dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300',
    className,
  ]}
  aria-hidden="true"
>
  <svg
    class="h-4 w-4"
    viewBox="0 0 16 16"
    fill="currentColor"
    aria-hidden="true"
  >
    <circle cx="6" cy="4" r="1.25"></circle>
    <circle cx="10" cy="4" r="1.25"></circle>
    <circle cx="6" cy="8" r="1.25"></circle>
    <circle cx="10" cy="8" r="1.25"></circle>
    <circle cx="6" cy="12" r="1.25"></circle>
    <circle cx="10" cy="12" r="1.25"></circle>
  </svg>
</span>
