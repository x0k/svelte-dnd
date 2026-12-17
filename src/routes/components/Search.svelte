<script lang="ts">
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import type { ResolvedPathname } from '$app/types';
  import { SvelteSet } from 'svelte/reactivity';

  // Minimal local typings for Pagefind's runtime module, which is
  // generated into `build/pagefind/` by the post-build step and has
  // no types of its own. The module is dynamically imported from a
  // URL and validated at runtime. Pagefind 1.6 search hits are lazy:
  // they carry no `meta`/`sub_results` until `data()` resolves, and
  // the resolved page title lives in `meta.title` with the page URL
  // alongside it (there is no `heading` field either — a
  // sub-result's `title` is its section heading). Enriched hits that
  // already carry `meta`/`sub_results` are handled too.
  type PagefindSubResult = {
    url: string;
    title: string;
    heading?: string;
    excerpt?: string;
    plain_excerpt?: string;
    score?: number;
  };

  type PagefindHitData = {
    url?: string;
    meta?: { title?: string; url?: string };
    excerpt?: string;
    plain_excerpt?: string;
    sub_results?: PagefindSubResult[];
  };

  type PagefindHit = PagefindHitData & {
    data?: () => Promise<PagefindHitData>;
  };

  type PagefindModule = {
    search: (query: string) => Promise<{ results: PagefindHit[] }>;
    options: (opts: { baseUrl: string }) => Promise<void>;
  };

  function isPagefindModule(value: unknown): value is PagefindModule {
    return (
      typeof value === 'object' &&
      value !== null &&
      'search' in value &&
      typeof value.search === 'function' &&
      'options' in value &&
      typeof value.options === 'function'
    );
  }

  type SearchResultItem = {
    href: ResolvedPathname;
    title: string;
    heading: string;
    excerpt: string;
  };

  const MAX_RESULTS = 8;
  const SEARCH_DEBOUNCE_MS = 120;
  const LISTBOX_ID = 'docs-search-listbox';
  const OPTION_ID_PREFIX = 'docs-search-option-';
  const LOAD_FAILED_HINT =
    'Search index is only available in the production build (pnpm build).';

  const NAMED_ENTITIES = new Map<string, string>([
    ['amp', '&'],
    ['lt', '<'],
    ['gt', '>'],
    ['quot', '"'],
    ['apos', "'"],
    ['nbsp', ' '],
  ]);

  function decodeCodePoint(digits: string, radix: number): string | undefined {
    const code = Number.parseInt(digits, radix);
    if (
      !Number.isFinite(code) ||
      code <= 0 ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      return undefined;
    }
    return String.fromCodePoint(code);
  }

  function decodeEntities(value: string): string {
    return value.replace(
      /&(#x[\da-f]+|#\d+|[a-z]+);/gi,
      (match, entity: string) => {
        if (entity.toLowerCase().startsWith('#x')) {
          return decodeCodePoint(entity.slice(2), 16) ?? match;
        }
        if (entity.startsWith('#')) {
          return decodeCodePoint(entity.slice(1), 10) ?? match;
        }
        return NAMED_ENTITIES.get(entity.toLowerCase()) ?? match;
      }
    );
  }

  // Pagefind URLs come from build filenames (`/platform.html#core-port`),
  // while the site uses clean URLs (`/platform#core-port`, prefixed with
  // the deployment base by `resolve()`).
  function resolveResultUrl(raw: string): ResolvedPathname | undefined {
    if (raw === '') return undefined;
    const hashIndex = raw.indexOf('#');
    const path = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
    const hash = hashIndex === -1 ? '' : raw.slice(hashIndex);
    let normalizedPath = path.replace(/\.html$/, '');
    if (normalizedPath.endsWith('/index')) {
      normalizedPath = normalizedPath.slice(0, -'/index'.length);
      if (normalizedPath === '') normalizedPath = '/';
    }
    if (!normalizedPath.startsWith('/') || normalizedPath.startsWith('//')) {
      return undefined;
    }
    // `resolve('/')` is the deployment base with a trailing slash
    // (`/` in dev, `/svelte-dnd/` on GitHub Pages). Pagefind result
    // URLs are already site-relative, so prefix them with that base.
    const base = resolve('/');
    return `${base}${normalizedPath.slice(1)}${hash}` as ResolvedPathname;
  }

  // Pagefind excerpts wrap matches in <mark> (and may contain HTML
  // entities); render them as plain text without {@html}.
  function stripTags(value: string): string {
    return decodeEntities(value.replace(/<[^>]*>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function flattenResults(
    hits: PagefindHit[]
  ): Promise<SearchResultItem[]> {
    const seen = new SvelteSet<string>();
    const flattened: SearchResultItem[] = [];

    const push = (item: SearchResultItem): void => {
      if (seen.has(item.href)) return;
      seen.add(item.href);
      flattened.push(item);
    };

    for (const hit of hits) {
      if (flattened.length >= MAX_RESULTS) break;

      let data: PagefindHitData;
      try {
        data =
          hit.meta || hit.sub_results || !hit.data ? hit : await hit.data();
      } catch {
        continue;
      }

      const pageTitle = (data.meta?.title ?? '').trim();
      const pageHref = resolveResultUrl(data.meta?.url ?? data.url ?? '');
      const subResults =
        data.sub_results && data.sub_results.length > 0
          ? data.sub_results
          : null;

      if (!subResults) {
        if (!pageHref) continue;
        push({
          href: pageHref,
          title: pageTitle,
          heading: '',
          excerpt: stripTags(data.excerpt ?? data.plain_excerpt ?? ''),
        });
        continue;
      }

      for (const sub of subResults) {
        const href = resolveResultUrl(sub.url) ?? pageHref;
        if (!href) continue;
        const title = pageTitle || (sub.title ?? '').trim();
        const rawHeading = (sub.heading ?? sub.title ?? '').trim();
        push({
          href,
          title,
          heading: rawHeading !== title ? rawHeading : '',
          excerpt: stripTags(sub.excerpt ?? sub.plain_excerpt ?? ''),
        });
        if (flattened.length >= MAX_RESULTS) return flattened;
      }
    }

    return flattened;
  }

  let query = $state('');
  let open = $state(false);
  let activeIndex = $state(-1);
  let loading = $state(false);
  let searching = $state(false);
  let loadFailed = $state(false);
  let results = $state.raw<SearchResultItem[]>([]);

  let input: HTMLInputElement | undefined;
  let container: HTMLDivElement | undefined;

  let pagefind: PagefindModule | null = null;
  let loadPromise: Promise<PagefindModule | null> | null = null;
  let hasFailed = false;
  let searchToken = 0;

  const trimmedQuery = $derived(query.trim());
  const showDropdown = $derived(open && (trimmedQuery !== '' || loading));
  const activeResult = $derived(
    activeIndex >= 0 ? results[activeIndex] : undefined
  );
  const activeDescendant = $derived(
    showDropdown && activeResult
      ? `${OPTION_ID_PREFIX}${activeIndex}`
      : undefined
  );
  const showLoading = $derived(loading || (searching && results.length === 0));

  function optionId(index: number): string {
    return `${OPTION_ID_PREFIX}${index}`;
  }

  function closeSearch(clearQuery = false): void {
    open = false;
    activeIndex = -1;
    if (clearQuery) {
      query = '';
      searching = false;
      searchToken += 1;
    }
  }

  async function loadPagefind(): Promise<PagefindModule | null> {
    loading = true;
    loadFailed = false;
    hasFailed = false;
    try {
      // The generated Pagefind index lives under the deployment base
      // (`resolve('/')` ends with a slash in both dev and production).
      const url = `${resolve('/')}pagefind/pagefind.js`;
      const imported: unknown = await import(/* @vite-ignore */ url);
      if (!isPagefindModule(imported)) {
        throw new Error('Invalid Pagefind module');
      }
      await imported.options({ baseUrl: '/' });
      pagefind = imported;
    } catch {
      // No index in `pnpm dev` (the script only exists after
      // `pnpm build`); keep the failure sticky so typing does not
      // retry the import on every query. Focus/Cmd+K retries once.
      pagefind = null;
      hasFailed = true;
      loadFailed = true;
    } finally {
      loading = false;
      loadPromise = null;
    }
    return pagefind;
  }

  function ensureLoaded(allowRetry = false): Promise<PagefindModule | null> {
    if (pagefind) return Promise.resolve(pagefind);
    if (hasFailed && !allowRetry) return Promise.resolve(null);
    loadPromise ??= loadPagefind();
    return loadPromise;
  }

  function handleFocus(): void {
    open = true;
    void ensureLoaded(true);
  }

  function handleInput(): void {
    open = true;
    activeIndex = 0;
    void ensureLoaded();
  }

  function handleFocusOut(event: FocusEvent): void {
    const nextFocus = event.relatedTarget;
    if (nextFocus instanceof Node && container?.contains(nextFocus)) {
      return;
    }
    closeSearch();
  }

  function activateActive(): void {
    if (!activeResult) return;
    const anchor = container?.querySelector<HTMLAnchorElement>(
      `#${optionId(activeIndex)}`
    );
    anchor?.click();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!showDropdown || results.length === 0) return;
      event.preventDefault();
      if (event.key === 'ArrowDown') {
        activeIndex =
          activeIndex < 0 ? 0 : Math.min(activeIndex + 1, results.length - 1);
      } else {
        activeIndex = activeIndex < 0 ? 0 : Math.max(activeIndex - 1, 0);
      }
    } else if (event.key === 'Enter') {
      if (!showDropdown || !activeResult) return;
      event.preventDefault();
      activateActive();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch(true);
      // Clear the DOM value too: blurring re-syncs `bind:value` from
      // the input, which would otherwise restore the cleared query.
      if (input) input.value = '';
      input?.blur();
    }
  }

  // Debounced Pagefind search; the token discards stale responses.
  $effect(() => {
    const currentQuery = query.trim();
    if (currentQuery === '') return;

    const token = ++searchToken;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const mod = await ensureLoaded();
          if (token !== searchToken) return;
          if (!mod) {
            results = [];
            return;
          }
          searching = true;
          const response = await mod.search(currentQuery);
          if (token !== searchToken) return;
          const flattened = await flattenResults(response.results ?? []);
          if (token !== searchToken) return;
          results = flattened;
        } catch {
          if (token === searchToken) results = [];
        } finally {
          if (token === searchToken) searching = false;
        }
      })();
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  });

  // Cmd/Ctrl+K anywhere focuses and opens the search.
  $effect(() => {
    const onKeydown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open = true;
        void ensureLoaded(true);
        input?.focus();
      }
    };
    window.addEventListener('keydown', onKeydown);
    return () => {
      window.removeEventListener('keydown', onKeydown);
    };
  });

  // Clicks outside the search box close the dropdown.
  $effect(() => {
    const onClick = (event: MouseEvent): void => {
      if (!open) return;
      const target = event.target;
      if (target instanceof Node && container?.contains(target)) return;
      closeSearch();
    };
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('click', onClick);
    };
  });

  // Keep the active option visible while navigating with the keyboard.
  $effect(() => {
    if (!showDropdown || !activeResult) return;
    const element = container?.querySelector<HTMLElement>(
      `#${optionId(activeIndex)}`
    );
    element?.scrollIntoView({ block: 'nearest' });
  });

  // Close and clear whenever the route (or its hash) changes.
  $effect(() => {
    const href = page.url.href;
    void href;
    query = '';
    open = false;
    activeIndex = -1;
    searching = false;
    searchToken += 1;
  });
