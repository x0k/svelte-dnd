// The DOM platform adapter: one operation per export, named after the
// platform operation type it implements (see `core/platform.ts`). There is
// no pre-bundled platform object — compose one from the operations your
// plugins require:
//
//   import * as platform from '@x0k/svelte-dnd/platforms/dom/core';
//   createDnd({ platform, … });
//
// or cherry-pick the operations you use. Targeting is a context option
// (`createDnd({ resolveTarget })`), not part of the platform.

import {
  type ActivationGesture,
  type Announcer,
  type AppendChild,
  type AttributeOf,
  type CapturePointer,
  type CloneElement,
  type Contains,
  type CreateAnnouncer,
  type ElementFromPoint,
  type ElementsFromPoint,
  type FocusElement,
  type IsAttached,
  type IsInteractive,
  type KeyGesture,
  type KeySubscriptionOptions,
  type LabelOf,
  type LockSelection,
  type Now,
  type OnClick,
  type OnContextMenu,
  type OnKeyDown,
  type OnKeyUp,
  type OnLayoutChange,
  type OnPointerCancel,
  type OnPointerDown,
  type OnPointerMove,
  type OnPointerUp,
  type OnScroll,
  type OnTouchMove,
  type OnWheel,
  type PointerGesture,
  type RectOf,
  type ReleasePointerCapture,
  type RemoveAttribute,
  type RemoveElement,
  type RequestFrame,
  type RootElement,
  type ScheduleTimeout,
  type ScrollableAncestorsOf,
  type ScrollBy,
  type ScrollingElement,
  type ScrollOffsetOf,
  type SetAttribute,
  type SetTabIndex,
  type TabIndexOf,
  type TextContentOf,
  type TranslateElement,
  type Unsubscribe,
  type ViewportRect,
  type WheelGesture,
} from '../../core/index.js';

/**
 * Measures an element's bounding rect. Implements the core
 * `Platform.rectOf` port.
 */
export const rectOf: RectOf<Element> = (element) =>
  element.getBoundingClientRect();

/**
 * Whether an element is currently connected to the document.
 * Implements the core `Platform.isAttached` port (a disconnected
 * element's `getBoundingClientRect` is a meaningless zero rect).
 */
export const isAttached: IsAttached<Element> = (element) => element.isConnected;

function isScrollable(el: Element): boolean {
  const style = getComputedStyle(el);
  return (
    (style.overflowY === 'auto' ||
      style.overflowY === 'scroll' ||
      style.overflowX === 'auto' ||
      style.overflowX === 'scroll') &&
    (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
  );
}

function toPlatformElement(node: Node | null): Element | null {
  // Map text and other non-element nodes to their nearest element ancestor.
  while (node && node.nodeType !== Node.ELEMENT_NODE) {
    node = node.parentNode;
  }
  return node as Element | null;
}

/** The topmost element at a point (autoscroll capability). */
export const elementFromPoint: ElementFromPoint<Element> = (point) =>
  toPlatformElement(document.elementFromPoint(point.x, point.y));

/**
 * Elements under a point, topmost first, mapped to platform elements
 * (wheel hit-testing). Duplicates are removed.
 */
export const elementsFromPoint: ElementsFromPoint<Element> = (point) => {
  const result = new Set<Element>();
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    const platformElement = toPlatformElement(element);
    if (platformElement) {
      result.add(platformElement);
    }
  }
  return Array.from(result);
};

/** Scrollable ancestors of an element, nearest first (autoscroll capability). */
export const scrollableAncestorsOf: ScrollableAncestorsOf<Element> = (
  element
) => {
  const scrollables: Element[] = [];
  let node: Element | null = element;
  while (node && node !== document.body) {
    if (isScrollable(node)) {
      scrollables.push(node);
    }
    node = node.parentElement;
  }
  return scrollables;
};

/** Scrolls an element by the given delta (autoscroll capability). */
export const scrollBy: ScrollBy<Element> = (element, dx, dy) => {
  const left = element.scrollLeft;
  const top = element.scrollTop;
  element.scrollLeft = left + dx;
  element.scrollTop = top + dy;
  return element.scrollLeft !== left || element.scrollTop !== top;
};

