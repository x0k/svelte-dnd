// Renderer platform adapter for Svelte custom renderers
// (`https://svelte.dev/docs/svelte/custom-renderers`).
//
// Svelte's `Renderer` contract covers the node tree, attributes and
// per-element listeners, but not geometry, global input, focus, scrolling
// or selectors. `createRendererPlatform` derives the tree-answerable
// capabilities and takes the target-specific ones as options.
//
// `onPointerDown` is derived from the renderer's `addEventListener` when
// `pointerGestureOf` normalizes raw payloads, or supplied directly; supply
// neither and the platform has no `onPointerDown` (failing the pointer
// sensor capability check at compile time).
//
// `svelte/renderer` is imported with `import type` only, so it adds no
// runtime dependency.

import type { Renderer, RendererNodes } from 'svelte/renderer';

import type {
  AddClasses,
  AnnouncerCapabilities,
  AttributeReadCapabilities,
  AttributeTraversalCapabilities,
  AttributeWriteCapabilities,
  ClassCapabilities,
  ClickCapabilities,
  CloneCapabilities,
  ContainmentCapabilities,
  Contains,
  ContextMenuCapabilities,
  DescendantsWithAttribute,
  FocusCapabilities,
  GenericResolveTarget,
  GlobalPointerCapabilities,
  IsAttached,
  KeyDownCapabilities,
  KeyUpCapabilities,
  LayoutCapabilities,
  OnPointerDown,
  Platform,
  PointerCaptureCapabilities,
  PointerDownCapabilities,
  PointerGesture,
  RectOf,
  RootElementCapabilities,
  ScrollCapabilities,
  ScrollEventCapabilities,
  SelectorCapabilities,
  StyleCapabilities,
  TextContentCapabilities,
  TextContentOf,
  TouchActionCapabilities,
  TouchMoveCapabilities,
  TreeMutationCapabilities,
  UserSelectCapabilities,
  WheelEventCapabilities,
  WheelScrollCapabilities,
} from '../core/index.ts';
import { resolveTarget as genericResolveTarget } from '../core/index.ts';

/** Converts a raw renderer event into a pointer gesture; `null` ignores it. */
export type PointerGestureOf<El> = (
  raw: unknown,
  element: El
) => PointerGesture<El> | null;

/**
 * Capability groups the renderer cannot answer and the caller supplies:
 * measurement, global input, selectors, focus, scrolling, cloning, root
 * lookup, inline styles and announcements.
 */
type RendererHostCapabilityGroups<El> = LayoutCapabilities<El> &
  ScrollCapabilities<El> &
  GlobalPointerCapabilities<El> &
  ClickCapabilities &
  ContextMenuCapabilities &
  ScrollEventCapabilities &
  TouchMoveCapabilities &
  WheelEventCapabilities<El> &
  WheelScrollCapabilities<El> &
  SelectorCapabilities<El> &
  PointerCaptureCapabilities<El> &
  TouchActionCapabilities<El> &
  UserSelectCapabilities<El> &
  KeyDownCapabilities<El> &
  KeyUpCapabilities<El> &
  FocusCapabilities<El> &
  CloneCapabilities<El> &
  RootElementCapabilities<El> &
  StyleCapabilities<El> &
  AnnouncerCapabilities;

/** Optional caller-supplied capabilities; the platform includes supplied keys. */
export type RendererPlatformCapabilityOptions<El> = Partial<
  RendererHostCapabilityGroups<El>
>;

/**
 * How `onPointerDown` is obtained: derive it from `pointerGestureOf`,
 * supply it directly, or omit both. Supplying both is a type error.
 */
type RendererPointerOptions<El> =
  | {
      /** Bridges raw renderer pointerdown payloads into normalized gestures. */
      pointerGestureOf?: PointerGestureOf<El>;
      onPointerDown?: undefined;
    }
  | {
      /** Explicit `pointerdown` subscription. */
      onPointerDown?: OnPointerDown<El>;
      pointerGestureOf?: undefined;
    };

