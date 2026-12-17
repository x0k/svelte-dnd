// The DOM platform adapter: individual capability functions for
// browser elements, named after the platform-capability properties
// they implement. There is no pre-bundled platform object — compose
// one from the functions your plugins/extensions require, e.g.
//
//   import * as platform from '@x0k/svelte-dnd/platforms/dom';
//   createDnd({ platform, … });
//
// or cherry-pick: `platform: { rectOf, isAttached, resolveTarget, layoutRectOf }`
// for sortable, plus the functions for the groups your plugins require
// (autoscroll: the scroll functions; pointer-sensor: the pointer/key/click
// subscriptions, `closest`/`contains`, pointer capture and touch-action
// functions; keyboard-sensor: key subscriptions, attribute/text/tabindex/
// focus functions and `createAnnouncer`; ghost: the clone/feedback ones).
// Every export is named after the platform capability key it implements
// (see the capability groups in `model.ts`).
// To customize targeting, override `resolveTarget` on the platform
// object (wrap `platform.resolveTarget`, or use the generic
// `resolveTarget` from `@x0k/svelte-dnd/targeting`).
// The engine core has no built-in platform (see `Platform`); the DOM
// sensors/feedback plugins live in the `plugins/*` subpaths, as before.

import type {
  ActivationGesture,
  AddClasses,
  Announcer,
  AppendChild,
  AttributeOf,
  CapturePointer,
  CloneElement,
  Closest,
  Contains,
  CreateAnnouncer,
  DescendantsWithAttribute,
  ElementFromPoint,
  FocusElement,
  IsAttached,
  KeyGesture,
  OnClick,
  OnContextMenu,
  OnKeyDown,
  OnKeyUp,
  OnPointerCancel,
  OnPointerDown,
  OnPointerMove,
  OnPointerUp,
  Platform,
  PointerGesture,
  RectOf,
  ReleasePointerCapture,
  RemoveAttribute,
  RemoveElement,
  RootElement,
  ScrollableAncestorsOf,
  ScrollBy,
  ScrollingElement,
  SetAttribute,
  SetStyles,
  SetTouchAction,
  TabIndexOf,
  TextContentOf,
  TouchActionOf,
  Unsubscribe,
  ViewportRect,
} from '../model.ts';
import {
  resolveTarget as genericResolveTarget,
  type GenericResolveTarget,
} from '../targeting.ts';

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

/**
 * Viewport rect of an element's layout box, ignoring CSS transforms.
 * `getBoundingClientRect` includes in-flight FLIP/transition transforms:
 * mid-animation the visual rects overlap neighbours and leave phantom
 * gaps, so hit tests and midpoint checks against them resolve to the
 * wrong element (or none). The layout slot is what a pointer is
 * logically over — and what the final layout will be.
 *
 * Layout geometry is derived from the transform-free `offset*` chain
 * (adding offset-parent borders, with the special body/root positioning
 * rules) and then subtracting scroll offsets of scrolling ancestors:
 * nested scrollers, sticky elements, the document scroller and elements
 * fixed to the viewport (which ignore ancestor scrolling) are handled.
 *
 * This is the DOM implementation of the sortable preset's
 * `layoutRectOf` dependency (see `LayoutPlatform` in sortable).
 */
export function layoutRectOf(el: HTMLElement): DOMRect {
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
      // `offset*` relative to the body is already expressed in the
      // body's coordinate box: for a static body it is relative to the
      // initial containing block (excluding html margin), while for a
      // positioned body it is relative to the body's border box.
      const bodyStyle = getComputedStyle(parent);
      if (bodyStyle.position === 'static') {
        left += html.offsetLeft;
        top += html.offsetTop;
      } else if (bodyStyle.position !== 'fixed') {
        const htmlStyle = getComputedStyle(html);
        left +=
          html.offsetLeft +
          html.clientLeft +
          cssPixels(htmlStyle.paddingLeft) +
          cssPixels(bodyStyle.marginLeft);
        top +=
          html.offsetTop +
          html.clientTop +
          cssPixels(htmlStyle.paddingTop) +
          cssPixels(bodyStyle.marginTop);
      }
    } else if (parent !== html) {
      // Ordinary offset parents position relative to their padding edge;
      // add the border to reach their border box.
      left += parent.clientLeft;
      top += parent.clientTop;
    }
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

function cssPixels(value: string): number {
  const pixels = Number.parseFloat(value);
  return Number.isFinite(pixels) ? pixels : 0;
}

/** `layoutRectOf` under its original short name (kept for cherry-pickers). */
export const layoutRect = layoutRectOf;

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

/** The topmost element at a point (autoscroll capability). */
export const elementFromPoint: ElementFromPoint<HTMLElement> = (point) => {
  const element = document.elementFromPoint(point.x, point.y);
  if (!element) {
    return null;
  }
  if (element instanceof HTMLElement) {
    return element;
  }
  // SVG and other non-HTML nodes still belong to an HTML subtree for
  // platform purposes (HTMLElement is this adapter's element type).
  let parent: Node | null = element.parentNode;
  while (parent) {
    if (parent instanceof HTMLElement) {
      return parent;
    }
    parent = parent.parentNode;
  }
  return null;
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
// `ActivationGesture` in `model.ts`); `nativeEvent` carries the
// original event through to `moveDrag`/`stopDrag` subscribers.

function wrapPointer<El>(event: PointerEvent): PointerGesture<El> {
  return {
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    point: { x: event.clientX, y: event.clientY },
    target: (event.target instanceof Element
      ? event.target
      : null) as El | null,
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function wrapKey(event: KeyboardEvent): KeyGesture {
  return {
    key: event.key,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function wrapActivation(event: Event): ActivationGesture {
  return {
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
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

function onKey(
  type: 'keydown' | 'keyup',
  targetOrHandler: HTMLElement | ((gesture: KeyGesture) => void),
  handlerOrOptions?: ((gesture: KeyGesture) => void) | { capture?: boolean }
): Unsubscribe {
  const onElement = typeof targetOrHandler !== 'function';
  const handler = (onElement ? handlerOrOptions : targetOrHandler) as (
    gesture: KeyGesture
  ) => void;
  const options = onElement
    ? undefined
    : (handlerOrOptions as { capture?: boolean } | undefined);
  const listener = (event: KeyboardEvent) => handler(wrapKey(event));
  const target = onElement ? targetOrHandler : window;
  target.addEventListener(type, listener as EventListener, options);
  return () =>
    target.removeEventListener(type, listener as EventListener, options);
}

/** Key-down subscription on an element or globally (shared capability). */
export const onKeyDown: OnKeyDown<HTMLElement> = (
  targetOrHandler,
  handlerOrOptions
) => onKey('keydown', targetOrHandler, handlerOrOptions);

/** Key-up subscription on an element or globally (shared capability). */
export const onKeyUp: OnKeyUp<HTMLElement> = (
  targetOrHandler,
  handlerOrOptions
) => onKey('keyup', targetOrHandler, handlerOrOptions);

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
 * The generic implementation lives in `targeting.ts` (shared with
 * `collisions()`); the cast specializes its element type here, once.
 */
export const resolveTarget = genericResolveTarget as GenericResolveTarget<
  Platform<HTMLElement>
>;
