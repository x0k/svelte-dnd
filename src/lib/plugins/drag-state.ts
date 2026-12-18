import { DEV } from 'esm-env';

import { PACKAGE_NAME } from '../constants.ts';
import {
  elementOf,
  platformOf,
  sourceOf,
  subscribe,
  targetOf,
  type AnyPlatform,
  type AttributeReadCapabilities,
  type AttributeWriteCapabilities,
  type Dnd,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../core/index.ts';

export interface DragStateOptions {
  /** Attribute written on the active dragged element. @default 'data-drag-state' */
  sourceAttribute?: string;
  /** Attribute written on the current drop target element. @default 'data-drop-state' */
  targetAttribute?: string;
  /** Source value while the pointer is down and the drag is active. @default 'dragging' */
  dragging?: string;
  /** Source value while a drop is being delivered. @default 'dropping' */
  dropping?: string;
  /** Source value while a drop/cancel is being delivered. @default 'canceling' */
  canceling?: string;
  /** Target value while it is the resolved drop target. @default 'over' */
  over?: string;
}

/**
 * The platform capabilities drag state requires: attribute read (to restore
 * any app-owned value) and write.
 */
export type DragStatePlatform<Plat extends AnyPlatform> = Plat &
  AttributeReadCapabilities<PlatformElement<Plat>> &
  AttributeWriteCapabilities<PlatformElement<Plat>>;

/** Generic drag-state plugin type (see `DndPlugin`). */
export type DragStatePlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, DragStatePlatform<Plat>>
) => Unsubscribe;

interface HeldAttribute {
  previous: string | null;
  value: string;
  count: number;
}

const DEFAULTS = {
  sourceAttribute: 'data-drag-state',
  targetAttribute: 'data-drop-state',
  dragging: 'dragging',
  dropping: 'dropping',
  canceling: 'canceling',
  over: 'over',
} as const;

function validateString(
  options: DragStateOptions,
  option: keyof DragStateOptions
): string {
  const resolved = options[option] ?? DEFAULTS[option];
  if (DEV) {
    if (typeof resolved !== 'string' || resolved.length === 0) {
      throw new Error(
        `${PACKAGE_NAME}: dragState ${option} must be a non-empty string`
      );
    }
  }
  return resolved;
}

/**
 * Exposes CSS-friendly state attributes on the active dragged element and
 * the current drop target. It is opt-in because it mutates consumer DOM:
 * the plugin records the previous value of each attribute it writes and
 * restores it when the operation ends (or on disposal), and reference-counts
 * shared elements so concurrent drags cannot clear each other's state.
 *
 * Source states are `dragging`, then `dropping` while a drop is delivered
 * or `canceling` while a cancel is delivered. Target elements carry `over`
 * while resolved. Attributes are present during `start`/`move`/`over`/
 * `drop`/`cancel` handlers and restored before the `finish` event (plugins
 * subscribe before consumer handlers).
 */
export function dragState(options: DragStateOptions = {}): DragStatePlugin {
  const sourceAttribute = validateString(options, 'sourceAttribute');
  const targetAttribute = validateString(options, 'targetAttribute');
  const dragging = validateString(options, 'dragging');
  const dropping = validateString(options, 'dropping');
  const canceling = validateString(options, 'canceling');
  const over = validateString(options, 'over');
  if (DEV && sourceAttribute === targetAttribute) {
    throw new Error(
      `${PACKAGE_NAME}: dragState sourceAttribute and targetAttribute must differ`
    );
  }

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, DragStatePlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    interface OperationEntry {
      source: { element: El; attribute: string } | undefined;
      target: { element: El; attribute: string } | undefined;
    }
    const platform = platformOf(dnd);
    const held = new Map<El, Map<string, HeldAttribute>>();
    const entries = new Map<PointerId, OperationEntry>();

    function acquire(element: El, attribute: string, value: string): void {
      let attributes = held.get(element);
      if (!attributes) {
        attributes = new Map();
        held.set(element, attributes);
      }
      const existing = attributes.get(attribute);
      if (existing) {
        existing.value = value;
        existing.count++;
        platform.setAttribute(element, attribute, value);
        return;
      }
      attributes.set(attribute, {
        previous: platform.attributeOf(element, attribute),
        value,
        count: 1,
      });
      platform.setAttribute(element, attribute, value);
    }

    function update(element: El, attribute: string, value: string): void {
      const existing = held.get(element)?.get(attribute);
      if (!existing) {
        return;
      }
      existing.value = value;
      platform.setAttribute(element, attribute, value);
    }

    function release(element: El, attribute: string): void {
      const attributes = held.get(element);
      const existing = attributes?.get(attribute);
      if (!attributes || !existing) {
        return;
      }
      existing.count--;
      if (existing.count > 0) {
        return;
      }
      attributes.delete(attribute);
      if (attributes.size === 0) {
        held.delete(element);
      }
      // Leave a value the consumer changed while the drag was active.
      if (platform.attributeOf(element, attribute) !== existing.value) {
        return;
      }
      if (existing.previous === null) {
        platform.removeAttribute(element, attribute);
      } else {
        platform.setAttribute(element, attribute, existing.previous);
      }
    }

    function releaseEntry(entry: OperationEntry): void {
      if (entry.source) {
        release(entry.source.element, entry.source.attribute);
      }
      if (entry.target) {
        release(entry.target.element, entry.target.attribute);
      }
    }

    function releaseTarget(entry: OperationEntry): void {
      if (entry.target) {
        release(entry.target.element, entry.target.attribute);
        entry.target = undefined;
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const source = sourceOf(op);
      const element = source && elementOf(source);
      const entry: OperationEntry = { source: undefined, target: undefined };
      entries.set(op.pointerId, entry);
      if (element) {
        acquire(element, sourceAttribute, dragging);
        entry.source = { element, attribute: sourceAttribute };
      }
    });

    const offOver = subscribe(dnd, 'over', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (!entry) {
        return;
      }
      const target = targetOf(op);
      const element = target ? elementOf(target) : undefined;
      if (entry.target?.element === element) {
        return;
      }
      releaseTarget(entry);
      if (element) {
        acquire(element, targetAttribute, over);
        entry.target = { element, attribute: targetAttribute };
      }
    });

    const offBeforeDrop = subscribe(dnd, 'beforeDrop', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (entry?.source) {
        update(entry.source.element, entry.source.attribute, dropping);
      }
    });

    const offCancel = subscribe(dnd, 'cancel', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (entry?.source) {
        update(entry.source.element, entry.source.attribute, canceling);
      }
    });

    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (!entry) {
        return;
      }
      entries.delete(op.pointerId);
      releaseEntry(entry);
    });

    return () => {
      offStart();
      offOver();
      offBeforeDrop();
      offCancel();
      offFinish();
      for (const entry of entries.values()) {
        releaseEntry(entry);
      }
      entries.clear();
      held.clear();
    };
  };
}
