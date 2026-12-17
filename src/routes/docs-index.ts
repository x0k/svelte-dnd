// Build-time page texts for the llms.txt feeds. (Site search is
// Pagefind over the built HTML — see the `build` script.)
// `?text` imports (mdsvex) parse each document and hand back the
// plain text a reader sees, split at headings — no compilation to
// Svelte, no frontmatter. See
// https://mdsvex.pngwn.at/docs/guides/search-and-feeds
import type { DocumentText } from 'mdsvex';

import pkg from '../../package.json' with { type: 'json' };

const pages = import.meta.glob<DocumentText>('./**/+page.svx', {
  query: '?text',
  import: 'default',
  eager: true,
});

// The home and changelog pages render root markdown files as
// components; their `?text` would miss that content, so index the
// markdown sources under the routes that render them.
const readme = import.meta.glob<DocumentText>('../../README.md', {
  query: '?text',
  import: 'default',
  eager: true,
});
const changelog = import.meta.glob<DocumentText>('../../CHANGELOG.md', {
  query: '?text',
  import: 'default',
  eager: true,
});

/** Nav order, for stable search/llms.txt ordering. */
const ROUTE_ORDER = [
  '/',
  '/concepts',
  '/demos',
  '/api',
  '/platform',
  '/plugins',
  '/sortable',
  '/collision-targeting',
  '/patterns',
  '/changelog',
];

export interface PageText {
  route: string;
  title: string;
  text: DocumentText;
}

function routeOf(path: string): string {
  const route = path.slice(1, -'/+page.svx'.length);
  return route === '' ? '/' : route;
}

function mergeTexts(
  route: string,
  page: DocumentText | undefined,
  extra: DocumentText | undefined
): DocumentText {
  if (!page) {
    if (!extra) {
      throw new Error(`No text found for docs route "${route}"`);
    }
    return extra;
  }
  if (!extra) return page;
  // The home page renders the README first and its own sections
  // after; the changelog page introduces the generated content.
  const [first, second] = route === '/' ? [extra, page] : [page, extra];
  return {
    title: first.title ?? second.title,
    text: `${first.text}\n\n${second.text}`,
    sections: [...first.sections, ...second.sections],
  };
}

/** Every docs page's text, in nav order (unknown routes last, by path). */
export function listPages(): PageText[] {
  const byRoute = new Map<string, DocumentText>();
  const extras = new Map<string, DocumentText>();
  for (const [path, text] of Object.entries(pages)) {
    byRoute.set(routeOf(path), text);
  }
  for (const text of Object.values(readme)) {
    extras.set('/', text);
  }
  for (const text of Object.values(changelog)) {
    extras.set('/changelog', text);
  }
  for (const route of new Set([...byRoute.keys(), ...extras.keys()])) {
    byRoute.set(
      route,
      mergeTexts(route, byRoute.get(route), extras.get(route))
    );
  }
  const known = ROUTE_ORDER.flatMap((route) => {
    const text = byRoute.get(route);
    return text ? [{ route, text }] : [];
  });
  const rest = [...byRoute.entries()]
    .filter(([route]) => !ROUTE_ORDER.includes(route))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([route, text]) => ({ route, text }));
  return [...known, ...rest].map(({ route, text }) => ({
    route,
    title: text.title ?? route,
    text,
  }));
}

/**
 * Site origin for the llms.txt feeds, derived from the package
 * repository as the GitHub Pages project site
 * (`https://<owner>.github.io/<repo>`). It cannot use the prerender
 * request's origin (a placeholder unless `paths.origin` is set, and
 * setting `paths.origin` makes the prerenderer crawl the README's
 * absolute `https://<owner>.github.io/<repo>` links as internal ones).
 */
function siteOrigin(): string {
  const repositoryUrl = (
    typeof pkg.repository === 'string' ? pkg.repository : pkg.repository.url
  )
    .replace(/^git\+/, '')
    .replace(/\.git$/, '');
  const { hostname, pathname } = new URL(repositoryUrl);
  const [owner, repo] = pathname.split('/').filter(Boolean);
  if (hostname !== 'github.com' || !owner || !repo) {
    throw new Error(
      `Cannot derive a GitHub Pages origin from repository URL "${repositoryUrl}"`
    );
  }
  return `https://${owner}.github.io/${repo}`;
}

const SITE_ORIGIN = siteOrigin();

/** Absolute href for a route, for the llms.txt feeds. */
export function absoluteHref(route: string): string {
  return `${SITE_ORIGIN}${route}`;
}
