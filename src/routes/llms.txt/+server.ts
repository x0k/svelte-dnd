import { absoluteHref, listPages } from '../docs-index.js';

export const prerender = true;

export function GET() {
  const links = listPages().map(({ route, title, text }) => {
    const href = absoluteHref(route);
    const summary = text.sections[0]?.text.split('\n\n')[0];
    return `- [${title}](${href})${summary ? `: ${summary}` : ''}`;
  });
  return new Response(
    `# @x0k/svelte-dnd\n\n> Headless drag and drop for Svelte 5. Create a context, define draggables and droppables, and attach them to elements. Sensors, previews, scrolling, and sorting are optional modules.\n\n## Documentation\n\n${links.join('\n')}\n`,
    { headers: { 'content-type': 'text/plain; charset=utf-8' } }
  );
}