</script>

<div
  bind:this={container}
  class="relative w-full max-w-40 min-w-0 transition-[max-width] duration-150 focus-within:max-w-56 sm:max-w-52 sm:focus-within:max-w-72"
  onfocusout={handleFocusOut}
>
  <input
    bind:this={input}
    bind:value={query}
    type="search"
    placeholder="Search docs…"
    aria-label="Search documentation"
    role="combobox"
    aria-expanded={showDropdown}
    aria-haspopup="listbox"
    aria-controls={LISTBOX_ID}
    aria-activedescendant={activeDescendant}
    aria-autocomplete="list"
    autocomplete="off"
    spellcheck={false}
    class="h-9 w-full min-w-0 rounded-md border border-neutral-200 bg-white px-3 pr-12 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100 dark:focus:border-neutral-600"
    onfocus={handleFocus}
    oninput={handleInput}
    onkeydown={handleKeydown}
  />
  <span
    aria-hidden="true"
    class="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-neutral-200 px-1 text-[11px] text-neutral-500 sm:block dark:border-neutral-800"
  >
    ⌘K
  </span>

  {#if showDropdown}
    <div
      id={LISTBOX_ID}
      role="listbox"
      aria-label="Search results"
      class="absolute top-full left-1/2 z-20 mt-2 max-h-96 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-950"
    >
      {#if showLoading}
        <div class="px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
          Loading…
        </div>
      {:else if loadFailed}
        <div class="px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
          {LOAD_FAILED_HINT}
        </div>
      {:else if results.length === 0}
        <div class="px-3 py-2 text-sm text-neutral-500 dark:text-neutral-400">
          No results for “{trimmedQuery}”
        </div>
      {:else}
        {#each results as result, index (result.href)}
          <a
            id={optionId(index)}
            href={result.href}
            role="option"
            aria-selected={index === activeIndex}
            class={[
              'block px-3 py-2',
              index === activeIndex ? 'bg-neutral-100 dark:bg-neutral-800' : '',
            ]}
            onmouseenter={() => (activeIndex = index)}
            onclick={() => closeSearch()}
          >
            <span
              class="block truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100"
            >
              {result.title}{#if result.heading}<span
                  class="ml-1 font-normal text-neutral-500 dark:text-neutral-400"
                >
                  · {result.heading}</span
                >{/if}
            </span>
            {#if result.excerpt}
              <span
                class="line-clamp-2 text-sm text-neutral-600 dark:text-neutral-400"
              >
                {result.excerpt}
              </span>
            {/if}
          </a>
        {/each}
      {/if}
    </div>
  {/if}
</div>
