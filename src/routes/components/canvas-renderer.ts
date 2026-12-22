// A small Canvas 2D custom renderer for the demo. It implements the
// Svelte custom-renderer contract on top of a retained node tree and
// draws a tiny board layout (columns with title/cards) into a canvas.
//
// CanvasBoard.svelte composes the DnD platform from this renderer with
// `rendererCore` and the tree capability builders; the helpers exported
// here supply its target-specific capabilities (geometry, global input,
// interactive hit testing, clone/root lookup for ghost feedback).

import { createRenderer } from 'svelte/renderer';

import type {
  ActivationGesture,
  GhostClonePreparer,
  IsInteractive,
  KeyGesture,
  ListenOptions,
  LockSelection,
  PointerGesture,
  Unsubscribe,
} from '#lib/core/index.js';
import type { Rect } from '#lib/helpers/collision.js';
// The canvas demo runs in the browser, so it reuses the DOM adapter's generic
// frame/clock/timer capabilities; its own element capabilities live below.
export { requestFrame, now, scheduleTimeout } from '#lib/platforms/dom/core.js';

interface CanvasFragment {
  type: 'fragment';
  children: CanvasNode[];
  parent: CanvasElement | CanvasFragment | null;
  scene: CanvasScene | null;
}

interface CanvasElement {
  type: 'element';
  name: string;
  attributes: Record<string, unknown>;
  listeners: Map<string, Set<(event: unknown) => void>>;
  children: CanvasNode[];
  parent: CanvasElement | CanvasFragment | null;
  scene: CanvasScene | null;
}

interface CanvasText {
  type: 'text';
  data: string;
  parent: CanvasElement | CanvasFragment | null;
  scene: CanvasScene | null;
}

interface CanvasComment {
  type: 'comment';
  data: string;
  parent: CanvasElement | CanvasFragment | null;
  scene: CanvasScene | null;
}

type CanvasNode = CanvasFragment | CanvasElement | CanvasText | CanvasComment;

type CanvasNodes = {
  fragment: CanvasFragment;
  element: CanvasElement;
  text: CanvasText;
  comment: CanvasComment;
};

interface CanvasScene {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  root: CanvasFragment;
  frame: number;
  version: number;
  layoutVersion: number;
  layout: Map<CanvasElement, Rect>;
  layoutWidth: number;
  layoutHeight: number;
  layoutOriginX: number;
  layoutOriginY: number;
  disposers: Unsubscribe[];
}

const ZERO_RECT: Rect = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
};

function makeRect(
  left: number,
  top: number,
  width: number,
  height: number
): Rect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

function createFragmentNode(): CanvasFragment {
  return { type: 'fragment', children: [], parent: null, scene: null };
}

function createElementNode(name: string): CanvasElement {
  return {
    type: 'element',
    name,
    attributes: {},
    listeners: new Map(),
    children: [],
    parent: null,
    scene: null,
  };
}

function createTextNode(data: string): CanvasText {
  return { type: 'text', data, parent: null, scene: null };
}

function createCommentNode(data: string): CanvasComment {
  return { type: 'comment', data, parent: null, scene: null };
}

// ── Scene bookkeeping ──

let activeScene: CanvasScene | null = null;

function sceneOf(node: CanvasNode): CanvasScene | null {
  let current: CanvasNode | null = node;
  while (current) {
    if (current.scene) {
      return current.scene;
    }
    current = current.parent;
  }
  return null;
}

function propagateScene(node: CanvasNode, scene: CanvasScene | null): void {
  node.scene = scene;
  if (node.type === 'element' || node.type === 'fragment') {
    for (const child of node.children) {
      propagateScene(child, scene);
    }
  }
}

function scheduleDraw(scene: CanvasScene): void {
  if (scene.frame) {
    return;
  }
  scene.frame = requestAnimationFrame(() => {
    scene.frame = 0;
    drawScene(scene);
  });
}

