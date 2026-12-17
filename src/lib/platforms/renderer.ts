// Renderer platform adapter for Svelte custom renderers
// (`https://svelte.dev/docs/svelte/custom-renderers`).
//
// Svelte's `Renderer` contract describes a retained node tree, attributes
// and per-element event listeners, but not geometry, global input, focus,
// scrolling or selectors. `createRendererPlatform` therefore derives only
// the capabilities a renderer can answer from its tree (attributes, text
// content, containment/traversal, classes and tree edits) and takes the
// target-specific ones (geometry, global input, selectors, a11y, inline
// styles, …) as options.
//
// The input bridge is conditional: deriving `onPointerDown` from the
// renderer's `addEventListener` requires a `pointerGestureOf` normalizer
// because a renderer's event payload is arbitrary. If you supply
// `onPointerDown` directly, no normalizer is needed; if you supply
// neither, the returned platform has no `onPointerDown` and fails the
// pointer-sensor capability check at compile time.
//
// `svelte/renderer` is imported with `import type` only: the import is
// erased at runtime (the module throws on the server), so it adds no
// runtime dependency.

import type { Renderer, RendererNodes } from 'svelte/renderer';

import type {
  ActivationCapabilities,
  AddClasses,
  AnnouncerCapabilities,
  AttributeReadCapabilities,
  AttributeTraversalCapabilities,
  AttributeWriteCapabilities,
  ClassCapabilities,
  CloneCapabilities,
  ContainmentCapabilities,
  Contains,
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
  SelectorCapabilities,
  StyleCapabilities,
  TextContentCapabilities,
  TextContentOf,
  TouchActionCapabilities,
  TreeMutationCapabilities,
  UserSelectCapabilities,
} from '../model.ts';
import { resolveTarget as genericResolveTarget } from '../targeting.ts';

/**
 * Converts a raw renderer event payload into the normalized gesture the
 * pointer sensor consumes. Return `null` to ignore an event.
 */
export type PointerGestureOf<El> = (
  raw: unknown,
  element: El
) => PointerGesture<El> | null;

/**
 * Capability groups the caller must supply because the renderer contract
 * cannot answer them: measurement, global input, selectors, focus,
 * scrolling, cloning, root lookup, inline styles and announcements.
 * Derived capabilities (attributes, text, containment, classes and tree
 * edits) and `onPointerDown` are handled separately.
 */
type RendererHostCapabilityGroups<El> = LayoutCapabilities<El> &
  ScrollCapabilities<El> &
  GlobalPointerCapabilities<El> &
  ActivationCapabilities &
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

/**
 * Capabilities the caller supplies because the renderer contract cannot
 * answer them. Every field is optional; the returned platform includes
 * exactly the supplied keys.
 */
export type RendererPlatformCapabilityOptions<El> = Partial<
  RendererHostCapabilityGroups<El>
>;

/**
 * How `onPointerDown` is obtained, if at all: either derive it from a
 * raw-event normalizer, supply it directly, or omit both for a platform
 * without pointer input. Supplying both is a type error.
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
 * Options for {@linkcode createRendererPlatform}.
 *
 * `rectOf` is required: the renderer contract has no layout, so the
 * target must provide measurement (in the same coordinate space as
 * pointer gestures). `pointerGestureOf` is required only when you want
 * the adapter to derive `onPointerDown`; otherwise supply `onPointerDown`
 * yourself, or leave both out for a platform without pointer input.
 */
export type RendererPlatformOptions<N extends RendererNodes> = {
  rectOf: RectOf<N['element']>;
  /** Defaults to `() => true` (no detached state). */
  isAttached?: IsAttached<N['element']>;
  /** Defaults to the generic `resolveTarget` from `@x0k/svelte-dnd/targeting`. */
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
 * The platform returned by {@linkcode createRendererPlatform}: the core
 * `Platform` plus every derived capability, the supplied capability
 * options, and conditionally `onPointerDown` when either
 * `pointerGestureOf` or `onPointerDown` was provided.
 */
export type RendererPlatform<El, O> = Platform<El> &
  RendererDerivedCapabilities<El> &
  SuppliedCapabilities<El, O> &
  ConditionalOnPointerDown<El, O>;

/**
 * The shape the platform object is built up as: core and derived
 * capabilities with the optional supplied capabilities and
 * `onPointerDown` layered on. Every supplied key and `onPointerDown`
 * stays optional while building; the caller only knows which of them
 * were actually supplied from the generic options type, so the final
 * narrowing to {@linkcode RendererPlatform} happens at the return.
 */
type RendererPlatformBuilder<El> = Platform<El> &
  RendererDerivedCapabilities<El> &
  RendererPlatformCapabilityOptions<El> &
  Partial<PointerDownCapabilities<El>>;

/**
 * Node record types created by a concrete renderer signature. Extracts
 * the node map from an existing `Renderer<N>` type.
 */
export type RendererNodesOf<R> =
  R extends Renderer<infer N extends RendererNodes> ? N : never;

/**
 * Composes a `Platform` for a Svelte custom renderer.
 *
 * Derived from the renderer automatically:
 * `attributeOf`/`setAttribute`/`removeAttribute`, `textContentOf`,
 * `contains`, `descendantsWithAttribute`, `addClasses`, `appendChild`,
 * `removeElement`, plus `onPointerDown` when `pointerGestureOf` or
 * `onPointerDown` is supplied. Inline styles must be supplied by the
 * caller (`setStyles`) when the target renderer supports them.
 *
 * `resolveTarget` defaults to the generic strategy from
 * `@x0k/svelte-dnd/targeting`, measured with `rectOf`.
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

  // `onPointerDown` and the supplied capabilities are known to be
  // present from the options type `O`, but only conditionally at runtime.
  return platform as RendererPlatform<El, O>;
}
