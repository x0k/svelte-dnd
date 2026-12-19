import type { Renderer } from 'svelte/renderer';
import { expectTypeOf, test } from 'vitest';

import {
  createDnd,
  createDraggable,
  drag,
  type AttributeReadCapabilities,
  type AttributeTraversalCapabilities,
  type AttributeWriteCapabilities,
  type ClassCapabilities,
  type ClickCapabilities,
  type ContainmentCapabilities,
  type ContextMenuCapabilities,
  type EntityAttachment,
  type GlobalPointerCapabilities,
  type OnPointerDown,
  type Platform,
  type PointerCaptureCapabilities,
  type PointerDownCapabilities,
  type PointerGesture,
  type ScrollEventCapabilities,
  type SelectorCapabilities,
  type TextContentCapabilities,
  type TextContentOf,
  type TouchActionCapabilities,
  type TouchMoveCapabilities,
  type TreeMutationCapabilities,
  type UserSelectCapabilities,
  type WheelEventCapabilities,
  type WheelScrollCapabilities,
} from '../core/index.ts';
import { resolveTarget } from '../core/index.ts';
import type { Rect } from '../helpers/collision.ts';
import {
  rendererAttributes,
  rendererClasses,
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

type PointerCapabilities = PointerDownCapabilities<ElementNode> &
  GlobalPointerCapabilities<ElementNode> &
  ClickCapabilities &
  ContextMenuCapabilities &
  ScrollEventCapabilities &
  TouchMoveCapabilities &
  WheelEventCapabilities<ElementNode> &
  WheelScrollCapabilities<ElementNode> &
  SelectorCapabilities<ElementNode> &
  ContainmentCapabilities<ElementNode> &
  PointerCaptureCapabilities<ElementNode> &
  TouchActionCapabilities<ElementNode> &
  UserSelectCapabilities<ElementNode>;

const onPointerDown: OnPointerDown<ElementNode> = () => () => {};
const onPointerMove: GlobalPointerCapabilities<ElementNode>['onPointerMove'] =
  () => () => {};
const onPointerUp: GlobalPointerCapabilities<ElementNode>['onPointerUp'] =
  () => () => {};
const onPointerCancel: GlobalPointerCapabilities<ElementNode>['onPointerCancel'] =
  () => () => {};
const onContextMenu: ContextMenuCapabilities['onContextMenu'] = () => () => {};
const onClick: ClickCapabilities['onClick'] = () => () => {};
const onScroll: ScrollEventCapabilities['onScroll'] = () => () => {};
const onTouchMove: TouchMoveCapabilities['onTouchMove'] = () => () => {};
const onWheel: WheelEventCapabilities<ElementNode>['onWheel'] = () => () => {};
const elementsFromPoint: WheelScrollCapabilities<ElementNode>['elementsFromPoint'] =
  () => [];
const scrollableAncestorsOf: WheelScrollCapabilities<ElementNode>['scrollableAncestorsOf'] =
  () => [];
const scrollBy: WheelScrollCapabilities<ElementNode>['scrollBy'] = () => false;
const closest: SelectorCapabilities<ElementNode>['closest'] = () => null;
const capturePointer: PointerCaptureCapabilities<ElementNode>['capturePointer'] =
  () => {};
const releasePointerCapture: PointerCaptureCapabilities<ElementNode>['releasePointerCapture'] =
  () => {};
const touchActionOf: TouchActionCapabilities<ElementNode>['touchActionOf'] =
  () => '';
const setTouchAction: TouchActionCapabilities<ElementNode>['setTouchAction'] =
  () => {};
const userSelectOf: UserSelectCapabilities<ElementNode>['userSelectOf'] = () =>
  '';
const setUserSelect: UserSelectCapabilities<ElementNode>['setUserSelect'] =
  () => {};

test('rendererCore builds the core port with required targeting', () => {
  const platform = rendererCore(renderer, { rectOf, resolveTarget });
  expectTypeOf(platform.rectOf).toEqualTypeOf<(element: ElementNode) => Rect>();
  expectTypeOf(platform.isAttached).toEqualTypeOf<
    (element: ElementNode) => boolean
  >();
  // @ts-expect-error derived capabilities are not part of rendererCore
  void platform.textContentOf;
  // @ts-expect-error derived capabilities are not part of rendererCore
  void platform.attributeOf;
  // @ts-expect-error resolveTarget is required
  rendererCore(renderer, { rectOf });
  // @ts-expect-error rectOf is required
  rendererCore(renderer, { resolveTarget });
});

test('derived capability builders compose only what is needed', () => {
  const attributes = rendererAttributes(renderer);
  expectTypeOf(attributes).toEqualTypeOf<
    AttributeReadCapabilities<ElementNode> &
      AttributeWriteCapabilities<ElementNode>
  >();
  const text = rendererText(renderer);
  expectTypeOf(text).toEqualTypeOf<TextContentCapabilities<ElementNode>>();
  expectTypeOf(text.textContentOf).toEqualTypeOf<TextContentOf<ElementNode>>();
  const traversal = rendererTraversal(renderer);
  expectTypeOf(traversal).toEqualTypeOf<
    ContainmentCapabilities<ElementNode> &
      AttributeTraversalCapabilities<ElementNode>
  >();
  const classes = rendererClasses(renderer);
  expectTypeOf(classes).toEqualTypeOf<ClassCapabilities<ElementNode>>();
  const tree = rendererTree(renderer);
  expectTypeOf(tree).toEqualTypeOf<TreeMutationCapabilities<ElementNode>>();

  const platform = {
    ...rendererCore(renderer, { rectOf, resolveTarget }),
    ...attributes,
    ...text,
    ...traversal,
    ...classes,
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
    resolveTarget,
    pointerGestureOf,
  });
  expectTypeOf(fromNormalizer.onPointerDown).toEqualTypeOf<
    OnPointerDown<ElementNode>
  >();

  const fromDirect = rendererCore(renderer, {
    rectOf,
    resolveTarget,
    onPointerDown,
  });
  expectTypeOf(fromDirect.onPointerDown).toEqualTypeOf<
    OnPointerDown<ElementNode>
  >();

  const neither = rendererCore(renderer, { rectOf, resolveTarget });
  // @ts-expect-error onPointerDown is omitted unless pointerGestureOf or onPointerDown is supplied
  void neither.onPointerDown;
  expectTypeOf<
    'onPointerDown' extends keyof typeof neither ? true : false
  >().toEqualTypeOf<false>();
  expectTypeOf(neither).not.toExtend<PointerCapabilities>();

  const full = {
    ...rendererCore(renderer, {
      rectOf,
      resolveTarget,
      pointerGestureOf,
    }),
    ...rendererAttributes(renderer),
    ...rendererText(renderer),
    ...rendererTraversal(renderer),
    ...rendererClasses(renderer),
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
    closest,
    capturePointer,
    releasePointerCapture,
    touchActionOf,
    setTouchAction,
    userSelectOf,
    setUserSelect,
  };
  expectTypeOf(full).toExtend<PointerCapabilities>();
  expectTypeOf(full).toExtend<
    ScrollEventCapabilities &
      TouchMoveCapabilities &
      WheelEventCapabilities<ElementNode> &
      WheelScrollCapabilities<ElementNode>
  >();
});

test('pointerGestureOf and onPointerDown are mutually exclusive', () => {
  // @ts-expect-error pointerGestureOf and onPointerDown cannot both be supplied
  rendererCore(renderer, {
    rectOf,
    resolveTarget,
    pointerGestureOf,
    onPointerDown,
  });
});

test('attachments accept non-EventTarget renderer nodes', () => {
  const platform: Platform<ElementNode> = {
    rectOf,
    isAttached: () => true,
    resolveTarget,
  };
  const dnd = createDnd({ plugins: [], platform });
  const draggable = createDraggable(dnd, { id: 'a' });
  const attachment = drag(draggable);
  expectTypeOf(attachment).toEqualTypeOf<EntityAttachment<ElementNode>>();
  expectTypeOf(attachment).toEqualTypeOf<
    (element: ElementNode) => void | (() => void)
  >();
  const detach = attachment({ kind: 'element', id: 'a' });
  expectTypeOf(detach).toEqualTypeOf<void | (() => void)>();
});
