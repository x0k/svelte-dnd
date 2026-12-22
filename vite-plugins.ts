import { readFile } from 'node:fs/promises';
import * as path from 'node:path';

import diff from '@shikijs/langs/diff';
import json from '@shikijs/langs/json';
import shellscript from '@shikijs/langs/shellscript';
import svelte from '@shikijs/langs/svelte';
import ts from '@shikijs/langs/typescript';
import githubDark from '@shikijs/themes/github-dark';
import githubLight from '@shikijs/themes/github-light';
import { compile_text } from 'mdsvex';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { Plugin } from 'vite';

import { createDocsRefs, isDocFile } from './docs-refs.js';

// Synchronous Shiki highlighter shared by the mdsvex `highlight`
// hook in vite.config.ts.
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
  if (specifier === '#lib/platforms/dom/dom.js') {
    return '@x0k/svelte-dnd/platforms/dom';
  }
  if (specifier.startsWith('#lib/helpers/')) {
    return `@x0k/svelte-dnd/lib/${specifier.slice('#lib/helpers/'.length).replace(/\.js$/, '')}`;
  }
  if (specifier.startsWith('#lib/')) {
    const subpath = specifier
      .slice('#lib/'.length)
      .replace(/(?:\/index)?\.svelte\.js$/, '')
      .replace(/\/index\.js$/, '')
      .replace(/\.js$/, '');
    return `@x0k/svelte-dnd/${subpath}`;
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

const DOCS_TEXT_PREFIX = '\0docs-refs-text:';
const DOCS_TEXT_SUFFIX = '.js';

function splitQuery(id: string): [file: string, query: string] {
  const index = id.indexOf('?');
  return index === -1 ? [id, ''] : [id.slice(0, index), id.slice(index + 1)];
}

// Build/dev-time reference tables for docs pages. Markers like
// `<!-- gen:options PointerSensorOptions -->` are expanded before mdsvex
// compiles a page, and the same expansion feeds the `?text` modules used by
// the llms.txt feeds. Source changes invalidate the cache and HMR the docs.
export function docsRefs(): Plugin {
  let root = process.cwd();
  let routesDir = path.join(root, 'src', 'routes');
  let libDir = path.join(root, 'src', 'lib');
  let refs = createDocsRefs(root);

  const isRelevant = (file: string): boolean => {
    const resolved = path.resolve(file);
    return (
      resolved === path.join(root, 'package.json') ||
      (resolved.startsWith(libDir + path.sep) && resolved.endsWith('.ts')) ||
      (resolved.startsWith(routesDir + path.sep) && isDocFile(resolved))
    );
  };

  const addDependencies = async (ctx: {
    addWatchFile: (id: string) => void;
  }): Promise<void> => {
    for (const dependency of await refs.dependencies()) {
      ctx.addWatchFile(dependency);
    }
  };

  return {
    name: 'vite-plugin-docs-refs',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
      routesDir = path.join(root, 'src', 'routes');
      libDir = path.join(root, 'src', 'lib');
      refs = createDocsRefs(root);
    },
    transform: {
      order: 'pre',
      async handler(code, id) {
        const [file, query] = splitQuery(id);
        if (query || !isDocFile(file) || !code.includes('<!-- gen:')) {
          return null;
        }
        const next = await refs.transform(code);
        if (next === code) {
          return null;
        }
        await addDependencies(this);
        return { code: next, map: null };
      },
    },
    async resolveId(source, importer) {
      const [file, query] = splitQuery(source);
      if (!query || !query.split('&').includes('text')) {
        return null;
      }
      const resolved = await this.resolve(file, importer, { skipSelf: true });
      if (!resolved || resolved.external) {
        return null;
      }
      const resolvedFile = splitQuery(resolved.id)[0];
      if (!isDocFile(resolvedFile)) {
        return null;
      }
      return DOCS_TEXT_PREFIX + resolvedFile + DOCS_TEXT_SUFFIX;
    },
    async load(id) {
      if (!id.startsWith(DOCS_TEXT_PREFIX)) {
        return null;
      }
      const file = id.slice(DOCS_TEXT_PREFIX.length, -DOCS_TEXT_SUFFIX.length);
      this.addWatchFile(file);
      await addDependencies(this);
      const raw = await readFile(file, 'utf8');
      const markdown = await refs.transform(raw);
      const text = await compile_text(markdown, { heading_ids: true });
      return { code: `export default ${JSON.stringify(text)};`, map: null };
    },
    watchChange(id) {
      if (isRelevant(id)) {
        refs.invalidate();
      }
    },
    hotUpdate(options) {
      if (!isRelevant(options.file)) {
        return;
      }
      refs.invalidate();
      const graph = this.environment.moduleGraph;
      const affected = new Set(options.modules);
      const changed = path.resolve(options.file);
      if (changed.startsWith(routesDir + path.sep) && isDocFile(changed)) {
        const textModule = graph.getModuleById(
          DOCS_TEXT_PREFIX + changed + DOCS_TEXT_SUFFIX
        );
        if (textModule) {
          affected.add(textModule);
        }
        return [...affected];
      }
      for (const mod of graph.idToModuleMap.values()) {
        const id = mod.id;
        if (!id) {
          continue;
        }
        if (id.startsWith(DOCS_TEXT_PREFIX)) {
          affected.add(mod);
          continue;
        }
        if (
          mod.file &&
          mod.file.startsWith(routesDir + path.sep) &&
          isDocFile(mod.file)
        ) {
          affected.add(mod);
        }
      }
      return [...affected];
    },
  };
}
