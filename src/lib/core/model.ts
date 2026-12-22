import type { Dnd } from './dnd.js';
import type { AnyPlatform } from './platform.js';
import type { DndRuntime } from './runtime.js';

/** Internal: downcasts an opaque context to its runtime implementation. */
export function asRuntime<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
): DndRuntime<Data, Plat> {
  return dnd as DndRuntime<Data, Plat>;
}
