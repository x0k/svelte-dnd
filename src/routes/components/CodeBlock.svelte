<script lang="ts">
  // `html` is Shiki-highlighted markup produced at dev/build time by
  // the ?shiki Vite plugin (see vite-plugins.ts).
  let { html, flush = false }: { html: string; flush?: boolean } = $props();

  const preClasses =
    'overflow-x-auto [&>pre]:m-0 [&>pre]:p-4 [&>pre]:text-sm [&>pre]:leading-relaxed [&_code]:font-mono';
</script>

<div
  class={flush
    ? preClasses
    : `mb-4 rounded-lg border border-neutral-200 dark:border-neutral-700 ${preClasses}`}
>
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- build-time Shiki output from local snippet/demo files -->
  {@html html}
</div>
