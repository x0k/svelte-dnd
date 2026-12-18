// The DOM platform adapter: one capability function per export, named after
// the platform-capability property it implements (see the capability groups
// in `core/platform.ts`). There is no pre-bundled platform object — compose
// one from the functions your plugins require:
//
//   import * as platform from '@x0k/svelte-dnd/platforms/dom';
//   createDnd({ platform, … });
//
// or cherry-pick the functions for the groups you use. Override
// `resolveTarget` to customize targeting (wrap `platform.resolveTarget` or
// use the generic `resolveTarget` from `@x0k/svelte-dnd`).

import {
  type ActivationGesture,
  type AddClasses,
  type Announcer,
  type AppendChild,
  type AttributeOf,
  type CapturePointer,
  type CloneElement,
  type Closest,
  type Contains,
  type CreateAnnouncer,
  type DescendantsWithAttribute,
  type ElementFromPoint,
  type ElementsFromPoint,
  type FocusElement,
  type GenericResolveTarget,
  type IsAttached,
  type KeyGesture,
  type KeySubscriptionOptions,
  type OnClick,
  type OnContextMenu,
  type OnKeyDown,
  type OnKeyUp,
  type OnPointerCancel,
  type OnPointerDown,
  type OnPointerMove,
  type OnPointerUp,
  type OnScroll,
  type OnTouchMove,
  type OnWheel,
  type Platform,
  type PointerGesture,
  type RectOf,
  type ReleasePointerCapture,
  type RemoveAttribute,
  type RemoveElement,
  type RootElement,
  type ScrollableAncestorsOf,
  type ScrollBy,
  type ScrollingElement,
  type SetAttribute,
  type SetStyles,
  type SetTouchAction,
  type SetUserSelect,
  type TabIndexOf,
  type TextContentOf,
  type TouchActionOf,
  type Unsubscribe,
  type UserSelectOf,
  type ViewportRect,
  type WheelGesture,
  resolveTarget as genericResolveTarget,
} from '../core/index.ts';

/**
 * Measures an element's bounding rect. Implements the core
 * `Platform.rectOf` port.
 */
export const rectOf: RectOf<HTMLElement> = (element) =>
  element.getBoundingClientRect();

/**
 * Whether an element is currently connected to the document.
 * Implements the core `Platform.isAttached` port (a disconnected
 * element's `getBoundingClientRect` is a meaningless zero rect).
 */
export const isAttached: IsAttached<HTMLElement> = (element) =>
  element.isConnected;

function establishesContainingBlock(style: CSSStyleDeclaration): boolean {
  const value = (property: string) => style.getPropertyValue(property);
  const isSet = (property: string) => {
    const v = value(property);
    return v !== '' && v !== 'none';
  };
  const contain = value('contain');
  const willChange = value('will-change');
  const containerType = value('container-type');
  return (
    isSet('transform') ||
    isSet('translate') ||
    isSet('rotate') ||
    isSet('scale') ||
    isSet('perspective') ||
    isSet('filter') ||
    isSet('backdrop-filter') ||
    /\b(?:paint|layout|strict|content)\b/.test(contain) ||
    /\b(?:transform|translate|rotate|scale|perspective|filter|backdrop-filter|contain)\b/.test(
      willChange
    ) ||
    value('content-visibility') === 'auto' ||
    value('content-visibility') === 'hidden' ||
    (containerType !== '' &&
      containerType !== 'normal' &&
      containerType !== 'none')
  );
}

function layoutBoxOf(el: HTMLElement): DOMRect {
  const html = document.documentElement;
  let top = 0;
  let left = 0;
  let hasOffsetParent = false;
  for (let node: HTMLElement | null = el; node;) {
    top += node.offsetTop;
    left += node.offsetLeft;
    const parent: Element | null = node.offsetParent;
    if (!(parent instanceof HTMLElement)) {
      break;
    }
    hasOffsetParent = true;
    if (parent === document.body) {
      if (getComputedStyle(parent).position !== 'static') {
        const body = parent.getBoundingClientRect();
        left += body.left;
        top += body.top;
      } else {
        left += html.offsetLeft;
        top += html.offsetTop;
      }
      break;
    }
    left += parent.clientLeft;
    top += parent.clientTop;
    node = parent;
  }

  // A fixed element with no offset parent is viewport-anchored and
  // unaffected by scrolling. A fixed element inside a transformed
  // containing block does have an offsetParent and scrolls with it.
  if (getComputedStyle(el).position !== 'fixed' || hasOffsetParent) {
    const scroller = document.scrollingElement;
    for (
      let ancestor = el.parentElement;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      if (
        ancestor === scroller ||
        (ancestor !== html && ancestor !== document.body)
      ) {
        left -= ancestor.scrollLeft;
        top -= ancestor.scrollTop;
      }
      // Scrolling outside a fixed ancestor (including the window) does
      // not move its descendants; an inner scroller was handled above.
      if (getComputedStyle(ancestor).position === 'fixed') {
        break;
      }
    }
  }
  return new DOMRect(left, top, el.offsetWidth, el.offsetHeight);
}

