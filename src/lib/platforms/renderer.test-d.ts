import type { Renderer } from 'svelte/renderer';
import { expectTypeOf, test } from 'vitest';

import {
  createDnd,
  createDraggable,
  drag,
  resolveTarget,
  type EntityAttachment,
  type OnPointerDown,
  type Platform,
  type PlatformCapabilities,
  type PointerGesture,
  type TextContentOf,
} from '../core/index.ts';
import type { Rect } from '../helpers/collision.ts';
import {
  rendererAttributes,
  rendererCore,
  rendererText,
  rendererTraversal,
  rendererTree,
  type PointerGestureOf,
} from './renderer.ts';

interface FragmentNode {
  kind: 'fragment';
}

interface ElementNode {
  kind: 'element';
  id: string;
}

interface TextNode {
  kind: 'text';
}

interface CommentNode {
  kind: 'comment';
}

interface Nodes {
  fragment: FragmentNode;
  element: ElementNode;
  text: TextNode;
  comment: CommentNode;
}

declare const renderer: Renderer<Nodes>;

const rectOf = (element: ElementNode): Rect => {
  void element;
  return { left: 0, top: 0, right: 1, bottom: 1, width: 1, height: 1 };
};

const isAttached = (element: ElementNode): boolean => {
  void element;
  return true;
};

const pointerGestureOf: PointerGestureOf<ElementNode> = (raw, element) => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return {
    pointerId: 1,
    button: 0,
    isPrimary: true,
    pointerType: 'mouse',
    point: { x: 0, y: 0 },
    target: element,
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() {},
    nativeEvent: raw,
  } satisfies PointerGesture<ElementNode>;
};

type PointerCapabilities = Pick<
  PlatformCapabilities<ElementNode>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onContextMenu'
  | 'onClick'
  | 'onScroll'
  | 'onTouchMove'
  | 'onWheel'
  | 'elementsFromPoint'
  | 'scrollableAncestorsOf'
  | 'scrollBy'
  | 'scrollOffsetOf'
  | 'scrollingElement'
  | 'isInteractive'
  | 'contains'
  | 'capturePointer'
  | 'releasePointerCapture'
  | 'lockSelection'
  | 'labelOf'
  | 'tabIndexOf'
  | 'setTabIndex'
  | 'requestFrame'
  | 'now'
  | 'scheduleTimeout'
>;

type Operation = PlatformCapabilities<ElementNode>;
const onPointerDown: OnPointerDown<ElementNode> = () => () => {};
const onPointerMove: Operation['onPointerMove'] = () => () => {};
const onPointerUp: Operation['onPointerUp'] = () => () => {};
const onPointerCancel: Operation['onPointerCancel'] = () => () => {};
const onContextMenu: Operation['onContextMenu'] = () => () => {};
const onClick: Operation['onClick'] = () => () => {};
const onScroll: Operation['onScroll'] = () => () => {};
const onTouchMove: Operation['onTouchMove'] = () => () => {};
const onWheel: Operation['onWheel'] = () => () => {};
const elementsFromPoint: Operation['elementsFromPoint'] = () => [];
const scrollableAncestorsOf: Operation['scrollableAncestorsOf'] = () => [];
const scrollBy: Operation['scrollBy'] = () => false;
const scrollOffsetOf: Operation['scrollOffsetOf'] = () => ({ x: 0, y: 0 });
const scrollingElement: Operation['scrollingElement'] = () => null;
const isInteractive: Operation['isInteractive'] = () => false;
const capturePointer: Operation['capturePointer'] = () => {};
const releasePointerCapture: Operation['releasePointerCapture'] = () => {};
const lockSelection: Operation['lockSelection'] = () => () => {};
const labelOf: Operation['labelOf'] = () => null;
const tabIndexOf: Operation['tabIndexOf'] = () => null;
const setTabIndex: Operation['setTabIndex'] = () => {};
const requestFrame: Operation['requestFrame'] = () => () => {};
const now: Operation['now'] = () => 0;
const scheduleTimeout: Operation['scheduleTimeout'] = () => () => {};

test('rendererCore builds the core port', () => {
  const platform = rendererCore(renderer, { rectOf, isAttached });
  expectTypeOf(platform.rectOf).toEqualTypeOf<(element: ElementNode) => Rect>();
  expectTypeOf(platform.isAttached).toEqualTypeOf<
    (element: ElementNode) => boolean
  >();
  // @ts-expect-error derived capabilities are not part of rendererCore
  void platform.textContentOf;
  // @ts-expect-error derived capabilities are not part of rendererCore
  void platform.attributeOf;
  // @ts-expect-error isAttached is required
  rendererCore(renderer, { rectOf });
  // @ts-expect-error rectOf is required
  rendererCore(renderer, { isAttached });
});

