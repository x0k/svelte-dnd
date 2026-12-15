import { tick } from 'svelte';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { closestCenter } from './helpers/collision.ts';
import {
  accepts,
  createDnd,
  createDraggable,
  createDroppable,
  currentPointOf,
  payloadOf,
  deltaOf,
  drag,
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
  ownerOf,
  positionOf,
  shapeOf,
  sourceOf,
  startDrag,
  status,
  stopDrag,
  subscribe,
  subscribeRegistry,
  targetOf,
  targetIdOf,
  updateShape,
} from './index.ts';
import { restrictToAxis, snapToGrid } from './helpers/modifiers.ts';
import { collisions, resolveTarget } from './targeting.ts';
import { autoscroll } from './plugins/autoscroll.ts';
import { ghost } from './plugins/ghost.ts';
import { keyboardSensor } from './plugins/keyboard-sensor.ts';
import { pointerSensor } from './plugins/pointer-sensor.ts';
import type {
  DeepReadonly,
  Dnd,
  DraggableOptions,
  Draggable,
  DndPlugin,
  DroppableOptions,
} from './index.ts';

interface Item {
  value: number;
}

function fire(
  el: Element | Window,
  type: string,
  x: number,
  y: number,
  pointerId = 1
) {
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerId,
      isPrimary: true,
    })
  );
}

/** Flush pointer moves through the sensor's rAF coalescing. */
const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function moveWindow(x: number, y: number, pointerId = 1) {
  fire(window, 'pointermove', x, y, pointerId);
  await nextFrame();
}

function fireKey(el: Element, key: string, init: KeyboardEventInit = {}) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init })
  );
}

