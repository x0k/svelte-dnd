import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

import diff from '@shikijs/langs/diff';
import json from '@shikijs/langs/json';
import shellscript from '@shikijs/langs/shellscript';
import svelte from '@shikijs/langs/svelte';
import ts from '@shikijs/langs/typescript';
import githubDark from '@shikijs/themes/github-dark';
import githubLight from '@shikijs/themes/github-light';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { Plugin } from 'vite';

// Synchronous Shiki highlighter shared by the mdsvex `highlight`
// hook in vite.config.ts (adapted from svelte-tiler's
// src/vite-plugins.ts, which used the same sync core setup).
const shiki = createHighlighterCoreSync({
  themes: [githubLight, githubDark],
  langs: [ts, svelte, shellscript, json, diff],
  engine: createJavaScriptRegexEngine(),
});

// Dual light/dark themes: the emitted markup uses CSS variables
// (--shiki-light / --shiki-dark), resolved by the .dark class in
// layout.css, so code blocks follow the site theme.
export function highlight(code: string, lang: string): string {
  return shiki.codeToHtml(code, {
    lang,
    themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
  });
}

function publicSpecifier(specifier: string): string {
  if (specifier === '#lib/core/index.js') {
    return '@x0k/svelte-dnd';
  }
  if (specifier.startsWith('#lib/helpers/')) {
    return `@x0k/svelte-dnd/lib/${specifier.slice('#lib/helpers/'.length).replace(/\.js$/, '')}`;
  }
  if (specifier.startsWith('#lib/')) {
    return `@x0k/svelte-dnd/${specifier.slice('#lib/'.length).replace(/\.js$/, '')}`;
  }
  return specifier.replace(/\.js$/, '');
}

// Build-time syntax highlighting for demo source files: `?shiki`
// imports resolve to the highlighted HTML of the target file. Imports
// use the internal `#lib` alias, so rewrite them to the public package
// name for display.
export function shikiImport(): Plugin {
  const virtualModulePrefix = '\0shiki:';
  const virtualModuleSuffix = '.shiki.js';
  let root = process.cwd();
  return {
    name: 'vite-plugin-shiki-import',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
    },
    resolveId(source, importer) {
      if (source.startsWith(virtualModulePrefix)) {
        return source;
      }
      const queryIndex = source.indexOf('?');
      if (queryIndex === -1) {
        return null;
      }
      const [sourcePath, query] = [
        source.slice(0, queryIndex),
        source.slice(queryIndex + 1),
      ];
      if (query.split('&').includes('shiki')) {
        let resolvedPath = sourcePath;
        if (
          importer &&
          (resolvedPath.startsWith('./') || resolvedPath.startsWith('../'))
        ) {
          resolvedPath = path.resolve(path.dirname(importer), resolvedPath);
        }
        return `${virtualModulePrefix}${resolvedPath}${virtualModuleSuffix}`;
      }
      return null;
    },
    async load(id) {
      if (!id.startsWith(virtualModulePrefix)) {
        return null;
      }
      const filePath = id.slice(
        virtualModulePrefix.length,
        -virtualModuleSuffix.length
      );
      this.addWatchFile(filePath);
      try {
        const code = (await readFile(filePath, 'utf-8')).replace(
          /(from\s+['"])([^'"]+)(['"])/g,
          (_, before: string, specifier: string, after: string) =>
            `${before}${publicSpecifier(specifier)}${after}`
        );
        const ext = filePath.split('.').pop();
        const langMap: Record<string, string> = {
          ts: 'typescript',
          svelte: 'svelte',
          sh: 'shellscript',
          bash: 'shellscript',
          json: 'json',
        };
        const lang = ext && langMap[ext];
        if (!lang) {
          throw new Error(`invalid lang detected: "${ext}"`);
        }
        const highlighted = highlight(code, lang);
        const relativePath = path
          .relative(root, filePath)
          .split(path.sep)
          .join('/');
        return `export default ${JSON.stringify({
          path: relativePath,
          content: highlighted,
        })};`;
      } catch (error) {
        this.error(`Failed to highlight file: ${filePath}\n${error}`);
      }
    },
  };
}
