import type { Renderer } from 'svelte/renderer';
import { describe, expect, it, vi } from 'vitest';

import {
  resolveTarget,
  type Closest,
  type LayoutRectOf,
  type PointerGesture,
} from '../core/index.ts';
import {
  rendererAttributes,
  rendererClasses,
  rendererCore,
  rendererText,
  rendererTraversal,
  rendererTree,
  type PointerGestureOf,
} from './renderer.ts';

interface TestFragment {
  type: 'fragment';
  children: TestNode[];
  parent: TestElement | null;
}

interface TestElement {
  type: 'element';
  name: string;
  attributes: Record<string, unknown>;
  listeners: Map<string, Set<(event: unknown) => void>>;
  children: TestNode[];
  parent: TestFragment | TestElement | null;
}

interface TestText {
  type: 'text';
  data: string;
  parent: TestFragment | TestElement | null;
}

interface TestComment {
  type: 'comment';
  data: string;
  parent: TestFragment | TestElement | null;
}

type TestNode = TestFragment | TestElement | TestText | TestComment;

type TestNodes = {
  fragment: TestFragment;
  element: TestElement;
  text: TestText;
  comment: TestComment;
};

function createTestRenderer(): {
  renderer: Renderer<TestNodes>;
  fire: (element: TestElement, type: string, event: unknown) => void;
} {
  function detach(node: TestNode): void {
    if (node.parent) {
      const index = node.parent.children.indexOf(node);
      if (index !== -1) {
        node.parent.children.splice(index, 1);
      }
      node.parent = null;
    }
  }

  const renderer: Renderer<TestNodes> = {
    createFragment() {
      return { type: 'fragment', children: [], parent: null };
    },
    createElement(name) {
      return {
        type: 'element',
        name,
        attributes: {},
        listeners: new Map(),
        children: [],
        parent: null,
      };
    },
    createText(data) {
      return { type: 'text', data, parent: null };
    },
    createComment(data) {
      return { type: 'comment', data, parent: null };
    },
    getNodeType(node) {
      return node.type;
    },
    getText(node) {
      return node.data;
    },
    getAttribute(element, name) {
      return Object.hasOwn(element.attributes, name)
        ? (element.attributes[name] as string | null)
        : null;
    },
    setAttribute(element, name, value) {
      element.attributes[name] = value;
    },
    removeAttribute(element, name) {
      delete element.attributes[name];
    },
    hasAttribute(element, name) {
      return Object.hasOwn(element.attributes, name);
    },
    setText(node, text) {
      node.data = text;
    },
    getFirstChild(node) {
      return node.children[0] ?? null;
    },
    getLastChild(node) {
      return node.children.at(-1) ?? null;
    },
    getNextSibling(node) {
      if (!node.parent) {
        return null;
      }
      const siblings = node.parent.children;
      return siblings[siblings.indexOf(node) + 1] ?? null;
    },
    getParent(node) {
      return node.parent;
    },
    insert(parent, node, anchor) {
      const nodes = node.type === 'fragment' ? node.children.splice(0) : [node];
      for (const child of nodes) {
        detach(child);
      }
      const index = anchor ? parent.children.indexOf(anchor) : -1;
      if (index === -1) {
        parent.children.push(...nodes);
      } else {
        parent.children.splice(index, 0, ...nodes);
      }
      for (const child of nodes) {
        child.parent = parent;
      }
    },
    remove(node) {
      detach(node);
    },
    addEventListener(element, type, handler) {
      let set = element.listeners.get(type);
      if (!set) {
        set = new Set();
        element.listeners.set(type, set);
      }
      set.add(handler);
    },
    removeEventListener(element, type, handler) {
      element.listeners.get(type)?.delete(handler);
    },
  };

  return {
    renderer,
    fire(element, type, event) {
      for (const handler of element.listeners.get(type) ?? []) {
        handler(event);
      }
    },
  };
}

const rect = {
  left: 0,
  top: 0,
  right: 100,
  bottom: 50,
  width: 100,
  height: 50,
};

function composeTree(renderer: Renderer<TestNodes>) {
  return {
    ...rendererCore(renderer, { rectOf: () => rect, resolveTarget }),
    ...rendererAttributes(renderer),
    ...rendererText(renderer),
    ...rendererTraversal(renderer),
    ...rendererClasses(renderer),
    ...rendererTree(renderer),
  };
}

