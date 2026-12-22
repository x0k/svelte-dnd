// Optional DOM layout-box measurement (transform-free, scroll- and
// clip-aware). Isolated from `platforms/dom/core` so apps and the sortable
// preset opt in to its CSS-layout emulation explicitly:
//
//   import { layoutRectOf } from '@x0k/svelte-dnd/platforms/dom/layout';
//
// When in-flight CSS transforms do not matter, plain `rectOf`
// (`getBoundingClientRect`) is enough and smaller.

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

function layoutBoxOf(el: Element): DOMRect {
  if (!(el instanceof HTMLElement)) {
    // SVG and other non-HTML elements have no CSS layout-box chain; their
    // visual rect is the best available measurement.
    return el.getBoundingClientRect();
  }
  const html = document.documentElement;
  let top = 0;
  let left = 0;
  let hasOffsetParent = false;
  // A positioned body's own viewport rect already includes the window
  // scroll offset; subtracting the html scroller again would double it.
  let bodyRectIncludesWindowScroll = false;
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
        bodyRectIncludesWindowScroll = true;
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
      const subtractScroll =
        ancestor === scroller
          ? !(bodyRectIncludesWindowScroll && ancestor === html)
          : ancestor !== html && ancestor !== document.body;
      if (subtractScroll) {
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
export function layoutRectOf(el: Element): DOMRect {
  const rect = layoutBoxOf(el);
  const position = getComputedStyle(el).position;
  const ancestors: HTMLElement[] = [];
  for (
    let ancestor = el.parentElement;
    ancestor;
    ancestor = ancestor.parentElement
  ) {
    if (ancestor instanceof HTMLElement) {
      ancestors.push(ancestor);
    }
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