/**
 * Options for {@linkcode createRendererPlatform}. `rectOf` is required (the
 * renderer has no layout; use the same coordinate space as pointer
 * gestures).
 */
export type RendererPlatformOptions<N extends RendererNodes> = {
  rectOf: RectOf<N['element']>;
  /** Defaults to `() => true` (no detached state). */
  isAttached?: IsAttached<N['element']>;
  /** Defaults to the generic `resolveTarget` from `@x0k/svelte-dnd`. */
  resolveTarget?: GenericResolveTarget<Platform<N['element']>>;
} & RendererPointerOptions<N['element']> &
  RendererPlatformCapabilityOptions<N['element']>;

/** Capabilities derived from the renderer tree/attribute API. */
export interface RendererDerivedCapabilities<El>
  extends
    AttributeReadCapabilities<El>,
    AttributeWriteCapabilities<El>,
    TextContentCapabilities<El>,
    ContainmentCapabilities<El>,
    AttributeTraversalCapabilities<El>,
    ClassCapabilities<El>,
    TreeMutationCapabilities<El> {}

type DefinedKeys<O> = {
  [K in keyof O]-?: undefined extends O[K] ? never : K;
}[keyof O];

type CapabilityOptionKeys<El> = keyof RendererPlatformCapabilityOptions<El>;

type SuppliedCapabilities<El, O> = {
  [K in Extract<DefinedKeys<O>, CapabilityOptionKeys<El>>]: NonNullable<O[K]>;
};

type HasDefined<O, K extends PropertyKey> = K extends keyof O
  ? undefined extends O[K]
    ? false
    : true
  : false;

type ConditionalOnPointerDown<El, O> =
  HasDefined<O, 'onPointerDown'> extends true
    ? { onPointerDown: OnPointerDown<El> }
    : HasDefined<O, 'pointerGestureOf'> extends true
      ? { onPointerDown: OnPointerDown<El> }
      : Record<never, never>;

/**
 * The returned platform: core `Platform`, derived capabilities, supplied
 * capability options, and conditionally `onPointerDown`.
 */
export type RendererPlatform<El, O> = Platform<El> &
  RendererDerivedCapabilities<El> &
  SuppliedCapabilities<El, O> &
  ConditionalOnPointerDown<El, O>;

/**
 * Builder shape: core and derived capabilities with optional supplied
 * capabilities and `onPointerDown`. Narrowed to {@linkcode RendererPlatform}
 * at the return, where the generic options type proves what was supplied.
 */
type RendererPlatformBuilder<El> = Platform<El> &
  RendererDerivedCapabilities<El> &
  RendererPlatformCapabilityOptions<El> &
  Partial<PointerDownCapabilities<El>>;

/** Extracts the `RendererNodes` map from a `Renderer<N>` type. */
export type RendererNodesOf<R> =
  R extends Renderer<infer N extends RendererNodes> ? N : never;

/**
 * Composes a `Platform` for a Svelte custom renderer. Automatically
 * derives attributes, `textContentOf`, `contains`, traversal, classes and
 * tree edits, plus `onPointerDown` when `pointerGestureOf` or
 * `onPointerDown` is supplied. `resolveTarget` defaults to the generic
 * strategy measured with `rectOf`.
 */
export function createRendererPlatform<
  N extends RendererNodes,
  O extends RendererPlatformOptions<N>,