function invalidate(node: CanvasNode | null | undefined): void {
  if (!node) {
    return;
  }
  const scene = sceneOf(node);
  if (!scene) {
    return;
  }
  scene.version++;
  scheduleDraw(scene);
}

// ── Attributes and styles ──

function attributeString(element: CanvasElement, name: string): string {
  const value = element.attributes[name];
  return value === undefined || value === null ? '' : String(value);
}

function hasClass(element: CanvasElement, name: string): boolean {
  return attributeString(element, 'class')
    .split(/\s+/)
    .filter(Boolean)
    .includes(name);
}

function styleValues(element: CanvasElement): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of attributeString(element, 'style').split(';')) {
    const separator = part.indexOf(':');
    if (separator === -1) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    if (name) {
      result[name] = part.slice(separator + 1).trim();
    }
  }
  return result;
}

function isFixed(element: CanvasElement): boolean {
  return styleValues(element).position === 'fixed';
}

function isPointerEventsNone(element: CanvasElement): boolean {
  return styleValues(element)['pointer-events'] === 'none';
}

function parsePx(value: string | undefined, fallback = 0): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseTranslate(style: Record<string, string>): {
  x: number;
  y: number;
} {
  let x = 0;
  let y = 0;
  const transform = style.transform;
  if (transform) {
    const match =
      /translate3d\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/.exec(transform) ??
      /translate\(\s*(-?[\d.]+)px\s*,\s*(-?[\d.]+)px/.exec(transform);
    if (match) {
      x += Number.parseFloat(match[1]);
      y += Number.parseFloat(match[2]);
    }
  }
  const translate = style.translate;
  if (translate && translate !== 'none') {
    const match = /(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/.exec(translate);
    if (match) {
      x += Number.parseFloat(match[1]);
      y += match[2] ? Number.parseFloat(match[2]) : 0;
    }
  }
  return { x, y };
}

function textContentOf(node: CanvasNode): string {
  if (node.type === 'text') {
    return node.data;
  }
  if (node.type === 'element' || node.type === 'fragment') {
    return node.children.map(textContentOf).join('');
  }
  return '';
}

// ── Layout ──

function collectFixedElements(node: CanvasNode, result: CanvasElement[]): void {
  if (node.type === 'element' && isFixed(node)) {
    result.push(node);
    return;
  }
  if (node.type === 'element' || node.type === 'fragment') {
    for (const child of node.children) {
      collectFixedElements(child, result);
    }
  }
}

function layoutElement(
  scene: CanvasScene,
  element: CanvasElement,
  rect: Rect,
  fixed: CanvasElement[]
): void {
  if (isFixed(element)) {
    fixed.push(element);
    return;
  }
  scene.layout.set(element, rect);
  if (element.name === 'board') {
    layoutBoard(scene, element, rect, fixed);
  } else if (element.name === 'column') {
    layoutColumn(scene, element, rect, fixed);
  }
}

function layoutBoard(
  scene: CanvasScene,
  board: CanvasElement,
  rect: Rect,
  fixed: CanvasElement[]
): void {
  const padding = 16;
  const gap = 16;
  const columns = board.children.filter(
    (child): child is CanvasElement =>
      child.type === 'element' && child.name === 'column' && !isFixed(child)
  );
  if (columns.length === 0) {
    return;
  }
  const columnWidth =
    (rect.width - padding * 2 - gap * (columns.length - 1)) / columns.length;
  const columnHeight = rect.height - padding * 2;
  columns.forEach((column, index) => {
    const left = rect.left + padding + index * (columnWidth + gap);
    layoutElement(
      scene,
      column,
      makeRect(left, rect.top + padding, columnWidth, columnHeight),
      fixed
    );
  });
}

function layoutColumn(
  scene: CanvasScene,
  column: CanvasElement,
  rect: Rect,
  fixed: CanvasElement[]
): void {
  const padding = 14;
  const titleHeight = 22;
  const cardGap = 10;
  const contentWidth = Math.max(0, rect.width - padding * 2);
  let top = rect.top + padding;
  let titleSeen = false;
  for (const child of column.children) {
    if (child.type !== 'element' || isFixed(child)) {
      continue;
    }
    if (child.name === 'title' && !titleSeen) {
      titleSeen = true;
      layoutElement(
        scene,
        child,
        makeRect(rect.left + padding, top, contentWidth, titleHeight),
        fixed
      );
      top += titleHeight + cardGap;
    } else if (child.name === 'card' || child.name === 'empty') {
      const height = child.name === 'card' ? 46 : 64;
      layoutElement(
        scene,
        child,
        makeRect(rect.left + padding, top, contentWidth, height),
        fixed
      );
      top += height + cardGap;
    }
  }
}

function layoutFixedElement(
  scene: CanvasScene,
  element: CanvasElement,
  canvasRect: DOMRect
): void {
  const style = styleValues(element);
  const width = parsePx(style.width, 0);
  const height = parsePx(style.height, 0);
  const left = parsePx(style.left, 0);
  const top = parsePx(style.top, 0);
  const translate = parseTranslate(style);
  scene.layout.set(
    element,
    makeRect(
      left + translate.x - canvasRect.left,
      top + translate.y - canvasRect.top,
      width,
      height
    )
  );
}

function ensureLayout(scene: CanvasScene, canvasRect: DOMRect): void {
  const width = scene.canvas.clientWidth || scene.canvas.width || 640;
  const height = scene.canvas.clientHeight || scene.canvas.height || 340;
  if (
    scene.layoutVersion === scene.version &&
    scene.layoutWidth === width &&
    scene.layoutHeight === height &&
    scene.layoutOriginX === canvasRect.left &&
    scene.layoutOriginY === canvasRect.top
  ) {
    return;
  }
  scene.layout.clear();
  scene.layoutVersion = scene.version;
  scene.layoutWidth = width;
  scene.layoutHeight = height;
  scene.layoutOriginX = canvasRect.left;
  scene.layoutOriginY = canvasRect.top;

  const fixed: CanvasElement[] = [];
  collectFixedElements(scene.root, fixed);
  for (const child of scene.root.children) {
    if (child.type === 'element') {
      layoutElement(scene, child, makeRect(0, 0, width, height), fixed);
    }
  }
  for (const element of fixed) {
    layoutFixedElement(scene, element, canvasRect);
  }
}

// ── Drawing ──

interface Palette {
  columnBg: string;
  columnBorder: string;
  columnOverBg: string;
  columnOverBorder: string;
  cardBg: string;
  cardBorder: string;
  text: string;
  muted: string;
  placeholder: string;
  ghostShadow: string;
}

function paletteFor(dark: boolean): Palette {
  return dark
    ? {
        columnBg: '#171717',
        columnBorder: '#404040',
        columnOverBg: '#262626',
        columnOverBorder: '#e5e5e5',
        cardBg: '#262626',
        cardBorder: '#404040',
        text: '#f5f5f5',
        muted: '#a3a3a3',
        placeholder: '#737373',
        ghostShadow: 'rgba(0, 0, 0, 0.5)',
      }
    : {
        columnBg: '#f5f5f5',
        columnBorder: '#d4d4d4',
        columnOverBg: '#e5e5e5',
        columnOverBorder: '#171717',
        cardBg: '#ffffff',
        cardBorder: '#e5e5e5',
        text: '#171717',
        muted: '#737373',
        placeholder: '#a3a3a3',
        ghostShadow: 'rgba(0, 0, 0, 0.18)',
      };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawScene(scene: CanvasScene): void {
  const { canvas, ctx } = scene;
  const canvasRect = canvas.getBoundingClientRect();
  const width = canvas.clientWidth || canvas.width || 640;
  const height = canvas.clientHeight || canvas.height || 340;
  const dpr = window.devicePixelRatio || 1;
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  ensureLayout(scene, canvasRect);
  const palette = paletteFor(
    document.documentElement.classList.contains('dark')
  );

  const drawNode = (node: CanvasNode): void => {
    if (node.type === 'element' && !isFixed(node)) {
      drawElement(node, false);
    } else if (node.type === 'fragment') {
      for (const child of node.children) {
        drawNode(child);
      }
    }
  };

  const drawElement = (element: CanvasElement, fixed: boolean): void => {
    const rect = scene.layout.get(element) ?? ZERO_RECT;
    switch (element.name) {
      case 'board':
        for (const child of element.children) {
          drawNode(child);
        }
        return;
      case 'column': {
        const over = hasClass(element, 'over');
        roundedRectPath(ctx, rect.left, rect.top, rect.width, rect.height, 10);
        ctx.fillStyle = over ? palette.columnOverBg : palette.columnBg;
        ctx.fill();
        ctx.lineWidth = over ? 2 : 1;
        ctx.strokeStyle = over
          ? palette.columnOverBorder
          : palette.columnBorder;
        ctx.stroke();
        for (const child of element.children) {
          if (child.type === 'element' && !isFixed(child)) {
            drawElement(child, false);
          }
        }
        return;
      }
      case 'title':
        ctx.fillStyle = palette.text;
        ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          textContentOf(element),
          rect.left,
          rect.top + rect.height / 2
        );
        return;
      case 'empty': {
        ctx.save();
        roundedRectPath(ctx, rect.left, rect.top, rect.width, rect.height, 8);
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = palette.placeholder;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = palette.muted;
        ctx.font = '13px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          textContentOf(element),
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        );
        ctx.restore();
        return;
      }
      case 'card': {
        const opacity = !fixed && hasClass(element, 'dragging') ? 0.35 : 1;
        ctx.save();
        ctx.globalAlpha = opacity;
        if (fixed) {
          ctx.shadowColor = palette.ghostShadow;
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 5;
        }
        roundedRectPath(ctx, rect.left, rect.top, rect.width, rect.height, 8);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.lineWidth = 1;
        ctx.strokeStyle = palette.cardBorder;
        ctx.stroke();
        ctx.fillStyle = palette.text;
        ctx.font = '14px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          textContentOf(element),
          rect.left + 14,
          rect.top + rect.height / 2
        );
        ctx.restore();
        return;
      }
      default:
        for (const child of element.children) {
          drawNode(child);
        }
    }
  };

  drawNode(scene.root);

  const fixed: CanvasElement[] = [];
  collectFixedElements(scene.root, fixed);
  for (const element of fixed) {
    drawElement(element, true);
  }
}

