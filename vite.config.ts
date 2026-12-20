import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import { mdsvex } from 'mdsvex';
import { defineConfig } from 'vitest/config';

import { docsRefs, highlight, shikiImport } from './vite-plugins.ts';

export default defineConfig({
  plugins: [
    docsRefs(),
    mdsvex({
      extensions: ['.md', '.svx'],
      heading_ids: true,
      highlight: (code, { lang, inline }) =>
        inline ? null : highlight(code, lang || 'text'),
    }),
    shikiImport(),
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
        experimental: { async: true, customRenderer: true },
      },
      adapter: adapter({
        fallback: '404.html',
      }),
      paths: {
        // GitHub Pages serves the demo from /<repo>; the pages workflow
        // sets BASE_PATH=/svelte-dnd for the production build.
        base: process.argv.includes('dev')
          ? ''
          : ((process.env.BASE_PATH ?? '') as `/${string}`),
      },
      experimental: { remoteFunctions: true },
    }),
  ],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'client',
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', headless: true }],
          },
          include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          exclude: ['src/lib/server/**'],
        },
      },

      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
        },
      },
    ],
  },
});
