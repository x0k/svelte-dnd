// Internal accessors and type-only brands for opaque records.
//
// Opaque records (`Dnd`, `Draggable`, `Droppable`, `DragOperation`) are
// concrete class instances at runtime, but their public interfaces expose
// only identity fields plus type-only sentinel keys. There are no runtime
// symbol keys; the helpers below centralize the downcasts to the internal
// classes.

import type { Dnd } from './dnd.ts';
import type {
  Draggable,
  DraggableImpl,
  Droppable,
  DroppableImpl,
  Entity,
} from './entities.ts';
import type { DragOperation, Operation } from './operations.svelte.ts';
import type { AnyPlatform } from './platform.ts';
import type { DndRuntime } from './runtime.ts';

/**
 * Type-only sentinel keys (erased at runtime). They brand opaque records so
 * plain objects cannot masquerade as them and keep payload/platform types
 * distinct across contexts.
 */
export declare const DND_BRAND: unique symbol;
export declare const DRAGGABLE_BRAND: unique symbol;
export declare const DROPPABLE_BRAND: unique symbol;
export declare const OPERATION_BRAND: unique symbol;

/**
 * Type-only carrier for a context record: invariant in `Data`,
 * covariant in `Plat`.
 */
export interface DndBrand<Data, Plat extends AnyPlatform> {
  /** Phantom self-map: makes `Data` invariant so contexts cannot mix payload types. */
  readonly data: (data: Data) => Data;
  /** Phantom value: makes `Dnd` covariant in `Plat`. */
  readonly platform: Plat;
}

/**
 * Type-only carrier for an entity/operation record: invariant in `Data`.
 * `Plat` is carried by a method to stay bivariant, matching `Dnd`'s
 * platform-capability checks over the self-referential platform type.
 */
export interface RecordBrand<Data, Plat extends AnyPlatform> {
  /** Phantom self-map: makes `Data` invariant so contexts cannot mix payload types. */
  readonly data: (data: Data) => Data;
  /**
   * Phantom method: method parameters are checked bivariantly even under
   * `strictFunctionTypes`. A property (`readonly platform: Plat`) would be
   * covariant and recurse through `Platform.resolveTarget` → `Dnd`/`Droppable`.
   */
  platform(platform: Plat): void;
}

/** The typed runtime behind a context record. */
export function asRuntime<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DndRuntime<Data, Plat> {
  return dnd as DndRuntime<Data, Plat>;
}

export function asDraggable<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): DraggableImpl<Item, Data, Plat> {
  return draggable as DraggableImpl<Item, Data, Plat>;
}

export function asDroppable<Item, Data, Plat extends AnyPlatform>(
  droppable: Droppable<Item, Data, Plat>
): DroppableImpl<Item, Data, Plat> {
  return droppable as DroppableImpl<Item, Data, Plat>;
}

export function asEntity<Item, Data, Plat extends AnyPlatform>(
  entity: Entity<Item, Data, Plat>
): DraggableImpl<Item, Data, Plat> | DroppableImpl<Item, Data, Plat> {
  return entity as
    | DraggableImpl<Item, Data, Plat>
    | DroppableImpl<Item, Data, Plat>;
}

export function asOperation<Data, Plat extends AnyPlatform>(
  op: DragOperation<Data, Plat>
): Operation<Data, Plat> {
  return op as Operation<Data, Plat>;
}