// ── Hit testing and input ──

function elementParent(element: CanvasElement): CanvasElement | null {
  let parent = element.parent;
  while (parent) {
    if (parent.type === 'element') {
      return parent;
    }
    parent = parent.parent;
  }
  return null;
}

function hitTestNode(
  scene: CanvasScene,
  node: CanvasNode,
  x: number,
  y: number
): CanvasElement | null {
  if (node.type === 'text' || node.type === 'comment') {
    return null;
  }
  if (node.type === 'element' && isPointerEventsNone(node)) {
    return null;
  }
  for (let i = node.children.length - 1; i >= 0; i--) {
    const hit = hitTestNode(scene, node.children[i], x, y);
    if (hit) {
      return hit;
    }
  }
  if (node.type === 'element') {
    const rect = scene.layout.get(node);
    if (
      rect &&
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    ) {
      return node;
    }
  }
  return null;
}

function hitTest(
  scene: CanvasScene,
  clientX: number,
  clientY: number
): CanvasElement | null {
  const canvasRect = scene.canvas.getBoundingClientRect();
  ensureLayout(scene, canvasRect);
  const x = clientX - canvasRect.left;
  const y = clientY - canvasRect.top;

  const fixed: CanvasElement[] = [];
  collectFixedElements(scene.root, fixed);
  for (let i = fixed.length - 1; i >= 0; i--) {
    const hit = hitTestNode(scene, fixed[i], x, y);
    if (hit) {
      return hit;
    }
  }
  return hitTestNode(scene, scene.root, x, y);
}

