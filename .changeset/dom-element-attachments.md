---
'@x0k/svelte-dnd': minor
---

**Breaking (types):** the DOM platform adapter now uses `Element` as its platform element type instead of `HTMLElement`, so `drag`, `drop`, and `dragHandle` attachments can be used with SVG elements as well as HTML elements, and DOM capabilities accept any `Element`. Update `HTMLElement` annotations used with the DOM platform to `Element`, narrowing to `HTMLElement` where HTML-specific APIs are needed. `layoutRectOf` falls back to `getBoundingClientRect()` for SVG and other elements without a CSS layout-box chain.
