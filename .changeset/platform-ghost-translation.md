---
'@x0k/svelte-dnd': minor
---

**Breaking:** make the library and every plugin platform-agnostic. Plugins no
longer touch host globals or DOM-specific style APIs; they call capabilities
on the platform object instead. Custom platforms can supply their own frame
loop, clock, selection locking, focus order and layout offsets.

- `ghost()` positions clones through a new `translateElement(element, x, y)`
  capability instead of writing CSS `translate` styles itself.
  `TranslateElement` is part of `PlatformCapabilities`, and the DOM platform
  exports `translateElement` implemented with the CSS `translate` property so
  consumer CSS transforms (such as `rotate`) compose around `transform-origin`
  without rotating the translation. Custom platforms implement
  `translateElement` in their own layout model; the canvas demo now provides
  it as well.
- `prepareGhostClone` is now a required `PlatformCapabilities` operation
  (`GhostClonePreparer<El>`), and `ghost()` takes no options. The DOM
  implementation moved out of `plugins/ghost` to
  `@x0k/svelte-dnd/platforms/dom/ghost`; compose it into the platform with
  `platform: { ...platform, prepareGhostClone }` (or
  `createGhostClonePreparer({ classes, zIndex })`). The ghost plugin no
  longer depends on DOM attributes, classes or styles.
- The optional DOM platform helpers moved under
  `@x0k/svelte-dnd/platforms/dom/*`: import them directly from
  `platforms/dom/ghost`, `platforms/dom/layout`, and `platforms/dom/touch`
  instead of `platforms/dom-layout` and `platforms/dom-touch` (and
  `prepareGhostClone` from `plugins/ghost`). The core DOM adapter remains at
  `@x0k/svelte-dnd/platforms/dom` and does not re-export the optional
  helpers. `PrepareGhostCloneOptions` now lives in `platforms/dom/ghost`,
  its `class` option was renamed to `classes`, and `prepareGhostClone(options)`
  became the `createGhostClonePreparer(options)` factory alongside the
  zero-configuration `prepareGhostClone` capability. `GhostPluginOptions`,
  `GhostCloneContext`, and `GhostClonePlatform` were removed.
- `userSelectOf`/`setUserSelect` were replaced by a single
  `lockSelection(element) => Unsubscribe` capability. The DOM adapter
  captures the previous inline `user-select`, locks selection, and restores
  it on release only when it is still `'none'`.
- `setStyles` was removed from `PlatformCapabilities`; DOM-specific clone
  styling lives in `platforms/dom/ghost` and uses DOM APIs directly.
- Added `labelOf`, `tabIndexOf`, `setTabIndex`, `requestFrame`, `now` and
  `scheduleTimeout` capabilities. Keyboard focus/announcements and every
  frame/timer/clock call in the pointer sensor, autoscroll, drag scroll and
  layout-change plugins now go through the platform instead of
  `requestAnimationFrame`, `performance.now` or `setTimeout`. Deferred
  notification microtasks still use `queueMicrotask`.
- `ghost()` has no options and no longer requires `setStyles`, attribute
  traversal/write, or class capabilities: it calls `prepareGhostClone` together
  with the clone, root, tree and translation capabilities.
- Remove the now-unused `descendantsWithAttribute` and `addClasses`
  capabilities, along with their DOM exports (`descendantsWithAttribute`,
  `addClasses`) and renderer builder (`rendererClasses`).