function findRootElement(scene: CanvasScene): CanvasElement | null {
  for (const child of scene.root.children) {
    if (child.type === 'element') {
      return child;
    }
  }
  return null;
}

export function isAttached(element: CanvasElement): boolean {
  let node: CanvasNode = element;
  while (node.parent) {
    node = node.parent;
  }
  return node.type === 'fragment' && node.scene !== null;
}

function cloneElementNode(node: CanvasElement): CanvasElement {
  const clone = createElementNode(node.name);
  clone.attributes = { ...node.attributes };
  clone.children = node.children.map(cloneSubtree);
  for (const child of clone.children) {
    child.parent = clone;
  }
  return clone;
}

function cloneSubtree(node: CanvasNode): CanvasNode {
  if (node.type === 'element') {
    return cloneElementNode(node);
  }
  if (node.type === 'fragment') {
    const clone = createFragmentNode();
    clone.children = node.children.map(cloneSubtree);
    for (const child of clone.children) {
      child.parent = clone;
    }
    return clone;
  }
  if (node.type === 'text') {
    return createTextNode(node.data);
  }
  return createCommentNode(node.data);
}

function isInteractiveElement(element: CanvasElement): boolean {
  switch (element.name) {
    case 'button':
    case 'input':
    case 'textarea':
    case 'select':
    case 'option':
    case 'label':
      return true;
    case 'a':
      return Object.hasOwn(element.attributes, 'href');
    default:
      return (
        Object.hasOwn(element.attributes, 'contenteditable') &&
        attributeString(element, 'contenteditable') !== 'false'
      );
  }
}

