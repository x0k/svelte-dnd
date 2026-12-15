<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';

  let { children } = $props();

  // Route ids (with the (docs) group); resolve() strips the group
  // segment, so the rendered URLs are /, /api, /plugins, …
  const links = [
    { href: '/(docs)', label: 'Overview' },
    { href: '/(docs)/api', label: 'API reference' },
    { href: '/(docs)/plugins', label: 'Plugins' },
    { href: '/(docs)/collision-targeting', label: 'Collision & targeting' },
    { href: '/(docs)/patterns', label: 'Patterns' },
    { href: '/(docs)/changelog', label: 'Changelog' },
  ] as const;

  function isActive(href: (typeof links)[number]['href']): boolean {
    return page.route.id === href;
  }
</script>

<div class="relative mx-auto w-full max-w-[1200px] px-4 py-10">
  <aside class="mb-8 xl:absolute xl:inset-y-0 xl:left-4 xl:mb-0 xl:w-[200px]">
    <nav
      aria-label="Documentation"
      class="flex gap-1 overflow-x-auto xl:sticky xl:top-20 xl:flex-col xl:overflow-visible"
    >
      {#each links as link (link.href)}
        <a
          href={resolve(link.href)}
          aria-current={isActive(link.href) ? 'page' : undefined}
          class={[
            'rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
            isActive(link.href)
              ? 'bg-neutral-100 font-medium text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100'
              : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100',
          ]}
        >
          {link.label}
        </a>
      {/each}
    </nav>
  </aside>

  <main class="mx-auto w-full max-w-[700px]">
    {@render children()}
  </main>
</div>