test('derived capability builders compose only what is needed', () => {
  const attributes = rendererAttributes(renderer);
  expectTypeOf(attributes).toEqualTypeOf<
    Pick<
      PlatformCapabilities<ElementNode>,
      'attributeOf' | 'setAttribute' | 'removeAttribute'
    >
  >();
  const text = rendererText(renderer);
  expectTypeOf(text).toEqualTypeOf<
    Pick<PlatformCapabilities<ElementNode>, 'textContentOf'>
  >();
  expectTypeOf(text.textContentOf).toEqualTypeOf<TextContentOf<ElementNode>>();
  const traversal = rendererTraversal(renderer);
  expectTypeOf(traversal).toEqualTypeOf<
    Pick<PlatformCapabilities<ElementNode>, 'contains'>
  >();
  const tree = rendererTree(renderer);
  expectTypeOf(tree).toEqualTypeOf<
    Pick<PlatformCapabilities<ElementNode>, 'appendChild' | 'removeElement'>
  >();

  const platform = {
    ...rendererCore(renderer, { rectOf, isAttached }),
    ...attributes,
    ...text,
    ...traversal,
    ...tree,
  };
  expectTypeOf(platform).toExtend<Platform<ElementNode>>();
  expectTypeOf(platform.textContentOf).toEqualTypeOf<
    TextContentOf<ElementNode>
  >();
  expectTypeOf(platform.contains).toEqualTypeOf<
    (ancestor: ElementNode, element: ElementNode) => boolean
  >();
});

test('onPointerDown is conditionally required', () => {
  const fromNormalizer = rendererCore(renderer, {
    rectOf,
    isAttached,
    pointerGestureOf,
  });
  expectTypeOf(fromNormalizer.onPointerDown).toEqualTypeOf<
    OnPointerDown<ElementNode>
  >();

  const fromDirect = rendererCore(renderer, {
    rectOf,
    isAttached,
    onPointerDown,
  });
  expectTypeOf(fromDirect.onPointerDown).toEqualTypeOf<
    OnPointerDown<ElementNode>
  >();

  const neither = rendererCore(renderer, { rectOf, isAttached });
  // @ts-expect-error onPointerDown is omitted unless pointerGestureOf or onPointerDown is supplied
  void neither.onPointerDown;
  expectTypeOf<
    'onPointerDown' extends keyof typeof neither ? true : false
  >().toEqualTypeOf<false>();
  expectTypeOf(neither).not.toExtend<PointerCapabilities>();

  const full = {
    ...rendererCore(renderer, {
      rectOf,
      isAttached,
      pointerGestureOf,
    }),
    ...rendererAttributes(renderer),
    ...rendererText(renderer),
    ...rendererTraversal(renderer),
    ...rendererTree(renderer),
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu,
    onClick,
    onScroll,
    onTouchMove,
    onWheel,
    elementsFromPoint,
    scrollableAncestorsOf,
    scrollBy,
    scrollOffsetOf,
    scrollingElement,
    isInteractive,
    capturePointer,
    releasePointerCapture,
    lockSelection,
    labelOf,
    tabIndexOf,
    setTabIndex,
    requestFrame,
    now,
    scheduleTimeout,
  };
  expectTypeOf(full).toExtend<PointerCapabilities>();
  expectTypeOf(full).toExtend<
    Pick<
      PlatformCapabilities<ElementNode>,
      | 'onScroll'
      | 'onTouchMove'
      | 'onWheel'
      | 'elementsFromPoint'
      | 'scrollableAncestorsOf'
      | 'scrollBy'
      | 'scrollOffsetOf'
      | 'scrollingElement'
    >
  >();
});

test('pointerGestureOf and onPointerDown are mutually exclusive', () => {
  // @ts-expect-error pointerGestureOf and onPointerDown cannot both be supplied
  rendererCore(renderer, {
    rectOf,
    isAttached,
    pointerGestureOf,
    onPointerDown,
  });
});

test('attachments accept non-EventTarget renderer nodes', () => {
  const platform: Platform<ElementNode> = {
    rectOf,
    isAttached,
  };
  const dnd = createDnd({ resolveTarget, plugins: [], platform });
  const draggable = createDraggable(dnd, { id: 'a' });
  const attachment = drag(draggable);
  expectTypeOf(attachment).toEqualTypeOf<EntityAttachment<ElementNode>>();
  expectTypeOf(attachment).toEqualTypeOf<
    (element: ElementNode) => void | (() => void)
  >();
  const detach = attachment({ kind: 'element', id: 'a' });
  expectTypeOf(detach).toEqualTypeOf<void | (() => void)>();
});
