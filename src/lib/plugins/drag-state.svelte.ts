import {
  elementOf,
  platformOf,
  sourceOf,
  subscribe,
  targetOf,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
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
 * The platform operations drag state requires: reading an existing attribute
 * to restore it and writing/removing the state attributes.
 */
export type DragStatePlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    'attributeOf' | 'setAttribute' | 'removeAttribute'
  >;

/** Generic drag-state plugin type (see `DndPlugin`). */
export type DragStatePlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, DragStatePlatform<Plat>>
) => Unsubscribe;

interface AppliedAttribute<El> {
  element: El;
  attribute: string;
  value: string;
  previous: string | null;
}

interface OperationEntry<El> {
  source: AppliedAttribute<El> | undefined;
  target: AppliedAttribute<El> | undefined;
}

const DEFAULTS = {
  sourceAttribute: 'data-drag-state',
  targetAttribute: 'data-drop-state',
  dragging: 'dragging',
  dropping: 'dropping',
  canceling: 'canceling',
  over: 'over',
} as const;

/**
 * Exposes CSS-friendly state attributes on the active dragged element and
 * the current drop target. It is opt-in because it mutates consumer DOM:
 * the plugin records the previous attribute value it overwrites and restores
 * it when the operation ends (or on disposal).
 *
 * Source states are `dragging`, then `dropping` while a drop is delivered
 * or `canceling` while a cancel is delivered. Target elements carry `over`
 * while resolved. Attributes are present during `start`/`move`/`over`/
 * `drop`/`cancel` handlers and restored before the `finish` event (plugins
 * subscribe before consumer handlers).
 */
export function dragState(options: DragStateOptions = {}): DragStatePlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, DragStatePlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = $derived(platformOf(dnd));
    const entries = new Map<PointerId, OperationEntry<El>>();

    const sourceAttribute = $derived(
      options.sourceAttribute ?? DEFAULTS.sourceAttribute
    );
    const targetAttribute = $derived(
      options.targetAttribute ?? DEFAULTS.targetAttribute
    );
    const dragging = $derived(options.dragging ?? DEFAULTS.dragging);
    const dropping = $derived(options.dropping ?? DEFAULTS.dropping);
    const canceling = $derived(options.canceling ?? DEFAULTS.canceling);
    const over = $derived(options.over ?? DEFAULTS.over);

    function restore(applied: AppliedAttribute<El> | undefined): void {
      if (!applied) {
        return;
      }
      // Leave a value the consumer changed while the drag was active.
      if (
        platform.attributeOf(applied.element, applied.attribute) !==
        applied.value
      ) {
        return;
      }
      if (applied.previous === null) {
        platform.removeAttribute(applied.element, applied.attribute);
      } else {
        platform.setAttribute(
          applied.element,
          applied.attribute,
          applied.previous
        );
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const source = sourceOf(op);
      const element = source && elementOf(source);
      const entry: OperationEntry<El> = {
        source: undefined,
        target: undefined,
      };
      entries.set(op.pointerId, entry);
      if (element) {
        const attribute = sourceAttribute;
        const previous = platform.attributeOf(element, attribute);
        const value = dragging;
        platform.setAttribute(element, attribute, value);
        entry.source = { element, attribute, value, previous };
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
      restore(entry.target);
      entry.target = undefined;
      if (element) {
        const attribute = targetAttribute;
        const previous = platform.attributeOf(element, attribute);
        const value = over;
        platform.setAttribute(element, attribute, value);
        entry.target = { element, attribute, value, previous };
      }
    });

    const offBeforeDrop = subscribe(dnd, 'beforeDrop', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (entry?.source) {
        const value = dropping;
        platform.setAttribute(
          entry.source.element,
          entry.source.attribute,
          value
        );
        entry.source.value = value;
      }
    });

    const offCancel = subscribe(dnd, 'cancel', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (entry?.source) {
        const value = canceling;
        platform.setAttribute(
          entry.source.element,
          entry.source.attribute,
          value
        );
        entry.source.value = value;
      }
    });

    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      const entry = entries.get(op.pointerId);
      if (!entry) {
        return;
      }
      entries.delete(op.pointerId);
      restore(entry.source);
      restore(entry.target);
    });

    return () => {
      offStart();
      offOver();
      offBeforeDrop();
      offCancel();
      offFinish();
      for (const entry of entries.values()) {
        restore(entry.source);
        restore(entry.target);
      }
      entries.clear();
    };
  };
}