export const isInteractive: IsInteractive<CanvasElement> = (
  target,
  boundary
) => {
  let interactive = false;
  for (
    let current: CanvasElement | null = target;
    current;
    current = elementParent(current)
  ) {
    if (current === boundary) {
      return interactive;
    }
    if (isInteractiveElement(current)) {
      interactive = true;
    }
  }
  return false;
};

function rawEvent(raw: unknown): {
  pointerId: number;
  button: number;
  isPrimary: boolean;
  pointerType: string;
  clientX: number;
  clientY: number;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
} | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const event = raw as {
    pointerId?: number;
    button?: number;
    isPrimary?: boolean;
    pointerType?: unknown;
    clientX?: unknown;
    clientY?: unknown;
    preventDefault?: unknown;
    stopPropagation?: unknown;
    stopImmediatePropagation?: unknown;
  };
  if (
    typeof event.clientX !== 'number' ||
    typeof event.clientY !== 'number' ||
    typeof event.preventDefault !== 'function' ||
    typeof event.stopPropagation !== 'function' ||
    typeof event.stopImmediatePropagation !== 'function'
  ) {
    return null;
  }
  const preventDefault = event.preventDefault as () => void;
  const stopPropagation = event.stopPropagation as () => void;
  const stopImmediatePropagation = event.stopImmediatePropagation as () => void;
  return {
    pointerId: event.pointerId ?? 1,
    button: event.button ?? 0,
    isPrimary: event.isPrimary ?? true,
    pointerType: typeof event.pointerType === 'string' ? event.pointerType : '',
    clientX: event.clientX,
    clientY: event.clientY,
    preventDefault: () => preventDefault.call(raw),
    stopPropagation: () => stopPropagation.call(raw),
    stopImmediatePropagation: () => stopImmediatePropagation.call(raw),
  };
}

export function pointerGestureOf(
  raw: unknown,
  element: CanvasElement
): PointerGesture<CanvasElement> | null {
  const event = rawEvent(raw);
  if (!event) {
    return null;
  }
  const scene = sceneOf(element);
  const target =
    (scene ? hitTest(scene, event.clientX, event.clientY) : null) ?? element;
  return {
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    pointerType: event.pointerType,
    point: { x: event.clientX, y: event.clientY },
    target,
    preventDefault: event.preventDefault,
    stopPropagation: event.stopPropagation,
    stopImmediatePropagation: event.stopImmediatePropagation,
    nativeEvent: raw,
  };
}

