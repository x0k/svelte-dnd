import { absoluteHref, listPages } from '../docs-index.ts';

export const prerender = true;

export function GET() {
  const links = listPages().map(({ route, title, text }) => {
    const href = absoluteHref(route);
    const summary = text.sections[0]?.text.split('\n\n')[0];
    return `- [${title}](${href})${summary ? `: ${summary}` : ''}`;
  });
  return new Response(
    `# @x0k/svelte-dnd\n\n> A small, headless drag-and-drop engine for Svelte 5: opaque records, free functions, and tree-shakeable plugins and subpath entry points, so you bundle only the sensor, collision and targeting code you use.\n\n## Documentation\n\n${links.join('\n')}\n`,
    { headers: { 'content-type': 'text/plain; charset=utf-8' } }
  );
}