/**
 * Viewport rect of an element's layout box, ignoring CSS transforms and
 * clipped by clipping ancestors (`overflow` other than `visible`, from their
 * padding boxes). `getBoundingClientRect` includes in-flight FLIP/transition
 * transforms, where overlapping visual rects and phantom gaps resolve hit
 * tests to the wrong element; the layout slot is what the pointer is
 * logically over.
 *
 * Walks the transform-free `offset*` chain over offset parents (adding
 * parent borders), translates positioned bodies by their own rect, and
 * subtracts scrolling ancestors. Fixed elements ignore ancestor scrolling
 * and overflow unless a containing block (transform, filter, contain,
 * will-change, …) establishes one; absolutely positioned elements are
 * clipped only from their containing block outward. Fully clipped boxes
 * collapse to zero size. Containing-block styles on unpositioned root/body
 * are not modeled, and the viewport itself is not a clipping box.
 */
export function layoutRectOf(el: HTMLElement): DOMRect {
  const rect = layoutBoxOf(el);
  const position = getComputedStyle(el).position;
  const ancestors: HTMLElement[] = [];
  for (
    let ancestor = el.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    ancestors.push(ancestor);
  }

  let clipStart = 0;
  if (position === 'fixed') {
    const containingBlock = ancestors.findIndex((ancestor) =>
      establishesContainingBlock(getComputedStyle(ancestor))
    );
    if (containingBlock === -1) {
      return rect;
    }
    clipStart = containingBlock;
  } else if (position === 'absolute') {
    const containingBlock = ancestors.findIndex((ancestor) => {
      const style = getComputedStyle(ancestor);
      return style.position !== 'static' || establishesContainingBlock(style);
    });
    if (containingBlock === -1) {
      return rect;
    }
    clipStart = containingBlock;
  }

  const html = document.documentElement;
  let left = rect.left;
  let top = rect.top;
  let right = rect.left + rect.width;
  let bottom = rect.top + rect.height;
  for (let i = clipStart; i < ancestors.length; i++) {
    const ancestor = ancestors[i];
    if (ancestor === html || ancestor === document.body) {
      continue;
    }
    const style = getComputedStyle(ancestor);
    const clipsX = style.overflowX !== 'visible';
    const clipsY = style.overflowY !== 'visible';
    if (
      (!clipsX && !clipsY) ||
      style.display === 'inline' ||
      style.display === 'contents'
    ) {
      continue;
    }
    const box = layoutBoxOf(ancestor);
    const clipLeft = box.left + ancestor.clientLeft;
    const clipTop = box.top + ancestor.clientTop;
    if (clipsX) {
      left = Math.max(left, clipLeft);
      right = Math.min(right, clipLeft + ancestor.clientWidth);
    }
    if (clipsY) {
      top = Math.max(top, clipTop);
      bottom = Math.min(bottom, clipTop + ancestor.clientHeight);
    }
  }
  return new DOMRect(
    left,
    top,
    Math.max(0, right - left),
    Math.max(0, bottom - top)
  );
}

