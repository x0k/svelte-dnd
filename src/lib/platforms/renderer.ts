// Renderer platform adapter for Svelte custom renderers
// (`https://svelte.dev/docs/svelte/custom-renderers`).
//
// Svelte's `Renderer` contract describes a retained node tree, attributes
// and per-element event listeners, but not geometry, global input, focus,
// scrolling or selectors. `createRendererPlatform` therefore derives only
// the capabilities a renderer can answer from its tree (attributes, text
// content, containment/traversal, class/style and tree edits) and takes the
// target-specific ones (geometry, global input, selectors, a11y, …) as
// options.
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
  AppendChild,
  AttributeOf,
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
  RemoveAttribute,
  RemoveElement,
  RootElementCapabilities,
  ScrollCapabilities,
  SelectorCapabilities,
  SetAttribute,
  SetStyles,
  StyleCapabilities,
  TextContentCapabilities,
  TextContentOf,
  TouchActionCapabilities,
  TreeMutationCapabilities,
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
 * scrolling, cloning, root lookup and announcements. Derived capabilities
 * (attributes, text, containment, class/style and tree edits) and
 * `onPointerDown` are handled separately.
 */
type RendererHostCapabilityGroups<El> = LayoutCapabilities<El> &
  ScrollCapabilities<El> &
  GlobalPointerCapabilities<El> &
  ActivationCapabilities &
  SelectorCapabilities<El> &
  PointerCaptureCapabilities<El> &
  TouchActionCapabilities<El> &
  KeyDownCapabilities<El> &
  KeyUpCapabilities<El> &
  FocusCapabilities<El> &
  CloneCapabilities<El> &
  RootElementCapabilities<El> &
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
    StyleCapabilities<El>,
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

function cssPropertyName(key: string): string {
  return key.startsWith('--')
    ? key
    : key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

/**
 * Node record types created by a concrete renderer, derived from its
 * factory methods. Inferring the record directly as an indexed access of
 * the renderer parameter does not work in TypeScript, so the factories
 * (or a structurally equivalent renderer) are used instead.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- concrete node types vary by caller
export type RendererNodesOf<R extends Renderer<any>> = {
  fragment: ReturnType<R['createFragment']>;
  element: ReturnType<R['createElement']>;
  text: ReturnType<R['createText']>;
  comment: ReturnType<R['createComment']>;
};

/**
 * Composes a `Platform` for a Svelte custom renderer.
 *
 * Derived from the renderer automatically:
 * `attributeOf`/`setAttribute`/`removeAttribute`, `textContentOf`,
 * `contains`, `descendantsWithAttribute`, `addClasses`, `setStyles`,
 * `appendChild`, `removeElement`, plus `onPointerDown` when
 * `pointerGestureOf` or `onPointerDown` is supplied.
 *
 * `resolveTarget` defaults to the generic strategy from
 * `@x0k/svelte-dnd/targeting`, measured with `rectOf`.
 */
export function createRendererPlatform<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- concrete renderer node types vary by caller
  R extends Renderer<any>,
  O extends RendererPlatformOptions<RendererNodesOf<R>>,
>(renderer: R, options: O): RendererPlatform<RendererNodesOf<R>['element'], O> {
  type N = RendererNodesOf<R>;
  type El = N['element'];
  type AnyNode = N[keyof N];
  type NonFragment = N['element'] | N['text'] | N['comment'];
  const nodes = renderer as unknown as Renderer<N>;

  const {
    rectOf,
    isAttached,
    resolveTarget: resolveTargetOption,
    pointerGestureOf,
    onPointerDown,
    ...rest
  } = options;

  function nextSibling(node: AnyNode): AnyNode | null {
    return nodes.getNodeType(node) === 'fragment'
      ? null
      : nodes.getNextSibling(node as NonFragment);
  }

  const contains: Contains<El> = (ancestor, element) => {
    let node: AnyNode | null = element;
    while (node) {
      if (node === ancestor) {
        return true;
      }
      if (nodes.getNodeType(node) === 'fragment') {
        return false;
      }
      node = nodes.getParent(node as NonFragment);
    }
    return false;
  };

  const textContentOf: TextContentOf<El> = (element) => {
    let text = '';
    const visit = (node: AnyNode): void => {
      const type = nodes.getNodeType(node);
      if (type === 'text') {
        text += nodes.getText(node as N['text'] | N['comment']) ?? '';
        return;
      }
      if (type === 'comment') {
        return;
      }
      let child = nodes.getFirstChild(node as N['element'] | N['fragment']);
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
    const visit = (node: AnyNode): void => {
      let child = nodes.getFirstChild(node as N['element'] | N['fragment']);
      while (child) {
        const type = nodes.getNodeType(child);
        if (type === 'element' && nodes.hasAttribute(child as El, name)) {
          result.push(child as El);
        }
        if (type === 'element' || type === 'fragment') {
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

  const setStyles: SetStyles<El> = (element, styles) => {
    const declarations = new Map<string, string>();
    const current = nodes.getAttribute(element, 'style') ?? '';
    for (const part of current.split(';')) {
      const separator = part.indexOf(':');
      if (separator === -1) {
        continue;
      }
      const name = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (name) {
        declarations.set(name, value);
      }
    }
    for (const key in styles) {
      declarations.set(cssPropertyName(key), styles[key]);
    }
    nodes.setAttribute(
      element,
      'style',
      Array.from(declarations, ([name, value]) => `${name}:${value}`).join(';')
    );
  };

  const platform: RendererPlatformBuilder<El> = {
    rectOf,
    isAttached: isAttached ?? (() => true),
    resolveTarget: (resolveTargetOption ??
      genericResolveTarget) as GenericResolveTarget<Platform<El>>,
    contains,
    attributeOf: ((element: El, name: string) =>
      nodes.getAttribute(element, name)) satisfies AttributeOf<El>,
    setAttribute: ((element: El, name: string, value: string) => {
      nodes.setAttribute(element, name, value);
    }) satisfies SetAttribute<El>,
    removeAttribute: ((element: El, name: string) => {
      nodes.removeAttribute(element, name);
    }) satisfies RemoveAttribute<El>,
    textContentOf,
    descendantsWithAttribute,
    addClasses,
    setStyles,
    appendChild: ((parent: El, child: El) => {
      nodes.insert(parent, child, null);
    }) satisfies AppendChild<El>,
    removeElement: ((element: El) => {
      nodes.remove(element);
    }) satisfies RemoveElement<El>,
  };

  const supplied: RendererPlatformCapabilityOptions<El> = rest;
  for (const key of Object.keys(supplied) as (keyof typeof supplied)[]) {
    const value = supplied[key];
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
