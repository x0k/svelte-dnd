// DOM-specific keyboard announcement screen-reader output.
//
//   import {
//     keyboardAnnouncements,
//     keyboardSensor,
//   } from '@x0k/svelte-dnd/plugins/keyboard-sensor';
//   import { createAnnouncer } from '@x0k/svelte-dnd/platforms/dom/announcer';
//
//   keyboardSensor({
//     navigation: pointerNavigation(),
//     announce: keyboardAnnouncements({ createAnnouncer }),
//   });
//
// The keyboard announcement strategy is platform-agnostic; this helper
// implements the `CreateAnnouncer` contract with a DOM polite live region.

import type { Announcer, CreateAnnouncer } from '../../core/index.js';

/**
 * Creates a polite live-region announcer: the visually-hidden region is
 * created lazily on first use and removed on `Symbol.dispose`. No-ops
 * outside a DOM environment.
 */
export const createAnnouncer: CreateAnnouncer = (): Announcer => {
  let region: HTMLElement | undefined;
  return {
    announce(message) {
      if (typeof document === 'undefined') {
        return;
      }
      region ??= (() => {
        const el = document.createElement('div');
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'true');
        el.style.cssText =
          'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
        document.body.append(el);
        return el;
      })();
      region.textContent = message;
    },
    [Symbol.dispose]() {
      region?.remove();
      region = undefined;
    },
  };
};
