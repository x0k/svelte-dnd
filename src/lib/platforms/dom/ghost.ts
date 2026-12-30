// DOM-specific ghost clone preparation for the ghost plugin.
//
//   import * as platform from '@x0k/svelte-dnd/platforms/dom/core';
//   import { ghost } from '@x0k/svelte-dnd/plugins/ghost';
//   import { prepareGhostClone } from '@x0k/svelte-dnd/platforms/dom/ghost';
//
//   createDnd({
//     platform: { ...platform, prepareGhostClone: prepareGhostClone },
//     resolveTarget,
//     plugins: [ghost()],
//   });
//
// The ghost plugin is platform-agnostic; this helper implements its
// `prepareGhostClone` capability with DOM APIs and CSS.

import type { GhostClonePreparer } from '../../core/index.js';
import type { Shape } from '../../helpers/collision.js';

/** Options for {@linkcode createGhostClonePreparer}. */
export interface PrepareGhostCloneOptions {
  /** Extra classes added to every clone. */
  classes?: string[];
  /** Inline `z-index` applied to every clone. @default 9999 */
  zIndex?: number;
}

function inlineStyleOf(element: Element): CSSStyleDeclaration {
  if (!('style' in element)) {
    throw new Error(
      '@x0k/svelte-dnd: ghost clone element does not support inline styles'
    );
  }
  return (element as { style: CSSStyleDeclaration }).style;
}

function prepareGhostCloneWith(
  element: Element,
  shape: Shape,
  options: PrepareGhostCloneOptions
): ReturnType<GhostClonePreparer<Element>> {
  // Strip ids from the whole subtree so the clone cannot shadow the
  // still-mounted source in label references or `#id` selectors.
  element.removeAttribute('id');
  for (const descendant of element.querySelectorAll('[id]')) {
    descendant.removeAttribute('id');
  }
  element.setAttribute('aria-hidden', 'true');
  const style = inlineStyleOf(element);
  style.setProperty('position', 'fixed');
  style.setProperty('left', '0');
  style.setProperty('top', '0');
  style.setProperty('margin', '0');
  // Explicit px size means the measured border-box rect regardless of
  // the host app's box-sizing defaults.
  style.setProperty('box-sizing', 'border-box');
  style.setProperty('width', `${shape.width}px`);
  style.setProperty('height', `${shape.height}px`);
  style.setProperty('transform', 'none');
  // CSS transitions on the source (for example `transition: all`)
  // would otherwise animate the ghost's transform and make it lag.
  style.setProperty('transition', 'none');
  style.setProperty('pointer-events', 'none');
  style.setProperty('z-index', String(options.zIndex ?? 9999));
  const classes = options.classes ?? [];
  if (classes.length > 0) {
    element.classList.add(...classes);
  }
  return element.getBoundingClientRect();
}

/**
 * Built-in DOM ghost clone preparation. Strips duplicated ids, marks the
 * clone `aria-hidden`, applies fixed-position sizing and styles, and returns
 * the clone's measured origin.
 */
export const prepareGhostClone: GhostClonePreparer<Element> = (
  element,
  shape
) => prepareGhostCloneWith(element, shape, {});

/**
 * Creates DOM ghost clone preparation with extra classes and/or `z-index`.
 * Options are read for each spawned clone, so reactive values stay live.
 */
export function createGhostClonePreparer(
  options: PrepareGhostCloneOptions = {}
): GhostClonePreparer<Element> {
  return (element, shape) => prepareGhostCloneWith(element, shape, options);
}
