<script lang="ts">
  import { page } from '$app/state';

  type Heading = {
    id: string;
    text: string;
    level: 2 | 3;
  };

  const HEADING_SELECTOR = 'h2[id], h3[id]';
  const ACTIVE_OFFSET = 96;

  let { content }: { content: HTMLElement | undefined } = $props();

  let headings = $state.raw<Heading[]>([]);
  let activeId: string | undefined = $state();

  function collectHeadings(root: HTMLElement): Heading[] {
    return Array.from(root.querySelectorAll<HTMLElement>(HEADING_SELECTOR))
      .filter((element) => element.id !== '')
      .map((element): Heading => ({
        id: element.id,
        text: element.textContent?.trim() ?? '',
        level: element.tagName === 'H3' ? 3 : 2,
      }));
  }

  function sameHeadings(a: Heading[], b: Heading[]): boolean {
    return (
      a.length === b.length &&
      a.every(
        (heading, index) =>
          heading.id === b[index].id &&
          heading.text === b[index].text &&
          heading.level === b[index].level
      )
    );
  }

  // Re-scan after the content renders, on navigation, and whenever the
  // content subtree changes (async/nested sections, demos, etc.).
  $effect(() => {
    const root = content;
    // Read reactively so navigation re-runs the scan.
    const pathname = page.url.pathname;

    if (!root) {
      headings = [];
      return;
    }

    let current: Heading[] = [];
    let currentPathname = '';

    const update = () => {
      const next = collectHeadings(root);
      if (pathname !== currentPathname || !sameHeadings(current, next)) {
        current = next;
        currentPathname = pathname;
        headings = next;
      }
    };

    update();

    const observer = new MutationObserver(update);
    observer.observe(root, { childList: true, subtree: true });

    return () => observer.disconnect();
  });

  $effect(() => {
    const list = headings;
    if (list.length === 0) {
      activeId = undefined;
      return;
    }

    let frame = 0;

    const updateActive = () => {
      frame = 0;
      let currentId = list[0].id;
      for (const heading of list) {
        const element = document.getElementById(heading.id);
        if (element && element.getBoundingClientRect().top <= ACTIVE_OFFSET) {
          currentId = heading.id;
        }
      }
      activeId = currentId;
    };

    const scheduleUpdate = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(updateActive);
      }
    };

    updateActive();

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('hashchange', scheduleUpdate);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('hashchange', scheduleUpdate);
    };
  });
</script>

<aside
  class="hidden xl:sticky xl:top-[calc(6rem_+_1px)] xl:block xl:max-h-[calc(100vh_-_6rem_-_1px)] xl:self-start xl:overflow-y-auto"
>
  {#if headings.length > 0}
    <nav aria-label="On this page">
      <p
        class="mb-2 px-3 text-xs font-medium tracking-wide text-neutral-500 uppercase dark:text-neutral-400"
      >
        On this page
      </p>
      <ul class="border-l border-neutral-200 dark:border-neutral-800">
        {#each headings as heading (heading.id)}
          <li>
            <a
              href={`#${heading.id}`}
              aria-current={activeId === heading.id ? 'location' : undefined}
              class={[
                '-ml-px block border-l py-1 text-sm transition-colors',
                heading.level === 3 ? 'pl-6' : 'pl-3',
                activeId === heading.id
                  ? 'border-neutral-900 font-medium text-neutral-900 dark:border-neutral-100 dark:text-neutral-100'
                  : 'border-transparent text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
              ]}
            >
              {heading.text}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  {/if}
</aside>
