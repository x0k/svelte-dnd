<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';

  import favicon from '../assets/favicon.svg';

  import './layout.css';
  import Search from './components/Search.svelte';
  import TableOfContents from './components/TableOfContents.svelte';

  const TITLES: Record<string, string> = {
    '/': '@x0k/svelte-dnd',
    '/concepts': 'Core concepts · @x0k/svelte-dnd',
    '/demos': 'Demos · @x0k/svelte-dnd',
    '/api': 'API reference · @x0k/svelte-dnd',
    '/platform': 'Platform · @x0k/svelte-dnd',
    '/plugins': 'Plugins & modifiers · @x0k/svelte-dnd',
    '/sortable': 'Sortable · @x0k/svelte-dnd',
    '/collision-targeting': 'Collision & targeting · @x0k/svelte-dnd',
    '/patterns': 'Patterns · @x0k/svelte-dnd',
    '/changelog': 'Changelog · @x0k/svelte-dnd',
  };

  const title = $derived(TITLES[page.route.id ?? '/'] ?? '@x0k/svelte-dnd');

  const links = [
    { href: '/', label: 'Overview' },
    { href: '/concepts', label: 'Core concepts' },
    { href: '/demos', label: 'Demos' },
    { href: '/api', label: 'API reference' },
    { href: '/platform', label: 'Platform' },
    { href: '/plugins', label: 'Plugins & modifiers' },
    { href: '/sortable', label: 'Sortable preset' },
    { href: '/collision-targeting', label: 'Collision & targeting' },
    { href: '/patterns', label: 'Patterns' },
    { href: '/changelog', label: 'Changelog' },
  ] as const;

  function isActive(href: (typeof links)[number]['href']): boolean {
    return page.route.id === href;
  }

  let menuOpen = $state(false);

  // The inline script in app.html applies the persisted/system theme
  // to <html> before first paint; mirror it here for the toggle icon.
  let dark = $state(
    typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark')
  );

  function toggleTheme(): void {
    dark = !dark;
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }

  let content: HTMLElement | undefined = $state();

  let { children } = $props();
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <title>{title}</title>
  <script
    data-goatcounter="https://svelte-dnd.counter.x0k.dev/count"
    async
    src="https://svelte-dnd.counter.x0k.dev/count.js"
  ></script>
</svelte:head>

{#snippet navLinks()}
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
      onclick={() => (menuOpen = false)}
    >
      {link.label}
    </a>
  {/each}
{/snippet}

<header
  class="sticky top-0 z-10 border-b border-neutral-200 bg-white/90 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/90"
>
  <div
    class="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:h-14 sm:flex-nowrap sm:gap-4 sm:py-0"
  >
    <div class="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
      <a
        href={resolve('/')}
        class="shrink-0 font-semibold text-neutral-900 dark:text-neutral-100"
      >
        @x0k/svelte-dnd
      </a>
    </div>
    <div
      class="order-last flex w-full min-w-0 justify-center sm:order-none sm:w-auto sm:flex-1"
    >
      <Search />
    </div>
    <div class="flex shrink-0 items-center gap-1">
      <a
        href="https://github.com/x0k/svelte-dnd"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="GitHub repository"
        class="rounded-md p-2 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="currentColor"
          class="h-5 w-5"
          aria-hidden="true"
        >
          <path
            d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.295-1.552 3.3-1.23 3.3-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
          />
        </svg>
      </a>
      <button
        type="button"
        onclick={toggleTheme}
        aria-label="Toggle dark theme"
        class="shrink-0 rounded-md p-2 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        {#if dark}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="h-5 w-5"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2" />
            <path d="M12 20v2" />
            <path d="m4.93 4.93 1.41 1.41" />
            <path d="m17.66 17.66 1.41 1.41" />
            <path d="M2 12h2" />
            <path d="M20 12h2" />
            <path d="m6.34 17.66-1.41 1.41" />
            <path d="m19.07 4.93-1.41 1.41" />
          </svg>
        {:else}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        {/if}
      </button>
      <button
        type="button"
        onclick={() => (menuOpen = !menuOpen)}
        aria-label={menuOpen
          ? 'Close documentation menu'
          : 'Open documentation menu'}
        aria-expanded={menuOpen}
        aria-controls="mobile-docs-nav"
        class="shrink-0 rounded-md p-2 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 xl:hidden dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
      >
        {#if menuOpen}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        {:else}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M4 6h16" />
            <path d="M4 12h16" />
            <path d="M4 18h16" />
          </svg>
        {/if}
      </button>
    </div>
  </div>
  {#if menuOpen}
    <nav
      id="mobile-docs-nav"
      aria-label="Documentation"
      class="absolute inset-x-0 top-full z-20 max-h-[calc(100vh_-_4rem)] overflow-y-auto border-b border-neutral-200 bg-white px-4 py-3 shadow-lg xl:hidden dark:border-neutral-800 dark:bg-neutral-950"
    >
      <div class="mx-auto flex max-w-[1400px] flex-col gap-1">
        {@render navLinks()}
      </div>
    </nav>
  {/if}
</header>

<div
  class="relative mx-auto grid w-full max-w-[1400px] grid-cols-1 gap-5 px-4 py-6 sm:gap-6 sm:py-8 xl:grid-cols-[200px_minmax(0,1fr)_200px] xl:gap-8 xl:py-10"
>
  <aside
    class="hidden min-w-0 xl:sticky xl:top-[calc(6rem_+_1px)] xl:block xl:self-start"
  >
    <nav aria-label="Documentation" class="flex flex-col gap-1">
      {@render navLinks()}
    </nav>
  </aside>

  <main
    bind:this={content}
    class="prose prose-code:before:content-none prose-code:after:content-none dark:prose-invert mx-auto w-full max-w-[800px] min-w-0"
  >
    {@render children()}
  </main>

  <TableOfContents {content} />
</div>