>(renderer: Renderer<N>, options: O): RendererPlatform<N['element'], O> {
  type El = N['element'];
  type AnyNode = N[keyof RendererNodes];
  const nodes = renderer;

  const {
    rectOf,
    isAttached,
    resolveTarget: resolveTargetOption,
    pointerGestureOf,
    onPointerDown,
    ...rest
  } = options;

  function isFragment(node: AnyNode): node is N['fragment'] {
    return nodes.getNodeType(node) === 'fragment';
  }

  function isElement(node: AnyNode): node is N['element'] {
    return nodes.getNodeType(node) === 'element';
  }

  function isText(node: AnyNode): node is N['text'] {
    return nodes.getNodeType(node) === 'text';
  }

  function isComment(node: AnyNode): node is N['comment'] {
    return nodes.getNodeType(node) === 'comment';
  }

  function nextSibling(node: AnyNode): AnyNode | null {
    return isFragment(node) ? null : nodes.getNextSibling(node);
  }

  const contains: Contains<El> = (ancestor, element) => {
    let node: AnyNode | null = element;
    while (node) {
      if (node === ancestor) {
        return true;
      }
      if (isFragment(node)) {
        return false;
      }
      node = nodes.getParent(node);
    }
    return false;
  };

  const textContentOf: TextContentOf<El> = (element) => {
    let text = '';
    const visit = (node: AnyNode): void => {
      if (isText(node)) {
        text += nodes.getText(node) ?? '';
        return;
      }
      if (isComment(node)) {
        return;
      }
      if (!isElement(node) && !isFragment(node)) {
        return;
      }
      let child = nodes.getFirstChild(node);
      while (child) {
        visit(child);
        child = nextSibling(child);
      }
    };
    visit(element);
    return text;
  };

  const descendantsWithAttribute: DescendantsWithAttribute<El> = (
    element,
    name
  ) => {
    const result: El[] = [];
    const visit = (node: El | N['fragment']): void => {
      let child = nodes.getFirstChild(node);
      while (child) {
        if (isElement(child) && nodes.hasAttribute(child, name)) {
          result.push(child);
        }
        if (isElement(child) || isFragment(child)) {
          visit(child);
        }
        child = nextSibling(child);
      }
    };
    visit(element);
    return result;
  };

  const addClasses: AddClasses<El> = (element, classes) => {
    if (classes.length === 0) {
      return;
    }
    const current = nodes.getAttribute(element, 'class') ?? '';
    const tokens = current.split(/\s+/).filter(Boolean);
    for (const cls of classes) {
      if (!tokens.includes(cls)) {
        tokens.push(cls);
      }
    }
    nodes.setAttribute(element, 'class', tokens.join(' '));
  };

  const platform: RendererPlatformBuilder<El> = {
    rectOf,
    isAttached: isAttached ?? (() => true),
    resolveTarget: resolveTargetOption ?? genericResolveTarget,
    contains,
    attributeOf: (element, name) => nodes.getAttribute(element, name),
    setAttribute: (element, name, value) => {
      nodes.setAttribute(element, name, value);
    },
    removeAttribute: (element, name) => {
      nodes.removeAttribute(element, name);
    },
    textContentOf,
    descendantsWithAttribute,
    addClasses,
    appendChild: (parent, child) => {
      nodes.insert(parent, child, null);
    },
    removeElement: (element) => {
      nodes.remove(element);
    },
  };

  const supplied: RendererPlatformCapabilityOptions<El> = rest;
  for (const [key, value] of Object.entries(supplied)) {
    if (value !== undefined) {
      Object.assign(platform, { [key]: value });
    }
  }

  let pointerDown: OnPointerDown<El> | undefined = onPointerDown;
  if (!pointerDown && pointerGestureOf) {
    const toGesture = pointerGestureOf;
    pointerDown = (element, handler) => {
      const listener = (raw: unknown) => {
        const gesture = toGesture(raw, element);
        if (gesture) {
          handler(gesture);
        }
      };
      nodes.addEventListener(element, 'pointerdown', listener);
      return () => nodes.removeEventListener(element, 'pointerdown', listener);
    };
  }
  if (pointerDown) {
    platform.onPointerDown = pointerDown;
  }

  // Supplied capabilities and `onPointerDown` are conditionally present at
  // runtime; the options type `O` proves the returned shape.
  return platform as RendererPlatform<El, O>;
}
