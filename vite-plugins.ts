import ts from '@shikijs/langs/typescript';
import svelte from '@shikijs/langs/svelte';
import githubDark from '@shikijs/themes/github-dark';
import githubLight from '@shikijs/themes/github-light';
import shellscript from '@shikijs/langs/shellscript';
import diff from '@shikijs/langs/diff';
import json from '@shikijs/langs/json';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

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
