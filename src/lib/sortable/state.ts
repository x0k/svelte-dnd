import type { Identified } from '../helpers/list.ts';
import { SINGLE_LIST } from './ids.ts';
import type {
  SortableListsRecord,
  SortableMultiOptions,
  SortableSingleOptions,
} from './preset.svelte.ts';

export type SortableRecipeOptions =
  | SortableSingleOptions<Identified<string>>
  | SortableMultiOptions<SortableListsRecord>;

export interface SortableRecipeState {
  readLists(): Record<string, readonly Identified<string>[]>;
  writeLists(lists: Record<string, readonly Identified<string>[]>): void;
}

export function recipeState(
  options: SortableRecipeOptions
): SortableRecipeState {
  if ('items' in options) {
    return {
      readLists: () => ({ [SINGLE_LIST]: options.items() }),
      writeLists: (lists) => {
        options.onItemsChange([...(lists[SINGLE_LIST] ?? [])]);
      },
    };
  }
  return {
    readLists: () => options.lists(),
    writeLists: (lists) =>
      options.onListsChange(lists as Record<string, Identified<string>[]>),
  };
}

/**
 * Type-inference helper for list options shared between sortable presets and
 * recipes. Returns the options object unchanged.
 */
export function sortableOptions<Item extends Identified<string>>(
  options: SortableSingleOptions<Item>
): SortableSingleOptions<Item>;
export function sortableOptions<Lists extends SortableListsRecord>(
  options: SortableMultiOptions<Lists>
): SortableMultiOptions<Lists>;
export function sortableOptions(
  options:
    | SortableSingleOptions<Identified<string>>
    | SortableMultiOptions<SortableListsRecord>
):
  | SortableSingleOptions<Identified<string>>
  | SortableMultiOptions<SortableListsRecord> {
  return options;
}