function toGlobalPointerGesture(
  raw: unknown
): PointerGesture<CanvasElement> | null {
  const event = rawEvent(raw);
  if (!event) {
    return null;
  }
  return {
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    pointerType: event.pointerType,
    point: { x: event.clientX, y: event.clientY },
    target: null,
    preventDefault: event.preventDefault,
    stopPropagation: event.stopPropagation,
    stopImmediatePropagation: event.stopImmediatePropagation,
    nativeEvent: raw,
  };
}

function subscribePointer(
  type: string,
  handler: (gesture: PointerGesture<CanvasElement>) => void
): Unsubscribe {
  const listener = (event: Event) => {
    const gesture = toGlobalPointerGesture(event);
    if (gesture) {
      handler(gesture);
    }
  };
  window.addEventListener(type, listener);
  return () => window.removeEventListener(type, listener);
}

export function onPointerMove(
  handler: (gesture: PointerGesture<CanvasElement>) => void
): Unsubscribe {
  return subscribePointer('pointermove', handler);
}

export function onPointerUp(
  handler: (gesture: PointerGesture<CanvasElement>) => void
): Unsubscribe {
  return subscribePointer('pointerup', handler);
}

export function onPointerCancel(
  handler: (gesture: PointerGesture<CanvasElement>) => void
): Unsubscribe {
  return subscribePointer('pointercancel', handler);
}

function toActivationGesture(raw: unknown): ActivationGesture | null {
  const event = rawEvent(raw);
  if (!event) {
    return null;
  }
  return {
    preventDefault: event.preventDefault,
    stopPropagation: event.stopPropagation,
    stopImmediatePropagation: event.stopImmediatePropagation,
    nativeEvent: raw,
  };
}

function subscribeActivation(
  type: string,
  handler: (gesture: ActivationGesture) => void,
  options?: ListenOptions
): Unsubscribe {
  const listener = (event: Event) => {
    const gesture = toActivationGesture(event);
    if (gesture) {
      handler(gesture);
    }
  };
  const capture = options?.capture;
  window.addEventListener(type, listener, { capture });
  return () => window.removeEventListener(type, listener, { capture });
}

export function onContextMenu(
  handler: (gesture: ActivationGesture) => void
): Unsubscribe {
  return subscribeActivation('contextmenu', handler);
}

export function onClick(
  handler: (gesture: ActivationGesture) => void,
  options?: ListenOptions
): Unsubscribe {
  return subscribeActivation('click', handler, options);
}

export function onScroll(
  handler: (gesture: ActivationGesture) => void
): Unsubscribe {
  return subscribeActivation('scroll', handler, { capture: true });
}

export function onKeyDown(
  handler: (gesture: KeyGesture<CanvasElement>) => void,
  options?: ListenOptions
): Unsubscribe {
  const listener = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    handler({
      key: keyEvent.key,
      shiftKey: keyEvent.shiftKey,
      repeat: keyEvent.repeat,
      target: null,
      preventDefault: () => keyEvent.preventDefault(),
      stopPropagation: () => keyEvent.stopPropagation(),
      stopImmediatePropagation: () => keyEvent.stopImmediatePropagation(),
      nativeEvent: keyEvent,
    });
  };
  window.addEventListener('keydown', listener, options);
  return () => window.removeEventListener('keydown', listener, options);
}