/** Current scroll offset of an element (wheel forwarding operation). */
export const scrollOffsetOf: ScrollOffsetOf<Element> = (element) => ({
  x: element.scrollLeft,
  y: element.scrollTop,
});

/** The viewport rect (autoscroll fallback bounds). */
export const viewportRect: ViewportRect = () => ({
  left: 0,
  top: 0,
  width: window.innerWidth,
  height: window.innerHeight,
  right: window.innerWidth,
  bottom: window.innerHeight,
});

/** The document scrolling element (autoscroll fallback scroller), or `null`. */
export const scrollingElement: ScrollingElement<Element> = () =>
  document.scrollingElement;

// ── Gesture wrappers ──
//
// Native events are wrapped into the normalized gesture shapes the
// sensors consume (see `PointerGesture`/`KeyGesture`/
// `ActivationGesture` in `core/platform.ts`); `nativeEvent` carries the
// original event through to `moveDrag`/`stopDrag` subscribers.

function wrapActivation(event: Event): ActivationGesture {
  return {
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function wrapPointer(event: PointerEvent): PointerGesture<Element> {
  return {
    ...wrapActivation(event),
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    pointerType: event.pointerType,
    point: { x: event.clientX, y: event.clientY },
    target:
      event.target instanceof Node ? toPlatformElement(event.target) : null,
  };
}

function wrapWheel(event: WheelEvent): WheelGesture<Element> {
  return {
    ...wrapActivation(event),
    point: { x: event.clientX, y: event.clientY },
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    deltaMode: event.deltaMode,
    ctrlKey: event.ctrlKey,
    target:
      event.target instanceof Node ? toPlatformElement(event.target) : null,
  };
}

function onWindowPointer(
  type: 'pointermove' | 'pointerup' | 'pointercancel',
  handler: (gesture: PointerGesture<Element>) => void
): Unsubscribe {
  const listener = (event: PointerEvent) => handler(wrapPointer(event));
  window.addEventListener(type, listener);
  return () => window.removeEventListener(type, listener);
}

/** Pointer-down subscription on an element (pointer-sensor capability). */
export const onPointerDown: OnPointerDown<Element> = (element, handler) => {
  const listener: EventListener = (event) =>
    handler(wrapPointer(event as PointerEvent));
  element.addEventListener('pointerdown', listener);
  return () => element.removeEventListener('pointerdown', listener);
};

/** Global pointer-move subscription (pointer-sensor capability). */
export const onPointerMove: OnPointerMove<Element> = (handler) =>
  onWindowPointer('pointermove', handler);

/** Global pointer-up subscription (pointer-sensor capability). */
export const onPointerUp: OnPointerUp<Element> = (handler) =>
  onWindowPointer('pointerup', handler);

/** Global pointer-cancel subscription (pointer-sensor capability). */
export const onPointerCancel: OnPointerCancel<Element> = (handler) =>
  onWindowPointer('pointercancel', handler);

/** Global contextmenu subscription (pointer-sensor capability). */
export const onContextMenu: OnContextMenu = (handler) => {
  const listener = (event: MouseEvent) => handler(wrapActivation(event));
  window.addEventListener('contextmenu', listener);
  return () => window.removeEventListener('contextmenu', listener);
};

/** Global click subscription, capture phase on request (pointer-sensor capability). */
export const onClick: OnClick = (handler, options) => {
  const listener = (event: MouseEvent) => handler(wrapActivation(event));
  window.addEventListener('click', listener, options);
  return () => window.removeEventListener('click', listener, options);
};

/** Global scroll subscription in the capture phase (drag-scroll capability). */
export const onScroll: OnScroll = (handler) => {
  const listener = (event: Event) => handler(wrapActivation(event));
  window.addEventListener('scroll', listener, { capture: true, passive: true });
  return () =>
    window.removeEventListener('scroll', listener, { capture: true });
};

/**
 * Global layout-change subscription (layout-change capability): reports
 * viewport/element resize notifications and DOM mutations under the root.
 */
export const onLayoutChange: OnLayoutChange = (handler) => {
  const notify = (kind: 'resize' | 'mutation', nativeEvent: unknown): void =>
    handler({ kind, nativeEvent });

  const mutationObserver = new MutationObserver((records) =>
    notify('mutation', records)
  );
  mutationObserver.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => notify('resize', entries));
    resizeObserver.observe(document.documentElement);
    if (document.body) {
      resizeObserver.observe(document.body);
    }
  }
  const onResize = (event: Event) => notify('resize', event);
  window.addEventListener('resize', onResize);

  return () => {
    mutationObserver.disconnect();
    resizeObserver?.disconnect();
    window.removeEventListener('resize', onResize);
  };
};