function isScrollable(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  return (
    (style.overflowY === 'auto' ||
      style.overflowY === 'scroll' ||
      style.overflowX === 'auto' ||
      style.overflowX === 'scroll') &&
    (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
  );
}

function toPlatformElement(node: Node | null): HTMLElement | null {
  // SVG and other non-HTML nodes map to their nearest HTML ancestor
  // (HTMLElement is this adapter's element type).
  while (node && !(node instanceof HTMLElement)) {
    node = node.parentNode;
  }
  return node;
}

/** The topmost element at a point (autoscroll capability). */
export const elementFromPoint: ElementFromPoint<HTMLElement> = (point) =>
  toPlatformElement(document.elementFromPoint(point.x, point.y));

/**
 * Elements under a point, topmost first, mapped to their HTML elements
 * (wheel hit-testing). SVG descendants map to their nearest HTML
 * ancestor and duplicates are removed.
 */
export const elementsFromPoint: ElementsFromPoint<HTMLElement> = (point) => {
  const result = new Set<HTMLElement>();
  for (const element of document.elementsFromPoint(point.x, point.y)) {
    const html = toPlatformElement(element);
    if (html) {
      result.add(html);
    }
  }
  return Array.from(result);
};

/** Scrollable ancestors of an element, nearest first (autoscroll capability). */
export const scrollableAncestorsOf: ScrollableAncestorsOf<HTMLElement> = (
  element
) => {
  const scrollables: HTMLElement[] = [];
  let node: Element | null = element;
  while (node && node !== document.body) {
    if (node instanceof HTMLElement && isScrollable(node)) {
      scrollables.push(node);
    }
    node = node.parentElement;
  }
  return scrollables;
};

/** Scrolls an element by the given delta (autoscroll capability). */
export const scrollBy: ScrollBy<HTMLElement> = (element, dx, dy) => {
  const left = element.scrollLeft;
  const top = element.scrollTop;
  element.scrollLeft = left + dx;
  element.scrollTop = top + dy;
  return element.scrollLeft !== left || element.scrollTop !== top;
};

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
export const scrollingElement: ScrollingElement<HTMLElement> = () =>
  document.scrollingElement instanceof HTMLElement
    ? document.scrollingElement
    : null;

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

function wrapPointer<El>(event: PointerEvent): PointerGesture<El> {
  return {
    ...wrapActivation(event),
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    pointerType: event.pointerType,
    point: { x: event.clientX, y: event.clientY },
    target: (event.target instanceof Element
      ? event.target
      : null) as El | null,
  };
}

function wrapWheel<El>(event: WheelEvent): WheelGesture<El> {
  return {
    ...wrapActivation(event),
    point: { x: event.clientX, y: event.clientY },
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    deltaMode: event.deltaMode,
    ctrlKey: event.ctrlKey,
    target: (event.target instanceof Element
      ? event.target
      : null) as El | null,
  };
}

function onWindowPointer(
  type: 'pointermove' | 'pointerup' | 'pointercancel',
  handler: (gesture: PointerGesture<HTMLElement>) => void
): Unsubscribe {
  const listener = (event: PointerEvent) => handler(wrapPointer(event));
  window.addEventListener(type, listener);
  return () => window.removeEventListener(type, listener);
}

/** Pointer-down subscription on an element (pointer-sensor capability). */
export const onPointerDown: OnPointerDown<HTMLElement> = (element, handler) => {
  const listener = (event: PointerEvent) => handler(wrapPointer(event));
  element.addEventListener('pointerdown', listener);
  return () => element.removeEventListener('pointerdown', listener);
};

/** Global pointer-move subscription (pointer-sensor capability). */
export const onPointerMove: OnPointerMove<HTMLElement> = (handler) =>
  onWindowPointer('pointermove', handler);

/** Global pointer-up subscription (pointer-sensor capability). */
export const onPointerUp: OnPointerUp<HTMLElement> = (handler) =>
  onWindowPointer('pointerup', handler);

/** Global pointer-cancel subscription (pointer-sensor capability). */
export const onPointerCancel: OnPointerCancel<HTMLElement> = (handler) =>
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

/** Global non-passive touchmove subscription (pointer-sensor capability). */
export const onTouchMove: OnTouchMove = (handler) => {
  const listener = (event: TouchEvent) => handler(wrapActivation(event));
  window.addEventListener('touchmove', listener as EventListener, {
    capture: true,
    passive: false,
  });
  return () =>
    window.removeEventListener('touchmove', listener as EventListener, {
      capture: true,
    });
};

/** Global non-passive wheel subscription (drag-scroll capability). */
export const onWheel: OnWheel<HTMLElement> = (handler) => {
  const listener = (event: WheelEvent) => handler(wrapWheel(event));
  window.addEventListener('wheel', listener, { capture: true, passive: false });
  return () => window.removeEventListener('wheel', listener, { capture: true });
};

function wrapKey(event: KeyboardEvent): KeyGesture<HTMLElement> {
  return {
    key: event.key,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    target: toPlatformElement(event.target as Node | null),
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function onKey(
  type: 'keydown' | 'keyup',
  handler: (gesture: KeyGesture<HTMLElement>) => void,
  options?: KeySubscriptionOptions<HTMLElement>
): Unsubscribe {
  const listener = (event: KeyboardEvent) => handler(wrapKey(event));
  const target: EventTarget = options?.element ?? window;
  target.addEventListener(type, listener as EventListener, options);
  return () =>
    target.removeEventListener(type, listener as EventListener, options);
}

/** Key-down subscription on an element or globally (shared capability). */
export const onKeyDown: OnKeyDown<HTMLElement> = (handler, options) =>
  onKey('keydown', handler, options);

/** Key-up subscription on an element or globally (shared capability). */
export const onKeyUp: OnKeyUp<HTMLElement> = (handler, options) =>
  onKey('keyup', handler, options);

/** Nearest ancestor-or-self matching `selector` (pointer-sensor capability). */
export const closest: Closest<HTMLElement> = (element, selector) =>
  element.closest(selector) as HTMLElement | null;

/** Whether `element` is inside `ancestor` (pointer-sensor capability). */
export const contains: Contains<HTMLElement> = (ancestor, element) =>
  ancestor.contains(element);

function isMissingPointerError(error: unknown): boolean {
  return (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
  );
}

/** Captures the pointer to an element; ignores gestures with no active pointer. */
export const capturePointer: CapturePointer<HTMLElement> = (
  element,
  pointerId
) => {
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
export const releasePointerCapture: ReleasePointerCapture<HTMLElement> = (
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

/** Current `touch-action` style of an element (pointer-sensor capability). */
export const touchActionOf: TouchActionOf<HTMLElement> = (element) =>
  element.style.touchAction;

/** Sets an element's `touch-action` style (pointer-sensor capability). */
export const setTouchAction: SetTouchAction<HTMLElement> = (element, value) => {
  element.style.touchAction = value;
};

/** Current `user-select` style of an element (pointer-sensor capability). */
export const userSelectOf: UserSelectOf<HTMLElement> = (element) =>
  element.style.userSelect;

/** Sets an element's `user-select` style (pointer-sensor capability). */
export const setUserSelect: SetUserSelect<HTMLElement> = (element, value) => {
  element.style.userSelect = value;
};

/** Attribute value of an element, or `null` (element capability). */
export const attributeOf: AttributeOf<HTMLElement> = (element, name) =>
  element.getAttribute(name);

/** Sets an element attribute (element capability). */
export const setAttribute: SetAttribute<HTMLElement> = (
  element,
  name,
  value
) => {
  element.setAttribute(name, value);
};

/** Removes an element attribute (element capability). */
export const removeAttribute: RemoveAttribute<HTMLElement> = (
  element,
  name
) => {
  element.removeAttribute(name);
};

/** Text content of an element, or `null` (element capability). */
export const textContentOf: TextContentOf<HTMLElement> = (element) =>
  element.textContent;

/** Tab index of an element (element capability). */
export const tabIndexOf: TabIndexOf<HTMLElement> = (element) =>
  element.tabIndex;

/** Focuses an element without scrolling (element capability). */
export const focusElement: FocusElement<HTMLElement> = (element) => {
  element.focus({ preventScroll: true });
};

/** Deep-clones an element (ghost capability). */
export const cloneElement: CloneElement<HTMLElement> = (element) =>
  element.cloneNode(true) as HTMLElement;

/** Descendants carrying an attribute (ghost capability). */
export const descendantsWithAttribute: DescendantsWithAttribute<HTMLElement> = (
  element,
  name
) => [...element.querySelectorAll(`[${name}]`)] as HTMLElement[];

/** Adds classes to an element (ghost capability). */
export const addClasses: AddClasses<HTMLElement> = (element, classes) => {
  if (classes.length > 0) {
    element.classList.add(...classes);
  }
};

const IMPORTANT_DECLARATION = /^(.*?)\s*!important\s*$/i;

/**
 * Applies inline styles through CSSOM. Keys are CSS property names
 * (`'pointer-events'`, custom properties such as `'--accent'`). An
 * `!important` suffix on a value is written as the declaration priority.
 */
export const setStyles: SetStyles<HTMLElement> = (element, styles) => {
  for (const [property, raw] of Object.entries(styles)) {
    const important = IMPORTANT_DECLARATION.exec(raw);
    if (important) {
      element.style.setProperty(property, important[1].trim(), 'important');
    } else {
      element.style.setProperty(property, raw);
    }
  }
};

/** Appends a child element (ghost capability). */
export const appendChild: AppendChild<HTMLElement> = (parent, child) => {
  parent.appendChild(child);
};

/** The default root element for clones: `document.body` (ghost capability). */
export const rootElement: RootElement<HTMLElement> = () => document.body;

/** Removes an element from its tree (ghost capability). */
export const removeElement: RemoveElement<HTMLElement> = (element) => {
  element.remove();
};

/**
 * Creates a polite live-region announcer (announcer capability): the
 * visually-hidden region is created lazily on first use and removed
 * on `dispose`. No-ops outside a DOM environment.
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
    dispose() {
      region?.remove();
      region = undefined;
    },
  };
};

/**
 * The default targeting strategy for the DOM platform (priority, then
 * detector score), measured with the context platform's `rectOf`.
 * The generic implementation lives in `core/targeting.ts` (shared with
 * `collisions()`); the cast specializes its element type here, once.
 */
export const resolveTarget = genericResolveTarget as GenericResolveTarget<
  Platform<HTMLElement>
>;
