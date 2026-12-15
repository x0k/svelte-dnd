import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { closestCenter } from './helpers/collision.ts';
import {
  accepts,
  collisions,
  createDnd,
  createDraggable,
  createDroppable,
  currentPoint,
  data,
  delta,
  drag,
  dragHandle,
  draggables,
  drop,
  droppables,
  element,
  isDisabled,
  isDragged,
  isOver,
  moveDrag,
  operation,
  operations,
  owner,
  position,
  resolveTarget,
  shape,
  source,
  startDrag,
  status,
  stopDrag,
  subscribe,
  subscribeRegistry,
  target,
  targetId,
} from './index.ts';
import { restrictToAxis, snapToGrid } from './helpers/modifiers.ts';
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

function fireKey(el: Element, key: string, init: KeyboardEventInit = {}) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init })
  );
}

function setup(
  plugins: NonNullable<Parameters<typeof createDnd>[0]>['plugins'] = [],
  droppableOptions: Omit<DroppableOptions<Item, Item>, 'id'> = {}
) {
  const dnd = createDnd<Item>({ plugins });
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
  it('should run full lifecycle: start → over → drop', () => {
    const events: string[] = [];
    const entered: unknown[] = [];
    let dropped: unknown;
    let finishReason: string | undefined;

    const { dnd, droppable, sourceEl, dispose } = setup([pointerSensor()], {
      onEnter: (draggable) => {
        entered.push(data(draggable));
        events.push('enter');
      },
      onDrop: (droppedData) => {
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

    fire(window, 'pointermove', 12, 12);
    expect(status(dnd)).toBe('idle');

    fire(window, 'pointermove', 40, 40);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointermove', 250, 250);
    expect(events).toEqual(['enter']);
    const op = operation(dnd)!;
    expect(isOver(droppable)).toBe(true);
    expect(delta(op)).toEqual({ x: 210, y: 210 });

    fire(window, 'pointerup', 250, 250);
    expect(finishReason).toBe('drop');
    expect(events).toEqual(['enter', 'drop']);
    expect(dropped).toEqual({ value: 42 });
    expect(status(dnd)).toBe('idle');
    expect(operations(dnd).size).toBe(0);
    expect(isOver(droppable)).toBe(false);

    dispose();
  });

  it('should cancel on Escape', () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 60, 60);
    expect(status(dnd)).toBe('dragging');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(reason).toBe('cancel');
    expect(status(dnd)).toBe('idle');

    dispose();
  });

  it('should respect activation threshold', () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ threshold: 8 })]);
    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 14, 14);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 14, 14);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should support handles and ignore interactive elements', () => {
    const { dnd, draggable, sourceEl, dispose } = setup([pointerSensor()]);
    const handleEl = document.createElement('span');
    sourceEl.appendChild(handleEl);
    dragHandle(draggable)(handleEl);

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 80, 80);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 80, 80);

    const button = document.createElement('button');
    sourceEl.appendChild(button);

    fire(button, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 80, 80);
    expect(status(dnd)).toBe('idle');

    fire(handleEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 80, 80);
    expect(status(dnd)).toBe('dragging');

    fire(window, 'pointerup', 80, 80);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should support beforeDrop prevention', () => {
    const onDrop = vi.fn();
    const { dnd, sourceEl, dispose } = setup([pointerSensor()], { onDrop });
    const offBefore = subscribe(dnd, 'beforeDrop', (e) => e.preventDefault());
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    fire(window, 'pointerup', 250, 250);

    expect(reason).toBe('cancel');
    expect(onDrop).not.toHaveBeenCalled();
    offBefore();
    dispose();
  });

  it('should support beforeStart prevention', () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let starts = 0;
    const offStart = subscribe(dnd, 'start', () => {
      starts++;
    });
    const offBefore = subscribe(dnd, 'beforeStart', (e) => e.preventDefault());

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(status(dnd)).toBe('idle');
    expect(starts).toBe(0);
    expect(operations(dnd).size).toBe(0);
    fire(window, 'pointerup', 250, 250);

    offBefore();
    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(status(dnd)).toBe('dragging');
    expect(starts).toBe(1);
    fire(window, 'pointerup', 250, 250);

    offStart();
    dispose();
  });

  it('should resolve source and target from an operation', () => {
    const { dnd, sourceEl, draggable, dispose } = setup([pointerSensor()]);
    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);

    const op = operation(dnd)!;
    expect(source(op)?.id).toBe('src');
    expect(target(op)?.id).toBe('dst');
    expect(targetId(op)).toBe('dst');
    expect(shape(op)).toEqual({ left: 0, top: 0, width: 50, height: 50 });
    expect(position(op)).toEqual({
      current: { x: 250, y: 250 },
      initial: { x: 250, y: 250 },
    });
    // currentPoint is the live object: stable identity, updated in place.
    const live = currentPoint(op);
    expect(live).toBe(currentPoint(op));
    fire(window, 'pointermove', 260, 260);
    expect(live).toEqual({ x: 260, y: 260 });
    expect(position(op).current).not.toBe(live);
    expectTypeOf(data(draggable)).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(data(draggable)).toEqual({ value: 42 });
    expect(isDragged(draggable)).toBe(true);
    expectTypeOf(owner(draggable)).toEqualTypeOf<Dnd<Item>>();
    expectTypeOf(owner(op)).toEqualTypeOf<Dnd<Item>>();
    expect(owner(draggable)).toBe(dnd);
    expect(owner(op)).toBe(dnd);

    fire(window, 'pointerup', 250, 250);
    expect(isDragged(draggable)).toBe(false);
    expect(operations(dnd).size).toBe(0);
    dispose();
  });

  it('should spawn and remove a ghost clone', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const { sourceEl, dispose } = setup([
      pointerSensor(),
      ghost({ portalTo: () => portal, class: ['ghost-clone', 'extra'] }),
    ]);

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 60, 60);
    expect(portal.children.length).toBe(1);
    const clone = portal.children[0] as HTMLElement;
    expect(clone.classList.contains('ghost-clone')).toBe(true);
    expect(clone.classList.contains('extra')).toBe(true);
    expect(clone.style.transform).toContain('translate3d');

    fire(window, 'pointermove', 120, 120);
    expect(clone.style.transform).not.toContain('translate3d(0px, 0px');

    fire(window, 'pointerup', 120, 120);
    expect(portal.children.length).toBe(0);

    dispose();
    portal.remove();
  });

  it('should size the ghost clone to the source rect under content-box', () => {
    const portal = document.createElement('div');
    document.body.appendChild(portal);
    const dnd = createDnd({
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
    fire(window, 'pointermove', 60, 60);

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

  it('should keep independent operations per pointer', () => {
    const second = document.createElement('div');
    second.style.cssText =
      'position:absolute;left:400px;top:400px;width:50px;height:50px;';
    document.body.appendChild(second);

    const { dnd, droppable, sourceEl, dispose } = setup([pointerSensor()]);
    const other = createDraggable(dnd, { id: 'other' });
    drag(other)(second);

    fire(sourceEl, 'pointerdown', 10, 10, 1);
    fire(second, 'pointerdown', 410, 410, 2);
    fire(window, 'pointermove', 250, 250, 1);
    fire(window, 'pointermove', 420, 420, 2);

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
        expectTypeOf(data(source(op))).toEqualTypeOf<
          DeepReadonly<Item> | undefined
        >();
      }
      return () => {};
    };
    const dnd = createDnd({ plugins: [typedPlugin] });
    expectTypeOf(dnd).toEqualTypeOf<Dnd<Item>>();

    const el = document.createElement('div');
    const draggable = createDraggable(dnd, {
      id: 'x',
      data: () => ({ value: 1 }),
    });
    const detach = drag(draggable)(el) as () => void;
    expectTypeOf(data(draggable)).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(data(draggable)).toEqual({ value: 1 });

    const op = startDrag(dnd, {
      pointerId: 1,
      sourceId: 'x',
      point: { x: 0, y: 0 },
      shape: { left: 0, top: 0, width: 0, height: 0 },
    });
    expectTypeOf(data(source(op))).toEqualTypeOf<
      DeepReadonly<Item> | undefined
    >();
    expect(source(op)?.id).toBe('x');

    let finished = false;
    const offFinish = subscribe(dnd, 'finish', ({ op: finishOp }) => {
      expectTypeOf(data(source(finishOp))).toEqualTypeOf<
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
    const dnd = createDnd();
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

  it('should skip disabled entities', () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    const disabledSource = document.createElement('div');
    disabledSource.style.cssText =
      'position:absolute;left:0;top:0;width:50px;height:50px;';
    document.body.append(disabledSource);
    const disabledDraggable = createDraggable(dnd, {
      id: 'disabled-src',
      disabled: true,
    });
    drag(disabledDraggable)(disabledSource);

    fire(disabledSource, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(status(dnd)).toBe('idle');

    const onEnter = vi.fn();
    const disabledDrop = document.createElement('div');
    disabledDrop.style.cssText =
      'position:absolute;left:200px;top:200px;width:100px;height:100px;';
    document.body.append(disabledDrop);
    const disabledDroppable = createDroppable(dnd, {
      id: 'disabled-dst',
      disabled: true,
      onEnter,
    });
    drop(disabledDroppable)(disabledDrop);

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(onEnter).not.toHaveBeenCalled();
    expect(isOver(disabledDroppable)).toBe(false);

    fire(window, 'pointerup', 250, 250);
    expect(status(dnd)).toBe('idle');

    dispose();
    disabledSource.remove();
    disabledDrop.remove();
  });

  it('should expose entity reads for custom strategies', () => {
    const dnd = createDnd();
    const dpOptions: DroppableOptions<unknown> = { id: 'z' };
    const dp = createDroppable(dnd, dpOptions);
    const dg = createDraggable(dnd, { id: 'g' });
    const el = document.createElement('div');
    drop(dp)(el);
    drag(dg)(el);

    expect(droppables(dnd).get('z')).toBe(dp);
    expect(draggables(dnd).get('g')).toBe(dg);
    expect([...droppables(dnd).values()]).toEqual([dp]);
    expect(isDisabled(dp)).toBe(false);
    dpOptions.disabled = true;
    expect(isDisabled(dp)).toBe(true);
    dpOptions.disabled = false;
    expect(element(dp)).toBe(el);
    expect(accepts(dp, dg)).toBe(true);

    dnd[Symbol.dispose]();
  });

  it('should evaluate disabled getters lazily', () => {
    const dnd = createDnd();
    let flag = false;
    const dp = createDroppable(dnd, {
      id: 'lazy',
      get disabled() {
        return flag;
      },
    });
    expect(isDisabled(dp)).toBe(false);
    flag = true;
    expect(isDisabled(dp)).toBe(true);

    dnd[Symbol.dispose]();
  });

  it('should expose ranked collision lists', () => {
    const dnd = createDnd<Item>();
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

    dropAOptions.disabled = true;
    expect(collisions(dnd, op).map((c) => c.droppable.id)).toEqual(['b']);

    stopDrag(dnd, 1);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    elA.remove();
    elB.remove();
    elC.remove();
  });

  it('should support custom targeting built from the public API', () => {
    const dnd = createDnd<Item>({
      plugins: [pointerSensor()],
      resolveTarget: (ctx, op) => {
        const candidate = resolveTarget(ctx, op);
        if (!candidate) {
          return undefined;
        }
        return element(candidate)?.dataset.zone === 'forbidden'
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

    fire(window, 'pointermove', 250, 250);
    expect(target(operation(dnd)!)).toBeUndefined();
    expect(isOver(forbiddenZone)).toBe(false);
    expect(isOver(okZone)).toBe(false);

    fire(window, 'pointerup', 250, 250);
    fire(sourceEl, 'pointerdown', 10, 10);

    fire(window, 'pointermove', 450, 450);
    expect(target(operation(dnd)!)?.id).toBe('ok');

    let droppedFor: string | undefined;
    subscribe(dnd, 'drop', (e) => {
      droppedFor = target(e.op)?.id;
    });
    fire(window, 'pointerup', 450, 450);
    expect(droppedFor).toBe('ok');
    expect(status(dnd)).toBe('idle');

    sourceEl.remove();
    forbiddenEl.remove();
    okEl.remove();
  });

  it('should keep records opaque: no public props besides identity', () => {
    const dnd = createDnd();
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
    const dnd = createDnd<Item>();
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
      onBeforeDrop: (payload) => {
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
    const dnd = createDnd<Item>();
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
    expect(targetId(operation(dnd)!)).toBeUndefined();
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
    expect(targetId(operation(dnd)!)).toBe('a');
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

  it('should cancel active drags on dispose and reject new drags', () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor()]);
    let reason: string | undefined;
    subscribe(dnd, 'finish', ({ reason: r }) => {
      reason = r;
    });

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 60, 60);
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
    fire(window, 'pointermove', 250, 250);
    expect(status(dnd)).toBe('idle');
    fire(window, 'pointerup', 250, 250);
    dispose();
  });

  it('should activate after the delay once the threshold is crossed', async () => {
    const { dnd, sourceEl, dispose } = setup([pointerSensor({ delay: 20 })]);
    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(status(dnd)).toBe('idle');

    await vi.waitFor(() => {
      fire(window, 'pointermove', 251, 250);
      expect(status(dnd)).toBe('dragging');
    });

    fire(window, 'pointerup', 251, 250);
    expect(status(dnd)).toBe('idle');
    dispose();
  });

  it('should restrict movement to one axis via context modifiers', () => {
    const dnd = createDnd<Item>({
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
    fire(window, 'pointermove', 60, 60);
    // Raw point (250, 500) misses the target; y locked to the activation line hits it.
    fire(window, 'pointermove', 250, 500);
    expect(isOver(droppable)).toBe(true);
    expect(currentPoint(operation(dnd)!)).toEqual({ x: 250, y: 60 });

    fire(window, 'pointerup', 250, 500);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should apply per-draggable modifiers', () => {
    const dnd = createDnd<Item>({ plugins: [pointerSensor()] });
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
    fire(window, 'pointermove', 60, 60);
    fire(window, 'pointermove', 250, 500);
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 250, 500);
    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });

  it('should snap move points to a grid via modifiers', () => {
    const dnd = createDnd({ modifiers: [snapToGrid(100)] });
    const op = startDrag(dnd, {
      pointerId: 1,
      sourceId: 'x',
      point: { x: 10, y: 10 },
      shape: { left: 0, top: 0, width: 10, height: 10 },
    });
    moveDrag(dnd, 1, { x: 260, y: 240 });
    expect(currentPoint(op)).toEqual({ x: 300, y: 200 });
    stopDrag(dnd, 1);
    dnd[Symbol.dispose]();
  });

  it('should drag with the keyboard: pick up, arrows, drop', () => {
    let dropped: unknown;
    const { dnd, draggable, droppable, sourceEl, dispose } = setup(
      [keyboardSensor({ step: 100 })],
      {
        onDrop: (data) => {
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

  it('should keep registration when a replacement node attaches before the old cleanup runs', () => {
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

    expect(element(draggable)).toBe(replacement);
    expect(draggables(dnd).get('src')).toBe(draggable);

    // The sensor must be bound to the replacement node now.
    fire(replacement, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 60, 60);
    expect(status(dnd)).toBe('dragging');
    fire(window, 'pointerup', 60, 60);
    expect(status(dnd)).toBe('idle');

    detachReplacement();
    expect(draggables(dnd).has('src')).toBe(false);

    dispose();
    replacement.remove();
  });

  it('should work with loop-recreated entities sharing a stable id', () => {
    const dnd = createDnd<Item>({ plugins: [pointerSensor()] });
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
      onDrop: (data) => {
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
    // instance comes back and the first call's options win.
    const second = createDraggable(dnd, {
      id: 'src',
      data: () => ({ value: 2 }),
    });
    expect(second).toBe(first);
    expect(data(second)).toEqual({ value: 1 });

    // Options-object mutations survive re-creation (first options object retained).
    firstOptions.disabled = true;
    expect(isDisabled(createDraggable(dnd, { id: 'src' }))).toBe(true);
    firstOptions.disabled = false;
    detachFirst();
    const detachSecond = drag(second)(sourceEl) as () => void;
    expect(draggables(dnd).get('src')).toBe(second);

    fire(sourceEl, 'pointerdown', 10, 10);
    fire(window, 'pointermove', 250, 250);
    expect(isDragged(second)).toBe(true);
    expect(isOver(droppable)).toBe(true);

    fire(window, 'pointerup', 250, 250);
    expect(dropped).toEqual({ value: 1 });

    detachSecond();
    expect(draggables(dnd).has('src')).toBe(false);

    dnd[Symbol.dispose]();
    sourceEl.remove();
    targetEl.remove();
  });
});