/** Global non-passive touchmove subscription (pointer-sensor capability). */
export const onTouchMove: OnTouchMove = (handler) => {
  const listener = (event: TouchEvent) => handler(wrapActivation(event));
  window.addEventListener('touchmove', listener, {
    capture: true,
    passive: false,
  });
  return () =>
    window.removeEventListener('touchmove', listener, {
      capture: true,
    });
};

/** Global non-passive wheel subscription (drag-scroll capability). */
export const onWheel: OnWheel<Element> = (handler) => {
  const listener = (event: WheelEvent) => handler(wrapWheel(event));
  window.addEventListener('wheel', listener, { capture: true, passive: false });
  return () => window.removeEventListener('wheel', listener, { capture: true });
};

function wrapKey(event: KeyboardEvent): KeyGesture<Element> {
  return {
    key: event.key,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    target:
      event.target instanceof Node ? toPlatformElement(event.target) : null,
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function onKey(
  type: 'keydown' | 'keyup',
  handler: (gesture: KeyGesture<Element>) => void,
  options?: KeySubscriptionOptions<Element>
): Unsubscribe {
  const listener: EventListener = (event) => {
    if (event instanceof KeyboardEvent) {
      handler(wrapKey(event));
    }
  };
  const target: EventTarget = options?.element ?? window;
  target.addEventListener(type, listener, options);
  return () => target.removeEventListener(type, listener, options);
}

/** Key-down subscription on an element or globally (shared capability). */
export const onKeyDown: OnKeyDown<Element> = (handler, options) =>
  onKey('keydown', handler, options);

/** Key-up subscription on an element or globally (shared capability). */
export const onKeyUp: OnKeyUp<Element> = (handler, options) =>
  onKey('keyup', handler, options);

/** Whether `element` is inside `ancestor` (shared sensor capability). */
export const contains: Contains<Element> = (ancestor, element) =>
  ancestor.contains(element);

const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'a[href]',
  'label',
  '[contenteditable]:not([contenteditable="false"])',
].join(',');

/**
 * Whether `target` is inside a nested interactive control of `boundary`
 * (sensor capability). The selector vocabulary is DOM-specific and stays in
 * the DOM adapter; other platforms define their own interactive semantics.
 */
export const isInteractive: IsInteractive<Element> = (target, boundary) => {
  const match = target.closest(INTERACTIVE_SELECTOR);
  if (match === null || match === boundary) {
    return false;
  }
  return boundary.contains(match);
};

function isMissingPointerError(error: unknown): boolean {
  return (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
  );
}

/** Captures the pointer to an element; ignores gestures with no active pointer. */
export const capturePointer: CapturePointer<Element> = (element, pointerId) => {
  try {
    element.setPointerCapture(pointerId);
  } catch (error) {
    // Synthetic events and pointers that already ended have no active
    // pointer to capture; real failures (e.g. from unusual subclasses)
    // still propagate.
    if (!isMissingPointerError(error)) {
      throw error;
    }
  }
};

/** Releases pointer capture if this element still holds it (best effort). */
export const releasePointerCapture: ReleasePointerCapture<Element> = (
  element,
  pointerId
) => {
  if (!element.hasPointerCapture(pointerId)) {
    return;
  }
  try {
    element.releasePointerCapture(pointerId);
  } catch (error) {
    if (!isMissingPointerError(error)) {
      throw error;
    }
  }
};

/**
 * Locks text selection on an element by setting `user-select: none` and
 * returns an idempotent release function. The previous inline value is
 * restored on release only if the consumer has not changed it meanwhile.
 */
function inlineStyleOf(element: Element): CSSStyleDeclaration | undefined {
  const style = (element as { style?: CSSStyleDeclaration }).style;
  return style && typeof style.setProperty === 'function' ? style : undefined;
}

export const lockSelection: LockSelection<Element> = (element) => {
  const style = inlineStyleOf(element);
  if (!style) {
    return () => {};
  }
  const previous = style.userSelect;
  style.userSelect = 'none';
  let active = true;
  return () => {
    if (!active) {
      return;
    }
    active = false;
    if (style.userSelect === 'none') {
      style.userSelect = previous;
    }
  };
};

/** Attribute value of an element, or `null` (element capability). */
export const attributeOf: AttributeOf<Element> = (element, name) =>
  element.getAttribute(name);

/** Sets an element attribute (element capability). */
export const setAttribute: SetAttribute<Element> = (element, name, value) => {
  element.setAttribute(name, value);
};

/** Removes an element attribute (element capability). */
export const removeAttribute: RemoveAttribute<Element> = (element, name) => {
  element.removeAttribute(name);
};

/** Text content of an element, or `null` (element capability). */
export const textContentOf: TextContentOf<Element> = (element) =>
  element.textContent;

/** Focuses an element without scrolling (element capability). */
export const focusElement: FocusElement<Element> = (element) => {
  const focus = (element as { focus?: (options?: FocusOptions) => void }).focus;
  focus?.call(element, { preventScroll: true });
};

/** Explicit label of an element: its `aria-label`, or `null`. */
export const labelOf: LabelOf<Element> = (element) =>
  element.getAttribute('aria-label');

function parseTabIndex(raw: string | null): number | null {
  if (raw === null || !/^\s*[+-]?\d+\s*$/.test(raw)) {
    return null;
  }
  return Number(raw);
}

/** Current `tabindex` of an element as an integer, or `null` when unset/invalid. */
export const tabIndexOf: TabIndexOf<Element> = (element) =>
  parseTabIndex(element.getAttribute('tabindex'));

/** Sets or removes an element's `tabindex` as an integer attribute. */
export const setTabIndex: SetTabIndex<Element> = (element, value) => {
  if (value === null) {
    element.removeAttribute('tabindex');
  } else {
    element.setAttribute('tabindex', String(value));
  }
};

/** Schedules a callback for the next animation frame; returns a cancel function. */
export const requestFrame: RequestFrame = (callback) => {
  const id = requestAnimationFrame(callback);
  return () => cancelAnimationFrame(id);
};

/** Monotonic clock in milliseconds. */
export const now: Now = () => performance.now();

/** Schedules a callback after `delay` ms; returns a cancel function. */
export const scheduleTimeout: ScheduleTimeout = (callback, delay) => {
  const id = setTimeout(callback, delay);
  return () => clearTimeout(id);
};

/** Deep-clones an element (ghost capability). */
export const cloneElement: CloneElement<Element> = (element) => {
  const clone = element.cloneNode(true);
  // Avoid `instanceof Element`: elements created in another realm (for
  // example an iframe) are still valid elements but fail the check.
  if (clone.nodeType !== Node.ELEMENT_NODE) {
    throw new Error('@x0k/svelte-dnd: cloned node is not an Element');
  }
  return clone as Element;
};

/**
 * Translates an element from its measured layout position with the CSS
 * `translate` property. Keeping `transform` free lets consumer CSS transforms
 * (such as `rotate`) compose without rotating the translation itself.
 */
export const translateElement: TranslateElement<Element> = (element, x, y) => {
  inlineStyleOf(element)?.setProperty('translate', `${x}px ${y}px`);
};

/** Appends a child element (ghost capability). */
export const appendChild: AppendChild<Element> = (parent, child) => {
  parent.appendChild(child);
};

/** The default root element for clones: `document.body` (ghost capability). */
export const rootElement: RootElement<Element> = () => document.body;

/** Removes an element from its tree (ghost capability). */
export const removeElement: RemoveElement<Element> = (element) => {
  element.remove();
};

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
