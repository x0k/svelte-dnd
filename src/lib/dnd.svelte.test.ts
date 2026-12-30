import { flushSync, tick } from 'svelte';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { subscribeHandles } from './core/handles.js';
import { collisions, resolveTarget } from './core/index.js';
import {
  accepts,
  createDnd,
  itemType,
  createDraggable,
  createDroppable,
  currentPointOf,
  payloadOf,
  deltaOf,
  drag,
  dragAndDrop,
  dragHandle,
  draggables,
  drop,
  droppables,
  elementOf,
  handleOf,
  handlesOf,
  isDisabled,
  isDragged,
  inspectDnd,
  isOver,
  moveDrag,
  operation,
  operations,
  platformOf,
  positionOf,
  refreshDrag,
  shapeOf,
  sourceOf,
  startDrag,
  status,
  stopDrag,
  subscribe,
  targetOf,
  targetIdOf,
  updateShape,
} from './core/index.js';
import { closestCenter, rectIntersection } from './helpers/collision.js';
import {
  restrictToAxis,
  restrictToBounds,
  snapToGrid,
  type DragModifier,
} from './helpers/modifiers.js';
import { createAnnouncer } from './platforms/dom/announcer.js';
import * as dom from './platforms/dom/core.js';
import {
  createGhostClonePreparer,
  prepareGhostClone,
} from './platforms/dom/ghost.js';
import { layoutRectOf } from './platforms/dom/layout.js';

const platform = {
  ...dom,
  layoutRectOf,
  prepareGhostClone: prepareGhostClone,
  createAnnouncer,
};
type DomPlatform = typeof platform;

import type {
  Dnd,
  DragMatchPredicate,
  DraggableOptions,
  Draggable,
  DndPlugin,
  DroppableOptions,
  GhostClonePreparer,
  NativeEvent,
  Platform,
  TargetResolver,
} from './core/index.js';
import { autoscroll, autoscrollSpeed } from './plugins/autoscroll/index.js';
import { dragScrollWheel } from './plugins/drag-scroll-wheel.svelte.js';
import { dragScroll } from './plugins/drag-scroll.svelte.js';
import { dragState } from './plugins/drag-state.svelte.js';
import { ghost } from './plugins/ghost.svelte.js';
import {
  keyboardAnnouncements,
  keyboardSensor,
  pointerNavigation,
  type KeyboardAnnouncementStrategy,
  type KeyboardMessages,
} from './plugins/keyboard-sensor/index.js';
import { layoutChange } from './plugins/layout-change.svelte.js';
import {
  clickSuppression,
  pointerSensor,
  selectionLock,
  touchPointer,
  type ClickSuppressionStrategy,
  type SelectionLockStrategy,
  type TouchPointerStrategy,
} from './plugins/pointer-sensor/index.js';

interface Item {
  value: number;
}

function fire(
  el: Element | Window,
  type: string,
  x: number,
  y: number,
  pointerId = 1,
  pointerType = 'mouse'
) {
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerId,
      isPrimary: true,
      pointerType,
    })
  );
}

/** Flush pointer moves through the sensor's rAF coalescing. */
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function moveWindow(
  x: number,
  y: number,
  pointerId = 1,
  pointerType = 'mouse'
) {
  fire(window, 'pointermove', x, y, pointerId, pointerType);
  await nextFrame();
}

function fireKey(el: Element, key: string, init: KeyboardEventInit = {}) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init })
  );
}

function setup(
  plugins: DndPlugin<Item, DomPlatform>[] = [],
  droppableOptions: Omit<
    DroppableOptions<Item, Item, Item, DomPlatform>,
    'id'
  > = {},
  dndPlatform: DomPlatform = platform
) {
  const dnd = createDnd({
    resolveTarget,
    platform: dndPlatform,
    plugins,
  });
  const sourceEl = document.createElement('div');
  const targetEl = document.createElement('div');
  sourceEl.style.cssText =
    'position:absolute;left:0;top:0;width:50px;height:50px;';
  targetEl.style.cssText =
    'position:absolute;left:200px;top:200px;width:100px;height:100px;';
  document.body.append(sourceEl, targetEl);

  const draggable = createDraggable(dnd, {
    id: 'src',
    data: () => ({ value: 42 }),
  });
  const droppable = createDroppable<Item, Item, Item, DomPlatform>(dnd, {
    id: 'dst',
    ...droppableOptions,
  });
  const detachSource = drag(draggable)(sourceEl) as () => void;
  const detachTarget = drop(droppable)(targetEl) as () => void;

  const dispose = () => {
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  };

  return {
    dnd,
    draggable,
    droppable,
    sourceEl,
    targetEl,
    detachSource,
    detachTarget,
    dispose,
  };
}

