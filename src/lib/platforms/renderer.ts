// Renderer platform adapter for Svelte custom renderers
// (`https://svelte.dev/docs/svelte/custom-renderers`).
//
// Svelte's `Renderer` contract covers the node tree, attributes and
// per-element listeners, but not geometry, global input, focus, scrolling
// or selectors. Compose the platform from the core port and only the
// capability builders your plugins need:
//
//   const platform = {
//     ...rendererCore(renderer, {
//       rectOf,
//       resolveTarget,
//       pointerGestureOf,
//     }),
//     ...rendererAttributes(renderer),
//     ...rendererText(renderer),
//     ...rendererTraversal(renderer),
//     ...rendererTree(renderer),
//   };
//
// `onPointerDown` is derived from the renderer's `addEventListener` when
// `pointerGestureOf` normalizes raw payloads, or supplied directly; supply
// neither and the core platform has no `onPointerDown` (failing the pointer
// sensor capability check at compile time).
//
// `svelte/renderer` is imported with `import type` only, so it adds no
// runtime dependency.

import type { Renderer, RendererNodes } from 'svelte/renderer';

import type {
  AddClasses,
  AppendChild,
  AttributeOf,
  AttributeReadCapabilities,
  AttributeTraversalCapabilities,
  AttributeWriteCapabilities,
  ClassCapabilities,
  ContainmentCapabilities,
  Contains,
  DescendantsWithAttribute,
  GenericResolveTarget,
  IsAttached,
  OnPointerDown,
  Platform,
  PointerDownCapabilities,
  PointerGesture,
  RectOf,
  RemoveAttribute,
  RemoveElement,
  SetAttribute,
  TextContentCapabilities,
  TextContentOf,
  TreeMutationCapabilities,
} from '../core/index.ts';

/** Converts a raw renderer event into a pointer gesture; `null` ignores it. */
export type PointerGestureOf<El> = (
  raw: unknown,
  element: El
) => PointerGesture<El> | null;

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
 * Options for {@linkcode rendererCore}. `rectOf` and `resolveTarget` are
 * required: the renderer has no layout or built-in targeting strategy.
 * `isAttached` defaults to `() => true` (no detached state).
 */
export type RendererCoreOptions<N extends RendererNodes> = {
  rectOf: RectOf<N['element']>;
  /** Defaults to `() => true` (no detached state). */
  isAttached?: IsAttached<N['element']>;
  /**
   * The platform's targeting strategy; pass `resolveTarget` from
   * `@x0k/svelte-dnd` when the generic strategy measured with `rectOf` fits.
   */
  resolveTarget: GenericResolveTarget<Platform<N['element']>>;
} & RendererPointerOptions<N['element']>;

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

/** The core platform returned by {@linkcode rendererCore}. */
export type RendererCorePlatform<El, O> = Omit<
  Platform<El>,
  'resolveTarget'
> & {
  resolveTarget: GenericResolveTarget<Platform<El>>;
} & ConditionalOnPointerDown<El, O>;

/** Extracts the `RendererNodes` map from a `Renderer<N>` type. */
export type RendererNodesOf<R> =
  R extends Renderer<infer N extends RendererNodes> ? N : never;

/**
 * Builds the core `Platform` port for a Svelte custom renderer: `rectOf`,
 * `isAttached` and the required `resolveTarget`, plus `onPointerDown` when
 * `pointerGestureOf` or `onPointerDown` is supplied. Add only the capability
 * builders your plugins need.
 */
export function rendererCore<
  N extends RendererNodes,
  O extends RendererCoreOptions<N>,
>(renderer: Renderer<N>, options: O): RendererCorePlatform<N['element'], O> {
  type El = N['element'];
  const nodes = renderer;
  const { rectOf, isAttached, resolveTarget, pointerGestureOf, onPointerDown } =
    options;

  const platform: Platform<El> & Partial<PointerDownCapabilities<El>> = {
    rectOf,
    isAttached: isAttached ?? (() => true),
    resolveTarget,
  };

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

  // `onPointerDown` is conditionally present at runtime; the options type
  // `O` proves the returned shape.
  return platform as RendererCorePlatform<El, O>;
}

/** Attribute read/write capabilities derived from the renderer API. */
export function rendererAttributes<N extends RendererNodes>(
  renderer: Renderer<N>
): AttributeReadCapabilities<N['element']> &
  AttributeWriteCapabilities<N['element']> {
  type El = N['element'];
  const nodes = renderer;
  const attributeOf: AttributeOf<El> = (element, name) =>
    nodes.getAttribute(element, name);
  const setAttribute: SetAttribute<El> = (element, name, value) => {
    nodes.setAttribute(element, name, value);
  };
  const removeAttribute: RemoveAttribute<El> = (element, name) => {
    nodes.removeAttribute(element, name);
  };
  return { attributeOf, setAttribute, removeAttribute };
}

/** `textContentOf` derived from the renderer tree API. */
export function rendererText<N extends RendererNodes>(
  renderer: Renderer<N>
): TextContentCapabilities<N['element']> {
  type El = N['element'];
  type AnyNode = N[keyof RendererNodes];
  const nodes = renderer;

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
  return { textContentOf };
}

/** Containment and descendant traversal derived from the renderer tree API. */
export function rendererTraversal<N extends RendererNodes>(
  renderer: Renderer<N>
): ContainmentCapabilities<N['element']> &
  AttributeTraversalCapabilities<N['element']> {
  type El = N['element'];
  type AnyNode = N[keyof RendererNodes];
  const nodes = renderer;

  function isFragment(node: AnyNode): node is N['fragment'] {
    return nodes.getNodeType(node) === 'fragment';
  }

  function isElement(node: AnyNode): node is N['element'] {
    return nodes.getNodeType(node) === 'element';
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

  return { contains, descendantsWithAttribute };
}

/** `addClasses` derived from the renderer attribute API. */
export function rendererClasses<N extends RendererNodes>(
  renderer: Renderer<N>
): ClassCapabilities<N['element']> {
  type El = N['element'];
  const nodes = renderer;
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
  return { addClasses };
}

/** Tree edits (`appendChild` / `removeElement`) derived from the renderer API. */
export function rendererTree<N extends RendererNodes>(
  renderer: Renderer<N>
): TreeMutationCapabilities<N['element']> {
  type El = N['element'];
  const nodes = renderer;
  const appendChild: AppendChild<El> = (parent, child) => {
    nodes.insert(parent, child, null);
  };
  const removeElement: RemoveElement<El> = (element) => {
    nodes.remove(element);
  };
  return { appendChild, removeElement };
}