function installSceneInput(scene: CanvasScene): void {
  const { canvas } = scene;
  const onPointerDown = (event: PointerEvent) => {
    activeScene = scene;
    const target = hitTest(scene, event.clientX, event.clientY);
    if (!target) {
      return;
    }
    let current: CanvasElement | null = target;
    while (current) {
      const listeners = current.listeners.get('pointerdown');
      if (listeners) {
        for (const listener of [...listeners]) {
          listener(event);
        }
      }
      current = elementParent(current);
    }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  scene.disposers.push(() =>
    canvas.removeEventListener('pointerdown', onPointerDown)
  );

  const resizeObserver = new ResizeObserver(() => {
    scene.version++;
    scheduleDraw(scene);
  });
  resizeObserver.observe(canvas);
  scene.disposers.push(() => resizeObserver.disconnect());

  const themeObserver = new MutationObserver(() => scheduleDraw(scene));
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  scene.disposers.push(() => themeObserver.disconnect());
}

// ── Renderer ──

const renderer = createRenderer<CanvasNodes>({
  createFragment() {
    return createFragmentNode();
  },
  createElement(name) {
    return createElementNode(name);
  },
  createText(data) {
    return createTextNode(data);
  },
  createComment(data) {
    return createCommentNode(data);
  },
  getNodeType(node) {
    return node.type;
  },
  getText(node) {
    return node.data;
  },
  setText(node, text) {
    node.data = text;
    invalidate(node);
  },
  getAttribute(element, name) {
    return Object.hasOwn(element.attributes, name)
      ? (element.attributes[name] as string | null)
      : null;
  },
  setAttribute(element, name, value) {
    element.attributes[name] = value;
    invalidate(element);
  },
  removeAttribute(element, name) {
    delete element.attributes[name];
    invalidate(element);
  },
  hasAttribute(element, name) {
    return Object.hasOwn(element.attributes, name);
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
      const oldParent = child.parent;
      if (oldParent) {
        const index = oldParent.children.indexOf(child);
        if (index !== -1) {
          oldParent.children.splice(index, 1);
        }
      }
    }
    const index = anchor ? parent.children.indexOf(anchor) : -1;
    if (index === -1) {
      parent.children.push(...nodes);
    } else {
      parent.children.splice(index, 0, ...nodes);
    }
    const parentScene = parent.scene ?? sceneOf(parent);
    for (const child of nodes) {
      child.parent = parent;
      propagateScene(child, parentScene);
    }
    invalidate(parent);
  },
  remove(node) {
    const parent = node.parent;
    if (!parent) {
      return;
    }
    const index = parent.children.indexOf(node);
    if (index !== -1) {
      parent.children.splice(index, 1);
    }
    node.parent = null;
    invalidate(parent);
    propagateScene(node, null);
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
  embed({ host, parent }) {
    if (host !== null) {
      throw new Error('The canvas renderer can only be used inside the DOM');
    }
    const canvas =
      parent instanceof HTMLCanvasElement
        ? parent
        : document.createElement('canvas');
    if (!(parent instanceof HTMLCanvasElement)) {
      canvas.width = 640;
      canvas.height = 340;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable');
    }
    const root = createFragmentNode();
    const scene: CanvasScene = {
      canvas,
      ctx,
      root,
      frame: 0,
      version: 0,
      layoutVersion: -1,
      layout: new Map(),
      layoutWidth: 0,
      layoutHeight: 0,
      layoutOriginX: Number.NaN,
      layoutOriginY: Number.NaN,
      disposers: [],
    };
    root.scene = scene;
    activeScene = scene;
    installSceneInput(scene);
    scheduleDraw(scene);
    return {
      node: canvas === parent ? undefined : canvas,
      container: root,
      destroy() {
        if (scene.frame) {
          cancelAnimationFrame(scene.frame);
        }
        scene.frame = 0;
        for (const dispose of scene.disposers.splice(0)) {
          dispose();
        }
        scene.layout.clear();
        if (activeScene === scene) {
          activeScene = null;
        }
      },
    };
  },
});

export default renderer;

export function rectOf(element: CanvasElement): Rect {
  const scene = sceneOf(element);
  if (!scene) {
    return ZERO_RECT;
  }
  const canvasRect = scene.canvas.getBoundingClientRect();
  ensureLayout(scene, canvasRect);
  const local = scene.layout.get(element) ?? ZERO_RECT;
  return {
    left: canvasRect.left + local.left,
    top: canvasRect.top + local.top,
    right: canvasRect.left + local.right,
    bottom: canvasRect.top + local.bottom,
    width: local.width,
    height: local.height,
  };
}

function isMissingPointerError(error: unknown): boolean {
  return (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
  );
}

export function capturePointer(
  element: CanvasElement,
  pointerId: number
): void {
  const canvas = sceneOf(element)?.canvas;
  if (!canvas) {
    return;
  }
  try {
    canvas.setPointerCapture(pointerId);
  } catch (error) {
    // Match the DOM adapter contract: synthetic/finished pointers have no
    // active capture, while unexpected failures still propagate.
    if (!isMissingPointerError(error)) {
      throw error;
    }
  }
}

export function releasePointerCapture(
  element: CanvasElement,
  pointerId: number
): void {
  const canvas = sceneOf(element)?.canvas;
  if (!canvas?.hasPointerCapture(pointerId)) {
    return;
  }
  try {
    canvas.releasePointerCapture(pointerId);
  } catch (error) {
    if (!isMissingPointerError(error)) {
      throw error;
    }
  }
}

/** Locks selection on a canvas element by marking its `user-select` attribute. */
export const lockSelection: LockSelection<CanvasElement> = (element) => {
  const previous = Object.hasOwn(element.attributes, 'user-select')
    ? attributeString(element, 'user-select')
    : null;
  renderer.setAttribute(element, 'user-select', 'none');
  let active = true;
  return () => {
    if (!active) {
      return;
    }
    active = false;
    if (attributeString(element, 'user-select') === 'none') {
      if (previous === null) {
        renderer.removeAttribute(element, 'user-select');
      } else {
        renderer.setAttribute(element, 'user-select', previous);
      }
    }
  };
};

function setStyles(
  element: CanvasElement,
  styles: Readonly<Record<string, string>>
): void {
  const values = { ...styleValues(element), ...styles };
  renderer.setAttribute(
    element,
    'style',
    Object.entries(values)
      .map(([name, value]) => `${name}:${value}`)
      .join(';')
  );
}

/**
 * Translates a canvas element from its layout position; fixed elements are
 * laid out from their inline styles, so this updates the same `translate`
 * property the layout reader consumes.
 */
export function translateElement(
  element: CanvasElement,
  x: number,
  y: number
): void {
  setStyles(element, { translate: `${x}px ${y}px` });
}

function stripIds(node: CanvasNode): void {
  if (node.type === 'element') {
    renderer.removeAttribute(node, 'id');
    for (const child of node.children) {
      stripIds(child);
    }
  } else if (node.type === 'fragment') {
    for (const child of node.children) {
      stripIds(child);
    }
  }
}

/**
 * Canvas-specific ghost clone preparation: makes the clone a fixed canvas
 * element sized to the source shape, marks it hidden from assistive
 * technology and strips duplicate ids.
 */
export const prepareGhostClone: GhostClonePreparer<CanvasElement> = (
  element,
  shape
) => {
  stripIds(element);
  renderer.setAttribute(element, 'aria-hidden', 'true');
  setStyles(element, {
    position: 'fixed',
    left: '0',
    top: '0',
    margin: '0',
    'box-sizing': 'border-box',
    width: `${shape.width}px`,
    height: `${shape.height}px`,
    transform: 'none',
    transition: 'none',
    'pointer-events': 'none',
    'z-index': '9999',
  });
  return rectOf(element);
};

export function cloneElement(element: CanvasElement): CanvasElement {
  return cloneElementNode(element);
}

export function rootElement(): CanvasElement {
  if (!activeScene) {
    throw new Error(
      '@x0k/svelte-dnd: canvas root element is unavailable (no active scene)'
    );
  }
  const root = findRootElement(activeScene);
  if (!root) {
    throw new Error(
      '@x0k/svelte-dnd: canvas root element is unavailable (scene has no root element)'
    );
  }
  return root;
}
