import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { Plugin } from 'vite';

import ts from '@shikijs/langs/typescript';
import svelte from '@shikijs/langs/svelte';
import githubDark from '@shikijs/themes/github-dark';
import githubLight from '@shikijs/themes/github-light';
import shellscript from '@shikijs/langs/shellscript';
import diff from '@shikijs/langs/diff';
import json from '@shikijs/langs/json';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { marked } from 'marked';
import markedAlert from 'marked-alert';

// Dev-time (build-time) syntax highlighting, adapted from
// svelte-tiler's src/vite-plugins.ts: `?shiki` imports resolve to the
// highlighted HTML of the target file, `?marked` imports resolve to
// the HTML rendering of a Markdown file (code fences highlighted).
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

marked.use(markedAlert()).use({
  renderer: {
    code({ text, lang }) {
      return highlight(text, lang ?? 'text');
    },
  },
});

export function shikiImport(): Plugin {
  const virtualModulePrefix = '\0shiki:';
  return {
    name: 'vite-plugin-shiki-import',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith(virtualModulePrefix)) {
        return source;
      }
      if (source.endsWith('?shiki')) {
        const [sourcePath] = source.split('?');
        if (
          importer &&
          (sourcePath.startsWith('./') || sourcePath.startsWith('../'))
        ) {
          source = path.resolve(path.dirname(importer), sourcePath);
        }
        return `${virtualModulePrefix}${source}.shiki.js`;
      }
      return null;
    },
    async load(id) {
      if (!id.startsWith(virtualModulePrefix)) {
        return null;
      }
      const filePath = id.slice(virtualModulePrefix.length, -9);
      try {
        // Snippets live in src/routes/snippets and import via the
        // internal #lib alias; rewrite to the public package name
        // for display (same transform as svelte-tiler's examples).
        const code = (await readFile(filePath, 'utf-8'))
          .replaceAll('#lib', '@x0k/svelte-dnd')
          .replaceAll('/index.js', '')
          .replaceAll('.js', '');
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
        return `export default ${JSON.stringify(highlighted)};`;
      } catch (error) {
        this.error(`Failed to highlight file: ${filePath}\n${error}`);
      }
    },
  };
}

export function markedImport(): Plugin {
  return {
    name: 'vite-plugin-marked-import',
    enforce: 'pre',
    async load(id) {
      if (!id.endsWith('?marked')) {
        return null;
      }
      const filePath = id.split('?')[0];
      try {
        const content = await readFile(filePath, 'utf-8');
        const parsed = await marked.parse(content);
        return `export default ${JSON.stringify(parsed)};`;
      } catch (error) {
        this.error(`Failed to highlight file: ${filePath}\n${error}`);
      }
    },
  };
}