function setup(
  plugins: NonNullable<Parameters<typeof createDnd>[0]>['plugins'] = [],
  droppableOptions: Omit<DroppableOptions<Item, Item>, 'id'> = {}
) {
  const dnd = createDnd<Item>({ resolveTarget, plugins });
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
  const droppable = createDroppable<Item, Item>(dnd, {
    id: 'dst',
    ...droppableOptions,
  });
  const detachSource = drag(draggable)(sourceEl) as () => void;
  drop(droppable)(targetEl);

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
    const seenHandles: (HTMLElement | undefined)[] = [];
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
    // A late-attached handle is bound (and touch-action managed) at once.
    expect(handleEl.style.touchAction).toBe('none');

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
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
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

    // Drop: the following click is suppressed exactly once.
    await startDragViaPointer();
    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');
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
    const first = setup([pointerSensor()]);
    await dropViaPointer(first.sourceEl);
    first.dispose();
    fireClick();
    expect(clicks).toEqual(['click']);

    // A pending suppression also expires on its own.
    const second = setup([pointerSensor()]);
    await dropViaPointer(second.sourceEl);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    fireClick();
    expect(clicks).toEqual(['click', 'click']);

    document.body.removeEventListener('click', onClick);
    second.dispose();
  }, 5000);

  it('should support beforeDrop prevention', async () => {
    const onDrop = vi.fn();
    const { dnd, sourceEl, dispose } = setup([pointerSensor()], { onDrop });
    const offBefore = subscribe(dnd, 'beforeDrop', (e) => e.preventDefault());
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    fire(window, 'pointerup', 250, 250);

    expect(reason).toBe('cancel');
    expect(onDrop).not.toHaveBeenCalled();
    offBefore();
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
    expectTypeOf(payloadOf(draggable)).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(payloadOf(draggable)).toEqual({ value: 42 });
    expect(isDragged(draggable)).toBe(true);
    expectTypeOf(ownerOf(draggable)).toEqualTypeOf<Dnd<Item>>();
    expectTypeOf(ownerOf(op)).toEqualTypeOf<Dnd<Item>>();
    expect(ownerOf(draggable)).toBe(dnd);
    expect(ownerOf(op)).toBe(dnd);

    fire(window, 'pointerup', 250, 250);
    expect(isDragged(draggable)).toBe(false);
    expect(operations(dnd).size).toBe(0);
    dispose();
  });

  it('should spawn and remove a ghost clone', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const { sourceEl, dispose } = setup([
      pointerSensor(),
      ghost({ portalTo: () => portal, class: ['ghost-clone', 'extra'] }),
    ]);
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
    expect(clone.style.transform).toContain('translate3d');

    await moveWindow(120, 120);
    expect(clone.style.transform).not.toContain('translate3d(0px, 0px');

    fire(window, 'pointerup', 120, 120);
    expect(portal.children.length).toBe(0);

    dispose();
    portal.remove();
  });

  it('should size the ghost clone to the source rect under content-box', async () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
      resolveTarget,
      plugins: [pointerSensor(), ghost({ portalTo: () => portal })],
    });
    const sourceEl = document.createElement('div');
    // No CSS reset in this env: padding/border fall outside the px size
    // unless the clone forces border-box.
    sourceEl.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;padding:10px;border:5px solid black;box-sizing:content-box;';
    document.body.append(sourceEl);
    const draggable = createDraggable(dnd, { id: 'src' });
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
    const other = createDraggable(dnd, { id: 'other' });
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
    const typedPlugin: DndPlugin<Item> = (dnd) => {
      const op = operation(dnd);
      if (op) {
        expectTypeOf(payloadOf(sourceOf(op))).toEqualTypeOf<
          DeepReadonly<Item> | undefined
        >();
      }
      return () => {};
    };
    const dnd = createDnd({
      resolveTarget,
      plugins: [typedPlugin],
    });
    expectTypeOf(dnd).toEqualTypeOf<Dnd<Item>>();

    const el = document.createElement('div');
    const draggable = createDraggable(dnd, {
      id: 'x',
      data: () => ({ value: 1 }),
    });
    const detach = drag(draggable)(el) as () => void;
    expectTypeOf(payloadOf(draggable)).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(payloadOf(draggable)).toEqual({ value: 1 });

    const op = startDrag(dnd, {
      pointerId: 1,
      sourceId: 'x',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 0, height: 0 },
    });
    expectTypeOf(payloadOf(sourceOf(op))).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(sourceOf(op)?.id).toBe('x');

    let finished = false;
    const offFinish = subscribe(dnd, 'finish', ({ op: finishOp }) => {
      expectTypeOf(payloadOf(sourceOf(finishOp))).toEqualTypeOf<
        DeepReadonly<Item> | undefined
      >();
      finished = true;
    });
    stopDrag(dnd, 1);
    offFinish();
    detach();
    expect(finished).toBe(true);
  });

  it('should notify registry subscribers on registration', () => {
    const dnd = createDnd({ resolveTarget });
    const events: unknown[] = [];
    const off = subscribeRegistry(dnd, (event) => {
      if (event.type === 'draggable') {
        expectTypeOf(event.entity.id).toEqualTypeOf<string>();
      }
      events.push(event);
    });

    const el = document.createElement('div');
    const draggable = createDraggable(dnd, { id: 'x' });
    const detach = drag(draggable)(el) as () => void;
    detach();
    drag(draggable)(el);

    expect(events).toEqual([
      { type: 'draggable', entity: draggable, added: true },
      { type: 'draggable', entity: draggable, added: false },
      { type: 'draggable', entity: draggable, added: true },
    ]);

    off();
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
    const dnd = createDnd({ resolveTarget });
    const dpOptions: DroppableOptions<unknown> = { id: 'z' };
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
    const dnd = createDnd({ resolveTarget });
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

  it('should expose ranked collision lists', () => {
    const dnd = createDnd<Item>({ resolveTarget });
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

    const draggable = createDraggable(dnd, { id: 'src' });
    drag(draggable)(sourceEl);
    const dropAOptions: DroppableOptions<Item> = {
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
      accepts: (_draggable): _draggable is Draggable<Item> => false,
    });
    drop(dropC)(elC);

    const op = startDrag(dnd, {
      pointerId: 1,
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

  it('should support custom targeting built from the public API', async () => {
    const dnd = createDnd<Item>({
      plugins: [pointerSensor()],
      resolveTarget: (ctx, op) => {
        const candidate = resolveTarget(ctx, op);
        if (!candidate) {
          return undefined;
        }
        return elementOf(candidate)?.dataset.zone === 'forbidden'
          ? undefined
          : candidate;
      },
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
    const dnd = createDnd({ resolveTarget });
    const draggable = createDraggable(dnd, { id: 'x' });
    const droppable = createDroppable(dnd, { id: 'y' });

    expect(Object.getOwnPropertyNames(dnd)).toEqual([]);
    expect(Object.keys(draggable)).toEqual(['id']);
    expect(Object.keys(droppable)).toEqual(['id']);

    const op = startDrag(dnd, {
      pointerId: 7,
      sourceId: 'x',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });
    expect(Object.keys(op).sort()).toEqual(['pointerId', 'sourceId']);
    stopDrag(dnd, 7);

    dnd[Symbol.dispose]();
  });

  it('should run draggable hooks in order, onBeforeDrop before onDrop', () => {
    const order: string[] = [];
    const dnd = createDnd<Item>({ resolveTarget });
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
    const droppable = createDroppable<Item, Item>(dnd, {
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

  it('should re-resolve the target at stop time, not trust the last move', () => {
    const dnd = createDnd<Item>({ resolveTarget });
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
    const dnd = createDnd<Item>({
      resolveTarget,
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

    const draggable = createDraggable(dnd, { id: 'src' });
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
    const dnd = createDnd<Item>({
      resolveTarget,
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
      modifiers: [snapToGrid(100)],
    });
    const op = startDrag(dnd, {
      pointerId: 1,
      sourceId: 'x',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });
    moveDrag(dnd, 1, { x: 260, y: 240 });
    expect(currentPointOf(op)).toEqual({ x: 300, y: 200 });
    stopDrag(dnd, 1);
    dnd[Symbol.dispose]();
  });

  it('should drag with the keyboard: pick up, arrows, drop', () => {
    let dropped: unknown;
    const { dnd, draggable, droppable, sourceEl, dispose } = setup(
      [keyboardSensor({ step: 100 })],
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

  it('should cancel a keyboard drag on Escape', () => {
    const onDrop = vi.fn();
    const { dnd, sourceEl, dispose } = setup([keyboardSensor({ step: 100 })], {
      onDrop,
    });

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

  it('should work with loop-recreated entities sharing a stable id', async () => {
    const dnd = createDnd<Item>({
      resolveTarget,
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

    // First render pass creates and attaches an entity…
    const firstOptions: DraggableOptions<Item> = {
      id: 'src',
      data: () => ({ value: 1 }),
    };
    const first = createDraggable(dnd, firstOptions);
    const detachFirst = drag(first)(sourceEl) as () => void;

    // …a re-render calls the factory again: memoized by id, so the stable
    // instance comes back, but the stored options are *replaced* — fresh
    // `data`/hooks win instead of the first call's closing over stale state.
    const secondOptions: DraggableOptions<Item> = {
      id: 'src',
      data: () => ({ value: 2 }),
    };
    const second = createDraggable(dnd, secondOptions);
    expect(second).toBe(first);
    expect(payloadOf(second)).toEqual({ value: 2 });

    // The retained (now current) options object is still read lazily:
    // mutating the replaced first options object has no effect.
    firstOptions.disabled = () => true;
    expect(isDisabled(second)).toBe(false);
    secondOptions.disabled = () => true;
    expect(isDisabled(second)).toBe(true);
    secondOptions.disabled = undefined;
    detachFirst();
    const detachSecond = drag(second)(sourceEl) as () => void;
    expect(draggables(dnd).get('src')).toBe(second);

    fire(sourceEl, 'pointerdown', 10, 10);
    await moveWindow(250, 250);
    expect(isDragged(second)).toBe(true);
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
    const dnd = createDnd<Item>({ resolveTarget });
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

    const draggable = createDraggable(dnd, { id: 'src' });
    const inner = createDroppable(dnd, { id: 'inner' });
    const outer = createDroppable(dnd, { id: 'outer', priority: 1 });
    drag(draggable)(sourceEl);
    drop(inner)(itemEl);
    drop(outer)(containerEl);

    const op = startDrag(dnd, {
      pointerId: 1,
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
    const seen: { type: string; event: Event | undefined }[] = [];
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
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    moveDrag(dnd, 1, { x: 250, y: 250 });
    stopDrag(dnd, 1, { event: upEvent });

    const escEvent = new KeyboardEvent('keydown', { key: 'Escape' });
    startDrag(dnd, {
      pointerId: 2,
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
    const events: (PointerEvent | undefined)[] = [];
    const { dnd, dispose } = setup();
    subscribe(dnd, 'move', ({ event }) => events.push(event));

    startDrag(dnd, {
      pointerId: 1,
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
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape,
    });
    startDrag(dnd, {
      pointerId: 2,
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
    // The second operation still targets the droppable (refcount).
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
    const dnd = createDnd<Item>({ resolveTarget });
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
    const draggable = createDraggable(dnd, { id: 'src' });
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
    const dnd = createDnd<Item>({
      resolveTarget,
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

  it('should reject creation/subscription on a disposed context', () => {
    const dnd = createDnd<Item>({ resolveTarget });
    dnd[Symbol.dispose]();
    expect(() => createDraggable(dnd, { id: 'x' })).toThrow(/disposed/);
    expect(() => createDroppable(dnd, { id: 'y' })).toThrow(/disposed/);
    expect(() => subscribe(dnd, 'start', () => {})).toThrow(/disposed/);
    expect(() => subscribeRegistry(dnd, () => {})).toThrow(/disposed/);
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
    const { dnd, dispose } = setup([], {
      onDrop: () => {
        dropped = true;
      },
    });
    createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 1 }),
      onBeforeDrop: () => {
        throw new Error('boom');
      },
    });
    subscribe(dnd, 'finish', ({ reason }) => {
      finishReason = reason;
    });

    startDrag(dnd, {
      pointerId: 1,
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
      createDraggable(dnd, { id: 'late' });
      created = true;
    });

    startDrag(dnd, {
      pointerId: 1,
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    dnd[Symbol.dispose]();

    expect(created).toBe(true);
    expect(() => createDraggable(dnd, { id: 'later' })).toThrow(/disposed/);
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
      finishes.push(`${op.pointerId}:${op.sourceId}`)
    );

    startDrag(dnd, {
      pointerId: 1,
      sourceId: 'src',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 50, height: 50 },
    });
    startDrag(dnd, {
      pointerId: 2,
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

  it('should keep keyboard control after focus moves and restore focus', () => {
    const { dnd, sourceEl, dispose } = setup([keyboardSensor({ step: 100 })]);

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

  it('should restore the absence of a tabindex attribute on cleanup', () => {
    const { sourceEl, detachSource, dispose } = setup([keyboardSensor()]);
    // The sensor raised the property so the element can pick up a drag.
    expect(sourceEl.hasAttribute('tabindex')).toBe(true);
    expect(sourceEl.tabIndex).toBe(0);

    detachSource();
    // No attribute was there before binding, so none may remain after.
    expect(sourceEl.hasAttribute('tabindex')).toBe(false);
    dispose();
  });

  it('should preserve an explicit negative tabindex on cleanup', () => {
    const dnd = createDnd<Item>({
      resolveTarget,
      plugins: [keyboardSensor()],
    });
    const el = document.createElement('div');
    el.setAttribute('tabindex', '-1');
    document.body.appendChild(el);

    const draggable = createDraggable(dnd, { id: 'src' });
    const detach = drag(draggable)(el) as () => void;
    expect(el.tabIndex).toBe(0);

    detach();
    expect(el.getAttribute('tabindex')).toBe('-1');

    dnd[Symbol.dispose]();
    el.remove();
  });

  it('should support sharing one sensor instance across contexts', () => {
    const sensor = keyboardSensor();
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
});