describe('renderer platform builders', () => {
  it('derives attributes, text, containment and feedback tree edits', () => {
    const { renderer } = createTestRenderer();
    const platform = composeTree(renderer);
    const root = renderer.createElement('board');
    const child = renderer.createElement('card');
    const nested = renderer.createElement('label');
    const text = renderer.createText('Hello');

    platform.setAttribute(child, 'role', 'button');
    expect(platform.attributeOf(child, 'role')).toBe('button');
    expect(platform.attributeOf(child, 'missing')).toBeNull();
    platform.removeAttribute(child, 'role');
    expect(platform.attributeOf(child, 'role')).toBeNull();

    renderer.insert(child, nested, null);
    renderer.insert(child, text, null);
    platform.appendChild(root, child);
    platform.setAttribute(nested, 'id', 'nested');

    expect(platform.textContentOf(root)).toBe('Hello');
    expect(platform.contains(root, nested)).toBe(true);
    expect(platform.contains(nested, root)).toBe(false);
    expect(platform.descendantsWithAttribute(child, 'id')).toEqual([nested]);

    platform.addClasses(child, ['dragged', 'ghost']);
    expect(platform.attributeOf(child, 'class')).toBe('dragged ghost');
    platform.addClasses(child, ['ghost', 'extra']);
    expect(platform.attributeOf(child, 'class')).toBe('dragged ghost extra');

    platform.removeElement(child);
    expect(platform.contains(root, child)).toBe(false);
    expect(platform.contains(root, nested)).toBe(false);
    expect(platform.contains(child, nested)).toBe(true);
  });

  it('builds only the core port in rendererCore', () => {
    const { renderer } = createTestRenderer();
    const element = renderer.createElement('card');
    const platform = rendererCore(renderer, {
      rectOf: () => rect,
      resolveTarget,
    });

    expect(platform.rectOf(element)).toBe(rect);
    expect(platform.isAttached(element)).toBe(true);
    expect(platform.resolveTarget).toBe(resolveTarget);
    expect('onPointerDown' in platform).toBe(false);
    expect('attributeOf' in platform).toBe(false);
    expect('textContentOf' in platform).toBe(false);
    expect('contains' in platform).toBe(false);
    expect('addClasses' in platform).toBe(false);
    expect('appendChild' in platform).toBe(false);
  });

  it('composes with caller-supplied target-specific capabilities', () => {
    const { renderer } = createTestRenderer();
    const element = renderer.createElement('card');
    const styles: Record<string, string>[] = [];
    const layoutRectOf: LayoutRectOf<TestElement> = () => rect;
    const closest: Closest<TestElement> = () => null;
    const platform = {
      ...rendererCore(renderer, {
        rectOf: () => rect,
        isAttached: () => false,
        resolveTarget,
      }),
      ...rendererAttributes(renderer),
      layoutRectOf,
      closest,
      setStyles(_element: TestElement, next: Readonly<Record<string, string>>) {
        styles.push({ ...next });
      },
    };

    platform.setStyles(element, {
      'pointer-events': 'none',
      '--accent': 'red',
    });
    expect(styles).toEqual([{ 'pointer-events': 'none', '--accent': 'red' }]);
    expect(platform.layoutRectOf(element)).toBe(rect);
    expect(platform.closest(element, 'button')).toBeNull();
    expect(platform.isAttached(element)).toBe(false);
    expect(platform.attributeOf(element, 'missing')).toBeNull();
  });

  it('derives onPointerDown from pointerGestureOf when supplied', () => {
    const { renderer, fire } = createTestRenderer();
    const element = renderer.createElement('card');
    const handler = vi.fn();
    const pointerGestureOf: PointerGestureOf<TestElement> = (raw, target) => {
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      const data = raw as { x: number; y: number };
      return {
        pointerId: 1,
        button: 0,
        isPrimary: true,
        pointerType: 'mouse',
        point: { x: data.x, y: data.y },
        target,
        preventDefault() {},
        stopPropagation() {},
        stopImmediatePropagation() {},
        nativeEvent: raw,
      } satisfies PointerGesture<TestElement>;
    };

    const platform = rendererCore(renderer, {
      rectOf: () => rect,
      resolveTarget,
      pointerGestureOf,
    });

    const off = platform.onPointerDown(element, handler);
    fire(element, 'pointerdown', { x: 12, y: 34 });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({
      point: { x: 12, y: 34 },
      target: element,
      nativeEvent: { x: 12, y: 34 },
    });

    // Returning null ignores the raw event.
    fire(element, 'pointerdown', null);
    expect(handler).toHaveBeenCalledTimes(1);

    off();
    expect(element.listeners.get('pointerdown')?.size ?? 0).toBe(0);
  });

  it('uses an explicit onPointerDown directly', () => {
    const { renderer } = createTestRenderer();
    const element = renderer.createElement('card');
    const handler = vi.fn();
    const direct = vi.fn(() => () => {});

    const platform = rendererCore(renderer, {
      rectOf: () => rect,
      resolveTarget,
      onPointerDown: direct,
    });

    platform.onPointerDown(element, handler);
    expect(direct).toHaveBeenCalledWith(element, handler);
  });
});