describe('dnd', () => {
  it('should run full lifecycle: start → over → drop', async () => {
    const events: string[] = [];
    const entered: unknown[] = [];
    let dropped: unknown;
    let finishReason: string | undefined;

    const { dnd, droppable, sourceEl, dispose } = setup([pointerSensor()], {
      onEnter: ({ draggable }) => {
        entered.push(payloadOf(draggable));
        events.push('enter');
      },
      onDrop: ({ data: droppedData }) => {
        dropped = droppedData;
        events.push('drop');
      },
    });

    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });

    expect(status(dnd)).toBe('idle');

    fire(sourceEl, 'pointerdown', 10, 10);
    expect(status(dnd)).toBe('idle');

    await moveWindow(12, 12);
    expect(status(dnd)).toBe('idle');

    await moveWindow(40, 40);
    expect(status(dnd)).toBe('dragging');

    await moveWindow(250, 250);
    expect(events).toEqual(['enter']);
    const op = operation(dnd)!;
    expect(isOver(droppable)).toBe(true);
    expect(deltaOf(op)).toEqual({ x: 210, y: 210 });

    fire(window, 'pointerup', 250, 250);
    expect(finishReason).toBe('drop');
    expect(events).toEqual(['enter', 'drop']);
    expect(dropped).toEqual({ value: 42 });
    expect(status(dnd)).toBe('idle');
    expect(operations(dnd).size).toBe(0);
    expect(isOver(droppable)).toBe(false);

    dispose();
  });

  it('should cancel on Escape', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(status(dnd)).toBe('dragging');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(reason).toBe('cancel');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should respect activation threshold', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ threshold: 8 })]);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(14, 14);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 14, 14);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should read pointer sensor getter options on every gesture', async () => {
    let threshold = $state(8);
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({
        get threshold() {
          return threshold;
        },
      }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(14, 14);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 14, 14);

    threshold = 2;
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(14, 14);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 14, 14);
    dispose();
  });

  it('should support handles and ignore interactive elements', async () => {
    const { dnd, draggable, sourceEl, dispose } = setup([pointerSensor()]);
    const handleEl = document.createElement('span');
    sourceEl.appendChild(handleEl);
    dragHandle(draggable)(handleEl);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    const button = document.createElement('button');
    sourceEl.appendChild(button);

    fire(button, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');

    fire(handleEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should support multiple handles', async () => {
    const { dnd, draggable, sourceEl, dispose } = setup([pointerSensor()]);
    const handleA = document.createElement('span');
    const handleB = document.createElement('span');
    sourceEl.append(handleA, handleB);
    const detachA = dragHandle(draggable)(handleA) as () => void;
    const detachB = dragHandle(draggable)(handleB) as () => void;
    expect([...handlesOf(draggable)]).toEqual([handleA, handleB]);
    expect(handleOf(draggable)).toBe(handleA);

    // Outside both handles: no drag.
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    // The second handle activates too.
    fire(handleB, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);

    // Detaching one handle leaves the other functional.
    detachA();
    expect([...handlesOf(draggable)]).toEqual([handleB]);
    fire(handleA, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    // Handle reads stay reactive across in-place set mutations.
    const seenHandles: (Element | undefined)[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seenHandles.push(handleOf(draggable));
      });
    });
    await tick();
    expect(seenHandles).toEqual([handleB]);
    detachB();
    await tick();
    expect(seenHandles).toEqual([handleB, undefined]);
    stop();

    dispose();
  });

  it('should start drags from handles outside the draggable subtree, including late-attached ones', async () => {
    const { dnd, draggable, sourceEl, dispose } = setup([pointerSensor()]);
    const handleEl = document.createElement('span');
    handleEl.style.touchAction = 'pan-y';
    document.body.appendChild(handleEl);

    const detachHandle = dragHandle(draggable)(handleEl) as () => void;
    // Binding does not override the consumer's touch-action; touch
    // scrolling stays possible until a touch drag actually activates.
    expect(handleEl.style.touchAction).toBe('pan-y');

    fire(handleEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');

    // While a handle exists, the draggable body alone does not start drags.
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    // Consumer touch-action changes made while bound survive detach.
    handleEl.style.touchAction = 'auto';
    detachHandle();
    expect(handleEl.style.touchAction).toBe('auto');
    expect([...handlesOf(draggable)]).toEqual([]);

    // The detached handle no longer starts drags; the body works again.
    fire(handleEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);

    handleEl.remove();
    dispose();
  });

  it('should suppress only the click following a completed drop', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ clickSuppression: clickSuppression() }),
    ]);
    const clicks: string[] = [];
    const onClick = () => clicks.push('click');
    document.body.addEventListener('click', onClick);
    const fireClick = () =>
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const startDragViaPointer = async () => {
      fire(sourceEl, 'pointerdown', 10, 10);
      await moveWindow(80, 80);
      expect(status(dnd)).toBe('dragging');
    };

    // Drop: the following click is suppressed exactly once, even when the
    // browser dispatches it in a later task than timer-zero callbacks.
    await startDragViaPointer();
    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireClick();
    expect(clicks).toEqual([]);
    fireClick();
    expect(clicks).toEqual(['click']);

    // Cancel (Escape): no click follows, so nothing may be suppressed.
    await startDragViaPointer();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(status(dnd)).toBe('idle');
    fireClick();
    expect(clicks).toEqual(['click', 'click']);

    document.body.removeEventListener('click', onClick);
    dispose();
  });

  it('should not suppress clicks after disposal or once suppression times out', async () => {
    const clicks: string[] = [];
    const onClick = () => clicks.push('click');
    document.body.addEventListener('click', onClick);
    const fireClick = () =>
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const dropViaPointer = async (sourceEl: HTMLElement) => {
      fire(sourceEl, 'pointerdown', 10, 10);
      await moveWindow(80, 80);
      fire(window, 'pointerup', 80, 80);
    };

    // Disposal clears a pending suppression.
    const first = setup([
      pointerSensor({ clickSuppression: clickSuppression() }),
    ]);
    await dropViaPointer(first.sourceEl);
    first.dispose();
    fireClick();
    expect(clicks).toEqual(['click']);

    // A pending suppression expires after its bounded window if no click
    // followed, so a later unrelated click passes through.
    const second = setup([
      pointerSensor({ clickSuppression: clickSuppression() }),
    ]);
    await dropViaPointer(second.sourceEl);
    await new Promise((resolve) => setTimeout(resolve, 150));
    fireClick();
    expect(clicks).toEqual(['click', 'click']);

    document.body.removeEventListener('click', onClick);
    second.dispose();
  });

  it('should suppress overlapping post-drop clicks independently', async () => {
    const clicks: string[] = [];
    const onClick = () => clicks.push('click');
    document.body.addEventListener('click', onClick);
    const fireClick = () =>
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const { sourceEl, dispose } = setup([
      pointerSensor({ clickSuppression: clickSuppression() }),
    ]);
    const dropOnce = async () => {
      fire(sourceEl, 'pointerdown', 10, 10);
      await moveWindow(80, 80);
      fire(window, 'pointerup', 80, 80);
    };

    // Two drops within the suppression window each own a pending click.
    await dropOnce();
    await dropOnce();
    fireClick();
    fireClick();
    expect(clicks).toEqual([]);
    fireClick();
    expect(clicks).toEqual(['click']);

    document.body.removeEventListener('click', onClick);
    dispose();
  });

  it('should not suppress clicks or require click capabilities without a strategy', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    const clicks: string[] = [];
    const onClick = () => clicks.push('click');
    document.body.addEventListener('click', onClick);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toEqual(['click']);

    document.body.removeEventListener('click', onClick);
    dispose();
  });

  it('should handle a synchronous scheduleTimeout during click suppression', async () => {
    const clicks: string[] = [];
    const onClick = () => clicks.push('click');
    document.body.addEventListener('click', onClick);
    const syncPlatform: DomPlatform = {
      ...platform,
      scheduleTimeout: (callback) => {
        callback();
        return () => {};
      },
    };
    const { sourceEl, dispose } = setup(
      [pointerSensor({ clickSuppression: clickSuppression() })],
      {},
      syncPlatform
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    fire(window, 'pointerup', 80, 80);
    // The suppression callback ran before `scheduleTimeout` returned, so
    // the window is already closed and the following click passes through.
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toEqual(['click']);

    document.body.removeEventListener('click', onClick);
    dispose();
  });

  it('should route frame, clock and timer work through the platform', async () => {
    const frames: { callback: (time: number) => void; cancelled: boolean }[] =
      [];
    const timeouts: {
      callback: () => void;
      delay: number;
      cancelled: boolean;
    }[] = [];
    let clock = 0;
    const timedPlatform: DomPlatform = {
      ...platform,
      now: () => clock,
      requestFrame: (callback) => {
        const frame = { callback, cancelled: false };
        frames.push(frame);
        return () => {
          frame.cancelled = true;
        };
      },
      scheduleTimeout: (callback, delay) => {
        const timeout = { callback, delay, cancelled: false };
        timeouts.push(timeout);
        return () => {
          timeout.cancelled = true;
        };
      },
    };
    const { dnd, sourceEl, dispose } = setup(
      [pointerSensor({ delay: 25 })],
      {},
      timedPlatform
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    expect(timeouts).toHaveLength(1);
    expect(timeouts[0]?.delay).toBe(25);

    fire(window, 'pointermove', 80, 80);
    expect(frames).toHaveLength(1);
    // Without running the platform frame callback the pending move has not
    // been processed and the delayed gesture has not activated.
    expect(status(dnd)).toBe('idle');

    clock = 30;
    frames.shift()!.callback(clock);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointermove', 100, 100);
    expect(frames).toHaveLength(1);
    fire(window, 'pointerup', 100, 100);
    expect(status(dnd)).toBe('idle');
    expect(frames[0]?.cancelled).toBe(true);
    expect(timeouts[0]?.cancelled).toBe(true);

    dispose();
  });

  it('should delegate click suppression to a custom strategy and dispose it', async () => {
    let suppressed = 0;
    const disposeStrategy = vi.fn();
    let createArg: unknown;
    const strategy: ClickSuppressionStrategy = (dnd) => {
      createArg = dnd;
      return {
        suppress: () => {
          suppressed++;
        },
        [Symbol.dispose]: disposeStrategy,
      };
    };
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ clickSuppression: strategy }),
    ]);

    expect(createArg).toBe(dnd);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    fire(window, 'pointerup', 80, 80);
    expect(suppressed).toBe(1);
    // A canceled drag does not invoke click suppression.
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(status(dnd)).toBe('idle');
    expect(suppressed).toBe(1);

    dispose();
    expect(disposeStrategy).toHaveBeenCalledTimes(1);
  });

  it('should support beforeDrop prevention', async () => {
    const onDrop = vi.fn();
    const { dnd, sourceEl, dispose } = setup([pointerSensor()], { onDrop });
    const offBefore = subscribe(dnd, 'beforeDrop', (e) => e.preventDefault());
    let reason: string | undefined;
    let cancelReason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });
    subscribe(dnd, 'cancel', ({ reason: r }) => {
      cancelReason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    fire(window, 'pointerup', 250, 250);

    expect(reason).toBe('cancel');
    expect(cancelReason).toBe('prevented');
    expect(onDrop).not.toHaveBeenCalled();
    offBefore();
    dispose();
  });

  it('should report why a drag canceled', () => {
    const { dnd, dispose } = setup([]);
    const reasons: string[] = [];
    subscribe(dnd, 'cancel', ({ reason }) => reasons.push(reason));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    stopDrag(dnd, 1);

    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'missing',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    stopDrag(dnd, 2);

    expect(reasons).toEqual(['no-target', 'no-source']);
    dispose();
  });

  it('should support beforeStart prevention', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let starts = 0;
    const offStart = subscribe(dnd, 'start', () => {
      starts++;
    });
    const offBefore = subscribe(dnd, 'beforeStart', (e) => e.preventDefault());

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('idle');
    expect(starts).toBe(0);
    expect(operations(dnd).size).toBe(0);
    fire(window, 'pointerup', 250, 250);

    offBefore();
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('dragging');
    expect(starts).toBe(1);
    fire(window, 'pointerup', 250, 250);

    offStart();
    dispose();
  });

  it('should resolve source and target from an operation', async () => {
    const { dnd, sourceEl, draggable, dispose } = setup([pointerSensor()]);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);

    const op = operation(dnd)!;
    expect(sourceOf(op)?.id).toBe('src');
    expect(targetOf(op)?.id).toBe('dst');
    expect(targetIdOf(op)).toBe('dst');
    expect(shapeOf(op)).toEqual({ left: 0, top: 0, width: 50, height: 50 });
    expect(positionOf(op)).toEqual({
      current: { x: 250, y: 250 },
      initial: { x: 250, y: 250 },
    });
    // currentPoint is the live object: stable identity, updated in place.
    const live = currentPointOf(op);
    expect(live).toBe(currentPointOf(op));
    await moveWindow(260, 260);
    expect(live).toEqual({ x: 260, y: 260 });
    expect(positionOf(op).current).not.toBe(live);
    expectTypeOf(payloadOf(draggable)).toEqualTypeOf<Item>();
    expect(payloadOf(draggable)).toEqual({ value: 42 });
    expect(isDragged(draggable)).toBe(true);

    fire(window, 'pointerup', 250, 250);
    expect(isDragged(draggable)).toBe(false);
    expect(operations(dnd).size).toBe(0);
    dispose();
  });

  it('should filter isDragged and isOver by drag driver', () => {
    const { dnd, draggable, droppable, dispose } = setup([]);
    const isPoint: DragMatchPredicate = (op) => op.driver === 'point';
    const isSource: DragMatchPredicate = (op) => op.driver === 'source';

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(isDragged(draggable)).toBe(true);
    expect(isDragged(draggable, isPoint)).toBe(true);
    expect(isDragged(draggable, isSource)).toBe(false);
    expect(
      isDragged(
        draggable,
        (op) => op.kind === 'pointer' && op.driver === 'point'
      )
    ).toBe(true);
    expect(isDragged(draggable, (op) => op.kind === 'keyboard')).toBe(false);
    expect(isOver(droppable)).toBe(true);
    expect(isOver(droppable, isPoint)).toBe(true);
    expect(isOver(droppable, isSource)).toBe(false);
    expect(isOver(droppable, (op) => op.kind === 'pointer')).toBe(true);
    stopDrag(dnd, 1, { canceled: true });

    startDrag(dnd, {
      pointerId: 2,
      kind: 'keyboard',
      driver: 'source',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 2, { x: 250, y: 250 });
    expect(isDragged(draggable)).toBe(true);
    expect(isDragged(draggable, isSource)).toBe(true);
    expect(isDragged(draggable, isPoint)).toBe(false);
    expect(
      isDragged(
        draggable,
        (op) => op.kind === 'keyboard' && op.driver === 'source'
      )
    ).toBe(true);
    expect(isDragged(draggable, (op) => op.driver === 'point')).toBe(false);
    expect(isOver(droppable)).toBe(true);
    expect(isOver(droppable, isSource)).toBe(true);
    expect(isOver(droppable, isPoint)).toBe(false);
    expect(isOver(droppable, (op) => op.kind === 'keyboard')).toBe(true);
    stopDrag(dnd, 2, { canceled: true });
    expect(isDragged(draggable, isSource)).toBe(false);
    expect(isOver(droppable, isSource)).toBe(false);

    dispose();
  });

  it('should spawn and remove a ghost clone', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const { sourceEl, dispose } = setup(
      [pointerSensor(), ghost()],
      {},
      {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: createGhostClonePreparer({
          classes: ['ghost-clone', 'extra'],
        }),
      }
    );
    sourceEl.id = 'source-root';
    sourceEl.innerHTML = '<span id="source-child">x</span>';

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(portal.children.length).toBe(1);
    const clone = portal.children[0] as HTMLElement;
    expect(clone.classList.contains('ghost-clone')).toBe(true);
    expect(clone.classList.contains('extra')).toBe(true);
    // No duplicated ids anywhere in the clone subtree.
    expect(clone.querySelectorAll('[id]')).toHaveLength(0);
    expect(clone.style.translate).toContain('px');
    expect(clone.style.transition).toBe('none');

    await moveWindow(120, 120);
    expect(clone.style.translate).not.toBe('0px 0px');

    fire(window, 'pointerup', 120, 120);
    expect(portal.children.length).toBe(0);

    dispose();
    portal.remove();
  });

  it('should delegate ghost preparation and positioning to the platform', () => {
    const portal = document.createElement('div');
    portal.style.cssText = 'position:fixed;left:0;top:0;';
    document.body.appendChild(portal);
    const translations: [number, number][] = [];
    const barePlatform = {
      rectOf: platform.rectOf,
      isAttached: platform.isAttached,
      cloneElement: platform.cloneElement,
      rootElement: () => portal,
      prepareGhostClone: (element: Element) => platform.rectOf(element),
      translateElement: (_element: Element, x: number, y: number) => {
        translations.push([x, y]);
      },
      appendChild: platform.appendChild,
      removeElement: platform.removeElement,
    };
    const dnd = createDnd({
      resolveTarget,
      platform: barePlatform,
      plugins: [ghost()],
    });
    const sourceEl = document.createElement('div');
    sourceEl.id = 'bare-source';
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.appendChild(sourceEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(portal.children).toHaveLength(1);
    const clone = portal.children[0] as HTMLElement;
    // Ghost leaves source attributes untouched and delegates preparation
    // and positioning to the platform instead of writing CSS itself.
    expect(clone.id).toBe('bare-source');
    expect(clone.getAttribute('aria-hidden')).toBeNull();
    expect(clone.style.position).toBe('absolute');
    expect(clone.style.pointerEvents).toBe('');
    expect(clone.style.translate).toBe('');
    expect(translations).toEqual([[0, 0]]);

    moveDrag(dnd, 1, { x: 60, y: 70 });
    expect(translations).toEqual([
      [0, 0],
      [50, 60],
    ]);
    expect(clone.style.translate).toBe('');

    stopDrag(dnd, 1, { canceled: true });
    expect(portal.children).toHaveLength(0);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    portal.remove();
  });

  it('should clone elements from another realm', () => {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    try {
      const foreignDocument = iframe.contentDocument;
      if (!foreignDocument) {
        throw new Error('missing iframe document');
      }
      const foreign = foreignDocument.createElement('div');
      foreign.id = 'foreign';
      const clone = platform.cloneElement(foreign);
      expect(clone).not.toBe(foreign);
      expect(clone.id).toBe('foreign');
    } finally {
      iframe.remove();
    }
  });

  it('should translate DOM elements without touching transform or rotation', () => {
    const element = document.createElement('div');
    element.style.rotate = '4deg';

    platform.translateElement(element, 12, -8);

    expect(element.style.translate).toBe('12px -8px');
    expect(element.style.transform).toBe('');
    expect(element.style.rotate).toBe('4deg');
  });

  it('should support SVG elements in DOM platform capabilities', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '30');
    svg.setAttribute('height', '20');
    svg.style.cssText = 'position:absolute;left:10px;top:10px;';
    document.body.append(svg);
    try {
      const clone = platform.cloneElement(svg);
      expect(clone).not.toBe(svg);
      expect(clone.namespaceURI).toBe('http://www.w3.org/2000/svg');
      platform.translateElement(svg, 5, 6);
      expect(svg.style.translate).toBe('5px 6px');
      expect(platform.rectOf(svg).width).toBe(30);
    } finally {
      svg.remove();
    }
  });

  it('should pass the shape to a custom prepareGhostClone capability', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    let attachedDuringPreparation = false;
    const prepareGhostClone: GhostClonePreparer<Element> = (element, shape) => {
      attachedDuringPreparation = element.isConnected;
      element.setAttribute(
        'data-shape',
        `${shape.left},${shape.top},${shape.width},${shape.height}`
      );
      return {
        left: 0,
        top: 0,
        width: 30,
        height: 40,
        right: 30,
        bottom: 40,
      };
    };
    const dnd = createDnd({
      resolveTarget,
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone,
      },
      plugins: [ghost({ shouldGhost: () => true })],
    });
    const sourceEl = document.createElement('div');
    document.body.appendChild(sourceEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 15, y: 26 },
      shape: { left: 5, top: 6, width: 30, height: 40 },
    });
    const clone = portal.children[0] as HTMLElement;
    // Preparation runs after the clone is appended so it can be measured.
    expect(attachedDuringPreparation).toBe(true);
    expect(clone.getAttribute('data-shape')).toBe('5,6,30,40');
    // The origin returned by the strategy drives the initial translation.
    expect(clone.style.translate).toBe('5px 6px');

    stopDrag(dnd, 1, { canceled: true });
    startDrag(dnd, {
      pointerId: 2,
      kind: 'keyboard',
      driver: 'source',
      sourceId: 'src',
      point: { x: 15, y: 26 },
      shape: { left: 5, top: 6, width: 30, height: 40 },
    });
    expect(portal.children).toHaveLength(1);
    stopDrag(dnd, 2, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    portal.remove();
  });

  it('should skip ghost clones for source-moving drags by default', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
      resolveTarget,
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone,
      },
      plugins: [ghost()],
    });
    const sourceEl = document.createElement('div');
    document.body.appendChild(sourceEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 15, y: 26 },
      shape: { left: 5, top: 6, width: 30, height: 40 },
    });
    expect(portal.children).toHaveLength(1);
    stopDrag(dnd, 1, { canceled: true });

    startDrag(dnd, {
      pointerId: 2,
      kind: 'keyboard',
      driver: 'source',
      sourceId: 'src',
      point: { x: 15, y: 26 },
      shape: { left: 5, top: 6, width: 30, height: 40 },
    });
    expect(portal.children).toHaveLength(0);
    stopDrag(dnd, 2, { canceled: true });

    startDrag(dnd, {
      pointerId: 3,
      kind: 'keyboard',
      driver: 'point',
      sourceId: 'src',
      point: { x: 15, y: 26 },
      shape: { left: 5, top: 6, width: 30, height: 40 },
    });
    expect(portal.children).toHaveLength(1);
    stopDrag(dnd, 3, { canceled: true });

    dnd[Symbol.dispose]();
    sourceEl.remove();
    portal.remove();
  });

  it('should clone virtual-pointer keyboard drags by default', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
      resolveTarget,
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone,
      },
      plugins: [keyboardSensor({ navigation: pointerNavigation() }), ghost()],
    });
    const sourceEl = document.createElement('div');
    document.body.appendChild(sourceEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    fireKey(sourceEl, ' ');
    expect(portal.children).toHaveLength(1);
    fireKey(sourceEl, 'Escape');
    expect(portal.children).toHaveLength(0);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    portal.remove();
  });

  it('should size the ghost clone to the source rect under content-box', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
      resolveTarget,
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: prepareGhostClone,
      },
      plugins: [pointerSensor(), ghost()],
    });
    const sourceEl = document.createElement('div');
    // No CSS reset in this env: padding/border fall outside the px size
    // unless the clone forces border-box.
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;padding:10px;border:5px solid black;box-sizing:content-box;';
    document.body.append(sourceEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);

    const sourceRect = sourceEl.getBoundingClientRect();
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);

    const clone = portal.children[0] as HTMLElement;
    const cloneRect = clone.getBoundingClientRect();
    expect(clone.style.boxSizing).toBe('border-box');
    expect(cloneRect.width).toBeCloseTo(sourceRect.width);
    expect(cloneRect.height).toBeCloseTo(sourceRect.height);

    fire(window, 'pointerup', 60, 60);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    portal.remove();
  });

  it('should keep independent operations per pointer', async () => {
    const second = document.createElement('div');
    second.style.cssText =
      'position:absolute;left:400px;top:400px;width:50px;height:50px;';
    document.body.appendChild(second);

    const { dnd, droppable, sourceEl, dispose } = setup([pointerSensor()]);
    const other = createDraggable(dnd, {
      id: 'other',
      data: () => ({ value: 1 }),
    });
    drag(other)(second);

    fire(sourceEl, 'pointerdown', 10, 10, 1);
    fire(second, 'pointerdown', 410, 410, 2);
    await moveWindow(250, 250, 1);
    await moveWindow(420, 420, 2);

    expect(operations(dnd).size).toBe(2);
    expect(operation(dnd)!.pointerId).toBe(1);
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 250, 250, 1);
    expect(operations(dnd).size).toBe(1);
    fire(window, 'pointerup', 420, 420, 2);
    expect(operations(dnd).size).toBe(0);

    dispose();
    second.remove();
  });

  it('should thread payload types from the context', () => {
    const typedPlugin: DndPlugin<Item, DomPlatform> = (dnd) => {
      const op = operation(dnd);
      const source = op && sourceOf(op);
      if (source) {
        expectTypeOf(payloadOf(source)).toEqualTypeOf<Item>();
      }
      return () => {};
    };
    const dnd = createDnd({
      resolveTarget,
      platform,
      plugins: [typedPlugin],
    });
    expectTypeOf(dnd).toExtend<Dnd<Item, DomPlatform>>();

    const el = document.createElement('div');
    const draggable = createDraggable(dnd, {
      id: 'x',
      data: () => ({ value: 1 }),
    });
    const detach = drag(draggable)(el) as () => void;
    expectTypeOf(payloadOf(draggable)).toEqualTypeOf<Item>();
    expect(payloadOf(draggable)).toEqual({ value: 1 });

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 0, height: 0 },
    });
    const source = sourceOf(op);
    expect(source).toBeDefined();
    if (source) {
      expectTypeOf(payloadOf(source)).toEqualTypeOf<Item>();
      expect(source.id).toBe('x');
    }

    let finished = false;
    const offFinish = subscribe(dnd, 'finish', ({ op: finishOp }) => {
      const finishSource = sourceOf(finishOp);
      if (finishSource) {
        expectTypeOf(payloadOf(finishSource)).toEqualTypeOf<Item>();
      }
      finished = true;
    });
    stopDrag(dnd, 1);
    offFinish();
    detach();
    expect(finished).toBe(true);
  });

  it('should notify registry subscribers on registration', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
    });
    const events: unknown[] = [];
    const off = subscribe(dnd, 'draggable', (event) => {
      expectTypeOf(event.entity.id).toEqualTypeOf<string>();
      events.push(event);
    });

    const el = document.createElement('div');
    const draggable = createDraggable(dnd, { id: 'x' });
    const detach = drag(draggable)(el) as () => void;
    detach();
    const detachLive = drag(draggable)(el) as () => void;

    expect(events).toEqual([
      { type: 'draggable', entity: draggable, added: true },
      { type: 'draggable', entity: draggable, added: false },
      { type: 'draggable', entity: draggable, added: true },
    ]);

    off();
    detachLive();
    const detach2 = drag(draggable)(el) as () => void;
    detach2();
    expect(events.length).toBe(3);

    dnd[Symbol.dispose]();
  });

  it('should skip disabled entities', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    const disabledSource = document.createElement('div');
    disabledSource.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.append(disabledSource);
    const disabledDraggable = createDraggable(dnd, {
      id: 'disabled-src',
      data: () => ({ value: 1 }),
      disabled: () => true,
    });
    drag(disabledDraggable)(disabledSource);

    fire(disabledSource, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('idle');

    const onEnter = vi.fn();
    const disabledDrop = document.createElement('div');
    disabledDrop.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(disabledDrop);
    const disabledDroppable = createDroppable(dnd, {
      id: 'disabled-dst',
      disabled: () => true,
      onEnter,
    });
    drop(disabledDroppable)(disabledDrop);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(onEnter).not.toHaveBeenCalled();
    expect(isOver(disabledDroppable)).toBe(false);

    fire(window, 'pointerup', 250, 250);
    expect(status(dnd)).toBe('idle');

    dispose();
    disabledSource.remove();
    disabledDrop.remove();
  });

  it('should expose entity reads for custom strategies', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
    });
    const dpOptions: DroppableOptions<unknown, unknown, unknown, DomPlatform> =
      {
        id: 'z',
      };
    const dp = createDroppable(dnd, dpOptions);
    const dg = createDraggable(dnd, { id: 'g' });
    const el = document.createElement('div');
    document.body.appendChild(el);
    drop(dp)(el);
    drag(dg)(el);

    expect(droppables(dnd).get('z')).toBe(dp);
    expect(draggables(dnd).get('g')).toBe(dg);
    expect([...droppables(dnd).values()]).toEqual([dp]);
    expect(isDisabled(dp)).toBe(false);
    expect(accepts(dp, dg)).toBe(true);
    // `accepts` reflects targeting eligibility, disabled state included.
    dpOptions.disabled = () => true;
    expect(isDisabled(dp)).toBe(true);
    expect(accepts(dp, dg)).toBe(false);
    dpOptions.disabled = undefined;
    expect(elementOf(dp)).toBe(el);
    expect(accepts(dp, dg)).toBe(true);

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should evaluate disabled readers lazily', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
    });
    let flag = false;
    const dp = createDroppable(dnd, {
      id: 'lazy',
      disabled: () => flag,
    });
    expect(isDisabled(dp)).toBe(false);
    flag = true;
    expect(isDisabled(dp)).toBe(true);

    dnd[Symbol.dispose]();
  });

  it('should read getter options lazily', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    let payload: Item = { value: 1 };
    let dataReads = 0;
    const source = createDraggable(dnd, {
      id: 'src',
      get data() {
        dataReads++;
        return () => payload;
      },
    });
    expect(dataReads).toBe(0);
    expect(payloadOf(source)).toBe(payload);
    payload = { value: 2 };
    expect(payloadOf(source)).toBe(payload);
    expect(dataReads).toBe(2);

    let disabled = false;
    let disabledReads = 0;
    const target = createDroppable(dnd, {
      id: 'dst',
      get disabled() {
        disabledReads++;
        return () => disabled;
      },
    });
    expect(isDisabled(target)).toBe(false);
    disabled = true;
    expect(isDisabled(target)).toBe(true);
    expect(disabledReads).toBe(2);

    dnd[Symbol.dispose]();
  });

  it('should read context option getters live', () => {
    let currentPlatform: DomPlatform = platform;
    let currentResolver: TargetResolver<Item, DomPlatform> = resolveTarget;
    let currentModifiers: DragModifier[] = [];
    const dnd = createDnd({
      itemType: itemType<Item>(),
      plugins: [],
      get platform() {
        return currentPlatform;
      },
      get resolveTarget() {
        return currentResolver;
      },
      get modifiers() {
        return currentModifiers;
      },
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    expect(platformOf(dnd)).toBe(platform);
    expect(accepts(droppable, draggable)).toBe(true);
    currentPlatform = { ...platform, isAttached: () => false };
    expect(platformOf(dnd)).toBe(currentPlatform);
    expect(accepts(droppable, draggable)).toBe(false);
    currentPlatform = platform;

    currentResolver = () => undefined;
    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(op)).toBeUndefined();
    currentResolver = resolveTarget;
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(op)).toBe('dst');

    currentModifiers = [restrictToAxis('x')];
    moveDrag(dnd, 1, { x: 260, y: 300 });
    expect(currentPointOf(op)).toEqual({ x: 260, y: 10 });
    currentModifiers = [];
    moveDrag(dnd, 1, { x: 260, y: 300 });
    expect(currentPointOf(op)).toEqual({ x: 260, y: 300 });

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should read entity option getters live', () => {
    let acceptsSource = true;
    let score = 10;
    let priority = 0;
    let draggableModifiers: DragModifier[] = [];
    let hook = 'start';
    const events: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    document.body.append(sourceEl, targetEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      get modifiers() {
        return draggableModifiers;
      },
      get onStart() {
        const tag = hook;
        return () => events.push(tag);
      },
    });
    const droppable = createDroppable(dnd, {
      id: 'dst',
      get accepts() {
        return (
          _draggable: Draggable<Item, Item, DomPlatform>
        ): _draggable is Draggable<Item, Item, DomPlatform> => acceptsSource;
      },
      get detect() {
        return () => score;
      },
      get priority() {
        return priority;
      },
      get onMove() {
        const tag = hook;
        return () => events.push(`move:${tag}`);
      },
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    expect(accepts(droppable, draggable)).toBe(true);
    acceptsSource = false;
    expect(accepts(droppable, draggable)).toBe(false);
    acceptsSource = true;

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(events).toEqual(['start']);
    events.length = 0;

    expect(collisions(dnd, op)[0]).toMatchObject({ score: 10, priority: 0 });
    score = 3;
    priority = 5;
    expect(collisions(dnd, op)[0]).toMatchObject({ score: 3, priority: 5 });

    moveDrag(dnd, 1, { x: 100, y: 100 });
    expect(events).toEqual(['move:start']);
    events.length = 0;
    hook = 'changed';
    moveDrag(dnd, 1, { x: 100, y: 100 });
    expect(events).toEqual(['move:changed']);

    draggableModifiers = [restrictToAxis('x')];
    moveDrag(dnd, 1, { x: 100, y: 150 });
    expect(currentPointOf(op)).toEqual({ x: 100, y: 10 });
    draggableModifiers = [];
    moveDrag(dnd, 1, { x: 100, y: 150 });
    expect(currentPointOf(op)).toEqual({ x: 100, y: 150 });

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should expose ranked collision lists', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const elA = document.createElement('div');
    const elB = document.createElement('div');
    const elC = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:200px;width:50px;height:50px;';
    elA.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;';
    elB.style.cssText =
      'position:absolute;left:50px;top:0;width:100px;height:100px;';
    elC.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;';
    document.body.append(sourceEl, elA, elB, elC);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);
    const dropAOptions: DroppableOptions<Item, Item, Item, DomPlatform> = {
      id: 'a',
      detect: closestCenter,
    };
    const dropA = createDroppable(dnd, dropAOptions);
    drop(dropA)(elA);
    const dropB = createDroppable(dnd, { id: 'b' });
    drop(dropB)(elB);
    // Overlapping but rejects every draggable: excluded from the list.
    const dropC = createDroppable(dnd, {
      id: 'c',
      accepts: (_draggable): _draggable is Draggable<Item, Item, DomPlatform> =>
        false,
    });
    drop(dropC)(elC);

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 75, y: 50 },
      shape: { left: 0, top: 200, width: 50, height: 50 },
    });

    // b scores 0 (rectContains hit); a scores 25 (distance to centre).
    const ranked = collisions(dnd, op);
    expect(ranked.map((c) => c.droppable.id)).toEqual(['b', 'a']);
    expect(ranked.map((c) => c.score)).toEqual([0, 25]);

    dropAOptions.disabled = () => true;
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual(['b']);

    stopDrag(dnd, 1);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    elA.remove();
    elB.remove();
    elC.remove();
  });

  it('should pass geometry and drag context to detectors in one object', () => {
    const seen: {
      droppable: unknown;
      draggable: unknown;
      op: unknown;
      point: { x: number; y: number };
      shape: { left: number; top: number; width: number; height: number };
      rect: {
        left: number;
        top: number;
        right: number;
        bottom: number;
        width: number;
        height: number;
      };
      value: number;
    }[] = [];
    const { dnd, draggable, droppable, dispose } = setup([], {
      detect: ({ point, shape, rect, droppable, draggable, op }) => {
        seen.push({
          droppable,
          draggable,
          op,
          point: { x: point.x, y: point.y },
          shape: { ...shape },
          rect: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
          value: payloadOf(draggable).value,
        });
        return 0;
      },
    });

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toEqual({
      droppable,
      draggable,
      op,
      point: { x: 250, y: 250 },
      shape: { left: 240, top: 240, width: 50, height: 50 },
      rect: {
        left: 200,
        top: 200,
        right: 300,
        bottom: 300,
        width: 100,
        height: 100,
      },
      value: 42,
    });
    // Operation shape accessors still expose the activation rect.
    expect(shapeOf(op)).toEqual({ left: 0, top: 0, width: 50, height: 50 });

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should support custom targeting built from the public API', async () => {
    const dnd = createDnd({
      itemType: itemType<Item>(),
      platform,
      resolveTarget: (ctx, op) => {
        const candidate = resolveTarget(ctx, op);
        if (!candidate) {
          return undefined;
        }
        return elementOf(candidate)?.getAttribute('data-zone') === 'forbidden'
          ? undefined
          : candidate;
      },
      plugins: [pointerSensor()],
    });

    const sourceEl = document.createElement('div');
    const forbiddenEl = document.createElement('div');
    forbiddenEl.dataset.zone = 'forbidden';
    const okEl = document.createElement('div');
    okEl.dataset.zone = 'ok';
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    forbiddenEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    okEl.style.cssText =
      'position:absolute;left:400px;top:400px;width:100px;height:100px;';
    document.body.append(sourceEl, forbiddenEl, okEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 7 }),
    });
    const forbiddenZone = createDroppable(dnd, { id: 'nope' });
    const okZone = createDroppable(dnd, { id: 'ok' });
    drag(draggable)(sourceEl);
    drop(forbiddenZone)(forbiddenEl);
    drop(okZone)(okEl);

    fire(sourceEl, 'pointerdown', 10, 10);

    await moveWindow(250, 250);
    expect(targetOf(operation(dnd)!)).toBeUndefined();
    expect(isOver(forbiddenZone)).toBe(false);
    expect(isOver(okZone)).toBe(false);

    fire(window, 'pointerup', 250, 250);
    fire(sourceEl, 'pointerdown', 10, 10);

    await moveWindow(450, 450);
    expect(targetOf(operation(dnd)!)?.id).toBe('ok');

    let droppedFor: string | undefined;
    subscribe(dnd, 'drop', (e) => {
      droppedFor = targetOf(e.op)?.id;
    });
    fire(window, 'pointerup', 450, 450);
    expect(droppedFor).toBe('ok');
    expect(status(dnd)).toBe('idle');

    sourceEl.remove();
    forbiddenEl.remove();
    okEl.remove();
  });

  it('should keep records opaque: no public props besides identity', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
    });
    const draggable = createDraggable(dnd, { id: 'x' });
    const droppable = createDroppable(dnd, { id: 'y' });

    expect(Object.getOwnPropertyNames(dnd)).toEqual([]);
    expect(Object.keys(draggable)).toEqual(['id']);
    expect(Object.keys(droppable)).toEqual(['id']);

    const op = startDrag(dnd, {
      pointerId: 7,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });
    expect(Object.keys(op).sort()).toEqual(['kind', 'pointerId', 'sourceId']);
    stopDrag(dnd, 7);

    dnd[Symbol.dispose]();
  });

  it('should run draggable hooks in order, onBeforeDrop before onDrop', () => {
    const order: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 3 }),
      onStart: () => order.push('start'),
      onMove: () => order.push('move'),
      onBeforeDrop: ({ data: payload }) => {
        expect(payload).toEqual({ value: 3 });
        order.push('beforeDrop');
      },
    });
    // Global lifecycle (finish) is the monitor's job — hooks are per-entity.
    subscribe(dnd, 'finish', ({ reason }) => order.push(`finish:${reason}`));
    const droppable = createDroppable<Item, Item, Item, DomPlatform>(dnd, {
      id: 'dst',
      onEnter: () => order.push('enter'),
      onMove: () => order.push('over-move'),
      onLeave: () => order.push('leave'),
      onDrop: () => order.push('drop'),
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    moveDrag(dnd, 1, { x: 260, y: 260 });
    stopDrag(dnd, 1);

    expect(order).toEqual([
      'start',
      'enter',
      'over-move',
      'move',
      'over-move',
      'move',
      'leave',
      'beforeDrop',
      'drop',
      'finish:drop',
    ]);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should not implicitly flush pending Svelte updates before onDrop', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    let label = $state('before');
    const stop = $effect.root(() => {
      $effect(() => {
        el.textContent = label;
      });
    });
    await tick();
    expect(el.textContent).toBe('before');

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      onBeforeDrop: () => {
        label = 'after';
      },
    });
    let seen: string | null | undefined;
    const droppable = createDroppable<Item, Item, Item, DomPlatform>(dnd, {
      id: 'dst',
      onDrop: () => {
        seen = el.textContent;
      },
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1);

    // State mutated synchronously, but Svelte's DOM update is still pending.
    expect(seen).toBe('before');
    await tick();
    expect(el.textContent).toBe('after');

    stop();
    el.remove();
    sourceEl.remove();
    targetEl.remove();
    dnd[Symbol.dispose]();
  });

  it('should let consumers flush pending Svelte updates before onDrop', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    let label = $state('before');
    const stop = $effect.root(() => {
      $effect(() => {
        el.textContent = label;
      });
    });
    await tick();
    expect(el.textContent).toBe('before');

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      onBeforeDrop: () => {
        label = 'after';
        flushSync();
      },
    });
    let seen: string | null | undefined;
    const droppable = createDroppable<Item, Item, Item, DomPlatform>(dnd, {
      id: 'dst',
      onDrop: () => {
        seen = el.textContent;
      },
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1);

    expect(seen).toBe('after');

    stop();
    el.remove();
    sourceEl.remove();
    targetEl.remove();
    dnd[Symbol.dispose]();
  });

  it('should re-resolve the target at stop time, not trust the last move', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const elA = document.createElement('div');
    const elB = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    elA.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    elB.style.cssText =
      'position:absolute;left:400px;top:400px;width:100px;height:100px;';
    document.body.append(sourceEl, elA, elB);

    const drops: string[] = [];
    const leaves: string[] = [];
    let finishReason: string | undefined;
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 3 }),
    });
    const dropA = createDroppable(dnd, {
      id: 'a',
      onLeave: () => leaves.push('a'),
      onDrop: () => drops.push('a'),
    });
    const dropB = createDroppable(dnd, {
      id: 'b',
      onLeave: () => leaves.push('b'),
      onDrop: () => drops.push('b'),
    });
    drag(draggable)(sourceEl);
    drop(dropA)(elA);
    drop(dropB)(elB);

    const start = (pointerId: number) =>
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 50, height: 50 },
      });

    // Pointer rests where no droppable was at the last move; the layout
    // then changes under it without any further move (a hook reordered
    // the list, an animation settled). Stopping must drop on the
    // droppable now under the pointer instead of cancelling against the
    // stale "no target" resolution.
    start(1);
    moveDrag(dnd, 1, { x: 550, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    elB.style.left = '500px';
    elB.style.top = '200px';
    stopDrag(dnd, 1);
    expect(finishReason).toBe('drop');
    expect(drops).toEqual(['b']);
    expect(leaves).toEqual([]);

    // And when the droppable under the pointer changed since the last
    // move, the drop goes to the new one (the old one still gets leave).
    drops.length = 0;
    leaves.length = 0;
    elA.style.left = '200px';
    elA.style.top = '200px';
    elB.style.left = '400px';
    elB.style.top = '400px';
    start(2);
    moveDrag(dnd, 2, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('a');
    elA.style.left = '400px';
    elA.style.top = '400px';
    elB.style.left = '200px';
    elB.style.top = '200px';
    stopDrag(dnd, 2);
    expect(finishReason).toBe('drop');
    expect(drops).toEqual(['b']);
    expect(leaves).toEqual(['a']);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    elA.remove();
    elB.remove();
  });

  it('should refresh a target at the current point without moving or re-running modifiers', () => {
    const modifier = vi.fn((point: { x: number; y: number }) => point);
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
      modifiers: [modifier],
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:400px;top:400px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const hookLog: string[] = [];
    const overEvents: (string | undefined)[] = [];
    let moveEvents = 0;
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      onMove: ({ event }) => {
        hookLog.push(`source:${(event as Event | undefined)?.type ?? 'none'}`);
      },
    });
    const droppable = createDroppable(dnd, {
      id: 'dst',
      onEnter: () => hookLog.push('enter'),
      onLeave: () => hookLog.push('leave'),
      onMove: ({ event }) => {
        hookLog.push(`target:${(event as Event | undefined)?.type ?? 'none'}`);
      },
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);
    const layoutEvents: unknown[] = [];
    subscribe(dnd, 'move', () => moveEvents++);
    subscribe(dnd, 'over', ({ targetId }) => overEvents.push(targetId));
    subscribe(dnd, 'layoutChange', ({ op, event }) =>
      layoutEvents.push([op.pointerId, event])
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(modifier).toHaveBeenCalledTimes(1);
    expect(moveEvents).toBe(1);
    hookLog.length = 0;
    overEvents.length = 0;

    // Layout shifts under the stationary pointer; a refresh resolves the
    // newly covering target and runs the move hooks with the given event.
    targetEl.style.left = '200px';
    targetEl.style.top = '200px';
    const scrollEvent = new Event('scroll');
    refreshDrag(dnd, 1, scrollEvent);
    expect(targetIdOf(operation(dnd)!)).toBe('dst');
    expect(isOver(droppable)).toBe(true);
    expect(layoutEvents).toEqual([[1, scrollEvent]]);
    expect(hookLog).toEqual(['enter', 'target:scroll', 'source:scroll']);
    expect(overEvents).toEqual(['dst']);
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 250, y: 250 });
    expect(modifier).toHaveBeenCalledTimes(1);
    expect(moveEvents).toBe(1);

    // Leaving on a later refresh is balanced and still emits no move event.
    hookLog.length = 0;
    targetEl.style.left = '400px';
    targetEl.style.top = '400px';
    refreshDrag(dnd, 1);
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(isOver(droppable)).toBe(false);
    expect(layoutEvents).toEqual([
      [1, scrollEvent],
      [1, undefined],
    ]);
    expect(hookLog).toEqual(['leave', 'source:none']);
    expect(overEvents).toEqual(['dst', undefined]);
    expect(modifier).toHaveBeenCalledTimes(1);
    expect(moveEvents).toBe(1);

    // Unknown operations are ignored.
    expect(() => refreshDrag(dnd, 'missing')).not.toThrow();

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should cancel active drags on dispose and reject new drags', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(status(dnd)).toBe('dragging');

    dnd[Symbol.dispose]();
    expect(reason).toBe('cancel');
    expect(status(dnd)).toBe('idle');

    // Idempotent.
    dnd[Symbol.dispose]();

    expect(() =>
      startDrag(dnd, {
        pointerId: 9,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 0, y: 0 },
        shape: { left: 0, top: 0, width: 0, height: 0 },
      })
    ).toThrow();

    dispose();
  });

  it('should gate activation behind the sensor delay', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ delay: 10_000 }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 250, 250);
    dispose();
  });

  it('should activate after the delay once the threshold is crossed', async () => {
    // Generous delay: the preceding `moveWindow` awaits a frame, which
    // must stay well inside the delay window for the idle assertion.
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ delay: 200 })]);
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('idle');

    await vi.waitFor(async () => {
      await moveWindow(251, 250);
      expect(status(dnd)).toBe('dragging');
    });

    fire(window, 'pointerup', 251, 250);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should restrict movement to one axis via context modifiers', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor()],
      modifiers: [restrictToAxis('x')],
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:0;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    // Raw point (250, 500) misses the target; y locked to the activation line hits it.
    await moveWindow(250, 500);
    expect(isOver(droppable)).toBe(true);
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 250, y: 60 });

    fire(window, 'pointerup', 250, 500);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should apply per-draggable modifiers', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor()],
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:0;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      modifiers: [restrictToAxis('x')],
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    await moveWindow(250, 500);
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 250, 500);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should snap move points to a grid via modifiers', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
      modifiers: [snapToGrid(100)],
    });
    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });
    moveDrag(dnd, 1, { x: 260, y: 240 });
    expect(currentPointOf(op)).toEqual({ x: 300, y: 200 });
    stopDrag(dnd, 1);
    dnd[Symbol.dispose]();
  });

  it('should clamp dragged shape edges inside bounds via restrictToBounds', () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
      modifiers: [
        restrictToBounds(
          () => ({ left: 0, top: 0, width: 200, height: 200 }),
          20
        ),
      ],
    });
    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'x',
      point: { x: 100, y: 100 },
      shape: { left: 50, top: 50, width: 50, height: 50 },
    });
    // Gap/2 = 10: left edge stays >= 10 and right edge <= 190.
    moveDrag(dnd, 1, { x: -100, y: -100 });
    expect(currentPointOf(op)).toEqual({ x: 60, y: 60 });
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(currentPointOf(op)).toEqual({ x: 190, y: 190 });

    // updateShape feeds the new activation shape into the modifier.
    updateShape(op, { left: 0, top: 0, width: 100, height: 100 });
    moveDrag(dnd, 1, { x: -100, y: -100 });
    expect(currentPointOf(op)).toEqual({ x: 110, y: 110 });
    moveDrag(dnd, 1, { x: 500, y: 500 });
    expect(currentPointOf(op)).toEqual({ x: 190, y: 190 });

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
  });

  it('should drag with the keyboard: pick up, arrows, drop', () => {
    let dropped: unknown;
    const { dnd, draggable, droppable, sourceEl, dispose } = setup(
      [
        keyboardSensor({
          navigation: pointerNavigation({ step: 100 }),
          announce: keyboardAnnouncements({
            createAnnouncer: platform.createAnnouncer,
          }),
        }),
      ],
      {
        onDrop: ({ data }) => {
          dropped = data;
        },
      }
    );

    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('dragging');
    expect(isDragged(draggable)).toBe(true);
    expect(document.querySelector('[aria-live]')?.textContent).toContain(
      'Picked up'
    );

    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowDown');
    fireKey(sourceEl, 'ArrowDown');
    expect(isOver(droppable)).toBe(true);

    fireKey(sourceEl, ' ');
    expect(dropped).toEqual({ value: 42 });
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should not pick up a draggable the navigation source does not handle', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: { navigationOf: () => undefined } }),
    ]);
    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should cancel a keyboard drag on Escape', () => {
    const onDrop = vi.fn();
    const { dnd, sourceEl, dispose } = setup(
      [keyboardSensor({ navigation: pointerNavigation({ step: 100 }) })],
      {
        onDrop,
      }
    );

    fireKey(sourceEl, 'Enter');
    expect(status(dnd)).toBe('dragging');

    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'Escape');
    expect(status(dnd)).toBe('idle');
    expect(onDrop).not.toHaveBeenCalled();

    dispose();
  });

  it('should keep registration when a replacement node attaches before the old cleanup runs', async () => {
    const { dnd, draggable, detachSource, dispose } = setup([pointerSensor()]);
    const replacement = document.createElement('div');
    replacement.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.append(replacement);

    // The setup already attached the source element; attach a
    // replacement node for the same entity *before* the old attachment's
    // cleanup runs (the adverse destroy/create order during a remount).
    const detachReplacement = drag(draggable)(replacement) as () => void;
    detachSource();

    expect(elementOf(draggable)).toBe(replacement);
    expect(draggables(dnd).get('src')).toBe(draggable);

    // The sensor must be bound to the replacement node now.
    fire(replacement, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 60, 60);
    expect(status(dnd)).toBe('idle');

    detachReplacement();
    expect(draggables(dnd).has('src')).toBe(false);

    dispose();
    replacement.remove();
  });

  it('should attach and detach draggable and droppable pairs together', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [],
    });
    const el = document.createElement('div');
    document.body.append(el);
    const draggable = createDraggable(dnd, {
      id: 'pair',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'pair' });

    const detach = dragAndDrop({ draggable, droppable })(el) as () => void;
    expect(draggables(dnd).get('pair')).toBe(draggable);
    expect(droppables(dnd).get('pair')).toBe(droppable);
    expect(elementOf(draggable)).toBe(el);
    expect(elementOf(droppable)).toBe(el);

    detach();
    expect(draggables(dnd).has('pair')).toBe(false);
    expect(droppables(dnd).has('pair')).toBe(false);
    expect(elementOf(draggable)).toBeUndefined();
    expect(elementOf(droppable)).toBeUndefined();

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should replace a registered descriptor when a new attachment binds the same id', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor()],
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    let dropped: unknown;
    const droppable = createDroppable(dnd, {
      id: 'dst',
      onDrop: ({ data }) => {
        dropped = data;
      },
    });
    drop(droppable)(targetEl);

    // First render pass creates a descriptor and its attachment registers it…
    const firstOptions: DraggableOptions<Item, Item, DomPlatform> = {
      id: 'src',
      data: () => ({ value: 1 }),
    };
    const first = createDraggable(dnd, firstOptions);
    expect(draggables(dnd).has('src')).toBe(false);
    const detachFirst = drag(first)(sourceEl) as () => void;
    expect(draggables(dnd).get('src')).toBe(first);

    // …a re-render calls the factory again: descriptors are pure, so the
    // factory does not touch the registry — binding the new attachment does.
    const secondOptions: DraggableOptions<Item, Item, DomPlatform> = {
      id: 'src',
      data: () => ({ value: 2 }),
    };
    const second = createDraggable(dnd, secondOptions);
    expect(second).not.toBe(first);
    expect(draggables(dnd).get('src')).toBe(first);
    // Accessors resolve the currently registered entity by id whenever one
    // exists, even from the not-yet-registered descriptor.
    expect(payloadOf(second)).toEqual({ value: 1 });

    // A node can carry only one live attachment per kind: detaching the old
    // attachment frees it, then the replacement binds the same element.
    detachFirst();
    expect(draggables(dnd).has('src')).toBe(false);
    const detachSecond = drag(second)(sourceEl) as () => void;
    expect(draggables(dnd).get('src')).toBe(second);

    // Stale descriptor references resolve the currently registered entity by
    // id for reads.
    expect(payloadOf(first)).toEqual({ value: 2 });
    expect(elementOf(first)).toBe(sourceEl);
    expect(elementOf(second)).toBe(sourceEl);

    // Options are still read lazily from the current descriptor.
    firstOptions.disabled = () => true;
    expect(isDisabled(second)).toBe(false);
    secondOptions.disabled = () => true;
    expect(isDisabled(second)).toBe(true);
    expect(isDisabled(first)).toBe(true);
    secondOptions.disabled = undefined;

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(isDragged(second)).toBe(true);
    expect(isDragged(first)).toBe(true);
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 250, 250);
    expect(dropped).toEqual({ value: 2 });

    detachSecond();
    expect(draggables(dnd).has('src')).toBe(false);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should rank by priority before score (nested droppables)', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const containerEl = document.createElement('div');
    const itemEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    // Identical rects: `inner` wins on score tie by registration order
    // alone, so only its lower priority keeps `outer` the target.
    containerEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    itemEl.style.cssText = containerEl.style.cssText;
    document.body.append(sourceEl, containerEl, itemEl);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const inner = createDroppable(dnd, { id: 'inner' });
    const outer = createDroppable(dnd, { id: 'outer', priority: 1 });
    drag(draggable)(sourceEl);
    drop(inner)(itemEl);
    drop(outer)(containerEl);

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(resolveTarget(dnd, op)).toBe(outer);
    const ranked = collisions(dnd, op);
    expect(ranked.map((c) => c.droppable.id)).toEqual(['outer', 'inner']);
    expect(ranked[0].priority).toBe(1);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    containerEl.remove();
    itemEl.remove();
  });

  it('should forward the stop event to drop/cancel/finish monitors', () => {
    const seen: { type: string; event: NativeEvent | undefined }[] = [];
    const { dnd, dispose } = setup();
    subscribe(dnd, 'drop', ({ event }) => seen.push({ type: 'drop', event }));
    subscribe(dnd, 'cancel', ({ event }) =>
      seen.push({ type: 'cancel', event })
    );
    subscribe(dnd, 'finish', ({ event, reason }) =>
      seen.push({ type: `finish:${reason}`, event })
    );
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    const upEvent = new MouseEvent('pointerup');
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1, { event: upEvent });

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape' });
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    stopDrag(dnd, 2, { canceled: true, event: escEvent });

    expect(seen).toEqual([
      { type: 'drop', event: upEvent },
      { type: 'finish:drop', event: upEvent },
      { type: 'cancel', event: escEvent },
      { type: 'finish:cancel', event: escEvent },
    ]);
    dispose();
  });

  it('should emit move monitors for eventless moves', () => {
    const events: (NativeEvent | undefined)[] = [];
    const { dnd, dispose } = setup();
    subscribe(dnd, 'move', ({ event }) => events.push(event));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(events).toEqual([undefined]);

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should keep isOver true while any concurrent operation targets the droppable', () => {
    const { dnd, draggable, droppable, dispose } = setup();
    const second = createDraggable(dnd, {
      id: 'src2',
      data: () => ({ value: 2 }),
    });
    const secondEl = document.createElement('div');
    secondEl.style.cssText =
      'position:absolute;left:0;top:60px;width:50px;height:50px;';
    document.body.appendChild(secondEl);
    const detachSecond = drag(second)(secondEl) as () => void;
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src2',
      point: { x: 10, y: 60 },
      shape,
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    moveDrag(dnd, 2, { x: 250, y: 250 });
    expect(isDragged(draggable)).toBe(true);
    expect(isDragged(second)).toBe(true);
    expect(isOver(droppable)).toBe(true);

    stopDrag(dnd, 1, { canceled: true });
    expect(isOver(droppable)).toBe(true);
    expect(isDragged(draggable)).toBe(false);
    expect(isDragged(second)).toBe(true);

    stopDrag(dnd, 2, { canceled: true });
    expect(isOver(droppable)).toBe(false);
    expect(isDragged(second)).toBe(false);

    detachSecond();
    secondEl.remove();
    dispose();
  });

  it('should not score droppables that cannot beat the current best priority', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const containerEl = document.createElement('div');
    const itemEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    const box =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    containerEl.style.cssText = box;
    itemEl.style.cssText = box;
    document.body.append(sourceEl, containerEl, itemEl);

    const innerDetect = vi.fn(() => 0);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const outer = createDroppable(dnd, { id: 'outer', priority: 1 });
    const inner = createDroppable(dnd, {
      id: 'inner',
      priority: 0,
      detect: innerDetect,
    });
    drag(draggable)(sourceEl);
    // The higher-priority droppable registers (and is scored) first.
    drop(outer)(containerEl);
    drop(inner)(itemEl);

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(resolveTarget(dnd, op)).toBe(outer);
    expect(innerDetect).not.toHaveBeenCalled();

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    containerEl.remove();
    itemEl.remove();
  });

  it('should autoscroll only while the pointer is near an edge', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [autoscroll()],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.height = '1000px';
    container.appendChild(content);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    content.appendChild(sourceEl);
    document.body.appendChild(container);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 25, y: 25 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });

    // Middle of the container: no scrolling.
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await sleep(250);
    expect(container.scrollTop).toBe(0);

    // Near the bottom edge: scrolling starts and continues on its own.
    moveDrag(dnd, 1, { x: 100, y: 195 });
    await sleep(400);
    expect(container.scrollTop).toBeGreaterThan(0);

    // Back to the middle: the loop stops, scrollTop settles.
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await sleep(250);
    const settled = container.scrollTop;
    await sleep(250);
    expect(container.scrollTop).toBe(settled);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    container.remove();
  });

  it('should autoscroll a real pointer sensor drag', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor(), autoscroll()],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.height = '1000px';
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(100, 195);
    await vi.waitFor(
      () => {
        expect(container.scrollTop).toBeGreaterThan(0);
      },
      { timeout: 1500 }
    );
    fire(window, 'pointerup', 100, 195);

    dnd[Symbol.dispose]();
    container.remove();
  });

  it('should autoscroll source drags from layout bounds, ignoring transforms', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [autoscroll()],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.height = '1000px';
    const sourceEl = document.createElement('div');
    // The layout slot is near the top edge (y=10 after scrollTop=100), while
    // a FLIP/transition transform pushes the visual rect away from it.
    sourceEl.style.cssText =
      'position:absolute;left:90px;top:110px;width:20px;height:20px;transform:translateY(80px);';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    container.scrollTop = 100;

    startDrag(dnd, {
      pointerId: 1,
      kind: 'keyboard',
      driver: 'source',
      sourceId: 'src',
      point: { x: 100, y: 100 },
      shape: { left: 90, top: 10, width: 20, height: 20 },
    });
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await vi.waitFor(
      () => {
        expect(container.scrollTop).toBeLessThan(100);
      },
      { timeout: 1500 }
    );

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    container.remove();
  });

  it('should reject creation/subscription on a disposed context', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    dnd[Symbol.dispose]();
    expect(() =>
      createDraggable(dnd, { id: 'x', data: () => ({ value: 1 }) })
    ).toThrow(/disposed/);
    expect(() => createDroppable(dnd, { id: 'y' })).toThrow(/disposed/);
    expect(() => subscribe(dnd, 'start', () => {})).toThrow(/disposed/);
  });

  it('should finish and deregister even when a hook throws', () => {
    let dropped = false;
    let finishReason: string | undefined;
    const { dnd, dispose } = setup([], {
      onDrop: () => {
        dropped = true;
        throw new Error('boom');
      },
    });
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(() => stopDrag(dnd, 1)).toThrow('boom');
    expect(dropped).toBe(true);
    // The operation is gone and `finish` fired despite the throw.
    expect(status(dnd)).toBe('idle');
    expect(finishReason).toBe('drop');

    dispose();
  });

  it('should expose the new target inside onEnter and over handlers', () => {
    const seenInEnter: (string | undefined)[] = [];
    const seenInOver: (string | undefined)[] = [];
    const seenInLeave: (string | undefined)[] = [];
    const { dnd, droppable, dispose } = setup([], {
      onEnter: ({ op }) => seenInEnter.push(targetIdOf(op)),
      onLeave: ({ op }) => seenInLeave.push(targetIdOf(op)),
    });
    subscribe(dnd, 'over', ({ op }) => seenInOver.push(targetIdOf(op)));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(seenInEnter).toEqual(['dst']);
    expect(seenInOver).toEqual(['dst']);
    expect(isOver(droppable)).toBe(true);

    moveDrag(dnd, 1, { x: 400, y: 400 });
    // During `onLeave` the previous target is still current.
    expect(seenInLeave).toEqual(['dst']);
    expect(seenInOver).toEqual(['dst', undefined]);
    expect(isOver(droppable)).toBe(false);

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should expose the stop-resolved target inside onEnter at stop time', () => {
    const seen: (string | undefined)[] = [];
    const { dnd, targetEl, dispose } = setup([], {
      onEnter: ({ op }) => seen.push(targetIdOf(op)),
    });
    subscribe(dnd, 'over', ({ op }) => seen.push(targetIdOf(op)));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 400, y: 400 });
    // Slide the target under the pointer without another move.
    targetEl.style.left = '350px';
    targetEl.style.top = '350px';
    stopDrag(dnd, 1);

    // `onEnter` first, then the `over` monitor — both see the new target.
    expect(seen).toEqual(['dst', 'dst']);
    dispose();
  });

  it('should ignore a reentrant stopDrag while a stop is in flight', () => {
    let drops = 0;
    const finishes: string[] = [];
    const { dnd, dispose } = setup();
    subscribe(dnd, 'drop', () => {
      drops++;
      // Reentrant stop from inside the in-flight stop: must be a no-op.
      stopDrag(dnd, 1);
    });
    subscribe(dnd, 'finish', ({ reason }) => finishes.push(reason));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1);

    expect(drops).toBe(1);
    expect(finishes).toEqual(['drop']);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should finish as cancel when onBeforeDrop throws', () => {
    let dropped = false;
    let finishReason: string | undefined;
    const { dnd, sourceEl, detachSource, dispose } = setup([], {
      onDrop: () => {
        dropped = true;
      },
    });
    detachSource();
    const replacement = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      onBeforeDrop: () => {
        throw new Error('boom');
      },
    });
    drag(replacement)(sourceEl);
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(() => stopDrag(dnd, 1)).toThrow('boom');

    expect(dropped).toBe(false);
    expect(finishReason).toBe('cancel');
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should let finish handlers use the context while disposal stops drags', () => {
    const { dnd, dispose } = setup();
    let created = false;
    subscribe(dnd, 'finish', () => {
      createDraggable(dnd, { id: 'late', data: () => ({ value: 1 }) });
      created = true;
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    dnd[Symbol.dispose]();

    expect(created).toBe(true);
    expect(() =>
      createDraggable(dnd, { id: 'later', data: () => ({ value: 1 }) })
    ).toThrow(/disposed/);
    dispose();
  });

  it('should enter a target first resolved at stop time', () => {
    const enters: string[] = [];
    const overs: (string | undefined)[] = [];
    let drops = 0;
    const { dnd, targetEl, dispose } = setup([], {
      onEnter: ({ droppable }) => enters.push(droppable.id),
      onDrop: () => {
        drops++;
      },
    });
    subscribe(dnd, 'over', ({ targetId: id }) => overs.push(id));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    // Move somewhere empty, then slide the target under the pointer
    // without another move: stop-time re-resolution finds it first.
    moveDrag(dnd, 1, { x: 400, y: 400 });
    targetEl.style.left = '350px';
    targetEl.style.top = '350px';
    stopDrag(dnd, 1);

    expect(enters).toEqual(['dst']);
    // No `over` for the initial empty resolve (undefined → undefined is
    // not a change); the enter-at-stop emits the first `over`.
    expect(overs).toEqual(['dst']);
    expect(drops).toBe(1);

    dispose();
  });

  it('should cancel the previous drag when the same source starts again', () => {
    const finishes: string[] = [];
    const { dnd, dispose } = setup();
    subscribe(dnd, 'finish', ({ op }) =>
      finishes.push(`${String(op.pointerId)}:${op.sourceId}`)
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 20, y: 20 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });

    expect(finishes).toEqual(['1:src']);
    expect(operations(dnd).size).toBe(1);
    expect(operation(dnd)?.pointerId).toBe(2);

    dispose();
  });

  it('should activate on the delay timer without another move', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ delay: 20, threshold: 4 }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10);
    // Cross the threshold before the delay elapses, then hold still:
    // the timer (not a further move) activates the drag.
    await moveWindow(60, 60);
    await vi.waitFor(() => {
      expect(status(dnd)).toBe('dragging');
    });
    fire(window, 'pointerup', 60, 60);
    dispose();
  });

  it('should activate a touch drag after its delay while held still', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ touch: touchPointer({ delay: 40 }) }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    expect(status(dnd)).toBe('idle');

    // Before the delay elapses touchmove stays cancelable by the browser.
    const early = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(early);
    expect(early.defaultPrevented).toBe(false);

    await vi.waitFor(() => {
      expect(status(dnd)).toBe('dragging');
    });

    // Once the long press armed the drag, touch scrolling is suppressed.
    const during = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);

    fire(window, 'pointerup', 10, 10, 1, 'touch');
    expect(status(dnd)).toBe('idle');
    const after = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    dispose();
  });

  it('should activate a touch move once the hold delay elapsed before its timer fired', async () => {
    const now = vi.spyOn(performance, 'now');
    let time = 0;
    now.mockImplementation(() => time);
    try {
      const { dnd, sourceEl, dispose } = setup([
        pointerSensor({ touch: touchPointer({ delay: 100 }) }),
      ]);
      fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
      expect(status(dnd)).toBe('idle');

      // Simulate the main thread being busy past the hold delay: the move
      // arrives before the delay timer callback, but elapsed >= delay.
      time = 100;
      await moveWindow(80, 80, 1, 'touch');
      expect(status(dnd)).toBe('dragging');

      fire(window, 'pointerup', 80, 80, 1, 'touch');
      expect(status(dnd)).toBe('idle');
      dispose();
    } finally {
      now.mockRestore();
    }
  });

  it('should cancel a pending touch drag when the finger moves before its delay', async () => {
    let starts = 0;
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ touch: touchPointer({ delay: 80 }) }),
    ]);
    subscribe(dnd, 'start', () => starts++);

    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    await moveWindow(250, 250, 1, 'touch');
    expect(status(dnd)).toBe('idle');
    expect(starts).toBe(0);

    // The gesture is abandoned entirely: it no longer suppresses scroll
    // and the pending timer cannot activate a drag later.
    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    await sleep(140);
    expect(status(dnd)).toBe('idle');
    expect(starts).toBe(0);

    fire(window, 'pointerup', 250, 250, 1, 'touch');
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should suppress touch scrolling only once a drag activates', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ touch: touchPointer() }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');

    // Below the threshold the browser still owns touch scrolling.
    const before = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(false);

    await moveWindow(60, 60, 1, 'touch');
    expect(status(dnd)).toBe('dragging');
    const during = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);

    fire(window, 'pointerup', 60, 60, 1, 'touch');
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should read touch strategy getter options reactively', async () => {
    let delay = $state(10000);
    let suppressScroll = $state(false);
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({
        touch: touchPointer({
          get delay() {
            return delay;
          },
          get suppressScroll() {
            return suppressScroll;
          },
        }),
      }),
    ]);

    // First gesture reads and caches the initial normalized options.
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    fire(window, 'pointerup', 10, 10, 1, 'touch');
    expect(status(dnd)).toBe('idle');

    delay = 0;
    suppressScroll = true;
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    await moveWindow(60, 60, 1, 'touch');
    expect(status(dnd)).toBe('dragging');
    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    fire(window, 'pointerup', 60, 60, 1, 'touch');
    dispose();
  });

  it('should ignore touch pointers without a touch strategy', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    await moveWindow(80, 80, 1, 'touch');
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80, 1, 'touch');
    dispose();
  });

  it('should allow native touch scrolling when suppressScroll is disabled', async () => {
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ touch: touchPointer({ suppressScroll: false }) }),
    ]);
    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    await moveWindow(80, 80, 1, 'touch');
    expect(status(dnd)).toBe('dragging');

    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    window.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);

    fire(window, 'pointerup', 80, 80, 1, 'touch');
    dispose();
  });

  it('should delegate touch handling to a custom strategy', async () => {
    let activates = 0;
    let disposes = 0;
    let moves = 0;
    let receivedEl: unknown;
    const strategy: TouchPointerStrategy = () => ({
      start: (context) => {
        receivedEl = context.element;
        return {
          delay: 0,
          activatesOnHold: false,
          onMove: () => {
            moves++;
            return 'continue';
          },
          onActivate: () => {
            activates++;
          },
          [Symbol.dispose]: () => {
            disposes++;
          },
        };
      },
      [Symbol.dispose]() {},
    });
    const { dnd, sourceEl, dispose } = setup([
      pointerSensor({ touch: strategy }),
    ]);

    fire(sourceEl, 'pointerdown', 10, 10, 1, 'touch');
    await moveWindow(80, 80, 1, 'touch');
    expect(receivedEl).toBe(sourceEl);
    expect(status(dnd)).toBe('dragging');
    expect(activates).toBe(1);
    expect(moves).toBeGreaterThan(0);
    expect(disposes).toBe(0);

    fire(window, 'pointerup', 80, 80, 1, 'touch');
    expect(disposes).toBe(1);
    expect(activates).toBe(1);
    dispose();
  });

  it('should keep keyboard control after focus moves and restore focus', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
    ]);

    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('dragging');

    // Keys dispatched on <body> (focus elsewhere) still drive the drag.
    fireKey(document.body, 'ArrowRight');
    fireKey(document.body, 'ArrowDown');
    fireKey(document.body, 'ArrowDown');
    fireKey(document.body, 'ArrowRight');
    expect(isOver(droppables(dnd).get('dst')!)).toBe(true);

    fireKey(document.body, 'Escape');
    expect(status(dnd)).toBe('idle');
    expect(document.activeElement).toBe(sourceEl);

    dispose();
  });

  it('should restore keyboard focus after a live DOM reorder moves the source', async () => {
    const { sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
    ]);

    fireKey(sourceEl, ' ');
    fireKey(sourceEl, 'ArrowRight');
    expect(document.activeElement).toBe(sourceEl);

    // Moving a focused node in the DOM blurs it in browsers.
    sourceEl.remove();
    document.body.appendChild(sourceEl);
    expect(document.activeElement).not.toBe(sourceEl);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(sourceEl);

    dispose();
  });

  it('should restore the absence of a tabindex attribute on cleanup', () => {
    const { sourceEl, detachSource, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    // The sensor raised the property so the element can pick up a drag.
    expect(sourceEl.hasAttribute('tabindex')).toBe(true);
    expect(sourceEl.tabIndex).toBe(0);

    detachSource();
    // No attribute was there before binding, so none may remain after.
    expect(sourceEl.hasAttribute('tabindex')).toBe(false);
    dispose();
  });

  it('should preserve an explicit negative tabindex on cleanup', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [keyboardSensor({ navigation: pointerNavigation() })],
    });
    const el = document.createElement('div');
    el.setAttribute('tabindex', '-1');
    document.body.appendChild(el);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const detach = drag(draggable)(el) as () => void;
    expect(el.tabIndex).toBe(0);

    detach();
    expect(el.getAttribute('tabindex')).toBe('-1');

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should normalize non-canonical tabindex values on cleanup', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [keyboardSensor({ navigation: pointerNavigation() })],
    });
    const el = document.createElement('div');
    el.setAttribute('tabindex', '-01');
    document.body.appendChild(el);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const detach = drag(draggable)(el) as () => void;
    expect(el.getAttribute('tabindex')).toBe('0');

    detach();
    // Invalid/non-canonical input normalizes to its integer form.
    expect(el.getAttribute('tabindex')).toBe('-1');

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should parse tabindex semantically through the DOM adapter', () => {
    const el = document.createElement('div');
    expect(platform.tabIndexOf(el)).toBeNull();

    el.setAttribute('tabindex', '01');
    expect(platform.tabIndexOf(el)).toBe(1);
    el.setAttribute('tabindex', 'invalid');
    expect(platform.tabIndexOf(el)).toBeNull();
    el.setAttribute('tabindex', '-1');
    expect(platform.tabIndexOf(el)).toBe(-1);

    platform.setTabIndex(el, 0);
    expect(el.getAttribute('tabindex')).toBe('0');
    platform.setTabIndex(el, null);
    expect(el.hasAttribute('tabindex')).toBe(false);
  });

  it('should support sharing one sensor instance across contexts', () => {
    const sensor = keyboardSensor({
      navigation: pointerNavigation(),
      announce: keyboardAnnouncements({
        createAnnouncer: platform.createAnnouncer,
      }),
    });
    const a = setup([sensor]);
    const b = setup([sensor]);

    fireKey(a.sourceEl, ' ');
    expect(status(a.dnd)).toBe('dragging');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);

    // Disposing context A removes only its own instance state (bindings,
    // subscriptions, live region); context B is untouched.
    a.dispose();
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);

    fireKey(b.sourceEl, ' ');
    expect(status(b.dnd)).toBe('dragging');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);

    b.dispose();
  });

  it('should update shape and inspect context state', () => {
    const { dnd, dispose } = setup();
    const op = startDrag(dnd, {
      pointerId: 7,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    updateShape(op, { left: 100, top: 120, width: 20, height: 30 });
    expect(shapeOf(op)).toEqual({
      left: 100,
      top: 120,
      width: 20,
      height: 30,
    });

    const snapshot = inspectDnd(dnd);
    expect(snapshot).toMatchObject({
      disposed: false,
      status: 'dragging',
      draggables: ['src'],
      droppables: ['dst'],
      operations: [
        {
          pointerId: 7,
          kind: 'pointer',
          driver: 'point',
          sourceId: 'src',
          targetId: undefined,
          current: { x: 10, y: 10 },
          initial: { x: 10, y: 10 },
        },
      ],
    });

    stopDrag(dnd, 7, { canceled: true });
    expect(inspectDnd(dnd).status).toBe('idle');
    dispose();
  });

  // ── Ported from dnd-kit’s abstract/collision suites and
  //    pragmatic-drag-and-drop’s event-ordering, monitor and
  //    changes-during-a-drag suites. Semantics that deliberately differ
  //    in this library (lazy-at-drop payloads, composable modifiers,
  //    single-target stops) are pinned as-is instead of ported verbatim.

  it('should call monitors in subscription order and move resubscriptions last', () => {
    const { dnd, dispose } = setup();
    const order: string[] = [];
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    const run = (pointerId: number) => {
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 10, y: 10 },
        shape,
      });
      stopDrag(dnd, pointerId, { canceled: true });
    };
    const offA = subscribe(dnd, 'start', () => order.push('a'));
    const offB = subscribe(dnd, 'start', () => order.push('b'));
    const offC = subscribe(dnd, 'start', () => order.push('c'));

    run(1);
    expect(order).toEqual(['a', 'b', 'c']);

    // Resubscribing moves a handler to the back of the order…
    offB();
    offB(); // …and double-unsubscribing is a harmless no-op.
    const offB2 = subscribe(dnd, 'start', () => order.push('b'));
    order.length = 0;
    run(2);
    expect(order).toEqual(['a', 'c', 'b']);

    expect(() => {
      offB();
      offB2();
    }).not.toThrow();
    order.length = 0;
    run(3);
    expect(order).toEqual(['a', 'c']);

    offA();
    offC();
    dispose();
  });

  it('should not call monitors added or removed during dispatch for that event', () => {
    const { dnd, dispose } = setup();
    const calls: string[] = [];
    let offB: () => void = () => {};
    let mutated = false;
    const offC = subscribe(dnd, 'move', () => calls.push('c'));
    offC();
    const offA = subscribe(dnd, 'move', () => {
      calls.push('a');
      if (!mutated) {
        mutated = true;
        // Removing B mid-dispatch: B must not hear this event. Adding C
        // mid-dispatch: C must not hear this event either.
        offB();
        subscribe(dnd, 'move', () => calls.push('late'));
      }
    });
    offB = subscribe(dnd, 'move', () => calls.push('b'));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 20, y: 20 });
    expect(calls).toEqual(['a']);
    calls.length = 0;
    moveDrag(dnd, 1, { x: 30, y: 30 });
    expect(calls).toEqual(['a', 'late']);

    stopDrag(dnd, 1, { canceled: true });
    offA();
    dispose();
  });

  it('should notify the registry for droppables and for handle changes', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const events: unknown[] = [];
    const handleEvents: unknown[] = [];
    const offDroppable = subscribe(dnd, 'droppable', (event) =>
      events.push(event)
    );
    const offHandles = subscribeHandles(dnd, (entity) =>
      handleEvents.push(entity)
    );
    const el = document.createElement('div');
    const handle = document.createElement('span');
    document.body.append(el);
    el.appendChild(handle);

    const droppable = createDroppable(dnd, { id: 'dst' });
    const detachDrop = drop(droppable)(el) as () => void;
    detachDrop();

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const detachHandle = dragHandle(draggable)(handle) as () => void;
    detachHandle();

    expect(events).toEqual([
      { type: 'droppable', entity: droppable, added: true },
      { type: 'droppable', entity: droppable, added: false },
    ]);
    expect(handleEvents).toEqual([draggable, draggable]);

    offDroppable();
    offHandles();
    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should cancel the previous drag when the same pointer starts a new source', () => {
    const { dnd, dispose } = setup();
    const secondEl = document.createElement('div');
    secondEl.style.cssText =
      'position:absolute;left:0;top:60px;width:50px;height:50px;';
    document.body.appendChild(secondEl);
    const detachSecond = drag(
      createDraggable(dnd, { id: 'src2', data: () => ({ value: 1 }) })
    )(secondEl) as () => void;
    const finishes: string[] = [];
    subscribe(dnd, 'finish', ({ op, reason }) =>
      finishes.push(`${String(op.pointerId)}:${op.sourceId}:${reason}`)
    );
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src2',
      point: { x: 10, y: 70 },
      shape,
    });

    expect(finishes).toEqual(['1:src:cancel']);
    expect(operations(dnd).size).toBe(1);
    expect(operation(dnd)?.sourceId).toBe('src2');

    stopDrag(dnd, 1, { canceled: true });
    detachSecond();
    secondEl.remove();
    dispose();
  });

  it('should ignore moves and stops for unknown pointers and double stops', () => {
    const { dnd, dispose } = setup();
    let finishes = 0;
    subscribe(dnd, 'finish', () => finishes++);

    expect(() => moveDrag(dnd, 999, { x: 1, y: 1 })).not.toThrow();
    expect(() => stopDrag(dnd, 999)).not.toThrow();
    expect(finishes).toBe(0);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    stopDrag(dnd, 1, { canceled: true });
    stopDrag(dnd, 1, { canceled: true });
    expect(finishes).toBe(1);

    dispose();
  });

  it('should allow consecutive drags with fully reset state between them', () => {
    let drops = 0;
    const { dnd, draggable, droppable, dispose } = setup([], {
      onDrop: () => drops++,
    });
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    for (const pointerId of [1, 2, 3]) {
      startDrag(dnd, {
        pointerId,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 10, y: 10 },
        shape,
      });
      moveDrag(dnd, pointerId, { x: 250, y: 250 });
      expect(isDragged(draggable)).toBe(true);
      expect(isOver(droppable)).toBe(true);
      stopDrag(dnd, pointerId);
      expect(status(dnd)).toBe('idle');
      expect(isDragged(draggable)).toBe(false);
      expect(isOver(droppable)).toBe(false);
    }
    expect(drops).toBe(3);

    dispose();
  });

  it('should read drop data lazily at drop time, preserving identity', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    let calls = 0;
    let payload: Item = { value: 1 };
    const dropped: unknown[] = [];
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => {
        calls++;
        return payload;
      },
    });
    const droppable = createDroppable(dnd, {
      id: 'dst',
      onDrop: ({ data }) => dropped.push(data),
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);
    expect(payloadOf(draggable)).toBe(payload);
    calls = 0;

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    // Moves never collect the payload: it is read once, at drop.
    expect(calls).toBe(0);
    payload = { value: 99 };
    stopDrag(dnd, 1);
    expect(calls).toBe(1);
    // The live object itself, not a clone.
    expect(dropped).toEqual([payload]);
    expect(dropped[0]).toBe(payload);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should deliver undefined data when an optional payload omits data', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item | undefined>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);

    let dropped: unknown = 'sentinel';
    const draggable = createDraggable(dnd, { id: 'src' });
    const droppable = createDroppable(dnd, {
      id: 'dst',
      onDrop: ({ data }) => {
        dropped = data;
      },
    });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('dst');
    expect(collisions(dnd, operation(dnd)!).map((c) => c.droppable.id)).toEqual(
      ['dst']
    );
    stopDrag(dnd, 1);
    expect(dropped).toBeUndefined();

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should fire enter/leave/over only on target changes across A → B → none → A', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const els: Record<string, HTMLDivElement> = {};
    for (const [id, left] of [
      ['a', 200],
      ['b', 400],
    ] as const) {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;left:${left}px;top:200px;width:100px;height:100px;`;
      document.body.appendChild(el);
      els[id] = el;
    }
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.appendChild(sourceEl);

    const sequence: string[] = [];
    const overs: (string | undefined)[] = [];
    subscribe(dnd, 'over', ({ targetId }) => overs.push(targetId));
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);
    for (const id of ['a', 'b'] as const) {
      drop(
        createDroppable(dnd, {
          id,
          onEnter: () => sequence.push(`enter:${id}`),
          onLeave: () => sequence.push(`leave:${id}`),
        })
      )(els[id]!);
    }

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    // Still inside A: no second enter, no second over.
    moveDrag(dnd, 1, { x: 260, y: 260 });
    moveDrag(dnd, 1, { x: 450, y: 250 });
    moveDrag(dnd, 1, { x: 900, y: 900 });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1, { canceled: true });

    // The final leave:a comes from the stop itself, which leaves the
    // still-current target before finishing.
    expect(sequence).toEqual([
      'enter:a',
      'leave:a',
      'enter:b',
      'leave:b',
      'enter:a',
      'leave:a',
    ]);
    expect(overs).toEqual(['a', 'b', undefined, 'a']);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    els['a']!.remove();
    els['b']!.remove();
  });

  it('should ignore a reentrant moveDrag while a drop is being delivered', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const make = (id: string, left: number) => {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;left:${left}px;top:200px;width:100px;height:100px;`;
      document.body.appendChild(el);
      return el;
    };
    const sourceEl = make('src', 0);
    sourceEl.style.top = '0px';
    const elA = make('a', 200);
    const elB = make('b', 400);
    let entersB = 0;
    let finishes = 0;
    subscribe(dnd, 'finish', () => finishes++);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);
    drop(
      createDroppable(dnd, {
        id: 'a',
        onDrop: () => {
          // Movement during delivery (stop in flight) is rejected: the
          // outer stop owns this operation.
          moveDrag(dnd, 1, { x: 450, y: 250 });
        },
      })
    )(elA);
    drop(
      createDroppable(dnd, {
        id: 'b',
        onEnter: () => entersB++,
      })
    )(elB);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1);

    expect(entersB).toBe(0);
    expect(finishes).toBe(1);
    expect(status(dnd)).toBe('idle');

    dnd[Symbol.dispose]();
    sourceEl.remove();
    elA.remove();
    elB.remove();
  });

  it('should run plugin setups and cleanups in order, exactly once', () => {
    const order: string[] = [];
    const plugin =
      (name: string): DndPlugin<Item, DomPlatform> =>
      () => {
        order.push(`init:${name}`);
        return () => order.push(`cleanup:${name}`);
      };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [plugin('a'), plugin('b'), plugin('c')],
    });
    expect(order).toEqual(['init:a', 'init:b', 'init:c']);

    dnd[Symbol.dispose]();
    expect(order).toEqual([
      'init:a',
      'init:b',
      'init:c',
      'cleanup:a',
      'cleanup:b',
      'cleanup:c',
    ]);

    // Disposal is idempotent: cleanups never re-run.
    dnd[Symbol.dispose]();
    expect(order.filter((entry) => entry.startsWith('cleanup'))).toHaveLength(
      3
    );
  });

  it('should clear and mark disposed when a cleanup throws', () => {
    const order: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [
        () => () => {
          order.push('a');
          throw new Error('cleanup boom');
        },
        () => () => order.push('b'),
      ],
    });
    const sourceEl = document.createElement('div');
    document.body.append(sourceEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    expect(() => dnd[Symbol.dispose]()).toThrow('cleanup boom');
    expect(order).toEqual(['a']);
    expect(inspectDnd(dnd).disposed).toBe(true);
    expect(draggables(dnd).size).toBe(0);
    expect(() => subscribe(dnd, 'start', () => {})).toThrow(/disposed/);

    // Disposal remains idempotent after a throwing cleanup.
    dnd[Symbol.dispose]();
    sourceEl.remove();
  });

  it('should finish disposal when a cancel handler throws', () => {
    const order: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [() => () => order.push('cleanup')],
    });
    subscribe(dnd, 'cancel', () => {
      throw new Error('cancel boom');
    });
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'missing',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });

    expect(() => dnd[Symbol.dispose]()).toThrow('cancel boom');
    expect(status(dnd)).toBe('idle');
    expect(order).toEqual(['cleanup']);
    expect(inspectDnd(dnd).disposed).toBe(true);
  });

  it('should keep event dispatch fail-fast', () => {
    const seen: string[] = [];
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [],
    });
    subscribe(dnd, 'start', () => {
      seen.push('first');
      throw new Error('handler boom');
    });
    subscribe(dnd, 'start', () => seen.push('second'));

    expect(() =>
      startDrag(dnd, {
        pointerId: 1,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'missing',
        point: { x: 0, y: 0 },
        shape: { left: 0, top: 0, width: 10, height: 10 },
      })
    ).toThrow('handler boom');
    expect(seen).toEqual(['first']);

    dnd[Symbol.dispose]();
  });

  it('should not register a drag when a beforeStart handler throws', () => {
    // `beforeStart` is emitted before registration, so a throw there
    // propagates with nothing to clean up. (Throws from `start`/`onStart`
    // handlers are a contract violation — see the `DndPlugin` contract in
    // dnd.ts: handlers must not throw, and the library does not catch
    // consumer errors or compensate for them.)
    const { dnd, dispose } = setup();
    const shape = { left: 0, top: 0, width: 50, height: 50 };
    const init = {
      pointerId: 1,
      kind: 'pointer' as const,
      driver: 'point' as const,
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    };
    let starts = 0;
    const offStart = subscribe(dnd, 'start', () => starts++);

    const offBefore = subscribe(dnd, 'beforeStart', () => {
      throw new Error('before boom');
    });
    expect(() => startDrag(dnd, init)).toThrow('before boom');
    expect(starts).toBe(0);
    expect(operations(dnd).size).toBe(0);
    offBefore();

    const op = startDrag(dnd, init);
    expect(operations(dnd).get(1)).toBe(op);
    stopDrag(dnd, 1, { canceled: true });

    offStart();
    dispose();
  });

  it('should apply descriptor options replaced mid-drag on the next move', () => {
    const { dnd, draggable, sourceEl, detachSource, dispose } = setup();

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 60, y: 60 });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 60, y: 60 });

    // Detaching the old attachment and binding a replacement descriptor for
    // the same id updates the current options without canceling the active
    // operation: the new modifiers govern the very next move.
    const recreated = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      modifiers: [restrictToAxis('x')],
    });
    expect(recreated).not.toBe(draggable);
    detachSource();
    drag(recreated)(sourceEl);
    expect(status(dnd)).toBe('dragging');
    expect(draggables(dnd).get('src')).toBe(recreated);
    moveDrag(dnd, 1, { x: 250, y: 500 });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 250, y: 10 });

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should drop on the remaining collision when the winner is removed mid-drag', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    const targetBEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    targetBEl.style.cssText = targetEl.style.cssText;
    document.body.append(sourceEl, targetEl, targetBEl);

    const drops: string[] = [];
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    const detachA = drop(
      createDroppable(dnd, { id: 'a', onDrop: () => drops.push('a') })
    )(targetEl) as () => void;
    drop(createDroppable(dnd, { id: 'b', onDrop: () => drops.push('b') }))(
      targetBEl
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    // Identical rects and scores: the first registered wins the tie.
    expect(targetIdOf(operation(dnd)!)).toBe('a');

    detachA();
    stopDrag(dnd, 1);
    expect(drops).toEqual(['b']);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
    targetBEl.remove();
  });

  it('should drop on a droppable registered mid-drag under a stationary pointer', () => {
    const { dnd, dispose } = setup();
    let dropped = false;
    const lateEl = document.createElement('div');
    lateEl.style.cssText =
      'position:absolute;left:550px;top:550px;width:100px;height:100px;';
    document.body.appendChild(lateEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 600, y: 600 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();

    const late = createDroppable(dnd, {
      id: 'late',
      onDrop: () => {
        dropped = true;
      },
    });
    drop(late)(lateEl);

    stopDrag(dnd, 1);
    expect(dropped).toBe(true);

    dispose();
    lateEl.remove();
  });

  it('should clear and restore the target as a droppable is disabled and re-enabled mid-drag', () => {
    let disabled = false;
    let drops = 0;
    const { dnd, droppable, dispose } = setup([], {
      disabled: () => disabled,
      onDrop: () => drops++,
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(isOver(droppable)).toBe(true);

    disabled = true;
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(isOver(droppable)).toBe(false);
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();

    // Re-enabling with the pointer stationary: the stop-time
    // re-resolution picks the droppable up again and drops on it.
    disabled = false;
    stopDrag(dnd, 1);
    expect(drops).toBe(1);

    dispose();
  });

  it('should honor accepts against the actual source and its mid-drag replacement', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const otherEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    otherEl.style.cssText =
      'position:absolute;left:0;top:60px;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, otherEl, targetEl);

    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    drag(createDraggable(dnd, { id: 'other', data: () => ({ value: 2 }) }))(
      otherEl
    );
    const onlySrc = createDroppable(dnd, {
      id: 'dst',
      accepts: (candidate): candidate is Draggable<Item, Item, DomPlatform> =>
        candidate.id === 'src',
    });
    const detachOnlySrc = drop(onlySrc)(targetEl) as () => void;
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'other',
      point: { x: 10, y: 70 },
      shape,
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(collisions(dnd, operation(dnd)!)).toEqual([]);
    stopDrag(dnd, 1, { canceled: true });

    // Replacing the droppable's options mid-drag flips eligibility for
    // the live operation without any re-registration.
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    moveDrag(dnd, 2, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('dst');
    const replaced = createDroppable(dnd, {
      id: 'dst',
      accepts: (_candidate): _candidate is Draggable<Item, Item, DomPlatform> =>
        false,
    });
    expect(replaced).not.toBe(onlySrc);
    detachOnlySrc();
    drop(replaced)(targetEl);
    expect(status(dnd)).toBe('dragging');
    expect(droppables(dnd).get('dst')).toBe(replaced);
    expect(collisions(dnd, operation(dnd)!)).toEqual([]);
    let finishReason: string | undefined;
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });
    stopDrag(dnd, 2);
    expect(finishReason).toBe('cancel');

    dnd[Symbol.dispose]();
    sourceEl.remove();
    otherEl.remove();
    targetEl.remove();
  });

  it('should re-rank collisions when priority or detector options are replaced mid-drag', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    const targetBEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    targetBEl.style.cssText = targetEl.style.cssText;
    document.body.append(sourceEl, targetEl, targetBEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    const dropA = createDroppable(dnd, { id: 'a', detect: () => 10 });
    const dropB = createDroppable(dnd, { id: 'b', detect: () => 5 });
    const detachA = drop(dropA)(targetEl) as () => void;
    const detachB = drop(dropB)(targetBEl) as () => void;

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual(['b', 'a']);

    // Priority is read live on every pass: re-binding a descriptor for 'a'
    // with a higher priority re-ranks the stationary pointer's collisions
    // immediately.
    const replacedA = createDroppable(dnd, {
      id: 'a',
      priority: 5,
      detect: () => 10,
    });
    expect(replacedA).not.toBe(dropA);
    detachA();
    drop(replacedA)(targetEl);
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual(['a', 'b']);

    // A detector replaced with a permanent miss removes the collision.
    detachB();
    drop(createDroppable(dnd, { id: 'b', priority: 9, detect: () => null }))(
      targetBEl
    );
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual(['a']);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
    targetBEl.remove();
  });

  it('should cancel (not drop) when the source is removed mid-drag', () => {
    let drops = 0;
    let finishReason: string | undefined;
    const { dnd, droppable, detachSource, dispose } = setup([], {
      onDrop: () => drops++,
    });
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(isOver(droppable)).toBe(true);

    detachSource();
    moveDrag(dnd, 1, { x: 260, y: 260 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(isOver(droppable)).toBe(false);

    stopDrag(dnd, 1);
    expect(drops).toBe(0);
    expect(finishReason).toBe('cancel');

    dispose();
  });

  it('should cancel and clean up when the source data() throws on drop', () => {
    let drops = 0;
    let beforeDropCalls = 0;
    const { dnd, droppable, sourceEl, detachSource, dispose } = setup([], {
      onDrop: () => drops++,
    });
    detachSource();
    const replacement = createDraggable(dnd, {
      id: 'src',
      data: () => {
        throw new Error('source data unavailable');
      },
      onBeforeDrop: () => {
        beforeDropCalls++;
      },
    });
    drag(replacement)(sourceEl);

    const sequence: string[] = [];
    subscribe(dnd, 'start', () => sequence.push('start'));
    subscribe(dnd, 'over', () => sequence.push('over'));
    subscribe(dnd, 'beforeDrop', () => sequence.push('beforeDrop'));
    let cancelReason: string | undefined;
    subscribe(dnd, 'cancel', ({ reason }) => {
      cancelReason = reason;
      sequence.push('cancel');
    });
    subscribe(dnd, 'finish', ({ reason }) => sequence.push(`finish:${reason}`));

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(sequence).toEqual(['start', 'over']);
    expect(isOver(droppable)).toBe(true);

    expect(() => stopDrag(dnd, 1)).toThrow('source data unavailable');

    expect(sequence).toEqual([
      'start',
      'over',
      'beforeDrop',
      'cancel',
      'finish:cancel',
    ]);
    expect(drops).toBe(0);
    expect(beforeDropCalls).toBe(0);
    expect(cancelReason).toBe('payload-error');
    expect(status(dnd)).toBe('idle');
    expect(operations(dnd).size).toBe(0);
    expect(isDragged(replacement)).toBe(false);
    expect(isOver(droppable)).toBe(false);

    dispose();
  });

  it('should target an element that is both the draggable and the droppable', () => {
    // Ported from dnd-kit's drag-event-order suite: a self-droppable
    // source still receives start before over.
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.appendChild(el);
    const order: string[] = [];
    subscribe(dnd, 'start', () => order.push('start'));
    subscribe(dnd, 'over', () => order.push('over'));

    drag(createDraggable(dnd, { id: 'self', data: () => ({ value: 1 }) }))(el);
    drop(
      createDroppable(dnd, { id: 'self', onDrop: () => order.push('drop') })
    )(el);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'self',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 20, y: 20 });
    stopDrag(dnd, 1);

    expect(order).toEqual(['start', 'over', 'drop']);

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should break score ties by registration order', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    const targetBEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    targetBEl.style.cssText = targetEl.style.cssText;
    document.body.append(sourceEl, targetEl, targetBEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    drop(createDroppable(dnd, { id: 'first' }))(targetEl);
    drop(createDroppable(dnd, { id: 'second' }))(targetBEl);

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 250, y: 250 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(resolveTarget(dnd, op)?.id).toBe('first');
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual([
      'first',
      'second',
    ]);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
    targetBEl.remove();
  });

  it('should target by closestCenter from arbitrarily far away', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const nearEl = document.createElement('div');
    const farEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    nearEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    farEl.style.cssText =
      'position:absolute;left:600px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, nearEl, farEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    drop(createDroppable(dnd, { id: 'near', detect: closestCenter }))(nearEl);
    drop(createDroppable(dnd, { id: 'far', detect: closestCenter }))(farEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    // The pointer is inside neither rect, yet closestCenter never misses.
    moveDrag(dnd, 1, { x: 600, y: 400 });
    expect(targetIdOf(operation(dnd)!)).toBe('far');
    moveDrag(dnd, 1, { x: 100, y: 100 });
    expect(targetIdOf(operation(dnd)!)).toBe('near');

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    nearEl.remove();
    farEl.remove();
  });

  it('should target by rectIntersection using the translated shape when the pointer is outside', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    drop(createDroppable(dnd, { id: 'dst', detect: rectIntersection }))(
      targetEl
    );

    const op = startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    // The source starts far from the target; only the translated dragged
    // shape overlaps after the move.
    moveDrag(dnd, 1, { x: 100, y: 100 });
    expect(targetIdOf(op)).toBeUndefined();
    // Pointer (250, 180) is above the target (200..300, 200..300), while the
    // translated shape (240..290, 170..220) overlaps it.
    moveDrag(dnd, 1, { x: 250, y: 180 });
    expect(targetIdOf(op)).toBe('dst');

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should translate rectIntersection geometry during pointer sensor drags', async () => {
    const { dnd, droppable, sourceEl, dispose } = setup([pointerSensor()], {
      detect: rectIntersection,
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    // Activate at (40, 40), then move the pointer past the target's right edge.
    await moveWindow(40, 40);
    await moveWindow(310, 250);
    expect(targetIdOf(operation(dnd)!)).toBe('dst');
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 310, 250);
    dispose();
  });

  it('should exclude droppables whose element is disconnected, then include them again', () => {
    const { dnd, targetEl, dispose } = setup();
    targetEl.remove();

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(collisions(dnd, operation(dnd)!)).toEqual([]);

    document.body.appendChild(targetEl);
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('dst');

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should exclude a disconnected closestCenter droppable everywhere, and accepts() agrees', () => {
    // `closestCenter` never misses, so at the pointer used here (and
    // at the origin, where a disconnected element measures as a zero
    // rect) it would target the phantom droppable if eligibility
    // only required having an element.
    const { dnd, draggable, droppable, targetEl, dispose } = setup([], {
      detect: closestCenter,
    });
    targetEl.remove();
    expect(accepts(droppable, draggable)).toBe(false);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();
    expect(collisions(dnd, operation(dnd)!)).toEqual([]);
    moveDrag(dnd, 1, { x: 0, y: 0 });
    expect(targetIdOf(operation(dnd)!)).toBeUndefined();

    document.body.appendChild(targetEl);
    expect(accepts(droppable, draggable)).toBe(true);
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('dst');

    stopDrag(dnd, 1, { canceled: true });
    dispose();
  });

  it('should call platform capabilities as methods (this preserved)', () => {
    const methodPlatform: Platform<HTMLElement> = {
      rectOf(el) {
        return el.getBoundingClientRect();
      },
      isAttached(el) {
        return this.rectOf(el).width >= 0 && el.isConnected;
      },
    };
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform: methodPlatform,
    });
    const sourceEl = document.createElement('div');
    const targetEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    targetEl.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(sourceEl, targetEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    expect(accepts(droppable, draggable)).toBe(true);
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(targetIdOf(operation(dnd)!)).toBe('dst');

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should measure layoutRectOf from the layout box, ignoring transforms', () => {
    // Ported from dnd-kit's collision-geometry/animation-measurement
    // suites: in-flight transforms must not skew hit geometry.
    const parent = document.createElement('div');
    parent.style.cssText =
      'position:absolute;left:200px;top:100px;width:300px;height:300px;transform:translate(50px, 60px);';
    const child = document.createElement('div');
    child.style.cssText =
      'position:absolute;left:10px;top:20px;width:50px;height:40px;transform:translate(100px, 100px);';
    parent.appendChild(child);
    document.body.appendChild(parent);

    const layout = layoutRectOf(child);
    expect(layout.left).toBe(210);
    expect(layout.top).toBe(120);
    expect(layout.width).toBe(50);
    expect(layout.height).toBe(40);
    // The visual rect really is displaced — layoutRectOf is not just an
    // alias for getBoundingClientRect here.
    expect(child.getBoundingClientRect().left).toBe(360);

    parent.remove();
  });

  it('should measure SVG elements with layoutRectOf', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.cssText =
      'position:absolute;left:130px;top:70px;width:40px;height:30px;';
    document.body.append(svg);
    try {
      const layout = layoutRectOf(svg);
      expect(layout.left).toBe(130);
      expect(layout.top).toBe(70);
      expect(layout.width).toBe(40);
      expect(layout.height).toBe(30);
    } finally {
      svg.remove();
    }
  });

  it('should measure layoutRectOf through nested scrollers and borders', () => {
    const outer = document.createElement('div');
    outer.style.cssText =
      'position:absolute;left:100px;top:80px;width:300px;height:200px;' +
      'border:7px solid;padding:5px;overflow:auto;';
    const spacer = document.createElement('div');
    spacer.style.cssText = 'width:600px;height:500px;';
    const target = document.createElement('div');
    target.style.cssText =
      'width:50px;height:40px;margin-left:13px;margin-top:11px;';
    outer.append(spacer, target);
    document.body.appendChild(outer);
    outer.scrollTop = 135;
    outer.scrollLeft = 22;

    const layout = layoutRectOf(target);
    const viewport = target.getBoundingClientRect();
    // The target is scrolled below the clip box and partially past its left
    // padding edge, so the clipped layout rect collapses to zero height and
    // starts at the scroller's padding edge.
    const outerBox = layoutRectOf(outer);
    const clipLeft = outerBox.left + outer.clientLeft;
    const clipRight = clipLeft + outer.clientWidth;
    expect(layout.left).toBe(Math.max(viewport.left, clipLeft));
    expect(layout.right).toBe(Math.min(viewport.right, clipRight));
    expect(layout.width).toBe(
      Math.max(
        0,
        Math.min(viewport.right, clipRight) - Math.max(viewport.left, clipLeft)
      )
    );
    expect(layout.top).toBe(viewport.top);
    expect(layout.height).toBe(0);

    // Scrolled into view and back to the left edge it matches the viewport.
    outer.scrollTop = 461;
    outer.scrollLeft = 0;
    const visible = layoutRectOf(target);
    const visibleViewport = target.getBoundingClientRect();
    expect(visible.left).toBe(visibleViewport.left);
    expect(visible.top).toBe(visibleViewport.top);
    expect(visible.width).toBe(50);
    expect(visible.height).toBe(40);

    outer.remove();
  });

  it('should clip layoutRectOf to overflow ancestors padding boxes', () => {
    const outer = document.createElement('div');
    outer.style.cssText =
      'position:absolute;left:100px;top:80px;width:200px;height:100px;' +
      'border:6px solid;padding:4px;overflow:hidden;';
    const target = document.createElement('div');
    target.style.cssText =
      'position:absolute;left:-20px;top:-10px;width:80px;height:60px;';
    outer.appendChild(target);
    document.body.appendChild(outer);

    const layout = layoutRectOf(target);
    expect(layout.left).toBe(106);
    expect(layout.top).toBe(86);
    expect(layout.right).toBe(166);
    expect(layout.bottom).toBe(136);
    expect(layout.width).toBe(60);
    expect(layout.height).toBe(50);

    outer.remove();
  });

  it('should not clip absolutely positioned elements outside their containing block chain', () => {
    const positioned = document.createElement('div');
    positioned.style.cssText =
      'position:absolute;left:100px;top:100px;width:200px;height:200px;';
    const clipper = document.createElement('div');
    clipper.style.cssText = 'width:50px;height:50px;overflow:hidden;';
    const target = document.createElement('div');
    target.style.cssText =
      'position:absolute;left:150px;top:10px;width:40px;height:20px;';
    clipper.appendChild(target);
    positioned.appendChild(clipper);
    document.body.appendChild(positioned);

    const layout = layoutRectOf(target);
    expect(layout.left).toBe(250);
    expect(layout.top).toBe(110);
    expect(layout.width).toBe(40);
    expect(layout.height).toBe(20);

    positioned.remove();
  });

  it('should clip fixed elements inside a transformed containing block', () => {
    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      'position:absolute;left:100px;top:100px;width:200px;height:100px;' +
      'overflow:hidden;transform:translateZ(0);';
    const target = document.createElement('div');
    target.style.cssText =
      'position:fixed;left:150px;top:0;width:80px;height:20px;';
    wrapper.appendChild(target);
    document.body.appendChild(wrapper);

    const layout = layoutRectOf(target);
    expect(layout.left).toBe(250);
    expect(layout.right).toBe(300);
    expect(layout.top).toBe(100);
    expect(layout.width).toBe(50);
    expect(layout.height).toBe(20);

    wrapper.remove();
  });

  it('should keep fixed elements independent of ancestor scrolling', () => {
    const spacer = document.createElement('div');
    spacer.style.height = '3000px';
    const scroller = document.createElement('div');
    scroller.style.cssText =
      'position:absolute;left:100px;top:80px;width:200px;height:150px;' +
      'border:7px solid;overflow:auto;';
    const inner = document.createElement('div');
    inner.style.height = '800px';
    const fixed = document.createElement('div');
    fixed.style.cssText =
      'position:fixed;left:20px;top:10px;width:50px;height:40px;';
    scroller.append(inner, fixed);
    document.body.append(spacer, scroller);
    scroller.scrollTop = 100;
    window.scrollTo(0, 200);

    const layout = layoutRectOf(fixed);
    expect(layout.left).toBe(20);
    expect(layout.top).toBe(10);
    expect(layout.width).toBe(50);
    expect(layout.height).toBe(40);

    window.scrollTo(0, 0);
    spacer.remove();
    scroller.remove();
  });

  it('should ignore only missing-pointer capture errors', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const setCapture = vi.spyOn(el, 'setPointerCapture');
    const hasCapture = vi.spyOn(el, 'hasPointerCapture');
    const releaseCapture = vi.spyOn(el, 'releasePointerCapture');

    setCapture.mockImplementation(() => {
      throw new DOMException('pointer is not active', 'NotFoundError');
    });
    expect(() => platform.capturePointer(el, 7)).not.toThrow();
    setCapture.mockImplementation(() => {
      throw new DOMException('pointer is inactive', 'InvalidStateError');
    });
    expect(() => platform.capturePointer(el, 7)).not.toThrow();
    setCapture.mockImplementation(() => {
      throw new DOMException('unsupported', 'NotSupportedError');
    });
    expect(() => platform.capturePointer(el, 7)).toThrow('unsupported');

    hasCapture.mockReturnValue(false);
    expect(() => platform.releasePointerCapture(el, 7)).not.toThrow();
    expect(releaseCapture).not.toHaveBeenCalled();

    hasCapture.mockReturnValue(true);
    releaseCapture.mockImplementation(() => {
      throw new DOMException('pointer is not active', 'NotFoundError');
    });
    expect(() => platform.releasePointerCapture(el, 7)).not.toThrow();
    releaseCapture.mockImplementation(() => {
      throw new DOMException('pointer is inactive', 'InvalidStateError');
    });
    expect(() => platform.releasePointerCapture(el, 7)).not.toThrow();
    releaseCapture.mockImplementation(() => {
      throw new DOMException('unexpected', 'NotSupportedError');
    });
    expect(() => platform.releasePointerCapture(el, 7)).toThrow('unexpected');

    setCapture.mockRestore();
    hasCapture.mockRestore();
    releaseCapture.mockRestore();
    el.remove();
  });

  it('should measure layoutRectOf with html/body margins, borders, padding and positioning', () => {
    const htmlEl = document.documentElement;
    const previousHtmlStyle = htmlEl.style.cssText;
    const previousBodyStyle = document.body.style.cssText;
    const target = document.createElement('div');
    document.body.append(target);
    const htmlBox = 'margin:10px;padding:8px;border:5px solid';
    const bodyBox = 'margin:20px;border:10px solid;padding:5px';
    const scenarios: Array<
      [name: string, html: string, body: string, target: string]
    > = [
      ['plain', '', '', ''],
      ['html margin', 'margin:10px', '', ''],
      ['body margin', '', 'margin:20px', ''],
      ['static box model', htmlBox, bodyBox, 'margin:7px'],
      [
        'relative body with offsets',
        htmlBox,
        `${bodyBox};position:relative;left:7px;top:9px`,
        'position:relative;left:15px;top:25px',
      ],
      [
        'relative body margins',
        htmlBox,
        `${bodyBox};position:relative`,
        'margin:7px',
      ],
      [
        'sticky body',
        htmlBox,
        `${bodyBox};position:sticky;top:10px`,
        'margin:7px',
      ],
      [
        'absolute body',
        htmlBox,
        `${bodyBox};position:absolute;left:7px;top:9px`,
        'position:absolute;left:15px;top:25px;margin:7px',
      ],
      [
        'fixed body',
        htmlBox,
        `${bodyBox};position:fixed;left:7px;top:9px`,
        'position:fixed;left:15px;top:25px;margin:7px',
      ],
    ];

    function transformTranslation(element: Element): { x: number; y: number } {
      const transform = getComputedStyle(element).transform;
      if (!transform || transform === 'none') {
        return { x: 0, y: 0 };
      }
      const matrix2d = /^matrix\(([^)]+)\)$/.exec(transform);
      if (matrix2d) {
        const values = matrix2d[1].split(',').map(Number);
        return { x: values[4] ?? 0, y: values[5] ?? 0 };
      }
      const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(transform);
      if (matrix3d) {
        const values = matrix3d[1].split(',').map(Number);
        return { x: values[12] ?? 0, y: values[13] ?? 0 };
      }
      return { x: 0, y: 0 };
    }

    const mismatches: string[] = [];
    try {
      for (const [name, htmlCss, bodyCss, targetCss] of scenarios) {
        htmlEl.style.cssText = htmlCss;
        document.body.style.cssText = bodyCss;
        target.style.cssText = `${targetCss};width:50px;height:40px`;
        window.scrollTo(0, 0);
        const viewport = target.getBoundingClientRect();
        const htmlOffset = transformTranslation(htmlEl);
        const bodyOffset = transformTranslation(document.body);
        const expectedLeft = viewport.left - htmlOffset.x - bodyOffset.x;
        const expectedTop = viewport.top - htmlOffset.y - bodyOffset.y;
        const layout = layoutRectOf(target);
        if (
          Math.abs(layout.left - expectedLeft) > 0.01 ||
          Math.abs(layout.top - expectedTop) > 0.01 ||
          layout.width !== 50 ||
          layout.height !== 40
        ) {
          mismatches.push(
            `${name}: expected ${expectedLeft},${expectedTop} (50x40), got ${layout.left},${layout.top} (${layout.width}x${layout.height})`
          );
        }
      }
    } finally {
      htmlEl.style.cssText = previousHtmlStyle;
      document.body.style.cssText = previousBodyStyle;
      target.remove();
      window.scrollTo(0, 0);
    }
    expect(mismatches).toEqual([]);
  });

  it('should not double-subtract window scroll with a positioned body', () => {
    const previousBodyStyle = document.body.style.cssText;
    const spacer = document.createElement('div');
    spacer.style.height = '3000px';
    const target = document.createElement('div');
    target.style.cssText =
      'position:absolute;left:13px;top:17px;width:50px;height:40px;';
    document.body.append(spacer, target);
    document.body.style.position = 'relative';
    try {
      window.scrollTo(0, 100);
      const viewport = target.getBoundingClientRect();
      const layout = layoutRectOf(target);
      expect(layout.left).toBeCloseTo(viewport.left, 0);
      expect(layout.top).toBeCloseTo(viewport.top, 0);
      expect(layout.width).toBe(50);
      expect(layout.height).toBe(40);
    } finally {
      window.scrollTo(0, 0);
      document.body.style.cssText = previousBodyStyle;
      spacer.remove();
      target.remove();
    }
  });

  // ── Ported from dnd-kit's pointer/keyboard sensor suites,
  //    pragmatic-drag-and-drop's drag-handle/event-ordering suites, and
  //    @hello-pangea/dnd's mouse/keyboard sensor integration suites.

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  it('should cancel a drag on pointercancel', async () => {
    let reason: string | undefined;
    let drops = 0;
    const { dnd, sourceEl, dispose } = setup([pointerSensor()], {
      onDrop: () => drops++,
    });
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointercancel', 250, 250);
    expect(status(dnd)).toBe('idle');
    expect(reason).toBe('cancel');
    expect(drops).toBe(0);

    dispose();
  });

  it('should discard a frame-queued move when the pointer is cancelled', async () => {
    // dnd-kit sensor-lifecycle: pointercancel discards a move still
    // waiting for its animation frame instead of activating from it.
    let starts = 0;
    let finishes = 0;
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    subscribe(dnd, 'start', () => starts++);
    subscribe(dnd, 'finish', () => finishes++);

    fire(sourceEl, 'pointerdown', 10, 10);
    // Queue a move past the threshold, then cancel before the frame.
    fire(window, 'pointermove', 250, 250);
    fire(window, 'pointercancel', 250, 250);
    await nextFrame();

    expect(starts).toBe(0);
    expect(finishes).toBe(0);
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should flush a frame-queued move on pointerup before dropping', async () => {
    // dnd-kit sensor-lifecycle: pointerup timing the frame delivers the
    // last queued move exactly once, so the drop lands where the pointer
    // actually was released.
    let dropped: unknown;
    const { dnd, sourceEl, dispose } = setup([pointerSensor()], {
      onDrop: ({ data }) => {
        dropped = data;
      },
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointermove', 250, 250);
    fire(window, 'pointerup', 250, 250);

    expect(dropped).toEqual({ value: 42 });
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should coalesce pointer moves to the latest one per frame', async () => {
    let moves = 0;
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    subscribe(dnd, 'move', () => moves++);

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 100, 100);
    fire(window, 'pointermove', 200, 200);
    fire(window, 'pointermove', 250, 250);
    // Nothing is applied until the frame runs.
    expect(status(dnd)).toBe('idle');
    expect(moves).toBe(0);

    await nextFrame();
    expect(status(dnd)).toBe('dragging');
    expect(moves).toBe(1);
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 250, y: 250 });

    fire(window, 'pointerup', 250, 250);
    dispose();
  });

  it('should retarget an active drag on scroll without pointer movement', async () => {
    const onEnter = vi.fn();
    const onMove = vi.fn();
    const { dnd, sourceEl, targetEl, dispose } = setup(
      [pointerSensor(), dragScroll()],
      {
        onEnter,
        onMove,
      }
    );
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(100, 100);
    const op = operation(dnd)!;
    expect(status(dnd)).toBe('dragging');
    expect(targetIdOf(op)).toBeUndefined();

    // The target shifts under the stationary pointer; a scroll event from a
    // nested container (captured globally) re-resolves the target.
    targetEl.style.left = '50px';
    targetEl.style.top = '50px';
    const container = document.createElement('div');
    document.body.appendChild(container);
    container.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    // Scroll events are coalesced into one target pass per frame.
    expect(targetIdOf(op)).toBeUndefined();
    await nextFrame();
    expect(targetIdOf(op)).toBe('dst');
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(1);

    // And handles scrolling back out under the pointer.
    targetEl.style.left = '400px';
    targetEl.style.top = '400px';
    window.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(targetIdOf(op)).toBeUndefined();

    fire(window, 'pointerup', 100, 100);
    container.remove();
    dispose();
  });

  it('should retarget an active drag on DOM mutations without pointer movement', async () => {
    const onEnter = vi.fn();
    const onMove = vi.fn();
    const { dnd, sourceEl, targetEl, dispose } = setup(
      [pointerSensor(), layoutChange()],
      {
        onEnter,
        onMove,
      }
    );
    let layoutChanges = 0;
    subscribe(dnd, 'layoutChange', () => layoutChanges++);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(100, 100);
    const op = operation(dnd)!;
    expect(status(dnd)).toBe('dragging');
    expect(targetIdOf(op)).toBeUndefined();

    // Move the target under the stationary pointer via a DOM mutation.
    targetEl.style.left = '50px';
    targetEl.style.top = '50px';
    await vi.waitFor(() => expect(targetIdOf(op)).toBe('dst'));
    expect(onEnter).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(layoutChanges).toBe(1);

    // And move it away again under the stationary pointer.
    layoutChanges = 0;
    targetEl.style.left = '400px';
    targetEl.style.top = '400px';
    await vi.waitFor(() => expect(targetIdOf(op)).toBeUndefined());
    expect(layoutChanges).toBe(1);

    fire(window, 'pointerup', 100, 100);
    dispose();
  });

  it('should report resize and mutation changes from the DOM platform', async () => {
    const kinds: string[] = [];
    const off = platform.onLayoutChange(({ kind }) => kinds.push(kind));
    window.dispatchEvent(new Event('resize'));
    expect(kinds).toContain('resize');

    const el = document.createElement('div');
    document.body.append(el);
    await vi.waitFor(() => expect(kinds).toContain('mutation'));
    off();
    el.remove();
  });

  it('should forward wheel scrolling below a covering dragged element and retarget', async () => {
    const spacer = document.createElement('div');
    spacer.style.height = '2000px';
    const scroller = document.createElement('div');
    scroller.style.cssText =
      'position:absolute;left:100px;top:0;width:100px;height:120px;overflow:auto;';
    const content = document.createElement('div');
    content.style.height = '1000px';
    const targetEl = document.createElement('div');
    targetEl.style.cssText =
      'position:absolute;left:0;top:200px;width:100px;height:800px;';
    content.appendChild(targetEl);
    scroller.appendChild(content);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:100px;top:0;width:100px;height:120px;z-index:10;';
    document.body.append(spacer, scroller, sourceEl);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor(), dragScroll(), dragScrollWheel()],
    });
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    drag(draggable)(sourceEl);
    drop(droppable)(targetEl);

    fire(sourceEl, 'pointerdown', 150, 100);
    await moveWindow(150, 112);
    const op = operation(dnd)!;
    expect(status(dnd)).toBe('dragging');
    expect(targetIdOf(op)).toBeUndefined();

    // A wheel over the covering dragged element is forwarded to the
    // scrollable content below instead of scrolling the document.
    const wheel = new WheelEvent('wheel', {
      deltaY: 100,
      clientX: 150,
      clientY: 112,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(100);
    expect(window.scrollY).toBe(0);

    // The scroll event from the forwarded scroll re-resolves the target
    // under the stationary pointer.
    await vi.waitFor(() => {
      expect(isOver(droppable)).toBe(true);
    });

    // Wheels whose target is not the dragged overlay are left to the browser.
    const native = new WheelEvent('wheel', {
      deltaY: 100,
      clientX: 150,
      clientY: 112,
      bubbles: true,
      cancelable: true,
    });
    content.dispatchEvent(native);
    expect(native.defaultPrevented).toBe(false);

    // Pinch zoom (ctrlKey) is likewise left to the browser.
    const pinch = new WheelEvent('wheel', {
      deltaY: 100,
      clientX: 150,
      clientY: 112,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(false);

    fire(window, 'pointerup', 150, 112);
    dnd[Symbol.dispose]();
    spacer.remove();
    scroller.remove();
    sourceEl.remove();
    targetEl.remove();
    window.scrollTo(0, 0);
  });

  it('should forward diagonal wheel axes independently across nested scrollers', () => {
    const outer = document.createElement('div');
    outer.style.cssText =
      'position:absolute;left:100px;top:0;width:200px;height:200px;overflow:auto;';
    const wide = document.createElement('div');
    wide.style.cssText =
      'position:absolute;left:0;top:0;width:600px;height:200px;';
    const inner = document.createElement('div');
    inner.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;' +
      'overflow-x:hidden;overflow-y:auto;';
    const innerContent = document.createElement('div');
    innerContent.style.cssText = 'width:100px;height:1000px;';
    inner.appendChild(innerContent);
    outer.append(wide, inner);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:100px;top:0;width:200px;height:200px;z-index:10;';
    document.body.append(outer, sourceEl);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [dragScrollWheel()],
    });
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 150, y: 50 },
      shape: { left: 100, top: 0, width: 200, height: 200 },
    });

    const wheel = new WheelEvent('wheel', {
      deltaX: 40,
      deltaY: 60,
      clientX: 150,
      clientY: 50,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(inner.scrollTop).toBe(60);
    expect(inner.scrollLeft).toBe(0);
    expect(outer.scrollLeft).toBe(40);
    expect(outer.scrollTop).toBe(0);

    dnd[Symbol.dispose]();
    outer.remove();
    sourceEl.remove();
  });

  it('should forward leftover wheel delta when an inner scroller hits its limit', () => {
    const outer = document.createElement('div');
    outer.style.cssText =
      'position:absolute;left:100px;top:0;width:200px;height:200px;overflow:auto;';
    const outerContent = document.createElement('div');
    outerContent.style.cssText = 'width:200px;height:1000px;';
    const inner = document.createElement('div');
    inner.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;overflow:auto;';
    const innerContent = document.createElement('div');
    innerContent.style.cssText = 'width:100px;height:150px;';
    inner.appendChild(innerContent);
    outer.append(outerContent, inner);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:100px;top:0;width:200px;height:200px;z-index:10;';
    document.body.append(outer, sourceEl);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [dragScrollWheel()],
    });
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 150, y: 50 },
      shape: { left: 100, top: 0, width: 200, height: 200 },
    });

    const wheel = new WheelEvent('wheel', {
      deltaY: 100,
      clientX: 150,
      clientY: 50,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    // Inner scroll range is 50px; the remaining 50px chains to the outer.
    expect(inner.scrollTop).toBe(50);
    expect(outer.scrollTop).toBe(50);

    dnd[Symbol.dispose]();
    outer.remove();
    sourceEl.remove();
  });

  it('should forward leftover wheel delta to the root scroller after a partial inner scroll', () => {
    const spacer = document.createElement('div');
    spacer.style.height = '3000px';
    const inner = document.createElement('div');
    inner.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;overflow:auto;';
    const innerContent = document.createElement('div');
    innerContent.style.cssText = 'width:100px;height:150px;';
    inner.appendChild(innerContent);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;z-index:10;';
    document.body.append(spacer, inner, sourceEl);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [dragScrollWheel()],
    });
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 50, y: 50 },
      shape: { left: 0, top: 0, width: 100, height: 100 },
    });

    const wheel = new WheelEvent('wheel', {
      deltaY: 100,
      clientX: 50,
      clientY: 50,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(inner.scrollTop).toBe(50);
    expect(window.scrollY).toBe(50);

    dnd[Symbol.dispose]();
    window.scrollTo(0, 0);
    spacer.remove();
    inner.remove();
    sourceEl.remove();
  });

  it('should scale page-mode wheel deltas by their magnitude', () => {
    const scroller = document.createElement('div');
    scroller.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;overflow:auto;';
    const content = document.createElement('div');
    content.style.cssText = 'width:100px;height:1000px;';
    scroller.appendChild(content);
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:100px;height:100px;z-index:10;';
    document.body.append(scroller, sourceEl);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [dragScrollWheel()],
    });
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 50, y: 50 },
      shape: { left: 0, top: 0, width: 100, height: 100 },
    });

    const wheel = new WheelEvent('wheel', {
      deltaY: 1.5,
      deltaMode: 2,
      clientX: 50,
      clientY: 50,
      bubbles: true,
      cancelable: true,
    });
    sourceEl.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(150);

    dnd[Symbol.dispose]();
    scroller.remove();
    sourceEl.remove();
  });

  it('should cancel a drag on contextmenu and prevent its default', async () => {
    let reason: string | undefined;
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(status(dnd)).toBe('dragging');

    const menu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(reason).toBe('cancel');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should ignore non-primary pointers and non-left buttons', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    const down = (init: PointerEventInit) =>
      sourceEl.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, ...init })
      );

    down({
      button: 2,
      isPrimary: true,
      pointerId: 5,
      clientX: 10,
      clientY: 10,
    });
    await moveWindow(80, 80, 5);
    expect(status(dnd)).toBe('idle');

    down({
      button: 0,
      isPrimary: false,
      pointerId: 6,
      clientX: 10,
      clientY: 10,
    });
    await moveWindow(80, 80, 6);
    expect(status(dnd)).toBe('idle');

    // A normal primary left-button press still works afterwards.
    fire(sourceEl, 'pointerdown', 10, 10, 1);
    await moveWindow(80, 80, 1);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80, 1);

    dispose();
  });

  it('should ignore moves and releases from other pointers', async () => {
    // Ported from dnd-kit's pointer-sensor suite (another pointer active
    // during the drag): only the owning pointer drives the operation.
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);

    fire(sourceEl, 'pointerdown', 10, 10, 1);
    fire(sourceEl, 'pointerdown', 10, 10, 2);
    await moveWindow(250, 250, 2);
    expect(status(dnd)).toBe('idle');

    await moveWindow(60, 60, 1);
    expect(status(dnd)).toBe('dragging');
    await moveWindow(250, 250, 2);
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 60, y: 60 });

    fire(window, 'pointerup', 250, 250, 2);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointercancel', 250, 250, 2);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointerup', 60, 60, 1);
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should allow multiple false starts below the threshold', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ threshold: 8 })]);

    for (let i = 0; i < 2; i++) {
      fire(sourceEl, 'pointerdown', 10, 10);
      await moveWindow(14, 14);
      expect(status(dnd)).toBe('idle');
      fire(window, 'pointerup', 14, 14);
      expect(status(dnd)).toBe('idle');
    }

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);

    dispose();
  });

  it('should cancel a pending delay activation on pointerup', async () => {
    let starts = 0;
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ delay: 80 })]);
    subscribe(dnd, 'start', () => starts++);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    fire(window, 'pointerup', 250, 250);

    await sleep(160);
    expect(starts).toBe(0);
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should cancel a pending delay activation on disposal', async () => {
    let starts = 0;
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ delay: 80 })]);
    subscribe(dnd, 'start', () => starts++);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    dispose();

    await sleep(160);
    expect(starts).toBe(0);
  });

  it('should ignore nested interactive elements through platform.isInteractive', async () => {
    const button = document.createElement('button');
    button.textContent = 'inside';
    const input = document.createElement('input');
    const open = setup([pointerSensor()]);
    open.sourceEl.append(button, input);
    fire(button, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(open.dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);
    fire(input, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(open.dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);
    open.dispose();
    button.remove();
    input.remove();

    // A custom platform can define its own interactive semantics.
    const custom = setup(
      [pointerSensor()],
      {},
      {
        ...platform,
        isInteractive: (target, boundary) =>
          target !== boundary && target.hasAttribute('data-no-drag'),
      }
    );
    const blocked = document.createElement('span');
    blocked.setAttribute('data-no-drag', '');
    const allowedInput = document.createElement('input');
    custom.sourceEl.append(blocked, allowedInput);
    fire(blocked, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(custom.dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);
    fire(allowedInput, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(custom.dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);
    custom.dispose();
    blocked.remove();
    allowedInput.remove();
  });

  it('should start from an interactive handle and block presses nested in interactive elements', async () => {
    const { dnd, draggable, sourceEl, dispose } = setup([pointerSensor()]);

    // A <button> used as the drag handle drags despite being interactive:
    // the matched handle is the boundary, so it matches itself rather than
    // counting as a nested interactive control.
    const handleButton = document.createElement('button');
    sourceEl.appendChild(handleButton);
    dragHandle(draggable)(handleButton);
    fire(handleButton, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 80, 80);
    handleButton.remove();

    // A press on a descendant of an interactive element is blocked too.
    const wrapper = document.createElement('button');
    const inner = document.createElement('span');
    wrapper.appendChild(inner);
    sourceEl.appendChild(wrapper);
    fire(inner, 'pointerdown', 10, 10);
    await moveWindow(80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    dispose();
    wrapper.remove();
  });

  it('should block inputs and editable content, but allow contenteditable="false" and SVG children', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    const attempt = async (target: Element) => {
      fire(target, 'pointerdown', 10, 10);
      await moveWindow(80, 80);
      const dragging = status(dnd) === 'dragging';
      fire(window, 'pointerup', 80, 80);
      return dragging;
    };

    const input = document.createElement('input');
    sourceEl.appendChild(input);
    expect(await attempt(input)).toBe(false);

    const editable = document.createElement('span');
    editable.setAttribute('contenteditable', 'true');
    sourceEl.appendChild(editable);
    expect(await attempt(editable)).toBe(false);

    // hello-pangea: contenteditable="false" is not editable and must
    // not block the drag.
    const inert = document.createElement('span');
    inert.setAttribute('contenteditable', 'false');
    sourceEl.appendChild(inert);
    expect(await attempt(inert)).toBe(true);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(path);
    sourceEl.appendChild(svg);
    expect(await attempt(path)).toBe(true);

    dispose();
    input.remove();
    editable.remove();
    inert.remove();
    svg.remove();
  });

  it('should drag and drop SVG elements', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor()],
    });
    const ns = 'http://www.w3.org/2000/svg';
    const sourceSvg = document.createElementNS(ns, 'svg');
    sourceSvg.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    const sourceShape = document.createElementNS(ns, 'rect');
    sourceShape.setAttribute('width', '50');
    sourceShape.setAttribute('height', '50');
    sourceSvg.append(sourceShape);
    const targetSvg = document.createElementNS(ns, 'svg');
    targetSvg.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    const targetShape = document.createElementNS(ns, 'circle');
    targetShape.setAttribute('cx', '50');
    targetShape.setAttribute('cy', '50');
    targetShape.setAttribute('r', '50');
    targetSvg.append(targetShape);
    document.body.append(sourceSvg, targetSvg);

    let dropped: Item | undefined;
    const draggable = createDraggable(dnd, {
      id: 'svg-src',
      data: () => ({ value: 7 }),
    });
    const droppable = createDroppable<Item, Item, Item, DomPlatform>(dnd, {
      id: 'svg-dst',
      onDrop: ({ data }) => {
        dropped = data;
      },
    });
    const detachSource = drag(draggable)(sourceSvg) as () => void;
    const detachHandle = dragHandle(draggable)(sourceShape) as () => void;
    const detachTarget = drop(droppable)(targetShape) as () => void;
    try {
      // Pressing an SVG handle inside the draggable must resolve to the SVG
      // element itself rather than its nearest HTML ancestor.
      fire(sourceShape, 'pointerdown', 10, 10);
      await moveWindow(20, 20);
      expect(status(dnd)).toBe('dragging');
      await moveWindow(250, 250);
      expect(targetIdOf(operation(dnd)!)).toBe('svg-dst');
      fire(window, 'pointerup', 250, 250);
      expect(dropped).toEqual({ value: 7 });
    } finally {
      detachHandle();
      detachSource();
      detachTarget();
      dnd[Symbol.dispose]();
      sourceSvg.remove();
      targetSvg.remove();
    }
  });

  it('should let only the inner draggable start when draggables are nested', async () => {
    // Ported from pragmatic-drag-and-drop nested draggables and
    // hello-pangea nested handles: one pointerdown, one winning drag.
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [pointerSensor()],
    });
    const outerEl = document.createElement('div');
    outerEl.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;';
    const innerEl = document.createElement('div');
    innerEl.style.cssText =
      'position:absolute;left:10px;top:10px;width:50px;height:50px;';
    outerEl.appendChild(innerEl);
    document.body.appendChild(outerEl);
    const outer = createDraggable(dnd, {
      id: 'outer',
      data: () => ({ value: 1 }),
    });
    const inner = createDraggable(dnd, {
      id: 'inner',
      data: () => ({ value: 2 }),
    });
    drag(outer)(outerEl);
    drag(inner)(innerEl);

    fire(innerEl, 'pointerdown', 20, 20, 1);
    await moveWindow(160, 160, 1);
    expect(operations(dnd).size).toBe(1);
    expect(operation(dnd)?.sourceId).toBe('inner');
    expect(isDragged(inner)).toBe(true);
    expect(isDragged(outer)).toBe(false);
    fire(window, 'pointerup', 160, 160, 1);

    // Pressing the outer element outside the inner still drags the outer.
    fire(outerEl, 'pointerdown', 150, 150, 1);
    await moveWindow(190, 190, 1);
    expect(operation(dnd)?.sourceId).toBe('outer');
    fire(window, 'pointerup', 190, 190, 1);

    dnd[Symbol.dispose]();
    outerEl.remove();
  });

  it('should leave touch-action untouched on the draggable element', async () => {
    const { sourceEl, detachSource, dispose } = setup([pointerSensor()]);
    // Binding does not eagerly write touch-action, and detach does not
    // restore over a consumer value.
    expect(sourceEl.style.touchAction).toBe('');
    sourceEl.style.touchAction = 'pan-y';
    detachSource();
    expect(sourceEl.style.touchAction).toBe('pan-y');
    dispose();
  });

  it('should suppress text selection on draggables and handles, restoring only unchanged values', () => {
    const { draggable, sourceEl, detachSource, dispose } = setup([
      pointerSensor({ lockSelection: selectionLock() }),
    ]);
    expect(sourceEl.style.userSelect).toBe('none');
    // The original empty value is restored when detached unchanged.
    detachSource();
    expect(sourceEl.style.userSelect).toBe('');

    // A previous non-default value is captured and restored on detach.
    sourceEl.style.userSelect = 'text';
    const detachText = drag(draggable)(sourceEl) as () => void;
    expect(sourceEl.style.userSelect).toBe('none');
    detachText();
    expect(sourceEl.style.userSelect).toBe('text');

    // Consumer changes made while bound survive detach.
    sourceEl.style.userSelect = '';
    const detachChanged = drag(draggable)(sourceEl) as () => void;
    expect(sourceEl.style.userSelect).toBe('none');
    sourceEl.style.userSelect = 'text';
    detachChanged();
    expect(sourceEl.style.userSelect).toBe('text');

    // Handles get the same management.
    sourceEl.style.userSelect = '';
    const detachForHandle = drag(draggable)(sourceEl) as () => void;
    const handleEl = document.createElement('span');
    handleEl.style.userSelect = 'all';
    document.body.appendChild(handleEl);
    const detachHandle = dragHandle(draggable)(handleEl) as () => void;
    expect(handleEl.style.userSelect).toBe('none');
    expect(sourceEl.style.userSelect).toBe('none');
    detachHandle();
    expect(handleEl.style.userSelect).toBe('all');

    // A handle value changed while bound is left alone on detach.
    const detachChangedHandle = dragHandle(draggable)(handleEl) as () => void;
    expect(handleEl.style.userSelect).toBe('none');
    handleEl.style.userSelect = 'auto';
    detachChangedHandle();
    expect(handleEl.style.userSelect).toBe('auto');

    detachForHandle();
    handleEl.remove();
    dispose();
  });

  it('should only lock selection when a lockSelection strategy is passed', () => {
    const { sourceEl, detachSource, dispose } = setup([pointerSensor()]);
    expect(sourceEl.style.userSelect).toBe('');
    detachSource();
    expect(sourceEl.style.userSelect).toBe('');
    dispose();
  });

  it('should delegate selection locking to a custom strategy', () => {
    let locks = 0;
    let unlocks = 0;
    let locked: unknown;
    const strategy: SelectionLockStrategy = () => ({
      lock: ({ element }) => {
        locks++;
        locked = element;
        return () => {
          unlocks++;
        };
      },
      [Symbol.dispose]() {},
    });
    const handleEl = document.createElement('span');
    document.body.appendChild(handleEl);
    const { draggable, sourceEl, detachSource, dispose } = setup([
      pointerSensor({ lockSelection: strategy }),
    ]);
    expect(locks).toBe(1);
    expect(locked).toBe(sourceEl);

    // Binding changes rebind the draggable and relock both elements.
    const detachHandle = dragHandle(draggable)(handleEl) as () => void;
    expect(locks).toBe(2);
    expect(unlocks).toBe(1);
    detachSource();
    expect(unlocks).toBe(2);
    detachHandle();
    handleEl.remove();
    dispose();
  });

  it('should move a keyboard drag in all four directions, ×4 with Shift', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation({ step: 20 }) }),
    ]);

    fireKey(sourceEl, ' ');
    const point = () => currentPointOf(operation(dnd)!);
    // Pickup point is the centre of the 50px source at (0, 0).
    expect(point()).toEqual({ x: 25, y: 25 });

    fireKey(sourceEl, 'ArrowRight');
    expect(point()).toEqual({ x: 45, y: 25 });
    fireKey(sourceEl, 'ArrowDown', { shiftKey: true });
    expect(point()).toEqual({ x: 45, y: 105 });
    fireKey(sourceEl, 'ArrowLeft');
    expect(point()).toEqual({ x: 25, y: 105 });
    fireKey(sourceEl, 'ArrowUp', { shiftKey: true });
    expect(point()).toEqual({ x: 25, y: 25 });

    fireKey(sourceEl, 'Escape');
    dispose();
  });

  it('should ignore repeated pick/drop keys but honor repeated arrows', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
    ]);

    // A held pick key (repeat) cannot pick up…
    fireKey(sourceEl, ' ', { repeat: true });
    expect(status(dnd)).toBe('idle');

    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('dragging');
    // …nor drop mid-drag, while held arrows keep moving (key repeat is
    // how a real keyboard travels).
    fireKey(sourceEl, ' ', { repeat: true });
    expect(status(dnd)).toBe('dragging');
    fireKey(sourceEl, 'ArrowRight', { repeat: true });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 125, y: 25 });
    fireKey(sourceEl, 'ArrowDown', { repeat: true });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 125, y: 125 });

    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should preventDefault repeated trigger keys during a keyboard drag without dropping', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    const key = (value: string, repeat = false) => {
      const event = new KeyboardEvent('keydown', {
        key: value,
        bubbles: true,
        cancelable: true,
        repeat,
      });
      sourceEl.dispatchEvent(event);
      return event;
    };

    expect(key(' ').defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('dragging');

    // Holding the trigger key emits repeats; they must still suppress the
    // browser default but must not drop the drag.
    expect(key(' ', true).defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('dragging');
    expect(key('Enter', true).defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('dragging');

    expect(key(' ').defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should announce pickup, over, no-target and drop through a polite live region', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation({ step: 100 }),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ]);

    fireKey(sourceEl, ' ');
    const region = document.querySelector('[aria-live]');
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.getAttribute('aria-atomic')).toBe('true');
    expect(region?.textContent).toContain('Picked up src');
    expect(region?.textContent).toContain('arrow keys');
    expect(region?.textContent).toContain('Escape');

    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowDown');
    fireKey(sourceEl, 'ArrowDown');
    expect(region?.textContent).toBe('Over dst');

    fireKey(sourceEl, 'ArrowRight');
    expect(region?.textContent).toBe('No target');

    fireKey(sourceEl, 'ArrowLeft');
    expect(region?.textContent).toBe('Over dst');

    fireKey(sourceEl, ' ');
    expect(region?.textContent).toBe('Dropped src on dst');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should use accessible labels in keyboard announcements', () => {
    const { sourceEl, targetEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation({ step: 100 }),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ]);
    sourceEl.setAttribute('aria-label', 'Card A');
    targetEl.setAttribute('aria-label', 'Column B');

    fireKey(sourceEl, ' ');
    const region = document.querySelector('[aria-live]');
    expect(region?.textContent).toContain('Picked up Card A');
    expect(region?.textContent).not.toContain('src');

    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowDown');
    fireKey(sourceEl, 'ArrowDown');
    expect(region?.textContent).toBe('Over Column B');

    fireKey(sourceEl, 'Escape');
    expect(region?.textContent).toBe('Cancelled Card A over Column B');
    dispose();
  });

  it('should announce no-op keys only while dragging and suppress duplicate text', () => {
    const messages: string[] = [];
    const { sourceEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation({ step: 100 }),
        announce: keyboardAnnouncements({
          createAnnouncer: () => ({
            announce: (message: string) => messages.push(message),
            [Symbol.dispose]: () => {},
          }),
        }),
      }),
    ]);

    // Idle keyboard input that is not a pickup is a no-op (no live region).
    fireKey(sourceEl, 'ArrowRight');
    fireKey(document.body, 'Escape');
    expect(messages).toEqual([]);

    fireKey(sourceEl, ' ');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Picked up src');

    // Moving out and further out emits `over` only once; the repeated
    // "No target" text is suppressed.
    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowRight');
    fireKey(sourceEl, 'ArrowDown');
    fireKey(sourceEl, 'ArrowDown');
    fireKey(sourceEl, 'ArrowRight');
    expect(messages.filter((message) => message === 'No target')).toHaveLength(
      1
    );
    fireKey(sourceEl, 'ArrowLeft');
    fireKey(sourceEl, 'ArrowRight');
    expect(messages.filter((message) => message === 'No target')).toHaveLength(
      2
    );

    fireKey(document.body, 'Escape');
    expect(messages.at(-1)).toBe('Cancelled src');
    dispose();
  });

  it('should create no live region when no announcement strategy is passed', () => {
    const { sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    fireKey(sourceEl, ' ');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
    fireKey(sourceEl, 'Escape');
    dispose();
  });

  it('should not pick up a disabled draggable with the keyboard, but pick up from a child', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ]);
    const disabledEl = document.createElement('div');
    disabledEl.style.cssText =
      'position:absolute;left:300px;top:0;width:50px;height:50px;';
    document.body.appendChild(disabledEl);
    drag(
      createDraggable(dnd, {
        id: 'disabled-src',
        data: () => ({ value: 1 }),
        disabled: () => true,
      })
    )(disabledEl);

    fireKey(disabledEl, ' ');
    expect(status(dnd)).toBe('idle');
    expect(document.querySelector('[aria-live]')?.textContent).toBe(
      'disabled-src is disabled'
    );

    const child = document.createElement('span');
    sourceEl.appendChild(child);
    fireKey(child, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(sourceEl, 'Escape');

    dispose();
    disabledEl.remove();
  });

  it('should announce every repeated disabled keyboard pickup attempt', () => {
    const messages: string[] = [];
    const { dnd, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: () => ({
            announce: (message: string) => messages.push(message),
            [Symbol.dispose]: () => {},
          }),
        }),
      }),
    ]);
    const disabledEl = document.createElement('div');
    disabledEl.style.cssText =
      'position:absolute;left:300px;top:0;width:50px;height:50px;';
    document.body.appendChild(disabledEl);
    drag(
      createDraggable(dnd, {
        id: 'locked',
        data: () => ({ value: 1 }),
        disabled: () => true,
      })
    )(disabledEl);

    fireKey(disabledEl, ' ');
    fireKey(disabledEl, 'Enter');
    fireKey(disabledEl, ' ');
    expect(status(dnd)).toBe('idle');
    expect(messages).toEqual([
      'locked is disabled',
      'locked is disabled',
      'locked is disabled',
    ]);

    dispose();
    disabledEl.remove();
  });

  it('should preventDefault the pickup, movement and drop keys during a keyboard drag', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    const key = (target: Element, value: string) => {
      const event = new KeyboardEvent('keydown', {
        key: value,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(event);
      return event;
    };

    // Pickup prevents the default (page scroll / button activation).
    expect(key(sourceEl, ' ').defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('dragging');

    // Arrows are captured at the window and prevented…
    expect(key(sourceEl, 'ArrowDown').defaultPrevented).toBe(true);
    // …as is the drop key.
    expect(key(sourceEl, 'Enter').defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('idle');

    // And Escape is prevented while cancelling.
    key(sourceEl, ' ');
    expect(key(document.body, 'Escape').defaultPrevented).toBe(true);
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should honor the configured keyboard trigger', () => {
    const space = setup([
      keyboardSensor({
        navigation: pointerNavigation(),
        trigger: 'space',
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ]);
    fireKey(space.sourceEl, 'Enter');
    expect(status(space.dnd)).toBe('idle');
    fireKey(space.sourceEl, ' ');
    expect(status(space.dnd)).toBe('dragging');
    expect(document.querySelector('[aria-live]')?.textContent).toContain(
      'Space to drop'
    );
    // Enter neither drops nor cancels a Space-only drag.
    fireKey(space.sourceEl, 'Enter');
    expect(status(space.dnd)).toBe('dragging');
    fireKey(space.sourceEl, ' ');
    expect(status(space.dnd)).toBe('idle');
    space.dispose();

    const enter = setup([
      keyboardSensor({
        navigation: pointerNavigation(),
        trigger: 'enter',
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ]);
    fireKey(enter.sourceEl, ' ');
    expect(status(enter.dnd)).toBe('idle');
    fireKey(enter.sourceEl, 'Enter');
    expect(status(enter.dnd)).toBe('dragging');
    expect(document.querySelector('[aria-live]')?.textContent).toContain(
      'Enter to drop'
    );
    fireKey(enter.sourceEl, ' ');
    expect(status(enter.dnd)).toBe('dragging');
    fireKey(enter.sourceEl, 'Enter');
    expect(status(enter.dnd)).toBe('idle');
    enter.dispose();
  });

  it('should read keyboard strategy getter options reactively', () => {
    const spoken: string[] = [];
    let step = $state(10);
    let trigger: 'space' | 'enter' = $state('space');
    let messages: Partial<KeyboardMessages> = $state({
      pickUp: 'first pickup',
    });
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation({
          get step() {
            return step;
          },
        }),
        get trigger() {
          return trigger;
        },
        announce: keyboardAnnouncements({
          createAnnouncer: () => ({
            announce: (message: string) => spoken.push(message),
            [Symbol.dispose]() {},
          }),
          get messages() {
            return messages;
          },
        }),
      }),
    ]);

    fireKey(sourceEl, 'Enter');
    expect(status(dnd)).toBe('idle');

    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('dragging');
    expect(spoken).toEqual(['first pickup']);
    step = 30;
    fireKey(sourceEl, 'ArrowRight');
    expect(currentPointOf(operation(dnd)!).x).toBe(55);
    fireKey(sourceEl, 'Escape');
    expect(status(dnd)).toBe('idle');

    trigger = 'enter';
    messages = { pickUp: 'second pickup' };
    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('idle');
    fireKey(sourceEl, 'Enter');
    expect(status(dnd)).toBe('dragging');
    expect(spoken).toContain('second pickup');
    fireKey(sourceEl, 'Escape');
    dispose();
  });

  it('should support custom keyboard announcement templates', () => {
    // Custom announcer needs a node in the document to record messages.
    const region = document.createElement('div');
    region.setAttribute('data-test-announcer', '');
    document.body.append(region);
    try {
      const { sourceEl, dispose } = setup([
        keyboardSensor({
          navigation: pointerNavigation({ step: 100 }),
          trigger: 'space',
          announce: keyboardAnnouncements({
            createAnnouncer: () => ({
              announce: (message: string) => {
                region.textContent = message;
              },
              [Symbol.dispose]: () => region.remove(),
            }),
            messages: {
              pickUp: ({ itemLabel, trigger }) =>
                `Took ${itemLabel} with ${trigger}`,
              dropped: 'All done',
            },
          }),
        }),
      ]);
      fireKey(sourceEl, ' ');
      expect(region.textContent).toBe('Took src with space');
      fireKey(sourceEl, 'ArrowRight');
      fireKey(sourceEl, 'ArrowRight');
      fireKey(sourceEl, 'ArrowDown');
      fireKey(sourceEl, 'ArrowDown');
      fireKey(sourceEl, ' ');
      expect(region.textContent).toBe('All done');
      dispose();
    } finally {
      region.remove();
    }
  });

  it('should delegate to a custom announcement strategy and dispose it', () => {
    const messages: string[] = [];
    let disposed = 0;
    const strategy: KeyboardAnnouncementStrategy = () => ({
      pickUp: () => 'pickup',
      overTarget: () => 'over',
      noTarget: () => 'none',
      movedToPosition: () => 'moved',
      dropped: () => 'dropped',
      cancelled: () => 'cancelled',
      disabled: () => 'disabled',
      announce: (message) => messages.push(message),
      [Symbol.dispose]() {
        disposed += 1;
      },
    });
    const { sourceEl, dispose } = setup([
      keyboardSensor({
        navigation: pointerNavigation({ step: 100 }),
        announce: strategy,
      }),
    ]);

    fireKey(sourceEl, ' ');
    expect(messages).toEqual(['pickup']);
    fireKey(sourceEl, 'Escape');
    expect(messages).toEqual(['pickup', 'cancelled']);

    dispose();
    expect(disposed).toBe(1);
  });

  it('should leave keys inside interactive descendants to them at pickup', () => {
    const { dnd, sourceEl, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    const input = document.createElement('input');
    sourceEl.append(input);
    fireKey(input, ' ');
    fireKey(input, 'Enter');
    expect(status(dnd)).toBe('idle');
    // Non-interactive descendants still pick up.
    const span = document.createElement('span');
    sourceEl.append(span);
    fireKey(span, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(sourceEl, 'Escape');
    dispose();

    const optedOut = setup(
      [keyboardSensor({ navigation: pointerNavigation() })],
      {},
      { ...platform, isInteractive: () => false }
    );
    const button = document.createElement('button');
    optedOut.sourceEl.append(button);
    fireKey(button, ' ');
    expect(status(optedOut.dnd)).toBe('dragging');
    fireKey(optedOut.sourceEl, 'Escape');
    optedOut.dispose();

    // A draggable that is itself an interactive element (or nested inside
    // one) is not a nested interactive descendant and still handles keys.
    const ownButtonSetup = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    const ownButton = document.createElement('button');
    ownButton.textContent = 'Draggable button';
    const detachOwnButton = drag(ownButtonSetup.draggable)(
      ownButton
    ) as () => void;
    ownButtonSetup.detachSource();
    document.body.append(ownButton);
    fireKey(ownButton, ' ');
    expect(status(ownButtonSetup.dnd)).toBe('dragging');
    fireKey(ownButton, 'Escape');
    expect(status(ownButtonSetup.dnd)).toBe('idle');
    detachOwnButton();
    ownButton.remove();
    ownButtonSetup.dispose();

    const wrapped = setup([
      keyboardSensor({ navigation: pointerNavigation() }),
    ]);
    const anchor = document.createElement('a');
    anchor.href = '#';
    document.body.append(anchor);
    anchor.append(wrapped.sourceEl);
    fireKey(wrapped.sourceEl, ' ');
    expect(status(wrapped.dnd)).toBe('dragging');
    fireKey(wrapped.sourceEl, 'Escape');
    wrapped.sourceEl.remove();
    anchor.remove();
    wrapped.dispose();
  });

  it('should read platform.isInteractive for keyboard pickup', () => {
    const { dnd, sourceEl, dispose } = setup(
      [keyboardSensor({ navigation: pointerNavigation() })],
      {},
      {
        ...platform,
        isInteractive: (target, boundary) =>
          target !== boundary && target.hasAttribute('data-keyboard-ignore'),
      }
    );
    const ignored = document.createElement('span');
    ignored.setAttribute('data-keyboard-ignore', '');
    sourceEl.append(ignored);
    fireKey(ignored, ' ');
    expect(status(dnd)).toBe('idle');

    const allowed = document.createElement('span');
    sourceEl.append(allowed);
    fireKey(allowed, ' ');
    expect(status(dnd)).toBe('dragging');
    fireKey(sourceEl, 'Escape');
    dispose();
  });

  it('should read ghost clone preparer getter options for every clone', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    let extraClass = $state('first');
    let zIndex = $state(100);
    const { sourceEl, dispose } = setup(
      [pointerSensor(), ghost()],
      {},
      {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: createGhostClonePreparer({
          get classes() {
            return [extraClass];
          },
          get zIndex() {
            return zIndex;
          },
        }),
      }
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    let clone = portal.children[0] as HTMLElement;
    expect(clone.classList.contains('first')).toBe(true);
    expect(clone.style.zIndex).toBe('100');
    fire(window, 'pointerup', 60, 60);

    extraClass = 'second';
    zIndex = 200;
    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    clone = portal.children[0] as HTMLElement;
    expect(clone.classList.contains('second')).toBe(true);
    expect(clone.style.zIndex).toBe('200');
    fire(window, 'pointerup', 60, 60);

    dispose();
    portal.remove();
  });

  it('should append the ghost to the platform root element and position it at the grab offset', async () => {
    const { sourceEl, dispose } = setup(
      [pointerSensor(), ghost()],
      {},
      {
        ...platform,
        prepareGhostClone: createGhostClonePreparer({ zIndex: 1234 }),
      }
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(30, 30);
    const clone = [...document.body.children].find(
      (el) => el.getAttribute('aria-hidden') === 'true'
    ) as HTMLElement | undefined;
    expect(clone).toBeDefined();
    expect(clone!.style.position).toBe('fixed');
    expect(clone!.style.pointerEvents).toBe('none');
    expect(clone!.style.zIndex).toBe('1234');

    // Grabbed at (30, 30) on activation: moving to (80, 90) translates
    // the clone by exactly the pointer delta from activation.
    await moveWindow(80, 90);
    // (The browser serializes the unitless `0` as `0px` on read-back.)
    expect(clone!.style.translate).toBe('50px 60px');

    fire(window, 'pointerup', 80, 90);
    expect(clone!.isConnected).toBe(false);

    dispose();
  });

  it('should offset a ghost cloned into a transformed containing block', () => {
    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      'position:absolute;left:100px;top:80px;width:200px;height:200px;' +
      'transform:translate(20px,30px);';
    const portal = document.createElement('div');
    wrapper.appendChild(portal);
    document.body.appendChild(wrapper);

    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: prepareGhostClone,
      },
      plugins: [ghost()],
    });
    const sourceEl = document.createElement('div');
    document.body.appendChild(sourceEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 40, y: 50 },
      shape: { left: 40, top: 50, width: 30, height: 20 },
    });
    const clone = portal.children[0] as HTMLElement;
    expect(clone).toBeDefined();
    let rect = clone.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(40);
    expect(rect.top).toBeCloseTo(50);

    moveDrag(dnd, 1, { x: 90, y: 100 });
    rect = clone.getBoundingClientRect();
    expect(rect.left).toBeCloseTo(90);
    expect(rect.top).toBeCloseTo(100);

    stopDrag(dnd, 1, { canceled: true });
    expect(portal.children).toHaveLength(0);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    wrapper.remove();
  });

  it('should propagate a platform rootElement error from the ghost', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform: {
        ...platform,
        rootElement: () => {
          throw new Error('root unavailable');
        },
        prepareGhostClone: prepareGhostClone,
      },
      plugins: [ghost()],
    });
    const sourceEl = document.createElement('div');
    document.body.appendChild(sourceEl);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    drag(draggable)(sourceEl);

    expect(() =>
      startDrag(dnd, {
        pointerId: 1,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 10, y: 10 },
        shape: { left: 0, top: 0, width: 50, height: 50 },
      })
    ).toThrow('root unavailable');

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    sourceEl.remove();
  });

  it('should remove the ghost clone when the drag is cancelled', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const { sourceEl, dispose } = setup(
      [pointerSensor(), ghost()],
      {},
      {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: prepareGhostClone,
      }
    );

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(60, 60);
    expect(portal.children).toHaveLength(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(portal.children).toHaveLength(0);

    dispose();
    portal.remove();
  });

  it('should track concurrent ghost clones independently per pointer', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const secondEl = document.createElement('div');
    secondEl.style.cssText =
      'position:absolute;left:400px;top:400px;width:50px;height:50px;';
    document.body.appendChild(secondEl);

    const { dnd, sourceEl, dispose } = setup(
      [pointerSensor(), ghost()],
      {},
      {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: prepareGhostClone,
      }
    );
    drag(createDraggable(dnd, { id: 'other', data: () => ({ value: 1 }) }))(
      secondEl
    );

    fire(sourceEl, 'pointerdown', 10, 10, 1);
    fire(secondEl, 'pointerdown', 410, 410, 2);
    await moveWindow(60, 60, 1);
    await moveWindow(460, 460, 2);
    expect(portal.children).toHaveLength(2);

    fire(window, 'pointerup', 60, 60, 1);
    expect(portal.children).toHaveLength(1);
    fire(window, 'pointerup', 460, 460, 2);
    expect(portal.children).toHaveLength(0);

    dispose();
    portal.remove();
    secondEl.remove();
  });

  it('should ignore a programmatic drag whose source has no element for the ghost', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform: {
        ...platform,
        rootElement: () => portal,
        prepareGhostClone: prepareGhostClone,
      },
      plugins: [ghost()],
    });
    // Created but never attached: there is nothing to clone.
    createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) });

    expect(() =>
      startDrag(dnd, {
        pointerId: 1,
        kind: 'pointer',
        driver: 'point',
        sourceId: 'src',
        point: { x: 0, y: 0 },
        shape: { left: 0, top: 0, width: 10, height: 10 },
      })
    ).not.toThrow();
    expect(portal.children).toHaveLength(0);
    expect(() => stopDrag(dnd, 1, { canceled: true })).not.toThrow();

    dnd[Symbol.dispose]();
    portal.remove();
  });

  it('should expose and restore drag state attributes across the lifecycle', () => {
    const { dnd, sourceEl, targetEl, dispose } = setup([dragState()]);
    sourceEl.setAttribute('data-drag-state', 'idle');
    targetEl.setAttribute('data-drop-state', 'rest');
    const seen: Record<string, [string | null, string | null]> = {};
    subscribe(dnd, 'start', () => {
      seen.start = [
        sourceEl.getAttribute('data-drag-state'),
        targetEl.getAttribute('data-drop-state'),
      ];
    });
    subscribe(dnd, 'over', () => {
      seen.over = [
        sourceEl.getAttribute('data-drag-state'),
        targetEl.getAttribute('data-drop-state'),
      ];
    });
    subscribe(dnd, 'beforeDrop', () => {
      seen.beforeDrop = [
        sourceEl.getAttribute('data-drag-state'),
        targetEl.getAttribute('data-drop-state'),
      ];
    });
    subscribe(dnd, 'drop', () => {
      seen.drop = [
        sourceEl.getAttribute('data-drag-state'),
        targetEl.getAttribute('data-drop-state'),
      ];
    });
    subscribe(dnd, 'finish', () => {
      seen.finish = [
        sourceEl.getAttribute('data-drag-state'),
        targetEl.getAttribute('data-drop-state'),
      ];
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    expect(sourceEl.getAttribute('data-drag-state')).toBe('dragging');
    expect(targetEl.getAttribute('data-drop-state')).toBe('rest');
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(sourceEl.getAttribute('data-drag-state')).toBe('dragging');
    expect(targetEl.getAttribute('data-drop-state')).toBe('over');
    stopDrag(dnd, 1);

    expect(seen).toEqual({
      start: ['dragging', 'rest'],
      over: ['dragging', 'over'],
      beforeDrop: ['dropping', 'over'],
      drop: ['dropping', 'over'],
      finish: ['idle', 'rest'],
    });
    expect(sourceEl.getAttribute('data-drag-state')).toBe('idle');
    expect(targetEl.getAttribute('data-drop-state')).toBe('rest');
    dispose();
  });

  it('should support custom drag state options and cancel states', () => {
    const { dnd, sourceEl, targetEl, dispose } = setup([
      dragState({
        sourceAttribute: 'data-my-drag',
        targetAttribute: 'data-my-drop',
        dragging: 'active',
        dropping: 'settling',
        canceling: 'aborting',
        over: 'hovered',
      }),
    ]);

    let canceling: string | null = null;
    subscribe(dnd, 'cancel', () => {
      canceling = sourceEl.getAttribute('data-my-drag');
    });

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(sourceEl.getAttribute('data-my-drag')).toBe('active');
    expect(targetEl.getAttribute('data-my-drop')).toBe('hovered');

    stopDrag(dnd, 1, { canceled: true });
    expect(canceling).toBe('aborting');
    expect(sourceEl.hasAttribute('data-my-drag')).toBe(false);
    expect(targetEl.hasAttribute('data-my-drop')).toBe(false);

    // A consumer change made while held is not clobbered on restoration.
    startDrag(dnd, {
      pointerId: 3,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    const offConsumerCancel = subscribe(dnd, 'cancel', () => {
      sourceEl.setAttribute('data-my-drag', 'app-owned');
    });
    stopDrag(dnd, 3, { canceled: true });
    offConsumerCancel();
    expect(sourceEl.getAttribute('data-my-drag')).toBe('app-owned');
    sourceEl.removeAttribute('data-my-drag');

    dispose();
  });

  it('should read drag state getter options on every operation', () => {
    let sourceAttribute = $state('data-first-drag');
    let targetAttribute = $state('data-first-drop');
    let dragging = $state('active');
    let over = $state('hovered');
    const { dnd, sourceEl, targetEl, dispose } = setup([
      dragState({
        get sourceAttribute() {
          return sourceAttribute;
        },
        get targetAttribute() {
          return targetAttribute;
        },
        get dragging() {
          return dragging;
        },
        get over() {
          return over;
        },
      }),
    ]);

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    expect(sourceEl.getAttribute('data-first-drag')).toBe('active');
    expect(targetEl.getAttribute('data-first-drop')).toBe('hovered');
    stopDrag(dnd, 1, { canceled: true });
    expect(sourceEl.hasAttribute('data-first-drag')).toBe(false);
    expect(targetEl.hasAttribute('data-first-drop')).toBe(false);

    sourceAttribute = 'data-second-drag';
    targetAttribute = 'data-second-drop';
    dragging = 'moving';
    over = 'above';
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 2, { x: 250, y: 250 });
    expect(sourceEl.getAttribute('data-second-drag')).toBe('moving');
    expect(targetEl.getAttribute('data-second-drop')).toBe('above');
    stopDrag(dnd, 2, { canceled: true });
    dispose();
  });

  const setupAutoscroll = (
    containerCss: string,
    contentCss: string,
    options?: Parameters<typeof autoscroll>[0],
    dragInit?: {
      kind?: 'pointer' | 'keyboard' | 'programmatic';
      point?: { x: number; y: number };
      shape?: { left: number; top: number; width: number; height: number };
      sourceCss?: string;
    }
  ) => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [autoscroll(options)],
    });
    const container = document.createElement('div');
    container.style.cssText = containerCss;
    const content = document.createElement('div');
    content.style.cssText = contentCss;
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      dragInit?.sourceCss ??
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: dragInit?.kind ?? 'pointer',
      driver: dragInit?.kind === 'keyboard' ? 'source' : 'point',
      sourceId: 'src',
      point: dragInit?.point ?? { x: 25, y: 25 },
      shape: dragInit?.shape ?? {
        left: 0,
        top: 0,
        width: 50,
        height: 50,
      },
    });
    return {
      dnd,
      container,
      cleanup: () => {
        stopDrag(dnd, 1, { canceled: true });
        dnd[Symbol.dispose]();
        container.remove();
      },
    };
  };

  const setupManualFrameAutoscroll = (
    options?: Parameters<typeof autoscroll>[0],
    dragInit?: {
      kind?: 'pointer' | 'keyboard' | 'programmatic';
      driver?: 'point' | 'source';
      point?: { x: number; y: number };
      shape?: { left: number; top: number; width: number; height: number };
      sourceCss?: string;
    },
    platformOverrides?: Partial<DomPlatform>
  ) => {
    const frames: {
      callback: (time: number) => void;
      cancelled: boolean;
    }[] = [];
    const framePlatform: DomPlatform = {
      ...platform,
      ...platformOverrides,
      requestFrame: (callback) => {
        const frame = { callback, cancelled: false };
        frames.push(frame);
        return () => {
          frame.cancelled = true;
        };
      },
    };
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform: framePlatform,
      plugins: [autoscroll(options)],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.cssText = 'height:1000px;';
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      dragInit?.sourceCss ??
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: dragInit?.kind ?? 'pointer',
      driver: dragInit?.driver ?? 'point',
      sourceId: 'src',
      point: dragInit?.point ?? { x: 25, y: 25 },
      shape: dragInit?.shape ?? {
        left: 0,
        top: 0,
        width: 50,
        height: 50,
      },
    });
    return {
      dnd,
      container,
      frames,
      cleanup: () => {
        stopDrag(dnd, 1, { canceled: true });
        dnd[Symbol.dispose]();
        container.remove();
      },
    };
  };

  it('should keep autoscrolling when frame timestamps repeat', () => {
    const { dnd, container, frames, cleanup } = setupManualFrameAutoscroll();

    moveDrag(dnd, 1, { x: 100, y: 195 });
    expect(frames).toHaveLength(1);
    // First frame establishes the clock; the next repeats the same timestamp
    // and must skip instead of treating zero elapsed time as a scroll limit.
    frames.shift()!.callback(100);
    expect(frames).toHaveLength(1);
    frames.shift()!.callback(100);
    expect(container.scrollTop).toBe(0);
    expect(frames).toHaveLength(1);
    frames.shift()!.callback(116);
    expect(container.scrollTop).toBeGreaterThan(0);
    expect(frames).toHaveLength(1);

    cleanup();
  });

  it('should keep autoscrolling when fractional frame deltas do not move yet', () => {
    const { dnd, container, frames, cleanup } = setupManualFrameAutoscroll({
      speed: () => 10,
    });
    container.scrollTop = 10;

    moveDrag(dnd, 1, { x: 100, y: 195 });
    expect(frames).toHaveLength(1);
    frames.shift()!.callback(100);
    let now = 100;
    for (let frame = 0; frame < 8; frame++) {
      now += 16;
      frames.shift()!.callback(now);
      // Each subpixel frame keeps the loop alive until pixels accumulate.
      expect(frames).toHaveLength(1);
    }
    expect(container.scrollTop).toBeGreaterThan(10);

    cleanup();
  });

  it('should retain fractional scroll progress across source moves', () => {
    const scrollDeltas: number[] = [];
    const { dnd, container, frames, cleanup } = setupManualFrameAutoscroll(
      { speed: () => 25 },
      {
        kind: 'keyboard',
        driver: 'source',
        point: { x: 65, y: 160 },
        shape: { left: 50, top: 150, width: 30, height: 20 },
        sourceCss:
          'position:absolute;left:50px;top:150px;width:30px;height:20px;',
      },
      {
        scrollBy: (element, dx, dy) => {
          scrollDeltas.push(dy);
          // Simulate a browser that refuses subpixel scroll requests so the
          // tracker's fractional remainder is observable across frames.
          if (Math.abs(dy) < 1) {
            return false;
          }
          return dom.scrollBy(element, dx, dy);
        },
      }
    );

    moveDrag(dnd, 1, { x: 65, y: 160 });
    expect(frames).toHaveLength(1);
    frames.shift()!.callback(100);
    // 16ms at 25px/s is 0.4px: below one pixel, so it stays pending.
    frames.shift()!.callback(116);
    expect(scrollDeltas.at(-1)).toBeCloseTo(0.4);

    // A source move resets scroll direction history, not the fractional
    // remainder; the next frames must accumulate toward one pixel.
    moveDrag(dnd, 1, { x: 65, y: 160 });
    frames.shift()!.callback(132);
    expect(scrollDeltas.at(-1)).toBeCloseTo(0.8);
    frames.shift()!.callback(148);
    expect(scrollDeltas.at(-1)).toBeCloseTo(1.2);
    expect(container.scrollTop).toBeGreaterThan(0);

    cleanup();
  });

  it('should autoscroll upward near the top edge', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;'
    );
    container.scrollTop = 300;

    moveDrag(dnd, 1, { x: 100, y: 5 });
    await sleep(250);
    expect(container.scrollTop).toBeLessThan(300);

    cleanup();
  });

  it('should autoscroll horizontally near the right edge', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;'
    );

    moveDrag(dnd, 1, { x: 195, y: 100 });
    await sleep(250);
    expect(container.scrollLeft).toBeGreaterThan(0);

    cleanup();
  });

  it('should autoscroll keyboard drags from dragged element bounds and stop at the edge zone', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 120 },
        shape: { left: 55, top: 60, width: 90, height: 120 },
        sourceCss:
          'position:absolute;left:55px;top:60px;width:90px;height:120px;',
      }
    );

    // The pointer is away from every edge, while the element's bottom edge
    // extends into the bottom edge zone.
    moveDrag(dnd, 1, { x: 100, y: 120 });
    await sleep(250);
    const settled = container.scrollTop;
    expect(settled).toBeGreaterThan(0);
    // Scrolling moved the element out of the bottom edge zone (20px), so it
    // stops instead of continuing to the scroll limit (800px).
    expect(settled).toBeLessThan(100);
    await sleep(250);
    expect(container.scrollTop).toBe(settled);

    cleanup();
  });

  it('should start keyboard autoscroll when a small element edge enters the top edge zone', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        shape: { left: 90, top: 330, width: 20, height: 20 },
        // Visible at y=30 while the container is scrolled down by 300px.
        sourceCss:
          'position:absolute;left:90px;top:330px;width:20px;height:20px;',
      }
    );
    container.scrollTop = 300;

    // The pointer is just outside the top edge zone, while the element's top
    // edge is inside it.
    moveDrag(dnd, 1, { x: 100, y: 49 });
    await sleep(250);
    expect(container.scrollTop).toBeLessThan(300);

    cleanup();
  });

  it('should autoscroll outer scrollers when an inner scroller clips the dragged element', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [autoscroll({ edgeZone: 20 })],
    });
    const outer = document.createElement('div');
    outer.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto;';
    const content = document.createElement('div');
    content.style.cssText = 'position:relative;width:600px;height:100px;';
    const inner = document.createElement('div');
    inner.style.cssText =
      'position:absolute;left:220px;top:0;width:100px;height:100px;overflow-x:hidden;overflow-y:auto;';
    const innerContent = document.createElement('div');
    innerContent.style.cssText = 'position:relative;height:400px;';
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:10px;top:40px;width:50px;height:20px;';
    innerContent.appendChild(sourceEl);
    inner.appendChild(innerContent);
    content.appendChild(inner);
    outer.appendChild(content);
    document.body.appendChild(outer);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    startDrag(dnd, {
      pointerId: 1,
      kind: 'keyboard',
      driver: 'source',
      sourceId: 'src',
      point: { x: 225, y: 50 },
      shape: { left: 225, top: 40, width: 50, height: 20 },
    });

    // The element is vertically away from the inner scroller's edges, but
    // clipped horizontally by the outer scroller. The inner scroller must not
    // record a bogus horizontal direction that blocks the outer scroller.
    moveDrag(dnd, 1, { x: 225, y: 50 });
    await vi.waitFor(
      () => {
        expect(outer.scrollLeft).toBeGreaterThanOrEqual(95);
      },
      { timeout: 1500 }
    );
    await sleep(150);
    const settled = outer.scrollLeft;
    expect(settled).toBeLessThan(130);
    await sleep(250);
    expect(outer.scrollLeft).toBe(settled);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    outer.remove();
  });

  it('should autoscroll keyboard drags horizontally from dragged element bounds', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 120, y: 100 },
        shape: { left: 105, top: 90, width: 90, height: 20 },
        sourceCss:
          'position:absolute;left:105px;top:90px;width:90px;height:20px;',
      }
    );

    moveDrag(dnd, 1, { x: 120, y: 100 });
    await sleep(250);
    const settled = container.scrollLeft;
    expect(settled).toBeGreaterThan(0);
    // The element (35px past the edge zone) leaves it after scrolling, so
    // autoscroll stops well before the scroll limit.
    expect(settled).toBeLessThan(100);
    await sleep(250);
    expect(container.scrollLeft).toBe(settled);

    cleanup();
  });

  it('should keep autoscrolling after the pointer leaves the scroll container', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;'
    );

    // The element is still inside the container, but the pointer moves just
    // past its right edge; the source's scroll ancestors must still be used.
    moveDrag(dnd, 1, { x: 220, y: 100 });
    await sleep(250);
    expect(container.scrollLeft).toBeGreaterThan(0);

    cleanup();
  });

  it('should autoscroll left when the pointer leaves the container on the left', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:100px;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;'
    );
    container.scrollLeft = 300;

    moveDrag(dnd, 1, { x: 80, y: 100 });
    await sleep(250);
    expect(container.scrollLeft).toBeLessThan(300);

    cleanup();
  });

  it('should follow the virtual pointer for pointerNavigation keyboard autoscroll', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [
        keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
        autoscroll(),
      ],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.cssText = 'position:relative;height:1000px;';
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:80px;top:80px;width:20px;height:20px;';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    fireKey(sourceEl, ' ');
    // The source stays centered while the virtual pointer moves into the
    // bottom edge zone; autoscroll must follow the pointer, not the source.
    fireKey(sourceEl, 'ArrowDown');
    await vi.waitFor(
      () => {
        expect(container.scrollTop).toBeGreaterThan(0);
      },
      { timeout: 1500 }
    );
    fireKey(sourceEl, 'Escape');

    dnd[Symbol.dispose]();
    container.remove();
  });

  it('should not scroll from a source edge when a virtual pointer is away from it', async () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [
        keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
        autoscroll(),
      ],
    });
    const container = document.createElement('div');
    container.style.cssText =
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;';
    const content = document.createElement('div');
    content.style.cssText = 'position:relative;height:1000px;';
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:80px;top:310px;width:20px;height:20px;';
    content.appendChild(sourceEl);
    container.appendChild(content);
    document.body.appendChild(container);
    container.scrollTop = 300;
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    fireKey(sourceEl, ' ');
    // The source is near the top edge while the virtual pointer moves back
    // into the middle of the container; the pointer must win.
    fireKey(sourceEl, 'ArrowDown');
    await sleep(150);
    expect(container.scrollTop).toBe(300);
    fireKey(sourceEl, 'Escape');

    dnd[Symbol.dispose]();
    container.remove();
  });

  it('should autoscroll keyboard drags when the pointer leaves the scroll container', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        shape: { left: 150, top: 90, width: 40, height: 20 },
        sourceCss:
          'position:absolute;left:150px;top:90px;width:40px;height:20px;',
      }
    );

    // The pointer is outside the container while the dragged element still
    // overlaps it and protrudes into its right edge zone.
    moveDrag(dnd, 1, { x: 230, y: 100 });
    await sleep(250);
    const settled = container.scrollLeft;
    expect(settled).toBeGreaterThan(0);
    expect(settled).toBeLessThan(100);
    await sleep(250);
    expect(container.scrollLeft).toBe(settled);

    cleanup();
  });

  it('should autoscroll keyboard drags to show an element outside the container', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'width:1000px;height:50px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        // Layout box sits beyond the container's right edge.
        shape: { left: 215, top: 90, width: 20, height: 20 },
        sourceCss:
          'position:absolute;left:215px;top:90px;width:20px;height:20px;',
      }
    );

    moveDrag(dnd, 1, { x: 100, y: 100 });
    await vi.waitFor(
      () => {
        // The element's right edge must clear the 40px edge zone.
        expect(container.scrollLeft).toBeGreaterThanOrEqual(75);
      },
      { timeout: 1500 }
    );
    await sleep(150);
    const settled = container.scrollLeft;
    // Scrolls the element back into view (out of the right edge zone) and
    // stops instead of continuing to the scroll limit (800px).
    expect(settled).toBeLessThan(200);
    await sleep(250);
    expect(container.scrollLeft).toBe(settled);

    cleanup();
  });

  it('should not oscillate when a keyboard-dragged element cannot fit between edge zones', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 30 },
        // 150px tall in a 200px viewport with 40px edge zones: it cannot fit
        // without touching at least one edge zone.
        shape: { left: 0, top: 320, width: 200, height: 150 },
        sourceCss:
          'position:absolute;left:0;top:320px;width:200px;height:150px;',
      }
    );
    container.scrollTop = 300;

    // Both edges are in the edge zones and the pointer selects the top edge.
    moveDrag(dnd, 1, { x: 100, y: 30 });
    await sleep(500);
    const settled = container.scrollTop;
    // Scrolling pushed the element toward the opposite edge; it stops on the
    // direction reversal instead of bouncing between the edge zones.
    expect(settled).toBeLessThan(300);
    expect(settled).toBeGreaterThan(200);
    await sleep(250);
    expect(container.scrollTop).toBe(settled);

    cleanup();
  });

  it('should let a normal keyboard-dragged element reverse scroll to get back in view', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:2000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        shape: { left: 90, top: 700, width: 20, height: 20 },
        sourceCss:
          'position:absolute;left:90px;top:700px;width:20px;height:20px;',
      }
    );
    container.scrollTop = 300;
    const sourceEl = container.firstElementChild!
      .firstElementChild as HTMLElement;

    // The element starts below the container and autoscrolls downward.
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await vi.waitFor(() => expect(container.scrollTop).toBeGreaterThan(350), {
      timeout: 1500,
    });

    // A later keyboard move puts the element above the container while the
    // downward loop is still active. It must reverse instead of stopping
    // with the element clipped outside the opposite edge.
    sourceEl.style.top = '0px';
    await vi.waitFor(() => expect(container.scrollTop).toBeLessThan(50), {
      timeout: 1500,
    });

    cleanup();
  });

  it('should re-check keyboard moves after layout catches up', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 125 },
        shape: { left: 90, top: 600, width: 20, height: 20 },
        sourceCss:
          'position:absolute;left:90px;top:600px;width:20px;height:20px;',
      }
    );
    container.scrollTop = 500;
    const sourceEl = container.firstElementChild!
      .firstElementChild as HTMLElement;

    // At scrollTop=500 the source sits between the edge zones: the move
    // itself does not look near an edge yet.
    moveDrag(dnd, 1, { x: 100, y: 125 });
    // The consumer's DOM update lands after the move event and puts the
    // source in the top edge zone; the next frame must notice it.
    sourceEl.style.top = '510px';
    await vi.waitFor(() => expect(container.scrollTop).toBeLessThan(490), {
      timeout: 1500,
    });

    cleanup();
  });

  it('should use the pointer direction when keyboard bounds span both edges', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        shape: { left: 0, top: 250, width: 200, height: 300 },
        // With scrollTop=300, spans from y=-50 to y=250.
        sourceCss:
          'position:absolute;left:0;top:250px;width:200px;height:300px;',
      }
    );
    container.scrollTop = 300;

    // The bounds cover both vertical edge zones; with the pointer in the
    // middle there is no direction, so it must not scroll.
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await sleep(150);
    expect(container.scrollTop).toBe(300);

    // Moving the pointer into the bottom edge zone scrolls down instead of
    // being trapped scrolling up from the top condition.
    moveDrag(dnd, 1, { x: 100, y: 180 });
    await sleep(250);
    expect(container.scrollTop).toBeGreaterThan(300);

    cleanup();
  });

  it('should use the last keyboard move direction when oversized bounds span both edges', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'keyboard',
        point: { x: 100, y: 100 },
        shape: { left: 0, top: 250, width: 200, height: 150 },
        sourceCss:
          'position:absolute;left:0;top:250px;width:200px;height:150px;',
      }
    );
    container.scrollTop = 230;

    // Bounds span y=20..170 inside the 200px container, so both edge zones
    // match. The pointer is in neither zone, but keyboard navigation moved
    // it downward, which selects the downward scroll direction.
    moveDrag(dnd, 1, { x: 100, y: 130 });
    await sleep(250);
    const settled = container.scrollTop;
    expect(settled).toBeGreaterThan(230);
    await sleep(250);
    expect(container.scrollTop).toBe(settled);

    cleanup();
  });

  it('should pass keyboard dragged element edge distance to the autoscroll speed profile', async () => {
    const distances: number[] = [];
    const { dnd, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      {
        speed: (distanceToEdge) => {
          distances.push(distanceToEdge);
          return 0;
        },
      },
      {
        kind: 'keyboard',
        point: { x: 100, y: 161 },
        shape: { left: 90, top: 151, width: 20, height: 20 },
        sourceCss:
          'position:absolute;left:90px;top:151px;width:20px;height:20px;',
      }
    );

    moveDrag(dnd, 1, { x: 100, y: 161 });
    await sleep(150);
    // Container bottom (200) minus element bottom (171); the pointer is 39px
    // from the edge.
    expect(distances[0]).toBe(29);

    cleanup();
  });

  it('should keep pointer autoscroll based on the pointer, not the shape', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      undefined,
      {
        kind: 'pointer',
        point: { x: 100, y: 120 },
        shape: { left: 55, top: 60, width: 90, height: 120 },
      }
    );

    // The shape extends into the bottom edge zone, but the pointer does not.
    moveDrag(dnd, 1, { x: 100, y: 120 });
    await sleep(250);
    expect(container.scrollTop).toBe(0);

    cleanup();
  });

  it('should autoscroll from the middle with a large custom edge zone', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      { edgeZone: 150 }
    );
    container.scrollTop = 300;

    // (100, 100) is mid-container but within 150px of the top edge, so
    // the enlarged zone scrolls it upward — with the default 40px zone
    // the same point is inert (see the first autoscroll test).
    moveDrag(dnd, 1, { x: 100, y: 100 });
    await sleep(250);
    expect(container.scrollTop).toBeLessThan(300);

    cleanup();
  });

  it('should read autoscroll getter options on every move', async () => {
    let edgeZone = $state(0);
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      {
        get edgeZone() {
          return edgeZone;
        },
      }
    );
    container.scrollTop = 300;

    moveDrag(dnd, 1, { x: 100, y: 10 });
    await sleep(100);
    expect(container.scrollTop).toBe(300);

    edgeZone = 50;
    moveDrag(dnd, 1, { x: 100, y: 5 });
    await sleep(250);
    expect(container.scrollTop).toBeLessThan(300);

    cleanup();
  });

  it('should build the default linear autoscroll speed profile', () => {
    const defaultSpeed = autoscrollSpeed();
    expect(defaultSpeed(-10)).toBe(600);
    expect(defaultSpeed(0)).toBe(600);
    expect(defaultSpeed(20)).toBe(300);
    expect(defaultSpeed(40)).toBeCloseTo(90);
    expect(defaultSpeed(80)).toBeCloseTo(90);

    const configured = autoscrollSpeed({ edgeZone: 100, maxSpeed: 1000 });
    expect(configured(0)).toBe(1000);
    expect(configured(50)).toBe(500);
    expect(configured(100)).toBeCloseTo(150);
    expect(configured(200)).toBeCloseTo(150);
  });

  it('should use a custom autoscroll speed profile', async () => {
    const distances: number[] = [];
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;',
      {
        speed: (distanceToEdge) => {
          distances.push(distanceToEdge);
          return 0;
        },
      }
    );
    container.scrollTop = 300;

    moveDrag(dnd, 1, { x: 100, y: 195 });
    await sleep(250);
    // The custom profile returns zero, so it overrides the default profile.
    expect(container.scrollTop).toBe(300);
    expect(distances.length).toBeGreaterThan(0);
    expect(distances[0]).toBe(5);

    cleanup();
  });

  it('should retarget an active drag after autoscroll shifts layout under the pointer', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;'
    );
    const content = container.firstElementChild as HTMLElement;
    const targetEl = document.createElement('div');
    targetEl.style.cssText =
      'position:absolute;left:0;top:200px;width:200px;height:800px;';
    content.appendChild(targetEl);
    const droppable = createDroppable(dnd, { id: 'dst' });
    drop(droppable)(targetEl);

    // Initially the target's top (200) is just below the stationary pointer.
    moveDrag(dnd, 1, { x: 100, y: 190 });
    expect(isOver(droppable)).toBe(false);

    // Autoscroll scrolls the container; the target slides under the pointer
    // and must be entered without another pointer move.
    await vi.waitFor(
      () => {
        expect(container.scrollTop).toBeGreaterThan(0);
        expect(isOver(droppable)).toBe(true);
      },
      { timeout: 1500 }
    );

    cleanup();
  });

  it('should stop autoscrolling once the operation finishes', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:1000px;'
    );

    moveDrag(dnd, 1, { x: 100, y: 195 });
    await sleep(250);
    expect(container.scrollTop).toBeGreaterThan(0);

    stopDrag(dnd, 1, { canceled: true });
    const settled = container.scrollTop;
    await sleep(250);
    expect(container.scrollTop).toBe(settled);

    cleanup();
  });

  it('should not scroll containers that cannot scroll', async () => {
    const { dnd, container, cleanup } = setupAutoscroll(
      'position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto;',
      'height:50px;'
    );

    moveDrag(dnd, 1, { x: 100, y: 195 });
    await sleep(250);
    expect(container.scrollTop).toBe(0);

    cleanup();
  });

  it('should autoscroll the window when no scrollable ancestor is near an edge', async () => {
    const spacer = document.createElement('div');
    spacer.style.height = '3000px';
    document.body.appendChild(spacer);
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [autoscroll()],
    });
    const sourceEl = document.createElement('div');
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.appendChild(sourceEl);
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );

    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'src',
      point: { x: 25, y: 25 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    moveDrag(dnd, 1, { x: 100, y: window.innerHeight - 5 });
    await sleep(350);
    expect(window.scrollY).toBeGreaterThan(0);

    stopDrag(dnd, 1, { canceled: true });
    dnd[Symbol.dispose]();
    spacer.remove();
    sourceEl.remove();
    window.scrollTo(0, 0);
  });

  it('should compose context modifiers before per-draggable ones on every drag', () => {
    // Ported from dnd-kit's manager-modifiers suite, adapted to this
    // library's composition semantics: context-level modifiers run
    // first, then the source's own — on every drag, for every source,
    // and they survive drag stops (nothing is destroyed per operation).
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
      modifiers: [(point) => ({ x: point.x + 10, y: point.y })],
    });
    const makeEl = (top: number) => {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;left:0;top:${top}px;width:50px;height:50px;`;
      document.body.appendChild(el);
      return el;
    };
    const elA = makeEl(0);
    const elB = makeEl(60);
    const detachA = drag(
      createDraggable(dnd, {
        id: 'a',
        data: () => ({ value: 1 }),
        modifiers: [(point) => ({ x: point.x * 2, y: point.y * 2 })],
      })
    )(elA) as () => void;
    const detachB = drag(
      createDraggable(dnd, { id: 'b', data: () => ({ value: 2 }) })
    )(elB) as () => void;
    const shape = { left: 0, top: 0, width: 50, height: 50 };

    // Drag 1 (source a): (100, 100) → context +10x → (110, 100) →
    // per-draggable ×2 → (220, 200). The reverse order would give
    // x=210, so the x value pins the composition order.
    startDrag(dnd, {
      pointerId: 1,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'a',
      point: { x: 0, y: 0 },
      shape,
    });
    moveDrag(dnd, 1, { x: 100, y: 100 });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 220, y: 200 });
    stopDrag(dnd, 1, { canceled: true });

    // Drag 2 (source b, no own modifiers): the context modifier still
    // applies — it was not consumed or destroyed by the first drag.
    startDrag(dnd, {
      pointerId: 2,
      kind: 'pointer',
      driver: 'point',
      sourceId: 'b',
      point: { x: 0, y: 0 },
      shape,
    });
    moveDrag(dnd, 2, { x: 100, y: 100 });
    expect(currentPointOf(operation(dnd)!)).toEqual({ x: 110, y: 100 });
    stopDrag(dnd, 2, { canceled: true });

    detachA();
    detachB();
    dnd[Symbol.dispose]();
    elA.remove();
    elB.remove();
  });

  it('should own registration by attachment cleanup and enforce node ownership', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const el = document.createElement('div');
    const el2 = document.createElement('div');
    const handleEl = document.createElement('span');
    document.body.append(el, el2);

    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    // Descriptors are pure: creating them registers nothing.
    expect(draggables(dnd).size).toBe(0);
    expect(droppables(dnd).size).toBe(0);
    expect(elementOf(draggable)).toBeUndefined();
    expect(handleOf(draggable)).toBeUndefined();
    expect(payloadOf(draggable)).toEqual({ value: 1 });

    const detachDrag = drag(draggable)(el) as () => void;
    const detachHandle = dragHandle(draggable)(handleEl) as () => void;
    const detachDrop = drop(droppable)(el) as () => void;

    expect(draggables(dnd).get('src')).toBe(draggable);
    expect(droppables(dnd).get('dst')).toBe(droppable);
    expect(elementOf(draggable)).toBe(el);
    expect(elementOf(droppable)).toBe(el);
    expect(handleOf(draggable)).toBe(handleEl);

    // A node can carry one live attachment per kind; drag and drop coexist.
    expect(() =>
      drag(createDraggable(dnd, { id: 'other', data: () => ({ value: 2 }) }))(
        el
      )
    ).toThrow(/draggable attachment/);
    expect(() => drag(draggable)(el)).toThrow(/draggable attachment/);
    expect(() => drop(createDroppable(dnd, { id: 'other-drop' }))(el)).toThrow(
      /droppable attachment/
    );
    expect(() => drop(droppable)(el)).toThrow(/droppable attachment/);
    expect(() => dragHandle(draggable)(handleEl)).toThrow(/handle attachment/);

    // Detaching a drag frees the node; handles are keyed by id and survive
    // descriptor replacement on the same node.
    detachDrag();
    expect(draggables(dnd).has('src')).toBe(false);
    expect(handleOf(draggable)).toBe(handleEl);
    const fresh = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 2 }),
    });
    const detachFresh = drag(fresh)(el) as () => void;
    expect(draggables(dnd).get('src')).toBe(fresh);
    expect(handleOf(fresh)).toBe(handleEl);
    expect(handleOf(draggable)).toBe(handleEl);

    // Stale descriptor reads resolve the current registration by id.
    expect(payloadOf(draggable)).toEqual({ value: 2 });
    expect(elementOf(draggable)).toBe(el);

    // Detaching frees the node for reattachment.
    detachHandle();
    expect(handlesOf(fresh).size).toBe(0);
    const detachFreshHandle = dragHandle(fresh)(handleEl) as () => void;
    expect(handleOf(fresh)).toBe(handleEl);
    detachFreshHandle();
    expect(handleOf(fresh)).toBeUndefined();

    // Droppables follow the same detach/reattach ownership rules.
    detachDrop();
    expect(droppables(dnd).has('dst')).toBe(false);
    const freshDrop = createDroppable(dnd, { id: 'dst' });
    const detachFreshDrop = drop(freshDrop)(el) as () => void;
    expect(droppables(dnd).get('dst')).toBe(freshDrop);
    expect(elementOf(droppable)).toBe(el);
    expect(accepts(droppable, draggable)).toBe(true);

    // Attaching the same id to a different node replaces the registry entry;
    // the old node's cleanup must not unregister the new node.
    const moved = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 3 }),
    });
    const detachMoved = drag(moved)(el2) as () => void;
    expect(draggables(dnd).get('src')).toBe(moved);
    expect(elementOf(moved)).toBe(el2);
    detachFresh();
    expect(draggables(dnd).get('src')).toBe(moved);
    expect(elementOf(moved)).toBe(el2);

    // The freed node can be bound again.
    const back = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 4 }),
    });
    const detachBack = drag(back)(el) as () => void;
    expect(draggables(dnd).get('src')).toBe(back);
    expect(elementOf(back)).toBe(el);

    detachBack();
    detachMoved();
    detachFreshDrop();
    expect(draggables(dnd).size).toBe(0);
    expect(droppables(dnd).size).toBe(0);
    expect(elementOf(back)).toBeUndefined();
    expect(elementOf(freshDrop)).toBeUndefined();

    dnd[Symbol.dispose]();
    el.remove();
    el2.remove();
  });

  it('should unregister on detach without immediately canceling active operations', async () => {
    const {
      dnd,
      draggable,
      droppable,
      sourceEl,
      targetEl,
      detachSource,
      detachTarget,
      dispose,
    } = setup([pointerSensor()]);
    const reasons: string[] = [];
    subscribe(dnd, 'finish', ({ reason }) => reasons.push(reason));

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(status(dnd)).toBe('dragging');
    expect(isOver(droppable)).toBe(true);

    detachSource();
    expect(draggables(dnd).has('src')).toBe(false);
    // Only context disposal cancels immediately; detaching merely unregisters.
    expect(status(dnd)).toBe('dragging');
    expect(operations(dnd).size).toBe(1);
    expect(isDragged(draggable)).toBe(true);
    fire(window, 'pointerup', 250, 250);
    expect(status(dnd)).toBe('idle');
    expect(reasons).toEqual(['cancel']);
    expect(isDragged(draggable)).toBe(false);
    expect(isOver(droppable)).toBe(false);

    // Detaching a target mid-drag also leaves the operation running until
    // the next move/stop resolves a registered target.
    drag(createDraggable(dnd, { id: 'src', data: () => ({ value: 1 }) }))(
      sourceEl
    );
    fire(sourceEl, 'pointerdown', 10, 10, 2);
    await moveWindow(250, 250, 2);
    expect(targetOf(operation(dnd)!)?.id).toBe('dst');
    detachTarget();
    expect(status(dnd)).toBe('dragging');
    expect(operations(dnd).size).toBe(1);
    fire(window, 'pointerup', 250, 250, 2);
    expect(status(dnd)).toBe('idle');
    expect(reasons).toEqual(['cancel', 'cancel']);

    dispose();
    targetEl.remove();
  });

  it('should keep a keyboard drag active when its descriptor is replaced', () => {
    const { dnd, sourceEl, detachSource, dispose } = setup([
      keyboardSensor({ navigation: pointerNavigation({ step: 100 }) }),
    ]);
    fireKey(sourceEl, ' ');
    expect(status(dnd)).toBe('dragging');

    let moves = 0;
    const replacement = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 2 }),
      onMove: () => {
        moves++;
      },
    });
    detachSource();
    drag(replacement)(sourceEl);
    expect(status(dnd)).toBe('dragging');

    fireKey(document.body, 'ArrowRight');
    expect(moves).toBe(1);
    fireKey(document.body, 'Escape');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should clear registrations and attachment state on context disposal', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      plugins: [],
      platform,
    });
    const el = document.createElement('div');
    const handleEl = document.createElement('span');
    document.body.append(el);
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
    });
    const droppable = createDroppable(dnd, { id: 'dst' });
    const detachDrag = drag(draggable)(el) as () => void;
    const detachHandle = dragHandle(draggable)(handleEl) as () => void;
    const detachDrop = drop(droppable)(el) as () => void;
    expect(elementOf(draggable)).toBe(el);
    expect(elementOf(droppable)).toBe(el);
    expect(handleOf(draggable)).toBe(handleEl);

    dnd[Symbol.dispose]();
    expect(elementOf(draggable)).toBeUndefined();
    expect(elementOf(droppable)).toBeUndefined();
    expect(handlesOf(draggable).size).toBe(0);
    expect(draggables(dnd).size).toBe(0);
    expect(droppables(dnd).size).toBe(0);
    expect(() => drag(draggable)(el)).toThrow(/disposed/);
    expect(() => dragHandle(draggable)(handleEl)).toThrow(/disposed/);
    expect(() => drop(droppable)(el)).toThrow(/disposed/);

    // Late attachment cleanups after teardown are harmless no-ops.
    expect(() => {
      detachDrag();
      detachDrop();
      detachHandle();
    }).not.toThrow();
    expect(draggables(dnd).size).toBe(0);
    expect(droppables(dnd).size).toBe(0);
    el.remove();
  });
});
