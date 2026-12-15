import { absoluteHref, listPages } from '../docs-index.ts';

export const prerender = true;

export function GET() {
  const pages = listPages().map(({ route, title, text }) => {
    const body = text.sections
      .map((section) =>
        section.heading
          ? `${'#'.repeat(Math.max(1, section.depth))} ${section.heading}\n\n${section.text}`
          : section.text
      )
      .join('\n\n');
    return `# ${title}\n\nSource: ${absoluteHref(route)}\n\n${body}`;
  });
  return new Response(
    `# @x0k/svelte-dnd — full documentation\n\n${pages.join('\n\n---\n\n')}\n`,
    {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    }
  );
}
